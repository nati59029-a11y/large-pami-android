'use strict';
// המזכירה ממלאת טפסים – שלב 3 (29.11.2026): כרטיס "פרטי עסק לטפסים" – secSens op: fcGet / fcSet / fcBank / fcSig (lib/sec-fcard.js).
// מול האמולטור, חלק מ-test:multibiz:3. קריטריון: בנק וחתימה נשמרים מוצפנים בלבד; עובד/מנהל סניף מוגבל נדחים; האפליקציה לא קוראת
// ישירות (חוקים); מגבלות גודל וקצב; יומן בלי תוכן; הערכים הרגישים לא חוזרים לאפליקציה.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-fc', B = 'biz-fc2';
const M1 = 'fc_m1', M2 = 'fc_m2', E1 = 'fc_e1', SUPER = 'fc_super', MB = 'fc_mb';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl('secSens'), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
let env, SEC, SENS, FC;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function setDoc(p, data) { await prep((d) => d.doc(p).set(data)); }
const KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

async function seed(o) {
  const opt = Object.assign({ cfg: {} }, o);
  await env.clearFirestore();
  const ver = SEC.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const z of [A, B]) b.set(d.doc('b/' + z), { name: z, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { tasks: true, secretary: true } });
    for (const u of [M1, M2]) { b.set(d.doc(`b/${A}/admins/${u}`), { email: u + '@x.invalid' }); b.set(d.doc(`b/${A}/staff/${u}`), { name: u, role: 'manager', active: true }); }
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דוד', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.invalid' });
    for (const [u, biz, role] of [[M1, A, 'admin'], [M2, A, 'admin'], [E1, A, 'worker'], [MB, B, 'admin']]) b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    // emp כבוי ובלי הרשאת מידע רגיש – הכרטיס לא תלוי בהם
    b.set(d.doc(`b/${A}/sec_cfg/main`), Object.assign({ mode: 'all', mainUid: '', emp: false, pay: {}, sens: {}, mgr: { [M1]: { cv: ver, ca: 1 }, [M2]: { cv: ver, ca: 1 } } }, opt.cfg));
    b.set(d.doc(`b/${B}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, sens: {}, mgr: { [MB]: { cv: ver, ca: 1 } } });
    await b.commit();
  });
}
// PNG קטן ותקין (1x1 שקוף) + ריפוד כדי לעבור את המינימום
const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63fcffff3f0300050001ff5a6d2a0000000049454e44ae426082', 'hex')]).toString('base64');
const BANK = { bank: 'לאומי', br: '802', acct: '12-345-678901', nm: 'ישראל ישראלי' };

before(async () => {
  env = await H.getEnv(); require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core; SENS = require('../functions/lib/sec-sens.js'); FC = require('../functions/lib/sec-fcard.js');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('כרטיס "פרטי עסק לטפסים" (שלב 3)', () => {
  it('שמירה וקריאה: שדות קבועים (כולל ת.ז. כפרט רגיל), שדות חופשיים, אתרים; גרסה עולה', async () => {
    await seed();
    const e = await call(M1, { op: 'fcGet' });
    assert.equal(e.status, 'OK', e.text); assert.deepEqual(e.result.f, {}); assert.equal(e.result.bank.has, false); assert.equal(e.result.sig.has, false);
    const r = await call(M1, { op: 'fcSet', f: { name: 'לארג׳ פעמי', vat: '514000000', idn: '012345678', city: 'בני ברק', zip: '' }, ext: [{ k: 'lic', lab: 'מספר רישיון', v: 'A-17' }], doms: ['Forms.Example.co.il'] });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.f, { name: 'לארג׳ פעמי', vat: '514000000', idn: '012345678', city: 'בני ברק' });
    assert.deepEqual(r.result.ext, [{ k: 'lic', lab: 'מספר רישיון', v: 'A-17' }]);
    assert.deepEqual(r.result.doms, ['forms.example.co.il']);
    assert.equal(r.result.ver, 1);
    assert.equal((await call(M2, { op: 'fcSet', f: { name: 'x' } })).result.ver, 2, 'כל מנהל של העסק, גם בלי הרשאת מידע רגיש');
    const raw = await get(`b/${A}/sec_fcard/main`);
    assert.deepEqual(Object.keys(raw).sort(), ['by', 'doms', 'ext', 'f', 't', 'ver']);
  });
  it('עריכה חלקית (patch + ver): משנה רק מה ששלחו, לא דורסת ext/doms/שדות אחרים; ver ישן נדחה', async () => {
    await seed();
    await call(M1, { op: 'fcSet', f: { name: 'עסק', vat: '514000000', city: 'חיפה' }, ext: [{ k: 'lic', lab: 'רישיון', v: 'A-17' }], doms: ['a.example.com'] });
    const p = await call(M2, { op: 'fcSet', patch: true, ver: 1, f: { city: 'עכו', vat: '' } });
    assert.equal(p.status, 'OK', p.text);
    assert.deepEqual(p.result.f, { name: 'עסק', city: 'עכו' });
    assert.deepEqual(p.result.ext, [{ k: 'lic', lab: 'רישיון', v: 'A-17' }]); assert.deepEqual(p.result.doms, ['a.example.com']); assert.equal(p.result.ver, 2);
    const st = await call(M1, { op: 'fcSet', patch: true, ver: 1, f: { name: 'דריסה' } });
    assert.equal(st.reason, 'fc-stale'); assert.equal((await get(`b/${A}/sec_fcard/main`)).f.name, 'עסק');
    assert.equal((await call(M1, { op: 'fcSet', patch: true, ver: 2, f: { pass: 'x' } })).reason, 'bad-field');
  });
  it('בנק וחתימה – מוצפנים בלבד במסד, לא חוזרים לאפליקציה; נפתחים רק בשרת (openBank/openSig)', async () => {
    await seed();
    const b = await call(M1, Object.assign({ op: 'fcBank' }, BANK));
    assert.equal(b.status, 'OK', b.text);
    assert.deepEqual(b.result.bank, { has: true, last4: '8901', t: b.result.bank.t });
    const s = await call(M1, { op: 'fcSig', png: 'data:image/png;base64,' + PNG, w: 300, h: 120 });
    assert.equal(s.status, 'OK', s.text);
    assert.equal(s.result.sig.has, true); assert.equal(s.result.sig.w, 300);
    for (const x of [b, s, await call(M1, { op: 'fcGet' })]) {
      const js = JSON.stringify(x.result);
      for (const w of ['לאומי', '345678', 'ישראלי', PNG.slice(10, 40)]) assert.ok(!js.includes(w), 'ערך רגיש חזר לאפליקציה: ' + w);
    }
    const rb = await get(`b/${A}/sec_fcard/bank`), rs = await get(`b/${A}/sec_fcard/sig`);
    assert.deepEqual(Object.keys(rb).sort(), ['box', 'by', 'last4', 't', 'v']);
    assert.deepEqual(Object.keys(rs).sort(), ['box', 'by', 'h', 't', 'v', 'w']);
    const js = JSON.stringify([rb, rs]);
    // '802' – רק כערך שלם: שלוש ספרות מופיעות לפעמים במקרה בטקסט המוצפן או בחותמת הזמן (22.12.2026)
    for (const w of ['לאומי', '345678', '"802"', ':802', 'ישראלי', PNG.slice(10, 40)]) assert.ok(!js.includes(w), 'טקסט גלוי במסד: ' + w);
    // פתיחה בשרת: אותו עסק ואותו נתיב בלבד
    assert.deepEqual(SENS.open(KEY, A, 'sec_fcard/bank', rb.box), BANK);
    assert.equal(SENS.open(KEY, B, 'sec_fcard/bank', rb.box), null, 'עסק אחר');
    assert.equal(SENS.open(KEY, A, 'sec_fcard/sig', rb.box), null, 'מסמך אחר');
    let ob, os;
    await prep(async (d) => { const t = { doc: (p) => d.doc(`b/${A}/` + p) }; ob = await FC.openBank(t, KEY, A); os = await FC.openSig(t, KEY, A); });
    assert.deepEqual(ob, BANK);
    assert.equal(os.png.toString('base64'), PNG); assert.equal(os.w, 300);
    // מחיקה
    assert.equal((await call(M1, { op: 'fcBank', del: true })).result.bank.has, false);
    assert.equal((await call(M1, { op: 'fcSig', del: true })).result.sig.has, false);
    assert.equal(await get(`b/${A}/sec_fcard/bank`), null);
  });
  it('יומן: כל שינוי נרשם, בלי ערכים מהכרטיס', async () => {
    await seed();
    await call(M1, { op: 'fcSet', f: { name: 'עסק סודי', idn: '012345678' } });
    await call(M1, Object.assign({ op: 'fcBank' }, BANK));
    await call(M1, { op: 'fcSig', png: PNG, w: 10, h: 10 });
    const lg = await coll(`b/${A}/sec_log`);
    assert.deepEqual(lg.map((x) => x.act).sort(), ['fcBank', 'fcSet', 'fcSig']);
    const js = JSON.stringify(lg);
    for (const w of ['עסק סודי', '012345678', 'לאומי', '8901', '345678', 'ישראלי']) assert.ok(!js.includes(w), 'ערך ביומן: ' + w);
  });
  it('הרשאות: עובד, לא מחובר, עסק אחר, מנהל־על שאינו מנהל העסק, מנהל סניף מוגבל – נדחים; חוקים – אף אחד מהאפליקציה', async () => {
    await seed();
    for (const op of [{ op: 'fcGet' }, { op: 'fcSet', f: { name: 'x' } }, Object.assign({ op: 'fcBank' }, BANK), { op: 'fcSig', png: PNG, w: 1, h: 1 }]) {
      assert.equal((await call(E1, op)).status, 'PERMISSION_DENIED', op.op + ' עובד');
      assert.equal((await call(null, op)).status, 'UNAUTHENTICATED', op.op + ' לא מחובר');
      assert.equal((await call(MB, Object.assign({ bizId: A }, op))).status, 'PERMISSION_DENIED', op.op + ' עסק אחר');
      assert.equal((await call(SUPER, Object.assign({ bizId: A }, op))).reason, 'not-biz-admin', op.op + ' מנהל־על');
    }
    await setDoc(`b/${A}/admins/${M1}`, { email: 'x@x.invalid', br: ['b1'] });
    for (const op of ['fcGet', 'fcSet', 'fcBank', 'fcSig']) assert.equal((await call(M1, { op })).reason, 'branch-limited', op);
    await setDoc(`b/${A}/admins/${M1}`, { email: 'x@x.invalid' });
    await call(M1, Object.assign({ op: 'fcBank' }, BANK));
    for (const u of [M1, M2, E1, SUPER, MB]) {
      for (const d of ['main', 'bank', 'sig']) await assertFails(db(u).doc(`b/${A}/sec_fcard/${d}`).get());
      await assertFails(db(u).collection(`b/${A}/sec_fcard`).get());
      await assertFails(db(u).doc(`sec_fcard/main`).get());
    }
    await assertFails(db(M1).doc(`b/${A}/sec_fcard/main`).set({ f: {} }));
    await assertFails(db(M1).doc(`b/${A}/sec_fcard/bank`).delete());
    // הכרטיס של עסק B ריק – לא רואה את A
    const mb = await call(MB, { op: 'fcGet' }); assert.equal(mb.status, 'OK'); assert.equal(mb.result.bank.has, false);
  });
  it('גודל וקלט: שדה לא מוכר, ערך ארוך, יותר מ-50 שדות, אתר לא תקין, בנק לא תקין, חתימה לא PNG / גדולה – נדחים', async () => {
    await seed();
    const R = async (d) => (await call(M1, d)).reason;
    assert.equal(await R({ op: 'fcSet', f: { pass: 'x' } }), 'bad-field');
    assert.equal(await R({ op: 'fcSet', f: { name: 'x'.repeat(81) } }), 'too-long');
    assert.equal(await R({ op: 'fcSet', ext: Array.from({ length: 51 }, (_, i) => ({ k: 'k' + i, lab: 'ש', v: 'v' })) }), 'too-many');
    assert.equal(await R({ op: 'fcSet', ext: [{ k: 'a', lab: 'א', v: '1' }, { k: 'a', lab: 'ב', v: '2' }] }), 'bad-ext');
    assert.equal(await R({ op: 'fcSet', ext: [{ k: 'a', lab: 'א', v: 'x'.repeat(301) }] }), 'too-long');
    assert.equal(await R({ op: 'fcSet', doms: ['http://evil.com/x'] }), 'bad-doms');
    assert.equal(await R({ op: 'fcSet', doms: ['127.0.0.1'] }), 'bad-doms');
    assert.equal(await R(Object.assign({ op: 'fcBank' }, BANK, { acct: '12' })), 'bad-bank');
    assert.equal(await R(Object.assign({ op: 'fcBank' }, BANK, { br: 'abc' })), 'bad-bank');
    assert.equal(await R({ op: 'fcSig', png: Buffer.alloc(200, 1).toString('base64'), w: 10, h: 10 }), 'bad-sig');
    const big = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(201 * 1024)]).toString('base64');
    assert.equal(await R({ op: 'fcSig', png: big, w: 10, h: 10 }), 'bad-sig');
    assert.equal(await R({ op: 'fcSig', png: PNG, w: 0, h: 10 }), 'bad-sig');
    assert.equal(await R({ op: 'fcNope' }), 'bad-op');
    assert.equal(await get(`b/${A}/sec_fcard/main`), null, 'קלט לא תקין לא נשמר');
  });
  it('קצב: שינוי מעבר למכסה בשעה – נדחה (קריאה לא נספרת)', async () => {
    await seed();
    await setDoc(`b/${A}/sec_cfg/use`, { kn: { fc: { [M1]: { h: SEC.hourKey(Date.now()), n: 60 } } } });
    assert.equal((await call(M1, { op: 'fcSet', f: { name: 'x' } })).reason, 'rate-limit');
    assert.equal((await call(M1, { op: 'fcGet' })).status, 'OK');
    assert.equal((await call(M2, { op: 'fcSet', f: { name: 'x' } })).status, 'OK', 'המכסה לכל מנהל בנפרד');
  });
  it('מידע רגיש על עובדים (secSens list) – ההתנהגות הקיימת לא השתנתה: עדיין דורש את המתג וההרשאה', async () => {
    await seed();
    assert.equal((await call(M1, { op: 'list' })).reason, 'sens-off');
  });
});
