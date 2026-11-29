'use strict';
// ספיישל פרינט (29.11.2026, שלב 2): האוספים b/{bizId}/spc, spp, spl, spcfg, spm – התוספת sp והמתג sp. קריאה בלבד מהאפליקציה; כל כתיבה – רק השרת (sp.js).
// רץ מול אמולטור Firestore (חלק מ-test:multibiz:5). עסק במבנה b עם sp דלוק, עסק עם sp כבוי, עסק מושהה. בשורש אין sp, ו-private/sp_gsend סגור.
const { describe, it, before, after, beforeEach } = require('node:test');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-sp', OFF = 'biz-sp-off', SUS = 'biz-sp-sus';
const MGR = 'p_mgr', SP = 'p_sp', NOS = 'p_nos', OLD = 'p_old', OUT = 'p_out', OTH = 'p_oth', RMGR = 'pr_mgr', SUPER = 'p_super';
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false, shf: false, yl: false, tkS: false, lbl: false, edb: false, bake: false, hsA: false, hsD: false, sp: false };
const COLLS = { spc: 'c1', spp: 'p1', spl: 'l1', spcfg: 'main', spm: 'm1' };

let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).firestore();
const rec = (x) => Object.assign({ n: 'דני', bal: 1000, at: Date.now(), by: MGR }, x || {});

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    const biz = (id, sp, status) => b.set(d.doc('b/' + id), { name: id, status: status || 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { sp, orders: true } });
    biz(A, true); biz(OFF, false); biz(SUS, true, 'suspended');
    for (const z of [A, OFF, SUS]) {
      b.set(d.doc(`b/${z}/admins/${MGR}`), { email: MGR + '@example.invalid' });
      b.set(d.doc(`b/${z}/staff/${MGR}`), { name: MGR, role: 'manager', active: true });
      b.set(d.doc(`b/${z}/staff/${SP}`), { name: SP, role: 'employee', active: true, perms: Object.assign({}, NONE, { sp: true }) });
      b.set(d.doc(`b/${z}/staff/${NOS}`), { name: NOS, role: 'employee', active: true, perms: Object.assign({}, NONE, { expR: true, expW: true, sup: true, ord: true, bake: true, lbl: true }) });
      b.set(d.doc(`b/${z}/staff/${OLD}`), { name: OLD, role: 'employee', active: true }); // עובד ישן בלי perms: sp כבוי
      b.set(d.doc(`b/${z}/staff/${OUT}`), { name: OUT, role: 'employee', active: false, perms: Object.assign({}, NONE, { sp: true }) });
      for (const [c, id] of Object.entries(COLLS)) b.set(d.doc(`b/${z}/${c}/${id}`), rec());
      b.set(d.doc(`b/${z}/private/sp_gsend`), { tok: 'sealed' });
    }
    // עובד עם sp של עסק אחר (OFF) בלבד
    b.set(d.doc(`b/${OFF}/staff/${OTH}`), { name: OTH, role: 'employee', active: true, perms: Object.assign({}, NONE, { sp: true }) });
    // לארג' פעמי בשורש (legacy): אין sp בשורש
    b.set(d.doc('admins/' + RMGR), { email: RMGR + '@example.invalid' });
    for (const [c, id] of Object.entries(COLLS)) b.set(d.doc(`${c}/${id}`), rec());
    for (const c of ['sp_oauth/h1', 'splink/h1', 'spMailRate/b-' + A]) b.set(d.doc(c), { x: 1 });
    await b.commit();
  });
}

before(async () => { env = await H.getEnv(); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('ספיישל פרינט – חוקים (b/{bizId}/spc, spp, spl, spcfg, spm)', () => {
  it('מורשים לקרוא: מנהל, עובד עם sp ומנהל־על – מסמך ורשימה בכל חמשת האוספים', async () => {
    for (const u of [MGR, SP, SUPER]) {
      for (const [c, id] of Object.entries(COLLS)) {
        await assertSucceeds(db(u).collection(`b/${A}/${c}`).get(), u + ' ' + c);
        await assertSucceeds(db(u).doc(`b/${A}/${c}/${id}`).get(), u + ' ' + c);
      }
    }
  });
  it('אין כתיבה מהאפליקציה – גם למנהל ולמנהל־על (יצירה, עדכון, מחיקה)', async () => {
    for (const u of [MGR, SP, SUPER]) {
      for (const [c, id] of Object.entries(COLLS)) {
        await assertFails(db(u).doc(`b/${A}/${c}/new1`).set(rec()), u + ' create ' + c);
        await assertFails(db(u).doc(`b/${A}/${c}/${id}`).set(rec({ bal: 999999 })), u + ' update ' + c);
        await assertFails(db(u).doc(`b/${A}/${c}/${id}`).update({ bal: 999999 }), u + ' update ' + c);
        await assertFails(db(u).doc(`b/${A}/${c}/${id}`).delete(), u + ' delete ' + c);
      }
    }
  });
  it('חסומים: עובד בלי sp, עובד ישן בלי perms, עובד מושבת, עובד של עסק אחר, אורח', async () => {
    const anon = env.unauthenticatedContext().firestore();
    for (const [c, id] of Object.entries(COLLS)) {
      for (const u of [NOS, OLD, OUT, OTH]) {
        await assertFails(db(u).collection(`b/${A}/${c}`).get(), u + ' ' + c);
        await assertFails(db(u).doc(`b/${A}/${c}/${id}`).get(), u + ' ' + c);
      }
      await assertFails(anon.collection(`b/${A}/${c}`).get(), 'anon ' + c);
      await assertFails(anon.doc(`b/${A}/${c}/${id}`).get(), 'anon ' + c);
    }
  });
  it('תוספת כבויה: כולם חסומים, גם המנהל; עסק מושהה: מנהל ועובד חסומים', async () => {
    for (const [c, id] of Object.entries(COLLS)) {
      for (const u of [MGR, SP, OTH]) {
        await assertFails(db(u).collection(`b/${OFF}/${c}`).get(), u + ' off ' + c);
        await assertFails(db(u).doc(`b/${OFF}/${c}/${id}`).get(), u + ' off ' + c);
      }
      for (const u of [MGR, SP]) {
        await assertFails(db(u).collection(`b/${SUS}/${c}`).get(), u + ' sus ' + c);
        await assertFails(db(u).doc(`b/${SUS}/${c}/${id}`).get(), u + ' sus ' + c);
      }
    }
  });
  it('אסימון Gmail (private/sp_gsend) סגור לכולם, גם למנהל', async () => {
    for (const u of [MGR, SP, SUPER]) {
      await assertFails(db(u).doc(`b/${A}/private/sp_gsend`).get(), u);
      await assertFails(db(u).doc(`b/${A}/private/sp_gsend`).set({ tok: 'x' }), u);
    }
  });
  it('שורש: spc/spp/spl/spcfg/spm ואוספי השרת (sp_oauth, splink, spMailRate) חסומים לכולם', async () => {
    for (const u of [RMGR, MGR, SP, SUPER]) {
      for (const [c, id] of Object.entries(COLLS)) {
        await assertFails(db(u).collection(c).get(), u + ' ' + c);
        await assertFails(db(u).doc(`${c}/${id}`).get(), u + ' ' + c);
        await assertFails(db(u).doc(`${c}/x1`).set(rec()), u + ' ' + c);
      }
      for (const p of ['sp_oauth/h1', 'splink/h1', 'spMailRate/b-' + A]) {
        await assertFails(db(u).doc(p).get(), u + ' ' + p);
        await assertFails(db(u).doc(p).set({ x: 2 }), u + ' ' + p);
      }
    }
  });
});
