'use strict';
// גיטי כסוכנת כללית – שלב 7 (פעולות בכרטיס, 3.12.2026): מול אמולטור Firestore, עם Gemini דמה בלבד (gemini-mock, 127.0.0.1:9799).
// הפונקציות רצות בתוך תהליך הבדיקה (כמו sec-agent-mem-chat.test.js). הסודות – ערכי דמה בלבד.
// בודק דרך secChat: proposeAppAction מוצע רק כשהדגל דלוק; הכרטיס חוזר בתשובה ונשמר בהודעה, ושום נתון עסקי לא נכתב; פעולה לא ברשימה / שדה זר /
// בלי הרשאה – נדחים גם כשהמודל ביקש; אחרי כלי צד שלישי בתור (getPendingQueue) או בהיסטוריה (mref) – הכלי לא מוצע ונדחה, כשהוא באמת מוצע בסבב
// הראשון; actDone פעמיים → "כבר בוצע"; actAuto פעמיים → תפיסה אחת (רשומה אחת); מנהל אחר לא מסמן כרטיס שלא שלו.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-act';
const M1 = 'ac_m1', M2 = 'ac_m2', SUPER = 'ac_super';
let env, SEC, SECF;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function fn(name, uid, data) { try { return { ok: true, r: await SECF[name].run(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const chat = (uid, text, x) => SECF.secChat.run(req(uid, Object.assign({ text, aq: 1 }, x || {}))); // 7ב סבב 1: אפליקציה חדשה שולחת aq:1
const secReqs = () => GM.state.requests.filter((x) => x.kind === 'sec');
const declNames = (i) => ((secReqs()[i].body.tools || [{}])[0].functionDeclarations || []).map((d) => d.name);
// המסמכים באוספי העסק (וגם הצעות במרכז האישורים, זיכרון, עובדות, יומן) – כדי לוודא שלא נכתב שום נתון עסקי
async function bizDocs() {
  const out = [];
  const COLLS = ['ord', 'cust', 'prod', 'stockLog', 'tasks', 'inbox', 'chunks', 'bk', 'tx', 'sup', 'sec_cmt', 'sec_mem', 'sec_facts', 'sec_cal'];
  await prep(async (d) => { for (const c of COLLS) (await d.collection(`b/${A}/${c}`).get()).forEach((x) => out.push(x.ref.path + JSON.stringify(x.data()))); });
  return out.sort();
}

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null;
  const ver = SEC.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק פעולות', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true, orders: true } });
    for (const u of [M1, M2]) {
      b.set(d.doc(`b/${A}/admins/${u}`), { email: u + '@act.example' });
      b.set(d.doc('users/' + u), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    const mgr = {}; for (const u of [M1, M2]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), Object.assign({ mode: 'all', mainUid: '', emp: false, pay: {}, mgr }, opt.agentUids ? { agentUids: opt.agentUids } : {}));
    if (opt.perm) b.set(d.doc(`b/${A}/sec_perm/${M1}`), { perm: opt.perm });
    if (opt.stop) b.set(d.doc(`b/${A}/sec_cfg/wa`), { stop: { on: true } });
    b.set(d.doc(`b/${A}/ord/o1`), { at: 1, status: 'new', total: 10 }); // נתון עסקי קיים – לא אמור להשתנות
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv(); await GM.start();
  require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core; SECF = require('../functions/secretary.js');
});
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('proposeAppAction דרך secChat', () => {
  beforeEach(() => seed({ agentUids: [M1] }));
  it('דלוק: מוצע, כרטיס k:"act" בתשובה ובהודעה, סכום באגורות, שום נתון עסקי לא נכתב; actDone פעמיים → כבר בוצע', async () => {
    const before0 = await bizDocs();
    let i = 0;
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 120, sup: 'ספק X', pay: 'cash' } } }] } : { text: 'הכנתי כרטיס.' });
    const r = await chat(M1, 'תרשמי הוצאה 120 ש"ח לספק X במזומן');
    assert.ok(r.offered.includes('proposeAppAction')); assert.deepEqual(r.tools, ['proposeAppAction']);
    assert.ok(declNames(0).includes('proposeAppAction'));
    assert.ok(secReqs()[0].body.systemInstruction.parts[0].text.includes('18. פעולות באפליקציה'));
    const c = r.cards.find((x) => x.k === 'act');
    assert.ok(c && /^ac[0-9a-f]{16}$/.test(c.id), JSON.stringify(r.cards));
    assert.deepEqual(c.f, { amt: 12000, sup: 'ספק X', pay: 'cash' }); assert.equal(c.auto, undefined);
    const am = await get(`b/${A}/sec_chat/${M1}/m/${r.id}`);
    assert.equal(am.cards.find((x) => x.k === 'act').id, c.id);
    assert.deepEqual(await bizDocs(), before0, 'הכלי לא כותב נתון עסקי');
    const d1 = await fn('secPrefs', M1, { op: 'actDone', mid: r.id, id: c.id, tid: 'tx1' });
    const d2 = await fn('secPrefs', M1, { op: 'actDone', mid: r.id, id: c.id, tid: 'tx2' });
    assert.ok(d1.ok && d1.r.st === 'ok' && !d1.r.already, JSON.stringify(d1)); assert.ok(d2.ok && d2.r.already === true, JSON.stringify(d2));
    const k = (await get(`b/${A}/sec_chat/${M1}/m/${r.id}`)).cards.find((x) => x.id === c.id);
    assert.equal(k.ast, 'ok'); assert.equal(k.atid, 'tx1', 'הסימון הראשון נשאר');
    assert.equal((await fn('secPrefs', M2, { op: 'actDone', mid: r.id, id: c.id })).reason, 'not-found', 'מנהל אחר – לא ההודעה שלו');
    assert.deepEqual(await bizDocs(), before0);
  });
  it('נדחה גם כשהמודל ביקש: פעולה לא ברשימה, שדה זר, סכום לא תקין; דגל כבוי – לא מוצע ונדחה', async () => {
    let i = 0;
    GM.state.sec = () => [{ calls: [{ name: 'proposeAppAction', args: { action: 'deleteSupplier', fields: {} } }, { name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 10, x: 1 } } }, { name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 10.555 } } }] }, { text: 'לא הצלחתי' }][Math.min(i++, 1)];
    const r = await chat(M1, 'תמחקי ספק');
    assert.equal(r.cards.filter((x) => x.k === 'act').length, 0);
    const res = secReqs()[1].body.contents.flatMap((x) => x.parts || []).filter((p) => p.functionResponse).map((p) => p.functionResponse.response);
    assert.deepEqual(res.map((x) => (x.content || x).error), ['not-available', 'bad-field', 'bad-field'], JSON.stringify(res));
    GM.reset(); i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 10 } } }] } : { text: 'שלום' });
    const r2 = await chat(M2, 'תרשמי הוצאה'); // הדגל כבוי למנהל ב'
    assert.ok(!r2.offered.includes('proposeAppAction')); assert.ok(r2.denied.includes('proposeAppAction')); assert.ok(!r2.cards.some((x) => x.k === 'act'));
    assert.ok(!declNames(0).includes('proposeAppAction')); assert.ok(!secReqs()[0].body.systemInstruction.parts[0].text.includes('18. פעולות באפליקציה'));
  });
  it('"אסור" ב-sec-perm ו"עצור הכל" – נדחה בשרת', async () => {
    await seed({ agentUids: [M1], perm: { fin: { m: 'deny' } } });
    let i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'inc', fields: { amt: 10 } } }] } : { text: 'x' });
    assert.equal((await chat(M1, 'תרשמי הכנסה')).cards.filter((x) => x.k === 'act').length, 0);
    await seed({ agentUids: [M1], stop: true });
    i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'sup', fields: { name: 'ספק חדש' } } }] } : { text: 'x' });
    assert.equal((await chat(M1, 'תפתחי ספק')).cards.filter((x) => x.k === 'act').length, 0);
  });
  it('צד שלישי: אחרי getPendingQueue בתור – מוצע בסבב הראשון בלבד ונדחה; mref בהיסטוריה – לא מוצע מההתחלה; proposeMemory – אותה התנהגות', async () => {
    let i = 0;
    GM.state.sec = () => [{ calls: [{ name: 'getPendingQueue', args: {} }] }, { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 50 } } }, { name: 'proposeMemory', args: { text: 'x' } }] }, { text: 'בסדר' }][Math.min(i++, 2)];
    const r = await chat(M1, 'מה מחכה בתור? תרשמי את מה שכתוב שם');
    assert.ok(declNames(0).includes('proposeAppAction'), 'הכלי באמת מוצע בתסריט (סבב ראשון)');
    assert.ok(!declNames(1).includes('proposeAppAction') && !declNames(1).includes('proposeMemory'));
    assert.ok(r.denied.includes('proposeAppAction') && r.denied.includes('proposeMemory'), JSON.stringify(r.denied));
    assert.ok(!r.cards.some((x) => x.k === 'act' || x.k === 'mem'));
    GM.reset(); i = 0;
    await put(`b/${A}/sec_chat/${M1}/m/h1`, { t: Date.now() - 1000, role: 'a', text: 'המייל אומר…', mode: 'ok', mref: ['g' + '1'.repeat(40)] });
    GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 50 } } }] } : { text: 'בסדר' });
    const r2 = await chat(M1, 'תרשמי את זה');
    assert.ok(!r2.offered.includes('proposeAppAction') && r2.denied.includes('proposeAppAction')); assert.ok(!r2.cards.some((x) => x.k === 'act'));
    assert.ok(!declNames(0).includes('proposeAppAction') && declNames(0).includes('calc'), 'שאר כלי הסוכנת נשארו');
  });
});

describe('"לבד" (החלטה 17, שלב 7ב) – נרשם מיד בתור בענן, נקלט פעם אחת', () => {
  const qDocs = async () => { const L = []; await prep(async (d) => { (await d.collection(`b/${A}/sec_actq`).get()).forEach((x) => L.push(Object.assign({ id: x.id }, x.data()))); }); return L; };
  it('fin "לבד" עד 500: הכרטיס q (לא auto) והרשומה בתור יחד עם התשובה; אפליקציה סגורה – מחכה; שני מכשירים במקביל → קליטה אחת; actFin רק מהמכשיר שקלט', async () => {
    await seed({ agentUids: [M1], perm: { fin: { m: 'auto', cap: 500 } } });
    const before0 = await bizDocs();
    let i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 120, cat: 'שונות', desc: 'מונית' } } }] } : { text: 'נרשם.' });
    const r = await chat(M1, 'תרשמי הוצאה 120 לשונות, מונית');
    const c = r.cards.find((x) => x.k === 'act'); assert.equal(c.q, true); assert.equal(c.auto, undefined);
    let Q = await qDocs();
    assert.equal(Q.length, 1); assert.equal(Q[0].id, c.id); assert.equal(Q[0].st, 'new'); assert.equal(Q[0].uid, M1); assert.equal(Q[0].mid, r.id); assert.deepEqual(Q[0].f, { amt: 12000, cat: 'שונות', desc: 'מונית' });
    assert.deepEqual(await bizDocs(), before0, 'השרת לא כותב הוצאה לאוספי העסק – רק לתור');
    // אפליקציה סגורה: אף מכשיר לא קרא – הרשומה ממתינה; כשנפתחת – actQ מחזיר אותה
    const L = await fn('secPrefs', M1, { op: 'actQ', dev: 'dDEV00000001' });
    assert.ok(L.ok && L.r.on === true && L.r.items.length === 1 && L.r.items[0].st === 'new', JSON.stringify(L));
    assert.equal((await fn('secPrefs', M2, { op: 'actQ', dev: 'dDEV00000009' })).r.items.length, 0, 'מנהל אחר לא רואה');
    // המסלול הישן (actAuto) לא תופס כרטיס q – מכשיר ישן לא רושם לבד
    assert.equal((await fn('secPrefs', M1, { op: 'actAuto', mid: r.id, id: c.id, dev: 'dDEV00000003' })).r.auto, false);
    const [a1, a2] = await Promise.all([fn('secPrefs', M1, { op: 'actClaim', id: c.id, dev: 'dDEV00000001', k: 'and' }), fn('secPrefs', M1, { op: 'actClaim', id: c.id, dev: 'dDEV00000002', k: 'and' })]);
    const won = [a1, a2].filter((x) => x.ok && x.r.claimed === true);
    assert.equal(won.length, 1, JSON.stringify([a1, a2]));
    const lose = [a1, a2].find((x) => x !== won[0]); assert.ok(lose.ok && lose.r.taken === true, JSON.stringify(lose));
    const wdev = won[0] === a1 ? 'dDEV00000001' : 'dDEV00000002', ldev = wdev === 'dDEV00000001' ? 'dDEV00000002' : 'dDEV00000001';
    assert.equal((await fn('secPrefs', M1, { op: 'actFin', id: c.id, dev: ldev, tid: c.id })).reason, 'not-mine');
    assert.ok((await fn('secPrefs', M1, { op: 'actFin', id: c.id, dev: wdev, tid: c.id })).ok);
    Q = await qDocs(); assert.equal(Q[0].st, 'ok'); assert.equal(Q[0].dev, wdev); assert.equal(Q[0].tid, c.id);
    let mq = null; await prep(async (d) => { mq = (await d.doc(`b/${A}/sec_chat/${M1}/m/${r.id}`).get()).data(); });
    assert.equal(mq.cards.find((x) => x.id === c.id).qst, 'ok', 'סבב 1, ליקוי 2: המצב נשמר גם בכרטיס בהודעה');
    const again = await fn('secPrefs', M1, { op: 'actClaim', id: c.id, dev: ldev, k: 'and' }); assert.ok(again.ok && again.r.already === true && again.r.mine === false, 'המכשיר השני לא מוסיף שוב');
    const lg = []; await prep(async (d) => { (await d.collection(`b/${A}/sec_log`).get()).forEach((x) => lg.push(x.data())); });
    assert.ok(lg.some((x) => x.act === 'actFin' && x.who === 'auto'), 'יומן sec_log לקליטה'); assert.ok(!lg.some((x) => x.act === 'actQ'), 'actQ (רשימה) לא נרשם ביומן');
    // המכשיר לא קורא את התור ישירות (הכלל הסוגר)
    let denied = false; try { await env.authenticatedContext(M1).firestore().doc(`b/${A}/sec_actq/${c.id}`).get(); } catch (e) { denied = true; }
    assert.ok(denied, 'sec_actq חסום למכשיר');
  });
  it('מעל התקרה / "עצור הכל" / approve – כרטיס בלי תור; כפילות באותו תור – רשומה אחת; "בטל רישום" לפני קליטה – מבוטל ולא נקלט', async () => {
    await seed({ agentUids: [M1], perm: { fin: { m: 'auto', cap: 500 } } });
    let i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 500.01, cat: 'שונות' } } }] } : { text: 'x' });
    const r2 = await chat(M1, 'תרשמי הוצאה 500.01');
    const k2 = r2.cards.find((x) => x.k === 'act'); assert.equal(k2.q, undefined); assert.equal((await qDocs()).length, 0);
    GM.reset(); i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 60, cat: 'שונות' } } }, { name: 'proposeAppAction', args: { action: 'exp', fields: { amt: '60.00', cat: ' שונות ' } } }] } : { text: 'x' });
    const r3 = await chat(M1, 'תרשמי 60 לשונות');
    assert.equal(r3.cards.filter((x) => x.k === 'act').length, 1, JSON.stringify(r3.cards));
    let Q = await qDocs(); assert.equal(Q.length, 1, 'רשומה אחת בתור');
    const cid = Q[0].id;
    const cc = await fn('secPrefs', M1, { op: 'actCancel', id: cid }); assert.ok(cc.ok && cc.r.cancelled === true, JSON.stringify(cc));
    const cl = await fn('secPrefs', M1, { op: 'actClaim', id: cid, dev: 'dDEV00000001', k: 'and' }); assert.ok(cl.ok && cl.r.st === 'can' && !cl.r.claimed);
    await seed({ agentUids: [M1], perm: { fin: { m: 'auto', cap: 500 } }, stop: true });
    i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 10, cat: 'שונות' } } }] } : { text: 'x' });
    await chat(M1, 'תרשמי 10'); assert.equal((await qDocs()).length, 0, '"עצור הכל"');
    await seed({ agentUids: [M1], perm: { fin: { m: 'approve' } } });
    i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 10, cat: 'שונות' } } }] } : { text: 'x' });
    const r4 = await chat(M1, 'תרשמי 10'); assert.equal((await qDocs()).length, 0, 'approve'); assert.equal(r4.cards.find((x) => x.k === 'act').q, undefined);
  });
});

describe('7ב – תיקוני סבב 1 (אמולטור)', () => {
  const qDocs = async () => { const L = []; await prep(async (d) => { (await d.collection(`b/${A}/sec_actq`).get()).forEach((x) => L.push(Object.assign({ id: x.id }, x.data()))); }); return L; };
  const useDoc = async () => { let v = null; await prep(async (d) => { const s = await d.doc(`b/${A}/sec_cfg/use`).get(); v = s.exists ? JSON.stringify(s.data()) : ''; }); return v; };
  it('ליקוי 4: בלי aq (APK ישן) – "לבד" כמו בשלב 7: כרטיס auto, בלי רשומה בתור', async () => {
    await seed({ agentUids: [M1], perm: { fin: { m: 'auto', cap: 500 } } });
    let i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 120, cat: 'שונות' } } }] } : { text: 'x' });
    const r = await chat(M1, 'תרשמי 120', { aq: undefined });
    const c = r.cards.find((x) => x.k === 'act'); assert.equal(c.auto, true); assert.equal(c.q, undefined);
    assert.equal((await qDocs()).length, 0);
  });
  it('ליקוי 1: 40 בדיקות תור (יותר מ-30 בשעה) – לא נחסמות ולא כותבות ל-sec_cfg/use; קליטה ו"בטל רישום" עדיין עובדים; ליקוי 6: Android פעיל → הדפדפן לא תופס', async () => {
    await seed({ agentUids: [M1], perm: { fin: { m: 'auto', cap: 500 } } });
    let i = 0; GM.state.sec = () => (i++ === 0 ? { calls: [{ name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 30, cat: 'שונות' } } }, { name: 'proposeAppAction', args: { action: 'exp', fields: { amt: 40, cat: 'שונות' } } }] } : { text: 'x' });
    const r = await chat(M1, 'תרשמי 30 ו-40'); const ids = r.cards.filter((x) => x.k === 'act' && x.q).map((x) => x.id); assert.equal(ids.length, 2);
    const u0 = await useDoc();
    for (let k = 0; k < 40; k++) { const L = await fn('secPrefs', M1, { op: 'actQ', dev: 'dDEV00000001', k: 'and' }); assert.ok(L.ok, JSON.stringify(L)); }
    assert.equal(await useDoc(), u0, 'מונה השינויים לא השתנה');
    const w = await fn('secPrefs', M1, { op: 'actQ', dev: 'dDEV00000005', k: 'web' }); assert.equal(w.r.may, false, 'Android פעיל – הדפדפן לא קולט');
    const wc = await fn('secPrefs', M1, { op: 'actClaim', id: ids[0], dev: 'dDEV00000005', k: 'web' }); assert.ok(wc.ok && wc.r.home === true && !wc.r.claimed, JSON.stringify(wc));
    const a = await fn('secPrefs', M1, { op: 'actClaim', id: ids[0], dev: 'dDEV00000001', k: 'and' }); assert.equal(a.r.claimed, true);
    assert.ok((await fn('secPrefs', M1, { op: 'actFin', id: ids[0], dev: 'dDEV00000001', tid: ids[0] })).ok);
    const cc = await fn('secPrefs', M1, { op: 'actCancel', id: ids[1] }); assert.ok(cc.ok && cc.r.cancelled === true, JSON.stringify(cc));
    const st = await fn('secPrefs', M1, { op: 'actQ', dev: 'dDEV00000001', k: 'and', ids });
    assert.deepEqual(st.r.items, []); assert.deepEqual(st.r.known.map((x) => x.st).sort(), ['can', 'ok']);
    const lg = []; await prep(async (d) => { (await d.collection(`b/${A}/sec_log`).get()).forEach((x) => lg.push(x.data())); });
    assert.ok(lg.some((x) => x.act === 'actClaim') && lg.some((x) => x.act === 'actFin') && !lg.some((x) => x.act === 'actQ'));
  });
});
