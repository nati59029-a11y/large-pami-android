'use strict';
// שלב 3.2: השראות בשרת – saveInspiration, העלאה ל-inspiration_frames_raw/, processInspirationFrames, setInspirationHotspots,
// recognizeTableProducts (הצעה בלבד), publishInspiration, והבדיקה החוזרת אחרי שינוי מוצר (ב5).
// חלק 1 – בדיקות יחידה בלי מסד. חלק 2 – מול האמולטור (פונקציות, Firestore ו-Storage).
// הצילומים: הסדרה של scripts/make-demo-media.js (50 תמונות "תמונת דמה"), נוצרת לתוך תיקייה זמנית. אין הורדה מהאינטרנט.

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const M = require('./gemini-mock');
const I = require('../functions/lib/inspirations');

const FUNCS = path.join(H.ROOT, 'functions');
const sharp = require(require.resolve('sharp', { paths: [FUNCS] }));
const MB = 1024 * 1024;
const HEB = /[֐-׿]/;

// ---- EXIF: האם יש בקובץ מצביע ל-GPS (תג 0x8825 ב-IFD0). קורא את מבנה ה-TIFF בעצמו, בלי ספרייה ----
function exifHasGps(exif) {
  if (!exif || exif.length < 14) return false;
  let o = exif.slice(0, 6).toString('latin1') === 'Exif\0\0' ? 6 : 0;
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
// "HEIC" לפי התוכן: תיבת ftyp עם המותג heic (כמו קובץ מאייפון). אין כאן מקודד HEIC, ולכן רק הכותרת.
const FAKE_HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'latin1'), Buffer.from([0, 0, 0, 0]), Buffer.from('mif1heic', 'latin1'), Buffer.alloc(64)]);

// =============================================================================================
// חלק 1: יחידה
// =============================================================================================
describe('3.2 – יחידה: עיבוד צילום, חיתוך, בהירות וספק הזיהוי', () => {
  it('חיתוך סביב המרכז ביחס 4:3, והאחדת בהירות בטווח מוגבל', () => {
    assert.deepEqual(I.centerCrop(4000, 3000), { left: 0, top: 0, width: 4000, height: 3000 });
    assert.deepEqual(I.centerCrop(4000, 2000), { left: 666, top: 0, width: 2667, height: 2000 });
    assert.deepEqual(I.centerCrop(3000, 4000), { left: 0, top: 875, width: 3000, height: 2250 });
    assert.equal(I.brightnessGain(128), 1);
    assert.equal(I.brightnessGain(40), 1.33);
    assert.equal(I.brightnessGain(250), 0.75);
    assert.deepEqual(I.framePaths('i1', 'side', 0), { small: 'inspirations/i1/frames/side/01_small.webp', medium: 'inspirations/i1/frames/side/01.webp', large: 'inspirations/i1/frames/side/01_large.webp' });
  });

  it('קובץ מקור עם GPS: במקור יש GPS, ובשלושת הקבצים החדשים אין EXIF ואין GPS', async () => {
    const src = await jpegWithGps(1600, 1200);
    const sm = await sharp(src).metadata();
    assert.ok(sm.exif && exifHasGps(sm.exif), 'תנאי קיום: במקור יש GPS');
    const { sizes } = await I.makeFrameSizes(src);
    assert.deepEqual(Object.keys(sizes), ['small', 'medium', 'large']);
    for (const [name, b] of Object.entries(sizes)) {
      const m = await sharp(b).metadata();
      assert.equal(m.format, 'webp', name);
      assert.equal(m.exif, undefined, name + ': אין EXIF');
      assert.equal(m.xmp, undefined, name + ': אין XMP');
      assert.ok(!b.includes(Buffer.from('Exif')) && !b.includes(Buffer.from('GPS-Test')), name + ': אין שאריות מידע נסתר בקובץ');
    }
    assert.deepEqual(await Promise.all(Object.values(sizes).map(async (b) => (await sharp(b).metadata()).width)), [320, 640, 1280]);
  });

  it('HEIC וקובץ שאינו תמונה (גם עם סיומת jpg) נדחים עם הודעה בעברית', async () => {
    await assert.rejects(I.makeFrameSizes(FAKE_HEIC), (e) => /HEIC/.test(e.message) && HEB.test(e.message));
    await assert.rejects(I.makeFrameSizes(Buffer.from('זה קובץ טקסט ולא תמונה')), (e) => /אינו תמונה/.test(e.message));
  });

  it('ספק הזיהוי: none (ברירת מחדל) כבוי; mock רק באמולטור / פרויקט דמה / פרויקט הבדיקה; ב-largpeami ובכל ערך אחר – סירוב', () => {
    assert.deepEqual(I.recognitionState({}), { provider: 'none', enabled: false });
    assert.deepEqual(I.recognitionState({ RECOGNITION_PROVIDER: 'none' }), { provider: 'none', enabled: false });
    assert.equal(I.recognitionState({ RECOGNITION_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-largpeami' }).enabled, true);
    assert.equal(I.recognitionState({ RECOGNITION_PROVIDER: 'mock', GCLOUD_PROJECT: 'largpeami-test-f4691' }).enabled, true);
    assert.equal(I.recognitionState({ RECOGNITION_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'largpeami' }).error.reason, 'mock-not-allowed-here');
    assert.equal(I.recognitionState({ RECOGNITION_PROVIDER: 'mock', GCLOUD_PROJECT: 'some-other' }).error.reason, 'mock-not-allowed-here');
    assert.equal(I.recognitionState({ RECOGNITION_PROVIDER: 'gemini', GCLOUD_PROJECT: 'demo-largpeami' }).error.reason, 'provider-not-connected');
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
const BUCKET = 'demo-largpeami'; // BACKUP_BUCKET באמולטור (functions/.env.demo-largpeami)
// firebase-admin בתהליך הבדיקות, מול האמולטור – לקריאת קבצים ולהפעלה ישירה של ספק הדמה (כמו ב-88)
function admin() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  require('../functions/index.js'); // סבב 2: כדי לבדוק גם את העטיפה של scheduledAlerts (כמו ב-88)
  const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
  if (!A.getApps().length) A.initializeApp({ projectId: H.PROJECT_ID, storageBucket: BUCKET });
  return {
    db: require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore(),
    bucket: require(require.resolve('firebase-admin/storage', { paths: [FUNCS] })).getStorage().bucket(BUCKET),
  };
}
const MANAGER_REQ = (data) => ({ auth: { uid: 'u_mgr', token: {} }, data });

// משתמשים: מנהל u_mgr, עובד u_emp, לקוח פרטי c_priv, גולש null
const ROLES = { manager: 'u_mgr', employee: 'u_emp', customer: 'c_priv', guest: null };
const PRODUCTS = ['insp-p1', 'insp-p2', 'insp-p3', 'insp-off'];

async function seed(env) {
  await H.seed(env);
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    b.set(db.doc('settings/public'), { siteMode: 'demo' });
    b.set(db.doc('event_types/kiddush'), { name: 'קידוש', order: 1, seasonal: false, isDemo: true });
    b.set(db.doc('customers/c_priv'), { type: 'customer_private', name: 'דמו – פרטי', email: 'c_priv@example.invalid', createdVia: 'checkout', active: true });
    PRODUCTS.forEach((id, i) => {
      b.set(db.doc('products/' + id), { name: 'דמו – מוצר ' + (i + 1), sku: id.toUpperCase(), categoryId: 'demo-cat', pricePrivate: 10 + i, unitsPerPack: 10, active: id !== 'insp-off', soldOutAll: false, colorSummary: ['#FFFFFF'], sortOrder: i, isDemo: true });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false, isDemo: true });
    });
    b.set(db.doc('categories/demo-cat'), { name: 'דמו', parentId: null, order: 1, active: true, isBakingProduct: false });
    await b.commit();
  });
}
async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const ctx = (env, uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext());
const putRaw = (st, p, data, contentType) => new Promise((ok, no) => st.ref(p).put(data, { contentType }).then(ok, no));
const ITEMS = [{ productId: 'insp-p1', variantId: 'v1' }, { productId: 'insp-p2', variantId: 'v1' }, { productId: 'insp-p3' }];
async function newInspiration(extra) {
  const r = await call('saveInspiration', 'u_mgr', Object.assign({ name: 'דמו – השראה לבדיקה', eventTypeId: 'kiddush', items: ITEMS }, extra));
  assert.equal(r.status, 'OK', r.text);
  return r.result.inspirationId;
}
// צילום אחד שכבר "עובד" – לבדיקות פרסום וקריאה, בלי לעבד באמת (העיבוד עצמו נבדק בנפרד)
const withFrame = (env, id) => adminDb(env, (db) => db.doc('inspirations/' + id).update({ 'frames.side': [`inspirations/${id}/frames/side/01.webp`] }));

describe('3.2 – אמולטור: השראות', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env; let A; let media;
  before(async () => {
    env = await H.getEnv();
    A = admin();
    media = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'insp-media-'));
    execFileSync(process.execPath, [path.join(H.ROOT, 'scripts', 'make-demo-media.js'), '--out', media], { stdio: 'pipe' });
    await M.start();
  });
  beforeEach(async () => { await seed(env); M.reset(); });
  after(async () => {
    await M.stop();
    fs.rmSync(media, { recursive: true, force: true });
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ---------------- saveInspiration ----------------
  it('saveInspiration: עובד, לקוח, גולש ועובד מושבת נחסמים; מנהל יוצר טיוטה עם ברירות מחדל ו-isDemo', async () => {
    const data = { name: 'דמו – השראה', eventTypeId: 'kiddush', items: ITEMS };
    for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      const r = await call('saveInspiration', uid, data);
      assert.equal(r.status, st, `${uid}: ${r.text}`);
    }
    assert.equal((await adminDb(env, async (db) => (await db.collection('inspirations').get()).size)), 0);
    const id = await newInspiration();
    const d = await docOf(env, 'inspirations/' + id);
    assert.equal(d.active, false);
    assert.equal(d.hidden, false);
    assert.equal(d.isDemo, true);
    assert.deepEqual(d.placeSetting, I.DEFAULT_PLACE_SETTING);
    assert.deepEqual(d.staging, I.DEFAULT_STAGING);
    assert.deepEqual(d.frames, { side: [], seat: [], top: [] });
    assert.deepEqual(d.items, [{ productId: 'insp-p1', variantId: 'v1' }, { productId: 'insp-p2', variantId: 'v1' }, { productId: 'insp-p3', variantId: null }]);
    assert.equal(d.createdBy, 'u_mgr');
    // שולחן חג בלי תאריכים נדחה; עם תאריכים נשמר. סידור מקום חלקי משלים לברירת המחדל
    const h0 = await call('saveInspiration', 'u_mgr', Object.assign({}, data, { isHoliday: true }));
    assert.equal(h0.status, 'INVALID_ARGUMENT'); assert.match(h0.message, /שולחן חג/);
    const h1 = await call('saveInspiration', 'u_mgr', Object.assign({}, data, { isHoliday: true, showFrom: '2026-12-01', showUntil: '2026-12-31', placeSetting: { napkinFold: 'fan' }, staging: { salads: false } }));
    assert.equal(h1.status, 'OK', h1.text);
    const hd = await docOf(env, 'inspirations/' + h1.result.inspirationId);
    assert.equal(hd.placeSetting.napkinFold, 'fan'); assert.equal(hd.placeSetting.glassPosition, 'right_above_knife');
    assert.deepEqual(hd.staging, { drinks: true, rolls: true, salads: false });
    assert.equal(hd.showUntil.toDate().toISOString(), '2026-12-31T00:00:00.000Z');
    const bad = await call('saveInspiration', 'u_mgr', Object.assign({}, data, { placeSetting: { napkinFold: 'swan' }, extra: 1 }));
    assert.equal(bad.status, 'INVALID_ARGUMENT');
  });

  // ---------------- העלאה: הרשאות Storage ----------------
  it('העלאה ל-inspiration_frames_raw/: עובד, לקוח, גולש ועובד מושבת נחסמים; מנהל מצליח (תנאי קיום). HEIC ומעל 15MB נחסמים גם למנהל', async () => {
    const jpg = await jpegWithGps(64, 48);
    for (const [who, uid] of [['employee', 'u_emp'], ['customer', 'c_priv'], ['guest', null], ['disabled', 'u_off']]) {
      await assertFails(putRaw(ctx(env, uid).storage(), `inspiration_frames_raw/i1/${who}.jpg`, jpg, 'image/jpeg'));
    }
    await assertSucceeds(putRaw(ctx(env, 'u_mgr').storage(), 'inspiration_frames_raw/i1/mgr.jpg', jpg, 'image/jpeg'));
    await assertSucceeds(ctx(env, 'u_mgr').storage().ref('inspiration_frames_raw/i1/mgr.jpg').getMetadata());
    await assertFails(ctx(env, 'u_emp').storage().ref('inspiration_frames_raw/i1/mgr.jpg').getMetadata());
    await assertFails(putRaw(ctx(env, 'u_mgr').storage(), 'inspiration_frames_raw/i1/mgr.jpg', jpg, 'image/jpeg')); // דריסה
    await assertFails(putRaw(ctx(env, 'u_mgr').storage(), 'inspiration_frames_raw/i1/a.heic', FAKE_HEIC, 'image/heic'));
    await assertFails(putRaw(ctx(env, 'u_mgr').storage(), 'inspiration_frames_raw/i1/big.jpg', new Uint8Array(15 * MB + 1), 'image/jpeg'));
    await assertSucceeds(putRaw(ctx(env, 'u_mgr').storage(), 'inspiration_frames_raw/i1/edge.jpg', new Uint8Array(15 * MB), 'image/jpeg')); // בדיוק 15MB – מותר
  });

  // ---------------- עיבוד הסדרה ----------------
  it('סדרת הדמו – 50 צילומים (36 מהצד, 12 מגובה האורח, 2 מלמעלה): לכל אחד 3 גדלים, ובאף קובץ אין EXIF או GPS', async () => {
    const id = await newInspiration();
    const dir = path.join(media, 'inspiration-series');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).sort();
    assert.equal(files.length, 50, 'תנאי קיום: 50 צילומים בסדרת הדמו');
    const mgr = ctx(env, 'u_mgr').storage();
    const angleOf = { side: 'side', guest: 'seat', top: 'top' };
    let n = 0;
    for (const f of files) {
      const [, series, num] = /^(side|guest|top)-(\d+)\.jpg$/.exec(f);
      const rawPath = `inspiration_frames_raw/${id}/${f}`;
      await putRaw(mgr, rawPath, fs.readFileSync(path.join(dir, f)), 'image/jpeg'); // המנהל מעלה – דרך הכללים
      const r = await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath, angle: angleOf[series], index: Number(num) - 1 });
      assert.equal(r.status, 'OK', `${f}: ${r.text}`);
      n++;
    }
    assert.equal(n, 50);
    const d = await docOf(env, 'inspirations/' + id);
    assert.deepEqual([d.frames.side.length, d.frames.seat.length, d.frames.top.length], [36, 12, 2]);
    const all = [...d.frames.side, ...d.frames.seat, ...d.frames.top];
    assert.ok(all.every((p) => typeof p === 'string'));
    let checked = 0; const widths = new Set();
    for (const medium of all) {
      for (const p of [medium.replace(/\.webp$/, '_small.webp'), medium, medium.replace(/\.webp$/, '_large.webp')]) {
        const [buf] = await A.bucket.file(p).download();
        const m = await sharp(buf).metadata();
        assert.equal(m.format, 'webp', p);
        assert.equal(m.exif, undefined, p + ': EXIF');
        assert.ok(!buf.includes(Buffer.from('Exif')), p + ': שאריות EXIF');
        widths.add(m.width);
        checked++;
      }
    }
    assert.equal(checked, 150);
    assert.deepEqual([...widths].sort((a, b) => a - b), [320, 640, 960]); // המקור 960 – הגודל הגדול לא מוגדל
    console.log(`# 3.2: עובדו 50 צילומים, נבדקו ${checked} קבצים (3 לכל צילום), רוחב: ${[...widths].join('/')}`);
  });

  it('קובץ מקור עם GPS דרך כל המסלול (העלאה ← עיבוד ← Storage): במקור יש GPS, ובשלושת הקבצים שנוצרו אין', async () => {
    const id = await newInspiration();
    const src = await jpegWithGps(2400, 1800);
    assert.ok(exifHasGps((await sharp(src).metadata()).exif), 'תנאי קיום: GPS במקור');
    const rawPath = `inspiration_frames_raw/${id}/gps.jpg`;
    await putRaw(ctx(env, 'u_mgr').storage(), rawPath, src, 'image/jpeg');
    const [rawBack] = await A.bucket.file(rawPath).download();
    assert.ok(exifHasGps((await sharp(rawBack).metadata()).exif), 'תנאי קיום: GPS בקובץ שהועלה');
    const r = await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath, angle: 'top', index: 0 });
    assert.equal(r.status, 'OK', r.text);
    for (const p of Object.values(r.result.paths)) {
      const [buf] = await A.bucket.file(p).download();
      const m = await sharp(buf).metadata();
      assert.equal(m.exif, undefined, p);
      assert.ok(!buf.includes(Buffer.from('GPS-Test')) && !buf.includes(Buffer.from('Exif')), p);
    }
    assert.equal(r.result.width, 1280);
  });

  it('HEIC, קובץ שאינו תמונה (סיומת jpg) וקובץ מעל 15MB נדחים בעיבוד, עם הודעה בעברית, ושום דבר לא נכתב', async () => {
    const id = await newInspiration();
    await env.withSecurityRulesDisabled(async (c) => {
      const st = c.storage();
      await putRaw(st, `inspiration_frames_raw/${id}/iphone.jpg`, FAKE_HEIC, 'image/jpeg');
      await putRaw(st, `inspiration_frames_raw/${id}/text.jpg`, Buffer.from('לא תמונה'), 'image/jpeg');
      await putRaw(st, `inspiration_frames_raw/${id}/big.jpg`, new Uint8Array(15 * MB + 1), 'image/jpeg');
    });
    const cases = [['iphone.jpg', /HEIC/], ['text.jpg', /אינו תמונה/], ['big.jpg', /15MB/]];
    for (const [f, re] of cases) {
      const r = await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath: `inspiration_frames_raw/${id}/${f}`, angle: 'side', index: 0 });
      assert.equal(r.status, 'INVALID_ARGUMENT', `${f}: ${r.text}`);
      assert.match(r.message, re);
      assert.ok(HEB.test(r.message), f + ': הודעה בעברית');
    }
    const d = await docOf(env, 'inspirations/' + id);
    assert.deepEqual(d.frames.side, []);
    const [files] = await A.bucket.getFiles({ prefix: `inspirations/${id}/` });
    assert.equal(files.length, 0);
    // עובד לא מעבד (תנאי קיום: הקובץ קיים, והמנהל כן הצליח לעבד קובץ תקין באותה השראה)
    const good = `inspiration_frames_raw/${id}/ok.jpg`;
    await putRaw(ctx(env, 'u_mgr').storage(), good, await jpegWithGps(800, 600), 'image/jpeg');
    assert.equal((await call('processInspirationFrames', 'u_emp', { inspirationId: id, rawPath: good, angle: 'side', index: 0 })).status, 'PERMISSION_DENIED');
    assert.equal((await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath: good, angle: 'side', index: 0 })).status, 'OK');
    // נתיב של השראה אחרת / יציאה מהתיקייה – נדחה
    assert.equal((await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath: 'inspiration_frames_raw/other/ok.jpg', angle: 'side', index: 0 })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath: 'product_photos_raw/x.jpg', angle: 'side', index: 0 })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath: good, angle: 'top', index: 2 })).status, 'INVALID_ARGUMENT');
  });

  // ---------------- קריאה ע"י גולש ----------------
  it('גולש לא קורא השראה שלא פורסמה, שהתאריך שלה עבר או שעוד לא התחיל; כשהיא בתוקף ומפורסמת – כן', async () => {
    const draft = await newInspiration();
    const past = await newInspiration({ isHoliday: true, showFrom: '2025-01-01', showUntil: '2025-02-01' });
    const future = await newInspiration({ isHoliday: true, showFrom: '2099-01-01', showUntil: '2099-02-01' });
    const live = await newInspiration();
    for (const id of [draft, past, future, live]) await withFrame(env, id);
    for (const id of [past, future, live]) assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: id })).status, 'OK');
    const g = ctx(env, null).firestore(); const cust = ctx(env, 'c_priv').firestore();
    for (const id of [draft, past, future]) {
      await assertSucceeds(ctx(env, 'u_emp').firestore().doc('inspirations/' + id).get()); // תנאי קיום: המסמך קיים
      await assertFails(g.doc('inspirations/' + id).get());
      await assertFails(cust.doc('inspirations/' + id).get());
    }
    assert.equal((await docOf(env, 'inspirations/' + past)).active, true, 'ההשראה שעברה מפורסמת – נחסמת רק בגלל התאריך');
    await assertSucceeds(g.doc('inspirations/' + live).get());
    await assertSucceeds(cust.doc('inspirations/' + live).get());
    // הורדה מהאתר – שוב נחסם
    assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: live, publish: false })).status, 'OK');
    await assertFails(g.doc('inspirations/' + live).get());
  });

  // ---------------- נקודות על הצילום ----------------
  it('במסמך הקריא אין אף נקודה שלא אושרה – גם כשב-recognition_jobs יש הצעה שלא אושרה', async () => {
    const id = await newInspiration();
    await withFrame(env, id);
    // הצעת זיהוי שלא אושרה (pending_review) למוצר insp-p3
    await adminDb(env, (db) => db.doc('recognition_jobs/rj_pending').set({ inspirationId: id, framePath: `inspirations/${id}/frames/side/01.webp`, angle: 'side', status: 'pending_review', reviewedBy: null, detections: [{ x: 0.1, y: 0.1, label: 'קערה', suggestions: ['insp-p3'] }], isDemo: true }));
    assert.equal((await docOf(env, 'recognition_jobs/rj_pending')).detections.length, 1, 'תנאי קיום');
    // עובד לא מסמן
    assert.equal((await call('setInspirationHotspots', 'u_emp', { inspirationId: id, angle: 'side', hotspots: [{ productId: 'insp-p1', x: 0.5, y: 0.5, approved: true }] })).status, 'PERMISSION_DENIED');
    const r = await call('setInspirationHotspots', 'u_mgr', { inspirationId: id, angle: 'side', hotspots: [
      { productId: 'insp-p1', variantId: 'v1', x: 0.3, y: 0.6, approved: true },
      { productId: 'insp-p2', x: 0.8, y: 0.2, approved: false },
      { productId: 'insp-p2', x: 0.9, y: 0.9 },
    ] });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result, { saved: 1, skipped: 2 });
    assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: id })).status, 'OK');
    // מה שהגולש קורא
    let seen;
    await assertSucceeds((async () => { seen = (await ctx(env, null).firestore().doc('inspirations/' + id).get()).data(); })());
    const spots = Object.values(seen.hotspots).flat();
    assert.equal(spots.length, 1);
    assert.deepEqual({ p: spots[0].productId, n: spots[0].number, by: spots[0].approvedBy }, { p: 'insp-p1', n: 1, by: 'u_mgr' });
    assert.ok(spots.every((h) => h.approvedBy === 'u_mgr' && h.approvedAt));
    assert.ok(!JSON.stringify(seen).includes('insp-p3') || seen.items.some((x) => x.productId === 'insp-p3'), 'insp-p3 מופיע רק ברשימת הפריטים');
    assert.ok(!spots.some((h) => h.productId === 'insp-p3' || h.productId === 'insp-p2'));
    assert.equal((await docOf(env, 'recognition_jobs/rj_pending')).status, 'pending_review');
    // גולש לא קורא את הצעות הזיהוי; מנהל כן (תנאי קיום)
    await assertFails(ctx(env, null).firestore().doc('recognition_jobs/rj_pending').get());
    await assertFails(ctx(env, 'u_emp').firestore().doc('recognition_jobs/rj_pending').get());
    await assertSucceeds(ctx(env, 'u_mgr').firestore().doc('recognition_jobs/rj_pending').get());
    // נקודה למוצר שלא ברשימת הפריטים – נדחית; אישור עם recognitionJobId מסמן את ההצעה כמאושרת
    assert.equal((await call('setInspirationHotspots', 'u_mgr', { inspirationId: id, angle: 'side', hotspots: [{ productId: 'insp-off', x: 0.5, y: 0.5, approved: true }] })).status, 'INVALID_ARGUMENT');
    const ok = await call('setInspirationHotspots', 'u_mgr', { inspirationId: id, angle: 'side', recognitionJobId: 'rj_pending', hotspots: [{ productId: 'insp-p1', x: 0.3, y: 0.6, approved: true }, { productId: 'insp-p3', x: 0.1, y: 0.1, approved: true }] });
    assert.equal(ok.status, 'OK', ok.text);
    const job = await docOf(env, 'recognition_jobs/rj_pending');
    assert.deepEqual([job.status, job.reviewedBy], ['approved', 'u_mgr']);
    assert.deepEqual((await docOf(env, 'inspirations/' + id)).hotspots.side.map((h) => [h.productId, h.number]), [['insp-p1', 1], ['insp-p3', 3]]);
  });

  // ---------------- זיהוי ----------------
  it('RECOGNITION_PROVIDER=none (האמולטור): "הזיהוי האוטומטי כבוי – סמנו ידנית", מונה הבקשות של שרת הדמה = 0, ושום דבר לא נכתב', async () => {
    const id = await newInspiration();
    await withFrame(env, id);
    M.reset();
    assert.equal(M.state.requests.length, 0);
    const emp = await call('recognizeTableProducts', 'u_emp', { inspirationId: id, angle: 'side' });
    assert.equal(emp.status, 'PERMISSION_DENIED');
    const r = await call('recognizeTableProducts', 'u_mgr', { inspirationId: id, angle: 'side' });
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.enabled, false);
    assert.equal(r.result.provider, 'none');
    assert.equal(r.result.message, 'הזיהוי האוטומטי כבוי – סמנו ידנית');
    assert.equal(M.state.requests.length, 0, 'מונה הבקשות של שרת הדמה');
    assert.equal(M.state.listCalls, 0);
    assert.equal(await adminDb(env, async (db) => (await db.collection('recognition_jobs').get()).size), 0);
    assert.equal(await adminDb(env, async (db) => (await db.collection('ai_usage').get()).size), 0);
    console.log(`# 3.2: RECOGNITION_PROVIDER=none – בקשות לשרת הדמה של Gemini: ${M.state.requests.length}`);
    // ביקורת: המונה באמת סופר בקשות שיוצאות מפונקציות האמולטור (scanDocument הקיימת פונה לאותו שרת דמה)
    const img = (await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } }).jpeg().toBuffer()).toString('base64');
    const sc = await call('scanDocument', 'u_emp', { kind: 'product', files: [{ mimeType: 'image/jpeg', data: img }] });
    assert.equal(sc.status, 'OK', sc.text);
    assert.ok(M.state.requests.length >= 1, 'ביקורת: שרת הדמה רשם את הבקשה של scanDocument');
  });

  it('RECOGNITION_PROVIDER=mock (בתהליך הבדיקות, מול שרת הדמה המקומי): בקשה אחת, הצעה ב-recognition_jobs בלבד, וההשראה לא משתנה', async () => {
    const id = await newInspiration();
    const rawPath = `inspiration_frames_raw/${id}/s.jpg`;
    await putRaw(ctx(env, 'u_mgr').storage(), rawPath, await jpegWithGps(800, 600), 'image/jpeg');
    assert.equal((await call('processInspirationFrames', 'u_mgr', { inspirationId: id, rawPath, angle: 'side', index: 0 })).status, 'OK');
    const before = await docOf(env, 'inspirations/' + id);
    M.reset();
    const env0 = { RECOGNITION_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: H.PROJECT_ID };
    const res = await I.recognizeTableProducts(MANAGER_REQ({ inspirationId: id, angle: 'side' }), A.bucket, { base: `http://127.0.0.1:${M.PORT}`, key: 'mock', env: env0 });
    assert.equal(M.state.requests.length, 1);
    assert.equal(M.state.requests[0].kind, 'table');
    assert.equal(res.enabled, true);
    const job = await docOf(env, 'recognition_jobs/' + res.recognitionJobId);
    assert.equal(job.status, 'pending_review');
    assert.equal(job.inspirationId, id);
    assert.deepEqual(job.detections.map((d) => d.suggestions), [['insp-p1'], ['insp-p2']]); // 'not-in-insp' סונן
    assert.deepEqual((await docOf(env, 'inspirations/' + id)).hotspots, before.hotspots);
    // כתובת שאינה מקומית – סירוב, בלי בקשה
    M.reset();
    await assert.rejects(I.recognizeTableProducts(MANAGER_REQ({ inspirationId: id, angle: 'side' }), A.bucket, { base: 'https://generativelanguage.googleapis.com', env: env0 }), /שרת דמה מקומי/);
    await assert.rejects(I.recognizeTableProducts(MANAGER_REQ({ inspirationId: id, angle: 'side' }), A.bucket, { base: `http://127.0.0.1:${M.PORT}`, env: Object.assign({}, env0, { GCLOUD_PROJECT: 'largpeami' }) }), /אסור בפרויקט האמיתי/);
    assert.equal(M.state.requests.length, 0);
  });

  // ---------------- פרסום ----------------
  it('פרסום עם מוצר לא פעיל נכשל עם רשימת הפריטים; תנאי קיום: אחרי התיקון הפרסום מצליח. מוצר שאזל לא חוסם', async () => {
    const id = await newInspiration({ items: [{ productId: 'insp-p1', variantId: 'v1' }, { productId: 'insp-off', variantId: 'v1' }, { productId: 'insp-p2' }, { productId: 'no-such' }] });
    await withFrame(env, id);
    assert.equal((await call('publishInspiration', 'u_emp', { inspirationId: id })).status, 'PERMISSION_DENIED');
    const r = await call('publishInspiration', 'u_mgr', { inspirationId: id });
    assert.equal(r.status, 'FAILED_PRECONDITION', r.text);
    assert.match(r.message, /אי אפשר לפרסם: 2 פריטים/);
    assert.match(r.message, /דמו – מוצר 4 – המוצר לא פעיל/);
    assert.deepEqual(r.details.items.map((x) => [x.index, x.productId, x.reason]), [[2, 'insp-off', 'inactive'], [4, 'no-such', 'missing']]);
    assert.equal((await docOf(env, 'inspirations/' + id)).active, false);
    // בלי צילום "מהצד" – נדחה גם כשהמוצרים תקינים
    const noFrame = await newInspiration();
    const nf = await call('publishInspiration', 'u_mgr', { inspirationId: noFrame });
    assert.equal(nf.status, 'FAILED_PRECONDITION'); assert.match(nf.message, /צילום/);
    // תיקון: מוצרים פעילים בלבד, ואחד מהם אזל ← מתפרסם, והפריט שאזל מוחזר ברשימה
    await adminDb(env, (db) => db.doc('products/insp-p2/product_variants/v1').update({ soldOut: true }));
    const fix = await call('saveInspiration', 'u_mgr', { inspirationId: id, name: 'דמו – השראה לבדיקה', eventTypeId: 'kiddush', items: [{ productId: 'insp-p1', variantId: 'v1' }, { productId: 'insp-p2', variantId: 'v1' }] });
    assert.equal(fix.status, 'OK', fix.text);
    const ok = await call('publishInspiration', 'u_mgr', { inspirationId: id });
    assert.equal(ok.status, 'OK', ok.text);
    assert.deepEqual(ok.result.soldOut.map((x) => x.productId), ['insp-p2']);
    const d = await docOf(env, 'inspirations/' + id);
    assert.deepEqual([d.active, d.hidden, d.publishedBy], [true, false, 'u_mgr']);
    // שינוי ברשימת הפריטים של השראה מפורסמת מחזיר אותה לטיוטה
    const ch = await call('saveInspiration', 'u_mgr', { inspirationId: id, name: 'דמו – השראה לבדיקה', eventTypeId: 'kiddush', items: [{ productId: 'insp-p1', variantId: 'v1' }] });
    assert.deepEqual([ch.result.active, ch.result.unpublished], [false, true]);
  });

  it('השבתת מוצר בהשראה מפורסמת מסתירה אותה, ונוצרת התראה למנהל (notifications, Push במצב log). השראה אחרת לא מושפעת', async () => {
    const a = await newInspiration();
    const other = await newInspiration({ items: [{ productId: 'insp-p1', variantId: 'v1' }] });
    for (const id of [a, other]) { await withFrame(env, id); assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: id })).status, 'OK'); }
    await assertSucceeds(ctx(env, null).firestore().doc('inspirations/' + a).get()); // תנאי קיום: לפני ההשבתה הגולש רואה
    assert.equal((await call('buildTableSet', null, { guests: 10, inspirationId: a })).status, 'OK');
    // עובד לא משבית מוצר (תנאי קיום להרשאה הקיימת) – ושום דבר לא משתנה
    assert.equal((await call('saveProduct', 'u_emp', { productId: 'insp-p3', product: { active: false } })).status, 'PERMISSION_DENIED');
    assert.equal((await docOf(env, 'inspirations/' + a)).active, true);
    const r = await call('saveProduct', 'u_mgr', { productId: 'insp-p3', product: { active: false } });
    assert.equal(r.status, 'OK', r.text);
    const d = await docOf(env, 'inspirations/' + a);
    assert.deepEqual([d.active, d.hidden], [false, true]);
    assert.equal((await docOf(env, 'inspirations/' + other)).active, true);
    await assertFails(ctx(env, null).firestore().doc('inspirations/' + a).get());
    assert.equal((await call('buildTableSet', null, { guests: 10, inspirationId: a })).status, 'NOT_FOUND');
    const notes = await adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', 'inspiration_hidden').get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())));
    assert.equal(notes.length, 1);
    assert.deepEqual([notes[0].to, notes[0].channel, notes[0].inspirationId, notes[0].productId, notes[0].pushState], ['manager', 'site', a, 'insp-p3', 'sent']);
    assert.match(notes[0].body, /הוסתרה/);
    // לקוח לא קורא את ההתראה של המנהל; מנהל כן
    await assertFails(ctx(env, 'c_priv').firestore().doc('notifications/' + notes[0]._id).get());
    await assertFails(ctx(env, 'u_emp').firestore().doc('notifications/' + notes[0]._id).get());
    await assertSucceeds(ctx(env, 'u_mgr').firestore().doc('notifications/' + notes[0]._id).get());
    // שמירה נוספת של המוצר – לא נוצרת התראה כפולה (ההשראה כבר מוסתרת)
    assert.equal((await call('saveProduct', 'u_mgr', { productId: 'insp-p3', product: { active: false } })).status, 'OK');
    assert.equal(await adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', 'inspiration_hidden').get()).size), 1);
    // יומן: הסתרה אוטומטית
    assert.equal(await adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', 'inspiration_auto_hide').get()).size), 1);
  });

  it('מוצר בהשראה מפורסמת שאזל: ההשראה נשארת מוצגת, והמנהל מקבל התראה אחת ביום (ב5)', async () => {
    const id = await newInspiration();
    await withFrame(env, id);
    assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: id })).status, 'OK');
    const r = await call('setVariantSoldOut', 'u_mgr', { productId: 'insp-p2', variantId: 'v1', soldOut: true });
    assert.equal(r.status, 'OK', r.text);
    const d = await docOf(env, 'inspirations/' + id);
    assert.deepEqual([d.active, d.hidden], [true, false]);
    await assertSucceeds(ctx(env, null).firestore().doc('inspirations/' + id).get());
    const kinds = async () => adminDb(env, async (db) => (await db.collection('notifications').where('to', '==', 'manager').get()).docs.map((x) => x.get('kind')));
    assert.deepEqual(await kinds(), ['inspiration_item_sold_out']);
    await call('setVariantSoldOut', 'u_mgr', { productId: 'insp-p2', variantId: 'v1', soldOut: false });
    await call('setVariantSoldOut', 'u_mgr', { productId: 'insp-p2', variantId: 'v1', soldOut: true });
    assert.deepEqual(await kinds(), ['inspiration_item_sold_out']);
  });

  // ---------------- סבב 2 ----------------
  it('סבב 2: השבתת מוצר בייבוא (importProducts, commit) מסתירה את ההשראה המפורסמת ויוצרת התראה למנהל', async () => {
    const id = await newInspiration();
    await withFrame(env, id);
    assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: id })).status, 'OK');
    const rows = [{ sku: 'INSP-P3', active: false }];
    const pv = await call('importProducts', 'u_mgr', { mode: 'preview', rows });
    assert.equal(pv.status, 'OK', pv.text);
    assert.equal(pv.result.counts.updated, 1, 'תנאי קיום: הייבוא מעדכן את המוצר הקיים');
    assert.equal((await docOf(env, 'inspirations/' + id)).active, true, 'תצוגה מקדימה לא משנה דבר');
    const cm = await call('importProducts', 'u_mgr', { mode: 'commit', rows, previewHash: pv.result.previewHash });
    assert.equal(cm.status, 'OK', cm.text);
    assert.equal((await docOf(env, 'products/insp-p3')).active, false);
    const d = await docOf(env, 'inspirations/' + id);
    assert.deepEqual([d.active, d.hidden], [false, true]);
    await assertFails(ctx(env, null).firestore().doc('inspirations/' + id).get());
    const notes = await adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', 'inspiration_hidden').get()).docs.map((x) => x.data()));
    assert.deepEqual(notes.map((n) => [n.to, n.inspirationId, n.productId]), [['manager', id, 'insp-p3']]);
  });

  it('סבב 2: כישלון בבדיקה החוזרת לא נבלע – נרשם ביומן השרת והמנהל מקבל התראה', async () => {
    const errs = []; const orig = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    let r;
    try { r = await I.recheckSafe(A.db, ['insp-p1'], 'importProducts', async () => { throw new Error('תקלה מדומה'); }); } finally { console.error = orig; }
    assert.deepEqual([r.ok, r.error], [false, 'תקלה מדומה']);
    assert.ok(errs.some((x) => /inspirations recheck failed/.test(x) && /importProducts/.test(x)), 'נרשם ביומן השרת');
    const notes = await adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', 'inspiration_recheck_failed').get()).docs.map((x) => x.data()));
    assert.equal(notes.length, 1);
    assert.deepEqual([notes[0].to, notes[0].channel, notes[0].source, notes[0].productIds], ['manager', 'site', 'importProducts', ['insp-p1']]);
    // תנאי קיום: בלי כישלון – אין התראה כזו
    const ok = await I.recheckSafe(A.db, ['insp-p1'], 'saveProduct');
    assert.equal(ok.ok, true);
    assert.equal(await adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', 'inspiration_recheck_failed').get()).size), 1);
  });

  it('סבב 2: הסריקה הלילית ב-scheduledAlerts מסתירה השראה עם מוצר שהושבת בלי בדיקה חוזרת; מחוץ לשעה 03 היא לא רצה', async () => {
    const CO = require('../functions/lib/checkout');
    assert.equal(CO.runScheduledAlerts.withInspirationSweep, true, 'scheduledAlerts עטוף בסריקה');
    const id = await newInspiration();
    const other = await newInspiration({ items: [{ productId: 'insp-p1', variantId: 'v1' }] });
    for (const x of [id, other]) { await withFrame(env, x); assert.equal((await call('publishInspiration', 'u_mgr', { inspirationId: x })).status, 'OK'); }
    // השבתה ישירות במסד – עוקפת את כל הפונקציות (כמו בדיקה חוזרת שנכשלה)
    await adminDb(env, (db) => db.doc('products/insp-p3').update({ active: false }));
    const noon = Date.parse('2026-10-31T10:00:00Z'); // 12:00 בישראל
    const night = Date.parse('2026-10-31T01:30:00Z'); // 03:30 בישראל (שעון חורף, UTC+2)
    assert.deepEqual(await I.dailySweep(A.db, noon), { skipped: true });
    await CO.runScheduledAlerts(noon);
    assert.equal((await docOf(env, 'inspirations/' + id)).active, true, 'בצהריים הסריקה לא רצה');
    await CO.runScheduledAlerts(night);
    const d = await docOf(env, 'inspirations/' + id);
    assert.deepEqual([d.active, d.hidden], [false, true]);
    assert.equal((await docOf(env, 'inspirations/' + other)).active, true, 'השראה בלי המוצר לא מושפעת');
    assert.equal(await adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', 'inspiration_hidden').get()).size), 1);
    const again = await I.dailySweep(A.db, night);
    assert.deepEqual([again.skipped, again.ok, again.result.hidden], [false, true, []]);
  });

  it('סבב 2: כשרשימת הפריטים משתנה, המספר של כל נקודה מחושב מחדש לפי המקום החדש ברשימה', async () => {
    const id = await newInspiration(); // [p1, p2, p3]
    const r = await call('setInspirationHotspots', 'u_mgr', { inspirationId: id, angle: 'side', hotspots: [
      { productId: 'insp-p2', x: 0.2, y: 0.2, approved: true }, { productId: 'insp-p3', x: 0.3, y: 0.3, approved: true }] });
    assert.equal(r.status, 'OK', r.text);
    const spots = async () => (await docOf(env, 'inspirations/' + id)).hotspots.side.map((h) => [h.productId, h.number]);
    assert.deepEqual(await spots(), [['insp-p2', 2], ['insp-p3', 3]]);
    const save = (items) => call('saveInspiration', 'u_mgr', { inspirationId: id, name: 'דמו – השראה לבדיקה', eventTypeId: 'kiddush', items });
    // הסרת הפריט הראשון
    assert.equal((await save([{ productId: 'insp-p2', variantId: 'v1' }, { productId: 'insp-p3' }])).status, 'OK');
    assert.deepEqual(await spots(), [['insp-p2', 1], ['insp-p3', 2]]);
    // שינוי סדר בלבד
    assert.equal((await save([{ productId: 'insp-p3' }, { productId: 'insp-p2', variantId: 'v1' }])).status, 'OK');
    assert.deepEqual(await spots(), [['insp-p2', 2], ['insp-p3', 1]]);
    // הסרת פריט שיש עליו נקודה – הנקודה נמחקת
    assert.equal((await save([{ productId: 'insp-p3' }])).status, 'OK');
    assert.deepEqual(await spots(), [['insp-p3', 1]]);
    const all = (await docOf(env, 'inspirations/' + id)).hotspots.side;
    assert.ok(all.every((h) => h.approvedBy === 'u_mgr'), 'האישור המקורי נשמר');
  });
});
