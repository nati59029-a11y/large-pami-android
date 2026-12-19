'use strict';
// שלב 1 (19.12.2026, החלטות בעל המוצר 16, 17, 19): מנהל העסק קובע לבד הרשאות ודרגות לעובדים, ומדליק/מכבה תוספות סטנדרטיות.
// setStaffPerms / setBusinessRanks – מנהל העסק בעסק שלו בלבד: לא בעסק אחר, לא לעצמו, לא למנהל אחר / מנהל־על, ובלי להעניק manager.
//   מתג של תוספת כבויה (למשל קופה בלי pos) – לא משתנה. setOwnFeatures – רק הרשימה הסגורה; עובד נדחה.
// רץ מול האמולטור (auth, firestore, storage, functions), חלק מ-test:multibiz:1.

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-own-a', B = 'biz-own-b', P = 'biz-own-p';
const BASE = { scan: true, shelf: true, tasks: true, suppliers: true, cashClose: true, orders: true };
const MGR = 'op_mgr', MGR2 = 'op_mgr2', W = 'op_w', W2 = 'op_w2', SM = 'op_sm', SUPER = 'op_super', BW = 'op_bw', PM = 'op_pm', PW = 'op_pw', LM = 'op_lm';
const DEF = require('../functions/lib/roles.js').DEFAULT_PERMS;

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
async function acts(biz) { let L = []; await prep(async (d) => { L = (await d.collection(`b/${biz}/audit`).get()).docs.map((x) => x.data()); }); return L; }

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const [id, f] of [[A, BASE], [B, BASE], [P, Object.assign({ pos: true }, BASE)]]) {
      b.set(d.doc('b/' + id), { name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: f, brand: { name: id, logoPath: '', colors: {}, base: 'dark-gold', updatedAt: 1, updatedBy: 'x' } });
      b.set(d.doc(`b/${id}/private/info`), { ownerEmail: 'o@example.invalid', ownerPhone: '0501234567', adv: {} });
    }
    for (const u of [MGR, MGR2]) { b.set(d.doc(`b/${A}/admins/${u}`), { email: u + '@example.invalid' }); b.set(d.doc(`b/${A}/staff/${u}`), { name: u, role: 'manager', active: true, pushTokens: [] }); }
    b.set(d.doc(`b/${A}/staff/${W}`), { name: W, role: 'employee', active: true, pushTokens: [] }); // עובד ישן: בלי perms
    b.set(d.doc(`b/${A}/staff/${W2}`), { name: W2, role: 'employee', active: true, pushTokens: [], rank: '', perms: Object.assign({}, DEF, { pos: true, yl: true }) }); // קופה שמנהל־על הדליק
    b.set(d.doc(`b/${A}/staff/${SM}`), { name: SM, role: 'manager', active: true, pushTokens: [] }); // מסמך עובד עם role=manager, בלי admins
    b.set(d.doc(`b/${A}/staff/${SUPER}`), { name: SUPER, role: 'employee', active: true, pushTokens: [] });
    b.set(d.doc(`b/${B}/staff/${BW}`), { name: BW, role: 'employee', active: true, pushTokens: [] });
    b.set(d.doc(`b/${P}/admins/${PM}`), { email: PM + '@example.invalid' });
    b.set(d.doc(`b/${P}/staff/${PW}`), { name: PW, role: 'employee', active: true, pushTokens: [] });
    b.set(d.doc('admins/' + LM), { email: LM + '@example.invalid' }); // מנהל לארג' פעמי (legacy, בלי users)
    for (const [u, biz, role] of [[MGR, A, 'admin'], [MGR2, A, 'admin'], [W, A, 'worker'], [W2, A, 'worker'], [SM, A, 'worker'], [BW, B, 'worker'], [PM, P, 'admin'], [PW, P, 'worker']]) b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@example.invalid', createdAt: 1 });
    await b.commit();
  });
}

before(async () => { env = await H.getEnv(); await GM.start(); require('../functions/index.js'); });
after(async () => { await GM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('שלב 1 – מנהל העסק קובע הרשאות ודרגות לעובדים', () => {
  it('מנהל העסק משנה הרשאות לעובד בעסק שלו (גם עם bizId של העסק שלו), עם audit בשמו', async () => {
    const r = await call('setStaffPerms', MGR, { uid: W, perms: Object.assign({}, DEF, { incR: true, sal: true }) });
    assert.equal(r.status, 'OK', r.text);
    const s = await getDoc(`b/${A}/staff/${W}`);
    assert.equal(s.perms.incR, true); assert.equal(s.perms.sal, true); assert.equal(s.role, 'employee');
    assert.equal((await call('setStaffPerms', MGR, { bizId: A, uid: W, perms: Object.assign({}, DEF, { rep: true }) })).status, 'OK');
    const L = (await acts(A)).filter((a) => a.act === 'setStaffPerms');
    assert.equal(L.length, 2); assert.ok(L.every((a) => a.by === MGR));
  });
  it('לא בעסק אחר: bizId של עסק אחר – foreign-biz; עובד של עסק אחר – no-staff; לא השתנה כלום', async () => {
    assert.equal((await call('setStaffPerms', MGR, { bizId: B, uid: BW, perms: { incR: true } })).reason, 'foreign-biz');
    assert.equal((await call('setStaffPerms', MGR, { uid: BW, perms: { incR: true } })).reason, 'no-staff');
    assert.equal((await call('setBusinessRanks', MGR, { bizId: B, ranks: [] })).reason, 'foreign-biz');
    assert.equal((await getDoc(`b/${B}/staff/${BW}`)).perms, undefined);
    assert.equal((await getDoc(`b/${B}/private/info`)).ranks, undefined);
  });
  it('לא את עצמו, לא מנהל אחר, לא מנהל־על ולא מסמך עובד עם role=manager', async () => {
    assert.equal((await call('setStaffPerms', MGR, { uid: MGR, perms: { incR: true } })).reason, 'self');
    assert.equal((await call('setStaffPerms', MGR, { uid: MGR2, perms: { pos: true } })).reason, 'is-admin');
    assert.equal((await call('setStaffPerms', MGR, { uid: SUPER, perms: { incR: true } })).reason, 'is-admin');
    assert.equal((await call('setStaffPerms', MGR, { uid: SM, perms: { incR: true } })).reason, 'is-admin');
    assert.equal((await getDoc(`b/${A}/admins/${MGR2}`)).perms, undefined);
    assert.equal((await getDoc(`b/${A}/staff/${SUPER}`)).perms, undefined);
    assert.equal((await getDoc(`b/${A}/staff/${SM}`)).perms, undefined);
  });
  it('אי אפשר להעניק manager: role בקלט – bad-input; role/admin בתוך perms – bad-perms; התפקיד לא השתנה', async () => {
    assert.equal((await call('setStaffPerms', MGR, { uid: W, role: 'manager', perms: { incR: true } })).reason, 'bad-input');
    assert.equal((await call('setStaffPerms', MGR, { uid: W, perms: { role: 'manager' } })).reason, 'bad-perms');
    assert.equal((await call('setStaffPerms', MGR, { uid: W, perms: { admin: true } })).reason, 'bad-perms');
    assert.equal((await getDoc(`b/${A}/staff/${W}`)).role, 'employee');
    assert.equal((await getDoc(`users/${W}`)).role, 'worker');
    assert.equal(await getDoc(`b/${A}/admins/${W}`), null);
  });
  it('קופה בלי תוספת pos: מנהל העסק לא מדליק ולא מכבה (נשאר הערך הקודם); שאר המתגים משתנים', async () => {
    const r = await call('setStaffPerms', MGR, { uid: W, perms: Object.assign({}, DEF, { pos: true, posMgr: true, incR: true }) });
    assert.equal(r.status, 'OK', r.text);
    const s = await getDoc(`b/${A}/staff/${W}`);
    assert.equal(s.perms.pos, false); assert.equal(s.perms.posMgr, false); assert.equal(s.perms.incR, true);
    assert.equal((await call('setStaffPerms', MGR, { uid: W2, perms: Object.assign({}, DEF, { pos: false, yl: false, incR: true }) })).status, 'OK');
    const s2 = await getDoc(`b/${A}/staff/${W2}`);
    assert.equal(s2.perms.pos, true, 'קופה שמנהל־על הדליק נשארת'); assert.equal(s2.perms.yl, true, 'שלוחות הקו (אין yemot) נשארות'); assert.equal(s2.perms.incR, true);
  });
  it('עם תוספת pos: מנהל העסק מדליק קופה לעובד', async () => {
    const r = await call('setStaffPerms', PM, { uid: PW, perms: Object.assign({}, DEF, { pos: true, posMgr: true }) });
    assert.equal(r.status, 'OK', r.text);
    const s = await getDoc(`b/${P}/staff/${PW}`);
    assert.equal(s.perms.pos, true); assert.equal(s.perms.posMgr, true);
  });
  it('דרגות: מנהל העסק יוצר ועורך, ומשייך לעובד; עובד – manager-only', async () => {
    const rk = await call('setBusinessRanks', MGR, { ranks: [{ id: 'cash', name: 'קופאי', perms: { incW: true, pos: true } }] });
    assert.equal(rk.status, 'OK', rk.text);
    assert.equal((await getDoc(`b/${A}/private/info`)).ranks[0].name, 'קופאי');
    const ap = await call('setStaffPerms', MGR, { uid: W, rank: 'cash' });
    assert.equal(ap.status, 'OK', ap.text);
    const s = await getDoc(`b/${A}/staff/${W}`);
    assert.equal(s.rank, 'cash'); assert.equal(s.perms.incW, true); assert.equal(s.perms.pos, false, 'קופה בלי pos – לא דרך דרגה');
    assert.equal((await call('setBusinessRanks', MGR, { ranks: [{ id: 'cash', name: 'קופאית', perms: { incW: true } }] })).status, 'OK');
    assert.equal((await getDoc(`b/${A}/private/info`)).ranks[0].name, 'קופאית');
    assert.equal((await call('setBusinessRanks', W, { ranks: [] })).reason, 'manager-only');
    assert.equal((await call('setStaffPerms', W, { uid: W2, perms: { incR: true } })).reason, 'manager-only');
    assert.ok((await acts(A)).some((a) => a.act === 'setBusinessRanks' && a.by === MGR));
  });
  it('מנהל־על – כמו קודם (bizId בקלט; גם מתג קופה בלי תוספת pos)', async () => {
    const r = await call('setStaffPerms', SUPER, { bizId: A, uid: W, perms: { pos: true } });
    assert.equal(r.status, 'OK', r.text);
    assert.equal((await getDoc(`b/${A}/staff/${W}`)).perms.pos, true);
  });
  it('לארג\' פעמי (legacy): מנהל – legacy-biz', async () => {
    assert.equal((await call('setStaffPerms', LM, { uid: W, perms: {} })).reason, 'legacy-biz');
    assert.equal((await call('setBusinessRanks', LM, { ranks: [] })).reason, 'legacy-biz');
  });
});

describe('שלב 1 – setOwnFeatures: תוספות סטנדרטיות בלבד', () => {
  it('מנהל העסק מכבה ומדליק תוספת מהרשימה, עם audit', async () => {
    const r = await call('setOwnFeatures', MGR, { features: { tasks: false, groups: true, showHs: false } });
    assert.equal(r.status, 'OK', r.text);
    const b = await getDoc('b/' + A);
    assert.equal(b.features.tasks, false); assert.equal(b.features.groups, true); assert.equal(b.features.showHs, false);
    assert.equal(r.result.features.tasks, false); assert.equal(r.result.features.showHs, false);
    assert.ok((await acts(A)).some((a) => a.act === 'setOwnFeatures' && a.by === MGR && /tasks=off/.test(a.note)));
  });
  it('מפתח מחוץ לרשימה – נדחה (גם תוספת מוכרת כמו pos, וגם יחד עם מפתח מותר); לא השתנה כלום', async () => {
    for (const f of [{ pos: true }, { secretary: true }, { requests: true }, { showLbl: false }, { bogus: true }, { tasks: false, pos: true }]) {
      const r = await call('setOwnFeatures', MGR, { features: f });
      assert.equal(r.reason, 'not-owner-feature', JSON.stringify(f) + ' ' + r.text);
    }
    const b = await getDoc('b/' + A);
    assert.equal(b.features.pos, undefined); assert.equal(b.features.tasks, true); assert.equal(b.features.secretary, undefined);
  });
  it('עובד לא מדליק תוספת; קלט לא תקין; עסק אחר – foreign-biz; legacy – legacy-biz', async () => {
    assert.equal((await call('setOwnFeatures', W, { features: { tasks: false } })).reason, 'manager-only');
    assert.equal((await getDoc('b/' + A)).features.tasks, true);
    assert.equal((await call('setOwnFeatures', MGR, { features: { tasks: 'no' } })).reason, 'bad-features');
    assert.equal((await call('setOwnFeatures', MGR, { features: {} })).reason, 'bad-features');
    assert.equal((await call('setOwnFeatures', MGR, { features: { tasks: false }, x: 1 })).reason, 'bad-input');
    assert.equal((await call('setOwnFeatures', MGR, { bizId: B, features: { tasks: false } })).reason, 'foreign-biz');
    assert.equal((await getDoc('b/' + B)).features.tasks, true);
    assert.equal((await call('setOwnFeatures', LM, { features: { tasks: false } })).reason, 'legacy-biz');
  });
});
