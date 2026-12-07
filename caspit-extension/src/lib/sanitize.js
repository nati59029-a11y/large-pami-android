// תוסף כספית – ניקוי דוח ההיכרות לפני שהוא יוצא מהמחשב (טהור).
// הדוח אמור להכיל רק מבנה: נתיבים עם מצייני מקום, שמות שדות, שמות כותרות, טקסט כפתורים.
// הניקוי הוא שכבת הגנה שנייה: מוחק ערכים של מפתחות רגישים (cookie/authorization/token/password…),
// ומחליף בטקסט: JWT, מחרוזות ארוכות שנראות כמו מפתח, כתובות מייל, טלפונים, ומספרים של 5 ספרות ומעלה (ת"ז, חשבון, כרטיס).
// גודל מרבי: 1MB – אם גדול יותר, מקצרים את הרשימות הארוכות ומסמנים truncated.
(function (root) {
'use strict';
const MAX_BYTES = 1024 * 1024;
const SECRET_KEY = /cookie|authori[sz]|token|passw|secret|session|bearer|api[-_]?key|signature|credential|csrf|xsrf|otp|^pin$|^sid$/i;
const NUM_OK = /^(st|status|sz|size|n|len|count|cnt|i|ms|v|ver|w|h|rows|cols|hi|nth|at|total)$/i;
const STR_MAX = 200;
function scrub(s) {
  let t = String(s);
  t = t.replace(/\bBearer\s+\S+/gi, 'Bearer [x]');
  t = t.replace(/eyJ[\w-]{5,}\.[\w-]{5,}\.?[\w-]*/g, '[tok]');
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
  t = t.replace(/(\+?972[\s-]?|\b0)(\d[\s-]?){8,9}\b/g, '[phone]');
  t = t.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]');
  t = t.replace(/[A-Za-z0-9+/_-]{24,}={0,2}/g, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) ? '[tok]' : m));
  t = t.replace(/\d[\d\s-]{3,}\d/g, (m) => (m.replace(/\D/g, '').length >= 5 ? '[n]' : m));
  t = t.replace(/(^|[?&;])([^=&;]{1,40})=([^&;#]*)/g, (m, a, k, v) => (SECRET_KEY.test(k) && v && !/^\{\w+\}$/.test(v) ? `${a}${k}=[x]` : m));
  return t.length > STR_MAX ? t.slice(0, STR_MAX) + '…' : t;
}
function sanitize(v, key, depth) {
  const d = depth || 0;
  if (d > 12) return null;
  if (key && SECRET_KEY.test(key)) return v == null ? v : '[x]';
  if (v == null || typeof v === 'boolean') return v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return null;
    if (key && NUM_OK.test(key)) return v;
    return Math.abs(v) >= 10000 ? '[n]' : v;
  }
  if (typeof v === 'string') return scrub(v);
  if (Array.isArray(v)) return v.slice(0, 2000).map((x) => sanitize(x, null, d + 1));
  if (typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).slice(0, 300)) {
      const sk = scrub(k).slice(0, 60);
      o[sk] = sanitize(v[k], k, d + 1);
    }
    return o;
  }
  return null;
}
const size = (o) => new TextEncoder().encode(JSON.stringify(o)).length;
// מקצר את הרשימה הארוכה ביותר שוב ושוב עד שהדוח קטן מ-max
function limit(rep, max) {
  const M = max || MAX_BYTES;
  let o = JSON.parse(JSON.stringify(rep));
  for (let g = 0; g < 200 && size(o) > M; g++) {
    let best = null;
    const walk = (x) => {
      if (Array.isArray(x)) { if (!best || x.length > best.length) best = x; x.forEach(walk); } else if (x && typeof x === 'object') Object.values(x).forEach(walk);
    };
    walk(o);
    if (!best || best.length < 2) { o = { truncated: true, note: 'report too large' }; break; }
    best.splice(Math.ceil(best.length / 2));
    o.truncated = true;
  }
  return o;
}
const clean = (rep, max) => limit(sanitize(rep), max);
// ---------- קובץ שעות עובד מההיכרות (0.1.10, זרימה empHours; 0.1.11 – גם קובצי לקוחות הקפה וכותרות טבלה בדפי priv) ----------
// שורת הכותרות עלולה להכיל שם עובד, ולכן נשלחת רק דרך רשימה לבנה: תא שכל המילים בו מוכרות (תאריך, כניסה, יציאה, שעות, 125%…)
// נשלח כמו שהוא; כל תא אחר → '?'. מהשורות הראשונות (עד 5) – רק סוג לכל תא (num / time / date / empty / text), בלי ערכים.
const HDR_WORDS = new Set(('תאריך תאריכים יום ימים כניסה כניסות יציאה יציאות שעה שעות שעת רגילות רגיל נוספות נוספת סה"כ סהכ סך הכל כולל ' +
  'הפסקה הפסקות זמן הערות הערה סניף סניפים חנות שם העובד עובד עובדים כרטיס מספר מס\' מס חודש שבוע תעריף שכר עלות משמרת משמרות סוג סטטוס ' +
  'פעולות מקור ידני ידנית ממוצע היעדרות חופש חופשה מחלה אישור מאושר דקות בפועל תקן חוסר עודף שבת חג ערב מחלקה תפקיד נוכחות דיווח ' +
  'התחלה סיום מ עד של ו את ל ב ' +
  // 0.1.11 – לקוחות הקפה ומסמכים (כותרות צפויות: שם לקוח, ח.פ/ע.מ, טלפון, כתובת, יתרה, מספר/סוג מסמך, סכום, מע"מ, קופה, מספר לקוח…)
  'לקוח לקוחות הקפה עסקי עסקיים פרטי פרטיים ח פ ע ז ת ח"פ ע"מ ת"ז עוסק מורשה פטור חברה ח.פ ע.מ טלפון טלפונים טל\' נייד פקס כתובת עיר ישוב רחוב מיקוד ' +
  'דוא"ל מייל אימייל איש קשר יתרה יתרת חוב חובה זכות זכאי אשראי מסגרת תנאי תשלום תשלומים שוטף פירעון מסמך מסמכים חשבונית חשבוניות מס מרכזת מרכזות ' +
  'קבלה קבלות תעודה תעודת תעודות משלוח זיכוי סכום סכומים מע"מ מעמ לפני אחרי קופה קופות קופאי מזהה קוד פריט פריטים כמות מחיר יחידה הנחה ברקוד תיאור ' +
  'שורה שורות פתוח פתוחה פתוחים סגור שולם לא כן אחרון אחרונה קנייה קניות רכישה רכישות מכירה מכירות תקופה שנה חודשי חודשית חיוב אסמכתא ערך מטבע ש"ח ₪ ' +
  'מזומן אמצעי הפקה הנפקה מקורי קבוצה קבוצת הערה סיכום ריכוז פירוט דוח מצב פעיל נטו ברוטו רשימה ' +
  // 0.1.12 – מבצעים ואמצעי תשלום (כותרות צפויות: שם מבצע, מתאריך, סוג מבצע, מחיר מבצע; מזומן, אשראי, הקפה, צ'ק, תקבולים, קופאי…)
  'מבצע מבצעים הטבה הטבות מועדון חבר חברי נקודות תוקף אחוז קנה קבל מינימום מקסימום מוצר מוצרים ' +
  'אשראי צ\'ק צק שיק המחאה המחאות תקבול תקבולים העברה העברות בנקאית ביט פייבוקס שובר שוברים תו תווים קופאים ויזה החזר החזרים ביטולים עסקאות עסקה ' +
  // 0.1.13 – מסמכי הקפה (מספר / סוג / תאריך מסמך, שולם, מספר חשבונית, תאריך פירעון…)
  'שולמה שולמו תשלום ששולם נותר לתשלום יתרה פירעון פרעון פתקית פתקיות').split(' '));
const HDR_PCT = /^\d{2,3}(?:\.\d)?%$/;
// תא כותרת → אותו תא (מנורמל) אם כל המילים בו מוכרות (גם עם ו/ה/ב/ל/מ בתחילת מילה), אחרת '?'
function hdrCell(v) {
  const t = String(v == null ? '' : v).replace(/[\u200e\u200f\ufeff]/g, '').replace(/[”“״]/g, '"').replace(/[׳`’]/g, "'").replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (t.length > 40) return '?';
  const words = t.split(/[\s()\-–/.,:]+/).filter(Boolean);
  if (!words.length) return '?';
  const known = (w) => HDR_WORDS.has(w) || HDR_PCT.test(w) || (/^[והבלמש]/.test(w) && w.length > 2 && HDR_WORDS.has(w.slice(1)));
  return words.every(known) ? t : '?';
}
const hdrSafe = (row) => (Array.isArray(row) ? row.slice(0, 40).map(hdrCell) : null);
// 0.1.12 (מבצעים / אמצעי תשלום): כמו hdrSafe, ובנוסף תא עם ספרה או ₪ → '?' תמיד (גם אם המילים מוכרות, למשל "125%" או "מזומן 1,234")
const hdrStrict = (row) => (Array.isArray(row) ? row.slice(0, 40).map((v) => (/[\d₪]/.test(String(v == null ? '' : v)) ? '?' : hdrCell(v))) : null);
function cellKind(v) {
  if (v == null) return 'empty';
  if (typeof v === 'number') return Number.isFinite(v) ? 'num' : 'text';
  if (v instanceof Date) return 'date';
  const t = String(v).trim();
  if (!t) return 'empty';
  if (/^\d{1,3}:\d{2}(:\d{2})?$/.test(t)) return 'time';
  // 0.1.11: סכום כמו 1234.50 הוא מספר ולא תאריך – תאריך = יום/חודש(/שנה) או שנה-חודש-יום
  if (/^(?:\d{1,2}[./-]\d{1,2}(?:[./-]\d{2,4})?|\d{4}[./-]\d{1,2}[./-]\d{1,2})(?:[ T]\d{1,2}:\d{2}(:\d{2})?)?$/.test(t)) return 'date';
  if (/^-?\d+(?:[.,]\d+)?%?$/.test(t)) return 'num';
  return 'text';
}
// rows (מ-readRows) → { hi, hdr, kinds }: hi = השורה עם הכי הרבה תאים מוכרים (לפחות 2) מבין 10 הראשונות, אחרת -1 (hdr = null)
function fileShape(rows, n) {
  const R = Array.isArray(rows) ? rows : [];
  let hi = -1, best = 1;
  for (let i = 0; i < Math.min(10, R.length); i++) {
    const h = hdrSafe(R[i]) || [];
    const k = h.filter((x) => x && x !== '?').length;
    if (k > best) { best = k; hi = i; }
  }
  return { hi, hdr: hi >= 0 ? hdrSafe(R[hi]) : null, kinds: R.slice(0, n || 5).map((r) => (Array.isArray(r) ? r.slice(0, 40).map(cellKind) : [])) };
}
// קובץ יצוא של מבצעים / אמצעי תשלום (0.1.12): שורת הכותרות – השורה הראשונה מבין 10 עם לפחות 2 תאים ושכל התאים בה טקסט (לא מספר / תאריך / שעה).
// כל תא עובר את הרשימה הלבנה (hdrStrict: תא לא מוכר, או עם ספרה / ₪ → '?') – כך שורת נתונים שנבחרה בטעות לא מדליפה. מהשורות (עד n) – רק סוג התא
function hdrRaw(rows, n) {
  const R = Array.isArray(rows) ? rows : [];
  let hi = -1;
  for (let i = 0; i < Math.min(10, R.length) && hi < 0; i++) {
    const r = Array.isArray(R[i]) ? R[i] : [], k = r.map(cellKind), full = k.filter((x) => x !== 'empty').length;
    if (full >= 2 && k.every((x) => x === 'text' || x === 'empty')) hi = i;
  }
  return { hi, hdr: hi >= 0 ? hdrStrict(R[hi]) : null, kinds: R.slice(0, n || 5).map((r) => (Array.isArray(r) ? r.slice(0, 40).map(cellKind) : [])) };
}
// רשימת בחירה קצרה בדף היכרות (0.1.13, דוחות אמצעי תשלום / מסמכי הקפה): רק כשהתווית מוכרת (כל המילים ברשימה הלבנה, למשל "סוג דוח", "קופה",
// "סניף", "אמצעי תשלום") ואינה של אנשים / לקוחות (לקוח, עובד, קופאי, משתמש, ספק, שם…). כל אפשרות: שם סניף מ-names, או כל המילים מוכרות
// (עד 3 ספרות, למשל "קופה 2"); אחרת '?'. → { lbl, opts } או null (הרשימה לא נכנסת לדוח בכלל)
const LIST_EXTRA = new Set(['כל', 'הכל', 'בחר', 'ללא', 'אחר', 'אחרים', 'מפורט', 'מרוכז', 'יומי', 'שבועי', 'לפי', 'פילוח', 'תצוגה', 'הצג', 'בלבד', 'רק']);
const LIST_PERSON = /לקוח|עובד|קופאי|משתמש|מוכר|סוכן|ספק|איש|חבר|שם|מנהל|נציג|לקוחות/;
function listWords(t) {
  const words = t.split(/[\s()\-–/.,:]+/).filter(Boolean);
  const ok = (w) => HDR_WORDS.has(w) || LIST_EXTRA.has(w) || (/^[והבלמש]/.test(w) && w.length > 2 && (HDR_WORDS.has(w.slice(1)) || LIST_EXTRA.has(w.slice(1))));
  return words.length > 0 && words.every(ok);
}
function listSafe(lbl, opts, names) {
  const n = (v) => String(v == null ? '' : v).replace(/[\u200e\u200f\ufeff]/g, '').replace(/[”“״]/g, '"').replace(/[׳`’]/g, "'").replace(/\s+/g, ' ').trim();
  const L = n(lbl);
  if (!L || L.length > 30 || /\d/.test(L) || LIST_PERSON.test(L) || !listWords(L)) return null;
  const N = (names || []).map(n);
  const one = (o) => {
    const t = n(o);
    if (!t) return '';
    const br = N.find((x) => x && t.includes(x));
    if (br) return br;
    if (t.length > 30 || LIST_PERSON.test(t) || (t.match(/\d/g) || []).length > 3) return '?';
    const w = t.replace(/\d+/g, ' ').trim();
    return !w || listWords(w) ? t : '?';
  };
  return { lbl: L, opts: (Array.isArray(opts) ? opts : []).slice(0, 30).map(one) };
}
// ---------- טופסי מבצע (0.1.28, היכרות בלבד) ----------
// טקסט מהטופס (תווית, כותרת, כפתור, placeholder, תווית של רדיו): יוצא כמו שהוא רק אם כל המילים מוכרות – הרשימה הלבנה של הכותרות + מילות מבצע;
// עד 3 ספרות בסך הכול, בלי ₪ ובלי מספר עשרוני (מחיר). אחרת '?'. אף פעם לא ערך של שדה (יוצא רק filled / fmt)
const PROMO_WORDS = new Set(('הוספת הוסף הוספה עריכת עריכה ערוך חדש חדשה פרטי פרטים כללי כלליות הגדרות הגדרה תנאי תנאים זמנים זמינות ימים ' +
  'מוצר מוצרים פריט פריטים קטגוריה קטגוריות ספק ספקים מחלקה מחלקות מותג מותגים קנה קבל קבלת השני השלישי הזול הזולה הזולים היקר בחר בחירה בחירת ' +
  'שם תיאור קוד שמור שמירה ביטול בטל סגור חזור חזרה מחק מחיקה העתק שכפל שכפול הפעל הפעלה השבת השבתה פעיל פעילה מושבת סוגי ' +
  'הנחה הנחת בשקלים שקלים שקל באחוזים אחוזים קבוע קבועה כמות כמויות במחיר מחיר מחירים לצרכן משעה ימי ראשון שני שלישי רביעי חמישי שישי ' +
  'כל הכל חנויות מועדון חברי לקוחות רק ללא עם או גם בכל על פי כפולות כפולה מקסימום מינימום מינימלי מקסימלי מקסימלית מינימלית קנייה עסקה ' +
  'נוסף נוספים נוספת הדפסה הדפס שלט שלטים מדבקה מדבקות עדיפות סדר תמונה חיפוש חפש הקלד לחיפוש יחידות יחידה ליחידה לק"ג ק"ג משקל ' +
  'נבחר נבחרים נבחרת כמה זמן מוגבל מוגבלת לא מוגבל הגבלה הגבלת תקופת תקופה כולל כוללת מע"מ שקלי אחוזי x y n').split(' '));
const PROMO_PERSON = /לקוח|עובד|קופאי|משתמש|מוכר|סוכן|איש|חבר|מועדון|מנהל|נציג|טלפון|נייד|כתובת|דוא"ל|מייל/;
const PROMO_ITEMS = /מוצר|פריט|ברקוד|מק"ט/;
const pNorm = (v) => String(v == null ? '' : v).replace(/[‎‏﻿]/g, '').replace(/[”“״]/g, '"').replace(/[׳`’]/g, "'").replace(/\s+/g, ' ').trim();
// מילים בלבד: כל מילה ברשימה הלבנה (גם עם תחילית ו/ה/ב/ל/מ/ש). בלי ספרות בכלל
function promoWords(t) {
  if (!t || t.length > 40 || /\d/.test(t)) return false;
  const words = t.split(/[\s()\-–/.,:+*!?]+/).filter(Boolean);
  const kn = (w) => HDR_WORDS.has(w) || LIST_EXTRA.has(w) || PROMO_WORDS.has(w.toLowerCase());
  const ok = (w) => kn(w) || (/^[והבלמש]/.test(w) && w.length > 2 && kn(w.slice(1))) || (/^ה[בל]/.test(w) && w.length > 3 && kn(w.slice(2)));
  return words.length > 0 && words.every(ok);
}
// 0.1.28 (תיקון בודק 1): טקסט חופשי מהטופס (תווית, כותרת, כפתור, placeholder) – כל ספרה, %, ₪ או "שקל" → '?' (שם מבצע / סכום / אחוז); אחרת רק מילים מהרשימה הלבנה
const PROMO_NUM = /[\d%₪]|שקל/;
function promoText(v) {
  const t = pNorm(v);
  if (!t) return '';
  return !PROMO_NUM.test(t) && promoWords(t) ? t : '?';
}
// כותרת בטופס העריכה: רק רצף המילים המבניות שבתחילתה (עריכת / מבצע / פרטי / תנאי…); מה שאחריהן (למשל שם המבצע) → '?'
const PROMO_HEAD = new Set(('עריכת עריכה ערוך הוספת הוסף מבצע מבצעים פרטי פרטים כללי כלליות הגדרות הגדרה תנאי תנאים זמנים זמינות ימים שעות תוקף ' +
  'מוצרים מוצר פריטים פריט הטבה הטבות סניפים סניף סוג קטגוריות מחלקות').split(' '));
function promoHead(v, edit) {
  const t = pNorm(v);
  if (!t) return '';
  if (!edit) return promoText(t);
  const words = t.split(/\s+/), keep = [];
  const st = (w) => PROMO_HEAD.has(w) || (/^[הבלו]/.test(w) && w.length > 2 && PROMO_HEAD.has(w.slice(1))) || (/^ה[בל]|^ב[ה]/.test(w) && w.length > 3 && PROMO_HEAD.has(w.slice(2)));
  for (const w of words) { const x = w.replace(/^[(\-–:]+|[)\-–:,.]+$/g, ''); if (!x || !st(x)) break; keep.push(x); }
  if (!keep.length) return '?';
  return keep.join(' ') + (keep.length < words.filter((w) => w.replace(/[\-–:]/g, '')).length ? ' ?' : '');
}
// צורה בלבד (placeholder שלא עבר את הרשימה הלבנה): ספרה → 9, מילה עברית → א, מילה לועזית → a (חוץ מ-dd / mm / yyyy / hh)
const promoShape = (v) => pNorm(v).replace(/\d/g, '9').replace(/[א-ת"']+/g, 'א').replace(/[A-Za-z]+/g, (m) => (/^(dd|mm|yy|yyyy|hh)$/i.test(m) ? m.toLowerCase() : 'a')).slice(0, 40);
// 0.1.28 (תיקון בודק 2): אפשרויות יוצאות רק לרשימה שהתווית שלה היא סוג מבצע / הנחה / הטבה / ימים (רשימה לבנה חיובית),
// וכל אפשרות – רק מילים מהרשימה הלבנה בלי ספרות; עם ספרה → צורה בלבד (9, א); אחרת '?'. כל רשימה אחרת – רק מספר האפשרויות
const PROMO_OPT_LBL = /^(סוג|סוגי|אופן|שיטת)( ה?(מבצע|מבצעים|הנחה|ההנחה|הטבה|ההטבה|מחיר|חישוב))?$|^ימים( בשבוע)?$|^ימי ה?(מבצע|שבוע)$/;
const promoOpt = (v) => { const t = pNorm(v); return !t ? '' : /[\d%₪]/.test(t) ? promoShape(t) : promoWords(t) ? t.slice(0, 40) : '?'; };
// ---------- 0.1.29 (החלטת בעל העסק 6.12, "כמה שיותר פרטים"): טקסט גולמי מהטופס, בלי הרשימה הלבנה ----------
// תוויות, כותרות, placeholder, עזרה, title, כפתורים, אפשרויות – עד 80 תווים, דרך הניקוי הכללי (scrub: רצף של 5 ספרות ומעלה → [n], טלפון, מייל, מפתח)
const promoRaw = (v) => { const t = pNorm(v); return t ? scrub(t).slice(0, 80) : ''; };
// רשימה שהתווית / ההקשר שלה מזכירים לקוח / חבר / מועדון / טלפון (וכל מילה של אנשים) – רק מספר האפשרויות. שמות מוצרים – מותר
const PROMO_CUST = /לקוח|חבר|מועדון|טלפון|נייד/;
const PROMO_NUMV = /^-?\d{1,6}([.,]\d{1,4})?$/;
// שדה מהטופס (promoForm ב-selectors.js) → רק צורה: תווית דרך הרשימה הלבנה, סוג, חובה, גלוי, יש ערך, תבנית תאריך; אפשרויות – לפי התנאים, אחרת רק המספר.
// 0.1.29: o.raw – טקסטים גולמיים (promoRaw) + הקשר (grp / near / help / title / ptxt), סדר (ord), name / id, min / max / step, ברירת מחדל מספרית (def – רק בהוספה).
// o.edit (טופס העריכה): בלי def; כותרת קבוצה / כותרת קרובה – רק המילים המבניות שבתחילתה (promoHead), כי עלולה להכיל את שם המבצע. ערכים – אף פעם לא
function promoField(f, opt) {
  const x = f || {};
  if (opt && opt.raw) return promoFieldRaw(x, !!opt.edit);
  const o = { lbl: promoText(x.lbl), kind: String(x.kind || '?').slice(0, 20), req: !!x.req, vis: !!x.vis };
  // תיקון בודק 3: בתיבת סימון / רדיו "יש ערך" = מה שמסומן (ערך נוכחי) – לא יוצא
  if (typeof x.filled === 'boolean' && o.kind !== 'checkbox' && o.kind !== 'radio') o.filled = x.filled;
  for (const k of ['type', 'dp', 'group']) if (x[k]) o[k] = String(x[k]).replace(/\d{3,}/g, '{n}').slice(0, 30);
  if (x.fmt && /^(dd|mm|yy|yyyy)([./-](dd|mm|yy|yyyy)){2}( HH:MM)?$/.test(String(x.fmt))) o.fmt = String(x.fmt);
  for (const k of ['multi', 'search', 'async', 'opened', 'closed', 'ro', 'dis', 'inData']) if (x[k]) o[k] = true;
  if (x.ph) { const p = promoText(x.ph); if (p && p !== '?') o.ph = p; else o.phShape = promoShape(x.ph); }
  if (typeof x.n === 'number') {
    o.n = x.n;
    const lbl = pNorm(x.lbl).replace(/\*/g, '').trim();
    if (Array.isArray(x.opts) && PROMO_OPT_LBL.test(lbl) && !PROMO_PERSON.test(lbl) && !PROMO_ITEMS.test(lbl) && !x.async) o.opts = x.opts.slice(0, 30).map(promoOpt);
  }
  return o;
}
function promoFieldRaw(x, edit) {
  const R = promoRaw, H = (t) => (edit ? promoHead(t, true) : R(t));
  const o = { lbl: R(String(x.lbl || '').replace(/\*/g, '')), kind: String(x.kind || '?').slice(0, 20), req: !!x.req, vis: !!x.vis };
  if (typeof x.ord === 'number') o.ord = x.ord;
  if (typeof x.filled === 'boolean' && o.kind !== 'checkbox' && o.kind !== 'radio') o.filled = x.filled;
  for (const k of ['type', 'dp', 'group', 'name', 'id']) if (x[k]) o[k] = String(x[k]).replace(/\d{3,}/g, '{n}').slice(0, 40);
  if (x.fmt && /^(dd|mm|yy|yyyy)([./-](dd|mm|yy|yyyy)){2}( HH:MM)?$/.test(String(x.fmt))) o.fmt = String(x.fmt);
  for (const k of ['multi', 'search', 'async', 'opened', 'closed', 'ro', 'dis', 'inData']) if (x[k]) o[k] = true;
  // תיקון בודק 0.1.29 (סבב 1, הערות): בעריכה – בלי title / עזרה, וכותרת קרובה רק אם היא כותרת (promoHead); עלולות להציג את הערך
  for (const k of edit ? ['ph', 'ptxt'] : ['ph', 'help', 'title', 'ptxt']) if (x[k]) { const t = R(x[k]); if (t) o[k] = t; }
  if (x.grp) { const t = H(x.grp); if (t) o.grp = t; }
  if (x.near && (!edit || x.nearH)) { const t = x.nearH ? H(x.near) : R(x.near); if (t) o.near = t; }
  for (const k of ['min', 'max', 'step']) if (x[k] != null && /^(-?\d{1,9}([.,]\d{1,6})?|any)$/.test(String(x[k]))) o[k] = String(x[k]);
  if (!edit && x.def != null && PROMO_NUMV.test(String(x.def))) o.def = String(x.def);
  if (typeof x.n === 'number') {
    o.n = x.n;
    const ctx = [x.lbl, x.ph, x.grp, x.near, x.title, x.help, x.ptxt].map(pNorm).join(' ');
    if (Array.isArray(x.opts) && x.opts.length && !x.person && !PROMO_CUST.test(ctx) && !PROMO_PERSON.test(ctx)) o.opts = x.opts.slice(0, 40).map(R);
    else if (Array.isArray(x.opts) && x.opts.length) o.optsHidden = 'person';
  }
  return o;
}
// כפתור בלי מילים, לשונית, מועמד לעריכה, רשימת המבצעים – טקסטים גולמיים (promoRaw), class בלי ספרות
const promoIcon = (b) => { const x = b || {}, o = {}; for (const k of ['t', 'title', 'aria', 'col']) if (x[k]) o[k] = promoRaw(x[k]); for (const k of ['icon', 'cls', 'tag']) if (x[k]) o[k] = String(x[k]).replace(/\d/g, '').slice(0, 60); for (const k of ['sig', 'bad', 'kind', 'on']) if (x[k]) o[k] = typeof x[k] === 'boolean' ? true : String(x[k]).slice(0, 12); return o; };
// בטופס העריכה: בלי class של מצב (active / checked / btn-primary מול btn-default / סמל מסומן) – המצב הנוכחי של המבצע
const STATE_T = /^(active|checked|selected|on|off|disabled|focus|focused|hover|open|opened|in|show|collapsed|pressed|current|enabled|is-[\w-]+|has-[\w-]+|btn-(primary|default|secondary|success|info|warning|danger|light|dark|link|outline-[\w-]+)|fa-toggle-[\w-]+|fa-(check|check-square|check-square-o|check-circle|check-circle-o|square|square-o|circle|circle-o|dot-circle|dot-circle-o|times|times-circle|ban)|glyphicon-(check|unchecked|ok|remove|ok-circle|remove-circle))$/i;
const promoIconEdit = (b) => { const o = promoIcon(b); for (const k of ['icon', 'cls']) if (o[k] != null) { const t = o[k].split(/\s+/).filter((w) => w && !STATE_T.test(w)).join(' '); if (t) o[k] = t; else delete o[k]; } delete o.on; return o; };
function promoList(l) {
  const x = l || {}, S0 = x.sum || {}, sum = {};
  for (const k of ['first', 'last', 'total', 'page', 'pages']) if (typeof S0[k] === 'number') sum[k] = S0[k];
  if (S0.txt) sum.txt = promoRaw(S0.txt);
  return { cols: (x.cols || []).slice(0, 40).map(promoRaw), ag: !!x.ag, sum, filters: (x.filters || []).slice(0, 20).map((f) => ({ k: String((f && f.k) || '').slice(0, 4), t: promoRaw(f && f.t) })) };
}
// 0.1.30: מבנה של מבצע קיים (hook-main.js grabSchema) – בנייה מחדש לפי רשימה לבנה: רק סוגים (str/num/bool/null/arr/obj), אורך מערך,
// מספר המפתחות שהם נתון ({n}#), ושמות מפתחות שעוברים את הניקוי הכללי (scrub) בלי שינוי; כל מפתח אחר → {n}. שום ערך לא עובר, גם אם הגיע בטעות
const SCH_T = new Set(['str', 'num', 'bool', 'null', '?', '…']);
const schKey = (k) => (k === '{n}' || k === '{n}#' ? k : /^[A-Za-z_$][\w$.-]{0,39}$/.test(k) && !/\d{5}/.test(k) && promoRaw(k) === k ? k : '{n}');
const cnt = (v, max) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? Math.min(v, max) : undefined);
function promoSchemaNode(v, d, st) {
  if (typeof v === 'string') return SCH_T.has(v) ? v : '?';
  if (d > 7 || st.n >= 400) return '…';
  if (Array.isArray(v)) return v.slice(0, 4).map((x) => promoSchemaNode(x, d + 1, st)); // איחוד סוגים במערך (of)
  if (!v || typeof v !== 'object') return '?';
  if (v.t === 'arr') { const o = { t: 'arr' }, n = cnt(v.n, 1e6); if (n !== undefined) o.n = n; if (v.of !== undefined) o.of = promoSchemaNode(v.of, d + 1, st); return o; }
  if (v.t !== 'obj') return '?';
  if (typeof v.k === 'string') return { t: 'obj', k: '…' };
  const k = {};
  for (const [key, x] of Object.entries(v.k || {})) {
    if (st.n >= 400) break;
    const kk = schKey(key);
    if (kk === '{n}#') { const c = cnt(x, 1e6); if (c !== undefined) k[kk] = (k[kk] || 0) + c; continue; }
    if (kk === '{n}' && key !== '{n}') k['{n}#'] = (k['{n}#'] || 0) + 1; // מפתח שנפסל כאן – נספר
    if (k[kk] !== undefined) continue;
    st.n++;
    k[kk] = promoSchemaNode(x, d + 1, st);
  }
  return { t: 'obj', k };
}
function promoSchema(sc) {
  const out = {};
  for (const name of ['promo', 'barcodes']) {
    const x = sc && sc[name];
    if (!x || typeof x !== 'object') continue;
    const st = { n: 0 };
    out[name] = Object.assign({ st: cnt(x.st, 999), s: promoSchemaNode(x.s, 0, st), keys: st.n }, x.cut ? { cut: true } : {});
  }
  return out;
}
const api = { MAX_BYTES, promoSchema, promoRaw, promoFieldRaw, promoIcon, promoIconEdit, promoList, PROMO_CUST, promoText, promoHead, promoShape, promoOpt, promoField, listSafe, hdrRaw, hdrStrict, SECRET_KEY, scrub, sanitize, limit, clean, size, hdrCell, hdrSafe, cellKind, fileShape };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxSanitize = api;
})(typeof self !== 'undefined' ? self : this);
