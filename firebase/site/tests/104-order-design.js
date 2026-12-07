'use strict';
// שלב 4.3: עיצוב עם ההזמנה – תמונת העיצוב ושורת "סידור מקום" לעובד (functions/lib/orderDesign.js, אפיון 19 יג, 20.4, ב19).
// חלק 1 – יחידה בלי מסד: העותק המשותף של מנוע הסידור, הציור (בלי פריטי השלמה – בדיקת פיקסלים מול תמונת ייחוס), בדיקת הקלט.
// חלק 2 – מול האמולטור: createOrder עם designId (עיצוב רגיל, עיצוב מצילום בלי ועם הסימון), מי רואה מה (Firestore ו-Storage),
//          וש-createOrder בלי designId יוצא בדיוק כמו קודם.
// כל התמונות נוצרות כאן. אין הורדה מהאינטרנט, ואין פנייה לשירות חיצוני.

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const matrix = require('./permissions-matrix.json');
const OD = require('../functions/lib/orderDesign');

const FUNCS = path.join(H.ROOT, 'functions');
const SITE_SRC = path.join(H.ROOT, 'tests', 'fixtures', 'site-src');
const sharp = require(require.resolve('sharp', { paths: [FUNCS] }));
const FORBIDDEN = new Set(matrix.stage1.orderFieldContract.forbiddenFields);
const PRICE_WORDS = ['price', 'unitPrice', 'lineTotal', 'subtotal', 'total', 'shippingFee', 'discountPercent'];

// ---- פיקסלים ----
async function rawOf(png) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}
// כמה פיקסלים קרובים (עד tol בכל ערוץ) לצבע נתון
function countColor(raw, [r, g, b], tol = 6) {
  let n = 0;
  for (let i = 0; i < raw.data.length; i += 4) {
    if (Math.abs(raw.data[i] - r) <= tol && Math.abs(raw.data[i + 1] - g) <= tol && Math.abs(raw.data[i + 2] - b) <= tol) n++;
  }
  return n;
}
function diffPixels(a, b) {
  assert.equal(a.w, b.w); assert.equal(a.h, b.h);
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
}
// הצבעים של פריטי ההשלמה בעורך (site/src/views-editor.css): סלט ולחמנייה. (שתייה צבועה כמו כוס – נבדקת בהשוואה לתמונת הייחוס)
const SALAD = [0xcf, 0xe8, 0xc2]; const ROLL = [0xe6, 0xc0, 0x8a];
const MAGENTA = [255, 0, 255];

// פריטי השלמה, בדיוק כמו שהעורך מצייר אותם (views-editor.js: centerPoints + drawPlan) – לתמונת "ביקורת" שבה יש השלמה
function stagingSvg(lay) {
  const r1 = (v) => Math.round(v * 100) / 100;
  const pts = [];
  for (const t of lay.tables) {
    if (t.circle) {
      const ring = t.r * 0.5; const n = Math.max(6, Math.floor((2 * Math.PI * ring) / 36));
      for (let k = 0; k < n; k++) { const a = (2 * Math.PI * k) / n; pts.push({ x: t.cx + Math.cos(a) * ring, y: t.cy + Math.sin(a) * ring, px: Math.cos(a), py: Math.sin(a) }); }
      continue;
    }
    const horiz = t.w >= t.h; const len = (horiz ? t.w : t.h) - 20; const n = Math.max(1, Math.floor(len / 36));
    for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; pts.push(horiz ? { x: t.x + 10 + len * f, y: t.y + t.h / 2, px: 0, py: 1 } : { x: t.x + t.w / 2, y: t.y + 10 + len * f, px: 1, py: 0 }); }
  }
  const out = [];
  pts.forEach((p) => out.push(`<circle cx="${r1(p.x - p.px * 9)}" cy="${r1(p.y - p.py * 9)}" r="3.5" fill="#cfe8f6" stroke="#2f6f8f" stroke-width="0.5"/>`));
  pts.forEach((p, i) => { if (i % 2 === 0) out.push(`<circle cx="${r1(p.x)}" cy="${r1(p.y)}" r="7" fill="#cfe8c2" stroke="#2F6F55" stroke-width="0.6"/>`); });
  pts.forEach((p) => out.push(`<ellipse cx="${r1(p.x + p.px * 9)}" cy="${r1(p.y + p.py * 9)}" rx="4" ry="2.6" fill="#e6c08a" stroke="#8a5a1a" stroke-width="0.4"/>`));
  return out.join('');
}

const PS = { glassPosition: 'left', napkinPosition: 'on_plate', napkinFold: 'triangle' };
const GOOD = { shape: 'het3', dims: { lengthCm: 180, widthCm: 80 }, seats: 12, placeSetting: PS, items: [{ productId: 'pA', variantId: 'v1' }], staging: { drinks: true, rolls: false, salads: false } };
// מסמך table_designs כמו שהעורך (4.2א, toDesignDoc) שומר
const DESIGN_DOC = (ownerUid, extra) => Object.assign({
  ownerUid, tableShape: 'het3', dimensions: { lengthCm: 180, widthCm: 80 }, guests: 12, layout: { seats: 12 },
  placeSetting: PS, items: [{ productId: 'pA', variantId: 'v1' }, { productId: 'pB', variantId: null }],
  staging: { drinks: true, rolls: true, salads: true },
}, extra);

let E; let L;
before(async () => { ({ E, L } = await OD.shared().then((x) => ({ E: x.E, L: x.L }))); });

// =============================================================================================
// חלק 1: יחידה
// =============================================================================================
describe('4.3 – יחידה: מנוע משותף, ציור בלי השלמה, קלט', () => {
  it('העותק בשרת (functions/lib/shared) זהה בייט-בייט למקור באתר (site/src)', () => {
    for (const f of ['table-layout.js', 'editor-design.js']) {
      const a = fs.readFileSync(path.join(FUNCS, 'lib', 'shared', f)); const b = fs.readFileSync(path.join(SITE_SRC, f));
      assert.ok(a.equals(b), `${f}: העותק בשרת שונה מ-site/src/${f}. מעתיקים מחדש: cp site/src/${f} firebase/functions/lib/shared/`);
    }
  });

  it('תמונת העיצוב לא תלויה בפריטי ההשלמה: עם כל ההשלמה ובלעדיה – אותה תמונה, פיקסל בפיקסל, ובלי צבעי השלמה', async () => {
    const withAll = E.fromDesignDoc(DESIGN_DOC('x'));
    const none = E.fromDesignDoc(DESIGN_DOC('x', { staging: { drinks: false, rolls: false, salads: false } }));
    assert.deepEqual(withAll.staging, { drinks: true, rolls: true, salads: true }, 'תנאי קיום: בעיצוב יש השלמה');
    const a = await rawOf((await OD.renderDesignPng(withAll)).png);
    const ref = await rawOf((await OD.renderDesignPng(none)).png);
    assert.equal(diffPixels(a, ref), 0);
    assert.equal(countColor(a, SALAD), 0); assert.equal(countColor(a, ROLL), 0);
  });

  it('ביקורת: כשמציירים השלמה כמו בעורך, הבדיקה כן מזהה אותה (הבדיקה רגישה)', async () => {
    const d = E.fromDesignDoc(DESIGN_DOC('x'));
    const { svg } = await OD.designSvg(d);
    const lay = L.layoutTable({ shape: d.shape, seats: d.seats, ...d.dims });
    const withStaging = svg.replace('</svg>', stagingSvg(lay) + '</svg>');
    const ctl = await rawOf(await sharp(Buffer.from(withStaging), { density: 72 }).flatten({ background: '#ffffff' }).png().toBuffer());
    const ref = await rawOf((await OD.renderDesignPng(d)).png);
    assert.ok(countColor(ctl, SALAD) > 50, 'סלט מזוהה');
    assert.ok(countColor(ctl, ROLL) > 50, 'לחמנייה מזוהה');
    assert.ok(diffPixels(ctl, ref) > 500, 'תמונת הביקורת שונה מתמונת הייחוס');
  });

  it('התמונה לפי סידור המקום שנבחר: כוס משמאל ≠ כוס במרכז; 12 מקומות = 12 צלחות בתרשים; גודל עד 1600 פיקסלים', async () => {
    const left = E.fromDesignDoc(DESIGN_DOC('x'));
    const center = E.fromDesignDoc(DESIGN_DOC('x', { placeSetting: { ...PS, glassPosition: 'center' } }));
    const a = await OD.renderDesignPng(left); const b = await OD.renderDesignPng(center);
    assert.ok(diffPixels(await rawOf(a.png), await rawOf(b.png)) > 0);
    const { svg } = await OD.designSvg(left);
    assert.equal((svg.match(/fill="#ffffff" stroke="#6A625D"/g) || []).length, 12, '12 צלחות');
    assert.ok(Math.max(a.width, a.height) <= 1600);
    const big = E.fromDesignDoc(DESIGN_DOC('x', { tableShape: 'rect', dimensions: { lengthCm: 2000, widthCm: 100 }, guests: 60, layout: { seats: 60 } }));
    const g = await OD.renderDesignPng(big);
    assert.ok(Math.max(g.width, g.height) <= 1600, `שולחן 20 מטר: ${g.width}×${g.height}`);
    // אין טקסט בתמונה (גם לא מחיר): ב-SVG אין text
    assert.ok(!/<text|<tspan|₪/.test(svg));
  });

  it('סבב 3 – עיצוב תקין במבנה המחמיר עובר (תנאי קיום לבדיקת הדחייה)', () => {
    assert.equal(OD.parseInput({ design: GOOD }).design, GOOD);
    assert.equal(OD.parseInput({ design: { shape: 'rect', seats: 4, placeSetting: PS } }).design.shape, 'rect');
  });

  it('סבב 3 – עומס: 80 הזמנות במקביל עם העיצוב הגדול ביותר, בתהליך Node אחד (בלי אמולטור): הזיכרון מתחת ל-256MB, ציורים לכל היותר 2 בו-זמנית, וכל ההזמנות נשמרו', () => {
    const run = (mode) => JSON.parse(require('node:child_process').execFileSync(process.execPath, [path.join(__dirname, '104-load-child.js'), mode], { encoding: 'utf8', timeout: 120000 }).trim().split('\n').pop());
    const r = run('default');
    console.log('# 104 עומס (ההגבלה של השרת): ' + JSON.stringify(r));
    assert.equal(r.resolved, 80); assert.equal(r.rejected, 0); assert.ok(r.allHaveAttachment, 'לכל הזמנה מסמך מצורף');
    assert.equal(r.withImage + r.pending, 80, 'כל הזמנה: או תמונה, או "תמונה חסרה" עם אירוע ביומן');
    assert.ok(r.withImage >= 2 && r.pending >= 1, 'תנאי קיום: היו גם ציורים וגם תור מלא');
    assert.ok(r.maxActive <= 2, 'לכל היותר 2 ציורים בו-זמנית: ' + r.maxActive);
    assert.ok(r.peakRssMB < 256, `זיכרון שיא ${r.peakRssMB}MB`);
    // ביקורת: גם כשכל 80 מצוירים (תור בלי גבול, כמו בציור החוזר) – 2 בכל רגע, והזיכרון בתוך ה-512MiB של הפונקציה
    const all = run('all');
    console.log('# 104 עומס (כל 80 מצוירים): ' + JSON.stringify(all));
    assert.equal(all.withImage, 80); assert.ok(all.maxActive <= 2); assert.ok(all.peakRssMB < 512, `זיכרון שיא ${all.peakRssMB}MB`);
  });

  it('סבב 3 – התור: מקום פנוי מתקבל מיד; ממתין מקבל את המקום כשמשתחרר; תור מלא ← null מיד; המתנה ארוכה ← null אחרי זמן ההמתנה', async () => {
    const lim = { max: 1, queue: 1, waitMs: 150 };
    const { acquire } = OD._test;
    const a = await acquire(lim); assert.equal(typeof a, 'function');
    const bP = acquire(lim);                 // ממתין
    assert.equal(await acquire(lim), null);  // התור מלא
    a(); const b = await bP; assert.equal(typeof b, 'function');
    const t0 = Date.now(); assert.equal(await acquire(lim), null); assert.ok(Date.now() - t0 >= 140, 'פג זמן ההמתנה');
    b(); b(); // שחרור כפול לא משחרר פעמיים
    const c = await acquire(lim); assert.equal(typeof c, 'function'); c();
    assert.equal(OD._test.sem.active, 0);
  });

  it('שורת סידור המקום בנוסח של האפיון (19 יג)', () => {
    assert.equal(L.describePlaceSetting(PS), 'סידור מקום: כוס – שמאל; מפיון – משולש, על הצלחת');
  });

  it('קלט: designId, attachDesignPhoto ו-source נבדקים; בלי השדות – אין שינוי', () => {
    assert.deepEqual(OD.parseInput({}), { designId: null, design: null, attachPhoto: false, origin: null });
    assert.deepEqual(OD.parseInput({ designId: 'td_1', attachDesignPhoto: true, source: 'list' }), { designId: 'td_1', design: null, attachPhoto: true, origin: 'list' });
    for (const bad of [{ designId: 5 }, { designId: '../x' }, { designId: 'a'.repeat(101) }, { attachDesignPhoto: 'yes', designId: 'a' }, { attachDesignPhoto: true },
      { source: 'site' }, { source: 'staff' }, { source: 'toString' }, { source: 1 },
      { design: [] }, { design: 'x' }, { designId: 'a', design: {} }, { design: { pad: 'x'.repeat(20001) } },
      // סבב 3: שדה לא מוכר, בכל רמה, ומבנה לא נכון – נדחים (לא נזרקים בשקט)
      { design: { ...GOOD, junk: 'x' } }, { design: { ...GOOD, dims: [180, 80] } }, { design: { ...GOOD, dims: { lengthCm: 180, x: 1 } } },
      { design: { ...GOOD, placeSetting: { ...PS, extra: 1 } } }, { design: { ...GOOD, items: [{ productId: 'pA', price: 1 }] } }, { design: { ...GOOD, items: {} } },
      { design: { ...GOOD, staging: { drinks: 'yes' } } }, { design: { ...GOOD, staging: { beer: true } } }, { design: { ...GOOD, photoPath: 'customer_tables/x/y' } }]) {
      assert.throws(() => OD.parseInput(bad), (e) => e.code === 'invalid-argument' && /[֐-׿]/.test(e.message), JSON.stringify(bad));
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
  const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
  if (!A.getApps().length) A.initializeApp({ projectId: H.PROJECT_ID, storageBucket: BUCKET });
  return { bucket: require(require.resolve('firebase-admin/storage', { paths: [FUNCS] })).getStorage().bucket(BUCKET) };
}
const adminDb = async (env, fn) => { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; };
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const subDocs = (env, p) => adminDb(env, async (db) => (await db.collection(p).get()).docs.map((d) => ({ id: d.id, data: d.data() })));
const ctx = (env, uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext());
async function filesUnder(bucket, prefix) {
  const [files] = await bucket.getFiles({ prefix });
  return files.map((f) => f.name).sort();
}
async function allFiles(bucket) {
  const [files] = await bucket.getFiles();
  const out = {};
  for (const f of files) { const [m] = await f.getMetadata(); out[f.name] = m.md5Hash || m.size; }
  return out;
}
function keysDeep(v, out = []) {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysDeep(x, out); }
  return out;
}
const ITEM = (productId, packs) => ({ productId, variantId: 'v1', packs });
const ORDER = (extra) => Object.assign({
  items: [ITEM('pA', 2), ITEM('pB', 1)], fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' },
  contact: { name: 'דמו – קונה', phone: '050-0000000', email: `d43-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.invalid` }, installments: 1, termsAccepted: true,
}, extra);
const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }];

describe('4.3 – אמולטור: עיצוב עם ההזמנה', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env; let A; let magentaWebp;
  before(async () => {
    env = await H.getEnv(); A = admin();
    magentaWebp = await sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 255, g: 0, b: 255 } } }).webp().toBuffer();
  });
  after(async () => {
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });
  beforeEach(async () => {
    await H.seed(env);
    await A.bucket.deleteFiles({ force: true, prefix: 'orders/' });
    await A.bucket.deleteFiles({ force: true, prefix: 'customer_tables/' });
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const b = db.batch();
      const cust = (uid, type) => b.set(db.doc('customers/' + uid), { type, name: 'דמו – ' + uid, email: uid + '@example.invalid', createdVia: 'checkout', active: true });
      cust('c_priv', 'customer_private'); cust('c_other', 'customer_private');
      const prod = (id, price) => b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, deliveryAllowed: true });
      const v1 = (id) => b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
      prod('pA', 100); v1('pA'); prod('pB', 50); v1('pB');
      b.set(db.doc('product_costs/pA'), { cost: 40 }); b.set(db.doc('product_costs/pB'), { cost: 20 });
      b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6, interestFree: true }, lead: { minLeadTimeHours: 48 } });
      b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 } });
      b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50 } });
      // עיצוב רגיל של c_priv, עם כל פריטי ההשלמה מסומנים
      b.set(db.doc('table_designs/td_plain'), DESIGN_DOC('c_priv'));
      // עיצוב מצילום של c_priv (השדות שהשרת של 4.4 כותב), והצילום עצמו ב-customer_tables/ – כולו מג'נטה, כדי לזהות אם דלף
      b.set(db.doc('table_designs/td_photo'), DESIGN_DOC('c_priv', {
        photoPath: 'customer_tables/td_photo/photo_' + 'a'.repeat(24) + '.webp',
        corners: [{ points: [{ x: 0.1, y: 0.2 }, { x: 0.9, y: 0.2 }, { x: 0.9, y: 0.8 }, { x: 0.1, y: 0.8 }] }],
        photoExpiresAt: new Date(Date.now() + 86400000),
      }));
      b.set(db.doc('table_designs/td_other'), DESIGN_DOC('c_other'));
      b.set(db.doc('table_designs/td_bad'), { ownerUid: 'c_priv', tableShape: 'hexagon', guests: 4 });
      // טיוטה של "השולחן שלי בצילום" (4.5): רק צילום ופינות, בלי תכנון שולחן
      b.set(db.doc('table_designs/td_draft'), { ownerUid: 'c_priv', photoPath: 'customer_tables/td_photo/photo_' + 'a'.repeat(24) + '.webp', photoExpiresAt: new Date(Date.now() + 86400000) });
      await b.commit();
    });
    await A.bucket.file('customer_tables/td_photo/photo_' + 'a'.repeat(24) + '.webp').save(magentaWebp, { resumable: false, contentType: 'image/webp' });
  });

  const referenceOf = async (id) => rawOf((await OD.renderDesignPng(E.fromDesignDoc(await docOf(env, 'table_designs/' + id)))).png);

  it('הזמנה מעיצוב: לעובד יש התמונה והשורה. אין בתמונה פריט השלמה (פיקסלים מול תמונת ייחוס). orders.designId ו-source', async () => {
    const r = await call('createOrder', 'c_priv', ORDER({ designId: 'td_plain', source: 'inspiration' }));
    assert.equal(r.status, 'OK', r.text);
    const id = r.result.orderId;
    const o = await docOf(env, 'orders/' + id);
    assert.equal(o.designId, 'td_plain'); assert.equal(o.source, 'inspiration'); assert.equal(o.status, 'pending_payment');
    const att = await docOf(env, `orders/${id}/attachments/design`);
    assert.equal(att.kind, 'design'); assert.equal(att.imagePath, `orders/${id}/design/design.png`);
    assert.equal(att.placeSettingText, 'סידור מקום: כוס – שמאל; מפיון – משולש, על הצלחת');
    assert.equal(att.fromCustomerPhoto, false); assert.equal(att.imageWithheld, false);
    // אין עלות, רווח או מחיר במה שהעובד קורא
    for (const k of keysDeep([o, att])) { assert.ok(!FORBIDDEN.has(k), 'שדה עלות: ' + k); }
    for (const k of keysDeep(att)) assert.ok(!PRICE_WORDS.includes(k), 'שדה מחיר בקובץ המצורף: ' + k);
    // Storage: קובץ אחד בדיוק, PNG, ופיקסל בפיקסל כמו תמונת הייחוס (אותו עיצוב בלי השלמה)
    assert.deepEqual(await filesUnder(A.bucket, `orders/${id}/`), [`orders/${id}/design/design.png`]);
    const [buf] = await A.bucket.file(att.imagePath).download();
    assert.equal((await sharp(buf).metadata()).format, 'png');
    const img = await rawOf(buf);
    const ref = await rawOf((await OD.renderDesignPng(E.fromDesignDoc(DESIGN_DOC('c_priv', { staging: { drinks: false, rolls: false, salads: false } })))).png);
    assert.equal(diffPixels(img, ref), 0, 'שונה מתמונת הייחוס');
    assert.equal(countColor(img, SALAD), 0); assert.equal(countColor(img, ROLL), 0);
    // העובד (u_emp, פעיל) רואה את השורה ואת התמונה – ההזמנה פתוחה
    const emp = ctx(env, 'u_emp');
    const seen = await assertSucceeds(emp.firestore().doc(`orders/${id}/attachments/design`).get());
    assert.equal(seen.get('placeSettingText'), att.placeSettingText);
    const bytes = await assertSucceeds(emp.storage().ref(att.imagePath).getMetadata());
    assert.equal(bytes.contentType, 'image/png');
    // לקוח (גם הבעלים), לקוח אחר, עובד מושבת וגולש – לא
    for (const who of ['c_priv', 'c_other', 'u_off', null]) {
      await assertFails(ctx(env, who).firestore().doc(`orders/${id}/attachments/design`).get());
      await assertFails(ctx(env, who).storage().ref(att.imagePath).getMetadata());
    }
  });

  it('אחרי שההזמנה נסגרה: העובד כבר לא רואה (Firestore ו-Storage). המנהל כן (תנאי קיום)', async () => {
    const r = await call('createOrder', 'c_priv', ORDER({ designId: 'td_plain' }));
    assert.equal(r.status, 'OK', r.text);
    const id = r.result.orderId; const p = `orders/${id}/design/design.png`;
    await assertSucceeds(ctx(env, 'u_emp').storage().ref(p).getMetadata());
    for (const st of ['completed', 'cancelled']) {
      await adminDb(env, (db) => db.doc('orders/' + id).update({ status: st }));
      await assertFails(ctx(env, 'u_emp').firestore().doc(`orders/${id}/attachments/design`).get());
      await assertFails(ctx(env, 'u_emp').storage().ref(p).getMetadata());
      await assertSucceeds(ctx(env, 'u_mgr').firestore().doc(`orders/${id}/attachments/design`).get());
      await assertSucceeds(ctx(env, 'u_mgr').storage().ref(p).getMetadata());
    }
    // ושוב פתוחה (למשל received) – העובד רואה: הסטטוס נקרא בכל בקשה
    await adminDb(env, (db) => db.doc('orders/' + id).update({ status: 'packing' }));
    await assertSucceeds(ctx(env, 'u_emp').storage().ref(p).getMetadata());
  });

  it('עיצוב מצילום בלי הסימון: אין שום קובץ מצורף (Storage), רק השורה. הצילום של הלקוח לא הועתק', async () => {
    const before = await allFiles(A.bucket);
    assert.ok(Object.keys(before).some((f) => f.startsWith('customer_tables/td_photo/')), 'תנאי קיום: הצילום של הלקוח קיים');
    for (const extra of [{}, { attachDesignPhoto: false }]) {
      const r = await call('createOrder', 'c_priv', ORDER({ designId: 'td_photo', ...extra }));
      assert.equal(r.status, 'OK', r.text);
      const id = r.result.orderId;
      assert.deepEqual(await filesUnder(A.bucket, `orders/${id}/`), [], 'אין קובץ בהזמנה');
      const att = await docOf(env, `orders/${id}/attachments/design`);
      assert.equal(att.imagePath, null); assert.equal(att.fromCustomerPhoto, true); assert.equal(att.imageWithheld, true);
      assert.equal(att.placeSettingText, 'סידור מקום: כוס – שמאל; מפיון – משולש, על הצלחת');
      assert.ok(!keysDeep(att).includes('photoPath') && !JSON.stringify(att).includes('customer_tables'), 'אין הפניה לצילום');
      assert.equal((await docOf(env, 'orders/' + id)).designId, 'td_photo');
    }
    assert.deepEqual(await allFiles(A.bucket), before, 'ב-Storage לא נוצר ולא השתנה אף קובץ');
  });

  it('עיצוב מצילום עם הסימון: רק תמונת העיצוב, ולא המקור. בדיקה ברמת Storage', async () => {
    const before = await allFiles(A.bucket);
    const r = await call('createOrder', 'c_priv', ORDER({ designId: 'td_photo', attachDesignPhoto: true }));
    assert.equal(r.status, 'OK', r.text);
    const id = r.result.orderId;
    const after = await allFiles(A.bucket);
    const added = Object.keys(after).filter((f) => !(f in before));
    assert.deepEqual(added, [`orders/${id}/design/design.png`], 'נוסף רק קובץ אחד – תמונת העיצוב');
    for (const [f, h] of Object.entries(before)) assert.equal(after[f], h, 'קובץ קיים השתנה: ' + f);
    const [buf] = await A.bucket.file(`orders/${id}/design/design.png`).download();
    const photoMd5 = before['customer_tables/td_photo/photo_' + 'a'.repeat(24) + '.webp'];
    assert.notEqual(crypto.createHash('md5').update(buf).digest('base64'), photoMd5, 'זה לא הקובץ של הלקוח');
    const img = await rawOf(buf);
    assert.equal(countColor(img, MAGENTA, 40), 0, 'אין בתמונה אף פיקסל מהצילום של הלקוח');
    assert.equal(diffPixels(img, await referenceOf('td_photo')), 0, 'בדיוק תמונת העיצוב (התרשים)');
    assert.equal(countColor(img, SALAD), 0); assert.equal(countColor(img, ROLL), 0);
    const att = await docOf(env, `orders/${id}/attachments/design`);
    assert.equal(att.imagePath, `orders/${id}/design/design.png`); assert.equal(att.fromCustomerPhoto, true); assert.equal(att.imageWithheld, false);
    // הצילום של הלקוח עדיין סגור לעובד ולמנהל (כלל 4.4 לא השתנה)
    for (const who of ['u_emp', 'u_mgr']) await assertFails(ctx(env, who).storage().ref('customer_tables/td_photo/photo_' + 'a'.repeat(24) + '.webp').getMetadata());
    await assertSucceeds(ctx(env, 'u_emp').storage().ref(att.imagePath).getMetadata());
  });

  it('עיצוב של לקוח אחר, עיצוב שלא קיים וגולש עם designId: אותה תשובה, ולא נוצרת הזמנה. הבעלים כן מצליח (תנאי קיום)', async () => {
    const count = () => adminDb(env, async (db) => (await db.collection('orders').get()).size);
    const n0 = await count();
    const answers = [];
    for (const [uid, designId] of [['c_priv', 'td_other'], ['c_priv', 'td_nope'], [null, 'td_plain'], ['c_other', 'td_plain']]) {
      const r = await call('createOrder', uid, ORDER({ designId }));
      assert.equal(r.status, 'NOT_FOUND', `${uid}/${designId}: ${r.text}`);
      assert.equal(r.details && r.details.reason, 'design-not-found');
      answers.push(r.message);
    }
    assert.equal(new Set(answers).size, 1, 'אותה הודעה בכל המקרים');
    assert.equal(await count(), n0, 'לא נוצרה הזמנה');
    assert.deepEqual(await filesUnder(A.bucket, 'orders/'), []);
    const bad = await call('createOrder', 'c_priv', ORDER({ designId: 'td_bad' }));
    assert.equal(bad.status, 'INVALID_ARGUMENT'); assert.equal(bad.details.reason, 'bad-design');
    for (const [extra, reason] of [[{ source: 'staff' }, 'bad-source'], [{ designId: 'td_plain', attachDesignPhoto: 'כן' }, 'bad-input'], [{ attachDesignPhoto: true }, 'bad-input'], [{ designId: '../x' }, 'bad-design-id']]) {
      const x = await call('createOrder', 'c_priv', ORDER(extra));
      assert.equal(x.status, 'INVALID_ARGUMENT', JSON.stringify(extra)); assert.equal(x.details.reason, reason);
    }
    assert.equal(await count(), n0);
    const ok = await call('createOrder', 'c_priv', ORDER({ designId: 'td_plain' }));
    assert.equal(ok.status, 'OK', ok.text);
  });

  it('סבב 2 – עיצוב שנשלח בבקשה (גולש): השרת מצייר בעצמו, בלי השלמה; אין designId בהזמנה. עיצוב פגום נדחה', async () => {
    const design = { shape: 'het3', dims: { lengthCm: 180, widthCm: 80 }, seats: 12, placeSetting: PS, items: [{ productId: 'pA', variantId: 'v1' }], staging: { drinks: true, rolls: true, salads: true } };
    const r = await call('createOrder', null, ORDER({ design, source: 'inspiration' }));
    assert.equal(r.status, 'OK', r.text);
    const id = r.result.orderId;
    const o = await docOf(env, 'orders/' + id);
    assert.ok(!('designId' in o)); assert.equal(o.source, 'inspiration');
    const att = await docOf(env, `orders/${id}/attachments/design`);
    assert.equal(att.designId, null); assert.equal(att.placeSettingText, 'סידור מקום: כוס – שמאל; מפיון – משולש, על הצלחת');
    const [buf] = await A.bucket.file(`orders/${id}/design/design.png`).download();
    const img = await rawOf(buf);
    assert.equal(diffPixels(img, await rawOf((await OD.renderDesignPng(E.fromDesignDoc(DESIGN_DOC('x', { staging: { drinks: false, rolls: false, salads: false } })))).png)), 0);
    assert.equal(countColor(img, SALAD), 0); assert.equal(countColor(img, ROLL), 0);
    await assertSucceeds(ctx(env, 'u_emp').storage().ref(`orders/${id}/design/design.png`).getMetadata());
    const bad = await call('createOrder', null, ORDER({ design: { ...design, shape: 'hexagon' } }));
    assert.equal(bad.status, 'INVALID_ARGUMENT'); assert.equal(bad.details.reason, 'bad-design');
    const both = await call('createOrder', 'c_priv', ORDER({ design, designId: 'td_plain' }));
    assert.equal(both.status, 'INVALID_ARGUMENT'); assert.equal(both.details.reason, 'bad-input');
  });

  it('סבב 2 – טיוטה של צילום בלי תכנון שולחן: ההזמנה עוברת, designId נשמר, ואין שום קובץ ושום מסמך מצורף (גם עם הסימון)', async () => {
    const before = await allFiles(A.bucket);
    for (const extra of [{}, { attachDesignPhoto: true }]) {
      const r = await call('createOrder', 'c_priv', ORDER({ designId: 'td_draft', ...extra }));
      assert.equal(r.status, 'OK', r.text);
      const id = r.result.orderId;
      assert.equal((await docOf(env, 'orders/' + id)).designId, 'td_draft');
      assert.deepEqual(await subDocs(env, `orders/${id}/attachments`), []);
      assert.deepEqual(await filesUnder(A.bucket, `orders/${id}/`), []);
    }
    assert.deepEqual(await allFiles(A.bucket), before);
  });

  it('סבב 3 – retryDesignImages: הזמנה שנשמרה עם "תמונה חסרה" מקבלת את התמונה, הסימון נמחק, וריצה שנייה לא עושה כלום', async () => {
    const r = await call('createOrder', null, ORDER({ design: GOOD }));
    assert.equal(r.status, 'OK', r.text);
    const id = r.result.orderId;
    // מדמים תור מלא: מוחקים את התמונה ומסמנים "חסרה", כמו ש-writeForOrder עושה כשאין מקום
    await A.bucket.file(`orders/${id}/design/design.png`).delete();
    await adminDb(env, async (db) => {
      await db.doc('orders/' + id).update({ designImagePending: true });
      await db.doc(`orders/${id}/attachments/design`).update({ imagePath: null, imagePending: true, designSnapshot: { shape: 'het3', dims: { lengthCm: 180, widthCm: 80 }, seats: 12, placeSetting: PS } });
    });
    assert.deepEqual(await filesUnder(A.bucket, `orders/${id}/`), [], 'תנאי קיום: אין תמונה');
    const fdb = require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore();
    const out = await OD.retryDesignImages(fdb, { limit: 20 });
    assert.equal(out.rendered, 1, JSON.stringify(out));
    const att = await docOf(env, `orders/${id}/attachments/design`);
    assert.equal(att.imagePath, `orders/${id}/design/design.png`); assert.ok(!('imagePending' in att) && !('designSnapshot' in att));
    assert.ok(!('designImagePending' in (await docOf(env, 'orders/' + id))));
    const [buf] = await A.bucket.file(att.imagePath).download();
    assert.equal(diffPixels(await rawOf(buf), await rawOf((await OD.renderDesignPng(E.fromDesignDoc(DESIGN_DOC('x', { staging: { drinks: false, rolls: false, salads: false } })))).png)), 0);
    assert.equal((await OD.retryDesignImages(fdb, { limit: 20 })).scanned, 0);
  });

  it('סבב 3 – visitorLimit לעיצוב שנשלח בבקשה: מעבר למגבלה ההזמנה נשמרת בלי עיצוב ועם אירוע ביומן; הזמנה בלי עיצוב לא מושפעת', async () => {
    await adminDb(env, (db) => db.doc('settings/manager').set({ limits: { paymentAttemptsPerHour: 50, orderDesignPerHour: 2 } }, { merge: true }));
    const ids = [];
    for (let i = 0; i < 3; i++) { const r = await call('createOrder', null, ORDER({ design: GOOD })); assert.equal(r.status, 'OK', r.text); ids.push(r.result.orderId); }
    assert.ok(await docOf(env, `orders/${ids[0]}/attachments/design`), 'תנאי קיום: הראשונה עם עיצוב');
    assert.ok(await docOf(env, `orders/${ids[1]}/attachments/design`));
    // === שלב 5.6א – התחלה === השלישית: בלי תמונה ובלי קובץ, אבל שורת סידור המקום נשמרת, והלקוח מקבל הודעה (designNotice)
    const att3 = await docOf(env, `orders/${ids[2]}/attachments/design`);
    assert.ok(att3, 'השלישית: יש מסמך מצורף עם השורה');
    assert.deepEqual([att3.imagePath, att3.imageSkipped, att3.placeSettingText, 'imagePending' in att3], [null, 'rate-limited', (await docOf(env, `orders/${ids[0]}/attachments/design`)).placeSettingText, false]);
    assert.ok(typeof att3.placeSettingText === 'string' && att3.placeSettingText.length > 5, att3.placeSettingText);
    assert.ok(!('designImagePending' in (await docOf(env, 'orders/' + ids[2]))));
    assert.deepEqual(await filesUnder(A.bucket, `orders/${ids[2]}/`), []);
    // ההודעה ללקוח – רק בהזמנה שעברה את המגבלה
    // (הקריאות הקודמות נשמרו ב-ids בלבד, ולכן בודקים את ההודעה בהזמנה רביעית מעבר למגבלה, ומול הראשונות – בלי)
    const fourth = await call('createOrder', null, ORDER({ design: GOOD }));
    assert.equal(fourth.status, 'OK', fourth.text);
    assert.equal(fourth.result.designNotice, OD.RATE_LIMITED_NOTICE);
    assert.match(fourth.result.designNotice, /תמונת העיצוב לא צורפה/);
    // === שלב 5.6א – סוף ===
    const ev = (await subDocs(env, `orders/${ids[2]}/order_events`)).map((x) => x.data);
    assert.ok(ev.some((e) => e.type === 'design_skipped' && e.visibility === 'manager' && e.data.reason === 'rate-limited'), JSON.stringify(ev));
    const plain = await call('createOrder', null, ORDER());
    assert.equal(plain.status, 'OK', plain.text);
    assert.ok(!('designNotice' in plain.result), 'שלב 5.6א: הזמנה בלי עיצוב – בלי הודעה');
    // התקרה לכל האתר: עם מגבלה של 1 לאתר, גם מבקר אחר (לקוח מחובר) לא מקבל עיצוב
    await adminDb(env, (db) => db.doc('settings/manager').set({ limits: { orderDesignPerHour: 100, orderDesignSitePerHour: 1 } }, { merge: true }));
    const other = await call('createOrder', 'c_priv', ORDER({ design: GOOD }));
    assert.equal(other.status, 'OK', other.text);
    // === שלב 5.6א – התחלה === גם כאן: בלי תמונה, עם השורה ועם ההודעה
    const attO = await docOf(env, `orders/${other.result.orderId}/attachments/design`);
    assert.deepEqual([attO && attO.imagePath, attO && attO.imageSkipped, other.result.designNotice], [null, 'rate-limited', OD.RATE_LIMITED_NOTICE]);
    assert.deepEqual(await filesUnder(A.bucket, `orders/${other.result.orderId}/`), []);
    // === שלב 5.6א – סוף ===
  });
  // === שלב 5.6א – התחלה === הזמנה עם עיצוב בתוך המגבלה – בלי designNotice (תנאי קיום להודעה)
  it('5.6א: הזמנה עם עיצוב בתוך המגבלה – יש תמונה, ואין designNotice בתשובה', async () => {
    const r = await call('createOrder', null, ORDER({ design: GOOD }));
    assert.equal(r.status, 'OK', r.text);
    assert.ok(!('designNotice' in r.result));
    const att = await docOf(env, `orders/${r.result.orderId}/attachments/design`);
    assert.ok(att.imagePath && !('imageSkipped' in att));
  });
  // retryDesignImages: מונה ניסיונות ותקרה, ודילוג על הזמנה שבוטלה
  const pendingOrder56 = async () => {
    const r = await call('createOrder', null, ORDER({ design: GOOD }));
    assert.equal(r.status, 'OK', r.text);
    const id = r.result.orderId;
    await A.bucket.file(`orders/${id}/design/design.png`).delete();
    await adminDb(env, async (db) => {
      await db.doc('orders/' + id).update({ designImagePending: true });
      await db.doc(`orders/${id}/attachments/design`).update({ imagePath: null, imagePending: true, designSnapshot: { shape: 'het3', dims: { lengthCm: 180, widthCm: 80 }, seats: 12, placeSetting: PS } });
    });
    return id;
  };
  const fdb56 = () => require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore();
  it('5.6א: retryDesignImages – ציור שנכשל נספר; אחרי RETRY_MAX ניסיונות מפסיקים: הסימון יורד, imageFailed והודעה בעברית, אירוע למנהל. השורה נשארת', async () => {
    const id = await pendingOrder56();
    const line = (await docOf(env, `orders/${id}/attachments/design`)).placeSettingText;
    OD.setBucket(() => ({ file: () => ({ save: async () => { throw new Error('בדיקה: שמירה נכשלה'); } }) }));
    try {
      for (let i = 1; i < OD.RETRY_MAX; i++) {
        const out = await OD.retryDesignImages(fdb56(), { limit: 20 });
        assert.deepEqual([out.failed, out.gaveUp], [1, 0], JSON.stringify(out));
        const a = await docOf(env, `orders/${id}/attachments/design`);
        assert.deepEqual([a.imageAttempts, a.imagePending], [i, true]);
        assert.equal((await docOf(env, 'orders/' + id)).designImagePending, true);
      }
      const last = await OD.retryDesignImages(fdb56(), { limit: 20 });
      assert.deepEqual([last.failed, last.gaveUp], [1, 1], JSON.stringify(last));
    } finally { OD.setBucket(() => A.bucket); }
    const a = await docOf(env, `orders/${id}/attachments/design`);
    assert.deepEqual([a.imageAttempts, a.imageFailed, a.imagePath, 'imagePending' in a, 'designSnapshot' in a, a.placeSettingText], [OD.RETRY_MAX, true, null, false, false, line]);
    assert.match(a.imageError, /לא הצלחנו לצייר את תמונת העיצוב/);
    assert.ok(!('designImagePending' in (await docOf(env, 'orders/' + id))));
    const ev = (await subDocs(env, `orders/${id}/order_events`)).map((x) => x.data).filter((e) => e.type === 'design_image_failed');
    assert.equal(ev.length, 1, JSON.stringify(ev));
    assert.deepEqual([ev[0].visibility, ev[0].actorRole, ev[0].data.attempts, ev[0].data.reason], ['manager', 'system', OD.RETRY_MAX, 'render-failed']);
    // ריצה נוספת – לא סורקת אותה שוב
    assert.equal((await OD.retryDesignImages(fdb56(), { limit: 20 })).scanned, 0);
  });
  it('5.6א: retryDesignImages – הזמנה שבוטלה לא מצוירת והסימון יורד; הזמנה פתוחה באותה ריצה כן מצוירת (תנאי קיום)', async () => {
    const cancelled = await pendingOrder56();
    const open = await pendingOrder56();
    await adminDb(env, (db) => db.doc('orders/' + cancelled).update({ status: 'cancelled' }));
    const out = await OD.retryDesignImages(fdb56(), { limit: 20 });
    assert.deepEqual([out.scanned, out.rendered, out.skippedCancelled], [2, 1, 1], JSON.stringify(out));
    assert.deepEqual(await filesUnder(A.bucket, `orders/${cancelled}/`), []);
    assert.ok(!('designImagePending' in (await docOf(env, 'orders/' + cancelled))));
    assert.equal((await docOf(env, `orders/${cancelled}/attachments/design`)).imagePending, true, 'המסמך המצורף נשאר כמו שהוא');
    assert.equal((await docOf(env, `orders/${open}/attachments/design`)).imagePath, `orders/${open}/design/design.png`);
  });
  // === שלב 5.6א – סוף ===

  it('createOrder בלי designId: בלי designId בהזמנה, source = site, בלי attachments ובלי קבצים, ובאותם סכומים כמו עם עיצוב', async () => {
    const plain = await call('createOrder', 'c_priv', ORDER());
    const withD = await call('createOrder', 'c_priv', ORDER({ designId: 'td_plain', source: 'list' }));
    const guest = await call('createOrder', null, ORDER());
    for (const r of [plain, withD, guest]) assert.equal(r.status, 'OK', r.text);
    for (const r of [plain, guest]) {
      const id = r.result.orderId;
      const o = await docOf(env, 'orders/' + id);
      assert.equal(o.source, 'site'); assert.ok(!('designId' in o));
      assert.deepEqual(await subDocs(env, `orders/${id}/attachments`), []);
      assert.deepEqual(await filesUnder(A.bucket, `orders/${id}/`), []);
    }
    // אותם שדות בהזמנה (חוץ מ-designId), ואותם סכומים בדיוק
    const o1 = await docOf(env, 'orders/' + plain.result.orderId); const o2 = await docOf(env, 'orders/' + withD.result.orderId);
    assert.deepEqual(Object.keys(o2).filter((k) => k !== 'designId').sort(), Object.keys(o1).sort());
    assert.equal(o2.source, 'list');
    assert.equal(plain.result.total, withD.result.total);
    const strip = (x) => { const c = { ...x }; delete c.createdAt; return c; };
    assert.deepEqual(strip(await docOf(env, `orders/${withD.result.orderId}/order_pricing/main`)), strip(await docOf(env, `orders/${plain.result.orderId}/order_pricing/main`)));
    assert.deepEqual(strip(await docOf(env, `orders/${withD.result.orderId}/order_costs/main`)), strip(await docOf(env, `orders/${plain.result.orderId}/order_costs/main`)));
    assert.equal(plain.result.total, 300, '2×100 + 50 + משלוח 50 (מתחת ל-300, לפי הנתונים)');
  });
});
