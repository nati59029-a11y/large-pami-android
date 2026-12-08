'use strict';
// גיטי – זיכרון משותף, שלב 1 (7.12.2026): מול אמולטור Firestore + Storage.
// בודק: המכשיר חסום בקריאה, בכתיבה ובמחיקה של sec_kn (מאגר עסקי) ושל sec_gk (מאגר כללי) – בשורש וב-b/{bizId}, לכל תפקיד
// (מנהל שאישר, עובד, מנהל־על, מנהל עסק אחר); הגיבוי (runSecBackup) כולל את sec_kn בקובץ העסק ואת sec_gk בקובץ sec-root; שחזור sec-root מקבל אותו.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const path = require('node:path');
const zlib = require('node:zlib');
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails, assertSucceeds } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-kn-a', B = 'biz-kn-b';
const M1 = 'kn_m1', E1 = 'kn_e1', MB = 'kn_mb', SUPER = 'kn_super';
const ITEM = { id: 'kn' + '1'.repeat(16), t: 1, tu: 1, text: 'כדי להוסיף ספק: מסך הוצאות ← ＋ ספק', kind: 'app', tl: ['getAppHelp'], pay: false, own: false, br: false, src: { role: 'mgr', ch: 'app', t: 1, uid: M1 }, st: 'on', h: 'a'.repeat(16) };
const GITEM = { id: 'kn' + '2'.repeat(16), t: 1, tu: 1, text: 'אם המסך נתקע – לסגור ולפתוח', kind: 'issue', src: { biz: A, t: 1 }, st: 'on', h: 'b'.repeat(16) };
let env, SEC, KN;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const dbu = (uid) => env.authenticatedContext(uid, { email: uid + '@x.invalid' }).firestore();

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'עסק ידע', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true } });
    b.set(d.doc('b/' + B), { name: 'עסק אחר', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { secretary: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: M1 + '@kn.example' });
    b.set(d.doc('users/' + M1), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: M1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'עובד', role: 'employee', active: true });
    b.set(d.doc('users/' + E1), { bizId: A, role: 'employee', active: true, bizStatus: 'active', email: E1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: MB + '@kn.example' });
    b.set(d.doc('users/' + MB), { bizId: B, role: 'admin', active: true, bizStatus: 'active', email: MB + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, mgr: { [M1]: { cv: SEC.CONSENT_VER, ca: 1, nm: 'גיטי', ad: 'f' } }, agentUids: [M1], kn: true });
    b.set(d.doc(`b/${A}/sec_kn/main`), { v: 1, items: [ITEM], tomb: [], cur: {} });
    b.set(d.doc('sec_kn/main'), { v: 1, items: [ITEM], tomb: [] });       // לארג' פעמי במצב legacy – בשורש
    b.set(d.doc('sec_gk/main'), { v: 1, items: [GITEM], tomb: [], off: false }); // המאגר הכללי – בשורש האמיתי
    b.set(d.doc(`b/${A}/sec_gk/main`), { v: 1, items: [GITEM] });           // לא אמור להיות שם – אבל גם אם נוצר, חסום
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  SEC = require('../functions/secretary.js')._core;
  KN = require('../functions/lib/sec-agent-kn');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('sec_kn / sec_gk – שרת בלבד (כללים, שורש ו-b/{bizId})', () => {
  it('קריאה, כתיבה ומחיקה מהמכשיר נדחות לכל תפקיד; גם שאילתת אוסף', async () => {
    await seed();
    // לקח 2.12: לוודא שהתסריט אמיתי – המנהל כן קורא מסמך מותר בעסק שלו (הדחייה היא בגלל האוסף, לא בגלל משתמש שבור)
    await assertSucceeds(dbu(M1).doc(`b/${A}/admins/${M1}`).get());
    const paths = [`b/${A}/sec_kn/main`, 'sec_kn/main', 'sec_gk/main', `b/${A}/sec_gk/main`, `b/${B}/sec_kn/main`];
    for (const u of [M1, E1, SUPER, MB]) {
      const d = dbu(u);
      for (const p of paths) {
        await assertFails(d.doc(p).get());
        await assertFails(d.doc(p).set({ v: 1, items: [] }));
        await assertFails(d.doc(p).set({ items: [ITEM] }, { merge: true }));
        await assertFails(d.doc(p).delete());
      }
      for (const c of [`b/${A}/sec_kn`, 'sec_kn', 'sec_gk', `b/${A}/sec_gk`]) await assertFails(d.collection(c).get());
    }
    const anon = env.unauthenticatedContext().firestore();
    for (const p of paths) await assertFails(anon.doc(p).get());
  });
  it('המודול קורא מסמך פגום מהמסד בלי לקרוס (op list מול האמולטור)', async () => {
    await seed();
    await prep((d) => d.doc(`b/${A}/sec_kn/main`).set({ items: [null, 7, { id: 'x' }, ITEM], tomb: 'zz' }));
    const admin = require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore();
    const T = require('../functions/lib/tenant');
    const r = await T.runInBiz({ bizId: A, prefix: `b/${A}/`, biz: { bizId: A, dataRoot: 'b' } }, () => KN.op(T.tdb(), 'kn', { op: 'list' }));
    assert.equal(r.items.length, 1); assert.equal(r.items[0].id, ITEM.id);
    const g = await KN.op(admin, 'gk', { op: 'list' });
    assert.equal(g.items.length, 1); assert.equal(g.off, false);
  });
});

describe('גיבוי', () => {
  it('runSecBackup: sec_kn בקובץ העסק, sec_gk בקובץ sec-root; שחזור sec-root מקבל את sec_gk', async () => {
    await seed();
    assert.ok(SEC.SEC_COLLS.includes('sec_kn')); assert.ok(SEC.SEC_ROOT_COLLS.includes('sec_gk')); assert.ok(!SEC.SEC_COLLS.includes('sec_gk'));
    const BUCKET = H.PROJECT_ID;
    const st = require(require.resolve('firebase-admin/storage', { paths: [path.join(H.ROOT, 'functions')] })).getStorage().bucket(BUCKET);
    await st.deleteFiles({ prefix: 'sec_backups/' }).catch(() => {});
    const r = await SEC.runSecBackup({ bucket: BUCKET, now: Date.parse('2026-12-07T01:30:00Z') });
    const read = async (p) => JSON.parse(zlib.gunzipSync((await st.file(p).download())[0]).toString('utf8'));
    const fa = r.files.find((f) => f.bizId === A);
    assert.ok(fa, 'עסק A גובה');
    const da = await read(fa.path);
    assert.ok(da.docs.some((x) => x.p === 'sec_kn/main'), 'sec_kn בגיבוי העסק');
    assert.ok(!da.docs.some((x) => String(x.p).startsWith('sec_gk/')), 'sec_gk לא בגיבוי העסק');
    const fr = r.files.find((f) => f.bizId === '_root');
    assert.ok(fr, 'גיבוי sec-root');
    const dr = await read(fr.path);
    assert.equal(dr.kind, 'sec-root');
    assert.ok(dr.docs.some((x) => x.p === 'sec_gk/main'), 'sec_gk בגיבוי sec-root');
    // שחזור sec-root לסביבה ריקה: sec_gk מותר (SEC_ROOT_COLLS)
    await prep((d) => d.doc('sec_gk/main').delete());
    const rr = await SEC.restoreSecBackup({ bucket: BUCKET, path: fr.path, prefix: '' });
    assert.ok(rr.written >= 1);
    let back = null; await prep(async (d) => { const s = await d.doc('sec_gk/main').get(); back = s.exists ? s.data() : null; });
    assert.ok(back && Array.isArray(back.items) && back.items[0].id === GITEM.id, 'sec_gk שוחזר');
  });
});
