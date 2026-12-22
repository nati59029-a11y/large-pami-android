'use strict';
// אליאקספרס סבב 1 שלב D (21.12.2026): aex-req.js – בקשת קנייה, אישור מנהל, פתיחת מסך התשלום, "בוצעה קנייה", מעקב משלוח.
// רץ מול אמולטור Firestore, חלק מ-test:multibiz:1. הפונקציות נקראות בתוך התהליך (.run – כמו web-price.test.js), כדי שאפשר יהיה
// להחליף את שליחת ההתראה בשליחה מדומה (HOOK.send) ולבדוק למי נשלחה. כל הנתונים מומצאים.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-aexf', B = 'biz-aexfb', OFFB = 'biz-aexfo';
const MGR = 'f_mgr', M2 = 'f_m2', E1 = 'f_e1', E2 = 'f_e2', LOOK = 'f_look', REQ = 'f_req', BM = 'f_bm', BE = 'f_be', OM = 'f_om';
const MON = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
const URL1 = 'https://he.aliexpress.com/item/1005006123456789.html';
let FX, R, env, n = 0;
const sent = []; // { toks, msg }
const rid = () => 'rq' + Date.now().toString(36) + (n++) + 'aexf';
async function call(name, uid, data) {
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
async function ok(name, uid, data) { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; }
async function no(name, uid, data, status, reason) { const r = await call(name, uid, data); assert.equal(r.status, status, name + ' ' + JSON.stringify(data) + ': ' + (r.text || JSON.stringify(r.result))); if (reason) assert.equal(r.reason, reason, name + ': ' + r.text); return r; }
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const tok = (u) => 'fcm_' + u + '_'.repeat(30);
const toWho = () => sent.flatMap((s) => s.toks).map((t) => t.replace(/^fcm_|_+$/g, '')).sort();
const line = (o) => Object.assign({ url: URL1, n: 'מעמד לטלפון', qty: 1, unit: 10000 }, o || {});
const req = (uid, lines, o) => ok('aexReq', uid, Object.assign({ reqId: rid(), br: 'br1', lines }, o || {}));

async function seed() {
  await env.clearFirestore();
  sent.length = 0;
  await prep(async (d) => {
    const b = d.batch();
    const org = (br) => ({ v: 1, branches: br ? [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }] : [], banks: [], cards: [] });
    for (const [id, f, br] of [[A, { aex: true }, true], [B, { aex: true }, false], [OFFB, {}, false]]) b.set(d.doc('b/' + id), { name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: f, org: org(br) });
    const P = `b/${A}/`;
    for (const m of [MGR, M2]) { b.set(d.doc(P + 'admins/' + m), { email: m + '@x.invalid' }); b.set(d.doc(P + 'staff/' + m), { name: m === MGR ? 'המנהל' : 'מנהל 2', role: 'manager', active: true }); b.set(d.doc(P + 'push_tokens/' + m), { pushTokens: [tok(m)] }); }
    for (const [u, nm, br] of [[E1, 'דני', ['br1']], [E2, 'רותי', null], [LOOK, 'צופה', null], [REQ, 'מבקש', null]]) {
      b.set(d.doc(P + 'staff/' + u), Object.assign({ name: nm, role: 'employee', active: true, pushTokens: [tok(u)] }, br ? { br } : {}));
    }
    b.set(d.doc(P + 'aexu/' + E1), { lv: 'buy' });
    b.set(d.doc(P + 'aexu/' + E2), { lv: 'buy' });
    b.set(d.doc(P + 'aexu/' + LOOK), { lv: 'look' });
    b.set(d.doc(P + 'aexu/' + REQ), { lv: 'req' });
    b.set(d.doc(P + 'prod/p1'), { name: 'מעמד', q: { br1: 3 } });
    b.set(d.doc(`b/${B}/admins/${BM}`), { email: 'bm@x.invalid' });
    b.set(d.doc(`b/${B}/staff/${BE}`), { name: 'עובד ב', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/aexu/${BE}`), { lv: 'free' });
    b.set(d.doc(`b/${OFFB}/admins/${OM}`), { email: 'om@x.invalid' });
    for (const [u, biz, role] of [[MGR, A, 'admin'], [M2, A, 'admin'], [E1, A, 'worker'], [E2, A, 'worker'], [LOOK, A, 'worker'], [REQ, A, 'worker'], [BM, B, 'admin'], [BE, B, 'worker'], [OM, OFFB, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    await b.commit();
  });
}

describe('אליאקספרס – בקשת קנייה, אישור, תשלום ומעקב (שלב D)', { skip: !process.env.FIRESTORE_EMULATOR_HOST && 'אמולטור Firestore לא רץ' }, () => {
  before(async () => {
    env = await H.getEnv();
    if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
    if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
    FX = require('../functions/index.js');
    R = require('../functions/aex-req.js')._core;
    R.HOOK.send = async (toks, msg) => { sent.push({ toks, msg }); return toks.map((t) => ({ token: t, ok: true })); };
  });
  after(async () => { R.HOOK.send = null; try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
  beforeEach(() => seed());

  it('תקרות: בתוך התקרה ok; מוצר 200.01 ₪ / קנייה 500.01 ₪ – ממתין לאישור + התראה למנהלים; עובד "בקשת קנייה" – תמיד אישור; מנהל – תמיד ok', async () => {
    const a = await req(E1, [line({ unit: 20000 }), line({ unit: 15000, qty: 2 })]);
    assert.deepEqual([a.st, a.need, a.est], ['ok', 'ok', 50000]);
    assert.equal(sent.length, 0);
    const b = await req(E1, [line({ unit: 20001 })]);
    assert.deepEqual([b.st, b.why], ['wait', 'item']);
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.equal(sent[0].msg.k, 'aex'); assert.equal(sent[0].msg.id, b.id);
    const c = await req(E1, [line({ unit: 10000, qty: 5 }), line({ unit: 1 })]);
    assert.deepEqual([c.st, c.why], ['wait', 'buy']);
    assert.deepEqual([(await req(REQ, [line({ unit: 100 })])).why, (await req(MGR, [line({ unit: 9000000 })])).st], ['lv', 'ok']);
    const d = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([d.by, d.byName, d.br, d.apr, d.item, d.lines[1].est, d.lines[1].url], [E1, 'דני', 'br1', 50000, 20000, 30000, URL1]);
    assert.equal((await coll(`b/${A}/aexr/${a.id}/log`)).length, 1);
  });

  it('חודשי: שתי בקשות של 600 ₪ (תקרה 1,000) – השנייה ממתינה; noAprMax נמוך מתקרת העובד – גובר', async () => {
    await prep((d) => Promise.all([d.doc(`b/${A}/aexcfg/main`).set({ noAprMax: 0 }), d.doc(`b/${A}/aexu/${E1}`).set({ lv: 'buy', buy: 70000 })]));
    const a = await req(E1, [line({ unit: 20000, qty: 3 })]);
    assert.equal(a.st, 'ok');
    await ok('aexStart', E1, { id: a.id });
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 60000);
    const b = await req(E1, [line({ unit: 20000, qty: 3 })]);
    assert.deepEqual([b.st, b.why], ['wait', 'mon']);
    await prep((d) => d.doc(`b/${A}/aexcfg/main`).set({ noAprMax: 30000 }));
    const c = await req(E2, [line({ unit: 15000, qty: 2 }), line({ unit: 1000 })]);
    assert.deepEqual([c.st, c.why], ['wait', 'buy']);
  });

  it('aexStart במקביל לשתי בקשות מאושרות אוטומטית – לא עוקף את התקרה החודשית (השנייה חוזרת לאישור)', async () => {
    await prep((d) => d.doc(`b/${A}/aexcfg/main`).set({ noAprMax: 0 }));
    await prep((d) => d.doc(`b/${A}/aexu/${E2}`).set({ lv: 'buy', buy: 70000, item: 70000 }));
    const a = await req(E2, [line({ unit: 60000 })]), b = await req(E2, [line({ unit: 60000 })]);
    assert.deepEqual([a.st, b.st], ['ok', 'ok']);
    sent.length = 0;
    const [x, y] = await Promise.all([ok('aexStart', E2, { id: a.id }), ok('aexStart', E2, { id: b.id })]);
    assert.deepEqual([x.st, y.st].sort(), ['open', 'wait']);
    assert.equal((await get(`b/${A}/aexm/${E2}_${MON}`)).sum, 60000);
    assert.deepEqual(toWho(), [M2, MGR]);
    const w = [x, y].find((r) => r.st === 'wait');
    assert.deepEqual([w.ok, w.why], [false, 'mon']);
    const open = [a, b][[x, y].indexOf([x, y].find((r) => r.st === 'open'))];
    assert.deepEqual((await ok('aexStart', E2, { id: open.id })).dup, true); // פתיחה חוזרת – בלי שמירה כפולה
    assert.equal((await get(`b/${A}/aexm/${E2}_${MON}`)).sum, 60000);
    await no('aexStart', E2, { id: a.id === open.id ? b.id : a.id }, 'failed-precondition', 'bad-st'); // חזר לאישור – לא נפתח
  });

  it('אישור מנהל, שינוי כמות ודחייה – רק מנהל; התראה לעובד; ממתין לא נפתח לתשלום', async () => {
    const a = await req(E1, [line({ unit: 30000 })]);
    assert.equal(a.st, 'wait');
    await no('aexStart', E1, { id: a.id }, 'failed-precondition', 'bad-st');
    await no('aexAct', E1, { id: a.id, act: 'ok' }, 'permission-denied', 'manager-only');
    await no('aexAct', E1, { id: a.id, act: 'qty', lines: [{ i: 0, qty: 9 }] }, 'permission-denied', 'manager-only');
    sent.length = 0;
    const q = await ok('aexAct', MGR, { id: a.id, act: 'qty', lines: [{ i: 0, qty: 2 }] });
    assert.deepEqual([q.st, q.est], ['wait', 60000]);
    await ok('aexAct', MGR, { id: a.id, act: 'ok' });
    let d = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([d.st, d.apr, d.ap.by, d.lines[0].qty], ['ok', 60000, MGR, 2]);
    assert.deepEqual(toWho(), [E1, E1]);
    await ok('aexStart', E1, { id: a.id }); // אושר ע"י מנהל – בלי בדיקת תקרה נוספת
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 60000);
    const b = await req(E1, [line({ unit: 30000 })]);
    await ok('aexAct', MGR, { id: b.id, act: 'rej' }); // סיבה – רשות
    const c = await req(E1, [line({ unit: 30000 })]);
    await ok('aexAct', M2, { id: c.id, act: 'rej', why: 'יש במלאי' });
    d = await get(`b/${A}/aexr/${c.id}`);
    assert.deepEqual([d.st, d.rej.why, d.rej.by], ['rej', 'יש במלאי', M2]);
    await no('aexAct', MGR, { id: c.id, act: 'ok' }, 'failed-precondition', 'bad-st');
    await no('aexAct', MGR, { id: a.id, act: 'rej' }, 'failed-precondition', 'bad-st'); // כבר בתשלום
    await no('aexAct', MGR, { id: b.id, act: 'zz' }, 'invalid-argument', 'bad-act');
    await no('aexAct', MGR, { id: a.id, act: 'qty', lines: [{ i: 0, qty: 0 }] }, 'invalid-argument', 'bad-qty');
  });

  it('"לא בוצעה קנייה" וביטול משחררים את הסכום השמור; ביטול אחרי קנייה – נדחה', async () => {
    const a = await req(E1, [line({ unit: 20000 })]);
    await ok('aexStart', E1, { id: a.id });
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 20000);
    sent.length = 0;
    const n1 = await ok('aexAct', E1, { id: a.id, act: 'none' });
    assert.deepEqual([n1.st, n1.nn], ['wait', 1]); // עובד – חוזר לאישור מנהל
    assert.deepEqual([(await get(`b/${A}/aexm/${E1}_${MON}`)).sum, (await get(`b/${A}/aexm/${E1}_${MON}`)).nn], [0, 1]);
    const d = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([d.res, d.why, d.opens], [undefined, 'again', 1]);
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.match(sent[0].msg.body, /200 ₪ · פתיחה 1 · 1 פעמים החודש/);
    await ok('aexAct', MGR, { id: a.id, act: 'ok' });
    assert.equal((await ok('aexStart', E1, { id: a.id })).opens, 2);
    sent.length = 0;
    await ok('aexAct', E1, { id: a.id, act: 'cx', why: 'מצאתי בארץ' });
    assert.deepEqual([(await get(`b/${A}/aexr/${a.id}`)).st, (await get(`b/${A}/aexm/${E1}_${MON}`)).sum, (await get(`b/${A}/aexm/${E1}_${MON}`)).nn], ['cx', 0, 2]);
    assert.match(sent.find((x) => x.toks[0].includes(MGR)).msg.title, /בוטל אחרי פתיחת התשלום/);
    await no('aexStart', E1, { id: a.id }, 'failed-precondition', 'bad-st');
    // מנהל מסמן "לא בוצעה" – חוזר ל"אפשר לשלם", לא נספר
    const c = await req(E1, [line()]);
    await ok('aexStart', E1, { id: c.id });
    assert.equal((await ok('aexAct', MGR, { id: c.id, act: 'none' })).st, 'ok');
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).nn, 2);
    // ביטול לפני פתיחה – בלי התראה
    sent.length = 0;
    await ok('aexAct', E1, { id: c.id, act: 'cx' });
    assert.equal(sent.length, 0);
    const b = await req(E1, [line()]);
    await no('aexDone', E1, { id: b.id, reqId: rid(), paid: 10000 }, 'failed-precondition', 'bad-st'); // בלי פתיחת מסך התשלום
    await ok('aexStart', E1, { id: b.id });
    await ok('aexDone', E1, { id: b.id, reqId: rid(), paid: 10000 });
    await no('aexAct', E1, { id: b.id, act: 'cx' }, 'failed-precondition', 'bad-st');
    await no('aexAct', E1, { id: b.id, act: 'none' }, 'failed-precondition', 'bad-st');
  });

  it('"בוצעה קנייה": aexo נוצר פעם אחת (אותו reqId), הניצול = הסכום ששולם, aexl לשורה "למלאי"; +5.01% – קנייה חריגה + התראה למנהלים', async () => {
    const a = await req(E1, [line({ unit: 10000, qty: 2, stock: true, pid: 'p1', var: 'שחור' }), line({ n: 'כבל', url: null, unit: 5000 })]);
    await ok('aexStart', E1, { id: a.id });
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 25000);
    sent.length = 0;
    const k = rid();
    const r1 = await ok('aexDone', E1, { id: a.id, reqId: k, paid: 26254, no: '8123456789012345' }); // 25000 × 1.0501 = 26252.5
    const r2 = await ok('aexDone', E1, { id: a.id, reqId: k, paid: 26254, no: '8123456789012345' });
    assert.deepEqual([r1.over.why, r1.over.pct, r2.dup], ['pct', 5.02, true]);
    await no('aexDone', E1, { id: a.id, reqId: rid(), paid: 100 }, 'failed-precondition', 'bad-st');
    const o = await get(`b/${A}/aexo/${a.id}`);
    assert.deepEqual([o.paid, o.apr, o.no, o.by, o.br, o.cur, o.lines.length, o.lines[0].amt + o.lines[1].amt, o.lines[0].sh.st, o.lines[0].var, o.over.why], [26254, 25000, '8123456789012345', E1, 'br1', 'ILS', 2, 26254, 'ord', 'שחור', 'pct']);
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 26254);
    assert.deepEqual([(await get(`b/${A}/aexr/${a.id}`)).st, (await get(`b/${A}/aexr/${a.id}`)).res], ['done', undefined]);
    const l = await get(`b/${A}/aexl/p1`);
    assert.deepEqual([l.by, l.o, l.url], [E1, a.id, URL1]);
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.match(sent[0].msg.title, /חריגה/);
    // בדיוק 5% – לא חריגה; סכום לכל שורה
    const b = await req(E1, [line({ unit: 10000 }), line({ unit: 10000 })]);
    await ok('aexStart', E1, { id: b.id });
    sent.length = 0;
    const r3 = await ok('aexDone', E1, { id: b.id, reqId: rid(), paid: 21000, lines: [{ i: 0, amt: 12000 }, { i: 1, amt: 9000 }] });
    assert.equal(r3.over, null);
    assert.deepEqual((await get(`b/${A}/aexo/${b.id}`)).lines.map((x) => x.amt), [12000, 9000]);
    assert.equal(sent.length, 0);
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 26254 + 21000);
  });

  it('קלט לא תקין: קישור לא https / דומיין אחר, כמות 0 / שלילית / עשרונית, סכום שלילי, מוצר לא בקטלוג, סניף לא משויך – נדחים', async () => {
    const C = [
      [{ lines: [line({ url: 'http://www.aliexpress.com/item/1.html' })] }, 'bad-url'], [{ lines: [line({ url: 'https://www.amazon.com/x' })] }, 'bad-url'],
      [{ lines: [line({ qty: 0 })] }, 'bad-qty'], [{ lines: [line({ qty: -2 })] }, 'bad-qty'], [{ lines: [line({ qty: 1.5 })] }, 'bad-qty'],
      [{ lines: [line({ unit: -100 })] }, 'bad-amount'], [{ lines: [line({ unit: 0 })] }, 'bad-amount'], [{ lines: [line({ stock: true, pid: 'nope' })] }, 'bad-pid'],
      [{ lines: [] }, 'bad-lines'], [{ lines: [line()], x: 1 }, 'bad-field'], [{ lines: [line()], br: 'br9' }, 'bad-br'],
    ];
    for (const [inp, why] of C) {
      const r = await call('aexReq', E1, Object.assign({ reqId: rid(), br: 'br1' }, inp));
      assert.equal(r.reason, why, JSON.stringify(inp) + ' ' + r.text);
    }
    await no('aexReq', E1, { reqId: rid(), br: 'br2', lines: [line()] }, 'permission-denied', 'foreign-br');
    await no('aexReq', E1, { reqId: 'short', br: 'br1', lines: [line()] }, 'invalid-argument', 'bad-req');
    assert.deepEqual(await coll(`b/${A}/aexr`), []);
    const a = await req(E1, [line()]);
    await no('aexDone', E1, { id: a.id, reqId: rid(), paid: -5 }, 'invalid-argument', 'bad-amount');
    await no('aexDone', E1, { id: a.id, reqId: rid(), paid: 0 }, 'invalid-argument', 'bad-amount');
    await no('aexDone', E1, { id: a.id, reqId: rid(), paid: 100, no: 'x y' }, 'invalid-argument', 'bad-no');
    // אותו reqId פעמיים ביצירה – בקשה אחת
    const k = rid();
    const [x, y] = [await ok('aexReq', E2, { reqId: k, br: 'br2', lines: [line()] }), await ok('aexReq', E2, { reqId: k, br: 'br2', lines: [line()] })];
    assert.deepEqual([x.id, y.dup], [k, true]);
    await no('aexReq', E1, { reqId: k, br: 'br1', lines: [line()] }, 'invalid-argument', 'bad-req');
  });

  it('הרשאות: עובד רואה ומשנה רק את שלו; "חיפוש והשוואה" / בלי הרשאה – לא מבקש; עסק אחר / תוספת כבויה – נחסמים', async () => {
    const a = await req(E1, [line()]);
    const b = await req(E2, [line()], { br: 'br2' });
    assert.deepEqual((await ok('aexList', E1, {})).L.map((x) => x.id), [a.id]);
    assert.deepEqual((await ok('aexList', MGR, {})).L.map((x) => x.id).sort(), [a.id, b.id].sort());
    assert.deepEqual((await ok('aexList', MGR, { mine: true })).L, []);
    assert.deepEqual((await ok('aexList', MGR, { st: 'ok' })).L.length, 2);
    for (const [fn, d] of [['aexGet', { id: b.id }], ['aexStart', { id: b.id }], ['aexAct', { id: b.id, act: 'cx' }], ['aexDone', { id: b.id, reqId: rid(), paid: 100 }]]) await no(fn, E1, d, 'not-found', 'not-found');
    const g = await ok('aexGet', E1, { id: a.id });
    assert.deepEqual([g.req.id, g.ord, g.log.length, g.req.res], [a.id, null, 1, undefined]);
    await no('aexReq', LOOK, { reqId: rid(), br: 'br1', lines: [line()] }, 'permission-denied', 'no-perm');
    await prep(async (d) => { await d.doc(`b/${A}/staff/f_none`).set({ name: 'בלי', role: 'employee', active: true }); await d.doc('users/f_none').set({ bizId: A, role: 'worker', active: true, bizStatus: 'active', email: 'n@x.invalid', createdAt: 1 }); });
    await no('aexReq', 'f_none', { reqId: rid(), br: 'br1', lines: [line()] }, 'permission-denied', 'no-perm');
    // הרשאה הוסרה אחרי שהבקשה אושרה – לא פותח מסך תשלום (אבל רואה את הבקשה)
    await prep((d) => d.doc(`b/${A}/aexu/${E1}`).delete());
    await no('aexStart', E1, { id: a.id }, 'permission-denied', 'no-perm');
    assert.equal((await ok('aexList', E1, {})).L.length, 1);
    // עסק אחר
    for (const u of [BM, BE]) { await no('aexGet', u, { id: a.id }, 'not-found'); await no('aexAct', u, { id: a.id, act: 'cx' }, 'not-found'); assert.deepEqual((await ok('aexList', u, {})).L, []); }
    await no('aexAct', BM, { id: a.id, act: 'ok', bizId: A }, 'permission-denied', 'foreign-biz');
    assert.equal((await get(`b/${A}/aexr/${a.id}`)).st, 'ok');
    const c = await ok('aexReq', BE, { reqId: rid(), lines: [line()] }); // עסק בלי סניפים
    assert.equal((await get(`b/${B}/aexr/${c.id}`)).br, '_');
    await no('aexReq', OM, { reqId: rid(), lines: [line()] }, 'failed-precondition', 'feature-off');
    await no('aexList', null, {}, 'unauthenticated');
  });

  it('עקיפת תקרה דרך "לא בוצעה": 5 ניסיונות פתיחה + "לא בוצעה" – מהשני דורש אישור מנהל, כל אחד מתריע, ומעל 2 בחודש – כל בקשה חדשה לאישור', async () => {
    const a = await req(E2, [line({ unit: 20000, qty: 2 })]); // 400 ₪ – בתוך התקרה
    assert.equal(a.st, 'ok');
    sent.length = 0;
    let opened = 0;
    for (let k = 0; k < 5; k++) {
      const s = await call('aexStart', E2, { id: a.id });
      if (s.status !== 'OK') { assert.equal(s.reason, 'bad-st'); continue; } // ממתין לאישור חוזר – לא נפתח
      opened++;
      await ok('aexAct', E2, { id: a.id, act: 'none' });
    }
    assert.equal(opened, 1); // בלי אישור מנהל – רק הפתיחה הראשונה
    let d = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([d.st, d.why, d.opens], ['wait', 'again', 1]);
    assert.equal(sent.filter((x) => /לא בוצעה/.test(x.msg.title)).length, 2); // שני מנהלים, פעם אחת
    // גם בקשה שמנהל אישר: כל פתיחה אחרי "לא בוצעה" צריכה אישור מחדש
    for (let k = 0; k < 2; k++) {
      await ok('aexAct', MGR, { id: a.id, act: 'ok' });
      await ok('aexStart', E2, { id: a.id });
      await no('aexStart', E2, { id: a.id, x: 1 }, 'invalid-argument', 'bad-field');
      await ok('aexAct', E2, { id: a.id, act: 'none' });
      await no('aexStart', E2, { id: a.id }, 'failed-precondition', 'bad-st');
    }
    d = await get(`b/${A}/aexr/${a.id}`);
    const m = await get(`b/${A}/aexm/${E2}_${MON}`);
    assert.deepEqual([d.opens, m.sum, m.nn], [3, 0, 3]);
    assert.equal(sent.filter((x) => /לא בוצעה/.test(x.msg.title)).length, 6);
    assert.match(sent[sent.length - 1].msg.body, /400 ₪ · פתיחה 3 · 3 פעמים החודש/);
    // מעל 2 בחודש – בקשה חדשה בתוך התקרה עדיין ממתינה לאישור; גם בקשה שכבר אושרה אוטומטית חוזרת לאישור בפתיחה
    const b = await req(E2, [line({ unit: 1000 })]);
    assert.deepEqual([b.st, b.why], ['wait', 'nn']);
    await prep((x) => x.doc(`b/${A}/aexm/${E2}_${MON}`).set({ sum: 0, nn: 0 }));
    const c = await req(E2, [line({ unit: 1000 })]);
    assert.equal(c.st, 'ok');
    await prep((x) => x.doc(`b/${A}/aexm/${E2}_${MON}`).set({ sum: 0, nn: 3 }));
    const s = await ok('aexStart', E2, { id: c.id });
    assert.deepEqual([s.st, s.why], ['wait', 'nn']);
    // מנהל לא מוגבל במונה
    await prep((x) => x.doc(`b/${A}/aexm/${MGR}_${MON}`).set({ sum: 0, nn: 9 }));
    assert.equal((await req(MGR, [line()])).st, 'ok');
  });

  it('פתיחה חוזרת של אותו מסך תשלום (הסכום עדיין שמור) – נספרת ונרשמת, בלי שמירה כפולה', async () => {
    const a = await req(E1, [line()]);
    assert.equal((await ok('aexStart', E1, { id: a.id })).opens, 1);
    const r = await ok('aexStart', E1, { id: a.id });
    assert.deepEqual([r.dup, r.opens], [true, 2]);
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 10000);
    assert.ok((await coll(`b/${A}/aexr/${a.id}/log`)).some((x) => x.act === 'reopen'));
  });

  it('דיווח: הרשאה בוטלה אחרי הפתיחה – חריגה (lv); מחיר ליחידה בפועל מעל 200 ₪ – חריגה (item); שניהם מתריעים למנהלים', async () => {
    const a = await req(E1, [line({ unit: 10000 })]);
    await ok('aexStart', E1, { id: a.id });
    await prep((x) => x.doc(`b/${A}/aexu/${E1}`).delete());
    sent.length = 0;
    const r = await ok('aexDone', E1, { id: a.id, reqId: rid(), paid: 10000 });
    assert.equal(r.over.why, 'lv');
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.match(sent[0].msg.body, /אין הרשאה/);
    const b = await req(E2, [line({ unit: 19500, qty: 2 })]); // 390 ₪
    await ok('aexStart', E2, { id: b.id });
    sent.length = 0;
    const r2 = await ok('aexDone', E2, { id: b.id, reqId: rid(), paid: 40900 }); // +4.87% – לא חריגת אחוז, אבל 204.50 ₪ ליחידה
    assert.deepEqual([r2.over.why, r2.over.unit], ['item', 20450]);
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.equal((await get(`b/${A}/aexo/${b.id}`)).over.why, 'item');
  });

  it('aexList: החדשות קודם לפי at (מיון בשאילתה), וסינון לפי מצב', async () => {
    const ids = [];
    for (let k = 0; k < 4; k++) { ids.push((await req(E1, [line()])).id); await new Promise((r) => setTimeout(r, 5)); }
    await ok('aexAct', E1, { id: ids[1], act: 'cx' });
    assert.deepEqual((await ok('aexList', E1, {})).L.map((x) => x.id), ids.slice().reverse());
    assert.deepEqual((await ok('aexList', MGR, { st: 'ok' })).L.map((x) => x.id), [ids[3], ids[2], ids[0]]);
    assert.deepEqual((await ok('aexList', E1, { st: 'cx' })).L.map((x) => x.id), [ids[1]]);
  });

  it('מעקב משלוח: מצב, מספר מעקב והערה עם היסטוריה; "הגיע" – מי שביקש או מנהל; אחרי "הגיע" רק מנהל מחזיר', async () => {
    const a = await req(E1, [line(), line({ n: 'כבל', unit: 500 })]);
    await ok('aexStart', E1, { id: a.id });
    await ok('aexDone', E1, { id: a.id, reqId: rid(), paid: 10500 });
    let s = await ok('aexShip', E1, { o: a.id, st: 'sent', tn: 'LP00123456789CN' });
    assert.deepEqual(s.sh.map((x) => [x.st, x.tn]), [['sent', 'LP00123456789CN'], ['sent', 'LP00123456789CN']]);
    await ok('aexShip', E1, { o: a.id, i: 1, st: 'il', note: 'עבר מכס' });
    s = await ok('aexShip', E1, { o: a.id, i: 0, st: 'arr' });
    assert.deepEqual(s.sh.map((x) => x.st), ['arr', 'il']);
    let o = await get(`b/${A}/aexo/${a.id}`);
    assert.deepEqual([o.lines[0].arrBy, typeof o.lines[0].arrAt, o.lines[1].arrAt, o.lines[1].sh.note, o.h.length], [E1, 'number', undefined, 'עבר מכס', 4]);
    assert.deepEqual([o.h[0].i, o.h[0].st, o.h[0].tn, o.h[0].name], [0, 'sent', 'LP00123456789CN', 'דני']);
    assert.deepEqual((await get(`b/${A}/aexr/${a.id}`)).sh, ['arr', 'il']);
    await no('aexShip', E1, { o: a.id, i: 0, st: 'way' }, 'permission-denied', 'arr-mgr');
    await ok('aexShip', MGR, { o: a.id, i: 0, st: 'way' });
    o = await get(`b/${A}/aexo/${a.id}`);
    assert.deepEqual([o.lines[0].sh.st, o.lines[0].arrAt], ['way', undefined]);
    await no('aexShip', E2, { o: a.id, st: 'arr' }, 'not-found', 'not-found');
    await no('aexShip', BM, { o: a.id, st: 'arr' }, 'not-found', 'not-found');
    await no('aexShip', E1, { o: a.id, st: 'lost' }, 'invalid-argument', 'bad-ship');
    await no('aexShip', E1, { o: a.id, tn: 'a' }, 'invalid-argument', 'bad-tn');
    await no('aexShip', E1, { o: a.id, i: 5, st: 'arr' }, 'invalid-argument', 'bad-line');
    await no('aexShip', E1, { o: a.id }, 'invalid-argument', 'bad-input');
    const b = await req(E1, [line()]);
    await no('aexShip', E1, { o: b.id, st: 'arr' }, 'not-found', 'not-found'); // עוד לא נקנה
    const g = await ok('aexGet', MGR, { id: a.id });
    assert.equal(g.ord.lines[1].sh.st, 'il');
  });

  // ---------- סבב 2 שלב 1: שאלה ותשובה, תזכורות, ביטול אוטומטי (lib/aex-rem.js) ----------
  const DAY = 86400000;
  const TK = () => require('../functions/lib/tk-time');
  const T = () => require('../functions/lib/tenant');
  const M = () => require('../functions/lib/aex-rem');
  const send = async (toks, msg) => { sent.push({ toks, msg }); return toks.map((t) => ({ token: t, ok: true })); };
  const rem = async (now) => { let nn = 0; await T().runInBiz({ prefix: `b/${A}/`, bizId: A }, async () => { nn = await M().remBiz(T().tdb(), A, now, send); }); return nn; };
  const patch = (id, o) => prep((d) => d.doc(`b/${A}/aexr/${id}`).update(o));
  const dayWhere = (fn) => { let t = Date.now(); for (let k = 0; k < 30 && !fn(TK().ymdOf(t)); k++) t += DAY; return t; };

  it('שאלה ותשובה: מנהל שואל → התראה לעובד; העובד עונה → התראה למנהלים; הרשאות, ספרות ארוכות, עד 30 הודעות; אישור מנקה qo', async () => {
    const a = await req(E1, [line({ unit: 20001 })]);
    sent.length = 0;
    await no('aexAct', E1, { id: a.id, act: 'ask', msg: 'שאלה' }, 'permission-denied', 'manager-only');
    await ok('aexAct', MGR, { id: a.id, act: 'ask', msg: 'איזה צבע?' });
    assert.deepEqual(toWho(), [E1]);
    assert.equal(sent[0].msg.k, 'aex'); assert.equal(sent[0].msg.id, a.id); assert.match(sent[0].msg.body, /איזה צבע/);
    let r = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([r.qo, r.q.length, r.q[0].by, r.q[0].mgr, r.q[0].msg, typeof r.qt], ['emp', 1, MGR, true, 'איזה צבע?', 'number']);
    await no('aexAct', E2, { id: a.id, act: 'ans', msg: 'לא שלי' }, 'not-found', 'not-found');
    await no('aexAct', BM, { id: a.id, act: 'ans', msg: 'עסק אחר' }, 'not-found', 'not-found');
    await no('aexAct', E1, { id: a.id, act: 'ans', msg: 'כרטיס 4580 1234 5678 9012' }, 'invalid-argument', 'card-like');
    await no('aexAct', E1, { id: a.id, act: 'ans', msg: '' }, 'invalid-argument', 'bad-msg');
    await no('aexAct', E1, { id: a.id, act: 'ans', msg: 'x'.repeat(301) }, 'invalid-argument', 'bad-msg');
    await no('aexAct', E1, { id: a.id, act: 'cx', msg: 'בטל' }, 'invalid-argument', 'bad-field');
    sent.length = 0;
    await ok('aexAct', E1, { id: a.id, act: 'ans', msg: 'שחור' });
    assert.deepEqual(toWho(), [M2, MGR]);
    r = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([r.qo, r.q.length, r.q[1].by, r.q[1].mgr], ['mgr', 2, E1, false]);
    const row = (await ok('aexList', MGR, { st: 'wait' })).L.find((x) => x.id === a.id);
    assert.deepEqual([row.qo, row.qn], ['mgr', 2]);
    assert.ok((await coll(`b/${A}/aexr/${a.id}/log`)).some((x) => x.act === 'ans' && x.note === 'שחור'));
    await patch(a.id, { q: Array.from({ length: 30 }, (_, k) => ({ k: 'k' + k, by: E1, name: 'דני', mgr: false, t: 1, msg: 'x' })) });
    await no('aexAct', E1, { id: a.id, act: 'ans', msg: 'עוד אחת' }, 'invalid-argument', 'q-full');
    await ok('aexAct', MGR, { id: a.id, act: 'ok' });
    assert.equal((await get(`b/${A}/aexr/${a.id}`)).qo, null);
    // אחרי פתיחת התשלום – עובד עוד יכול לענות, מנהל לא שואל; אחרי קנייה – אין שאלות
    await ok('aexStart', E1, { id: a.id });
    await no('aexAct', MGR, { id: a.id, act: 'ask', msg: 'נו?' }, 'failed-precondition', 'bad-st');
    await patch(a.id, { q: [] });
    await ok('aexAct', E1, { id: a.id, act: 'ans', msg: 'עוד רגע' });
    await ok('aexDone', E1, { id: a.id, reqId: rid(), paid: 20001 });
    await no('aexAct', E1, { id: a.id, act: 'ans', msg: 'שוב' }, 'failed-precondition', 'bad-st');
  });

  it('תזכורות וביטול אוטומטי: יומיים – תזכורת אחת לנמען הנכון; שבוע – ביטול (בלי nn, שחרור סכום); "בתשלום" – רק תזכורות, בלי ביטול', async () => {
    const now = Date.now();
    const w3 = await req(E1, [line({ unit: 20001 })]); // ממתין 3 ימים → תזכורת למנהלים
    const wq = await req(E1, [line({ unit: 20002 })]); // ממתין, המנהל שאל לפני 3 ימים → תזכורת לעובד
    const w8 = await req(E1, [line({ unit: 20003 })]); // ממתין 8 ימים → ביטול
    const k3 = await req(E1, [line()]);                 // אושר לפני 3 ימים → תזכורת לעובד
    const k8 = await req(E2, [line({ unit: 5000 })]);   // אושר לפני 8 ימים + סכום שמור (לא אמור לקרות) → ביטול + שחרור
    const o3 = await req(E1, [line({ unit: 100 })]);    // נפתח לפני 3 ימים → "האם בוצעה?" לעובד
    const o8 = await req(E2, [line({ unit: 200 })]);    // נפתח לפני 8 ימים → למנהלים, לא מבוטל
    const fr = await req(E1, [line({ unit: 300 })]);    // חדש – כלום
    await ok('aexStart', E1, { id: o3.id });
    await ok('aexStart', E2, { id: o8.id });
    await ok('aexAct', MGR, { id: wq.id, act: 'ask', msg: 'למה?' });
    await patch(w3.id, { at: now - 3 * DAY });
    await patch(wq.id, { at: now - 4 * DAY, qt: now - 3 * DAY });
    await patch(w8.id, { at: now - 8 * DAY, rem: { w2: now - 6 * DAY } });
    await patch(k3.id, { at: now - 3 * DAY });
    await patch(k8.id, { at: now - 9 * DAY, ap: { by: MGR, name: 'המנהל', at: now - 8 * DAY }, rem: { ok2: now - 6 * DAY }, res: { amt: 5000, mk: MON } });
    await patch(o3.id, { opened: now - 3 * DAY });
    await patch(o8.id, { opened: now - 8 * DAY });
    const m2 = await get(`b/${A}/aexm/${E2}_${MON}`);
    await prep((d) => d.doc(`b/${A}/aexm/${E2}_${MON}`).set({ sum: m2.sum + 5000 }, { merge: true }));
    sent.length = 0;
    assert.equal(await rem(now), 7);
    const to = (id) => [...new Set(sent.filter((x) => x.msg.id === id).flatMap((x) => x.toks).map((t) => t.replace(/^fcm_|_+$/g, '')))].sort();
    assert.deepEqual(to(w3.id), [M2, MGR]);
    assert.deepEqual(to(wq.id), [E1]);
    assert.deepEqual(to(w8.id), [E1, M2, MGR]);
    assert.deepEqual(to(k3.id), [E1]);
    assert.deepEqual(to(k8.id), [E2, M2, MGR]);
    assert.deepEqual(to(o3.id), [E1]);
    assert.deepEqual(to(o8.id), [M2, MGR]);
    assert.deepEqual(to(fr.id), []);
    const g = async (x) => get(`b/${A}/aexr/${x.id}`);
    assert.equal(typeof (await g(w3)).rem.w2, 'number');
    assert.equal(typeof (await g(k3)).rem.ok2, 'number');
    assert.equal(typeof (await g(o3)).rem.op2, 'number');
    const c8 = await g(w8);
    assert.deepEqual([c8.st, c8.cx.by, c8.cx.auto, c8.cx.name], ['cx', 'auto', true, 'המערכת']);
    const ck = await g(k8);
    assert.deepEqual([ck.st, ck.res], ['cx', undefined]);
    const mm = await get(`b/${A}/aexm/${E2}_${MON}`);
    assert.equal(mm.sum, m2.sum); // שוחרר רק הסכום של k8; o8 נשאר שמור
    assert.equal(mm.nn, undefined); // ביטול אוטומטי לא נספר כ"לא בוצעה"
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`) || {}).nn, undefined);
    assert.deepEqual([(await g(o8)).st, typeof (await g(o8)).rem.op7, typeof (await g(o8)).res], ['open', 'number', 'object']);
    assert.ok((await coll(`b/${A}/aexr/${w8.id}/log`)).some((x) => x.act === 'cx' && x.by === 'auto'));
    // פעם אחת בלבד
    sent.length = 0;
    assert.equal(await rem(now + 60000), 0);
    assert.equal(sent.length, 0);
    // "בתשלום" – גם אחרי שנה לא מבוטל
    sent.length = 0;
    await rem(now + 365 * DAY);
    assert.equal((await g(o8)).st, 'open');
    assert.equal((await g(o3)).st, 'open');
  });

  const toOfId = (id) => [...new Set(sent.filter((x) => x.msg.id === id).flatMap((x) => x.toks).map((t) => t.replace(/^fcm_|_+$/g, '')))].sort();

  it('מנהל שאל → העובד פתח תשלום → "לא בוצעה": qo נקי, והתזכורת אחרי יומיים למנהלים', async () => {
    const a = await req(E1, [line()]);
    await ok('aexAct', MGR, { id: a.id, act: 'ask', msg: 'איזה צבע?' });
    const g = () => get(`b/${A}/aexr/${a.id}`);
    assert.equal((await g()).qo, 'emp');
    await ok('aexStart', E1, { id: a.id });
    assert.equal((await g()).qo, null);
    await ok('aexAct', E1, { id: a.id, act: 'ans', msg: 'רגע' }); // הודעה בזמן התשלום – גם היא נמחקת מ-qo ב"לא בוצעה"
    await ok('aexAct', E1, { id: a.id, act: 'none' });
    assert.deepEqual([(await g()).st, (await g()).qo], ['wait', null]);
    sent.length = 0;
    await rem((await g()).wt + 2 * DAY + 3600000); // הודעה / "לא בוצעה" – נקודת הזמן היא wt
    assert.deepEqual(toOfId(a.id), [M2, MGR]);
  });

  it('qo מתנקה גם ב"בוצעה קנייה"; ok אחרי יומיים – תמיד לעובד, ואם העובד ענה גם למנהלים, בנוסח שונה', async () => {
    const d = await req(E1, [line()]);
    await ok('aexStart', E1, { id: d.id });
    await ok('aexAct', E1, { id: d.id, act: 'ans', msg: 'קונה עכשיו' });
    await ok('aexDone', E1, { id: d.id, reqId: rid(), paid: 10000 });
    assert.equal((await get(`b/${A}/aexr/${d.id}`)).qo, null);
    const a = await req(E1, [line()]);
    await ok('aexAct', E1, { id: a.id, act: 'ans', msg: 'אקנה מחר' });
    sent.length = 0;
    await rem((await get(`b/${A}/aexr/${a.id}`)).qt + 2 * DAY);
    assert.deepEqual(toOfId(a.id), [E1, M2, MGR]);
    const titles = (u) => sent.filter((x) => x.msg.id === a.id && x.toks.some((t) => t.replace(/^fcm_|_+$/g, '') === u)).map((x) => x.msg.title);
    assert.deepEqual(titles(E1), ['אליאקספרס: הבקשה אושרה ועוד לא שולמה']);
    assert.deepEqual(titles(MGR), ['אליאקספרס: העובד ענה – ממתין לתשובה']);
  });

  it('בקשה ישנה (מעל 7 ימים) בהרצה הראשונה: תזכורת בלבד; ביטול רק בהרצה שאחרי 48 שעות', async () => {
    const now = Date.now();
    const w = await req(E1, [line({ unit: 20001 })]);
    const k = await req(E1, [line()]);
    for (const x of [w, k]) await patch(x.id, { at: now - 30 * DAY });
    const st = async () => [(await get(`b/${A}/aexr/${w.id}`)).st, (await get(`b/${A}/aexr/${k.id}`)).st];
    assert.equal(await rem(now), 2);
    assert.deepEqual(await st(), ['wait', 'ok']);
    assert.equal(await rem(now + DAY), 0);
    assert.deepEqual(await st(), ['wait', 'ok']);
    assert.equal(await rem(now + 2 * DAY), 2);
    assert.deepEqual(await st(), ['cx', 'cx']);
  });

  it('ביטול אוטומטי מול אישור באותו רגע: הבקשה שאושרה לא מבוטלת (הטרנזקציה בודקת שוב)', async () => {
    const now = Date.now();
    const a = await req(E1, [line({ unit: 20001 })]);
    await patch(a.id, { at: now - 8 * DAY, rem: { w2: now - 6 * DAY } });
    assert.equal(M().remOf(await get(`b/${A}/aexr/${a.id}`), now), 'cx'); // נקרא לפני האישור
    await ok('aexAct', MGR, { id: a.id, act: 'ok' });
    let res;
    await T().runInBiz({ prefix: `b/${A}/`, bizId: A }, async () => { const db = T().tdb(); res = await M().act1(db, db.doc('aexr/' + a.id), 'cx', now); });
    assert.equal(res, null);
    const r = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([r.st, r.cx], ['ok', undefined]);
  });

  it('dueAll: בשבת לא שולח ולא מבטל; ביום עסקים – כן (אותה פונקציה מתוזמנת aexDue)', async () => {
    const FN = require('../functions/aex-fin.js')._core;
    const sat = dayWhere((o) => new Date(Date.UTC(o.y, o.m, o.d)).getUTCDay() === 6);
    const biz = dayWhere((o) => TK().tkBiz(o));
    const a = await req(E1, [line({ unit: 20001 })]);
    await patch(a.id, { at: sat - 8 * DAY });
    sent.length = 0;
    assert.equal(await FN.dueAll(sat, send), 0);
    assert.equal(sent.length, 0);
    assert.equal((await get(`b/${A}/aexr/${a.id}`)).st, 'wait');
    await patch(a.id, { at: biz - 8 * DAY, rem: { w2: biz - 6 * DAY } });
    assert.ok((await FN.dueAll(biz, send)) >= 1);
    assert.equal((await get(`b/${A}/aexr/${a.id}`)).st, 'cx');
  });

  // סבב 2 שלב 2: "מאושר מראש" – רק המנהל מנהל את הרשימה; השרת בודק כל בקשה מולה (העובד לא מסמן בעצמו)
  const K1 = '1005006123456789';
  const preAdd = (o) => ok('aexCfgSet', MGR, { pre: Object.assign({ op: 'add', url: URL1, n: 'מעמד לטלפון', max: 10, unit: 25000 }, o || {}) });
  it('מאושר מראש – רשימה: רק מנהל; קישור ישיר למוצר; כמות / מחיר / כפילות / עד 200; עדכון והסרה ביומן; עסק אחר לא רואה', async () => {
    const r = await preAdd();
    assert.deepEqual(r.pre.map((x) => [x.k, x.max, x.unit, x.n]), [[K1, 10, 25000, 'מעמד לטלפון']]);
    assert.deepEqual((await ok('aexCfgGet', MGR)).pre.map((x) => x.k), [K1]);
    assert.deepEqual((await ok('aexCfgGet', BM)).pre, []);
    for (const u of [E1, REQ]) await no('aexCfgSet', u, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005000000000001.html', max: 1, unit: 1 } }, 'permission-denied', 'manager-only');
    await no('aexCfgSet', E1, { pre: { op: 'del', k: K1 } }, 'permission-denied', 'manager-only');
    await no('aexCfgGet', E1, {}, 'permission-denied', 'manager-only');
    await no('aexCfgSet', BM, { pre: { op: 'del', k: K1 }, bizId: A }, 'permission-denied', 'foreign-biz');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://a.aliexpress.com/_mKLm3xy', max: 1, unit: 1 } }, 'invalid-argument', 'bad-url');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://evil.com/item/1005000000000001.html', max: 1, unit: 1 } }, 'invalid-argument', 'bad-url');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005000000000001.html', max: 0, unit: 1 } }, 'invalid-argument', 'bad-qty');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005000000000001.html', max: 1, unit: 0 } }, 'invalid-argument', 'bad-amount');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005000000000001.html', max: 1000, unit: 1 } }, 'invalid-argument', 'bad-qty');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: URL1, max: 1, unit: 1 } }, 'invalid-argument', 'pre-dup');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005000000000001.html', max: 1, unit: 1, br: 'nope' } }, 'invalid-argument', 'bad-br');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005000000000001.html', max: 1, unit: 1, pid: 'nope' } }, 'invalid-argument', 'bad-pid');
    await no('aexCfgSet', MGR, { pre: { op: 'set', k: K1, url: URL1 } }, 'invalid-argument', 'bad-field');
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: URL1, max: 1, unit: 1 }, noAprMax: 0 }, 'invalid-argument', 'bad-field');
    await no('aexCfgSet', MGR, { pre: { op: 'set', k: '1005000000000009', max: 2 } }, 'invalid-argument', 'pre-none');
    const s = await ok('aexCfgSet', M2, { pre: { op: 'set', k: K1, max: 3, br: 'br1' } });
    assert.deepEqual([s.pre[0].max, s.pre[0].unit, s.pre[0].br], [3, 25000, 'br1']);
    assert.deepEqual((await ok('aexCfgSet', MGR, { pre: { op: 'del', k: K1 } })).pre, []);
    const lg = (await coll(`b/${A}/aexcfg/main/log`)).filter((x) => x.act === 'pre');
    assert.equal(lg.length, 3);
    await prep((d) => d.doc(`b/${A}/aexcfg/pre`).set({ L: Array.from({ length: 200 }, (_, i) => ({ k: String(1005000000000000 + i), max: 1, unit: 1 })) }));
    await no('aexCfgSet', MGR, { pre: { op: 'add', url: 'https://he.aliexpress.com/item/1005999999999999.html', max: 1, unit: 1 } }, 'invalid-argument', 'pre-full');
  });

  it('מאושר מראש – בקשה: "בקשת קנייה" / "קנייה עד תקרה" → אפשר לשלם בלי התראה, גם מעל תקרת מוצר / קנייה; כמות +1, מחיר +1 אגורה, שורה נוספת, החודשית מלאה, NN_MAX → ממתין', async () => {
    await preAdd();
    await no('aexReq', REQ, { reqId: rid(), br: 'br1', lines: [line({ pre: true })] }, 'invalid-argument', 'bad-field'); // העובד לא מסמן בעצמו
    sent.length = 0;
    const a = await req(REQ, [line({ unit: 25000, qty: 2 })]);
    const b = await req(E1, [line({ unit: 25000, qty: 3 })]); // 250 ₪ ליחידה (תקרה 200), 750 ₪ (תקרת קנייה 500)
    assert.deepEqual([a.st, a.need, a.pre, b.st, b.pre], ['ok', 'ok', true, 'ok', true]);
    assert.equal(sent.length, 0);
    const d = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([d.pre, d.apr, d.why], [[K1], 50000, undefined]);
    assert.match((await coll(`b/${A}/aexr/${a.id}/log`))[0].note, /מאושר מראש/);
    assert.equal((await ok('aexList', REQ, {})).L.find((x) => x.id === a.id).pre, true);
    const c = await req(REQ, [line({ unit: 25000, qty: 11 })]);
    const e = await req(REQ, [line({ unit: 25001 })]);
    const f = await req(REQ, [line({ unit: 100 }), line({ url: 'https://he.aliexpress.com/item/1005000000000001.html', unit: 100 })]);
    const g = await req(REQ, [line({ unit: 100, qty: 6 }), line({ unit: 100, qty: 5 })]); // פיצול לשורות – 11 > 10
    const h = await req(REQ, [line({ url: null, n: 'בלי קישור', unit: 100 })]);
    for (const x of [c, e, f, g, h]) assert.deepEqual([x.st, x.why, x.pre], ['wait', 'lv', undefined]);
    const br = await req(E2, [line({ unit: 25000 })], { br: 'br2' });
    assert.equal(br.pre, true);
    await ok('aexCfgSet', MGR, { pre: { op: 'set', k: K1, br: 'br1' } });
    assert.equal((await req(E2, [line({ unit: 25000 })], { br: 'br2' })).st, 'wait'); // מוצר לסניף אחר
    // החודשית עדיין חלה
    await prep((x) => x.doc(`b/${A}/aexm/${REQ}_${MON}`).set({ sum: 90000 }));
    const m = await req(REQ, [line({ unit: 10001 })]);
    assert.deepEqual([m.st, m.why, m.pre], ['wait', 'mon', undefined]);
    assert.equal((await req(REQ, [line({ unit: 10000 })])).st, 'ok');
    // יותר מ-2 "לא בוצעה" החודש – גם מאושר מראש לאישור
    await prep((x) => x.doc(`b/${A}/aexm/${E1}_${MON}`).set({ sum: 0, nn: 3 }));
    const n2 = await req(E1, [line({ unit: 25000 })]);
    assert.deepEqual([n2.st, n2.why], ['wait', 'nn']);
    // רמת "חיפוש והשוואה" – אין בקשה גם למוצר מאושר מראש
    await no('aexReq', LOOK, { reqId: rid(), br: 'br1', lines: [line({ unit: 100 })] }, 'permission-denied', 'no-perm');
  });

  it('מאושר מראש – פתיחה ודיווח: מוצר שהוסר / מחיר שירד → חוזר לאישור; התקרה החודשית בפתיחה; דיווח בגבול – לא חריגה; +5.01% / מחיר ליחידה מעל המאושר – חריגה', async () => {
    await preAdd();
    const a = await req(REQ, [line({ unit: 25000 })]);
    const b = await req(REQ, [line({ unit: 25000 })]);
    await ok('aexCfgSet', MGR, { pre: { op: 'set', k: K1, unit: 24000 } });
    sent.length = 0;
    const x = await ok('aexStart', REQ, { id: a.id });
    assert.deepEqual([x.ok, x.st, x.why], [false, 'wait', 'lv']);
    assert.deepEqual(toWho(), [M2, MGR]);
    const da = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([da.st, da.pre, da.apr], ['wait', undefined, 0]);
    assert.equal((await get(`b/${A}/aexm/${REQ}_${MON}`)), null);
    await ok('aexCfgSet', MGR, { pre: { op: 'del', k: K1 } });
    assert.equal((await ok('aexStart', REQ, { id: b.id })).st, 'wait');
    // התקרה החודשית בפתיחה: שתי בקשות מאושרות מראש של 600 ₪ (חודשי 1,000)
    await preAdd({ unit: 60000 });
    const c = await req(E1, [line({ unit: 60000 })]), d = await req(E1, [line({ unit: 60000 })]);
    assert.deepEqual([c.pre, d.pre], [true, true]);
    const [y, z] = await Promise.all([ok('aexStart', E1, { id: c.id }), ok('aexStart', E1, { id: d.id })]);
    assert.deepEqual([y.st, z.st].sort(), ['open', 'wait']);
    assert.equal([y, z].find((q) => q.st === 'wait').why, 'mon');
    assert.equal((await get(`b/${A}/aexm/${E1}_${MON}`)).sum, 60000);
    const op = [c, d][[y, z].findIndex((q) => q.st === 'open')];
    sent.length = 0;
    const r1 = await ok('aexDone', E1, { id: op.id, reqId: rid(), paid: 60000 }); // בדיוק המחיר המאושר מראש (מעל תקרת המוצר 200 ₪) – לא חריגה
    assert.equal(r1.over, null);
    assert.equal(sent.length, 0);
    // +5.01% – חריגה; מחיר ליחידה בפועל מעל המאושר מראש (בתוך 5%) – חריגה
    await ok('aexCfgSet', MGR, { pre: { op: 'set', k: K1, unit: 10000 } });
    const e = await req(E2, [line({ unit: 10000, qty: 2 })]), f = await req(E2, [line({ unit: 10000, qty: 2 })]);
    await ok('aexStart', E2, { id: e.id }); await ok('aexStart', E2, { id: f.id });
    assert.equal(e.pre, undefined); // 200 ₪ – בתוך התקרה הרגילה של "קנייה עד תקרה", לא צריך "מאושר מראש"
    const g = await req(REQ, [line({ unit: 10000, qty: 2 })]), h = await req(REQ, [line({ unit: 10000, qty: 2 })]);
    assert.deepEqual([g.pre, h.pre], [true, true]);
    await ok('aexStart', REQ, { id: g.id }); await ok('aexStart', REQ, { id: h.id });
    sent.length = 0;
    const r2 = await ok('aexDone', REQ, { id: g.id, reqId: rid(), paid: 21003 }); // 20000 × 1.0501 = 21002
    assert.deepEqual([r2.over.why, r2.over.pct], ['pct', 5.02]);
    assert.deepEqual(toWho(), [M2, MGR]);
    const r3 = await ok('aexDone', REQ, { id: h.id, reqId: rid(), paid: 20002 }); // 100.01 ₪ ליחידה – מעל המאושר מראש
    assert.deepEqual([r3.over.why, r3.over.unit, r3.over.pre], ['item', 10001, true]);
  });

  it('מאושר מראש – שינוי כמות בידי מנהל מעל המאושר מוחק את הסימון; "לא בוצעה" של עובד – חוזר לאישור רגיל', async () => {
    await preAdd({ max: 3 });
    const a = await req(REQ, [line({ unit: 25000, qty: 2 })]);
    await ok('aexAct', MGR, { id: a.id, act: 'qty', lines: [{ i: 0, qty: 3 }] });
    assert.deepEqual((await get(`b/${A}/aexr/${a.id}`)).pre, [K1]);
    await ok('aexAct', MGR, { id: a.id, act: 'qty', lines: [{ i: 0, qty: 4 }] });
    const d = await get(`b/${A}/aexr/${a.id}`);
    assert.deepEqual([d.pre, d.st, d.apr, !!d.ap], [undefined, 'ok', 100000, true]); // המנהל קבע את הכמות – אישור מנהל
    const b = await req(REQ, [line({ unit: 25000 })]);
    await ok('aexStart', REQ, { id: b.id });
    await ok('aexAct', REQ, { id: b.id, act: 'none' });
    const db = await get(`b/${A}/aexr/${b.id}`);
    assert.deepEqual([db.st, db.why, db.pre], ['wait', 'again', undefined]);
  });
});
