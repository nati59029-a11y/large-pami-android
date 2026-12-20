'use strict';
// שלב 5ב (20.12.2026): עסק הדגמה (demo.js, lib/demo-core.js), עזרה ופניות (help.js), עסקים ועלויות (costs.js).
// הכול באמולטור, נתונים מומצאים, בלי שום פנייה החוצה.
//   1. עסק הדגמה: רק מנהל־על מאפס; האיפוס נוגע רק ב-b/demo-shop (עסק אחר ושורש לא משתנים – כולל בדיקת הגנת הנתיב);
//      עסק בשם הזה בלי הסימון demo – לא נוגעים בו; בלי שום נתון של לארג' פעמי; רק מנהל־על קורא אותו; לא שולח מייל/ווצאפ/Gmail.
//   2. פניות: נשמרות בשרת עם העסק של המשתמש (לא מהקלט), מנהל־על רואה ומסמן טופל, מגבלת קצב, אימות קלט, האוסף סגור לאפליקציה.
//   3. עלויות: חישוב יומי (מונים) בלי עסק ההדגמה; מחירי יחידה ניתנים לעריכה (בלי ברירת מחדל); עלות = מונה × מחיר; תשלום ידני לא נמחק בחישוב.
process.env.FUNCTIONS_EMULATOR = 'true';
const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const DC = require('../functions/lib/demo-core');

const A = 'biz-dm-a', B = 'biz-dm-b';
const SUPER = 'dm_super', MGR = 'dm_mgr', EMP = 'dm_emp', MB = 'dm_mb', OUT = 'dm_out';
let env, D, HP, C;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, v) { await prep((d) => d.doc(p).set(v)); }
// כל המסמכים (נתיב → תוכן) מתחת לנתיב – כולל תתי-אוספים
const FS = require(require.resolve('firebase-admin/firestore', { paths: [require('node:path').join(__dirname, '..', 'functions')] }));
const adm = () => FS.getFirestore();
async function dump(path) {
  const out = {};
  await (async (d) => {
    const walk = async (doc) => {
      const s = await doc.get();
      if (s.exists) out[doc.path] = JSON.stringify(s.data());
      for (const c of await doc.listCollections()) for (const x of (await c.get()).docs) await walk(x.ref);
    };
    await walk(d.doc(path));
  })(adm());
  return out;
}
async function allDocs() { // כל מה שבמסד חוץ מעסק ההדגמה
  const out = {};
  await (async (d) => {
    const walkC = async (c) => { for (const x of (await c.get()).docs) await walkD(x.ref); };
    const walkD = async (ref) => {
      if (ref.path === 'b/' + DC.DEMO_BIZ || ref.path.startsWith('b/' + DC.DEMO_BIZ + '/')) return;
      const s = await ref.get(); if (s.exists) out[ref.path] = JSON.stringify(s.data());
      for (const c of await ref.listCollections()) await walkC(c);
    };
    for (const c of await d.listCollections()) await walkC(c);
  })(adm());
  return out;
}
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data === undefined ? {} : data });
async function call(fn, uid, data) { try { return { ok: true, r: await fn(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('users/' + SUPER), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: SUPER + '@x.invalid', createdAt: 1 });
    for (const [id, nm] of [[A, 'עסק א'], [B, 'עסק ב']]) b.set(d.doc('b/' + id), { name: nm, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { clock: true, secretary: id === A } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.example' });
    b.set(d.doc(`b/${A}/staff/${EMP}`), { name: 'עובד', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.example' });
    for (const [u, bz, role] of [[MGR, A, 'admin'], [EMP, A, 'worker'], [MB, B, 'admin']]) b.set(d.doc('users/' + u), { bizId: bz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/bk/meta`), { data: 'MARK-A', owner: 'x' });
    b.set(d.doc(`b/${A}/tasks/t1`), { title: 'משימה של עסק א' });
    b.set(d.doc(`b/${B}/tasks/t1`), { title: 'משימה של עסק ב' });
    b.set(d.doc('admins/lp1'), { email: 'lp@x.example' });
    b.set(d.doc('acctcfg/main'), { mail: 'root-marker@x.example' });
    b.set(d.doc('onbcfg/price'), { base: 100, items: { secretary: 50, pos: 30 } });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  D = require('../functions/demo.js')._core;
  HP = require('../functions/help.js')._core;
  C = require('../functions/costs.js')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('1. עסק הדגמה', () => {
  it('רק מנהל־על מאפס: מנהל, עובד, מנהל עסק אחר ואורח נדחים', async () => {
    for (const u of [MGR, EMP, MB, undefined]) { const r = await call(D.api, u, { op: 'reset' }); assert.equal(r.ok, false, String(u)); }
    assert.equal(await get('b/' + DC.DEMO_BIZ), null, 'לא נוצר כלום');
    const s = await call(D.api, MGR, { op: 'status' });
    assert.equal(s.ok, false);
  });

  it('איפוס ראשון יוצר חנות עם 3 עובדים, תנועות, גיבוי בפורמט האפליקציה, מסומן בבירור; בלי שום נתון של לארג\' פעמי', async () => {
    const r = await call(D.api, SUPER, { op: 'reset' });
    assert.ok(r.ok, JSON.stringify(r));
    const b = await get('b/' + DC.DEMO_BIZ);
    assert.equal(b.demo, true);
    assert.equal(b.name, 'עסק הדגמה – נתונים לדוגמה');
    const meta = JSON.parse((await get(`b/${DC.DEMO_BIZ}/bk/meta`)).data);
    assert.equal(meta.gen, 'a'); assert.ok(meta.np >= 1);
    const body = JSON.parse((await get(`b/${DC.DEMO_BIZ}/bk/da_0`)).data);
    assert.equal(body.schema, 4);
    const d = body.data;
    assert.equal(d.subs.filter((s) => s.cat === 'e_sal').length, 3, '3 עובדים');
    assert.ok(d.tx.length > 100);
    assert.ok(d.tx.every((t) => (t.t === 'inc' || t.t === 'exp') && /^\d{4}-\d\d-\d\d$/.test(t.date) && typeof t.amt === 'number'));
    assert.ok(d.tx.some((t) => t.t === 'inc') && d.tx.some((t) => t.t === 'exp' && t.cat === 'e_sal'));
    const all = JSON.stringify(await dump('b/' + DC.DEMO_BIZ));
    assert.ok(!/לארג|largpeami|פעמי/.test(all), 'אין אזכור של לארג\' פעמי בנתוני ההדגמה');
    const info = await get(`b/${DC.DEMO_BIZ}/private/info`);
    assert.equal(info.ownerEmail, ''); assert.equal(info.ownerPhone, ''); assert.equal(info.adv.limits.scanMonth, 0);
    const st = await call(D.api, SUPER, { op: 'status' });
    assert.ok(st.r.exists && st.r.resetAt);
  });

  it('החבילה לרו"ח (קוראת את הגיבוי) מצליחה על עסק ההדגמה – הנתונים בפורמט הנכון', async () => {
    await call(D.api, SUPER, { op: 'reset' });
    const X = require('../functions/acct.js')._core;
    const bk = await X.loadBk(require('../functions/lib/tenant').prefixed(FS.getFirestore(), 'b/' + DC.DEMO_BIZ + '/'));
    assert.ok(bk.data.tx.length > 100);
  });

  it('איפוס מוחק רק את נתוני ההדגמה (כולל תתי-אוספים שנוספו) ולא נוגע בשום עסק אחר או בשורש', async () => {
    await call(D.api, SUPER, { op: 'reset' });
    await put(`b/${DC.DEMO_BIZ}/tasks/junk`, { title: 'מה שנוסף בהדגמה' });
    await put(`b/${DC.DEMO_BIZ}/zzz/x`, { v: 1 });
    await put(`b/${DC.DEMO_BIZ}/private/other`, { v: 2 });
    const before = await allDocs();
    assert.ok(Object.keys(before).length > 10);
    const r = await call(D.api, SUPER, { op: 'reset' });
    assert.ok(r.ok);
    assert.equal(await get(`b/${DC.DEMO_BIZ}/tasks/junk`), null);
    assert.equal(await get(`b/${DC.DEMO_BIZ}/zzz/x`), null);
    assert.equal(await get(`b/${DC.DEMO_BIZ}/private/other`), null);
    assert.deepEqual(await allDocs(), before, 'כל מה שמחוץ לעסק ההדגמה זהה בדיוק');
    assert.equal((await get(`b/${A}/bk/meta`)).data, 'MARK-A');
  });

  it('הגנת הנתיב: כל נתיב מחוץ ל-b/demo-shop נדחה', () => {
    for (const p of ['b/' + A + '/tasks/t1', 'b/demo-shop-x/y', 'b/demo-shopx', 'acctcfg/main', 'b/demo-shop/../' + A, 'b//demo-shop/x', '', 'b']) {
      assert.throws(() => DC.assertDemoPath(p), (e) => e.demoGuard === true, p);
    }
    for (const p of ['b/demo-shop', 'b/demo-shop/bk/meta']) assert.equal(DC.assertDemoPath(p), p);
  });

  it('עסק בשם demo-shop בלי הסימון demo – לא נוגעים בו בכלל (לא איפוס ידני ולא לילי)', async () => {
    await put('b/demo-shop', { name: 'עסק אמיתי', status: 'active', dataRoot: 'b' });
    await put('b/demo-shop/tasks/real', { title: 'אמיתי' });
    const r = await call(D.api, SUPER, { op: 'reset' });
    assert.equal(r.ok, false); assert.equal(r.reason, 'demo-id-taken');
    assert.deepEqual(await D.nightly(new Date()), { skipped: true });
    assert.equal((await get('b/demo-shop/tasks/real')).title, 'אמיתי');
    assert.equal((await get('b/demo-shop')).name, 'עסק אמיתי');
    const st = await call(D.api, SUPER, { op: 'status' });
    assert.equal(st.r.taken, true); assert.equal(st.r.exists, false);
  });

  it('createBusiness לא יוצר עסק בשם השמור demo-shop', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'functions', 'business.js'), 'utf8');
    assert.match(src, /RESERVED = new Set\(\[T\.BIZ0, 'business', 'demo-shop'\]\)/);
  });

  it('איפוס לילי: בלי עסק הדגמה – לא עושה כלום; עם עסק הדגמה – מאפס אותו בלבד', async () => {
    assert.deepEqual(await D.nightly(new Date()), { skipped: true });
    assert.equal(await get('b/' + DC.DEMO_BIZ), null, 'הלילה לא יוצר את עסק ההדגמה לבד');
    await call(D.api, SUPER, { op: 'reset' });
    await put(`b/${DC.DEMO_BIZ}/tasks/junk`, { title: 'x' });
    const before = await allDocs();
    const r = await D.nightly(new Date(Date.now() + 86400000));
    assert.ok(r.ok && r.tx > 100);
    assert.equal(await get(`b/${DC.DEMO_BIZ}/tasks/junk`), null);
    assert.deepEqual(await allDocs(), before);
  });

  it('רק מנהל־על קורא את עסק ההדגמה (כללי Firestore): מנהל/עובד/מנהל עסק אחר/אורח נדחים', async () => {
    await call(D.api, SUPER, { op: 'reset' });
    const ok = env.authenticatedContext(SUPER, { email: 's@x.example' }).firestore();
    assert.ok((await ok.doc('b/' + DC.DEMO_BIZ).get()).exists);
    for (const u of [MGR, EMP, MB, OUT]) {
      const f = env.authenticatedContext(u, { email: u + '@x.example' }).firestore();
      await assertFails(f.doc('b/' + DC.DEMO_BIZ).get());
      await assertFails(f.doc(`b/${DC.DEMO_BIZ}/bk/meta`).get());
      await assertFails(f.doc(`b/${DC.DEMO_BIZ}/bk/meta`).set({ data: 'x', owner: u }));
    }
    await assertFails(env.unauthenticatedContext().firestore().doc('b/' + DC.DEMO_BIZ).get());
  });

  it('לא שולח החוצה: מייל (ar-send) וווצאפ מסומנים demo-no-send בלי להגיע לשרת דואר; שליחת חבילת רו"ח נדחית', async () => {
    await call(D.api, SUPER, { op: 'reset' });
    const S = require('../functions/lib/ar-send');
    let touched = 0;
    const r = await S.sendMail(DC.DEMO_BIZ, { to: 'someone@example.com', pdf: Buffer.from('%PDF-1.4 x'), subject: 's', text: 't' }, { secrets: () => { touched++; return { user: 'u', pass: 'p' }; }, smtp: () => { touched++; return {}; }, transport: () => { touched++; return { sendMail: async () => { touched++; } }; } });
    assert.equal(r.ok, false); assert.equal(r.why, 'demo-no-send'); assert.equal(touched, 0);
    const T = require('../functions/lib/tenant');
    const w = await T.runInBiz({ bizId: DC.DEMO_BIZ }, () => S.sendWa(FS.getFirestore(), { to: '0501234567', tpl: { name: 'x' }, link: 'https://example.com/a.pdf' }));
    assert.equal(w.ok, false); assert.equal(w.why, 'demo-no-send');
    const AX = require('../functions/acct.js')._core;
    const sd = await call(AX.api, SUPER, { op: 'send', bizId: DC.DEMO_BIZ, from: '2026-11', to: '2026-11', inc: ['pl'], reqId: 'a1demo0000x' });
    assert.equal(sd.ok, false); assert.equal(sd.reason, 'demo-no-send');
  });
});

describe('2. עזרה ופניות', () => {
  const ok = { op: 'send', subject: 'שאלה על דוח', body: 'לא מצליח למצוא את דוח הרווח והפסד, איפה הוא?' };
  it('עובד שולח פנייה: נשמרת עם העסק של המשתמש (לא מהקלט), נפתחת כ"open"', async () => {
    const x = await call(HP.api, EMP, Object.assign({}, ok, { bizId: B }));
    assert.equal(x.ok, false); assert.equal(x.reason, 'foreign-biz', 'עובד לא בוחר עסק בקלט');
    const r = await call(HP.api, EMP, ok);
    assert.ok(r.ok, JSON.stringify(r));
    const d = await get('helpreq/' + r.r.id);
    assert.equal(d.bizId, A); assert.equal(d.bizName, 'עסק א'); assert.equal(d.uid, EMP); assert.equal(d.st, 'open'); assert.equal(d.subject, ok.subject);
  });
  it('מנהל־על רואה רשימה (בלי צילום), פותח צילום, מסמן טופל ומחזיר; עובד/מנהל/אורח לא רואים', async () => {
    const shot = 'data:image/png;base64,' + Buffer.from('PNGDATA').toString('base64');
    const r1 = await call(HP.api, MGR, Object.assign({ shot }, ok)); assert.ok(r1.ok);
    const r2 = await call(HP.api, EMP, ok); assert.ok(r2.ok);
    for (const u of [EMP, MGR, MB, undefined]) for (const op of ['list', 'get', 'done']) assert.equal((await call(HP.api, u, { op, id: r1.r.id, done: true })).ok, false, op + String(u));
    const l = await call(HP.api, SUPER, { op: 'list' });
    assert.equal(l.r.open.length, 2); assert.ok(l.r.open.every((x) => x.shot === undefined));
    assert.equal(l.r.open.find((x) => x.id === r1.r.id).hasShot, true);
    const g = await call(HP.api, SUPER, { op: 'get', id: r1.r.id });
    assert.equal(g.r.shot, shot);
    assert.ok((await call(HP.api, SUPER, { op: 'done', id: r1.r.id, done: true })).ok);
    const l2 = await call(HP.api, SUPER, { op: 'list' });
    assert.equal(l2.r.open.length, 1); assert.equal(l2.r.done.length, 1);
    assert.ok((await call(HP.api, SUPER, { op: 'done', id: r1.r.id, done: false })).ok);
    assert.equal((await call(HP.api, SUPER, { op: 'list' })).r.open.length, 2);
  });
  it('אימות קלט: בלי נושא/תיאור, ארוך מדי, צילום לא תקין או גדול מדי, שדה לא מוכר', async () => {
    const bad = async (o, reason) => { const r = await call(HP.api, EMP, Object.assign({ op: 'send' }, o)); assert.equal(r.ok, false, JSON.stringify(o).slice(0, 80)); assert.equal(r.reason, reason); };
    await bad({ body: ok.body }, 'no-subject');
    await bad({ subject: 'x', body: 'א' }, 'no-body');
    await bad(Object.assign({}, ok, { shot: 'data:text/html;base64,AAAA' }), 'bad-shot');
    await bad(Object.assign({}, ok, { shot: 'data:image/png;base64,' + 'A'.repeat(400001) }), 'bad-shot');
    await bad(Object.assign({}, ok, { evil: 1 }), 'bad-input');
    const long = await call(HP.api, EMP, { op: 'send', subject: 'ש'.repeat(500), body: 'ת'.repeat(9000) });
    const d = await get('helpreq/' + long.r.id);
    assert.equal(d.subject.length, 80); assert.equal(d.body.length, 2000);
  });
  it('מגבלת קצב: 5 פניות בשעה למשתמש; משתמש אחר לא מושפע', async () => {
    for (let i = 0; i < HP.PER_HOUR; i++) assert.ok((await call(HP.api, EMP, ok)).ok, 'פנייה ' + i);
    const r = await call(HP.api, EMP, ok);
    assert.equal(r.ok, false); assert.equal(r.reason, 'rate'); assert.equal(r.code, 'resource-exhausted');
    assert.ok((await call(HP.api, MGR, ok)).ok);
    assert.equal((await call(HP.api, SUPER, { op: 'list' })).r.open.length, HP.PER_HOUR + 1);
  });
  it('אורח נדחה; עסק הדגמה לא שולח פניות; האוסף סגור לאפליקציה (קריאה וכתיבה)', async () => {
    assert.equal((await call(HP.api, undefined, ok)).ok, false);
    assert.equal((await call(HP.api, OUT, ok)).ok, false);
    await call(D.api, SUPER, { op: 'reset' });
    const dm = await call(HP.api, SUPER, Object.assign({ bizId: DC.DEMO_BIZ }, ok));
    assert.equal(dm.ok, false); assert.equal(dm.reason, 'demo-no-send');
    const r = await call(HP.api, EMP, ok);
    for (const u of [EMP, MGR, SUPER]) {
      const f = env.authenticatedContext(u, { email: u + '@x.example' }).firestore();
      await assertFails(f.doc('helpreq/' + r.r.id).get());
      await assertFails(f.collection('helpreq').get());
      await assertFails(f.doc('helpreq/x1').set({ kind: 'req' }));
    }
  });
});

describe('3. עסקים ועלויות', () => {
  const NOW = Date.UTC(2026, 11, 20, 9, 0);
  async function bk(prefix) { await put(prefix + 'bk/meta', { data: JSON.stringify({ gen: 'a', np: 3, files: { f1: { d: 'f_f1', n: 2 }, f2: { d: 'f_f2', n: 1 } } }) }); }
  it('חישוב יומי: מונים לעסק, בלי עסק הדגמה; אין מחירי יחידה – אין עלות (לא ממציאים)', async () => {
    await call(D.api, SUPER, { op: 'reset' });
    await bk(`b/${A}/`);
    await put(`b/${A}/scan_usage/_bizm`, { day: 'M:2026-12', count: 17 });
    await put(`b/${A}/sec_usage/2026-12`, { msgs: 40, deep: 3 });
    await put(`b/${B}/scan_usage/_bizm`, { day: 'M:2026-11', count: 9 }); // חודש קודם – לא נספר
    const r = await C.runDaily(NOW, { storageBytes: async (id) => (id === A ? 5e6 : null) });
    assert.equal(r.fail, 0);
    const a = (await get('bizcost/' + A)).calc, b = (await get('bizcost/' + B)).calc;
    assert.equal(a.scans, 17); assert.equal(a.msgs, 40); assert.equal(a.stBytes, 5e6);
    assert.equal(a.bkBytes, C.estBk({ np: 3, files: { f1: { n: 2 }, f2: { n: 1 } } }));
    assert.equal(b.scans, 0); assert.equal(b.stBytes, null);
    assert.equal(await get('bizcost/' + DC.DEMO_BIZ), null, 'עסק ההדגמה לא נכלל');
    const g = (await call(C.api, SUPER, { op: 'get' })).r;
    assert.ok(!g.rows.some((x) => x.id === DC.DEMO_BIZ), 'ההדגמה לא ברשימת העלויות');
    const ra = g.rows.find((x) => x.id === A);
    assert.equal(ra.cost.scans, 17); assert.equal(ra.cost.total, null); assert.equal(ra.cost.scan, null);
    assert.deepEqual(g.prices, { gb: null, scan: null, msg: null });
  });
  it('מחירי יחידה ניתנים לעריכה: עלות = מונה × מחיר; תשלום ידני ורווח; מחירון קיים (onbcfg/price) לא משוכפל; החישוב היומי לא דורס תשלום ידני', async () => {
    await bk(`b/${A}/`);
    await put(`b/${A}/scan_usage/_bizm`, { day: 'M:2026-12', count: 10 });
    await put(`b/${A}/sec_usage/2026-12`, { msgs: 100 });
    await C.runDaily(NOW, { storageBytes: async () => 0 });
    assert.ok((await call(C.api, SUPER, { op: 'setPrices', scan: 0.5, msg: 0.01, gb: 2 })).ok);
    assert.ok((await call(C.api, SUPER, { op: 'setBiz', bizId: A, pay: 200, note: 'חודשי' })).ok);
    await C.runDaily(NOW + 1000, { storageBytes: async () => 0 }); // חישוב נוסף
    const g = (await call(C.api, SUPER, { op: 'get' })).r;
    const ra = g.rows.find((x) => x.id === A);
    assert.equal(ra.cost.scan, 5); assert.equal(ra.cost.msg, 1);
    assert.equal(ra.cost.storage, Math.round(ra.cost.gb * 2 * 100) / 100);
    assert.equal(ra.cost.total, Math.round((ra.cost.storage + 5 + 1) * 100) / 100);
    assert.equal(ra.pay, 200); assert.equal(ra.note, 'חודשי');
    assert.equal(ra.profit, Math.round((200 - ra.cost.total) * 100) / 100);
    assert.equal(ra.plan, 150, 'בסיס 100 + secretary 50 (הדולק בעסק) מתוך המחירון הקיים');
    assert.equal(g.rows.find((x) => x.id === B).plan, 100);
    assert.equal(g.rows.find((x) => x.id === B).profit, null);
  });
  it('הרשאות ואימות: רק מנהל־על; ערכים שליליים/לא מספריים/שדה לא מוכר/עסק לא קיים נדחים; האוספים סגורים לאפליקציה', async () => {
    for (const u of [MGR, EMP, MB, undefined]) for (const d of [{ op: 'get' }, { op: 'setPrices', scan: 1 }, { op: 'setBiz', bizId: A, pay: 1 }]) assert.equal((await call(C.api, u, d)).ok, false);
    const bad = async (d) => assert.equal((await call(C.api, SUPER, d)).ok, false, JSON.stringify(d));
    await bad({ op: 'setPrices', scan: -1 }); await bad({ op: 'setPrices', scan: '3' }); await bad({ op: 'setPrices', x: 1 });
    await bad({ op: 'setBiz', bizId: 'no-such-biz', pay: 1 }); await bad({ op: 'setBiz', bizId: DC.DEMO_BIZ, pay: 1 }); await bad({ op: 'setBiz', bizId: A, pay: 1e9 });
    await put('bizcost/' + A, { pay: 1 });
    for (const u of [SUPER, MGR]) {
      const f = env.authenticatedContext(u, { email: u + '@x.example' }).firestore();
      await assertFails(f.doc('bizcost/' + A).get());
      await assertFails(f.doc('onbcfg/costs').get());
      await assertFails(f.doc('bizcost/' + A).set({ pay: 5 }));
    }
  });
});

describe('4. עסק ההדגמה: בלי חברים ובלי תוספות ששולחות החוצה (תיקון סבב 1)', () => {
  const BZ = require('../functions/business.js')._core;
  const IM = require('../functions/invite-mail.js')._core;
  const bad = async (fn, uid, data, reason) => { const r = await call(fn, uid, data); assert.equal(r.ok, false, JSON.stringify(data)); assert.equal(r.reason, reason, JSON.stringify(r)); };
  beforeEach(async () => { await call(D.api, SUPER, { op: 'reset' }); });

  it('אי אפשר להזמין, להוסיף עובד או לשלוח מייל הזמנה לעסק ההדגמה; לא נוצר חשבון ולא נכתב כלום', async () => {
    await bad(BZ.inviteBusinessAdmin, SUPER, { bizId: DC.DEMO_BIZ, email: 'x1@example.invalid', phone: '0501234567' }, 'demo-no-members');
    await bad(BZ.addStaff, SUPER, { bizId: DC.DEMO_BIZ, email: 'x2@example.invalid', name: 'עובד', phone: '0501234568' }, 'demo-no-members');
    let sent = 0;
    const r = await call((q) => IM.sendInvite(q, { secrets: () => { sent++; return null; }, transport: () => { sent++; return { sendMail: async () => { sent++; } }; } }), SUPER, { bizId: DC.DEMO_BIZ, email: 'x3@example.invalid' });
    assert.equal(r.ok, false); assert.equal(r.reason, 'demo-no-members'); assert.equal(sent, 0);
    assert.equal((await adm().collection('b/' + DC.DEMO_BIZ + '/admins').get()).size, 0);
    assert.equal((await adm().collection('b/' + DC.DEMO_BIZ + '/staff').get()).size, 0);
    assert.equal((await adm().collection('users').where('bizId', '==', DC.DEMO_BIZ).get()).size, 0);
  });

  it('גם אם נוצר users/admins/staff לעסק ההדגמה – כללי Firestore מונעים גישה; רק מנהל־על קורא. והאיפוס מנקה אותם', async () => {
    await put('users/dm_ghost', { bizId: DC.DEMO_BIZ, role: 'admin', active: true, bizStatus: 'active', email: 'g@x.invalid', createdAt: 1 });
    await put(`b/${DC.DEMO_BIZ}/admins/dm_ghost`, { email: 'g@x.invalid' });
    await put(`b/${DC.DEMO_BIZ}/staff/dm_ghost2`, { name: 'רוח', active: true });
    await put('users/dm_ghost2', { bizId: DC.DEMO_BIZ, role: 'worker', active: true, bizStatus: 'active', email: 'g2@x.invalid', createdAt: 1 });
    for (const u of ['dm_ghost', 'dm_ghost2']) {
      const f = env.authenticatedContext(u, { email: u + '@x.example' }).firestore();
      await assertFails(f.doc('b/' + DC.DEMO_BIZ).get());
      await assertFails(f.doc(`b/${DC.DEMO_BIZ}/bk/meta`).get());
    }
    assert.ok((await env.authenticatedContext(SUPER, { email: 's@x.example' }).firestore().doc(`b/${DC.DEMO_BIZ}/bk/meta`).get()).exists);
    // עסק רגיל לא הושפע מהכלל
    assert.ok((await env.authenticatedContext(MGR, { email: 'm@x.example' }).firestore().doc('b/' + A).get()).exists);
    const before = await allDocs();
    await put('users/dm_ghost3', { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: 'g3@x.invalid', createdAt: 1 });
    const r = await call(D.api, SUPER, { op: 'reset' });
    assert.ok(r.ok);
    assert.equal(await get('users/dm_ghost'), null); assert.equal(await get('users/dm_ghost2'), null);
    assert.equal(await get(`b/${DC.DEMO_BIZ}/admins/dm_ghost`), null);
    assert.ok(await get('users/dm_ghost3'), 'משתמש של עסק אחר לא נמחק');
    assert.ok(await get('users/' + SUPER), 'מנהל־על לא נמחק');
    assert.equal(Object.keys(await allDocs()).length, Object.keys(before).length - 1, 'נמחקו רק 2 משתמשי ההדגמה, ונוסף אחד של עסק אחר');
  });

  it('אי אפשר להדליק בהדגמה תוספות ששולחות החוצה, להגדיר מכסות/קו או אסימון ימות; תוספת רגילה ועסק אחר – כן', async () => {
    for (const k of DC_SEND()) await bad(BZ.setBusinessFeatures, SUPER, { bizId: DC.DEMO_BIZ, features: { [k]: true } }, 'demo-no-send');
    await bad(BZ.setBusinessAdv, SUPER, { bizId: DC.DEMO_BIZ, adv: { limits: { scanDaily: 5 } } }, 'demo-no-send');
    await bad(BZ.setYemotToken, SUPER, { bizId: DC.DEMO_BIZ }, 'demo-no-send');
    assert.ok((await call(BZ.setBusinessFeatures, SUPER, { bizId: DC.DEMO_BIZ, features: { secretary: false, tasks: true } })).ok, 'כיבוי ותוספת רגילה מותרים');
    assert.ok((await call(BZ.setBusinessFeatures, SUPER, { bizId: B, features: { secretary: true } })).ok, 'עסק אחר לא מושפע');
    const b = await get('b/' + DC.DEMO_BIZ);
    assert.ok(!b.features.secretary && !b.features.yemot);
    const SO = (BZ.setOwnFeatures);
    if (SO) await bad(SO, SUPER, { bizId: DC.DEMO_BIZ, features: { tasks: true } }, 'demo-no-send');
  });

  it('נקודות השליחה עצמן חסומות בהקשר עסק הדגמה (ווצאפ, SMTP של ספיישל, קו, קול) ופתוחות בעסק אחר', async () => {
    const T = require('../functions/lib/tenant');
    const WA = require('../functions/lib/sec-wa'), SM = require('../functions/lib/sp-mail'), YC = require('../functions/lib/yemot-client');
    const inDemo = (fn) => T.runInBiz({ bizId: DC.DEMO_BIZ }, fn);
    await assert.rejects(() => inDemo(() => WA.send('tok', '123456789', '972501234567', { text: 'x' })), (e) => e.details && e.details.reason === 'demo-no-send');
    await assert.rejects(() => inDemo(() => YC.yemotCall({ base: 'http://127.0.0.1:1/', key: 'k', timeoutMs: 100 }, 'X', {})), (e) => e.code === 'demo-no-send');
    const sm = await SM.sendMsg(FS.getFirestore(), DC.DEMO_BIZ, { gm: { st: 'ok' } }, { to: 'a@b.example' }, Date.now());
    assert.equal(sm.ok, false); assert.equal(sm.why, 'demo-no-send');
    await assert.rejects(() => T.runInBiz({ bizId: A }, () => WA.send('', '123456789', '972501234567', { text: 'x' })), (e) => e.details && e.details.reason === 'no-wa-token', 'בעסק אחר – ממשיך כרגיל');
  });
});
const DC_SEND = () => DC.SENDING_FEATURES;
