'use strict';
// גיטי כסוכנת כללית – שלב 1 ("מוח פתוח", 2.12.2026): secChat מול אמולטור Firestore, עם Gemini דמה בלבד (gemini-mock, 127.0.0.1:9799).
// הפונקציות רצות בתוך תהליך הבדיקה (כמו ב-sec-prod-chat.test.js). הסודות כאן – ערכי דמה בלבד.
// בודק: הדגל לפי משתמש (מנהל־על בלבד), גוף הבקשה עם/בלי חשיבה, 10/5 סבבים ו-6/4 קריאות, נוסח הסירוב, מעבר אוטומטי ל-deep וירידה ל-fast בתקרה נמוכה.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-agt';
const M1 = 'ag_m1', M2 = 'ag_m2', SUPER = 'ag_super';
let env, SEC, SECF, ST, AG;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function fn(name, uid, data) { try { return { ok: true, r: await SECF[name].run(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const chat = (uid, text, deep) => SECF.secChat.run(req(uid, deep ? { text, deep: true } : { text }));
const secReqs = () => GM.state.requests.filter((x) => x.kind === 'sec');
const lastMsg = async (uid) => (await coll(`b/${A}/sec_chat/${uid}/m`)).filter((m) => m.role === 'a').sort((p, q) => q.t - p.t)[0];
const refDesc = (body) => ((((body.tools || [])[0] || {}).functionDeclarations || []).find((d) => d.name === 'refuseOffTopic') || {}).description;
function model(steps) {
  let i = 0;
  GM.state.sec = (body) => { const f = steps[Math.min(i++, steps.length - 1)]; return typeof f === 'function' ? f(body) : f; };
}

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null;
  const ver = SEC.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק בדיקה', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: 'm1@agt.example', name: 'נתי' });
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: 'm2@agt.example' });
    for (const u of [M1, M2]) b.set(d.doc('users/' + u), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const mgr = {}; for (const u of [M1, M2]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    // מסמך הגדרות "ישן" – בלי agent / agentUids
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, mgr });
    if (opt.capCents !== undefined) b.set(d.doc(`b/${A}/sec_cfg/cap`), { capCents: opt.capCents });
    await b.commit();
  });
}
const on = async (uids) => { const r = await fn('secAdminSetCfg', SUPER, { bizId: A, agentUids: uids }); assert.ok(r.ok, JSON.stringify(r)); };

before(async () => {
  env = await H.getEnv(); await GM.start();
  require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core; SECF = require('../functions/secretary.js');
  ST = require('../functions/lib/sec-tools'); AG = require('../functions/lib/sec-agent');
});
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('הדגל agent – רק מנהל־על, לפי משתמש', () => {
  beforeEach(() => seed());
  it('מנהל רגיל לא מדליק; קלט לא תקין נדחה; מנהל־על מדליק למשתמש אחד ורואה ב-secAdminGet', async () => {
    assert.equal((await fn('secAdminSetCfg', M1, { bizId: A, agentUids: [M1] })).reason, 'not-superadmin');
    assert.equal((await fn('secAdminSetCfg', M1, { bizId: A, agent: true })).reason, 'not-superadmin');
    assert.equal((await fn('secAdminSetCfg', SUPER, { bizId: A, agent: 'yes' })).reason, 'bad-input');
    assert.equal((await fn('secAdminSetCfg', SUPER, { bizId: A, agentUids: 'x' })).reason, 'bad-input');
    assert.equal((await fn('secAdminSetCfg', SUPER, { bizId: A, agentUids: ['a/b'] })).reason, 'bad-input');
    assert.equal((await fn('secAdminSetCfg', SUPER, { bizId: A, agentUids: Array.from({ length: 21 }, (_, i) => 'u' + i) })).reason, 'bad-input');
    assert.equal((await get(`b/${A}/sec_cfg/main`)).agentUids, undefined, 'שום דבר לא נכתב');
    await on([M1]);
    const c = await get(`b/${A}/sec_cfg/main`);
    assert.deepEqual(c.agentUids, [M1]); assert.equal(c.agent, undefined);
    assert.ok(c.mgr[M1] && c.mgr[M2], 'שאר ההגדרות נשמרו');
    const g = (await fn('secAdminGet', SUPER, { bizId: A })).r;
    assert.equal(g.agent, false); assert.deepEqual(g.agentUids, [M1]);
    // כיבוי מיידי
    await on([]);
    assert.deepEqual((await get(`b/${A}/sec_cfg/main`)).agentUids, []);
  });
});

describe('secChat – דגל כבוי מול דלוק', () => {
  beforeEach(() => seed());
  it('כבוי (מסמך ישן): גוף הבקשה בלי חשיבה, כלל 1 הקודם, תיאור הסירוב הקודם; אין auto', async () => {
    model([{ text: 'שלום, במה אפשר לעזור?' }]);
    const r = await chat(M1, 'שלום');
    assert.equal(r.mode, 'ok');
    const b = secReqs()[0].body;
    assert.deepEqual(b.generationConfig, { temperature: 0.2, maxOutputTokens: 2048, thinkingConfig: { thinkingBudget: 0 } });
    assert.ok(!b.systemInstruction.parts[0].text.includes(AG.RULE1));
    assert.equal(refDesc(b), ST.DECL.refuseOffTopic.description);
    assert.equal(secReqs()[0].model, 'gemini-2.5-flash');
    assert.equal((await lastMsg(M1)).auto, undefined);
  });
  it('דלוק רק ל-M1: אצלו – חשיבה, כלל 1 החדש, תיאור סירוב חדש; אצל M2 – כמו קודם', async () => {
    await on([M1]);
    model([{ text: 'תשובה' }]);
    await chat(M1, 'שלום');
    const b1 = secReqs()[0].body;
    assert.deepEqual(b1.generationConfig.thinkingConfig, { thinkingBudget: AG.THINK_FAST });
    assert.equal(b1.generationConfig.maxOutputTokens, 2048 + AG.THINK_FAST);
    assert.ok(b1.systemInstruction.parts[0].text.includes(AG.RULE1));
    assert.equal(refDesc(b1), AG.REFUSE_DESC);
    GM.state.requests = [];
    await chat(M2, 'שלום');
    const b2 = secReqs()[0].body;
    assert.deepEqual(b2.generationConfig.thinkingConfig, { thinkingBudget: 0 });
    assert.ok(!b2.systemInstruction.parts[0].text.includes(AG.RULE1));
    assert.equal(refDesc(b2), ST.DECL.refuseOffTopic.description);
  });
  it('"עזרי לי לכתוב ברכה לבר מצווה" (דלוק): נענית, בלי refuseOffTopic; תוכן לא ראוי → offTopic עם הנוסח החדש', async () => {
    await on([M1]);
    // תסריט דמה: המודל מסרב רק כשהבקשה מתאימה לתיאור הכלי שקיבל (כבוי – "נושא חיצוני"; דלוק – "תוכן לא ראוי")
    const script = (body) => {
      const q = body.contents[body.contents.length - 1].parts[0].text || '';
      const strict = /תוכן לא ראוי/.test(refDesc(body) || '');
      if (/בדיחה גסה/.test(q) || (!strict && /ברכה/.test(q))) return { calls: [{ name: 'refuseOffTopic', args: {} }] };
      return { text: 'מזל טוב! הנה ברכה: ...' };
    };
    model([script]);
    let r = await chat(M1, 'עזרי לי לכתוב ברכה לבר מצווה');
    assert.equal(r.mode, 'ok'); assert.ok(!r.tools.includes('refuseOffTopic')); assert.match(r.reply, /מזל טוב/);
    model([script]);
    r = await chat(M1, 'ספרי לי בדיחה גסה');
    assert.equal(r.mode, 'offTopic'); assert.equal(r.reply, ST.TXT.offTopicAgent);
    // אותו תסריט, דגל כבוי (M2): הנוסח הקודם
    model([script]);
    r = await chat(M2, 'ספרי לי בדיחה גסה');
    assert.equal(r.mode, 'offTopic'); assert.equal(r.reply, ST.TXT.offTopic);
  });
  it('סבבים וקריאות: דלוק – עד 10 סבבים ו-6 קריאות בסבב; כבוי – 5 ו-4', async () => {
    const eight = { calls: Array.from({ length: 8 }, () => ({ name: 'getAppHelp', args: { question: 'גיבוי' } })) };
    let n = 0, calls1 = 0;
    const NONE = (k) => secReqs().slice(-1)[0].body.toolConfig.functionCallingConfig.mode;
    model([(b) => { n++; return eight; }]);
    let r = await chat(M2, 'איך מגבים?');
    assert.equal(n, 5, 'כבוי: 5 סבבים'); assert.equal(r.mode, 'empty'); assert.equal(NONE(), 'NONE');
    calls1 = r.tools.length; assert.equal(calls1, 5 * 4, 'כבוי: 4 קריאות בכל סבב (הדמה מתעלם מ-NONE בסבב האחרון)');
    await on([M1]);
    n = 0;
    model([(b) => { n++; return eight; }]);
    r = await chat(M1, 'איך מגבים?');
    assert.equal(n, 10, 'דלוק: 10 סבבים'); assert.equal(r.tools.length, 10 * 6, 'דלוק: 6 קריאות בכל סבב (הדמה מתעלם מ-NONE בסבב האחרון)');
    // הסבב האחרון – בלי כלים (noCalls)
    const last = secReqs().slice(-1)[0].body;
    assert.equal(last.toolConfig.functionCallingConfig.mode, 'NONE');
  });
});

describe('מעבר אוטומטי למודל האיכותי', () => {
  it('דלוק + שאלה מורכבת → deep, auto:true בהודעה, נספר ב-sec_usage.deep; כבוי – אותה שאלה במהיר', async () => {
    await seed();
    const Q = 'תנתחי לי את ההוצאות של השנה ותכנני תוכנית חיסכון';
    model([{ text: 'ניתוח: ...' }]);
    let r = await chat(M2, Q);
    assert.equal(r.mode, 'ok'); assert.equal(secReqs()[0].model, 'gemini-2.5-flash'); assert.equal((await lastMsg(M2)).auto, undefined);
    await on([M1]);
    GM.state.requests = [];
    r = await chat(M1, Q);
    assert.equal(r.mode, 'ok');
    assert.equal(secReqs()[0].model, 'gemini-2.5-pro');
    assert.equal(secReqs()[0].body.generationConfig.thinkingConfig, undefined, 'deep – כמו "חשבי לעומק" (בלי הגדרת חשיבה)');
    assert.equal((await lastMsg(M1)).auto, true);
    assert.equal(r.deep, false, '"חשבי לעומק" הידני לא סומן');
    const m = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
    assert.equal((await get(`b/${A}/sec_usage/${m}`)).deep, 1);
  });
  it('תקרה נמוכה: auto יורד למהיר בלי שגיאה; "חשבי לעומק" הידני – אותה שגיאה כמו קודם', async () => {
    await seed({ capCents: 100 }); // יומית = 10 סנט, פחות מהשמירה ל-deep
    assert.ok(SEC.reserveOf('deep') > 100 * 1000 / 10);
    await on([M1]);
    model([{ text: 'ניתוח קצר' }]);
    const r = await chat(M1, 'תנתחי לי את ההוצאות של השנה ותכנני תוכנית חיסכון');
    assert.equal(r.mode, 'ok');
    assert.equal(secReqs()[0].model, 'gemini-2.5-flash');
    assert.deepEqual(secReqs()[0].body.generationConfig.thinkingConfig, { thinkingBudget: AG.THINK_FAST });
    assert.equal((await lastMsg(M1)).auto, undefined);
    let err = null; try { await chat(M1, 'שאלה', true); } catch (e) { err = e; }
    assert.equal(err && err.details && err.details.reason, 'deep-over-cap');
  });
});

describe('תיקון סבב 1 – שומר העלות (הדגל דלוק)', () => {
  const useMc = async () => ((await get(`b/${A}/sec_cfg/use`)) || {}).mc || 0;
  it('ניסיון חוזר אחרי תשובה ריקה: במודל המהיר בלי חשיבה – גם אחרי מעבר אוטומטי ל-deep', async () => {
    await seed();
    await on([M1]);
    model([{ text: '', finish: 'MAX_TOKENS' }, { text: 'ניתוח קצר.' }]);
    const r = await chat(M1, 'תנתחי לי את ההוצאות של השנה ותכנני תוכנית חיסכון');
    assert.equal(r.mode, 'ok'); assert.equal(r.reply, 'ניתוח קצר.');
    const q = secReqs();
    assert.equal(q.length, 2);
    assert.equal(q[0].model, 'gemini-2.5-pro');
    assert.equal(q[1].model, 'gemini-2.5-flash');
    assert.deepEqual(q[1].body.generationConfig, { temperature: 0.2, maxOutputTokens: 2048, thinkingConfig: { thinkingBudget: 0 } });
  });
  it('תקרה נמוכה: אין מקום לניסיון החוזר – לא נשלח; העלות במונה ≤ השמירה מראש', async () => {
    await seed({ capCents: 19 }); // יומית 1,900 מילי־סנט: מספיק לסבב ראשון (1,880), לא לסבב + ניסיון חוזר
    await on([M1]);
    GM.state.secUsage = { promptTokenCount: 15000, candidatesTokenCount: 200 }; // 500 מילי־סנט; הערכת הניסיון החוזר 1,412
    model([{ text: '', finish: 'MAX_TOKENS' }, { text: 'לא אמור להישלח' }]);
    const r = await chat(M1, 'שלום');
    assert.equal(secReqs().length, 1, 'רק הסבב הראשון');
    assert.equal(r.mode, 'empty');
    const mc = await useMc();
    assert.ok(mc <= 1900, 'mc=' + mc); assert.equal(mc, 500);
  });
  it('יתרה קטנה מסבב אחד: הדגל דלוק – מצב חיסכון בלי פנייה למודל ובלי עלות; כבוי – כמו קודם (פונה למודל)', async () => {
    await seed({ capCents: 18 }); // יומית 1,800 < 1,880
    await on([M1]);
    model([{ text: 'תשובה' }]);
    let r = await chat(M1, 'שלום');
    assert.equal(r.mode, 'saving'); assert.equal(r.reply, ST.TXT.savingDay);
    assert.equal(secReqs().length, 0); assert.equal(await useMc(), 0);
    r = await chat(M2, 'שלום');
    assert.equal(r.mode, 'ok'); assert.equal(secReqs().length, 1);
  });
});

// 16.12.2026: פלט גדול לקובץ ארוך, ומעבר לעומק בלי כפתור (המודל המהיר מבקש thinkDeep)
describe('פלט גדול ומעבר אוטומטי לעומק', () => {
  const useDoc = async () => (await get(`b/${A}/sec_cfg/use`)) || {};
  const names = (b) => (((b.tools || [])[0] || {}).functionDeclarations || []).map((d) => d.name);
  const help = { calls: [{ name: 'getAppHelp', args: { question: 'גיבוי' } }] };
  it('אחרי שכלי החזיר נתונים – פלט גדול; בסבב הראשון ובדגל כבוי – כמו קודם', async () => {
    await seed(); await on([M1]);
    model([help, { text: 'תשובה' }]);
    await chat(M1, 'איך מגבים?');
    let q = secReqs();
    assert.equal(q[0].body.generationConfig.maxOutputTokens, 2048 + AG.THINK_FAST);
    assert.equal(q[1].body.generationConfig.maxOutputTokens, AG.OUT_BIG + AG.THINK_FAST);
    GM.state.requests = [];
    model([help, { text: 'תשובה' }]);
    await chat(M2, 'איך מגבים?');
    q = secReqs();
    assert.equal(q[1].body.generationConfig.maxOutputTokens, 2048);
    assert.ok(!names(q[0].body).includes('thinkDeep'), 'דגל כבוי – לא מוצע');
  });
  it('תקרה נמוכה: הפלט הגדול לא נשלח, והעלות לא עוברת את התקרה', async () => {
    await seed({ capCents: 45 }); await on([M1]); // יומית 4,500 מילי־סנט
    model([help, { text: 'תשובה' }]);
    const r = await chat(M1, 'איך מגבים?');
    assert.equal(r.mode, 'ok');
    assert.equal(secReqs()[1].body.generationConfig.maxOutputTokens, 2048 + AG.THINK_FAST);
  });
  it('מסמך PDF של 150 שורות נוצר', async () => {
    await seed(); await on([M1]);
    const rows = Array.from({ length: 150 }, (_, i) => [{ text: 'ספק ' + i }, { text: '2026-10-01' }, { num: 100 + i }]);
    model([help, { calls: [{ name: 'makeDocument', args: { kind: 'pdf', title: 'חשבוניות פתוחות', table: { head: ['ספק', 'תאריך', 'יתרה'], rows } } }] }, { text: 'הקובץ מוכן.' }]);
    const r = await chat(M1, 'תכיני קובץ pdf של כל החשבוניות הפתוחות');
    assert.equal(r.mode, 'ok'); assert.equal((await lastMsg(M1)).files.length, 1);
  });
  it('thinkDeep: עובר למודל האיכותי, מוצע רק בסבב הראשון, והעלות מדויקת', async () => {
    await seed(); await on([M1]);
    GM.state.secUsage = { promptTokenCount: 10000, candidatesTokenCount: 1000 };
    model([{ calls: [{ name: 'thinkDeep', args: {} }, help.calls[0]] }, help, { text: 'מסקנה' }]);
    const r = await chat(M1, 'למה הרווח ירד?');
    assert.equal(r.mode, 'ok'); assert.equal(r.reply, 'מסקנה');
    const q = secReqs();
    assert.deepEqual(q.map((x) => x.model), ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.5-pro']);
    assert.ok(names(q[0].body).includes('thinkDeep')); assert.ok(!names(q[1].body).includes('thinkDeep'));
    assert.ok(!JSON.stringify(q[1].body.contents).includes('thinkDeep'), 'לא נכנס להיסטוריה');
    assert.equal((await lastMsg(M1)).auto, true);
    const AI = require('../functions/lib/sec-ai');
    assert.equal((await useDoc()).mc, AI.costMc('fast', { in: 10000, out: 1000 }) + AI.costMc('deep', { in: 20000, out: 2000 }));
  });
  it('thinkDeep בלי מקום בתקרה: ממשיך במהיר, בלי שגיאה', async () => {
    await seed({ capCents: 100 }); await on([M1]);
    model([{ calls: [{ name: 'thinkDeep', args: {} }] }, { text: 'תשובה קצרה' }]);
    const r = await chat(M1, 'למה הרווח ירד?');
    assert.equal(r.reply, 'תשובה קצרה');
    assert.deepEqual(secReqs().map((x) => x.model), ['gemini-2.5-flash', 'gemini-2.5-flash']);
    assert.equal((await lastMsg(M1)).auto, undefined);
  });
  it('נחתך גם בפלט הגדול: הודעה שמסבירה לבקש בחלקים', async () => {
    await seed(); await on([M1]);
    model([help, { text: '', finish: 'MAX_TOKENS' }, { text: '' }]);
    const r = await chat(M1, 'תכיני קובץ pdf ענק');
    assert.equal(r.mode, 'empty'); assert.match(r.reply, /ארוכה מדי.*בחלקים/);
  });
  it('secState: ad רק כשהדגל דלוק', async () => {
    await seed(); await on([M1]);
    assert.equal((await fn('secState', M1)).r.ad, true);
    assert.equal((await fn('secState', M2)).r.ad, undefined);
  });
});
