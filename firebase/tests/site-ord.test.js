'use strict';
// גשר הזמנות אתר → תור ההזמנות (8.12.2026, יישור האתר – שלב א6): site-ord.js + החסימות ב-orders.js / ord-pick / ord-fin / ar / ord-notify.
// חלק מ-test:multibiz:1. כל הנתונים מומצאים. באמולטור מסד האתר = מסד ברירת המחדל, תחת b/{SITE_BIZ_ID}/orders (כמו site-cat.test.js).
//   - סכום ord = מה שהלקוח משלם באתר (קופון, משלוח, זיכוי; סיטונאי עם מע"מ). שורות שליליות. שריון בסניף ordcfg/site.br. rsv.due לפי תאריך ההזמנה.
//   - pending_payment / cancelled / דמו – לא נכנסים. הפעלה כפולה ומקבילה – הזמנה אחת, שריון אחד. appOrdId נכתב פעם אחת.
//   - חסום להזמנה מהאתר: "שולם", ביטול "שולם", קישור תשלום, מסגרת, חשבונית (arIssue, טופל), שינוי מחיר / שורה חדשה / הורדת שורת התאמה, הנחה,
//     מעבר ל"ממתין לתשלום"; ביטול – מנהל בלבד. מותר: הקטנת כמות (חוסר), בטיפול → יצא → הושלם. אין ordpay ואין ardoc (בלי הכנסה כפולה).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-so1';
const MGR = 'so_mgr', E1 = 'so_e1';
const FN = path.join(H.ROOT, 'functions');
let FX, env, adm, SO, OC;
async function call(name, uid, data) {
  FX = FX || require('../functions/index.js');
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
const ok = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; };
const get = async (p) => { const s = await adm().doc(p).get(); return s.exists ? s.data() : null; };
const P = `b/${A}/`;
const BIZ = { name: A, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true, cellular: true }, brand: { name: 'חנות' },
  org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }], banks: [], cards: [] } };

// הזמנת אתר: order + order_pricing/main + order_items. lines: [{ pid /* מוצר אתר */, packs, unit, name?, color? }]
async function siteOrder(oid, o) {
  const b = adm().batch();
  o = Object.assign({}, o);
  const ref = adm().doc(P + 'orders/' + oid);
  const items = o.lines.map((l, i) => ({ itemId: 'i' + (i + 1), productId: l.pid, variantId: null, packs: l.packs, unitPrice: l.unit, lineTotal: Math.round(l.unit * l.packs * 100) / 100, priceSource: 'private', discountPercent: null }));
  b.set(ref, Object.assign({ orderNumber: '081226-' + oid.slice(-4), status: 'received', contact: { name: 'רות לקוחה', phone: '050-1234567', email: 'r@x.invalid' }, fulfillment: 'delivery',
    address: { street: 'הרצל 5', city: 'חיפה', notes: 'קומה 2' }, earliestDate: '2026-12-20', estimatedDate: null, createdAt: '2026-12-08T08:00:00.000Z' }, o.order || {}));
  if (!o.noPricing) b.set(ref.collection('order_pricing').doc('main'), Object.assign({ vatPercent: 18, pricesIncludeVat: true, items, subtotal: o.subtotal, shippingFee: o.ship === undefined ? null : o.ship, total: o.total }, o.pricing || {}));
  o.lines.forEach((l, i) => b.set(ref.collection('order_items').doc('i' + (i + 1)), { productId: l.pid, variantId: null, nameSnapshot: l.name || 'מוצר ' + l.pid, colorSnapshot: l.color || null, packs: l.packs, stockStatus: 'pending' }));
  await b.commit();
}
async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(); const b = d.batch();
    b.set(d.doc('b/' + A), BIZ);
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: MGR + '@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: MGR, role: 'manager', active: true });
    b.set(d.doc('users/' + MGR), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: MGR + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true, perms: { ord: true } });
    b.set(d.doc('users/' + E1), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: E1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc(P + 'prod/pA'), { name: 'עוגה (אפליקציה)', price: 10, bp: { br1: 12, br2: 20 }, on: true, q: { br1: 5, br2: 3 }, cat: 'c1' });
    b.set(d.doc(P + 'prod/pB'), { name: 'עוגיות', price: 7, on: false, q: { br2: 1 }, cat: 'c1' }); // כבוי אחרי שהלקוח שילם – עדיין נכנס
    b.set(d.doc(P + 'ordcfg/site'), { cats: ['c1'], hide: [], br: 'br2' });
    b.set(d.doc(P + 'products/sA'), { name: 'עוגה', unitsPerPack: 1, active: true, app: { pid: 'pA', price: 25 } });
    b.set(d.doc(P + 'products/sB'), { name: 'עוגיות', unitsPerPack: 1, active: true, app: { pid: 'pB', price: 7 } });
    b.set(d.doc(P + 'products/sX'), { name: 'מפית מהאתר', unitsPerPack: 1, active: true }); // בלי מקבילה באפליקציה (החלטה 8)
    b.set(d.doc(P + 'products/sP'), { name: 'מארז 6', unitsPerPack: 6, active: true, app: { pid: 'pA' } }); // חבילה ≠ 1 – בלי מלאי
    await b.commit();
  });
}
// פרטי: 2×25 + 1×8 + 1×30 = 88, קופון 10 → 78, משלוח 20 → 98, זיכוי 15 → משלם 83
const PRIV = { lines: [{ pid: 'sA', packs: 2, unit: 25, color: 'זהב', name: 'עוגה' }, { pid: 'sX', packs: 1, unit: 8, name: 'מפית מהאתר' }, { pid: 'sP', packs: 1, unit: 30, name: 'מארז 6' }], subtotal: 78, ship: 20, total: 98,
  pricing: { discounts: [{ source: 'coupon', id: 'c1', amount: 10 }], creditUsed: 15 }, order: { creditUsed: 15, estimatedDate: '2026-12-30' } };
const sum = (items) => items.reduce((t, x) => t + Math.round(x.qty * x.price * 100), 0) / 100;

before(async () => {
  env = await H.getEnv();
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || H.PROJECT_ID;
  process.env.SITE_BIZ_ID = A;
  adm = () => require(require.resolve('firebase-admin/firestore', { paths: [FN] })).getFirestore();
  require('../functions/index.js');
  SO = require('../functions/site-ord')._core;
  OC = require('../functions/orders')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => { process.env.SITE_BIZ_ID = A; return seed(); });
const bridge = (oid) => SO.bridge(A, oid, { notify: false });

describe('גשר הזמנות אתר – יצירה (א6)', () => {
  it('סכום ord = מה שהלקוח משלם (קופון, משלוח, זיכוי); שורות שליליות; מוצר בלי מקבילה / חבילה ≠ 1 – בלי מלאי; שריון בסניף האתר; appOrdId', async () => {
    await siteOrder('ordPriv0001', PRIV);
    const r = await bridge('ordPriv0001');
    assert.equal(r.ok, true); assert.equal(r.id, 'osordPriv0001'); assert.equal(r.dup, false);
    const o = await get(P + 'ord/osordPriv0001');
    assert.equal(o.src, 'site'); assert.equal(o.status, 'new'); assert.equal(o.br, 'br2');
    assert.equal(o.total, 83); assert.equal(o.gross, 83); assert.equal(sum(o.items), 83);
    assert.deepEqual(o.site, { id: 'ordPriv0001', no: '081226-0001', total: 83, ship: 'ship', d: '2026-12-30' });
    const by = (k) => o.items.find((x) => x.adj === k);
    assert.equal(by('disc').price, -10); assert.equal(by('ship').price, 20); assert.equal(by('cred').price, -15); assert.equal(by('fix'), undefined);
    const a = o.items.find((x) => x.pid === 'pA');
    assert.deepEqual([a.qty, a.price, a.n], [2, 25, 'עוגה – זהב'], 'המחיר ששולם באתר (לא bp של האפליקציה), השם מהאתר');
    assert.equal(o.items.filter((x) => x.pid).length, 1, 'מוצר בלי מקבילה ומארז 6 – שורות בלי מלאי');
    assert.equal(o.cust.name, 'רות לקוחה'); assert.equal(o.cust.phone, '0501234567'); assert.match(o.cust.addr, /הרצל 5, חיפה/);
    assert.equal(o.rv, 1); assert.equal(o.rsv.on, true);
    assert.ok(o.rsv.due > Date.parse('2026-12-30T22:00:00Z'), 'תפוגה אחרי יום האספקה');
    const pa = await get(P + 'prod/pA');
    assert.deepEqual(pa.r, { br2: 2 }); assert.deepEqual(pa.q, { br1: 5, br2: 3 }, 'q לא יורד – רק שריון');
    assert.equal((await get(P + 'orders/ordPriv0001')).appOrdId, 'osordPriv0001');
    assert.equal(OC.rsvDue(o), Math.max(o.rsv.due, o.upd + 7 * 864e5), 'המאוחר מבין תאריך האספקה ל-7 ימים (התאריך בבדיקה קבוע, ולכן תלוי ביום ההרצה)');
  });
  it('סיטונאי (מחירים בלי מע"מ): שורות כולל מע"מ, סכום = total; מוצר כבוי באפליקציה עדיין נכנס', async () => {
    // 3×10 + 1×7 = 37 בלי מע"מ → 43.66 כולל; משלוח 0 (איסוף)
    await siteOrder('ordWs000001', { lines: [{ pid: 'sA', packs: 3, unit: 10 }, { pid: 'sB', packs: 1, unit: 7 }], subtotal: 43.66, ship: 0, total: 43.66,
      pricing: { pricesIncludeVat: false }, order: { fulfillment: 'pickup', address: null } });
    const r = await bridge('ordWs000001');
    const o = await get(P + 'ord/' + r.id);
    assert.equal(o.total, 43.66); assert.equal(sum(o.items), 43.66);
    assert.equal(o.items.find((x) => x.pid === 'pA').price, 11.8);
    assert.equal(o.items.find((x) => x.pid === 'pB').price, 8.26);
    assert.equal(o.site.ship, 'pick'); assert.equal(o.items.some((x) => x.adj === 'ship'), false);
  });
  it('pending_payment / cancelled / דמו – לא נכנסים; הטריגר מסנן בלי קריאה', async () => {
    await siteOrder('ordPend0001', Object.assign({}, PRIV, { order: { status: 'pending_payment' } }));
    await siteOrder('ordCanc0001', Object.assign({}, PRIV, { order: { status: 'cancelled' } }));
    await siteOrder('ordDemo0001', Object.assign({}, PRIV, { order: { isDemo: true } }));
    assert.equal((await bridge('ordPend0001')).skip, 'status');
    assert.equal((await bridge('ordCanc0001')).skip, 'status');
    assert.equal((await bridge('ordDemo0001')).skip, 'demo');
    assert.equal((await SO.onWrite(A, 'ordPend0001', { status: 'pending_payment' })).skip, 'filter');
    assert.equal((await SO.onWrite(A, 'ordPend0001', { status: 'received', appOrdId: 'x' })).skip, 'filter');
    for (const id of ['osordPend0001', 'osordCanc0001', 'osordDemo0001']) assert.equal(await get(P + 'ord/' + id), null);
    assert.equal((await adm().collection(P + 'ord').get()).size, 0);
    // עסק אחר / בלי SITE_BIZ_ID – כלום
    assert.equal((await SO.bridge('biz-other', 'ordPend0001')).skip, 'no-site');
    delete process.env.SITE_BIZ_ID;
    await siteOrder('ordPriv0002', PRIV);
    assert.equal((await SO.bridge(A, 'ordPriv0002')).skip, 'no-site');
  });
  it('הפעלה כפולה ומקבילה – הזמנה אחת, מספר אחד, שריון אחד', async () => {
    await siteOrder('ordDupl0001', PRIV);
    const rs = await Promise.all([bridge('ordDupl0001'), bridge('ordDupl0001'), SO.onWrite(A, 'ordDupl0001', { status: 'received' }, { notify: false })]);
    assert.equal(new Set(rs.map((x) => x.id)).size, 1);
    assert.equal(rs.filter((x) => x.dup === false).length, 1);
    const again = await bridge('ordDupl0001');
    assert.equal(again.dup, true);
    assert.equal((await adm().collection(P + 'ord').get()).size, 1);
    assert.equal((await get(P + 'ordcfg/seq')).n, 1);
    assert.deepEqual((await get(P + 'prod/pA')).r, { br2: 2 });
    const st = await adm().collection(P + 'stockLog').where('why', '==', 'rsv').get();
    assert.equal(st.size, 1);
  });
  it('rsvDue: הזמנה מהאתר לא משתחררת אחרי 7 ימים כשתאריך ההזמנה מאוחר יותר; הזמנה רגילה – כמו קודם', () => {
    const now = Date.now();
    assert.equal(OC.rsvDue({ upd: now }), now + 7 * 864e5);
    assert.equal(OC.rsvDue({ upd: now, rsv: { due: now + 30 * 864e5 } }), now + 30 * 864e5);
    assert.equal(OC.rsvDue({ upd: now, rsv: { due: now + 864e5 } }), now + 7 * 864e5, 'לא פחות מ-7 ימים');
    assert.equal(SO.dayOf({ earliestDate: '2026-12-20', pickupSlot: { date: '2026-12-22' } }), '2026-12-22');
    assert.equal(SO.dueOf(''), null);
  });
});

describe('הזמנה מהאתר – חסימות באפליקציה (א6)', () => {
  let id;
  beforeEach(async () => { await siteOrder('ordLock0001', PRIV); id = (await bridge('ordLock0001')).id; });
  it('"שולם", ביטול "שולם", קישור תשלום, מסגרת, חשבונית – חסומים גם למנהל', async () => {
    for (const u of [E1, MGR]) assert.equal((await call('markOrderPaid', u, { id, method: 'cash' })).reason, 'site-locked', u);
    assert.equal((await call('unpayOrder', MGR, { id, reason: 'x' })).reason, 'site-locked');
    assert.equal((await call('getPayLink', MGR, { id })).reason, 'site-locked');
    assert.equal((await call('orderAuth', MGR, { id, via: 'call' })).reason, 'site-locked');
    assert.equal((await call('arIssue', MGR, { reqId: 'req-site-0001', ord: id, t: 'ir' })).reason, 'site-locked');
    await ok('setOrderStatus', E1, { id, status: 'work' });
    assert.equal((await call('orderInvPv', MGR, { id })).reason, 'site-locked');
    assert.equal((await get(P + 'ord/' + id)).paid, undefined);
  });
  it('שינוי מחיר / שורה חדשה / הורדת שורת התאמה / הנחה – חסומים; מחיר שלילי בהזמנה רגילה – bad-price', async () => {
    const o = await get(P + 'ord/' + id);
    const base = o.items.map((x) => Object.assign({ n: x.n, qty: x.qty, price: x.price }, x.pid ? { pid: x.pid } : {}));
    const w = (f) => { const L = base.map((x) => Object.assign({}, x)); f(L); return L; };
    assert.equal((await call('updateOrder', MGR, { id, items: w((L) => { L[0].price = 1; }) })).reason, 'site-locked', 'מחיר');
    assert.equal((await call('updateOrder', MGR, { id, items: w((L) => { L[0].qty = 3; }) })).reason, 'site-locked', 'הגדלת כמות');
    assert.equal((await call('updateOrder', MGR, { id, items: w((L) => { L.push({ pid: 'pA', qty: 1, price: 25 }); }) })).reason, 'site-locked', 'שורה נוספת');
    assert.equal((await call('updateOrder', MGR, { id, items: w((L) => { L.push({ n: 'תוספת', qty: 1, price: 5 }); }) })).reason, 'site-locked', 'שורה ידנית');
    assert.equal((await call('updateOrder', MGR, { id, items: base.filter((x) => x.price >= 0 || x.n.indexOf('זיכוי') < 0) })).reason, 'site-locked', 'הורדת שורת זיכוי');
    assert.equal((await call('updateOrder', MGR, { id, items: w((L) => { const c = L.find((x) => x.price === -15); c.price = -50; }) })).reason, 'site-locked', 'שינוי שורה שלילית');
    assert.equal((await call('updateOrder', MGR, { id, disc: 10 })).reason, 'site-locked', 'הנחה כללית');
    assert.equal((await get(P + 'ord/' + id)).total, 83, 'לא השתנה');
    // הזמנה רגילה: מחיר שלילי נדחה כמו קודם
    const n = await ok('createOrder', MGR, { reqId: 'regular-0001', br: 'br1', cust: { name: 'רגיל', phone: '0521111111' }, items: [{ pid: 'pA', qty: 1 }] });
    assert.equal((await call('updateOrder', MGR, { id: n.id, items: [{ pid: 'pA', qty: 1 }, { n: 'הנחה', qty: 1, price: -5 }] })).reason, 'bad-price');
    assert.equal((await call('createOrder', MGR, { reqId: 'regular-0002', br: 'br1', cust: { name: 'רגיל', phone: '0521111111' }, items: [{ n: 'הנחה', qty: 1, price: -5 }] })).reason, 'bad-price');
  });
  it('חוסר בליקוט: הקטנת כמות / הורדת מוצר מותרת – הסכום יורד, השריון משתחרר, שורות ההתאמה נשארות', async () => {
    const o = await get(P + 'ord/' + id);
    const items = o.items.map((x) => Object.assign({ n: x.n, qty: x.pid === 'pA' ? 1 : x.qty, price: x.price }, x.pid ? { pid: x.pid } : {})).filter((x) => x.n !== 'מפית מהאתר');
    const r = await ok('updateOrder', E1, { id, items });
    assert.equal(r.total, 83 - 25 - 8);
    const o2 = await get(P + 'ord/' + id);
    assert.equal(o2.items.filter((x) => x.adj).length, 3);
    assert.equal(o2.total, 50); assert.equal(o2.gross, 50);
    assert.deepEqual((await get(P + 'prod/pA')).r, { br2: 1 });
  });
  it('מעברים: אין "ממתין לתשלום"; בטיפול → יצא (המלאי יורד) → הושלם; ביטול – מנהל בלבד; אין ordpay ואין ardoc', async () => {
    assert.equal((await call('setOrderStatus', E1, { id, status: 'wait_pay' })).reason, 'site-locked');
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).reason, 'site-locked', 'רק מ"בטיפול"');
    await ok('setOrderStatus', E1, { id, status: 'work' });
    assert.equal((await call('setOrderStatus', E1, { id, status: 'wait_pay' })).reason, 'site-locked');
    await ok('setOrderStatus', E1, { id, status: 'out' });
    const pa = await get(P + 'prod/pA');
    assert.deepEqual([pa.q.br2, pa.r.br2], [1, 0]);
    await ok('setOrderStatus', E1, { id, status: 'done' });
    assert.equal((await get(P + 'ord/' + id)).status, 'done');
    await siteOrder('ordLock0002', PRIV);
    const id2 = (await bridge('ordLock0002')).id;
    assert.equal((await call('cancelOrder', E1, { id: id2, reason: 'בדיקה' })).status, 'permission-denied');
    await ok('cancelOrder', MGR, { id: id2, reason: 'בדיקה' });
    assert.equal((await get(P + 'ord/' + id2)).status, 'cancel');
    assert.equal((await adm().collection(P + 'ordpay').get()).size, 0);
    assert.equal((await adm().collection(P + 'ardoc').get()).size, 0);
  });
  it('ווטסאפ לפי סטטוס – לא נשלח להזמנה מהאתר (ההודעות מהאתר)', async () => {
    const N = require('../functions/ord-notify')._core;
    const o = await get(P + 'ord/' + id);
    assert.deepEqual(await N.onOrd(id, null, o, {}), []);
  });
});

describe('א6 סבב 1 – תיקונים', () => {
  it('updateOrder: cell (חבילה / הנחה ידנית) חסום להזמנה מהאתר; הורדת כל המוצרים חסומה (בלי סכום שלילי)', async () => {
    await siteOrder('ordCell0001', PRIV);
    const id = (await bridge('ordCell0001')).id;
    assert.equal((await call('updateOrder', MGR, { id, cell: { lines: [{ phone: '0521234567' }], man: 50 } })).reason, 'site-locked');
    const o = await get(P + 'ord/' + id);
    const adjOnly = o.items.filter((x) => x.adj).map((x) => ({ n: x.n, qty: x.qty, price: x.price }));
    assert.equal((await call('updateOrder', MGR, { id, items: adjOnly })).reason, 'site-locked');
    const o2 = await get(P + 'ord/' + id);
    assert.deepEqual([o2.total, o2.gross, o2.cell], [83, 83, undefined]);
  });
  // סבב 2: המגבלה (60 פריטים) נקבעה לפי המקרה הגרוע – "יצא" עם סניף מקור קבוע אחר (xout+xin+order+xfer + 2 עדכוני מוצר לפריט = 7) – 425 ≤ 450 כתיבות
  const MANY = async (n, extra) => {
    await env.withSecurityRulesDisabled(async (c) => {
      const d = c.firestore(); const b = d.batch();
      for (let i = 0; i < n; i++) {
        b.set(d.doc(P + 'prod/m' + i), { name: 'מוצר ' + i, price: 10, on: true, q: { br1: 100 }, cat: 'c1' });
        b.set(d.doc(P + 'products/t' + i), { name: 'מוצר ' + i, unitsPerPack: 1, active: true, app: { pid: 'm' + i, price: 10 } });
      }
      if (extra) extra(d, b);
      await b.commit();
    });
    return Array.from({ length: n }, (_, i) => ({ pid: 't' + i, packs: 1, unit: 10, name: 'מוצר ' + i }));
  };
  it('60 פריטים (המרבי), כל אחד מוצר אחר, וסניף מקור קבוע אחר (ordcfg/main.src): נכנסת, "יצא" עם העברה בין סניפים עובר בטרנזקציה אחת, ואז "הושלם"', async () => {
    const lines = await MANY(60, (d, b) => b.set(d.doc(P + 'ordcfg/main'), { src: { br2: 'br1' } }));
    await siteOrder('ord60X00001', { lines, subtotal: 600, ship: 0, total: 600 });
    const r = await bridge('ord60X00001');
    assert.equal(r.ok, true);
    const o = await get(P + 'ord/' + r.id);
    assert.equal(o.items.length, 60); assert.equal(o.total, 600); assert.equal(o.br, 'br2');
    assert.ok(o.items.every((x) => x.from === 'br1'), 'סניף המקור הקבוע גובר');
    assert.deepEqual((await get(P + 'prod/m7')).r, { br1: 1 });
    await ok('setOrderStatus', E1, { id: r.id, status: 'work' });
    await ok('setOrderStatus', E1, { id: r.id, status: 'out' });
    for (const k of [0, 30, 59]) { const p = await get(P + 'prod/m' + k); assert.deepEqual([p.q.br1, p.q.br2, p.r.br1], [99, 0, 0], 'מוצר ' + k); }
    assert.equal((await adm().collection(P + 'xfer').where('ord', '==', r.id).get()).size, 60);
    assert.equal((await adm().collection(P + 'stockLog').where('ord', '==', r.id).get()).size, 60 + 60 + 180); // שריון + שחרור ביציאה + xout/xin/order
    assert.equal((await get(P + 'ord/' + r.id)).rsv.on, false);
    await ok('setOrderStatus', E1, { id: r.id, status: 'done' });
  });
  it('ספירת כתיבות (האמולטור לא אוכף 500): במקרה הגרוע – 64 שורות (60 מוצרים + 4 התאמה), כל אחד מסניף אחר – כל מעבר ≤ 450 כתיבות', () => {
    const N = OC.SITE_MAX_ITEMS - 4;
    assert.equal(N, 60);
    let n = 0;
    const tx = { set: () => { n++; }, update: () => { n++; }, delete: () => { n++; } };
    const db = { collection: () => ({ doc: () => ({}) }), doc: () => ({}) };
    const prods = new Map(Array.from({ length: N }, (_, i) => ['m' + i, { data: () => ({ name: 'm', q: { br1: 100 }, r: { br1: 1 } }), get: (k) => (k === 'name' ? 'm' : undefined), ref: {} }]));
    const items = Array.from({ length: N }, (_, i) => ({ pid: 'm' + i, n: 'm', qty: 1, price: 10, from: 'br1' })).concat([1, 2, 3, 4].map((k) => ({ n: 'התאמה', qty: 1, price: -1, adj: 'disc' })));
    const d = { rv: 1, rsv: { on: true }, br: 'br2', no: 1, items };
    const W = { uid: 'u' };
    const count = (f) => { n = 0; f(); return n; };
    const exit = count(() => OC.rsvExit(tx, db, W, d, 'o1', prods, null, []));
    const cancelOut = count(() => OC.applyMoves(tx, db, W, prods, OC.invert(OC.moves(d.br, items)), { ord: 'o1', no: 1 }));
    const create = count(() => OC.applyRsv(tx, db, W, prods, OC.rsvMoves(d.br, items, 1, 'rsv'), { ord: 'o1' }, []));
    const edit = count(() => OC.applyRsv(tx, db, W, prods, OC.rsvMoves(d.br, items, -1, 'edit').concat(OC.rsvMoves(d.br, items.slice(1), 1, 'edit')), { ord: 'o1' }, []));
    assert.deepEqual({ exit, cancelOut, create }, { exit: 7 * N, cancelOut: 5 * N, create: 2 * N });
    assert.ok(edit <= 3 * N, 'עריכה: ' + edit); // שחרור + שמירה לכל שורה + עדכון מוצר שהשמור שלו השתנה
    // + עדכון ההזמנה + יומנים (status / pickforce / finforce; במסירה: dlvdone + dp) – עד 5
    for (const v of [exit, cancelOut, create, edit]) assert.ok(v + 5 <= 450, String(v));
  });
  it('60 פריטים: עריכה (חוסר) של הזמנה עם יותר מ-50 שורות וביטול (מנהל) עובדים; 61 – שגיאה קבועה; הזמנה רגילה – עדיין עד 50', async () => {
    const lines = await MANY(61);
    await siteOrder('ord61L00001', { lines, subtotal: 610, ship: 0, total: 610 });
    await assert.rejects(bridge('ord61L00001'), (e) => e instanceof SO.Perm && e.message === 'too-many-items');
    await siteOrder('ord60L00001', { lines: lines.slice(0, 60), subtotal: 600, ship: 0, total: 600 });
    const r = await bridge('ord60L00001');
    const o = await get(P + 'ord/' + r.id);
    assert.equal(o.items.length, 60);
    const items = o.items.map((x) => Object.assign({ n: x.n, qty: x.qty, price: x.price }, x.pid ? { pid: x.pid } : {})).slice(1);
    assert.equal((await ok('updateOrder', E1, { id: r.id, items })).total, 590);
    assert.deepEqual([(await get(P + 'prod/m0')).r, (await get(P + 'prod/m1')).r], [{ br2: 0 }, { br2: 1 }]);
    await ok('cancelOrder', MGR, { id: r.id, reason: 'בדיקה' });
    assert.deepEqual((await get(P + 'prod/m1')).r, { br2: 0 });
    const n = await ok('createOrder', MGR, { reqId: 'regular-0101', br: 'br1', cust: { name: 'רגיל', phone: '0521111111' }, items: [{ pid: 'pA', qty: 1 }] });
    assert.equal((await call('updateOrder', MGR, { id: n.id, items: Array.from({ length: 51 }, () => ({ pid: 'pA', qty: 1 })) })).reason, 'bad-items');
  });
  it('תקיפה: ord/os{oid} קיים שאינו של הגשר → שגיאה קבועה, בלי appOrdId; createOrder עם reqId שמתחיל ב-s נדחה', async () => {
    assert.equal((await call('createOrder', E1, { reqId: 'sordAtk0001', br: 'br1', cust: { name: 'x', phone: '0521111111' }, items: [{ pid: 'pA', qty: 1 }] })).reason, 'bad-req');
    await siteOrder('ordAtk0001', PRIV);
    await adm().doc(P + 'ord/osordAtk0001').set({ no: 9, src: 'staff', status: 'new', items: [{ pid: 'pA', n: 'x', qty: 1, price: 1 }], total: 1, br: 'br1' });
    const r = await SO.run(A, 'ordAtk0001', { notify: false });
    assert.equal(r.err, 'dup-foreign');
    const so = await get(P + 'orders/ordAtk0001');
    assert.equal(so.appOrdId, undefined);
    assert.equal(so.appSyncError.why, 'dup-foreign');
    assert.equal((await get(P + 'siteerr/ordAtk0001')).why, 'dup-foreign');
  });
  it('כשל קבוע → רשומה למנהל (siteerr + appSyncError) והתראה פעם אחת; סימון השגיאה לא מפעיל שוב; "נסה שוב" (מנהל) אחרי התיקון → נכנסת והרשומה נמחקת', async () => {
    await siteOrder('ordFail0001', Object.assign({}, PRIV, { noPricing: true }));
    assert.equal((await SO.run(A, 'ordFail0001', { notify: false })).err, 'no-pricing');
    const e1 = await get(P + 'siteerr/ordFail0001');
    assert.deepEqual([e1.why, e1.n, e1.no], ['no-pricing', 1, '081226-0001']);
    const so = await get(P + 'orders/ordFail0001');
    assert.equal(so.appSyncError.why, 'no-pricing');
    assert.equal((await SO.onWrite(A, 'ordFail0001', so, { notify: false }, Object.assign({}, so, { appSyncError: undefined }))).skip, 'mark');
    assert.equal((await SO.fail(A, 'ordFail0001', 'no-pricing', Date.now())).changed, false, 'אותה סיבה – בלי התראה נוספת');
    assert.equal((await SO.fail(A, 'ordFail0001', 'no-branch', Date.now())).changed, true, 'סיבה חדשה – התראה');
    await SO.fail(A, 'ordFail0001', 'no-pricing', Date.now());
    const g = await ok('siteCfgGet', MGR);
    assert.equal(g.errs.length, 1); assert.equal(g.errs[0].oid, 'ordFail0001'); assert.match(g.errs[0].he, /מחיר/);
    assert.equal((await call('siteOrdRetry', E1, {})).status, 'permission-denied');
    const r0 = await ok('siteOrdRetry', MGR, { id: 'ordFail0001' });
    assert.deepEqual([r0.ok, r0.err, r0.errs.length], [0, 1, 1], 'עדיין שבור');
    await adm().doc(P + 'orders/ordFail0001/order_pricing/main').set({ vatPercent: 18, pricesIncludeVat: true, items: PRIV.lines.map((l, i) => ({ itemId: 'i' + (i + 1), productId: l.pid, packs: l.packs, unitPrice: l.unit })), subtotal: 78, shippingFee: 20, total: 98, creditUsed: 15, discounts: [{ source: 'coupon' }] });
    const r1 = await ok('siteOrdRetry', MGR, {});
    assert.deepEqual([r1.ok, r1.errs.length], [1, 0]);
    const so2 = await get(P + 'orders/ordFail0001');
    assert.equal(so2.appOrdId, 'osordFail0001'); assert.equal(so2.appSyncError, undefined);
    assert.equal((await get(P + 'ord/osordFail0001')).total, 83);
    assert.equal(await get(P + 'siteerr/ordFail0001'), null);
  });
  it('ניסיון חוזר אוטומטי בסנכרון (כל 30 דק\'), והזמנה שבוטלה באתר יוצאת מהרשימה', async () => {
    await siteOrder('ordAuto0001', Object.assign({}, PRIV, { noPricing: true }));
    await SO.run(A, 'ordAuto0001', { notify: false });
    await siteOrder('ordGone0001', Object.assign({}, PRIV, { noPricing: true }));
    await SO.run(A, 'ordGone0001', { notify: false });
    await adm().doc(P + 'orders/ordAuto0001/order_pricing/main').set({ vatPercent: 18, pricesIncludeVat: true, items: [{ itemId: 'i1', productId: 'sA', packs: 1, unitPrice: 25 }], subtotal: 25, shippingFee: 0, total: 25 });
    await adm().doc(P + 'orders/ordGone0001').update({ status: 'cancelled' });
    await require('../functions/site-cat')._core.tick();
    assert.equal((await get(P + 'orders/ordAuto0001')).appOrdId, 'osordAuto0001');
    assert.equal((await adm().collection(P + 'siteerr').get()).size, 0);
  });
});
