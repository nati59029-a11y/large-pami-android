'use strict';
// שלב 3.6: "יש לכם רשימה? הדביקו אותה ונמלא לכם את העגלה" (פרק 19 ה, הנחה ב8). בלי בינה מלאכותית.
// גולש ולקוח. השרת לא כותב שום דבר לעגלה: הוא מחזיר תצוגה מקדימה, והלקוח מאשר בלחיצה באתר.
//
// הסדר בכל בקשה:
//   1. בדיקת קלט בלי מסד: רק text, עד 2,000 תווים ועד 50 שורות. שדות מחיר שהדפדפן שלח – מתעלמים מהם.
//   2. הסרת פרטים אישיים מהטקסט (טלפון, מייל, רצף ספרות) – לפני כל שימוש בו. הטקסט לא נשמר בשום מקום ולא נכתב ליומן.
//   3. הגבלת קצב לכל מבקר (uid, ולגולש – rawRequest.ip בלבד): 5 בשעה ו-10 ביום. ניתן לשינוי ב-settings/manager
//      (limits.listToCartPerHour / limits.listToCartPerDay). המונה בטרנזקציה, במסמכי ai_usage, עם תקציר בלבד.
//   4. המפרש (LIST_PARSER_PROVIDER): rules (ברירת מחדל) – כללים בלבד. mock – אותו מפרש, מסומן כדמה, ונחסם בפרויקט largpeami.
//      ערך אחר – "ספק לא מחובר" (מקום שמור לספק AI אמיתי, שלא נבנה).
//   5. לכל שורה: כמות, יחידה, מספר אורחים, צבע ומילות מוצר. חיפוש מוצרים (searchProducts – ישמש גם את העוזר ב-3.7),
//      דירוג: קודם ההתאמה לשורה (מילים, ואז צבע), ורק אחר כך העדיפות הידנית לעוזר (product_costs.assistantPriority).
//   6. מחירים וחבילות – דרך lib/tableSet.js (computeTableSet, packsFor, quantityFor), לפי סוג הקונה. אין עלות, רווח או עדיפות בתשובה,
//      ומחיר סיטונאי רק לסיטונאי עצמו.
//
// מצבי שורה: matched – נמצא מוצר שמתאים לכל מילות השורה ולצבע. uncertain – "לא בטוחים – בחרו" (התאמה חלקית, צבע שאין,
// או כמות גדולה מדי). not_found – "לא מצאנו". שום שורה לא נכנסת לעגלה בלי אישור הלקוח באתר.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const T = require('./tableSet');
const VL = require('./visitorLimit'); // שלב 3.6ב: זיהוי מבקר ותקרה כללית – העוזר המשותף
const deviceKey = VL.visitorKey;

// ---- תקרות (הנחה פתוחה) ----
const MAX_CHARS = 2000;
const MAX_LINES = 50;           // שורות בקלט, וגם פריטים אחרי פיצול בפסיקים
const MAX_PACKS = 99;           // כמו בעגלה (site/src/cart.js, MAX_QTY)
const MAX_UNITS = 10000;
const MAX_GUESTS = T.MAX_GUESTS;
const QUERY_TOKENS = 3;         // לכמה ממילות השורה עושים שאילתה במסד
const PER_TOKEN_LIMIT = 10;     // מוצרים לכל שאילתה
const FORMS_PER_QUERY = 30;     // array-contains-any – עד 30 ערכים
const TOP_CHECK = 4;            // לכמה מועמדים מובילים קוראים צבעים ועדיפות
const VARIANT_SCAN = 10;        // צבעים לכל מועמד
const CHOICES = 3;              // המוצר שנבחר + עד 2 חלופות ("שנה")
const MAX_WORD = 40;            // מילה ארוכה מזה היא לא שם מוצר
const MAX_WORD_BYTES = 160;     // ו-160 בתים (ניקוד וגרשיים נספרים). ערך בשאילתה מוגבל ל-1,500 בתים ב-Firestore – סבב 2
// נבדק על המחרוזת **המקורית** (לפני נרמול שמוחק ניקוד וגרשיים), וגם על כל ערך שנשלח לשאילתה
const fitsQuery = (v) => typeof v === 'string' && v.length <= MAX_WORD && Buffer.byteLength(v, 'utf8') <= MAX_WORD_BYTES;
const DEFAULT_PER_HOUR = 5;     // פרק 20.6
const DEFAULT_PER_DAY = 10;
const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
const sh = (ag) => ag / 100;
// שדות שהדפדפן עלול לשלוח ושמתעלמים מהם (מחיר וסוג לקוח נקבעים בשרת בלבד)
const IGNORED = new Set(['price', 'prices', 'unitPrice', 'lineTotal', 'total', 'subtotal', 'customerType', 'type', 'role', 'isWholesale', 'discountPercent', 'wholesalePrice', 'cost']);

// ---------------------------------------------------------------------------------------------
// ספק המפרש
// ---------------------------------------------------------------------------------------------
function parserState(env) {
  const e = env || process.env;
  const provider = e.LIST_PARSER_PROVIDER || 'rules';
  const project = e.GCLOUD_PROJECT || e.GOOGLE_CLOUD_PROJECT || '';
  if (provider === 'rules') return { provider };
  if (provider === 'mock') {
    if (e.SITE_ENV === 'prod' || project === 'largpeami') return { provider, error: { message: 'מפרש בדמה אסור בפרויקט האמיתי', reason: 'mock-not-allowed-here' } };
    if (!(e.FUNCTIONS_EMULATOR === 'true' || /^demo-/.test(project) || project === 'largpeami-test-f4691')) {
      return { provider, error: { message: 'מפרש בדמה מותר רק באמולטור או בפרויקט הבדיקה', reason: 'mock-not-allowed-here' } };
    }
    return { provider };
  }
  return { provider, error: { message: 'ספק לא מחובר', reason: 'provider-not-connected' } };
}

// ---------------------------------------------------------------------------------------------
// חלק 1: טקסט – בלי מסד (נבדק בבדיקות יחידה)
// ---------------------------------------------------------------------------------------------

// פרטים אישיים: מייל, טלפון (גם +972), ורצף של 7 ספרות ומעלה (גם עם רווחים או מקפים) – כמו בעוזר (פרק 13.6).
const REMOVED = '[הוסר]';
function scrubPersonal(text) {
  let removed = 0;
  const rep = () => { removed++; return REMOVED; };
  const out = String(text)
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, rep)
    .replace(/\+?\d(?:[ \t\-().]*\d){6,}/g, rep);
  return { text: out, removed };
}

// בדיקת הקלט (לפני כל קריאה מהמסד). מחזיר את השורות הלא ריקות.
function validateText(input) {
  for (const k of Object.keys(input)) if (k !== 'text' && !IGNORED.has(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  if (typeof input.text !== 'string' || !input.text.trim()) throw U.bad('כתבו או הדביקו רשימה', 'empty-list');
  if (input.text.length > MAX_CHARS) throw U.bad(`הרשימה ארוכה מדי: עד ${MAX_CHARS.toLocaleString('en-US')} תווים`, 'too-long', { max: MAX_CHARS });
  const raw = input.text.replace(/\r\n?/g, '\n').split('\n').filter((l) => l.trim());
  if (raw.length > MAX_LINES) throw U.bad(`הרשימה ארוכה מדי: עד ${MAX_LINES} שורות`, 'too-many-lines', { max: MAX_LINES });
  return raw;
}

// שורה ← פריטים: פיצול בפסיק או בנקודה-פסיק (לא בתוך מספר כמו 1,000), והסרת תבליטים ומספור.
function splitItems(lines) {
  const out = [];
  for (const line of lines) {
    for (const part of line.split(/[;,](?!\d)|(?<!\d)[;,]/)) {
      const t = part.replace(/^\s*(?:[-*•·▪◦–]+|\d{1,2}[.)](?=\s))\s*/, '').replace(/\s+/g, ' ').trim();
      if (t) out.push(t);
    }
  }
  if (out.length > MAX_LINES) throw U.bad(`הרשימה ארוכה מדי: עד ${MAX_LINES} שורות`, 'too-many-lines', { max: MAX_LINES });
  return out;
}

// נרמול מילה: אותיות קטנות, בלי ניקוד וגרשיים, ואותיות סופיות ← רגילות
const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const TO_FINAL = { 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' };
const norm = (w) => String(w).toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[״"׳'`]/g, '').replace(/[ךםןףץ]/g, (c) => FINAL[c]).replace(/[x*✕]/g, (c) => (/\d/.test(w) ? '×' : c));
const toFinal = (x) => (x && TO_FINAL[x[x.length - 1]] ? x.slice(0, -1) + TO_FINAL[x[x.length - 1]] : x);
const stemOf = (w) => T.stem(norm(w));
const isNum = (w) => /^\d+$/.test(w);

// מספרים במילים (זכר ונקבה)
const UNITS = {
  'אחד': 1, 'אחת': 1, 'שניים': 2, 'שתיים': 2, 'שני': 2, 'שתי': 2, 'זוג': 2, 'שלושה': 3, 'שלוש': 3, 'שלושת': 3, 'ארבעה': 4, 'ארבע': 4, 'ארבעת': 4,
  'חמישה': 5, 'חמש': 5, 'חמשת': 5, 'שישה': 6, 'שש': 6, 'ששת': 6, 'שבעה': 7, 'שבע': 7, 'שבעת': 7, 'שמונה': 8, 'שמונת': 8, 'תשעה': 9, 'תשע': 9, 'תשעת': 9,
};
const TENS = { 'עשרים': 20, 'שלושים': 30, 'ארבעים': 40, 'חמישים': 50, 'שישים': 60, 'שבעים': 70, 'שמונים': 80, 'תשעים': 90 };
const OTHER_NUM = { 'עשר': 10, 'עשרה': 10, 'עשרת': 10, 'תריסר': 12, 'מאה': 100, 'מאתיים': 200, 'מאות': 'x100', 'אלף': 1000 };
const numWord = (w) => {
  const k = String(w).replace(/[֑-ׇ]/g, '');
  if (k in UNITS) return UNITS[k];
  if (k in TENS) return TENS[k];
  if (k in OTHER_NUM) return OTHER_NUM[k];
  return null;
};
// מספר במילים שמתחיל במקום i. מחזיר { value, next } או null. "שלושים וחמש", "שלוש מאות ועשרים", "שתים עשרה"
function readNumberWords(toks, i) {
  let value = 0; let j = i; let any = false;
  while (j < toks.length) {
    let w = toks[j];
    if (any && w.startsWith('ו') && numWord(w.slice(1)) !== null) w = w.slice(1);
    if (w === 'שתים') w = 'שתיים';
    const n = numWord(w);
    if (n === null) break;
    if (n === 'x100') value = (value || 1) * 100;
    else if (n === 10 && value >= 1 && value <= 9) value += 10;
    else if (n === 1000) value = (value || 1) * 1000;
    else value += n;
    any = true; j++;
  }
  return any ? { value, next: j } : null;
}

// כל הרשימות נשמרות אחרי נרמול (אותיות סופיות ← רגילות), כי משווים אליהן מילה מנורמלת
const nset = (a) => new Set(a.map((w) => norm(w)));
const PEOPLE = nset(['איש', 'אנשים', 'אורחים', 'אורח', 'סועדים', 'סועד', 'משתתפים', 'מוזמנים', 'ילדים', 'מקומות']);
const PACK_WORDS = nset(['חבילות', 'חבילה', 'חב', 'מארז', 'מארזים', 'אריזה', 'אריזות', 'פאק', 'פאקים']);
const UNIT_WORDS = nset(['יחידות', 'יחידה', 'יח', 'פריטים', 'חתיכות']);
const SIZE_WORDS = nset(['סמ', 'סנטימטר', 'cm', 'מל', 'ml', 'ליטר', 'ל', 'מ', 'מטר', 'ממ', 'קג', 'גרם', 'אינצ']);
const CURRENCY = nset(['₪', 'שח', 'שקל', 'שקלים', 'nis', 'ils']);
const VAGUE_QTY = nset(['כמה', 'קצת', 'הרבה', 'מספר', 'מלא']);
// מילים שלא מתארות מוצר (כדי ש"משהו יפה לשולחן" לא ינחש מוצר). אחרי נרמול.
const STOP = new Set([
  'של', 'עמ', 'בלי', 'או', 'גמ', 'וגמ', 'את', 'ל', 'ב', 'ו', 'ה', 'צריכ', 'צריכה', 'צריכימ', 'רוצה', 'רוצימ', 'בבקשה', 'תודה', 'בערכ', 'לפחות', 'עוד',
  'משהו', 'יפה', 'יפימ', 'יפות', 'נחמד', 'נחמדה', 'נחמדימ', 'טוב', 'טובה', 'טובימ', 'איכותי', 'איכותיימ', 'שולחנ', 'לשולחנ', 'שולחנות', 'אירוע', 'לאירוע',
  'אירועימ', 'בשביל', 'עבור', 'חד', 'פעמי', 'פעמיימ', 'פעמיות', 'פעמית', 'סוג', 'כאלה', 'כאלו', 'דברימ', 'דבר', 'כל', 'הכל', 'הכול', 'מתאימ', 'מתאימה',
  'מתאימימ', 'מתאימות', 'קוטר', 'גודל', 'מידה', 'בצבע', 'צבע', 'להזמנה', 'לנו', 'לי', 'יש', 'אנחנו', 'גמ', 'בסביבות',
]);
// צבעים: "שורש" ← שם קנוני. משווים גם לשמות הצבעים במוצר (product_variants.colorName)
const COLOR_STEMS = {
  'לבנ': 'לבן', 'שחור': 'שחור', 'זהב': 'זהב', 'זהוב': 'זהב', 'מוזהב': 'זהב', 'גולד': 'זהב', 'כספ': 'כסף', 'כסופ': 'כסף', 'מוכספ': 'כסף', 'סילבר': 'כסף',
  'אדומ': 'אדום', 'כחול': 'כחול', 'ירוק': 'ירוק', 'ורוד': 'ורוד', 'סגול': 'סגול', 'צהוב': 'צהוב', 'כתומ': 'כתום', 'חומ': 'חום', 'אפור': 'אפור',
  'שקופ': 'שקוף', 'נחוש': 'נחושת', 'בורדו': 'בורדו', 'תכל': 'תכלת', 'טורקיז': 'טורקיז', 'שמנ': 'שמנת', 'קרמ': 'שמנת', 'בז': 'בז\'',
};
const colorOf = (w) => COLOR_STEMS[stemOf(w)] || null;
// שמות הצבע של צבע במוצר: "זהב-נחושת" ← { זהב, נחושת }
function colorSetOf(colorName) {
  const out = new Set();
  for (const w of String(colorName || '').split(/[\s,.;:()\/\-–]+/)) { const c = w && colorOf(w); if (c) out.add(c); }
  return out;
}
// מילים של טקסט (שם מוצר או שורה): בלי פיצול בגרשיים (סכו"ם נשאר מילה אחת), אחרי נרמול
const wordsOf = (s) => String(s || '').split(/[\s,.;:()\/\-–—!?]+/).map(norm).filter((w) => w.length > 1 || isNum(w));

// פירוק שורה אחת. מחזיר { text, qty, unit: 'units' | 'packs' | null, guests, color, tokens, vague }
function parseLine(text) {
  const pre = String(text).split(REMOVED).join(' ') // הסימון של פרט אישי שנמחק – לא מילת חיפוש
    .replace(/[״]/g, '"').replace(/[׳]/g, '\'')
    .replace(/₪/g, ' ₪ ')
    .replace(/(^|\s)([לב])[-־]?(?=\d)/g, '$1$2 ')       // "ל-30" ← "ל 30", "ב-5" ← "ב 5"
    .replace(/(^|\s)[x×*✕](\d{1,5})(?=\s|$)/gi, '$1$2') // "x30" ← "30"
    .replace(/(^|\s)(\d{1,5})[x×*✕](?=\s|$)/gi, '$1$2'); // "30x" ← "30"
  const toks = pre.split(/\s+/).filter(Boolean).map((w) => w.replace(/^[(\-–]+|[)\-–.!?:]+$/g, '')).filter(Boolean);
  let qty = null; let unit = null; let guests = null; let color = null; let vague = false;
  const tokens = []; const raw = new Map();
  const isPeople = (w) => w && (PEOPLE.has(w) || (w.startsWith('ל') && PEOPLE.has(w.slice(1)))); // w – מנורמלת
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    const nw = norm(w);
    let num = null; let next = i + 1;
    if (isNum(w)) num = Number(w);
    else { const r = readNumberWords(toks, i); if (r) { num = r.value; next = r.next; } }
    if (num !== null) {
      const after = toks[next] !== undefined ? norm(toks[next]) : '';
      const prev = i > 0 ? norm(toks[i - 1]) : '';
      if (isPeople(after)) { guests = num; i = next; continue; }
      // מחיר שנכתב ברשימה ("ב-5 ₪") – מתעלמים ממנו. המחיר תמיד מהמסד
      if (CURRENCY.has(after)) { i = next; continue; }
      if (prev === '₪') continue;
      if (SIZE_WORDS.has(after) || prev === 'קוטר') { tokens.push(String(num)); if (SIZE_WORDS.has(after)) i = next; else i = next - 1; continue; }
      if (qty === null) {
        qty = num;
        if (PACK_WORDS.has(after)) { unit = 'packs'; i = next; } else if (UNIT_WORDS.has(after)) { unit = 'units'; i = next; } else { unit = 'units'; i = next - 1; }
        continue;
      }
      tokens.push(String(num)); i = next - 1; continue;
    }
    if (/^\d+([.,×]\d+)+$/.test(nw)) { tokens.push(nw); continue; } // מידה: 33×33, 1.40
    if (VAGUE_QTY.has(nw)) { vague = true; continue; }
    if (CURRENCY.has(nw) || PACK_WORDS.has(nw) || UNIT_WORDS.has(nw) || PEOPLE.has(nw) || STOP.has(nw)) continue;
    if (!fitsQuery(w)) continue; // מילה ארוכה מדי (במקור) – לא מילת חיפוש ולא נשלחת למסד
    const c = colorOf(w);
    if (c) { if (!color) color = c; continue; }
    for (const x of wordsOf(w)) {
      if (STOP.has(x) || (x.length === 1 && !isNum(x)) || x.length > MAX_WORD) continue;
      tokens.push(x);
      if (!raw.has(x)) raw.set(x, wordsOf(w).length === 1 ? w : x); // המילה כמו שנכתבה (עם גרשיים) – לשאילתה במסד
    }
  }
  const uniq = [...new Set(tokens)];
  return { text, qty, unit: qty === null ? null : unit, guests, color, tokens: uniq, raw: uniq.map((t) => raw.get(t) || t), vague };
}

// צורות של מילה לחיפוש במסד (keywords כמו שהם נשמרים: מהשם, עם גרשיים או בלי, יחיד ורבים)
function formsOf(raw) {
  return formsAll(raw).filter(fitsQuery); // אף ערך ארוך מדי לא נשלח למסד
}
function formsAll(raw) {
  const out = [];
  const r = String(raw).toLowerCase();
  out.push(r);
  if (/["׳״']/.test(r)) { out.push(r.replace(/["׳״']/g, ''), r.replace(/"/g, '״')); for (const p of r.split(/["׳״']/)) if (p.length > 1) out.push(p); }
  const n = norm(r);
  if (/^[\d.,×]+$/.test(n)) return [...new Set(out.concat([n, n.replace(/×/g, 'x')]))];
  const s = T.stem(n);
  out.push(toFinal(n), toFinal(s), s + 'ה', s + 'ת', s + 'ות', s + 'ים');
  if (/^[והלב]/.test(n) && n.length > 3) { const t = T.stem(n.slice(1)); out.push(toFinal(n.slice(1)), toFinal(t), t + 'ה', t + 'ת', t + 'ות', t + 'ים'); }
  return [...new Set(out)].filter((x) => x.length > 1 || /^\d$/.test(x));
}

// "שורשי" המוצר: מהשם ומ-keywords
function productStems(p) {
  const out = new Set();
  const add = (w) => { const n = norm(w); if (!n) return; out.add(/^[\d.,×]+$/.test(n) ? n.replace(/x/g, '×') : T.stem(n)); };
  for (const w of wordsOf(p.name)) add(w);
  if (Array.isArray(p.keywords)) for (const k of p.keywords) if (typeof k === 'string') for (const w of wordsOf(k)) add(w);
  return out;
}
// כמה ממילות השורה יש במוצר (גם בלי אות שימוש בהתחלה: "ומפיות" ← "מפיות")
function nameScore(tokens, stems) {
  let n = 0;
  for (const t of tokens) {
    const s = /^[\d.,×]+$/.test(t) ? t : T.stem(t);
    if (stems.has(s) || (/^[והלב]/.test(t) && t.length > 3 && stems.has(T.stem(t.slice(1))))) n++;
  }
  return n;
}

// ---------------------------------------------------------------------------------------------
// חלק 2: חיפוש מוצרים (משותף לעוזר, 3.7). בלי מחירים.
// ---------------------------------------------------------------------------------------------
// query: { tokens, color } (מ-parseLine). cache: Map משותף לכל השורות בבקשה (אותה שאילתה לא נקראת פעמיים).
// מחזיר מועמדים מדורגים: { productId, variantId, name, colorName, unitsPerPack, score, colorScore, _p } – _p ו-_priority פנימיים בלבד.
async function searchProducts(db, query, cache) {
  const cacheMap = cache || new Map();
  const tokens = query.tokens || [];
  if (!tokens.length) return [];
  // 1. שאילתה לכל אחת מ-3 המילים הראשונות (כדי שמילה נדירה כמו "יין" תמצא גם בקטלוג גדול)
  const found = new Map();
  const raws = query.raw || tokens;
  for (const t of raws.slice(0, QUERY_TOKENS)) {
    const forms = formsOf(t).slice(0, FORMS_PER_QUERY);
    if (!forms.length) continue;
    const key = 'q:' + forms.join('|');
    if (!cacheMap.has(key)) cacheMap.set(key, db.collection('products').where('keywords', 'array-contains-any', forms).limit(PER_TOKEN_LIMIT).get());
    const snap = await cacheMap.get(key);
    for (const d of snap.docs) if (!found.has(d.id)) found.set(d.id, d);
  }
  const cands = [...found.values()]
    .filter((d) => d.get('active') === true && d.get('soldOutAll') !== true)
    .map((d) => { const p = d.data(); const st = productStems(p); return { productId: d.id, _p: p, score: nameScore(tokens, st), head: nameScore(tokens.slice(0, 1), st) > 0 }; })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || (a._p.sortOrder ?? 1e9) - (b._p.sortOrder ?? 1e9) || (a.productId < b.productId ? -1 : 1))
    .slice(0, TOP_CHECK);
  if (!cands.length) return [];
  // 2. צבעים ועדיפות ידנית – רק למועמדים המובילים
  const costKey = (id) => 'c:' + id;
  const need = cands.filter((c) => !cacheMap.has(costKey(c.productId)));
  if (need.length) {
    const snaps = db.getAll(...need.map((c) => db.doc('product_costs/' + c.productId)));
    need.forEach((c, i) => cacheMap.set(costKey(c.productId), snaps.then((all) => all[i])));
  }
  for (const c of cands) {
    const cs = await cacheMap.get(costKey(c.productId));
    const pr = cs && cs.exists ? cs.get('assistantPriority') : null;
    c._priority = Number.isInteger(pr) && pr >= 0 && pr <= 3 ? pr : 0;
    const vKey = 'v:' + c.productId;
    if (!cacheMap.has(vKey)) cacheMap.set(vKey, db.collection(`products/${c.productId}/product_variants`).limit(VARIANT_SCAN).get());
    const vs = await cacheMap.get(vKey);
    const avail = [...vs.docs].filter((v) => v.get('soldOut') !== true).sort((x, y) => (x.id < y.id ? -1 : 1));
    // הציון לצבע: 2 = שם הצבע זהה, 1 = שם הצבע מכיל אותו (למשל "זהב-נחושת"), 0 = אין
    let best = null; let bestScore = -1;
    for (const v of avail) {
      const set = colorSetOf(v.get('colorName'));
      const s = !query.color ? 0 : (set.size === 1 && set.has(query.color) ? 2 : (set.has(query.color) ? 1 : 0));
      if (s > bestScore) { best = v; bestScore = s; }
    }
    if (vs.empty) { c.variantId = null; c.colorName = null; c.colorScore = 0; c._ok = true; continue; }
    c._ok = !!best;
    c.variantId = best ? best.id : null;
    c.colorName = best ? (best.get('colorName') || null) : null;
    c.colorScore = Math.max(0, bestScore);
  }
  return cands.filter((c) => c._ok)
    .sort((a, b) => b.score - a.score || b.colorScore - a.colorScore || b._priority - a._priority
      || (a._p.sortOrder ?? 1e9) - (b._p.sortOrder ?? 1e9) || (a.productId < b.productId ? -1 : 1))
    .map((c) => ({ productId: c.productId, variantId: c.variantId, name: c._p.name || null, colorName: c.colorName, unitsPerPack: Number.isInteger(c._p.unitsPerPack) && c._p.unitsPerPack >= 1 ? c._p.unitsPerPack : 1, score: c.score, colorScore: c.colorScore, head: c.head, _priority: c._priority }));
}
// מה שמותר להחזיר מהחיפוש (לעוזר): בלי ציונים ובלי עדיפות
const searchView = (c) => ({ productId: c.productId, variantId: c.variantId, name: c.name, colorName: c.colorName, unitsPerPack: c.unitsPerPack });

// ---------------------------------------------------------------------------------------------
// חלק 3: הגבלת קצב (5 בשעה ו-10 ביום לכל מבקר)
// ---------------------------------------------------------------------------------------------
const hashKey = (k) => crypto.createHash('sha256').update('list_to_cart|' + k).digest('hex').slice(0, 32);
const rateIds = (request) => { const h = hashKey(deviceKey(request)); return { hour: 'rate_list_to_cart_h_' + h, day: 'rate_list_to_cart_d_' + h }; };
const limitOf = (v, def) => (Number.isInteger(v) && v >= 1 && v <= 10000 ? v : def);
// 3.6ב: באותה טרנזקציה גם תקרה כללית לכל האתר (limits.listToCartSitePerHour), שלא תלויה ב-IP – כי ה-IP ניתן לזיוף.
async function takeListSlot(db, request, nowMs) {
  const ids = rateIds(request);
  const hRef = db.doc('ai_usage/' + ids.hour); const dRef = db.doc('ai_usage/' + ids.day);
  const sRef = VL.siteRef(db, 'list_to_cart');
  await db.runTransaction(async (tx) => {
    const [m, hs, ds, ss] = await Promise.all([tx.get(db.doc('settings/manager')), tx.get(hRef), tx.get(dRef), tx.get(sRef)]);
    const perHour = limitOf(m.exists ? m.get('limits.listToCartPerHour') : null, DEFAULT_PER_HOUR);
    const perDay = limitOf(m.exists ? m.get('limits.listToCartPerDay') : null, DEFAULT_PER_DAY);
    const win = (s, len) => {
      const start = s.exists && Number.isFinite(s.get('windowStart')) ? s.get('windowStart') : 0;
      const open = nowMs - start < len && start <= nowMs + 60000;
      return { start: open ? start : nowMs, count: open && Number.isInteger(s.get('count')) ? s.get('count') : 0 };
    };
    const h = win(hs, HOUR_MS); const d = win(ds, DAY_MS);
    if (h.count >= perHour) {
      const minutes = Math.max(1, Math.ceil((h.start + HOUR_MS - nowMs) / 60000));
      throw new HttpsError('resource-exhausted', `אפשר לשלוח עד ${perHour} רשימות בשעה. נסו שוב בעוד ${minutes} דקות, או הוסיפו מוצרים ידנית מהמדף`, { reason: 'rate-limited-hour', limit: perHour });
    }
    if (d.count >= perDay) {
      throw new HttpsError('resource-exhausted', `אפשר לשלוח עד ${perDay} רשימות ביום. נסו שוב מחר, או הוסיפו מוצרים ידנית מהמדף`, { reason: 'rate-limited-day', limit: perDay });
    }
    VL.siteTakeTx(tx, sRef, 'list_to_cart', VL.siteStateOf(ss, nowMs), VL.siteLimitOf(m, 'list_to_cart'), nowMs);
    const at = new Date(nowMs).toISOString();
    tx.set(hRef, { kind: 'list_to_cart_hour', windowStart: h.start, count: h.count + 1, updatedAt: at });
    tx.set(dRef, { kind: 'list_to_cart_day', windowStart: d.start, count: d.count + 1, updatedAt: at });
  }).catch((e) => { throw VL.busyOnConflict(e); });
}

// מספר הקריאות המרבי מהמסד בבקשה אחת (הערכה לפי התקרות; שאילתה ריקה = קריאה אחת).
// קבוע: הגבלת קצב 3, זיהוי הקונה 3, הגדרות 2. לכל שורה: 3 שאילתות × 10, עדיפות 4, צבעים 4 × 10,
// ומחירים ל-3 מוצרים × 5 (מוצר, כלל, 2 מחירי סיטונאי, צבע) ב-computeTableSet.
function worstCaseReads() {
  const fixed = 4 + 3 + 2; // 3.6ב: הגבלת קצב 4 (הגדרות, שעה, יום, מונה האתר)
  const perLine = QUERY_TOKENS * PER_TOKEN_LIMIT + TOP_CHECK + TOP_CHECK * VARIANT_SCAN + CHOICES * 5;
  return { fixed, perLine, core: MAX_LINES * perLine, total: fixed + MAX_LINES * perLine };
}

// ---------------------------------------------------------------------------------------------
// חלק 4: הרכבת התשובה
// ---------------------------------------------------------------------------------------------
// כמות לשורה: { packs, units, source } או null אם לא תקינה
function packsForLine(parsed, line, defaultMargin) {
  const per = line.unitsPerPack;
  if (parsed.guests !== null) {
    if (!(parsed.guests >= 1 && parsed.guests <= MAX_GUESTS)) return null;
    // כלל הכמות של "תכין לי שולחן". מוצר בלי כלל – יחידה לכל אורח (הנחה)
    const q = line.rule ? T.quantityFor(line.rule, parsed.guests, per, defaultMargin) : { units: parsed.guests, packs: T.packsFor(parsed.guests, per) };
    return q ? { packs: q.packs, units: q.units, source: 'guests' } : null;
  }
  if (parsed.qty === null) return { packs: 1, units: per, source: 'default' };
  if (!(parsed.qty >= 1 && parsed.qty <= MAX_UNITS)) return null;
  if (parsed.unit === 'packs') return { packs: parsed.qty, units: parsed.qty * per, source: 'packs' };
  return { packs: T.packsFor(parsed.qty, per), units: parsed.qty, source: 'units' };
}

// הלב, בלי הגבלת קצב (גם לבדיקת מספר הקריאות). items – מ-splitItems. buyer – T.resolveBuyer. settings – T.loadSettings.
async function listToCartCore(db, buyer, items, settings) {
  const cache = new Map();
  const parsed = items.map(parseLine);
  const found = [];
  for (const p of parsed) found.push(await searchProducts(db, p, cache));
  // מחירים: computeTableSet פעם אחת לכל המוצרים (עד 50 בכל קריאה), עם מספר אורחים 1 – החבילות מחושבות כאן לכל שורה
  const wanted = new Map();
  found.forEach((cs) => cs.slice(0, CHOICES).forEach((c) => wanted.set(`${c.productId}|${c.variantId || ''}`, { productId: c.productId, variantId: c.variantId })));
  const priced = new Map();
  const all = [...wanted.values()];
  for (let i = 0; i < all.length; i += T.MAX_ITEMS) {
    const r = await T.computeTableSet(db, buyer, all.slice(i, i + T.MAX_ITEMS), 1, settings, { alternatives: false });
    for (const l of r.lines) if (!l.soldOut) priced.set(`${l.productId}|${l.variantId || ''}`, l);
  }
  const lines = parsed.map((p, index) => {
    const base = { index, text: p.text, guests: p.guests, colorRequested: p.color, quantity: { value: p.guests !== null ? p.guests : p.qty, unit: p.guests !== null ? 'guests' : p.unit, guessed: p.guests === null && p.qty === null } };
    if (!p.tokens.length) return Object.assign(base, { status: 'not_found', reason: 'no-product-words', choice: null, alternatives: [] });
    const opts = [];
    for (const c of found[index]) {
      if (opts.length >= CHOICES) break;
      if (opts.length && opts[0].c.head && !c.head) continue; // חלופה – רק עם אותו שם מוצר
      const l = priced.get(`${c.productId}|${c.variantId || ''}`);
      if (!l) continue;
      // כמות לא תקינה (למשל יותר מ-1,000 אורחים) ← חבילה אחת, והשורה "לא בטוחים"
      const q = packsForLine(p, l, settings.defaultMarginPercent) || { packs: 1, units: l.unitsPerPack, source: 'default', bad: true };
      opts.push({ c, bad: q.bad === true, view: { productId: l.productId, variantId: l.variantId, name: l.name, colorName: l.colorName, unitsPerPack: l.unitsPerPack, units: q.units, packs: q.packs, unitPrice: sh(l.unit), lineTotal: sh(l.unit * q.packs) } });
    }
    if (!opts.length) return Object.assign(base, { status: 'not_found', reason: 'no-match', choice: null, alternatives: [] });
    const best = opts[0];
    let status = 'matched'; let reason = null;
    if (best.c.score < p.tokens.length) { status = 'uncertain'; reason = 'partial-match'; }
    if (p.color && best.c.colorScore === 0) { status = 'uncertain'; reason = 'color-unavailable'; }
    if (best.view.packs > MAX_PACKS) { status = 'uncertain'; reason = 'too-many'; }
    if (best.bad) { status = 'uncertain'; reason = 'bad-quantity'; }
    return Object.assign(base, { status, reason, choice: best.view, alternatives: opts.slice(1).map((o) => o.view) });
  });
  return { lines, pricesIncludeVat: buyer.kind !== 'wholesale' };
}

// =============================================================================================
// listToCart – גולש ולקוח. קלט: { text }. פלט: { provider, removedPersonalInfo, pricesIncludeVat, lines[] }
// =============================================================================================
// שגיאה לא צפויה לא חוזרת כ-INTERNAL באנגלית: הודעה בעברית, בלי פרטים פנימיים (סבב 2). שגיאות HttpsError עוברות כמו שהן.
async function listToCart(request) {
  try {
    return await listToCartInner(request);
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    throw new HttpsError('internal', 'לא הצלחנו לקרוא את הרשימה. נסו שוב, או הוסיפו מוצרים ידנית מהמדף', { reason: 'list-failed' });
  }
}
async function listToCartInner(request) {
  const input = U.safeInput(request);
  const rawLines = validateText(input);
  const st = parserState();
  if (st.error) throw new HttpsError('failed-precondition', st.error.message, { reason: st.error.reason });
  const scrubbed = scrubPersonal(rawLines.join('\n'));
  const items = splitItems(scrubbed.text.split('\n'));
  const db = getFirestore();
  await takeListSlot(db, request, Date.now());
  const buyer = await T.resolveBuyer(db, request);
  const settings = await T.loadSettings(db);
  const r = await listToCartCore(db, buyer, items, settings);
  return { provider: st.provider, removedPersonalInfo: scrubbed.removed > 0, pricesIncludeVat: r.pricesIncludeVat, lines: r.lines };
}

module.exports = {
  listToCart,
  // לשימוש 3.7 (העוזר) ולבדיקות
  searchProducts, searchView, fitsQuery, MAX_WORD_BYTES, listToCartCore, parseLine, splitItems, validateText, scrubPersonal, formsOf, parserState,
  takeListSlot, rateIds, worstCaseReads, readNumberWords, colorSetOf, productStems, nameScore,
  MAX_CHARS, MAX_LINES, DEFAULT_PER_HOUR, DEFAULT_PER_DAY, REMOVED, C,
};
