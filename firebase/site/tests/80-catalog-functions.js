'use strict';
// שלב 1.4: בדיקות לפונקציות הקטלוג, המחירים, העלות, הייבוא, התמונות וההגדרות – מול אמולטור הפונקציות.
// הקריאות נשלחות כמו מהאפליקציה (callable): POST עם {"data": ...} וטוקן כניסה.
// 7 תפקידים: גולש, מחובר בלי תפקיד, לקוח פרטי, סיטונאי, עובד מושבת, עובד פעיל, מנהל.
// בכל חסימה בודקים גם "תנאי קיום": המחיר / העלות קיימים במסד לפני הקריאה, ואחריה לא השתנה כלום (גם לא ביומן).

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const sharp = require('../functions/node_modules/sharp');
const H = require('./helpers');
const { buildImportCase } = require('./import-file');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, error: json && json.error, message: json && json.error && json.error.message };
}

const BUCKET = 'demo-largpeami'; // אותו bucket שהפונקציות משתמשות בו באמולטור (functions/.env.demo-largpeami)
const STB = () => `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${BUCKET}/o`;
async function storageGet(p) {
  const r = await fetch(`${STB()}/${encodeURIComponent(p)}?alt=media`, { headers: { Authorization: 'Bearer owner' } });
  return r.status === 200 ? Buffer.from(await r.arrayBuffer()) : null;
}
async function storagePut(p, buf, contentType) {
  const r = await fetch(`${STB()}?uploadType=media&name=${encodeURIComponent(p)}`, { method: 'POST', headers: { Authorization: 'Bearer owner', 'Content-Type': contentType }, body: buf });
  assert.equal(r.status, 200, 'העלאה לאמולטור של Storage נכשלה: ' + p);
}

const ROLES = {
  guest: null, signedIn: 'u_out', customerPrivate: 'c_priv', wholesale: 'c_whl',
  disabledEmployee: 'u_off', employee: 'u_emp', manager: 'u_mgr',
};
const MANAGER_ONLY = { guest: 'UNAUTHENTICATED', signedIn: 'PERMISSION_DENIED', customerPrivate: 'PERMISSION_DENIED', wholesale: 'PERMISSION_DENIED', disabledEmployee: 'PERMISSION_DENIED', employee: 'PERMISSION_DENIED', manager: 'OK' };
const STAFF = Object.assign({}, MANAGER_ONLY, { employee: 'OK' });
const FUNCS = {
  saveProduct: MANAGER_ONLY, saveCategory: MANAGER_ONLY, setProductCost: MANAGER_ONLY, setWholesalePrices: MANAGER_ONLY,
  setVariantSoldOut: MANAGER_ONLY, importProducts: MANAGER_ONLY, processProductPhoto: STAFF, assignProductPhoto: MANAGER_ONLY,
  updateSiteSettings: MANAGER_ONLY, createWholesaleCustomer: MANAGER_ONLY,
};
// פונקציות של מחיר ועלות – שבהן חובה שעובד ולקוח ייחסמו (קריטריון א)
const PRICE_FUNCS = ['saveProduct', 'setProductCost', 'setWholesalePrices', 'importProducts', 'createWholesaleCustomer'];
const STAGE0 = ['scanDocument', 'registerPushToken', 'reportBackupStatus', 'getBackupKey'];

let emailN = 0;
const VALID = {
  saveProduct: () => ({ productId: 'p1', product: { pricePrivate: 29.9 } }),
  saveCategory: () => ({ categoryId: 'cat_a', category: { name: 'דמו – שם חדש' } }),
  setProductCost: () => ({ productId: 'p1', cost: 11 }),
  setWholesalePrices: () => ({ prices: [{ productId: 'p1', price: 17.5 }] }),
  setVariantSoldOut: () => ({ productId: 'p1', variantId: 'v1', soldOut: true }),
  importProducts: () => ({ mode: 'preview', rows: [{ sku: 'SKU-001', pricePrivate: 30 }] }),
  processProductPhoto: () => ({ rawPath: 'product_photos_raw/seed/SKU-001_v2_top_1.jpg' }),
  assignProductPhoto: () => ({ jobId: 'job_seed', decision: 'approve', productId: 'p1', variantId: 'v1' }),
  updateSiteSettings: () => ({ doc: 'public', values: { 'support.phone': '02-0000000' } }),
  createWholesaleCustomer: () => ({ email: `whl-new-${Date.now()}-${++emailN}@example.invalid`, name: 'דמו – איש קשר', companyName: 'דמו – חברה' }),
};

let JPG = null; let JPG_SMALL = null;
async function images() {
  if (!JPG) {
    JPG = await sharp({ create: { width: 2400, height: 1600, channels: 3, background: { r: 200, g: 160, b: 80 } } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: 'demo' } } }).toBuffer();
    JPG_SMALL = await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 20, g: 60, b: 80 } } }).jpeg().toBuffer();
  }
  return { JPG, JPG_SMALL };
}

async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    b.set(db.doc('customers/c_priv'), { type: 'customer_private', name: 'דמו – פרטי', email: 'c_priv@example.invalid', createdVia: 'checkout', active: true });
    b.set(db.doc('customers/c_whl'), { type: 'customer_wholesale', name: 'דמו – סיטונאי', email: 'c_whl@example.invalid', createdVia: 'manager', active: true });
    b.set(db.doc('wholesale_terms/c_whl'), { discountPercent: 5, paymentTerms: 'card', active: true });
    b.set(db.doc('wholesale_terms/c_whl/prices/p1'), { price: 15.9, updatedBy: 'seed' });
    b.set(db.doc('categories/cat_a'), { name: 'דמו – כלים', parentId: null, order: 1, active: true, isBakingProduct: false, imagePath: null });
    b.set(db.doc('categories/cat_bake'), { name: 'דמו – אפייה', parentId: null, order: 2, active: true, isBakingProduct: true, imagePath: null });
    b.set(db.doc('products/p1'), {
      name: 'דמו – צלחת', description: null, categoryId: 'cat_a', sku: 'SKU-001', barcode: null, pricePrivate: 24.9, unitsPerPack: 10,
      isBakingProduct: false, kashrut: null, allergens: [], leadTimeHoursOverride: null, deliveryAllowed: true, inTableEditor: false,
      soldOutAll: false, colorSummary: ['#FFFFFF', '#C9A24B'], relatedIds: [], complementIds: [], keywords: ['דמו'], active: true, sortOrder: 1,
    });
    b.set(db.doc('products/p1/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], placeholder: true, soldOut: false, soldOutSource: null, soldOutAt: null, restockedAt: null });
    b.set(db.doc('products/p1/product_variants/v2'), { colorName: 'זהב', colorHex: '#C9A24B', images: [], placeholder: true, soldOut: false, soldOutSource: null, soldOutAt: null, restockedAt: null });
    b.set(db.doc('product_costs/p1'), { cost: 9.5, assistantPriority: 0, marginScore: 3, updatedBy: 'seed' });
    b.set(db.doc('wholesale_prices/p1'), { price: 18.9, updatedBy: 'seed' });
    b.set(db.doc('settings/public'), { siteMode: 'demo', support: { phone: '02-6737071' }, home: { banners: [], texts: {} } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18, allocationThreshold: null } });
    b.set(db.doc('settings/manager'), { limits: { maxFileMb: 10 } });
    b.set(db.doc('photo_jobs/job_seed'), {
      productId: null, variantId: null, mode: 'regular', rawPaths: ['product_photos_raw/seed/SKU-001_v2_top_1.jpg'],
      processedPaths: ['small', 'medium', 'large'].map((s) => `product_photos_raw/processed/job_seed/${s}.webp`),
      status: 'ready_for_review', uploadedBy: 'u_emp', approvedBy: null, fileName: 'SKU-001_v2_top_1.jpg', suggestedProductId: 'p1', suggestedVariantId: 'v2',
    });
    await b.commit();
  });
}
async function seedStorage() {
  const { JPG_SMALL: j } = await images();
  await storagePut('product_photos_raw/seed/SKU-001_v2_top_1.jpg', j, 'image/jpeg');
  for (const s of ['small', 'medium', 'large']) await storagePut(`product_photos_raw/processed/job_seed/${s}.webp`, await sharp(j).webp().toBuffer(), 'image/webp');
}

// כל המסמכים באוספים שהפונקציות כותבות אליהם – לבדיקה ש"לא נכתב כלום"
const WATCH = ['products', 'product_costs', 'wholesale_prices', 'wholesale_terms', 'categories', 'settings', 'photo_jobs', 'audit_log', 'customers'];
async function snapshot(env) {
  const out = {};
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (const col of WATCH) {
      const s = await db.collection(col).get();
      for (const d of s.docs) out[`${col}/${d.id}`] = d.data();
    }
    for (const p of ['products/p1/product_variants', 'products/p1/variant_internal', 'wholesale_terms/c_whl/prices']) {
      const s = await db.collection(p).get();
      for (const d of s.docs) out[`${p}/${d.id}`] = d.data();
    }
  });
  return JSON.stringify(out);
}
async function docOf(env, p) {
  let v = null;
  await env.withSecurityRulesDisabled(async (c) => { const s = await c.firestore().doc(p).get(); v = s.exists ? s.data() : null; });
  return v;
}
async function query(env, col, field, value) {
  let v = [];
  await env.withSecurityRulesDisabled(async (c) => {
    const s = await c.firestore().collection(col).where(field, '==', value).get();
    v = s.docs.map((d) => Object.assign({ _id: d.id }, d.data()));
  });
  return v;
}
async function countOf(env, col) {
  let n = 0;
  await env.withSecurityRulesDisabled(async (c) => { n = (await c.firestore().collection(col).get()).size; });
  return n;
}
const isHebrew = (s) => /[֐-׿]/.test(String(s || ''));
const RESULTS = [];

describe('פונקציות שרת – שלב 1.4 (קטלוג, מחירים, עלות, ייבוא, תמונות, הגדרות)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
    await images();
  });
  beforeEach(async () => { await seed(env); });

  // ---------------- 1. תפקידים: 10 פונקציות × 7 תפקידים ----------------
  describe('תפקידים', () => {
    for (const [fn, expect] of Object.entries(FUNCS)) {
      for (const [role, uid] of Object.entries(ROLES)) {
        const want = expect[role];
        it(`${fn} × ${role}: ${want === 'OK' ? 'מצליח' : 'נחסם (' + want + ')'}`, async () => {
          if (fn === 'processProductPhoto' || fn === 'assignProductPhoto') { await env.clearStorage(); await seedStorage(); }
          // תנאי קיום: המחיר, העלות והמחיר הסיטונאי קיימים במסד לפני הקריאה
          assert.equal((await docOf(env, 'product_costs/p1')).cost, 9.5);
          assert.equal((await docOf(env, 'wholesale_prices/p1')).price, 18.9);
          assert.equal((await docOf(env, 'products/p1')).pricePrivate, 24.9);
          const beforeSnap = await snapshot(env);
          const r = await call(fn, uid, VALID[fn]());
          assert.equal(r.status, want, `${fn}/${role}: ${r.status} ${r.message || ''}`);
          if (want === 'OK') {
            if (fn !== 'importProducts') assert.ok((await countOf(env, 'audit_log')) >= 1, 'פעולה שהצליחה נרשמת ב-audit_log');
          } else {
            assert.ok(isHebrew(r.message), 'הודעת שגיאה בעברית');
            assert.equal(await snapshot(env), beforeSnap, 'אחרי חסימה לא השתנה כלום במסד, וגם לא נכתב ליומן');
          }
          RESULTS.push({ fn, role, status: r.status });
        });
      }
    }
  });

  // ---------------- 2. saveProduct ----------------
  describe('saveProduct', () => {
    it('יוצר מוצר חדש עם צבעים; השרת מחשב מילות חיפוש, סיכום צבעים ו"אזל הכול"; נרשם ביומן', async () => {
      const r = await call('saveProduct', 'u_mgr', {
        product: { name: 'דמו – קערה גדולה', categoryId: 'cat_a', sku: 'SKU-NEW', pricePrivate: 19.9, unitsPerPack: 6 },
        variants: [{ colorName: 'אדום', colorHex: '#aa0000' }, { colorName: 'כחול', colorHex: '#0000AA' }],
      });
      assert.equal(r.status, 'OK', r.message);
      const p = await docOf(env, 'products/' + r.result.productId);
      assert.equal(p.pricePrivate, 19.9);
      assert.equal(p.active, true);
      assert.deepEqual(p.colorSummary, ['#AA0000', '#0000AA']);
      assert.equal(p.soldOutAll, false);
      assert.ok(p.keywords.includes('קערה') && p.keywords.includes('אדום') && p.keywords.includes('sku-new'));
      assert.equal(r.result.variantIds.length, 2);
      const log = await query(env, 'audit_log', 'target', 'products/' + r.result.productId);
      assert.equal(log.length, 1);
      assert.equal(log[0].action, 'product_create');
      assert.equal(log[0].actorUid, 'u_mgr');
      assert.equal(log[0].after.pricePrivate, 19.9);
    });
    it('עריכת מחיר: לפני ואחרי ביומן, וציון הרווחיות מחושב מחדש', async () => {
      const r = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { pricePrivate: 11.9 } });
      assert.equal(r.status, 'OK', r.message);
      const log = await query(env, 'audit_log', 'target', 'products/p1');
      assert.deepEqual([log[0].before.pricePrivate, log[0].after.pricePrivate], [24.9, 11.9]);
      // 11.9 כולל מע"מ = 10.08 בלי מע"מ; עלות 9.5 ← רווח כ-5.8% ← ציון 0
      assert.equal((await docOf(env, 'product_costs/p1')).marginScore, 0);
    });
    it('מוצר אפייה בלי כשרות נדחה – ביצירה, בעריכה ובמעבר לקטגוריית אפייה; עם כשרות מצליח', async () => {
      const a = await call('saveProduct', 'u_mgr', { product: { name: 'דמו – עוגה', categoryId: 'cat_bake', sku: 'CAKE-1', pricePrivate: 40 } });
      assert.equal(a.status, 'INVALID_ARGUMENT');
      assert.match(a.message, /כשרות/);
      const b = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { isBakingProduct: true } });
      assert.equal(b.status, 'INVALID_ARGUMENT');
      assert.match(b.message, /כשרות/);
      const c = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { isBakingProduct: true, kashrut: '   ' } });
      assert.equal(c.status, 'INVALID_ARGUMENT');
      const d = await call('saveProduct', 'u_mgr', { product: { name: 'דמו – עוגה', categoryId: 'cat_bake', sku: 'CAKE-1', pricePrivate: 40, kashrut: 'דמו – בד"ץ' } });
      assert.equal(d.status, 'OK', d.message);
      assert.equal((await docOf(env, 'products/' + d.result.productId)).isBakingProduct, true);
      assert.equal((await docOf(env, 'products/p1')).isBakingProduct, false);
    });
    it('מחיר שלילי, טקסט במקום מספר, מק"ט כפול ושדה לא מוכר – נדחים בעברית, ושום דבר לא נכתב', async () => {
      const before = await snapshot(env);
      for (const [input, re] of [
        [{ productId: 'p1', product: { pricePrivate: -3 } }, /שלילי/],
        [{ productId: 'p1', product: { pricePrivate: 'עשרים' } }, /טקסט/],
        [{ productId: 'p1', product: { unitsPerPack: 'abc' } }, /טקסט/],
        [{ product: { name: 'דמו – x', categoryId: 'cat_a', sku: 'SKU-001', pricePrivate: 5 } }, /כבר קיים/],
        [{ productId: 'p1', product: { pricePrivate: 5, wholesalePrice: 1 } }, /שדה לא מוכר/],
        [{ productId: 'p1', product: { soldOutAll: true } }, /שדה לא מוכר/],
        [{ productId: 'p1', product: { pricePrivate: 0 } }, /גדול מ-0/],
        [{ productId: 'p1', product: { pricePrivate: 1.234 } }, /2 ספרות/],
        [{ productId: 'p1', product: { categoryId: 'no_such' } }, /לא קיימת/],
      ]) {
        const r = await call('saveProduct', 'u_mgr', input);
        assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(input));
        assert.match(r.message, re);
      }
      assert.equal(await snapshot(env), before);
    });
    it('עריכת צבע קיים והוספת צבע; צבע שלא קיים – נדחה', async () => {
      const r = await call('saveProduct', 'u_mgr', { productId: 'p1', variants: [{ variantId: 'v1', colorName: 'שמנת', colorHex: '#FFFDD0' }, { colorName: 'שחור', colorHex: '#000000' }] });
      assert.equal(r.status, 'OK', r.message);
      assert.equal((await docOf(env, 'products/p1/product_variants/v1')).colorName, 'שמנת');
      assert.deepEqual((await docOf(env, 'products/p1')).colorSummary.sort(), ['#000000', '#C9A24B', '#FFFDD0']);
      const bad = await call('saveProduct', 'u_mgr', { productId: 'p1', variants: [{ variantId: 'v9', colorName: 'x', colorHex: '#000000' }] });
      assert.equal(bad.status, 'NOT_FOUND');
    });
  });

  // ---------------- 3. saveCategory ----------------
  describe('saveCategory', () => {
    it('יוצר ועורך קטגוריה, כולל תמונה (נשמרת כ-WebP בתיקייה categories/), ונרשם ביומן', async () => {
      await env.clearStorage();
      const { JPG_SMALL: j } = await images();
      const r = await call('saveCategory', 'u_mgr', { category: { name: 'דמו – חדשה', order: 5, isBakingProduct: 'כן' }, image: { data: j.toString('base64') } });
      assert.equal(r.status, 'OK', r.message);
      const c = await docOf(env, 'categories/' + r.result.categoryId);
      assert.equal(c.name, 'דמו – חדשה');
      assert.equal(c.active, true);
      assert.match(c.imagePath, /^categories\/.+\.webp$/);
      const img = await storageGet(c.imagePath);
      assert.ok(img && img.slice(8, 12).toString() === 'WEBP');
      assert.equal(c.isBakingProduct, true);
      const e = await call('saveCategory', 'u_mgr', { categoryId: 'cat_a', category: { active: false } });
      assert.equal(e.status, 'OK', e.message);
      const log = await query(env, 'audit_log', 'target', 'categories/cat_a');
      assert.deepEqual([log[0].before.active, log[0].after.active], [true, false]);
      const bad = await call('saveCategory', 'u_mgr', { category: { order: 1 } });
      assert.equal(bad.status, 'INVALID_ARGUMENT');
    });
  });

  // ---------------- 4. setProductCost (קריטריון ג) ----------------
  describe('setProductCost', () => {
    it('שינוי מחיר עלות נרשם ב-audit_log עם before ו-after; העלות בלי מע"מ, והסכום עם מע"מ מוחזר', async () => {
      const r = await call('setProductCost', 'u_mgr', { productId: 'p1', cost: 12.5, assistantPriority: 2 });
      assert.equal(r.status, 'OK', r.message);
      assert.equal(r.result.cost, 12.5);
      assert.equal(r.result.costWithVat, 14.75); // 12.50 × 1.18
      assert.equal(r.result.vatPercent, 18);
      const doc = await docOf(env, 'product_costs/p1');
      assert.equal(doc.cost, 12.5);
      assert.equal(doc.assistantPriority, 2);
      assert.equal(doc.updatedBy, 'u_mgr');
      // 24.9 כולל מע"מ = 21.10 בלי מע"מ; עלות 12.5 ← רווח 40.8% ← ציון 3
      assert.equal(doc.marginScore, 3);
      const log = await query(env, 'audit_log', 'target', 'product_costs/p1');
      assert.equal(log.length, 1);
      assert.equal(log[0].action, 'product_cost');
      assert.equal(log[0].actorUid, 'u_mgr');
      assert.deepEqual(log[0].before, { cost: 9.5, assistantPriority: 0, marginScore: 3 });
      assert.deepEqual(log[0].after, { cost: 12.5, assistantPriority: 2, marginScore: 3 });
      assert.ok(log[0].at);
      // שינוי נוסף: before הוא הערך הקודם
      await call('setProductCost', 'u_mgr', { productId: 'p1', cost: 20 });
      const log2 = (await query(env, 'audit_log', 'target', 'product_costs/p1')).sort((a, b) => a.at.localeCompare(b.at));
      assert.equal(log2.length, 2);
      assert.equal(log2[1].before.cost, 12.5);
      assert.equal(log2[1].after.cost, 20);
      assert.equal(log2[1].after.marginScore, 0); // 21.10 מול 20 ← 5.2%
    });
    it('מחיר עלות לא נשמר במוצר, בצבעים או בהגדרות – רק ב-product_costs', async () => {
      await call('setProductCost', 'u_mgr', { productId: 'p1', cost: 13.37 });
      const s = await snapshot(env);
      const parsed = JSON.parse(s);
      for (const [k, v] of Object.entries(parsed)) {
        if (k.startsWith('product_costs/') || k.startsWith('audit_log/')) continue;
        assert.ok(!JSON.stringify(v).includes('13.37'), 'מחיר העלות דלף ל-' + k);
      }
    });
    it('בלי אחוז מע"מ בהגדרות – הציון והסכום עם מע"מ ריקים (לא ממציאים ערך)', async () => {
      await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('settings/private').set({ invoices: {} }); });
      const r = await call('setProductCost', 'u_mgr', { productId: 'p1', cost: 10 });
      assert.equal(r.status, 'OK', r.message);
      assert.equal(r.result.marginScore, null);
      assert.equal(r.result.costWithVat, null);
    });
    it('מחיר שלילי, טקסט, עדיפות מחוץ לטווח ומוצר שלא קיים – נדחים', async () => {
      for (const [input, st, re] of [
        [{ productId: 'p1', cost: -1 }, 'INVALID_ARGUMENT', /שלילי/],
        [{ productId: 'p1', cost: 'זול' }, 'INVALID_ARGUMENT', /טקסט/],
        [{ productId: 'p1', cost: 5, assistantPriority: 7 }, 'INVALID_ARGUMENT', /לכל היותר 3/],
        [{ productId: 'nope', cost: 5 }, 'NOT_FOUND', /לא נמצא/],
        [{ productId: 'p1' }, 'INVALID_ARGUMENT', /חסר/],
      ]) {
        const r = await call('setProductCost', 'u_mgr', input);
        assert.equal(r.status, st, JSON.stringify(input));
        assert.match(r.message, re);
      }
      assert.equal((await docOf(env, 'product_costs/p1')).cost, 9.5);
    });
  });

  // ---------------- 5. setWholesalePrices ----------------
  describe('setWholesalePrices', () => {
    it('מחיר בסיסי ומחיר אישי לסיטונאי; null מסיר; לפני ואחרי ביומן', async () => {
      const a = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'p1', price: '17.50' }] });
      assert.equal(a.status, 'OK', a.message);
      assert.equal((await docOf(env, 'wholesale_prices/p1')).price, 17.5);
      const b = await call('setWholesalePrices', 'u_mgr', { customerUid: 'c_whl', prices: [{ productId: 'p1', price: null }] });
      assert.equal(b.status, 'OK', b.message);
      assert.equal(await docOf(env, 'wholesale_terms/c_whl/prices/p1'), null);
      const log = await query(env, 'audit_log', 'action', 'wholesale_personal_price');
      assert.deepEqual([log[0].before.p1, log[0].after.p1], [15.9, null]);
      const c = await call('setWholesalePrices', 'u_mgr', { customerUid: 'c_priv', prices: [{ productId: 'p1', price: 5 }] });
      assert.equal(c.status, 'NOT_FOUND'); // לקוח פרטי לא מקבל מחיר סיטונאי
      const d = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'p1', price: -2 }, { productId: 'p1', price: 3 }] });
      assert.equal(d.status, 'INVALID_ARGUMENT');
      assert.match(d.message, /שלילי/);
      assert.match(d.message, /פעמיים/);
    });
  });

  // ---------------- 6. setVariantSoldOut ----------------
  describe('setVariantSoldOut', () => {
    it('"אזל" ו"המלאי התחדש": בצבע, ב-variant_internal (מי), ו"אזל הכול" במוצר', async () => {
      let r = await call('setVariantSoldOut', 'u_mgr', { productId: 'p1', variantId: 'v1', soldOut: true });
      assert.equal(r.status, 'OK', r.message);
      const v = await docOf(env, 'products/p1/product_variants/v1');
      assert.equal(v.soldOut, true);
      assert.equal(v.soldOutSource, 'manager');
      assert.equal(v.soldOutBy, undefined, 'מי סימן – לא בצבע (שהגולש קורא)');
      assert.equal((await docOf(env, 'products/p1/variant_internal/v1')).soldOutBy, 'u_mgr');
      assert.equal((await docOf(env, 'products/p1')).soldOutAll, false);
      r = await call('setVariantSoldOut', 'u_mgr', { productId: 'p1', variantId: 'v2', soldOut: true });
      assert.equal(r.result.soldOutAll, true);
      assert.equal((await docOf(env, 'products/p1')).soldOutAll, true);
      r = await call('setVariantSoldOut', 'u_mgr', { productId: 'p1', variantId: 'v2', soldOut: false });
      assert.equal((await docOf(env, 'products/p1')).soldOutAll, false);
      assert.equal((await docOf(env, 'products/p1/variant_internal/v2')).restockedBy, 'u_mgr');
      assert.equal((await query(env, 'audit_log', 'action', 'variant_sold_out')).length, 3);
    });
  });

  // ---------------- 7. importProducts (קריטריונים ב, ד) ----------------
  describe('importProducts', () => {
    it('שורה עם מחיר שלילי, טקסט במקום מספר ושורה כפולה באותו מק"ט – נדחות, עם הודעה בעברית', async () => {
      const r = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [
        { sku: 'A-1', name: 'דמו – א', categoryId: 'cat_a', pricePrivate: -10 },
        { sku: 'A-2', name: 'דמו – ב', categoryId: 'cat_a', pricePrivate: 'מאה' },
        { sku: 'A-3', name: 'דמו – ג', categoryId: 'cat_a', pricePrivate: 10 },
        { sku: 'A-3', name: 'דמו – ג2', categoryId: 'cat_a', pricePrivate: 11 },
        { sku: 'A-4', name: 'דמו – ד', categoryId: 'cat_a', pricePrivate: 10, cost: 'עשר' },
        { sku: 'A-5', name: 'דמו – ה', categoryId: 'דמו – כלים', pricePrivate: '12.90' },
      ] });
      assert.equal(r.status, 'OK', r.message);
      assert.deepEqual(r.result.counts, { added: 1, updated: 0, unchanged: 0, error: 5 });
      const byRow = Object.fromEntries(r.result.rows.map((x) => [x.row, x]));
      // מספרי השורות כמו באקסל: הכותרת בשורה 1, השורה הראשונה במערך היא 2 (החלטת המשתמש 29.10, סעיף 11)
      assert.match(byRow[2].errors.join(), /מחיר שלילי אסור/);
      assert.match(byRow[3].errors.join(), /צריך להיות מספר, ולא טקסט/);
      assert.match(byRow[4].errors.join(), /מופיע בכמה שורות \(4, 5\)/);
      assert.match(byRow[5].errors.join(), /מופיע בכמה שורות/);
      assert.match(byRow[6].errors.join(), /מחיר עלות.*טקסט/);
      assert.equal(byRow[7].result, 'added');
      assert.equal(byRow[1], undefined, 'אין שורה 1 – זו שורת הכותרות');
      for (const x of r.result.rows) for (const m of x.errors) assert.ok(isHebrew(m), m);
    });
    it('commit עם טביעה שונה מהתצוגה המקדימה (הקובץ או המסד השתנו) – נדחה ולא כותב', async () => {
      const rows = [{ sku: 'B-1', name: 'דמו – ב1', categoryId: 'cat_a', pricePrivate: 10 }];
      const p = await call('importProducts', 'u_mgr', { mode: 'preview', rows });
      const before = await snapshot(env);
      const r1 = await call('importProducts', 'u_mgr', { mode: 'commit', rows: [{ ...rows[0], pricePrivate: 11 }], previewHash: p.result.previewHash });
      assert.equal(r1.status, 'FAILED_PRECONDITION');
      assert.match(r1.message, /השתנו/);
      const r2 = await call('importProducts', 'u_mgr', { mode: 'commit', rows });
      assert.equal(r2.status, 'FAILED_PRECONDITION');
      assert.equal(await snapshot(env), before);
      const ok = await call('importProducts', 'u_mgr', { mode: 'commit', rows, previewHash: p.result.previewHash });
      assert.equal(ok.status, 'OK', ok.message);
      assert.equal((await query(env, 'products', 'sku', 'B-1')).length, 1);
    });

    it('קובץ של 1,000 שורות: preview מחזיר ספירות נכונות ולא כותב; commit כותב בדיוק את מה שהוצג; נמדד זמן', async () => {
      const C = buildImportCase();
      // הקובץ נכתב לדיסק ונקרא ממנו, כמו קובץ אמיתי. הספירות הצפויות נספרות מהקובץ עצמו.
      const file = path.join(os.tmpdir(), 'import-1000.json');
      fs.writeFileSync(file, JSON.stringify({ rows: C.rows, expected: C.expected }));
      const F = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(F.rows.length, 1000);
      const expCounts = { added: 0, updated: 0, unchanged: 0, error: 0 };
      for (const e of F.expected) expCounts[e.expect]++;
      // מוצרים קיימים במסד לפני הייבוא
      await env.withSecurityRulesDisabled(async (c) => {
        const db = c.firestore();
        for (let i = 0; i < C.existing.length; i += 200) {
          const b = db.batch();
          for (const e of C.existing.slice(i, i + 200)) { b.set(db.doc('products/' + e.id), e.data); b.set(db.doc('product_costs/' + e.id), e.cost); }
          await b.commit();
        }
      });
      const before = await snapshot(env);
      const t0 = Date.now();
      const pv = await call('importProducts', 'u_mgr', { mode: 'preview', rows: F.rows });
      const previewMs = Date.now() - t0;
      assert.equal(pv.status, 'OK', pv.message);
      assert.deepEqual(pv.result.counts, expCounts);
      assert.deepEqual(expCounts, { added: 600, updated: 150, unchanged: 150, error: 100 });
      // כל שורה קיבלה בדיוק את התוצאה הצפויה לה
      const res = new Map(pv.result.rows.map((x) => [x.row, x]));
      F.expected.forEach((e, i) => {
        const got = res.get(i + 2); // מספר השורה באקסל
        assert.equal(got ? got.result : 'unchanged', e.expect, `שורה ${i + 2} (${F.rows[i].sku}, ${e.why || ''})`);
        if (e.expect === 'error') assert.ok(got.errors.length && got.errors.every(isHebrew));
      });
      assert.equal(await snapshot(env), before, 'preview לא כתב כלום');

      const t1 = Date.now();
      const cm = await call('importProducts', 'u_mgr', { mode: 'commit', rows: F.rows, previewHash: pv.result.previewHash });
      const commitMs = Date.now() - t1;
      assert.equal(cm.status, 'OK', cm.message);
      assert.deepEqual(cm.result.counts, expCounts);
      // commit כתב בדיוק את מה שהוצג: כל שינוי שהוצג נמצא במסד, ושום דבר אחר לא השתנה
      let products = {}; let costs = {}; let ws = {}; let audits = [];
      await env.withSecurityRulesDisabled(async (c) => {
        const db = c.firestore();
        (await db.collection('products').get()).forEach((d) => { products[d.id] = d.data(); });
        (await db.collection('product_costs').get()).forEach((d) => { costs[d.id] = d.data(); });
        (await db.collection('wholesale_prices').get()).forEach((d) => { ws[d.id] = d.data(); });
        audits = (await db.collection('audit_log').get()).docs.map((d) => d.data());
      });
      const bySku = new Map(Object.entries(products).map(([id, p]) => [p.sku, Object.assign({ _id: id }, p)]));
      const written = new Map(cm.result.written.map((w) => [w.row, w.productId]));
      assert.equal(written.size, 750);
      for (const x of pv.result.rows) {
        if (x.result === 'error') {
          if (!/^(IMP|SKU)-/.test(x.sku)) assert.ok(!bySku.has(x.sku), 'שורה עם שגיאה לא נכתבה: ' + x.sku);
          continue;
        }
        const p = bySku.get(x.sku);
        assert.ok(p, 'נכתב: ' + x.sku);
        assert.equal(written.get(x.row), p._id);
        for (const [k, ch] of Object.entries(x.changes)) {
          if (k === 'cost' || k === 'marginScore') assert.deepEqual(costs[p._id][k], ch.after, `${x.sku}.${k}`);
          else if (k === 'wholesalePrice') assert.deepEqual(ws[p._id].price, ch.after, `${x.sku}.${k}`);
          else assert.deepEqual(p[k], ch.after, `${x.sku}.${k}`);
        }
      }
      // מוצרים שלא היו בתצוגה כ"נוסף" או "השתנה" – בדיוק כמו לפני
      const shown = new Set(pv.result.rows.filter((x) => x.result !== 'error').map((x) => x.sku));
      const old = JSON.parse(before);
      for (const e of C.existing) {
        if (shown.has(e.data.sku)) continue;
        assert.deepEqual(products[e.id], old['products/' + e.id], 'מוצר שלא השתנה: ' + e.data.sku);
        assert.deepEqual(costs[e.id], old['product_costs/' + e.id]);
      }
      assert.equal(Object.keys(products).length, 1 + 300 + 600);
      assert.equal(audits.filter((a) => a.action === 'product_import').length, 750);
      assert.equal(audits.filter((a) => a.action === 'product_import_commit').length, 1);
      // שינוי עלות בייבוא נרשם עם לפני ואחרי
      const costRow = pv.result.rows.find((x) => x.result === 'updated' && x.changes.cost);
      const ca = audits.find((a) => a.action === 'product_import' && a.target === 'products/' + costRow.productId);
      assert.deepEqual([ca.before.cost, ca.after.cost], [costRow.changes.cost.before, costRow.changes.cost.after]);
      console.log(`# ייבוא 1,000 שורות: preview ${previewMs}ms (בשרת ${pv.result.ms}ms), commit ${commitMs}ms (בשרת ${cm.result.ms}ms). ספירות: ${JSON.stringify(pv.result.counts)}`);
      fs.mkdirSync(path.join(__dirname, '.results'), { recursive: true }); // בעותק נקי התיקייה עוד לא קיימת (ליקוי 5, סבב 1)
      fs.writeFileSync(path.join(__dirname, '.results', 'import-1000.json'), JSON.stringify({ at: new Date().toISOString(), previewMs, commitMs, serverPreviewMs: pv.result.ms, serverCommitMs: cm.result.ms, counts: pv.result.counts }, null, 1));
    });
  });

  // ---------------- 8. תמונות (קריטריון ה) ----------------
  describe('processProductPhoto + assignProductPhoto', () => {
    it('20 תמונות בשמות לפי מק"ט מקבלות הצעת שיוך נכונה; תמונה בשם אחר נשארת "לא משויכת"; 3 גדלים WebP', async () => {
      await env.clearStorage();
      const { JPG: big } = await images();
      // 20 מוצרים: 10 עם צבע אחד, 10 עם שני צבעים (קוד הצבע בשם הקובץ)
      const want = [];
      await env.withSecurityRulesDisabled(async (c) => {
        const db = c.firestore();
        const b = db.batch();
        for (let i = 1; i <= 20; i++) {
          const pid = 'ph_' + i; const sku = 'PH-' + String(i).padStart(3, '0');
          b.set(db.doc('products/' + pid), { name: 'דמו – ' + i, sku, categoryId: 'cat_a', pricePrivate: 10, active: true });
          b.set(db.doc(`products/${pid}/product_variants/white`), { colorName: 'לבן', colorHex: '#FFFFFF', images: [] });
          if (i > 10) b.set(db.doc(`products/${pid}/product_variants/gold`), { colorName: 'GOLD', colorHex: '#C9A24B', images: [] });
          want.push({ pid, file: i > 10 ? `${sku}_GOLD_top_1.jpg` : `${sku}_top_1.jpg`, variant: i > 10 ? 'gold' : 'white' });
        }
        await b.commit();
      });
      const upload = async (name) => {
        const p = `product_photos_raw/u_emp/${name}`;
        // ההעלאה עצמה – כעובד, דרך כללי Storage (כמו האפליקציה)
        await H.ctxFor(env, 'employee').storage().ref(p).put(new Uint8Array(big), { contentType: 'image/jpeg' });
        return p;
      };
      let hits = 0;
      for (const w of want) {
        const r = await call('processProductPhoto', 'u_emp', { rawPath: await upload(w.file), fileName: w.file });
        assert.equal(r.status, 'OK', r.message);
        assert.equal(r.result.suggestedProductId, w.pid, w.file);
        assert.equal(r.result.suggestedVariantId, w.variant, w.file);
        hits++;
      }
      const other = await call('processProductPhoto', 'u_emp', { rawPath: await upload('IMG_2034.jpg') });
      assert.equal(other.status, 'OK', other.message);
      assert.equal(other.result.suggestedProductId, null);
      assert.equal(other.result.suggestedVariantId, null);
      const job = await docOf(env, 'photo_jobs/' + other.result.jobId);
      assert.equal(job.status, 'ready_for_review');
      assert.equal(job.productId, null, 'לא משויכת עד שהמנהל מאשר');
      assert.equal(job.uploadedBy, 'u_emp');
      // הצילום המקורי נשמר, ו-3 הגדלים הם WebP בגודל הנכון, בלי המידע הנסתר של המקור
      assert.ok(await storageGet('product_photos_raw/u_emp/IMG_2034.jpg'));
      const dims = {};
      for (const p of other.result.processedPaths) {
        const buf = await storageGet(p);
        const m = await sharp(buf).metadata();
        assert.equal(m.format, 'webp');
        assert.equal(m.exif, undefined);
        dims[p.split('/').pop()] = Math.max(m.width, m.height);
      }
      assert.deepEqual(dims, { 'small.webp': 400, 'medium.webp': 1000, 'large.webp': 2000 });
      console.log(`# תמונות: ${hits} מתוך 20 קיבלו הצעה נכונה; IMG_2034.jpg – לא משויכת`);
    });
    it('המנהל מאשר שיוך: 3 הגדלים מועתקים לתיקיית המוצר והתמונה נוספת לצבע; דחייה; טיפול כפול נחסם', async () => {
      await env.clearStorage();
      await seedStorage();
      const r = await call('assignProductPhoto', 'u_mgr', { jobId: 'job_seed', decision: 'approve', productId: 'p1', variantId: 'v2' });
      assert.equal(r.status, 'OK', r.message);
      assert.equal(r.result.image.path, 'products/p1/v2/top_1.webp'); // הזווית מתוך שם הקובץ
      for (const p of Object.values(r.result.paths)) assert.ok(await storageGet(p), p);
      const v = await docOf(env, 'products/p1/product_variants/v2');
      assert.deepEqual(v.images, [{ path: 'products/p1/v2/top_1.webp', angle: 'top', order: 1, isMain: true }]);
      assert.equal(v.placeholder, false);
      const job = await docOf(env, 'photo_jobs/job_seed');
      assert.deepEqual([job.status, job.approvedBy, job.productId, job.variantId], ['approved', 'u_mgr', 'p1', 'v2']);
      const again = await call('assignProductPhoto', 'u_mgr', { jobId: 'job_seed', decision: 'reject' });
      assert.equal(again.status, 'FAILED_PRECONDITION');
      // תמונה שנייה לאותה זווית מקבלת מספר 2, ולא דורסת
      await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('photo_jobs/job2').set(Object.assign({}, job, { status: 'ready_for_review', approvedBy: null, productId: null, variantId: null })); });
      const r2 = await call('assignProductPhoto', 'u_mgr', { jobId: 'job2', decision: 'approve', productId: 'p1', variantId: 'v2', isMain: true });
      assert.equal(r2.result.image.path, 'products/p1/v2/top_2.webp');
      const v2 = await docOf(env, 'products/p1/product_variants/v2');
      assert.deepEqual(v2.images.map((x) => x.isMain), [false, true]);
      await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('photo_jobs/job3').set(Object.assign({}, job, { status: 'ready_for_review', approvedBy: null })); });
      const rj = await call('assignProductPhoto', 'u_mgr', { jobId: 'job3', decision: 'reject' });
      assert.equal(rj.status, 'OK', rj.message);
      assert.equal((await docOf(env, 'photo_jobs/job3')).status, 'rejected');
    });
    it('קובץ שאינו תמונה, נתיב מחוץ לתיקייה וקובץ שלא הועלה – נדחים בעברית', async () => {
      await env.clearStorage();
      await storagePut('product_photos_raw/u_emp/fake.jpg', Buffer.from('this is not an image at all'), 'image/jpeg');
      for (const [input, st] of [
        [{ rawPath: 'product_photos_raw/u_emp/fake.jpg' }, 'INVALID_ARGUMENT'],
        [{ rawPath: 'app_backups/u_emp/seed.bin' }, 'INVALID_ARGUMENT'],
        [{ rawPath: 'product_photos_raw/../app_backups/x' }, 'INVALID_ARGUMENT'],
        [{ rawPath: 'product_photos_raw/processed/job_seed/large.webp' }, 'INVALID_ARGUMENT'],
        [{ rawPath: 'product_photos_raw/u_emp/never.jpg' }, 'NOT_FOUND'],
      ]) {
        const r = await call('processProductPhoto', 'u_emp', input);
        assert.equal(r.status, st, JSON.stringify(input));
        assert.ok(isHebrew(r.message));
      }
      assert.equal(await countOf(env, 'photo_jobs'), 1); // רק job_seed
    });
  });

  // ---------------- 9. updateSiteSettings ----------------
  describe('updateSiteSettings', () => {
    it('משנה שדות מותרים בלבד, רושם לפני ואחרי, ומעלה תמונת באנר', async () => {
      const r = await call('updateSiteSettings', 'u_mgr', { doc: 'private', values: { 'invoices.vatRate': 17, 'customerSession.loginLinkMinutes': 20 } });
      assert.equal(r.status, 'OK', r.message);
      const s = await docOf(env, 'settings/private');
      assert.equal(s.invoices.vatRate, 17);
      assert.equal(s.invoices.allocationThreshold, null, 'שדה אחר באותו מסמך לא נמחק');
      const log = await query(env, 'audit_log', 'target', 'settings/private');
      assert.deepEqual(log[0].before, { 'invoices.vatRate': 18, 'customerSession.loginLinkMinutes': null });
      for (const [values, re] of [
        [{ 'invoices.vatRate': 'שמונה עשר' }, /אחוז/],
        [{ isDemo: false }, /שדה לא מוכר/],
        [{ 'assistant.model': 'gemini' }, /שדה לא מוכר/], // שלב 3.7ב: assistant.enabled ותקרות העוזר מותרים עכשיו (נבדקים ב-100); model עדיין לא
      ]) {
        const b = await call('updateSiteSettings', 'u_mgr', { doc: 'private', values });
        assert.equal(b.status, 'INVALID_ARGUMENT');
        assert.match(b.message, re);
      }
      await env.clearStorage();
      const { JPG_SMALL: j } = await images();
      const up = await call('updateSiteSettings', 'u_mgr', { doc: 'public', bannerImage: { data: j.toString('base64') } });
      assert.equal(up.status, 'OK', up.message);
      assert.match(up.result.bannerPath, /^site\/banners\/.+\.webp$/);
      const set = await call('updateSiteSettings', 'u_mgr', { doc: 'public', values: { 'home.banners': [{ imagePath: up.result.bannerPath, title: 'דמו – מבצע', link: '/c/cat_a' }], 'shipping.zones': [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300 }] } });
      assert.equal(set.status, 'OK', set.message);
      const pub = await docOf(env, 'settings/public');
      assert.equal(pub.home.banners[0].imagePath, up.result.bannerPath);
      assert.equal(pub.support.phone, '02-6737071');
      const missing = await call('updateSiteSettings', 'u_mgr', { doc: 'public', values: { 'home.banners': [{ imagePath: 'site/banners/none.webp' }] } });
      assert.equal(missing.status, 'NOT_FOUND');
      const badLink = await call('updateSiteSettings', 'u_mgr', { doc: 'public', values: { 'home.banners': [{ imagePath: up.result.bannerPath, link: 'javascript:alert(1)' }] } });
      assert.equal(badLink.status, 'INVALID_ARGUMENT');
    });
  });

  // ---------------- 10. createWholesaleCustomer ----------------
  describe('createWholesaleCustomer', () => {
    it('פותח חשבון, כרטיס סיטונאי ותנאים; קישור להגדרת סיסמה נכתב ליומן המיילים המקומי ולא מוחזר למנהל', async () => {
      const email = `whl-${Date.now()}@example.invalid`;
      const r = await call('createWholesaleCustomer', 'u_mgr', {
        email: email.toUpperCase(), name: 'דמו – משה', companyName: 'דמו – אירועים בע"מ', companyId: '512345678', phone: '050-0000000',
        terms: { discountPercent: 7.5, paymentTerms: 'deferred', deferredDays: 30, minOrderAmount: 500, shippingOverride: { fee: 0, freeFrom: null } },
      });
      assert.equal(r.status, 'OK', r.message);
      assert.equal(r.result.mailSent, true);
      assert.ok(!JSON.stringify(r.result).includes('oobCode'), 'הקישור לא מוחזר למנהל');
      const uid = r.result.customerUid;
      const c = await docOf(env, 'customers/' + uid);
      assert.deepEqual([c.type, c.email, c.createdVia, c.createdBy, c.active, c.companyId], ['customer_wholesale', email, 'manager', 'u_mgr', true, '512345678']);
      const t = await docOf(env, 'wholesale_terms/' + uid);
      assert.deepEqual([t.discountPercent, t.paymentTerms, t.deferredDays, t.minOrderAmount, t.active], [7.5, 'deferred', 30, 500, true]);
      const log = fs.readFileSync(path.join(os.tmpdir(), 'large-pami-mail.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      const m = log.reverse().find((x) => x.to === email);
      assert.ok(m && /oobCode=/.test(m.text) && m.kind === 'wholesale_set_password');
      const dup = await call('createWholesaleCustomer', 'u_mgr', { email, name: 'דמו', companyName: 'דמו' });
      assert.equal(dup.status, 'ALREADY_EXISTS');
      const bad = await call('createWholesaleCustomer', 'u_mgr', { email: 'not-an-email', name: '', companyName: 'x', terms: { paymentTerms: 'deferred', discountPercent: 120 } });
      assert.equal(bad.status, 'INVALID_ARGUMENT');
      for (const re of [/מייל/, /שם איש הקשר/, /ימי שוטף/, /אחוז/]) assert.match(bad.message, re);
    });
  });

  // ---------------- 10א. תיקונים אחרי בדיקה, סבב 1 ----------------
  describe('תיקוני סבב 1', () => {
    const addProducts = async (list) => env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      for (const [id, data] of list) await db.doc('products/' + id).set(Object.assign({ name: 'דמו – ' + id, categoryId: 'cat_a', pricePrivate: 10, isBakingProduct: false, active: true }, data));
    });
    it('ליקוי 1: מוצר קיים שעובר לקטגוריית אפייה בלי כשרות – נדחה ב-saveProduct ובייבוא; עם כשרות – מצליח', async () => {
      const before = await snapshot(env);
      const a = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { categoryId: 'cat_bake' } });
      assert.equal(a.status, 'INVALID_ARGUMENT', a.message);
      assert.match(a.message, /כשרות/);
      const b = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [{ sku: 'SKU-001', categoryId: 'דמו – אפייה' }] });
      assert.equal(b.status, 'OK', b.message);
      assert.equal(b.result.counts.error, 1);
      assert.match(b.result.rows[0].errors.join(), /כשרות/);
      assert.equal(await snapshot(env), before);
      const c = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { categoryId: 'cat_bake', kashrut: 'דמו – כשרות' } });
      assert.equal(c.status, 'OK', c.message);
    });
    it('ליקוי 1: saveCategory שהופך קטגוריה ל"אפייה" נדחה כשיש בה מוצרים בלי כשרות, וההודעה מונה אותם', async () => {
      await addProducts([['k_no', { kashrut: null }], ['k_empty', { kashrut: '  ' }], ['k_yes', { kashrut: 'דמו – כשרות' }]]);
      const before = await snapshot(env);
      const r = await call('saveCategory', 'u_mgr', { categoryId: 'cat_a', category: { isBakingProduct: true } });
      assert.equal(r.status, 'FAILED_PRECONDITION', r.message);
      assert.match(r.message, /3 מוצרים בלי כשרות/); // p1, k_no, k_empty
      assert.equal(await snapshot(env), before);
      const ok = await call('saveCategory', 'u_mgr', { categoryId: 'cat_bake', category: { isBakingProduct: true, name: 'דמו – אפייה 2' } });
      assert.equal(ok.status, 'OK', ok.message);
    });
    it('ליקוי 2: פסיק במחיר – רק מפריד אלפים ("1,250"); "24,90", "12,5" ו-"1,2,3" נדחים בעברית, בכל המחירים ובייבוא', async () => {
      for (const v of ['24,90', '12,5', '1,2,3', '12,50.5']) {
        const r = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { pricePrivate: v } });
        assert.equal(r.status, 'INVALID_ARGUMENT', v);
        assert.match(r.message, /פסיק במחיר – כתבו נקודה עשרונית, למשל 24\.90/, v);
      }
      const c = await call('setProductCost', 'u_mgr', { productId: 'p1', cost: '9,50' });
      assert.match(c.message || '', /פסיק במחיר/);
      const w = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'p1', price: '17,5' }] });
      assert.match(w.message || '', /פסיק במחיר/);
      const im = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [{ sku: 'SKU-001', pricePrivate: '24,90' }, { sku: 'C-2', name: 'דמו', categoryId: 'cat_a', pricePrivate: 10, cost: '3,5', wholesalePrice: '8,90' }] });
      assert.equal(im.result.counts.error, 2);
      for (const x of im.result.rows) assert.match(x.errors.join(), /פסיק במחיר/);
      assert.equal((await docOf(env, 'products/p1')).pricePrivate, 24.9);
      const ok = await call('saveProduct', 'u_mgr', { productId: 'p1', product: { pricePrivate: '1,250.90' } });
      assert.equal(ok.status, 'OK', ok.message);
      assert.equal((await docOf(env, 'products/p1')).pricePrivate, 1250.9);
    });
    it('ליקוי 3: מק"ט עם תו בקרה מנוקה לפני החיפוש – מזוהה כמוצר הקיים ולא יוצר מוצר כפול', async () => {
      const dirty = 'SKU-\u0001001';
      const pv = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [{ sku: dirty, pricePrivate: 30 }] });
      assert.equal(pv.status, 'OK', pv.message);
      assert.deepEqual(pv.result.counts, { added: 0, updated: 1, unchanged: 0, error: 0 });
      assert.equal(pv.result.rows[0].productId, 'p1');
      assert.equal(pv.result.rows[0].sku, 'SKU-001');
      const cm = await call('importProducts', 'u_mgr', { mode: 'commit', rows: [{ sku: dirty, pricePrivate: 30 }], previewHash: pv.result.previewHash });
      assert.equal(cm.status, 'OK', cm.message);
      const all = await query(env, 'products', 'sku', 'SKU-001');
      assert.equal(all.length, 1);
      assert.equal(all[0].pricePrivate, 30);
      // אותו מק"ט פעמיים – פעם נקי ופעם עם תו בקרה – הוא שורה כפולה
      const dup = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [{ sku: 'X-1', name: 'דמו', categoryId: 'cat_a', pricePrivate: 5 }, { sku: ' X-\u00021 ', name: 'דמו', categoryId: 'cat_a', pricePrivate: 6 }] });
      assert.equal(dup.result.counts.error, 2);
      // מוצר חדש בייבוא עם מק"ט שקיים במסד (אחרי ניקוי) – לא נוסף כמוצר שני
      const p = await call('saveProduct', 'u_mgr', { product: { name: 'דמו', categoryId: 'cat_a', sku: 'SKU-\u0003001', pricePrivate: 5 } });
      assert.equal(p.status, 'INVALID_ARGUMENT');
      assert.match(p.message, /כבר קיים/);
    });
    it('ליקוי 4: שמות כמו constructor, __proto__ ו-toString נדחים כ"שדה לא מוכר" – בהגדרות, במוצר ובייבוא', async () => {
      const before = await snapshot(env);
      const proto = (o) => JSON.parse(o); // יוצר מפתח __proto__ אמיתי, כמו ש-JSON מהרשת יוצר
      for (const [doc, values] of [
        ['public', { constructor: { evil: '<script>' } }], ['private', { toString: 'x' }], ['public', proto('{"__proto__":{"siteMode":"live"}}')],
        ['manager', { hasOwnProperty: 1 }], ['public', { 'home.texts': { constructor: 'x' } }],
      ]) {
        const r = await call('updateSiteSettings', 'u_mgr', { doc, values });
        assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(values));
        assert.match(r.message, /שדה לא מוכר|שם כיתוב לא תקין/);
      }
      for (const product of [{ constructor: 'x' }, { toString: 'x' }, proto('{"__proto__":{"pricePrivate":1}}')]) {
        const r = await call('saveProduct', 'u_mgr', { productId: 'p1', product });
        assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(product));
        assert.match(r.message, /שדה לא מוכר/);
      }
      const rows = [Object.assign({ sku: 'P-1', name: 'דמו', categoryId: 'cat_a', pricePrivate: 5 }, { constructor: 'x' }),
        { sku: 'P-3', name: 'דמו', categoryId: 'cat_a', pricePrivate: 5, valueOf: 1 }, { sku: 'P-4', name: 'דמו', categoryId: 'cat_a', pricePrivate: 5, toString: 'x' }];
      const im = await call('importProducts', 'u_mgr', { mode: 'preview', rows });
      assert.equal(im.status, 'OK', im.message);
      assert.equal(im.result.counts.error, 3);
      for (const x of im.result.rows) assert.match(x.errors.join(), /שדה לא מוכר/);
      // "__proto__" בשורת ייבוא – כל הבקשה נדחית
      const pr = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [Object.assign(proto('{"__proto__":{"cost":1}}'), { sku: 'P-2', name: 'דמו', categoryId: 'cat_a', pricePrivate: 5 })] });
      assert.equal(pr.status, 'INVALID_ARGUMENT');
      assert.match(pr.message, /שדה לא מוכר/);
      assert.equal(await snapshot(env), before);
    });
    it('תוספת: הגבלת קצב לעיבוד תמונות – עד 200 בשעה לעובד (הנחה), ומעבר לזה הודעה בעברית', async () => {
      await env.clearStorage();
      await seedStorage();
      const hour = new Date().toISOString().slice(0, 13);
      await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('staff/u_emp').set({ photoRate: { hour, count: 199 } }, { merge: true }); });
      const ok = await call('processProductPhoto', 'u_emp', VALID.processProductPhoto());
      assert.equal(ok.status, 'OK', ok.message);
      assert.equal((await docOf(env, 'staff/u_emp')).photoRate.count, 200);
      const jobs = await countOf(env, 'photo_jobs');
      const r = await call('processProductPhoto', 'u_emp', VALID.processProductPhoto());
      assert.equal(r.status, 'RESOURCE_EXHAUSTED', r.message);
      assert.match(r.message, /200/);
      assert.ok(isHebrew(r.message));
      assert.equal(await countOf(env, 'photo_jobs'), jobs, 'לא נוצרה עבודה חדשה');
      // שעה חדשה – המונה מתחיל מחדש
      await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('staff/u_emp').set({ photoRate: { hour: '2000-01-01T00', count: 999 } }, { merge: true }); });
      const again = await call('processProductPhoto', 'u_emp', VALID.processProductPhoto());
      assert.equal(again.status, 'OK', again.message);
      assert.equal((await docOf(env, 'staff/u_emp')).photoRate.count, 1);
    });
  });

  // ---------------- 11. כיסוי ----------------
  it('כיסוי: 27 הפונקציות מיוצאות (4 + 10 + 8 + 5), וכל אחת מ-10 החדשות נבדקה מול 7 התפקידים, כולל חסימת עובד ולקוחות בפונקציות של מחיר ועלות', () => {
    const exported = Object.keys(require('../functions/index.js')).sort();
    // ועוד 8 הפונקציות של שלב 1.5 (נבדקות ב-85-checkout.js)
    const STAGE15 = ['getCheckoutQuote', 'createOrder', 'getOrderByAccessToken', 'sendLoginLink', 'redeemLoginLink', 'revokeAllSessions', 'paymentWebhook', 'mockPaymentPage'];
    const STAGE110 = ['setOrderPricing', 'createOrderForCustomer', 'scheduledAlerts', 'markDeferredPaid', 'setPaymentTerms']; // נבדקות ב-86-user-decisions.js וב-87-review-fixes.js
    const STAGE21 = ['claimOrder', 'markItem', 'changeStatus', 'getMyHistory', 'setCustomerActive']; // שלב 2.1 – נבדקות ב-88-order-flow.js
    // שלב 2.13: "שינוי צפי" – פעולה של changeStatus (update_estimate), לא פונקציה חדשה. נבדקת ב-88-order-flow.js
    const STAGE22 = ['confirmStock', 'customerApprove', 'confirmPhoneApproval', 'cancelOrder', 'refundOrder', 'sendPaymentLink']; // שלב 2.2 – נבדקות ב-89-order-money.js
    const STAGE23 = ['issueInvoice', 'setAllocationNumber', 'resendInvoice', 'exportInvoices']; // שלב 2.3 – נבדקות ב-90-invoices.js
    const STAGE24 = ['overdueCheck', 'dailyIncomeSummary', 'getReports']; // שלב 2.4 – נבדקות ב-91-deferred-reports.js
    const STAGE25 = ['processMailQueue']; // שלב 2.5 – פעולה מתוזמנת, נבדקת ב-92-notify.js
    const STAGE27 = ['submitProductRequest', 'addRequestedItemToOrder']; // שלב 2.7 – נבדקות ב-93-product-requests.js
    // === שלב 3.1 – התחלה === נבדקות ב-96-table-set.js. נוספות ב-push (ולא בשורת ההשוואה), כדי ששלבים מקבילים לא ישנו את אותה שורה
    STAGE27.push('buildTableSet', 'suggestExtras', 'saveQuantityRule', 'saveEventType');
    // === שלב 3.1 – סוף ===
    // === שלב 5.1 – התחלה ===
    STAGE27.push('savePromotion', 'saveCoupon'); // שלב 5.1 – נבדקות ב-97-promotions-coupons.js
    // === שלב 5.1 – סוף ===
    // === שלב 3.2 – התחלה === נבדקות ב-98-inspirations.js
    STAGE27.push('saveInspiration', 'processInspirationFrames', 'setInspirationHotspots', 'recognizeTableProducts', 'publishInspiration');
    // === שלב 3.2 – סוף ===
    // === שלב 3.3 – התחלה === נבדקת ב-110-inspirations-list.js
    STAGE27.push('listInspirations');
    // === שלב 3.3 – סוף ===
    // === שלב 3.5 – התחלה === נבדקת ב-108-favorites.js
    STAGE27.push('toggleFavorite');
    // === שלב 3.5 – סוף ===
    // === שלב 3.6 – התחלה === נבדקת ב-99-list-to-cart.js
    STAGE27.push('listToCart');
    // === שלב 3.6 – סוף ===
    // === שלב 3.9 – התחלה === נבדקות ב-101-staging-compose.js
    STAGE27.push('saveStagingItem', 'saveTableBase', 'composeTableScene');
    // === שלב 3.9 – סוף ===
    // === שלב 3.7 – התחלה === נבדקות ב-100-assistant.js
    STAGE27.push('assistantChat', 'cleanupAssistant');
    // === שלב 3.7 – סוף ===
    // === שלב 3.7ב – התחלה === נבדקות ב-100-assistant.js (מנהל בלבד)
    STAGE27.push('saveFaq', 'saveRecipe');
    // === שלב 3.7ב – סוף ===
    // === שלב 4.4 – התחלה === נבדקות ב-103-customer-table-photo.js (חסרות ברשימה מאז המיזוג של 4.4 – הושלם בשלב 4.6)
    STAGE27.push('uploadCustomerTablePhoto', 'getCustomerTablePhotoUrl', 'deleteCustomerTablePhoto', 'cleanupCustomerTables');
    // === שלב 4.4 – סוף ===
    // === שלב 4.6 – התחלה === נבדקות ב-102-model-jobs.js (מנהל בלבד; processModelJobs מתוזמן)
    STAGE27.push('submitModelJob', 'reviewModelJob', 'processModelJobs');
    // === שלב 4.6 – סוף ===
    // === שלב 5.3 – התחלה === נבדקות ב-105-credits.js (מנהל בלבד)
    STAGE27.push('grantCredit', 'revokeCredit', 'saveCreditRule');
    // === שלב 5.3 – סוף ===
    // === שלב 5.6א – התחלה === שלב 4.3 (סבב 3): הפונקציה המתוזמנת retryDesignImages – נבדקת ב-104-order-design.js
    STAGE27.push('retryDesignImages');
    // === שלב 5.6א – סוף ===
    // === א3 – התחלה === העתקת הרשאות הצוות מהאפליקציה – נבדקות ב-111-multibiz.js. 8 שמות קיבלו תחילית site (H.fn)
    STAGE27.push('siteMemberFromUser', 'siteMemberFromAdmin', 'siteMemberFromStaff', 'siteMembersFromBiz', 'siteMembersResync');
    // === א3 – סוף ===
    // === א7 – התחלה === טריגר גשר הסטטוס מהאפליקציה (app_status) – נבדק ב-113-app-status.js
    STAGE27.push('siteAppStatus');
    // === א7 – סוף ===
    assert.deepEqual(exported, [...STAGE0, ...Object.keys(FUNCS), ...STAGE15, ...STAGE110, ...STAGE21, ...STAGE22, ...STAGE23, ...STAGE24, ...STAGE25, ...STAGE27].map(H.fn).sort());
    const missing = [];
    for (const [fn, exp] of Object.entries(FUNCS)) for (const role of Object.keys(ROLES)) if (!RESULTS.find((r) => r.fn === fn && r.role === role && r.status === exp[role])) missing.push(`${fn}/${role}`);
    assert.deepEqual(missing, []);
    for (const fn of PRICE_FUNCS) for (const role of ['employee', 'customerPrivate', 'wholesale']) {
      assert.ok(RESULTS.find((r) => r.fn === fn && r.role === role && r.status === 'PERMISSION_DENIED'), `${fn}/${role} נחסם`);
    }
    console.log(`# פונקציות 1.4: ${Object.keys(FUNCS).length}; בדיקות תפקידים: ${RESULTS.length} (10 × 7)`);
  });
});
