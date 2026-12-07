'use strict';
// שלב 2.4: שוטף מלא, הכנסות יומיות ודוחות (01-תוכנית-שלב-2.md, שלב 2.4). functions/lib/deferred.js, reports.js.
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים ושתפקיד מורשה כן מצליח (תנאי קיום).
// תאריכים וסכומים מחושבים כאן מחדש (חשבון בכלי), באגורות שלמות ובשעון ישראל, בלי להשתמש בקוד של השרת.

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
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

let INP = null;
function inProcess() {
  const A = () => require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!INP) {
    if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
    process.env.MAIL_PROVIDER = 'log';
    process.env.PAYMENT_PROVIDER = 'mock';
    if (!process.env.BACKUP_BUCKET) process.env.BACKUP_BUCKET = H.PROJECT_ID;
    require('../functions/index.js');
    INP = {
      OM: require('../functions/lib/orderMoney'), OF: require('../functions/lib/orderFlow'), CO: require('../functions/lib/checkout'),
      PM: require('../functions/lib/payMock'), SO: require('../functions/lib/staffOrders'), D: require('../functions/lib/deferred'),
      R: require('../functions/lib/reports'), INV: require('../functions/lib/invoices'),
      db: () => require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore(),
    };
  }
  if (!A().getApps().length) A().initializeApp();
  return INP;
}
const rq = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@example.invalid' } } : null, data });
const codeOf = (e) => (e && e.details && e.details.reason) || (e && e.code) || String(e);
async function settle(p) { try { return { ok: true, v: await p }; } catch (e) { return { ok: false, e, reason: codeOf(e), message: e && e.message }; } }
const MAIL_LOG = path.join(os.tmpdir(), 'large-pami-mail.log');
const mails = () => (fs.existsSync(MAIL_LOG) ? fs.readFileSync(MAIL_LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const H_ = 3600000;
const T = (s) => Date.parse(s);
// שעה בישראל ← UTC (חורף +2, קיץ +3) – לבדיקה בלבד, לפי טבלה קבועה של התאריכים שבשימוש כאן
const ilNoon = (date) => T(`${date}T08:00:00.000Z`); // 10:00 בחורף בישראל

const PRICES = { pA: 100, pB: 50, pC: 300, pD: 90 }; // פרטי, כולל מע"מ
const WPRICES = { pA: 80, pB: 40, pC: 150, pD: 70 }; // סיטונאי, בלי מע"מ
const CONTACT = { name: 'דמו לקוחה', phone: '050-7654321', email: 'c_priv@example.invalid' };
const BLOCK_MSG = 'יש תשלום פתוח בחשבון שלכם. נשמח לעזור – צרו קשר עם שירות הלקוחות';

async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, companyName: 'דמו – חברה ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true }, extra));
    cust('c_priv', 'customer_private', { createdVia: 'checkout' });
    cust('c_def', 'customer_wholesale');
    cust('c_def2', 'customer_wholesale');
    cust('c_def3', 'customer_wholesale');
    b.set(db.doc('wholesale_terms/c_def'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    b.set(db.doc('wholesale_terms/c_def2'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 45, active: true });
    b.set(db.doc('wholesale_terms/c_def3'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    for (const [id, price] of Object.entries(PRICES)) {
      b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, soldOutAll: false });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
      b.set(db.doc('wholesale_prices/' + id), { price: WPRICES[id] });
    }
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }] }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, customerSession: { loginLinkMinutes: 30, deviceRememberDays: 90 } });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50 } });
    await b.commit();
  });
}

// הזמנה מוכנה לבדיקה. o: { id, uid ('c_priv' = כרטיס; אחרת סיטונאי בשוטף), status, items: [[productId, packs]], ship, createdAt, orderDays (deferredDays בהזמנה; null = הזמנה ישנה) }
async function mkOrders(env, list) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    for (const o of list) {
      const uid = o.uid || 'c_priv';
      const deferred = uid !== 'c_priv';
      const lines = (o.items || [['pA', 2], ['pB', 1]]).map(([productId, packs], i) => ({ itemId: 'i' + (i + 1), productId, packs }));
      const unit = (p) => (deferred ? WPRICES[p] : PRICES[p]);
      const priced = lines.map((l) => ({ itemId: l.itemId, productId: l.productId, variantId: 'v1', packs: l.packs, unitPrice: unit(l.productId), lineTotal: unit(l.productId) * l.packs, priceSource: deferred ? 'wholesale' : 'private' }));
      const sumAg = priced.reduce((s, l) => s + Math.round(l.unitPrice * 100) * l.packs, 0);
      const subAg = deferred ? Math.round((sumAg * 118) / 100) : sumAg;
      const shipAg = Math.round((o.ship || 0) * 100);
      const total = (subAg + shipAg) / 100;
      b.set(db.doc('orders/' + o.id), Object.assign({
        orderNumber: 'T-' + o.id, customerUid: uid, customerType: deferred ? 'customer_wholesale' : 'customer_private', contact: CONTACT, status: o.status || 'stock_check', hold: null,
        fulfillment: 'pickup', address: null, zoneId: null, earliestDate: '2026-11-01', estimatedDate: null, paymentTerms: deferred ? 'deferred' : 'card', source: 'site',
        createdAt: o.createdAt || '2026-10-30T08:00:00.000Z', cancelReason: null, isDemo: true,
      }, deferred ? { paymentStatus: 'open', deferredDays: o.orderDays === undefined ? 30 : o.orderDays } : {}));
      for (const l of priced) b.set(db.doc(`orders/${o.id}/order_items/${l.itemId}`), { productId: l.productId, variantId: 'v1', nameSnapshot: 'דמו – ' + l.productId, colorSnapshot: 'זהב', packs: l.packs, designId: null, stockStatus: 'pending', isDemo: true });
      b.set(db.doc(`orders/${o.id}/order_pricing/main`), {
        vatPercent: 18, pricesIncludeVat: !deferred, subtotal: subAg / 100, shippingFee: o.ship || 0, shippingFeeSetBy: 'auto', total, installments: 1, maxInstallmentsAllowed: 1,
        authorizedAmount: deferred ? null : total, chargedAmount: null, isDemo: true, items: priced,
      });
      if (!deferred && o.status !== 'pending_payment') {
        b.set(db.doc(`payments/${o.id}_mocka_${o.id}`), { orderId: o.id, provider: 'mock', providerTxId: 'mocka_' + o.id, idempotencyKey: 'mocka_' + o.id, status: 'authorized', authorizedAmount: total, installments: 1, attempts: [], createdAt: new Date().toISOString(), isDemo: true });
      }
    }
    await b.commit();
  });
}
async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const setDoc = (env, p, data) => adminDb(env, (db) => db.doc(p).set(data, { merge: true }));
const eventsOf = (env, id) => adminDb(env, async (db) => (await db.collection(`orders/${id}/order_events`).get()).docs.map((d) => d.data()));
const notes = (env, kind) => adminDb(env, async (db) => (await db.collection('notifications').where('kind', '==', kind).get()).docs.map((d) => d.data()));
const audits = (env, action) => adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', action).get()).docs.map((d) => d.data()));
const invoicesOfBuyer = (env, uid) => adminDb(env, async (db) => (await db.collection('invoices').where('buyerUid', '==', uid).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));

describe('שלב 2.4 – שוטף מלא, הכנסות יומיות ודוחות (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => {
    await seed(env);
    const { OF, PM, OM } = inProcess();
    OF.clock._set(); PM._mock.reset(); OM._setInvoiceIssuer(null);
  });
  after(async () => {
    const { OF } = inProcess();
    OF.clock._set();
    delete process.env.MAIL_PROVIDER;
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // מסירה ("נאסף") בשעה מדומה
  async function deliverAt(id, ms, uid) {
    const { OF } = inProcess();
    OF.clock._set(() => ms);
    return OF.changeStatus(rq(uid || 'u_emp', { orderId: id, action: 'picked_up' }));
  }

  // ---------------- 1. מועד תשלום = תאריך החשבונית + ימי השוטף (ה10), ותזכורות −3, 0, +7 ----------------
  it('חשבון בכלי: dueDate = תאריך החשבונית (שעון ישראל) + deferredDays ב-4 מקרים: רגיל, סוף ינואר, חצות UTC מול ישראל, ומעבר לשעון קיץ', async () => {
    await mkOrders(env, [
      { id: 'q1', uid: 'c_def', status: 'ready' },
      { id: 'q2', uid: 'c_def', status: 'ready', orderDays: null }, // הזמנה משלב 1 בלי deferredDays – מהתנאים (30)
      { id: 'q3', uid: 'c_def2', status: 'ready', orderDays: 45 },
      { id: 'q4', uid: 'c_def3', status: 'ready' },
    ]);
    // [הזמנה, זמן המסירה UTC, ימי שוטף, תאריך בישראל, מועד צפוי] – חושב בנפרד (python zoneinfo), ומאומת כאן שוב בהפרש ימים
    const CASES = [
      ['q1', '2026-11-10T08:00:00.000Z', 30, '2026-11-10', '2026-12-10'],
      ['q2', '2027-01-31T10:00:00.000Z', 30, '2027-01-31', '2027-03-02'],
      ['q3', '2026-11-30T22:30:00.000Z', 45, '2026-12-01', '2027-01-15'], // 00:30 בישראל – כבר 1.12
      ['q4', '2027-03-26T21:30:00.000Z', 30, '2027-03-27', '2027-04-26'], // אחרי מעבר לשעון קיץ (UTC+3)
    ];
    for (const [id, at, days, ilDay, due] of CASES) {
      const r = await deliverAt(id, T(at));
      assert.equal(r.to, 'delivered');
      const o = await docOf(env, 'orders/' + id);
      const inv = await docOf(env, 'invoices/' + o.invoiceIds.find((x) => x.startsWith('tax_invoice_')));
      assert.equal(inv.issuedAt, at, 'תאריך החשבונית = רגע המסירה');
      assert.equal(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date(at)), ilDay);
      assert.equal((Date.parse(due) - Date.parse(ilDay)) / 86400000, days, `${id}: ${ilDay} + ${days} = ${due}`);
      assert.deepEqual([inv.docType, inv.dueDate, inv.paymentStatus, o.paymentDueDate, o.deferredDays], ['tax_invoice', due, 'open', due, days]);
      console.log(`# שלב 2.4: ${id} – חשבונית ${inv.number} מ-${ilDay} + ${days} ימים = ${inv.dueDate}`);
    }
  });

  it('תזכורות התשלום עוברות לתאריך החשבונית: הזמנה ישנה (מועד לפי תאריך ההזמנה) מחושבת מחדש במסירה; אחר כך −3, 0, +7 ימים מה-dueDate, כל אחת פעם אחת', async () => {
    const { CO } = inProcess();
    // הזמנה "ישנה": נוצרה 1.9, ולפי שלב 1 המועד היה 1.10 (תאריך ההזמנה + 30)
    await mkOrders(env, [{ id: 'r1', uid: 'c_def', status: 'ready', createdAt: '2026-09-01T08:00:00.000Z' }]);
    const sentFor = () => mails().filter((m) => m.kind === 'payment_reminder' && m.text.includes('T-r1'));
    const run = async (ms) => { const b = sentFor().length; await CO.runScheduledAlerts(ms); return sentFor().slice(b); };
    // לפני המסירה – התנהגות שלב 1 (לפי תאריך ההזמנה): התזכורת של "שבוע אחרי" (8.10) כבר נשלחת
    const old = await run(ilNoon('2026-11-09'));
    assert.equal(old.length, 1); assert.match(old[0].text, /01\.10\.2026/);
    // המסירה ב-10.11 ← חשבונית, מועד 10.12, והתזכורות מתחילות מחדש
    await deliverAt('r1', ilNoon('2026-11-10'));
    const o = await docOf(env, 'orders/r1');
    assert.deepEqual([o.paymentDueDate, o.paymentRemindersSent], ['2026-12-10', []]);
    const due = '2026-12-10';
    const day = (n) => { const d = new Date(due + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    assert.deepEqual([day(-3), day(0), day(7)], ['2026-12-07', '2026-12-10', '2026-12-17']);
    assert.equal((await run(ilNoon(day(-4)))).length, 0, '4 ימים לפני – עוד לא');
    let x = await run(ilNoon(day(-3)));
    assert.equal(x.length, 1); assert.match(x[0].text, /10\.12\.2026 \(בעוד 3 ימים\)/);
    assert.equal((await run(ilNoon(day(-3)) + 2 * H_)).length, 0, 'לא פעמיים');
    x = await run(ilNoon(day(0)));
    assert.equal(x.length, 1); assert.match(x[0].text, /היום \(10\.12\.2026\) מועד התשלום/);
    assert.equal((await run(ilNoon(day(6)))).length, 0);
    x = await run(ilNoon(day(7)));
    assert.equal(x.length, 1); assert.match(x[0].text, /עברו 7 ימים ממועד התשלום \(10\.12\.2026\)/);
    assert.equal((await run(ilNoon(day(20)))).length, 0);
    assert.deepEqual((await docOf(env, 'orders/r1')).paymentRemindersSent, [-3, 0, 7]);
  });

  // ---------------- 2. "לגבות", חסימה, תשלום חלקי ושחרור ----------------
  it('חשבונית שעבר מועדה: "לגבות" וחסימה; תשלום על חלק בלבד (חשבונית אחת מתוך שתיים, או סכום חלקי) – נשאר חסום; "התקבל" על כולן – שחרור, וקבלה לכל אחת', async () => {
    const { D, OF } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'b1', uid: 'c_def', status: 'ready' }, { id: 'b2', uid: 'c_def', status: 'ready', items: [['pC', 1]] }]);
    await deliverAt('b1', ilNoon('2026-11-01')); // מועד 1.12
    await deliverAt('b2', ilNoon('2026-11-03')); // מועד 3.12
    const inv1 = 'tax_invoice_1'; const inv2 = 'tax_invoice_2';
    assert.deepEqual([(await docOf(env, 'invoices/' + inv1)).dueDate, (await docOf(env, 'invoices/' + inv2)).dueDate], ['2026-12-01', '2026-12-03']);
    // ביום המועד עצמו – עוד לא "לגבות"
    let r = await D.runOverdueCheck(db, ilNoon('2026-12-01'));
    assert.deepEqual([r.toCollect, r.blocked], [0, 0]);
    assert.equal((await docOf(env, 'customers/c_def')).orderBlock, undefined);
    // יום אחרי – הראשונה "לגבות", והלקוח חסום
    r = await D.runOverdueCheck(db, ilNoon('2026-12-02'));
    assert.deepEqual([r.toCollect, r.blocked, r.errors], [1, 1, 0]);
    assert.equal((await docOf(env, 'invoices/' + inv1)).paymentStatus, 'to_collect');
    assert.equal((await docOf(env, 'invoices/' + inv2)).paymentStatus, 'open');
    let blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.reason, blk.invoiceIds, blk.since], [true, 'overdue_payment', [inv1], new Date(ilNoon('2026-12-02')).toISOString()]);
    assert.equal((await notes(env, 'payment_overdue')).filter((n) => n.orderId === 'b1' && n.to === 'manager').length, 1);
    assert.equal((await notes(env, 'order_blocked')).filter((n) => n.to === 'manager' && !n.customerUid).length, 1);
    assert.equal((await eventsOf(env, 'b1')).filter((e) => e.action === 'to_collect' && e.visibility === 'manager').length, 1);
    // גם השנייה עוברת מועד
    r = await D.runOverdueCheck(db, ilNoon('2026-12-04'));
    assert.deepEqual([r.toCollect, r.blocked], [1, 0], 'כבר חסום – לא "נחסם" שוב');
    blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.invoiceIds, blk.since], [true, [inv1, inv2], new Date(ilNoon('2026-12-02')).toISOString()]);
    // תשלום על אחת בלבד – נשאר חסום
    OF.clock._set(() => ilNoon('2026-12-05'));
    const p1 = await D.markDeferredPaid(rq('u_mgr', { orderId: 'b1', paidMethod: 'transfer', paidAt: '2026-12-05' }));
    assert.deepEqual([p1.paymentStatus, p1.invoiceId, p1.receiptId, p1.orderBlock], ['paid', inv1, 'receipt_1', { active: true, reason: 'overdue_payment' }]);
    blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.invoiceIds], [true, [inv2]]);
    // סכום חלקי על השנייה – נדחה, ושום דבר לא משתנה
    const t2 = (await docOf(env, 'invoices/' + inv2)).total;
    const partial = await settle(D.markDeferredPaid(rq('u_mgr', { orderId: 'b2', paidAmount: t2 - 1 })));
    assert.equal(partial.reason, 'partial-amount');
    assert.equal((await docOf(env, 'invoices/' + inv2)).paymentStatus, 'to_collect');
    assert.equal((await docOf(env, 'orders/b2')).paymentStatus, 'open');
    assert.equal((await docOf(env, 'customers/c_def')).orderBlock.active, true, 'תשלום חלקי – נשאר חסום');
    // "התקבל" על הסכום המלא – שחרור
    const p2 = await D.markDeferredPaid(rq('u_mgr', { orderId: 'b2', paidAmount: t2, paidMethod: 'check' }));
    assert.deepEqual([p2.receiptId, p2.orderBlock], ['receipt_2', { active: false, reason: 'overdue_payment' }]);
    blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.invoiceIds, blk.releasedAt], [false, [], new Date(ilNoon('2026-12-05')).toISOString()]);
    assert.equal((await audits(env, 'order_block')).length, 1); assert.equal((await audits(env, 'order_unblock')).length, 1);
    assert.equal((await notes(env, 'order_unblocked')).length, 1);
    // הקבלות: מפנות לחשבונית, באותו סכום, בלי מע"מ נוסף; הלקוח מקבל הודעה
    const rc2 = await docOf(env, 'invoices/receipt_2');
    assert.deepEqual([rc2.docType, rc2.relatedInvoiceId, rc2.total, rc2.vat, rc2.buyerUid], ['receipt', inv2, t2, 0, 'c_def']);
    const i2 = await docOf(env, 'invoices/' + inv2);
    assert.deepEqual([i2.paymentStatus, i2.paidAmount, i2.paidMethod, i2.paidMarkedBy, i2.total, i2.locked], ['paid', t2, 'check', 'u_mgr', t2, true]);
    assert.equal((await notes(env, 'payment_received')).filter((n) => n.customerUid === 'c_def').length, 2);
    assert.deepEqual((await docOf(env, 'orders/b2')).invoiceIds, [inv2, 'receipt_2']);
    // פעם שנייה "התקבל" – כבר שולם, בלי קבלה נוספת
    const again = await D.markDeferredPaid(rq('u_mgr', { orderId: 'b2' }));
    assert.deepEqual([again.alreadyPaid, again.receiptId], [true, 'receipt_2']);
    assert.equal((await docOf(env, 'invoice_counters/receipt')).next, 3);
    // ובמשימה הבאה – לא נחסם שוב
    r = await D.runOverdueCheck(db, ilNoon('2026-12-06'));
    assert.deepEqual([r.toCollect, r.blocked, r.released], [0, 0, 0]);
  });

  it('ימי חסד (wholesale.overdueGraceDays = 2): "לגבות" רק אחרי המועד + 2 ימים', async () => {
    const { D } = inProcess();
    const db = inProcess().db();
    await setDoc(env, 'settings/manager', { wholesale: { overdueGraceDays: 2 } });
    await mkOrders(env, [{ id: 'g1', uid: 'c_def', status: 'ready' }]);
    await deliverAt('g1', ilNoon('2026-11-01')); // מועד 1.12
    assert.equal((await D.runOverdueCheck(db, ilNoon('2026-12-03'))).toCollect, 0, 'מועד + 2 = 3.12 – עוד לא');
    assert.equal((await D.runOverdueCheck(db, ilNoon('2026-12-04'))).toCollect, 1);
  });

  it('overdueCheck פעמיים ברצף (וגם פעם שלישית ביום אחר) לא יוצר כפילויות: התראה, רשומת יומן, רשומת audit וחסימה', async () => {
    const { D } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'k1', uid: 'c_def', status: 'ready' }]);
    await deliverAt('k1', ilNoon('2026-11-01'));
    const counts = async () => [
      (await notes(env, 'payment_overdue')).length, (await notes(env, 'order_blocked')).length,
      (await eventsOf(env, 'k1')).filter((e) => e.action === 'to_collect').length, (await audits(env, 'order_block')).length,
      JSON.stringify((await docOf(env, 'customers/c_def')).orderBlock),
    ];
    const r1 = await D.runOverdueCheck(db, ilNoon('2026-12-02'));
    const c1 = await counts();
    assert.deepEqual(c1.slice(0, 4), [1, 1, 1, 1]);
    const [r2, r3] = [await D.runOverdueCheck(db, ilNoon('2026-12-02') + 60000), await D.runOverdueCheck(db, ilNoon('2026-12-03'))];
    assert.deepEqual([r1.toCollect, r1.blocked, r2.toCollect, r2.blocked, r3.toCollect, r3.blocked], [1, 1, 0, 0, 0, 0]);
    assert.deepEqual(await counts(), c1);
    // גם שתי ריצות במקביל (Promise.all) – אותה תוצאה
    await mkOrders(env, [{ id: 'k2', uid: 'c_def2', status: 'ready' }]);
    await deliverAt('k2', ilNoon('2026-11-01'), 'u_emp'); // 45 ימים ← 16.12
    const par = await Promise.all([D.runOverdueCheck(db, ilNoon('2026-12-17')), D.runOverdueCheck(db, ilNoon('2026-12-17'))]);
    assert.equal(par[0].toCollect + par[1].toCollect, 1);
    assert.equal((await notes(env, 'payment_overdue')).filter((n) => n.orderId === 'k2').length, 1);
    assert.equal((await audits(env, 'order_block')).filter((a) => a.target === 'customers/c_def2').length, 1);
  });

  // ---------------- 3. createOrder חוסם לקוח חסום (תנאי קיום) ----------------
  it('createOrder: לקוח שבאמת חסום (נבדק במסד) נדחה עם ההודעה של פרק 6.5 סעיף 4; לקוח שוטף לא חסום – ההזמנה עוברת; אחרי התשלום – גם החסום עובר', async () => {
    const { D } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'z1', uid: 'c_def', status: 'ready' }]);
    await deliverAt('z1', ilNoon('2026-09-01')); // מועד 1.10 – עבר
    await D.runOverdueCheck(db, Date.now());
    const blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.reason], [true, 'overdue_payment'], 'תנאי קיום: הלקוח חסום במסד');
    const ORDER = { items: [{ productId: 'pA', variantId: 'v1', packs: 1 }], fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: 'c_def@example.invalid' }, installments: 1, termsAccepted: true };
    const no = await call('createOrder', 'c_def', ORDER);
    assert.deepEqual([no.status, no.reason, no.message], ['FAILED_PRECONDITION', 'order-blocked', BLOCK_MSG]);
    const ordersOf = async (uid) => adminDb(env, async (x) => (await x.collection('orders').where('customerUid', '==', uid).get()).size);
    assert.equal(await ordersOf('c_def'), 1, 'לא נוצרה הזמנה');
    // ביקורת: לקוח בשוטף שלא חסום – עובר, ישר ל"התקבלה"
    assert.equal((await docOf(env, 'customers/c_def2')).orderBlock, undefined);
    const ok = await call('createOrder', 'c_def2', ORDER);
    assert.deepEqual([ok.status, ok.result && ok.result.status], ['OK', 'received'], ok.message);
    // הצעת מחיר עובדת גם לחסום (כמו בשלב 1)
    assert.equal((await call('getCheckoutQuote', 'c_def', { items: ORDER.items, fulfillment: 'pickup' })).status, 'OK');
    // התשלום מתקבל ← שחרור ← ההזמנה עוברת
    assert.equal((await call('markDeferredPaid', 'u_mgr', { orderId: 'z1', paidMethod: 'transfer' })).status, 'OK');
    assert.equal((await docOf(env, 'customers/c_def')).orderBlock.active, false);
    const ok2 = await call('createOrder', 'c_def', ORDER);
    assert.equal(ok2.status, 'OK', ok2.message);
  });

  it('creditLimit: יתרה פתוחה מעל התקרה ← חסימה (credit_limit) כבר במסירה; העלאת התקרה ב-setPaymentTerms ← שחרור מיד. עובד לא משנה תקרה', async () => {
    const { D, SO } = inProcess();
    // תקרה 300 ₪. הזמנה של 2×150 בלי מע"מ = 300 + 18% = 354 ₪
    assert.equal((await settle(SO.setPaymentTerms(rq('u_emp', { customerUid: 'c_def', creditLimit: 300 })))).reason, 'not-manager');
    const t = await SO.setPaymentTerms(rq('u_mgr', { customerUid: 'c_def', creditLimit: 300 }));
    assert.deepEqual([t.changed, t.terms.creditLimit], [true, 300]);
    assert.equal((await docOf(env, 'customers/c_def')).orderBlock, undefined, 'בלי חוב – לא חסום');
    await mkOrders(env, [{ id: 'l1', uid: 'c_def', status: 'ready', items: [['pC', 2]] }]);
    assert.equal(Math.round((2 * 15000 * 118) / 100), 35400);
    await deliverAt('l1', Date.now());
    const inv = await docOf(env, 'invoices/tax_invoice_1');
    assert.equal(inv.total, 354);
    let blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.reason, blk.invoiceIds], [true, 'credit_limit', ['tax_invoice_1']]);
    const ORDER = { items: [{ productId: 'pA', variantId: 'v1', packs: 1 }], fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: 'c_def@example.invalid' }, installments: 1, termsAccepted: true };
    const no = await call('createOrder', 'c_def', ORDER);
    assert.deepEqual([no.status, no.reason, no.message], ['FAILED_PRECONDITION', 'order-blocked', BLOCK_MSG]);
    await SO.setPaymentTerms(rq('u_mgr', { customerUid: 'c_def', creditLimit: 400 }));
    blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.equal(blk.active, false);
    // תקרה לא חוקית – נדחית
    assert.equal((await settle(SO.setPaymentTerms(rq('u_mgr', { customerUid: 'c_def', creditLimit: -5 })))).reason, 'invalid-fields');
    void D;
  });

  // ---------------- 4. הכנסות יומיות (site_income_daily) ----------------
  it('חשבון בכלי: 3 ימים – site_income_daily = חיובים + תשלומי שוטף − זיכויים לכל יום (גם יום שלילי); "ממתינה לתשלום" ושנזנחה לא נספרות; הרצה חוזרת – בלי כפילות', async () => {
    const { OM, OF, D, R } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [
      { id: 'm1', status: 'stock_check' },                                // 250 ₪
      { id: 'm2', status: 'stock_check', items: [['pC', 1], ['pD', 1]] }, // 390 ₪
      { id: 'm3', status: 'stock_check', items: [['pB', 2]] },            // 100 ₪
      { id: 'm4', status: 'stock_check', items: [['pD', 1]] },            // 90 ₪
      { id: 'm5', uid: 'c_def', status: 'ready', items: [['pA', 1]] },     // שוטף: 80 + 18% = 94.40 ₪
      { id: 'm6', status: 'pending_payment', createdAt: '2026-11-10T11:30:00.000Z' }, // ממתינה לתשלום (עוד לא נזנחה) – לא נספרת
      { id: 'm7', status: 'pending_payment', createdAt: '2026-11-10T06:00:00.000Z' }, // תיזנח
    ]);
    const at = (s, fn) => { OF.clock._set(() => T(s)); return fn(); };
    // יום 1 (10.11): m1, m2 בכרטיס; m5 נמסרה ושולמה; m7 נזנחה. חיוב ב-23:30 בישראל = עדיין 10.11
    await at('2026-11-10T08:00:00.000Z', () => OM.confirmStock(rq('u_emp', { orderId: 'm1' })));
    await at('2026-11-10T21:30:00.000Z', () => OM.confirmStock(rq('u_emp', { orderId: 'm2' })));
    await deliverAt('m5', T('2026-11-10T09:00:00.000Z'));
    await at('2026-11-10T10:00:00.000Z', () => D.markDeferredPaid(rq('u_mgr', { orderId: 'm5', paidMethod: 'transfer' })));
    const { CO } = inProcess();
    await CO.runScheduledAlerts(T('2026-11-10T12:00:00.000Z')); // m7 נזנחת (60 דקות)
    assert.deepEqual([(await docOf(env, 'orders/m7')).status, (await docOf(env, 'orders/m7')).cancelReason], ['cancelled', 'payment_abandoned']);
    assert.equal((await docOf(env, 'orders/m6')).status, 'pending_payment', 'תנאי קיום: m6 עדיין ממתינה לתשלום');
    // יום 2 (11.11): חיוב ב-00:30 בישראל (22:30 UTC של 10.11) נספר ל-11.11; ביטול m1 (זיכוי 250)
    await at('2026-11-10T22:30:00.000Z', () => OM.confirmStock(rq('u_emp', { orderId: 'm3' })));
    await at('2026-11-11T09:00:00.000Z', () => OM.cancelOrder(rq('u_mgr', { orderId: 'm1', reason: 'customer_request' })));
    // יום 3 (12.11): חיוב m4 (90), וזיכוי של m2 שהושלמה (390) – יום שלילי
    await at('2026-11-12T08:00:00.000Z', () => OM.confirmStock(rq('u_emp', { orderId: 'm4' })));
    await db.doc('orders/m2').update({ status: 'completed' });
    await at('2026-11-12T10:00:00.000Z', () => OM.refundOrder(rq('u_mgr', { orderId: 'm2', reason: 'customer_request' })));
    // הציפייה – באגורות, מרשימת האירועים (בלי קוד השרת)
    const EVENTS = { '2026-11-10': { charges: [25000, 39000, 9440], refunds: [] }, '2026-11-11': { charges: [10000], refunds: [25000] }, '2026-11-12': { charges: [9000], refunds: [39000] } };
    const sum = (l) => l.reduce((x, y) => x + y, 0);
    const out = await R.runDailyIncome(db, T('2026-11-13T00:00:00.000Z'), 3); // 02:00 בישראל, 13.11 – אתמול ועוד יומיים
    assert.deepEqual(out.days.map((d) => [d.date, d.written]), [['2026-11-12', true], ['2026-11-11', true], ['2026-11-10', true]]);
    for (const [date, e] of Object.entries(EVENTS)) {
      const doc = await docOf(env, 'site_income_daily/' + date);
      const exp = { total: (sum(e.charges) - sum(e.refunds)) / 100, charges: sum(e.charges) / 100, refunds: sum(e.refunds) / 100, ordersCount: e.charges.length, refundsCount: e.refunds.length };
      assert.deepEqual({ total: doc.total, charges: doc.charges, refunds: doc.refunds, ordersCount: doc.ordersCount, refundsCount: doc.refundsCount }, exp, date);
      assert.deepEqual([doc.date, doc.importedToApp, doc.importedAt, doc.isDemo], [date, false, null, true]);
      console.log(`# שלב 2.4: ${date} – חיובים ${exp.charges} פחות זיכויים ${exp.refunds} = ${exp.total} (${exp.ordersCount} הזמנות)`);
    }
    assert.equal((await docOf(env, 'site_income_daily/2026-11-12')).total, -300, 'יום שלילי: 90 − 390');
    assert.deepEqual((await docOf(env, 'site_income_daily/2026-11-10')).byTerms, { card: 640, deferred: 94.4 });
    // הרצה חוזרת – אותם מסמכים, בלי כתיבה; האפליקציה כבר רשמה יום – הסימון נשמר
    await setDoc(env, 'site_income_daily/2026-11-10', { importedToApp: true, importedAt: '2026-11-13T05:00:00.000Z' });
    const again = await R.runDailyIncome(db, T('2026-11-13T00:00:00.000Z'), 3);
    assert.ok(again.days.every((d) => d.written === false));
    const d10 = await docOf(env, 'site_income_daily/2026-11-10');
    assert.deepEqual([d10.importedToApp, d10.total, d10.changedAfterImport], [true, 734.4, undefined]);
    assert.equal(await adminDb(env, async (x) => (await x.collection('site_income_daily').get()).size), 3, 'מפתח לפי תאריך – אין מסמך כפול');
    // אף שורה לא נספרת להזמנות m6/m7
    assert.equal((await docOf(env, 'orders/m6/order_pricing/main')).chargedAt, undefined);
  });

  it('עובד לא קורא site_income_daily ולא מקבל דוחות (וגם עובד מושבת, לקוח וגולש). תנאי קיום: המסמך קיים והמנהל קורא אותו ומקבל דוח', async () => {
    const { OM, OF, R } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'w1', status: 'stock_check' }]);
    OF.clock._set(() => T('2026-11-10T08:00:00.000Z'));
    await OM.confirmStock(rq('u_emp', { orderId: 'w1' }));
    await R.runDailyIncome(db, T('2026-11-11T00:00:00.000Z'), 1);
    const ctx = (uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext()).firestore();
    const m = await assertSucceeds(ctx('u_mgr').doc('site_income_daily/2026-11-10').get());
    assert.equal(m.get('total'), 250);
    await assertSucceeds(ctx('u_mgr').collection('site_income_daily').get());
    for (const uid of ['u_emp', 'u_emp2', 'u_off', 'c_priv', 'c_def', null]) {
      await assertFails(ctx(uid).doc('site_income_daily/2026-11-10').get());
      await assertFails(ctx(uid).collection('site_income_daily').get());
      await assertFails(ctx(uid).doc('site_income_daily/2026-11-10').set({ total: 1 }));
    }
    await assertFails(ctx('u_mgr').doc('site_income_daily/2026-11-10').set({ total: 1 }), 'גם מנהל לא כותב – רק השרת');
    const ok = await call('getReports', 'u_mgr', { report: 'sales', from: '2026-11-01', to: '2026-11-30' });
    assert.equal(ok.status, 'OK', ok.raw);
    assert.equal(ok.result.totals.total, 250);
    for (const report of ['sales', 'top_products', 'staff_times', 'deferred']) {
      for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['c_def', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
        const r = await call('getReports', uid, { report, from: '2026-11-01', to: '2026-11-30' });
        assert.equal(r.status, st, `${report}/${uid}: ${r.raw}`);
        assert.ok(!/250/.test(r.raw), 'אין סכומים בתשובה שנדחתה');
      }
    }
  });

  // ---------------- 5. דוחות (ה14) ו"יתרה לתשלום" ----------------
  it('"יתרה לתשלום" של סיטונאי זהה: באזור האישי (מה שהלקוח קורא), בחישוב מהחשבוניות שהוא קורא, ובדוח של המנהל – לאורך מסירה, "לגבות" ותשלום', async () => {
    const { D, OF } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'y1', uid: 'c_def', status: 'ready' }, { id: 'y2', uid: 'c_def', status: 'ready', items: [['pD', 3]] }]);
    const me = env.authenticatedContext('c_def', { email: 'c_def@example.invalid' }).firestore();
    const check = async (expectedAg, label) => {
      const area = (await assertSucceeds(me.doc('wholesale_terms/c_def').get())).data();
      const mine = (await assertSucceeds(me.collection('invoices').where('buyerUid', '==', 'c_def').get())).docs.map((d) => d.data());
      const fromInvoices = mine.filter((i) => i.docType === 'tax_invoice' && ['open', 'to_collect'].includes(i.paymentStatus)).reduce((s, i) => s + Math.round(i.total * 100), 0);
      const rep = await call('getReports', 'u_mgr', { report: 'deferred' });
      assert.equal(rep.status, 'OK', rep.raw);
      const row = rep.result.rows.find((x) => x.customerUid === 'c_def');
      assert.deepEqual([Math.round(area.openBalance * 100), fromInvoices, Math.round(row.openBalance * 100)], [expectedAg, expectedAg, expectedAg], label);
      assert.equal(area.nextDueDate, row.nextDueDate, label);
      assert.equal(area.overdueBalance, row.overdueBalance, label);
      return row;
    };
    await deliverAt('y1', ilNoon('2026-11-01'));
    // 2×80 + 40 = 200 בלי מע"מ = 236 ₪; 3×70 = 210 בלי מע"מ = 247.80 ₪
    assert.deepEqual([Math.round((20000 * 118) / 100), Math.round((21000 * 118) / 100)], [23600, 24780]);
    let row = await check(23600, 'אחרי מסירה אחת');
    assert.deepEqual([row.state, row.nextDueDate, row.openInvoices], ['ok', '2026-12-01', 1]);
    await deliverAt('y2', ilNoon('2026-11-05'));
    await check(23600 + 24780, 'אחרי שתי מסירות');
    await D.runOverdueCheck(db, ilNoon('2026-12-02'));
    row = await check(48380, 'אחרי "לגבות"');
    assert.deepEqual([row.state, row.overdueBalance, row.blockReason], ['blocked', 236, 'overdue_payment']);
    OF.clock._set(() => ilNoon('2026-12-03'));
    await D.markDeferredPaid(rq('u_mgr', { orderId: 'y1' }));
    row = await check(24780, 'אחרי תשלום של הראשונה');
    assert.deepEqual([row.state, row.nextDueDate], ['ok', '2026-12-05']);
    // עובד לא קורא את היתרה (wholesale_terms) – וגם לקוח אחר לא
    await assertFails(env.authenticatedContext('u_emp', { email: 'u_emp@example.invalid' }).firestore().doc('wholesale_terms/c_def').get());
    await assertFails(env.authenticatedContext('c_def2', { email: 'c_def2@example.invalid' }).firestore().doc('wholesale_terms/c_def').get());
  });

  it('getReports: מכירות לפי יום וחודש, מוצרים מובילים, זמני טיפול לכל עובד; CSV ב-UTF-8 עם BOM, כותרות בעברית, ונוסחה מנוטרלת', async () => {
    const { OM, OF, R } = inProcess();
    const db = inProcess().db();
    await setDoc(env, 'products/pC', { name: '=HYPERLINK("x")' });
    await mkOrders(env, [{ id: 'g1', status: 'stock_check', items: [['pC', 1]] }, { id: 'g2', status: 'stock_check', items: [['pA', 3]] }, { id: 'g3', status: 'received' }]);
    OF.clock._set(() => T('2026-11-10T08:00:00.000Z'));
    await OM.confirmStock(rq('u_emp', { orderId: 'g1' }));
    OF.clock._set(() => T('2026-12-01T08:00:00.000Z'));
    await OM.confirmStock(rq('u_mgr', { orderId: 'g2' }));
    // זמני טיפול: g3 – "קלטתי" 08:00, "יש הכול" 08:30 (30 דקות), אריזה 09:00 ← 09:45 (45 דקות)
    const step = async (s, fn) => { OF.clock._set(() => T(s)); return fn(); };
    await step('2026-12-02T08:00:00.000Z', () => OF.claimOrder(rq('u_emp2', { orderId: 'g3', estimatedDate: '2026-12-10' })));
    await step('2026-12-02T08:30:00.000Z', () => OM.confirmStock(rq('u_emp2', { orderId: 'g3' })));
    await step('2026-12-02T09:00:00.000Z', () => OF.changeStatus(rq('u_emp', { orderId: 'g3', action: 'start_packing' })));
    await step('2026-12-02T09:45:00.000Z', () => OF.changeStatus(rq('u_emp', { orderId: 'g3', action: 'finish_packing' })));
    await R.runDailyIncome(db, T('2026-12-03T00:00:00.000Z'), 31);
    await R.runDailyIncome(db, T('2026-11-11T00:00:00.000Z'), 1);
    // מכירות לפי יום ולפי חודש
    const byDay = await R.getReports(rq('u_mgr', { report: 'sales', from: '2026-11-01', to: '2026-12-31' }));
    assert.deepEqual(byDay.rows.map((r) => [r.period, r.total]), [['2026-11-10', 300], ['2026-12-01', 300], ['2026-12-02', 250]]);
    const byMonth = await R.getReports(rq('u_mgr', { report: 'sales', from: '2026-11-01', to: '2026-12-31', groupBy: 'month', format: 'csv' }));
    assert.deepEqual(byMonth.rows.map((r) => [r.period, r.total, r.ordersCount]), [['2026-11', 300, 1], ['2026-12', 550, 2]]);
    assert.equal(byMonth.totals.total, 850);
    assert.ok(byMonth.csv.startsWith('﻿"תקופה","חיובים ותשלומים (₪)"'), byMonth.csv.slice(0, 60));
    assert.equal(byMonth.csv.trim().split('\r\n').length, 1 + 2 + 1, 'כותרת + 2 חודשים + שורת "נתוני בדיקה"');
    assert.match(byMonth.csv, /נתוני בדיקה \(דמה\)/);
    // מוצרים מובילים: pC 300 (1), pA 300 (3) ← לפי הכנסה ואז חבילות; ב-g3 – pA 2, pB 1
    const top = await R.getReports(rq('u_mgr', { report: 'top_products', from: '2026-11-01', to: '2026-12-31', format: 'csv' }));
    assert.deepEqual(top.rows.map((r) => [r.productId, r.packs, r.revenue]), [['pA', 5, 500], ['pC', 1, 300], ['pB', 1, 50]]);
    assert.match(top.csv, /"'=HYPERLINK\(""x""\)"/, 'שם שמתחיל ב-= יוצא כטקסט');
    // זמני טיפול
    const st = await R.getReports(rq('u_mgr', { report: 'staff_times', from: '2026-12-02', to: '2026-12-02' }));
    const e2 = st.rows.find((r) => r.uid === 'u_emp2'); const e1 = st.rows.find((r) => r.uid === 'u_emp');
    assert.deepEqual([e2.avgStockCheckMinutes, e2.orders, e2.name], [30, 1, 'u_emp2']);
    assert.deepEqual([e1.avgPackingMinutes, e1.actions], [45, 2]);
    // קלט לא תקין
    assert.equal((await settle(R.getReports(rq('u_mgr', { report: 'sales', from: '2026-12-31', to: '2026-11-01' })))).reason, 'bad-range');
    assert.equal((await settle(R.getReports(rq('u_mgr', { report: 'x' })))).reason, 'bad-report');
    assert.equal((await settle(R.getReports(rq('u_mgr', { report: 'sales', from: '2025-01-01', to: '2026-12-31' })))).reason, 'bad-range');
    // === שלב 5.6א – התחלה === חודש 13 או יום 32: "טווח לא תקין" (bad-range), ולא שגיאה פנימית
    for (const [from, to] of [['2026-13-01', '2026-13-02'], ['2026-12-01', '2026-12-32'], ['2026-00-01', '2026-01-01']]) {
      const r = await settle(R.getReports(rq('u_mgr', { report: 'sales', from, to })));
      assert.deepEqual([r.ok, r.e && r.e.code, r.reason], [false, 'invalid-argument', 'bad-range'], `${from}..${to}: ${r.message}`);
    }
    // === שלב 5.6א – סוף ===
  });

  it('"התקבל תשלום" לפני המסירה: בלי חשבונית עדיין; במסירה – חשבונית מס שמסומנת "שולם" וקבלה מיד; ההכנסה ביום הסימון', async () => {
    const { D, OF, R } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'e1', uid: 'c_def', status: 'ready' }]);
    OF.clock._set(() => ilNoon('2026-11-02'));
    const p = await D.markDeferredPaid(rq('u_mgr', { orderId: 'e1', paidMethod: 'cash' }));
    assert.deepEqual([p.invoiceId, p.receiptId], [null, null]);
    assert.equal((await docOf(env, 'orders/e1/order_pricing/main')).paidAmount, 236);
    await deliverAt('e1', ilNoon('2026-11-04'));
    const o = await docOf(env, 'orders/e1');
    assert.deepEqual(o.invoiceIds, ['tax_invoice_1', 'receipt_1']);
    const inv = await docOf(env, 'invoices/tax_invoice_1');
    assert.deepEqual([inv.paymentStatus, inv.paidAmount, inv.paidMethod, inv.total], ['paid', 236, 'cash', 236]);
    assert.deepEqual([(await notes(env, 'payment_received')).length, (await notes(env, 'receipt_issued')).length], [1, 1], 'הודעה על הסימון, והודעה על הקבלה במסירה');
    assert.equal((await docOf(env, 'wholesale_terms/c_def')).openBalance, 0);
    await R.runDailyIncome(db, ilNoon('2026-11-05'), 4);
    assert.equal((await docOf(env, 'site_income_daily/2026-11-02')).total, 236, 'ההכנסה ביום שבו המנהל סימן "התקבל"');
    assert.equal(await docOf(env, 'site_income_daily/2026-11-04'), null, 'ולא ביום המסירה');
  });

  it('בדיקה סטטית: כל מעבר ב-2.4 קורא ל-notifyOrderEvent, והסוגים החדשים רשומים בממשק של 2.1', async () => {
    const { OF } = inProcess();
    for (const k of ['payment_received', 'receipt_issued', 'payment_overdue', 'order_blocked', 'order_unblocked', 'paid_amount_mismatch']) assert.ok(OF.NOTIFY_KINDS.includes(k), k);
    const src = fs.readFileSync(path.join(H.ROOT, 'functions/lib/deferred.js'), 'utf8');
    for (const k of ['payment_received', 'receipt_issued', 'payment_overdue', 'order_blocked', 'order_unblocked', 'paid_amount_mismatch']) assert.match(src, new RegExp(`notifyOrderEvent\\([^)]*'${k}'|'${k}'`), k);
    assert.ok((src.match(/notifyOrderEvent\(/g) || []).length >= 4);
  });

  // ---------------- סבב 2 – ליקויים 1 ו-2 של הבודק ----------------
  it('ליקוי 1 (סבב 1): חשבונית במסירה נכשלה ← "התקבל" ← חשבונית מס ידנית: נוצרת "שולם" עם קבלה, ו-overdueCheck לא חוסם; מצב תקוע ישן מתיישר ב"התקבל" חוזר', async () => {
    const { D, OF, OM, INV } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'p1', uid: 'c_def', status: 'ready' }, { id: 'p2', uid: 'c_def2', status: 'ready' }]);
    // המסירה – החשבונית נכשלת (גרסת דמה שנכשלת רק בחשבונית מס)
    OM._setInvoiceIssuer(async (orderId, docType, opts) => { if (docType === 'tax_invoice') throw Object.assign(new Error('דמה: תקלה'), { code: 'demo-down' }); return INV.issueInvoice(orderId, docType, opts); });
    await deliverAt('p1', ilNoon('2026-11-01'));
    OM._setInvoiceIssuer(null);
    assert.equal((await notes(env, 'invoice_failed')).filter((n) => n.orderId === 'p1').length, 1, 'תנאי קיום: החשבונית במסירה נכשלה');
    assert.equal((await docOf(env, 'orders/p1')).invoiceIds, undefined);
    OF.clock._set(() => ilNoon('2026-11-02'));
    const m = await D.markDeferredPaid(rq('u_mgr', { orderId: 'p1', paidMethod: 'transfer' }));
    assert.deepEqual([m.alreadyPaid, m.invoiceId, m.receiptId], [false, null, null]);
    // חשבונית מס ידנית (המנהל, issueInvoice מהאפליקציה)
    const man = await INV.issueInvoiceCall(rq('u_mgr', { orderId: 'p1', docType: 'tax_invoice' }));
    assert.equal(man.created, true);
    const inv = await docOf(env, 'invoices/' + man.invoiceId);
    assert.deepEqual([inv.paymentStatus, inv.paidAmount, inv.paidMethod, inv.total], ['paid', 236, 'transfer', 236]);
    assert.deepEqual((await docOf(env, 'orders/p1')).invoiceIds, [man.invoiceId, 'receipt_1']);
    assert.equal((await docOf(env, 'invoices/receipt_1')).relatedInvoiceId, man.invoiceId);
    assert.equal((await docOf(env, 'orders/p1')).paymentDueDate, inv.dueDate);
    let r = await D.runOverdueCheck(db, ilNoon('2027-01-15')); // הרבה אחרי המועד
    assert.deepEqual([r.toCollect, r.blocked], [0, 0]);
    assert.equal((await docOf(env, 'customers/c_def')).orderBlock, undefined, 'לקוח ששילם לא נחסם');
    // מצב תקוע (כמו בקוד של סבב 1): ההזמנה "שולם", החשבונית "לגבות", והלקוח חסום. "התקבל" חוזר מיישר ומשחרר
    await deliverAt('p2', ilNoon('2026-11-01'));
    await setDoc(env, 'orders/p2', { paymentStatus: 'paid', paidAt: '2026-11-03', paidMethod: 'cash', paidMarkedBy: 'u_mgr' });
    await setDoc(env, 'orders/p2/order_pricing/main', { paidAmount: 236, paidMarkedAt: new Date(ilNoon('2026-11-03')).toISOString() });
    await setDoc(env, 'invoices/tax_invoice_2', { paymentStatus: 'to_collect' });
    await setDoc(env, 'customers/c_def2', { orderBlock: { active: true, reason: 'overdue_payment', since: '2026-12-17T08:00:00.000Z', invoiceIds: ['tax_invoice_2'] } });
    assert.equal((await docOf(env, 'customers/c_def2')).orderBlock.active, true, 'תנאי קיום: הלקוח חסום');
    OF.clock._set(() => ilNoon('2026-12-20'));
    const again = await D.markDeferredPaid(rq('u_mgr', { orderId: 'p2' }));
    assert.deepEqual([again.alreadyPaid, again.receiptId, again.orderBlock], [true, 'receipt_2', { active: false, reason: 'overdue_payment' }]);
    assert.equal((await docOf(env, 'invoices/tax_invoice_2')).paymentStatus, 'paid');
    // ועוד פעם – בלי קבלה נוספת
    const third = await D.markDeferredPaid(rq('u_mgr', { orderId: 'p2' }));
    assert.equal(third.receiptId, 'receipt_2');
    assert.equal((await docOf(env, 'invoice_counters/receipt')).next, 3);
    // overdueCheck גם הוא מיישר חשבונית פתוחה של הזמנה ששולמה (חשבונית שהופקה בלי הוו – ישירות דרך issueInvoice)
    await mkOrders(env, [{ id: 'p3', uid: 'c_def3', status: 'delivered' }]);
    await setDoc(env, 'orders/p3', { paymentStatus: 'paid', paidAt: '2026-11-03', paidMethod: 'cash', paidMarkedBy: 'u_mgr' });
    await INV.issueInvoice('p3', 'tax_invoice', { at: new Date(ilNoon('2026-11-04')).toISOString() });
    r = await D.runOverdueCheck(db, ilNoon('2027-01-15'));
    assert.deepEqual([r.toCollect, r.blocked, r.settled], [0, 0, 1]);
    assert.equal((await docOf(env, 'invoices/tax_invoice_3')).paymentStatus, 'paid');
    assert.ok((await docOf(env, 'orders/p3')).invoiceIds.some((x) => x.startsWith('receipt_')));
  });

  it('ליקוי 2 (סבב 1): אחרי "התקבל" בשוטף – שינוי מחיר או שורה נחסם (deferred-paid); תנאי קיום: לפני הסימון מותר. הפרש בין התשלום לחשבונית במסירה – בלי קבלה, והתראה אחת למנהל', async () => {
    const { D, OF, SO } = inProcess();
    const db = inProcess().db();
    await mkOrders(env, [{ id: 'u1', uid: 'c_def', status: 'stock_check' }, { id: 'u2', uid: 'c_def', status: 'stock_check' }]);
    await setDoc(env, 'orders/u1/order_items/i2', { stockStatus: 'missing' });
    await setDoc(env, 'orders/u2/order_items/i2', { stockStatus: 'missing' });
    // תנאי קיום: בהזמנה שלא שולמה – שינוי מחיר והורדת שורה עוברים
    const ok1 = await SO.setOrderPricing(rq('u_mgr', { orderId: 'u2', lines: [{ itemId: 'i1', unitPrice: 75 }], recalcShipping: false }));
    assert.ok(ok1);
    await OF.markItem(rq('u_emp', { orderId: 'u2', itemId: 'i2', mark: 'remove' }));
    // אחרי "התקבל" – נחסם, ושום דבר לא משתנה
    OF.clock._set(() => ilNoon('2026-11-02'));
    await D.markDeferredPaid(rq('u_mgr', { orderId: 'u1' }));
    const before = await docOf(env, 'orders/u1/order_pricing/main');
    assert.equal(before.paidAmount, 236);
    const a = await settle(SO.setOrderPricing(rq('u_mgr', { orderId: 'u1', lines: [{ itemId: 'i1', unitPrice: 10 }], recalcShipping: false })));
    const b = await settle(OF.markItem(rq('u_emp', { orderId: 'u1', itemId: 'i2', mark: 'remove' })));
    assert.deepEqual([a.reason, b.reason], ['deferred-paid', 'deferred-paid'], JSON.stringify([a.message, b.message]));
    assert.deepEqual(await docOf(env, 'orders/u1/order_pricing/main'), before);
    // הפרש שבכל זאת נוצר (נתון ישן, שינוי ישיר במסד): במסירה – החשבונית לפי ההזמנה, בלי "שולם" ובלי קבלה
    await setDoc(env, 'orders/u1/order_pricing/main', { items: [{ itemId: 'i1', productId: 'pA', variantId: 'v1', packs: 1, unitPrice: 80, lineTotal: 80, priceSource: 'wholesale' }], subtotal: 94.4, total: 94.4 });
    await setDoc(env, 'orders/u1', { status: 'ready' });
    await deliverAt('u1', ilNoon('2026-11-04'));
    const inv = await docOf(env, 'invoices/tax_invoice_1');
    assert.deepEqual([inv.total, inv.paymentStatus, inv.paidAmount], [94.4, 'open', undefined]); // 80 + 18% = 94.40, ושולמו 236
    assert.ok(!(await docOf(env, 'orders/u1')).invoiceIds.some((x) => x.startsWith('receipt_')), 'אין קבלה אוטומטית');
    assert.equal((await notes(env, 'paid_amount_mismatch')).filter((n) => n.orderId === 'u1' && n.to === 'manager').length, 1);
    assert.equal((await eventsOf(env, 'u1')).filter((e) => e.action === 'paid_amount_mismatch' && e.visibility === 'manager').length, 1);
    // ריצות נוספות (overdueCheck, "התקבל" חוזר) – בלי התראה כפולה, ובלי "לגבות" להזמנה ששולמה
    const r = await D.runOverdueCheck(db, ilNoon('2027-01-15'));
    const again = await D.markDeferredPaid(rq('u_mgr', { orderId: 'u1' }));
    assert.deepEqual([r.toCollect, again.alreadyPaid, again.mismatch, again.receiptId], [0, true, true, null]);
    assert.equal((await notes(env, 'paid_amount_mismatch')).length, 1);
    assert.equal((await audits(env, 'paid_amount_mismatch')).length, 1);
  });
});
