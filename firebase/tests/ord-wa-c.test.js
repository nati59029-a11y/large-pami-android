'use strict';
// חלק ג (7.12.2026): הודעות ווטסאפ ללקוח לפי סטטוס ההזמנה (ord-notify.js). השליחה – ספק מדומה (o.send), בלי פנייה לרשת.
// רץ בתוך התהליך מול אמולטור Firestore. גם: התבניות החדשות ב-wa-es.js (kind 'ord') ו-setOrderCfg { wn }.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-owc';
let env, T, NC, WE;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function logs(oid) { let v = []; await prep(async (d) => { v = (await d.collection(`b/${A}/ord/${oid}/log`).where('act', '==', 'wa').get()).docs.map((x) => x.data()); }); return v; }
const inBiz = async (fn) => { const b = await T.loadBiz(A); return T.runInBiz({ bizId: A, prefix: T.bizPrefix(b), biz: b }, () => fn(T.tdb())); };
const sent = [];
const send = async (tok, pnid, to, payload) => { sent.push({ tok, pnid, to, payload }); return { wamid: 'wamid.' + sent.length }; };
const fail = async () => { const e = new Error('x'); e.details = { reason: 'wa-rejected' }; throw e; };
const ORD = (extra) => Object.assign({ no: 7, status: 'new', cust: { name: 'דנה', phone: '0501234567' }, total: 50, gross: 50, vm: 'inc', items: [] }, extra || {});
const run = (oid, a, b, s) => inBiz(() => NC.onOrd(oid, a, b, { token: 'GLOBAL', send: s || send }));
const ALL = { new: 'lp_os_new_v1', ok: 'lp_os_ok_v1', rdy: 'lp_os_rdy_v1', out: 'lp_os_out_v1', done: 'lp_os_done_v1', bal: 'lp_os_bal_v1', when: 'lp_os_when_v1' };

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  T = require('../functions/lib/tenant');
  NC = require('../functions/ord-notify')._core;
  WE = require('../functions/lib/wa-es');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(async () => {
  sent.length = 0;
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), { name: 'ס', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true } });
    b.set(d.doc(`b/${A}/sec_cfg/wa`), { pnid: '777000111' });
    b.set(d.doc(`b/${A}/ordcfg/main`), { wn: { new: true, ok: true, out: true, done: true, bal: true, when: true, rdy: true }, owt: ALL });
    await b.commit();
  });
});

describe('חלק ג: אירועים לפי שינוי בהזמנה (evOf)', () => {
  const E = (a, b) => NC.evOf(a, b);
  it('מעברים', () => {
    assert.deepEqual(E(null, ORD()), ['new']);
    assert.deepEqual(E(ORD(), ORD({ status: 'work' })), ['ok']);
    assert.deepEqual(E(ORD({ status: 'paid' }), ORD({ status: 'out' })), ['out']);
    assert.deepEqual(E(ORD({ status: 'work' }), ORD({ status: 'wait_pay', shp: { at: 1 } })), ['out', 'bal']);
    assert.deepEqual(E(ORD({ status: 'out' }), ORD({ status: 'done' })), ['done']);
    assert.deepEqual(E(ORD({ dv: { tp: 'self', st: 'wait' } }), ORD({ dv: { tp: 'self', st: 'ready' } })), ['rdy']);
    assert.deepEqual(E(ORD({ web: { ship: 'pick' } }), ORD({ web: { ship: 'pick' }, pk: { st: 'ok' } })), ['rdy']);
    assert.deepEqual(E(ORD({ dv: { d: '2026-12-10' } }), ORD({ dv: { d: '2026-12-12', w1: '10:00', w2: '12:00' } })), ['when']);
    assert.deepEqual(E(ORD({ dv: {} }), ORD({ dv: { d: '2026-12-12' } })), [], 'קביעה ראשונה של מועד – לא "שינוי"');
    assert.deepEqual(E(ORD(), ORD({ note: 'x' })), []);
  });
});

describe('חלק ג: שליחה ותיעוד', () => {
  it('הזמנה חדשה: תבנית מאושרת, פרמטרים, בלי מסמך; תיעוד ביומן עם מזהה ההודעה; פעם אחת בלבד', async () => {
    const r = await run('o1', null, ORD());
    assert.deepEqual(r, [{ ev: 'new', ok: true, why: '' }]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].tok, 'GLOBAL'); assert.equal(sent[0].pnid, '777000111'); assert.equal(sent[0].to, '972501234567');
    assert.deepEqual(sent[0].payload, { tpl: { name: 'lp_os_new_v1', lang: 'he', params: ['דנה', '7', '₪50.00'] } });
    const L = await logs('o1');
    assert.equal(L.length, 1); assert.equal(L[0].ok, true); assert.match(L[0].note, /התקבלה בווטסאפ \(wamid\.1\)/);
    assert.ok(!/נקרא|נשלח /.test(L[0].note));
    assert.deepEqual(await run('o1', null, ORD()), [], 'טריגר כפול – בלי הודעה שנייה');
    assert.equal(sent.length, 1);
  });

  it('הודעה כבויה – לא נשלח ולא מתועד; כל ההודעות כבויות – כלום', async () => {
    await prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ wn: { new: false, ok: true }, owt: ALL }));
    assert.deepEqual(await run('o2', null, ORD()), []);
    await prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ owt: ALL }));
    assert.deepEqual(await run('o2', ORD(), ORD({ status: 'work' })), []);
    assert.equal(sent.length, 0);
    assert.equal((await logs('o2')).length, 0);
  });

  it('אין תבנית מאושרת / אין חיבור / "עצור הכל" / שירות דחה – לא נשלח, והסיבה מתועדת', async () => {
    await prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ wn: { ok: true, out: true, done: true }, owt: { out: 'lp_os_out_v1', done: 'lp_os_done_v1' } }));
    assert.deepEqual(await run('o3', ORD(), ORD({ status: 'work' })), [{ ev: 'ok', ok: false, why: 'no-tpl' }]);
    assert.match((await logs('o3'))[0].note, /לא נשלחה – אין תבנית מאושרת/);
    await prep((d) => d.doc(`b/${A}/sec_cfg/wa`).set({ pnid: '777000111', stop: { on: true } }));
    assert.equal((await run('o4', ORD({ status: 'paid' }), ORD({ status: 'out' })))[0].why, 'stopped');
    await prep((d) => d.doc(`b/${A}/sec_cfg/wa`).set({}));
    assert.equal((await run('o5', ORD({ status: 'paid' }), ORD({ status: 'out' })))[0].why, 'no-wa');
    await prep((d) => d.doc(`b/${A}/sec_cfg/wa`).set({ pnid: '777000111' }));
    const f = await run('o6', ORD({ status: 'out' }), ORD({ status: 'done' }), fail);
    assert.equal(f[0].ok, false); assert.equal(f[0].why, 'wa-rejected');
    assert.equal(sent.length, 0);
  });

  it('יתרה לתשלום ושינוי מועד – הסכום והמועד בפרמטרים', async () => {
    await run('o7', ORD({ status: 'work' }), ORD({ status: 'wait_pay', gross: 80 }));
    assert.deepEqual(sent[0].payload.tpl.params, ['דנה', '7', '₪80.00']);
    await run('o7', ORD({ dv: { d: '2026-12-10' } }), ORD({ dv: { d: '2026-12-12', w1: '10:00', w2: '12:00' } }));
    assert.deepEqual(sent[1].payload.tpl.params, ['דנה', '7', '12/12/2026 10:00–12:00']);
    await run('o7', ORD({ dv: { d: '2026-12-12', w1: '10:00', w2: '12:00' } }), ORD({ dv: { d: '2026-12-14' } }));
    assert.equal(sent.length, 3, 'מועד אחר – הודעה נוספת');
  });
});

describe('חלק ג: תבניות והגדרות', () => {
  it('סט התבניות: 7 תבניות הזמנה בלי מסמך; אישור Meta → ordcfg/main.owt (רק מקום ריק); דחייה – יוצאת', async () => {
    const os = WE.TEMPLATES.filter((t) => t.kind === 'ord');
    assert.deepEqual(os.map((t) => t.key).sort(), [...NC.EV].sort());
    assert.ok(os.every((t) => t.doc === false));
    await prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ owt: { ok: 'my_own_tpl' }, vat: 18 }));
    await inBiz((db) => WE.applyStatuses(db, [{ name: 'lp_os_new_v1', status: 'APPROVED' }, { name: 'lp_os_ok_v1', status: 'APPROVED' }], 1));
    let c = await get(`b/${A}/ordcfg/main`);
    assert.deepEqual(c.owt, { ok: 'my_own_tpl', new: 'lp_os_new_v1' }); assert.equal(c.vat, 18);
    await inBiz((db) => WE.applyStatuses(db, [{ name: 'lp_os_new_v1', status: 'REJECTED' }], 2));
    c = await get(`b/${A}/ordcfg/main`);
    assert.deepEqual(c.owt, { ok: 'my_own_tpl' });
  });
});
