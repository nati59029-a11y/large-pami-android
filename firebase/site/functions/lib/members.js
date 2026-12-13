'use strict';
// א3 (7.12.2026, חוזה א0 סעיף 1): העתקת הרשאות הצוות מהאפליקציה למסד האתר.
// כללי Firestore לא קוראים ממסד אחר, ולכן לאתר יש עותק: site:/b/{bizId}/members/{uid} = { role: 'admin'|'staff', at }.
// רק השרת כותב אותו (כאן). המקור: מסד האפליקציה (default), באותה הגדרה כמו resolveMember ב-firebase/functions/lib/tenant.js:
//   users/{uid} = { bizId, role: 'admin'|'worker', active }  – חבר בעסק bizId.
//   בלי users/{uid}: admins/{uid} (מנהל) או staff/{uid} עם active == true (עובד) בשורש = חבר של largpeami (העסק הישן).
// השעיית עסק: כמו loadBiz ב-tenant.js ו-requireStaff ב-roles.js – b/{bizId}.status במסד האפליקציה.
//   אין מסמך: largpeami = פעיל (העסק הישן), עסק אחר = לא קיים. יש מסמך: רק status == 'active' = פעיל.
//   שינוי ב-b/{bizId} מפעיל סנכרון מלא (onBizWrite, הטריגר siteMembersFromBiz ב-index.js).
// חבר בעסק של האתר, פעיל, והעסק פעיל ← members/{uid}. אחרת ← המסמך נמחק (רק העותק, לא משתמש ולא נתונים).
// למה כאן (בשרת האתר) ולא בשרת האפליקציה: כך codebase default לא משתנה, וכל מה שכותב למסד האתר נמצא בקוד האתר.
// מקור האמת נשאר באפליקציה; האתר לעולם לא כותב למסד האפליקציה (רק קורא).

const { getFirestore: appFirestore, FieldValue } = require('firebase-admin/firestore');
const { getFirestore: siteFirestore, siteBizId, BIZ_RE } = require('./siteDb');

const LEGACY_BIZ = 'largpeami';

// מה צריך להיות ב-members/{uid} לפי מסד האפליקציה: 'admin' / 'staff' / null (לא חבר צוות באתר)
async function bizActive(biz, adb) {
  if (!BIZ_RE.test(String(biz || ''))) return false;
  const s = await adb.doc('b/' + biz).get();
  if (!s.exists) return biz === LEGACY_BIZ;
  return s.get('status') === 'active'; // חסר או ערך לא מוכר = לא פעיל (כמו loadBiz)
}

async function appRoleFor(uid, adb) {
  adb = adb || appFirestore();
  const biz = siteBizId();
  const [active, u] = await Promise.all([bizActive(biz, adb), adb.doc('users/' + uid).get()]);
  if (!active) return null;
  if (u.exists) {
    const b = u.get('bizId');
    if (!BIZ_RE.test(String(b || '')) || b !== biz) return null;
    if (u.get('active') !== true) return null;
    const r = u.get('role');
    return r === 'admin' ? 'admin' : r === 'worker' ? 'staff' : null;
  }
  if (biz !== LEGACY_BIZ) return null;
  const [a, s] = await Promise.all([adb.doc('admins/' + uid).get(), adb.doc('staff/' + uid).get()]);
  if (a.exists) return 'admin';
  if (s.exists && s.get('active') === true) return 'staff';
  return null;
}

async function applyRole(ref, role) {
  const cur = await ref.get();
  if (!role) {
    if (!cur.exists) return 'same';
    await ref.delete();
    return 'delete';
  }
  if (cur.exists && cur.get('role') === role) return 'same';
  await ref.set({ role, at: FieldValue.serverTimestamp() });
  return 'set';
}

// מסנכרן משתמש אחד. כותב רק כשיש שינוי. מחזיר את הפעולה האחרונה: 'set' / 'delete' / 'same'.
// מרוץ: שני טריגרים כמעט יחד (מינוי והסרה מיד) – הראשון קרא 'staff' וכותב אחרי שהשני כבר סיים.
// לכן אחרי כל כתיבה קוראים שוב את המקור ומתקנים, עד שאין מה לכתוב. הקריאה החוזרת תמיד אחרי הכתיבה שלנו,
// ולכן המצב הסופי תואם את המקור כפי שהוא אחרי הטריגר האחרון שסיים.
async function syncMember(uid, o) {
  o = o || {};
  if (typeof uid !== 'string' || !uid || uid.length > 128 || uid.includes('/')) return 'same';
  const ref = (o.sdb || siteFirestore()).doc('members/' + uid);
  let out = 'same';
  for (let i = 0; i < 5; i++) {
    const r = await applyRole(ref, await appRoleFor(uid, o.adb));
    if (r === 'same') return out;
    out = r;
  }
  console.warn('syncMember: המקור משתנה שוב ושוב (' + uid + '), הסנכרון היומי ישלים');
  return out;
}

// סנכרון מלא (מתוזמן, ואחרי פרסום ראשון): כל מי שעשוי להיות חבר, וכל מי שכבר מופיע ב-members
async function syncAllMembers(o) {
  o = o || {};
  const adb = o.adb || appFirestore();
  const sdb = o.sdb || siteFirestore();
  const biz = siteBizId();
  const uids = new Set();
  (await adb.collection('users').where('bizId', '==', biz).get()).docs.forEach((d) => uids.add(d.id));
  if (biz === LEGACY_BIZ) {
    (await adb.collection('admins').get()).docs.forEach((d) => uids.add(d.id));
    (await adb.collection('staff').get()).docs.forEach((d) => uids.add(d.id));
  }
  (await sdb.collection('members').get()).docs.forEach((d) => uids.add(d.id));
  const out = { checked: 0, set: 0, delete: 0, same: 0 };
  for (const uid of uids) { out.checked++; out[await syncMember(uid, { adb, sdb })]++; }
  return out;
}

// טריגר על b/{bizId} במסד האפליקציה: רק העסק של האתר מסונכרן מחדש (השעיה, החזרה, יצירה, מחיקה)
async function onBizWrite(bizId, o) {
  if (bizId !== siteBizId()) return null;
  return syncAllMembers(o);
}

module.exports = { appRoleFor, bizActive, syncMember, syncAllMembers, onBizWrite };
