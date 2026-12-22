'use strict';
// אליאקספרס סבב 1 שלב F (21.12.2026): aex-fin.js + lib/aex-fin.js – שורת הוצאה לכל מוצר (תור aexx), הזמנת רכש לשורות "למלאי", קליטה (poRecv),
// תפיסה אטומית של התור במכשיר מנהל אחד, החזרה / בעיה / זיכוי (rtv ממלאי, זיכוי שלילי, ניצול חודשי יורד), תזכורת מחלוקת (aexDue).
// רץ מול אמולטור Firestore, חלק מ-test:multibiz:1. הפונקציות נקראות בתוך התהליך (.run), כמו aex-flow.test.js. כל הנתונים מומצאים.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-aexi', B = 'biz-aexib', NOO = 'biz-aexin';
const MGR = 'i_mgr', M2 = 'i_m2', E1 = 'i_e1', E2 = 'i_e2', BM = 'i_bm', NM = 'i_nm';
const MON = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
const URL1 = 'https://he.aliexpress.com/item/1005006123456789.html';
const DAY = 86400000;
let FX, R, FN, env, n = 0;
const sent = [];
const rid = () => 'rq' + Date.now().toString(36) + (n++) + 'aexi';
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
const toWho = () => [...new Set(sent.flatMap((s) => s.toks).map((t) => t.replace(/^fcm_|_+$/g, '')))].sort();
const P = `b/${A}/`;

async function seed() {
  await env.clearFirestore();
  sent.length = 0;
  await prep(async (d) => {
    const b = d.batch();
    const org = { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }], banks: [], cards: [] };
    b.set(d.doc('b/' + A), { name: A, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { aex: true, orders: true }, org });
    b.set(d.doc('b/' + B), { name: B, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { aex: true, orders: true }, org: { v: 1, branches: [], banks: [], cards: [] } });
    b.set(d.doc('b/' + NOO), { name: NOO, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { aex: true }, org: { v: 1, branches: [], banks: [], cards: [] } });
    for (const m of [MGR, M2]) { b.set(d.doc(P + 'admins/' + m), { email: m + '@x.invalid' }); b.set(d.doc(P + 'staff/' + m), { name: m === MGR ? 'המנהל' : 'מנהל 2', role: 'manager', active: true }); b.set(d.doc(P + 'push_tokens/' + m), { pushTokens: [tok(m)] }); }
    for (const [u, nm] of [[E1, 'דני'], [E2, 'רותי']]) { b.set(d.doc(P + 'staff/' + u), { name: nm, role: 'employee', active: true, pushTokens: [tok(u)] }); b.set(d.doc(P + 'aexu/' + u), { lv: 'buy' }); }
    b.set(d.doc(P + 'aexcfg/main'), { sup: { id: 'sAex', name: 'אליאקספרס' } });
    b.set(d.doc(P + 'prod/p1'), { name: 'מעמד', q: { br1: 3 } });
    b.set(d.doc(`b/${B}/admins/${BM}`), { email: 'bm@x.invalid' });
    b.set(d.doc(`b/${NOO}/admins/${NM}`), { email: 'nm@x.invalid' });
    b.set(d.doc(`b/${NOO}/prod/p1`), { name: 'מעמד', q: { _: 1 } });
    for (const [u, biz, role] of [[MGR, A, 'admin'], [M2, A, 'admin'], [E1, A, 'worker'], [E2, A, 'worker'], [BM, B, 'admin'], [NM, NOO, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    await b.commit();
  });
}
// קנייה מלאה: בקשה → פתיחה → "בוצעה קנייה". שורה 0 "למלאי" (p1, 2 יח'), שורה 1 לשימוש העסק
async function buy(uid, o) {
  o = o || {};
  const lines = o.lines || [{ url: URL1, n: 'מעמד', qty: 2, unit: 5000, stock: true, pid: 'p1' }, { url: URL1, n: 'כבל', qty: 1, unit: 3000 }];
  const r = await ok('aexReq', uid, Object.assign({ reqId: rid(), lines }, o.br === undefined ? { br: 'br1' } : o.br ? { br: o.br } : {}));
  await ok('aexStart', uid, { id: r.id });
  const dn = { id: r.id, reqId: rid(), paid: o.paid || 13300, no: 'AE12345678' };
  const d = await ok('aexDone', uid, dn);
  return { id: r.id, dn, d };
}
const led = (uid, op, x) => call('aexLed', uid, Object.assign({ op }, x || {}));

describe('אליאקספרס שלב F – הוצאות, הזמנת רכש, החזרות וזיכויים', { skip: !process.env.FIRESTORE_EMULATOR_HOST && 'אמולטור Firestore לא רץ' }, () => {
  before(async () => {
    env = await H.getEnv();
    if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
    if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
    FX = require('../functions/index.js');
    R = require('../functions/aex-req.js')._core;
    FN = require('../functions/aex-fin.js')._core;
    R.HOOK.send = async (toks, msg) => { sent.push({ toks, msg }); return toks.map((t) => ({ token: t, ok: true })); };
  });
  after(async () => { R.HOOK.send = null; try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
  beforeEach(() => seed());

  it('"בוצעה קנייה": שורת הוצאה לכל מוצר (סכום בפועל, ספק, תאריך, מספר הזמנה) והזמנת רכש אחת רק לשורה "למלאי"; דיווח חוזר – בלי כפילות', async () => {
    const { id, dn } = await buy(E1);
    const X = (await coll(P + 'aexx')).sort((a, b) => a.i - b.i);
    assert.equal(X.length, 2);
    assert.deepEqual(X.map((x) => [x.id, x.k, x.amt, x.st, x.no, x.qty, x.br, x.by]), [[id + '_0', 'exp', 10230, 'new', 'AE12345678', 2, 'br1', E1], [id + '_1', 'exp', 3070, 'new', 'AE12345678', 1, 'br1', E1]]);
    assert.equal(X[0].amt + X[1].amt, 13300); // סכום השורות = מה ששולם (המשלוח מחולק יחסית)
    assert.deepEqual(X[0].sup, { id: 'sAex', name: 'אליאקספרס' });
    assert.match(X[0].date, /^\d{4}-\d{2}-\d{2}$/);
    const o = await get(P + 'aexo/' + id);
    assert.ok(o.po && /^px[0-9a-f]{24}$/.test(o.po));
    assert.deepEqual(o.fin.n, 2);
    const po = await get(P + 'po/' + o.po);
    assert.deepEqual([po.st, po.no, po.br, po.sup.id, po.lines.length, po.lines[0].pid, po.lines[0].qty, po.lines[0].f, po.lines[0].got], ['sent', 1, 'br1', 'sAex', 1, 'p1', 2, 1, 0]);
    assert.deepEqual(po.ext, { src: 'aex', o: id, no: 'AE12345678', li: [0], lc: [5115] });
    assert.equal(po.lines[0].price, undefined); // הקליטה לא משנה עלות בלי מחיר שהקולט מקליד
    assert.equal((await get(P + 'pocfg/seq')).n, 1);
    // דיווח חוזר עם אותו reqId – dup, בלי שורות או הזמנה נוספות
    assert.equal((await ok('aexDone', E1, dn)).dup, true);
    assert.equal((await coll(P + 'aexx')).length, 2);
    assert.equal((await coll(P + 'po')).length, 1);
    // הכרטיס: מועד התזכורת, הזמנת הרכש ומצב הרישום
    const g = await ok('aexGet', E1, { id });
    assert.equal(g.po.id, o.po); assert.deepEqual(g.po.li, [0]);
    assert.equal(g.fin.length, 2);
    assert.equal(g.due, o.at + 30 * DAY);
  });

  it('עסק בלי תוספת הזמנות – שורות הוצאה כן, הזמנת רכש לא', async () => {
    await prep((d) => d.doc(`b/${NOO}/aexcfg/main`).set({}));
    const { id } = await buy(NM, { br: null, lines: [{ url: URL1, n: 'מעמד', qty: 1, unit: 1000, stock: true, pid: 'p1' }], paid: 1000 });
    assert.equal((await coll(`b/${NOO}/aexx`)).length, 1);
    assert.equal((await coll(`b/${NOO}/po`)).length, 0);
    const x = (await coll(`b/${NOO}/aexx`))[0];
    assert.equal(x.sup, null); // בלי ספק בהגדרות – המכשיר יסמן "לא נרשם – בחרו ספק"
    assert.equal((await get(`b/${NOO}/aexo/${id}`)).po, undefined);
  });

  it('תור ההוצאות: רק מנהל; תפיסה אטומית – מכשיר אחד; fin רק למי שתפס; תפיסה ישנה מ-10 דקות משתחררת; מחשב – רק אחרי 24 שעות; "לא נרשם" ו"נסה שוב"', async () => {
    const { id } = await buy(E1);
    const x0 = id + '_0', x1 = id + '_1';
    assert.equal((await led(E1, 'q', { dev: 'devAAAA', k: 'and' })).reason, 'manager-only');
    assert.equal((await led(BM, 'q', { dev: 'devAAAA', k: 'and' })).result.L.length, 0); // עסק אחר – לא רואה
    const q = await ok('aexLed', MGR, { op: 'q', dev: 'devAAAA', k: 'and' });
    assert.deepEqual(q.L.map((x) => x.id).sort(), [x0, x1].sort());
    assert.equal(q.may, true);
    // שני מכשירים במקביל – רק אחד תופס
    const [a, b] = await Promise.all([ok('aexLed', MGR, { op: 'claim', id: x0, dev: 'devAAAA', k: 'and' }), ok('aexLed', M2, { op: 'claim', id: x0, dev: 'devBBBB', k: 'and' })]);
    assert.equal([a, b].filter((r) => r.claimed).length, 1);
    const win = a.claimed ? 'devAAAA' : 'devBBBB', lose = a.claimed ? 'devBBBB' : 'devAAAA';
    assert.equal((await ok('aexLed', MGR, { op: 'claim', id: x0, dev: lose, k: 'and' })).taken, true);
    await no('aexLed', MGR, { op: 'fin', id: x0, dev: lose, tid: 'aex_' + x0 }, 'failed-precondition', 'not-mine');
    assert.equal((await ok('aexLed', MGR, { op: 'fin', id: x0, dev: win, tid: 'aex_' + x0 })).st, 'ok');
    assert.equal((await ok('aexLed', MGR, { op: 'claim', id: x0, dev: lose, k: 'and' })).already, true);
    assert.equal((await get(P + 'aexx/' + x0)).tid, 'aex_' + x0);
    // מחשב / דפדפן – שורה חדשה עדיין שייכת לטלפון
    assert.equal((await ok('aexLed', MGR, { op: 'claim', id: x1, dev: 'devWEB1', k: 'web' })).home, true);
    assert.equal((await ok('aexLed', MGR, { op: 'q', dev: 'devWEB1', k: 'web' })).may, false);
    // תיקון סבב 1, ליקוי 1: מכשיר א' תפס (ואולי כבר רשם ב-S.tx שלו) ולא סימן fin. אחרי 10 דקות מכשיר ב' לא רושם לבד – השורה עוברת לבדיקה ידנית (rel)
    assert.equal((await ok('aexLed', MGR, { op: 'claim', id: x1, dev: 'devAAAA', k: 'and' })).claimed, true);
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ clAt: Date.now() - FN.CL_MS - 1000 }));
    const rel = await ok('aexLed', M2, { op: 'claim', id: x1, dev: 'devBBBB', k: 'and' });
    assert.deepEqual([rel.claimed, rel.st, rel.why], [undefined, 'man', 'rel']);
    const rq = (await ok('aexLed', M2, { op: 'q', dev: 'devBBBB', k: 'and' })).L.find((x) => x.id === x1);
    assert.deepEqual([rq.st, rq.why, rq.relKind], ['man', 'rel', 'and']);
    assert.ok(rq.relAt > 0);
    assert.equal((await ok('aexLed', M2, { op: 'claim', id: x1, dev: 'devBBBB', k: 'and' })).st, 'man'); // שוב – עדיין לא נתפס
    assert.equal((await ok('aexLed', MGR, { op: 'retry' })).n, 0); // "נסה שוב" לא מחזיר שורה לבדיקה לתור האוטומטי
    // מכשיר א' חוזר (הוא אכן רשם) – הסימון שלו נקלט; מכשיר אחר לא יכול לסמן במקומו
    await no('aexLed', M2, { op: 'fin', id: x1, dev: 'devBBBB', tid: 'aex_' + x1 }, 'failed-precondition', 'not-mine');
    assert.equal((await ok('aexLed', MGR, { op: 'fin', id: x1, dev: 'devAAAA', tid: 'aex_' + x1 })).late, true);
    assert.equal((await get(P + 'aexx/' + x1)).st, 'ok');
    // אותו תרחיש, והפעם מנהל מחליט ידנית: "רשום כאן" (take) או "כבר רשום" (mark)
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ st: 'cl', dev: 'devAAAA', clAt: Date.now() - FN.CL_MS - 1000 }));
    assert.equal((await ok('aexLed', M2, { op: 'claim', id: x1, dev: 'devBBBB', k: 'and' })).why, 'rel');
    const tk = await ok('aexLed', M2, { op: 'take', id: x1, dev: 'devBBBB', k: 'and' });
    assert.equal(tk.claimed, true);
    assert.equal((await ok('aexLed', M2, { op: 'fin', id: x1, dev: 'devBBBB', tid: 'aex_' + x1 })).st, 'ok');
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ st: 'man', why: 'rel', relDev: 'devAAAA' }));
    assert.equal((await ok('aexLed', M2, { op: 'mark', id: x1, dev: 'devBBBB' })).mark, true);
    assert.deepEqual([(await get(P + 'aexx/' + x1)).st, (await get(P + 'aexx/' + x1)).tid], ['ok', 'mark']);
    await no('aexLed', E1, { op: 'take', id: x1, dev: 'devBBBB' }, 'permission-denied', 'manager-only');
    // "לא נרשם" (חסר ספק) ו"נסה שוב"
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ st: 'cl', dev: 'devBBBB', clAt: Date.now() }));
    assert.equal((await ok('aexLed', M2, { op: 'man', id: x1, dev: 'devBBBB', why: 'sup' })).st, 'man');
    assert.equal((await ok('aexLed', MGR, { op: 'q', dev: 'devAAAA', k: 'and' })).L.find((x) => x.id === x1).why, 'sup');
    assert.equal((await ok('aexLed', MGR, { op: 'retry' })).n, 1);
    assert.equal((await get(P + 'aexx/' + x1)).st, 'new');
    // קלט לא תקין
    await no('aexLed', MGR, { op: 'claim', id: 'x', dev: 'devAAAA', k: 'and' }, 'invalid-argument');
    await no('aexLed', MGR, { op: 'zz' }, 'invalid-argument', 'bad-op');
    await no('aexLed', MGR, { op: 'fin', id: x1, dev: 'devBBBB', tid: 'zz' }, 'failed-precondition', 'not-mine');
  });

  it('סבב 2 שלב 4 – הגנה מכפילות: q לא מסמן "בדק"; seen אחרי טיפול (aexdev, פעם בדקה, לא אחורה); relMine / relSeen; nohave רק מהמכשיר שהתחיל לרשום ורק בשורה לבדיקה', async () => {
    const { id } = await buy(E1);
    const x0 = id + '_0', x1 = id + '_1';
    // מכשיר א' תפס ולא סיים; אחרי 10 דקות מכשיר ב' – השורה עוברת לבדיקה (rel)
    assert.equal((await ok('aexLed', MGR, { op: 'claim', id: x0, dev: 'devAAAA', k: 'and' })).claimed, true);
    await prep((d) => d.doc(P + 'aexx/' + x0).update({ clAt: Date.now() - FN.CL_MS - 1000 }));
    assert.equal((await ok('aexLed', M2, { op: 'claim', id: x0, dev: 'devBBBB', k: 'and' })).why, 'rel');
    // מכשיר ב' בודק את התור: relMine=false, relSeen=false. q מחזיר now ולא כותב aexdev
    const qB = await ok('aexLed', M2, { op: 'q', dev: 'devBBBB', k: 'and' });
    let r = qB.L.find((x) => x.id === x0);
    assert.deepEqual([r.st, r.why, r.relMine, r.relSeen], ['man', 'rel', false, false]);
    assert.equal(r.relDev, undefined, 'מזהה המכשיר האחר לא נחשף');
    assert.ok(Number.isSafeInteger(qB.now));
    // מכשיר א' שואל את התור (ועוד לא טיפל) – אצלו relMine=true; אצל ב' עדיין relSeen=false (ליקוי 1 בבדיקה: שאילת התור לבדה לא נחשבת)
    const qA = await ok('aexLed', MGR, { op: 'q', dev: 'devAAAA', k: 'and' });
    assert.deepEqual([qA.L.find((x) => x.id === x0).relMine, qA.L.find((x) => x.id === x0).relSeen], [true, false]);
    assert.equal(await get(P + 'aexdev/devAAAA'), null, 'q לא כותב aexdev');
    assert.equal((await ok('aexLed', M2, { op: 'q', dev: 'devBBBB', k: 'and' })).L.find((x) => x.id === x0).relSeen, false);
    // seen: קלט לא תקין – עתיד, ישן משעה, חסר, מפתח נוסף; עובד – אין הרשאה
    await no('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and', at: Date.now() + 60000 }, 'invalid-argument');
    await no('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and', at: Date.now() - 3700 * 1000 }, 'invalid-argument');
    await no('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and' }, 'invalid-argument');
    await no('aexLed', MGR, { op: 'seen', k: 'and', at: qA.now }, 'invalid-argument');
    await no('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and', at: qA.now, id: x0 }, 'invalid-argument');
    await no('aexLed', E1, { op: 'seen', dev: 'devAAAA', k: 'and', at: qA.now }, 'permission-denied', 'manager-only');
    // seen אחרי טיפול (בזמן ה-q) – אצל ב' relSeen=true (התחבר ולא אישר)
    assert.equal((await ok('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and', at: qA.now })).ok, true);
    const dA = await get(P + 'aexdev/devAAAA');
    assert.deepEqual([dA.at, dA.uid, dA.kind], [qA.now, MGR, 'and']);
    r = (await ok('aexLed', M2, { op: 'q', dev: 'devBBBB', k: 'and' })).L.find((x) => x.id === x0);
    assert.deepEqual([r.relMine, r.relSeen], [false, true]);
    // פעם בדקה ולא אחורה בזמן
    await ok('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and', at: qA.now + 5 });
    await ok('aexLed', MGR, { op: 'seen', dev: 'devAAAA', k: 'and', at: qA.now - 30000 });
    assert.equal((await get(P + 'aexdev/devAAAA')).at, qA.now);
    // שורה רגילה (לא rel) – בלי relMine / relSeen
    const rn = (await ok('aexLed', M2, { op: 'q', dev: 'devBBBB', k: 'and' })).L.find((x) => x.id === x1);
    assert.deepEqual([rn.st, rn.relMine, rn.relSeen], ['new', undefined, undefined]);
    // ביקור שה-q שלו היה לפני שהשורה עברה לבדיקה לא נחשב: manAt אחרי aexdev.at ← relSeen=false
    await prep((d) => d.doc(P + 'aexx/' + x0).update({ manAt: qA.now + 1 }));
    assert.equal((await ok('aexLed', M2, { op: 'q', dev: 'devBBBB', k: 'and' })).L.find((x) => x.id === x0).relSeen, false);
    await prep((d) => d.doc(P + 'aexx/' + x0).update({ manAt: qA.now - 5000 }));
    // nohave ממכשיר אחר – נדחה (בלי שינוי); עובד – אין הרשאה; קלט לא תקין
    assert.deepEqual(await ok('aexLed', M2, { op: 'nohave', id: x0, dev: 'devBBBB' }), { id: x0, st: 'man', mine: false });
    assert.equal((await get(P + 'aexx/' + x0)).why, 'rel');
    await no('aexLed', E1, { op: 'nohave', id: x0, dev: 'devAAAA' }, 'permission-denied', 'manager-only');
    await no('aexLed', MGR, { op: 'nohave', id: x0 }, 'invalid-argument');
    await no('aexLed', MGR, { op: 'nohave', id: x0, dev: 'devAAAA', amt: 1 }, 'invalid-argument');
    // nohave על שורה new / ok – כלום
    assert.equal((await ok('aexLed', MGR, { op: 'nohave', id: x1, dev: 'devAAAA' })).st, 'new');
    // nohave ממכשיר א' – השורה חוזרת לתור (new) עם relBack, ונרשמת פעם אחת בלבד
    assert.equal((await ok('aexLed', MGR, { op: 'nohave', id: x0, dev: 'devAAAA' })).st, 'new');
    const g = await get(P + 'aexx/' + x0);
    assert.deepEqual([g.st, g.why, g.dev, g.relBack.dev, g.relBack.uid], ['new', undefined, undefined, 'devAAAA', MGR]);
    const [c1, c2] = await Promise.all([ok('aexLed', MGR, { op: 'claim', id: x0, dev: 'devAAAA', k: 'and' }), ok('aexLed', M2, { op: 'claim', id: x0, dev: 'devBBBB', k: 'and' })]);
    assert.equal([c1, c2].filter((c) => c.claimed).length, 1);
    const win = c1.claimed ? 'devAAAA' : 'devBBBB';
    assert.equal((await ok('aexLed', MGR, { op: 'fin', id: x0, dev: win, tid: 'aex_' + x0 })).st, 'ok');
    // nohave על שורה שכבר ok – כלום
    assert.equal((await ok('aexLed', MGR, { op: 'nohave', id: x0, dev: 'devAAAA' })).st, 'ok');
    assert.equal((await get(P + 'aexx/' + x0)).st, 'ok');
    // take מחזיר relSeen: שורה לבדיקה שמכשיר א' לא בדק מאז ← false; אחרי ביקור ← true
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ st: 'man', why: 'rel', relDev: 'devCCCC', relAt: Date.now() - 60000, manAt: Date.now() - 1000 }));
    const t1 = await ok('aexLed', M2, { op: 'take', id: x1, dev: 'devBBBB', k: 'and' });
    assert.deepEqual([t1.claimed, t1.relSeen, t1.item.relMine], [true, false, undefined]);
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ st: 'man', why: 'rel', relDev: 'devCCCC', manAt: Date.now() - 1000 }));
    const qC = await ok('aexLed', MGR, { op: 'q', dev: 'devCCCC', k: 'web' });
    assert.equal((await ok('aexLed', M2, { op: 'take', id: x1, dev: 'devBBBB', k: 'and' })).relSeen, false, 'q בלבד – לא נחשב');
    await prep((d) => d.doc(P + 'aexx/' + x1).update({ st: 'man', why: 'rel', relDev: 'devCCCC', manAt: qC.now - 1000 }));
    await ok('aexLed', MGR, { op: 'seen', dev: 'devCCCC', k: 'web', at: qC.now });
    assert.equal((await ok('aexLed', M2, { op: 'take', id: x1, dev: 'devBBBB', k: 'and' })).relSeen, true);
    // עסק אחר – לא רואה ולא משנה
    assert.equal((await led(BM, 'nohave', { id: x1, dev: 'devCCCC' })).status, 'not-found');
  });

  it('קליטה במסך הקליטה הקיים (poRecv): המלאי עולה בסניף ונרשם in; קליטה חלקית → part', async () => {
    const { id } = await buy(E1);
    const o = await get(P + 'aexo/' + id);
    const r1 = await ok('poRecv', MGR, { id: o.po, reqId: rid(), lines: [{ i: 0, qty: 1 }] });
    assert.equal(r1.st, 'part');
    assert.equal((await get(P + 'prod/p1')).q.br1, 4);
    const r2 = await ok('poRecv', MGR, { id: o.po, reqId: rid(), lines: [{ i: 0, qty: 1 }] });
    assert.equal(r2.st, 'rcv');
    assert.equal((await get(P + 'prod/p1')).q.br1, 5);
    const log = (await coll(P + 'stockLog')).filter((x) => x.po === o.po);
    assert.deepEqual(log.map((x) => [x.why, x.delta]), [['in', 1], ['in', 1]]);
    assert.equal((await get(P + 'prod/p1/p/cost')), null); // בלי מחיר – העלות לא השתנתה
  });

  it('החזרה / בעיה: רק מי שביקש או מנהל; כמות עד מה שנקנה; שליחה חזרה אחרי קליטה → rtv והמלאי יורד; לפני קליטה – בלי תנועת מלאי; היסטוריה ויומן', async () => {
    const { id } = await buy(E1);
    const o = await get(P + 'aexo/' + id);
    await no('aexRet', E2, { op: 'new', o: id, i: 0, reqId: rid(), qty: 1, why: 'dmg' }, 'not-found');
    await no('aexRet', BM, { op: 'new', o: id, i: 0, reqId: rid(), qty: 1, why: 'dmg' }, 'not-found');
    await no('aexRet', E1, { op: 'new', o: id, i: 0, reqId: rid(), qty: 3, why: 'dmg' }, 'invalid-argument', 'bad-qty');
    await no('aexRet', E1, { op: 'new', o: id, i: 0, reqId: rid(), qty: 1, why: 'other' }, 'invalid-argument', 'bad-note');
    await no('aexRet', E1, { op: 'new', o: id, i: 0, reqId: rid(), qty: 1.5, why: 'dmg' }, 'invalid-argument', 'bad-qty');
    await no('aexRet', E1, { op: 'new', o: id, i: 9, reqId: rid(), qty: 1, why: 'dmg' }, 'invalid-argument', 'bad-line');
    await ok('poRecv', MGR, { id: o.po, reqId: rid(), lines: [{ i: 0, qty: 2 }] });
    const k1 = rid();
    const a = await ok('aexRet', E1, { op: 'new', o: id, i: 0, reqId: k1, qty: 1, why: 'dmg', note: 'נשבר' });
    assert.equal(a.st, 'open');
    assert.deepEqual(toWho().filter((u) => u !== E1), [M2, MGR]); // התראה למנהלים
    assert.equal((await ok('aexRet', E1, { op: 'new', o: id, i: 0, reqId: k1, qty: 1, why: 'dmg' })).dup, true);
    assert.equal((await get(P + 'aexr/' + id)).rt, 1);
    const k2 = rid();
    await ok('aexRet', E1, { op: 'new', o: id, i: 0, reqId: k2, qty: 1, why: 'wrong' });
    await no('aexRet', E1, { op: 'new', o: id, i: 0, reqId: rid(), qty: 1, why: 'dmg' }, 'invalid-argument', 'bad-qty'); // כל הכמות כבר בהחזרה
    // תיקון סבב 1, ליקוי 2: עובד רק מדווח "שלחתי חזרה" – בקשה לאישור מנהל, בלי תנועת מלאי
    sent.length = 0;
    const s0 = await ok('aexRet', E1, { op: 'st', o: id, k: k1, st: 'sent' });
    assert.deepEqual([s0.req, s0.st, s0.out], ['sent', 'open', undefined]);
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.equal((await get(P + 'prod/p1')).q.br1, 5);
    assert.equal((await get(P + 'aexo/' + id)).ret.find((x) => x.k === k1).req.st, 'sent');
    const s = await ok('aexRet', MGR, { op: 'st', o: id, k: k1, st: 'sent' });
    assert.equal(s.out, 1);
    assert.equal((await get(P + 'aexo/' + id)).ret.find((x) => x.k === k1).req, undefined);
    assert.equal((await get(P + 'prod/p1')).q.br1, 4); // 3 + 2 נקלטו − 1 נשלח חזרה
    const rtv = (await coll(P + 'stockLog')).filter((x) => x.why === 'rtv');
    assert.deepEqual(rtv.map((x) => [x.prod, x.br, x.delta, x.ref]), [['p1', 'br1', -1, 'aex:' + id]]);
    await no('aexRet', MGR, { op: 'st', o: id, k: k1, st: 'open' }, 'failed-precondition', 'bad-st');
    // שורה שלא נקלטה (כבל, בלי הזמנת רכש) – שליחה חזרה בלי תנועת מלאי
    const k3 = rid();
    await ok('aexRet', E1, { op: 'new', o: id, i: 1, reqId: k3, qty: 1, why: 'nar' });
    assert.equal((await ok('aexRet', MGR, { op: 'st', o: id, k: k3, st: 'sent' })).out, undefined);
    assert.equal((await coll(P + 'stockLog')).filter((x) => x.why === 'rtv').length, 1);
    // נדחתה → פתיחה מחדש רק מנהל
    await no('aexRet', E1, { op: 'st', o: id, k: k2, st: 'rej' }, 'permission-denied', 'manager-only');
    await ok('aexRet', MGR, { op: 'st', o: id, k: k2, st: 'rej' });
    await no('aexRet', E1, { op: 'st', o: id, k: k2, st: 'open' }, 'permission-denied', 'manager-only');
    await ok('aexRet', MGR, { op: 'st', o: id, k: k2, st: 'open' });
    // תיקון סבב 1, ליקוי 3: החזרה שנשלחה, נדחתה, נפתחה מחדש ונשלחה שוב – לא מוציאה מהמלאי פעם שנייה
    await ok('aexRet', MGR, { op: 'st', o: id, k: k2, st: 'rej' });
    await ok('aexRet', MGR, { op: 'st', o: id, k: k1, st: 'rej' });
    await ok('aexRet', MGR, { op: 'st', o: id, k: k1, st: 'open' });
    assert.equal((await ok('aexRet', MGR, { op: 'st', o: id, k: k1, st: 'sent' })).out, undefined);
    assert.equal((await get(P + 'prod/p1')).q.br1, 4);
    assert.equal((await coll(P + 'stockLog')).filter((x) => x.why === 'rtv').length, 1);
    const o2 = await get(P + 'aexo/' + id);
    const r1 = o2.ret.find((x) => x.k === k1);
    assert.deepEqual(r1.h.map((h) => h.st), ['open', 'req-sent', 'sent', 'rej', 'open', 'sent']);
    assert.equal(r1.out, 1);
    const log = await coll(`${P}aexr/${id}/log`);
    assert.ok(log.filter((x) => /^ret/.test(x.act)).length >= 6);
  });

  it('זיכוי שהתקבל: שורת זיכוי בסכום שלילי בתור (פעם אחת), הניצול החודשי של מי שביקש יורד, עד הסכום ששולם על השורה; עסק אחר לא רואה', async () => {
    const { id } = await buy(E1);
    const m0 = (await get(`${P}aexm/${E1}_${MON}`)).sum;
    assert.equal(m0, 13300);
    const k = rid();
    await ok('aexRet', E1, { op: 'new', o: id, i: 1, reqId: k, qty: 1, why: 'nar' });
    await no('aexRet', E1, { op: 'st', o: id, k, st: 'cr', amt: 3071 }, 'invalid-argument', 'bad-amount'); // יותר מהשורה (30.70 ₪)
    await no('aexRet', E1, { op: 'st', o: id, k, st: 'cr', amt: -5 }, 'invalid-argument', 'bad-amount');
    await no('aexRet', E1, { op: 'st', o: id, k, st: 'cr' }, 'invalid-argument', 'bad-amount');
    await no('aexRet', E1, { op: 'st', o: id, k, st: 'sent', amt: 100 }, 'invalid-argument', 'bad-field');
    // תיקון סבב 1, ליקוי 2: עובד רק מדווח – בלי שורת זיכוי ובלי שינוי בניצול; המנהלים מקבלים התראה לאישור
    sent.length = 0;
    const rq = await ok('aexRet', E1, { op: 'st', o: id, k, st: 'cr', amt: 3000 });
    assert.deepEqual([rq.req, rq.st], ['cr', 'open']);
    assert.equal((await ok('aexRet', E1, { op: 'st', o: id, k, st: 'cr', amt: 3000 })).dup, true);
    assert.equal(await get(`${P}aexx/${id}_r_${k}`), null);
    assert.equal((await get(`${P}aexm/${E1}_${MON}`)).sum, 13300);
    assert.deepEqual(toWho(), [M2, MGR]);
    assert.deepEqual((await get(P + 'aexo/' + id)).ret[0].req.amt, 3000);
    sent.length = 0;
    await ok('aexRet', MGR, { op: 'st', o: id, k, st: 'cr', amt: 3000 });
    assert.deepEqual(toWho(), [E1]); // מנהל רשם – התראה למי שביקש
    assert.equal((await ok('aexRet', MGR, { op: 'st', o: id, k, st: 'cr', amt: 3000 })).dup, true);
    const cr = await get(`${P}aexx/${id}_r_${k}`);
    assert.deepEqual([cr.k, cr.amt, cr.st, cr.rk, cr.i, cr.no, cr.by, cr.sup.id], ['cr', -3000, 'new', k, 1, 'AE12345678', E1, 'sAex']);
    assert.equal((await get(`${P}aexm/${E1}_${MON}`)).sum, 10300);
    assert.equal((await coll(P + 'aexx')).length, 3);
    assert.equal((await get(P + 'aexr/' + id)).rt, 0);
    const k2 = rid();
    await no('aexRet', E1, { op: 'new', o: id, i: 1, reqId: k2, qty: 1, why: 'dmg' }, 'invalid-argument', 'bad-qty'); // הכמות כבר בהחזרה (זוכתה)
    const g = await ok('aexGet', E1, { id });
    assert.equal(g.fin.filter((f) => f.k === 'cr').length, 1);
    assert.equal(g.ord.ret[0].cr.amt, 3000);
  });

  it('תזכורת מחלוקת: קנייה שעבר לה זמן ההגעה + 10 ימים ושורה לא הגיעה – התראה למבקש ולמנהלים, פעם אחת; הגיע / יש החזרה / חדשה – בלי', async () => {
    const a = await buy(E1);
    const b = await buy(E2);
    const c = await buy(E1);
    const old = Date.now() - 31 * DAY;
    await prep(async (d) => { for (const x of [a, b]) await d.doc(P + 'aexo/' + x.id).update({ at: old }); });
    await ok('aexShip', E2, { o: b.id, st: 'arr' }); // b הגיע כולו
    sent.length = 0;
    const send = async (toks, msg) => { sent.push({ toks, msg }); return toks.map((t) => ({ token: t, ok: true })); };
    let nn = 0;
    const db = () => require('firebase-admin/firestore').getFirestore();
    const T = require('../functions/lib/tenant');
    await T.runInBiz({ prefix: P, bizId: A }, async () => { nn = await FN.dueBiz(T.tdb(), A, Date.now(), send); });
    assert.equal(nn, 1);
    assert.deepEqual(toWho(), [E1, M2, MGR]);
    assert.equal(sent[0].msg.k, 'aex'); assert.equal(sent[0].msg.id, a.id);
    assert.ok(await get(P + 'aexrem/' + a.id));
    sent.length = 0;
    await T.runInBiz({ prefix: P, bizId: A }, async () => { nn = await FN.dueBiz(T.tdb(), A, Date.now(), send); });
    assert.equal(nn, 0); assert.equal(sent.length, 0);
    void c; void db;
    // הגדרת הימים: dsp 40 – a עוד לא באיחור (בדיקה על קנייה חדשה בלי aexrem)
    await prep(async (d) => { await d.doc(P + 'aexo/' + c.id).update({ at: old }); await d.doc(P + 'aexcfg/main').set({ dsp: 40 }, { merge: true }); });
    await T.runInBiz({ prefix: P, bizId: A }, async () => { nn = await FN.dueBiz(T.tdb(), A, Date.now(), send); });
    assert.equal(nn, 0);
  });

  it('צילום להחזרה: בחלקים, רק תמונה; צפייה למי שביקש ולמנהל; עובד אחר – לא', async () => {
    const { id } = await buy(E1);
    const k = rid();
    await ok('aexRet', E1, { op: 'new', o: id, i: 0, reqId: k, qty: 1, why: 'dmg' });
    await no('aexRet', E1, { op: 'img', o: id, k, part: 0, np: 1, data: 'hello' }, 'invalid-argument', 'bad-img');
    const du = 'data:image/jpeg;base64,' + 'A'.repeat(100);
    await ok('aexRet', E1, { op: 'img', o: id, k, part: 0, np: 2, data: du.slice(0, 60) });
    await ok('aexRet', E1, { op: 'img', o: id, k, part: 1, np: 2, data: du.slice(60) });
    assert.equal((await ok('aexRet', MGR, { op: 'imgGet', o: id, k })).du, du);
    await no('aexRet', E2, { op: 'imgGet', o: id, k }, 'not-found');
    assert.equal((await get(P + 'aexo/' + id)).ret[0].img, 2);
  });

  it('סבב 2 שלב 3 – סוג מוצר: כל שורה בכרטיס הספק של הסוג שלה; סוג בלי כרטיס / בלי סוג – הספק הראשי; זיכוי בכרטיס של השורה; קנייה ישנה – הספק הראשי', async () => {
    const TY = [{ n: 'אריזות', kw: ['שקית'], sup: { id: 'sPack', name: 'אליאקספרס – אריזות' } }, { n: 'ציוד', kw: ['מעמד'], sup: { id: 'sEq', name: 'אליאקספרס – ציוד' } }, { n: 'שונות', kw: [] }];
    await no('aexCfgSet', E1, { ty: TY }, 'permission-denied');
    const cs = await ok('aexCfgSet', MGR, { ty: TY });
    assert.deepEqual(cs.ty.map((t) => [t.n, t.sup ? t.sup.id : null]), [['אריזות', 'sPack'], ['ציוד', 'sEq'], ['שונות', null]]);
    assert.deepEqual((await get(P + 'aexcfg/main')).sup, { id: 'sAex', name: 'אליאקספרס' }); // הספק הראשי לא השתנה
    // סוג שלא ברשימה – נדחה; ריק – מותר
    await no('aexReq', E1, { reqId: rid(), br: 'br1', lines: [{ url: URL1, n: 'x', qty: 1, unit: 100, cat: 'לא קיים' }] }, 'invalid-argument', 'bad-cat');
    const lines = [{ url: URL1, n: 'שקית', qty: 1, unit: 1000, cat: 'אריזות' }, { url: URL1, n: 'מעמד', qty: 1, unit: 1000, cat: 'ציוד' }, { url: URL1, n: 'מדבקה', qty: 1, unit: 1000, cat: 'שונות' }, { url: URL1, n: 'כבל', qty: 1, unit: 1000 }];
    const { id } = await buy(E1, { lines, paid: 4000 });
    const X = (await coll(P + 'aexx')).sort((a, b) => a.i - b.i);
    assert.deepEqual(X.map((x) => [x.cat, x.sup && x.sup.id]), [['אריזות', 'sPack'], ['ציוד', 'sEq'], ['שונות', 'sAex'], ['', 'sAex']]);
    const o = await get(P + 'aexo/' + id);
    assert.deepEqual(o.lines.map((l) => l.sup && l.sup.id), ['sPack', 'sEq', 'sAex', 'sAex']);
    // זיכוי על שורת "ציוד" – באותו כרטיס, גם אחרי שהמנהל שינה את הכרטיס של הסוג
    await ok('aexCfgSet', MGR, { ty: [TY[0], { n: 'ציוד', kw: [] }, TY[2]] });
    const k = rid();
    await ok('aexRet', MGR, { op: 'new', o: id, i: 1, reqId: k, qty: 1, why: 'dmg' });
    await ok('aexRet', MGR, { op: 'st', o: id, k, st: 'cr', amt: 500 });
    assert.equal((await get(`${P}aexx/${id}_r_${k}`)).sup.id, 'sEq');
    // קנייה ישנה (סבב 1 – בלי sup בשורה) → זיכוי בספק הראשי
    await prep(async (d) => { const s0 = await d.doc(P + 'aexo/' + id).get(); await d.doc(P + 'aexo/' + id).update({ lines: s0.get('lines').map((l) => { const c = Object.assign({}, l); delete c.sup; return c; }) }); });
    const k2 = rid();
    await ok('aexRet', MGR, { op: 'new', o: id, i: 0, reqId: k2, qty: 1, why: 'dmg' });
    await ok('aexRet', MGR, { op: 'st', o: id, k: k2, st: 'cr', amt: 500 });
    assert.equal((await get(`${P}aexx/${id}_r_${k2}`)).sup.id, 'sAex');
    // בלי רשימת סוגים – cat טקסט חופשי כמו קודם
    await ok('aexCfgSet', MGR, { ty: [] });
    await ok('aexReq', E1, { reqId: rid(), br: 'br1', lines: [{ url: URL1, n: 'x', qty: 1, unit: 100, cat: 'משהו' }] });
  });

  it('סבב 2 שלב 3 – הצעת סוג (aexMe sug): מילת זיהוי קודם, אחר כך בינה מלאכותית מדומה (רק שמות); מכסה יומית; כשל / בלי AI – בלי שגיאה', async () => {
    const X0 = require('../functions/aex.js')._core;
    const got = [];
    X0.AIH.chat = async (o) => { got.push(o); return { text: JSON.stringify({ r: JSON.parse(o.turns[0].text).items.map((n) => (/כוס/.test(n) ? 'כלים' : 'לא ברשימה')) }) }; };
    try {
      await ok('aexCfgSet', MGR, { ty: [{ n: 'אריזות', kw: ['שקית'], sup: { id: 'sPack', name: 'אריזות' } }, { n: 'כלים', kw: [] }] });
      // העובד רואה את הסוגים בלי כרטיסי הספק
      const me = await ok('aexMe', E1, {});
      assert.deepEqual(me.ty, [{ n: 'אריזות', kw: ['שקית'] }, { n: 'כלים', kw: [] }]);
      assert.equal(me.tyAi, false); // התוספת scan כבויה
      let r = await ok('aexMe', E1, { sug: ['שקית נייר', 'כוסות קפה'] });
      assert.deepEqual([r.sug, r.ai], [[{ t: 'אריזות', by: 'kw' }, { t: '', by: '' }], 'off']);
      assert.equal(got.length, 0);
      await prep((d) => d.doc('b/' + A).update({ 'features.scan': true }));
      r = await ok('aexMe', E1, { sug: ['שקית נייר', 'כוסות קפה 0541234567', 'כבל'] });
      assert.deepEqual([r.sug, r.ai], [[{ t: 'אריזות', by: 'kw' }, { t: 'כלים', by: 'ai' }, { t: '', by: '' }], 'ok']);
      assert.equal(got.length, 1);
      const body = JSON.parse(got[0].turns[0].text);
      assert.deepEqual(body, { types: ['אריזות', 'כלים'], items: ['כוסות קפה', 'כבל'] }); // בלי שקית (זוהתה במילה), בלי טלפון, בלי סכומים / שם העובד / סניף
      assert.ok(!/sPack|דני|br1|\d{3}/.test(JSON.stringify(got[0].turns)));
      assert.equal((await get(P + 'aexcfg/ai')).count, 1);
      // הכול זוהה במילים – בלי קריאה ובלי ספירה
      r = await ok('aexMe', E1, { sug: ['שקית'] });
      assert.equal(r.ai, ''); assert.equal(got.length, 1);
      // כשל – נופלים ל"ללא סוג", המונה מוחזר
      X0.AIH.chat = async () => { const e = new Error('down'); e.sent = 0; throw e; };
      r = await ok('aexMe', E1, { sug: ['כוס'] });
      assert.deepEqual([r.sug, r.ai], [[{ t: '', by: '' }], 'err']);
      assert.equal((await get(P + 'aexcfg/ai')).count, 1);
      // מכסה יומית
      const day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
      await prep((d) => d.doc(P + 'aexcfg/ai').set({ day, count: 100 }));
      X0.AIH.chat = async () => { throw new Error('לא אמור להיקרא'); };
      r = await ok('aexMe', E1, { sug: ['כוס'] });
      assert.deepEqual([r.sug, r.ai], [[{ t: '', by: '' }], 'limit']);
      // קלט לא תקין / בלי הרשאה
      await no('aexMe', E1, { sug: [] }, 'invalid-argument', 'bad-sug');
      await no('aexMe', E1, { sug: ['x'.repeat(121)] }, 'invalid-argument', 'bad-sug');
      await no('aexMe', E1, { x: 1 }, 'invalid-argument');
      await prep((d) => d.doc(P + 'aexu/' + E1).set({ lv: 'look' }));
      await no('aexMe', E1, { sug: ['כוס'] }, 'permission-denied', 'no-perm');
    } finally { X0.AIH.chat = null; }
  });

  it('תיקון: החזרה "לא הגיע" / "חסר בחבילה" – "נשלח חזרה" לא מוציא מהמלאי (היחידות לא הגיעו); "פגום" – כן', async () => {
    const { id } = await buy(E1, { lines: [{ url: URL1, n: 'מעמד', qty: 3, unit: 5000, stock: true, pid: 'p1' }], paid: 15000 });
    const o = await get(P + 'aexo/' + id);
    await ok('poRecv', MGR, { id: o.po, reqId: rid(), lines: [{ i: 0, qty: 3 }] });
    assert.equal((await get(P + 'prod/p1')).q.br1, 6);
    for (const why of ['nar', 'miss']) {
      const k = rid();
      await ok('aexRet', MGR, { op: 'new', o: id, i: 0, reqId: k, qty: 1, why });
      const s = await ok('aexRet', MGR, { op: 'st', o: id, k, st: 'sent' });
      assert.equal(s.out, undefined, why);
    }
    assert.equal((await get(P + 'prod/p1')).q.br1, 6);
    assert.equal((await coll(P + 'stockLog')).filter((x) => x.why === 'rtv').length, 0);
    const k = rid();
    await ok('aexRet', MGR, { op: 'new', o: id, i: 0, reqId: k, qty: 1, why: 'dmg' });
    assert.equal((await ok('aexRet', MGR, { op: 'st', o: id, k, st: 'sent' })).out, 1);
    assert.equal((await get(P + 'prod/p1')).q.br1, 5);
  });

  it('"נסה שוב" על שורה בלי כרטיס ספק – הכרטיס לפי ההגדרות הנוכחיות; בלי כפילות; שורה שנרשמה לא משתנה', async () => {
    await prep((d) => d.doc(P + 'aexcfg/main').set({}));
    const { id } = await buy(E1);
    const x0 = id + '_0', x1 = id + '_1';
    assert.equal((await get(P + 'aexx/' + x0)).sup, null);
    // שורה 1 כבר נרשמה (ok) – לא נוגעים בה
    await ok('aexLed', MGR, { op: 'claim', id: x1, dev: 'devAAAA', k: 'and' });
    await ok('aexLed', MGR, { op: 'fin', id: x1, dev: 'devAAAA', tid: 'aex_' + x1 });
    await ok('aexLed', MGR, { op: 'claim', id: x0, dev: 'devAAAA', k: 'and' });
    await ok('aexLed', MGR, { op: 'man', id: x0, dev: 'devAAAA', why: 'sup' });
    // עדיין אין ספק – חוזרת לתור בלי כרטיס
    assert.equal((await ok('aexLed', MGR, { op: 'retry', id: x0 })).n, 1);
    assert.equal((await get(P + 'aexx/' + x0)).sup, null);
    await ok('aexLed', MGR, { op: 'man', id: x0, dev: 'devAAAA', why: 'sup' });
    await ok('aexCfgSet', MGR, { sup: { id: 'sNew', name: 'ספק חדש' } });
    assert.equal((await ok('aexLed', MGR, { op: 'retry' })).n, 1);
    const r0 = await get(P + 'aexx/' + x0);
    assert.deepEqual([r0.st, r0.sup.id, r0.why], ['new', 'sNew', undefined]);
    const r1 = await get(P + 'aexx/' + x1);
    assert.deepEqual([r1.st, r1.sup], ['ok', null]);
    assert.equal((await coll(P + 'aexx')).length, 2);
    assert.deepEqual((await get(P + 'aexo/' + id)).lines.map((l) => l.sup && l.sup.id), ['sNew', undefined]);
    assert.equal((await ok('aexLed', MGR, { op: 'retry' })).n, 0);
    // הכרטיס הוסר במכשיר (why 'sup') – "נסה שוב" לוקח את הכרטיס שנבחר עכשיו
    await ok('aexLed', MGR, { op: 'man', id: x0, dev: 'devAAAA', why: 'sup' });
    await ok('aexCfgSet', MGR, { sup: { id: 'sNew2', name: 'אחר' } });
    await ok('aexLed', MGR, { op: 'retry', id: x0 });
    assert.equal((await get(P + 'aexx/' + x0)).sup.id, 'sNew2');
    // זיכוי בלי כרטיס – לכרטיס של שורת ההוצאה
    const k = rid();
    await ok('aexRet', MGR, { op: 'new', o: id, i: 0, reqId: k, qty: 1, why: 'dmg' });
    await ok('aexRet', MGR, { op: 'st', o: id, k, st: 'cr', amt: 500 });
    const cr = `${id}_r_${k}`;
    await prep((d) => d.doc(P + 'aexx/' + cr).update({ sup: null, st: 'man', why: 'sup' }));
    await ok('aexCfgSet', MGR, { sup: { id: 'sNew3', name: 'שלישי' } });
    await ok('aexLed', MGR, { op: 'retry', id: cr });
    assert.equal((await get(P + 'aexx/' + cr)).sup.id, 'sNew2');
  });

  it('עזר טהור: כמות בהחזרה (נדחתה לא נספרת), זיכויים, מעברי מצב', () => {
    const ret = [{ k: 'a', i: 0, qty: 1, st: 'open' }, { k: 'b', i: 0, qty: 2, st: 'rej' }, { k: 'c', i: 0, qty: 1, st: 'cr', cr: { amt: 500 } }, { k: 'd', i: 1, qty: 1, st: 'sent', out: 1 }];
    assert.equal(FN.retQty(ret, 0), 2);
    assert.equal(FN.retQty(ret, 0, 'a'), 1);
    assert.equal(FN.crSum(ret, 0), 500);
    assert.equal(FN.outSum(ret, 1), 1);
    assert.equal(FN.nextSt('open', 'cr'), true); assert.equal(FN.nextSt('cr', 'open'), false); assert.equal(FN.nextSt('rej', 'open'), true); assert.equal(FN.nextSt('sent', 'open'), false);
    assert.deepEqual(FN.gotOf({ ext: { li: [2] }, lines: [{ pid: 'p', got: 3, f: 1 }] }, 2), { got: 3, j: 0, pid: 'p' });
    assert.equal(FN.gotOf(null, 0).got, 0);
    const L = require('../functions/lib/aex-fin');
    assert.equal(L.landed(13301, 3), 4434);
    assert.equal(L.landed(1, 0), null);
    assert.equal(L.poIdOf('abc'), L.poIdOf('abc')); assert.notEqual(L.poIdOf('abc'), L.poIdOf('abd'));
    assert.equal(L.ilDay(Date.UTC(2026, 11, 20, 22, 30)), '2026-12-21'); // אחרי חצות בישראל
  });
});
