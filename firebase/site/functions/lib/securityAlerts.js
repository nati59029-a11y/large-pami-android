'use strict';
// שלב 2.5: התראות אבטחה למנהל – במייל וגם ב-Push (אפיון פרק 7.3; 2-אבטחה.md פרק 12.3). בלי התראות עוזר הצ'אט (שלב אחר).
//
//   raiseSecurityAlert(db, type, info?, opts?)  – התראה אחת:
//       1. מסמך באזור ההתראות של המנהל (notifications: channel 'site', kind 'security_alert', to 'manager') – "רשימה במסך המנהל".
//       2. Push למנהל – תמיד. טקסט כללי, בלי פרטי לקוח.
//       3. מייל למנהל (מ-admins/{uid}.email) דרך מנגנון 9.3: חיוני; עד securityAlerts.maxEmailsPerDay (10) ביום,
//          ואותו סוג פעם ב-sameTypeIntervalMinutes (60). מעבר לזה – Push בלבד (המייל נרשם כ-'held').
//   recordSecurityEvent(db, type, key, opts?)    – ספירה בחלון של שעה (טרנזקציה). כשעוברים את הסף מ-settings/manager – התראה, פעם בשעה.
//   afterCharge / afterMoneyOut / afterPriceChange – "ווים" קצרים שהקוד הקיים קורא להם (orderMoney, catalogApi, checkout, orderFlow).
//
// ספים (settings/manager.securityAlerts – רק המנהל קורא, פרק 16 הכרעה 15): failedLoginsPerHour (5), priceChangeProducts (20),
// chargeAbove (3,000 ₪), failedPaymentsPerHour (10), ordersByEmployeePerHour (50), maxEmailsPerDay (10), sameTypeIntervalMinutes (60).
// כל ההגדרות – הנחה (פרק 7.3).

const crypto = require('node:crypto');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const N = require('./notify');
const P = require('./push');

const OF = () => require('./orderFlow');
const nowMs = () => OF().clock.now();
const iso = (ms) => new Date(ms).toISOString();

// סוגי ההתראות (שורות טבלה 7.3, חוץ מהעוזר). title – גם ל-Push, ולכן כללי בלבד.
const TYPES = {
  staff_change: { title: 'שינוי בהרשאות הצוות', detail: 'עובד נוסף, הושבת או קיבל הרשאת מנהל.' },
  staff_new_device: { title: 'כניסת צוות ממכשיר או ממקום חדש', detail: 'אם זה לא אתם או עובד שלכם – החליפו סיסמה והשביתו את המשתמש.' },
  failed_logins: { title: 'כניסות כושלות לחשבון צוות', detail: 'ייתכן ניסיון לנחש סיסמה.', threshold: 'failedLoginsPerHour', def: 5, more: false },
  price_change: { title: 'שינוי מחירים רחב או שינוי במחירון הסיטונאי', detail: 'בדקו שהשינוי מכוון.' },
  money_out: { title: 'זיכוי, ביטול אחרי חיוב או חיוב גבוה', detail: 'כסף יוצא או סכום חריג.' },
  deferred_payment: { title: 'סימון "התקבל תשלום" בשוטף, או לקוח שעבר ל"לגבות"', detail: 'בדקו שהסימון נכון.' },
  failed_payments: { title: 'הרבה תשלומים שנכשלו', detail: 'ייתכן ניסיון לבדוק כרטיסים גנובים.', threshold: 'failedPaymentsPerHour', def: 10, more: true },
  employee_orders: { title: 'עובד פתח הרבה הזמנות בזמן קצר', detail: 'ייתכן שאיבה של פרטי לקוחות.', threshold: 'ordersByEmployeePerHour', def: 50, more: true },
  app_check: { title: 'App Check חוסם הרבה בקשות', detail: 'ייתכן התקפה אוטומטית.' },
  // === שלב 3.6ב – התחלה === (שם חדש – דורש עדכון בחוזה: alertType=coupon_guessing)
  coupon_guessing: { title: 'הרבה קודי קופון שגויים באתר', detail: 'ייתכן ניסיון לנחש קודי קופון. עד סוף השעה בדיקת קופונים חסומה לכל הלקוחות. אם הקוד דלף – כבו אותו במסך הקופונים.' },
  // === שלב 3.6ב – סוף ===
};

async function thresholds(db) {
  const s = await db.doc('settings/manager').get();
  const g = (k) => (s.exists ? s.get('securityAlerts.' + k) : undefined);
  const int = (v, d) => (Number.isInteger(v) && v >= 1 && v <= 100000 ? v : d);
  const money = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
  return {
    failedLoginsPerHour: int(g('failedLoginsPerHour'), 5), priceChangeProducts: int(g('priceChangeProducts'), 20),
    chargeAbove: money(g('chargeAbove'), 3000), failedPaymentsPerHour: int(g('failedPaymentsPerHour'), 10),
    ordersByEmployeePerHour: int(g('ordersByEmployeePerHour'), 50),
  };
}

async function managerEmails(db) {
  const a = await db.collection('admins').get();
  return [...new Set(a.docs.map((d) => d.get('email')).filter((e) => typeof e === 'string' && /^[^@\s]+@[^@\s]+$/.test(e)))];
}

// info: { orderNumber?, detail? (למייל בלבד; בלי פרטי לקוח), isDemo? }. opts: { at? (ISO) }
async function raiseSecurityAlert(db0, type, info, opts) {
  // === שלב 3.7 – התחלה === התראות עוזר הצ'אט (טבלה 7.3): הסוג מגיע מ-lib/assistant.js ב-opts.typeDef, בלי להוסיף ל-TYPES (שנבדק ב-92)
  const t = TYPES[type] || (/^assistant_/.test(type) && opts && opts.typeDef && typeof opts.typeDef.title === 'string' ? opts.typeDef : undefined);
  // === שלב 3.7 – סוף ===
  if (!t) throw new Error('raiseSecurityAlert: סוג לא מוכר: ' + type);
  const db = db0 || getFirestore();
  const i = info || {};
  const o = opts || {};
  const at = o.at || iso(nowMs());
  const ord = i.orderNumber ? ` (הזמנה #${i.orderNumber})` : '';
  const ref = db.collection('notifications').doc();
  await ref.set(Object.assign({
    channel: 'site', kind: 'security_alert', alertType: type, essential: true, to: 'manager', customerUid: null, orderId: null,
    state: 'site_only', sendAfter: null, attempts: 0, createdAt: at, title: t.title + ord,
  }, i.isDemo ? { isDemo: true } : {}));
  const push = await P.sendPush({ audience: 'manager', kind: 'security_alert', title: 'התראת אבטחה', body: t.title + ord, data: { alertType: type }, isDemo: i.isDemo }, { db, at }).catch(() => ({ sent: false, reason: 'push-error' }));
  const to = (await managerEmails(db)).join(', ');
  let email = { sent: false, reason: 'no-manager-email' };
  if (to) {
    const detail = [t.detail, typeof i.detail === 'string' ? i.detail.slice(0, 300) : ''].filter(Boolean).join(' ');
    const vars = { title: t.title + ord, detail };
    const cfg = await N.loadNotifySettings(db);
    const tpl = N.TEMPLATES.security_alert;
    const ct = cfg.templates.security_alert;
    const subj = ct && typeof ct.subject === 'string' && ct.subject.trim() ? ct.subject : tpl.subject;
    const text = ct && typeof ct.text === 'string' && ct.text.trim() ? ct.text : tpl.text;
    const fill = (s) => s.replace(/\{(title|detail)\}/g, (m, k) => vars[k]);
    email = await N.requestEmail({ to, kind: 'security_alert', alertType: type, subject: fill(subj), text: fill(text), isDemo: i.isDemo === true }, { db, at, cfg });
  }
  return { notificationId: ref.id, push, email };
}

// ספירה בחלון של שעה. key – למשל מזהה העובד או 'site'. מחזיר { count, alerted }
async function recordSecurityEvent(db0, type, key, opts) {
  const t = TYPES[type];
  if (!t || !t.threshold) throw new Error('recordSecurityEvent: סוג בלי סף: ' + type);
  const db = db0 || getFirestore();
  const o = opts || {};
  const now = o.at ? Date.parse(o.at) : nowMs();
  const th = (await thresholds(db))[t.threshold];
  const limit = t.more ? th + 1 : th; // "5 כניסות" – בחמישית; "יותר מ-10" – באחת-עשרה
  const id = crypto.createHash('sha256').update(String(key || 'site')).digest('hex').slice(0, 24);
  const ref = db.doc(`notifications/sys_secwin_${type}_${id}`);
  const res = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const times = (s.exists && Array.isArray(s.get('times')) ? s.get('times') : []).filter((x) => Number.isFinite(x) && now - x < 3600000 && x <= now + 60000);
    times.push(now);
    const keep = times.slice(-Math.max(limit + 5, 10));
    const last = s.exists ? s.get('alertedAt') : null;
    const alert = keep.length >= limit && (!last || now - Date.parse(last) >= 3600000);
    tx.set(ref, Object.assign({ sys: 'security_window', type, times: keep }, alert ? { alertedAt: iso(now) } : {}), { merge: true });
    return { count: keep.length, alert };
  });
  if (res.alert) await raiseSecurityAlert(db, type, { detail: `${res.count} פעמים בשעה האחרונה.`, isDemo: o.isDemo }, { at: iso(now) });
  return { count: res.count, alerted: res.alert };
}

// ---- ווים לקוד הקיים. לא זורקים: תקלה בהתראה לא מפילה פעולה שכבר הצליחה ----
// חיוב שהצליח: מעל securityAlerts.chargeAbove (₪) ← התראה. chargedAg – אגורות.
async function afterCharge(db, orderId, chargedAg, at) {
  try {
    const th = await thresholds(db);
    if (Number.isInteger(chargedAg) && chargedAg > Math.round(th.chargeAbove * 100)) {
      const s = await db.doc('orders/' + orderId).get();
      const order = s.exists ? s.data() : null;
      await raiseSecurityAlert(db, 'money_out', { orderNumber: order && order.orderNumber, detail: `חיוב של ${(chargedAg / 100).toFixed(2)} ₪, מעל הסף.`, isDemo: order && order.isDemo === true }, { at });
    }
  } catch (e) { /* לא מפיל את החיוב */ }
}
// זיכוי, או ביטול אחרי חיוב. refundedAg – אגורות שזוכו.
async function afterMoneyOut(db, order, refundedAg, cancelled, at) {
  try {
    if (!(refundedAg > 0)) return;
    await raiseSecurityAlert(db, 'money_out', { orderNumber: order && order.orderNumber, detail: `${cancelled ? 'ביטול אחרי חיוב' : 'זיכוי'}: ${(refundedAg / 100).toFixed(2)} ₪.`, isDemo: order && order.isDemo === true }, { at });
  } catch (e) { /* */ }
}
// שינוי מחירים: מחירון סיטונאי (כל שינוי), או יותר מ-priceChangeProducts מוצרים בבת אחת
async function afterPriceChange(db, { changedProducts, wholesale }) {
  try {
    const th = await thresholds(db);
    if (wholesale || changedProducts > th.priceChangeProducts) {
      await raiseSecurityAlert(db, 'price_change', { detail: wholesale ? 'שינוי במחירון הסיטונאי.' : `${changedProducts} מוצרים שונו בבת אחת.` });
    }
  } catch (e) { /* */ }
}
const safeRecord = (db, type, key) => recordSecurityEvent(db, type, key).catch(() => null);

module.exports = { raiseSecurityAlert, recordSecurityEvent, afterCharge, afterMoneyOut, afterPriceChange, safeRecord, thresholds, TYPES };
