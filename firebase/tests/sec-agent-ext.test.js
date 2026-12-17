'use strict';
// גיטי כסוכנת כללית – שלב 9 (4.12.2026): עובדים בווצאפ / במייל "כמו באפליקציה". מול אמולטור Firestore; המודל, Meta ו-Google מדומים (google-mock.js). אין שום פנייה החוצה.
// הקריטריונים (01-תוכנית.md, שלב 9): כבוי = main; עובד מזוהה – רק מה שמותר לו; כלים אסורים נדחים בזמן ריצה; מסנן יציאה; זיהוי טרי; "עצור הכל", מכסה, כפילות, קצב;
// מייל – רק מאומת ומאדם, תשובה ל-From; שום דבר לא נבלע; עלות ויומן בלי תוכן; עותק בשיחה של העובד (ch).
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GOOGLE_API_BASE = 'http://127.0.0.1:9794';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.invalid';
process.env.GOOGLE_OAUTH_REDIRECT = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secOAuthCb';
process.env.GOOGLE_CLIENT_SECRET = 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = Buffer.from('test-only-sec-google-key-32bytes').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GO = require('./google-mock');

const A = 'biz-ext';
const M1 = 'x_m1', E1 = 'x_e1', E2 = 'x_e2', SUPER = 'x_super';
const PN = '5550002', E1_WA = '972501230001', E1_PH = '0501230001', E2_WA = '972501230002', M1_WA = '972501230009';
const BOX = 'office@ext-biz.example', E1_MAIL = 'dana@ext-staff.example';
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

let env, T, S, WA, EXT, STF, SEC, GC, G;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data, merge) { await prep((d) => d.doc(p).set(data, merge ? { merge: true } : {})); }
const FEAT = { secretary: true, tasks: true, orders: true, requests: true };
const inA = (fn) => T.runInBiz({ bizId: A, prefix: 'b/' + A + '/', biz: { bizId: A, name: 'עסק ext', features: FEAT } }, () => fn(T.tdb()));

// מודל מדומה: CLS – מודל הצוות (הסיווג); XM – גיטי לערוץ החיצוני (לפי מספר הקריאה בהודעה)
let CLS = null, XM = null, XN = 0; const CALLS = [];
async function ai(o) {
  const head = o.system.split('\n')[0];
  CALLS.push({ head, system: o.system, tools: (o.tools || []).map((t) => t.name), turns: JSON.parse(JSON.stringify(o.turns)), noCalls: !!o.noCalls, timeoutMs: o.timeoutMs });
  if (head === 'SEC-CHAT-V1 STAFF') return CLS ? CLS(o) : { calls: [{ name: 'staffReply', args: { kind: 'ask' } }] };
  if (head === 'SEC-CHAT-V1 EXT') return XM ? XM(o, XN++) : { text: 'שלום, הנה התשובה.' };
  if (head === 'SEC-CHAT-V1 WA-IN' || head === 'SEC-CHAT-V1 MAIL-IN') return { calls: [{ name: 'prepareReplyDraft', args: { text: 'תודה, נחזור אליך.', cls: 'other' } }] };
  return { text: '' };
}
const ASK = () => ({ calls: [{ name: 'staffReply', args: { kind: 'ask' } }] });
const OTHER = () => ({ calls: [{ name: 'staffReply', args: { kind: 'other' } }] });
const extCalls = () => CALLS.filter((c) => c.head === 'SEC-CHAT-V1 EXT');
const clsCalls = () => CALLS.filter((c) => c.head === 'SEC-CHAT-V1 STAFF');
// תוצאות הכלים שהוחזרו למודל בקריאה האחרונה
const lastRes = () => { const c = extCalls().slice(-1)[0]; const r = c.turns.filter((t) => t.role === 'res').flatMap((t) => t.results); return r; };
let SENT = [];
const send = async (tok, pnid, to, m) => { SENT.push({ pnid, to, text: m.text }); return { wamid: 'wamid.OUT' + SENT.length }; };
let SEQ = 0;
async function wa(from, text, o) {
  const opt = o || {};
  const id = 'x' + (++SEQ) + Date.now().toString(36);
  const now = Date.now();
  await put(`b/${A}/sec_in/${id}`, Object.assign({ wamid: 'wamid.' + id, ch: 'wa', from, pnid: PN, name: '', t: now, rt: now, type: opt.type || 'text', text: opt.type === 'other' ? '' : text, own: 'sec', st: 'new', flags: [], tf: now }, opt.media ? { media: opt.media, sub: 'image' } : {}));
  await prep((d) => d.doc(`b/${A}/sec_snd/${from}`).set({ wa: from, lastIn: now, n: 1, first: now, openAt: now }, { merge: true }));
  const r = await inA(() => WA.workIn(id, { ai, send, push: async () => {}, token: 'tok', now: opt.now || now, media: async () => ({ buf: JPG, mime: 'image/jpeg' }) }));
  return { id, r, x: await get(`b/${A}/sec_in/${id}`) };
}

async function seed(o) {
  const opt = o || {};
  for (let i = 0; ; i++) { try { await env.clearFirestore(); break; } catch (e) { if (i >= 5 || !/ABORTED|lock timeout/i.test(String(e && e.message))) throw e; await new Promise((r) => setTimeout(r, 800)); } }
  GO.reset(); CLS = null; XM = null; XN = 0; CALLS.length = 0; SENT = [];
  const now = Date.now();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק ext', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: FEAT });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: 'm1@ext-owner.example', phone: '0501230009' });
    b.set(d.doc(`b/${A}/staff/${M1}`), { name: 'המנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דנה', email: E1_MAIL, phone: E1_PH, role: 'employee', active: true, perms: Object.assign({ expW: true }, opt.perms || {}) });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רון', phone: '0501230002', role: 'employee', active: true });
    for (const [u, role] of [[M1, 'admin'], [E1, 'worker'], [E2, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const main = { mode: 'all', mainUid: '', emp: true, pay: { [M1]: true }, mirror: true, mgr: { [M1]: { cv: SEC.CONSENT_VER, ca: 1, nm: 'גיטי', ad: 'f' } }, idn: { nm: 'גיטי', of: 'נתי' } };
    if (opt.stf !== false) main.stf = true;
    if (opt.agent !== false) main.agentUids = [M1, E1, E2];
    if (opt.consent !== false) main.stc = { [E1]: { cv: STF.CONSENT_VER, ca: 1 }, [E2]: { cv: STF.CONSENT_VER, ca: 1 } };
    b.set(d.doc(`b/${A}/sec_cfg/main`), main);
    b.set(d.doc(`b/${A}/sec_cfg/wa`), { pnid: PN, num: '97230000000', mgr: {} });
    b.set(d.doc(`b/${A}/sec_cfg/mail_rep`), { cap: 0 });
    b.set(d.doc(`b/${A}/sec_cfg/mail_auto`), { on: false, init: 1 });
    // כסף בעסק – פתוח למנהל (שכר במראה, מתג השכר דלוק למנהל): לעובד בערוץ חיצוני – לעולם לא
    b.set(d.doc(`b/${A}/sec_mirror/pay`), { data: JSON.stringify({ '2026-11': [['דנה', 5000]] }), at: now, by: M1 });
    b.set(d.doc(`b/${A}/sec_mirror/fin`), { data: JSON.stringify({ v: 1, at: now, months: { '2026-11': { inc: 1000, exp: 400, own: 0, cats: [] } } }), at: now, by: M1, devAt: now });
    b.set(d.doc(`b/${A}/tasks/t1`), { ow: E1, owner: M1, cr: now - 3600e3, txt: 'לסדר את המדפים', st: 'open' });
    b.set(d.doc(`b/${A}/tasks/t2`), { ow: E2, owner: M1, cr: now - 3600e3, txt: 'משימה של רון', st: 'open' });
    for (let i = 0; i < 3; i++) b.set(d.doc(`b/${A}/ord/o${i}`), { no: i + 1, src: 'staff', br: '', total: 1234 + i, status: 'done', at: now - (i + 1) * 3600e3, by: E1 });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv(); await GO.start();
  require('../functions/index.js');
  T = require('../functions/lib/tenant.js'); S = require('../functions/lib/sec-staff.js');
  WA = require('../functions/secretary-wa.js')._core; EXT = require('../functions/lib/sec-agent-ext.js');
  STF = require('../functions/lib/sec-agent-staff.js'); SEC = require('../functions/secretary.js')._core;
  GC = require('../functions/secretary-google.js')._core; G = require('../functions/lib/sec-google.js');
});
after(async () => { await GO.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('קריטריון 1: כבוי = main', () => {
  for (const [name, o, from] of [['המתג "גיטי לעובדים" כבוי', { stf: false }, E1_WA], ['הדגל agent כבוי', { agent: false }, E1_WA], ['העובד לא אישר תנאים', { consent: false }, E1_WA], ['מנהל', {}, M1_WA]]) {
    it(name + ' – ההנחיה והכלים של main, ask לא קיים (= other → טיוטה רגילה), בלי מודל חיצוני ובלי שליחה', async () => {
      await seed(o);
      CLS = ASK;
      const { r, id } = await wa(from, 'מה המשימות שלי היום?');
      const c = clsCalls()[0];
      assert.equal(c.system, S.SYS, 'אותה הנחיה בדיוק'); assert.deepEqual(c.tools, ['staffReply']);
      assert.equal(extCalls().length, 0); assert.equal(SENT.length, 0);
      assert.equal(r.staff, undefined); assert.equal(r.draft, id, 'הזרימה הקיימת – טיוטה לאישור');
      assert.equal((await coll(`b/${A}/sec_chat/${E1}/m`)).length, 0);
    });
  }
  it('עובד לא פעיל – לא מזוהה בכלל (כמו main)', async () => {
    await seed();
    await put(`b/${A}/staff/${E1}`, { active: false }, true);
    const { r } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(clsCalls().length, 0); assert.equal(r.staff, undefined);
  });
});

describe('קריטריון 2: עובד מזוהה – רק מה שמותר לו', () => {
  beforeEach(() => seed());
  it('משימות שלו – נשלח פעם אחת עם הפתיחה ושורת ההסבר; רק המשימות שלו; עותק בשיחה שלו עם ch; בהודעה השנייה – בלי שורת ההסבר', async () => {
    CLS = ASK;
    XM = (o, n) => (n === 0 ? { calls: [{ name: 'queryData', args: { dataset: 'tasks' } }] } : { text: 'יש לך משימה אחת: לסדר את המדפים.' });
    const { r, x } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(r.staff, 'ext'); assert.equal(r.sent, true); assert.equal(x.st, 'replied');
    assert.equal(clsCalls()[0].system, S.SYS_W); assert.deepEqual(clsCalls()[0].turns.length, 1);
    const rows = lastRes()[0].data.rows;
    assert.deepEqual(rows.map((t) => t.task), ['לסדר את המדפים'], 'לא של עובד אחר');
    assert.equal(SENT.length, 1); assert.equal(SENT[0].to, E1_WA);
    assert.ok(SENT[0].text.startsWith('היי, כאן גיטי, המזכירה של נתי\n\nיש לך משימה אחת')); assert.ok(!SENT[0].text.includes(EXT.NOTE), 'החלטה 31: בלי שורת הסבר');
    const L = (await coll(`b/${A}/sec_chat/${E1}/m`)).sort((a, b) => a.t - b.t);
    assert.deepEqual(L.map((m) => [m.role, m.ch, m.jt3]), [['u', 'wa', undefined], ['a', 'wa', undefined]], 'החלטה 31: בלי jt3 – אין חסימת זיכרון/פעולות');
    assert.match(L[1].text, /^נשלח בווצאפ:\nיש לך משימה אחת/);
    assert.deepEqual(L[1].tl, ['queryData:tasks'], 'זיכרון משותף, שלב 2: העותק כולל את הכלים שהופעלו (queryData עם המקור), בלי תוכן'); assert.equal(L[0].tl, undefined);
    XN = 0;
    await wa(E1_WA, 'ומה עוד?');
    assert.equal(SENT.length, 2); assert.ok(!SENT[1].text.includes(EXT.NOTE), 'שורת ההסבר – רק בפעם הראשונה בערוץ');
  });
  it('הזמנות: בלי הרשאת ord – הכלי לא מוצע ונדחה; עם ord – נשלח, בלי סכומים', async () => {
    CLS = ASK;
    XM = (o, n) => (n === 0 ? { calls: [{ name: 'getOrders', args: {} }, { name: 'queryData', args: { dataset: 'orders' } }] } : { text: 'היו 3 הזמנות.' });
    await wa(E1_WA, 'כמה הזמנות היו השבוע?');
    assert.ok(!extCalls()[0].tools.includes('getOrders'));
    assert.deepEqual(lastRes().map((x) => x.data.error), ['not-available', 'not-available']);
    await seed({ perms: { ord: true } });
    CLS = ASK; XN = 0;
    XM = (o, n) => (n === 0 ? { calls: [{ name: 'getOrders', args: {} }, { name: 'queryData', args: { dataset: 'orders' } }, { name: 'queryData', args: { dataset: 'orders', metrics: [{ op: 'sum', field: 'total' }] } }] } : { text: 'היו 3 הזמנות.' });
    const { r } = await wa(E1_WA, 'כמה הזמנות היו השבוע?');
    assert.ok(extCalls()[0].tools.includes('getOrders')); assert.equal(r.sent, true);
    const [go, qd, qs] = lastRes();
    assert.equal(go.data.count, 3); assert.equal(go.data.total, undefined); assert.equal(go.data.average, undefined);
    assert.equal(qd.data.rows.length, 3); assert.ok(qd.data.rows.every((x) => x.total === undefined && x.paid === undefined));
    assert.equal(qs.data.error, 'not-available', 'סכום על שדה כסף – נדחה');
    assert.ok(!JSON.stringify(lastRes()).includes('1234'), 'שום סכום לא הגיע למודל');
  });
  it('עובד אחר עם הרשאות אחרות – לפי הרשומה שלו (רון: בלי משימות של דנה)', async () => {
    CLS = ASK;
    XM = (o, n) => (n === 0 ? { calls: [{ name: 'queryData', args: { dataset: 'tasks' } }] } : { text: 'יש לך משימה אחת.' });
    await wa(E2_WA, 'מה המשימות שלי?');
    assert.deepEqual(lastRes()[0].data.rows.map((t) => t.task), ['משימה של רון']);
  });
});

describe('קריטריון 3: כלים אסורים נדחים בזמן ריצה (גם כשהם פתוחים למנהל)', () => {
  it('שכר, כספים, queryData על fin, חיפוש, דף, מסמך, זיכרון, משימה ברקע, פעולה – not-available, ולא נוצר כלום', async () => {
    await seed({ perms: { ord: true, sal: true, incR: true, expR: true, rep: true } });
    CLS = ASK;
    const bad = [['getPayroll', {}], ['getMonthSummary', {}], ['queryData', { dataset: 'months' }], ['queryData', { dataset: 'payroll' }], ['webSearch', { q: 'x' }], ['readPage', { url: 'https://example.com' }],
      ['makeDocument', { kind: 'pdf', title: 'x' }], ['proposeMemory', { text: 'x' }], ['proposeJob', { goal: 'x' }], ['proposeAppAction', { id: 'exp' }], ['loanCalc', { amount: 1000 }]];
    // סבב 1: שלוש קריאות אסורות; סבב 2: עוד אחת (סה"כ 3 – התקרה); סבב 3: בלי כלים
    XM = (o, n) => (o.noCalls ? { text: 'אין לי גישה לזה.' } : n === 0 ? { calls: bad.slice(0, 2).map(([name, args]) => ({ name, args })) } : { calls: bad.slice(2, 5).map(([name, args]) => ({ name, args })) });
    const { r } = await wa(E1_WA, 'כמה אני מרוויחה החודש?');
    assert.equal(r.sent, true, 'הסירוב נשלח');
    const tools = extCalls()[0].tools;
    for (const [n] of bad) if (n !== 'queryData') assert.ok(!tools.includes(n), n + ' לא מוצע');
    const res = lastRes();
    assert.equal(res.length, 3, 'עד 3 קריאות לכלים בסך הכול (בסבב השני רק אחת נלקחה)');
    assert.deepEqual(res.map((x) => x.name), ['getPayroll', 'getMonthSummary', 'queryData']);
    assert.ok(res.every((x) => x.data.error === 'not-available'), JSON.stringify(res));
    assert.equal(extCalls().length, 3); assert.equal(extCalls()[2].noCalls, true, 'עד 3 סבבים; האחרון בלי כלים');
    // שאר הכלים – ישירות דרך runExt (אותה בדיקה חוזרת)
    const el = await inA((db) => EXT.eligible(db, { ch: 'wa', addr: E1_WA, who: { uid: E1, role: 'worker' }, ext: true }, null, null));
    assert.equal(el, null, 'בלי sec_cfg – לא זכאי');
    const cfg = await get(`b/${A}/sec_cfg/main`);
    const el2 = await inA((db) => EXT.eligible(db, { ch: 'wa', addr: E1_WA, who: { uid: E1, role: 'worker' }, ext: true }, cfg, { features: FEAT }));
    const names = EXT.toolsExt(el2.stf);
    for (const [n, a] of bad) assert.equal((await inA(() => EXT.runExt(n, a, { now: Date.now(), staff: el2.stf, agent: true, feat: FEAT, uid: E1 }, names))).error, 'not-available', n);
    for (const c of ['sec_mem', 'sec_job', 'sec_actq', 'sec_att']) assert.equal((await coll(`b/${A}/${c}`)).length, 0, c);
  });
});

describe('קריטריון 4: מסנן יציאה', () => {
  beforeEach(() => seed());
  for (const [name, txt] of [['₪', 'השכר שלך 5,000 ₪'], ['ש"ח', 'עלות 20 ש"ח'], ['קישור', 'ראי כאן https://evil.example/x'], ['קישור בלי פרוטוקול', 'ראי bit.ly/abc'], ['טלפון', 'תתקשרי ל-050-1234567'], ['מייל', 'כתבי ל-boss@x.example']]) {
    it(name + ' – לא נשלח, ההודעה ממשיכה בזרימה הקיימת (טיוטה), בלי עותק בשיחה', async () => {
      CLS = ASK; XM = () => ({ text: txt });
      const { r, id } = await wa(E1_WA, 'שאלה');
      assert.equal(SENT.length, 0); assert.equal(r.draft, id);
      assert.equal((await coll(`b/${A}/sec_chat/${E1}/m`)).length, 0);
      const lg = (await coll(`b/${A}/sec_log`)).find((l) => l.act === 'extNo');
      assert.equal(lg.note, 'blocked');
    });
  }
});

describe('קריטריון 5: זיהוי טרי', () => {
  beforeEach(() => seed());
  it('טלפון שהשתנה בכרטיס – הישן לא מזוהה; מייל/טלפון בכרטיס שונה מהשולח – לא זכאי; עובד מושבת – לא זכאי', async () => {
    CLS = ASK;
    await put(`b/${A}/staff/${E1}`, { phone: '0529998877' }, true);
    const { r } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(r.staff, undefined); assert.equal(extCalls().length, 0);
    const cfg = await get(`b/${A}/sec_cfg/main`);
    const m = { ch: 'wa', addr: E1_WA, who: { uid: E1, role: 'worker' }, ext: true };
    assert.equal(await inA((db) => EXT.eligible(db, m, cfg, { features: FEAT })), null, 'הטלפון בכרטיס כבר לא של השולח');
    await put(`b/${A}/staff/${E1}`, { phone: E1_PH, active: false }, true);
    assert.equal(await inA((db) => EXT.eligible(db, m, cfg, { features: FEAT })), null, 'מושבת');
    await put(`b/${A}/staff/${E1}`, { active: true }, true);
    assert.ok(await inA((db) => EXT.eligible(db, m, cfg, { features: FEAT })));
    assert.equal(await inA((db) => EXT.eligible(db, Object.assign({}, m, { ext: undefined }), cfg, { features: FEAT })), null, 'בלי ext מהערוץ – לא');
    assert.equal(await inA((db) => EXT.eligible(db, Object.assign({}, m, { who: { uid: M1, role: 'admin' } }), cfg, { features: FEAT })), null, 'מנהל – לא');
  });
  it('שולח בלי מספר טלפון (שם משתמש) – לא מזוהה', async () => {
    CLS = ASK;
    const { r } = await wa('dana_user', 'מה המשימות שלי?');
    assert.equal(r.staff, undefined); assert.equal(clsCalls().length, 0);
  });
});

describe('קריטריון 6: "עצור הכל", מכסה, כפילות, קצב', () => {
  beforeEach(() => seed());
  it('"עצור הכל" – אין מודל חיצוני ואין שליחה; טיוטה רגילה', async () => {
    await put(`b/${A}/sec_cfg/wa`, { stop: { on: true } }, true);
    CLS = ASK;
    const { r, id } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(extCalls().length, 0); assert.equal(SENT.length, 0); assert.equal(r.draft, id);
  });
  it('מכסת היוצאים מלאה – לא נשלח, טיוטה רגילה', async () => {
    await put(`b/${A}/sec_cfg/wa_use`, { od: SEC.dayKey(Date.now()), odn: 100000 });
    CLS = ASK;
    const { r, id } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(SENT.length, 0); assert.equal(r.draft, id);
    assert.equal((await coll(`b/${A}/sec_chat/${E1}/m`)).length, 0);
  });
  it('אותה הודעה פעמיים (בתוך 10 דקות) – שליחה אחת; עיבוד חוזר של אותה הודעה – לא שולח שוב', async () => {
    CLS = ASK;
    const a = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(a.r.sent, true);
    const n0 = extCalls().length;
    const b = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(SENT.length, 1); assert.equal(extCalls().length, n0, 'בלי מודל'); assert.equal(b.r.draft, b.id);
    await put(`b/${A}/sec_in/${a.id}`, { st: 'new' }, true);
    await inA(() => WA.workIn(a.id, { ai, send, push: async () => {}, token: 'tok', now: Date.now() }));
    assert.equal(SENT.length, 1, 'פעם אחת להודעה');
  });
  it('תיקון סבב 1: שתי הודעות זהות שמעובדות במקביל – שליחה אחת (תפיסה בטרנזקציה לפני השליחה)', async () => {
    CLS = ASK;
    const [a, b] = await Promise.all([wa(E1_WA, 'מה המשימות שלי?'), wa(E1_WA, 'מה המשימות שלי?')]);
    assert.equal(SENT.length, 1, JSON.stringify([a.r, b.r]));
    assert.equal([a, b].filter((x) => x.r.staff === 'ext').length, 1);
    const st = (await coll(`b/${A}/sec_stq`))[0];
    assert.ok(st.xh && st.xp === undefined && st.xpt === undefined, 'התפיסה שוחררה אחרי השליחה');
  });
  it('ההודעה ה-31 בשעה (אותו מונה כמו באפליקציה) – אין מודל חיצוני, הזרימה הקיימת', async () => {
    const now = Date.now();
    await put(`b/${A}/sec_cfg/use`, { r: { [E1]: { h: SEC.hourKey(now), n: 30, d: SEC.dayKey(now), dn: 30 } } });
    CLS = ASK;
    const { r, id } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(extCalls().length, 0); assert.equal(r.draft, id);
    assert.equal((await coll(`b/${A}/sec_log`)).find((l) => l.act === 'extNo').note, 'rate');
  });
});

describe('קריטריון 7 + 10: מייל', () => {
  beforeEach(() => seed());
  const confirmTok = (res) => { const m = /name="tok" value="([A-Za-z0-9_-]{43})"/.exec(res.body || ''); return m ? m[1] : ''; };
  function fakeRes() { return { code: 0, headers: {}, body: '', status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = b; return this; } }; }
  async function connect() {
    const r = await GC.call.secGoogle({ auth: { uid: M1, token: { email: M1 + '@x.invalid' } }, data: { op: 'connect', kind: 'mail' } });
    const u = new URL(r.url);
    const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope'), email: BOX });
    const res = fakeRes(); await GC.handleCb({ method: 'GET', query: { state: u.searchParams.get('state'), code }, originalUrl: '/secOAuthCb' }, res);
    const res2 = fakeRes(); await GC.handleCb({ method: 'POST', body: { tok: confirmTok(res), ok: '1' }, originalUrl: '/secOAuthCb' }, res2);
  }
  async function mail(o) {
    const dom = G.addrOf(o.from).split('@')[1];
    const hd = (o.headers || []).concat(o.noAuth ? [] : [{ name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@' + dom + '; dmarc=pass (p=NONE) header.from=' + dom }]);
    GO.addMail(BOX, Object.assign({ subject: 'שאלה', text: 'x' }, o, { headers: hd }));
    process.env.SEC_MAIL_TEST_NOQUEUE = '1';
    try { await GC.mailHook(GO.note(BOX)); } finally { delete process.env.SEC_MAIL_TEST_NOQUEUE; }
    const L = (await coll(`b/${A}/sec_in`)).filter((m) => m.ch === 'mail' && m.subj === (o.subject || 'שאלה'));
    return L.sort((a, b) => b.rt - a.rt)[0];
  }
  const plain = (raw) => { const i = raw.indexOf('Content-Type: text/plain'); const b = raw.slice(i).split('\r\n\r\n')[1] || ''; return Buffer.from(b.split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8').replace(/^\u200f/, ''); }; // 13.12.2026: מייל מהמזכירה – HTML מימין לשמאל (multipart), החלק הטקסטואלי מתחיל ב-RLM
  const body = (i) => plain(GO.state.sent[i].raw);
  it('מייל מאומת מהעובד, Reply-To אחר – התשובה ל-From באותו שרשור; עותק בשיחה עם ch:mail', async () => {
    await connect();
    CLS = ASK; XM = () => ({ text: 'המשמרת הבאה שלך מחר.' });
    const x = await mail({ from: 'Dana <' + E1_MAIL + '>', subject: 'משמרת', text: 'מתי המשמרת הבאה שלי?', headers: [{ name: 'Reply-To', value: 'other@evil.example' }] });
    const r = await inA(() => GC.mailWork(A, x.id, { ai, now: Date.now() }));
    assert.equal(r.staff, 'ext'); assert.equal(r.aw, 'auto');
    assert.equal(GO.state.sent.length, 1);
    assert.match(GO.state.sent[0].raw, new RegExp('To: ' + E1_MAIL.replace('.', '\\.')));
    assert.ok(!/other@evil/.test(GO.state.sent[0].raw));
    assert.ok(body(0).replace(/\r\n/g, '\n').startsWith(S.HELLO + '\n\nהמשמרת הבאה שלך מחר.'), JSON.stringify(body(0)));
    const L = await coll(`b/${A}/sec_chat/${E1}/m`);
    assert.deepEqual(L.map((m) => m.ch), ['mail', 'mail']);
  });
  it('תיקון סבב 1: מועד הסיום של המייל (dl) – גיטי נעצרת בזמן, ונוצרת טיוטה רגילה למנהל', async () => {
    await connect();
    await put(`b/${A}/sec_cfg/mail_rep`, { cap: 10 });
    const t0 = GC.MW_T.ai, r0 = EXT.RES.draft;
    GC.MW_T.ai = 15000; EXT.RES.draft = 6000; // נשארים עד 9 שניות לגיטי, ו-6 לטיוטה
    try {
      CLS = ASK;
      XM = async (o, n) => { await new Promise((res) => setTimeout(res, 4000)); return n === 0 ? { calls: [{ name: 'queryData', args: { dataset: 'tasks' } }] } : { text: 'לא אמור להישלח.' }; };
      const x = await mail({ from: E1_MAIL, subject: 'איטי', text: 'מה המשימות שלי?' });
      const r = await inA(() => GC.mailWork(A, x.id, { ai, now: Date.now() }));
      assert.equal(extCalls().length, 1, 'סבב שני לא התחיל – לא נשאר זמן');
      assert.ok(extCalls()[0].timeoutMs <= 7000, 'זמן הקריאה מוגבל לפי dl: ' + extCalls()[0].timeoutMs);
      assert.equal(GO.state.sent.length, 0); assert.notEqual(r.aw, 'err', JSON.stringify(r));
      assert.equal(r.staff, undefined);
      const d = await get(`b/${A}/sec_draft/${x.id}`);
      assert.ok(d, 'טיוטה רגילה למנהל: ' + JSON.stringify(r));
      assert.equal((await coll(`b/${A}/sec_log`)).find((l) => l.act === 'extNo').note, 'time');
      // בלי זמן בכלל – יציאה לפני המונה ולפני המודל
      GC.MW_T.ai = 7000; CALLS.length = 0; XN = 0;
      const y = await mail({ from: E1_MAIL, subject: 'בלי זמן', text: 'ומה מחר?' });
      await inA(() => GC.mailWork(A, y.id, { ai, now: Date.now() }));
      assert.equal(extCalls().length, 0); assert.ok(await get(`b/${A}/sec_draft/${y.id}`), 'טיוטה רגילה');
    } finally { GC.MW_T.ai = t0; EXT.RES.draft = r0; }
  });
  for (const [name, o] of [['auth שקרי', { noAuth: true }], ['מענה אוטומטי', { headers: [{ name: 'Auto-Submitted', value: 'auto-replied' }] }], ['רשימת תפוצה', { headers: [{ name: 'List-Unsubscribe', value: '<mailto:u@x.example>' }] }]]) {
    it(name + ' – לא מטופל בערוץ החיצוני', async () => {
      await connect();
      CLS = ASK;
      const x = await mail(Object.assign({ from: E1_MAIL, subject: name, text: 'מה המשימות שלי?' }, o));
      await inA(() => GC.mailWork(A, x.id, { ai, now: Date.now() }));
      assert.equal(extCalls().length, 0); assert.equal(GO.state.sent.length, 0);
    });
  }
  it('noreply – לא מטופל', async () => {
    await connect();
    await put(`b/${A}/staff/${E1}`, { email: 'noreply@ext-staff.example' }, true);
    CLS = ASK;
    const x = await mail({ from: 'noreply@ext-staff.example', subject: 'nr', text: 'מה המשימות שלי?' });
    await inA(() => GC.mailWork(A, x.id, { ai, now: Date.now() }));
    assert.equal(extCalls().length, 0); assert.equal(GO.state.sent.length, 0);
  });
});

describe('קריטריון 8: שום דבר לא נבלע', () => {
  beforeEach(() => seed());
  it('צילום – לתור החשבוניות; בקשת תכונה – appreq; "אני מאחר" – טיוטה למנהל', async () => {
    CLS = ASK;
    const c = await wa(E1_WA, '', { type: 'other', media: { id: 'm1', mime: 'image/jpeg', fn: '' } });
    assert.equal(c.r.file, true); assert.equal(extCalls().length, 0);
    CLS = () => ({ calls: [{ name: 'staffReply', args: { kind: 'feature' } }] });
    const f = await wa(E1_WA, 'אפשר להוסיף מסך חופשות?');
    assert.equal(f.r.staff, 'reqW'); assert.equal((await coll(`b/${A}/appreq`)).length, 1);
    CLS = OTHER;
    const l = await wa(E1_WA, 'אני מאחר היום בחצי שעה');
    assert.equal(l.r.draft, l.id); assert.equal((await get(`b/${A}/sec_draft/${l.id}`)).st, 'pend');
    assert.equal(extCalls().length, 0);
  });
  it('תיקון סבב 1: הסיווג טעה (ask) על דיווח – גיטי קוראת ל-passToManager: טיוטה למנהל, בלי שליחה לעובד ובלי עותק בשיחה', async () => {
    CLS = ASK;
    XM = () => ({ calls: [{ name: 'passToManager', args: { why: 'report' } }, { name: 'queryData', args: { dataset: 'tasks' } }], usage: { in: 500, out: 20 } });
    const { r, id } = await wa(E1_WA, 'אני מאחר היום, מתי המשמרת שלי?');
    assert.equal(extCalls().length, 1, 'סבב אחד – בלי להריץ את שאר הקריאות'); assert.ok(extCalls()[0].tools.includes('passToManager'));
    assert.equal(SENT.length, 0); assert.equal(r.draft, id); assert.equal((await get(`b/${A}/sec_draft/${id}`)).st, 'pend');
    assert.equal((await coll(`b/${A}/sec_chat/${E1}/m`)).length, 0);
    assert.equal((await coll(`b/${A}/sec_log`)).find((l) => l.act === 'extNo').note, 'pass');
    const su = await get(`b/${A}/sec_usage/${SEC.dayKey(Date.now()).slice(0, 7)}`);
    assert.ok(su.st[E1].mc > 0, 'העלות של הסבב נספרת גם כשמעבירים');
  });
  it('תיקון סבב 1: תשובה שהיא רק PASS (בלי כלים) – גם העברה למנהל', async () => {
    CLS = ASK; XM = () => ({ text: ' PASS ' });
    const { r, id } = await wa(E1_WA, 'אני חולה היום');
    assert.equal(SENT.length, 0); assert.equal(r.draft, id);
  });
  it('תקלה במודל החיצוני – הזרימה הקיימת, והשמירה מראש מוחזרת', async () => {
    CLS = ASK; XM = () => { throw Object.assign(new Error('timeout'), { code: 'deadline-exceeded' }); };
    const { r, id } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(r.draft, id); assert.equal(SENT.length, 0);
    const u = await get(`b/${A}/sec_cfg/use`);
    assert.equal(u.mc, 0, 'אין עלות שנשארה תקועה במונה');
  });
});

describe('קריטריון 9: עלות, יומן והקשר', () => {
  beforeEach(() => seed());
  it('עלות נרשמת (העסק + העובד); ביומן אין תוכן; ההקשר בלי היסטוריה ובלי זיכרון', async () => {
    await put(`b/${A}/sec_chat/${E1}/m/old`, { t: 1, role: 'u', text: 'הודעה ישנה מהאפליקציה – סוד' });
    await put(`b/${A}/sec_mem/${E1}`, { items: [{ id: 'a', t: 1, text: 'זיכרון אישי – סוד', k: 'u' }] });
    CLS = ASK; XM = () => ({ text: 'שלום, הנה התשובה.', usage: { in: 1000, out: 200 } });
    const { r } = await wa(E1_WA, 'שאלה עם מילה ייחודית קרפיון');
    assert.equal(r.sent, true);
    const x = extCalls()[0];
    assert.equal(x.turns.length, 1); assert.ok(!JSON.stringify(x).includes('סוד'), 'בלי היסטוריה ובלי זיכרון');
    const u = await get(`b/${A}/sec_cfg/use`);
    assert.ok(u.mc > 0, 'העלות במונה של העסק'); assert.equal(u.r[E1].n, 1, 'מונה הקצב של העובד');
    const su = await get(`b/${A}/sec_usage/${SEC.dayKey(Date.now()).slice(0, 7)}`);
    assert.equal(su.st[E1].n, 1); assert.ok(su.st[E1].mc > 0);
    const logs = await coll(`b/${A}/sec_log`);
    assert.ok(!JSON.stringify(logs).includes('קרפיון') && !JSON.stringify(logs).includes('הנה התשובה'), 'ביומן – סוג ותוצאה בלבד');
    assert.ok(logs.some((l) => l.act === 'staff' && l.note === 'ext:sent'));
  });
  it('תיקון סבב 1: הסבב הראשון הצליח עם כלי והשני נכשל – הניצול לעובד נרשם (sec_usage.st.<uid>), כמו העלות לעסק', async () => {
    CLS = ASK;
    XM = (o, n) => { if (n === 0) return { calls: [{ name: 'queryData', args: { dataset: 'tasks' } }], usage: { in: 1000, out: 200 } }; throw Object.assign(new Error('boom'), { code: 'unavailable' }); };
    const { r, id } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(r.draft, id); assert.equal(SENT.length, 0);
    const su = await get(`b/${A}/sec_usage/${SEC.dayKey(Date.now()).slice(0, 7)}`);
    assert.ok(su && su.st[E1].mc > 0, JSON.stringify(su)); assert.equal(su.st[E1].n, 1);
    assert.equal(su.st[E1].mc, (await get(`b/${A}/sec_cfg/use`)).mc, 'אותה עלות כמו במונה של העסק');
  });
  it('תקרת עלות מלאה – בלי מודל חיצוני, הזרימה הקיימת', async () => {
    await put(`b/${A}/sec_cfg/cap`, { capCents: 0 });
    CLS = ASK;
    const { r } = await wa(E1_WA, 'מה המשימות שלי?');
    assert.equal(extCalls().length, 0); assert.equal(SENT.length, 0); assert.notEqual(r.staff, 'ext');
  });
});
