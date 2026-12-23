'use strict';
// הדפסת דפים רגילים (22.12.2026, a4-print.js): Firestore a4q/{id} ו-a4s/main, Storage a4_tmp/{jobId}/doc.pdf.
// בתוך עסק b (b/bz/...) ובשורש (לארג' פעמי, legacy). רץ מול האמולטור (חלק מ-test:multibiz:5). לכל תא: "מותר" ו"נחסם".
const { describe, it, before, after, beforeEach } = require('node:test');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false, shf: false, yl: false, tkS: false, lbl: false, edb: false, bake: false };
const PDF = { contentType: 'application/pdf' };
const MB30 = 30 * 1024 * 1024;
const DAY = 864e5;
const up = (ref, data, meta) => new Promise((res, rej) => ref.put(data, meta).then(res, rej));

// oth = מנהל של עסק אחר (bx) – ב-b; בשורש – מנהל של b/bz (אין לו מסמך בשורש)
const ENVS = [
  { name: 'b/{bizId}', P: 'b/bz/', biz: 'bz', mgr: 'z_mgr', edb: 'z_edb', edb2: 'z_edb2', noe: 'z_noe', old: 'z_old', out: 'z_out', oth: 'x_mgr' },
  { name: 'שורש (legacy)', P: '', biz: 'largpeami', mgr: 'r_mgr', edb: 'r_edb', edb2: 'r_edb2', noe: 'r_noe', old: 'r_old', out: 'r_out', oth: 'z_mgr' },
];

let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).firestore();
const st = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).storage();
const job = (uid, x) => Object.assign({ by: uid, at: Date.now(), st: 'up', n: 1, nm: 'מבצע', fit: false }, x || {});
const stn = (uid, x) => Object.assign({ by: uid, at: Date.now(), on: true, pr: 'EPSON L130 Series', hp: true }, x || {});

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    const user = (uid, bizId, role, active) => b.set(d.doc('users/' + uid), { bizId, role, active, bizStatus: 'active', email: uid + '@example.invalid', createdAt: 1 });
    // עסק b
    for (const z of ['bz', 'bx']) b.set(d.doc('b/' + z), { name: z, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: {} });
    b.set(d.doc('b/bz/admins/z_mgr'), { email: 'z_mgr@example.invalid' });
    b.set(d.doc('b/bz/staff/z_mgr'), { name: 'z_mgr', role: 'manager', active: true }); user('z_mgr', 'bz', 'admin', true);
    b.set(d.doc('b/bx/admins/x_mgr'), { email: 'x_mgr@example.invalid' });
    b.set(d.doc('b/bx/staff/x_mgr'), { name: 'x_mgr', role: 'manager', active: true }); user('x_mgr', 'bx', 'admin', true);
    const zs = (uid, active, perms) => { b.set(d.doc('b/bz/staff/' + uid), Object.assign({ name: uid, role: 'employee', active }, perms ? { perms } : {})); user(uid, 'bz', 'worker', active); };
    zs('z_edb', true, Object.assign({}, NONE, { edb: true })); zs('z_edb2', true, Object.assign({}, NONE, { edb: true }));
    zs('z_noe', true, Object.assign({}, NONE)); zs('z_old', true, null); zs('z_out', false, Object.assign({}, NONE, { edb: true }));
    // לארג' פעמי בשורש (legacy)
    b.set(d.doc('admins/r_mgr'), { email: 'r_mgr@example.invalid' }); user('r_mgr', 'largpeami', 'admin', true);
    const rs = (uid, active, perms) => { b.set(d.doc('staff/' + uid), Object.assign({ name: uid, active }, perms ? { perms } : {})); user(uid, 'largpeami', 'worker', active); };
    rs('r_edb', true, Object.assign({}, NONE, { edb: true })); rs('r_edb2', true, Object.assign({}, NONE, { edb: true }));
    rs('r_noe', true, Object.assign({}, NONE)); rs('r_old', true, null); rs('r_out', false, Object.assign({}, NONE, { edb: true }));
    await b.commit();
  });
}

before(async () => { env = await H.getEnv(); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

for (const E of ENVS) {
  const R = (p) => E.P + p, F = (id) => E.P + 'a4_tmp/' + id + '/doc.pdf';
  const put = (id, x) => prep((d) => d.doc(R('a4q/' + id)).set(x));
  const D = (u, id) => db(u).doc(R('a4q/' + id));
  describe(`הדפסת דפים (a4q) – ${E.name}`, () => {
    beforeEach(seed);
    it('שליחה: מנהל וכל עובד פעיל (גם בלי edb); מושבת / עסק אחר / לא מחובר / שדות לא תקינים – נחסם', async () => {
      for (const u of [E.mgr, E.edb, E.noe, E.old]) await assertSucceeds(D(u, 'job_' + u + '_1').set(job(u)), u);
      for (const u of [E.out, E.oth]) await assertFails(D(u, 'job_' + u + '_1').set(job(u)), u);
      await assertFails(env.unauthenticatedContext().firestore().doc(R('a4q/job_anon_1')).set(job('x')));
      const bad = [{ st: 'new' }, { n: 0 }, { n: 21 }, { nm: '' }, { nm: 'x'.repeat(81) }, { nm: 5 }, { fit: 1 }, { by: E.edb2 }, { at: 1 }, { tk: E.noe }, { x: 1 }];
      for (const x of bad) await assertFails(D(E.noe, 'job_bad_0001').set(job(E.noe, x)), JSON.stringify(x).slice(0, 40));
    });
    it('קריאה: השולח רק את שלו; מפעיל תחנה את כל התור', async () => {
      await put('j1', job(E.noe, { st: 'new' }));
      await assertSucceeds(D(E.noe, 'j1').get()); await assertSucceeds(D(E.edb, 'j1').get()); await assertSucceeds(D(E.mgr, 'j1').get());
      for (const u of [E.old, E.out, E.oth]) await assertFails(D(u, 'j1').get(), u);
      const q = (u) => db(u).collection(R('a4q')).where('st', '==', 'new').get();
      await assertSucceeds(q(E.edb)); await assertFails(q(E.noe));
    });
    it('מעברי מצב', async () => {
      await put('j1', job(E.noe));
      await assertFails(D(E.old, 'j1').update({ st: 'new' })); await assertFails(D(E.noe, 'j1').update({ st: 'done' }));
      await assertFails(D(E.noe, 'j1').update({ st: 'new', nm: 'אחר' }));
      await assertSucceeds(D(E.noe, 'j1').update({ st: 'new' }));
      await assertFails(D(E.noe, 'j1').update({ st: 'taken', tk: E.noe }), 'בלי edb – לא תחנה');
      await assertFails(D(E.edb, 'j1').update({ st: 'taken', tk: E.edb2 }));
      await assertSucceeds(D(E.edb, 'j1').update({ st: 'taken', tk: E.edb, msg: 'מכין' }));
      await assertFails(D(E.mgr, 'j1').update({ st: 'taken', tk: E.mgr }), 'תפיסה שנייה');
      await assertFails(D(E.edb2, 'j1').update({ st: 'done' })); await assertFails(D(E.noe, 'j1').update({ st: 'done' }));
      await assertSucceeds(D(E.edb, 'j1').update({ msg: 'חסר נייר', code: 'paper-out', ts: Date.now() }));
      await assertFails(D(E.old, 'j1').update({ st: 'err', code: 'canceled' }));
      await assertSucceeds(D(E.edb, 'j1').update({ st: 'done', code: 'done', msg: 'הודפס', ts: Date.now() }));
      await assertFails(D(E.edb, 'j1').update({ st: 'new' }));
      await put('j2', job(E.noe, { st: 'taken', tk: E.edb })); await assertSucceeds(D(E.noe, 'j2').update({ st: 'err', code: 'canceled', msg: 'בוטל', ts: Date.now() }), 'השולח מבטל');
      await put('j3', job(E.noe, { st: 'new' })); await assertFails(D(E.edb, 'j3').update({ st: 'err', msg: 'x' }), 'לפני 24 שעות');
      await put('j4', job(E.noe, { st: 'new', at: Date.now() - DAY - 60000 })); await assertFails(D(E.edb, 'j4').update({ st: 'err', msg: 'x' }), 'קודם תופסים'); await assertSucceeds(D(E.edb, 'j4').update({ st: 'taken', tk: E.edb })); await assertSucceeds(D(E.edb, 'j4').update({ st: 'err', msg: 'x' }));
    });
    it('מחיקה: השולח – רק כשהסתיימה; מנהל – תמיד', async () => {
      await put('j1', job(E.noe, { st: 'new' })); await assertFails(D(E.noe, 'j1').delete()); await assertSucceeds(D(E.mgr, 'j1').delete());
      await put('j2', job(E.noe, { st: 'done' })); await assertFails(D(E.old, 'j2').delete()); await assertSucceeds(D(E.noe, 'j2').delete());
    });
    it('התחנה (a4s/main): כותב – מנהל / edb; קורא – כל עובד פעיל', async () => {
      await assertFails(db(E.noe).doc(R('a4s/main')).set(stn(E.noe))); await assertSucceeds(db(E.edb).doc(R('a4s/main')).set(stn(E.edb)));
      await assertSucceeds(db(E.mgr).doc(R('a4s/main')).set(stn(E.mgr))); await assertFails(db(E.mgr).doc(R('a4s/other')).set(stn(E.mgr)));
      await assertSucceeds(db(E.noe).doc(R('a4s/main')).get()); await assertFails(db(E.oth).doc(R('a4s/main')).get()); await assertFails(db(E.out).doc(R('a4s/main')).get());
      for (const u of [E.mgr, E.edb]) await assertFails(db(u).doc(R('a4s/main')).delete(), 'אין מחיקה'); await assertFails(db(E.mgr).collection(R('a4s')).get());
    });
    it('הקובץ: העלאה רק של השולח ב-up, PDF בלבד; הורדה רק של התחנה שתפסה; מחיקה – השולח / התחנה / מנהל', async () => {
      await env.clearStorage(); const b = new Uint8Array([37, 80, 68, 70]);
      await put('s1', job(E.noe));
      await assertFails(up(st(E.edb).ref(F('s1')), b, PDF)); await assertFails(up(st(E.noe).ref(F('s1')), b, { contentType: 'image/png' }));
      await assertFails(up(st(E.noe).ref(E.P + 'a4_tmp/s1/x.pdf'), b, PDF)); await assertSucceeds(up(st(E.noe).ref(F('s1')), b, PDF));
      await assertFails(up(st(E.noe).ref(F('s1')), b, PDF), 'דריסה');
      await put('s1', job(E.noe, { st: 'taken', tk: E.edb }));
      await assertSucceeds(st(E.edb).ref(F('s1')).getMetadata());
      for (const u of [E.noe, E.edb2, E.mgr, E.oth]) await assertFails(st(u).ref(F('s1')).getMetadata(), u);
      await assertFails(st(E.old).ref(F('s1')).delete()); await assertSucceeds(st(E.edb).ref(F('s1')).delete());
      await put('s2', job(E.noe, { st: 'new' })); await assertFails(up(st(E.noe).ref(F('s2')), b, PDF), 'אחרי new');
    });
  });
}
