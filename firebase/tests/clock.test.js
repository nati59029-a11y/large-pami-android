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

  it('שעות נוספות שבועיות: מעל 42 שעות רגילות (משבוע ראשון) – 125%; שעות נוספות יומיות לא נספרות שוב; ימי השבוע מהחודש הקודם נצברים', () => {
    const H1 = 3600000, cfg = CC.cfgOf({});
    assert.equal(CC.wdOf('2026-11-01'), 0);
    const day = (d, h) => ({ id: d, who: 'u1', in: CC.atHM(d, '08:00'), out: CC.atHM(d, '08:00') + h * H1, brk: [] });
    // א׳–ה׳, 9 שעות ביום: בכל יום 516 רגילות + 24 ב-125%. רגילות בשבוע 2580 = 43 שעות → 60 דקות שבועיות ביום ה׳
    const r = CC.monthRep(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'].map((d) => day(d, 9)), cfg, Date.now(), new Map())[0];
    assert.deepEqual(r.days.map((x) => x.ow), [0, 0, 0, 0, 60]);
    assert.deepEqual([r.tot.reg, r.tot.o1, r.tot.ow, r.tot.o2], [2520, 120, 60, 0]);
    assert.equal(r.tot.pay, Math.round(2520 + (120 + 60) * 1.25));
    // שבוע שמתחיל בחודש הקודם (א׳ 29.11): הימים של נובמבר נצברים אבל לא מוצגים בדוח של דצמבר
    const x = CC.monthRep(['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'].map((d) => day(d, 9)), cfg, Date.now(), new Map(), '2026-12-01')[0];
    assert.deepEqual(x.days.map((d) => d.d), ['2026-12-01', '2026-12-02', '2026-12-03']);
    assert.equal(x.tot.days, 3); assert.equal(x.tot.ow, 60); assert.equal(x.tot.reg, 516 * 3 - 60);
    // תקן שבועי שהוגדר (40)
    const y = CC.monthRep(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05'].map((d) => day(d, 9)), CC.cfgOf({ wkh: 40 }), Date.now(), new Map())[0];
    assert.equal(y.tot.ow, 2580 - 2400);
  });

  it('יום מנוחה וחגים: ערב שבת מ-17:00 עד מוצ"ש 19:00 (ברירת מחדל) – 150%; חג שסומן – כל היום; לא נכנס לשעות הנוספות היומיות', () => {
    const cfg = CC.cfgOf({});
    assert.deepEqual([cfg.rd, cfg.rS, cfg.rE, cfg.rr, cfg.rest], [6, '17:00', '19:00', 1.5, true]);
    const rec = (d, a, b, brk) => ({ id: d + a, who: 'u1', in: CC.atHM(d, a), out: CC.atHM(d, b), brk: brk || [] });
    assert.equal(CC.wdOf('2026-11-06'), 5);
    assert.equal(CC.restMin(rec('2026-11-06', '16:00', '20:00'), Date.now(), cfg), 180, 'שישי 16–20 → 3 שעות מנוחה');
    assert.equal(CC.restMin(rec('2026-11-07', '18:00', '21:00'), Date.now(), cfg), 60, 'שבת 18–21 → שעה מנוחה');
    assert.equal(CC.restMin(rec('2026-11-06', '17:00', '20:00', [{ s: CC.atHM('2026-11-06', '18:00'), e: CC.atHM('2026-11-06', '18:30') }]), Date.now(), cfg), 150, 'הפסקה בחלון לא נספרת');
    assert.equal(CC.restMin(rec('2026-11-06', '16:00', '20:00'), Date.now(), CC.cfgOf({ rest: false })), 0, 'כבוי');
    assert.equal(CC.restMin(rec('2026-11-04', '09:00', '13:00'), Date.now(), CC.cfgOf({ hol: ['2026-11-04'] })), 240, 'חג – כל היום');
    assert.equal(CC.restMin(rec('2026-11-03', '20:00', '23:00'), Date.now(), CC.cfgOf({ hol: ['2026-11-04'] })), 0, 'ערב חג לא נספר (רק התאריך שסומן)');
    // שישי 10:00–20:00: 600 נטו, 180 מנוחה → 420 רגילות (בלי 125%)
    const r = CC.monthRep([rec('2026-11-06', '10:00', '20:00')], cfg, Date.now(), new Map())[0];
    assert.deepEqual([r.tot.net, r.tot.rs, r.tot.reg, r.tot.o1, r.tot.o2], [600, 180, 420, 0, 0]);
    assert.equal(r.tot.pay, Math.round(420 + 180 * 1.5));
    assert.equal(r.days[0].recs[0].rs, 180);
    // יום מנוחה אחר (ראשון) ושעות אחרות
    const c2 = CC.cfgOf({ rd: 0, rS: '18:00', rE: '20:00' });
    assert.equal(CC.restMin(rec('2026-11-07', '17:00', '23:00'), Date.now(), c2), 300);
  });

  it('דוח: דיווח פתוח וארוך מ-16 שעות מסומנים ברשומה', () => {
    const t0 = CC.atHM('2026-11-03', '08:00'), H1 = 3600000;
    const r = CC.monthRep([{ id: 'a', who: 'u1', in: t0, out: t0 + 20 * H1, brk: [] }, { id: 'b', who: 'u1', in: t0 + 21 * H1, out: null, brk: [] }], CC.cfgOf({}), t0 + 22 * H1, new Map())[0];
    const L = r.days.flatMap((d) => d.recs);
    assert.deepEqual(L.map((x) => [x.id, x.long, x.open]), [['a', true, false], ['b', false, true]]);
    assert.equal(L[0].net, 16 * 60);
    assert.deepEqual([r.tot.long, r.tot.open], [1, 1]);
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
    // סבב 2: תקן שבועי, יום מנוחה, חגים
    const c2 = await call(MGR, { op: 'setCfg', wkh: 40, rest: true, rd: 6, rS: '16:30', rE: '19:30', rr: 2, hol: ['2026-12-25', '2026-12-24', '2026-12-25'] });
    assert.deepEqual([c2.r.cfg.wkh, c2.r.cfg.rS, c2.r.cfg.rE, c2.r.cfg.rr, c2.r.cfg.hol], [40, '16:30', '19:30', 2, ['2026-12-24', '2026-12-25']]);
    for (const bad of [{ wkh: 0 }, { rd: 7 }, { rS: '25:00' }, { hol: ['2026-13-01'] }, { hol: 'x' }, { rest: 'yes' }, { hol: Array.from({ length: 61 }, (_, i) => CC.addDay('2026-01-01', i)) }]) {
      assert.equal(R(await call(MGR, Object.assign({ op: 'setCfg' }, bad))), 'bad-cfg', JSON.stringify(bad).slice(0, 40));
    }
    const c3 = await call(MGR, { op: 'setCfg', wkh: null, rr: null, hol: [] });
    assert.deepEqual([c3.r.cfg.wkh, c3.r.cfg.rr, c3.r.cfg.hol], [42, 1.5, []]);
  });

  it('חפיפה: אישור בקשה / עריכה / הוספה שחופפים לדיווח קיים נדחים (overlap); הבקשה אפשר לדחות; נגיעה בקצה מותרת', async () => {
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { ph: true } })), 'ok');
    const day = CC.dayKey(Date.now() - 2 * 24 * 3600000);
    const a = await call(MGR, { op: 'edit', uid: E1, day, in: '10:00', out: '12:00', note: 'דיווח חסר' });
    assert.equal(R(a), 'ok');
    const rq = await call(E1, { op: 'req', day, in: '11:00', out: '13:00', note: 'שכחתי' });
    assert.equal(R(rq), 'ok');
    const x = await call(MGR, { op: 'ans', id: rq.r.id, ok: true });
    assert.equal(R(x), 'overlap'); assert.match(x.msg, /לדחות את הבקשה/);
    assert.equal((await get(`b/${A}/clkreq/${rq.r.id}`)).st, 'wait', 'הבקשה לא נתקעה – עדיין ממתינה');
    assert.equal(R(await call(MGR, { op: 'ans', id: rq.r.id, ok: false, note: 'חופף' })), 'ok');
    assert.equal((await get(`b/${A}/clkreq/${rq.r.id}`)).st, 'no');
    assert.equal(R(await call(MGR, { op: 'edit', uid: E1, day, in: '10:00', out: '10:30', note: 'x' })), 'overlap', 'אותה דקה');
    assert.equal(R(await call(MGR, { op: 'edit', uid: E1, day, in: '09:00', out: '10:30', note: 'x' })), 'overlap');
    assert.equal(R(await call(MGR, { op: 'edit', uid: E1, day, in: '09:00', note: 'פתוח' })), 'overlap', 'דיווח פתוח שמתחיל לפני');
    const b = await call(MGR, { op: 'edit', uid: E1, day, in: '12:00', out: '13:00', note: 'צמוד' });
    assert.equal(R(b), 'ok', 'יציאה 12:00 וכניסה 12:00 – לא חפיפה');
    assert.equal(R(await call(MGR, { op: 'edit', id: b.r.id, day, in: '11:30', out: '13:00', note: 'x' })), 'overlap', 'עריכה לתוך דיווח אחר');
    assert.equal(R(await call(MGR, { op: 'edit', id: b.r.id, day, in: '12:10', out: '13:00', note: 'רק אני' })), 'ok', 'לא חופף עם עצמו');
    // אישור בקשה לדיווח חדש באותה דקה שבה יש כבר דיווח (המזהה תפוס) – overlap ולא שגיאה כללית
    const rq2 = await call(E1, { op: 'req', day, in: '10:00', out: '10:05', note: 'כפול' });
    assert.equal(R(await call(MGR, { op: 'ans', id: rq2.r.id, ok: true })), 'overlap');
    // בקשה שלא חופפת – מאושרת
    const rq3 = await call(E1, { op: 'req', day, in: '14:00', out: '15:00', note: 'אחה"צ' });
    assert.equal(R(await call(MGR, { op: 'ans', id: rq3.r.id, ok: true })), 'ok');
    assert.equal((await all(`b/${A}/clk`)).length, 3);
  });

  it('תיקון שומר את ההפסקות (לא מסנן) ואת ההפסקות הקודמות ביומן; עובד שהשעון כבוי לו – לא שולח בקשה', async () => {
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { ph: true } })), 'ok');
    const i = await call(E1, { op: 'punch', act: 'in' });
    for (const act of ['bs', 'be', 'out']) assert.equal(R(await call(E1, { op: 'punch', act })), 'ok', act);
    const b0 = (await get(`b/${A}/clk/${i.r.id}`)).brk;
    assert.equal(b0.length, 1);
    const day = CC.dayKey(Date.now() - 24 * 3600000);
    assert.equal(R(await call(MGR, { op: 'edit', id: i.r.id, day, in: '08:00', out: '09:00', note: 'שעות שגויות' })), 'ok');
    const d = await get(`b/${A}/clk/${i.r.id}`);
    assert.deepEqual(d.brk, b0, 'ההפסקות לא נמחקו');
    assert.deepEqual(d.fix[0].brk, b0, 'ההפסקות הקודמות ביומן');
    const rep = await call(MGR, { op: 'rep', m: day.slice(0, 7), uid: E1 });
    const r = rep.r.emps[0].days.find((x) => x.d === day).recs.find((x) => x.id === i.r.id);
    assert.equal(r.brk, 0, 'הפסקה מחוץ לטווח החדש לא נספרת (recMin חותך)'); assert.equal(r.net, 60);
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E2, on: false })), 'ok');
    assert.equal(R(await call(E2, { op: 'req', day, in: '08:00', out: '09:00', note: 'x' })), 'not-on');
  });

  it('טאבלט: מונה לפי מכשיר (dev) – טאבלט נעול לא נועל טאבלט אחר; התראה למנהלים בנעילה; עובד לא פעיל – "לא פעיל"', async () => {
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E1, on: true, m: { tab: true }, code: '25801' })), 'ok');
    assert.equal(R(await call(MGR, { op: 'setEmp', uid: E2, on: true, m: { tab: true }, code: '36912' })), 'ok');
    await put(`b/${A}/staff/${MGR}`, { pushTokens: ['tok-m'] });
    const sent = [];
    CK.O.send = async (toks, msg, o) => { sent.push({ toks, msg, o }); return toks.map((token) => ({ token, ok: true })); };
    try {
      const DA = 'devAAAA1111', DB = 'devBBBB2222';
      assert.equal(R(await call(MGR, { op: 'tabWho', code: '25801', br: 'br_a', dev: 'x' })), 'bad-input', 'מזהה מכשיר לא תקין');
      let last;
      for (let n = 0; n < 5; n++) last = await call(MGR, { op: 'tabWho', code: '4' + String(700 + n), br: 'br_a', dev: DA });
      assert.equal(R(last), 'code-locked'); assert.doesNotMatch(last.msg, /בכל העסק/);
      assert.equal(R(await call(MGR, { op: 'tabWho', code: '25801', br: 'br_a', dev: DA })), 'code-locked', 'טאבלט א׳ נעול');
      const w = await call(MGR, { op: 'tabWho', code: '25801', br: 'br_b', dev: DB });
      assert.equal(R(w), 'ok', 'טאבלט ב׳ לא נעול'); assert.equal(w.r.name, 'דנה');
      assert.equal(sent.length, 1, 'התראה אחת למנהלים'); assert.deepEqual(sent[0].toks, ['tok-m']);
      assert.equal(sent[0].msg.k, 'clk'); assert.match(sent[0].msg.title, /ננעל/); assert.equal(sent[0].o.bizId, A);
      assert.ok(await get(`b/${A}/clkcfg/f_d_${DA}`)); assert.equal(await get(`b/${A}/clkcfg/f_u_${MGR}`), null);
      // עובד שהושבת
      await put(`b/${A}/staff/${E2}`, { active: false });
      const x = await call(MGR, { op: 'tabWho', code: '36912', br: 'br_a', dev: DB });
      assert.equal(R(x), 'no-user'); assert.match(x.msg, /לא פעיל/);
      assert.equal(R(await call(MGR, { op: 'tab', code: '36912', act: 'in', br: 'br_a', dev: DB })), 'no-user');
    } finally { CK.O.send = null; }
  });
});
