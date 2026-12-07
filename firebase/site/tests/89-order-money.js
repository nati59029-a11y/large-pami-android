'use strict';
// שלב 2.2: חיוב, אישור לקוח, מסגרת שפגה, ביטול וזיכוי (01-תוכנית-שלב-2.md, שלב 2.2). functions/lib/orderMoney.js, payMock.js.
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים, ושתפקיד מורשה כן מצליח (תנאי קיום).
// issueInvoice של שלב 2.3: מאז המיזוג (שלב 2.4) – המודול האמיתי (lib/invoices.js). בתהליך הבדיקות הוא עטוף ב"מרגל" שרק רושם
// כל קריאה (ISSUED); ההפקה עצמה (מספר, נעילה, סכומים, PDF) אמיתית. גרסת דמה שנכשלת – רק בבדיקה של "כישלון בהפקה".
// סכומים בבדיקה מחושבים כאן מחדש, באגורות, בלי להשתמש בקוד של השרת (חשבון בכלי).

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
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
  return { status, reason, result: json && json.result, message: json && json.error && json.error.message, raw: text };
}

// הפעלה בתהליך הבדיקות (firebase-admin מול האמולטור), עם שעון מדומה וספק דמה שאפשר לספור ולשלוט בו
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
  if (!process.env.BACKUP_BUCKET) process.env.BACKUP_BUCKET = H.PROJECT_ID; // כמו functions/.env.demo-largpeami – ה-PDF נשמר באמולטור
  require('../functions/index.js');
  const A = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!A.getApps().length) A.initializeApp();
  INP = {
    OM: require('../functions/lib/orderMoney'), OF: require('../functions/lib/orderFlow'), CO: require('../functions/lib/checkout'),
    PM: require('../functions/lib/payMock'), SO: require('../functions/lib/staffOrders'), INV: require('../functions/lib/invoices'),
    db: () => require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore(),
  };
  return INP;
}
// בקשה בתהליך: כמו onCall (request.auth + request.data)
const rq = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@example.invalid' } } : null, data });
const codeOf = (e) => (e && e.details && e.details.reason) || (e && e.code) || String(e);
async function settle(p) { try { return { ok: true, v: await p }; } catch (e) { return { ok: false, e, reason: codeOf(e), code: e.code }; } }

// issueInvoice האמיתי (שלב 2.3), עטוף ב"מרגל": ISSUED = ההפקות שהצליחו (חשבונית חדשה), עם הקלט שהתקבל
const ISSUED = [];
function spyInvoices() {
  const { OM, INV } = inProcess();
  ISSUED.length = 0;
  OM._setInvoiceIssuer(async (orderId, docType, opts) => {
    const r = await INV.issueInvoice(orderId, docType, opts);
    if (r.created) ISSUED.push({ orderId, docType, opts: opts || {}, id: r.invoiceId, number: r.number, total: r.total });
    return r;
  });
}

const CONTACT = { name: 'דמו לקוחה', phone: '050-7654321', email: 'c_priv@example.invalid' };
const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }, { id: 'jerusalem', name: 'ירושלים והסביבה', manualFee: true, pickupOnly: false }];
const PRICES = { pA: 100, pB: 50, pC: 300, pD: 90 }; // ₪ – המחיר הפרטי (כולל מע"מ)
const AUTH_HOURS = 168;

async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true }, extra));
    cust('c_priv', 'customer_private', { createdVia: 'checkout' });
    cust('c_priv2', 'customer_private', { createdVia: 'checkout' });
    cust('c_whl', 'customer_wholesale');
    b.set(db.doc('wholesale_terms/c_whl'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    for (const [id, price] of Object.entries(PRICES)) {
      b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, soldOutAll: false });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
    }
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), {
      invoices: { vatRate: 18 }, pickup: { reminderHoursBeforeExpiry: 12 }, customerApproval: { timeoutHours: 24 },
      payments: { pendingPaymentTimeoutMinutes: 60, authValidityHours: AUTH_HOURS, authExpiryWarnPercent: 25, retryTimeoutHours: 48 },
    });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50 } });
    await b.commit();
  });
}

// הזמנה בכרטיס אשראי, עם מסגרת (payments, status = authorized) – כמו אחרי paymentWebhook של שלב 1.5.
// o: { id, status, kind: 'pickup' | 'delivery', extra, auth: { amount, createdAt, cardToken } | false, items }
async function mkOrders(env, list) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    for (const o of list) {
      const fulfillment = o.kind === 'delivery' ? 'delivery' : 'pickup';
      const deferred = o.deferred === true;
      const lines = o.items || [{ itemId: 'i1', productId: 'pA', packs: 2 }, { itemId: 'i2', productId: 'pB', packs: 1 }];
      const priced = lines.map((l) => ({ itemId: l.itemId, productId: l.productId, variantId: 'v1', packs: l.packs, unitPrice: PRICES[l.productId], lineTotal: PRICES[l.productId] * l.packs, priceSource: 'private' }));
      const sub = priced.reduce((s, l) => s + l.unitPrice * l.packs * 100, 0) / 100;
      const ship = o.ship == null ? 0 : o.ship;
      const total = sub + ship;
      const authAmount = o.auth === false || deferred ? null : (o.auth && o.auth.amount) || total;
      b.set(db.doc('orders/' + o.id), Object.assign({
        orderNumber: 'T-' + o.id, customerUid: deferred ? 'c_whl' : 'c_priv', customerType: deferred ? 'customer_wholesale' : 'customer_private', contact: CONTACT, status: o.status, hold: null,
        fulfillment, address: null, zoneId: fulfillment === 'delivery' ? 'beit_shemesh' : null, earliestDate: '2026-11-01', estimatedDate: null,
        paymentTerms: deferred ? 'deferred' : 'card', source: 'site', createdAt: '2026-10-30T08:00:00.000Z', cancelReason: null, isDemo: true,
      }, deferred ? { paymentStatus: 'open', deferredDays: 30 } : {}, o.extra || {}));
      for (const l of priced) b.set(db.doc(`orders/${o.id}/order_items/${l.itemId}`), { productId: l.productId, variantId: 'v1', nameSnapshot: 'דמו – ' + l.productId, colorSnapshot: 'זהב', packs: l.packs, designId: null, stockStatus: (o.lineStatus && o.lineStatus[l.itemId]) || 'pending', isDemo: true });
      b.set(db.doc(`orders/${o.id}/order_pricing/main`), Object.assign({
        vatPercent: 18, pricesIncludeVat: true, subtotal: sub, shippingFee: ship, shippingFeeSetBy: 'auto', total, installments: 1, maxInstallmentsAllowed: 1,
        authorizedAmount: authAmount, chargedAmount: null, isDemo: true, items: priced,
      }, o.pricing || {}));
      if (authAmount !== null) {
        b.set(db.doc(`payments/${o.id}_mocka_${o.id}`), Object.assign({
          orderId: o.id, provider: 'mock', providerTxId: 'mocka_' + o.id, idempotencyKey: 'mocka_' + o.id, status: 'authorized', authorizedAmount: authAmount, installments: 1,
          attempts: [{ at: '2026-10-30T08:00:00.000Z', result: 'authorized' }], createdAt: (o.auth && o.auth.createdAt) || new Date().toISOString(), isDemo: true,
        }, o.auth && o.auth.cardToken ? { cardToken: o.auth.cardToken } : {}));
      }
    }
    await b.commit();
  });
}
async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const eventsOf = (env, id) => adminDb(env, async (db) => (await db.collection(`orders/${id}/order_events`).get()).docs.map((d) => d.data()));
// שלב 2.5: רק האזור האישי (channel 'site'). מסמכי המייל (channel 'email') נבדקים ב-92-notify.js
const notesOf = (env, id) => adminDb(env, async (db) => (await db.collection('notifications').where('orderId', '==', id).get()).docs.map((d) => d.data()).filter((n) => n.channel === 'site'));
const paysOf = (env, id) => adminDb(env, async (db) => (await db.collection('payments').where('orderId', '==', id).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const invoicesOf = (env, id) => adminDb(env, async (db) => (await db.collection('invoices').where('orderId', '==', id).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
async function snapshot(env, id) {
  return adminDb(env, async (db) => {
    const sub = async (n) => (await db.collection(`orders/${id}/${n}`).get()).docs.map((d) => [d.id, d.data()]).sort();
    const o = await db.doc('orders/' + id).get();
    const pays = await db.collection('payments').where('orderId', '==', id).get();
    const n = await db.collection('notifications').where('orderId', '==', id).get();
    return JSON.stringify({ o: o.data(), items: await sub('order_items'), pricing: await sub('order_pricing'), events: await sub('order_events'), pays: pays.docs.map((d) => [d.id, d.data()]).sort(), notes: n.size });
  });
}
// חשבון בכלי: הסכום לחיוב מהשורות (מחיר × חבילות, שורות שלא הורדו) + משלוח – באגורות, בלי קוד השרת
const expectAgorot = (pricing) => pricing.items.filter((x) => x.removed !== true).reduce((s, x) => s + Math.round(x.unitPrice * 100) * x.packs, 0) + Math.round((pricing.shippingFee || 0) * 100);
// הקישור לתשלום מהמייל (MAIL_PROVIDER=log ביומן המקומי של תהליך הבדיקות)
function paymentLinkToken(orderNumber) {
  const f = path.join(os.tmpdir(), 'large-pami-mail.log');
  const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  const m = lines.filter((l) => l.kind === 'payment_link' && l.text.includes(orderNumber)).pop();
  const r = m && /[?&]r=([A-Za-z0-9_-]{43})/.exec(m.text);
  return r ? r[1] : null;
}
const H_ = 3600000;

describe('שלב 2.2 – חיוב, אישור, מסגרת שפגה, ביטול וזיכוי (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => {
    await seed(env);
    const { OF, PM } = inProcess();
    OF.clock._set(); PM._mock.reset(); spyInvoices();
  });
  after(async () => {
    const { OF, OM } = inProcess();
    OF.clock._set(); OM._setInvoiceIssuer(null);
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ---------------- 1. "יש הכול" פעמיים, גם במקביל ----------------
  it('"יש הכול" 5 פעמים במקביל (Promise.all) = חיוב אחד, חשבונית אחת, מעבר אחד; ועוד לחיצה אחר כך – נדחית בלי פנייה לספק', async () => {
    const { OM, PM } = inProcess();
    await mkOrders(env, [{ id: 'd1', status: 'stock_check' }]);
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => settle(OM.confirmStock(rq('u_emp', { orderId: 'd1' })))));
    const ok = rs.filter((r) => r.ok);
    assert.equal(ok.length, 1, JSON.stringify(rs.map((r) => r.ok ? r.v.result : r.reason)));
    assert.equal(ok[0].v.result, 'charged');
    for (const r of rs.filter((x) => !x.ok)) assert.ok(['charge-in-progress', 'bad-transition'].includes(r.reason), r.reason);
    assert.equal(PM._mock.calls('capture').length, 1, 'פנייה אחת לספק');
    assert.equal(ISSUED.length, 1, 'חשבונית אחת');
    assert.equal(ISSUED[0].docType, 'tax_invoice_receipt');
    const order = await docOf(env, 'orders/d1');
    assert.equal(order.status, 'awaiting_packing');
    assert.deepEqual(order.invoiceIds, [ISSUED[0].id]);
    assert.equal(order.stockCheckedBy, 'u_emp');
    assert.equal((await eventsOf(env, 'd1')).filter((e) => e.action === 'confirm_stock').length, 1);
    const pays = await paysOf(env, 'd1');
    const charges = pays.filter((p) => p.kind === 'charge');
    assert.equal(charges.length, 1); assert.equal(charges[0].status, 'charged'); assert.equal(charges[0].chargedAmount, 250);
    assert.equal(pays.find((p) => !p.kind).status, 'charged');
    assert.equal((await docOf(env, 'orders/d1/order_pricing/main')).chargedAmount, 250);
    assert.equal((await invoicesOf(env, 'd1')).length, 1);
    // שורות שלא סומנו – "יש הכול" מסמן אותן ok, עם מי ומתי
    const i1 = await docOf(env, 'orders/d1/order_items/i1');
    assert.equal(i1.stockStatus, 'ok'); assert.equal(i1.checkedBy, 'u_emp');
    const again = await settle(OM.confirmStock(rq('u_emp', { orderId: 'd1' })));
    assert.equal(again.reason, 'bad-transition');
    assert.equal(PM._mock.calls().length, 1); assert.equal(ISSUED.length, 1);
  });

  it('"יש הכול" 4 פעמים במקביל דרך האמולטור (HTTP) = חיוב אחד, מעבר אחד וחשבונית אמיתית אחת (מודול 2.3 בתהליך הפונקציות, בלי מרגל)', async () => {
    await mkOrders(env, [{ id: 'd2', status: 'stock_check' }]);
    const rs = await Promise.all([1, 2, 3, 4].map(() => call('confirmStock', 'u_emp', { orderId: 'd2' })));
    assert.equal(rs.filter((r) => r.status === 'OK').length, 1, rs.map((r) => r.status + ':' + (r.reason || '')).join(','));
    const ok = rs.find((r) => r.status === 'OK').result;
    assert.equal(ok.result, 'charged');
    const charges = (await paysOf(env, 'd2')).filter((p) => p.kind === 'charge');
    assert.equal(charges.length, 1); assert.equal(charges[0].status, 'charged');
    assert.equal(charges[0].parts.length, 1, 'חלק חיוב אחד אצל הספק');
    assert.equal((await eventsOf(env, 'd2')).filter((e) => e.action === 'confirm_stock').length, 1);
    // שלב 2.4 (אינטגרציה): בענף המאוחד יש lib/invoices.js – חשבונית מס/קבלה אמיתית, נעולה, עם PDF
    assert.equal(ok.invoiceId, 'tax_invoice_receipt_1'); assert.equal(ok.invoiceError, null);
    const invs = await invoicesOf(env, 'd2');
    assert.equal(invs.length, 1);
    assert.deepEqual([invs[0].docType, invs[0].number, invs[0].total, invs[0].locked, invs[0].buyerUid, invs[0].isDemo], ['tax_invoice_receipt', 1, 250, true, 'c_priv', true]);
    assert.equal(charges[0].invoiceId, 'tax_invoice_receipt_1');
    assert.deepEqual((await docOf(env, 'orders/d2')).invoiceIds, ['tax_invoice_receipt_1']);
    assert.equal((await notesOf(env, 'd2')).filter((n) => n.kind === 'invoice_failed').length, 0, 'אין התראת כישלון');
    assert.equal((await docOf(env, 'invoice_counters/tax_invoice_receipt')).next, 2);
  });

  it('כישלון בהפקת החשבונית (גרסת דמה שנכשלת): החיוב נשאר, לא נלקח מספר, נרשם ביומן למנהל והמנהל מקבל התראה; הפקה ידנית אחר כך עובדת', async () => {
    const { OM, PM, INV } = inProcess();
    await mkOrders(env, [{ id: 'd3', status: 'stock_check' }]);
    OM._setInvoiceIssuer(async () => { throw Object.assign(new Error('דמה: שרות החשבוניות לא זמין'), { code: 'demo-invoice-down' }); });
    const r = await OM.confirmStock(rq('u_emp', { orderId: 'd3' }));
    assert.deepEqual([r.result, r.invoiceId, r.invoiceError], ['charged', null, 'demo-invoice-down']);
    assert.equal(PM._mock.calls('capture').length, 1);
    assert.equal((await docOf(env, 'orders/d3')).status, 'awaiting_packing');
    assert.equal((await docOf(env, 'orders/d3/order_pricing/main')).chargedAmount, 250);
    assert.equal((await invoicesOf(env, 'd3')).length, 0);
    assert.equal(await docOf(env, 'invoice_counters/tax_invoice_receipt'), null, 'לא נלקח מספר');
    assert.equal((await eventsOf(env, 'd3')).filter((e) => e.action === 'invoice_failed' && e.visibility === 'manager').length, 1);
    assert.equal((await notesOf(env, 'd3')).filter((n) => n.kind === 'invoice_failed' && n.to === 'manager').length, 1);
    assert.equal((await paysOf(env, 'd3')).find((p) => p.kind === 'charge').invoiceError, 'demo-invoice-down');
    // המנהל מפיק ידנית (הממשק האמיתי) – מספר 1, בלי חיוב נוסף
    OM._setInvoiceIssuer(null);
    const m = await INV.issueInvoice('d3', 'tax_invoice_receipt', {});
    assert.deepEqual([m.invoiceId, m.total, m.created], ['tax_invoice_receipt_1', 250, true]);
    assert.equal(PM._mock.calls('capture').length, 1);
  });

  it('תקלה באמצע חיוב: נעילה "תקועה" (יותר מ-10 דקות) עם חיוב מהמסגרת שכבר בוצע – הניסיון החוזר לא פונה לספק שוב; ובזמן ביטול – אין חיוב', async () => {
    const { OM, OF, PM, db } = inProcess();
    const t0 = Date.parse('2026-11-03T08:00:00.000Z');
    await mkOrders(env, [{ id: 'k1', status: 'stock_check' }, { id: 'k2', status: 'stock_check' }]);
    const fp = OM.fingerprintOf(await docOf(env, 'orders/k1/order_pricing/main'));
    const key = `k1_charge_${fp}`;
    const stale = new Date(t0 - 11 * 60000).toISOString();
    await db().doc('payments/' + key).set({ orderId: 'k1', kind: 'charge', provider: 'mock', status: 'processing', idempotencyKey: key, amount: 250, chargedAmount: 0, parts: [], fingerprint: fp, createdAt: stale, updatedAt: stale, isDemo: true });
    await db().doc('payments/k1_mocka_k1').update({ status: 'charged', chargedAmount: 250, capturedBy: key, captureTxId: 'mockc_crashed_k1' });
    OF.clock._set(() => t0);
    const r = await OM.confirmStock(rq('u_emp', { orderId: 'k1' }));
    assert.equal(r.result, 'charged');
    assert.equal(PM._mock.calls().length, 0, 'החיוב שכבר בוצע לא חוזר');
    const lock = await docOf(env, 'payments/' + key);
    assert.deepEqual([lock.status, lock.chargedAmount, lock.parts.length, lock.parts[0].providerTxId], ['charged', 250, 1, 'mockc_crashed_k1']);
    // ביטול בתהליך (נעילת ביטול טרייה) – "יש הכול" נעצר בלי פנייה לספק
    await db().doc('payments/k2_cancel').set({ orderId: 'k2', kind: 'cancel', status: 'processing', createdAt: new Date(t0).toISOString(), updatedAt: new Date(t0).toISOString() });
    assert.equal((await settle(OM.confirmStock(rq('u_emp', { orderId: 'k2' })))).reason, 'cancel-in-progress');
    assert.equal(PM._mock.calls().length, 0);
  });

  // ---------------- 2. שינוי ← אישור לפני חיוב; אישור בטלפון; שינוי אחרי אישור ----------------
  it('תחליף יקר מהמסגרת: אין חיוב לפני אישור; טלפון בלי סימון נדחה; שינוי סכום אחרי אישור מבטל אותו; אחרי אישור באתר – חיוב עד המסגרת וקישור להפרש (ה8)', async () => {
    const { OM, OF, SO, PM, db } = inProcess();
    await mkOrders(env, [{ id: 'a1', status: 'stock_check', lineStatus: { i1: 'missing' } }]);
    // "חסר" בלי תחליף – "יש הכול" נעצר
    assert.equal((await settle(OM.confirmStock(rq('u_emp', { orderId: 'a1' })))).reason, 'line-missing');
    // תחליף: pC (300 ₪) במקום pA (100 ₪), 2 חבילות – דרך markItem
    const ch = await OF.markItem(rq('u_emp', { orderId: 'a1', itemId: 'i1', mark: 'substitute', productId: 'pC', variantId: 'v1' }));
    assert.equal(ch.stockStatus, 'substituted'); assert.equal(ch.newItemId, 'i1s');
    let pricing = await docOf(env, 'orders/a1/order_pricing/main');
    assert.equal(expectAgorot(pricing), 2 * 30000 + 5000);
    assert.equal(Math.round(pricing.total * 100), 65000);
    assert.equal((await docOf(env, 'orders/a1/order_items/i1s')).substituteForItemId, 'i1');
    // "יש הכול" ← "שלח ללקוח לאישור", בלי פנייה לספק
    const r1 = await OM.confirmStock(rq('u_emp', { orderId: 'a1' }));
    assert.equal(r1.result, 'approval_requested'); assert.equal(r1.total, 650);
    assert.equal(PM._mock.calls().length, 0);
    let order = await docOf(env, 'orders/a1');
    assert.equal(order.hold, 'awaiting_customer_approval'); assert.equal(order.status, 'stock_check');
    assert.equal((await notesOf(env, 'a1')).filter((n) => n.kind === 'approval_requested' && n.customerUid === 'c_priv').length, 1);
    // בזמן ההמתנה אי אפשר לחייב
    assert.equal((await settle(OM.confirmStock(rq('u_emp', { orderId: 'a1' })))).reason, 'on-hold');
    // אישור בטלפון בלי הסימון – נדחה, ושום דבר לא משתנה
    const before = await snapshot(env, 'a1');
    for (const bad of [{ amount: 650 }, { confirmed: false, amount: 650 }, { confirmed: 'true', amount: 650 }]) {
      assert.equal((await settle(OM.confirmPhoneApproval(rq('u_emp', Object.assign({ orderId: 'a1' }, bad))))).reason, 'phone-confirmation-required');
    }
    assert.equal((await settle(OM.confirmPhoneApproval(rq('u_emp', { orderId: 'a1', confirmed: true, amount: 600 })))).reason, 'amount-changed');
    assert.equal(await snapshot(env, 'a1'), before);
    // תנאי קיום: עם הסימון והסכום הנכון – עובר. נרשמים מי, מתי וכמה, והסכום = הסכום החדש
    const ph = await OM.confirmPhoneApproval(rq('u_emp', { orderId: 'a1', confirmed: true, amount: '650.00' }));
    assert.deepEqual([ph.method, ph.amount, ph.confirmedBy], ['phone', 650, 'u_emp']);
    order = await docOf(env, 'orders/a1');
    pricing = await docOf(env, 'orders/a1/order_pricing/main');
    assert.equal(order.hold, null);
    assert.deepEqual([order.customerApproval.answer, order.customerApproval.method, order.customerApproval.confirmedBy], ['approved', 'phone', 'u_emp']);
    assert.ok(Date.parse(order.customerApproval.answeredAt) > 0);
    assert.equal(Math.round(pricing.customerApproval.amount * 100), expectAgorot(pricing));
    // "לשנות סכום אחרי אישור": המנהל משנה מחיר שורה ← האישור כבר לא תקף ← שוב "שלח לאישור", בלי חיוב
    const sp = await SO.setOrderPricing(rq('u_mgr', { orderId: 'a1', lines: [{ itemId: 'i2', unitPrice: 45 }], recalcShipping: false }));
    assert.equal(sp.total, 645);
    const r2 = await OM.confirmStock(rq('u_emp', { orderId: 'a1' }));
    assert.equal(r2.result, 'approval_requested'); assert.equal(r2.total, 645);
    assert.equal(PM._mock.calls().length, 0, 'שום חיוב על הסכום הישן');
    // הלקוח מאשר באתר: סכום שונה ממה שבשרת – נדחה; הסכום הנכון – עובר
    assert.equal((await settle(OM.customerApprove(rq('c_priv', { orderId: 'a1', amount: 650 })))).reason, 'amount-changed');
    const ca = await OM.customerApprove(rq('c_priv', { orderId: 'a1', amount: 645 }));
    assert.deepEqual([ca.approved, ca.method, ca.amount], [true, 'site', 645]);
    // "חייב": 645 > מסגרת 250, ואין אסימון ← חיוב 250 מהמסגרת, וקישור תשלום להפרש (ה8)
    const r3 = await OM.confirmStock(rq('u_emp', { orderId: 'a1', expectedTotal: 645 }));
    assert.equal(r3.result, 'payment_retry'); assert.equal(r3.reason, 'over-limit');
    assert.deepEqual([r3.chargedAmount, r3.remaining], [250, 395]);
    assert.equal(PM._mock.calls('capture').length, 1); assert.equal(PM._mock.calls('capture')[0].amount, 25000);
    assert.equal((await docOf(env, 'orders/a1')).hold, 'payment_retry');
    assert.equal((await docOf(env, 'orders/a1/order_pricing/main')).paymentRetryAmount, 395);
    // הלקוח משלם בקישור (הודעה חתומה מהספק – כאן ישירות לקוד), ואז "חייב" מסיים בלי פנייה נוספת לספק
    const token = paymentLinkToken('T-a1');
    assert.ok(token, 'הקישור נשלח במייל (יומן מקומי)');
    const paid = await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: 'a1', token, amount: 39500, providerTxId: 'mockl_test_a1', ts: Date.now() });
    assert.equal(paid.paid, true);
    // אותה הודעה פעמיים – נספרת פעם אחת (duplicate). תשלום חדש באותו קישור – נדחה, הקישור כבר לא בתוקף
    assert.equal((await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: 'a1', token, amount: 39500, providerTxId: 'mockl_test_a1', ts: Date.now() })).duplicate, true);
    assert.equal((await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: 'a1', token, amount: 39500, providerTxId: 'mockl_test_a1b', ts: Date.now() })).code, 409, 'הקישור כבר לא בתוקף');
    const r4 = await OM.confirmStock(rq('u_emp', { orderId: 'a1' }));
    assert.equal(r4.result, 'charged');
    assert.equal(PM._mock.calls().length, 1, 'אין פנייה נוספת לספק');
    pricing = await docOf(env, 'orders/a1/order_pricing/main');
    assert.equal(Math.round(pricing.chargedAmount * 100), expectAgorot(pricing), 'הסכום שחויב = מוצרים + משלוח, מחושב מחדש');
    assert.equal(expectAgorot(pricing), 64500);
    assert.equal(ISSUED.length, 1);
    void db;
  });

  it('ה8 עם אסימון: תחליף יקר מהמסגרת ← חיוב 250 מהמסגרת + ההפרש באסימון, באותה לחיצה; הסכום = החישוב מחדש', async () => {
    const { OM, OF, PM } = inProcess();
    await mkOrders(env, [{ id: 'a2', status: 'stock_check', lineStatus: { i1: 'missing' }, auth: { cardToken: 'mocktok_a2_card' } }]);
    await OF.markItem(rq('u_emp', { orderId: 'a2', itemId: 'i1', mark: 'substitute', productId: 'pC', variantId: 'v1', packs: 1 }));
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: 'a2', confirmed: true, amount: 350 }));
    const r = await OM.confirmStock(rq('u_emp', { orderId: 'a2' }));
    assert.equal(r.result, 'charged');
    assert.deepEqual(PM._mock.calls().map((c) => [c.op, c.amount]), [['capture', 25000], ['chargeToken', 10000]]);
    const pricing = await docOf(env, 'orders/a2/order_pricing/main');
    assert.equal(expectAgorot(pricing), 35000); assert.equal(Math.round(pricing.chargedAmount * 100), 35000);
    const charge = (await paysOf(env, 'a2')).find((p) => p.kind === 'charge');
    assert.deepEqual(charge.parts.map((p) => [p.method, p.amount]), [['capture', 25000], ['token', 10000]]);
  });

  it('הורדת שורה ומשלוח ידני הם "שינוי": אישור נדרש; הורדה מורידה את הסכום; אי אפשר להוריד את כל השורות', async () => {
    const { OM, OF, PM } = inProcess();
    await mkOrders(env, [{ id: 'a3', status: 'stock_check', lineStatus: { i1: 'missing', i2: 'missing' } }, { id: 'a4', status: 'stock_check', kind: 'delivery', ship: 35, pricing: { shippingFeeSetBy: 'u_emp' } }]);
    const rm = await OF.markItem(rq('u_emp', { orderId: 'a3', itemId: 'i2', mark: 'remove' }));
    assert.equal(rm.stockStatus, 'removed'); assert.equal(rm.total, 200);
    assert.equal((await settle(OF.markItem(rq('u_emp', { orderId: 'a3', itemId: 'i1', mark: 'remove' })))).reason, 'all-removed');
    await OF.markItem(rq('u_emp', { orderId: 'a3', itemId: 'i1', mark: 'substitute', productId: 'pD', variantId: 'v1' }));
    const r = await OM.confirmStock(rq('u_emp', { orderId: 'a3' }));
    assert.equal(r.result, 'approval_requested'); assert.equal(r.total, 180);
    const r2 = await OM.confirmStock(rq('u_emp', { orderId: 'a4' }));
    assert.equal(r2.result, 'approval_requested'); assert.equal(r2.change, 'shipping');
    assert.equal(PM._mock.calls().length, 0);
  });

  // ---------------- 3. לקוח מאשר רק את ההזמנה שלו ----------------
  it('ניסיון פריצה: לקוח אחר, עובד, גולש וקישור שגוי לא מאשרים; ההזמנה לא משתנה. תנאי קיום: הבעלים מאשר (HTTP)', async () => {
    const { OM, OF } = inProcess();
    await mkOrders(env, [{ id: 'a5', status: 'stock_check', lineStatus: { i1: 'missing' }, extra: { accessTokenHash: require('node:crypto').createHash('sha256').update('A'.repeat(43)).digest('hex') } }]);
    await OF.markItem(rq('u_emp', { orderId: 'a5', itemId: 'i1', mark: 'remove' }));
    assert.equal((await OM.confirmStock(rq('u_emp', { orderId: 'a5' }))).result, 'approval_requested');
    const before = await snapshot(env, 'a5');
    const tries = [
      ['c_priv2', { orderId: 'a5', amount: 50 }, 'NOT_FOUND'],
      ['c_whl', { orderId: 'a5', amount: 50 }, 'NOT_FOUND'],
      ['u_emp', { orderId: 'a5', amount: 50 }, 'PERMISSION_DENIED'],
      [null, { orderId: 'a5', amount: 50 }, 'UNAUTHENTICATED'],
      [null, { orderId: 'a5', amount: 50, accessToken: 'B'.repeat(43) }, 'NOT_FOUND'],
      ['c_priv2', { orderId: 'a5', amount: 50, accessToken: 'B'.repeat(43) }, 'NOT_FOUND'],
    ];
    for (const [uid, data, st] of tries) {
      const r = await call('customerApprove', uid, data);
      assert.equal(r.status, st, `${uid}: ${r.raw}`);
    }
    assert.equal(await snapshot(env, 'a5'), before, 'שום שינוי אחרי ניסיונות הפריצה');
    // תנאי קיום: הבעלים (c_priv) מאשר דרך האמולטור
    const ok = await call('customerApprove', 'c_priv', { orderId: 'a5', amount: 50 });
    assert.equal(ok.status, 'OK', ok.raw);
    assert.equal((await docOf(env, 'orders/a5')).customerApproval.confirmedBy, 'c_priv');
    // ואחרי האישור – אישור נוסף לא אפשרי
    assert.equal((await call('customerApprove', 'c_priv', { orderId: 'a5', amount: 50 })).reason, 'not-awaiting-approval');
  });

  it('אישור עם קישור ההזמנה (לקוח בלי כרטיס): הקוד הנכון מאשר; ללקוח שלא מגיע אישור – אין', async () => {
    const { OM, OF } = inProcess();
    const tok = 'Q'.repeat(43);
    await mkOrders(env, [{ id: 'a6', status: 'stock_check', lineStatus: { i2: 'missing' }, extra: { customerUid: null, accessTokenHash: require('node:crypto').createHash('sha256').update(tok).digest('hex') } }]);
    await OF.markItem(rq('u_emp', { orderId: 'a6', itemId: 'i2', mark: 'remove' }));
    await OM.confirmStock(rq('u_emp', { orderId: 'a6' }));
    assert.equal((await settle(OM.customerApprove(rq('c_priv', { orderId: 'a6', amount: 200 })))).reason, 'no-order', 'הזמנה בלי כרטיס – לא של c_priv');
    const r = await OM.customerApprove(rq(null, { orderId: 'a6', amount: 200, accessToken: tok }));
    assert.equal(r.approved, true);
    assert.equal((await docOf(env, 'orders/a6')).customerApproval.confirmedBy, 'access_token');
  });

  // ---------------- 4. הסכום שחויב = החישוב מחדש ----------------
  it('הסכום השמור לא תואם לשורות (מסד "מזויף") – לא מחייבים בכלל', async () => {
    const { OM, PM } = inProcess();
    await mkOrders(env, [{ id: 'm1', status: 'stock_check', pricing: { total: 1 } }]);
    const before = await snapshot(env, 'm1');
    assert.equal((await settle(OM.confirmStock(rq('u_emp', { orderId: 'm1' })))).reason, 'pricing-mismatch');
    assert.equal(PM._mock.calls().length, 0);
    assert.equal(await snapshot(env, 'm1'), before);
    // וסכום שהעובד רואה ושונה מהשרת – נדחה ("רעננו")
    await mkOrders(env, [{ id: 'm2', status: 'stock_check' }]);
    assert.equal((await settle(OM.confirmStock(rq('u_emp', { orderId: 'm2', expectedTotal: 249 })))).reason, 'amount-changed');
    assert.equal(PM._mock.calls().length, 0);
  });

  // ---------------- 5. מסגרת שפגה ----------------
  it('מסגרת שפגה (בזמן מדומה): עם אסימון – חיוב באסימון; בלי אסימון – קישור תשלום ו-payment_retry; אחרי 48 שעות – התראה אחת למנהל', async () => {
    const { OM, OF, CO, PM, db } = inProcess();
    const t0 = Date.parse('2026-11-01T08:00:00.000Z');
    const created = new Date(t0 - (AUTH_HOURS + 1) * H_).toISOString(); // המסגרת נוצרה לפני 169 שעות; תוקף 168 – פגה
    await mkOrders(env, [{ id: 'x1', status: 'stock_check', auth: { createdAt: created, cardToken: 'mocktok_x1_card' } }, { id: 'x2', status: 'stock_check', auth: { createdAt: created } }]);
    OF.clock._set(() => t0);
    const a = await OM.confirmStock(rq('u_emp', { orderId: 'x1' }));
    assert.equal(a.result, 'charged');
    assert.deepEqual(PM._mock.calls().map((c) => c.op), ['capture', 'chargeToken']);
    const authX1 = (await paysOf(env, 'x1')).find((p) => !p.kind);
    assert.equal(authX1.status, 'expired');
    PM._mock.reset();
    const b = await OM.confirmStock(rq('u_emp', { orderId: 'x2' }));
    assert.deepEqual([b.result, b.reason, b.remaining, b.linkSent], ['payment_retry', 'expired', 250, true]);
    assert.deepEqual(PM._mock.calls().map((c) => c.op), ['capture']);
    const ord = await docOf(env, 'orders/x2');
    assert.equal(ord.hold, 'payment_retry');
    assert.equal(Date.parse(ord.paymentRetry.deadline) - t0, 48 * H_);
    assert.ok(paymentLinkToken('T-x2'), 'קישור תשלום נשלח');
    assert.equal((await notesOf(env, 'x2')).filter((n) => n.kind === 'payment_link').length, 1);
    // לפני 48 שעות – כלום. אחרי – התראה אחת למנהל, גם אחרי ריצה נוספת
    let r = await CO.runScheduledAlerts(t0 + 47 * H_);
    assert.equal(r.money.retryTimeouts, 0);
    r = await CO.runScheduledAlerts(t0 + 48 * H_ + 60000);
    assert.equal(r.money.retryTimeouts, 1);
    r = await CO.runScheduledAlerts(t0 + 49 * H_);
    assert.equal(r.money.retryTimeouts, 0);
    const mgr = (await notesOf(env, 'x2')).filter((n) => n.kind === 'payment_retry_timeout');
    assert.equal(mgr.length, 1); assert.equal(mgr[0].to, 'manager'); assert.equal(mgr[0].customerUid, null);
    // "תשלום נכשל" לפי בקשה: גם הוא ← קישור תשלום
    await mkOrders(env, [{ id: 'x3', status: 'stock_check' }]);
    PM._mock.force('capture', 'failed', 'card-declined');
    const c = await OM.confirmStock(rq('u_emp', { orderId: 'x3' }));
    assert.deepEqual([c.result, c.reason], ['payment_retry', 'failed']);
    // שליחה חוזרת של הקישור – מנהל בלבד; עובד נחסם (תנאי קיום: המנהל מצליח)
    assert.equal((await settle(OM.sendPaymentLink(rq('u_emp', { orderId: 'x3' })))).reason, 'manager-only');
    const re = await OM.sendPaymentLink(rq('u_mgr', { orderId: 'x3' }));
    assert.deepEqual([re.sent, re.amount], [true, 250]);
    assert.equal((await docOf(env, 'orders/x3')).paymentRetry.sentCount, 2);
    void db;
  });

  it('שכבה 1: התראה דחופה כשנשאר פחות מ-25% מזמן המסגרת – פעם אחת; ואישור לקוח שלא הגיע תוך 24 שעות – התראה אחת למנהל', async () => {
    const { OM, OF, CO } = inProcess();
    const t0 = Date.parse('2026-11-02T08:00:00.000Z');
    await mkOrders(env, [{ id: 'w1', status: 'received', auth: { createdAt: new Date(t0).toISOString() } }, { id: 'w2', status: 'stock_check', lineStatus: { i2: 'missing' }, auth: false }]);
    let r = await CO.runScheduledAlerts(t0 + 120 * H_); // נשארו 48 מתוך 168 (28.6%)
    assert.equal(r.money.authWarnings, 0);
    r = await CO.runScheduledAlerts(t0 + 126 * H_ + 60000); // נשארו פחות מ-42 שעות (25%)
    assert.equal(r.money.authWarnings, 1);
    r = await CO.runScheduledAlerts(t0 + 130 * H_);
    assert.equal(r.money.authWarnings, 0);
    assert.equal((await notesOf(env, 'w1')).filter((n) => n.kind === 'auth_expiry_warning' && n.to === 'manager').length, 1);
    // אישור לקוח
    OF.clock._set(() => t0);
    await OF.markItem(rq('u_emp', { orderId: 'w2', itemId: 'i2', mark: 'remove' }));
    assert.equal((await OM.confirmStock(rq('u_emp', { orderId: 'w2' }))).result, 'approval_requested');
    r = await CO.runScheduledAlerts(t0 + 23 * H_);
    assert.equal(r.money.approvalTimeouts, 0);
    r = await CO.runScheduledAlerts(t0 + 24 * H_ + 60000);
    assert.equal(r.money.approvalTimeouts, 1);
    r = await CO.runScheduledAlerts(t0 + 30 * H_);
    assert.equal(r.money.approvalTimeouts, 0);
    assert.equal((await notesOf(env, 'w2')).filter((n) => n.kind === 'approval_timeout' && n.to === 'manager').length, 1);
  });

  // ---------------- 6. ביטול וזיכוי ----------------
  it('ביטול לפני חיוב: המסגרת released; אחרי חיוב: refunded וחשבונית זיכוי אחת שמפנה למקורית; ביטול שני – נדחה, בלי פנייה נוספת', async () => {
    const { OM, PM } = inProcess();
    await mkOrders(env, [{ id: 'c1', status: 'stock_check' }, { id: 'c2', status: 'stock_check' }]);
    const r1 = await OM.cancelOrder(rq('u_mgr', { orderId: 'c1', reason: 'customer_request', note: 'הלקוחה ביקשה בטלפון' }));
    assert.deepEqual([r1.status, r1.payment], ['cancelled', 'released']);
    assert.equal((await paysOf(env, 'c1')).find((p) => !p.kind).status, 'released');
    const o1 = await docOf(env, 'orders/c1');
    assert.deepEqual([o1.status, o1.cancelReason, o1.cancelledBy], ['cancelled', 'customer_request', 'u_mgr']);
    assert.deepEqual(PM._mock.calls().map((c) => c.op), ['release']);
    assert.equal(ISSUED.length, 0, 'אין חשבונית זיכוי כשלא חויב');
    // אחרי חיוב
    await OM.confirmStock(rq('u_emp', { orderId: 'c2' }));
    const original = ISSUED[0].id;
    const r2 = await OM.cancelOrder(rq('u_mgr', { orderId: 'c2', reason: 'customer_request' }));
    assert.deepEqual([r2.status, r2.payment, r2.refundedAmount], ['cancelled', 'refunded', 250]);
    const pays = await paysOf(env, 'c2');
    assert.equal(pays.find((p) => p.kind === 'charge').status, 'refunded');
    assert.equal(pays.find((p) => !p.kind).status, 'refunded');
    const credits = ISSUED.filter((i) => i.docType === 'credit_invoice');
    assert.equal(credits.length, 1);
    assert.equal(credits[0].opts.relatedInvoiceId, original);
    assert.equal(r2.creditInvoiceId, credits[0].id);
    assert.deepEqual((await docOf(env, 'orders/c2')).invoiceIds.sort(), [original, credits[0].id].sort());
    assert.equal(PM._mock.calls('refund').length, 1); assert.equal(PM._mock.calls('refund')[0].amount, 25000);
    // שוב – נדחה (כבר בוטלה), וגם refundOrder: אין מה לזכות. אין פנייה נוספת לספק
    assert.equal((await settle(OM.cancelOrder(rq('u_mgr', { orderId: 'c2', reason: 'customer_request' })))).reason, 'bad-transition');
    assert.equal((await settle(OM.refundOrder(rq('u_mgr', { orderId: 'c2', reason: 'customer_request' })))).reason, 'nothing-to-refund');
    assert.equal(PM._mock.calls('refund').length, 1);
    assert.equal(ISSUED.filter((i) => i.docType === 'credit_invoice').length, 1);
  });

  it('עובד לא יכול לבטל או לזכות (HTTP), ושום דבר לא משתנה. תנאי קיום: ההזמנה קיימת ופתוחה, והמנהל מבטל – גם כשהיא ממתינה לאישור לקוח', async () => {
    const { OM, OF } = inProcess();
    await mkOrders(env, [{ id: 'c3', status: 'stock_check', lineStatus: { i2: 'missing' } }]);
    await OF.markItem(rq('u_emp', { orderId: 'c3', itemId: 'i2', mark: 'remove' }));
    await OM.confirmStock(rq('u_emp', { orderId: 'c3' }));
    assert.equal((await docOf(env, 'orders/c3')).hold, 'awaiting_customer_approval');
    const before = await snapshot(env, 'c3');
    for (const [fn, uid, st] of [['cancelOrder', 'u_emp', 'PERMISSION_DENIED'], ['refundOrder', 'u_emp', 'PERMISSION_DENIED'], ['cancelOrder', 'u_off', 'PERMISSION_DENIED'], ['cancelOrder', 'c_priv', 'PERMISSION_DENIED'], ['cancelOrder', null, 'UNAUTHENTICATED']]) {
      const r = await call(fn, uid, { orderId: 'c3', reason: 'customer_request' });
      assert.equal(r.status, st, `${fn}/${uid}: ${r.raw}`);
      if (uid === 'u_emp') assert.equal(r.reason, 'manager-only');
    }
    // בלי סיבה – נדחה גם למנהל
    assert.equal((await call('cancelOrder', 'u_mgr', { orderId: 'c3' })).reason, 'bad-reason');
    assert.equal(await snapshot(env, 'c3'), before);
    const ok = await call('cancelOrder', 'u_mgr', { orderId: 'c3', reason: 'manager_decision' });
    assert.equal(ok.status, 'OK', ok.raw);
    assert.deepEqual([ok.result.status, ok.result.payment], ['cancelled', 'released']);
    assert.equal((await docOf(env, 'orders/c3')).hold, null);
  });

  it('refundOrder על הזמנה שהושלמה: זיכוי מלא וחשבונית זיכוי, הסטטוס נשאר "הושלמה"; ללקוח – הודעה באזור האישי', async () => {
    const { OM, db } = inProcess();
    await mkOrders(env, [{ id: 'c4', status: 'stock_check' }]);
    await OM.confirmStock(rq('u_emp', { orderId: 'c4' }));
    await db().doc('orders/c4').update({ status: 'completed' });
    const r = await OM.refundOrder(rq('u_mgr', { orderId: 'c4', reason: 'customer_request', note: 'מוצר פגום' }));
    assert.deepEqual([r.status, r.payment, r.refundedAmount], ['completed', 'refunded', 250]);
    assert.equal(ISSUED.filter((i) => i.docType === 'credit_invoice').length, 1);
    assert.equal((await notesOf(env, 'c4')).filter((n) => n.kind === 'refund_issued' && n.customerUid === 'c_priv').length, 1);
  });

  // ---------------- סבב 2: ליקויים 1 ו-2 של הבודק ----------------
  // הזמנה של 250 ₪ עם מסגרת של 100: אחרי אישור בטלפון – 100 מהמסגרת, וקישור ל-150
  async function retryOrder(id) {
    const { OM } = inProcess();
    await mkOrders(env, [{ id, status: 'stock_check', auth: { amount: 100 } }]);
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: id, confirmed: true, amount: 250 }));
    const r = await OM.confirmStock(rq('u_emp', { orderId: id }));
    assert.deepEqual([r.result, r.chargedAmount, r.remaining], ['payment_retry', 100, 150]);
    const token = paymentLinkToken('T-' + id);
    assert.ok(token);
    return token;
  }
  const linkMsg = (orderId, token, amount, tx) => ({ provider: 'mock', event: 'retry_charged', orderId, token, amount, providerTxId: tx, ts: Date.now() });

  it('ליקוי 1 (סבב 1): תשלום בקישור באמצע ביטול – נדחה, נרשם ביומן ומתריע למנהל; הביטול מזכה את כל מה שחויב', async () => {
    const { OM, PM } = inProcess();
    const token = await retryOrder('r1');
    const orig = PM.provider.refund;
    let h = null;
    PM.provider.refund = async (a) => { const r = await orig(a); if (!h) h = await OM.handleRetryPayment(linkMsg('r1', token, 15000, 'mockl_race_r1')); return r; };
    let c;
    try { c = await OM.cancelOrder(rq('u_mgr', { orderId: 'r1', reason: 'manager_decision' })); } finally { PM.provider.refund = orig; }
    assert.deepEqual([h.code, h.error, h.rejected], [409, 'cancel-in-progress', true]);
    assert.deepEqual([c.status, c.payment, c.refundedAmount], ['cancelled', 'refunded', 100]);
    const charge = (await paysOf(env, 'r1')).find((x) => x.kind === 'charge');
    assert.equal(charge.parts.length, 1, 'התשלום בקישור לא נרשם כחיוב');
    assert.equal(charge.status, 'refunded'); assert.equal(charge.refundedAmount, 100);
    const ev = (await eventsOf(env, 'r1')).filter((e) => e.action === 'payment_link_rejected');
    assert.equal(ev.length, 1); assert.equal(ev[0].visibility, 'manager'); assert.equal(ev[0].data.error, 'cancel-in-progress');
    assert.equal((await notesOf(env, 'r1')).filter((n) => n.kind === 'payment_link_rejected' && n.to === 'manager').length, 1);
    // תשלום שמגיע אחרי הביטול – גם הוא נדחה ונרשם (הערה של הבודק)
    const late = await OM.handleRetryPayment(linkMsg('r1', token, 15000, 'mockl_late_r1'));
    assert.deepEqual([late.code, late.error], [409, 'not-awaiting-payment']);
    assert.equal((await eventsOf(env, 'r1')).filter((e) => e.action === 'payment_link_rejected').length, 2);
  });

  it('ליקוי 1 (סבב 1): חיוב שנוסף בכל זאת בזמן הזיכוי – הביטול קורא מחדש, מזכה גם אותו, ורק אז מבטל; "זוכה" רק כשהכול זוכה', async () => {
    const { OM, PM, db } = inProcess();
    await retryOrder('r2');
    const charge0 = (await paysOf(env, 'r2')).find((x) => x.kind === 'charge');
    const orig = PM.provider.refund;
    let injected = false;
    // מדמה תשלום שנרשם בדיוק בזמן הזיכוי (למשל ספק שלא מכבד את החסימה): חלק חדש במסמך החיוב
    PM.provider.refund = async (a) => {
      const r = await orig(a);
      if (!injected) { injected = true; await db().doc('payments/' + charge0.id).update({ parts: charge0.parts.concat([{ method: 'link', amount: 15000, providerTxId: 'mockl_slip_r2', at: new Date().toISOString() }]), chargedAmount: 250, status: 'charged' }); }
      return r;
    };
    let c;
    try { c = await OM.cancelOrder(rq('u_mgr', { orderId: 'r2', reason: 'manager_decision' })); } finally { PM.provider.refund = orig; }
    assert.deepEqual([c.status, c.payment, c.refundedAmount], ['cancelled', 'refunded', 250]);
    assert.deepEqual(PM._mock.calls('refund').map((x) => x.amount).sort((a, b) => a - b), [10000, 15000]);
    const charge = (await paysOf(env, 'r2')).find((x) => x.kind === 'charge');
    assert.equal(charge.status, 'refunded'); assert.equal(charge.refundedAmount, 250); assert.equal(charge.refundedParts.length, 2);
    assert.equal((await docOf(env, 'payments/r2_cancel')).passes, 2);
    assert.equal((await docOf(env, 'orders/r2/order_pricing/main')).refundedAmount, 250);
  });

  it('ליקוי 1 (סבב 1): זיכוי שנכשל אצל הספק – ההזמנה לא מבוטלת, לא מסומנת "זוכה", והמנהל מקבל התראה', async () => {
    const { OM, PM } = inProcess();
    await retryOrder('r3');
    PM._mock.force('refund', 'failed', 'provider-down');
    assert.equal((await settle(OM.cancelOrder(rq('u_mgr', { orderId: 'r3', reason: 'manager_decision' })))).reason, 'provider-failed');
    assert.equal((await docOf(env, 'orders/r3')).status, 'stock_check');
    assert.equal((await paysOf(env, 'r3')).find((x) => x.kind === 'charge').status, 'failed', 'לא מסומן "זוכה"');
    assert.equal((await notesOf(env, 'r3')).filter((n) => n.kind === 'refund_incomplete' && n.to === 'manager').length, 1);
    // ניסיון חוזר (הספק תקין) – מצליח, בלי זיכוי כפול
    const c = await OM.cancelOrder(rq('u_mgr', { orderId: 'r3', reason: 'manager_decision' }));
    assert.deepEqual([c.status, c.refundedAmount], ['cancelled', 100]);
  });

  it('ליקוי 2 (סבב 1): שינוי מחיר או שורה נחסם כשממתינים לתשלום בקישור ובאמצע חיוב; תנאי קיום: בלי אחד מהם – מותר', async () => {
    const { OM, OF, SO, db } = inProcess();
    const token = await retryOrder('p1');
    const before = await snapshot(env, 'p1');
    assert.equal((await settle(SO.setOrderPricing(rq('u_mgr', { orderId: 'p1', lines: [{ itemId: 'i2', unitPrice: 40 }], recalcShipping: false })))).reason, 'payment-in-progress');
    assert.equal((await settle(OF.markItem(rq('u_emp', { orderId: 'p1', itemId: 'i1', mark: 'remove' })))).reason, 'payment-in-progress');
    assert.equal(await snapshot(env, 'p1'), before);
    // ואם בכל זאת הסכום השתנה במסד – תשלום בסכום הישן נדחה (משווים ליתרה העדכנית), ונרשם
    await db().doc('orders/p1/order_pricing/main').update({ total: 240, 'items': (await docOf(env, 'orders/p1/order_pricing/main')).items.map((x) => (x.itemId === 'i2' ? Object.assign({}, x, { unitPrice: 40, lineTotal: 40 }) : x)) });
    const h = await OM.handleRetryPayment(linkMsg('p1', token, 15000, 'mockl_stale_p1'));
    assert.deepEqual([h.code, h.error], [409, 'amount-mismatch']);
    assert.equal((await paysOf(env, 'p1')).find((x) => x.kind === 'charge').parts.length, 1);
    // באמצע חיוב (נעילה טרייה)
    await mkOrders(env, [{ id: 'p2', status: 'stock_check', lineStatus: { i1: 'missing' } }]);
    await db().doc('payments/p2_charge_x').set({ orderId: 'p2', kind: 'charge', status: 'processing', parts: [], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    assert.equal((await settle(SO.setOrderPricing(rq('u_mgr', { orderId: 'p2', lines: [{ itemId: 'i2', unitPrice: 40 }], recalcShipping: false })))).reason, 'payment-in-progress');
    assert.equal((await settle(OF.markItem(rq('u_emp', { orderId: 'p2', itemId: 'i1', mark: 'remove' })))).reason, 'payment-in-progress');
    // תנאי קיום: אחרי שהנעילה הסתיימה – שני השינויים עוברים
    await db().doc('payments/p2_charge_x').update({ status: 'failed' });
    assert.equal((await SO.setOrderPricing(rq('u_mgr', { orderId: 'p2', lines: [{ itemId: 'i2', unitPrice: 40 }], recalcShipping: false }))).result, 'allowed');
    assert.equal((await OF.markItem(rq('u_emp', { orderId: 'p2', itemId: 'i1', mark: 'remove' }))).stockStatus, 'removed');
    // ושורה שהורדה לא מקבלת מחיר (setOrderPricing ← line-removed)
    assert.equal((await settle(SO.setOrderPricing(rq('u_mgr', { orderId: 'p2', lines: [{ itemId: 'i1', unitPrice: 10 }], recalcShipping: false })))).reason, 'line-removed');
  });

  // ---------------- 7. שוטף: אין שום קריאה לספק ----------------
  it('שוטף: "אשר והמשך" בלי חיוב ובלי חשבונית – 0 קריאות לספק; גם ביטול בשוטף – 0 קריאות', async () => {
    const { OM, PM } = inProcess();
    await mkOrders(env, [{ id: 's1', status: 'stock_check', deferred: true }, { id: 's2', status: 'stock_check', deferred: true }]);
    const r = await OM.confirmStock(rq('u_emp', { orderId: 's1' }));
    assert.deepEqual([r.result, r.status], ['confirmed_deferred', 'awaiting_packing']);
    const c = await OM.cancelOrder(rq('u_mgr', { orderId: 's2', reason: 'customer_request' }));
    assert.equal(c.payment, 'none');
    assert.equal(PM._mock.calls().length, 0, 'אין שום קריאה לספק הסליקה');
    assert.equal(ISSUED.length, 0);
    assert.equal((await paysOf(env, 's1')).length, 0);
  });

  // ---------------- 8. ספק הדמה מסרב לרוץ ב-largpeami (הרחבה של הבדיקה ב-85) ----------------
  it('ספק הדמה: כל פעולת כסף מסרבת ב-largpeami, ב-SITE_ENV=prod ובלי PAYMENT_PROVIDER=mock – ולא נספרת; confirmStock נעצר לפני כל כתיבה', async () => {
    const { OM, PM } = inProcess();
    const ops = { capture: { amount: 100, authorizedAmount: 100 }, chargeToken: { amount: 100, cardToken: 'mocktok_abcdef' }, release: {}, refund: { amount: 100 } };
    const envs = [
      [{ GCLOUD_PROJECT: 'largpeami', PAYMENT_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true' }, /largpeami/],
      [{ GCLOUD_PROJECT: 'demo-largpeami', PAYMENT_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', SITE_ENV: 'prod' }, /SITE_ENV=prod/],
      [{ GCLOUD_PROJECT: 'demo-largpeami', FUNCTIONS_EMULATOR: 'true' }, /ספק לא מחובר/],
    ];
    for (const [op, extra] of Object.entries(ops)) {
      for (const [e, re] of envs) await assert.rejects(PM.provider[op](Object.assign({ idempotencyKey: 'k_' + op + '_12345678', providerTxId: 'x', env: e }, extra)), re, op);
      // תנאי קיום: בסביבת דמה מותרת – עובד
      const ok = await PM.provider[op](Object.assign({ idempotencyKey: 'ok_' + op + '_12345678', providerTxId: 'x', env: { GCLOUD_PROJECT: 'demo-largpeami', PAYMENT_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true' } }, extra));
      assert.ok(['charged', 'released', 'refunded'].includes(ok.result), op);
    }
    assert.equal(PM._mock.calls().length, 4, 'רק 4 הקריאות המותרות נספרו');
    // בלי idempotencyKey – נדחה
    await assert.rejects(PM.provider.capture({ amount: 1, authorizedAmount: 1 }), /idempotencyKey/);
    // confirmStock בתהליך שבו הפרויקט הוא largpeami: נעצר, בלי נעילה ובלי קריאה
    await mkOrders(env, [{ id: 'g1', status: 'stock_check' }]);
    const before = await snapshot(env, 'g1');
    const saved = process.env.GCLOUD_PROJECT;
    process.env.GCLOUD_PROJECT = 'largpeami';
    let res;
    try { res = await settle(OM.confirmStock(rq('u_emp', { orderId: 'g1' }))); } finally { process.env.GCLOUD_PROJECT = saved; }
    assert.equal(res.reason, 'mock-blocked');
    assert.equal(await snapshot(env, 'g1'), before);
    assert.equal(PM._mock.calls().length, 4);
  });

  // ---------------- 9. הערות הבודק של 2.1 ----------------
  it('הערה 1 (2.1): הזמנה "נמסרה" במצב המתנה חוסם לא עוצרת את המשימה המתוזמנת – מדלגים עליה, והאחרות מושלמות', async () => {
    const { OF, db } = inProcess();
    await mkOrders(env, [{ id: 'n0', status: 'delivered', extra: { hold: 'payment_retry' } }, { id: 'n1', status: 'delivered' }, { id: 'n2', status: 'delivered' }]);
    const r = await OF.runOrderFlowAlerts(db(), Date.now());
    assert.deepEqual([r.completed, r.skipped, r.errors], [2, 1, 0]);
    assert.equal((await docOf(env, 'orders/n0')).status, 'delivered');
    assert.equal((await docOf(env, 'orders/n1')).status, 'completed');
    assert.equal((await docOf(env, 'orders/n2')).status, 'completed');
  });

  it('הערה 3 (2.1): שדות האפיון נכתבים – claimedBy, estimatedDateHistory, pickupSlotConfirmedBy/At, checkedBy/At, packedBy, deliveredBy, uploadedBy, pickupOverdueAt', async () => {
    const { OF, OM, db } = inProcess();
    await mkOrders(env, [{ id: 'f1', status: 'received' }]);
    const IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
    const est = IL.format(new Date(Date.now() + 3 * 86400000));
    const step = async (fn, d) => { const r = await call(fn, 'u_emp', Object.assign({ orderId: 'f1' }, d)); assert.equal(r.status, 'OK', `${fn}: ${r.raw}`); };
    await step('claimOrder', { estimatedDate: est, pickupSlot: { date: est, start: '10:00' } });
    let o = await docOf(env, 'orders/f1');
    assert.equal(o.claimedBy, 'u_emp');
    assert.deepEqual(o.estimatedDateHistory.map((h) => [h.date, h.by]), [[est, 'u_emp']]);
    assert.equal(o.pickupSlotConfirmedBy, 'u_emp'); assert.ok(Date.parse(o.pickupSlotConfirmedAt) > 0);
    await step('markItem', { itemId: 'i1', mark: 'ok' });
    const i1 = await docOf(env, 'orders/f1/order_items/i1');
    assert.equal(i1.checkedBy, 'u_emp'); assert.ok(Date.parse(i1.checkedAt) > 0);
    await OM.confirmStock(rq('u_emp', { orderId: 'f1' }));
    await step('changeStatus', { action: 'start_packing' });
    await call('changeStatus', 'u_emp2', { orderId: 'f1', action: 'finish_packing' });
    o = await docOf(env, 'orders/f1');
    assert.equal(o.stockCheckedBy, 'u_emp'); assert.equal(o.packedBy, 'u_emp2');
    // pickupOverdueAt – אחרי holdUntil
    await OF.runOrderFlowAlerts(db(), Date.parse(o.holdUntil) + 60000);
    o = await docOf(env, 'orders/f1');
    assert.equal(o.hold, 'pickup_overdue'); assert.ok(Date.parse(o.pickupOverdueAt) > 0);
    await step('changeStatus', { action: 'picked_up' });
    assert.equal((await docOf(env, 'orders/f1')).deliveredBy, 'u_emp');
    // uploadedBy – בצילום המסירה
    await mkOrders(env, [{ id: 'f2', status: 'out_for_delivery', kind: 'delivery' }]);
    await env.withSecurityRulesDisabled((c) => new Promise((ok, no) => c.storage().ref('orders/f2/delivery/p.jpg').put(new Uint8Array([255, 216, 255]), { contentType: 'image/jpeg' }).then(ok, no)));
    const d = await call('changeStatus', 'u_emp', { orderId: 'f2', action: 'deliver', photoPath: 'orders/f2/delivery/p.jpg' });
    assert.equal(d.status, 'OK', d.raw);
    const atts = await adminDb(env, async (x) => (await x.collection('orders/f2/attachments').get()).docs.map((s) => s.data()));
    assert.equal(atts[0].uploadedBy, 'u_emp');
    assert.equal((await docOf(env, 'orders/f2')).deliveredBy, 'u_emp');
  });

  // ---------------- 10. מה הלקוח והעובד רואים ----------------
  it('הלקוח קורא את האישור ואת הסכום שלו ב-order_pricing; payments – רק מנהל; ב-orders וביומן אין סכומים', async () => {
    const { OM, OF } = inProcess();
    const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
    await mkOrders(env, [{ id: 'v1', status: 'stock_check', lineStatus: { i2: 'missing' } }]);
    await OF.markItem(rq('u_emp', { orderId: 'v1', itemId: 'i2', mark: 'remove' }));
    await OM.confirmStock(rq('u_emp', { orderId: 'v1' }));
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: 'v1', confirmed: true, amount: 200 }));
    await OM.confirmStock(rq('u_emp', { orderId: 'v1' }));
    const cust = env.authenticatedContext('c_priv', { email: 'c_priv@example.invalid' }).firestore();
    const p = await assertSucceeds(cust.doc('orders/v1/order_pricing/main').get());
    assert.deepEqual([p.get('customerApproval.method'), p.get('customerApproval.amount')], ['phone', 200]);
    await assertFails(cust.collection('payments').where('orderId', '==', 'v1').get());
    await assertFails(env.authenticatedContext('u_emp', { email: 'u_emp@example.invalid' }).firestore().collection('payments').where('orderId', '==', 'v1').get());
    await assertSucceeds(env.authenticatedContext('u_mgr', { email: 'u_mgr@example.invalid' }).firestore().collection('payments').where('orderId', '==', 'v1').get());
    const o = await docOf(env, 'orders/v1');
    const evs = await eventsOf(env, 'v1');
    const MONEY = /amount|total|price|charged|refund/i;
    const keysDeep = (x, out = []) => { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { out.push(k); keysDeep(v, out); } return out; };
    assert.deepEqual(keysDeep(o).filter((k) => MONEY.test(k)), [], 'אין סכומים ב-orders');
    assert.deepEqual(keysDeep(evs.map((e) => e.data)).filter((k) => MONEY.test(k)), [], 'אין סכומים ביומן');
  });

  // ---------------- 11. שלב 2.4: אינטגרציה של 2.2 מול מודול החשבוניות האמיתי (2.3) ----------------
  const pdfExists = async (p) => {
    const S = require(require.resolve('firebase-admin/storage', { paths: [path.join(H.ROOT, 'functions')] }));
    return (await S.getStorage().bucket(H.PROJECT_ID).file(p).exists())[0];
  };
  it('תרחיש מלא בכרטיס: חיוב ← חשבונית מס/קבלה (PDF) ← ביטול והחזר מלא ← חשבונית זיכוי מלאה שמפנה למקורית; חשבון באגורות מחושב כאן', async () => {
    const { OM, OF, PM, INV } = inProcess();
    const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
    const T0 = Date.parse('2026-11-03T08:00:00.000Z');
    OF.clock._set(() => T0);
    await mkOrders(env, [{ id: 'x1', status: 'stock_check', kind: 'delivery', ship: 50, items: [{ itemId: 'i1', productId: 'pA', packs: 2 }, { itemId: 'i2', productId: 'pD', packs: 1 }] }]);
    // חיוב
    const c = await OM.confirmStock(rq('u_emp', { orderId: 'x1' }));
    assert.deepEqual([c.result, c.chargedAmount, c.invoiceId, c.invoiceError], ['charged', 340, 'tax_invoice_receipt_1', null]);
    assert.equal(PM._mock.calls('capture').length, 1); assert.equal(PM._mock.calls('capture')[0].amount, 34000);
    const inv = await docOf(env, 'invoices/tax_invoice_receipt_1');
    // חשבון בכלי (פרטי, כולל מע"מ 18%): 2×100 + 90 + משלוח 50 = 340 ₪ = 34000 אג'. לפני מע"מ = עיגול(34000 / 1.18) = 28814. מע"מ = 5186
    const totalAg = 2 * 10000 + 9000 + 5000;
    const netAg = Math.round(totalAg / 1.18);
    assert.deepEqual([totalAg, netAg, totalAg - netAg], [34000, 28814, 5186]);
    assert.deepEqual([inv.number, inv.orderId, inv.buyerUid, inv.total, inv.subtotalNet, inv.vat, inv.locked, inv.issuedAt], [1, 'x1', 'c_priv', 340, 288.14, 51.86, true, new Date(T0).toISOString()]);
    assert.deepEqual(inv.lines.map((l) => [l.quantity, l.unitPrice, l.lineTotal]), [[2, 100, 200], [1, 90, 90], [1, 50, 50]]);
    assert.equal(inv.lines.reduce((x, l) => x + Math.round(l.lineTotal * 100), 0), totalAg, 'סכום השורות = סה"כ');
    assert.equal((await docOf(env, 'orders/x1/order_pricing/main')).chargedAmount, inv.total, 'מה שחויב = סה"כ החשבונית');
    assert.ok(await pdfExists(inv.pdfPath), 'קובץ PDF נשמר: ' + inv.pdfPath);
    // ביטול והחזר מלא, שעה אחר כך
    const T1 = T0 + H_;
    OF.clock._set(() => T1);
    const x = await OM.cancelOrder(rq('u_mgr', { orderId: 'x1', reason: 'customer_request', note: 'הלקוחה ביטלה' }));
    assert.deepEqual([x.status, x.payment, x.refundedAmount, x.creditInvoiceId, x.invoiceError], ['cancelled', 'refunded', 340, 'credit_invoice_1', null]);
    assert.deepEqual(PM._mock.calls('refund').map((r) => r.amount), [34000]);
    assert.equal((await docOf(env, 'orders/x1/order_pricing/main')).refundedAmount, 340);
    const cr = await docOf(env, 'invoices/credit_invoice_1');
    assert.deepEqual([cr.number, cr.relatedInvoiceId, cr.total, cr.subtotalNet, cr.vat, cr.locked, cr.issuedAt], [1, 'tax_invoice_receipt_1', -340, -288.14, -51.86, true, new Date(T1).toISOString()]);
    assert.deepEqual(cr.lines.map((l) => l.lineTotal), [-200, -90, -50], 'מראה הפוכה של המקור (ה6)');
    assert.equal(Math.round(cr.total * 100) + Math.round(inv.total * 100), 0, 'זיכוי + מקור = 0');
    assert.ok(await pdfExists(cr.pdfPath));
    assert.deepEqual((await docOf(env, 'orders/x1')).invoiceIds, ['tax_invoice_receipt_1', 'credit_invoice_1']);
    assert.deepEqual(ISSUED.map((i) => [i.docType, i.id, i.opts.relatedInvoiceId || null, i.opts.at]), [['tax_invoice_receipt', 'tax_invoice_receipt_1', null, new Date(T0).toISOString()], ['credit_invoice', 'credit_invoice_1', 'tax_invoice_receipt_1', new Date(T1).toISOString()]]);
    // הלקוחה קוראת את שתי החשבוניות שלה; לקוחה אחרת – לא
    const me = env.authenticatedContext('c_priv', { email: 'c_priv@example.invalid' }).firestore();
    await assertSucceeds(me.doc('invoices/credit_invoice_1').get());
    await assertSucceeds(me.doc('invoices/tax_invoice_receipt_1').get());
    await assertFails(env.authenticatedContext('c_priv2', { email: 'c_priv2@example.invalid' }).firestore().doc('invoices/credit_invoice_1').get());
    // שוב – אין זיכוי נוסף ואין חשבונית נוספת; הפקה חוזרת מחזירה את הקיימת
    assert.equal((await settle(OM.refundOrder(rq('u_mgr', { orderId: 'x1', reason: 'customer_request' })))).reason, 'nothing-to-refund');
    const again = await INV.issueInvoice('x1', 'credit_invoice', {});
    assert.deepEqual([again.invoiceId, again.created], ['credit_invoice_1', false]);
    assert.equal(PM._mock.calls('refund').length, 1);
    assert.equal((await docOf(env, 'invoice_counters/credit_invoice')).next, 2);
  });

  it('תחליף שהלקוח אישר: השורה המקורית (removed) לא נכנסת לחשבונית האמיתית, והסכום = מה שחויב', async () => {
    const { OM, OF } = inProcess();
    await mkOrders(env, [{ id: 'x2', status: 'stock_check', lineStatus: { i2: 'missing' } }]);
    await OF.markItem(rq('u_emp', { orderId: 'x2', itemId: 'i2', mark: 'remove' }));
    const first = await OM.confirmStock(rq('u_emp', { orderId: 'x2' }));
    assert.equal(first.result, 'approval_requested');
    await OM.confirmPhoneApproval(rq('u_emp', { orderId: 'x2', confirmed: true, amount: 200 }));
    const c = await OM.confirmStock(rq('u_emp', { orderId: 'x2' }));
    assert.deepEqual([c.result, c.chargedAmount, c.invoiceId], ['charged', 200, 'tax_invoice_receipt_1']);
    const pricing = await docOf(env, 'orders/x2/order_pricing/main');
    assert.ok(pricing.items.some((l) => l.itemId === 'i2' && l.removed === true && l.packs > 0), 'תנאי קיום: השורה שהורדה עדיין ב-order_pricing');
    const inv = await docOf(env, 'invoices/tax_invoice_receipt_1');
    assert.deepEqual(inv.lines.map((l) => [l.quantity, l.lineTotal]), [[2, 200]], 'רק השורה שנשארה');
    assert.equal(inv.total, 200);
  });

  it('ביטול בשוטף: לפני המסירה – בלי ספק ובלי חשבונית; אחרי המסירה – חשבונית מס, ובביטול חשבונית זיכוי מלאה, החשבונית "זוכתה" והיתרה מתאפסת', async () => {
    const { OM, OF, PM } = inProcess();
    const T0 = Date.parse('2026-11-05T09:00:00.000Z'); // 11:00 בישראל
    OF.clock._set(() => T0);
    await mkOrders(env, [{ id: 'y1', status: 'stock_check', deferred: true }, { id: 'y2', status: 'ready', deferred: true }]);
    // לפני המסירה
    assert.equal((await OM.confirmStock(rq('u_emp', { orderId: 'y1' }))).result, 'confirmed_deferred');
    const c1 = await OM.cancelOrder(rq('u_mgr', { orderId: 'y1', reason: 'customer_request' }));
    assert.deepEqual([c1.status, c1.payment, c1.creditInvoiceId], ['cancelled', 'none', null]);
    assert.equal((await invoicesOf(env, 'y1')).length, 0);
    // אחרי המסירה ("נאסף"): חשבונית מס עם מועד תשלום = 5.11 + 30 ימים = 5.12.2026
    await OF.changeStatus(rq('u_emp', { orderId: 'y2', action: 'picked_up' }));
    const tax = await docOf(env, 'invoices/tax_invoice_1');
    assert.deepEqual([tax.orderId, tax.total, tax.dueDate, tax.paymentStatus, tax.buyerUid], ['y2', 250, '2026-12-05', 'open', 'c_whl']);
    assert.equal((await docOf(env, 'orders/y2')).paymentDueDate, '2026-12-05');
    assert.equal((await docOf(env, 'wholesale_terms/c_whl')).openBalance, 250, 'יתרה לתשלום לפני הביטול');
    const T1 = T0 + 2 * H_;
    OF.clock._set(() => T1);
    const c2 = await OM.cancelOrder(rq('u_mgr', { orderId: 'y2', reason: 'manager_decision', note: 'הלקוח החזיר את הסחורה' }));
    assert.deepEqual([c2.status, c2.payment, c2.creditInvoiceId, c2.invoiceError], ['cancelled', 'none', 'credit_invoice_1', null]);
    const cr = await docOf(env, 'invoices/credit_invoice_1');
    assert.deepEqual([cr.relatedInvoiceId, cr.total, cr.buyerUid, cr.issuedAt], ['tax_invoice_1', -250, 'c_whl', new Date(T1).toISOString()]);
    const tax2 = await docOf(env, 'invoices/tax_invoice_1');
    assert.deepEqual([tax2.paymentStatus, tax2.creditInvoiceId, tax2.total, tax2.dueDate], ['credited', 'credit_invoice_1', 250, '2026-12-05'], 'רק מצב התשלום השתנה, לא התוכן');
    assert.equal((await docOf(env, 'wholesale_terms/c_whl')).openBalance, 0);
    assert.equal(PM._mock.calls().length, 0, 'בשוטף – אף קריאה לספק הסליקה');
    assert.equal((await paysOf(env, 'y2')).filter((p) => p.kind === 'charge' || p.kind === 'refund').length, 0);
  });
});
