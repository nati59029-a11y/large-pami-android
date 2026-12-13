'use strict';
// שלב 5.1: מבצעים וקופונים – שרת (תוכנית שלבים 3–5, ב10 וב11; אפיון 2.5).
//   savePromotion – מנהל בלבד. יצירה או עדכון של מבצע (promotions). אזהרת רווח מתחת ל-20% – לא חוסמת.
//   saveCoupon    – מנהל בלבד. יצירה או עדכון של קופון (coupons/{הקוד באותיות גדולות}). usedCount רק השרת משנה.
//   חישוב ההנחה בקופה (getCheckoutQuote / createOrder, דרך checkout.js) – רק כאן, רק בשרת. מה שהדפדפן שולח לא נכנס לחישוב.
//
// הכללים (ב10, ב11 – הנחות שהמשתמש עוד לא אישר במפורש):
// 1. מבצע: אחוז (percent) או שקלים (fixed), על מוצר, קטגוריה או כל האתר (site), עם תאריכים וסוג לקוח.
//    - ההנחה מחושבת לחבילה (יחידת המכירה), מהמחיר של הקונה: פרטי – כולל מע"מ; סיטונאי – המחיר שלו בלי מע"מ.
//    - מבצע בשקלים: הסכום שהמנהל הזין הוא כולל מע"מ (כמו המחיר באתר). אצל סיטונאי מורידים ממנו את המע"מ (הנחה).
//    - מבצע בשקלים על כל האתר – לא נתמך (לא ברור "10 ₪ על כל חבילה באתר"). לזה יש קופון.
//    - שני מבצעים על אותה שורה: חל הגדול מביניהם (בשקלים), ולא שניהם. שוויון – לפי המזהה (קבוע).
//    - המחיר אחרי ההנחה לא יורד מתחת ל-0.
// 2. קופון: קופון אחד להזמנה. חל אחרי המבצעים, על היתרה של המוצרים, ולא על דמי המשלוח.
//    - ברירת המחדל: רק לקוח פרטי (customer_private), אלא אם המנהל סימן גם סיטונאי.
//    - minOrderNet: סכום המוצרים אחרי המבצעים, לפני הקופון, בלי מע"מ ובלי משלוח (הנחה – "נטו").
//    - maxUses: "שימוש" נספר (usedCount, בטרנזקציה) רק בתשלום מוצלח (paymentWebhook) או כשהזמנה בשוטף מתקבלת
//      (createOrder – בשוטף ההזמנה מאושרת מיד). לא חוזר בביטול.
//    - ניסיונות עם קוד (כל ניסיון, גם נכון – סבב 2): עד limits.couponAttemptsPerHour (ברירת מחדל 5) בשעה למכשיר. מעבר לזה –
//      כל קוד נדחה עד שעוברת שעה מהניסיונות. "מכשיר" = המשתמש המחובר (uid), ולגולש – rawRequest.ip בלבד (הנחה).
// 3. סדר החישוב בקופה (checkout.finishQuote): שורות ← הנחת מבצע לכל שורה ← קופון על היתרה ← מע"מ (מהסכום אחרי ההנחה)
//    ← משלוח לפי הסכום אחרי ההנחה, כולל מע"מ (ב10) ← סה"כ. מינימום הסיטונאי נבדק לפני ההנחה, בלי מע"מ (ב10).
// 4. שמירה: orders.discounts ו-order_pricing.discounts = [{ source: 'promotion' | 'coupon', id, amount }] (שקלים, באותו בסיס
//    של השורות: פרטי – כולל מע"מ, סיטונאי – בלי מע"מ). רק כשיש הנחה – הזמנה בלי הנחה נשמרת בדיוק כמו קודם.
//    ההנחה נקבעת בקופה ולא משתנה אחר כך (גם בתחליף או בהורדת שורה). היא לא עוברת את סכום השורות (discountAgOf).

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { FieldError, parseMoney, validVatRate } = require('./money');
const PR = require('./pricing');
const { demoMark } = require('./demo');
const VL = require('./visitorLimit'); // שלב 3.6ב

const KINDS = ['percent', 'fixed'];
const SCOPES = ['product', 'category', 'site'];
const CUSTOMER_TYPES = ['customer_private', 'customer_wholesale'];
const CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const HOUR = 3600 * 1000;
const DEFAULT_ATTEMPTS = 5;
const MAX_TARGETS = 200;
const MIN_PROFIT_PERCENT = 20; // ב11: מתחת לזה – אזהרה למנהל, בלי חסימה

const ag = PR.fromShekels;
const sh = PR.toShekels;
const iso = (ms) => new Date(ms).toISOString();
// שעון מוזרק (לבדיקות בתהליך). בפונקציות שבענן – השעה האמיתית.
let nowFn = () => Date.now();
const clock = { now: () => nowFn(), _set(fn) { nowFn = typeof fn === 'function' ? fn : () => Date.now(); } };

function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
function wrap(fn) { try { return fn(); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-input'); throw e; } }

// ---- ערכים ----
// אחוז: מספר גדול מ-0 ועד 100, עם עד 2 ספרות אחרי הנקודה. מוחזר ב"נקודות בסיס" (1% = 100) – חישוב בשלמים בלבד.
function percentBp(v, label) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 100) throw U.bad(`${label}: אחוז גדול מ-0 ועד 100`, 'bad-value');
  const bp = Math.round(v * 100);
  if (Math.abs(v * 100 - bp) > 1e-6) throw U.bad(`${label}: עד 2 ספרות אחרי הנקודה`, 'bad-value');
  return bp;
}
function valueOf(kind, v) {
  if (kind === 'percent') { percentBp(v, 'ערך ההנחה'); return v; }
  return sh(wrap(() => parseMoney(v, 'ערך ההנחה (₪)', { allowZero: false })));
}
function dateOf(v, label) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v !== 'string' || v.length > 40 || !Number.isFinite(Date.parse(v))) throw U.bad(`${label}: תאריך ושעה בפורמט ISO (למשל 2026-11-01T00:00:00+02:00)`, 'bad-date');
  return new Date(Date.parse(v)).toISOString();
}
function typesOf(v, dflt) {
  if (v === undefined || v === null) return dflt.slice();
  if (!Array.isArray(v) || !v.length || v.length > CUSTOMER_TYPES.length || !v.every((x) => CUSTOMER_TYPES.includes(x))) {
    throw U.bad(`סוג לקוח: רשימה מתוך ${CUSTOMER_TYPES.join(' / ')}`, 'bad-customer-types');
  }
  return CUSTOMER_TYPES.filter((x) => v.includes(x));
}
function normCode(v) {
  if (typeof v !== 'string') return null;
  const c = v.trim().toUpperCase();
  return CODE_RE.test(c) ? c : null;
}
// בתוקף ברגע now (validFrom כולל, validUntil לא כולל)
function inWindow(d, now) {
  const f = d.validFrom ? Date.parse(d.validFrom) : null;
  const u = d.validUntil ? Date.parse(d.validUntil) : null;
  return (f === null || now >= f) && (u === null || now < u);
}

// =====================================================================================
// savePromotion – מנהל בלבד.
// קלט: { promotionId? (עדכון), name, kind: 'percent'|'fixed', value, scope: 'product'|'category'|'site', targetIds: [],
//        customerTypes? (ברירת מחדל: ['customer_private'] – הנחה), validFrom?, validUntil?, active? (ברירת מחדל true) }
// פלט: { promotionId, created, warnings: [{ productId, name, customerType, profitPercent }] } – רווח מתחת ל-20% (לא חוסם)
// =====================================================================================
async function savePromotion(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['promotionId', 'name', 'kind', 'value', 'scope', 'targetIds', 'customerTypes', 'validFrom', 'validUntil', 'active']);
  const promotionId = input.promotionId == null ? null : U.id(input.promotionId, 'מבצע');
  const name = wrap(() => C.str(input.name, 'שם המבצע', { required: true, max: 100 }));
  if (!KINDS.includes(input.kind)) throw U.bad(`סוג ההנחה: ${KINDS.join(' / ')}`, 'bad-kind');
  if (!SCOPES.includes(input.scope)) throw U.bad(`על מה המבצע: ${SCOPES.join(' / ')}`, 'bad-scope');
  if (input.scope === 'site' && input.kind === 'fixed') throw U.bad('הנחה בשקלים על כל האתר לא נתמכת. אפשר אחוז על כל האתר, או קופון בשקלים', 'site-fixed');
  const value = valueOf(input.kind, input.value);
  let targetIds = [];
  if (input.scope === 'site') {
    if (input.targetIds != null && !(Array.isArray(input.targetIds) && input.targetIds.length === 0)) throw U.bad('מבצע על כל האתר – בלי רשימת מוצרים או קטגוריות', 'bad-targets');
  } else {
    if (!Array.isArray(input.targetIds) || !input.targetIds.length || input.targetIds.length > MAX_TARGETS) throw U.bad(`רשימת ${input.scope === 'product' ? 'מוצרים' : 'קטגוריות'}: בין 1 ל-${MAX_TARGETS}`, 'bad-targets');
    targetIds = Array.from(new Set(input.targetIds.map((x) => U.id(x, input.scope === 'product' ? 'מוצר' : 'קטגוריה'))));
  }
  const customerTypes = typesOf(input.customerTypes, ['customer_private']);
  const validFrom = dateOf(input.validFrom, 'מתאריך');
  const validUntil = dateOf(input.validUntil, 'עד תאריך');
  if (validFrom && validUntil && Date.parse(validUntil) <= Date.parse(validFrom)) throw U.bad('"עד תאריך" צריך להיות אחרי "מתאריך"', 'bad-date');
  if (input.active != null && typeof input.active !== 'boolean') throw U.bad('פעיל: כן או לא', 'bad-input');
  const active = input.active !== false;

  const db = getFirestore();
  const coll = targetIds.length ? (input.scope === 'product' ? 'products' : 'categories') : null;
  if (coll) {
    const snaps = await db.getAll(...targetIds.map((x) => db.doc(`${coll}/${x}`)));
    const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
    if (missing.length) throw U.bad(`לא קיים: ${missing.slice(0, 10).join(', ')}`, 'unknown-target');
  }
  const ref = promotionId ? db.doc('promotions/' + promotionId) : db.collection('promotions').doc();
  const doc = { name, kind: input.kind, value, scope: input.scope, targetIds, customerTypes, validFrom, validUntil, active };
  const at = iso(clock.now());
  const res = await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    if (promotionId && !old.exists) throw new HttpsError('not-found', 'המבצע לא נמצא', { reason: 'no-promotion' });
    const demo = old.exists ? (old.get('isDemo') === true ? { isDemo: true } : {}) : await demoMark(db, tx);
    tx.set(ref, Object.assign({}, doc, demo));
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: old.exists ? 'promotion_update' : 'promotion_create', target: 'promotions/' + ref.id, before: old.exists ? old.data() : null, after: doc, at });
    return { created: !old.exists };
  });
  const warnings = active ? await profitWarnings(db, Object.assign({ id: ref.id }, doc)).catch(() => []) : [];
  return { promotionId: ref.id, created: res.created, warnings };
}

// אזהרת רווח (ב11): לכל מוצר שהמבצע חל עליו – הרווח אחרי ההנחה, לפי אותה נוסחה של pricing.marginClass
// ((מחיר בלי מע"מ − עלות בלי מע"מ) ÷ מחיר בלי מע"מ). מוצר בלי עלות ידועה – לא נבדק. עד 500 מוצרים.
async function profitWarnings(db, promo) {
  let prods;
  if (promo.scope === 'product') prods = (await db.getAll(...promo.targetIds.map((x) => db.doc('products/' + x)))).filter((s) => s.exists);
  else if (promo.scope === 'category') {
    prods = [];
    for (let i = 0; i < promo.targetIds.length; i += 10) prods.push(...(await db.collection('products').where('categoryId', 'in', promo.targetIds.slice(i, i + 10)).limit(500).get()).docs);
  } else prods = (await db.collection('products').where('active', '==', true).limit(500).get()).docs;
  prods = prods.slice(0, 500);
  if (!prods.length) return [];
  const priv = await db.doc('settings/private').get();
  const vat = validVatRate(priv.exists ? priv.get('invoices.vatRate') : null);
  if (vat === null) return [];
  const costs = await db.getAll(...prods.map((p) => db.doc('product_costs/' + p.id)));
  const wholesale = promo.customerTypes.includes('customer_wholesale');
  const wp = wholesale ? await db.getAll(...prods.map((p) => db.doc('wholesale_prices/' + p.id))) : [];
  const out = [];
  prods.forEach((p, i) => {
    const cost = costs[i].exists && typeof costs[i].get('cost') === 'number' ? ag(costs[i].get('cost')) : null;
    if (cost === null) return;
    const check = (customerType, unitEx, isWholesale) => {
      if (!Number.isInteger(unitEx) || unitEx <= 0) return;
      const d = unitDiscount(promo, isWholesale ? unitEx : PR.addVat(unitEx, vat), isWholesale, vat);
      const afterEx = isWholesale ? unitEx - d : PR.removeVat(PR.addVat(unitEx, vat) - d, vat);
      if (PR.marginClass(afterEx, cost) === 'denied') {
        out.push({ productId: p.id, name: p.get('name') || null, customerType, profitPercent: afterEx > 0 ? Math.round(((afterEx - cost) * 10000) / afterEx) / 100 : null });
      }
    };
    if (promo.customerTypes.includes('customer_private')) check('customer_private', PR.removeVat(ag(PR.privatePrice(p.data())), vat), false); // א5: מוצר מקושר – app.price
    if (wholesale && wp[i].exists) check('customer_wholesale', ag(wp[i].get('price')), true);
  });
  return out;
}

// =====================================================================================
// saveCoupon – מנהל בלבד. קלט: { code, kind, value, validFrom?, validUntil?, maxUses? (מספר שלם ≥ 1, או null = בלי הגבלה),
//   customerTypes? (ברירת מחדל ['customer_private'], ב10), minOrderNet? (₪ או null), active? }
// הקוד נשמר באותיות גדולות, והוא מזהה המסמך. usedCount: 0 ביצירה, ובעדכון – לא משתנה (רק השרת סופר).
// =====================================================================================
async function saveCoupon(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['code', 'kind', 'value', 'validFrom', 'validUntil', 'maxUses', 'customerTypes', 'minOrderNet', 'active']);
  const code = normCode(input.code);
  if (!code) throw U.bad('קוד קופון: 3–32 תווים, אותיות באנגלית, ספרות, מקף או קו תחתון', 'bad-code');
  if (!KINDS.includes(input.kind)) throw U.bad(`סוג ההנחה: ${KINDS.join(' / ')}`, 'bad-kind');
  const value = valueOf(input.kind, input.value);
  if (input.maxUses != null && (!Number.isInteger(input.maxUses) || input.maxUses < 1 || input.maxUses > 1000000)) throw U.bad('מספר שימושים: מספר שלם 1 ומעלה, או ריק (בלי הגבלה)', 'bad-max-uses');
  const maxUses = input.maxUses == null ? null : input.maxUses;
  const customerTypes = typesOf(input.customerTypes, ['customer_private']);
  const minOrderNet = input.minOrderNet == null || input.minOrderNet === '' ? null : sh(wrap(() => parseMoney(input.minOrderNet, 'מינימום הזמנה (₪, בלי מע"מ)')));
  const validFrom = dateOf(input.validFrom, 'מתאריך');
  const validUntil = dateOf(input.validUntil, 'עד תאריך');
  if (validFrom && validUntil && Date.parse(validUntil) <= Date.parse(validFrom)) throw U.bad('"עד תאריך" צריך להיות אחרי "מתאריך"', 'bad-date');
  if (input.active != null && typeof input.active !== 'boolean') throw U.bad('פעיל: כן או לא', 'bad-input');
  const active = input.active !== false;
  const db = getFirestore();
  const ref = db.doc('coupons/' + code);
  const at = iso(clock.now());
  return db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    const usedCount = old.exists && Number.isInteger(old.get('usedCount')) ? old.get('usedCount') : 0;
    const demo = old.exists ? (old.get('isDemo') === true ? { isDemo: true } : {}) : await demoMark(db, tx);
    const doc = { kind: input.kind, value, validFrom, validUntil, maxUses, usedCount, customerTypes, minOrderNet, active };
    tx.set(ref, Object.assign({}, doc, demo));
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: old.exists ? 'coupon_update' : 'coupon_create', target: 'coupons/' + code, before: old.exists ? old.data() : null, after: doc, at });
    return { code, created: !old.exists, usedCount, maxUses };
  });
}

// =====================================================================================
// החישוב (בלי גישה למסד) – אגורות בלבד
// =====================================================================================
// הנחת מבצע לחבילה אחת. unit – המחיר של הקונה לחבילה (פרטי כולל מע"מ, סיטונאי בלי). לא יותר מהמחיר עצמו.
function unitDiscount(promo, unit, wholesale, vatPct) {
  let d;
  if (promo.kind === 'percent') d = Math.round((unit * Math.round(promo.value * 100)) / 10000);
  else {
    const v = ag(promo.value);
    d = wholesale ? PR.removeVat(v, vatPct) : v;
  }
  if (!Number.isInteger(d) || d < 0) return 0;
  return Math.min(d, unit);
}
const typeOfBuyer = (wholesale) => (wholesale ? 'customer_wholesale' : 'customer_private');
function promoApplies(promo, line, product, wholesale, now) {
  if (!promo || promo.active !== true || !KINDS.includes(promo.kind) || !SCOPES.includes(promo.scope)) return false;
  if (!Array.isArray(promo.customerTypes) || !promo.customerTypes.includes(typeOfBuyer(wholesale))) return false;
  if (!inWindow(promo, now)) return false;
  if (promo.scope === 'site') return promo.kind === 'percent';
  const ids = Array.isArray(promo.targetIds) ? promo.targetIds : [];
  if (promo.scope === 'product') return ids.includes(line.productId);
  return !!product && typeof product.categoryId === 'string' && ids.includes(product.categoryId);
}

// lines: [{ itemId, productId, unit, packs, lineTotal }] (אגורות). products: Map(productId → נתוני המוצר).
// promotions: [{ id, ...מסמך }]. coupon: { id, ...מסמך } או null (כבר נבדק שהוא בתוקף ומתאים).
// → { perLine: Map(itemId → { promotionId, unitDiscount, amount }), discounts: [{ source, id, amount /* אגורות */ }], total, base, couponAmount }
function computeDiscounts({ lines, products, wholesale, vatPct, promotions, coupon, now }) {
  const perLine = new Map();
  const byPromo = new Map();
  let promoTotal = 0;
  for (const l of lines) {
    let best = null;
    for (const p of promotions || []) {
      if (!promoApplies(p, l, products.get(l.productId), wholesale, now)) continue;
      const d = unitDiscount(p, l.unit, wholesale, vatPct);
      if (d <= 0) continue;
      if (!best || d > best.d || (d === best.d && String(p.id) < String(best.p.id))) best = { p, d };
    }
    if (!best) continue;
    const amount = best.d * l.packs;
    perLine.set(l.itemId, { promotionId: best.p.id, unitDiscount: best.d, amount });
    byPromo.set(best.p.id, (byPromo.get(best.p.id) || 0) + amount);
    promoTotal += amount;
  }
  const sum = lines.reduce((s, l) => s + l.lineTotal, 0);
  const base = sum - promoTotal; // היתרה של המוצרים אחרי המבצעים (לקופון, בלי משלוח)
  let couponAmount = 0;
  if (coupon) {
    if (coupon.kind === 'percent') couponAmount = Math.round((base * Math.round(coupon.value * 100)) / 10000);
    else { const v = ag(coupon.value); couponAmount = wholesale ? PR.removeVat(v, vatPct) : v; }
    couponAmount = Math.max(0, Math.min(couponAmount || 0, base));
  }
  const discounts = [...byPromo.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0]))).map(([id, amount]) => ({ source: 'promotion', id, amount }));
  if (coupon && couponAmount > 0) discounts.push({ source: 'coupon', id: coupon.id, amount: couponAmount });
  return { perLine, discounts, total: promoTotal + couponAmount, base, couponAmount, sum };
}

// סכום ההנחה (אגורות) שנשמר בהזמנה, ולא יותר מסכום השורות (sumAg). בלי הנחה – 0 (ההזמנה כמו קודם).
function discountAgOf(pricing, sumAg) {
  const list = pricing && Array.isArray(pricing.discounts) ? pricing.discounts : [];
  const d = list.reduce((s, x) => s + (ag(x && x.amount) || 0), 0);
  return Math.max(0, Math.min(d, Number.isInteger(sumAg) ? Math.max(sumAg, 0) : d));
}
// שורות ההנחה לחשבונית: אותן רשומות, ואם סכום השורות ירד (תחליף / הורדה) – חותכים מהסוף, כך שהסכום = discountAgOf
function discountLinesOf(pricing, sumAg) {
  let left = discountAgOf(pricing, sumAg);
  const out = [];
  for (const x of (pricing && Array.isArray(pricing.discounts) ? pricing.discounts : [])) {
    const a = Math.min(ag(x && x.amount) || 0, left);
    if (a <= 0) continue;
    out.push({ source: x.source, id: x.id, amount: a });
    left -= a;
  }
  return out;
}
const DISCOUNT_LABEL = { promotion: 'הנחת מבצע', coupon: 'הנחת קופון' };
// ההנחה כולל מע"מ (אגורות) – ההפרש בסכום ששולם בגללה. לסיטונאי: מע"מ(שורות) − מע"מ(שורות − הנחה).
function discountIncOf(pricing) {
  if (!pricing || !Array.isArray(pricing.discounts) || !pricing.discounts.length) return 0;
  const sum = (pricing.items || []).filter((x) => x.removed !== true).reduce((s, x) => s + (ag(x.lineTotal) || 0), 0);
  const d = discountAgOf(pricing, sum);
  if (pricing.pricesIncludeVat === false) return (PR.addVat(sum, pricing.vatPercent) || 0) - (PR.addVat(sum - d, pricing.vatPercent) || 0);
  return d;
}

// =====================================================================================
// בקופה: טעינת המבצעים הפעילים, בדיקת הקופון והגבלת הניסיונות
// =====================================================================================
async function activePromotions(db) {
  const q = await db.collection('promotions').where('active', '==', true).limit(500).get();
  return q.docs.map((d) => Object.assign({ id: d.id }, d.data()));
}
// 3.6ב: גם התקרה הכללית לאתר על ניסיונות שגויים (limits.couponInvalidSitePerHour) – מאותה קריאה של settings/manager
async function attemptsLimit(db) {
  const m = await db.doc('settings/manager').get();
  const v = m.exists ? m.get('limits.couponAttemptsPerHour') : null;
  return { device: Number.isInteger(v) && v >= 1 && v <= 1000 ? v : DEFAULT_ATTEMPTS, site: VL.siteLimitOf(m, 'coupon_invalid') };
}
// "מכשיר": המשתמש המחובר, ולגולש – rawRequest.ip בלבד (סבב 2: לא קוראים את x-forwarded-for בעצמנו).
// בלי IP – כל הבקשות נספרות יחד, תחת "unknown". המפתח במסד מגובב (לא שומרים IP או uid גלויים).
// 3.6ב: הזיהוי עבר לעוזר המשותף (lib/visitorLimit.js). rawRequest.ip עצמו ניתן לזיוף (trust proxy) – ולכן יש גם תקרה כללית.
const deviceKey = VL.visitorKey;
// המסמך של חלון הניסיונות – כמו חלונות האבטחה של 2.5 (notifications/sys_secwin_*): מסמך מערכת, שהמנהל לבד קורא.
const windowRef = (db, key) => db.doc('notifications/sys_couponwin_' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 24));
const recentOf = (s, now) => (s.exists && Array.isArray(s.get('times')) ? s.get('times') : []).filter((x) => Number.isFinite(x) && now - x < HOUR && x <= now + 60000);
function blockedError(times, now) {
  const until = Math.min(...times) + HOUR;
  const min = Math.max(1, Math.ceil((until - now) / 60000));
  return new HttpsError('resource-exhausted', `יותר מדי ניסיונות עם קוד קופון. אפשר לנסות שוב בעוד ${min} דקות`, { reason: 'coupon-rate-limit', retryAfterMinutes: min });
}
// סבב 2 (ליקוי 1): הבדיקה והרישום אטומיים – בטרנזקציה אחת קוראים את החלון, חוסמים אם הוא מלא, ורושמים את הניסיון,
// **לפני** שבודקים את הקוד. כל ניסיון נספר (גם קוד נכון – החלטת המתאם), כך שבקשות במקביל לא עוקפות את המגבלה.
// עומס על המסמך (הרבה בקשות במקביל) – נכשל "סגור": אותה חסימה, בלי לבדוק את הקוד.
// 3.6ב: באותה טרנזקציה – תקרה כללית לאתר על ניסיונות שגויים (לשעה עגולה, בלי קשר ל-IP או ל-uid). כל ניסיון שומר מקום
// גם בתקרה הכללית; קוד נכון משחרר את המקום (releaseSiteSlot), כך שנספרים רק השגויים. כשהתקרה מלאה – כל בדיקות הקופון
// נחסמות עד סוף השעה, באותה הודעה ובאותה סיבה כמו חסימה של מכשיר, ונשלחת התראת אבטחה למנהל (פעם בשעה).
const COUPON_SITE = 'coupon_invalid';
async function reserveAttempt(db, key, now, limits) {
  const ref = windowRef(db, key);
  const sRef = VL.siteRef(db, COUPON_SITE);
  let res;
  try {
    res = await db.runTransaction(async (tx) => {
      const [s, ss] = await Promise.all([tx.get(ref), tx.get(sRef)]);
      const times = recentOf(s, now);
      if (times.length >= limits.device) return { blocked: times };
      const site = VL.siteStateOf(ss, now);
      const full = site.count >= limits.site;
      // === שלב 5.6א – התחלה === ההתראה רק כשהתקרה כבר מלאה בפועל (ניסיון שנחסם). ניסיון שממלא את המקום האחרון
      // מתריע רק אחרי שהתברר שהקוד שגוי (alertIfSiteFull ב-checkCoupon), כי קוד נכון משחרר את המקום
      const alert = full && !site.alerted;
      // === שלב 5.6א – סוף ===
      const mark = alert ? { alertedHourStart: site.hourStart } : {};
      if (full) {
        if (alert) tx.set(sRef, Object.assign({ sys: 'site_cap', name: COUPON_SITE, hourStart: site.hourStart, count: site.count }, mark), { merge: true });
        return { siteFull: true, alert, count: site.count };
      }
      times.push(now);
      tx.set(ref, { sys: 'coupon_window', times: times.slice(-Math.max(limits.device + 5, 10)) }, { merge: true });
      tx.set(sRef, Object.assign({ sys: 'site_cap', name: COUPON_SITE, hourStart: site.hourStart, count: site.count + 1, updatedAt: new Date(now).toISOString() }, mark), { merge: true });
      return { blocked: null, alert, count: site.count + 1 };
    }, { maxAttempts: 30 });
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    throw new HttpsError('resource-exhausted', 'יותר מדי ניסיונות עם קוד קופון. נסו שוב בעוד רגע', { reason: 'coupon-rate-limit' });
  }
  if (res.alert) await couponAlert(db, res.count, limits.site);
  if (res.blocked) throw blockedError(res.blocked, now);
  if (res.siteFull) throw siteBlockedError(now);
  return { hourStart: VL.hourStartOf(now), count: res.count }; // שלב 5.6א: count – כמה מקומות תפוסים אחרי הניסיון הזה
}
// === שלב 5.6א – התחלה === אחרי שהתברר שהקוד שגוי: אם הניסיון הזה מילא את התקרה הכללית – התראה אחת לשעה (הסימון בטרנזקציה)
async function alertIfSiteFull(db, slot, limit) {
  if (!slot || !Number.isInteger(slot.count) || slot.count < limit) return;
  const sRef = VL.siteRef(db, COUPON_SITE);
  let send = false; let count = slot.count;
  try {
    await db.runTransaction(async (tx) => {
      const s = await tx.get(sRef);
      send = false;
      if (!s.exists || s.get('hourStart') !== slot.hourStart || s.get('alertedHourStart') === slot.hourStart) return;
      count = Number.isInteger(s.get('count')) ? s.get('count') : 0;
      if (count < limit) return;
      tx.set(sRef, { alertedHourStart: slot.hourStart }, { merge: true });
      send = true;
    }, { maxAttempts: 10 });
  } catch (e) { return; } // תקלה כאן לא משנה את התשובה ללקוח
  if (send) await couponAlert(db, count, limit);
}
async function invalidAfterSlot(db, slot, limits, why, key) {
  await alertIfSiteFull(db, slot, limits.site);
  return invalidCoupon(why, key);
}
// === שלב 5.6א – סוף ===
// אותו נוסח ואותה סיבה כמו blockedError – מי שמנחש לא יודע אם נחסם המכשיר שלו או כל האתר
function siteBlockedError(now) {
  const min = VL.minutesLeft(now);
  return new HttpsError('resource-exhausted', `יותר מדי ניסיונות עם קוד קופון. אפשר לנסות שוב בעוד ${min} דקות`, { reason: 'coupon-rate-limit', retryAfterMinutes: min });
}
// קוד נכון – משחררים את המקום בתקרה הכללית (רק באותה שעה). תקלה כאן לא מפילה את הקופה (המקום פשוט נשאר תפוס).
async function releaseSiteSlot(db, slot) {
  const sRef = VL.siteRef(db, COUPON_SITE);
  try {
    await db.runTransaction(async (tx) => {
      const s = await tx.get(sRef);
      if (!s.exists || s.get('hourStart') !== slot.hourStart || !(Number.isInteger(s.get('count')) && s.get('count') > 0)) return;
      tx.set(sRef, { count: s.get('count') - 1 }, { merge: true });
    }, { maxAttempts: 10 });
  } catch (e) { /* לא מפיל */ }
}
async function couponAlert(db, count, limit) {
  try {
    await require('./securityAlerts').raiseSecurityAlert(db, 'coupon_guessing', { detail: `${count} ניסיונות קוד קופון שגויים בשעה הנוכחית (התקרה לכל האתר: ${limit}). עד סוף השעה כל בדיקות הקופון חסומות.` });
  } catch (e) { /* התראה שנכשלה לא משנה את התשובה ללקוח */ }
}
const couponErr = (msg, reason) => new HttpsError('failed-precondition', msg, { reason });
// סבב 2: קוד שלא קיים, כבוי, שפג או שעוד לא התחיל – אותה סיבה ואותה הודעה, כדי שלא יגלו שקוד קיים.
// הסיבה המדויקת נרשמת רק ביומן הפנימי של השרת (Cloud Functions logs), עם המפתח המגובב של המכשיר.
const INVALID_MSG = 'קוד הקופון לא תקף. בדקו שהוא הוקלד נכון';
function invalidCoupon(why, key) {
  console.info('coupon-check', JSON.stringify({ why, device: crypto.createHash('sha256').update(key).digest('hex').slice(0, 12) }));
  return couponErr(INVALID_MSG, 'coupon-invalid');
}

// בדיקת הקוד שהלקוח הזין. מחזיר את הקופון (עם id), או זורק הודעה ברורה. כל ניסיון נספר בחלון של המכשיר.
async function checkCoupon(db, request, rawCode, ctx) {
  if (typeof rawCode !== 'string' || rawCode.length > 64) throw U.bad('קוד קופון: טקסט', 'bad-coupon');
  const now = ctx.now;
  const key = deviceKey(request);
  const limits = await attemptsLimit(db);
  const slot = await reserveAttempt(db, key, now, limits);
  const code = normCode(rawCode);
  const snap = code ? await db.doc('coupons/' + code).get() : null;
  // === שלב 5.6א – התחלה === קוד שגוי: קודם בודקים אם התקרה הכללית התמלאה (התראה), ואז אותה הודעה כמו קודם
  if (!snap || !snap.exists) throw await invalidAfterSlot(db, slot, limits, 'not-found', key);
  if (snap.get('active') !== true) throw await invalidAfterSlot(db, slot, limits, 'inactive', key);
  const c = Object.assign({ id: code }, snap.data());
  if (c.validFrom && now < Date.parse(c.validFrom)) throw await invalidAfterSlot(db, slot, limits, 'not-started', key);
  if (c.validUntil && now >= Date.parse(c.validUntil)) throw await invalidAfterSlot(db, slot, limits, 'expired', key);
  // === שלב 5.6א – סוף ===
  if (Number.isInteger(c.maxUses) && (Number.isInteger(c.usedCount) ? c.usedCount : 0) >= c.maxUses) throw couponErr('הקופון כבר נוצל עד הסוף', 'coupon-used-up');
  const types = Array.isArray(c.customerTypes) && c.customerTypes.length ? c.customerTypes : ['customer_private'];
  if (!types.includes(typeOfBuyer(ctx.wholesale))) throw couponErr(ctx.wholesale ? 'הקופון הזה לא חל על לקוחות סיטונאיים' : 'הקופון הזה מיועד ללקוחות סיטונאיים בלבד', 'coupon-customer-type');
  if (!KINDS.includes(c.kind)) throw couponErr('הקופון לא תקין. פנו לשירות הלקוחות', 'coupon-bad');
  await releaseSiteSlot(db, slot); // 3.6ב: קוד נכון לא נספר בתקרה הכללית של השגויים
  return c;
}

// הקריאה מהקופה (checkout.computeQuote): מבצעים + קופון לשורות שחושבו. extra: { couponCode, request }
async function discountsForQuote(db, { lines, pSnaps, items, wholesale, vatPct, extra }) {
  const now = clock.now();
  const products = new Map(items.map((it, i) => [it.productId, pSnaps[i] && pSnaps[i].exists ? pSnaps[i].data() : null]));
  const promotions = await activePromotions(db);
  const rawCode = extra && extra.couponCode;
  const hasCode = rawCode !== undefined && rawCode !== null && rawCode !== '';
  let coupon = null;
  if (hasCode) coupon = await checkCoupon(db, extra.request, rawCode, { now, wholesale });
  if (!promotions.length && !coupon) return null; // אין מבצעים ואין קופון – הקופה בדיוק כמו קודם
  const r = computeDiscounts({ lines, products, wholesale, vatPct, promotions, coupon, now });
  if (coupon && r.couponAmount > 0 && ag(coupon.minOrderNet) !== null) {
    const net = wholesale ? r.base : PR.removeVat(r.base, vatPct);
    if (net < ag(coupon.minOrderNet)) throw couponErr(`הקופון חל מהזמנה של ${sh(ag(coupon.minOrderNet))} ₪ לפני מע"מ (אחרי מבצעים, בלי משלוח)`, 'coupon-min-order');
  }
  if (coupon && r.couponAmount <= 0) throw couponErr('הקופון לא נותן הנחה על העגלה הזו', 'coupon-no-effect');
  if (!r.total) return null;
  const names = new Map(promotions.map((p) => [p.id, p.name || null]));
  return Object.assign(r, { names, couponId: coupon ? coupon.id : null });
}

// =====================================================================================
// שימוש בקופון (usedCount) – בטרנזקציה. נקרא מ-checkout: בתשלום מוצלח (handlePayment), ובשוטף – ביצירת ההזמנה.
// מחזיר true אם נספר, false אם הקופון כבר נוצל עד הסוף (maxUses). קופון שנמחק – נספר כ"אין הגבלה" (לא חוסמים תשלום).
// =====================================================================================
async function useCouponTx(tx, db, couponId) {
  const ref = db.doc('coupons/' + couponId);
  const s = await tx.get(ref);
  if (!s.exists) return true;
  const used = Number.isInteger(s.get('usedCount')) ? s.get('usedCount') : 0;
  const max = s.get('maxUses');
  if (Number.isInteger(max) && used >= max) return false;
  tx.update(ref, { usedCount: FieldValue.increment(1) });
  return true;
}
const couponIdOf = (discounts) => { const c = (discounts || []).find((x) => x && x.source === 'coupon'); return c ? c.id : null; };

// כתיבת ההזמנה החדשה (checkout.placeOrder): בלי קופון בשוטף – batch רגיל, בדיוק כמו קודם.
// שוטף עם קופון – אותן כתיבות, בטרנזקציה אחת עם usedCount. קופון שנוצל עד הסוף ← הודעה ברורה, ולא נוצרת הזמנה.
function orderWriter(db, couponId) {
  if (!couponId) return db.batch();
  const ops = [];
  return {
    set(ref, data) { ops.push([ref, data]); return this; },
    async commit() {
      return db.runTransaction(async (tx) => {
        if (!(await useCouponTx(tx, db, couponId))) throw couponErr('הקופון כבר נוצל עד הסוף. אפשר להזמין בלי הקופון', 'coupon-used-up');
        for (const [ref, data] of ops) tx.set(ref, data);
      });
    },
  };
}

// לתצוגה (getCheckoutQuote) ולשמירה: רשומות ההנחה בשקלים
const discountsView = (d) => d.discounts.map((x) => Object.assign({ source: x.source, id: x.id, amount: sh(x.amount) }, x.source === 'promotion' ? { name: d.names.get(x.id) || null } : {}));
const discountsStored = (d) => d.discounts.map((x) => ({ source: x.source, id: x.id, amount: sh(x.amount) }));

module.exports = {
  savePromotion, saveCoupon,
  computeDiscounts, unitDiscount, promoApplies, discountAgOf, discountLinesOf, discountIncOf, DISCOUNT_LABEL,
  discountsForQuote, checkCoupon, useCouponTx, couponIdOf, orderWriter, discountsView, discountsStored, deviceKey, normCode,
  clock, CODE_RE, DEFAULT_ATTEMPTS,
};
