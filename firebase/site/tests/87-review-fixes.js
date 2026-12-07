'use strict';
// שלב 1.10א – תיקונים אחרי בדיקה (סבב 1) והחלטות המשתמש – סבב שני (00-בקשה.md, "החלטות המשתמש – סבב שני 29.10.2026"
// ו"החלטה: תזכורות תשלום ללקוח בשוטף"). כל בדיקה כאן נכשלה על הקוד של 5604a91 (לפני התיקון), חוץ מאלה שמסומנות "אימות".

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { assertSucceeds } = require('@firebase/rules-unit-testing');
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
  return { status, result: json && json.result, error: json && json.error, message: json && json.error && json.error.message, raw: text };
}
const MAIL_LOG = path.join(os.tmpdir(), 'large-pami-mail.log');
const mails = () => (fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const EMPLOYEE_KEYS = new Set(['result', 'changed', 'total', 'shippingFee', 'shippingRecalculated', 'savedAsFixed']);
function assertNoCost(r) {
  assert.ok(Object.keys(r.result || {}).every((k) => EMPLOYEE_KEYS.has(k)), 'מפתחות בתשובה לעובד: ' + JSON.stringify(Object.keys(r.result || {})));
  assert.ok(!/profit|cost|margin|רווח|עלות/i.test(r.raw), 'עלות או רווח בתשובה לעובד: ' + r.raw);
}

const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }];
async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, companyName: 'דמו – חברה ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true }, extra));
    cust('c_priv', 'customer_private', { createdVia: 'checkout' });
    cust('c_whl', 'customer_wholesale');
    cust('c_def', 'customer_wholesale');
    cust('c_def2', 'customer_wholesale');
    cust('c_off', 'customer_wholesale', { active: false });
    for (const u of ['c_whl', 'c_off']) b.set(db.doc('wholesale_terms/' + u), { discountPercent: 10, paymentTerms: 'card', active: true });
    for (const u of ['c_def', 'c_def2']) b.set(db.doc('wholesale_terms/' + u), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    b.set(db.doc('products/pA'), { name: 'דמו – צלחת', categoryId: 'cat_a', sku: 'PA', pricePrivate: 100, active: true });
    b.set(db.doc('products/pA/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
    b.set(db.doc('products/pB'), { name: 'דמו – כוס', categoryId: 'cat_a', sku: 'PB', pricePrivate: 50, active: true });
    b.set(db.doc('products/pB/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
    b.set(db.doc('wholesale_prices/pA'), { price: 80 }); b.set(db.doc('wholesale_prices/pB'), { price: 40 });
    b.set(db.doc('wholesale_terms/c_whl/prices/pA'), { price: 70 });
    // עלות בלי מע"מ: 30 ₪ לחבילה. גבול "מותר" = 50 (40%), גבול "אסור" = 37.50 (20%)
    b.set(db.doc('product_costs/pA'), { cost: 30 }); b.set(db.doc('product_costs/pB'), { cost: 20 });
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, customerSession: { loginLinkMinutes: 30, deviceRememberDays: 90 } });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50, loginLinksPerHourPerEmail: 3, loginLinkDailyCap: 50 } });
    await b.commit();
  });
}
async function docOf(env, p) { let v = null; await env.withSecurityRulesDisabled(async (c) => { const s = await c.firestore().doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function setDoc(env, p, data) { await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(p).set(data, { merge: true }); }); }
const ITEM = (productId, packs) => ({ productId, variantId: 'v1', packs });
const ORDER = (items, extra) => Object.assign({ items, fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: `b-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.invalid` }, installments: 1, termsAccepted: true }, extra);
const forCustomer = (uid, customerUid, extra) => call('createOrderForCustomer', uid, Object.assign({ customerUid, items: [ITEM('pA', 1)], fulfillment: 'pickup' }, extra));
const setPrice = (uid, orderId, unitPrice, extra) => call('setOrderPricing', uid, Object.assign({ orderId, lines: [{ itemId: 'i1', unitPrice }], recalcShipping: false }, extra));

// הפעלה בתהליך הבדיקות (firebase-admin מול האמולטור), עם שעון מדומה. המיילים – ליומן המקומי, כמו באמולטור.
function inProcess() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  process.env.MAIL_PROVIDER = 'log';
  require('../functions/index.js'); // initializeApp (בפעם הראשונה)
  // בדיקות קודמות (86) סוגרות את החיבור בסוף – פותחים מחדש אם צריך
  const A = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!A.getApps().length) A.initializeApp();
  return { CO: require('../functions/lib/checkout'), db: require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore() };
}

describe('שלב 1.10א – תיקונים אחרי בדיקה (סבב 1) והחלטות המשתמש – סבב שני (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => { await seed(env); });
  after(async () => {
    delete process.env.MAIL_PROVIDER;
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ליקוי 1 (מגבלת ניסיונות) בוטל בהחלטת המשתמש מ-29.10 ("אין צורך להגביל ואין בעיה שידע, רק שלא יהיה רשום מפורש").
  // מה שנשאר – תשובה בלי עלות, ויומן לכל ניסיון – נבדק ב-86-user-decisions.js.

  // ---------------- ליקוי 2: קישור כניסה ישן של סיטונאי ----------------
  it('ליקוי 2 (אימות – נכשלת כשמסירים את התנאי ב-redeemLoginLink): קישור כניסה שכבר נמצא במסד לסיטונאי – redeemLoginLink נדחה (ולקוח פרטי באותו מצב נכנס)', async () => {
    const mk = async (uid) => {
      const token = crypto.randomBytes(32).toString('base64url');
      await setDoc(env, 'customer_sessions/s_' + uid, { customerUid: uid, email: uid + '@example.invalid', kind: 'login_link', sentAt: new Date().toISOString(), reason: 'customer_request', usedAt: null, revokedAt: null, tokenHash: crypto.createHash('sha256').update(token).digest('hex') });
      return token;
    };
    const tw = await mk('c_whl');
    const w = await call('redeemLoginLink', null, { token: tw });
    assert.deepEqual([w.status, w.error && w.error.details.reason], ['PERMISSION_DENIED', 'bad-link']);
    assert.equal((await docOf(env, 'customer_sessions/s_c_whl')).usedAt, null, 'הקישור לא סומן כמשומש');
    // ביקורת: אותו קישור ללקוח פרטי עובד – כך ברור שהדחייה היא בגלל הסיטונאי
    const p = await call('redeemLoginLink', null, { token: await mk('c_priv') });
    assert.equal(p.status, 'OK', p.message);
    assert.ok(p.result.customToken);
  });

  // ---------------- ליקוי 3: מספרי שורות בייבוא ----------------
  it('ליקוי 3: excelRow – מספר השורה באקסל גם כשהאפליקציה דילגה על שורה ריקה; בלי excelRow – כמו קודם', async () => {
    await setDoc(env, 'categories/cat_a', { name: 'דמו – כלים', active: true });
    // בקובץ: שורה 1 כותרות, 2 מוצר, 3 ריקה (האפליקציה לא שולחת), 4 ו-5 אותו מק"ט, 6 ריקה, 7 בלי מק"ט
    const rows = [
      { excelRow: 2, sku: 'IMP-1', name: 'דמו – א', categoryId: 'cat_a', pricePrivate: 10 },
      { excelRow: 4, sku: 'IMP-2', name: 'דמו – ב', categoryId: 'cat_a', pricePrivate: 11 },
      { excelRow: 5, sku: 'IMP-2', name: 'דמו – ג', categoryId: 'cat_a', pricePrivate: 12 },
      { excelRow: 7, name: 'דמו – ד', categoryId: 'cat_a', pricePrivate: 13 },
    ];
    const r = await call('importProducts', 'u_mgr', { mode: 'preview', rows });
    assert.equal(r.status, 'OK', r.message);
    const by = new Map(r.result.rows.map((x) => [x.row, x]));
    assert.deepEqual([...by.keys()].sort((a, b) => a - b), [2, 4, 5, 7]);
    assert.equal(by.get(2).result, 'added');
    assert.match(by.get(4).errors.join(' '), /מופיע בכמה שורות \(4, 5\)/);
    assert.match(by.get(5).errors.join(' '), /\(4, 5\)/);
    assert.match(by.get(7).errors.join(' '), /מק"ט: חסר/);
    assert.ok(!JSON.stringify(r.result).includes('excelRow'), 'excelRow לא נחשב שדה במוצר');
    const c = await call('importProducts', 'u_mgr', { mode: 'commit', rows, previewHash: r.result.previewHash });
    assert.equal(c.status, 'OK', c.message);
    assert.deepEqual(c.result.written.map((x) => x.row), [2]);
    // בלי excelRow – כמו קודם: 2, 3, 4
    const old = await call('importProducts', 'u_mgr', { mode: 'preview', rows: [{ sku: 'IMP-9', name: 'דמו', categoryId: 'cat_a', pricePrivate: 1 }, { sku: 'IMP-8' }, { sku: 'IMP-8' }] });
    assert.match(old.result.rows.find((x) => x.row === 3).errors.join(' '), /\(3, 4\)/);
    // קלט לא תקין – נדחה כולו, בעברית
    for (const bad of [[{ excelRow: 2, sku: 'A' }, { sku: 'B' }], [{ excelRow: 3, sku: 'A' }, { excelRow: 3, sku: 'B' }], [{ excelRow: 5, sku: 'A' }, { excelRow: 4, sku: 'B' }], [{ excelRow: 1, sku: 'A' }], [{ excelRow: '2', sku: 'A' }]]) {
      const x = await call('importProducts', 'u_mgr', { mode: 'preview', rows: bad });
      assert.deepEqual([x.status, x.error.details.reason], ['INVALID_ARGUMENT', 'bad-excel-row'], JSON.stringify(bad));
      assert.match(x.message, /excelRow/);
    }
  });

  // ---------------- סבב שני, סעיף 6: עובד מעלה מחיר ----------------
  it('סבב שני 6: עובד מעלה מחיר – מותר, בלי ספים; בהורדה – הספים; בשום תשובה אין עלות', async () => {
    const o = await forCustomer('u_emp', 'c_whl');
    const up = await setPrice('u_emp', o.result.orderId, 95);
    assert.deepEqual([up.status, up.result.result, up.result.reason], ['OK', 'allowed', undefined]); assertNoCost(up);
    assert.equal((await docOf(env, `orders/${o.result.orderId}/order_pricing/main`)).items[0].unitPrice, 95);
    assert.equal((await docOf(env, `orders/${o.result.orderId}/order_internal/main`)), null, 'העלאה – בלי התראה');
    // הורדה: הספים (עלות 30): 49.99 ← התראה, 37.49 ← אסור
    const w = await setPrice('u_emp', o.result.orderId, 49.99); assert.equal(w.result.result, 'warn'); assertNoCost(w);
    const d = await setPrice('u_emp', o.result.orderId, 37.49); assert.equal(d.result.result, 'denied'); assertNoCost(d);
    // העלאה מעל המחיר הנוכחי (49.99) – שוב מותרת, גם מעל מחיר המחירון
    assert.equal((await setPrice('u_emp', o.result.orderId, 80)).result.result, 'allowed');
    const log = (await (async () => { let v = []; await env.withSecurityRulesDisabled(async (c) => { v = (await c.firestore().collection('audit_log').where('target', '==', 'orders/' + o.result.orderId).get()).docs.map((x) => x.data()); }); return v; })()).filter((a) => a.actorUid === 'u_emp' && a.marginClass);
    assert.deepEqual(log.map((a) => a.marginClass[0].kind).sort(), ['decrease', 'decrease', 'raise', 'raise']);
  });

  // ---------------- סבב שני, סעיף 5: חישוב מחדש של דמי המשלוח ----------------
  it('סבב שני 5: recalcShipping חובה; false – המשלוח נשאר; true – מחושב מחדש לפי הכללים', async () => {
    const mk = () => call('createOrderForCustomer', 'u_mgr', { customerUid: 'c_whl', items: [ITEM('pA', 4)], fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' } });
    const o = await mk();
    assert.equal(o.status, 'OK', o.message);
    // 4 × 70 = 280 בלי מע"מ = 330.40 כולל ← מעל 300, משלוח חינם
    assert.deepEqual([(await docOf(env, `orders/${o.result.orderId}/order_pricing/main`)).shippingFee, o.result.total], [0, 330.4]);
    const miss = await call('setOrderPricing', 'u_mgr', { orderId: o.result.orderId, lines: [{ itemId: 'i1', unitPrice: 60 }] });
    assert.deepEqual([miss.status, miss.error.details.reason], ['INVALID_ARGUMENT', 'recalc-shipping-required']);
    assert.match(miss.message, /לחשב מחדש את דמי המשלוח/);
    assert.equal((await call('setOrderPricing', 'u_mgr', { orderId: o.result.orderId, total: 100 })).error.details.reason, 'recalc-shipping-required', 'גם בסכום כולל');
    assert.equal((await call('setOrderPricing', 'u_mgr', { orderId: o.result.orderId, lines: [{ itemId: 'i1', unitPrice: 60 }], recalcShipping: 'yes' })).status, 'INVALID_ARGUMENT');
    // 4 × 60 = 240 בלי מע"מ = 283.20 כולל ← מתחת ל-300
    const keep = await call('setOrderPricing', 'u_mgr', { orderId: o.result.orderId, lines: [{ itemId: 'i1', unitPrice: 60 }], recalcShipping: false });
    assert.deepEqual([keep.result.shippingFee, keep.result.total, keep.result.shippingRecalculated], [0, 283.2, false]);
    const o2 = await mk();
    const re = await call('setOrderPricing', 'u_mgr', { orderId: o2.result.orderId, lines: [{ itemId: 'i1', unitPrice: 60 }], recalcShipping: true });
    assert.deepEqual([re.result.shippingFee, re.result.total, re.result.shippingRecalculated], [50, 333.2, true]);
    const p2 = await docOf(env, `orders/${o2.result.orderId}/order_pricing/main`);
    assert.deepEqual([p2.shippingFee, p2.shippingFeeSetBy, p2.total], [50, 'auto', 333.2]);
    // עובד – אותו דבר, ובתשובה רק משלוח וסכום (בלי עלות)
    const e = await call('setOrderPricing', 'u_emp', { orderId: o2.result.orderId, lines: [{ itemId: 'i1', unitPrice: 70 }], recalcShipping: true });
    assert.deepEqual([e.result.result, e.result.shippingFee, e.result.total], ['allowed', 0, 330.4]); assertNoCost(e);
  });

  // ---------------- סבב שני, סעיף 1: הזמנה בשם סיטונאי – מיילים ----------------
  it('סבב שני 1: שוטף – נכנסת לכרטיס בלי אישור ובלי תשלום, ומייל "ההזמנה בוצעה"; כרטיס – גם קישור לתשלום מההגדרה, ומייל על כל שינוי סטטוס', async () => {
    const before = mails().length;
    const d = await forCustomer('u_emp', 'c_def');
    assert.equal(d.status, 'OK', d.message);
    assert.deepEqual([d.result.status, d.result.placedMailSent, d.result.paymentLinkSent], ['received', true, false]);
    const od = await docOf(env, 'orders/' + d.result.orderId);
    assert.deepEqual([od.customerUid, od.paymentTerms, od.paymentStatus, od.deferredDays, od.source], ['c_def', 'deferred', 'open', 30, 'staff']);
    let m = mails().slice(before).filter((x) => x.to === 'c_def@example.invalid');
    assert.deepEqual(m.map((x) => x.kind), ['order_placed'], 'מייל אחד: "ההזמנה בוצעה" (בלי קישור תשלום, בלי מייל כפול)');
    assert.match(m[0].text, /בוצעה/); assert.match(m[0].text, /שוטף/);
    // כרטיס אשראי
    const b2 = mails().length;
    const c = await forCustomer('u_emp', 'c_whl');
    assert.deepEqual([c.result.status, c.result.placedMailSent, c.result.paymentLinkSent], ['pending_payment', true, true]);
    m = mails().slice(b2).filter((x) => x.to === 'c_whl@example.invalid');
    assert.deepEqual(m.map((x) => x.kind), ['order_placed', 'payment_link']);
    assert.ok(mails().slice(b2).every((x) => x.to === 'c_whl@example.invalid'), 'רק למייל של הלקוח');
    // הקישור נבנה מההגדרה (functions/.env.demo-largpeami), ולא מהכתובת שאליה נשלחה הבקשה
    const link = m[1].text.match(/(\S+mockPaymentPage\S+)/)[1];
    // הפורט הוא הפורט האמיתי של אמולטור הפונקציות (FUNCTIONS_EMULATOR_HOST), ולא 5001 הקבוע שבקובץ ההגדרות
    const emuPort = (String(process.env.FUNCTIONS_EMULATOR_HOST || '').match(/:(\d+)$/) || [])[1] || '5001';
    assert.ok(link.startsWith(`http://127.0.0.1:${emuPort}/demo-largpeami/us-central1/mockPaymentPage?o=`), link);
    // תשלום ← "התקבלה" ← מייל על הסטטוס
    const u = new URL(link);
    const b3 = mails().length;
    await fetch(fnUrl('mockPaymentPage'), { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `o=${u.searchParams.get('o')}&t=${u.searchParams.get('t')}&action=approve` });
    assert.equal((await docOf(env, 'orders/' + c.result.orderId)).status, 'received');
    m = mails().slice(b3).filter((x) => x.to === 'c_whl@example.invalid');
    assert.deepEqual(m.map((x) => x.kind), ['order_status']);
    assert.match(m[0].text, /התקבלה/);
  });

  it('סבב שני 1: הזמנה בכרטיס שהצוות פתח לא מתבטלת אחרי 60 דקות (הקישור במייל) – רק אחרי 48 שעות, ואז מייל "בוטלה"', async () => {
    const { CO } = inProcess();
    const c = await forCustomer('u_emp', 'c_whl');
    const site = await call('createOrder', 'c_whl', ORDER([ITEM('pA', 1)]));
    const t0 = Date.parse((await docOf(env, 'orders/' + c.result.orderId)).createdAt);
    await setDoc(env, 'orders/' + site.result.orderId, { createdAt: new Date(t0).toISOString() });
    await CO.runScheduledAlerts(t0 + 2 * 3600 * 1000);
    assert.equal((await docOf(env, 'orders/' + c.result.orderId)).status, 'pending_payment', 'אחרי שעתיים – עדיין ממתינה');
    assert.equal((await docOf(env, 'orders/' + site.result.orderId)).status, 'cancelled', 'הזמנה מהאתר – 60 דקות, כמו קודם');
    const before = mails().length;
    await CO.runScheduledAlerts(t0 + 49 * 3600 * 1000);
    const oc = await docOf(env, 'orders/' + c.result.orderId);
    assert.deepEqual([oc.status, oc.cancelReason], ['cancelled', 'payment_abandoned']);
    const m = mails().slice(before).filter((x) => x.to === 'c_whl@example.invalid');
    assert.deepEqual(m.map((x) => x.kind), ['order_status']);
    assert.match(m[0].text, /בוטלה/);
  });

  // ---------------- תזכורות תשלום בשוטף ----------------
  it('תזכורות תשלום בשוטף (שעון מדומה): 3 ימים לפני, ביום, ושבוע אחרי; פעם אחת; לא לפני 9:00; נעצרות ב"התקבל תשלום"', async () => {
    const { CO } = inProcess();
    const created = '2026-11-01T08:00:00.000Z'; // 10:00 בישראל. מועד התשלום (הנחה): 1.11 + 30 ימים = 1.12.2026
    const mk = async (cu) => { const o = await forCustomer('u_emp', cu || 'c_def'); assert.equal(o.status, 'OK', o.message); await setDoc(env, 'orders/' + o.result.orderId, { createdAt: created }); return o.result.orderId; };
    const id1 = await mk();
    const at = (date, hourUtc) => Date.parse(`${date}T${String(hourUtc).padStart(2, '0')}:00:00Z`);
    const reminders = () => mails().filter((m) => m.kind === 'payment_reminder');
    const run = async (t) => { const b = reminders().length; const r = await CO.runScheduledAlerts(t); return { r, sent: reminders().slice(b) }; };
    assert.equal((await run(at('2026-11-27', 10))).sent.length, 0, '4 ימים לפני – עוד לא');
    let x = await run(at('2026-11-28', 10));
    assert.deepEqual([x.sent.length, x.sent[0].to, x.r.reminders], [1, 'c_def@example.invalid', 1]);
    assert.match(x.sent[0].text, /01\.12\.2026 \(בעוד 3 ימים\)/);
    assert.match(x.sent[0].text, /94\.40 ₪/); // 80 בלי מע"מ × 1.18
    assert.equal((await run(at('2026-11-28', 12))).sent.length, 0, 'לא נשלח פעמיים');
    assert.equal((await run(at('2026-12-01', 5))).sent.length, 0, '7:00 בבוקר בישראל – עוד לא');
    x = await run(at('2026-12-01', 10));
    assert.equal(x.sent.length, 1); assert.match(x.sent[0].text, /היום \(01\.12\.2026\) מועד התשלום/);
    // "התקבל תשלום" – רק מנהל; אחרי זה אין תזכורות
    assert.equal((await call('markDeferredPaid', 'u_emp', { orderId: id1 })).status, 'PERMISSION_DENIED');
    const paid = await call('markDeferredPaid', 'u_mgr', { orderId: id1, paidMethod: 'transfer', paidAt: '2026-10-29' });
    assert.deepEqual([paid.status, paid.result && paid.result.paymentStatus], ['OK', 'paid'], paid.message);
    assert.equal((await run(at('2026-12-08', 10))).sent.length, 0, 'שולם – התזכורת של שבוע אחרי לא נשלחת');
    const o1 = await docOf(env, 'orders/' + id1);
    assert.deepEqual([o1.paymentStatus, o1.paidMethod, o1.paidMarkedBy, o1.paymentRemindersSent], ['paid', 'transfer', 'u_mgr', [-3, 0]]);
    // הזמנה שנייה: השרת "פספס" את כל המועדים – נשלחת רק האחרונה (שבוע אחרי), פעם אחת
    const id2 = await mk();
    x = await run(at('2026-12-09', 10));
    assert.equal(x.sent.length, 1); assert.match(x.sent[0].text, /עברו 8 ימים ממועד התשלום \(01\.12\.2026\)/); // נשלחה באיחור: 9.12, יום אחרי המועד של "שבוע אחרי"
    assert.deepEqual((await docOf(env, 'orders/' + id2)).paymentRemindersSent, [-3, 0, 7]);
    assert.equal((await run(at('2026-12-20', 10))).sent.length, 0);
  });

  it('תזכורות תשלום (תיקון בדיקה סבב 2): הטקסט לפי מספר הימים בפועל – שוטף של יום אחד, ותזכורת שנשלחה באיחור', async () => {
    const { CO } = inProcess();
    // שוטף של יום אחד: ההזמנה ב-1.11, המועד 2.11. תזכורת "3 ימים לפני" נשלחת כבר ב-1.11 – והמועד מחר, לא "בעוד 3 ימים"
    assert.equal((await call('setPaymentTerms', 'u_mgr', { customerUid: 'c_def', deferredDays: 1 })).status, 'OK');
    const o = await forCustomer('u_mgr', 'c_def');
    await setDoc(env, 'orders/' + o.result.orderId, { createdAt: '2026-11-01T08:00:00.000Z' });
    const reminders = () => mails().filter((m) => m.kind === 'payment_reminder');
    let b = reminders().length;
    await CO.runScheduledAlerts(Date.parse('2026-11-01T10:00:00Z'));
    let sent = reminders().slice(b);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /מועד התשלום הוא 02\.11\.2026 \(בעוד יום אחד\)/);
    assert.ok(!/בעוד 3 ימים/.test(sent[0].text), sent[0].text);
    // באיחור: השרת לא רץ עד 5.11 – נשלחת התזכורת האחרונה שעברה ("ביום", 2.11), והטקסט אומר שעברו 3 ימים, ולא "היום"
    b = reminders().length;
    await CO.runScheduledAlerts(Date.parse('2026-11-05T10:00:00Z'));
    sent = reminders().slice(b);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /עברו 3 ימים ממועד התשלום \(02\.11\.2026\)/);
    assert.ok(!/היום/.test(sent[0].text), sent[0].text);
    // יחידה: היום, ועבר יום אחד
    assert.match(CO.reminderText('X', '2026-11-02', '2026-11-02', 10), /^תזכורת: היום \(02\.11\.2026\) מועד התשלום להזמנה X, סכום לתשלום 10\.00 ₪/);
    assert.match(CO.reminderText('X', '2026-11-02', '2026-11-03', null), /עברו יום אחד ממועד התשלום/);
  });

  it('תזכורות תשלום: הגדרה כללית ב-settings/private, והגדרה לכל לקוח (זמנים משלו או כיבוי) ב-setPaymentTerms; הזמנה שבוטלה – בלי תזכורת', async () => {
    const { CO } = inProcess();
    const created = '2026-11-01T08:00:00.000Z';
    const mk = async (cu) => { const o = await forCustomer('u_mgr', cu); await setDoc(env, 'orders/' + o.result.orderId, { createdAt: created }); return o.result.orderId; };
    const at = (date) => Date.parse(`${date}T10:00:00Z`);
    const reminders = () => mails().filter((m) => m.kind === 'payment_reminder');
    const run = async (t) => { const b = reminders().length; await CO.runScheduledAlerts(t); return reminders().slice(b); };
    // כללי: יום אחד לפני בלבד
    const s = await call('updateSiteSettings', 'u_mgr', { doc: 'private', values: { 'payments.deferredReminderDays': [-1] } });
    assert.equal(s.status, 'OK', s.message);
    assert.equal((await call('updateSiteSettings', 'u_mgr', { doc: 'private', values: { 'payments.deferredReminderDays': [400] } })).status, 'INVALID_ARGUMENT');
    // c_def2: כבוי. c_def: זמנים משלו – יומיים אחרי
    assert.equal((await call('setPaymentTerms', 'u_emp', { customerUid: 'c_def2', paymentReminders: { enabled: false } })).status, 'PERMISSION_DENIED');
    const off = await call('setPaymentTerms', 'u_mgr', { customerUid: 'c_def2', paymentReminders: { enabled: false } });
    assert.deepEqual([off.status, off.result && off.result.terms.paymentReminders], ['OK', { enabled: false }], off.message);
    const own = await call('setPaymentTerms', 'u_mgr', { customerUid: 'c_def', paymentReminders: { enabled: true, days: [2] } });
    assert.equal(own.status, 'OK', own.message);
    assert.equal((await call('setPaymentTerms', 'u_mgr', { customerUid: 'c_def', paymentReminders: { enabled: true, days: [2, 2] } })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('setPaymentTerms', 'u_mgr', { customerUid: 'c_whl', paymentTerms: 'deferred' })).status, 'INVALID_ARGUMENT', 'שוטף בלי ימים');
    const a = await mk('c_def'); const b = await mk('c_def2');
    const cancelled = await mk('c_def');
    await setDoc(env, 'orders/' + cancelled, { status: 'cancelled' });
    assert.equal((await run(at('2026-11-30'))).length, 0, 'יום לפני – c_def לפי ההגדרה שלו, c_def2 כבוי');
    const x = await run(at('2026-12-03'));
    assert.deepEqual(x.map((m) => m.to), ['c_def@example.invalid'], 'רק c_def, ורק פעם אחת (לא ההזמנה שבוטלה)');
    assert.deepEqual((await docOf(env, 'orders/' + a)).paymentRemindersSent, [2]);
    assert.equal((await docOf(env, 'orders/' + b)).paymentRemindersSent, undefined);
    assert.equal((await docOf(env, 'orders/' + cancelled)).paymentRemindersSent, undefined);
  });

  it('תזכורות תשלום: הפונקציה המתוזמנת scheduledAlerts עצמה שולחת (הפעלה ישירה, השעון האמיתי)', async () => {
    const { CO } = inProcess();
    const o = await forCustomer('u_mgr', 'c_def');
    // לפני 40 יום: המועד עבר לפני 10 ימים ← רק "שבוע אחרי"
    await setDoc(env, 'orders/' + o.result.orderId, { createdAt: new Date(Date.now() - 40 * 86400000).toISOString() });
    const b = mails().length;
    await require('../functions/index.js').scheduledAlerts.run({ scheduleTime: new Date().toISOString() });
    const sent = mails().slice(b).filter((m) => m.kind === 'payment_reminder');
    if (CO.ilParts(Date.now()).hour >= 9) {
      assert.equal(sent.length, 1);
      assert.deepEqual((await docOf(env, 'orders/' + o.result.orderId)).paymentRemindersSent, [-3, 0, 7]);
    } else {
      assert.equal(sent.length, 0, 'לפני 9:00 בישראל – לא שולחים');
      console.log('# הבדיקה רצה לפני 9:00 בישראל – נבדק רק שלא נשלח');
    }
  });

  // ---------------- סבב שני, סעיף 3: סיטונאי מושבת – העגלה נשמרת (אימות) ----------------
  it('אימות – סבב שני 3: העגלה של סיטונאי מושבת לא נמחקת (לא בהזמנה שנדחית, לא בפונקציה המתוזמנת, ואין בשרת קוד שמוחק עגלות)', async () => {
    const { CO } = inProcess();
    await assertSucceeds(env.authenticatedContext('c_off').firestore().doc('carts/c_off/cart_items/x1').set({ productId: 'pA', variantId: 'v1', packs: 2 }));
    assert.equal((await call('createOrder', 'c_off', ORDER([ITEM('pA', 1)]))).status, 'FAILED_PRECONDITION');
    assert.equal((await forCustomer('u_emp', 'c_off')).status, 'FAILED_PRECONDITION');
    await CO.runScheduledAlerts(Date.now() + 90 * 86400000);
    assert.deepEqual(await docOf(env, 'carts/c_off/cart_items/x1'), { productId: 'pA', variantId: 'v1', packs: 2 });
    // === שלב 5.6א – התחלה === קוראים את כל קובצי הקוד ב-lib, גם בתתי-תיקיות (lib/shared של 4.3), ולא תיקייה כאילו היא קובץ
    const libFiles = fs.readdirSync(path.join(H.ROOT, 'functions', 'lib'), { recursive: true }).filter((f) => /\.(js|cjs|mjs)$/.test(f));
    assert.ok(libFiles.some((f) => f.startsWith('shared' + path.sep)), 'תנאי קיום: גם הקבצים ב-lib/shared נקראים');
    const src = libFiles.map((f) => fs.readFileSync(path.join(H.ROOT, 'functions', 'lib', f), 'utf8')).join('\n') + fs.readFileSync(path.join(H.ROOT, 'functions', 'index.js'), 'utf8');
    // === שלב 5.6א – סוף ===
    assert.ok(!/carts|cart_items/.test(src), 'אין בשרת קוד שנוגע בעגלות');
  });

  // ---------------- הערות הבודק (לא מכשילות) ----------------
  it('הערת הבודק: הביטול האוטומטי עובר מהישנה לחדשה, ובכמה סבבים – גם כשיש יותר מ-200 הזמנות ממתינות', async () => {
    const { CO, db } = inProcess();
    const now = Date.now();
    const ids = [];
    await env.withSecurityRulesDisabled(async (c) => {
      const fdb = c.firestore();
      let b = fdb.batch();
      for (let k = 0; k < 260; k++) {
        // הישנה ביותר: לפני 400 דקות; כל הבאה – דקה אחריה. המזהה אקראי, כך שהסדר לפי מזהה שונה מהסדר לפי זמן
        const id = 'z' + crypto.randomBytes(6).toString('hex');
        ids.push({ id, k });
        b.set(fdb.doc('orders/' + id), { status: 'pending_payment', source: 'site', createdAt: new Date(now - (400 - k) * 60000).toISOString(), customerUid: null, orderNumber: 'demo-' + k });
        if (k % 200 === 199) { await b.commit(); b = fdb.batch(); }
      }
      b.set(fdb.doc('orders/young'), { status: 'pending_payment', source: 'site', createdAt: new Date(now - 10 * 60000).toISOString(), customerUid: null, orderNumber: 'demo-young' });
      await b.commit();
    });
    const settings = await CO.loadSettings(db);
    assert.equal(await CO.sweepAbandoned(db, settings, now, 20), 20);
    const st = async () => { const m = new Map(); await env.withSecurityRulesDisabled(async (c) => { (await c.firestore().collection('orders').get()).docs.forEach((d) => m.set(d.id, d.get('status'))); }); return m; };
    let s = await st();
    const cancelledK = ids.filter((x) => s.get(x.id) === 'cancelled').map((x) => x.k).sort((a, b) => a - b);
    assert.deepEqual(cancelledK, Array.from({ length: 20 }, (_, i) => i), '20 הישנות ביותר בוטלו ראשונות');
    const r = await CO.runScheduledAlerts(now);
    assert.equal(r.cancelled, 240);
    s = await st();
    assert.equal(ids.filter((x) => s.get(x.id) === 'cancelled').length, 260);
    assert.equal(s.get('young'), 'pending_payment');
  });

  it('תיקון בעיה 1: באמולטור הפורט של קישור התשלום לפי FUNCTIONS_EMULATOR_HOST, ולא לפי כתובת הבקשה; בענן – בלי שינוי', () => {
    const { CO } = inProcess();
    const keep = { b: process.env.PAYMENT_PAGE_BASE_URL, e: process.env.FUNCTIONS_EMULATOR, h: process.env.FUNCTIONS_EMULATOR_HOST };
    const req = { rawRequest: { headers: { host: 'evil.example:7777', 'x-forwarded-host': 'evil.example:8888' }, hostname: 'evil.example' } };
    const fixed = 'http://127.0.0.1:5001/demo-largpeami/us-central1/mockPaymentPage';
    try {
      process.env.PAYMENT_PAGE_BASE_URL = fixed;
      process.env.FUNCTIONS_EMULATOR = 'true';
      process.env.FUNCTIONS_EMULATOR_HOST = '127.0.0.1:19001';
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), 'http://127.0.0.1:19001/demo-largpeami/us-central1/mockPaymentPage?o=o1&t=t1');
      for (const bad of ['evil.example:9999', 'abc', '127.0.0.1:0', '127.0.0.1:99999', '']) {
        process.env.FUNCTIONS_EMULATOR_HOST = bad;
        assert.equal(CO.mockPageUrl(req, 'o1', 't1'), `${fixed}?o=o1&t=t1`, 'מארח לא תקין: ' + bad);
      }
      delete process.env.FUNCTIONS_EMULATOR_HOST;
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), `${fixed}?o=o1&t=t1`, 'בלי המשתנה – הכתובת מההגדרה, לא מהבקשה');
      process.env.FUNCTIONS_EMULATOR = 'false'; process.env.FUNCTIONS_EMULATOR_HOST = '127.0.0.1:19001';
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), `${fixed}?o=o1&t=t1`, 'מחוץ לאמולטור הפורט לא משתנה');
      process.env.PAYMENT_PAGE_BASE_URL = 'https://pay.example.com/mockPaymentPage';
      process.env.FUNCTIONS_EMULATOR = 'true';
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), 'https://pay.example.com/mockPaymentPage?o=o1&t=t1', 'https לא משתנה');
    } finally {
      for (const [k, v] of [['PAYMENT_PAGE_BASE_URL', keep.b], ['FUNCTIONS_EMULATOR', keep.e], ['FUNCTIONS_EMULATOR_HOST', keep.h]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  });

  it('הערת הבודק: קישור התשלום נבנה מההגדרה PAYMENT_PAGE_BASE_URL, ולא מכתובת הבקשה; בלי הגדרה – נתיב יחסי', () => {
    const { CO } = inProcess();
    const keep = { b: process.env.PAYMENT_PAGE_BASE_URL, e: process.env.FUNCTIONS_EMULATOR };
    const req = { rawRequest: { headers: { host: 'evil.example' } } };
    try {
      process.env.FUNCTIONS_EMULATOR = 'false';
      process.env.PAYMENT_PAGE_BASE_URL = 'https://pay.example.com/mockPaymentPage/';
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), 'https://pay.example.com/mockPaymentPage?o=o1&t=t1');
      delete process.env.PAYMENT_PAGE_BASE_URL;
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), '/mockPaymentPage?o=o1&t=t1');
      for (const bad of ['javascript:alert(1)', 'http://evil.example/x', 'https://a.example/x?y=1', 'לא כתובת']) {
        process.env.PAYMENT_PAGE_BASE_URL = bad;
        assert.equal(CO.mockPageUrl(req, 'o1', 't1'), '/mockPaymentPage?o=o1&t=t1', bad);
      }
      process.env.FUNCTIONS_EMULATOR = 'true'; delete process.env.PAYMENT_PAGE_BASE_URL;
      assert.equal(CO.mockPageUrl(req, 'o1', 't1'), `/${process.env.GCLOUD_PROJECT}/us-central1/mockPaymentPage?o=o1&t=t1`);
    } finally {
      if (keep.b === undefined) delete process.env.PAYMENT_PAGE_BASE_URL; else process.env.PAYMENT_PAGE_BASE_URL = keep.b;
      if (keep.e === undefined) delete process.env.FUNCTIONS_EMULATOR; else process.env.FUNCTIONS_EMULATOR = keep.e;
    }
  });
});
