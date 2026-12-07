'use strict';
// updateSiteSettings: אילו שדות בהגדרות מותר לשנות, ואיך בודקים כל ערך.
// מפתח = נתיב השדה במסמך (בנקודות), כמו בפרק 8.4. שדה שלא ברשימה נדחה ("שדה לא מוכר").
// לא ברשימה בכוונה (המבנה שלהם לא הוגדר באפיון, או שהם לשלבים הבאים): lead.busyPeriods,
// notifications.channels / templates / essentialTypes, staffAlerts.push. (assistant.* – נוסף בשלב 3.7ב, חלק מהשדות.)

const { FieldError, parseMoney, toShekels, validVatRate } = require('./money');
const { str, bool, int, idList, strList } = require('./catalog');

const money = (allowNull) => (v, L) => toShekels(parseMoney(v, L, { allowNull }));
const integer = (min, max, allowNull) => (v, L) => int(v, L, min, max, { allowNull });
const percent = (v, L) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new FieldError(`${L}: אחוז בין 0 ל-100`);
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) throw new FieldError(`${L}: לכל היותר 2 ספרות אחרי הנקודה`);
  return v;
};
const text = (max, allowNull) => (v, L) => {
  const t = str(v, L, { max });
  if (t === null && !allowNull) throw new FieldError(`${L}: חסר ערך`);
  return t;
};
const hhmm = (v, L) => {
  if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new FieldError(`${L}: שעה בצורה HH:MM`);
  return v;
};
// ימים יחסית למועד תשלום (תזכורות בשוטף): מספרים שלמים בין -60 ל-365, עד 10, בלי כפילויות. נשמר ממוין.
const dayOffsets = (v, L) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > 10) throw new FieldError(`${L}: רשימה של 1 עד 10 מספרי ימים (למשל -3, 0, 7)`);
  for (const d of v) if (!Number.isInteger(d) || d < -60 || d > 365) throw new FieldError(`${L}: כל ערך – מספר ימים שלם בין -60 (לפני המועד) ל-365 (אחרי)`);
  if (new Set(v).size !== v.length) throw new FieldError(`${L}: יום מופיע פעמיים`);
  return v.slice().sort((a, b) => a - b);
};
// תזכורות תשלום ללקוח אחד (wholesale_terms/{uid}.paymentReminders): null = לפי ההגדרה הכללית; { enabled: false } = כבוי;
// { enabled: true, days: [...] } = זמנים משלו
function cleanPaymentReminders(v, L = 'תזכורות תשלום') {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new FieldError(`${L}: לא תקינות`);
  for (const k of Object.keys(v)) if (!['enabled', 'days'].includes(k)) throw new FieldError(`${L}: שדה לא מוכר: ${String(k).slice(0, 40)}`);
  if (typeof v.enabled !== 'boolean') throw new FieldError(`${L}: enabled – כן או לא`);
  if (!v.enabled) return { enabled: false };
  if (v.days == null) return { enabled: true };
  return { enabled: true, days: dayOffsets(v.days, `${L} – ימים`) };
}
// === שלב 2.3 – התחלה === מספר התחלתי לכל סוג מסמך: { tax_invoice_receipt?, tax_invoice?, credit_invoice?, receipt? }, שלם 1–999999999.
// משפיע רק על מונה שעוד לא התחיל (invoice_counters/{סוג} לא קיים).
const startNumbers = (v, L) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new FieldError(`${L}: צריך להיות רשימה לפי סוג מסמך`);
  const out = {};
  for (const k of Object.keys(v)) {
    if (!['tax_invoice_receipt', 'tax_invoice', 'credit_invoice', 'receipt'].includes(k)) throw new FieldError(`${L}: סוג מסמך לא מוכר: ${String(k).slice(0, 40)}`);
    out[k] = int(v[k], `${L}.${k}`, 1, 999999999);
  }
  return out;
};
// === שלב 2.3 – סוף ===
const enumOf = (...vals) => (v, L) => { if (!vals.includes(v)) throw new FieldError(`${L}: אחד מ-${vals.join(' / ')}`); return v; };
const textMap = (v, L) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new FieldError(`${L}: צריך להיות רשימה של כיתובים`);
  const keys = Object.keys(v);
  if (keys.length > 100) throw new FieldError(`${L}: עד 100 כיתובים`);
  const out = {};
  for (const k of keys) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k) || k in Object.prototype) throw new FieldError(`${L}: שם כיתוב לא תקין (${k.slice(0, 40)})`);
    out[k] = text(2000, false)(v[k], `${L}.${k}`);
  }
  return out;
};
const ZONE_KEYS = ['id', 'name', 'fee', 'freeFrom', 'manualFee', 'pickupOnly'];
const zones = (v, L) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > 20) throw new FieldError(`${L}: רשימה של 1 עד 20 אזורים`);
  const ids = new Set();
  return v.map((z, i) => {
    const l = `${L}[${i + 1}]`;
    if (!z || typeof z !== 'object') throw new FieldError(`${l}: אזור לא תקין`);
    for (const k of Object.keys(z)) if (!ZONE_KEYS.includes(k)) throw new FieldError(`${l}: שדה לא מוכר: ${k}`);
    if (typeof z.id !== 'string' || !/^[a-z0-9_]{1,40}$/.test(z.id)) throw new FieldError(`${l}: מזהה אזור לא תקין`);
    if (ids.has(z.id)) throw new FieldError(`${l}: מזהה אזור כפול (${z.id})`);
    ids.add(z.id);
    const out = {
      id: z.id, name: text(60, false)(z.name, `${l} – שם`),
      fee: toShekels(parseMoney(z.fee, `${l} – דמי משלוח`, { allowNull: true })),
      freeFrom: toShekels(parseMoney(z.freeFrom, `${l} – משלוח חינם מ-`, { allowNull: true })),
      manualFee: z.manualFee === undefined ? false : bool(z.manualFee, `${l} – העובד קובע`),
      pickupOnly: z.pickupOnly === undefined ? false : bool(z.pickupOnly, `${l} – איסוף בלבד`),
    };
    if (!out.manualFee && !out.pickupOnly && out.fee === null) throw new FieldError(`${l}: חסרים דמי משלוח (או "העובד קובע", או "איסוף בלבד")`);
    return out;
  });
};
const BANNER_KEYS = ['imagePath', 'title', 'link', 'active', 'order'];
const banners = (v, L) => {
  if (!Array.isArray(v) || v.length > 20) throw new FieldError(`${L}: עד 20 באנרים`);
  return v.map((b, i) => {
    const l = `${L}[${i + 1}]`;
    if (!b || typeof b !== 'object') throw new FieldError(`${l}: באנר לא תקין`);
    for (const k of Object.keys(b)) if (!BANNER_KEYS.includes(k)) throw new FieldError(`${l}: שדה לא מוכר: ${k}`);
    if (typeof b.imagePath !== 'string' || !/^site\/banners\/[A-Za-z0-9_.-]{1,120}$/.test(b.imagePath)) {
      throw new FieldError(`${l}: תמונה – צריך נתיב בתיקייה site/banners/ (מעלים קודם דרך bannerImage)`);
    }
    const link = str(b.link, `${l} – קישור`, { max: 300 });
    if (link !== null && !/^\/[^\s]*$/.test(link) && !/^https:\/\/[^\s]+$/.test(link)) throw new FieldError(`${l} – קישור: רק כתובת באתר (מתחילה ב-/) או https://`);
    return {
      imagePath: b.imagePath, title: text(120, true)(b.title, `${l} – כותרת`), link,
      active: b.active === undefined ? true : bool(b.active, `${l} – פעיל`), order: int(b.order === undefined ? i + 1 : b.order, `${l} – סדר`, 0, 1000),
    };
  });
};

const FIELDS = {
  public: {
    siteMode: enumOf('demo', 'live'),
    'shipping.zones': zones,
    'lead.minLeadTimeHours': integer(0, 2000),
    'pickup.holdDays': integer(0, 60),
    'pickup.slotMinutes': integer(5, 600),
    'pickup.hours.sunThu.open': hhmm, 'pickup.hours.sunThu.close': hhmm,
    'pickup.hours.friWinter.open': hhmm, 'pickup.hours.friWinter.close': hhmm,
    'pickup.hours.friSummer.open': hhmm, 'pickup.hours.friSummer.close': hhmm,
    'support.phone': text(30, true), 'support.whatsapp': text(30, true), 'support.email': text(120, true), 'support.hours': text(300, true),
    'payments.amountPerInstallment': (v, L) => toShekels(parseMoney(v, L, { allowZero: false })),
    'payments.maxInstallments': integer(1, 36),
    'payments.interestFree': bool,
    'quantity.defaultMarginPercent': percent,
    'suggestions.reserve.active': bool,
    'suggestions.reserve.percentOfGuests': percent,
    'suggestions.reserve.productIds': (v, L) => idList(v, L, 50),
    'suggestions.serving.types': (v, L) => strList(v, L, 30, 40),
    'home.banners': banners,
    'home.texts': textMap,
    copy: textMap,
    'store.address': text(300, true),
  },
  private: {
    'pickup.reminderHoursBeforeExpiry': integer(0, 720),
    'stock.checkTargetHours': integer(0, 720),
    'stock.alertAfterHours': integer(0, 720),
    'payments.authValidityHours': integer(1, 2000, true),
    'payments.authExpiryWarnPercent': percent,
    'payments.retryTimeoutHours': integer(1, 720),
    'payments.pendingPaymentTimeoutMinutes': integer(5, 1440),
    'payments.deferredReminderDays': dayOffsets,
    'customerApproval.timeoutHours': integer(1, 720),
    'notifications.emailNonEssentialStopAt': integer(0, 100000),
    'notifications.emailDailyHardLimit': integer(0, 100000),
    'invoices.vatRate': (v, L) => { const r = validVatRate(v); if (r === null) throw new FieldError(`${L}: אחוז בין 0 ל-100`); return percent(v, L); },
    'invoices.allocationThreshold': money(true),
    // === שלב 2.3 – התחלה === פרטי העסק בחשבונית (ה5), מספר התחלתי לכל סוג מסמך (ה1), וסימון "מסמך בדיקה"
    'invoices.businessName': text(150, true),
    'invoices.businessId': text(30, true),
    'invoices.businessAddress': text(300, true),
    'invoices.startNumbers': startNumbers,
    'invoices.demoWatermark': bool,
    // === שלב 2.3 – סוף ===
    'staffSession.idleLogoutMinutes': integer(1, 1440),
    'staffSession.fullLoginDays': integer(1, 90),
    'staffSession.appLockMinutes': integer(1, 1440),
    'customerSession.deviceRememberDays': integer(1, 365),
    'customerSession.loginLinkMinutes': integer(5, 1440),
    // === שלב 3.7ב – התחלה === הגדרות עוזר הצ'אט (אפיון 13.7). הטווחים – בדיוק אלה של readSettings ב-lib/assistant.js
    // (ושל SITE_MAX ב-lib/visitorLimit.js לתקרה הכללית). ערך מחוץ לטווח נדחה כאן, ולא "מתקבל ומתעלמים ממנו" אצל העוזר.
    // ההגדרות של 3.7 שלא ברשימה (model, rankingMode, blockedPhrases, maxSuggestions) – לא נדרשו בשלב הזה, ונדחות כ"שדה לא מוכר".
    'assistant.enabled': bool,
    'assistant.monthlyBudgetIls': (v, L) => { const n = toShekels(parseMoney(v, L)); if (n > 100000) throw new FieldError(`${L}: עד 100,000 ₪`); return n; },
    'assistant.budgetAlertPercent': integer(1, 100),
    'assistant.maxMessagesPerVisitorPerHour': integer(1, 10000),
    'assistant.maxMessagesPerVisitorPerDay': integer(1, 100000),
    'assistant.maxMessagesSitePerHour': integer(1, 100000),
    'assistant.maxMessagesPerConversation': integer(1, 200),
    'assistant.maxMessageChars': integer(20, 2000),
    'assistant.retentionDays': integer(1, 365),
    // === שלב 3.7ב – סוף ===
  },
  manager: {
    'limits.loginLinkDailyCap': integer(0, 100000),
    'limits.paymentAttemptsPerHour': integer(1, 1000),
    'limits.loginLinksPerHourPerEmail': integer(1, 1000),
    'limits.scanDailyPerEmployee': integer(0, 100000),
    'limits.maxFileMb': integer(1, 50),
    // === שלב 2.7 – התחלה === (שם חדש – דורש עדכון בחוזה)
    'limits.productRequestsPerHour': integer(1, 1000),
    // === שלב 2.7 – סוף ===
    // === שלב 5.5 – התחלה === מתגי ערוץ וואטסאפ ו-SMS (כבויים כברירת מחדל; בלי ספק מחובר שום הודעה לא יוצאת)
    'channels.smsEnabled': bool,
    'channels.whatsappEnabled': bool,
    // === שלב 5.5 – סוף ===
    // === שלב 5.1 – התחלה === ניסיונות קוד קופון שגוי בשעה למכשיר (ב10, ברירת מחדל 5). השם בחוזה של שלבים 3–5
    'limits.couponAttemptsPerHour': integer(1, 1000),
    // === שלב 5.1 – סוף ===
    // === שלב 5.3 – התחלה === תוקף ברירת המחדל של זיכוי חדש, בימים (ב15: 365). השם בחוזה של שלבים 3–5
    'credits.defaultValidityDays': integer(1, 3650),
    // === שלב 5.3 – סוף ===
    // === שלב 3.6ב – התחלה === תקרה כללית לכל האתר, לשעה (לא תלויה ב-IP). שם חדש – דורש עדכון בחוזה
    'limits.tableSetSitePerHour': integer(1, 100000),
    'limits.listToCartSitePerHour': integer(1, 100000),
    'limits.couponInvalidSitePerHour': integer(1, 100000),
    // === שלב 3.6ב – סוף ===
    // === שלב 4.4 – התחלה === השולחן שלי בצילום: העלאות ביום ללקוח (באפיון 20.4, ברירת מחדל 10), ותקרה כללית לשעה (שם חדש – דורש עדכון בחוזה)
    'limits.customerPhotoUploadsPerDay': integer(1, 1000),
    'limits.customerPhotoSitePerHour': integer(1, 100000),
    'limits.customerPhotoUrlSitePerHour': integer(1, 100000),
    // === שלב 4.4 – סוף ===
    'securityAlerts.failedLoginsPerHour': integer(1, 10000),
    'securityAlerts.priceChangeProducts': integer(1, 100000),
    'securityAlerts.chargeAbove': money(false),
    'securityAlerts.failedPaymentsPerHour': integer(1, 10000),
    'securityAlerts.ordersByEmployeePerHour': integer(1, 10000),
    'securityAlerts.maxEmailsPerDay': integer(1, 10000),
    'securityAlerts.sameTypeIntervalMinutes': integer(1, 10000),
  },
};

// values: { 'support.phone': '...', ... } ← { clean: { path: value }, errors: [] }
function cleanSettings(doc, values) {
  const spec = FIELDS[doc];
  const clean = {};
  const errors = [];
  for (const [k, v] of Object.entries(values)) {
    if (!Object.prototype.hasOwnProperty.call(spec, k)) { errors.push(`שדה לא מוכר בהגדרות ${doc}: ${String(k).slice(0, 60)}`); continue; }
    try { clean[k] = spec[k](v, k); } catch (e) { if (e instanceof FieldError) errors.push(e.message); else throw e; }
  }
  return { clean, errors };
}

module.exports = { FIELDS, cleanSettings, cleanPaymentReminders, dayOffsets };
