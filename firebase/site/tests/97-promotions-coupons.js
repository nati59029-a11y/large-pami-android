'use strict';
// שלב 5.1: מבצעים וקופונים – שרת (01-תוכנית-שלבים-3-5.md, שלב 5.1; ב10, ב11). functions/lib/promotions.js.
// חלק א (נכתב והורץ לפני כל שינוי בקוד): "תמונת מצב" של הזמנות בלי מבצע ובלי קופון – הצעת מחיר, order_pricing,
//   order_costs, החשבונית, חשבונית הזיכוי וההכנסה היומית. הסכומים נשמרו בקובץ fixtures/97-no-discount-golden.json
//   מהקוד שלפני השינוי (קומיט הבסיס), ומאז כל הרצה משווה אליהם. GOLDEN_WRITE=1 כותב את הקובץ מחדש (רק על קוד הבסיס).
// חלק ב: המבצעים והקופונים עצמם. כל סכום צפוי מחושב כאן מחדש, באגורות, בלי להשתמש בקוד של השרת (חשבון בכלי).
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים, ושתפקיד מורשה כן מצליח (תנאי קיום).

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const GOLDEN = path.join(__dirname, 'fixtures', '97-no-discount-golden.json');

// ---- הפעלה בתהליך הבדיקות (firebase-admin מול האמולטור), כמו ב-89 ----
let INP = null;
function inProcess() {
  if (INP) {
    const A = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    if (!A.getApps().length) A.initializeApp();
    return INP;
  }
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  process.env.MAIL_PROVIDER = 'log';
  process.env.PAYMENT_PROVIDER = 'mock';
  if (!process.env.BACKUP_BUCKET) process.env.BACKUP_BUCKET = H.PROJECT_ID;
  require('../functions/index.js');
  const A = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!A.getApps().length) A.initializeApp();
  INP = {
    OM: require('../functions/lib/orderMoney'), OF: require('../functions/lib/orderFlow'), CO: require('../functions/lib/checkout'),
    PM: require('../functions/lib/payMock'), INV: require('../functions/lib/invoices'), REP: require('../functions/lib/reports'),
    PDF: require('../functions/lib/invoicePdf'),
    db: () => require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore(),
  };
  return INP;
}
const rq = (uid, data, ip) => ({ auth: uid ? { uid, token: { email: uid + '@example.invalid' } } : null, data, rawRequest: { ip: ip || '10.0.0.1', headers: {} } });
const codeOf = (e) => (e && e.details && e.details.reason) || (e && e.code) || String(e);
async function settle(p) { try { return { ok: true, v: await p }; } catch (e) { return { ok: false, e, reason: codeOf(e), code: e.code, message: e.message }; } }

const ZONES = [
  { id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false },
  { id: 'jerusalem_area', name: 'ירושלים והסביבה', fee: null, freeFrom: null, manualFee: true, pickupOnly: false },
];
const PRICES = { pA: 100, pB: 50, pC: 30, p33: 33.33, p299: 299, p300: 300, pW: 120 };
async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: type === 'customer_private' ? 'checkout' : 'manager', active: true }, extra));
    cust('c_priv', 'customer_private'); cust('c_priv2', 'customer_private');
    cust('c_whl', 'customer_wholesale'); cust('c_def', 'customer_wholesale'); cust('c_min', 'customer_wholesale');
    b.set(db.doc('wholesale_terms/c_whl'), { discountPercent: 10, paymentTerms: 'card', deferredDays: null, maxInstallmentsOverride: null, shippingOverride: null, minOrderAmount: null, active: true });
    b.set(db.doc('wholesale_terms/c_def'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, maxInstallmentsOverride: 1, shippingOverride: null, minOrderAmount: null, active: true });
    b.set(db.doc('wholesale_terms/c_min'), { discountPercent: 0, paymentTerms: 'card', minOrderAmount: 500, active: true });
    for (const [id, price] of Object.entries(PRICES)) {
      b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: id === 'pW' ? 'cat_b' : 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, deliveryAllowed: true });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
    }
    b.set(db.doc('categories/cat_a'), { name: 'דמו – קטגוריה א', active: true, sortOrder: 1 });
    b.set(db.doc('categories/cat_b'), { name: 'דמו – קטגוריה ב', active: true, sortOrder: 2 });
    b.set(db.doc('wholesale_prices/pA'), { price: 80 }); b.set(db.doc('wholesale_prices/pB'), { price: 40 }); b.set(db.doc('wholesale_prices/pW'), { price: 100 });
    b.set(db.doc('wholesale_terms/c_whl/prices/pA'), { price: 70 });
    b.set(db.doc('product_costs/pA'), { cost: 40 }); b.set(db.doc('product_costs/pB'), { cost: 20 }); b.set(db.doc('product_costs/pW'), { cost: 60 });
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6, interestFree: true }, lead: { minLeadTimeHours: 48 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, customerSession: { loginLinkMinutes: 30 } });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50, loginLinksPerHourPerEmail: 3, loginLinkDailyCap: 20 } });
    await b.commit();
  });
}
async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const setDoc = (env, p, data) => adminDb(env, (db) => db.doc(p).set(data, { merge: true }));
const ITEM = (productId, packs, extra) => Object.assign({ productId, variantId: 'v1', packs }, extra);
let seq = 0;
const ORDER = (items, extra) => Object.assign({
  items, fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' },
  contact: { name: 'דמו – קונה', phone: '050-0000000', email: `buyer97-${++seq}-${Math.random().toString(36).slice(2, 7)}@example.invalid` }, installments: 1, termsAccepted: true,
}, extra);

// ---- זרימה מלאה בתהליך: תשלום (מסגרת) ← "יש הכול" (חיוב + חשבונית) ← ביטול (זיכוי + חשבונית זיכוי) ----
async function pay(orderId) {
  const { CO, db } = inProcess();
  const p = (await db().doc(`orders/${orderId}/order_pricing/main`).get()).data();
  return CO.handlePayment({ provider: 'mock', event: 'authorized', orderId, amount: Math.round(p.total * 100), providerTxId: 'mock_' + orderId.slice(0, 12) + Math.random().toString(36).slice(2, 8), installments: 1, ts: Date.now() });
}
async function chargeAndInvoice(env, orderId) {
  const { OM } = inProcess();
  await setDoc(env, 'orders/' + orderId, { status: 'stock_check' });
  return OM.confirmStock(rq('u_mgr', { orderId }));
}
const invBody = (i) => (i ? { docType: i.docType, number: i.number, lines: i.lines, subtotalNet: i.subtotalNet, vat: i.vat, total: i.total, vatPercent: i.vatPercent, pricesIncludeVat: i.pricesIncludeVat } : null);
const invoicesOf = (env, id) => adminDb(env, async (db) => (await db.collection('invoices').where('orderId', '==', id).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?)?$/;
// מנרמל ערכים שמשתנים מהרצה להרצה (שעות ותאריכים)
function norm(v) {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
  if (typeof v === 'string' && ISO_RE.test(v)) return '<time>';
  return v;
}
const ORDER_KEYS_TO_KEEP = ['status', 'paymentTerms', 'customerType', 'fulfillment', 'zoneId', 'hold', 'source', 'cancelReason', 'paymentStatus', 'deferredDays', 'isDemo'];

describe('שלב 5.1 – חלק א: הזמנות בלי מבצע ובלי קופון – בדיוק אותם סכומים כמו לפני השינוי', () => {
  let env;
  before(async () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('הבדיקות רצות רק בתוך האמולטור');
    env = await H.getEnv();
  });
  beforeEach(async () => { await seed(env); const { OF, PM, OM } = inProcess(); OF.clock._set(); PM._mock.reset(); OM._setInvoiceIssuer(null); });

  it('תמונת מצב: 9 עגלות (פרטי, גולש, סיטונאי בכרטיס, שוטף, מינימום, איסוף, משלוח ידני, סף משלוח חינם) – הצעה, הזמנה, חשבונית, זיכוי והכנסה יומית', async () => {
    const { CO, OM, REP, db } = inProcess();
    const SC = [
      ['g1-guest-delivery', null, [ITEM('pA', 2), ITEM('pB', 1)], {}],
      ['g2-guest-free-300', null, [ITEM('p300', 1)], {}],
      ['g3-guest-299', null, [ITEM('p299', 1)], {}],
      ['g4-guest-pickup-awkward', null, [ITEM('pC', 3), ITEM('p33', 1)], { fulfillment: 'pickup', address: undefined }],
      ['g5-private-manual-zone', 'c_priv', [ITEM('pA', 1), ITEM('pW', 1)], { zoneId: 'jerusalem_area' }],
      ['g6-wholesale-card', 'c_whl', [ITEM('pA', 3), ITEM('pB', 2), ITEM('pC', 1), ITEM('pW', 1)], {}],
      ['g7-wholesale-deferred', 'c_def', [ITEM('pA', 5), ITEM('pB', 1)], { fulfillment: 'pickup', address: undefined }],
      ['g8-wholesale-below-min', 'c_min', [ITEM('pA', 6)], { fulfillment: 'pickup', address: undefined }],
      ['g9-wholesale-installments', 'c_whl', [ITEM('pA', 10)], { installments: 2 }],
    ];
    const out = {};
    for (const [name, uid, items, extra] of SC) {
      const o = ORDER(items, extra);
      if (o.address === undefined) delete o.address;
      const quote = await CO.getCheckoutQuote(rq(uid, { items, fulfillment: o.fulfillment, zoneId: o.zoneId }));
      delete quote.earliestDate;
      const r = await settle(CO.createOrder(rq(uid, o)));
      const entry = { quote: norm(quote) };
      if (!r.ok) entry.createOrderError = r.reason;
      else {
        const id = r.v.orderId;
        const ord = await docOf(env, 'orders/' + id);
        entry.result = { status: r.v.status, total: r.v.total, installments: r.v.installments };
        entry.orderKeys = Object.keys(ord).sort();
        entry.order = norm(Object.fromEntries(ORDER_KEYS_TO_KEEP.filter((k) => k in ord).map((k) => [k, ord[k]])));
        entry.pricing = norm(await docOf(env, `orders/${id}/order_pricing/main`));
        entry.costs = norm(await docOf(env, `orders/${id}/order_costs/main`));
        // זרימת הכסף – רק בהזמנות שאפשר להשלים (בלי משלוח ידני)
        if (name === 'g1-guest-delivery' || name === 'g6-wholesale-card' || name === 'g4-guest-pickup-awkward') {
          const p = await pay(id);
          entry.payment = { code: p.code, status: p.status };
          const c = await chargeAndInvoice(env, id);
          entry.charge = { result: c.result, total: c.total, chargedAmount: c.chargedAmount };
          const cancel = await OM.cancelOrder(rq('u_mgr', { orderId: id, reason: 'customer_request' }));
          entry.cancel = { status: cancel.status, payment: cancel.payment, refundedAmount: cancel.refundedAmount };
        }
        if (name === 'g7-wholesale-deferred') {
          const { INV } = inProcess();
          await INV.issueInvoice(id, 'tax_invoice', {});
          const cancel = await OM.cancelOrder(rq('u_mgr', { orderId: id, reason: 'manager_decision' }));
          entry.cancel = { status: cancel.status, payment: cancel.payment, refundedAmount: cancel.refundedAmount };
        }
        const invs = (await invoicesOf(env, id)).sort((a, b) => a.docType.localeCompare(b.docType));
        if (invs.length) entry.invoices = norm(invs.map(invBody));
        if (entry.cancel || entry.charge) entry.pricingAfter = norm(await docOf(env, `orders/${id}/order_pricing/main`));
      }
      out[name] = entry;
    }
    // הכנסה יומית (היום, שעון ישראל): כל החיובים וכל הזיכויים של התרחישים
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const day = await REP.computeIncomeDay(db(), today);
    out.incomeDay = norm(Object.assign({}, day, { date: '<today>' }));
    if (process.env.GOLDEN_WRITE === '1') {
      fs.writeFileSync(GOLDEN, JSON.stringify(out, null, 1) + '\n');
      console.log('# נכתב קובץ תמונת המצב: ' + GOLDEN);
    }
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'));
    assert.deepEqual(JSON.parse(JSON.stringify(out)), golden);
    // חשבון בכלי (בלי קוד השרת) לתרחיש הראשון – שהקובץ עצמו נכון: 2×100 + 50 = 250, ועוד 50 משלוח = 300
    assert.equal(golden['g1-guest-delivery'].pricing.total, 300);
    const g1 = Object.fromEntries(golden['g1-guest-delivery'].invoices.map((i) => [i.docType, i.total]));
    assert.deepEqual(g1, { tax_invoice_receipt: 300, credit_invoice: -300 });
    console.log(`# תמונת מצב: ${Object.keys(golden).length - 1} תרחישים זהים לקובץ (${path.basename(GOLDEN)}). הכנסה היום: חיובים ${day.charges}, זיכויים ${day.refunds}, נטו ${day.total}`);
  });
});

// =====================================================================================
// חלק ב: מבצעים וקופונים
// =====================================================================================
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${name}`;
async function http(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const json = await r.json().catch(() => null);
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: json && json.error && json.error.details ? json.error.details.reason : undefined, result: json && json.result, message: json && json.error && json.error.message };
}
const PRO = () => require('../functions/lib/promotions');
// חשבון בכלי – אגורות, בלי קוד השרת
const A = (shekels) => Math.round(shekels * 100);
const S = (ag) => Number((ag / 100).toFixed(2));
const addVat = (ex) => Math.round((ex * 118) / 100);
const removeVat = (inc) => Math.round((inc * 100) / 118);
async function mkPromo(env, id, data) { await setDoc(env, 'promotions/' + id, Object.assign({ name: 'דמו – ' + id, targetIds: [], customerTypes: ['customer_private'], validFrom: null, validUntil: null, active: true, isDemo: true }, data)); }
async function mkCoupon(env, code, data) { await setDoc(env, 'coupons/' + code, Object.assign({ validFrom: null, validUntil: null, maxUses: null, usedCount: 0, customerTypes: ['customer_private'], minOrderNet: null, active: true, isDemo: true }, data)); }
const windows = (env) => adminDb(env, async (db) => (await db.collection('notifications').where('sys', '==', 'coupon_window').get()).docs.map((d) => ({ id: d.id, times: d.get('times') })));
function pdfText(buf, name) {
  const { execFileSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pdf97-'));
  const f = path.join(dir, name + '.pdf');
  fs.writeFileSync(f, buf);
  const t = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
  fs.writeFileSync(path.join(dir, name + '.txt'), t);
  return { text: t, file: f };
}

describe('שלב 5.1 – חלק ב: מבצעים וקופונים (אמולטור)', () => {
  let env;
  before(async () => { env = await H.getEnv(); });
  beforeEach(async () => { await seed(env); const { OF, PM, OM } = inProcess(); OF.clock._set(); PM._mock.reset(); OM._setInvoiceIssuer(null); PRO().clock._set(); });
  after(async () => {
    PRO().clock._set();
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ---------------- חישוב טהור (בלי מסד) ----------------
  it('חישוב: מבצע אחד לשורה (הגדול), אחוז ושקלים, מחיר לא יורד מ-0, סוג לקוח ותאריכים; קופון על היתרה בלי משלוח', () => {
    const P = PRO();
    const now = Date.parse('2026-11-10T10:00:00Z');
    const lines = [{ itemId: 'i1', productId: 'pA', unit: 10000, packs: 2, lineTotal: 20000 }, { itemId: 'i2', productId: 'pB', unit: 5000, packs: 1, lineTotal: 5000 }, { itemId: 'i3', productId: 'pC', unit: 3000, packs: 1, lineTotal: 3000 }];
    const products = new Map([['pA', { categoryId: 'cat_a' }], ['pB', { categoryId: 'cat_a' }], ['pC', { categoryId: 'cat_b' }]]);
    const promos = [
      { id: 'site10', active: true, kind: 'percent', value: 10, scope: 'site', targetIds: [], customerTypes: ['customer_private'] },
      { id: 'pA15', active: true, kind: 'fixed', value: 15, scope: 'product', targetIds: ['pA'], customerTypes: ['customer_private'] },
      { id: 'catB200', active: true, kind: 'fixed', value: 200, scope: 'category', targetIds: ['cat_b'], customerTypes: ['customer_private'] }, // יותר מהמחיר – עד 0
      { id: 'old', active: true, kind: 'percent', value: 90, scope: 'site', targetIds: [], customerTypes: ['customer_private'], validUntil: '2026-11-01T00:00:00Z' },
      { id: 'future', active: true, kind: 'percent', value: 90, scope: 'site', targetIds: [], customerTypes: ['customer_private'], validFrom: '2026-12-01T00:00:00Z' },
      { id: 'whl', active: true, kind: 'percent', value: 90, scope: 'site', targetIds: [], customerTypes: ['customer_wholesale'] },
      { id: 'off', active: false, kind: 'percent', value: 90, scope: 'site', targetIds: [], customerTypes: ['customer_private'] },
      { id: 'sitefixed', active: true, kind: 'fixed', value: 90, scope: 'site', targetIds: [], customerTypes: ['customer_private'] }, // לא נתמך – מתעלמים
    ];
    const r = P.computeDiscounts({ lines, products, wholesale: false, vatPct: 18, promotions: promos, coupon: { id: 'C20', kind: 'fixed', value: 20 }, now });
    // pA: max(10% = 10 ₪, 15 ₪) = 15 × 2 = 30. pB: 10% = 5. pC: 200 ₪ על 30 ₪ ← 30 (לא מתחת ל-0). קופון 20 על היתרה 280 − 65 = 215
    assert.deepEqual([...r.perLine.entries()].map(([k, v]) => [k, v.promotionId, v.amount]), [['i1', 'pA15', 3000], ['i2', 'site10', 500], ['i3', 'catB200', 3000]]);
    assert.deepEqual(r.discounts, [{ source: 'promotion', id: 'catB200', amount: 3000 }, { source: 'promotion', id: 'pA15', amount: 3000 }, { source: 'promotion', id: 'site10', amount: 500 }, { source: 'coupon', id: 'C20', amount: 2000 }]);
    assert.equal(r.total, 3000 + 500 + 3000 + 2000);
    // סיטונאי: רק המבצע שלו, מהמחיר שלו (בלי מע"מ); קופון בשקלים – בלי המע"מ (20 ₪ ← 16.95)
    const w = P.computeDiscounts({ lines, products, wholesale: true, vatPct: 18, promotions: promos, coupon: { id: 'C20', kind: 'fixed', value: 20 }, now });
    assert.equal(w.perLine.get('i1').promotionId, 'whl');
    assert.equal(w.perLine.get('i1').amount, 2 * 9000);
    assert.equal(w.couponAmount, Math.min(removeVat(2000), 28000 - 25200));
    // קופון גדול מהיתרה – עד היתרה (לא מתחת ל-0)
    const big = P.computeDiscounts({ lines: [lines[2]], products, wholesale: false, vatPct: 18, promotions: [], coupon: { id: 'BIG', kind: 'fixed', value: 500 }, now });
    assert.equal(big.couponAmount, 3000);
  });

  // ---------------- savePromotion / saveCoupon: מנהל בלבד ----------------
  it('savePromotion ו-saveCoupon: מנהל מצליח (תנאי קיום); עובד, עובד מושבת, לקוח וגולש נחסמים, ושום מסמך לא נוצר; אזהרת רווח לא חוסמת', async () => {
    const P = PRO();
    const promo = { name: 'דמו – חצי מחיר', kind: 'percent', value: 50, scope: 'product', targetIds: ['pA'] };
    const coupon = { code: 'summer10', kind: 'percent', value: 10 };
    for (const uid of ['u_emp', 'u_off', 'c_priv', null]) {
      const a = await settle(P.savePromotion(rq(uid, promo)));
      const b = await settle(P.saveCoupon(rq(uid, coupon)));
      assert.equal(a.ok, false, uid); assert.equal(b.ok, false, uid);
      assert.ok(['permission-denied', 'unauthenticated'].includes(a.code), `${uid}: ${a.code}`);
    }
    assert.equal((await adminDb(env, async (db) => (await db.collection('promotions').get()).size)), 0);
    assert.equal(await docOf(env, 'coupons/SUMMER10'), null);
    // מנהל: 50% על pA (100 ₪ כולל מע"מ ← 84.75 בלי מע"מ, עלות 40): אחרי ההנחה 42.37, רווח 5.6% – מתחת ל-20% ← אזהרה, והמבצע נשמר
    const r = await P.savePromotion(rq('u_mgr', promo));
    assert.equal(r.created, true);
    assert.deepEqual(r.warnings.map((w) => [w.productId, w.customerType]), [['pA', 'customer_private']]);
    const after50 = removeVat(A(100) - A(50));
    assert.equal(r.warnings[0].profitPercent, Math.round(((after50 - A(40)) * 10000) / after50) / 100);
    const saved = await docOf(env, 'promotions/' + r.promotionId);
    assert.deepEqual([saved.kind, saved.value, saved.scope, saved.targetIds, saved.customerTypes, saved.active, saved.isDemo], ['percent', 50, 'product', ['pA'], ['customer_private'], true, true]);
    // 10% – רווח מעל 20% ← בלי אזהרה
    assert.deepEqual((await P.savePromotion(rq('u_mgr', Object.assign({}, promo, { value: 10 })))).warnings, []);
    // הקוד נשמר באותיות גדולות; usedCount מתחיל ב-0, ואי אפשר לקבוע אותו מהקלט
    const c = await P.saveCoupon(rq('u_mgr', coupon));
    assert.deepEqual([c.code, c.created, c.usedCount], ['SUMMER10', true, 0]);
    assert.equal((await settle(P.saveCoupon(rq('u_mgr', Object.assign({}, coupon, { usedCount: 99 }))))).reason, 'unknown-field');
    await setDoc(env, 'coupons/SUMMER10', { usedCount: 3 });
    assert.equal((await P.saveCoupon(rq('u_mgr', Object.assign({}, coupon, { value: 15 })))).usedCount, 3, 'עדכון לא מאפס את usedCount');
    assert.deepEqual((await docOf(env, 'coupons/SUMMER10')).customerTypes, ['customer_private'], 'ברירת המחדל: רק פרטי (ב10)');
    // קלט לא תקין
    assert.equal((await settle(P.savePromotion(rq('u_mgr', { name: 'x', kind: 'fixed', value: 10, scope: 'site' })))).reason, 'site-fixed');
    assert.equal((await settle(P.savePromotion(rq('u_mgr', Object.assign({}, promo, { value: 0 }))))).reason, 'bad-value');
    assert.equal((await settle(P.savePromotion(rq('u_mgr', Object.assign({}, promo, { targetIds: ['nope'] }))))).reason, 'unknown-target');
    assert.equal((await settle(P.saveCoupon(rq('u_mgr', { code: 'א!', kind: 'percent', value: 10 })))).reason, 'bad-code');
    const audit = await adminDb(env, async (db) => (await db.collection('audit_log').where('action', 'in', ['promotion_create', 'coupon_create', 'coupon_update']).get()).docs.map((d) => d.get('action')).sort());
    assert.deepEqual(audit, ['coupon_create', 'coupon_update', 'promotion_create', 'promotion_create']);
  });

  // ---------------- הרשאות קריאה ----------------
  it('הרשאות: עובד, לקוח פרטי, סיטונאי וגולש לא קוראים את coupons (גם לא ברשימה), ומנהל כן; מבצע פעיל – קריא לכולם, כבוי – רק למנהל', async () => {
    const { assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
    await mkCoupon(env, 'SECRET', { kind: 'percent', value: 50 });
    await mkPromo(env, 'on', { kind: 'percent', value: 10, scope: 'site' });
    await mkPromo(env, 'off', { kind: 'percent', value: 10, scope: 'site', active: false });
    const ctx = (uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext()).firestore();
    assert.ok(await docOf(env, 'coupons/SECRET'), 'תנאי קיום');
    await assertSucceeds(ctx('u_mgr').doc('coupons/SECRET').get());
    await assertSucceeds(ctx('u_mgr').collection('coupons').get());
    await assertSucceeds(ctx('u_mgr').doc('promotions/off').get());
    for (const uid of ['u_emp', 'c_priv', 'c_whl', null]) {
      await assertFails(ctx(uid).doc('coupons/SECRET').get());
      await assertFails(ctx(uid).collection('coupons').get());
      await assertFails(ctx(uid).collection('coupons').where('active', '==', true).get());
      await assertSucceeds(ctx(uid).doc('promotions/on').get());
      await assertSucceeds(ctx(uid).collection('promotions').where('active', '==', true).get());
      await assertFails(ctx(uid).doc('promotions/off').get());
      await assertFails(ctx(uid).doc('coupons/SECRET').update({ usedCount: 0 }));
    }
    // גם מנהל לא כותב ישירות (רק דרך השרת)
    await assertFails(ctx('u_mgr').doc('coupons/SECRET').update({ usedCount: 0 }));
    await assertFails(ctx('u_mgr').doc('promotions/on').update({ value: 99 }));
  });

  // ---------------- מחיר מהדפדפן ----------------
  it('מחיר מהדפדפן: הנחה, מחיר מבצע או סכום קופון שהדפדפן שולח – מתעלמים; ההזמנה והתשלום בסכום של השרת (דרך האמולטור)', async () => {
    await mkPromo(env, 'site10', { kind: 'percent', value: 10, scope: 'site' });
    await mkCoupon(env, 'TEN', { kind: 'fixed', value: 10 });
    const items = [ITEM('pA', 2, { discount: 200, salePrice: 1, promotionPrice: 0.01, promotionId: 'free', unitPrice: 0.01, lineTotal: 0.02 })];
    const forged = { discounts: [{ source: 'coupon', id: 'TEN', amount: 999 }], discountTotal: 999, couponDiscount: 999, couponAmount: 999, couponValue: 999, total: 1, subtotal: 1 };
    // חשבון בכלי: 2 × 100 = 200; מבצע 10% ← 20; קופון 10 על היתרה 180 ← 170; משלוח 50 (170 < 300) ← 220
    const expected = A(200) - A(20) - A(10) + A(50);
    const q = await http('getCheckoutQuote', null, Object.assign({ items, fulfillment: 'delivery', zoneId: 'beit_shemesh', couponCode: 'ten' }, forged));
    assert.equal(q.status, 'OK', JSON.stringify(q));
    assert.equal(A(q.result.total), expected);
    assert.deepEqual(q.result.discounts.map((d) => [d.source, d.id, d.amount]), [['promotion', 'site10', 20], ['coupon', 'TEN', 10]]);
    const o = await http('createOrder', null, ORDER(items, Object.assign({ couponCode: 'TEN' }, forged)));
    assert.equal(o.status, 'OK', JSON.stringify(o));
    assert.equal(A(o.result.total), expected);
    const pr = await docOf(env, `orders/${o.result.orderId}/order_pricing/main`);
    assert.equal(A(pr.total), expected);
    assert.deepEqual(pr.items.map((x) => [x.unitPrice, x.lineTotal]), [[100, 200]], 'מחיר השורה מהמסד');
    // תשלום בסכום של הדפדפן – נדחה; בסכום של השרת – מתקבל
    const { CO } = inProcess();
    const low = await CO.handlePayment({ provider: 'mock', event: 'authorized', orderId: o.result.orderId, amount: 1, providerTxId: 'mock_forged0001', installments: 1, ts: Date.now() });
    assert.equal(low.error, 'amount-mismatch');
    assert.equal((await pay(o.result.orderId)).status, 'received');
    assert.equal((await docOf(env, 'coupons/TEN')).usedCount, 1);
  });

  // ---------------- ניחוש קודים ----------------
  it('ניחוש קודים: 5 קודים שגויים בשעה ← השישי נחסם, וגם קוד נכון נדחה; מכשיר אחר לא מושפע; אחרי שעה – הקוד הנכון עובד', async () => {
    const { CO } = inProcess();
    await mkCoupon(env, 'RIGHT', { kind: 'percent', value: 10 });
    const quote = (uid, code, ip) => settle(CO.getCheckoutQuote(rq(uid, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: code }, ip)));
    // תנאי קיום: הקוד הנכון עובד
    assert.equal((await quote('c_priv2', 'RIGHT')).ok, true);
    const wrong = [];
    for (let i = 1; i <= 5; i++) wrong.push((await quote('c_priv', 'WRONG' + i)).reason);
    assert.deepEqual(wrong, Array(5).fill('coupon-invalid'));
    const sixth = await quote('c_priv', 'WRONG6');
    assert.equal(sixth.reason, 'coupon-rate-limit');
    assert.equal(sixth.code, 'resource-exhausted');
    const right = await quote('c_priv', 'RIGHT');
    assert.equal(right.reason, 'coupon-rate-limit', 'קוד נכון אחרי חסימה – נדחה');
    assert.match(right.message, /בעוד \d+ דקות/);
    // גם ביצירת ההזמנה (createOrder) – אותה חסימה, ולא נוצרת הזמנה
    const blockedOrder = await settle(CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { couponCode: 'RIGHT' }))));
    assert.equal(blockedOrder.reason, 'coupon-rate-limit');
    // מכשיר אחר (גולש מ-IP אחר, ולקוח אחר) – לא חסום; בלי קוד – ההצעה עובדת גם לחסום
    assert.equal((await quote(null, 'RIGHT', '10.9.9.9')).ok, true);
    assert.equal((await quote('c_priv2', 'RIGHT')).ok, true);
    assert.equal((await settle(CO.getCheckoutQuote(rq('c_priv', { items: [ITEM('pA', 1)], fulfillment: 'pickup' })))).ok, true);
    // אצל c_priv נשמרו 5 ניסיונות בלבד (החסומים לא נספרים). כל ניסיון נספר, גם נכון: c_priv2 – 2, הגולש – 1. אין IP או uid גלויים
    const all = await windows(env);
    assert.deepEqual(all.map((x) => x.times.length).sort(), [1, 2, 5]);
    const w = all.filter((x) => x.times.length === 5);
    assert.ok(!JSON.stringify(all).includes('c_priv') && !JSON.stringify(all).includes('10.9.9.9') && all.every((x) => /^sys_couponwin_[0-9a-f]{24}$/.test(x.id)));
    // "עוד שעה": מזיזים את הניסיונות 61 דקות אחורה (שקול להזזת השעון קדימה)
    await setDoc(env, 'notifications/' + w[0].id, { times: w[0].times.map((t) => t - 61 * 60000) });
    const later = await quote('c_priv', 'RIGHT');
    assert.equal(later.ok, true, later.reason);
    assert.equal(A(later.v.total), A(100) - A(10));
    // הגדרה של המנהל: limits.couponAttemptsPerHour = 2 ← השלישי נחסם (גולש, IP חדש)
    await setDoc(env, 'settings/manager', { limits: { couponAttemptsPerHour: 2 } });
    assert.deepEqual([(await quote(null, 'X1', '10.1.1.1')).reason, (await quote(null, 'X2', '10.1.1.1')).reason, (await quote(null, 'RIGHT', '10.1.1.1')).reason], ['coupon-invalid', 'coupon-invalid', 'coupon-rate-limit']);
  });

  // ---------------- סבב 2: ניחוש במקביל, הודעה אחידה, כותרות מזויפות ----------------
  it('ניחוש במקביל: 40 בקשות בבת אחת מאותו מכשיר (39 שגויות ואחת נכונה) – לכל היותר 5 מקבלות תשובה, והקוד הנכון לא מתגלה אחרי החסימה', async () => {
    const { CO } = inProcess();
    await mkCoupon(env, 'RIGHT', { kind: 'percent', value: 10 });
    assert.equal((await settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: 'RIGHT' }, '10.7.7.1')))).ok, true, 'תנאי קיום: הקוד הנכון עובד');
    const codes = Array.from({ length: 40 }, (_, i) => (i === 30 ? 'RIGHT' : 'GUESS' + i));
    const rs = await Promise.all(codes.map((c) => settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: c }, '10.7.7.7')))));
    const answered = rs.filter((r) => r.ok || r.reason !== 'coupon-rate-limit');
    assert.ok(answered.length <= 5, `קיבלו תשובה: ${answered.length}`);
    assert.ok(rs.every((r) => r.ok || ['coupon-invalid', 'coupon-rate-limit'].includes(r.reason)), JSON.stringify(rs.map((r) => r.reason)));
    const w = (await windows(env)).find((x) => x.times.length === 5);
    assert.ok(w, 'בחלון של המכשיר נרשמו בדיוק 5 ניסיונות');
    // אחרי החסימה – גם הקוד הנכון נדחה, בלי לגלות אם הוא קיים
    const after = await settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: 'RIGHT' }, '10.7.7.7')));
    assert.equal(after.reason, 'coupon-rate-limit');
    console.log(`# 40 במקביל: ${answered.length} קיבלו תשובה (${answered.filter((r) => r.ok).length} עם הנחה), ${40 - answered.length} נחסמו`);
  });

  it('הודעה אחידה: קוד שלא קיים, כבוי, שפג או שעוד לא התחיל – אותה סיבה ואותה הודעה בדיוק', async () => {
    const { CO } = inProcess();
    await mkCoupon(env, 'OLD', { kind: 'percent', value: 5, validUntil: '2020-01-01T00:00:00.000Z' });
    await mkCoupon(env, 'SOON', { kind: 'percent', value: 5, validFrom: '2099-01-01T00:00:00.000Z' });
    await mkCoupon(env, 'OFF', { kind: 'percent', value: 5, active: false });
    const out = [];
    for (const [i, c] of ['NOPE', 'OFF', 'OLD', 'SOON'].entries()) {
      const r = await settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: c }, '10.8.0.' + i)));
      out.push([r.code, r.reason, r.message, JSON.stringify(r.e && r.e.details)]);
    }
    assert.equal(new Set(out.map((x) => JSON.stringify(x))).size, 1, JSON.stringify(out));
    assert.deepEqual(out[0].slice(0, 3), ['failed-precondition', 'coupon-invalid', 'קוד הקופון לא תקף. בדקו שהוא הוקלד נכון']);
  });

  it('כותרות מזויפות: x-forwarded-for שהדפדפן שולח לא נותן חלון חדש – בלי IP הכול נספר יחד ("unknown"), ועם IP – לפי ה-IP בלבד', async () => {
    const { CO } = inProcess();
    const req = (ip, xff, code) => ({ auth: null, data: { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: code }, rawRequest: { ip, headers: { 'x-forwarded-for': xff } } });
    const noIp = [];
    for (let i = 1; i <= 6; i++) noIp.push((await settle(CO.getCheckoutQuote(req(undefined, `203.0.113.${i}`, 'FAKE' + i)))).reason);
    assert.deepEqual(noIp, ['coupon-invalid', 'coupon-invalid', 'coupon-invalid', 'coupon-invalid', 'coupon-invalid', 'coupon-rate-limit']);
    const sameIp = [];
    for (let i = 1; i <= 6; i++) sameIp.push((await settle(CO.getCheckoutQuote(req('10.6.6.6', `198.51.100.${i}, 10.0.0.${i}`, 'FAKE' + i)))).reason);
    assert.deepEqual(sameIp, ['coupon-invalid', 'coupon-invalid', 'coupon-invalid', 'coupon-invalid', 'coupon-invalid', 'coupon-rate-limit']);
    const P = PRO();
    assert.equal(P.deviceKey({ rawRequest: { headers: { 'x-forwarded-for': '1.2.3.4' } } }), 'ip:unknown');
    assert.equal(P.deviceKey({ rawRequest: { ip: '10.6.6.6', headers: { 'x-forwarded-for': '1.2.3.4' } } }), 'ip:10.6.6.6');
  });

  // === שלב 3.6ב – התחלה === תקרה כללית לאתר על ניסיונות קופון שגויים (limits.couponInvalidSitePerHour), לשעה עגולה,
  // בלי קשר ל-IP או ל-uid – כי rawRequest.ip ניתן לזיוף. כל IP כאן הוא "מכשיר חדש", כמו אצל תוקף שמזייף X-Forwarded-For.
  const siteDoc = () => docOf(env, 'notifications/sys_sitecap_coupon_invalid');
  const guessAlerts = () => adminDb(env, async (db) => (await db.collection('notifications').where('alertType', '==', 'coupon_guessing').get()).docs.map((d) => d.data()).filter((d) => d.channel === 'site'));
  it('3.6ב: תקרה כללית לשגויים (3 בבדיקה): הרביעי – מכל IP ומכל משתמש – נחסם עד סוף השעה, בהודעה אחידה; קוד נכון לא נספר; התראת אבטחה אחת למנהל; בשעה הבאה – עובד', async () => {
    const { CO } = inProcess();
    const T0 = Date.parse('2026-11-02T10:20:00.000Z');
    PRO().clock._set(() => T0);
    await mkCoupon(env, 'RIGHT', { kind: 'percent', value: 10 });
    await setDoc(env, 'settings/manager', { limits: { couponInvalidSitePerHour: 3 } });
    const quote = (uid, code, ip) => settle(CO.getCheckoutQuote(rq(uid, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: code }, ip)));
    // תנאי קיום: קוד נכון עובד, ו-5 קודים נכונים מ-5 מכשירים לא ממלאים את התקרה (3) – הם לא נספרים כשגויים
    for (let i = 1; i <= 5; i++) assert.equal((await quote(null, 'RIGHT', '10.20.0.' + i)).ok, true, 'נכון ' + i);
    assert.equal((await siteDoc()).count, 0);
    const wrong = [];
    for (let i = 1; i <= 3; i++) wrong.push((await quote(null, 'GUESS' + i, '10.21.0.' + i)).reason);
    assert.deepEqual(wrong, ['coupon-invalid', 'coupon-invalid', 'coupon-invalid']);
    // הרביעי – מכשיר חדש, ואחר כך הקוד הנכון ממכשיר חדש ומלקוח מחובר: כולם נחסמים, באותה סיבה ובאותו נוסח כמו חסימת מכשיר
    const blocked = [await quote(null, 'GUESS4', '10.21.0.4'), await quote(null, 'RIGHT', '10.21.0.5'), await quote('c_priv2', 'RIGHT')];
    for (const r of blocked) {
      assert.deepEqual([r.code, r.reason], ['resource-exhausted', 'coupon-rate-limit'], JSON.stringify(r.reason));
      assert.equal(r.message, 'יותר מדי ניסיונות עם קוד קופון. אפשר לנסות שוב בעוד 40 דקות');
    }
    // עד סוף השעה (10:59) – עדיין חסום. בלי קוד – הקופה עובדת
    PRO().clock._set(() => T0 + 39 * 60000);
    assert.equal((await quote(null, 'RIGHT', '10.21.0.6')).reason, 'coupon-rate-limit');
    assert.equal((await settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup' }, '10.21.0.6')))).ok, true);
    // התראת אבטחה – אחת בלבד בשעה, למנהל, בלי IP ובלי קודים
    const al = await guessAlerts();
    assert.equal(al.length, 1, JSON.stringify(al));
    assert.deepEqual([al[0].kind, al[0].to, al[0].channel], ['security_alert', 'manager', 'site']);
    assert.equal(/10\.2|GUESS|RIGHT/.test(JSON.stringify(al)), false);
    const sd = await siteDoc();
    assert.deepEqual([sd.count, sd.hourStart, sd.alertedHourStart], [3, Date.parse('2026-11-02T10:00:00.000Z'), Date.parse('2026-11-02T10:00:00.000Z')]);
    assert.equal(/10\.2|c_priv/.test(JSON.stringify(sd)), false);
    // שעה עגולה חדשה (11:00) – הקוד הנכון עובד שוב
    PRO().clock._set(() => Date.parse('2026-11-02T11:00:30.000Z'));
    const later = await quote(null, 'RIGHT', '10.21.0.7');
    assert.equal(later.ok, true, later.reason);
    assert.equal(A(later.v.total), A(100) - A(10));
  });
  it('3.6ב: 20 ניחושים במקביל מ-20 "מכשירים" שונים, עם תקרה כללית של 5 – לכל היותר 5 מקבלים "קוד לא תקף", וכל השאר נחסמים', async () => {
    const { CO } = inProcess();
    PRO().clock._set(() => Date.parse('2026-11-02T12:10:00.000Z'));
    await mkCoupon(env, 'RIGHT', { kind: 'percent', value: 10 });
    await setDoc(env, 'settings/manager', { limits: { couponInvalidSitePerHour: 5 } });
    const rs = await Promise.all(Array.from({ length: 20 }, (_, i) => settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: 'PAR' + i }, '10.30.0.' + i)))));
    const invalid = rs.filter((r) => r.reason === 'coupon-invalid').length;
    assert.ok(invalid <= 5 && invalid >= 1, `קוד לא תקף: ${invalid}`);
    assert.ok(rs.every((r) => ['coupon-invalid', 'coupon-rate-limit'].includes(r.reason)), JSON.stringify(rs.map((r) => r.reason)));
    assert.ok((await siteDoc()).count <= 5);
    assert.equal((await settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: 'RIGHT' }, '10.30.1.1')))).reason, invalid === 5 ? 'coupon-rate-limit' : undefined);
    console.log(`# 3.6ב: 20 במקביל עם תקרה כללית 5: ${invalid} קיבלו "קוד לא תקף", ${20 - invalid} נחסמו`);
  });
  it('3.6ב: זיהוי המבקר – עוזר משותף אחד לשלושת המקומות; הרשומה האחרונה ב-X-Forwarded-For מחושבת אבל לא משמשת לזיהוי; ברירת המחדל לשגויים – 100 בשעה', () => {
    const VL = require('../functions/lib/visitorLimit');
    const L = require('../functions/lib/listToCart');
    const T = require('../functions/lib/tableSet');
    assert.equal(PRO().deviceKey, VL.visitorKey);
    assert.equal(VL.SITE_DEFAULTS.coupon_invalid.def, 100);
    const r = { rawRequest: { ip: '198.51.100.9', headers: { 'x-forwarded-for': '198.51.100.9, 203.0.113.7' } } };
    assert.equal(VL.visitorKey(r), 'ip:198.51.100.9');
    assert.equal(VL.lastForwardedIp(r), '203.0.113.7');
    assert.equal(VL.lastForwardedIp({ rawRequest: { headers: { 'x-forwarded-for': 'abc<script>' } } }), null);
    assert.equal(VL.visitorKey({ auth: { uid: 'c1' }, rawRequest: r.rawRequest }), 'u:c1');
    assert.equal(VL.visitorKey({ rawRequest: { socket: { remoteAddress: '::1' }, headers: {} } }), 'ip:::1');
    // אותם מזהי מונים כמו לפני 3.6ב (תאימות למונים קיימים)
    const crypto = require('node:crypto');
    assert.equal(T.rateDocId(r), 'rate_table_set_' + crypto.createHash('sha256').update('ip:198.51.100.9').digest('hex').slice(0, 32));
    assert.equal(L.rateIds(r).hour, 'rate_list_to_cart_h_' + crypto.createHash('sha256').update('list_to_cart|ip:198.51.100.9').digest('hex').slice(0, 32));
  });
  // === שלב 3.6ב – סוף ===

  // === שלב 5.6א – התחלה === התראת coupon_guessing רק כשהתקרה מלאה בפועל: קוד נכון שתופס את המקום האחרון לא מתריע
  it('5.6א: התראת ניחוש קופונים רק כשהתקרה הכללית מלאה בפועל – קוד נכון במקום האחרון לא מתריע; השגוי שממלא אותה מתריע פעם אחת', async () => {
    const { CO } = inProcess();
    PRO().clock._set(() => Date.parse('2026-11-02T13:10:00.000Z'));
    await mkCoupon(env, 'RIGHT', { kind: 'percent', value: 10 });
    await setDoc(env, 'settings/manager', { limits: { couponInvalidSitePerHour: 3 } });
    const quote = (code, ip) => settle(CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 1)], fulfillment: 'pickup', couponCode: code }, ip)));
    assert.deepEqual([(await quote('G1', '10.40.0.1')).reason, (await quote('G2', '10.40.0.2')).reason], ['coupon-invalid', 'coupon-invalid']);
    // שני שגויים מתוך 3. קוד נכון תופס את המקום השלישי לרגע ומשחרר אותו – אסור שתישלח התראה
    for (let i = 1; i <= 3; i++) assert.equal((await quote('RIGHT', '10.40.1.' + i)).ok, true, 'נכון ' + i);
    assert.equal((await guessAlerts()).length, 0, 'התראה לפני שהתקרה מלאה');
    assert.equal((await siteDoc()).count, 2);
    // השגוי השלישי ממלא את התקרה ← התראה אחת
    assert.equal((await quote('G3', '10.40.0.3')).reason, 'coupon-invalid');
    assert.equal((await guessAlerts()).length, 1);
    // ניסיונות שנחסמים אחרי זה לא שולחים עוד התראה באותה שעה
    for (let i = 4; i <= 6; i++) assert.equal((await quote('G' + i, '10.40.0.' + i)).reason, 'coupon-rate-limit');
    assert.equal((await guessAlerts()).length, 1);
    const sd = await siteDoc();
    assert.deepEqual([sd.count, sd.alertedHourStart], [3, Date.parse('2026-11-02T13:00:00.000Z')]);
  });
  // === שלב 5.6א – סוף ===

  // ---------------- maxUses = 1 במקביל ----------------
  it('maxUses=1: שתי הזמנות בכרטיס במקביל (Promise.all) – רק אחת מתקבלת עם הקופון; השנייה מבוטלת והמסגרת שלה משוחררת; הזמנה שלישית מקבלת הודעה לפני התשלום', async () => {
    const { CO, PM } = inProcess();
    await mkCoupon(env, 'ONCE', { kind: 'fixed', value: 30, maxUses: 1, customerTypes: ['customer_private', 'customer_wholesale'] });
    const [a, b] = await Promise.all([CO.createOrder(rq(null, ORDER([ITEM('pA', 1)], { couponCode: 'ONCE' }), '10.2.0.1')), CO.createOrder(rq(null, ORDER([ITEM('pA', 1)], { couponCode: 'ONCE' }), '10.2.0.2'))]);
    // ביצירה בכרטיס עוד לא נספר שימוש (רק בתשלום מוצלח)
    assert.equal((await docOf(env, 'coupons/ONCE')).usedCount, 0);
    assert.equal(A(a.total), A(100) - A(30) + A(50));
    const rs = await Promise.all([pay(a.orderId), pay(b.orderId)]);
    const ok = rs.filter((r) => r.status === 'received');
    const lost = rs.filter((r) => r.error === 'coupon-used-up');
    assert.equal(ok.length, 1, JSON.stringify(rs)); assert.equal(lost.length, 1, JSON.stringify(rs));
    assert.equal(lost[0].released, true);
    assert.equal((await docOf(env, 'coupons/ONCE')).usedCount, 1);
    const loser = rs[0].error ? a : b;
    const lo = await docOf(env, 'orders/' + loser.orderId);
    assert.deepEqual([lo.status, lo.cancelReason, lo.cancelledBy], ['cancelled', 'coupon_used_up', 'system']);
    const pays = await adminDb(env, async (db) => (await db.collection('payments').where('orderId', '==', loser.orderId).get()).docs.map((d) => d.data()));
    assert.deepEqual(pays.map((p) => p.status), ['released']);
    assert.equal(PM._mock.calls('release').length, 1);
    // הלקוח רואה בדף המעקב שההזמנה בוטלה, ולמה
    const track = await CO.getOrderByAccessToken(rq(null, { token: loser.accessToken }));
    assert.deepEqual([track.status, track.cancelReason], ['cancelled', 'coupon_used_up']);
    // הזמנה שלישית עם הקוד – הודעה ברורה לפני התשלום, ולא נוצרת הזמנה
    const third = await settle(CO.createOrder(rq(null, ORDER([ITEM('pA', 1)], { couponCode: 'ONCE' }), '10.2.0.3')));
    assert.equal(third.reason, 'coupon-used-up');
    assert.equal(third.message, 'הקופון כבר נוצל עד הסוף');
    // ביטול ההזמנה שזכתה – "שימוש" לא חוזר (ב10)
    const { OM } = inProcess();
    await OM.cancelOrder(rq('u_mgr', { orderId: (rs[0].error ? b : a).orderId, reason: 'customer_request' }));
    assert.equal((await docOf(env, 'coupons/ONCE')).usedCount, 1);
  });

  it('maxUses=1 בדף התשלום (דרך האמולטור): ההזמנה השנייה מקבלת הודעה ברורה, והמסגרת משוחררת', async () => {
    await mkCoupon(env, 'ONCEPAGE', { kind: 'percent', value: 10, maxUses: 1 });
    const a = await http('createOrder', null, ORDER([ITEM('pB', 1)], { couponCode: 'ONCEPAGE', fulfillment: 'pickup', address: undefined }));
    const b = await http('createOrder', null, ORDER([ITEM('pB', 1)], { couponCode: 'ONCEPAGE', fulfillment: 'pickup', address: undefined }));
    assert.equal(a.status, 'OK', JSON.stringify(a)); assert.equal(b.status, 'OK');
    const page = async (o) => { const url = fnUrl('mockPaymentPage'); const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `o=${o.orderId}&t=${o.accessToken}&action=approve` }); return { code: r.status, html: await r.text() }; };
    const p1 = await page(a.result);
    assert.match(p1.html, /התשלום אושר/);
    const p2 = await page(b.result);
    assert.match(p2.html, /הקופון כבר נוצל עד הסוף/);
    assert.match(p2.html, /המסגרת בכרטיס שוחררה/);
    assert.equal((await docOf(env, 'orders/' + b.result.orderId)).status, 'cancelled');
    assert.equal((await docOf(env, 'coupons/ONCEPAGE')).usedCount, 1);
  });

  it('maxUses=1 בשוטף: שתי הזמנות במקביל – רק אחת נוצרת (השימוש נספר עם ההזמנה, בטרנזקציה); השנייה מקבלת הודעה ברורה', async () => {
    const { CO } = inProcess();
    await mkCoupon(env, 'DEFONCE', { kind: 'fixed', value: 50, maxUses: 1, customerTypes: ['customer_wholesale'] });
    const rs = await Promise.all([1, 2].map(() => settle(CO.createOrder(rq('c_def', ORDER([ITEM('pA', 5)], { couponCode: 'DEFONCE', fulfillment: 'pickup', address: undefined }))))));
    assert.deepEqual(rs.map((r) => (r.ok ? r.v.status : r.reason)).sort(), ['coupon-used-up', 'received']);
    assert.equal((await docOf(env, 'coupons/DEFONCE')).usedCount, 1);
    const orders = await adminDb(env, async (db) => (await db.collection('orders').where('customerUid', '==', 'c_def').get()).docs.length);
    assert.equal(orders, 1);
  });

  // ---------------- ב10: סף משלוח ומינימום סיטונאי ----------------
  it('ב10: סף המשלוח החינם נבדק אחרי ההנחה (כולל מע"מ); מינימום הסיטונאי נבדק לפני ההנחה (בלי מע"מ); מע"מ הסיטונאי מהסכום אחרי ההנחה', async () => {
    const { CO } = inProcess();
    await mkCoupon(env, 'TEN', { kind: 'fixed', value: 10 });
    const qd = (uid, items, extra) => CO.getCheckoutQuote(rq(uid, Object.assign({ items, fulfillment: 'delivery', zoneId: 'beit_shemesh' }, extra)));
    // 3 × 100 = 300 ← משלוח חינם. עם קופון 10: 290 < 300 ← משלוח 50
    const base = await qd(null, [ITEM('pA', 3)]);
    assert.deepEqual([base.total, base.shippingFee, base.shippingStatus], [300, 0, 'free']);
    const withC = await qd(null, [ITEM('pA', 3)], { couponCode: 'TEN' });
    assert.deepEqual([A(withC.total), withC.shippingFee, withC.shippingStatus, withC.subtotal, withC.subtotalBeforeDiscount, withC.discountTotal], [A(290) + A(50), 50, 'fee', 290, 300, 10]);
    // סיטונאי c_min (מינימום 500 בלי מע"מ): pA × 7 = 7 × 80 = 560. מבצע 20% לסיטונאי ← 448 (פחות מ-500), ובכל זאת אין חסימה
    await mkPromo(env, 'w20', { kind: 'percent', value: 20, scope: 'product', targetIds: ['pA'], customerTypes: ['customer_wholesale'] });
    const w = await CO.getCheckoutQuote(rq('c_min', { items: [ITEM('pA', 7)], fulfillment: 'pickup' }));
    assert.equal(w.belowMinimum, false);
    assert.deepEqual([A(w.subtotalExVat), A(w.subtotal), A(w.vatAmount)], [A(448), addVat(A(448)), addVat(A(448)) - A(448)]);
    const ord = await settle(CO.createOrder(rq('c_min', ORDER([ITEM('pA', 7)], { fulfillment: 'pickup', address: undefined }))));
    assert.equal(ord.ok, true, ord.reason);
    // 6 × 80 = 480 < 500 לפני ההנחה ← חסום, גם עם מבצע
    const below = await settle(CO.createOrder(rq('c_min', ORDER([ITEM('pA', 6)], { fulfillment: 'pickup', address: undefined }))));
    assert.equal(below.reason, 'below-minimum');
    // קופון לפרטי בלבד – סיטונאי מקבל הודעה ברורה; minOrderNet – אחרי המבצעים, בלי מע"מ
    assert.equal((await settle(CO.getCheckoutQuote(rq('c_min', { items: [ITEM('pA', 7)], fulfillment: 'pickup', couponCode: 'TEN' })))).reason, 'coupon-customer-type');
    await mkCoupon(env, 'MIN200', { kind: 'percent', value: 5, minOrderNet: 200 });
    // 2 × 100 = 200 כולל מע"מ ← 169.49 בלי מע"מ < 200 ← נדחה; 3 × 100 ← 254.24 ← עובר
    assert.equal((await settle(qd(null, [ITEM('pA', 2)], { couponCode: 'MIN200' }))).reason, 'coupon-min-order');
    assert.equal((await settle(qd(null, [ITEM('pA', 3)], { couponCode: 'MIN200' }))).ok, true);
    // קופון שפג / שעוד לא התחיל / כבוי
    await mkCoupon(env, 'OLD', { kind: 'percent', value: 5, validUntil: '2020-01-01T00:00:00.000Z' });
    await mkCoupon(env, 'SOON', { kind: 'percent', value: 5, validFrom: '2099-01-01T00:00:00.000Z' });
    await mkCoupon(env, 'OFF', { kind: 'percent', value: 5, active: false });
    assert.deepEqual([(await settle(qd('c_priv', [ITEM('pA', 1)], { couponCode: 'OLD' }))).reason, (await settle(qd('c_priv', [ITEM('pA', 1)], { couponCode: 'SOON' }))).reason, (await settle(qd('c_priv', [ITEM('pA', 1)], { couponCode: 'OFF' }))).reason], ['coupon-invalid', 'coupon-invalid', 'coupon-invalid']);
  });

  // ---------------- ההנחה בכל המסמכים – 3 הזמנות לדוגמה ----------------
  it('ההנחה בכל המסמכים: עגלה, orders, order_pricing, חשבונית (מסמך, PDF וטקסט), זיכוי ו-site_income_daily – 3 הזמנות (פרטי, סיטונאי בכרטיס, שוטף); הרווח אחרי ההנחה', async () => {
    const { CO, OM, INV, REP, PDF, db } = inProcess();
    await mkPromo(env, 'site10', { kind: 'percent', value: 10, scope: 'site', customerTypes: ['customer_private'] });
    await mkPromo(env, 'catB25', { kind: 'percent', value: 25, scope: 'category', targetIds: ['cat_b'], customerTypes: ['customer_wholesale'] });
    await mkCoupon(env, 'TWENTY', { kind: 'fixed', value: 20 });
    await mkCoupon(env, 'WHL10', { kind: 'percent', value: 10, customerTypes: ['customer_wholesale'] });
    await mkCoupon(env, 'DEF50', { kind: 'fixed', value: 50, customerTypes: ['customer_wholesale'] });
    // --- חשבון בכלי (אגורות) ---
    // S1 פרטי, משלוח: pA×2 (200) + pB×1 (50) = 250. מבצע 10%: 20 + 5 = 25. קופון 20 על 225 ← 205. משלוח 50 ← 255
    const s1 = { promo: A(25), coupon: A(20), ship: A(50) }; s1.total = A(250) - s1.promo - s1.coupon + s1.ship;
    // S2 סיטונאי c_whl (10% הנחה אישית): pA×3 במחיר אישי 70 = 210; pW×2: 100 − 10% = 90 ← 180. סה"כ 390 בלי מע"מ.
    //    מבצע 25% על קטגוריה ב (pW): 22.50 × 2 = 45 ← 345. קופון 10% ← 34.50 ← 310.50 בלי מע"מ. עם מע"מ ≥ 300 ← משלוח חינם
    const s2 = { promo: A(45), coupon: Math.round((A(345) * 1000) / 10000) }; s2.net = A(390) - s2.promo - s2.coupon; s2.total = addVat(s2.net);
    // S3 שוטף c_def, איסוף: pA×5 × 80 = 400 בלי מע"מ. קופון 50 ₪ (כולל מע"מ) ← 42.37 בלי מע"מ ← 357.63
    const s3 = { coupon: removeVat(A(50)) }; s3.net = A(400) - s3.coupon; s3.total = addVat(s3.net);
    assert.deepEqual([s1.total, s2.total, s3.total], [25500, addVat(31050), addVat(35763)]);

    const q1 = await CO.getCheckoutQuote(rq(null, { items: [ITEM('pA', 2), ITEM('pB', 1)], fulfillment: 'delivery', zoneId: 'beit_shemesh', couponCode: 'TWENTY' }));
    const o1 = await CO.createOrder(rq(null, ORDER([ITEM('pA', 2), ITEM('pB', 1)], { couponCode: 'TWENTY' })));
    const q2 = await CO.getCheckoutQuote(rq('c_whl', { items: [ITEM('pA', 3), ITEM('pW', 2)], fulfillment: 'delivery', zoneId: 'beit_shemesh', couponCode: 'whl10' }));
    const o2 = await CO.createOrder(rq('c_whl', ORDER([ITEM('pA', 3), ITEM('pW', 2)], { couponCode: 'whl10' })));
    const q3 = await CO.getCheckoutQuote(rq('c_def', { items: [ITEM('pA', 5)], fulfillment: 'pickup', couponCode: 'DEF50' }));
    const o3 = await CO.createOrder(rq('c_def', ORDER([ITEM('pA', 5)], { couponCode: 'DEF50', fulfillment: 'pickup', address: undefined })));
    const exp = {
      [o1.orderId]: { q: q1, total: s1.total, list: [['promotion', 'site10', S(s1.promo)], ['coupon', 'TWENTY', S(s1.coupon)]] },
      [o2.orderId]: { q: q2, total: s2.total, list: [['promotion', 'catB25', S(s2.promo)], ['coupon', 'WHL10', S(s2.coupon)]] },
      [o3.orderId]: { q: q3, total: s3.total, list: [['coupon', 'DEF50', S(s3.coupon)]] },
    };
    const trip = (l) => l.map((d) => [d.source, d.id, d.amount]);
    for (const [id, e] of Object.entries(exp)) {
      const ord = await docOf(env, 'orders/' + id);
      const pr = await docOf(env, `orders/${id}/order_pricing/main`);
      assert.equal(A(e.q.total), e.total, 'עגלה');
      assert.equal(A(pr.total), e.total, 'order_pricing');
      assert.deepEqual(trip(e.q.discounts), e.list, 'עגלה – שורות ההנחה');
      assert.deepEqual(trip(ord.discounts), e.list, 'orders.discounts');
      assert.deepEqual(trip(pr.discounts), e.list, 'order_pricing.discounts');
    }
    // שוטף: השימוש בקופון נספר כבר בקבלת ההזמנה; בכרטיס – עוד לא
    assert.deepEqual([(await docOf(env, 'coupons/DEF50')).usedCount, (await docOf(env, 'coupons/TWENTY')).usedCount], [1, 0]);
    // רווח אחרי ההנחה (order_costs): S2 – מכירה כולל מע"מ 366.39, עלות (3×40 + 2×60) × 1.18 = 283.20 ← 83.19
    const c2 = await docOf(env, `orders/${o2.orderId}/order_costs/main`);
    assert.deepEqual([A(c2.saleTotal), A(c2.totalCostWithVat), A(c2.profit)], [s2.total, addVat(A(240)), s2.total - addVat(A(240))]);
    // --- תשלום, חיוב וחשבונית ---
    for (const o of [o1, o2]) { assert.equal((await pay(o.orderId)).status, 'received'); const c = await chargeAndInvoice(env, o.orderId); assert.equal(A(c.chargedAmount), exp[o.orderId].total); }
    assert.deepEqual([(await docOf(env, 'coupons/TWENTY')).usedCount, (await docOf(env, 'coupons/WHL10')).usedCount], [1, 1]);
    await INV.issueInvoice(o3.orderId, 'tax_invoice', {});
    const inv = async (id, type) => (await invoicesOf(env, id)).find((i) => i.docType === type);
    const i1 = await inv(o1.orderId, 'tax_invoice_receipt'); const i2 = await inv(o2.orderId, 'tax_invoice_receipt'); const i3 = await inv(o3.orderId, 'tax_invoice');
    const rows = (i) => i.lines.map((l) => [l.description, l.lineTotal]);
    assert.deepEqual(rows(i1), [['דמו – pA – זהב', 200], ['דמו – pB – זהב', 50], ['הנחת מבצע', -25], ['הנחת קופון', -20], ['משלוח', 50]]);
    assert.deepEqual([A(i1.total), A(i1.subtotalNet), A(i1.vat)], [s1.total, removeVat(s1.total), s1.total - removeVat(s1.total)]);
    assert.deepEqual(rows(i2), [['דמו – pA – זהב', 210], ['דמו – pW – זהב', 180], ['הנחת מבצע', -45], ['הנחת קופון', -S(s2.coupon)]]);
    assert.deepEqual([A(i2.subtotalNet), A(i2.vat), A(i2.total)], [s2.net, s2.total - s2.net, s2.total], 'סיטונאי: המע"מ מהסכום אחרי ההנחה');
    assert.deepEqual(rows(i3), [['דמו – pA – זהב', 400], ['הנחת קופון', -S(s3.coupon)]]);
    assert.deepEqual([A(i3.subtotalNet), A(i3.vat), A(i3.total)], [s3.net, s3.total - s3.net, s3.total]);
    // השורות מסתכמות לסכום (סיטונאי: לפני מע"מ)
    for (const [i, gross] of [[i1, true], [i2, false], [i3, false]]) assert.equal(i.lines.reduce((s, l) => s + A(l.lineTotal), 0), gross ? A(i.total) : A(i.subtotalNet));
    // PDF וטקסט: שורות ההנחה בקובץ
    const t1 = pdfText(await PDF.renderInvoicePdf(i1), 's1-invoice');
    for (const w of ['הנחת מבצע', 'הנחת קופון', '25.00', '20.00', '255.00', '216.10', '38.90']) assert.ok(t1.text.includes(w), `PDF S1: "${w}"\n${t1.text}`);
    const t3 = pdfText(await PDF.renderInvoicePdf(i3), 's3-invoice');
    for (const w of ['הנחת קופון', '42.37', '357.63', '64.37', '422.00']) assert.ok(t3.text.includes(w), `PDF S3: "${w}"\n${t3.text}`);
    if (process.env.PDF97_OUT) { fs.copyFileSync(t1.file, path.join(process.env.PDF97_OUT, 's1-invoice.pdf')); fs.writeFileSync(path.join(process.env.PDF97_OUT, 's1-invoice.txt'), t1.text); fs.writeFileSync(path.join(process.env.PDF97_OUT, 's3-invoice.txt'), t3.text); }
    // --- ביטול וזיכוי: הסכום ששולם בפועל, ושורות ההנחה בחשבונית הזיכוי (מראה הפוכה) ---
    const x1 = await OM.cancelOrder(rq('u_mgr', { orderId: o1.orderId, reason: 'customer_request' }));
    assert.equal(A(x1.refundedAmount), s1.total);
    const x3 = await OM.cancelOrder(rq('u_mgr', { orderId: o3.orderId, reason: 'manager_decision' }));
    assert.equal(x3.status, 'cancelled');
    const k1 = await inv(o1.orderId, 'credit_invoice'); const k3 = await inv(o3.orderId, 'credit_invoice');
    assert.deepEqual(rows(k1), [['דמו – pA – זהב', -200], ['דמו – pB – זהב', -50], ['הנחת מבצע', 25], ['הנחת קופון', 20], ['משלוח', -50]]);
    assert.equal(A(k1.total), -s1.total);
    assert.deepEqual(rows(k3), [['דמו – pA – זהב', -400], ['הנחת קופון', S(s3.coupon)]]);
    assert.equal(A(k3.total), -s3.total);
    const tk = pdfText(await PDF.renderInvoicePdf(Object.assign({}, k1, { related: { docType: 'tax_invoice_receipt', number: i1.number } })), 's1-credit');
    assert.ok(tk.text.includes('הנחת מבצע') && tk.text.includes('255.00'), tk.text);
    if (process.env.PDF97_OUT) fs.writeFileSync(path.join(process.env.PDF97_OUT, 's1-credit.txt'), tk.text);
    // usedCount לא חוזר בביטול
    assert.equal((await docOf(env, 'coupons/TWENTY')).usedCount, 1);
    // --- הכנסה יומית: נטו, ושדה ההנחה (כולל מע"מ) ---
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const day = await REP.computeIncomeDay(db(), today);
    const s2DiscInc = addVat(A(390)) - s2.total; // ההפרש בסכום ששולם בגלל ההנחה
    assert.deepEqual([A(day.charges), A(day.refunds), A(day.total), A(day.discounts)], [s1.total + s2.total, s1.total, s2.total, s1.promo + s1.coupon + s2DiscInc]);
    // runDailyIncome כותב את המסמך (אתמול ועוד יומיים – לכן "מחר" כעכשיו)
    await REP.runDailyIncome(db(), Date.now() + 24 * 3600 * 1000, 1);
    const saved = await docOf(env, 'site_income_daily/' + today);
    assert.deepEqual([A(saved.total), A(saved.discounts)], [s2.total, s1.promo + s1.coupon + s2DiscInc]);
    console.log(`# 3 הזמנות: S1 ${S(s1.total)} (הנחה ${S(s1.promo + s1.coupon)}), S2 ${S(s2.total)} (לפני מע"מ ${S(s2.net)}), S3 שוטף ${S(s3.total)}; הכנסה היום: נטו ${day.total}, הנחות ${day.discounts}`);
  });

  it('אחרי הקופה: תחליף / הורדת שורה ושינוי מחיר שורה – ההנחה נשארת קבועה ולא עוברת את סכום השורות; החיוב והחשבונית תואמים', async () => {
    const { CO, OM, OF } = inProcess();
    await mkCoupon(env, 'BIG', { kind: 'fixed', value: 120 });
    // pA×1 + pB×1 = 150; קופון 120 ← 30; משלוח 50 ← 80
    const o = await CO.createOrder(rq(null, ORDER([ITEM('pA', 1), ITEM('pB', 1)], { couponCode: 'BIG' })));
    assert.equal(A(o.total), A(80));
    await pay(o.orderId);
    await setDoc(env, 'orders/' + o.orderId, { status: 'stock_check' });
    // pA חסר ← הורדה: נשאר pB 50; ההנחה 120 נחתכת ל-50 ← 0 + משלוח 50
    await setDoc(env, `orders/${o.orderId}/order_items/i1`, { stockStatus: 'missing' });
    const ch = await OF.markItem(rq('u_emp', { orderId: o.orderId, itemId: 'i1', mark: 'remove' }));
    assert.equal(A(ch.total), A(50));
    const pr = await docOf(env, `orders/${o.orderId}/order_pricing/main`);
    assert.deepEqual([A(pr.total), pr.discounts[0].amount], [A(50), 120], 'הרשומה עצמה לא משתנה');
    // אישור הלקוח (שינוי בתוכן) ← חיוב 50 ← חשבונית: pB 50, הנחת קופון −50, משלוח 50
    await OM.confirmStock(rq('u_emp', { orderId: o.orderId }));
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: o.orderId, confirmed: true, amount: 50 }));
    const c = await OM.confirmStock(rq('u_emp', { orderId: o.orderId }));
    assert.deepEqual([c.result, A(c.chargedAmount)], ['charged', A(50)]);
    const i = (await invoicesOf(env, o.orderId))[0];
    assert.deepEqual(i.lines.map((l) => [l.description, l.lineTotal]), [['דמו – pB – זהב', 50], ['הנחת קופון', -50], ['משלוח', 50]]);
    assert.equal(A(i.total), A(50));
  });
});
