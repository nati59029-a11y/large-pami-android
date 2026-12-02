// ספיישל פרינט – כרטיסיות הדפסה (משימה 2026-11-29, שלב 3). פונקציות טהורות – בלי Firestore, כדי שהמסך (sp.js) והשרת (functions/sp.js) יחשבו בדיוק אותו דבר.
// מקור החישוב (מ-1.12.2026): הקובץ "print-cards_17.html" (cost / paperAdd / papA3 / itPrice / actCost / itemCost / tot / check / normTypes / mig25–27),
// ולפניו הקובץ המקורי (addYears / daysLeft / parseTable / normDate).
// החישוב בשקלים זהה לקובץ (אותו סדר פעולות ואותו עיגול לאגורה); השרת שומר אגורות (שלמים): ag(v) = Math.round(v * 100) אחרי החישוב.
// סוג כרטיסייה (types[k]): { n, price (₪ לפני מע"מ = יתרת הפתיחה), pay, c (צבע לדף A4) | null, b (שחור־לבן) | null, a3c? (צבע A3),
//   papers? [{ k, n, p (תוספת לגיליון A4), a3? (תוספת לגיליון A3; חסר = p×2), h? (1 = נייר כבד: "לכל 250 דף" נספר לפי 150) }],
//   thin, thick (ישן: תוספת נייר לדף A4 – כשאין papers הרשימה נגזרת מהם, כמו normTypes בקובץ), col, ic? }.
// פריט (items[]): { id, name, price (₪, A4), a3? (₪ ל-A3; חסר = כפול בחיוב לדף, זהה בחיוב ליחידה), mode: 'page' (לכל דף) | 'unit' (ליחידה) | 'batch' (לכל 250 דף), pk?, ic? }.
// אותו קובץ בדיוק: app-source/www/sp-calc.js (בדיקה ב-sp-calc.unit.test.js). בדפדפן: window.SpCalc.

(function (root) {
'use strict';
const VAT = 0.18, MINP = 20, YEARS = 5;
const TZ = 'Asia/Jerusalem';
// ברירת המחדל של הקובץ (DEF) – כשאין spcfg/main.types. 1.12.2026: פרסום – צבע 0.65, A3 צבע 0.90 (היה 0.75 / 0.95)
const DEF = {
  basic: { n: 'בסיס A4', price: 800, pay: 10, c: 0.80, b: 0.18, thin: 0.20, thick: 0.50, col: 'var(--pr)' },
  inst: { n: 'מוסדית A4', price: 4800, pay: 12, c: 0.48, b: 0.15, thin: 0.20, thick: 0.50, col: 'var(--pk)' },
  ads: { n: 'פרסום A3', price: 950, pay: 10, c: 0.65, a3c: 0.9, b: null, thin: 0, thick: 0.50, col: 'var(--yl)' },
  bw: { n: 'שחור־לבן A4', price: 1400, pay: 10, c: null, b: 0.14, thin: 0, thick: 0, col: '#1b1d22' },
};
const defTypes = () => JSON.parse(JSON.stringify(DEF));
// רשימות הנייר והפריטים של הקובץ (INST_PAPERS / INST_ITEMS / BASIC_PAPERS / BASIC_ITEMS), מילה במילה. פריט: [שם, מחיר A4, מחיר A3, אופן חיוב]
const INST_PAPERS = [{ k: 'reg', n: 'נייר לבן 80 גרם', p: 0 }, { k: 'rec', n: 'ממוחזר', p: 0 }, { k: 'thin', n: 'כרומו 115–130 גרם', p: 0.2 }, { k: 'g170', n: '170–200 גרם', p: 0.3, a3: 0.5 }, { k: 'g300', n: '300 גרם', p: 0.3, a3: 1, h: 1 }, { k: 'cr200', n: '200 קרם', p: 0.35 }, { k: 'thick', n: 'כרומו עבה 250–300 גרם', p: 0.5, h: 1 }, { k: 'lam300', n: 'כרומו 300 דמוי למינציה', p: 0, h: 1 }, { k: 'met', n: 'מטאלי', p: 2.3 }, { k: 'stw', n: 'מדבקה לבנה', p: 1.8 }, { k: 'stc', n: 'מדבקה שקופה', p: 2.8 }];
const INST_ITEMS = [['ספירלה מתכת/פלסטיק', 0, 0, 'unit'], ['הידוק לחוברת', 0.35, 0.35, 'unit'], ['הידוק צד', 0.15, 0.15, 'unit'], ['פריט כללי 0.85', 0.85, 0, 'unit'], ['פריט כללי 1', 1, 0, 'unit'], ['ביגים', 30, 25, 'unit'], ['חיתוך', 30, 30, 'unit'], ['למינציה – ציפוי בגלילים', 1, 2, 'page'], ['למינציה – קפסולציה', 1.5, 3, 'page'], ['משלוח פנימי עד ארגז אחד', 30, 30, 'unit'], ['משלוח רחבי הארץ עד ארגז', 50, 50, 'unit']];
const BASIC_PAPERS = [{ k: 'reg', n: 'נייר רגיל', p: 0 }, { k: 'wf', n: 'נטול עץ', p: 0 }, { k: 'col', n: 'נייר צבעוני', p: 0.15 }, { k: 'thin', n: 'כרומו עד 130 גרם', p: 0.2 }, { k: 'thick', n: 'כרומו 250–300 גרם', p: 0.5, h: 1 }, { k: 'bri', n: 'בריסטול נטול עץ עד 200 גרם', p: 0.85, a3: 1.6 }, { k: 'met', n: 'נייר מטאלי', p: 2 }, { k: 'stw', n: 'מדבקה לבנה', p: 1.8 }, { k: 'stc', n: 'מדבקה שקופה', p: 3 }];
const BASIC_ITEMS = [['פריט כללי', 1, 1, 'unit'], ['חיתוך לפי בקשת לקוח', 32, 32, 'batch'], ['כריכת דבק חם', 23, 23, 'unit'], ['ספירלה', 20, 20, 'unit'], ['הידוק צד בודד', 0.15, 0.5, 'unit'], ['הידוק צד כפול', 0.35, 1, 'unit'], ['למינציה – קפסולציה', 2, 4, 'page']];
const MIG = 27; // spcfg/main.mig – גרסת ההגירה האחרונה שהוחלה (mig25–27 של הקובץ)
const LEGACY_PAPERS = ['reg', 'thin', 'thick']; // ערכים שהשרת קיבל תמיד (גם בסוג שאין לו נייר כזה – תוספת 0, כמו במקור)

// ---- נייר ----
// מקור: normTypes – סוג בלי papers מקבל רשימה שנגזרת מ-thin / thick
function papersOf(P) {
  if (!P) return [];
  if (Array.isArray(P.papers)) return P.papers;
  return [{ k: 'reg', n: 'נייר רגיל', p: 0 }].concat(P.thin > 0 || (P.thin === 0 && P.c != null && P.b == null) ? [{ k: 'thin', n: 'כרומו דק', p: P.thin || 0 }] : [], P.thick > 0 ? [{ k: 'thick', n: 'כרומו עבה', p: P.thick, h: 1 }] : []);
}
// מקור: papA3 / paperAdd – תוספת הנייר לגיליון (נייר שלא ברשימה = 0)
const papA3 = (pp) => (pp.a3 != null && pp.a3 !== '' ? +pp.a3 : pp.p * 2);
function paperAdd(P, k, size) { const pp = papersOf(P).find((x) => x.k === k); if (!pp) return 0; return size === 'A3' ? papA3(pp) : +pp.p || 0; }
const paperOk = (P, k) => LEGACY_PAPERS.includes(k) || papersOf(P).some((x) => x.k === k);

// ---- חישוב העלות (₪), זהה לקובץ. P = סוג הכרטיסייה ----
// מקור: cost(pk,size,mode,paper,qty,pq) עם P=PK[pk.type]. pq = כמות גיליונות הנייר (0 = כמות הדפים). null = השילוב לא זמין בכרטיסייה
function cost(P, size, mode, paper, qty, pq) {
  if (!P) return null;
  const r = mode === 'c' ? P.c : P.b;
  // 30.11.2026: A3 צבע עם מחיר משלו (a3c) זמין גם כשאין מחיר ל-A4 צבע (חבילת A3 בלבד). בקובץ – null; בסוגי ברירת המחדל אין הבדל
  const base = size === 'A3' ? (mode === 'c' && P.a3c != null ? P.a3c : r == null ? null : r * 2) : r;
  if (base == null) return null;
  const add = paperAdd(P, paper, size);
  const pn = pq > 0 ? Math.min(qty, pq) : qty;
  return Math.round((qty * base + pn * add) * 100) / 100;
}
// מקור: hasA3 / itPrice – מחיר פריט לגודל
const hasA3 = (i) => i.a3 != null && i.a3 !== '';
function itPrice(i, size) { if (size === 'A3') return hasA3(i) ? +i.a3 : (i.mode === 'page' ? i.price * 2 : i.price); return +i.price; }
// סוג פעילות (x.act): ליחידה / לכל דף – מחיר × כמות; לכל 250 דף – מחיר × מספר החבילות של 250
function actCost(x, it) { const pr = itPrice(it, x.size); if (it.mode === 'batch') return pr * Math.ceil(x.qty / 250); return pr * x.qty; }
// התוספות של הדפסה רגילה: x.items = [{ id, iq }] (הקובץ); x.item + x.iq = פריט אחד (האפליקציה הקודמת)
const itemsOf = (x) => (Array.isArray(x.items) ? x.items : x.item ? [{ id: x.item, iq: x.iq || 1 }] : []);
// ליחידה – מחיר × iq; לכל דף – מחיר × כמות הדפים; לכל 250 דף – לפי 150 בנייר כבד (h). פריט שלא קיים = 0
function itemCost(x, items, P) {
  return itemsOf(x).reduce((a, y) => {
    const it = (items || []).find((i) => i.id === y.id); if (!it) return a;
    const pr = itPrice(it, x.size);
    if (it.mode === 'unit') return a + pr * (y.iq || 1);
    if (it.mode === 'batch') { const pp = papersOf(P).find((z) => z.k === x.paper); return a + pr * Math.ceil(x.qty / (pp && pp.h ? 150 : 250)); }
    return a + pr * x.qty;
  }, 0);
}
// x = { act?, items? | item?+iq?, size, mode, paper, qty, pq? }. מחזיר ₪ מעוגל לאגורה, או null (שילוב לא זמין / מוצר לא נמצא)
function tot(x, P, items) {
  if (x.act) { const it = (items || []).find((i) => i.id === x.act); return it ? Math.round(actCost(x, it) * 100) / 100 : null; }
  const c = cost(P, x.size, x.mode, x.paper, x.qty, x.pq);
  return c == null ? null : Math.round((c + itemCost(x, items, P)) * 100) / 100;
}
// מקור: itStr – תיאור מחיר פריט (מחירון)
function itStr(i, d) {
  d = d || 0; const f = (v) => '₪' + Number(v * (1 - d)).toFixed(2);
  if (i.mode === 'unit') return `${f(i.price)} ליחידה` + (hasA3(i) && +i.a3 !== +i.price ? ` · A3: ${f(i.a3)}` : '');
  if (i.mode === 'batch') return `${f(i.price)} לכל 250 דף (150 דף בכרומו 250 גרם ומעלה)` + (hasA3(i) && +i.a3 !== +i.price ? ` · A3: ${f(i.a3)}` : '');
  return `${f(i.price)} לדף A4 · ${f(itPrice(i, 'A3'))} לדף A3`;
}

// ---- הגירת ההגדרות (mig25 / mig26 / mig27 של הקובץ), טהורה ואידמפוטנטית ----
// d = { types?, items?, mig? } כפי שנשמרו. מחזיר עותק { types, items, mig } – בלי לשנות את d. mig >= MIG = כבר הוחלה (לא נוגעים).
// כמו בקובץ: לבסיס ולמוסדית נוספת רשימת הנייר החדשה, ונוספים הפריטים שחסרים (לפי סוג + שם). מחירים שהמנהל שינה נשמרים:
//   מחיר צבע / ש"ל / A3 משתנה רק אם הוא עדיין ברירת המחדל הישנה (פרסום 0.75 → 0.65, 0.95 → 0.90); a3c של בסיס/מוסדית לא נמחק;
//   ברשימת הנייר החדשה – תוספת "כרומו דק" / "כרומו עבה" לפי הערך השמור (thin / thick); סוג שכבר יש לו papers – לא נוגעים.
function migCfg(d) {
  d = d || {};
  const T = JSON.parse(JSON.stringify(d.types && typeof d.types === 'object' && !Array.isArray(d.types) ? d.types : DEF));
  const I = Array.isArray(d.items) ? JSON.parse(JSON.stringify(d.items)) : [];
  const v = Number.isInteger(d.mig) ? d.mig : 0;
  if (v >= MIG) return { types: T, items: I, mig: v };
  const papers = (tpl, P) => tpl.map((x) => Object.assign({}, x, (x.k === 'thin' || x.k === 'thick') && typeof P[x.k] === 'number' && Number.isFinite(P[x.k]) ? { p: P[x.k] } : {}));
  const add = (pk, id, [n, pr, a3, mode], ic) => {
    if (I.length >= 200 || I.some((i) => (i.pk === pk && i.name === n) || i.id === id)) return;
    I.push(Object.assign({ id, name: n, price: pr, a3, mode, pk }, ic ? { ic } : {}));
  };
  const obj = (P) => P && typeof P === 'object' && !Array.isArray(P);
  // סדר כמו בקובץ: mig27 רץ בטעינה לפני normTypes (שבתוכה mig25 ו-mig26)
  if (v < 27 && obj(T.basic)) add('basic', 'm27b1', ['ביגים', 35, 35, 'unit'], '📑');
  if (v < 25 && obj(T.basic)) {
    if (!Array.isArray(T.basic.papers)) T.basic.papers = papers(BASIC_PAPERS, T.basic);
    BASIC_ITEMS.forEach((x, j) => add('basic', 'm25b' + (j + 1), x));
  }
  if (v < 26) {
    if (obj(T.ads)) { if (T.ads.c === 0.75) T.ads.c = 0.65; if (T.ads.a3c === 0.95) T.ads.a3c = 0.9; }
    if (obj(T.inst)) {
      if (!Array.isArray(T.inst.papers)) T.inst.papers = papers(INST_PAPERS, T.inst);
      INST_ITEMS.forEach((x, j) => add('inst', 'm26i' + (j + 1), x));
    }
  }
  return { types: T, items: I, mig: MIG };
}

// ₪ → אגורות (שלם). null נשאר null
const ag = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100));
const totAg = (x, P, items) => ag(tot(x, P, items));

// ---- תאריכים (YYYY-MM-DD, לפי שעון ישראל) ----
const DAY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
function ilDay(ts) { return DAY_FMT.format(new Date(ts == null ? Date.now() : ts)); }
// מקור: addYears – 29.2 בשנה לא מעוברת = 28.2
function addYears(d, y) {
  const [Y, M, D] = d.split('-').map(Number), ny = Y + y;
  const ok = !(M === 2 && D === 29) || ((ny % 4 === 0 && ny % 100 !== 0) || ny % 400 === 0);
  return `${ny}-${String(M).padStart(2, '0')}-${String(ok ? D : 28).padStart(2, '0')}`;
}
// מקור: daysLeft – ימים עד התוקף (0 = היום האחרון; שלילי = פג)
function daysLeft(exp, today) { return Math.ceil((new Date(exp) - new Date(today || ilDay())) / 864e5); }
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function validDay(v) {
  if (typeof v !== 'string' || !DAY_RE.test(v)) return false;
  const [y, m, d] = v.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

// ---- מצב כרטיסייה (אגורות). pk = { bal, price, exp } ----
// מקור: pkStatus – פג תוקף / אזלה / לתשומת לב (60 יום או פחות מ-10%) / פעילה
function pkStatus(pk, today) {
  const d = daysLeft(pk.exp, today);
  if (d < 0) return ['פג תוקף', 'bad'];
  if (!(pk.bal > 0)) return ['אזלה', 'bad'];
  if (d <= 60 || pk.bal * 10 < pk.price) return ['לתשומת לב', 'warn'];
  return ['פעילה', 'ok'];
}
const live = (pk, today) => pkStatus(pk, today)[1] !== 'bad';
// מקור: low – יתרה של 10% ומטה (balance <= price*0.1)
const isLow = (pk, today) => live(pk, today) && pk.bal * 10 <= pk.price;

// ---- בדיקת הדפסה לפני חיוב (כמו check במקור). מחזיר null או { reason, msg }. pk = { t, bal (אגורות), exp } ----
const fmt = (a) => '₪' + (a / 100).toFixed(2);
// מינימום דפים להדפסה רגילה: spcfg/main.minp (מנהל, 2.12.2026) – מספר שלם 0–1000; חסר / לא תקין = MINP (20, כמו תמיד)
const MINP_MAX = 1000;
const minpOf = (v) => (Number.isInteger(v) && v >= 0 && v <= MINP_MAX ? v : MINP);
// minp – מההגדרות (חסר = 20). כשהוא 0: הדפסה של 0 דפים מותרת רק עם תוספת שעלותה גדולה מ-0
function checkUse(x, pk, P, items, today, minp) {
  const e = (reason, msg) => ({ reason, msg });
  if (!pk) return e('no-pack', 'לא נבחרה חבילה.');
  if (x.act) {
    const it = (items || []).find((i) => i.id === x.act);
    if (!it) return e('no-item', 'המוצר לא נמצא.');
    if (it.pk && it.pk !== pk.t) return e('item-pack', 'המוצר אינו שייך לחבילה זו.');
    if (!(it.price > 0)) return e('no-price', 'יש להגדיר מחיר למוצר בלשונית ניהול.');
    if (!(x.qty >= 1)) return e('bad-qty', 'יש להזין כמות.');
  } else {
    const mp = minpOf(minp);
    if (!(x.qty >= 0)) return e('bad-qty', 'יש להזין כמות.');
    if (!(x.qty >= mp)) return e('min-pages', `מינימום להדפסה: ${mp} דפים.`);
    if (!(x.qty >= 1) && !itemsOf(x).length) return e('bad-qty', 'יש להזין כמות או תוספת.');
    // תוספת של סוג אחר (המסך מציג רק את התוספות של החבילה; השרת לא מחייב תוספת של חבילה אחרת)
    if (itemsOf(x).some((y) => { const it = (items || []).find((i) => i.id === y.id); return it && it.pk && it.pk !== pk.t; })) return e('item-pack', 'התוספת אינה שייכת לחבילה זו.');
  }
  if (daysLeft(pk.exp, today) < 0) return e('expired', 'תוקף החבילה פג.');
  const c = totAg(x, P, items);
  if (c == null) return x.act ? e('no-item', 'המוצר לא נמצא.') : x.mode === 'c' ? e('no-color', P && P.c == null && P.a3c != null ? 'בחבילה הזו הדפסת צבע זמינה רק בגודל A3.' : 'החבילה אינה כוללת הדפסת צבע.') : e('no-bw', 'החבילה אינה כוללת הדפסת שחור־לבן.');
  if (!x.act && !(x.qty >= 1) && !(c > 0)) return e('bad-qty', 'יש להזין כמות או תוספת.');
  if (c > pk.bal) return e('low-balance', `היתרה (${fmt(pk.bal)}) אינה מספיקה לעלות ${fmt(c)}.`);
  return null;
}

// ---- ייבוא CSV / הדבקה (כמו במקור) ----
function parseTable(txt) {
  txt = String(txt || '').replace(/^﻿/, '');
  const first = (txt.split(/\r?\n/).find((l) => l.trim()) || '');
  const delim = first.includes('\t') ? '\t' : ((first.split(';').length > first.split(',').length) ? ';' : ',');
  const rows = []; let row = [], cur = '', inq = false;
  for (let i = 0; i < txt.length; i++) {
    const ch = txt[i];
    if (inq) { if (ch === '"') { if (txt[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else cur += ch; }
    else if (ch === '"' && cur === '') inq = true;
    else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && txt[i + 1] === '\n') i++; row.push(cur); cur = ''; rows.push(row); row = []; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some((c) => c !== ''));
}
const pad2 = (v) => String(v).padStart(2, '0');
// ריק = today. YYYY-MM-DD או D/M/YYYY (גם . או -, שנה בשתי ספרות = 20xx). תאריך לא קיים = null
function normDate(v, today) {
  v = String(v || '').trim(); if (!v) return today || ilDay();
  let y, mo, da, m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) { y = +m[1]; mo = +m[2]; da = +m[3]; }
  else { m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/); if (!m) return null; y = +m[3]; if (y < 100) y += 2000; mo = +m[2]; da = +m[1]; }
  const s = `${y}-${pad2(mo)}-${pad2(da)}`;
  return validDay(s) ? s : null;
}
const normPh = (t) => String(t || '').replace(/\D/g, '').replace(/^972/, '0');
// לקוח קיים לפי שם (בלי רישיות ורווחים בקצוות) או טלפון. list = [{ id, n, ph }]
function findCust(list, name, phone) {
  const n = String(name || '').trim().toLowerCase(), ph = normPh(phone);
  return (list || []).find((c) => (n && String(c.n || '').trim().toLowerCase() === n) || (ph && normPh(c.ph) === ph)) || null;
}
// סוג כרטיסייה לפי שם: קודם התאמה מלאה, אחר כך חלקית. מחזיר [key, P] או null
function findType(types, name) {
  const n = String(name || '').trim().toLowerCase(); if (!n) return null;
  const E = Object.entries(types || {});
  return E.find(([, P]) => P.n.toLowerCase() === n) || E.find(([, P]) => P.n.toLowerCase().includes(n) || n.includes(P.n.toLowerCase())) || null;
}
// יתרה מהקובץ: "₪1,234.50" → 123450 אגורות. ריק = null (יתרת פתיחה מלאה). לא תקין / שלילי = NaN
function parseBal(v) {
  if (v == null || String(v) === '') return null;
  const n = parseFloat(String(v).replace(/[₪,\s]/g, ''));
  return n >= 0 && Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

const api = { VAT, MINP, MINP_MAX, minpOf, YEARS, TZ, DEF, defTypes, MIG, INST_PAPERS, INST_ITEMS, BASIC_PAPERS, BASIC_ITEMS, LEGACY_PAPERS, papersOf, papA3, paperAdd, paperOk, hasA3, itPrice, itemsOf, itStr, migCfg, cost, actCost, itemCost, tot, ag, totAg, ilDay, addYears, daysLeft, validDay, pkStatus, live, isLow, checkUse, fmt, parseTable, normDate, normPh, findCust, findType, parseBal };
// שרת (Node) – module.exports; המסך (דפדפן) – window.SpCalc. אותו קובץ בדיוק: app-source/www/sp-calc.js
if (typeof module === 'object' && module.exports) module.exports = api; else root.SpCalc = api;
})(typeof self !== 'undefined' ? self : this);
