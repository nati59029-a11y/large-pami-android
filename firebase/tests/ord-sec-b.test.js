'use strict';
// חלק ב (7.12.2026): הזמנה מהמזכירה – "לבדיקה" לשורה שזוהתה לא בוודאות, מקור (mail / wa), אישור עם סיכום, ואישור שורה (ordLineOk).
// רץ בתוך התהליך מול אמולטור Firestore (כמו sec-ord-create.test.js). אין פנייה לרשת.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-osb';
const MAIL = 'g' + 'b'.repeat(30);
const MGR = 'osb_mgr', E1 = 'osb_e1', E2 = 'osb_e2';
let env, T, CORE, SO, NC;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
const inBiz = async (fn) => { const b = await T.loadBiz(A); return T.runInBiz({ bizId: A, prefix: T.bizPrefix(b), biz: b }, () => fn(T.tdb())); };
const okLine = (id, qty, extra) => Object.assign({ txt: 'x', qty, unit: '', st: 'ok', block: false, id, name: 'עוגה', pr: 1, sum: qty }, extra || {});
const secOrd = (extra) => Object.assign({ in: MAIL, ch: 'mail', thr: 't1', to: 'c@c.example', custId: 'c1', br: 'br1', ver: 1, st: 'mgr', blk: [], nBlock: 0, lines: [okLine('pA', 2, { chk: true }), okLine('pB', 1, { name: 'לחם' })], total: 3 }, extra || {});
async function make(o) { await prep((d) => d.doc(`b/${A}/sec_ord/${o.in}`).set(o)); return inBiz((db) => CORE.ordCreateFromSec(db, o)); }
const req = (uid, data) => ({ auth: { uid, token: { email: uid + '@x.invalid' } }, data });
async function lineOk(uid, data) { try { return { ok: true, r: await NC.call.ordLineOk(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason }; } }

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  T = require('../functions/lib/tenant');
  CORE = require('../functions/secretary-google')._core;
  SO = require('../functions/lib/sec-ord');
  NC = require('../functions/ord-notify')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(async () => {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), { name: 'ס', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true, secretary: true },
      org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, on: true, q: { br1: 5 } });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 4, on: true, q: { br1: 5 } });
    b.set(d.doc(`b/${A}/cust/c1`), { name: 'דנה', phone: '0501234567' });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רון', role: 'employee', active: true, br: ['br2'] });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    await b.commit();
  });
});

describe('חלק ב: הזמנה מהמזכירה', () => {
  it('זיהוי לא בוודאות (כמה מוצרים מתאימים) – chk בשורת הטיוטה; בחירת מוצר מפורשת / התאמה יחידה – בלי chk', () => {
    const P = [{ id: 'p1', name: 'עוגת שוקולד', price: 30, on: true }, { id: 'p2', name: 'עוגת שוקולד גדולה', price: 50, on: true }, { id: 'p3', name: 'לחם', price: 8, on: true }];
    assert.equal(SO.line({ txt: 'עוגת שוקולד', qty: 1 }, P, { br: '_' }).chk, true);
    assert.equal(SO.line({ txt: 'לחם', qty: 1 }, P, { br: '_' }).chk, undefined);
    assert.equal(SO.line({ txt: 'x', qty: 1, pid: 'p1' }, P, { br: '_' }).chk, undefined);
  });

  it('ההזמנה נכנסת כ"חדשה", src mail, ord.chk = המוצרים לבדיקה; ערוץ wa – src wa', async () => {
    const r = await make(secOrd());
    const d = await get(`b/${A}/ord/${r.id}`);
    assert.equal(d.status, 'new'); assert.equal(d.src, 'mail'); assert.deepEqual(d.sec, { in: MAIL, ch: 'mail' });
    assert.deepEqual(d.chk, ['pA']);
    const M2 = 'g' + 'c'.repeat(30);
    const r2 = await make(secOrd({ in: M2, ch: 'wa', lines: [okLine('pB', 1)] }));
    const d2 = await get(`b/${A}/ord/${r2.id}`);
    assert.equal(d2.src, 'wa'); assert.deepEqual(d2.sec, { in: M2, ch: 'wa' }); assert.equal(d2.chk, undefined);
  });

  it('אישור ללקוח: "קיבלנו את ההזמנה" עם מספר, סיכום שורות וסכום', () => {
    const t = CORE.cfmText({ no: 17, total: 24, gross: 24 }, [okLine('pA', 2, { unit: 'יח' }), { st: 'pick', txt: 'משהו' }]);
    assert.match(t, /קיבלנו את ההזמנה/);
    assert.ok(t.includes('מספר הזמנה: 17'));
    assert.ok(t.includes('- עוגה × 2 יח'));
    assert.ok(!t.includes('משהו'), 'שורה שלא זוהתה לא בסיכום');
    assert.ok(t.includes('סה"כ: ₪24'));
  });

  it('ordLineOk: עובד בסניף מאשר שורה, הרשימה מתרוקנת ונמחקת, יומן; סניף אחר – נדחה; שוב – no-chk', async () => {
    const r = await make(secOrd({ lines: [okLine('pA', 2, { chk: true }), okLine('pB', 1, { name: 'לחם', chk: true })] }));
    assert.deepEqual((await get(`b/${A}/ord/${r.id}`)).chk, ['pA', 'pB']);
    const x = await lineOk(E2, { id: r.id, pid: 'pA' });
    assert.equal(x.ok, false); assert.equal(x.reason, 'foreign-br');
    const a = await lineOk(E1, { id: r.id, pid: 'pA' });
    assert.ok(a.ok, JSON.stringify(a)); assert.equal(a.r.left, 1);
    assert.deepEqual((await get(`b/${A}/ord/${r.id}`)).chk, ['pB']);
    assert.equal((await lineOk(E1, { id: r.id, pid: 'pA' })).reason, 'no-chk');
    assert.equal((await lineOk(MGR, { id: r.id, pid: 'pB' })).r.left, 0);
    assert.equal((await get(`b/${A}/ord/${r.id}`)).chk, undefined);
    let n = 0; await prep(async (d) => { n = (await d.collection(`b/${A}/ord/${r.id}/log`).where('act', '==', 'chk').get()).size; });
    assert.equal(n, 2);
  });
});
