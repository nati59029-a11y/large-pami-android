'use strict';
// שלב 5.4: דוחות מתקדמים (01-תוכנית-שלבים-3-5.md, שלב 5.4, ב16). functions/lib/reportsAdvanced.js, דרך getReports.
// 6 הזמנות דמו קבועות (O1–O6). כל מספר שהדוח מחזיר מושווה למספר שחושב כאן ביד (החשבון כתוב בהערה ליד כל מספר),
// באגורות שלמות ובשעון ישראל. בלי להשתמש בקוד החישוב של השרת.
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים ושהמנהל כן מצליח (תנאי קיום).

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${name}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  const reason = json && json.error && json.error.details ? json.error.details.reason : undefined;
  return { status, reason, result: json && json.result, raw: text };
}

let INP = null;
function inProcess() {
  const A = () => require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!INP) {
    if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
    INP = {
      R: require('../functions/lib/reports'), ADV: require('../functions/lib/reportsAdvanced'), OF: require('../functions/lib/orderFlow'),
      db: () => require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore(),
    };
  }
  if (!A().getApps().length) A().initializeApp();
  return INP;
}
const rq = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@example.invalid' } } : null, data });
async function settle(p) { try { return { ok: true, v: await p }; } catch (e) { return { ok: false, reason: (e && e.details && e.details.reason) || (e && e.code) }; } }
const T = (s) => Date.parse(s);
const NOV = { from: '2026-11-01', to: '2026-11-30' };

// ---------------- הנתונים הקבועים ----------------
// מוצרים (מחיר פרטי כולל מע"מ 18%; סיטונאי בלי מע"מ; עלות בלי מע"מ). השמות מתחילים ב- = + - @ כדי לבדוק את ההגנה ב-CSV.
const PRODUCTS = {
  pA: { name: '=דמו צלחת', categoryId: 'cat_a', price: 100, wprice: 80, cost: 50 },
  pB: { name: '+דמו כוס', categoryId: 'cat_a', price: 50, wprice: 40, cost: 45 }, // עלות גבוהה מהמחיר – רווח שלילי
  pC: { name: '-דמו מפה', categoryId: 'cat_b', price: 300, wprice: 150, cost: 200 },
  pD: { name: '@דמו מפית', categoryId: 'cat_b', price: 90, wprice: 70, cost: null }, // בלי עלות במסד
};
// O1–O6. it: [productId, packs, unitPrice (בבסיס של הלקוח), removed?]
const ORDERS = [
  // O1 – פרטי רשום, כרטיס. 2×100 + 50 = 250; מבצע 10% על pA = 20; 230 + משלוח 50 = 280. חויב 01.11 00:30 בישראל (31.10 22:30 UTC)
  { id: 'O1', uid: 'c_priv', type: 'customer_private', source: 'site', it: [['pA', 2, 100], ['pB', 1, 50]], disc: [['promotion', 'promoA', 20]], ship: 50, total: 280, chargedAt: '2026-10-31T22:30:00.000Z', charged: 280 },
  // O2 – גולש, כרטיס, מהשראה (עיצוב d1 ← insp1). 300 − קופון 30 = 270, איסוף
  { id: 'O2', uid: null, type: 'customer_private', source: 'inspiration', designId: 'd1', it: [['pC', 1, 300]], disc: [['coupon', 'SAVE30', 30]], ship: 0, total: 270, chargedAt: '2026-11-10T08:00:00.000Z', charged: 270 },
  // O3 – פרטי רשום, מרשימה לעגלה. 100 + 2×90 = 280 (שורת pC הורדה). יתרת זיכוי 80 – בכרטיס 200
  { id: 'O3', uid: 'c_priv2', type: 'customer_private', source: 'list', it: [['pA', 1, 100], ['pD', 2, 90], ['pC', 1, 300, true]], disc: [], ship: 0, total: 280, creditUsed: 80, chargedAt: '2026-11-12T08:00:00.000Z', charged: 200 },
  // O4 – סיטונאי בכרטיס, מהעוזר. 5×80 = 400 בלי מע"מ; מבצע 10% = 40; 360 + מע"מ 64.80 = 424.80
  { id: 'O4', uid: 'c_ws', type: 'customer_wholesale', source: 'assistant', it: [['pA', 5, 80]], disc: [['promotion', 'promoA', 40]], ship: 0, total: 424.8, sub: 360, vat: 64.8, chargedAt: '2026-11-15T08:00:00.000Z', charged: 424.8 },
  // O5 – סיטונאי בשוטף, מהשראה בלי עיצוב. 10×40 = 400 + מע"מ 72 = 472. "התקבל תשלום" 30.11 23:59 בישראל (21:59 UTC)
  { id: 'O5', uid: 'c_def', type: 'customer_wholesale', source: 'inspiration', terms: 'deferred', it: [['pB', 10, 40]], disc: [], ship: 0, total: 472, sub: 400, vat: 72, paidMarkedAt: '2026-11-30T21:59:00.000Z', paid: 472 },
  // O6 – פרטי, 2×300 − קופון 30 = 570. חויב 05.11, בוטל וזוכה 06.11 – לא נכנס לדוחות ההזמנות, ונספר כזיכוי במכירות
  { id: 'O6', uid: 'c_priv', type: 'customer_private', source: 'site', status: 'cancelled', it: [['pC', 2, 300]], disc: [['coupon', 'SAVE30', 30]], ship: 0, total: 570, chargedAt: '2026-11-05T08:00:00.000Z', charged: 570, refundedAt: '2026-11-06T08:00:00.000Z', refunded: 570 },
  // סבב 2 – סכום ידני של המנהל (totalOverride), בינואר 2027 (לא משנה את מספרי נובמבר):
  // O7 – פרטי, 2×100 + 50, מבצע 20, משלוח 50. הסכום הידני 330 – **גבוה** מ-230 + 50 = 280
  { id: 'O7', uid: 'c_priv', type: 'customer_private', source: 'site', it: [['pA', 2, 100], ['pB', 1, 50]], disc: [['promotion', 'promoA', 20]], ship: 50, total: 330, override: 330, chargedAt: '2027-01-10T08:00:00.000Z', charged: 330 },
  // O8 – סיטונאי בכרטיס, 5×80 + 2×150 = 700 בלי מע"מ (826 עם מע"מ), איסוף. הסכום הידני 708 – **נמוך** מ-826
  { id: 'O8', uid: 'c_ws', type: 'customer_wholesale', source: 'site', it: [['pA', 5, 80], ['pC', 2, 150]], disc: [], ship: 0, total: 708, sub: 600, vat: 108, override: 708, chargedAt: '2027-01-12T08:00:00.000Z', charged: 708 },
];
// חשבוניות לגיל החוב (נכון ל-15.12.2026)
const INVOICES = [
  ['inv_a', 'c_def', 'tax_invoice', 'open', 236, '2026-12-20'], // עוד 5 ימים ← לא הגיע מועד
  ['inv_j', 'c_def', 'tax_invoice', 'open', 10, '2026-12-15'], // היום בדיוק (0 ימים) ← לא הגיע מועד
  ['inv_b', 'c_def', 'tax_invoice', 'to_collect', 118, '2026-12-01'], // 14 ימים ← 1–30
  ['inv_f', 'c_def', 'credit_invoice', 'open', 500, '2026-11-01'], // חשבונית זיכוי – לא חוב
  ['inv_c', 'c_def2', 'tax_invoice', 'to_collect', 590, '2026-10-01'], // 30+30+15 = 75 ימים ← 61–90
  ['inv_d', 'c_def2', 'tax_invoice', 'to_collect', 59, '2026-08-01'], // 31+30+31+30+14 = 136 ימים ← מעל 90
  ['inv_e', 'c_def2', 'tax_invoice', 'paid', 1000, '2026-09-01'], // שולמה – לא חוב
  ['inv_h', 'c_def3', 'tax_invoice', 'to_collect', 100, '2026-11-15'], // 15+15 = 30 ימים ← 1–30 (הגבול)
  ['inv_i', 'c_def3', 'tax_invoice', 'open', 50, '2026-11-14'], // 31 ימים ← 31–60 (הגבול)
  ['inv_g', 'c_def3', 'tax_invoice', 'open', 25, null], // בלי מועד
];

async function seedAll(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 } });
    b.set(db.doc('categories/cat_a'), { name: 'דמו – כלי הגשה', active: true, isDemo: true });
    b.set(db.doc('categories/cat_b'), { name: 'דמו – טקסטיל', active: true, isDemo: true });
    for (const [id, p] of Object.entries(PRODUCTS)) {
      b.set(db.doc('products/' + id), { name: p.name, categoryId: p.categoryId, pricePrivate: p.price, active: true, isDemo: true });
      if (p.cost !== null) b.set(db.doc('product_costs/' + id), { cost: p.cost });
    }
    b.set(db.doc('promotions/promoA'), { name: 'דמו – 10% על צלחות', kind: 'percent', value: 10, scope: 'product', targetIds: ['pA'], customerTypes: ['customer_private', 'customer_wholesale'], active: true, isDemo: true });
    b.set(db.doc('coupons/SAVE30'), { kind: 'fixed', value: 30, maxUses: 10, usedCount: 2, customerTypes: ['customer_private'], active: true, isDemo: true });
    b.set(db.doc('inspirations/insp1'), { name: 'דמו – השראת חתונה', eventTypeId: 'wedding', active: true, isDemo: true });
    b.set(db.doc('table_designs/d1'), { ownerUid: null, sourceInspirationId: 'insp1', isDemo: true });
    for (const uid of ['c_priv', 'c_priv2']) b.set(db.doc('customers/' + uid), { type: 'customer_private', name: 'דמו – ' + uid, email: uid + '@example.invalid', active: true, isDemo: true });
    for (const uid of ['c_ws', 'c_def', 'c_def2', 'c_def3']) b.set(db.doc('customers/' + uid), { type: 'customer_wholesale', name: 'דמו – ' + uid, companyName: 'דמו – חברה ' + uid, email: uid + '@example.invalid', active: true, isDemo: true });
    for (const uid of ['c_def', 'c_def2', 'c_def3']) b.set(db.doc('wholesale_terms/' + uid), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    for (const o of ORDERS) {
      const ws = o.type === 'customer_wholesale';
      b.set(db.doc('orders/' + o.id), Object.assign({
        orderNumber: 'T-' + o.id, customerUid: o.uid, customerType: o.type, contact: { name: 'דמו', phone: '050-0000000', email: 'demo@example.invalid' },
        status: o.status || 'completed', hold: null, fulfillment: o.ship ? 'delivery' : 'pickup', paymentTerms: o.terms || 'card', source: o.source,
        createdAt: '2026-10-30T08:00:00.000Z', cancelReason: o.status === 'cancelled' ? 'customer_request' : null, isDemo: true,
      }, o.designId ? { designId: o.designId } : {}, o.disc.length ? { discounts: o.disc.map(([source, id, amount]) => ({ source, id, amount })) } : {}, o.creditUsed ? { creditUsed: o.creditUsed } : {}));
      const items = o.it.map(([productId, packs, unit, removed], i) => Object.assign({ itemId: 'i' + (i + 1), productId, variantId: 'v1', packs, unitPrice: unit, lineTotal: unit * packs, priceSource: ws ? 'wholesale' : 'private' }, removed ? { removed: true } : {}));
      b.set(db.doc(`orders/${o.id}/order_pricing/main`), Object.assign({
        vatPercent: 18, pricesIncludeVat: !ws, subtotalExVat: ws ? o.sub : null, vatAmount: ws ? o.vat : null, items,
        subtotal: o.total - o.ship, shippingFee: o.ship, total: o.total, installments: 1, chargedAmount: o.charged || null, chargedAt: o.chargedAt || null, isDemo: true,
      }, o.disc.length ? { discounts: o.disc.map(([source, id, amount]) => ({ source, id, amount })) } : {}, o.creditUsed ? { creditUsed: o.creditUsed } : {},
      o.override ? { totalOverride: o.override, totalSetBy: 'u_mgr' } : {}, o.paidMarkedAt ? { paidMarkedAt: o.paidMarkedAt, paidAmount: o.paid } : {}, o.refundedAt ? { refundedAt: o.refundedAt, refundedAmount: o.refunded } : {}));
      b.set(db.doc(`orders/${o.id}/order_costs/main`), {
        vatPercent: 18, isDemo: true,
        items: items.map((it) => { const c = PRODUCTS[it.productId].cost; return { itemId: it.itemId, productId: it.productId, unitCost: c, totalCost: c === null ? null : c * it.packs }; }),
      });
    }
    for (const [id, uid, docType, st, total, due] of INVOICES) {
      b.set(db.doc('invoices/' + id), Object.assign({ number: id, docType, buyerUid: uid, orderId: null, lines: [], subtotalNet: 0, vat: 0, total, paymentStatus: st, locked: true, isDemo: true }, due ? { dueDate: due } : {}));
    }
    // שיחות עם העוזר: c1 – 01.11 00:10 בישראל (בטווח), c2 – 10.11, c3 – 01.12 00:10 בישראל (מחוץ לטווח)
    b.set(db.doc('ai_conversations/c1'), { startedAt: '2026-10-31T22:10:00.000Z', messages: [{ role: 'customer', text: 'א' }, { role: 'assistant', text: 'ב' }, { role: 'customer', text: 'ג' }], flagged: false, costIls: 0.05 });
    b.set(db.doc('ai_conversations/c2'), { startedAt: '2026-11-10T09:00:00.000Z', messages: [{ role: 'customer', text: 'ד' }, { role: 'assistant', text: 'ה' }], flagged: true, costIls: 0.073 });
    b.set(db.doc('ai_conversations/c3'), { startedAt: '2026-11-30T22:10:00.000Z', messages: [{ role: 'customer', text: 'ו' }], flagged: true, costIls: 1 });
    await b.commit();
  });
}

const ADV_NAMES = ['profit', 'customer_types', 'promotions', 'inspirations', 'tools_usage', 'deferred_aging'];
const inputOf = (report) => (report === 'deferred_aging' ? { report, to: '2026-12-15' } : Object.assign({ report }, NOV));

describe('שלב 5.4 – דוחות מתקדמים (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
    await seedAll(env);
    const { R } = inProcess();
    // ההכנסה היומית (2.4) מהנתונים – כדי להשוות את "מכירות" לדוחות החדשים. 01.12 10:00 UTC ← 31 ימים אחורה (31.10–30.11)
    await R.runDailyIncome(inProcess().db(), T('2026-12-01T10:00:00.000Z'), 31);
  });
  after(async () => {
    inProcess().OF.clock._set();
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  it('רווח לפי מוצר: מחיר אחרי הנחה פחות עלות, בלי מע"מ; רווח שלילי; שורה בלי עלות; שורה שהורדה; שעון ישראל בגבולות הטווח', async () => {
    const { R } = inProcess();
    const r = await R.getReports(rq('u_mgr', Object.assign({ report: 'profit' }, NOV)));
    // חישוב ידני (אגורות). פרטי (סבב 2): סכום המוצרים של ההזמנה אחרי ההנחה ÷ 1.18, מעוגל לאגורה, ומתחלק בין השורות יחסית
    // (השארית הגדולה). המבצע (על pA בלבד) יורד רק משורות pA.
    //  O1: pA 18000, pB 5000 ; 23000/1.18 = 19491.53 ← 19492 ; pA 19492×18000/23000 = 15254.61, pB 4237.39 ← 15254 + 4237 = 19491,
    //      האגורה שנשארה ל-pA (שארית 0.61) ← pA 15255, pB 4237
    //  O2: pC 30000 − 3000 (קופון, על כל השורות) = 27000 ← 2700000/118 = 22881.36 ← 22881
    //  O3: 28000/1.18 = 23728.81 ← 23729 ; pA 23729×10/28 = 8474.64, pD 15254.36 ← 8474 + 15254, האגורה ל-pA ← 8475 ; pD 15254 (בלי עלות) ; pC הורדה – לא נספרת
    //  O4 (סיטונאי, בלי מע"מ): pA 40000 − 4000 = 36000 ; O5: pB 40000 ; O6 – בוטלה וזוכתה, לא נספרת
    //  pA: 15255 + 8475 + 36000 = 59730 ; עלות 5000×2 + 5000 + 5000×5 = 40000 ; רווח 19730 ; 19730/59730 = 33.03%
    //  pB: 4237 + 40000 = 44237 ; עלות 4500 + 45000 = 49500 ; רווח −5263 ; −5263/44237 = −11.897% ← −11.9
    //  pC: 22881 ; עלות 20000 ; רווח 2881 ; 2881/22881 = 12.59%
    //  pD: 15254 ; אין עלות ← רווח לא ידוע
    assert.deepEqual(r.rows.map((x) => [x.productId, x.packs, x.orders, x.revenue, x.revenueWithCost, x.cost, x.profit, x.profitPercent, x.missingCostLines]), [
      ['pA', 8, 3, 597.3, 597.3, 400, 197.3, 33.03, 0],
      ['pC', 1, 1, 228.81, 228.81, 200, 28.81, 12.59, 0],
      ['pB', 11, 2, 442.37, 442.37, 495, -52.63, -11.9, 0],
      ['pD', 2, 1, 152.54, 0, null, null, null, 1],
    ]);
    // סה"כ: הכנסה 59730 + 44237 + 22881 + 15254 = 142102 ; עם עלות 126848 ; עלות 109500 ; רווח 17348 ; 17348/126848 = 13.676% ← 13.68
    // בדיקה: 142102 = סכום המוצרים של O1–O5 בלי מע"מ: 19492 + 22881 + 23729 + 36000 + 40000
    assert.deepEqual(r.totals, { packs: 22, orders: 5, revenue: 1421.02, revenueWithCost: 1268.48, cost: 1095, profit: 173.48, profitPercent: 13.68, missingCostLines: 1, manualTotalOrders: 0 });
    assert.equal(19492 + 22881 + 23729 + 36000 + 40000, 142102);
    assert.equal(r.rows[0].name, '=דמו צלחת');
    assert.equal(r.isDemo, true);
    // שעון ישראל: O1 חויב 31.10 22:30 UTC = 01.11 בישראל ← לא באוקטובר. O5 שולם 30.11 21:59 UTC = 30.11 23:59 בישראל ← לא בדצמבר
    const oct = await R.getReports(rq('u_mgr', { report: 'profit', from: '2026-10-01', to: '2026-10-31' }));
    const dec = await R.getReports(rq('u_mgr', { report: 'profit', from: '2026-12-01', to: '2026-12-31' }));
    assert.deepEqual([oct.rows.length, dec.rows.length, oct.totals.revenue, oct.totals.profit], [0, 0, 0, null]);
    const d1 = await R.getReports(rq('u_mgr', { report: 'profit', from: '2026-11-01', to: '2026-11-01' }));
    assert.deepEqual(d1.rows.map((x) => [x.productId, x.revenue]), [['pA', 152.55], ['pB', 42.37]], 'רק O1');
    const d30 = await R.getReports(rq('u_mgr', { report: 'profit', from: '2026-11-30', to: '2026-11-30' }));
    assert.deepEqual(d30.rows.map((x) => [x.productId, x.revenue, x.profit]), [['pB', 400, -50]], 'רק O5: 40000 − 45000 = −5000');
  });

  it('רווח לפי קטגוריה', async () => {
    const { R } = inProcess();
    const r = await R.getReports(rq('u_mgr', Object.assign({ report: 'profit', groupBy: 'category' }, NOV)));
    // cat_a = pA + pB: הכנסה 59730 + 44237 = 103967 ; עלות 40000 + 49500 = 89500 ; רווח 14467 ; 14467/103967 = 13.915% ← 13.91 ; הזמנות O1, O3, O4, O5
    // cat_b = pC + pD: הכנסה 22881 + 15254 = 38135 ; עם עלות 22881 ; עלות 20000 ; רווח 2881 ; 12.59% ; הזמנות O2, O3
    assert.deepEqual(r.rows.map((x) => [x.categoryId, x.name, x.packs, x.orders, x.revenue, x.revenueWithCost, x.cost, x.profit, x.profitPercent, x.missingCostLines]), [
      ['cat_a', 'דמו – כלי הגשה', 19, 4, 1039.67, 1039.67, 895, 144.67, 13.91, 0],
      ['cat_b', 'דמו – טקסטיל', 3, 2, 381.35, 228.81, 200, 28.81, 12.59, 1],
    ]);
    assert.deepEqual([r.totals.revenue, r.totals.cost, r.totals.profit], [1421.02, 1095, 173.48], 'אותו סה"כ כמו לפי מוצר');
  });

  it('סבב 2 – סכום ידני של המנהל (totalOverride), גבוה ונמוך: ההפרש מתחלק בין השורות, וסכום ההכנסות = סכום ההזמנה בלי משלוח ובלי מע"מ', async () => {
    const { R } = inProcess();
    const r = await R.getReports(rq('u_mgr', { report: 'profit', from: '2027-01-01', to: '2027-01-31' }));
    // O7 (פרטי, גבוה): סכום המוצרים = 330 − 50 משלוח = 280 ← 28000. אחרי המבצע השורות 18000 (pA) ו-5000 (pB) = 23000. ההפרש +5000:
    //   pA 5000×18000/23000 = 3913.04, pB 1086.96 ← 3913 + 1086 = 4999, האגורה ל-pB (שארית 0.96) ← pA 21913, pB 6087 (= 28000)
    //   בלי מע"מ: 28000/1.18 = 23728.81 ← 23729 ; pA 23729×21913/28000 = 18570.48, pB 5158.52 ← 18570 + 5158 = 23728, האגורה ל-pB
    //   (שארית 0.52 > 0.48) ← pA 18570, pB 5159
    // O8 (סיטונאי, נמוך): 708 כולל מע"מ ← 70800/1.18 = 60000 בלי מע"מ. השורות 40000 (pA) ו-30000 (pC) = 70000. ההפרש −10000:
    //   pA 10000×4/7 = 5714.29, pC 4285.71 ← 5714 + 4285 = 9999, האגורה ל-pC (0.71) ← pA −5714, pC −4286 ← pA 34286, pC 25714 (= 60000)
    // pA: 18570 + 34286 = 52856 ; עלות 2×5000 + 5×5000 = 35000 ; רווח 17856 ; 17856/52856 = 33.782% ← 33.78
    // pB: 5159 ; עלות 4500 ; רווח 659 ; 659/5159 = 12.774% ← 12.77
    // pC: 25714 ; עלות 2×20000 = 40000 ; רווח −14286 ; −14286/25714 = −55.56%
    assert.deepEqual(r.rows.map((x) => [x.productId, x.packs, x.revenue, x.cost, x.profit, x.profitPercent, x.manualTotalOrders]), [
      ['pA', 7, 528.56, 350, 178.56, 33.78, 2],
      ['pB', 1, 51.59, 45, 6.59, 12.77, 1],
      ['pC', 2, 257.14, 400, -142.86, -55.56, 1],
    ]);
    // סה"כ ההכנסות = 23729 + 60000 = 83729 = סכום המוצרים של שתי ההזמנות בלי מע"מ (בלי אגורה אבודה)
    assert.deepEqual([r.totals.revenue, r.totals.cost, r.totals.profit, r.totals.manualTotalOrders, r.totals.orders], [837.29, 795, 42.29, 2, 2]);
    // אותו בסיס כמו "סוג לקוח": p.total של שתי ההזמנות (330 + 708)
    const t = await R.getReports(rq('u_mgr', { report: 'customer_types', from: '2027-01-01', to: '2027-01-31' }));
    assert.equal(t.totals.total, 1038);
  });

  it('חלוקת ההנחה בין השורות: מבצע על קטגוריה, מבצע שנמחק (לכל השורות), סכום החלקים שווה להנחה', async () => {
    const { ADV } = inProcess();
    const order = (disc) => ({ pricing: { vatPercent: 18, pricesIncludeVat: false, items: [{ itemId: 'i1', productId: 'pA', packs: 1, lineTotal: 100 }, { itemId: 'i2', productId: 'pC', packs: 1, lineTotal: 300 }], discounts: disc }, costs: null });
    const products = new Map([['pA', { categoryId: 'cat_a' }], ['pC', { categoryId: 'cat_b' }]]);
    const promos = new Map([['pcat', { scope: 'category', targetIds: ['cat_b'] }]]);
    // מבצע על cat_b (רק pC): 30 ← pC 270, pA 100
    assert.deepEqual(ADV._test.netLines(order([{ source: 'promotion', id: 'pcat', amount: 30 }]), products, promos).map((l) => l.netAg), [10000, 27000]);
    // מבצע שלא קיים יותר: 40 לפי היחס 100:300 ← 10 ו-30
    assert.deepEqual(ADV._test.netLines(order([{ source: 'promotion', id: 'gone', amount: 40 }]), products, promos).map((l) => l.netAg), [9000, 27000]);
    // אגורה שלא מתחלקת: 1 אגורה בין 3 שורות שוות ← 1, 0, 0 ; 100 אגורות ← 34, 33, 33
    assert.deepEqual([ADV.splitProportional(1, [5, 5, 5]), ADV.splitProportional(100, [1, 1, 1])], [[1, 0, 0], [34, 33, 33]]);
  });

  it('מכירות לפי סוג לקוח (כולל מע"מ), והתאמה ל"מכירות" של 2.4 ולהכנסה היומית שהאפליקציה רושמת (נטו אחרי הנחה, בלי הזיכוי)', async () => {
    const { R } = inProcess();
    const r = await R.getReports(rq('u_mgr', Object.assign({ report: 'customer_types' }, NOV)));
    // פרטי רשום: O1 280 + O3 280 = 560 ; הנחות 20 ; זיכוי 80 ; שולם 480 ; ממוצע 280 ; 2 לקוחות
    // גולש: O2 270 ; הנחה 30 ; ממוצע 270
    // סיטונאי: O4 424.80 + O5 472 = 896.80 ; הנחה כולל מע"מ ב-O4: 400×1.18 − 360×1.18 = 472 − 424.80 = 47.20 ; ממוצע 448.40 ; 2 לקוחות
    assert.deepEqual(r.rows.map((x) => [x.customerType, x.orders, x.customers, x.total, x.discounts, x.creditUsed, x.paid, x.avgOrder]), [
      ['customer_private', 2, 2, 560, 20, 80, 480, 280],
      ['guest', 1, null, 270, 30, 0, 270, 270],
      ['customer_wholesale', 2, 2, 896.8, 47.2, 0, 896.8, 448.4],
    ]);
    // סה"כ 560 + 270 + 896.80 = 1726.80 ; הנחות 97.20 ; זיכוי 80 ; שולם 1646.80
    assert.deepEqual(r.totals, { orders: 5, total: 1726.8, discounts: 97.2, creditUsed: 80, paid: 1646.8 });
    // "מכירות" (2.4) על אותם נתונים: חיובים 280 + 570 + 270 + 200 + 424.80 + 472 = 2216.80 ; זיכויים 570 ; נטו 1646.80 = "שולם" כאן
    const s = await R.getReports(rq('u_mgr', Object.assign({ report: 'sales' }, NOV)));
    assert.deepEqual([s.totals.charges, s.totals.refunds, s.totals.total], [2216.8, 570, 1646.8]);
    assert.equal(s.totals.total, r.totals.paid);
    // יום עם זיכוי בלבד: 06.11 – נטו שלילי (−570)
    assert.deepEqual(s.rows.find((x) => x.period === '2026-11-06'), { period: '2026-11-06', charges: 0, refunds: 570, total: -570, ordersCount: 0, refundsCount: 1 });
    // 2.6ג: האפליקציה רושמת את site_income_daily.total. אחרי 5.1 הוא נטו אחרי ההנחה, ואחרי 5.3 – בלי החלק ששולם מיתרת זיכוי
    const day = async (d) => (await inProcess().db().doc('site_income_daily/' + d).get()).data();
    const [n1, n12, n15] = await Promise.all([day('2026-11-01'), day('2026-11-12'), day('2026-11-15')]);
    assert.deepEqual([n1.total, n1.discounts], [280, 20], 'O1: 250 − 20 + 50 משלוח');
    assert.deepEqual([n12.total, n12.discounts], [200, undefined], 'O3: 280 − 80 מיתרת זיכוי');
    assert.deepEqual([n15.total, n15.discounts], [424.8, 47.2], 'O4');
  });

  it('ביצועי מבצעים וקופונים', async () => {
    const { R } = inProcess();
    const r = await R.getReports(rq('u_mgr', Object.assign({ report: 'promotions' }, NOV)));
    // promoA: O1 20 + O4 40 בלי מע"מ ← 47.20 = 67.20 ; סכום ההזמנות 280 + 424.80 = 704.80
    // SAVE30: O2 30 (O6 בוטלה – לא נספרת כאן, אבל usedCount = 2 כי שימוש לא חוזר בביטול) ; סכום 270
    assert.deepEqual(r.rows.map((x) => [x.source, x.id, x.name, x.orders, x.discount, x.ordersTotal, x.usedCount, x.maxUses]), [
      ['promotion', 'promoA', 'דמו – 10% על צלחות', 2, 67.2, 704.8, null, null],
      ['coupon', 'SAVE30', 'SAVE30', 1, 30, 270, 2, 10],
    ]);
    assert.deepEqual(r.totals, { discount: 97.2, orders: 3, ordersAll: 5 }, 'אותו סכום הנחות כמו בדוח סוג הלקוח');
  });

  it('השראות שהזמינו מהן, ושימוש ברשימה לעגלה ובעוזר', async () => {
    const { R } = inProcess();
    const i = await R.getReports(rq('u_mgr', Object.assign({ report: 'inspirations' }, NOV)));
    // O2 ← עיצוב d1 ← insp1: 270 ; O5 – מהשראה בלי עיצוב ← "לא מזוהה": 472 ; סה"כ 742
    assert.deepEqual(i.rows.map((x) => [x.inspirationId, x.name, x.orders, x.total]), [['insp1', 'דמו – השראת חתונה', 1, 270], [null, 'השראה לא מזוהה', 1, 472]]);
    assert.deepEqual(i.totals, { orders: 2, total: 742, ordersAll: 5 });
    const t = await R.getReports(rq('u_mgr', Object.assign({ report: 'tools_usage' }, NOV)));
    // אתר: O1 280 (1/5 = 20%) ; צוות: 0 ; השראה: O2 + O5 = 742 (40%) ; רשימה: O3 280 (20%) ; עוזר: O4 424.80 (20%)
    // שיחות: c1 + c2 (c3 – 01.12 בישראל) = 2 ; הודעות לקוח 2 + 1 = 3 ; מסומנות 1 ; עלות 0.05 + 0.073 = 0.123
    assert.deepEqual(t.rows.map((x) => [x.source, x.orders, x.total, x.ordersPercent, x.conversations, x.customerMessages, x.flaggedConversations, x.assistantCostIls]), [
      ['site', 1, 280, 20, null, null, null, null],
      ['staff', 0, 0, 0, null, null, null, null],
      ['inspiration', 2, 742, 40, null, null, null, null],
      ['list', 1, 280, 20, null, null, null, null],
      ['assistant', 1, 424.8, 20, 2, 3, 1, 0.123],
    ]);
    assert.deepEqual([t.totals.orders, t.totals.total, t.listToCartUsageStored], [5, 1726.8, false]);
  });

  it('חובות סיטונאים לפי גיל החוב: גבולות 0/30/31/90 ימים, חשבונית בלי מועד, שעון ישראל, והתאמה ל"שוטף – יתרות" של 2.4', async () => {
    const { R, OF } = inProcess();
    const r = await R.getReports(rq('u_mgr', { report: 'deferred_aging', to: '2026-12-15' }));
    // c_def2: 590 (75 ימים) + 59 (136) = 649 ; c_def: 236 + 10 (לא הגיע) + 118 (14 ימים) = 364 ; c_def3: 100 (30) + 50 (31) + 25 (בלי מועד) = 175
    const cols = ['customerUid', 'invoices', 'notDue', 'd1_30', 'd31_60', 'd61_90', 'd90plus', 'noDueDate', 'total', 'oldestDueDate'];
    assert.deepEqual(r.rows.map((x) => cols.map((k) => x[k])), [
      ['c_def2', 2, 0, 0, 0, 590, 59, 0, 649, '2026-08-01'],
      ['c_def', 3, 246, 118, 0, 0, 0, 0, 364, '2026-12-01'],
      ['c_def3', 3, 0, 100, 50, 0, 0, 25, 175, '2026-11-14'],
    ]);
    // 246 + 218 + 50 + 590 + 59 + 25 = 1188 = 649 + 364 + 175
    assert.deepEqual(r.totals, { invoices: 8, total: 1188, notDue: 246, d1_30: 218, d31_60: 50, d61_90: 590, d90plus: 59, noDueDate: 25 });
    assert.equal(r.asOf, '2026-12-15');
    // אותה יתרה כמו בדוח "שוטף – יתרות" (2.4) לכל לקוח
    const old = await R.getReports(rq('u_mgr', { report: 'deferred' }));
    for (const row of r.rows) assert.equal(old.rows.find((x) => x.customerUid === row.customerUid).openBalance, row.total, row.customerUid);
    // בלי to: היום בשעון ישראל. 15.12 21:59 UTC = 23:59 בישראל ← 15.12 ; 22:00 UTC = 00:00 ב-16.12 ← inv_j (מועד 15.12) עובר ל-1–30
    OF.clock._set(() => T('2026-12-15T21:59:00.000Z'));
    const a = await R.getReports(rq('u_mgr', { report: 'deferred_aging' }));
    OF.clock._set(() => T('2026-12-15T22:00:00.000Z'));
    const b = await R.getReports(rq('u_mgr', { report: 'deferred_aging' }));
    OF.clock._set();
    assert.deepEqual([a.asOf, a.totals.notDue, a.totals.d1_30], ['2026-12-15', 246, 218]);
    // 16.12: inv_j (10, יום אחד) ← 1–30 ; inv_h (100, 31 ימים) ← 31–60. 1–30 = 118 + 10 = 128 ; 31–60 = 50 + 100 = 150
    assert.deepEqual([b.asOf, b.totals.notDue, b.totals.d1_30, b.totals.d31_60], ['2026-12-16', 236, 128, 150]);
  });

  it('CSV: מתחיל ב-BOM (EF BB BF), עברית תקינה, תאים שמתחילים ב- = + - @ מנוטרלים, מספר שלילי נשאר מספר, שורת סה"כ ושורת דמה', async () => {
    const r = await call('getReports', 'u_mgr', Object.assign({ report: 'profit', format: 'csv' }, NOV));
    assert.equal(r.status, 'OK', r.raw);
    const buf = Buffer.from(r.result.csv, 'utf8');
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM');
    const text = buf.subarray(3).toString('utf8');
    const lines = text.split('\r\n');
    assert.equal(lines[0], '"מוצר","מזהה מוצר","חבילות","הזמנות","הכנסה בלי מע""מ (₪)","הכנסה עם עלות ידועה (₪)","עלות בלי מע""מ (₪)","רווח (₪)","רווח (%)","שורות בלי עלות","הזמנות עם סכום ידני"');
    assert.deepEqual(lines.slice(1, 5), [
      '"\'=דמו צלחת","pA",8,3,597.3,597.3,400,197.3,33.03,0,0',
      '"\'-דמו מפה","pC",1,1,228.81,228.81,200,28.81,12.59,0,0',
      '"\'+דמו כוס","pB",11,2,442.37,442.37,495,-52.63,-11.9,0,0',
      '"\'@דמו מפית","pD",2,1,152.54,0,"","","",1,0',
    ]);
    assert.equal(lines[5], '"סה""כ","",22,5,1421.02,1268.48,1095,173.48,13.68,1,0');
    assert.equal(lines[6], '"נתוני בדיקה (דמה) – לא נתוני העסק"');
    assert.deepEqual([lines.length, lines[7]], [8, ''], 'הקובץ נגמר בשורה ריקה');
    assert.equal(r.result.filename, 'report-profit-2026-11-01_2026-11-30.csv');
    // כל ששת הדוחות יוצאים ל-CSV עם BOM, ושורה לכל שורה בדוח + כותרת + סה"כ + דמה
    for (const report of ADV_NAMES) {
      const x = await call('getReports', 'u_mgr', Object.assign(inputOf(report), { format: 'csv' }));
      assert.equal(x.status, 'OK', report + ': ' + x.raw);
      assert.deepEqual([...Buffer.from(x.result.csv, 'utf8').subarray(0, 3)], [0xef, 0xbb, 0xbf], report);
      assert.equal(x.result.csv.trim().split('\r\n').length, 1 + x.result.rows.length + 2, report);
    }
    const cat = await call('getReports', 'u_mgr', Object.assign({ report: 'profit', groupBy: 'category', format: 'csv' }, NOV));
    assert.ok(cat.result.csv.startsWith('﻿"קטגוריה","מזהה קטגוריה"'), cat.result.csv.slice(0, 40));
    assert.equal(cat.result.filename, 'report-profit-category-2026-11-01_2026-11-30.csv');
  });

  it('הרשאות: עובד, עובד מושבת, לקוח וגולש נחסמים בכל הדוחות החדשים; המנהל מצליח (תנאי קיום: יש עלויות במסד)', async () => {
    const costs = await inProcess().db().doc('orders/O1/order_costs/main').get();
    assert.equal(costs.exists && costs.get('items')[0].unitCost, 50, 'תנאי קיום: יש עלויות');
    const ok = await call('getReports', 'u_mgr', Object.assign({ report: 'profit' }, NOV));
    assert.equal(ok.status, 'OK', ok.raw);
    assert.equal(ok.result.totals.profit, 173.48);
    for (const report of ADV_NAMES) {
      const m = await call('getReports', 'u_mgr', inputOf(report));
      assert.equal(m.status, 'OK', report + ': ' + m.raw);
      assert.ok(m.result.rows.length > 0, report + ': יש נתונים');
      for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['u_emp2', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['c_def', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
        for (const format of ['json', 'csv']) {
          const r = await call('getReports', uid, Object.assign(inputOf(report), { format }));
          assert.equal(r.status, st, `${report}/${uid}/${format}: ${r.raw}`);
          assert.ok(!/173\.48|197\.3|1095|1188|1726|cost|profit"/.test(r.raw), 'אין סכומים ועלויות בתשובה שנדחתה: ' + r.raw);
        }
      }
    }
  });

  it('קלט לא תקין נדחה, והדוחות של 2.4 מקבלים את אותו קלט כמו קודם', async () => {
    const { R } = inProcess();
    const bad = async (data) => (await settle(R.getReports(rq('u_mgr', data)))).reason;
    assert.equal(await bad({ report: 'profit', groupBy: 'month', from: '2026-11-01', to: '2026-11-30' }), 'bad-group');
    assert.equal(await bad({ report: 'customer_types', groupBy: 'day', from: '2026-11-01', to: '2026-11-30' }), 'bad-group');
    assert.equal(await bad({ report: 'profit', from: '2026-11-30', to: '2026-11-01' }), 'bad-range');
    assert.equal(await bad({ report: 'profit', from: '2025-01-01', to: '2026-11-30' }), 'bad-range');
    assert.equal(await bad({ report: 'promotions' }), 'bad-range');
    assert.equal(await bad({ report: 'deferred_aging', from: '2026-11-01' }), 'bad-range');
    assert.equal(await bad({ report: 'deferred_aging', to: '2026-13-01' }), 'bad-range');
    assert.equal(await bad({ report: 'profit', limit: 5, from: '2026-11-01', to: '2026-11-30' }), 'bad-limit');
    assert.equal(await bad({ report: 'profit', format: 'xlsx', from: '2026-11-01', to: '2026-11-30' }), 'bad-format');
    assert.equal(await bad({ report: 'profit', costs: true, from: '2026-11-01', to: '2026-11-30' }), 'unknown-field');
    // 2.4: groupBy month עדיין רק ל-sales, וקיבוץ לפי מוצר לא קיים שם
    assert.equal(await bad({ report: 'sales', groupBy: 'product', from: '2026-11-01', to: '2026-11-30' }), 'bad-group');
    const top = await R.getReports(rq('u_mgr', Object.assign({ report: 'top_products' }, NOV)));
    // מוצרים מובילים (2.4, לא השתנה): הכנסה לפני ההנחה, כולל מע"מ. pA: 200 + 100 + 400×1.18 = 772 ; pB: 50 + 400×1.18 = 522 ; pC: 300 ; pD: 180
    assert.deepEqual(top.rows.map((x) => [x.productId, x.packs, x.revenue]), [['pA', 8, 772], ['pB', 11, 522], ['pC', 1, 300], ['pD', 2, 180]]);
  });
});
