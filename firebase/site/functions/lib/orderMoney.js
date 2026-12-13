'use strict';
// שלב 2.2: חיוב, אישור לקוח, מסגרת שפגה, ביטול וזיכוי (אפיון פרקים 5.3, 5.4, 6.2; ארכיטקטורה פרק 6).
//   confirmStock          – "יש הכול" / "חייב" / "אשר והמשך" (שוטף). עובד פעיל או מנהל.
//   customerApprove       – הלקוח מאשר באתר את הסכום החדש (רק ההזמנה שלו).
//   confirmPhoneApproval  – העובד מסמן "הלקוח אישר בשיחה את הסכום X" (חובה לסמן; נרשמים מי, מתי וכמה).
//   changeLine            – תחליף או הורדה לשורה "חסר" (דרך markItem עם mark = 'substitute' / 'remove').
//   cancelOrder           – מנהל בלבד, עם סיבה. לפני חיוב: שחרור מסגרת. אחרי חיוב: זיכוי מלא וחשבונית זיכוי (ה6).
//   refundOrder           – מנהל בלבד. זיכוי מלא (בהזמנה פתוחה – יחד עם ביטול; בהזמנה שהושלמה – בלי שינוי סטטוס).
//   sendPaymentLink       – קישור תשלום חדש (שכבה 3). אוטומטי כשהחיוב נכשל, וידני למנהל (שליחה חוזרת).
//   chargeOnStockConfirmed – הממשק משלב 2.1: החיוב עצמו (מסגרת ← אסימון), באגורות.
//   runMoneyAlerts        – חלק של scheduledAlerts: אישור לקוח שלא הגיע, קישור תשלום שלא שולם, מסגרת שעומדת לפוג.
//
// עקרונות:
// 1. "הדפדפן לא סומך עליו": הסכום לחיוב מחושב מחדש בשרת מהשורות (מחיר × חבילות) + משלוח. סכום מהלקוח או מהעובד
//    משמש רק לבדיקה ("הסכום שראית שונה מהסכום הנוכחי"), אף פעם לא לחיוב.
// 2. חיוב כפול: לפני כל פנייה לספק נכתב בטרנזקציה מסמך נעילה payments/{orderId}_charge_{טביעה}. קריאה שנייה (גם במקביל)
//    רואה אותו ונעצרת. אותו מפתח (idempotencyKey) עובר לספק, כך שגם ניסיון חוזר אחרי תקלה לא מחייב פעמיים.
// 3. אישור לקוח נשמר יחד עם "טביעת אצבע" של המחירים (fingerprint). כל שינוי אחרי האישור (מחיר, שורה, משלוח) משנה את הטביעה,
//    והאישור כבר לא תקף – צריך אישור חדש.
// 4. סכומים: באגורות שלמות בחישוב; במסד בשקלים (כמו בשלב 1), ורק ב-order_pricing וב-payments – לא ב-orders, order_items,
//    order_events ו-order_internal (החוזה משלב 1.3).
// 5. ספק הסליקה: דמה בלבד (payMock.provider), שמסרב לרוץ ב-largpeami. שעון מוזרק (orderFlow.clock).

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { getFirestore, dbOf } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireStaff } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { FieldError, parseMoney } = require('./money');
const PR = require('./pricing');
const PM = require('./payMock');
const S = require('./sessions');
const OF = require('./orderFlow');
const { sendMail } = require('./mail');
const SA = () => require('./securityAlerts'); // שלב 2.5

const { clock } = OF;
const iso = (ms) => new Date(ms).toISOString();
const sh = PR.toShekels;
const ag = PR.fromShekels;
const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
const demoOf = (order) => (order && order.isDemo === true ? { isDemo: true } : {});
const pre = (msg, reason, extra) => new HttpsError('failed-precondition', msg, Object.assign({ reason }, extra));
const LOCK_STALE_MS = 10 * 60 * 1000; // נעילה "תקועה" (תקלה באמצע) – אחרי 10 דקות מותר לנסות שוב, עם אותו מפתח
const CO = () => require('./checkout'); // טעינה מאוחרת – checkout טוען את הקובץ הזה ב-runScheduledAlerts

function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
function money(v, label) {
  try { return parseMoney(v, label, { allowZero: false }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-amount'); throw e; }
}

// ---- הגדרות (פרק 8.4). מספר לא ידוע לא מומצא: תוקף המסגרת ריק = לא מחשבים פקיעה (ה7) ----
async function loadMoneySettings(db) {
  const priv = await db.doc('settings/private').get();
  const g = (p) => (priv.exists ? priv.get(p) : undefined);
  const pos = (v, max) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : null);
  const w = g('payments.authExpiryWarnPercent');
  return {
    authValidityHours: pos(g('payments.authValidityHours'), 24 * 60),
    authExpiryWarnPercent: Number.isInteger(w) && w >= 1 && w <= 99 ? w : 25,
    retryTimeoutHours: pos(g('payments.retryTimeoutHours'), 24 * 60) || 48,
    approvalTimeoutHours: pos(g('customerApproval.timeoutHours'), 24 * 60) || 24,
  };
}

// =====================================================================================
// החישוב מחדש בשרת (אגורות): שורות שלא הורדו (מחיר × חבילות) ← מע"מ לסיטונאי ← משלוח ← סכום ידני של המנהל (אם יש).
// =====================================================================================
function totalsOf(pricing, items) {
  const vat = pricing.vatPercent;
  const incl = pricing.pricesIncludeVat !== false;
  let sum = 0; let live = 0;
  for (const it of items || pricing.items || []) {
    if (it.removed === true) continue;
    const u = ag(it.unitPrice);
    if (u === null || u < 0 || !Number.isInteger(it.packs) || it.packs < 1) throw pre('שורת מחיר לא תקינה בהזמנה', 'bad-pricing');
    sum += u * it.packs; live++;
  }
  // === שלב 5.1 – התחלה === הנחת מבצע / קופון שנקבעה בקופה (order_pricing.discounts) – קבועה, ולא יותר מסכום השורות. בלי הנחה: 0
  sum -= require('./promotions').discountAgOf(pricing, sum);
  // === שלב 5.1 – סוף ===
  const subtotal = incl ? sum : PR.addVat(sum, vat);
  if (subtotal === null) throw pre('חסר אחוז מע"מ בהזמנה', 'no-vat');
  const subtotalEx = incl ? PR.removeVat(sum, vat) : sum;
  const ship = pricing.shippingFee == null ? null : ag(pricing.shippingFee);
  const override = ag(pricing.totalOverride);
  const total = override || (ship === null ? null : subtotal + ship);
  return { subtotal, subtotalEx, vatAmount: subtotalEx === null ? null : subtotal - subtotalEx, ship, total, live };
}
// הסכום לחיוב – ובדיקה שהוא שווה לסכום שנשמר (אם לא – משהו לא תקין במסד, ולא מחייבים)
function chargeTotal(pricing) {
  const t = totalsOf(pricing);
  if (t.ship === null && !ag(pricing.totalOverride)) throw pre('עוד לא נקבע מחיר משלוח להזמנה', 'shipping-fee-missing');
  if (!Number.isInteger(t.total) || t.total <= 0) throw pre('סכום ההזמנה לא תקין', 'bad-pricing');
  if (ag(pricing.total) !== t.total) throw pre('הסכום השמור לא תואם לחישוב מחדש. לא מחייבים – פנו למנהל', 'pricing-mismatch');
  return t.total;
}
// === שלב 5.3 – התחלה ===
// זיכוי (lib/credits.js): הזיכוי הוא אמצעי תשלום – total לא משתנה (גם האישורים, הטביעה וה-expectedTotal נשארים על total).
// מה שמחייבים בכרטיס = total פחות הזיכוי שחל: מה שנוצל בקופה, אבל לא יותר מסכום המוצרים (בלי משלוח) ולא יותר מ-total.
// בלי זיכוי – 0, ושום חישוב לא משתנה.
const CR = () => require('./credits');
function creditAppliedOf(pricing) {
  const used = ag(pricing.creditUsed) || 0;
  if (used <= 0) return 0;
  const t = totalsOf(pricing);
  return Math.max(0, Math.min(used, t.subtotal, Number.isInteger(t.total) ? t.total : used));
}
// סבב 2: שחרור מסגרות פתוחות של הזמנה שאין בה מה לחייב בכרטיס. מפתח קבוע לכל מסגרת – שחרור אחד גם בניסיון חוזר.
// שחרור שנכשל – רשומה ביומן ההזמנה (מנהל) והתראה, כמו בביטול.
async function releaseOpenAuths53(db, order, key, at) {
  const pays = await paymentsOf(db, order.id).get();
  for (const d of pays.docs.filter((x) => isAuthDoc(x) && x.get('status') === 'authorized')) {
    const r = await PM.provider.release({ idempotencyKey: `${key}:credit-release:${d.id}`, providerTxId: d.get('providerTxId') }).catch((e) => ({ result: 'error', code: e && e.code }));
    if (r.result === 'released') {
      await d.ref.update({ status: 'released', releasedAt: at, attempts: FieldValue.arrayUnion({ at, result: 'released', by: key + ':credit' }) });
    } else {
      await d.ref.update({ attempts: FieldValue.arrayUnion({ at, result: 'release_failed', code: r.code || r.result || null, by: key + ':credit' }) }).catch(() => {});
      await db.collection(`orders/${order.id}/order_events`).doc().set(Object.assign({ type: 'payment', action: 'refund_incomplete', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { errors: ['credit-release:' + d.id] }, visibility: 'manager' }, demoOf(order)));
      await OF.notifyOrderEvent(order, 'refund_incomplete', { db, at }).catch(() => {});
    }
  }
}
// === שלב 5.3 – סוף ===
// "טביעת אצבע" של המחירים: כל שינוי בשורה, בכמות, במחיר, במשלוח או בסכום – טביעה אחרת
function fingerprintOf(pricing) {
  const lines = (pricing.items || []).map((x) => [x.itemId, x.productId || null, x.variantId || null, x.packs, x.unitPrice, x.removed === true])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  const body = JSON.stringify({ lines, ship: pricing.shippingFee == null ? null : pricing.shippingFee, ov: pricing.totalOverride || null, total: pricing.total == null ? null : pricing.total });
  return crypto.createHash('sha256').update(body).digest('hex').slice(0, 20);
}
// האם צריך אישור לקוח לפני החיוב (פרק 5.3): תחליף / הורדה, מחיר משלוח ידני, או סכום גבוה מהמסגרת. בשוטף – לא (אין חיוב).
// הנחה: הורדת מחיר בלבד (בלי שינוי בתוכן) – בלי אישור, כי הלקוח משלם פחות ממה שאישר בקופה.
function changeOf(order, pricing, totalAg) {
  if (order.paymentTerms === 'deferred') return null;
  if ((pricing.items || []).some((x) => x.removed === true)) return 'content';
  if (pricing.shippingFeeSetBy && pricing.shippingFeeSetBy !== 'auto') return 'shipping';
  const auth = ag(pricing.authorizedAmount);
  if (auth !== null && totalAg - creditAppliedOf(pricing) /* שלב 5.3: המסגרת היא על החלק שבכרטיס */ > auth) return 'amount';
  return null;
}
function approvalValid(pricing, fp, totalAg) {
  const a = pricing.customerApproval;
  return !!(a && a.answer === 'approved' && a.fingerprint === fp && ag(a.amount) === totalAg);
}

// ---- payments של ההזמנה ----
const isAuthDoc = (d) => !d.get('kind'); // מסמך המסגרת משלב 1.5 (paymentWebhook) – בלי kind
const chargedOf = (docs) => docs.filter((d) => d.get('kind') === 'charge').reduce((s, d) => s + (ag(d.get('chargedAmount')) || 0), 0);
const fresh = (d, now) => now - Date.parse(d.get('updatedAt') || d.get('createdAt') || '') < LOCK_STALE_MS;
function latestAuth(docs) {
  return docs.filter((d) => isAuthDoc(d) && d.get('status') === 'authorized').sort((a, b) => String(b.get('createdAt')).localeCompare(String(a.get('createdAt'))))[0] || null;
}
const paymentsOf = (db, orderId) => db.collection('payments').where('orderId', '==', orderId);
// סבב 2, ליקוי 2: אין שינוי מחיר או שורה כשההזמנה ממתינה לתשלום בקישור, או כשחיוב / ביטול / זיכוי מתבצעים עכשיו
// (אחרת הלקוח משלם סכום ישן). נקרא גם מ-staffOrders.setOrderPricing.
function assertPricingUnlocked(order, payDocs, now) {
  // === שלב 2.4 – התחלה === סבב 2, ליקוי 2 (הנחה, פתוחה לאישור): בשוטף, אחרי "התקבל תשלום" – אין שינוי מחיר או שורה
  if (order && order.paymentTerms === 'deferred' && order.paymentStatus === 'paid') throw pre('ההזמנה כבר סומנה "התקבל תשלום". אי אפשר לשנות מחיר או שורה אחרי התשלום', 'deferred-paid');
  // === שלב 2.4 – סוף ===
  if (order && order.hold === 'payment_retry') throw pre('ההזמנה ממתינה לתשלום בקישור. אי אפשר לשנות מחיר או שורה עד שישולם או יבוטל', 'payment-in-progress');
  if (payDocs.some((d) => ['charge', 'cancel', 'refund'].includes(d.get('kind')) && d.get('status') === 'processing' && fresh(d, now))) {
    throw pre('חיוב או ביטול מתבצעים עכשיו בהזמנה. נסו שוב בעוד רגע', 'payment-in-progress');
  }
}

// =====================================================================================
// חשבונית: דרך הממשק של שלב 2.3 – issueInvoice(orderId, docType, opts?) ב-lib/invoices.js (האמיתי, מאז המיזוג).
// תאריך החשבונית = השעה של הפעולה (at, מהשעון המוזרק) – כך יום החיוב, יום החשבונית ויום ההכנסה (2.4) זהים.
// הבדיקות יכולות להזריק עטיפה (_setInvoiceIssuer) – למשל כישלון בהפקה. חשבונית שלא הופקה לא מבטלת את החיוב:
// נרשמת התראה למנהל (invoice_failed) ורשומה ביומן, והחיוב נשאר.
// =====================================================================================
let injectedIssuer = null;
function invoiceIssuer() {
  if (injectedIssuer) return injectedIssuer;
  try { return require('./invoices').issueInvoice; } catch (e) {
    if (e && e.code === 'MODULE_NOT_FOUND' && /['"]\.\/invoices['"]/.test(String(e.message))) return null;
    throw e;
  }
}
async function issueInvoiceSafe(db, order, docType, opts, at, skipReason) {
  const ref = db.doc('orders/' + order.id);
  let invoiceId = null; let error = null;
  try {
    if (skipReason) throw Object.assign(new Error(skipReason), { code: skipReason }); // לא מפיקים – רק מתעדים ומתריעים
    const fn = invoiceIssuer();
    if (!fn) throw Object.assign(new Error('מודול החשבוניות (שלב 2.3) עוד לא קיים בענף הזה'), { code: 'no-invoice-module' });
    const r = await fn(order.id, docType, Object.assign({ at }, opts || {}));
    invoiceId = typeof r === 'string' ? r : (r && (r.invoiceId || r.id)) || null;
    if (!invoiceId) throw Object.assign(new Error('issueInvoice לא החזיר מזהה חשבונית'), { code: 'no-invoice-id' });
    await ref.update({ invoiceIds: FieldValue.arrayUnion(invoiceId) });
  } catch (e) {
    error = (e && (e.code || e.message)) || 'invoice-failed';
    const b = db.batch();
    b.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'invoice', action: 'invoice_failed', fromStatus: order.status || null, toStatus: order.status || null, actorUid: null, actorRole: 'system', at, data: { docType, error: String(error).slice(0, 200) }, visibility: 'manager' }, demoOf(order)));
    await b.commit();
    await OF.notifyOrderEvent(order, 'invoice_failed', { db, at }).catch(() => {});
  }
  return { invoiceId, error };
}

// =====================================================================================
// chargeOnStockConfirmed – הממשק משלב 2.1 (נקרא מ-confirmStock, מחוץ לטרנזקציה, אחרי שנכתבה נעילה).
// args: { orderId, amount /* אגורות – הסכום הכולל של ההזמנה */, idempotencyKey /* = מזהה מסמך הנעילה ב-payments */, actorUid, at }
// מחזירה { status: 'charged' | 'failed' | 'expired', chargedAmount /* אגורות, סה"כ שחויב בהזמנה */, paymentId, remaining, reason }
// הסדר (פרק 5.4, ה8): 1. חיוב מתוך המסגרת (עד גובה המסגרת). 2. מה שנשאר (מסגרת פגה / נכשל / סכום גבוה מהמסגרת) – באסימון,
// אם יש. 3. אם עדיין נשאר – status != 'charged', ו-confirmStock שולח קישור תשלום (שכבה 3).
// =====================================================================================
async function chargeOnStockConfirmed(args) {
  const a = args || {};
  if (typeof a.orderId !== 'string' || !C.ID_RE.test(a.orderId) || !Number.isInteger(a.amount) || a.amount <= 0 || typeof a.idempotencyKey !== 'string' || !a.idempotencyKey.startsWith(a.orderId + '_charge_')) {
    throw new HttpsError('invalid-argument', 'חיוב: קלט לא תקין', { reason: 'bad-charge-args' });
  }
  const db = getFirestore();
  const now = clock.now();
  const at = a.at || iso(now);
  const lockRef = db.doc('payments/' + a.idempotencyKey);
  const [lock, pays, ms] = await Promise.all([lockRef.get(), paymentsOf(db, a.orderId).get(), loadMoneySettings(db)]);
  if (!lock.exists || lock.get('kind') !== 'charge' || lock.get('status') !== 'processing') throw pre('אין חיוב פתוח (נעילה) להזמנה הזו', 'no-charge-lock');
  const parts = (lock.get('parts') || []).slice();
  // ניסיון חוזר אחרי תקלה באמצע: חיוב מהמסגרת שכבר בוצע (המסגרת מסומנת capturedBy) נספר, ולא מחויב שוב
  for (const d of pays.docs) {
    if (isAuthDoc(d) && d.get('capturedBy') === lockRef.id && d.get('captureTxId') && !parts.some((x) => x.providerTxId === d.get('captureTxId'))) {
      parts.push({ method: 'capture', amount: ag(d.get('chargedAmount')) || 0, providerTxId: d.get('captureTxId'), authPaymentId: d.id, at, recovered: true });
    }
  }
  const other = chargedOf(pays.docs.filter((d) => d.id !== lockRef.id));
  const mine = () => parts.reduce((s, p) => s + p.amount, 0);
  let due = a.amount - other - mine();
  if (due < 0) throw pre('כבר חויב יותר מהסכום הנוכחי. נדרש זיכוי חלקי – פנו למנהל', 'overcharged');
  const attempts = [];
  let reason = null;
  const auth = latestAuth(pays.docs);
  // סבב 2 (החלטה 12): autoCap = הסכום הכולל שמותר לגבות אוטומטית (מסגרת + אסימון) – מה שהלקוח אישר. מעליו ← קישור תשלום (remaining)
  const capLeft = () => (Number.isInteger(a.autoCap) ? Math.max(0, a.autoCap - other - mine()) : Infinity);
  if (due > 0 && auth && capLeft() > 0) {
    const authAg = ag(auth.get('authorizedAmount')) || 0;
    const take = Math.min(due, authAg, capLeft());
    const created = Date.parse(auth.get('createdAt') || '');
    const expiresAt = ms.authValidityHours && created ? created + ms.authValidityHours * 3600000 : null;
    const r = await PM.provider.capture({ idempotencyKey: a.idempotencyKey + ':capture', providerTxId: auth.get('providerTxId'), amount: take, authorizedAmount: authAg, expiresAt, now });
    attempts.push({ at, op: 'capture', result: r.result, code: r.code || null });
    if (r.result === 'charged') {
      parts.push({ method: 'capture', amount: take, providerTxId: r.providerTxId, authPaymentId: auth.id, at });
      due -= take;
      await auth.ref.update({ status: 'charged', chargedAmount: sh(take), capturedBy: lockRef.id, captureTxId: r.providerTxId, attempts: FieldValue.arrayUnion({ at, result: 'charged', by: lockRef.id }) });
    } else {
      reason = r.result === 'expired' ? 'expired' : 'failed';
      await auth.ref.update(Object.assign({ attempts: FieldValue.arrayUnion({ at, result: r.result, code: r.code || null, by: lockRef.id }) }, r.result === 'expired' ? { status: 'expired' } : {}));
    }
  } else if (due > 0 && !auth) {
    reason = 'no-authorization';
  }
  if (due > 0) {
    // שכבה 2: אסימון כרטיס (רק אם נשמר במסמך תשלום של ההזמנה – דמה; בפועל: אם חברת הסליקה תומכת והלקוח הסכים, לא מאומת)
    const tok = pays.docs.find((d) => typeof d.get('cardToken') === 'string' && d.get('cardToken'));
    const tAmt = Math.min(due, capLeft());
    if (tok && tAmt <= 0) {
      reason = reason || 'over-approved'; // מעל מה שהלקוח אישר – לא באסימון
    } else if (tok) {
      const r = await PM.provider.chargeToken({ idempotencyKey: a.idempotencyKey + ':token', cardToken: tok.get('cardToken'), amount: tAmt });
      attempts.push({ at, op: 'token', result: r.result, code: r.code || null });
      if (r.result === 'charged') { parts.push({ method: 'token', amount: tAmt, providerTxId: r.providerTxId, at }); due -= tAmt; if (due > 0) reason = reason || 'over-approved'; } else reason = reason || 'failed';
      if (r.result !== 'charged' && reason === 'expired') reason = 'expired';
    } else if (!reason) {
      reason = 'over-limit'; // ה8: חויב עד גובה המסגרת, ואין אסימון – קישור תשלום להפרש
    }
  }
  const status = due === 0 ? 'charged' : (reason === 'expired' ? 'expired' : 'failed');
  const upd = { status, parts, chargedAmount: sh(mine()), remaining: sh(due), reason: status === 'charged' ? null : reason, updatedAt: at };
  if (attempts.length) upd.attempts = FieldValue.arrayUnion(...attempts);
  await lockRef.update(upd);
  // === שלב 2.5 – התחלה === התראות אבטחה: חיוב מעל securityAlerts.chargeAbove; כרטיס שנדחה נספר ל"יותר מ-10 בשעה"
  // סבב 2: הסכום שחויב בפעולה הזו (לא סכום ההזמנה); "נכשל" = רק כרטיס שהספק דחה (לא מסגרת פגה, לא סכום מעל המסגרת)
  if (status === 'charged') await SA().afterCharge(db, a.orderId, mine(), at);
  else if (attempts.some((x) => x.result !== 'charged' && x.result !== 'expired')) await SA().safeRecord(db, 'failed_payments', 'site');
  // === שלב 2.5 – סוף ===
  return { status, chargedAmount: other + mine(), paymentId: lockRef.id, remaining: due, reason: upd.reason };
}

// =====================================================================================
// confirmStock – עובד פעיל או מנהל, בהזמנה "בבדיקת מלאי". קלט: { orderId, expectedTotal? /* ₪ – הסכום שמוצג לעובד ליד הכפתור */ }
// מה קורה (לפי מצב ההזמנה, השרת מחליט):
//   שוטף                          ← "אשר והמשך": ממתינה לאריזה, בלי חיוב ובלי חשבונית (החשבונית במסירה, 2.4).
//   אין שינוי, או יש אישור תקף     ← חיוב (מסגרת ← אסימון) ← ממתינה לאריזה ← חשבונית מס/קבלה.
//   יש שינוי בלי אישור תקף         ← "שלח ללקוח לאישור": hold = awaiting_customer_approval, בלי חיוב.
//   החיוב לא הצליח (פגה / נכשל)   ← קישור תשלום ללקוח, hold = payment_retry.
// שורה "חסר" (בלי תחליף או הורדה) עוצרת. שורות שלא סומנו נחשבות "יש" (הלחיצה היא "יש הכול") ומסומנות ok.
// פלט: { orderId, result: 'charged' | 'confirmed_deferred' | 'approval_requested' | 'payment_retry', status, total, ... }
// =====================================================================================
async function confirmStock(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'expectedTotal']);
  const orderId = U.id(input.orderId, 'הזמנה');
  const expected = input.expectedTotal == null ? null : money(input.expectedTotal, 'הסכום שמוצג');
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const pRef = subc(ref, 'order_pricing').doc('main');
  const ms = await loadMoneySettings(db);
  const now = clock.now();
  const at = iso(now);
  const plan = await db.runTransaction(async (tx) => {
    const [o, p, its, pays] = await Promise.all([tx.get(ref), tx.get(pRef), tx.get(subc(ref, 'order_items')), tx.get(paymentsOf(db, orderId))]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    OF.checkTransition('confirm_stock', order, who.role);
    if (its.docs.some((d) => d.get('stockStatus') === 'missing')) throw pre('יש שורה שסומנה "חסר". צריך לבחור לה תחליף או להוריד אותה', 'line-missing');
    const pricing = p.data();
    const deferred = order.paymentTerms === 'deferred';
    const total = deferred ? (ag(pricing.total) || 0) : chargeTotal(pricing);
    if (expected !== null && expected !== total) throw pre(`הסכום השתנה: ${sh(total)} ₪. רעננו את המסך`, 'amount-changed', { total: sh(total) });
    if (deferred) {
      markPendingOk(tx, its, who, at);
      OF.applyTransition(tx, ref, order, 'confirm_stock', who, at, { update: { stockCheckedBy: who.uid }, data: { payment: 'deferred' } });
      return { kind: 'deferred', order, total };
    }
    if (PM.providerOf() !== 'mock') throw pre('ספק לא מחובר: התשלום באתר עוד לא זמין', 'no-payment-provider');
    const why = PM.mockBlockedReason();
    if (why) throw pre(why, 'mock-blocked');
    const fp = fingerprintOf(pricing);
    const change = changeOf(order, pricing, total);
    if (change && !approvalValid(pricing, fp, total)) {
      // "שלח ללקוח לאישור" – לא מחייבים. הסכום והטביעה נשמרים ב-order_pricing (בלי סכומים ב-orders)
      tx.update(ref, { hold: 'awaiting_customer_approval', customerApproval: {
        requestedAt: at, requestedBy: who.uid, deadline: iso(now + ms.approvalTimeoutHours * 3600000), change,
        answer: null, answeredAt: null, method: null, confirmedBy: null, timeoutAlertedAt: null,
      } });
      tx.update(p.ref, { customerApproval: { amount: sh(total), fingerprint: fp, answer: null, method: null, confirmedBy: null, requestedAt: at, answeredAt: null } });
      tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'approval', action: 'approval_request', fromStatus: order.status, toStatus: order.status, actorUid: who.uid, actorRole: who.role, at, data: { change }, visibility: 'customer' }, demoOf(order)));
      OF.notifyOrderEvent(order, 'approval_requested', { tx, db, at });
      return { kind: 'approval_requested', total, change };
    }
    const chargedAll = chargedOf(pays.docs);
    const due = total - creditAppliedOf(pricing); // שלב 5.3: החלק שבכרטיס (בלי זיכוי: total)
    if (chargedAll > due) throw pre('כבר חויב יותר מהסכום הנוכחי. נדרש זיכוי חלקי – פנו למנהל', 'overcharged');
    const key = `${orderId}_charge_${fp}`;
    if (chargedAll === due) return { kind: 'finish', key, total, due }; // כבר שולם (למשל בקישור תשלום) – רק המעבר והחשבונית
    if (pays.docs.some((d) => ['cancel', 'refund'].includes(d.get('kind')) && d.get('status') === 'processing' && fresh(d, now))) throw new HttpsError('aborted', 'ההזמנה מבוטלת או מזוכה עכשיו', { reason: 'cancel-in-progress' });
    const busy = pays.docs.find((d) => d.get('kind') === 'charge' && d.get('status') === 'processing' && fresh(d, now));
    if (busy) throw new HttpsError('aborted', 'החיוב כבר מתבצע. חכו רגע ורעננו', { reason: 'charge-in-progress' });
    const lockRef = db.doc('payments/' + key);
    const lock = pays.docs.find((d) => d.id === key);
    tx.set(lockRef, Object.assign({
      orderId, kind: 'charge', provider: 'mock', status: 'processing', idempotencyKey: key, amount: sh(due) /* שלב 5.3 */,
      chargedAmount: lock ? lock.get('chargedAmount') || 0 : 0, parts: lock ? lock.get('parts') || [] : [], fingerprint: fp,
      installments: Number.isInteger(pricing.installments) ? pricing.installments : 1, actorUid: who.uid,
      createdAt: lock ? lock.get('createdAt') : at, updatedAt: at,
    }, demoOf(order)), { merge: true });
    return { kind: 'charge', key, total, due };
  });

  if (plan.kind === 'deferred') {
    await CO().orderStatusMail(plan.order, 'awaiting_packing').catch(() => {});
    return { orderId, result: 'confirmed_deferred', status: 'awaiting_packing', total: sh(plan.total) };
  }
  if (plan.kind === 'approval_requested') return { orderId, result: 'approval_requested', status: 'stock_check', hold: 'awaiting_customer_approval', total: sh(plan.total), change: plan.change };
  if (plan.kind === 'charge') {
    let c;
    try {
      c = await chargeOnStockConfirmed({ orderId, amount: plan.due /* שלב 5.3 */, idempotencyKey: plan.key, actorUid: who.uid, at });
    } catch (e) {
      await db.doc('payments/' + plan.key).update({ status: 'failed', reason: 'provider-error', updatedAt: at }).catch(() => {});
      if (e instanceof HttpsError) throw e;
      throw new HttpsError('unavailable', 'ספק התשלום לא זמין כרגע. לא חויב כלום. נסו שוב', { reason: 'provider-error' });
    }
    if (c.status !== 'charged') {
      const r = await startPaymentRetry(db, orderId, { due: c.remaining, chargeKey: plan.key, reason: c.reason || c.status, actor: who });
      return { orderId, result: 'payment_retry', status: 'stock_check', hold: 'payment_retry', reason: c.reason || c.status, chargedAmount: sh(c.chargedAmount), remaining: sh(c.remaining), linkSent: r.sent, deadline: r.deadline || null };
    }
  }
  // המעבר: רק קריאה אחת מצליחה (טרנזקציה). רק היא מפיקה חשבונית – כך יש בדיוק חשבונית אחת.
  const order = await db.runTransaction(async (tx) => {
    const [o, p, its, pays] = await Promise.all([tx.get(ref), tx.get(pRef), tx.get(subc(ref, 'order_items')), tx.get(paymentsOf(db, orderId))]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const ord = Object.assign({ id: o.id }, o.data());
    OF.checkTransition('confirm_stock', ord, who.role);
    const total = chargeTotal(p.data());
    const charged = chargedOf(pays.docs);
    // === שלב 5.3 – התחלה === החלק שבכרטיס; אם הזיכוי שנוצל גדול מסכום המוצרים עכשיו – ההפרש חוזר ליתרה (הקריאות לפני הכתיבות)
    const applied53 = creditAppliedOf(p.data());
    const cr53 = applied53 < (ag(p.get('creditUsed')) || 0) ? await CR().prepareReturn(tx, db, ref, ord, p) : null;
    if (charged !== total - applied53) throw pre('הסכום השתנה בזמן החיוב. נסו שוב', 'amount-changed');
    // === שלב 5.3 – סוף ===
    markPendingOk(tx, its, who, at);
    OF.applyTransition(tx, ref, ord, 'confirm_stock', who, at, { update: { stockCheckedBy: who.uid }, data: { payment: 'charged' } });
    tx.update(p.ref, { chargedAmount: sh(charged), chargedAt: at });
    CR().writeExcess(tx, cr53, applied53, at); // שלב 5.3
    return ord;
  });
  // === שלב 5.3 – התחלה === סבב 2: כל הסכום שולם מיתרת זיכוי (due = 0, למשל אחרי שהמשלוח ירד ל-0 או totalOverride) – אין מה לחייב,
  // ולכן מסגרת שנשארה פתוחה בכרטיס משתחררת עכשיו (ולא נשארת "תפוסה" עד שתפוג)
  if (plan.due === 0) await releaseOpenAuths53(db, Object.assign({}, order, { status: 'awaiting_packing' }), plan.key, at);
  // === שלב 5.3 – סוף ===
  const inv = await issueInvoiceSafe(db, Object.assign({}, order, { status: 'awaiting_packing' }), 'tax_invoice_receipt', { idempotencyKey: plan.key + ':invoice' }, at);
  await db.doc('payments/' + plan.key).update(inv.invoiceId ? { invoiceId: inv.invoiceId } : { invoiceError: String(inv.error).slice(0, 200) }).catch(() => {});
  await CO().orderStatusMail(order, 'awaiting_packing').catch(() => {});
  return { orderId, result: 'charged', status: 'awaiting_packing', total: sh(plan.total), chargedAmount: sh(plan.due) /* שלב 5.3 */, invoiceId: inv.invoiceId, invoiceError: inv.error };
}
function markPendingOk(tx, its, who, at) {
  for (const d of its.docs) if ((d.get('stockStatus') || 'pending') === 'pending') tx.update(d.ref, { stockStatus: 'ok', checkedBy: who.uid, checkedAt: at });
}

// =====================================================================================
// אישור הלקוח לשינוי (פרק 5.3)
// customerApprove – לקוח מחובר (רק ההזמנה שלו), או בעל קישור ההזמנה (accessToken, ללקוח בלי כרטיס).
//   קלט: { orderId, amount /* ₪ – הסכום שהלקוח ראה ואישר */, accessToken? }
// confirmPhoneApproval – עובד פעיל או מנהל. קלט: { orderId, confirmed: true /* "הלקוח אישר בשיחה את הסכום X" – חובה */, amount }
// בשניהם: הסכום חייב להיות בדיוק הסכום הנוכחי שהשרת חישב, וההזמנה לא השתנתה מאז הבקשה. אחרי האישור – העובד לוחץ "חייב" (confirmStock).
// =====================================================================================
async function customerApprove(request) {
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'amount', 'accessToken']);
  const orderId = U.id(input.orderId, 'הזמנה');
  const amount = money(input.amount, 'הסכום שאושר');
  let actor;
  if (input.accessToken != null) {
    if (typeof input.accessToken !== 'string' || !S.TOKEN_RE.test(input.accessToken)) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    actor = { uid: null, tokenHash: S.hashToken(input.accessToken) };
  } else {
    const c = await S.requireCustomer(request);
    actor = { uid: c.uid };
  }
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const at = iso(clock.now());
  return db.runTransaction(async (tx) => {
    const [o, p] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main'))]);
    // הזמנה של מישהו אחר – אותה תשובה כמו הזמנה שלא קיימת (לא מגלים שהיא קיימת)
    const mine = o.exists && (actor.uid ? o.get('customerUid') === actor.uid : safeEqHex(o.get('accessTokenHash'), actor.tokenHash));
    if (!mine || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    if (order.status !== 'stock_check' || order.hold !== 'awaiting_customer_approval') throw pre('אין בהזמנה הזו שינוי שממתין לאישור', 'not-awaiting-approval');
    const pricing = p.data();
    const total = chargeTotal(pricing);
    const req = pricing.customerApproval || {};
    if (req.fingerprint !== fingerprintOf(pricing) || ag(req.amount) !== total) throw pre('ההזמנה השתנתה מאז שנשלחה לאישור. נשלח אליכם סכום מעודכן', 'approval-outdated');
    if (amount !== total) throw pre(`הסכום לאישור הוא ${sh(total)} ₪`, 'amount-changed', { total: sh(total) });
    writeApproval(tx, ref, p.ref, order, pricing, { method: 'site', confirmedBy: actor.uid || 'access_token', at, actorRole: 'customer', actorUid: actor.uid });
    return { orderId, approved: true, method: 'site', amount: sh(total) };
  });
}

async function confirmPhoneApproval(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'confirmed', 'amount']);
  const orderId = U.id(input.orderId, 'הזמנה');
  if (input.confirmed !== true) throw U.bad('חובה לסמן: "הלקוח אישר בשיחה את הסכום"', 'phone-confirmation-required');
  const amount = money(input.amount, 'הסכום שהלקוח אישר בשיחה');
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const at = iso(clock.now());
  return db.runTransaction(async (tx) => {
    const [o, p] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main'))]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    OF.assertNotAppManaged(order, who.role, 'phone_approval'); // א7
    if (order.status !== 'stock_check' || ![null, undefined, 'awaiting_customer_approval'].includes(order.hold)) throw pre('אישור בטלפון – רק בהזמנה בבדיקת מלאי עם שינוי', 'not-awaiting-approval');
    const pricing = p.data();
    const total = chargeTotal(pricing);
    if (!changeOf(order, pricing, total)) throw pre('אין בהזמנה שינוי שדורש אישור. אפשר ללחוץ "יש הכול"', 'no-change');
    if (amount !== total) throw pre(`הסכום הנוכחי הוא ${sh(total)} ₪. צריך שהלקוח יאשר את הסכום הזה`, 'amount-changed', { total: sh(total) });
    writeApproval(tx, ref, p.ref, order, pricing, { method: 'phone', confirmedBy: who.uid, at, actorRole: who.role, actorUid: who.uid, requestedBy: who.uid });
    tx.set(dbOf(ref).collection('audit_log').doc(), { actorUid: who.uid, action: 'phone_approval', target: 'orders/' + orderId, before: { hold: order.hold || null }, after: { amount: sh(total), method: 'phone' }, at });
    return { orderId, approved: true, method: 'phone', amount: sh(total), confirmedBy: who.uid, at };
  });
}
function writeApproval(tx, ref, pRef, order, pricing, a) {
  const prev = order.customerApproval || {};
  tx.update(ref, { hold: null, customerApproval: {
    requestedAt: prev.requestedAt || a.at, requestedBy: prev.requestedBy || a.requestedBy || null, deadline: prev.deadline || null, change: prev.change || changeOf(order, pricing, ag(pricing.total)),
    answer: 'approved', answeredAt: a.at, method: a.method, confirmedBy: a.confirmedBy, timeoutAlertedAt: prev.timeoutAlertedAt || null,
  } });
  tx.update(pRef, { customerApproval: { amount: pricing.total, fingerprint: fingerprintOf(pricing), answer: 'approved', method: a.method, confirmedBy: a.confirmedBy, requestedAt: (pricing.customerApproval && pricing.customerApproval.requestedAt) || a.at, answeredAt: a.at } });
  tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'approval', action: 'approval_' + a.method, fromStatus: order.status, toStatus: order.status, actorUid: a.actorUid || null, actorRole: a.actorRole, at: a.at, data: { method: a.method }, visibility: 'customer' }, demoOf(order)));
  OF.notifyOrderEvent(order, 'approval_recorded', { tx, db: dbOf(ref), at: a.at });
}
function safeEqHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length || !/^[0-9a-f]+$/.test(a + b)) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
}

// =====================================================================================
// changeLine – דרך markItem: { orderId, itemId, mark: 'substitute', productId, variantId?, packs? } או { orderId, itemId, mark: 'remove' }.
// רק לשורה "חסר", בבדיקת מלאי. תחליף = שורה חדשה (substituteForItemId), והשורה המקורית "substituted". הורדה = "removed".
// המחיר של התחליף מחושב בשרת (אותו סדר מחירים כמו בקופה – pricing.unitPrice). הסכומים ב-order_pricing מחושבים מחדש.
// הנחה: דמי המשלוח לא מחושבים מחדש כאן (אפשר דרך setOrderPricing עם recalcShipping).
// =====================================================================================
async function changeLine(who, input) {
  const sub = input.mark === 'substitute';
  onlyKeys(input, sub ? ['orderId', 'itemId', 'mark', 'productId', 'variantId', 'packs'] : ['orderId', 'itemId', 'mark']);
  const orderId = U.id(input.orderId, 'הזמנה');
  const itemId = U.id(input.itemId, 'שורה');
  let want = null;
  if (sub) {
    want = { productId: U.id(input.productId, 'מוצר'), variantId: input.variantId == null ? null : U.id(input.variantId, 'צבע'), packs: input.packs == null ? null : input.packs };
    if (want.packs !== null && (!Number.isInteger(want.packs) || want.packs < 1 || want.packs > 9999)) throw U.bad('חבילות: מספר שלם 1–9999', 'bad-packs');
  }
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const itemRef = subc(ref, 'order_items').doc(itemId);
  const pRef = subc(ref, 'order_pricing').doc('main');
  const at = iso(clock.now());
  return db.runTransaction(async (tx) => {
    const [o, it, p, pub, pays] = await Promise.all([tx.get(ref), tx.get(itemRef), tx.get(pRef), tx.get(db.doc('settings/public')), tx.get(paymentsOf(db, orderId))]);
    if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    assertPricingUnlocked(order, pays.docs, clock.now());
    OF.checkTransition('mark_item', order, who.role);
    if (!it.exists) throw new HttpsError('not-found', 'השורה לא נמצאה בהזמנה', { reason: 'no-line' });
    if (it.get('stockStatus') !== 'missing') throw pre('תחליף או הורדה – רק לשורה שסומנה "חסר"', 'line-not-missing');
    const pricing = p.data();
    const items = (pricing.items || []).map((x) => Object.assign({}, x));
    const pl = items.find((x) => x.itemId === itemId);
    if (!pl) throw new HttpsError('not-found', 'השורה לא נמצאה במחירי ההזמנה', { reason: 'no-line' });
    const incl = pricing.pricesIncludeVat !== false;
    const wholesaleUid = !incl && order.customerUid ? order.customerUid : null;
    let terms = null;
    if (wholesaleUid) terms = await tx.get(db.doc('wholesale_terms/' + wholesaleUid));
    let add = null;
    if (sub) {
      const reads = [tx.get(db.doc('products/' + want.productId)), want.variantId ? tx.get(db.doc(`products/${want.productId}/product_variants/${want.variantId}`)) : tx.get(db.collection(`products/${want.productId}/product_variants`).limit(1))];
      if (wholesaleUid) reads.push(tx.get(db.doc('wholesale_prices/' + want.productId)), tx.get(db.doc(`wholesale_terms/${wholesaleUid}/prices/${want.productId}`)));
      const [prod, v, base, personal] = await Promise.all(reads);
      if (!prod.exists || prod.get('active') !== true) throw pre('המוצר לתחליף לא זמין', 'substitute-unavailable');
      if (want.variantId) {
        if (!v.exists) throw pre('הצבע לתחליף לא קיים', 'substitute-unavailable');
        if (v.get('soldOut') === true) throw pre('הצבע לתחליף אזל', 'substitute-sold-out');
      } else if (!v.empty) throw U.bad('צריך לבחור צבע לתחליף', 'variant-required');
      if (want.productId === it.get('productId') && (want.variantId || null) === (it.get('variantId') || null)) throw U.bad('התחליף זהה לשורה המקורית', 'same-as-original');
      const t = terms && terms.exists && terms.get('active') !== false ? terms.data() : null;
      const pr = PR.unitPrice(prod.data(), incl ? null : { wholesale: true, discountPercent: t ? t.discountPercent : 0, basePrice: base && base.exists ? base.get('price') : null, personalPrice: personal && personal.exists ? personal.get('price') : null, vatPct: pricing.vatPercent });
      if (!pr) throw pre('למוצר לתחליף אין מחיר', 'no-price');
      let newId = itemId + 's'; let n = 1;
      while (items.some((x) => x.itemId === newId)) newId = `${itemId}s${++n}`;
      const packs = want.packs || pl.packs;
      add = {
        pricing: { itemId: newId, productId: want.productId, variantId: want.variantId, packs, unitPrice: sh(pr.unit), lineTotal: sh(pr.unit * packs), priceSource: pr.priceSource, discountPercent: pr.discountPercent === undefined ? null : pr.discountPercent, substituteForItemId: itemId },
        item: Object.assign({ productId: want.productId, variantId: want.variantId, nameSnapshot: prod.get('name') || null, colorSnapshot: want.variantId ? (v.get('colorName') || null) : null, packs, designId: it.get('designId') || null, stockStatus: 'ok', substituteForItemId: itemId, checkedBy: who.uid, checkedAt: at }, demoOf(order)),
      };
      items.push(add.pricing);
    }
    // השורה המקורית נשארת לתיעוד, עם lineTotal = 0 (כך גם setOrderPricing, שסוכם את lineTotal, מקבל את אותו סכום)
    pl.removed = true; pl.lineTotal = 0;
    if (add) pl.substitutedBy = add.pricing.itemId;
    const t = totalsOf(pricing, items);
    if (t.live === 0) throw pre('אי אפשר להוריד את כל השורות. במקום זה – ביטול הזמנה (מנהל)', 'all-removed');
    const ship = t.ship || 0;
    const total = ag(pricing.totalOverride) || t.subtotal + ship;
    const payments = (pub.exists && pub.get('payments')) || {};
    const maxInst = PR.maxInstallments(total, payments, terms && terms.exists ? terms.get('maxInstallmentsOverride') : null);
    const pu = { items, subtotal: sh(t.subtotal), subtotalExVat: t.subtotalEx === null ? null : sh(t.subtotalEx), vatAmount: t.vatAmount === null ? null : sh(t.vatAmount), total: sh(total), maxInstallmentsAllowed: maxInst };
    if (Number.isInteger(pricing.installments) && pricing.installments > maxInst) pu.installments = maxInst;
    tx.update(p.ref, pu);
    tx.update(itemRef, { stockStatus: sub ? 'substituted' : 'removed', checkedBy: who.uid, checkedAt: at });
    if (add) tx.set(subc(ref, 'order_items').doc(add.pricing.itemId), add.item);
    OF.applyTransition(tx, ref, order, 'mark_item', who, at, { type: 'item_change', data: { itemId, change: sub ? 'substitute' : 'remove', newItemId: add ? add.pricing.itemId : null } });
    return { orderId, itemId, stockStatus: sub ? 'substituted' : 'removed', newItemId: add ? add.pricing.itemId : null, total: sh(total), changed: true };
  });
}

// =====================================================================================
// שכבה 3: קישור תשלום (sendPaymentLink). hold = payment_retry, paymentRetry = { startedAt, linkSentAt, deadline, ... } ב-orders,
// והסכום לתשלום ב-order_pricing.paymentRetryAmount. הקישור נשלח רק למייל שבהזמנה (לא מוחזר לצוות). בדמה – דף mockPaymentPage.
// =====================================================================================
// החלטה 10 (12.12.2026): הזמנה בתור האפליקציה (appOrdId) – החיוב בסיום הליקוט (lib/appStatus.js ready) קורה ב"באריזה" (packing),
// לא ב"בבדיקת מלאי". חיוב שנכשל שם ← אותו קישור תשלום (שכבה 3), ולכן הקישור והתשלום בו מותרים גם בסטטוסים האלה – רק בהזמנה של האפליקציה.
const APP_RETRY_STATUSES = ['received', 'stock_check', 'awaiting_packing', 'packing'];
function retryStatusOk(order) {
  const o = order || {};
  return o.status === 'stock_check' || (typeof o.appOrdId === 'string' && !!o.appOrdId && APP_RETRY_STATUSES.includes(o.status));
}
function retryUrl(orderId, token) {
  return CO().mockPageUrl(null, orderId, token).replace(/([?&])t=/, '$1r=');
}
async function startPaymentRetry(db, orderId, o) {
  const ms = await loadMoneySettings(db);
  const now = clock.now();
  const at = iso(now);
  const token = S.newToken();
  const ref = db.doc('orders/' + orderId);
  const deadline = iso(now + ms.retryTimeoutHours * 3600000);
  const res = await db.runTransaction(async (tx) => {
    const [s, p] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main'))]);
    if (!s.exists || !p.exists || !retryStatusOk(s.data())) return null; // החלטה 10: גם הזמנה של האפליקציה ב"באריזה"
    const order = Object.assign({ id: s.id }, s.data());
    const prev = order.paymentRetry || {};
    const again = order.hold === 'payment_retry';
    // סבב 2: o.once (הגשר מהאפליקציה) – קישור כבר נשלח על אותה נעילת חיוב (ניסיון מקביל) ← לא שולחים קישור/מייל נוסף
    if (o.once && again && prev.chargeKey === o.chargeKey) return { dup: true };
    tx.update(ref, { hold: 'payment_retry', paymentRetry: {
      startedAt: again && prev.startedAt ? prev.startedAt : at, linkSentAt: at, deadline, reason: o.reason || null, chargeKey: o.chargeKey,
      tokenHash: S.hashToken(token), sentCount: (again ? prev.sentCount || 0 : 0) + 1, timeoutAlertedAt: null, paidAt: null,
    } });
    tx.update(p.ref, { paymentRetryAmount: sh(o.due) });
    tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment_retry', action: 'payment_link', fromStatus: order.status, toStatus: order.status, actorUid: o.actor ? o.actor.uid : null, actorRole: o.actor ? o.actor.role : 'system', at, data: { reason: o.reason || null }, visibility: 'customer' }, demoOf(order)));
    OF.notifyOrderEvent(order, 'payment_link', { tx, db, at });
    return order;
  });
  if (!res) return { sent: false };
  if (res.dup) return { sent: true, dup: true, mailSent: true };
  let mailSent = false;
  const to = res.contact && res.contact.email;
  if (to) {
    const m = await sendMail({ to, kind: 'payment_link', orderId, subject: `לארג' פעמי – קישור לתשלום על הזמנה ${res.orderNumber}`, text: `כדי שנמשיך בהכנת הזמנה ${res.orderNumber} צריך להשלים את התשלום: ${sh(o.due)} ₪. לתשלום: ${retryUrl(orderId, token)}` }).catch(() => ({ sent: false }));
    mailSent = m.sent === true;
  }
  return { sent: true, mailSent, deadline };
}

// sendPaymentLink – מנהל בלבד. שליחה חוזרת של קישור תשלום (קישור חדש; הקודם מפסיק לעבוד). קלט: { orderId }
async function sendPaymentLink(request) {
  const who = await requireStaff(request);
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול לבצע את הפעולה הזו', { reason: 'manager-only' });
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId']);
  const orderId = U.id(input.orderId, 'הזמנה');
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const [o, p, pays] = await Promise.all([ref.get(), subc(ref, 'order_pricing').doc('main').get(), paymentsOf(db, orderId).get()]);
  if (!o.exists || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
  // א7: הזמנה בתור האפליקציה חסומה לצוות האתר – חוץ משליחה חוזרת של קישור שהגשר כבר שלח אחרי חיוב שנכשל (החלטה 10)
  const appRetry = typeof o.get('appOrdId') === 'string' && !!o.get('appOrdId') && o.get('hold') === 'payment_retry';
  if (!appRetry) OF.assertNotAppManaged(o.data(), who.role, 'payment_link');
  if (!retryStatusOk(o.data()) || o.get('hold') !== 'payment_retry') throw pre('קישור תשלום – רק להזמנה שממתינה לתשלום מחדש', 'not-payment-retry');
  const due = chargeTotal(p.data()) - creditAppliedOf(p.data()) /* שלב 5.3 */ - chargedOf(pays.docs);
  if (due <= 0) throw pre('אין יתרה לתשלום', 'nothing-due');
  const r = await startPaymentRetry(db, orderId, { due, chargeKey: (o.get('paymentRetry') || {}).chargeKey, reason: 'resend', actor: who });
  return { orderId, sent: r.sent, mailSent: r.mailSent, deadline: r.deadline, amount: sh(due) };
}

// הודעה מספק הסליקה על תשלום בקישור (דמה, חתומה – דרך paymentWebhook / mockPaymentPage).
// msg: { provider: 'mock', event: 'retry_charged' | 'retry_failed', orderId, token, amount /* אגורות */, providerTxId, ts }
async function handleRetryPayment(msg) {
  if (!msg || msg.provider !== 'mock' || !['retry_charged', 'retry_failed'].includes(msg.event) || typeof msg.orderId !== 'string' || !C.ID_RE.test(msg.orderId)
    || typeof msg.token !== 'string' || !S.TOKEN_RE.test(msg.token) || !Number.isInteger(msg.amount) || typeof msg.providerTxId !== 'string'
    || !/^[A-Za-z0-9_-]{8,80}$/.test(msg.providerTxId) || !Number.isInteger(msg.ts)) return { code: 400, error: 'bad-message' };
  if (Math.abs(Date.now() - msg.ts) > 10 * 60 * 1000) return { code: 400, error: 'stale-message' };
  const db = getFirestore();
  const ref = db.doc('orders/' + msg.orderId);
  const at = iso(clock.now());
  const now = clock.now();
  let appOrd = false;
  const res = await db.runTransaction(async (tx) => {
    const [o, p, pays] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main')), tx.get(paymentsOf(db, msg.orderId))]);
    if (!o.exists || !p.exists) return { code: 404, error: 'no-order' };
    const order = Object.assign({ id: o.id }, o.data());
    appOrd = typeof order.appOrdId === 'string' && !!order.appOrdId;
    const pr = o.get('paymentRetry') || {};
    // תשלום שלא מתקבל – אבל ההודעה חתומה, כלומר אצל ספק אמיתי הכסף אולי כבר נגבה: נרשם ביומן (מנהל) ומתריעים (סבב 2, הערה)
    const reject = (code, error) => {
      if (msg.event === 'retry_charged') {
        tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'payment_link_rejected', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { error, providerTxId: msg.providerTxId }, visibility: 'manager' }, demoOf(order)));
        OF.notifyOrderEvent(order, 'payment_link_rejected', { tx, db, at });
      }
      return { code, error, rejected: msg.event === 'retry_charged' };
    };
    const known = pays.docs.some((d) => d.get('kind') === 'charge' && (d.get('parts') || []).some((x) => x.providerTxId === msg.providerTxId));
    if (known) return { code: 200, duplicate: true };
    // סבב 2, ליקוי 1: ביטול או זיכוי שמתבצעים עכשיו, או הזמנה שכבר לא פתוחה – לא מקבלים תשלום
    if (pays.docs.some((d) => ['cancel', 'refund'].includes(d.get('kind')) && d.get('status') === 'processing' && fresh(d, now))) return reject(409, 'cancel-in-progress');
    if (!retryStatusOk(order) || order.hold !== 'payment_retry' || !safeEqHex(pr.tokenHash, S.hashToken(msg.token)) || typeof pr.chargeKey !== 'string') return reject(409, 'not-awaiting-payment');
    // סבב 2, ליקוי 2: הסכום חייב להיות גם היתרה העדכנית (סכום מחושב מחדש פחות מה שכבר חויב), ולא רק הסכום שנשלח בקישור
    let current = null;
    try { current = chargeTotal(p.data()) - creditAppliedOf(p.data()) /* שלב 5.3 */ - chargedOf(pays.docs); } catch (e) { current = null; }
    const due = ag(p.get('paymentRetryAmount'));
    if (msg.amount !== due || current !== due) return reject(409, 'amount-mismatch');
    if (msg.event === 'retry_failed') {
      tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'payment_link_failed', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { result: 'failed' }, visibility: 'manager' }, demoOf(order)));
      return { code: 200, status: order.status, paid: false };
    }
    const lockRef = db.doc('payments/' + pr.chargeKey);
    const lock = pays.docs.find((d) => d.id === lockRef.id);
    const parts = lock ? (lock.get('parts') || []).slice() : [];
    parts.push({ method: 'link', amount: due, providerTxId: msg.providerTxId, at });
    tx.set(lockRef, Object.assign({ orderId: msg.orderId, kind: 'charge', provider: 'mock', idempotencyKey: pr.chargeKey, status: 'charged', parts, chargedAmount: sh(parts.reduce((x, y) => x + y.amount, 0)), remaining: 0, reason: null, updatedAt: at }, demoOf(order)), { merge: true });
    tx.update(ref, { hold: null, paymentRetry: Object.assign({}, pr, { paidAt: at, tokenHash: null }) });
    tx.update(p.ref, { paymentRetryAmount: null });
    tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'payment_link_paid', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { result: 'charged' }, visibility: 'customer' }, demoOf(order)));
    return { code: 200, status: order.status, paid: true };
  });
  // החלטה 10: הזמנה בתור האפליקציה – אחרי התשלום בקישור ממשיכים מיד את סיום הליקוט (appStatus.apply): עכשיו הכול שולם, ולכן
  // "מוכנה" + חשבונית בלי חיוב נוסף (charged0 === due). תקלה כאן לא מבטלת את התשלום – הניסיון החוזר (כל 30 דקות / "נסה שוב") ישלים
  if (res && res.paid === true && appOrd) {
    await require('./appStatus').apply(msg.orderId).catch((e) => console.error('handleRetryPayment: app resume', e && e.message));
  }
  return res;
}

// דף התשלום בדמה לקישור (mockPaymentPage?o=&r=). checkout.mockPaymentPage מעביר לכאן אחרי בדיקות הדמה והכותרות.
async function retryPaymentPage(req, res, serverSecret) {
  const orderId = String((req.query && req.query.o) || '');
  const token = req.method === 'POST' ? String((req.body && req.body.t) || '') : String((req.query && req.query.r) || '');
  const gone = () => res.status(404).type('html').send(PM.pageHtml({ done: 'הקישור לא בתוקף. אם צריך – בקשו קישור חדש משירות הלקוחות' }));
  if (!C.ID_RE.test(orderId) || !S.TOKEN_RE.test(token)) return gone();
  const db = getFirestore();
  const o = await db.doc('orders/' + orderId).get();
  const pr = o.exists ? o.get('paymentRetry') || {} : {};
  if (!o.exists || o.get('hold') !== 'payment_retry' || !safeEqHex(pr.tokenHash, S.hashToken(token))) return gone();
  const p = await subc(o.ref, 'order_pricing').doc('main').get();
  const amount = p.exists ? p.get('paymentRetryAmount') : null;
  if (req.method === 'GET') return res.status(200).type('html').send(PM.pageHtml({ orderId, token, orderNumber: o.get('orderNumber'), amount, installments: 1, label: 'סכום לתשלום' }));
  const action = req.body && req.body.action;
  if (req.method !== 'POST' || !['approve', 'decline'].includes(action)) return res.status(400).type('html').send(PM.pageHtml({ done: 'בקשה לא תקינה' }));
  const msg = { provider: 'mock', event: action === 'approve' ? 'retry_charged' : 'retry_failed', orderId, token, amount: ag(amount), providerTxId: 'mockl_' + crypto.randomBytes(9).toString('base64url'), ts: Date.now() };
  const raw = JSON.stringify(msg);
  const key = PM.mockKey(serverSecret);
  if (!PM.verify(key, raw, PM.sign(key, raw))) return res.status(500).send('signature');
  const r = await handleRetryPayment(JSON.parse(raw));
  return res.status(200).type('html').send(PM.pageHtml({ done: r.paid ? 'התשלום התקבל (דמה). שום כסף לא עבר' : 'התשלום לא הושלם (דמה)' }));
}

// =====================================================================================
// ביטול וזיכוי (מנהל בלבד, עם סיבה). ה6: רק ביטול מלא – זיכוי מלא וחשבונית זיכוי מלאה.
// cancelOrder  – קלט: { orderId, reason: 'customer_request' | 'manager_decision', note? }. מכל סטטוס פתוח, גם כשההזמנה ממתינה.
//   לפני חיוב: שחרור המסגרת (payments.status = released). אחרי חיוב: זיכוי (refunded) וחשבונית זיכוי אחת שמפנה לחשבונית המקורית.
// refundOrder  – אותו קלט. הזמנה פתוחה ← כמו cancelOrder. הזמנה שהושלמה ← זיכוי מלא וחשבונית זיכוי, בלי שינוי סטטוס.
// הסדר: נעילה בטרנזקציה ← הספק (מחוץ לטרנזקציה, מפתח קבוע לכל פעולה) ← המעבר. תקלה אצל הספק ← ההזמנה לא מבוטלת, ואפשר לנסות שוב.
// =====================================================================================
const CANCEL_REASONS = ['customer_request', 'manager_decision'];
function cancelInput(request) {
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'reason', 'note']);
  const orderId = U.id(input.orderId, 'הזמנה');
  if (!CANCEL_REASONS.includes(input.reason)) throw U.bad(`סיבה: ${CANCEL_REASONS.join(' / ')}`, 'bad-reason');
  let note = null;
  if (input.note != null) { try { note = C.str(input.note, 'הערה', { max: 500 }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-note'); throw e; } }
  return { orderId, reason: input.reason, note };
}
async function cancelOrder(request) {
  const who = await requireStaff(request);
  const inp = cancelInput(request);
  const db = getFirestore();
  const first = await db.doc('orders/' + inp.orderId).get();
  if (!first.exists) {
    if (who.role !== 'manager') OF.checkTransition('cancel', { status: 'received' }, who.role); // עובד: "רק מנהל"
    throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
  }
  OF.checkTransition('cancel', first.data(), who.role); // עובד – "רק מנהל"; סטטוס סגור – נדחה
  return cancelOrRefund(db, who, inp, true);
}
async function refundOrder(request) {
  const who = await requireStaff(request);
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול לבצע את הפעולה הזו', { reason: 'manager-only' });
  const inp = cancelInput(request);
  const db = getFirestore();
  const first = await db.doc('orders/' + inp.orderId).get();
  if (!first.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
  return cancelOrRefund(db, who, inp, OF.OPEN.includes(first.get('status')));
}
async function cancelOrRefund(db, who, inp, cancel) {
  const ref = db.doc('orders/' + inp.orderId);
  const now = clock.now();
  const at = iso(now);
  const lockRef = db.doc(`payments/${inp.orderId}_${cancel ? 'cancel' : 'refund'}`);
  const plan = await db.runTransaction(async (tx) => {
    const [o, pays, lock, p53] = await Promise.all([tx.get(ref), tx.get(paymentsOf(db, inp.orderId)), tx.get(lockRef), tx.get(subc(ref, 'order_pricing').doc('main')) /* שלב 5.3 */]);
    if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    if (cancel) OF.checkTransition('cancel', order, who.role);
    if (pays.docs.some((d) => d.get('kind') === 'charge' && d.get('status') === 'processing' && fresh(d, now))) throw new HttpsError('aborted', 'חיוב מתבצע עכשיו בהזמנה הזו. נסו שוב בעוד רגע', { reason: 'charge-in-progress' });
    if (lock.exists && lock.get('status') === 'processing' && fresh(lock, now)) throw new HttpsError('aborted', 'הפעולה כבר מתבצעת', { reason: 'in-progress' });
    const auths = pays.docs.filter((d) => isAuthDoc(d) && d.get('status') === 'authorized').map((d) => ({ id: d.id, providerTxId: d.get('providerTxId') }));
    const charges = pays.docs.filter((d) => d.get('kind') === 'charge' && (d.get('parts') || []).length)
      .map((d) => ({ id: d.id, parts: d.get('parts'), refundedParts: d.get('refundedParts') || [], invoiceId: d.get('invoiceId') || null, createdAt: d.get('createdAt') || '' }));
    const toRefund = charges.reduce((s, c) => s + c.parts.filter((x) => !c.refundedParts.includes(x.providerTxId)).reduce((t, x) => t + x.amount, 0), 0);
    // שלב 5.3: הזמנה ששולמה כולה ביתרת זיכוי – אין חיוב בכרטיס, אבל יש זיכוי להחזיר ליתרה
    const credit53 = p53.exists && !p53.get('creditReturnedAt') ? (ag(p53.get('creditUsed')) || 0) : 0;
    if (!cancel && toRefund === 0 && credit53 === 0) throw pre('אין חיוב לזכות בהזמנה הזו', 'nothing-to-refund');
    tx.set(lockRef, Object.assign({ orderId: inp.orderId, kind: cancel ? 'cancel' : 'refund', provider: 'mock', status: 'processing', idempotencyKey: lockRef.id, reason: inp.reason, actorUid: who.uid, createdAt: lock.exists ? lock.get('createdAt') : at, updatedAt: at }, demoOf(order)), { merge: true });
    return { order, auths, charges };
  });
  // הספק – כל פעולה עם מפתח קבוע, כך שניסיון חוזר לא משחרר או מזכה פעמיים.
  // סבב 2, ליקוי 1: עובדים בסבבים. כל סבב קורא מחדש את payments, והמעבר (הטרנזקציה האחרונה) בודק שוב שאין חיוב שלא זוכה
  // ואין מסגרת שלא שוחררה. אם נוסף חיוב בינתיים – עוד סבב. אחרי 3 סבבים בלי הצלחה – לא מבטלים, ומתריעים למנהל.
  const open = (docs) => ({
    auths: docs.filter((d) => isAuthDoc(d) && d.get('status') === 'authorized').map((d) => ({ id: d.id, providerTxId: d.get('providerTxId') })),
    charges: docs.filter((d) => d.get('kind') === 'charge' && (d.get('parts') || []).length)
      .map((d) => ({ id: d.id, parts: d.get('parts'), refundedParts: d.get('refundedParts') || [], invoiceId: d.get('invoiceId') || null, createdAt: d.get('createdAt') || '' })),
  });
  const pending = (st) => st.auths.length + st.charges.reduce((n, c) => n + c.parts.filter((x) => !c.refundedParts.includes(x.providerTxId)).length, 0);
  const refundedOf = (st) => st.charges.reduce((n, c) => n + c.parts.filter((x) => c.refundedParts.includes(x.providerTxId)).reduce((t, x) => t + x.amount, 0), 0);
  const errors = [];
  let released = 0;
  let state = { auths: plan.auths, charges: plan.charges };
  let res = null;
  for (let pass = 1; pass <= 3 && !res; pass++) {
    if (pass > 1) state = open((await paymentsOf(db, inp.orderId).get()).docs);
    try {
      for (const a of state.auths) {
        const r = await PM.provider.release({ idempotencyKey: `${lockRef.id}:release:${a.id}`, providerTxId: a.providerTxId });
        if (r.result === 'released') { released++; await db.doc('payments/' + a.id).update({ status: 'released', releasedAt: at, attempts: FieldValue.arrayUnion({ at, result: 'released', by: lockRef.id }) }); } else errors.push(`release:${a.id}:${r.code || r.result}`);
      }
      for (const c of state.charges) {
        const done = new Set(c.refundedParts);
        for (let i = 0; i < c.parts.length; i++) {
          const part = c.parts[i];
          if (done.has(part.providerTxId)) continue;
          const r = await PM.provider.refund({ idempotencyKey: `${lockRef.id}:refund:${c.id}:${part.providerTxId}`, providerTxId: part.providerTxId, amount: part.amount });
          if (r.result !== 'refunded') { errors.push(`refund:${c.id}:${i}:${r.code || r.result}`); continue; }
          done.add(part.providerTxId);
          if (part.authPaymentId) await db.doc('payments/' + part.authPaymentId).update({ status: 'refunded', refundedAmount: sh(part.amount), refundedAt: at }).catch(() => {});
        }
        // "זוכה" רק כשכל החלקים שנקראו זוכו. המעבר בודק שוב מול הקריאה העדכנית
        await db.runTransaction(async (tx) => {
          const s = await tx.get(db.doc('payments/' + c.id));
          const parts = s.get('parts') || [];
          const merged = [...new Set([...(s.get('refundedParts') || []), ...done])];
          const sum = parts.filter((x) => merged.includes(x.providerTxId)).reduce((t, x) => t + x.amount, 0);
          tx.update(s.ref, Object.assign({ refundedParts: merged, refundedAmount: sh(sum), refundedAt: at }, parts.every((x) => merged.includes(x.providerTxId)) ? { status: 'refunded' } : {}));
        });
      }
    } catch (e) {
      errors.push(String((e && (e.code || e.message)) || 'provider-error'));
    }
    if (errors.length) break;
    const r = await db.runTransaction(async (tx) => {
      const [o, p, pays] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main')), tx.get(paymentsOf(db, inp.orderId))]);
      const now2 = open(pays.docs);
      if (pending(now2)) return null; // נוסף חיוב או מסגרת בזמן הזיכוי – עוד סבב, בלי לבטל
      const cr53 = await CR().prepareReturn(tx, db, ref, o.data(), p); // שלב 5.3: הזיכוי שנוצל חוזר ליתרה (קריאות – לפני הכתיבות)
      const refunded = refundedOf(now2);
      const payment = refunded > 0 ? 'refunded' : (released > 0 ? 'released' : 'none');
      const order = Object.assign({ id: o.id }, o.data());
      const canCancel = cancel && OF.OPEN.includes(order.status);
      if (canCancel) {
        OF.applyTransition(tx, ref, order, 'cancel', who, at, { update: { cancelReason: inp.reason, cancelledAt: at, cancelledBy: who.uid, hold: null }, data: { reason: inp.reason, payment } });
      } else {
        tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'refund', fromStatus: order.status, toStatus: order.status, actorUid: who.uid, actorRole: who.role, at, data: { reason: inp.reason, payment }, visibility: 'customer' }, demoOf(order)));
        OF.notifyOrderEvent(order, 'refund_issued', { tx, db, at });
      }
      if (refunded > 0 && p.exists) tx.update(p.ref, { refundedAmount: sh(refunded), refundedAt: at });
      const creditBack = CR().writeReturn(tx, cr53, at, inp.reason); // שלב 5.3
      tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: canCancel ? 'order_cancel' : 'order_refund', target: 'orders/' + inp.orderId, before: { status: order.status, hold: order.hold || null }, after: { status: canCancel ? 'cancelled' : order.status, reason: inp.reason, note: inp.note, payment, refundedAmount: sh(refunded) }, at });
      tx.update(lockRef, { status: 'done', payment, refundedAmount: sh(refunded), passes: pass, updatedAt: at });
      return { order, cancelled: canCancel, payment, refunded, charges: now2.charges, creditBack /* שלב 5.3 */ };
    });
    res = r;
  }
  if (!res) {
    if (!errors.length) errors.push('payments-changed-during-cancel');
    await lockRef.update({ status: 'failed', errors, updatedAt: at });
    // התראה למנהל: יש כסף שלא זוכה או מסגרת שלא שוחררה
    const o = await ref.get();
    const b = db.batch();
    b.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'refund_incomplete', fromStatus: o.get('status'), toStatus: o.get('status'), actorUid: who.uid, actorRole: who.role, at, data: { errors: errors.slice(0, 10) }, visibility: 'manager' }, demoOf(o.data())));
    await b.commit();
    await OF.notifyOrderEvent(Object.assign({ id: o.id }, o.data()), 'refund_incomplete', { db, at }).catch(() => {});
    throw new HttpsError('unavailable', 'השחרור או הזיכוי לא הושלמו, וההזמנה לא בוטלה. אפשר לנסות שוב (לא יבוצע פעמיים)', { reason: 'provider-failed' });
  }
  const { payment } = res;
  const refunded = res.refunded;
  await SA().afterMoneyOut(db, res.order, refunded, res.cancelled, at); // שלב 2.5: זיכוי או ביטול אחרי חיוב ← התראת אבטחה
  // חשבונית זיכוי אחת, שמפנה לחשבונית המקורית
  let credit = { invoiceId: null, error: null };
  // === שלב 5.3 – התחלה === גם כשהכול שולם ביתרת זיכוי (אין חיוב בכרטיס): חשבונית זיכוי לחשבונית המס/קבלה שבהזמנה, אם הופקה
  const taxReceipt53 = res.creditBack > 0 ? ((res.order.invoiceIds || []).find((x) => /^tax_invoice_receipt_\d+$/.test(String(x))) || null) : null;
  if (refunded > 0 || taxReceipt53) {
    const original = res.charges.filter((c) => c.invoiceId).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).map((c) => c.invoiceId).pop() || taxReceipt53;
    // === שלב 5.3 – סוף ===
    const ord = Object.assign({}, res.order, { status: res.cancelled ? 'cancelled' : res.order.status });
    if (original) credit = await issueInvoiceSafe(db, ord, 'credit_invoice', { relatedInvoiceId: original, idempotencyKey: lockRef.id + ':credit', reason: inp.reason }, at);
    else credit = await issueInvoiceSafe(db, ord, 'credit_invoice', null, at, 'no-original-invoice'); // אין חשבונית מקורית – לא מפיקים זיכוי "יתום"; המנהל מקבל התראה
    await lockRef.update(credit.invoiceId ? { creditInvoiceId: credit.invoiceId } : { invoiceError: String(credit.error) }).catch(() => {});
  }
  // === שלב 2.4 – התחלה ===
  // שוטף שבוטל אחרי המסירה (כבר הופקה חשבונית מס, ואין כסף להחזיר): חשבונית זיכוי מלאה, והחשבונית לא נגבית יותר
  // (paymentStatus = credited). אחר כך מחשבים מחדש את החסימה ואת היתרה של הלקוח (lib/deferred.js).
  if (refunded === 0 && res.cancelled && res.order.paymentTerms === 'deferred') {
    const taxId = (res.order.invoiceIds || []).find((x) => /^tax_invoice_\d+$/.test(String(x))) || null;
    if (taxId) {
      credit = await issueInvoiceSafe(db, Object.assign({}, res.order, { status: 'cancelled' }), 'credit_invoice', { relatedInvoiceId: taxId, idempotencyKey: lockRef.id + ':credit', reason: inp.reason }, at);
      await lockRef.update(credit.invoiceId ? { creditInvoiceId: credit.invoiceId } : { invoiceError: String(credit.error) }).catch(() => {});
      if (credit.invoiceId) await require('./deferred').afterDeferredCredit(db, res.order, taxId, credit.invoiceId, who, at);
    }
  }
  // === שלב 2.4 – סוף ===
  if (res.cancelled) await CO().orderStatusMail(res.order, 'cancelled').catch(() => {});
  // === שלב 5.3 – התחלה === כמה חזר ליתרת הזיכוי (רק כשיש)
  if (res.creditBack > 0) return { orderId: inp.orderId, status: res.cancelled ? 'cancelled' : res.order.status, payment, refundedAmount: sh(refunded), creditReturned: sh(res.creditBack), creditInvoiceId: credit.invoiceId, invoiceError: credit.error };
  // === שלב 5.3 – סוף ===
  return { orderId: inp.orderId, status: res.cancelled ? 'cancelled' : res.order.status, payment, refundedAmount: sh(refunded), creditInvoiceId: credit.invoiceId, invoiceError: credit.error };
}

// =====================================================================================
// runMoneyAlerts(db, now) – חלק של scheduledAlerts (checkout.runScheduledAlerts), עם השעה (מדומה בבדיקות). כל התראה – פעם אחת.
//   1. אישור לקוח: עבר customerApproval.timeoutHours בלי תשובה ← התראה למנהל (approval_timeout).
//   2. קישור תשלום: עבר payments.retryTimeoutHours בלי תשלום ← התראה למנהל (payment_retry_timeout). המנהל מחליט.
//   3. מסגרת (שכבה 1): נשאר פחות מ-authExpiryWarnPercent מזמן המסגרת ← התראה דחופה למנהל (auth_expiry_warning).
//      רק אם payments.authValidityHours מוגדר (ה7 – לא ידוע; לא ממציאים).
// הזמנה אחת עם תקלה לא עוצרת את השאר (נספרת ב-errors).
// =====================================================================================
async function runMoneyAlerts(db, now) {
  const t = Number.isFinite(now) ? now : clock.now();
  const at = iso(t);
  const ms = await loadMoneySettings(db);
  const out = { approvalTimeouts: 0, retryTimeouts: 0, authWarnings: 0, errors: 0 };
  const safe = async (fn) => { try { await fn(); } catch (e) { out.errors++; console.error('runMoneyAlerts', e && e.message); } };
  const holdAlert = async (hold, objName, kind, counter) => {
    const due = (x) => !!x && !x.timeoutAlertedAt && Date.parse(x.deadline || '') <= t;
    const q = await db.collection('orders').where('hold', '==', hold).limit(1000).get();
    for (const d of q.docs) {
      await safe(async () => {
        if (!due(d.get(objName))) return;
        const sent = await db.runTransaction(async (tx) => {
          const s = await tx.get(d.ref);
          if (!s.exists || s.get('hold') !== hold || !due(s.get(objName))) return false; // המצב השתנה בזמן ההמתנה
          const order = Object.assign({ id: s.id }, s.data());
          tx.update(d.ref, { [objName + '.timeoutAlertedAt']: at });
          tx.set(subc(d.ref, 'order_events').doc(), Object.assign({ type: 'hold', action: kind, fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { hold }, visibility: 'manager' }, demoOf(order)));
          OF.notifyOrderEvent(order, kind, { tx, db, at });
          return true;
        });
        if (sent) out[counter]++;
      });
    }
  };
  await holdAlert('awaiting_customer_approval', 'customerApproval', 'approval_timeout', 'approvalTimeouts');
  await holdAlert('payment_retry', 'paymentRetry', 'payment_retry_timeout', 'retryTimeouts');
  if (ms.authValidityHours) {
    const span = ms.authValidityHours * 3600000;
    const q = await db.collection('payments').where('status', '==', 'authorized').limit(1000).get();
    for (const d of q.docs) {
      await safe(async () => {
        if (!isAuthDoc(d) || d.get('expiryWarnedAt')) return;
        const created = Date.parse(d.get('createdAt') || '');
        if (!created || created + span - t > (span * ms.authExpiryWarnPercent) / 100) return;
        const oRef = db.doc('orders/' + d.get('orderId'));
        const sent = await db.runTransaction(async (tx) => {
          const [s, o] = await Promise.all([tx.get(d.ref), tx.get(oRef)]);
          if (!s.exists || s.get('status') !== 'authorized' || s.get('expiryWarnedAt') || !o.exists || !['received', 'stock_check'].includes(o.get('status'))) return false;
          const order = Object.assign({ id: o.id }, o.data());
          tx.update(d.ref, { expiryWarnedAt: at });
          tx.set(subc(oRef, 'order_events').doc(), Object.assign({ type: 'hold', action: 'auth_expiry_warning', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { expiresAt: iso(created + span) }, visibility: 'manager' }, demoOf(order)));
          OF.notifyOrderEvent(order, 'auth_expiry_warning', { tx, db, at });
          return true;
        });
        if (sent) out.authWarnings++;
      });
    }
  }
  return out;
}

module.exports = {
  confirmStock, customerApprove, confirmPhoneApproval, changeLine, cancelOrder, refundOrder, sendPaymentLink,
  chargeOnStockConfirmed, handleRetryPayment, retryPaymentPage, runMoneyAlerts,
  totalsOf, fingerprintOf, changeOf, loadMoneySettings, creditAppliedOf /* שלב 5.3 */, assertPricingUnlocked, CANCEL_REASONS,
  issueInvoiceSafe, // שלב 2.4 (lib/deferred.js): חשבונית מס במסירה וקבלה בשוטף, באותו טיפול בכישלון
  // לבדיקות בלבד: עטיפה של issueInvoice (למשל כישלון בהפקה). null מחזיר לממשק האמיתי (lib/invoices.js)
  _setInvoiceIssuer(fn) { injectedIssuer = typeof fn === 'function' ? fn : null; },
  // א7 (lib/appStatus.js – גשר הסטטוס מהאפליקציה): אותו חיוב, אותו שחרור מסגרת ואותו ביטול/זיכוי
  chargeTotal, chargedOf, paymentsOf, fresh, latestAuth, isAuthDoc, releaseOpenAuths53, cancelOrRefund,
  startPaymentRetry, retryStatusOk, // החלטה 10
};
