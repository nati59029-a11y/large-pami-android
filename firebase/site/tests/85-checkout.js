'use strict';
// שלב 1.5: קופה, זיהוי לקוח וסליקת דמה – מול אמולטור הפונקציות. נתוני דמו בלבד, ובלי שום פנייה לחברת סליקה.
// "שעון מדומה": בדיקות היחידה מקבלות "עכשיו" כפרמטר; בבדיקות האמולטור מזיזים אחורה את הזמנים שנשמרו במסמך
// (sentAt של קישור כניסה, createdAt של הזמנה) – וזה שקול להזזת השעון קדימה.

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const H = require('./helpers');
const PR = require('../functions/lib/pricing');
const PM = require('../functions/lib/payMock');
const matrix = require('./permissions-matrix.json');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
const fnUrl = (name) => `http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function callWith(name, bearer, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (bearer) headers.Authorization = 'Bearer ' + bearer;
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, error: json && json.error, message: json && json.error && json.error.message };
}
const call = (name, uid, data) => callWith(name, uid ? H.mockToken(uid) : null, data);

const AUTH = () => `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
async function signInCustom(customToken) {
  const r = await fetch(`${AUTH()}/identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: customToken, returnSecureToken: true }) });
  const j = await r.json();
  assert.ok(j.idToken, 'כניסה עם customToken: ' + JSON.stringify(j));
  j.uid = JSON.parse(Buffer.from(j.idToken.split('.')[1], 'base64url').toString()).user_id;
  return j;
}

const MAIL_LOG = path.join(os.tmpdir(), 'large-pami-mail.log');
function mails() {
  if (!fs.existsSync(MAIL_LOG)) return [];
  return fs.readFileSync(MAIL_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function lastLinkToken(email) {
  const m = mails().reverse().find((x) => x.to === email && x.kind === 'login_link');
  const t = m && /t=([A-Za-z0-9_-]{43})/.exec(m.text);
  return t ? t[1] : null;
}

// המפתח של הדמה, כמו בשרת: נגזר מהסוד של האמולטור (scripts/ensure-emulator-secrets.js)
const SERVER_SECRET = Buffer.from('dummy-backup-master-key-32-bytes').toString('base64');
async function webhook(msg, sig) {
  const raw = JSON.stringify(msg);
  const r = await fetch(fnUrl('paymentWebhook'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-mock-signature': sig === undefined ? PM.sign(PM.mockKey(SERVER_SECRET), raw) : sig }, body: raw });
  return { code: r.status, json: await r.json().catch(() => null) };
}

const FORBIDDEN = new Set(matrix.stage1.orderFieldContract.forbiddenFields);
const CARD_FIELDS = ['cardNumber', 'card', 'pan', 'cvv', 'cvc', 'expiry', 'last4', 'cardBrand', 'cardToken'];
function keysDeep(v, out, p) {
  if (Array.isArray(v)) v.forEach((x, i) => keysDeep(x, out, `${p}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push({ key: k, at: `${p}.${k}` }); keysDeep(x, out, `${p}.${k}`); }
  return out;
}

const ZONES = [
  { id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false },
  { id: 'jerusalem_area', name: 'ירושלים והסביבה', fee: null, freeFrom: null, manualFee: true, pickupOnly: false },
  { id: 'other', name: 'אחר', fee: null, freeFrom: null, manualFee: false, pickupOnly: true },
];
async function seed(env, limits) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', createdVia: type === 'customer_private' ? 'checkout' : 'manager', active: true }, extra));
    cust('c_priv', 'customer_private');
    cust('c_whl', 'customer_wholesale');
    cust('c_def', 'customer_wholesale');
    cust('c_min', 'customer_wholesale');
    b.set(db.doc('wholesale_terms/c_whl'), { discountPercent: 10, paymentTerms: 'card', deferredDays: null, maxInstallmentsOverride: null, shippingOverride: null, minOrderAmount: null, active: true });
    b.set(db.doc('wholesale_terms/c_def'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, maxInstallmentsOverride: 1, shippingOverride: null, minOrderAmount: null, active: true });
    b.set(db.doc('wholesale_terms/c_min'), { discountPercent: 0, paymentTerms: 'card', minOrderAmount: 500, active: true });
    const prod = (id, price, extra) => b.set(db.doc('products/' + id), Object.assign({ name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, deliveryAllowed: true }, extra));
    const v1 = (id, extra) => b.set(db.doc(`products/${id}/product_variants/v1`), Object.assign({ colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false }, extra));
    prod('pA', 100); v1('pA'); prod('pB', 50); v1('pB'); prod('pC', 30); v1('pC');
    prod('p299', 299); v1('p299'); prod('p300', 300); v1('p300'); prod('p640', 640); v1('p640');
    prod('p_off', 10, { active: false }); v1('p_off');
    prod('p_sold', 10); v1('p_sold', { soldOut: true });
    b.set(db.doc('wholesale_prices/pA'), { price: 80 }); b.set(db.doc('wholesale_prices/pB'), { price: 40 });
    b.set(db.doc('wholesale_terms/c_whl/prices/pA'), { price: 70 });
    b.set(db.doc('product_costs/pA'), { cost: 40 }); b.set(db.doc('product_costs/pB'), { cost: 20 });
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6, interestFree: true }, lead: { minLeadTimeHours: 48 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, customerSession: { loginLinkMinutes: 30 } });
    b.set(db.doc('settings/manager'), { limits: Object.assign({ paymentAttemptsPerHour: 5, loginLinksPerHourPerEmail: 3, loginLinkDailyCap: 20 }, limits) });
    // הזמנה ישנה של c_priv – "ההיסטוריה" שאסור לחשוף
    b.set(db.doc('orders/o_hist'), { orderNumber: '010126-1111', customerUid: 'c_priv', status: 'completed', contact: { name: 'היסטוריה', email: 'c_priv@example.invalid', phone: '050-1111111' }, address: { street: 'רחוב סודי 7', city: 'בית שמש' }, createdAt: '2026-01-01T10:00:00.000Z' });
    b.set(db.doc('orders/o_hist/order_pricing/main'), { total: 777.77 });
    await b.commit();
  });
}
async function docOf(env, p) {
  let v = null;
  await env.withSecurityRulesDisabled(async (c) => { const s = await c.firestore().doc(p).get(); v = s.exists ? s.data() : null; });
  return v;
}
async function setDoc(env, p, data) { await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(p).set(data, { merge: true }); }); }
async function allUnder(env, orderId) {
  const out = {};
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const o = await db.doc('orders/' + orderId).get();
    out['orders/' + orderId] = o.data();
    for (const sub of ['order_items', 'order_events', 'order_internal', 'attachments', 'order_pricing', 'order_costs']) {
      const s = await db.collection(`orders/${orderId}/${sub}`).get();
      for (const d of s.docs) out[`orders/${orderId}/${sub}/${d.id}`] = d.data();
    }
  });
  return out;
}
async function sessionsOf(env, field, value) {
  let v = [];
  await env.withSecurityRulesDisabled(async (c) => { v = (await c.firestore().collection('customer_sessions').where(field, '==', value).get()).docs.map((d) => Object.assign({ _id: d.id }, d.data())); });
  return v;
}
const ITEM = (productId, packs, extra) => Object.assign({ productId, variantId: 'v1', packs }, extra);
const ORDER = (items, extra) => Object.assign({
  items, fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' },
  contact: { name: 'דמו – קונה', phone: '050-0000000', email: `buyer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.invalid` }, installments: 1, termsAccepted: true,
}, extra);
async function payViaPage(orderId, token, action) {
  const url = fnUrl('mockPaymentPage');
  const g = await fetch(`${url}?o=${orderId}&t=${token}`);
  const html = await g.text();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `o=${orderId}&t=${token}&action=${action || 'approve'}` });
  return { getStatus: g.status, html, postStatus: r.status, postHtml: await r.text() };
}

// ---------------- בדיקות יחידה: ספריית המחיר והספק בדמה (בלי אמולטור) ----------------
describe('שלב 1.5 – בדיקות יחידה (pricing.js, payMock.js)', () => {
  const BS = ZONES[0];
  it('(א) משלוח: 299 ← 50. 300 ← חינם. 640 ← חינם. ירושלים ← העובד קובע. איסוף ← 0', () => {
    assert.deepEqual(PR.shippingFee(29900, 'delivery', BS), { fee: 5000, status: 'fee' });
    assert.deepEqual(PR.shippingFee(30000, 'delivery', BS), { fee: 0, status: 'free' });
    assert.deepEqual(PR.shippingFee(64000, 'delivery', BS), { fee: 0, status: 'free' });
    assert.deepEqual(PR.shippingFee(10000, 'delivery', ZONES[1]), { fee: null, status: 'manual' });
    assert.deepEqual(PR.shippingFee(10000, 'pickup', BS), { fee: 0, status: 'pickup' });
    assert.deepEqual(PR.shippingFee(10000, 'delivery', BS, { fee: 20, freeFrom: null }), { fee: 2000, status: 'fee' }, 'תנאי משלוח אישי של סיטונאי גובר');
  });
  it('(א) תשלומים: 299 ← 1. 640 ← 2. 900 ← 3. 2,500 ← 6', () => {
    const pay = { amountPerInstallment: 300, maxInstallments: 6 };
    assert.deepEqual([29900, 64000, 90000, 250000].map((t) => PR.maxInstallments(t, pay)), [1, 2, 3, 6]);
    assert.equal(PR.maxInstallments(250000, pay, 1), 1, 'maxInstallmentsOverride של סיטונאי');
  });
  it('(ד) 3 דרכי המחיר של הסיטונאי, ולקוח פרטי – תמיד מחיר פרטי', () => {
    const p = { pricePrivate: 100 };
    assert.deepEqual(PR.unitPrice(p, { wholesale: true, personalPrice: 70, basePrice: 80, discountPercent: 10 }), { unit: 7000, priceSource: 'wholesale_personal' });
    assert.deepEqual(PR.unitPrice(p, { wholesale: true, basePrice: 80, discountPercent: 10 }), { unit: 7200, priceSource: 'wholesale_base_discount', discountPercent: 10 });
    // בלי מחיר סיטונאי: המחיר הפרטי בלי מע"מ (מחירי סיטונאי בלי מע"מ – עודכן 29.10, החלטת המשתמש). 100 ÷ 1.18 = 84.75
    assert.deepEqual(PR.unitPrice(p, { wholesale: true, discountPercent: 10, vatPct: 18 }), { unit: 8475, priceSource: 'private_fallback' });
    assert.equal(PR.unitPrice(p, { wholesale: true, discountPercent: 10, vatPct: null }), null, 'בלי מע"מ ידוע – אין מחיר (לא ממציאים)');
    assert.deepEqual(PR.unitPrice(p, null), { unit: 10000, priceSource: 'private' });
    assert.equal(PR.unitPrice({ pricePrivate: 24.9 }, { wholesale: true, basePrice: 19.99, discountPercent: 7.5 }).unit, 1849); // 1999 × 0.925 = 1849.075
  });
  it('רווח: מכירה כולל מע"מ פחות עלות כולל מע"מ, בלי משלוח', () => {
    // 2 חבילות × 100 ₪ (כולל מע"מ), עלות 40 ₪ בלי מע"מ לחבילה ← עלות 80, עם מע"מ 94.40, רווח 105.60 (52.8%)
    assert.deepEqual(PR.profitOf([{ lineTotal: 20000, packs: 2, unitCost: 4000 }], 18), { sale: 20000, costEx: 8000, costInc: 9440, profit: 10560, profitPercent: 52.8 });
    assert.equal(PR.profitOf([{ lineTotal: 20000, packs: 2, unitCost: null }], 18).profit, null, 'בלי עלות – אין רווח (לא ממציאים)');
  });
  it('(ח) הספק mock נכשל כש-SITE_ENV=prod, בפרויקט largpeami, ומחוץ לאמולטור / פרויקט בדיקה', () => {
    assert.match(PM.mockBlockedReason({ SITE_ENV: 'prod', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-largpeami' }), /SITE_ENV=prod/);
    assert.match(PM.mockBlockedReason({ FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'largpeami' }), /largpeami/);
    assert.match(PM.mockBlockedReason({ GCLOUD_PROJECT: 'some-other-project' }), /רק באמולטור או בפרויקט בדיקה/);
    assert.equal(PM.mockBlockedReason({ FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-largpeami' }), null);
    assert.equal(PM.mockBlockedReason({ GCLOUD_PROJECT: 'largpeami-test-f4691', SITE_ENV: 'test' }), null);
    for (const p of ['largpeami-test', 'acme-test', 'largpeami-prod-test']) {
      assert.match(PM.mockBlockedReason({ GCLOUD_PROJECT: p, SITE_ENV: 'test' }), /רק באמולטור או בפרויקט בדיקה/, p + ' – רק פרויקט הבדיקה בשמו המדויק');
    }
  });
  it('יומן המיילים (MAIL_PROVIDER=log) נחסם בפרויקט שמסתיים ב-test ואינו פרויקט הבדיקה', async () => {
    const mail = require('../functions/lib/mail');
    const keys = ['MAIL_PROVIDER', 'GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'FUNCTIONS_EMULATOR', 'SITE_ENV'];
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    try {
      for (const k of keys) delete process.env[k];
      process.env.MAIL_PROVIDER = 'log';
      for (const p of ['largpeami-test', 'acme-test', 'largpeami-prod-test']) {
        process.env.GCLOUD_PROJECT = p;
        assert.deepEqual(await mail.sendMail({ to: 'x@example.com', kind: 't', subject: 's', text: 't' }), { sent: false, provider: 'log', reason: 'log-not-allowed-here' }, p);
      }
    } finally {
      for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
    }
  });
  it('חתימה בדמה: הודעה ששונתה אחרי החתימה, או חתימה במפתח אחר – לא עוברת', () => {
    const k = PM.mockKey('secret-a-0123456789');
    const raw = JSON.stringify({ amount: 100 });
    assert.ok(PM.verify(k, raw, PM.sign(k, raw)));
    assert.ok(!PM.verify(k, JSON.stringify({ amount: 1 }), PM.sign(k, raw)));
    assert.ok(!PM.verify(PM.mockKey('secret-b-0123456789'), raw, PM.sign(k, raw)));
    assert.ok(!PM.verify(k, raw, 'zz'));
  });
});

// ---------------- מול האמולטור ----------------
describe('שלב 1.5 – קופה, לקוח וסליקת דמה (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => { await seed(env); });

  it('(א) getCheckoutQuote: 299 ← משלוח 50, 300 ו-640 ← חינם; תשלומים 349 ← 1, 640 ← 2, 900 ← 3, 2,500 ← 6', async () => {
    const q = async (items, extra) => (await call('getCheckoutQuote', null, Object.assign({ items, fulfillment: 'delivery', zoneId: 'beit_shemesh' }, extra))).result;
    const a = await q([ITEM('p299', 1)]);
    assert.deepEqual([a.subtotal, a.shippingFee, a.total, a.maxInstallments], [299, 50, 349, 1]);
    const b = await q([ITEM('p300', 1)]);
    assert.deepEqual([b.shippingFee, b.shippingStatus, b.total], [0, 'free', 300]);
    const c = await q([ITEM('p640', 1)]);
    assert.deepEqual([c.shippingFee, c.total, c.maxInstallments], [0, 640, 2]);
    assert.equal((await q([ITEM('p300', 3)])).maxInstallments, 3);
    assert.equal((await q([ITEM('pA', 25)])).maxInstallments, 6); // 2,500
    const j = await q([ITEM('pA', 1)], { zoneId: 'jerusalem_area' });
    assert.deepEqual([j.shippingFee, j.shippingStatus], [null, 'manual']);
    const pk = await q([ITEM('pA', 1)], { fulfillment: 'pickup', zoneId: undefined });
    assert.deepEqual([pk.shippingFee, pk.total], [0, 100]);
    const other = await call('getCheckoutQuote', null, { items: [ITEM('pA', 1)], fulfillment: 'delivery', zoneId: 'other' });
    assert.equal(other.status, 'INVALID_ARGUMENT');
    assert.match(other.message, /רק איסוף/);
  });

  it('(ב) מחיר ששונה בדפדפן לא משנה את הסכום: מחירים בעגלה ובבקשה – מתעלמים מהם', async () => {
    const honest = await call('createOrder', null, ORDER([ITEM('pA', 2)]));
    const forged = await call('createOrder', null, ORDER([ITEM('pA', 2, { price: 1, unitPrice: 0.01, lineTotal: 0.02, priceSource: 'wholesale_personal', discountPercent: 99 })], { total: 1, subtotal: 1, shippingFee: 0, prices: { pA: 1 } }));
    assert.equal(forged.status, 'OK', forged.message);
    const pH = await docOf(env, `orders/${honest.result.orderId}/order_pricing/main`);
    const pF = await docOf(env, `orders/${forged.result.orderId}/order_pricing/main`);
    assert.deepEqual([pF.subtotal, pF.shippingFee, pF.total, pF.items[0].unitPrice, pF.items[0].priceSource], [200, 50, 250, 100, 'private']);
    assert.deepEqual([pH.total, pH.items[0].unitPrice], [pF.total, pF.items[0].unitPrice]);
    assert.equal(forged.result.total, 250);
    // ותשלום בדמה על סכום אחר מהמחושב – נדחה
    const w = await webhook({ provider: 'mock', event: 'authorized', orderId: forged.result.orderId, amount: 100, installments: 1, providerTxId: 'mock_forged_1', ts: Date.now() });
    assert.equal(w.code, 400);
    assert.equal(w.json.error, 'amount-mismatch');
    assert.equal((await docOf(env, 'orders/' + forged.result.orderId)).status, 'pending_payment');
    // שדה לא מוכר (שאינו מחיר) – נדחה
    const bad = await call('createOrder', null, ORDER([ITEM('pA', 1, { hack: 1 })]));
    assert.equal(bad.status, 'INVALID_ARGUMENT');
  });

  it('(ג) לקוח פרטי מקבל מחיר פרטי גם כשהוא שולח "אני סיטונאי" (והמחיר הסיטונאי קיים במסד)', async () => {
    assert.equal((await docOf(env, 'wholesale_prices/pA')).price, 80); // תנאי קיום
    assert.equal((await docOf(env, 'wholesale_terms/c_whl/prices/pA')).price, 70);
    for (const uid of ['c_priv', null, 'u_emp']) {
      const q = await call('getCheckoutQuote', uid, { items: [ITEM('pA', 1), ITEM('pB', 1)], fulfillment: 'pickup', customerType: 'customer_wholesale', isWholesale: true, role: 'customer_wholesale' });
      assert.equal(q.status, 'OK', q.message);
      assert.deepEqual(q.result.lines.map((l) => l.unitPrice), [100, 50], String(uid));
      assert.ok(!JSON.stringify(q.result).match(/\b(70|80|72|40|36)\b/), 'אין מחיר סיטונאי בתשובה');
    }
    const o = await call('createOrder', 'c_priv', ORDER([ITEM('pA', 1)], { customerType: 'customer_wholesale', fulfillment: 'pickup' }));
    assert.equal(o.status, 'OK', o.message);
    const p = await docOf(env, `orders/${o.result.orderId}/order_pricing/main`);
    assert.deepEqual([p.items[0].unitPrice, p.items[0].priceSource], [100, 'private']);
    assert.equal((await docOf(env, 'orders/' + o.result.orderId)).customerType, 'customer_private');
  });

  it('(ד) סיטונאי חייב לקבל כל אחת מ-3 דרכי המחיר: אישי, בסיס פחות הנחה, ופרטי כשאין מחיר סיטונאי', async () => {
    const q = await call('getCheckoutQuote', 'c_whl', { items: [ITEM('pA', 1), ITEM('pB', 1), ITEM('pC', 1)], fulfillment: 'pickup' });
    assert.equal(q.status, 'OK', q.message);
    // מחירי הסיטונאי בלי מע"מ (עודכן 29.10): אישי 70, בסיס 40 פחות 10% = 36, ובלי מחיר סיטונאי – 30 ÷ 1.18 = 25.42
    assert.deepEqual(q.result.lines.map((l) => l.unitPrice), [70, 36, 25.42]);
    const o = await call('createOrder', 'c_whl', ORDER([ITEM('pA', 1), ITEM('pB', 1), ITEM('pC', 1)], { fulfillment: 'pickup' }));
    assert.equal(o.status, 'OK', o.message);
    const p = await docOf(env, `orders/${o.result.orderId}/order_pricing/main`);
    assert.deepEqual(p.items.map((x) => [x.unitPrice, x.priceSource]), [[70, 'wholesale_personal'], [36, 'wholesale_base_discount'], [25.42, 'private_fallback']]);
    // 131.42 בלי מע"מ ← 155.08 כולל מע"מ
    assert.deepEqual([p.pricesIncludeVat, p.subtotalExVat, p.vatAmount, p.subtotal, p.total], [false, 131.42, 23.66, 155.08, 155.08]);
    // סיטונאי שהושבת (עודכן 29.10, החלטת המשתמש): ממשיך לקבל את המחירים שלו, ורק שליחת ההזמנה נחסמת
    await setDoc(env, 'customers/c_whl', { active: false });
    const off = await call('getCheckoutQuote', 'c_whl', { items: [ITEM('pA', 1)], fulfillment: 'pickup' });
    assert.equal(off.result.lines[0].unitPrice, 70);
  });

  it('תשלום בדמה: דף הסליקה (בלי שדות כרטיס) ← אישור ← "התקבלה" עם מסגרת; רווח ומע"מ נשמרים בהזמנה', async () => {
    const o = await call('createOrder', null, ORDER([ITEM('pA', 2)], { fulfillment: 'pickup' }));
    assert.equal(o.status, 'OK', o.message);
    assert.equal(o.result.status, 'pending_payment');
    assert.match(o.result.paymentUrl, /\/mockPaymentPage\?o=/);
    const pay = await payViaPage(o.result.orderId, o.result.accessToken, 'approve');
    assert.equal(pay.getStatus, 200);
    assert.match(pay.html, /200/);
    assert.ok(!/name="(card|cc|cvv|pan)/i.test(pay.html), 'אין שדות כרטיס בדף הדמה');
    assert.match(pay.postHtml, /התשלום אושר/);
    const ord = await docOf(env, 'orders/' + o.result.orderId);
    assert.equal(ord.status, 'received');
    let pays = [];
    await env.withSecurityRulesDisabled(async (c) => { pays = (await c.firestore().collection('payments').where('orderId', '==', o.result.orderId).get()).docs.map((d) => d.data()); });
    assert.equal(pays.length, 1);
    assert.deepEqual([pays[0].status, pays[0].provider, pays[0].authorizedAmount], ['authorized', 'mock', 200]);
    for (const k of keysDeep(pays[0], [], 'payment')) assert.ok(!CARD_FIELDS.includes(k.key), 'פרט כרטיס נשמר: ' + k.at);
    const pr = await docOf(env, `orders/${o.result.orderId}/order_pricing/main`);
    assert.deepEqual([pr.vatPercent, pr.authorizedAmount], [18, 200]);
    const cs = await docOf(env, `orders/${o.result.orderId}/order_costs/main`);
    assert.deepEqual([cs.vatPercent, cs.saleTotal, cs.totalCost, cs.totalCostWithVat, cs.profit, cs.profitPercent], [18, 200, 80, 94.4, 105.6, 52.8]);
    // הודעה נוספת עם אותו מזהה – בלי שינוי; חתימה לא נכונה – 401
    const msg = { provider: 'mock', event: 'authorized', orderId: o.result.orderId, amount: 20000, installments: 1, providerTxId: 'mock_dup_000001', ts: Date.now() };
    assert.equal((await webhook(msg, '0'.repeat(64))).code, 401);
    assert.equal((await webhook(msg)).code, 409, 'הזמנה ששולמה לא משתנה שוב');
    // רווח עם משלוח: המשלוח לא נכנס לרווח
    const o2 = await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    const cs2 = await docOf(env, `orders/${o2.result.orderId}/order_costs/main`);
    assert.equal((await docOf(env, `orders/${o2.result.orderId}/order_pricing/main`)).total, 150);
    assert.deepEqual([cs2.saleTotal, cs2.profit], [100, 52.8]);
  });

  it('החוזה (עודכן 29.10): אף מסמך שעובד קורא (orders, order_items, order_pricing, order_events, order_internal, attachments) לא מכיל שדה עלות או רווח', async () => {
    const ids = [];
    for (const [uid, items] of [[null, [ITEM('pA', 2)]], ['c_priv', [ITEM('pB', 1)]], ['c_whl', [ITEM('pA', 1), ITEM('pB', 1), ITEM('pC', 1)]], ['c_def', [ITEM('pA', 1)]]]) {
      const o = await call('createOrder', uid, ORDER(items, { zoneId: 'jerusalem_area' }));
      assert.equal(o.status, 'OK', o.message);
      ids.push(o.result.orderId);
      if (o.result.status === 'pending_payment') await payViaPage(o.result.orderId, o.result.accessToken, 'approve');
    }
    // גם הזמנה שבוטלה (נזנחה) ותשלום שנדחה
    const ab = await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    await payViaPage(ab.result.orderId, ab.result.accessToken, 'decline');
    await setDoc(env, 'orders/' + ab.result.orderId, { createdAt: new Date(Date.now() - 61 * 60000).toISOString() });
    await call('getOrderByAccessToken', null, { token: ab.result.accessToken });
    ids.push(ab.result.orderId);
    // עודכן 29.10 (החלטת המשתמש): גם order_pricing קריא לעובד – ובו אסור שדה עלות או רווח
    const staffReadable = /^orders\/[^/]+(\/(order_items|order_events|order_internal|attachments|order_pricing)\/[^/]+)?$/;
    let checked = 0;
    for (const id of ids) {
      const all = await allUnder(env, id);
      assert.ok(all[`orders/${id}/order_pricing/main`] && all[`orders/${id}/order_costs/main`], 'המחירים והעלות קיימים – במקום הנכון');
      for (const [p, data] of Object.entries(all)) {
        if (!staffReadable.test(p)) continue;
        checked++;
        const hits = keysDeep(data, [], p).filter((k) => FORBIDDEN.has(k.key));
        assert.deepEqual(hits, [], 'שדה עלות או רווח במסמך שעובד קורא: ' + p);
      }
    }
    assert.ok(checked >= 20, 'נבדקו ' + checked + ' מסמכים');
    console.log(`# חוזה השדות: ${checked} מסמכים שעובד קורא, ב-${ids.length} הזמנות – אין בהם שדה עלות או רווח`);
  });

  it('לקוח חדש: הכרטיס נפתח אחרי התשלום, אבל המכשיר מתחבר רק בקישור שנשלח למייל שבכרטיס (סבב 1)', async () => {
    const o = await call('createOrder', null, ORDER([ITEM('pA', 1)], { fulfillment: 'pickup' }));
    const email = (await docOf(env, 'orders/' + o.result.orderId)).contact.email;
    await payViaPage(o.result.orderId, o.result.accessToken);
    const ord = await docOf(env, 'orders/' + o.result.orderId);
    assert.ok(ord.customerUid);
    const c = await docOf(env, 'customers/' + ord.customerUid);
    assert.deepEqual([c.type, c.createdVia, c.email, c.active], ['customer_private', 'checkout', email, true]);
    for (let i = 0; i < 2; i++) {
      const g = await call('getOrderByAccessToken', null, { token: o.result.accessToken });
      assert.equal(g.status, 'OK', g.message);
      assert.ok(!('customToken' in g.result), 'דף ההזמנה לא מחבר את המכשיר לכרטיס');
    }
    assert.equal((await sessionsOf(env, 'customerUid', ord.customerUid)).filter((x) => x.kind === 'device').length, 0);
    const t = lastLinkToken(email);
    assert.ok(t, 'נשלח קישור כניסה למייל שבכרטיס');
    const r = await call('redeemLoginLink', null, { token: t });
    assert.equal((await signInCustom(r.result.customToken)).uid, ord.customerUid);
    assert.ok(mails().some((m) => m.to === email && m.kind === 'order_received'));
    assert.ok(mails().some((m) => m.to === email && m.kind === 'new_device'), '"לא אתם?" – הודעה על כניסה ממכשיר חדש');
  });

  it('(ז) הזמנה עם מייל קיים: נרשמת בכרטיס הקיים, המכשיר לא מתחבר, ולא נחשפים היסטוריה ופרטים', async () => {
    const mk = () => ORDER([ITEM('pB', 1)], { fulfillment: 'pickup', contact: { name: 'מתחזה', phone: '050-9999999', email: 'C_PRIV@example.invalid' } });
    const fresh = await call('createOrder', null, ORDER([ITEM('pB', 1)], { fulfillment: 'pickup' }));
    const o = await call('createOrder', null, mk());
    assert.equal(o.status, 'OK', o.message);
    assert.deepEqual(Object.keys(o.result).sort(), Object.keys(fresh.result).sort(), 'אותה תשובה כמו למייל חדש');
    await payViaPage(o.result.orderId, o.result.accessToken);
    await payViaPage(fresh.result.orderId, fresh.result.accessToken);
    assert.equal((await docOf(env, 'orders/' + o.result.orderId)).customerUid, 'c_priv', 'נרשמה בכרטיס הקיים');
    const g = await call('getOrderByAccessToken', null, { token: o.result.accessToken });
    const gf = await call('getOrderByAccessToken', null, { token: fresh.result.accessToken });
    assert.ok(!('customToken' in g.result), 'המכשיר לא מתחבר לכרטיס הקיים');
    assert.deepEqual(Object.keys(g.result).sort(), Object.keys(gf.result).sort());
    const txt = JSON.stringify(g.result);
    for (const secret of ['010126-1111', '777.77', 'רחוב סודי', 'היסטוריה', '050-1111111', 'c_priv@example.invalid', 'o_hist']) assert.ok(!txt.includes(secret), 'נחשף: ' + secret);
    assert.equal(g.result.items.length, 1);
    // ההזמנה לא נתנה למתחזה שום חיבור; הקישור במייל נשלח לבעל המייל האמיתי
    assert.equal((await sessionsOf(env, 'customerUid', 'c_priv')).filter((x) => x.kind === 'device').length, 0);
  });

  it('(ה) קישור כניסה: עובד פעם אחת בלבד, ופג אחרי 30 דקות (שעון מדומה); מייל לא רשום – אותה תשובה', async () => {
    const r = await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    assert.equal(r.status, 'OK', r.message);
    const unknown = await call('sendLoginLink', null, { email: 'nobody-here@example.invalid' });
    assert.deepEqual(unknown.result, r.result, 'אותה תשובה – לא מגלה מי לקוח');
    assert.equal((await sessionsOf(env, 'email', 'nobody-here@example.invalid')).length, 0);
    const t1 = lastLinkToken('c_priv@example.invalid');
    assert.ok(t1);
    const a = await call('redeemLoginLink', null, { token: t1, deviceLabel: 'בדיקה' });
    assert.equal(a.status, 'OK', a.message);
    assert.ok(a.result.customToken);
    assert.equal((await signInCustom(a.result.customToken)).uid, 'c_priv');
    const again = await call('redeemLoginLink', null, { token: t1 });
    assert.equal(again.status, 'PERMISSION_DENIED');
    assert.match(again.message, /כבר נוצל או שפג תוקפו/);
    // שעון מדומה: קישור שנשלח לפני 31 דקות – פג; לפני 29 דקות – עובד
    await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    const t2 = lastLinkToken('c_priv@example.invalid');
    const s2 = (await sessionsOf(env, 'email', 'c_priv@example.invalid')).find((x) => x.kind === 'login_link' && !x.usedAt);
    await setDoc(env, 'customer_sessions/' + s2._id, { sentAt: new Date(Date.now() - 31 * 60000).toISOString() });
    assert.equal((await call('redeemLoginLink', null, { token: t2 })).status, 'PERMISSION_DENIED');
    await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    const t3 = lastLinkToken('c_priv@example.invalid');
    const s3 = (await sessionsOf(env, 'email', 'c_priv@example.invalid')).find((x) => x.kind === 'login_link' && !x.usedAt && x._id !== s2._id);
    await setDoc(env, 'customer_sessions/' + s3._id, { sentAt: new Date(Date.now() - 29 * 60000).toISOString() });
    assert.equal((await call('redeemLoginLink', null, { token: t3 })).status, 'OK');
    // במסד נשמרת רק טביעה של הקוד
    assert.ok(!JSON.stringify(await sessionsOf(env, 'email', 'c_priv@example.invalid')).includes(t3));
    // מגבלה: 3 קישורים בשעה למייל. הרביעי – אותה תשובה, ולא נשלח
    const n0 = (await sessionsOf(env, 'email', 'c_priv@example.invalid')).filter((x) => x.kind === 'login_link').length;
    assert.equal(n0, 3);
    const r4 = await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    assert.deepEqual(r4.result, r.result);
    assert.equal((await sessionsOf(env, 'email', 'c_priv@example.invalid')).filter((x) => x.kind === 'login_link').length, 3);
  });

  it('(ו) "התנתק מכל המכשירים" מבטל את כל המכשירים והקישורים, וחיבור קיים נחסם', async () => {
    const devices = [];
    for (let i = 0; i < 2; i++) {
      await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
      const r = await call('redeemLoginLink', null, { token: lastLinkToken('c_priv@example.invalid'), deviceLabel: 'מכשיר ' + (i + 1) });
      devices.push(await signInCustom(r.result.customToken));
    }
    await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    const unused = lastLinkToken('c_priv@example.invalid');
    // לפני: החיבור עובד
    assert.equal((await callWith('getCheckoutQuote', devices[0].idToken, { items: [ITEM('pA', 1)], fulfillment: 'pickup' })).status, 'OK');
    await new Promise((r) => setTimeout(r, 1100));
    const rv = await callWith('revokeAllSessions', devices[1].idToken, {});
    assert.equal(rv.status, 'OK', rv.message);
    assert.equal(rv.result.revoked, 5); // 2 מכשירים + 3 קישורים
    const ss = await sessionsOf(env, 'customerUid', 'c_priv');
    assert.ok(ss.length >= 5 && ss.every((x) => x.revokedAt), 'כל המכשירים והקישורים בוטלו');
    assert.equal((await call('redeemLoginLink', null, { token: unused })).status, 'PERMISSION_DENIED', 'קישור שלא נוצל – כבר לא עובד');
    for (const d of devices) {
      assert.equal((await callWith('getCheckoutQuote', d.idToken, { items: [ITEM('pA', 1)], fulfillment: 'pickup' })).status, 'UNAUTHENTICATED', 'החיבור הישן נחסם');
    }
    assert.equal((await call('revokeAllSessions', null, {})).status, 'UNAUTHENTICATED');
    assert.equal((await call('revokeAllSessions', 'u_emp', {})).status, 'PERMISSION_DENIED');
  });

  it('(ט) תשלום שלא הושלם תוך pendingPaymentTimeoutMinutes מבוטל עם payment_abandoned (שעון מדומה)', async () => {
    const a = await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    const b = await call('createOrder', null, ORDER([ITEM('pB', 1)]));
    const c = await call('createOrder', null, ORDER([ITEM('pC', 1)]));
    await setDoc(env, 'orders/' + a.result.orderId, { createdAt: new Date(Date.now() - 61 * 60000).toISOString() });
    await setDoc(env, 'orders/' + b.result.orderId, { createdAt: new Date(Date.now() - 59 * 60000).toISOString() });
    await setDoc(env, 'orders/' + c.result.orderId, { createdAt: new Date(Date.now() - 90 * 60000).toISOString() });
    const g = await call('getOrderByAccessToken', null, { token: a.result.accessToken });
    assert.deepEqual([g.result.status, g.result.cancelReason], ['cancelled', 'payment_abandoned']);
    assert.equal((await docOf(env, 'orders/' + b.result.orderId)).status, 'pending_payment', '59 דקות – עוד לא');
    // הזמנה שאף אחד לא פתח – מבוטלת בסריקה שרצה בכל createOrder
    await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    const cc = await docOf(env, 'orders/' + c.result.orderId);
    assert.deepEqual([cc.status, cc.cancelReason], ['cancelled', 'payment_abandoned']);
    // תשלום שמגיע אחרי הביטול – לא מחזיר את ההזמנה לחיים
    const page = await payViaPage(a.result.orderId, a.result.accessToken);
    assert.match(page.postHtml, /שולמה או בוטלה|עבר הזמן/);
    const w = await webhook({ provider: 'mock', event: 'authorized', orderId: c.result.orderId, amount: 8000, installments: 1, providerTxId: 'mock_late_00001', ts: Date.now() });
    assert.equal(w.code, 409);
    assert.equal((await docOf(env, 'orders/' + c.result.orderId)).status, 'cancelled');
  });

  it('סיטונאי בשוטף: ישר ל"התקבלה", בלי סליקה; מינימום הזמנה; מוצר שאזל או לא פעיל – נדחה', async () => {
    const d = await call('createOrder', 'c_def', ORDER([ITEM('pA', 1)], { fulfillment: 'pickup' }));
    assert.equal(d.status, 'OK', d.message);
    assert.deepEqual([d.result.status, d.result.paymentUrl], ['received', null]);
    const m = await call('createOrder', 'c_min', ORDER([ITEM('pA', 1)], { fulfillment: 'pickup' }));
    assert.equal(m.status, 'FAILED_PRECONDITION');
    assert.match(m.message, /מינימום הזמנה: 500/);
    for (const [items, re] of [[[ITEM('p_sold', 1)], /אזל/], [[ITEM('p_off', 1)], /לא זמין/], [[{ productId: 'pA', packs: 1 }], /לבחור צבע/], [[ITEM('pA', 0)], /חבילות/]]) {
      const r = await call('getCheckoutQuote', null, { items, fulfillment: 'pickup' });
      assert.equal(r.status, 'INVALID_ARGUMENT');
      assert.match(r.message, re);
    }
    const noTerms = await call('createOrder', null, ORDER([ITEM('pA', 1)], { termsAccepted: false }));
    assert.match(noTerms.message, /תקנון/);
    const inst = await call('createOrder', null, ORDER([ITEM('pA', 1)], { installments: 2 }));
    assert.equal(inst.status, 'INVALID_ARGUMENT', 'יותר תשלומים מהמותר');
  });

  // ---------------- תיקוני סבב 1 ----------------
  it('סבב 1, ליקוי 1: חטיפה לפי מייל – תוקף שהזמין ראשון עם מייל של הקורבן לא רואה את ההזמנה של הקורבן', async () => {
    const victim = `victim-${Date.now()}@example.invalid`;
    const contact = (name) => ({ name, phone: '050-1234567', email: victim });
    // 1. התוקף מזמין ומשלם עם המייל של הקורבן (שעוד לא רשום)
    const atk = await call('createOrder', null, ORDER([ITEM('pB', 1)], { fulfillment: 'pickup', contact: contact('תוקף') }));
    await payViaPage(atk.result.orderId, atk.result.accessToken);
    const g = await call('getOrderByAccessToken', null, { token: atk.result.accessToken });
    assert.ok(!('customToken' in g.result), 'התוקף לא מקבל חיבור לכרטיס');
    const cardUid = (await docOf(env, 'orders/' + atk.result.orderId)).customerUid;
    // 2. הקורבן מזמין עם הכתובת שלו
    const vic = await call('createOrder', null, ORDER([ITEM('pA', 1)], { address: { street: 'כתובת הקורבן 5', city: 'בית שמש' }, contact: contact('הקורבן') }));
    await payViaPage(vic.result.orderId, vic.result.accessToken);
    assert.equal((await docOf(env, 'orders/' + vic.result.orderId)).customerUid, cardUid);
    // 3. מה שיש לתוקף: הטוקן של ההזמנה שלו, ובקשת "שלחו לי קישור" – והקישור מגיע רק לקורבן
    const g2 = await call('getOrderByAccessToken', null, { token: atk.result.accessToken });
    const txt = JSON.stringify(g2.result);
    for (const secret of ['כתובת הקורבן', vic.result.orderNumber, '150']) assert.ok(!txt.includes(secret), 'נחשף לתוקף: ' + secret);
    const sl = await call('sendLoginLink', null, { email: victim });
    assert.ok(!JSON.stringify(sl.result).match(/[A-Za-z0-9_-]{43}/), 'הקישור לא מוחזר בתשובה');
    assert.ok(mails().filter((m) => m.kind === 'login_link').every((m) => m.to !== 'attacker@example.invalid'));
    assert.equal((await sessionsOf(env, 'customerUid', cardUid)).filter((x) => x.kind === 'device').length, 0, 'אף מכשיר לא חובר לכרטיס');
    // התוקף, גם אם הוא מחובר באתר כמשתמש כלשהו, לא קורא את ההזמנה של הקורבן דרך הכללים
    const ctx = env.authenticatedContext('attacker_uid', { email: 'attacker@example.invalid' });
    await assert.rejects(ctx.firestore().doc('orders/' + vic.result.orderId).get());
  });

  it('סבב 1, ליקוי 2: קישור כניסה נשלח רק למייל שרשום בכרטיס, גם כשהלקוח המחובר הקליד מייל אחר', async () => {
    const other = `other-${Date.now()}@example.invalid`;
    const o = await call('createOrder', 'c_priv', ORDER([ITEM('pA', 1)], { fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: other } }));
    assert.equal(o.status, 'OK', o.message);
    await payViaPage(o.result.orderId, o.result.accessToken);
    assert.equal((await docOf(env, 'orders/' + o.result.orderId)).customerUid, 'c_priv');
    assert.equal(lastLinkToken(other), null, 'למייל האחר לא נשלח קישור כניסה');
    assert.ok(lastLinkToken('c_priv@example.invalid'), 'הקישור נשלח למייל שבכרטיס');
    assert.ok((await sessionsOf(env, 'customerUid', 'c_priv')).every((x) => x.email === 'c_priv@example.invalid'));
  });

  it('סבב 1, ליקוי 3: כרטיס חסום (orderBlock.active) – createOrder נדחה בעברית (הצעת מחיר עובדת)', async () => {
    await setDoc(env, 'customers/c_def', { orderBlock: { active: true } });
    const r = await call('createOrder', 'c_def', ORDER([ITEM('pA', 1)], { fulfillment: 'pickup' }));
    assert.equal(r.status, 'FAILED_PRECONDITION');
    assert.match(r.message, /הכרטיס חסום/);
    assert.equal(r.error.details.reason, 'order-blocked');
    // הצעת מחיר עובדת גם בכרטיס חסום (עודכן 29.10 – כמו סיטונאי מושבת: רואה הכול, רק לא שולח)
    const q = await call('getCheckoutQuote', 'c_def', { items: [ITEM('pA', 1)], fulfillment: 'pickup' });
    assert.equal(q.status, 'OK', q.message);
    await setDoc(env, 'customers/c_def', { orderBlock: { active: false } });
    assert.equal((await call('createOrder', 'c_def', ORDER([ITEM('pA', 1)], { fulfillment: 'pickup' }))).status, 'OK');
  });

  it('סבב 1: חיבור מכשיר תקף 90 יום מהכניסה (customerSession.deviceRememberDays), נאכף בשרת', async () => {
    const tokenAt = (uid, daysAgo) => {
      const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
      const iat = Math.floor(Date.now() / 1000);
      const auth_time = iat - Math.floor(daysAgo * 86400);
      return b64({ alg: 'none', type: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + H.PROJECT_ID, aud: H.PROJECT_ID, iat, exp: iat + 3600, auth_time, sub: uid, user_id: uid, firebase: { sign_in_provider: 'custom' } }) + '.';
    };
    const q = { items: [ITEM('pA', 1)], fulfillment: 'pickup' };
    // c_whl – לקוח שאין לו חשבון באמולטור של Auth, כך שרק בדיקת 90 הימים משפיעה (c_priv נותק בבדיקה (ו))
    assert.equal((await callWith('getCheckoutQuote', tokenAt('c_whl', 89), q)).status, 'OK');
    const old = await callWith('getCheckoutQuote', tokenAt('c_whl', 91), q);
    assert.equal(old.status, 'UNAUTHENTICATED');
    assert.match(old.message, /90 יום/);
    assert.equal((await callWith('revokeAllSessions', tokenAt('c_whl', 91), {})).status, 'UNAUTHENTICATED');
  });

  it('סבב 1: מפתח החתימה של הדמה לא נוצר מסוד ריק או קצר', () => {
    assert.throws(() => PM.mockKey(''));
    assert.throws(() => PM.mockKey(undefined));
    assert.throws(() => PM.mockKey('short'));
    assert.ok(PM.mockKey(SERVER_SECRET).length === 32);
  });

  it('הגבלת קצב מ-settings/manager.limits: paymentAttemptsPerHour ו-loginLinkDailyCap', async () => {
    await seed(env, { paymentAttemptsPerHour: 2, loginLinkDailyCap: 2 });
    const email = 'rate-' + Date.now() + '@example.invalid';
    const o = () => call('createOrder', null, ORDER([ITEM('pA', 1)], { contact: { name: 'דמו', phone: '050-0000000', email } }));
    assert.equal((await o()).status, 'OK');
    assert.equal((await o()).status, 'OK');
    const third = await o();
    assert.equal(third.status, 'RESOURCE_EXHAUSTED');
    assert.match(third.message, /יותר מדי/);
    // (סיטונאי לא מקבל קישור כניסה – עודכן 29.10 – ולכן הספירה היומית נבדקת על לקוח פרטי)
    await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    const cap = await call('sendLoginLink', null, { email: 'c_priv@example.invalid' });
    assert.equal(cap.status, 'RESOURCE_EXHAUSTED');
  });
});
