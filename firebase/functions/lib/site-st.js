'use strict';
// גשר סטטוס: האפליקציה → אתר החנות (8.12.2026, יישור האתר – שלב א7; חוזה א0 סעיף 5). חישוב טהור – בלי require ובלי מסד,
// כדי שגם בדיקות שרת האתר (firebase/site/tests/113-app-status.js) ירוצו על אותו קוד בדיוק.
//
// הרעיון: האפליקציה לא כותבת למסמכי ההזמנה של האתר. היא כותבת "מצב רצוי" אחד לכל הזמנה – site:/b/{bizId}/app_status/{orderId} –
// וקוד שרת האתר (firebase/site/functions/lib/appStatus.js, טריגר siteAppStatus) מביא את ההזמנה באתר למצב הזה דרך טבלת המעברים,
// מנגנון החיוב, החשבונית והמיילים של האתר. כך כל דילוג, חזרה, הפעלה כפולה או סדר הפוך של אירועים מגיעים לאותה תוצאה.
//
// app_status/{orderId} = { oid, ord, st, q, due, why?, v, at, poke?, res? }
//   st  – 'packing' (בטיפול) | 'ready' (סיום ליקוט: pk.st 'ok') | 'out' (יצא) | 'done' (הושלם) | 'cancel' (בוטלה – מנהל)
//         עולה בלבד (packing < ready < out < done). 'cancel' – סופי. "בטיפול" ← "חדשה" באפליקציה לא מחזיר את האתר אחורה.
//   q   – { <itemId באתר>: כמות } לכל שורת מוצר (שדה sid בשורה, נכתב בגשר א6). שורה שירדה בחוסר – לא מופיעה (= 0 באתר).
//   due – הסכום באפליקציה באגורות (= מה שהלקוח משלם בכרטיס אחרי החוסרים). האתר מחשב את הסכום מחדש מהשורות שלו ומשווה.
//   q ו-due "ננעלים" ברגע שהמצב הגיע ל-'ready' ומעלה: החיוב באתר נעשה פעם אחת, מהם (ובאפליקציה אי אפשר לשנות פריטים אחרי סיום הליקוט).
//   why – סיבת הביטול באפליקציה (בביטול בלבד). v – מונה שינויים. poke – "נסה שוב" (משנה רק אותו, כדי שהאתר ינסה שוב).
//   res – התוצאה שהאתר כותב (רק האתר): { ok, at, did, err?, he? }. כתיבה של res בלבד לא מפעילה שוב את הטריגר (sigOf).

const RANK = { packing: 1, ready: 2, out: 3, done: 4 };
const UNLOCK = ['shipping-fee-missing']; // החלטה 12
const STS = ['packing', 'ready', 'out', 'done', 'cancel'];
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const agOf = (v) => (isNum(v) ? Math.round(v * 100) : 0);
const SID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const OID_RE = /^[A-Za-z0-9_-]{7,39}$/;

// המצב הרצוי מתוך ord (הזמנה מהאתר בלבד). null = אין מה לשלוח (הזמנה רגילה / "חדשה").
function want(d) {
  if (!d || d.src !== 'site' || !d.site || typeof d.site.id !== 'string' || !OID_RE.test(d.site.id)) return null;
  const s = d.status;
  let st = null;
  if (s === 'cancel') st = 'cancel';
  else if (s === 'done') st = 'done';
  else if (s === 'out') st = 'out';
  else if ((s === 'new' || s === 'work') && d.pk && d.pk.st === 'ok') st = 'ready'; // סיום ליקוט: הכול במלאי, או שהלקוח אישר את השינויים
  else if (s === 'work') st = 'packing';
  if (!st) return null;
  const q = {};
  let miss = 0;
  for (const it of Array.isArray(d.items) ? d.items : []) {
    if (!it || it.adj) continue;
    if (typeof it.sid !== 'string' || !SID_RE.test(it.sid)) { miss++; continue; }
    q[it.sid] = (q[it.sid] || 0) + (isNum(it.qty) ? it.qty : 0);
  }
  const w = { st, q, due: agOf(d.total) };
  if (miss) w.miss = miss; // שורת מוצר בלי sid (לא אמור לקרות) – האתר ידחה (no-map) ולא יחייב
  if (st === 'cancel') w.why = String((d.cancel && d.cancel.reason) || '').slice(0, 200);
  return w;
}

const sameQ = (a, b) => JSON.stringify(Object.keys(a || {}).sort().map((k) => [k, a[k]])) === JSON.stringify(Object.keys(b || {}).sort().map((k) => [k, b[k]]));

// מה לכתוב ל-app_status, לפי מה שכבר שם (prev) והמצב הרצוי (w). null = אין שינוי (אידמפוטנטי: הפעלה כפולה לא כותבת)
function next(prev, w) {
  if (!w) return null;
  const p = prev && STS.includes(prev.st) ? prev : null;
  if (p && p.st === 'cancel') return null; // ביטול – סופי
  const v = ((p && Number.isInteger(p.v) ? p.v : 0) + 1);
  if (w.st === 'cancel') {
    const o = { st: 'cancel', q: p ? p.q || {} : w.q, due: p && Number.isInteger(p.due) ? p.due : w.due, why: w.why || '', v };
    if (w.miss && !p) o.miss = w.miss;
    return o;
  }
  const st = p && RANK[p.st] >= RANK[w.st] ? p.st : w.st;
  // הסכום נשלח לחיוב – לא משתנה יותר. החלטה 12: חוץ ממצב שבו האתר עצר לפני החיוב כי לא נקבע מחיר משלוח (shipping-fee-missing –
  // נזרק רק כשעוד לא חויב כלום): אחרי שמנהל האתר קבע מחיר, ord מתעדכן (site-ord.js siteShip) והסכום החדש נשלח
  const lock = p && RANK[p.st] >= RANK.ready && !(p.res && p.res.ok === false && UNLOCK.includes(p.res.err));
  const q = lock ? p.q || {} : w.q;
  const due = lock && Number.isInteger(p.due) ? p.due : w.due;
  const miss = lock ? p.miss || 0 : w.miss || 0;
  if (p && p.st === st && p.due === due && sameQ(p.q, q) && (p.miss || 0) === miss) return null;
  const o = { st, q, due, v };
  if (miss) o.miss = miss;
  return o;
}

// החתימה של הבקשה (בלי res ו-at) – שרת האתר מתעלם מכתיבה שלא שינתה אותה (כתיבת התוצאה שלו עצמו)
function sigOf(x) {
  if (!x) return '';
  return JSON.stringify([x.st || '', Object.keys(x.q || {}).sort().map((k) => [k, x.q[k]]), x.due == null ? null : x.due, x.why || '', x.v || 0, x.poke || 0, x.miss || 0]);
}

module.exports = { want, next, sigOf, RANK, STS, OID_RE };
