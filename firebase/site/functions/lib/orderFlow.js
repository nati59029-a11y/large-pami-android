'use strict';
// שלב 2.1: מנוע הסטטוסים של ההזמנה בשרת (אפיון פרקים 5.1–5.2, 6.2, 7.1, 8.1).
//   claimOrder        – "קלטתי": התקבלה ← בבדיקת מלאי. צפי אספקה (חובה), מחיר משלוח ידני (אזור עם manualFee), זמן איסוף.
//   markItem          – וי ("ok") או "חסר" ("missing") על שורה, בבדיקת מלאי. "חסר" מסמן מיד את הצבע "אזל" באתר
//                       (soldOut = true, soldOutSource = 'staff_missing').
//   changeStatus      – התחלתי, סיימתי, הועמס, נמסר (עם צילום), נאסף, ו"לא נמצא במסירה" (מסירה חוזרת).
//   getMyHistory      – "ההיסטוריה שלי" לעובד: רק הזמנות שהוא טיפל בהן, בלי שם, כתובת וטלפון.
//   setCustomerActive – השבתת סיטונאי והחזרתו (מנהל בלבד).
//   runOrderFlowAlerts – חלק של scheduledAlerts: נמסרה ← הושלמה; תזכורת איסוף; pickup_overdue.
//
// עקרונות:
// 1. טבלת מעברים אחת (TRANSITIONS). כל פעולה – גם של שלבים 2.2 ו-2.4 – עוברת דרך checkTransition / applyTransition.
// 2. כל מעבר נבדק ונכתב בתוך טרנזקציה אחת: קריאה, בדיקה מול הטבלה, ואז כתיבה. מעבר שנדחה לא כותב כלום.
// 3. כל מעבר מוצלח כותב בדיוק רשומה אחת ב-order_events (עובד, שעה, לפני, אחרי). אף אחד לא משנה או מוחק אותה (firestore.rules).
// 4. שעון מוזרק (clock), כדי שהבדיקות ירוצו בזמן מדומה. אין קריאה ישירה ל-Date.now() בקובץ הזה.
// 5. בלי חיוב, חשבוניות ומיילים חדשים (2.2, 2.3, 2.5). ההודעה ללקוח – רק דרך notifyOrderEvent (כרגע: notifications, channel = 'site').
// 6. אין עלות או רווח באף מסמך שעובד קורא (החוזה בשלב 1.3). מחיר המשלוח נכתב רק ל-order_pricing.

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { getFirestore, inBiz, dbOf } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireStaff, requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const { FieldError, parseMoney } = require('./money');
const PR = require('./pricing');

// ---- שעון מוזרק ----
let nowFn = () => Date.now();
const clock = {
  now: () => nowFn(),
  // לבדיקות בלבד: clock._set(() => זמן) ; clock._set() מחזיר לשעון האמיתי
  _set(fn) { nowFn = typeof fn === 'function' ? fn : () => Date.now(); },
};
const iso = (ms) => new Date(ms).toISOString();

// ---- הסטטוסים (פרק 8.2) ----
const STATUSES = ['pending_payment', 'received', 'stock_check', 'awaiting_packing', 'packing', 'ready', 'out_for_delivery', 'delivered', 'completed', 'cancelled'];
const OPEN = STATUSES.filter((s) => s !== 'completed' && s !== 'cancelled');
// מצבי המתנה שעוצרים כל פעולה של עובד עד שיוכרעו (2.2): מחכים לאישור לקוח, או לתשלום מחדש
const BLOCKING_HOLDS = ['awaiting_customer_approval', 'payment_retry'];
const STAFF = ['employee', 'manager'];

// =====================================================================================
// טבלת המעברים – המקום היחיד בקוד שקובע מה מותר.
//   from        – הסטטוסים שמהם מותר
//   to          – הסטטוס אחרי (null = הסטטוס לא משתנה, למשל סימון שורה)
//   roles       – מי מבצע: 'employee' / 'manager' / 'system'
//   fulfillment – רק במשלוח ('delivery') או רק באיסוף ('pickup')
//   fn          – הפונקציה שמפעילה את הפעולה (לתיעוד ולבדיקת הכיסוי)
//   visibility  – מי רואה את הרשומה ב-order_events (פרק 7.1): 'customer' / 'staff' / 'manager'
//   notify      – סוג ההודעה ללקוח (notifyOrderEvent), אם יש
// =====================================================================================
const TRANSITIONS = {
  claim:           { from: ['received'], to: 'stock_check', roles: STAFF, fn: 'claimOrder', visibility: 'customer', notify: 'status_stock_check' },
  mark_item:       { from: ['stock_check'], to: null, roles: STAFF, fn: 'markItem', visibility: 'staff' },
  // "יש הכול" / "חייב" / "אשר והמשך" – שלב 2.2 (confirmStock). כאן רק השורה בטבלה, כדי שגם 2.2 ישתמש בה.
  confirm_stock:   { from: ['stock_check'], to: 'awaiting_packing', roles: STAFF, fn: 'confirmStock', visibility: 'customer', notify: 'status_awaiting_packing' },
  start_packing:   { from: ['awaiting_packing'], to: 'packing', roles: STAFF, fn: 'changeStatus', visibility: 'customer', notify: 'status_packing' },
  finish_packing:  { from: ['packing'], to: 'ready', roles: STAFF, fn: 'changeStatus', visibility: 'customer', notify: 'status_ready' },
  load:            { from: ['ready'], to: 'out_for_delivery', roles: STAFF, fulfillment: 'delivery', fn: 'changeStatus', visibility: 'customer', notify: 'status_out_for_delivery' },
  deliver:         { from: ['out_for_delivery'], to: 'delivered', roles: STAFF, fulfillment: 'delivery', photo: true, fn: 'changeStatus', visibility: 'customer', notify: 'status_delivered' },
  picked_up:       { from: ['ready'], to: 'delivered', roles: STAFF, fulfillment: 'pickup', fn: 'changeStatus', visibility: 'customer', notify: 'status_delivered' },
  // הלקוח לא נמצא במסירה: חוזרים ל"מוכנה", והעובד מתאם מסירה חוזרת (פרק 5.2). הפירוט – רק לצוות.
  delivery_failed: { from: ['out_for_delivery'], to: 'ready', roles: STAFF, fulfillment: 'delivery', fn: 'changeStatus', visibility: 'staff', notify: 'delivery_failed' },
  // אוטומטי (scheduledAlerts): נמסרה ← הושלמה. מכאן העובד כבר לא רואה את ההזמנה (firestore.rules, openStatuses).
  complete:        { from: ['delivered'], to: 'completed', roles: ['system'], fn: 'scheduledAlerts', visibility: 'customer' },
  // ביטול – רק מנהל, ונבנה בשלב 2.2 (cancelOrder). עובד נחסם כבר כאן.
  cancel:          { from: OPEN, to: 'cancelled', roles: ['manager'], fn: 'cancelOrder', visibility: 'customer', notify: 'status_cancelled' },
  // === שלב 2.13 – התחלה === שינוי צפי אספקה או זמן איסוף אחרי "קלטתי" (טבלה 7.2 שורה 13; פרק 5.2). הסטטוס לא משתנה.
  update_estimate: { from: ['stock_check', 'awaiting_packing', 'packing', 'ready', 'out_for_delivery'], to: null, roles: STAFF, fn: 'changeStatus', visibility: 'customer', notify: 'estimate_changed' },
  // === שלב 2.13 – סוף ===
  // === א7 (8.12.2026) – התחלה === גשר הסטטוס מהאפליקציה (lib/appStatus.js). התפקיד 'app' – רק השרת, מתוך app_status (חוזה א0 סעיף 5).
  // ההזמנה מטופלת בתור של האפליקציה, ולכן מותר לדלג על בדיקת מלאי / תור אריזה. החיוב (לפי החוסרים) – לפני app_ready, דרך chargeOnStockConfirmed.
  app_packing:     { from: ['received', 'stock_check', 'awaiting_packing'], to: 'packing', roles: ['app'], fn: 'siteAppStatus', visibility: 'customer', notify: 'status_packing' },
  app_ready:       { from: ['received', 'stock_check', 'awaiting_packing', 'packing'], to: 'ready', roles: ['app'], fn: 'siteAppStatus', visibility: 'customer', notify: 'status_ready' },
  app_out:         { from: ['ready'], to: 'out_for_delivery', roles: ['app'], fulfillment: 'delivery', fn: 'siteAppStatus', visibility: 'customer', notify: 'status_out_for_delivery' },
  app_delivered:   { from: ['ready', 'out_for_delivery'], to: 'delivered', roles: ['app'], fulfillment: 'delivery', fn: 'siteAppStatus', visibility: 'customer', notify: 'status_delivered' },
  app_completed:   { from: ['ready'], to: 'completed', roles: ['app'], fulfillment: 'pickup', fn: 'siteAppStatus', visibility: 'customer', notify: 'status_completed' },
  // === א7 – סוף ===
};

// הפעולות ש-changeStatus מקבלת
const CHANGE_STATUS_ACTIONS = ['start_packing', 'finish_packing', 'load', 'deliver', 'picked_up', 'delivery_failed', 'cancel',
  'update_estimate', // שלב 2.13
];

// בדיקה טהורה (בלי מסד): האם הפעולה מותרת על ההזמנה, לתפקיד הזה. זורקת HttpsError אם לא.
// order: { status, fulfillment, hold }. מחזירה { to } – הסטטוס אחרי.
// === א7 (סבב 1) – התחלה === הזמנה שנכנסה לתור האפליקציה (appOrdId, גשר א6): העבודה עליה (מלאי, ליקוט, אריזה, סטטוס, פריטים, סכום) – רק באפליקציה.
// צוות האתר (עובד ומנהל) – נחסם בשרת, גם אם מסכי העבודה פתוחים (lp-site-work). מותר: ביטול/החזר של מנהל, חשבונית ושליחה חוזרת (האתר אחראי להן).
function assertNotAppManaged(order, actorRole, action) {
  if (order && typeof order.appOrdId === 'string' && order.appOrdId && STAFF.includes(actorRole) && action !== 'cancel') {
    throw new HttpsError('failed-precondition', 'ההזמנה מטופלת באפליקציה. את העבודה עליה (מלאי, ליקוט, סטטוס, פריטים וסכום) עושים באפליקציה', { reason: 'app-managed' });
  }
}
// === א7 (סבב 1) – סוף ===

function checkTransition(action, order, actorRole) {
  const t = TRANSITIONS[action];
  if (!t) throw new HttpsError('invalid-argument', 'פעולה לא מוכרת', { reason: 'unknown-action' });
  if (!t.roles.includes(actorRole)) {
    const reason = t.roles.length === 1 && t.roles[0] === 'manager' ? 'manager-only' : 'role-not-allowed';
    throw new HttpsError('permission-denied', reason === 'manager-only' ? 'רק מנהל יכול לבצע את הפעולה הזו' : 'אין הרשאה לפעולה הזו', { reason });
  }
  assertNotAppManaged(order, actorRole, action); // א7
  if (!order || !t.from.includes(order.status)) {
    throw new HttpsError('failed-precondition', 'הפעולה לא אפשרית בסטטוס הנוכחי של ההזמנה', { reason: 'bad-transition', status: order ? order.status || null : null });
  }
  if (t.fulfillment && order.fulfillment !== t.fulfillment) {
    throw new HttpsError('failed-precondition', t.fulfillment === 'delivery' ? 'הפעולה רק בהזמנה במשלוח' : 'הפעולה רק בהזמנה באיסוף', { reason: 'wrong-fulfillment' });
  }
  // שלב 2.2: ביטול של המנהל מותר גם כשההזמנה ממתינה (לאישור לקוח או לתשלום) – "המנהל מחליט" (פרק 5.3, 5.4)
  if (BLOCKING_HOLDS.includes(order.hold) && action !== 'cancel') {
    throw new HttpsError('failed-precondition', 'ההזמנה ממתינה (לאישור הלקוח או לתשלום). אי אפשר להמשיך עד שזה ייסגר', { reason: 'on-hold', hold: order.hold });
  }
  return { to: t.to === null ? order.status : t.to };
}

const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
const demoOf = (order) => (order && order.isDemo === true ? { isDemo: true } : {});

// =====================================================================================
// "וו" ההודעה ללקוח – הממשק שמחייב את שלבים 2.4 ו-2.5.
// notifyOrderEvent(order, kind, opts?) → Promise<DocumentReference>
//   order: { id, orderNumber?, customerUid?, isDemo? }   (id – חובה)
//   kind:  אחד מ-NOTIFY_KINDS
//   opts:  { tx?, db?, at? }  – עם tx הכתיבה נכנסת לאותה טרנזקציה (נכתבת רק אם המעבר נשמר).
// תמיד: מסמך ב-notifications עם channel = 'site' ו-state = 'site_only' (מופיע באזור האישי).
// שלב 2.5 (lib/notify.js): לפי טבלת 7.2 גם מסמך מייל (channel 'email', נשלח דרך processMailQueue ומנגנון 9.3), ולהתראה למנהל – Push.
// =====================================================================================
const NOTIFY_KINDS = [
  'status_stock_check', 'status_awaiting_packing', 'status_packing', 'status_ready', 'status_out_for_delivery',
  'status_delivered', 'status_completed', 'status_cancelled', 'delivery_failed', 'pickup_reminder', 'pickup_overdue',
  // שלב 2.2 (orderMoney.js): אישור לקוח, קישור תשלום, זיכוי, והתראות למנהל
  'approval_requested', 'approval_recorded', 'payment_link', 'refund_issued',
  'approval_timeout', 'payment_retry_timeout', 'auth_expiry_warning', 'invoice_failed', 'payment_link_rejected', 'refund_incomplete',
  // === שלב 2.4 – התחלה === שוטף (lib/deferred.js): "התקבל תשלום" וקבלה – ללקוח; "לגבות", חסימה ושחרור – למנהל
  'payment_received', 'receipt_issued', 'payment_overdue', 'order_blocked', 'order_unblocked', 'paid_amount_mismatch',
  // === שלב 2.4 – סוף ===
  // === שלב 2.13 – התחלה === שינוי צפי אספקה או זמן איסוף – ללקוח (אזור אישי + מייל לא חיוני, טבלה 7.2 שורה 13)
  'estimate_changed',
  // === שלב 2.13 – סוף ===
  'app_sync_failed', // א7: עדכון מהאפליקציה לא הושלם (למנהל)
];
// התראות לצוות (לא ללקוח): to = 'manager', ובלי customerUid (הלקוח לא קורא אותן)
const STAFF_NOTIFY = {
  pickup_overdue: 'manager', approval_timeout: 'manager', payment_retry_timeout: 'manager', auth_expiry_warning: 'manager', invoice_failed: 'manager',
  payment_link_rejected: 'manager', refund_incomplete: 'manager',
  // === שלב 2.4 – התחלה ===
  payment_overdue: 'manager', order_blocked: 'manager', order_unblocked: 'manager', paid_amount_mismatch: 'manager',
  // === שלב 2.4 – סוף ===
  app_sync_failed: 'manager', // א7
};
function notifyOrderEvent(order, kind, opts) {
  const o = opts || {};
  if (!order || typeof order.id !== 'string' || !order.id) return Promise.reject(new Error('notifyOrderEvent: חסר order.id'));
  if (!NOTIFY_KINDS.includes(kind)) return Promise.reject(new Error('notifyOrderEvent: סוג הודעה לא מוכר: ' + kind));
  const db = o.db || getFirestore();
  const ref = db.collection('notifications').doc();
  const staffTo = STAFF_NOTIFY[kind] || null;
  const doc = Object.assign({
    channel: 'site', kind, essential: false, to: staffTo, customerUid: staffTo ? null : (order.customerUid || null),
    orderId: order.id, state: 'site_only', sendAfter: null, attempts: 0, createdAt: o.at || iso(clock.now()),
  }, demoOf(order));
  // === שלב 2.5 – התחלה === מייל ו-Push לפי טבלת 7.2 (lib/notify.js). מסמך האזור האישי – אותו מסמך כמו למעלה.
  return require('./notify').deliverOrderEvent(db, ref, doc, order, kind, o);
  // === שלב 2.5 – סוף ===
}

// =====================================================================================
// מקום שמור לחיוב – שלב 2.2 ממלא. הממשק:
// chargeOnStockConfirmed({ orderId, amount /* אגורות, שלם */, idempotencyKey, actorUid, at }) →
//   Promise<{ status: 'charged' | 'failed' | 'expired', chargedAmount /* אגורות */, paymentId }>
// נקרא מ-confirmStock **מחוץ** לטרנזקציה של המעבר (קריאה לספק סליקה לא חוזרת על עצמה בניסיון חוזר של טרנזקציה),
// ורק אחריו applyTransition(tx, ..., 'confirm_stock', ...). בשלב 2.1 – לא מחייב, וזורק "לא מומש".
// =====================================================================================
// שלב 2.2: המימוש ב-orderMoney.js (טעינה מאוחרת – orderMoney טוען את הקובץ הזה).
async function chargeOnStockConfirmed(args) {
  return require('./orderMoney').chargeOnStockConfirmed(args);
}

// =====================================================================================
// applyTransition – הכתיבה של מעבר אחד, בתוך טרנזקציה (אחרי כל הקריאות של הטרנזקציה).
// tx, ref (orders/{id}), order (הנתונים שנקראו ב-tx, כולל id), action, actor: { uid, role }, at (ISO),
// opts: { update?: שדות נוספים ל-orders, data?: לרשומת היומן, type?: סוג הרשומה (ברירת מחדל 'status'), notify?: false לביטול ההודעה }
// מחזירה { from, to }. כותבת: orders (status + update), רשומה אחת ב-order_events, ולפי הטבלה – הודעה אחת.
// =====================================================================================
function applyTransition(tx, ref, order, action, actor, at, opts) {
  const o = opts || {};
  const { to } = checkTransition(action, order, actor.role);
  const t = TRANSITIONS[action];
  const upd = Object.assign({}, o.update || {});
  if (to !== order.status) upd.status = to;
  if (Object.keys(upd).length) tx.update(ref, upd);
  tx.set(subc(ref, 'order_events').doc(), Object.assign({
    type: o.type || 'status', action, fromStatus: order.status, toStatus: to, actorUid: actor.uid || null, actorRole: actor.role,
    at, data: o.data || {}, visibility: t.visibility,
  }, demoOf(order)));
  if (t.notify && o.notify !== false) notifyOrderEvent(Object.assign({}, order, { id: ref.id }), t.notify, { tx, db: dbOf(ref), at });
  return { from: order.status, to };
}

// ---- הגדרות (פרק 8.4). שום מספר לא כתוב בקוד – רק ברירת מחדל כשאין הגדרה ----
async function loadFlowSettings(db) {
  const [pub, priv] = await Promise.all([db.doc('settings/public').get(), db.doc('settings/private').get()]);
  const hd = pub.exists ? pub.get('pickup.holdDays') : undefined;
  const rh = priv.exists ? priv.get('pickup.reminderHoursBeforeExpiry') : undefined;
  return {
    holdDays: Number.isInteger(hd) && hd >= 0 && hd <= 60 ? hd : 2,
    reminderHours: Number.isInteger(rh) && rh >= 0 && rh <= 720 ? rh : 12,
  };
}

// ---- עזרים לקלט ----
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
function validDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
// תאריך היום בישראל (כמו checkout.ilDate, בלי תלות מעגלית)
const IL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDate = (ms) => IL_DATE.format(new Date(ms));
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
// צפי אספקה וזמן איסוף – אותה בדיקה ב"קלטתי" (claimOrder) וב"שינוי צפי" (changeStatus, update_estimate)
function parseEstimatedDate(v, today) {
  if (!validDate(v) || v < today || v > addDays(today, 366)) throw U.bad('צפי אספקה: תאריך YYYY-MM-DD, מהיום ועד שנה קדימה', 'bad-estimated-date');
  return v;
}
function parsePickupSlot(s, today) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw U.bad('זמן איסוף: { date, start }', 'bad-pickup-slot');
  onlyKeys(s, ['date', 'start']);
  if (!validDate(s.date) || s.date < today || s.date > addDays(today, 366) || typeof s.start !== 'string' || !TIME_RE.test(s.start)) {
    throw U.bad('זמן איסוף: תאריך YYYY-MM-DD (מהיום) ושעה HH:MM', 'bad-pickup-slot');
  }
  return { date: s.date, start: s.start };
}

// מייל על שינוי סטטוס בהזמנה שהצוות פתח בשם לקוח (החלטת המשתמש 29.10 – קיים משלב 1, checkout.orderStatusMail)
async function statusMail(order, toStatus) {
  const CO = require('./checkout'); // טעינה מאוחרת – checkout טוען את הקובץ הזה ב-runScheduledAlerts
  return CO.orderStatusMail(order, toStatus).catch(() => ({ sent: false }));
}

// =====================================================================================
// claimOrder – עובד פעיל או מנהל. "קלטתי": התקבלה ← בבדיקת מלאי.
// קלט: { orderId, estimatedDate: 'YYYY-MM-DD' (צפי אספקה, חובה, מהיום ועד שנה),
//        shippingFee?: ₪ (חובה במשלוח לאזור עם מחיר ידני – ירושלים והסביבה; אסור בכל מקרה אחר),
//        pickupSlot?: { date: 'YYYY-MM-DD', start: 'HH:MM' } (רק באיסוף) }
// פלט: { orderId, status: 'stock_check', estimatedDate, pickupSlot, shippingFee?, total? }
// מחיר משלוח ידני = שינוי בסכום. האישור של הלקוח לפני החיוב – שלב 2.2 (מזהה לפי shippingFeeSetBy ב-order_pricing).
// =====================================================================================
async function claimOrder(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'estimatedDate', 'shippingFee', 'pickupSlot']);
  const orderId = U.id(input.orderId, 'הזמנה');
  const now = clock.now();
  const today = ilDate(now);
  parseEstimatedDate(input.estimatedDate, today);
  const slot = input.pickupSlot != null ? parsePickupSlot(input.pickupSlot, today) : null;
  const hasFee = Object.prototype.hasOwnProperty.call(input, 'shippingFee');
  let feeAg = null;
  if (hasFee) { try { feeAg = parseMoney(input.shippingFee, 'מחיר משלוח', { allowZero: true }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-shipping-fee'); throw e; } }

  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const settingsPub = await db.doc('settings/public').get();
  const payments = (settingsPub.exists && settingsPub.get('payments')) || {};
  const at = iso(now);
  const res = await db.runTransaction(async (tx) => {
    const [o, p] = await Promise.all([tx.get(ref), tx.get(subc(ref, 'order_pricing').doc('main'))]);
    if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    checkTransition('claim', order, who.role);
    if (slot && order.fulfillment !== 'pickup') throw U.bad('זמן איסוף – רק בהזמנה באיסוף', 'bad-pickup-slot');
    const manual = order.fulfillment === 'delivery' && p.exists && p.get('shippingFee') === null;
    if (manual && !hasFee) throw U.bad('צריך לקבוע מחיר משלוח לאזור הזה (ירושלים והסביבה)', 'shipping-fee-required');
    if (!manual && hasFee) throw U.bad('מחיר המשלוח בהזמנה הזו נקבע אוטומטית. אין מה לקבוע', 'shipping-not-manual');
    const terms = manual && order.customerType === 'customer_wholesale' && order.customerUid ? await tx.get(db.doc('wholesale_terms/' + order.customerUid)) : null;
    // שלב 2.2 (הערה 3 של הבודק): גם השדות של האפיון – מי קלט, היסטוריית הצפי, ומי אישר את זמן האיסוף
    const update = { estimatedDate: input.estimatedDate, claimedBy: who.uid, estimatedDateHistory: FieldValue.arrayUnion({ date: input.estimatedDate, by: who.uid, at }) };
    if (slot) Object.assign(update, { pickupSlot: slot, pickupSlotStatus: 'confirmed', pickupSlotConfirmedBy: who.uid, pickupSlotConfirmedAt: at });
    let money = null;
    if (manual) {
      const pr = p.data();
      const subtotal = PR.fromShekels(pr.subtotal) || 0;
      const override = PR.fromShekels(pr.totalOverride);
      const total = override || subtotal + feeAg;
      const maxInst = PR.maxInstallments(total, payments, terms && terms.exists ? terms.get('maxInstallmentsOverride') : null);
      const pu = { shippingFee: PR.toShekels(feeAg), shippingFeeSetBy: who.uid, total: PR.toShekels(total), maxInstallmentsAllowed: maxInst };
      if (Number.isInteger(pr.installments) && pr.installments > maxInst) pu.installments = maxInst;
      tx.update(p.ref, pu);
      money = { shippingFee: pu.shippingFee, total: pu.total };
    }
    applyTransition(tx, ref, order, 'claim', who, at, {
      update, data: { estimatedDate: input.estimatedDate, pickupSlot: slot, shippingFeeSet: manual },
    });
    return { order, money };
  });
  await statusMail(res.order, 'stock_check');
  if (who.role === 'employee') await require('./securityAlerts').safeRecord(db, 'employee_orders', who.uid); // שלב 2.5: יותר מ-50 בשעה ← התראה (הנחה: "פתח" = קלט)
  return Object.assign({ orderId, status: 'stock_check', estimatedDate: input.estimatedDate, pickupSlot: slot }, res.money || {});
}

// =====================================================================================
// markItem – עובד פעיל או מנהל, בבדיקת מלאי. קלט: { orderId, itemId, mark: 'ok' | 'missing' }
// "חסר": stockStatus = 'missing', markedSoldOut בשורה, והצבע מסומן מיד "אזל" באתר (soldOut, soldOutSource = 'staff_missing').
// מי סימן ובאיזו הזמנה – ב-variant_internal (רק צוות קורא). תחליף או הורדה – שלב 2.2 (שינוי ← אישור לקוח).
// פלט: { orderId, itemId, stockStatus, soldOutMarked, changed }
// =====================================================================================
const MARKS = ['ok', 'missing'];
async function markItem(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  // שלב 2.2: תחליף או הורדה לשורה שסומנה "חסר" – משנה את הסכום, ולכן בקובץ הכסף (orderMoney.changeLine)
  if (input.mark === 'substitute' || input.mark === 'remove') return require('./orderMoney').changeLine(who, input);
  onlyKeys(input, ['orderId', 'itemId', 'mark']);
  const orderId = U.id(input.orderId, 'הזמנה');
  const itemId = U.id(input.itemId, 'שורה');
  if (!MARKS.includes(input.mark)) throw U.bad('סימון: ok (יש) או missing (חסר)', 'bad-mark');
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const itemRef = subc(ref, 'order_items').doc(itemId);
  return db.runTransaction(async (tx) => {
    const [o, it] = await Promise.all([tx.get(ref), tx.get(itemRef)]);
    if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    checkTransition('mark_item', order, who.role);
    if (!it.exists) throw new HttpsError('not-found', 'השורה לא נמצאה בהזמנה', { reason: 'no-line' });
    const prev = it.get('stockStatus') || 'pending';
    if (!['pending', 'ok', 'missing'].includes(prev)) throw new HttpsError('failed-precondition', 'לשורה כבר נבחר תחליף או הורדה', { reason: 'line-decided' });
    const productId = it.get('productId');
    const variantId = it.get('variantId') || null;
    // קריאות לפני כתיבות (חוק הטרנזקציות)
    let vs = null; let p = null;
    if (input.mark === 'missing' && variantId) {
      [p, vs] = await Promise.all([tx.get(db.doc('products/' + productId)), tx.get(db.collection(`products/${productId}/product_variants`))]);
    }
    if (prev === input.mark) return { orderId, itemId, stockStatus: prev, soldOutMarked: it.get('markedSoldOut') === true, changed: false };
    const at = iso(clock.now());
    let soldOutMarked = false;
    if (input.mark === 'missing' && vs) {
      const v = vs.docs.find((d) => d.id === variantId);
      if (v) {
        soldOutMarked = true;
        if (v.get('soldOut') !== true) {
          tx.update(v.ref, { soldOut: true, soldOutSource: 'staff_missing', soldOutAt: at });
          tx.set(db.doc(`products/${productId}/variant_internal/${variantId}`), { soldOutBy: who.uid, soldOutOrderId: orderId }, { merge: true });
          const all = vs.docs.map((d) => ({ soldOut: d.id === variantId ? true : d.get('soldOut') === true }));
          const soldOutAll = C.soldOutAllOf(all);
          if (p && p.exists && soldOutAll !== (p.get('soldOutAll') === true)) tx.update(p.ref, { soldOutAll });
        }
      }
    }
    tx.update(itemRef, { stockStatus: input.mark, markedSoldOut: input.mark === 'missing' ? soldOutMarked : false, checkedBy: who.uid, checkedAt: at });
    applyTransition(tx, ref, order, 'mark_item', who, at, { type: 'item_mark', data: { itemId, mark: input.mark, before: prev, soldOutMarked } });
    return { orderId, itemId, stockStatus: input.mark, soldOutMarked, changed: true };
  });
}

// =====================================================================================
// changeStatus – עובד פעיל או מנהל. קלט: { orderId, action, photoPath?, note? }
//   action: 'start_packing' (התחלתי) | 'finish_packing' (סיימתי) | 'load' (הועמס לרכב, משלוח) |
//           'deliver' (נמסר, משלוח, photoPath חובה: orders/{orderId}/delivery/<קובץ> שכבר הועלה) |
//           'picked_up' (נאסף, איסוף) | 'delivery_failed' (הלקוח לא נמצא – חזרה ל"מוכנה" למסירה חוזרת; note לא חובה) |
//           'cancel' (נחסם: עובד – רק מנהל; מנהל – דרך cancelOrder בשלב 2.2) |
//           'update_estimate' (שלב 2.13: שינוי צפי אספקה ו/או זמן איסוף אחרי "קלטתי". estimatedDate?: 'YYYY-MM-DD',
//             pickupSlot?: { date, start } – רק באיסוף; לפחות אחד מהשניים. הסטטוס לא משתנה. מוסיף ל-estimatedDateHistory,
//             רשומה אחת ביומן (ללקוח) והודעה estimate_changed. אם שום דבר לא השתנה – לא נכתב כלום, changed: false)
// "סיימתי": readyAt. באיסוף גם holdUntil = readyAt + pickup.holdDays (settings/public), לתזכורת ול-pickup_overdue.
// "נאסף" מבטל את pickup_overdue (הלקוח הגיע באיחור).
// פלט: { orderId, from, to } (ב-update_estimate גם changed, estimatedDate, pickupSlot)
// =====================================================================================
const PHOTO_FILE_RE = /^[A-Za-z0-9._-]{1,200}$/;
async function changeStatus(request, bucket) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'action', 'photoPath', 'note', 'estimatedDate', 'pickupSlot']);
  const orderId = U.id(input.orderId, 'הזמנה');
  if (!CHANGE_STATUS_ACTIONS.includes(input.action)) throw U.bad('פעולה לא מוכרת', 'unknown-action');
  const action = input.action;
  // === שלב 2.13 – התחלה ===
  if (action === 'update_estimate') return updateEstimate(who, input, orderId);
  if (input.estimatedDate != null || input.pickupSlot != null) throw U.bad('צפי אספקה וזמן איסוף – רק בפעולה "שינוי צפי"', 'unknown-field');
  // === שלב 2.13 – סוף ===
  if (action === 'cancel') {
    // עובד – נחסם לפי הטבלה. מנהל – הביטול נבנה בשלב 2.2 (cancelOrder, עם סיבה, שחרור מסגרת או זיכוי).
    checkTransition('cancel', { status: 'received' }, who.role);
    throw new HttpsError('failed-precondition', 'ביטול – דרך "ביטול הזמנה" של המנהל (שלב 2.2)', { reason: 'use-cancelOrder' });
  }
  let note = null;
  if (input.note != null) {
    if (action !== 'delivery_failed') throw U.bad('הערה – רק ב"לא נמצא במסירה"', 'unknown-field');
    try { note = C.str(input.note, 'הערה', { max: 500 }); } catch (e) { if (e instanceof FieldError) throw U.bad(e.message, 'bad-note'); throw e; }
  }
  let photoPath = null;
  if (TRANSITIONS[action].photo) {
    const pre = `orders/${orderId}/delivery/`;
    if (typeof input.photoPath !== 'string' || !input.photoPath.startsWith(pre) || !PHOTO_FILE_RE.test(input.photoPath.slice(pre.length)) || ['.', '..'].includes(input.photoPath.slice(pre.length))) {
      throw U.bad(`צילום מסירה: חובה. נתיב ${pre}<שם קובץ>`, 'photo-required');
    }
    photoPath = input.photoPath;
  } else if (input.photoPath != null) {
    throw U.bad('צילום – רק ב"נמסר"', 'unknown-field');
  }
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  // בדיקה מוקדמת (בלי כתיבה), כדי לא לגשת ל-Storage במעבר שממילא אסור. הבדיקה המחייבת – שוב בתוך הטרנזקציה.
  const first = await ref.get();
  if (!first.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
  checkTransition(action, first.data(), who.role);
  if (photoPath) {
    if (!bucket) throw new HttpsError('failed-precondition', 'אין גישה לאחסון הקבצים', { reason: 'no-bucket' });
    const f = bucket.file(photoPath);
    const [exists] = await f.exists();
    if (!exists) throw new HttpsError('not-found', 'צילום המסירה לא נמצא. צריך להעלות אותו קודם', { reason: 'no-photo' });
    const [meta] = await f.getMetadata();
    if (!/^image\//.test(String(meta.contentType || ''))) throw U.bad('צילום המסירה חייב להיות תמונה', 'photo-not-image');
  }
  const fs = await loadFlowSettings(db);
  const res = await db.runTransaction(async (tx) => {
    const o = await tx.get(ref);
    if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    checkTransition(action, order, who.role);
    const now = clock.now();
    const at = iso(now);
    const update = {};
    const data = {};
    if (action === 'finish_packing') {
      update.readyAt = at;
      update.packedBy = who.uid;
      if (order.fulfillment === 'pickup') { update.holdUntil = iso(now + fs.holdDays * 86400000); update.pickupReminderSentAt = null; update.hold = null; }
    }
    if (action === 'picked_up' && order.hold === 'pickup_overdue') { update.hold = null; data.wasOverdue = true; }
    if (action === 'deliver' || action === 'picked_up') update.deliveredBy = who.uid;
    if (action === 'delivery_failed') Object.assign(data, { reason: 'customer_not_found', note });
    if (photoPath) {
      const att = subc(ref, 'attachments').doc();
      tx.set(att, Object.assign({ kind: 'delivery', storagePath: photoPath, at, uploadedBy: who.uid }, demoOf(order)));
      data.attachmentId = att.id;
    }
    const r = applyTransition(tx, ref, order, action, who, at, { update, data });
    return { order, r, at };
  });
  // === שלב 2.4 – התחלה === "נמסרה" בשוטף: חשבונית מס עם מועד תשלום (ה10). כישלון לא מבטל את המסירה (התראה למנהל)
  if (res.r.to === 'delivered' && res.order.paymentTerms === 'deferred') {
    await require('./deferred').onDeferredDelivered(db, res.order, who, res.at).catch((e) => console.error('onDeferredDelivered', e && e.message));
  }
  // === שלב 2.4 – סוף ===
  await statusMail(res.order, res.r.to);
  return { orderId, from: res.r.from, to: res.r.to };
}

// === שלב 2.13 – התחלה ===
// updateEstimate – "שינוי צפי" (נקרא מ-changeStatus אחרי requireStaff). אפיון: טבלה 7.2 שורה 13, פרק 5.2, פרק 8.1 (estimatedDate + היסטוריה).
async function updateEstimate(who, input, orderId) {
  if (input.photoPath != null || input.note != null) throw U.bad('בשינוי צפי – רק estimatedDate ו-pickupSlot', 'unknown-field');
  const now = clock.now();
  const today = ilDate(now);
  const hasDate = input.estimatedDate != null;
  const hasSlot = input.pickupSlot != null;
  if (!hasDate && !hasSlot) throw U.bad('שינוי צפי: צריך צפי אספקה חדש (estimatedDate) או זמן איסוף חדש (pickupSlot)', 'bad-estimated-date');
  const date = hasDate ? parseEstimatedDate(input.estimatedDate, today) : null;
  const slot = hasSlot ? parsePickupSlot(input.pickupSlot, today) : null;
  const db = getFirestore();
  const ref = db.doc('orders/' + orderId);
  const at = iso(now);
  return db.runTransaction(async (tx) => {
    const o = await tx.get(ref);
    if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = Object.assign({ id: o.id }, o.data());
    checkTransition('update_estimate', order, who.role);
    if (slot && order.fulfillment !== 'pickup') throw U.bad('זמן איסוף – רק בהזמנה באיסוף', 'bad-pickup-slot');
    const beforeSlot = order.pickupSlot && typeof order.pickupSlot === 'object' ? { date: order.pickupSlot.date || null, start: order.pickupSlot.start || null } : null;
    const dateChanged = hasDate && date !== (order.estimatedDate || null);
    const slotChanged = hasSlot && !(beforeSlot && beforeSlot.date === slot.date && beforeSlot.start === slot.start);
    const result = (changed) => ({ orderId, from: order.status, to: order.status, changed, estimatedDate: dateChanged ? date : (order.estimatedDate || null), pickupSlot: slotChanged ? slot : beforeSlot });
    // אותו צפי בדיוק – לא נכתב כלום, ואין הודעה ללקוח (לחיצה כפולה לא שולחת שני מיילים)
    if (!dateChanged && !slotChanged) return result(false);
    const update = {};
    const data = {};
    if (dateChanged) {
      Object.assign(update, { estimatedDate: date, estimatedDateHistory: FieldValue.arrayUnion({ date, by: who.uid, at }) });
      Object.assign(data, { estimatedDateBefore: order.estimatedDate || null, estimatedDate: date });
    }
    if (slotChanged) {
      Object.assign(update, { pickupSlot: slot, pickupSlotStatus: 'confirmed', pickupSlotConfirmedBy: who.uid, pickupSlotConfirmedAt: at });
      Object.assign(data, { pickupSlotBefore: beforeSlot, pickupSlot: slot });
    }
    applyTransition(tx, ref, order, 'update_estimate', who, at, { type: 'estimate', update, data });
    return result(true);
  });
}
// === שלב 2.13 – סוף ===

// =====================================================================================
// getMyHistory – עובד פעיל או מנהל. "ההיסטוריה שלי" (פרק 6.2, מסך 6). קלט: {} (או { limit: 1–100 })
// פלט: { orders: [{ orderId, orderNumber, date, status, actions: [{ action, toStatus, at }] }] }
// רק הזמנות שהמשתמש עצמו ביצע בהן פעולה (order_events.actorUid). **בלי שם, כתובת, טלפון ומייל של הלקוח, ובלי סכומים.**
// אינדקס: collectionGroup order_events (actorUid, at) – firestore.indexes.json.
// =====================================================================================
async function getMyHistory(request) {
  const who = await requireStaff(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['limit']);
  const limit = input.limit == null ? 50 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw U.bad('limit: בין 1 ל-100', 'bad-limit');
  const db = getFirestore();
  const ev = await db.collectionGroup('order_events').where('actorUid', '==', who.uid).orderBy('at', 'desc').limit(500).get();
  const byOrder = new Map();
  for (const d of ev.docs) {
    if (!inBiz(d.ref)) continue; // א3: collectionGroup עובר על כל המסד – רק הזמנות של העסק של האתר
    const orderRef = d.ref.parent.parent;
    if (!orderRef || orderRef.parent.id !== 'orders') continue;
    if (!byOrder.has(orderRef.id)) {
      if (byOrder.size >= limit) continue;
      byOrder.set(orderRef.id, { ref: orderRef, actions: [] });
    }
    byOrder.get(orderRef.id).actions.push({ action: d.get('action') || d.get('type') || null, toStatus: d.get('toStatus') || null, at: d.get('at') || null });
  }
  const entries = [...byOrder.values()];
  const snaps = entries.length ? await db.getAll(...entries.map((e) => e.ref)) : [];
  const orders = [];
  snaps.forEach((s, i) => {
    if (!s.exists) return;
    // רשימה סגורה של שדות – שום פרט אישי של הלקוח לא יוצא
    orders.push({ orderId: s.id, orderNumber: s.get('orderNumber') || null, date: String(s.get('createdAt') || '').slice(0, 10) || null, status: s.get('status') || null, actions: entries[i].actions });
  });
  return { orders };
}

// =====================================================================================
// setCustomerActive – מנהל בלבד. השבתת סיטונאי והחזרתו (פרק 6.2, מסך 5).
// סיטונאי מושבת רואה מחירים ומשתמש בעגלה, אבל לא שולח הזמנה (החלטת המשתמש 29.10, סעיף 1 – checkout.assertCanOrder).
// קלט: { customerUid, active: true | false }. פלט: { customerUid, active, changed }
// =====================================================================================
async function setCustomerActive(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['customerUid', 'active']);
  const customerUid = U.id(input.customerUid, 'לקוח');
  if (typeof input.active !== 'boolean') throw U.bad('active: כן או לא', 'bad-input');
  const db = getFirestore();
  const ref = db.doc('customers/' + customerUid);
  return db.runTransaction(async (tx) => {
    const c = await tx.get(ref);
    if (!c.exists || c.get('type') !== 'customer_wholesale') throw new HttpsError('not-found', 'כרטיס סיטונאי לא נמצא', { reason: 'not-wholesale' });
    const before = c.get('active') === true;
    if (before === input.active) return { customerUid, active: before, changed: false };
    const at = iso(clock.now());
    tx.update(ref, { active: input.active });
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'customer_active', target: 'customers/' + customerUid, before: { active: before }, after: { active: input.active }, at });
    return { customerUid, active: input.active, changed: true };
  });
}

// =====================================================================================
// runOrderFlowAlerts(db, now) – נקרא מ-scheduledAlerts (checkout.runScheduledAlerts) עם השעה (מדומה בבדיקות).
//   1. נמסרה ← הושלמה (אוטומטי).
//   2. איסוף: pickup.reminderHoursBeforeExpiry שעות לפני holdUntil – תזכורת אחת (pickupReminderSentAt).
//   3. איסוף: אחרי holdUntil – hold = 'pickup_overdue' והתראה למנהל (פעם אחת).
// כל כתיבה – בטרנזקציה שקוראת את ההזמנה מחדש ובודקת שוב (לא כותבים על מצב שהשתנה בזמן ההמתנה).
// מחזירה { completed, pickupReminders, pickupOverdue, skipped (הזמנה במצב המתנה חוסם), errors (שגיאה בהזמנה אחת – הריצה ממשיכה) }.
// =====================================================================================
const PAGE = 200;
const SCAN_MAX = 5000;
async function forEachOrder(db, query, fn) {
  let last = null; let scanned = 0;
  while (scanned < SCAN_MAX) {
    let q = query.orderBy('__name__').limit(PAGE);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    scanned += page.size;
    last = page.docs[page.docs.length - 1];
    for (const d of page.docs) await fn(d);
    if (page.size < PAGE) break;
  }
}
// מה צריך לקרות בהזמנה באיסוף שמחכה ללקוח: null / 'reminder' / 'overdue'
function pickupPlan(order, now, fs) {
  if (!order || order.status !== 'ready' || order.fulfillment !== 'pickup' || order.hold === 'pickup_overdue' || BLOCKING_HOLDS.includes(order.hold)) return null;
  const until = Date.parse(order.holdUntil || '');
  if (!until) return null;
  if (now >= until) return 'overdue';
  if (!order.pickupReminderSentAt && now >= until - fs.reminderHours * 3600000) return 'reminder';
  return null;
}
async function runOrderFlowAlerts(db, now) {
  const t = Number.isFinite(now) ? now : clock.now();
  const fs = await loadFlowSettings(db);
  const sys = { uid: null, role: 'system' };
  const out = { completed: 0, pickupReminders: 0, pickupOverdue: 0, skipped: 0, errors: 0 };
  const mails = [];
  // שלב 2.2 (הערה 1 של הבודק): הזמנה אחת "תקועה" לא עוצרת את כל הריצה. הזמנה במצב המתנה חוסם – מדלגים עליה,
  // ושגיאה בהזמנה אחת נספרת ונרשמת ביומן השרת, והריצה ממשיכה להזמנה הבאה.
  const safe = (fn) => async (d) => {
    try { await fn(d); } catch (e) { out.errors++; console.error('runOrderFlowAlerts', d.id, e && e.message); }
  };
  await forEachOrder(db, db.collection('orders').where('status', '==', 'delivered'), safe(async (d) => {
    if (BLOCKING_HOLDS.includes(d.get('hold'))) { out.skipped++; return; }
    const done = await db.runTransaction(async (tx) => {
      const s = await tx.get(d.ref);
      if (!s.exists || s.get('status') !== 'delivered' || BLOCKING_HOLDS.includes(s.get('hold'))) return null;
      const order = Object.assign({ id: s.id }, s.data());
      applyTransition(tx, d.ref, order, 'complete', sys, iso(t));
      return order;
    });
    if (done) { out.completed++; mails.push(done); }
  }));
  await forEachOrder(db, db.collection('orders').where('status', '==', 'ready').where('fulfillment', '==', 'pickup'), safe(async (d) => {
    if (!pickupPlan(d.data(), t, fs)) return;
    const r = await db.runTransaction(async (tx) => {
      const s = await tx.get(d.ref);
      if (!s.exists) return null;
      const order = Object.assign({ id: s.id }, s.data());
      const plan = pickupPlan(order, t, fs);
      if (!plan) return null;
      const at = iso(t);
      if (plan === 'overdue') {
        tx.update(d.ref, { hold: 'pickup_overdue', pickupOverdueAt: at });
        tx.set(subc(d.ref, 'order_events').doc(), Object.assign({ type: 'hold', action: 'pickup_overdue', fromStatus: 'ready', toStatus: 'ready', actorUid: null, actorRole: 'system', at, data: { hold: 'pickup_overdue', holdUntil: order.holdUntil }, visibility: 'staff' }, demoOf(order)));
        await notifyOrderEvent(order, 'pickup_overdue', { tx, db, at });
      } else {
        tx.update(d.ref, { pickupReminderSentAt: at });
        tx.set(subc(d.ref, 'order_events').doc(), Object.assign({ type: 'pickup_reminder', action: 'pickup_reminder', fromStatus: 'ready', toStatus: 'ready', actorUid: null, actorRole: 'system', at, data: { holdUntil: order.holdUntil }, visibility: 'customer' }, demoOf(order)));
        await notifyOrderEvent(order, 'pickup_reminder', { tx, db, at });
      }
      return plan;
    });
    if (r === 'overdue') out.pickupOverdue++;
    if (r === 'reminder') out.pickupReminders++;
  }));
  for (const o of mails) await statusMail(o, 'completed');
  return out;
}

module.exports = {
  claimOrder, markItem, changeStatus, getMyHistory, setCustomerActive, runOrderFlowAlerts,
  notifyOrderEvent, chargeOnStockConfirmed, applyTransition, checkTransition, pickupPlan, assertNotAppManaged,
  TRANSITIONS, STATUSES, OPEN, BLOCKING_HOLDS, CHANGE_STATUS_ACTIONS, NOTIFY_KINDS, clock,
};
