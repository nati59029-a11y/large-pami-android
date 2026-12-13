'use strict';
// מסד האתר ועסק האתר – נקודה אחת לכל השרת (א3, 7.12.2026, חוזה א0 סעיף 1).
//   siteDb()      – Firestore של האתר: מסד בשם 'site' (לא מסד האפליקציה), וכל נתיב מקבל את התחילית b/{bizId}/.
//                   db.doc('orders/x') ← site:/b/largpeami/orders/x. כל שאר הפעולות (batch, runTransaction, getAll…) כמו קודם.
//   siteBizId()   – העסק של האתר. נלקח רק מהגדרת השרת (SITE_BIZ_ID ב-functions/.env), לעולם לא מהלקוח. ברירת מחדל: largpeami.
//   siteDbId()    – שם המסד. בענן: SITE_DB_ID או 'site'. '(default)' (מסד האפליקציה) נחסם בענן.
//                   באמולטור בלבד: ברירת המחדל '(default)', כי אמולטור Firestore לא מפעיל כללים על מסד בשם אחר
//                   (נבדק ב-firebase-tools 15.34.1: "does not support multiple databases yet"). הכללים עצמם זהים לכל מסד.
// נתיב שכבר מתחיל ב-b/{bizId}/ (למשל `${ref.path}/order_events`) לא מקבל תחילית שנייה. נתיב של עסק אחר (b/...) – שגיאה.
// getFirestore מיוצא בשם הזה כדי שהקוד הקיים לא ישתנה: require('./siteDb') במקום require('firebase-admin/firestore').

const BIZ_RE = /^[a-z0-9-]{3,30}$/;
const DB_RE = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const DEFAULT_BIZ = 'largpeami';
const DEFAULT_DB = 'site';

const emulator = () => !!process.env.FIRESTORE_EMULATOR_HOST;

function siteBizId() {
  const v = String(process.env.SITE_BIZ_ID || DEFAULT_BIZ).trim();
  if (!BIZ_RE.test(v)) throw new Error('SITE_BIZ_ID לא תקין: ' + v);
  return v;
}

function siteDbId() {
  const v = String(process.env.SITE_DB_ID || '').trim();
  if (!v) return emulator() ? '(default)' : DEFAULT_DB;
  if (v === '(default)') {
    if (!emulator()) throw new Error('SITE_DB_ID=(default) מותר רק באמולטור: מסד ברירת המחדל שייך לאפליקציה');
    return v;
  }
  if (!DB_RE.test(v)) throw new Error('SITE_DB_ID לא תקין: ' + v);
  return v;
}

const bizPrefix = () => 'b/' + siteBizId() + '/';

function scopePath(p, prefix) {
  let s = String(p == null ? '' : p);
  while (s.startsWith('/')) s = s.slice(1);
  if (s === prefix.slice(0, -1) || s.startsWith(prefix)) return s;
  if (s === 'b' || s.startsWith('b/')) throw new Error('גישה לנתיב מחוץ לעסק של האתר נחסמה: ' + s);
  return prefix + s;
}

// עוטף מסד (firebase-admin, או compat בבדיקות) כך ש-doc() ו-collection() מקבלים את התחילית
function scoped(raw, prefix) {
  return new Proxy(raw, {
    get(t, k) {
      if (k === 'doc') return (p) => t.doc(scopePath(p, prefix));
      if (k === 'collection') return (p) => t.collection(scopePath(p, prefix));
      if (k === 'sitePrefix') return prefix;
      if (k === 'rawDb') return t;
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

function rawSiteDb() {
  const { getFirestore } = require('firebase-admin/firestore');
  const id = siteDbId();
  return id === '(default)' ? getFirestore() : getFirestore(id);
}

// בלי מטמון: הבדיקות סוגרות ופותחות את אפליקציית firebase-admin, ו-getFirestore עצמו כבר שומר מופע לכל אפליקציה
function siteDb() { return scoped(rawSiteDb(), bizPrefix()); }

// המסד העטוף של מסמך קיים (במקום ref.firestore, שהוא המסד בלי התחילית)
const dbOf = (ref) => scoped(ref.firestore, bizPrefix());
// האם מסמך שייך לעסק של האתר (לשאילתות collectionGroup, שעוברות על כל המסד)
const inBiz = (ref) => !!ref && typeof ref.path === 'string' && ref.path.startsWith(bizPrefix());
// הנתיב בלי התחילית – כמו שנשמר ביומנים לפני א3
const relPath = (ref) => { const p = typeof ref === 'string' ? ref : ref.path; const pre = bizPrefix(); return p.startsWith(pre) ? p.slice(pre.length) : p; };

module.exports = {
  BIZ_RE, DEFAULT_BIZ, DEFAULT_DB,
  siteDb, getFirestore: siteDb, rawSiteDb, dbOf, siteDbId, siteBizId, bizPrefix, scopePath, scoped, inBiz, relPath,
};
