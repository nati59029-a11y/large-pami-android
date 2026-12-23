'use strict';
// תמחור מחשבונית ספק (משימה 2026-11-12_תמחור-חשבונית-ספק, שלב 1; החלטות המשתמש 12.11.2026).
// כל הנתיבים תחת b/{bizId}/ (או בשורש ללארג' פעמי במצב legacy – T.tdb()). כל כתיבה רק כאן; מהאפליקציה – קריאה לפי החוקים.
//
//   pinv/{id}  { st:'new'|'done'|'void', src:'scan'|'worker', sup, supId?, inv, date, by, byName, at, upd, n,
//                lines:[{ n, bc?, sku?, qty, unit:'u'|'pk'|'ct', pk?, ct?, cost?, raw?, chk? (הסיבה לסימון "לבדיקה"),
//                         pid? (מוצר קיים לעדכון), nw? (נבחר "מוצר חדש"), skip?, price? (לצרכן כולל מע"מ), wp? (סיטונאי לפני מע"מ),
//                         wpSrc?: 'stock'|'auto'|'man', cto? }],
//                lk?: { uid, name, t } (בטיפול), fin?: { by, name, t, rq, add, upd, void? }, np? (חלקי הצילום), img? }
//   pinv/{id}/p/{k} { data } – צילום החשבונית בחלקים (piImg, שלב 4)
//   rev – גרסת השורות (סבב 1 לשלב 4): עולה בכל piDraft / piFinish. piClaim מחזיר אותה; piDraft / piFinish מקבלים את ה-rev שהמסך טען,
//     ונדחים ב-'conflict' אם השתנה – כך מסך ישן (נעילה שפגה, מישהו אחר ערך ויצא, או אותו משתמש במכשיר אחר) לא דורס עבודה של אחר.
//
// חוזה השורה (תיקון סבב 1, ליקוי 1): qty ו-cost הם תמיד ביחידת מלאי (מארז; החלטה 3) – qty = מספר המארזים שנכנסים למלאי,
//   cost = עלות מארז לפני מע"מ. ההמרה מקרטונים (קרטונים × ct, מחיר קרטון ÷ ct) נעשית במכשיר לפני השליחה (www/pricing-lines.js,
//   PricingCalc.unitCost). unit = מה שהיה כתוב בחשבונית – מידע להצגה בלבד; השרת לא ממיר לפיו (אחרת – המרה כפולה).
// piCreate שומר רק שדות זיהוי (CREATE_KEYS); pid / מחירים / סימונים – רק מהמסך של מי שמטפל (piDraft / piFinish).
// מי: piCreate – כל איש צוות (גם עובד בלי prc ששולח חשבונית). כל השאר – מנהל, או עובד עם מתג prc ("עדכון מחירים ומלאי", כבוי כברירת מחדל).
// תוספת: מדף (shelf) או הזמנות (orders). בלי הזמנות (מדף בלבד) – אין מלאי בענן: piFinish רק סוגר את החשבונית.
// נעילה (החלטה 6): piClaim נועל; כל פעילות (piBeat / piDraft) מחדשת. 30 דקות בלי פעילות = משתחרר. אין שחרור כפוי –
//   גם מנהל לא עורך, לא סוגר ולא מבטל (piVoid) חשבונית שנעולה אצל מישהו אחר; רק המחזיק משחרר (piRelease) או התפוגה.
// זיהוי מוצר קיים (תוספת א'): ברקוד + ספק. piClaim מחזיר לכל שורה הצעה (m) ו"קיים אצל ספק אחר" (oth) – לא מקשר לבד:
//   piFinish מעדכן רק מוצר שהמסך שלח בשורה (pid). שורה בלי pid = מוצר חדש. עלות קודמת ושינוי עלות (תוספת ב') – cch.
// סיום (החלטה 4): מחיר לצרכן, סיטונאי, עלות (נשמרת כולל מע"מ, כמו היום), מארז/קרטון, cto, מוצרים חדשים, והוספת הכמויות למלאי
//   (q += כמות, stockLog why:'pinv'). מזהה בקשה (reqId) – ניסיון חוזר לא מוסיף פעמיים. הכתיבה למוצר – prodClean/prodPut של saveProduct.

const crypto = require('crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const { FieldValue, FieldPath } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const { requireStaff, inputObject, hasPerm } = require('./lib/roles');
const PC = require('./lib/pricing-calc');
const PM = require('./lib/prod-match');
const O = require('./orders')._core;

const { bad, deny, pre } = O;
const LOCK_MS = 30 * 60 * 1000; // החלטה 6
const MAX_LINES = 100;
const BC_RE = /^[0-9A-Za-z-]{3,30}$/;
const DATE_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const UNITS = ['u', 'pk', 'ct'];
const WP_SRC = ['stock', 'auto', 'man'];
const LINE_KEYS = ['n', 'bc', 'sku', 'qty', 'unit', 'pk', 'ct', 'cost', 'raw', 'chk', 'pid', 'nw', 'skip', 'price', 'wp', 'wpSrc', 'cto', 'nm', 'cat', 'sub', 'dn', 'dnN', 'up', 'rc', 'dk', 'dt', 'bg', 'bx']; // cat/sub – 26.11.2026: קטגוריה (חובה) ותת קטגוריה (רשות) למוצר חדש
// dn / dnN / up – 29.11.2026 (חיסכון לפי עובד וממתין לזיכויים): dn = כרטיס העובד (משכורות) שהוריד את המחיר, dnN = שמו כפי שהמסך ראה;
//   up = 'ok' (המחיר עלה במודע) | 'cr' (צריך חשבונית זיכוי). השרת קובע בעצמו אם העלות ירדה / עלתה (מול העלות במלאי בזמן הסיום)
const UP_VALS = ['ok', 'cr'];
// rc / dk / dt / bg – 15.12.2026 (מבצעים בקנייה, PC.dealPlan): rc = עלות רגילה ליחידת מלאי לפני מע"מ, dk = סוג (pct / man / bon / fix),
//   dt = הערה ("בזכות כפיות ומזלגות"), bg = קבוצת בונוס 1–9. piClaim מחזיר dl: 1 – הסימן לאפליקציה שהשרת מכיר אותם
const DK_VALS = ['pct', 'man', 'bon', 'fix'];
const CREATE_KEYS = ['n', 'bc', 'sku', 'qty', 'unit', 'pk', 'ct', 'cost', 'raw', 'chk', 'bx']; // bx – 15.12.2026: מיקום השורה בצילום [עמוד, למעלה, למטה] (0–1000) // piCreate: שדות זיהוי בלבד (ליקוי 2)
const NAME_MAX = 60; // כמו שם מוצר ב-saveProduct (prodClean) – ליקוי 5
// שינוי שם וכינויים (משימה 2026-11-14, שלב 2 חלק א'; תשובות 46–54): בשורה nm = "שם במלאי". piFinish: השם החדש הופך לראשי,
//   והשם הקודם במלאי + השם בחשבונית נשמרים בכינויים (prod.al) – בלי כפילות (השוואה אחרי נרמול, PM.key). כינוי ששווה לשם החדש יוצא
//   מהרשימה (הוא עכשיו השם הראשי). מוצר חדש עם nm שונה מהשם בחשבונית – השם בחשבונית נשמר ככינוי. בלי nm – שום דבר לא משתנה.
//   matches(): שורה בלי ברקוד שהשם שלה הוא כינוי של מוצר (של אותו ספק, או מוצר בלי ספק) – הצעה k:'al' ("לבדוק"), כמו התאמת שם.
const AL_MAX = 200; // תקרה טכנית בלבד (גודל המסמך). מעבר לה – הכינויים הישנים ביותר יוצאים
function alMerge(cur, add, name) {
  const nk = PM.key(name), seen = new Set([nk]), out = [];
  for (const a of (Array.isArray(cur) ? cur : []).concat(add)) {
    if (typeof a !== 'string') continue;
    const v = a.trim().slice(0, NAME_MAX), k = PM.key(v);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(v);
  }
  return out.slice(-AL_MAX);
}

// ---------- הרשאות ----------
function feats(w) {
  const f = (w.biz && w.biz.features) || {};
  w.shelf = f.shelf === true; w.ord = f.orders === true;
  if (!w.shelf && !w.ord) throw pre('feature-off', 'התוספת "מדף" או "הזמנות" לא מופעלת בעסק שלך. פנו לספק.');
  const nm = w.staff && typeof w.staff.get === 'function' && typeof w.staff.get('name') === 'string' ? w.staff.get('name') : '';
  w.uname = String(nm || (w.role === 'manager' ? 'מנהל' : 'עובד')).slice(0, 60);
  return w;
}
// מנהל, או עובד פעיל עם prc
async function pw(request) {
  const w = feats(await requireStaff(request));
  if (!hasPerm(w, 'prc')) throw deny('no-perm', 'אין לך הרשאה לעדכון מחירים ומלאי. פנה למנהל.');
  return O.withBr(w);
}

// ---------- ניקוי קלט ----------
// טקסט מזיהוי (שם ספק / שם מוצר / מספר חשבונית): בלי תווי בקרה; רצף של 8 ספרות ומעלה (מספר כרטיס אפשרי) – נמחק ולא נשמר
function soft(v, max) {
  if (typeof v !== 'string' && typeof v !== 'number') return '';
  let s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (O.digRun(s) >= 8) s = s.replace(/\d[\d\s\-–—־./]*\d/g, (m) => (m.replace(/\D/g, '').length >= 8 ? '' : m)).replace(/\s+/g, ' ').trim();
  if (O.digRun(s) >= 8) s = s.replace(/\d/g, '').replace(/\s+/g, ' ').trim();
  return s.slice(0, max);
}
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
// שורה. strict = מהמסך (piDraft / piFinish): ערך לא תקין נדחה עם מספר השורה. אחרת (piCreate, מהזיהוי) – ערך לא תקין פשוט לא נשמר.
function cleanLine(l, i, strict) {
  const no = `שורה ${i + 1}: `;
  const fail = (reason, msg) => { if (strict) throw bad(reason, no + msg); };
  if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', no + 'לא תקינה');
  for (const k of Object.keys(l)) if (!LINE_KEYS.includes(k)) throw bad('bad-field', no + 'שדה לא מוכר: ' + String(k).slice(0, 30));
  const o = { n: soft(l.n, NAME_MAX), qty: 0, unit: UNITS.includes(l.unit) ? l.unit : 'u' };
  if (l.unit != null && !UNITS.includes(l.unit)) fail('bad-unit', 'יחידה לא תקינה');
  if (l.bc != null && l.bc !== '') { const b = String(l.bc).trim(); if (BC_RE.test(b)) o.bc = b; else fail('bad-barcode', 'ברקוד: ספרות/אותיות, 3 עד 30'); }
  if (l.sku != null && l.sku !== '') { const k = soft(l.sku, 30); if (k) o.sku = k; }
  if (l.raw != null && l.raw !== '') { const r = soft(l.raw, 200); if (r) o.raw = r; }
  if (l.chk != null && l.chk !== '') { const c = soft(l.chk, 120); if (c) o.chk = c; }
  if (l.qty != null && l.qty !== '') {
    if (isNum(l.qty) && l.qty >= 0 && l.qty <= 100000) o.qty = O.r3(l.qty); else fail('bad-qty', 'כמות לא תקינה');
  }
  for (const k of ['pk', 'ct']) {
    if (l[k] == null || l[k] === '' || l[k] === 0) continue;
    if (isNum(l[k]) && Number.isInteger(l[k]) && l[k] > 0 && l[k] <= 100000) o[k] = l[k]; else fail('bad-qty', (k === 'pk' ? 'כמות במארז' : 'כמות בקרטון') + ': מספר שלם');
  }
  for (const [k, lb] of [['cost', 'עלות'], ['price', 'מחיר'], ['wp', 'מחיר סיטונאי']]) {
    if (l[k] == null || l[k] === '') continue;
    if (isNum(l[k]) && l[k] >= 0 && l[k] <= 1000000) o[k] = Math.round(l[k] * 100) / 100; else fail('bad-price', lb + ': מספר בין 0 ל-1,000,000');
  }
  if (l.wpSrc != null && l.wpSrc !== '') { if (WP_SRC.includes(l.wpSrc)) o.wpSrc = l.wpSrc; else fail('bad-field', 'מקור סיטונאי לא תקין'); }
  for (const k of ['cto', 'nw', 'skip']) {
    if (l[k] == null) continue;
    if (typeof l[k] === 'boolean') { if (l[k] || k === 'cto') o[k] = l[k]; } else fail('bad-field', 'סימון חייב להיות כן/לא');
  }
  if (l.pid != null && l.pid !== '') { if (typeof l.pid === 'string' && O.ID_RE.test(l.pid)) o.pid = l.pid; else fail('bad-id', 'מוצר לא תקין'); }
  if (l.nm != null && l.nm !== '') { if (typeof l.nm === 'string') { const v = soft(l.nm, NAME_MAX); if (v) o.nm = v; } else fail('bad-field', 'שם במלאי לא תקין'); }
  for (const k of ['cat', 'sub']) if (l[k] != null && l[k] !== '') { if (typeof l[k] === 'string' && O.ID_RE.test(l[k])) o[k] = l[k]; else fail('bad-cat', 'קטגוריה לא תקינה'); }
  if (o.sub && !o.cat) delete o.sub;
  if (l.dn != null && l.dn !== '') { if (typeof l.dn === 'string' && O.ID_RE.test(l.dn)) o.dn = l.dn; else fail('bad-emp', 'עובד לא תקין'); }
  if (o.dn && l.dnN != null && l.dnN !== '') { const v = soft(l.dnN, NAME_MAX); if (v) o.dnN = v; }
  if (l.up != null && l.up !== '') { if (UP_VALS.includes(l.up)) o.up = l.up; else fail('bad-field', 'בחירה לא תקינה בעליית מחיר'); }
  if (l.rc != null && l.rc !== '') { if (isNum(l.rc) && l.rc >= 0 && l.rc <= 1000000) o.rc = Math.round(l.rc * 100) / 100; else fail('bad-price', 'עלות רגילה: מספר בין 0 ל-1,000,000'); }
  if (l.dk != null && l.dk !== '') { if (DK_VALS.includes(l.dk)) o.dk = l.dk; else fail('bad-field', 'סוג מבצע לא תקין'); }
  if (l.dt != null && l.dt !== '') { const v = soft(l.dt, NAME_MAX); if (v) o.dt = v; }
  if (l.bx != null) { const b = l.bx; if (Array.isArray(b) && b.length === 3 && b.every((v) => Number.isInteger(v)) && b[0] >= 0 && b[0] <= 7 && b[1] >= 0 && b[2] <= 1000 && b[1] < b[2]) o.bx = b.slice(); else fail('bad-field', 'מיקום שורה לא תקין'); }
  if (l.bg != null && l.bg !== '' && l.bg !== 0) { if (Number.isInteger(l.bg) && l.bg >= 1 && l.bg <= 9) o.bg = l.bg; else fail('bad-field', 'קבוצת בונוס: 1 עד 9'); }
  return o;
}
function cleanLines(v, strict, allowEmpty, keys) {
  if (v == null && allowEmpty) return [];
  if (!Array.isArray(v) || v.length > MAX_LINES || (!allowEmpty && !v.length)) throw bad('bad-lines', `שורות: ${allowEmpty ? 0 : 1} עד ${MAX_LINES}`);
  return v.map((l, i) => {
    const o = cleanLine(l, i, strict);
    if (keys) for (const k of Object.keys(o)) if (!keys.includes(k)) delete o[k]; // piCreate – מה שאינו זיהוי לא נשמר
    return o;
  });
}
// כותרת: ספק, מספר חשבונית, תאריך (רק מה שנשלח)
function cleanHdr(input) {
  const h = {};
  if (input.sup !== undefined) h.sup = soft(input.sup, 60);
  if (input.inv !== undefined) h.inv = soft(input.inv, 30);
  if (input.date !== undefined) {
    if (input.date === '' || input.date == null) h.date = '';
    else if (typeof input.date === 'string' && DATE_RE.test(input.date)) h.date = input.date;
    else throw bad('bad-date', 'תאריך לא תקין');
  }
  if (input.supId !== undefined) {
    if (input.supId === '' || input.supId == null) h.supId = '';
    else if (typeof input.supId === 'string' && O.ID_RE.test(input.supId)) h.supId = input.supId;
    else throw bad('bad-id', 'ספק לא תקין');
  }
  return h;
}

// ---------- נעילה ----------
const fresh = (lk, now) => !!lk && typeof lk.t === 'number' && now - lk.t < LOCK_MS;
const lockedErr = (lk) => pre('locked', `החשבונית בטיפול של ${lk.name || 'משתמש אחר'}`);
function open(s) {
  if (!s.exists) throw new HttpsError('not-found', 'החשבונית לא נמצאה', { reason: 'no-pinv' });
  const d = s.data() || {};
  if (d.st !== 'new') throw pre('closed', 'החשבונית כבר טופלה');
  return d;
}
// רק מי שמחזיק בנעילה (גם אם פגה ואף אחד אחר לא נכנס בינתיים)
function holder(d, w, now) {
  if (d.lk && d.lk.uid === w.uid) return;
  if (fresh(d.lk, now)) throw lockedErr(d.lk);
  throw pre('not-locked', 'צריך להיכנס לחשבונית מחדש');
}
const lockOf = (w, now) => ({ uid: w.uid, name: w.uname, t: now });
const revOf = (d) => (Number.isInteger(d.rev) && d.rev >= 0 ? d.rev : 0);
function revIn(input) {
  if (!Number.isInteger(input.rev) || input.rev < 0) throw bad('bad-rev', 'גרסת החשבונית חסרה – צריך להיכנס לחשבונית מחדש');
  return input.rev;
}
const conflict = () => pre('conflict', 'עובד אחר ערך את החשבונית בינתיים – צריך לטעון אותה מחדש');

// ---------- זיהוי מוצר קיים: ברקוד + ספק ----------
const normSup = (s) => String(s || '').toLowerCase().replace(/בע["'״׳]?מ/g, '').replace(/\bltd\b/g, '').replace(/[^\p{L}\p{N}]/gu, '');
// שם מנורמל (תוספת ג'): אותיות קטנות, פיסוק = רווח, רווחים כפולים – אחד. השוואה מדויקת אחרי הנרמול (לא "דומה")
const normName = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const SUP_SCAN = 2000; // שורות בלי ברקוד: מוצרי הספק נטענים להשוואת שם מנורמל
// התאמה לכל שורה: { m: מוצר מוצע | null, k, oth: אותו ברקוד אצל ספק אחר }.
//   k: 'pid' (המשתמש בחר / כבר מקושר) | 'bc' (ברקוד + אותו ספק; nosup = למוצר אין ספק רשום) | 'sku' (בלי ברקוד: קוד פריט של אותו ספק)
//      | 'name' (בלי ברקוד: שם מנורמל של אותו ספק – לבדוק) | 'al' (בלי ברקוד: שם קודם / כינוי של מוצר של אותו ספק או בלי ספק – לבדוק) | 'otherSup' (רק אצל ספק אחר – לא מוצע) | '' (אין / המשתמש בחר "מוצר חדש", nw)
//   ההצעה לא נשמרת: piFinish מעדכן רק pid שהמסך שלח (המשתמש יכול לבטל ולהגדיר כמוצר חדש).
async function matches(db, d, vat) {
  const L = Array.isArray(d.lines) ? d.lines : [];
  const byBc = new Map(), bySku = new Map(), byName = new Map(), byId = new Map(), byAl = new Map();
  const add = (m, k, s) => { if (!m.has(k)) m.set(k, []); if (!m.get(k).some((x) => x.id === s.id)) m.get(k).push(s); };
  const q = async (field, vals, m, key) => {
    const u = [...new Set(vals.filter(Boolean))];
    for (let k = 0; k < u.length; k += 30) (await db.collection('prod').where(field, 'in', u.slice(k, k + 30)).get()).forEach((s) => add(m, key ? key(s.get(field)) : s.get(field), s));
  };
  const sup0 = normSup(d.sup);
  const sameSup = (s) => !!sup0 && normSup(s.get('sup')) === sup0;
  const noBc = L.filter((l) => !l.bc && !l.pid && !l.nw);
  await q('barcode', L.map((l) => l.bc), byBc);
  await q('sku', noBc.map((l) => l.sku), bySku);
  const alAdd = (s) => { const A = s.get('al'); if (Array.isArray(A)) for (const a of A) if (typeof a === 'string' && PM.key(a)) add(byAl, PM.key(a), s); };
  // כינויים: אותו טקסט בדיוק (array-contains-any, עד 30 בכל שאילתה) + כינויים של מוצרי הספק (למטה) אחרי נרמול
  const alN = [...new Set(noBc.map((l) => l.n).filter(Boolean))];
  for (let k = 0; k < alN.length; k += 30) (await db.collection('prod').where('al', 'array-contains-any', alN.slice(k, k + 30)).get()).forEach(alAdd);
  if (sup0 && noBc.some((l) => l.n)) {
    // שם מנורמל: השם המדויק + מוצרי הספק (השם כמו בחשבונית, עם / בלי "בע\"מ"). ספק שנרשם במלאי בכתיב אחר – רק לפי שם מדויק
    await q('name', noBc.map((l) => l.n), byName, normName);
    const base = String(d.sup).replace(/\s*בע["'״׳]?מ\.?\s*$/, '').trim();
    const sv = [...new Set([d.sup, base].concat(['בע"מ', 'בע״מ', 'בעמ', "בע'מ"].map((x) => base + ' ' + x)))];
    (await db.collection('prod').where('sup', 'in', sv).limit(SUP_SCAN).get()).forEach((s) => { add(byName, normName(s.get('name')), s); alAdd(s); });
  }
  const pids = [...new Set(L.map((l) => l.pid).filter(Boolean))];
  if (pids.length) (await db.getAll(...pids.map((p) => db.doc('prod/' + p)))).forEach((s) => { if (s.exists) byId.set(s.id, s); });
  const res = L.map((l) => {
    const bcL = l.bc ? byBc.get(l.bc) || [] : [];
    const oth = bcL.filter((s) => s.get('sup') && !sameSup(s));
    let m = null, k = '', nosup = false;
    if (l.pid) { m = byId.get(l.pid) || null; k = m ? 'pid' : ''; }
    else if (l.nw) k = '';
    else if (l.bc) {
      m = bcL.find(sameSup) || bcL.find((s) => !s.get('sup')) || null;
      if (m) { k = 'bc'; nosup = !m.get('sup'); } else if (oth.length) k = 'otherSup';
    } else {
      m = (l.sku && (bySku.get(l.sku) || []).find(sameSup)) || null;
      if (m) k = 'sku';
      else if (l.n && (m = (byName.get(normName(l.n)) || []).find(sameSup) || null)) k = 'name';
      else if (l.n && (m = ((A) => A.find(sameSup) || A.find((s) => !s.get('sup')) || null)(byAl.get(PM.key(l.n)) || []))) k = 'al';
    }
    return { m, k, nosup, oth: oth.filter((s) => !m || s.id !== m.id).slice(0, 5) };
  });
  const ids = [...new Set(res.flatMap((r) => (r.m ? [r.m.id] : []).concat(r.oth.map((s) => s.id))))];
  const cost = new Map(), wp = new Map();
  for (let k = 0; k < ids.length; k += 150) {
    const part = ids.slice(k, k + 150);
    (await db.getAll(...part.flatMap((p) => [db.doc(`prod/${p}/p/cost`), db.doc(`prod/${p}/p/ws`)]))).forEach((s) => {
      const p = s.ref.parent.parent.id;
      if (s.exists && isNum(s.get('cost'))) cost.set(p, s.get('cost'));
      if (s.exists && isNum(s.get('wp'))) wp.set(p, s.get('wp'));
    });
  }
  const view = (s) => {
    const x = s.data() || {};
    const c = cost.has(s.id) ? cost.get(s.id) : null;
    const o = { pid: s.id, name: x.name || '', al: Array.isArray(x.al) ? x.al.filter((a) => typeof a === 'string').slice(0, 20) : [], price: isNum(x.price) ? x.price : null, barcode: x.barcode || '', sup: x.sup || '', on: x.on !== false,
      pk: x.pk || null, ct: x.ct || null, cto: x.cto === true, q: x.q && typeof x.q === 'object' ? x.q : {}, cost: c, costx: c == null ? null : PC.noVat(c, vat),
      wp: wp.has(s.id) ? wp.get(s.id) : null, cat: typeof x.cat === 'string' ? x.cat : '', sub: typeof x.sub === 'string' ? x.sub : '' }; // cat/sub (2.12.2026): הקטגוריה הנוכחית – לבחירה גם במוצר קיים
    return o;
  };
  return res.map((r, i) => {
    const m = r.m ? view(r.m) : null;
    return { m, k: r.k, nosup: r.nosup, oth: r.oth.map((s) => { const v = view(s); return { pid: v.pid, name: v.name, sup: v.sup, price: v.price, costx: v.costx, wp: v.wp, cat: v.cat, sub: v.sub }; }),
      cch: m ? PC.costChange(L[i].cost, m.costx) : '' };
  });
}
async function vatOf(db, w) {
  if (!w.ord) return PC.VAT0;
  const c = await db.doc('ordcfg/main').get();
  const v = c.exists ? c.get('vat') : null;
  return isNum(v) && v >= 0 && v <= 100 ? v : PC.VAT0;
}

// ---------- חיסכון לפי עובד וממתין לזיכויים (29.11.2026, משימה 2026-11-29_חיסכון-עובדים-וזיכויים) ----------
// כל הסכומים לפני מע"מ, ליחידת מלאי, מעוגלים לאגורה (PC.ag). רק השרת קורא וכותב (בחוקים – סגור כברירת מחדל); מהאפליקציה – piSavList / piCredList / piCredClose.
//   psav/{pid}   { segs:[{ emp, name, hi, lo, at, pinv }], upd } – "חלקים" פעילים של ירידות מחיר: עובד emp הוריד את העלות מ-hi ל-lo.
//                ירידה נוספת של עובד אחר – חלק חדש; כל אחד שומר את החלק שלו (5→4 לראשון, 4→3.5 לשני).
//                "עלה במודע" (up 'ok') – כל חלק שה-lo שלו נמוך מהעלות החדשה נגמר (יוצא מהרשימה; מה שנצבר בספר נשאר).
//                "צריך זיכוי" (up 'cr') – העלות במלאי נשארת הקודמת והחלקים ממשיכים.
//   psavl/{pinv}_{שורה}_{חלק} { emp, name, pid, pn, sup, pinv, inv, date, ym, qty, hi, lo, unit, total, at } – ספר החיסכון: לכל קנייה
//                שבה העלות בפועל (החדשה, או הקודמת כשנבחר זיכוי) לא גבוהה מה-lo של חלק פעיל – (hi − lo) × כמות. גם החשבונית שבה נרשמה הירידה.
//                החודש (ym) – לפי תאריך החשבונית, ובלעדיו לפי יום הסגירה (שעון ישראל).
//   pcred/{pinv}_{שורה} { st:'open'|'done', sup, supId, pinv, inv, date, pid, pn, oldEx, newEx, qty, diffEx, diffInc, vat, at, by, byName,
//                cBy?, cName?, cAt?, note? } – ממתין לזיכוי: הפרש לפני מע"מ ואחרי מע"מ. "התקבל זיכוי" (piCredClose) – st:'done' + מספר חשבונית הזיכוי (רשות).
// המזהים קבועים (לפי החשבונית והשורה), כך שטרנזקציה שרצה שוב לא יוצרת כפילות; סיום כפול נעצר כבר ב-fin.rq / 'closed'.
const YM_RE = /^20\d{2}-(0[1-9]|1[0-2])$/;
const SAV_MONTHS = 24, SAV_MAX = 10000, CRED_MAX = 500, NOTE_MAX = 40;
const ilDay = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
const ymAdd = (ym, k) => { const [y, m] = ym.split('-').map(Number); const t = y * 12 + (m - 1) + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`; };
const sh2 = (a) => Math.round(a) / 100; // אגורות → שקלים
// כרטיסי העובדים במשכורות (קטגוריה מסוג עובד) כפי שהמנהל פרסם לעובדים (cfg/main, pubCfg): id → שם
async function empMap(db) {
  const m = new Map();
  try {
    const s = await db.doc('cfg/main').get();
    const j = s.exists && typeof s.get('data') === 'string' ? JSON.parse(s.get('data')) : null;
    for (const c of (j && Array.isArray(j.cats) ? j.cats : [])) {
      if (!c || c.beh !== 'emp' || !Array.isArray(c.subs)) continue;
      for (const x of c.subs) if (x && typeof x.id === 'string' && O.ID_RE.test(x.id)) m.set(x.id, soft(x.name, NAME_MAX) || 'עובד');
    }
  } catch (e) { /* הגדרות פגומות – שם מהמסך */ }
  return m;
}
const segsOf = (sd) => (sd && sd.exists && Array.isArray(sd.get('segs')) ? sd.get('segs') : [])
  .filter((g) => g && typeof g.emp === 'string' && isNum(g.hi) && isNum(g.lo) && PC.ag(g.hi) > PC.ag(g.lo))
  .map((g) => ({ emp: g.emp, name: String(g.name || ''), hi: g.hi, lo: g.lo, at: isNum(g.at) ? g.at : 0, pinv: String(g.pinv || '') }));
// התוכנית לשורה של מוצר קיים: רק כשיש עלות קודמת במלאי ועלות בשורה. null = אין מה לעשות (כמו עד היום)
function savPlan(l, cs, sd, vat, EMP, pinv, now) {
  const oInc = cs && cs.exists && isNum(cs.get('cost')) ? cs.get('cost') : null;
  if (oInc == null || l.cost == null) return null;
  const oldEx = PC.noVat(oInc, vat), newEx = PC.ag(l.cost) / 100;
  if (oldEx == null || newEx == null) return null;
  const ch = PC.costChange(newEx, oldEx);
  const segs = segsOf(sd), n0 = JSON.stringify(segs);
  let eff = newEx, keepCost = false, cred = null, segs2 = segs;
  if (ch === 'down' && l.dn && EMP && EMP.has(l.dn)) { // סבב 1: רק כרטיס עובד קיים (beh 'emp' ב-cfg/main); אחרת הייחוס לא נרשם, והסיום ממשיך
    segs2 = segs.concat([{ emp: l.dn, name: EMP.get(l.dn), hi: oldEx, lo: newEx, at: now, pinv }]);
  } else if (ch === 'up') {
    if (l.up === 'cr') { keepCost = true; eff = oldEx; cred = { oldEx, newEx }; }
    else segs2 = segs.filter((g) => PC.ag(g.lo) >= PC.ag(newEx));
  }
  return { eff, keepCost, cred, segs: segs2, ch: JSON.stringify(segs2) !== n0 };
}
// הכתיבות של השורה (אחרי prodPut, באותה טרנזקציה)
function savWrite(tx, db, w, sv, x) {
  const z = { sv: 0, cr: 0 };
  if (sv.ch) tx.set(db.doc('psav/' + x.pid), { segs: sv.segs, upd: x.now });
  const date = DATE_RE.test(x.hd.date || '') ? x.hd.date : ilDay(x.now);
  const base = { pid: x.pid, pn: String(x.pn || '').slice(0, NAME_MAX), sup: String(x.hd.sup || '').slice(0, 60), pinv: x.pinv, inv: String(x.hd.inv || '').slice(0, 30), date, at: x.now };
  if (x.qty > 0) {
    const ea = PC.ag(sv.eff);
    sv.segs.forEach((g, k) => {
      if (PC.ag(g.lo) < ea) return;
      const u = PC.ag(g.hi) - PC.ag(g.lo);
      tx.set(db.doc(`psavl/${x.pinv}_${x.i}_${k}`), Object.assign({ emp: g.emp, name: g.name, ym: date.slice(0, 7), qty: x.qty, hi: g.hi, lo: g.lo, unit: sh2(u), total: sh2(u * x.qty) }, base));
      z.sv++;
    });
  }
  const dA = sv.cred ? Math.round((PC.ag(sv.cred.newEx) - PC.ag(sv.cred.oldEx)) * x.qty) : 0;
  if (sv.cred && dA > 0) { // סבב 1: כמות 0 – אין שורת זיכוי של 0 ₪ (העלות הקודמת במלאי בכל זאת נשמרת)
    const diffEx = sh2(dA);
    tx.set(db.doc(`pcred/${x.pinv}_${x.i}`), Object.assign({ st: 'open', supId: String(x.hd.supId || ''), oldEx: sv.cred.oldEx, newEx: sv.cred.newEx, qty: x.qty, diffEx,
      diffInc: PC.withVat(diffEx, x.vat), vat: x.vat, by: w.uid, byName: w.uname }, base));
    z.cr++;
  }
  return z;
}
// מי רואה ממתין לזיכויים: מנהל, או עובד עם המתג crd ("רואה ממתין לזיכויים", כבוי כברירת מחדל)
async function crw(request) {
  const w = feats(await requireStaff(request));
  if (!hasPerm(w, 'crd')) throw deny('no-perm', 'אין לך הרשאה לממתין לזיכויים. פנה למנהל.');
  return w;
}
const pick = (x, keys) => { const o = {}; for (const k of keys) if (x[k] !== undefined) o[k] = x[k]; return o; };
const SAV_ROW = ['emp', 'name', 'pid', 'pn', 'sup', 'pinv', 'inv', 'date', 'ym', 'qty', 'hi', 'lo', 'unit', 'total'];
const CRED_ROW = ['st', 'sup', 'supId', 'pinv', 'inv', 'date', 'pid', 'pn', 'oldEx', 'newEx', 'qty', 'diffEx', 'diffInc', 'at', 'byName', 'cName', 'cAt', 'note', 'links', 'lnk', 'pc', 'got', 'rest', 'wst', 'why', 'sAt', 'sName', 'th', 'or', 'upd', 'man', 'rs', 'txi', 'm', 'un', 'ln', 'vat'];
const LINK_MAX = 50; // חיבורים לשורת זיכוי אחת (תקרה טכנית)

// piSavList({ ym? }) – "השוואת מחירים": מנהל, או עובד עם המתג sav ("רואה השוואת מחירים", כבוי כברירת מחדל – תוספת בעל העסק 29.11.2026),
//   בעסק עם מדף / הזמנות. 24 החודשים האחרונים:
//   emps:[{ emp, name, all, m:{ 'YYYY-MM': סכום } }] + rows – שורות הספר של החודש שנבחר (ברירת מחדל – החודש הנוכחי)
async function piSavList(request) {
  const w = feats(await requireStaff(request));
  if (!hasPerm(w, 'sav')) throw deny('no-perm', 'אין לך הרשאה להשוואת מחירים. פנה למנהל.');
  const input = inputObject(request);
  O.onlyKeys(input, ['ym']);
  const cur = ilDay(Date.now()).slice(0, 7);
  let ym = cur;
  if (input.ym !== undefined && input.ym !== '' && input.ym !== null) {
    if (typeof input.ym !== 'string' || !YM_RE.test(input.ym)) throw bad('bad-ym', 'חודש לא תקין');
    ym = input.ym;
  }
  const f0 = ymAdd(cur, -(SAV_MONTHS - 1)), from = ym < f0 ? ym : f0; // חודש ישן יותר שנבחר – הטווח מתחיל ממנו
  const q = await T.tdb().collection('psavl').where('ym', '>=', from).limit(SAV_MAX).get();
  const E = new Map(), rows = [];
  q.forEach((s) => {
    const x = s.data() || {};
    if (typeof x.emp !== 'string' || !isNum(x.total) || typeof x.ym !== 'string') return;
    const e = E.get(x.emp) || { emp: x.emp, name: '', all: 0, m: {} };
    if (x.name) e.name = String(x.name);
    const a = PC.ag(x.total);
    e.all += a; e.m[x.ym] = (e.m[x.ym] || 0) + a;
    E.set(x.emp, e);
    if (x.ym === ym) rows.push(Object.assign({ id: s.id }, pick(x, SAV_ROW)));
  });
  const emps = [...E.values()].map((e) => ({ emp: e.emp, name: e.name, all: sh2(e.all), m: Object.fromEntries(Object.entries(e.m).map(([k, v]) => [k, sh2(v)])) }))
    .sort((a, b) => b.all - a.all);
  rows.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(a.pn).localeCompare(String(b.pn)));
  return { ok: true, ym, cur, from, emps, rows, more: q.size >= SAV_MAX };
}
// piCredList() – ממתין לזיכויים: הפתוחים (עד 500) + 20 האחרונים שנסגרו
async function piCredList(request) {
  const w = await crw(request);
  O.onlyKeys(inputObject(request), []);
  const db = T.tdb();
  const [vat, o, d] = await Promise.all([vatOf(db, w), db.collection('pcred').where('st', '==', 'open').limit(CRED_MAX).get(), db.collection('pcred').where('st', '==', 'done').limit(300).get()]);
  const v = (s) => Object.assign({ id: s.id }, pick(s.data() || {}, CRED_ROW));
  const open = o.docs.map(v).sort((a, b) => (b.at || 0) - (a.at || 0));
  const done = d.docs.map(v).sort((a, b) => (b.cAt || 0) - (a.cAt || 0)).slice(0, 20);
  return { ok: true, open, done, vat, v: 4 }; // v: 2 – השרת מכיר piCredUpd (סטטוס, תשובות ועריכה); 3 – גם זיכוי ידני (op add / edm); 4 – לפי שורות בחשבונית, וסכום לפני מע"מ
}
// piCredClose({ id, note?, part? }) – "התקבל זיכוי": st:'done', מי ומתי, ומספר חשבונית הזיכוי (רשות, עד 40 תווים). שוב על שורה סגורה – dup
//   part: true – "סגור (התקבל חלקית)" (הבהרת בעל העסק 29.11.2026): מנהל בלבד, רק על שורה שחובר לה חלק מהסכום (0 < lnk < diffInc − 1 ₪).
//   נשמר pc: true, got = מה שהתקבל (lnk), rest = ההפרש שלא התקבל (diffInc − lnk)
async function piCredClose(request) {
  const w = await crw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'note', 'part']);
  if (input.part != null && typeof input.part !== 'boolean') throw bad('bad-field', 'סימון חלקי לא תקין');
  const part = input.part === true;
  if (part && w.role !== 'manager') throw deny('manager-only', 'סגירה חלקית – למנהל בלבד');
  const id = O.idOf(input.id, 'שורת זיכוי');
  if (input.note != null && typeof input.note !== 'string') throw bad('bad-note', 'מספר חשבונית הזיכוי לא תקין');
  const note = soft(input.note || '', NOTE_MAX);
  const ref = T.tdb().doc('pcred/' + id);
  let dup = false;
  await T.tdb().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'שורת הזיכוי לא נמצאה', { reason: 'no-cred' });
    if (s.get('st') === 'done') { dup = true; return; }
    const pc = {};
    // סבב 1: שורה שהתקבל בה רק חלק – רק מנהל סוגר אותה (גם "התקבל זיכוי" רגיל)
    if (!part && w.role !== 'manager') { const g = isNum(s.get('lnk')) ? PC.ag(s.get('lnk')) : 0; if (g > 0 && g < PC.ag(s.get('diffInc') || 0) - 100) throw deny('manager-only', 'זיכוי שהתקבל חלקית – רק המנהל סוגר'); }
    if (part) {
      const got = isNum(s.get('lnk')) ? PC.ag(s.get('lnk')) : 0, need = PC.ag(s.get('diffInc') || 0);
      if (!(got > 0 && got < need - 100)) throw pre('not-partial', 'אין כאן זיכוי חלקי לסגירה');
      Object.assign(pc, { pc: true, got: sh2(got), rest: sh2(need - got) });
    }
    tx.update(ref, Object.assign({ st: 'done', cBy: w.uid, cName: w.uname, cAt: Date.now() }, pc, note ? { note } : {}));
  });
  return { ok: true, id, dup };
}
// piCredUpd({ op, rq, ... }) – 22.12.2026 (בקשת בעל העסק): טיפול בזיכויים מול הספק. מנהל, או עובד עם crd. רק שורות פתוחות; "התקבל זיכוי" – piCredClose / piCredLink.
//   op 'st'   { ids (עד 200), to: 'new'|'sent'|'rej', note? } – "לא נשלח" / "נשלח לספק" / "הספק דחה" (חובה סיבה). רק סימון – שום הודעה לא נשלחת מהשרת.
//   op 'msg'  { id, who: 'sup'|'us', txt } – שרשור: תשובת הספק / מה שהעובד רשם.
//   op 'edit' { id, pn, oldEx, newEx, qty, inv } – תיקון השורה; ההפרש מחושב בשרת. or = הערכים המקוריים (נשמר פעם אחת). המלאי והעלות לא משתנים.
//   op 'rm'   { id, note } – מנהל: הסרה מהרשימה (st 'del', הרשומה נשמרת).
//   wst: ''|'sent'|'rej', why = סיבת הדחייה, th = [{ k, x?, by, name, at, rq }] (200 אחרונות). rq – ניסיון חוזר לא נרשם פעמיים.
//   23.12.2026 (בקשת בעל העסק) – זיכוי ידני (החזרה, פגום, חסר ועוד), בלי תמחור חשבונית:
//   op 'add'  { supId, sup, inv?, date?, txId?, ופרטי הזיכוי (MAN_IT), או L: [פרטי זיכוי] } – שורה חדשה pcred/m_{rq}, או m_{rq}_{k} לכל שורה ב-L (ניסיון חוזר – dup). txId – החשבונית בהוצאות (קישור בלבד; ההוצאה לא משתנה).
//   op 'edm'  { id, inv?, date?, txId?, ופרטי הזיכוי } – עריכת שורה ידנית. הספק לא משתנה.
//   man: true, rs = סיבה, txi = מזהה ההוצאה. בסכום ידני: oldEx 0 / newEx = הסכום / qty 1 – כדי שגם גרסה ישנה של האפליקציה תציג את השורה.
const TH_MAX = 200, TXT_MAX = 500;
const CRED_RS = ['ret', 'dmg', 'miss', 'price', 'other'];
const CRED_MAX_ADD = 100; // שורות בהוספה אחת (כמו MAX_LINES)
const has = (v) => v !== undefined && v !== null && v !== '';
// credTxt ולא soft: soft מוחק מספרים של 8 ספרות ומעלה בלי הודעה, ומספרי חשבונית כאלה נפוצים. 13 ספרות ומעלה (אולי כרטיס) – נדחה
const one = (v, req, msg) => credTxt(v, req, msg).replace(/\s+/g, ' ');
// החשבונית: מספר, תאריך והקישור להוצאה
function manHd(input) {
  if (has(input.date) && (typeof input.date !== 'string' || !DATE_RE.test(input.date))) throw bad('bad-date', 'תאריך לא תקין');
  const txi = has(input.txId) ? O.idOf(input.txId, 'חשבונית') : '';
  let inv = input.inv;
  if (typeof inv === 'string' && O.digRun(inv) >= 13) { // מספר ארוך מדי: עם קישור – נשמר הקישור בלי המספר (האפליקציה מציגה אותו מההוצאה)
    if (!txi) throw bad('bad-inv', 'מספר החשבונית ארוך מדי (עד 12 ספרות)');
    inv = '';
  }
  return { inv: one(inv).slice(0, 30), date: input.date || '', txi };
}
// מה מזכים. 23.12.2026 – לפי שורה בחשבונית: m 'all' (כל השורה) | 'qty' (חלק מהכמות) | 'price' (הפרש מחיר) | 'amt' (סכום ידני).
//   all / qty / price: q (כמות), px (המחיר שחויבנו), ok (המחיר הנכון, רק ב-price), un 'u'|'ct' – הכול באותה יחידה, לפני מע"מ. השרת מחשב את הסכום.
//   amt: amt (כולל מע"מ) או amtEx (לפני מע"מ) – אחד מהם; השני מחושב.
//   tot – הסכום המדויק לפני מע"מ, כשהמחיר ליחידה מעוגל (קרטון 100 ₪ של 12 = 8.33 ליחידה). ב-all: סה"כ השורה בחשבונית.
//   ln { i, q, c, ct, un, e, t } – השורה בחשבונית (מספר, כמות ביחידות, עלות ליחידה, כמות בקרטון, יחידת החשבונית, מחיר מדויק לה, סה"כ), כדי שהעריכה תדע לחשב שוב. בלי m – אפליקציה קודמת (amt).
const MAN_IT = ['pn', 'rs', 'm', 'un', 'q', 'px', 'ok', 'tot', 'amt', 'amtEx', 'ln'];
function manIt(x, vat) {
  const pn = one(x.pn, true, 'כתבו על מה הזיכוי').slice(0, NAME_MAX);
  if (!CRED_RS.includes(x.rs)) throw bad('bad-rs', 'בחרו סיבה לזיכוי');
  const m = has(x.m) ? x.m : 'amt';
  if (!['all', 'qty', 'price', 'amt'].includes(m)) throw bad('bad-field', 'סוג זיכוי לא מוכר');
  const pos = (v) => isNum(v) && PC.ag(v) > 0 && v <= 1000000;
  let ln = null;
  if (has(x.ln)) {
    if (typeof x.ln !== 'object' || Array.isArray(x.ln)) throw bad('bad-field', 'שורת חשבונית לא תקינה');
    O.onlyKeys(x.ln, ['i', 'q', 'c', 'ct', 'un', 'e', 't'], 'שורה');
    if (!Number.isInteger(x.ln.i) || x.ln.i < 0 || x.ln.i >= MAX_LINES) throw bad('bad-field', 'שורת חשבונית לא תקינה');
    ln = { i: x.ln.i };
    if (has(x.ln.un)) { if (!['u', 'ct'].includes(x.ln.un)) throw bad('bad-field', 'שורת חשבונית לא תקינה'); ln.un = x.ln.un; }
    for (const k of ['q', 'c', 'ct', 'e', 't']) if (has(x.ln[k])) { if (!isNum(x.ln[k]) || x.ln[k] < 0 || x.ln[k] > 1000000) throw bad('bad-field', 'שורת חשבונית לא תקינה'); ln[k] = x.ln[k]; }
  }
  if (m === 'amt') {
    if (has(x.amt) === has(x.amtEx) || !pos(has(x.amt) ? x.amt : x.amtEx)) throw bad('bad-amt', 'סכום לא תקין');
    const diffInc = has(x.amt) ? sh2(PC.ag(x.amt)) : PC.withVat(x.amtEx, vat), diffEx = has(x.amt) ? PC.noVat(diffInc, vat) : sh2(PC.ag(x.amtEx));
    return { pn, rs: x.rs, m, un: '', ln, oldEx: 0, newEx: diffEx, qty: 1, diffEx, diffInc };
  }
  if (!['u', 'ct'].includes(x.un)) throw bad('bad-field', 'יחידה לא תקינה');
  if (!pos(x.px)) throw bad('bad-num', 'מחיר לא תקין');
  if (!isNum(x.q) || O.r3(x.q) <= 0 || x.q > 100000) throw bad('bad-num', 'כמות לא תקינה');
  if (m === 'price' && (!isNum(x.ok) || x.ok < 0)) throw bad('bad-num', 'המחיר הנכון לא תקין');
  const oldEx = m === 'price' ? sh2(PC.ag(x.ok)) : 0, newEx = sh2(PC.ag(x.px)), qty = O.r3(x.q);
  let dA = Math.round((PC.ag(newEx) - PC.ag(oldEx)) * qty);
  if (!(dA > 0)) throw bad('no-diff', 'המחיר הנכון צריך להיות נמוך מהמחיר שחויבנו');
  if (has(x.tot)) { // רק תיקון עיגול: עד אגורה ליחידה. בכל השורה – סה"כ השורה שבחשבונית, בסטייה שהזיהוי מתיר (pricing-lines.js)
    if (!pos(x.tot) || Math.abs(PC.ag(x.tot) - dA) > qty + 1 + (m === 'all' ? Math.max(10, PC.ag(x.tot) * 0.005) : 0)) throw bad('bad-amt', 'סכום לא תקין');
    dA = PC.ag(x.tot);
  }
  if (dA > 1e8) throw bad('bad-amt', 'סכום לא תקין');
  const diffEx = sh2(dA);
  return { pn, rs: x.rs, m, un: x.un, ln, oldEx, newEx, qty, diffEx, diffInc: PC.withVat(diffEx, vat) };
}
async function credAdd(w, input, rq) {
  const hd = manHd(input), supId = O.idOf(input.supId, 'ספק'), sup = soft(input.sup, 60);
  if (!sup) throw bad('bad-sup', 'בחרו ספק');
  const many = input.L !== undefined;
  if (many && (!Array.isArray(input.L) || !input.L.length || input.L.length > CRED_MAX_ADD)) throw bad('bad-lines', `סמנו שורות (1 עד ${CRED_MAX_ADD})`);
  if (many && MAN_IT.some((k) => input[k] !== undefined)) throw bad('bad-field', 'שורות או סכום אחד – לא שניהם');
  const db = T.tdb(), vat = await vatOf(db, w);
  const its = (many ? input.L : [pick(input, MAN_IT)]).map((x, i) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-lines', `שורה ${i + 1} לא תקינה`);
    if (many) O.onlyKeys(x, MAN_IT, 'שורה');
    return manIt(x, vat);
  });
  const refs = its.map((_, i) => db.doc('pcred/m_' + rq + (many ? '_' + i : '')));
  let rows = [], dup = false;
  await db.runTransaction(async (tx) => {
    const S = await tx.getAll(...refs), now = Date.now();
    dup = S.some((s) => s.exists); // כל השורות נכתבות יחד, ולכן אחת קיימת = הבקשה כבר נשמרה
    if (dup) { rows = S.filter((s) => s.exists).map((s) => Object.assign({ id: s.id }, pick(s.data(), CRED_ROW))); return; }
    rows = its.map((it, i) => {
      const row = Object.assign({ st: 'open', man: true, sup, supId, pinv: '', pid: '', vat, at: now, upd: now, by: w.uid, byName: w.uname }, hd, it);
      tx.set(refs[i], row);
      return Object.assign({ id: refs[i].id }, pick(row, CRED_ROW));
    });
  });
  return { ok: true, rows, dup };
}
function credTxt(v, req, msg) {
  if (v != null && typeof v !== 'string') throw bad('bad-text', 'טקסט לא תקין');
  const s = String(v || '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim();
  if (req && !s) throw bad('no-text', msg);
  if (s.length > TXT_MAX) throw bad('bad-text', `טקסט ארוך מדי (עד ${TXT_MAX} תווים)`);
  if (O.digRun(s) >= 13) throw bad('card-like', 'אי אפשר לשמור כאן מספר ארוך (אולי מספר כרטיס)');
  return s;
}
async function piCredUpd(request) {
  const w = await crw(request);
  const input = inputObject(request);
  const op = input.op;
  const KEYS = { st: ['ids', 'to', 'note'], msg: ['id', 'who', 'txt'], edit: ['id', 'pn', 'oldEx', 'newEx', 'qty', 'inv'], rm: ['id', 'note'],
    add: ['supId', 'sup', 'inv', 'date', 'txId', 'L'].concat(MAN_IT), edm: ['id', 'inv', 'date', 'txId'].concat(MAN_IT) };
  if (typeof op !== 'string' || !Object.prototype.hasOwnProperty.call(KEYS, op)) throw bad('bad-op', 'פעולה לא מוכרת');
  O.onlyKeys(input, ['op', 'rq'].concat(KEYS[op]));
  const rq = O.idOf(input.rq, 'בקשה');
  if (op === 'add') return credAdd(w, input, rq);
  let ids;
  if (op === 'st') {
    if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 200) throw bad('bad-ids', 'בחרו מוצרים (עד 200)');
    ids = [...new Set(input.ids.map((x) => O.idOf(x, 'שורת זיכוי')))];
    if (!['new', 'sent', 'rej'].includes(input.to)) throw bad('bad-st', 'סטטוס לא מוכר');
  } else ids = [O.idOf(input.id, 'שורת זיכוי')];
  let txt = '', ed = null;
  const mh = op === 'edm' ? manHd(input) : null, mi = mh ? pick(input, MAN_IT) : null;
  if (mi) manIt(mi, PC.VAT0); // תקינות לפני הטרנזקציה; הסכום מחושב בה לפי המע"מ של השורה
  if (op === 'st') txt = credTxt(input.note, input.to === 'rej', 'כתבו למה הספק דחה');
  if (op === 'rm') { if (w.role !== 'manager') throw deny('manager-only', 'הסרה מהרשימה – מנהל בלבד'); txt = credTxt(input.note, true, 'כתבו למה מסירים'); }
  if (op === 'msg') { if (!['sup', 'us'].includes(input.who)) throw bad('bad-who', 'בחרו מי כתב'); txt = credTxt(input.txt, true, 'כתבו את התשובה'); }
  if (op === 'edit') {
    const pn = soft(input.pn, NAME_MAX);
    if (!pn) throw bad('bad-name', 'כתבו שם מוצר');
    for (const k of ['oldEx', 'newEx', 'qty']) if (!isNum(input[k]) || input[k] < 0 || input[k] > 1000000) throw bad('bad-num', 'מחיר או כמות לא תקינים');
    const oldEx = sh2(PC.ag(input.oldEx)), newEx = sh2(PC.ag(input.newEx)), qty = O.r3(input.qty);
    const dA = Math.round((PC.ag(newEx) - PC.ag(oldEx)) * qty);
    if (!(dA > 0)) throw bad('no-diff', 'המחיר בחשבונית צריך להיות גבוה מהמחיר הקודם, והכמות גדולה מאפס');
    ed = { pn, oldEx, newEx, qty, inv: soft(input.inv || '', 30), diffEx: sh2(dA) };
  }
  const db = T.tdb(), refs = ids.map((x) => db.doc('pcred/' + x));
  let rows = [], dup = false;
  await db.runTransaction(async (tx) => {
    rows = []; dup = false;
    const S = await tx.getAll(...refs), now = Date.now();
    for (const s of S) if (!s.exists) throw new HttpsError('not-found', 'שורת הזיכוי לא נמצאה', { reason: 'no-cred' });
    const thOf = (s) => (Array.isArray(s.get('th')) ? s.get('th') : []);
    const seen = (s) => thOf(s).some((t) => t && t.rq === rq);
    if (S.every(seen)) { dup = true; rows = S.map((s) => Object.assign({ id: s.id }, pick(s.data(), CRED_ROW))); return; }
    for (const s of S) if (s.get('st') !== 'open') throw pre('closed', 'הזיכוי כבר נסגר. רעננו את הרשימה.');
    for (const s of S) {
      const d = s.data(), e = { k: op, by: w.uid, name: w.uname, at: now, rq }, up = { upd: now };
      if (op === 'st') {
        e.k = input.to;
        up.wst = input.to === 'new' ? '' : input.to;
        up.why = input.to === 'rej' ? txt : '';
        if (input.to === 'sent') Object.assign(up, { sAt: now, sName: w.uname });
      } else if (op === 'msg') e.k = input.who;
      else if (op === 'rm') Object.assign(up, { st: 'del', cBy: w.uid, cName: w.uname, cAt: now });
      else {
        if (mi && d.man !== true) throw pre('not-man', 'השורה הזו נוצרה מתמחור חשבונית – עורכים אותה בעריכה הרגילה');
        if (ed && d.man === true) throw pre('man-row', 'זיכוי ידני – עדכנו את האפליקציה כדי לערוך אותו'); // גרסה ישנה: העריכה הרגילה הייתה פוגעת במספר ובקישור
        const mn = mi ? Object.assign({}, mh, manIt(mi, d.vat)) : null, up2 = mn || ed;
        const diffInc = mn ? mn.diffInc : PC.withVat(ed.diffEx, d.vat);
        if (isNum(d.lnk) && d.lnk > 0 && PC.ag(diffInc) <= PC.ag(d.lnk) + 100) throw pre('linked', `כבר התקבלו ₪${d.lnk}. אי אפשר להקטין את הזיכוי מתחת לזה.`);
        Object.assign(up, up2, { diffInc });
        if (!d.or) up.or = { pn: d.pn || '', oldEx: d.oldEx, newEx: d.newEx, qty: d.qty, inv: d.inv || '', diffInc: d.diffInc };
        e.k = 'edit';
        e.x = mn ? `${d.pn || ''}: ₪${d.diffInc}${d.inv ? ', חשבונית ' + d.inv : ''} ← ${mn.pn}: ₪${diffInc}${mn.inv ? ', חשבונית ' + mn.inv : ''}`.slice(0, TXT_MAX) : `${d.pn || ''}: קודם ₪${d.oldEx}, עכשיו ₪${d.newEx}, כמות ${d.qty} ← ${ed.pn}: קודם ₪${ed.oldEx}, עכשיו ₪${ed.newEx}, כמות ${ed.qty}`.slice(0, TXT_MAX);
      }
      if (txt) e.x = txt;
      up.th = thOf(s).concat([e]).slice(-TH_MAX);
      tx.update(s.ref, up);
      rows.push(Object.assign({ id: s.id }, pick(Object.assign({}, d, up), CRED_ROW)));
    }
  });
  return { ok: true, rows, dup };
}
// piCredLink({ ids, txId, supId, amt, inv?, date? }) – תוספת בעל העסק 29.11.2026: חשבונית זיכוי שנשמרה בהוצאות (סכום כולל מע"מ, כמו בהוצאות)
//   מחוברת לשורות הזיכוי הממתינות של אותו ספק. הסכום מתחלק לפי הסדר: כל שורה מקבלת עד היתרה שלה (diffInc − מה שכבר חובר), והאחרונה – את כל השאר.
//   שורה נסגרת (st:'done') כשסך החיבורים ≥ diffInc − 1 ₪; אחרת נשארת פתוחה ("התקבל חלקית"). links:[{ tx, amt, inv, date, by, name, at }], lnk = הסכום.
//   אותה הוצאה (txId) פעמיים – שורה שכבר מחוברת אליה מדלגת (dup), כך שאין ספירה כפולה. רק שורות פתוחות של אותו ספק.
async function piCredLink(request) {
  const w = await crw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['ids', 'txId', 'supId', 'amt', 'inv', 'date']);
  if (!Array.isArray(input.ids) || !input.ids.length || input.ids.length > 50) throw bad('bad-ids', 'בחרו שורות זיכוי');
  const ids = [...new Set(input.ids.map((x) => O.idOf(x, 'שורת זיכוי')))];
  const txId = O.idOf(input.txId, 'הוצאה');
  const supId = O.idOf(input.supId, 'ספק');
  if (!isNum(input.amt) || input.amt <= 0 || input.amt > 1000000) throw bad('bad-amt', 'סכום לא תקין');
  const inv = soft(input.inv || '', 30);
  const date = typeof input.date === 'string' && DATE_RE.test(input.date) ? input.date : '';
  const db = T.tdb();
  const refs = ids.map((x) => db.doc('pcred/' + x));
  const res = { ok: true, closed: 0, part: 0, dup: false };
  await db.runTransaction(async (tx) => {
    Object.assign(res, { closed: 0, part: 0, dup: false });
    const S = await tx.getAll(...refs);
    for (const s of S) if (!s.exists) throw new HttpsError('not-found', 'שורת הזיכוי לא נמצאה', { reason: 'no-cred' });
    for (const s of S) if (s.get('supId') !== supId) throw bad('bad-sup', 'שורת הזיכוי שייכת לספק אחר');
    const linksOf = (s) => (Array.isArray(s.get('links')) ? s.get('links').filter((k) => k && typeof k === 'object') : []);
    const todo = S.filter((s) => s.get('st') === 'open' && !linksOf(s).some((k) => k.tx === txId));
    if (!todo.length) { res.dup = S.some((s) => linksOf(s).some((k) => k.tx === txId)); if (res.dup) return; throw pre('closed', 'שורות הזיכוי כבר סגורות'); }
    let left = PC.ag(input.amt);
    const now = Date.now();
    todo.forEach((s, k) => {
      const L = linksOf(s), had = L.reduce((a, x) => a + (isNum(x.amt) ? PC.ag(x.amt) : 0), 0), need = PC.ag(s.get('diffInc') || 0);
      const give = k === todo.length - 1 ? left : Math.max(0, Math.min(need - had, left));
      if (give <= 0 && k < todo.length - 1) return;
      left -= give;
      const lnk = had + give, links = L.concat([{ tx: txId, amt: sh2(give), inv, date, by: w.uid, name: w.uname, at: now }]).slice(-LINK_MAX);
      const up = { links, lnk: sh2(lnk) };
      if (lnk >= need - 100) { Object.assign(up, { st: 'done', cBy: w.uid, cName: w.uname, cAt: now }, inv && !s.get('note') ? { note: inv.slice(0, NOTE_MAX) } : {}); res.closed++; } else res.part++;
      tx.update(s.ref, up);
    });
  });
  return res;
}

// ---------- הפונקציות ----------
// piCreate({ reqId, sup?, supId?, inv?, date?, lines? }) → { id, dup } – מזהה קבוע 'i' + reqId: ניסיון חוזר לא יוצר שנייה
async function piCreate(request) {
  const w = feats(await requireStaff(request));
  return createCore(w, inputObject(request));
}
// הליבה של piCreate (גם לטריגר piInbox, pricing-inbox.js): w = { uid, role, uname } אחרי בדיקת ההרשאות. רץ בתוך העסק (T.tdb())
async function createCore(w, input) {
  O.onlyKeys(input, ['reqId', 'sup', 'supId', 'inv', 'date', 'lines']);
  const reqId = O.reqIdOf(input);
  const h = Object.assign({ sup: '', inv: '', date: '' }, cleanHdr(input));
  const lines = cleanLines(input.lines, false, true, CREATE_KEYS);
  const db = T.tdb();
  const ref = db.doc('pinv/i' + reqId);
  const now = Date.now();
  let dup = false, refill = false;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    // 25.11.2026: חשבונית שהשרת יצר בלי שורות כי הזיהוי נכשל (rf: 1) – "שלח לתמחור" ממלא אותה בשורות מהזיהוי החדש.
    // רק כשעוד לא התחילו לטפל בה (st 'new', 0 שורות, בלי נעילה פעילה) ורק כשהזיהוי החדש מצא שורות. הצילום נשאר.
    if (s.exists && lines.length && s.get('rf') === 1 && s.get('st') === 'new' && !(Number(s.get('n')) > 0) && !fresh(s.get('lk'), now)) {
      const up = Object.assign({ upd: now, n: lines.length, lines, rf: FieldValue.delete() }, h);
      for (const k of ['sup', 'inv', 'date']) if (s.get(k)) delete up[k]; // כותרת מההוצאה נשמרת
      if (s.get('supId')) delete up.supId;
      tx.update(ref, up);
      refill = true;
      return;
    }
    if (s.exists) { dup = true; return; }
    tx.set(ref, Object.assign({ st: 'new', src: w.role === 'manager' ? 'scan' : 'worker', by: w.uid, byName: w.uname, at: now, upd: now, n: lines.length, lines }, h));
  });
  return Object.assign({ ok: true, id: ref.id, dup }, refill ? { refill: true } : {});
}

// piClaim({ id }) – כניסה לטיפול: נועל אם פנוי / שלי / הנעילה פגה. מחזיר את החשבונית + נתוני מלאי לכל שורה (גם עלות וסיטונאי)
async function piClaim(request) {
  const w = await pw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const id = O.idOf(input.id, 'חשבונית');
  const db = T.tdb();
  const ref = db.doc('pinv/' + id);
  let d = null; const now = Date.now();
  await db.runTransaction(async (tx) => {
    d = open(await tx.get(ref));
    if (fresh(d.lk, now) && d.lk.uid !== w.uid) throw lockedErr(d.lk);
    d.lk = lockOf(w, now);
    tx.update(ref, { lk: d.lk, upd: now });
  });
  const vat = await vatOf(db, w);
  const m = w.ord ? await matches(db, d, vat) : [];
  const inv = { st: d.st, src: d.src, sup: d.sup || '', supId: d.supId || '', inv: d.inv || '', date: d.date || '', by: d.by, byName: d.byName || '', at: d.at, np: Number.isInteger(d.np) ? d.np : 0, lines: Array.isArray(d.lines) ? d.lines : [] };
  // 26.11.2026: רשימת הקטגוריות לבחירה במוצר חדש (עובד עם prc לא תמיד קורא את cat ישירות). השדה הוא גם הסימן לאפליקציה שהשרת מכיר cat/sub בשורה
  const cats = w.ord ? (await db.collection('cat').limit(1000).get()).docs.map((x) => ({ id: x.id, name: String(x.get('name') || ''), parent: x.get('parent') || '', ord: Number(x.get('ord')) || 0 })) : null;
  // sav: 1 (29.11.2026) – הסימן לאפליקציה שהשרת מכיר dn / dnN / up בשורה (מסך חדש מול שרת ישן לא שולח אותם)
  // pcat: 1 (2.12.2026) – השרת מעדכן קטגוריה גם במוצר קיים (cat/sub בשורה עם pid). pro: 1 – יש piPromo (מבצע מתוך התמחור)
  return Object.assign({ ok: true, id, inv, rev: revOf(d), lk: d.lk, until: now + LOCK_MS, vat, ord: w.ord, m, sav: 1 }, cats ? { cats, pcat: 1 } : {}, w.ord ? { pro: 1, dl: 1 } : {});
}

// piBeat({ id }) – "עדיין בטיפול" (כל דקה מהמסך): מחדש את הנעילה
async function piBeat(request) {
  const w = await pw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const ref = T.tdb().doc('pinv/' + O.idOf(input.id, 'חשבונית'));
  const now = Date.now();
  await T.tdb().runTransaction(async (tx) => {
    const d = open(await tx.get(ref));
    holder(d, w, now);
    tx.update(ref, { lk: lockOf(w, now), upd: now });
  });
  return { ok: true, until: now + LOCK_MS };
}

// piRelease({ id }) – יציאה מהחשבונית. רק המחזיק משחרר (מנהל לא משחרר נעילה של אחר); אחרת – בלי שינוי
async function piRelease(request) {
  const w = await pw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const ref = T.tdb().doc('pinv/' + O.idOf(input.id, 'חשבונית'));
  let rel = false;
  await T.tdb().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'החשבונית לא נמצאה', { reason: 'no-pinv' });
    const d = s.data() || {};
    if (d.st === 'new' && d.lk && d.lk.uid === w.uid) { tx.update(ref, { lk: FieldValue.delete(), upd: Date.now() }); rel = true; }
  });
  return { ok: true, rel };
}

// piDraft({ id, rev, lines, sup?, inv?, date?, supId? }) – שמירת עבודה באמצע (כדי שאחר ימשיך), רק למחזיק ורק על הגרסה שנטענה.
//   מחדש את הנעילה ומחזיר את הגרסה החדשה (rev)
async function piDraft(request) {
  const w = await pw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'rev', 'lines', 'sup', 'inv', 'date', 'supId']);
  const rev = revIn(input);
  const ref = T.tdb().doc('pinv/' + O.idOf(input.id, 'חשבונית'));
  const lines = cleanLines(input.lines, true, true);
  const h = cleanHdr(input);
  const now = Date.now();
  await T.tdb().runTransaction(async (tx) => {
    const d = open(await tx.get(ref));
    holder(d, w, now);
    if (revOf(d) !== rev) throw conflict();
    tx.update(ref, Object.assign({ lines, n: lines.length, lk: lockOf(w, now), upd: now, rev: rev + 1 }, h));
  });
  return { ok: true, until: now + LOCK_MS, rev: rev + 1 };
}

// ---------- 3.12.2026 (החלטת בעל העסק): קליטה מול הזמנת רכש גוברת ----------
// שורה בחשבונית של מוצר קיים, שכבר נקלט מול הזמנת רכש של אותו ספק (porx, po.js poRecv) ועוד לא קוזז מול חשבונית קודמת –
// התמחור לא מעלה שוב את המלאי של הכמות שנקלטה; רק מה שעובר אותה. הקישור נרשם בשני הצדדים (porx.lk, pinv.lines[i].po) – קליטה לא מקוזזת פעמיים.
// אוטומטי: אותו ספק (supId = po.sup.id), אותו מוצר ואותו סניף, קליטה מ-RX_DAYS ימים לפני תאריך החשבונית ועד היום. הישן קודם.
// ידני: po:[מזהי הזמנות רכש] ב-piFinish / piPoRx – רק הקליטות של ההזמנות שנבחרו (אותו מוצר וסניף), בלי תנאי ספק ותאריך.
// קליטה ישנה (לפני השינוי, בלי porx) – לא מקוזזת. חשבונית בלי ספק מזוהה (supId) ובלי בחירה ידנית – כמו קודם.
const RX_DAYS = 30;
const RX_MAX = 300;
function poIdsIn(v) {
  if (v === undefined || v === null) return null;
  if (!Array.isArray(v) || v.length > 10) throw bad('bad-po', 'עד 10 הזמנות רכש');
  return [...new Set(v.map((x) => O.idOf(x, 'הזמנת רכש')))];
}
function rxFrom(date, now) {
  const t = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date + 'T00:00:00Z') : NaN;
  return (Number.isFinite(t) ? Math.min(t, now) : now) - RX_DAYS * 864e5;
}
// מועמדים (מחוץ לטרנזקציה – רק מזהים; הטרנזקציה קוראת אותם שוב)
async function rxCands(db, supId, date, poIds, now) {
  let docs = [];
  if (poIds && poIds.length) {
    for (const po of poIds) docs = docs.concat((await db.collection('porx').where('po', '==', po).limit(RX_MAX).get()).docs);
  } else if (supId) {
    const from = rxFrom(date, now);
    docs = (await db.collection('porx').where('sup', '==', supId).where('op', '==', true).limit(RX_MAX).get()).docs.filter((x) => (x.get('t') || 0) >= from);
  }
  return docs.filter((x) => x.get('op') === true).map((x) => x.ref);
}
const rxLeft = (d) => O.r3((d.q || 0) - (d.used || 0));
// piFinish({ id, reqId, rev, lines, br?, sup?, inv?, date?, supId? }) – סיום ושמירה: מעדכן/יוצר מוצרים ומוסיף כמויות למלאי, וסוגר.
async function piFinish(request) {
  const w = await pw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'reqId', 'rev', 'lines', 'br', 'sup', 'inv', 'date', 'supId', 'po']);
  const id = O.idOf(input.id, 'חשבונית');
  const reqId = O.reqIdOf(input);
  const poIds = poIdsIn(input.po); // 3.12.2026: בחירה ידנית של הזמנות רכש לקיזוז
  const rev = revIn(input);
  const lines = cleanLines(input.lines, true, false);
  const h = cleanHdr(input);
  const act = lines.map((l, i) => ({ l, i })).filter((x) => !x.l.skip);
  const db = T.tdb();
  const br = w.ord && act.some((x) => x.l.qty > 0) ? O.brOf(w, input.br) : null;
  const ref = db.doc('pinv/' + id);
  const now = Date.now();
  let res = null;
  if (w.ord) { // 26.11.2026: מוצר חדש – קטגוריה חובה (תת קטגוריה רשות, מתוך הקטגוריה)
    const chk = new Map();
    for (const { l, i } of act) {
      if (l.pid && !l.cat) continue; // 2.12.2026: מוצר קיים – קטגוריה רק כשהמסך שינה אותה (נבדקת כמו במוצר חדש)
      if (!l.cat) throw new HttpsError('invalid-argument', `שורה ${i + 1}: חסרה קטגוריה למוצר חדש`, { reason: 'bad-cat' });
      const k = l.cat + '|' + (l.sub || '');
      if (!chk.has(k)) chk.set(k, i);
    }
    for (const [k, i] of chk) {
      const [c, u] = k.split('|');
      try { await O.catChk(db, c, u); } catch (e) { throw new HttpsError(e.code || 'invalid-argument', `שורה ${i + 1}: ${e.message}`, e.details); }
    }
  }
  const EMP = w.ord && act.some((x) => x.l.pid && x.l.dn) ? await empMap(db) : null; // 29.11.2026: שמות העובדים (משכורות) לחיסכון
  const cp0 = w.ord ? await O.cpPre(db, act.filter((x) => x.l.pid && (x.l.wp != null || x.l.price != null)).map((x) => x.l.pid)) : null; // 14.11.2026: התראה על מחיר קבוע ללקוח
  // 3.12.2026: קליטות מול הזמנות רכש לקיזוז – הספק והתאריך לפי מה שנשלח, אחרת לפי החשבונית (נבדק שוב בטרנזקציה)
  let rxRefs = [], rxSup = '';
  if (w.ord && br) {
    const d0 = (await ref.get()).data() || {};
    rxSup = h.supId !== undefined ? h.supId : (d0.supId || '');
    rxRefs = await rxCands(db, rxSup, h.date !== undefined ? h.date : (d0.date || ''), poIds, now);
  }
  await db.runTransaction(async (tx) => {
    // טרנזקציה יכולה לרוץ שוב (התנגשות) – כל מה שמשתנה בתוכה מתחיל מחדש בכל ניסיון
    res = { ok: true, id, dup: false, added: 0, updated: 0, qty: 0, sv: 0, cr: 0, po: 0 };
    const RX = rxRefs.length ? await tx.getAll(...rxRefs) : [];
    const out = lines.map((l) => Object.assign({}, l));
    const pids = w.ord ? [...new Set(act.map((x) => x.l.pid).filter(Boolean))] : [];
    // 29.11.2026: גם העלות הקודמת במלאי (p/cost) והחלקים של העובדים (psav) – כל הקריאות לפני הכתיבות
    const [s, cfg, ...ps0] = await tx.getAll(ref, db.doc('ordcfg/main'), ...pids.map((p) => db.doc('prod/' + p)), ...pids.map((p) => db.doc(`prod/${p}/p/cost`)), ...pids.map((p) => db.doc('psav/' + p)), ...pids.map((p) => db.doc(`prod/${p}/p/deal`)));
    const np = pids.length, ps = ps0.slice(0, np);
    const DL = new Map(pids.map((p, k) => [p, ps0[3 * np + k]])); // 15.12.2026: מאגר יחידות המבצע של המוצר
    const C0 = new Map(pids.map((p, k) => [p, ps0[np + k]])), SV = new Map(pids.map((p, k) => [p, ps0[2 * np + k]]));
    if (s.exists && s.get('st') === 'done' && s.get('fin') && s.get('fin').rq === reqId) { Object.assign(res, { dup: true }, s.get('fin').res || {}); return; }
    const d = open(s);
    holder(d, w, now);
    if (revOf(d) !== rev) throw conflict();
    const sup = h.sup !== undefined ? h.sup : (d.sup || '');
    if (w.ord && rxRefs.length && !poIds && (h.supId !== undefined ? h.supId : (d.supId || '')) !== rxSup) throw conflict();
    // 3.12.2026: יתרות הקליטות (הישנה קודם), לפי מוצר; רק אותו סניף ושעוד לא נוצלו
    const rxBy = new Map(), rxUse = new Map();
    RX.filter((x) => x.exists && x.get('op') === true && x.get('br') === br && rxLeft(x.data()) > 0).sort((a, b) => (a.get('t') || 0) - (b.get('t') || 0))
      .forEach((x) => { const p = x.get('pid'); if (!rxBy.has(p)) rxBy.set(p, []); rxBy.get(p).push(x); });
    const rxTake = (pid, qty) => {
      const L = rxBy.get(pid) || [], got = [];
      let need = qty;
      for (const x of L) {
        if (need <= 0) break;
        const u = rxUse.get(x.id) || 0, left = O.r3(rxLeft(x.data()) - u);
        if (left <= 0) continue;
        const t = Math.min(left, need);
        rxUse.set(x.id, O.r3(u + t)); need = O.r3(need - t);
        got.push({ po: x.get('po'), no: x.get('no') || 0, rx: x.id, q: O.r3(t) });
      }
      return got;
    };
    if (w.ord) {
      const v = cfg.exists ? cfg.get('vat') : null;
      const vat = isNum(v) && v >= 0 && v <= 100 ? v : PC.VAT0;
      const P = new Map(ps.map((x) => [x.id, x]));
      const qBy = new Map(); // כמות לכל מוצר (קיים: pid; חדש: לפי ברקוד / שם) – כמה שורות לאותו מוצר מצטרפות
      const keyOf = (l) => (l.pid ? 'p:' + l.pid : l.bc ? 'b:' + l.bc : 'n:' + l.n + '|' + l.i);
      act.forEach(({ l, i }) => { const k = keyOf(Object.assign({ i }, l)); qBy.set(k, O.r3((qBy.get(k) || 0) + (l.qty || 0))); });
      const done = new Set();
      const DP = PC.dealPlan(lines); // 15.12.2026: מבצעים בקנייה – עלות רגילה ורווח מבצע לכל מוצר (אותו חישוב במסך)
      const supOk = sup && O.digRun(sup) < 8 ? sup : '';
      const hd = { sup, supId: h.supId !== undefined ? h.supId : (d.supId || ''), inv: h.inv !== undefined ? h.inv : (d.inv || ''), date: h.date !== undefined ? h.date : (d.date || '') };
      for (const { l, i } of act) {
        const k = keyOf(Object.assign({ i }, l));
        if (done.has(k)) continue; // שורה נוספת לאותו מוצר – הכמות כבר נספרה
        done.add(k);
        let qty = br ? qBy.get(k) : 0;
        // 3.12.2026: מה שכבר נקלט מול הזמנת רכש לא עולה שוב במלאי; רק העודף
        const rxg = qty && l.pid ? rxTake(l.pid, qty) : [];
        const rxq = O.r3(rxg.reduce((a, x) => a + x.q, 0));
        if (rxq) { qty = O.r3(qty - rxq); out[i].po = rxg.map((x) => ({ po: x.po, no: x.no, q: x.q })); res.po = O.r3(res.po + rxq); }
        const ext = {};
        for (const f of ['pk', 'ct', 'wp']) if (l[f] != null) ext[f] = l[f];
        if (typeof l.cto === 'boolean') ext.cto = l.cto;
        const dg = DP.G[keyOf(Object.assign({ i }, l))] || null; // אותו מפתח כמו PC.dealKey
        const regEx = dg && l.cost != null ? dg.reg : l.cost; // 15.12.2026: במלאי – העלות הרגילה (הגבוהה מבין השורות / לפני המבצע)
        if (regEx != null) ext.cost = PC.withVat(regEx, vat); // החלטה 2: במלאי העלות כולל מע"מ
        const pool = (pid, cur) => { // מאגר המבצע: יחידות שנקנו במבצע ורווח ליחידה (כולל מע"מ, כמו העלות). נוסף למה שנשאר
          if (!dg || !(dg.dq > 0) || !(dg.g > 0)) return;
          const q0 = cur && cur.exists && isNum(cur.get('q')) && cur.get('q') > 0 ? cur.get('q') : 0, u0 = q0 && isNum(cur.get('u')) ? cur.get('u') : 0;
          const u1 = dg.g * (100 + vat) / 100 / dg.dq, q = O.r3(q0 + dg.dq); // סבב 1, ליקוי 4: בלי עיגול לאגורה ליחידה
          tx.set(db.doc(`prod/${pid}/p/deal`), { q, u: Math.round((q0 * u0 + dg.dq * u1) * 10000 / q) / 10000, at: now, pinv: id });
          res.dl = (res.dl || 0) + 1;
        };
        try {
          if (l.pid) {
            const p = P.get(l.pid);
            if (!p || !p.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
            const o = p.data() || {};
            const sv = savPlan(regEx !== l.cost ? Object.assign({}, l, { cost: regEx }) : l, C0.get(l.pid), SV.get(l.pid), vat, EMP, id, now); // 29.11.2026: חיסכון לפי עובד / זיכוי
            if (sv && sv.keepCost) delete ext.cost; // "צריך חשבונית זיכוי": במלאי נשארת העלות הקודמת
            const price = l.price != null ? l.price : o.price;
            const name = l.nm && l.nm !== o.name ? l.nm : o.name; // שינוי שם (שלב 2): השם הקודם והשם בחשבונית – לכינויים
            const cs = l.cat ? { cat: l.cat, sub: l.sub || null } : {}; // 2.12.2026: שינוי קטגוריה במוצר קיים (sub ריק = נמחקת)
            // 22.12.2026: מוצר מוסתר ("מלאי לא פעיל", on:false) שנכנס בחשבונית – חוזר לבד להיות פעיל
            const c = O.prodClean(w, Object.assign({ name, price, barcode: o.barcode || l.bc || '', on: true }, ext, cs, !o.sup && supOk ? { sup: supOk } : {}));
            const extra = qty ? { [`q.${br}`]: O.r3(O.qOf(o, br) + qty), lin: now } : {}; // lin = הגעה אחרונה ("הגיע השבוע" בהזמנה), 7.12.2026
            if (name !== o.name) extra.al = alMerge(o.al, [o.name, l.n], c.name);
            // 22.12.2026 (בקשת בעל הפרויקט): שורה שקושרה למוצר קיים בשם אחר ("נייר ידיים תעשייתי…" → "נייר ידיים רחב") – השם בחשבונית
            // נשמר ככינוי, כדי שחיפוש בהזמנה לפי השם שבחשבונית ימצא את המוצר. רק כשהוא עוד לא שם (השוואה אחרי נרמול, PM.key)
            else if (l.n && PM.key(l.n) !== PM.key(o.name) && !(Array.isArray(o.al) && o.al.some((a) => PM.key(a) === PM.key(l.n)))) extra.al = alMerge(o.al, [l.n], c.name);
            O.prodPut(tx, db, w, l.pid, o, c, now, extra);
            if (qty) tx.set(O.stockRef(db), { prod: l.pid, name: c.name, br, delta: qty, why: 'pinv', note: `חשבונית ${d.inv || ''} ${sup}`.trim().slice(0, 300), pinv: id, by: w.uid, at: now });
            pool(l.pid, DL.get(l.pid));
            if (sv) { const z = savWrite(tx, db, w, sv, { pid: l.pid, pn: c.name, i, qty: qBy.get(k) || 0, pinv: id, hd, vat, now }); res.sv += z.sv; res.cr += z.cr; }
            res.updated++;
          } else {
            const nid = 'p' + crypto.createHash('sha1').update(id + '|' + i).digest('hex').slice(0, 24);
            const sku = l.sku && O.digRun(l.sku) < 8 ? { sku: l.sku } : {};
            const c = O.prodClean(w, Object.assign({ name: l.nm || l.n, price: l.price, barcode: l.bc || '', on: true, cat: l.cat }, l.sub ? { sub: l.sub } : {}, ext, supOk ? { sup: supOk } : {}, sku));
            const al = l.nm ? alMerge([], [l.n], c.name) : [];
            O.prodPut(tx, db, w, nid, null, c, now, Object.assign({ q: qty ? { [br]: qty } : {}, src: 'pinv' }, qty ? { lin: now } : {}, al.length ? { al } : {}));
            if (qty) tx.set(O.stockRef(db), { prod: nid, name: c.name, br, delta: qty, why: 'pinv', note: `חשבונית ${d.inv || ''} ${sup}`.trim().slice(0, 300), pinv: id, by: w.uid, at: now });
            pool(nid, null);
            out[i].pid = nid; // נשמר בחשבונית הסגורה – איזה מוצר נוצר
            res.added++;
          }
          res.qty = O.r3(res.qty + qty);
        } catch (e) {
          if (e instanceof HttpsError) throw new HttpsError(e.code, `שורה ${i + 1}: ${e.message}`, e.details);
          throw e;
        }
      }
    }
    // 3.12.2026: קישור הקליטות לחשבונית (porx.used / lk), אחרי כל הקריאות
    for (const x of RX) {
      const u = rxUse.get(x.id);
      if (!u) continue;
      const d1 = x.data(), used = O.r3((d1.used || 0) + u);
      tx.update(x.ref, { used, op: used < (d1.q || 0), lk: (Array.isArray(d1.lk) ? d1.lk : []).concat([{ pinv: id, q: u, t: now }]).slice(-20) });
    }
    const fin = { by: w.uid, name: w.uname, t: now, rq: reqId, br: br || '', res: { added: res.added, updated: res.updated, qty: res.qty, sv: res.sv, cr: res.cr, po: res.po } };
    tx.update(ref, Object.assign({ st: 'done', lines: out, n: out.length, fin, lk: FieldValue.delete(), upd: now, rev: rev + 1 }, h));
  });
  if (cp0 && !res.dup) await O.cpAlert(db, w, cp0);
  return res;
}

// piVoid({ id }) – מנהל: הסרה מהתמחור בלי לעדכן מלאי (למשל חשבונית שנדחתה). לא על חשבונית שנעולה אצל מישהו אחר
async function piVoid(request) {
  const w = await pw(request);
  if (w.role !== 'manager') throw deny('manager-only', 'הפעולה מותרת למנהל בלבד');
  const input = inputObject(request);
  O.onlyKeys(input, ['id']);
  const ref = T.tdb().doc('pinv/' + O.idOf(input.id, 'חשבונית'));
  const now = Date.now();
  let dup = false;
  await T.tdb().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (s.exists && s.get('st') === 'void') { dup = true; return; }
    const d = open(s);
    if (fresh(d.lk, now) && d.lk.uid !== w.uid) throw lockedErr(d.lk);
    tx.update(ref, { st: 'void', fin: { by: w.uid, name: w.uname, t: now, void: true }, lk: FieldValue.delete(), upd: now });
  });
  return { ok: true, dup };
}

// piImg({ id, k, np, data }) – צילום החשבונית בענן (שלב 4), כדי שכל מי שמטפל יראה אותו: חלק k מתוך np, כמו supinv –
//   pinv/{id}/p/{k} { data } (עד IMG_CH תווים לחלק, עד IMG_MAX חלקים). המסמך מקבל np (מספר החלקים) רק בחלק האחרון, כך שצילום חלקי
//   לא מוצג. החלק הראשון חייב להיות תמונה / PDF (data:) או PAGES:[...] (כמה עמודים, כמו fput במכשיר). כתיבה חוזרת – דורסת (ניסיון חוזר).
//   מי: מי שיצר את החשבונית (by – גם עובד בלי prc, ששלח אותה), או מנהל. רק חשבונית פתוחה (st:'new'). הקריאה – לפי החוקים (pinv/{id}/p/{k}).
const IMG_CH = 700000, IMG_MAX = 8;
const IMG_HEAD = /^(data:image\/(jpeg|png|webp);base64,|data:application\/pdf;base64,|PAGES:\["data:image\/(jpeg|png|webp);base64,)/;
const IMG_CHARS = /^[A-Za-z0-9+/=:;,"\[\]._-]+$/;
async function piImg(request) {
  const w = feats(await requireStaff(request));
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'k', 'np', 'data']);
  const id = O.idOf(input.id, 'חשבונית');
  const { k, np, data } = input;
  if (!Number.isInteger(np) || np < 1 || np > IMG_MAX) throw bad('img-big', `הצילום גדול מדי (עד ${IMG_MAX} חלקים)`);
  if (!Number.isInteger(k) || k < 0 || k >= np) throw bad('bad-part', 'חלק לא תקין');
  if (typeof data !== 'string' || !data.length || data.length > IMG_CH) throw bad('img-big', `חלק בצילום: עד ${IMG_CH} תווים`);
  if (!IMG_CHARS.test(data) || (k === 0 && !IMG_HEAD.test(data))) throw bad('bad-img', 'הקובץ אינו תמונה או PDF');
  const db = T.tdb();
  const ref = db.doc('pinv/' + id);
  const s = await ref.get();
  const d = open(s);
  if (d.by !== w.uid && w.role !== 'manager') throw deny('not-owner', 'רק מי ששלח את החשבונית או מנהל מעלים את הצילום');
  await ref.collection('p').doc(String(k)).set({ data });
  if (k === np - 1) {
    const old = Number.isInteger(d.np) ? d.np : 0;
    for (let x = np; x < Math.min(old, IMG_MAX); x++) await ref.collection('p').doc(String(x)).delete(); // צילום קודם עם יותר חלקים
    await ref.update({ np, img: Date.now() });
  }
  return { ok: true, k, np };
}

// הליבה של piImg לצילום שלם (טריגר piInbox): du = 'data:...' או 'PAGES:[...]', כמו upImg באפליקציה. אותן בדיקות ואותו מבנה
// (pinv/{id}/p/{k}, np ו-img במסמך). צילום גדול מ-IMG_MAX חלקים / לא תמונה – לא נשמר (כמו באפליקציה) ומחזיר 0
async function imgCore(id, du) {
  if (typeof du !== 'string' || !du.length || !IMG_HEAD.test(du) || !IMG_CHARS.test(du)) return 0;
  const np = Math.ceil(du.length / IMG_CH);
  if (np < 1 || np > IMG_MAX) return 0;
  const ref = T.tdb().doc('pinv/' + id);
  const d = open(await ref.get());
  for (let k = 0; k < np; k++) await ref.collection('p').doc(String(k)).set({ data: du.slice(k * IMG_CH, (k + 1) * IMG_CH) });
  const old = Number.isInteger(d.np) ? d.np : 0;
  for (let x = np; x < Math.min(old, IMG_MAX); x++) await ref.collection('p').doc(String(x)).delete();
  await ref.update({ np, img: Date.now() });
  return np;
}

// piPromo – מבצע ללקוחות פרטיים מתוך תמחור חשבונית (2.12.2026, בקשת בעל העסק). אותו אוסף promo של מבצעי הקופה,
//   אותו ניקוי ובדיקה (pos-sale.js promoClean + lib/pos-promo.js check). מי: מנהל, או עובד עם prc (החלטת בעל העסק). רק עסק עם הזמנות (מלאי בענן).
//   סוגים מכאן: fixed (מחיר ליחידה), nForX (כמות במחיר – הכמות ב-cnt), pct (אחוז). מחירים באגורות. מבצע מסוג אחר – רק מוצג.
//   op:'get' { pids[] } → { pr:[מבצע + mine:[pid…]] (מבצעים שעוד לא הסתיימו ונוגעים במוצרים – לפי pids או לפי הקטגוריה), all:[מבצעים פעילים/עתידיים מהסוגים שלמעלה, לצירוף] }
//   op:'set' { id?, pid, p:{ n, type, pct?|price?, cnt?, from?, to?, on } } – חדש (pids:[pid]) / עריכה (שאר השדות – pids, cats, מועדון – נשמרים)
//   op:'att' { id, pid } – צירוף המוצר למבצע קיים. op:'det' { id, pid } – הוצאת המוצר ממבצע (לא המוצר האחרון – אז מכבים)
//   כל כתיבה: cx:'q' – ממתין להעברה לכספית (שלב ב', אחרי היכרות טופס המבצע בכספית). מבצע שכבר חל על מכירות לא משנה אותן (נ13).
const PRO_T = ['fixed', 'nForX', 'pct'];
const PRO_V = ['id', 'n', 'type', 'on', 'from', 'to', 'pct', 'price', 'cnt', 'clubOnly'];
const PID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const proView = (s) => { const x = s.data() || {}; const o = { id: s.id }; for (const k of PRO_V.slice(1)) if (x[k] !== undefined) o[k] = x[k];
  if (x.type === 'nForX' && o.cnt === undefined && Number.isInteger(x.n)) { o.cnt = x.n; o.n = ''; } // נתון ישן: n = הכמות
  o.np = Array.isArray(x.pids) ? x.pids.length : 0; o.nc = Array.isArray(x.cats) ? x.cats.length : 0; o.ed = PRO_T.includes(x.type); o.cx = x.cx || '';
  if (x.src === 'cx') { o.ed = false; o.xs = 'cx'; o.ro = x.ro === true; } // שלב 3: מבצע מכספית – לצפייה בלבד (xs = המקור; ro = גם לא חל בקופה)
  return o; };
async function piPromo(request) {
  const w = await pw(request);
  if (!w.ord) throw pre('no-orders', 'מבצע מתוך התמחור – רק בעסק עם מלאי (הזמנות)');
  const input = inputObject(request);
  const op = input.op;
  const db = T.tdb();
  const now = Date.now();
  const today = new Date(now).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const live = (x) => !(typeof x.to === 'string' && x.to && x.to < today); // לא הסתיים
  if (op === 'get') {
    O.onlyKeys(input, ['op', 'pids']);
    const pids = Array.isArray(input.pids) ? [...new Set(input.pids)] : null;
    if (!pids || pids.length > MAX_LINES || pids.some((p) => typeof p !== 'string' || !PID_RE.test(p))) throw bad('bad-input', 'רשימת מוצרים לא תקינה');
        const ps = pids.length ? await db.getAll(...pids.map((p) => db.doc('prod/' + p))) : [];
    // רק cat של המוצר – כמו מנוע המבצעים בקופה (pos-promo.js scoped: l.cat), כדי שלא יוצג "במבצע" על מבצע שלא חל בקופה (סבב בדיקה 1)
    const cat = new Map(ps.filter((s) => s.exists).map((s) => [s.id, [s.get('cat')].filter((c) => typeof c === 'string' && c)]));
    // כל המבצעים, בעמודים (מבצעים לא נמחקים ו"שכפול לשבוע הבא" מוסיף – בלי תקרה שמפספסת מבצעים חדשים; סבב בדיקה 1). עד 20,000 – הגנה
    const docs = [];
    for (let last = null; docs.length < 20000;) {
      let q = db.collection('promo').orderBy(FieldPath.documentId()).limit(1000);
      if (last) q = q.startAfter(last);
      const g = await q.get();
      docs.push(...g.docs);
      if (g.size < 1000) break;
      last = g.docs[g.size - 1].id;
    }
    const pr = [], att = [];
    for (const s of docs) {
      const x = s.data() || {};
      if (!live(x)) continue;
      const P = Array.isArray(x.pids) ? x.pids : [], C = Array.isArray(x.cats) ? x.cats : [];
      const mine = pids.filter((p) => P.includes(p) || (cat.get(p) || []).some((c) => C.includes(c)));
      if (mine.length) pr.push(Object.assign(proView(s), { mine }));
      if (PRO_T.includes(x.type) && P.length && !C.length && x.src !== 'cx') att.push(proView(s)); // שלב 3: מבצע מכספית – לא לצירוף
    }
    const by = (a, b) => String(a.from || '').localeCompare(String(b.from || '')) || String(a.n || '').localeCompare(String(b.n || ''), 'he');
    return { ok: true, pr: pr.sort(by), all: att.sort(by).slice(0, 200), today };
  }
  if (!['set', 'att', 'det'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  O.onlyKeys(input, op === 'set' ? ['op', 'id', 'pid', 'p'] : ['op', 'id', 'pid']);
  const pid = input.pid;
  if (typeof pid !== 'string' || !PID_RE.test(pid)) throw bad('bad-input', 'מוצר לא תקין');
  if (input.id != null && (typeof input.id !== 'string' || !PID_RE.test(input.id))) throw bad('bad-input', 'מבצע לא תקין');
  if (op !== 'set' && !input.id) throw bad('bad-input', 'מבצע לא תקין');
  if (input.id && /^cx_/.test(input.id)) throw pre('promo-ro', 'מבצע מכספית – לצפייה בלבד. משנים אותו בכספית.'); // שלב 3: המזהים האלה שמורים לייבוא
  const { promoClean } = require('./pos-sale')._core; // טעינה מאוחרת – בלי תלות מעגלית בטעינת הקבצים
  let p = null;
  if (op === 'set') {
    p = input.p;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw bad('bad-input', 'פרטי המבצע חסרים');
    O.onlyKeys(p, ['n', 'type', 'pct', 'price', 'cnt', 'from', 'to', 'on'], 'מבצע');
    if (!PRO_T.includes(p.type)) throw bad('bad-type', 'סוג מבצע לא נתמך כאן');
    if (typeof p.on !== 'boolean') throw bad('bad-promo', 'פעיל – כן/לא');
    if (p.type === 'pct' && !(typeof p.pct === 'number' && p.pct > 0 && p.pct < 100)) throw bad('bad-pct', 'אחוז ההנחה – בין 1 ל-99');
    if (p.type !== 'pct' && !(Number.isInteger(p.price) && p.price > 0 && p.price <= 10000000)) throw bad('bad-price', 'מחיר המבצע לא תקין');
    if (p.type === 'nForX' && !(Number.isInteger(p.cnt) && p.cnt >= 2 && p.cnt <= 100)) throw bad('bad-n', 'כמות – 2 עד 100');
    if (!input.id && typeof p.to === 'string' && p.to && p.to < today) throw bad('bad-promo', 'תאריך הסיום כבר עבר');
  }
  const ref = input.id ? db.doc('promo/' + input.id) : db.collection('promo').doc();
  let res = null;
  await db.runTransaction(async (tx) => {
    const [s, ps] = await tx.getAll(ref, db.doc('prod/' + pid));
    if (!ps.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
    if (input.id && !s.exists) throw new HttpsError('not-found', 'המבצע לא נמצא', { reason: 'no-promo' });
    const x = s.exists ? s.data() || {} : {};
    if (x.src === 'cx') throw pre('promo-ro', 'מבצע מכספית – לצפייה בלבד. משנים אותו בכספית.'); // שלב 3: לא עריכה, לא צירוף, לא הוצאה
    const P = Array.isArray(x.pids) ? x.pids.slice() : [];
    let o;
    if (op === 'set') {
      if (s.exists && !PRO_T.includes(x.type)) throw pre('promo-kind', 'מבצע מהסוג הזה נערך רק ב"ניהול מכירה" בקופה');
      if (s.exists && !P.length && !(Array.isArray(x.cats) && x.cats.length)) throw pre('promo-kind', 'מבצע על כל המוצרים נערך רק ב"ניהול מכירה" בקופה');
      const keep = {};
      for (const k of ['pids', 'cats', 'clubOnly', 'custGrp', 'maxPerCust', 'prio', 'auto']) if (x[k] !== undefined) keep[k] = x[k];
      if (!(Array.isArray(keep.cats) && keep.cats.length) && !P.includes(pid)) keep.pids = P.concat(pid); // מבצע על קטגוריה – המוצר כבר בתחום
      if (!s.exists) keep.pids = [pid];
      const v = { n: p.n, type: p.type, on: p.on };
      if (p.type === 'pct') v.pct = p.pct; else v.price = p.price;
      if (p.type === 'nForX') v.cnt = p.cnt;
      if (typeof p.from === 'string' && p.from) v.from = p.from;
      if (typeof p.to === 'string' && p.to) v.to = p.to;
      o = promoClean(Object.assign(keep, v));
      // crAt (0.1.31): רק במבצע חדש; בעריכה – נשמר אם יש, ואף פעם לא נוסף (מבצע בלי crAt = ישן, לא מועבר לכספית אוטומטית)
      o = Object.assign(o, { upd: now, by: w.uid, cx: 'q' }, s.exists ? Object.assign({ at: x.at || now }, x.src ? { src: x.src } : {}, Number.isInteger(x.crAt) ? { crAt: x.crAt } : {}) : { at: now, crAt: now, src: 'pinv' });
      if (s.exists && x.dupOf) o.dupOf = x.dupOf;
      tx.set(ref, o);
    } else {
      if (!PRO_T.includes(x.type) || (Array.isArray(x.cats) && x.cats.length)) throw pre('promo-kind', 'מבצע מהסוג הזה נערך רק ב"ניהול מכירה" בקופה');
      if (op === 'att') {
        if (!live(x)) throw pre('promo-ended', 'המבצע הזה כבר הסתיים');
        if (P.includes(pid)) { res = { ok: true, id: ref.id, dup: true }; return; }
        if (P.length >= 500) throw bad('bad-promo', 'במבצע כבר 500 מוצרים');
        tx.update(ref, { pids: FieldValue.arrayUnion(pid), upd: now, by: w.uid, cx: 'q' });
      } else {
        if (!P.includes(pid)) { res = { ok: true, id: ref.id, dup: true }; return; }
        const rest = P.filter((q) => q !== pid);
        tx.update(ref, rest.length ? { pids: rest, upd: now, by: w.uid, cx: 'q' } : { on: false, upd: now, by: w.uid, cx: 'q' }); // המוצר האחרון – המבצע נכבה (לא נשאר מבצע על כל המוצרים)
      }
    }
    res = { ok: true, id: ref.id };
  });
  return res;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`pricing: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
// piPoRx({ id, br?, po?:[...] }) → { L:[{ pid, po, no, q, t }], sup } – מה שנקלט ועוד לא קוזז, למסך התמחור ("נקלט כבר בהזמנת רכש מס' X").
//   בלי po – לפי ספק החשבונית ותאריכה (אוטומטי); עם po – ההזמנות שנבחרו. רק לצפייה; הקיזוז עצמו – ב-piFinish
async function piPoRx(request) {
  const w = await pw(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'br', 'po', 'supId']);
  const id = O.idOf(input.id, 'חשבונית');
  const poIds = poIdsIn(input.po);
  if (!w.ord) return { L: [], sup: '' };
  const db = T.tdb();
  const s = await db.doc('pinv/' + id).get();
  if (!s.exists) throw new HttpsError('not-found', 'החשבונית לא נמצאה', { reason: 'no-inv' });
  const d = s.data();
  const br = O.brOf(w, input.br);
  const sup = input.supId !== undefined && input.supId !== null && input.supId !== '' ? O.idOf(input.supId, 'ספק') : (d.supId || '');
  const refs = await rxCands(db, sup, d.date || '', poIds, Date.now());
  const ss = refs.length ? await db.getAll(...refs) : [];
  const L = ss.filter((x) => x.exists && x.get('br') === br && rxLeft(x.data()) > 0).map((x) => ({ pid: x.get('pid'), po: x.get('po'), no: x.get('no') || 0, q: rxLeft(x.data()), t: x.get('t') || 0 })).sort((a, b) => a.t - b.t);
  return { L, sup };
}

const FNS = { piPoRx, piCreate, piClaim, piBeat, piRelease, piDraft, piFinish, piVoid, piImg, piSavList, piCredList, piCredClose, piCredLink, piCredUpd, piPromo };
for (const [k, f] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, f));
Object.defineProperty(exports, '_core', { enumerable: false, value: { cleanLine, cleanLines, soft, normSup, matches, alMerge, LOCK_MS, MAX_LINES, IMG_CH, IMG_MAX, feats, createCore, imgCore, savPlan, segsOf, ymAdd } });
