'use strict';
// שלב 1.10א (החלטות המשתמש 29.10): פעולות של הצוות על הזמנות.
//   setOrderPricing        – שינוי מחיר בשורה (מנהל ועובד) ובסכום הכולל (מנהל בלבד), עם "שמור כמחיר קבוע ללקוח",
//                            ועם בחירה חובה אם לחשב מחדש את דמי המשלוח (recalcShipping).
//   createOrderForCustomer – הזמנה בשם לקוח סיטונאי (מנהל ועובד). החישוב בשרת, ונרשם מי יצר.
//   markDeferredPaid       – "התקבל תשלום" בהזמנה בשוטף (מנהל). עוצר את תזכורות התשלום.
//   setPaymentTerms        – שינוי תנאי התשלום של סיטונאי: כרטיס / שוטף, ימי שוטף, ותזכורות תשלום (מנהל).
//
// העיקרון: עובד לא רואה עלות או רווח בשום מצב – לא במסמכים, לא בתשובות ולא בהודעות שגיאה.
// בשינוי מחיר של עובד השרת מחזיר רק result = 'allowed' | 'warn' | 'denied', בלי מספרים.
// עובד מותר גם להעלות מחיר (החלטת המשתמש, סבב שני, סעיף 4): בהעלאה אין בדיקת רווח. בהורדה – ספי 20% ו-40%.
// אין מגבלה על מספר הניסיונות (החלטת המשתמש 29.10: "אין צורך להגביל ואין בעיה שידע, רק שלא יהיה רשום מפורש").
// כלומר: מכמה ניסיונות אפשר להסיק טווח של העלות, וזו החלטה מודעת. מה שנשמר:
//   1. העלות, הרווח ואחוז הרווח לא נמסרים לעובד במפורש – לא בתשובה, לא בהודעת שגיאה ולא במסמך שהוא קורא.
//   2. כל ניסיון נרשם ב-audit_log (רק המנהל קורא), כולל ניסיונות שנדחו.
//   3. עובד לא משנה את הסכום הכולל, ולא נוגע בהזמנה של לקוח פרטי.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireStaff, requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { FieldError, parseMoney } = require('./money');
const PR = require('./pricing');
const CO = require('./checkout');
const { cleanPaymentReminders } = require('./settings');
const { sendMail } = require('./mail');

// עד מתי מותר לשנות מחיר: לפני החיוב (פרק 5.1 – החיוב ב"יש הכול", סטטוס awaiting_packing)
const EDITABLE = ['pending_payment', 'received', 'stock_check'];
const ORDER_RANK = { allowed: 0, warn: 1, denied: 2 };

const nowIso = () => new Date().toISOString();
const sh = PR.toShekels;
const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
function cleanLines(lines) {
  if (lines == null) return [];
  if (!Array.isArray(lines) || lines.length > 100) throw U.bad('שורות: רשימה של עד 100', 'bad-lines');
  const errors = []; const seen = new Set();
  const out = lines.map((l, i) => {
    const L = `שורה ${i + 1}`;
    if (!l || typeof l !== 'object' || typeof l.itemId !== 'string' || !C.ID_RE.test(l.itemId)) { errors.push(`${L}: מזהה שורה לא תקין`); return null; }
    for (const k of Object.keys(l)) if (!['itemId', 'unitPrice'].includes(k)) errors.push(`${L}: שדה לא מוכר: ${String(k).slice(0, 40)}`);
    if (seen.has(l.itemId)) errors.push(`${L}: השורה מופיעה פעמיים`);
    seen.add(l.itemId);
    try { return { itemId: l.itemId, unit: parseMoney(l.unitPrice, `${L} – מחיר`, { allowZero: false }) }; } catch (e) {
      if (e instanceof FieldError) { errors.push(e.message); return null; } throw e;
    }
  });
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });
  return out;
}

// =====================================================================================
// setOrderPricing – מנהל או עובד פעיל.
// קלט: { orderId, lines?: [{ itemId, unitPrice }], total? /* מנהל בלבד; null = ביטול סכום ידני */, saveAsFixed?: bool,
//        recalcShipping: true | false /* חובה – בכל שינוי בוחרים אם לחשב מחדש את דמי המשלוח (החלטת המשתמש, סבב שני, סעיף 5) */ }
//   unitPrice: בהזמנה של סיטונאי – בלי מע"מ; בהזמנה של לקוח פרטי – כולל מע"מ (כמו במחירון).
// פלט לעובד: { result: 'allowed' | 'warn' | 'denied', reason?, changed, total?, shippingFee?, savedAsFixed? } – בלי עלות ובלי רווח, בשום מצב.
// פלט למנהל: אותו דבר, ועוד profit ו-profitPercent.
// =====================================================================================
async function setOrderPricing(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  if (Object.prototype.hasOwnProperty.call(input, 'shippingFee')) return setAppShipping(who, input); // החלטה 12: מחיר משלוח בלבד, הזמנה בתור האפליקציה
  for (const k of Object.keys(input)) if (!['orderId', 'lines', 'total', 'saveAsFixed', 'recalcShipping'].includes(k)) throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const orderId = U.id(input.orderId, 'הזמנה');
  const lines = cleanLines(input.lines);
  const isManager = who.role === 'manager';
  const hasTotal = Object.prototype.hasOwnProperty.call(input, 'total');
  if (hasTotal && !isManager) throw new HttpsError('permission-denied', 'רק מנהל משנה את הסכום הכולל', { reason: 'manager-only' });
  let totalAg;
  if (hasTotal) { try { totalAg = parseMoney(input.total, 'סכום כולל', { allowNull: true, allowZero: false }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'invalid-fields'); throw e; } }
  if (!lines.length && !hasTotal) throw U.bad('אין מה לשנות', 'nothing');
  if (input.saveAsFixed != null && typeof input.saveAsFixed !== 'boolean') throw U.bad('saveAsFixed: כן או לא', 'bad-input');
  // השרת לא מחליט לבד: בלי בחירה – שגיאה שמבקשת לבחור
  if (typeof input.recalcShipping !== 'boolean') throw U.bad('צריך לבחור אם לחשב מחדש את דמי המשלוח (recalcShipping: true או false)', 'recalc-shipping-required');
  const recalc = input.recalcShipping;
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const settings = await CO.loadSettings(db);

  // קריאה ראשונה (לפני מונה הניסיונות): קיום ההזמנה וההרשאה – בלי שום מידע על עלות
  const o0 = await ref.get();
  if (!o0.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
  require('./orderFlow').assertNotAppManaged(o0.data(), who.role, 'set_pricing'); // א7: הזמנה בתור האפליקציה
  const wholesaleOrder = o0.get('customerType') === 'customer_wholesale';
  if (!isManager && !wholesaleOrder) throw new HttpsError('permission-denied', 'עובד משנה מחיר רק בהזמנה של לקוח סיטונאי', { reason: 'not-wholesale-order' });
  if (!EDITABLE.includes(o0.get('status'))) throw new HttpsError('failed-precondition', 'אי אפשר לשנות מחיר אחרי החיוב או בהזמנה סגורה', { reason: 'not-editable' });
  if (input.saveAsFixed === true && !(wholesaleOrder && o0.get('customerUid'))) throw U.bad('"שמור כמחיר קבוע" – רק בהזמנה של לקוח סיטונאי', 'not-wholesale-order');

  const at = nowIso();
  const audit = (result, extra) => {
    const after = { result, lines: lines.map((l) => ({ itemId: l.itemId, unitPrice: sh(l.unit) })), recalcShipping: recalc };
    if (hasTotal) after.total = sh(totalAg);
    return db.collection('audit_log').add(Object.assign({ actorUid: who.uid, action: 'order_price_attempt', target: 'orders/' + orderId, at, before: null, after }, extra || {}));
  };

  const res = await db.runTransaction(async (tx) => {
    const [o, p, c, pays] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main')), tx.get(subc(ref, 'order_costs').doc('main')), tx.get(db.collection('payments').where('orderId', '==', orderId))]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    // שלב 2.2 (סבב 2): לא משנים מחיר כשממתינים לתשלום בקישור או באמצע חיוב / ביטול
    require('./orderMoney').assertPricingUnlocked(o.data(), pays.docs, require('./orderFlow').clock.now());
    if (!EDITABLE.includes(o.get('status'))) throw new HttpsError('failed-precondition', 'אי אפשר לשנות מחיר אחרי החיוב או בהזמנה סגורה', { reason: 'not-editable' });
    const pricing = p.data();
    const costs = c.exists ? c.data() : { items: [] };
    const items = (pricing.items || []).map((x) => Object.assign({}, x));
    const costBy = new Map((costs.items || []).map((x) => [x.itemId, x]));
    const terms = wholesaleOrder && o.get('customerUid') ? await tx.get(db.doc('wholesale_terms/' + o.get('customerUid'))) : null;
    for (const l of lines) if (!items.find((x) => x.itemId === l.itemId)) throw new HttpsError('not-found', `השורה ${l.itemId} לא נמצאה בהזמנה`, { reason: 'no-line' });
    // שלב 2.2: שורה שהוחלפה או הורדה (removed) לא מקבלת מחיר – אחרת היא הייתה חוזרת לסכום
    for (const l of lines) if (items.find((x) => x.itemId === l.itemId).removed === true) throw new HttpsError('failed-precondition', `השורה ${l.itemId} הוחלפה או הורדה`, { reason: 'line-removed' });
    const isDecrease = (l) => !isManager && l.unit < PR.fromShekels(items.find((x) => x.itemId === l.itemId).unitPrice);
    let result = 'allowed';
    const perLine = [];
    for (const l of lines) {
      const it = items.find((x) => x.itemId === l.itemId);
      let cls = 'allowed'; let why = null; let kind = 'manager';
      if (!isManager) {
        if (!isDecrease(l)) kind = 'raise'; // העלאה (או אותו מחיר): בלי ספים, ולא מגלה דבר על העלות
        else {
          kind = 'decrease';
          const costEx = PR.fromShekels(costBy.has(l.itemId) ? costBy.get(l.itemId).unitCost : null);
          cls = PR.marginClass(l.unit, costEx); // בהזמנה של סיטונאי המחיר בשורה כבר בלי מע"מ
        }
      }
      perLine.push({ itemId: l.itemId, productId: it.productId, cls, why, kind, before: it.unitPrice, after: sh(l.unit) });
      if (ORDER_RANK[cls] > ORDER_RANK[result]) result = cls;
    }
    if (result === 'denied') return { result, why: null, perLine };
    // כתיבה: מחירי השורות, הסכומים מחדש, (אם נבחר) דמי המשלוח מחדש, והרווח מחדש
    for (const l of perLine) {
      const it = items.find((x) => x.itemId === l.itemId);
      it.unitPrice = l.after; it.lineTotal = sh(PR.fromShekels(l.after) * it.packs); it.priceSource = 'manual'; it.priceSetBy = who.uid;
    }
    // === שלב 5.1 – התחלה === ההנחה מהקופה (order_pricing.discounts) נשארת קבועה גם כשמשנים מחיר שורה; לא יותר מסכום השורות. בלי הנחה: 0
    const lineSum = items.reduce((s, x) => s + PR.fromShekels(x.lineTotal), 0);
    const sum = lineSum - require('./promotions').discountAgOf(pricing, lineSum);
    // === שלב 5.1 – סוף ===
    const vat = pricing.vatPercent == null ? settings.vatPct : pricing.vatPercent;
    const incl = pricing.pricesIncludeVat !== false;
    const subtotal = incl ? sum : PR.addVat(sum, vat);
    const subtotalEx = incl ? PR.removeVat(sum, vat) : sum;
    let ship = PR.fromShekels(pricing.shippingFee) || 0;
    const upd = { items, subtotal: sh(subtotal), subtotalExVat: sh(subtotalEx), vatAmount: subtotalEx === null ? null : sh(subtotal - subtotalEx) };
    let shippingRecalculated = false;
    if (recalc) {
      // לפי אותם כללים של הקופה: אזור המשלוח מההגדרות, ותנאי המשלוח של הסיטונאי. משלוח "ידני" (אין סכום אוטומטי) – לא משתנה
      const zone = settings.zones.find((z) => z && z.id === o.get('zoneId')) || null;
      const r = PR.shippingFee(subtotal, o.get('fulfillment'), zone, terms && terms.exists ? terms.get('shippingOverride') : null);
      if (r.fee !== null) { ship = r.fee; upd.shippingFee = sh(r.fee); upd.shippingFeeSetBy = 'auto'; shippingRecalculated = true; }
    }
    let total = subtotal + ship;
    if (hasTotal) { upd.totalOverride = totalAg === null ? null : sh(totalAg); upd.totalSetBy = totalAg === null ? null : who.uid; }
    const override = hasTotal ? totalAg : PR.fromShekels(pricing.totalOverride);
    if (override) total = override;
    upd.total = sh(total);
    const maxInst = PR.maxInstallments(total, settings.payments, terms && terms.exists ? terms.get('maxInstallmentsOverride') : null);
    upd.maxInstallmentsAllowed = maxInst;
    if (Number.isInteger(pricing.installments) && pricing.installments > maxInst) upd.installments = maxInst;
    tx.update(p.ref, upd);
    // רווח: מכירה כולל מע"מ, בלי משלוח (אם יש סכום ידני – הסכום פחות המשלוח)
    const saleInc = override ? total - ship : subtotal;
    const costLines = items.map((x) => ({ lineTotal: PR.fromShekels(x.lineTotal), packs: x.packs, unitCost: PR.fromShekels(costBy.has(x.itemId) ? costBy.get(x.itemId).unitCost : null) }));
    const prof = PR.profitOf(costLines, vat, saleInc);
    if (c.exists) tx.update(c.ref, { saleTotal: sh(prof.sale), profit: prof.profit === null ? null : sh(prof.profit), profitPercent: prof.profitPercent });
    if (result === 'warn') {
      // התראה למנהל (בלי מספרים של עלות או רווח – order_internal קריא לעובד)
      const internal = subc(ref, 'order_internal').doc('main');
      tx.set(internal, { priceWarnings: perLine.filter((x) => x.cls === 'warn').map((x) => ({ itemId: x.itemId, by: who.uid, at })) }, { merge: true });
    }
    tx.set(subc(ref, 'order_events').doc(), { type: 'price_change', fromStatus: o.get('status'), toStatus: o.get('status'), actorUid: who.uid, actorRole: who.role, at, data: { itemIds: perLine.map((x) => x.itemId), totalChanged: hasTotal, warning: result === 'warn', recalcShipping: recalc, shippingRecalculated }, visibility: 'staff' });
    if (input.saveAsFixed === true) {
      for (const l of perLine) tx.set(db.doc(`wholesale_terms/${o.get('customerUid')}/prices/${l.productId}`), { price: l.after, updatedBy: who.uid });
    }
    return { result, perLine, total: sh(total), shippingFee: sh(ship), shippingRecalculated, profit: prof.profit === null ? null : sh(prof.profit), profitPercent: prof.profitPercent };
  });
  // יומן: כל ניסיון (גם "אסור"). כאן מותר לרשום את סוג הרווח – רק המנהל קורא את audit_log.
  await audit(res.result, {
    action: res.result === 'denied' ? 'order_price_attempt' : 'order_price_change',
    before: { lines: res.perLine.map((x) => ({ itemId: x.itemId, unitPrice: x.before })) },
    reason: res.why || null, marginClass: res.perLine.map((x) => ({ itemId: x.itemId, cls: x.cls, kind: x.kind })), saveAsFixed: input.saveAsFixed === true,
  });
  if (res.result === 'denied') return { result: 'denied', changed: 0 };
  const out = { result: res.result, changed: res.perLine.length, total: res.total, shippingFee: res.shippingFee, shippingRecalculated: res.shippingRecalculated, savedAsFixed: input.saveAsFixed === true };
  if (isManager) Object.assign(out, { profit: res.profit, profitPercent: res.profitPercent });
  return out;
}

// =====================================================================================
// createOrderForCustomer – מנהל או עובד פעיל מכניסים הזמנה בשם לקוח סיטונאי (החלטות המשתמש 29.10).
// קלט: { customerUid, items, fulfillment, zoneId, address?, installments?, preview? }
// preview: true ← רק הצעת מחיר (מחירים של הלקוח, בלי עלות). אחרת יוצר הזמנה:
//   שוטף – נכנסת לכרטיס בלי אישור של הלקוח ובלי תשלום, ישר "התקבלה".
//   כרטיס אשראי – "ממתינה לתשלום", וקישור לתשלום נשלח רק למייל שבכרטיס הלקוח (לא מוחזר לצוות).
//   בשני המקרים – מייל ללקוח "ההזמנה בוצעה", ואחר כך מייל על כל שינוי סטטוס (checkout.orderStatusMail).
// =====================================================================================
async function createOrderForCustomer(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['customerUid', 'items', 'fulfillment', 'zoneId', 'address', 'installments', 'preview'].includes(k)) throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const customerUid = U.id(input.customerUid, 'לקוח');
  const items = CO.cleanItems(input.items);
  const db = getFirestore();
  const c = await db.doc('customers/' + customerUid).get();
  if (!c.exists || c.get('type') !== 'customer_wholesale') throw new HttpsError('not-found', 'כרטיס סיטונאי לא נמצא', { reason: 'not-wholesale' });
  const buyer = await CO.buyerFromCustomer(db, customerUid, c);
  const preview = input.preview === true;
  if (!preview) CO.assertCanOrder(buyer);
  const address = input.fulfillment === 'delivery' ? CO.cleanAddress(input.address) : null;
  const settings = await CO.loadSettings(db);
  const contact = { name: c.get('name') || c.get('companyName') || null, phone: c.get('phone') || null, email: c.get('email') || null };
  const r = await CO.placeOrder(db, request, {
    buyer, contact, items, address, fulfillment: input.fulfillment, zoneId: input.zoneId, installments: input.installments,
    settings, source: 'staff', createdBy: who.uid, actorUid: who.uid, actorRole: who.role, preview,
  });
  if (preview) return r;
  let paymentLinkSent = false; let placedMailSent = false;
  if (contact.email) {
    const deferred = r.status === 'received';
    const placed = await sendMail({
      to: contact.email, kind: 'order_placed', subject: `לארג' פעמי – ההזמנה ${r.orderNumber} בוצעה`,
      text: deferred
        ? `ההזמנה ${r.orderNumber} בוצעה עבורכם על ידי הצוות שלנו, ונרשמה בחשבון שלכם בתנאי שוטף (בלי תשלום עכשיו). סכום: ${r.total} ₪. על כל שלב בהמשך נעדכן במייל.`
        : `ההזמנה ${r.orderNumber} בוצעה עבורכם על ידי הצוות שלנו. סכום: ${r.total} ₪. קישור לתשלום נשלח אליכם במייל נפרד. על כל שלב בהמשך נעדכן במייל.`,
    });
    placedMailSent = placed.sent === true;
    if (r.paymentUrl) {
      // שלב 2.5: orderId – אם המייל נכנס לתור של מחר, הקישור נבנה מחדש בשליחה (לא נשמר במסד)
      const m = await sendMail({ to: contact.email, kind: 'payment_link', orderId: r.orderId, subject: `לארג' פעמי – קישור לתשלום על הזמנה ${r.orderNumber}`, text: `נפתחה עבורכם הזמנה ${r.orderNumber}. לתשלום: ${r.paymentUrl}` });
      paymentLinkSent = m.sent === true;
    }
  }
  return { orderId: r.orderId, orderNumber: r.orderNumber, status: r.status, total: r.total, installments: r.installments, paymentLinkSent, placedMailSent };
}

// =====================================================================================
// markDeferredPaid – מנהל. "התקבל תשלום" בהזמנה בשוטף (פרק 6.5).
// שלב 2.4: המימוש עבר ל-lib/deferred.js – אותו קלט ואותו פלט של שלב 1 (ועוד paidAmount? בקלט, ו-invoiceId, receiptId,
// orderBlock בפלט): סימון בהזמנה ובחשבונית, קבלה (ה2), ושחרור החסימה כשהכול שולם.
// =====================================================================================
// === שלב 2.4 – התחלה ===
const markDeferredPaid = (request) => require('./deferred').markDeferredPaid(request);
// === שלב 2.4 – סוף ===

// =====================================================================================
// setPaymentTerms – מנהל. שינוי תנאי התשלום של סיטונאי (פרק 6.5, "שינוי תנאים"). חל על הזמנות חדשות.
// קלט: { customerUid, paymentTerms?: 'card' | 'deferred', deferredDays?: 1–365, paymentReminders?: null | { enabled: false } | { enabled: true, days?: [...] },
//        creditLimit?: null | ₪ (שלב 2.4: תקרת חוב פתוח בשוטף; null = בלי תקרה) }
// פלט: { customerUid, terms: { paymentTerms, deferredDays, paymentReminders, creditLimit }, changed }
// =====================================================================================
async function setPaymentTerms(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['customerUid', 'paymentTerms', 'deferredDays', 'paymentReminders', 'creditLimit'].includes(k)) throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const customerUid = U.id(input.customerUid, 'לקוח');
  const has = (k) => Object.prototype.hasOwnProperty.call(input, k);
  if (!has('paymentTerms') && !has('deferredDays') && !has('paymentReminders') && !has('creditLimit')) throw U.bad('אין מה לשנות', 'nothing');
  const errors = [];
  const upd = {};
  if (has('paymentTerms')) { if (!['card', 'deferred'].includes(input.paymentTerms)) errors.push('תנאי תשלום: card או deferred'); else upd.paymentTerms = input.paymentTerms; }
  if (has('deferredDays')) { try { upd.deferredDays = C.int(input.deferredDays, 'ימי שוטף', 1, 365, { allowNull: true }); } catch (e) { if (e instanceof FieldError) errors.push(e.message); else throw e; } }
  if (has('paymentReminders')) { try { upd.paymentReminders = cleanPaymentReminders(input.paymentReminders); } catch (e) { if (e instanceof FieldError) errors.push(e.message); else throw e; } }
  // === שלב 2.4 – התחלה === תקרת חוב פתוח (פרק 6.5). מעליה – חסימה (lib/deferred.js, recomputeAccount)
  if (has('creditLimit')) { try { const a = parseMoney(input.creditLimit, 'תקרת חוב', { allowNull: true }); upd.creditLimit = a === null ? null : PR.toShekels(a); } catch (e) { if (e instanceof FieldError) errors.push(e.message); else throw e; } }
  // === שלב 2.4 – סוף ===
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });
  const db = getFirestore();
  const ref = db.doc('wholesale_terms/' + customerUid);
  const at = nowIso();
  const res = await db.runTransaction(async (tx) => {
    const [c, t] = await Promise.all([tx.get(db.doc('customers/' + customerUid)), tx.get(ref)]);
    if (!c.exists || c.get('type') !== 'customer_wholesale' || !t.exists) throw new HttpsError('not-found', 'כרטיס סיטונאי לא נמצא', { reason: 'not-wholesale' });
    const next = Object.assign({ paymentTerms: t.get('paymentTerms') || 'card', deferredDays: t.get('deferredDays') == null ? null : t.get('deferredDays'), paymentReminders: t.get('paymentReminders') == null ? null : t.get('paymentReminders'), creditLimit: t.get('creditLimit') == null ? null : t.get('creditLimit') }, upd);
    if (next.paymentTerms === 'deferred' && next.deferredDays == null) throw U.bad('ימי שוטף: חובה בתנאי תשלום "שוטף"', 'invalid-fields');
    if (next.paymentTerms === 'card') next.deferredDays = null;
    const before = { paymentTerms: t.get('paymentTerms') || 'card', deferredDays: t.get('deferredDays') == null ? null : t.get('deferredDays'), paymentReminders: t.get('paymentReminders') == null ? null : t.get('paymentReminders'), creditLimit: t.get('creditLimit') == null ? null : t.get('creditLimit') };
    const changed = JSON.stringify(before) !== JSON.stringify(next);
    if (changed) {
      tx.update(ref, Object.assign({}, next, { setBy: who.uid, setAt: at }));
      tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'payment_terms_update', target: 'wholesale_terms/' + customerUid, before, after: next, at });
    }
    return { customerUid, terms: next, changed };
  });
  // === שלב 2.4 – התחלה === שינוי תקרה משפיע מיד על החסימה
  if (res.changed && has('creditLimit')) await require('./deferred').recomputeAccount(db, customerUid, at, who);
  // === שלב 2.4 – סוף ===
  return res;
}

// =====================================================================================
// החלטה 12 (12.12.2026): setOrderPricing({ orderId, shippingFee }) – מנהל בלבד, ורק בהזמנה שבתור האפליקציה (appOrdId), במשלוח.
// שאר setOrderPricing חסום להזמנה כזו (app-managed, א7). כאן נקבע רק מחיר המשלוח, ורק כשהוא "ידני": לא נקבע בקופה (null),
// או שנקבע כאן קודם (shippingFeeSetAt) – לפני החיוב, לפני "מוכנה", בלי סכום ידני (totalOverride), ולא כשממתינים לתשלום / חיוב / ביטול.
// נכתבים: order_pricing.shippingFee / shippingFeeSetBy / shippingFeeSetAt ו-total מחושב מחדש (totalsOf), ו-orders.appShipAt (חותמת זמן בלבד –
// אין סכומים ב-orders). הגשר באפליקציה (firebase/functions/site-ord.js siteShip) קורא את order_pricing ומעדכן את שורת המשלוח ב-ord;
// הסכום החדש חוזר ב-app_status.due, והחיוב בסיום הליקוט (appStatus.ready) כולל את המשלוח. עובד – permission-denied.
// =====================================================================================
const APP_SHIP_STATUSES = ['received', 'stock_check', 'awaiting_packing', 'packing'];
async function setAppShipping(who, input) {
  for (const k of Object.keys(input)) if (!['orderId', 'shippingFee'].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל קובע מחיר משלוח', { reason: 'manager-only' });
  const orderId = U.id(input.orderId, 'הזמנה');
  let fee;
  try { fee = parseMoney(input.shippingFee, 'מחיר משלוח', { allowZero: true }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'invalid-fields'); throw e; }
  if (!Number.isInteger(fee) || fee < 0) throw U.bad('מחיר משלוח לא תקין', 'invalid-fields');
  const OM = require('./orderMoney');
  const OF = require('./orderFlow');
  const pre = (msg, reason) => new HttpsError('failed-precondition', msg, { reason });
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const at = nowIso();
  const r = await db.runTransaction(async (tx) => {
    const [o, p, pays] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main')), tx.get(OM.paymentsOf(db, orderId))]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    if (typeof order.appOrdId !== 'string' || !order.appOrdId) throw pre('מחיר משלוח בלבד – רק בהזמנה שבתור האפליקציה. בהזמנה רגילה – שינוי מחיר רגיל', 'not-app-order');
    if (order.fulfillment !== 'delivery') throw pre('מחיר משלוח – רק בהזמנה במשלוח', 'wrong-fulfillment');
    if (!APP_SHIP_STATUSES.includes(order.status)) throw pre('אי אפשר לשנות מחיר משלוח אחרי החיוב או בהזמנה סגורה', 'not-editable');
    OM.assertPricingUnlocked(order, pays.docs, OF.clock.now());
    if (OM.chargedOf(pays.docs) > 0) throw pre('ההזמנה כבר חויבה – אי אפשר לשנות מחיר משלוח', 'already-charged');
    const pricing = p.data();
    if (PR.fromShekels(pricing.totalOverride)) throw pre('בהזמנה יש סכום ידני – אי אפשר לקבוע משלוח בנפרד', 'total-override');
    if (pricing.shippingFee != null && !pricing.shippingFeeSetAt) throw pre('מחיר המשלוח נקבע בקופה ונכלל בתשלום – אי אפשר לשנות אותו כאן', 'shipping-not-manual');
    if (pricing.shippingFee != null && PR.fromShekels(pricing.shippingFee) === fee) return { same: true, total: PR.fromShekels(pricing.total) };
    const t = OM.totalsOf(Object.assign({}, pricing, { shippingFee: sh(fee) }));
    if (!Number.isInteger(t.total) || t.total <= 0) throw pre('סכום ההזמנה לא תקין', 'bad-pricing');
    // סבב 2 (ליקוי 1): הסכום שהלקוח אישר בקופה נשמר פעם אחת (לפני המשלוח הראשון). מעליו – רק בקישור תשלום, לא באסימון (appStatus.ready)
    // סבב 3: appApprovedDue – מה שאישר לשלם בכרטיס (הסכום פחות הזיכוי שחל בקופה, לפני חוסרים ומשלוח). קבוע: חוסר לא מגדיל אותו
    const first = pricing.appApprovedTotal == null ? { appApprovedTotal: pricing.total } : {};
    if (pricing.appApprovedDue == null) first.appApprovedDue = sh(Math.max(0, (PR.fromShekels(pricing.appApprovedTotal != null ? pricing.appApprovedTotal : pricing.total) || 0) - OM.creditAppliedOf(pricing)));
    tx.update(p.ref, Object.assign({ shippingFee: sh(fee), shippingFeeSetBy: who.uid, shippingFeeSetAt: at, total: sh(t.total) }, first));
    tx.update(ref, { appShipAt: at });
    tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'price_change', fromStatus: order.status, toStatus: order.status, actorUid: who.uid, actorRole: who.role, at, data: { shippingSet: true }, visibility: 'manager' }, order.isDemo === true ? { isDemo: true } : {}));
    return { same: false, total: t.total, before: pricing.shippingFee == null ? null : pricing.shippingFee };
  });
  if (!r.same) await db.collection('audit_log').add({ actorUid: who.uid, action: 'order_app_shipping', target: 'orders/' + orderId, at, before: { shippingFee: r.before }, after: { shippingFee: sh(fee), total: sh(r.total) } });
  return { orderId, result: 'allowed', changed: !r.same, shippingFee: sh(fee), total: sh(r.total) };
}

module.exports = { setOrderPricing, createOrderForCustomer, markDeferredPaid, setPaymentTerms };
