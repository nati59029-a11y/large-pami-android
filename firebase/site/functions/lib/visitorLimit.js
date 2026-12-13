'use strict';
// שלב 3.6ב: עוזר משותף לזיהוי מבקר ולהגבלת שימוש בפונקציות הפתוחות (גולש ולקוח).
// משתמשים בו: tableSet.js (buildTableSet, suggestExtras), listToCart.js, promotions.js (ניסיונות קופון). 3.7 (העוזר) יאמץ אותו.
//
// שתי שכבות:
//   1. מגבלה לכל מבקר – לפי visitorKey: משתמש מחובר ← uid; גולש ← rawRequest.ip. נשמר רק תקציר (sha256).
//      ⚠️ ה-IP של גולש **אינו אמין** נגד תוקף: functions-framework (שמריץ את הפונקציות בענן) ואמולטור הפונקציות
//      מפעילים ב-Express את "trust proxy", ולכן rawRequest.ip = הרשומה **הראשונה** בכותרת X-Forwarded-For, שהדפדפן יכול לזייף.
//      (אמולטור: נבדק בקוד firebase-tools/lib/emulator/functionsEmulatorRuntime.js. ענן: בקוד המקור של functions-framework-nodejs,
//      src/server.ts – "app.enable('trust proxy')". לא נבדק מה מגיע בפועל בענן – לבדוק בפרויקט הבדיקה.)
//      הרשומה האחרונה ב-X-Forwarded-For (lastForwardedIp) לא נזייפת, אבל לפי התיעוד של מאזן העומסים של Google היא יכולה
//      להיות כתובת של שרת ביניים, שמשותפת לכל הגולשים (לא מאומת). לכן לא עוברים אליה – זה היה עלול לחסום את כל הגולשים יחד.
//      המגבלה לכל מבקר נשארת כמו שהייתה: היא מגינה מגולש רגיל, לא מתוקף.
//   2. תקרה כללית לכל האתר (siteCap*) – לשעה עגולה (00:00–00:59 וכו'), לכל פונקציה, בטרנזקציה, בלי שום קשר ל-IP או ל-uid.
//      זו ההגנה האמיתית על העלות: גם עם IP מזויף או אלף חשבונות, לא עוברים את התקרה.
//      המונה: מסמך מערכת אחד לכל פונקציה, notifications/sys_sitecap_<שם> (כמו חלונות האבטחה של 2.5 – רק השרת כותב, רק המנהל קורא).

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');

const HOUR_MS = 3600 * 1000;

// ברירות המחדל של התקרה הכללית (הנחה פתוחה – המנהל משנה ב-settings/manager.limits.*SitePerHour)
const SITE_DEFAULTS = {
  table_set: { key: 'limits.tableSetSitePerHour', def: 600 }, // buildTableSet + suggestExtras יחד (כמו המגבלה לכל מבקר)
  list_to_cart: { key: 'limits.listToCartSitePerHour', def: 60 },
  coupon_invalid: { key: 'limits.couponInvalidSitePerHour', def: 100 }, // ניסיונות קופון שגויים, לכל האתר
  // === שלב 3.9 – התחלה ===
  compose_scene: { key: 'limits.composeSceneSitePerHour', def: 1200 }, // composeTableScene (הרכבת שולחן להמחשה), לכל האתר
  // === שלב 3.9 – סוף ===
  // === שלב 4.4 – התחלה === "השולחן שלי בצילום" (lib/customerTables.js). שם חדש – דורש עדכון בחוזה
  customer_photo: { key: 'limits.customerPhotoSitePerHour', def: 300 },        // אישורי העלאה (uploadCustomerTablePhoto, step=start), לכל האתר
  customer_photo_url: { key: 'limits.customerPhotoUrlSitePerHour', def: 3000 }, // קישורי קריאה (getCustomerTablePhotoUrl), לכל האתר
  // === שלב 4.4 – סוף ===
  // === שלב 4.3 – התחלה === הזמנה עם עיצוב שנשלח בבקשה (createOrder עם design, lib/orderDesign.js), לכל האתר. שם חדש – דורש עדכון בחוזה
  order_design: { key: 'limits.orderDesignSitePerHour', def: 600 },
  // === שלב 4.3 – סוף ===
};
const SITE_MAX = 100000;
// === שלב 3.7 – התחלה === עוזר הצ'אט: התקרה הכללית נקראת מ-settings/private.assistant.maxMessagesSitePerHour (אפיון 13.7),
// ולכן assistant.js מעביר ל-siteLimitOf את ה-snapshot של settings/private ולא של settings/manager
SITE_DEFAULTS.assistant = { key: 'assistant.maxMessagesSitePerHour', def: 100 };
// === שלב 3.7 – סוף ===
// === שלב 5.6א – התחלה === assistantChat({ statusOnly }) – דלי נפרד ונדיב (לא נוגע במונים של ההודעות)
SITE_DEFAULTS.assistant_status = { key: 'limits.assistantStatusSitePerHour', def: 3000 };
// === שלב 5.6א – סוף ===

// ---- זיהוי מבקר ----
// ה-IP של הבקשה כפי ש-Express מחשב אותו (rawRequest.ip), ואם אין – כתובת החיבור. בלי שניהם – 'unknown' (כל הבקשות יחד).
function requestIp(request) {
  const r = request && request.rawRequest;
  if (!r) return 'unknown';
  if (typeof r.ip === 'string' && r.ip.trim()) return r.ip.trim();
  const s = r.socket && r.socket.remoteAddress;
  return typeof s === 'string' && s.trim() ? s.trim() : 'unknown';
}
// הרשומה האחרונה בכותרת X-Forwarded-For (זו ששרת הביניים האחרון הוסיף). לא בשימוש לזיהוי – ראו ההערה למעלה. מיוצא לבדיקות
// ולבדיקה בפרויקט הבדיקה. מחזיר null אם אין כותרת או שהערך לא נראה כמו כתובת.
function lastForwardedIp(request) {
  const h = request && request.rawRequest && request.rawRequest.headers;
  const v = h && h['x-forwarded-for'];
  const raw = Array.isArray(v) ? v.join(',') : v;
  if (typeof raw !== 'string' || raw.length > 2000) return null;
  const parts = raw.split(',').map((x) => x.trim()).filter(Boolean);
  const last = parts.length ? parts[parts.length - 1] : null;
  return last && /^[0-9a-fA-F:.]{2,45}$/.test(last) ? last : null;
}
function visitorKey(request) {
  const uid = request && request.auth && request.auth.uid;
  if (uid) return 'u:' + uid;
  return 'ip:' + requestIp(request);
}
const hashOf = (s, len) => crypto.createHash('sha256').update(s).digest('hex').slice(0, len || 32);

// ---- תקרה כללית לכל האתר ----
const hourStartOf = (nowMs) => Math.floor(nowMs / HOUR_MS) * HOUR_MS;
const siteRef = (db, name) => db.doc('notifications/sys_sitecap_' + name);
// התקרה מתוך settings/manager (snapshot שכבר נקרא), או ברירת המחדל
function siteLimitOf(managerSnap, name) {
  const d = SITE_DEFAULTS[name];
  if (!d) throw new Error('visitorLimit: תקרה לא מוכרת: ' + name);
  const v = managerSnap && managerSnap.exists ? managerSnap.get(d.key) : null;
  return Number.isInteger(v) && v >= 1 && v <= SITE_MAX ? v : d.def;
}
// מצב התקרה מתוך snapshot של מסמך המונה: { hourStart, count }
function siteStateOf(snap, nowMs) {
  const h = hourStartOf(nowMs);
  const same = snap && snap.exists && snap.get('hourStart') === h;
  const count = same && Number.isInteger(snap.get('count')) ? snap.get('count') : 0;
  const alerted = same && snap.get('alertedHourStart') === h;
  return { hourStart: h, count, alerted };
}
const minutesLeft = (nowMs) => Math.max(1, Math.ceil((hourStartOf(nowMs) + HOUR_MS - nowMs) / 60000));
function siteBusyError(nowMs) {
  const min = minutesLeft(nowMs);
  return new HttpsError('resource-exhausted', `יש כרגע עומס חריג על האתר. נסו שוב בעוד ${min} דקות, או הוסיפו מוצרים ידנית מהמדף`, { reason: 'site-rate-limited', retryAfterMinutes: min });
}
// בתוך טרנזקציה, אחרי כל הקריאות: אם התקרה מלאה – זורק; אחרת רושם עוד בקשה. state – מ-siteStateOf (על אותו snapshot).
function siteTakeTx(tx, ref, name, state, limit, nowMs) {
  if (state.count >= limit) throw siteBusyError(nowMs);
  tx.set(ref, { sys: 'site_cap', name, hourStart: state.hourStart, count: state.count + 1, updatedAt: new Date(nowMs).toISOString() }, { merge: true });
}
// טרנזקציה שנכשלה בגלל עומס (לא HttpsError) ← נכשל "סגור", בהודעה בעברית
function busyOnConflict(e) {
  if (e instanceof HttpsError) return e;
  return new HttpsError('resource-exhausted', 'יש כרגע עומס. נסו שוב בעוד רגע', { reason: 'busy' });
}

// ---- מגבלה פשוטה לכל מבקר + תקרה כללית, בטרנזקציה אחת (משמש את tableSet; 3.7 יכול להשתמש) ----
// opts: { site: 'table_set', docId, kind, limitKey, def, max, message(limit) }
// המסמך של המבקר: ai_usage/<docId> = { kind, windowStart, count, updatedAt } – חלון של שעה שמתחיל בבקשה הראשונה (בדיוק כמו קודם).
async function takeVisitorSlot(db, nowMs, opts) {
  const ref = db.doc('ai_usage/' + opts.docId);
  const sRef = siteRef(db, opts.site);
  try {
    await db.runTransaction(async (tx) => {
      const [m, c, s] = await Promise.all([tx.get(db.doc('settings/manager')), tx.get(ref), tx.get(sRef)]);
      const n = m.exists ? m.get(opts.limitKey) : null;
      const limit = Number.isInteger(n) && n >= 1 && n <= (opts.max || 10000) ? n : opts.def;
      const start = c.exists && Number.isFinite(c.get('windowStart')) ? c.get('windowStart') : 0;
      const open = nowMs - start < HOUR_MS;
      const count = open && Number.isInteger(c.get('count')) ? c.get('count') : 0;
      if (count >= limit) throw new HttpsError('resource-exhausted', opts.message(limit), { reason: 'rate-limited', limit });
      siteTakeTx(tx, sRef, opts.site, siteStateOf(s, nowMs), siteLimitOf(m, opts.site), nowMs);
      tx.set(ref, { kind: opts.kind, windowStart: open ? start : nowMs, count: count + 1, updatedAt: new Date(nowMs).toISOString() });
    });
  } catch (e) {
    throw busyOnConflict(e);
  }
}

module.exports = {
  HOUR_MS, SITE_DEFAULTS, requestIp, lastForwardedIp, visitorKey, hashOf,
  hourStartOf, siteRef, siteLimitOf, siteStateOf, siteTakeTx, siteBusyError, minutesLeft, busyOnConflict, takeVisitorSlot,
};
