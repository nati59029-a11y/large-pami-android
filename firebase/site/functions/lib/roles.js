'use strict';
// מי רשאי להפעיל את הפונקציות: מנהל (מסמך ב-admins/{uid}) או עובד פעיל (staff/{uid} עם active == true),
// או חבר צוות מהאפליקציה (members/{uid}.role 'admin'/'staff', א3).
// אותה הגדרה בדיוק כמו בכללי Firestore (firebase/firestore.rules). התפקיד נקרא מהמסד בכל קריאה,
// ולא מתוך הטוקן – ולכן עובד שהושבת נחסם כבר בקריאה הבאה.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

async function requireStaff(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  const db = getFirestore();
  // א3: גם members/{uid} – עותק הרשאות הצוות מהאפליקציה (רק השרת כותב, lib/members.js). admin = מנהל, staff = עובד פעיל.
  const [admin, staff, member] = await Promise.all([db.doc('admins/' + uid).get(), db.doc('staff/' + uid).get(), db.doc('members/' + uid).get()]);
  const mRole = member.exists ? member.get('role') : null;
  if (admin.exists || mRole === 'admin') { requireSecondFactor(request, staff); return { uid, role: 'manager', staff }; }
  if ((staff.exists && staff.get('active') === true) || mRole === 'staff') { requireSecondFactor(request, staff); return { uid, role: 'employee', staff }; }
  // עובד מושבת מקבל סיבה נפרדת (על עצמו בלבד), כדי שהאפליקציה תוכל להציג "המשתמש הושבת".
  if (staff.exists) throw new HttpsError('permission-denied', 'המשתמש הושבת. פנו למנהל.', { reason: 'staff-disabled' });
  throw new HttpsError('permission-denied', 'אין לך הרשאה לאפליקציה', { reason: 'not-staff' });
}

// === שלב 2.8 – התחלה ===
// אימות דו-שלבי לצוות (ה11, הכרעה 48): כש-staff/{uid}.mfaRequired == true (בדיוק true), כל פונקציית צוות דורשת
// שהכניסה נעשתה עם גורם שני מסוג TOTP (קוד מתחלף מאפליקציה). את זה כותב השרת של Firebase בטוקן החתום:
// firebase.sign_in_second_factor. SMS ("phone") לא מתקבל – באפיון "בלי SMS". הטוקן מתרענן עם אותו סימון.
// מנהל בלי מסמך staff (רק admins) – בלי בדיקה, כמו היום. עובד מושבת נחסם קודם, עם הסיבה שלו.
const MFA_FACTORS = ['totp'];
function secondFactorOf(request) {
  const f = request && request.auth && request.auth.token && request.auth.token.firebase;
  return f && typeof f.sign_in_second_factor === 'string' ? f.sign_in_second_factor : null;
}
function requireSecondFactor(request, staff) {
  if (!staff || !staff.exists || staff.get('mfaRequired') !== true) return;
  if (MFA_FACTORS.includes(secondFactorOf(request))) return;
  throw new HttpsError('permission-denied', 'נדרש אימות דו-שלבי: התחברו מחדש לאפליקציה עם הקוד מאפליקציית האימות.', { reason: 'mfa-required' });
}
// === שלב 2.8 – סוף ===

// הקלט של כל פונקציה חייב להיות אובייקט (או ריק).
function inputObject(request) {
  const d = request.data;
  if (d == null) return {};
  if (typeof d !== 'object' || Array.isArray(d)) throw new HttpsError('invalid-argument', 'קלט לא תקין', { reason: 'bad-input' });
  return d;
}

module.exports = { requireStaff, inputObject, secondFactorOf, MFA_FACTORS };

// מנהל בלבד (admins/{uid}), לפונקציות של הקטלוג, המחירים, העלות וההגדרות.
// עובד פעיל מקבל "רק מנהל"; לקוח, גולש ועובד מושבת נחסמים כבר ב-requireStaff.
async function requireManager(request) {
  const who = await requireStaff(request);
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול לבצע את הפעולה הזו', { reason: 'not-manager' });
  return who;
}

module.exports.requireManager = requireManager;
