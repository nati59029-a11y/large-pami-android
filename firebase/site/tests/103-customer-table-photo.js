'use strict';
// שלב 4.4 (המתאם הריץ אותו כ-4.6): "השולחן שלי בצילום" – השרת (functions/lib/customerTables.js), אפיון 20.3–20.4, ב19.
// חלק 1 – יחידה בלי מסד: ניקוי הקובץ (GPS, סוג לפי תוכן, גדלים), פינות, תוקף, וזמן התפוגה בקישור.
// חלק 2 – מול האמולטור: אישור העלאה חד-פעמי, ניקוי ומחיקת המקור, מי רואה, 10 ביום, פינות, מחיקה וניקוי מתוזמן עם שעון מוזז.
// כל התמונות נוצרות כאן ב-sharp (צבע אחיד או רעש). אין הורדה מהאינטרנט, ואין שום פנייה לשירות חיצוני.

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const M = require('./gemini-mock');
const CT = require('../functions/lib/customerTables');

const FUNCS = path.join(H.ROOT, 'functions');
const sharp = require(require.resolve('sharp', { paths: [FUNCS] }));
const T = CT._test;
const HEB = /[֐-׿]/;
const MB = 1024 * 1024;
const DAY = 24 * 3600 * 1000;

// ---- EXIF: האם יש מצביע ל-GPS (תג 0x8825 ב-IFD0). כמו ב-98 ----
function exifHasGps(exif) {
  if (!exif || exif.length < 14) return false;
  const o = exif.slice(0, 6).toString('latin1') === 'Exif\0\0' ? 6 : 0;
  const le = exif.slice(o, o + 2).toString('latin1') === 'II';
  const u16 = (p) => (le ? exif.readUInt16LE(p) : exif.readUInt16BE(p));
  const u32 = (p) => (le ? exif.readUInt32LE(p) : exif.readUInt32BE(p));
  const ifd0 = o + u32(o + 4);
  const n = u16(ifd0);
  for (let i = 0; i < n; i++) if (u16(ifd0 + 2 + i * 12) === 0x8825) return true;
  return false;
}
async function jpegWithGps(w, h) {
  return sharp({ create: { width: w, height: h, channels: 3, background: { r: 120, g: 90, b: 60 } } }).jpeg()
    .withExif({ IFD0: { Make: 'TestCam', Model: 'GPS-Test' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '31/1 44/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '35/1 0/1 0/1' } })
    .toBuffer();
}
const FAKE_HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'latin1'), Buffer.from([0, 0, 0, 0]), Buffer.from('mif1heic', 'latin1'), Buffer.alloc(64)]);
// רעש אקראי (המקרה הגרוע לדחיסה): כך נבדק שהעותק נשאר עד 2MB גם מצילום גדול
async function noiseJpeg(w, h, quality) {
  const raw = crypto.randomBytes(w * h * 3);
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality }).toBuffer();
}
const RECT = [{ points: [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }] }];

// =============================================================================================
// חלק 1: יחידה
// =============================================================================================
describe('4.4 – יחידה: ניקוי הצילום, פינות, תוקף וקישור', () => {
  it('קובץ עם GPS: בעותק אין EXIF, אין GPS ואין את הטקסט שהיה בתגים. הפלט WebP', async () => {
    const src = await jpegWithGps(1600, 1200);
    assert.ok(exifHasGps((await sharp(src).metadata()).exif), 'תנאי קיום: יש GPS במקור');
    const out = await T.cleanCopy(src);
    const m = await sharp(out.data).metadata();
    assert.equal(m.format, 'webp');
    assert.equal(m.exif, undefined);
    assert.equal(m.xmp, undefined);
    assert.ok(!out.data.includes(Buffer.from('GPS-Test')) && !out.data.includes(Buffer.from('Exif')));
    assert.deepEqual([out.width, out.height], [1600, 1200]);
  });

  it('סוג לפי התוכן: טקסט, PDF ו-HEIC שאי אפשר לפענח נדחים בהודעה בעברית. PNG ו-WebP מתקבלים', async () => {
    for (const [buf, re] of [[Buffer.from('לא תמונה, רק טקסט'), /אינו תמונה/], [Buffer.from('%PDF-1.4\n'), /אינו תמונה/], [FAKE_HEIC, /HEIC/]]) {
      await assert.rejects(T.cleanCopy(buf), (e) => e instanceof T.PhotoReject && re.test(e.message) && HEB.test(e.message));
    }
    const png = await sharp({ create: { width: 300, height: 200, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 1 } } }).png().toBuffer();
    const webp = await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 9, g: 9, b: 9 } } }).webp().toBuffer();
    for (const b of [png, webp]) assert.equal((await sharp((await T.cleanCopy(b)).data).metadata()).format, 'webp');
  });

  it('6,000 פיקסלים בצד – מותר; 6,001 – נדחה. מעל 10MB – נדחה', async () => {
    const edge = await sharp({ create: { width: 6000, height: 10, channels: 3, background: { r: 5, g: 5, b: 5 } } }).png().toBuffer();
    const over = await sharp({ create: { width: 6001, height: 10, channels: 3, background: { r: 5, g: 5, b: 5 } } }).png().toBuffer();
    const ok = await T.cleanCopy(edge);
    assert.ok(ok.width <= 2560);
    await assert.rejects(T.cleanCopy(over), (e) => /6000/.test(e.message) && HEB.test(e.message));
    await assert.rejects(T.cleanCopy(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(10 * MB)])), (e) => /10MB/.test(e.message));
  });

  it('צילום גדול ורועש (המקרה הגרוע) עד 10MB: העותק עד 2MB', async () => {
    const big = await noiseJpeg(3600, 2700, 85);
    assert.ok(big.length > 2 * MB && big.length <= 10 * MB, `גודל המקור ${big.length}`);
    const out = await T.cleanCopy(big);
    assert.ok(out.data.length <= 2 * MB, `גודל העותק ${out.data.length}`);
  });

  it('פינות: 1–8 שולחנות, 4 נקודות, 0–1. כל קלט אחר נדחה', () => {
    assert.deepEqual(T.parseCorners(RECT), RECT);
    const bad = [[], null, 'x', [{ points: RECT[0].points.slice(0, 3) }], [{ points: [...RECT[0].points.slice(0, 3), { x: 1.5, y: 0 }] }],
      [{ points: RECT[0].points, extra: 1 }], [{ points: [...RECT[0].points.slice(0, 3), { x: 0, y: 0, z: 1 }] }], Array(9).fill(RECT[0]),
      [{ points: [...RECT[0].points.slice(0, 3), { x: NaN, y: 0 }] }], [{ points: [...RECT[0].points.slice(0, 3), { x: '0.5', y: 0 }] }]];
    for (const b of bad) assert.throws(() => T.parseCorners(b), (e) => e.code === 'invalid-argument');
    assert.equal(T.parseCorners(Array(8).fill(RECT[0])).length, 8);
  });

  it('תוקף (ב19): עיצוב שלא נשמר – 24 שעות מההעלאה; שמור – 90 יום מהשימוש', () => {
    const t0 = Date.parse('2026-10-31T10:00:00Z');
    assert.equal(T.isSaved({ ownerUid: 'a', photoPath: 'x' }), false);
    assert.equal(T.isSaved({ ownerUid: 'a', tableShape: 'rect' }), true);
    assert.equal(T.expiryAfterUse({ ownerUid: 'a' }, t0 + 5000, t0), new Date(t0 + DAY).toISOString());
    assert.equal(T.expiryAfterUse({ ownerUid: 'a', items: [] }, t0, t0), new Date(t0 + 90 * DAY).toISOString());
  });

  it('זמן התפוגה מתוך קישור חתום: X-Goog-Date + X-Goog-Expires. קישור פגום ← null', () => {
    const e = T.signedUrlExpiry('https://storage.googleapis.com/b/o?X-Goog-Date=20261031T100000Z&X-Goog-Expires=600&X-Goog-Signature=ab');
    assert.deepEqual(e, { start: Date.parse('2026-10-31T10:00:00Z'), seconds: 600, end: Date.parse('2026-10-31T10:10:00Z') });
    assert.equal(T.signedUrlExpiry('לא קישור'), null);
    assert.equal(T.signedUrlExpiry('https://x/y?X-Goog-Expires=600'), null);
  });

  it('לא נשלח לשום מודל או שירות: בקובץ אין fetch, http, Gemini, Vertex או ספק', () => {
    const src = fs.readFileSync(path.join(FUNCS, 'lib', 'customerTables.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    for (const re of [/\bfetch\s*\(/, /require\(['"](node:)?https?['"]\)/, /gemini/i, /vertex/i, /PROVIDER/, /GEMINI_API_BASE/]) assert.ok(!re.test(src), String(re));
  });
});

// =============================================================================================
// חלק 2: אמולטור
// =============================================================================================
const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(`http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${name}`, { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, message: json && json.error && json.error.message, details: json && json.error && json.error.details, text };
}
const BUCKET = 'demo-largpeami';
function admin() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  require('../functions/index.js');
  const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
  if (!A.getApps().length) A.initializeApp({ projectId: H.PROJECT_ID, storageBucket: BUCKET });
  return {
    db: require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore(),
    bucket: require(require.resolve('firebase-admin/storage', { paths: [FUNCS] })).getStorage().bucket(BUCKET),
  };
}
const adminDb = async (env, fn) => { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; };
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const setDoc = (env, p, data) => adminDb(env, (db) => db.doc(p).set(data, { merge: true }));
const ctx = (env, uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext());
const putRaw = (st, p, data, contentType) => new Promise((ok, no) => st.ref(p).put(data, { contentType }).then(ok, no));
async function awayFromHourEdge() { const left = 3600000 - (Date.now() % 3600000); if (left < 60000) await new Promise((r) => setTimeout(r, left + 1000)); }

describe('4.4 – אמולטור: השולחן שלי בצילום', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env; let A;
  before(async () => { env = await H.getEnv(); A = admin(); await M.start(); });
  after(async () => {
    await M.stop();
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });
  beforeEach(async () => {
    await H.seed(env);
    await env.clearStorage();
    await A.bucket.deleteFiles({ force: true, prefix: 'customer_tables/' });
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const cust = (uid, type, active) => db.doc('customers/' + uid).set({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', createdVia: 'checkout', active });
      await cust('c_priv', 'customer_private', true);
      await cust('c_other', 'customer_private', true);
      await cust('c_whl', 'customer_wholesale', true);
      await cust('c_whl_off', 'customer_wholesale', false);
      await cust('c_off', 'customer_private', false);
      await db.doc('settings/public').set({ siteMode: 'demo' });
    });
    M.reset();
    await awayFromHourEdge();
  });

  const files = async (designId) => (await A.bucket.getFiles({ prefix: `customer_tables/${designId}/` }))[0].map((f) => f.name).sort();
  // כל הזרימה כמו בדפדפן: start ← העלאה דרך הכללים ← finish
  async function upload(uid, buf, { designId, contentType = 'image/jpeg' } = {}) {
    const s = await call('uploadCustomerTablePhoto', uid, designId ? { step: 'start', designId } : { step: 'start' });
    assert.equal(s.status, 'OK', s.text);
    await assertSucceeds(putRaw(ctx(env, uid).storage(), s.result.uploadPath, buf, contentType));
    const f = await call('uploadCustomerTablePhoto', uid, { step: 'finish', designId: s.result.designId });
    return { start: s.result, finish: f };
  }
  // עיצוב שמור, כמו שהעורך באתר כותב (ישירות, דרך הכללים)
  async function savedDesign(uid, id) {
    await assertSucceeds(ctx(env, uid).firestore().doc('table_designs/' + id).set({ ownerUid: uid, guests: 12, tableShape: 'rect', items: [] }));
    return id;
  }

  it('קובץ עם GPS: בעותק אין GPS, והמקור לא קיים ב-Storage. בדרך: הקובץ שהועלה כן הכיל GPS (תנאי קיום)', async () => {
    const src = await jpegWithGps(2000, 1500);
    const s = await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start' });
    assert.equal(s.status, 'OK', s.text);
    assert.match(s.result.uploadPath, /^customer_tables\/[A-Za-z0-9]{20}\/upload_[0-9a-f]{24}$/);
    await assertSucceeds(putRaw(ctx(env, 'c_priv').storage(), s.result.uploadPath, src, 'image/jpeg'));
    const [rawBack] = await A.bucket.file(s.result.uploadPath).download();
    assert.ok(exifHasGps((await sharp(rawBack).metadata()).exif), 'תנאי קיום: GPS בקובץ שהועלה');
    const f = await call('uploadCustomerTablePhoto', 'c_priv', { step: 'finish', designId: s.result.designId });
    assert.equal(f.status, 'OK', f.text);
    const id = s.result.designId;
    assert.deepEqual(await files(id), [f.result.photoPath], 'רק העותק הנקי נשאר');
    assert.equal((await A.bucket.file(s.result.uploadPath).exists())[0], false, 'המקור נמחק');
    const [buf] = await A.bucket.file(f.result.photoPath).download();
    const m = await sharp(buf).metadata();
    assert.equal(m.format, 'webp'); assert.equal(m.exif, undefined);
    assert.ok(!buf.includes(Buffer.from('GPS-Test')) && !buf.includes(Buffer.from('Exif')));
    assert.ok(buf.length <= 2 * MB);
    const d = await docOf(env, 'table_designs/' + id);
    assert.equal(d.ownerUid, 'c_priv'); assert.equal(d.photoPath, f.result.photoPath);
    assert.equal(d.photoUpload, undefined, 'האישור נמחק אחרי השימוש');
    const left = Date.parse(d.photoExpiresAt) - Date.now();
    assert.ok(left > DAY - 120000 && left <= DAY, 'עיצוב שלא נשמר: 24 שעות');
    // חד-פעמי: אי אפשר להעלות שוב באותו אישור
    await assertFails(putRaw(ctx(env, 'c_priv').storage(), s.result.uploadPath, src, 'image/jpeg'));
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'finish', designId: id })).status, 'FAILED_PRECONDITION');
    assert.equal(M.state.requests.length, 0, 'שום פנייה לשרת הדמה של Gemini');
  });

  it('סיומת jpg (וסוג מוצהר image/jpeg) אבל התוכן לא תמונה – נדחה בעברית. גם HEIC שאי אפשר לפענח. המקור נמחק ושום דבר לא נשמר', async () => {
    for (const [buf, re] of [[Buffer.from('זה לא צילום של שולחן'), /אינו תמונה/], [FAKE_HEIC, /HEIC/], [Buffer.from('%PDF-1.4 fake'), /אינו תמונה/]]) {
      const r = await upload('c_priv', buf);
      assert.equal(r.finish.status, 'INVALID_ARGUMENT', r.finish.text);
      assert.match(r.finish.message, re); assert.ok(HEB.test(r.finish.message));
      const id = r.start.designId;
      assert.deepEqual(await files(id), [], 'המקור נמחק, ואין עותק');
      const d = await docOf(env, 'table_designs/' + id);
      assert.equal(d.photoPath, undefined); assert.equal(d.photoUpload, undefined, 'האישור בוטל');
    }
    // תנאי קיום: תמונה אמיתית באותו מסלול כן מתקבלת
    const ok = await upload('c_priv', await jpegWithGps(800, 600));
    assert.equal(ok.finish.status, 'OK', ok.finish.text);
  });

  it('מי רשאי להעלות: גולש, עובד, מנהל, עובד מושבת ולקוח פרטי מושבת נחסמים. לקוח פרטי, סיטונאי וסיטונאי מושבת – כן', async () => {
    for (const [uid, st] of [[null, 'UNAUTHENTICATED'], ['u_emp', 'PERMISSION_DENIED'], ['u_mgr', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], ['c_off', 'PERMISSION_DENIED']]) {
      const r = await call('uploadCustomerTablePhoto', uid, { step: 'start' });
      assert.equal(r.status, st, `${uid}: ${r.text}`);
    }
    assert.equal((await adminDb(env, (db) => db.collection('table_designs').get())).size, 0);
    for (const uid of ['c_priv', 'c_whl', 'c_whl_off']) assert.equal((await upload(uid, await jpegWithGps(400, 300))).finish.status, 'OK', uid);
    // עיצוב של לקוח אחר: אותה תשובה כמו עיצוב שלא קיים
    const mine = await savedDesign('c_other', 'td_other_1');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start', designId: mine })).status, 'NOT_FOUND');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start', designId: 'no_such' })).status, 'NOT_FOUND');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start', ownerUid: 'c_other' })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'x' })).status, 'INVALID_ARGUMENT');
  });

  it('מי רואה: עובד, מנהל, לקוח אחר – וגם הבעלים – לא קוראים את customer_tables/ ישירות. קישור: רק הבעלים', async () => {
    const r = await upload('c_priv', await jpegWithGps(1200, 900));
    assert.equal(r.finish.status, 'OK', r.finish.text);
    const p = r.finish.result.photoPath; const id = r.start.designId;
    assert.equal((await A.bucket.file(p).exists())[0], true, 'תנאי קיום: הקובץ קיים');
    for (const uid of ['c_priv', 'c_other', 'u_emp', 'u_mgr', null]) {
      await assertFails(ctx(env, uid).storage().ref(p).getMetadata());
      await assertFails(ctx(env, uid).storage().ref(p).getDownloadURL());
      await assertFails(ctx(env, uid).storage().ref(`customer_tables/${id}`).listAll());
    }
    for (const [uid, st] of [['c_other', 'NOT_FOUND'], ['u_emp', 'PERMISSION_DENIED'], ['u_mgr', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      const g = await call('getCustomerTablePhotoUrl', uid, { designId: id });
      assert.equal(g.status, st, `${uid}: ${g.text}`);
      assert.ok(!g.text.includes('X-Goog-Signature'), `${uid}: אין קישור בתשובה`);
    }
    const t0 = Date.now();
    const g = await call('getCustomerTablePhotoUrl', 'c_priv', { designId: id });
    assert.equal(g.status, 'OK', g.text);
    // הקישור עובד (באמולטור) ומחזיר בדיוק את העותק הנקי
    const res = await fetch(g.result.url);
    assert.equal(res.status, 200);
    const [want] = await A.bucket.file(p).download();
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(want));
    // זמן התפוגה שבקישור עצמו: עד 600 שניות מרגע היצירה. בשעון מוזז (10 דקות ושנייה) הוא כבר לא בתוקף
    const e = T.signedUrlExpiry(g.result.url);
    assert.ok(e, 'קישור חתום (Signed URL v4)');
    // הספרייה מחשבת את המשך מ"עכשיו" שלה, כמה אלפיות שנייה אחרי השרת, ולכן 599 או 600 – אף פעם לא יותר מ-10 דקות
    assert.ok(e.seconds >= 595 && e.seconds <= 600, `X-Goog-Expires=${e.seconds}`);
    assert.ok(Math.abs(e.start - t0) < 60000, 'נוצר עכשיו');
    assert.ok(e.end <= t0 + 10 * 60000 + 60000 && e.end > t0 + 9 * 60000);
    assert.ok(t0 + 10 * 60000 + 61000 > e.end, 'אחרי 10 דקות – פג');
    assert.equal(Date.parse(g.result.expiresAt) - e.end < 2000, true);
    assert.match(new URL(g.result.url).pathname, new RegExp(`/customer_tables/${id}/photo_[0-9a-f]{24}\\.webp$`));
  });

  it('ההעלאה ה-11 ביום נחסמת (ללקוח). לקוח אחר לא מושפע. ההגדרה של המנהל משנה את המספר', async () => {
    for (let i = 1; i <= 10; i++) assert.equal((await call('uploadCustomerTablePhoto', 'c_whl', { step: 'start' })).status, 'OK', `העלאה ${i}`);
    const r = await call('uploadCustomerTablePhoto', 'c_whl', { step: 'start' });
    assert.equal(r.status, 'RESOURCE_EXHAUSTED', r.text);
    assert.equal(r.details.reason, 'daily-limit'); assert.match(r.message, /10/); assert.ok(HEB.test(r.message));
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start' })).status, 'OK');
    await setDoc(env, 'settings/manager', { limits: { customerPhotoUploadsPerDay: 2 } });
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start' })).status, 'OK');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start' })).status, 'RESOURCE_EXHAUSTED');
    assert.equal((await adminDb(env, (db) => db.collection('table_designs').where('ownerUid', '==', 'c_whl').get())).size, 10);
  });

  it('תקרה כללית לכל האתר (visitorLimit): מעבר לתקרה כל הלקוחות נחסמים עד סוף השעה', async () => {
    await setDoc(env, 'settings/manager', { limits: { customerPhotoSitePerHour: 3, customerPhotoUrlSitePerHour: 1 } });
    for (const uid of ['c_priv', 'c_other', 'c_whl']) assert.equal((await call('uploadCustomerTablePhoto', uid, { step: 'start' })).status, 'OK', uid);
    const r = await call('uploadCustomerTablePhoto', 'c_whl_off', { step: 'start' });
    assert.equal(r.status, 'RESOURCE_EXHAUSTED', r.text); assert.equal(r.details.reason, 'site-rate-limited');
    await setDoc(env, 'settings/manager', { limits: { customerPhotoSitePerHour: 100 } });
    const u = await upload('c_priv', await jpegWithGps(300, 200));
    assert.equal(u.finish.status, 'OK');
    assert.equal((await call('getCustomerTablePhotoUrl', 'c_priv', { designId: u.start.designId })).status, 'OK');
    const g2 = await call('getCustomerTablePhotoUrl', 'c_priv', { designId: u.start.designId });
    assert.equal(g2.status, 'RESOURCE_EXHAUSTED'); assert.equal(g2.details.reason, 'site-rate-limited');
  });

  it('אישור ההעלאה: קובץ אחד, בשם שהשרת נתן, רק הבעלים, בלי דריסה. עיצוב שמור מקבל 90 יום', async () => {
    const id = await savedDesign('c_priv', 'td_saved_1');
    const s = await call('uploadCustomerTablePhoto', 'c_priv', { step: 'start', designId: id });
    assert.equal(s.status, 'OK', s.text); assert.equal(s.result.designId, id);
    const st = ctx(env, 'c_priv').storage();
    const jpg = await jpegWithGps(500, 400);
    await assertFails(putRaw(ctx(env, 'c_other').storage(), s.result.uploadPath, jpg, 'image/jpeg')); // לקוח אחר
    await assertFails(putRaw(ctx(env, 'u_mgr').storage(), s.result.uploadPath, jpg, 'image/jpeg')); // מנהל
    await assertFails(putRaw(st, `customer_tables/${id}/upload_${'1'.repeat(24)}`, jpg, 'image/jpeg')); // שם אחר
    await assertFails(putRaw(st, `customer_tables/${id}/photo_x.webp`, jpg, 'image/webp')); // ישירות לעותק
    await assertSucceeds(putRaw(st, s.result.uploadPath, jpg, 'image/jpeg'));
    await assertFails(putRaw(st, s.result.uploadPath, jpg, 'image/jpeg')); // דריסה
    const f = await call('uploadCustomerTablePhoto', 'c_priv', { step: 'finish', designId: id });
    assert.equal(f.status, 'OK', f.text);
    const d = await docOf(env, 'table_designs/' + id);
    assert.equal(d.tableShape, 'rect', 'שדות העיצוב לא השתנו'); assert.equal(d.guests, 12);
    const left = Date.parse(d.photoExpiresAt) - Date.now();
    assert.ok(left > 90 * DAY - 120000 && left <= 90 * DAY, 'עיצוב שמור: 90 יום');
    // הבעלים ממשיך לעדכן את העיצוב שלו (הכלל החדש), אבל לא את שדות השרת
    const db = ctx(env, 'c_priv').firestore();
    await assertSucceeds(db.doc('table_designs/' + id).update({ guests: 30 }));
    await assertFails(db.doc('table_designs/' + id).update({ photoPath: `customer_tables/td_other/photo_a.webp` }));
    await assertFails(db.doc('table_designs/' + id).update({ corners: RECT }));
    await assertFails(db.doc('table_designs/' + id).update({ photoExpiresAt: '2099-01-01T00:00:00.000Z' }));
    // צילום חדש באותו עיצוב מחליף את הקודם (הקודם נמחק)
    const g = await upload('c_priv', await jpegWithGps(640, 480), { designId: id });
    assert.equal(g.finish.status, 'OK');
    assert.deepEqual(await files(id), [g.finish.result.photoPath]);
  });

  it('פינות: רק דרך השרת, רק הבעלים, רק כשיש צילום. קלט לא תקין נדחה', async () => {
    const r = await upload('c_priv', await jpegWithGps(800, 600));
    const id = r.start.designId;
    const ok = await call('uploadCustomerTablePhoto', 'c_priv', { step: 'corners', designId: id, corners: RECT });
    assert.equal(ok.status, 'OK', ok.text); assert.equal(ok.result.tables, 1);
    assert.deepEqual((await docOf(env, 'table_designs/' + id)).corners, RECT);
    assert.equal((await call('uploadCustomerTablePhoto', 'c_other', { step: 'corners', designId: id, corners: RECT })).status, 'NOT_FOUND');
    assert.equal((await call('uploadCustomerTablePhoto', 'u_mgr', { step: 'corners', designId: id, corners: RECT })).status, 'PERMISSION_DENIED');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'corners', designId: id, corners: [{ points: RECT[0].points.slice(0, 3) }] })).status, 'INVALID_ARGUMENT');
    await assertFails(ctx(env, 'c_priv').firestore().doc('table_designs/' + id).update({ corners: [{ points: RECT[0].points.reverse() }] }));
    const noPhoto = await savedDesign('c_priv', 'td_nophoto');
    assert.equal((await call('uploadCustomerTablePhoto', 'c_priv', { step: 'corners', designId: noPhoto, corners: RECT })).status, 'FAILED_PRECONDITION');
  });

  it('"מחק את הצילום": הבעלים מוחק; לקוח אחר לא. עיצוב שמור נשאר בלי הצילום, ועיצוב שלא נשמר נמחק כולו. הקישור לא ניתן יותר', async () => {
    const saved = await savedDesign('c_priv', 'td_del_saved');
    const a = await upload('c_priv', await jpegWithGps(600, 400), { designId: saved });
    const b = await upload('c_priv', await jpegWithGps(600, 400));
    assert.equal((await call('deleteCustomerTablePhoto', 'c_other', { designId: saved })).status, 'NOT_FOUND');
    assert.equal((await call('deleteCustomerTablePhoto', 'u_mgr', { designId: saved })).status, 'PERMISSION_DENIED');
    assert.equal((await files(saved)).length, 1, 'תנאי קיום: הצילום עוד קיים');
    const d1 = await call('deleteCustomerTablePhoto', 'c_priv', { designId: saved });
    assert.equal(d1.status, 'OK', d1.text); assert.equal(d1.result.designRemoved, false);
    assert.deepEqual(await files(saved), []);
    const doc = await docOf(env, 'table_designs/' + saved);
    assert.equal(doc.tableShape, 'rect');
    for (const k of CT.SERVER_FIELDS) assert.equal(doc[k], undefined, k);
    assert.equal((await call('getCustomerTablePhotoUrl', 'c_priv', { designId: saved })).status, 'NOT_FOUND');
    const d2 = await call('deleteCustomerTablePhoto', 'c_priv', { designId: b.start.designId });
    assert.equal(d2.result.designRemoved, true);
    assert.equal(await docOf(env, 'table_designs/' + b.start.designId), null);
    assert.deepEqual(await files(b.start.designId), []);
    assert.ok(a.finish.status === 'OK');
  });

  // ---------------- ניקוי מתוזמן, שעון מוזז ----------------
  it('ניקוי: לא נשמר מעל 24 שעות – נמחק (ב-23 שעות עוד לא). שמור בן 89 יום נשאר, בן 91 נמחק. ששומש בזמן הריצה – לא נמחק', async () => {
    const t0 = Date.now();
    const unsaved = (await upload('c_priv', await jpegWithGps(400, 300))).start.designId;
    const old = await savedDesign('c_whl', 'td_old');
    const oldUp = await upload('c_whl', await jpegWithGps(400, 300), { designId: old });
    const used = await savedDesign('c_other', 'td_used');
    await upload('c_other', await jpegWithGps(400, 300), { designId: used });
    // עיצוב שהועלה בלי שמירה, ואז נשמר בעורך (בדפדפן): לא נמחק אחרי 24 שעות, ומקבל 90 יום
    const later = (await upload('c_whl_off', await jpegWithGps(400, 300))).start.designId;
    await assertSucceeds(ctx(env, 'c_whl_off').firestore().doc('table_designs/' + later).update({ tableShape: 'round', guests: 8 }));

    const run = (ms, hooks) => CT.cleanupCustomerTables(A.db, A.bucket, t0 + ms, { hooks });
    let r = await run(23 * 3600 * 1000);
    assert.equal(r.expired, 0, JSON.stringify(r));
    assert.equal((await files(unsaved)).length, 1);
    r = await run(25 * 3600 * 1000);
    assert.equal(r.expired, 1, JSON.stringify(r)); assert.equal(r.extended, 1, 'העיצוב שנשמר אחרי ההעלאה הוארך');
    assert.deepEqual(await files(unsaved), []); assert.equal(await docOf(env, 'table_designs/' + unsaved), null);
    assert.equal((await files(later)).length, 1);
    assert.ok(Date.parse((await docOf(env, 'table_designs/' + later)).photoExpiresAt) > t0 + 89 * DAY);

    r = await run(89 * DAY);
    assert.equal(r.expired, 0, JSON.stringify(r));
    for (const id of [old, used, later]) assert.equal((await files(id)).length, 1, id);

    // בן 91 יום. בזמן הריצה, אחרי הסריקה ולפני המחיקה, הלקוח פותח את העיצוב td_used (קישור לצילום)
    let hooked = 0;
    r = await run(91 * DAY, { afterScan: async (ids) => {
      assert.ok(ids.includes(used), 'תנאי קיום: td_used נמצא ברשימה למחיקה');
      hooked++;
      assert.equal((await call('getCustomerTablePhotoUrl', 'c_other', { designId: used })).status, 'OK');
    } });
    assert.equal(hooked, 1);
    assert.equal(r.skippedInUse, 1, JSON.stringify(r));
    assert.deepEqual(await files(old), [], 'בן 91 יום – נמחק');
    const od = await docOf(env, 'table_designs/' + old);
    assert.equal(od.tableShape, 'rect', 'העיצוב השמור עצמו נשאר'); assert.equal(od.photoPath, undefined);
    assert.equal((await files(used)).length, 1, 'ששומש בזמן הריצה – לא נמחק');
    assert.equal((await docOf(env, 'table_designs/' + used)).photoPath.startsWith(`customer_tables/${used}/`), true);
    assert.deepEqual(await files(later), [], 'נשמר ביום 0 ולא שומש מאז – נמחק אחרי 90 יום');
    assert.ok(oldUp.finish.status === 'OK');
  });

  it('ניקוי: עיצוב שנמחק בדפדפן, כרטיס לקוח שנמחק, ושארית העלאה בלי finish – הקבצים נמחקים. העלאה שבאמצע (פחות משעה) נשארת', async () => {
    const t0 = Date.now();
    const gone = await savedDesign('c_priv', 'td_gone');
    await upload('c_priv', await jpegWithGps(300, 200), { designId: gone });
    await assertSucceeds(ctx(env, 'c_priv').firestore().doc('table_designs/' + gone).delete());
    const card = await savedDesign('c_other', 'td_card');
    await upload('c_other', await jpegWithGps(300, 200), { designId: card });
    await adminDb(env, (db) => db.doc('customers/c_other').delete());
    const half = await call('uploadCustomerTablePhoto', 'c_whl', { step: 'start' });
    await assertSucceeds(putRaw(ctx(env, 'c_whl').storage(), half.result.uploadPath, await jpegWithGps(300, 200), 'image/jpeg'));
    const keep = await savedDesign('c_priv', 'td_keep');
    await upload('c_priv', await jpegWithGps(300, 200), { designId: keep });

    let r = await CT.cleanupCustomerTables(A.db, A.bucket, t0 + 5 * 60000);
    assert.equal(r.strayFiles, 0, 'פחות משעה – לא נוגעים');
    assert.equal((await files(half.result.designId)).length, 1);
    r = await CT.cleanupCustomerTables(A.db, A.bucket, t0 + 2 * 3600 * 1000);
    assert.deepEqual(await files(gone), [], 'העיצוב נמחק – הצילום נמחק');
    assert.deepEqual(await files(card), [], 'הכרטיס נמחק – הצילום נמחק');
    assert.equal((await docOf(env, 'table_designs/' + card)).photoPath, undefined);
    assert.deepEqual(await files(half.result.designId), [], 'שארית העלאה שפג תוקפה');
    assert.equal((await files(keep)).length, 1, 'צילום תקין של לקוח קיים – נשאר');
    assert.ok(r.strayFiles >= 3, JSON.stringify(r));
  });

  it('שמירה מלאה מהעורך (setDoc בלי השדות של השרת) מנתקת את הצילום, והניקוי מוחק אותו. שדה תוקף שנמחק מקבל תוקף', async () => {
    const t0 = Date.now();
    const id = await savedDesign('c_priv', 'td_overwrite');
    await upload('c_priv', await jpegWithGps(300, 200), { designId: id });
    await assertSucceeds(ctx(env, 'c_priv').firestore().doc('table_designs/' + id).set({ ownerUid: 'c_priv', guests: 14, tableShape: 'rect' }));
    const id2 = await savedDesign('c_priv', 'td_noexp');
    await upload('c_priv', await jpegWithGps(300, 200), { designId: id2 });
    const { FieldValue } = require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] }));
    await assertSucceeds(ctx(env, 'c_priv').firestore().doc('table_designs/' + id2).update({ guests: 3 }));
    await A.db.doc('table_designs/' + id2).update({ photoExpiresAt: FieldValue.delete() }); // כמו הסרה מהדפדפן
    await CT.cleanupCustomerTables(A.db, A.bucket, t0 + 2 * 3600 * 1000);
    assert.deepEqual(await files(id), [], 'הצילום שהתנתק נמחק');
    assert.equal((await files(id2)).length, 1);
    assert.ok(typeof (await docOf(env, 'table_designs/' + id2)).photoExpiresAt === 'string', 'קיבל תוקף');
  });
});
