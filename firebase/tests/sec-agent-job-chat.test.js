'use strict';
// גיטי כסוכנת כללית – שלב 6 (משימות ברקע, 3.12.2026): מול אמולטור Firestore + Storage, עם Gemini דמה בלבד (gemini-mock, 127.0.0.1:9799).
// הפונקציות רצות בתוך תהליך הבדיקה (כמו sec-agent-mem-chat.test.js). הסודות – ערכי דמה בלבד.
// בודק: כללים (שורש ו-b/{bizId}) חוסמים את sec_job מהמכשיר; proposeJob דרך secChat (כרטיס עם tl0, בלי כתיבה); jobList לפני מונה השינויים;
// jobStart פעמיים → משימה אחת; מנהל ב' לא רואה ולא מבטל; עיבוד: 3 שלבים ב-2 ריצות מתוזמנות → הודעה + התראה כללית, נספר בתקרה;
// כיבוי הדגל / "עצור הכל" עוצרים באמצע; שתי ריצות במקביל – עיבוד אחד; תור שנגמר בלי סיום → כרטיס "להמשיך ברקע?";
// הודעת סיום עם jt3 חוסמת את BLOCK3 בתור הבא; דגל כבוי – אין proposeJob, ו-secRemind לא קורא ל-sec_job; runSecBackup כולל את האוסף.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const path = require('node:path');
const zlib = require('node:zlib');
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-job';
const M1 = 'jb_m1', M2 = 'jb_m2', SUPER = 'jb_super';
let env, SEC, SECF, JOB, T;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
async function list(c) { const out = []; await prep(async (d) => { (await d.collection(c).get()).forEach((x) => out.push(Object.assign({ _id: x.id }, x.data()))); }); return out; }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function fn(name, uid, data) { try { return { ok: true, r: await SECF[name].run(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const chat = (uid, text) => SECF.secChat.run(req(uid, { text }));
const secReqs = () => GM.state.requests.filter((x) => x.kind === 'sec');
const declNames = (b) => ((b.tools || [{}])[0].functionDeclarations || []).map((d) => d.name);
const firstText = (b) => (((b.contents || [])[0] || {}).parts || [{}])[0].text || '';
const isBg = (b) => firstText(b).startsWith('משימה (נכתבה על ידי בעל העסק)');
const inBiz = (fnc) => T.runInBiz({ bizId: A, prefix: `b/${A}/`, biz: { bizId: A, dataRoot: 'b', features: { secretary: true } } }, fnc);
const GOAL = 'תבדקי את כל הספקים שעלו במחיר השנה ותכיני לי דוח PDF';
const STEPS = ['לאסוף מחירים', 'להשוות לשנה שעברה', 'לסכם'];

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null;
  const ver = SEC.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק משימות', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true } });
    for (const u of [M1, M2]) {
      b.set(d.doc(`b/${A}/admins/${u}`), { email: u + '@job.example' });
      b.set(d.doc('users/' + u), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    const mgr = {}; for (const u of [M1, M2]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), Object.assign({ mode: 'all', mainUid: '', emp: false, pay: {}, mgr, mirror: false }, opt.agentUids ? { agentUids: opt.agentUids } : {}));
    await b.commit();
  });
}
// שיחה שבה המודל מציע משימה ברקע, ואז "התחילי". מחזיר { r (תשובת secChat), id (מזהה המשימה) }
async function startJob(uid) {
  let i = 0;
  GM.state.sec = (b) => (isBg(b) ? { text: 'x' } : i++ === 0 ? { calls: [{ name: 'proposeJob', args: { goal: GOAL, steps: STEPS } }] } : { text: 'אפשר להמשיך ברקע.' });
  const r = await chat(uid, GOAL);
  const c = r.cards.find((x) => x.k === 'job');
  const s = await fn('secPrefs', uid, { op: 'jobStart', mid: r.id, id: c.id });
  assert.ok(s.ok && s.r.st === 'queued', JSON.stringify(s));
  return { r, c, id: c.id };
}

before(async () => {
  env = await H.getEnv(); await GM.start();
  require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core; SECF = require('../functions/secretary.js');
  JOB = require('../functions/lib/sec-agent-job'); T = require('../functions/lib/tenant');
});
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('sec_job – רק לשרת (כללים, שני המקומות)', () => {
  beforeEach(() => seed({ agentUids: [M1] }));
  it('קריאה, רשימה וכתיבה ישירה מהמכשיר נדחות – גם לבעל המשימה, בשורש וב-b/{bizId}', async () => {
    const J0 = { uid: M1, goal: 'x', state: 'queued', t: 1 };
    await put(`b/${A}/sec_job/jb${'1'.repeat(16)}`, J0);
    await put(`sec_job/jb${'1'.repeat(16)}`, J0);
    const db = env.authenticatedContext(M1, { email: M1 + '@x.invalid' }).firestore();
    for (const p of [`b/${A}/sec_job/jb${'1'.repeat(16)}`, `sec_job/jb${'1'.repeat(16)}`, `b/${A}/sec_job/jb${'2'.repeat(16)}`]) {
      await assertFails(db.doc(p).get());
      await assertFails(db.doc(p).set(J0));
      await assertFails(db.doc(p).delete());
    }
    await assertFails(db.collection(`b/${A}/sec_job`).get());
    await assertFails(db.collection(`b/${A}/sec_job`).where('uid', '==', M1).get());
  });
});

describe('proposeJob ו-ops דרך secChat / secPrefs', () => {
  beforeEach(() => seed({ agentUids: [M1, M2] }));
  it('דלוק: מוצע, כרטיס עם המטרה, השלבים ו-tl0 (בלי כלים אסורים ברקע), שום משימה לא נוצרה לפני "התחילי"', async () => {
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeJob', args: { goal: GOAL, steps: STEPS } }] } : { text: 'אפשר להמשיך ברקע.' });
    const r = await chat(M1, GOAL);
    assert.ok(r.offered.includes('proposeJob'));
    assert.ok(declNames(secReqs()[0].body).includes('proposeJob'));
    assert.ok(secReqs()[0].body.systemInstruction.parts[0].text.includes('19. משימה ארוכה'));
    const c = r.cards.find((x) => x.k === 'job');
    assert.ok(c && /^jb[0-9a-f]{16}$/.test(c.id)); assert.equal(c.goal, GOAL); assert.deepEqual(c.steps, STEPS);
    assert.ok(c.tl0.includes('getAppHelp') && c.tl0.includes('calc'), JSON.stringify(c.tl0));
    for (const n of ['noFeature', 'refuseOffTopic', 'proposeJob']) assert.ok(!c.tl0.includes(n), n);
    assert.equal((await get(`b/${A}/sec_chat/${M1}/m/${r.id}`)).cards.find((x) => x.k === 'job').id, c.id);
    assert.deepEqual(await list(`b/${A}/sec_job`), []);
  });
  it('jobStart פעמיים → משימה אחת; jobList לפני מונה השינויים; מנהל ב\' לא רואה ולא מבטל', async () => {
    const { r, id } = await startJob(M1);
    const again = await fn('secPrefs', M1, { op: 'jobStart', mid: r.id, id });
    assert.ok(again.ok && again.r.already === true);
    const jobs = await list(`b/${A}/sec_job`);
    assert.equal(jobs.length, 1); assert.equal(jobs[0].uid, M1); assert.equal(jobs[0].goal, GOAL); assert.equal(jobs[0].budget, 1000 * 1000 * 0.05);
    assert.ok(jobs[0].tools0.includes('getAppHelp'));
    const pp0 = JSON.stringify(((await get(`b/${A}/sec_cfg/use`)) || {}).pp || {});
    for (let k = 0; k < 3; k++) assert.equal((await fn('secPrefs', M1, { op: 'jobList' })).r.items.length, 1);
    assert.equal(JSON.stringify(((await get(`b/${A}/sec_cfg/use`)) || {}).pp || {}), pp0, 'jobList לא נספר במונה');
    assert.deepEqual((await fn('secPrefs', M2, { op: 'jobList' })).r.items, []);
    assert.equal((await fn('secPrefs', M2, { op: 'jobCancel', id })).reason, 'not-found');
    assert.equal((await get(`b/${A}/sec_job/${id}`)).state, 'queued');
    assert.equal((await fn('secPrefs', M1, { op: 'jobCancel', id })).r.st, 'cancel');
  });
  it('דגל כבוי: proposeJob לא מוצע, jobStart נדחה, jobList → on:false', async () => {
    await seed({ agentUids: [M2] });
    GM.state.sec = () => ({ text: 'שלום' });
    const r = await chat(M1, 'שלום');
    assert.ok(!r.offered.includes('proposeJob')); assert.ok(!declNames(secReqs()[0].body).includes('proposeJob'));
    assert.ok(!secReqs()[0].body.systemInstruction.parts[0].text.includes('משימה ארוכה'));
    assert.deepEqual((await fn('secPrefs', M1, { op: 'jobList' })).r, { ok: true, on: false });
    await put(`b/${A}/sec_chat/${M1}/m/x1`, { t: 5, role: 'a', text: 'x', cards: [{ k: 'job', id: 'jb' + '3'.repeat(16), goal: 'מטרה', steps: ['א'], tl0: [] }] });
    assert.equal((await fn('secPrefs', M1, { op: 'jobStart', mid: 'x1', id: 'jb' + '3'.repeat(16) })).reason, 'not-available');
  });
  it('תור שנגמר בלי סיום (כל הסבבים) → כרטיס "להמשיך ברקע?" עם הבקשה של בעל העסק', async () => {
    GM.state.sec = (b) => (isBg(b) ? { text: 'x' } : { calls: [{ name: 'getAppHelp', args: {} }] });
    const r = await chat(M1, 'תכיני לי ניתוח של כל הספקים בשנה האחרונה');
    const c = r.cards.find((x) => x.k === 'job');
    assert.ok(c, JSON.stringify(r.cards)); assert.equal(c.goal, 'תכיני לי ניתוח של כל הספקים בשנה האחרונה'); assert.deepEqual(c.steps, JOB.MORE_STEPS);
    assert.deepEqual(await list(`b/${A}/sec_job`), [], 'רק כרטיס – בלי משימה');
  });
});

describe('עיבוד ברקע (secRemind)', () => {
  beforeEach(() => seed({ agentUids: [M1, M2] }));
  it('3 שלבים מסתיימים אחרי 2 ריצות מתוזמנות: הודעה בצ\'אט, התראה כללית, נספר בתקרה', async () => {
    const { id } = await startJob(M1);
    const use0 = ((await get(`b/${A}/sec_cfg/use`)) || {}).mc || 0;
    let n = 0;
    GM.state.sec = (b) => { if (!isBg(b)) return { text: 'x' }; n++; return n < 3 ? { calls: [{ name: 'getAppHelp', args: { q: 'ספקים ' + n } }] } : n === 3 ? { calls: [{ name: 'getAppHelp', args: {} }] } : { text: 'סיימתי: בדקתי את מדריך האפליקציה בשלושה שלבים.' }; };
    const r1 = await inBiz(() => JOB.runSafe(T.tdb(), { rounds: 2 }));
    assert.deepEqual(r1, { more: 1 });
    let j = await get(`b/${A}/sec_job/${id}`);
    assert.equal(j.state, 'run'); assert.equal(j.runs, 1); assert.equal(j.lease, 0); assert.equal(j.notes.length, 2);
    const r2 = await inBiz(() => JOB.runSafe(T.tdb(), { rounds: 2 }));
    assert.deepEqual(r2, { done: 1 });
    j = await get(`b/${A}/sec_job/${id}`);
    assert.equal(j.state, 'done'); assert.equal(j.runs, 2);
    const m = await get(`b/${A}/sec_chat/${M1}/m/j${id}`);
    assert.ok(m && m.k === 'job' && /סיימתי/.test(m.text), JSON.stringify(m));
    const notes = await list(`b/${A}/sec_note/${M1}/n`);
    assert.equal(notes.length, 1); assert.equal(notes[0].title, 'גיטי סיימה משימה'); assert.equal(notes[0].pend, true);
    assert.ok(!JSON.stringify(notes[0]).includes('ספקים'), 'ההתראה בלי המטרה');
    const use1 = ((await get(`b/${A}/sec_cfg/use`)) || {}).mc || 0;
    assert.equal(use1 - use0, j.spent, 'כל העלות של המשימה נספרה בתקרה של העסק');
    assert.ok(j.spent > 0);
    // ריצה נוספת – לא עושה כלום
    assert.deepEqual(await inBiz(() => JOB.runSafe(T.tdb(), { rounds: 2 })), {});
  });
  it('כיבוי באמצע: דגל כבוי לכל העסק – המשימה מוקפאת (בלי הודעה); "עצור הכל" או כבוי רק למשתמש – עצירה עם הודעה; בלי קריאה נוספת למודל', async () => {
    for (const how of ['flag', 'stop']) {
      await seed({ agentUids: [M1] });
      const { id } = await startJob(M1);
      let n = 0;
      GM.state.sec = (b) => { if (!isBg(b)) return { text: 'x' }; n++; return { calls: [{ name: 'getAppHelp', args: {} }] }; };
      const r1 = await inBiz(() => JOB.runSafe(T.tdb(), { rounds: 1 }));
      assert.deepEqual(r1, { more: 1 });
      if (how === 'flag') await prep((d) => d.doc(`b/${A}/sec_cfg/main`).update({ agentUids: [] })); // כבוי לכולם
      else await put(`b/${A}/sec_cfg/wa`, { stop: { on: true } });
      const r2 = await inBiz(() => JOB.runSafe(T.tdb(), { rounds: 2 }));
      const j = await get(`b/${A}/sec_job/${id}`);
      if (how === 'flag') { assert.deepEqual(r2, { off: 1 }, 'אף אחד לא דלוק – בלי קריאה ל-sec_job'); assert.equal(j.state, 'run'); }
      else { assert.deepEqual(r2, { 'stop-stop': 1 }); assert.equal(j.state, 'stop'); assert.match((await get(`b/${A}/sec_chat/${M1}/m/j${id}`)).text, /עצור הכל/); }
      assert.equal(n, 1, how + ': אין קריאה נוספת למודל');
    }
    // דגל כבוי למשתמש אבל דלוק לאחר – המשימה נעצרת עם הודעה
    await seed({ agentUids: [M1, M2] });
    const { id } = await startJob(M1);
    await prep((d) => d.doc(`b/${A}/sec_cfg/main`).update({ agentUids: [M2] }));
    assert.deepEqual(await inBiz(() => JOB.runSafe(T.tdb(), { rounds: 2 })), { 'stop-flag': 1 });
    assert.match((await get(`b/${A}/sec_chat/${M1}/m/j${id}`)).text, /כבויה/);
  });
  it('הקפאה (החלטת המתאם): הדלקה מחדש בתוך 24 שעות – ממשיכה; אחרי התפוגה – נסגרת בהודעה בצ\'אט בלבד, בלי התראה', async () => {
    const H1 = 3600e3;
    const off = () => prep((d) => d.doc(`b/${A}/sec_cfg/main`).update({ agentUids: [] }));
    const on = () => prep((d) => d.doc(`b/${A}/sec_cfg/main`).update({ agentUids: [M1] }));
    // בתוך 24 שעות – ממשיכה מאיפה שעצרה
    await seed({ agentUids: [M1] });
    let { id } = await startJob(M1);
    GM.state.sec = (b) => (isBg(b) ? { text: 'סיום' } : { text: 'x' });
    await off();
    assert.deepEqual(await inBiz(() => JOB.runSafe(T.tdb(), {})), { off: 1 });
    assert.equal((await get(`b/${A}/sec_job/${id}`)).state, 'queued', 'מוקפאת – לא נסגרה');
    await on();
    assert.deepEqual(await inBiz(() => JOB.runSafe(T.tdb(), { now: () => Date.now() + 3 * H1 })), { done: 1 });
    // אחרי התפוגה – הודעה בצ'אט, בלי התראה
    await seed({ agentUids: [M1] });
    ({ id } = await startJob(M1));
    let n = 0;
    GM.state.sec = (b) => { if (isBg(b)) n++; return { text: 'x' }; };
    await off(); await inBiz(() => JOB.runSafe(T.tdb(), {})); await on();
    assert.deepEqual(await inBiz(() => JOB.runSafe(T.tdb(), { now: () => Date.now() + JOB.EXP_MS + 2 * H1 })), { 'stop-exp': 1 });
    const j = await get(`b/${A}/sec_job/${id}`);
    assert.equal(j.state, 'stop'); assert.equal(j.why, 'exp');
    assert.match((await get(`b/${A}/sec_chat/${M1}/m/j${id}`)).text, /24 שעות/);
    assert.equal((await list(`b/${A}/sec_note/${M1}/n`)).length, 0, 'אין התראה למשימה שהוקפאה');
    assert.equal(n, 0, 'אין קריאה למודל');
    // תפוגה רגילה (נגעו במשימה לאחרונה) – עם התראה, כמו קודם
    await seed({ agentUids: [M1] });
    ({ id } = await startJob(M1));
    const late = Date.now() + JOB.EXP_MS + 2 * H1;
    await prep((d) => d.doc(`b/${A}/sec_job/${id}`).update({ upd: late - 10 * 60e3 }));
    assert.deepEqual(await inBiz(() => JOB.runSafe(T.tdb(), { now: () => late })), { 'stop-exp': 1 });
    assert.equal((await list(`b/${A}/sec_note/${M1}/n`)).length, 1);
  });
  it('היסטוריה עם מידע רגיש – proposeJob לא מוצע ונדחה (תיקון סבב 1)', async () => {
    await seed({ agentUids: [M1] });
    await prep((d) => d.doc(`b/${A}/sec_cfg/main`).update({ emp: true, sens: { [M1]: true } }));
    await put(`b/${A}/sec_chat/${M1}/m/s1`, { t: Date.now() - 2000, role: 'u', text: '', sens: true, box: 'x' });
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeJob', args: { goal: GOAL, steps: STEPS } }] } : { text: 'בסדר' });
    const r = await chat(M1, GOAL);
    assert.ok(!r.offered.includes('proposeJob'), JSON.stringify(r.offered));
    assert.ok(!(r.cards || []).some((c) => c.k === 'job'), 'אין כרטיס משימה');
  });
  it('שתי ריצות במקביל – רק אחת מעבדת (תפיסה בטרנזקציה)', async () => {
    const { id } = await startJob(M1);
    let n = 0;
    GM.state.sec = (b) => { if (!isBg(b)) return { text: 'x' }; n++; return { text: 'סיום' }; };
    const [x, y] = await Promise.all([inBiz(() => JOB.runSafe(T.tdb(), {})), inBiz(() => JOB.runSafe(T.tdb(), {}))]);
    assert.equal(n, 1, JSON.stringify([x, y]));
    assert.equal((await get(`b/${A}/sec_job/${id}`)).state, 'done');
  });
  it('הודעת סיום עם תוכן צד שלישי (jt3) – בתור הבא proposeMemory ו-proposeAppAction לא מוצעים', async () => {
    await put(`b/${A}/sec_chat/${M1}/m/j1`, { t: Date.now() - 1000, role: 'a', text: 'תוצאה', mode: 'ok', k: 'job', jt3: true, tl: ['calc'] });
    GM.state.sec = () => ({ text: 'שלום' });
    const r = await chat(M1, 'תזכרי שהספק שלי הוא X');
    assert.ok(!r.offered.includes('proposeMemory') && !r.offered.includes('proposeAppAction'), JSON.stringify(r.offered));
  });
  it('runSecBackup כולל את sec_job', async () => {
    await put(`b/${A}/sec_job/jb${'7'.repeat(16)}`, { uid: M1, goal: 'גיבוי', state: 'done', t: 1 });
    assert.ok(SEC.SEC_COLLS.includes('sec_job'));
    const BUCKET = H.PROJECT_ID;
    const r = await SEC.runSecBackup({ bucket: BUCKET, now: Date.parse('2026-12-03T01:30:00Z') });
    const fa = r.files.find((f) => f.bizId === A);
    assert.ok(fa);
    const st = require(require.resolve('firebase-admin/storage', { paths: [path.join(H.ROOT, 'functions')] })).getStorage().bucket(BUCKET);
    const [buf] = await st.file(fa.path).download();
    const data = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
    assert.ok(JSON.stringify(data.docs).includes('sec_job/jb' + '7'.repeat(16)), 'המסמך בקובץ הגיבוי');
  });
});
