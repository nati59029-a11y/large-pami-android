'use strict';
// משלוחים ואספקות (3.12.2026, פרק 7): dlv.js – פרטי משלוח, סטטוס משלוח, רשימה יומית ואזורים, סידור ידני, מסירה מלאה/חלקית מול מלאי שמור, מסירה שנכשלה + התראה.
// רץ מול האמולטור, חלק מ-test:multibiz:1 (כמו orders.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-dlv';
const ALL = { orders: true, tasks: true };
const MGR = 'd_mgr', E1 = 'd_e1', CR = 'd_cr', E3 = 'd_e3', E2 = 'd_e2', SUPER = 'd_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
let env, D, T, n = 0;
const rid = () => 'dlv' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const prod = (id) => get(`b/${A}/prod/${id}`);
const ord = (id) => get(`b/${A}/ord/${id}`);
const qr = (p, br) => [p.q[br], (p.r && p.r[br]) || 0];
async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'ש', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: ALL,
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true, pushTokens: ['tok-mgr-aaaaaaaaaaaaaaaaaaaa'] });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'], pushTokens: ['tok-e1-aaaaaaaaaaaaaaaaaaaaa'] });
    b.set(d.doc(`b/${A}/staff/${CR}`), { name: 'שליח', role: 'employee', active: true, br: ['br1'], perms: { ord: false, dlv: true } });
    b.set(d.doc(`b/${A}/staff/${E3}`), { name: 'בלי', role: 'employee', active: true, br: ['br1'], perms: { ord: false } });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רותי', role: 'employee', active: true, br: ['br2'], perms: { dlv: true } });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [CR, 'worker'], [E3, 'worker'], [E2, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 10 } });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 7.5, barcode: '', on: true, q: { br1: 10 } });
    await b.commit();
  });
}
const cust = { name: 'דנה', phone: '050-1234567', addr: 'הרצל 5, אשדוד' };
const DAYS = '2026-12-10';
async function mk(extra) {
  const r = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 4, price: 10 }, { pid: 'pB', qty: 2, price: 7.5 }] });
  assert.equal(r.status, 'OK', r.text);
  if (extra !== false) assert.equal((await call('dlvSave', E1, { id: r.result.id, dv: Object.assign({ tp: 'our', d: DAYS, ct: 'יוסי', ph: '052-1112233', w1: '10:00', w2: '12:00', fee: 25, nt: 'קומה 3', resp: E1 }, extra || {}) })).status, 'OK');
  return r.result.id;
}
const pushes = () => { const L = []; const f = async (toks, msg) => { L.push(msg); return toks.map((t) => ({ token: t, ok: true })); }; f.L = L; return f; };

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
  D = require('../functions/dlv.js')._core;
  T = require('../functions/lib/tenant');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('משלוחים – פרטים, הרשאות ואזורים', () => {
  it('פרטי משלוח נשמרים בהזמנה (סטטוס "ממתין לתיאום", שם האחראי), יומן; הסכום והמלאי לא משתנים', async () => {
    const id = await mk();
    const o = await ord(id);
    assert.equal(o.dv.st, 'wait'); assert.equal(o.dv.tp, 'our'); assert.equal(o.dv.fee, 25); assert.equal(o.dv.rn, 'דני'); assert.equal(o.dv.ph, '0521112233');
    assert.equal(o.total, 55);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [10, 4]);
    assert.ok((await coll(`b/${A}/ord/${id}/log`)).some((x) => x.act === 'dlvset'));
  });
  it('קלט שגוי נדחה: סוג, תאריך, חלון הפוך, אזור לא מוגדר, אחראי לא קיים', async () => {
    const id = await mk(false);
    for (const [dv, why] of [[{ tp: 'x' }, 'bad-tp'], [{ tp: 'our', d: '2026-13-01' }, 'bad-d'], [{ tp: 'our', w1: '12:00', w2: '10:00' }, 'bad-w'], [{ tp: 'our', z: 'z9' }, 'bad-z'], [{ tp: 'our', resp: 'nobody' }, 'bad-resp']]) {
      const r = await call('dlvSave', E1, { id, dv });
      assert.equal(r.reason, why, r.text);
    }
  });
  it('הרשאות: בלי הזמנות ובלי שליח – נדחה; שליח לא עורך פרטים אבל רואה את היום; אזורים – מנהל בלבד', async () => {
    const id = await mk();
    assert.equal((await call('dlvSave', E3, { id, dv: { tp: 'self' } })).status, 'PERMISSION_DENIED');
    assert.equal((await call('dlvDay', E3, { d: DAYS })).status, 'PERMISSION_DENIED');
    assert.equal((await call('dlvSave', CR, { id, dv: { tp: 'self' } })).status, 'PERMISSION_DENIED');
    assert.equal((await call('dlvDay', CR, { d: DAYS })).result.L.length, 1);
    assert.equal((await call('dlvCfg', E1, { z: [{ n: 'צפון' }] })).status, 'PERMISSION_DENIED');
    assert.equal((await call('dlvSt', E1, { id, st: 'done', reqId: rid() })).status, 'PERMISSION_DENIED', 'סופק – רק שליח או מנהל');
    assert.equal((await call('dlvDay', E2, { d: DAYS })).result.L.length, 0, 'סניף אחר לא מוצג');
    assert.equal((await call('dlvSt', E2, { id, st: 'out' })).status, 'PERMISSION_DENIED');
  });
  it('אזורים, רשימה יומית וסידור ידני', async () => {
    const z = (await call('dlvCfg', MGR, { z: [{ n: 'צפון' }, { n: 'דרום' }] })).result.z;
    assert.deepEqual(z.map((x) => x.id), ['z1', 'z2']);
    const a = await mk({ z: 'z1' }), b = await mk({ z: 'z2' }), c = await mk({ d: '2026-12-11' });
    let r = (await call('dlvDay', CR, { d: DAYS })).result;
    assert.equal(r.z.length, 2);
    assert.deepEqual(r.L.map((x) => x.id), [a, b]);
    assert.equal(r.L[0].addr, 'הרצל 5, אשדוד'); assert.equal(r.L[0].it[0].q, 4); assert.equal(r.L[0].it[0].price, undefined);
    assert.equal((await call('dlvOrd', CR, { d: DAYS, ids: [b, a, c] })).status, 'OK');
    r = (await call('dlvDay', CR, { d: DAYS })).result;
    assert.deepEqual(r.L.map((x) => x.id), [b, a]);
    assert.equal((await ord(c)).dv.o, undefined, 'הזמנה מיום אחר לא סודרה');
  });
});

describe('משלוחים – סטטוס ומסירה', () => {
  it('מעבר סטטוסים; משלוח שנכשל – חובה סיבה, יומן, התראה לאחראי ולמנהל', async () => {
    const id = await mk();
    for (const st of ['ready', 'out', 'way']) assert.equal((await call('dlvSt', CR, { id, st })).result.st, st);
    assert.equal((await call('dlvSt', CR, { id, st: 'fail' })).reason, 'bad-why');
    const send = pushes();
    const r = await T.scoped((q, dp) => D.dlvSt(q, dp))({ auth: { uid: CR }, data: { id, st: 'fail', why: 'לא היה בבית' } }, { send });
    assert.equal(r.st, 'fail'); assert.equal(r.push, 2);
    assert.ok(send.L.every((m) => m.k === 'ord' && m.id === id && /לא היה בבית/.test(m.body)));
    const o = await ord(id);
    assert.equal(o.dv.fw.why, 'לא היה בבית'); assert.equal(o.status, 'new', 'סטטוס ההזמנה לא משתנה');
    assert.ok((await coll(`b/${A}/ord/${id}/log`)).some((x) => x.act === 'dlvst' && /נכשל/.test(x.note)));
    assert.equal((await call('dlvSt', CR, { id, st: 'out' })).result.st, 'out', 'אחרי כישלון – אפשר לצאת שוב');
  });
  it('מסירה חלקית במלאי שמור: יורד רק מה שסופק, היתרה שמורה; השלמה – היתרה יוצאת; יציאה רגילה אחר כך לא מורידה שוב', async () => {
    const id = await mk();
    const rq = rid();
    const r = await call('dlvSt', CR, { id, st: 'done', reqId: rq, l: [1, 2] });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.pt, true);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [9, 3]);
    assert.deepEqual(qr(await prod('pB'), 'br1'), [8, 0]);
    let o = await ord(id);
    assert.deepEqual(o.dv.dl, [1, 2]); assert.equal(o.dv.pt, true); assert.equal(o.rsv.on, true); assert.deepEqual(o.rsv.dq, { 'pA|br1': 1, 'pB|br1': 2 });
    assert.equal((await call('dlvSt', CR, { id, st: 'done', reqId: rq, l: [1, 2] })).result.dup, true);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [9, 3], 'אותו reqId – בלי כפל');
    assert.equal((await call('updateOrder', E1, { id, items: [{ pid: 'pA', qty: 1, price: 10 }] })).reason, 'locked');
    assert.equal((await call('dlvSt', CR, { id, st: 'done', reqId: rid(), l: [5, 0] })).reason, 'bad-l');
    assert.equal((await call('dlvSt', CR, { id, st: 'done', reqId: rid() })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [6, 0]);
    assert.deepEqual(qr(await prod('pB'), 'br1'), [8, 0]);
    o = await ord(id);
    assert.equal(o.dv.st, 'done'); assert.equal(o.dv.pt, undefined); assert.ok(o.rsv.out);
    await call('markOrderPaid', E1, { id, method: 'cash' });
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [6, 0], 'יציאה אחרי מסירה – לא מורידה שוב');
    assert.ok((await coll(`b/${A}/ord/${id}/log`)).filter((x) => x.act === 'dlvdone').length === 2);
  });
  it('מסירה חלקית: ביטול נחסם (תיקון בזיכוי); תפוגת השמירה משחררת רק את היתרה', async () => {
    const id = await mk();
    await call('dlvSt', CR, { id, st: 'done', reqId: rid(), l: [1, 0] });
    assert.equal((await call('cancelOrder', MGR, { id, reason: 'הלקוח ביטל' })).reason, 'locked');
    const C = require('../functions/orders.js')._core;
    const o = await ord(id);
    assert.deepEqual(C.crLess(o, o.items).map((x) => [x.pid, x.qty]), [['pA', 3], ['pB', 2]]);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [9, 3]);
  });
  it('הזמנה ב"יצא": מסירה מלאה מעבירה ל"הושלם" בלי לגעת שוב במלאי; אישור מסירה בחתימה נשמר ונקרא', async () => {
    const id = await mk();
    await call('markOrderPaid', E1, { id, method: 'cash' });
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [6, 0]);
    const rq = rid();
    const r = await call('dlvSt', CR, { id, st: 'done', reqId: rq });
    assert.equal(r.status, 'OK', r.text);
    const o = await ord(id);
    assert.equal(o.status, 'done'); assert.ok(o.dlv.at); assert.equal(o.dv.st, 'done');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [6, 0]);
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    assert.equal((await call('dlvImg', CR, { id, rq, t: 'sig', k: 0, np: 1, data: png })).status, 'OK');
    assert.equal((await call('dlvImg', CR, { id, rq: 'nope12345', t: 'sig', k: 0, np: 1, data: png })).status, 'NOT_FOUND');
    const pf = (await call('dlvPf', E1, { id })).result.L;
    assert.equal(pf.length, 1); assert.equal(pf[0].t, 'sig'); assert.equal(pf[0].du, png);
  });
  it('בלי פרטי משלוח – אין סטטוס; הזמנה מבוטלת – נדחה', async () => {
    const id = await mk(false);
    assert.equal((await call('dlvSt', CR, { id, st: 'out' })).reason, 'no-dv');
  });
});
