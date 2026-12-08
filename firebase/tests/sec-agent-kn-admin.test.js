'use strict';
// גיטי – זיכרון משותף, שלב 4 (7.12.2026): secAdminKn – "מה גיטי למדה" לנתי. מול אמולטור Firestore (הפונקציה רצה בתוך תהליך הבדיקה).
// קריטריון 1 (01-תוכנית.md, שלב 4): מנהל רגיל ועובד מקבלים permission-denied. אין op של ידע ב-secPrefs או ב-STAFF.ops. מחיקה מוסיפה ל-tomb.
//   עריכה עוברת את המסננים: עריכה שמכניסה טלפון לפריט כללי נדחית. בנוסף: הדלקת kn כותבת knAt (שלב 2), מתג החירום, audit בלי הטקסט.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-kna-a', B = 'biz-kna-b';
const M1 = 'ka_m1', MB = 'ka_mb', E1 = 'ka_e1', SUPER = 'ka_super';
let env, F, SEC, STF;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function audits(biz) { let v = []; await prep(async (d) => { v = (await d.collection(`b/${biz}/audit`).get()).docs.map((x) => x.data()).filter((x) => x.act === 'secAdminKn'); }); return v; }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function call(uid, data) { try { return await F.secAdminKn.run(req(uid, data)); } catch (e) { return { err: e.code, reason: e.details && e.details.reason, msg: e.message }; } }

const ID1 = 'kn' + '1'.repeat(16), ID2 = 'kn' + '2'.repeat(16), IG = 'kn' + 'a'.repeat(16);
const T_BIZ = 'הזמנה חדשה נרשמת במסך ההזמנות';
const T_GK = 'כדי להוסיף ספק: מסך הוצאות ← ＋ ספק';
const item = (id, text, o) => Object.assign({ id, t: 5, tu: 5, text, kind: 'app', tl: ['getAppHelp'], pay: false, own: false, br: false, src: { role: 'mgr', ch: 'app', t: 5, uid: M1, mid: 'q1' }, st: 'on', h: id.slice(2) }, o || {});

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const z of [A, B]) b.set(d.doc('b/' + z), { name: 'מאפיית ' + z, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: M1 + '@kn.example' });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: MB + '@kn.example' });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'רחל', role: 'employee', active: true });
    b.set(d.doc(`b/${A}/cust/c1`), { name: 'יוסי כהן' });
    b.set(d.doc('users/' + M1), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: M1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc('users/' + MB), { bizId: B, role: 'admin', active: true, bizStatus: 'active', email: MB + '@x.invalid', createdAt: 1 });
    b.set(d.doc('users/' + E1), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: E1 + '@x.invalid', createdAt: 1 });
    if (opt.cfg !== false) b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, mgr: {}, agentUids: [M1] });
    b.set(d.doc(`b/${A}/sec_kn/main`), { v: 1, items: [item(ID1, T_BIZ), item(ID2, 'דוח השכר נבדק בסוף החודש', { kind: 'biz', tl: ['getPayroll'], pay: true }), null, 7], tomb: [], cur: { [M1]: 9 } });
    b.set(d.doc('sec_gk/main'), { v: 1, items: [{ id: IG, t: 5, tu: 5, text: T_GK, kind: 'app', st: 'on', src: { biz: A, t: 5 }, h: 'a'.repeat(16) }, 'x'], tomb: [] });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  F = require('../functions/index.js');
  SEC = require('../functions/secretary.js'); STF = require('../functions/lib/sec-agent-staff');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('secAdminKn – הרשאות (מנהל־על בלבד, החלטה 6)', () => {
  it('מנהל רגיל, עובד, מנהל של עסק אחר ומשתמש לא מחובר – נחסמים בכל op; מנהל־העל מקבל את הרשימה', async () => {
    for (const op of ['list', 'del', 'flag', 'stop', 'edit', 'off']) {
      const d = { bizId: A, op, pool: 'kn', id: ID1, text: 'x', on: true, off: true };
      const m = await call(M1, d), e = await call(E1, d), mb = await call(MB, d), g = await call(null, d);
      assert.equal(m.err, 'permission-denied', op + ' מנהל: ' + JSON.stringify(m));
      assert.equal(e.err, 'permission-denied', op + ' עובד: ' + JSON.stringify(e));
      assert.ok(mb.err === 'permission-denied', op + ' מנהל עסק אחר: ' + JSON.stringify(mb));
      assert.equal(g.err, 'unauthenticated', op + ' לא מחובר');
    }
    const kn = await get(`b/${A}/sec_kn/main`);
    assert.equal(kn.items.length, 4, 'שום שינוי אחרי ניסיונות חסומים');
    assert.equal((await get(`b/${A}/sec_cfg/main`)).kn, undefined);
    const r = await call(SUPER, { bizId: A, op: 'list' });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.kn.items.map((i) => i.id).sort(), [ID1, ID2]);
    assert.equal(r.gk.items[0].src.biz, A, 'נתי רואה את מקור הפריט הכללי');
    assert.equal(r.flag.on, false);
  });

  it('אין op של ידע ב-secPrefs או ב-STAFF.ops (אין מסך ידע למנהל העסק)', async () => {
    for (const o of STF.STAFF.ops) assert.doesNotMatch(o, /kn|know|learn/i, o);
    const src = fs.readFileSync(path.join(__dirname, '..', 'functions', 'secretary.js'), 'utf8');
    const body = src.slice(src.indexOf('async function secPrefs('), src.indexOf('\nasync function', src.indexOf('async function secPrefs(') + 10));
    assert.ok(body.length > 500);
    assert.doesNotMatch(body, /sec-agent-kn|sec_kn|sec_gk|KN\.|KU\.|op === 'kn/);
    for (const op of ['knList', 'knDel', 'knEdit', 'knOff']) {
      let err = null; try { await SEC.secPrefs.run(req(M1, { op, id: ID1 })); } catch (e) { err = e.code; }
      assert.ok(err, op + ' חייב להיכשל');
    }
    assert.equal((await get(`b/${A}/sec_kn/main`)).items.length, 4);
  });
});

describe('secAdminKn – פעולות', () => {
  it('מחיקה מסירה את הפריט ומוסיפה את הטביעה ל-tomb; ביטול והחזרה; רשומות פגומות ו-cur נשארים', async () => {
    // תיקון בדיקה כוללת, ליקוי 3: הרשומות הפגומות (null, 7) נשארות אחרי כל פעולה, במקומן
    const bad = async (p) => { const L = (await get(p)).items; assert.ok(L.includes(null) && L.includes(7), 'רשומות פגומות נשארו: ' + JSON.stringify(L)); return L; };
    let r = await call(SUPER, { bizId: A, op: 'off', pool: 'kn', id: ID1 });
    assert.equal(r.st, 'off');
    assert.equal((await bad(`b/${A}/sec_kn/main`)).find((i) => i && i.id === ID1).st, 'off');
    r = await call(SUPER, { bizId: A, op: 'on', pool: 'kn', id: ID1 });
    assert.equal(r.st, 'on');
    await bad(`b/${A}/sec_kn/main`);
    r = await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: ID1, text: 'הזמנה חדשה נרשמת במסך ההזמנות בכפתור פלוס' });
    assert.ok(r.edited, JSON.stringify(r));
    assert.equal((await bad(`b/${A}/sec_kn/main`)).length, 4, 'עריכה – אותו מספר רשומות');
    r = await call(SUPER, { bizId: A, op: 'del', pool: 'kn', id: ID1 });
    assert.ok(r.deleted, JSON.stringify(r));
    const d = await get(`b/${A}/sec_kn/main`);
    assert.deepEqual(d.items.slice(1), [null, 7], 'מחיקה – רק הפריט שנמחק יצא; null ו-7 במקומם');
    assert.ok(!d.items.some((i) => i && i.id === ID1));
    assert.ok(d.tomb.includes(ID1.slice(2)), 'הטביעה ב-tomb');
    assert.deepEqual(d.cur, { [M1]: 9 });
    const l = await call(SUPER, { bizId: A, op: 'list' });
    assert.deepEqual(l.kn.items.map((i) => i.id), [ID2]);
    // מחיקה בכללי
    r = await call(SUPER, { bizId: B, op: 'del', pool: 'gk', id: IG });
    assert.ok(r.deleted);
    assert.ok((await get('sec_gk/main')).tomb.includes('a'.repeat(16)));
    assert.deepEqual((await get('sec_gk/main')).items, ['x'], 'גם בכללי – הרשומה הפגומה נשארת');
    assert.equal((await call(SUPER, { bizId: A, op: 'off', pool: 'kn', id: 'kn' + 'f'.repeat(16) })).err, 'not-found');
  });

  it('עריכה עוברת את המסננים: טלפון בפריט כללי נדחה; שם לקוח של העסק המקור בפריט כללי נדחה (גם כשנתי בעסק אחר); עריכה תקינה – by:sa', async () => {
    let r = await call(SUPER, { bizId: A, op: 'edit', pool: 'gk', id: IG, text: 'לבירור: 050-1234567' });
    assert.equal(r.err, 'invalid-argument'); assert.equal(r.reason, 'rejected');
    r = await call(SUPER, { bizId: B, op: 'edit', pool: 'gk', id: IG, text: 'הוספת ספק עבור יוסי כהן במסך הוצאות' });
    assert.equal(r.err, 'invalid-argument', JSON.stringify(r)); assert.match(r.msg, /שמות/);
    r = await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: ID1, text: 'שלחי לי 050-1234567' });
    assert.equal(r.reason, 'rejected');
    assert.equal((await get('sec_gk/main')).items[0].text, T_GK, 'לא השתנה');
    r = await call(SUPER, { bizId: A, op: 'edit', pool: 'gk', id: IG, text: '  כדי להוסיף ספק:   מסך הוצאות ← ＋ ספק ← שמירה ' });
    assert.ok(r.edited, JSON.stringify(r));
    assert.equal(r.text, 'כדי להוסיף ספק: מסך הוצאות ← ＋ ספק ← שמירה', 'מוחזר הנוסח אחרי הניקוי בשרת');
    const g = (await get('sec_gk/main')).items[0];
    assert.equal(g.by, 'sa'); assert.ok(g.et > 0);
    const au = await audits(A);
    assert.ok(au.length >= 3);
    for (const x of au) { assert.doesNotMatch(x.note, /ספק|050|יוסי/); assert.equal(x.by, SUPER); }
  });

  it('הדגל kn: כל הדלקה כותבת knAt; הדלקה חוזרת לא מזיזה אותו; כיבוי; בלי הגדרות – אי אפשר להדליק', async () => {
    const t0 = Date.now();
    let r = await call(SUPER, { bizId: A, op: 'flag', on: true });
    assert.ok(r.ok && r.flag.on);
    let c = await get(`b/${A}/sec_cfg/main`);
    assert.equal(c.kn, true); assert.ok(c.knAt >= t0, 'knAt נכתב');
    assert.equal(c.mode, 'all', 'שאר השדות לא השתנו');
    const at1 = c.knAt;
    await call(SUPER, { bizId: A, op: 'flag', on: true });
    assert.equal((await get(`b/${A}/sec_cfg/main`)).knAt, at1, 'הדלקה כשכבר דלוק – knAt לא זז');
    await call(SUPER, { bizId: A, op: 'flag', on: false });
    c = await get(`b/${A}/sec_cfg/main`);
    assert.equal(c.kn, false);
    await new Promise((res) => setTimeout(res, 5));
    await call(SUPER, { bizId: A, op: 'flag', on: true });
    assert.ok((await get(`b/${A}/sec_cfg/main`)).knAt > at1, 'הדלקה מחדש – knAt חדש');
    // הדגל הישן בלי knAt (רשומה שהודלקה ידנית): הדלקה משלימה knAt
    await prep((d) => d.doc(`b/${A}/sec_cfg/main`).update({ knAt: 0 }));
    await call(SUPER, { bizId: A, op: 'flag', on: true });
    assert.ok((await get(`b/${A}/sec_cfg/main`)).knAt > 0);
    await seed({ cfg: false });
    r = await call(SUPER, { bizId: A, op: 'flag', on: true });
    assert.equal(r.err, 'failed-precondition');
    assert.equal(await get(`b/${A}/sec_cfg/main`), null, 'לא נוצר מסמך');
  });

  it('מתג החירום של המאגר הכללי – בשורש, בלי לגעת בפריטים', async () => {
    let r = await call(SUPER, { bizId: B, op: 'stop', off: true });
    assert.equal(r.off, true);
    let g = await get('sec_gk/main');
    assert.equal(g.off, true); assert.equal(g.items.length, 2);
    assert.equal((await call(SUPER, { bizId: A, op: 'list' })).gk.off, true);
    r = await call(SUPER, { bizId: B, op: 'stop', off: false });
    g = await get('sec_gk/main'); assert.equal(g.off, false);
    assert.equal((await call(SUPER, { bizId: A, op: 'zap' })).reason, 'bad-op');
    assert.equal((await call(SUPER, { bizId: A, op: 'del', pool: 'xx', id: ID1 })).reason, 'bad-pool');
  });
});

// תיקון בדיקה כוללת, ליקוי 4: מחיקת היסטוריה (secHistory, 93) מוחקת גם את הידע העסקי שנלמד מהשיחות של אותו מנהל (delBySrc → tomb). sec_gk לא נוגע
describe('secHistory – מחיקת היסטוריה מוחקת גם את הידע שנלמד ממנה', () => {
  it('פריטי sec_kn של המנהל יוצאים (טביעה ב-tomb); של משתמש אחר, רשומות פגומות ו-sec_gk – נשארים; נרשם ב-sec_log', async () => {
    const SH = require('../functions/secretary-remind.js');
    const ID3 = 'kn' + '3'.repeat(16);
    await prep(async (d) => {
      await d.doc(`b/${A}/sec_cfg/main`).update({ [`mgr.${M1}`]: { cv: SEC._core.CONSENT_VER, ca: 1 } });
      await d.doc(`b/${A}/sec_chat/${M1}/m/a1`).set({ t: 10, role: 'u', text: 'שאלה' });
      const k = (await d.doc(`b/${A}/sec_kn/main`).get()).data();
      k.items.push(item(ID3, 'משימה חדשה נפתחת במסך המשימות', { src: { role: 'emp', ch: 'app', t: 6, uid: E1, mid: 'q3' } }));
      await d.doc(`b/${A}/sec_kn/main`).set(k);
    });
    const run = async (data) => { try { return await SH.secHistory.run(req(M1, data)); } catch (e) { return { err: e.code, reason: e.details && e.details.reason }; } };
    const a = await run({ op: 'ask' });
    assert.ok(a.token, JSON.stringify(a));
    const r = await run({ op: 'del', token: a.token, sure: true });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.deleted.chat, 1);
    const d = await get(`b/${A}/sec_kn/main`);
    assert.deepEqual(d.items.filter((i) => i && typeof i === 'object').map((i) => i.id), [ID3], 'רק הפריט של משתמש אחר נשאר');
    assert.ok(d.items.includes(null) && d.items.includes(7), 'רשומות פגומות נשארו');
    assert.ok(d.tomb.includes(ID1.slice(2)) && d.tomb.includes(ID2.slice(2)), 'מחיקה רכה – הטביעות ב-tomb (לא נלמד שוב)');
    assert.deepEqual(d.cur, { [M1]: 9 }, 'הסמן לא זז – אין למידה רטרואקטיבית');
    assert.equal((await get('sec_gk/main')).items[0].id, IG, 'המאגר הכללי לא נוגע');
    let lg = []; await prep(async (x) => { lg = (await x.collection(`b/${A}/sec_log`).get()).docs.map((s) => s.data()); });
    assert.ok(lg.some((l) => l.act === 'histDel' && /kn=2/.test(l.note)), JSON.stringify(lg.map((l) => l.note)));
  });
});

// 8.12.2026 (דף אכיל, שלב ד' חלק ב'): פריטי לקוחות (aud:'cust') – "מה גיטי למדה" מהנציגים, רק דרך secAdminKn (מנהל-על)
describe('secAdminKn – פריטי לקוחות (aud:cust)', () => {
  const IC = 'kn' + 'c'.repeat(16);
  const cust = { id: IC, t: 6, tu: 6, text: 'ש: עד מתי אתם פתוחים? ת: עד 22:00.', kind: 'biz', tl: [], pay: false, own: false, br: false, aud: 'cust', src: { role: 'emp', ch: 'mail', t: 6, uid: E1, mid: 'm' + 'a'.repeat(32) }, st: 'on', h: 'c'.repeat(16) };
  const addCust = async () => { const d = await get(`b/${A}/sec_kn/main`); await prep((x) => x.doc(`b/${A}/sec_kn/main`).set(Object.assign({}, d, { items: d.items.concat([cust]) }))); };
  it('list: aud בכל פריט לקוחות, סינון cust / staff, מונה ותקרה; מנהל העסק חסום', async () => {
    await addCust();
    assert.equal((await call(M1, { bizId: A, op: 'list', aud: 'cust' })).err, 'permission-denied');
    let r = await call(SUPER, { bizId: A, op: 'list', aud: 'cust' });
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(r.kn.items.map((i) => [i.id, i.aud]), [[IC, 'cust']]); assert.equal(r.kn.cust, 1); assert.equal(r.kn.custMax, 100);
    r = await call(SUPER, { bizId: A, op: 'list', aud: 'staff' });
    assert.deepEqual(r.kn.items.map((i) => i.id).sort(), [ID1, ID2]);
    r = await call(SUPER, { bizId: A, op: 'list' });
    assert.equal(r.kn.items.length, 3);
    r = await call(SUPER, { bizId: B, op: 'list', aud: 'cust' });
    assert.equal(r.kn.items.length, 0, 'עסק אחר – בלי הפריט');
  });
  it('עריכה: נוסח "ש: … ת: …" חובה; שם עובד / לקוח, סכום ומספר – נדחים; עריכה תקינה שומרת את aud; מחיקה – tomb', async () => {
    await addCust();
    for (const [text, re] of [['עד 22:00 בלבד', /ש: … ת: …/], ['ש: מחיר? ת: 25 ₪', /סכומים/], ['ש: הזמנה? ת: מספר 4567', /מספרים/], ['ש: טלפון? ת: 052-1234567', /טלפון/]]) {
      const r = await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: IC, text });
      assert.equal(r.reason, 'rejected', text + ' ' + JSON.stringify(r)); assert.match(r.msg, re, text);
    }
    // החלטת בעל העסק: שם מותר (מנהל-על – בלי בדיקת AI)
    assert.ok((await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: IC, text: 'ש: מי עונה? ת: רחל תענה' })).ok);
    const r = await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: IC, text: 'ש: עד מתי אתם פתוחים? ת: עד 22:00, ובשישי עד 13:30.' });
    assert.ok(r.ok, JSON.stringify(r));
    let it0 = (await get(`b/${A}/sec_kn/main`)).items.find((i) => i && i.id === IC);
    assert.equal(it0.aud, 'cust'); assert.equal(it0.by, 'sa'); assert.deepEqual(it0.tl, []);
    // פריט צוות – עריכה כמו קודם (בלי המסנן של הלקוחות)
    assert.ok((await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: ID1, text: 'הזמנה חדשה נרשמת במסך ההזמנות, משלוח 25 ₪' })).ok);
    assert.ok((await call(SUPER, { bizId: A, op: 'del', pool: 'kn', id: IC })).ok);
    const d = await get(`b/${A}/sec_kn/main`);
    assert.ok(!d.items.some((i) => i && i.id === IC)); assert.ok(d.tomb.length >= 1);
  });
});

describe('secAdminKn – "עונה לבד" / "מבקש אישור" (ok)', () => {
  const IC = 'kn' + 'd'.repeat(16);
  it('op auto: רק מנהל-על, רק פריט לקוחות; ברשימה ok; עריכה לא מוחקת את ok', async () => {
    const d = await get(`b/${A}/sec_kn/main`);
    await prep((x) => x.doc(`b/${A}/sec_kn/main`).set(Object.assign({}, d, { items: d.items.concat([{ id: IC, t: 6, tu: 6, text: 'ש: איפה אתם? ת: באלנבי 5', kind: 'biz', tl: [], pay: false, own: false, br: false, aud: 'cust', ok: false, src: { role: 'emp', ch: 'mail', t: 6 }, st: 'on', h: 'd'.repeat(16) }]) })));
    let r = await call(SUPER, { bizId: A, op: 'list', aud: 'cust' });
    assert.equal(r.kn.items[0].ok, false);
    assert.equal((await call(M1, { bizId: A, op: 'auto', pool: 'kn', id: IC, on: true })).err, 'permission-denied');
    assert.equal((await call(SUPER, { bizId: A, op: 'auto', pool: 'kn', id: IC, on: 'x' })).reason, 'bad-input');
    assert.equal((await call(SUPER, { bizId: A, op: 'auto', pool: 'kn', id: ID1, on: true })).reason, 'bad-input', 'פריט צוות');
    r = await call(SUPER, { bizId: A, op: 'auto', pool: 'kn', id: IC, on: true });
    assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.auto, true);
    let it0 = (await get(`b/${A}/sec_kn/main`)).items.find((i) => i && i.id === IC);
    assert.equal(it0.ok, undefined);
    const r2 = await call(SUPER, { bizId: A, op: 'auto', pool: 'kn', id: IC, on: false });
    assert.equal(r2.ok, true, JSON.stringify(r2)); assert.equal(r2.auto, false);
    assert.ok((await call(SUPER, { bizId: A, op: 'edit', pool: 'kn', id: IC, text: 'ש: איפה אתם? ת: באלנבי 7' })).ok);
    it0 = (await get(`b/${A}/sec_kn/main`)).items.find((i) => i && i.id === IC);
    assert.equal(it0.ok, false); assert.equal(it0.text, 'ש: איפה אתם? ת: באלנבי 7');
    assert.ok((await audits(A)).some((a) => /^auto:kn:/.test(a.note)));
  });
});
