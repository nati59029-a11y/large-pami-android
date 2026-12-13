'use strict';
// שלב 2.5: הודעות ללקוח ולצוות – מייל, אזור אישי ו-Push (אפיון פרקים 6.3, 7.2, 9.3).
//
//   deliverOrderEvent  – המימוש של notifyOrderEvent (orderFlow.js; החתימה לא השתנתה). לכל אירוע: מסמך אחד באזור האישי
//                        (channel 'site', כמו בשלב 2.1), ולפי טבלת 7.2 – גם מסמך מייל (channel 'email', state 'queued').
//                        התראה למנהל (to = 'manager') – גם Push (pushState 'queued').
//   requestEmail       – כל מייל במערכת עובר כאן (mail.sendMail): מנגנון המכסה של פרק 9.3.
//   processMailQueue   – פעולה מתוזמנת (כל דקה): שולחת מיילים שבתור (גם "למחרת") ו-Push שממתינים. בודקת שהפריט עדיין queued.
//   notifyNewOrder     – Push לכל הצוות על הזמנה חדשה (פרק 6.3). טקסט כללי בלבד.
//   runNotifyAlerts    – חלק של scheduledAlerts: הזמנה שלא נבדקה (stock.alertAfterHours) ← Push למנהל, פעם אחת.
//
// מנגנון 9.3 (המונים היומיים – במסמך notifications/sys_mail_day_<תאריך בישראל>, תמיד בתוך טרנזקציה):
//   1. לא חיוני: נשלח רק אם נשלחו היום פחות מ-emailNonEssentialStopAt (70). אחרת – אזור אישי בלבד (state 'site_only').
//   2. חיוני: נשלח עד emailDailyHardLimit (100). מעל זה – תור למחר (state 'queued', sendAfter = חצות בישראל), ולא נזרק.
//      קישור כניסה (ועוד שני סוגים עם קישור שפג) לא נכנס לתור – אין טעם לשלוח אותו מחר (state 'failed', reason 'daily-limit-no-queue').
//   3. מיילי אבטחה: עד securityAlerts.maxEmailsPerDay (10) ביום, ואותו סוג פעם ב-sameTypeIntervalMinutes (60). מעבר לזה – Push בלבד (state 'held').
//   4. "שלחו לי קישור": עד limits.loginLinkDailyCap (20) ביום לכל האתר (reserveLoginRequest, נקרא מ-sessions.js).
//   5. Push למנהל: כשהיום עבר את 70 (פעם ביום, עם שתי האפשרויות של פרק 9.3), וכשיש חיוניים בתור (לכל היותר פעם בשעה).
//
// שעון: orderFlow.clock (מדומה בבדיקות). בלי ספק מייל (MAIL_PROVIDER ריק) – שום מסמך מייל לא נוצר, וההתנהגות כמו קודם.

const { FieldValue } = require('firebase-admin/firestore');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const M = require('./mail');
const P = require('./push');

const OF = () => require('./orderFlow'); // טעינה מאוחרת – orderFlow טוען את הקובץ הזה
const nowMs = () => OF().clock.now();
const iso = (ms) => new Date(ms).toISOString();

// ---- תאריך ושעה בישראל ----
const IL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const IL_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' });
const ilDate = (ms) => IL_DATE.format(new Date(ms));
// חצות של היום הבא בשעון ישראל (UTC+2 בחורף, UTC+3 בקיץ). מתי המכסה מתחדשת אצל ספק אמיתי – לא מאומת.
function nextIlMidnight(ms) {
  const d = new Date(ilDate(ms) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  const next = d.toISOString().slice(0, 10);
  for (const off of [2, 3]) {
    const t = d.getTime() - off * 3600000;
    if (ilDate(t) === next && IL_HOUR.format(new Date(t)) === '00') return t;
  }
  return d.getTime() - 2 * 3600000;
}

// =====================================================================================
// סוגי המיילים (פרקים 7.2 ו-9.3, notifications.essentialTypes). אפשר להחליף ברשימה מ-settings/private.
// =====================================================================================
const ESSENTIAL_DEFAULT = [
  'order_received', 'order_placed', 'login_link', 'new_device', 'wholesale_set_password', 'payment_link', 'approval_requested',
  'status_awaiting_packing', 'status_delivered', 'status_cancelled', 'refund_issued', 'invoice_resend', 'security_alert',
];
// מיילים חיוניים עם קישור שפג תוך זמן קצר – לא נכנסים לתור של מחר
const NO_QUEUE = ['login_link', 'new_device', 'wholesale_set_password'];
// סבב 2 (פרטיות): במסמך שבתור לא נשמר אף טוקן או קישור אישי. נשמר טקסט רק של מיילים ישירים שאין בהם קישור (TEXT_SAFE).
// מייל מתבנית – נבנה מחדש בשליחה. קישור תשלום – נוצר קישור חדש בשליחה (REBUILD), והקודם מפסיק לעבוד.
// כל מייל חיוני אחר בלי טקסט בטוח – לא נכנס לתור (כמו NO_QUEUE), והמנהל מקבל Push.
const TEXT_SAFE = ['order_received', 'order_placed', 'order_status', 'security_alert'];
const REBUILD = ['payment_link'];
function canQueue(n) {
  if (NO_QUEUE.includes(n.kind)) return false;
  if (n.template || TEXT_SAFE.includes(n.kind)) return true;
  if (n.kind === 'invoice_resend' && n.invoiceId) return true;
  return REBUILD.includes(n.kind) && !!n.orderId;
}
// order_status (הזמנה שהצוות פתח, שלב 1): חיוני רק בסטטוסים שבטבלת 7.2 הם חיוניים
const ORDER_STATUS_ESSENTIAL = ['received', 'awaiting_packing', 'cancelled'];

// אירוע (notifyOrderEvent) ← מייל ללקוח, לפי טבלת 7.2. null = אזור אישי בלבד.
// payment_link: המייל נשלח ישירות מ-orderMoney (עם הקישור), ולכן כאן – רק האזור האישי.
// הזמנה שהצוות פתח (source = 'staff'): מייל על כל סטטוס כבר נשלח מ-checkout.orderStatusMail, ולכן לא שולחים פעמיים.
function mailKindFor(order, kind) {
  const o = order || {};
  if (o.source === 'staff' && /^status_/.test(kind)) return null;
  switch (kind) {
    case 'status_awaiting_packing': case 'status_cancelled': case 'approval_requested': case 'refund_issued':
    case 'status_out_for_delivery': case 'pickup_reminder':
      return kind;
    // === שלב 2.13 – התחלה === שינוי צפי אספקה או זמן איסוף: מייל לא חיוני (טבלה 7.2 שורה 13), גם בהזמנה שהצוות פתח
    case 'estimate_changed': return kind;
    // === שלב 2.13 – סוף ===
    case 'status_ready': return o.fulfillment === 'pickup' ? kind : null;          // "מוכנה לאיסוף" – רק באיסוף
    // החלטה 11 (12.12.2026, סבב 2 – כל איסוף שהושלם): מייל קצר "נאספה, תודה" (status_completed), פעם אחת – המעבר קורה פעם אחת בטרנזקציה.
    // באתר: picked_up (מוכנה ← נמסרה). שוטף כבר מקבל כאן "נמסרה" + חשבונית – רק המייל הזה (מייל אחד). באפליקציה: app_completed (מוכנה ← הושלמה)
    case 'status_delivered':
      if (o.paymentTerms === 'deferred') return kind;                               // שוטף: "נמסרה" + חשבונית מס
      return o.fulfillment === 'pickup' ? 'status_completed' : null;
    case 'status_completed': return o.fulfillment === 'pickup' ? kind : null;    // app_completed: אין מייל אחר במעבר הזה (גם בשוטף)
    default: return null;
  }
}

// נוסחים ברירת מחדל. settings/private.notifications.templates.<סוג> = { subject, text } מחליף אותם.
// משתנים: {orderNumber}, {invoiceNumber}, {title}, {detail}. אין משתנה לשם, כתובת או טלפון.
const BRAND = 'לארג\' פעמי';
const TEMPLATES = {
  status_awaiting_packing: { subject: `${BRAND} – יש הכול בהזמנה {orderNumber}`, text: 'בדקנו את ההזמנה {orderNumber} ויש הכול. הפירוט (ובתשלום בכרטיס – גם החשבונית) באזור האישי. באיסוף – תיאום זמן האיסוף באזור האישי.' },
  status_ready: { subject: `${BRAND} – ההזמנה {orderNumber} מוכנה לאיסוף`, text: 'ההזמנה {orderNumber} מוכנה לאיסוף. השעות והפרטים באזור האישי.' },
  status_out_for_delivery: { subject: `${BRAND} – ההזמנה {orderNumber} בדרך אליכם`, text: 'ההזמנה {orderNumber} יצאה למשלוח ובדרך אליכם.' },
  status_delivered: { subject: `${BRAND} – ההזמנה {orderNumber} נמסרה`, text: 'ההזמנה {orderNumber} נמסרה. חשבונית המס ומועד התשלום – באזור האישי.' },
  status_completed: { subject: `${BRAND} – ההזמנה {orderNumber} נאספה`, text: 'ההזמנה {orderNumber} נאספה. תודה שקניתם אצלנו!' }, // החלטה 11
  status_cancelled: { subject: `${BRAND} – ההזמנה {orderNumber} בוטלה`, text: 'ההזמנה {orderNumber} בוטלה. אם חויבתם – הזיכוי וחשבונית הזיכוי יופיעו באזור האישי.' },
  refund_issued: { subject: `${BRAND} – זיכוי בהזמנה {orderNumber}`, text: 'בוצע זיכוי בהזמנה {orderNumber}. חשבונית הזיכוי באזור האישי.' },
  approval_requested: { subject: `${BRAND} – נדרש אישור לשינוי בהזמנה {orderNumber}`, text: 'יש שינוי בהזמנה {orderNumber} (תחליף, הורדה או מחיר משלוח). כדי שנמשיך, אשרו את השינוי באזור האישי, או התקשרו אלינו.' },
  // === שלב 2.13 – התחלה ===
  estimate_changed: { subject: `${BRAND} – עודכן צפי האספקה של ההזמנה {orderNumber}`, text: 'צפי האספקה (או זמן האיסוף) של ההזמנה {orderNumber} עודכן. התאריך החדש מופיע באזור האישי.' },
  // === שלב 2.13 – סוף ===
  pickup_reminder: { subject: `${BRAND} – תזכורת: ההזמנה {orderNumber} מחכה לאיסוף`, text: 'ההזמנה {orderNumber} מחכה לכם לאיסוף. זמן השמירה מסתיים בקרוב – הפרטים באזור האישי.' },
  invoice_resend: { subject: `${BRAND} – חשבונית {invoiceNumber}`, text: 'מצורפת שוב חשבונית מספר {invoiceNumber}. אפשר להוריד אותה גם מהאזור האישי.' },
  security_alert: { subject: `${BRAND} – התראת אבטחה: {title}`, text: '{title}. {detail} הפרטים במסך ההתראות באפליקציה.' },
};
const VAR_RE = /\{(orderNumber|invoiceNumber|title|detail)\}/g;
function fill(s, vars) { return String(s).replace(VAR_RE, (m, k) => (vars && vars[k] != null ? String(vars[k]) : '')); }

// ---- טקסטים של Push (קבועים בקוד, לא מהגדרות – כדי שאף נוסח לא יכניס פרטים אישיים למסך נעול) ----
const OPS_PUSH = {
  pickup_overdue: 'הזמנה #{orderNumber} לא נאספה בזמן',
  approval_timeout: 'אין אישור לקוח לשינוי בהזמנה #{orderNumber}',
  payment_retry_timeout: 'קישור התשלום בהזמנה #{orderNumber} לא שולם',
  auth_expiry_warning: 'מסגרת האשראי בהזמנה #{orderNumber} עומדת לפוג',
  invoice_failed: 'חשבונית לא הופקה בהזמנה #{orderNumber}',
  payment_link_rejected: 'תשלום בקישור נדחה בהזמנה #{orderNumber}',
  refund_incomplete: 'זיכוי לא הושלם בהזמנה #{orderNumber}',
  stock_check_overdue: 'הזמנה #{orderNumber} עוד לא נבדקה',
  app_sync_failed: 'עדכון מהאפליקציה לא הושלם בהזמנה #{orderNumber}', // א7
};

// =====================================================================================
// הגדרות (שום מספר לא כתוב בקוד – רק ברירת מחדל כשאין הגדרה)
// =====================================================================================
const intIn = (v, min, max, def) => (Number.isInteger(v) && v >= min && v <= max ? v : def);
async function loadNotifySettings(db) {
  const [priv, mgr] = await Promise.all([db.doc('settings/private').get(), db.doc('settings/manager').get()]);
  const g = (s, k) => (s.exists ? s.get(k) : undefined);
  const hardLimit = intIn(g(priv, 'notifications.emailDailyHardLimit'), 1, 100000, 100);
  const stopAt = Math.min(intIn(g(priv, 'notifications.emailNonEssentialStopAt'), 0, 100000, 70), hardLimit);
  const et = g(priv, 'notifications.essentialTypes');
  const essential = new Set(Array.isArray(et) && et.every((x) => typeof x === 'string') && et.length ? et : ESSENTIAL_DEFAULT);
  essential.add('security_alert'); // התראת אבטחה תמיד חיונית (פרק 7.2)
  const tpl = g(priv, 'notifications.templates');
  const ch = g(priv, 'notifications.channels');
  const sp = g(priv, 'staffAlerts.push');
  return {
    hardLimit, stopAt, essential,
    templates: tpl && typeof tpl === 'object' && !Array.isArray(tpl) ? tpl : {},
    channels: ch && typeof ch === 'object' && !Array.isArray(ch) ? ch : {},
    staffPush: sp && typeof sp === 'object' && !Array.isArray(sp) ? sp : {},
    loginLinkDailyCap: intIn(g(mgr, 'limits.loginLinkDailyCap'), 0, 100000, 20),
    securityMax: intIn(g(mgr, 'securityAlerts.maxEmailsPerDay'), 0, 1000, 10),
    sameTypeMinutes: intIn(g(mgr, 'securityAlerts.sameTypeIntervalMinutes'), 0, 10080, 60),
    stockAlertHours: intIn(g(priv, 'stock.alertAfterHours'), 1, 720, 24),
  };
}

function templateOf(kind, cfg) {
  const t = cfg.templates[kind];
  const def = TEMPLATES[kind] || { subject: BRAND, text: '' };
  const ok = (s, max) => typeof s === 'string' && s.trim() && s.length <= max;
  return { subject: t && ok(t.subject, 300) ? t.subject : def.subject, text: t && ok(t.text, 3000) ? t.text : def.text };
}

function essentialOf(n, cfg) {
  if (n.kind === 'order_status') return ORDER_STATUS_ESSENTIAL.includes(n.status);
  if (typeof n.essentialOverride === 'boolean') return n.essentialOverride;
  return cfg.essential.has(n.kind);
}

// =====================================================================================
// ההחלטה (טהורה): day = המונים של היום; item = { essential, noQueue, security, sameTypeRecent }; cfg = ההגדרות.
// מחזירה { state: 'send' | 'site_only' | 'queued' | 'held' | 'failed', reason? }
// =====================================================================================
function decideEmail(day, item, cfg) {
  const sent = day.sent || 0;
  if (item.security) {
    if ((day.securityEmails || 0) >= cfg.securityMax) return { state: 'held', reason: 'security-daily-cap' };
    if (item.sameTypeRecent) return { state: 'held', reason: 'security-same-type' };
  }
  if (!item.essential) return sent >= cfg.stopAt ? { state: 'site_only', reason: 'non-essential-stop' } : { state: 'send' };
  if (sent >= cfg.hardLimit) return item.noQueue ? { state: 'failed', reason: 'daily-limit-no-queue' } : { state: 'queued', reason: 'daily-limit' };
  return { state: 'send' };
}

const dayRefOf = (db, ms) => db.doc('notifications/sys_mail_day_' + ilDate(ms));
const SEC_STATE = 'notifications/sys_security_state';

// =====================================================================================
// dispatch – ההחלטה והכתיבה בטרנזקציה אחת, ואז השליחה (מחוץ לטרנזקציה).
//   ref    – מסמך המייל (notifications/{id}).
//   inline – מייל חדש שעוד לא נשמר ({ to, kind, subject, text, ... }). בלי inline – מסמך קיים ב-state 'queued'.
// הטקסט נשמר במסמך רק כשהמייל נכנס לתור (צריך אותו מחר). מייל שנשלח – נשמרים רק הנושא והסטטוס (בלי קישורים אישיים).
// =====================================================================================
async function dispatch(db, ref, now, cfgIn, inline) {
  const cfg = cfgIn || await loadNotifySettings(db);
  const at = iso(now);
  const dayRef = dayRefOf(db, now);
  const r = await db.runTransaction(async (tx) => {
    const reads = [tx.get(dayRef), tx.get(db.doc(SEC_STATE))];
    if (!inline) reads.push(tx.get(ref));
    const [d, sec, s] = await Promise.all(reads);
    let n;
    if (inline) n = inline;
    else {
      if (!s.exists) return { skip: 'missing' };
      n = s.data();
      if (n.channel !== 'email' || n.state !== 'queued') return { skip: 'not-queued' };
      if (n.sendAfter && Date.parse(n.sendAfter) > now) return { skip: 'not-yet' };
    }
    // הנוסח: מתבנית (אירוע) או כפי שנשלח (מייל ישיר)
    let subject = n.subject; let text = n.text;
    if (!text && n.template) {
      const vars = Object.assign({}, n.vars || {});
      const t = templateOf(n.template, cfg);
      subject = fill(t.subject, vars); text = fill(t.text, vars);
    } else if (!text && n.kind === 'invoice_resend' && n.invoiceId) {
      const inv = await tx.get(db.doc('invoices/' + n.invoiceId));
      const t = templateOf('invoice_resend', cfg);
      const vars = { invoiceNumber: inv.exists ? inv.get('number') : '' };
      subject = fill(t.subject, vars); text = fill(t.text, vars);
    }
    const day = d.exists ? d.data() : {};
    const essential = essentialOf(n, cfg);
    const security = n.kind === 'security_alert';
    const last = security && sec.exists ? sec.get('lastEmailAt.' + (n.alertType || 'x')) : null;
    const sameTypeRecent = !!(last && now - Date.parse(last) >= 0 && now - Date.parse(last) < cfg.sameTypeMinutes * 60000);
    // ערוץ שהמנהל כיבה (notifications.channels.<סוג> = 'site') – אזור אישי בלבד
    const dec = !essential && cfg.channels[n.kind] === 'site' ? { state: 'site_only', reason: 'channel-site' }
      : decideEmail(day, { essential, noQueue: !canQueue(n), security, sameTypeRecent }, cfg);
    const inc = () => FieldValue.increment(1);
    const dayUpd = { date: ilDate(now), sys: 'mail_day' };
    const docUpd = { essential, state: dec.state === 'send' ? 'sent' : dec.state, reason: dec.reason || null, attempts: (n.attempts || 0) + (dec.state === 'send' ? 1 : 0), updatedAt: at };
    const pushes = [];
    if (dec.state === 'send') {
      dayUpd.sent = inc(); dayUpd[essential ? 'essentialSent' : 'nonEssentialSent'] = inc();
      if (security) { dayUpd.securityEmails = inc(); tx.set(db.doc(SEC_STATE), { sys: 'security_state', lastEmailAt: { [n.alertType || 'x']: at } }, { merge: true }); }
      Object.assign(docUpd, { sentAt: at, subject: subject || null, text: FieldValue.delete() });
    } else if (dec.state === 'queued') {
      if (!n.overflow) dayUpd.queued = inc();
      // הטקסט נשמר רק כשאין בו קישור אישי (TEXT_SAFE). מתבנית / קישור תשלום – נבנים מחדש בשליחה
      const keep = !n.template && TEXT_SAFE.includes(n.kind) && text;
      Object.assign(docUpd, { sendAfter: iso(nextIlMidnight(now)), overflow: true, subject: subject || null, text: keep ? text : FieldValue.delete() });
      const q = (day.queued || 0) + (n.overflow ? 0 : 1);
      if (!day.queuePushedAt || now - Date.parse(day.queuePushedAt) >= 3600000) { dayUpd.queuePushedAt = at; pushes.push({ kind: 'mail_queue', q, dropped: day.dropped || 0 }); }
    } else if (dec.state === 'site_only') {
      dayUpd.siteOnly = inc(); Object.assign(docUpd, { subject: subject || null, text: FieldValue.delete() });
    } else if (dec.state === 'held') {
      dayUpd.securityHeld = inc(); Object.assign(docUpd, { subject: subject || null, text: FieldValue.delete() });
    } else {
      dayUpd.dropped = inc(); Object.assign(docUpd, { subject: subject || null, text: FieldValue.delete() });
      if (!day.queuePushedAt || now - Date.parse(day.queuePushedAt) >= 3600000) { dayUpd.queuePushedAt = at; pushes.push({ kind: 'mail_queue', q: day.queued || 0, dropped: (day.dropped || 0) + 1 }); }
    }
    // Push למנהל כשהיום עבר את סף הלא-חיוניים – בבקשה הראשונה אחרי המייל ה-70 (פעם ביום)
    if ((day.sent || 0) >= cfg.stopAt && !day.overStopPushedAt) { dayUpd.overStopPushedAt = at; pushes.push({ kind: 'mail_overload' }); }
    tx.set(dayRef, dayUpd, { merge: true });
    if (inline) {
      const base = { channel: 'email', kind: n.kind, to: n.to, customerUid: null, orderId: n.orderId || null, sendAfter: at, createdAt: at };
      if (n.status) base.status = n.status;
      if (n.alertType) base.alertType = n.alertType;
      if (n.isDemo) base.isDemo = true;
      const doc = Object.assign(base, docUpd);
      for (const k of Object.keys(doc)) if (doc[k] instanceof FieldValue) delete doc[k];
      tx.set(ref, doc);
    } else tx.update(ref, docUpd);
    return { dec, mail: { to: n.to, kind: n.kind, subject, text }, orderId: n.orderId || null, pushes, isDemo: n.isDemo === true };
  });
  if (r.skip) return { state: 'skipped', reason: r.skip };
  for (const p of r.pushes) await managerMailPush(db, p, at).catch(() => {});
  if (r.dec.state !== 'send') return { sent: false, state: r.dec.state, reason: r.dec.reason, notificationId: ref.id };
  if (!r.mail.text && REBUILD.includes(r.mail.kind)) {
    // מייל מהתור בלי טקסט: קישור תשלום חדש עכשיו (הקודם מפסיק לעבוד). ההזמנה כבר לא ממתינה לתשלום – לא שולחים
    const b = r.orderId ? await rebuildPaymentLink(db, r.orderId, now).catch(() => null) : null;
    if (!b) {
      await ref.update({ state: 'failed', reason: 'stale-link', updatedAt: iso(now) }).catch(() => {});
      return { sent: false, state: 'failed', reason: 'stale-link', notificationId: ref.id };
    }
    Object.assign(r.mail, b);
    await ref.update({ subject: b.subject }).catch(() => {});
  }
  const t = await M.transport(r.mail);
  if (!t.sent) {
    await ref.update({ state: 'failed', reason: t.reason || 'transport-failed', updatedAt: iso(now) }).catch(() => {});
    return Object.assign({}, t, { state: 'failed', notificationId: ref.id });
  }
  return { sent: true, provider: t.provider, state: 'sent', notificationId: ref.id };
}

// קישור תשלום חדש למייל שחיכה בתור (סבב 2). בטרנזקציה: מחליף את ה-hash היחיד של הקישור, כך שרק הקישור החדש פעיל.
//   ממתינה לתשלום מחדש (payment_retry, 2.2) ← paymentRetry.tokenHash חדש, קישור r=.
//   הזמנה שהצוות פתח וממתינה לתשלום (pending_payment) ← accessTokenHash חדש, קישור t= (דף התשלום של שלב 1).
//   כל מצב אחר – null (אין מה לשלם, לא שולחים).
async function rebuildPaymentLink(db, orderId, now) {
  const S = require('./sessions');
  const CO = require('./checkout');
  const ref = db.doc('orders/' + orderId);
  const token = S.newToken();
  return db.runTransaction(async (tx) => {
    const [s, p] = await Promise.all([tx.get(ref), tx.get(db.doc(`orders/${orderId}/order_pricing/main`))]);
    if (!s.exists) return null;
    const o = s.data();
    const num = o.orderNumber || '';
    const amount = (v) => (typeof v === 'number' ? ` ${v.toFixed(2)} ₪.` : '');
    if (require('./orderMoney').retryStatusOk(Object.assign({}, o)) && o.hold === 'payment_retry' && o.paymentRetry) { // החלטה 10: גם הזמנה של האפליקציה
      tx.update(ref, { 'paymentRetry.tokenHash': S.hashToken(token), 'paymentRetry.linkSentAt': iso(now) });
      const url = CO.mockPageUrl(null, orderId, token).replace(/([?&])t=/, '$1r=');
      return { subject: `${BRAND} – קישור לתשלום על הזמנה ${num}`, text: `כדי שנמשיך בהכנת הזמנה ${num} צריך להשלים את התשלום:${amount(p.exists ? p.get('paymentRetryAmount') : null)} לתשלום: ${url}` };
    }
    if (o.status === 'pending_payment' && o.source === 'staff') {
      tx.update(ref, { accessTokenHash: S.hashToken(token) });
      return { subject: `${BRAND} – קישור לתשלום על הזמנה ${num}`, text: `נפתחה עבורכם הזמנה ${num}. לתשלום: ${CO.mockPageUrl(null, orderId, token)}` };
    }
    return null;
  });
}

async function managerMailPush(db, p, at) {
  if (p.kind === 'mail_overload') {
    return P.sendPush({
      audience: 'manager', kind: 'mail_overload', title: 'היום יש עומס מיילים. מה לעשות?',
      body: 'עדכונים לא חיוניים יופיעו רק באזור האישי, עד שתבחרו.',
      data: { options: ['site_only', 'upgrade_plan'], defaultOption: 'site_only' },
    }, { db, at });
  }
  const parts = [];
  if (p.q) parts.push(`${p.q} מיילים חיוניים ממתינים לשליחה מחר`);
  if (p.dropped) parts.push(`${p.dropped} קישורים לא נשלחו (מכסת היום מלאה)`);
  return P.sendPush({ audience: 'manager', kind: 'mail_queue', title: 'מיילים חיוניים ממתינים', body: parts.join('. ') || 'מכסת המיילים של היום מלאה', data: { queued: p.q || 0, dropped: p.dropped || 0 } }, { db, at });
}

// =====================================================================================
// requestEmail – הכניסה של sendMail. mail: { to, kind, subject, text, orderId?, status?, essential?, alertType?, isDemo? }.
// opts: { db?, at? (ISO) }. בלי ספק – בדיוק התשובה של קודם, בלי לכתוב כלום.
// =====================================================================================
async function requestEmail(mail, opts) {
  const st = M.mailProviderState();
  if (!st.ok) return st.result;
  const m = mail || {};
  if (typeof m.to !== 'string' || !m.to || typeof m.kind !== 'string') return { sent: false, provider: st.provider, reason: 'bad-mail' };
  const o = opts || {};
  const db = o.db || getFirestore();
  const now = o.at ? Date.parse(o.at) : nowMs();
  const inline = { to: m.to, kind: m.kind, subject: m.subject || null, text: m.text || null, orderId: m.orderId || null, status: m.status || null, alertType: m.alertType || null, isDemo: m.isDemo === true, attempts: 0 };
  if (typeof m.essential === 'boolean') inline.essentialOverride = m.essential;
  return dispatch(db, db.collection('notifications').doc(), now, o.cfg, inline);
}

// =====================================================================================
// deliverOrderEvent – נקרא מ-orderFlow.notifyOrderEvent אחרי הבדיקות, עם מסמך האזור האישי (doc) שהוכן שם.
// עם tx – הכול נכתב בתוך הטרנזקציה של המעבר, בלי קריאות (applyTransition לא מחכה), והשליחה – processMailQueue.
// בלי tx – נכתב ונשלח מיד.
// =====================================================================================
function deliverOrderEvent(db, ref, doc, order, kind, o) {
  const toManager = doc.to === 'manager';
  const mailKind = toManager ? null : mailKindFor(order, kind);
  const to = order && order.contact && typeof order.contact.email === 'string' ? order.contact.email : null;
  const withMail = !!(mailKind && to && M.mailProviderState().ok);
  const withPush = toManager && P.pushProviderState().ok;
  const site = withPush ? Object.assign({}, doc, { pushState: 'queued' }) : doc;
  const mailRef = withMail ? db.collection('notifications').doc() : null;
  const mailDoc = withMail ? Object.assign({
    channel: 'email', kind: mailKind, essential: ESSENTIAL_DEFAULT.includes(mailKind), to, customerUid: null, orderId: order.id,
    state: 'queued', sendAfter: doc.createdAt, attempts: 0, createdAt: doc.createdAt, template: mailKind, vars: { orderNumber: order.orderNumber || '' },
  }, order.isDemo === true ? { isDemo: true } : {}) : null;
  if (o.tx) {
    o.tx.set(ref, site);
    if (mailDoc) o.tx.set(mailRef, mailDoc);
    return Promise.resolve(ref);
  }
  return (async () => {
    await ref.set(site);
    const now = Date.parse(doc.createdAt) || nowMs();
    if (mailDoc) { await mailRef.set(mailDoc); await dispatch(db, mailRef, now).catch(() => {}); }
    if (withPush) await dispatchSitePush(db, ref, now).catch(() => {});
    return ref;
  })();
}

// Push של התראה למנהל (מסמך באזור ההתראות עם pushState 'queued'). הטרנזקציה מוודאת שזה עדיין 'queued' – אין Push כפול.
async function dispatchSitePush(db, ref, now) {
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.get('pushState') !== 'queued') return null;
    const n = s.data();
    let orderNumber = '';
    if (n.orderId) { const ord = await tx.get(db.doc('orders/' + n.orderId)); orderNumber = ord.exists ? String(ord.get('orderNumber') || '') : ''; }
    const sp = await tx.get(db.doc('settings/private'));
    const off = sp.exists && sp.get('staffAlerts.push') && sp.get('staffAlerts.push')[n.kind] === false;
    tx.update(ref, { pushState: off ? 'off' : 'sent', pushAt: iso(now) });
    return off ? null : { kind: n.kind, orderNumber, isDemo: n.isDemo === true };
  });
  if (!r) return false;
  const body = fill(OPS_PUSH[r.kind] || 'התראה חדשה במסך ההזמנות', { orderNumber: r.orderNumber });
  const res = await P.sendPush({ audience: 'manager', kind: r.kind, title: 'התראה', body, isDemo: r.isDemo }, { db, at: iso(now) });
  if (!res.sent) await ref.update({ pushState: 'failed' }).catch(() => {});
  return res.sent === true;
}

// =====================================================================================
// processMailQueue(now?) – הפעולה המתוזמנת. מחזירה ספירה. פריט שכבר לא 'queued' (נשלח בריצה אחרת) – מדלגים.
// =====================================================================================
async function processMailQueue(now) {
  const db = getFirestore();
  const t = Number.isFinite(now) ? now : nowMs();
  const out = { sent: 0, siteOnly: 0, queued: 0, held: 0, failed: 0, skipped: 0, pushes: 0, errors: 0 };
  if (M.mailProviderState().ok) {
    const q = await db.collection('notifications').where('state', '==', 'queued').limit(500).get();
    const due = q.docs.filter((d) => d.get('channel') === 'email' && (!d.get('sendAfter') || Date.parse(d.get('sendAfter')) <= t))
      .sort((a, b) => String(a.get('createdAt') || '').localeCompare(String(b.get('createdAt') || '')));
    const cfg = due.length ? await loadNotifySettings(db) : null;
    for (const d of due) {
      try {
        const r = await dispatch(db, d.ref, t, cfg);
        const k = { sent: 'sent', site_only: 'siteOnly', queued: 'queued', held: 'held', failed: 'failed', skipped: 'skipped' }[r.state] || 'errors';
        out[k]++;
      } catch (e) { out.errors++; }
    }
  }
  if (P.pushProviderState().ok) {
    const q = await db.collection('notifications').where('pushState', '==', 'queued').limit(200).get();
    for (const d of q.docs) { try { if (await dispatchSitePush(db, d.ref, t)) out.pushes++; } catch (e) { out.errors++; } }
  }
  return out;
}

// =====================================================================================
// "שלחו לי קישור" – עד limits.loginLinkDailyCap ביום לכל האתר (פרק 9.3, סעיף 3). המונה – במסמך היום, בטרנזקציה.
// loginRequestsLeft – בדיקה בלי לשמור. reserveLoginRequest – שומר מקום (true) או מסרב (false).
// =====================================================================================
const LOGIN_CAP_MESSAGE = 'הגענו למספר הקישורים שאפשר לשלוח היום. אפשר להיכנס מהקישור שבכל מייל הזמנה, או לנסות מחר';
async function loginRequestsLeft(db, cap, now) {
  const d = await dayRefOf(db, now).get();
  return cap - (d.exists ? d.get('loginLinks') || 0 : 0);
}
async function reserveLoginRequest(db, cap, now) {
  const ref = dayRefOf(db, now);
  return db.runTransaction(async (tx) => {
    const d = await tx.get(ref);
    if ((d.exists ? d.get('loginLinks') || 0 : 0) >= cap) return false;
    tx.set(ref, { date: ilDate(now), sys: 'mail_day', loginLinks: FieldValue.increment(1) }, { merge: true });
    return true;
  });
}

// =====================================================================================
// התראות תפעול לצוות (פרק 6.3) – Push בלבד
// =====================================================================================
// הזמנה חדשה – לכל העובדים ולמנהל. "הזמנה חדשה #1234", בלי שם וכתובת.
async function notifyNewOrder(db, order) {
  if (!order || !order.orderNumber) return { sent: false, reason: 'no-order' };
  return P.sendPush({ audience: 'staff', kind: 'new_order', title: 'הזמנה חדשה', body: `הזמנה חדשה #${order.orderNumber}`, isDemo: order.isDemo === true }, { db: db || getFirestore() });
}

// הזמנה שלא נבדקה stock.alertAfterHours (24) שעות מאז "התקבלה" ← התראה אחת למנהל (מסמך עם מזהה קבוע – לא נוצר פעמיים).
async function runNotifyAlerts(db, now) {
  const t = Number.isFinite(now) ? now : nowMs();
  const cfg = await loadNotifySettings(db);
  const out = { stockOverdue: 0, errors: 0 };
  const q = await db.collection('orders').where('status', '==', 'received').limit(500).get();
  for (const d of q.docs) {
    const since = Date.parse(d.get('receivedAt') || '');
    if (!since || t - since < cfg.stockAlertHours * 3600000) continue;
    const ref = db.doc('notifications/ops_stock_' + d.id);
    try {
      await ref.create(Object.assign({
        channel: 'site', kind: 'stock_check_overdue', essential: false, to: 'manager', customerUid: null, orderId: d.id, state: 'site_only',
        sendAfter: null, attempts: 0, createdAt: iso(t),
      }, P.pushProviderState().ok ? { pushState: 'queued' } : {}, d.get('isDemo') === true ? { isDemo: true } : {}));
      out.stockOverdue++;
      await dispatchSitePush(db, ref, t).catch(() => {});
    } catch (e) {
      if (!(e && (e.code === 6 || /already exists/i.test(String(e.message))))) out.errors++;
    }
  }
  return out;
}

// === שלב 5.5 – התחלה ===
// ערוצי SMS ו-וואטסאפ – תשתית כבויה (ב17). לא מחוברים לאירועי ההזמנה ולא לאף ספק אמיתי; מי שירצה לשלוח יקרא ל-requestChannelMessage.
//   מתג: settings/manager.channels.smsEnabled / whatsappEnabled (ברירת מחדל: כבוי).
//   ספק: SMS_PROVIDER / WHATSAPP_PROVIDER = none (או ריק) / log. כל ערך אחר – "ספק לא מחובר".
//   מתג כבוי ← לא נכתב כלום (state 'off'). מתג דלוק + בלי ספק ← מסמך ב-notifications במצב 'held' עם סיבה, ושום הודעה לא יוצאת.
//   מתג דלוק + ספק log ← שורה ביומן מקומי (קובץ בתיקייה הזמנית) + מסמך במצב 'logged'. אין שום פנייה ברשת בשום מצב.
//   במסמך לא נשמרים טקסט ההודעה או מספר הטלפון המלא (רק 4 ספרות אחרונות), כדי שלא יישמרו פרטים אישיים.
const CHANNELS = { sms: { env: 'SMS_PROVIDER', flag: 'channels.smsEnabled' }, whatsapp: { env: 'WHATSAPP_PROVIDER', flag: 'channels.whatsappEnabled' } };
const channelLogFile = (ch) => require('node:path').join(require('node:os').tmpdir(), `large-pami-${ch}.log`);
function channelProviderState(ch) {
  const c = CHANNELS[ch];
  const provider = (c && process.env[c.env]) || '';
  if (!c) return { ok: false, provider, reason: 'bad-channel' };
  if (provider === '' || provider === 'none') return { ok: false, provider: 'none', reason: 'no-provider' };
  if (provider === 'log') return M.logProviderAllowed() ? { ok: true, provider } : { ok: false, provider, reason: 'log-not-allowed-here' };
  return { ok: false, provider, reason: 'provider-not-connected' };
}
// msg: { channel: 'sms'|'whatsapp', to (טלפון), kind, text, orderId?, isDemo? }. opts: { db?, at? (ISO) }
async function requestChannelMessage(msg, opts) {
  const m = msg || {};
  const c = CHANNELS[m.channel];
  if (!c) return { sent: false, state: 'failed', reason: 'bad-channel' };
  if (typeof m.to !== 'string' || !m.to.trim() || typeof m.kind !== 'string' || !m.kind) return { sent: false, state: 'failed', reason: 'bad-message' };
  const o = opts || {};
  const db = o.db || getFirestore();
  const now = o.at ? Date.parse(o.at) : nowMs();
  const mgr = await db.doc('settings/manager').get();
  if (!(mgr.exists && mgr.get(c.flag) === true)) return { sent: false, state: 'off', reason: 'channel-off' };
  const st = channelProviderState(m.channel);
  const digits = m.to.replace(/\D/g, '');
  const ref = db.collection('notifications').doc();
  const doc = {
    channel: m.channel, kind: m.kind, to: digits ? '***' + digits.slice(-4) : null, customerUid: null, orderId: m.orderId || null,
    state: st.ok ? 'logged' : 'held', reason: st.ok ? null : st.reason, provider: st.provider || 'none', attempts: 0, sendAfter: iso(now), createdAt: iso(now), updatedAt: iso(now),
  };
  if (m.isDemo === true) doc.isDemo = true;
  await ref.set(doc);
  if (!st.ok) return { sent: false, state: 'held', reason: st.reason, notificationId: ref.id };
  const line = JSON.stringify({ at: iso(now), provider: st.provider, channel: m.channel, to: m.to, kind: m.kind, text: m.text || null }) + '\n';
  await require('node:fs').promises.appendFile(channelLogFile(m.channel), line, { mode: 0o600 });
  return { sent: false, logged: true, state: 'logged', provider: st.provider, notificationId: ref.id };
}
// === שלב 5.5 – סוף ===

module.exports = {
  deliverOrderEvent, requestEmail, processMailQueue, dispatch, dispatchSitePush, decideEmail, mailKindFor, loadNotifySettings,
  reserveLoginRequest, loginRequestsLeft, rebuildPaymentLink, canQueue, TEXT_SAFE, notifyNewOrder, runNotifyAlerts, nextIlMidnight, ilDate,
  requestChannelMessage, channelProviderState, channelLogFile,
  ESSENTIAL_DEFAULT, NO_QUEUE, TEMPLATES, OPS_PUSH, LOGIN_CAP_MESSAGE,
};
