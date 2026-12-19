'use strict';
// משתמש קופה למחשב בלי מייל (15.12.2026): posAuth acList / acAdd / acPass / acDel (lib/pos-acct.js), מול האמולטור (auth + firestore).
// רק מנהל־על; הרשאות – רק pos (כל השאר כבויים במפורש); מייל סינתטי ‎@pos.largepami.invalid; ייחודיות; כניסה בסיסמה (REST, כמו האפליקציה);
// איפוס סיסמה; הסרה (השבתה, בלי מחיקה); אף מייל לא נשלח (אמולטור ה-Auth: אין oobCodes; sendInviteMail נדחה); המיפוי במסך הכניסה (index.html).
//   firebase emulators:exec --only auth,firestore,storage,functions --project demo-largpeami "node --test tests/pos-acct.test.js"
process.env.FUNCTIONS_EMULATOR = 'true';
if (!process.env.CARD_ENC_KEY) process.env.CARD_ENC_KEY = Buffer.from('test-only-card-key-32-bytes-0000').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const fa = (m) => require(require.resolve(m, { paths: [path.join(__dirname, '..', 'functions')] }));

const A = 'biz-ac', B = 'biz-ac2';
const SUPER = 'ac_super', OWN = 'ac_own', WRK = 'ac_wrk';
const AUTH = () => 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST;
let env, AU, ACCT, M;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function all(p) { let a = []; await prep(async (d) => { a = (await d.collection(p).get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())); }); return a; }
const req = (uid, data) => ({ auth: { uid, token: {} }, data: data || {} });
async function call(uid, data) {
  try { return { ok: true, r: await AU.call()(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
const R = (r) => (r.ok ? 'ok' : r.reason);
const sa = (d, biz) => call(SUPER, Object.assign({ bizId: biz || A }, d));
async function idt(method, body) {
  const r = await fetch(`${AUTH()}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=demo-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const signIn = (email, password) => idt('signInWithPassword', { email, password, returnSecureToken: true });
const oobs = async () => ((await (await fetch(`${AUTH()}/emulator/v1/projects/${H.PROJECT_ID}/oobCodes`)).json()).oobCodes || []);
// מחיקת החשבונות באמולטור לא מוחקת oobCodes, וקבצי בדיקה קודמים באותו אמולטור (server-auth-invite וכו') משאירים כאלה – לכן סופרים רק מה שנוצר מאז seed
let OOB0 = 0;
const newOobs = async () => (await oobs()).slice(OOB0);
const clearAuth = () => fetch(`${AUTH()}/emulator/v1/projects/${H.PROJECT_ID}/accounts`, { method: 'DELETE' });

async function seed() {
  await env.clearFirestore();
  await clearAuth();
  OOB0 = (await oobs()).length;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const id of [A, B]) b.set(d.doc('b/' + id), { name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { pos: true } });
    b.set(d.doc(`b/${A}/admins/${OWN}`), { email: 'o@x.invalid', own: true, perms: { pos: true, posMgr: true } });
    b.set(d.doc(`b/${A}/staff/${OWN}`), { name: 'בעלים', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${WRK}`), { name: 'עובד', role: 'employee', active: true, email: 'w@x.invalid' });
    b.set(d.doc('users/' + OWN), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: 'o@x.invalid', createdAt: 1 });
    b.set(d.doc('users/' + WRK), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: 'w@x.invalid', createdAt: 1 });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  AU = require('../functions/pos-auth.js')._core;
  ACCT = require('../functions/lib/pos-acct.js');
  M = require('../functions/invite-mail')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('משתמש קופה בלי מייל (posAuth acAdd / acList / acPass / acDel)', () => {
  beforeEach(seed);

  it('רק מנהל־על: מנהל העסק ועובד – not-superadmin; אין חשבון שנוצר', async () => {
    for (const u of [OWN, WRK]) {
      for (const op of ['acList', 'acAdd', 'acPass', 'acDel']) {
        const r = await call(u, { op, uid: WRK });
        assert.equal(r.ok, false, u + ' ' + op);
        assert.ok(['not-superadmin', 'not-pos'].includes(r.reason) || r.code === 'permission-denied', u + ' ' + op + ' ' + r.reason);
      }
    }
    assert.equal((await all(`b/${A}/staff`)).filter((x) => x.kupa).length, 0);
    assert.equal((await all(`b/${A}/poslog`)).length, 0);
  });

  it('יצירה: מייל סינתטי, הרשאות רק pos, staff/users כמו עובד רגיל, audit + poslog, כניסה בסיסמה עובדת, ואין מייל', async () => {
    const r = await sa({ op: 'acAdd' });
    assert.ok(r.ok, r.msg);
    const { uid, user, email, pass } = r.r;
    assert.match(user, /^kupa-[a-z2-9]{6}$/);
    assert.equal(email, user + '@pos.largepami.invalid');
    assert.match(pass, /^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    const st = await get(`b/${A}/staff/${uid}`);
    assert.equal(st.role, 'employee'); assert.equal(st.active, true); assert.equal(st.email, email); assert.equal(st.kupa, true); assert.equal(st.user, user);
    assert.equal(st.name, 'קופה'); assert.equal(st.addedBy, SUPER); assert.deepEqual(st.pushTokens, []);
    assert.equal(st.phone, undefined);
    // רק pos – כל מתג אחר כבוי במפורש (גם אלה שבלי perms דלוקים כברירת מחדל)
    const keys = require('../functions/lib/roles').PERM_KEYS;
    assert.deepEqual(Object.keys(st.perms).sort(), [...keys].sort());
    for (const k of keys) assert.equal(st.perms[k], k === 'pos', k);
    for (const k of ['expR', 'expW', 'incW', 'sup', 'ord']) assert.equal(st.perms[k], false, k);
    assert.deepEqual(st.perms, require('../functions/business.js')._core.cleanPerms({ pos: true }), 'אותה צורה כמו setStaffPerms');
    const u = await get('users/' + uid);
    assert.deepEqual(Object.assign({}, u, { createdAt: 0 }), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email, createdAt: 0 });
    const au = (await all(`b/${A}/audit`)).filter((x) => x.act === 'posAcctAdd');
    assert.equal(au.length, 1); assert.equal(au[0].by, SUPER); assert.ok(au[0].note.includes(user)); assert.ok(!au[0].note.includes(pass), 'הסיסמה לא נרשמת');
    const lg = (await all(`b/${A}/poslog`)).filter((x) => x.k === 'acct-add');
    assert.equal(lg.length, 1); assert.equal(lg[0].uid, uid); assert.ok(!JSON.stringify(lg[0]).includes(pass));
    // כניסה בסיסמה – בדיוק כמו syLogin באפליקציה
    const s = await signIn(email, pass);
    assert.equal(s.status, 200, JSON.stringify(s.json)); assert.equal(s.json.localId, uid);
    assert.equal((await signIn(email, 'wrong-pass-1')).status, 400);
    // הקופה מזהה אותו כקופאי (pos בלבד)
    const G = require('../functions/lib/pos-gate.js');
    const T = require('../functions/lib/tenant.js');
    const x = await G.roleOfUid(T.prefixed(fa('firebase-admin/firestore').getFirestore(), `b/${A}/`), uid);
    assert.equal(x.role, 'cashier');
    assert.equal((await newOobs()).length, 0, 'אף מייל (oobCode) לא נוצר');
    const lst = await sa({ op: 'acList' });
    assert.deepEqual(lst.r.accts.map((a) => [a.uid, a.user, a.name]), [[uid, user, 'קופה']]);
  });

  it('שם משתמש שנבחר: תקין נשמר; לא תקין – bad-user; תפוס – user-taken (בלי לגעת בחשבון הקיים); סיסמה קצרה – weak-pass', async () => {
    const r = await sa({ op: 'acAdd', user: 'Kupa-Main', name: 'קופה ראשית', pass: 'Secret-pass-1' });
    assert.ok(r.ok, r.msg);
    assert.equal(r.r.user, 'kupa-main'); assert.equal(r.r.pass, 'Secret-pass-1');
    assert.equal((await get(`b/${A}/staff/${r.r.uid}`)).name, 'קופה ראשית');
    for (const bad of ['a@b', 'ab', 'כופה', '-abc', 'a b c', 'x'.repeat(25)]) assert.equal(R(await sa({ op: 'acAdd', user: bad })), 'bad-user', bad);
    assert.equal(R(await sa({ op: 'acAdd', user: 'kupa-main' })), 'user-taken');
    assert.equal(R(await sa({ op: 'acAdd', user: 'kupa-main' }, B)), 'user-taken', 'ייחודי בכל המערכת, לא רק בעסק');
    assert.equal(R(await sa({ op: 'acAdd', pass: 'short' })), 'weak-pass');
    assert.equal(R(await sa({ op: 'acAdd', pass: 'has space 123' })), 'weak-pass');
    assert.equal((await signIn('kupa-main@pos.largepami.invalid', 'Secret-pass-1')).status, 200, 'החשבון הקיים לא השתנה');
    assert.equal((await all(`b/${A}/staff`)).filter((x) => x.kupa).length, 1);
    // שני חשבונות אוטומטיים – שמות שונים
    const a1 = await sa({ op: 'acAdd' }), a2 = await sa({ op: 'acAdd' });
    assert.notEqual(a1.r.user, a2.r.user); assert.notEqual(a1.r.pass, a2.r.pass);
    assert.equal((await sa({ op: 'acList' })).r.accts.length, 3);
    assert.equal((await sa({ op: 'acList' }, B)).r.accts.length, 0, 'רשימה לפי העסק');
  });

  it('איפוס סיסמה: הסיסמה הישנה נחסמת, החדשה נכנסת, החיבורים בוטלו; רק לחשבון קופה בעסק הנוכחי', async () => {
    const { uid, email, pass } = (await sa({ op: 'acAdd' })).r;
    assert.equal((await signIn(email, pass)).status, 200);
    const t0 = Date.now();
    const p = await sa({ op: 'acPass', uid });
    assert.ok(p.ok, p.msg);
    assert.notEqual(p.r.pass, pass);
    assert.equal((await signIn(email, pass)).status, 400);
    assert.equal((await signIn(email, p.r.pass)).status, 200);
    // החיבורים הקיימים בוטלו (revokeRefreshTokens → tokensValidAfterTime). אמולטור ה-Auth לא אוכף ביטול ברענון, לכן בודקים את השדה
    const va = Date.parse((await fa('firebase-admin/auth').getAuth().getUser(uid)).tokensValidAfterTime);
    assert.ok(va >= Math.floor(t0 / 1000) * 1000, 'tokensValidAfterTime עודכן');
    const p2 = await sa({ op: 'acPass', uid, pass: 'My-new-pass-9' });
    assert.equal(p2.r.pass, 'My-new-pass-9');
    assert.equal((await signIn(email, 'My-new-pass-9')).status, 200);
    assert.equal((await all(`b/${A}/audit`)).filter((x) => x.act === 'posAcctPass').length, 2);
    assert.equal((await all(`b/${A}/poslog`)).filter((x) => x.k === 'acct-pass').length, 2);
    // עובד רגיל / מנהל / עסק אחר / מזהה לא קיים – no-acct
    assert.equal(R(await sa({ op: 'acPass', uid: WRK })), 'no-acct');
    assert.equal(R(await sa({ op: 'acPass', uid: OWN })), 'no-acct');
    assert.equal(R(await sa({ op: 'acPass', uid }, B)), 'no-acct');
    assert.equal(R(await sa({ op: 'acPass', uid: 'nope' })), 'no-acct');
    assert.equal(R(await sa({ op: 'acPass', uid: 'a/b' })), 'bad-input');
    assert.equal((await newOobs()).length, 0);
  });

  it('הסרה: staff/users active:false (לא נמחקים), Auth מושבת, נעלם מהרשימה; איפוס אחרי הסרה – no-acct', async () => {
    const { uid, email, pass } = (await sa({ op: 'acAdd' })).r;
    assert.equal(R(await sa({ op: 'acDel', uid: WRK })), 'no-acct', 'עובד רגיל לא מוסר כאן');
    const d = await sa({ op: 'acDel', uid });
    assert.ok(d.ok, d.msg);
    const st = await get(`b/${A}/staff/${uid}`);
    assert.equal(st.active, false); assert.equal(st.kupa, true); assert.equal(st.perms.pos, true, 'שום שדה אחר לא השתנה');
    assert.equal((await get('users/' + uid)).active, false);
    const s = await signIn(email, pass);
    assert.equal(s.status, 400); assert.match(JSON.stringify(s.json), /USER_DISABLED/);
    assert.equal((await sa({ op: 'acList' })).r.accts.length, 0);
    assert.equal(R(await sa({ op: 'acPass', uid })), 'no-acct');
    assert.equal((await all(`b/${A}/audit`)).filter((x) => x.act === 'posAcctDel').length, 1);
    assert.equal((await all(`b/${A}/poslog`)).filter((x) => x.k === 'acct-del').length, 1);
    assert.equal((await get(`b/${A}/staff/${WRK}`)).active, true, 'העובד הרגיל לא נפגע');
  });

  it('sendInviteMail לא שולח לכתובת של משתמש קופה (no-mailbox), גם כשהיא רשומה בעסק', async () => {
    const { email } = (await sa({ op: 'acAdd' })).r;
    const sent = [];
    const deps = {
      secrets: () => ({ user: 'invites@example.com', pass: 'abcdabcdabcdabcd' }), smtp: () => ({}), site: () => 'my-desktop', projectId: () => 'demo-proj',
      link: async () => { sent.push('link'); return 'https://x'; }, brand: async () => ({}), transport: () => ({ sendMail: async (m) => { sent.push(m); }, close() {} }), now: () => Date.now(),
    };
    let reason = null;
    try { await M.sendInvite({ auth: { uid: SUPER }, data: { bizId: A, email } }, deps); } catch (e) { reason = e.details && e.details.reason; }
    assert.equal(reason, 'no-mailbox');
    assert.equal(sent.length, 0);
    assert.equal(ACCT.isSynth(email), true);
    assert.equal(ACCT.isSynth('w@x.invalid'), false, 'רק הדומיין של משתמשי הקופה');
  });
});

describe('מסך הכניסה (index.html) – שם משתמש קופה', () => {
  const h = fs.readFileSync(path.join(H.ROOT, '..', 'app-source', 'www', 'index.html'), 'utf8');
  const m = /const KUPA_DOM=[^\n]*?isKupa=e=>[^;]+;/.exec(h);
  it('kupaEm / isKupa: שם בלי @ → מייל סינתטי; מייל רגיל לא משתנה', () => {
    assert.ok(m, 'ההגדרות קיימות');
    // eslint-disable-next-line no-new-func
    const f = new Function(m[0] + ';return {kupaEm,isKupa,KUPA_PW};')();
    assert.equal(f.kupaEm(' Kupa-AB12cd '), 'kupa-ab12cd@pos.largepami.invalid');
    assert.equal(f.kupaEm('kupa-main'), 'kupa-main@pos.largepami.invalid');
    assert.equal(f.kupaEm('dana@example.com'), 'dana@example.com');
    assert.equal(f.kupaEm('  dana@example.com '), 'dana@example.com');
    assert.equal(f.kupaEm('ab'), 'ab', 'קצר מדי – לא ממופה');
    assert.equal(f.kupaEm(''), '');
    assert.equal(f.isKupa('kupa-x@pos.largepami.invalid'), true);
    assert.equal(f.isKupa('dana@example.com'), false);
    assert.equal(f.KUPA_PW, 'סיסמה של משתמש קופה מאפסים אצל מנהל־העל');
    // אותו דומיין ואותו תבנית שם כמו בשרת
    assert.ok(f.isKupa('a@' + ACCT.DOM));
    assert.equal(String(ACCT.USER_RE), String(/^[a-z0-9][a-z0-9-]{2,23}$/));
  });
  it('המייל חסום לכתובת קופה: oob (קביעת סיסמה / קישור כניסה), "שכחתי סיסמה" והמייל הידני לעובד; הכניסה ממפה את השם', () => {
    assert.match(h, /async function oob\(o\)\{if\(isKupa\(o&&o\.email\)\)\{const x=new Error\(KUPA_PW\);x\.kupa=1;throw x\}/);
    assert.match(h, /async function pwForgot\(em,out,btn\)\{em=kupaEm\(em\);if\(isKupa\(em\)\)\{out\.textContent=KUPA_PW;return\}/);
    assert.match(h, /ACT\.admStfMail=[^\n]*if\(isKupa\(u\.email\)\)return toast\(KUPA_PW\)/);
    assert.match(h, /f\.onsubmit=async e=>\{e\.preventDefault\(\);const em=kupaEm\(f\.email\.value\)/);
  });
});
