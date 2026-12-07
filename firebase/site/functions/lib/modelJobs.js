'use strict';
// שלב 4.6: תור "תלת-ממד מכל תמונה" (אפיון: הכרעה 9 מ-29.10, ב13). אוסף model_jobs.
//
//   submitModelJob   – מנהל בלבד. מכניס עבודה לתור (status = queued) לצבע אחד של מוצר, מתמונות שכבר אושרו לצבע הזה.
//                      נקראת גם אוטומטית כשצילום מוצר מאושר (assignProductPhoto, בלוק שלב 4.6 בסוף catalogApi.js).
//                      עבודה פעילה (queued / processing / ready_for_review) לאותו צבע לא נוצרת פעמיים.
//   processModelJobs – מתוזמן (כל 2 דקות). runModelJobs מעבד כמה עבודות במקביל. כל עבודה "נתפסת" בטרנזקציה
//                      (queued ← processing, עם מי שתפס ועד מתי), ולכן שתי ריצות באותו זמן לא מעבדות אותה עבודה פעמיים.
//                      עבודה שנתקעה ב-processing אחרי שפג זמן התפיסה נתפסת מחדש (עד 3 ניסיונות, אחר כך failed).
//   reviewModelJob   – מנהל בלבד. approve / reject. רק עבודה שהיא ready_for_review.
//
// הספק: MODEL3D_PROVIDER. none (ברירת מחדל) – שום עיבוד: העבודות נשארות queued, ואין שגיאה למשתמש.
// mock – ממיר דמה מקומי: מודל גיאומטרי פשוט (צלחת, כוס, קערה, מגש, מפית, מפה) לפי סוג המוצר, וכל קובץ מסומן "דמה".
//   mock מסרב לרוץ בפרויקט largpeami (ובכל SITE_ENV=prod), ומותר רק באמולטור, בפרויקט דמה (demo-*) ובפרויקט הבדיקה.
// ממיר אמיתי (בתשלום או שירות חיצוני) לא מחובר, והוא החלטה ועלות של המשתמש.
//
// קבצים (Storage):
//   models/pending/{jobId}/model.gltf, preview.webp – אחרי העיבוד, לפני אישור. רק מנהל קורא. לא מוחזר לעורך ולא לאתר.
//   models/approved/{jobId}/model.gltf, preview.webp – עותק שנוצר ברגע האישור. כולם קוראים קובץ בודד (האתר מקבל את הנתיב
//     מהצבע), רשימת התיקייה – רק צוות. הנתיב כולל את מזהה העבודה, כך שעותק שנשאר אחרי אישור שנכשל לא נחשף.
// "מוחזר לעורך": רק אחרי אישור, השרת כותב לצבע (products/{id}/product_variants/{id}) את השדה model3d עם הנתיבים המאושרים.
// בלי אישור – אין שדה כזה, והקובץ ב-pending/ סגור לכולם חוץ ממנהל.

const crypto = require('node:crypto');
const path = require('node:path');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const sharp = require('sharp');

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const { demoMark } = require('./demo');

const bad = U.bad;
const FONT_FILE = path.join(__dirname, '..', 'assets', 'fonts', 'Heebo-wght.ttf');
const nowIso = (ms) => new Date(ms === undefined ? Date.now() : ms).toISOString();

const STATUS = ['queued', 'processing', 'ready_for_review', 'approved', 'rejected', 'failed'];
const ACTIVE = ['queued', 'processing', 'ready_for_review'];
const SHAPES = ['plate', 'glass', 'bowl', 'tray', 'napkin', 'tablecloth']; // צלחת, כוס, קערה, מגש, מפית, מפה
const MAX_QUEUE = 500;        // כמה עבודות ממתינות לכל היותר (הגנה מצבירה בלי סוף)
const MAX_SOURCES = 4;
const MAX_ATTEMPTS = 3;
const LEASE_MS = 5 * 60 * 1000; // כמה זמן תפיסה בתוקף (פונקציה מתוזמנת רצה עד 5 דקות)
const BATCH = 20;
const CONCURRENCY = 4;
const LABEL = 'מודל דמה – לא המוצר האמיתי';

const pendingPaths = (jobId) => ({ model: `models/pending/${jobId}/model.gltf`, preview: `models/pending/${jobId}/preview.webp` });
const approvedPaths = (jobId) => ({ model: `models/approved/${jobId}/model.gltf`, preview: `models/approved/${jobId}/preview.webp` });

// ---------------------------------------------------------------------------------------------
// ספק
// ---------------------------------------------------------------------------------------------
function providerState(env) {
  const e = env || process.env;
  const provider = e.MODEL3D_PROVIDER || 'none';
  const project = e.GCLOUD_PROJECT || e.GOOGLE_CLOUD_PROJECT || '';
  if (provider === 'none') return { provider, enabled: false };
  if (provider === 'mock') {
    if (e.SITE_ENV === 'prod' || project === 'largpeami') return { provider, enabled: false, error: { reason: 'mock-not-allowed-here', message: 'ממיר דמה אסור בפרויקט האמיתי' } };
    if (!(e.FUNCTIONS_EMULATOR === 'true' || /^demo-/.test(project) || project === 'largpeami-test-f4691')) {
      return { provider, enabled: false, error: { reason: 'mock-not-allowed-here', message: 'ממיר דמה מותר רק באמולטור או בפרויקט הבדיקה' } };
    }
    return { provider, enabled: true };
  }
  return { provider, enabled: false, error: { reason: 'provider-not-connected', message: 'ספק לא מחובר' } };
}

// ---------------------------------------------------------------------------------------------
// הממיר (דמה): סוג הצורה ← מילות מפתח בשם המוצר ובשם הקטגוריה. בלי התאמה – צלחת.
// ---------------------------------------------------------------------------------------------
const KEYWORDS = [
  ['napkin', /מפית|מפיות/], ['tablecloth', /מפה|מפות/], ['glass', /כוס|כוסות|כוסית|גביע/],
  ['bowl', /קערה|קערות|קערית/], ['tray', /מגש|מגשים|טס/], ['plate', /צלחת|צלחות|פלטה/],
];
function shapeKindOf(text) {
  const t = String(text || '');
  for (const [kind, re] of KEYWORDS) if (re.test(t)) return kind;
  return 'plate';
}

// פרופיל (רדיוס, גובה) בס"מ לצורות סיבוביות, ומידות (רוחב, גובה, עומק) לצורות שטוחות
const PROFILES = {
  plate: [[0, 0], [6, 0], [10.5, 1.2], [11, 2], [10.5, 2], [6, 0.6], [0, 0.6]],
  glass: [[0, 0], [3, 0], [3.5, 10], [3.2, 10], [2.7, 0.6], [0, 0.6]],
  bowl: [[0, 0], [5, 0], [8, 3], [10, 7], [9.6, 7], [7.6, 3.4], [4.6, 0.5], [0, 0.5]],
};
const BOXES = { tray: [30, 2, 20], napkin: [20, 0.3, 20], tablecloth: [140, 0.3, 90] };

function buildGeometry(kind) {
  const pos = []; const idx = [];
  if (PROFILES[kind]) {
    const prof = PROFILES[kind]; const SEG = 24;
    for (const [r, y] of prof) for (let s = 0; s < SEG; s++) { const a = (s / SEG) * Math.PI * 2; pos.push(r * Math.cos(a) / 100, y / 100, r * Math.sin(a) / 100); }
    for (let i = 0; i + 1 < prof.length; i++) for (let s = 0; s < SEG; s++) {
      const a = i * SEG + s; const b = i * SEG + ((s + 1) % SEG); const c = (i + 1) * SEG + s; const d = (i + 1) * SEG + ((s + 1) % SEG);
      idx.push(a, b, c, b, d, c);
    }
  } else {
    const [w, h, d] = BOXES[kind];
    for (const x of [-w / 2, w / 2]) for (const y of [0, h]) for (const z of [-d / 2, d / 2]) pos.push(x / 100, y / 100, z / 100);
    idx.push(0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3);
  }
  return { pos, idx };
}

function hexToRgb(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const n = m ? parseInt(m[1], 16) : 0xdddddd;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// קובץ glTF 2.0 עצמאי (JSON עם הנתונים בתוכו), שאפשר לטעון ב-three.js
function buildGltf(kind, colorHex) {
  const { pos, idx } = buildGeometry(kind);
  const pb = Buffer.alloc(pos.length * 4); pos.forEach((v, i) => pb.writeFloatLE(v, i * 4));
  const ib = Buffer.alloc(Math.ceil((idx.length * 2) / 4) * 4); idx.forEach((v, i) => ib.writeUInt16LE(v, i * 2));
  const min = [Infinity, Infinity, Infinity]; const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], pos[i + k]); max[k] = Math.max(max[k], pos[i + k]); }
  const rgb = hexToRgb(colorHex).map((c) => Math.round((c / 255) * 1000) / 1000);
  const gltf = {
    asset: { version: '2.0', generator: 'large-pami mock converter', extras: { demo: true, label: LABEL, shapeKind: kind } },
    scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: kind }],
    meshes: [{ name: kind, primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0, mode: 4 }] }],
    materials: [{ name: 'דמה', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 0.8 } }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max },
      { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' },
    ],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: pb.length, target: 34962 }, { buffer: 0, byteOffset: pb.length, byteLength: idx.length * 2, target: 34963 }],
    buffers: [{ byteLength: pb.length + ib.length, uri: 'data:application/octet-stream;base64,' + Buffer.concat([pb, ib]).toString('base64') }],
  };
  return Buffer.from(JSON.stringify(gltf));
}

// תמונה סטטית של המודל (מבט מהצד) לאישור. עם הכיתוב "מודל דמה" על התמונה עצמה.
async function buildPreview(kind, colorHex) {
  const W = 480; const H = 360;
  const [r, g, b] = hexToRgb(colorHex);
  let wCm; let hCm; let poly;
  if (PROFILES[kind]) {
    const prof = PROFILES[kind];
    wCm = Math.max(...prof.map((p) => p[0])) * 2; hCm = Math.max(...prof.map((p) => p[1]));
    const right = prof.map(([rr, y]) => [rr, y]);
    const left = right.slice().reverse().map(([rr, y]) => [-rr, y]);
    poly = right.concat(left);
  } else {
    [wCm, hCm] = BOXES[kind];
    poly = [[-wCm / 2, 0], [wCm / 2, 0], [wCm / 2, hCm], [-wCm / 2, hCm]];
  }
  const scale = Math.min((W - 120) / wCm, (H - 140) / Math.max(hCm, 1.5));
  const x0 = W / 2; const y0 = H - 70;
  const pts = poly.map(([x, y]) => `${(x0 + x * scale).toFixed(1)},${(y0 - Math.max(y, 0.4) * scale).toFixed(1)}`).join(' ');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#1b1b1b"/><rect x="0" y="${y0}" width="${W}" height="${H - y0}" fill="#262626"/><polygon points="${pts}" fill="rgb(${r},${g},${b})" stroke="#c8a24a" stroke-width="2"/></svg>`);
  const cap = await sharp({ text: { text: `<span foreground="#c8a24a">${LABEL}</span>`, font: 'Heebo Bold 20', fontfile: FONT_FILE, rgba: true, dpi: 72 } }).png().toBuffer();
  const cm = await sharp(cap).metadata();
  const left = Math.max(0, Math.round((W - cm.width) / 2));
  return sharp(svg).composite([{ input: cap, left, top: 18 }]).webp({ quality: 80 }).toBuffer();
}

async function convertMock(ctx) {
  const kind = shapeKindOf(`${ctx.product.name || ''} ${ctx.categoryName || ''}`);
  const color = ctx.variant.colorHex || '#DDDDDD';
  return { shapeKind: kind, model: buildGltf(kind, color), preview: await buildPreview(kind, color) };
}

// ---------------------------------------------------------------------------------------------
// submit
// ---------------------------------------------------------------------------------------------
const pickSources = (images, wanted) => {
  const paths = images.map((im) => im && im.path).filter((p) => typeof p === 'string');
  if (wanted) {
    if (!Array.isArray(wanted) || wanted.length < 1 || wanted.length > MAX_SOURCES || wanted.some((p) => typeof p !== 'string')) throw bad(`sourcePaths: רשימה של 1 עד ${MAX_SOURCES} נתיבים`, 'bad-source-paths');
    if (new Set(wanted).size !== wanted.length) throw bad('sourcePaths: נתיב כפול', 'bad-source-paths');
    for (const p of wanted) if (!paths.includes(p)) throw bad('אפשר לבחור רק תמונות שכבר אושרו לצבע הזה', 'photo-not-of-variant');
    return wanted.slice();
  }
  const main = images.find((im) => im && im.isMain === true && typeof im.path === 'string') || images.find((im) => im && typeof im.path === 'string');
  if (!main) throw new HttpsError('failed-precondition', 'אין תמונה מאושרת לצבע הזה', { reason: 'no-photo' });
  return [main.path];
};

async function createJob(db, { productId, variantId, sourcePaths, createdBy, origin }) {
  const queued = await db.collection('model_jobs').where('status', '==', 'queued').count().get();
  if (queued.data().count >= MAX_QUEUE) throw new HttpsError('resource-exhausted', 'התור מלא. מחכים שיעובדו עבודות קודמות', { reason: 'queue-full' });
  const jref = db.collection('model_jobs').doc();
  return db.runTransaction(async (tx) => {
    const [p, v, same] = await Promise.all([
      tx.get(db.doc('products/' + productId)), tx.get(db.doc(`products/${productId}/product_variants/${variantId}`)),
      tx.get(db.collection('model_jobs').where('productId', '==', productId).where('variantId', '==', variantId).limit(50)),
    ]);
    if (!p.exists || !v.exists) throw new HttpsError('not-found', 'המוצר או הצבע לא נמצאו', { reason: 'no-variant' });
    const act = same.docs.find((d) => ACTIVE.includes(d.get('status')));
    if (act) return { jobId: act.id, status: act.get('status'), deduped: true };
    const paths = pickSources(Array.isArray(v.get('images')) ? v.get('images') : [], sourcePaths);
    const mark = await demoMark(db, tx);
    tx.set(jref, Object.assign({
      productId, variantId, sourcePaths: paths, status: 'queued', modelPath: null, previewPath: null, shapeKind: null, reviewedBy: null,
      origin, createdBy, createdAt: nowIso(), attempts: 0, lockedBy: null, lockUntil: null, errorMessage: null, provider: null,
    }, mark));
    return { jobId: jref.id, status: 'queued', deduped: false };
  });
}

async function submitModelJob(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['productId', 'variantId', 'sourcePaths'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const productId = U.id(input.productId, 'מוצר');
  const variantId = U.id(input.variantId, 'צבע');
  const db = getFirestore();
  const r = await createJob(db, { productId, variantId, sourcePaths: input.sourcePaths == null ? null : input.sourcePaths, createdBy: who.uid, origin: 'manual' });
  const st = providerState();
  // בלי ספק (none) העבודה נשארת בתור וזו לא שגיאה; המנהל רק רואה שעוד אין עיבוד
  return Object.assign(r, { provider: st.provider, processing: st.enabled });
}

// קריאה אוטומטית אחרי אישור צילום (assignProductPhoto). כישלון כאן לא מכשיל את אישור הצילום.
async function submitAfterPhotoApproval(db, { productId, variantId, path: photoPath, uid }) {
  return createJob(db, { productId, variantId, sourcePaths: photoPath ? [photoPath] : null, createdBy: uid, origin: 'auto' });
}

// ---------------------------------------------------------------------------------------------
// עיבוד
// ---------------------------------------------------------------------------------------------
async function claim(db, ref, runId, now) {
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const st = s.get('status');
    const lockUntil = Number(s.get('lockUntil')) || 0;
    if (!(st === 'queued' || (st === 'processing' && lockUntil <= now))) return null;
    // תפיסה שפגה אחרי שכל הניסיונות כבר נוצלו: לא תופסים שוב, אלא מסמנים failed
    if (st === 'processing' && (Number(s.get('attempts')) || 0) >= MAX_ATTEMPTS) {
      tx.update(ref, { status: 'failed', lockedBy: null, lockUntil: null, errorMessage: 'ההמרה נכשלה: העיבוד נתקע ופג זמנו אחרי ' + MAX_ATTEMPTS + ' ניסיונות' });
      return null;
    }
    const attempts = (Number(s.get('attempts')) || 0) + 1;
    tx.update(ref, { status: 'processing', lockedBy: runId, lockUntil: now + LEASE_MS, attempts, startedAt: nowIso(now) });
    return { id: ref.id, data: Object.assign({}, s.data(), { attempts }) };
  });
}

async function processOne(db, bucket, job, runId, now, convert, stats) {
  const ref = db.doc('model_jobs/' + job.id);
  const d = job.data;
  try {
    const [p, v] = await Promise.all([db.doc('products/' + d.productId).get(), db.doc(`products/${d.productId}/product_variants/${d.variantId}`).get()]);
    if (!p.exists || !v.exists) throw new Error('המוצר או הצבע כבר לא קיימים');
    for (const sp of d.sourcePaths || []) { const [ex] = await bucket.file(sp).exists(); if (!ex) throw new Error('קובץ המקור חסר: ' + sp); }
    let categoryName = '';
    if (p.get('categoryId')) { const c = await db.doc('categories/' + p.get('categoryId')).get(); categoryName = c.exists ? c.get('name') || '' : ''; }
    const out = await convert({ job: d, product: p.data(), variant: v.data(), categoryName });
    stats.converted += 1;
    const pp = pendingPaths(job.id);
    await bucket.file(pp.model).save(out.model, { contentType: 'model/gltf+json', resumable: false });
    await bucket.file(pp.preview).save(out.preview, { contentType: 'image/webp', resumable: false });
    return await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (s.get('status') !== 'processing' || s.get('lockedBy') !== runId) return 'lost';
      tx.update(ref, { status: 'ready_for_review', modelPath: pp.model, previewPath: pp.preview, shapeKind: out.shapeKind, provider: 'mock', lockedBy: null, lockUntil: null, errorMessage: null, processedAt: nowIso() });
      return 'ready';
    });
  } catch (e) {
    // תקלה: עד 3 ניסיונות (חוזרת ל-queued), אחר כך failed עם הודעה בעברית. רק מי שעדיין מחזיק בתפיסה כותב.
    return db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (s.get('status') !== 'processing' || s.get('lockedBy') !== runId) return 'lost';
      const final = (Number(s.get('attempts')) || 0) >= MAX_ATTEMPTS;
      tx.update(ref, { status: final ? 'failed' : 'queued', lockedBy: null, lockUntil: null, errorMessage: final ? 'ההמרה נכשלה: ' + String(e && e.message ? e.message : e).slice(0, 200) : null });
      return final ? 'failed' : 'requeued';
    });
  }
}

// opts: { env, now (ms), batch, concurrency, convert }. מחזיר ספירות. none: { enabled: false } בלי שום קריאה למסד.
async function runModelJobs(db, bucket, opts) {
  const o = opts || {};
  const st = providerState(o.env);
  const res = { provider: st.provider, enabled: st.enabled, refused: st.error ? st.error.reason : null, claimed: 0, ready: 0, failed: 0, requeued: 0, lost: 0 };
  if (!st.enabled) return res;
  const now = o.now === undefined ? Date.now() : o.now;
  const batch = o.batch || BATCH;
  const convert = o.convert || convertMock;
  const stats = o.stats || { converted: 0 };
  const runId = crypto.randomBytes(8).toString('hex');
  const [q, stale] = await Promise.all([
    db.collection('model_jobs').where('status', '==', 'queued').limit(batch).get(),
    db.collection('model_jobs').where('status', '==', 'processing').limit(batch).get(),
  ]);
  const refs = q.docs.map((d) => d.ref).concat(stale.docs.filter((d) => (Number(d.get('lockUntil')) || 0) <= now).map((d) => d.ref)).slice(0, batch);
  // סדר אקראי: שתי ריצות במקביל לא נלחמות על אותה עבודה באותו רגע, וכל אחת תופסת חלק אחר
  for (let i = refs.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [refs[i], refs[j]] = [refs[j], refs[i]]; }
  let next = 0;
  const worker = async () => {
    while (next < refs.length) {
      const ref = refs[next++];
      const job = await claim(db, ref, runId, now);
      if (!job) continue;
      res.claimed += 1;
      const r = await processOne(db, bucket, job, runId, now, convert, stats);
      if (r === 'ready') res.ready += 1; else if (r === 'failed') res.failed += 1; else if (r === 'requeued') res.requeued += 1; else res.lost += 1;
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.concurrency || CONCURRENCY, refs.length) }, worker));
  return res;
}

// ---------------------------------------------------------------------------------------------
// אישור / דחייה
// ---------------------------------------------------------------------------------------------
async function reviewModelJob(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['jobId', 'decision', 'note'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const jobId = U.id(input.jobId, 'עבודה');
  if (!['approve', 'reject'].includes(input.decision)) throw bad('decision: approve או reject', 'bad-decision');
  if (input.note != null && typeof input.note !== 'string') throw bad('note: טקסט', 'bad-note');
  const note = input.note == null ? null : input.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 300);
  const db = getFirestore();
  const jref = db.doc('model_jobs/' + jobId);
  const notReady = (s) => new HttpsError('failed-precondition', s === 'approved' || s === 'rejected' ? 'העבודה הזו כבר טופלה' : 'העבודה עדיין לא מוכנה לאישור', { reason: s === 'approved' || s === 'rejected' ? 'job-done' : 'not-ready' });
  const js = await jref.get();
  if (!js.exists) throw new HttpsError('not-found', 'העבודה לא נמצאה', { reason: 'no-job' });
  if (js.get('status') !== 'ready_for_review') throw notReady(js.get('status'));
  const audit = () => db.collection('audit_log').doc();

  if (input.decision === 'reject') {
    return db.runTransaction(async (tx) => {
      const s = await tx.get(jref);
      if (s.get('status') !== 'ready_for_review') throw notReady(s.get('status'));
      tx.update(jref, { status: 'rejected', reviewedBy: who.uid, reviewedAt: nowIso(), reviewNote: note });
      tx.set(audit(), { actorUid: who.uid, action: 'model_reject', target: 'model_jobs/' + jobId, before: { status: 'ready_for_review' }, after: { status: 'rejected' }, at: nowIso() });
      return { jobId, status: 'rejected' };
    });
  }
  const pp = pendingPaths(jobId); const ap = approvedPaths(jobId);
  if (js.get('modelPath') !== pp.model || js.get('previewPath') !== pp.preview) throw new HttpsError('failed-precondition', 'חסרים קבצים לעבודה הזו', { reason: 'no-files' });
  const vref = db.doc(`products/${js.get('productId')}/product_variants/${js.get('variantId')}`);
  if (!(await vref.get()).exists) throw new HttpsError('not-found', 'המוצר או הצבע כבר לא קיימים', { reason: 'no-variant' });
  for (const k of ['model', 'preview']) {
    await bucket.file(pp[k]).copy(bucket.file(ap[k]));
    await bucket.file(ap[k]).setMetadata({ contentType: k === 'model' ? 'model/gltf+json' : 'image/webp', cacheControl: 'public, max-age=31536000' });
  }
  try {
  return await db.runTransaction(async (tx) => {
    const [s, v] = await Promise.all([tx.get(jref), tx.get(vref)]);
    if (s.get('status') !== 'ready_for_review') throw notReady(s.get('status'));
    if (!v.exists) throw new HttpsError('not-found', 'המוצר או הצבע כבר לא קיימים', { reason: 'no-variant' });
    const model3d = { jobId, path: ap.model, previewPath: ap.preview, shapeKind: s.get('shapeKind'), provider: s.get('provider'), isDemo: s.get('provider') === 'mock', approvedAt: nowIso() };
    tx.update(jref, { status: 'approved', reviewedBy: who.uid, reviewedAt: nowIso(), reviewNote: note, modelPath: ap.model, previewPath: ap.preview });
    tx.update(vref, { model3d });
    tx.set(audit(), { actorUid: who.uid, action: 'model_approve', target: 'model_jobs/' + jobId, before: { status: 'ready_for_review' }, after: { status: 'approved', modelPath: ap.model }, at: nowIso() });
    return { jobId, status: 'approved', model3d };
  });
  } catch (e) {
    // האישור נכשל או שהעבודה נדחתה באמצע: מוחקים את העותק הציבורי שכבר הועתק, אלא אם קריאה אחרת אישרה אותה בינתיים
    try {
      if ((await jref.get()).get('status') !== 'approved') await Promise.all(['model', 'preview'].map((k) => bucket.file(ap[k]).delete({ ignoreNotFound: true })));
    } catch (e2) { console.warn('model approve cleanup failed:', e2 && e2.message); }
    throw e;
  }
}

module.exports = {
  submitModelJob, reviewModelJob, runModelJobs, submitAfterPhotoApproval,
  providerState, shapeKindOf, buildGltf, buildPreview, convertMock, pendingPaths, approvedPaths,
  _internal: { claim },
  STATUS, SHAPES, MAX_ATTEMPTS, LEASE_MS, MAX_QUEUE, LABEL,
};
