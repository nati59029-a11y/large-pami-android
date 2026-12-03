'use strict';
// מלאי שמור (2.12.2026, החלטות בעל העסק 1–7): orders.js (rv, rsv, prod.r, rsvExit) + ord-rsv.js (תפוגה, ordRsvTick – הליבה runAll עם שעון מדומה).
// רץ מול האמולטור, חלק מ-test:multibiz:1 (כמו orders.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-rsv';
const ALL = { orders: true, tasks: true };
const MGR = 'v_mgr', E1 = 'v_e1', SUPER = 'v_super';
const DAY = 864e5;
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
let env, R, n = 0;
const rid = () => 'rsv' + Date.now().toString(36) + (n++) + 'xx';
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
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: MGR, role: 'manager', active: true, pushTokens: ['tok-mgr-aaaaaaaaaaaaaaaaaaaa'] });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true, br: ['br1'] });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 5, br2: 0 } });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 7.5, barcode: '', on: true, q: { br1: 0, br2: 10 } });
    await b.commit();
  });
}
const cust = { name: 'דנה', phone: '050-1234567' };
const mk = (items, u) => call('createOrder', u || E1, { reqId: rid(), br: 'br1', cust, items });
const pushes = () => { const L = []; const f = async (toks, msg) => { L.push(msg); return toks.map((t) => ({ token: t, ok: true })); }; f.L = L; return f; };

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
  R = require('../functions/ord-rsv.js')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('מלאי שמור – יצירה, עריכה, ביטול', () => {
  it('הזמנה חדשה: q לא יורד, r עולה, rv:1 ו-rsv.on; stockLog rsv עם delta 0', async () => {
    const r = await mk([{ pid: 'pA', qty: 2, price: 10 }]);
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.warn, []);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 2]);
    const o = await ord(r.result.id);
    assert.equal(o.rv, 1); assert.equal(o.rsv.on, true); assert.equal(typeof o.rsv.at, 'number');
    const L = (await coll(`b/${A}/stockLog`)).filter((x) => x.ord === r.result.id);
    assert.deepEqual(L.map((x) => [x.why, x.br, x.delta, x.rd]), [['rsv', 'br1', 0, 2]]);
    assert.equal((await coll(`b/${A}/xfer`)).length, 0, 'אין העברה לפני שהסחורה יוצאת');
  });
  it('חריגה מהזמין – אזהרה בלבד, הזמין יורד מתחת לאפס (החלטה 4)', async () => {
    await prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ src: { br1: 'br1' } }));
    assert.equal((await mk([{ pid: 'pA', qty: 4, price: 10 }])).result.warn.length, 0);
    const r = await mk([{ pid: 'pA', qty: 3, price: 10 }]);
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.warn.length, 1); assert.equal(r.result.warn[0].q, -2); assert.equal(r.result.warn[0].br, 'br1');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 7]);
  });
  it('"לפי המלאי" לפי הזמין: השמור בסניף 1 לא נספר – ההזמנה הבאה נשמרת מסניף 2', async () => {
    await prep((d) => d.doc(`b/${A}/prod/pB`).set({ q: { br1: 3, br2: 10 } }, { merge: true }));
    await mk([{ pid: 'pB', qty: 3, price: 7.5 }]);
    const r = await mk([{ pid: 'pB', qty: 2, price: 7.5 }]);
    assert.equal((await ord(r.result.id)).items[0].from, 'br2');
    const p = await prod('pB');
    assert.deepEqual([qr(p, 'br1'), qr(p, 'br2')], [[3, 3], [10, 2]]);
  });
  it('עריכה: הגדלה שומרת עוד, הקטנה משחררת, הסרה משחררת הכול', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    assert.equal((await call('updateOrder', E1, { id, items: [{ pid: 'pA', qty: 4, price: 10 }] })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 4]);
    await call('updateOrder', E1, { id, items: [{ pid: 'pA', qty: 1, price: 10 }] });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 1]);
    await call('updateOrder', E1, { id, items: [{ n: 'משלוח', qty: 1, price: 15 }] });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    assert.equal((await ord(id)).rsv.on, true);
  });
  it('ביטול לפני יציאה: השמירה משתחררת, q לא זז, rsv.cx ויומן', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    assert.equal((await call('cancelOrder', E1, { id, reason: 'טעות' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    const o = await ord(id);
    assert.equal(o.rsv.on, false); assert.equal(typeof o.rsv.cx, 'number');
    assert.ok((await coll(`b/${A}/ord/${id}/log`)).some((x) => x.act === 'cancel' && /שוחרר/.test(x.note)));
    assert.ok((await coll(`b/${A}/stockLog`)).some((x) => x.ord === id && x.why === 'rsvcancel' && x.rd === -2));
  });
});

describe('מלאי שמור – יציאת הסחורה', () => {
  it('"שולם" לא מוריד; "יצא" – q יורד, השמירה משתחררת, rsv.out; ביטול אחרי יציאה – המלאי חוזר (כמו קודם)', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    await call('markOrderPaid', E1, { id, method: 'cash' });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 2]);
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [3, 0]);
    const o = await ord(id);
    assert.equal(o.rsv.on, false); assert.equal(typeof o.rsv.out, 'number');
    const L = (await coll(`b/${A}/stockLog`)).filter((x) => x.ord === id).map((x) => x.why + ':' + x.delta + ':' + (x.rd || 0)).sort();
    assert.deepEqual(L, ['order:-2:0', 'rsv:0:2', 'rsvout:0:-2']);
    // "הושלם" אחרי "יצא" – לא מוריד שוב
    assert.equal((await call('setOrderStatus', E1, { id, status: 'done' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [3, 0]);
  });
  it('ביטול הזמנה ב"יצא" – המלאי הפיזי חוזר, r לא זז (החלטה 21 / קודם)', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    await call('markOrderPaid', E1, { id, method: 'cash' });
    await call('setOrderStatus', E1, { id, status: 'out' });
    assert.equal((await call('cancelOrder', E1, { id, reason: 'החזרה' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
  });
  it('"שולם" → "הושלם" בלי "יצא" – q יורד פעם אחת', async () => {
    const id = (await mk([{ pid: 'pA', qty: 1, price: 10 }])).result.id;
    await call('markOrderPaid', E1, { id, method: 'cash' });
    assert.equal((await call('setOrderStatus', E1, { id, status: 'done' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [4, 0]);
  });
  it('שורה מסניף אחר: השמירה בסניף המקור; ביציאה xout/xin/order ורשומת xfer', async () => {
    const id = (await mk([{ pid: 'pB', qty: 4, price: 7.5 }])).result.id;
    let p = await prod('pB');
    assert.deepEqual([qr(p, 'br1'), qr(p, 'br2')], [[0, 0], [10, 4]]);
    await call('markOrderPaid', E1, { id, method: 'cash' });
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    p = await prod('pB');
    assert.deepEqual([qr(p, 'br1'), qr(p, 'br2')], [[0, 0], [6, 0]]);
    const L = (await coll(`b/${A}/stockLog`)).filter((x) => x.ord === id && x.delta).map((x) => x.why + ':' + x.br + ':' + x.delta).sort();
    assert.deepEqual(L, ['order:br1:-4', 'xin:br1:4', 'xout:br2:-4']);
    const X = await coll(`b/${A}/xfer`);
    assert.equal(X.length, 1); assert.deepEqual([X[0].from, X[0].to, X[0].qty, X[0].ord], ['br2', 'br1', 4, id]);
  });
  it('הזמנה ישנה (בלי rv, המלאי כבר ירד ביצירה): "יצא" לא נוגע במלאי, ביטול מחזיר q, עריכה – לפי ההפרש ב-q', async () => {
    const now = Date.now();
    await prep(async (d) => {
      await d.doc(`b/${A}/prod/pA`).set({ q: { br1: 3 } }, { merge: true });
      for (const k of ['o1', 'o2']) await d.doc(`b/${A}/ord/old_${k}`).set({ no: 90, src: 'staff', br: 'br1', cust: { name: 'דנה', phone: '0501234567' }, items: [{ pid: 'pA', n: 'עוגה', qty: 1, price: 10 }], total: 10, status: 'new', by: E1, byName: E1, at: now, upd: now });
    });
    await call('markOrderPaid', E1, { id: 'old_o1', method: 'cash' });
    assert.equal((await call('setOrderStatus', E1, { id: 'old_o1', status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [3, 0]);
    assert.equal((await ord('old_o1')).rsv, undefined);
    assert.equal((await call('updateOrder', E1, { id: 'old_o2', items: [{ pid: 'pA', qty: 2, price: 10 }] })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [2, 0]);
    assert.equal((await call('cancelOrder', E1, { id: 'old_o2', reason: 'x' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [4, 0]);
    assert.equal((await ord('old_o2')).rv, undefined, 'לא נוסף שדה להזמנה ישנה');
  });
});

describe('מלאי שמור – תפוגה (ord-rsv.js)', () => {
  it('יום 6: התראה פעם אחת בלי לשנות upd; יום 7: שחרור, יומן, stockLog והתראה; יציאה אחר כך מורידה q', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    const o0 = await ord(id);
    const send = pushes();
    // לפני היום השישי – כלום
    let out = await R.runAll({ only: A, now: o0.upd + 5 * DAY, send });
    assert.deepEqual([out[A].warn, out[A].rel, send.L.length], [0, 0, 0]);
    // היום השישי – התראה
    out = await R.runAll({ only: A, now: o0.upd + 6 * DAY + 3600e3, send });
    assert.equal(out[A].warn, 1);
    assert.equal(send.L.length, 1); assert.equal(send.L[0].k, 'ord'); assert.equal(String(send.L[0].id), id); assert.match(send.L[0].body, /#1/);
    let o = await ord(id);
    assert.equal(o.upd, o0.upd, 'ההתראה לא מזיזה את upd'); assert.equal(o.rsv.wn, o0.upd); assert.equal(o.rsv.on, true);
    out = await R.runAll({ only: A, now: o0.upd + 6 * DAY + 7200e3, send });
    assert.equal(out[A].warn, 0, 'פעם אחת בלבד');
    // היום השביעי – שחרור
    const tRel = o0.upd + 7 * DAY + 60e3;
    out = await R.runAll({ only: A, now: tRel, send });
    assert.equal(out[A].rel, 1); assert.equal(send.L.length, 2); assert.match(send.L[1].title, /שוחרר/);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    o = await ord(id);
    assert.deepEqual([o.rsv.on, o.rsv.rel, o.upd, o.status], [false, tRel, tRel, 'new']);
    const lg = await coll(`b/${A}/ord/${id}/log`);
    assert.ok(lg.some((x) => x.act === 'rsvwarn')); assert.ok(lg.some((x) => x.act === 'rsvexp' && x.t === tRel));
    assert.ok((await coll(`b/${A}/stockLog`)).some((x) => x.ord === id && x.why === 'rsvexp' && x.rd === -2 && x.at === tRel));
    // שוב – כלום
    out = await R.runAll({ only: A, now: tRel + DAY, send });
    assert.deepEqual([out[A].warn, out[A].rel], [0, 0]);
    // 3.12.2026 (החלטת בעל העסק): עריכה אחרי שחרור – שומרת מחדש את כל הכמויות, מאפסת את השחרור ואת ספירת 7 הימים
    const t0 = Date.now();
    const ue = await call('updateOrder', E1, { id, items: [{ pid: 'pA', qty: 3, price: 10 }] });
    assert.equal(ue.status, 'OK', ue.text); assert.equal(ue.result.re, true);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 3]);
    o = await ord(id);
    assert.equal(o.rsv.on, true); assert.equal(o.rsv.rel, undefined); assert.equal(o.rsv.wn, undefined);
    assert.ok(o.upd >= t0 && o.rsv.re === o.upd, 'ספירת 7 הימים מתחילה מחדש');
    assert.ok((await coll(`b/${A}/ord/${id}/log`)).some((x) => x.act === 'rsvre'));
    assert.ok((await coll(`b/${A}/stockLog`)).some((x) => x.ord === id && x.why === 'rsvre' && x.rd === 3 && x.delta === 0));
    // עריכה נוספת – רגילה (הפרש), בלי שמירה כפולה
    assert.equal((await call('updateOrder', E1, { id, items: [{ pid: 'pA', qty: 2, price: 10 }] })).result.re, undefined);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 2]);
    // יציאה – q יורד, השמירה משתחררת
    await call('markOrderPaid', E1, { id, method: 'cash' });
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [3, 0]);
    o = await ord(id);
    assert.equal(typeof o.rsv.out, 'number'); assert.equal(o.rsv.on, false);
  });
  it('עריכה בלי שינוי פריטים (הערה) אחרי תפוגה – שומרת מחדש את הפריטים הקיימים; הזמנה שבוטלה – לא', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    const o0 = await ord(id);
    await R.runAll({ only: A, now: o0.upd + 7 * DAY + 1, send: pushes() });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    const r = await call('updateOrder', E1, { id, note: 'להתקשר לפני' });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.re, true);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 2]);
    const o = await ord(id);
    assert.equal(o.rsv.on, true); assert.equal(o.rsv.rel, undefined);
  });
  it('הזמנה שהתקדמה (upd השתנה) – לא משתחררת; הזמנה שבוטלה / יצאה – לא נבחרת', async () => {
    const id = (await mk([{ pid: 'pA', qty: 1, price: 10 }])).result.id;
    const id2 = (await mk([{ pid: 'pA', qty: 1, price: 10 }])).result.id;
    const o0 = await ord(id);
    await call('cancelOrder', E1, { id: id2, reason: 'x' });
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ upd: o0.upd + 3 * DAY }));
    const out = await R.runAll({ only: A, now: o0.upd + 7 * DAY + 1, send: pushes() });
    assert.deepEqual([out[A].warn, out[A].rel], [0, 0]);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 1]);
  });
  it('שתי ריצות במקביל – שחרור אחד בלבד (טרנזקציה)', async () => {
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    const o0 = await ord(id), now = o0.upd + 8 * DAY;
    const send = pushes();
    const rs = await Promise.all([R.runAll({ only: A, now, send }), R.runAll({ only: A, now, send })]);
    assert.equal(rs.reduce((s, x) => s + x[A].rel, 0), 1);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    assert.equal((await coll(`b/${A}/stockLog`)).filter((x) => x.ord === id && x.why === 'rsvexp').length, 1);
  });
});

describe('מלאי שמור – זיכוי עם החזרה למלאי (3.12.2026)', () => {
  const arOn = () => prep((d) => d.doc(`b/${A}/arcfg/main`).set({ on: true, name: 'עסק בדיקה', bn: '512345678', addr: 'הרצל 1', phone: '08-1234567', mail: 'b@x.invalid', foot: '' }));
  const paidInv = async (id) => { const m = await call('markOrderPaid', E1, { id, method: 'cash' }); assert.equal(m.status, 'OK', m.text); assert.ok(m.result.ar && m.result.ar.id, 'הופקה חשבונית'); return m.result.ar.id; };
  const credit = (inv, q) => call('arCredit', E1, { reqId: rid(), inv, mode: 'lines', lines: [{ i: 0, q }], restock: true, reason: 'החזרה' });
  it('לפני שהסחורה יצאה: q לא עולה, השמירה של הכמות משתחררת; זיכוי שני – רק מה שנשאר; ביציאה יוצא רק מה שלא זוכה', async () => {
    await arOn();
    const id = (await mk([{ pid: 'pA', qty: 3, price: 10 }])).result.id;
    const inv = await paidInv(id);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 3]);
    const c1 = await credit(inv, 1);
    assert.equal(c1.status, 'OK', c1.text); assert.equal(c1.result.rs, true);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 2]);
    assert.deepEqual((await ord(id)).rsv.cq, { 'pA|br1': 1 });
    assert.ok((await coll(`b/${A}/stockLog`)).some((x) => x.ord === id && x.why === 'credit' && x.delta === 0 && x.rd === -1));
    assert.ok((await coll(`b/${A}/ord/${id}/log`)).some((x) => x.act === 'ardoc' && /השמירה שוחררה/.test(x.note)));
    // אותו reqId – לא משחרר שוב
    const rq = rid();
    await call('arCredit', E1, { reqId: rq, inv, mode: 'lines', lines: [{ i: 0, q: 1 }], restock: true, reason: 'x' });
    await call('arCredit', E1, { reqId: rq, inv, mode: 'lines', lines: [{ i: 0, q: 1 }], restock: true, reason: 'x' });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 1]);
    assert.deepEqual((await ord(id)).rsv.cq, { 'pA|br1': 2 });
    // יציאה: השמירה שנשארה (1) משתחררת, q יורד ב-1 בלבד
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [4, 0]);
    // אחרי היציאה – זיכוי עם החזרה מעלה q כמו קודם
    const c3 = await credit(inv, 1);
    assert.equal(c3.status, 'OK', c3.text);
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
  });
  it('שמירה שפגה ועוד לא יצאה: זיכוי לא משנה q ו-r, ותפוגה/יציאה לא משחררות פעמיים', async () => {
    await arOn();
    const id = (await mk([{ pid: 'pA', qty: 2, price: 10 }])).result.id;
    const inv = await paidInv(id);
    const o0 = await ord(id);
    await R.runAll({ only: A, now: o0.upd + 7 * DAY + 1, send: pushes() });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    assert.equal((await credit(inv, 2)).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0], 'הכמות זוכתה – לא יוצאת');
  });
  it('זיכוי לפני יציאה ואחר כך תפוגה – התפוגה משחררת רק את מה שנשאר שמור', async () => {
    await arOn();
    const id = (await mk([{ pid: 'pA', qty: 3, price: 10 }])).result.id;
    const inv = await paidInv(id);
    assert.equal((await credit(inv, 2)).status, 'OK');
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 1]);
    const o0 = await ord(id);
    await R.runAll({ only: A, now: o0.upd + 7 * DAY + 1, send: pushes() });
    assert.deepEqual(qr(await prod('pA'), 'br1'), [5, 0]);
    assert.ok((await coll(`b/${A}/stockLog`)).some((x) => x.ord === id && x.why === 'rsvexp' && x.rd === -1));
  });
});
