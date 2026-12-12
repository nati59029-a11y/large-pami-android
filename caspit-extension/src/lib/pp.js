// תוסף כספית – 0.1.36: האזנה למסוף האשראי (pinpad) בדף הקופה של כספית – ניקוי והתאמה (טהור, בלי DOM).
// משמש בשני מקומות: בתוך הדף (MAIN world, נטען לפני hook-main.js – ניקוי ראשון, כך שהנתון הגולמי לא יוצא מהדף),
// וב-service worker (ניקוי שני לפני שמירה ושליחה). אותו קוד בדיוק – נבדק ב-test/pp.test.js.
//
// מה נשמר: מבנה ההודעה בין הקופה של כספית לתוסף שלה (שמות שדות, סוגים, שם הפעולה, סכומים קטנים, קודי תוצאה),
// כדי ללמוד איך לבקש חיוב מהמסוף. מה לא נשמר לעולם:
//   • כל רצף של 5 ספרות ומעלה (מספר כרטיס, מספר מסוף, ת"ז, טלפון, מספר אישור ארוך) → '#<אורך>'
//   • ערך של שדה עם שם רגיש (כרטיס, track, cvv, pin, תוקף, שם בעל הכרטיס, סיסמה, אסימון, טלפון, מייל, ת"ז…) → '{s:<אורך>}' / '{n}'
//   • track 1 (מחרוזת עם ^), base64 / hex ארוכים, JWT, מייל → מציין מקום עם אורך בלבד
//   • מחרוזות ארוכות מקוצרות ל-STR_MAX, עומק עד 6, עד 60 מפתחות ו-10 איברים במערך, רשומה עד REC_MAX תווים
(function (root) {
'use strict';
const STR_MAX = 400, REC_MAX = 10000, DEPTH = 6, KEYS = 60, ARR = 10, XKEYS = 150;
// שם שדה רגיש: הערך לא נשמר בכלל (רק סוג ואורך). pin – אבל לא pinpad
const SECRET = /pan\b|^pan|card_?(num|no)|cardnumber|track|cvv|cvc|cvv2|pin(?!pad)|holder|owner|exp(iry|ire|_?date|date|_?month|_?year)?$|^exp|tokef|token|pass|secret|auth|cookie|session|user(name)?$|mail|phone|tel\b|^tz$|teudat|id_?num|identity|signature|sig$|^sig|ksn|pinblock|^key$|_key$|apikey|name|cashier|customer|client|address/i;
// 0.1.38: שמות של תגיות XML של המסוף שערכן לא נשמר (נוסף על SECRET): כרטיס, תוקף, track, בעל הכרטיס, ת"ז, BIN, 4 אחרונות
const XSECRET = /card|exp|tokef|track|cvv|holder|owner|^id$|^tz|^bin$|pan$/i;
// שדות שהם רק סוג / מצב (למשל PanEntryMode) – הערך נשמר גם כשהשם נראה רגיש (ספרות ארוכות עדיין מוסתרות)
const SAFE_K = /EntryMode$|Type$|Status$/i;
const isSecret = (k) => (SECRET.test(k) || XSECRET.test(k)) && !SAFE_K.test(k);
const KEY_OK = /^[A-Za-z_$][\w$.-]{0,39}$/;
// הודעה שקשורה למסוף / לתשלום (בדיקה על הטקסט הגולמי, לפני הניקוי)
const REL = /pinpad|pin_pad|emv|addon|ashrai|credit|payment|transaction|deal|valu\.|caspitpayment|ingenico|terminal/i;
// מציינים של הניקוי עצמו ({json}, {k}#, {+}) נשארים – כך ניקוי שני (again) של רשומה מנוקה לא מוחק את התוכן
const PH = /^(\{[a-z]+(:\d+)?\}|#\d{1,3})$/;
const MARK = /^\{(json|xml|tags|k|\+)\}#?$/;
const safeKey = (k) => (MARK.test(k) || (KEY_OK.test(k) && !/\d{5}/.test(k)) ? k : '{k}');
function mask(s) {
  let t = String(s);
  if (t.includes('^')) return '{track:' + t.length + '}';
  if (/eyJ[\w-]{5,}\.[\w-]{5,}/.test(t)) return '{jwt:' + t.length + '}';
  if (t.length > 40 && /^[A-Za-z0-9+/=_-]+$/.test(t) && /\d/.test(t) && /[A-Za-z]/.test(t)) return (/^[0-9A-Fa-f]+$/.test(t) ? '{hex:' : '{b64:') + t.length + '}';
  t = t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
  t = t.replace(/\d{5,}/g, (m) => '#' + m.length);
  // ספרות שמופרדות ברווח / מקף (כרטיס "4580 1234 ...") – גם הן
  t = t.replace(/\d(?:[\s-]?\d){4,}/g, (m) => '#' + m.replace(/\D/g, '').length);
  return t.length > STR_MAX ? t.slice(0, STR_MAX) + '…{' + t.length + '}' : t;
}
function tyLen(v) {
  if (typeof v === 'string') return '{s:' + v.length + '}';
  if (typeof v === 'number') return '{n}';
  if (typeof v === 'boolean') return '{b}';
  if (v === null || v === undefined) return v === null ? null : '{u}';
  return Array.isArray(v) ? '{arr:' + v.length + '}' : '{obj}';
}
// 0.1.38: הודעת XML של המסוף (<Request>, <Response>, <EMV_Output>) → { '{xml}': שם השורש, '{tags}': { תגית: ערך מנוקה } }.
// כל התגיות נשמרות (עד XKEYS), כך שרואים את כל השדות של הבקשה והתשובה; ערך של תגית רגישה → '{s:<אורך>}'.
const XML_RE = /^\s*(?:<\?xml[^>]*\?>\s*)?<([A-Za-z_][\w.-]{0,39})[\s>\/]/;
function xmlClean(s) {
  const m = XML_RE.exec(s);
  if (!m || s.indexOf('</') < 0) return null;
  const tags = {};
  let n = 0, more = 0, mt;
  const re = /<([A-Za-z_][\w.-]{0,39})(?:\s[^<>]*)?(?:\/>|>([^<]*)<\/\1\s*>)/g;
  while ((mt = re.exec(s.slice(0, 200000)))) {
    if (n >= XKEYS) { more++; continue; }
    let k = mt[1], i = 2;
    while (Object.prototype.hasOwnProperty.call(tags, k)) k = mt[1] + '.' + i++;
    const v = (mt[2] || '').trim();
    tags[k] = isSecret(mt[1]) ? '{s:' + v.length + '}' : mask(v);
    n++;
  }
  if (more) tags['{+}'] = more;
  return { '{xml}': m[1], '{tags}': tags };
}
// ניקוי ערך (כולל JSON בתוך מחרוזת – למשל גוף הבקשה שהקופה שולחת כמחרוזת)
function clean(v, d, lim) {
  d = d || 0;
  lim = lim || KEYS;
  if (v === null || v === undefined || typeof v === 'boolean') return v === undefined ? '{u}' : v;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '{n}';
    return Math.abs(Math.trunc(v)) >= 10000 ? '#' + String(Math.abs(Math.trunc(v))).length : v;
  }
  if (typeof v === 'string') {
    const s = v.trim();
    if (d < DEPTH && s.length >= 2 && s.length < 200000 && ((s[0] === '{' && s.endsWith('}')) || (s[0] === '[' && s.endsWith(']')))) {
      try { return { '{json}': clean(JSON.parse(s), d + 1) }; } catch (e) { /* לא JSON – ממשיכים כמחרוזת */ }
    }
    if (s[0] === '<') { const x = xmlClean(s); if (x) return x; }
    return mask(v);
  }
  if (typeof v === 'function') return '{fn}';
  if (typeof v !== 'object') return '{' + typeof v + '}';
  if (d >= DEPTH) return Array.isArray(v) ? '{arr:' + v.length + '}' : '{obj}';
  if (Array.isArray(v)) {
    const o = v.slice(0, ARR).map((x) => clean(x, d + 1));
    if (v.length > ARR) o.push('{+' + (v.length - ARR) + '}');
    return o;
  }
  // אובייקטים מיוחדים של הדפדפן – רק הסוג
  try { if (typeof ArrayBuffer !== 'undefined' && (v instanceof ArrayBuffer || ArrayBuffer.isView(v))) return '{bin:' + (v.byteLength || 0) + '}'; } catch (e) { /* */ }
  try { if (typeof Blob !== 'undefined' && v instanceof Blob) return '{blob:' + v.size + '}'; } catch (e) { /* */ }
  const o = {};
  let n = 0;
  let ks;
  try { ks = Object.keys(v); } catch (e) { return '{obj}'; }
  for (const k of ks) {
    if (n >= lim) { o['{+}'] = ks.length - lim; break; }
    let x;
    try { x = v[k]; } catch (e) { x = '{err}'; }
    const sk = safeKey(k);
    if (sk === '{k}') { o['{k}#'] = (o['{k}#'] || 0) + 1; n++; continue; }
    o[sk] = isSecret(k) ? (typeof x === 'string' && PH.test(x) ? x : tyLen(x)) : clean(x, d + 1, k === '{tags}' ? XKEYS + 1 : 0); // +1: המונה '{+}' מהניקוי הראשון // מציין מקום (מניקוי קודם) – בלי נתון, נשאר
    n++;
  }
  return o;
}
// טקסט גולמי לבדיקת ההתאמה (בלי לזרוק, עם תקרה)
function rawText(v) {
  if (typeof v === 'string') return v.slice(0, 200000);
  try { return (JSON.stringify(v) || '').slice(0, 200000); } catch (e) { try { return String(v).slice(0, 2000); } catch (e2) { return ''; } }
}
const rel = (v) => REL.test(rawText(v));
// מבנה בלבד (בלי שום ערך) – להודעות שלא נראות קשורות, כדי לדעת אם הסינון פספס משהו
function keysOnly(v, d) {
  d = d || 0;
  if (v === null || typeof v !== 'object') return v === null ? 'null' : typeof v;
  if (d >= 3) return Array.isArray(v) ? 'arr' : 'obj';
  if (Array.isArray(v)) return v.length ? [keysOnly(v[0], d + 1)] : [];
  const o = {};
  let ks;
  try { ks = Object.keys(v).slice(0, 20); } catch (e) { return 'obj'; }
  for (const k of ks) { let x; try { x = v[k]; } catch (e) { x = null; } o[safeKey(k)] = keysOnly(x, d + 1); }
  return o;
}
// רשומה אחת: { at, via, d } – אחרי ניקוי. גדולה מדי → רק מבנה המפתחות
function rec(via, data, at) {
  const r = { at: typeof at === 'number' ? at : Date.now(), via: String(via || '?').slice(0, 20), d: clean(data, 0) };
  let s = '';
  try { s = JSON.stringify(r); } catch (e) { s = ''; }
  if (!s || s.length > REC_MAX) return { at: r.at, via: r.via, big: s.length || -1, keys: keysOnly(data, 0) };
  return r;
}
// ניקוי שני ב-service worker לרשומה שהגיעה מהדף: רק השדות הצפויים, ושוב clean על התוכן
function again(r) {
  if (!r || typeof r !== 'object') return null;
  const o = { at: Number.isFinite(r.at) ? Math.trunc(r.at) : Date.now(), via: String(r.via || '?').replace(/[^\w-]/g, '').slice(0, 20) };
  if (r.d !== undefined) o.d = clean(r.d, 0);
  if (r.keys !== undefined) o.keys = clean(r.keys, 0);
  if (Number.isFinite(r.big)) o.big = Math.trunc(r.big);
  let s = '';
  try { s = JSON.stringify(o); } catch (e) { return null; }
  return s.length > REC_MAX ? { at: o.at, via: o.via, big: s.length } : o;
}
const api = Object.freeze({ STR_MAX, REC_MAX, SECRET, REL, mask, clean, xmlClean, rel, keysOnly, rec, again });
if (typeof module === 'object' && module.exports) module.exports = api;
else {
  try { Object.defineProperty(root, 'CxPP', { value: api, writable: false, configurable: false, enumerable: false }); } catch (e) { root.CxPP = api; }
}
})(typeof self !== 'undefined' ? self : this);
