'use strict';
// שלב 2.7: בקשה למוצר שאין באתר (אפיון פרק 19 (ו), 5.2, 20.3).
//   submitProductRequest      – לקוח או גולש שולחים בקשה. הגבלת קצב: לא יותר מ-limits.productRequestsPerHour בשעה (ברירת מחדל 5).
//   addRequestedItemToOrder   – מנהל בלבד: מוסיף את המוצר שהושג להזמנה שעוד לא חויבה, ושולח אותה לאישור הלקוח
//                               (אותו מנגנון של פרק 5.3: hold = awaiting_customer_approval, והלקוח מאשר ב-customerApprove).
// עקרונות:
// 1. השרת מחשב הכול מחדש. הלקוח שולח טקסט בלבד; את המחיר קובע המנהל, והסכום נשמר ב-order_pricing בלבד (חוזה 1.3).
// 2. הגבלת הקצב נבדקת בתוך טרנזקציה: שאילתה לפי שדה אחד (בלי אינדקס מורכב) וספירה בזיכרון, כך ששתי בקשות במקביל לא עוקפות אותה.
// 3. שורה שנוספה לא מחייבת בלי אישור: הטביעה (fingerprint) של המחירים משתנה, ואישור קודם כבר לא תקף.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const { parseMoney, FieldError } = require('./money');
const PR = require('./pricing');
const S = require('./sessions');
const OF = require('./orderFlow');
const OM = require('./orderMoney');
const { demoMark } = require('./demo');

const { clock } = OF;
const iso = (ms) => new Date(ms).toISOString();
const sh = PR.toShekels;
const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
const pre = (msg, reason, extra) => new HttpsError('failed-precondition', msg, Object.assign({ reason }, extra));
const DEFAULT_PER_HOUR = 5;
const HOUR = 3600000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const PHONE_RE = /^[0-9+\-\s]{9,20}$/;

function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
const text = (v, label, min, max, required) => {
  if (v == null || v === '') { if (required) throw U.bad(`${label}: חובה למלא`, 'required'); return null; }
  if (typeof v !== 'string') throw U.bad(`${label}: צריך טקסט`, 'bad-text');
  const t = v.trim();
  if (t.length < min && required) throw U.bad(`${label}: לפחות ${min} תווים`, 'too-short');
  if (t.length > max) throw U.bad(`${label}: עד ${max} תווים`, 'too-long');
  if (/[\u0000-\u001f]/.test(t.replace(/[\n\r\t]/g, ''))) throw U.bad(`${label}: תווים לא תקינים`, 'bad-text');
  return t || null;
};

async function perHourLimit(db, tx) {
  const s = await tx.get(db.doc('settings/manager'));
  const n = s.exists ? s.get('limits.productRequestsPerHour') : null;
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? n : DEFAULT_PER_HOUR;
}

// submitProductRequest – { text, qty?, details?, link?, orderId?, contact? }. לקוח מחובר: contact לא נדרש. גולש: contact.email חובה.
async function submitProductRequest(request) {
  const input = U.safeInput(request);
  onlyKeys(input, ['text', 'qty', 'details', 'link', 'orderId', 'contact']);
  const what = text(input.text, 'מה המוצר', 2, 200, true);
  const details = text(input.details, 'פרטים', 0, 500, false);
  let link = text(input.link, 'קישור', 0, 300, false);
  if (link && !/^https?:\/\/[^\s]+$/i.test(link)) throw U.bad('קישור: צריך כתובת שמתחילה ב-http או https', 'bad-link');
  const qty = input.qty == null ? 1 : input.qty;
  if (!Number.isInteger(qty) || qty < 1 || qty > 9999) throw U.bad('כמה: מספר שלם בין 1 ל-9999', 'bad-qty');

  let customerUid = null;
  let contact = null;
  if (request.auth && request.auth.uid) {
    customerUid = (await S.requireCustomer(request)).uid;
  } else {
    const c = input.contact;
    if (!c || typeof c !== 'object' || Array.isArray(c)) throw U.bad('לאן לשלוח עדכון: חובה כתובת מייל', 'contact-required');
    onlyKeys(c, ['name', 'email', 'phone']);
    const email = text(c.email, 'מייל', 0, 254, false);
    const phone = text(c.phone, 'טלפון', 0, 20, false);
    // גולש: מייל חובה (עליו נשענת הגבלת הקצב). טלפון – לא חובה
    if (!email) throw U.bad('לאן לשלוח עדכון: חובה כתובת מייל', 'contact-required');
    if (!EMAIL_RE.test(email)) throw U.bad('כתובת המייל לא תקינה', 'bad-email');
    if (phone && !PHONE_RE.test(phone)) throw U.bad('מספר הטלפון לא תקין', 'bad-phone');
    contact = { name: text(c.name, 'שם', 0, 80, false), email: email.toLowerCase(), phone };
  }

  const db = getFirestore();
  const now = clock.now();
  const at = iso(now);
  const demo = await demoMark(db);
  return db.runTransaction(async (tx) => {
    // קישור להזמנה: רק הזמנה פתוחה של הלקוח עצמו שעוד לא חויבה (אחרת אותה תשובה כמו הזמנה שלא קיימת)
    let orderId = null;
    if (input.orderId != null) {
      if (!customerUid) throw U.bad('אפשר לקשר להזמנה רק כשמחוברים', 'order-needs-login');
      orderId = U.id(input.orderId, 'הזמנה');
    }
    const limit = await perHourLimit(db, tx);
    const q = customerUid
      ? db.collection('product_requests').where('customerUid', '==', customerUid)
      : db.collection('product_requests').where('contact.email', '==', contact.email);
    const [recent, ord] = await Promise.all([
      tx.get(q.limit(1000)),
      orderId ? tx.get(db.doc('orders/' + orderId)) : Promise.resolve(null),
    ]);
    if (orderId && (!ord.exists || ord.get('customerUid') !== customerUid || ['completed', 'cancelled', 'delivered'].includes(ord.get('status')))) {
      throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    }
    const since = now - HOUR;
    const inHour = recent.docs.filter((d) => Date.parse(d.get('createdAt') || '') > since).length;
    if (inHour >= limit) {
      throw new HttpsError('resource-exhausted', `שלחתם כבר ${limit} בקשות בשעה האחרונה. נסו שוב מאוחר יותר.`, { reason: 'rate-limited', limit });
    }
    const ref = db.collection('product_requests').doc();
    tx.set(ref, Object.assign({
      customerUid, contact, text: what, qty, details, link, photoPath: null, orderId, status: 'new', price: null, managerNote: null, notifiedAt: null, createdAt: at,
    }, demo));
    return { requestId: ref.id, status: 'new' };
  });
}

// addRequestedItemToOrder – מנהל בלבד. { requestId, orderId, unitPrice, packs? }. unitPrice בשקלים, באותו אופן של ההזמנה (כולל מע"מ ללקוח פרטי, לפני מע"מ לסיטונאי).
async function addRequestedItemToOrder(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['requestId', 'orderId', 'unitPrice', 'packs']);
  const requestId = U.id(input.requestId, 'בקשה');
  const orderId = U.id(input.orderId, 'הזמנה');
  let unit;
  try { unit = parseMoney(input.unitPrice, 'המחיר', { allowZero: false }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-amount'); throw e; }
  if (input.packs != null && (!Number.isInteger(input.packs) || input.packs < 1 || input.packs > 9999)) throw U.bad('חבילות: מספר שלם 1–9999', 'bad-packs');
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const reqRef = db.doc('product_requests/' + requestId);
  const pRef = subc(ref, 'order_pricing').doc('main');
  const now = clock.now();
  const at = iso(now);
  return db.runTransaction(async (tx) => {
    const [o, p, r, pub, pays, ms] = await Promise.all([
      tx.get(ref), tx.get(pRef), tx.get(reqRef), tx.get(db.doc('settings/public')),
      tx.get(db.collection('payments').where('orderId', '==', orderId)), OM.loadMoneySettings(db),
    ]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    if (!r.exists) throw new HttpsError('not-found', 'הבקשה לא נמצאה', { reason: 'no-request' });
    const order = Object.assign({ id: o.id }, o.data());
    const pricing = p.data();
    OF.assertNotAppManaged(order, who.role, 'add_item'); // א7
    if (r.get('orderId') && r.get('orderId') !== orderId) throw pre('הבקשה מקושרת להזמנה אחרת', 'request-linked-elsewhere');
    if (r.get('customerUid') && r.get('customerUid') !== order.customerUid) throw pre('הבקשה היא של לקוח אחר', 'request-other-customer');
    if (r.get('status') === 'added_to_order') throw pre('הבקשה כבר נוספה להזמנה', 'already-added');
    OM.assertPricingUnlocked(order, pays.docs, now);
    // "הזמנה שעוד לא חויבה" + מצב שבו הלקוח יכול לאשר (customerApprove: בדיקת מלאי)
    if (order.status !== 'stock_check') throw pre('אפשר להוסיף מוצר רק להזמנה בבדיקת מלאי (שעוד לא חויבה)', 'not-stock-check');
    if (order.hold === 'payment_retry') throw pre('ההזמנה ממתינה לתשלום בקישור', 'payment-in-progress');
    if (pays.docs.some((d) => d.get('kind') === 'charge') || pricing.chargedAt) throw pre('ההזמנה כבר חויבה. אי אפשר להוסיף לה מוצר', 'already-charged');
    if (pricing.totalOverride) throw pre('בהזמנה יש סכום ידני שנקבע על ידי המנהל. מוסיפים את המוצר דרך שינוי הסכום', 'total-override');
    const packs = input.packs || r.get('qty') || 1;
    const items = (pricing.items || []).map((x) => Object.assign({}, x));
    let newId = 'req_' + requestId.slice(0, 12); let n = 1;
    while (items.some((x) => x.itemId === newId)) newId = `req_${requestId.slice(0, 12)}_${++n}`;
    const line = { itemId: newId, productId: null, variantId: null, packs, unitPrice: sh(unit), lineTotal: sh(unit * packs), priceSource: 'requested_item', discountPercent: null, addedFromRequestId: requestId };
    items.push(line);
    const t = OM.totalsOf(pricing, items);
    if (t.ship === null) throw pre('עוד לא נקבע מחיר משלוח להזמנה', 'shipping-fee-missing');
    const total = t.subtotal + t.ship;
    const terms = pricing.pricesIncludeVat === false && order.customerUid ? await tx.get(db.doc('wholesale_terms/' + order.customerUid)) : null;
    const payments = (pub.exists && pub.get('payments')) || {};
    const maxInst = PR.maxInstallments(total, payments, terms && terms.exists ? terms.get('maxInstallmentsOverride') : null);
    const pu = {
      items, subtotal: sh(t.subtotal), subtotalExVat: t.subtotalEx === null ? null : sh(t.subtotalEx), vatAmount: t.vatAmount === null ? null : sh(t.vatAmount),
      total: sh(total), maxInstallmentsAllowed: maxInst,
    };
    if (Number.isInteger(pricing.installments) && pricing.installments > maxInst) pu.installments = maxInst;
    const after = Object.assign({}, pricing, pu);
    // בקשת אישור חדשה (כמו confirmStock כשיש שינוי): הסכום והטביעה נשמרים ב-order_pricing בלבד
    const fp = OM.fingerprintOf(after);
    pu.customerApproval = { amount: sh(total), fingerprint: fp, answer: null, method: null, confirmedBy: null, requestedAt: at, answeredAt: null };
    tx.update(pRef, pu);
    tx.set(subc(ref, 'order_items').doc(newId), Object.assign({
      productId: null, variantId: null, nameSnapshot: r.get('text'), colorSnapshot: null, packs, designId: null, stockStatus: 'ok', addedFromRequestId: requestId, checkedBy: who.uid, checkedAt: at,
    }, order.isDemo === true ? { isDemo: true } : {}));
    tx.update(ref, {
      hold: 'awaiting_customer_approval',
      customerApproval: { requestedAt: at, requestedBy: who.uid, deadline: iso(now + ms.approvalTimeoutHours * HOUR), change: 'content', answer: null, answeredAt: null, method: null, confirmedBy: null, timeoutAlertedAt: null },
    });
    tx.set(subc(ref, 'order_events').doc(), Object.assign({
      type: 'approval', action: 'approval_request', fromStatus: order.status, toStatus: order.status, actorUid: who.uid, actorRole: who.role, at,
      data: { change: 'content', addedFromRequestId: requestId, itemId: newId }, visibility: 'customer',
    }, order.isDemo === true ? { isDemo: true } : {}));
    tx.update(reqRef, { status: 'added_to_order', orderId, price: sh(unit), notifiedAt: at });
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'request_item_added', target: 'orders/' + orderId, before: { total: pricing.total, hold: order.hold || null }, after: { total: sh(total), requestId, itemId: newId }, at });
    OF.notifyOrderEvent(order, 'approval_requested', { tx, db, at });
    return { orderId, requestId, itemId: newId, total: sh(total), approvalRequested: true };
  });
}

module.exports = { submitProductRequest, addRequestedItemToOrder };
