'use strict';
// קבלה אוטומטית מאסמכתא של לקוח (16.12.2026, סבב 1): secretary-pa.js דרך workIn של תור החשבוניות (secretary-inv.js), rcCore עם o.pa,
// setArCfg {pa}, ושליחה בערוץ המקור. מול אמולטור auth+firestore+storage, בתוך התהליך. המודל – פונקציה מדומה (o.payproof / o.classify),
// מייל – transport מדומה (lib/ar-send deps), ווטסאפ – שליחה מדומה (_t.send). אין שום שליחה אמיתית.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.SEC_INV_TEST_NOQUEUE = '1';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const H = require('./helpers');

const A = 'biz-pa', B = 'biz-pb';
const M1 = 'pa_m1', M2 = 'pa_m2', E1 = 'pa_e1', MB = 'pa_mb';
const CUST = 'moshe@cust.example', CTS = 'acct@cust.example', BOSS = 'boss@pa-biz.example';
const PHONE = '0541111111', WA_FROM = '972541111111';
let env, T, C, INV, SP, AR, ARX, TH, SEQ = 0, CLS = 0, PAI = 0;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data, merge) { await prep((d) => d.doc(p).set(data, merge ? { merge: true } : {})); }
async function del(p) { await prep((d) => d.doc(p).delete()); }
async function noPa() { const c = await get(`b/${A}/arcfg/main`); delete c.pa; await put(`b/${A}/arcfg/main`, c); } // arcfg/main בלי השדה pa (כמו עסק קיים)
async function inBiz(biz, fn) { const b = await T.loadBiz(biz); return T.runInBiz({ bizId: biz, prefix: T.bizPrefix(b), biz: b }, () => fn(T.tdb())); }
const dayIL = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const W = (uid, biz) => ({ uid, role: 'manager', bizId: biz || A, mine: null });
const jpg = () => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('JFIF proof ' + (++SEQ) + ' ' + Date.now()), Buffer.alloc(300, 7)]);
const midOf = (gid) => 'g' + crypto.createHash('sha256').update(gid).digest('hex').slice(0, 40);
let REFN = 100000;
// החלטה 8: פרטי הבנק של העסק (arcfg/main.bank). ברירת המחדל באסמכתא – העברה בנקאית לחשבון הזה (כל הבדיקות הקודמות רצות עם פרטים תואמים)
const BANK = { bankName: 'לאומי', branch: '812', acct: '45678877', holder: 'עסק בדיקה בע"מ' };
const AI = (o) => Object.assign({ method: 'transfer', amt: 1170, cur: 'ILS', date: dayIL(Date.now()), payer: 'משה כהן', ref: String(++REFN), via: 'bank', toBank: 'לאומי', toBranch: '812', toAcct: '45678877', toName: 'עסק בדיקה בע"מ' }, o || {}); // מספר אסמכתא שונה בכל אסמכתא
const UNK = { type: 'unknown', type_confidence: 0.3, fields: {}, confidence: {} };

// מייל המסמכים: transport מדומה. ווטסאפ: שליחה מדומה
let sent = [], waSent = [];
const MAILDEPS = { secrets: () => ({ user: 'docs@pa-biz.example', pass: 'dummy-pass-1234' }), smtp: () => ({ host: 'smtp.example.com', port: '465', from: 'docs@pa-biz.example' }),
  transport: () => ({ sendMail: async (m) => { sent.push(m); return { messageId: 'x' }; }, close() {} }) };
const WASEND = async (tok, pnid, to, payload) => { waSent.push({ pnid, to, payload }); return { wamid: 'wamid.' + waSent.length }; };

async function seedBiz(d, b, biz, mgr) {
  const ver = C.CONSENT_VER;
  b.set(d.doc('b/' + biz), { name: biz, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true, secretary: true, scan: true } });
  b.set(d.doc(`b/${biz}/admins/${mgr}`), { email: mgr === M1 ? BOSS : mgr + '@x.invalid' });
  b.set(d.doc(`b/${biz}/staff/${mgr}`), { name: mgr, role: 'manager', active: true });
  b.set(d.doc(`b/${biz}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, mgr: { [mgr]: { cv: ver, ca: 1, nm: 'רותי', ad: 'f' } } });
  b.set(d.doc(`b/${biz}/sec_perm/${mgr}`), { perm: { doc: { m: 'auto', t: 1 }, mail: { m: 'auto', t: 1 } } });
  b.set(d.doc(`b/${biz}/sec_cfg/wa`), { pnid: '1110001', num: '97230000000', stop: { on: false } });
  b.set(d.doc(`b/${biz}/ordcfg/main`), { vat: 18 });
  b.set(d.doc(`b/${biz}/arcfg/main`), { on: true, name: 'עסק בדיקה', bn: '512345678', mail: 'biz@pa-biz.example', pa: { on: true, uid: mgr, at: 1, by: mgr, fail: 0 }, bank: BANK });
  b.set(d.doc(`b/${biz}/arcfg/off`), { on: true, bt: 'osek' }); // מצב רשמי
  b.set(d.doc(`b/${biz}/cust/c1`), { name: 'משה כהן', bn: 'משה כהן בע"מ', vat: '515555555', wholesale: true, terms: { b: 'eom', d: 30 }, phone: PHONE, phx: [PHONE], mail: CUST,
    cts: [{ n: 'הנהלת חשבונות', mail: CTS }, { n: 'בעל העסק', mail: BOSS }], at: 1, upd: 1, x: {} });
  b.set(d.doc(`b/${biz}/cust/c2`), { name: 'דנה', phone: '0542222222', mail: 'dana@cust.example', wholesale: true, terms: { b: 'eom', d: 30 }, at: 1, upd: 1, x: {} });
}
async function seed() {
  await env.clearFirestore();
  CLS = 0; PAI = 0; sent = []; waSent = [];
  await prep(async (d) => {
    const b = d.batch();
    await seedBiz(d, b, A, M1);
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: 'm2@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'עובד', role: 'employee', active: true });
    await seedBiz(d, b, B, MB);
    for (const [u, biz, role] of [[M1, A, 'admin'], [M2, A, 'admin'], [E1, A, 'worker'], [MB, B, 'admin']]) b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    await b.commit();
  });
}
// חשבונית מס פתוחה ללקוח (docDirect – כמו המזכירה)
let RQ = 0;
const invOf = (amt, cust, biz) => inBiz(biz || A, () => AR.docDirect(W(biz === B ? MB : M1, biz), { reqId: 'seedinv' + (++RQ) + 'x' + Date.now().toString(36), cust: cust || 'c1', t: 'inv', vm: 'inc', lines: [{ n: 'שירות', q: 1, p: amt }], skipAlloc: true }));

// קובץ שהגיע (מייל / ווטסאפ) → ingest → workIn עם מודלים מדומים. o: { ch, from, auth, st (sec_in), ai, cls, buf, biz, now, secIn:false }
async function arrive(o) {
  const opt = o || {};
  const biz = opt.biz || A;
  const ch = opt.ch || 'mail';
  const gid = opt.gid || ('gid' + (++SEQ) + 'x' + Date.now().toString(36));
  const from = opt.from || (ch === 'mail' ? CUST : WA_FROM);
  if (ch === 'mail' && opt.secIn !== false) await put(`b/${biz}/sec_in/${midOf(gid)}`, { ch: 'mail', gid, from, auth: opt.auth !== false, st: opt.st || 'new', t: Date.now() });
  const buf = opt.buf || jpg();
  return inBiz(biz, async (db) => {
    const r = await INV.ingest(db, Object.assign({ ch, from, name: 'משה', inId: ch === 'mail' ? gid : 'wamid.in' + SEQ, fn: 'proof.jpg', buf }, ch === 'mail' ? { auth: opt.auth !== false } : {}, opt.now ? { now: opt.now } : {}));
    let w = null;
    if (!r.bad && !r.long && !r.dup) {
      w = await INV.workIn(r.id, {
        payproof: async () => { PAI++; return typeof opt.ai === 'function' ? opt.ai() : opt.ai === undefined ? AI() : opt.ai; },
        classify: async () => { CLS++; return opt.cls || UNK; },
      });
    }
    return { id: r.id, r, w, mid: midOf(gid), gid, q: (await db.doc('sec_inv/' + r.id).get()).data() };
  });
}
const rcs = async (biz) => (await coll(`b/${biz || A}/ardoc`)).filter((x) => x.t === 'rc');
const notes = (uid, biz) => coll(`b/${biz || A}/sec_note/${uid || M1}/n`);
const proofOf = async (id, biz) => get(`b/${biz || A}/arproof/pa${id.slice(1, 39)}`);
// לא הופקה קבלה: אין קבלה, אין שליחה, האסמכתא נשמרה עם הסיבה, התראה עם הסיבה, הרשומה בתור הספקים נסגרה כאסמכתא
async function toMgr(f, why) {
  assert.equal((await rcs()).length, 0, 'אין קבלה');
  assert.equal(sent.length + waSent.length, 0, 'אין שליחה');
  assert.equal(f.w.notInv, 'payproof', JSON.stringify(f.w));
  assert.equal(f.w.pa, 'mgr');
  assert.ok(f.w.why.includes(why), 'סיבה ' + why + ' ב-' + JSON.stringify(f.w.why));
  const p = await proofOf(f.id);
  assert.ok(p, 'האסמכתא נשמרה');
  assert.equal(p.pa.st, 'mgr'); assert.ok(p.pa.why.includes(why)); assert.ok(!p.used);
  const nt = (await notes()).find((v) => v.key === 'pa|' + f.w.pf);
  assert.ok(nt, 'התראה למנהל');
  assert.ok(nt.body.includes('לא הופקה קבלה לבד'));
  assert.equal(f.q.st, 'rej'); assert.equal(f.q.notInv, 'payproof'); assert.equal(f.q.rejBy, 'auto');
  assert.equal(CLS, 0, 'בלי זיהוי של תור הספקים');
  return nt;
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  T = require('../functions/lib/tenant.js');
  C = require('../functions/secretary.js')._core;
  INV = require('../functions/secretary-inv.js')._core;
  SP = require('../functions/secretary-pa.js');
  ARX = require('../functions/ar.js');
  AR = ARX._core;
  TH = require('../functions/secretary-th.js');
  SP._t.mail = MAILDEPS; SP._t.send = WASEND;
});
after(async () => { SP._t.mail = null; SP._t.send = null; try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('(א) מייל: העברה בסכום מדויק של חשבונית פתוחה אחת → קבלה, שליחה, התראה', () => {
  it('קבלה אחת מוקצית לחשבונית, החשבונית שולמה, האסמכתא שימשה, נשלחה במייל לשולח, התראה למנהל', async () => {
    const inv = await invOf(1170);
    const f = await arrive();
    assert.equal(f.w.pa, 'rc', JSON.stringify(f.w));
    assert.equal(PAI, 1); assert.equal(CLS, 0);
    const L = await rcs();
    assert.equal(L.length, 1);
    const rc = L[0];
    assert.equal(rc.id, f.w.rc);
    assert.equal(rc.gross, 117000); assert.equal(rc.open, 0); assert.equal(rc.cust, 'c1'); assert.equal(rc.draft, false);
    assert.deepEqual(rc.pa, { proof: f.w.pf }); assert.equal(rc.proof, f.w.pf); assert.equal(rc.by, M1);
    assert.equal(rc.pay.m, 'transfer'); assert.match(rc.pay.conf, /^\d{6}$/);
    const iv = await get(`b/${A}/ardoc/${inv.id}`);
    assert.equal(iv.open, 0); assert.equal(iv.st, 'paid');
    const p = await proofOf(f.id);
    assert.equal(p.used, rc.id); assert.equal(p.by, M1); assert.equal(p.done, true);
    assert.deepEqual(p.src, { ch: 'mail', from: CUST, in: f.gid, inv: f.id });
    assert.equal(p.pa.st, 'rc'); assert.equal(p.pa.inv, inv.id); assert.equal(p.pa.amt, 117000); assert.equal(p.pa.rc, rc.id);
    assert.ok((await coll(`b/${A}/arproof/${f.w.pf}/p`)).length >= 1, 'עותק הקובץ נשמר');
    // נשלחה פעם אחת, לכתובת השולח (מהכרטיס), עם הקבלה כקובץ
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, CUST);
    assert.equal(sent[0].attachments.length, 1);
    assert.ok(((await get(`b/${A}/ardoc/${rc.id}`)).sent || []).some((s) => s.ch === 'mail' && s.ok && s.auto));
    const nt = (await notes()).find((v) => v.key === 'pa|' + rc.id);
    assert.ok(nt, 'התראה למנהל'); assert.ok(nt.body.includes('1,170') && nt.body.includes('#' + rc.no) && nt.body.includes('לבטל'), nt.body);
    assert.ok((await notes(M2)).some((v) => v.key === 'pa|' + rc.id) === false, 'רק מנהלים שאישרו את תנאי המזכירה');
    // תור הספקים: נסגר כ"לא חשבונית – אסמכתא של לקוח"
    assert.equal(f.q.st, 'rej'); assert.equal(f.q.notInv, 'payproof'); assert.equal(f.q.pf, f.w.pf);
    // מונה יומי נפרד
    const day = await get(`b/${A}/arcfg/pa_${C.dayKey(Date.now())}`);
    assert.equal(day.n, 1); assert.equal(day.c.c1, 1);
  });

  it('מייל של איש קשר בכרטיס (cts) מזוהה; כתובת ב-bml מזוהה', async () => {
    await invOf(1170);
    const f = await arrive({ from: CTS });
    assert.equal(f.w.pa, 'rc', JSON.stringify(f.w));
    assert.equal(sent[0].to, CTS);
    await put(`b/${A}/cust/c2`, { bml: 'a@x.invalid; Pay@Dana.Example' }, true);
    await invOf(500, 'c2');
    const g = await arrive({ from: 'pay@dana.example', ai: AI({ amt: 500 }) });
    assert.equal(g.w.pa, 'rc', JSON.stringify(g.w));
    assert.equal((await rcs()).filter((x) => x.cust === 'c2').length, 1);
  });

  it('(ב) אותו קובץ שוב – אין קבלה שנייה (גם בהגעה חוזרת וגם בהרצה חוזרת של הזיהוי)', async () => {
    await invOf(1170);
    const buf = jpg();
    const f = await arrive({ buf });
    assert.equal(f.w.pa, 'rc');
    const g = await arrive({ buf });
    assert.equal(g.r.dup, true); assert.equal(g.w, null);
    // הרצה חוזרת (למשל אחרי נפילה): אותו reqId → אותה קבלה, בלי שליחה נוספת
    await put(`b/${A}/sec_inv/${f.id}`, { st: 'q' }, true);
    const r2 = await inBiz(A, () => INV.workIn(f.id, { payproof: async () => AI(), classify: async () => UNK }));
    assert.equal(r2.pa, 'rc'); assert.equal(r2.rc, f.w.rc);
    assert.equal((await rcs()).length, 1);
    assert.equal(sent.length, 1, 'לא נשלח שוב');
  });

  it('נפילה אחרי שמירת האסמכתא ולפני ההחלטה → בהרצה החוזרת: למנהל, בלי זיהוי נוסף ובלי קבלה', async () => {
    await invOf(1170);
    const f = await arrive();
    // מצב "נפל באמצע": האסמכתא קיימת בלי החלטה ובלי שימוש, הרשומה בתור חזרה לזיהוי
    const pp = `b/${A}/arproof/${f.w.pf}`;
    const p = await get(pp); delete p.pa; delete p.used; delete p.usedAt; await put(pp, p);
    await put(`b/${A}/sec_inv/${f.id}`, { st: 'q' }, true);
    PAI = 0; sent = [];
    const r2 = await inBiz(A, () => INV.workIn(f.id, { payproof: async () => { PAI++; return AI(); }, classify: async () => { CLS++; return UNK; } }));
    assert.equal(r2.pa, 'mgr'); assert.deepEqual(r2.why, ['fail', 'retry']);
    assert.equal(PAI, 0); assert.equal(sent.length, 0);
    assert.equal((await rcs()).length, 1, 'רק הקבלה מהריצה הראשונה');
  });

  it('(ג) ₪1,169.99 מול חשבונית ₪1,170 → אין קבלה, התראה עם הסיבה', async () => {
    await invOf(1170);
    const f = await arrive({ ai: AI({ amt: 1169.99 }) });
    const nt = await toMgr(f, 'partial');
    assert.ok(nt.body.includes('תשלום חלקי'), nt.body);
  });
  it('עודף / שתי חשבוניות באותו סכום / סכום של שתיים / אין סכום', async () => {
    await invOf(1170);
    await toMgr(await arrive({ ai: AI({ amt: 1200 }) }), 'over');
    await seed(); await invOf(1170); await invOf(1170);
    await toMgr(await arrive(), 'multi-match');
    await seed(); await invOf(700); await invOf(470);
    await toMgr(await arrive(), 'multi-sum');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ amt: null }) }), 'amt');
  });
});

describe('(ד) מתג כבוי (ברירת מחדל) → תור הספקים בדיוק כמו קודם', () => {
  const strip = (q) => { const o = Object.assign({}, q); for (const k of ['t', 'src', 'rejAt', 'purgeAt', 'wk']) delete o[k]; return o; };
  it('כבוי / בלי שדה pa: בלי זיהוי אסמכתא, הזיהוי הרגיל רץ, והתוצאה זהה לריצה בלי הקוד החדש', async () => {
    await invOf(1170);
    const buf1 = jpg(), buf2 = jpg(), buf3 = jpg();
    await put(`b/${A}/arcfg/main`, { pa: { on: false, uid: M1, at: 1, by: M1 } }, true);
    const off = await arrive({ buf: buf1 });
    await noPa();
    const none = await arrive({ buf: buf2 });
    // "בלי הקוד החדש": tryProof מוחלף ב-null (כמו לפני השינוי)
    const orig = SP.tryProof;
    SP.tryProof = async () => null;
    let base;
    try { base = await arrive({ buf: buf3 }); } finally { SP.tryProof = orig; }
    assert.equal(PAI, 0, 'לא נקרא זיהוי אסמכתא');
    assert.equal(CLS, 3, 'הזיהוי הרגיל רץ בכל אחת');
    assert.deepEqual(off.w, base.w); assert.deepEqual(none.w, base.w);
    assert.deepEqual(strip(off.q), strip(base.q)); assert.deepEqual(strip(none.q), strip(base.q));
    assert.equal((await coll(`b/${A}/arproof`)).length, 0);
    assert.equal((await rcs()).length, 0);
  });
  it('מתג דלוק אבל שולח לא מוכר / מנהל / ספק מקושר / לקוח בלי חשבונית פתוחה → הזיהוי הרגיל, בלי זיהוי אסמכתא', async () => {
    await invOf(1170);
    await arrive({ from: 'stranger@else.example' });
    await arrive({ from: BOSS }); // מנהל (גם רשום כאיש קשר בכרטיס) – לא נכנס לזרימה
    await put(`b/${A}/sec_cfg/inv`, { links: { ['m:' + CUST]: 's1' } }, true);
    await arrive({ from: CUST });
    await del(`b/${A}/sec_cfg/inv`);
    await arrive({ from: 'dana@cust.example' }); // לקוח בלי חשבונית פתוחה
    assert.equal(PAI, 0); assert.equal(CLS, 4);
    assert.equal((await rcs()).length, 0);
  });
  it('לא אסמכתא (method other) → הזיהוי הרגיל ממשיך; אין arproof', async () => {
    await invOf(1170);
    const f = await arrive({ ai: { method: 'other', amt: 1170 } });
    assert.equal(PAI, 1); assert.equal(CLS, 1);
    assert.notEqual(f.q.notInv, 'payproof');
    assert.equal((await coll(`b/${A}/arproof`)).length, 0);
  });
});

describe('אמצעי הגנה – כל סיבה: אין קבלה, יש התראה', () => {
  it('אשראי / צ\'ק / מזומן → למנהל (רק העברה לבד)', async () => {
    for (const m of ['card', 'chq', 'cash']) { await seed(); await invOf(1170); await toMgr(await arrive({ ai: AI({ method: m }) }), 'method'); }
  });
  it('מטבע זר / תאריך עתידי / ישן מ-30 יום', async () => {
    await invOf(1170); await toMgr(await arrive({ ai: AI({ cur: 'USD' }) }), 'cur');
    await seed(); await invOf(1170); await toMgr(await arrive({ ai: AI({ date: dayIL(Date.now() + 5 * 864e5) }) }), 'date-future');
    await seed(); await invOf(1170); await toMgr(await arrive({ ai: AI({ date: dayIL(Date.now() - 40 * 864e5) }) }), 'date-old');
  });
  it('"עצור הכל" / מצב טיוטה / מסמכים כבויים', async () => {
    await invOf(1170);
    await put(`b/${A}/sec_cfg/wa`, { stop: { on: true } }, true);
    await toMgr(await arrive(), 'stop');
    await seed(); await invOf(1170);
    await put(`b/${A}/arcfg/off`, { on: false }, true);
    await toMgr(await arrive(), 'draft');
    await seed(); await invOf(1170);
    await put(`b/${A}/arcfg/main`, { on: false }, true);
    await toMgr(await arrive(), 'ar-off');
  });
  it('מייל לא מאומת (DKIM/DMARC) / חשוד', async () => {
    await invOf(1170);
    await toMgr(await arrive({ auth: false }), 'not-auth');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ st: 'sus' }), 'sus');
  });
  it('מכסה יומית לעסק (20) וללקוח (3)', async () => {
    await invOf(1170);
    await put(`b/${A}/arcfg/pa_${C.dayKey(Date.now())}`, { n: 20, c: {} });
    await toMgr(await arrive(), 'day-cap');
    await seed(); await invOf(1170);
    await put(`b/${A}/arcfg/pa_${C.dayKey(Date.now())}`, { n: 3, c: { c1: 3 } });
    await toMgr(await arrive(), 'cust-day-cap');
  });
  it('בעל המתג כבר לא מנהל / בלי הרשאת מסמכים לבד', async () => {
    await invOf(1170);
    await put(`b/${A}/admins/${M1}`, { br: ['br1'] }, true); // מנהל עם הגבלת סניפים – כבר לא מורשה לביצוע לבד (ownOk)
    await toMgr(await arrive(), 'owner');
    await seed(); await invOf(1170);
    await put(`b/${A}/sec_perm/${M1}`, { perm: { doc: { m: 'deny', t: 1 } } });
    await toMgr(await arrive(), 'perm');
  });
  it('מספר אסמכתא שכבר שימש לקבלה אוטומטית ללקוח → למנהל', async () => {
    await invOf(1170); await invOf(500);
    assert.equal((await arrive({ ai: AI({ ref: '777' }) })).w.pa, 'rc');
    sent = [];
    const f = await arrive({ ai: AI({ amt: 500, ref: '777' }) });
    assert.equal(f.w.pa, 'mgr'); assert.ok(f.w.why.includes('ref-dup'), JSON.stringify(f.w));
    assert.equal((await rcs()).length, 1);
  });
  it('מייל שכבר טופל בכלל לקוח (arcfg/req של המייל) / יש לו תוכנית "תטפלי בזה" → למנהל', async () => {
    await invOf(1170);
    const gid = 'gidrule1';
    await put(`b/${A}/arcfg/req_${TH.docReq(midOf(gid))}`, { k: 'arDirect', key: 'c1', r: {}, t: 1, by: M1 });
    await toMgr(await arrive({ gid }), 'dup-mail');
    await seed(); await invOf(1170);
    await put(`b/${A}/sec_th/${midOf('gidth2')}`, { st: 'plan', ver: 1 });
    await toMgr(await arrive({ gid: 'gidth2' }), 'dup-mail');
  });
  it('לקוח חסום / שני כרטיסים עם אותו טלפון (ווטסאפ)', async () => {
    await invOf(1170);
    await put(`b/${A}/cust/c1`, { blk: true }, true);
    await toMgr(await arrive(), 'cust-blk');
    await seed(); await invOf(1170);
    await put(`b/${A}/cust/c2`, { phs: [PHONE] }, true);
    await toMgr(await arrive({ ch: 'wa' }), 'multi-cust');
  });
  it('לקוח שהועבר (mv) לא מזוהה – הזיהוי הרגיל', async () => {
    await invOf(1170);
    await put(`b/${A}/cust/c1`, { mv: 'c9' }, true);
    await arrive();
    assert.equal(PAI, 0); assert.equal(CLS, 1);
  });
  it('מרוץ: עובד רשם תשלום ידני בזמן הזיהוי → rcCore נכשל (pa-open), אין קבלה כפולה, למנהל', async () => {
    const inv = await invOf(1170);
    const f = await arrive({ ai: async () => { await inBiz(A, () => AR.rcCore(W(M1), { reqId: 'manualpay01', cust: 'c1', amt: 100, method: 'cash', alloc: [{ inv: inv.id, amt: 100 }] })); return AI(); } });
    assert.equal(f.w.pa, 'mgr', JSON.stringify(f.w));
    assert.deepEqual(f.w.why, ['fail', 'bad-alloc']); // ההקצאה גדולה מהיתרה שנשארה – rcCore עוצר
    assert.equal((await rcs()).length, 1, 'רק הקבלה הידנית');
    assert.equal((await get(`b/${A}/ardoc/${inv.id}`)).open, 107000);
    assert.equal((await get(`b/${A}/arcfg/main`)).pa.on, true, 'מרוץ לא נספר ככשל');
  });
  it('3 כשלים ברצף בהפקה → המתג נכבה לבד + התראה; הצלחה מאפסת את המונה', async () => {
    await invOf(1170);
    const orig = AR.rcCore;
    AR.rcCore = async () => { throw Object.assign(new Error('boom'), { code: 'internal', details: { reason: 'boom' } }); };
    try {
      for (let i = 0; i < 3; i++) { const f = await arrive(); assert.equal(f.w.pa, 'err'); }
    } finally { AR.rcCore = orig; }
    const cfg = await get(`b/${A}/arcfg/main`);
    assert.equal(cfg.pa.on, false); assert.equal(cfg.pa.offBy, 'auto'); assert.equal(cfg.pa.fail, 3);
    assert.ok((await notes()).some((v) => v.key.startsWith('paoff|')));
    assert.equal((await get(`b/${A}/arcfg/pa_${C.dayKey(Date.now())}`)).n, 0, 'המקום במונה היומי חזר בכל כשל');
    // כבוי עכשיו – אסמכתא נוספת הולכת לתור הספקים
    PAI = 0; await arrive(); assert.equal(PAI, 0);
  });
});

describe('תיקון סבב 2: אותו תשלום לא נרשם פעמיים (מספר אסמכתא, תאריך)', () => {
  it('תרחיש הבודק: חיוב חודשי קבוע, אותו צילום דחוס בווטסאפ (קובץ אחר) מול חשבונית חדשה באותו סכום → אין קבלה שנייה, התראה', async () => {
    await invOf(1170);
    const first = await arrive({ ai: AI({ ref: '8812345' }) });
    assert.equal(first.w.pa, 'rc');
    const inv2 = await invOf(1170); // החשבונית של החודש הבא
    sent = [];
    // אותו צילום, דחוס (קובץ אחר) – המודל קורא את אותו מספר אסמכתא
    const again = await arrive({ ch: 'wa', ai: AI({ ref: '8812345' }) });
    assert.equal(again.w.pa, 'mgr'); assert.ok(again.w.why.includes('ref-dup'), JSON.stringify(again.w));
    // ועוד פעם – והפעם המודל לא מצא מספר אסמכתא
    const noRef = await arrive({ ai: AI({ ref: null }) });
    assert.equal(noRef.w.pa, 'mgr'); assert.ok(noRef.w.why.includes('no-ref'), JSON.stringify(noRef.w));
    assert.equal((await rcs()).length, 1, 'רק הקבלה הראשונה');
    assert.equal((await get(`b/${A}/ardoc/${inv2.id}`)).open, 117000, 'החשבונית החדשה עדיין פתוחה');
    assert.equal(sent.length + waSent.length, 0);
    for (const f of [again, noRef]) assert.ok((await notes()).some((v) => v.key === 'pa|' + f.w.pf), 'התראה');
  });
  it('בלי מספר אסמכתא → למנהל (סיבה no-ref)', async () => {
    await invOf(1170);
    const nt = await toMgr(await arrive({ ai: AI({ ref: null }) }), 'no-ref');
    assert.ok(nt.body.includes('מספר אסמכתא'), nt.body);
  });
  it('מספר האסמכתא כבר רשום בקבלה ידנית של הלקוח (pay.conf עם מקפים) → למנהל', async () => {
    const small = await invOf(500); await invOf(1170);
    await inBiz(A, () => AR.rcCore(W(M1), { reqId: 'manualconf01', cust: 'c1', amt: 500, method: 'transfer', conf: '55-66-77', alloc: [{ inv: small.id, amt: 500 }] }));
    const f = await arrive({ ai: AI({ ref: '556677' }) });
    assert.equal(f.w.pa, 'mgr'); assert.ok(f.w.why.includes('ref-dup'), JSON.stringify(f.w));
    assert.equal((await rcs()).length, 1, 'רק הקבלה הידנית');
  });
  it('קבלה ידנית שבוטלה – המספר שלה לא חוסם', async () => {
    const small = await invOf(500); await invOf(1170);
    const r = await inBiz(A, () => AR.rcCore(W(M1), { reqId: 'manualconf02', cust: 'c1', amt: 500, method: 'transfer', conf: '556678', alloc: [{ inv: small.id, amt: 500 }] }));
    await put(`b/${A}/ardoc/${r.id}`, { void: { at: 1, why: 'טעות' } }, true);
    const f = await arrive({ ai: AI({ ref: '556678' }) });
    assert.equal(f.w.pa, 'rc', JSON.stringify(f.w));
  });
  it('מספר האסמכתא כבר הופיע באסמכתא שהועברה למנהל → גם בקובץ אחר לא לבד', async () => {
    await invOf(1170);
    const a = await arrive({ ai: AI({ amt: 1169.99, ref: 'R9001' }) });
    assert.equal(a.w.pa, 'mgr');
    const b = await arrive({ ai: AI({ ref: 'R9001' }) });
    assert.equal(b.w.pa, 'mgr'); assert.ok(b.w.why.includes('ref-dup'), JSON.stringify(b.w));
    assert.equal((await rcs()).length, 0);
  });
  it('תאריך ההעברה לפני תאריך החשבונית → למנהל', async () => {
    await invOf(1170);
    await toMgr(await arrive({ ai: AI({ date: dayIL(Date.now() - 2 * 864e5) }) }), 'date-before-inv');
  });
  it('אין בעסק אף חשבונית פתוחה → בלי זיהוי אסמכתא (בדיקה זולה לפני סריקת הכרטיסים)', async () => {
    await arrive();
    assert.equal(PAI, 0); assert.equal(CLS, 1);
    assert.equal(await inBiz(A, (db) => SP.anyOpen(db)), false);
    await invOf(1170);
    assert.equal(await inBiz(A, (db) => SP.anyOpen(db)), true);
  });
});

describe('החלטה 8: הכסף הועבר לחשבון הבנק של העסק', () => {
  const noLeak = async () => { // פרטי הבנק (מספר חשבון / סניף) לא נכתבים ליומן ולא נשמרים באסמכתא
    const lg = JSON.stringify(await coll(`b/${A}/sec_log`));
    assert.ok(!lg.includes('45678877') && !lg.includes('877'.padStart(6, '*')), 'אין מספר חשבון ביומן');
    for (const p of await coll(`b/${A}/arproof`)) assert.ok(!JSON.stringify(p.pa || {}).includes('45678877') && !JSON.stringify(p.pa || {}).includes('***'), 'אין פרטי מוטב באסמכתא');
  };
  it('העברה בנקאית – חשבון וסניף תואמים → קבלה (כמו קודם)', async () => {
    await invOf(1170);
    const f = await arrive({ ai: AI({ toAcct: '45-678-877', toBranch: '0812' }) });
    assert.equal(f.w.pa, 'rc', JSON.stringify(f.w));
    assert.equal((await proofOf(f.id)).pa.ai.via, 'bank');
    await noLeak();
  });
  it('העברה בנקאית – חשבון מוסתר חלקית (***877) שתואם → קבלה; מוסתר שלא תואם → למנהל', async () => {
    await invOf(1170);
    assert.equal((await arrive({ ai: AI({ toAcct: '***877', toBranch: null }) })).w.pa, 'rc');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ toAcct: '***878' }) }), 'acct-diff');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ toAcct: '****77' }) }), 'acct-short');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ toAcct: '***877', toBranch: '813' }) }), 'branch-diff');
    await noLeak();
  });
  it('העברה בנקאית – חשבון אחר → למנהל, עם הסבר בהתראה (בלי מספר החשבון)', async () => {
    await invOf(1170);
    const nt = await toMgr(await arrive({ ai: AI({ toAcct: '45678878' }) }), 'acct-diff');
    assert.ok(nt.body.includes('מספר החשבון באסמכתא שונה'), nt.body);
    assert.ok(!nt.body.includes('45678877') && !nt.body.includes('45678878'));
    await noLeak();
  });
  it('העברה בנקאית / אפליקציית בנק / לא ידוע – בלי מספר חשבון באסמכתא → למנהל', async () => {
    await invOf(1170);
    await toMgr(await arrive({ ai: AI({ toAcct: null }) }), 'no-acct');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ via: 'app', toAcct: null }) }), 'no-acct');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ via: null, toAcct: null }) }), 'no-acct');
  });
  it('ביט – שם המוטב זהה לבעל החשבון (גרשיים, רווחים) או לשם העסק → קבלה', async () => {
    await invOf(1170);
    assert.equal((await arrive({ ai: AI({ via: 'bit', toAcct: null, toBranch: null, toName: '  עסק  בדיקה בע״מ ' }) })).w.pa, 'rc');
    await seed(); await invOf(1170);
    assert.equal((await arrive({ ai: AI({ via: 'paybox', toAcct: null, toBranch: null, toName: 'עסק בדיקה' }) })).w.pa, 'rc');
  });
  it('ביט / פייבוקס – שם דומה אבל שונה / מכיל / חסר → למנהל', async () => {
    for (const n of ['עסק בדיקות', 'עסק', 'עסק בדיקה נוסף בע"מ']) {
      await seed(); await invOf(1170);
      await toMgr(await arrive({ ai: AI({ via: 'bit', toAcct: null, toName: n }) }), 'payee-diff');
    }
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ via: 'paybox', toAcct: null, toName: null }) }), 'no-payee');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ via: 'bit', toAcct: null, toBranch: null, toName: null }) }), 'no-payee');
  });
  it('סבב 2: ביט / פייבוקס עם מספר חשבון זר ושם תואם → למנהל (החשבון נבדק תמיד)', async () => {
    await invOf(1170);
    await toMgr(await arrive({ ai: AI({ via: 'bit', toAcct: '999999', toName: 'עסק בדיקה בע"מ' }) }), 'acct-diff');
    await seed(); await invOf(1170);
    await toMgr(await arrive({ ai: AI({ via: 'paybox', toAcct: '000***7', toName: 'עסק בדיקה' }) }), 'acct-short');
  });
  it('סבב 2: בנק אחר באסמכתא (אותו מספר חשבון) → למנהל', async () => {
    await invOf(1170);
    await toMgr(await arrive({ ai: AI({ toBank: 'בנק הפועלים' }) }), 'bank-diff');
  });
  it('סבב 2: מספר האסמכתא = מספר החשבונית של העסק (החשבונית נשלחה בחזרה) → למנהל', async () => {
    const inv = await invOf(1170);
    const no = (await get(`b/${A}/ardoc/${inv.id}`)).no;
    assert.ok(Number.isInteger(no));
    const nt = await toMgr(await arrive({ ai: AI({ ref: String(no) }) }), 'ref-inv');
    assert.ok(nt.body.includes('נשלחה בחזרה'), nt.body);
  });
  it('סבב 2: חשבון העסק בהגדרות כולו אפסים → no-bank', async () => {
    const c = await get(`b/${A}/arcfg/main`); c.bank = Object.assign({}, BANK, { acct: '0000' }); await put(`b/${A}/arcfg/main`, c);
    await invOf(1170);
    await toMgr(await arrive({ ai: AI({ toAcct: '0' }) }), 'no-bank');
  });
  it('אין פרטי בנק בהגדרות → אף קבלה לא לבד, והמנהל מקבל הסבר למלא אותם', async () => {
    const c = await get(`b/${A}/arcfg/main`); delete c.bank; await put(`b/${A}/arcfg/main`, c);
    await invOf(1170);
    const nt = await toMgr(await arrive(), 'no-bank');
    assert.ok(nt.body.includes('פרטי חשבון בנק להעברה') && nt.body.includes('מלאו'), nt.body);
    await seed(); await invOf(1170);
    const c2 = await get(`b/${A}/arcfg/main`); c2.bank = { bankName: 'לאומי', holder: 'עסק בדיקה' }; await put(`b/${A}/arcfg/main`, c2); // בלי מספר חשבון
    await toMgr(await arrive({ ai: AI({ via: 'bit', toAcct: null, toName: 'עסק בדיקה' }) }), 'no-bank');
  });
  it('אשראי / צ\'ק – הסיבה היא אמצעי התשלום בלבד (לא נוספת סיבת חשבון)', async () => {
    await invOf(1170);
    const f = await arrive({ ai: AI({ method: 'card', toAcct: null }) });
    assert.ok(f.w.why.includes('method') && !f.w.why.includes('no-acct'), JSON.stringify(f.w.why));
  });
});

describe('ווטסאפ', () => {
  it('אסמכתא מהטלפון שבכרטיס → קבלה + הודעת מסמך בתוך חלון 24 השעות (בלי תבנית)', async () => {
    await invOf(1170);
    const f = await arrive({ ch: 'wa' });
    assert.equal(f.w.pa, 'rc', JSON.stringify(f.w));
    assert.equal(waSent.length, 1);
    assert.equal(waSent[0].to, WA_FROM);
    assert.ok(waSent[0].payload.doc && /^http:\/\/127\.0\.0\.1/.test(waSent[0].payload.doc.link), JSON.stringify(waSent[0].payload));
    assert.ok(waSent[0].payload.doc.caption.includes('קבלה'));
    assert.equal(waSent[0].payload.tpl, undefined);
    assert.equal(sent.length, 0);
    const p = await proofOf(f.id);
    assert.equal(p.src.ch, 'wa'); assert.equal(p.src.from, WA_FROM);
    assert.ok(((await get(`b/${A}/ardoc/${f.w.rc}`)).sent || []).some((s) => s.ch === 'wa' && s.ok));
  });
  it('בלי תבנית ומחוץ לחלון → no-tpl, הקבלה נשארת, התראה "לא נשלחה"', async () => {
    await invOf(1170);
    const f = await arrive({ ch: 'wa', now: Date.now() - 25 * 3600e3 });
    assert.equal(f.w.pa, 'rc', JSON.stringify(f.w));
    assert.equal(waSent.length, 0);
    assert.ok(((await get(`b/${A}/ardoc/${f.w.rc}`)).sent || []).some((s) => s.ch === 'wa' && !s.ok && s.why === 'no-tpl'));
    const nt = (await notes()).find((v) => v.key === 'pa|' + f.w.rc);
    assert.ok(nt && nt.body.includes('לא נשלחה') && nt.body.includes('no-tpl'), nt && nt.body);
  });
  it('עם תבנית קבלה מאושרת → נשלח בתבנית (לא הודעת מסמך)', async () => {
    await invOf(1170);
    await put(`b/${A}/arcfg/main`, { wt: { oc: '', rc: 'receipt_tpl' } }, true);
    const f = await arrive({ ch: 'wa' });
    assert.equal(f.w.pa, 'rc');
    assert.equal(waSent.length, 1);
    assert.equal(waSent[0].payload.tpl.name, 'receipt_tpl');
  });
});

describe('שליחה בלי כפילות בערוץ', () => {
  it('afterIssue כבר שלח בהצלחה באותו ערוץ → sendSrc לא שולח שוב', async () => {
    await invOf(1170);
    const f = await arrive();
    sent = [];
    const r = await inBiz(A, (db) => SP.sendSrc(db, W(M1), { id: f.w.rc, sent: [{ ch: 'mail', to: CUST, ok: true }] }, { ch: 'mail', to: CUST, t: Date.now() }, { name: 'x' }));
    assert.equal(sent.length, 0); assert.equal(r.length, 1);
  });
});

describe('ריבוי עסקים', () => {
  it('אסמכתא בעסק א\' לא נוגעת בלקוחות ובחשבוניות של עסק ב\' (אותה כתובת לקוח בשניהם)', async () => {
    const ia = await invOf(1170);
    const ib = await invOf(1170, 'c1', B);
    const f = await arrive();
    assert.equal(f.w.pa, 'rc');
    assert.equal((await get(`b/${A}/ardoc/${ia.id}`)).open, 0);
    const bDocs = await coll(`b/${B}/ardoc`);
    assert.equal(bDocs.length, 1); assert.equal(bDocs[0].id, ib.id); assert.equal(bDocs[0].open, 117000);
    assert.equal((await coll(`b/${B}/arproof`)).length, 0);
    assert.equal((await notes(MB, B)).length, 0);
  });
});

describe('setArCfg {pa} – מתג למנהל בלבד', () => {
  const run = async (uid, data) => { try { return { ok: true, r: await ARX.setArCfg.run({ auth: { uid, token: { uid } }, data, rawRequest: { headers: {} } }) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason }; } };
  it('עובד (גם עם הרשאת הזמנות) → נדחה; מנהל → pa={on,uid,at,by}; כיבוי שומר on:false; לא בוליאני → נדחה; שאר ההגדרות לא נמחקות', async () => {
    const e = await run(E1, { pa: true });
    assert.equal(e.ok, false); assert.equal(e.reason, 'manager-only');
    await noPa();
    const r = await run(M1, { pa: true });
    assert.ok(r.ok, JSON.stringify(r));
    let c = await get(`b/${A}/arcfg/main`);
    assert.equal(c.pa.on, true); assert.equal(c.pa.uid, M1); assert.equal(c.pa.by, M1); assert.ok(c.pa.at > 0);
    assert.equal(c.on, true); assert.equal(c.name, 'עסק בדיקה');
    assert.ok((await run(M1, { pa: false })).ok);
    c = await get(`b/${A}/arcfg/main`);
    assert.equal(c.pa.on, false);
    const b = await run(M1, { pa: 'yes' });
    assert.equal(b.ok, false); assert.equal(b.reason, 'bad-cfg');
  });
});

describe('rcCore o.pa – תוספת בלבד', () => {
  it('בלי הקצאה / בלי האסמכתא → נדחה; בלי o.pa – אין שדה pa בקבלה', async () => {
    const inv = await invOf(1170);
    await assert.rejects(inBiz(A, () => AR.rcCore(W(M1), { reqId: 'parq000001', cust: 'c1', amt: 1170, method: 'transfer' }, { pa: { proof: 'pa' + 'c'.repeat(38) } })), (e) => e.details.reason === 'bad-alloc');
    await assert.rejects(inBiz(A, () => AR.rcCore(W(M1), { reqId: 'parq000002', cust: 'c1', amt: 1170, method: 'transfer', alloc: [{ inv: inv.id, amt: 1170 }] }, { pa: { proof: 'pa' + 'c'.repeat(38) } })), (e) => e.details.reason === 'pa-proof');
    await assert.rejects(inBiz(A, () => AR.rcCore(W(M1), { reqId: 'parq000003', cust: 'c1', amt: 1170, method: 'transfer' }, { pa: { proof: 'bad' } })), (e) => e.details.reason === 'bad-field');
    const r = await inBiz(A, () => AR.rcCore(W(M1), { reqId: 'parq000004', cust: 'c1', amt: 1170, method: 'transfer', alloc: [{ inv: inv.id, amt: 1170 }] }));
    assert.equal((await get(`b/${A}/ardoc/${r.id}`)).pa, undefined);
  });
});
