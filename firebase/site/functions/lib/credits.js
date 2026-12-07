'use strict';
// שלב 5.3: זיכויים – credits ו-credit_rules (תוכנית שלבים 3–5, שלב 5.3 ו-ב15; אפיון פרק 10, שלב 5).
//   grantCredit    – מנהל בלבד. זיכוי ללקוח מסוים: סכום, סיבה ותוקף (ברירת מחדל: settings/manager.credits.defaultValidityDays, אחרת 365 יום).
//                    אפשר לבחור תבנית (credit_rules): סכום קבוע, או אחוז מהמוצרים של הזמנה של אותו לקוח.
//   revokeCredit   – מנהל בלבד. מבטל את היתרה שנשארה בזיכוי (מה שכבר נוצל בהזמנות לא משתנה).
//   saveCreditRule – מנהל בלבד. תבנית: סכום (amount) או אחוז (percent), ותקופת תוקף. **אין הענקה אוטומטית** – תבנית לא נותנת כלום לבד.
//   שימוש בקופה (checkout.createOrder עם useCredit: true) – orderWriter: בטרנזקציה אחת עם יצירת ההזמנה. היתרה נקראת בתוך
//                    הטרנזקציה, ולכן שתי הזמנות במקביל לא מנצלות יותר מהיתרה (Firestore מריץ שוב טרנזקציה שהמסמכים שלה השתנו).
//   תפוגה          – expireCredits, מתוך scheduledAlerts (index.js). כל זיכוי נבדק שוב בטרנזקציה, כך שניצול באמצע הריצה לא נדרס.
//   החזרה ליתרה    – כשהזמנה עם זיכוי מבוטלת (נזנחה בתשלום, הקופון נוצל, ביטול או זיכוי של מנהל) – באותה טרנזקציה של הביטול.
//
// הכללים (ב15 – הנחות שהמשתמש עוד לא אישר במפורש):
// 1. הזיכוי הוא **אמצעי תשלום**, לא הנחה: סכום ההזמנה, המע"מ והרווח לא משתנים. בחשבונית הוא מופיע כ"תשלום מיתרת זיכוי".
// 2. הזיכוי מכסה רק את המוצרים (order_pricing.subtotal – אחרי מבצע וקופון, כולל מע"מ), **לא את דמי המשלוח**.
// 3. סדר: מבצע ← קופון ← זיכוי (הזיכוי משלם על מה שנשאר אחרי ההנחות). הנחה פתוחה.
// 4. רק לקוח מחובר עם כרטיס, ורק בתשלום בכרטיס (לא בשוטף – הנחה). גולש או שוטף שמבקשים זיכוי מקבלים הודעה ברורה.
// 5. מכמה זיכויים – קודם זה שפג ראשון (expiresAt), ואז לפי המזהה.
// 6. הזמנה שהזיכוי מכסה את כולה (איסוף, בלי משלוח): אין מה לשלם, וההזמנה "התקבלה" מיד, בלי דף תשלום.
// 7. החזרה ליתרה – לאותם זיכויים, עם התוקף המקורי. זיכוי שפג או בוטל בינתיים – חוזר להיות פעיל, והתוקף שלו לפחות
//    RETURN_GRACE_DAYS ימים מיום ההחזרה אם התוקף כבר עבר (הנחה, כדי שהלקוח לא יפסיד כסף שלא באשמתו).
// 8. אם אחרי תחליף או הורדת שורה סכום המוצרים קטן מהזיכוי שנוצל – בחיוב מנצלים רק עד סכום המוצרים, וההפרש חוזר ליתרה
//    באותה טרנזקציה של החיוב (orderMoney.confirmStock).
// 9. זיכוי שהמנהל ביטל (revoked) וחלק ממנו נוצל בהזמנה שבוטלה אחר כך – החלק הזה חוזר ומופעל מחדש (כסף שהלקוח כבר "שילם"). הנחה פתוחה.
//
// השדות (שם חדש – דורש עדכון בחוזה, חוץ מ-orders.creditUsed שכבר בחוזה):
//   credits/{id}: customerUid, amount, remaining, reason, status ('active' | 'used' | 'expired' | 'revoked'), expiresAt, ruleId,
//                 orderId (בסיס האחוז), grantedBy, createdAt, updatedAt, expiredAmount, expiredAt, revokedAmount, revokedAt,
//                 revokedBy, revokeReason, isDemo.
//   credit_rules/{id}: name, kind ('amount' | 'percent'), value, validityDays, active, updatedAt, updatedBy, isDemo.
//   orders.creditUsed; order_pricing.creditUsed, creditUses [{ creditId, amount }], creditReturned, creditReturnedAt;
//   invoices.creditPayment. כל הסכומים בשקלים (כמו בשאר המסד), והחישוב באגורות שלמות.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { FieldError, parseMoney } = require('./money');
const PR = require('./pricing');
const { demoMark } = require('./demo');

const ag = PR.fromShekels;
const sh = PR.toShekels;
const iso = (ms) => new Date(ms).toISOString();
const DAY = 86400000;
const DEFAULT_VALIDITY_DAYS = 365; // ב15
const MAX_VALIDITY_DAYS = 3650;
const MAX_GRANT_AG = 500000; // 5,000 ₪ לזיכוי אחד (הנחה – הגנה מטעות הקלדה)
const RETURN_GRACE_DAYS = 30; // הנחה (כלל 7)
const MAX_CREDITS_READ = 50; // יותר מ-50 זיכויים פעילים ללקוח אחד – לא סביר; נקראים עד 50 (בלי סדר מובטח), ומהם – לפי התוקף
const KINDS = ['amount', 'percent'];
const CUSTOMER_TYPES = ['customer_private', 'customer_wholesale'];
const CREDIT_LABEL = 'תשלום מיתרת זיכוי';

// שעון מוזרק (לבדיקות בתהליך). בפונקציות שבענן – השעה האמיתית.
let nowFn = () => Date.now();
const clock = { now: () => nowFn(), _set(fn) { nowFn = typeof fn === 'function' ? fn : () => Date.now(); } };
// נקודת הזרקה לבדיקה: בין השאילתה של התפוגה לבין הטרנזקציה של כל זיכוי (כדי להוכיח ש"ניצול באמצע" לא נדרס)
const _hooks = { afterExpireQuery: null };

const pre = (msg, reason) => new HttpsError('failed-precondition', msg, { reason });
function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
function wrap(fn) { try { return fn(); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-input'); throw e; } }
function daysOf(v, label) {
  if (!Number.isInteger(v) || v < 1 || v > MAX_VALIDITY_DAYS) throw U.bad(`${label}: מספר שלם של ימים, בין 1 ל-${MAX_VALIDITY_DAYS}`, 'bad-validity');
  return v;
}
// אחוז: גדול מ-0 ועד 100, עד 2 ספרות אחרי הנקודה. מוחזר בנקודות בסיס (1% = 100)
function percentBp(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || v > 100) throw U.bad('אחוז: גדול מ-0 ועד 100', 'bad-value');
  const bp = Math.round(v * 100);
  if (Math.abs(v * 100 - bp) > 1e-6) throw U.bad('אחוז: עד 2 ספרות אחרי הנקודה', 'bad-value');
  return bp;
}
async function defaultValidityDays(db) {
  const m = await db.doc('settings/manager').get();
  const v = m.exists ? m.get('credits.defaultValidityDays') : null;
  return Number.isInteger(v) && v >= 1 && v <= MAX_VALIDITY_DAYS ? v : DEFAULT_VALIDITY_DAYS;
}
// זיכוי שאפשר להשתמש בו עכשיו
const usable = (d, now) => d.status === 'active' && (ag(d.remaining) || 0) > 0 && Date.parse(d.expiresAt || '') > now;

// =====================================================================================
// saveCreditRule – מנהל בלבד. קלט: { ruleId? (עדכון), name, kind: 'amount' | 'percent', value, validityDays?, active? }
// =====================================================================================
async function saveCreditRule(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['ruleId', 'name', 'kind', 'value', 'validityDays', 'active']);
  const ruleId = input.ruleId == null ? null : U.id(input.ruleId, 'תבנית');
  const name = wrap(() => C.str(input.name, 'שם התבנית', { required: true, max: 100 }));
  if (!KINDS.includes(input.kind)) throw U.bad(`סוג: ${KINDS.join(' / ')}`, 'bad-kind');
  let value;
  if (input.kind === 'percent') { percentBp(input.value); value = input.value; } else {
    const a = wrap(() => parseMoney(input.value, 'סכום (₪)', { allowZero: false }));
    if (a > MAX_GRANT_AG) throw U.bad(`סכום: עד ${sh(MAX_GRANT_AG)} ₪`, 'too-much');
    value = sh(a);
  }
  const validityDays = input.validityDays == null ? null : daysOf(input.validityDays, 'תוקף');
  if (input.active != null && typeof input.active !== 'boolean') throw U.bad('פעילה: כן או לא', 'bad-input');
  const db = getFirestore();
  const ref = ruleId ? db.doc('credit_rules/' + ruleId) : db.collection('credit_rules').doc();
  const at = iso(clock.now());
  const doc = { name, kind: input.kind, value, validityDays, active: input.active !== false, updatedAt: at, updatedBy: who.uid };
  const created = await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    if (ruleId && !old.exists) throw new HttpsError('not-found', 'התבנית לא נמצאה', { reason: 'no-rule' });
    const demo = old.exists ? (old.get('isDemo') === true ? { isDemo: true } : {}) : await demoMark(db, tx);
    tx.set(ref, Object.assign({}, doc, demo));
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: old.exists ? 'credit_rule_update' : 'credit_rule_create', target: 'credit_rules/' + ref.id, before: old.exists ? old.data() : null, after: doc, at });
    return !old.exists;
  });
  return { ruleId: ref.id, created };
}

// =====================================================================================
// grantCredit – מנהל בלבד. קלט: { customerUid, reason, amount? | ruleId? (+ orderId לתבנית אחוז), validityDays? }
// פלט: { creditId, amount, expiresAt }
// =====================================================================================
async function grantCredit(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['customerUid', 'amount', 'ruleId', 'orderId', 'reason', 'validityDays', 'requestId']);
  // סבב 2: requestId (לא חובה) – מזהה בקשה מהאפליקציה. אותה בקשה פעמיים (רשת שחוזרת על עצמה) ← אותו זיכוי, ולא שניים
  const requestId = input.requestId == null ? null : (typeof input.requestId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(input.requestId) ? input.requestId : null);
  if (input.requestId != null && !requestId) throw U.bad('מזהה בקשה לא תקין', 'bad-input');
  const customerUid = U.id(input.customerUid, 'לקוח');
  const reason = wrap(() => C.str(input.reason, 'סיבה', { required: true, max: 200 }));
  if ((input.amount == null) === (input.ruleId == null)) throw U.bad('צריך סכום, או תבנית – אחד מהם', 'amount-or-rule');
  const db = getFirestore();
  const now = clock.now();
  const cust = await db.doc('customers/' + customerUid).get();
  if (!cust.exists || !CUSTOMER_TYPES.includes(cust.get('type'))) throw new HttpsError('not-found', 'הלקוח לא נמצא', { reason: 'no-customer' });
  let amountAg; let days = null; let ruleId = null; let orderId = null;
  if (input.ruleId != null) {
    ruleId = U.id(input.ruleId, 'תבנית');
    const r = await db.doc('credit_rules/' + ruleId).get();
    if (!r.exists || r.get('active') !== true) throw pre('התבנית לא קיימת או לא פעילה', 'no-rule');
    days = Number.isInteger(r.get('validityDays')) ? r.get('validityDays') : null;
    if (r.get('kind') === 'percent') {
      if (input.orderId == null) throw U.bad('תבנית באחוזים – צריך לבחור הזמנה של הלקוח', 'order-required');
      orderId = U.id(input.orderId, 'הזמנה');
      const [o, p] = await Promise.all([db.doc('orders/' + orderId).get(), db.doc(`orders/${orderId}/order_pricing/main`).get()]);
      if (!o.exists || o.get('customerUid') !== customerUid || !p.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה אצל הלקוח הזה', { reason: 'no-order' });
      // האחוז – מסכום המוצרים (בלי משלוח), חצי אגורה ומעלה – כלפי מעלה
      amountAg = Math.round(((ag(p.get('subtotal')) || 0) * percentBp(r.get('value'))) / 10000);
    } else {
      amountAg = ag(r.get('value'));
    }
  } else {
    if (input.orderId != null) throw U.bad('הזמנה – רק עם תבנית באחוזים', 'bad-input');
    amountAg = wrap(() => parseMoney(input.amount, 'סכום (₪)', { allowZero: false }));
  }
  if (!Number.isInteger(amountAg) || amountAg <= 0) throw U.bad('סכום הזיכוי יצא 0', 'zero-amount');
  if (amountAg > MAX_GRANT_AG) throw U.bad(`זיכוי אחד – עד ${sh(MAX_GRANT_AG)} ₪`, 'too-much');
  if (input.validityDays != null) days = daysOf(input.validityDays, 'תוקף');
  if (days === null) days = await defaultValidityDays(db);
  const at = iso(now);
  const ref = requestId ? db.doc('credits/g_' + requestId) : db.collection('credits').doc();
  const doc = Object.assign({
    customerUid, amount: sh(amountAg), remaining: sh(amountAg), reason, status: 'active', expiresAt: iso(now + days * DAY),
    ruleId, orderId, grantedBy: who.uid, createdAt: at, updatedAt: at,
  }, await demoMark(db));
  const res = await db.runTransaction(async (tx) => {
    const old = await tx.get(ref);
    if (old.exists) {
      if (old.get('customerUid') !== customerUid || old.get('grantedBy') !== who.uid) throw pre('מזהה הבקשה כבר שימש לזיכוי אחר', 'request-id-used');
      return { creditId: ref.id, amount: old.get('amount'), expiresAt: old.get('expiresAt'), duplicate: true };
    }
    tx.create(ref, doc);
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'credit_grant', target: 'credits/' + ref.id, before: null, after: { customerUid, amount: doc.amount, expiresAt: doc.expiresAt, ruleId, orderId, reason }, at });
    return { creditId: ref.id, amount: doc.amount, expiresAt: doc.expiresAt };
  });
  return res;
}

// =====================================================================================
// revokeCredit – מנהל בלבד. קלט: { creditId, reason }. היתרה שנשארה ← 0, המצב ← revoked. מה שכבר נוצל – לא משתנה.
// =====================================================================================
async function revokeCredit(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['creditId', 'reason']);
  const creditId = U.id(input.creditId, 'זיכוי');
  const reason = wrap(() => C.str(input.reason, 'סיבה', { required: true, max: 200 }));
  const db = getFirestore();
  const ref = db.doc('credits/' + creditId);
  const at = iso(clock.now());
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'הזיכוי לא נמצא', { reason: 'no-credit' });
    const rem = ag(s.get('remaining')) || 0;
    if (s.get('status') !== 'active' || rem <= 0) throw pre('אין יתרה פעילה בזיכוי הזה', 'not-active');
    tx.update(ref, { remaining: 0, status: 'revoked', revokedAmount: sh(rem), revokedAt: at, revokedBy: who.uid, revokeReason: reason, updatedAt: at });
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'credit_revoke', target: 'credits/' + creditId, before: { remaining: sh(rem), status: 'active' }, after: { remaining: 0, status: 'revoked', reason }, at });
    return { creditId, revokedAmount: sh(rem) };
  });
}

// =====================================================================================
// יתרה (קריאה רגילה – להצעת המחיר), ובטרנזקציה (ליצירת ההזמנה)
// =====================================================================================
const creditsQuery = (db, uid) => db.collection('credits').where('customerUid', '==', uid).where('status', '==', 'active').limit(MAX_CREDITS_READ);
function usableSorted(docs, now) {
  return docs.filter((d) => usable(d.data(), now))
    .sort((a, b) => String(a.get('expiresAt')).localeCompare(String(b.get('expiresAt'))) || a.id.localeCompare(b.id));
}
const balanceOf = (docs) => docs.reduce((s, d) => s + (ag(d.get('remaining')) || 0), 0);

function assertCanUse(buyer, paymentTerms) {
  if (!buyer || !buyer.uid) throw pre('יתרת זיכוי – רק אחרי כניסה לחשבון', 'credit-login-required');
  if (paymentTerms === 'deferred') throw pre('בתשלום שוטף אין שימוש ביתרת זיכוי. פנו לשירות הלקוחות', 'credit-deferred');
}
// לתצוגה בהצעת המחיר (getCheckoutQuote עם useCredit): q מ-checkout.computeQuote (אגורות)
async function quoteCredit(db, buyer, q) {
  assertCanUse(buyer, q.paymentTerms);
  const docs = usableSorted((await creditsQuery(db, buyer.uid).get()).docs, clock.now());
  const balance = balanceOf(docs);
  const applied = Math.min(balance, q.subtotal);
  // סבב 2: משלוח שעוד לא נקבע (אזור עם מחיר ידני) – shippingPending: הסכום לתשלום לא כולל את המשלוח, והוא ייגבה אחר כך
  return Object.assign({ creditBalance: sh(balance), creditApplied: sh(applied), amountDue: sh(q.total - applied) }, q.shipping && q.shipping.fee === null ? { shippingPending: true } : {});
}

// כתיבת ההזמנה החדשה עם זיכוי (checkout.placeOrder, useCredit). אותן כתיבות כמו ב-batch, אבל בטרנזקציה אחת עם:
//   קריאת הזיכויים הפעילים ← כמה לנצל (עד סכום המוצרים, בלי משלוח) ← הורדה מהיתרה ← creditUsed בהזמנה.
// ctx: { uid, orderRef, subtotalAg, totalAg, shippingKnown, at, couponId, useCouponTx, couponErr }
// אחרי commit: writer.result = { usedAg, dueAg, received }
function orderWriter(db, ctx) {
  const ops = [];
  const w = {
    result: null,
    set(ref, data) { ops.push([ref, data]); return w; },
    async commit() {
      const pricingPath = ctx.orderRef.path + '/order_pricing/main';
      const eventsPath = ctx.orderRef.path + '/order_events/';
      const res = await db.runTransaction(async (tx) => {
        const now = clock.now();
        const docs = usableSorted((await tx.get(creditsQuery(db, ctx.uid))).docs, now);
        let left = Math.min(balanceOf(docs), ctx.subtotalAg);
        const usedAg = left;
        const dueAg = ctx.totalAg - usedAg;
        // סבב 2: "התקבלה" בלי דף תשלום רק כשמחיר המשלוח כבר ידוע. משלוח ידני שעוד לא נקבע – המסלול הרגיל (דף תשלום / מסגרת)
        const received = usedAg > 0 && dueAg === 0 && ctx.shippingKnown !== false;
        // הזיכוי מכסה הכול: אין דף תשלום, ולכן הקופון (אם יש) נספר כאן – כמו בשוטף (5.1)
        if (received && ctx.couponId && !(await ctx.useCouponTx(tx, db, ctx.couponId))) throw ctx.couponErr('הקופון כבר נוצל עד הסוף. אפשר להזמין בלי הקופון', 'coupon-used-up');
        const uses = [];
        for (const d of docs) {
          if (left <= 0) break;
          const rem = ag(d.get('remaining'));
          const take = Math.min(rem, left);
          left -= take;
          uses.push({ creditId: d.id, amount: sh(take) });
          tx.update(d.ref, { remaining: sh(rem - take), status: rem - take === 0 ? 'used' : 'active', updatedAt: ctx.at });
        }
        // עותק חדש בכל ניסיון של הטרנזקציה (Firestore מריץ אותה שוב כשמסמך השתנה – והסכום יכול להשתנות)
        const orderPatch = usedAg > 0 ? Object.assign({ creditUsed: sh(usedAg) }, received ? { status: 'received', receivedAt: ctx.at } : {}) : null;
        for (const [ref, data] of ops) {
          let d = data;
          if (orderPatch && ref.path === ctx.orderRef.path) d = Object.assign({}, data, orderPatch);
          else if (usedAg > 0 && ref.path === pricingPath) d = Object.assign({}, data, { creditUsed: sh(usedAg), creditUses: uses });
          else if (received && ref.path.startsWith(eventsPath) && data.type === 'status' && data.fromStatus === null) d = Object.assign({}, data, { toStatus: 'received', visibility: 'customer', data: { payment: 'credit' } });
          tx.set(ref, d);
        }
        return { usedAg, dueAg, received, orderPatch };
      });
      // ההזמנה שבזיכרון (checkout.placeOrder משתמש בה אחרי השמירה) – לפי הניסיון שנשמר בפועל
      const o = ops.find(([ref]) => ref.path === ctx.orderRef.path);
      if (o && res.orderPatch) Object.assign(o[1], res.orderPatch);
      w.result = res;
      return res;
    },
  };
  return w;
}

// הסכום לתשלום בכרטיס בזמן ההזמנה (דף התשלום, המסגרת): total פחות creditUsed. בלי זיכוי – total, בדיוק כמו קודם.
function dueAg(pricing) {
  return (ag(pricing.total) || 0) - (ag(pricing.creditUsed) || 0);
}

// =====================================================================================
// החזרה ליתרה – בתוך טרנזקציה של מי שקורא. קודם prepareReturn (קריאות, לפני כל כתיבה), אחר כך writeReturn.
// =====================================================================================
// order: הנתונים של orders/{id}. pricing: snapshot של order_pricing/main (אם כבר נקרא), אחרת נקרא כאן.
async function prepareReturn(tx, db, orderRef, order, pricingSnap) {
  if (!order || !(typeof order.creditUsed === 'number' && order.creditUsed > 0)) return null;
  const p = pricingSnap || await tx.get(db.doc(orderRef.path + '/order_pricing/main'));
  if (!p.exists || p.get('creditReturnedAt')) return null;
  const uses = Array.isArray(p.get('creditUses')) ? p.get('creditUses') : [];
  if (!uses.length) return null;
  const snaps = await Promise.all(uses.map((u) => tx.get(db.doc('credits/' + u.creditId))));
  return { pRef: p.ref, orderRef, uses, snaps, usedAg: ag(p.get('creditUsed')) || 0 };
}
// מחזיר amountAg מתוך uses, מהאחרון לראשון. מחזיר את רשימת uses החדשה (מה שנשאר מנוצל)
function giveBack(tx, prep, amountAg, at, now) {
  let left = amountAg;
  const out = prep.uses.map((u) => ({ creditId: u.creditId, amount: u.amount }));
  for (let i = out.length - 1; i >= 0 && left > 0; i--) {
    const take = Math.min(ag(out[i].amount) || 0, left);
    if (take <= 0) continue;
    left -= take;
    out[i].amount = sh((ag(out[i].amount) || 0) - take);
    const s = prep.snaps[i];
    if (!s || !s.exists) continue; // זיכוי שנמחק – אין לאן להחזיר (לא אמור לקרות; המחיקה רק בשרת)
    const upd = { remaining: sh((ag(s.get('remaining')) || 0) + take), status: 'active', updatedAt: at };
    const exp = Date.parse(s.get('expiresAt') || '');
    if (!(exp > now)) upd.expiresAt = iso(now + RETURN_GRACE_DAYS * DAY); // התוקף עבר בינתיים – עוד RETURN_GRACE_DAYS ימים (כלל 7)
    tx.update(s.ref, upd);
  }
  return out.filter((u) => (ag(u.amount) || 0) > 0);
}
// ביטול: כל מה שנוצל חוזר. מסמן creditReturned / creditReturnedAt (כך החזרה קורית פעם אחת בלבד)
function writeReturn(tx, prep, at, reason) {
  if (!prep) return 0;
  giveBack(tx, prep, prep.usedAg, at, Date.parse(at));
  tx.update(prep.pRef, { creditReturned: sh(prep.usedAg), creditReturnedAt: at, creditReturnReason: reason || null });
  return prep.usedAg;
}
// חיוב (confirmStock): אם סכום המוצרים קטן ממה שנוצל – ההפרש חוזר ליתרה, ו-creditUsed יורד לסכום שנוצל בפועל
function writeExcess(tx, prep, appliedAg, at) {
  if (!prep || appliedAg >= prep.usedAg) return 0;
  const excess = prep.usedAg - appliedAg;
  const uses = giveBack(tx, prep, excess, at, Date.parse(at));
  tx.update(prep.pRef, { creditUsed: sh(appliedAg), creditUses: uses, creditExcessReturned: sh(excess), creditExcessReturnedAt: at });
  tx.update(prep.orderRef, { creditUsed: sh(appliedAg) });
  return excess;
}

// =====================================================================================
// expireCredits(db, now) – מתוך scheduledAlerts. זיכוי פעיל שעבר התוקף שלו: היתרה ← 0, המצב ← expired, expiredAmount = היתרה.
// כל זיכוי נקרא שוב בטרנזקציה: אם נוצל בינתיים – פג רק מה שנשאר באמת (לא דורסים ניצול). אינדקס: credits (status, expiresAt).
// =====================================================================================
async function expireCredits(db, now, limit) {
  const t = Number.isFinite(now) ? now : clock.now();
  const max = Number.isInteger(limit) ? limit : 500;
  const q = await db.collection('credits').where('status', '==', 'active').where('expiresAt', '<=', iso(t)).orderBy('expiresAt').limit(max).get();
  if (_hooks.afterExpireQuery) await _hooks.afterExpireQuery(q.docs.map((d) => d.id));
  let expired = 0; let errors = 0;
  for (const d of q.docs) {
    const r = await db.runTransaction(async (tx) => {
      const s = await tx.get(d.ref);
      if (!s.exists || s.get('status') !== 'active' || !(Date.parse(s.get('expiresAt') || '') <= t)) return false;
      const rem = ag(s.get('remaining')) || 0;
      const at = iso(t);
      tx.update(d.ref, rem > 0 ? { status: 'expired', expiredAmount: sh(rem), remaining: 0, expiredAt: at, updatedAt: at } : { status: 'used', updatedAt: at });
      return rem > 0;
    }).catch((e) => { errors++; console.error('expireCredits: credit ' + d.id + ' failed: ' + String((e && (e.code || e.message)) || e).slice(0, 200)); return false; }); // סבב 2: לא בולעים
    if (r) expired++;
  }
  return { expired, scanned: q.size, errors };
}

module.exports = {
  grantCredit, revokeCredit, saveCreditRule, expireCredits,
  quoteCredit, assertCanUse, orderWriter, dueAg, prepareReturn, writeReturn, writeExcess,
  CREDIT_LABEL, DEFAULT_VALIDITY_DAYS, RETURN_GRACE_DAYS, MAX_GRANT_AG, clock, _hooks,
};
