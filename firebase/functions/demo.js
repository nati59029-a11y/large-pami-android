'use strict';
// עסק הדגמה (שלב 5ב, 20.12.2026; החלטות 32–34).
//   demoApi (מנהל־על בלבד) – op: status | reset. "אפס עכשיו": מוחק רק את נתוני עסק ההדגמה (b/demo-shop/**) ומזין מחדש.
//   demoNightly (מתוזמנת, 03:00 שעון ישראל) – אותו איפוס כל לילה, רק אם עסק ההדגמה כבר נוצר (בלחיצה הראשונה על "אפס עכשיו").
// ההגנה: כל מחיקה/כתיבה עוברת דרך assertDemoPath (lib/demo-core.js) – נתיב מחוץ ל-b/demo-shop נדחה. אם b/demo-shop קיים בלי
// הסימון demo:true (מישהו יצר עסק בשם הזה) – לא נוגעים בו בכלל. אין קלט bizId: המזהה קבוע בקוד. עסק ההדגמה לא שולח הודעות
// החוצה (ראו isDemoBiz ב-lib/ar-send.js וב-acct.js) ואין בו חיבורי Gmail / ווצאפ / קו. הנתונים מומצאים לגמרי.
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const D = require('./lib/demo-core');

async function requireSuper(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw new HttpsError('permission-denied', 'הפעולה מותרת למנהל המערכת בלבד', { reason: 'not-superadmin' });
  return uid;
}

// כל גישה למסד בעסק ההדגמה – רק דרך שתי הפונקציות האלה
const gdoc = (db, p) => db.doc(D.assertDemoPath(p));
const gcol = (db, p) => db.collection(D.assertDemoPath(p));

async function storageWipe() {
  const prefix = D.assertDemoPath('b/' + D.DEMO_BIZ + '/');
  await require('firebase-admin/storage').getStorage().bucket().deleteFiles({ prefix, force: true });
}

async function resetDemo(now, by, db0) {
  const db = db0 || getFirestore();
  const root = 'b/' + D.DEMO_BIZ;
  const cur = await gdoc(db, root).get();
  if (cur.exists && cur.get('demo') !== true) throw new HttpsError('failed-precondition', 'קיים עסק בשם הזה שאינו עסק הדגמה – לא נוגעים בו', { reason: 'demo-id-taken' });
  let deleted = 0;
  if (cur.exists) {
    for (const c of await gdoc(db, root).listCollections()) {
      gcol(db, c.path); // הגנה כפולה על הנתיב
      await db.recursiveDelete(c);
      deleted++;
    }
  }
  // משתמשים שנקשרו לעסק ההדגמה (לא אמור לקרות – ההוספה חסומה): מסמכי users בלבד, לא מנהלי־על, לא חשבונות Auth
  let users = 0;
  for (const u of (await db.collection('users').where('bizId', '==', D.DEMO_BIZ).get()).docs) {
    if (u.get('bizId') !== D.DEMO_BIZ || (await db.doc('superadmins/' + u.id).get()).exists) continue;
    await u.ref.delete(); users++;
  }
  // קבצי Storage של ההדגמה (כולל גיבויים מוצפנים): רק תחת b/demo-shop/
  try { await storageWipe(); } catch (e) { logger.warn('demo: storage wipe failed', { name: e && e.name }); }
  const t = now.getTime();
  const data = D.seedData(now);
  await gdoc(db, root).set({
    name: D.DEMO_NAME, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: cur.exists ? cur.get('createdAt') || t : t, createdBy: by || 'system',
    demo: true, demoResetAt: t, demoResetBy: by || 'system',
    features: { scan: false, clock: true, suppliers: true, tasks: true, cashClose: true, orders: false, groups: false, shelf: false, showHs: false, showLbl: false, showEdb: false, showAct: false, showEnt: false, requests: false },
    brand: { name: D.DEMO_NAME, logoPath: '', colors: {}, base: 'dark-gold', updatedAt: t, updatedBy: by || 'system' },
  });
  // בלי טלפון/מייל אמיתיים ובלי סריקות AI (מכסה 0) – עסק הדגמה לא עולה כסף ולא פונה החוצה
  await gdoc(db, root + '/private/info').set({ ownerEmail: '', ownerPhone: '', adv: { limits: { scanDaily: 0, scanMonth: 0, scanPerUserDaily: 0, yemotDaily: 0 } } });
  for (const x of D.backupDocs(data, now)) await gdoc(db, root + '/bk/' + x.id).set({ data: x.data, owner: 'demo' });
  return { ok: true, tx: data.tx.length, cleared: deleted, users, at: t };
}

async function api(request) {
  const by = await requireSuper(request);
  const input = inputObject(request);
  if (!Object.keys(input).every((k) => k === 'op')) throw new HttpsError('invalid-argument', 'שדה לא מוכר', { reason: 'bad-input' });
  const db = getFirestore();
  if (input.op === 'status') {
    const s = await db.doc('b/' + D.DEMO_BIZ).get();
    return { ok: true, bizId: D.DEMO_BIZ, exists: s.exists && s.get('demo') === true, taken: s.exists && s.get('demo') !== true, resetAt: s.exists ? s.get('demoResetAt') || null : null, name: D.DEMO_NAME };
  }
  if (input.op === 'reset') {
    const r = await resetDemo(new Date(), by);
    return { ok: true, bizId: D.DEMO_BIZ, tx: r.tx, resetAt: r.at };
  }
  throw new HttpsError('invalid-argument', 'פעולה לא מוכרת', { reason: 'bad-op' });
}

// הלילה: רק אם עסק ההדגמה קיים וסומן demo:true. כשל – נרשם, לא נוגע בכלום אחר
async function nightly(now) {
  const db = getFirestore();
  const s = await db.doc('b/' + D.DEMO_BIZ).get();
  if (!s.exists || s.get('demo') !== true) return { skipped: true };
  return resetDemo(now || new Date(), 'nightly');
}

const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('demo: failed', { name: e && e.name, guard: !!(e && e.demoGuard) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.demoApi = onCall({ memory: '512MiB', timeoutSeconds: 300 }, wrap(api));
exports.demoNightly = onSchedule({ region: LEGACY_REGION, schedule: 'every day 03:00', timeZone: 'Asia/Jerusalem', timeoutSeconds: 300, memory: '512MiB' }, async () => {
  try { const r = await nightly(new Date()); if (!r.skipped) logger.info('demoNightly', { tx: r.tx }); } catch (e) { logger.error('demoNightly failed', { name: e && e.name, guard: !!(e && e.demoGuard) }); }
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { api: wrap(api), resetDemo, nightly } });
