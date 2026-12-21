'use strict';
// רכש מספקים (3.12.2026, פרק 10): po.js – טיוטה, אישור מנהל, "נשלחה", קליטה מלאה/חלקית (q, stockLog, עלות, מחיר אחרון/קודם), הצעות להשלמת מלאי, רף מינימום, PDF.
// רץ מול האמולטור, חלק מ-test:multibiz:1 (כמו orders.test.js / orders-rsv.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-po';
const ALL = { orders: true, tasks: true };
const MGR = 'p_mgr', E1 = 'p_e1', E2 = 'p_e2', E3 = 'p_e3', E4 = 'p_e4', SUPER = 'p_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
async function ok(p) { const r = await p; assert.equal(r.status, 'OK', r.text); return r.result; }
let env, n = 0;
const rid = () => 'po' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const prod = (id) => get(`b/${A}/prod/${id}`);
const po = (id) => get(`b/${A}/po/${id}`);
async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'ש', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: ALL,
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true, pushTokens: ['tok-mgr-aaaaaaaaaaaaaaaaaaaa'] });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'] }); // ברירת מחדל: ord
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רותי', role: 'employee', active: true, br: ['br2'] });
    b.set(d.doc(`b/${A}/staff/${E3}`), { name: 'בלי', role: 'employee', active: true, br: ['br1'], perms: { ord: false, prc: false } });
    b.set(d.doc(`b/${A}/staff/${E4}`), { name: 'מלאי', role: 'employee', active: true, br: ['br1'], perms: { ord: false, prc: true } });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker'], [E3, 'worker'], [E4, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'קולה', price: 8, barcode: '', on: true, q: { br1: 2, br2: 0 }, pk: 6, ct: 4 });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 7.5, barcode: '', on: true, q: { br1: 10 } });
    b.set(d.doc(`b/${A}/prod/pB/p/cost`), { cost: 5.9 });
    b.set(d.doc(`b/${A}/ordcfg/main`), { vat: 18 });
    await b.commit();
  });
}
const SUP = { id: 'sup_tnuva', name: 'תנובה' };
const mk = (u, extra) => call('poSave', u || E1, Object.assign({ reqId: rid(), sup: SUP, br: 'br1', lines: [{ pid: 'pA', qty: 2, unit: 'ct', price: 40 }, { pid: 'pB', qty: 5, unit: 'pk', price: 5 }], note: 'עד יום ה' }, extra || {}));
const pushes = () => { const L = []; const f = async (toks, msg) => { L.push(msg); return toks.map((t) => ({ token: t, ok: true })); }; f.L = L; return f; };
let P, T;

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
  P = require('../functions/po.js')._core;
  T = require('../functions/lib/tenant');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('הזמנת רכש – יצירה והרשאות', () => {
  it('עובד עם הזמנות יוצר טיוטה: מספור רץ, שורות עם יחידה ומקדם, סכום צפוי, יומן; reqId חוזר – אותה הזמנה', async () => {
    const rq = rid();
    const a = await ok(call('poSave', E1, { reqId: rq, sup: SUP, br: 'br1', lines: [{ pid: 'pA', qty: 2, unit: 'ct', price: 40 }, { pid: 'pA', qty: 3, unit: 'u', price: 1.5 }, { pid: 'pB', qty: 5 }] }));
    assert.equal(a.no, 1); assert.equal(a.st, 'draft');
    const d = await po(a.id);
    assert.deepEqual(d.sup, SUP); assert.equal(d.br, 'br1'); assert.equal(d.byName, 'דני');
    assert.deepEqual(d.lines.map((l) => [l.pid, l.n, l.qty, l.unit, l.f, l.price, l.got]), [['pA', 'קולה', 2, 'ct', 4, 40, 0], ['pA', 'קולה', 3, 'u', 1 / 6, 1.5, 0], ['pB', 'לחם', 5, 'pk', 1, undefined, 0]]);
    assert.equal(d.total, 84.5);
    const again = await ok(call('poSave', E1, { reqId: rq, sup: SUP, br: 'br1', lines: [{ pid: 'pB', qty: 1 }] }));
    assert.deepEqual([again.id, again.dup], [a.id, true]);
    assert.equal((await ok(mk())).no, 2);
    const lg = await coll(`b/${A}/po/${a.id}/log`);
    assert.equal(lg.length, 1); assert.equal(lg[0].act, 'create'); assert.equal(lg[0].name, 'דני'); assert.equal(typeof lg[0].t, 'number');
  });
  it('בלי הרשאת הזמנות ובלי מלאי – נדחה; עם הרשאת מלאי (prc) בלבד – מותר; סניף אחר – נדחה; קרטון בלי ct – נדחה', async () => {
    assert.equal((await mk(E3)).reason, 'no-perm');
    assert.equal((await mk(E4)).status, 'OK');
    assert.equal((await mk(E1, { br: 'br2' })).reason, 'foreign-br');
    assert.equal((await mk(E1, { lines: [{ pid: 'pB', qty: 1, unit: 'ct' }] })).reason, 'bad-unit');
    assert.equal((await mk(E1, { sup: { id: 'x y', name: 'ש' } })).reason, 'bad-id');
    const id = (await ok(mk(E1))).id;
    assert.equal((await call('poGet', E2, { id })).reason, 'foreign-br');
    assert.equal((await ok(call('poList', E2, {}))).L.length, 0, 'עובד מסניף אחר לא רואה');
    assert.equal((await ok(call('poList', MGR, {}))).L.length, 2);
  });
});

describe('הזמנת רכש – אישור ושליחה', () => {
  it('עובד שולח לאישור → ממתינה + התראה למנהל; עובד לא מאשר; מנהל מאשר; "נשלחה" רק אחרי אישור; יומן לכל שינוי', async () => {
    const id = (await ok(mk())).id;
    assert.equal((await call('poAct', E1, { id, act: 'sent' })).reason, 'bad-st', 'שליחה לספק רק אחרי אישור');
    assert.equal((await call('poPdf', E1, { id })).reason, 'not-approved');
    const send = pushes();
    const r = await T.scoped((q, dp) => P.poAct(q, dp))({ auth: { uid: E1 }, data: { id, act: 'submit' } }, { send });
    assert.equal(r.st, 'wait');
    assert.equal(send.L.length, 1); assert.equal(send.L[0].k, 'po'); assert.equal(String(send.L[0].id), id); assert.match(send.L[0].title, /ממתינה לאישור/); assert.match(send.L[0].body, /#1/);
    assert.equal((await call('poAct', E1, { id, act: 'approve' })).reason, 'manager-only');
    // עובד שעורך הזמנה ממתינה – חוזרת לטיוטה
    await ok(call('poSave', E1, { id, sup: SUP, br: 'br1', lines: [{ pid: 'pB', qty: 6, unit: 'pk', price: 5 }] }));
    assert.equal((await po(id)).st, 'draft');
    await ok(call('poAct', E1, { id, act: 'submit' }));
    const a = await ok(call('poAct', MGR, { id, act: 'approve' }));
    assert.equal(a.st, 'ok');
    const d = await po(id);
    assert.equal(d.ap.name, 'מנהל');
    assert.equal((await call('poSave', E1, { id, sup: SUP, br: 'br1', lines: [{ pid: 'pB', qty: 1 }] })).reason, 'manager-only', 'מאושרת – רק מנהל עורך');
    const pdf = await ok(call('poPdf', E1, { id }));
    assert.ok(Buffer.from(pdf.b64, 'base64').slice(0, 5).toString() === '%PDF-');
    assert.equal((await ok(call('poAct', E1, { id, act: 'sent' }))).st, 'sent');
    assert.equal((await ok(call('poAct', E1, { id, act: 'sent' }))).dup, true);
    const acts = (await coll(`b/${A}/po/${id}/log`)).map((x) => x.act).sort();
    assert.deepEqual(acts, ['approve', 'create', 'edit', 'sent', 'submit', 'submit']);
    // ביטול אחרי שליחה – מנהל בלבד, עם סיבה
    assert.equal((await call('poAct', E1, { id, act: 'cancel', note: 'x' })).reason, 'manager-only');
    assert.equal((await call('poAct', MGR, { id, act: 'cancel' })).reason, 'bad-note');
    assert.equal((await ok(call('poAct', MGR, { id, act: 'cancel', note: 'הספק לא זמין' }))).st, 'cancel');
    assert.equal((await po(id)).cx.from, 'sent');
  });
  it('מנהל ששולח לאישור – מאושרת מיד, בלי התראה', async () => {
    const id = (await ok(mk(MGR))).id;
    const send = pushes();
    const r = await T.scoped((q, dp) => P.poAct(q, dp))({ auth: { uid: MGR }, data: { id, act: 'submit' } }, { send });
    assert.equal(r.st, 'ok'); assert.equal(send.L.length, 0);
  });
});

describe('הזמנת רכש – קליטת סחורה', () => {
  async function approved() { const id = (await ok(mk())).id; await ok(call('poAct', MGR, { id, act: 'approve' })); await ok(call('poAct', E1, { id, act: 'sent' })); return id; }
  it('קליטה חלקית ואז מלאה: q עולה בסניף המקבל ביחידות מלאי, stockLog in עם po, עלות כולל מע"מ, מחיר אחרון וקודם לספק, הפרשים', async () => {
    const id = await approved();
    const rq = rid();
    const r1 = await ok(call('poRecv', E1, { id, reqId: rq, lines: [{ i: 0, qty: 1, price: 42 }, { i: 1, qty: 5 }], inv: 'A-100' }));
    assert.equal(r1.st, 'part');
    // ניסיון חוזר עם אותו reqId – לא קולט פעמיים
    const again = await ok(call('poRecv', E1, { id, reqId: rq, lines: [{ i: 0, qty: 1, price: 42 }, { i: 1, qty: 5 }] }));
    assert.equal(again.dup, true);
    let a = await prod('pA'), b = await prod('pB');
    assert.equal(a.q.br1, 6, 'קרטון אחד × 4 מארזים'); assert.equal(b.q.br1, 15);
    const L = (await coll(`b/${A}/stockLog`)).filter((x) => x.po === id).map((x) => [x.prod, x.why, x.br, x.delta, x.no]).sort();
    assert.deepEqual(L, [['pA', 'in', 'br1', 4, 1], ['pB', 'in', 'br1', 5, 1]]);
    assert.equal((await get(`b/${A}/prod/pA/p/cost`)).cost, 12.39, '42 לקרטון / 4 = 10.50 לפני מע"מ → 12.39');
    assert.equal((await get(`b/${A}/prod/pB/p/cost`)).cost, 5.9, 'מחיר צפוי 5 → 5.90 כולל מע"מ – בלי שינוי');
    let pp = await get(`b/${A}/pprice/sup_tnuva_pA`);
    assert.deepEqual([pp.last, pp.prev, pp.supN, pp.no], [10.5, undefined, 'תנובה', 1]);
    const rv = await get(`b/${A}/po/${id}/rv/${rq}`);
    assert.equal(rv.inv, 'A-100');
    assert.deepEqual(rv.lines.map((x) => [x.i, x.q, x.sq, x.ord, x.tot, x.dq, x.pe, x.pa, x.dp]), [[0, 1, 4, 2, 1, -1, 40, 42, 2], [1, 5, 5, 5, 5, 0, 5, 5, 0]]);
    assert.ok((await coll(`b/${A}/priceLog`)).some((x) => x.prod === 'pA' && x.k === 'c' && x.new === 12.39 && x.src === 'po'));
    // השלמה במחיר אחר – מחיר קודם נשמר
    const r2 = await ok(call('poRecv', E1, { id, reqId: rid(), lines: [{ i: 0, qty: 1, price: 44 }] }));
    assert.equal(r2.st, 'rcv');
    a = await prod('pA');
    assert.equal(a.q.br1, 10);
    pp = await get(`b/${A}/pprice/sup_tnuva_pA`);
    assert.deepEqual([pp.last, pp.prev], [11, 10.5]);
    assert.equal((await po(id)).lines[0].got, 2);
    // הזמנה שהתקבלה – לא קולטים שוב
    assert.equal((await call('poRecv', E1, { id, reqId: rid(), lines: [{ i: 0, qty: 1 }] })).reason, 'bad-st');
    const g = await ok(call('poGet', E1, { id }));
    assert.equal(g.rv.length, 2); assert.ok(g.log.some((x) => x.act === 'recv' && /הפרשים/.test(x.note)));
  });
  it('לא קולטים בטיוטה / ממתינה; עובד מסניף אחר – נדחה; צילום חשבונית לקליטה', async () => {
    const d = (await ok(mk())).id;
    assert.equal((await call('poRecv', E1, { id: d, reqId: rid(), lines: [{ i: 0, qty: 1 }] })).reason, 'bad-st');
    const id = await approved();
    assert.equal((await call('poRecv', E2, { id, reqId: rid(), lines: [{ i: 0, qty: 1 }] })).reason, 'foreign-br');
    const rq = rid();
    await ok(call('poRecv', E1, { id, reqId: rq, lines: [{ i: 1, qty: 5 }] }));
    const du = 'data:image/jpeg;base64,' + Buffer.from('jpegjpegjpeg').toString('base64');
    await ok(call('poImg', E1, { id, rq, k: 0, np: 1, data: du }));
    assert.equal((await ok(call('poGet', E1, { id, img: rq }))).du, du);
    assert.equal((await call('poImg', E1, { id, rq: 'nope12345', k: 0, np: 1, data: du })).reason, 'no-rv');
  });
});

describe('הזמנת רכש מאליאקספרס – יחידות בהחזרה', () => {
  it('poGet מחזיר rt לפי ext.li (נדחתה לא נספרת; nc – רק "לא הגיע" / "חסר בחבילה"); הזמנה רגילה – בלי rt; ההזמנה השמורה לא משתנה', async () => {
    const id = (await ok(mk())).id;
    assert.equal((await ok(call('poGet', E1, { id }))).rt, undefined);
    const r = (i, qty, why, st) => ({ k: 'k' + rid(), i, qty, why, st: st || 'open' });
    await prep(async (d) => {
      await d.doc(`b/${A}/po/${id}`).update({ ext: { src: 'aex', o: 'aexo1', li: [2, 0], lc: [1, 1] } });
      await d.doc(`b/${A}/aexo/aexo1`).set({ ret: [r(2, 2, 'nar'), r(2, 1, 'dmg', 'sent'), r(2, 5, 'miss', 'rej'), r(0, 1, 'miss', 'cr'), r(0, 3, 'wrong'), r(1, 4, 'nar')] });
    });
    const before = await po(id);
    assert.deepEqual((await ok(call('poGet', E1, { id }))).rt, { t: [3, 4], nc: [2, 1] });
    assert.deepEqual(await po(id), before);
  });
});

describe('הצעות להשלמת מלאי ורף מינימום', () => {
  it('מתחת לרף (סניף / כללי) או חוסר להזמנות פתוחות; כמות מומלצת פחות מה שכבר בהזמנת רכש פתוחה; ספקים ומחיר אחרון', async () => {
    await ok(call('poMin', E1, { pid: 'pB', br: 'br1', min: 12 }));
    assert.equal((await call('poMin', E1, { pid: 'pA', br: '*', min: 3 })).reason, 'manager-only');
    await ok(call('poMin', MGR, { pid: 'pA', br: '*', min: 3 }));
    assert.deepEqual((await prod('pA')).min, { '*': 3 });
    await prep((d) => d.doc(`b/${A}/prod/pA`).set({ r: { br1: 4 } }, { merge: true })); // שמור 4, יש 2 → חוסר 2
    await prep((d) => d.doc(`b/${A}/pprice/sup_tnuva_pA`).set({ sup: 'sup_tnuva', supN: 'תנובה', pid: 'pA', last: 10.5, lastAt: 5 }));
    let s = await ok(call('poSuggest', E1, { br: 'br1' }));
    const a = s.L.find((x) => x.pid === 'pA'), b = s.L.find((x) => x.pid === 'pB');
    assert.deepEqual([a.short, a.below, a.rec], [2, 3, 5], 'חוסר 2 + רף 3 (הזמין 0)');
    assert.deepEqual(a.sups.map((x) => [x.id, x.last]), [['sup_tnuva', 10.5]]);
    assert.deepEqual([b.short, b.below, b.rec, b.cost], [0, 2, 2, 5]);
    // הזמנת רכש פתוחה ל-pB (5) – לא מומלץ שוב
    const id = (await ok(mk())).id; await ok(call('poAct', MGR, { id, act: 'approve' }));
    s = await ok(call('poSuggest', E1, { br: 'br1' }));
    assert.deepEqual([s.L.find((x) => x.pid === 'pB').onOrd, s.L.find((x) => x.pid === 'pB').rec], [5, 0]);
    // סניף 2: רף כללי חל גם שם
    s = await ok(call('poSuggest', MGR, { br: 'br2' }));
    assert.deepEqual(s.L.map((x) => [x.pid, x.rec]), [['pA', 3]]);
    await ok(call('poMin', E1, { pid: 'pB', br: 'br1', min: null }));
    assert.deepEqual((await prod('pB')).min, {});
  });
});

// אליאקספרס סבב 1 שלב G1 (21.12.2026): קליטה שהחזירה את המלאי ל-≥ מינימום סוגרת התראת מלאי חסר פתוחה (lowq) – אחרי הקליטה, בלי להכשיל אותה
describe('קליטה סוגרת התראת מלאי חסר (G1)', () => {
  it('pA (יש 2, מינימום 5) – קליטת קרטון (4) ← 6 ≥ 5 ← done; pB (יש 10, מינימום 20) – 15 עדיין מתחת ← נשארת open; בלי התראה – לא נוצר מסמך', async () => {
    await prep(async (d) => {
      await d.doc(`b/${A}/prod/pA`).set({ minQ: { br1: 5 } }, { merge: true });
      await d.doc(`b/${A}/prod/pB`).set({ min: { '*': 20 } }, { merge: true });
      for (const p of ['pA', 'pB']) await d.doc(`b/${A}/lowq/${p}_br1`).set({ pid: p, br: 'br1', n: p, q: 1, min: 5, st: 'open', at: 1, push: false });
    });
    const id = (await ok(mk())).id; await ok(call('poAct', MGR, { id, act: 'approve' }));
    await ok(call('poRecv', E1, { id, reqId: rid(), lines: [{ i: 0, qty: 1 }, { i: 1, qty: 5 }] }));
    const a = await get(`b/${A}/lowq/pA_br1`), b = await get(`b/${A}/lowq/pB_br1`);
    assert.deepEqual([a.st, a.q, a.dBy], ['done', 6, 'poRecv']);
    assert.equal(b.st, 'open');
    assert.equal((await coll(`b/${A}/lowq`)).length, 2);
  });
});

// 3.12.2026 (החלטת בעל העסק): קליטה מול הזמנת רכש גוברת – תמחור חשבונית של אותו ספק לא מעלה שוב את המלאי של מה שנקלט (porx, pricing.js piFinish / piPoRx)
describe('קליטה מול הזמנת רכש גוברת על תמחור חשבונית', () => {
  async function received() {
    const id = (await ok(mk())).id;
    await ok(call('poAct', MGR, { id, act: 'approve' }));
    await ok(call('poRecv', E1, { id, reqId: rid(), lines: [{ i: 0, qty: 1 }, { i: 1, qty: 5 }] })); // pA: 4 יחידות מלאי, pB: 5
    return id;
  }
  const today = () => new Date().toISOString().slice(0, 10);
  async function inv(extra, lines) {
    const c = await ok(call('piCreate', MGR, Object.assign({ reqId: rid(), sup: 'תנובה', inv: 'T-1', date: today() }, extra || {})));
    await ok(call('piClaim', MGR, { id: c.id }));
    const rev = ((await get(`b/${A}/pinv/${c.id}`)) || {}).rev || 0;
    return { id: c.id, fin: (more) => call('piFinish', MGR, Object.assign({ id: c.id, reqId: rid(), rev, br: 'br1', lines: lines || [{ n: 'קולה', qty: 6, unit: 'u', pid: 'pA' }, { n: 'לחם', qty: 5, unit: 'u', pid: 'pB' }] }, more || {})) };
  }
  it('אוטומטי לפי ספק, מוצר ותאריך: רק העודף עולה במלאי; הקישור מתועד בשני הצדדים; חשבונית נוספת לא מקזזת שוב', async () => {
    const po = await received();
    assert.equal((await prod('pA')).q.br1, 6); assert.equal((await prod('pB')).q.br1, 15);
    const rx = await call('piPoRx', MGR, { id: (await inv({ supId: SUP.id })).id, br: 'br1' });
    assert.equal(rx.status, 'OK', rx.text);
    assert.deepEqual(rx.result.L.map((x) => [x.pid, x.no, x.q]).sort(), [['pA', 1, 4], ['pB', 1, 5]]);
    const a = await inv({ supId: SUP.id });
    const f = await a.fin();
    assert.equal(f.status, 'OK', f.text);
    assert.equal(f.result.po, 9); assert.equal(f.result.qty, 2);
    assert.equal((await prod('pA')).q.br1, 8, '6 + עודף 2'); assert.equal((await prod('pB')).q.br1, 15, 'כל הכמות כבר נקלטה');
    const pi = await get(`b/${A}/pinv/${a.id}`);
    assert.deepEqual(pi.lines[0].po, [{ po, no: 1, q: 4 }]); assert.deepEqual(pi.lines[1].po, [{ po, no: 1, q: 5 }]);
    const R = (await coll(`b/${A}/porx`)).sort((x, y) => x.i - y.i);
    assert.deepEqual(R.map((x) => [x.pid, x.q, x.used, x.op, x.lk.length, x.lk[0].pinv]), [['pA', 4, 4, false, 1, a.id], ['pB', 5, 5, false, 1, a.id]]);
    const L = (await coll(`b/${A}/stockLog`)).filter((x) => x.pinv === a.id).map((x) => [x.prod, x.delta]);
    assert.deepEqual(L, [['pA', 2]]);
    const b = await inv({ supId: SUP.id });
    assert.equal((await b.fin()).result.po, 0, 'הקליטה כבר נוצלה');
    assert.equal((await prod('pA')).q.br1, 14);
  });
  it('חשבונית בלי ספק מזוהה – כמו קודם; בחירה ידנית של הזמנת רכש – מקזזת; ספק אחר לא מקזז', async () => {
    const po = await received();
    const a = await inv({}, [{ n: 'קולה', qty: 3, unit: 'u', pid: 'pA' }]);
    assert.equal((await a.fin()).result.po, 0);
    assert.equal((await prod('pA')).q.br1, 9);
    const o = await inv({ supId: 'sup_other' }, [{ n: 'קולה', qty: 3, unit: 'u', pid: 'pA' }]);
    assert.equal((await o.fin()).result.po, 0, 'ספק אחר');
    assert.equal((await prod('pA')).q.br1, 12);
    const m = await inv({}, [{ n: 'קולה', qty: 3, unit: 'u', pid: 'pA' }]);
    const f = await m.fin({ po: [po] });
    assert.equal(f.status, 'OK', f.text); assert.equal(f.result.po, 3);
    assert.equal((await prod('pA')).q.br1, 12, 'נקלט כבר – לא עולה');
    const R = (await coll(`b/${A}/porx`)).find((x) => x.pid === 'pA');
    assert.equal(R.used, 3); assert.equal(R.op, true, 'נשארה יתרה 1');
    assert.equal((await call('piFinish', MGR, { id: m.id, reqId: rid(), rev: 0, br: 'br1', lines: [], po: 'x' })).reason, 'bad-po');
  });
});
