'use strict';
// שעון נוכחות (שלב 3, 19.12.2026) – clkApi (functions/clock.js) מול האמולטור (Firestore), והחישוב (lib/clock-core.js) כבדיקת יחידה.
// הפונקציה רצה בתוך תהליך הבדיקה (כמו shifts.test.js / pos-ecode.test.js). נתונים מומצאים.
//   1. חישוב: מרחק, תקן יומי, 125%/150%, הפסקות לא נספרות, דוח חודשי.
//   2. שער: תוספת כבויה – feature-off; עסק legacy – legacy; עובד בלי שעון פעיל – not-on.
//   3. דיווח עצמי: כניסה → הפסקה → חזרה → יציאה; מצב לא נכון נדחה; אין דיווח בשם אחר (uid בקלט נדחה).
//   4. מיקום: בלי מיקום – no-loc; מחוץ ל-100 מ' – far; בתוך הטווח – נשמר עם המרחק והסניף.
//   5. טאבלט: רק מנהל; קוד שגוי נחסם אחרי 5 ניסיונות (גם קוד נכון בזמן הנעילה); הקוד נשמר מגובב בלבד; קוד כפול נדחה; יציאה – רק בקוד המנהל.
//   6. תיקון: עובד מבקש לדיווח שלו בלבד; עובד לא מאשר; מנהל מאשר – הערכים הקודמים נשמרים ב-fix; דחייה לא משנה את הדיווח.
//   7. בידוד: מנהל של עסק אחר לא רואה; עובד רואה רק את שלו (גם בכללים); clkemp / clkcfg סגורים.
process.env.FUNCTIONS_EMULATOR = 'true';
if (!process.env.CARD_ENC_KEY) process.env.CARD_ENC_KEY = Buffer.from('test-only-card-key-32-bytes-0000').toString('base64');

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const CC = require('../functions/lib/clock-core');

const A = 'biz-clk', B = 'biz-clk2', OFF = 'biz-clkoff';
const MGR = 'ck_mgr', E1 = 'ck_e1', E2 = 'ck_e2', MB = 'ck_mb', EOFF = 'ck_eoff', SUPER = 'ck_super';
const PT = { lat: 31.7466, lng: 34.9886 }; // נקודת סניף מומצאת
let env, CK;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const fs = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function all(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())); }); return v; }
async function put(p, v) { await prep((d) => d.doc(p).set(v, { merge: true })); }
const req = (uid, data) => ({ auth: { uid, token: { email: uid + '@x.invalid' } }, data: data || {} });
async function call(uid, data) { try { return { ok: true, r: await CK.api(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const R = (x) => (x.ok ? 'ok' : x.reason);
// נקודה במרחק m מטר צפונה מ-PT
const north = (m) => ({ lat: PT.lat + m / 111320, lng: PT.lng });

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    const biz = (id, f, org) => b.set(d.doc('b/' + id), Object.assign({ name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: f }, org ? { org } : {}));
    biz(A, { clock: true }, { branches: [{ id: 'br_a', name: 'מרכז', on: true }, { id: 'br_b', name: 'צפון', on: true }] });
    biz(B, { clock: true }); biz(OFF, { tasks: true });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהלת', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דנה', role: 'employee', active: true });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'יוסי', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.invalid' });
    b.set(d.doc(`b/${OFF}/staff/${EOFF}`), { name: 'רון', role: 'employee', active: true });
    for (const [u, z, role] of [[MGR, A, 'admin'], [E1, A, 'worker'], [E2, A, 'worker'], [MB, B, 'admin'], [EOFF, OFF, 'worker']]) {
      b.set(d.doc('users/' + u), { bizId: z, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  CK = require('../functions/clock.js')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('שעון נוכחות – חישוב (lib/clock-core.js)', () => {
  it('מרחק, תקן יומי לפי ימי עבודה, ברירות מחדל', () => {
    assert.ok(Math.abs(CC.dist(PT, north(100)) - 100) < 1);
    assert.equal(CC.cfgOf({}).std, 8.6); assert.equal(CC.cfgOf({ wk: 6 }).std, 8); assert.equal(CC.cfgOf({ wk: 5, std: 9 }).std, 9);
    assert.deepEqual([CC.cfgOf(null).ot1, CC.cfgOf(null).r1, CC.cfgOf(null).r2], [2, 1.25, 1.5]);
    assert.equal(CC.cfgOf({ std: 99 }).std, 8.6, 'ערך לא תקין – ברירת מחדל');
  });
  it('שעות נוספות לפי יום: עד התקן רגיל, 2 השעות הבאות 125%, מעבר 150%', () => {
    const c = CC.cfgOf({});
    assert.deepEqual(CC.dayOT(8 * 60, c), { reg: 480, o1: 0, o2: 0 });
    assert.deepEqual(CC.dayOT(10 * 60, c), { reg: 516, o1: 84, o2: 0 });
    assert.deepEqual(CC.dayOT(12 * 60, c), { reg: 516, o1: 120, o2: 84 });
    assert.deepEqual(CC.dayOT(10 * 60, CC.cfgOf({ wk: 6 })), { reg: 480, o1: 120, o2: 0 });
  });
  it('הפסקה לא נספרת; דוח חודשי מסכם לפי יום ועובד', () => {
    const t0 = CC.atHM('2026-11-03', '08:00'), H1 = 3600000;
    const recs = [
      { id: 'a', who: 'u1', name: 'דנה', in: t0, out: t0 + 11 * H1, brk: [{ s: t0 + 4 * H1, e: t0 + 4.5 * H1 }] }, // 10.5 שעות נטו
      { id: 'b', who: 'u1', name: 'דנה', in: CC.atHM('2026-11-04', '09:00'), out: CC.atHM('2026-11-04', '13:00'), brk: [] },
    ];
    const r = CC.monthRep(recs, CC.cfgOf({}), Date.now(), new Map());
    assert.equal(r.length, 1); assert.equal(r[0].tot.days, 2);
    const d1 = r[0].days[0];
    assert.deepEqual([d1.d, d1.net, d1.brk, d1.reg, d1.o1, d1.o2], ['2026-11-03', 630, 30, 516, 114, 0]);
    assert.equal(r[0].tot.net, 630 + 240);
  });
});

describe('שעון נוכחות – clkApi', () => {
  beforeEach(seed);

  it('שער: תוספת כבויה, legacy, עובד בלי שעון פעיל; פעולה לא מוכרת', async () => {
    assert.equal(R(await call(EOFF, { op: 'me' })), 'feature-off');
    assert.equal(R(await call(E1, { op: 'punch', act: 'in' })), 'not-on');
    assert.equal(R(await call(E1, { op: 'nope' })), 'bad-op');
    assert.equal(R(await call(E1, { op: 'emps' })), 'not-manager');
    const me = await call(E1, { op: 'me' });
    assert.equal(me.r.on, false); assert.equal(me.r.st, 'out');
  });

  it('דיווח עצמי: כניסה, הפסקה, חזרה, יציאה; מצב לא נכון נדחה; אין דיווח בשם אחר', async () => {
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { ph: true } })), 'ok');
    assert.equal(R(await call(E1, { op: 'punch', act: 'in', uid: E2 })), 'bad-field', 'uid בקלט – נדחה');
    assert.equal(R(await call(E1, { op: 'punch', act: 'out' })), 'state');
    const i = await call(E1, { op: 'punch', act: 'in', br: 'br_b' });
    assert.equal(R(i), 'ok'); assert.equal(i.r.st, 'in');
    assert.equal(R(await call(E1, { op: 'punch', act: 'in' })), 'state', 'כניסה כפולה');
    assert.equal(R(await call(E1, { op: 'punch', act: 'be' })), 'state');
    assert.equal((await call(E1, { op: 'punch', act: 'bs' })).r.st, 'brk');
    assert.equal((await call(E1, { op: 'me' })).r.st, 'brk');
    assert.equal((await call(E1, { op: 'punch', act: 'be' })).r.st, 'in');
    assert.equal((await call(E1, { op: 'punch', act: 'out' })).r.st, 'out');
    const rec = await get(`b/${A}/clk/${i.r.id}`);
    assert.equal(rec.who, E1); assert.equal(rec.br, 'br_b'); assert.equal(rec.src, 'ph'); assert.equal(rec.by, E1);
    assert.equal(rec.brk.length, 1); assert.ok(Number.isInteger(rec.brk[0].e)); assert.ok(Number.isInteger(rec.out));
    assert.equal((await all(`b/${A}/clk`)).filter((x) => x.who === E2).length, 0, 'לא נרשם כלום על עובד אחר');
    assert.equal(R(await call(E2, { op: 'punch', act: 'in' })), 'not-on');
  });

  it('מיקום: בלי מיקום – no-loc; בלי נקודה – no-point; מחוץ ל-100 מ\' – far; בטווח – נשמר המרחק והסניף', async () => {
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { gps: true } })), 'ok');
    assert.equal(R(await call(E1, { op: 'punch', act: 'in' })), 'no-loc');
    assert.equal(R(await call(E1, Object.assign({ op: 'punch', act: 'in' }, north(10)))), 'no-point');
    assert.equal(R(await call(E1, { op: 'setPt', br: 'br_a', lat: PT.lat, lng: PT.lng })), 'not-manager');
    assert.equal(R(await call(MGR, { op: 'setPt', br: 'nope', lat: PT.lat, lng: PT.lng })), 'bad-br');
    assert.equal(R(await call(MGR, { op: 'setPt', br: 'br_a', lat: PT.lat, lng: PT.lng })), 'ok');
    const far = await call(E1, Object.assign({ op: 'punch', act: 'in' }, north(140)));
    assert.equal(R(far), 'far'); assert.match(far.msg, /100 מטר/);
    assert.equal(R(await call(E1, { op: 'punch', act: 'in', lat: 999, lng: 1 })), 'bad-input');
    assert.equal((await all(`b/${A}/clk`)).length, 0, 'נדחה – לא נרשם');
    const ok = await call(E1, Object.assign({ op: 'punch', act: 'in', acc: 12 }, north(60)));
    assert.equal(R(ok), 'ok');
    const rec = await get(`b/${A}/clk/${ok.r.id}`);
    assert.equal(rec.src, 'gps'); assert.equal(rec.br, 'br_a'); assert.ok(rec.loc.m >= 59 && rec.loc.m <= 61); assert.equal(rec.loc.acc, 12);
  });

  it('טאבלט: רק מנהל; 5 קודים שגויים – נעילה (גם לקוד נכון); הקוד מגובב בלבד; קוד כפול; יציאה בקוד המנהל', async () => {
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { tab: true }, code: '1234' })), 'weak-code');
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { tab: true }, code: '25801' })), 'ok');
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E2, on: true, m: { ph: true }, code: '25801' })), 'code-taken');
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: MGR, on: true, m: { ph: true }, code: '9137' })), 'ok');
    const emp = await get(`b/${A}/clkemp/${E1}`);
    assert.match(emp.k, /^[0-9a-f]{64}$/);
    const dump = JSON.stringify([await all(`b/${A}/clkemp`), await all(`b/${A}/clkcfg`)]);
    assert.ok(!/25801|9137/.test(dump.replace(/[0-9a-f]{64}/g, '')), 'הקוד לא נשמר גלוי');
    assert.equal(R(await call(E1, { op: 'tab', code: '25801', act: 'in', br: 'br_a' })), 'not-manager', 'עובד לא מפעיל טאבלט');
    assert.equal(R(await call(E2, { op: 'tabWho', code: '25801', br: 'br_a' })), 'not-manager');
    // הצלחה: עובד שעובד בכמה סניפים – הדיווח נשמר עם הסניף של הטאבלט
    const w = await call(MGR, { op: 'tabWho', code: '25801', br: 'br_b' });
    assert.equal(w.r.name, 'דנה'); assert.deepEqual(w.r.acts, ['in']);
    const t = await call(MGR, { op: 'tab', code: '25801', act: 'in', br: 'br_b' });
    assert.equal(R(t), 'ok');
    const rec = await get(`b/${A}/clk/${t.r.id}`);
    assert.equal(rec.who, E1); assert.equal(rec.br, 'br_b'); assert.equal(rec.src, 'tab'); assert.equal(rec.by, MGR);
    assert.equal(R(await call(MGR, { op: 'tab', code: '9137', act: 'in', br: 'br_a' })), 'mode', 'למנהל אין דיווח מטאבלט');
    assert.equal(R(await call(MGR, { op: 'tabExit', code: '25801' })), 'bad-code', 'יציאה – רק בקוד המנהל עצמו');
    assert.equal(R(await call(MGR, { op: 'tabExit', code: '9137' })), 'ok');
    // ניסיונות: 4 שגויים נוספים (סה"כ 5 עם הקודם) → נעילה
    let last;
    for (let n = 0; n < 4; n++) last = await call(MGR, { op: 'tabWho', code: '4' + String(700 + n), br: 'br_a' });
    assert.equal(R(last), 'code-locked');
    assert.equal(R(await call(MGR, { op: 'tab', code: '25801', act: 'out', br: 'br_b' })), 'code-locked', 'גם קוד נכון בזמן נעילה');
    assert.equal((await get(`b/${A}/clk/${t.r.id}`)).out, null);
  });

  it('תיקון: עובד מבקש רק לדיווח שלו; עובד לא מאשר; אישור שומר את הקודם; דחייה לא משנה', async () => {
    for (const u of [E1, E2]) assert.equal(R(await call(MGR, { op: 'setEmp', uid: u, on: true, m: { ph: true } })), 'ok');
    const i1 = await call(E1, { op: 'punch', act: 'in' }); await call(E1, { op: 'punch', act: 'out' });
    const i2 = await call(E2, { op: 'punch', act: 'in' });
    const day = CC.dayKey(Date.now() - 24 * 3600000); // אתמול – כדי שהשעות לא ייפלו בעתיד
    assert.equal(R(await call(E1, { op: 'req', rid: i2.r.id, day, in: '00:00', out: '00:01', note: 'x' })), 'not-own');
    assert.equal(R(await call(E1, { op: 'req', rid: i1.r.id, day, in: '00:00', out: '00:01', note: '' })), 'bad-input');
    const rq = await call(E1, { op: 'req', rid: i1.r.id, day, in: '00:00', out: '00:01', note: 'שכחתי לדווח בבוקר' });
    assert.equal(R(rq), 'ok');
    const rq2 = await call(E1, { op: 'req', day, in: '00:02', out: '00:03', note: 'דיווח חסר' });
    assert.equal(R(rq2), 'ok');
    assert.equal(R(await call(E1, { op: 'ans', id: rq.r.id, ok: true })), 'not-manager');
    assert.equal(R(await call(E2, { op: 'ans', id: rq.r.id, ok: true })), 'not-manager');
    const mine = await call(E2, { op: 'reqs' });
    assert.equal(mine.r.reqs.length, 0, 'עובד לא רואה בקשות של אחר');
    const L = await call(MGR, { op: 'reqs' });
    assert.equal(L.r.reqs.length, 2);
    const before0 = await get(`b/${A}/clk/${i1.r.id}`);
    assert.equal(R(await call(MGR, { op: 'ans', id: rq.r.id, ok: true })), 'ok');
    assert.equal(R(await call(MGR, { op: 'ans', id: rq.r.id, ok: false })), 'done');
    const after1 = await get(`b/${A}/clk/${i1.r.id}`);
    assert.equal(after1.in, CC.atHM(day, '00:00')); assert.equal(after1.out, CC.atHM(day, '00:01'));
    assert.equal(after1.fix.length, 1); assert.equal(after1.fix[0].in, before0.in); assert.equal(after1.fix[0].out, before0.out); assert.equal(after1.fix[0].by, MGR); assert.equal(after1.fix[0].req, rq.r.id);
    assert.equal(R(await call(MGR, { op: 'ans', id: rq2.r.id, ok: false, note: 'לא עבדת' })), 'ok');
    assert.equal((await get(`b/${A}/clkreq/${rq2.r.id}`)).st, 'no');
    assert.equal((await all(`b/${A}/clk`)).length, 2, 'דחייה לא יצרה דיווח, ושום דיווח לא נמחק');
    // תיקון ישיר של מנהל – הקודם נשמר
    assert.equal(R(await call(MGR, { op: 'edit', id: i1.r.id, day, in: '00:00', out: '00:02', note: 'תיקון מנהל' })), 'ok');
    assert.equal((await get(`b/${A}/clk/${i1.r.id}`)).fix.length, 2);
    assert.equal(R(await call(E1, { op: 'edit', id: i1.r.id, day, in: '00:00', out: '00:02', note: 'x' })), 'not-manager');
  });

  it('בידוד: מנהל עסק אחר לא רואה; עובד רק את שלו (שרת וכללים); clkemp / clkcfg סגורים', async () => {
    for (const u of [E1, E2]) await call(MGR, { op: 'setEmp', uid: u, on: true, m: { ph: true } });
    const i1 = await call(E1, { op: 'punch', act: 'in' });
    const i2 = await call(E2, { op: 'punch', act: 'in' });
    const now = Date.now(), rg = { from: now - 3600000, to: now + 3600000 };
    assert.equal(R(await call(MB, Object.assign({ op: 'list', bizId: A }, rg))), 'foreign-biz');
    assert.equal((await call(MB, Object.assign({ op: 'list' }, rg))).r.recs.length, 0);
    assert.equal(R(await call(E1, Object.assign({ op: 'list', uid: E2 }, rg))), 'not-own');
    const own = await call(E1, Object.assign({ op: 'list' }, rg));
    assert.deepEqual(own.r.recs.map((x) => x.who), [E1]);
    assert.equal((await call(MGR, Object.assign({ op: 'list' }, rg))).r.recs.length, 2);
    const rep = await call(E1, { op: 'rep', m: CC.dayKey(now).slice(0, 7) });
    assert.deepEqual(rep.r.emps.map((x) => x.uid), [E1]);
    await assertSucceeds(fs(E1).doc(`b/${A}/clk/${i1.r.id}`).get());
    await assertFails(fs(E1).doc(`b/${A}/clk/${i2.r.id}`).get());
    await assertFails(fs(E1).doc(`b/${A}/clk/${i1.r.id}`).update({ out: 1 }));
    await assertFails(fs(E1).doc(`b/${A}/clk/x_1`).set({ who: E1, in: 1, out: null }));
    await assertFails(fs(MB).doc(`b/${A}/clk/${i1.r.id}`).get());
    await assertSucceeds(fs(MGR).doc(`b/${A}/clk/${i2.r.id}`).get());
    await assertFails(fs(MGR).doc(`b/${A}/clkemp/${E1}`).get());
    await assertFails(fs(MGR).doc(`b/${A}/clkcfg/main`).get());
    await put(`b/${A}`, { features: { clock: false } });
    await assertFails(fs(MGR).doc(`b/${A}/clk/${i2.r.id}`).get());
  });

  it('legacy (לארג\' פעמי בלי מסמך) – לא נתמך; הגדרות שעות נוספות – מנהל בלבד ובטווח', async () => {
    await prep(async (d) => { await d.doc('admins/lp_mgr').set({ email: 'lp@x.invalid' }); });
    assert.equal(R(await call('lp_mgr', { op: 'me' })), 'legacy');
    assert.equal(R(await call(E1, { op: 'setCfg', wk: 6 })), 'not-manager');
    assert.equal(R(await call(MGR, { op: 'setCfg', std: 30 })), 'bad-cfg');
    const c = await call(MGR, { op: 'setCfg', wk: 6, ot1: 3 });
    assert.equal(c.r.cfg.std, 8); assert.equal(c.r.cfg.ot1, 3);
    assert.equal((await call(MGR, { op: 'setCfg', std: 9 })).r.cfg.std, 9);
  });
});
