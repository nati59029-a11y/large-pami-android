'use strict';
// א7 (8.12.2026): גשר הסטטוס מהאפליקציה – הצד של האתר (functions/lib/appStatus.js, טריגר siteAppStatus).
// מקצה לקצה: הבקשה נבנית מ"הזמנת אפליקציה" מדומה בקוד של האפליקציה עצמה (firebase/functions/lib/site-st.js – want/next, טהור),
// נכתבת ל-app_status כמו שהאפליקציה כותבת, והגוף של הטריגר (onWrite) מופעל – פעמיים בכל צעד (הפעלה כפולה).
// נבדק: חוסר בליקוט ← חיוב מופחת פעם אחת (לעולם לא יותר מהמסגרת), חשבונית אחת, מייל אחד לכל שינוי, כל רצפי המעברים (כולל דילוגים וסדר הפוך),
// ביטול בכל שלב ← שחרור / זיכוי נכון ופעם אחת, שוטף, זיכוי מיתרה, כשלים קבועים (בלי חיוב, התראה אחת למנהל), חיוב שנכשל וניסיון חוזר, הפעלה מקבילה.
// סכומים בבדיקה – חשבון בכלי, באגורות.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const H = require('./helpers');

const APPST = require(path.resolve(H.ROOT, '..', 'functions', 'lib', 'site-st.js')); // הקוד של האפליקציה (טהור, בלי require)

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
  INP = { AS: require('../functions/lib/appStatus'), OF: require('../functions/lib/orderFlow'), OM: require('../functions/lib/orderMoney'), PM: require('../functions/lib/payMock'), db: () => H.siteDb() };
  return INP;
}

// קריאה לפונקציה דרך אמולטור הפונקציות (כמו 89-order-money.js) – לחסימה app-managed
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  let json = null; try { json = JSON.parse(await r.text()); } catch (e) { /* */ }
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: json && json.error && json.error.details ? json.error.details.reason : undefined, message: json && json.error && json.error.message };
}
// אוסף הבקשות בבדיקה (ראו appStatus._coll)
const AST = 'app_status_t';
const CONTACT = { name: 'דמו לקוחה', phone: '050-7654321', email: 'c_app@example.invalid' };
const PRICES = { pA: 100, pB: 50 };
async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore(); const b = db.batch();
    b.set(db.doc('customers/c_whl'), { type: 'customer_wholesale', name: 'דמו – סיטונאי', email: 'c_whl@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true });
    b.set(db.doc('wholesale_terms/c_whl'), { discountPercent: 0, paymentTerms: 'deferred', deferredDays: 30, active: true });
    for (const [id, price] of Object.entries(PRICES)) {
      b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, soldOutAll: false });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
    }
    b.set(db.doc('settings/public'), { siteMode: 'demo', payments: { amountPerInstallment: 300, maxInstallments: 6 }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, customerApproval: { timeoutHours: 24 }, payments: { authValidityHours: 168, retryTimeoutHours: 48 } });
    await b.commit();
  });
}
// הזמנה באתר במצב "התקבלה" (אחרי תשלום – מסגרת), כמו אחרי הגשר של א6. o: { id, kind, ship?, credit?, deferred?, status?, hold?, shipNull?, token? }
async function mkOrder(env, o) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore(); const b = db.batch();
    const fulfillment = o.kind === 'delivery' ? 'delivery' : 'pickup';
    const deferred = o.deferred === true;
    const priced = [{ itemId: 'i1', productId: 'pA', packs: 2 }, { itemId: 'i2', productId: 'pB', packs: 1 }].map((l) => ({ itemId: l.itemId, productId: l.productId, variantId: 'v1', packs: l.packs, unitPrice: PRICES[l.productId], lineTotal: PRICES[l.productId] * l.packs, priceSource: 'private' }));
    const sub = 250;
    const ship = o.shipNull ? null : (o.ship || 0);
    const total = sub + (ship || 0);
    const credit = o.credit || 0;
    const auth = deferred ? null : total - credit;
    b.set(db.doc('orders/' + o.id), Object.assign({
      orderNumber: 'A-' + o.id, customerUid: deferred ? 'c_whl' : null, customerType: deferred ? 'customer_wholesale' : 'customer_private', contact: CONTACT, status: o.status || 'received', hold: o.hold || null,
      fulfillment, address: null, earliestDate: '2026-12-20', estimatedDate: null, paymentTerms: deferred ? 'deferred' : 'card', createdAt: '2026-12-08T08:00:00.000Z', appOrdId: 'os' + o.id,
    }, deferred ? { paymentStatus: 'open', deferredDays: 30 } : {}, credit ? { creditUsed: credit } : {}));
    for (const l of priced) b.set(db.doc(`orders/${o.id}/order_items/${l.itemId}`), { productId: l.productId, variantId: 'v1', nameSnapshot: 'דמו – ' + l.productId, colorSnapshot: 'זהב', packs: l.packs, stockStatus: 'pending' });
    b.set(db.doc(`orders/${o.id}/order_pricing/main`), Object.assign({ vatPercent: 18, pricesIncludeVat: true, subtotal: sub, shippingFee: ship, shippingFeeSetBy: 'auto', total, installments: 1, maxInstallmentsAllowed: 1, authorizedAmount: auth, chargedAmount: null, items: priced }, credit ? { creditUsed: credit } : {}));
    if (auth) b.set(db.doc(`payments/${o.id}_mocka`), Object.assign({ orderId: o.id, provider: 'mock', providerTxId: 'mocka_' + o.id, idempotencyKey: 'mocka_' + o.id, status: 'authorized', authorizedAmount: auth, installments: 1, attempts: [], createdAt: new Date().toISOString() }, o.token ? { cardToken: 'mocktok_' + o.id } : {}));
    await b.commit();
  });
}
// "הזמנת אפליקציה" (ord) כמו שהגשר של א6 יוצר: שורת מוצר עם sid, שורות התאמה (adj). q: { i1, i2 } כמויות; total = סכום השורות
function ord(id, status, q, o) {
  o = o || {};
  const items = [];
  if (q.i1) items.push({ n: 'דמו – pA – זהב', qty: q.i1, price: 100, sid: 'i1', pid: 'x1' });
  if (q.i2) items.push({ n: 'דמו – pB – זהב', qty: q.i2, price: 50, sid: 'i2' });
  if (o.ship) items.push({ n: 'דמו משלוח', qty: 1, price: o.ship, adj: 'ship' });
  if (o.credit) items.push({ n: 'זיכוי', qty: 1, price: -o.credit, adj: 'cred' });
  const total = items.reduce((t, x) => t + Math.round(x.qty * x.price * 100), 0) / 100;
  return Object.assign({ src: 'site', site: { id, ship: o.ship ? 'ship' : 'pick' }, status, items, total }, o.pk ? { pk: { st: 'ok' } } : {}, status === 'cancel' ? { cancel: { reason: o.why || 'הלקוח ביקש' } } : {});
}

describe('א7 – גשר הסטטוס מהאפליקציה (צד האתר)', () => {
  let env, AS, PM, OM, db;
  // מייל קישור התשלום (יומן המיילים המקומי, MAIL_PROVIDER=log) – כמו paymentLinkToken ב-89-order-money.js
  const mailLog = () => { const f = path.join(require('node:os').tmpdir(), 'large-pami-mail.log'); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []; };
  let mark = 0; // שורות ביומן לפני הבדיקה (היומן משותף לכל ההרצות)
  const linkMails = (id) => mailLog().slice(mark).filter((l) => l.kind === 'payment_link' && String(l.text).includes('A-' + id + ' '));
  const linkToken = (id) => { const m = linkMails(id).pop(); const x = m && /[?&]r=([A-Za-z0-9_-]{43})/.exec(m.text); return x ? x[1] : null; };
  const docOf = async (p) => { const s = await db().doc(p).get(); return s.exists ? s.data() : null; };
  const status = async (id) => (await docOf('orders/' + id)).status;
  const events = async (id) => (await db().collection(`orders/${id}/order_events`).get()).docs.map((d) => d.data());
  const notes = async (id) => (await db().collection('notifications').where('orderId', '==', id).get()).docs.map((d) => d.data());
  const mails = async (id) => (await notes(id)).filter((n) => n.channel === 'email').map((n) => n.kind);
  const pays = async (id) => (await db().collection('payments').where('orderId', '==', id).get()).docs.map((d) => Object.assign({ id: d.id }, d.data()));
  const invs = async (id) => (await db().collection('invoices').where('orderId', '==', id).get()).docs.map((d) => d.data());
  // מה שהאפליקציה עושה (site-st.js sync): next(prev, want(ord)) ← app_status. ואז הטריגר – פעמיים
  async function push(id, o) {
    const ref = db().doc(AST + '/' + id);
    const s = await ref.get();
    const prev = s.exists ? s.data() : null;
    const nx = APPST.next(prev, APPST.want(o));
    if (!nx) return { wrote: false };
    const keep = prev && prev.res !== undefined ? { res: prev.res } : {};
    if (prev && prev.poke !== undefined) keep.poke = prev.poke;
    const aft = Object.assign({ oid: id, ord: 'os' + id, at: Date.now() }, nx, keep);
    await ref.set(aft);
    const r1 = await AS.onWrite(id, prev, aft);
    const r2 = await AS.onWrite(id, prev, aft); // הפעלה כפולה של אותו אירוע
    const now = (await ref.get()).data();
    const r3 = await AS.onWrite(id, aft, now); // הכתיבה של res עצמה – בלי ריצה
    assert.equal(r3.skip, 'same');
    return { wrote: true, r1, r2, res: now.res };
  }
  async function poke(id) {
    const ref = db().doc(AST + '/' + id);
    const prev = (await ref.get()).data();
    const aft = Object.assign({}, prev, { poke: (prev.poke || 0) + 1 });
    await ref.set(aft);
    await AS.onWrite(id, prev, aft);
    return (await ref.get()).data().res;
  }

  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
    ({ AS, PM, OM, db } = inProcess());
    AS._coll.name = AST; // לא app_status: הטריגר האמיתי באמולטור (תהליך אחר, מצב mock אחר) לא ירוץ במקביל
  });
  beforeEach(async () => { await seed(env); inProcess().OF.clock._set(); PM._mock.reset(); mark = mailLog().length; });
  after(async () => {
    AS._coll.name = 'app_status';
    inProcess().OF.clock._set();
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  it('חישוב האפליקציה (want/next): עולה בלבד, דילוגים, הסכום ננעל בסיום הליקוט, ביטול סופי, הפעלה כפולה לא כותבת', () => {
    const id = 'asPure0001';
    assert.equal(APPST.want(ord(id, 'new', { i1: 2, i2: 1 })), null, '"חדשה" – אין מה לשלוח');
    assert.equal(APPST.want(Object.assign(ord(id, 'work', { i1: 2 }), { src: 'staff' })), null, 'הזמנה רגילה');
    const p1 = APPST.next(null, APPST.want(ord(id, 'work', { i1: 2, i2: 1 })));
    assert.deepEqual([p1.st, p1.due, p1.q, p1.v], ['packing', 25000, { i1: 2, i2: 1 }, 1]);
    assert.equal(APPST.next(p1, APPST.want(ord(id, 'work', { i1: 2, i2: 1 }))), null, 'אותו מצב – לא נכתב');
    assert.equal(APPST.next(p1, APPST.want(ord(id, 'new', { i1: 2, i2: 1 }))), null, 'חזרה ל"חדשה" – לא מחזירה את האתר');
    const p2 = APPST.next(p1, APPST.want(ord(id, 'work', { i1: 1, i2: 1 }, { pk: true })));
    assert.deepEqual([p2.st, p2.due, p2.q, p2.v], ['ready', 15000, { i1: 1, i2: 1 }, 2]);
    const p3 = APPST.next(p2, APPST.want(ord(id, 'out', { i1: 1 })));
    assert.deepEqual([p3.st, p3.due, p3.q], ['out', 15000, { i1: 1, i2: 1 }], 'אחרי סיום הליקוט הסכום והשורות לא משתנים');
    const d = APPST.next(null, APPST.want(ord(id, 'done', { i1: 2, i2: 1 })));
    assert.equal(d.st, 'done', 'דילוג ישר ל"הושלם"');
    assert.equal(APPST.next(d, APPST.want(ord(id, 'work', { i1: 2, i2: 1 }))), null, 'סדר הפוך (אירוע ישן) – לא חוזר אחורה');
    const c = APPST.next(p3, APPST.want(ord(id, 'cancel', { i1: 1 }, { why: 'בדיקה' })));
    assert.deepEqual([c.st, c.why, c.due], ['cancel', 'בדיקה', 15000]);
    assert.equal(APPST.next(c, APPST.want(ord(id, 'done', { i1: 1 }))), null, 'ביטול – סופי');
    assert.equal(APPST.want(Object.assign(ord(id, 'work', { i1: 2 }), { items: [{ n: 'x', qty: 1, price: 1 }] })).miss, 1, 'שורה בלי sid');
    assert.equal(APPST.sigOf(Object.assign({}, p2, { res: { ok: true } })), APPST.sigOf(p2), 'res לא חלק מהבקשה');
    assert.equal(AS.sigOf(p2), APPST.sigOf(p2), 'אותה חתימה בשני הצדדים');
  });

  it('מקצה לקצה (משלוח): בטיפול ← ליקוט עם חוסר ← יצא ← הושלם: חיוב אחד של הסכום המופחת, חשבונית אחת, מייל אחד לכל שינוי, delivered', async () => {
    const id = 'asDeliv001';
    await mkOrder(env, { id, kind: 'delivery', ship: 20 });
    let r = await push(id, ord(id, 'work', { i1: 2, i2: 1 }, { ship: 20 }));
    assert.deepEqual([r.res.ok, r.r1.did, r.r2.did], [true, ['app_packing'], []]);
    assert.equal(await status(id), 'packing');
    // חוסר: מ-pA יש רק 1 (במקום 2). הסכום באפליקציה: 100 + 50 + 20 = 170
    r = await push(id, ord(id, 'work', { i1: 1, i2: 1 }, { ship: 20, pk: true }));
    assert.deepEqual([r.res.ok, r.r1.did, r.r2.did], [true, ['app_ready'], []], JSON.stringify(r.res));
    assert.equal(await status(id), 'ready');
    const pr = await docOf(`orders/${id}/order_pricing/main`);
    assert.deepEqual([pr.total, pr.subtotal, pr.items.find((x) => x.itemId === 'i1').packs, pr.chargedAmount], [170, 150, 1, 170]);
    assert.equal((await docOf(`orders/${id}/order_items/i1`)).packs, 1);
    assert.deepEqual(PM._mock.calls('capture').map((c) => c.amount), [17000], 'חיוב אחד, 170 ₪ (לא 270)');
    const inv1 = await invs(id);
    assert.equal(inv1.length, 1); assert.equal(inv1[0].docType, 'tax_invoice_receipt'); assert.equal(inv1[0].total, 170);
    r = await push(id, ord(id, 'out', { i1: 1, i2: 1 }, { ship: 20, pk: true }));
    assert.deepEqual(r.r1.did, ['app_out']); assert.equal(await status(id), 'out_for_delivery');
    r = await push(id, ord(id, 'done', { i1: 1, i2: 1 }, { ship: 20, pk: true }));
    assert.deepEqual(r.r1.did, ['app_delivered']); assert.equal(await status(id), 'delivered');
    // שוב "הושלם" (כתיבה נוספת להזמנה באפליקציה) – לא נכתב כלום
    assert.equal((await push(id, ord(id, 'done', { i1: 1, i2: 1 }, { ship: 20, pk: true }))).wrote, false);
    const ev = (await events(id)).map((e) => e.action);
    for (const a of ['app_packing', 'app_ready', 'app_out', 'app_delivered']) assert.equal(ev.filter((x) => x === a).length, 1, a);
    // מייל: באריזה – אין; מוכנה (משלוח) – אין; בדרך אליכם – אחד; נמסרה (כרטיס) – אין. אף סוג לא פעמיים
    const m = (await mails(id)).filter((k) => /^status_/.test(k));
    assert.deepEqual(m, ['status_out_for_delivery']);
    assert.equal(PM._mock.calls('capture').length, 1); assert.equal((await invs(id)).length, 1);
    assert.ok((await events(id)).every((e) => Object.values(e.data || {}).every((v) => typeof v !== 'number')), 'אין סכומים ביומן ההזמנה');
  });

  it('איסוף: דילוג מ"התקבלה" ישר ל"הושלם" – בטיפול + מוכנה (חיוב מלא) + הושלמה; מייל "מוכנה לאיסוף" אחד ומייל "נאספה, תודה" אחד (החלטה 11)', async () => {
    const id = 'asPick0001';
    await mkOrder(env, { id, kind: 'pickup' });
    const r = await push(id, ord(id, 'done', { i1: 2, i2: 1 }));
    assert.deepEqual(r.r1.did, ['app_packing', 'app_ready', 'app_completed'], JSON.stringify(r.res));
    assert.equal(await status(id), 'completed');
    assert.deepEqual(PM._mock.calls('capture').map((c) => c.amount), [25000]);
    assert.deepEqual((await mails(id)).filter((k) => /^status_/.test(k)).sort(), ['status_completed', 'status_ready']);
    // החלטה 11: "נאספה" – פעם אחת, גם אחרי "נסה שוב" והפעלה כפולה; בתור המיילים (notifications, channel email)
    await poke(id);
    assert.equal((await mails(id)).filter((k) => k === 'status_completed').length, 1);
    const cm = (await notes(id)).find((n) => n.channel === 'email' && n.kind === 'status_completed');
    assert.deepEqual([cm.template, cm.vars.orderNumber], ['status_completed', 'A-' + id]);
    // "יצא" באיסוף – נשאר "מוכנה" (אין "בדרך אליכם")
    const id2 = 'asPick0002';
    await mkOrder(env, { id: id2, kind: 'pickup' });
    const r2 = await push(id2, ord(id2, 'out', { i1: 2, i2: 1 }));
    assert.deepEqual(r2.r1.did, ['app_packing', 'app_ready']); assert.equal(await status(id2), 'ready');
  });

  it('הפעלה מקבילה (3 בבת אחת): חיוב אחד, חשבונית אחת, מעבר אחד', async () => {
    const id = 'asPara0001';
    await mkOrder(env, { id, kind: 'pickup' });
    const w = Object.assign({ oid: id, ord: 'os' + id, at: 1 }, APPST.next(null, APPST.want(ord(id, 'work', { i1: 2, i2: 1 }, { pk: true }))));
    await db().doc(AST + '/' + id).set(w);
    const rs = await Promise.allSettled([AS.apply(id), AS.apply(id), AS.apply(id)]);
    // מי שנתקל בחיוב שמתבצע עכשיו – נזרק (aborted) והטריגר מנסה שוב; ניסיון נוסף לא עושה כלום
    for (const x of rs) if (x.status === 'rejected') assert.equal(x.reason.code, 'aborted', String(x.reason));
    await AS.apply(id);
    assert.equal(await status(id), 'ready');
    assert.equal((await pays(id)).filter((p) => p.kind === 'charge').length, 1);
    assert.equal((await pays(id)).find((p) => p.kind === 'charge').chargedAmount, 250);
    assert.equal((await invs(id)).length, 1);
    assert.equal((await events(id)).filter((e) => e.action === 'app_ready').length, 1);
  });

  it('ביטול בכל שלב: לפני חיוב – שחרור מסגרת; אחרי חיוב – זיכוי מלא; הושלמה – זיכוי בלי שינוי סטטוס; פעם אחת בלבד', async () => {
    const cases = [
      ['asCanc0001', 'delivery', null, 'release'], ['asCanc0002', 'delivery', 'work', 'release'], ['asCanc0003', 'delivery', 'ready', 'refund'],
      ['asCanc0004', 'delivery', 'out', 'refund'], ['asCanc0005', 'delivery', 'done', 'refund'], ['asCanc0006', 'pickup', 'done', 'refund-completed'],
    ];
    for (const [id, kind, upto, exp] of cases) {
      PM._mock.reset();
      await mkOrder(env, { id, kind, ship: kind === 'delivery' ? 20 : 0 });
      const o = (st, pk) => ord(id, st, { i1: 1, i2: 1 }, { ship: kind === 'delivery' ? 20 : 0, pk });
      if (upto === 'work') await push(id, o('work'));
      if (upto === 'ready') await push(id, o('work', true));
      if (upto === 'out') { await push(id, o('work', true)); await push(id, o('out', true)); }
      if (upto === 'done') { await push(id, o('work', true)); await push(id, o('done', true)); }
      const before = await status(id);
      const r = await push(id, Object.assign(o('cancel', true), { cancel: { reason: 'הלקוח ביקש' } }));
      assert.equal(r.res.ok, true, id + ' ' + JSON.stringify(r.res));
      const P = await pays(id);
      if (exp === 'release') {
        assert.equal(PM._mock.calls('release').length, 1, id); assert.equal(PM._mock.calls('refund').length, 0, id);
        assert.equal(P.find((p) => p.id === id + '_mocka').status, 'released');
      } else {
        const charged = kind === 'delivery' ? 17000 : 15000;
        assert.deepEqual(PM._mock.calls('refund').map((c) => c.amount), [charged], id);
      }
      if (exp === 'refund-completed') assert.equal(await status(id), 'completed', 'הושלמה – זיכוי בלי שינוי סטטוס');
      else { assert.equal(await status(id), 'cancelled', id + ' מ-' + before); assert.equal((await mails(id)).filter((k) => k === 'status_cancelled').length, 1, id); }
      const o2 = await docOf('orders/' + id);
      if (exp !== 'refund-completed') assert.match(o2.cancelReason || '', /manager_decision/);
      // שוב (poke) – לא משחרר / מזכה פעמיים
      const res2 = await poke(id);
      assert.equal(res2.ok, true);
      assert.equal(PM._mock.calls('refund').length + PM._mock.calls('release').length, 1, id + ': פעם אחת');
      assert.equal(JSON.stringify(await pays(id)).match(/"kind":"(cancel|refund)"/g).length, 1, id);
    }
  });

  it('שוטף (סיטונאי): בלי חיוב; החשבונית במסירה (onDeferredDelivered) – אחת', async () => {
    const id = 'asDefr0001';
    await mkOrder(env, { id, kind: 'delivery', deferred: true, ship: 20 });
    let r = await push(id, ord(id, 'work', { i1: 1, i2: 1 }, { ship: 20, pk: true }));
    assert.deepEqual(r.r1.did, ['app_packing', 'app_ready'], JSON.stringify(r.res));
    assert.equal(PM._mock.calls().length, 0);
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).total, 170);
    r = await push(id, ord(id, 'done', { i1: 1, i2: 1 }, { ship: 20, pk: true }));
    assert.deepEqual(r.r1.did, ['app_out', 'app_delivered']);
    const I = await invs(id);
    assert.equal(I.length, 1); assert.equal(I[0].docType, 'tax_invoice'); assert.equal(I[0].total, 170);
  });

  it('זיכוי מיתרה: האפליקציה מורידה את הזיכוי מהסכום – האתר מחייב בכרטיס רק את ההפרש אחרי החוסר', async () => {
    const id = 'asCred0001';
    await mkOrder(env, { id, kind: 'pickup', credit: 50 }); // 250, זיכוי 50 ← מסגרת 200
    // חוסר: pB ירד. אפליקציה: 200 − 50 = 150
    const r = await push(id, ord(id, 'work', { i1: 2 }, { credit: 50, pk: true }));
    assert.equal(r.res.ok, true, JSON.stringify(r.res));
    assert.deepEqual(PM._mock.calls('capture').map((c) => c.amount), [15000]);
    const pr = await docOf(`orders/${id}/order_pricing/main`);
    assert.deepEqual([pr.total, pr.items.find((x) => x.itemId === 'i2').removed], [200, true]);
  });

  it('כשלים קבועים: סכום לא תואם / יותר ממה ששולם / בלי מיפוי / ממתינה / בלי מחיר משלוח – בלי חיוב ובלי מעבר, התראה אחת למנהל', async () => {
    const bad = async (id, mk, o, err) => {
      PM._mock.reset();
      await mkOrder(env, mk);
      const r = await push(id, o);
      assert.deepEqual([r.res.ok, r.res.err], [false, err], id + ' ' + JSON.stringify(r.res));
      assert.ok(r.res.he && !/[a-z_]{6}/.test(r.res.he.replace(/\(.*\)/, '')), 'הודעה בעברית');
      assert.equal(PM._mock.calls('capture').length, 0, id);
      assert.notEqual(await status(id), 'ready');
      assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1, id);
      const again = await poke(id); // אותה סיבה – בלי התראה נוספת
      assert.equal(again.err, err);
      assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1, id);
    };
    await bad('asBadA0001', { id: 'asBadA0001', kind: 'pickup' }, Object.assign(ord('asBadA0001', 'work', { i1: 2, i2: 1 }, { pk: true }), { total: 240 }), 'amount-mismatch');
    await bad('asBadB0001', { id: 'asBadB0001', kind: 'pickup' }, ord('asBadB0001', 'work', { i1: 3, i2: 1 }, { pk: true }), 'more-than-paid');
    await bad('asBadC0001', { id: 'asBadC0001', kind: 'pickup' }, Object.assign(ord('asBadC0001', 'work', { i1: 2 }, { pk: true }), { items: [{ n: 'x', qty: 2, price: 100 }, { n: 'y', qty: 1, price: 50 }] }), 'no-map');
    await bad('asBadD0001', { id: 'asBadD0001', kind: 'pickup', status: 'stock_check', hold: 'awaiting_customer_approval' }, ord('asBadD0001', 'work', { i1: 2, i2: 1 }, { pk: true }), 'on-hold');
    await bad('asBadE0001', { id: 'asBadE0001', kind: 'delivery', shipNull: true }, ord('asBadE0001', 'work', { i1: 2, i2: 1 }, { pk: true }), 'shipping-fee-missing');
  });

  it('החלטה 10: חיוב שנכשל ← קישור תשלום ללקוח (פעם אחת) + התראה אחת למנהל; "נסה שוב" לפני התשלום – בלי חיוב ובלי קישור נוסף; תשלום בקישור ← "מוכנה" + חשבונית, בלי חיוב כפול', async () => {
    const id = 'asFail0001';
    await mkOrder(env, { id, kind: 'pickup' });
    PM._mock.force('capture', 'failed', 'declined'); PM._mock.force('capture', 'failed', 'declined');
    const r = await push(id, ord(id, 'work', { i1: 2, i2: 1 }, { pk: true }));
    assert.deepEqual([r.res.ok, r.res.err], [false, 'payment-link-sent'], JSON.stringify(r.res));
    assert.match(r.res.he, /קישור תשלום/);
    assert.equal(PM._mock.calls('capture').length, 1, 'ההפעלה הכפולה לא ניסתה לחייב שוב');
    const o = await docOf('orders/' + id);
    assert.deepEqual([o.status, o.hold, o.paymentRetry.sentCount], ['packing', 'payment_retry', 1]);
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).paymentRetryAmount, 250);
    assert.equal((await pays(id)).find((p) => p.kind === 'charge').chargedAmount, 0);
    assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1);
    assert.equal(linkMails(id).length, 1, 'מייל קישור אחד');
    // "נסה שוב" / הפעלה חוזרת לפני התשלום: אותה שגיאה, בלי חיוב, בלי קישור נוסף ובלי התראה נוספת
    const again = await poke(id);
    assert.equal(again.err, 'payment-link-sent');
    assert.equal(PM._mock.calls('capture').length, 1);
    assert.equal((await docOf('orders/' + id)).paymentRetry.sentCount, 1);
    assert.equal(linkMails(id).length, 1);
    assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1);
    // שליחה חוזרת של הקישור – מנהל בלבד (עובד נחסם); הקישור הקודם מפסיק לעבוד
    const rq = (uid, data) => ({ auth: { uid, token: { email: uid + '@example.invalid' } }, data });
    const old = linkToken(id);
    await assert.rejects(OM.sendPaymentLink(rq('u_emp', { orderId: id })), (e) => e.details && e.details.reason === 'manager-only');
    const rs = await OM.sendPaymentLink(rq('u_mgr', { orderId: id }));
    assert.deepEqual([rs.sent, rs.amount], [true, 250]);
    assert.equal(linkMails(id).length, 2);
    assert.equal((await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token: old, amount: 25000, providerTxId: 'mockl_old_' + id, ts: Date.now() })).error, 'not-awaiting-payment', 'קישור ישן');
    // סכום שונה מהיתרה – נדחה (לא מקבלים תשלום חלקי/עודף)
    const token = linkToken(id);
    assert.ok(token);
    assert.equal((await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token, amount: 24000, providerTxId: 'mockl_bad_' + id, ts: Date.now() })).error, 'amount-mismatch');
    // הלקוח משלם בקישור ← ממשיכים לבד: "מוכנה" + חשבונית אחת, בלי פנייה נוספת לספק
    const paid = await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token, amount: 25000, providerTxId: 'mockl_test_' + id, ts: Date.now() });
    assert.equal(paid.paid, true);
    assert.equal(await status(id), 'ready');
    assert.equal((await pays(id)).filter((p) => p.kind === 'charge').reduce((t, p) => t + (p.chargedAmount || 0), 0), 250, 'סה"כ חויב 250 – פעם אחת');
    assert.equal((await invs(id)).length, 1);
    assert.equal(PM._mock.calls('capture').length, 1);
    // ניסיון חוזר מאוחר / הודעה כפולה מהספק – בלי חיוב נוסף
    const late = await poke(id);
    assert.equal(late.ok, true, JSON.stringify(late));
    assert.equal((await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token, amount: 25000, providerTxId: 'mockl_test_' + id, ts: Date.now() })).duplicate, true);
    assert.equal((await pays(id)).filter((p) => p.kind === 'charge').reduce((t, p) => t + (p.chargedAmount || 0), 0), 250);
    assert.equal(PM._mock.calls('capture').length + PM._mock.calls('chargeToken').length, 1);
    assert.equal((await invs(id)).length, 1);
  });

  it('החלטה 12: משלוח במחיר ידני – נעצרת; עובד / הזמנה רגילה / משלוח מהקופה נחסמים; מנהל קובע משלוח ← הסכום החדש נשלח ← חיוב (עד המסגרת) + קישור ליתרה; סכום שגוי – בלי חיוב', async () => {
    const SO = require('../functions/lib/staffOrders');
    const rq = (uid, data) => ({ auth: { uid, token: { email: uid + '@example.invalid' } }, data });
    const code = async (p) => { try { await p; return 'ok'; } catch (e) { return (e.details && e.details.reason) || e.code; } };
    const id = 'asShip0001';
    await mkOrder(env, { id, kind: 'delivery', shipNull: true });
    const r = await push(id, ord(id, 'work', { i1: 2, i2: 1 }, { pk: true }));
    assert.equal(r.res.err, 'shipping-fee-missing');
    assert.equal(await code(SO.setOrderPricing(rq('u_emp', { orderId: id, shippingFee: 30 }))), 'manager-only');
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: id, total: 200, recalcShipping: false }))), 'app-managed', 'שאר שינויי המחיר עדיין חסומים');
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: -5 }))), 'invalid-fields');
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 30, total: 1 }))), 'unknown-field');
    await mkOrder(env, { id: 'asShip0009', kind: 'delivery', shipNull: true });
    await db().doc('orders/asShip0009').update({ appOrdId: null });
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: 'asShip0009', shippingFee: 30 }))), 'not-app-order');
    await mkOrder(env, { id: 'asShip0008', kind: 'delivery', ship: 20 });
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: 'asShip0008', shippingFee: 30 }))), 'shipping-not-manual', 'משלוח שנקבע ושולם בקופה – לא משתנה');
    await mkOrder(env, { id: 'asShip0007', kind: 'pickup', shipNull: true });
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: 'asShip0007', shippingFee: 30 }))), 'wrong-fulfillment');
    // מנהל קובע 30 ₪
    const set = await SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 30 }));
    assert.deepEqual([set.changed, set.shippingFee, set.total], [true, 30, 280]);
    const pr = await docOf(`orders/${id}/order_pricing/main`);
    assert.deepEqual([pr.shippingFee, pr.total, pr.shippingFeeSetBy], [30, 280, 'u_mgr']);
    const od = await docOf('orders/' + id);
    assert.ok(od.appShipAt, 'סימן לגשר');
    assert.ok(!('total' in od) && !('shippingFee' in od), 'אין סכומים ב-orders');
    assert.equal((await SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 30 }))).changed, false, 'אותו מחיר – בלי שינוי');
    // האפליקציה מעדכנת את שורת המשלוח (site-ord.js siteShip) ← הסכום החדש נשלח למרות סיום הליקוט (הנעילה נפתחת אחרי shipping-fee-missing)
    const r2 = await push(id, ord(id, 'work', { i1: 2, i2: 1 }, { pk: true, ship: 30 }));
    assert.equal(r2.wrote, true);
    // 280 > מסגרת 250, אין אסימון: חויב 250 מהמסגרת, ועל 30 – קישור תשלום (החלטה 10)
    assert.deepEqual([r2.res.ok, r2.res.err], [false, 'payment-link-sent'], JSON.stringify(r2.res));
    assert.deepEqual(PM._mock.calls('capture').map((c) => c.amount), [25000]);
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).paymentRetryAmount, 30);
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 10 }))), 'payment-in-progress', 'אחרי שהחיוב התחיל – אין שינוי');
    const paid = await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token: linkToken(id), amount: 3000, providerTxId: 'mockl_ship_' + id, ts: Date.now() });
    assert.equal(paid.paid, true);
    assert.equal(await status(id), 'ready');
    assert.equal((await pays(id)).filter((p) => p.kind === 'charge').reduce((t, p) => t + (p.chargedAmount || 0), 0), 280);
    assert.equal((await invs(id)).length, 1);
    assert.equal(await code(SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 10 }))), 'not-editable');
    // סכום שגוי מהאפליקציה (משלוח 40 במקום 30) – amount-mismatch, בלי חיוב
    PM._mock.reset();
    const id2 = 'asShip0002';
    await mkOrder(env, { id: id2, kind: 'delivery', shipNull: true });
    await push(id2, ord(id2, 'work', { i1: 2, i2: 1 }, { pk: true }));
    await SO.setOrderPricing(rq('u_mgr', { orderId: id2, shippingFee: 30 }));
    const r3 = await push(id2, ord(id2, 'work', { i1: 2, i2: 1 }, { pk: true, ship: 40 }));
    assert.equal(r3.res.err, 'amount-mismatch');
    assert.equal(PM._mock.calls('capture').length, 0);
    assert.equal(await status(id2), 'packing');
  });
  it('החלטה 12 (סבב 2): יש אסימון כרטיס – מעל מה שהלקוח אישר (250) לא מחויב באסימון; ההפרש (30) רק בקישור תשלום. מסגרת שפגה – האסימון רק עד 250', async () => {
    const SO = require('../functions/lib/staffOrders');
    const rq = (uid, data) => ({ auth: { uid, token: { email: uid + '@example.invalid' } }, data });
    const run = async (id) => {
      await mkOrder(env, { id, kind: 'delivery', shipNull: true, token: true });
      assert.equal((await push(id, ord(id, 'work', { i1: 2, i2: 1 }, { pk: true }))).res.err, 'shipping-fee-missing');
      await SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 30 }));
      const pr = await docOf(`orders/${id}/order_pricing/main`);
      assert.deepEqual([pr.total, pr.appApprovedTotal], [280, 250], 'הסכום שאושר בקופה נשמר');
      await SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 40 }));
      await SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 30 }));
      assert.equal((await docOf(`orders/${id}/order_pricing/main`)).appApprovedTotal, 250, 'שינוי חוזר לא מגדיל את מה שאושר');
      return push(id, ord(id, 'work', { i1: 2, i2: 1 }, { pk: true, ship: 30 }));
    };
    // מסגרת תקפה: 250 מהמסגרת, אסימון – 0, קישור על 30
    const id = 'asTok00001';
    const r = await run(id);
    assert.deepEqual([r.res.ok, r.res.err], [false, 'payment-link-sent'], JSON.stringify(r.res));
    assert.deepEqual(PM._mock.calls('capture').map((c) => c.amount), [25000]);
    assert.equal(PM._mock.calls('chargeToken').length, 0, 'אין חיוב באסימון מעל מה שאושר');
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).paymentRetryAmount, 30);
    assert.equal(linkMails(id).length, 1);
    assert.equal((await pays(id)).find((p) => p.kind === 'charge').reason, 'over-approved');
    const paid = await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token: linkToken(id), amount: 3000, providerTxId: 'mockl_tok_' + id, ts: Date.now() });
    assert.equal(paid.paid, true);
    assert.equal(await status(id), 'ready');
    assert.equal((await pays(id)).filter((p) => p.kind === 'charge').reduce((t, p) => t + (p.chargedAmount || 0), 0), 280);
    assert.equal(PM._mock.calls('chargeToken').length, 0);
    // מסגרת שפגה: האסימון מחייב רק עד 250 (מה שאושר), ועל 30 – קישור
    PM._mock.reset();
    const id2 = 'asTok00002';
    PM._mock.force('capture', 'expired', 'authorization-expired');
    const r2 = await run(id2);
    assert.equal(r2.res.err, 'payment-link-sent', JSON.stringify(r2.res));
    assert.deepEqual(PM._mock.calls('chargeToken').map((c) => c.amount), [25000]);
    assert.equal((await docOf(`orders/${id2}/order_pricing/main`)).paymentRetryAmount, 30);
  });

  it('החלטה 12 (סבב 3): זיכוי + חוסר + אסימון – התקרה היא מה שאושר בכרטיס בקופה (50), לא גדלה בגלל החוסר; 30 ₪ רק בקישור', async () => {
    const SO = require('../functions/lib/staffOrders');
    const rq = (uid, data) => ({ auth: { uid, token: { email: uid + '@example.invalid' } }, data });
    const id = 'asTokCr001';
    // בקופה: 250 ₪, זיכוי 200 ← מסגרת בכרטיס 50 ₪, ויש אסימון
    await mkOrder(env, { id, kind: 'delivery', shipNull: true, token: true, credit: 200 });
    assert.equal((await push(id, ord(id, 'work', { i1: 1 }, { pk: true, credit: 100 }))).res.err, 'shipping-fee-missing');
    await SO.setOrderPricing(rq('u_mgr', { orderId: id, shippingFee: 80 }));
    const pr = await docOf(`orders/${id}/order_pricing/main`);
    assert.deepEqual([pr.appApprovedTotal, pr.appApprovedDue], [250, 50], 'מה שאושר בכרטיס – נשמר פעם אחת');
    // חוסר: המוצרים ירדו ל-100 (הזיכוי שחל – 100), משלוח 80 ← לתשלום 80. אושר בכרטיס 50 ← 50 מהמסגרת, 30 בקישור, 0 באסימון
    const r = await push(id, ord(id, 'work', { i1: 1 }, { pk: true, ship: 80, credit: 100 }));
    assert.deepEqual([r.res.ok, r.res.err], [false, 'payment-link-sent'], JSON.stringify(r.res));
    assert.deepEqual(PM._mock.calls('capture').map((c) => c.amount), [5000]);
    assert.equal(PM._mock.calls('chargeToken').length, 0, 'אין חיוב באסימון מעל מה שאושר בכרטיס');
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).paymentRetryAmount, 30);
    assert.equal(linkMails(id).length, 1);
    const paid = await OM.handleRetryPayment({ provider: 'mock', event: 'retry_charged', orderId: id, token: linkToken(id), amount: 3000, providerTxId: 'mockl_cr_' + id, ts: Date.now() });
    assert.equal(paid.paid, true);
    assert.equal(await status(id), 'ready');
    assert.equal((await pays(id)).filter((p) => p.kind === 'charge').reduce((t, p) => t + (p.chargedAmount || 0), 0), 80);
  });

  it('סבב 2: שתי ריצות מקבילות שהחיוב שלהן נכשל – מייל קישור אחד והתראה אחת למנהל', async () => {
    const id = 'asRace0001';
    await mkOrder(env, { id, kind: 'pickup' });
    PM._mock.force('capture', 'failed', 'declined'); PM._mock.force('capture', 'failed', 'declined');
    const w = Object.assign({ oid: id, ord: 'os' + id, at: 1 }, APPST.next(null, APPST.want(ord(id, 'work', { i1: 2, i2: 1 }, { pk: true }))));
    await db().doc(AST + '/' + id).set(w);
    // הריצה הראשונה עד אחרי החיוב שנכשל; השנייה נכנסת בחלון שלפני startPaymentRetry (הקישור) – כמו שתי הפעלות של הטריגר
    const orig = OM.startPaymentRetry;
    let second = null;
    OM.startPaymentRetry = async (...a) => {
      if (!second) {
        second = AS.apply(id).catch((e) => e);
        await second;
      }
      return orig(...a);
    };
    try { await AS.apply(id); } finally { OM.startPaymentRetry = orig; }
    assert.equal(linkMails(id).length, 1, 'מייל קישור אחד');
    assert.equal((await docOf('orders/' + id)).paymentRetry.sentCount, 1);
    assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1, 'התראה אחת');
    assert.equal((await pays(id)).find((p) => p.kind === 'charge').chargedAmount, 0, 'לא חויב כלום');
  });

  it('סבב 1: כבר חויב באתר לפני סיום הליקוט – חוסר ← charged-before-pick (בלי חיוב, בלי "מוכנה", התראה אחת "נדרש זיכוי חלקי"); בלי חוסר ← "מוכנה" בלי חיוב נוסף', async () => {
    const charged = async (id) => {
      await mkOrder(env, { id, kind: 'delivery', ship: 20 });
      await db().doc(`payments/${id}_charge_pre`).set({ orderId: id, kind: 'charge', provider: 'mock', status: 'charged', chargedAmount: 270, amount: 270, createdAt: '2026-12-08T09:00:00.000Z', updatedAt: '2026-12-08T09:00:00.000Z' });
      await db().doc('orders/' + id).update({ status: 'awaiting_packing' });
      await db().doc(`orders/${id}/order_pricing/main`).update({ chargedAmount: 270, chargedAt: '2026-12-08T09:00:00.000Z' });
    };
    const id = 'asPre00001';
    await charged(id);
    PM._mock.reset();
    const r = await push(id, ord(id, 'work', { i1: 1, i2: 1 }, { ship: 20, pk: true }));
    assert.deepEqual([r.res.ok, r.res.err], [false, 'charged-before-pick'], JSON.stringify(r.res));
    assert.match(r.res.he, /זיכוי חלקי/);
    assert.equal(await status(id), 'packing', 'בטיפול – כן; מוכנה – לא');
    assert.equal(PM._mock.calls('capture').length, 0);
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).total, 270, 'השורות באתר לא השתנו');
    assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1);
    assert.equal((await poke(id)).err, 'charged-before-pick');
    assert.equal((await notes(id)).filter((n) => n.kind === 'app_sync_failed').length, 1, 'אותה סיבה – בלי התראה נוספת');
    assert.equal((await invs(id)).length, 0);
    // סכום שונה בלי חוסר (למשל הנחה באפליקציה) – אותו דבר
    const id3 = 'asPre00003';
    await charged(id3);
    const r3 = await push(id3, Object.assign(ord(id3, 'work', { i1: 2, i2: 1 }, { ship: 20, pk: true }), { total: 260 }));
    assert.equal(r3.res.err, 'charged-before-pick');
    // בלי חוסר – ממשיכים: "מוכנה", בלי חיוב נוסף, חשבונית אחת
    const id2 = 'asPre00002';
    await charged(id2);
    PM._mock.reset();
    const r2 = await push(id2, ord(id2, 'work', { i1: 2, i2: 1 }, { ship: 20, pk: true }));
    assert.equal(r2.res.ok, true, JSON.stringify(r2.res));
    assert.equal(await status(id2), 'ready');
    assert.equal(PM._mock.calls('capture').length, 0);
    assert.equal((await invs(id2)).length, 1);
  });

  it('סבב 1: הזמנה בתור האפליקציה (appOrdId) – צוות האתר נחסם בשרת (app-managed), עובד ומנהל; ביטול/החזר של מנהל ו"מערכת" – מותרים', async () => {
    const OF = inProcess().OF;
    const code = (fn) => { try { fn(); return 'ok'; } catch (e) { return (e.details && e.details.reason) || e.code; } };
    const base = { fulfillment: 'delivery', hold: null, appOrdId: 'osX' };
    const STAFF_ACTIONS = ['claim', 'mark_item', 'confirm_stock', 'start_packing', 'finish_packing', 'load', 'deliver', 'delivery_failed', 'update_estimate'];
    for (const a of STAFF_ACTIONS) {
      const from = OF.TRANSITIONS[a].from[0];
      for (const role of ['employee', 'manager']) {
        assert.equal(code(() => OF.checkTransition(a, Object.assign({}, base, { status: from }), role)), 'app-managed', a + ' ' + role);
        assert.equal(code(() => OF.checkTransition(a, { status: from, fulfillment: 'delivery', hold: null }, role)), 'ok', a + ' ' + role + ' – הזמנה רגילה כמו קודם');
      }
    }
    assert.equal(code(() => OF.checkTransition('picked_up', Object.assign({}, base, { status: 'ready', fulfillment: 'pickup' }), 'employee')), 'app-managed');
    assert.equal(code(() => OF.checkTransition('cancel', Object.assign({}, base, { status: 'packing' }), 'manager')), 'ok', 'ביטול מנהל – מותר');
    assert.equal(code(() => OF.checkTransition('cancel', Object.assign({}, base, { status: 'packing' }), 'employee')), 'manager-only');
    assert.equal(code(() => OF.checkTransition('complete', Object.assign({}, base, { status: 'delivered' }), 'system')), 'ok');
    assert.equal(code(() => OF.checkTransition('app_packing', Object.assign({}, base, { status: 'received' }), 'app')), 'ok');
    for (const k of ['set_pricing', 'payment_link', 'phone_approval', 'add_item']) assert.equal(code(() => OF.assertNotAppManaged(base, 'manager', k)), 'app-managed', k);
    assert.equal(code(() => OF.assertNotAppManaged({ appOrdId: null }, 'manager', 'set_pricing')), 'ok');
    // דרך הפונקציות עצמן (אמולטור): ההזמנה לא משתנה
    const id = 'asLock0001';
    await mkOrder(env, { id, kind: 'delivery', ship: 20 });
    const ch = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.reason, 'app-managed', name + ' ' + uid + ' ' + JSON.stringify(r)); assert.match(r.message, /מטופלת באפליקציה/); };
    await ch('confirmStock', 'u_emp', { orderId: id });
    await ch('confirmStock', 'u_mgr', { orderId: id });
    await ch('claimOrder', 'u_mgr', { orderId: id, estimatedDate: '2026-12-25' });
    await ch('setOrderPricing', 'u_mgr', { orderId: id, total: 200, recalcShipping: false });
    assert.equal(await status(id), 'received');
    assert.equal((await docOf(`orders/${id}/order_pricing/main`)).total, 270);
    assert.equal((await call('cancelOrder', 'u_emp', { orderId: id, reason: 'manager_decision' })).reason, 'manager-only');
    const c = await call('cancelOrder', 'u_mgr', { orderId: id, reason: 'manager_decision' });
    assert.equal(c.status, 'OK', 'ביטול מנהל – לא נחסם ' + JSON.stringify(c));
    assert.equal(await status(id), 'cancelled');
  });
});
