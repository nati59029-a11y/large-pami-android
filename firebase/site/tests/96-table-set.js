'use strict';
// שלב 3.1: "תכין לי שולחן" (buildTableSet), תזכורת רזרבה והגשה (suggestExtras), ופונקציות המנהל
// saveQuantityRule ו-saveEventType. חלק 1 – בדיקות יחידה בלי מסד. חלק 2 – מול אמולטור הפונקציות.
// הנתונים: buildTableSetDemoDocs (scripts/demo-data.js) – נתוני דמו בלבד. הסכום 487 ₪ מחושב, ולא כתוב בקוד השרת.

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const T = require('../functions/lib/tableSet');
const PR = require('../functions/lib/pricing');
const matrix = require('./permissions-matrix.json');
const NAMES = require('../scripts/names.json');
const { buildTableSetDemoDocs } = require('../scripts/demo-data');

const DEMO = buildTableSetDemoDocs();
const docAt = (p) => DEMO.docs.find((d) => d.path === p).data;
const SET_IDS = ['demo-ts-01', 'demo-ts-02', 'demo-ts-03', 'demo-ts-04', 'demo-ts-05', 'demo-ts-06', 'demo-ts-07'];
// טבלת "השולחן, 30 אורחים" במסמך העיצוב: החבילות והמחירים, שורה אחרי שורה
const EXPECTED_PACKS = [1, 3, 3, 6, 4, 1, 1];
const EXPECTED_PRICES = [45, 24, 18, 22, 35, 15, 29];
const FORBIDDEN = new Set(matrix.stage1.orderFieldContract.forbiddenFields);

function keysDeep(v, out, p) {
  if (Array.isArray(v)) v.forEach((x, i) => keysDeep(x, out, `${p}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push({ key: k, at: `${p}.${k}` }); keysDeep(x, out, `${p}.${k}`); }
  return out;
}
function assertNoSecrets(result, label) {
  const keys = keysDeep(result, [], 'result');
  assert.ok(keys.length > 5, `${label}: התשובה ריקה – אין מה לסרוק`);
  // safetyMarginPercent הוא "מרווח ביטחון" של כלל הכמות (quantity_rules – כולם קוראים), ולא רווח
  const bad = keys.filter((k) => FORBIDDEN.has(k.key) || (/cost|profit|margin|priority/i.test(k.key) && k.key !== 'safetyMarginPercent'));
  assert.deepEqual(bad, [], `${label}: שדות אסורים בתשובה`);
}

// =============================================================================================
// חלק 1: בדיקות יחידה (בלי מסד)
// =============================================================================================
describe('3.1 – יחידה: החישוב של פרק 4.4', () => {
  it('טבלת 487 ₪ ל-30 אורחים: 7 שורות, החבילות 1, 3, 3, 6, 4, 1, 1, והסכום מחושב', () => {
    let sum = 0; const packs = [];
    for (const id of SET_IDS) {
      const p = docAt('products/' + id);
      const r = DEMO.docs.find((d) => d.path === 'quantity_rules/' + id).data;
      const q = T.quantityFor(r, 30, p.unitsPerPack, 10);
      packs.push(q.packs);
      sum += PR.unitPrice(p, null).unit * q.packs;
    }
    assert.deepEqual(packs, EXPECTED_PACKS);
    assert.deepEqual(SET_IDS.map((id) => docAt('products/' + id).pricePrivate), EXPECTED_PRICES);
    assert.equal(sum, 48700);
  });
  it('היחידות בטבלה: כוסות יין 66 (30×2×1.1), מפיות 33 (30×1.1), מפה 1 (30÷40), סכו"ם 30 ← 4 חבילות של 8', () => {
    const u = (id) => T.unitsFor(DEMO.docs.find((d) => d.path === 'quantity_rules/' + id).data, 30, 10);
    assert.equal(u('demo-ts-04'), 66);
    assert.equal(u('demo-ts-06'), 33);
    assert.equal(u('demo-ts-01'), 1);
    assert.equal(T.packsFor(u('demo-ts-05'), 8), 4);
  });
  it('שלוש הדוגמאות של טבלה 4.4 ל-10 סועדים: חבילה 1, 2 חבילות ו-2 מפות', () => {
    assert.deepEqual(T.quantityFor({ ruleType: 'per_guest', amount: 1, safetyMarginPercent: 0 }, 10, 10, 10), { units: 10, packs: 1 });
    assert.deepEqual(T.quantityFor({ ruleType: 'per_guest', amount: 2, safetyMarginPercent: 0 }, 10, 12, 10), { units: 20, packs: 2 });
    assert.deepEqual(T.quantityFor({ ruleType: 'per_table', amount: 8, safetyMarginPercent: 0 }, 10, 1, 10), { units: 2, packs: 2 });
    // והשורה הרביעית בטבלה: מרווח 10% לכוסות – עדיין 2 חבילות (22 ÷ 12)
    assert.deepEqual(T.quantityFor({ ruleType: 'per_guest', amount: 2, safetyMarginPercent: 10 }, 10, 12, 0), { units: 22, packs: 2 });
  });
  it('מרווח: ערך בכלל גובר; null ← ברירת המחדל מההגדרות; גם היא חסרה ← 0', () => {
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1, safetyMarginPercent: null }, 30, 10), 33);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1, safetyMarginPercent: 0 }, 30, 10), 30);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1 }, 30, null), 30);
  });
  it('בלי טעויות עיגול של מספרים עשרוניים: 10 × 1.1 = 11 (ולא 12), 100 × 0.33 = 33, 3 × 0.1 = 1 (עיגול למעלה)', () => {
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1.1, safetyMarginPercent: 0 }, 10, 0), 11);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 0.33, safetyMarginPercent: 0 }, 100, 0), 33);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 0.1, safetyMarginPercent: 0 }, 3, 0), 1);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1, safetyMarginPercent: 10 }, 10, 0), 11);
  });
  it('fixed ו-per_table עם מרווח; כלל פגום ← null (לא מנחשים); בלי כלל ← חבילה אחת', () => {
    assert.equal(T.unitsFor({ ruleType: 'fixed', amount: 2, safetyMarginPercent: 0 }, 500, 0), 2);
    assert.equal(T.unitsFor({ ruleType: 'per_table', amount: 10, safetyMarginPercent: 10 }, 20, 0), 3); // 2 שולחנות × 1.1 = 2.2 ← 3
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: -1 }, 10, 0), null);
    assert.equal(T.unitsFor({ ruleType: 'per_person', amount: 1 }, 10, 0), null);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1, safetyMarginPercent: 150 }, 10, 0), null);
    assert.equal(T.unitsFor({ ruleType: 'per_guest', amount: 1 }, 0, 0), null);
    assert.deepEqual(T.quantityFor(null, 30, 12, 10), { units: 12, packs: 1 });
  });
  it('רזרבה (ב4): 10% מ-30 אורחים = 3 צלחות ← חבילה אחת של 10. 31 אורחים ← 4 (עיגול למעלה)', () => {
    assert.equal(T.reserveUnits(30, 10), 3);
    assert.equal(T.packsFor(T.reserveUnits(30, 10), 10), 1);
    assert.equal(T.reserveUnits(31, 10), 4);
    assert.equal(T.reserveUnits(30, 'x'), null);
  });
  it('סכומים: פרטי – כולל מע"מ; סיטונאי – בלי מע"מ, והמע"מ נוסף בסכום (כמו בעגלה)', () => {
    assert.deepEqual(T.totalsOf(48700, false, 18), { subtotalEx: 41271, total: 48700, pricesIncludeVat: true });
    assert.deepEqual(T.totalsOf(35625, true, 18), { subtotalEx: 35625, total: 42038, pricesIncludeVat: false });
  });
  it('cleanRule: קלט תקין נשמר; שדה לא מוכר, סוג לא מוכר, כמות שלילית, 3 ספרות אחרי הנקודה ושולחן לא שלם – נדחים', () => {
    assert.deepEqual(T.cleanRule({ productId: 'p1', ruleType: 'per_guest', amount: 2, safetyMarginPercent: 10 }), { ruleType: 'per_guest', amount: 2, safetyMarginPercent: 10, roundTo: 'pack' });
    assert.deepEqual(T.cleanRule({ productId: 'p1', ruleType: 'per_table', amount: 8 }), { ruleType: 'per_table', amount: 8, safetyMarginPercent: null, roundTo: 'pack' });
    for (const bad of [
      { productId: 'p1', ruleType: 'per_guest', amount: 1, price: 5 },
      { productId: 'p1', ruleType: 'x', amount: 1 },
      { productId: 'p1', ruleType: 'per_guest', amount: -2 },
      { productId: 'p1', ruleType: 'per_guest', amount: 1.234 },
      { productId: 'p1', ruleType: 'per_table', amount: 8.5 },
      { productId: 'p1', ruleType: 'per_guest', amount: 1, safetyMarginPercent: 101 },
      { productId: 'p1', ruleType: 'per_guest', amount: 1, roundTo: 'unit' },
      { productId: '../x', ruleType: 'per_guest', amount: 1 },
    ]) assert.throws(() => T.cleanRule(bad), (e) => e.code === 'invalid-argument', JSON.stringify(bad));
  });
  it('התאמת סוג כלי הגשה: "קערות" ↔ "קערת הגשה" / "קערה עגולה"; "כפות הגשה" ↔ "כף הגשה"; "מגשים" לא ↔ "צלחת"', () => {
    assert.equal(T.matchesType({ name: 'דמו – קערת הגשה 25 ס"מ' }, 'קערות'), true);
    assert.equal(T.matchesType({ name: 'דמו – קערה עגולה 16 ס"מ' }, 'קערות'), true);
    assert.equal(T.matchesType({ name: 'דמו – קערה עגולה 16 ס"מ' }, 'קערות הגשה'), false);
    assert.equal(T.matchesType({ name: 'דמו – קערת הגשה 25 ס"מ' }, 'קערות הגשה'), true);
    assert.equal(T.matchesType({ name: 'כף הגשה' }, 'כפות הגשה'), true);
    assert.equal(T.matchesType({ name: 'כף' }, 'כפות הגשה'), false);
    assert.equal(T.matchesType({ name: 'צלחת לבנה' }, 'מגשים'), false);
    assert.equal(T.matchesType({ name: 'x', keywords: ['מגש'] }, 'מגשים'), true);
    assert.ok(T.typeForms('קערות').includes('קערת'));
    assert.ok(T.typeForms('כפות הגשה').includes('כף'));
  });
  it('נתוני הדמו: 8 סוגי האירועים של פרק 4.2, כל מסמך isDemo, כל שם מוצר והשראה מתחיל ב"דמו –", וכל שדה ברשימת השמות', () => {
    assert.deepEqual(DEMO.docs.filter((d) => d.path.startsWith('event_types/')).map((d) => d.data.name),
      ['שבע ברכות', 'קידוש', 'ברית', 'יום הולדת לבן', 'יום הולדת לבת', 'בר מצווה', 'בת מצווה', 'שבת']);
    const problems = [];
    for (const d of DEMO.docs) {
      if (d.data.isDemo !== true) problems.push(`${d.path}: בלי isDemo`);
      const segs = d.path.split('/');
      const coll = segs.slice(0, -1).map((s, i) => (i % 2 === 1 ? '*' : s)).join('/');
      if (!NAMES.collections.includes(coll)) problems.push(`${d.path}: אוסף לא ברשימה`);
      const allowed = NAMES.seedFields[coll];
      if (!allowed) { problems.push(`${d.path}: אין שדות ב-seedFields`); continue; }
      for (const k of Object.keys(d.data)) if (!allowed.includes(k)) problems.push(`${d.path}: שדה ${k} לא ברשימה`);
      if (/^(products|inspirations)\/[^/]+$/.test(d.path) && !d.data.name.startsWith('דמו –')) problems.push(`${d.path}: שם בלי "דמו –"`);
    }
    assert.deepEqual(problems, []);
    assert.equal(new Set(DEMO.docs.map((d) => d.path)).size, DEMO.docs.length);
    assert.deepEqual(docAt('inspirations/demo-insp-30').items.map((x) => x.productId), SET_IDS);
  });
  it('השרת לא כותב את 487 בקוד: המספר לא מופיע ב-lib/tableSet.js', () => {
    const src = fs.readFileSync(path.join(H.ROOT, 'functions', 'lib', 'tableSet.js'), 'utf8');
    assert.equal(/487|48700/.test(src), false);
  });
});

// =============================================================================================
// חלק 1ב (סבב 2): תקרת הקריאות מהמסד – מסד מדומה שסופר כל קריאה, בתרחיש הגרוע ביותר
// =============================================================================================
// מסד בזיכרון עם אותו ממשק ש-tableSet.js משתמש בו. נספר כמו בחיוב של Firestore: כל מסמך שנקרא = קריאה,
// ושאילתה שמחזירה 0 מסמכים = קריאה אחת.
function fakeDb(data) {
  const stats = { reads: 0 };
  const getPath = (o, f) => f.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  const snap = (p) => ({ id: p.split('/').pop(), ref: { path: p }, exists: data.has(p), data: () => data.get(p), get: (f) => getPath(data.get(p), f) });
  const doc = (p) => ({ path: p, get: async () => { stats.reads++; return snap(p); } });
  const query = (coll, filters, lim) => ({
    where: (f, op, v) => query(coll, [...filters, { f, op, v }], lim),
    limit: (n) => query(coll, filters, n),
    get: async () => {
      let docs = [...data.keys()].filter((p) => p.startsWith(coll + '/') && !p.slice(coll.length + 1).includes('/')).sort();
      docs = docs.filter((p) => filters.every(({ f, op, v }) => {
        const x = getPath(data.get(p), f);
        return op === '==' ? x === v : op === 'array-contains-any' ? Array.isArray(x) && x.some((y) => v.includes(y)) : false;
      }));
      if (lim != null) docs = docs.slice(0, lim);
      stats.reads += Math.max(1, docs.length);
      return { empty: docs.length === 0, size: docs.length, docs: docs.map(snap) };
    },
  });
  return {
    stats,
    doc,
    collection: (c) => query(c, [], null),
    getAll: async (...refs) => { stats.reads += refs.length; return refs.map((r) => snap(r.path)); },
  };
}
// התרחיש הגרוע: 50 מוצרים בלי צבע שנבחר, לכל אחד 15 צבעים שכולם אזלו (← חיפוש חלופות לכולם), בקטגוריה עם
// 40 מוצרים באותו צבע שכל הצבעים שלהם אזלו (← אף חלופה לא נמצאת, והחיפוש לא נעצר מוקדם). קונה סיטונאי.
function worstData() {
  const d = new Map();
  const prod = (id, extra) => d.set('products/' + id, Object.assign({ name: 'דמו – ' + id, categoryId: 'c1', pricePrivate: 10, unitsPerPack: 10, active: true, soldOutAll: false, colorSummary: ['#000000'], keywords: ['קערה', 'הגשה', 'מגש', 'כף'], sortOrder: 1 }, extra));
  const variants = (id, n) => { for (let i = 0; i < n; i++) d.set(`products/${id}/product_variants/v${String(i).padStart(2, '0')}`, { colorName: 'אחר', colorHex: '#000000', soldOut: true }); };
  for (let i = 0; i < 50; i++) { prod('p' + i); variants('p' + i, 15); d.set('quantity_rules/p' + i, { ruleType: 'per_guest', amount: 1, safetyMarginPercent: 0 }); }
  for (let i = 0; i < 40; i++) { prod('alt' + i); variants('alt' + i, 15); }
  return d;
}
const WS_BUYER = { kind: 'wholesale', uid: 'w1', terms: { discountPercent: 0 } };
const SETTINGS = { defaultMarginPercent: 10, vatPct: 18, reserve: { active: true, percentOfGuests: 10, productIds: Array.from({ length: 20 }, (_, i) => 'alt' + i) }, servingTypes: ['קערות הגשה', 'מגשים', 'כפות הגשה', 'קערות', 'מגש', 'כף', 'הגשה', 'קערה'] };

describe('3.1 – יחידה (סבב 2): תקרת הקריאות מהמסד בבקשה אחת', () => {
  const W = T.worstCaseReads();
  it(`הערכת התקרה: buildTableSet עד ${W.buildTableSet} קריאות, suggestExtras עד ${W.suggestExtras} (במקום כ-37,800)`, () => {
    assert.ok(W.buildTableSet <= 900, JSON.stringify(W));
    assert.ok(W.suggestExtras <= 400, JSON.stringify(W));
  });
  it('buildTableSet בתרחיש הגרוע: נספרו קריאות ≤ ההערכה, וחיפוש החלופות נעשה רק ל-3 שורות', async () => {
    const db = fakeDb(worstData());
    const items = Array.from({ length: 50 }, (_, i) => ({ productId: 'p' + i, variantId: null }));
    const r = await T.computeTableSet(db, WS_BUYER, items, 1000, SETTINGS);
    assert.equal(r.lines.length, 50);
    assert.ok(r.lines.every((l) => l.soldOut && Array.isArray(l.alternatives) && l.alternatives.length === 0));
    console.log(`# buildTableSet – קריאות בתרחיש הגרוע (בלי ${W.fixed} הקבועות): ${db.stats.reads}; תקרה: ${W.buildCore}`);
    assert.ok(db.stats.reads <= W.buildCore, `${db.stats.reads} > ${W.buildCore}`);
    assert.ok(db.stats.reads >= W.buildCore - 50, 'התרחיש לא באמת הגרוע – הבדיקה לא מוכיחה כלום');
  });
  it('suggestExtras בתרחיש הגרוע: נספרו קריאות ≤ ההערכה (5 מוצרי רזרבה, 5 סוגים, 3 ניסיונות לסוג)', async () => {
    const items = Array.from({ length: 50 }, (_, i) => ({ productId: 'p' + i, variantId: null }));
    // העריכה עצמה לא מכילה אף סוג (שם ומילים אחרים), כדי שכל הסוגים ייבדקו
    const data = worstData();
    for (let i = 0; i < 50; i++) Object.assign(data.get('products/p' + i), { name: 'דמו – x', keywords: ['x'] });
    const db2 = fakeDb(data);
    const r = await T.suggestExtrasCore(db2, WS_BUYER, { guests: 1000, items }, SETTINGS);
    assert.equal(r.reserve, null); // כל מוצרי הרזרבה אזלו
    assert.deepEqual(r.serving, []);
    console.log(`# suggestExtras – קריאות בתרחיש הגרוע (בלי ${W.fixed} הקבועות): ${db2.stats.reads}; תקרה: ${W.suggestCore}`);
    assert.ok(db2.stats.reads <= W.suggestCore, `${db2.stats.reads} > ${W.suggestCore}`);
  });
  it('יותר מ-50 שורות – נדחה לפני כל קריאה מהמסד', async () => {
    assert.throws(() => T.parseRequest({ guests: 30, items: Array.from({ length: 51 }, (_, i) => ({ productId: 'p' + i })) }), (e) => e.code === 'invalid-argument');
    const db = fakeDb(new Map());
    await assert.rejects(T.computeTableSet(db, WS_BUYER, Array.from({ length: 51 }, (_, i) => ({ productId: 'p' + i, variantId: null })), 30, SETTINGS), (e) => e.code === 'invalid-argument');
    assert.equal(db.stats.reads, 0);
  });
});

// =============================================================================================
// חלק 2: מול האמולטור
// =============================================================================================
const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
const fnUrl = (name) => `http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, error: json && json.error, message: json && json.error && json.error.message, text };
}
const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }];
const INSP = { guests: 30, inspirationId: 'demo-insp-30' };

async function seed(env) {
  await H.seed(env);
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
    b.set(db.doc('customers/c_whl'), { type: 'customer_wholesale', name: 'דמו – סיטונאי', email: 'c_whl@example.invalid', createdVia: 'manager', active: true });
    b.set(db.doc('wholesale_terms/c_whl'), { discountPercent: 0, paymentTerms: 'card', deferredDays: null, maxInstallmentsOverride: null, shippingOverride: null, minOrderAmount: null, active: true });
    b.set(db.doc('wholesale_terms/c_whl/prices/demo-ts-04'), { price: 15 }); // מחיר אישי לכוס היין
    // חלופות לצלחת ההגשה (demo-cat-disposable, זהב-נחושת #B87333): 4 מתאימות, ועוד 3 שלא
    const alt = (id, extra, vextra) => {
      b.set(db.doc('products/' + id), Object.assign({ name: 'דמו – חלופה ' + id, categoryId: 'demo-cat-disposable', pricePrivate: 20, unitsPerPack: 10, active: true, soldOutAll: false, colorSummary: ['#B87333'], sortOrder: 1 }, extra));
      b.set(db.doc(`products/${id}/product_variants/v1`), Object.assign({ colorName: 'זהב-נחושת', colorHex: '#B87333', images: [], soldOut: false }, vextra));
    };
    alt('alt-1', { sortOrder: 1 }); alt('alt-2', { sortOrder: 2 }); alt('alt-3', { sortOrder: 3 }); alt('alt-4', { sortOrder: 4 });
    alt('alt-color', { sortOrder: 0, colorSummary: ['#000000'] }, { colorHex: '#000000', colorName: 'שחור' });
    alt('alt-off', { sortOrder: 0, active: false });
    alt('alt-sold', { sortOrder: 0, soldOutAll: true }, { soldOut: true });
    await b.commit();
  });
}
async function docOf(env, p) {
  let v = null;
  await env.withSecurityRulesDisabled(async (c) => { const s = await c.firestore().doc(p).get(); v = s.exists ? s.data() : null; });
  return v;
}
async function setDoc(env, p, data) { await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(p).set(data, { merge: true }); }); }
// === שלב 3.6ב – התחלה ===
const VL = require('../functions/lib/visitorLimit');
async function callXff(name, xff, data) {
  const r = await fetch(fnUrl(name), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': xff }, body: JSON.stringify({ data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), result: json && json.result, error: json && json.error, message: json && json.error && json.error.message, text };
}
async function usageOf(env) {
  let docs = [];
  await env.withSecurityRulesDisabled(async (c) => { docs = (await c.firestore().collection('ai_usage').get()).docs.map((d) => ({ id: d.id, ...d.data() })); });
  return docs;
}
// התקרה הכללית היא לשעה עגולה – לא מתחילים בדיקה ב-30 השניות האחרונות של שעה
async function awayFromHourEdge() { const left = 3600000 - (Date.now() % 3600000); if (left < 30000) await new Promise((r) => setTimeout(r, left + 1000)); }
// === שלב 3.6ב – סוף ===
async function auditCount(env, action) {
  let n = 0;
  await env.withSecurityRulesDisabled(async (c) => { n = (await c.firestore().collection('audit_log').where('action', '==', action).get()).size; });
  return n;
}

describe('3.1 – אמולטור: buildTableSet, suggestExtras, saveQuantityRule ו-saveEventType', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env;
  before(async () => { env = await H.getEnv(); });
  beforeEach(async () => { await seed(env); });

  it('ל-30 אורחים, השראת הדמו: 7 שורות, החבילות 1, 3, 3, 6, 4, 1, 1, והסה"כ 487 ₪ ללקוח פרטי (וגם לגולש)', async () => {
    for (const uid of ['c_priv', null]) {
      const r = await call('buildTableSet', uid, INSP);
      assert.equal(r.status, 'OK', r.text);
      assert.deepEqual(r.result.lines.map((l) => l.productId), SET_IDS);
      assert.deepEqual(r.result.lines.map((l) => l.packs), EXPECTED_PACKS);
      assert.deepEqual(r.result.lines.map((l) => l.unitPrice), EXPECTED_PRICES);
      assert.equal(r.result.total, 487);
      assert.equal(r.result.pricesIncludeVat, true);
      assert.equal(r.result.omitted, 0);
      assert.equal(r.result.lines.every((l) => l.soldOut === false), true);
    }
  });

  it('2 כוסות שתייה ו-3 מגשים בעגלה: 640 ₪, 9 שורות, דרך getCheckoutQuote הקיים', async () => {
    const set = await call('buildTableSet', null, INSP);
    assert.equal(set.status, 'OK', set.text);
    const items = set.result.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, packs: l.packs }));
    items.push({ productId: 'demo-ts-cup', variantId: 'v1', packs: 2 }, { productId: 'demo-ts-tray', variantId: 'v1', packs: 3 });
    const q = await call('getCheckoutQuote', null, { items, fulfillment: 'delivery', zoneId: 'beit_shemesh' });
    assert.equal(q.status, 'OK', q.text);
    assert.equal(q.result.lines.length, 9);
    assert.equal(q.result.subtotal, 640);
    assert.equal(q.result.shippingFee, 0);
    assert.equal(q.result.total, 640);
    assert.equal(q.result.maxInstallments, 2);
  });

  it('סיטונאי מחובר: המחירים שלו בלי מע"מ, וסכום כולל מע"מ. תנאי קיום: המחיר הסיטונאי קיים במסד', async () => {
    assert.equal((await docOf(env, 'wholesale_prices/demo-ts-02')).price, 18);
    assert.equal((await docOf(env, 'wholesale_terms/c_whl/prices/demo-ts-04')).price, 15);
    const r = await call('buildTableSet', 'c_whl', INSP);
    assert.equal(r.status, 'OK', r.text);
    // 45×0.75=33.75, 24×0.75=18, 18×0.75=13.5, אישי 15, 35×0.75=26.25, 15×0.75=11.25, 29×0.75=21.75
    assert.deepEqual(r.result.lines.map((l) => l.unitPrice), [33.75, 18, 13.5, 15, 26.25, 11.25, 21.75]);
    // 33.75 + 54 + 40.5 + 90 + 105 + 11.25 + 21.75 = 356.25; כולל 18% מע"מ: 420.375 ← 420.38
    assert.equal(r.result.pricesIncludeVat, false);
    assert.equal(r.result.subtotalExVat, 356.25);
    assert.equal(r.result.vatAmount, 64.13);
    assert.equal(r.result.total, 420.38);
    assertNoSecrets(r.result, 'סיטונאי');
  });

  it('עובד, מחובר בלי כרטיס וגולש – לא מקבלים מחיר סיטונאי (גם כשהם "מבקשים" אותו)', async () => {
    const WS = [33.75, 18, 13.5, 15, 26.25, 11.25, 21.75]; // המחיר של הסיטונאי לכל שורה (בדיקה קודמת)
    for (const uid of ['u_emp', 'u_mgr', 'u_out', null]) {
      const r = await call('buildTableSet', uid, Object.assign({ customerType: 'customer_wholesale', isWholesale: true }, INSP));
      assert.equal(r.status, 'OK', `${uid}: ${r.text}`);
      assert.deepEqual(r.result.lines.map((l) => l.unitPrice), EXPECTED_PRICES, String(uid));
      assert.equal(r.result.lines.some((l, i) => l.unitPrice === WS[i] || l.unitPrice === 16.5), false);
      assert.equal(r.result.total, 487);
      assert.equal(r.result.pricesIncludeVat, true);
    }
  });

  it('אין בתשובה עלות, רווח או assistantPriority – סריקה של כל המפתחות (buildTableSet ו-suggestExtras, פרטי וסיטונאי). תנאי קיום: העלות והעדיפות קיימות במסד', async () => {
    const c = await docOf(env, 'product_costs/demo-ts-02');
    assert.ok(c.cost > 0 && c.assistantPriority === 2 && c.marginScore === 3);
    for (const [fn, uid, data] of [['buildTableSet', null, INSP], ['buildTableSet', 'c_priv', INSP], ['buildTableSet', 'c_whl', INSP], ['suggestExtras', null, INSP], ['suggestExtras', 'c_whl', { guests: 30, items: [{ productId: 'demo-ts-02', variantId: 'v1' }] }]]) {
      const r = await call(fn, uid, data);
      assert.equal(r.status, 'OK', r.text);
      assertNoSecrets(r.result, `${fn}/${uid}`);
      assert.equal(r.text.includes(String(c.cost)), false, `${fn}/${uid}: ערך העלות מופיע בתשובה`);
    }
  });

  it('מחיר ששלח הדפדפן – מתעלמים ממנו; שדה לא מוכר נדחה', async () => {
    const items = SET_IDS.map((productId) => ({ productId, variantId: 'v1', price: 0.01, unitPrice: 0.01, lineTotal: 0.01, pricePrivate: 0.01, wholesalePrice: 0.01 }));
    const r = await call('buildTableSet', null, { guests: 30, items, total: 1, subtotal: 1, prices: { 'demo-ts-01': 1 } });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.lines.map((l) => l.unitPrice), EXPECTED_PRICES);
    assert.equal(r.result.total, 487);
    const bad = await call('buildTableSet', null, { guests: 30, items: [{ productId: 'demo-ts-01', variantId: 'v1', packs: 99 }] });
    assert.equal(bad.status, 'INVALID_ARGUMENT');
    const bad2 = await call('buildTableSet', null, Object.assign({ discount: 50 }, INSP));
    assert.equal(bad2.status, 'INVALID_ARGUMENT');
  });

  it('מוצר לא פעיל לא מוחזר (גם לא השם שלו). תנאי קיום: לפני ההשבתה הוא מוחזר', async () => {
    const before0 = await call('buildTableSet', null, INSP);
    assert.ok(before0.result.lines.some((l) => l.productId === 'demo-ts-03'));
    await setDoc(env, 'products/demo-ts-03', { active: false });
    const r = await call('buildTableSet', null, INSP);
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.lines.length, 6);
    assert.equal(r.result.omitted, 1);
    assert.equal(r.text.includes('demo-ts-03'), false);
    assert.equal(r.text.includes('קערה עגולה'), false);
    assert.equal(r.result.total, 487 - 54);
  });

  it('מוצר שאזל: מסומן, לא נכנס לסכום, ומוצעות לו עד 3 חלופות מאותה קטגוריה ובאותו צבע (פעילות ושלא אזלו)', async () => {
    await setDoc(env, 'products/demo-ts-02/product_variants/v1', { soldOut: true });
    const r = await call('buildTableSet', null, INSP);
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.lines.length, 7);
    const l = r.result.lines.find((x) => x.productId === 'demo-ts-02');
    assert.equal(l.soldOut, true);
    assert.deepEqual(l.alternatives.map((a) => a.productId), ['alt-1', 'alt-2', 'alt-3']);
    assert.ok(l.alternatives.every((a) => a.variantId === 'v1' && a.colorName === 'זהב-נחושת'));
    assert.equal(r.result.lines.filter((x) => x.alternatives).length, 1);
    assert.equal(r.result.total, 487 - 72);
    assertNoSecrets(r.result, 'אזל');
  });

  it('רשימת מוצרים בלי צבע: נבחר הצבע הראשון שלא אזל; מוצר בלי כלל ← חבילה אחת', async () => {
    const r = await call('buildTableSet', 'c_priv', { guests: 30, items: [{ productId: 'demo-ts-04' }, { productId: 'demo-ts-tray' }] });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.lines.map((l) => [l.productId, l.variantId, l.packs, l.rule && l.rule.ruleType]), [['demo-ts-04', 'v1', 6, 'per_guest'], ['demo-ts-tray', 'v1', 1, null]]);
    assert.equal(r.result.total, 6 * 22 + 43);
  });

  it('השראה שהסתיימה, שהוסתרה או שלא קיימת – "לא נמצאה" (אותה תשובה); קלט לא תקין נדחה בעברית', async () => {
    assert.equal((await call('buildTableSet', null, INSP)).status, 'OK');
    await setDoc(env, 'inspirations/demo-insp-30', { hidden: true });
    const hid = await call('buildTableSet', null, INSP);
    assert.equal(hid.status, 'NOT_FOUND');
    await setDoc(env, 'inspirations/demo-insp-30', { hidden: false, showUntil: new Date('2026-01-02T00:00:00Z') });
    const ended = await call('buildTableSet', null, INSP);
    assert.equal(ended.status, 'NOT_FOUND');
    assert.equal(ended.message, hid.message);
    assert.equal((await call('buildTableSet', null, { guests: 30, inspirationId: 'nope' })).message, hid.message);
    for (const bad of [{ guests: -1, inspirationId: 'demo-insp-30' }, { guests: '30', inspirationId: 'demo-insp-30' }, { guests: 0, inspirationId: 'demo-insp-30' }, { guests: 1001, inspirationId: 'demo-insp-30' }, { guests: 2.5, inspirationId: 'demo-insp-30' }, { guests: 30 }, { guests: 30, inspirationId: 'demo-insp-30', items: [{ productId: 'demo-ts-01' }] }]) {
      const r = await call('buildTableSet', null, bad);
      assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(bad));
      assert.match(r.message, /[א-ת]/);
    }
  });

  it('suggestExtras ל-30 אורחים: רזרבה של 3 צלחות לבנות = חבילה אחת; בהשראה אין קערת הגשה ואין מגש ← מוצעים שניהם; שום דבר לא מסומן מראש', async () => {
    const r = await call('suggestExtras', null, INSP);
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.preselected, false);
    assert.equal(r.result.reserve.units, 3);
    assert.deepEqual(r.result.reserve.items.map((x) => [x.productId, x.packs, x.unitPrice, x.lineTotal]), [['demo-ts-white-plate', 1, 12, 12]]);
    // הקערה שבהשראה (demo-ts-03, "קערה עגולה 16 ס"מ") היא קערה אישית ולא קערת הגשה, ולכן לא נחשבת
    assert.deepEqual(r.result.serving.map((s) => [s.type, s.productId, s.packs]), [['קערות הגשה', 'demo-ts-serving-bowl', 3], ['מגשים', 'demo-ts-tray', 1]]);
  });

  it('suggestExtras: כשאין קערות בעריכה מוצעות קערות הגשה (לפי כלל הכמות שלהן), וכשיש – לא', async () => {
    const none = await call('suggestExtras', null, { guests: 30, items: [{ productId: 'demo-ts-02', variantId: 'v1' }, { productId: 'demo-ts-04', variantId: 'v1' }] });
    assert.equal(none.status, 'OK', none.text);
    const bowl = none.result.serving.find((s) => s.type === 'קערות הגשה');
    assert.ok(bowl, JSON.stringify(none.result.serving));
    assert.equal(bowl.productId, 'demo-ts-serving-bowl');
    assert.equal(bowl.packs, 3); // קערה לכל 10 אורחים
    // קערה אישית בלבד – עדיין אין קערת הגשה, ולכן היא מוצעת
    const personal = await call('suggestExtras', null, { guests: 30, items: [{ productId: 'demo-ts-03', variantId: 'v1' }] });
    assert.equal(personal.result.serving.find((s) => s.type === 'קערות הגשה').productId, 'demo-ts-serving-bowl');
    const has = await call('suggestExtras', null, { guests: 30, items: [{ productId: 'demo-ts-02', variantId: 'v1' }, { productId: 'demo-ts-serving-bowl', variantId: 'v1' }] });
    assert.equal(has.status, 'OK', has.text);
    assert.equal(has.result.serving.some((s) => s.type === 'קערות הגשה'), false);
    assert.ok(has.result.serving.some((s) => s.type === 'מגשים'));
    // רזרבה כבויה בהגדרות ← אין רזרבה
    await setDoc(env, 'settings/public', { suggestions: { reserve: { active: false } } });
    assert.equal((await call('suggestExtras', null, INSP)).result.reserve, null);
  });

  it('saveQuantityRule: גולש, מחובר בלי תפקיד, עובד מושבת ועובד – נחסמים, והכלל לא משתנה. מנהל מצליח, ונרשם ביומן', async () => {
    const before0 = await docOf(env, 'quantity_rules/demo-ts-04');
    assert.equal(before0.amount, 2); // תנאי קיום: הכלל קיים
    const data = { productId: 'demo-ts-04', ruleType: 'per_guest', amount: 3, safetyMarginPercent: 0 };
    const expect = { null: 'UNAUTHENTICATED', u_out: 'PERMISSION_DENIED', u_off: 'PERMISSION_DENIED', u_emp: 'PERMISSION_DENIED' };
    for (const [uid, st] of Object.entries(expect)) {
      const r = await call('saveQuantityRule', uid === 'null' ? null : uid, data);
      assert.equal(r.status, st, `${uid}: ${r.text}`);
    }
    // גם לקוח (פרטי וסיטונאי) נחסם
    for (const uid of ['c_priv', 'c_whl']) assert.equal((await call('saveQuantityRule', uid, data)).status, 'PERMISSION_DENIED');
    assert.deepEqual(await docOf(env, 'quantity_rules/demo-ts-04'), before0);
    assert.equal(await auditCount(env, 'quantity_rule_update'), 0);
    const ok = await call('saveQuantityRule', 'u_mgr', data);
    assert.equal(ok.status, 'OK', ok.text);
    const after = await docOf(env, 'quantity_rules/demo-ts-04');
    assert.equal(after.amount, 3); assert.equal(after.changedBy, 'u_mgr'); assert.equal(after.isDefault, false); assert.equal(after.isDemo, true);
    assert.equal(await auditCount(env, 'quantity_rule_update'), 1);
    // והחישוב משתמש בכלל החדש: 30 × 3 = 90 ← 8 חבילות של 12
    const r = await call('buildTableSet', null, { guests: 30, items: [{ productId: 'demo-ts-04', variantId: 'v1' }] });
    assert.equal(r.result.lines[0].packs, 8);
    // מוצר שלא קיים וכלל לא תקין – נדחים
    assert.equal((await call('saveQuantityRule', 'u_mgr', { productId: 'nope', ruleType: 'per_guest', amount: 1 })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('saveQuantityRule', 'u_mgr', { productId: 'demo-ts-04', ruleType: 'per_guest', amount: 0 })).status, 'INVALID_ARGUMENT');
  });

  it('saveEventType: עובד וגולש נחסמים; מנהל יוצר סוג חדש ומעדכן קיים, ונרשם ביומן', async () => {
    assert.equal((await call('saveEventType', 'u_emp', { name: 'חינה' })).status, 'PERMISSION_DENIED');
    assert.equal((await call('saveEventType', null, { name: 'חינה' })).status, 'UNAUTHENTICATED');
    assert.equal(await auditCount(env, 'event_type_create'), 0);
    const c = await call('saveEventType', 'u_mgr', { name: 'חינה', order: 9 });
    assert.equal(c.status, 'OK', c.text);
    assert.equal(c.result.created, true);
    const d = await docOf(env, 'event_types/' + c.result.eventTypeId);
    assert.deepEqual([d.name, d.order, d.seasonal, d.isDemo], ['חינה', 9, false, true]);
    const u = await call('saveEventType', 'u_mgr', { eventTypeId: 'kiddush', name: 'קידוש', order: 2, seasonal: false });
    assert.equal(u.status, 'OK', u.text);
    assert.equal(u.result.created, false);
    assert.equal(await auditCount(env, 'event_type_create'), 1);
    assert.equal(await auditCount(env, 'event_type_update'), 1);
    assert.equal((await call('saveEventType', 'u_mgr', { eventTypeId: 'nope', name: 'x' })).status, 'NOT_FOUND');
    assert.equal((await call('saveEventType', 'u_mgr', { name: '' })).status, 'INVALID_ARGUMENT');
  });

  it('הגבלת קצב (סבב 2): עם תקרה של 3 בשעה, הבקשה הרביעית נחסמת – גם לגולש וגם למחובר, buildTableSet ו-suggestExtras יחד. מבקר אחר לא מושפע. תנאי קיום: 3 הראשונות מצליחות', async () => {
    await setDoc(env, 'settings/manager', { limits: { tableSetPerHour: 3 } });
    for (const uid of [null, 'c_priv']) {
      assert.equal((await call('buildTableSet', uid, INSP)).status, 'OK', String(uid));
      assert.equal((await call('suggestExtras', uid, INSP)).status, 'OK', String(uid));
      assert.equal((await call('buildTableSet', uid, INSP)).status, 'OK', String(uid));
      const fourth = await call('buildTableSet', uid, INSP);
      assert.equal(fourth.status, 'RESOURCE_EXHAUSTED', `${uid}: ${fourth.text}`);
      assert.match(fourth.message, /נסו שוב/);
      assert.equal((await call('suggestExtras', uid, INSP)).status, 'RESOURCE_EXHAUSTED');
    }
    // מבקר אחר (עובד מחובר) – המונה שלו נפרד
    assert.equal((await call('buildTableSet', 'u_emp', INSP)).status, 'OK');
    // קלט שגוי לא נספר ולא קורא מהמסד: נדחה לפני הגבלת הקצב
    assert.equal((await call('buildTableSet', 'u_emp', { guests: 0, inspirationId: 'demo-insp-30' })).status, 'INVALID_ARGUMENT');
    // המונה: תקציר בלבד – בלי כתובת IP ובלי uid גלויים
    let docs = [];
    await env.withSecurityRulesDisabled(async (c) => { docs = (await c.firestore().collection('ai_usage').get()).docs.map((d) => ({ id: d.id, ...d.data() })); });
    assert.equal(docs.length, 3);
    assert.deepEqual(docs.map((d) => d.count).sort(), [1, 3, 3]);
    const all = JSON.stringify(docs);
    assert.equal(/127\.0\.0\.1|::1|c_priv|u_emp/.test(all), false, all);
    // חלון שעבר (אחורה בשעה ודקה) ← מתחיל מחדש
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      for (const d of docs) await db.doc('ai_usage/' + d.id).set({ windowStart: d.windowStart - 61 * 60 * 1000 }, { merge: true });
    });
    assert.equal((await call('buildTableSet', 'c_priv', INSP)).status, 'OK');
  });

  it('הגבלת קצב: ברירת המחדל (בלי הגדרה) היא 60 בשעה', async () => {
    assert.equal(T.DEFAULT_PER_HOUR, 60);
    await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc('ai_usage/' + T.rateDocId({ auth: { uid: 'c_priv' } })).set({ kind: 'table_set_rate', windowStart: Date.now(), count: 59 }); });
    assert.equal((await call('buildTableSet', 'c_priv', INSP)).status, 'OK');
    assert.equal((await call('buildTableSet', 'c_priv', INSP)).status, 'RESOURCE_EXHAUSTED');
  });

  // === שלב 3.6ב – התחלה === X-Forwarded-For מזויף נותן "מבקר חדש" בכל בקשה. התקרה הכללית לאתר (limits.tableSetSitePerHour),
  // שלא תלויה ב-IP או ב-uid, עוצרת. buildTableSet ו-suggestExtras נספרים יחד, כמו במגבלה לכל מבקר.
  it('3.6ב: X-Forwarded-For מזויף – התקרה הכללית (3 בשעה בבדיקה) עוצרת את הבקשה הרביעית, גם ב-suggestExtras וגם למחובר. תנאי קיום: כל כתובת קיבלה מונה משלה, והשלוש הראשונות הצליחו', async () => {
    await awayFromHourEdge();
    await setDoc(env, 'settings/manager', { limits: { tableSetSitePerHour: 3 } });
    assert.equal((await callXff('buildTableSet', '10.0.1.1', INSP)).status, 'OK');
    assert.equal((await callXff('suggestExtras', '10.0.1.2', INSP)).status, 'OK');
    assert.equal((await callXff('buildTableSet', '10.0.1.3', INSP)).status, 'OK');
    const visitors = await usageOf(env);
    assert.deepEqual(visitors.map((d) => d.count), [1, 1, 1], 'תנאי קיום: 3 מבקרים שונים – הזיוף עובד מול המגבלה לכל מבקר');
    const fourth = await callXff('buildTableSet', '10.0.1.4', INSP);
    assert.equal(fourth.status, 'RESOURCE_EXHAUSTED', fourth.text);
    assert.equal(fourth.error.details.reason, 'site-rate-limited');
    assert.match(fourth.message, /נסו שוב בעוד \d+ דקות/);
    assert.equal((await callXff('suggestExtras', '10.0.1.5', INSP)).error.details.reason, 'site-rate-limited');
    assert.equal((await call('buildTableSet', 'c_priv', INSP)).error.details.reason, 'site-rate-limited');
    assert.equal((await usageOf(env)).length, 3, 'בקשה חסומה לא נספרת אצל המבקר');
    const site = await docOf(env, 'notifications/sys_sitecap_table_set');
    assert.deepEqual([site.sys, site.name, site.count, site.hourStart % 3600000], ['site_cap', 'table_set', 3, 0]);
    assert.equal(/10\.0\.1\.|c_priv/.test(JSON.stringify(site)), false);
    // שעה עגולה חדשה ← מתחיל מחדש
    await setDoc(env, 'notifications/sys_sitecap_table_set', { hourStart: site.hourStart - 3600000 });
    assert.equal((await callXff('buildTableSet', '10.0.1.6', INSP)).status, 'OK');
  });
  it('3.6ב: ברירת המחדל של התקרה הכללית ל-buildTableSet ו-suggestExtras היא 600 בשעה (בלי הגדרה)', async () => {
    await awayFromHourEdge();
    assert.equal(VL.SITE_DEFAULTS.table_set.def, 600);
    await setDoc(env, 'notifications/sys_sitecap_table_set', { sys: 'site_cap', name: 'table_set', hourStart: VL.hourStartOf(Date.now()), count: 599 });
    assert.equal((await call('suggestExtras', null, INSP)).status, 'OK');
    assert.equal((await call('buildTableSet', 'c_priv', INSP)).error.details.reason, 'site-rate-limited');
  });
  // === שלב 3.6ב – סוף ===
});
