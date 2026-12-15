'use strict';
// ב1/א1 (14.12.2026): מתג SITE_MODE לכל פונקציות שרת האתר – כדי שאפשר יהיה לפרסם אותן לפרויקט הייצור largpeami כשהאתר כבוי.
// index.js מייבא מכאן את onCall, onRequest, onSchedule ו-onDocumentWritten (במקום מ-firebase-functions), ולכן כל ייצוא עטוף.
// המתג נבדק בכל הפעלה (process.env), לא בטעינה:
//   SITE_MODE=on                       ← רגיל.
//   SITE_MODE לא מוגדר                 ← רגיל, חוץ מבפרויקט largpeami: שם כבוי (חוסמים כשלא ברור).
//   SITE_MODE=off, או כל ערך אחר        ← כבוי (גם staff – מצב "צוות בלבד" עוד לא מומש; עד אז הוא כבוי).
// כשכבוי – לפני כל קריאה למסד:
//   onCall            ← HttpsError('failed-precondition', 'האתר כבוי כרגע', { reason: 'site-off' })
//   onRequest         ← 503 'האתר כבוי כרגע'
//   onSchedule / onDocumentWritten ← חוזר מיד, עם שורת יומן אחת site-off
// כל פונקציה מקבלת סימון __siteMode (סוג העטיפה) – הבדיקה tests/114-site-mode-off.js נכשלת אם ייצוא לא עטוף.
const https = require('firebase-functions/v2/https');
const scheduler = require('firebase-functions/v2/scheduler');
const firestore = require('firebase-functions/v2/firestore');

const REAL_PROJECT = 'largpeami';
const OFF_MSG = 'האתר כבוי כרגע';

function projectId(env) {
  const p = env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT || '';
  if (p) return p;
  try { return (JSON.parse(env.FIREBASE_CONFIG || '{}') || {}).projectId || ''; } catch (e) { return ''; }
}

function siteOff(env = process.env) {
  const m = String(env.SITE_MODE || '').trim().toLowerCase();
  if (m === 'on') return false;
  if (m === '') return projectId(env) === REAL_PROJECT;
  return true;
}

function offLog() {
  const t = process.env.FUNCTION_TARGET || process.env.K_SERVICE || '';
  console.log('site-off' + (t ? ' ' + t : ''));
}

// מחליף את ה-handler (הארגומנט האחרון) בגרסה שבודקת את המתג, ומסמן את הפונקציה שנוצרה
function wrap(kind, orig, guard) {
  return function wrapped(...args) {
    const i = args.length - 1;
    if (typeof args[i] !== 'function') throw new Error('siteMode.' + kind + ': חסר handler');
    args[i] = guard(args[i]);
    const fn = orig(...args);
    Object.defineProperty(fn, '__siteMode', { value: kind, enumerable: false });
    return fn;
  };
}

const onCall = wrap('onCall', https.onCall, (h) => function (...a) {
  if (siteOff()) throw new https.HttpsError('failed-precondition', OFF_MSG, { reason: 'site-off' });
  return h.apply(this, a);
});

const onRequest = wrap('onRequest', https.onRequest, (h) => function (req, res) {
  if (siteOff()) { res.status(503).set('Cache-Control', 'no-store').send(OFF_MSG); return undefined; }
  return h.apply(this, [req, res]);
});

const background = (h) => async function (...a) {
  if (siteOff()) { offLog(); return undefined; }
  return h.apply(this, a);
};
const onSchedule = wrap('onSchedule', scheduler.onSchedule, background);
const onDocumentWritten = wrap('onDocumentWritten', firestore.onDocumentWritten, background);

module.exports = { onCall, onRequest, onSchedule, onDocumentWritten, siteOff, OFF_MSG, REAL_PROJECT };
