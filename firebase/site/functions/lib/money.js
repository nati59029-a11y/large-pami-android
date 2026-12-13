'use strict';
// כסף בשרת: כל חישוב נעשה באגורות (מספר שלם), כדי שלא יהיו טעויות של מספרים עשרוניים (למשל 0.1 + 0.2).
// במסד המחירים נשמרים בשקלים, עם עד 2 ספרות אחרי הנקודה (כמו בנתוני הדמו: 24.9), כדי לשמור על תאימות.
// "מחיר" שמגיע מהלקוח: מספר, או טקסט שהוא מספר בלבד ("24.90"). כל דבר אחר נדחה עם הודעה בעברית.

const MONEY_TEXT_RE = /^\d{1,7}(\.\d{1,2})?$/;
// פסיק מותר רק כמפריד אלפים: אחריו בדיוק 3 ספרות ("1,250" או "1,250.90"). "24,90" או "12,5" נדחים, כי לא ברור אם זה 24.90 או 2,490.
const MONEY_THOUSANDS_RE = /^\d{1,3}(,\d{3}){1,2}(\.\d{1,2})?$/;
const COMMA_MSG = 'פסיק במחיר – כתבו נקודה עשרונית, למשל 24.90';
const MAX_AGOROT = 100000000; // 1,000,000 ₪ – תקרה סבירה למחיר של חבילה אחת

class FieldError extends Error {}

// מחזיר אגורות (מספר שלם), או null אם הערך ריק ו-allowNull.
function parseMoney(value, label, opt) {
  const o = Object.assign({ allowNull: false, allowZero: true }, opt);
  if (value === null || value === undefined || value === '') {
    if (o.allowNull) return null;
    throw new FieldError(`${label}: חסר ערך`);
  }
  let n;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new FieldError(`${label}: הערך אינו מספר`);
    n = value;
  } else if (typeof value === 'string') {
    let t = value.trim();
    if (t.startsWith('-')) throw new FieldError(`${label}: מחיר שלילי אסור`);
    if (t.includes(',')) {
      if (!MONEY_THOUSANDS_RE.test(t)) throw new FieldError(`${label}: ${COMMA_MSG}`);
      t = t.replace(/,/g, '');
    }
    if (!MONEY_TEXT_RE.test(t)) throw new FieldError(`${label}: צריך להיות מספר, ולא טקסט ("${String(value).slice(0, 30)}")`);
    n = Number(t);
  } else {
    throw new FieldError(`${label}: הערך אינו מספר`);
  }
  if (n < 0) throw new FieldError(`${label}: מחיר שלילי אסור`);
  const agorot = Math.round(n * 100);
  if (Math.abs(n * 100 - agorot) > 1e-6) throw new FieldError(`${label}: לכל היותר 2 ספרות אחרי הנקודה (אגורות)`);
  if (agorot === 0 && !o.allowZero) throw new FieldError(`${label}: המחיר חייב להיות גדול מ-0`);
  if (agorot > MAX_AGOROT) throw new FieldError(`${label}: הסכום גבוה מדי`);
  return agorot;
}

// אגורות ← שקלים לשמירה במסד (לכל היותר 2 ספרות אחרי הנקודה)
function toShekels(agorot) {
  return agorot == null ? null : Number((agorot / 100).toFixed(2));
}
// שקלים מהמסד ← אגורות (null אם אין ערך תקין)
function fromShekels(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : null;
}

// אחוז המע"מ מההגדרות (settings/private.invoices.vatRate, באחוזים: 18). null אם חסר או לא תקין – לא ממציאים ערך.
function validVatRate(v) {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? v : null;
}

// מחיר עלות בלי מע"מ ← עם מע"מ (אגורות, מעוגל לאגורה)
function withVat(agorot, vatPct) {
  if (agorot == null || vatPct == null) return null;
  return Math.round((agorot * (100 + vatPct)) / 100);
}

// ציון רווחיות 0–3 (product_costs.marginScore). השרת מחשב מ-pricePrivate (כולל מע"מ) ו-cost (בלי מע"מ).
// אחוז הרווח = (המחיר בלי מע"מ פחות העלות) ÷ המחיר בלי מע"מ. זה שווה ל"מכירה כולל מע"מ פחות עלות כולל מע"מ" (פרק 2.6, תוספת 5).
// הספים (הנחה – האפיון לא קבע): פחות מ-10% ← 0. 10% עד פחות מ-25% ← 1. 25% עד פחות מ-40% ← 2. 40% ומעלה ← 3.
const MARGIN_THRESHOLDS = [10, 25, 40];
function marginScore(priceAgorot, costAgorot, vatPct) {
  if (priceAgorot == null || costAgorot == null || vatPct == null || priceAgorot <= 0) return null;
  // אחוז = (P*100 - C*(100+V)) / (P*100) * 100
  const pct = ((priceAgorot * 100 - costAgorot * (100 + vatPct)) * 100) / (priceAgorot * 100);
  let s = 0;
  for (const t of MARGIN_THRESHOLDS) if (pct >= t) s++;
  return s;
}

module.exports = { FieldError, parseMoney, toShekels, fromShekels, validVatRate, withVat, marginScore, MARGIN_THRESHOLDS };
