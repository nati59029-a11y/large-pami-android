'use strict';
// קופה – קוד שעון אישי לכל כרטיס עובד (15.12.2026, הכרעות בעל העסק). השרת: pos-auth.js (ecList / ecSet / ecDel – מנהל־על בלבד),
// pos-clock.js (op 'code' – החתמה בקוד בלבד). פונקציות טהורות + קריאת כרטיסי העובדים מ-cfg/main.
//
// כרטיסי העובדים = תתי־הקטגוריות של קטגוריה מסוג עובד (beh 'emp') ב-cfg/main, כפי שהמנהל פרסם (pubCfg: רק id ושם).
// הקישור של כרטיס למשתמש באפליקציה (pay.uid) נשמר רק במכשיר של המנהל ולא מגיע לשרת – לכן ההחתמה בקוד נרשמת תמיד
// על who = 'c_' + מזהה הכרטיס (ולא על uid).
//
// אחסון (כל האוספים – שרת בלבד, הכללים סוגרים):
//   posecode/{cardId}  = { k, n, setAt, setBy }   k = טביעת הקוד (למטה). n = שם הכרטיס בזמן הקביעה (לתצוגה אם הכרטיס הוסר).
//   posecodek/{k}      = { card, at }             אינדקס הפוך: טביעה → כרטיס. ייחודיות הקוד בעסק + חיפוש בהחתמה בקריאה אחת.
//   poseclk/u_{uid}    = מונה קודים שגויים לכל מכשיר / משתמש מחובר (המסך שמקלידים בו); poseclk/biz – מונה לכל העסק.
//
// טביעת הקוד: HMAC-SHA256 עם מפתח שנגזר (HKDF-SHA-256, salt נפרד) מהסוד CARD_ENC_KEY שב-Secret Manager, info = 'biz:' + bizId.
//   הקוד עצמו לא נשמר בשום מקום. בלי הסוד אי אפשר לחשב טביעה – גם מי שמחזיק עותק של המסד (גיבוי / ייצוא) לא יכול לנסות את 10,000
//   האפשרויות. לכל עסק מפתח אחר (אותו קוד בשני עסקים – טביעות שונות). אותו קוד ← אותה טביעה בתוך העסק, ולכן הייחודיות נבדקת
//   במסמך posecodek/{k} בתוך טרנזקציה (בלי לסרוק ולאמת מול כל הקודים).
//
// הגנה מניסיונות (אין "עובד יעד" – מגבילים את המכשיר שמקליד ואת העסק):
//   מכשיר (המשתמש המחובר): 5 קודים שגויים בתוך 5 דקות → נעילה ל-5 דקות. נעילה נוספת בתוך 24 שעות מהקודמת → 30 דקות.
//   עסק: 20 קודים שגויים בתוך 30 דקות (מכל המכשירים) → השעון בקוד נעול בכל העסק ל-30 דקות.
//   בזמן נעילה גם קוד נכון נדחה (אחרת הניחוש ממשיך). קוד נכון לא מאפס את המונים (אחרת עובד עם קוד אמיתי היה "מאפס" בין ניחושים).
//   כל נעילה – רשומה ב-poslog (k:'ecode-lock' / 'ecode-biz-lock') והתראה למנהלים, כמו נעילת PIN.

const crypto = require('node:crypto');
const { defineSecret } = require('firebase-functions/params');
const CARD = require('./card');

const KEY = defineSecret('CARD_ENC_KEY');
const SALT = Buffer.from('large-pami/pos-ecode/v1', 'utf8');
const CODE_RE = /^[0-9]{4}$/;
const CARD_RE = /^[A-Za-z0-9_-]{1,40}$/;
const WHO_PFX = 'c_';
const WEAK = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876']);
const MIN = 60 * 1000;
const DEV = Object.freeze({ win: 5 * MIN, max: 5, locks: [5 * MIN, 30 * MIN], decay: 24 * 60 * MIN });
const BIZ = Object.freeze({ win: 30 * MIN, max: 20, locks: [30 * MIN], decay: 0 });
const JUST_IN_MS = 60 * 1000; // יציאה פחות מדקה אחרי הכניסה – כנראה הקשה כפולה; נדחית

const fail = (reason, msg) => { const e = new Error(msg || reason); e.reason = reason; return e; };

function checkNew(code) {
  if (typeof code !== 'string' || !CODE_RE.test(code)) throw fail('bad-code', 'הקוד – 4 ספרות בדיוק');
  if (WEAK.has(code)) throw fail('weak-code', 'הקוד פשוט מדי. בחרו קוד אחר');
  return code;
}
// טביעת הקוד בעסק bizId. secret – לבדיקות; בלי – הסוד CARD_ENC_KEY (חסר → no-card-key, לפני כל כתיבה)
function lookup(bizId, code, secret) {
  if (typeof bizId !== 'string' || !bizId || typeof code !== 'string' || !CODE_RE.test(code)) throw fail('bad-code', 'הקוד – 4 ספרות בדיוק');
  const key = Buffer.from(crypto.hkdfSync('sha256', CARD.material(secret === undefined ? KEY.value() : secret), SALT, Buffer.from('biz:' + bizId, 'utf8'), 32));
  return crypto.createHmac('sha256', key).update('code:' + code, 'utf8').digest('hex');
}

// כרטיסי העובדים שפורסמו (cfg/main): Map id → שם. הגדרות פגומות / חסרות – ריק
async function cardsOf(db) {
  const m = new Map();
  try {
    const s = await db.doc('cfg/main').get();
    const j = s.exists && typeof s.get('data') === 'string' ? JSON.parse(s.get('data')) : null;
    for (const c of (j && Array.isArray(j.cats) ? j.cats : [])) {
      if (!c || c.beh !== 'emp' || !Array.isArray(c.subs)) continue;
      for (const x of c.subs) if (x && typeof x.id === 'string' && CARD_RE.test(x.id) && !m.has(x.id)) m.set(x.id, String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'עובד');
    }
  } catch (e) { /* הגדרות פגומות – אין כרטיסים */ }
  return m;
}

// ---------- מונים ונעילות ----------
const int = (v) => (Number.isInteger(v) ? v : 0);
function lockState(rec, now) {
  const u = rec ? int(rec.lockUntil) : 0;
  return u > now ? { locked: true, wait: u - now } : { locked: false, wait: 0 };
}
// אחרי קוד שגוי. → { n, w, lv, lockUntil, lastLock, lock, dur, left }
function afterFail(rec, now, conf) {
  const r = rec || {};
  const fresh = !Number.isInteger(r.w) || now - r.w >= conf.win;
  const n = (fresh ? 0 : int(r.n)) + 1, w = fresh ? now : r.w;
  if (n >= conf.max) {
    const prev = conf.decay > 0 && Number.isInteger(r.lastLock) && now - r.lastLock < conf.decay ? int(r.lv) : 0;
    const lv = prev + 1, dur = conf.locks[Math.min(lv, conf.locks.length) - 1];
    return { n: 0, w: now, lv, lockUntil: now + dur, lastLock: now, lock: true, dur, left: 0 };
  }
  return { n, w, lv: int(r.lv), lockUntil: int(r.lockUntil), lastLock: int(r.lastLock), lock: false, dur: 0, left: conf.max - n };
}
const minTxt = (ms) => Math.max(1, Math.ceil(ms / MIN));

module.exports = { KEY, CODE_RE, CARD_RE, WHO_PFX, WEAK, DEV, BIZ, JUST_IN_MS, checkNew, lookup, cardsOf, lockState, afterFail, minTxt };
