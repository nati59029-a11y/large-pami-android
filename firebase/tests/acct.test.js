'use strict';
// דוחות לרו"ח (שלב 4א, 20.12.2026) – acctApi (functions/acct.js), ליבת החישוב (lib/acct-core.js, אותו קובץ כמו www/acct-core.js) ו-ZIP (lib/acct-zip.js).
// הפונקציה רצה בתוך תהליך הבדיקה מול אמולטור Firestore; Google מוחלפת בשרת דמה (google-mock.js). נתונים מומצאים, בלי שום פנייה החוצה.
//   1. חישוב: רווח והפסד לפי תאריך רישום / תשלום, זיכויים וסכומים שליליים, "צפוי" (הוצאות קבועות שלא אושרו), מע"מ, עוסק פטור, דו-חודשי שחוצה שנה.
//   2. הרשאות: עובד, מנהל עם הגבלת סניפים, אורח, מנהל של עסק אחר – נדחים; מנהל־על בתוך העסק – מותר. החוקים: acctcfg / acctlog סגורים לאפליקציה.
//   3. בידוד: החבילה של עסק A בנויה רק מהגיבוי של A (גם כשלעסק B יש גיבוי), ולארג' פעמי legacy – מהשורש.
//   4. הגדרות: מהשאלון (acctcfg/main.onb) כשהמנהל לא שמר; מה שהמנהל שמר גובר.
//   5. שליחה: Gmail של העסק (חיבור דרך spOAuthCb עם k:'acct'), רק למייל הרו"ח השמור, אותו reqId לא נשלח פעמיים, יומן; פיצול לחלקים; שיתוף (part).
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GOOGLE_API_BASE = 'http://127.0.0.1:9794';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.invalid';
process.env.GOOGLE_OAUTH_REDIRECT = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secOAuthCb';
process.env.GOOGLE_CLIENT_SECRET = 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = Buffer.from('test-only-sec-google-key-32bytes').toString('base64');
if (!process.env.CARD_ENC_KEY) process.env.CARD_ENC_KEY = Buffer.from('test-only-card-key-32-bytes-0000').toString('base64');

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fsn = require('node:fs');
const path = require('node:path');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const GO = require('./google-mock');
const AC = require('../functions/lib/acct-core');
const Z = require('../functions/lib/acct-zip');
const OC = require('../functions/lib/onb-core');

const A = 'biz-acc', B = 'biz-acc2';
const MGR = 'ac_mgr', MBR = 'ac_mbr', EMP = 'ac_emp', MB = 'ac_mb', SUPER = 'ac_super', LPM = 'ac_lpm';
const ACC = 'cpa@acc-office.example', SHOP = 'office@acc-biz.example';
let env, X, SG, M;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())); }); return v; }
async function put(p, v) { await prep((d) => d.doc(p).set(v)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data === undefined ? {} : data });
async function call(uid, data) { try { return { ok: true, r: await X.api(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }

// ---------- נתונים מומצאים ----------
const CATS = [
  { id: 'i_reg', kind: 'inc', name: 'קופה', beh: 'simple' }, { id: 'i_exp', kind: 'inc', name: 'ייצוא', beh: 'simple' },
  { id: 'e_sup', kind: 'exp', name: 'ספקים', beh: 'sup' }, { id: 'e_sal', kind: 'exp', name: 'משכורות', beh: 'emp' }, { id: 'e_fix', kind: 'exp', name: 'הוצאות קבועות', beh: 'fixed' },
  { id: 'e_misc', kind: 'exp', name: 'שונות', beh: 'free' }, { id: 'e_tax', kind: 'exp', name: 'ארנונה', beh: 'simple' }, { id: 'e_dep', kind: 'exp', name: 'הפקדה לבנק', beh: 'free' }, { id: 'e_own', kind: 'exp', name: 'משכורת בעלים', beh: 'simple' },
];
const SUBS = [{ id: 's_flour', cat: 'e_sup', name: 'ספק קמח' }, { id: 's_el', cat: 'e_fix', name: 'חברת חשמל' }, { id: 's_dana', cat: 'e_sal', name: 'דנה' }];
function dataOf(tag) {
  return {
    cats: CATS, subs: SUBS, ownExp: false,
    tx: [
      { id: 't1', t: 'inc', cat: 'i_reg', date: '2026-11-05', amt: 1180 },
      { id: 't2', t: 'inc', cat: 'i_reg', date: '2026-11-20', amt: -118, note: 'זיכוי ללקוח' },
      { id: 't3', t: 'exp', cat: 'e_sup', sub: 's_flour', date: '2026-11-10', amt: 590, kind: 'inv', inv: '1001', file: 'fa_' + tag, pays: [{ id: 'p1', d: '2026-12-02', a: 590, m: 'העברה' }] },
      { id: 't4', t: 'exp', cat: 'e_sup', sub: 's_flour', date: '2026-11-15', amt: -118, kind: 'credit', inv: '1002' },
      { id: 't5', t: 'exp', cat: 'e_sal', sub: 's_dana', date: '2026-11-30', amt: 5000, plan: '2026-11' },
      { id: 't6', t: 'exp', cat: 'e_dep', date: '2026-11-12', amt: 1000 },
      { id: 't7', t: 'exp', cat: 'e_misc', date: '2026-11-08', amt: 236, dn: 1 },
      { id: 't8', t: 'exp', cat: 'e_tax', date: '2026-11-09', amt: 300 },
      { id: 't9', t: 'inc', cat: 'i_reg', date: '2027-01-03', amt: 2360 },
      { id: 't10', t: 'exp', cat: 'e_sup', sub: 's_flour', date: '2026-11-11', amt: 999, x: true },
      { id: 't11', t: 'exp', cat: 'e_own', date: '2026-11-25', amt: 700 },
      { id: 't12', t: 'inc', cat: 'i_reg', date: '2026-12-07', amt: 590, desc: 'MARKER-' + tag },
    ],
    fixTpl: [{ id: 'fx1', sub: 's_el', amt: 400, day: 10, name: 'חשמל' }],
    fixOk: {},
    psl: [{ id: 'ps1', sub: 's_dana', mon: '2026-11', f: 'fp_' + tag, name: 'דנה' }],
    stm: [{ id: 'm1', kind: 'bank', acc: '12-345-678', from: '2026-11-01', to: '2026-11-30', fid: 'fs_' + tag }],
    stl: [{ id: 'l1', acc: '12-345-678', date: '2026-11-03', desc: 'העברה לספק', amt: 590, dir: 'out', st: 'open', stm: 'm1' }],
  };
}
const du = (mime, txt) => 'data:' + mime + ';base64,' + Buffer.from(txt).toString('base64');
// גיבוי בענן כמו bkCloud באפליקציה: bk/meta + bk/d{gen}_N + bk/f_<id>_N (מחולק ל-700,000 תווים)
async function putBk(prefix, data, files, gen) {
  const g = gen || 'a', C = 700000;
  const body = JSON.stringify({ app: 'large-pami', schema: 4, date: '2026-12-01T10:00:00.000Z', data }).replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
  const np = Math.max(1, Math.ceil(body.length / C)), fm = {};
  await prep(async (d) => {
    for (let k = 0; k < np; k++) await d.doc(prefix + 'bk/d' + g + '_' + k).set({ data: body.slice(k * C, (k + 1) * C), owner: 'x' });
    for (const [id, s] of Object.entries(files)) {
      const dn = 'f_' + id.replace(/[^A-Za-z0-9_-]/g, '_'), n = Math.max(1, Math.ceil(s.length / C)); fm[id] = { d: dn, n };
      for (let k = 0; k < n; k++) await d.doc(prefix + 'bk/' + dn + '_' + k).set({ data: s.slice(k * C, (k + 1) * C), owner: 'x' });
    }
    await d.doc(prefix + 'bk/meta').set({ data: JSON.stringify({ date: '2026-12-01T10:00:00.000Z', gen: g, np, files: fm, counts: {} }), owner: 'x' });
  });
}
const filesOf = (tag) => ({ ['fa_' + tag]: du('application/pdf', '%PDF-1.4 INVOICE-' + tag), ['fp_' + tag]: du('application/pdf', '%PDF-1.4 SLIP-' + tag), ['fs_' + tag]: du('image/jpeg', 'JPEG-STATEMENT-' + tag) });

async function seed() {
  await env.clearFirestore();
  GO.reset();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'מאפיית הדגמה', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { clock: true } });
    b.set(d.doc('b/' + B), { name: 'עסק אחר', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: {} });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.example', name: 'מנהלת' });
    b.set(d.doc(`b/${A}/admins/${MBR}`), { email: 'mbr@x.example', br: ['north'] });
    b.set(d.doc(`b/${A}/staff/${EMP}`), { name: 'דנה', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.example' });
    for (const [u, bz, role] of [[MGR, A, 'admin'], [MBR, A, 'admin'], [EMP, A, 'worker'], [MB, B, 'admin']]) b.set(d.doc('users/' + u), { bizId: bz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc('admins/' + LPM), { email: 'lp@x.example' }); // לארג' פעמי legacy: מנהל בשורש בלי users
    // שעון נוכחות בעסק A: יום אחד של דנה בנובמבר
    b.set(d.doc(`b/${A}/clk/r1`), { who: EMP, name: 'דנה', in: Date.UTC(2026, 10, 2, 6, 0), out: Date.UTC(2026, 10, 2, 14, 30), day: '2026-11-02', br: 'main', src: 'ph', brk: [] });
    await b.commit();
  });
  await putBk(`b/${A}/`, dataOf('A'), filesOf('A'));
  await putBk(`b/${B}/`, dataOf('B'), filesOf('B'));
  await putBk('', dataOf('LP'), filesOf('LP'));
}
const NOV = { from: '2026-11', to: '2026-11' };
const ALL = ['inv', 'inc', 'pl', 'vat', 'pay', 'bank'];
async function unz(uid, o) {
  const r = await call(uid, Object.assign({ op: 'part', i: 0 }, o));
  assert.ok(r.ok, JSON.stringify(r));
  return { r: r.r, files: Z.unzip(Buffer.from(r.r.b64, 'base64')) };
}
const txt = (files) => files.map((f) => f.name + '\n' + f.buf.toString('utf8')).join('\n');

before(async () => {
  env = await H.getEnv();
  await GO.start();
  require('../functions/index.js');
  X = require('../functions/acct.js')._core;
  SG = require('../functions/sp-google.js')._core;
  M = require('../functions/lib/sp-mail.js');
  M.setDeps({ push: async () => 1 });
});
after(async () => { await GO.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('1. ליבת החישוב (acct-core)', () => {
  const D = dataOf('A');
  it('העותק באפליקציה זהה בדיוק לעותק בשרת', () => {
    const a = fsn.readFileSync(path.join(__dirname, '..', '..', 'app-source', 'www', 'acct-core.js'), 'utf8');
    const b = fsn.readFileSync(path.join(__dirname, '..', 'functions', 'lib', 'acct-core.js'), 'utf8');
    assert.equal(a, b);
  });
  it('רווח והפסד לפי תאריך רישום: זיכויים שליליים, בלי הפקדות, משיכות בעלים (ownExp=false) ותנועה מחוקה; משכורות בנפרד; "צפוי"', () => {
    const R = AC.pl(D, Object.assign({ mode: 'reg' }, NOV));
    assert.equal(R.inc.tot, 1062); // 1180 − 118
    assert.equal(R.exp.tot, 1008); // ספקים 590 − 118 = 472, שונות 236, ארנונה 300
    assert.equal(R.exp.cats.find((c) => c.id === 'e_sup').amt, 472);
    assert.ok(!R.exp.cats.some((c) => c.id === 'e_dep' || c.id === 'e_own'));
    assert.equal(R.sal.tot, 5000);
    assert.equal(R.profit, -4946);
    assert.deepEqual(R.fix.items.map((f) => [f.m, f.name, f.amt]), [['2026-11', 'חשמל', 400]]);
    assert.equal(R.profitExp, -5346);
    const own = AC.pl(Object.assign({}, D, { ownExp: true }), Object.assign({ mode: 'reg' }, NOV));
    assert.equal(own.exp.tot, 1708, 'משיכת בעלים נספרת כשההגדרה "כהוצאה"');
  });
  it('לפי תאריך תשלום: חשבונית ספק נספרת בחודש התשלום; זיכוי – בתאריך שלו; שאר התנועות לפי תאריך הרישום', () => {
    const N = AC.pl(D, Object.assign({ mode: 'pay' }, NOV)), Dc = AC.pl(D, { from: '2026-12', to: '2026-12', mode: 'pay' });
    assert.equal(N.exp.cats.find((c) => c.id === 'e_sup').amt, -118);
    assert.equal(N.exp.tot, 418);
    assert.equal(N.profit, -4356);
    assert.equal(Dc.exp.tot, 590);
    assert.equal(Dc.inc.tot, 590);
  });
  it('"צפוי" נעלם אחרי אישור או דילוג; אישור שהתנועה שלו נמחקה – שוב צפוי', () => {
    const d2 = Object.assign({}, D, { fixOk: { '2026-11|fx1': { e: 't8' } } });
    assert.equal(AC.pl(d2, Object.assign({ mode: 'reg' }, NOV)).fix.tot, 0);
    assert.equal(AC.pl(Object.assign({}, D, { fixOk: { '2026-11|fx1': { skip: 1 } } }), Object.assign({ mode: 'reg' }, NOV)).fix.tot, 0);
    assert.equal(AC.pl(Object.assign({}, D, { fixOk: { '2026-11|fx1': { e: 'gone' } } }), Object.assign({ mode: 'reg' }, NOV)).fix.tot, 400);
    assert.equal(AC.pl(D, { from: '2026-11', to: '2026-12', mode: 'reg' }).fix.tot, 800, 'חודשיים – פעמיים');
  });
  it('מע"מ: עסקאות מההכנסות (כולל זיכוי), תשומות בלי משכורות / הפקדות / משיכות / תעודת משלוח / קטגוריה בלי מע"מ', () => {
    const V = AC.vat(D, Object.assign({ rate: 18, nv: ['e_tax'] }, NOV));
    assert.equal(V.incBase, 1062); assert.equal(V.out, 162);
    assert.equal(V.expBase, 472); assert.equal(V.inp, 72);
    assert.equal(V.due, 90);
    assert.equal(V.ex.noInvN, 1); assert.equal(V.ex.noInv, 236); assert.equal(V.ex.nvExp, 300);
    const V2 = AC.vat(D, Object.assign({ rate: 18, nv: ['e_tax', 'i_reg'] }, NOV));
    assert.equal(V2.out, 0); assert.equal(V2.due, -72, 'להחזר');
    assert.deepEqual(AC.vat(D, Object.assign({ patur: true }, NOV)), { from: '2026-11', to: '2026-11', patur: true });
    assert.equal(AC.vat(D, Object.assign({ rate: 'x' }, NOV)).rate, 18, 'שיעור לא תקין → 18%');
  });
  it('מע"מ: החזר הלוואה וחיוב אשראי לא בתשומות; "שולם בלי חשבונית" כמו niT באפליקציה (גם קופה ישנה עם coa בלי await)', () => {
    const C2 = CATS.concat([{ id: 'e_loan', kind: 'exp', name: 'הלוואות', beh: 'loan' }, { id: 'e_cc', kind: 'exp', name: 'אשראי', beh: 'cc' }]);
    const tx = [
      { id: 'v1', t: 'exp', cat: 'e_sup', date: '2026-11-02', amt: 1180 }, // עם חשבונית – נספרת
      { id: 'v2', t: 'exp', cat: 'e_loan', date: '2026-11-03', amt: 2000 },
      { id: 'v3', t: 'exp', cat: 'e_cc', date: '2026-11-04', amt: 1180 },
      { id: 'v4', t: 'exp', cat: 'e_misc', date: '2026-11-05', amt: 118, coa: 'c1' }, // קופה ישנה: coa בלי await ובלי ni → בלי חשבונית
      { id: 'v5', t: 'exp', cat: 'e_misc', date: '2026-11-06', amt: 236, coa: 'c2', ni: 0 }, // ni:0 – סומן "יש חשבונית" → נספרת
      { id: 'v6', t: 'exp', cat: 'e_misc', date: '2026-11-07', amt: 354, coa: 'c3', await: 1 }, // ממתין לחשבונית
      { id: 'v7', t: 'exp', cat: 'e_misc', date: '2026-11-08', amt: 59, ni: 1 },
    ];
    const V = AC.vat({ cats: C2, tx }, Object.assign({ rate: 18 }, NOV));
    assert.equal(V.expBase, 1416, 'רק v1 ו-v5'); assert.equal(V.inp, 216); assert.equal(V.nExp, 2);
    assert.deepEqual([V.ex.lc, V.ex.lcN], [3180, 2]);
    assert.deepEqual([V.ex.noInv, V.ex.noInvN], [531, 3]);
  });
  it('תקופות: דו-חודשי קבוע (ינואר–פברואר…), התקופה האחרונה שהסתיימה חוצה שנה, רבעון ושנה', () => {
    assert.deepEqual(AC.lastVat('m2', '2027-01'), { from: '2026-11', to: '2026-12' });
    assert.deepEqual(AC.lastVat('m2', '2027-02'), { from: '2026-11', to: '2026-12' });
    assert.deepEqual(AC.lastVat('m2', '2027-03'), { from: '2027-01', to: '2027-02' });
    assert.deepEqual(AC.lastVat('m1', '2027-01'), { from: '2026-12', to: '2026-12' });
    assert.deepEqual(AC.shift('m2', { from: '2026-11', to: '2026-12' }, 1), { from: '2027-01', to: '2027-02' });
    assert.deepEqual(AC.per('q', '2026-11'), { from: '2026-10', to: '2026-12' });
    assert.deepEqual(AC.per('y', '2026-11'), { from: '2026-01', to: '2026-12' });
    const V = AC.vat(D, { from: '2026-11', to: '2026-12', rate: 18, nv: ['e_tax'] });
    assert.equal(V.incBase, 1652, 'נובמבר–דצמבר: 1062 + 590');
    assert.equal(AC.vat(D, { from: '2027-01', to: '2027-02', rate: 18 }).incBase, 2360, 'ינואר 2027 – בתקופה החדשה בלבד');
  });
  it('CSV: BOM, גרש לפני תא שמתחיל ב-= (נגד נוסחאות), מספר שלילי נשאר מספר', () => {
    const c = AC.csv(['a', 'b'], [['=HYPERLINK("x")', -5], ['שלום, עולם', 1]]);
    assert.ok(c.startsWith('\ufeff'));
    assert.ok(c.includes('"\'=HYPERLINK(""x"")",-5'));
    assert.ok(c.includes('"שלום, עולם",1'));
  });
  it('ZIP: נקרא חזרה, שמות בעברית, CRC תקין', () => {
    const z = Z.zip([{ name: 'דוח.csv', buf: 'א'.repeat(500) }, { name: 'x/a.pdf', buf: Buffer.from('%PDF-1.4'), store: true }]);
    const u = Z.unzip(z);
    assert.deepEqual(u.map((f) => f.name), ['דוח.csv', 'x/a.pdf']);
    assert.equal(u[0].buf.toString('utf8'), 'א'.repeat(500));
  });
  it('שאלון: g.002 / g.106 / g.107 / g.113 → acctOf; "לא יודע" ושאלה מוסתרת לא נספרים', () => {
    const I = OC.index(OC.load());
    assert.deepEqual(OC.acctOf(I, { 'g.002': 'murshe', 'g.106': 'm2', 'g.107': 'yes', 'g.109': 'ext', 'g.113': 'CPA@Office.Example' }), { st: 'murshe', freq: 'm2', nvInc: true, mail: 'cpa@office.example' });
    assert.deepEqual(OC.acctOf(I, { 'g.002': 'patur', 'g.106': 'm2', 'g.109': 'ext', 'g.113': 'cpa@office.example' }), { st: 'patur', mail: 'cpa@office.example' }, 'עוסק פטור – שאלת התדירות מוסתרת ולא נספרת');
    assert.deepEqual(OC.acctOf(I, { 'g.002': 'company', 'g.106': 'dk', 'g.109': 'none', 'g.113': 'cpa@office.example' }), { st: 'murshe' }, 'g.113 מוסתר כשאין רו"ח; dk לא נספר');
    assert.deepEqual(OC.acctOf(I, { 'g.002': 'amuta' }), {});
    assert.ok(OC.result(I, { 'g.106': 'm1' }, {}).acct, 'result מחזיר גם acct (נשמר ב-acctcfg/main.onb בפתיחה)');
  });
});

describe('2. הרשאות וחוקים', () => {
  it('עובד, מנהל עם הגבלת סניפים, אורח, מנהל של עסק אחר – נדחים; מנהל־על בתוך העסק – מותר', async () => {
    assert.equal((await call(EMP, { op: 'status' })).reason, 'manager-only');
    assert.equal((await call(EMP, Object.assign({ op: 'part', inc: ALL }, NOV))).reason, 'manager-only');
    assert.equal((await call(EMP, Object.assign({ op: 'send', inc: ALL, reqId: 'rq_emp_00001' }, NOV))).reason, 'manager-only');
    assert.equal((await call(MBR, { op: 'status' })).reason, 'br-limited');
    assert.equal((await call(null, { op: 'status' })).code, 'unauthenticated');
    assert.equal((await call(MB, { op: 'status', bizId: A })).reason, 'foreign-biz');
    const s = await call(SUPER, { op: 'status', bizId: A });
    assert.ok(s.ok, JSON.stringify(s)); assert.equal(s.r.name, 'מאפיית הדגמה');
    assert.equal((await call(MGR, { op: 'nope' })).reason, 'bad-op');
    assert.equal((await call(MGR, { op: 'status', x: 1 })).reason, 'bad-input');
  });
  it('החוקים: acctcfg ו-acctlog סגורים לאפליקציה – גם למנהל (בעסק ובשורש)', async () => {
    await put(`b/${A}/acctcfg/main`, { mail: ACC }); await put(`b/${A}/acctlog/x`, { kind: 'send' }); await put('acctcfg/main', { mail: ACC }); await put('acctlog/x', { kind: 'send' });
    const m = env.authenticatedContext(MGR, { email: 'm@x.example' }).firestore();
    const lp = env.authenticatedContext(LPM, { email: 'lp@x.example' }).firestore();
    await assertFails(m.doc(`b/${A}/acctcfg/main`).get());
    await assertFails(m.doc(`b/${A}/acctlog/x`).get());
    await assertFails(m.doc(`b/${A}/acctcfg/main`).set({ mail: 'evil@x.example' }));
    await assertFails(m.collection(`b/${A}/acctlog`).doc('y').set({ kind: 'send' }));
    await assertFails(lp.doc('acctcfg/main').get());
    await assertFails(lp.doc('acctlog/x').get());
    await assertFails(lp.doc('acctcfg/main').set({ mail: 'evil@x.example' }));
  });
  it('קלט: תקופה מעל 12 חודשים, בלי סימונים, סימון לא מוכר, אופן לא מוכר – נדחים', async () => {
    assert.equal((await call(MGR, { op: 'build', from: '2026-01', to: '2027-01', inc: ALL })).reason, 'bad-period');
    assert.equal((await call(MGR, { op: 'build', from: '2026-12', to: '2026-11', inc: ALL })).reason, 'bad-period');
    assert.equal((await call(MGR, Object.assign({ op: 'build', inc: [] }, NOV))).reason, 'bad-inc');
    assert.equal((await call(MGR, Object.assign({ op: 'build', inc: ['evil'] }, NOV))).reason, 'bad-inc');
    assert.equal((await call(MGR, Object.assign({ op: 'build', inc: ALL, mode: 'x' }, NOV))).reason, 'bad-mode');
    assert.equal((await call(MGR, Object.assign({ op: 'build', inc: ALL, to2: 1 }, NOV))).reason, 'bad-input');
  });
});

describe('3. בידוד בין עסקים', () => {
  it('החבילה של A – רק מהגיבוי של A (חשבונית, תלוש, דף בנק, הכנסות); אין שום סימן של B או של השורש', async () => {
    const { r, files } = await unz(MGR, Object.assign({ inc: ALL }, { from: '2026-11', to: '2026-12' }));
    const all = txt(files);
    assert.ok(all.includes('INVOICE-A') && all.includes('SLIP-A') && all.includes('JPEG-STATEMENT-A') && all.includes('MARKER-A'), all.slice(0, 500));
    assert.ok(!/INVOICE-B|SLIP-B|STATEMENT-B|MARKER-B|INVOICE-LP|MARKER-LP/.test(all), 'נתונים של עסק אחר בחבילה');
    const names = files.map((f) => f.name);
    for (const n of ['קרא-אותי.txt', 'רווח-והפסד_2026-11_2026-12.csv', 'סיכום-מעמ_2026-11_2026-12.csv', 'הכנסות_2026-11_2026-12.csv', 'משכורות_2026-11_2026-12.csv', 'שעון-נוכחות_2026-11.csv', 'שעון-נוכחות_2026-12.csv', 'דפי-בנק/שורות_2026-11_2026-12.csv']) assert.ok(names.includes(n), n + ' חסר: ' + names.join(' | '));
    assert.ok(names.some((n) => /^חשבוניות-הוצאה\/2026-11-10_ספק קמח_1001\.pdf$/.test(n)), names.join(' | '));
    assert.ok(names.some((n) => /^תלושים\/2026-11_דנה\.pdf$/.test(n)));
    assert.ok(names.some((n) => /^דפי-בנק\/12-345-678_2026-11-01_2026-11-30\.jpg$/.test(n)));
    assert.match(files.find((f) => f.name.startsWith('שעון-נוכחות_2026-11')).buf.toString('utf8'), /דנה,1,8\.5/);
    assert.equal(r.parts, 1);
    // B – רק של B
    const b = txt((await unz(MB, Object.assign({ inc: ALL }, { from: '2026-11', to: '2026-12' }))).files);
    assert.ok(b.includes('INVOICE-B') && !/INVOICE-A|MARKER-A|SLIP-A/.test(b));
    assert.ok(!b.includes('שעון-נוכחות'), 'בעסק B שעון הנוכחות כבוי');
  });
  it('לארג\' פעמי legacy – מהגיבוי בשורש בלבד', async () => {
    const lp = txt((await unz(LPM, Object.assign({ inc: ALL }, { from: '2026-11', to: '2026-12' }))).files);
    assert.ok(lp.includes('INVOICE-LP') && lp.includes('MARKER-LP'));
    assert.ok(!/INVOICE-A|INVOICE-B|MARKER-A|MARKER-B/.test(lp));
    assert.ok(!lp.includes('שעון-נוכחות'), 'legacy – בלי שעון נוכחות');
  });
  it('מפת הקבצים בגיבוי עם נתיב זר (../ או מסמך של עסק אחר) – הקובץ לא נקרא ולא נכלל', async () => {
    const m = await get(`b/${A}/bk/meta`); const meta = JSON.parse(m.data);
    meta.files['fa_A'] = { d: '../../' + B + '/bk/f_fa_B', n: 1 };
    await put(`b/${A}/bk/meta`, { data: JSON.stringify(meta), owner: 'x' });
    const { r, files } = await unz(MGR, Object.assign({ inc: ['inv'] }, NOV));
    assert.ok(!txt(files).includes('INVOICE-B'));
    assert.equal(files.filter((f) => f.name.startsWith('חשבוניות-הוצאה/')).length, 0);
    assert.match(files.find((f) => f.name === 'קרא-אותי.txt').buf.toString('utf8'), /1 קבצים לא נמצאו בגיבוי/);
    assert.equal(r.parts, 1);
  });
  it('בלי גיבוי בענן – no-backup', async () => {
    await prep((d) => d.doc(`b/${A}/bk/meta`).delete());
    assert.equal((await call(MGR, Object.assign({ op: 'build', inc: ALL }, NOV))).reason, 'no-backup');
  });
});

describe('4. הגדרות', () => {
  it('מהשאלון כשהמנהל לא שמר; מה שהמנהל שמר גובר; עוסק פטור → בחבילה "אין דיווח מע"מ"', async () => {
    await put(`b/${A}/acctcfg/main`, { onb: { freq: 'm2', st: 'patur', mail: ACC, nvInc: true, at: 1 } });
    let s = await call(MGR, { op: 'status' });
    assert.deepEqual([s.r.cfg.freq, s.r.cfg.patur, s.r.cfg.mail, s.r.cfg.src.freq, s.r.cfg.src.mail], ['m2', true, ACC, 'onb', 'onb']);
    const f = (await unz(MGR, Object.assign({ inc: ['vat'] }, NOV))).files.find((x) => x.name.startsWith('סיכום-מעמ'));
    assert.match(f.buf.toString('utf8'), /עוסק פטור – אין דיווח מע""מ/);
    s = await call(MGR, { op: 'setCfg', freq: 'm1', st: 'murshe', rate: 17, nv: ['e_tax', 'e_tax'] });
    assert.ok(s.ok, JSON.stringify(s));
    assert.deepEqual([s.r.cfg.freq, s.r.cfg.patur, s.r.cfg.rate, s.r.cfg.nv, s.r.cfg.src.freq, s.r.cfg.mail], ['m1', false, 17, ['e_tax'], 'mgr', ACC]);
    assert.equal((await get(`b/${A}/acctcfg/main`)).onb.freq, 'm2', 'תשובת השאלון לא נמחקה');
    const v = (await unz(MGR, Object.assign({ inc: ['vat'] }, NOV))).files.find((x) => x.name.startsWith('סיכום-מעמ')).buf.toString('utf8');
    assert.match(v, /לא מאומת – לבדוק מול רו""ח/);
    assert.match(v, /הכנסות בלי מע""מ \(ייצוא וכו'\)/, 'g.107 מהשאלון – הערה, בלי להמציא שדה');
    assert.equal((await call(MGR, { op: 'setCfg', mail: 'not-mail' })).reason, 'bad-mail');
    assert.equal((await call(MGR, { op: 'setCfg', freq: 'm3' })).reason, 'bad-freq');
    assert.equal((await call(MGR, { op: 'setCfg', rate: 120 })).reason, 'bad-rate');
    assert.equal((await call(MGR, { op: 'setCfg' })).reason, 'bad-input');
  });
  it('שיעור מע"מ ברירת מחדל מהזמנות (ordcfg/main.vat), אחרת 18', async () => {
    assert.equal((await call(MGR, { op: 'status' })).r.cfg.rate, 18);
    await put(`b/${A}/ordcfg/main`, { vat: 17 });
    assert.equal((await call(MGR, { op: 'status' })).r.cfg.rate, 17);
  });
});

describe('5. שליחה ושיתוף', () => {
  const fakeRes = () => ({ code: 0, headers: {}, body: '', headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = b; this.headersSent = true; return this; } });
  async function connect(uid) {
    const r = await call(uid, { op: 'gmConnect' });
    assert.ok(r.ok, JSON.stringify(r));
    const u = new URL(r.r.url);
    assert.deepEqual(u.searchParams.get('scope').split(' ').sort(), ['https://www.googleapis.com/auth/gmail.send', 'email', 'openid'].sort());
    assert.match(u.searchParams.get('redirect_uri'), /\/spOAuthCb$/);
    const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope'), email: SHOP });
    const first = fakeRes(); await SG.handleCb({ method: 'GET', query: { state: u.searchParams.get('state'), code }, originalUrl: '/spOAuthCb' }, first);
    assert.equal(first.code, 200, first.body); assert.ok(first.body.includes('לשליחת החבילה לרו&quot;ח'), first.body.slice(0, 300));
    const tok = /name="tok" value="([A-Za-z0-9_-]{43})"/.exec(first.body)[1];
    const res = fakeRes(); await SG.handleCb({ method: 'POST', body: { tok, ok: '1' }, originalUrl: '/spOAuthCb' }, res);
    assert.equal(res.code, 200, res.body);
  }
  const mails = () => GO.state.sent.filter((s) => s.upload);
  it('חיבור Gmail לעסק בלי ספיישל פרינט ובלי מזכירה; האסימון מוצפן ב-private/acct_gsend; ספיישל פרינט לא מושפע', async () => {
    await connect(MGR);
    const tok = await get(`b/${A}/private/acct_gsend`);
    assert.ok(tok && tok.box);
    const rt = Object.keys(GO.state.rts)[0];
    assert.ok(!JSON.stringify(tok).includes(rt));
    const s = await call(MGR, { op: 'status' });
    assert.deepEqual([s.r.gm.addr, s.r.gm.st, s.r.configured], [SHOP, 'ok', true]);
    assert.equal(await get(`b/${A}/spcfg/main`), null);
    assert.equal(await get(`b/${A}/private/sp_gsend`), null);
    assert.equal((await coll(`b/${A}/acctlog`)).filter((x) => x.kind === 'gmOn').length, 1);
    assert.equal((await call(EMP, { op: 'gmConnect' })).reason, 'manager-only');
    assert.equal((await call(SUPER, { op: 'gmConnect', bizId: A })).reason, 'not-manager');
  });
  it('שליחה: רק למייל הרו"ח השמור, מ-Gmail של העסק, עם ZIP; אותו reqId – לא שוב; יומן; בלי Gmail – not-connected; בלי מייל – no-mail', async () => {
    const sp = Object.assign({ op: 'send', inc: ALL }, NOV);
    assert.equal((await call(MGR, Object.assign({ reqId: 'rq_nc_000001' }, sp))).reason, 'not-connected');
    await connect(MGR);
    assert.equal((await call(MGR, Object.assign({ reqId: 'rq_nm_000001' }, sp))).reason, 'no-mail');
    assert.equal((await call(MGR, Object.assign({ reqId: 'rq_to_000001', mail: 'evil@x.example' }, sp))).reason, 'bad-input', 'אין כתובת נמען בקלט');
    await call(MGR, { op: 'setCfg', mail: ACC });
    const b = await call(MGR, Object.assign({}, sp, { op: 'build' }));
    assert.ok(b.ok); assert.equal(b.r.man.mail, ACC); assert.equal(b.r.man.toM, '2026-11'); assert.equal(b.r.gm.addr, SHOP); assert.equal(mails().length, 0, 'build לא שולח');
    const r = await call(MGR, Object.assign({ reqId: 'rq_ok_000001' }, sp));
    assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.r.sent, 1); assert.equal(r.r.to, ACC);
    assert.equal(mails().length, 1);
    const raw = mails()[0].raw;
    assert.match(raw, new RegExp('^To: ' + ACC.replace(/\./g, '\\.'), 'm'));
    assert.match(raw, new RegExp('^From: .*<' + SHOP.replace(/\./g, '\\.') + '>', 'm'));
    assert.match(raw, /Content-Type: application\/zip/);
    const b64 = /Content-Type: application\/zip[\s\S]*?\r\n\r\n([A-Za-z0-9+/=\r\n]+)\r\n--/.exec(raw)[1].replace(/\r\n/g, '');
    const inz = txt(Z.unzip(Buffer.from(b64, 'base64')));
    assert.ok(inz.includes('INVOICE-A') && !inz.includes('INVOICE-B'));
    assert.equal((await call(MGR, Object.assign({ reqId: 'rq_ok_000001' }, sp))).r.dup, true);
    assert.equal(mails().length, 1, 'לא נשלח שוב');
    const L = (await coll(`b/${A}/acctlog`)).filter((x) => x.kind === 'send');
    assert.equal(L.length, 1); assert.deepEqual([L[0].ok, L[0].to, L[0].from, L[0].toM, L[0].by, L[0].inc.length], [true, ACC, '2026-11', '2026-11', MGR, 6]);
    const st = await call(MGR, { op: 'status' });
    assert.ok(st.r.log.some((x) => x.kind === 'send' && x.ok && x.to === ACC));
  });
  it('חבילה גדולה: מתפצלת לכמה מיילים (כל אחד עד המגבלה); מעל 5 חלקים – too-big', async () => {
    await connect(MGR); await call(MGR, { op: 'setCfg', mail: ACC });
    const old = X.PART.mail;
    try {
      X.PART.mail = 1; // מגבלה זעירה לבדיקה: הדוחות בחלק אחד, וכל קובץ בחלק משלו
      const r = await call(MGR, Object.assign({ op: 'send', reqId: 'rq_big_00001', inc: ['inv', 'pay', 'bank', 'pl'] }, NOV));
      assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.r.sent, 4);
      assert.equal(mails().length, 4);
      assert.ok(mails().every((m) => /Subject: /.test(m.raw)));
      const dataBig = dataOf('A');
      for (let i = 0; i < 6; i++) dataBig.tx.push({ id: 'bx' + i, t: 'exp', cat: 'e_sup', sub: 's_flour', date: '2026-11-1' + i, amt: 10, file: 'fa_A' });
      await putBk(`b/${A}/`, dataBig, filesOf('A'));
      assert.equal((await call(MGR, Object.assign({ op: 'build', inc: ['inv'] }, NOV))).reason, 'too-big');
    } finally { X.PART.mail = old; }
  });
  it('שיתוף מהטלפון (part): ZIP כ-base64, נרשם ביומן; חלק לא קיים – bad-part', async () => {
    const { r, files } = await unz(MGR, Object.assign({ inc: ['pl', 'inc'] }, NOV));
    assert.match(r.name, /^מאפיית הדגמה_לרוח_2026-11\.zip$/);
    assert.deepEqual(files.map((f) => f.name).sort(), ['הכנסות_2026-11.csv', 'קרא-אותי.txt', 'רווח-והפסד_2026-11.csv'].sort());
    const pl = files.find((f) => f.name.startsWith('רווח')).buf.toString('utf8');
    assert.match(pl, /רווח בפועל,,-4946/); assert.match(pl, /רווח כולל צפוי,,-5346,צפוי/); assert.match(pl, /הוצאה קבועה – צפוי,חשמל · נובמבר 2026,400/);
    const pp = (await unz(MGR, Object.assign({ inc: ['pl'], mode: 'pay' }, NOV))).files.find((f) => f.name.startsWith('רווח')).buf.toString('utf8');
    assert.match(pp, /רווח בפועל,,-4356/); assert.match(pp, /לפי תאריך תשלום/);
    assert.equal((await coll(`b/${A}/acctlog`)).filter((x) => x.kind === 'share').length, 2);
    assert.equal((await call(MGR, Object.assign({ op: 'part', i: 3, inc: ['pl'] }, NOV))).reason, 'bad-part');
  });
  it('ביטול אצל Google רק כשאף שירות אחר בעסק לא משתמש באותה כתובת (חבילה / ספיישל פרינט / מזכירה)', async () => {
    const G = require('../functions/lib/sec-google');
    const T = require('../functions/lib/tenant');
    const { getFirestore } = require(require.resolve('firebase-admin/firestore', { paths: [path.join(__dirname, '..', 'functions')] }));
    const putSp = () => prep(async (d) => {
      await d.doc(`b/${A}`).set({ features: { clock: true, sp: true } }, { merge: true });
      await d.doc(`b/${A}/spcfg/main`).set({ gm: { addr: SHOP, st: 'ok', at: 1, by: MGR } });
      await d.doc(`b/${A}/private/sp_gsend`).set({ box: G.seal(process.env.SEC_GOOGLE_KEY, A, 'private/sp_gsend', { rt: 'sp-fake-rt' }), at: 1 });
    });
    await connect(MGR); await putSp();
    // המזכירה (acctInUse) מכירה את החבילה ואת ספיישל פרינט; skip – השירות שמנתקים
    const inUse = require('../functions/secretary-google')._core.acctInUse, db = T.prefixed(getFirestore(), `b/${A}/`);
    assert.equal(await inUse(db, A, SHOP, { box: 'x' }), true);
    assert.equal(await inUse(db, A, SHOP, { sp: true }), true, 'החבילה עדיין מחוברת');
    assert.equal(await inUse(db, A, SHOP, { sp: true, acct: true }), false);
    assert.equal(await inUse(db, A, 'other@x.example', {}), false);
    // ניתוק ספיישל פרינט כשהחבילה על אותה כתובת – לא מבטלים אצל Google
    const d1 = await SG.call.spGmail(req(MGR, { op: 'disconnect' }));
    assert.ok(d1.ok && !d1.revoked); assert.equal(GO.state.revoked.length, 0);
    assert.equal((await call(MGR, { op: 'status' })).r.gm.st, 'ok', 'החבילה נשארה מחוברת');
    // ניתוק החבילה כשספיישל פרינט על אותה כתובת – לא מבטלים
    await putSp();
    assert.equal((await call(MGR, { op: 'gmOff' })).r.revoked, false); assert.equal(GO.state.revoked.length, 0);
    // "לא לחבר" בזרימת החבילה כשספיישל פרינט על אותה כתובת – לא מבטלים
    const cancel = async () => {
      const u = new URL((await call(MGR, { op: 'gmConnect' })).r.url);
      const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope'), email: SHOP });
      const first = fakeRes(); await SG.handleCb({ method: 'GET', query: { state: u.searchParams.get('state'), code }, originalUrl: '/spOAuthCb' }, first);
      const tok = /name="tok" value="([A-Za-z0-9_-]{43})"/.exec(first.body)[1];
      const res = fakeRes(); await SG.handleCb({ method: 'POST', body: { tok, ok: '0' }, originalUrl: '/spOAuthCb' }, res);
      assert.equal(res.code, 200, res.body);
    };
    await cancel(); assert.equal(GO.state.revoked.length, 0);
    // אחרי שספיישל פרינט נותק – אין שימוש אחר, ו"לא לחבר" כן מבטל
    await prep(async (d) => { await d.doc(`b/${A}/spcfg/main`).delete(); await d.doc(`b/${A}/private/sp_gsend`).delete(); });
    await cancel(); assert.equal(GO.state.revoked.length, 1);
  });
  it('מכסה יומית: 10 שליחות ושיתופים יחד, בטרנזקציה – גם שתי שליחות במקביל לא עוברות', async () => {
    await connect(MGR); await call(MGR, { op: 'setCfg', mail: ACC });
    const q = `b/${A}/acctlog/q_` + new Date().toISOString().slice(0, 10);
    await put(q, { n: 8 });
    assert.ok((await call(MGR, Object.assign({ op: 'part', i: 0, inc: ['pl'] }, NOV))).ok, 'שיתוף נספר');
    assert.equal((await get(q)).n, 9);
    const sp = Object.assign({ op: 'send', inc: ['pl'] }, NOV);
    const rs = await Promise.all([call(MGR, Object.assign({ reqId: 'rq_qa_000001' }, sp)), call(MGR, Object.assign({ reqId: 'rq_qb_000001' }, sp))]);
    assert.equal(rs.filter((r) => r.ok && r.r.sent === 1).length, 1, JSON.stringify(rs));
    assert.equal(rs.filter((r) => r.reason === 'rate').length, 1);
    assert.equal(mails().length, 1); assert.equal((await get(q)).n, 10);
    assert.equal((await call(MGR, Object.assign({ op: 'part', i: 0, inc: ['pl'] }, NOV))).reason, 'rate');
    assert.ok(!(await call(MGR, { op: 'status' })).r.log.some((x) => !x.kind), 'מונה המכסה לא מופיע ביומן');
  });
  it('ניתוק: האסימון נמחק; שליחה אחרי ניתוק – not-connected', async () => {
    await connect(MGR); await call(MGR, { op: 'setCfg', mail: ACC });
    assert.ok((await call(MGR, { op: 'gmOff' })).ok);
    assert.equal(await get(`b/${A}/private/acct_gsend`), null);
    assert.equal((await call(MGR, { op: 'status' })).r.gm, null);
    assert.equal((await call(MGR, Object.assign({ op: 'send', reqId: 'rq_off_00001', inc: ['pl'] }, NOV))).reason, 'not-connected');
  });
});
