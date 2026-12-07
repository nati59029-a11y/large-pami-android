'use strict';
// עמלות עובדים (3.12.2026, פרק 11): comm.js – הגדרות, צבירה לפי תנאי, שורות תיקון שליליות, סגירת חודש, עובד רואה רק את שלו, הרשאות בשרת.
// רץ מול האמולטור, חלק מ-test:multibiz:1 (כמו dlv.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-comm';
const MGR = 'c_mgr', E1 = 'c_e1', E2 = 'c_e2', SUPER = 'c_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
const ok = async (p) => { const r = await p; assert.equal(r.status, 'OK', r.text); return r.result; };
let env, C, n = 0;
const rid = () => 'cm' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'ע', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { orders: true },
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רותי', role: 'employee', active: true, br: ['br1'] });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 100 } });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    await b.commit();
  });
}
const cust = { name: 'דנה', phone: '050-1234567' };
async function mk(uid) {
  return (await ok(call('createOrder', uid || E1, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 10, price: 10 }] }))).id;
}
const pay = (id) => ok(call('markOrderPaid', E1, { id, method: 'cash' }));
const CFG = { cond: 'paid', fx: 5, ps: 10 };
const lines = async () => (await coll(`b/${A}/cml`)).sort((a, b) => a.at - b.at);

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
  C = require('../functions/comm.js')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('עמלות – חישוב (יחידה)', () => {
  it('אחוז לפי סוג לקוח, רווח גולמי, לקוח חדש, גבייה, זיכוי ותנאי', () => {
    const o = { status: 'paid', paid: { amt: 118 }, vm: 'inc', net: 100, gross: 118, total: 118, items: [{ pid: 'p', qty: 1, price: 118, c: 59 }] };
    assert.deepEqual(C.calc(o, { fx: 5, ps: 10 }, 'paid', 0, false, new Map(), 'skip').amt, 1500);
    assert.equal(C.calc(o, { pp: 20, ps: 10 }, 'paid', 0, false, new Map(), 'skip').amt, 2000);
    assert.equal(C.calc(Object.assign({}, o, { vm: 'ex' }), { pb: 3, pp: 20 }, 'paid', 0, false, new Map(), 'skip').amt, 300);
    assert.equal(C.calc(o, { pg: 10 }, 'paid', 0, false, new Map(), 'skip').amt, 590);
    assert.equal(C.calc(o, { nb: 20, cb: 1 }, 'paid', 0, true, new Map(), 'skip').amt, 2100);
    assert.equal(C.calc(o, { ps: 10 }, 'paid', 5000, false, new Map(), 'skip').amt, 500);
    assert.equal(C.calc(o, { fx: 5 }, 'paid', 10000, false, new Map(), 'skip').amt, 0);
    assert.equal(C.calc(Object.assign({}, o, { status: 'work', paid: null }), { fx: 5 }, 'paid', 0, false, new Map(), 'skip').amt, 0);
    assert.equal(C.calc(Object.assign({}, o, { status: 'work', paid: null }), { fx: 5 }, 'ok', 0, false, new Map(), 'skip').amt, 500);
    assert.equal(C.calc(Object.assign({}, o, { status: 'paid' }), { fx: 5 }, 'done', 0, false, new Map(), 'skip').amt, 0);
    assert.equal(C.calc(Object.assign({}, o, { status: 'cancel' }), { fx: 5 }, 'ok', 0, false, new Map(), 'skip').amt, 0);
    const t = C.tierOf([{ t: 100, b: 50 }, { t: 1000, p: 2 }], 50000);
    assert.equal(t.hit.t, 100); assert.equal(t.next.t, 1000); assert.equal(C.tierAmt(t.hit, 50000), 5000);
  });
});

describe('עמלות – שרת', () => {
  it('הגדרות – מנהל בלבד; קלט שגוי נדחה', async () => {
    assert.equal((await call('commCfg', E1, { set: CFG })).reason, 'manager-only');
    assert.equal((await call('commRep', E1, {})).reason, 'manager-only');
    assert.equal((await call('commClose', E1, { m: C.ilMonth(Date.now()) })).reason, 'manager-only');
    assert.equal((await call('commSetEmp', E1, { id: 'x', u: E1 })).reason, 'manager-only');
    assert.equal((await call('commCfg', MGR, { set: { cond: 'x' } })).reason, 'bad-cond');
    assert.equal((await call('commCfg', MGR, { set: { ps: 150 } })).reason, 'bad-rate');
    assert.equal((await call('commCfg', MGR, { set: { tiers: [{ t: 100 }] } })).reason, 'bad-tiers');
    const r = await ok(call('commCfg', MGR, { set: Object.assign({ emp: { [E2]: { ps: 20 } } }, CFG) }));
    assert.equal(r.cfg.cond, 'paid'); assert.equal(r.cfg.emp[E2].ps, 20);
    assert.ok(r.staff.some((s) => s.id === E1));
  });

  it('ברירת מחדל "שולם": לפני תשלום אין עמלה; אחרי – שורה לעובד שיצר; ביטול "שולם" – שורת תיקון שלילית, המקורית נשארת', async () => {
    await ok(call('commCfg', MGR, { set: CFG }));
    const id = await mk();
    let r = await ok(call('commRep', MGR, {}));
    assert.equal(r.E.length, 0);
    await pay(id);
    const o = await get(`b/${A}/ord/${id}`);
    const exp = Math.round(500 + Math.round(o.net * 100) * 0.1) / 100;
    r = await ok(call('commRep', MGR, {}));
    assert.equal(r.E.length, 1); assert.equal(r.E[0].u, E1); assert.equal(r.E[0].amt, exp); assert.equal(r.E[0].n, 1);
    r = await ok(call('commRep', MGR, {})); // סנכרון חוזר – בלי כפילות
    assert.equal((await lines()).length, 1);
    await ok(call('unpayOrder', MGR, { id, reason: 'טעות' }));
    r = await ok(call('commRep', MGR, {}));
    const L = await lines();
    assert.equal(L.length, 2); assert.equal(L[0].amt, Math.round(exp * 100)); assert.equal(L[1].amt, -Math.round(exp * 100));
    assert.equal(r.E[0].amt, 0);
  });

  it('זיכוי אחרי צבירה – שורה שלילית לפי החלק שזוכה', async () => {
    await ok(call('commCfg', MGR, { set: { ps: 10 } }));
    const id = await mk();
    await pay(id);
    await ok(call('commRep', MGR, {}));
    const o = await get(`b/${A}/ord/${id}`);
    const half = Math.round(o.net * 50);
    await prep((d) => d.doc(`b/${A}/ardoc/crD1`).set({ t: 'cr', ord: [id], net: half, gross: half, st: 'ok', at: Date.now(), upd: Date.now() }));
    await ok(call('commRep', MGR, {}));
    const L = await lines();
    assert.equal(L.length, 2);
    assert.equal(L[1].amt, Math.round((Math.round(o.net * 100) - half) * 0.1) - L[0].amt);
    assert.ok(L[1].amt < 0); assert.match(L[1].why, /תיקון/);
  });

  it('עובד רואה רק את שלו + התקדמות ליעד; הגדרה אישית גוברת', async () => {
    await ok(call('commCfg', MGR, { set: { ps: 10, tiers: [{ t: 50, b: 100 }, { t: 100000, p: 1 }], emp: { [E2]: { ps: 20 } } } }));
    const a = await mk(E1), b = await mk(E2);
    await pay(a); await pay(b);
    const m1 = await ok(call('commMine', E1, {}));
    const m2 = await ok(call('commMine', E2, {}));
    assert.equal(m1.on, true);
    assert.ok(m1.L.every((l) => l.ord === a)); assert.ok(m2.L.every((l) => l.ord === b));
    assert.ok(Math.abs(m2.amt - 2 * m1.amt) < 0.02);
    assert.equal(m1.hit.t, 50); assert.equal(m1.next.t, 100000); assert.equal(m1.est, 100);
    assert.equal(m1.cond, 'paid');
  });

  it('החלפת העובד המזוכה – שלילי לישן, חיובי לחדש', async () => {
    await ok(call('commCfg', MGR, { set: CFG }));
    const id = await mk();
    await pay(id);
    await ok(call('commRep', MGR, {}));
    await ok(call('commSetEmp', MGR, { id, u: E2 }));
    const r = await ok(call('commRep', MGR, {}));
    const e1 = r.E.find((e) => e.u === E1), e2 = r.E.find((e) => e.u === E2);
    assert.equal(e1.amt, 0); assert.ok(e2.amt > 0);
    assert.equal((await lines()).length, 3);
  });

  it('סגירת חודש: מדרגה נכתבת, החודש נעול, תיקון אחרי הסגירה עובר לחודש הבא; סגירה כפולה / עתידית נדחית', async () => {
    await ok(call('commCfg', MGR, { set: { fx: 5, tiers: [{ t: 1, b: 30 }] } }));
    const id = await mk();
    await pay(id);
    const m = C.ilMonth(Date.now());
    const c = await ok(call('commClose', MGR, { m }));
    assert.equal(c.tot, 35);
    assert.equal((await call('commClose', MGR, { m })).reason, 'closed');
    assert.equal((await call('commClose', MGR, { m: C.nextM(C.nextM(m)) })).reason, 'future');
    const r = await ok(call('commRep', MGR, { m }));
    assert.equal(r.closed, true); assert.equal(r.E[0].tier, 30); assert.equal(r.E[0].amt, 35);
    await ok(call('unpayOrder', MGR, { id, reason: 'טעות' }));
    const r2 = await ok(call('commRep', MGR, { m: C.nextM(m) }));
    assert.equal(r2.E[0].amt, -5);
    assert.equal((await ok(call('commRep', MGR, { m }))).E[0].amt, 35);
  });

  it('תנאי "אושר" – נצבר במעבר לבטיפול; בלי הגדרות – העובד רואה "כבוי"', async () => {
    assert.equal((await ok(call('commMine', E1, {}))).on, false);
    await ok(call('commCfg', MGR, { set: { cond: 'ok', fx: 7 } }));
    const id = await mk();
    await ok(call('setOrderStatus', E1, { id, status: 'work' }));
    assert.equal((await ok(call('commMine', E1, {}))).amt, 7);
  });
});
