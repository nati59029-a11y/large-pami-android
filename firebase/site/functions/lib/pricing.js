'use strict';
// ספריית המחיר המשותפת (שלב 1.5). כל חישוב באגורות (מספר שלם). השרת מחשב הכול בעצמו מהמסד,
// ולא מקבל שום מחיר מהדפדפן, מהעגלה או מהשולחן.
//
// סדר המחיר (פרק 3.1, אושר 28.10):
//   לקוח פרטי, גולש, או סיטונאי מושבת ← המחיר הפרטי (priceSource = 'private').
//   סיטונאי פעיל: מחיר אישי למוצר ('wholesale_personal') ← אחרת מחיר סיטונאי בסיסי פחות ההנחה האישית
//   ('wholesale_base_discount') ← אחרת (אין מחיר סיטונאי למוצר) המחיר הפרטי ('private_fallback').
// משלוח (פרק 8.4): סכום המוצרים ≥ freeFrom ← חינם; אחרת fee. אזור עם manualFee ← העובד קובע (לא ידוע עכשיו).
//   לסיטונאי עם shippingOverride – התנאי האישי גובר. איסוף ← 0.
// תשלומים: עיגול כלפי מטה של (סכום כולל משלוח ÷ amountPerInstallment), לפחות 1, לכל היותר maxInstallments
//   (או maxInstallmentsOverride של הסיטונאי).
// רווח (פרק 2.6, תוספת 5, החלטת המשתמש 28.10): מכירה כולל מע"מ פחות עלות כולל מע"מ, בלי דמי משלוח.

const { fromShekels, toShekels } = require('./money');

// מע"מ (החלטת המשתמש 29.10, סעיף 7): המחיר הפרטי כולל מע"מ. כל מחיר סיטונאי (בסיס, אישי, ושורה בהזמנה של סיטונאי)
// נשמר ומוחזר **בלי מע"מ**, והמע"מ מתווסף בסכום הסופי.
const addVat = (exAg, vatPct) => (exAg == null || vatPct == null ? null : Math.round((exAg * (100 + vatPct)) / 100));
const removeVat = (incAg, vatPct) => (incAg == null || vatPct == null ? null : Math.round((incAg * 100) / (100 + vatPct)));

// א5 (8.12.2026, חוזה א0 סעיף 3): מוצר שמקושר לאפליקציה (products.app, נכתב רק בסנכרון של שרת האפליקציה – site-cat.js)
// נמכר במחיר app.price (כולל מע"מ), במקום pricePrivate; מוצר בלי app – כמו קודם. המחיר נלקח תמיד מהמסד, לא מהדפדפן.
const appOf = (p) => (p && p.app && typeof p.app === 'object' && typeof p.app.pid === 'string' && p.app.pid ? p.app : null);
function privatePrice(product) {
  const a = appOf(product);
  if (!a) return product ? product.pricePrivate : null;
  return typeof a.price === 'number' && Number.isFinite(a.price) && a.price > 0 ? a.price : null;
}
// מוצר מקושר שהאפליקציה מסתירה (on:false, קטגוריה כבויה, הוסתר, נמחק) או שאזל במלאי – לא נמכר. null = אפשר למכור
function appBlock(product) {
  const a = appOf(product);
  if (!a) return null;
  if (a.hidden === true) return 'hidden';
  if (a.out === true) return 'out';
  return null;
}

// מחיר ליחידת מכירה (חבילה) לפי סוג הלקוח. ctx: { wholesale: bool, discountPercent, basePrice, personalPrice, vatPct } (בשקלים מהמסד)
// לסיטונאי: התוצאה בלי מע"מ. כשאין מחיר סיטונאי – המחיר הפרטי בלי המע"מ ('private_fallback').
function unitPrice(product, ctx) {
  const priv = fromShekels(privatePrice(product));
  if (priv === null || priv <= 0) return null;
  if (!ctx || !ctx.wholesale) return { unit: priv, priceSource: 'private' };
  const personal = fromShekels(ctx.personalPrice);
  if (personal !== null && personal > 0) return { unit: personal, priceSource: 'wholesale_personal' };
  const base = fromShekels(ctx.basePrice);
  if (base !== null && base > 0) {
    const d = typeof ctx.discountPercent === 'number' && ctx.discountPercent > 0 && ctx.discountPercent <= 100 ? Math.round(ctx.discountPercent * 100) : 0;
    return { unit: Math.round((base * (10000 - d)) / 10000), priceSource: 'wholesale_base_discount', discountPercent: d / 100 };
  }
  const ex = removeVat(priv, ctx.vatPct);
  return ex === null ? null : { unit: ex, priceSource: 'private_fallback' };
}

// כלל שינוי מחיר של עובד (החלטת המשתמש 29.10, סעיף 6). רווח = (מחיר בלי מע"מ − עלות בלי מע"מ) ÷ מחיר בלי מע"מ.
// מתחת ל-20% ← 'denied'. מ-20% ועד מתחת ל-40% ← 'warn'. 40% ומעלה ← 'allowed'. בלי עלות ידועה ← 'denied' (אי אפשר לבדוק).
// חישוב בשלמים בלבד (בלי שברים), כדי שלא תהיה טעות עיגול בגבול.
function marginClass(priceExAg, costExAg) {
  if (!Number.isInteger(priceExAg) || priceExAg <= 0 || !Number.isInteger(costExAg)) return 'denied';
  const m100 = (priceExAg - costExAg) * 100; // אחוז הרווח × המחיר
  if (m100 < 20 * priceExAg) return 'denied';
  if (m100 < 40 * priceExAg) return 'warn';
  return 'allowed';
}

// zone: { fee, freeFrom, manualFee, pickupOnly } בשקלים. override: { fee, freeFrom } של הסיטונאי (שדה ריק = לפי האזור)
// מחזיר { fee /* אגורות או null */, status: 'pickup' | 'free' | 'fee' | 'manual' }
function shippingFee(subtotalAg, fulfillment, zone, override) {
  if (fulfillment === 'pickup') return { fee: 0, status: 'pickup' };
  if (!zone) return { fee: null, status: 'manual' };
  let fee = fromShekels(zone.fee);
  let freeFrom = fromShekels(zone.freeFrom);
  if (override && typeof override === 'object') {
    if (fromShekels(override.fee) !== null) fee = fromShekels(override.fee);
    if (fromShekels(override.freeFrom) !== null) freeFrom = fromShekels(override.freeFrom);
  }
  if (zone.manualFee === true && !(override && fromShekels(override.fee) !== null)) return { fee: null, status: 'manual' };
  if (freeFrom !== null && subtotalAg >= freeFrom) return { fee: 0, status: 'free' };
  if (fee === null) return { fee: null, status: 'manual' };
  return { fee, status: fee === 0 ? 'free' : 'fee' };
}

// מספר התשלומים המרבי. payments: settings/public.payments (בשקלים). override: maxInstallmentsOverride של הסיטונאי
function maxInstallments(totalAg, payments, override) {
  const per = fromShekels(payments && payments.amountPerInstallment);
  let max = Number.isInteger(payments && payments.maxInstallments) && payments.maxInstallments >= 1 ? payments.maxInstallments : 1;
  if (Number.isInteger(override) && override >= 1) max = override;
  if (per === null || per <= 0) return 1;
  return Math.max(1, Math.min(max, Math.floor(totalAg / per)));
}

// עלות ורווח להזמנה. lines: [{ lineTotal /* אגורות, כולל מע"מ */, packs, unitCost /* אגורות בלי מע"מ, או null */ }]
// saleInc – סכום המכירה כולל מע"מ (בלי משלוח). אם לא נשלח – סכום השורות (כשהן כוללות מע"מ, כמו אצל לקוח פרטי).
function profitOf(lines, vatPct, saleInc) {
  const sale = Number.isInteger(saleInc) ? saleInc : lines.reduce((s, l) => s + l.lineTotal, 0);
  const missing = lines.some((l) => l.unitCost === null || l.unitCost === undefined);
  const costEx = missing ? null : lines.reduce((s, l) => s + l.unitCost * l.packs, 0);
  const costInc = costEx === null || vatPct === null ? null : Math.round((costEx * (100 + vatPct)) / 100);
  const profit = costInc === null ? null : sale - costInc;
  const pct = profit === null || sale <= 0 ? null : Math.round((profit * 10000) / sale) / 100;
  return { sale, costEx, costInc, profit, profitPercent: pct };
}

module.exports = { appOf, privatePrice, appBlock, unitPrice, shippingFee, maxInstallments, profitOf, marginClass, addVat, removeVat, fromShekels, toShekels };
