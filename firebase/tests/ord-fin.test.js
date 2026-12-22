'use strict';
// 30.11.2026 (משימה 2026-11-30_תהליך-הזמנה-לקוח-עסקי): functions/ord-fin.js – orderInvPv, orderPickFin, orderArrived, dlvList,
// והמעבר ל"בטיפול" באישור הזמנה (ar.js arOc) לקוח עסקי. רץ מול האמולטור, חלק מ-test:multibiz:2.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
// 2.12.2026 (מלאי שמור): זמין = q פחות השמור (r). הזמנה חדשה שומרת ולא מורידה q – הבדיקות בודקות את הזמין (שווה ל-q של המודל הקודם)
const avl = (p, br) => Math.round(((p && p.q && p.q[br]) || 0) * 1000 - ((p && p.r && p.r[br]) || 0) * 1000) / 1000;
const WM = require('./wa-mock');

const A = 'biz-fin';
const ALL = { scan: true, shelf: true, feedback: true, tasks: true, suppliers: true, requests: true, cashClose: true, yemot: true, orders: true };
const MGR = 'fin_mgr', E1 = 'fin_e1', E2 = 'fin_e2', NOORD = 'fin_no', SUPER = 'fin_super', COUR = 'fin_cour';
const WS = 'cWS', WI = 'cWI', PR = 'cPR';
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false };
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
const rid = () => 'req' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function all(c) { let v = []; await prep(async (d) => { const q = await d.collection(`b/${A}/${c}`).get(); v = q.docs.map((s) => Object.assign({ id: s.id }, s.data())); }); return v; }
const MUT = ['open', 'st', 'sent', 'void', 'dueX', 'upd'];
const content = (x) => JSON.stringify(Object.keys(x).filter((k) => !MUT.includes(k)).sort().map((k) => [k, x[k]]));

async function seed(extra) {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק בדיקה', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: ALL,
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: MGR, role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: E2, role: 'employee', active: true, br: ['br2'] });
    b.set(d.doc(`b/${A}/staff/${NOORD}`), { name: NOORD, role: 'employee', active: true, perms: NONE });
    b.set(d.doc(`b/${A}/staff/${COUR}`), { name: COUR, role: 'employee', active: true, perms: Object.assign({}, NONE, { dlv: true }) });
    b.set(d.doc(`b/${A}/prod/pC`), { name: 'מפית', price: 5, barcode: '', on: true, q: { br1: 1000, br2: 1000 } });
    b.set(d.doc(`b/${A}/prod/pX`), { name: 'לא זמין', price: 6, barcode: '', on: false, q: { br1: 10 } });
    b.set(d.doc(`b/${A}/prod/pY`), { name: 'בלי מחיר', price: 0, barcode: '', on: true, q: { br1: 10, br2: 10 } });
    b.set(d.doc(`b/${A}/prod/pY/p/cost`), { cost: 5 });
    b.set(d.doc(`b/${A}/prod/pK`), { name: 'קרטון כוסות', price: 10, barcode: '', on: true, cto: true, ct: 6, q: { br1: 100, br2: 100 } });
    b.set(d.doc(`b/${A}/prod/pK/p/cost`), { cost: 3 });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker'], [NOORD, 'worker'], [COUR, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'מגש עמוק', price: 89.9, barcode: '', on: true, q: { br1: 1000, br2: 1000 } });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'כוס', price: 6.25, barcode: '', on: true, q: { br1: 1000, br2: 1000 } });
    b.set(d.doc(`b/${A}/ordcfg/main`), { vat: 18 });
    b.set(d.doc(`b/${A}/cust/${WS}`), { name: 'מסעדת הים', bn: 'מסעדת הים בע"מ', vat: '515555555', phone: '0541111111', mail: 'ws@x.invalid', wholesale: true, terms: { b: 'eom', d: 30 }, snd: { ch: 'mail' }, at: 1, upd: 1, x: {} });
    b.set(d.doc(`b/${A}/cust/${WI}`), { name: 'קפה מיידי', bn: 'קפה מיידי בע"מ', vat: '516666666', phone: '0543333333', wholesale: true, terms: { b: 'imm', d: 0 }, at: 1, upd: 1, x: {} });
    b.set(d.doc(`b/${A}/cust/${PR}`), { name: 'דנה', phone: '0542222222', at: 1, upd: 1, x: {} });
    b.set(d.doc(`b/${A}/sec_cfg/wa`), { pnid: '1000000099', num: '97230000009' });
    if (extra !== false) b.set(d.doc(`b/${A}/arcfg/main`), Object.assign({ on: true, name: 'לארג׳ פעמי בדיקה', bn: '512345678', addr: 'הרצל 1, אשדוד', phone: '08-1234567', mail: 'biz@x.invalid', foot: 'תודה' }, extra || {}));
    await b.commit();
  });
}
// הזמנה: ללקוח עסקי (vm ex) – מנהל יוצר (בלי מגבלות מחיר), פרטי – עובד
async function order(cust, items, uid) {
  const k = cust === PR ? { name: 'דנה', phone: '0542222222' } : cust === WI ? { name: 'קפה מיידי', phone: '0543333333' } : { name: 'מסעדת הים', phone: '0541111111' };
  const r = await call('createOrder', uid || MGR, { reqId: rid(), br: 'br1', cust: k, custId: cust, items: items || [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pB', qty: 12, price: 6.25 }] });
  assert.equal(r.status, 'OK', r.text);
  return r.result.id;
}
// קריטריון 3: חובה − זכות מכל המסמכים = cust.ar.bal; open/cr תואמים; כל חשבונית: gross − הקצאות = open; כל קבלה/זיכוי: gross − הקצאות = open
async function balanced(cid) {
  const docs = (await all('ardoc')).filter((x) => x.cust === cid);
  const al = (await all('aralloc')).filter((a) => !a.void);
  let bal = 0, open = 0, cr = 0;
  for (const x of docs) {
    if (x.t === 'inv') { bal += x.gross; open += x.open; assert.equal(x.gross - al.filter((a) => a.inv === x.id).reduce((s, a) => s + a.amt, 0), x.open, 'חשבונית ' + x.id); }
    if (x.t === 'ir') { bal += x.gross - x.gross; assert.equal(x.open, 0); }
    // החלטה 31: החזר כסף (cr.rf) = חובה שסוגרת את הזכות שנשארה מהזיכוי
    const rf = x.t === 'cr' && x.rf ? x.rf.amt : 0;
    if ((x.t === 'rc' && !x.void) || x.t === 'cr') { bal -= x.gross - rf; cr += x.open; assert.equal(x.gross - al.filter((a) => a.rc === x.id).reduce((s, a) => s + a.amt, 0) - rf, x.open, 'זכות ' + x.id); }
    if (x.t === 'rc' && x.void) assert.equal(x.open, 0);
    for (const k of ['gross', 'net', 'vat', 'open']) assert.ok(Number.isInteger(x[k]), k + ' שלם');
  }
  const c = await get(`b/${A}/cust/${cid}`);
  const a = (c && c.ar) || { bal: 0, open: 0, cr: 0 };
  assert.deepEqual({ bal: a.bal, open: a.open, cr: a.cr }, { bal, open, cr }, 'יתרה מחושבת מחדש = cust.ar');
  assert.equal(bal, open - cr);
  return a;
}

const ITEMS = [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pB', qty: 12, price: 6.25 }, { pid: 'pC', qty: 4, price: 5 }];
const keep = (o, skip) => o.items.filter((x, i) => !skip.includes(i)).map((x) => Object.assign({ pid: x.pid, qty: x.qty, price: x.price }, x.from ? { from: x.from } : {}));
// הזמנה של לקוח עסקי → אישור הזמנה (→ בטיפול) → ליקוט: pB חסר (להוריד), pC חסר (להזמין מספק – המסך מוריד אותו מההזמנה)
async function picked(cust) {
  const id = await order(cust || WS, ITEMS);
  const oc = await ok(call('arOc', E1, { id, reqId: rid() }));
  if ((cust || WS) !== PR) assert.equal(oc.st, 'work');
  else await ok(call('setOrderStatus', E1, { id, status: 'work' }));
  const rq = rid();
  await ok(call('orderPick', E1, { id, reqId: rq, l: [{ i: 0, ok: true }, { i: 1, ok: false, act: 'rm' }, { i: 2, ok: false, act: 'ord', qty: 4, sup: 'ספק' }] }));
  const o = await get(`b/${A}/ord/${id}`);
  await ok(call('updateOrder', E1, { id, items: keep(o, [1, 2]) }));
  return id;
}

before(async () => { env = await H.getEnv(); await WM.start(); require('../functions/index.js'); });
after(async () => { await WM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(async () => { WM.reset(); await seed(); });

describe('אישור הזמנה → בטיפול (לקוח עסקי בלבד)', () => {
  it('לקוח עסקי: new → work, ביומן; לקוח פרטי: נשאר new', async () => {
    const a = await order(WS), b = await order(PR, [{ pid: 'pA', qty: 1, price: 89.9 }], E1);
    assert.equal((await ok(call('arOc', E1, { id: a, reqId: rid() }))).st, 'work');
    assert.equal((await get(`b/${A}/ord/${a}`)).status, 'work');
    const rb = await ok(call('arOc', E1, { id: b, reqId: rid() }));
    assert.equal(rb.st, undefined);
    assert.equal((await get(`b/${A}/ord/${b}`)).status, 'new');
  });
});

describe('"טופל": תצוגה מקדימה → אשר והפק', () => {
  it('עובד: תצוגה בלי מספר ובלי כתיבה; הפקה רק על מה שלוקט, הודעה על החוסר, ממתין למשלוח, בלי חשבונית שנייה', async () => {
    const id = await picked();
    const before = await get(`b/${A}/ord/${id}`);
    const pv = await ok(call('orderInvPv', E1, { id }));
    assert.equal(Buffer.from(pv.b64, 'base64').slice(0, 5).toString(), '%PDF-');
    assert.match(pv.sig, /^[0-9a-f]{20}$/);
    assert.deepEqual(pv.lines.map((l) => l.n), ['מגש עמוק']);
    assert.deepEqual(pv.miss.map((m) => m.n), ['כוס', 'מפית']);
    assert.equal(pv.gross, Math.round(before.gross * 100));
    assert.equal((await all('ardoc')).length, 0, 'תצוגה לא מפיקה');
    assert.equal(await get(`b/${A}/arcfg/seq_invD`), null, 'תצוגה לא צורכת מספר');
    assert.equal((await get(`b/${A}/ord/${id}`)).upd, before.upd, 'תצוגה לא כותבת להזמנה');
    // בלי sig / sig לא נכון – אין הפקה
    assert.equal((await call('orderPickFin', E1, { id })).reason, 'bad-sig');
    assert.equal((await call('orderPickFin', E1, { id, sig: '0'.repeat(20) })).reason, 'pv-stale');
    assert.equal((await all('ardoc')).length, 0);
    const r = await ok(call('orderPickFin', E1, { id, sig: pv.sig }));
    assert.equal(r.status, 'out'); assert.equal(r.ar.t, 'inv'); assert.equal(r.ar.no, 1);
    assert.deepEqual(r.miss.map((m) => m.n), ['כוס', 'מפית']);
    assert.ok(Array.isArray(r.ar.sent) && r.ar.sent.length === 1 && r.ar.sent[0].ch === 'mail', 'נשלח בערוץ שבכרטיס, גם בלי הסימון "חשבוניות אוטומטית"');
    const o = await get(`b/${A}/ord/${id}`);
    assert.equal(o.status, 'out'); assert.equal(o.pkf.by, E1); assert.equal(o.pkf.miss, 2); assert.equal(o.pk.st, 'ok');
    assert.deepEqual(o.inv, { id: r.ar.id, no: 1, t: 'inv', draft: true });
    const inv = await get(`b/${A}/ardoc/${r.ar.id}`);
    assert.equal(inv.gross, pv.gross); assert.deepEqual(inv.lines.map((l) => [l.n, l.q]), [['מגש עמוק', 3]]);
    assert.match(inv.note, /כוס/); assert.match(inv.note, /מפית/);
    await balanced(WS);
    // שוב – אותה חשבונית, בלי מסמך נוסף
    const r2 = await ok(call('orderPickFin', E1, { id, sig: pv.sig }));
    assert.equal(r2.dup, true); assert.equal(r2.ar.id, r.ar.id);
    assert.equal((await call('orderInvPv', E1, { id })).reason, 'has-inv');
    // "הגיע": עובד רגיל נחסם (גם דרך setOrderStatus), עובד בלי dlv נחסם, שליח – כן; בלי מסמך נוסף
    assert.equal((await call('setOrderStatus', E1, { id, status: 'done' })).reason, 'dlv-only');
    assert.equal((await call('orderArrived', E1, { id })).reason, 'no-perm');
    assert.equal((await call('orderArrived', NOORD, { id })).reason, 'no-perm');
    const L = await ok(call('dlvList', COUR, {}));
    assert.deepEqual(L.L.map((x) => x.id), [id]);
    assert.equal(JSON.stringify(L.L).includes('price'), false, 'בלי מחירים לשליח');
    assert.equal((await call('updateOrder', COUR, { id, note: 'x' })).status, 'PERMISSION_DENIED', 'שליח בלי ord – רק "הגיע"');
    assert.deepEqual(await ok(call('orderArrived', COUR, { id })), { ok: true, dup: false });
    const d = await get(`b/${A}/ord/${id}`);
    assert.equal(d.status, 'done'); assert.equal(d.dlv.by, COUR);
    assert.equal((await ok(call('orderArrived', COUR, { id }))).dup, true);
    assert.equal((await all('ardoc')).length, 1, 'אין חשבונית שנייה כשהסטטוס משתנה');
  });

  it('מנהל עורך בתצוגה; עובד לא עורך; מה שמופק = מה שאושר; גרסה ישנה נדחית', async () => {
    const id = await picked();
    assert.equal((await call('orderInvPv', E1, { id, lines: [{ n: 'x', q: 1, p: 1 }] })).reason, 'manager-only');
    assert.equal((await call('orderPickFin', E1, { id, sig: '0'.repeat(20), disc: 5 })).reason, 'manager-only');
    const lines = [{ n: 'מגש עמוק', q: 2, p: 80, k: 0 }, { n: 'דמי משלוח', q: 1, p: 20 }];
    const pv = await ok(call('orderInvPv', MGR, { id, lines, disc: 10 }));
    assert.equal(pv.ed, true); assert.equal(pv.disc, 10);
    // שורות אחרות מאלה שבתצוגה → pv-stale
    assert.equal((await call('orderPickFin', MGR, { id, sig: pv.sig, lines: [{ n: 'מגש עמוק', q: 3, p: 80, k: 0 }, lines[1]], disc: 10 })).reason, 'pv-stale');
    assert.equal((await call('orderPickFin', MGR, { id, sig: pv.sig })).reason, 'pv-stale', 'בלי העריכה – חתימה אחרת');
    // ההזמנה השתנתה אחרי התצוגה → pv-stale
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ upd: Date.now() + 5 }));
    assert.equal((await call('orderPickFin', MGR, { id, sig: pv.sig, lines, disc: 10 })).reason, 'pv-stale');
    const pv2 = await ok(call('orderInvPv', MGR, { id, lines, disc: 10 }));
    assert.equal(pv2.gross, pv.gross);
    const r = await ok(call('orderPickFin', MGR, { id, sig: pv2.sig, lines, disc: 10 }));
    const inv = await get(`b/${A}/ardoc/${r.ar.id}`);
    assert.equal(inv.gross, pv2.gross); assert.equal(inv.disc, 10);
    assert.deepEqual(inv.lines.map((l) => [l.n, l.q, l.p, l.pid || '']), [['מגש עמוק', 2, 80, 'pA'], ['דמי משלוח', 1, 20, '']]);
    // 2×80 + 20 = 180, הנחה 10% = 162, מע"מ 18% = 191.16
    assert.equal(inv.gross, 19116);
    // ההזמנה = החשבונית: מגש 2 × 80 (המוצר נשמר), שורה חדשה בלי מוצר, הנחה 10%; המלאי של pA: אחד חזר
    const ou = await get(`b/${A}/ord/${id}`);
    assert.deepEqual(ou.items.map((x) => [x.pid || '', x.n, x.qty, x.price]), [['pA', 'מגש עמוק', 2, 80], ['', 'דמי משלוח', 1, 20]]);
    assert.equal(ou.disc, 10); assert.equal(Math.round(ou.gross * 100), 19116); assert.equal(ou.total, 180);
    assert.equal(avl(await get(`b/${A}/prod/pA`), 'br1'), 998);
    await balanced(WS);
    // קלט לא תקין
    const id2 = await picked();
    for (const bad of [[], [{ n: '', q: 1, p: 1 }], [{ n: 'a', q: 0, p: 1 }], [{ n: 'a', q: 1, p: 1.001 }], [{ n: 'a', q: 1, p: 1, k: 9 }], [{ n: 'a', q: 1, p: 1, x: 1 }]]) {
      assert.equal((await call('orderInvPv', MGR, { id: id2, lines: bad })).status, 'INVALID_ARGUMENT', JSON.stringify(bad));
    }
  });

  it('עובד: רק כמות (0 עד מה שלוקט) – מחיר, תיאור, שורה חדשה והנחה נחסמים בשרת', async () => {
    const id = await order(WS, [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pB', qty: 12, price: 6.25 }]);
    await ok(call('arOc', E1, { id, reqId: rid() }));
    await ok(call('orderPick', E1, { id, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: true }] }));
    const o0 = [{ n: 'מגש עמוק', q: 3, p: 89.9, k: 0 }, { n: 'כוס', q: 12, p: 6.25, k: 1 }];
    const L = (f) => o0.map((x, i) => Object.assign({}, x, f(i) || {}));
    for (const bad of [L((i) => i === 0 && { p: 50 }), L((i) => i === 0 && { n: 'אחר' }), o0.concat([{ n: 'חדש', q: 1, p: 1 }]), o0.concat([{ pid: 'pC', q: 1, p: 1 }]), o0.concat([{ pid: 'pC', q: 1, n: 'שם אחר' }]), [{ n: 'מגש עמוק', q: 3, p: 89.9 }]]) {
      assert.equal((await call('orderInvPv', E1, { id, lines: bad })).reason, 'manager-only', JSON.stringify(bad));
    }
    assert.equal((await call('orderInvPv', E1, { id, disc: 5 })).reason, 'manager-only');
    const lines = L((i) => (i === 0 ? { q: 2 } : { q: 0 }));
    const pv = await ok(call('orderInvPv', E1, { id, lines }));
    assert.deepEqual(pv.lines.map((l) => [l.n, l.q]), [['מגש עמוק', 2]]);
    const r = await ok(call('orderPickFin', E1, { id, sig: pv.sig, lines }));
    const inv = await get(`b/${A}/ardoc/${r.ar.id}`);
    assert.equal(inv.gross, pv.gross); assert.equal(inv.gross, Math.round(2 * 89.9 * 1.18 * 100));
    assert.deepEqual(inv.lines.map((l) => [l.n, l.q, l.pid]), [['מגש עמוק', 2, 'pA']]);
    // תיקון סבב 1 (ליקוי 4): ההזמנה והמלאי תואמים לחשבונית – pA: 3→2 (אחד חזר), pB: 12→0 (כולם חזרו)
    const o = await get(`b/${A}/ord/${id}`);
    assert.deepEqual(o.items.map((x) => [x.pid, x.qty, x.price]), [['pA', 2, 89.9]]);
    assert.equal(Math.round(o.gross * 100), inv.gross); assert.equal(Math.round(o.net * 100), inv.net); assert.equal(o.total, 179.8);
    assert.equal(Math.round(o.pk.fin.due * 100), inv.gross);
    assert.equal(avl(await get(`b/${A}/prod/pA`), 'br1'), 998); assert.equal(avl(await get(`b/${A}/prod/pB`), 'br1'), 1000);
    // עובד לא שולח חלק מהשורות (כדי "להוריד" שורה בלי לשלוח אותה)
    const id2 = await order(WS, [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pB', qty: 12, price: 6.25 }]);
    await ok(call('arOc', E1, { id: id2, reqId: rid() }));
    await ok(call('orderPick', E1, { id: id2, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: true }] }));
    assert.equal((await call('orderInvPv', E1, { id: id2, lines: [o0[0]] })).reason, 'manager-only');
  });

  it('סבב 2: עובד מגדיל כמות ומוסיף מוצר מהקטלוג – המחיר מהשרת; ההזמנה והמלאי תואמים', async () => {
    const id = await order(WS, [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pB', qty: 12, price: 6.25 }]);
    await ok(call('arOc', E1, { id, reqId: rid() }));
    await ok(call('orderPick', E1, { id, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: true }] }));
    // המחיר שהשרת נותן ל-pC ללקוח הזה = המחיר שהזמנה חדשה מקבלת (createOrder בלי מחיר)
    const ref = await ok(call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { name: 'מסעדת הים', phone: '0541111111' }, custId: WS, items: [{ pid: 'pC', qty: 1 }] }));
    const pC = (await get(`b/${A}/ord/${ref.id}`)).items[0].price;
    await ok(call('cancelOrder', MGR, { id: ref.id, reason: 'בדיקה' }));
    const q0 = { pA: avl(await get(`b/${A}/prod/pA`), 'br1'), pC: avl(await get(`b/${A}/prod/pC`), 'br1') };
    const lines = [{ n: 'מגש עמוק', q: 5, p: 89.9, k: 0 }, { n: 'כוס', q: 12, p: 6.25, k: 1 }, { pid: 'pC', q: 2 }];
    const pv = await ok(call('orderInvPv', E1, { id, lines }));
    assert.deepEqual(pv.lines.map((l) => [l.n, l.q, l.p]), [['מגש עמוק', 5, 89.9], ['כוס', 12, 6.25], ['מפית', 2, pC]]);
    // אותו מחיר במפורש – מותר; מחיר אחר – נדחה
    assert.equal((await call('orderInvPv', E1, { id, lines: lines.slice(0, 2).concat([{ pid: 'pC', q: 2, p: pC }]) })).status, 'OK');
    assert.equal((await call('orderInvPv', E1, { id, lines: lines.slice(0, 2).concat([{ pid: 'pC', q: 2, p: pC + 1 }]) })).reason, 'manager-only');
    assert.equal((await call('orderInvPv', E1, { id, lines: lines.slice(0, 2).concat([{ pid: 'pX', q: 1 }]) })).reason, 'prod-off');
    const r = await ok(call('orderPickFin', E1, { id, sig: pv.sig, lines }));
    const inv = await get(`b/${A}/ardoc/${r.ar.id}`);
    assert.equal(inv.gross, pv.gross);
    assert.deepEqual(inv.lines.map((l) => [l.pid, l.q, l.p]), [['pA', 5, 89.9], ['pB', 12, 6.25], ['pC', 2, pC]]);
    const o = await get(`b/${A}/ord/${id}`);
    assert.deepEqual(o.items.map((x) => [x.pid, x.qty, x.price]), [['pA', 5, 89.9], ['pB', 12, 6.25], ['pC', 2, pC]]);
    assert.equal(Math.round(o.gross * 100), inv.gross);
    assert.equal(avl(await get(`b/${A}/prod/pA`), 'br1'), q0.pA - 2); assert.equal(avl(await get(`b/${A}/prod/pC`), 'br1'), q0.pC - 2);
  });

  it('סבב 3: מחיר מוצר חדש לפי vm/vr של ההזמנה; מינימום ועלות לעובד; קרטונים שלמים; עלות; סניף מקור; לקוח חסום', async () => {
    const id = await order(WS, [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pK', qty: 6, price: 10 }]);
    await ok(call('arOc', E1, { id, reqId: rid() }));
    await ok(call('orderPick', E1, { id, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: true }] }));
    const base = [{ n: 'מגש עמוק', q: 3, p: 89.9, k: 0 }, { n: 'קרטון כוסות', q: 6, p: 10, k: 1 }];
    const pv = (lines, uid) => call('orderInvPv', uid || E1, { id, lines });
    // 1. vm / vr של ההזמנה (לא של הלקוח היום): ex + 18% → 5/1.18 = 4.24 ומעוגל ל-4.5; ex + 10% → 4.55 ומעוגל ל-4.9; inc → 5
    assert.equal((await ok(pv(base.concat([{ pid: 'pC', q: 1 }])))).lines[2].p, 4.5);
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ vr: 10 }));
    assert.equal((await ok(pv(base.concat([{ pid: 'pC', q: 1 }])))).lines[2].p, 4.9);
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ vm: 'inc', vr: 18 }));
    assert.equal((await ok(pv(base.concat([{ pid: 'pC', q: 1 }])))).lines[2].p, 5);
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ vm: 'ex' }));
    // 2. מוצר בלי מחיר עם עלות – עובד נדחה (price-floor), מנהל – מותר
    assert.equal((await pv(base.concat([{ pid: 'pY', q: 1 }]))).reason, 'price-floor');
    assert.equal((await pv(base.concat([{ pid: 'pY', q: 1 }]), MGR)).status, 'OK');
    // 3. קרטונים שלמים: הגדלה ל-7 / מוצר חדש בכמות 1 – נדחים; 12 – מותר, ct מחושב
    assert.equal((await pv([base[0], Object.assign({}, base[1], { q: 7 })])).reason, 'cto-qty');
    // 21.12.2026: מוצר חדש בכמות שאינה קרטון שלם = "ללא קרטון" במחיר חנות (לפני מע"מ), לא נדחה
    { const L = (await ok(pv(base.concat([{ pid: 'pK', q: 1 }])))).lines[2]; assert.equal(L.p, 8.5); } // 10 ÷ 1.18 = 8.47, מעוגל ל-8.5 (כלל 22.12.2026)
    // בדיקה עצמאית, סבב 4: מנהל אישר 2 "ללא קרטון" במחיר הסיטונאי, ובאותה הזמנה גם קרטון באותו מחיר – עובד שמקטין מוצר אחר לא נחסם; הגדלת ה"ללא קרטון" – נדחית
    {
      await prep(async (d) => { await d.doc(`b/${A}/ordcfg/price`).set({ pct: 0 }); await d.doc(`b/${A}/prod/pK/p/ws`).set({ wp: 7 }); await d.doc(`b/${A}/prod/pK/p/cost`).delete(); });
      const id2 = await order(WS, [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pK', qty: 2, price: 7, nc: true }, { pid: 'pK', qty: 6, price: 7 }]);
      await ok(call('arOc', E1, { id: id2, reqId: rid() })); await ok(call('orderPick', E1, { id: id2, reqId: rid(), l: [0, 1, 2].map((i) => ({ i, ok: true })) }));
      const ln = (a, b) => [{ n: 'מגש עמוק', q: a, p: 89.9, k: 0 }, { n: 'קרטון כוסות', q: b, p: 7, k: 1 }, { n: 'קרטון כוסות', q: 6, p: 7, k: 2 }];
      const g = await call('orderInvPv', E1, { id: id2, lines: ln(2, 2) }); assert.equal(g.status, 'OK', g.text);
      assert.equal((await call('orderInvPv', E1, { id: id2, lines: ln(3, 3) })).reason, 'price-floor');
      await prep(async (d) => { await d.doc(`b/${A}/ordcfg/price`).delete(); await d.doc(`b/${A}/prod/pK/p/ws`).delete(); await d.doc(`b/${A}/prod/pK/p/cost`).set({ cost: 3 }); });
    }
    // הזמנה שנפתחה ללקוח פרטי (inc) – לא נכפים קרטונים ולא מוצגים קרטונים
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ vm: 'inc' }));
    { const L = (await ok(pv([base[0], Object.assign({}, base[1], { q: 5 })], MGR))).lines[1]; assert.deepEqual([L.q, L.u || ''], [5, '']); }
    { const L = (await ok(pv([base[0], base[1]], MGR))).lines[1]; assert.deepEqual([L.q, L.u || ''], [6, '']); }
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ vm: 'ex' }));
    // 6. לקוח חסום – עובד נדחה
    await prep((d) => d.doc(`b/${A}/cust/${WS}`).update({ blk: true }));
    assert.equal((await pv(base)).reason, 'cust-blocked');
    await prep((d) => d.doc(`b/${A}/cust/${WS}`).update({ blk: false }));
    // 5. סניף מקור קבוע (ordcfg/main.src) – מוצר חדש יורד מ-br2
    await prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ vat: 18, src: { br1: 'br2' } }));
    const q2 = avl(await get(`b/${A}/prod/pC`), 'br2');
    const lines = [base[0], Object.assign({}, base[1], { q: 12 }), { pid: 'pC', q: 2 }];
    const p = await ok(pv(lines));
    assert.equal(p.lines[1].u, '2 קרטונים × 6');
    const r = await ok(call('orderPickFin', E1, { id, sig: p.sig, lines }));
    const o = await get(`b/${A}/ord/${id}`);
    const k = o.items.find((x) => x.pid === 'pK'), c = o.items.find((x) => x.pid === 'pC');
    assert.equal(k.qty, 12); assert.equal(k.ct, 6); assert.equal(k.c, 3, '4. עלות ביום ההזמנה נשמרת');
    assert.equal(c.from, 'br2'); assert.equal(avl(await get(`b/${A}/prod/pC`), 'br2'), q2 - 2);
    const inv = await get(`b/${A}/ardoc/${r.ar.id}`);
    assert.deepEqual(inv.lines.map((l) => [l.pid, l.q, l.fr || '']), [['pA', 3, ''], ['pK', 12, ''], ['pC', 2, 'br2']]);
    assert.equal(Math.round(o.gross * 100), inv.gross);
  });

  it('סבב 3: הזמנה עסקית ב"שולם" (מלפני השינוי) – מנהל מבטל "שולם", "בטיפול", ומסיימים ב"טופל"', async () => {
    const id = await order(WI, ITEMS);
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ status: 'paid', paid: { method: 'cash', at: 1, by: E1 } }));
    assert.equal((await call('unpayOrder', E1, { id, reason: 'x' })).reason, 'manager-only');
    await ok(call('unpayOrder', MGR, { id, reason: 'לקוח עסקי – תשלום מכרטיס הלקוח' }));
    assert.equal((await ok(call('setOrderStatus', E1, { id, status: 'work' }))).status, 'work');
    await ok(call('orderPick', E1, { id, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: true }, { i: 2, ok: true }] }));
    const pv = await ok(call('orderInvPv', E1, { id }));
    const r = await ok(call('orderPickFin', E1, { id, sig: pv.sig }));
    assert.equal(r.ar.t, 'inv'); assert.equal((await get(`b/${A}/ord/${id}`)).status, 'out');
  });

  it('תיקון סבב 1: שורת התאמה (חבילה) נעולה לעובד', async () => {
    const id = await order(WS, [{ pid: 'pA', qty: 3, price: 89.9 }, { pid: 'pB', qty: 12, price: 6.25 }]);
    await ok(call('arOc', E1, { id, reqId: rid() }));
    await ok(call('orderPick', E1, { id, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: true }] }));
    // מחיר חבילה: הסכום נמוך ב-₪30 מסכום הפריטים → שורת "התאמה לפי מחיר החבילה" של ‎-30 (k = 2)
    const o = await get(`b/${A}/ord/${id}`);
    await prep((d) => d.doc(`b/${A}/ord/${id}`).update({ total: Math.round((o.total - 30) * 100) / 100 }));
    const base = [{ n: 'מגש עמוק', q: 3, p: 89.9, k: 0 }, { n: 'כוס', q: 12, p: 6.25, k: 1 }, { n: 'התאמה לפי מחיר החבילה', q: 1, p: -30, k: 2 }];
    const pv0 = await ok(call('orderInvPv', E1, { id, lines: base }));
    assert.equal(pv0.lines.length, 3);
    // איפוס שורת ההתאמה (מבטל את ההנחה ומגדיל את החשבונית) – נדחה; גם השמטה שלה
    assert.equal((await call('orderInvPv', E1, { id, lines: base.map((l) => (l.k === 2 ? Object.assign({}, l, { q: 0 }) : l)) })).reason, 'manager-only');
    assert.equal((await call('orderInvPv', E1, { id, lines: base.slice(0, 2) })).reason, 'manager-only');
    // הקטנת מוצר אמיתי עם שורת ההתאמה במקומה – מותר, והסכום קטן
    const pv = await ok(call('orderInvPv', E1, { id, lines: base.map((l) => (l.k === 1 ? Object.assign({}, l, { q: 6 }) : l)) }));
    assert.ok(pv.gross < pv0.gross);
    // מנהל – כן משנה את שורת ההתאמה
    assert.equal((await call('orderInvPv', MGR, { id, lines: base.map((l) => (l.k === 2 ? Object.assign({}, l, { q: 0 }) : l)) })).status, 'OK');
  });

  it('תיקון סבב 1: החתימה מכסה את כל המסמך – שינוי בכרטיס הלקוח אחרי התצוגה → pv-stale', async () => {
    const id = await picked();
    const pv = await ok(call('orderInvPv', E1, { id }));
    await prep((d) => d.doc(`b/${A}/cust/${WS}`).update({ bn: 'מסעדת הים החדשה בע"מ' }));
    assert.equal((await call('orderPickFin', E1, { id, sig: pv.sig })).reason, 'pv-stale');
    const pv2 = await ok(call('orderInvPv', E1, { id }));
    await prep((d) => d.doc(`b/${A}/cust/${WS}`).update({ terms: { b: 'eom', d: 60 } }));
    assert.equal((await call('orderPickFin', E1, { id, sig: pv2.sig })).reason, 'pv-stale', 'תנאי תשלום / מועד');
    assert.equal((await all('ardoc')).length, 0);
    const pv3 = await ok(call('orderInvPv', E1, { id }));
    const r = await ok(call('orderPickFin', E1, { id, sig: pv3.sig }));
    const inv = await get(`b/${A}/ardoc/${r.ar.id}`);
    assert.equal(inv.custSnap.name, 'מסעדת הים החדשה בע"מ'); assert.equal(inv.terms, 'שוטף+60');
  });

  it('תיקון סבב 1: "נשלח" / "ממתין לתשלום" לא מפיקים חשבונית ללקוח עסקי בשוטף מחוץ ל"טופל"; מנהל רק עם force', async () => {
    const id = await order(WS);
    await ok(call('setOrderStatus', E1, { id, status: 'work' }));
    assert.equal((await call('setOrderStatus', E1, { id, status: 'out' })).reason, 'use-fin');
    assert.equal((await call('setOrderStatus', E1, { id, status: 'wait_pay' })).reason, 'use-fin');
    assert.equal((await call('setOrderStatus', MGR, { id, status: 'out' })).reason, 'use-fin');
    const n = await order(WS);
    assert.equal((await call('setOrderStatus', E1, { id: n, status: 'wait_pay' })).reason, 'use-fin', 'גם מ"חדשה"');
    assert.equal((await all('ardoc')).length, 0);
    const r = await ok(call('setOrderStatus', MGR, { id, status: 'out', force: true }));
    assert.equal(r.status, 'wait_pay'); assert.equal(r.ar.t, 'inv');
    const lg = await all(`ord/${id}/log`);
    assert.ok(lg.some((x) => x.act === 'finforce'), 'העקיפה נרשמה ביומן');
    // סבב 2 (1.12.2026): גם לקוח עסקי מיידי – נחסם; "שולם" → "יצא" בלי חשבונית – נחסם לעובד (מנהל עם force – חשבונית מס קבלה כמו קודם)
    const i = await order(WI);
    await ok(call('setOrderStatus', E1, { id: i, status: 'work' }));
    assert.equal((await call('setOrderStatus', E1, { id: i, status: 'wait_pay' })).reason, 'use-fin');
    assert.equal((await call('setOrderStatus', E1, { id: i, status: 'out' })).reason, 'use-fin');
    const ip = await order(WI);
    // סבב 3: "שולם" בהזמנה עסקית בלי חשבונית – נחסם בשרת (התשלום מכרטיס הלקוח); מנהל עם force – נרשם ביומן
    assert.equal((await call('markOrderPaid', E1, { id: ip, method: 'cash' })).reason, 'use-card');
    assert.equal((await call('markOrderPaid', MGR, { id: ip, method: 'cash' })).reason, 'use-card');
    await ok(call('markOrderPaid', MGR, { id: ip, method: 'cash', force: true }));
    assert.ok((await all(`ord/${ip}/log`)).some((x) => x.act === 'finforce'));
    assert.equal((await call('setOrderStatus', E1, { id: ip, status: 'out' })).reason, 'use-fin');
    assert.equal((await call('setOrderStatus', E1, { id: ip, status: 'done' })).reason, 'use-fin');
    assert.equal((await ok(call('setOrderStatus', MGR, { id: ip, status: 'out', force: true }))).ar.t, 'ir');
    // לקוח פרטי – כמו קודם
    // הזמנה עסקית שכבר ב"ממתין לתשלום" (לפני השינוי) חוזרת ל"בטיפול" ומסתיימת ב"טופל" (החלטת בעל העסק, בלי מיגרציה)
    const wp = await order(WS);
    await prep((d) => d.doc(`b/${A}/ord/${wp}`).update({ status: 'wait_pay' }));
    assert.equal((await ok(call('setOrderStatus', E1, { id: wp, status: 'work' }))).status, 'work');
    const p = await order(PR, [{ pid: 'pA', qty: 1, price: 89.9 }], E1);
    assert.equal((await ok(call('setOrderStatus', E1, { id: p, status: 'wait_pay' }))).status, 'wait_pay');
  });

  it('תיקון סבב 1: dlvList מסנן בשאילתה – הזמנות "יצא" ישנות (בלי טופל) לא נכנסות', async () => {
    await prep(async (d) => { const b = d.batch(); for (let k = 0; k < 5; k++) b.set(d.doc(`b/${A}/ord/old${k}`), { no: 900 + k, status: 'out', br: 'br1', cust: { name: 'ישן' }, items: [], at: 1 }); await b.commit(); });
    const id = await picked();
    const pv = await ok(call('orderInvPv', E1, { id }));
    await ok(call('orderPickFin', E1, { id, sig: pv.sig }));
    assert.equal((await get(`b/${A}/ord/${id}`)).pkf.w, true);
    assert.deepEqual((await ok(call('dlvList', COUR, {}))).L.map((x) => x.id), [id]);
  });

  it('רק לקוח עסקי (גם מיידי – סבב 2), רק אחרי ליקוט תואם', async () => {
    const p = await picked(PR);
    assert.equal((await call('orderInvPv', E1, { id: p })).reason, 'not-biz');
    // סבב 2: לקוח עסקי מיידי – חשבונית מס (לא חשבונית מס קבלה), ממתין למשלוח, בלי תשלום בהזמנה
    const i = await picked(WI);
    const pvi = await ok(call('orderInvPv', E1, { id: i }));
    const ri = await ok(call('orderPickFin', E1, { id: i, sig: pvi.sig }));
    assert.equal(ri.ar.t, 'inv'); assert.equal(ri.status, 'out');
    const oi = await get(`b/${A}/ord/${i}`);
    assert.equal(oi.paid, undefined); assert.equal(oi.inv.t, 'inv');
    assert.equal((await get(`b/${A}/ardoc/${ri.ar.id}`)).terms, 'מיידי');
    const n = await order(WS);
    await ok(call('setOrderStatus', E1, { id: n, status: 'work' }));
    assert.equal((await call('orderInvPv', E1, { id: n })).reason, 'no-pick');
    // ליקוט שהשאיר מוצר חסר בהזמנה (בלי updateOrder) – לא מפיקים
    const m = await order(WS, ITEMS);
    await ok(call('setOrderStatus', E1, { id: m, status: 'work' }));
    await ok(call('orderPick', E1, { id: m, reqId: rid(), l: [{ i: 0, ok: true }, { i: 1, ok: false, act: 'rm' }, { i: 2, ok: true }] }));
    assert.equal((await call('orderInvPv', E1, { id: m })).reason, 'pick-items');
    // "הגיע" על הזמנה שלא עברה "טופל" – נדחה
    assert.equal((await call('orderArrived', MGR, { id: m })).reason, 'bad-status');
  });
});
