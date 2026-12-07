'use strict';
// דוחות ניהוליים (3.12.2026, פרק 15): reports.js – repRun. חישוב בשרת, טווח וסניף, עמודות כספיות רק למנהל, הגבלות.
// רץ מול האמולטור, חלק מ-test:multibiz:1 (כמו dlv.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-rep';
const MGR = 'r_mgr', E1 = 'r_e1', E2 = 'r_e2', E3 = 'r_e3', SUPER = 'r_super';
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
const rid = () => 'rp' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'ד', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { orders: true },
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רותי', role: 'employee', active: true, br: ['br2'] });
    b.set(d.doc(`b/${A}/staff/${E3}`), { name: 'בלי', role: 'employee', active: true, br: ['br1'], perms: { ord: false } });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker'], [E3, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 100, br2: 5 }, min: { br1: 200 } });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    b.set(d.doc(`b/${A}/prod/pZ`), { name: 'לא נמכר', price: 3, barcode: '', on: true, q: { br1: 7 } });
    await b.commit();
  });
}
const cust = { name: 'דנה', phone: '050-1234567' };
const mk = async (uid, br, qty) => (await ok(call('createOrder', uid, { reqId: rid(), br, cust, items: [{ pid: 'pA', qty: qty || 2, price: 10 }] }))).id;
const run = (uid, r, extra) => call('repRun', uid, Object.assign({ r, from: today(), to: today() }, extra || {}));

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('דוחות ניהוליים', () => {
  it('כל הדוחות רצים למנהל ומחזירים עמודות ושורות', async () => {
    await mk(E1, 'br1'); await mk(E2, 'br2');
    for (const r of require('../functions/reports.js')._core.REPS) {
      const x = await ok(run(MGR, r));
      assert.ok(Array.isArray(x.cols) && x.cols.length, r); assert.ok(Array.isArray(x.rows), r); assert.equal(x.fin, true);
    }
  });
  it('סיכום, לפי לקוח ולפי עובד; סינון לפי סניף', async () => {
    await mk(E1, 'br1', 3); await mk(E2, 'br2', 1);
    const s = await ok(run(MGR, 'sum'));
    assert.equal(s.rows.find((x) => x.name.startsWith('הזמנות')).v, 2);
    const e = await ok(run(MGR, 'emp'));
    assert.deepEqual(e.rows.map((x) => x.name).sort(), ['דני', 'רותי']);
    assert.ok(e.rows.every((x) => typeof x.profit === 'number'));
    const b1 = await ok(run(MGR, 'emp', { br: 'br1' }));
    assert.deepEqual(b1.rows.map((x) => x.name), ['דני']);
    const c = await ok(run(MGR, 'cust'));
    assert.equal(c.rows[0].n, 2);
  });
  it('עובד: בלי עמודות כספיות, רק הסניף שלו, דוחות רווחיות חסומים; בלי הרשאת הזמנות – נחסם', async () => {
    await mk(E1, 'br1'); await mk(E2, 'br2');
    const x = await ok(run(E1, 'emp'));
    assert.equal(x.fin, false);
    assert.ok(!x.cols.some((c) => c.k === 'profit')); assert.ok(x.rows.every((r) => !('profit' in r)));
    assert.deepEqual(x.rows.map((r) => r.name), ['דני']);
    assert.equal((await run(E1, 'oprof')).reason, 'manager-only');
    assert.equal((await run(E1, 'pprof')).reason, 'manager-only');
    assert.equal((await run(E1, 'emp', { br: 'br2' })).reason, 'foreign-br');
    assert.equal((await run(E3, 'sum')).reason, 'no-perm');
    assert.equal((await call('repRun', null, { r: 'sum', from: today(), to: today() })).status, 'UNAUTHENTICATED');
  });
  it('רווחיות לפי הזמנה ולפי מוצר – לפי העלות', async () => {
    await mk(E1, 'br1', 5);
    const o = await ok(run(MGR, 'oprof'));
    assert.equal(o.rows.length, 1); assert.ok(o.rows[0].cost > 0); assert.ok(o.rows[0].profit > 0);
    const p = await ok(run(MGR, 'pprof'));
    assert.equal(p.rows[0].name, 'עוגה'); assert.equal(p.rows[0].q, 5); assert.equal(p.rows[0].cost, 20);
  });
  it('פתוחות, לא שולמו, ביטולים וזיכויים, פופולריים, ללא תנועה, חוסרים, באיחור', async () => {
    const a = await mk(E1, 'br1'), b = await mk(E1, 'br1');
    await ok(call('cancelOrder', E1, { id: b, reason: 'לקוח ביטל' }));
    assert.equal((await ok(run(MGR, 'open'))).rows.length, 1);
    assert.equal((await ok(run(MGR, 'unpaid'))).rows.length, 1);
    const cx = await ok(run(MGR, 'cx'));
    assert.equal(cx.rows.length, 1); assert.equal(cx.rows[0].why, 'לקוח ביטל');
    assert.equal((await ok(run(MGR, 'pop'))).rows[0].name, 'עוגה');
    assert.deepEqual((await ok(run(MGR, 'dead'))).rows.map((r) => r.name), ['לא נמכר']);
    const sh = await ok(run(MGR, 'short', { br: 'br1' }));
    assert.equal(sh.rows.length, 1); assert.equal(sh.rows[0].min, 200);
    await prep((d) => d.doc(`b/${A}/ord/${a}`).update({ dv: { tp: 'our', d: '2026-01-02', st: 'wait' } }));
    const lt = await ok(run(MGR, 'late'));
    assert.equal(lt.rows.length, 1); assert.ok(lt.rows[0].late > 0);
  });
  it('קלט: דוח לא מוכר, טווח הפוך, יותר משנה, סניף לא קיים', async () => {
    assert.equal((await run(MGR, 'x')).reason, 'bad-rep');
    assert.equal((await call('repRun', MGR, { r: 'sum', from: '2026-05-02', to: '2026-05-01' })).reason, 'bad-date');
    assert.equal((await call('repRun', MGR, { r: 'sum', from: '2024-01-01', to: '2026-05-01' })).reason, 'bad-date');
    assert.equal((await run(MGR, 'sum', { br: 'zz9' })).reason, 'bad-br');
  });
});
