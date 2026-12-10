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
// 0.1.35: תיאור מסונן של קובץ שלא פוענח (hours-format / hk-format) – בלי ערכים: לכל שורה (עד 15) מספר תאים, סוג כל תא, אורך התאים
// שאינם ריקים, כמה מפרידים (פסיק / נקודה-פסיק / טאב / |) יש בתוך הטקסט, כמה תבניות תאריך / שעה, התאמות לרשימה סגורה של הודעות ("אין נתונים"…)
// ומילות כותרת מוכרות. אף פעם לא הטקסט עצמו, שמות, מספרים או סכומים. file – { kind, size, tags } מ-fileKind (סוג הקובץ, בלי תוכן)
// רק בתחילת מילה ("ריק" לא בתוך "אריק"; סיומת מותרת – "אין דיווחי" תופס "אין דיווחים")
const fdWord = (l, w) => { let i = l.indexOf(w); while (i >= 0) { const pb = l[i - 1]; if (!(pb && /[\p{L}\p{N}]/u.test(pb))) return true; i = l.indexOf(w, i + 1); } return false; };
const FD_MSG = ['אין נתונים', 'לא נמצאו', 'לא נמצא', 'אין רשומות', 'אין תוצאות', 'אין מידע', 'לא קיימים', 'אין שעות', 'אין דיווחי', 'אין לקוחות', 'ריק', 'שגיאה', 'אין הרשאה', 'התחבר', 'no data', 'no records', 'not found', 'no rows', 'error'];
const FD_HDR = ['תאריך', 'כניסה', 'יציאה', 'הפסקה', 'סה"כ', 'שעות', 'עובד', 'דוח', 'חודש', 'יום', 'סניף', 'לקוח', 'יתרה', 'חוב', 'טלפון', 'כתובת', 'מספר', 'שם', 'ת.ז', 'הקפה', 'מסגרת'];
function fileDiag(rows, file) {
  const R = Array.isArray(rows) ? rows : [];
  const lc = (t) => t.toLowerCase();
  const rowD = (r) => {
    const C = Array.isArray(r) ? r.slice(0, 40) : [];
    const o = { n: C.length, k: C.slice(0, 12).map(cellKind) };
    const T = C.map((v) => (v == null ? '' : String(v))).filter((t) => t.trim() !== '');
    if (T.length) o.len = T.slice(0, 12).map((t) => t.trim().length);
    const txt = T.filter((t) => cellKind(t) === 'text').join('\n');
    if (txt) {
      const cnt = (re) => (txt.match(re) || []).length;
      const sp = { c: cnt(/,/g), s: cnt(/;/g), t: cnt(/\t/g), p: cnt(/\|/g) };
      for (const k of Object.keys(sp)) if (!sp[k]) delete sp[k];
      if (Object.keys(sp).length) o.sep = sp;
      const dt = cnt(/(?:^|\D)(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{1,2}-\d{1,2})(?!\d)/g), tm = cnt(/(?:^|\D)\d{1,2}:\d{2}(?!\d)/g);
      if (dt) o.dt = dt;
      if (tm) o.tm = tm;
      const n = txt.replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[”“״]/g, '"').replace(/\s+/g, ' '), l = lc(n);
      const m = FD_MSG.map((x, i) => (fdWord(l, lc(x)) ? i : -1)).filter((i) => i >= 0);
      if (m.length) o.msg = m.map((i) => FD_MSG[i]);
      const h = FD_HDR.filter((x) => n.includes(x));
      if (h.length) o.hw = h;
    }
    return o;
  };
  const out = { rows: R.length, cols: Math.max(0, ...R.slice(0, 50).map((r) => (Array.isArray(r) ? r.length : 0))), r: R.slice(0, 15).map(rowD) };
  if (file && typeof file === 'object') out.file = file;
  let s = JSON.stringify(out);
  while (s.length > 2500 && out.r.length > 3) { out.r.pop(); out.cut = 1; s = JSON.stringify(out); }
  return out;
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
// ---------- 0.1.33: ערכי המבצעים הפעילים מכספית (היכרות, קריאה בלבד) – GET /bo/promotions/{id} ו-/get_barcodes ----------
// רשימה לבנה לפי שם המפתח וסוג הערך. ערך עובר רק כשהמפתח מוכר והערך בצורה הצפויה: דגל (bool / 0/1), מזהה (מספר), קוד / ברקוד (אותיות-ספרות),
// תאריך / שעה, מספר (כמות / מחיר / הנחה…), סוג קצר, טקסט (שם / תיאור / הודעה – דרך הניקוי הכללי). כל מפתח אחר – רק השם והסוג (unk), בלי ערך.
// לקוחות / אנשים (customer_group, user, created_by, phone…): רק המזהה המספרי; כל השאר נמחק ונרשם רק כנתיב (drop). סוד (token / session…) – נמחק.
const PV_FLAG = /^(is|allow|has|can|use|only|show|apply|include|exclude|by|on)_|^(active|enabled|disabled|automatic|deleted|happy_hour|promotion_as_discount|each_item|multiple|bill_level)$/i;
const PV_ID = /^id$|_id$|[a-z]Id$/;
// תיקון בודק 0.1.33 (ליקוי 3): "מזהה" שהוא בעצם מספר אישי (ת"ז, דרכון, טלפון, כרטיס) – אף פעם לא כמזהה
const PV_IDX = /id_?(number|no|num)|identi|(^|_)(tz|passport|phone|mobile|card|license)(_|$)/i;
const pvIsId = (k) => PV_ID.test(k) && !PV_IDX.test(k);
const PV_PERSON = /custom|client|member|club|person|user|employee|worker|cashier|agent|phone|mobile|e_?mail|address|street|contact|owner|creator|author|updater|editor|modifier|manager|admin|seller|salesman|operator|_by$|^by_|ident|id_?(number|no|num)|passport|birth|gender|first_name|last_name|full_name|(^|_)(cell|fax|city|tz|card)($|_)/i;
const PV_CODE = /(^|_)(code|codes|barcode|barcodes|sku|ean|plu|upc|makat|catalog_number|item_number)($|_)/i;
const PV_DATE = /date|time|_at$|^from$|^to$|until|start|end|valid|expir|day|days|hour|week/i;
const PV_NUM = /^from$|^to$|qty|quantit|amount|price|discount|value|percent|pct|sum|total|min|max|limit|times|count|buy|get|weight|kg|level|step|threshold|points|multipl|number|^num|rate|cost|ratio|factor|^n$/i;
const PV_ENUM = /type|kind|mode|selected|unit|status|method|scope|group|stage|tier|priority|order|sort|position|index/i;
// תיקון בודק 0.1.33 (ליקויים 1, 4): טקסט חופשי רק בנתיבים ידועים – השם / התיאור / ההודעה של המבצע עצמו (ברמה העליונה או בעטיפה אחת data / promotion),
// ושם הפריט ברשימת פריטים (items[] / products[]) שאף אחד מאבותיה אינו קבוצה / לקוחות / קהל / מועדון / חברים. בכל מקום אחר – רק שם וסוג
const PV_TEXT_TOP = /^(name|description|message|title|promotion_name)$/i, PV_TEXT_ITEM = /^(name|item_name)$/i;
const PV_WRAP = /^(data|promotion|promo|result)$/i, PV_ITEMS = /item|product/i;
const PV_NOTEXT = /group|custom|audience|club|member|client|person|user|target|segment/i;
function pvTextOk(k, p) {
  const sg = String(p || '').split('.');
  if (PV_TEXT_TOP.test(k) && (sg.length === 1 || (sg.length === 2 && PV_WRAP.test(sg[0])))) return /^(name|title|promotion_name)$/i.test(k) ? 80 : 60;
  if (!PV_TEXT_ITEM.test(k) || sg.length < 2) return 0;
  const par = sg[sg.length - 2];
  if (!/\[\]$/.test(par) || !PV_ITEMS.test(par.replace(/\[\]/g, ''))) return 0;
  return sg.slice(0, -1).some((x) => PV_NOTEXT.test(x)) ? 0 : 80;
}
// תיקון בודק 0.1.33 (ליקוי 2): ערך enum כמחרוזת – רק לטיני קצר בלי רווחים, או ערך מהרשימה הסגורה של כספית (סוג ההנחה / "קנה לפחות"); מפתח של קבוצה – רק מספר
const PV_ENUM_HE = new Set(['ש"ח', 'ש"ח הנחה', 'אחוז הנחה', 'שקלים', 'פריטים', 'לפחות', 'בכפולות של']);
const PV_DATE_V = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?(\.\d{1,6})?(Z|[+-]\d{2}:?\d{2})?)?$|^\d{1,2}[/.]\d{1,2}[/.]\d{2,4}( \d{2}:\d{2}(:\d{2})?)?$|^\d{2}:\d{2}(:\d{2})?$/;
const PV_NUM_S = /^-?\d{1,9}(\.\d{1,6})?$/;
const PV_ARR = 300, PV_PATHS = 400, PV_DEPTH = 8;
const pvTy = (v) => (v === null ? 'null' : Array.isArray(v) ? 'arr' : typeof v === 'object' ? 'obj' : typeof v === 'string' ? 'str' : typeof v === 'number' ? 'num' : typeof v === 'boolean' ? 'bool' : '?');
const pvKey = (k) => (/^[A-Za-z_$][\w$.-]{0,39}$/.test(k) && !/\d{5}/.test(k) ? k : '{n}');
const pvFlag = (v) => (typeof v === 'boolean' ? v : v === 0 || v === 1 ? v : v === '0' || v === '1' ? v : /^(true|false)$/i.test(String(v)) && typeof v === 'string' ? v.toLowerCase() === 'true' : undefined);
const pvIdV = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 1e12 ? v : typeof v === 'string' && /^\d{1,12}$/.test(v) ? v : undefined);
const pvNumV = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && PV_NUM_S.test(v.trim()) ? v.trim() : undefined);
// ערך פשוט (לא אובייקט / מערך) לפי שם המפתח; undefined = לא עובר (רק השם והסוג)
function pvScalar(k, v, p) {
  if (v === null) return null;
  if (PV_FLAG.test(k)) return pvFlag(v);
  if (pvIsId(k)) return pvIdV(v);
  if (PV_CODE.test(k)) { const s = typeof v === 'number' && Number.isInteger(v) && v >= 0 ? String(v) : v; return typeof s === 'string' && /^[0-9A-Za-z._-]{1,30}$/.test(s) ? s : undefined; }
  const tl = pvTextOk(k, p);
  if (tl) return typeof v === 'string' ? scrub(pNorm(v)).slice(0, tl) : undefined;
  if (PV_DATE.test(k)) {
    if (typeof v === 'string' && PV_DATE_V.test(v.trim())) return v.trim();
    if (/day|week/i.test(k) && typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 31) return v;
    if (/day|week/i.test(k) && typeof v === 'boolean') return v;
  }
  if (PV_NUM.test(k)) { const n = pvNumV(v); if (n !== undefined) return n; }
  if (PV_ENUM.test(k)) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'string' && !/group/i.test(k)) { const t = pNorm(v); if (/^[A-Za-z0-9_.%-]{1,20}$/.test(t) || PV_ENUM_HE.has(t)) return t; }
  }
  if (typeof v === 'boolean' && /^(is|has|allow)/i.test(k)) return v;
  return undefined;
}
// מבצע אחד (או תשובת get_barcodes): { v – הערכים שעברו, paths – נתיב → סוגים, unk – נתיב → סוגים (מפתח לא מוכר / ערך בצורה לא צפויה), drop – נתיבי אנשים / סודות, cut }
function promoVal(j) {
  const paths = {}, unk = {}, drop = {};
  let np = 0, cut = false;
  const seen = (p, t, M) => { if (M[p] === undefined) { if (np >= PV_PATHS) { cut = true; return; } np++; M[p] = t; } else if (!M[p].split('|').includes(t)) M[p] = M[p].split('|').concat(t).sort().join('|'); };
  const idOnly = (x) => { if (x && typeof x === 'object' && !Array.isArray(x)) { const i = pvIdV(x.id); return i !== undefined ? { id: i } : {}; } return undefined; };
  const walk = (v, k, p, d) => {
    const t = pvTy(v);
    seen(p, t, paths);
    if (k && SECRET_KEY.test(k)) { drop[p] = 'secret'; return undefined; }
    // אנשים: רק המזהה (דגל כמו is_club_member_only, ומזהה כמו customer_group_id – עוברים כרגיל)
    if (k && PV_PERSON.test(k) && (t === 'obj' || t === 'arr' || (!PV_FLAG.test(k) && !pvIsId(k)))) {
      if (t === 'obj') { drop[p] = 'person'; return idOnly(v); }
      if (t === 'arr') { drop[p] = 'person'; return v.slice(0, PV_ARR).map((x) => (x && typeof x === 'object' ? idOnly(x) : /group|_ids$/i.test(k) && typeof x === 'number' ? pvIdV(x) : undefined)).filter((x) => x !== undefined); }
      if (/group/i.test(k) && typeof v === 'number' && pvIdV(v) !== undefined) return v;
      if (v !== null) drop[p] = 'person';
      return undefined;
    }
    if (t === 'obj') {
      if (d >= PV_DEPTH) { cut = true; return undefined; }
      const o = {};
      for (const key of Object.keys(v).slice(0, 200)) {
        const kk = pvKey(key), x = walk(v[key], kk === '{n}' ? '' : key, (p ? p + '.' : '') + kk, d + 1);
        if (x !== undefined) o[kk === '{n}' ? '{n}' + Object.keys(o).length : kk] = x;
      }
      return o;
    }
    if (t === 'arr') {
      if (d >= PV_DEPTH) { cut = true; return undefined; }
      if (v.length > PV_ARR) cut = true;
      const A = [];
      for (const x of v.slice(0, PV_ARR)) { const y = walk(x, k, p + '[]', d + 1); if (y !== undefined) A.push(y); }
      return A;
    }
    const s = k ? pvScalar(k, v, p) : undefined;
    if (s === undefined && v !== null) seen(p, t, unk);
    return s;
  };
  const v = walk(j, '', '', 0);
  delete paths['']; // השורש
  return Object.assign({ v: v === undefined ? null : v, paths, unk, drop }, cut ? { cut: true } : {});
}
// סוג המבצע ו"פעיל" – במפתח העליון או אובייקט עטיפה אחד (data / promotion)
function pvTop(j, keys) {
  const L = [j].concat(j && typeof j === 'object' && !Array.isArray(j) ? Object.values(j).filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
  for (const o of L) for (const k of keys) if (o && Object.prototype.hasOwnProperty.call(o, k)) return o[k];
  return undefined;
}
const pvType = (j) => { const t = pvTop(j, ['promotion_type_id', 'promotionTypeId', 'type_id', 'promotion_type', 'type']); const n = typeof t === 'string' && /^\d{1,2}$/.test(t) ? +t : t && typeof t === 'object' ? pvIdV(t.id) : t; return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < 100 ? n : null; };
const pvActive = (j) => { const a = pvFlag(pvTop(j, ['is_active', 'active', 'isActive'])); return a === undefined ? null : a === true || a === 1 || a === '1'; };
// צבירה: מבצע פעיל → { id, ty, act, v, bc? }; לא פעיל → { id, ty, act:false } בלי ערכים. מפת מפתחות לכל סוג (schema), unk / drop מאוחדים
const pvAcc = () => ({ promos: [], schema: {}, unk: {}, drop: {} });
function pvMerge(M, src, max) { for (const [p, t] of Object.entries(src || {})) { if (M[p] === undefined) { if (Object.keys(M).length >= max) continue; M[p] = t; } else M[p] = [...new Set(M[p].split('|').concat(t.split('|')))].sort().join('|'); } }
function pvAdd(acc, id, j, bc, domAct) {
  const ty = pvType(j), a = pvActive(j), act = a !== null ? a : domAct === false ? false : domAct === true ? true : '?';
  const r = promoVal(j), key = ty == null ? '?' : String(ty);
  const sc = acc.schema[key] || (acc.schema[key] = { n: 0, k: {} });
  sc.n++; pvMerge(sc.k, r.paths, PV_PATHS);
  const rec = { id: pvIdV(id) !== undefined ? +id : null, ty, act };
  if (act !== false) {
    rec.v = r.v;
    if (r.cut) rec.cut = true;
    pvMerge(acc.unk, r.unk, PV_PATHS);
    pvMerge(acc.drop, r.drop, 100);
    if (bc !== undefined) {
      const b = promoVal(bc);
      rec.bc = b.v;
      if (b.cut) rec.bcCut = true;
      const bs = acc.schema.bc || (acc.schema.bc = { n: 0, k: {} });
      bs.n++; pvMerge(bs.k, b.paths, PV_PATHS); pvMerge(acc.unk, Object.fromEntries(Object.entries(b.unk).map(([p, t]) => ['bc:' + p, t])), PV_PATHS); pvMerge(acc.drop, Object.fromEntries(Object.entries(b.drop).map(([p, t]) => ['bc:' + p, t])), 100);
    }
  }
  acc.promos.push(rec);
  return rec;
}
// גודל: קודם מוותרים על הברקודים (מהסוף), אחר כך על מבצעים שלמים (מהסוף) – עד max בייטים; cut = כמה קוצרו
function pvLimit(pv, max) {
  const o = JSON.parse(JSON.stringify(pv || {}));
  if (!Array.isArray(o.promos) || size(o) <= max) return o;
  let nb = 0, np = 0;
  for (let i = o.promos.length - 1; i >= 0 && size(o) > max; i--) if (o.promos[i].bc !== undefined) { delete o.promos[i].bc; o.promos[i].bcDrop = true; nb++; }
  while (o.promos.length && size(o) > max) { o.promos.pop(); np++; }
  o.cut = { bc: nb, promos: np };
  if (size(o) > max) return { st: o.st, cut: { all: true }, note: 'promo values too large' };
  return o;
}
const api = { MAX_BYTES, promoVal, pvAcc, pvAdd, pvLimit, pvType, pvActive, promoSchema,promoRaw, promoFieldRaw, promoIcon, promoIconEdit, promoList, PROMO_CUST, promoText, promoHead, promoShape, promoOpt, promoField, listSafe, hdrRaw, hdrStrict, SECRET_KEY, scrub, sanitize, limit, clean, size, hdrCell, hdrSafe, cellKind, fileShape, fileDiag, FD_MSG };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxSanitize = api;
})(typeof self !== 'undefined' ? self : this);
