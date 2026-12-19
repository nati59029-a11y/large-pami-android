'use strict';
// שאלון לקוח חדש (שלב 2א, 19.12.2026): onbCreate / onbLoad / onbSave / onbSubmit / onbAdmin (functions/onb.js) וליבת החישוב (lib/onb-core.js).
// רץ מול האמולטור (auth, firestore, storage, functions), חלק מ-test:multibiz:1.
// בודק: רק מנהל־על יוצר ומנהל; אסימון פג / לא קיים נדחה; ערך לא חוקי נדחה; submit מדליק רק סטנדרטי; בתשלום נכנס לתור ולא נדלק;
// proposal לא משנה כלום; קטגוריות שכבר ממתינות לא נמחקות; submit פעמיים לא מכפיל; אחרי submit אין עריכה.

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const C = require('../functions/lib/onb-core');

const NEWB = 'onb-new', OLD = 'onb-old', LEG = 'onb-leg';
const SUPER = 'ob_super', MGR = 'ob_mgr', W = 'ob_w', OUT = 'ob_out';
const BASE = { scan: true, showHs: false, showLbl: false, showEdb: false, showAct: false, showEnt: false, requests: false };

const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${name}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: json && json.error && json.error.details && json.error.details.reason, result: json && json.result, text };
}

let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function getDoc(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function setDoc(p, v, merge) { await prep(async (d) => { await d.doc(p).set(v, merge ? { merge: true } : {}); }); }
async function coll(p) { let L = []; await prep(async (d) => { L = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return L; }

async function seed() {
  await env.clearFirestore();
  const now = Date.now();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const [id, at] of [[NEWB, now - 86400000], [OLD, 1]]) {
      b.set(d.doc('b/' + id), { name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: at, createdBy: SUPER, features: Object.assign({}, BASE), brand: { name: 'חנות ' + id, logoPath: '', colors: {}, base: 'dark-gold', updatedAt: 1, updatedBy: 'x' } });
      b.set(d.doc(`b/${id}/private/info`), { ownerEmail: 'o@example.invalid', ownerPhone: '0501234567', adv: {} });
    }
    b.set(d.doc('b/' + LEG), { name: LEG, status: 'active', dataRoot: 'b', createdAt: now, features: {}, onbAt: 5 });
    b.set(d.doc(`b/${NEWB}/admins/${MGR}`), { email: MGR + '@example.invalid' });
    b.set(d.doc(`b/${NEWB}/staff/${W}`), { name: W, role: 'employee', active: true, pushTokens: [] });
    for (const [u, role] of [[MGR, 'admin'], [W, 'worker']]) b.set(d.doc('users/' + u), { bizId: NEWB, role, active: true, bizStatus: 'active', email: u + '@example.invalid', createdAt: 1 });
    await b.commit();
  });
}
async function create(bizId, extra) {
  const r = await call('onbCreate', SUPER, Object.assign({ bizId }, extra || {}));
  assert.equal(r.status, 'OK', r.text);
  return r.result;
}
// סלולר + מכולת; t.209=כן (ספקים + משימות, סטנדרטי); g.012=design (בתשלום בלי תוספת + לטיפול); g.001 טקסט; t.1209 – מוסתרת (אין "שירותים")
const ANS = { 't.001': ['cell', 'groc'], 't.209': 'yes', 'g.001': 'חנות הדגמה', 't.1209': 'yes' };

before(async () => { env = await H.getEnv(); require('../functions/index.js'); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('שאלון לקוח – ליבת החישוב (בלי אמולטור)', () => {
  const I = C.index(C.load());
  it('המאגר נטען: מזהים ייחודיים, תנאים רק על שאלות קודמות, הסדר: נושא ראשון של g, כל t, שאר g', () => {
    assert.ok(I.Q.length >= 300);
    assert.equal(I.Q[0].id, 'g.001');
    const firstT = I.Q.findIndex((q) => q.id.startsWith('t.')), lastT = I.Q.map((q) => q.id[0]).lastIndexOf('t');
    assert.ok(I.Q.slice(0, firstT).every((q) => q.sec === I.Q[0].sec));
    assert.ok(I.Q.slice(firstT, lastT + 1).every((q) => q.id.startsWith('t.')));
  });
  it('תנאים: =, != (ב-multi: לא סימן), ~, && לפני ||', () => {
    const p = C.parseCond('a=1&&b!=2||c~3');
    assert.equal(C.condOk({ a: '1', b: '1' }, p), true);
    assert.equal(C.condOk({ a: '1', b: '2' }, p), false);
    assert.equal(C.condOk({ a: '1' }, p), false, '!= על שאלה בלי תשובה – לא מתקיים');
    assert.equal(C.condOk({ c: ['x', '3'] }, p), true);
    assert.equal(C.condOk({ a: '1', b: ['2', '4'] }, p), false, 'multi שסומן בו 2 – != לא מתקיים');
  });
  it('תשובה לשאלה מוסתרת לא נספרת; בתשלום לא נפתח לבד; new:* ו-admin לטיפול', () => {
    const r = C.result(I, Object.assign({ 'g.012': 'design' }, ANS), {});
    assert.deepEqual(r.std.map((x) => x.k).sort(), ['suppliers', 'tasks']);
    assert.ok(r.paid.some((x) => x.feat === 'pos'));
    assert.ok(!r.paid.some((x) => x.feat === 'dailyRep'), 't.1209 מוסתרת – dailyRep לא נכנס');
    assert.ok(r.paid.some((x) => x.key === 'opt:g.012=design'));
    assert.ok(r.handle.some((x) => x.key === 'opt:g.012=design'));
    assert.ok(r.handle.some((x) => x.key === 'txt' && x.a.includes('חנות הדגמה')));
    assert.ok(r.cats.some((c) => c.k === 'inc' && c.n === 'מכירת מכשירים'));
  });
  it('cleanVal: מזהה לא קיים / ערך מחוץ לאפשרויות / טקסט ארוך – נדחים; dk מותר', () => {
    assert.throws(() => C.cleanVal(I, 'g.999', 'x'), /unknown-q/);
    assert.throws(() => C.cleanVal(I, 'g.002', 'hack'), /bad-value/);
    assert.throws(() => C.cleanVal(I, 't.001', ['cell', 'zzz']), /bad-value/);
    assert.throws(() => C.cleanVal(I, 'g.001', 'א'.repeat(501)), /too-long/);
    assert.throws(() => C.cleanVal(I, 'g.001#o', 'x'), /bad-value/, '#o רק בשאלה עם "אחר"');
    assert.equal(C.cleanVal(I, 'g.002', 'dk'), 'dk');
    assert.deepEqual(C.cleanVal(I, 't.001', ['cell', 'cell']), ['cell']);
  });
});

describe('שאלון לקוח – onbCreate / onbAdmin רק למנהל־על', () => {
  it('עובד, מנהל עסק, מחובר בלי עסק ואורח – נדחים', async () => {
    for (const u of [W, MGR, OUT]) {
      assert.equal((await call('onbCreate', u, { bizId: NEWB })).status, 'PERMISSION_DENIED', u);
      assert.equal((await call('onbAdmin', u, { act: 'list' })).status, 'PERMISSION_DENIED', u);
    }
    assert.equal((await call('onbCreate', null, { bizId: NEWB })).status, 'UNAUTHENTICATED');
    assert.equal((await call('onbAdmin', null, { act: 'list' })).status, 'UNAUTHENTICATED');
    assert.equal((await coll('onb')).length, 0);
  });
  it('מנהל־על: עסק חדש – new; עסק ותיק או שכבר הגיש – proposal; האסימון לא נשמר במסד', async () => {
    const a = await create(NEWB);
    assert.equal(a.mode, 'new');
    assert.match(a.token, /^[A-Za-z0-9_-]{32}$/);
    assert.ok(a.exp - Date.now() > 13.9 * 86400000 && a.exp - Date.now() <= 14 * 86400000);
    const d = await getDoc('onb/' + a.id);
    assert.equal(d.st, 'sent'); assert.equal(d.bizId, NEWB);
    assert.ok(!JSON.stringify(d).includes(a.token), 'האסימון עצמו לא נשמר');
    assert.equal((await create(OLD)).mode, 'proposal');
    assert.equal((await create(LEG)).mode, 'proposal');
    assert.equal((await create(NEWB, { mode: 'proposal' })).mode, 'proposal');
    assert.equal((await call('onbCreate', SUPER, { bizId: 'nope-biz' })).reason, 'no-biz');
  });
  it('שליחה חוזרת: הקישור הישן מפסיק לעבוד, והתשובות עוברות לחדש', async () => {
    const a = await create(NEWB);
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk' } })).status, 'OK');
    const b = await create(NEWB);
    assert.equal(b.carried, 1);
    assert.equal((await call('onbLoad', null, { t: a.token })).reason, 'no-token');
    const l = await call('onbLoad', null, { t: b.token });
    assert.equal(l.result.A['g.002'], 'dk');
  });
});

describe('שאלון לקוח – טעינה ושמירה לפי אסימון', () => {
  it('טעינה בלי התחברות: שם העסק מהמיתוג; אסימון לא קיים / לא תקין / פג – נדחים', async () => {
    const a = await create(NEWB);
    const l = await call('onbLoad', null, { t: a.token });
    assert.equal(l.status, 'OK', l.text);
    assert.equal(l.result.name, 'חנות ' + NEWB); assert.equal(l.result.st, 'sent');
    assert.equal((await call('onbLoad', null, { t: 'x'.repeat(32) })).reason, 'no-token');
    assert.equal((await call('onbLoad', null, { t: '../../etc' })).reason, 'no-token');
    assert.equal((await call('onbLoad', null, { t: a.token, x: 1 })).reason, 'bad-input');
    await setDoc('onb/' + a.id, { exp: Date.now() - 1000 }, true);
    assert.equal((await call('onbLoad', null, { t: a.token })).reason, 'expired');
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk' } })).reason, 'expired');
    assert.equal((await call('onbSubmit', null, { t: a.token })).reason, 'expired');
  });
  it('שמירה: ערך לא חוקי / שאלה לא קיימת / טקסט ארוך – נדחים בלי שינוי; שמירה תקינה – started', async () => {
    const a = await create(NEWB);
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.002': 'hack' } })).reason, 'bad-value');
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.999': 'x' } })).reason, 'unknown-q');
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.001': 'א'.repeat(501) } })).reason, 'too-long');
    assert.equal((await call('onbSave', null, { t: a.token, a: { 't.001': 'cell' } })).reason, 'bad-value', 'multi חייב רשימה');
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk', __proto__x: 1 } })).reason, 'unknown-q');
    assert.deepEqual((await getDoc('onb/' + a.id)).A, {});
    assert.equal((await getDoc('onb/' + a.id)).st, 'sent');
    const r = await call('onbSave', null, { t: a.token, a: ANS });
    assert.equal(r.status, 'OK', r.text);
    const d = await getDoc('onb/' + a.id);
    assert.equal(d.st, 'started'); assert.deepEqual(d.A['t.001'], ['cell', 'groc']);
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.001': null } })).status, 'OK');
    assert.equal((await getDoc('onb/' + a.id)).A['g.001'], undefined, 'null = מחיקת תשובה');
  });
  it('מגבלת קצב למסמך: מעל 500 שמירות בשעה – rate', async () => {
    const a = await create(NEWB);
    await setDoc('onb/' + a.id, { rl: { w: Math.floor(Date.now() / 3600000), n: 500 } }, true);
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk' } })).reason, 'rate');
  });
});

describe('שאלון לקוח – הגשה', () => {
  it('עסק חדש: רק סטנדרטי נדלק (עם audit), בתשלום לא נדלק אלא בתור, לטיפול בתור, קטגוריות להוספה; preview לא משנה כלום', async () => {
    await setDoc('b/' + NEWB, { onbCats: { id: 'old', at: 1, add: [{ k: 'exp', n: 'קיימת מקודם' }] } }, true);
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: Object.assign({ 'g.012': 'design' }, ANS) });
    const pv = await call('onbSubmit', null, { t: a.token, preview: true });
    assert.equal(pv.status, 'OK', pv.text);
    assert.deepEqual(pv.result.sum.on.map((x) => x.k).sort(), ['suppliers', 'tasks']);
    assert.ok(pv.result.sum.paid.some((x) => x.key === 'feat:pos'));
    assert.equal((await getDoc('b/' + NEWB)).features.tasks, undefined, 'preview לא מדליק');
    assert.equal((await coll('onbq')).length, 0);
    const r = await call('onbSubmit', null, { t: a.token });
    assert.equal(r.status, 'OK', r.text);
    const b = await getDoc('b/' + NEWB);
    assert.equal(b.features.tasks, true); assert.equal(b.features.suppliers, true);
    assert.notEqual(b.features.pos, true, 'קופה בתשלום – לא נדלקת');
    assert.equal(b.features.showLbl, false, 'שאר התוספות לא השתנו');
    assert.ok(b.onbCats.add.some((c) => c.n === 'קיימת מקודם'), 'קטגוריה שכבר ממתינה לא נמחקה');
    assert.ok(b.onbCats.add.some((c) => c.k === 'inc' && c.n === 'מכירת מכשירים'));
    const q = await coll('onbq');
    assert.ok(q.some((x) => x.kind === 'paid' && x.feat === 'pos' && x.st === 'open'));
    assert.ok(q.some((x) => x.kind === 'handle' && x.key === 'txt'));
    assert.ok(q.some((x) => x.kind === 'handle' && x.key === 'opt:g.012=design'));
    assert.ok(!q.some((x) => x.feat === 'dailyRep'), 'תשובה בשאלה מוסתרת לא נכנסה');
    const au = await coll(`b/${NEWB}/audit`);
    assert.ok(au.some((x) => x.act === 'onbApply' && /tasks/.test(x.note)));
    assert.equal((await getDoc('onb/' + a.id)).st, 'submitted');
    // פעמיים – לא מכפיל, ואין עריכה
    const r2 = await call('onbSubmit', null, { t: a.token });
    assert.equal(r2.result.again, true);
    assert.deepEqual(r2.result.sum.on, r.result.sum.on);
    assert.equal((await coll('onbq')).length, q.length);
    assert.equal((await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk' } })).reason, 'closed');
    const l = await call('onbLoad', null, { t: a.token });
    assert.equal(l.result.st, 'submitted'); assert.deepEqual(l.result.A, {}); assert.ok(l.result.sum);
  });
  it('עסק פעיל (proposal): שום דבר בעסק לא משתנה, רק הצעה אחת בתור; אישור ההצעה פותח כמו עסק חדש', async () => {
    const before = await getDoc('b/' + OLD);
    const a = await create(OLD);
    await call('onbSave', null, { t: a.token, a: ANS });
    const r = await call('onbSubmit', null, { t: a.token });
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.sum.mode, 'proposal');
    assert.deepEqual(await getDoc('b/' + OLD), before, 'מסמך העסק לא השתנה');
    const q = await coll('onbq');
    assert.equal(q.length, 1); assert.equal(q[0].kind, 'prop');
    assert.equal((await call('onbAdmin', SUPER, { act: 'approve', id: q[0].id })).status, 'OK');
    const b = await getDoc('b/' + OLD);
    assert.equal(b.features.tasks, true); assert.notEqual(b.features.pos, true);
    const q2 = await coll('onbq');
    assert.ok(q2.some((x) => x.kind === 'paid' && x.feat === 'pos'));
    assert.equal((await call('onbAdmin', SUPER, { act: 'approve', id: q[0].id })).result.already, true, 'אישור חוזר לא מכפיל');
    assert.equal((await coll('onbq')).length, q2.length);
  });
});

describe('שאלון לקוח – מסך מנהל־על', () => {
  it('list / get / אישור בתשלום (מדליק דרך setBusinessFeatures) / דחייה / טופל / מחירון / ביטול קישור', async () => {
    const p = await call('onbAdmin', SUPER, { act: 'price', base: 199, items: { pos: 120, yemot: 80 } });
    assert.equal(p.status, 'OK', p.text);
    assert.equal((await call('onbAdmin', SUPER, { act: 'price', base: -1, items: {} })).reason, 'bad-price');
    assert.equal((await call('onbAdmin', SUPER, { act: 'price', base: 1, items: { hack: 1 } })).reason, 'unknown-feature');
    const a = await create(NEWB);
    assert.deepEqual((await call('onbLoad', null, { t: a.token })).result.price, { base: 199, items: { pos: 120, yemot: 80 } });
    await call('onbSave', null, { t: a.token, a: Object.assign({ 'g.012': 'design' }, ANS) });
    const s = await call('onbSubmit', null, { t: a.token });
    assert.equal(s.result.sum.paid.find((x) => x.key === 'feat:pos').price, 120);
    const L = await call('onbAdmin', SUPER, { act: 'list' });
    assert.equal(L.status, 'OK', L.text);
    assert.ok(L.result.onb.some((x) => x.id === a.id && x.st === 'submitted'));
    const pos = L.result.q.find((x) => x.feat === 'pos'), opt = L.result.q.find((x) => x.kind === 'paid' && !x.feat), h = L.result.q.find((x) => x.kind === 'handle');
    const g = await call('onbAdmin', SUPER, { act: 'get', id: a.id });
    assert.ok(g.result.rows.some((x) => x.a.includes('סלולר')));
    assert.equal((await call('onbAdmin', SUPER, { act: 'done', id: pos.id })).reason, 'bad-act');
    assert.equal((await call('onbAdmin', SUPER, { act: 'approve', id: pos.id })).status, 'OK');
    assert.equal((await getDoc('b/' + NEWB)).features.pos, true);
    assert.ok((await coll(`b/${NEWB}/audit`)).some((x) => x.act === 'setBusinessFeatures' && x.by === SUPER));
    assert.equal((await call('onbAdmin', SUPER, { act: 'reject', id: opt.id })).result.st, 'rejected');
    assert.equal((await call('onbAdmin', SUPER, { act: 'done', id: h.id })).result.st, 'done');
    assert.equal((await getDoc('onbq/' + h.id)).st, 'done');
    const b = await create(OLD);
    assert.equal((await getDoc('b/' + OLD)).onbOpen, b.exp);
    assert.equal((await call('onbAdmin', SUPER, { act: 'revoke', id: b.id })).status, 'OK');
    assert.equal((await getDoc('b/' + OLD)).onbOpen, undefined, 'ביטול – הסימון נמחק');
    assert.equal((await call('onbLoad', null, { t: b.token })).reason, 'no-token');
    assert.equal((await call('onbAdmin', SUPER, { act: 'zzz' })).reason, 'bad-act');
  });
});

describe('שאלון לקוח – תיקוני סבב 1', () => {
  const O = require('../functions/onb.js')._core;
  const qOf = async (kind) => (await coll('onbq')).filter((x) => x.kind === kind);
  it('1א: list לעסק מחזיר מצב צפוי; "פתיחה אוטומטית" לעסק פעיל – נדחית; שליחה חוזרת בלי בחירה שומרת "הצעה"', async () => {
    let L = (await call('onbAdmin', SUPER, { act: 'list', bizId: NEWB })).result;
    assert.equal(L.expect, 'new'); assert.equal(L.canNew, true);
    L = (await call('onbAdmin', SUPER, { act: 'list', bizId: OLD })).result;
    assert.equal(L.expect, 'proposal'); assert.equal(L.canNew, false);
    assert.equal((await call('onbCreate', SUPER, { bizId: OLD, mode: 'new' })).reason, 'not-new');
    assert.equal((await call('onbCreate', SUPER, { bizId: NEWB, mode: 'zzz' })).reason, 'bad-mode');
    assert.equal((await create(NEWB, { mode: 'proposal' })).mode, 'proposal');
    assert.equal((await call('onbAdmin', SUPER, { act: 'list', bizId: NEWB })).result.expect, 'proposal');
    assert.equal((await create(NEWB)).mode, 'proposal', 'שליחה חוזרת בלי בחירה');
    assert.equal((await create(NEWB, { mode: 'new' })).mode, 'new', 'בחירה מפורשת גוברת');
  });
  it('1ב + הערה 3: בהגשה במצב new השרת בודק שוב – עסק שהושהה / כבר הגיש / ישן → הצעה בלבד, בלי שינוי בעסק', async () => {
    for (const ch of [{ status: 'suspended' }, { onbAt: 7 }, { createdAt: 1 }]) {
      await seed();
      const a = await create(NEWB);
      assert.equal(a.mode, 'new');
      await setDoc('b/' + NEWB, ch, true);
      const before = await getDoc('b/' + NEWB);
      assert.equal(before.onbOpen, a.exp, 'onbOpen = תוקף השאלון');
      delete before.onbOpen;
      await call('onbSave', null, { t: a.token, a: ANS });
      const r = await call('onbSubmit', null, { t: a.token });
      assert.equal(r.status, 'OK', r.text);
      assert.equal(r.result.sum.mode, 'proposal', JSON.stringify(ch));
      assert.deepEqual(await getDoc('b/' + NEWB), before, 'העסק לא השתנה (חוץ ממחיקת onbOpen) ' + JSON.stringify(ch));
      assert.equal((await qOf('prop')).length, 1);
    }
    await seed();
    await setDoc('b/' + NEWB, { status: 'suspended' }, true);
    assert.equal((await create(NEWB)).mode, 'proposal', 'עסק מושהה – הצעה כבר ביצירה');
    assert.equal((await call('onbCreate', SUPER, { bizId: NEWB, mode: 'new' })).reason, 'not-new');
  });
  it('1ג: תוספת שכבויה במפורש לא נדלקת בהגשה – עוברת להצעה; אישור מנהל־על מדליק', async () => {
    await setDoc('b/' + NEWB, { features: { tasks: false } }, true);
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: ANS });
    const r = await call('onbSubmit', null, { t: a.token });
    assert.equal(r.status, 'OK', r.text);
    let b = await getDoc('b/' + NEWB);
    assert.equal(b.features.tasks, false, 'כבויה – נשארת כבויה');
    assert.equal(b.features.suppliers, true, 'השאר נדלק');
    const p = await qOf('prop');
    assert.equal(p.length, 1); assert.equal(p[0].key, 'held');
    assert.deepEqual(p[0].res.std.map((x) => x.k), ['tasks']);
    assert.equal((await call('onbAdmin', SUPER, { act: 'approve', id: p[0].id })).status, 'OK');
    b = await getDoc('b/' + NEWB);
    assert.equal(b.features.tasks, true);
  });
  it('1ג (ליבה): show* שכבויים מהפתיחה – לא נחשבים "כיבוי מפורש", אלא אם נרשם כיבוי ב-audit', () => {
    const bd = { features: { showHs: false, showAct: false, tasks: false, scan: true } };
    assert.deepEqual([...O.heldOff(bd, [])].sort(), ['tasks']);
    assert.deepEqual([...O.heldOff(bd, ['showHs=off,scan=on'])].sort(), ['showHs', 'tasks']);
    const now = Date.now();
    assert.equal(O.isNewBiz('x', { status: 'active', dataRoot: 'b', createdAt: now - 1000 }, now), true);
    assert.equal(O.isNewBiz('largpeami', { status: 'active', dataRoot: 'b', createdAt: now - 1000 }, now), false);
    assert.equal(O.isNewBiz('x', { status: 'active', dataRoot: 'legacy', createdAt: now - 1000 }, now), false);
    assert.equal(O.isNewBiz('x', { status: 'suspended', dataRoot: 'b', createdAt: now - 1000 }, now), false);
  });
  it('הערה 4: אישור הצעה ללארג\' פעמי – נחסם', async () => {
    const id = 'a'.repeat(20) + '_prop_' + 'b'.repeat(16);
    await setDoc('b/largpeami', { name: 'x', status: 'active', dataRoot: 'legacy', features: {} });
    await setDoc('onbq/' + id, { onb: 'a'.repeat(64), bizId: 'largpeami', kind: 'prop', key: 'all', res: { std: [{ k: 'tasks' }], cats: [], paid: [], handle: [] }, st: 'open', at: 1 });
    assert.equal((await call('onbAdmin', SUPER, { act: 'approve', id })).reason, 'biz0');
    assert.equal((await getDoc('onbq/' + id)).st, 'open');
    assert.equal((await getDoc('b/largpeami')).features.tasks, undefined);
  });
  it('הערה 5: אישור ודחייה במקביל לאותו פריט – רק אחד מצליח, והמצב עקבי', async () => {
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: ANS });
    await call('onbSubmit', null, { t: a.token });
    const pos = (await qOf('paid')).find((x) => x.feat === 'pos');
    const [x, y] = await Promise.all([call('onbAdmin', SUPER, { act: 'approve', id: pos.id }), call('onbAdmin', SUPER, { act: 'reject', id: pos.id })]);
    assert.equal(x.status, 'OK', x.text); assert.equal(y.status, 'OK', y.text);
    assert.equal([x, y].filter((r) => !r.result.already).length, 1, 'רק אחד ביצע');
    const st = (await getDoc('onbq/' + pos.id)).st;
    assert.ok(['approved', 'rejected'].includes(st), st);
    assert.equal((await getDoc('b/' + NEWB)).features.pos === true, st === 'approved');
  });
  it('הערה 7: preview שאינו true/false – נדחה בלי הגשה', async () => {
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: ANS });
    for (const v of ['yes', 1, null, {}]) assert.equal((await call('onbSubmit', null, { t: a.token, preview: v })).reason, 'bad-input', String(v));
    assert.equal((await getDoc('onb/' + a.id)).st, 'started');
    assert.equal((await call('onbSubmit', null, { t: a.token, preview: false })).status, 'OK');
    assert.equal((await getDoc('onb/' + a.id)).st, 'submitted');
  });
});

describe('שאלון לקוח – שלב 2ב: באנר למנהל העסק (onbMine)', () => {
  it('status: עובד / מנהל־על / אורח – אין; מנהל העסק רואה שאלון פתוח בלי אסימון', async () => {
    assert.equal((await call('onbMine', MGR, { act: 'status' })).result.open, false, 'אין עדיין שאלון');
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk' } });
    const r = await call('onbMine', MGR, { act: 'status' });
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.open, true); assert.equal(r.result.st, 'started'); assert.ok(r.result.answered >= 1);
    assert.ok(!JSON.stringify(r.result).includes(a.token) && !r.result.token);
    assert.equal((await call('onbMine', W, { act: 'status' })).result.open, false, 'עובד – לא');
    assert.equal((await call('onbMine', W, { act: 'open' })).result.open, false, 'עובד – לא מקבל אסימון');
    assert.equal((await call('onbMine', null, { act: 'status' })).status, 'UNAUTHENTICATED');
    assert.equal((await call('onbMine', OUT, { act: 'status' })).status, 'PERMISSION_DENIED');
    assert.equal((await call('onbMine', MGR, { act: 'zzz' })).reason, 'bad-act');
  });
  it('open: אסימון חדש לאותו שאלון – התשובות עוברות, הישן מפסיק לעבוד, המצב נשמר; שאלון שהוגש – לא נפתח', async () => {
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: { 'g.002': 'dk' } });
    const r = await call('onbMine', MGR, { act: 'open' });
    assert.equal(r.status, 'OK', r.text);
    assert.match(r.result.token, /^[A-Za-z0-9_-]{32}$/);
    assert.notEqual(r.result.token, a.token);
    assert.equal((await call('onbLoad', null, { t: a.token })).reason, 'no-token');
    const l = await call('onbLoad', null, { t: r.result.token });
    assert.equal(l.result.A['g.002'], 'dk'); assert.equal(l.result.mode, 'new');
    assert.equal(l.result.exp, a.exp, 'התוקף לא הוארך');
    assert.ok((await coll(`b/${NEWB}/audit`)).some((x) => x.act === 'onbMine' && x.by === MGR));
    await call('onbSubmit', null, { t: r.result.token });
    assert.equal((await call('onbMine', MGR, { act: 'status' })).result.open, false);
    assert.equal((await call('onbMine', MGR, { act: 'open' })).reason, 'no-onb');
  });
});

describe('שאלון לקוח – שלב 2ב: תזכורת 48 שעות (runRemind)', () => {
  const O = require('../functions/onb.js')._core;
  const mk = (sent, pushed, opt) => Object.assign({
    secrets: () => ({ user: 'sender@example.invalid', pass: 'app-pass-123' }),
    smtp: () => ({ host: 'smtp.example.com', port: 465, from: 'sender@example.invalid' }),
    site: () => 'demo-site',
    transport: () => ({ sendMail: async (m) => { sent.push(m); return { messageId: 'x' }; }, close() {} }),
    push: async (L, msg, data) => { pushed.push({ L, msg, data }); },
  }, opt || {});
  async function seedTok(uid) { await setDoc('push_tokens/' + uid, { pushTokens: ['tok-' + uid] }); }
  it('פעם אחת בלבד: אחרי 48 שעות – התראה למנהל־על ומייל ללקוח (מהשאלון) עם קישור חדש; לפני 48 שעות / הוגש – כלום', async () => {
    await seedTok(SUPER);
    const a = await create(NEWB);
    await call('onbSave', null, { t: a.token, a: { 'g.009': 'טל 050-1111111, מייל Shop@Example.invalid, רחוב 1' } });
    const sent = [], pushed = [];
    let r = await O.runRemind(Date.now(), mk(sent, pushed));
    assert.equal(r.due, 0, 'לפני 48 שעות');
    const now = Date.now() + O.REM_AFTER + 60000;
    r = await O.runRemind(now, mk(sent, pushed));
    assert.equal(r.due, 1); assert.equal(r.mail, 1); assert.equal(r.push, 1);
    assert.deepEqual(pushed[0].data, { k: 'onbr', biz: NEWB });
    assert.deepEqual(pushed[0].L, ['tok-' + SUPER]);
    assert.equal(sent[0].to, 'shop@example.invalid');
    const m = /onb\.html#t=([A-Za-z0-9_-]{32})/.exec(sent[0].text);
    assert.ok(m, 'קישור במייל');
    assert.ok(sent[0].text.includes('https://demo-site.web.app/onb.html#t='));
    assert.equal((await call('onbLoad', null, { t: a.token })).reason, 'no-token', 'הקישור הקודם הוחלף');
    const l = await call('onbLoad', null, { t: m[1] });
    assert.equal(l.status, 'OK'); assert.ok(l.result.A['g.009']);
    // שוב – לא שולחים
    r = await O.runRemind(now + 3600000, mk(sent, pushed));
    assert.equal(r.due, 0); assert.equal(sent.length, 1); assert.equal(pushed.length, 1);
  });
  it('בלי מייל בשאלון – ownerEmail; בלי מייל בכלל / בלי הגדרות מייל – רק התראה; שליחה שנכשלה – הקישור הקודם חוזר לעבוד', async () => {
    await seedTok(SUPER);
    const now = Date.now() + O.REM_AFTER + 60000;
    let a = await create(NEWB);
    let sent = [], pushed = [];
    await O.runRemind(now, mk(sent, pushed));
    assert.equal(sent[0].to, 'o@example.invalid', 'מייל העסק');
    await seed(); await seedTok(SUPER);
    await setDoc(`b/${NEWB}/private/info`, { ownerEmail: '' }, true);
    a = await create(NEWB); sent = []; pushed = [];
    let r = await O.runRemind(now, mk(sent, pushed));
    assert.equal(r.push, 1); assert.equal(sent.length, 0);
    assert.equal((await call('onbLoad', null, { t: a.token })).status, 'OK', 'בלי מייל – הקישור לא מוחלף');
    assert.ok((await getDoc('onb/' + a.id)).rem, 'סומן – לא שוב');
    await seed(); await seedTok(SUPER);
    a = await create(NEWB); sent = []; pushed = [];
    r = await O.runRemind(now, mk(sent, pushed, { secrets: () => null }));
    assert.equal(r.push, 1); assert.equal(r.mail, 0);
    assert.equal((await call('onbLoad', null, { t: a.token })).status, 'OK');
    await seed(); await seedTok(SUPER);
    a = await create(NEWB); sent = []; pushed = [];
    r = await O.runRemind(now, mk(sent, pushed, { transport: () => ({ sendMail: async () => { throw Object.assign(new Error('x'), { code: 'EAUTH' }); } }) }));
    assert.equal(r.mailFail, 1);
    assert.equal((await call('onbLoad', null, { t: a.token })).status, 'OK', 'הקישור הקודם חזר');
    assert.ok((await getDoc('onb/' + a.id)).rem);
    assert.equal((await O.runRemind(now + 1000, mk(sent, pushed))).due, 0, 'לא מנסים שוב');
  });
  it('mailOf: מייל מהטקסט, מייל קופה (סינתטי) / לא תקין – ריק', () => {
    assert.equal(O.mailOf({ 'g.009': 'a@b.co' }, {}), 'a@b.co');
    assert.equal(O.mailOf({}, { ownerEmail: 'X@Y.invalid' }), 'x@y.invalid');
    assert.equal(O.mailOf({}, { ownerEmail: 'bad' }), '');
    assert.equal(O.remindMail({ to: 'a@b.co', from: 's@x.invalid', name: 'חנות\r\nBcc: x', link: 'https://s.web.app/onb.html#t=x', exp: Date.now() }).subject.includes('\n'), false);
  });
});
