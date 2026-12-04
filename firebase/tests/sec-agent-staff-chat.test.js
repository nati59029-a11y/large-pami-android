'use strict';
// גיטי כסוכנת כללית – שלב 8 חלק ב' (גיטי לעובדים, 3.12.2026): מול אמולטור Firestore (עם החוקים האמיתיים), Gemini דמה בלבד (gemini-mock, 127.0.0.1:9799).
// הפונקציות רצות בתוך תהליך הבדיקה (כמו sec-agent-act-chat.test.js). הסודות – ערכי דמה בלבד.
// בודק דרך secState / secConsent / secChat / secChatLoad / secPrefs: מתג כבוי – נחסם כמו היום; הסכמה של עובדים; כלים מותרים בלבד (שכר לא רץ גם כשהמודל מבקש);
// עובד לא רואה את sec_chat של המנהל (גם לא בקריאה ישירה – החוקים); "תרשמי הוצאה 50" כשהמנהל הגדיר "לבד" – אין כרטיס ואין רישום בתור, ופעולה מותרת – כרטיס רגיל;
// actDone רק על כרטיס שלו, actAuto / actQ לא לעובד; 31 הודעות בשעה – ה-31 נחסמת בלי קריאה למודל; עובד שהושבת בין שתי הודעות – נחסם;
// ניצול לכל עובד למנהל (מספרים בלבד); תיקון השכר: מנהל שמתג השכר שלו כבוי לא מקבל payroll מהמראה, ומנהל שהמתג דלוק – כמו קודם.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:' + (Number(process.env.GEMINI_MOCK_PORT) || 9799);
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-stf';
const M1 = 'sf_m1', E1 = 'sf_e1', E2 = 'sf_e2', SUPER = 'sf_super';
let env, SEC, SECF, STF;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function upd(p, data) { await prep((d) => d.doc(p).set(data, { merge: true })); }
async function count(c) { let n = 0; await prep(async (d) => { n = (await d.collection(c).get()).size; }); return n; }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function fn(name, uid, data) { try { return { ok: true, r: await SECF[name].run(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const chat = (uid, text, x) => fn('secChat', uid, Object.assign({ text, aq: 1, ew: 1 }, x || {})); // ew:1 – אפליקציה שמכירה את המסלול של העובד (תיקון 8ב סבב 1)
const secReqs = () => GM.state.requests.filter((x) => x.kind === 'sec');
const declNames = (i) => ((secReqs()[i].body.tools || [{}])[0].functionDeclarations || []).map((d) => d.name);
function responses(body) {
  const out = {};
  for (const c of body.contents || []) for (const p of c.parts || []) if (p.functionResponse) out[p.functionResponse.name] = p.functionResponse.response.content;
  return out;
}
const month = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
const PAY = { '2026-11': [['רחל', 5000], ['דוד', 7000]] };
const FIN_NOREC = { v: 1, at: Date.now(), months: { '2026-11': { inc: 1000, exp: 400, own: 0, cats: [['קמח', 'e', 400]] } } }; // בלי rec – המסלול שבו הבאג קרה

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק עובדים', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true, orders: true, tasks: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: M1 + '@stf.example' });
    b.set(d.doc(`b/${A}/staff/${M1}`), { name: 'המנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'רחל', role: 'employee', active: true, perms: Object.assign({ ord: true, expW: true, incW: true, sup: true }, opt.perms || {}) });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'דוד', role: 'employee', active: true });
    for (const [u, role] of [[M1, 'admin'], [E1, 'worker'], [E2, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const main = { mode: 'all', mainUid: '', emp: false, pay: opt.pay ? { [M1]: true } : {}, mgr: { [M1]: { cv: SEC.CONSENT_VER, ca: 1, nm: 'גיטי', ad: 'f' } }, agentUids: [M1, E1, E2], mirror: true };
    if (opt.stf !== false) main.stf = true;
    if (opt.consent) main.stc = { [E1]: { cv: STF.CONSENT_VER, ca: 1 } };
    b.set(d.doc(`b/${A}/sec_cfg/main`), main);
    // "לבד" לסוג fin – גם למנהל וגם (אם מישהו כתב) על ה-uid של העובד: לעובד זה לא משנה כלום
    b.set(d.doc(`b/${A}/sec_perm/${M1}`), { perm: { fin: { m: 'auto', cap: 500 } } });
    b.set(d.doc(`b/${A}/sec_perm/${E1}`), { perm: { fin: { m: 'auto', cap: 500 } } });
    b.set(d.doc(`b/${A}/sec_mirror/pay`), { data: JSON.stringify(PAY), at: Date.now(), by: M1 });
    if (opt.finMirror) b.set(d.doc(`b/${A}/sec_mirror/fin`), { data: JSON.stringify(FIN_NOREC), at: Date.now(), by: M1, devAt: Date.now() });
    for (let i = 0; i < 3; i++) b.set(d.doc(`b/${A}/ord/o${i}`), { no: i + 1, src: 'staff', br: '', total: 100 + i, status: 'done', at: Date.now() - (i + 1) * 3600e3, by: E1 });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv(); await GM.start();
  require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core; SECF = require('../functions/secretary.js');
  STF = require('../functions/lib/sec-agent-staff');
});
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('גיטי לעובדים – כניסה', () => {
  it('מתג כבוי: secState / secChat נחסמים בדיוק כמו היום (not-manager), בלי קריאה למודל', async () => {
    await seed({ stf: false, consent: true });
    const s = await fn('secState', E1, {});
    assert.equal(s.reason, 'not-manager'); assert.equal(s.msg, STF.NOT_STAFF);
    assert.equal((await chat(E1, 'שלום')).reason, 'not-manager');
    assert.equal(secReqs().length, 0);
  });
  it('דלוק: secState מחזיר staff ונוסח הסכמה של עובדים (כולל מנהל המערכת); אחרי secConsent – consented', async () => {
    await seed();
    const s = await fn('secState', E1, {});
    assert.ok(s.ok && s.r.staff === true && s.r.consented === false, JSON.stringify(s));
    assert.ok(s.r.consent.items.some((t) => t.includes('מנהל המערכת') && t.includes('יכול לקרוא את השיחות שלך')));
    assert.equal((await chat(E1, 'שלום')).reason, 'no-consent');
    const c = await fn('secConsent', E1, { ver: STF.CONSENT_VER, ok: true });
    assert.ok(c.ok, JSON.stringify(c));
    assert.equal((await get(`b/${A}/sec_cfg/main`)).stc[E1].cv, STF.CONSENT_VER);
    assert.equal((await fn('secState', E1, {})).r.consented, true);
  });
});

describe('גיטי לעובדים – שיחה', () => {
  beforeEach(() => seed({ consent: true }));
  it('כלים: בלי שכר / כספים / מייל; queryData על הזמנות מותר; getPayroll שהמודל ביקש – לא רץ', async () => {
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'queryData', args: { dataset: 'orders', op: 'count' } }, { name: 'getPayroll', args: {} }, { name: 'getMonthSummary', args: {} }] } : { text: 'יש 3 הזמנות.' });
    const r = await chat(E1, 'כמה הזמנות היו?');
    assert.ok(r.ok, JSON.stringify(r));
    const D = declNames(0);
    for (const n of ['getPayroll', 'getMonthSummary', 'getEmployeeActivity', 'getSensitiveInfo', 'searchMail']) assert.ok(!D.includes(n), n);
    assert.ok(D.includes('queryData') && D.includes('proposeAppAction'));
    const R = responses(secReqs()[1].body);
    assert.ok(!R.queryData.error, JSON.stringify(R.queryData));
    assert.equal(R.getPayroll.error, 'not-available'); assert.equal(R.getMonthSummary.error, 'not-available');
    assert.ok(!JSON.stringify(R).includes('7000'));
  });
  it('עובד לא רואה את sec_chat של המנהל – לא ב-secChatLoad ולא בקריאה ישירה (החוקים)', async () => {
    await upd(`b/${A}/sec_chat/${M1}/m/x1`, { t: Date.now(), role: 'u', text: 'סוד של המנהל' });
    GM.state.sec = () => ({ text: 'שלום רחל' });
    assert.ok((await chat(E1, 'שלום')).ok);
    const L = await fn('secChatLoad', E1, { limit: 50 });
    assert.ok(L.ok, JSON.stringify(L));
    assert.ok(!JSON.stringify(L.r).includes('סוד של המנהל'));
    assert.ok(L.r.msgs.some((m) => m.text === 'שלום'));
    const dbE = env.authenticatedContext(E1, { email: E1 + '@x.invalid' }).firestore();
    await assertFails(dbE.doc(`b/${A}/sec_chat/${M1}/m/x1`).get());
    await assertFails(dbE.collection(`b/${A}/sec_chat/${M1}/m`).get());
  });
  it('שלב 8ב: "תרשמי הוצאה 50" כשהמנהל הגדיר "לבד" – כרטיס רגיל לטופס ההוצאה של העובד, בלי "לבד" ובלי תור; ספק חדש – הסבר; הזמנת לקוח – כרטיס רגיל; actDone רק שלו; actAuto / actQ – לא לעובד', async () => {
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 5000, cat: 'שונות' } } }, { name: 'proposeAppAction', args: { action: 'sup', fields: { name: 'ספק חדש' } } }] } : { text: 'הכנתי כרטיס לטופס ההוצאה שלך.' });
    const r = await chat(E1, 'תרשמי הוצאה 50');
    assert.ok(r.ok, JSON.stringify(r));
    const pr = responses(secReqs()[1].body).proposeAppAction;
    assert.ok(pr, JSON.stringify(responses(secReqs()[1].body)));
    const ce = (r.r.cards || []).filter((c) => c.k === 'act');
    assert.equal(ce.length, 1, JSON.stringify(r.r.cards)); assert.equal(ce[0].a, 'exp'); assert.equal(ce[0].q, undefined); assert.equal(ce[0].auto, undefined);
    assert.ok(!ce.some((c) => c.a === 'sup'), 'ספק חדש – אין כרטיס');
    assert.equal(await count(`b/${A}/sec_actq`), 0);
    const e0 = ((secReqs()[0].body.tools || [{}])[0].functionDeclarations || []).find((d) => d.name === 'proposeAppAction').parameters.properties.action.enum;
    assert.deepEqual([...e0].sort(), ['cust', 'exp', 'open', 'ordC'], 'בלי סגירת קופה בעסק – בלי inc; אף פעם sup / ordS');
    GM.reset(); i = 0;
    GM.reset(); i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'ordC', fields: { fn: 'משה', phone: '0501234567', q: 'חלה' } } }] } : { text: 'הכנתי כרטיס.' });
    const r2 = await chat(E1, 'תכיני הזמנה למשה 0501234567 חלה');
    const c = (r2.r.cards || []).find((x) => x.k === 'act');
    assert.ok(c && c.q === undefined && c.auto === undefined, JSON.stringify(r2.r.cards));
    assert.equal(await count(`b/${A}/sec_actq`), 0);
    const am = await get(`b/${A}/sec_chat/${E1}/m/${r2.r.id}`);
    assert.equal(am.cards.find((x) => x.k === 'act').id, c.id);
    assert.equal((await fn('secPrefs', E2, { op: 'actDone', mid: r2.r.id, id: c.id })).reason, 'no-consent', 'עובד אחר בלי הסכמה – נחסם בשער');
    await upd(`b/${A}/sec_cfg/main`, { stc: { [E1]: { cv: STF.CONSENT_VER, ca: 1 }, [E2]: { cv: STF.CONSENT_VER, ca: 1 } } });
    assert.equal((await fn('secPrefs', E2, { op: 'actDone', mid: r2.r.id, id: c.id })).reason, 'not-found', 'עובד אחר – לא ההודעה שלו');
    for (const op of ['actAuto', 'actQ', 'actClaim', 'actCancel']) assert.equal((await fn('secPrefs', E1, { op, mid: r2.r.id, id: c.id, dev: 'dDEV00000001', k: 'and' })).reason, 'not-manager', op);
    const d1 = await fn('secPrefs', E1, { op: 'actDone', mid: r2.r.id, id: c.id });
    assert.ok(d1.ok && d1.r.st === 'ok', JSON.stringify(d1));
    assert.equal((await get(`b/${A}/sec_chat/${E1}/m/${r2.r.id}`)).cards.find((x) => x.k === 'act').ast, 'ok');
  });
  it('תיקון 8ב סבב 1, ליקוי 1: אפליקציה בלי ew:1 (APK ישן) – לעובד אין exp / inc בהצהרה, וגם אם המודל ביקש – אין כרטיס, רק הסבר', async () => {
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 5000, cat: 'שונות' } } }, { name: 'proposeAppAction', args: { action: 'ordC', fields: { fn: 'משה', phone: '0501234567', q: 'חלה' } } }] } : { text: 'אפשר להזין במסך הרגיל.' });
    const r = await fn('secChat', E1, { text: 'תרשמי הוצאה 50', aq: 1 }); // בלי ew – כמו APK של שלב 8 חלק ב'
    assert.ok(r.ok, JSON.stringify(r));
    const e0 = ((secReqs()[0].body.tools || [{}])[0].functionDeclarations || []).find((d) => d.name === 'proposeAppAction').parameters.properties.action.enum;
    assert.deepEqual([...e0].sort(), ['cust', 'open', 'ordC'], 'בלי ew – בלי exp / inc, כמו main');
    const sys = JSON.stringify(secReqs()[0].body.systemInstruction || '');
    assert.ok(sys.includes('לא דרך גיטי') && !sys.includes('טופס ההוצאה שלו'), 'ההנחיה – הנוסח של main על הוצאה / הכנסה');
    const prs = (secReqs()[1].body.contents || []).flatMap((c) => (c.parts || []).filter((p) => p.functionResponse && p.functionResponse.name === 'proposeAppAction').map((p) => p.functionResponse.response.content));
    assert.ok(prs.some((x) => x && x.error === 'no-perm' && x.note === STF.EW_OLD), JSON.stringify(prs));
    const ce = (r.r.cards || []).filter((c) => c.k === 'act');
    assert.deepEqual(ce.map((c) => c.a), ['ordC'], JSON.stringify(r.r.cards));
    assert.equal(await count(`b/${A}/sec_actq`), 0);
    // אותו עובד, אפליקציה חדשה (ew:1) – יש exp
    GM.reset(); i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 5000, cat: 'שונות' } } }] } : { text: 'הכנתי כרטיס.' });
    const r2 = await chat(E1, 'תרשמי הוצאה 50');
    const e1 = ((secReqs()[0].body.tools || [{}])[0].functionDeclarations || []).find((d) => d.name === 'proposeAppAction').parameters.properties.action.enum;
    assert.ok(e1.includes('exp'));
    assert.deepEqual((r2.r.cards || []).filter((c) => c.k === 'act').map((c) => c.a), ['exp']);
    // ew שאינו בדיוק 1 – כמו בלי
    GM.reset(); i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 5000, cat: 'שונות' } } }] } : { text: 'x' });
    const r3 = await fn('secChat', E1, { text: 'תרשמי הוצאה 50', aq: 1, ew: true });
    assert.deepEqual((r3.r.cards || []).filter((c) => c.k === 'act'), []);
  });
  it('31 הודעות בשעה – ה-31 נחסמת בלי קריאה למודל; ניצול לכל עובד למנהל (מספרים בלבד)', async () => {
    GM.state.sec = () => ({ text: 'בסדר' });
    for (let k = 0; k < 30; k++) { const r = await chat(E1, 'שאלה ' + k); assert.ok(r.ok, k + ': ' + JSON.stringify(r)); }
    const n0 = secReqs().length;
    const r31 = await chat(E1, 'שאלה 31');
    assert.equal(r31.reason, 'rate-limit');
    assert.equal(secReqs().length, n0);
    const u = await get(`b/${A}/sec_usage/${month()}`);
    assert.equal(u.st[E1].n, 30);
    const s = await fn('secPrefs', M1, { op: 'stfUse' });
    assert.ok(s.ok, JSON.stringify(s));
    assert.deepEqual(s.r.items.map((x) => [x.name, x.n]), [['רחל', 30]]);
    assert.ok(!JSON.stringify(s.r).includes('שאלה'));
    assert.equal((await fn('secPrefs', E1, { op: 'stfUse' })).reason, 'not-manager');
  });
  it('עובד שהושבת בין שתי הודעות – ההודעה השנייה נחסמת, בלי קריאה למודל', async () => {
    GM.state.sec = () => ({ text: 'בסדר' });
    assert.ok((await chat(E1, 'ראשונה')).ok);
    await upd(`b/${A}/staff/${E1}`, { active: false });
    const n0 = secReqs().length;
    const r = await chat(E1, 'שנייה');
    assert.equal(r.reason, 'staff-disabled', JSON.stringify(r));
    assert.equal(secReqs().length, n0);
  });
});

describe('תיקון השכר (החלטה 27.2)', () => {
  const ask = async () => {
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'queryData', args: { dataset: 'payroll', op: 'sum', field: 'total' } }] } : { text: 'x' });
    const r = await chat(M1, 'כמה שכר שילמנו?');
    assert.ok(r.ok, JSON.stringify(r));
    return responses(secReqs()[1].body).queryData;
  };
  it('מתג השכר כבוי, המראה בלי rec – payroll לא חוזר', async () => {
    await seed({ finMirror: true });
    const q = await ask();
    assert.ok(q.error, JSON.stringify(q));
    assert.ok(!JSON.stringify(q).includes('7000') && !JSON.stringify(q).includes('12000'));
  });
  it('מתג השכר כבוי ובלי מראת כספים בכלל – payroll לא חוזר', async () => {
    await seed({});
    const q = await ask();
    assert.ok(q.error, JSON.stringify(q));
  });
  it('מתג השכר דלוק – payroll חוזר מהמראה כמו קודם', async () => {
    await seed({ finMirror: true, pay: true });
    const q = await ask();
    assert.ok(!q.error, JSON.stringify(q));
    assert.ok(JSON.stringify(q).includes('7000'), JSON.stringify(q));
  });
});

describe('תיקון סבב 1, ליקוי 2: הודעות של עובד לא נרשמות ב-sec_log (מנהלים קוראים אותו)', () => {
  beforeEach(() => seed({ consent: true }));
  async function logs() { let L = []; await prep(async (d) => { L = (await d.collection(`b/${A}/sec_log`).get()).docs.map((x) => x.data()); }); return L; }
  it('getPayroll שנחסם, שאלה רגישה, בנק התשובות – אין שורה ביומן; אצל מנהל – היומן כמו קודם', async () => {
    await upd(`b/${A}/sec_rules/r1`, { q: ['שעות פתיחה'], a: 'פתוחים 8–16', on: true, t: 1 });
    let i = 0;
    GM.state.sec = () => (i++ % 2 === 0 ? { calls: [{ name: 'getPayroll', args: {} }, { name: 'calc', args: { expr: '1+1' } }] } : { text: 'אין לי גישה לשכר.' });
    assert.ok((await chat(E1, 'כמה מרוויח דוד?')).ok);
    const r2 = await chat(E1, 'כדאי לפטר את דוד כי הוא חולה?');
    assert.ok(r2.ok, JSON.stringify(r2));
    GM.state.sec = () => ({ text: 'לא יודעת.' });
    const r3 = await chat(E1, 'מה שעות פתיחה?');
    assert.ok(r3.ok && r3.r.mode !== 'bank' && !String(r3.r.reply).includes('פתוחים 8–16'), 'בנק התשובות לא לעובד: ' + JSON.stringify(r3.r && r3.r.mode));
    assert.ok(!JSON.stringify(secReqs().map((x) => x.body.systemInstruction)).includes('פתוחים 8–16'), 'גם לא כ-bankNote');
    const L = await logs();
    const mine = L.filter((x) => x.by === E1); // שלב 8ב: גם לא stfConsent
    assert.deepEqual(mine, [], JSON.stringify(mine));
    assert.ok(!JSON.stringify(L).includes('getPayroll') && !JSON.stringify(L).includes('toolDenied') && !JSON.stringify(L).includes('sensitive') && !JSON.stringify(L).includes('r1'), JSON.stringify(L));
    // מנהל – היומן נכתב כמו קודם (שם הכלי)
    i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'calc', args: { expr: '2+2' } }] } : { text: '4' });
    assert.ok((await chat(M1, 'כמה זה 2+2?')).ok);
    assert.ok((await logs()).some((x) => x.by === M1 && x.act === 'tool' && String(x.note || '').includes('calc')));
  });
  it('שלב 8ב: לעובד אף שורה ב-sec_log – הסכמה, memAdd, jobStart, jobCancel, actDone; אצל מנהל – memAdd נרשם כמו קודם', async () => {
    await seed({});
    assert.ok((await fn('secConsent', E1, { ver: STF.CONSENT_VER, ok: true })).ok);
    const id = 'mm' + 'b'.repeat(16);
    await upd(`b/${A}/sec_chat/${E1}/m/mm1`, { t: 5, role: 'a', text: 'לזכור?', mode: 'ok', cards: [{ k: 'mem', id, text: 'אני עובדת בבוקר' }] });
    const m1 = await fn('secPrefs', E1, { op: 'memAdd', mid: 'mm1', id });
    assert.ok(m1.ok, JSON.stringify(m1));
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeJob', args: { goal: 'תסכמי לי את ההזמנות של השבוע', steps: ['לאסוף', 'לסכם'] } }] } : { text: 'אפשר להמשיך ברקע.' });
    const r = await chat(E1, 'תסכמי לי את ההזמנות של השבוע');
    const jc = (r.r.cards || []).find((x) => x.k === 'job');
    assert.ok(jc, JSON.stringify(r.r.cards));
    const js = await fn('secPrefs', E1, { op: 'jobStart', mid: r.r.id, id: jc.id });
    assert.ok(js.ok, JSON.stringify(js));
    assert.ok((await fn('secPrefs', E1, { op: 'jobCancel', id: jc.id })).ok);
    GM.reset(); i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 5000, cat: 'שונות' } } }] } : { text: 'הכנתי כרטיס.' });
    const r2 = await chat(E1, 'תרשמי הוצאה 50');
    const c = (r2.r.cards || []).find((x) => x.k === 'act');
    const d1 = await fn('secPrefs', E1, { op: 'actDone', mid: r2.r.id, id: c.id, tid: 'w123abc' });
    assert.ok(d1.ok && d1.r.st === 'ok', JSON.stringify(d1));
    assert.equal(await count(`b/${A}/sec_actq`), 0);
    const L = await logs();
    assert.deepEqual(L.filter((x) => x.by === E1 || String(x.tgt || '') === E1), [], JSON.stringify(L));
    assert.ok(!L.some((x) => ['stfConsent', 'memAdd', 'jobStart', 'jobCancel', 'actDone'].includes(x.act)), JSON.stringify(L));
    // מנהל – memAdd נרשם כמו קודם
    const id2 = 'mm' + 'c'.repeat(16);
    await upd(`b/${A}/sec_chat/${M1}/m/mm2`, { t: 5, role: 'a', text: 'לזכור?', mode: 'ok', cards: [{ k: 'mem', id: id2, text: 'הספק של הקמח' }] });
    assert.ok((await fn('secPrefs', M1, { op: 'memAdd', mid: 'mm2', id: id2 })).ok);
    assert.ok((await logs()).some((x) => x.by === M1 && x.act === 'memAdd'));
  });
  it('stfUse – רק למנהל בלי הגבלת סניפים', async () => {
    await upd(`b/${A}/admins/${M1}`, { br: ['b1'] });
    assert.equal((await fn('secPrefs', M1, { op: 'stfUse' })).reason, 'branch-limited');
  });
});
