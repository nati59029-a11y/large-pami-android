'use strict';
// שלב 1.5: קופה – getCheckoutQuote, createOrder, תשלום בדמה (paymentWebhook, mockPaymentPage) ו-getOrderByAccessToken.
//
// כללים:
// 1. השרת מחשב כל מחיר בעצמו (lib/pricing.js), לפי סוג הלקוח **כפי שהוא במסד** – לא לפי מה שהדפדפן אומר.
//    שדות מחיר שמגיעים מהדפדפן (בעגלה, בשולחן או בבקשה) – מתעלמים מהם (IGNORED_*). שדות לא מוכרים אחרים – נדחים.
// 2. חוזה השדות משלב 1.3 (tests/permissions-matrix.json → stage1.orderFieldContract):
//    מחירים נכתבים רק ל-orders/{id}/order_pricing, ועלות ורווח רק ל-orders/{id}/order_costs.
//    ב-orders, order_items, order_events (כולל data) ו-order_internal – שעובד קורא – אין שום מחיר או סכום.
// 3. סליקה בדמה בלבד (lib/payMock.js). אין פנייה לחברת סליקה, אין מספר כרטיס, ושום פרט כרטיס לא נשמר.
// 4. פתיחת כרטיס לקוח: אחרי שהתשלום אושר (paymentWebhook). מייל שכבר קיים – ההזמנה נרשמת בכרטיס הקיים,
//    אבל המכשיר לא מתחבר אליו: הוא מקבל גישה רק להזמנה הזו (accessToken), וההיסטוריה נפתחת רק בקישור מהמייל.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { getFirestore, relPath } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { getAuth } = require('firebase-admin/auth');

const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { validVatRate } = require('./money');
const PR = require('./pricing');
const PM = require('./payMock');
const S = require('./sessions');
const { sendMail } = require('./mail');
const { demoMark } = require('./demo');

// מחירים וסוג לקוח שהדפדפן עלול לשלוח – לא נכנסים לחישוב, בשום מקרה
const IGNORED_ITEM = new Set(['price', 'unitPrice', 'pricePrivate', 'priceSource', 'lineTotal', 'total', 'subtotal', 'discountPercent', 'wholesalePrice', 'cost']);
const IGNORED_TOP = new Set(['customerType', 'type', 'role', 'isWholesale', 'prices', 'subtotal', 'total', 'shippingFee', 'maxInstallments', 'discountPercent', 'priceSource']);
const ITEM_KEYS = new Set(['productId', 'variantId', 'packs', 'designId']);
const MAX_LINES = 60; // 8.12.2026 (א6, סבב 2): ההזמנה עוברת לתור באפליקציה (site-ord.js); 60 – כדי שכל מעבר שם ("יצא" עם העברה בין סניפים) יישאר בטרנזקציה אחת
// === שלב 5.1 – התחלה ===
// מבצעים וקופונים (lib/promotions.js): הנחה שהדפדפן "שולח" – מתעלמים ממנה, כמו מכל מחיר אחר. השרת מחשב את ההנחה בעצמו.
const PROMO = require('./promotions');
for (const k of ['discount', 'discounts', 'salePrice', 'promotionPrice', 'promotionId', 'couponDiscount']) IGNORED_ITEM.add(k);
for (const k of ['discount', 'discounts', 'discountTotal', 'couponDiscount', 'couponAmount', 'couponValue', 'promotionPrice', 'salePrice', 'subtotalBeforeDiscount']) IGNORED_TOP.add(k);
// === שלב 5.1 – סוף ===
// === שלב 5.3 – התחלה ===
// זיכויים (lib/credits.js): "השתמשו ביתרת זיכוי" = useCredit: true. סכום זיכוי שהדפדפן "שולח" – מתעלמים ממנו; השרת קורא את היתרה בעצמו.
const CR = require('./credits');
for (const k of ['creditUsed', 'creditApplied', 'creditBalance', 'amountDue']) IGNORED_TOP.add(k);
// === שלב 5.3 – סוף ===
// === שלב 4.3 – התחלה ===
// עיצוב עם ההזמנה (lib/orderDesign.js): designId, attachDesignPhoto ו-source. בלי השדות האלה – הזמנה בדיוק כמו קודם.
const OD = require('./orderDesign');
// === שלב 4.3 – סוף ===

// דמי המשלוח נשמרים ב-order_pricing, שעובד בהזמנה פתוחה קורא (החלטת המשתמש 29.10, סעיף 3). עלות ורווח – רק ב-order_costs.

const nowIso = () => new Date().toISOString();
// תת-אוסף של הזמנה (orders/{id}/order_*)
const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
const sh = PR.toShekels;

async function loadSettings(db) {
  const [pub, priv, mgr] = await Promise.all(['public', 'private', 'manager'].map((d) => db.doc('settings/' + d).get()));
  const g = (s, p) => (s.exists ? s.get(p) : undefined);
  return {
    zones: Array.isArray(g(pub, 'shipping.zones')) ? g(pub, 'shipping.zones') : [],
    payments: g(pub, 'payments') || {},
    minLeadTimeHours: Number.isInteger(g(pub, 'lead.minLeadTimeHours')) ? g(pub, 'lead.minLeadTimeHours') : 48,
    vatPct: validVatRate(g(priv, 'invoices.vatRate')),
    pendingMinutes: Number.isInteger(g(priv, 'payments.pendingPaymentTimeoutMinutes')) && g(priv, 'payments.pendingPaymentTimeoutMinutes') > 0 ? g(priv, 'payments.pendingPaymentTimeoutMinutes') : 60,
    paymentAttemptsPerHour: Number.isInteger(g(mgr, 'limits.paymentAttemptsPerHour')) && g(mgr, 'limits.paymentAttemptsPerHour') > 0 ? g(mgr, 'limits.paymentAttemptsPerHour') : 5,
    // תזכורות תשלום בשוטף (החלטת המשתמש 29.10): ימים יחסית למועד התשלום. ברירת מחדל: 3 ימים לפני, ביום עצמו, ושבוע אחרי
    deferredReminderDays: reminderDaysOr(g(priv, 'payments.deferredReminderDays'), DEFAULT_REMINDER_DAYS),
  };
}
const DEFAULT_REMINDER_DAYS = [-3, 0, 7];
function reminderDaysOr(v, dflt) {
  if (!Array.isArray(v) || v.length > 10 || !v.every((d) => Number.isInteger(d) && d >= -60 && d <= 365)) return dflt;
  return Array.from(new Set(v)).sort((a, b) => a - b);
}

// תאריך ושעה בישראל (לתזכורות ולמונים "ליום")
const IL_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
function ilParts(ms) {
  const p = Object.fromEntries(IL_FMT.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}
const ilDate = (ms) => ilParts(ms).date;
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

// ---- מיילים על שינוי סטטוס בהזמנה שהצוות פתח בשם לקוח (החלטת המשתמש 29.10, סבב שני, סעיף 1) ----
// כל פונקציה שמשנה סטטוס של הזמנה (גם בשלב 2) צריכה לקרוא ל-orderStatusMail אחרי שהשינוי נשמר.
const STATUS_HE = {
  pending_payment: 'ממתינה לתשלום', received: 'התקבלה', stock_check: 'בבדיקת מלאי', awaiting_packing: 'ממתינה לאריזה',
  packing: 'באריזה', ready: 'מוכנה', out_for_delivery: 'בדרך אליכם', delivered: 'נמסרה', completed: 'הושלמה', cancelled: 'בוטלה',
};
async function orderStatusMail(order, toStatus) {
  if (!order || order.source !== 'staff' || !order.contact || !order.contact.email) return { sent: false };
  const label = STATUS_HE[toStatus] || toStatus;
  return sendMail({ to: order.contact.email, kind: 'order_status', status: toStatus, subject: `לארג' פעמי – הזמנה ${order.orderNumber}: ${label}`, text: `הסטטוס של הזמנה ${order.orderNumber} עודכן: ${label}. לשאלות, לשינוי או לביטול – שירות הלקוחות שלנו.` });
}

// מי הקונה – לפי המסד בלבד. גולש, או מחובר בלי כרטיס לקוח פעיל ← מחיר פרטי, וההזמנה לא נקשרת לחשבון שלו.
// סיטונאי שהושבת (החלטת המשתמש 29.10, סעיף 1): מקבל את המחירים שלו ומשתמש בעגלה; רק שליחת הזמנה נחסמת (disabled).
// כרטיס חסום (orderBlock.active, פרק 3.1 ו-6.5): הצעת מחיר עובדת, הזמנה נחסמת (blocked).
async function buyerFromCustomer(db, uid, c) {
  const blocked = c.get('orderBlock.active') === true;
  const disabled = c.get('active') !== true;
  if (c.get('type') === 'customer_wholesale') {
    const t = await db.doc('wholesale_terms/' + uid).get();
    if (t.exists && t.get('active') !== false) return { uid, kind: 'wholesale', customer: c.data(), terms: t.data(), disabled, blocked };
    return { uid, kind: 'private', customer: c.data(), wholesaleNoTerms: true, disabled, blocked };
  }
  return { uid, kind: 'private', customer: c.data(), disabled, blocked };
}
async function resolveBuyer(db, request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) return { uid: null, kind: 'guest' };
  await S.assertNotRevoked(request);
  const c = await db.doc('customers/' + uid).get();
  if (!c.exists) return { uid: null, kind: 'guest' };
  if (c.get('active') !== true && c.get('type') !== 'customer_wholesale') return { uid: null, kind: 'guest' };
  await S.assertFreshDevice(request);
  return buyerFromCustomer(db, uid, c);
}
function assertCanOrder(buyer) {
  if (buyer.disabled) throw new HttpsError('failed-precondition', 'החשבון מושבת: אפשר לראות מחירים ולשמור בעגלה, אבל אי אפשר לשלוח הזמנה. פנו לשירות הלקוחות', { reason: 'wholesale-disabled' });
  if (buyer.blocked) {
    // === שלב 2.4 – התחלה === חסימה של שוטף ("לגבות" או מעל התקרה): ההודעה של פרק 6.5, סעיף 4
    const why = buyer.customer && buyer.customer.orderBlock ? buyer.customer.orderBlock.reason : null;
    if (why === 'overdue_payment' || why === 'credit_limit') throw new HttpsError('failed-precondition', 'יש תשלום פתוח בחשבון שלכם. נשמח לעזור – צרו קשר עם שירות הלקוחות', { reason: 'order-blocked', block: why });
    // === שלב 2.4 – סוף ===
    throw new HttpsError('failed-precondition', 'הכרטיס חסום כרגע להזמנות חדשות. פנו לשירות הלקוחות', { reason: 'order-blocked' });
  }
}

function cleanItems(items) {
  if (!Array.isArray(items) || items.length < 1) throw U.bad('העגלה ריקה', 'empty-cart');
  if (items.length > MAX_LINES) throw U.bad(`אפשר להזמין עד ${MAX_LINES} מוצרים שונים בהזמנה אחת. את השאר אפשר להזמין בהזמנה נוספת`, 'too-many-lines', { max: MAX_LINES });
  const merged = new Map();
  const errors = [];
  items.forEach((it, i) => {
    const L = `שורה ${i + 1}`;
    if (!it || typeof it !== 'object' || Array.isArray(it)) { errors.push(`${L}: לא תקינה`); return; }
    for (const k of Object.keys(it)) if (!ITEM_KEYS.has(k) && !IGNORED_ITEM.has(k)) errors.push(`${L}: שדה לא מוכר: ${String(k).slice(0, 40)}`);
    if (typeof it.productId !== 'string' || !C.ID_RE.test(it.productId)) { errors.push(`${L}: מזהה מוצר לא תקין`); return; }
    if (it.variantId != null && !(typeof it.variantId === 'string' && C.ID_RE.test(it.variantId))) { errors.push(`${L}: מזהה צבע לא תקין`); return; }
    if (!Number.isInteger(it.packs) || it.packs < 1 || it.packs > 10000) { errors.push(`${L}: מספר חבילות בין 1 ל-10,000`); return; }
    const key = `${it.productId}|${it.variantId || ''}`;
    const prev = merged.get(key);
    if (prev) prev.packs += it.packs;
    else merged.set(key, { productId: it.productId, variantId: it.variantId || null, packs: it.packs, designId: typeof it.designId === 'string' && C.ID_RE.test(it.designId) ? it.designId : null });
  });
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-items', { errors });
  for (const m of merged.values()) if (m.packs > 10000) throw U.bad('מספר חבילות בין 1 ל-10,000', 'invalid-items');
  return [...merged.values()];
}

// החישוב המלא. הכול באגורות. buyer מ-resolveBuyer. delivery: { fulfillment, zoneId }
async function computeQuote(db, buyer, items, delivery, settings, extra /* שלב 5.1: { couponCode, request } */) {
  const fulfillment = delivery.fulfillment;
  if (!['delivery', 'pickup'].includes(fulfillment)) throw U.bad('אספקה: משלוח (delivery) או איסוף (pickup)', 'bad-fulfillment');
  let zone = null;
  if (fulfillment === 'delivery') {
    if (typeof delivery.zoneId !== 'string') throw U.bad('אזור משלוח: חסר', 'bad-zone');
    zone = settings.zones.find((z) => z && z.id === delivery.zoneId) || null;
    if (!zone) throw U.bad('אזור משלוח: לא קיים', 'bad-zone');
    if (zone.pickupOnly === true) throw U.bad('לאזור הזה אין משלוח – רק איסוף מהחנות', 'pickup-only');
  }
  const pSnaps = await db.getAll(...items.map((it) => db.doc('products/' + it.productId)));
  const vRefs = items.filter((it) => it.variantId).map((it) => db.doc(`products/${it.productId}/product_variants/${it.variantId}`));
  const vSnaps = vRefs.length ? await db.getAll(...vRefs) : [];
  const vMap = new Map(vSnaps.map((s) => [relPath(s.ref), s])); // א3: מפתח בלי התחילית b/{bizId}/
  const wholesale = buyer.kind === 'wholesale';
  let base = new Map(); let personal = new Map();
  if (wholesale) {
    const [b, p] = await Promise.all([
      db.getAll(...items.map((it) => db.doc('wholesale_prices/' + it.productId))),
      db.getAll(...items.map((it) => db.doc(`wholesale_terms/${buyer.uid}/prices/${it.productId}`))),
    ]);
    base = new Map(b.filter((s) => s.exists).map((s) => [s.id, s.get('price')]));
    personal = new Map(p.filter((s) => s.exists).map((s) => [s.id, s.get('price')]));
  }
  if (wholesale && settings.vatPct === null) throw new HttpsError('failed-precondition', 'חסר אחוז מע"מ בהגדרות (invoices.vatRate). פנו לחנות', { reason: 'no-vat' });
  const errors = [];
  const lines = [];
  let leadHours = settings.minLeadTimeHours;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const p = pSnaps[i];
    const L = `שורה ${i + 1}`;
    if (!p.exists || p.get('active') !== true) { errors.push(`${L}: המוצר לא זמין`); continue; }
    const blk = PR.appBlock(p.data()); // א5: מוצר מקושר לאפליקציה – מוסתר או אזל לפי app
    if (blk === 'hidden') { errors.push(`${L}: המוצר לא זמין`); continue; }
    if (blk === 'out') { errors.push(`${L}: המוצר "${p.get('name')}" אזל`); continue; }
    let v = null;
    if (it.variantId) {
      v = vMap.get(`products/${it.productId}/product_variants/${it.variantId}`);
      if (!v || !v.exists) { errors.push(`${L}: הצבע לא קיים`); continue; }
      if (v.get('soldOut') === true) { errors.push(`${L}: הצבע "${v.get('colorName')}" אזל`); continue; }
    } else {
      const any = await db.collection(`products/${it.productId}/product_variants`).limit(1).get();
      if (!any.empty) { errors.push(`${L}: צריך לבחור צבע`); continue; }
    }
    const pr = PR.unitPrice(p.data(), wholesale ? {
      wholesale: true, discountPercent: buyer.terms.discountPercent, basePrice: base.get(it.productId), personalPrice: personal.get(it.productId), vatPct: settings.vatPct,
    } : null);
    if (!pr) { errors.push(`${L}: למוצר אין מחיר`); continue; }
    if (fulfillment === 'delivery' && p.get('deliveryAllowed') === false) { errors.push(`${L}: את המוצר "${p.get('name')}" אפשר רק לאסוף מהחנות`); continue; }
    const lh = p.get('leadTimeHoursOverride');
    if (Number.isInteger(lh) && lh > leadHours) leadHours = lh;
    lines.push({
      itemId: 'i' + (lines.length + 1), productId: it.productId, variantId: it.variantId, packs: it.packs, designId: it.designId,
      nameSnapshot: p.get('name') || null, colorSnapshot: v ? (v.get('colorName') || null) : null,
      unit: pr.unit, priceSource: pr.priceSource, discountPercent: pr.discountPercent === undefined ? null : pr.discountPercent, lineTotal: pr.unit * it.packs,
    });
  }
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-items', { errors });
  // === שלב 5.1 – התחלה ===
  const discount = await PROMO.discountsForQuote(db, { lines, pSnaps, items, wholesale, vatPct: settings.vatPct, extra });
  if (discount) return finishQuote(lines, { fulfillment, zone, wholesale, terms: buyer.terms, settings, leadHours, discount });
  // === שלב 5.1 – סוף ===
  return finishQuote(lines, { fulfillment, zone, wholesale, terms: buyer.terms, settings, leadHours });
}

// הסכומים מהשורות. סיטונאי: השורות בלי מע"מ, והמע"מ נוסף כאן. פרטי: השורות כוללות מע"מ.
// משלוח (כולל מע"מ) לפי סכום המוצרים כולל מע"מ. מינימום הזמנה של סיטונאי – לפי הסכום בלי מע"מ (הנחה).
function finishQuote(lines, o) {
  const vat = o.settings.vatPct;
  const sum = lines.reduce((s, l) => s + l.lineTotal, 0);
  // === שלב 5.1 – התחלה === ההנחה יורדת מהשורות לפני המע"מ ולפני המשלוח (סף המשלוח החינם – אחרי ההנחה, כולל מע"מ). בלי הנחה: net = sum, כמו קודם.
  const net = sum - (o.discount ? o.discount.total : 0);
  const subtotalEx = o.wholesale ? net : PR.removeVat(net, vat);
  const subtotal = o.wholesale ? PR.addVat(net, vat) : net;
  const subtotalBefore = o.wholesale ? PR.addVat(sum, vat) : sum;
  // === שלב 5.1 – סוף ===
  const ship = PR.shippingFee(subtotal, o.fulfillment, o.zone, o.wholesale ? o.terms.shippingOverride : null);
  const total = subtotal + (ship.fee || 0);
  const maxInst = PR.maxInstallments(total, o.settings.payments, o.wholesale ? o.terms.maxInstallmentsOverride : null);
  const minOrder = o.wholesale ? PR.fromShekels(o.terms.minOrderAmount) : null;
  const leadHours = o.leadHours;
  const fulfillment = o.fulfillment; const zone = o.zone; const wholesale = o.wholesale; const buyer = { terms: o.terms };
  return {
    lines, subtotal, subtotalEx, vatAmount: subtotalEx === null ? null : subtotal - subtotalEx, pricesIncludeVat: !wholesale,
    shipping: ship, total, maxInstallments: maxInst, fulfillment, zone,
    // === שלב 5.1 – התחלה === מינימום הסיטונאי – לפני ההנחה, בלי מע"מ (ב10)
    minOrder, belowMinimum: minOrder !== null && (wholesale ? sum : subtotalBefore) < minOrder, discount: o.discount || null,
    // === שלב 5.1 – סוף ===
    paymentTerms: wholesale && buyer.terms.paymentTerms === 'deferred' ? 'deferred' : 'card',
    earliestDate: new Date(Date.now() + leadHours * 3600 * 1000).toISOString().slice(0, 10),
  };
}

// מה שהדפדפן מקבל: רק מחירים של הקונה עצמו, כפי שהשרת חישב
function quoteView(q) {
  // === שלב 5.1 – התחלה ===
  if (q.discount) {
    return Object.assign(quoteViewBase(q), {
      lines: q.lines.map((l) => { const d = q.discount.perLine.get(l.itemId); return Object.assign({ productId: l.productId, variantId: l.variantId, packs: l.packs, unitPrice: sh(l.unit), lineTotal: sh(l.lineTotal) }, d ? { discount: sh(d.amount), promotionId: d.promotionId } : {}); }),
      discounts: PROMO.discountsView(q.discount), discountTotal: sh(q.discount.total), subtotalBeforeDiscount: sh(q.discount.sum),
    });
  }
  return quoteViewBase(q);
}
function quoteViewBase(q) {
  // === שלב 5.1 – סוף ===
  return {
    lines: q.lines.map((l) => ({ productId: l.productId, variantId: l.variantId, packs: l.packs, unitPrice: sh(l.unit), lineTotal: sh(l.lineTotal) })),
    pricesIncludeVat: q.pricesIncludeVat, subtotalExVat: q.subtotalEx === null ? null : sh(q.subtotalEx), vatAmount: q.vatAmount === null ? null : sh(q.vatAmount),
    subtotal: sh(q.subtotal), shippingFee: q.shipping.fee === null ? null : sh(q.shipping.fee), shippingStatus: q.shipping.status,
    total: sh(q.total), maxInstallments: q.maxInstallments, earliestDate: q.earliestDate,
    minOrderAmount: q.minOrder === null ? null : sh(q.minOrder), belowMinimum: q.belowMinimum, paymentTerms: q.paymentTerms,
  };
}

function splitInput(input, allowed) {
  for (const k of Object.keys(input)) if (!allowed.has(k) && !IGNORED_TOP.has(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}

// =====================================================================================
// getCheckoutQuote – גולש או לקוח. קלט: { items: [{ productId, variantId, packs }], fulfillment, zoneId }
// =====================================================================================
async function getCheckoutQuote(request) {
  const input = U.safeInput(request);
  splitInput(input, new Set(['items', 'fulfillment', 'zoneId', 'couponCode' /* שלב 5.1 */, 'useCredit' /* שלב 5.3 */]));
  const db = getFirestore();
  const buyer = await resolveBuyer(db, request);
  const settings = await loadSettings(db);
  const q = await computeQuote(db, buyer, cleanItems(input.items), { fulfillment: input.fulfillment, zoneId: input.zoneId }, settings, { couponCode: input.couponCode, request } /* שלב 5.1 */);
  // === שלב 5.3 – התחלה === רק כשהלקוח ביקש: יתרה, כמה ינוצל (עד סכום המוצרים, בלי משלוח) וכמה נשאר לתשלום. בלי useCredit – כמו קודם
  if (input.useCredit != null && typeof input.useCredit !== 'boolean') throw U.bad('useCredit: כן או לא', 'bad-input');
  if (input.useCredit === true) return Object.assign(quoteView(q), await CR.quoteCredit(db, buyer, q));
  // === שלב 5.3 – סוף ===
  return quoteView(q);
}

// ---- ביטול הזמנות שלא שולמו בזמן (payment_abandoned) ----
// הזמנה שהצוות פתח בשם לקוח (הקישור לתשלום נשלח במייל): הלקוח צריך זמן לראות את המייל, ולכן 48 שעות (הנחה), ולא 60 דקות.
const STAFF_ORDER_PAYMENT_HOURS = 48;
function abandonAfterMs(order, settings) {
  return order.source === 'staff' ? STAFF_ORDER_PAYMENT_HOURS * 3600 * 1000 : settings.pendingMinutes * 60 * 1000;
}
function isAbandoned(order, settings, now) {
  if (order.status !== 'pending_payment') return false;
  const t = Date.parse(order.createdAt || '');
  return !!t && now - t > abandonAfterMs(order, settings);
}
// === שלב 5.3 – התחלה === async, והפרמטרים order / pricingSnap: הזמנה עם זיכוי – הזיכוי חוזר ליתרה באותה טרנזקציה.
// הקריאות (prepareReturn) לפני כל כתיבה. בלי order, או הזמנה בלי creditUsed – אין קריאה נוספת, והכתיבות בדיוק כמו קודם.
async function cancelWrites(tx, db, ref, now, order, pricingSnap) {
  const cr53 = await CR.prepareReturn(tx, db, ref, order, pricingSnap);
  // === שלב 5.3 – סוף ===
  const at = new Date(now).toISOString();
  tx.update(ref, { status: 'cancelled', cancelReason: 'payment_abandoned', cancelledAt: at, cancelledBy: 'system' });
  // לא מוצג ללקוח ולעובדים (פרק 5.1) – רק למנהל
  tx.set(subc(ref, 'order_events').doc(), { type: 'status', fromStatus: 'pending_payment', toStatus: 'cancelled', actorUid: null, actorRole: 'system', at, data: { reason: 'payment_abandoned' }, visibility: 'manager' });
  CR.writeReturn(tx, cr53, at, 'payment_abandoned'); // שלב 5.3
}
// עובר על הזמנות ב-pending_payment, מהישנה לחדשה, ומבטל את אלה שעבר זמנן – עד limit ביטולים.
// עובר בכמה סבבים (דפים של 200), כך שגם כשיש יותר מ-200 הזמנות ממתינות, הישנות מטופלות קודם ואף אחת לא נשכחת.
// רץ בכל createOrder (limit קטן) ובפונקציה המתוזמנת scheduledAlerts (limit גדול).
// אינדקס: orders (status, createdAt) – firestore.indexes.json.
const SWEEP_PAGE = 200;
async function sweepAbandoned(db, settings, now, limit) {
  const minMs = Math.min(settings.pendingMinutes * 60 * 1000, STAFF_ORDER_PAYMENT_HOURS * 3600 * 1000);
  const cutoff = new Date(now - minMs).toISOString();
  let n = 0; let last = null; let scanned = 0;
  const cancelledStaff = [];
  while (n < limit && scanned < Math.max(limit * 20, 2000)) {
    let q = db.collection('orders').where('status', '==', 'pending_payment').where('createdAt', '<', cutoff).orderBy('createdAt').limit(SWEEP_PAGE);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    scanned += page.size;
    last = page.docs[page.docs.length - 1];
    for (const d of page.docs) {
      if (n >= limit) break;
      if (!isAbandoned(d.data(), settings, now)) continue;
      const done = await db.runTransaction(async (tx) => {
        const s = await tx.get(d.ref);
        if (s.exists && isAbandoned(s.data(), settings, now)) { await cancelWrites(tx, db, d.ref, now, s.data() /* שלב 5.3 */); return s.data(); }
        return null;
      });
      if (done) { n++; if (done.source === 'staff') cancelledStaff.push(done); }
    }
    if (page.size < SWEEP_PAGE) break;
  }
  for (const o of cancelledStaff) await orderStatusMail(o, 'cancelled').catch(() => {});
  return n;
}

function cleanContact(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw U.bad('פרטי קשר: חסרים', 'bad-contact');
  for (const k of Object.keys(c)) if (!['name', 'phone', 'email'].includes(k)) throw U.bad(`פרטי קשר: שדה לא מוכר: ${k}`, 'unknown-field');
  const errors = []; const out = {};
  try { out.name = C.str(c.name, 'שם', { required: true, max: 100 }); } catch (e) { errors.push(e.message); }
  try { out.phone = C.str(c.phone, 'טלפון', { required: true, max: 20, acceptNumber: true }); if (!/^[0-9+\-\s]{9,20}$/.test(out.phone)) errors.push('טלפון: לא תקין'); } catch (e) { errors.push(e.message); }
  try { out.email = S.normEmail(c.email); } catch (e) { errors.push(e.message); }
  if (errors.length) throw U.bad(errors.join(' | '), 'bad-contact', { errors });
  return out;
}
function cleanAddress(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a)) throw U.bad('כתובת: חסרה', 'bad-address');
  for (const k of Object.keys(a)) if (!['street', 'city', 'notes'].includes(k)) throw U.bad(`כתובת: שדה לא מוכר: ${k}`, 'unknown-field');
  const errors = []; const out = {};
  try { out.street = C.str(a.street, 'רחוב ומספר', { required: true, max: 200 }); } catch (e) { errors.push(e.message); }
  try { out.city = C.str(a.city, 'עיר', { required: true, max: 100 }); } catch (e) { errors.push(e.message); }
  try { out.notes = C.str(a.notes, 'הערות לכתובת', { max: 500 }); } catch (e) { errors.push(e.message); }
  if (errors.length) throw U.bad(errors.join(' | '), 'bad-address', { errors });
  return out;
}

async function newOrderNumber(db) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const day = `${p(d.getUTCDate())}${p(d.getUTCMonth() + 1)}${String(d.getUTCFullYear()).slice(2)}`;
  for (let i = 0; i < 8; i++) {
    const n = `${day}-${crypto.randomInt(1000, 10000)}`;
    const ex = await db.collection('orders').where('orderNumber', '==', n).limit(1).get();
    if (ex.empty) return n;
  }
  throw new HttpsError('unavailable', 'נסו שוב בעוד רגע', { reason: 'order-number' });
}

// כתובת דף הדמה: מההגדרה PAYMENT_PAGE_BASE_URL (הכתובת המלאה של הפונקציה mockPaymentPage, בקובץ functions/.env*),
// ולא מהכתובת של הבקשה – כך עובד שפותח הזמנה בשם לקוח לא יכול להכניס למייל של הלקוח קישור לאתר אחר.
// בלי הגדרה (או הגדרה לא תקינה): נתיב יחסי – באמולטור /{project}/us-central1/mockPaymentPage, בענן /mockPaymentPage.
function paymentPageBase() {
  const v = String(process.env.PAYMENT_PAGE_BASE_URL || '').trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (!['https:', 'http:'].includes(u.protocol) || u.search || u.hash || u.username || u.password) return null;
    // http רק למחשב המקומי (אמולטור)
    if (u.protocol === 'http:' && !['127.0.0.1', 'localhost'].includes(u.hostname)) return null;
    // באמולטור: הפורט האמיתי של אמולטור הפונקציות (מהמשתנה FUNCTIONS_EMULATOR_HOST; חובה להגדיר אותו בסביבה של מי שמריץ, הכלי של Firebase לא מגדיר אותו לפונקציות), ולא פורט קבוע מהקובץ.
    // לעולם לא מכתובת הבקשה. בענן המשתנה לא קיים ולא משפיע.
    if (u.protocol === 'http:' && process.env.FUNCTIONS_EMULATOR === 'true') {
      const m = /^(?:127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\]):(\d{2,5})$/.exec(String(process.env.FUNCTIONS_EMULATOR_HOST || '').trim());
      if (m && Number(m[1]) > 0 && Number(m[1]) < 65536) u.port = m[1];
    }
    return u.toString().replace(/\/+$/, '');
  } catch (e) { return null; }
}
function mockPageUrl(request, orderId, token) {
  const emu = process.env.FUNCTIONS_EMULATOR === 'true';
  const base = paymentPageBase() || (emu ? `/${process.env.GCLOUD_PROJECT}/us-central1/mockPaymentPage` : '/mockPaymentPage');
  return `${base}?o=${encodeURIComponent(orderId)}&t=${encodeURIComponent(token)}`;
}

// כל המסמכים של הזמנה חדשה. מחירים – רק ב-pricing, עלות – רק ב-costs (החוזה משלב 1.3).
function orderDocs(q, ctx) {
  const pricing = {
    vatPercent: ctx.vatPct, pricesIncludeVat: q.pricesIncludeVat,
    subtotalExVat: q.subtotalEx === null ? null : sh(q.subtotalEx), vatAmount: q.vatAmount === null ? null : sh(q.vatAmount),
    items: q.lines.map((l) => ({ itemId: l.itemId, productId: l.productId, variantId: l.variantId, packs: l.packs, unitPrice: sh(l.unit), lineTotal: sh(l.lineTotal), priceSource: l.priceSource, discountPercent: l.discountPercent })),
    subtotal: sh(q.subtotal), shippingFee: q.shipping.fee === null ? null : sh(q.shipping.fee), shippingFeeSetBy: q.shipping.status === 'manual' ? null : 'auto',
    total: sh(q.total), installments: ctx.installments, maxInstallmentsAllowed: q.maxInstallments, authorizedAmount: null, chargedAmount: null,
  };
  // === שלב 5.1 – התחלה === רק כשיש הנחה – בלי הנחה המסמך בדיוק כמו קודם. הרווח (order_costs) מחושב מ-q.subtotal, שהוא כבר אחרי ההנחה (אפיון 2.5)
  if (q.discount) pricing.discounts = PROMO.discountsStored(q.discount);
  // === שלב 5.1 – סוף ===
  // רווח: מכירה כולל מע"מ (סכום המוצרים, בלי משלוח) פחות עלות כולל מע"מ
  const prof = PR.profitOf(q.lines.map((l) => ({ lineTotal: l.lineTotal, packs: l.packs, unitCost: ctx.costs.get(l.productId) })), ctx.vatPct, q.subtotal);
  const costs = {
    vatPercent: ctx.vatPct,
    items: q.lines.map((l) => { const c = ctx.costs.get(l.productId); return { itemId: l.itemId, productId: l.productId, unitCost: c == null ? null : sh(c), totalCost: c == null ? null : sh(c * l.packs) }; }),
    saleTotal: sh(prof.sale), totalCost: prof.costEx === null ? null : sh(prof.costEx), totalCostWithVat: prof.costInc === null ? null : sh(prof.costInc),
    profit: prof.profit === null ? null : sh(prof.profit), profitPercent: prof.profitPercent,
    costMissing: q.lines.filter((l) => ctx.costs.get(l.productId) == null).map((l) => l.productId),
  };
  const items = q.lines.map((l) => ({ itemId: l.itemId, data: { productId: l.productId, variantId: l.variantId, nameSnapshot: l.nameSnapshot, colorSnapshot: l.colorSnapshot, packs: l.packs, designId: l.designId, stockStatus: 'pending' } }));
  return { pricing, costs, items };
}

// =====================================================================================
// createOrder – גולש או לקוח. קלט:
// { items, fulfillment, zoneId, address: { street, city, notes }, contact: { name, phone, email }, installments, rememberDevice, termsAccepted: true }
// פלט: { orderId, orderNumber, accessToken, status, total, installments, paymentUrl }
// =====================================================================================
async function createOrder(request) {
  const input = U.safeInput(request);
  // === שלב 4.3 – התחלה === השדות של העיצוב נבדקים כאן ויוצאים מהקלט, כך שבדיקת השדות הקיימת לא משתנה
  const od43 = OD.parseInput(input);
  delete input.designId; delete input.design; delete input.attachDesignPhoto; delete input.source;
  // === שלב 4.3 – סוף ===
  splitInput(input, new Set(['items', 'fulfillment', 'zoneId', 'address', 'contact', 'installments', 'rememberDevice', 'termsAccepted', 'couponCode' /* שלב 5.1 */, 'useCredit' /* שלב 5.3 */]));
  if (input.useCredit != null && typeof input.useCredit !== 'boolean') throw U.bad('useCredit: כן או לא', 'bad-input'); // שלב 5.3
  if (input.termsAccepted !== true) throw U.bad('צריך לאשר את התקנון', 'terms');
  const contact = cleanContact(input.contact);
  const items = cleanItems(input.items);
  const address = input.fulfillment === 'delivery' ? cleanAddress(input.address) : null;
  if (input.rememberDevice != null && typeof input.rememberDevice !== 'boolean') throw U.bad('rememberDevice: כן או לא', 'bad-input');
  const db = getFirestore();
  const settings = await loadSettings(db);
  const now = Date.now();
  await sweepAbandoned(db, settings, now, 20);
  // הגבלת קצב: limits.paymentAttemptsPerHour ניסיונות בשעה לכל מייל
  const prev = await db.collection('orders').where('contact.email', '==', contact.email).limit(200).get();
  const hourAgo = new Date(now - 3600 * 1000).toISOString();
  if (prev.docs.filter((d) => (d.get('createdAt') || '') >= hourAgo).length >= settings.paymentAttemptsPerHour) {
    throw new HttpsError('resource-exhausted', 'יותר מדי ניסיונות הזמנה בשעה האחרונה. נסו שוב מאוחר יותר, או פנו לשירות הלקוחות', { reason: 'rate-limit' });
  }
  const buyer = await resolveBuyer(db, request);
  assertCanOrder(buyer);
  // === שלב 4.3 – התחלה === העיצוב נטען ונבדק (בעלות, תקינות) לפני שנוצרת ההזמנה
  const design43 = await OD.loadForOrder(db, buyer, od43, request);
  // === שלב 4.3 – סוף ===
  return placeOrder(db, request, {
    buyer, contact, items, address, fulfillment: input.fulfillment, zoneId: input.zoneId, installments: input.installments,
    settings, source: 'site', actorUid: buyer.uid, actorRole: buyer.uid ? 'customer' : 'guest',
    couponCode: input.couponCode, // שלב 5.1
    useCredit: input.useCredit === true, // שלב 5.3
    design43, origin43: od43.origin, // שלב 4.3
  // === שלב 5.6א – התחלה === עיצוב שעבר את המגבלה: הודעה ללקוח שהתמונה לא צורפה (designNotice). אחרת – אותה תשובה בדיוק
  }).then((res) => OD.withNotice(res, design43));
  // === שלב 5.6א – סוף ===
}

// יצירת ההזמנה עצמה – משותף לקופה באתר (createOrder) ולהזמנה בשם לקוח (createOrderForCustomer, lib/staffOrders.js).
// o: { buyer, contact, items, address, fulfillment, zoneId, installments, settings, source, actorUid, actorRole, createdBy?, preview? }
async function placeOrder(db, request, o) {
  const settings = o.settings;
  const buyer = o.buyer;
  const now = Date.now();
  const q = await computeQuote(db, buyer, o.items, { fulfillment: o.fulfillment, zoneId: o.zoneId }, settings, { couponCode: o.couponCode, request } /* שלב 5.1 */);
  if (o.preview) return { preview: true, quote: quoteView(q) };
  if (q.belowMinimum) throw new HttpsError('failed-precondition', `מינימום הזמנה: ${sh(q.minOrder)} ₪`, { reason: 'below-minimum' });
  const installments = o.installments == null ? 1 : o.installments;
  if (!Number.isInteger(installments) || installments < 1 || installments > q.maxInstallments) throw U.bad(`מספר תשלומים: בין 1 ל-${q.maxInstallments}`, 'bad-installments');
  const deferred = q.paymentTerms === 'deferred';
  if (!deferred) {
    if (PM.providerOf() !== 'mock') throw new HttpsError('failed-precondition', 'התשלום באתר עוד לא זמין', { reason: 'no-payment-provider' });
    const why = PM.mockBlockedReason();
    if (why) throw new HttpsError('failed-precondition', why, { reason: 'mock-blocked' });
  }
  // === שלב 5.3 – התחלה === יתרת זיכוי: רק לקוח מחובר, רק בכרטיס (בדיקה לפני שנוצר משהו)
  if (o.useCredit) CR.assertCanUse(buyer, q.paymentTerms);
  // === שלב 5.3 – סוף ===
  // עלות לחבילה (בלי מע"מ) ברגע ההזמנה – לרווח (order_costs)
  const cSnaps = await db.getAll(...q.lines.map((l) => db.doc('product_costs/' + l.productId)));
  const costs = new Map(cSnaps.map((s) => [s.id, s.exists && typeof s.get('cost') === 'number' ? PR.fromShekels(s.get('cost')) : null]));
  const token = S.newToken();
  const ref = db.collection('orders').doc();
  const orderNumber = await newOrderNumber(db);
  const at = new Date(now).toISOString();
  const docs = orderDocs(q, { vatPct: settings.vatPct, installments, costs });
  const order = {
    orderNumber, customerUid: buyer.uid, customerType: buyer.kind === 'wholesale' ? 'customer_wholesale' : 'customer_private',
    contact: o.contact, status: deferred ? 'received' : 'pending_payment', hold: null, fulfillment: q.fulfillment, address: o.address, zoneId: q.zone ? q.zone.id : null,
    earliestDate: q.earliestDate, estimatedDate: null, paymentTerms: q.paymentTerms, source: o.source, accessTokenHash: S.hashToken(token),
    createdAt: at, receivedAt: deferred ? at : null, cancelReason: null,
  };
  // שוטף: מצב התשלום ומספר ימי התשלום ברגע ההזמנה – לתזכורות התשלום (runPaymentReminders). בלי סכומים (עובד קורא את orders).
  if (deferred) Object.assign(order, { paymentStatus: 'open', deferredDays: Number.isInteger(buyer.terms && buyer.terms.deferredDays) ? buyer.terms.deferredDays : null });
  if (o.createdBy) order.createdBy = o.createdBy;
  // === שלב 5.1 – התחלה === orders.discounts (החוזה) – רק כשיש הנחה. בשוטף עם קופון: usedCount נספר באותה טרנזקציה עם ההזמנה (orderWriter)
  if (q.discount) order.discounts = docs.pricing.discounts;
  // === שלב 5.1 – סוף ===
  const demo = await demoMark(db);
  Object.assign(order, demo);
  // === שלב 5.1 – התחלה ===
  // === שלב 5.3 – התחלה === עם זיכוי: אותן כתיבות, בטרנזקציה אחת עם הקריאה וההורדה של היתרה (lib/credits.js). בלי זיכוי – כמו קודם.
  const b = o.useCredit
    ? CR.orderWriter(db, { uid: buyer.uid, orderRef: ref, subtotalAg: q.subtotal, totalAg: q.total, shippingKnown: q.shipping.fee !== null, at, couponId: q.discount ? q.discount.couponId : null, useCouponTx: PROMO.useCouponTx, couponErr: (m, r) => new HttpsError('failed-precondition', m, { reason: r }) })
    : PROMO.orderWriter(db, deferred && q.discount ? q.discount.couponId : null);
  // === שלב 5.3 – סוף ===
  // === שלב 5.1 – סוף ===
  // === שלב 4.3 – התחלה === מקור ההזמנה (orders.source), ותמונת העיצוב + שורת סידור המקום (orders/{id}/attachments/design)
  if (o.origin43) order.source = o.origin43;
  if (o.design43) await OD.writeForOrder(b, ref, order, o.design43, at, demo);
  // === שלב 4.3 – סוף ===
  b.set(ref, order);
  for (const it of docs.items) b.set(subc(ref, 'order_items').doc(it.itemId), Object.assign({}, it.data, demo));
  b.set(subc(ref, 'order_pricing').doc('main'), Object.assign({}, docs.pricing, demo));
  b.set(subc(ref, 'order_costs').doc('main'), Object.assign({}, docs.costs, demo));
  b.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'status', fromStatus: null, toStatus: order.status, actorUid: o.actorUid || null, actorRole: o.actorRole, at, data: {}, visibility: deferred ? 'customer' : 'staff' }, demo));
  if (o.createdBy) {
    b.set(db.collection('audit_log').doc(), { actorUid: o.createdBy, action: 'order_create_for_customer', target: 'orders/' + ref.id, before: null, after: { customerUid: buyer.uid, orderNumber, status: order.status, total: docs.pricing.total }, at });
  }
  await b.commit();
  if (deferred) await afterReceived(db, ref.id, { ...order, id: ref.id }, false);
  // === שלב 5.3 – התחלה === הזיכוי כיסה הכול (בלי משלוח): ההזמנה "התקבלה" מיד, בלי דף תשלום. עם זיכוי – גם creditUsed ו-amountDue
  const cr53 = b.result && b.result.usedAg > 0 ? b.result : null;
  if (cr53 && cr53.received) await afterReceived(db, ref.id, { ...order, id: ref.id }, false);
  if (cr53) {
    return {
      orderId: ref.id, orderNumber, accessToken: token, status: order.status, total: docs.pricing.total, installments,
      paymentUrl: cr53.received ? null : mockPageUrl(request, ref.id, token), creditUsed: sh(cr53.usedAg), amountDue: sh(cr53.dueAg),
    };
  }
  // === שלב 5.3 – סוף ===
  return {
    orderId: ref.id, orderNumber, accessToken: token, status: order.status, total: docs.pricing.total, installments,
    paymentUrl: deferred ? null : mockPageUrl(request, ref.id, token),
  };
}

// ---- כרטיס לקוח אחרי תשלום: קיים לפי מייל, או חדש ----
async function linkCustomer(db, order) {
  if (order.customerUid) return { uid: order.customerUid, isNew: false };
  const email = order.contact.email;
  const q = await db.collection('customers').where('email', '==', email).limit(2).get();
  // הזמנה בלי כניסה עם המייל של סיטונאי: לא נרשמת בכרטיס הסיטונאי (סיטונאי נכנס רק בסיסמה – החלטת המשתמש 29.10, סעיף 14).
  // היא נשארת הזמנה פרטית רגילה, בלי כרטיס (customerUid = null), והגישה אליה רק בקישור של ההזמנה.
  if (!q.empty) return q.docs[0].get('type') === 'customer_wholesale' ? { uid: null, isNew: false } : { uid: q.docs[0].id, isNew: false };
  const auth = getAuth();
  let uid;
  try {
    uid = (await auth.createUser({ email, displayName: order.contact.name, emailVerified: false })).uid;
  } catch (e) {
    if (!(e && e.code === 'auth/email-already-exists')) throw e;
    uid = (await auth.getUserByEmail(email)).uid;
    // מייל של עובד או מנהל – לא הופכים אותו לכרטיס לקוח
    const [st, ad, cu] = await Promise.all([db.doc('staff/' + uid).get(), db.doc('admins/' + uid).get(), db.doc('customers/' + uid).get()]);
    if (st.exists || ad.exists) return { uid: null, isNew: false };
    if (cu.exists) return cu.get('type') === 'customer_wholesale' ? { uid: null, isNew: false } : { uid, isNew: false };
  }
  try {
    await db.doc('customers/' + uid).create({
      type: 'customer_private', name: order.contact.name, phone: order.contact.phone, email, addresses: order.address ? [Object.assign({ zoneId: order.zoneId }, order.address)] : [],
      createdVia: 'checkout', active: true, termsAcceptedAt: order.createdAt, ordersCount: 0, lastOrderAt: null, ...(await demoMark(db)),
    });
    return { uid, isNew: true };
  } catch (e) {
    return { uid, isNew: false }; // נוצר במקביל
  }
}

// אחרי "התקבלה": קישור ההזמנה לכרטיס, ומייל עם קישור כניסה – רק למייל שבכרטיס
async function afterReceived(db, orderId, order, viaPayment) {
  const link = await linkCustomer(db, order);
  const ref = db.doc('orders/' + orderId);
  const b = db.batch();
  if (link.uid && order.customerUid !== link.uid) b.update(ref, { customerUid: link.uid });
  if (link.uid) b.update(db.doc('customers/' + link.uid), { ordersCount: FieldValue.increment(1), lastOrderAt: nowIso() });
  // המכשיר שהזמין **לא** מתחבר לכרטיס – גם בכרטיס חדש. החיבור רק בקישור שנשלח למייל שבכרטיס (הכרעת המתאם, 29.10)
  await b.commit();
  await require('./notify').notifyNewOrder(db, order).catch(() => {}); // שלב 2.5: Push לצוות "הזמנה חדשה #1234" (פרק 6.3)
  let mailSent = false;
  if (link.uid) mailSent = (await S.createLoginLink(db, link.uid, 'order_email')).mailSent;
  // הזמנה שהצוות פתח: בשוטף – המייל "ההזמנה בוצעה" כבר נשלח (createOrderForCustomer). אחרי תשלום – מייל על הסטטוס החדש
  if (order.source === 'staff') {
    if (viaPayment) await orderStatusMail(order, 'received');
    return { customerUid: link.uid, isNew: link.isNew, mailSent, viaPayment };
  }
  await sendMail({ to: order.contact.email, kind: 'order_received', subject: `לארג' פעמי – קיבלנו את ההזמנה ${order.orderNumber}`, text: `קיבלנו את ההזמנה ${order.orderNumber}. פירוט וסטטוס – באזור האישי (הקישור במייל נפרד).` });
  return { customerUid: link.uid, isNew: link.isNew, mailSent, viaPayment };
}

// =====================================================================================
// הודעה מספק הסליקה (בדמה). msg: { provider: 'mock', event: 'authorized' | 'failed', orderId, amount /* אגורות */, providerTxId, installments, ts }
// =====================================================================================
async function handlePayment(msg) {
  // שלב 2.2: תשלום בקישור (מסגרת שפגה / נכשל) – lib/orderMoney.js
  if (msg && (msg.event === 'retry_charged' || msg.event === 'retry_failed')) return require('./orderMoney').handleRetryPayment(msg);
  const db = getFirestore();
  const settings = await loadSettings(db);
  const now = Date.now();
  if (!msg || msg.provider !== 'mock' || !['authorized', 'failed'].includes(msg.event) || typeof msg.orderId !== 'string' || !C.ID_RE.test(msg.orderId)
    || !Number.isInteger(msg.amount) || typeof msg.providerTxId !== 'string' || !/^[A-Za-z0-9_-]{8,80}$/.test(msg.providerTxId) || !Number.isInteger(msg.ts)) {
    return { code: 400, error: 'bad-message' };
  }
  if (Math.abs(now - msg.ts) > 10 * 60 * 1000) return { code: 400, error: 'stale-message' };
  const ref = db.doc('orders/' + msg.orderId);
  const payRef = db.doc(`payments/${msg.orderId}_${msg.providerTxId}`);
  const r = await db.runTransaction(async (tx) => {
    const [o, p, pay] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main')), tx.get(payRef)]);
    if (!o.exists || !p.exists) return { code: 404, error: 'no-order' };
    if (pay.exists) return { code: 200, status: o.get('status'), duplicate: true }; // אותה הודעה פעמיים – בלי שינוי
    const order = o.data();
    if (order.status !== 'pending_payment') return { code: 409, error: 'not-pending', status: order.status };
    if (isAbandoned(order, settings, now)) {
      await cancelWrites(tx, db, ref, now, order, p /* שלב 5.3 */);
      tx.set(payRef, { orderId: msg.orderId, provider: 'mock', providerTxId: msg.providerTxId, status: 'expired', authorizedAmount: null, installments: null, idempotencyKey: msg.providerTxId, attempts: [{ at: new Date(now).toISOString(), result: 'late_after_abandoned' }], createdAt: new Date(now).toISOString() });
      return { code: 409, error: 'abandoned', status: 'cancelled' };
    }
    // === שלב 5.3 – התחלה === הסכום בכרטיס = total פחות הזיכוי שנוצל (בלי זיכוי: total, כמו קודם)
    const totalAg = CR.dueAg(p.data());
    const payTotal = sh(totalAg);
    // === שלב 5.3 – סוף ===
    if (msg.amount !== totalAg) return { code: 400, error: 'amount-mismatch' };
    const at = new Date(now).toISOString();
    const base = Object.assign({ orderId: msg.orderId, provider: 'mock', providerTxId: msg.providerTxId, idempotencyKey: msg.providerTxId, createdAt: at }, order.isDemo === true ? { isDemo: true } : {});
    if (msg.event === 'failed') {
      tx.set(payRef, Object.assign(base, { status: 'failed', authorizedAmount: null, installments: null, attempts: [{ at, result: 'failed' }] }));
      tx.set(subc(ref, 'order_events').doc(), { type: 'payment', fromStatus: 'pending_payment', toStatus: 'pending_payment', actorUid: null, actorRole: 'system', at, data: { result: 'failed' }, visibility: 'manager' });
      return { code: 200, status: 'pending_payment', failed: true };
    }
    // === שלב 5.1 – התחלה ===
    // קופון: "שימוש" נספר רק כאן – בתשלום מוצלח, בטרנזקציה (ב10). אם הקופון נוצל עד הסוף בינתיים (maxUses, למשל שתי הזמנות
    // במקביל): ההזמנה לא מתקבלת – היא מבוטלת (coupon_used_up), והמסגרת משוחררת מיד אחרי הטרנזקציה. ללקוח – הודעה ברורה.
    const couponId = PROMO.couponIdOf(order.discounts);
    if (couponId && !(await PROMO.useCouponTx(tx, db, couponId))) {
      const cr53 = await CR.prepareReturn(tx, db, ref, order, p); // שלב 5.3: הזיכוי שנוצל חוזר ליתרה (קריאות – לפני הכתיבות)
      CR.writeReturn(tx, cr53, at, 'coupon_used_up'); // שלב 5.3
      tx.set(payRef, Object.assign(base, { status: 'authorized', authorizedAmount: payTotal /* שלב 5.3 */, installments: p.get('installments'), attempts: [{ at, result: 'authorized' }] }));
      tx.update(ref, { status: 'cancelled', cancelReason: 'coupon_used_up', cancelledAt: at, cancelledBy: 'system' });
      tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'status', fromStatus: 'pending_payment', toStatus: 'cancelled', actorUid: null, actorRole: 'system', at, data: { reason: 'coupon_used_up' }, visibility: 'customer' }, order.isDemo === true ? { isDemo: true } : {}));
      return { code: 409, error: 'coupon-used-up', status: 'cancelled', release: { paymentId: payRef.id, providerTxId: msg.providerTxId } };
    }
    // === שלב 5.1 – סוף ===
    tx.set(payRef, Object.assign(base, { status: 'authorized', authorizedAmount: payTotal /* שלב 5.3 */, installments: p.get('installments'), attempts: [{ at, result: 'authorized' }] }));
    tx.update(p.ref, { authorizedAmount: payTotal /* שלב 5.3 */ });
    tx.update(ref, { status: 'received', receivedAt: at });
    tx.set(subc(ref, 'order_events').doc(), { type: 'status', fromStatus: 'pending_payment', toStatus: 'received', actorUid: null, actorRole: 'system', at, data: { payment: 'authorized' }, visibility: 'customer' });
    return { code: 200, status: 'received', order };
  });
  if (r.code === 200 && r.status === 'received' && r.order) await afterReceived(db, msg.orderId, r.order, true);
  // === שלב 5.1 – התחלה === שחרור המסגרת של הזמנה שבוטלה כי הקופון נוצל עד הסוף (מפתח קבוע – שחרור אחד גם בהודעה כפולה)
  if (r.release) {
    const rel = await PM.provider.release({ idempotencyKey: `${r.release.paymentId}:coupon_used_up:release`, providerTxId: r.release.providerTxId }).catch((e) => ({ result: 'error', code: e && e.code }));
    const at2 = new Date().toISOString();
    await db.doc('payments/' + r.release.paymentId).update(rel.result === 'released' ? { status: 'released', releasedAt: at2, attempts: FieldValue.arrayUnion({ at: at2, result: 'released', by: 'coupon_used_up' }) } : { attempts: FieldValue.arrayUnion({ at: at2, result: 'release_failed', code: rel.code || rel.result || null }) }).catch(() => {});
    r.released = rel.result === 'released';
    if (!r.released) await require('./orderFlow').notifyOrderEvent(Object.assign({ id: msg.orderId }, (await db.doc('orders/' + msg.orderId).get()).data()), 'refund_incomplete', { db, at: at2 }).catch(() => {});
    delete r.release;
  }
  // === שלב 5.1 – סוף ===
  if (r.code === 200 && r.failed) await require('./securityAlerts').safeRecord(db, 'failed_payments', 'site'); // שלב 2.5: יותר מ-10 בשעה ← התראה
  delete r.order;
  delete r.failed;
  return r;
}

// מפתח החתימה של הדמה – נגזר מהסוד של השרת (index.js מעביר אותו)
async function paymentWebhook(req, res, serverSecret) {
  if (typeof serverSecret !== 'string' || serverSecret.length < 16) { res.status(503).json({ error: 'mock-secret-missing' }); return; }
  const why = PM.mockBlockedReason();
  if (PM.providerOf() !== 'mock' || why) { res.status(403).json({ error: 'mock-blocked', message: why || 'אין ספק סליקה' }); return; }
  if (req.method !== 'POST') { res.status(405).json({ error: 'method' }); return; }
  const raw = req.rawBody ? req.rawBody.toString('utf8') : '';
  if (!PM.verify(PM.mockKey(serverSecret), raw, req.get('x-mock-signature'))) { res.status(401).json({ error: 'bad-signature' }); return; }
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { res.status(400).json({ error: 'bad-json' }); return; }
  const r = await handlePayment(msg);
  res.status(r.code).json(r);
}

async function orderByToken(db, token) {
  if (typeof token !== 'string' || !S.TOKEN_RE.test(token)) return null;
  const q = await db.collection('orders').where('accessTokenHash', '==', S.hashToken(token)).limit(2).get();
  return q.size === 1 ? q.docs[0] : null;
}

// דף הסליקה בדמה. GET ?o=&t= מציג; POST (action=approve/decline) שולח הודעה חתומה דרך אותה בדיקה של paymentWebhook.
async function mockPaymentPage(req, res, serverSecret) {
  res.set('Cache-Control', 'no-store');
  if (typeof serverSecret !== 'string' || serverSecret.length < 16) { res.status(503).type('text/plain; charset=utf-8').send('חסר סוד החתימה בשרת'); return; }
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.set('X-Frame-Options', 'DENY');
  const why = PM.mockBlockedReason();
  if (PM.providerOf() !== 'mock' || why) { res.status(403).type('text/plain; charset=utf-8').send(why || 'אין ספק סליקה'); return; }
  // שלב 2.2: קישור תשלום חדש (?o=&r=) – lib/orderMoney.js
  if (req.query && req.query.r) { await require('./orderMoney').retryPaymentPage(req, res, serverSecret); return; }
  const src = req.method === 'POST' ? (req.body || {}) : (req.query || {});
  const db = getFirestore();
  const o = await orderByToken(db, src.t);
  if (!o || o.id !== src.o) { res.status(404).type('html').send(PM.pageHtml({ done: 'ההזמנה לא נמצאה' })); return; }
  const settings = await loadSettings(db);
  if (isAbandoned(o.data(), settings, Date.now())) {
    await db.runTransaction(async (tx) => { const s = await tx.get(o.ref); if (isAbandoned(s.data(), settings, Date.now())) await cancelWrites(tx, db, o.ref, Date.now(), s.data() /* שלב 5.3 */); });
    res.status(410).type('html').send(PM.pageHtml({ done: 'עבר הזמן לתשלום, וההזמנה בוטלה. אפשר להזמין שוב' })); return;
  }
  if (o.get('status') !== 'pending_payment') { res.status(200).type('html').send(PM.pageHtml({ done: 'ההזמנה כבר שולמה או בוטלה' })); return; }
  const p = await subc(o.ref, 'order_pricing').doc('main').get();
  if (req.method === 'GET') {
    res.status(200).type('html').send(PM.pageHtml({ orderId: o.id, token: src.t, orderNumber: o.get('orderNumber'), amount: sh(CR.dueAg(p.data())) /* שלב 5.3 */, installments: p.get('installments') }));
    return;
  }
  if (req.method !== 'POST' || !['approve', 'decline'].includes(src.action)) { res.status(400).type('html').send(PM.pageHtml({ done: 'בקשה לא תקינה' })); return; }
  const msg = { provider: 'mock', event: src.action === 'approve' ? 'authorized' : 'failed', orderId: o.id, amount: CR.dueAg(p.data()) /* שלב 5.3 */, installments: p.get('installments'), providerTxId: 'mock_' + crypto.randomBytes(9).toString('base64url'), ts: Date.now() };
  const raw = JSON.stringify(msg);
  // אותה בדיקת חתימה כמו בהודעה מבחוץ
  const key = PM.mockKey(serverSecret);
  if (!PM.verify(key, raw, PM.sign(key, raw))) { res.status(500).send('signature'); return; }
  const r = await handlePayment(JSON.parse(raw));
  // === שלב 5.1 – התחלה ===
  if (r.error === 'coupon-used-up') { res.status(200).type('html').send(PM.pageHtml({ done: 'הקופון כבר נוצל עד הסוף על ידי הזמנה אחרת, ולכן ההזמנה לא נקלטה. המסגרת בכרטיס שוחררה, ולא חויב כלום. אפשר להזמין שוב בלי הקופון' })); return; }
  // === שלב 5.1 – סוף ===
  const ok = r.code === 200 && r.status === 'received';
  res.status(200).type('html').send(PM.pageHtml({ done: ok ? 'התשלום אושר (דמה). נשמרה מסגרת, ושום כסף לא עבר' : (msg.event === 'failed' ? 'התשלום נדחה (דמה). אפשר לנסות שוב' : 'לא הצלחנו לאשר את התשלום') }));
}

// scheduledAlerts (פונקציה מתוזמנת, החלטת המשתמש 29.10, סעיף 12): מבטלת הזמנות שלא שולמו בזמן
// (settings/private.payments.pendingPaymentTimeoutMinutes) עם payment_abandoned. מחזירה כמה בוטלו.
async function runScheduledAlerts(now) {
  const db = getFirestore();
  const settings = await loadSettings(db);
  const t = now || Date.now();
  const cancelled = await sweepAbandoned(db, settings, t, 500);
  const reminders = await runPaymentReminders(db, settings, t);
  // שלב 2.1: נמסרה ← הושלמה, תזכורת איסוף ו-pickup_overdue (lib/orderFlow.js). טעינה מאוחרת – orderFlow טוען את הקובץ הזה.
  const flow = await require('./orderFlow').runOrderFlowAlerts(db, t);
  // שלב 2.2: אישור לקוח שלא הגיע, קישור תשלום שלא שולם, ומסגרת שעומדת לפוג (lib/orderMoney.js)
  const money = await require('./orderMoney').runMoneyAlerts(db, t);
  // שלב 2.5: הזמנה שלא נבדקה stock.alertAfterHours שעות ← Push למנהל (lib/notify.js)
  const notify = await require('./notify').runNotifyAlerts(db, t).catch(() => ({ errors: 1 }));
  return { cancelled, reminders, flow, money, notify };
}

// ---- תזכורות תשלום ללקוח בשוטף (החלטת המשתמש 29.10, "תזכורות תשלום ללקוח בשוטף") ----
// מועד התשלום: orders.paymentDueDate אם נקבע (בשלב 2 – לפי החשבונית). אחרת (הנחה): תאריך ההזמנה + ימי השוטף של הלקוח
// (deferredDays שנשמר בהזמנה; בהזמנה ישנה – מהתנאים הנוכחיים).
// הזמנים: wholesale_terms/{uid}.paymentReminders = { enabled: false } (כבוי) או { enabled: true, days: [...] }; בלי – settings/private.payments.deferredReminderDays.
// נשלח רק אם לא שולם (paymentStatus != 'paid') ואם ההזמנה לא בוטלה. כל תזכורת נשלחת פעם אחת (paymentRemindersSent).
// אם כמה מועדים עברו בלי שליחה (למשל השרת לא רץ) – נשלחת רק האחרונה, והקודמות מסומנות כאילו נשלחו.
const REMINDER_HOUR_IL = 9; // לא שולחים לפני 9:00 בבוקר (שעון ישראל) – הנחה
const REMINDER_SCAN_MAX = 5000;
function reminderPlan(order, terms, settings, now) {
  if (order.paymentTerms !== 'deferred' || order.status === 'cancelled' || order.paymentStatus === 'paid') return null;
  const pr = terms && terms.paymentReminders;
  if (pr && pr.enabled === false) return null;
  const days = pr && Array.isArray(pr.days) ? reminderDaysOr(pr.days, settings.deferredReminderDays) : settings.deferredReminderDays;
  let due = typeof order.paymentDueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(order.paymentDueDate) ? order.paymentDueDate : null;
  if (!due) {
    const dd = Number.isInteger(order.deferredDays) ? order.deferredDays : (terms && Number.isInteger(terms.deferredDays) ? terms.deferredDays : null);
    const created = Date.parse(order.createdAt || '');
    if (dd === null || !created) return null;
    due = addDays(ilDate(created), dd);
  }
  const nowIl = ilParts(now);
  if (nowIl.hour < REMINDER_HOUR_IL) return null;
  const sent = Array.isArray(order.paymentRemindersSent) ? order.paymentRemindersSent : [];
  const eligible = days.filter((d) => addDays(due, d) <= nowIl.date && !sent.includes(d));
  if (!eligible.length) return null;
  return { due, offset: eligible[eligible.length - 1], mark: eligible };
}
// הטקסט לפי מספר הימים בפועל בין היום (שעון ישראל) למועד – לא לפי ההגדרה (offset), שיכולה להיות שונה
// (למשל שוטף של יום אחד, או תזכורת שנשלחה באיחור כי השרת לא רץ).
function reminderText(orderNumber, due, today, total) {
  const d = due.split('-').reverse().join('.');
  const left = Math.round((Date.parse(due + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
  const days = (n) => (n === 1 ? 'יום אחד' : `${n} ימים`);
  const when = left > 0 ? `מועד התשלום הוא ${d} (בעוד ${days(left)})` : left === 0 ? `היום (${d}) מועד התשלום` : `עברו ${days(-left)} ממועד התשלום (${d})`;
  return `תזכורת: ${when} להזמנה ${orderNumber}${typeof total === 'number' ? `, סכום לתשלום ${total.toFixed(2)} ₪` : ''}. אם כבר שילמתם – תודה, ואפשר להתעלם מההודעה.`;
}
async function runPaymentReminders(db, settings, now) {
  let sentCount = 0; let last = null; let scanned = 0;
  const termsCache = new Map();
  const termsOf = async (uid) => {
    if (!uid) return null;
    if (!termsCache.has(uid)) { const t = await db.doc('wholesale_terms/' + uid).get(); termsCache.set(uid, t.exists ? t.data() : null); }
    return termsCache.get(uid);
  };
  while (scanned < REMINDER_SCAN_MAX) {
    let q = db.collection('orders').where('paymentTerms', '==', 'deferred').orderBy('__name__').limit(SWEEP_PAGE);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    scanned += page.size;
    last = page.docs[page.docs.length - 1];
    for (const d of page.docs) {
      const terms = await termsOf(d.get('customerUid'));
      if (!reminderPlan(d.data(), terms, settings, now)) continue;
      const res = await db.runTransaction(async (tx) => {
        const [s, p] = await Promise.all([tx.get(d.ref), tx.get(subc(d.ref, 'order_pricing').doc('main'))]);
        if (!s.exists) return null;
        const plan = reminderPlan(s.data(), terms, settings, now);
        if (!plan) return null;
        const sent = Array.isArray(s.get('paymentRemindersSent')) ? s.get('paymentRemindersSent') : [];
        const at = new Date(now).toISOString();
        tx.update(d.ref, { paymentRemindersSent: Array.from(new Set(sent.concat(plan.mark))).sort((a, b) => a - b), lastPaymentReminderAt: at });
        tx.set(subc(d.ref, 'order_events').doc(), { type: 'payment_reminder', fromStatus: s.get('status'), toStatus: s.get('status'), actorUid: null, actorRole: 'system', at, data: { dueDate: plan.due, offsetDays: plan.offset }, visibility: 'customer' });
        return { plan, order: s.data(), total: p.exists ? p.get('total') : null };
      });
      if (!res) continue;
      // רק למייל שבכרטיס הלקוח (ואם אין כרטיס – למייל שבהזמנה)
      let to = res.order.contact && res.order.contact.email;
      if (res.order.customerUid) { const c = await db.doc('customers/' + res.order.customerUid).get(); if (c.exists && c.get('email')) to = c.get('email'); }
      if (!to) continue;
      const m = await sendMail({ to, kind: 'payment_reminder', subject: `לארג' פעמי – תזכורת תשלום להזמנה ${res.order.orderNumber}`, text: reminderText(res.order.orderNumber, res.plan.due, ilDate(now), res.total) }).catch(() => ({ sent: false }));
      if (m.sent) sentCount++;
    }
    if (page.size < SWEEP_PAGE) break;
  }
  return sentCount;
}

// =====================================================================================
// getOrderByAccessToken – דף "מעקב הזמנה" מהקישור. גולש. קלט: { token }.
// פלט: סטטוס וסיכום של ההזמנה הזו בלבד – בלי כתובת מלאה ובלי פרטי קשר מלאים. לא מחבר את המכשיר לשום כרטיס.
// =====================================================================================
const maskEmail = (e) => { const [u, d] = String(e || '').split('@'); return u && d ? `${u.slice(0, 2)}…@${d}` : null; };
const maskPhone = (p) => { const t = String(p || '').replace(/\D/g, ''); return t.length >= 4 ? `…${t.slice(-3)}` : null; };
async function getOrderByAccessToken(request) {
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (k !== 'token') throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const db = getFirestore();
  let o = await orderByToken(db, input.token);
  if (!o) throw new HttpsError('not-found', 'ההזמנה לא נמצאה. בדקו את הקישור', { reason: 'no-order' });
  const settings = await loadSettings(db);
  if (isAbandoned(o.data(), settings, Date.now())) {
    await db.runTransaction(async (tx) => { const s = await tx.get(o.ref); if (isAbandoned(s.data(), settings, Date.now())) await cancelWrites(tx, db, o.ref, Date.now(), s.data() /* שלב 5.3 */); });
    o = await o.ref.get();
  }
  const [p, its] = await Promise.all([subc(o.ref, 'order_pricing').doc('main').get(), subc(o.ref, 'order_items').get()]);
  const d = o.data();
  const pricing = p.exists ? p.data() : { items: [] };
  const byItem = new Map((pricing.items || []).map((x) => [x.itemId, x]));
  return {
    orderNumber: d.orderNumber, status: d.status, cancelReason: d.cancelReason || null, createdAt: d.createdAt, fulfillment: d.fulfillment,
    zoneId: d.zoneId, earliestDate: d.earliestDate, estimatedDate: d.estimatedDate || null,
    items: its.docs.map((x) => { const pr = byItem.get(x.id) || {}; return { nameSnapshot: x.get('nameSnapshot'), colorSnapshot: x.get('colorSnapshot'), packs: x.get('packs'), unitPrice: nn(pr.unitPrice), lineTotal: nn(pr.lineTotal) }; }),
    subtotal: nn(pricing.subtotal), shippingFee: nn(pricing.shippingFee), total: nn(pricing.total), installments: nn(pricing.installments),
    contact: { name: d.contact && d.contact.name, email: maskEmail(d.contact && d.contact.email), phone: maskPhone(d.contact && d.contact.phone) },
    city: d.address ? d.address.city : null,
    // === שלב 5.1 – התחלה === שורות ההנחה (רק כשיש) – אותן רשומות כמו ב-order_pricing
    ...(Array.isArray(pricing.discounts) && pricing.discounts.length ? { discounts: pricing.discounts } : {}),
    // === שלב 5.1 – סוף ===
    // === שלב 5.3 – התחלה === "תשלום מיתרת זיכוי" (רק כשיש) והחזרה ליתרה בביטול
    ...(typeof pricing.creditUsed === 'number' && pricing.creditUsed > 0 ? { creditUsed: pricing.creditUsed, amountDue: sh(CR.dueAg(pricing)), creditReturned: nn(pricing.creditReturned) } : {}),
    // === שלב 5.3 – סוף ===
  };
}
const nn = (v) => (v === undefined ? null : v);

module.exports = {
  getCheckoutQuote, createOrder, paymentWebhook, mockPaymentPage, getOrderByAccessToken,
  placeOrder, mockPageUrl, reminderText, runScheduledAlerts, runPaymentReminders, reminderPlan, orderStatusMail, ilDate, ilParts, addDays, DEFAULT_REMINDER_DAYS, reminderDaysOr, STAFF_ORDER_PAYMENT_HOURS,
  loadSettings, buyerFromCustomer, assertCanOrder, cleanItems, cleanAddress, finishQuote, 
  handlePayment, sweepAbandoned, isAbandoned, orderDocs, IGNORED_ITEM, IGNORED_TOP,
};
