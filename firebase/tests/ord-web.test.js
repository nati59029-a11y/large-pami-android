'use strict';
// דף הזמנה בקישור (7.12.2026, חלק א): ordWeb – דף, קטלוג, שליחה (createCore), הגבלת קצב, הדלקה/כיבוי בהגדרות.
// רץ בתוך התהליך מול אמולטור Firestore (כמו sec-ord-create.test.js). אין פנייה לרשת.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
const MGR = 'ow_mgr', MSP = 'ow_msp';

const A = 'biz-ow1', SP = 'biz-owsp', OFF = 'biz-ow0';
let env, W, ORD;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
function fakeRes() { return { code: 0, headers: {}, body: '', j: null, headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = String(b); this.headersSent = true; return this; }, json(o) { this.j = o; this.headersSent = true; return this; } }; }
let ipN = 0;
async function hit(method, biz, body, ip) {
  const res = fakeRes();
  await W.handle({ method, query: { b: biz }, body, ip: ip || ('10.0.0.' + (++ipN % 250)), headers: {}, rawBody: Buffer.from(JSON.stringify(body || {})) }, res, Date.now());
  return res;
}
const rid = (n) => 'reqreqreqreq' + String(n).padStart(4, '0');
const order = (extra) => Object.assign({ op: 'send', reqId: rid(1), cart: [{ id: 'pA', q: 2 }], name: 'דנה לוי', phone: '050-1234567', ship: 'pick', note: 'בבקשה מהר' }, extra || {});
const BIZ = (id, f, web) => ({ name: 'עסק ' + id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: f, brand: { name: 'המאפייה', colors: { acc: '#123456' } },
  org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }], banks: [], cards: [] } });

async function seed() {
  await env.clearFirestore();
  W.hits.clear();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), BIZ(A, { orders: true }));
    b.set(d.doc(`b/${A}/ordcfg/main`), { web: { on: true } });
    b.set(d.doc(`b/${A}/cat/c_1`), { name: 'עוגות', ord: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, bp: { br1: 12 }, on: true, q: { br1: 5 }, cat: 'c_1' });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 8, on: true, q: { br1: 3 }, r: { br1: 3 } }); // הכול שמור = אזל
    b.set(d.doc(`b/${A}/prod/pC`), { name: 'כבוי', price: 5, on: false });
    b.set(d.doc(`b/${A}/prod/pD`), { name: 'עוגיות', price: 20, on: true }); // בלי מלאי מנוהל
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 50 }); // מעל המחיר – הזמנה מהדף לא נחסמת במינימום
    b.set(d.doc(`b/${A}/promo/m1`), { n: 'עוגיות ב-15', type: 'pct', pct: 25, on: true, pids: ['pD'] });
    b.set(d.doc(`b/${A}/cust/c1`), { name: 'דנה', phone: '0501234567', wholesale: true });
    b.set(d.doc(`b/${A}/cust/c9`), { name: 'חסום', phone: '0509999999', blk: true });
    b.set(d.doc(`b/${A}/private/pay`), { mode: 'link', link: 'https://pay.example/biz' });
    b.set(d.doc(`b/${A}/staff/e1`), { name: 'עובד', role: 'employee', active: true, perms: { ord: true } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc('users/' + MGR), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: MGR + '@x.invalid', createdAt: 1 });
    b.set(d.doc('users/e1'), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: 'e1@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${SP}/admins/${MSP}`), { email: 's@x.invalid' });
    b.set(d.doc(`b/${SP}/staff/${MSP}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc('users/' + MSP), { bizId: SP, role: 'admin', active: true, bizStatus: 'active', email: MSP + '@x.invalid', createdAt: 1 });
    b.set(d.doc('b/' + SP), BIZ(SP, { orders: true, sp: true }));
    b.set(d.doc(`b/${SP}/ordcfg/main`), { web: { on: true } });
    b.set(d.doc('b/' + OFF), BIZ(OFF, { orders: true }));
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  W = require('../functions/ord-web')._core;
  ORD = require('../functions/orders')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('דף הזמנה בקישור (ordWeb)', () => {
  it('GET: דף בעברית RTL עם שם העסק והצבע שלו; CSP עם nonce', async () => {
    const r = await hit('GET', A);
    assert.equal(r.code, 200);
    assert.match(r.body, /<html lang="he" dir="rtl">/);
    assert.match(r.body, /המאפייה/);
    assert.match(r.body, /--acc:#123456/);
    assert.match(r.headers['Content-Security-Policy'], /script-src 'nonce-[A-Za-z0-9+/=]+'/);
  });

  it('דף כבוי / עסק לא קיים / ספיישל פרינט – 404', async () => {
    assert.equal((await hit('GET', OFF)).code, 404);
    assert.equal((await hit('GET', SP)).code, 404);
    assert.equal((await hit('GET', 'nope-biz')).code, 404);
    assert.equal((await hit('POST', OFF, { op: 'cat' })).code, 404);
  });

  it('קטלוג: מחיר סניף, מבצע, אזל/במלאי בלי כמויות, מוצר כבוי לא מוצג, קטגוריות', async () => {
    const r = await hit('POST', A, { op: 'cat' });
    assert.equal(r.code, 200);
    const by = Object.fromEntries(r.j.items.map((x) => [x.id, x]));
    assert.deepEqual(Object.keys(by).sort(), ['pA', 'pB', 'pD']);
    assert.equal(by.pA.p, 12); assert.equal(by.pA.out, false); assert.equal(by.pA.c, 'c_1');
    assert.equal(by.pB.out, true);
    assert.equal(by.pD.p, 15); assert.equal(by.pD.op, 20); assert.equal(by.pD.pn, 'עוגיות ב-15');
    for (const x of r.j.items) { assert.equal(x.q, undefined); assert.equal(x.r, undefined); }
    assert.deepEqual(r.j.cats, [{ id: 'c_1', n: 'עוגות' }]);
  });

  it('שליחה: הזמנה חדשה, src web-link, מחיר מחושב בשרת, מלאי שמור, קישור תשלום; לקוח עסקי לא מקבל מחירון בלי אימות', async () => {
    const r = await hit('POST', A, order({ cart: [{ id: 'pA', q: 2 }, { id: 'pD', q: 1 }], price: 1 }));
    assert.equal(r.code, 400, 'שדה מחיר מהדפדפן נדחה');
    const ok = await hit('POST', A, order({ cart: [{ id: 'pA', q: 2 }, { id: 'pD', q: 1 }] }));
    assert.equal(ok.code, 200, JSON.stringify(ok.j));
    assert.equal(ok.j.no, 1); assert.equal(ok.j.pay, 'https://pay.example/biz');
    const L = await coll(`b/${A}/ord`);
    assert.equal(L.length, 1);
    const d = L[0];
    assert.equal(d.status, 'new'); assert.equal(d.src, 'web-link'); assert.equal(d.by, 'web');
    assert.equal(d.custId, undefined, 'בלי אימות – לא מקושר לכרטיס');
    assert.deepEqual(d.web, { ship: 'pick', cid: 'c1' });
    assert.equal(d.vm, 'inc', 'מחיר לקוח רגיל');
    assert.equal(d.items.find((x) => x.pid === 'pA').price, 12);
    assert.equal(d.items.find((x) => x.pid === 'pD').price, 15, 'מבצע');
    assert.equal(d.total, 39); assert.equal(ok.j.total, 39);
    assert.match(d.note, /^איסוף עצמי · בבקשה מהר/);
    assert.equal((await get(`b/${A}/prod/pA`)).r.br1, 2, 'שמירת מלאי רגילה');
    const again = await hit('POST', A, order({ cart: [{ id: 'pA', q: 2 }, { id: 'pD', q: 1 }] }));
    assert.equal(again.j.dup, true, 'אותו reqId – הזמנה אחת');
    assert.equal((await coll(`b/${A}/ord`)).length, 1);
  });

  it('בדיקת קלט: אזל, כבוי, משלוח בלי כתובת, טלפון שגוי, כמות לא שלמה, לקוח חסום, מלכודת', async () => {
    assert.equal((await hit('POST', A, order({ cart: [{ id: 'pB', q: 1 }] }))).code, 409);
    assert.equal((await hit('POST', A, order({ cart: [{ id: 'pC', q: 1 }] }))).code, 409);
    assert.equal((await hit('POST', A, order({ ship: 'ship' }))).code, 400);
    assert.equal((await hit('POST', A, order({ phone: '123' }))).code, 400);
    assert.equal((await hit('POST', A, order({ cart: [{ id: 'pA', q: 1.5 }] }))).code, 400);
    assert.equal((await hit('POST', A, order({ note: '4580 1234 5678 9012' }))).code, 400);
    assert.equal((await hit('POST', A, order({ phone: '0509999999' }))).code, 403);
    const hp = await hit('POST', A, order({ hp: 'bot' }));
    assert.equal(hp.code, 200);
    assert.equal((await coll(`b/${A}/ord`)).length, 0);
  });

  it('הגבלת קצב: לכל טלפון (5 בשעה) ולכל IP', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await hit('POST', A, order({ reqId: rid(10 + i), cart: [{ id: 'pD', q: 1 }] }))).code, 200);
    assert.equal((await hit('POST', A, order({ reqId: rid(20), cart: [{ id: 'pD', q: 1 }] }))).code, 429);
    W.hits.clear();
    let last = 0;
    for (let i = 0; i < 61; i++) last = (await hit('POST', A, { op: 'cat' }, '9.9.9.9')).code;
    assert.equal(last, 429);
  });

  it('setOrderCfg { web }: מנהל מדליק/מכבה, נשמר קישור; עובד – לא; לא בעסק עם ספיישל פרינט', async () => {
    const off = await call('setOrderCfg', MGR, { web: { on: false } });
    assert.equal(off.status, 'OK', off.text);
    assert.equal(off.result.web.on, false);
    assert.match(off.result.web.url, /\/ordWeb\?b=biz-ow1$/);
    assert.equal((await get(`b/${A}/ordcfg/main`)).web.on, false);
    assert.equal((await hit('GET', A)).code, 404);
    assert.equal((await call('setOrderCfg', MGR, { web: { on: true } })).status, 'OK');
    assert.equal((await hit('GET', A)).code, 200);
    assert.equal((await call('setOrderCfg', 'e1', { web: { on: false } })).status, 'PERMISSION_DENIED');
    assert.equal((await call('setOrderCfg', MGR, { web: { on: 'yes' } })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('setOrderCfg', MSP, { web: { on: true } })).reason, 'feature-off');
  });
});
