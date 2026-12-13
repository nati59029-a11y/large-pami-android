'use strict';
// שלב 2.4: שוטף מלא לסיטונאי (אפיון 6.5; תוכנית שלב 2: ה2, ה9, ה10).
//   onDeferredDelivered – "נמסרה" בשוטף (נקרא מ-orderFlow.changeStatus): חשבונית מס (tax_invoice) עם dueDate,
//                         ותזכורות התשלום עוברות לתאריך החשבונית (orders.paymentDueDate). הזמנה ישנה בלי deferredDays – מהתנאים.
//   markDeferredPaid    – "התקבל תשלום" (מנהל): ההזמנה והחשבונית מסומנות "שולם", מופקת קבלה (receipt, ה2), הודעה ללקוח
//                         (payment_received), והחסימה מחושבת מחדש.
//   runOverdueCheck     – המשימה היומית overdueCheck: חשבונית שעבר מועדה (ועוד ימי החסד) ← "לגבות" (to_collect) והתראה למנהל.
//   recomputeAccount    – לכל לקוח: חסימה (orderBlock) – "לגבות" או מעל creditLimit – ושחרור אוטומטי, ו"יתרה לתשלום".
//   afterDeferredCredit – שוטף שבוטל אחרי המסירה: החשבונית זוכתה (credited) ולא נגבית.
//   balanceOf           – "יתרה לתשלום": אותה פונקציה לאזור האישי (wholesale_terms) ולדוח המנהל (getReports).
//
// עקרונות:
// 1. סכומים באגורות שלמות בחישוב; במסד בשקלים (2 ספרות), כמו בכל המערכת. ב-orders אין סכומים (חוזה 1.3):
//    הסכום ששולם נשמר בחשבונית וב-order_pricing (paidAmount), ולא ב-orders.
// 2. תאריכים לפי שעון ישראל (Asia/Jerusalem). מועד תשלום הוא תאריך (YYYY-MM-DD), ולכן מעבר שעון לא משנה אותו.
// 3. כל כתיבה של מצב – בטרנזקציה שקוראת מחדש את המצב (לא כותבים על מצב שהשתנה בזמן ההמתנה). פעמיים = פעם אחת.
// 4. כל מעבר נרשם (order_events / audit_log) וקורא ל-notifyOrderEvent לפי הממשק של 2.1. תוכן ההודעה – שלב 2.5.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const { FieldError, parseMoney } = require('./money');
const PR = require('./pricing');
const OF = require('./orderFlow');

const OM = () => require('./orderMoney'); // טעינה מאוחרת – orderMoney טוען את הקובץ הזה בביטול
const sh = PR.toShekels;
const ag = PR.fromShekels;
const iso = (ms) => new Date(ms).toISOString();
const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
const demoOf = (o) => (o && o.isDemo === true ? { isDemo: true } : {});
const fail = (msg, reason) => new HttpsError('failed-precondition', msg, { reason });

const IL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDate = (ms) => IL_DATE.format(new Date(ms));
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

const TAX_RE = /^tax_invoice_\d+$/;
const taxIdOf = (order) => (Array.isArray(order && order.invoiceIds) ? order.invoiceIds : []).find((x) => TAX_RE.test(String(x))) || null;
const UNPAID = ['open', 'to_collect'];
// סיבות חסימה שהשרת הזה קובע ומשחרר. חסימה עם סיבה אחרת (או בלי סיבה) לא נוגעים בה.
const BLOCK_REASONS = ['overdue_payment', 'credit_limit'];
const PAID_METHODS = ['transfer', 'check', 'cash', 'other'];

// =====================================================================================
// "יתרה לתשלום" – פונקציה טהורה, אחת לכל המסכים. invoices: מסמכי invoices של הלקוח (עם id).
// → { openBalance, overdueBalance /* ₪ */, nextDueDate, openInvoiceIds, overdueInvoiceIds, openAg, overdueAg /* אגורות */ }
// =====================================================================================
function balanceOf(invoices) {
  let open = 0; let overdue = 0; let next = null;
  const openIds = []; const overdueIds = [];
  for (const i of invoices || []) {
    if (!i || i.docType !== 'tax_invoice' || !UNPAID.includes(i.paymentStatus)) continue;
    const a = ag(i.total) || 0;
    open += a; openIds.push(i.id);
    if (i.paymentStatus === 'to_collect') { overdue += a; overdueIds.push(i.id); }
    if (typeof i.dueDate === 'string' && (!next || i.dueDate < next)) next = i.dueDate;
  }
  return { openBalance: sh(open), overdueBalance: sh(overdue), nextDueDate: next, openInvoiceIds: openIds.sort(), overdueInvoiceIds: overdueIds.sort(), openAg: open, overdueAg: overdue };
}
const taxInvoicesQuery = (db, uid) => db.collection('invoices').where('buyerUid', '==', uid).where('docType', '==', 'tax_invoice');

// =====================================================================================
// recomputeAccount(db, uid, at, actor?) – חסימה ושחרור, ו"יתרה לתשלום" ב-wholesale_terms/{uid}.
//   חסום אם: יש חשבונית "לגבות" (overdue_payment), או שהיתרה הפתוחה גבוהה מ-creditLimit (credit_limit, הנחה – פרק 6.5).
//   משוחרר אוטומטית כשאין סיבה (כל החשבוניות שעבר מועדן סומנו "התקבל", והיתרה מתחת לתקרה).
//   כותב רק כשמשהו השתנה – הרצה חוזרת לא יוצרת רשומות כפולות. → { active, reason, change: 'blocked'|'released'|'updated'|null, balance }
// =====================================================================================
async function recomputeAccount(db, uid, at, actor) {
  if (!uid) return null;
  const cRef = db.doc('customers/' + uid);
  const tRef = db.doc('wholesale_terms/' + uid);
  const res = await db.runTransaction(async (tx) => {
    const [c, t, q] = await Promise.all([tx.get(cRef), tx.get(tRef), tx.get(taxInvoicesQuery(db, uid))]);
    if (!c.exists) return null;
    const list = q.docs.map((d) => Object.assign({ id: d.id }, d.data()));
    const bal = balanceOf(list);
    const limit = t.exists && typeof t.get('creditLimit') === 'number' ? ag(t.get('creditLimit')) : null;
    let reason = null; let ids = [];
    if (bal.overdueInvoiceIds.length) { reason = 'overdue_payment'; ids = bal.overdueInvoiceIds; } else if (limit !== null && bal.openAg > limit) { reason = 'credit_limit'; ids = bal.openInvoiceIds; }
    const cur = c.get('orderBlock') || null;
    const curActive = !!cur && cur.active === true;
    const ours = !curActive || BLOCK_REASONS.includes(cur.reason);
    let change = null; let block = cur;
    if (ours && reason && (!curActive || cur.reason !== reason || JSON.stringify(cur.invoiceIds || []) !== JSON.stringify(ids))) {
      const isNew = !curActive || cur.reason !== reason;
      block = { active: true, reason, since: isNew ? at : cur.since, invoiceIds: ids };
      tx.update(cRef, { orderBlock: block });
      change = isNew ? 'blocked' : 'updated';
      if (isNew) tx.set(db.collection('audit_log').doc(), { actorUid: (actor && actor.uid) || null, action: 'order_block', target: 'customers/' + uid, before: cur ? { active: curActive, reason: cur.reason || null } : null, after: { active: true, reason, invoiceIds: ids, openBalance: bal.openBalance }, at });
    } else if (ours && !reason && curActive) {
      block = { active: false, reason: cur.reason, since: cur.since || null, invoiceIds: [], releasedAt: at };
      tx.update(cRef, { orderBlock: block });
      change = 'released';
      tx.set(db.collection('audit_log').doc(), { actorUid: (actor && actor.uid) || null, action: 'order_unblock', target: 'customers/' + uid, before: { active: true, reason: cur.reason || null }, after: { active: false, openBalance: bal.openBalance }, at });
    }
    if (t.exists && (t.get('openBalance') !== bal.openBalance || t.get('overdueBalance') !== bal.overdueBalance || (t.get('nextDueDate') || null) !== bal.nextDueDate)) {
      tx.update(tRef, { openBalance: bal.openBalance, overdueBalance: bal.overdueBalance, nextDueDate: bal.nextDueDate, balanceUpdatedAt: at });
    }
    // התראה למנהל על חסימה ועל שחרור – דרך הוו של 2.1, על ההזמנה של החשבונית הראשונה ברשימה
    const about = (change === 'blocked' ? ids : (change === 'released' ? (cur.invoiceIds || []) : [])).map((id) => list.find((x) => x.id === id)).find(Boolean)
      || (change === 'released' ? list[0] : null);
    if ((change === 'blocked' || change === 'released') && about && about.orderId) {
      OF.notifyOrderEvent(Object.assign({ id: about.orderId, customerUid: uid }, demoOf(about)), change === 'blocked' ? 'order_blocked' : 'order_unblocked', { tx, db, at });
    }
    return { active: !!(block && block.active), reason: block ? block.reason || null : null, change, balance: bal };
  });
  return res;
}

// =====================================================================================
// "נמסרה" בשוטף (ה10): חשבונית מס עם dueDate = תאריך החשבונית (שעון ישראל) + ימי השוטף של ההזמנה.
// הזמנה משלב 1 בלי deferredDays – ימי השוטף מהתנאים הנוכחיים של הלקוח. התזכורות (checkout.runPaymentReminders) עוברות
// ל-paymentDueDate, ומתחילות מחדש (paymentRemindersSent = []). נקרא אחרי שהמעבר נשמר; כישלון לא מבטל את המסירה
// (התראה למנהל, invoice_failed – כמו בחיוב). אם כבר סומן "התקבל תשלום" לפני המסירה – afterTaxInvoice / settlePaidInvoice.
// =====================================================================================
async function onDeferredDelivered(db, order, actor, at) {
  const ref = db.doc('orders/' + order.id);
  const s = await ref.get();
  if (!s.exists || s.get('paymentTerms') !== 'deferred') return null;
  let o = Object.assign({ id: s.id }, s.data());
  if (!Number.isInteger(o.deferredDays) && o.customerUid) {
    const t = await db.doc('wholesale_terms/' + o.customerUid).get();
    const dd = t.exists ? t.get('deferredDays') : null;
    if (Number.isInteger(dd) && dd >= 0) { await ref.update({ deferredDays: dd }); o = Object.assign(o, { deferredDays: dd }); }
  }
  const inv = await OM().issueInvoiceSafe(db, o, 'tax_invoice', { actorUid: actor && actor.uid }, at);
  let settled = null;
  if (inv.invoiceId) settled = await afterTaxInvoice(db, o.id, inv.invoiceId, actor, at);
  else await recomputeAccount(db, o.customerUid, at, actor);
  return { invoiceId: inv.invoiceId, error: inv.error, receiptId: settled ? settled.receiptId : null, mismatch: settled ? settled.mismatch : false };
}

// =====================================================================================
// סבב 2, ליקוי 1: אחרי כל הפקה של חשבונית מס בשוטף – במסירה, ידנית (issueInvoiceCall), או ביישור ב-markDeferredPaid / overdueCheck.
//   1. orders.paymentDueDate = dueDate של החשבונית, והתזכורות מתחילות מחדש (רק אם המועד השתנה).
//   2. ההזמנה כבר סומנה "התקבל" ← settlePaidInvoice: החשבונית "שולם" וקבלה. 3. החסימה והיתרה מחושבות מחדש.
// =====================================================================================
async function afterTaxInvoice(db, orderId, invoiceId, actor, at) {
  const ref = db.doc('orders/' + orderId);
  const [o, i] = await Promise.all([ref.get(), db.doc('invoices/' + invoiceId).get()]);
  if (!o.exists || !i.exists || o.get('paymentTerms') !== 'deferred') return null;
  if (o.get('paymentDueDate') !== i.get('dueDate')) await ref.update({ paymentDueDate: i.get('dueDate') || null, paymentRemindersSent: [] });
  const settled = o.get('paymentStatus') === 'paid' ? await settlePaidInvoice(db, orderId, invoiceId, at) : { receiptId: null, mismatch: false };
  await recomputeAccount(db, o.get('customerUid'), at, actor);
  return settled;
}

// =====================================================================================
// settlePaidInvoice – הזמנה שכבר סומנה "התקבל", וחשבונית המס שלה עדיין לא "שולם" (שולם לפני המסירה, או חשבונית ידנית).
// סבב 2, ליקוי 2: משווים את הסכום ששולם (order_pricing.paidAmount) לסכום החשבונית. הפרש ← אין "שולם" ואין קבלה אוטומטית,
// רשומה ביומן ל-manager והתראה למנהל (paid_amount_mismatch), פעם אחת לכל חשבונית (paidMismatchAt).
// הזמנה שסומנה "התקבל" בשלב 1 (בלי paidAmount) – מתקבלת כתשלום מלא. → { receiptId, mismatch }
// =====================================================================================
async function settlePaidInvoice(db, orderId, invoiceId, at) {
  const ref = db.doc('orders/' + orderId);
  const invRef = db.doc('invoices/' + invoiceId);
  const r = await db.runTransaction(async (tx) => {
    const [o, i, p] = await Promise.all([tx.get(ref), tx.get(invRef), tx.get(db.doc(`orders/${orderId}/order_pricing/main`))]);
    if (!o.exists || !i.exists || o.get('paymentStatus') !== 'paid' || !UNPAID.includes(i.get('paymentStatus'))) return null;
    const order = Object.assign({ id: o.id }, o.data());
    const paid = p.exists ? ag(p.get('paidAmount')) : null;
    if (paid !== null && paid !== ag(i.get('total'))) {
      if (i.get('paidMismatchAt')) return { order, mismatch: true, notify: false };
      tx.update(invRef, { paidMismatchAt: at });
      tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'paid_amount_mismatch', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { invoiceId }, visibility: 'manager' }, demoOf(order)));
      tx.set(db.collection('audit_log').doc(), { actorUid: null, action: 'paid_amount_mismatch', target: 'invoices/' + invoiceId, before: null, after: { paidAmount: sh(paid), invoiceTotal: i.get('total') }, at });
      OF.notifyOrderEvent(order, 'paid_amount_mismatch', { tx, db, at });
      return { order, mismatch: true, notify: true };
    }
    tx.update(invRef, { paymentStatus: 'paid', paidAt: order.paidAt || null, paidAmount: i.get('total'), paidMethod: order.paidMethod || null, paidMarkedBy: order.paidMarkedBy || null, paidMarkedAt: (p.exists && p.get('paidMarkedAt')) || at });
    return { order, mismatch: false };
  });
  if (!r) return { receiptId: null, mismatch: false };
  if (r.mismatch) return { receiptId: null, mismatch: true };
  const rc = await OM().issueInvoiceSafe(db, r.order, 'receipt', { actorUid: r.order.paidMarkedBy || null }, at);
  if (rc.invoiceId) await OF.notifyOrderEvent(r.order, 'receipt_issued', { db, at }).catch(() => {});
  return { receiptId: rc.invoiceId, mismatch: false };
}

// =====================================================================================
// markDeferredPaid – מנהל. "התקבל תשלום" (פרק 6.5, סעיף 2).
// קלט: { orderId, paidAt?: 'YYYY-MM-DD' (לא בעתיד; ברירת מחדל – היום), paidMethod?: transfer|check|cash|other, paidAmount?: ₪ }
//   paidAmount (לא חובה): אם נשלח – חייב להיות בדיוק הסכום לתשלום. תשלום חלקי עוד לא נתמך ('partial-amount', דורש החלטה).
// כותב: orders (paymentStatus, paidAt, paidMethod, paidMarkedBy – בלי סכום), order_pricing (paidAmount, paidMarkedAt – ליום ההכנסה),
//   invoices/{tax_invoice} (paymentStatus='paid', paid*), order_events, audit_log. אחר כך: קבלה (receipt) והחסימה מחושבת מחדש.
// לפני המסירה (אין חשבונית עדיין): רק הסימון; החשבונית והקבלה יופקו במסירה.
// פלט: { orderId, paymentStatus: 'paid', alreadyPaid, invoiceId, receiptId, orderBlock: { active, reason } | null }
// =====================================================================================
async function markDeferredPaid(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['orderId', 'paidAt', 'paidMethod', 'paidAmount'].includes(k)) throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const orderId = U.id(input.orderId, 'הזמנה');
  const now = OF.clock.now();
  const today = ilDate(now);
  let paidAt = today;
  if (input.paidAt != null) {
    if (typeof input.paidAt !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.paidAt) || Number.isNaN(Date.parse(input.paidAt + 'T00:00:00Z')) || input.paidAt > today) throw U.bad('תאריך התשלום: YYYY-MM-DD, לא בעתיד', 'bad-date');
    paidAt = input.paidAt;
  }
  if (input.paidMethod != null && !PAID_METHODS.includes(input.paidMethod)) throw U.bad(`אמצעי תשלום: ${PAID_METHODS.join(' / ')}`, 'bad-method');
  let paidAg = null;
  if (input.paidAmount != null) { try { paidAg = parseMoney(input.paidAmount, 'סכום', { allowZero: false }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-amount'); throw e; } }
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const pRef = db.doc(`orders/${orderId}/order_pricing/main`);
  const at = iso(now);
  const res = await db.runTransaction(async (tx) => {
    const o = await tx.get(ref);
    if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    if (o.get('paymentTerms') !== 'deferred') throw new HttpsError('failed-precondition', 'זו לא הזמנה בשוטף', { reason: 'not-deferred' });
    if (o.get('status') === 'cancelled') throw new HttpsError('failed-precondition', 'ההזמנה בוטלה', { reason: 'cancelled' });
    const order = Object.assign({ id: o.id }, o.data());
    const taxId = taxIdOf(order);
    const [p, i] = await Promise.all([tx.get(pRef), taxId ? tx.get(db.doc('invoices/' + taxId)) : Promise.resolve(null)]);
    if (o.get('paymentStatus') === 'paid') return { order, taxId, already: true };
    if (i && i.exists && i.get('paymentStatus') === 'credited') throw fail('החשבונית זוכתה (ההזמנה בוטלה) – אין מה לגבות', 'credited');
    const dueAg = i && i.exists ? ag(i.get('total')) : (p.exists ? ag(p.get('total')) : null);
    if (paidAg !== null && dueAg !== null && paidAg !== dueAg) throw fail(`הסכום לתשלום הוא ${sh(dueAg).toFixed(2)} ₪. תשלום חלקי עוד לא נתמך – מסמנים "התקבל" רק על הסכום המלא`, 'partial-amount');
    const upd = { paymentStatus: 'paid', paidAt, paidMethod: input.paidMethod || null, paidMarkedBy: who.uid };
    tx.update(ref, upd);
    if (p.exists) tx.update(pRef, { paidAmount: dueAg === null ? null : sh(dueAg), paidMarkedAt: at });
    if (i && i.exists) tx.update(i.ref, { paymentStatus: 'paid', paidAt, paidAmount: sh(dueAg), paidMethod: input.paidMethod || null, paidMarkedBy: who.uid, paidMarkedAt: at });
    tx.set(subc(ref, 'order_events').doc(), Object.assign({ type: 'payment', action: 'deferred_paid', fromStatus: o.get('status'), toStatus: o.get('status'), actorUid: who.uid, actorRole: 'manager', at, data: { result: 'manual_paid', paidAt, invoiceId: taxId }, visibility: 'customer' }, demoOf(order)));
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'deferred_paid', target: 'orders/' + orderId, before: { paymentStatus: o.get('paymentStatus') || null }, after: Object.assign({}, upd, { paidAmount: dueAg === null ? null : sh(dueAg), invoiceId: taxId }), at });
    return { order: Object.assign(order, upd), taxId, already: false };
  });
  if (res.already) {
    // סבב 2, ליקוי 1: כבר שולם, אבל חשבונית המס עדיין פתוחה (למשל הופקה ידנית אחרי הסימון) – מיישרים, ומחשבים מחדש את החסימה
    const settled = res.taxId ? await settlePaidInvoice(db, orderId, res.taxId, at) : { receiptId: null, mismatch: false };
    const acct = await recomputeAccount(db, res.order.customerUid, at, who);
    const ids = Array.isArray(res.order.invoiceIds) ? res.order.invoiceIds : [];
    return {
      orderId, paymentStatus: 'paid', alreadyPaid: true, invoiceId: res.taxId, receiptId: settled.receiptId || ids.find((x) => /^receipt_\d+$/.test(String(x))) || null,
      mismatch: settled.mismatch, orderBlock: acct ? { active: acct.active, reason: acct.reason } : null,
    };
  }
  let receiptId = null;
  if (res.taxId) receiptId = (await OM().issueInvoiceSafe(db, res.order, 'receipt', { actorUid: who.uid }, at)).invoiceId;
  // הודעה ללקוח על כל סימון "התקבל" (מייל חיוני עם הקבלה, אם הופקה – שלב 2.5 לפי invoiceIds)
  await OF.notifyOrderEvent(res.order, 'payment_received', { db, at }).catch(() => {});
  const acct = await recomputeAccount(db, res.order.customerUid, at, who);
  return { orderId, paymentStatus: 'paid', alreadyPaid: false, invoiceId: res.taxId, receiptId, orderBlock: acct ? { active: acct.active, reason: acct.reason } : null };
}

// =====================================================================================
// שוטף שבוטל אחרי המסירה (orderMoney.cancelOrRefund): החשבונית זוכתה ולא נגבית. → recomputeAccount
// =====================================================================================
async function afterDeferredCredit(db, order, taxId, creditId, actor, at) {
  const invRef = db.doc('invoices/' + taxId);
  await db.runTransaction(async (tx) => {
    const i = await tx.get(invRef);
    if (!i.exists || !UNPAID.includes(i.get('paymentStatus'))) return;
    tx.update(invRef, { paymentStatus: 'credited', creditInvoiceId: creditId, creditedAt: at });
  });
  return recomputeAccount(db, order.customerUid, at, actor);
}

// =====================================================================================
// runOverdueCheck(db, now) – הקוד של overdueCheck (פעם ביום), עם השעה (מדומה בבדיקות).
//   1. חשבונית מס פתוחה שהמועד שלה + wholesale.overdueGraceDays (settings/manager, ברירת מחדל 0) עבר ← "לגבות" (to_collect),
//      רשומה ביומן ההזמנה והתראה למנהל (payment_overdue). כל חשבונית – פעם אחת.
//   2. orders.paymentDueDate מסונכרן ל-dueDate של החשבונית (למשל חשבונית שהמנהל הפיק ידנית).
//   3. לכל לקוח עם חשבונית פתוחה, או שחסום עכשיו – recomputeAccount (חסימה, creditLimit, שחרור).
// הזמנה אחת עם תקלה לא עוצרת את השאר (errors). → { toCollect, blocked, released, synced, errors }
// =====================================================================================
const SCAN_MAX = 5000;
async function runOverdueCheck(db, now) {
  const t = Number.isFinite(now) ? now : OF.clock.now();
  const at = iso(t);
  const today = ilDate(t);
  const mgr = await db.doc('settings/manager').get();
  const g = mgr.exists ? mgr.get('wholesale.overdueGraceDays') : undefined;
  const grace = Number.isInteger(g) && g >= 0 && g <= 365 ? g : 0;
  const out = { toCollect: 0, blocked: 0, released: 0, synced: 0, settled: 0, errors: 0, truncated: false };
  const safe = async (fn) => { try { await fn(); } catch (e) { out.errors++; console.error('runOverdueCheck', e && e.message); } };
  const uids = new Set();
  const q = await db.collection('invoices').where('paymentStatus', 'in', UNPAID).limit(SCAN_MAX).get();
  if (q.size >= SCAN_MAX) { out.truncated = true; console.warn('runOverdueCheck: יותר מ-' + SCAN_MAX + ' חשבוניות פתוחות – חלק לא נבדקו הפעם'); }
  const paidOrders = [];
  for (const d of q.docs) {
    if (d.get('docType') !== 'tax_invoice') continue;
    if (d.get('buyerUid')) uids.add(d.get('buyerUid'));
    await safe(async () => {
      const due = d.get('dueDate');
      const late = (s) => s.get('paymentStatus') === 'open' && typeof s.get('dueDate') === 'string' && addDays(s.get('dueDate'), grace) < today;
      const orderRef = d.get('orderId') ? db.doc('orders/' + d.get('orderId')) : null;
      const r = await db.runTransaction(async (tx) => {
        const [s, o] = await Promise.all([tx.get(d.ref), orderRef ? tx.get(orderRef) : Promise.resolve(null)]);
        if (!s.exists || !UNPAID.includes(s.get('paymentStatus'))) return null; // המצב השתנה בזמן ההמתנה
        const res = { late: false, synced: false };
        if (o && o.exists && typeof due === 'string' && o.get('paymentDueDate') !== s.get('dueDate')) { tx.update(orderRef, { paymentDueDate: s.get('dueDate') }); res.synced = true; }
        if (o && o.exists && o.get('paymentStatus') === 'paid') { res.paid = true; return res; } // שולם – לא "לגבות"; מיישרים אחרי הטרנזקציה
        if (late(s)) {
          tx.update(d.ref, { paymentStatus: 'to_collect', toCollectAt: at });
          if (o && o.exists) {
            const order = Object.assign({ id: o.id }, o.data());
            tx.set(subc(orderRef, 'order_events').doc(), Object.assign({ type: 'payment', action: 'to_collect', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at, data: { invoiceId: d.id, dueDate: s.get('dueDate'), graceDays: grace }, visibility: 'manager' }, demoOf(order)));
            OF.notifyOrderEvent(order, 'payment_overdue', { tx, db, at });
          }
          res.late = true;
        }
        return res;
      });
      if (r && r.late) out.toCollect++;
      if (r && r.synced) out.synced++;
      if (r && r.paid) paidOrders.push([d.get('orderId'), d.id]);
    });
  }
  for (const [orderId, invoiceId] of paidOrders) {
    await safe(async () => { const r = await settlePaidInvoice(db, orderId, invoiceId, at); if (r.receiptId) out.settled++; });
  }
  const blockedNow = await db.collection('customers').where('orderBlock.active', '==', true).limit(SCAN_MAX).get();
  for (const c of blockedNow.docs) uids.add(c.id);
  for (const uid of uids) {
    await safe(async () => {
      const r = await recomputeAccount(db, uid, at, null);
      if (r && r.change === 'blocked') out.blocked++;
      if (r && r.change === 'released') out.released++;
    });
  }
  return out;
}

module.exports = {
  onDeferredDelivered, afterTaxInvoice, settlePaidInvoice, markDeferredPaid, runOverdueCheck, recomputeAccount, afterDeferredCredit, balanceOf, taxInvoicesQuery,
  ilDate, addDays, BLOCK_REASONS, PAID_METHODS,
};
