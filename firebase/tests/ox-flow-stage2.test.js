'use strict';
// הזמנה חדשה – שלב ב' (16.12.2026): ספק בשורה ידנית (sup), תצוגת הנחה בשורה (dk/lp/dp), שיוך לקוח לסניפים (brs), ועמודת הנחה ב-PDF. מול האמולטור.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-o';
const ALL = { scan: true, shelf: true, feedback: true, tasks: true, suppliers: true, requests: true, cashClose: true, yemot: true, orders: true };
const MGR = 'r_mgr', E1 = 'r_e1', E2 = 'r_e2', NOORD = 'r_no', SUPER = 'r_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
let env, n = 0;
const rid = () => 'req' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false };
async function seed(features) {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'א', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: features || ALL,
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: MGR, role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: E2, role: 'employee', active: true, br: ['br2'] });
    b.set(d.doc(`b/${A}/staff/${NOORD}`), { name: NOORD, role: 'employee', active: true, perms: NONE });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker'], [NOORD, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 3, br2: 0 } });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 7.5, barcode: '729', on: true, q: { br1: 0, br2: 10 } });
    await b.commit();
  });
}
const cust = { name: 'דנה', phone: '050-1234567' };
// 2.12.2026 (מלאי שמור): זמין = q פחות השמור (r). הזמנה חדשה שומרת ולא מורידה q – הבדיקות הקיימות בודקות את הזמין (שווה ל-q של המודל הקודם)
const avl = (p, br) => Math.round(((p && p.q && p.q[br]) || 0) * 1000 - ((p && p.r && p.r[br]) || 0) * 1000) / 1000;
before(async () => { env = await H.getEnv(); require('../functions/index.js'); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());


const P = require(path.join(__dirname, '..', 'functions', 'lib', 'ar-pdf.js'));
const ARD = require(path.join(__dirname, '..', 'functions', 'lib', 'ar-doc.js'));
const { extract } = require('./pdf-text');
const rev = (s) => Array.from(s).reverse().join('');

describe('שלב ב׳ – שורות הזמנה', () => {
  it('שורה ידנית עם ספק: נשמר כשדה נפרד; בשורת מוצר – נדחה; ארוך מ-60 – נדחה', async () => {
    const r = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust, items: [{ n: 'מגבות', qty: 2, price: 7, sup: 'פלאס' }] });
    assert.equal(r.status, 'OK', r.text);
    const o = await get(`b/${A}/ord/${r.result.id}`);
    assert.equal(o.items[0].sup, 'פלאס'); assert.equal(o.items[0].n, 'מגבות'); assert.equal(o.total, 14);
    const r2 = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 1, price: 10, sup: 'x' }] });
    assert.equal(r2.status, 'INVALID_ARGUMENT', r2.text);
    const r3 = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust, items: [{ n: 'a', qty: 1, price: 1, sup: 'ס'.repeat(61) }] });
    assert.equal(r3.status, 'INVALID_ARGUMENT', r3.text);
  });
  it('הנחה באחוזים: נשמרת, הסכום לפי המחיר אחרי ההנחה; אחוז שלא מתאים למחיר – נדחה', async () => {
    const r = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 4, price: 9, dk: 'pct', lp: 10, dp: 10 }] });
    assert.equal(r.status, 'OK', r.text);
    const o = await get(`b/${A}/ord/${r.result.id}`);
    assert.deepEqual([o.items[0].dk, o.items[0].lp, o.items[0].dp, o.items[0].price], ['pct', 10, 10, 9]); assert.equal(o.total, 36);
    for (const it of [{ pid: 'pA', qty: 1, price: 8, dk: 'pct', lp: 10, dp: 10 }, { pid: 'pA', qty: 1, price: 9, dk: 'pct', lp: 10 }, { pid: 'pA', qty: 1, price: 9, dk: 'pct', lp: 10, dp: 100 }, { pid: 'pA', qty: 1, price: 9, lp: 10 }, { pid: 'pA', qty: 1, price: 9, dk: 'zz', lp: 10 }]) {
      const x = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [it] });
      assert.equal(x.status, 'INVALID_ARGUMENT', JSON.stringify(it) + ' ' + x.text);
    }
  });
  it('הנחת לקוח: lp גבוה מהמחיר – נשמר; lp לא גבוה – נדחה; עם אחוז – נדחה', async () => {
    const r = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 2, price: 8.5, dk: 'cust', lp: 10 }, { n: 'ידני', qty: 1, price: 4, dk: 'cust', lp: 5, sup: 'כהן' }] });
    assert.equal(r.status, 'OK', r.text);
    const o = await get(`b/${A}/ord/${r.result.id}`);
    assert.deepEqual([o.items[0].dk, o.items[0].lp, o.items[0].dp], ['cust', 10, undefined]); assert.equal(o.items[1].lp, 5); assert.equal(o.items[1].sup, 'כהן'); assert.equal(o.total, 21);
    const x = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 1, price: 10, dk: 'cust', lp: 10 }] });
    assert.equal(x.status, 'INVALID_ARGUMENT', x.text);
    const y = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 1, price: 9, dk: 'cust', lp: 10, dp: 10 }] });
    assert.equal(y.status, 'INVALID_ARGUMENT', y.text);
  });
  it('מחיר רגיל מזויף (lp שאינו המחיר האמיתי): תצוגת ההנחה יורדת, המחיר נשאר', async () => {
    const r = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 1, price: 10, dk: 'cust', lp: 50 }, { pid: 'pA', qty: 1, price: 100, dk: 'pct', lp: 200, dp: 50 }] });
    assert.equal(r.status, 'OK', r.text);
    const o = await get(`b/${A}/ord/${r.result.id}`);
    assert.equal(o.items[0].dk, undefined); assert.equal(o.items[0].lp, undefined); assert.equal(o.items[1].dk, undefined); assert.equal(o.total, 110);
  });
  it('עובד: מגבלת המחיר המינימלי חלה על המחיר אחרי ההנחה (כמו שינוי מחיר רגיל)', async () => {
    await prep((d) => d.doc(`b/${A}/ordcfg/price`).set({ pct: 0, upd: 1 }));
    const r = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 1, price: 3, dk: 'pct', lp: 10, dp: 70 }] });
    assert.notEqual(r.status, 'OK', 'מתחת לעלות (4) – חייב להידחות: ' + r.text);
  });
  it('עדכון הזמנה: שורה בלי dk – תצוגת ההנחה יורדת, הספק נשמר כשנשלח שוב', async () => {
    const r = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 1, price: 9, dk: 'pct', lp: 10, dp: 10 }, { n: 'ידני', qty: 1, price: 2, sup: 'פלאס' }] });
    assert.equal(r.status, 'OK', r.text);
    const u = await call('updateOrder', MGR, { id: r.result.id, items: [{ pid: 'pA', qty: 2, price: 9 }, { n: 'ידני', qty: 1, price: 2, sup: 'פלאס' }] });
    assert.equal(u.status, 'OK', u.text);
    const o = await get(`b/${A}/ord/${r.result.id}`);
    assert.equal(o.items[0].dk, undefined); assert.equal(o.items[1].sup, 'פלאס'); assert.equal(o.total, 20);
  });
});

describe('שלב ב׳ – שיוך לקוח לסניפים', () => {
  it('עובד בהקמה: brs נשמר; סניף שלא קיים – נדחה; שינוי שיוך קיים – מנהל בלבד; מנהל משנה', async () => {
    const r = await call('saveCust', E1, { cust: { name: 'דוד לוי', phone: '0529998888', brs: ['br1', 'br2', 'br1'] }, fill: true });
    assert.equal(r.status, 'OK', r.text);
    let c = await get(`b/${A}/cust/${r.result.id}`);
    assert.deepEqual(c.brs, ['br1', 'br2']);
    const bad = await call('saveCust', E1, { cust: { name: 'x', phone: '0521110000', brs: ['nope'] } });
    assert.equal(bad.status, 'INVALID_ARGUMENT', bad.text);
    const e = await call('saveCust', E1, { id: r.result.id, cust: { brs: ['br1'] } });
    assert.equal(e.status, 'PERMISSION_DENIED', e.text);
    const m = await call('saveCust', MGR, { id: r.result.id, cust: { brs: ['br2'] } });
    assert.equal(m.status, 'OK', m.text);
    c = await get(`b/${A}/cust/${r.result.id}`);
    assert.deepEqual(c.brs, ['br2']);
    const f = await call('saveCust', E1, { cust: { name: 'דוד לוי', phone: '0529998888', brs: ['br1'] }, fill: true }); // fill לא דורס שיוך קיים
    assert.equal(f.status, 'OK', f.text);
    c = await get(`b/${A}/cust/${r.result.id}`);
    assert.deepEqual(c.brs, ['br2']);
  });
  it('עובד: לקוח בלי שיוך – מותר לשייך; מנהל מוחק שיוך ב-[]', async () => {
    const r = await call('saveCust', MGR, { cust: { name: 'רחל', phone: '0527776666' } });
    assert.equal(r.status, 'OK', r.text);
    const e = await call('saveCust', E1, { id: r.result.id, cust: { brs: ['br1'] } });
    assert.equal(e.status, 'OK', e.text);
    assert.deepEqual((await get(`b/${A}/cust/${r.result.id}`)).brs, ['br1']);
    const m = await call('saveCust', MGR, { id: r.result.id, cust: { brs: [] } });
    assert.equal(m.status, 'OK', m.text);
    assert.equal((await get(`b/${A}/cust/${r.result.id}`)).brs, undefined);
  });
});

describe('שלב ב׳ – סניף ההזמנה לפי שיוך הלקוח (הערת בודק)', () => {
  it('לקוח משויך ל-br2: עובד מ-br1 נחסם, עובד מ-br2 פותח; מנהל רשאי בכל סניף; לקוח בלי שיוך – כמו קודם', async () => {
    await prep((d) => d.doc(`b/${A}/cust/cB2`).set({ name: 'משה', phone: '0524443333', brs: ['br2'], at: 1 }));
    await prep((d) => d.doc(`b/${A}/cust/cNo`).set({ name: 'יעקב', phone: '0524443334', at: 1 }));
    const c2 = { name: 'משה', phone: '0524443333' };
    const e1 = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: c2, custId: 'cB2', items: [{ n: 'א', qty: 1, price: 5 }] });
    assert.equal(e1.status, 'PERMISSION_DENIED', e1.text); assert.match(e1.text, /cust-br/);
    const e2 = await call('createOrder', E2, { reqId: rid(), br: 'br2', cust: c2, custId: 'cB2', items: [{ n: 'א', qty: 1, price: 5 }] });
    assert.equal(e2.status, 'OK', e2.text);
    const m = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust: c2, custId: 'cB2', items: [{ n: 'א', qty: 1, price: 5 }] });
    assert.equal(m.status, 'OK', m.text);
    const n = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { name: 'יעקב', phone: '0524443334' }, custId: 'cNo', items: [{ n: 'א', qty: 1, price: 5 }] });
    assert.equal(n.status, 'OK', n.text);
  });
});

describe('קישור אוטומטי ללקוח קיים (בלי custId): ת"ז → טלפון → שם מדויק, רק התאמה אחת', () => {
  const it1 = [{ n: 'א', qty: 1, price: 5 }];
  const ord = async (uid, br, cust) => { const r = await call('createOrder', uid, { reqId: rid(), br, cust, items: it1 }); return { r, o: r.status === 'OK' ? await get(`b/${A}/ord/${r.result.id}`) : null }; };
  it('טלפון של לקוח משויך ל-br2: עובד מ-br1 נחסם; עובד מ-br2 – ההזמנה מקושרת ללקוח', async () => {
    await prep((d) => d.doc(`b/${A}/cust/cAuto1`).set({ name: 'אהרן קישור', phone: '0525550001', brs: ['br2'], at: 1 }));
    const a = await ord(E1, 'br1', { name: 'שם אחר', phone: '052-555-0001' });
    assert.equal(a.r.status, 'PERMISSION_DENIED', a.r.text); assert.match(a.r.text, /cust-br/);
    const b = await ord(E2, 'br2', { name: 'שם אחר', phone: '0525550001' });
    assert.equal(b.r.status, 'OK', b.r.text); assert.equal(b.o.custId, 'cAuto1');
  });
  it('טלפון נוסף (phs), ת"ז, ושם מדויק יחיד – מקושרים', async () => {
    await prep(async (d) => {
      await d.doc(`b/${A}/cust/cAuto2`).set({ name: 'בנימין קישור', phone: '0525550002', phs: ['0525550012'], at: 1 });
      await d.doc(`b/${A}/cust/t012345678`).set({ name: 'גד קישור', phone: '0525550003', tz: '012345678', at: 1 });
      await d.doc(`b/${A}/cust/cAuto4`).set({ name: 'דן קישור', phone: '0525550004', at: 1 });
    });
    assert.equal((await ord(E1, 'br1', { name: 'x', phone: '0525550012' })).o.custId, 'cAuto2');
    assert.equal((await ord(E1, 'br1', { name: 'x', phone: '0525559999', tz: '12345678' })).o.custId, 't012345678');
    assert.equal((await ord(E1, 'br1', { name: ' דן קישור ', phone: '0525559998' })).o.custId, 'cAuto4');
  });
  it('לא מקשרים: שם של שני לקוחות, טלפון של שני לקוחות (גם לא לפי השם), לקוח שהועבר (mv), ובלי שום התאמה', async () => {
    await prep(async (d) => {
      await d.doc(`b/${A}/cust/cAuto5`).set({ name: 'זבולון כפול', phone: '0525550005', at: 1 });
      await d.doc(`b/${A}/cust/cAuto6`).set({ name: 'זבולון כפול', phone: '0525550006', at: 1 });
      await d.doc(`b/${A}/cust/cAuto7`).set({ name: 'חיים יחיד', phone: '0525550007', at: 1 });
      await d.doc(`b/${A}/cust/cAuto8`).set({ name: 'טוביה', phone: '0525550017', phs: ['0525550007'], at: 1 });
      await d.doc(`b/${A}/cust/cAuto9`).set({ name: 'יוסף הועבר', phone: '0525550009', brs: ['br2'], mv: 't099999999', at: 1 });
    });
    for (const c of [{ name: 'זבולון כפול', phone: '0525559997' }, { name: 'חיים יחיד', phone: '0525550007' }, { name: 'יוסף הועבר', phone: '0525550009' }, { name: 'אף אחד', phone: '0525559996' }]) {
      const x = await ord(E1, 'br1', c);
      assert.equal(x.r.status, 'OK', x.r.text); assert.equal(x.o.custId, undefined, JSON.stringify(c));
    }
  });
  it('הערות בודק: טלפון של איש קשר (phx), שם העסק (bn), ת"ז סותרת לא מקשרת (וגם לא לפי שם), לקוח חסום – עובד נחסם ומנהל מקושר', async () => {
    await prep(async (d) => {
      await d.doc(`b/${A}/cust/cAutoP`).set({ name: 'מנחם קשר', phone: '0525550020', cts: [{ n: 'נחום', ph: '0525550021' }], phx: ['0525550020', '0525550021'], at: 1 });
      await d.doc(`b/${A}/cust/cAutoN`).set({ name: 'סעדיה', bn: 'עסק קישור בעמ', phone: '0525550022', at: 1 });
      await d.doc(`b/${A}/cust/cAutoT`).set({ name: 'לוי סותר', phone: '0525550023', tz: '000111222', at: 1 });
      await d.doc(`b/${A}/cust/cAutoB`).set({ name: 'עזרא חסום', phone: '0525550024', blk: true, at: 1 });
    });
    assert.equal((await ord(E1, 'br1', { name: 'x', phone: '0525550021' })).o.custId, 'cAutoP');
    assert.equal((await ord(E1, 'br1', { name: 'עסק קישור בעמ', phone: '0525559995' })).o.custId, 'cAutoN');
    const t = await ord(E1, 'br1', { name: 'לוי סותר', phone: '0525550023', tz: '333444555' });
    assert.equal(t.r.status, 'OK', t.r.text); assert.equal(t.o.custId, undefined);
    assert.equal((await ord(E1, 'br1', { name: 'y', phone: '0525550023', tz: '000111222' })).o.custId, 'cAutoT');
    const b = await ord(E1, 'br1', { name: 'y', phone: '0525550024' });
    assert.equal(b.r.status, 'PERMISSION_DENIED', b.r.text); assert.match(b.r.text, /cust-blocked/);
    assert.equal((await ord(MGR, 'br1', { name: 'y', phone: '0525550024' })).o.custId, 'cAutoB');
  });
  it('custId שנשלח – נשאר כמו שהוא (לא מחפשים)', async () => {
    await prep((d) => d.doc(`b/${A}/cust/cAutoX`).set({ name: 'כלב שלח', phone: '0525550010', at: 1 }));
    const r = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { name: 'בנימין קישור', phone: '0525550002' }, custId: 'cAutoX', items: it1 });
    assert.equal(r.status, 'OK', r.text); assert.equal((await get(`b/${A}/ord/${r.result.id}`)).custId, 'cAutoX');
  });
});

describe('שלב ב׳ – מסמך (PDF) ושורות המסמך', () => {
  it('ordLines מעביר dk/lp/dp רק כשתקין; הסכום לפי המחיר', () => {
    const L = ARD.ordLines({ total: 21, items: [{ pid: 'p', n: 'א', qty: 2, price: 9, dk: 'pct', lp: 10, dp: 10 }, { n: 'ב', qty: 1, price: 3, dk: 'cust', lp: 2 }] });
    assert.deepEqual([L[0].dk, L[0].lp, L[0].dp, L[0].p], ['pct', 10, 10, 9]);
    assert.equal(L[1].dk, undefined); assert.equal(L.length, 2);
  });
  it('PDF: בלי הנחה – בלי עמודת הנחה; עם הנחה – עמודה, מחיר לפני ההנחה, והסכום לא משתנה', async () => {
    const base = { t: 'oc', no: 5, d: '2026-12-16', biz: { name: 'עסק' }, cust: { name: 'לקוח' }, vm: 'inc', rate: 18 };
    const a = await extract(await P.render(Object.assign({}, base, { lines: [{ n: 'שוקולד', q: 4, p: 4.5 }] })));
    assert.ok(!a.some((l) => l.includes(rev('הנחה'))), a.join('\n'));
    const docB = Object.assign({}, base, { lines: [{ n: 'שוקולד', q: 4, p: 4.5, dk: 'pct', lp: 5, dp: 10 }, { n: 'קפה', q: 1, p: 8, dk: 'cust', lp: 10 }] });
    const k = P.calc(docB); assert.equal(k.gross, 2600);
    const b = await extract(await P.render(docB));
    const t = b.join('\n');
    assert.ok(t.includes(rev('הנחה')), t); assert.ok(t.includes('10%'), t); assert.ok(t.includes('5.00') && t.includes('18.00') && t.includes('26.00'), t);
    assert.ok(t.includes(rev('מחיר לקוח')), t);
  });
  it('PDF: "מחיר לקוח" עם מספר גדול – נשבר לשורה שנייה בעמודה, הסכום שלם והשורה הבאה במקומה (הערת בודק)', async () => {
    const doc = { t: 'oc', no: 6, d: '2026-12-16', biz: { name: 'עסק' }, cust: { name: 'לקוח' }, vm: 'inc', rate: 18,
      lines: [{ n: 'מכונה', q: 1, p: 987654.32, dk: 'cust', lp: 1234567.89 }, { n: 'שוקולד', q: 1, p: 4.5 }] };
    const L = (await extract(await P.render(doc))).flat(), t = L.join('\n');
    // לפי השורות: שורת "מכונה" עם "מחיר לקוח"; הסכום שלו לבד בשורה הבאה (נשבר בתוך העמודה – לא צמוד לעמודת המחיר); אחריה שורת "שוקולד"
    const i = L.findIndex((l) => l.includes(rev('מכונה')));
    assert.ok(i >= 0 && L[i].includes(rev('מחיר לקוח')) && L[i].includes('1,234,567.89'), t);
    assert.equal(L[i].split('987,654.32').length, 2, 'הסכום של "מחיר לקוח" לא באותה שורה (רק סה"כ השורה): ' + t);
    assert.equal(L[i + 1], '₪987,654.32', t);
    assert.ok(L[i + 2].includes(rev('שוקולד')), t);
  });
});
