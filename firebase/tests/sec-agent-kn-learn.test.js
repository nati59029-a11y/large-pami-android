'use strict';
// גיטי – זיכרון משותף, שלב 2 (למידה ברקע, 7.12.2026): מול אמולטור Firestore, עם מודל מדומה בלבד (אין פנייה החוצה).
// משלים את sec-agent-kn-learn.unit (מסד מדומה) על Firestore אמיתי: נתיבים (b/{bizId}/sec_kn מול sec_gk בשורש האמיתי), טרנזקציות במקביל,
// ושעסק ב' לא רואה את המאגר העסקי של עסק א'. בודק את קריטריונים 1, 3 ו-4 של שלב 2; 2 ו-5 – גם ביחידה.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-kna', B = 'biz-knb', M1 = 'kl_m1', E1 = 'kl_e1';
const NOW = Date.now();
const OLD = NOW - 3 * 3600e3;
let env, KL, KN, T, SEC, STF;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
const inBiz = (biz, fn) => T.runInBiz({ bizId: biz, prefix: `b/${biz}/`, biz: { bizId: biz, dataRoot: 'b', name: biz === A ? 'מאפיית השקד' : 'עסק ב' } }, fn);
function aiOf(fn) {
  const log = [];
  const f = async (o) => { log.push(JSON.parse(JSON.stringify(o))); return { text: JSON.stringify({ items: fn(log.length - 1, o) }), usage: { in: 800, out: 60 }, sent: 1 }; };
  f.log = log;
  return f;
}
async function seed(turns) {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    for (const biz of [A, B]) {
      b.set(d.doc('b/' + biz), { name: biz === A ? 'מאפיית השקד' : 'עסק ב', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { secretary: true } });
      b.set(d.doc(`b/${biz}/sec_cfg/main`), { agentUids: [M1, E1], kn: true, knAt: NOW - 5 * 3600e3, mode: 'all', mgr: { [M1]: { cv: SEC.CONSENT_VER } }, stf: true, stc: { [E1]: { cv: STF.CONSENT_VER } } });
      b.set(d.doc(`b/${biz}/sec_cfg/cap`), { capCents: 1000 });
      b.set(d.doc(`b/${biz}/admins/${M1}`), { email: 'm@x.invalid' });
      b.set(d.doc(`b/${biz}/staff/${E1}`), { active: true, role: 'employee', name: 'דנה לוי' });
    }
    b.set(d.doc(`b/${A}/cust/c1`), { name: 'משה כהן' });
    turns.forEach(([biz, uid, t, q, ans, a], i) => {
      b.set(d.doc(`b/${biz}/sec_chat/${uid}/m/t${i}u`), { t, role: 'u', text: q });
      b.set(d.doc(`b/${biz}/sec_chat/${uid}/m/t${i}a`), Object.assign({ t: t + 1, role: 'a', text: ans, mode: 'ok', tl: [] }, a || {}));
    });
    await b.commit();
  });
}
const run = (biz, ai) => inBiz(biz, () => KL.run(T.tdb(), { now: NOW, ai, deadline: Date.now() + 60000 }));

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  KL = require('../functions/lib/sec-agent-kn-learn'); KN = require('../functions/lib/sec-agent-kn'); T = require('../functions/lib/tenant');
  SEC = require('../functions/secretary.js')._core; STF = require('../functions/lib/sec-agent-staff');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('למידה ברקע מול Firestore', () => {
  it('קריטריון 1: מנהל "איך מוסיפים ספק?" → app בעסקי (b/{biz}) ובכללי (שורש); שכר → tl למנהל בלבד; תורות רגישות / מייל / חיפוש / קבוצות – לא במודל', async () => {
    await seed([
      [A, M1, OLD - 100, 'איך מוסיפים ספק?', 'במסך הוצאות ← ＋ ספק.', { tl: ['getAppHelp'] }],
      [A, M1, OLD - 50, 'איפה רואים שכר?', 'במסך שכר.', { tl: ['getPayroll'] }],
      [A, M1, OLD + 10, 'סוד-רגיש', 'x', { sens: true }],
      [A, M1, OLD + 20, 'סוד-מייל', 'x', { tl: ['searchMail'], mref: ['m1'] }],
      [A, M1, OLD + 30, 'סוד-חיפוש', 'x', { tl: ['webSearch'], sx: [{ u: 'a' }] }],
      [A, M1, OLD + 40, 'סוד-קבוצה', 'x', { tl: ['getGroupMessages'] }],
      [A, M1, OLD + 50, 'סוד-המשך', 'x', { tl: [] }],
    ]);
    const ai = aiOf((i) => [i === 0 ? { kind: 'app', text: 'הוספת ספק נעשית במסך הוצאות ← ＋ ספק', gen: true, n: 1 } : { kind: 'app', text: 'צפייה בשכר נעשית במסך שכר', gen: false, n: 1 }]);
    const r = await run(A, ai);
    assert.equal(ai.log.length, 2, JSON.stringify(r));
    const body = JSON.stringify(ai.log);
    assert.ok(body.includes('איך מוסיפים ספק') && body.includes('איפה רואים שכר'));
    assert.ok(!body.includes('סוד-'), 'תורות חסומות לא נשלחו');
    const k = KN.docOf(await get(`b/${A}/sec_kn/main`), 'kn');
    assert.deepEqual(k.items.map((i) => i.tl), [['getAppHelp'], ['getAppHelp', 'getPayroll']], 'כולל הכלים שבחלון');
    assert.equal(k.items[1].pay, true);
    const emp = { uid: E1, role: 'emp', ch: 'app', offered: ['getAppHelp'], staff: { brs: null, ds: [], shf: false } };
    assert.equal(KN.visibleTo(k.items[1], { uid: M1, role: 'mgr', pay: true, ch: 'app', offered: ['getAppHelp', 'getPayroll'] }, 'kn'), true);
    assert.equal(KN.visibleTo(k.items[1], emp, 'kn'), false);
    const g = KN.docOf(await get('sec_gk/main'), 'gk');
    assert.deepEqual(g.items.map((i) => i.text), ['הוספת ספק נעשית במסך הוצאות ← ＋ ספק']);
    assert.deepEqual(g.items[0].src, { t: NOW, biz: A });
    assert.equal(await get('sec_kn/main'), null, 'לא בשורש'); assert.equal(await get(`b/${B}/sec_kn/main`), null, 'לא בעסק ב');
    assert.ok((await get(`b/${A}/sec_cfg/use`)).mc > 0);
  });
  it('קריטריון 3: gen:true עם שם לקוח של עסק א\' – לא נכנס ל-sec_gk', async () => {
    await seed([[A, M1, OLD, 'איך פותחים הזמנה ללקוח?', 'מסך הזמנות ← ＋ הזמנה.', { tl: ['getAppHelp'] }]]);
    await run(A, aiOf(() => [{ kind: 'app', text: 'פתיחת הזמנה למשה כהן נעשית במסך הזמנות', gen: true, n: 1 }]));
    assert.equal((await get(`b/${A}/sec_kn/main`)).items.length, 1);
    const g = await get('sec_gk/main');
    assert.ok(!g || !(g.items || []).length);
  });
  it('קריטריון 4: שתי ריצות במקביל – קריאה אחת, פריט אחד, סמן פעם אחת; tomb לא חוזר', async () => {
    await seed([[A, M1, OLD, 'איך מוסיפים ספק?', 'מסך הוצאות.', { tl: ['getAppHelp'] }]]);
    const ai = aiOf(() => [{ kind: 'app', text: 'הוספת ספק נעשית במסך הוצאות', gen: true, n: 1 }]);
    const rs = await Promise.all([run(A, ai), run(A, ai)]);
    assert.equal(ai.log.length, 1, JSON.stringify(rs));
    const k = await get(`b/${A}/sec_kn/main`);
    assert.equal(k.items.length, 1); assert.equal(k.cur[M1], OLD + 1); assert.equal(k.day.n, 1);
    assert.equal((await get('sec_gk/main')).items.length, 1);
    // נמחק בעבר (tomb) – אותו ידע בשיחה חדשה בעסק ב' לא חוזר לכללי
    await seed([[B, M1, OLD, 'איך מוסיפים ספק?', 'מסך הוצאות.', { tl: ['getAppHelp'] }]]);
    await prep((d) => d.doc('sec_gk/main').set({ v: 1, items: [], tomb: [KN.normH('הוספת ספק נעשית במסך הוצאות')] }));
    await run(B, ai);
    assert.equal(ai.log.length, 2);
    assert.equal((await get('sec_gk/main')).items.length, 0, 'נמחק – לא נלמד שוב');
    assert.equal((await get(`b/${B}/sec_kn/main`)).items.length, 1);
  });
});
