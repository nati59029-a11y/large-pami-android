'use strict';
// בקשות מנהלים לעדכון האפליקציה, שלבים 0-1 (29.11.2026): secMail get עם who:true ("השולח זוהה כ") ו-secMail toReq ("העבר לבקשות לעדכון האפליקציה").
// מול אמולטור auth+firestore, בתוך התהליך (_core.call). Google – google-mock. אין שום שליחה (גם לא בפועל: toReq בשלב הזה לא שולח למנהל כלום).
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.SEC_MAIL_TEST_NOQUEUE = '1';
process.env.GOOGLE_API_BASE = 'http://127.0.0.1:9794';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.invalid';
process.env.GOOGLE_OAUTH_REDIRECT = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secOAuthCb';
process.env.GOOGLE_CLIENT_SECRET = 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = Buffer.from('test-only-sec-google-key-32bytes').toString('base64');
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GM = require('./gemini-mock');
const GO = require('./google-mock');

const A = 'biz-mr', O = 'biz-other', OFF = 'biz-off', R0 = 'largpeami';
const M1 = 'mr_m1', M2 = 'mr_m2', E1 = 'mr_e1', E2 = 'mr_e2', MO = 'mr_mo', RM = 'mr_root';
const BOX_A = 'office@mr-biz.example', BOX_R = 'office@root-biz.example';
const MGR_MAIL = 'boss@mr-mgr.example', WRK_MAIL = 'dana@mr-staff.example', OTHER_MAIL = 'a025798781@gmail.com';
let env, CORE, S;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data, { merge: true })); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function call(fn, uid, data) {
  try { return { ok: true, r: await CORE.call[fn](req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
const sm = (uid, data) => call('secMail', uid, data);
function fakeRes() { return { code: 0, headers: {}, body: '', headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = b; this.headersSent = true; return this; } }; }
async function connect(uid, email) {
  const r = await call('secGoogle', uid, { op: 'connect', kind: 'mail' });
  assert.ok(r.ok, 'connect: ' + (r.reason || r.msg));
  const u = new URL(r.r.url);
  const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope'), email });
  const res = fakeRes();
  await CORE.handleCb({ method: 'GET', query: { state: u.searchParams.get('state'), code }, originalUrl: '/secOAuthCb' }, res);
  const tok = (/name="tok" value="([A-Za-z0-9_-]{43})"/.exec(res.body || '') || [])[1];
  assert.ok(tok, 'דף אישור');
  const r2 = fakeRes();
  await CORE.handleCb({ method: 'POST', body: { tok, ok: '1' }, originalUrl: '/secOAuthCb' }, r2);
  assert.equal(r2.code, 200, r2.body);
}
// מייל נכנס דרך הקליטה הרגילה (mailHook); pre = '' (לארג' פעמי, בשורש) או 'b/<biz>/'
async function mail(o) {
  const pre = o.pre === undefined ? `b/${A}/` : o.pre, box = o.box || BOX_A;
  const before = new Set((await coll(pre + 'sec_in')).map((x) => x.id));
  GO.addMail(box, { from: o.from, subject: o.subject || 'בקשה', text: o.text || 'האם ניתן להוסיף הדפסה בגודל A3 לפריטים, ומה המחיר/התנאים לכך?' });
  await CORE.mailHook(GO.note(box));
  const x = (await coll(pre + 'sec_in')).find((v) => !before.has(v.id));
  assert.ok(x, 'המייל נקלט');
  const fix = Object.assign({ auth: o.auth !== false }, o.st ? { st: o.st } : {});
  await put(pre + 'sec_in/' + x.id, fix);
  return Object.assign(x, fix);
}

async function seed() {
  for (let i = 0; ; i++) { try { await env.clearFirestore(); break; } catch (e) { if (i >= 5 || !/ABORTED|lock timeout/i.test(String(e && e.message))) throw e; await new Promise((r) => setTimeout(r, 800)); } }
  GO.reset(); GM.reset(); GM.state.sec = null;
  const ver = require('../functions/secretary.js')._core.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    for (const [biz, st] of [[A, 'active'], [O, 'active'], [OFF, 'suspended']]) b.set(d.doc('b/' + biz), { name: biz === O ? 'דפוס אחר' : biz === A ? 'עסק בדיקה' : 'עסק מושהה', status: st, dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { secretary: true, requests: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: 'm1@mr-owner.example' });
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: MGR_MAIL });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דנה', email: WRK_MAIL, role: 'employee', active: true });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רון', email: 'ron@mr-staff.example', role: 'employee', active: false });
    b.set(d.doc(`b/${O}/admins/${MO}`), { email: OTHER_MAIL });
    b.set(d.doc(`b/${OFF}/admins/zz_off`), { email: 'off@mr-off.example' });
    for (const [u, biz, role] of [[M1, A, 'admin'], [M2, A, 'admin'], [E1, A, 'worker'], [MO, O, 'admin']]) b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: true, pay: {}, mgr: { [M1]: { cv: ver, ca: 1, nm: 'רותי', ad: 'f' } } });
    b.set(d.doc(`b/${A}/sec_cfg/mail_auto`), { on: false, init: 1 });
    b.set(d.doc(`b/${A}/sec_cfg/mail_rep`), { cap: 0 });
    // לארג' פעמי (בשורש)
    b.set(d.doc('admins/' + RM), { email: 'nati@root-owner.example' });
    b.set(d.doc('users/' + RM), { bizId: R0, role: 'admin', active: true, bizStatus: 'active', email: RM + '@x.invalid', createdAt: 1 });
    b.set(d.doc('sec_cfg/main'), { mode: 'all', mainUid: '', emp: true, pay: {}, mgr: { [RM]: { cv: ver, ca: 1, nm: 'נתי', ad: 'm' } } });
    b.set(d.doc('sec_cfg/mail_auto'), { on: false, init: 1 });
    b.set(d.doc('sec_cfg/mail_rep'), { cap: 0 });
    await b.commit();
  });
  await connect(M1, BOX_A);
}

before(async () => {
  env = await H.getEnv(); await GM.start(); await GO.start();
  require('../functions/index.js');
  CORE = require('../functions/secretary-google.js')._core;
  S = require('../functions/lib/sec-staff.js');
});
after(async () => { await GM.stop(); await GO.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('שלב 0: "השולח זוהה כ" (secMail get עם who:true)', () => {
  it('מנהל / עובד / עובד לא פעיל / לא רשום / לא מאומת; בלי who:true – אין שדה (כמו קודם)', async () => {
    const xm = await mail({ from: 'בוס <' + MGR_MAIL + '>' });
    const g = await sm(M1, { op: 'get', id: xm.id, who: true });
    assert.ok(g.ok, g.msg);
    assert.deepEqual(g.r.who, { role: 'admin', why: 'card', txt: S.WHY.card });
    assert.equal((await sm(M1, { op: 'get', id: xm.id })).r.who, undefined, 'בלי who:true – בלי שדה ובלי שאילתות');
    const xw = await mail({ from: WRK_MAIL });
    assert.equal((await sm(M1, { op: 'get', id: xw.id, who: true })).r.who.role, 'worker');
    const xi = await mail({ from: 'ron@mr-staff.example' });
    assert.deepEqual((await sm(M1, { op: 'get', id: xi.id, who: true })).r.who, { role: null, why: 'inactive', txt: S.WHY.inactive });
    const xn = await mail({ from: 'client@out.example' });
    assert.equal((await sm(M1, { op: 'get', id: xn.id, who: true })).r.who.why, 'none');
    const xa = await mail({ from: MGR_MAIL, auth: false });
    assert.deepEqual((await sm(M1, { op: 'get', id: xa.id, who: true })).r.who, { role: null, why: 'auth', txt: S.WHY.auth });
    // מנהל של עסק אחר – בעסק שאינו לארג' פעמי לא מזוהה (רק לארג' פעמי מקבל פניות של מנהלים מכל העסקים)
    const xo = await mail({ from: OTHER_MAIL });
    assert.equal((await sm(M1, { op: 'get', id: xo.id, who: true })).r.who.why, 'none');
  });
  it('whoWhy בלארג\' פעמי: מנהל של עסק אחר פעיל מזוהה עם שם העסק; עסק מושהה / שני עסקים עם אנשים שונים – לא', async () => {
    const { getFirestore } = require(require.resolve('firebase-admin/firestore', { paths: [require('path').join(__dirname, '../functions')] }));
    const db = getFirestore();
    const x = { from: OTHER_MAIL, auth: true, st: 'done', flags: [] };
    const w = await S.whoWhy(db, x, { bizId: R0, boxes: [BOX_R] });
    assert.deepEqual([w.role, w.why, w.uid, w.biz, w.bizName], ['admin', 'other', MO, O, 'דפוס אחר']);
    assert.ok(w.txt.includes('דפוס אחר'));
    assert.equal((await S.whoWhy(db, x, { bizId: '', boxes: [] })).why, 'other', 'בלי עסק בהקשר = לארג\' פעמי');
    assert.equal((await S.whoWhy(db, { from: 'off@mr-off.example', auth: true }, { bizId: R0 })).why, 'none', 'עסק מושהה – לא');
    await put(`b/${A}/admins/other_dup`, { email: OTHER_MAIL });
    assert.equal((await S.whoWhy(db, x, { bizId: R0 })).why, 'multi', 'אותה כתובת אצל שני אנשים שונים – לא מזוהה');
    // מנהל של לארג' פעמי עצמו (בשורש) – כרטיס רגיל
    assert.equal((await S.whoWhy(db, { from: 'nati@root-owner.example', auth: true }, { bizId: R0 })).why, 'card');
    // כתובת התיבה
    assert.equal((await S.whoWhy(db, { from: BOX_R, auth: true }, { bizId: R0, boxes: [BOX_R] })).why, 'self');
  });
});

describe('שלב 1: secMail toReq ("העבר לבקשות לעדכון האפליקציה")', () => {
  it('מנהל מזוהה: רשומה אחת ב-appreq (src:mgr, ms:clar) ואחת ב-sec_mrq (clar); המייל טופל; לחיצה כפולה – בלי כפילות; בלי שום שליחה', async () => {
    const x = await mail({ from: 'בוס <' + MGR_MAIL + '>', subject: 'הדפסה A3' });
    await put(`b/${A}/sec_draft/${x.id}`, { in: x.id, ch: 'mail', st: 'pend', text: 'טיוטה', to: MGR_MAIL, t: 1 });
    const sent0 = GO.state && GO.state.sent ? GO.state.sent.length : 0;
    // שלב 2: toReq פותח את שיחת הבירור – השאלה הראשונה נשלחת באותו שרשור (מודל מדומה)
    GM.state.sec = (body) => (JSON.stringify(body).includes('SEC-CHAT-V1 MRQ-CLAR') ? { calls: [{ name: 'mrqTurn', args: { rel: true, typ: 'feat', done: false, reply: 'באיזה מסך תרצה את זה?' } }] } : null);
    const r = await sm(M1, { op: 'toReq', id: x.id });
    assert.ok(r.ok, r.msg);
    assert.equal(r.r.sent, true);
    const rid = r.r.id;
    assert.match(rid, /^m[0-9a-f]{32}$/);
    const ars = await coll(`b/${A}/appreq`);
    assert.equal(ars.length, 1);
    const a = ars[0];
    assert.equal(a.id, rid);
    assert.deepEqual([a.uid, a.st, a.src, a.ms, a.mr, a.ttl, a.np], [M2, 'new', 'mgr', 'clar', rid, 'בקשה ממנהל', 0]); assert.ok(!JSON.stringify(a).includes('A3'), 'appreq בלי נושא');
    assert.ok(!a.txt.includes('A3 לפריטים'), 'ב-appreq (גלוי לצוות) – רק כותרת, בלי תוכן המייל');
    const mq = await get(`b/${A}/sec_mrq/${rid}`);
    assert.deepEqual([mq.st, mq.ph, mq.v, mq.ch, mq.to, mq.uid, mq.in0, mq.sent, mq.thr, mq.rounds.clar], ['clar', 'clar', 2, 'mail', MGR_MAIL, M2, x.id, 'sent', x.thr, 1]);
    const m0 = (await coll(`b/${A}/sec_mrq/${rid}/m`)).sort((a, b) => a.t - b.t);
    assert.equal(m0.length, 2); assert.equal(m0[0].r, 'm'); assert.ok(m0[0].text.includes('A3 לפריטים')); assert.equal(m0[1].r, 'g');
    const xin = await get(`b/${A}/sec_in/${x.id}`);
    assert.equal(xin.hd, true); assert.equal(xin.mr, rid);
    const dr = await get(`b/${A}/sec_draft/${x.id}`); // שלב 2: הטיוטה הממתינה בוטלה, ובמקומה נרשמה השאלה הראשונה של גיטי (נשלחה לבד)
    assert.deepEqual([dr.st, dr.src, dr.sentBy], ['sent', 'staff', 'auto']); assert.notEqual(dr.text, 'טיוטה');
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'toReq' && l.tgt === x.id));
    const again = await sm(M1, { op: 'toReq', id: x.id });
    assert.ok(again.ok); assert.equal(again.r.already, true); assert.equal(again.r.id, rid);
    assert.equal((await coll(`b/${A}/appreq`)).length, 1); assert.equal((await coll(`b/${A}/sec_mrq`)).length, 1);
    assert.equal(GO.state.sent.length, sent0 + 1, 'שאלה ראשונה אחת בלבד (גם אחרי לחיצה כפולה)');
    assert.equal(GO.state.sent[sent0].threadId, x.thr); assert.match(GO.state.sent[sent0].raw, new RegExp('To: ' + MGR_MAIL.replace(/\./g, '\\.')));
    // הבקשה כבר "נשלחה למפתח" (fw) – "שלח למפתח האפליקציה" הישן לא יוצר פריט כפול בתור
    const f = await require('../functions/secretary-appq.js')._core.call(req(M1, { op: 'fwd', id: rid }));
    assert.equal(f.dup, true);
    // שלב 4: בתור של בעל העסק רק פריט המראה של שיחת הבירור (k:'mr', מזהה קבוע) – לא פריט "בקשה" נוסף
    const q = await coll('sec_appq');
    assert.deepEqual(q.map((v) => [v.id, v.k, v.mr, v.mrSt]), [['mr_' + A + '_' + rid, 'mr', rid, 'clar']]);
  });
  it('תיקון בודק (ליקוי 2): מנהל של עסק אחר שכותב ללארג\' פעמי – ב-appreq (גלוי לכל העובדים) בלי שמו, שם העסק שלו והנושא; הפרטים רק ב-sec_mrq', async () => {
    await put('b/' + R0, { name: 'לארג\' פעמי', status: 'active', dataRoot: 'legacy', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { secretary: true, requests: true } });
    await connect(RM, BOX_R);
    GM.state.sec = () => ({ calls: [{ name: 'mrqTurn', args: { rel: true, typ: 'feat', done: false, reply: 'באיזה מסך?' } }] });
    const x = await mail({ pre: '', box: BOX_R, from: 'משה כהן <' + OTHER_MAIL + '>', subject: 'הדפסה A3 לדפוס אחר' });
    const r = await sm(RM, { op: 'toReq', id: x.id });
    assert.ok(r.ok, r.msg);
    const a = await get('appreq/' + r.r.id);
    const pub = JSON.stringify(a);
    for (const w of ['משה', 'דפוס אחר', 'הדפסה A3', OTHER_MAIL]) assert.ok(!pub.includes(w), 'ב-appreq בלי: ' + w);
    assert.ok(a.ttl === 'בקשה ממנהל'); assert.deepEqual([a.by, a.ttl, a.src, a.uid], ['מנהל', 'בקשה ממנהל', 'mgr', MO]);
    const mq = await get('sec_mrq/' + r.r.id);
    assert.deepEqual([mq.ob, mq.obName, mq.subj, mq.to], [O, 'דפוס אחר', 'הדפסה A3 לדפוס אחר', OTHER_MAIL]);
  });
  it('עובד → not-mgr; לא רשום → not-mgr; לא מאומת → not-auth; חשוד → sus; בלי שום רשומה', async () => {
    const xw = await mail({ from: WRK_MAIL });
    const rw = await sm(M1, { op: 'toReq', id: xw.id });
    assert.equal(rw.reason, 'not-mgr'); assert.match(rw.msg, /כרטיס עובד/);
    const xn = await mail({ from: 'client@out.example' });
    const rn = await sm(M1, { op: 'toReq', id: xn.id });
    assert.equal(rn.reason, 'not-mgr'); assert.ok(rn.msg.includes(S.WHY.none));
    assert.equal((await sm(M1, { op: 'toReq', id: (await mail({ from: MGR_MAIL, auth: false })).id })).reason, 'not-auth');
    assert.equal((await sm(M1, { op: 'toReq', id: (await mail({ from: MGR_MAIL, st: 'sus' })).id })).reason, 'sus');
    assert.equal((await coll(`b/${A}/appreq`)).length, 0); assert.equal((await coll(`b/${A}/sec_mrq`)).length, 0);
    assert.equal((await get(`b/${A}/sec_in/${xw.id}`)).hd, undefined, 'המייל לא סומן טופל');
  });
  it('הרשאות: עובד – לא; מנהל עם הגבלת סניפים – לא; מזהה לא תקין – bad-id', async () => {
    const x = await mail({ from: MGR_MAIL });
    const re = await sm(E1, { op: 'toReq', id: x.id });
    assert.equal(re.ok, false);
    await put(`b/${A}/admins/${M2}`, { br: ['b1'] });
    await put('users/' + M2, {});
    await put(`b/${A}/sec_cfg/main`, { mgr: { [M2]: { cv: require('../functions/secretary.js')._core.CONSENT_VER, ca: 1, nm: 'x', ad: 'f' } } });
    assert.equal((await sm(M2, { op: 'toReq', id: x.id })).ok, false);
    assert.equal((await sm(M1, { op: 'toReq', id: 'bad' })).reason, 'bad-id');
    assert.equal((await coll(`b/${A}/appreq`)).length, 0);
  });
});

// סבב 2 של שלב 2 (תיקון בודק, ליקוי 4): מנהל של עסק אחר שכותב ללארג' פעמי – מסלול אוטומטי (saveMail → mo → moMail → run mrqOnly)
describe('שלב 2: מנהל מעסק אחר – שיחת בירור אוטומטית מלארג\' פעמי', () => {
  let STAFFK = 'feature', MQ = [];
  async function ai(o) {
    const h = o.system.split('\n')[0];
    if (h === 'SEC-CHAT-V1 STAFF') return { calls: [{ name: 'staffReply', args: { kind: STAFFK } }] };
    if (h.startsWith('SEC-CHAT-V1 MRQ-')) { const a = MQ.shift(); return a ? { calls: [{ name: 'mrqTurn', args: a }] } : { text: '' }; }
    return { calls: [{ name: 'prepareReplyDraft', args: { text: 'תודה, נחזור אליך.', cls: 'other' } }] };
  }
  // מייל מאומת (DKIM) לתיבה של לארג' פעמי + עיבוד מהתור
  async function rmail(o) {
    const dom = o.from.split('@')[1].replace(/>$/, '');
    const before = new Set((await coll('sec_in')).map((x) => x.id));
    GO.addMail(BOX_R, Object.assign({ subject: 'בקשה', text: 'x' }, o, { headers: [{ name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@' + dom + '; dmarc=pass (p=NONE) header.from=' + dom }] }));
    await CORE.mailHook(GO.note(BOX_R));
    const x = (await coll('sec_in')).find((v) => !before.has(v.id));
    assert.ok(x, 'נקלט');
    const r = await CORE.mailWork(R0, x.id, { ai, now: Date.now() });
    return { x, r };
  }
  const plain = (raw) => { const i = raw.indexOf('Content-Type: text/plain'); const b = raw.slice(i).split('\r\n\r\n')[1] || ''; return Buffer.from(b.split('\r\n--')[0].replace(/\r\n/g, ''), 'base64').toString('utf8').replace(/^\u200f/, ''); }; // 13.12.2026: מייל מהמזכירה – HTML מימין לשמאל (multipart), החלק הטקסטואלי מתחיל ב-RLM
  const body = (i) => plain(GO.state.sent[i].raw).replace(/\r\n/g, '\n').trim().replace(require('../functions/lib/sec-mrq').FOOT.trim(), '').trim(); // סבב 4: השורה הקבועה נבדקת בנפרד
  beforeEach(async () => {
    STAFFK = 'feature'; MQ = [];
    await put('b/' + R0, { name: 'לארג\' פעמי', status: 'active', dataRoot: 'legacy', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { secretary: true, requests: true } });
    await connect(RM, BOX_R);
  });
  it('תכונה כבויה – בלי סימון mo ובלי שינוי בזרימה', async () => {
    const { x, r } = await rmail({ from: OTHER_MAIL, subject: 'הדפסה A3', text: 'האם ניתן להוסיף הדפסה A3?' });
    assert.equal(x.mo, undefined); assert.equal(x.aw, undefined, 'לא נכנס לתור (כמו קודם, תקרת טיוטות 0)'); assert.equal(r.skip, 'taken');
    assert.equal((await coll('sec_mrq')).length, 0); assert.equal(GO.state.sent.length, 0);
  });
  it('תכונה דולקת: בקשה → שיחה; appreq רק AR_GEN; מייל רק לכתובת שלו באותו שרשור, בלי פרטי לארג\' פעמי; סיווג אחר → הזרימה הקיימת; מנהל אחר בשרשור / מנהל שהוסר → הזרימה הקיימת; עסק מושהה – לא', async () => {
    await put('sec_cfg/main', { mrq: true });
    MQ = [{ rel: true, typ: 'feat', done: false, reply: 'באיזה מסך תרצה את זה?' }];
    const { x, r } = await rmail({ from: 'משה <' + OTHER_MAIL + '>', subject: 'הדפסה A3 לדפוס אחר', text: 'האם ניתן להוסיף הדפסה A3?' });
    assert.deepEqual(x.mo, { uid: MO, biz: O, bizName: 'דפוס אחר' });
    assert.ok(r.mrq, JSON.stringify(r));
    const [c] = await coll('sec_mrq');
    assert.deepEqual([c.st, c.ob, c.obName, c.to, c.uid, c.thr], ['clar', O, 'דפוס אחר', OTHER_MAIL, MO, x.thr]);
    const a = await get('appreq/' + c.id);
    assert.deepEqual([a.by, a.ttl], ['מנהל', 'בקשה ממנהל']);
    for (const w of ['משה', 'דפוס אחר', 'A3', OTHER_MAIL]) assert.ok(!JSON.stringify(a).includes(w), 'appreq בלי ' + w);
    assert.equal(GO.state.sent.length, 1);
    const raw = GO.state.sent[0].raw;
    assert.match(raw, new RegExp('^To: ' + OTHER_MAIL.replace(/\./g, '\\.') + '\\r?$', 'm')); assert.ok(!/^(Cc|Bcc):/mi.test(raw));
    assert.equal(GO.state.sent[0].threadId, x.thr);
    assert.ok(body(0).endsWith('באיזה מסך תרצה את זה?'));
    for (const w of ['nati@root-owner.example', 'm1@mr-owner.example', BOX_A]) assert.ok(!raw.includes(w), 'בלי ' + w);
    // סיווג other – הזרימה הקיימת, בלי שיחה ובלי שליחה
    STAFFK = 'other';
    const o2 = await rmail({ from: OTHER_MAIL, subject: 'שאלה על הזמנה', text: 'מתי ההזמנה שלי תגיע?' });
    assert.equal(o2.r.why, 'off'); assert.equal((await coll('sec_mrq')).length, 1); assert.equal(GO.state.sent.length, 1);
    // תשובה בשרשור – אחרי שהמנהל הוסר מהכרטיס: לא נכנסת לשיחה, הזרימה הקיימת
    await prep((d) => d.doc(`b/${O}/admins/${MO}`).delete());
    const n0 = (await coll(`sec_mrq/${c.id}/m`)).length;
    const o3 = await rmail({ from: OTHER_MAIL, subject: 'Re: הדפסה A3 לדפוס אחר', thread: x.thr, text: 'במסך הפריטים' });
    assert.equal(o3.x.mrq, c.id); assert.equal(o3.r.mrq, undefined); assert.equal((await coll(`sec_mrq/${c.id}/m`)).length, n0);
    assert.equal(GO.state.sent.length, 1, 'שום שליחה');
    // כתובת אחרת באותו שרשור – לא מסומנת לשיחה
    const o4 = await rmail({ from: 'stranger@out.example', subject: 'Re: הדפסה A3 לדפוס אחר', thread: x.thr, text: 'גם אני רוצה' });
    assert.equal(o4.x.mrq, undefined); assert.equal(o4.x.mo, undefined);
    // עסק מושהה – לא מזוהה
    await put(`b/${O}/admins/${MO}`, { email: OTHER_MAIL });
    await put('b/' + O, { status: 'suspended' });
    STAFFK = 'feature';
    const o5 = await rmail({ from: OTHER_MAIL, subject: 'עוד בקשה', text: 'אפשר להוסיף דוח?' });
    assert.equal(o5.x.mo, undefined); assert.equal((await coll('sec_mrq')).length, 1);
  });
});
