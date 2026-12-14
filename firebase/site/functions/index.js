'use strict';
// פונקציות שרת של שלב 0 (מוכנות לפרסום, אבל לא מפורסמות מכאן):
//   scanDocument       – זיהוי חשבונית, מוצר או טופס משוב דרך Gemini, עם המפתח בכספת של השרת.
//   registerPushToken  – רישום הטלפון להתראות: staff/{uid}.pushTokens.
//   reportBackupStatus – עדכון מצב הגיבוי: app_backup_status/{uid} של השולח בלבד.
//   getBackupKey       – מפתח הצפנה קבוע לכל משתמש, נגזר מ-SITE_BACKUP_MASTER_KEY ומהמזהה שלו.
// כולן: רק מנהל (admins/{uid}) או עובד פעיל (staff/{uid}.active == true). התפקיד נקרא מהמסד בכל קריאה.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/siteMode'); // ב1/א1: כל סוגי הפונקציות עטופים במתג SITE_MODE (lib/siteMode.js)
const { setGlobalOptions } = require('firebase-functions/v2');
const { defineSecret, defineInt, defineString } = require('firebase-functions/params');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('./lib/siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { getStorage } = require('firebase-admin/storage');

const { requireStaff, inputObject } = require('./lib/roles');
const scan = require('./lib/scan');
const { deriveBackupKey, KEY_VERSION } = require('./lib/backupKey');

initializeApp();

// אזור ברירת המחדל של Firebase. מגבלת מופעים נמוכה – הגנה על העלות.
const REGION = 'us-central1';
setGlobalOptions({ region: REGION, maxInstances: 5 });

// ---- סודות (Secret Manager). באמולטור: ערכי דמה מתוך functions/.secret.local, שלא נכנס למאגר ----
const GEMINI_API_KEY = defineSecret('GEMINI_API_KEY');
// ב1/א5 (14.12.2026, החלטה ה3): סוד נפרד לאתר – לא BACKUP_MASTER_KEY של האפליקציה (אותו פרויקט). שם המשתנה בקוד נשאר כדי לא לשנות שורות אחרות.
const BACKUP_MASTER_KEY = defineSecret('SITE_BACKUP_MASTER_KEY');

// ---- הגדרות שאפשר לשנות בלי לגעת בקוד (functions/.env) ----
const SCAN_DAILY_LIMIT = defineInt('SCAN_DAILY_LIMIT', { default: 100, description: 'מספר זיהויים מותר ביום לכל משתמש' });
const SCAN_MAX_FILE_MB = defineInt('SCAN_MAX_FILE_MB', { default: 10, description: 'גודל מרבי לקובץ בזיהוי (MB)' });
const MAX_PUSH_TOKENS = defineInt('MAX_PUSH_TOKENS', { default: 5, description: 'מספר מרבי של טלפונים רשומים להתראות לכל משתמש' });
const GEMINI_API_BASE = defineString('GEMINI_API_BASE', { default: 'https://generativelanguage.googleapis.com', description: 'כתובת השירות של Gemini' });
const BACKUP_BUCKET = defineString('BACKUP_BUCKET', { default: '', description: 'שם ה-bucket של הגיבויים ב-Storage. ריק = ברירת המחדל של הפרויקט' });

// =====================================================================================
// scanDocument
// קלט:  { kind: 'invoice' | 'product' | 'feedback', files: [{ mimeType, data /* base64, בלי "data:...;base64," */ }] }
// פלט:  { text, data, model, usage: { day, used, limit } }
//   text  – בדיוק המחרוזת ש-shAIcall מחזירה היום באפליקציה (חלקי הטקסט של התשובה, מחוברים).
//   data  – אותה מחרוזת אחרי JSON.parse, כמו שהאפליקציה מפענחת היום (null אם לא JSON).
// =====================================================================================
exports.siteScanDocument = onCall(
  { secrets: [GEMINI_API_KEY], timeoutSeconds: 300, memory: '512MiB' },
  async (request) => {
    const who = await requireStaff(request);
    const input = inputObject(request);
    const maxBytes = SCAN_MAX_FILE_MB.value() * 1024 * 1024;
    const { kind, cfg, files } = scan.validateScanInput(input, maxBytes);
    const key = GEMINI_API_KEY.value();
    if (!key) throw new HttpsError('failed-precondition', 'אין מפתח לזיהוי חכם בשרת', { reason: 'no-key' });
    const limit = SCAN_DAILY_LIMIT.value();
    // תקציב הזמן מתחיל עכשיו: 100 שניות לחשבונית ולמוצר, 135 למשוב – תמיד פחות ממה שהטלפון מחכה
    const t = scan.timesFor(kind);
    const deadline = Date.now() + t.budgetMs;
    const usage = await scan.reserveScan(who.uid, limit);
    const stats = { sent: 0 };
    try {
      const body = scan.buildGeminiBody(kind, files);
      const r = await scan.callGemini(GEMINI_API_BASE.value().replace(/\/+$/, ''), key, body, t.timeoutMs, cfg.pro, { deadline, stats });
      return { text: r.text, data: scan.parseLikeApp(r.text), model: r.model, usage: { day: usage.day, used: usage.used, limit } };
    } catch (e) {
      // נספר במגבלה היומית כל ניסיון שבו יצאה בקשה ל-Gemini (גם אם נגמר הזמן או לא הגיעה תשובה – ייתכן שמשלמים עליו).
      // מוחזר למונה רק ניסיון שבו שום בקשה לא יצאה (למשל: התקציב נגמר עוד לפני, או שגיאת רשת).
      if (stats.sent === 0) await scan.refundScan(who.uid, usage.day);
      if (e instanceof HttpsError) throw e;
      throw new HttpsError('internal', 'שגיאה בזיהוי', { reason: 'internal' });
    }
  },
);

// =====================================================================================
// registerPushToken
// קלט: { token }  ←  מוסיף ל-staff/{uid}.pushTokens (בלי כפילויות). מעל MAX_PUSH_TOKENS – הישן ביותר יוצא.
// פלט: { ok: true, count, removed }
// =====================================================================================
const TOKEN_RE = /^[A-Za-z0-9_:.\-]+$/;
exports.siteRegisterPushToken = onCall(async (request) => {
  const who = await requireStaff(request);
  const input = inputObject(request);
  const token = typeof input.token === 'string' ? input.token.trim() : '';
  if (token.length < 20 || token.length > 4096 || !TOKEN_RE.test(token)) {
    throw new HttpsError('invalid-argument', 'מזהה הטלפון להתראות לא תקין', { reason: 'bad-token' });
  }
  const max = MAX_PUSH_TOKENS.value();
  const db = getFirestore();
  const ref = db.doc('staff/' + who.uid);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('failed-precondition', 'אין לך עדיין רשומה ברשימת העובדים (staff). המנהל צריך להוסיף אותה.', { reason: 'no-staff-doc' });
    const old = (Array.isArray(s.get('pushTokens')) ? s.get('pushTokens') : []).filter((t) => typeof t === 'string' && t !== token);
    const all = old.concat([token]);
    const kept = all.slice(Math.max(0, all.length - max));
    tx.update(ref, { pushTokens: kept });
    return { ok: true, count: kept.length, removed: all.length - kept.length };
  });
});

// =====================================================================================
// reportBackupStatus
// קלט: { file, device }  –  file = שם קובץ הגיבוי שכבר הועלה ל-app_backups/{uid}/ של השולח.
// השרת בודק שהקובץ באמת קיים, לוקח את הגודל מ-Storage (לא מהלקוח), ואת השעה מהשעון של השרת.
// כותב: app_backup_status/{uid} = { lastBackupAt (ISO), size, device }   ←  של השולח בלבד.
// =====================================================================================
const FILE_RE = /^[A-Za-z0-9._-]{1,200}$/;
exports.siteReportBackupStatus = onCall(async (request) => {
  const who = await requireStaff(request);
  const input = inputObject(request);
  const file = typeof input.file === 'string' ? input.file : '';
  if (!FILE_RE.test(file) || file === '.' || file === '..') throw new HttpsError('invalid-argument', 'שם קובץ הגיבוי לא תקין', { reason: 'bad-file' });
  if (input.uid != null && input.uid !== who.uid) throw new HttpsError('permission-denied', 'אפשר לעדכן רק את הגיבוי של עצמך', { reason: 'other-user' });
  const device = typeof input.device === 'string' ? input.device.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100) : '';
  const bucketName = BACKUP_BUCKET.value();
  const obj = (bucketName ? getStorage().bucket(bucketName) : getStorage().bucket()).file(`app_backups/${who.uid}/${file}`);
  const [exists] = await obj.exists();
  if (!exists) throw new HttpsError('not-found', 'קובץ הגיבוי לא נמצא בשרת', { reason: 'no-backup-file' });
  const [meta] = await obj.getMetadata();
  const status = { lastBackupAt: new Date().toISOString(), size: Number(meta.size) || 0, device };
  await getFirestore().doc('app_backup_status/' + who.uid).set(status);
  return status;
});

// =====================================================================================
// getBackupKey
// קלט: אין (אם נשלח uid של מישהו אחר – נדחה).  פלט: { key /* base64, 32 בתים */, alg: 'AES-GCM', bits: 256, version }
// =====================================================================================
exports.siteGetBackupKey = onCall({ secrets: [BACKUP_MASTER_KEY] }, async (request) => {
  const who = await requireStaff(request);
  const input = inputObject(request);
  if (input.uid != null && input.uid !== who.uid) throw new HttpsError('permission-denied', 'אפשר לקבל רק את המפתח של עצמך', { reason: 'other-user' });
  const key = deriveBackupKey(BACKUP_MASTER_KEY.value(), who.uid);
  return { key: key.toString('base64'), alg: 'AES-GCM', bits: 256, version: KEY_VERSION };
});

// =====================================================================================
// שלב 1.4: קטלוג, מחירים, עלות, ייבוא, תמונות והגדרות האתר (functions/lib/catalogApi.js).
// כולן "דרך שרת" לפי טבלה 3.3: רק מנהל, חוץ מ-processProductPhoto (גם עובד פעיל – העלאת צילומים).
// =====================================================================================
const catalog = require('./lib/catalogApi');
// אותו bucket שבו האפליקציה שומרת קבצים. ריק = ברירת המחדל של הפרויקט (באמולטור: demo-largpeami, כמו הגיבויים).
const siteBucket = () => (BACKUP_BUCKET.value() ? getStorage().bucket(BACKUP_BUCKET.value()) : getStorage().bucket());

exports.siteSaveProduct = onCall((request) => catalog.saveProduct(request));
exports.saveCategory = onCall({ memory: '512MiB' }, (request) => catalog.saveCategory(request, siteBucket()));
exports.setProductCost = onCall((request) => catalog.setProductCost(request));
exports.setWholesalePrices = onCall((request) => catalog.setWholesalePrices(request));
exports.setVariantSoldOut = onCall((request) => catalog.setVariantSoldOut(request));
exports.siteImportProducts = onCall({ timeoutSeconds: 300, memory: '512MiB' }, (request) => catalog.importProducts(request));
exports.processProductPhoto = onCall({ timeoutSeconds: 120, memory: '1GiB' }, (request) => catalog.processProductPhoto(request, siteBucket()));
exports.assignProductPhoto = onCall({ timeoutSeconds: 120 }, (request) => catalog.assignProductPhoto(request, siteBucket()));
exports.updateSiteSettings = onCall({ memory: '512MiB' }, (request) => catalog.updateSiteSettings(request, siteBucket()));
exports.createWholesaleCustomer = onCall((request) => catalog.createWholesaleCustomer(request));

// =====================================================================================
// שלב 1.5: קופה, זיהוי לקוח וסליקת דמה (functions/lib/checkout.js, functions/lib/sessions.js, functions/lib/payMock.js).
// לקוחות וגולשים קוראים לפונקציות האלה מהאתר. כל מחיר מחושב בשרת. הסליקה – דמה בלבד, ונחסמת מחוץ לאמולטור / פרויקט בדיקה.
// =====================================================================================
const checkout = require('./lib/checkout');
const sessions = require('./lib/sessions');
const { onRequest } = require('./lib/siteMode'); // ב1/א1

exports.getCheckoutQuote = onCall((request) => checkout.getCheckoutQuote(request));
exports.siteCreateOrder = onCall({ memory: '512MiB' }, (request) => checkout.createOrder(request)); // שלב 4.3: זיכרון לציור תמונת העיצוב, כמו בשאר הפונקציות שמציירות
exports.getOrderByAccessToken = onCall((request) => checkout.getOrderByAccessToken(request));
exports.sendLoginLink = onCall((request) => sessions.sendLoginLink(request));
exports.redeemLoginLink = onCall((request) => sessions.redeemLoginLink(request));
exports.revokeAllSessions = onCall((request) => sessions.revokeAllSessions(request));
// מפתח החתימה של הדמה נגזר מ-SITE_BACKUP_MASTER_KEY (עם תווית נפרדת) – כדי לא להוסיף סוד חדש לפני שהשם אושר
exports.paymentWebhook = onRequest({ secrets: [BACKUP_MASTER_KEY] }, (req, res) => checkout.paymentWebhook(req, res, BACKUP_MASTER_KEY.value()));
exports.mockPaymentPage = onRequest({ secrets: [BACKUP_MASTER_KEY] }, (req, res) => checkout.mockPaymentPage(req, res, BACKUP_MASTER_KEY.value()));

// =====================================================================================
// שלב 1.10א: החלטות המשתמש מ-29.10 (functions/lib/staffOrders.js, functions/lib/checkout.js).
// =====================================================================================
const staffOrders = require('./lib/staffOrders');
const { onSchedule } = require('./lib/siteMode'); // ב1/א1

exports.setOrderPricing = onCall((request) => staffOrders.setOrderPricing(request));
exports.createOrderForCustomer = onCall((request) => staffOrders.createOrderForCustomer(request));
// שוטף (פרק 6.5): "התקבל תשלום" (עוצר את תזכורות התשלום) ושינוי תנאי התשלום של סיטונאי – מנהל בלבד
exports.markDeferredPaid = onCall((request) => staffOrders.markDeferredPaid(request));
exports.setPaymentTerms = onCall((request) => staffOrders.setPaymentTerms(request));
// כל 5 דקות: ביטול הזמנות שלא שולמו בזמן, ותזכורות תשלום ללקוחות בשוטף (השם מהאפיון, פרק 8.2)
exports.scheduledAlerts = onSchedule({ schedule: 'every 5 minutes', timeZone: 'Asia/Jerusalem' }, async () => { await checkout.runScheduledAlerts(); });

// === שלב 2.1 – התחלה ===
// מנוע הסטטוסים (functions/lib/orderFlow.js): צוות בלבד (requireStaff / requireManager). טבלת מעברים אחת, טרנזקציה לכל מעבר,
// ורשומה אחת ב-order_events לכל מעבר מוצלח. נמסרה ← הושלמה ו-pickup_overdue – בתוך scheduledAlerts (checkout.runScheduledAlerts).
const orderFlow = require('./lib/orderFlow');
exports.claimOrder = onCall((request) => orderFlow.claimOrder(request));
exports.markItem = onCall((request) => orderFlow.markItem(request));
exports.changeStatus = onCall((request) => orderFlow.changeStatus(request, siteBucket()));
exports.getMyHistory = onCall((request) => orderFlow.getMyHistory(request));
exports.setCustomerActive = onCall((request) => orderFlow.setCustomerActive(request));
// === שלב 2.1 – סוף ===

// === שלב 2.2 – התחלה ===
// חיוב, אישור לקוח, מסגרת שפגה, ביטול וזיכוי (functions/lib/orderMoney.js). כל סכום מחושב מחדש בשרת. סליקה – דמה בלבד.
// confirmStock, confirmPhoneApproval: עובד פעיל או מנהל. cancelOrder, refundOrder, sendPaymentLink: מנהל בלבד. customerApprove: הלקוח (ההזמנה שלו בלבד).
const orderMoney = require('./lib/orderMoney');
exports.confirmStock = onCall((request) => orderMoney.confirmStock(request));
exports.customerApprove = onCall((request) => orderMoney.customerApprove(request));
exports.confirmPhoneApproval = onCall((request) => orderMoney.confirmPhoneApproval(request));
exports.siteCancelOrder = onCall((request) => orderMoney.cancelOrder(request));
exports.refundOrder = onCall((request) => orderMoney.refundOrder(request));
exports.sendPaymentLink = onCall((request) => orderMoney.sendPaymentLink(request));
// === שלב 2.2 – סוף ===
// === שלב 2.3 – התחלה ===
// חשבוניות (functions/lib/invoices.js, functions/lib/invoicePdf.js): מנהל בלבד (requireManager).
// issueInvoice מהאפליקציה = הפקה ידנית. ההפקה האוטומטית (2.2, 2.4) קוראת ל-invoices.issueInvoice(orderId, docType, opts) בשרת.
const invoices = require('./lib/invoices');
exports.issueInvoice = onCall({ memory: '512MiB' }, (request) => invoices.issueInvoiceCall(request, siteBucket()));
exports.setAllocationNumber = onCall({ memory: '512MiB' }, (request) => invoices.setAllocationNumber(request, siteBucket()));
exports.resendInvoice = onCall({ memory: '512MiB' }, (request) => invoices.resendInvoice(request, siteBucket()));
exports.exportInvoices = onCall({ memory: '1GiB', timeoutSeconds: 300 }, (request) => invoices.exportInvoices(request));
// === שלב 2.3 – סוף ===

// === שלב 2.4 – התחלה ===
// שוטף, הכנסות יומיות ודוחות (functions/lib/deferred.js, functions/lib/reports.js).
// overdueCheck – כל בוקר: "לגבות", חסימה ושחרור. dailyIncomeSummary – כל לילה: site_income_daily (אתמול ועוד יומיים).
// getReports – דוחות בסיסיים, מנהל בלבד. markDeferredPaid ("התקבל תשלום" + קבלה) – מוגדר למעלה (staffOrders ← deferred).
const deferred = require('./lib/deferred');
const reports = require('./lib/reports');
exports.overdueCheck = onSchedule({ schedule: 'every day 06:00', timeZone: 'Asia/Jerusalem' }, async () => { await deferred.runOverdueCheck(getFirestore()); });
exports.dailyIncomeSummary = onSchedule({ schedule: 'every day 01:00', timeZone: 'Asia/Jerusalem' }, async () => { await reports.runDailyIncome(getFirestore()); });
exports.getReports = onCall({ memory: '512MiB', timeoutSeconds: 120 }, (request) => reports.getReports(request));
// === שלב 2.4 – סוף ===
// === שלב 2.5 – התחלה ===
// תור המיילים ו-Push (functions/lib/notify.js, lib/mail.js, lib/push.js, lib/securityAlerts.js): מנגנון 9.3, בלי ספק אמיתי.
// MAIL_PROVIDER=log / PUSH_PROVIDER=log – יומן מקומי בלבד ("דמה"), ומסרבים לרוץ ב-largpeami. כל דקה: שליחת מה שבתור (גם "למחרת").
const notify = require('./lib/notify');
exports.processMailQueue = onSchedule({ schedule: 'every 1 minutes', timeZone: 'Asia/Jerusalem' }, async () => { await notify.processMailQueue(); });
// === שלב 2.5 – סוף ===
// === שלב 2.7 – התחלה ===
// בקשה למוצר שאין באתר (functions/lib/productRequests.js): הלקוח או הגולש שולחים; המנהל מוסיף להזמנה, והלקוח מאשר (customerApprove).
const productRequests = require('./lib/productRequests');
exports.submitProductRequest = onCall((request) => productRequests.submitProductRequest(request));
exports.addRequestedItemToOrder = onCall((request) => productRequests.addRequestedItemToOrder(request));
// === שלב 2.7 – סוף ===
// === שלב 3.1 – התחלה ===
// "תכין לי שולחן" (פרק 4.4) ותזכורת רזרבה והגשה (פרק 19, טו). buildTableSet ו-suggestExtras – גולש ולקוח;
// saveQuantityRule ו-saveEventType – מנהל בלבד. ההסבר המלא בראש lib/tableSet.js.
const tableSet = require('./lib/tableSet');
exports.buildTableSet = onCall((request) => tableSet.buildTableSet(request));
exports.suggestExtras = onCall((request) => tableSet.suggestExtras(request));
exports.saveQuantityRule = onCall((request) => tableSet.saveQuantityRule(request));
exports.saveEventType = onCall((request) => tableSet.saveEventType(request));
// === שלב 3.1 – סוף ===
// === שלב 5.1 – התחלה ===
// מבצעים וקופונים (functions/lib/promotions.js): מנהל בלבד (requireManager). החישוב בקופה – בתוך getCheckoutQuote ו-createOrder.
const promotions = require('./lib/promotions');
exports.savePromotion = onCall((request) => promotions.savePromotion(request));
exports.saveCoupon = onCall((request) => promotions.saveCoupon(request));
// === שלב 5.1 – סוף ===
// === שלב 3.2 – התחלה ===
// השראות (functions/lib/inspirations.js): שמירה, עיבוד סדרת צילומים (צילום אחד בכל קריאה, 1GiB), סימון נקודות (ב2),
// זיהוי כהצעה בלבד (RECOGNITION_PROVIDER: none / mock), ופרסום. כולן מנהל בלבד. ההסבר המלא בראש הקובץ.
// הבדיקה החוזרת אחרי שינוי מוצר – בבלוק 3.2 שבסוף lib/catalogApi.js.
const inspirations = require('./lib/inspirations');
exports.saveInspiration = onCall((request) => inspirations.saveInspiration(request));
exports.processInspirationFrames = onCall({ timeoutSeconds: 120, memory: '1GiB' }, (request) => inspirations.processInspirationFrames(request, siteBucket()));
exports.setInspirationHotspots = onCall((request) => inspirations.setInspirationHotspots(request));
// הספק נקרא מ-process.env.RECOGNITION_PROVIDER (ריק = none). mock פונה רק לשרת דמה מקומי (GEMINI_API_BASE באמולטור).
exports.recognizeTableProducts = onCall({ timeoutSeconds: 60, memory: '512MiB' }, (request) => inspirations.recognizeTableProducts(request, siteBucket(), { base: GEMINI_API_BASE.value(), key: 'mock' }));
exports.publishInspiration = onCall((request) => inspirations.publishInspiration(request));
// סבב 2: סריקה לילית כגיבוי – השראה מפורסמת עם מוצר לא פעיל מוסתרת. רצה מתוך scheduledAlerts (כל 5 דקות),
// ובפועל עובדת רק בשעה 03 בישראל. עטיפה של checkout.runScheduledAlerts בלי לשנות את checkout.js; הסריקה רצה גם אם ההתראות נכשלו.
{
  const runScheduledAlerts0 = checkout.runScheduledAlerts;
  checkout.runScheduledAlerts = (now) => runScheduledAlerts0(now).finally(() => inspirations.dailySweep(getFirestore(), now || Date.now()));
  checkout.runScheduledAlerts.withInspirationSweep = true;
}
// === שלב 3.2 – סוף ===
// === שלב 3.3 – התחלה ===
// רשימת ההשראות שמוצגות היום (functions/lib/inspirationsList.js): גולש ולקוח, קריאה בלבד. שם חדש – דורש עדכון בחוזה.
const inspirationsList = require('./lib/inspirationsList');
exports.listInspirations = onCall((request) => inspirationsList.listInspirations(request));
// === שלב 3.3 – סוף ===
// === שלב 3.5 – התחלה ===
// מועדפים (functions/lib/favorites.js): לקוח מזוהה בלבד. הכתובת נקבעת מהחיבור ולא מהקלט, והכתיבה רק מכאן (הכללים: write: false).
const favorites = require('./lib/favorites');
exports.toggleFavorite = onCall((request) => favorites.toggleFavorite(request));
// === שלב 3.5 – סוף ===
// === שלב 3.6 – התחלה ===
// רשימה לעגלה (functions/lib/listToCart.js): גולש ולקוח. מפרש מבוסס כללים (LIST_PARSER_PROVIDER: rules / mock), בלי AI.
// מחזיר תצוגה מקדימה בלבד – שום דבר לא נכנס לעגלה בלי לחיצה באתר. 5 בשעה ו-10 ביום, עד 2,000 תווים ו-50 שורות.
const listToCartLib = require('./lib/listToCart');
exports.listToCart = onCall((request) => listToCartLib.listToCart(request));
// === שלב 3.6 – סוף ===
// === שלב 3.9 – התחלה ===
// השלמה להמחשה, בסיסי שולחן ריק והרכבה (functions/lib/staging.js). saveStagingItem ו-saveTableBase – מנהל בלבד.
// composeTableScene – גולש, לקוח ועובד (הגבלה לכל מבקר ותקרה כללית לכל האתר, lib/visitorLimit.js). התוצאה נשמרת במטמון ב-table_bases/_composed/.
const staging = require('./lib/staging');
exports.saveStagingItem = onCall({ timeoutSeconds: 60, memory: '1GiB' }, (request) => staging.saveStagingItem(request, siteBucket()));
exports.saveTableBase = onCall({ timeoutSeconds: 60, memory: '1GiB' }, (request) => staging.saveTableBase(request, siteBucket()));
exports.composeTableScene = onCall({ timeoutSeconds: 60, memory: '1GiB' }, (request) => staging.composeTableScene(request, siteBucket()));
// === שלב 3.9 – סוף ===
// === שלב 3.7 – התחלה ===
// עוזר הצ'אט (functions/lib/assistant.js): גולש ולקוח. ASSISTANT_PROVIDER: none (ברירת מחדל – כבוי) / rules ("מצב בסיסי", ב9) /
// mock (שרת דמה מקומי בלבד – נחסם בכתובת שאינה 127.0.0.1 ובפרויקט largpeami). ספק אמיתי לא מחובר.
// תקרות: לכל מבקר, לכל האתר (בלי קשר ל-IP), לשיחה, ותקרה חודשית לפי ai_usage עם כיבוי ב-100%. ההסבר המלא בראש הקובץ.
const assistantLib = require('./lib/assistant');
exports.assistantChat = onCall({ timeoutSeconds: 30 }, (request) => assistantLib.assistantChat(request, { base: GEMINI_API_BASE.value() }));
// מחיקת שיחות אחרי assistant.retentionDays (30), ומונים של העוזר שפג תוקפם. כל מחיקה – אחרי קריאה חוזרת בטרנזקציה.
// לולאה עם תקציב זמן של 7 דקות, בתוך זמן ריצה של 9 דקות (שבר שלא הספיק – בריצה הבאה)
exports.cleanupAssistant = onSchedule({ schedule: 'every day 03:30', timeZone: 'Asia/Jerusalem', timeoutSeconds: 540 }, async () => { await assistantLib.cleanupAssistant(getFirestore(), Date.now(), { budgetMs: 420000 }); });
// === שלב 3.7 – סוף ===
// === שלב 3.7ב – התחלה ===
// מקורות העוזר: שאלות ותשובות (faqs) ומתכונים (recipes). מנהל בלבד, נרמול הטקסט ובדיקת שדות בשרת, ורישום ביומן (functions/lib/assistantAdmin.js).
const assistantAdmin = require('./lib/assistantAdmin');
exports.saveFaq = onCall((request) => assistantAdmin.saveFaq(request));
exports.saveRecipe = onCall((request) => assistantAdmin.saveRecipe(request));
// === שלב 3.7ב – סוף ===
// === שלב 4.4 – התחלה ===
// "השולחן שלי בצילום" (functions/lib/customerTables.js, אפיון 20.4, ב19): לקוח שמשתמש בעגלה ובשולחנות בלבד; הבעלות מהחיבור.
// uploadCustomerTablePhoto – step: start (אישור העלאה חד-פעמי ל-10 דקות, 10 ביום, תקרה לאתר) / finish (בדיקת התוכן, עותק WebP נקי,
// מחיקת המקור) / corners (הפינות – רק דרך השרת). getCustomerTablePhotoUrl – קישור חתום ל-10 דקות, לבעלים בלבד.
// deleteCustomerTablePhoto – "מחק את הצילום". cleanupCustomerTables – פעם ביום: 24 שעות / 90 יום, קריאה חוזרת בטרנזקציה לפני כל מחיקה.
// הצילום לא נשלח לשום מודל או שירות חיצוני (הכרעה 40).
const customerTables = require('./lib/customerTables');
exports.uploadCustomerTablePhoto = onCall({ timeoutSeconds: 120, memory: '1GiB' }, (request) => customerTables.uploadCustomerTablePhoto(request, siteBucket()));
exports.getCustomerTablePhotoUrl = onCall((request) => customerTables.getCustomerTablePhotoUrl(request, siteBucket()));
exports.deleteCustomerTablePhoto = onCall((request) => customerTables.deleteCustomerTablePhoto(request, siteBucket()));
exports.cleanupCustomerTables = onSchedule({ schedule: 'every day 03:45', timeZone: 'Asia/Jerusalem', timeoutSeconds: 540, memory: '512MiB' }, async () => { await customerTables.cleanupCustomerTables(getFirestore(), siteBucket(), Date.now(), { budgetMs: 420000 }); });
// === שלב 4.4 – סוף ===
// === שלב 5.3 – התחלה ===
// זיכויים (functions/lib/credits.js, ב15): grantCredit, revokeCredit ו-saveCreditRule – מנהל בלבד. אין הענקה אוטומטית.
// השימוש – ב-createOrder (useCredit, בטרנזקציה), וההחזרה ליתרה – בביטול. התפוגה – מתוך scheduledAlerts (עטיפה, כמו ב-3.2),
// ורצה גם אם ההתראות נכשלו.
const credits = require('./lib/credits');
exports.grantCredit = onCall((request) => credits.grantCredit(request));
exports.revokeCredit = onCall((request) => credits.revokeCredit(request));
exports.saveCreditRule = onCall((request) => credits.saveCreditRule(request));
{
  const runScheduledAlerts1 = checkout.runScheduledAlerts;
  checkout.runScheduledAlerts = (now) => runScheduledAlerts1(now).finally(() => credits.expireCredits(getFirestore(), now || Date.now()).catch((e) => { console.error('expireCredits failed: ' + String((e && (e.code || e.message)) || e).slice(0, 300)); }));
  checkout.runScheduledAlerts.withInspirationSweep = runScheduledAlerts1.withInspirationSweep === true;
  checkout.runScheduledAlerts.withCreditExpiry = true;
}
// === שלב 5.3 – סוף ===
// === שלב 4.3 – התחלה ===
// עיצוב עם ההזמנה (functions/lib/orderDesign.js): createOrder עם designId שומר את תמונת העיצוב (בלי פריטי השלמה) ב-orders/{id}/design/
// באותו bucket של שאר קבצי האתר.
// === שלב 5.6א – התחלה === תיקון הערה: היה כתוב "אין פונקציה חדשה", אבל בסבב 3 של 4.3 נוספה הפונקציה המתוזמנת retryDesignImages (למטה)
// === שלב 5.6א – סוף ===
require('./lib/orderDesign').setBucket(siteBucket);
// (סבב 3) retryDesignImages – מצייר את תמונות העיצוב שחסרו כי התור של createOrder היה מלא (orders.designImagePending)
exports.retryDesignImages = onSchedule({ schedule: 'every 10 minutes', timeZone: 'Asia/Jerusalem', timeoutSeconds: 300, memory: '512MiB' }, async () => { await require('./lib/orderDesign').retryDesignImages(getFirestore(), { limit: 20 }); });
// === שלב 4.3 – סוף ===
// === שלב 4.6 – התחלה ===
// תור "תלת-ממד מכל תמונה" (functions/lib/modelJobs.js, ב13): submitModelJob ו-reviewModelJob – מנהל בלבד.
// processModelJobs – מתוזמן, כמה עבודות במקביל, עם נעילה בטרנזקציה. MODEL3D_PROVIDER: none (ברירת מחדל) – כלום לא מעובד;
// mock – ממיר דמה מקומי, נחסם ב-largpeami. ממיר אמיתי לא מחובר. הקריאה האוטומטית אחרי אישור צילום – בלוק שלב 4.6 בסוף lib/catalogApi.js.
const modelJobs = require('./lib/modelJobs');
exports.submitModelJob = onCall((request) => modelJobs.submitModelJob(request));
exports.reviewModelJob = onCall({ timeoutSeconds: 60 }, (request) => modelJobs.reviewModelJob(request, siteBucket()));
exports.processModelJobs = onSchedule({ schedule: 'every 2 minutes', timeZone: 'Asia/Jerusalem', timeoutSeconds: 300, memory: '1GiB' }, async () => {
  const r = await modelJobs.runModelJobs(getFirestore(), siteBucket());
  if (r.refused) console.warn('processModelJobs: סירוב (' + r.refused + ')');
});
// === שלב 4.6 – סוף ===

// === א3 (7.12.2026) – התחלה ===
// codebase 'site' (firebase/site/firebase.json) מתפרסם לאותו פרויקט כמו האפליקציה (codebase default).
// לכן 8 השמות שקיימים גם באפליקציה קיבלו תחילית site (חוזה א0 סעיף 2, ו-cancelOrder שנמצא כהתנגשות נוספת):
// siteScanDocument, siteRegisterPushToken, siteReportBackupStatus, siteGetBackupKey, siteSaveProduct, siteImportProducts,
// siteCreateOrder, siteCancelOrder. הבדיקה tests/111-multibiz.js נכשלת אם יש שם זהה ל-firebase/functions.
// העתקת הרשאות הצוות מהאפליקציה (lib/members.js): כל שינוי ב-users/admins/staff במסד האפליקציה ← members/{uid} במסד האתר,
// שינוי ב-b/{bizId} (השעיה) ← סנכרון מלא, ופעם ביום סנכרון מלא (גם אחרי פרסום ראשון). הטריגרים קוראים רק את המסמך שהשתנה ולא כותבים למסד האפליקציה.
const { onDocumentWritten } = require('./lib/siteMode'); // ב1/א1
const members = require('./lib/members');
const memberTrigger = (coll) => onDocumentWritten({ document: coll + '/{uid}', database: '(default)' }, async (event) => { await members.syncMember(event.params.uid); });
exports.siteMemberFromUser = memberTrigger('users');
exports.siteMemberFromAdmin = memberTrigger('admins');
exports.siteMemberFromStaff = memberTrigger('staff');
// השעיית עסק באפליקציה (b/{bizId}.status, כמו loadBiz) ← סנכרון מלא של members. עסק אחר – לא נוגעים.
exports.siteMembersFromBiz = onDocumentWritten({ document: 'b/{bizId}', database: '(default)', timeoutSeconds: 300 }, async (event) => {
  const r = await members.onBizWrite(event.params.bizId);
  if (r) console.log('siteMembersFromBiz: ' + JSON.stringify(r));
});
exports.siteMembersResync = onSchedule({ schedule: 'every day 04:15', timeZone: 'Asia/Jerusalem', timeoutSeconds: 300 }, async () => {
  const r = await members.syncAllMembers();
  console.log('siteMembersResync: ' + JSON.stringify(r));
});
// === א3 – סוף ===
// === א7 (8.12.2026) – התחלה ===
// גשר הסטטוס מהאפליקציה (חוזה א0 סעיף 5): האפליקציה כותבת מצב רצוי ל-app_status/{orderId} (firebase/functions/site-st.js), וכאן הוא מבוצע
// בקוד של האתר – מעבר סטטוס, חיוב סופי לפי חוסרים (פעם אחת), חשבונית, מייל, ביטול/זיכוי (lib/appStatus.js). retry – לשגיאה זמנית בלבד.
const appStatus = require('./lib/appStatus');
const SDBX = require('./lib/siteDb');
const appStatusDb = (() => { try { return SDBX.siteDbId(); } catch (e) { return 'site'; } })();
exports.siteAppStatus = onDocumentWritten({ document: 'b/{bizId}/app_status/{oid}', database: appStatusDb, retry: true, timeoutSeconds: 120, maxInstances: 5 }, async (event) => {
  if (String(event.params.bizId || '') !== SDBX.siteBizId()) return;
  const b = event.data && event.data.before && event.data.before.exists ? event.data.before.data() : null;
  const a = event.data && event.data.after && event.data.after.exists ? event.data.after.data() : null;
  const r = await appStatus.onWrite(String(event.params.oid || ''), b, a);
  if (r && r.err) console.warn('siteAppStatus: ' + JSON.stringify(r));
});
// === א7 – סוף ===
