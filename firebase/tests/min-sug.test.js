'use strict';
// הצעת מינימום (אליאקספרס סבב 1 שלב G2, 21.12.2026): min-sug.js – aexMinSug / aexMinSet דרך אמולטור הפונקציות (כמו lowq-push.test.js),
// ו"להזמין שוב" ב-lowqList (ax מתוך aexl / aexo). אישור כותב רק minQ[br] ולא נוגע בשאר שדות המוצר. חלק מ-test:multibiz:1.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const G = 'msg', NB = 'msn';
const DAY = 86400000;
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
async function no(p, status, reason) { const r = await p; assert.equal(r.status, status, r.text); if (reason) assert.equal(r.reason, reason, r.text); return r; }

describe('aexMinSug / aexMinSet – הצעת מינימום לפי מכירות (שרת)', { skip: !process.env.FIRESTORE_EMULATOR_HOST && 'אמולטור Firestore לא רץ' }, () => {
  let env;
  const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
  const get = async (p) => { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; };

  before(async () => { env = await H.getEnv(); });
  after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
  beforeEach(async () => {
    await env.clearFirestore();
    const now = Date.now();
    await prep(async (d) => {
      const b = d.batch();
      b.set(d.doc('b/' + G), { name: G, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, features: { pos: true, aex: true, orders: true },
        org: { v: 1, branches: [{ id: 'b1', name: 'מרכז' }, { id: 'b2', name: 'צפון' }], banks: [], cards: [] } });
      b.set(d.doc('b/' + NB), { name: NB, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, features: { pos: true }, org: { v: 1, branches: [], banks: [], cards: [] } });
      for (const biz of [G, NB]) {
        const P = 'b/' + biz + '/';
        b.set(d.doc(P + 'admins/' + biz + 'm'), { email: 'm@x.invalid' });
        b.set(d.doc(P + 'staff/' + biz + 'm'), { name: 'המנהל', active: true });
        b.set(d.doc(P + 'staff/' + biz + 'e'), { name: 'עובד', active: true });
        b.set(d.doc(P + 'aexu/' + biz + 'e'), { lv: 'req' });
        b.set(d.doc('users/' + biz + 'm'), { bizId: biz, role: 'admin', active: true, bizStatus: 'active', email: biz + 'm@x.invalid', createdAt: 1 });
        b.set(d.doc('users/' + biz + 'e'), { bizId: biz, role: 'worker', active: true, bizStatus: 'active', email: biz + 'e@x.invalid', createdAt: 1 });
      }
      const P = 'b/' + G + '/';
      b.set(d.doc(P + 'aexcfg/main'), { lead: 10 });
      // p1: 30 נטו בסניף b1 → 30/30×10×1.2 = 12; הרף בפועל היום min.b1 = 4. שדות אחרים – חייבים להישאר
      b.set(d.doc(P + 'prod/p1'), { name: 'מטען', price: 10, cat: 'c1', q: { b1: 2, b2: 8 }, minQ: { b2: 7 }, min: { b1: 4, '*': 9 }, keep: 'x', on: true });
      b.set(d.doc(P + 'prod/p2'), { name: 'כוסות', price: 5, q: { b1: 1 } }); // נמכר 3 והוחזר 3 – אין הצעה
      b.set(d.doc(P + 'prod/p3'), { name: 'צלחת', price: 5, q: { b1: 1 } }); // רק מכירה מבוטלת (void)
      b.set(d.doc(P + 'prod/p4'), { name: 'בלי מעקב', price: 5, track: false });
      b.set(d.doc(P + 'prod/p5'), { name: 'עונתי', price: 5 }); // מכירה לפני 40 יום – מחוץ לחלון
      b.set(d.doc(P + 'prod/p6'), { name: 'כבר נכון', price: 5, minQ: { b1: 10 } }); // 25 נטו → 10 = הרף הנוכחי – לא מוצג
      b.set(d.doc(P + 'prod/p7'), { name: 'כבוי', price: 5, on: false });
      const S = (id, br, lines, at, st) => b.set(d.doc(P + 'possale/' + id), Object.assign({ br, lines, at: at || now - DAY, st: st || 'ok', gross: 1 }));
      S('s1', 'b1', [{ pid: 'p1', qty: 20, n: 'מטען' }, { pid: 'p2', qty: 3 }, { pid: 'p4', qty: 9 }, { pid: 'p7', qty: 9 }, { n: 'בלי מוצר', qty: 4 }]);
      S('s2', 'b1', [{ pid: 'p1', qty: 12 }, { pid: 'p6', qty: 25 }]);
      S('s3', 'b1', [{ pid: 'p3', qty: 40 }], null, 'void');
      S('s4', 'b2', [{ pid: 'p1', qty: 300 }]); // סניף אחר
      S('s5', 'b1', [{ pid: 'p5', qty: 90 }], now - 40 * DAY);
      b.set(d.doc(P + 'possale/s6'), { br: 'b1', at: now - DAY }); // בלי lines
      b.set(d.doc(P + 'posret/r1'), { br: 'b1', at: now - DAY, lines: [{ i: 0, pid: 'p1', qty: 2 }, { i: 1, pid: 'p2', qty: 3 }] });
      // "להזמין שוב": קנייה אחרונה של p1 מאליאקספרס, 5 יח׳ בדרך; התראה פתוחה
      b.set(d.doc(P + 'aexl/p1'), { by: G + 'e', o: 'o1', n: 'מטען USB', url: 'https://www.aliexpress.com/item/1.html', at: 5 });
      b.set(d.doc(P + 'aexo/o1'), { lines: [{ pid: 'p1', qty: 5, unit: 1290, n: 'מטען USB' }, { pid: 'p2', qty: 2, arrAt: 9 }] });
      b.set(d.doc(P + 'lowq/p1_b1'), { pid: 'p1', br: 'b1', n: 'מטען', q: 2, min: 4, st: 'open', at: now - 1000, push: false });
      b.set(d.doc(P + 'lowq/p2_b1'), { pid: 'p2', br: 'b1', n: 'כוסות', q: 1, min: 2, st: 'open', at: now - 2000, push: false });
      // עסק בלי סניפים
      b.set(d.doc('b/' + NB + '/prod/n1'), { name: 'נייר', price: 2, q: { _: 1 } });
      b.set(d.doc('b/' + NB + '/possale/x1'), { br: '_', at: now - DAY, st: 'ok', lines: [{ pid: 'n1', qty: 60 }] });
      await b.commit();
    });
  });

  it('הצעה: 30 יום, זמן הגעה מההגדרות, החזרות מקזזות, בלי void / סניף אחר / מחוץ לחלון / בלי מעקב / כבוי / כבר נכון', async () => {
    const r = await ok(call('aexMinSug', G + 'm', { br: 'b1' }));
    assert.equal(r.lead, 10); assert.equal(r.days, 30); assert.equal(r.br, 'b1'); assert.equal(r.cut, false);
    assert.deepEqual(r.L.map((x) => x.pid), ['p1']);
    const x = r.L[0];
    assert.equal(x.sold, 32); assert.equal(x.ret, 2); assert.equal(x.net, 30); assert.equal(x.sug, 12); assert.equal(x.min, 4); assert.equal(x.minQ, null); assert.equal(x.q, 2);
    const r2 = await ok(call('aexMinSug', G + 'm', { br: 'b2' }));
    assert.deepEqual(r2.L.map((y) => [y.pid, y.sug]), [['p1', 120]]); // 300/30×10×1.2
    const n = await ok(call('aexMinSug', NB + 'm', {})); // בלי סניפים, בלי aexcfg → זמן הגעה 20
    assert.equal(n.lead, 20); assert.deepEqual(n.L.map((y) => [y.pid, y.sug]), [['n1', 48]]);
  });

  it('הרשאות וקלט: עובד – לא; סניף חובה כשיש סניפים; שדה זר – לא', async () => {
    await no(call('aexMinSug', G + 'e', { br: 'b1' }), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexMinSet', G + 'e', { br: 'b1', L: [{ pid: 'p1', min: 3 }] }), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexMinSug', G + 'm', {}), 'INVALID_ARGUMENT', 'bad-br');
    await no(call('aexMinSug', G + 'm', { br: 'zz' }), 'INVALID_ARGUMENT', 'bad-br');
    await no(call('aexMinSug', G + 'm', { br: 'b1', x: 1 }), 'INVALID_ARGUMENT', 'bad-field');
    for (const min of [0, -1, 2.5, '3', null, 1e7]) await no(call('aexMinSet', G + 'm', { br: 'b1', L: [{ pid: 'p1', min }] }), 'INVALID_ARGUMENT', 'bad-min');
    await no(call('aexMinSet', G + 'm', { br: 'b1', L: [] }), 'INVALID_ARGUMENT', 'bad-lines');
    await no(call('aexMinSet', G + 'm', { br: 'b1', L: Array.from({ length: 101 }, (_, i) => ({ pid: 'q' + i, min: 1 })) }), 'INVALID_ARGUMENT', 'bad-lines');
    await no(call('aexMinSet', G + 'm', { br: 'b1', L: [{ pid: 'p1', min: 3, x: 1 }] }), 'INVALID_ARGUMENT', 'bad-field');
    assert.deepEqual((await get('b/' + G + '/prod/p1')).minQ, { b2: 7 });
  });

  it('אישור: כותב רק minQ[br], לא נוגע ב-min / סניף אחר / שאר השדות; יומן stockLog; פעם שנייה same; מוצר חסר – miss; ההצעה נעלמת', async () => {
    const before = await get('b/' + G + '/prod/p1');
    const r = await ok(call('aexMinSet', G + 'm', { br: 'b1', L: [{ pid: 'p1', min: 12 }, { pid: 'nope', min: 3 }] }));
    assert.deepEqual([r.n, r.same, r.miss], [1, 0, 1]);
    const p = await get('b/' + G + '/prod/p1');
    assert.deepEqual(p.minQ, { b2: 7, b1: 12 });
    const strip = (o) => { const c = Object.assign({}, o); delete c.minQ; return c; };
    assert.deepEqual(strip(p), strip(before));
    let logs = [];
    await prep(async (d) => { logs = (await d.collection('b/' + G + '/stockLog').get()).docs.map((s) => s.data()); });
    assert.equal(logs.length, 1);
    assert.equal(logs[0].prod, 'p1'); assert.equal(logs[0].br, 'b1'); assert.equal(logs[0].why, 'prod'); assert.equal(logs[0].delta, 0); assert.equal(logs[0].ref, 'minsug'); assert.equal(logs[0].by, G + 'm');
    assert.match(logs[0].note, /— → 12/);
    const r2 = await ok(call('aexMinSet', G + 'm', { br: 'b1', L: [{ pid: 'p1', min: 12 }] }));
    assert.deepEqual([r2.n, r2.same], [0, 1]);
    assert.deepEqual((await ok(call('aexMinSug', G + 'm', { br: 'b1' }))).L, []); // אושר – כבר לא מוצע
    assert.equal((await get('b/' + G + '/lowq/p1_b1')).st, 'open'); // q 2 < 12 – נשארת פתוחה
  });

  it('אישור רף נמוך מהמלאי סוגר התראת מלאי חסר פתוחה; עסק בלי סניפים – minQ._', async () => {
    await ok(call('aexMinSet', G + 'm', { br: 'b1', L: [{ pid: 'p1', min: 2 }] }));
    const l = await get('b/' + G + '/lowq/p1_b1');
    assert.equal(l.st, 'done'); assert.equal(l.dBy, 'minsug');
    await ok(call('aexMinSet', NB + 'm', { L: [{ pid: 'n1', min: 48 }] }));
    assert.deepEqual((await get('b/' + NB + '/prod/n1')).minQ, { _: 48 });
  });

  it('lowqList: ax ל"להזמין שוב" מתוך aexl + כמות בדרך מ-aexo (שורה שהגיעה לא נספרת)', async () => {
    const r = await ok(call('lowqList', G + 'e'));
    const a = r.L.find((x) => x.pid === 'p1'), c = r.L.find((x) => x.pid === 'p2');
    assert.deepEqual(a.ax, { n: 'מטען USB', at: 5, way: 5, url: 'https://www.aliexpress.com/item/1.html', unit: 1290 });
    assert.equal(c.ax, undefined); // אין aexl
    assert.equal(a.q, 2); assert.equal(a.min, 4);
  });
});
