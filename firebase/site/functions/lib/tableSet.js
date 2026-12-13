'use strict';
// שלב 3.1: מנוע "תכין לי שולחן ל-X סועדים" (פרק 4.4) ותזכורת "כדאי שיהיו בהישג יד" (פרק 19, טו; הנחה ב4).
// משמש את האתר (buildTableSet, suggestExtras), וגם את 3.6 (רשימה לעגלה), 3.7 (העוזר) ו-4.1 (מנוע הסידור).
//
// הכללים:
// 1. השרת מחשב הכול בעצמו מהמסד. מחיר, חבילות או סוג לקוח שמגיעים מהדפדפן – מתעלמים מהם.
// 2. כל סכום באגורות שלמות (lib/pricing.js). המחיר לפי סוג הקונה **כפי שהוא במסד** (כמו getCheckoutQuote).
// 3. בתשובה אין עלות, רווח, ציון רווחיות או עדיפות לעוזר. המחיר הסיטונאי מוחזר רק לסיטונאי עצמו.
//
// החישוב (פרק 4.4), לכל מוצר לפי quantity_rules/{productId}:
//   per_guest – amount יחידות לסועד:          יחידות = סועדים × amount × (100 + מרווח) ÷ 100, עיגול כלפי מעלה.
//   per_table – יחידה אחת לכל amount סועדים:  יחידות = ⌈סועדים ÷ amount⌉ × (100 + מרווח) ÷ 100, עיגול כלפי מעלה.
//   fixed     – amount יחידות, בלי קשר לסועדים: יחידות = amount × (100 + מרווח) ÷ 100, עיגול כלפי מעלה.
//   חבילות = ⌈יחידות ÷ יחידות בחבילה⌉ (roundTo: 'pack').
//   מרווח: safetyMarginPercent של הכלל. אם בכלל אין ערך (null) – settings/public.quantity.defaultMarginPercent, ואם גם הוא חסר – 0.
//   מוצר בלי כלל: חבילה אחת, והשורה מסומנת rule: null (הנחה – האפיון לא קובע).
// כל החישוב במספרים שלמים (amount נשמר עם עד 2 ספרות אחרי הנקודה, ומוכפל ב-100), כדי שלא תהיה טעות עיגול.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, relPath } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const PR = require('./pricing');
const S = require('./sessions');
const { validVatRate } = require('./money');
const { buyerFromCustomer } = require('./checkout');
// שדות שהדפדפן עלול לשלוח ושמתעלמים מהם: הרשימה שהייתה ב-checkout.js לפני שלב 5.1.
// בכוונה בלי שדות הנחה וקופון: הקופה מחשבת אותם, ו-buildTableSet דוחה אותם כשדה לא מוכר.
const IGNORED_ITEM = new Set(['price', 'unitPrice', 'pricePrivate', 'priceSource', 'lineTotal', 'total', 'subtotal', 'discountPercent', 'wholesalePrice', 'cost']);
const IGNORED_TOP = new Set(['customerType', 'type', 'role', 'isWholesale', 'prices', 'subtotal', 'total', 'shippingFee', 'maxInstallments', 'discountPercent', 'priceSource']);
const { demoMark } = require('./demo');
const VL = require('./visitorLimit'); // שלב 3.6ב

const RULE_TYPES = ['per_guest', 'per_table', 'fixed'];
const MAX_GUESTS = 1000; // הנחה – האפיון לא קובע תקרה
// ---- תקרות קשיחות (סבב 2: הפונקציות פתוחות לגולש, וכל קריאה מהמסד עולה כסף). הערכים – הנחה פתוחה ----
// בעקבותיהן מספר הקריאות מהמסד בבקשה אחת חסום. החישוב המלא ב-worstCaseReads() למטה.
const MAX_ITEMS = 50;                    // שורות בבקשה (רשימה לעגלה ב-3.6 מגבילה ל-50 שורות)
const MAX_VARIANT_SCAN = 10;             // צבעים שנקראים למוצר שנשלח בלי variantId (וגם לכל חלופה)
const MAX_ALTERNATIVES = 3;              // חלופות לכל מוצר שאזל (ב5)
const MAX_SOLDOUT_WITH_ALTERNATIVES = 3; // כמה שורות שאזלו מקבלות חיפוש חלופות. השאר: alternatives = []
const ALT_CANDIDATES = 10;               // מוצרים שנבדקים בקטגוריה לכל מוצר שאזל
const ALT_VARIANT_CHECKS = 5;            // מתוכם – לכמה לכל היותר קוראים את הצבעים
const MAX_RESERVE_PRODUCTS = 5;          // מוצרי רזרבה (suggestions.reserve.productIds)
const MAX_SUGGEST_TYPES = 5;             // סוגי כלי הגשה (suggestions.serving.types)
const SERVING_CANDIDATES = 10;           // מוצרים בשאילתה לכל סוג
const SERVING_TRIES = 3;                 // מתוכם – כמה מחושבים עד שנמצא אחד זמין
// ---- הגבלת קצב: buildTableSet ו-suggestExtras יחד, לכל מבקר (משתמש מחובר לפי uid, גולש לפי כתובת IP) ----
const DEFAULT_PER_HOUR = 60;             // settings/manager.limits.tableSetPerHour (שם חדש). ברירת מחדל – הנחה
const HOUR_MS = 3600 * 1000;
const RESERVE_NOTE = 'תמיד טוב שיהיו כמה צלחות רזרבה למקרה של אורחים נוספים';
const sh = PR.toShekels;
const nowIso = () => new Date().toISOString();
const ceilDiv = (a, b) => Math.floor((a + b - 1) / b); // a ≥ 0, b > 0, שניהם שלמים

// ---------------------------------------------------------------------------------------------
// חלק 1: חישוב טהור (בלי מסד) – נבדק בבדיקות יחידה
// ---------------------------------------------------------------------------------------------

// amount (מספר עם עד 2 ספרות אחרי הנקודה) ← מאיות שלמות. null אם לא תקין.
function amount100(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  const a = Math.round(v * 100);
  return Math.abs(v * 100 - a) > 1e-6 ? null : a;
}
const validMargin = (v) => (Number.isInteger(v) && v >= 0 && v <= 100 ? v : null);

// יחידות לפי כלל. rule: { ruleType, amount, safetyMarginPercent }. מחזיר מספר שלם ≥ 1, או null אם הכלל לא תקין.
function unitsFor(rule, guests, defaultMarginPercent) {
  if (!rule || !RULE_TYPES.includes(rule.ruleType) || !Number.isInteger(guests) || guests < 1) return null;
  const a = amount100(rule.amount);
  if (a === null) return null;
  const m = rule.safetyMarginPercent == null ? (validMargin(defaultMarginPercent) ?? 0) : validMargin(rule.safetyMarginPercent);
  if (m === null) return null;
  let units;
  if (rule.ruleType === 'per_guest') units = ceilDiv(guests * a * (100 + m), 10000);
  else if (rule.ruleType === 'per_table') units = ceilDiv(ceilDiv(guests * 100, a) * (100 + m), 100);
  else units = ceilDiv(a * (100 + m), 10000);
  return Math.max(1, units);
}

// חבילות = ⌈יחידות ÷ יחידות בחבילה⌉. יחידות בחבילה חסר או לא תקין ← 1.
function packsFor(units, unitsPerPack) {
  const per = Number.isInteger(unitsPerPack) && unitsPerPack >= 1 ? unitsPerPack : 1;
  return ceilDiv(units, per);
}

// כמות לשורה: { units, packs }. בלי כלל – חבילה אחת.
function quantityFor(rule, guests, unitsPerPack, defaultMarginPercent) {
  if (!rule) { const per = Number.isInteger(unitsPerPack) && unitsPerPack >= 1 ? unitsPerPack : 1; return { units: per, packs: 1 }; }
  const units = unitsFor(rule, guests, defaultMarginPercent);
  if (units === null) return null;
  return { units, packs: packsFor(units, unitsPerPack) };
}

// רזרבה (ב4): ⌈סועדים × אחוז ÷ 100⌉ יחידות. אחוז עם עד 2 ספרות אחרי הנקודה. null אם האחוז לא תקין.
function reserveUnits(guests, percent) {
  const p = amount100(percent);
  if (p === null || p > 10000 || !Number.isInteger(guests) || guests < 1) return null;
  return Math.max(1, ceilDiv(guests * p, 10000));
}

// סכומים, כמו בעגלה (checkout.finishQuote): סיטונאי – השורות בלי מע"מ, והמע"מ נוסף בסכום. פרטי – השורות כוללות מע"מ.
function totalsOf(sumAg, wholesale, vatPct) {
  if (wholesale) return { subtotalEx: sumAg, total: PR.addVat(sumAg, vatPct), pricesIncludeVat: false };
  return { subtotalEx: PR.removeVat(sumAg, vatPct), total: sumAg, pricesIncludeVat: true };
}

// ---- התאמת "סוג כלי הגשה" (settings/public.suggestions.serving.types) למוצר ----
// מילה בעברית מגיעה בכמה צורות (קערה / קערת / קערות). משווים "שורש" פשוט: אותיות סופיות ← רגילות,
// ובלי סיומת רבים (ות / ים) או סיומת יחיד (ה / ת). כל מילה בסוג חייבת להופיע במוצר (בשם או במילות החיפוש).
const FINAL = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const TO_FINAL = { 'כ': 'ך', 'מ': 'ם', 'נ': 'ן', 'פ': 'ף', 'צ': 'ץ' };
function stem(word) {
  let w = String(word).toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[ךםןףץ]/g, (c) => FINAL[c]);
  if (w.length > 3 && /(ות|ימ)$/.test(w)) w = w.slice(0, -2); // "ים" אחרי החלפת האות הסופית
  else if (w.length > 2 && /[הת]$/.test(w)) w = w.slice(0, -1);
  return w;
}
const words = (s) => String(s || '').toLowerCase().split(/[\s,.;:()"'\/\-–]+/).filter((w) => w.length > 1);
function productStems(p) {
  const out = new Set();
  for (const w of words(p.name)) out.add(stem(w));
  if (Array.isArray(p.keywords)) for (const k of p.keywords) if (typeof k === 'string') out.add(stem(k));
  return out;
}
function matchesType(product, type) {
  const ws = words(type).map(stem);
  if (!ws.length) return false;
  const ps = productStems(product);
  return ws.every((w) => ps.has(w));
}
// צורות המילה הראשונה, לחיפוש במסד (keywords array-contains-any)
function typeForms(type) {
  const w = words(type)[0];
  if (!w) return [];
  const s = stem(w);
  const fin = (x) => (x && TO_FINAL[x[x.length - 1]] ? x.slice(0, -1) + TO_FINAL[x[x.length - 1]] : x);
  return [...new Set([w, fin(s), s + 'ה', s + 'ת', s + 'ות', s + 'ים', s + 'יות'])].slice(0, 30);
}

// ---- בדיקת כלל כמות (saveQuantityRule) ----
function cleanRule(input) {
  const errors = [];
  for (const k of Object.keys(input)) if (!['productId', 'ruleType', 'amount', 'safetyMarginPercent', 'roundTo'].includes(k)) errors.push(`שדה לא מוכר: ${String(k).slice(0, 40)}`);
  if (typeof input.productId !== 'string' || !C.ID_RE.test(input.productId)) errors.push('מוצר: מזהה לא תקין');
  if (!RULE_TYPES.includes(input.ruleType)) errors.push('סוג כלל: לסועד (per_guest), לשולחן (per_table) או קבוע (fixed)');
  const a = amount100(input.amount);
  if (a === null || a > 100000) errors.push('כמות: מספר גדול מ-0 ועד 1,000, עם עד 2 ספרות אחרי הנקודה');
  else if (input.ruleType === 'per_table' && a % 100 !== 0) errors.push('כמות לשולחן: מספר שלם של סועדים לכל יחידה (למשל מפה אחת לכל 8 סועדים)');
  let margin = null;
  if (input.safetyMarginPercent != null) {
    margin = validMargin(input.safetyMarginPercent);
    if (margin === null) errors.push('מרווח ביטחון: מספר שלם בין 0 ל-100 (באחוזים)');
  }
  if (input.roundTo != null && input.roundTo !== 'pack') errors.push('עיגול: רק לחבילה שלמה (pack)');
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });
  return { ruleType: input.ruleType, amount: a / 100, safetyMarginPercent: margin, roundTo: 'pack' };
}

// ---------------------------------------------------------------------------------------------
// חלק 2: קריאה מהמסד
// ---------------------------------------------------------------------------------------------

// הקונה – אותה לוגיקה בדיוק כמו resolveBuyer בקופה (checkout.js): גולש, עובד, או מחובר בלי כרטיס לקוח פעיל ← מחיר פרטי.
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

async function loadSettings(db) {
  const [pub, priv] = await Promise.all([db.doc('settings/public').get(), db.doc('settings/private').get()]);
  const g = (s, p) => (s.exists ? s.get(p) : undefined);
  return {
    defaultMarginPercent: validMargin(g(pub, 'quantity.defaultMarginPercent')),
    reserve: g(pub, 'suggestions.reserve') || {},
    servingTypes: Array.isArray(g(pub, 'suggestions.serving.types')) ? g(pub, 'suggestions.serving.types').filter((t) => typeof t === 'string') : [],
    vatPct: validVatRate(g(priv, 'invoices.vatRate')),
  };
}

// השראה שמוצגת היום – אותו תנאי כמו בכללי Firestore (active, showFrom ≤ עכשיו ≤ showUntil), ובנוסף לא מוסתרת (ב5).
function inspirationShown(d, nowMs) {
  const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : (t instanceof Date ? t.getTime() : NaN));
  return d.active === true && d.hidden !== true && ms(d.showFrom) <= nowMs && nowMs <= ms(d.showUntil);
}

function cleanItemList(items) {
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_ITEMS) throw U.bad(`מוצרים: רשימה של 1 עד ${MAX_ITEMS}`, 'bad-items');
  const errors = []; const merged = new Map();
  items.forEach((it, i) => {
    const L = `שורה ${i + 1}`;
    if (!it || typeof it !== 'object' || Array.isArray(it)) { errors.push(`${L}: לא תקינה`); return; }
    for (const k of Object.keys(it)) if (!['productId', 'variantId'].includes(k) && !IGNORED_ITEM.has(k)) errors.push(`${L}: שדה לא מוכר: ${String(k).slice(0, 40)}`);
    if (typeof it.productId !== 'string' || !C.ID_RE.test(it.productId)) { errors.push(`${L}: מזהה מוצר לא תקין`); return; }
    if (it.variantId != null && !(typeof it.variantId === 'string' && C.ID_RE.test(it.variantId))) { errors.push(`${L}: מזהה צבע לא תקין`); return; }
    const key = `${it.productId}|${it.variantId || ''}`;
    if (!merged.has(key)) merged.set(key, { productId: it.productId, variantId: it.variantId || null });
  });
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-items', { errors });
  return [...merged.values()];
}

function cleanGuests(v) {
  if (!Number.isInteger(v) || v < 1 || v > MAX_GUESTS) throw U.bad(`מספר אורחים: מספר שלם בין 1 ל-${MAX_GUESTS}`, 'bad-guests');
  return v;
}

// הקלט של buildTableSet ו-suggestExtras: { guests, inspirationId } או { guests, items: [{ productId, variantId }] }
// שלב 1 – בדיקה בלי מסד (לפני הגבלת הקצב, כדי שקלט שגוי לא יעלה קריאות)
function parseRequest(input) {
  for (const k of Object.keys(input)) if (!['guests', 'inspirationId', 'items'].includes(k) && !IGNORED_TOP.has(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const guests = cleanGuests(input.guests);
  if ((input.inspirationId == null) === (input.items == null)) throw U.bad('צריך השראה (inspirationId) או רשימת מוצרים (items) – אחד מהשניים', 'bad-input');
  if (input.items != null) return { guests, items: cleanItemList(input.items), inspirationId: null };
  return { guests, items: null, inspirationId: U.id(input.inspirationId, 'השראה') };
}
// שלב 2 – המוצרים של ההשראה (קריאה אחת). parsed – התוצאה של parseRequest
async function readRequestItems(db, parsed, nowMs) {
  if (parsed.items) return parsed;
  const { guests } = parsed;
  const iid = parsed.inspirationId;
  const s = await db.doc('inspirations/' + iid).get();
  // השראה שלא קיימת, שהסתיימה או שהוסתרה – אותה תשובה, כדי לא לחשוף מה יש במסד
  if (!s.exists || !inspirationShown(s.data(), nowMs)) throw new HttpsError('not-found', 'ההשראה לא נמצאה', { reason: 'inspiration-not-found' });
  const items = Array.isArray(s.get('items')) ? s.get('items').filter((x) => x && typeof x.productId === 'string' && C.ID_RE.test(x.productId)).slice(0, MAX_ITEMS) : [];
  return { guests, items: cleanItemList(items.map((x) => ({ productId: x.productId, variantId: typeof x.variantId === 'string' ? x.variantId : null }))), inspirationId: iid };
}

// מחירי הסיטונאי למוצרים (בסיס ואישי), רק לסיטונאי
async function wholesaleMaps(db, buyer, productIds) {
  if (buyer.kind !== 'wholesale' || !productIds.length) return { base: new Map(), personal: new Map() };
  const [b, p] = await Promise.all([
    db.getAll(...productIds.map((id) => db.doc('wholesale_prices/' + id))),
    db.getAll(...productIds.map((id) => db.doc(`wholesale_terms/${buyer.uid}/prices/${id}`))),
  ]);
  return {
    base: new Map(b.filter((s) => s.exists).map((s) => [s.id, s.get('price')])),
    personal: new Map(p.filter((s) => s.exists).map((s) => [s.id, s.get('price')])),
  };
}
function priceOf(product, productId, buyer, wm, vatPct) {
  return PR.unitPrice(product, buyer.kind === 'wholesale' ? {
    wholesale: true, discountPercent: buyer.terms.discountPercent, basePrice: wm.base.get(productId), personalPrice: wm.personal.get(productId), vatPct,
  } : null);
}

// הצבע של השורה. variantId שנשלח ← הוא (או null אם לא קיים). בלי variantId ← הצבע הראשון שלא אזל (לפי המזהה),
// ואם כולם אזלו – הראשון. מוצר בלי צבעים ← { v: null }.
async function pickVariant(db, productId, variantId) {
  if (variantId) {
    const v = await db.doc(`products/${productId}/product_variants/${variantId}`).get();
    return v.exists ? { v, auto: false } : null;
  }
  const all = await db.collection(`products/${productId}/product_variants`).limit(MAX_VARIANT_SCAN).get();
  if (all.empty) return { v: null, auto: false };
  const docs = [...all.docs].sort((x, y) => (x.id < y.id ? -1 : 1));
  return { v: docs.find((d) => d.get('soldOut') !== true) || docs[0], auto: true };
}

// עד 3 חלופות למוצר שאזל (ב5): מוצרים פעילים מאותה קטגוריה ובאותו צבע, שלא אזלו. בלי מחיר ובלי עלות.
async function alternativesFor(db, productId, product, colorHex, excludeIds) {
  if (typeof product.categoryId !== 'string' || !product.categoryId) return [];
  const q = await db.collection('products').where('categoryId', '==', product.categoryId).limit(ALT_CANDIDATES).get();
  const cands = q.docs
    .filter((d) => d.id !== productId && !excludeIds.has(d.id) && d.get('active') === true && d.get('soldOutAll') !== true)
    .filter((d) => !colorHex || (Array.isArray(d.get('colorSummary')) && d.get('colorSummary').includes(colorHex)))
    .sort((x, y) => (x.get('sortOrder') ?? 1e9) - (y.get('sortOrder') ?? 1e9) || (x.id < y.id ? -1 : 1));
  const out = [];
  for (const d of cands.slice(0, ALT_VARIANT_CHECKS)) {
    if (out.length >= MAX_ALTERNATIVES) break;
    const vs = await db.collection(`products/${d.id}/product_variants`).limit(MAX_VARIANT_SCAN).get();
    let v = null;
    if (!vs.empty) {
      v = vs.docs.find((x) => x.get('soldOut') !== true && (!colorHex || x.get('colorHex') === colorHex));
      if (!v) continue;
    }
    out.push({ productId: d.id, variantId: v ? v.id : null, name: d.get('name') || null, colorName: v ? (v.get('colorName') || null) : null });
  }
  return out;
}

// הלב: שורות, חבילות ומחירים לרשימת מוצרים ולמספר אורחים. לשימוש גם ב-3.6, 3.7 ו-4.1.
// buyer – מ-resolveBuyer. settings – מ-loadSettings. מחזיר { lines, omitted, totals } באגורות (פנימי).
// opts.alternatives = false ← בלי חיפוש חלופות למוצר שאזל (רזרבה וכלי הגשה – שם מדלגים על מוצר שאזל).
async function computeTableSet(db, buyer, items, guests, settings, opts) {
  const withAlternatives = !opts || opts.alternatives !== false;
  if (items.length > MAX_ITEMS) throw U.bad(`מוצרים: עד ${MAX_ITEMS}`, 'bad-items');
  const wholesale = buyer.kind === 'wholesale';
  if (wholesale && settings.vatPct === null) throw new HttpsError('failed-precondition', 'חסר אחוז מע"מ בהגדרות (invoices.vatRate). פנו לחנות', { reason: 'no-vat' });
  const ids = [...new Set(items.map((it) => it.productId))];
  const [pSnaps, rSnaps, wm] = await Promise.all([
    db.getAll(...ids.map((id) => db.doc('products/' + id))),
    db.getAll(...ids.map((id) => db.doc('quantity_rules/' + id))),
    wholesaleMaps(db, buyer, ids),
  ]);
  const P = new Map(pSnaps.map((s) => [s.id, s]));
  const R = new Map(rSnaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
  const lines = []; let omitted = 0;
  for (const it of items) {
    const ps = P.get(it.productId);
    // מוצר שלא קיים או לא פעיל – לא מוחזר בכלל (גם לא השם שלו)
    if (!ps || !ps.exists || ps.get('active') !== true) { omitted++; continue; }
    const p = ps.data();
    const pv = await pickVariant(db, it.productId, it.variantId);
    if (!pv) { omitted++; continue; }
    const pr = priceOf(p, it.productId, buyer, wm, settings.vatPct);
    if (!pr) { omitted++; continue; }
    const rule = R.get(it.productId) || null;
    const q = quantityFor(rule, guests, p.unitsPerPack, settings.defaultMarginPercent);
    if (!q) { omitted++; continue; } // כלל פגום במסד – לא מנחשים
    const soldOut = p.soldOutAll === true || (pv.v ? pv.v.get('soldOut') === true : false);
    lines.push({
      productId: it.productId, variantId: pv.v ? pv.v.id : null, variantAuto: pv.auto,
      name: p.name || null, colorName: pv.v ? (pv.v.get('colorName') || null) : null, colorHex: pv.v ? (pv.v.get('colorHex') || null) : null,
      unitsPerPack: Number.isInteger(p.unitsPerPack) && p.unitsPerPack >= 1 ? p.unitsPerPack : 1,
      units: q.units, packs: q.packs, unit: pr.unit, lineTotal: pr.unit * q.packs, soldOut,
      rule: rule ? { ruleType: rule.ruleType, amount: rule.amount, safetyMarginPercent: rule.safetyMarginPercent == null ? null : rule.safetyMarginPercent } : null,
      _product: p,
    });
  }
  const inSet = new Set(lines.map((l) => l.productId));
  let searched = 0;
  for (const l of lines) {
    if (!l.soldOut) continue;
    l.alternatives = withAlternatives && searched < MAX_SOLDOUT_WITH_ALTERNATIVES ? await alternativesFor(db, l.productId, l._product, l.colorHex, inSet) : [];
    if (withAlternatives) searched++;
  }
  // מוצר שאזל לא נכנס לסכום (אי אפשר להזמין אותו). הוא מוצג עם חלופות (ב5)
  const sum = lines.filter((l) => !l.soldOut).reduce((s, l) => s + l.lineTotal, 0);
  return { lines, omitted, totals: totalsOf(sum, wholesale, settings.vatPct), wholesale };
}

// מה שהדפדפן מקבל – רשימה סגורה של שדות (בלי עלות, רווח, עדיפות לעוזר, ובלי שום שדה פנימי)
function lineView(l) {
  const out = {
    productId: l.productId, variantId: l.variantId, name: l.name, colorName: l.colorName,
    unitsPerPack: l.unitsPerPack, units: l.units, packs: l.packs, unitPrice: sh(l.unit), lineTotal: sh(l.lineTotal),
    soldOut: l.soldOut, rule: l.rule,
  };
  if (l.soldOut) out.alternatives = l.alternatives || [];
  return out;
}
function totalsView(t) {
  return {
    pricesIncludeVat: t.pricesIncludeVat,
    subtotalExVat: t.subtotalEx === null ? null : sh(t.subtotalEx),
    vatAmount: t.subtotalEx === null || t.total === null ? null : sh(t.total - t.subtotalEx),
    total: t.total === null ? null : sh(t.total),
  };
}

// ---- הגבלת קצב (סבב 2; שלב 3.6ב – דרך העוזר המשותף lib/visitorLimit.js) ----
// מבקר: משתמש מחובר ← uid; גולש ← כתובת ה-IP של הבקשה. נשמר רק תקציר (sha256), לא הכתובת עצמה.
// המונה: מסמך אחד למבקר באוסף ai_usage (סיכומי שימוש ועלות, רק השרת כותב, רק מנהל קורא), עם חלון של שעה
// שמתחיל בבקשה הראשונה. המונה מתעדכן בטרנזקציה, כך ששתי בקשות במקביל לא עוקפות את המגבלה.
// 3.6ב: באותה טרנזקציה גם תקרה כללית לכל האתר (limits.tableSetSitePerHour), שלא תלויה ב-IP – כי ה-IP ניתן לזיוף.
const visitorKey = VL.visitorKey;
function rateDocId(request) {
  return 'rate_table_set_' + VL.hashOf(visitorKey(request));
}
async function takeRateSlot(db, request, nowMs) {
  await VL.takeVisitorSlot(db, nowMs, {
    site: 'table_set', docId: rateDocId(request), kind: 'table_set_rate', limitKey: 'limits.tableSetPerHour', def: DEFAULT_PER_HOUR, max: 10000,
    message: () => 'ביקשתם הרבה חישובים בשעה האחרונה. נסו שוב בעוד כמה דקות',
  });
}

// מספר הקריאות המרבי מהמסד בבקשה אחת (הערכה, לפי התקרות שלמעלה; שאילתה שמחזירה 0 מסמכים נספרת כקריאה אחת).
// קבוע: הגבלת קצב 2 (הגדרות מנהל + מונה; 3.6ב: ועוד מונה התקרה הכללית = 3), זיהוי הקונה 3 (customers, wholesale_terms, settings/private
// לבדיקת תוקף המכשיר), הגדרות 2. השראה: 1. לכל מוצר: מוצר, כלל, ושני מחירי סיטונאי = 4, ועוד הצבעים.
function worstCaseReads() {
  const fixed = 3 + 3 + 2 + 1; // 3.6ב: הגבלת קצב 3 (הגדרות, מונה המבקר, מונה האתר)
  const perItem = 4 + MAX_VARIANT_SCAN;
  const alternatives = MAX_SOLDOUT_WITH_ALTERNATIVES * (ALT_CANDIDATES + ALT_VARIANT_CHECKS * MAX_VARIANT_SCAN);
  const buildCore = MAX_ITEMS * perItem + alternatives;
  const reserve = MAX_RESERVE_PRODUCTS * perItem;
  const serving = MAX_SUGGEST_TYPES * (SERVING_CANDIDATES + SERVING_TRIES * perItem);
  const suggestCore = MAX_ITEMS + reserve + serving;
  return { fixed, buildCore, suggestCore, buildTableSet: fixed + buildCore, suggestExtras: fixed + suggestCore };
}

// =============================================================================================
// buildTableSet – גולש ולקוח. קלט: { guests, inspirationId } או { guests, items: [{ productId, variantId }] }
// =============================================================================================
async function buildTableSet(request) {
  const parsed = parseRequest(U.safeInput(request));
  const db = getFirestore();
  await takeRateSlot(db, request, Date.now());
  const req = await readRequestItems(db, parsed, Date.now());
  const buyer = await resolveBuyer(db, request);
  const settings = await loadSettings(db);
  const r = await computeTableSet(db, buyer, req.items, req.guests, settings);
  return {
    guests: req.guests, inspirationId: req.inspirationId,
    lines: r.lines.map(lineView), omitted: r.omitted,
    ...totalsView(r.totals),
  };
}

// =============================================================================================
// suggestExtras – גולש ולקוח (ב4). אותו קלט. מחזיר הצעות בלבד – שום דבר לא מסומן מראש.
// =============================================================================================
async function suggestExtras(request) {
  const parsed = parseRequest(U.safeInput(request));
  const db = getFirestore();
  await takeRateSlot(db, request, Date.now());
  const req = await readRequestItems(db, parsed, Date.now());
  const buyer = await resolveBuyer(db, request);
  const settings = await loadSettings(db);
  return suggestExtrasCore(db, buyer, req, settings);
}
// הלב של suggestExtras (בלי הגבלת הקצב) – גם לבדיקת מספר הקריאות
async function suggestExtrasCore(db, buyer, req, settings) {
  const inEdit = new Set(req.items.map((it) => it.productId));
  const editSnaps = await db.getAll(...[...inEdit].map((id) => db.doc('products/' + id)));
  const editProducts = editSnaps.filter((s) => s.exists).map((s) => s.data());

  // 1. רזרבה לבנה: אחוז מהאורחים, מעוגל לחבילות
  let reserve = null;
  const rs = settings.reserve;
  const rUnits = rs.active === true ? reserveUnits(req.guests, rs.percentOfGuests) : null;
  const rIds = Array.isArray(rs.productIds) ? rs.productIds.filter((x) => typeof x === 'string' && C.ID_RE.test(x)).slice(0, MAX_RESERVE_PRODUCTS) : [];
  if (rUnits !== null && rIds.length) {
    const r = await computeTableSet(db, buyer, rIds.map((productId) => ({ productId, variantId: null })), 1, settings, { alternatives: false });
    const items = r.lines.filter((l) => !l.soldOut).map((l) => {
      const packs = packsFor(rUnits, l.unitsPerPack);
      return { productId: l.productId, variantId: l.variantId, name: l.name, colorName: l.colorName, unitsPerPack: l.unitsPerPack, units: rUnits, packs, unitPrice: sh(l.unit), lineTotal: sh(l.unit * packs) };
    });
    if (items.length) reserve = { percentOfGuests: rs.percentOfGuests, units: rUnits, note: RESERVE_NOTE, items };
  }

  // 2. כלי הגשה שאין בעריכה: לכל סוג בהגדרות – מוצר אחד פעיל שמתאים לו, אם אין בעריכה אף מוצר מהסוג
  const serving = [];
  for (const type of settings.servingTypes.slice(0, MAX_SUGGEST_TYPES)) {
    if (editProducts.some((p) => matchesType(p, type))) continue;
    const forms = typeForms(type);
    if (!forms.length) continue;
    const q = await db.collection('products').where('keywords', 'array-contains-any', forms).limit(SERVING_CANDIDATES).get();
    const cand = q.docs
      .filter((d) => !inEdit.has(d.id) && d.get('active') === true && d.get('soldOutAll') !== true && matchesType(d.data(), type))
      .sort((x, y) => (x.get('sortOrder') ?? 1e9) - (y.get('sortOrder') ?? 1e9) || (x.id < y.id ? -1 : 1));
    for (const d of cand.slice(0, SERVING_TRIES)) {
      const r = await computeTableSet(db, buyer, [{ productId: d.id, variantId: null }], req.guests, settings, { alternatives: false });
      const l = r.lines.find((x) => !x.soldOut);
      if (!l) continue;
      serving.push({ type, productId: l.productId, variantId: l.variantId, name: l.name, colorName: l.colorName, unitsPerPack: l.unitsPerPack, units: l.units, packs: l.packs, unitPrice: sh(l.unit), lineTotal: sh(l.lineTotal) });
      break;
    }
  }
  return { guests: req.guests, preselected: false, pricesIncludeVat: buyer.kind !== 'wholesale', reserve, serving };
}

// =============================================================================================
// saveQuantityRule – מנהל בלבד. קלט: { productId, ruleType, amount, safetyMarginPercent?, roundTo? }
// =============================================================================================
async function saveQuantityRule(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  const rule = cleanRule(input);
  const db = getFirestore();
  const productId = input.productId;
  const ref = db.doc('quantity_rules/' + productId);
  return db.runTransaction(async (tx) => {
    const [p, cur] = await Promise.all([tx.get(db.doc('products/' + productId)), tx.get(ref)]);
    if (!p.exists) throw U.bad('המוצר לא קיים', 'no-product');
    // סימון הדמו נשמר גם בעדכון (כלל של נתוני הדמו נשאר מסומן, כדי שאפשר יהיה למחוק אותו לפני ההשקה)
    const mark = cur.exists ? (cur.get('isDemo') === true ? { isDemo: true } : {}) : await demoMark(db, tx);
    const after = Object.assign({}, rule, { isDefault: false, changedBy: who.uid }, mark);
    tx.set(ref, after, { merge: false });
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: cur.exists ? 'quantity_rule_update' : 'quantity_rule_create', target: relPath(ref), before: cur.exists ? cur.data() : null, after, at: nowIso() });
    return { productId, created: !cur.exists, rule: { ruleType: after.ruleType, amount: after.amount, safetyMarginPercent: after.safetyMarginPercent, roundTo: after.roundTo } };
  });
}

// =============================================================================================
// saveEventType – מנהל בלבד. קלט: { eventTypeId?, name, order?, seasonal? }. בלי eventTypeId ← סוג חדש.
// =============================================================================================
async function saveEventType(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  const errors = [];
  for (const k of Object.keys(input)) if (!['eventTypeId', 'name', 'order', 'seasonal'].includes(k)) errors.push(`שדה לא מוכר: ${String(k).slice(0, 40)}`);
  const out = {};
  try { out.name = C.str(input.name, 'שם סוג האירוע', { required: true, max: 60 }); } catch (e) { errors.push(e.message); }
  try { out.order = C.int(input.order == null ? 0 : input.order, 'סדר', 0, 1000); } catch (e) { errors.push(e.message); }
  try { out.seasonal = input.seasonal == null ? false : C.bool(input.seasonal, 'עונתי'); } catch (e) { errors.push(e.message); }
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });
  const db = getFirestore();
  const ref = input.eventTypeId == null ? db.collection('event_types').doc() : db.doc('event_types/' + U.id(input.eventTypeId, 'סוג אירוע'));
  return db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (input.eventTypeId != null && !cur.exists) throw new HttpsError('not-found', 'סוג האירוע לא קיים', { reason: 'no-event-type' });
    const mark = cur.exists ? {} : await demoMark(db, tx);
    const after = Object.assign({}, cur.exists ? cur.data() : {}, out, mark);
    tx.set(ref, after);
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: cur.exists ? 'event_type_update' : 'event_type_create', target: relPath(ref), before: cur.exists ? cur.data() : null, after, at: nowIso() });
    return { eventTypeId: ref.id, created: !cur.exists };
  });
}

module.exports = {
  buildTableSet, suggestExtras, saveQuantityRule, saveEventType,
  // לשימוש שלבים אחרים (3.6, 3.7, 4.1) ולבדיקות היחידה
  computeTableSet, suggestExtrasCore, resolveBuyer, loadSettings, parseRequest, readRequestItems, lineView, totalsView,
  takeRateSlot, rateDocId, worstCaseReads, DEFAULT_PER_HOUR,
  unitsFor, packsFor, quantityFor, reserveUnits, totalsOf, cleanRule, matchesType, typeForms, stem, inspirationShown,
  RULE_TYPES, MAX_GUESTS, MAX_ITEMS,
};
