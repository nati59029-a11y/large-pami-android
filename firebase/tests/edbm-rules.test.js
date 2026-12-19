'use strict';
// דף אכיל מהמייל (28.11.2026): "תיבת דף אכיל" – Firestore edbm/{id} ו-Storage edb_mail/{id}/{n}.
// בתוך עסק b (b/bz/...) ובשורש (לארג' פעמי, legacy). רץ מול האמולטור (חלק מ-test:multibiz:5). לכל תא: "מותר" ו"נחסם".
// נכתב רק בשרת (Admin SDK): אין create מהאפליקציה. קריאה – מנהל ועובד עם edb; "טופל" (new → done, doneBy = עצמו, doneAt) – אותם תפקידים; מחיקה – מנהל.
const { describe, it, before, after, beforeEach } = require('node:test');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false, shf: false, yl: false, tkS: false, lbl: false, edb: false, bake: false };
const up = (ref, data, meta) => new Promise((res, rej) => ref.put(data, meta).then(res, rej));
const ENVS = [
  { name: 'b/{bizId}', P: 'b/bz/', mgr: 'z_mgr', edb: 'z_edb', edb2: 'z_edb2', noe: 'z_noe', old: 'z_old', out: 'z_out', oth: 'x_mgr' },
  { name: 'שורש (legacy)', P: '', mgr: 'r_mgr', edb: 'r_edb', edb2: 'r_edb2', noe: 'r_noe', old: 'r_old', out: 'r_out', oth: 'z_mgr' },
];
const MID = 'm' + 'a'.repeat(32), MID2 = 'm' + 'b'.repeat(32), MID3 = 'm' + 'c'.repeat(32);

let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).firestore();
const st = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).storage();
const item = (P, id, x) => Object.assign({ from: 'dana@example.invalid', subj: 'דף אכיל', txt: 'נא להדפיס כפול 5 עותקים', at: Date.now(), files: [{ path: P + 'edb_mail/' + id + '/0', type: 'image/jpeg', name: 'cake.jpg', w: 1200, h: 900 }], st: 'new', ua: false, ai: 'ok' }, x || {});
const done = (uid, x) => Object.assign({ st: 'done', doneBy: uid, doneAt: Date.now() }, x || {});

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    const user = (uid, bizId, role, active) => b.set(d.doc('users/' + uid), { bizId, role, active, bizStatus: 'active', email: uid + '@example.invalid', createdAt: 1 });
    for (const z of ['bz', 'bx']) b.set(d.doc('b/' + z), { name: z, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: {} });
    b.set(d.doc('b/bz/admins/z_mgr'), { email: 'z_mgr@example.invalid' });
    b.set(d.doc('b/bz/staff/z_mgr'), { name: 'z_mgr', role: 'manager', active: true }); user('z_mgr', 'bz', 'admin', true);
    b.set(d.doc('b/bx/admins/x_mgr'), { email: 'x_mgr@example.invalid' });
    b.set(d.doc('b/bx/staff/x_mgr'), { name: 'x_mgr', role: 'manager', active: true }); user('x_mgr', 'bx', 'admin', true);
    const zs = (uid, active, perms) => { b.set(d.doc('b/bz/staff/' + uid), Object.assign({ name: uid, role: 'employee', active }, perms ? { perms } : {})); user(uid, 'bz', 'worker', active); };
    zs('z_edb', true, Object.assign({}, NONE, { edb: true })); zs('z_edb2', true, Object.assign({}, NONE, { edb: true }));
    zs('z_noe', true, Object.assign({}, NONE)); zs('z_old', true, null); zs('z_out', false, Object.assign({}, NONE, { edb: true }));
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
  const R = (p) => E.P + p;
  const put = (id, x) => prep((d) => d.doc(R('edbm/' + id)).set(item(E.P, id, x)));

  describe(`דף אכיל מהמייל – Firestore edbm (${E.name})`, () => {
    beforeEach(async () => { await seed(); await put(MID); await put(MID2, { st: 'done', doneBy: E.edb2, doneAt: Date.now() - 60000 }); });

    it('קריאה: מנהל ועובד עם edb (גם שאילתת st == new); בלי edb / ישן / מושבת / עסק אחר / לא מחובר – נחסם', async () => {
      for (const u of [E.mgr, E.edb, E.edb2]) { await assertSucceeds(db(u).doc(R('edbm/' + MID)).get(), u); await assertSucceeds(db(u).collection(R('edbm')).where('st', '==', 'new').limit(50).get(), u + ' שאילתה'); }
      for (const u of [E.noe, E.old, E.out, E.oth]) { await assertFails(db(u).doc(R('edbm/' + MID)).get(), u); await assertFails(db(u).collection(R('edbm')).where('st', '==', 'new').limit(50).get(), u + ' שאילתה'); }
      await assertFails(env.unauthenticatedContext().firestore().doc(R('edbm/' + MID)).get());
    });
    it('יצירה מהאפליקציה – נחסמת לכולם (רק השרת כותב), גם מנהל', async () => {
      for (const u of [E.mgr, E.edb, E.noe, E.oth]) await assertFails(db(u).doc(R('edbm/' + MID3)).set(item(E.P, MID3)), u);
      await assertFails(db(E.mgr).doc(R('edbm/' + MID3)).set(item(E.P, MID3, { st: 'done', doneBy: E.mgr, doneAt: Date.now() })), 'מנהל – גם במצב done');
    });
    it('edbj (מפרט מהאפליקציה, 7.12.2026): עובד עם edb יוצר לעצמו, עד 16 תמונות; 17 / של אחר / בלי edb – נחסם', async () => {
      const J = (u, n) => ({ by: u, at: Date.now(), n });
      await assertSucceeds(db(E.edb).doc(R('edbj/jobAAAAAAAAAAAA1')).set(J(E.edb, 16)), '16');
      await assertFails(db(E.edb).doc(R('edbj/jobAAAAAAAAAAAA2')).set(J(E.edb, 17)), '17');
      await assertFails(db(E.edb).doc(R('edbj/jobAAAAAAAAAAAA3')).set(J(E.mgr, 1)), 'של אחר');
      await assertFails(db(E.noe).doc(R('edbj/jobAAAAAAAAAAAA4')).set(J(E.noe, 1)), 'בלי edb');
    });
    it('"טופל": עובד עם edb ומנהל – st new → done, doneBy = עצמו, doneAt עכשיו', async () => {
      await assertSucceeds(db(E.edb).doc(R('edbm/' + MID)).update(done(E.edb)), 'עובד עם edb');
      await put(MID3);
      await assertSucceeds(db(E.mgr).doc(R('edbm/' + MID3)).update(done(E.mgr)), 'מנהל');
    });
    it('"טופל" נחסם: בלי edb / ישן / מושבת / עסק אחר / לא מחובר', async () => {
      for (const u of [E.noe, E.old, E.out, E.oth]) await assertFails(db(u).doc(R('edbm/' + MID)).update(done(u)), u);
      await assertFails(env.unauthenticatedContext().firestore().doc(R('edbm/' + MID)).update(done('x')));
    });
    it('"טופל" נחסם: doneBy של אחר, doneAt ישן / עתידי / לא מספר, st אחר, שדה נוסף או שינוי שדה אחר, חסר שדה', async () => {
      const ref = db(E.edb).doc(R('edbm/' + MID));
      const bad = [done(E.edb2), done(E.edb, { doneAt: Date.now() - 11 * 60000 }), done(E.edb, { doneAt: Date.now() + 11 * 60000 }), done(E.edb, { doneAt: 'now' }),
        done(E.edb, { st: 'new' }), done(E.edb, { st: 'err' }), done(E.edb, { txt: 'שונה' }), done(E.edb, { files: [] }), done(E.edb, { from: 'x@y.z' }), done(E.edb, { extra: 1 }),
        { st: 'done', doneBy: E.edb }, { st: 'done', doneAt: Date.now() }, { txt: 'רק מלל' }];
      for (const x of bad) await assertFails(ref.update(x), JSON.stringify(x).slice(0, 60));
    });
    it('אחרי "טופל" אין שינוי: done → done / done → new – נחסם (גם מנהל)', async () => {
      await assertFails(db(E.edb).doc(R('edbm/' + MID2)).update(done(E.edb)), 'done שוב');
      await assertFails(db(E.mgr).doc(R('edbm/' + MID2)).update({ st: 'new' }), 'החזרה ל-new');
    });
    it('מחיקה: מנהל בלבד; עובד עם edb, עסק אחר – נחסם', async () => {
      await assertFails(db(E.edb).doc(R('edbm/' + MID)).delete(), 'עובד עם edb');
      await assertFails(db(E.oth).doc(R('edbm/' + MID)).delete(), 'מנהל עסק אחר');
      await assertSucceeds(db(E.mgr).doc(R('edbm/' + MID)).delete(), 'מנהל');
    });
  });

  describe(`דף אכיל מהמייל – Storage edb_mail (${E.name})`, () => {
    const F = (id, n) => E.P + 'edb_mail/' + id + '/' + (n == null ? 0 : n);
    const JPG = { contentType: 'image/jpeg' }, PDF = { contentType: 'application/pdf' };
    beforeEach(async () => {
      await seed(); await env.clearStorage();
      await put(MID); await put(MID2, { st: 'done', doneBy: E.edb, doneAt: Date.now() });
      await env.withSecurityRulesDisabled(async (c) => {
        await c.storage().ref(F(MID)).put(new Uint8Array([255, 216, 255, 1]), JPG);
        await c.storage().ref(F(MID, 1)).put(new TextEncoder().encode('%PDF-1.4'), PDF);
        await c.storage().ref(F(MID2)).put(new Uint8Array([255, 216, 255, 2]), JPG);
        await c.storage().ref(F(MID3)).put(new Uint8Array([255, 216, 255, 3]), JPG);
      });
    });
    it('get: מנהל ועובד פעיל בעסק כשהפריט new; פריט done / אין מסמך / שם קובץ לא תקין / עסק אחר / מושבת / לא מחובר – נחסם; list – נחסם', async () => {
      for (const u of [E.mgr, E.edb, E.edb2]) { await assertSucceeds(st(u).ref(F(MID)).getMetadata(), u); await assertSucceeds(st(u).ref(F(MID, 1)).getMetadata(), u + ' PDF'); }
      await assertFails(st(E.edb).ref(F(MID2)).getMetadata(), 'אחרי "טופל"');
      await assertFails(st(E.edb).ref(F(MID3)).getMetadata(), 'אין מסמך edbm');
      await assertFails(st(E.edb).ref(F(MID, 20)).getMetadata(), 'שם קובץ 20'); // 9.12.2026: 0–19 חוקיים (עד 20 קבצים)
      await assertFails(st(E.oth).ref(F(MID)).getMetadata(), 'עסק אחר');
      await assertFails(st(E.out).ref(F(MID)).getMetadata(), 'מושבת');
      await assertFails(env.unauthenticatedContext().storage().ref(F(MID)).getMetadata(), 'לא מחובר');
      await assertFails(st(E.mgr).ref(E.P + 'edb_mail/' + MID).listAll(), 'list');
      await assertFails(st(E.mgr).ref(E.P + 'edb_mail').listAll(), 'list של כל התיבה');
    });
    it('create / update – נחסם לכולם (רק השרת כותב): תמונה, PDF, קובץ גדול, סוג אחר, דריסה', async () => {
      for (const u of [E.mgr, E.edb]) {
        await assertFails(up(st(u).ref(F(MID3, 2)), new Uint8Array([255, 216, 255]), JPG), u + ' JPEG חדש');
        await assertFails(up(st(u).ref(F(MID3, 3)), new TextEncoder().encode('%PDF-1.4'), PDF), u + ' PDF חדש');
        await assertFails(up(st(u).ref(F(MID3, 1)), new Uint8Array(11 * 1024 * 1024), JPG), u + ' 11MB');
        await assertFails(up(st(u).ref(F(MID3, 1)), new TextEncoder().encode('<script>'), { contentType: 'text/html' }), u + ' HTML');
        await assertFails(up(st(u).ref(F(MID)), new Uint8Array([1]), JPG), u + ' דריסה');
        await assertFails(st(u).ref(F(MID)).updateMetadata({ contentType: 'text/html' }), u + ' שינוי סוג');
      }
    });
    it('delete: מנהל תמיד; עובד פעיל – רק אחרי "טופל"; עסק אחר / מושבת / לא מחובר – נחסם', async () => {
      await assertFails(st(E.edb).ref(F(MID)).delete(), 'עובד – פריט עדיין new');
      await assertFails(st(E.oth).ref(F(MID2)).delete(), 'עסק אחר');
      await assertFails(st(E.out).ref(F(MID2)).delete(), 'מושבת');
      await assertFails(env.unauthenticatedContext().storage().ref(F(MID2)).delete(), 'לא מחובר');
      await assertSucceeds(st(E.edb2).ref(F(MID2)).delete(), 'עובד – אחרי "טופל"');
      await assertSucceeds(st(E.mgr).ref(F(MID)).delete(), 'מנהל – גם new');
      if (E.P) await assertFails(st(E.edb).ref('edb_mail/' + MID + '/1').delete(), 'עובד עסק בנתיב legacy');
      else await assertFails(st(E.edb).ref('b/bz/edb_mail/' + MID + '/1').delete(), 'עובד legacy בנתיב של עסק');
    });
  });
}

describe('דף אכיל מהמייל – נעילת השורש (lpW) אחרי המעבר', () => {
  beforeEach(seed);
  it('b/largpeami.dataRoot = b: אין "טופל" ואין מחיקה ב-edbm בשורש; legacy פותח שוב', async () => {
    const lp = (dataRoot) => prep((d) => d.doc('b/largpeami').set({ name: 'lp', status: 'active', dataRoot, schemaVersion: 1, createdAt: 1, createdBy: 'migrate', migrationTarget: true }));
    await prep((d) => d.doc('edbm/' + MID).set(item('', MID)));
    await lp('b');
    await assertFails(db('r_edb').doc('edbm/' + MID).update(done('r_edb')));
    await assertFails(db('r_mgr').doc('edbm/' + MID).delete());
    await lp('legacy');
    await assertSucceeds(db('r_edb').doc('edbm/' + MID).update(done('r_edb')));
  });
});

// שלב ב (7.12.2026): edbc/{key} – זיכרון לקוח ("לשלוח לבד"). נכתב רק בשרת (Admin SDK). קריאה (גם list) – מנהל ועובד עם edb; כתיבה / מחיקה – לאף אחד, גם לא מנהל
const CK = 'a'.repeat(40), CK2 = 'b'.repeat(40);
const cli = (x) => Object.assign({ a: 'dana@example.invalid', n: 1, last: Date.now(), lastBy: 'x' }, x || {});
for (const E of ENVS) {
  const R = (p) => E.P + p;
  describe(`דף אכיל – זיכרון לקוח edbc (${E.name})`, () => {
    beforeEach(async () => { await seed(); await prep((d) => d.doc(R('edbc/' + CK)).set(cli())); });
    it('קריאה (get / list): מנהל ועובד עם edb; בלי edb / ישן / מושבת / עסק אחר / לא מחובר – נחסם', async () => {
      for (const u of [E.mgr, E.edb, E.edb2]) { await assertSucceeds(db(u).doc(R('edbc/' + CK)).get(), u); await assertSucceeds(db(u).collection(R('edbc')).limit(20).get(), u + ' list'); }
      for (const u of [E.noe, E.old, E.out, E.oth]) { await assertFails(db(u).doc(R('edbc/' + CK)).get(), u); await assertFails(db(u).collection(R('edbc')).limit(20).get(), u + ' list'); }
      await assertFails(env.unauthenticatedContext().firestore().doc(R('edbc/' + CK)).get(), 'לא מחובר');
    });
    it('יצירה / עדכון / מחיקה – נחסם לכולם (גם מנהל): "לבד" נקבע רק בשרת', async () => {
      for (const u of [E.mgr, E.edb, E.noe, E.oth]) {
        await assertFails(db(u).doc(R('edbc/' + CK2)).set(cli({ auto: true })), u + ' יצירה');
        await assertFails(db(u).doc(R('edbc/' + CK)).update({ auto: true }), u + ' הפעלת לבד');
        await assertFails(db(u).doc(R('edbc/' + CK)).update({ auto: false }), u + ' ביטול לבד');
        await assertFails(db(u).doc(R('edbc/' + CK)).delete(), u + ' מחיקה');
      }
    });
  });
}

// 17.12.2026: edbw/{id} – אזהרה "מייל על דף אכיל שלא נקלט". נכתב ונמחק רק בשרת. קריאה (גם list) – מנהל ועובד עם edb; כתיבה / מחיקה – לאף אחד
const WID = 'g' + 'a'.repeat(40), WID2 = 'g' + 'b'.repeat(40);
const wrn = (x) => Object.assign({ why: 'nostation', at: Date.now(), from: 'dana@example.invalid', subj: 'דף אכיל' }, x || {});
for (const E of ENVS) {
  const R = (p) => E.P + p;
  describe(`דף אכיל – אזהרות "לא נקלט" edbw (${E.name})`, () => {
    beforeEach(async () => { await seed(); await prep((d) => d.doc(R('edbw/' + WID)).set(wrn())); });
    it('קריאה (get / list): מנהל ועובד עם edb; בלי edb / ישן / מושבת / עסק אחר / לא מחובר – נחסם', async () => {
      for (const u of [E.mgr, E.edb]) { await assertSucceeds(db(u).doc(R('edbw/' + WID)).get(), u); await assertSucceeds(db(u).collection(R('edbw')).orderBy('at', 'desc').limit(20).get(), u + ' list'); }
      for (const u of [E.noe, E.old, E.out, E.oth]) { await assertFails(db(u).doc(R('edbw/' + WID)).get(), u); await assertFails(db(u).collection(R('edbw')).limit(20).get(), u + ' list'); }
      await assertFails(env.unauthenticatedContext().firestore().doc(R('edbw/' + WID)).get(), 'לא מחובר');
    });
    it('יצירה / עדכון / מחיקה – נחסם לכולם (גם מנהל)', async () => {
      for (const u of [E.mgr, E.edb, E.noe, E.oth]) {
        await assertFails(db(u).doc(R('edbw/' + WID2)).set(wrn()), u + ' יצירה');
        await assertFails(db(u).doc(R('edbw/' + WID)).update({ why: 'err' }), u + ' עדכון');
        await assertFails(db(u).doc(R('edbw/' + WID)).delete(), u + ' מחיקה');
      }
    });
  });
}
