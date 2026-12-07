'use strict';
// שלב 2.11: תרחיש ההשקה מקצה לקצה (01-תוכנית-שלב-2.md, שלב 2.11), ובדיקה עיוורת של הבודק.
// כל פעולה של לקוח, עובד ומנהל עוברת דרך הפונקציות באמולטור (HTTP), כמו מהאתר ומהאפליקציה.
// רק המשימות המתוזמנות (scheduledAlerts, overdueCheck, dailyIncomeSummary) מורצות בתהליך הבדיקה, עם "עכשיו" מדומה,
// כי האמולטור לא מפעיל אותן לבד. סכומים מחושבים כאן מחדש באגורות, בלי קוד השרת.
// נתוני דמו בלבד (isDemo), ספק סליקה דמה (PAYMENT_PROVIDER=mock), מיילים ליומן מקומי (MAIL_PROVIDER=log).

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${name}`;
const BUCKET = 'demo-largpeami';
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  const reason = json && json.error && json.error.details ? json.error.details.reason : undefined;
  return { status, reason, result: json && json.result, message: json && json.error && json.error.message };
}
const ok = (r, what) => { assert.equal(r.status, 'OK', `${what}: ${r.status} ${r.reason || ''} ${r.message || ''}`); return r.result; };

// דף הסליקה בדמה: o + t (הזמנה חדשה), או o + r (קישור תשלום חדש)
async function payPage(orderId, token, action, retry) {
  const url = fnUrl('mockPaymentPage') + (retry ? `?o=${orderId}&r=${token}` : '');
  const g = await fetch(retry ? url : `${url}?o=${orderId}&t=${token}`);
  await g.text();
  const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `o=${orderId}&t=${token}&action=${action || 'approve'}` });
  return { get: g.status, post: r.status, html: await r.text() };
}
async function storageGet(uid, name) {
  const url = `http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${BUCKET}/o/${encodeURIComponent(name)}?alt=media`;
  const r = await fetch(url, { headers: uid ? { Authorization: 'Firebase ' + H.mockToken(uid) } : {} });
  return { status: r.status, buf: Buffer.from(await r.arrayBuffer()) };
}
const MAIL_LOG = () => path.join(os.tmpdir(), 'large-pami-mail.log');
function paymentLinkToken(orderNumber) {
  const f = MAIL_LOG();
  const lines = fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  const m = lines.filter((l) => l.kind === 'payment_link' && String(l.text).includes(orderNumber)).pop();
  const r = m && /[?&]r=([A-Za-z0-9_-]{43})/.exec(m.text);
  return r ? r[1] : null;
}

// בתהליך הבדיקה: רק למשימות המתוזמנות ולהעלאת צילום המסירה
let INP = null;
function inProcess() {
  if (INP) return INP;
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  process.env.MAIL_PROVIDER = 'log'; process.env.PAYMENT_PROVIDER = 'mock'; process.env.PUSH_PROVIDER = 'log';
  if (!process.env.BACKUP_BUCKET) process.env.BACKUP_BUCKET = BUCKET;
  require('../functions/index.js');
  const req = (m) => require(require.resolve(m, { paths: [path.join(H.ROOT, 'functions')] }));
  const A = req('firebase-admin/app');
  if (!A.getApps().length) A.initializeApp();
  INP = {
    CO: require('../functions/lib/checkout'), D: require('../functions/lib/deferred'), R: require('../functions/lib/reports'),
    db: () => req('firebase-admin/firestore').getFirestore(), bucket: () => req('firebase-admin/storage').getStorage().bucket(BUCKET),
  };
  return INP;
}

async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const setDoc = (env, p, d) => adminDb(env, (db) => db.doc(p).set(d, { merge: true }));
const listOf = (env, coll, field, value) => adminDb(env, async (db) => (await db.collection(coll).where(field, '==', value).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const eventsOf = (env, id) => adminDb(env, async (db) => (await db.collection(`orders/${id}/order_events`).get()).docs.map((d) => d.data()));
const fsOf = (env, uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext()).firestore();

const PRICES = { pA: 100, pB: 50, pC: 300 };
const ag = (x) => Math.round(x * 100);
const ZONES = [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }];
const ITEM = (productId, packs) => ({ productId, variantId: 'v1', packs });
const CONTACT = (tag) => ({ name: 'דמו – ' + tag, phone: '050-1234567', email: `launch-${tag}-${Date.now()}@example.invalid` });
const ORDER = (tag, items, extra) => Object.assign({ items, fulfillment: 'pickup', contact: CONTACT(tag), installments: 1, termsAccepted: true }, extra);
const DELIVERY = { fulfillment: 'delivery', zoneId: 'beit_shemesh', address: { street: 'דמו 1', city: 'בית שמש' } };
const H_ = 3600000;
const IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDate = (ms) => IL.format(new Date(ms));
const EST = () => ilDate(Date.now() + 3 * 86400000);
const LOG = [];
const note = (s) => { LOG.push(s); console.log('# 2.11: ' + s); };

async function seed(env) {
  await H.seed(env);
  await H.clearStorageAndSeed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    b.set(db.doc('customers/c_def'), { type: 'customer_wholesale', name: 'דמו – סיטונאי שוטף', companyName: 'דמו – חברה בשוטף', email: 'c_def@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true, isDemo: true });
    b.set(db.doc('wholesale_terms/c_def'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    b.set(db.doc('wholesale_terms/c_def/prices/pA'), { price: 80 });
    for (const [id, price] of Object.entries(PRICES)) {
      b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, soldOutAll: false, deliveryAllowed: true, isDemo: true });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
      b.set(db.doc('product_costs/' + id), { cost: price * 0.3 });
    }
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), {
      invoices: { vatRate: 18 }, pickup: { reminderHoursBeforeExpiry: 12 }, customerApproval: { timeoutHours: 24 },
      payments: { pendingPaymentTimeoutMinutes: 60, authValidityHours: 168, authExpiryWarnPercent: 25, retryTimeoutHours: 48 },
    });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50, loginLinksPerHourPerEmail: 5, loginLinkDailyCap: 50 } });
    await b.commit();
  });
}

// קנייה כגולש באתר ותשלום בדף הסליקה (דמה). מחזיר { orderId, token, orderNumber, customerUid }
async function buy(env, tag, items, extra) {
  const o = ok(await call('createOrder', null, ORDER(tag, items, extra)), 'createOrder ' + tag);
  assert.equal(o.status, 'pending_payment');
  const p = await payPage(o.orderId, o.accessToken, 'approve');
  assert.equal(p.post, 200); assert.match(p.html, /התשלום אושר/);
  const ord = await docOf(env, 'orders/' + o.orderId);
  assert.equal(ord.status, 'received');
  return { orderId: o.orderId, token: o.accessToken, orderNumber: ord.orderNumber, customerUid: ord.customerUid };
}
const pricingOf = (env, id) => docOf(env, `orders/${id}/order_pricing/main`);
// מסמכי חיוב: לכל פעולת חיוב מסמך אחד kind='charge' (עם parts מהספק); מסמך המסגרת (בלי kind) מסומן גם הוא charged – הוא לא חיוב נוסף
const captured = async (env, id) => (await listOf(env, 'payments', 'orderId', id)).filter((p) => p.kind === 'charge' && p.status === 'charged');

describe('שלב 2.11 – תרחיש ההשקה (אמולטור, מקצה לקצה)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור');
    env = await H.getEnv();
    await seed(env);
    inProcess();
  });
  after(async () => {
    fs.mkdirSync(path.join(__dirname, '.results'), { recursive: true });
    fs.writeFileSync(path.join(__dirname, '.results', 'launch-scenario.txt'), LOG.join('\n') + '\n');
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ---------- מקרה 1: מהקנייה ועד "הושלמה", עם חשבונית PDF ----------
  it('מקרה 1: קנייה ← תשלום (מסגרת) ← קלטתי ← יש הכול (חיוב) ← אריזה ← נאסף ← הושלמה; חשבונית PDF אחת, אותו סכום בכל המקומות', async () => {
    const o = await buy(env, 'm1', [ITEM('pA', 2), ITEM('pB', 1)]);
    const expected = ag(PRICES.pA) * 2 + ag(PRICES.pB); // 25000 אגורות
    assert.equal(ag((await pricingOf(env, o.orderId)).authorizedAmount), expected);
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    for (const itemId of (await adminDb(env, async (db) => (await db.collection(`orders/${o.orderId}/order_items`).get()).docs.map((d) => d.id)))) {
      ok(await call('markItem', 'u_emp', { orderId: o.orderId, itemId, mark: 'ok' }), 'markItem');
    }
    const cs = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId, expectedTotal: expected / 100 }), 'confirmStock');
    assert.equal(cs.result, 'charged');
    assert.equal(ag(cs.chargedAmount), expected);
    for (const action of ['start_packing', 'finish_packing', 'picked_up']) ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action }), action);
    assert.equal((await docOf(env, 'orders/' + o.orderId)).status, 'delivered');
    const r = await inProcess().CO.runScheduledAlerts(Date.now() + 60000);
    assert.ok(r.flow.completed >= 1);
    const ord = await docOf(env, 'orders/' + o.orderId);
    assert.equal(ord.status, 'completed');
    // חשבונית: אחת, נעולה, בסכום שחויב; ה-PDF קיים, הלקוח מוריד, עובד ולקוח אחר לא
    const invs = await listOf(env, 'invoices', 'orderId', o.orderId);
    assert.equal(invs.length, 1);
    const inv = invs[0];
    assert.deepEqual([inv.docType, inv.locked, inv.buyerUid, inv.isDemo], ['tax_invoice_receipt', true, o.customerUid, true]);
    const pr = await pricingOf(env, o.orderId);
    const caps = await captured(env, o.orderId);
    assert.equal(caps.length, 1, 'פעולת חיוב אחת');
    const capSum = caps.reduce((s, p) => s + ag(p.chargedAmount || 0), 0);
    assert.deepEqual([ag(inv.total), ag(pr.chargedAmount), capSum], [expected, expected, expected], 'חשבונית = order_pricing = payments');
    assert.equal(ag(inv.subtotalNet) + ag(inv.vat), ag(inv.total), 'לפני מע"מ + מע"מ = סה"כ');
    const mine = await storageGet(o.customerUid, inv.pdfPath);
    assert.equal(mine.status, 200);
    assert.equal(mine.buf.slice(0, 4).toString(), '%PDF');
    const pdfFile = path.join(os.tmpdir(), 'launch-m1.pdf');
    fs.writeFileSync(pdfFile, mine.buf);
    const text = execFileSync('pdftotext', ['-layout', pdfFile, '-'], { encoding: 'utf8' });
    assert.ok(text.includes(String(inv.number)), 'מספר החשבונית ב-PDF');
    assert.ok(/250\.00/.test(text), 'הסכום ב-PDF');
    assert.ok(/מסמך בדיקה|הקידב ךמסמ|הקידב/.test(text), 'סימון "מסמך בדיקה" ב-PDF');
    assert.equal((await storageGet('u_emp', inv.pdfPath)).status, 403, 'עובד לא מוריד חשבונית');
    assert.equal((await storageGet(null, inv.pdfPath)).status, 403, 'גולש לא מוריד חשבונית');
    // היומן: מעבר אחד לכל שלב
    const actions = (await eventsOf(env, o.orderId)).map((e) => e.action).filter(Boolean);
    for (const a of ['claim', 'confirm_stock', 'start_packing', 'finish_packing', 'picked_up', 'complete']) assert.equal(actions.filter((x) => x === a).length, 1, a);
    note(`מקרה 1 עבר: הזמנה ${o.orderNumber}, חויב ${expected / 100} ₪, חשבונית ${inv.id} (${inv.total} ₪, PDF ${mine.buf.length} בתים), סטטוס ${ord.status}`);
    env.m1 = { o, inv };
  });

  // ---------- מקרה 2: תחליף שהלקוח אישר ----------
  it('מקרה 2: "חסר" ← תחליף ← שלח ללקוח לאישור ← הלקוח מאשר בקישור ההזמנה ← חיוב בסכום החדש; השורה שהוחלפה לא בחשבונית', async () => {
    const o = await buy(env, 'm2', [ITEM('pA', 1), ITEM('pB', 1)]);
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    const items = await adminDb(env, async (db) => (await db.collection(`orders/${o.orderId}/order_items`).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
    const iA = items.find((x) => x.productId === 'pA'); const iB = items.find((x) => x.productId === 'pB');
    ok(await call('markItem', 'u_emp', { orderId: o.orderId, itemId: iA.id, mark: 'missing' }), 'missing');
    // "אזל" באתר מיד (גולש קורא)
    assert.equal((await assertSucceeds(fsOf(env, null).doc('products/pA/product_variants/v1').get())).data().soldOut, true);
    ok(await call('markItem', 'u_emp', { orderId: o.orderId, itemId: iA.id, mark: 'substitute', productId: 'pB', variantId: 'v1', packs: 1 }), 'substitute');
    ok(await call('markItem', 'u_emp', { orderId: o.orderId, itemId: iB.id, mark: 'ok' }), 'ok');
    const before = (await captured(env, o.orderId)).length;
    const ask = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'ask approval');
    assert.equal(ask.result, 'approval_requested');
    assert.equal((await captured(env, o.orderId)).length, before, 'אין חיוב לפני אישור');
    const newTotal = ag(PRICES.pB) * 2; // 10000
    assert.equal(ag(ask.total), newTotal);
    // ניסיון אישור בסכום ישן – נדחה; קוד שגוי – נדחה; הלקוח בקישור שלו – עובר
    assert.notEqual((await call('customerApprove', null, { orderId: o.orderId, amount: 150, accessToken: o.token })).status, 'OK');
    assert.notEqual((await call('customerApprove', null, { orderId: o.orderId, amount: newTotal / 100, accessToken: 'X'.repeat(43) })).status, 'OK');
    ok(await call('customerApprove', null, { orderId: o.orderId, amount: newTotal / 100, accessToken: o.token }), 'approve');
    const ch = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'charge');
    assert.deepEqual([ch.result, ag(ch.chargedAmount)], ['charged', newTotal]);
    const inv = (await listOf(env, 'invoices', 'orderId', o.orderId))[0];
    assert.equal(ag(inv.total), newTotal);
    assert.ok(!inv.lines.some((l) => /pA/.test(JSON.stringify(l))), 'השורה שהוחלפה (pA) לא בחשבונית');
    const ord = await docOf(env, 'orders/' + o.orderId);
    assert.deepEqual([ord.status, ord.customerApproval.answer, ord.customerApproval.method], ['awaiting_packing', 'approved', 'site']);
    // המנהל מחזיר את pA למלאי (כמו אחרי "חסר" אמיתי), כדי שהמקרים הבאים יוכלו לקנות אותו
    ok(await call('setVariantSoldOut', 'u_mgr', { productId: 'pA', variantId: 'v1', soldOut: false }), 'restock pA');
    assert.equal((await docOf(env, 'products/pA/product_variants/v1')).soldOut, false);
    note(`מקרה 2 עבר: מסגרת 150 ₪, תחליף ← אושר באתר על ${newTotal / 100} ₪, חויב ${ch.chargedAmount} ₪, חשבונית ${inv.id} = ${inv.total} ₪`);
  });

  // ---------- מקרה 3: הזמנה שנזנחה בתשלום ----------
  it('מקרה 3: הזמנה שלא שולמה ← אחרי 60 דקות "בוטלה" (payment_abandoned); תשלום מאוחר נדחה; לא נספרת בהכנסות', async () => {
    const o = ok(await call('createOrder', null, ORDER('m3', [ITEM('pC', 1)])), 'createOrder');
    let r = await inProcess().CO.runScheduledAlerts(Date.now() + 30 * 60000);
    assert.equal((await docOf(env, 'orders/' + o.orderId)).status, 'pending_payment', 'לפני 60 דקות – עוד ממתינה');
    r = await inProcess().CO.runScheduledAlerts(Date.now() + 61 * 60000);
    assert.ok(r.cancelled >= 1);
    const ord = await docOf(env, 'orders/' + o.orderId);
    assert.deepEqual([ord.status, ord.cancelReason], ['cancelled', 'payment_abandoned']);
    const late = await payPage(o.orderId, o.accessToken, 'approve');
    assert.doesNotMatch(late.html, /התשלום אושר/);
    assert.equal((await docOf(env, 'orders/' + o.orderId)).status, 'cancelled');
    assert.equal((await listOf(env, 'invoices', 'orderId', o.orderId)).length, 0);
    note(`מקרה 3 עבר: ${ord.orderNumber} ← cancelled/payment_abandoned, תשלום מאוחר נדחה, 0 חשבוניות`);
    env.m3 = o.orderId;
  });

  // ---------- מקרה 4: מסגרת שפגה ----------
  it('מקרה 4: מסגרת שפגה (נוצרה לפני 169 שעות, תוקף 168) ← "יש הכול" שולח קישור תשלום ← הלקוח משלם ← "חייב" בלי חיוב כפול ← הושלמה', async () => {
    const o = await buy(env, 'm4', [ITEM('pA', 1)]);
    const pays = await listOf(env, 'payments', 'orderId', o.orderId);
    assert.equal(pays.length, 1);
    // קיצור דרך מתועד (אין פונקציה להזזת זמן): מזיזים אחורה את createdAt של המסגרת = 169 שעות עברו. זה שקול לשעון מדומה,
    // ולא עוקף בדיקה – החישוב "פגה או לא" נעשה בשרת, ב-confirmStock, לפי הערך הזה (כמו ב-89).
    await setDoc(env, 'payments/' + pays[0].id, { createdAt: new Date(Date.now() - 169 * H_).toISOString() });
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    const cs = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'confirm');
    assert.deepEqual([cs.result, cs.reason, cs.linkSent], ['payment_retry', 'expired', true]);
    assert.equal((await docOf(env, 'orders/' + o.orderId)).hold, 'payment_retry');
    // עובד לא ממשיך בזמן ההמתנה
    assert.notEqual((await call('changeStatus', 'u_emp', { orderId: o.orderId, action: 'start_packing' })).status, 'OK');
    const token = paymentLinkToken(o.orderNumber);
    assert.ok(token, 'קישור תשלום נשלח במייל (יומן)');
    const paid = await payPage(o.orderId, token, 'approve', true);
    assert.equal(paid.post, 200); assert.match(paid.html, /התשלום התקבל/);
    // שוב באותו קישור – לא בתוקף
    assert.equal((await payPage(o.orderId, token, 'approve', true)).post, 404);
    const ch = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'charge after link');
    assert.equal(ch.result, 'charged');
    const caps = await captured(env, o.orderId);
    assert.equal(caps.length, 1, 'פעולת חיוב אחת בלבד');
    assert.equal(ag(caps[0].chargedAmount), ag(PRICES.pA), 'הסכום בפעולת החיוב = מחיר אחד');
    const charged = (await pricingOf(env, o.orderId)).chargedAmount;
    assert.equal(ag(charged), ag(PRICES.pA));
    for (const action of ['start_packing', 'finish_packing', 'picked_up']) ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action }), action);
    await inProcess().CO.runScheduledAlerts(Date.now() + 60000);
    const ord = await docOf(env, 'orders/' + o.orderId);
    const invs = await listOf(env, 'invoices', 'orderId', o.orderId);
    assert.deepEqual([ord.status, invs.length, ag(invs[0].total)], ['completed', 1, ag(PRICES.pA)]);
    note(`מקרה 4 עבר: ${o.orderNumber} מסגרת פגה ← קישור ← שולם ← "חייב" ← ${ord.status}; chargedAmount ${charged} ₪, חשבונית אחת ${invs[0].total} ₪, מסמכי תשלום: ${caps.map((p) => p.status).join(',')}`);
  });

  // ---------- מקרה 5: ביטול וזיכוי ----------
  it('מקרה 5: הזמנה שחויבה ← המנהל מבטל ← החזר מלא וחשבונית זיכוי אחת שמפנה למקורית; עובד לא מבטל; ההכנסה היומית = חיובים פחות זיכויים', async () => {
    const o = await buy(env, 'm5', [ITEM('pC', 1)]);
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'charge');
    const emp = await call('cancelOrder', 'u_emp', { orderId: o.orderId, reason: 'customer_request' });
    assert.equal(emp.status, 'PERMISSION_DENIED');
    assert.equal((await docOf(env, 'orders/' + o.orderId)).status, 'awaiting_packing', 'עובד לא שינה כלום');
    ok(await call('cancelOrder', 'u_mgr', { orderId: o.orderId, reason: 'customer_request' }), 'cancel');
    const ord = await docOf(env, 'orders/' + o.orderId);
    assert.equal(ord.status, 'cancelled');
    const invs = await listOf(env, 'invoices', 'orderId', o.orderId);
    const orig = invs.find((x) => x.docType === 'tax_invoice_receipt'); const cr = invs.find((x) => x.docType === 'credit_invoice');
    assert.ok(orig && cr, 'חשבונית מקורית וחשבונית זיכוי');
    assert.equal(invs.filter((x) => x.docType === 'credit_invoice').length, 1);
    assert.deepEqual([cr.relatedInvoiceId, ag(cr.total)], [orig.id, -ag(orig.total)]);
    assert.equal(ag((await pricingOf(env, o.orderId)).refundedAmount), ag(PRICES.pC));
    // ביטול שני – נדחה
    assert.notEqual((await call('cancelOrder', 'u_mgr', { orderId: o.orderId, reason: 'customer_request' })).status, 'OK');
    // ההכנסה היומית של היום (מחר בלילה): חיובים פחות זיכויים, באגורות, מול כל החיובים של התרחיש עד עכשיו
    const { R, db } = inProcess();
    const today = ilDate(Date.now());
    await R.runDailyIncome(db(), Date.now() + 86400000, 1);
    const day = await docOf(env, 'site_income_daily/' + today);
    const all = await adminDb(env, async (d) => (await d.collectionGroup('order_pricing').get()).docs.map((x) => x.data()));
    const charges = all.reduce((s, p) => s + ag(p.chargedAmount || 0), 0);
    const refunds = all.reduce((s, p) => s + ag(p.refundedAmount || 0), 0);
    assert.deepEqual([ag(day.charges), ag(day.refunds), ag(day.total)], [charges, refunds, charges - refunds]);
    note(`מקרה 5 עבר: ${o.orderNumber} בוטל ← זיכוי ${cr.id} (${cr.total} ₪) מפנה ל-${orig.id}; site_income_daily/${today}: חיובים ${day.charges}, זיכויים ${day.refunds}, נטו ${day.total} (חישוב בכלי: ${(charges - refunds) / 100})`);
  });

  // ---------- מקרה 6: איסוף שלא נאסף ----------
  it('מקרה 6: איסוף "מוכנה" ← תזכורת אחת 12 שעות לפני הסוף ← אחרי יומיים pickup_overdue והתראה אחת למנהל; "נאסף" באיחור עדיין עובד', async () => {
    const o = await buy(env, 'm6', [ITEM('pB', 1)]);
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'charge');
    ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action: 'start_packing' }), 'start');
    ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action: 'finish_packing' }), 'finish');
    const ready = await docOf(env, 'orders/' + o.orderId);
    const t0 = Date.parse(ready.readyAt);
    assert.equal(Date.parse(ready.holdUntil) - t0, 48 * H_);
    const { CO } = inProcess();
    const kinds = async (k) => (await listOf(env, 'notifications', 'orderId', o.orderId)).filter((n) => n.kind === k && n.channel === 'site');
    await CO.runScheduledAlerts(t0 + 24 * H_);
    assert.equal((await kinds('pickup_reminder')).length, 0);
    await CO.runScheduledAlerts(t0 + 36 * H_ + 60000);
    await CO.runScheduledAlerts(t0 + 37 * H_);
    assert.equal((await kinds('pickup_reminder')).length, 1, 'תזכורת אחת');
    await CO.runScheduledAlerts(t0 + 48 * H_ + 60000);
    await CO.runScheduledAlerts(t0 + 49 * H_);
    const od = await docOf(env, 'orders/' + o.orderId);
    assert.equal(od.hold, 'pickup_overdue');
    const mgr = await kinds('pickup_overdue');
    assert.equal(mgr.length, 1); assert.equal(mgr[0].to, 'manager');
    ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action: 'picked_up' }), 'picked up late');
    const last = await docOf(env, 'orders/' + o.orderId);
    assert.deepEqual([last.status, last.hold], ['delivered', null]);
    note(`מקרה 6 עבר: ${o.orderNumber} מוכנה ← תזכורת 1 ← pickup_overdue + התראה 1 למנהל ← נאסף באיחור (${last.status})`);
  });

  // ---------- תרחיש שוטף ----------
  it('שוטף: הזמנת סיטונאי ← אשר והמשך (בלי חיוב) ← מסירה עם צילום ← חשבונית מס עם מועד ← "לגבות" וחסימה ← הזמנה חדשה נחסמת ← "התקבל תשלום" ← קבלה ושחרור', async () => {
    const o = ok(await call('createOrder', 'c_def', { items: [ITEM('pA', 2)], ...DELIVERY, installments: 1, termsAccepted: true, contact: { name: 'דמו – סיטונאי', phone: '050-0000000', email: 'c_def@example.invalid' } }), 'createOrder deferred');
    assert.equal(o.status, 'received', 'שוטף: ישר ל"התקבלה", בלי תשלום');
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    const cs = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'confirm deferred');
    assert.equal(cs.result, 'confirmed_deferred');
    assert.equal((await listOf(env, 'payments', 'orderId', o.orderId)).length, 0, 'אין אף מסמך תשלום');
    for (const action of ['start_packing', 'finish_packing', 'load']) ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action }), action);
    const photo = `orders/${o.orderId}/delivery/proof.jpg`;
    // העלאה כמו מהאפליקציה: כעובד, דרך כללי Storage (ולא בהרשאת שרת). לקוח (לא צוות) נחסם, עובד מצליח
    const up = async (uid, name) => (await fetch(`http://${process.env.FIREBASE_STORAGE_EMULATOR_HOST}/v0/b/${BUCKET}/o?name=${encodeURIComponent(name)}`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'image/jpeg' }, uid ? { Authorization: 'Firebase ' + H.mockToken(uid) } : {}), body: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) })).status;
    assert.equal(await up('c_def', `orders/${o.orderId}/delivery/by-customer.jpg`), 403, 'לקוח לא מעלה צילום מסירה');
    assert.equal(await up('u_emp', photo), 200, 'עובד מעלה צילום מסירה');
    assert.notEqual((await call('changeStatus', 'u_emp', { orderId: o.orderId, action: 'deliver' })).status, 'OK', 'בלי צילום – נדחה');
    ok(await call('changeStatus', 'u_emp', { orderId: o.orderId, action: 'deliver', photoPath: photo }), 'deliver');
    const ord = await docOf(env, 'orders/' + o.orderId);
    const inv = (await listOf(env, 'invoices', 'orderId', o.orderId)).find((x) => x.docType === 'tax_invoice');
    assert.ok(inv, 'חשבונית מס במסירה');
    // סיטונאי: מוצרים בלי מע"מ + 18%; משלוח 50 ₪ (בית שמש, מתחת ל-300) כולל מע"מ – שורת המשלוח לפני מע"מ = 50 ÷ 1.18 (כלל 2.3)
    const goodsNet = 2 * ag(80); const shipAg = ag(50);
    const expectNet = goodsNet + Math.round(shipAg / 1.18); const expectTotal = Math.round(goodsNet * 1.18) + shipAg;
    assert.deepEqual([ag(inv.subtotalNet), ag(inv.total), inv.paymentStatus], [expectNet, expectTotal, 'open']);
    const due = inv.dueDate;
    assert.equal((Date.parse(due) - Date.parse(ilDate(Date.parse(inv.issuedAt)))) / 86400000, 30, 'מועד = תאריך החשבונית + 30');
    assert.equal(ord.paymentDueDate, due);
    // יתרה לתשלום: מה שהלקוח קורא = סכום החשבונית = דוח המנהל
    const terms = (await assertSucceeds(fsOf(env, 'c_def').doc('wholesale_terms/c_def').get())).data();
    assert.equal(ag(terms.openBalance), expectTotal);
    const rep = ok(await call('getReports', 'u_mgr', { report: 'deferred', from: ilDate(Date.now() - 86400000), to: ilDate(Date.now() + 86400000) }), 'report');
    const row = JSON.stringify(rep);
    assert.ok(row.includes(String(expectTotal / 100)), 'דוח שוטף כולל את היתרה ' + expectTotal / 100);
    // "לגבות" וחסימה – יום אחרי המועד
    const { D, db } = inProcess();
    const dueNoon = Date.parse(due + 'T10:00:00Z');
    let r = await D.runOverdueCheck(db(), dueNoon);
    assert.equal(r.toCollect, 0, 'ביום המועד עוד לא');
    r = await D.runOverdueCheck(db(), dueNoon + 86400000);
    assert.equal(r.toCollect, 1);
    assert.equal((await docOf(env, 'invoices/' + inv.id)).paymentStatus, 'to_collect');
    const blk = (await docOf(env, 'customers/c_def')).orderBlock;
    assert.deepEqual([blk.active, blk.reason], [true, 'overdue_payment']);
    await D.runOverdueCheck(db(), dueNoon + 86400000 + 60000);
    assert.equal((await listOf(env, 'notifications', 'kind', 'order_blocked')).length, 1, 'חסימה – התראה אחת גם בריצה כפולה');
    const blocked = await call('createOrder', 'c_def', { items: [ITEM('pA', 1)], fulfillment: 'pickup', installments: 1, termsAccepted: true, contact: { name: 'דמו', phone: '050-0000000', email: 'c_def@example.invalid' } });
    assert.deepEqual([blocked.status, blocked.reason], ['FAILED_PRECONDITION', 'order-blocked']);
    // עובד לא מסמן תשלום; מנהל כן
    assert.equal((await call('markDeferredPaid', 'u_emp', { orderId: o.orderId })).status, 'PERMISSION_DENIED');
    const paid = ok(await call('markDeferredPaid', 'u_mgr', { orderId: o.orderId, paidMethod: 'transfer' }), 'paid');
    assert.equal(paid.orderBlock.active, false);
    const rc = await docOf(env, 'invoices/' + paid.receiptId);
    assert.deepEqual([rc.docType, rc.relatedInvoiceId, ag(rc.total)], ['receipt', inv.id, expectTotal]);
    assert.equal(ag((await docOf(env, 'wholesale_terms/c_def')).openBalance), 0);
    const again = ok(await call('createOrder', 'c_def', { items: [ITEM('pA', 1)], fulfillment: 'pickup', installments: 1, termsAccepted: true, contact: { name: 'דמו', phone: '050-0000000', email: 'c_def@example.invalid' } }), 'after release');
    assert.equal(again.status, 'received');
    note(`שוטף עבר: ${ord.orderNumber} ← חשבונית ${inv.id} ${inv.total} ₪ עד ${due} ← לגבות+חסימה ← createOrder נחסם ← התקבל ← קבלה ${paid.receiptId} ← שחרור ← הזמנה חדשה עברה`);
  });
});

// ---------- בדיקה עיוורת של הבודק (2.11): כל ניסיון חייב להיכשל, ולכל אחד תנאי קיום ----------
describe('שלב 2.11 – בדיקה עיוורת: עובד לא רואה עלות, לקוח לא רואה חשבונית של אחר, אין חיוב כפול', () => {
  let env;
  const tried = []; const outcomes = [];
  // blocked: ניסיון גישה שחייב להיכשל, אחרי תנאי קיום (existsFn). outcome: בדיקת תוצאה (ספירה, תוכן תשובה) – לא ניסיון גישה
  const blocked = async (name, existsFn, attemptFn) => {
    await existsFn();
    await attemptFn();
    tried.push(name);
  };
  const outcome = async (name, fn) => { await fn(); outcomes.push(name); };
  before(async () => { env = await H.getEnv(); await seed(env); inProcess(); });
  after(() => { note(`בדיקה עיוורת: ${tried.length} ניסיונות גישה, כולם נכשלו כמצופה: ${tried.join(' | ')}`); note(`בדיקה עיוורת: ${outcomes.length} בדיקות תוצאה, כולן עברו: ${outcomes.join(' | ')}`); });

  it('עובד לא רואה עלות ורווח (Firestore וגם תשובות הפונקציות); תנאי קיום: העלות קיימת והמנהל קורא אותה', async () => {
    const o = await buy(env, 'b1', [ITEM('pA', 1)]);
    const costs = await docOf(env, `orders/${o.orderId}/order_costs/main`);
    assert.ok(costs && costs.totalCost > 0, 'תנאי קיום: order_costs נכתב');
    await assertSucceeds(fsOf(env, 'u_mgr').doc(`orders/${o.orderId}/order_costs/main`).get());
    await assertSucceeds(fsOf(env, 'u_mgr').doc('product_costs/pA').get());
    for (const uid of ['u_emp', 'u_emp2', 'u_off']) {
      await blocked(`${uid} קורא order_costs`, async () => {}, () => assertFails(fsOf(env, uid).doc(`orders/${o.orderId}/order_costs/main`).get()));
      await blocked(`${uid} קורא product_costs`, async () => {}, () => assertFails(fsOf(env, uid).doc('product_costs/pA').get()));
      await blocked(`${uid} רשימת product_costs`, async () => {}, () => assertFails(fsOf(env, uid).collection('product_costs').get()));
    }
    // תשובות הפונקציות של העובד לא כוללות עלות/רווח
    const cl = ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    const hist = ok(await call('getMyHistory', 'u_emp', {}), 'history');
    const cs = ok(await call('confirmStock', 'u_emp', { orderId: o.orderId }), 'charge');
    for (const [n, x] of [['claimOrder', cl], ['getMyHistory', hist], ['confirmStock', cs]]) {
      await outcome(`תשובת ${n} בלי עלות/רווח`, async () => assert.doesNotMatch(JSON.stringify(x), /cost|profit|עלות|רווח/i));
    }
    await blocked('עובד מקבל דוחות', async () => ok(await call('getReports', 'u_mgr', { report: 'sales', from: ilDate(Date.now() - 86400000), to: ilDate(Date.now()) }), 'mgr'),
      async () => assert.equal((await call('getReports', 'u_emp', { report: 'sales', from: ilDate(Date.now() - 86400000), to: ilDate(Date.now()) })).status, 'PERMISSION_DENIED'));
    env.b1 = o;
  });

  it('לקוח לא רואה חשבונית ולא הזמנה של לקוח אחר; תנאי קיום: כל לקוח רואה את שלו', async () => {
    const a = env.b1;
    const b = await buy(env, 'b2', [ITEM('pB', 1)]);
    ok(await call('claimOrder', 'u_emp', { orderId: b.orderId, estimatedDate: EST() }), 'claim b');
    ok(await call('confirmStock', 'u_emp', { orderId: b.orderId }), 'charge b');
    const ia = (await listOf(env, 'invoices', 'orderId', a.orderId))[0]; const ib = (await listOf(env, 'invoices', 'orderId', b.orderId))[0];
    assert.ok(ia && ib && a.customerUid !== b.customerUid);
    assert.equal((await storageGet(a.customerUid, ia.pdfPath)).status, 200);
    assert.equal((await storageGet(b.customerUid, ib.pdfPath)).status, 200);
    await assertSucceeds(fsOf(env, a.customerUid).doc('invoices/' + ia.id).get());
    await assertSucceeds(fsOf(env, a.customerUid).doc('orders/' + a.orderId).get());
    await blocked('לקוח א מוריד PDF של ב', async () => {}, async () => assert.equal((await storageGet(a.customerUid, ib.pdfPath)).status, 403));
    await blocked('לקוח ב מוריד PDF של א', async () => {}, async () => assert.equal((await storageGet(b.customerUid, ia.pdfPath)).status, 403));
    await blocked('לקוח א קורא מסמך חשבונית של ב', async () => {}, () => assertFails(fsOf(env, a.customerUid).doc('invoices/' + ib.id).get()));
    await blocked('לקוח א מחפש חשבוניות לפי buyerUid של ב', async () => {}, () => assertFails(fsOf(env, a.customerUid).collection('invoices').where('buyerUid', '==', b.customerUid).get()));
    await blocked('לקוח א קורא הזמנה של ב', async () => {}, () => assertFails(fsOf(env, a.customerUid).doc('orders/' + b.orderId).get()));
    await blocked('לקוח א קורא order_pricing של ב', () => assertSucceeds(fsOf(env, b.customerUid).doc(`orders/${b.orderId}/order_pricing/main`).get()), () => assertFails(fsOf(env, a.customerUid).doc(`orders/${b.orderId}/order_pricing/main`).get()));
    // אישור בשם אחר: הזמנה של לקוח ג' שממתינה לאישור (תחליף). א' עם הקישור שלו – נכשל; תנאי קיום: ג' עם הקישור שלו – מצליח
    const c = await buy(env, 'b2c', [ITEM('pA', 1)]);
    ok(await call('claimOrder', 'u_emp', { orderId: c.orderId, estimatedDate: EST() }), 'claim c');
    const ic = (await adminDb(env, async (db) => (await db.collection(`orders/${c.orderId}/order_items`).get()).docs.map((d) => d.id)))[0];
    ok(await call('markItem', 'u_emp', { orderId: c.orderId, itemId: ic, mark: 'missing' }), 'missing c');
    ok(await call('markItem', 'u_emp', { orderId: c.orderId, itemId: ic, mark: 'substitute', productId: 'pB', variantId: 'v1', packs: 1 }), 'sub c');
    assert.equal(ok(await call('confirmStock', 'u_emp', { orderId: c.orderId }), 'ask c').result, 'approval_requested');
    await blocked('לקוח א מאשר הזמנה של ג עם הקישור שלו', async () => {}, async () => assert.notEqual((await call('customerApprove', null, { orderId: c.orderId, amount: 50, accessToken: a.token })).status, 'OK'));
    assert.equal((await docOf(env, 'orders/' + c.orderId)).hold, 'awaiting_customer_approval', 'הניסיון של א לא שינה כלום');
    ok(await call('customerApprove', null, { orderId: c.orderId, amount: 50, accessToken: c.token }), 'תנאי קיום: ג מאשר את שלו');
    ok(await call('setVariantSoldOut', 'u_mgr', { productId: 'pA', variantId: 'v1', soldOut: false }), 'restock pA');
    // resendInvoice הוא פונקציית מנהל בלבד – תנאי הקיום: המנהל מצליח לשלוח שוב את החשבונית של ב
    await blocked('לקוח א מבקש שליחה חוזרת של חשבונית ב', async () => ok(await call('resendInvoice', 'u_mgr', { invoiceId: ib.id }), 'mgr resend'), async () => assert.notEqual((await call('resendInvoice', a.customerUid, { invoiceId: ib.id })).status, 'OK'));
  });

  it('אין חיוב כפול: 4 לחיצות "יש הכול" במקביל, ועוד אחת אחר כך = חיוב אחד, חשבונית אחת; אותה הודעת סליקה פעמיים – לא מחייבת שוב', async () => {
    const o = await buy(env, 'b3', [ITEM('pC', 1)]);
    ok(await call('claimOrder', 'u_emp', { orderId: o.orderId, estimatedDate: EST() }), 'claim');
    const rs = await Promise.all([1, 2, 3, 4].map(() => call('confirmStock', 'u_emp', { orderId: o.orderId })));
    const okCount = rs.filter((r) => r.status === 'OK' && r.result.result === 'charged').length;
    assert.ok(okCount >= 1, 'לפחות אחת הצליחה');
    const later = await call('confirmStock', 'u_emp2', { orderId: o.orderId });
    assert.notEqual(later.status, 'OK');
    const pays = await listOf(env, 'payments', 'orderId', o.orderId);
    const chargedDocs = pays.filter((p) => p.kind === 'charge' && p.status === 'charged');
    const frameDocs = pays.filter((p) => !p.kind);
    await outcome('מסגרת אחת בלבד', async () => assert.equal(frameDocs.length, 1));
    const invs = await listOf(env, 'invoices', 'orderId', o.orderId);
    await outcome('5 לחיצות = חיוב אחד', async () => assert.equal(chargedDocs.length, 1));
    await outcome('5 לחיצות = חשבונית אחת', async () => assert.equal(invs.length, 1));
    await outcome('chargedAmount = מחיר אחד', async () => assert.equal(ag((await pricingOf(env, o.orderId)).chargedAmount), ag(PRICES.pC)));
    const evs = (await eventsOf(env, o.orderId)).filter((e) => e.action === 'confirm_stock');
    await outcome('מעבר confirm_stock אחד ביומן', async () => assert.equal(evs.length, 1));
    // תשלום חוזר בדף הסליקה על הזמנה ששולמה
    const again = await payPage(o.orderId, o.token, 'approve');
    await outcome('תשלום שני בדף הסליקה', async () => assert.doesNotMatch(again.html, /התשלום אושר/));
    const after2 = await listOf(env, 'payments', 'orderId', o.orderId);
    await outcome('אחרי תשלום שני: עדיין מסגרת אחת ופעולת חיוב אחת', async () => assert.deepEqual([after2.filter((p) => !p.kind).length, after2.filter((p) => p.kind === 'charge').length], [1, 1]));
    note(`חיוב כפול: ${okCount} מ-4 לחיצות במקביל החזירו charged (השאר נדחו או החזירו את אותה תוצאה), מסמכי charged: ${chargedDocs.length}, חשבוניות: ${invs.length}`);
  });
});
