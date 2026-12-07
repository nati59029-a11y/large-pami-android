'use strict';
// שלב 3.9: השלמה להמחשה (saveStagingItem), בסיסי שולחן ריק (saveTableBase) ומנוע ההרכבה composeTableScene.
// חלק 1 – בדיקות יחידה בלי מסד (התכנון, המפתח למטמון, אימות פינות). חלק 2 – מול האמולטור (פונקציות, Firestore ו-Storage).
// התמונות: בסיס "עגול – מהצד" מ-scripts/make-demo-media.js ("תמונת דמה"), וגזירי בדיקה בצבעים מוחלטים שנוצרים כאן. אין הורדה מהאינטרנט.
// הנתונים: buildTableSetDemoDocs (scripts/demo-data.js) – נתוני דמו בלבד; הסכום 487 ₪ מחושב בשרת ולא כתוב בקוד.

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const S = require('../functions/lib/staging');
const { buildTableSetDemoDocs } = require('../scripts/demo-data');

const FUNCS = path.join(H.ROOT, 'functions');
const sharp = require(require.resolve('sharp', { paths: [FUNCS] }));
const FONT = path.join(FUNCS, 'assets', 'fonts', 'Heebo-wght.ttf');
const DEMO = buildTableSetDemoDocs();
const INSP = 'demo-insp-30';
const PRODUCT_IDS = ['demo-ts-01', 'demo-ts-02', 'demo-ts-03', 'demo-ts-04', 'demo-ts-05', 'demo-ts-06', 'demo-ts-07'];
// צבעים מוחלטים וברורים לגזירי המוצרים (גזיר i שייך למוצר i), ולפריטי ההשלמה
const ITEM_COLORS = [[230, 30, 30], [30, 30, 230], [230, 230, 30], [230, 30, 230], [30, 230, 230], [120, 60, 0], [255, 128, 0]];
const STAGING_COLORS = { drink_bottle: [0, 110, 60], roll: [160, 100, 200], salad: [120, 190, 60] };
const CORNERS = [{ x: 0.12, y: 0.31 }, { x: 0.88, y: 0.31 }, { x: 0.88, y: 0.63 }, { x: 0.12, y: 0.63 }]; // השולחן בבסיס הדמו "עגול – מהצד"
const BASE_REQ = (extra) => Object.assign({ shape: 'round', angle: 'side', base: { widthCm: 240, depthCm: 240, corners: CORNERS } }, extra);
const dist = (a, b) => Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);

// גזיר בדיקה: ריבוע 128×128 שקוף, ובמרכזו ריבוע צבעוני 96×96 (שוליים שקופים של 16 פיקסלים)
async function cutoutPng(rgb) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect x="16" y="16" width="96" height="96" fill="rgb(${rgb.join(',')})"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}
const b64 = (buf) => buf.toString('base64');
async function rawOf(buf) {
  const r = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: r.data, w: r.info.width, h: r.info.height };
}
const pixel = (img, x, y) => { const i = (y * img.w + x) * 3; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
function countNear(img, rgb, tol) {
  let n = 0;
  for (let i = 0; i < img.data.length; i += 3) if (dist([img.data[i], img.data[i + 1], img.data[i + 2]], rgb) <= tol) n++;
  return n;
}
// פס הכיתוב כמו שצריך להיראות: רקע #111111 וטקסט לבן באמצע (נבנה כאן בנפרד מהשרת)
async function referenceBand(width, text) {
  const t = await sharp({ text: { text: `<span foreground="#ffffff">${text}</span>`, font: 'Heebo Bold 24', fontfile: FONT, rgba: true, dpi: 72 } }).png().toBuffer();
  const m = await sharp(t).metadata();
  return sharp({ create: { width, height: S.CAPTION_HEIGHT, channels: 3, background: { r: 17, g: 17, b: 17 } } })
    .composite([{ input: t, left: Math.round((width - m.width) / 2), top: Math.round((S.CAPTION_HEIGHT - m.height) / 2) }]).png().toBuffer();
}
function meanAbsDiff(a, b) {
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += Math.abs(a.data[i] - b.data[i]);
  return s / a.data.length;
}

// =============================================================================================
// חלק 1: יחידה
// =============================================================================================
describe('3.9 – יחידה: תכנון ההרכבה, פינות, מפתח המטמון וכיתוב', () => {
  const plan = (extra) => S.layoutScene(Object.assign({ corners: CORNERS, shape: 'round', angle: 'side', width: 960, height: 720, nProducts: 7, baseGuests: 30, staging: [] }, extra));
  const inside = (s, W, Hh) => s.left >= 0 && s.top >= 0 && s.left + s.size <= W && s.top + s.size <= Hh;

  it('מספר המוצרים שהונחו = מספר הפריטים (1 עד 50), כל גזיר בתוך התמונה, והתכנון דטרמיניסטי', () => {
    for (const n of [1, 2, 7, 13, 50]) {
      const p = plan({ nProducts: n });
      const prods = p.filter((s) => s.kind === 'product');
      assert.equal(prods.length, n, `n=${n}`);
      assert.deepEqual([...new Set(prods.map((s) => s.ref))].sort((a, b) => a - b), Array.from({ length: n }, (_, i) => i));
      assert.ok(prods.every((s) => inside(s, 960, 720)), `n=${n}: גזיר יוצא מהתמונה`);
    }
    assert.deepEqual(plan({}), plan({}));
    assert.equal(plan({ nProducts: 0 }).length, 0);
  });

  it('הקטנה לפי עומק: מה שרחוק קטן יותר (מהצד), ובמבט מלמעלה אין הקטנה ואין צל. הגזירים לא יוצאים מהמרובע של השולחן', () => {
    const side = plan({ nProducts: 7 }).filter((s) => s.kind === 'product');
    const back = Math.min(...side.map((s) => s.anchorY)); const front = Math.max(...side.map((s) => s.anchorY));
    const sBack = side.find((s) => s.anchorY === back); const sFront = side.find((s) => s.anchorY === front);
    assert.ok(sBack.size < sFront.size, `גזיר רחוק ${sBack.size} צריך להיות קטן מקרוב ${sFront.size}`);
    assert.ok(side.every((s) => s.shadow === true));
    const top = plan({ angle: 'top', nProducts: 7 }).filter((s) => s.kind === 'product');
    assert.equal(new Set(top.map((s) => s.size)).size, 1);
    assert.ok(top.every((s) => s.shadow === false));
    // הנקודה על השולחן בתוך המרובע (גודל התמונה 960×720)
    for (const s of side) assert.ok(s.anchorX >= 0.12 * 960 && s.anchorX <= 0.88 * 960 && s.anchorY >= 0.31 * 720 && s.anchorY <= 0.63 * 720, JSON.stringify(s));
    assert.equal(S.depthScale('top', 0), 1);
    assert.ok(S.depthScale('side', 0) < S.depthScale('side', 1));
  });

  it('פריטי השלמה: בקבוקים לפי מספר האורחים, לחמניות וסלטים על המוצרים הראשונים (לחמנייה בצד אחד וסלט בצד השני)', () => {
    const st = [{ id: 'b', kind: 'drink_bottle', placement: 'per_table' }, { id: 'r', kind: 'roll', placement: 'in_vessel' }, { id: 's', kind: 'salad', placement: 'in_vessel' }];
    const p = plan({ staging: st });
    const by = (id) => p.filter((s) => s.kind === 'staging' && s.ref === id);
    assert.equal(by('b').length, 3); // 30 אורחים ← 3 בקבוקים
    assert.equal(by('r').length, 4);
    assert.equal(by('s').length, 4);
    assert.deepEqual(by('r').map((s) => s.onProduct).sort(), [0, 1, 2, 3]);
    assert.deepEqual(by('s').map((s) => s.onProduct).sort(), [0, 1, 2, 3]);
    assert.ok(by('r').every((s, i) => s.anchorX < by('s')[i].anchorX), 'לחמנייה משמאל לסלט');
    assert.equal(plan({ staging: [{ id: 'b', kind: 'drink_bottle', placement: 'per_table' }], baseGuests: 8 }).filter((s) => s.kind === 'staging').length, 1);
    assert.equal(plan({ staging: [{ id: 'x', kind: 'drink_bottle', placement: 'per_seat' }], baseGuests: 40 }).filter((s) => s.kind === 'staging').length, 12);
    assert.equal(plan({ nProducts: 0, staging: [{ id: 'r', kind: 'roll', placement: 'in_vessel' }] }).length, 0); // אין מוצר לשים עליו
  });

  it('נקודות פינה: מרובע קמור בסדר הנכון בלבד, ושטח של לפחות 2%', () => {
    assert.equal(S.cleanCorners(CORNERS).length, 4);
    assert.throws(() => S.cleanCorners(CORNERS.slice(0, 3)), /4 נקודות/);
    assert.throws(() => S.cleanCorners([CORNERS[0], CORNERS[2], CORNERS[1], CORNERS[3]]), /לפי הסדר/); // סדר "פרפר"
    assert.throws(() => S.cleanCorners([{ x: 0.1, y: 0.1 }, { x: 0.12, y: 0.1 }, { x: 0.12, y: 0.12 }, { x: 0.1, y: 0.12 }]), /קטן מדי/);
    assert.throws(() => S.cleanCorners([{ x: 2, y: 0.1 }, ...CORNERS.slice(1)]), /בין 0 ל-1/);
    assert.throws(() => S.cleanCorners([{ x: 0.1, y: 0.1, z: 1 }, ...CORNERS.slice(1)]), /צריך x ו-y/);
  });

  it('מפתח המטמון: אותו קלט ← אותו מפתח; שינוי בתמונה, בפריט או בכיתוב ← מפתח אחר. כיתוב דמה אם כל אחד מהמקורות דמה', () => {
    const k = (o) => S.cacheKeyOf(Object.assign({ i: 'a', shape: 'round', angle: 'side', items: [['p1', 'v1', 'x.webp']], staging: [], cap: 'demo' }, o));
    assert.equal(k({}), k({}));
    assert.match(k({}), /^[0-9a-f]{40}$/);
    for (const o of [{ i: 'b' }, { shape: 'rect' }, { angle: 'top' }, { items: [['p1', 'v1', 'y.webp']] }, { staging: [['s', 'roll', 'in_vessel', 'z.webp']] }, { cap: 'real' }]) assert.notEqual(k(o), k({}), JSON.stringify(o));
    assert.equal(S.captionKindOf([false, false, false]), 'real');
    assert.equal(S.captionKindOf([false, true, false]), 'demo');
    assert.equal(S.CAPTION_DEMO, 'תמונת דמה');
    assert.equal(S.CAPTION_REAL, 'הדמיה מצילומים אמיתיים');
  });

  it('פריט השלמה לא נכנס לשום חישוב מחיר, הזמנה או ליקוט: הקוד של החישובים לא מזכיר אותו', () => {
    for (const f of ['tableSet.js', 'checkout.js', 'pricing.js', 'orderFlow.js', 'orderMoney.js', 'staffOrders.js', 'promotions.js', 'listToCart.js']) {
      const src = fs.readFileSync(path.join(FUNCS, 'lib', f), 'utf8');
      assert.equal(/staging_items|stagingItem|saveStagingItem/.test(src), false, `${f} מזכיר פריטי השלמה`);
    }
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
const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }];
const adminDb = async (env, fn) => { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; };
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const setDoc = (env, p, data) => adminDb(env, (db) => db.doc(p).set(data, { merge: true }));
const countDocs = (env, c) => adminDb(env, async (db) => (await db.collection(c).get()).size);
const ctx = (env, uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext());
const putRaw = (st, p, data, contentType) => new Promise((ok, no) => st.ref(p).put(data, { contentType }).then(ok, no));
async function awayFromHourEdge() { const left = 3600000 - (Date.now() % 3600000); if (left < 30000) await new Promise((r) => setTimeout(r, left + 1000)); }
const ORDER = (items) => ({
  items, fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' },
  contact: { name: 'דמו – קונה', phone: '050-0000000', email: `buyer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.invalid` }, installments: 1, termsAccepted: true,
});

describe('3.9 – אמולטור: השלמה להמחשה, בסיסי שולחן והרכבה', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env; let A; let media; let baseJpg;
  before(async () => {
    env = await H.getEnv();
    A = admin();
    media = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'staging-media-'));
    execFileSync(process.execPath, [path.join(H.ROOT, 'scripts', 'make-demo-media.js'), '--out', media], { stdio: 'pipe' });
    baseJpg = fs.readFileSync(path.join(media, 'table-bases', 'base-round-white.jpg'));
  });
  after(async () => {
    fs.rmSync(media, { recursive: true, force: true });
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // נתוני הדמו של 3.1 (השראה ל-30 אורחים, 7 מוצרים), תמונת גזיר לכל מוצר, ובסיס "עגול – מהצד" שנשמר דרך הפונקציה
  async function seed({ withBase = true } = {}) {
    await H.seed(env);
    await env.clearStorage();
    await A.bucket.deleteFiles({ force: true }); // הדלי של הפונקציות (demo-largpeami) אינו הדלי ש-clearStorage מנקה
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const b = db.batch();
      for (const d of DEMO.docs) b.set(db.doc(d.path), d.data);
      b.set(db.doc('settings/public'), {
        siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6, interestFree: true }, lead: { minLeadTimeHours: 48 },
        quantity: { defaultMarginPercent: 10 },
        suggestions: { reserve: { active: true, percentOfGuests: 10, productIds: DEMO.publicSettingsPatch['suggestions.reserve.productIds'] }, serving: { types: ['קערות הגשה', 'מגשים'] } },
      });
      b.set(db.doc('settings/private'), { invoices: { vatRate: 18 } });
      b.set(db.doc('customers/c_priv'), { type: 'customer_private', name: 'דמו – פרטי', email: 'c_priv@example.invalid', createdVia: 'checkout', active: true });
      await b.commit();
    });
    for (let i = 0; i < PRODUCT_IDS.length; i++) {
      const png = await cutoutPng(ITEM_COLORS[i]);
      const p = `products/${PRODUCT_IDS[i]}/v1/front_1.webp`;
      await A.bucket.file(p).save(await sharp(png).webp({ lossless: true }).toBuffer(), { contentType: 'image/webp', resumable: false });
      await setDoc(env, `products/${PRODUCT_IDS[i]}/product_variants/v1`, { images: [{ path: p, angle: 'front', order: 1, isMain: true }], placeholder: false });
    }
    if (withBase) {
      const r = await call('saveTableBase', 'u_mgr', BASE_REQ({ image: { data: b64(baseJpg) } }));
      assert.equal(r.status, 'OK', r.text);
    }
  }
  const compose = (data, uid) => call('composeTableScene', uid === undefined ? null : uid, Object.assign({ inspirationId: INSP, shape: 'round', angle: 'side' }, data));
  async function saveStaging(kind, extra, uid) {
    const png = await cutoutPng(STAGING_COLORS[kind]);
    return call('saveStagingItem', uid === undefined ? 'u_mgr' : uid, { item: Object.assign({ kind, name: 'דמו – ' + kind }, extra), image: { data: b64(png) } });
  }
  async function outImage(res) {
    const [buf] = await A.bucket.file(res.path).download();
    return { buf, meta: await sharp(buf).metadata(), img: await rawOf(buf) };
  }

  // ---------------- saveStagingItem ----------------
  it('saveStagingItem: עובד, לקוח, גולש ועובד מושבת נחסמים; מנהל מצליח (תנאי קיום). אחרי החסימות לא נוצר מסמך ולא קובץ', async () => {
    await seed({ withBase: false });
    for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      const r = await saveStaging('roll', {}, uid);
      assert.equal(r.status, st, `${uid}: ${r.text}`);
    }
    assert.equal(await countDocs(env, 'staging_items'), 0);
    assert.equal((await A.bucket.getFiles({ prefix: 'staging_items/' }))[0].length, 0);
    const ok = await saveStaging('roll', {});
    assert.equal(ok.status, 'OK', ok.text);
    const d = await docOf(env, 'staging_items/' + ok.result.stagingId);
    assert.equal(d.kind, 'roll'); assert.equal(d.active, true); assert.equal(d.isDemo, true);
    assert.deepEqual(d.fitsVessels, ['plate']); assert.equal(d.placement, 'in_vessel'); assert.equal(d.source, 'own_photo');
    assert.equal(d.createdBy, 'u_mgr'); assert.equal(d.transparent, true);
    assert.equal((await A.bucket.getFiles({ prefix: 'staging_items/' }))[0].length, 1);
    assert.equal(await adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', 'staging_item_create').get()).size), 1);
  });

  it('saveStagingItem: licensed בלי licenseNote נדחה, ועם הערה נשמר. גם שינוי של פריט קיים ל-licensed בלי הערה נדחה. עובד לא שומר, מנהל כן', async () => {
    await seed({ withBase: false });
    const no = await saveStaging('salad', { source: 'licensed' });
    assert.equal(no.status, 'INVALID_ARGUMENT'); assert.match(no.message, /רישיון/);
    const short = await saveStaging('salad', { source: 'licensed', licenseNote: 'x' });
    assert.equal(short.status, 'INVALID_ARGUMENT');
    assert.equal(await countDocs(env, 'staging_items'), 0);
    assert.equal((await A.bucket.getFiles({ prefix: 'staging_items/' }))[0].length, 0, 'נדחה לפני שמירת הקובץ');
    const emp = await saveStaging('salad', { source: 'licensed', licenseNote: 'Pexels, רישיון חופשי למסחר, הורד 1.11.2026' }, 'u_emp');
    assert.equal(emp.status, 'PERMISSION_DENIED');
    const ok = await saveStaging('salad', { source: 'licensed', licenseNote: 'Pexels, רישיון חופשי למסחר, הורד 1.11.2026' });
    assert.equal(ok.status, 'OK', ok.text);
    assert.equal((await docOf(env, 'staging_items/' + ok.result.stagingId)).licenseNote, 'Pexels, רישיון חופשי למסחר, הורד 1.11.2026');
    // פריט קיים בצילום עצמי שהופך לרישיון בלי הערה
    const own = await saveStaging('roll', {});
    const upd = await call('saveStagingItem', 'u_mgr', { stagingId: own.result.stagingId, item: { source: 'licensed' } });
    assert.equal(upd.status, 'INVALID_ARGUMENT'); assert.match(upd.message, /רישיון/);
    assert.equal((await docOf(env, 'staging_items/' + own.result.stagingId)).source, 'own_photo');
    // מחיקת ההערה מפריט ברישיון נדחית; עדכון עם הערה חדשה מצליח, בלי להעלות תמונה חדשה
    const clr = await call('saveStagingItem', 'u_mgr', { stagingId: ok.result.stagingId, item: { licenseNote: '' } });
    assert.equal(clr.status, 'INVALID_ARGUMENT');
    const upd2 = await call('saveStagingItem', 'u_mgr', { stagingId: ok.result.stagingId, item: { licenseNote: 'Unsplash, רישיון חופשי' } });
    assert.equal(upd2.status, 'OK', upd2.text);
    assert.equal(upd2.result.imagePath, ok.result.imagePath);
  });

  it('saveStagingItem: תמונה בלי רקע שקוף, HEIC, קובץ שאינו תמונה וגדול מ-5MB נדחים בעברית. שקופה נשמרת כ-WebP עם שקיפות ובלי מידע נסתר', async () => {
    await seed({ withBase: false });
    const send = (buf) => call('saveStagingItem', 'u_mgr', { item: { kind: 'drink_bottle', name: 'דמו – בקבוק' }, image: { data: b64(buf) } });
    const jpg = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 10, g: 20, b: 30 } } }).jpeg().toBuffer();
    const opaquePng = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 10, g: 20, b: 30, alpha: 1 } } }).png().toBuffer();
    const heic = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic', 'latin1'), Buffer.from([0, 0, 0, 0]), Buffer.from('mif1heic', 'latin1'), Buffer.alloc(64)]);
    for (const [buf, re] of [[jpg, /רקע שקוף/], [opaquePng, /רקע שקוף/], [heic, /HEIC/], [Buffer.from('זה לא תמונה'), /אינו תמונה/], [Buffer.alloc(5 * 1024 * 1024 + 1), /5MB/]]) {
      const r = await send(buf);
      assert.equal(r.status, 'INVALID_ARGUMENT', r.text); assert.match(r.message, re);
    }
    const noImg = await call('saveStagingItem', 'u_mgr', { item: { kind: 'roll', name: 'דמו' } });
    assert.equal(noImg.status, 'INVALID_ARGUMENT'); assert.match(noImg.message, /תמונה/);
    assert.equal(await countDocs(env, 'staging_items'), 0);
    assert.equal((await A.bucket.getFiles({ prefix: 'staging_items/' }))[0].length, 0);
    const ok = await send(await cutoutPng([200, 50, 50]));
    assert.equal(ok.status, 'OK', ok.text);
    const [buf] = await A.bucket.file(ok.result.imagePath).download();
    const m = await sharp(buf).metadata();
    assert.equal(m.format, 'webp'); assert.equal(m.hasAlpha, true); assert.equal(m.exif, undefined);
    const bad = await call('saveStagingItem', 'u_mgr', { item: { kind: 'bottle', name: 'x', placement: 'floating', bogus: 1 }, image: { data: b64(await cutoutPng([1, 2, 3])) } });
    assert.equal(bad.status, 'INVALID_ARGUMENT');
  });

  // ---------------- saveTableBase ----------------
  it('saveTableBase: עובד, לקוח וגולש נחסמים; מנהל מצליח. 5 צורות × 3 זוויות; פינות לא תקינות, בסיס חדש בלי תמונה ובלי מידות נדחים', async () => {
    await seed({ withBase: false });
    const img = { data: b64(baseJpg) };
    for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      assert.equal((await call('saveTableBase', uid, BASE_REQ({ image: img }))).status, st);
    }
    assert.equal(await countDocs(env, 'table_bases'), 0);
    assert.equal((await call('saveTableBase', 'u_mgr', BASE_REQ({ shape: 'circle', image: img }))).status, 'INVALID_ARGUMENT');
    assert.equal((await call('saveTableBase', 'u_mgr', BASE_REQ({ angle: 'front', image: img }))).status, 'INVALID_ARGUMENT');
    const badCorners = await call('saveTableBase', 'u_mgr', BASE_REQ({ image: img, base: { widthCm: 240, depthCm: 240, corners: [CORNERS[0], CORNERS[2], CORNERS[1], CORNERS[3]] } }));
    assert.equal(badCorners.status, 'INVALID_ARGUMENT'); assert.match(badCorners.message, /לפי הסדר/);
    const noImage = await call('saveTableBase', 'u_mgr', BASE_REQ({}));
    assert.equal(noImage.status, 'INVALID_ARGUMENT'); assert.match(noImage.message, /צילום/);
    const noDims = await call('saveTableBase', 'u_mgr', { shape: 'rect', angle: 'top', image: img });
    assert.equal(noDims.status, 'INVALID_ARGUMENT');
    const notImg = await call('saveTableBase', 'u_mgr', BASE_REQ({ image: { data: b64(Buffer.from('טקסט')) } }));
    assert.equal(notImg.status, 'INVALID_ARGUMENT'); assert.match(notImg.message, /אינו תמונה/);
    assert.equal(await countDocs(env, 'table_bases'), 0);
    assert.equal((await A.bucket.getFiles({ prefix: 'table_bases/' }))[0].length, 0);
    // כל 15 הצירופים נשמרים
    for (const shape of S.SHAPES) {
      for (const angle of S.ANGLES) {
        const r = await call('saveTableBase', 'u_mgr', { shape, angle, base: { widthCm: 200, depthCm: 100, corners: CORNERS }, image: img });
        assert.equal(r.status, 'OK', `${shape}/${angle}: ${r.text}`);
        assert.equal(r.result.baseId, `${shape}_${angle}`);
      }
    }
    assert.equal(await countDocs(env, 'table_bases'), 15);
    const d = await docOf(env, 'table_bases/round_side');
    assert.equal(d.width, 960); assert.equal(d.height, 720); assert.equal(d.active, true); assert.equal(d.isDemo, true); assert.deepEqual(d.corners, CORNERS);
    const [buf] = await A.bucket.file(d.imagePath).download();
    const m = await sharp(buf).metadata();
    assert.equal(m.format, 'webp'); assert.equal(m.exif, undefined);
    // עדכון בלי תמונה: רק המידות, והתמונה נשארת
    const upd = await call('saveTableBase', 'u_mgr', { shape: 'round', angle: 'side', base: { widthCm: 250 } });
    assert.equal(upd.status, 'OK', upd.text); assert.equal(upd.result.created, false);
    const d2 = await docOf(env, 'table_bases/round_side');
    assert.equal(d2.widthCm, 250); assert.equal(d2.imagePath, d.imagePath);
    // רשימת הצורות והזוויות לאתר
    const ls = await call('composeTableScene', null, { listShapes: true });
    assert.equal(ls.status, 'OK', ls.text);
    assert.deepEqual(Object.keys(ls.result.shapes).sort(), [...S.SHAPES].sort());
    assert.deepEqual(ls.result.shapes.round, ['side', 'seat', 'top']);
  });

  // ---------------- composeTableScene ----------------
  it('הרכבה על "עגול – מהצד": גודל צפוי, כיתוב "תמונת דמה", 7 גזירים = 7 פריטים, ובדיקת פיקסלים במיקומים הצפויים', async () => {
    await seed();
    for (const uid of [null, 'c_priv', 'u_emp']) { // גולש, לקוח ועובד – כולם מקבלים
      const r = await compose({}, uid);
      assert.equal(r.status, 'OK', `${uid}: ${r.text}`);
    }
    const r = await compose({});
    assert.equal(r.status, 'OK', r.text);
    const res = r.result;
    assert.equal(res.caption, 'demo'); assert.equal(res.captionText, 'תמונת דמה');
    assert.equal(res.placed.products, 7); assert.equal(res.skipped, 0);
    assert.deepEqual(res.placed.staging, { drinks: 0, rolls: 0, salads: 0 });
    assert.equal(res.stagingNote, undefined);
    assert.match(res.path, /^table_bases\/_composed\/[0-9a-f]{40}\.webp$/);
    const { meta, img } = await outImage(res);
    // גודל: רוחב הבסיס (960), גובה הבסיס (720) ועוד פס הכיתוב
    assert.deepEqual([meta.width, meta.height, meta.format], [960, 720 + S.CAPTION_HEIGHT, 'webp']);
    assert.deepEqual([res.width, res.height], [960, 776]);
    assert.equal(img.w, 960); assert.equal(img.h, 776);
    // התכנון מחושב מהנתונים השמורים (הפינות כפי שנשמרו במסד)
    const base = await docOf(env, 'table_bases/round_side');
    const plan = S.layoutScene({ corners: base.corners, shape: 'round', angle: 'side', width: 960, height: 720, nProducts: 7, baseGuests: 30, staging: [] });
    const prods = plan.filter((s) => s.kind === 'product');
    assert.equal(prods.length, 7);
    // מרכז כל גזיר בצבע של המוצר שלו; הפינה השמאלית-עליונה של התיבה (שוליים שקופים) היא הבסיס
    const baseImg = await rawOf(await (await A.bucket.file(base.imagePath).download())[0]);
    for (const s of prods) {
      const c = pixel(img, s.anchorX, Math.round(s.anchorY - s.size / 2));
      assert.ok(dist(c, ITEM_COLORS[s.ref]) <= 45, `גזיר ${s.ref}: צבע במרכז ${c} במקום ${ITEM_COLORS[s.ref]}`);
      const corner = pixel(img, s.left + 2, s.top + 2);
      assert.ok(dist(corner, pixel(baseImg, s.left + 2, s.top + 2)) <= 12, `גזיר ${s.ref}: הפינה השקופה צריכה להראות את הבסיס, ויש ${corner}`);
    }
    // כל צבע מופיע פעם אחת בלבד בגודל הצפוי (לא נוסף גזיר כפול ולא חסר)
    for (const s of prods) {
      const n = countNear(img, ITEM_COLORS[s.ref], 45);
      const expected = (s.size * 0.75) ** 2;
      assert.ok(n >= expected * 0.6 && n <= expected * 1.4, `גזיר ${s.ref}: ${n} פיקסלים, צפוי כ-${Math.round(expected)}`);
    }
    // אזור שאין בו גזיר ולא כיתוב – כמו הבסיס
    assert.ok(dist(pixel(img, 8, 8), pixel(baseImg, 8, 8)) <= 12);
    // הכיתוב: הפס התחתון זהה (עד דחיסת WebP) לפס הייחוס של "תמונת דמה", ושונה מהפס של "הדמיה מצילומים אמיתיים"
    const band = await rawOf(await sharp(await (await A.bucket.file(res.path).download())[0]).extract({ left: 0, top: 720, width: 960, height: S.CAPTION_HEIGHT }).png().toBuffer());
    const refDemo = await rawOf(await referenceBand(960, 'תמונת דמה'));
    const refReal = await rawOf(await referenceBand(960, 'הדמיה מצילומים אמיתיים'));
    const dRight = meanAbsDiff(band, refDemo); const dWrong = meanAbsDiff(band, refReal);
    assert.ok(dRight < 2, `פס הכיתוב רחוק מהייחוס: ${dRight}`);
    assert.ok(dWrong > dRight * 3, `הבדיקה לא מבחינה בין הכיתובים: נכון ${dRight}, שגוי ${dWrong}`);
  });

  it('כיתוב "הדמיה מצילומים אמיתיים" רק כשהבסיס, ההשראה, המוצרים והפריטים אינם דמה (ב1). אחד מהם דמה ← "תמונת דמה"', async () => {
    await seed();
    const realize = async () => {
      await setDoc(env, 'table_bases/round_side', { isDemo: false });
      await setDoc(env, 'inspirations/' + INSP, { isDemo: false });
      for (const id of PRODUCT_IDS) {
        await setDoc(env, 'products/' + id, { isDemo: false });
        await setDoc(env, `products/${id}/product_variants/v1`, { isDemo: false });
      }
    };
    // דמה בכל מקום ← דמה
    assert.equal((await compose({})).result.caption, 'demo');
    await realize();
    const r = await compose({});
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.caption, 'real'); assert.equal(r.result.captionText, 'הדמיה מצילומים אמיתיים');
    const { img } = await outImage(r.result);
    const band = await rawOf(await sharp(await (await A.bucket.file(r.result.path).download())[0]).extract({ left: 0, top: 720, width: 960, height: S.CAPTION_HEIGHT }).png().toBuffer());
    const dReal = meanAbsDiff(band, await rawOf(await referenceBand(960, 'הדמיה מצילומים אמיתיים')));
    assert.ok(dReal < 2, `פס הכיתוב: ${dReal}`);
    assert.equal(img.h, 776);
    // מוצר אחד דמה ← "תמונת דמה" שוב, ובתמונה אחרת (מפתח אחר)
    await setDoc(env, 'products/demo-ts-03', { isDemo: true });
    const r2 = await compose({});
    assert.equal(r2.result.caption, 'demo'); assert.notEqual(r2.result.path, r.result.path);
    // הבסיס עצמו דמה ← "תמונת דמה"
    await setDoc(env, 'products/demo-ts-03', { isDemo: false });
    await setDoc(env, 'table_bases/round_side', { isDemo: true });
    assert.equal((await compose({})).result.caption, 'demo');
  });

  it('פריטי השלמה: לחמניות, סלטים ובקבוקים מונחים לפי המתגים, בצבע הנכון ובמספר הצפוי; כיבוי מתג מעלים אותם; ההערה "להמחשה בלבד" מוחזרת', async () => {
    await seed();
    const bottle = await saveStaging('drink_bottle', { matchColors: ['#123456'] });
    const roll = await saveStaging('roll', {});
    const salad = await saveStaging('salad', { source: 'licensed', licenseNote: 'Pexels, רישיון חופשי למסחר' });
    assert.ok([bottle, roll, salad].every((x) => x.status === 'OK'));
    await setDoc(env, 'inspirations/' + INSP, { staging: { drinks: true, rolls: true, salads: true } });
    // הבקבוק מתאים רק לצבע #123456, ואין מוצר בצבע הזה בהשראה ← לא מונח (שימוש ב-score = 0)
    const r = await compose({});
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.placed.staging, { drinks: 0, rolls: 4, salads: 4 });
    assert.equal(r.result.stagingNote, 'הפריטים האלה נוספו להמחשה בלבד ואינם למכירה בחנות');
    const base = await docOf(env, 'table_bases/round_side');
    const cfg = { corners: base.corners, shape: 'round', angle: 'side', width: 960, height: 720, nProducts: 7, baseGuests: 30 };
    const plan = S.layoutScene(Object.assign({ staging: [{ id: roll.result.stagingId, kind: 'roll', placement: 'in_vessel' }, { id: salad.result.stagingId, kind: 'salad', placement: 'in_vessel' }] }, cfg));
    const { img } = await outImage(r.result);
    const st = plan.filter((s) => s.kind === 'staging');
    assert.equal(st.length, 8);
    for (const s of st) {
      const kind = s.ref === roll.result.stagingId ? 'roll' : 'salad';
      const c = pixel(img, Math.round(s.left + s.size / 2), Math.round(s.top + s.size / 2));
      assert.ok(dist(c, STAGING_COLORS[kind]) <= 45, `${kind}: ${c}`);
    }
    assert.ok(countNear(img, STAGING_COLORS.roll, 45) >= 4 * (plan.find((s) => s.ref === roll.result.stagingId).size * 0.75) ** 2 * 0.5);
    assert.ok(countNear(img, STAGING_COLORS.drink_bottle, 45) <= 10, 'בקבוק לא מתאים לא מונח');
    // בקבוק בלי הגבלת צבע ← 3 בקבוקים (30 אורחים)
    await call('saveStagingItem', 'u_mgr', { stagingId: bottle.result.stagingId, item: { matchColors: [] } });
    const r2 = await compose({});
    assert.deepEqual(r2.result.placed.staging, { drinks: 3, rolls: 4, salads: 4 });
    assert.ok(countNear((await outImage(r2.result)).img, STAGING_COLORS.drink_bottle, 45) > 500);
    // מתג כבוי בבקשה ← הסוג הזה לא מופיע, והאחרים כן
    const r3 = await compose({ staging: { rolls: false } });
    assert.deepEqual(r3.result.placed.staging, { drinks: 3, rolls: 0, salads: 4 });
    const rollPx = countNear((await outImage(r3.result)).img, STAGING_COLORS.roll, 45);
    assert.ok(rollPx <= 10, `לחמניות הוסתרו, אבל נמצאו ${rollPx} פיקסלים בצבען (רעש של דחיסה)`); // בהצגה: מאות פיקסלים
    // הכול כבוי ← התמונה זהה לתמונה בלי השלמה בכלל, ואין הערה
    const r4 = await compose({ staging: { drinks: false, rolls: false, salads: false } });
    assert.deepEqual(r4.result.placed.staging, { drinks: 0, rolls: 0, salads: 0 }); assert.equal(r4.result.stagingNote, undefined);
    assert.equal(r4.result.placed.products, 7);
    // פריט לא פעיל לא מונח
    await call('saveStagingItem', 'u_mgr', { stagingId: roll.result.stagingId, item: { active: false } });
    assert.equal((await compose({})).result.placed.staging.rolls, 0);
    // מתג שלא קיים / ערך לא בוליאני נדחים
    assert.equal((await compose({ staging: { candles: true } })).status, 'INVALID_ARGUMENT');
    assert.equal((await compose({ staging: { rolls: 'yes' } })).status, 'INVALID_ARGUMENT');
  });

  it('פריטי השלמה לא מופיעים בשום תשובת מחיר: buildTableSet ו-getCheckoutQuote נותנים 487 ₪ עם השלמה ובלעדיה (תנאי קיום: ההשלמה קיימת)', async () => {
    await seed();
    const lines = async () => {
      const set = await call('buildTableSet', null, { guests: 30, inspirationId: INSP });
      assert.equal(set.status, 'OK', set.text);
      const items = set.result.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, packs: l.packs }));
      const q = await call('getCheckoutQuote', null, { items, fulfillment: 'delivery', zoneId: 'beit_shemesh' });
      assert.equal(q.status, 'OK', q.text);
      return { set: set.result, quote: q.result, items };
    };
    const before0 = await lines();
    assert.equal(before0.set.total, 487);
    for (const kind of ['drink_bottle', 'roll', 'salad']) assert.equal((await saveStaging(kind, {})).status, 'OK');
    await setDoc(env, 'inspirations/' + INSP, { staging: { drinks: true, rolls: true, salads: true } });
    assert.equal(await countDocs(env, 'staging_items'), 3);
    assert.equal((await compose({})).status, 'OK');
    const after0 = await lines();
    assert.equal(after0.set.total, 487);
    assert.equal(after0.quote.total, before0.quote.total);
    assert.equal(after0.quote.subtotal, before0.quote.subtotal);
    assert.deepEqual(after0.set.lines, before0.set.lines);
    assert.deepEqual(after0.quote.lines, before0.quote.lines);
    // אף שם או מזהה של פריט השלמה לא מופיע בתשובות
    const ids = (await adminDb(env, async (db) => (await db.collection('staging_items').get()).docs.map((d) => d.id)));
    for (const x of ids) assert.equal(JSON.stringify([after0.set, after0.quote]).includes(x), false);
    assert.equal(/דמו – (drink_bottle|roll|salad)/.test(JSON.stringify([after0.set, after0.quote])), false);
    // סכום ההזמנה זהה, ורשימת הליקוט של העובד (פריטי ההזמנה) כוללת רק את המוצרים של השורות
    const o = await call('createOrder', null, ORDER(after0.items));
    assert.equal(o.status, 'OK', o.text);
    const under = {};
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      under.order = (await db.doc('orders/' + o.result.orderId).get()).data();
      for (const sub of ['order_items', 'order_events', 'order_internal', 'attachments', 'order_pricing', 'order_costs']) {
        under[sub] = (await db.collection(`orders/${o.result.orderId}/${sub}`).get()).docs.map((d) => d.data());
      }
    });
    assert.equal(under.order_items.length, 7, 'ברשימת הליקוט 7 שורות, כמו בשורות המחיר');
    assert.deepEqual(under.order_items.map((x) => x.productId).sort(), PRODUCT_IDS);
    const pricing = under.order_pricing[0];
    assert.equal(pricing.total, after0.quote.total);
    const blob = JSON.stringify(under);
    for (const x of ids) assert.equal(blob.includes(x), false, 'מזהה פריט השלמה בהזמנה');
    assert.equal(/staging|drink_bottle|השלמה/.test(blob), false, 'פריט השלמה או המילה "השלמה" במסמכי ההזמנה');
  });

  it('השראה בטיוטה, שהוסתרה, שהסתיימה או שלא קיימת ← אותה תשובה "לא נמצאה". בסיס שלא קיים או לא פעיל ← "אין עדיין צילום". קלט לא תקין נדחה', async () => {
    await seed();
    assert.equal((await compose({})).status, 'OK');
    const cases = [
      ['טיוטה', { active: false }], ['הוסתרה', { hidden: true }], ['הסתיימה', { showUntil: new Date('2025-01-01T00:00:00Z') }], ['עוד לא התחילה', { showFrom: new Date('2099-01-01T00:00:00Z') }],
    ];
    const orig = await docOf(env, 'inspirations/' + INSP);
    for (const [name, patch] of cases) {
      await setDoc(env, 'inspirations/' + INSP, patch);
      for (const uid of [null, 'c_priv', 'u_emp']) { // גם עובד לא מקבל הרכבה להשראה שלא מוצגת
        const r = await compose({}, uid);
        assert.equal(r.status, 'NOT_FOUND', `${name}/${uid}: ${r.text}`);
        assert.equal(r.message, 'ההשראה לא נמצאה');
      }
      await setDoc(env, 'inspirations/' + INSP, { active: orig.active, hidden: orig.hidden, showUntil: orig.showUntil, showFrom: orig.showFrom });
    }
    assert.equal((await compose({})).status, 'OK', 'תנאי קיום: אחרי השחזור ההשראה מוצגת');
    assert.equal((await compose({ inspirationId: 'no-such' })).status, 'NOT_FOUND');
    const nb = await compose({ shape: 'rect' });
    assert.equal(nb.status, 'NOT_FOUND'); assert.match(nb.message, /שולחן ריק/);
    await setDoc(env, 'table_bases/round_side', { active: false });
    assert.equal((await compose({})).status, 'NOT_FOUND');
    await setDoc(env, 'table_bases/round_side', { active: true });
    for (const bad of [{ shape: 'circle' }, { angle: 'front' }, { inspirationId: '../x' }, { extra: 1 }, { inspirationId: undefined }]) assert.equal((await compose(bad)).status, 'INVALID_ARGUMENT', JSON.stringify(bad));
    assert.equal((await call('composeTableScene', null, { listShapes: true, x: 1 })).status, 'INVALID_ARGUMENT');
  });

  it('מטמון: אותו קלט פעמיים = הרכבה אחת (מונה העיבוד עולה פעם אחת, והקובץ לא נכתב שוב). שינוי בקלט או בתמונה ← הרכבה חדשה', async () => {
    await seed();
    assert.equal((await saveStaging('roll', {})).status, 'OK');
    assert.equal((await saveStaging('drink_bottle', {})).status, 'OK');
    const mk = (extra) => ({ data: Object.assign({ inspirationId: INSP, shape: 'round', angle: 'side' }, extra) });
    const r0 = S.stats.renders;
    const a = await S.composeTableScene(mk({}), A.bucket);
    assert.equal(a.cached, false); assert.equal(S.stats.renders, r0 + 1);
    const [m1] = await A.bucket.file(a.path).getMetadata();
    const b = await S.composeTableScene(mk({}), A.bucket);
    assert.equal(b.cached, true); assert.equal(b.path, a.path); assert.equal(S.stats.renders, r0 + 1, 'קריאה שנייה לא מרכיבה');
    const [m2] = await A.bucket.file(a.path).getMetadata();
    assert.equal(m2.generation, m1.generation, 'הקובץ לא נכתב מחדש');
    // שתי קריאות במקביל לאותו קלט חדש ← הרכבה אחת
    const [c1, c2] = await Promise.all([S.composeTableScene(mk({ staging: { rolls: true } }), A.bucket), S.composeTableScene(mk({ staging: { rolls: true } }), A.bucket)]);
    assert.equal(c1.path, c2.path); assert.equal(S.stats.renders, r0 + 2);
    // דרך הפונקציה עצמה (HTTP): הקריאה הראשונה לקלט חדש לא מהמטמון, והשנייה כן
    const h1 = await compose({ staging: { drinks: true } }); const h2 = await compose({ staging: { drinks: true } });
    assert.deepEqual([h1.result.cached, h2.result.cached, h1.result.path === h2.result.path], [false, true, true]);
    // שינוי בקלט (זווית אחרת במצב אחר, שינוי בפריט) ← מפתח אחר
    await call('saveTableBase', 'u_mgr', { shape: 'round', angle: 'side', base: { widthCm: 260 }, image: { data: b64(baseJpg) } }); // תמונה חדשה ← נתיב חדש
    const d = await S.composeTableScene(mk({}), A.bucket);
    assert.equal(d.cached, false); assert.notEqual(d.path, a.path); assert.equal(S.stats.renders, r0 + 3);
    await setDoc(env, `products/${PRODUCT_IDS[0]}/product_variants/v1`, { images: [{ path: `products/${PRODUCT_IDS[1]}/v1/front_1.webp`, angle: 'front', order: 1, isMain: true }] });
    const e = await S.composeTableScene(mk({}), A.bucket);
    assert.equal(e.cached, false); assert.notEqual(e.path, d.path);
    // התמונות המורכבות נשמרות רק בתיקיית המטמון
    const files = (await A.bucket.getFiles({ prefix: 'table_bases/_composed/' }))[0];
    assert.ok(files.length >= 5);
  });

  it('הרשאות Storage (הכללים הקיימים, לא שונו): כולם קוראים תמונה מורכבת, ואף אחד מלבד השרת לא כותב ל-staging_items/, ל-table_bases/ ולמטמון', async () => {
    await seed();
    const r = await compose({});
    assert.equal(r.status, 'OK', r.text);
    for (const uid of [null, 'c_priv', 'u_emp']) await assertSucceeds(ctx(env, uid).storage().ref(r.result.path).getMetadata());
    const png = new Uint8Array(await cutoutPng([1, 2, 3]));
    for (const uid of [null, 'c_priv', 'u_emp', 'u_mgr']) {
      for (const p of ['staging_items/x.png', 'table_bases/rect/x.png', 'table_bases/_composed/x.webp']) await assertFails(putRaw(ctx(env, uid).storage(), p, png, 'image/png'));
    }
    await assertFails(ctx(env, 'u_mgr').storage().ref(r.result.path).delete());
    // Firestore: פריט השלמה פעיל נקרא לגולש, לא פעיל – לא; table_bases לא נקרא ישירות (נגזר רק דרך הפונקציה)
    const ok = await saveStaging('roll', {});
    const off = await saveStaging('salad', { active: false });
    assert.ok(ok.status === 'OK' && off.status === 'OK');
    await assertSucceeds(ctx(env, null).firestore().doc('staging_items/' + ok.result.stagingId).get());
    await assertFails(ctx(env, null).firestore().doc('staging_items/' + off.result.stagingId).get());
    await assertFails(ctx(env, 'u_mgr').firestore().doc('staging_items/' + ok.result.stagingId).set({ active: true }));
    await assertFails(ctx(env, 'u_mgr').firestore().doc('table_bases/round_side').get());
  });

  it('הגבלה: תקרה לכל מבקר ותקרה כללית לכל האתר (בלי קשר ל-IP), בטרנזקציה. תנאי קיום: מתחת לתקרה הקריאה מצליחה', async () => {
    await awayFromHourEdge();
    await seed();
    await setDoc(env, 'settings/manager', { limits: { composeSceneSitePerHour: 3, composeScenePerHour: 1000 } });
    const res = [];
    for (let i = 0; i < 4; i++) res.push(await compose({ staging: { drinks: i % 2 === 0 } }));
    assert.deepEqual(res.map((x) => x.status), ['OK', 'OK', 'OK', 'RESOURCE_EXHAUSTED'], res.map((x) => x.text).join(' | '));
    assert.equal(res[3].details && res[3].details.reason, 'site-rate-limited');
    const cap = await docOf(env, 'notifications/sys_sitecap_compose_scene');
    assert.equal(cap.count, 3);
    // גם uid אחר מקבל את אותה תקרה, ו-listShapes נספר באותה תקרה
    assert.equal((await compose({}, 'c_priv')).status, 'RESOURCE_EXHAUSTED');
    assert.equal((await call('composeTableScene', null, { listShapes: true })).status, 'RESOURCE_EXHAUSTED');
    // מקביליות: 8 בקשות עם תקרה של 3 ← לא יותר מ-3 מצליחות
    await setDoc(env, 'notifications/sys_sitecap_compose_scene', { count: 0 });
    const par = await Promise.all(Array.from({ length: 8 }, (_, i) => compose({ staging: { rolls: i % 2 === 0 } })));
    const okN = par.filter((x) => x.status === 'OK').length;
    assert.ok(okN >= 1 && okN <= 3, `הצליחו ${okN}`);
    assert.ok(par.every((x) => x.status === 'OK' || x.status === 'RESOURCE_EXHAUSTED'), par.map((x) => x.status).join(','));
    // תקרה לכל מבקר
    await setDoc(env, 'settings/manager', { limits: { composeSceneSitePerHour: 1000, composeScenePerHour: 2 } });
    await adminDb(env, async (db) => { for (const d of (await db.collection('ai_usage').get()).docs) await d.ref.delete(); });
    const v = [];
    for (let i = 0; i < 3; i++) v.push(await compose({}, 'c_priv'));
    assert.deepEqual(v.map((x) => x.status), ['OK', 'OK', 'RESOURCE_EXHAUSTED']);
    assert.equal((await compose({}, 'u_emp')).status, 'OK', 'מבקר אחר לא מושפע');
  });
});
