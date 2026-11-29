// ספיישל פרינט – כרטיסיות הדפסה (משימה 2026-11-29, שלב 3). פונקציות טהורות – בלי Firestore, כדי שהמסך (sp.js) והשרת (functions/sp.js) יחשבו בדיוק אותו דבר.
// מקור החישוב: הקובץ המקורי "ספיישל פרינט – ניהול כרטיסיות הדפסה" (cost / actCost / itemCost / tot / check / addYears / daysLeft / parseTable / normDate).
// החישוב בשקלים זהה למקור (אותו סדר פעולות ואותו עיגול לאגורה); השרת שומר אגורות (שלמים): ag(v) = Math.round(v * 100) אחרי החישוב.
// סוג כרטיסייה (types[k]): { n, price (₪ לפני מע"מ = יתרת הפתיחה), pay, c (צבע לדף A4) | null, b (שחור־לבן) | null, a3c? (צבע A3), thin, thick (תוספת נייר לדף A4), col, ic? }.
// פריט/סוג פעילות (items[]): { id, name, price (₪), mode: 'page' (לכל דף, A3 כפול) | 'unit' (ליחידה), pk? (שייך רק לסוג כרטיסייה אחד) }.
// אותו קובץ בדיוק: app-source/www/sp-calc.js (בדיקה ב-sp-calc.unit.test.js). בדפדפן: window.SpCalc.

(function (root) {
'use strict';
const VAT = 0.18, MINP = 20, YEARS = 5;
const TZ = 'Asia/Jerusalem';
// ברירת המחדל של המקור (DEF) – כשאין spcfg/main.types
const DEF = {
  basic: { n: 'בסיס A4', price: 800, pay: 10, c: 0.80, b: 0.18, thin: 0.20, thick: 0.50, col: 'var(--pr)' },
  inst: { n: 'מוסדית A4', price: 4800, pay: 12, c: 0.48, b: 0.15, thin: 0.20, thick: 0.50, col: 'var(--pk)' },
  ads: { n: 'פרסום A3', price: 950, pay: 10, c: 0.75, a3c: 0.95, b: null, thin: 0, thick: 0.50, col: 'var(--yl)' },
  bw: { n: 'שחור־לבן A4', price: 1400, pay: 10, c: null, b: 0.14, thin: 0, thick: 0, col: '#1b1d22' },
};
const defTypes = () => JSON.parse(JSON.stringify(DEF));

// ---- חישוב העלות (₪), זהה למקור. P = סוג הכרטיסייה ----
// מקור: cost(pk,size,mode,paper,qty) עם P=PK[pk.type]. null = השילוב לא זמין בכרטיסייה (אין מחיר לצבע / לשחור־לבן)
function cost(P, size, mode, paper, qty) {
  if (!P) return null;
  const f = size === 'A3' ? 2 : 1, r = mode === 'c' ? P.c : P.b;
  // 30.11.2026: A3 צבע עם מחיר משלו (a3c) זמין גם כשאין מחיר ל-A4 צבע (חבילת A3 בלבד)
  const base = size === 'A3' ? (mode === 'c' && P.a3c != null ? P.a3c : r == null ? null : r * 2) : r;
  if (base == null) return null;
  const add = paper === 'thin' ? P.thin : paper === 'thick' ? P.thick : 0;
  return Math.round(qty * (base + add * f) * 100) / 100;
}
// סוג פעילות (x.act): ליחידה – מחיר × כמות; לכל דף – מחיר × כמות (A3 כפול)
function actCost(x, it) { return it.mode === 'unit' ? it.price * x.qty : it.price * x.qty * (x.size === 'A3' ? 2 : 1); }
// פריט נוסף להדפסה רגילה (x.item): ליחידה – מחיר × iq; לכל דף – מחיר × כמות הדפים (A3 כפול)
function itemCost(x, items) {
  const it = (items || []).find((i) => i.id === x.item);
  if (!it) return 0;
  return it.mode === 'unit' ? it.price * (x.iq || 1) : it.price * x.qty * (x.size === 'A3' ? 2 : 1);
}
// x = { act?, item?, iq?, size, mode, paper, qty }. מחזיר ₪ מעוגל לאגורה, או null (שילוב לא זמין / מוצר לא נמצא)
function tot(x, P, items) {
  if (x.act) { const it = (items || []).find((i) => i.id === x.act); return it ? Math.round(actCost(x, it) * 100) / 100 : null; }
  const c = cost(P, x.size, x.mode, x.paper, x.qty);
  return c == null ? null : Math.round((c + itemCost(x, items)) * 100) / 100;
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
function checkUse(x, pk, P, items, today) {
  const e = (reason, msg) => ({ reason, msg });
  if (!pk) return e('no-pack', 'לא נבחרה חבילה.');
  if (x.act) {
    const it = (items || []).find((i) => i.id === x.act);
    if (!it) return e('no-item', 'המוצר לא נמצא.');
    if (it.pk && it.pk !== pk.t) return e('item-pack', 'המוצר אינו שייך לחבילה זו.');
    if (!(x.qty >= 1)) return e('bad-qty', 'יש להזין כמות.');
  } else if (!(x.qty >= MINP)) return e('min-pages', `מינימום להדפסה: ${MINP} דפים.`);
  if (daysLeft(pk.exp, today) < 0) return e('expired', 'תוקף החבילה פג.');
  const c = totAg(x, P, items);
  if (c == null) return x.act ? e('no-item', 'המוצר לא נמצא.') : x.mode === 'c' ? e('no-color', P && P.c == null && P.a3c != null ? 'בחבילה הזו הדפסת צבע זמינה רק בגודל A3.' : 'החבילה אינה כוללת הדפסת צבע.') : e('no-bw', 'החבילה אינה כוללת הדפסת שחור־לבן.');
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

const api = { VAT, MINP, YEARS, TZ, DEF, defTypes, cost, actCost, itemCost, tot, ag, totAg, ilDay, addYears, daysLeft, validDay, pkStatus, live, isLow, checkUse, fmt, parseTable, normDate, normPh, findCust, findType, parseBal };
// שרת (Node) – module.exports; המסך (דפדפן) – window.SpCalc. אותו קובץ בדיוק: app-source/www/sp-calc.js
if (typeof module === 'object' && module.exports) module.exports = api; else root.SpCalc = api;
})(typeof self !== 'undefined' ? self : this);
