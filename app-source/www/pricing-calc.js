// תמחור מחשבונית ספק (משימה 2026-11-12_תמחור-חשבונית-ספק, שלב 0; החלטות המשתמש 12.11.2026).
// פונקציות טהורות – בלי Firestore, כדי שמסך התמחור והשרת יחשבו בדיוק אותו דבר. כל החישוב באגורות (שלמים).
// ערך ריק / לא מספר / שלילי = null (אין חישוב). 0 = 0.
//
// החלטה 1 – עיגול מחיר סיטונאי: תמיד למעלה לסיום ‎.0 / ‎.5 / ‎.9 בכל טווח המחירים
//   (1.3→1.5, 1.6→1.9, 1.91→2, 10.3→10.5, 10.6→10.9, 10.91→11).
// החלטה 2 – סיטונאי ברירת מחדל = עלות לפני מע"מ × 1.5 ואז עיגול. סיטונאי – בלי מע"מ.
//   אחוז רווח = (מחיר בלי מע"מ − עלות בלי מע"מ) ÷ עלות בלי מע"מ × 100 ("תוספת על העלות").
//   מחיר לצרכן כולל מע"מ – מוריד מע"מ לפני החישוב (marginInc). העלות במלאי (prod/{id}/p/cost) נשמרת כולל מע"מ כמו היום.
// החלטה 3 – יחידת המלאי = מארז; ct = מספר המארזים בקרטון. עלות מארז = מחיר קרטון ÷ ct; מחיר קרטון = מחיר מארז × ct.

(function (root) {
'use strict';
const WS_MUL = 1.5; // החלטה 2
const VAT0 = 18; // ברירת המחדל כמו ordcfg/main.vat
// מספר מקלט (גם מחרוזת מהמסך, עם פסיק עשרוני). ריק / לא מספר / שלילי = null
const num = (v) => {
  if (v == null || v === '' || typeof v === 'boolean') return null;
  const t = typeof v === 'number' ? null : String(v).replace(/,/g, '.').replace(/[₪\s]/g, '');
  if (t === '') return null; // רק רווחים / רק ₪ = ריק
  const n = typeof v === 'number' ? v : Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const vatOf = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : VAT0);
// לאגורות: עיגול רגיל (חצי למעלה). 1.005 → 101 (לא 100 בגלל ייצוג עשרוני)
const ag = (x) => Math.round(Math.round(x * 10000) / 100);
const sh = (a) => a / 100;
// עיגול סיטונאי באגורות (שלם): מעגלים למעלה לסיום 00 / 50 / 90
function roundWsAg(a) {
  if (a <= 0) return 0;
  const s = Math.floor(a / 100) * 100, r = a - s;
  return r === 0 ? a : r <= 50 ? s + 50 : r <= 90 ? s + 90 : s + 100;
}
// עיגול סיטונאי לסכום בשקלים. שבר של אגורה (מכפלה × 1.5) – למעלה לאגורה ואז לסיומת
function roundWs(v) {
  const n = num(v);
  if (n == null) return null;
  return sh(roundWsAg(Math.ceil(Math.round(n * 10000) / 100)));
}
// סיטונאי ברירת מחדל מעלות לפני מע"מ: × 1.5 ואז עיגול
function wsDefault(costEx) {
  const n = num(costEx);
  if (n == null) return null;
  return sh(roundWsAg(Math.ceil(ag(n) * WS_MUL)));
}
// המרות מע"מ (באגורות, עיגול רגיל)
function withVat(ex, vat) { const n = num(ex); return n == null ? null : sh(Math.round(ag(n) * (100 + vatOf(vat)) / 100)); }
function noVat(inc, vat) { const n = num(inc); return n == null ? null : sh(Math.round(ag(n) * 100 / (100 + vatOf(vat)))); }
// אחוז רווח על העלות, שני הצדדים בלי מע"מ. עלות 0 / חסרה – null. אחוז עם ספרה אחת אחרי הנקודה (יכול להיות שלילי)
function margin(priceEx, costEx) {
  const p = num(priceEx), c = num(costEx);
  if (p == null || c == null || ag(c) === 0) return null;
  return Math.round((ag(p) - ag(c)) * 1000 / ag(c)) / 10;
}
// אחוז רווח למחיר לצרכן כולל מע"מ (מוריד מע"מ ואז margin)
function marginInc(priceInc, costEx, vat) { return margin(noVat(priceInc, vat), costEx); }
// החלטה 3: עלות מארז ממחיר קרטון (ct = מספר מארזים בקרטון, שלם וחיובי), ומחיר קרטון ממחיר מארז
const ctOk = (ct) => { const n = num(ct); return n != null && n > 0 && Number.isInteger(n) ? n : null; };
function packCost(cartonPrice, ct) { const p = num(cartonPrice), k = ctOk(ct); return p == null || k == null ? null : sh(Math.round(ag(p) / k)); }
function cartonPrice(packPrice, ct) { const p = num(packPrice), k = ctOk(ct); return p == null || k == null ? null : sh(ag(p) * k); }
// עלות ליחידת מלאי (מארז) לפי היחידה שבחשבונית: 'ct' = המחיר לקרטון (מחולק ב-ct); 'u' / 'pk' = כבר ליחידת המלאי
function unitCost(cost, unit, ct) { return unit === 'ct' ? packCost(cost, ct) : (num(cost) == null ? null : sh(ag(num(cost)))); }
// שינוי עלות (תוספת ב'): עלות חדשה מול קודמת, שתיהן לפני מע"מ, באגורות. 'up' | 'down' | '' (זהה / חסר)
function costChange(newEx, oldEx) {
  const a = num(newEx), b = num(oldEx);
  if (a == null || b == null) return '';
  const d = ag(a) - ag(b);
  return d > 0 ? 'up' : d < 0 ? 'down' : '';
}

// מבצעים בקנייה (15.12.2026, משימה 2026-12-15_מבצעים-בחשבונית; החלטות המשתמש: במלאי העלות הרגילה, רווח המבצע לפי כמות המבצע,
//   הנחת ספק – לבחירה בכל שורה (ברירת מחדל: מבצע), בונוס על מוצרים אחרים – נפרס על כל המוצרים בקבוצה לפי הסכום הרגיל).
// dealPlan(lines) – פונקציה טהורה, אותו חישוב במסך ובשרת (piFinish). שורה: { qty, cost, rc?, dk?, bg?, skip?, pid?, bc?, n? }
//   rc = עלות רגילה ליחידת מלאי לפני מע"מ (כשהשורה במבצע); dk = סוג: 'pct' הנחת ספק, 'man' ידני, 'bon' בונוס, 'fix' הנחה קבועה (לא מבצע);
//   bg = מספר קבוצת בונוס (1–9): החיסכון של כל שורות הקבוצה נפרס על כולן לפי כמות × עלות רגילה.
//   אותו מוצר בכמה שורות (לפי pid / ברקוד / שם) – העלות הרגילה = הגבוהה מביניהן; שורה זולה יותר (או בחינם) = מבצע ('dup').
// מחזיר { L:[לכל שורה { reg, g, why } או null], G:{ מפתח: { reg, q, dq, g } } }: reg – עלות רגילה ליחידה, g – רווח מבצע בש"ח לפני מע"מ,
//   q – כמות כוללת, dq – כמות היחידות שנקנו במבצע. הכול לפני מע"מ, החישוב באגורות.
const dealKey = (l, i) => (l.pid ? 'p:' + l.pid : l.bc ? 'b:' + l.bc : 'n:' + l.n + '|' + i);
function dealPlan(lines) {
  const out = { L: [], G: {} };
  if (!Array.isArray(lines)) return out;
  const R = {}, R1 = {}, A = []; // R1 – רק שורות עם כמות (סבב 1, ליקוי 5: שורה של 0 יחידות לא קובעת את העלות הרגילה)
  lines.forEach((l, i) => {
    out.L.push(null);
    if (!l || typeof l !== 'object' || l.skip) return;
    const c = num(l.cost);
    if (c == null) return;
    const ca = ag(c), rc = num(l.rc), own = l.dk !== 'fix' && rc != null && ag(rc) > ca;
    const k = dealKey(l, i), r = own ? ag(rc) : ca, q = num(l.qty) || 0;
    if (!(k in R) || r > R[k]) R[k] = r;
    if (q > 0 && (!(k in R1) || r > R1[k])) R1[k] = r;
    A.push({ i, k, ca, q, own, dk: l.dk, bg: Number.isInteger(l.bg) && l.bg >= 1 && l.bg <= 9 ? l.bg : 0 });
  });
  for (const k of Object.keys(R1)) R[k] = R1[k];
  for (const x of A) x.g = Math.max(0, Math.round(x.q * (R[x.k] - x.ca)));
  // בונוס: החיסכון של הקבוצה נפרס לפי כמות × עלות רגילה (השורה האחרונה מקבלת את השארית, כדי שהסכום יישאר זהה)
  const BG = {};
  for (const x of A) if (x.bg) (BG[x.bg] = BG[x.bg] || []).push(x);
  for (const b of Object.keys(BG)) {
    const L = BG[b], S = L.reduce((a, x) => a + x.g, 0), W = L.reduce((a, x) => a + x.q * R[x.k], 0);
    if (L.length < 2 || S <= 0 || W <= 0) continue;
    let left = S;
    L.forEach((x, j) => { const v = j === L.length - 1 ? left : Math.round(S * x.q * R[x.k] / W); x.g = Math.max(0, Math.min(v, left)); left -= x.g; x.sp = 1; });
  }
  for (const x of A) {
    const why = x.g <= 0 ? '' : x.sp ? 'bon' : x.own ? (x.dk === 'pct' || x.dk === 'bon' ? x.dk : 'man') : 'dup';
    out.L[x.i] = { reg: sh(R[x.k]), g: sh(x.g), why };
    const G = out.G[x.k] || (out.G[x.k] = { reg: sh(R[x.k]), q: 0, dq: 0, g: 0 });
    G.q = Math.round((G.q + x.q) * 1000) / 1000;
    if (x.g > 0) { G.dq = Math.round((G.dq + x.q) * 1000) / 1000; G.g = sh(ag(G.g) + x.g); }
  }
  return out;
}

const api = { dealPlan, dealKey, num, ag, roundWs, wsDefault, withVat, noVat, margin, marginInc, packCost, cartonPrice, unitCost, costChange, WS_MUL, VAT0 };
// שרת (Node) – module.exports; מסך התמחור (דפדפן) – window.PricingCalc. אותו קובץ בדיוק: app-source/www/pricing-calc.js (בדיקה ב-pricing-calc.unit.test.js)
if (typeof module === 'object' && module.exports) module.exports = api; else root.PricingCalc = api;
})(typeof self !== 'undefined' ? self : this);
