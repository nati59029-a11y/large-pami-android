'use strict';
// מבצעי הקופה בהזמנות (5.12.2026): createOrder / updateOrder (lib/ord-promo.js מעל PosPromo), ordPromos, ordPromoTick, aiRecs k:'promo'.
// רץ מול האמולטור, חלק מ-test:multibiz:1 (אחרי ai-assist.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-opr';
const MGR = 'op_mgr', E1 = 'op_e1', E3 = 'op_e3', SUPER = 'op_super';
const WS = 'cWS', PR = 'cPR';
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
let env, n = 0;
const rid = () => 'op' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const get = async (p) => { let v; await prep(async (d) => { v = (await d.doc(p).get()).data(); }); return v; }; // withSecurityRulesDisabled לא מחזירה ערך
const PROMO = { n: 'הנחה 30%', type: 'pct', pct: 30, pids: ['pA'], on: true };

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'מ', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { orders: true },
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E3}`), { name: 'בלי', role: 'employee', active: true, br: ['br1'], perms: { ord: false } });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E3, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    for (const u of [MGR, E1, E3]) b.set(d.doc(`b/${A}/push_tokens/${u}`), { pushTokens: ['tok_' + u] });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 100 } });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 5, barcode: '', on: true, q: { br1: 100 } });
    b.set(d.doc(`b/${A}/cust/${WS}`), { name: 'מסעדה', phone: '0541111111', wholesale: true, at: 1, upd: 1, x: {} });
    b.set(d.doc(`b/${A}/cust/${PR}`), { name: 'רון', phone: '0502222222', at: 1, upd: 1, x: {} });
    if (opt.cp != null) b.set(d.doc(`b/${A}/cprice/${PR}_pA`), { cust: PR, pid: 'pA', p: opt.cp, vm: 'inc', n: 'עוגה', h: [], by: MGR, at: 1 });
    if (opt.promo !== false) b.set(d.doc(`b/${A}/promo/p30`), Object.assign({}, PROMO, opt.promo || {}));
    await b.commit();
  });
}
const mk = (uid, extra, items) => ok(call('createOrder', uid, Object.assign({ reqId: rid(), br: 'br1', cust: { name: 'דנה', phone: '0503333333' }, items: items || [{ pid: 'pA', qty: 2 }] }, extra || {})));

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('מבצעי הקופה בהזמנות', () => {
  beforeEach(() => seed());
  it('לקוח פרטי: המבצע מופעל בשרת, נשמר בשורה (pr), הסכום והרווח לפי המחיר בפועל; עובד ששולח את מחיר המבצע – מתקבל', async () => {
    const r = await mk(E1);
    const o = await get(`b/${A}/ord/${r.id}`);
    assert.equal(o.items[0].price, 7);
    assert.deepEqual(o.items[0].pr, { id: 'p30', n: 'הנחה 30%', op: 10 });
    assert.equal(o.total, 14);
    const r2 = await mk(E1, {}, [{ pid: 'pA', qty: 1, price: 7 }, { pid: 'pB', qty: 1 }]);
    const o2 = await get(`b/${A}/ord/${r2.id}`);
    assert.equal(o2.items[0].price, 7); assert.equal(o2.items[0].pr.id, 'p30');
    assert.equal(o2.items[1].price, 5); assert.equal(o2.items[1].pr, undefined);
    const pf = require('../functions/lib/ord-profit').profitOf(o, new Map(), 'skip');
    assert.equal(pf.profit, 600, 'רווח 14 − 8 = 6 (לפי המחיר בפועל והעלות שנשמרה)');
  });
  it('לקוח עסקי – בלי מבצע', async () => {
    const r = await mk(E1, { custId: WS, cust: { name: 'מסעדה', phone: '0541111111' } });
    const o = await get(`b/${A}/ord/${r.id}`);
    assert.equal(o.vm, 'ex');
    assert.equal(o.items[0].pr, undefined);
  });
  it('מבצע כבוי / שלא בתאריך – בלי מבצע; מחיר ידני – בלי מבצע', async () => {
    await prep((d) => d.doc(`b/${A}/promo/p30`).set({ to: '2020-01-01' }, { merge: true }));
    const o = await get(`b/${A}/ord/${(await mk(E1)).id}`);
    assert.equal(o.items[0].price, 10); assert.equal(o.items[0].pr, undefined);
    await prep((d) => d.doc(`b/${A}/promo/p30`).set(PROMO));
    const m = await get(`b/${A}/ord/${(await mk(MGR, {}, [{ pid: 'pA', qty: 1, price: 9 }])).id}`);
    assert.equal(m.items[0].price, 9); assert.equal(m.items[0].pr, undefined);
  });
  it('עריכה: שורה שלא השתנתה שומרת את המבצע של ההזמנה גם אם המבצע השתנה', async () => {
    const r = await mk(E1);
    await prep((d) => d.doc(`b/${A}/promo/p30`).set({ pct: 50 }, { merge: true }));
    await ok(call('updateOrder', E1, { id: r.id, items: [{ pid: 'pA', qty: 2, price: 7 }] }));
    const o = await get(`b/${A}/ord/${r.id}`);
    assert.equal(o.items[0].price, 7); assert.equal(o.items[0].pr.id, 'p30');
    await ok(call('updateOrder', E1, { id: r.id, items: [{ pid: 'pA', qty: 3 }] }));
    const o2 = await get(`b/${A}/ord/${r.id}`);
    assert.equal(o2.items[0].price, 5, 'שורה ששונתה – לפי המבצע הנוכחי'); assert.equal(o2.items[0].pr.op, 10);
  });
  it('ordPromos: רק המבצעים הפעילים, לעובד עם הרשאת הזמנות', async () => {
    const r = await ok(call('ordPromos', E1, {}));
    assert.deepEqual(r.L.map((x) => x.id), ['p30']);
    assert.equal((await call('ordPromos', E3, {})).status, 'PERMISSION_DENIED');
  });
});

describe('מחיר אישי מול מבצע – הנמוך גובר', () => {
  it('מחיר אישי 8, מבצע 7 → 7 (מבצע)', async () => {
    await seed({ cp: 8 });
    const o = await get(`b/${A}/ord/${(await mk(E1, { custId: PR, cust: { name: 'רון', phone: '0502222222' } })).id}`);
    assert.equal(o.items[0].price, 7); assert.equal(o.items[0].pr.op, 8);
  });
  it('מחיר אישי 6, מבצע 7 → 6 (בלי מבצע, בלי לצרף הנחות)', async () => {
    await seed({ cp: 6 });
    const o = await get(`b/${A}/ord/${(await mk(E1, { custId: PR, cust: { name: 'רון', phone: '0502222222' } })).id}`);
    assert.equal(o.items[0].price, 6); assert.equal(o.items[0].pr, undefined);
  });
});

describe('התראה על מבצע חדש (ordPromoTick) והמלצת לקוחות (aiRecs promo)', () => {
  it('ריצה ראשונה – רק סימון; מבצע חדש – התראה אחת לעובדים עם הרשאת הזמנות; מנהל מכבה', async () => {
    await seed();
    const TP = require('../functions/ord-promo.js')._core;
    const T = require('../functions/lib/tenant.js');
    const biz = await T.loadBiz(A);
    const PUSH = [];
    const send = async (tokens, msg, meta) => { PUSH.push({ msg, uid: meta && meta.uid }); return tokens.map((x) => ({ token: x, ok: true })); };
    assert.deepEqual((await TP.runTick({ bizzes: [biz], send }))[A], { init: 1 });
    assert.equal(PUSH.length, 0);
    await prep((d) => d.doc(`b/${A}/promo/p2`).set({ n: 'לחם 1+1', type: 'bxgy', buy: ['pB'], get: ['pB'], on: true }));
    const r = (await TP.runTick({ bizzes: [biz], send }))[A];
    assert.equal(r.n, 1);
    assert.deepEqual(PUSH.map((x) => x.uid).sort(), [E1, MGR].sort());
    assert.match(PUSH[0].msg.body, /לחם 1\+1/);
    await TP.runTick({ bizzes: [biz], send });
    assert.equal(PUSH.length, 2, 'פעם אחת לכל מבצע');
    await ok(call('aiCfg', MGR, { promo: false }));
    await prep((d) => d.doc(`b/${A}/promo/p3`).set({ n: 'עוד', type: 'pct', pct: 5, pids: ['pB'], on: true }));
    assert.deepEqual((await TP.runTick({ bizzes: [biz], send }))[A], { skip: 'off' });
    assert.equal((await ok(call('aiCfg', MGR, {}))).cfg.promo, false);
  });
  it('לקוחות שקונים מוצר שבמבצע – רק פרטיים, בלי שליחה', async () => {
    await seed({ promo: false });
    await mk(E1, { custId: PR, cust: { name: 'רון', phone: '0502222222' } });
    await mk(E1, { custId: WS, cust: { name: 'מסעדה', phone: '0541111111' } });
    await prep((d) => d.doc(`b/${A}/promo/p30`).set(PROMO));
    const r = await ok(call('aiRecs', E1, { k: 'promo' }));
    assert.deepEqual(r.L.map((x) => [x.custId, x.pid]), [[PR, 'pA']]);
  });
});
