'use strict';
// שלב 4.3: עיצוב עם ההזמנה – תמונת העיצוב ושורת "סידור מקום" לעובד (אפיון 19 יג, 20.4, הכרעה 60; תוכנית 4.3).
//
// מה קורה כשהלקוח מזמין מעיצוב שמור (createOrder עם designId):
//   1. בודקים שהעיצוב קיים ושייך ללקוח המחובר (table_designs/{designId}.ownerUid). גולש, עיצוב של אחר ועיצוב שלא קיים –
//      אותה תשובה ("העיצוב לא נמצא"), כדי שלא יהיה אפשר לגלות אם עיצוב של מישהו אחר קיים.
//   2. השרת מצייר בעצמו את תמונת העיצוב, מלמעלה, מתוך שדות העיצוב (צורה, מידות, מקומות וסידור המקום) – בעזרת אותו מנוע
//      סידור של האתר (lib/shared/table-layout.js, עותק זהה של site/src). **פריטי ההשלמה (staging) לא נקראים בכלל**,
//      והתמונה לא נבנית מקובץ שהדפדפן שולח. אין בתמונה טקסט, מחיר או עלות.
//   3. התמונה נשמרת ב-Storage: orders/{orderId}/design/design.png. לידה, ב-orders/{orderId}/attachments/design,
//      השורה "סידור מקום: כוס – …; מפיון – …". עובד פעיל קורא את שניהם רק כשההזמנה פתוחה (הכללים).
//   4. עיצוב שמקורו בצילום של הלקוח (יש בו photoPath או corners): התמונה נשמרת רק אם הלקוח סימן "לצרף את התמונה להזמנה"
//      (attachDesignPhoto: true). גם אז זו רק תמונת העיצוב שהשרת צייר – **הצילום של הלקוח (customer_tables/) לא נקרא,
//      לא מועתק ולא מצורף לעולם** (20.4, ב19). בלי הסימון: אין שום קובץ, ונשארת רק שורת הטקסט.
//   4א. (סבב 2) גולש, או לקוח שלא שמר את העיצוב: הדפדפן שולח את העיצוב עצמו (design – אותו מבנה של העורך, editor-design.js).
//      השרת בודק אותו ב-parseDesign ומצייר בעצמו, בדיוק כמו בעיצוב שמור. אין בזה קובץ מהדפדפן, אין צילום ואין מחיר.
//   4ב. (סבב 2) עיצוב מצילום שאין בו תכנון שולחן (טיוטה של "השולחן שלי בצילום" – רק צילום ופינות): אין מה לצייר בלי הצילום,
//      ולכן לא מצורף כלום (גם עם הסימון). ההזמנה עוברת, ו-orders.designId נשמר.
//   5. orders.designId, ו-orders.source לפי מקור ההזמנה (inspiration / list / assistant) כשהדפדפן שולח אותו. בלי – 'site', כמו קודם.
//
// הזמנה בלי designId ובלי source: הקוד הזה לא עושה כלום, וההזמנה בדיוק כמו קודם.

const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { HttpsError } = require('firebase-functions/v2/https');
const { getStorage } = require('firebase-admin/storage');
const { FieldValue } = require('firebase-admin/firestore');
const VL = require('./visitorLimit');

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
// orders.source – מקור ההזמנה (חוזה שמות 3–5). 'site' ו-'staff' כבר קיימים: הערוץ (האתר / הצוות). הם לא מתקבלים מהדפדפן.
const ORIGINS = ['inspiration', 'list', 'assistant'];
const ATTACHMENT_ID = 'design';
const imagePathOf = (orderId) => `orders/${orderId}/design/design.png`;
const MAX_SIDE_PX = 1600;  // הצלע הארוכה של התמונה, לכל היותר
const PX_PER_CM = 4;       // קנה מידה רגיל (שולחן 180 ס"מ ← 720 פיקסלים)
const PAD_CM = 25;         // שוליים סביב התרשים, כמו בעורך (4.2א)

// הספרייה המשותפת היא ESM. נטענת פעם אחת.
let sharedP = null;
function shared() {
  if (!sharedP) {
    const url = (f) => pathToFileURL(path.join(__dirname, 'shared', f)).href;
    sharedP = Promise.all([import(url('table-layout.js')), import(url('editor-design.js'))]).then(([L, E]) => ({ L, E }));
  }
  return sharedP;
}

// ה-bucket של האתר (index.js קובע אותו, כמו לשאר הפונקציות: siteBucket)
let bucketFn = () => getStorage().bucket();
function setBucket(fn) { if (typeof fn === 'function') bucketFn = fn; }

const bad = (msg, reason) => new HttpsError('invalid-argument', msg, { reason });
const notFound = () => new HttpsError('not-found', 'העיצוב לא נמצא. אפשר להזמין גם בלי העיצוב', { reason: 'design-not-found' });

// ---- קלט: designId, attachDesignPhoto, source. כל השדות לא חובה ----
function parseInput(input) {
  const out = { designId: null, design: null, attachPhoto: false, origin: null };
  if (input.designId != null) {
    if (typeof input.designId !== 'string' || !ID_RE.test(input.designId)) throw bad('מזהה העיצוב לא תקין', 'bad-design-id');
    out.designId = input.designId;
  }
  if (input.design != null) {
    if (typeof input.design !== 'object' || Array.isArray(input.design)) throw bad('העיצוב לא תקין', 'bad-design');
    if (out.designId) throw bad('שולחים מזהה עיצוב או עיצוב, לא את שניהם', 'bad-input');
    if (JSON.stringify(input.design).length > 20000) throw bad('העיצוב גדול מדי', 'bad-design');
    strictDesignShape(input.design);
    out.design = input.design;
  }
  if (input.attachDesignPhoto != null) {
    if (typeof input.attachDesignPhoto !== 'boolean') throw bad('attachDesignPhoto: כן או לא', 'bad-input');
    if (input.attachDesignPhoto && !out.designId) throw bad('אין עיצוב לצרף', 'bad-input');
    out.attachPhoto = input.attachDesignPhoto;
  }
  if (input.source != null) {
    if (!ORIGINS.includes(input.source)) throw bad('מקור ההזמנה לא מוכר', 'bad-source');
    out.origin = input.source;
  }
  return out;
}

// (סבב 3) רק השדות שהעורך שולח, בכל רמה. שדה לא מוכר, או מבנה לא נכון (למשל dims שהוא רשימה) – נדחה, ולא נזרק בשקט.
const DESIGN_KEYS = ['shape', 'dims', 'seats', 'placeSetting', 'items', 'staging', 'sourceInspirationId'];
const DIM_KEYS_ALL = ['lengthCm', 'widthCm', 'stemCm', 'diameterCm'];
const PS_KEYS = ['glassPosition', 'napkinPosition', 'napkinFold'];
const ITEM_KEYS_D = ['productId', 'variantId'];
const STAGING_KEYS = ['drinks', 'rolls', 'salads'];
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
function onlyKeys(v, allowed, label) {
  if (!plain(v)) throw bad(`העיצוב לא תקין (${label})`, 'bad-design');
  for (const k of Object.keys(v)) if (!allowed.includes(k)) throw bad(`שדה לא מוכר בעיצוב: ${String(k).slice(0, 40)}`, 'bad-design');
}
function strictDesignShape(d) {
  onlyKeys(d, DESIGN_KEYS, 'design');
  if (d.dims != null) onlyKeys(d.dims, DIM_KEYS_ALL, 'dims');
  if (d.placeSetting != null) onlyKeys(d.placeSetting, PS_KEYS, 'placeSetting');
  if (d.staging != null) { onlyKeys(d.staging, STAGING_KEYS, 'staging'); for (const k of Object.keys(d.staging)) if (typeof d.staging[k] !== 'boolean') throw bad('העיצוב לא תקין (staging)', 'bad-design'); }
  if (d.items != null) {
    if (!Array.isArray(d.items)) throw bad('העיצוב לא תקין (items)', 'bad-design');
    for (const it of d.items) onlyKeys(it, ITEM_KEYS_D, 'items');
  }
}

const fromCustomerPhoto = (d) => (typeof d.photoPath === 'string' && d.photoPath !== '') || d.corners != null;

// ---- טעינת העיצוב והחלטה מה מצרפים. נקרא לפני שההזמנה נוצרת, כך שעיצוב לא תקין עוצר לפני כל כתיבה ----
// (סבב 3) עיצוב שנשלח בבקשה: מגבלה לכל מבקר (limits.orderDesignPerHour, 20) ותקרה לכל האתר (limits.orderDesignSitePerHour, 600),
// lib/visitorLimit.js. מעבר למגבלה **לא מכשיל את ההזמנה**: היא נשמרת בלי העיצוב (rateLimited), עם אירוע ביומן.
async function designSlotOk(db, request, nowMs) {
  try {
    await VL.takeVisitorSlot(db, nowMs, {
      site: 'order_design', docId: 'rate_order_design_' + VL.hashOf(VL.visitorKey(request)), kind: 'order_design_rate',
      limitKey: 'limits.orderDesignPerHour', def: 20, max: 10000, message: () => 'יותר מדי עיצובים בשעה',
    });
    return true;
  } catch (e) { return false; }
}
async function loadForOrder(db, buyer, parsed, request, nowMs = Date.now()) {
  if (parsed.design) { // עיצוב שנשלח בבקשה (גולש / לא נשמר): אין צילום, ולכן תמיד מצויר
    const { L, E } = await shared();
    let design;
    try { design = E.parseDesign(parsed.design); } catch (e) { throw bad('העיצוב לא תקין, ולכן אי אפשר לצרף אותו להזמנה', 'bad-design'); }
    // === שלב 5.6א – התחלה === מעבר למגבלה: לא מציירים (זה החלק היקר), אבל שורת סידור המקום (טקסט) כן נשמרת, והלקוח מקבל הודעה
    if (!(await designSlotOk(db, request, nowMs))) return { designId: null, design, rateLimited: true, fromCustomerPhoto: false, attachImage: false, placeSettingText: L.describePlaceSetting(design.placeSetting) };
    // === שלב 5.6א – סוף ===
    return { designId: null, design, fromCustomerPhoto: false, attachImage: true, placeSettingText: L.describePlaceSetting(design.placeSetting) };
  }
  if (!parsed.designId) return null;
  if (!buyer || !buyer.uid) throw notFound(); // לגולש אין עיצוב במסד (העיצוב שלו נשמר במכשיר)
  const snap = await db.doc('table_designs/' + parsed.designId).get();
  if (!snap.exists || snap.get('ownerUid') !== buyer.uid) throw notFound();
  const data = snap.data();
  const { L, E } = await shared();
  const photo = fromCustomerPhoto(data);
  let design;
  try { design = E.fromDesignDoc(data); } catch (e) {
    // טיוטה של צילום בלי תכנון שולחן: לא מצרפים כלום (לא משתמשים בצילום), וההזמנה ממשיכה
    if (photo) return { designId: parsed.designId, design: null, fromCustomerPhoto: true, attachImage: false, placeSettingText: null };
    throw bad('העיצוב לא תקין, ולכן אי אפשר לצרף אותו להזמנה', 'bad-design');
  }
  return {
    designId: parsed.designId,
    design,
    fromCustomerPhoto: photo,
    attachImage: !photo || parsed.attachPhoto === true,
    placeSettingText: L.describePlaceSetting(design.placeSetting),
  };
}

// ---- ציור תמונת העיצוב (SVG ← PNG). design = עיצוב נקי מ-parseDesign. שדה staging לא נקרא כאן בכלל ----
const r2 = (v) => Math.round(v * 100) / 100;
const pts = (a) => a.map((p) => `${r2(p[0])},${r2(p[1])}`).join(' ');
const COLORS = {
  background: '#ffffff', cloth: { fill: '#ffffff', stroke: '#B9B0A8' }, table: { fill: '#E9D5C0', stroke: '#8C6F55' }, seam: '#8C6F55',
  chair: { fill: '#F3EAE3', stroke: '#6A625D' }, plate: { fill: '#ffffff', stroke: '#6A625D' }, cutlery: { fill: '#9aa0a6', stroke: '#5f6368' },
  glass: { fill: '#cfe8f6', stroke: '#2f6f8f' }, napkin: { fill: '#FDE8DF', stroke: '#B5432A' },
};
async function designSvg(design) {
  const { L } = await shared();
  const lay = L.layoutTable({ shape: design.shape, seats: design.seats, ...design.dims });
  const xs = [lay.bbox.x, lay.bbox.x + lay.bbox.w]; const ys = [lay.bbox.y, lay.bbox.y + lay.bbox.h];
  for (const s of lay.seats) for (const [x, y] of s.chair) { xs.push(x); ys.push(y); }
  const x0 = Math.min(...xs) - PAD_CM; const y0 = Math.min(...ys) - PAD_CM;
  const wCm = Math.max(...xs) + PAD_CM - x0; const hCm = Math.max(...ys) + PAD_CM - y0;
  const scale = Math.min(PX_PER_CM, MAX_SIDE_PX / Math.max(wCm, hCm));
  const W = Math.max(1, Math.round(wCm * scale)); const H = Math.max(1, Math.round(hCm * scale));
  const out = [];
  const C = COLORS;
  out.push(`<rect x="${r2(x0)}" y="${r2(y0)}" width="${r2(wCm)}" height="${r2(hCm)}" fill="${C.background}"/>`);
  if (lay.cloth.circle) out.push(`<circle cx="${lay.cloth.cx}" cy="${lay.cloth.cy}" r="${lay.cloth.r}" fill="${C.cloth.fill}" stroke="${C.cloth.stroke}" stroke-width="0.8"/>`);
  else out.push(`<polygon points="${pts(lay.cloth)}" fill="${C.cloth.fill}" stroke="${C.cloth.stroke}" stroke-width="0.8"/>`);
  for (const s of lay.seats) out.push(`<polygon points="${pts(s.chair)}" fill="${C.chair.fill}" stroke="${C.chair.stroke}" stroke-width="0.6"/>`);
  for (const t of lay.tables) {
    out.push(t.circle
      ? `<circle cx="${t.cx}" cy="${t.cy}" r="${t.r}" fill="${C.table.fill}" stroke="${C.table.stroke}" stroke-width="0.8"/>`
      : `<rect x="${t.x}" y="${t.y}" width="${t.w}" height="${t.h}" rx="3" fill="${C.table.fill}" stroke="${C.table.stroke}" stroke-width="0.8"/>`);
  }
  for (const m of lay.seams) out.push(`<line x1="${m.x1}" y1="${m.y1}" x2="${m.x2}" y2="${m.y2}" stroke="${C.seam}" stroke-width="0.8" stroke-dasharray="3 2"/>`);
  // סט לכל סועד, לפי סידור המקום שנבחר (אותו חישוב של העורך)
  const sets = L.placeSettingsForSeats(lay.seats, design.placeSetting);
  sets.forEach((set, i) => {
    const s = lay.seats[i];
    const ang = r2((Math.atan2(-s.nx, s.ny) * 180) / Math.PI);
    for (const it of set.items) {
      const c = it.kind === 'fork' || it.kind === 'knife' ? C.cutlery : C[it.kind];
      const sw = it.kind === 'fork' || it.kind === 'knife' ? 0.3 : 0.5;
      if (it.shape === 'circle') out.push(`<circle cx="${it.x}" cy="${it.y}" r="${it.w / 2}" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}"/>`);
      else out.push(`<rect x="${r2(it.x - it.w / 2)}" y="${r2(it.y - it.h / 2)}" width="${it.w}" height="${it.h}" rx="1" transform="rotate(${ang} ${it.x} ${it.y})" fill="${c.fill}" stroke="${c.stroke}" stroke-width="${sw}"/>`);
    }
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${r2(x0)} ${r2(y0)} ${r2(wCm)} ${r2(hCm)}">${out.join('')}</svg>`;
  return { svg, width: W, height: H, viewBox: { x: x0, y: y0, w: wCm, h: hCm } };
}
let sharpReady = false;
async function renderDesignPng(design) {
  const sharp = require('sharp');
  // (סבב 3) ציור אחד לא מפעיל כמה ליבות, ובלי מטמון של libvips – כדי שהזיכרון יישאר צפוי (חל על כל העותק של createOrder)
  if (!sharpReady) { sharp.concurrency(1); sharp.cache(false); sharpReady = true; }
  const { svg, width, height } = await designSvg(design);
  const png = await sharp(Buffer.from(svg), { density: 72 }).flatten({ background: '#ffffff' }).png({ compressionLevel: 9 }).toBuffer();
  return { png, width, height };
}

// ---- (סבב 3) הגבלת ציורים בו-זמנית בכל עותק: לכל היותר 2 ציורים, ותור קצר של 4 עם המתנה של עד 4 שניות ----
// תור מלא, או המתנה ארוכה מדי: ההזמנה נשמרת בלי design.png ומסומנת orders.designImagePending, עם אירוע ביומן.
// retryDesignImages (מתוזמן) מצייר אחר כך את מה שחסר. תור מלא **לעולם לא מכשיל הזמנה**.
const LIMITS = { max: 2, queue: 4, waitMs: 4000 };
const sem = { active: 0, waiting: [], maxSeen: 0 };
function acquire(lim = LIMITS) {
  return new Promise((resolve) => {
    let done = false;
    const release = () => { if (done) return; done = true; const w = sem.waiting.shift(); if (w) { clearTimeout(w.t); w.go(); } else sem.active--; };
    const grant = () => { sem.maxSeen = Math.max(sem.maxSeen, sem.active); resolve(release); };
    if (sem.active < lim.max) { sem.active++; return grant(); }
    if (sem.waiting.length >= lim.queue) return resolve(null);
    const w = { go: () => grant() }; // המקום עובר ישירות מהמשחרר לממתין (active לא יורד)
    w.t = setTimeout(() => { const i = sem.waiting.indexOf(w); if (i >= 0) sem.waiting.splice(i, 1); resolve(null); }, lim.waitMs);
    sem.waiting.push(w);
  });
}
// מצייר ושומר, בתוך ההגבלה. מחזיר את הנתיב, או null אם לא היה מקום או שהציור נכשל (ההזמנה ממשיכה בכל מקרה)
async function renderAndSave(orderId, design, lim) {
  const release = await acquire(lim);
  if (!release) return { path: null, reason: 'busy' };
  try {
    const { png } = await renderDesignPng(design);
    const path = imagePathOf(orderId);
    await bucketFn().file(path).save(png, { resumable: false, contentType: 'image/png', metadata: { cacheControl: 'private, max-age=0' } });
    return { path, reason: null };
  } catch (e) {
    console.error('orderDesign: render failed', orderId, e && e.message);
    return { path: null, reason: 'render-failed' };
  } finally { release(); }
}
// מה שצריך לציור בלבד (בלי staging ובלי מוצרים) – נשמר במסמך המצורף רק כשהתמונה חסרה, לציור החוזר
const snapshotOf = (d) => ({ shape: d.shape, dims: d.dims, seats: d.seats, placeSetting: d.placeSetting });

// ---- כתיבה בזמן יצירת ההזמנה (placeOrder, לפני ה-commit). b = ה-batch של ההזמנה ----
// הקובץ נשמר לפני ה-commit. אם ה-commit נכשל, נשאר קובץ בלי הזמנה: עובד לא קורא אותו (אין מסמך הזמנה פתוחה), רק מנהל.
async function writeForOrder(b, orderRef, order, d, at, demo, lim) {
  if (d.designId) order.designId = d.designId;
  const event = (type, data) => b.set(orderRef.firestore.collection(`${orderRef.path}/order_events`).doc(), Object.assign({
    type, fromStatus: order.status || null, toStatus: order.status || null, actorUid: null, actorRole: 'system', at, data, visibility: 'manager',
  }, demo));
  // === שלב 5.6א – התחלה === מעבר למגבלה: אירוע ביומן, ואחריו המסמך המצורף בלי תמונה (imageSkipped), עם שורת סידור המקום
  if (d.rateLimited) { event('design_skipped', { reason: 'rate-limited' }); if (!d.design) return null; }
  // === שלב 5.6א – סוף ===
  if (!d.design) return null; // אין תכנון לצייר (4ב)
  let imagePath = null; let pending = false;
  if (d.attachImage) {
    const r = await renderAndSave(orderRef.id, d.design, lim);
    imagePath = r.path;
    if (!imagePath) { pending = true; order.designImagePending = true; event('design_image_pending', { reason: r.reason }); }
  }
  b.set(orderRef.firestore.doc(`${orderRef.path}/attachments/${ATTACHMENT_ID}`), Object.assign({
    kind: 'design', designId: d.designId, imagePath, placeSettingText: d.placeSettingText,
    tableShape: d.design.shape, seats: d.design.seats, fromCustomerPhoto: d.fromCustomerPhoto,
    imageWithheld: d.fromCustomerPhoto && !d.attachImage, createdAt: at,
  }, pending ? { imagePending: true, designSnapshot: snapshotOf(d.design) } : {}, d.rateLimited ? { imageSkipped: 'rate-limited' } : {} /* שלב 5.6א */, demo));
  return imagePath;
}

// ---- retryDesignImages (מתוזמן): מצייר את התמונות שחסרו כי התור היה מלא. עד limit הזמנות בכל ריצה ----
// ריצה כפולה בטוחה: אותו נתיב קובץ, והעדכון בטרנזקציה בודק שהתמונה עוד חסרה.
// === שלב 5.6א – התחלה === מונה ניסיונות ודילוג על הזמנות שבוטלו:
//   - הזמנה שבוטלה (status = cancelled) – לא מציירים. הסימון designImagePending יורד, והמסמך המצורף נשאר כמו שהוא (skippedCancelled).
//   - ציור שנכשל – attachments/design.imageAttempts עולה ב-1. אחרי RETRY_MAX ניסיונות שנכשלו מפסיקים: הסימון יורד,
//     במסמך המצורף imageFailed=true והודעה בעברית (imageError), ואירוע design_image_failed ביומן ההזמנה (למנהל). שורת סידור המקום נשארת.
const RETRY_MAX = 5;
const IMAGE_FAILED_TEXT = 'לא הצלחנו לצייר את תמונת העיצוב להזמנה הזו. סידור המקום נשמר בטקסט, ואפשר לפתוח את העיצוב מהעגלה של הלקוח או לבקש ממנו צילום.';
async function noteRetryFailure(db, o, attRef, reason) {
  let gaveUp = false;
  await db.runTransaction(async (tx) => {
    const a = await tx.get(attRef);
    if (!a.exists || a.get('imagePending') !== true) return;
    const n = (Number.isInteger(a.get('imageAttempts')) ? a.get('imageAttempts') : 0) + 1;
    if (n < RETRY_MAX) { tx.update(attRef, { imageAttempts: n }); return; }
    gaveUp = true;
    const at = new Date().toISOString();
    tx.update(attRef, { imageAttempts: n, imagePending: FieldValue.delete(), designSnapshot: FieldValue.delete(), imageFailed: true, imageError: IMAGE_FAILED_TEXT });
    tx.update(o.ref, { designImagePending: FieldValue.delete() });
    tx.set(db.collection(`${o.ref.path}/order_events`).doc(), Object.assign({
      type: 'design_image_failed', fromStatus: o.get('status') || null, toStatus: o.get('status') || null, actorUid: null, actorRole: 'system', at,
      data: { reason, attempts: n }, visibility: 'manager',
    }, o.get('isDemo') === true ? { isDemo: true } : {}));
  });
  return gaveUp;
}
// === שלב 5.6א – סוף ===
async function retryDesignImages(db, opts = {}) {
  const limit = opts.limit || 20;
  const q = await db.collection('orders').where('designImagePending', '==', true).limit(limit).get();
  const out = { scanned: q.size, rendered: 0, cleared: 0, failed: 0, gaveUp: 0, skippedCancelled: 0 }; // שלב 5.6א: gaveUp, skippedCancelled
  const { E } = await shared();
  for (const o of q.docs) {
    // === שלב 5.6א – התחלה === הזמנה שבוטלה – לא מציירים
    if (o.get('status') === 'cancelled') { await o.ref.update({ designImagePending: FieldValue.delete() }); out.skippedCancelled++; continue; }
    // === שלב 5.6א – סוף ===
    const attRef = db.doc(`${o.ref.path}/attachments/${ATTACHMENT_ID}`);
    const att = await attRef.get();
    let design = null;
    try { design = att.exists && att.get('imagePending') === true ? E.parseDesign({ ...att.get('designSnapshot'), items: [] }) : null; } catch (e) { design = null; }
    if (!design) { await o.ref.update({ designImagePending: FieldValue.delete() }); out.cleared++; continue; }
    const r = await renderAndSave(o.id, design, { max: LIMITS.max, queue: 1000, waitMs: 120000 });
    if (!r.path) { out.failed++; if (await noteRetryFailure(db, o, attRef, r.reason)) out.gaveUp++; continue; } // שלב 5.6א
    await db.runTransaction(async (tx) => {
      const a = await tx.get(attRef);
      if (!a.exists || a.get('imagePending') !== true) return;
      tx.update(attRef, { imagePath: r.path, imagePending: FieldValue.delete(), designSnapshot: FieldValue.delete(), imageRenderedAt: new Date().toISOString() });
      tx.update(o.ref, { designImagePending: FieldValue.delete() });
    });
    out.rendered++;
  }
  return out;
}

// === שלב 5.6א – התחלה === הודעה ללקוח בתשובת createOrder כשהעיצוב עבר את המגבלה (designNotice). בלי – התשובה כמו קודם
const RATE_LIMITED_NOTICE = 'תמונת העיצוב לא צורפה להזמנה, כי נשלחו הרבה עיצובים בזמן קצר. סידור המקום נשמר בהזמנה. אם חשוב לכם שהחנות תראה את התמונה, כתבו לנו.';
function withNotice(res, d) {
  if (!d || d.rateLimited !== true || !res || typeof res !== 'object') return res;
  return Object.assign({}, res, { designNotice: RATE_LIMITED_NOTICE });
}
// === שלב 5.6א – סוף ===
module.exports = { withNotice, RATE_LIMITED_NOTICE /* שלב 5.6א */, parseInput, loadForOrder, writeForOrder, retryDesignImages, setBucket, renderDesignPng, designSvg, imagePathOf, shared, ORIGINS, ATTACHMENT_ID, LIMITS, RETRY_MAX /* שלב 5.6א */, _test: { acquire, sem, renderAndSave } };
