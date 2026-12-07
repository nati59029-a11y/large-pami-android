'use strict';
// שלב 5.3: זיכויים (credits, credit_rules) – 01-תוכנית-שלבים-3-5.md, שלב 5.3, ב15. functions/lib/credits.js.
// חלק א (נכתב והורץ לפני כל שינוי בקוד): "תמונת מצב" של הזמנות בלי זיכוי – הצעת מחיר, תוצאת createOrder, order_pricing,
//   order_costs, מסמכי payments (מסגרת וחיוב), דף המעקב, החשבונית, חשבונית הזיכוי וההכנסה היומית. הסכומים נשמרו
//   בקובץ fixtures/105-no-credit-golden.json מהקוד שלפני השינוי (קומיט הבסיס bd52439), ומאז כל הרצה משווה אליהם.
//   GOLDEN_WRITE=1 כותב את הקובץ מחדש (רק על קוד הבסיס). ללקוח c_priv יש זיכוי פעיל במסד – והוא לא מבקש להשתמש בו.
// חלק ב: הזיכויים עצמם. כל סכום צפוי מחושב כאן מחדש, באגורות, בלי קוד השרת (חשבון בכלי).
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים, ושתפקיד מורשה כן מצליח (תנאי קיום).

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const GOLDEN = path.join(__dirname, 'fixtures', '105-no-credit-golden.json');

// ---- הפעלה בתהליך הבדיקות (firebase-admin מול האמולטור), כמו ב-89 וב-97 ----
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
const FAR = '2099-01-01T00:00:00.000Z';
async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: type === 'customer_private' ? 'checkout' : 'manager', active: true }, extra));
    cust('c_priv', 'customer_private'); cust('c_priv2', 'customer_private'); cust('c_priv3', 'customer_private');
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
    // זיכוי פעיל של c_priv – קיים במסד גם בתמונת המצב. בלי בקשה מפורשת להשתמש בו, ההזמנה לא משתנה.
    b.set(db.doc('credits/golden_c_priv'), { customerUid: 'c_priv', amount: 100, remaining: 100, reason: 'דמו', status: 'active', expiresAt: FAR, ruleId: null, grantedBy: 'u_mgr', createdAt: '2026-10-01T00:00:00.000Z' });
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
  contact: { name: 'דמו – קונה', phone: '050-0000000', email: `buyer105-${++seq}-${Math.random().toString(36).slice(2, 7)}@example.invalid` }, installments: 1, termsAccepted: true,
}, extra);

// ---- זרימה מלאה בתהליך: תשלום (מסגרת) ← "יש הכול" (חיוב + חשבונית) ← ביטול (זיכוי + חשבונית זיכוי) ----
// הסכום לתשלום – כמו בדף התשלום: total פחות creditUsed (בלי זיכוי – total, כמו קודם)
async function pay(orderId, amountAg) {
  const { CO, db } = inProcess();
  const p = (await db().doc(`orders/${orderId}/order_pricing/main`).get()).data();
  const amount = amountAg !== undefined ? amountAg : Math.round(p.total * 100) - Math.round((p.creditUsed || 0) * 100);
  return CO.handlePayment({ provider: 'mock', event: 'authorized', orderId, amount, providerTxId: 'mock_' + orderId.slice(0, 12) + Math.random().toString(36).slice(2, 8), installments: 1, ts: Date.now() });
}
async function chargeAndInvoice(env, orderId, expectedTotal) {
  const { OM } = inProcess();
  await setDoc(env, 'orders/' + orderId, { status: 'stock_check' });
  return OM.confirmStock(rq('u_mgr', expectedTotal === undefined ? { orderId } : { orderId, expectedTotal }));
}
const invBody = (i) => (i ? Object.assign({ docType: i.docType, number: i.number, lines: i.lines, subtotalNet: i.subtotalNet, vat: i.vat, total: i.total, vatPercent: i.vatPercent, pricesIncludeVat: i.pricesIncludeVat }, 'creditPayment' in i ? { creditPayment: i.creditPayment } : {}) : null);
const invoicesOf = (env, id) => adminDb(env, async (db) => (await db.collection('invoices').where('orderId', '==', id).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const paymentsOf = (env, id) => adminDb(env, async (db) => (await db.collection('payments').where('orderId', '==', id).get()).docs.map((d) => d.data()));
const ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z?)?$/;
// מנרמל ערכים שמשתנים מהרצה להרצה (שעות, תאריכים ומזהים)
function norm(v) {
  if (Array.isArray(v)) return v.map(norm);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, norm(v[k])]));
  if (typeof v === 'string' && ISO_RE.test(v)) return '<time>';
  return v;
}
// ממסמך תשלום – רק הסוג, המצב והסכומים (המזהים משתנים)
const payView = (p) => norm({ kind: p.kind || 'auth', status: p.status, authorizedAmount: p.authorizedAmount === undefined ? '-' : p.authorizedAmount, amount: p.amount === undefined ? '-' : p.amount, chargedAmount: p.chargedAmount === undefined ? '-' : p.chargedAmount, refundedAmount: p.refundedAmount === undefined ? '-' : p.refundedAmount, parts: (p.parts || []).map((x) => [x.method, x.amount]) });
const ORDER_KEYS_TO_KEEP = ['status', 'paymentTerms', 'customerType', 'fulfillment', 'zoneId', 'hold', 'source', 'cancelReason', 'paymentStatus', 'deferredDays', 'isDemo'];

describe('שלב 5.3 – חלק א: הזמנות בלי זיכוי – בדיוק אותם סכומים כמו לפני השינוי', () => {
  let env;
  before(async () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('הבדיקות רצות רק בתוך האמולטור');
    env = await H.getEnv();
  });
  beforeEach(async () => { await seed(env); const { OF, PM, OM } = inProcess(); OF.clock._set(); PM._mock.reset(); OM._setInvoiceIssuer(null); });

  it('תמונת מצב: 10 עגלות (גולש, פרטי עם זיכוי שלא בשימוש, סיטונאי בכרטיס, שוטף, מינימום, איסוף, משלוח ידני, סף משלוח חינם) – הצעה, הזמנה, תשלום, חיוב, חשבונית, זיכוי והכנסה יומית', async () => {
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
      ['g10-private-with-credit-not-used', 'c_priv', [ITEM('pA', 1), ITEM('pC', 2)], {}],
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
        entry.result = { status: r.v.status, total: r.v.total, installments: r.v.installments, keys: Object.keys(r.v).sort() };
        entry.orderKeys = Object.keys(ord).sort();
        entry.order = norm(Object.fromEntries(ORDER_KEYS_TO_KEEP.filter((k) => k in ord).map((k) => [k, ord[k]])));
        entry.pricing = norm(await docOf(env, `orders/${id}/order_pricing/main`));
        entry.costs = norm(await docOf(env, `orders/${id}/order_costs/main`));
        // זרימת הכסף – רק בהזמנות שאפשר להשלים (בלי משלוח ידני)
        if (['g1-guest-delivery', 'g6-wholesale-card', 'g4-guest-pickup-awkward', 'g10-private-with-credit-not-used'].includes(name)) {
          const p = await pay(id);
          entry.payment = { code: p.code, status: p.status };
          const c = await chargeAndInvoice(env, id);
          entry.charge = { result: c.result, total: c.total, chargedAmount: c.chargedAmount };
          const track = await CO.getOrderByAccessToken(rq(null, { token: r.v.accessToken }));
          entry.track = norm(Object.assign({}, track, { orderNumber: '<n>', contact: '<c>' }));
          const cancel = await OM.cancelOrder(rq('u_mgr', { orderId: id, reason: 'customer_request' }));
          entry.cancel = { status: cancel.status, payment: cancel.payment, refundedAmount: cancel.refundedAmount, keys: Object.keys(cancel).sort() };
          entry.payments = (await paymentsOf(env, id)).map(payView).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
        }
        if (name === 'g7-wholesale-deferred') {
          const { INV } = inProcess();
          await INV.issueInvoice(id, 'tax_invoice', {});
          const cancel = await OM.cancelOrder(rq('u_mgr', { orderId: id, reason: 'manager_decision' }));
          entry.cancel = { status: cancel.status, payment: cancel.payment, refundedAmount: cancel.refundedAmount };
        }
        const invs = (await invoicesOf(env, id)).sort((a, b) => a.docType.localeCompare(b.docType));
        if (invs.length) entry.invoices = norm(invs.map(invBody));
        if (entry.cancel || entry.charge) {
          entry.pricingAfter = norm(await docOf(env, `orders/${id}/order_pricing/main`));
          const after = await docOf(env, 'orders/' + id);
          entry.orderKeysAfter = Object.keys(after).sort();
        }
      }
      out[name] = entry;
    }
    // הזיכוי של c_priv לא נגע (לא ביקשו להשתמש בו)
    out.creditUntouched = norm(await docOf(env, 'credits/golden_c_priv'));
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
    // חשבון בכלי (בלי קוד השרת): g1 = 2×100 + 50 = 250, ועוד 50 משלוח = 300. g10 = 100 + 2×30 = 160, ועוד 50 משלוח = 210
    assert.equal(golden['g1-guest-delivery'].pricing.total, 300);
    assert.equal(golden['g10-private-with-credit-not-used'].pricing.total, 210);
    const g10 = Object.fromEntries(golden['g10-private-with-credit-not-used'].invoices.map((i) => [i.docType, i.total]));
    assert.deepEqual(g10, { tax_invoice_receipt: 210, credit_invoice: -210 });
    assert.equal(golden.creditUntouched.remaining, 100);
    console.log(`# תמונת מצב: ${Object.keys(golden).length - 2} תרחישים זהים לקובץ (${path.basename(GOLDEN)}). הכנסה היום: חיובים ${day.charges}, זיכויים ${day.refunds}, נטו ${day.total}`);
  });
});

// =====================================================================================
// חלק ב: הזיכויים
// =====================================================================================
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const CRL = () => require('../functions/lib/credits');
// חשבון בכלי – אגורות, בלי קוד השרת
const A = (shekels) => Math.round(shekels * 100);
const removeVat = (inc) => Math.round((inc * 100) / 118);
const DAY = 86400000;
async function mkCredit(env, id, data) {
  await setDoc(env, 'credits/' + id, Object.assign({ customerUid: 'c_priv', reason: 'דמו', status: 'active', expiresAt: FAR, ruleId: null, grantedBy: 'u_mgr', createdAt: '2026-10-01T00:00:00.000Z', isDemo: true }, data, { remaining: data.remaining !== undefined ? data.remaining : data.amount }));
}
const creditsOf = (env, uid) => adminDb(env, async (db) => (await db.collection('credits').where('customerUid', '==', uid).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const sumAg = (arr, f) => arr.reduce((s, x) => s + A(f(x)), 0);
function pdfText(buf, name) {
  const { execFileSync } = require('node:child_process');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'pdf105-'));
  const f = path.join(dir, name + '.pdf');
  fs.writeFileSync(f, buf);
  const t = execFileSync('pdftotext', ['-layout', f, '-'], { encoding: 'utf8' });
  if (process.env.PDF105_OUT) { fs.copyFileSync(f, path.join(process.env.PDF105_OUT, name + '.pdf')); fs.writeFileSync(path.join(process.env.PDF105_OUT, name + '.txt'), t); }
  return t;
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

describe('שלב 5.3 – חלק ב: זיכויים', () => {
  let env;
  before(async () => {
    if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error('הבדיקות רצות רק בתוך האמולטור');
    env = await H.getEnv();
  });
  beforeEach(async () => {
    await seed(env);
    // הזיכוי של תמונת המצב לא משתתף בחלק ב (כל בדיקה יוצרת את הזיכויים שלה)
    await adminDb(env, (db) => db.doc('credits/golden_c_priv').delete());
    const { OF, PM, OM } = inProcess(); OF.clock._set(); PM._mock.reset(); OM._setInvoiceIssuer(null); CRL().clock._set(); CRL()._hooks.afterExpireQuery = null;
  });

  // ---------------- הרשאות: פונקציות המנהל ----------------
  it('grantCredit, revokeCredit ו-saveCreditRule: מנהל מצליח (תנאי קיום); עובד, עובד מושבת, לקוח וגולש נחסמים, ושום מסמך לא נוצר או משתנה', async () => {
    const C = CRL();
    await mkCredit(env, 'cr_r', { amount: 50 });
    for (const uid of ['u_emp', 'u_off', 'c_priv', null]) {
      const g = await settle(C.grantCredit(rq(uid, { customerUid: 'c_priv', amount: 100, reason: 'ניסיון' })));
      const v = await settle(C.revokeCredit(rq(uid, { creditId: 'cr_r', reason: 'ניסיון' })));
      const r = await settle(C.saveCreditRule(rq(uid, { name: 'ניסיון', kind: 'amount', value: 20 })));
      for (const x of [g, v, r]) { assert.equal(x.ok, false, `${uid} הצליח`); assert.ok(['permission-denied', 'unauthenticated'].includes(x.code), `${uid}: ${x.code}`); }
    }
    assert.equal((await creditsOf(env, 'c_priv')).length, 1, 'לא נוצר זיכוי');
    assert.equal((await docOf(env, 'credits/cr_r')).remaining, 50, 'הזיכוי לא בוטל');
    assert.equal((await adminDb(env, async (db) => (await db.collection('credit_rules').get()).size)), 0, 'לא נוצרה תבנית');
    // תנאי קיום: המנהל מצליח בשלושתן
    const g = await C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', amount: 100, reason: 'פיצוי על איחור' }));
    assert.equal(g.amount, 100);
    const d = await docOf(env, 'credits/' + g.creditId);
    assert.equal(d.customerUid, 'c_priv'); assert.equal(d.remaining, 100); assert.equal(d.status, 'active'); assert.equal(d.grantedBy, 'u_mgr'); assert.equal(d.isDemo, true);
    // ברירת המחדל לתוקף: 365 יום (ב15)
    assert.ok(Math.abs(Date.parse(d.expiresAt) - (Date.now() + 365 * DAY)) < 60000, d.expiresAt);
    const v = await C.revokeCredit(rq('u_mgr', { creditId: 'cr_r', reason: 'ניתן בטעות' }));
    assert.equal(v.revokedAmount, 50);
    const rv = await docOf(env, 'credits/cr_r');
    assert.deepEqual([rv.remaining, rv.status, rv.revokedAmount, rv.revokedBy], [0, 'revoked', 50, 'u_mgr']);
    assert.equal((await settle(C.revokeCredit(rq('u_mgr', { creditId: 'cr_r', reason: 'שוב' })))).reason, 'not-active');
    const r = await C.saveCreditRule(rq('u_mgr', { name: 'פיצוי 20', kind: 'amount', value: 20 }));
    assert.equal(r.created, true);
    // יומן
    const actions = await adminDb(env, async (db) => (await db.collection('audit_log').where('actorUid', '==', 'u_mgr').get()).docs.map((x) => x.get('action')).sort());
    for (const a of ['credit_grant', 'credit_revoke', 'credit_rule_create']) assert.ok(actions.includes(a), a);
    // קלט לא תקין
    for (const bad of [{ customerUid: 'c_priv', amount: 0, reason: 'x' }, { customerUid: 'c_priv', amount: -5, reason: 'x' }, { customerUid: 'c_priv', amount: 5001, reason: 'x' },
      { customerUid: 'c_priv', amount: 10 }, { customerUid: 'nobody', amount: 10, reason: 'x' }, { customerUid: 'c_priv', amount: 10, reason: 'x', remaining: 999 },
      { customerUid: 'c_priv', amount: 10, ruleId: r.ruleId, reason: 'x' }, { customerUid: 'c_priv', amount: 10, reason: 'x', validityDays: 0 }]) {
      assert.equal((await settle(C.grantCredit(rq('u_mgr', bad)))).ok, false, JSON.stringify(bad));
    }
  });

  it('תבניות (credit_rules): סכום ואחוז, תוקף מהתבנית, ברירת מחדל מההגדרות; תבנית לא נותנת כלום לבד (אין הענקה אוטומטית)', async () => {
    const { CO } = inProcess();
    const C = CRL();
    const amt = await C.saveCreditRule(rq('u_mgr', { name: 'פיצוי 20', kind: 'amount', value: 20, validityDays: 30 }));
    const pct = await C.saveCreditRule(rq('u_mgr', { name: '10% מההזמנה', kind: 'percent', value: 10 }));
    const off = await C.saveCreditRule(rq('u_mgr', { name: 'כבויה', kind: 'amount', value: 5, active: false }));
    assert.equal((await creditsOf(env, 'c_priv')).length, 0, 'תבנית לא יוצרת זיכוי');
    // סכום, עם תוקף של 30 יום מהתבנית
    const g1 = await C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', ruleId: amt.ruleId, reason: 'איחור' }));
    assert.equal(g1.amount, 20);
    assert.ok(Math.abs(Date.parse(g1.expiresAt) - (Date.now() + 30 * DAY)) < 60000);
    // אחוז – מסכום המוצרים של הזמנה של אותו לקוח (בלי משלוח): pA×1 + pC×1 = 130 ← 10% = 13.00
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1), ITEM('pC', 1)])));
    assert.equal((await settle(C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', ruleId: pct.ruleId, reason: 'x' })))).reason, 'order-required');
    assert.equal((await settle(C.grantCredit(rq('u_mgr', { customerUid: 'c_priv2', ruleId: pct.ruleId, orderId: o.orderId, reason: 'x' })))).reason, 'no-order', 'הזמנה של לקוח אחר');
    const g2 = await C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', ruleId: pct.ruleId, orderId: o.orderId, reason: '10%' }));
    assert.equal(A(g2.amount), Math.round((A(130) * 10) / 100));
    assert.equal((await settle(C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', ruleId: off.ruleId, reason: 'x' })))).reason, 'no-rule');
    // ברירת המחדל מההגדרות: credits.defaultValidityDays = 90
    await setDoc(env, 'settings/manager', { credits: { defaultValidityDays: 90 } });
    const g3 = await C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', amount: 7, reason: 'x' }));
    assert.ok(Math.abs(Date.parse(g3.expiresAt) - (Date.now() + 90 * DAY)) < 60000);
    // ובחירה ידנית גוברת
    const g4 = await C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', amount: 7, reason: 'x', validityDays: 10 }));
    assert.ok(Math.abs(Date.parse(g4.expiresAt) - (Date.now() + 10 * DAY)) < 60000);
    // אין הענקה אוטומטית: הזמנה שלמה (תשלום, חיוב, ביטול) לא יוצרת זיכוי
    const before = (await creditsOf(env, 'c_priv')).length;
    const o2 = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)])));
    await pay(o2.orderId); await chargeAndInvoice(env, o2.orderId);
    await inProcess().OM.cancelOrder(rq('u_mgr', { orderId: o2.orderId, reason: 'customer_request' }));
    assert.equal((await creditsOf(env, 'c_priv')).length, before);
  });

  // ---------------- הרשאות: קריאה ישירה מ-Firestore ----------------
  it('הרשאות (כללי Firestore): לקוח קורא רק את הזיכויים שלו; לקוח אחר, עובד וגולש נחסמים (תנאי קיום: הזיכוי קיים והבעלים והמנהל קוראים); אף אחד לא כותב', async () => {
    await mkCredit(env, 'cr_own', { amount: 80 });
    await mkCredit(env, 'cr_p2', { customerUid: 'c_priv2', amount: 30 });
    const fsOf = (uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext()).firestore();
    // תנאי קיום
    assert.equal((await docOf(env, 'credits/cr_own')).customerUid, 'c_priv');
    await assertSucceeds(fsOf('c_priv').doc('credits/cr_own').get());
    const mine = await assertSucceeds(fsOf('c_priv').collection('credits').where('customerUid', '==', 'c_priv').get());
    assert.deepEqual(mine.docs.map((d) => d.id), ['cr_own']);
    await assertSucceeds(fsOf('u_mgr').doc('credits/cr_own').get());
    await assertSucceeds(fsOf('u_mgr').collection('credits').get());
    // חסימות
    await assertFails(fsOf('c_priv2').doc('credits/cr_own').get());
    await assertFails(fsOf('c_priv2').collection('credits').where('customerUid', '==', 'c_priv').get());
    await assertFails(fsOf('c_priv').collection('credits').get()); // רשימה בלי סינון לפי הבעלים
    await assertFails(fsOf('u_emp').doc('credits/cr_own').get());
    await assertFails(fsOf(null).doc('credits/cr_own').get());
    for (const uid of ['c_priv', 'u_emp', 'u_mgr']) {
      await assertFails(fsOf(uid).doc('credits/cr_own').update({ remaining: 1000 }));
      await assertFails(fsOf(uid).doc('credits/new_' + (uid || 'g')).set({ customerUid: 'c_priv', amount: 1000, remaining: 1000, status: 'active', expiresAt: FAR }));
    }
    assert.equal((await docOf(env, 'credits/cr_own')).remaining, 80);
  });

  // ---------------- ניצול כפול ----------------
  it('ניצול כפול: 3 הזמנות במקביל מול יתרה של 100 ₪ (60 + 40) – הסכום שנוצל בכולן יחד הוא בדיוק 100, והיתרה 0', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_a', { amount: 60, expiresAt: '2098-01-01T00:00:00.000Z' });
    await mkCredit(env, 'cr_b', { amount: 40 });
    // כל הזמנה: pA×1 = 100 ₪ מוצרים + 50 משלוח
    const rs = await Promise.all([1, 2, 3].map(() => settle(CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true }))))));
    assert.ok(rs.every((r) => r.ok), JSON.stringify(rs.map((r) => r.reason)));
    const orders = await Promise.all(rs.map(async (r) => ({ r: r.v, o: await docOf(env, 'orders/' + r.v.orderId), p: await docOf(env, `orders/${r.v.orderId}/order_pricing/main`) })));
    const used = sumAg(orders, (x) => x.p.creditUsed || 0);
    assert.equal(used, A(100), `נוצל ${used / 100}`);
    for (const x of orders) {
      const u = A(x.p.creditUsed || 0);
      assert.equal(A(x.o.creditUsed || 0), u, 'orders.creditUsed = order_pricing.creditUsed');
      assert.equal(sumAg(x.p.creditUses || [], (c) => c.amount), u, 'creditUses מסתכם ל-creditUsed');
      assert.equal(A(x.p.total), A(150), 'הסכום לא משתנה');
      assert.equal(A(x.r.amountDue === undefined ? x.r.total : x.r.amountDue), A(150) - u, 'לתשלום = 150 פחות הזיכוי');
    }
    const cs = await creditsOf(env, 'c_priv');
    assert.deepEqual(cs.map((c) => [c.id, c.remaining, c.status]).sort(), [['cr_a', 0, 'used'], ['cr_b', 0, 'used']]);
    // הזיכוי שפג ראשון (cr_a, 2098) נוצל ראשון
    const first = orders.find((x) => (x.p.creditUses || []).some((c) => c.creditId === 'cr_a'));
    assert.ok(first);
    console.log(`# ניצול כפול: ${orders.map((x) => x.p.creditUsed || 0).join(' + ')} = ${used / 100} ₪`);
  });

  it('ניצול כפול (שתי הזמנות, יתרה 100, כל אחת 250 ₪ מוצרים) – יחד לכל היותר 100, ואחת מקבלת 0 ונשארת בדיוק כמו הזמנה בלי זיכוי', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_x', { amount: 100 });
    const items = [ITEM('pA', 2), ITEM('pB', 1)];
    const rs = await Promise.all([1, 2].map(() => CO.createOrder(rq('c_priv', ORDER(items, { useCredit: true })))));
    const ps = await Promise.all(rs.map((r) => docOf(env, `orders/${r.orderId}/order_pricing/main`)));
    const used = ps.map((p) => A(p.creditUsed || 0)).sort((a, b) => a - b);
    assert.deepEqual(used, [0, A(100)]);
    const zero = ps.find((p) => !p.creditUsed);
    assert.equal('creditUses' in zero, false, 'בלי זיכוי – בלי שדות זיכוי');
    assert.equal((await docOf(env, 'credits/cr_x')).remaining, 0);
  });

  // ---------------- הזיכוי לא מכסה משלוח; הזמנה שהזיכוי מכסה כולה ----------------
  it('הזיכוי מכסה רק את המוצרים, לא את דמי המשלוח. באיסוף שהזיכוי מכסה כולו – "התקבלה" מיד, בלי דף תשלום', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_big', { amount: 500 });
    // הצעה: pA×1 במשלוח = 100 + 50
    const q = await CO.getCheckoutQuote(rq('c_priv', { items: [ITEM('pA', 1)], fulfillment: 'delivery', zoneId: 'beit_shemesh', useCredit: true }));
    assert.deepEqual([q.total, q.creditBalance, q.creditApplied, q.amountDue], [150, 500, 100, 50]);
    const d = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true })));
    assert.deepEqual([d.status, d.total, d.creditUsed, d.amountDue], ['pending_payment', 150, 100, 50]);
    assert.ok(d.paymentUrl);
    assert.equal((await pay(d.orderId, A(150))).error, 'amount-mismatch', 'תשלום של הסכום המלא נדחה');
    const pd = await pay(d.orderId);
    assert.equal(pd.status, 'received');
    assert.equal((await docOf(env, `orders/${d.orderId}/order_pricing/main`)).authorizedAmount, 50, 'המסגרת – רק על המשלוח');
    // איסוף: הזיכוי מכסה הכול
    const k = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true, fulfillment: 'pickup', address: undefined })));
    assert.deepEqual([k.status, k.total, k.creditUsed, k.amountDue, k.paymentUrl], ['received', 100, 100, 0, null]);
    const ko = await docOf(env, 'orders/' + k.orderId);
    assert.equal(ko.status, 'received'); assert.ok(ko.receivedAt);
    const ev = await adminDb(env, async (db) => (await db.collection(`orders/${k.orderId}/order_events`).get()).docs.map((x) => x.data()));
    assert.deepEqual(ev.map((e) => [e.fromStatus, e.toStatus, e.visibility, e.data && e.data.payment]), [[null, 'received', 'customer', 'credit']]);
    assert.equal((await docOf(env, 'credits/cr_big')).remaining, 300);
    // "יש הכול": אין מה לחייב – אין פנייה לספק, וחשבונית מס/קבלה עם "תשלום מיתרת זיכוי" על כל הסכום
    const { PM } = inProcess(); PM._mock.reset();
    const c = await chargeAndInvoice(env, k.orderId, 100);
    assert.deepEqual([c.result, c.total, c.chargedAmount], ['charged', 100, 0]);
    assert.equal(PM._mock.calls().length, 0);
    const inv = (await invoicesOf(env, k.orderId)).find((i) => i.docType === 'tax_invoice_receipt');
    assert.deepEqual([inv.total, inv.creditPayment], [100, 100]);
    // ביטול: 100 חוזרים ליתרה, וחשבונית זיכוי (אין כסף בכרטיס להחזיר)
    const x = await inProcess().OM.cancelOrder(rq('u_mgr', { orderId: k.orderId, reason: 'customer_request' }));
    assert.deepEqual([x.status, x.payment, x.refundedAmount, x.creditReturned], ['cancelled', 'none', 0, 100]);
    assert.ok(x.creditInvoiceId, 'חשבונית זיכוי');
    const ci = (await invoicesOf(env, k.orderId)).find((i) => i.docType === 'credit_invoice');
    assert.deepEqual([ci.total, ci.creditPayment, ci.vat], [-100, -100, -inv.vat]);
    assert.equal((await docOf(env, 'credits/cr_big')).remaining, 400);
  });

  // ---------------- הזרימה המלאה: חשבונית, מע"מ, ביטול, הכנסה יומית ----------------
  it('ביטול מחזיר את הסכום המדויק. בחשבונית ובזיכוי – "תשלום מיתרת זיכוי", והמע"מ זהה להזמנה בלי זיכוי (g1 בתמונת המצב)', async () => {
    const { CO, OM, PDF, REP, db } = inProcess();
    await mkCredit(env, 'cr_f', { amount: 100 });
    const items = [ITEM('pA', 2), ITEM('pB', 1)]; // 250 + 50 משלוח = 300 – אותה עגלה כמו g1
    const o = await CO.createOrder(rq('c_priv', ORDER(items, { useCredit: true })));
    assert.deepEqual([o.total, o.creditUsed, o.amountDue], [300, 100, 200]);
    // הדפדפן "שולח" זיכוי – לא נכנס לחישוב (לקוח בלי יתרה)
    const fake = await CO.createOrder(rq('c_priv2', ORDER(items, { creditUsed: 300, amountDue: 0, creditApplied: 300 })));
    assert.equal(fake.total, 300); assert.equal('creditUsed' in fake, false);
    assert.equal('creditUsed' in (await docOf(env, `orders/${fake.orderId}/order_pricing/main`)), false);
    assert.equal((await pay(o.orderId)).status, 'received');
    const c = await chargeAndInvoice(env, o.orderId, 300); // העובד רואה את הסכום המלא (300)
    assert.deepEqual([c.result, c.total, c.chargedAmount], ['charged', 300, 200]);
    const p = await docOf(env, `orders/${o.orderId}/order_pricing/main`);
    assert.deepEqual([p.total, p.chargedAmount, p.creditUsed], [300, 200, 100]);
    const inv = (await invoicesOf(env, o.orderId)).find((i) => i.docType === 'tax_invoice_receipt');
    const golden = JSON.parse(fs.readFileSync(GOLDEN, 'utf8'))['g1-guest-delivery'].invoices.find((i) => i.docType === 'tax_invoice_receipt');
    // המע"מ, הסכום והשורות – בדיוק כמו בהזמנה בלי זיכוי. חשבון בכלי: 300 כולל מע"מ ← 254.24 + 45.76
    assert.deepEqual([inv.total, inv.vat, inv.subtotalNet, inv.lines], [golden.total, golden.vat, golden.subtotalNet, golden.lines]);
    assert.deepEqual([A(inv.subtotalNet), A(inv.vat)], [removeVat(A(300)), A(300) - removeVat(A(300))]);
    assert.equal(inv.creditPayment, 100);
    assert.ok(!inv.lines.some((l) => /זיכוי|הנחה/.test(l.description)), 'הזיכוי לא שורה במחיר');
    const t = pdfText(await PDF.renderInvoicePdf(inv), 'f-invoice');
    for (const w of ['תשלום מיתרת זיכוי', 'שולם בכרטיס', '100.00', '200.00', '300.00', '45.76']) assert.ok(t.includes(w), `PDF: "${w}"\n${t}`);
    // ביטול: 200 חוזרים לכרטיס ו-100 ליתרה – בדיוק
    const x = await OM.cancelOrder(rq('u_mgr', { orderId: o.orderId, reason: 'customer_request' }));
    assert.deepEqual([x.status, x.payment, x.refundedAmount, x.creditReturned], ['cancelled', 'refunded', 200, 100]);
    const cr = await docOf(env, 'credits/cr_f');
    assert.deepEqual([cr.remaining, cr.status], [100, 'active']);
    const ci = (await invoicesOf(env, o.orderId)).find((i) => i.docType === 'credit_invoice');
    assert.deepEqual([ci.total, ci.vat, ci.subtotalNet, ci.creditPayment], [-300, -golden.vat, -golden.subtotalNet, -100]);
    const tk = pdfText(await PDF.renderInvoicePdf(Object.assign({}, ci, { related: { docType: 'tax_invoice_receipt', number: inv.number } })), 'f-credit');
    for (const w of ['תשלום מיתרת זיכוי', 'הוחזר לכרטיס', '100.00', '200.00', '300.00']) assert.ok(tk.includes(w), `PDF זיכוי: "${w}"\n${tk}`);
    // ביטול שני – לא מחזיר שוב
    assert.equal((await settle(OM.cancelOrder(rq('u_mgr', { orderId: o.orderId, reason: 'customer_request' })))).ok, false);
    assert.equal((await docOf(env, 'credits/cr_f')).remaining, 100);
    // דף המעקב: "תשלום מיתרת זיכוי" והחזרה
    const tr = await CO.getOrderByAccessToken(rq(null, { token: o.accessToken }));
    assert.deepEqual([tr.total, tr.creditUsed, tr.amountDue, tr.creditReturned], [300, 100, 200, 100]);
    // הכנסה יומית: רק הכסף שעבר בכרטיס (200 חיוב, 200 זיכוי). הזיכוי לא נספר כהכנסה (לא מאומת – לרואה חשבון)
    const day = await REP.computeIncomeDay(db(), today());
    assert.deepEqual([day.charges, day.refunds, day.total], [200, 200, 0]);
  });

  it('ביטול אוטומטי (נזנחה בתשלום) מחזיר את הזיכוי פעם אחת בלבד; ריצה שנייה לא מחזירה שוב', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_ab', { amount: 70 });
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true })));
    assert.equal(o.creditUsed, 70);
    assert.equal((await docOf(env, 'credits/cr_ab')).remaining, 0);
    const later = Date.now() + 2 * 3600 * 1000;
    const r1 = await CO.runScheduledAlerts(later);
    assert.equal(r1.cancelled, 1);
    const ord = await docOf(env, 'orders/' + o.orderId);
    assert.deepEqual([ord.status, ord.cancelReason], ['cancelled', 'payment_abandoned']);
    const cr = await docOf(env, 'credits/cr_ab');
    assert.deepEqual([cr.remaining, cr.status], [70, 'active']);
    const p = await docOf(env, `orders/${o.orderId}/order_pricing/main`);
    assert.deepEqual([p.creditReturned, p.creditReturnReason], [70, 'payment_abandoned']);
    await CO.runScheduledAlerts(later + 60000);
    assert.equal((await docOf(env, 'credits/cr_ab')).remaining, 70, 'לא הוחזר פעמיים');
    // תשלום מאוחר להזמנה שבוטלה – לא מוריד שוב ולא מחזיר שוב
    await pay(o.orderId, A(80));
    assert.equal((await docOf(env, 'credits/cr_ab')).remaining, 70);
  });

  it('אחרי הורדת שורה סכום המוצרים קטן מהזיכוי: בחיוב מנצלים רק עד סכום המוצרים, וההפרש חוזר ליתרה', async () => {
    const { CO, OF, OM } = inProcess();
    await mkCredit(env, 'cr_ex', { amount: 100 });
    // pA×1 + pC×1 = 130 + 50 משלוח = 180. נוצל 100, בכרטיס 80
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1), ITEM('pC', 1)], { useCredit: true })));
    assert.deepEqual([o.total, o.creditUsed, o.amountDue], [180, 100, 80]);
    await pay(o.orderId);
    await setDoc(env, 'orders/' + o.orderId, { status: 'stock_check' });
    const its = await adminDb(env, async (db) => (await db.collection(`orders/${o.orderId}/order_items`).get()).docs.map((d) => [d.id, d.get('productId')]));
    const iA = its.find((x) => x[1] === 'pA')[0];
    await setDoc(env, `orders/${o.orderId}/order_items/${iA}`, { stockStatus: 'missing' });
    const rm = await OF.markItem(rq('u_emp', { orderId: o.orderId, itemId: iA, mark: 'remove' }));
    assert.equal(rm.total, 80, 'נשאר 30 + 50 משלוח');
    const a = await OM.confirmStock(rq('u_emp', { orderId: o.orderId }));
    assert.equal(a.result, 'approval_requested');
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: o.orderId, confirmed: true, amount: 80 }));
    const c = await OM.confirmStock(rq('u_emp', { orderId: o.orderId }));
    // חשבון בכלי: הזיכוי חל על 30 (המוצרים), בכרטיס 80 − 30 = 50, ו-70 חוזרים ליתרה
    assert.deepEqual([c.result, c.total, c.chargedAmount], ['charged', 80, 50]);
    const p = await docOf(env, `orders/${o.orderId}/order_pricing/main`);
    assert.deepEqual([p.creditUsed, p.creditExcessReturned, p.chargedAmount], [30, 70, 50]);
    assert.equal((await docOf(env, 'orders/' + o.orderId)).creditUsed, 30);
    assert.equal((await docOf(env, 'credits/cr_ex')).remaining, 70);
    const inv = (await invoicesOf(env, o.orderId)).find((i) => i.docType === 'tax_invoice_receipt');
    assert.deepEqual([inv.total, inv.creditPayment], [80, 30]);
    // ביטול: 50 לכרטיס, 30 ליתרה ← היתרה חוזרת ל-100 בדיוק
    const x = await OM.cancelOrder(rq('u_mgr', { orderId: o.orderId, reason: 'customer_request' }));
    assert.deepEqual([x.refundedAmount, x.creditReturned], [50, 30]);
    assert.equal((await docOf(env, 'credits/cr_ex')).remaining, 100);
  });

  // ---------------- תפוגה ----------------
  it('תפוגה: זיכוי שפג לא נוצל (גם לפני שהתפוגה רצה); התפוגה מאפסת רק את מה שנשאר', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_old', { amount: 50, expiresAt: new Date(Date.now() - 1000).toISOString() });
    await mkCredit(env, 'cr_new', { amount: 30 });
    const q = await CO.getCheckoutQuote(rq('c_priv', { items: [ITEM('pA', 1)], fulfillment: 'delivery', zoneId: 'beit_shemesh', useCredit: true }));
    assert.equal(q.creditBalance, 30);
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true })));
    assert.equal(o.creditUsed, 30);
    assert.equal((await docOf(env, 'credits/cr_old')).remaining, 50, 'הזיכוי שפג לא נגע');
    const r = await CRL().expireCredits(inProcess().db(), Date.now());
    assert.equal(r.expired, 1);
    const old = await docOf(env, 'credits/cr_old');
    assert.deepEqual([old.status, old.remaining, old.expiredAmount], ['expired', 0, 50]);
    assert.equal((await docOf(env, 'credits/cr_new')).status, 'used');
    // ריצה שנייה – כלום
    assert.equal((await CRL().expireCredits(inProcess().db(), Date.now())).expired, 0);
  });

  it('תפוגה בזמן ניצול: הלקוח מנצל 60 מ-100 בין השאילתה של התפוגה לטרנזקציה – התפוגה מאפסת רק 40, והניצול לא נדרס', async () => {
    const { CO } = inProcess();
    const exp = Date.now() + 5 * 60000;
    await mkCredit(env, 'cr_race', { amount: 100, expiresAt: new Date(exp).toISOString() });
    let orderRes = null;
    CRL()._hooks.afterExpireQuery = async (ids) => {
      assert.deepEqual(ids, ['cr_race'], 'השאילתה מצאה את הזיכוי לפני הניצול');
      // pC×2 = 60 ₪ מוצרים, עכשיו (לפני התפוגה האמיתית)
      orderRes = await CO.createOrder(rq('c_priv', ORDER([ITEM('pC', 2)], { useCredit: true })));
    };
    const r = await CRL().expireCredits(inProcess().db(), exp + 60000);
    CRL()._hooks.afterExpireQuery = null;
    assert.equal(orderRes.creditUsed, 60);
    assert.equal(r.expired, 1);
    const cr = await docOf(env, 'credits/cr_race');
    assert.deepEqual([cr.status, cr.remaining, cr.expiredAmount], ['expired', 0, 40]);
    // סך הכול: 60 נוצלו + 40 פגו = 100
    assert.equal(A(orderRes.creditUsed) + A(cr.expiredAmount), A(100));
    assert.equal((await docOf(env, `orders/${orderRes.orderId}/order_pricing/main`)).creditUsed, 60);
  });

  it('תפוגה ושימוש במקביל (Promise.all, 5 פעמים): תמיד נוצל + פג + נשאר = הסכום, ואף פעם לא שלילי', async () => {
    const { CO, db } = inProcess();
    for (let i = 0; i < 5; i++) {
      const id = 'cr_par' + i;
      const exp = Date.now() + 60000;
      await mkCredit(env, id, { amount: 100, expiresAt: new Date(exp).toISOString() });
      const [o] = await Promise.all([
        settle(CO.createOrder(rq('c_priv', ORDER([ITEM('pC', 1)], { useCredit: true })))),
        CRL().expireCredits(db(), exp + 1000),
      ]);
      assert.ok(o.ok, o.reason);
      const cr = await docOf(env, 'credits/' + id);
      const used = A(o.v.creditUsed || 0);
      assert.ok(cr.remaining >= 0);
      assert.equal(used + A(cr.expiredAmount || 0) + A(cr.remaining), A(100), JSON.stringify({ used, cr }));
      assert.equal(cr.status, 'expired');
      await adminDb(env, (d) => d.doc('credits/' + id).delete());
    }
  });

  it('תפוגה רצה מתוך scheduledAlerts', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_sch', { amount: 25, expiresAt: new Date(Date.now() + 1000).toISOString() });
    assert.equal(CO.runScheduledAlerts.withCreditExpiry, true);
    await CO.runScheduledAlerts(Date.now() + 5000);
    assert.equal((await docOf(env, 'credits/cr_sch')).status, 'expired');
  });

  // ---------------- מי יכול להשתמש; קופון יחד עם זיכוי ----------------
  it('גולש ושוטף לא משתמשים ביתרה (הודעה ברורה, לא נוצרת הזמנה); useCredit חייב להיות כן/לא; זיכוי מבוטל לא נוצל', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_def', { customerUid: 'c_def', amount: 100 });
    await mkCredit(env, 'cr_rv', { amount: 100 });
    const before = await adminDb(env, async (db) => (await db.collection('orders').get()).size);
    const g = await settle(CO.createOrder(rq(null, ORDER([ITEM('pA', 1)], { useCredit: true }))));
    assert.equal(g.reason, 'credit-login-required');
    const d = await settle(CO.createOrder(rq('c_def', ORDER([ITEM('pA', 5)], { useCredit: true, fulfillment: 'pickup', address: undefined }))));
    assert.equal(d.reason, 'credit-deferred');
    assert.equal((await settle(CO.getCheckoutQuote(rq('c_def', { items: [ITEM('pA', 5)], fulfillment: 'pickup', useCredit: true })))).reason, 'credit-deferred');
    assert.equal((await settle(CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: 'yes' }))))).reason, 'bad-input');
    assert.equal(await adminDb(env, async (db) => (await db.collection('orders').get()).size), before, 'לא נוצרה הזמנה');
    assert.equal((await docOf(env, 'credits/cr_def')).remaining, 100);
    // תנאי קיום: השוטף כן מזמין בלי זיכוי
    assert.equal((await CO.createOrder(rq('c_def', ORDER([ITEM('pA', 5)], { fulfillment: 'pickup', address: undefined })))).status, 'received');
    // זיכוי שבוטל – לא נוצל
    await CRL().revokeCredit(rq('u_mgr', { creditId: 'cr_rv', reason: 'x' }));
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true })));
    assert.equal('creditUsed' in o, false); assert.equal(o.total, 150);
  });

  it('קופון וזיכוי באותה הזמנה: קודם הקופון (הנחה במחיר), והזיכוי משלם על מה שנשאר מהמוצרים (הנחה פתוחה)', async () => {
    const { CO } = inProcess();
    await setDoc(env, 'coupons/TEN10', { kind: 'fixed', value: 10, validFrom: null, validUntil: null, maxUses: null, usedCount: 0, customerTypes: ['customer_private'], minOrderNet: null, active: true, isDemo: true });
    await mkCredit(env, 'cr_cp', { amount: 500 });
    // pA×1 = 100 − 10 קופון = 90 מוצרים + 50 משלוח (מתחת ל-300) = 140. הזיכוי: 90, בכרטיס: 50
    const q = await CO.getCheckoutQuote(rq('c_priv', { items: [ITEM('pA', 1)], fulfillment: 'delivery', zoneId: 'beit_shemesh', couponCode: 'TEN10', useCredit: true }));
    assert.deepEqual([q.subtotal, q.total, q.creditApplied, q.amountDue, q.discountTotal], [90, 140, 90, 50, 10]);
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { couponCode: 'TEN10', useCredit: true })));
    assert.deepEqual([o.total, o.creditUsed, o.amountDue], [140, 90, 50]);
    // באיסוף – הזיכוי מכסה הכול, ולכן הקופון נספר כבר עכשיו (אין דף תשלום)
    const k = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { couponCode: 'TEN10', useCredit: true, fulfillment: 'pickup', address: undefined })));
    assert.deepEqual([k.status, k.total, k.creditUsed, k.amountDue], ['received', 90, 90, 0]);
    assert.equal((await docOf(env, 'coupons/TEN10')).usedCount, 1);
  });

  // ---------------- סבב 2 ----------------
  it('סבב 2, ליקוי 1: משלוח ידני שעוד לא נקבע – זיכוי שמכסה את המוצרים לא הופך את ההזמנה ל"התקבלה" בלי תשלום; המסלול הרגיל (דף תשלום)', async () => {
    const { CO } = inProcess();
    await mkCredit(env, 'cr_man', { amount: 500 });
    const q = await CO.getCheckoutQuote(rq('c_priv', { items: [ITEM('pA', 1)], fulfillment: 'delivery', zoneId: 'jerusalem_area', useCredit: true }));
    assert.equal(q.shippingStatus, 'manual');
    assert.deepEqual([q.creditApplied, q.amountDue, q.shippingPending], [100, 0, true]);
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true, zoneId: 'jerusalem_area' })));
    assert.equal(o.status, 'pending_payment', 'לא "התקבלה" לפני שהמשלוח נקבע');
    assert.ok(o.paymentUrl, 'יש דף תשלום');
    assert.deepEqual([o.creditUsed, o.amountDue], [100, 0]);
    const ev = await adminDb(env, async (db) => (await db.collection(`orders/${o.orderId}/order_events`).get()).docs.map((x) => x.data()));
    assert.deepEqual(ev.map((e) => [e.toStatus, e.data && e.data.payment]), [['pending_payment', undefined]]);
    const pd = await pay(o.orderId);
    assert.equal(pd.status, 'received', 'אחרי דף התשלום (מסגרת על החלק שבכרטיס) – התקבלה');
    assert.equal((await docOf(env, 'credits/cr_man')).remaining, 400);
    // באיסוף (המשלוח ידוע: 0) – כמו קודם, "התקבלה" מיד
    const k = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true, fulfillment: 'pickup', address: undefined })));
    assert.deepEqual([k.status, k.paymentUrl], ['received', null]);
  });

  it('סבב 2, ליקוי 2: 100 מוצרים + 50 משלוח, זיכוי 100 (מסגרת 50); המשלוח משתנה ל-0 – בסיום אין מסגרת פתוחה, והיא שוחררה פעם אחת', async () => {
    const { CO, OM, PM } = inProcess();
    await mkCredit(env, 'cr_rel', { amount: 100 });
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true })));
    assert.deepEqual([o.total, o.creditUsed, o.amountDue], [150, 100, 50]);
    await pay(o.orderId);
    let auths = (await paymentsOf(env, o.orderId)).filter((x) => !x.kind);
    assert.deepEqual(auths.map((x) => [x.status, x.authorizedAmount]), [['authorized', 50]], 'תנאי קיום: יש מסגרת של 50');
    await setDoc(env, 'orders/' + o.orderId, { status: 'stock_check' });
    // המשלוח משתנה ל-0 (כמו שהצוות קובע מחיר משלוח ידני): הסכום 100 ← "שינוי" ← אישור הלקוח בטלפון ← "יש הכול"
    await setDoc(env, `orders/${o.orderId}/order_pricing/main`, { shippingFee: 0, total: 100, shippingFeeSetBy: 'u_mgr' });
    assert.equal((await OM.confirmStock(rq('u_mgr', { orderId: o.orderId }))).result, 'approval_requested');
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: o.orderId, confirmed: true, amount: 100 }));
    PM._mock.reset();
    const c = await OM.confirmStock(rq('u_mgr', { orderId: o.orderId }));
    // חשבון בכלי: 100 − 100 זיכוי = 0 בכרטיס
    assert.deepEqual([c.result, c.total, c.chargedAmount], ['charged', 100, 0]);
    auths = (await paymentsOf(env, o.orderId)).filter((x) => !x.kind);
    assert.equal(auths.filter((x) => x.status === 'authorized').length, 0, 'אין רשומת auth authorized אחרי הסיום');
    assert.deepEqual(auths.map((x) => x.status), ['released']);
    assert.deepEqual(PM._mock.calls().map((x) => x.op), ['release'], 'פנייה אחת לספק – שחרור, בלי חיוב');
    const inv = (await invoicesOf(env, o.orderId)).find((i) => i.docType === 'tax_invoice_receipt');
    assert.deepEqual([inv.total, inv.creditPayment], [100, 100]);
    // ביטול אחר כך: אין מה לשחרר, הזיכוי חוזר
    const x = await OM.cancelOrder(rq('u_mgr', { orderId: o.orderId, reason: 'customer_request' }));
    assert.deepEqual([x.payment, x.creditReturned], ['none', 100]);
  });
  // === שלב 5.6א – התחלה === (מהבודק של 5.3 סבב 2, שבדק בבדיקה זמנית) כישלון שחרור המסגרת כש-due = 0
  it('5.6א: due = 0 והשחרור אצל הספק נכשל – נרשם refund_incomplete למנהל, ניסיון release_failed במסמך התשלום, והחשבונית עדיין מופקת', async () => {
    const { CO, OM, PM } = inProcess();
    await mkCredit(env, 'cr_relf', { amount: 100 });
    const o = await CO.createOrder(rq('c_priv', ORDER([ITEM('pA', 1)], { useCredit: true })));
    assert.deepEqual([o.total, o.creditUsed, o.amountDue], [150, 100, 50]);
    await pay(o.orderId);
    assert.deepEqual((await paymentsOf(env, o.orderId)).filter((x) => !x.kind).map((x) => [x.status, x.authorizedAmount]), [['authorized', 50]], 'תנאי קיום: יש מסגרת של 50');
    await setDoc(env, 'orders/' + o.orderId, { status: 'stock_check' });
    await setDoc(env, `orders/${o.orderId}/order_pricing/main`, { shippingFee: 0, total: 100, shippingFeeSetBy: 'u_mgr' });
    assert.equal((await OM.confirmStock(rq('u_mgr', { orderId: o.orderId }))).result, 'approval_requested');
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: o.orderId, confirmed: true, amount: 100 }));
    PM._mock.reset();
    PM._mock.force('release', 'failed', 'provider-down');
    const c = await OM.confirmStock(rq('u_mgr', { orderId: o.orderId }));
    assert.deepEqual([c.result, c.total, c.chargedAmount], ['charged', 100, 0]);
    assert.deepEqual(PM._mock.calls().map((x) => x.op), ['release'], 'ניסיון שחרור אחד, בלי חיוב');
    const auth = (await paymentsOf(env, o.orderId)).filter((x) => !x.kind);
    assert.equal(auth.length, 1);
    assert.equal(auth[0].status, 'authorized', 'השחרור נכשל – המסגרת לא מסומנת כמשוחררת');
    assert.ok((auth[0].attempts || []).some((a) => a.result === 'release_failed' && a.code === 'provider-down'), JSON.stringify(auth[0].attempts));
    const ev = await adminDb(env, async (db) => (await db.collection(`orders/${o.orderId}/order_events`).get()).docs.map((d) => d.data()));
    const inc = ev.filter((e) => e.action === 'refund_incomplete');
    assert.equal(inc.length, 1, JSON.stringify(ev.map((e) => e.action || e.type)));
    assert.deepEqual([inc[0].visibility, inc[0].actorRole], ['manager', 'system']);
    const inv = (await invoicesOf(env, o.orderId)).find((i) => i.docType === 'tax_invoice_receipt');
    assert.ok(inv, 'החשבונית הופקה למרות הכישלון');
    assert.deepEqual([inv.total, inv.creditPayment], [100, 100]);
    assert.equal((await docOf(env, 'orders/' + o.orderId)).status, 'awaiting_packing');
  });
  // === שלב 5.6א – סוף ===

  it('סבב 2: grantCredit עם אותו requestId פעמיים (גם במקביל) – זיכוי אחד; מזהה לא תקין נדחה; בלי requestId – כמו קודם', async () => {
    const C = CRL();
    const req = { customerUid: 'c_priv', amount: 20, reason: 'פיצוי', requestId: 'req-abcdef12' };
    const [a, b] = await Promise.all([C.grantCredit(rq('u_mgr', req)), C.grantCredit(rq('u_mgr', req))]);
    assert.equal(a.creditId, b.creditId);
    assert.equal((await creditsOf(env, 'c_priv')).length, 1);
    assert.equal((await C.grantCredit(rq('u_mgr', req))).duplicate, true);
    const grants = await adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', 'credit_grant').get()).size);
    assert.equal(grants, 1, 'רשומה אחת ביומן');
    assert.equal((await settle(C.grantCredit(rq('u_mgr', Object.assign({}, req, { requestId: 'x' }))))).reason, 'bad-input');
    await C.grantCredit(rq('u_mgr', { customerUid: 'c_priv', amount: 20, reason: 'עוד' }));
    assert.equal((await creditsOf(env, 'c_priv')).length, 2);
    assert.equal((await C.expireCredits(inProcess().db(), Date.now())).errors, 0);
  });
});

module.exports = { inProcess, seed, rq, settle, codeOf, adminDb, docOf, setDoc, ITEM, ORDER, pay, chargeAndInvoice, invoicesOf, paymentsOf, FAR };
