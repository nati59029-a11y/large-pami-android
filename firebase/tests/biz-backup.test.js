'use strict';
// איחוד הגיבויים (שלב 5א, 20.12.2026): biz-backup.js (bizBk, bizBkDaily) ומקור הדוחות לרו"ח (acct.js loadBk) – מול האמולטור (Firestore + Storage).
//   1. גיבוי השרת כולל את האוספים החדשים: clk, clkreq, clkemp, clkcfg (בלי f_*), acctcfg, acctlog (בלי q_*) – מוצפן, נפתח רק במפתח של העסק.
//   2. שחזור אוספי השרת: רק מה שחסר; מסמך קיים לא נדרס; גיבוי 'pre' לפני; audit; אישור שני חובה.
//   3. הרשאות: עובד, מנהל עם הגבלת סניפים, אורח – נדחים; מנהל־על בתוך העסק – מותר. בידוד: עסק B לא רואה ולא משחזר גיבוי של A.
//   4. ניקוי 90 יום: גיבוי יחיד / החדש ביותר לא נמחק לעולם; מתחת ל-90 יום – לא נמחק; החדש ביותר לא תקין – לא מוחקים כלום; שם לא מוכר – לא נמחק.
//   5. המנגנון שמתבטל (bk/): יום האיחוד נרשם פעם אחת; לא נמחק לפני 90 יום מיום האיחוד, לא כשאין גיבוי מוצפן חדש יותר, ולא כשיש ספק.
//   6. תאימות לאחור: הדוחות לרו"ח נבנים מהקובץ המוצפן החדש (abkRun), ומ-bk/ הישן כשאין חדש יותר; לארג' פעמי legacy – מהשורש.
//   סבב 2: מקור הדוחות – רק קובץ של מנהל העסק / מנהל־על (לא עובד, לא מנהל עם הגבלת סניפים); גיל bk לפי זמן השרת (updateTime);
//   ניקוי רק אחרי פענוח מלא של החדש ביותר; Storage – יצירה בלבד ורק מנהל; bk – קריאה בלבד; עסק ההדגמה לא מגובה; מגבלת זמן בלילה.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.BACKUP_MASTER_KEY = process.env.BACKUP_MASTER_KEY || Buffer.alloc(32, 7).toString('base64');
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = process.env.SEC_GOOGLE_KEY || Buffer.from('test-only-sec-google-key-32bytes').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const H = require('./helpers');

const A = 'biz-bku', B = 'biz-bku2';
const MGR = 'bu_mgr', MBR = 'bu_mbr', EMP = 'bu_emp', MB = 'bu_mb', SUPER = 'bu_super', LPM = 'bu_lpm';
const DAY = 864e5;
let env, BB, AC, T, KEY;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function ids(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => x.id).sort(); }); return v; }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data === undefined ? {} : data });
async function call(uid, data) { try { return { ok: true, r: await BB.api(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; } }
const R = (r) => (r.ok ? 'ok' : r.reason);
const path = require('node:path');
const bucket = () => require(require.resolve('firebase-admin/storage', { paths: [path.join(H.ROOT, 'functions')] })).getStorage().bucket();
const names = async (prefix) => (await bucket().getFiles({ prefix }))[0].map((f) => f.name).sort();
const inBiz = (bizId, prefix, fn) => T.runInBiz({ bizId, prefix }, () => fn(T.tdb(), { bizId, prefix }));

// קובץ מוצפן כמו abkEnc באפליקציה: "LPB1" + IV + AES-GCM(JSON) עם additionalData 'large-pami:'+uid, במפתח getBackupKey של המשתמש
function abkFile(uid, obj) {
  const key = require('../functions/lib/backupKey').deriveBackupKey(process.env.BACKUP_MASTER_KEY, uid);
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
  c.setAAD(Buffer.from('large-pami:' + uid, 'utf8'));
  const body = Buffer.concat([c.update(Buffer.from(JSON.stringify(obj), 'utf8')), c.final()]);
  return Buffer.concat([Buffer.from([76, 80, 66, 49]), iv, body, c.getAuthTag()]);
}
let seq = 0;
const abkName = (prefix, uid) => `${prefix}app_backups/${uid}/bk-20261201T1000${String(++seq % 60).padStart(2, '0')}Z-x${seq}.lpb`;
async function putAbk(prefix, uid, obj, raw) {
  const n = abkName(prefix, uid);
  await bucket().file(n).save(raw || abkFile(uid, obj), { resumable: false, contentType: 'application/octet-stream' });
  await new Promise((r) => setTimeout(r, 15)); // timeCreated שונה לכל קובץ
  return n;
}
// גיבוי bk/ ישן (המנגנון שהתבטל) – כמו bkCloud: meta + d{gen}_N + f_<id>_N
async function putBk(prefix, data, date, files) {
  const body = JSON.stringify({ app: 'large-pami', schema: 4, date, data }), fm = {};
  await prep(async (d) => {
    await d.doc(prefix + 'bk/da_0').set({ data: body, owner: 'x' });
    for (const [id, s] of Object.entries(files || {})) { const dn = 'f_' + id.replace(/[^A-Za-z0-9_-]/g, '_'); fm[id] = { d: dn, n: 1 }; await d.doc(prefix + 'bk/' + dn + '_0').set({ data: s, owner: 'x' }); }
    await d.doc(prefix + 'bk/meta').set({ data: JSON.stringify({ date, gen: 'a', np: 1, files: fm, counts: {} }), owner: 'x' });
  });
}

async function seed() {
  await env.clearFirestore();
  await bucket().deleteFiles({ prefix: `b/${A}/` }).catch(() => {});
  await bucket().deleteFiles({ prefix: `b/${B}/` }).catch(() => {});
  await bucket().deleteFiles({ prefix: 'srv_backups/' }).catch(() => {});
  await bucket().deleteFiles({ prefix: 'app_backups/' + LPM + '/' }).catch(() => {});
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק א', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { clock: true } });
    b.set(d.doc('b/' + B), { name: 'עסק ב', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: {} });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.example' });
    b.set(d.doc(`b/${A}/admins/${MBR}`), { email: 'mbr@x.example', br: ['north'] });
    b.set(d.doc(`b/${A}/staff/${EMP}`), { name: 'דנה', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.example' });
    for (const [u, bz, role] of [[MGR, A, 'admin'], [MBR, A, 'admin'], [EMP, A, 'worker'], [MB, B, 'admin']]) b.set(d.doc('users/' + u), { bizId: bz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc('admins/' + LPM), { email: 'lp@x.example' });
    // האוספים החדשים בעסק A (נתונים מומצאים)
    b.set(d.doc(`b/${A}/clk/${EMP}_1764655200000`), { who: EMP, name: 'דנה', in: 1764655200000, out: 1764685800000, day: '2025-12-02', br: 'main', src: 'ph', brk: [] });
    b.set(d.doc(`b/${A}/clkreq/q1`), { who: EMP, name: 'דנה', rid: null, day: '2025-12-03', in: 1764741600000, out: null, note: 'שכחתי', st: 'wait', at: 1 });
    b.set(d.doc(`b/${A}/clkemp/${EMP}`), { on: true, m: { ph: true, gps: false, tab: false }, k: 'hash-abc', kAt: 1, upd: 1, by: MGR });
    b.set(d.doc(`b/${A}/clkcfg/main`), { wk: 5, std: 480 });
    b.set(d.doc(`b/${A}/clkcfg/k_hash-abc`), { uid: EMP });
    b.set(d.doc(`b/${A}/clkcfg/f_d_dev1`), { n: 3, at: 1 }); // מונה קודים שגויים – לא מגובה
    b.set(d.doc(`b/${A}/acctcfg/main`), { freq: 'm2', mail: 'cpa@acc.example' });
    b.set(d.doc(`b/${A}/acctlog/l1`), { kind: 'share', at: 5, by: MGR });
    b.set(d.doc(`b/${A}/acctlog/q_2026-12-20`), { n: 4 }); // מונה מכסה – לא מגובה
    b.set(d.doc(`b/${B}/acctcfg/main`), { freq: 'm1', mail: 'other@b.example' });
    b.set(d.doc('acctcfg/main'), { freq: 'm1', mail: 'lp-cpa@x.example' }); // לארג' פעמי legacy – בשורש
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
  require('../functions/index.js');
  BB = require('../functions/biz-backup.js')._core;
  AC = require('../functions/acct.js')._core;
  T = require('../functions/lib/tenant.js');
  KEY = (bizId) => require('../functions/lib/backupKey').deriveBackupKey(process.env.BACKUP_MASTER_KEY, 'srv:' + bizId);
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

const PB = () => require('../functions/pos-backup.js')._core;
async function openSrv(prefix, id, bizId) { const [buf] = await bucket().file(`${prefix}srv_backups/${id}.lpbk`).download(); return PB().open(buf, KEY(bizId)); }

describe('1. גיבוי השרת: האוספים החדשים, מוצפן', () => {
  it('גבה עכשיו (מנהל): clk, clkreq, clkemp, clkcfg בלי f_*, acctcfg, acctlog בלי q_*', async () => {
    const r = await call(MGR, { op: 'now' });
    assert.equal(R(r), 'ok', r.msg);
    const o = await openSrv(`b/${A}/`, r.r.id, A);
    assert.equal(o.biz, A); assert.equal(o.kind, 'srv');
    assert.deepEqual(BB.SRV_COLLS, ['clk', 'clkreq', 'clkemp', 'clkcfg', 'acctcfg', 'acctlog']);
    assert.deepEqual(Object.keys(o.data.clk), [`${EMP}_1764655200000`]);
    assert.deepEqual(Object.keys(o.data.clkreq), ['q1']);
    assert.deepEqual(Object.keys(o.data.clkemp), [EMP]);
    assert.deepEqual(Object.keys(o.data.clkcfg).sort(), ['k_hash-abc', 'main'], 'f_* (מוני קודים שגויים) לא מגובים');
    assert.deepEqual(Object.keys(o.data.acctcfg), ['main']);
    assert.deepEqual(Object.keys(o.data.acctlog), ['l1'], 'q_* (מונה מכסה) לא מגובה');
    const [buf] = await bucket().file(`b/${A}/srv_backups/${r.r.id}.lpbk`).download();
    assert.ok(!buf.includes(Buffer.from('cpa@acc.example')), 'לא טקסט גלוי');
    assert.throws(() => PB().open(buf, KEY(B)), 'מפתח של עסק אחר לא פותח');
  });
  it('הלילה: גיבוי לכל עסק (כולל לארג\' פעמי legacy בשורש); עסק בלי נתונים בשרת – בלי קובץ', async () => {
    const now = Date.now();
    const out = await BB.nightAll({ now, bizzes: [await T.loadBiz(A), await T.loadBiz(B), await T.loadBiz(T.BIZ0)] });
    assert.ok(out[A].srv.id && out[A].srv.n === 7, JSON.stringify(out[A]));
    assert.ok(out[B].srv.id && out[B].srv.n === 1);
    assert.ok(out[T.BIZ0].srv.id, 'legacy');
    const lp = await openSrv('', out[T.BIZ0].srv.id, T.BIZ0);
    assert.equal(lp.data.acctcfg.main.mail, 'lp-cpa@x.example', 'legacy – מהשורש');
    assert.ok((await names('srv_backups/')).includes(`srv_backups/${out[T.BIZ0].srv.id}.lpbk`));
    await prep((d) => d.doc(`b/${B}/acctcfg/main`).delete());
    const e = await inBiz(B, `b/${B}/`, (db, ctx) => BB.srvBackupOnce(db, ctx, 'auto', 'auto', now + 1));
    assert.equal(e.skip, true);
  });
});

describe('2. שחזור אוספי השרת', () => {
  it('רק מה שחסר; קיים לא נדרס; אישור שני; גיבוי pre; audit', async () => {
    const r = await call(MGR, { op: 'now' });
    await prep(async (d) => {
      await d.doc(`b/${A}/clkreq/q1`).delete();
      await d.doc(`b/${A}/clkemp/${EMP}`).delete();
      await d.doc(`b/${A}/acctcfg/main`).set({ freq: 'm1', mail: 'new@acc.example' }); // שונה אחרי הגיבוי – לא נדרס
      await d.doc(`b/${A}/clk/new_1`).set({ who: EMP, in: 2 }); // נוסף אחרי הגיבוי – נשאר
    });
    assert.equal(R(await call(MGR, { op: 'restore', id: r.r.id })), 'no-confirm');
    assert.equal(R(await call(MGR, { op: 'restore', id: '../x', confirm: 'שחזור' })), 'bad-input');
    assert.equal(R(await call(MGR, { op: 'restore', id: 's0000000000001', confirm: 'שחזור' })), 'no-backup');
    await new Promise((x) => setTimeout(x, 5));
    const s = await call(MGR, { op: 'restore', id: r.r.id, confirm: 'שחזור' });
    assert.equal(R(s), 'ok', s.msg);
    assert.equal(s.r.n, 2); assert.ok(s.r.skipped >= 5);
    assert.equal((await get(`b/${A}/clkreq/q1`)).note, 'שכחתי');
    assert.equal((await get(`b/${A}/clkemp/${EMP}`)).k, 'hash-abc');
    assert.equal((await get(`b/${A}/acctcfg/main`)).mail, 'new@acc.example', 'קיים לא נדרס');
    assert.ok(await get(`b/${A}/clk/new_1`), 'מה שנוסף אחרי הגיבוי נשאר');
    assert.ok(!(await get(`b/${A}/acctlog/q_2026-12-20`)) || (await get(`b/${A}/acctlog/q_2026-12-20`)).n === 4);
    const st = await call(MGR, { op: 'st' });
    assert.ok(st.r.srv.some((x) => x.kind === 'pre'), 'גיבוי לפני שחזור');
    let au = []; await prep(async (d) => { au = (await d.collection(`b/${A}/audit`).get()).docs.map((x) => x.data()); });
    assert.ok(au.some((x) => x.act === 'bizBkRestore' && x.by === MGR && x.note === r.r.id));
  });
});

describe('3. הרשאות ובידוד', () => {
  it('עובד, מנהל עם הגבלת סניפים, אורח – נדחים; מנהל־על בתוך העסק – מותר; פעולה לא מוכרת', async () => {
    for (const op of ['st', 'now', 'restore']) {
      assert.equal(R(await call(EMP, { op })), 'manager-only');
      assert.equal(R(await call(MBR, { op })), 'br-limited');
      assert.equal(R(await call(null, { op })), 'not-signed-in');
    }
    assert.equal(R(await call(MGR, { op: 'x' })), 'bad-op');
    const s = await call(SUPER, { op: 'now', bizId: A });
    assert.equal(R(s), 'ok', s.msg);
    assert.ok((await names(`b/${A}/srv_backups/`)).some((n) => n.endsWith(s.r.id + '.lpbk')));
  });
  it('בידוד: מנהל של B לא רואה ולא משחזר גיבוי של A; bizId של עסק אחר – נדחה', async () => {
    const a = await call(MGR, { op: 'now' });
    const sb = await call(MB, { op: 'st' });
    assert.ok(!sb.r.srv.some((x) => x.id === a.r.id));
    assert.equal(R(await call(MB, { op: 'restore', id: a.r.id, confirm: 'שחזור' })), 'no-backup');
    assert.equal(R(await call(MB, { op: 'st', bizId: A })), 'foreign-biz');
    // קובץ של A שהועתק לתיקייה של B – נדחה (מפתח ועסק אחר), ולא נכתב כלום ב-B
    await bucket().file(`b/${A}/srv_backups/${a.r.id}.lpbk`).copy(bucket().file(`b/${B}/srv_backups/${a.r.id}.lpbk`));
    assert.equal(R(await call(MB, { op: 'restore', id: a.r.id, confirm: 'שחזור' })), 'bad-backup');
    assert.deepEqual(await ids(`b/${B}/clk`), []);
  });
  it('Storage: האפליקציה לא מוחקת גיבויים (גם לא של עצמה); srv_backups סגור לאפליקציה', async () => {
    const { assertFails } = require('@firebase/rules-unit-testing');
    const n = await putAbk(`b/${A}/`, MGR, { data: {} });
    const st = env.authenticatedContext(MGR, { email: 'm@x.example' }).storage();
    await assertFails(st.ref(n).delete());
    const s = await call(MGR, { op: 'now' });
    await assertFails(st.ref(`b/${A}/srv_backups/${s.r.id}.lpbk`).getMetadata());
    // סבב 2: יצירה בלבד (דריסה נדחית), ורק מנהל; עובד לא כותב לתיקייה שלו
    const BIN = { contentType: 'application/octet-stream' };
    const put = (ref, data) => new Promise((ok, no) => ref.put(data, BIN).then(ok, no));
    const { assertSucceeds } = require('@firebase/rules-unit-testing');
    const own = st.ref(`b/${A}/app_backups/${MGR}/bk-20261220T100000Z-new1.lpb`);
    await assertSucceeds(put(own, new Uint8Array([1, 2, 3])));
    await assertFails(put(own, new Uint8Array([9, 9])), 'דריסה של קובץ קיים נדחית');
    const se = env.authenticatedContext(EMP, { email: 'e@x.example' }).storage();
    await assertFails(put(se.ref(`b/${A}/app_backups/${EMP}/bk-20261220T100000Z-emp1.lpb`), new Uint8Array([1, 2, 3])));
    // bk – קריאה בלבד גם למנהל (שורש ו-b/)
    await putBk(`b/${A}/`, { tx: [] }, '2026-01-01T00:00:00.000Z');
    const fa = env.authenticatedContext(MGR, { email: 'm@x.example' }).firestore();
    const { assertSucceeds: ok2 } = require('@firebase/rules-unit-testing');
    await ok2(fa.doc(`b/${A}/bk/meta`).get());
    await assertFails(fa.doc(`b/${A}/bk/meta`).set({ data: '{}', owner: MGR }));
    await assertFails(fa.doc(`b/${A}/bk/da_0`).delete());
    await assertFails(fa.doc(`b/${A}/bk/new1`).set({ data: '{}', owner: MGR }));
    await putBk('', { tx: [] }, '2026-01-01T00:00:00.000Z');
    const fl = env.authenticatedContext(LPM, { email: 'lp@x.example' }).firestore();
    await ok2(fl.doc('bk/meta').get());
    await assertFails(fl.doc('bk/meta').set({ data: '{}', owner: LPM }));
    await assertFails(fl.doc('bk/da_0').delete());
  });
});

describe('4. ניקוי 90 יום', () => {
  it('גיבוי יחיד – לא נמחק גם אחרי 200 יום; כמה גיבויים – רק הישנים (מעל 90 יום), החדש ביותר נשאר', async () => {
    const one = await putAbk(`b/${A}/`, EMP, { data: {} });
    const ctx = { bizId: A, prefix: `b/${A}/` };
    let r = await BB.pruneBiz(ctx, Date.now() + 200 * DAY);
    assert.equal(r.app, 0); assert.ok((await names(`b/${A}/app_backups/`)).includes(one));
    const m1 = await putAbk(`b/${A}/`, MGR, { data: {} }), m2 = await putAbk(`b/${A}/`, MGR, { data: {} }), m3 = await putAbk(`b/${A}/`, MGR, { data: {} });
    r = await BB.pruneBiz(ctx, Date.now() + 30 * DAY);
    assert.equal(r.app, 0, 'מתחת ל-90 יום – לא נמחק');
    r = await BB.pruneBiz(ctx, Date.now() + 100 * DAY);
    const left = await names(`b/${A}/app_backups/`);
    assert.equal(r.app, 2);
    assert.ok(left.includes(m3) && !left.includes(m1) && !left.includes(m2), 'החדש ביותר נשאר');
    assert.ok(left.includes(one), 'תיקייה של משתמש אחר – לפי עצמה');
  });
  it('החדש ביותר לא תקין – לא מוחקים כלום; שם לא מוכר – לא נמחק; srv_backups – אותו כלל', async () => {
    const ctx = { bizId: A, prefix: `b/${A}/` };
    const o1 = await putAbk(`b/${A}/`, MGR, { data: {} });
    await bucket().file(`b/${A}/app_backups/${MGR}/seed.bin`).save(Buffer.from([1, 2, 3]), { resumable: false });
    await putAbk(`b/${A}/`, MGR, null, Buffer.from('not-a-backup-file-at-all-0123456789abcdef'));
    let r = await BB.pruneBiz(ctx, Date.now() + 100 * DAY);
    assert.equal(r.app, 0);
    assert.ok((await names(`b/${A}/app_backups/`)).includes(o1));
    assert.ok((await names(`b/${A}/app_backups/`)).includes(`b/${A}/app_backups/${MGR}/seed.bin`));
    // סבב 2: קובץ עם כותרת נכונה אבל פגום (לא נפתח) – לא מוחקים את הגיבוי האמיתי
    await putAbk(`b/${A}/`, MGR, null, Buffer.concat([Buffer.from([76, 80, 66, 49]), crypto.randomBytes(80)]));
    r = await BB.pruneBiz(ctx, Date.now() + 100 * DAY);
    assert.equal(r.app, 0, 'החדש ביותר לא נפתח במלואו – לא מוחקים');
    assert.ok((await names(`b/${A}/app_backups/`)).includes(o1));
    const s1 = await call(MGR, { op: 'now' });
    const again = await call(MGR, { op: 'now' });
    assert.equal(again.r.id, s1.r.id, 'פעם בדקה לכל היותר');
    await new Promise((x) => setTimeout(x, 30));
    const s2 = { r: await inBiz(A, ctx.prefix, (db, c) => BB.srvBackupOnce(db, c, 'auto', 'auto')) };
    r = await BB.pruneBiz(ctx, Date.now() + 100 * DAY);
    const left = await names(`b/${A}/srv_backups/`);
    assert.equal(r.srv, 1); assert.ok(left.some((n) => n.endsWith(s2.r.id + '.lpbk')) && !left.some((n) => n.endsWith(s1.r.id + '.lpbk')));
  });
});

describe('5. המנגנון שמתבטל (bk/) – 90 יום מיום האיחוד', () => {
  it('יום האיחוד נרשם פעם אחת; לא נמחק לפני 90 יום מהאיחוד / בלי גיבוי חדש יותר / בספק; אחר כך נמחק', async () => {
    const ctx = { bizId: A, prefix: `b/${A}/` };
    const t0 = Date.now();
    await putBk(`b/${A}/`, { tx: [] }, '2026-01-01T00:00:00.000Z', { f1: 'data:text/plain;base64,QQ==' });
    const u1 = await BB.uniAt(ctx, t0);
    const u2 = await BB.uniAt(ctx, t0 + 50 * DAY);
    assert.equal(u1, t0); assert.equal(u2, t0, 'לא נדרס');
    let r = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + 30 * DAY, u1));
    assert.equal(r.st, 'keep', 'פחות מ-90 יום מיום האיחוד (גם כשהגיבוי עצמו ישן)');
    r = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + 91 * DAY, u1));
    assert.equal(r.st, 'keep', 'אין גיבוי מוצפן חדש יותר');
    assert.ok(await get(`b/${A}/bk/meta`));
    await putAbk(`b/${A}/`, MGR, { data: {} });
    await prep((d) => d.doc(`b/${A}/bk/meta`).set({ data: '{bad', owner: 'x' }));
    r = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + 91 * DAY, u1));
    assert.equal(r.st, 'doubt'); assert.ok(await get(`b/${A}/bk/da_0`));
    await putBk(`b/${A}/`, { tx: [] }, '2026-01-01T00:00:00.000Z', { f1: 'data:text/plain;base64,QQ==' });
    await prep((d) => d.doc(`b/${A}/bk/other`).set({ x: 1 })); // מזהה שלא בתבנית – לא נמחק
    await putAbk(`b/${A}/`, MGR, { data: {} }); // גיבוי של מנהל שנוצר אחרי העדכון האחרון של bk (זמן השרת)
    r = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + 91 * DAY, u1));
    assert.equal(r.st, 'done');
    assert.deepEqual(await ids(`b/${A}/bk`), ['other']);
  });
  it('סבב 2: שעון טלפון מאחר – גיל bk לפי זמן השרת (updateTime), לא לפי התאריך שבתוכו', async () => {
    const ctx = { bizId: A, prefix: `b/${A}/` };
    const t0 = Date.now();
    await putAbk(`b/${A}/`, MGR, { data: {} });
    await new Promise((x) => setTimeout(x, 20));
    await putBk(`b/${A}/`, { tx: [] }, new Date(t0 - 200 * DAY).toISOString()); // נכתב עכשיו, עם תאריך של לפני 200 יום
    const o = await inBiz(A, ctx.prefix, (db) => BB.bkOld(db));
    assert.ok(o.at >= t0 - 5000, 'זמן השרת: ' + o.at);
    const r = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + DAY, t0 - 100 * DAY));
    assert.equal(r.st, 'keep');
    assert.ok(await get(`b/${A}/bk/meta`));
    const r2 = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + 91 * DAY, t0 - 100 * DAY));
    assert.equal(r2.st, 'keep', 'הקובץ המוצפן ישן מהעדכון של bk – אין גיבוי חדש יותר');
  });
  it('גרסה ישנה שעוד כותבת ל-bk (תאריך חדש) – לא נמחק גם אחרי 90 יום מהאיחוד', async () => {
    const ctx = { bizId: A, prefix: `b/${A}/` };
    const t0 = Date.now();
    await putAbk(`b/${A}/`, MGR, { data: {} });
    await putBk(`b/${A}/`, { tx: [] }, new Date(t0 + 80 * DAY).toISOString());
    const r = await inBiz(A, ctx.prefix, (db) => BB.purgeOld(db, ctx, t0 + 100 * DAY, t0));
    assert.equal(r.st, 'keep');
  });
});

describe('6. תאימות לאחור: מקור הדוחות לרו"ח', () => {
  it('הקובץ המוצפן החדש גובר על bk הישן; bk – כשאין חדש יותר; עסק B ולארג\' פעמי – כל אחד שלו', async () => {
    await putBk(`b/${A}/`, { tx: [{ id: 'old' }] }, '2026-01-01T00:00:00.000Z');
    let x = await T.runInBiz({ bizId: A, prefix: `b/${A}/` }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'old', 'אין קובץ מוצפן – מ-bk');
    await putAbk(`b/${A}/`, MGR, { app: 'large-pami', schema: 4, date: '2026-12-20T10:00:00.000Z', data: { tx: [{ id: 'new-A' }] }, files: { f9: 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4 X').toString('base64') } });
    x = await T.runInBiz({ bizId: A, prefix: `b/${A}/` }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'new-A');
    assert.ok(x.inl && x.inl.f9, 'הקבצים מתוך הקובץ המוצפן');
    await putBk(`b/${A}/`, { tx: [{ id: 'newer-bk' }] }, new Date(Date.now() + DAY).toISOString());
    x = await T.runInBiz({ bizId: A, prefix: `b/${A}/` }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'newer-bk', 'bk חדש יותר (גרסה ישנה של האפליקציה) – ממנו');
    await putBk(`b/${B}/`, { tx: [{ id: 'B' }] }, '2026-01-01T00:00:00.000Z');
    x = await T.runInBiz({ bizId: B, prefix: `b/${B}/` }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'B', 'עסק B לא מקבל את הקובץ של A');
    await putAbk('', LPM, { app: 'large-pami', schema: 4, date: '2026-12-20T10:00:00.000Z', data: { tx: [{ id: 'LP' }] }, files: {} });
    x = await T.runInBiz({ bizId: T.BIZ0, prefix: '' }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'LP', 'לארג\' פעמי legacy – מהשורש');
  });
  it('סבב 2: קובץ בתיקייה של עובד או של מנהל עם הגבלת סניפים לא נחשב "גיבוי העסק" (גם כשהוא חדש יותר)', async () => {
    await putAbk(`b/${A}/`, MGR, { app: 'large-pami', schema: 4, date: '2026-12-20T10:00:00.000Z', data: { tx: [{ id: 'REAL' }] }, files: {} });
    await putAbk(`b/${A}/`, EMP, { app: 'large-pami', schema: 4, date: '2026-12-21T10:00:00.000Z', data: { tx: [{ id: 'FORGED-EMP' }] }, files: {} });
    await putAbk(`b/${A}/`, MBR, { app: 'large-pami', schema: 4, date: '2026-12-21T10:00:00.000Z', data: { tx: [{ id: 'FORGED-MBR' }] }, files: {} });
    const x = await T.runInBiz({ bizId: A, prefix: `b/${A}/` }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'REAL');
    const st = await call(MGR, { op: 'st' });
    const [top] = await BB.appLatest(`b/${A}/`, 1);
    assert.equal(top.uid, MGR); assert.equal(st.r.last.app, top.t);
    // בלי קובץ של מנהל – לא נבנה מהקובץ של העובד (נשאר bk הישן / אין גיבוי)
    await bucket().deleteFiles({ prefix: `b/${A}/app_backups/${MGR}/` });
    await assert.rejects(T.runInBiz({ bizId: A, prefix: `b/${A}/` }, () => AC.loadBk(T.tdb())), (e) => e.details && e.details.reason === 'no-backup');
  });
  it('קובץ מוצפן של עסק אחר שהועתק לתיקייה (מפתח של משתמש אחר) – לא נקרא, חוזרים ל-bk', async () => {
    await putBk(`b/${B}/`, { tx: [{ id: 'B' }] }, '2026-01-01T00:00:00.000Z');
    const n = await putAbk(`b/${A}/`, MGR, { data: { tx: [{ id: 'A' }] } });
    const [buf] = await bucket().file(n).download();
    await bucket().file(`b/${B}/app_backups/${MB}/bk-20261201T100000Z-zz.lpb`).save(buf, { resumable: false });
    const x = await T.runInBiz({ bizId: B, prefix: `b/${B}/` }, () => AC.loadBk(T.tdb()));
    assert.equal(x.data.tx[0].id, 'B');
  });
});

describe('7. סבב 2: עסק ההדגמה ומגבלת הזמן בלילה', () => {
  it('עסק ההדגמה לא נכלל בגיבוי הלילי (גם כשהוא ברשימה)', async () => {
    await prep((d) => d.doc('b/demo-shop').set({ name: 'הדגמה', status: 'active', dataRoot: 'b', demo: true, schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: {} }));
    await prep((d) => d.doc('b/demo-shop/acctcfg/main').set({ freq: 'm1' }));
    const ids = (await BB.allBizzes()).map((b) => b.bizId);
    assert.ok(!ids.includes('demo-shop') && ids.includes(A));
    const out = await BB.nightAll({ bizzes: [await T.loadBiz('demo-shop')] });
    assert.deepEqual(Object.keys(out), []);
    assert.deepEqual(await names('b/demo-shop/'), []);
  });
  it('מגבלת זמן: עוצרים לפני עסק חדש, והריצה הבאה ממשיכה ממנו', async () => {
    const L = [await T.loadBiz(A), await T.loadBiz(B), await T.loadBiz(T.BIZ0)];
    const o1 = await BB.nightAll({ bizzes: L, budgetMs: -1 });
    assert.deepEqual(Object.keys(o1), [A]); assert.equal(o1._next, B);
    const o2 = await BB.nightAll({ bizzes: L, budgetMs: -1 });
    assert.deepEqual(Object.keys(o2), [B], 'ממשיך מהעסק הבא');
    const o3 = await BB.nightAll({ bizzes: L });
    assert.deepEqual(Object.keys(o3).sort(), [A, B, T.BIZ0].sort()); assert.equal(o3._next, '');
  });
});
