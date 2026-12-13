'use strict';
// גשר סטטוס מהאפליקציה לאתר (8.12.2026, יישור האתר – שלב א7): site-st.js + החסימות החדשות (site-charged) + דוח "לא שולמו".
// חלק מ-test:multibiz:1. כל הנתונים מומצאים. באמולטור מסד האתר = מסד ברירת המחדל, תחת b/{SITE_BIZ_ID}/app_status (כמו site-ord.test.js).
//   - כל שורת מוצר בהזמנה מהאתר נושאת sid (itemId באתר). בטיפול → packing; סיום ליקוט (pk ok) → ready עם הכמויות והסכום אחרי החוסר;
//     יצא → out; הושלם → done. q/due ננעלים ב-ready. הפעלה כפולה לא כותבת. ביטול (מנהל) → cancel, סופי.
//   - אחרי סיום הליקוט: אין שינוי פריטים ואין ליקוט מחדש (site-charged). "נסה שוב" (siteOrdRetry) מעיר עדכונים שנכשלו באתר.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-ss1';
const MGR = 'ss_mgr', E1 = 'ss_e1';
const FN = path.join(H.ROOT, 'functions');
let FX, env, adm, SO, ST;
async function call(name, uid, data) {
  FX = FX || require('../functions/index.js');
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
const ok = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; };
const get = async (p) => { const s = await adm().doc(p).get(); return s.exists ? s.data() : null; };
const P = `b/${A}/`;
const BIZ = { name: A, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true }, brand: { name: 'חנות' },
  org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }], banks: [], cards: [] } };

// הזמנת אתר: 2 × עוגה (25) + 1 × מפית (8) = 58, משלוח 20 → 78
async function siteOrder(oid, opt) {
  const shipNull = !!(opt && opt.shipNull); // החלטה 12: משלוח במחיר ידני – עוד לא נקבע בקופה
  const b = adm().batch();
  const ref = adm().doc(P + 'orders/' + oid);
  const L = [{ pid: 'sA', packs: 2, unit: 25, name: 'עוגה' }, { pid: 'sX', packs: 1, unit: 8, name: 'מפית מהאתר' }];
  b.set(ref, { orderNumber: '081226-' + oid.slice(-4), status: 'received', contact: { name: 'רות לקוחה', phone: '050-1234567', email: 'r@x.invalid' }, fulfillment: 'delivery',
    address: { street: 'הרצל 5', city: 'חיפה' }, earliestDate: '2026-12-20', estimatedDate: null, createdAt: '2026-12-08T08:00:00.000Z' });
  b.set(ref.collection('order_pricing').doc('main'), { vatPercent: 18, pricesIncludeVat: true, subtotal: 58, shippingFee: shipNull ? null : 20, total: shipNull ? 58 : 78,
    items: L.map((l, i) => ({ itemId: 'i' + (i + 1), productId: l.pid, variantId: null, packs: l.packs, unitPrice: l.unit, lineTotal: l.unit * l.packs, priceSource: 'private', discountPercent: null })) });
  L.forEach((l, i) => b.set(ref.collection('order_items').doc('i' + (i + 1)), { productId: l.pid, variantId: null, nameSnapshot: l.name, colorSnapshot: null, packs: l.packs, stockStatus: 'pending' }));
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
    b.set(d.doc(P + 'prod/pA'), { name: 'עוגה (אפליקציה)', price: 10, on: true, q: { br2: 5 }, cat: 'c1' });
    b.set(d.doc(P + 'ordcfg/site'), { cats: ['c1'], hide: [], br: 'br2' });
    b.set(d.doc(P + 'products/sA'), { name: 'עוגה', unitsPerPack: 1, active: true, app: { pid: 'pA', price: 25 } });
    b.set(d.doc(P + 'products/sX'), { name: 'מפית מהאתר', unitsPerPack: 1, active: true });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || H.PROJECT_ID;
  process.env.SITE_BIZ_ID = A;
  adm = () => require(require.resolve('firebase-admin/firestore', { paths: [FN] })).getFirestore();
  require('../functions/index.js');
  SO = require('../functions/site-ord')._core;
  ST = require('../functions/site-st')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => { process.env.SITE_BIZ_ID = A; return seed(); });
const bridge = async (oid, opt) => { await siteOrder(oid, opt); return (await SO.bridge(A, oid, { notify: false })).id; };
const sync = async (id) => ST.sync(A, id, await get(P + 'ord/' + id));
const stOf = (oid) => get(P + 'app_status/' + oid);
let rq = 0;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const rid = () => 'req-ss-' + String(++rq).padStart(6, '0');
const pickAll = async (id, uid) => { const o = await get(P + 'ord/' + id); return ok('orderPick', uid || E1, { id, reqId: rid(), l: o.items.map((_, i) => ({ i, ok: true })) }); };

describe('א7 – גשר הסטטוס מהאפליקציה (צד האפליקציה)', () => {
  it('מקצה לקצה: sid בכל שורה; חדשה – בלי בקשה; בטיפול → packing; חוסר + סיום ליקוט → ready עם הסכום המופחת (ננעל); יצא → out; הושלם → done; הפעלה כפולה לא כותבת; המלאי יורד פעם אחת', async () => {
    const id = await bridge('ordStat0001');
    const o = await get(P + 'ord/' + id);
    const prods = o.items.filter((x) => !x.adj);
    assert.deepEqual(prods.map((x) => x.sid).sort(), ['i1', 'i2'], 'sid לכל שורת מוצר');
    assert.ok(o.items.filter((x) => x.adj).every((x) => x.sid === undefined));
    assert.equal((await sync(id)).skip, 'no', '"חדשה" – אין מה לשלוח');
    assert.equal(await stOf('ordStat0001'), null);

    await ok('setOrderStatus', E1, { id, status: 'work' });
    assert.equal((await sync(id)).st, 'packing');
    let s = await stOf('ordStat0001');
    assert.deepEqual([s.st, s.oid, s.ord, s.due, s.q.i1, s.q.i2, s.v], ['packing', 'ordStat0001', id, 7800, 2, 1, 1]);
    assert.equal((await sync(id)).dup, true, 'הפעלה כפולה – בלי כתיבה');
    assert.equal((await stOf('ordStat0001')).at, s.at);

    // חוסר: עוגה אחת בלבד, המפית ירדה
    const cur = await get(P + 'ord/' + id);
    const items = cur.items.map((x) => Object.assign({ n: x.n, qty: x.sid === 'i1' ? 1 : x.qty, price: x.price }, x.pid ? { pid: x.pid } : {})).filter((x) => x.n !== 'מפית מהאתר');
    assert.equal((await ok('updateOrder', E1, { id, items })).total, 45);
    const after1 = await get(P + 'ord/' + id);
    assert.deepEqual(after1.items.filter((x) => !x.adj).map((x) => x.sid), ['i1'], 'sid נשמר אחרי עריכה');
    await sync(id);
    s = await stOf('ordStat0001');
    assert.deepEqual([s.st, s.due, s.q], ['packing', 4500, { i1: 1 }], 'השורה שירדה יוצאת מ-q');

    await pickAll(id);
    assert.equal((await get(P + 'ord/' + id)).pk.st, 'ok');
    assert.equal((await sync(id)).st, 'ready');
    s = await stOf('ordStat0001');
    assert.deepEqual([s.st, s.due, s.q, s.v], ['ready', 4500, { i1: 1 }, 3]);

    // אחרי סיום הליקוט: אין שינוי פריטים ואין ליקוט מחדש
    const again = (await get(P + 'ord/' + id)).items.map((x) => Object.assign({ n: x.n, qty: x.qty, price: x.price }, x.pid ? { pid: x.pid } : {}));
    assert.equal((await call('updateOrder', MGR, { id, items: again })).reason, 'site-charged');
    const o3 = await get(P + 'ord/' + id);
    assert.equal((await call('orderPick', E1, { id, reqId: rid(), l: o3.items.map((_, i) => ({ i, ok: true })) })).reason, 'site-charged');

    await ok('setOrderStatus', E1, { id, status: 'out' });
    const pa = await get(P + 'prod/pA');
    assert.equal(pa.q.br2, 4, 'המלאי יורד פעם אחת (עוגה אחת)');
    assert.equal((await sync(id)).st, 'out');
    assert.equal((await sync(id)).dup, true);
    await ok('setOrderStatus', E1, { id, status: 'done' });
    assert.equal((await sync(id)).st, 'done');
    s = await stOf('ordStat0001');
    assert.deepEqual([s.st, s.due, s.q], ['done', 4500, { i1: 1 }]);
    assert.equal((await get(P + 'prod/pA')).q.br2, 4);
  });

  it('דילוג וחזרה: "בטיפול" → "חדשה" לא מחזיר את האתר; דילוג מ"חדשה" עם ליקוט שהסתיים → ready', async () => {
    const id = await bridge('ordStat0002');
    await ok('setOrderStatus', E1, { id, status: 'work' });
    await sync(id);
    await ok('setOrderStatus', E1, { id, status: 'new' });
    assert.equal((await sync(id)).skip, 'no');
    assert.equal((await stOf('ordStat0002')).st, 'packing');
    await pickAll(id);
    assert.equal((await sync(id)).st, 'ready');
  });

  it('ביטול (מנהל) → cancel עם הסיבה, הסכום נשמר; סופי – אחרי ביטול אין עוד שינוי; הזמנה רגילה לא נשלחת', async () => {
    const id = await bridge('ordStat0003');
    await ok('setOrderStatus', E1, { id, status: 'work' });
    await sync(id);
    assert.equal((await call('cancelOrder', E1, { id, reason: 'לקוח ביקש' })).status, 'permission-denied');
    await ok('cancelOrder', MGR, { id, reason: 'לקוח ביקש' });
    assert.equal((await sync(id)).st, 'cancel');
    const s = await stOf('ordStat0003');
    assert.deepEqual([s.st, s.due, s.why, s.v], ['cancel', 7800, 'לקוח ביקש', 2]);
    assert.equal((await sync(id)).dup, true);
    assert.equal((await ST.sync(A, id, Object.assign({}, await get(P + 'ord/' + id), { status: 'done' }))).dup, true, 'ביטול סופי');
    // ביטול לפני "בטיפול" – גם נשלח
    const id2 = await bridge('ordStat0004');
    await ok('cancelOrder', MGR, { id: id2, reason: 'כפול' });
    assert.equal((await sync(id2)).st, 'cancel');
    // הזמנה רגילה – אין בקשה
    const n = await ok('createOrder', MGR, { reqId: 'regular-ss-0001', br: 'br1', cust: { name: 'רגיל', phone: '0521111111' }, items: [{ pid: 'pA', qty: 1 }] });
    assert.equal((await sync(n.id)).skip, 'no');
  });

  it('עדכון שנכשל באתר: מופיע ב-siteCfgGet; siteOrdRetry (מנהל) מעיר אותו (poke); כתיבה חוזרת של האפליקציה שומרת res ו-poke; דוח "לא שולמו" בלי הזמנות מהאתר', async () => {
    const id = await bridge('ordStat0005');
    await ok('setOrderStatus', E1, { id, status: 'work' });
    await sync(id);
    await adm().doc(P + 'app_status/ordStat0005').update({ res: { ok: false, at: '2026-12-08T09:00:00.000Z', err: 'amount-mismatch', he: 'הסכום לא תואם' } });
    const g = await ok('siteCfgGet', MGR);
    const e = g.errs.find((x) => x.k === 'st');
    assert.deepEqual([e.oid, e.ord, e.st, e.why, e.he], ['ordStat0005', id, 'packing', 'amount-mismatch', 'הסכום לא תואם']);
    assert.equal((await call('siteOrdRetry', E1, {})).status, 'permission-denied');
    const r = await ok('siteOrdRetry', MGR, {});
    assert.equal(r.st, 1);
    assert.equal((await stOf('ordStat0005')).poke, 1);
    await pickAll(id);
    await sync(id);
    const s = await stOf('ordStat0005');
    assert.deepEqual([s.st, s.poke, s.res.err], ['ready', 1, 'amount-mismatch'], 'res ו-poke נשמרים');
    assert.equal((await ST.pokeAll(A, 'other00001')).n, 0, 'רק ההזמנה שנבחרה');
    assert.equal((await ST.pokeAll('biz-other', null)).n, 0, 'עסק אחר – כלום');

    const n = await ok('createOrder', MGR, { reqId: 'regular-ss-0002', br: 'br1', cust: { name: 'רגיל', phone: '0521111111' }, items: [{ pid: 'pA', qty: 1 }] });
    const rep = await ok('repRun', MGR, { r: 'unpaid', from: day(-30), to: day(2) });
    const nos = rep.rows.map((x) => x.no);
    assert.ok(nos.includes((await get(P + 'ord/' + n.id)).no), 'הזמנה רגילה – בדוח');
    assert.ok(!nos.includes((await get(P + 'ord/' + id)).no), 'הזמנה מהאתר – לא בדוח');
  });
  it('גשר הפוך: מנהל האתר ביטל ← ord מבוטל והשריון משתחרר פעם אחת; הפעלה חוזרת / ביטול באפליקציה קודם – בלי כלום (בלי לולאה); "יצא" – לא מבוטל, התראה אחת', async () => {
    const id = await bridge('ordCanc0001');
    assert.deepEqual((await get(P + 'prod/pA')).r, { br2: 2 });
    await ok('setOrderStatus', E1, { id, status: 'work' });
    await sync(id);
    const cx = async (oid) => { const ref = adm().doc(P + 'orders/' + oid); await ref.update({ status: 'cancelled', cancelReason: 'manager_decision' }); return SO.onWrite(A, oid, (await ref.get()).data(), { notify: false }, null); };
    const r1 = await cx('ordCanc0001');
    assert.deepEqual([r1.ok, r1.st, r1.dup], [true, 'cancel', false]);
    const o = await get(P + 'ord/' + id);
    assert.equal(o.status, 'cancel'); assert.match(o.cancel.reason, /בוטלה באתר/); assert.equal(o.cancel.by, 'site');
    assert.deepEqual((await get(P + 'prod/pA')).r, { br2: 0 }, 'השריון שוחרר');
    const r2 = await SO.onWrite(A, 'ordCanc0001', await get(P + 'orders/ordCanc0001'), { notify: false }, null);
    assert.equal(r2.dup, true, 'הפעלה חוזרת – כלום');
    assert.deepEqual((await get(P + 'prod/pA')).r, { br2: 0 }, 'פעם אחת');
    assert.equal((await sync(id)).st, 'cancel', 'האתר מקבל cancel – שם ההזמנה כבר מבוטלת (appStatus.cancel: כלום)');
    assert.equal((await SO.onWrite(A, 'ordCanc0001', await get(P + 'orders/ordCanc0001'), { notify: false }, null)).dup, true);

    // ביטול באפליקציה קודם ← app_status cancel ← האתר מבטל ← כאן: dup (בלי לולאה)
    const id2 = await bridge('ordCanc0002');
    await ok('cancelOrder', MGR, { id: id2, reason: 'לקוח ביקש' });
    await sync(id2);
    assert.equal((await cx('ordCanc0002')).dup, true);
    assert.equal((await get(P + 'ord/' + id2)).cancel.reason, 'לקוח ביקש', 'הביטול המקורי נשאר');

    // "יצא" – לא מבוטל אוטומטית: siteCx + רישום ביומן, התראה פעם אחת
    const id3 = await bridge('ordCanc0003');
    await ok('setOrderStatus', E1, { id: id3, status: 'work' });
    await pickAll(id3);
    await ok('setOrderStatus', E1, { id: id3, status: 'out' });
    const q0 = (await get(P + 'prod/pA')).q.br2;
    const a1 = await cx('ordCanc0003');
    assert.deepEqual([a1.ok, a1.alert, a1.first], [false, true, true]);
    const o3 = await get(P + 'ord/' + id3);
    assert.equal(o3.status, 'out'); assert.equal(o3.siteCx.st, 'out');
    const logs = (await adm().collection(P + 'ord/' + id3 + '/log').get()).docs.map((x) => x.data()).filter((x) => x.act === 'siteCx');
    assert.equal(logs.length, 1); assert.match(logs[0].note, /לא בוטלה כאן אוטומטית/);
    assert.equal((await SO.onWrite(A, 'ordCanc0003', await get(P + 'orders/ordCanc0003'), { notify: false }, null)).first, false, 'התראה אחת');
    assert.equal((await get(P + 'prod/pA')).q.br2, q0, 'המלאי לא השתנה');
    assert.match(logs[0].note, /כבר יצאה/, 'הנוסח לפי הסיבה');
    // מרוץ (סבב 2): ord עובר ל"יצא" בין הקריאה לטרנזקציה של הביטול – לא מבוטל, התראה (הבדיקה בתוך הטרנזקציה)
    const id5 = await bridge('ordCanc0005');
    await ok('setOrderStatus', E1, { id: id5, status: 'work' });
    await pickAll(id5);
    SO._hooks.beforeCancel = async () => { SO._hooks.beforeCancel = null; await ok('setOrderStatus', E1, { id: id5, status: 'out' }); };
    let q5;
    try {
      const ref5 = adm().doc(P + 'orders/ordCanc0005');
      await ref5.update({ status: 'cancelled', cancelReason: 'manager_decision' });
      const a5 = await SO.onWrite(A, 'ordCanc0005', (await ref5.get()).data(), { notify: false }, null);
      q5 = (await get(P + 'prod/pA')).q.br2;
      assert.deepEqual([a5.ok, a5.alert, a5.first], [false, true, true], JSON.stringify(a5));
    } finally { SO._hooks.beforeCancel = null; }
    const o5 = await get(P + 'ord/' + id5);
    assert.deepEqual([o5.status, o5.siteCx.st], ['out', 'out'], 'לא בוטלה אוטומטית');
    assert.equal(o5.cancel, undefined);
    assert.equal((await get(P + 'prod/pA')).q.br2, q5);
    // הזמנה של עסק/הזמנה אחרת (site.id לא תואם) – לא נוגעים
    await adm().doc(P + 'orders/ordCanc0004').set({ status: 'cancelled', appOrdId: id3 });
    assert.equal((await SO.onWrite(A, 'ordCanc0004', await get(P + 'orders/ordCanc0004'), { notify: false }, null)).skip, 'foreign');
  });
});

describe('החלטה 12 – מחיר משלוח שנקבע באתר (צד האפליקציה)', () => {
  it('next(): הסכום ננעל בסיום הליקוט – חוץ מאחרי shipping-fee-missing (לפני כל חיוב)', () => {
    const L = require('../functions/lib/site-st');
    const prev = { st: 'ready', q: { i1: 2 }, due: 5000, v: 3 };
    const w = { st: 'ready', q: { i1: 2 }, due: 8000 };
    assert.equal(L.next(Object.assign({}, prev, { res: { ok: true } }), w), null, 'אחרי הצלחה – נעול');
    assert.equal(L.next(Object.assign({}, prev, { res: { ok: false, err: 'amount-mismatch' } }), w), null, 'שגיאה אחרת – נעול');
    assert.equal(L.next(Object.assign({}, prev, { res: { ok: false, err: 'charge-failed' } }), w), null, 'חיוב שנכשל – נעול');
    const n = L.next(Object.assign({}, prev, { res: { ok: false, err: 'shipping-fee-missing' } }), w);
    assert.deepEqual([n.st, n.due, n.v], ['ready', 8000, 4]);
  });
  it('מנהל האתר קבע מחיר משלוח ← שורת משלוח ב-ord, סכום, site.total, יומן; פעם אחת; הסכום החדש נשלח לאתר גם אחרי סיום הליקוט', async () => {
    const oid = 'ordShip0001';
    const id = await bridge(oid, { shipNull: true });
    const o0 = await get(P + 'ord/' + id);
    assert.deepEqual([o0.total, o0.site.total, o0.items.some((x) => x.adj === 'ship')], [58, 58, false]);
    assert.match(o0.note, /דמי המשלוח ייקבעו באתר/);
    await ok('setOrderStatus', E1, { id, status: 'work' });
    await pickAll(id);
    await sync(id);
    assert.equal((await stOf(oid)).due, 5800);
    // האתר עצר: shipping-fee-missing
    await adm().doc(P + 'app_status/' + oid).update({ res: { ok: false, at: 'x', did: [], err: 'shipping-fee-missing', he: 'x' } });
    // מנהל האתר קבע 30 ₪ (setOrderPricing בשרת האתר כותב order_pricing ו-appShipAt)
    const ref = adm().doc(P + 'orders/' + oid);
    const before = (await ref.get()).data();
    await ref.collection('order_pricing').doc('main').update({ shippingFee: 30, total: 88, shippingFeeSetBy: 'u_mgr', shippingFeeSetAt: '2026-12-12T10:00:00.000Z' });
    await ref.update({ appShipAt: '2026-12-12T10:00:00.000Z', status: 'packing' });
    const r = await SO.onWrite(A, oid, (await ref.get()).data(), { notify: false }, before);
    assert.deepEqual([r.ok, r.total, r.ship], [true, 88, 30]);
    const o1 = await get(P + 'ord/' + id);
    const sl = o1.items.filter((x) => x.adj === 'ship');
    assert.deepEqual(sl.map((x) => [x.qty, x.price]), [[1, 30]]);
    assert.deepEqual([o1.total, o1.site.total, o1.gross], [88, 88, 88]);
    assert.equal(o1.pk.st, 'ok', 'הליקוט לא נפתח מחדש');
    const logs = (await adm().collection(P + `ord/${id}/log`).get()).docs.map((d) => d.data()).filter((x) => x.act === 'siteShip');
    assert.equal(logs.length, 1);
    // פעם אחת: אותה כתיבה שוב / כתיבה אחרת בלי שינוי appShipAt
    assert.equal((await SO.siteShip(A, oid, (await ref.get()).data())).dup, true);
    const same = (await ref.get()).data();
    assert.equal((await SO.onWrite(A, oid, same, { notify: false }, same)).skip, 'filter');
    // גשר הסטטוס: הסכום החדש נשלח (הנעילה נפתחת רק בגלל shipping-fee-missing)
    assert.equal((await sync(id)).st, 'ready');
    const s = await stOf(oid);
    assert.deepEqual([s.st, s.due, s.res.err], ['ready', 8800, 'shipping-fee-missing']);
    // אחרי שהאתר הצליח – נעול שוב
    await adm().doc(P + 'app_status/' + oid).update({ res: { ok: true, at: 'y', did: ['app_ready'] } });
    await ref.collection('order_pricing').doc('main').update({ shippingFee: 35 });
    const b2 = (await ref.get()).data();
    await ref.update({ appShipAt: '2026-12-12T11:00:00.000Z' });
    await SO.onWrite(A, oid, (await ref.get()).data(), { notify: false }, b2);
    await sync(id);
    assert.equal((await stOf(oid)).due, 8800, 'אחרי החיוב הסכום לא משתנה');
    // הזמנה שבוטלה – לא נוגעים
    await adm().doc(P + 'ord/' + id).update({ status: 'cancel' });
    assert.equal((await SO.siteShip(A, oid, (await ref.get()).data())).skip, 'closed');
  });
});
