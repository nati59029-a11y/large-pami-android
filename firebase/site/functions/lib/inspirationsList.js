'use strict';
// שלב 3.3: רשימת ההשראות שמוצגות היום, לדף "שולחנות מוכנים" באתר (גולש ולקוח).
// למה פונקציה ולא קריאה ישירה מהדפדפן: כלל Firestore של inspirations מתיר קריאה של מסמך אחד בתנאי תאריכים, אבל אי אפשר
// להוכיח בשאילתה שכל התוצאות בתוקף (השוואה ל-request.time), ולכן Firestore חוסם רשימה לגולש. הפונקציה בודקת את אותו תנאי
// (tableSet.inspirationShown) ומחזירה רק שדות שמותר לגולש לראות. מסמך ההשראה עצמו נקרא באתר ישירות, לפי הכללים.
//
// קלט: {} (שדה אחר נדחה). פלט: { inspirations: [{ id, name, eventTypeId, isHoliday, showFrom, showUntil, baseGuests, isDemo, cover, itemCount }] }
//   cover = הנתיב של הצילום הראשון בסדרה "מהצד". השראה בלי צילום כזה לא מוצגת ברשימה.
// עלות: עד MAX_DOCS קריאות בבקשה, ותשובה נשמרת בזיכרון של המופע CACHE_MS (הנחה, כדי שגולש לא יגרום קריאות בכל טעינה).
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { _util: U } = require('./catalogApi');
const { inspirationShown } = require('./tableSet');

const MAX_DOCS = 200;
const MAX_OUT = 100;
const CACHE_MS = 60 * 1000;
let cache = null;

const iso = (t) => (t && typeof t.toMillis === 'function' ? new Date(t.toMillis()).toISOString() : null);

function viewOf(id, d) {
  const cover = Array.isArray(d.frames && d.frames.side) ? d.frames.side.find((x) => typeof x === 'string') : null;
  if (!cover) return null;
  return {
    id, name: String(d.name || ''), eventTypeId: typeof d.eventTypeId === 'string' ? d.eventTypeId : null,
    isHoliday: d.isHoliday === true, showFrom: iso(d.showFrom), showUntil: iso(d.showUntil),
    baseGuests: Number.isInteger(d.baseGuests) ? d.baseGuests : null, isDemo: d.isDemo === true, cover,
    itemCount: Array.isArray(d.items) ? d.items.length : 0,
  };
}

async function listInspirations(request, nowMs = Date.now()) {
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  if (cache && nowMs - cache.at < CACHE_MS && cache.at <= nowMs) return cache.value;
  const snap = await getFirestore().collection('inspirations').where('active', '==', true).limit(MAX_DOCS).get();
  const list = [];
  for (const s of snap.docs) {
    const d = s.data();
    if (!inspirationShown(d, nowMs)) continue;
    const v = viewOf(s.id, d);
    if (v) list.push(v);
  }
  list.sort((a, b) => a.name.localeCompare(b.name, 'he') || a.id.localeCompare(b.id));
  const value = { inspirations: list.slice(0, MAX_OUT) };
  cache = { at: nowMs, value };
  return value;
}
const resetCache = () => { cache = null; };

module.exports = { listInspirations, viewOf, resetCache, MAX_DOCS, MAX_OUT, CACHE_MS };
