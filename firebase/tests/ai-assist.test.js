'use strict';
// עוזר ניהולי (4.12.2026, פרק 12): ai-assist.js – aiAsk (מודל מדומה, gemini-mock), aiRecs (בקוד, בלי מודל), aiCfg, ואוטומציות (runAuto בתוך התהליך).
// רץ מול האמולטור, חלק מ-test:multibiz:1 (אחרי reports.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-aia';
const MGR = 'ai_mgr', E1 = 'ai_e1', E2 = 'ai_e2', SUPER = 'ai_super';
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
let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const get = async (p) => { let v; await prep(async (d) => { v = (await d.doc(p).get()).data(); }); return v; };
const DAY = 864e5;
const asks = () => GM.state.requests.filter((r) => r.kind === 'aiask');
const PHONE = '050-9876543';
const ord = (id, o) => [`b/${A}/ord/${id}`, Object.assign({ no: 1, at: Date.now() - DAY, br: 'br1', status: 'new', by: E1, byName: 'דני', custId: 'c1', cust: { name: 'מסעדת דנה', phone: PHONE }, total: 20, items: [{ pid: 'pA', n: 'עוגה', qty: 2, price: 10 }] }, o)];

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'ע', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { orders: true, scan: opt.scan !== false },
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רותי', role: 'employee', active: true, br: ['br2'] });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/push_tokens/${MGR}`), { pushTokens: ['tokM'] });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 100, br2: 5 }, min: { br1: 200 } });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    b.set(d.doc(`b/${A}/prod/pS`), { name: 'נגמר מהר', price: 5, barcode: '', on: true, q: { br1: 10 } });
    b.set(d.doc(`b/${A}/prod/pZ`), { name: 'לא נמכר', price: 3, barcode: '', on: true, q: { br1: 7 } });
    for (const [p, v] of opt.ords || []) b.set(d.doc(p), v);
    for (const [p, v] of opt.docs || []) b.set(d.doc(p), v);
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv(); await GM.start();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
});
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => GM.reset());

describe('עוזר ניהולי – שאלה בשפה פשוטה (aiAsk)', () => {
  it('מנהל: המודל בוחר כלי, השרת מחשב, למודל נשלח רק סיכום – בלי פרטי לקוח; תשובה עם מספרים וקישור לדוח', async () => {
    await seed({ ords: [ord('o1', { at: Date.now() - 1000 }), ord('o2', { at: Date.now() - 2000, no: 2, total: 30 })] });
    const r = await ok(call('aiAsk', MGR, { q: 'כמה מכרנו השבוע?' }));
    assert.equal(r.tool, 'sales');
    assert.equal(r.text, 'תשובה מדומה');
    assert.equal(r.rec, true);
    assert.equal(r.link.v, 'rep'); assert.equal(r.link.r, 'sum');
    const f = r.facts.find((x) => x.l === 'הזמנות (בלי מבוטלות)');
    assert.equal(f.v, 2);
    assert.deepEqual(r.quota, { used: 1, limit: 30 });
    const R = asks();
    assert.equal(R.length, 2, 'בחירת כלי + ניסוח');
    const names = R[0].body.tools[0].functionDeclarations.map((t) => t.name);
    assert.ok(names.includes('profit') && names.includes('to_order'));
    assert.ok(!JSON.stringify(R[0].body).includes(PHONE));
    assert.ok(!JSON.stringify(R[1].body).includes(PHONE), 'רק סיכום – בלי טלפון הלקוח');
    assert.equal(R[1].body.toolConfig.functionCallingConfig.mode, 'NONE');
  });

  it('עובד: אין כלי רווח ברשימה; גם אם המודל מבקש רווח – אין נתון ואין סבב שני', async () => {
    await seed({ ords: [ord('o1')] });
    GM.state.aiask = (body) => ((body.contents || []).some((c) => (c.parts || []).some((p) => p.functionResponse)) ? { text: 'x' } : { calls: [{ name: 'profit', args: {} }] });
    const r = await ok(call('aiAsk', E1, { q: 'מה הרווח החודש?' }));
    assert.match(r.text, /אין לך הרשאה/);
    assert.equal(r.facts, undefined);
    const R = asks();
    assert.equal(R.length, 1);
    const names = R[0].body.tools[0].functionDeclarations.map((t) => t.name);
    assert.ok(!names.includes('profit') && !names.includes('product_profit'));
  });

  it('מנהל: רווח החודש – עלות ורווח; עובד ששואל מי קיבל הכי הרבה הזמנות – בלי עמודת רווח', async () => {
    await seed({ ords: [ord('o1', { at: Date.now() - 1000 })] });
    GM.state.aiask = (body) => ((body.contents || []).some((c) => (c.parts || []).some((p) => p.functionResponse)) ? { text: 'ok' } : { calls: [{ name: 'profit', args: { period: 'month' } }] });
    const m = await ok(call('aiAsk', MGR, { q: 'מה הרווח החודש' }));
    assert.equal(m.facts.find((x) => x.l === 'סה"כ רווח').v, 12); // 20 - 2×4
    GM.reset();
    GM.state.aiask = (body) => ((body.contents || []).some((c) => (c.parts || []).some((p) => p.functionResponse)) ? { text: 'ok' } : { calls: [{ name: 'by_employee', args: { period: 'month' } }] });
    const e = await ok(call('aiAsk', E1, { q: 'איזה עובד קיבל הכי הרבה הזמנות' }));
    assert.equal(e.rows[0].name, 'דני');
    assert.ok(!e.cols.some((c) => c.k === 'profit'));
    assert.ok(!('profit' in e.rows[0]));
  });

  it('מה צריך להזמין – מתוך poSuggest, קישור למסך "מה להזמין"', async () => {
    await seed();
    GM.state.aiask = (body) => ((body.contents || []).some((c) => (c.parts || []).some((p) => p.functionResponse)) ? { text: 'ok' } : { calls: [{ name: 'to_order', args: {} }] });
    const r = await ok(call('aiAsk', MGR, { q: 'מה צריך להזמין?' }));
    assert.deepEqual(r.link, { v: 'poSug' });
    assert.equal(r.rows[0].name, 'עוגה'); assert.equal(r.rows[0].rec, 100);
  });

  it('בלי כלי מתאים – תשובת המודל; בלי AI בעסק – נחסם; מכסה יומית', async () => {
    await seed();
    GM.state.aiask = () => ({ text: 'אין לי כלי לזה' });
    const r = await ok(call('aiAsk', MGR, { q: 'מה מזג האוויר' }));
    assert.equal(r.tool, null); assert.equal(r.text, 'אין לי כלי לזה');
    assert.equal((await call('aiAsk', MGR, { q: '' })).status, 'INVALID_ARGUMENT');
    await prep((d) => d.doc(`b/${A}/scan_usage/_aiask`).set({ day: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }), count: 30 }));
    const q = await call('aiAsk', MGR, { q: 'כמה מכרנו' });
    assert.equal(q.status, 'RESOURCE_EXHAUSTED'); assert.equal(q.reason, 'ai-ask-limit');
    await seed({ scan: false });
    const f = await call('aiAsk', MGR, { q: 'כמה מכרנו' });
    assert.equal(f.status, 'FAILED_PRECONDITION');
  });
});

describe('המלצות בקוד (aiRecs) – בלי מודל', () => {
  it('הזמנה חדשה: מה הלקוח מזמין בדרך כלל, ואזהרה על כמות / סכום חריגים', async () => {
    const t = Date.now();
    await seed({ ords: [1, 2, 3, 4].map((k) => ord('c' + k, { at: t - k * DAY, no: k, items: [{ pid: 'pA', n: 'עוגה', qty: 2, price: 10 }].concat(k === 1 ? [{ pid: 'pZ', n: 'לא נמכר', qty: 1, price: 3 }] : []) })) });
    const r = await ok(call('aiRecs', E1, { k: 'cust', custId: 'c1', items: [{ pid: 'pA', qty: 20 }], total: 500 }));
    assert.equal(r.n, 4);
    assert.deepEqual(r.L.map((x) => [x.pid, x.qty]), [['pA', 2]], 'מוצר שהוזמן פעם אחת – לא מומלץ');
    assert.equal(r.warn.length, 2);
    assert.equal(asks().length, 0, 'בלי פנייה למודל');
    const n = await ok(call('aiRecs', E1, { k: 'cust', custId: 'c1', items: [{ pid: 'pA', qty: 3 }], total: 30 }));
    assert.equal(n.warn.length, 0);
  });

  it('מלאי: עומד להיגמר לפי קצב מכירה, כמות מומלצת, ומוצרים שלא נמכרים; עובד – רק בסניף שלו', async () => {
    const t = Date.now();
    await seed({ ords: [1, 2, 3].map((k) => ord('s' + k, { at: t - k * DAY, no: k, items: [{ pid: 'pS', n: 'נגמר מהר', qty: 20, price: 5 }] })) });
    const r = await ok(call('aiRecs', MGR, { k: 'stock', br: 'br1' }));
    const s = r.soon.find((x) => x.pid === 'pS');
    assert.equal(s.perDay, 2); assert.equal(s.days, 5); assert.equal(s.rec, 18); // 2 ליום × 14 − 10
    assert.ok(r.dead.some((x) => x.pid === 'pZ') && r.dead.some((x) => x.pid === 'pA'));
    assert.equal((await call('aiRecs', E2, { k: 'stock', br: 'br1' })).status, 'PERMISSION_DENIED');
  });

  it('רווחיות (מנהל בלבד): רווח נמוך, הנחה חריגה, מחיר קנייה שעלה', async () => {
    const t = Date.now();
    await seed({ ords: [ord('p1', { total: 8.4, items: [{ pid: 'pA', n: 'עוגה', qty: 2, price: 4.2 }] }), ord('p2', { no: 2, disc: 30 })],
      docs: [[`b/${A}/pprice/s1_pA`, { sup: 's1', supN: 'ספק', pid: 'pA', n: 'עוגה', prev: 10, last: 12, lastAt: t, prevAt: t - 30 * DAY }]] });
    const r = await ok(call('aiRecs', MGR, { k: 'prof' }));
    assert.equal(r.low[0].id, 'p1');
    assert.equal(r.disc[0].id, 'p2');
    assert.equal(r.up[0].pct, 20);
    assert.equal((await call('aiRecs', E1, { k: 'prof' })).status, 'PERMISSION_DENIED');
  });
});

describe('אוטומציות (aiCfg / aiAuto)', () => {
  it('ברירת מחדל כבוי; רק מנהל משנה; ריצה יומית – התראה למנהל פעם אחת ביום, בלי שינוי בהזמנות', async () => {
    const t = Date.now();
    const yest = new Date(t - DAY).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
    await seed({ ords: [ord('l1', { dv: { d: yest, st: 'wait' } }), ord('u1', { no: 2, at: t - 10 * DAY })] });
    const c0 = await ok(call('aiCfg', MGR, {}));
    assert.deepEqual(c0.cfg, { late: false, unpaid: false, short: false, again: false, promo: true });
    assert.equal((await call('aiCfg', E1, { late: true })).status, 'PERMISSION_DENIED');
    const AA = require('../functions/ai-assist.js')._core;
    const T = require('../functions/lib/tenant.js');
    const biz = await T.loadBiz(A);
    const PUSH = [];
    const send = async (tokens, msg) => { PUSH.push(msg); return tokens.map((x) => ({ token: x, ok: true })); };
    assert.deepEqual((await AA.runAuto({ bizzes: [biz], send }))[A], { skip: 'off' });
    await ok(call('aiCfg', MGR, { late: true, unpaid: true, short: true }));
    const before0 = await get(`b/${A}/ord/l1`);
    assert.ok(before0 && before0.no === 1);
    const r = (await AA.runAuto({ bizzes: [biz], send }))[A];
    assert.equal(r.res.late.n, 1);
    assert.equal(r.res.unpaid.n, 1);
    assert.equal(r.res.short.n, 1);
    assert.equal(PUSH.length, 1, JSON.stringify(r)); assert.equal(PUSH[0].k, 'aia');
    assert.match(PUSH[0].body, /באיחור/);
    assert.deepEqual((await AA.runAuto({ bizzes: [biz], send }))[A], { skip: 'done' });
    assert.equal(PUSH.length, 1);
    const after0 = await get(`b/${A}/ord/l1`);
    assert.deepEqual(after0, before0, 'האוטומציה לא כותבת להזמנות');
    const c1 = await ok(call('aiCfg', MGR, {}));
    assert.equal(c1.cfg.late, true); assert.equal(c1.last.res.late.n, 1);
  });
});
