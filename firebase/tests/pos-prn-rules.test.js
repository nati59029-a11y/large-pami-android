'use strict';
// תחנת הדפסת קבלות (7.12.2026): b/{bizId}/posprnq/{id} (תור קבלות מקופה בלי מדפסת לתחנה) ו-b/{bizId}/posprns/main ("דופק" התחנה).
// רק בתוך עסק b, רק עם התוספת pos ורק למי שמוכר (posAny: pos / posMgr; מנהל – רק עם המתג שמנהל־על הדליק). רץ מול האמולטור (test:pos).
const { describe, it, before, after, beforeEach } = require('node:test');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false };
const W = (o) => Object.assign({}, NONE, o);
const P = 'b/bz/';
const DAY = 864e5;

let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).firestore();
const RC = JSON.stringify({ lines: [{ t: 'text', text: 'קבלה' }], cut: true, drawer: false });
const job = (uid, x) => Object.assign({ st: 'new', rc: RC, by: uid, at: Date.now(), from: 'K1', w: 576 }, x || {});
const stn = (uid, x) => Object.assign({ by: uid, at: Date.now(), on: true, name: 'מחשב K2' }, x || {});
const R = (p) => P + p;

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    const user = (uid, bizId, role) => b.set(d.doc('users/' + uid), { bizId, role, active: true, bizStatus: 'active', email: uid + '@example.invalid', createdAt: 1 });
    const biz = (z, f) => b.set(d.doc('b/' + z), { name: z, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: f });
    biz('bz', { pos: true }); biz('bx', { pos: true }); biz('bo', {});
    const emp = (z, uid, perms, active) => { b.set(d.doc(`b/${z}/staff/${uid}`), { name: uid, role: 'employee', active: active !== false, perms }); user(uid, z, 'worker'); };
    emp('bz', 'z_cash', W({ pos: true })); emp('bz', 'z_cash2', W({ pos: true })); emp('bz', 'z_lead', W({ posMgr: true }));
    emp('bz', 'z_nop', W({})); emp('bz', 'z_dis', W({ pos: true }), false);
    emp('bx', 'x_cash', W({ pos: true })); emp('bo', 'o_cash', W({ pos: true }));
    // מנהל בלי המתג pos (posAny = לא), ומנהל עם המתג (admins/{uid}.perms)
    b.set(d.doc('b/bz/admins/z_mgr'), { email: 'z_mgr@example.invalid' }); b.set(d.doc('b/bz/staff/z_mgr'), { name: 'z_mgr', role: 'manager', active: true }); user('z_mgr', 'bz', 'admin');
    b.set(d.doc('b/bz/admins/z_mgrp'), { email: 'z_mgrp@example.invalid', perms: { pos: true } }); b.set(d.doc('b/bz/staff/z_mgrp'), { name: 'z_mgrp', role: 'manager', active: true }); user('z_mgrp', 'bz', 'admin');
    await b.commit();
  });
}
const put = (path, x) => prep((d) => d.doc(R(path)).set(x));

before(async () => { env = await H.getEnv(); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('תחנת הדפסת קבלות – posprnq (b/{bizId})', () => {
  beforeEach(seed);

  it('יצירה: קופאי, אחראי ומנהל עם המתג pos – מותר; בלי pos / מנהל בלי המתג / מושבת / עסק אחר / תוספת כבויה / לא מחובר – נחסם', async () => {
    for (const u of ['z_cash', 'z_lead', 'z_mgrp']) await assertSucceeds(db(u).doc(R('posprnq/job_' + u + '_01')).set(job(u)), u);
    for (const u of ['z_nop', 'z_mgr', 'z_dis', 'x_cash']) await assertFails(db(u).doc(R('posprnq/job_' + u + '_01')).set(job(u)), u);
    await assertFails(db('o_cash').doc('b/bo/posprnq/job_ocash_01').set(job('o_cash')), 'תוספת כבויה');
    await assertFails(env.unauthenticatedContext().firestore().doc(R('posprnq/job_anon_001')).set(job('x')));
  });

  it('יצירה: שדות לא תקינים נחסמים (כולל שדה מגירה), קבלה עד 300KB מותרת', async () => {
    const bad = [{ st: 'taken' }, { st: 'done' }, { by: 'z_cash2' }, { rc: 5 }, { rc: 'x' }, { rc: 'x'.repeat(307201) }, { w: 500 }, { w: '576' }, { at: 'now' },
      { at: Date.now() - 11 * 60000 }, { at: Date.now() + 11 * 60000 }, { at: Date.now() + 0.5 }, { from: 'x'.repeat(41) }, { from: 3 }, { drawer: true }, { tk: 'z_cash' }, { code: 'ERROR' }, { ts: 1 }, { extra: 1 }];
    for (const x of bad) await assertFails(db('z_cash').doc(R('posprnq/job_bad_0001')).set(job('z_cash', x)), JSON.stringify(x).slice(0, 40));
    await assertFails(db('z_cash').doc(R('posprnq/short')).set(job('z_cash')), 'מזהה קצר');
    const noW = job('z_cash'); delete noW.w;
    await assertFails(db('z_cash').doc(R('posprnq/job_bad_0002')).set(noW), 'חסר w');
    const noFrom = job('z_cash'); delete noFrom.from;
    await assertSucceeds(db('z_cash').doc(R('posprnq/job_ok_00001')).set(noFrom), 'בלי from');
    await assertSucceeds(db('z_cash').doc(R('posprnq/job_ok_00002')).set(job('z_cash', { rc: 'x'.repeat(307200), w: 384 })), '300KB');
    await assertSucceeds(db('z_cash').doc(R('posprnq/job_ok_00003')).set(job('z_cash', { at: Date.now() - 9 * 60000 })), 'שעון 9 דקות אחורה');
    await assertSucceeds(db('z_cash').doc(R('posprnq/job_ok_00004')).set(job('z_cash', { at: Date.now() + 9 * 60000 })), 'שעון 9 דקות קדימה');
  });

  it('קריאה: מי שמוכר (גם רשימה לפי st); בלי pos / עסק אחר – נחסם', async () => {
    await put('posprnq/job_read_0001', job('z_cash'));
    for (const u of ['z_cash', 'z_cash2', 'z_lead', 'z_mgrp']) await assertSucceeds(db(u).doc(R('posprnq/job_read_0001')).get(), u);
    await assertSucceeds(db('z_cash2').collection(R('posprnq')).where('st', '==', 'new').limit(10).get());
    for (const u of ['z_nop', 'z_mgr', 'x_cash']) await assertFails(db(u).doc(R('posprnq/job_read_0001')).get(), u);
  });

  it('התחנה: new → taken (tk = עצמה) → done / err עם קוד; תחנה אחרת / קוד לא מוכר / שינוי הקבלה – נחסם', async () => {
    await put('posprnq/job_flow_0001', job('z_cash'));
    const ref = (u) => db(u).doc(R('posprnq/job_flow_0001'));
    await assertFails(ref('z_cash2').update({ st: 'taken', tk: 'z_lead', ts: Date.now() }), 'tk של אחר');
    await assertFails(ref('z_cash2').update({ st: 'done', ts: Date.now() }), 'new → done');
    await assertFails(ref('z_cash2').update({ st: 'taken', tk: 'z_cash2', rc: '{}' }), 'שינוי הקבלה');
    await assertFails(ref('z_nop').update({ st: 'taken', tk: 'z_nop' }), 'בלי pos');
    await assertSucceeds(ref('z_cash2').update({ st: 'taken', tk: 'z_cash2', ts: Date.now() }));
    await assertFails(ref('z_lead').update({ st: 'done', ts: Date.now() }), 'לא התחנה שתפסה');
    await assertFails(ref('z_cash2').update({ st: 'done', code: 'ERROR', ts: Date.now() }), 'done עם קוד');
    await assertFails(ref('z_cash2').update({ st: 'err', code: 'paper', ts: Date.now() }), 'קוד לא מוכר');
    await assertFails(ref('z_cash2').update({ st: 'err', code: 'canceled', ts: Date.now() }), 'canceled אחרי שנתפסה');
    await assertFails(ref('z_cash').update({ st: 'err', code: 'canceled', ts: Date.now() }), 'השולח לא מבטל אחרי שנתפסה');
    await assertSucceeds(ref('z_cash2').update({ st: 'done', ts: Date.now() }));
    await assertFails(ref('z_cash2').update({ st: 'err', code: 'ERROR' }), 'אחרי done – סופי');
    for (const c of ['PAPER_OUT', 'OFFLINE', 'ERROR', 'expired']) {
      await put('posprnq/job_err_' + c, Object.assign(job('z_cash'), { st: 'taken', tk: 'z_cash2', ts: 1 }));
      await assertSucceeds(db('z_cash2').doc(R('posprnq/job_err_' + c)).update({ st: 'err', code: c, ts: Date.now() }), c);
    }
  });

  it('ביטול (new → err canceled): רק השולח; אחר / קוד אחר – נחסם', async () => {
    await put('posprnq/job_cnl_0001', job('z_cash'));
    const ref = (u) => db(u).doc(R('posprnq/job_cnl_0001'));
    await assertFails(ref('z_cash2').update({ st: 'err', code: 'canceled', ts: Date.now() }), 'לא השולח');
    await assertFails(ref('z_cash').update({ st: 'err', code: 'ERROR', ts: Date.now() }), 'קוד אחר');
    await assertFails(ref('z_cash').update({ st: 'err', ts: Date.now() }), 'בלי קוד');
    await assertSucceeds(ref('z_cash').update({ st: 'err', code: 'canceled', ts: Date.now() }));
  });

  it('מחיקה: אחרי done / err, או עבודה (גם new / taken) ש-at שלה ישן מ-15 דקות; עבודה פעילה צעירה / בלי pos – נחסם', async () => {
    await put('posprnq/job_del_new14', job('z_cash', { at: Date.now() - 14 * 60000 }));
    await put('posprnq/job_del_new16', job('z_cash', { at: Date.now() - 16 * 60000 }));
    await put('posprnq/job_del_tkn16', Object.assign(job('z_cash', { at: Date.now() - 16 * 60000 }), { st: 'taken', tk: 'z_cash2' }));
    await assertFails(db('z_cash2').doc(R('posprnq/job_del_new14')).delete(), 'new בת 14 דקות');
    await assertFails(db('z_nop').doc(R('posprnq/job_del_new16')).delete(), 'בלי pos');
    await assertSucceeds(db('z_cash2').doc(R('posprnq/job_del_new16')).delete(), 'new תקועה 16 דקות');
    await assertSucceeds(db('z_lead').doc(R('posprnq/job_del_tkn16')).delete(), 'taken תקועה 16 דקות');
    await put('posprnq/job_del_new1', job('z_cash'));
    await put('posprnq/job_del_tkn1', Object.assign(job('z_cash'), { st: 'taken', tk: 'z_cash2' }));
    await put('posprnq/job_del_done', Object.assign(job('z_cash'), { st: 'done', tk: 'z_cash2' }));
    await put('posprnq/job_del_err1', Object.assign(job('z_cash'), { st: 'err', code: 'canceled' }));
    await put('posprnq/job_del_old1', job('z_cash', { at: Date.now() - 2 * DAY }));
    await assertFails(db('z_cash').doc(R('posprnq/job_del_new1')).delete(), 'new');
    await assertFails(db('z_cash2').doc(R('posprnq/job_del_tkn1')).delete(), 'taken');
    await assertFails(db('z_nop').doc(R('posprnq/job_del_done')).delete(), 'בלי pos');
    await assertSucceeds(db('z_cash').doc(R('posprnq/job_del_done')).delete(), 'done – השולח');
    await assertSucceeds(db('z_cash2').doc(R('posprnq/job_del_err1')).delete(), 'err – התחנה');
    await assertSucceeds(db('z_cash2').doc(R('posprnq/job_del_old1')).delete(), 'ישנה');
  });
});

describe('תחנת הדפסת קבלות – posprns/main (b/{bizId})', () => {
  beforeEach(seed);

  it('דופק: מי שמוכר כותב וקורא main בלבד, by = עצמו; שדות לא תקינים / בלי pos – נחסם; מחיקה – מנהל', async () => {
    await assertSucceeds(db('z_cash2').doc(R('posprns/main')).set(stn('z_cash2')));
    await assertSucceeds(db('z_cash2').doc(R('posprns/main')).set(stn('z_cash2', { on: false })));
    const noName = stn('z_lead'); delete noName.name;
    await assertSucceeds(db('z_lead').doc(R('posprns/main')).set(noName), 'בלי name');
    await assertSucceeds(db('z_cash').doc(R('posprns/main')).get());
    await assertFails(db('z_cash2').doc(R('posprns/other')).set(stn('z_cash2')), 'מזהה אחר');
    for (const x of [{ by: 'z_cash' }, { on: 'yes' }, { at: 0 }, { at: 'now' }, { name: 'x'.repeat(61) }, { extra: 1 }])
      await assertFails(db('z_cash2').doc(R('posprns/main')).set(stn('z_cash2', x)), JSON.stringify(x).slice(0, 40));
    for (const u of ['z_nop', 'z_mgr', 'x_cash']) {
      await assertFails(db(u).doc(R('posprns/main')).set(stn(u)), u);
      await assertFails(db(u).doc(R('posprns/main')).get(), u);
    }
    await assertFails(db('z_cash').doc(R('posprns/main')).delete(), 'קופאי לא מוחק');
    await assertSucceeds(db('z_mgr').doc(R('posprns/main')).delete(), 'מנהל');
  });
});
