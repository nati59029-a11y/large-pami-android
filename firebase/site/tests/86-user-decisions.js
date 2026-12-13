'use strict';
// שלב 1.10א: החלטות המשתמש מ-29.10 (00-בקשה.md, "החלטות המשתמש – סבב תשובות 29.10.2026").
// העיקרון: עובד לא רואה עלות או רווח בשום מצב – לא במסמכים, לא בתשובות ולא בהודעות שגיאה.

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const PR = require('../functions/lib/pricing');
const matrix = require('./permissions-matrix.json');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, error: json && json.error, message: json && json.error && json.error.message, raw: text };
}
const MAIL_LOG = path.join(os.tmpdir(), 'large-pami-mail.log');
const mails = () => (fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const FORBIDDEN = new Set(matrix.stage1.orderFieldContract.forbiddenFields);
function keysDeep(v, out = []) {
  if (Array.isArray(v)) v.forEach((x) => keysDeep(x, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysDeep(x, out); }
  return out;
}
// תשובה לעובד: רק המפתחות האלה. אין עלות, אין רווח, אין אחוז.
const EMPLOYEE_KEYS = new Set(['result', 'changed', 'total', 'shippingFee', 'shippingRecalculated', 'savedAsFixed']);

const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }];
async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, companyName: 'דמו – חברה ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true }, extra));
    cust('c_priv', 'customer_private', { createdVia: 'checkout' });
    cust('c_whl', 'customer_wholesale');
    cust('c_whl2', 'customer_wholesale');
    cust('c_def', 'customer_wholesale');
    cust('c_off', 'customer_wholesale', { active: false });
    for (const u of ['c_whl', 'c_whl2', 'c_off']) b.set(db.doc('wholesale_terms/' + u), { discountPercent: 10, paymentTerms: 'card', active: true });
    b.set(db.doc('wholesale_terms/c_def'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    b.set(db.doc('products/pA'), { name: 'דמו – צלחת', categoryId: 'cat_a', sku: 'PA', pricePrivate: 100, active: true });
    b.set(db.doc('products/pA/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
    b.set(db.doc('products/pB'), { name: 'דמו – כוס', categoryId: 'cat_a', sku: 'PB', pricePrivate: 50, active: true });
    b.set(db.doc('products/pB/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
    b.set(db.doc('wholesale_prices/pA'), { price: 80 }); b.set(db.doc('wholesale_prices/pB'), { price: 40 });
    b.set(db.doc('wholesale_terms/c_whl/prices/pA'), { price: 70 });
    b.set(db.doc('wholesale_terms/c_whl2/prices/pA'), { price: 60 });
    // עלות בלי מע"מ. 30 ₪ לחבילה – כך רווח 25% = 40, 19% = 37.04, 45% = 54.55 (כולם מתחת למחיר 70)
    b.set(db.doc('product_costs/pA'), { cost: 30 }); b.set(db.doc('product_costs/pB'), { cost: 20 });
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, customerSession: { loginLinkMinutes: 30, deviceRememberDays: 90 } });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50, loginLinksPerHourPerEmail: 3, loginLinkDailyCap: 50 } });
    await b.commit();
  });
}
async function docOf(env, p) { let v = null; await env.withSecurityRulesDisabled(async (c) => { const s = await c.firestore().doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function setDoc(env, p, data) { await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(p).set(data, { merge: true }); }); }
async function audits(env, target) { let v = []; await env.withSecurityRulesDisabled(async (c) => { v = (await c.firestore().collection('audit_log').where('target', '==', target).get()).docs.map((d) => d.data()); }); return v; }
const ITEM = (productId, packs) => ({ productId, variantId: 'v1', packs });
const ORDER = (items, extra) => Object.assign({ items, fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: `b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.invalid` }, installments: 1, termsAccepted: true }, extra);
// הזמנה פתוחה של סיטונאי (c_whl): pA × 2 במחיר אישי 70 בלי מע"מ
async function wholesaleOrder() {
  const o = await call('createOrder', 'c_whl', ORDER([ITEM('pA', 2)]));
  assert.equal(o.status, 'OK', o.message);
  return o.result;
}
const empSet = (orderId, unitPrice, extra) => call('setOrderPricing', 'u_emp', Object.assign({ orderId, lines: [{ itemId: 'i1', unitPrice }], recalcShipping: false }, extra));
function assertNoCost(r) {
  assert.ok(Object.keys(r.result || {}).every((k) => EMPLOYEE_KEYS.has(k)), 'מפתחות בתשובה לעובד: ' + JSON.stringify(Object.keys(r.result || {})));
  assert.ok(!/profit|cost|margin|רווח|עלות/i.test(r.raw), 'עלות או רווח בתשובה לעובד: ' + r.raw);
}

describe('שלב 1.10א – בדיקת יחידה: כלל שינוי המחיר של עובד', () => {
  it('רווח בלי מע"מ: 25% ← התראה, 19% ← אסור, 45% ← מותר; הגבולות 20% ו-40% מדויקים; בלי עלות ← אסור', () => {
    assert.equal(PR.marginClass(4000, 3000), 'warn'); // 25%
    assert.equal(PR.marginClass(3704, 3000), 'denied'); // 19.0%
    assert.equal(PR.marginClass(5455, 3000), 'allowed'); // 45%
    assert.equal(PR.marginClass(3750, 3000), 'warn'); // בדיוק 20%
    assert.equal(PR.marginClass(3749, 3000), 'denied');
    assert.equal(PR.marginClass(5000, 3000), 'allowed'); // בדיוק 40%
    assert.equal(PR.marginClass(4999, 3000), 'warn');
    assert.equal(PR.marginClass(4000, null), 'denied');
  });
});

describe('שלב 1.10א – החלטות המשתמש 29.10 (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => { await seed(env); });
  // בדיקת scheduledAlerts מפעילה את הפונקציה בתהליך הבדיקות (firebase-admin מול האמולטור) – סוגרים את החיבור בסוף
  after(async () => {
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  it('עובד קורא מחיר שורה, סכום כולל ומשלוח בהזמנה אמיתית של סיטונאי ושל פרטי; נחסם בכל מסמך עלות קיים (ישיר, רשימה, collectionGroup)', async () => {
    const w = await wholesaleOrder();
    const p = await call('createOrder', 'c_priv', ORDER([ITEM('pB', 1)], { fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' } }));
    await setDoc(env, 'orders/' + w.orderId, { status: 'received' });
    await setDoc(env, 'orders/' + p.result.orderId, { status: 'received' });
    const emp = H.ctxFor(env, 'employee').firestore();
    const wp = (await assertSucceeds(emp.doc(`orders/${w.orderId}/order_pricing/main`).get())).data();
    assert.deepEqual([wp.items[0].unitPrice, wp.subtotalExVat, wp.total, wp.shippingFee], [70, 140, 165.2, 0]);
    const pp = (await assertSucceeds(emp.doc(`orders/${p.result.orderId}/order_pricing/main`).get())).data();
    assert.deepEqual([pp.items[0].unitPrice, pp.shippingFee, pp.total], [50, 50, 100]);
    for (const id of [w.orderId, p.result.orderId]) {
      assert.ok(await docOf(env, `orders/${id}/order_costs/main`), 'תנאי קיום: מסמך העלות קיים');
      await assertFails(emp.doc(`orders/${id}/order_costs/main`).get());
      await assertFails(emp.collection(`orders/${id}/order_costs`).get());
      const all = [wp, pp, (await emp.doc('orders/' + id).get()).data()];
      for (const d of all) assert.deepEqual(keysDeep(d).filter((k) => FORBIDDEN.has(k)), []);
    }
    await assertFails(emp.collectionGroup('order_costs').get());
    await assertFails(emp.doc('product_costs/pA').get());
    await assertFails(emp.collection('product_costs').get());
  });

  it('שינוי מחיר של עובד: 25% ← מותר עם התראה, 19% ← נדחה, 45% ← מותר בלי התראה; בתשובה אין עלות ואין רווח; מנהל – תמיד', async () => {
    const w = await wholesaleOrder();
    const r45 = await empSet(w.orderId, 54.55);
    assert.equal(r45.status, 'OK', r45.message); assertNoCost(r45);
    assert.equal(r45.result.result, 'allowed');
    const r25 = await empSet(w.orderId, 40);
    assert.equal(r25.result.result, 'warn'); assertNoCost(r25);
    const pr = await docOf(env, `orders/${w.orderId}/order_pricing/main`);
    assert.deepEqual([pr.items[0].unitPrice, pr.items[0].priceSource, pr.subtotalExVat, pr.total], [40, 'manual', 80, 94.4]);
    // ההתראה נשמרת למנהל, בלי מספרים של עלות (order_internal קריא לעובד)
    const internal = await docOf(env, `orders/${w.orderId}/order_internal/main`);
    assert.equal(internal.priceWarnings.length, 1);
    assert.deepEqual(keysDeep(internal).filter((k) => FORBIDDEN.has(k)), []);
    const r19 = await empSet(w.orderId, 37.04);
    assert.equal(r19.result.result, 'denied'); assertNoCost(r19);
    assert.equal((await docOf(env, `orders/${w.orderId}/order_pricing/main`)).items[0].unitPrice, 40, 'נדחה – לא נכתב');
    // הרווח בהזמנה חושב מחדש (רק במסמך שהמנהל קורא): 2 × 40 בלי מע"מ = 94.40 כולל; עלות 60 ← 70.80; רווח 23.60
    const cs = await docOf(env, `orders/${w.orderId}/order_costs/main`);
    assert.deepEqual([cs.saleTotal, cs.profit], [94.4, 23.6]);
    // מנהל: גם מתחת לעלות, ומקבל רווח בתשובה; וגם סכום כולל ידני
    const m = await call('setOrderPricing', 'u_mgr', { orderId: w.orderId, lines: [{ itemId: 'i1', unitPrice: 10 }], recalcShipping: false });
    assert.deepEqual([m.status, m.result.result], ['OK', 'allowed']);
    assert.ok('profit' in m.result);
    const t = await call('setOrderPricing', 'u_mgr', { orderId: w.orderId, total: 500, recalcShipping: false });
    assert.equal(t.result.total, 500);
    assert.equal((await docOf(env, `orders/${w.orderId}/order_pricing/main`)).total, 500);
    // כל ניסיון נרשם ביומן (גם זה שנדחה)
    const log = await audits(env, 'orders/' + w.orderId);
    assert.equal(log.filter((a) => a.action === 'order_price_attempt' || a.action === 'order_price_change').length, 5);
    assert.ok(log.some((a) => a.action === 'order_price_attempt' && a.after.result === 'denied' && a.actorUid === 'u_emp'));
  });

  it('בלי מגבלת ניסיונות (החלטת המשתמש 29.10): כל ניסיון נבדק ונרשם ביומן, והעובד מקבל רק מותר / התראה / אסור; עובד מעלה מחיר בלי ספים; לא משנה סכום כולל (עודכן בסבב 2)', async () => {
    const w = await wholesaleOrder();
    // 12 ניסיונות הורדה ברצף – אין "יותר מדי ניסיונות", וכל תשובה בלי עלות ובלי רווח
    const prices = [20, 30, 35, 37, 37.4, 37.49, 60, 50, 49.99, 45, 40, 37.5];
    const got = [];
    for (const p of prices) { const r = await empSet(w.orderId, p); assert.equal(r.status, 'OK', r.message); assertNoCost(r); assert.equal(r.result.reason, undefined); got.push(r.result.result); }
    assert.deepEqual(got, ['denied', 'denied', 'denied', 'denied', 'denied', 'denied', 'allowed', 'allowed', 'warn', 'warn', 'warn', 'warn']);
    assert.equal((await docOf(env, `orders/${w.orderId}/order_pricing/main`)).items[0].unitPrice, 37.5);
    const log = (await audits(env, 'orders/' + w.orderId)).filter((a) => a.actorUid === 'u_emp');
    assert.equal(log.length, prices.length, 'כל ניסיון נרשם ב-audit_log');
    assert.equal((await docOf(env, 'staff/u_emp')).priceRate, undefined, 'אין מונה ניסיונות');
    // העלאה – מותרת לעובד, בלי ספים (החלטת המשתמש, סבב שני, סעיף 4)
    const w2 = await call('createOrder', 'c_whl', ORDER([ITEM('pB', 1)]));
    const up = await call('setOrderPricing', 'u_emp', { orderId: w2.result.orderId, lines: [{ itemId: 'i1', unitPrice: 99 }], recalcShipping: false });
    assert.deepEqual([up.result.result, up.result.reason], ['allowed', undefined]); assertNoCost(up);
    // סכום כולל ושינוי בהזמנה של לקוח פרטי – רק מנהל
    assert.equal((await call('setOrderPricing', 'u_emp', { orderId: w.orderId, total: 1, recalcShipping: false })).status, 'PERMISSION_DENIED');
    const p = await call('createOrder', 'c_priv', ORDER([ITEM('pB', 1)]));
    const pe = await call('setOrderPricing', 'u_emp', { orderId: p.result.orderId, lines: [{ itemId: 'i1', unitPrice: 45 }], recalcShipping: false });
    assert.equal(pe.status, 'PERMISSION_DENIED'); assertNoCost(pe);
    // לקוחות, גולש ועובד מושבת – נחסמים
    for (const [uid, st] of [[null, 'UNAUTHENTICATED'], ['c_whl', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED']]) {
      assert.equal((await call('setOrderPricing', uid, { orderId: w.orderId, lines: [{ itemId: 'i1', unitPrice: 50 }], recalcShipping: false })).status, st, String(uid));
    }
  });

  it('"שמור כמחיר קבוע ללקוח": המחיר נשמר ב-wholesale_terms/{uid}/prices והזמנה הבאה מקבלת אותו', async () => {
    const w = await wholesaleOrder();
    const r = await empSet(w.orderId, 60, { saveAsFixed: true });
    assert.deepEqual([r.result.result, r.result.savedAsFixed], ['allowed', true]);
    assert.equal((await docOf(env, 'wholesale_terms/c_whl/prices/pA')).price, 60);
    const q = await call('getCheckoutQuote', 'c_whl', { items: [ITEM('pA', 1)], fulfillment: 'pickup' });
    assert.equal(q.result.lines[0].unitPrice, 60);
  });

  it('שינוי מחיר כללי: preview מחזיר את הלקוחות עם מחיר קבוע; commit מעדכן רק את מי שנבחר (באותו אחוז / לסכום / להשאיר)', async () => {
    const pv = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'pA', price: 88 }], preview: true });
    assert.equal(pv.status, 'OK', pv.message);
    assert.deepEqual(pv.result.fixedPriceCustomers.map((x) => [x.customerUid, x.productId, x.price]).sort(), [['c_whl', 'pA', 70], ['c_whl2', 'pA', 60]]);
    assert.equal((await docOf(env, 'wholesale_prices/pA')).price, 80, 'preview לא כותב');
    const c = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'pA', price: 88 }], fixedPrices: [{ customerUid: 'c_whl', productId: 'pA', action: 'same_percent' }, { customerUid: 'c_whl2', productId: 'pA', action: 'keep' }] });
    assert.equal(c.status, 'OK', c.message);
    assert.equal((await docOf(env, 'wholesale_prices/pA')).price, 88);
    assert.equal((await docOf(env, 'wholesale_terms/c_whl/prices/pA')).price, 77); // 70 × 88/80
    assert.equal((await docOf(env, 'wholesale_terms/c_whl2/prices/pA')).price, 60);
    const s = await call('setWholesalePrices', 'u_mgr', { prices: [{ productId: 'pA', price: 90 }], fixedPrices: [{ customerUid: 'c_whl2', productId: 'pA', action: 'set', price: 65 }] });
    assert.equal(s.result.fixedChanged, 1);
    assert.equal((await docOf(env, 'wholesale_terms/c_whl2/prices/pA')).price, 65);
    assert.equal((await docOf(env, 'wholesale_terms/c_whl/prices/pA')).price, 77);
    assert.ok((await audits(env, 'wholesale_terms/*/prices')).length >= 2);
    assert.equal((await call('setWholesalePrices', 'u_emp', { prices: [{ productId: 'pA', price: 1 }], preview: true })).status, 'PERMISSION_DENIED');
  });

  it('סיטונאי מושבת: הצעת מחיר (במחירים שלו) ועגלה עובדות; createOrder נדחה בעברית', async () => {
    const q = await call('getCheckoutQuote', 'c_off', { items: [ITEM('pA', 1)], fulfillment: 'pickup' });
    assert.equal(q.status, 'OK', q.message);
    assert.equal(q.result.lines[0].unitPrice, 72); // 80 פחות 10%
    const db = env.authenticatedContext('c_off').firestore();
    await assertSucceeds(db.doc('carts/c_off/cart_items/x1').set({ productId: 'pA', variantId: 'v1', packs: 2 }));
    await assertSucceeds(db.doc('wholesale_prices/pA').get());
    const o = await call('createOrder', 'c_off', ORDER([ITEM('pA', 1)]));
    assert.equal(o.status, 'FAILED_PRECONDITION');
    assert.equal(o.error.details.reason, 'wholesale-disabled');
    assert.match(o.message, /אי אפשר לשלוח הזמנה/);
    assert.ok(await docOf(env, 'carts/c_off/cart_items/x1'), 'העגלה נשמרת');
  });

  it('הזמנה בשם לקוח סיטונאי: נוצרת בכרטיס הנכון, המחיר מחושב בשרת, ונרשם מי יצר', async () => {
    const pv = await call('createOrderForCustomer', 'u_emp', { customerUid: 'c_whl', items: [ITEM('pA', 2)], fulfillment: 'pickup', preview: true });
    assert.equal(pv.status, 'OK', pv.message);
    assert.equal(pv.result.quote.lines[0].unitPrice, 70);
    assert.ok(!/cost|profit/i.test(JSON.stringify(pv.result)));
    const r = await call('createOrderForCustomer', 'u_emp', { customerUid: 'c_whl', items: [ITEM('pA', 2), { productId: 'pB', variantId: 'v1', packs: 1, price: 0.01 }], fulfillment: 'pickup' });
    assert.equal(r.status, 'OK', r.message);
    assert.ok(!('accessToken' in r.result) && !('paymentUrl' in r.result), 'קישור התשלום לא מוחזר לצוות');
    const o = await docOf(env, 'orders/' + r.result.orderId);
    assert.deepEqual([o.customerUid, o.customerType, o.source, o.createdBy, o.contact.email], ['c_whl', 'customer_wholesale', 'staff', 'u_emp', 'c_whl@example.invalid']);
    const p = await docOf(env, `orders/${r.result.orderId}/order_pricing/main`);
    assert.deepEqual(p.items.map((x) => x.unitPrice), [70, 36], 'המחיר מחושב בשרת – המחיר שנשלח בשורה לא נכנס');
    assert.equal((await audits(env, 'orders/' + r.result.orderId)).filter((a) => a.action === 'order_create_for_customer' && a.actorUid === 'u_emp').length, 1);
    assert.equal(r.result.paymentLinkSent, true);
    assert.ok(mails().some((m) => m.to === 'c_whl@example.invalid' && m.kind === 'payment_link'));
    const d = await call('createOrderForCustomer', 'u_mgr', { customerUid: 'c_def', items: [ITEM('pA', 1)], fulfillment: 'pickup' });
    assert.equal(d.result.status, 'received', 'שוטף – ישר "התקבלה"');
    for (const [uid, cu, st] of [['u_emp', 'c_priv', 'NOT_FOUND'], ['u_emp', 'c_off', 'FAILED_PRECONDITION'], [null, 'c_whl', 'UNAUTHENTICATED'], ['c_whl', 'c_whl', 'PERMISSION_DENIED'], ['u_off', 'c_whl', 'PERMISSION_DENIED']]) {
      assert.equal((await call('createOrderForCustomer', uid, { customerUid: cu, items: [ITEM('pA', 1)], fulfillment: 'pickup' })).status, st, `${uid} → ${cu}`);
    }
  });

  it('עובד רואה את כרטיס הסיטונאי ואת החשבוניות שלו – ולא של לקוח פרטי', async () => {
    await setDoc(env, 'invoices/inv_w', { buyerUid: 'c_whl', number: 7, total: 165.2 });
    await setDoc(env, 'invoices/inv_p', { buyerUid: 'c_priv', number: 8, total: 50 });
    const emp = H.ctxFor(env, 'employee').firestore();
    await assertSucceeds(emp.doc('customers/c_whl').get());
    await assertSucceeds(emp.collection('customers').where('type', '==', 'customer_wholesale').get());
    await assertSucceeds(emp.collection('invoices').where('buyerUid', '==', 'c_whl').get());
    await assertFails(emp.doc('customers/c_priv').get());
    await assertFails(emp.doc('invoices/inv_p').get());
    await assertFails(emp.collection('invoices').where('buyerUid', '==', 'c_priv').get());
    await assertFails(emp.doc('wholesale_terms/c_whl/prices/pA').get());
  });

  it('מע"מ אצל סיטונאי: השורות והסכום בלי מע"מ, וגם הסכום כולל מע"מ – והחישוב נכון', async () => {
    const q = await call('getCheckoutQuote', 'c_whl', { items: [ITEM('pA', 3), ITEM('pB', 1)], fulfillment: 'pickup' });
    assert.equal(q.status, 'OK', q.message);
    // 3 × 70 + 36 = 246 בלי מע"מ; מע"מ 18% = 44.28; כולל 290.28
    assert.deepEqual([q.result.pricesIncludeVat, q.result.subtotalExVat, q.result.vatAmount, q.result.subtotal, q.result.total], [false, 246, 44.28, 290.28, 290.28]);
    const p = await call('getCheckoutQuote', 'c_priv', { items: [ITEM('pA', 1)], fulfillment: 'pickup' });
    // לקוח פרטי: המחיר כולל מע"מ; 100 ← 84.75 בלי מע"מ + 15.25 מע"מ
    assert.deepEqual([p.result.pricesIncludeVat, p.result.subtotal, p.result.subtotalExVat, p.result.vatAmount], [true, 100, 84.75, 15.25]);
  });

  it('קישור כניסה לא נשלח לסיטונאי (רק סיסמה), גם לא אחרי הזמנה', async () => {
    const before = mails().length;
    const r = await call('sendLoginLink', null, { email: 'c_whl@example.invalid' });
    assert.equal(r.status, 'OK');
    const d = await call('createOrder', 'c_def', ORDER([ITEM('pA', 1)])); // שוטף – ישר "התקבלה" (יש מייל "קיבלנו")
    assert.equal(d.result.status, 'received');
    let sess = [];
    await env.withSecurityRulesDisabled(async (c) => { sess = (await c.firestore().collection('customer_sessions').get()).docs.map((x) => x.data()); });
    assert.equal(sess.filter((s) => ['c_whl', 'c_def'].includes(s.customerUid)).length, 0);
    assert.ok(!mails().slice(before).some((m) => m.kind === 'login_link' && ['c_whl@example.invalid', 'c_def@example.invalid'].includes(m.to)));
  });

  it('scheduledAlerts (פונקציה מתוזמנת): מבטלת הזמנה שלא שולמה בזמן', async () => {
    const a = await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    const b = await call('createOrder', null, ORDER([ITEM('pB', 1)]));
    await setDoc(env, 'orders/' + a.result.orderId, { createdAt: new Date(Date.now() - 61 * 60000).toISOString() });
    // הפעלה של הפונקציה המתוזמנת עצמה (כמו שהמתזמן מפעיל אותה), מול האמולטור
    await require('../functions/index.js').scheduledAlerts.run({ scheduleTime: new Date().toISOString() });
    const oa = await docOf(env, 'orders/' + a.result.orderId);
    assert.deepEqual([oa.status, oa.cancelReason], ['cancelled', 'payment_abandoned']);
    assert.equal((await docOf(env, 'orders/' + b.result.orderId)).status, 'pending_payment');
  });

  it('תוספת מ-1.8: במצב דמו השרת מסמן isDemo בכל מסמך חדש (מוצר, צבע, הזמנה, כרטיס לקוח); במצב live – לא', async () => {
    await setDoc(env, 'categories/cat_a', { name: 'דמו – כלים', active: true });
    const p = await call('saveProduct', 'u_mgr', { product: { name: 'דמו – חדש', categoryId: 'cat_a', sku: 'NEWDEMO', pricePrivate: 10 }, variants: [{ colorName: 'אדום', colorHex: '#AA0000' }] });
    assert.equal(p.status, 'OK', p.message);
    assert.equal((await docOf(env, 'products/' + p.result.productId)).isDemo, true);
    assert.equal((await docOf(env, `products/${p.result.productId}/product_variants/${p.result.variantIds[0]}`)).isDemo, true);
    const o = await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    for (const d of [`orders/${o.result.orderId}`, `orders/${o.result.orderId}/order_pricing/main`, `orders/${o.result.orderId}/order_costs/main`, `orders/${o.result.orderId}/order_items/i1`]) assert.equal((await docOf(env, d)).isDemo, true, d);
    const page = fnUrl('mockPaymentPage');
    await fetch(page, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `o=${o.result.orderId}&t=${o.result.accessToken}&action=approve` });
    const cu = (await docOf(env, 'orders/' + o.result.orderId)).customerUid;
    assert.equal((await docOf(env, 'customers/' + cu)).isDemo, true, 'כרטיס לקוח שנפתח בקופה');
    const w = await call('createWholesaleCustomer', 'u_mgr', { email: `demo-w-${Date.now()}@example.invalid`, name: 'דמו', companyName: 'דמו' });
    assert.equal((await docOf(env, 'customers/' + w.result.customerUid)).isDemo, true);
    // במצב live – בלי סימון
    await setDoc(env, 'settings/public', { siteMode: 'live' });
    const live = await call('saveProduct', 'u_mgr', { product: { name: 'מוצר אמיתי', categoryId: 'cat_a', sku: 'LIVE1', pricePrivate: 10 } });
    assert.equal(live.status, 'OK', live.message);
    assert.equal('isDemo' in (await docOf(env, 'products/' + live.result.productId)), false);
    const o2 = await call('createOrder', null, ORDER([ITEM('pA', 1)]));
    assert.equal('isDemo' in (await docOf(env, 'orders/' + o2.result.orderId)), false);
  });

  it('תוספת מ-1.8: הזמנה בלי כניסה עם המייל של סיטונאי לא נרשמת בכרטיס שלו – נשארת הזמנה פרטית בלי כרטיס', async () => {
    const o = await call('createOrder', null, ORDER([ITEM('pA', 1)], { contact: { name: 'מישהו', phone: '050-1111111', email: 'C_WHL@example.invalid' } }));
    assert.equal(o.status, 'OK', o.message);
    const page = fnUrl('mockPaymentPage');
    await fetch(page, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `o=${o.result.orderId}&t=${o.result.accessToken}&action=approve` });
    const ord = await docOf(env, 'orders/' + o.result.orderId);
    assert.deepEqual([ord.status, ord.customerUid, ord.customerType], ['received', null, 'customer_private']);
    assert.equal((await docOf(env, `orders/${o.result.orderId}/order_pricing/main`)).items[0].unitPrice, 100, 'מחיר פרטי, לא סיטונאי');
    assert.equal((await docOf(env, 'customers/c_whl')).ordersCount, undefined, 'כרטיס הסיטונאי לא השתנה');
    // הסיטונאי לא רואה את ההזמנה הזו בכרטיס שלו
    await assertFails(env.authenticatedContext('c_whl').firestore().doc('orders/' + o.result.orderId).get());
  });

  it('תור תמונות: כמה תמונות במקביל, לכל אחת סטטוס ושלבים (model3d מוכן לשלב 4), ואישור לפני פרסום', async () => {
    const sharp = require('../functions/node_modules/sharp');
    await env.clearStorage();
    const img = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 10, g: 100, b: 200 } } }).jpeg().toBuffer();
    const paths = [];
    for (let i = 1; i <= 6; i++) {
      const p = `product_photos_raw/u_emp/PA_v1_top_${i}.jpg`;
      await H.ctxFor(env, 'employee').storage().ref(p).put(new Uint8Array(img), { contentType: 'image/jpeg' });
      paths.push(p);
    }
    const rs = await Promise.all(paths.map((p) => call('processProductPhoto', 'u_emp', { rawPath: p })));
    for (const r of rs) {
      assert.equal(r.status, 'OK', r.message);
      assert.deepEqual([r.result.status, r.result.steps.resize, r.result.steps.model3d], ['ready_for_review', 'done', 'none']);
      const j = await docOf(env, 'photo_jobs/' + r.result.jobId);
      assert.deepEqual([j.status, j.productId, j.suggestedProductId], ['ready_for_review', null, 'pA'], 'לא משויכת עד אישור המנהל');
    }
    assert.equal(new Set(rs.map((r) => r.result.jobId)).size, 6);
  });
});
