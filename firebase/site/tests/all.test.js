'use strict';
// נקודת כניסה אחת לכל הבדיקות, בסדר קבוע: קודם כל הבדיקות, ובסוף בדיקת הכיסוי (שצריכה את התוצאות שלהן).
const { after } = require('node:test');
require('./10-firestore-matrix');
require('./20-app-replay');
require('./30-special-cases');
require('./35-hardening');
require('./40-storage-matrix');
require('./50-functions');
require('./60-store-matrix');
require('./65-store-storage');
require('./70-store-attacks');
require('./80-catalog-functions');
require('./85-checkout');
require('./86-user-decisions');
require('./87-review-fixes');
require('./88-order-flow');
require('./89-order-money');
require('./90-invoices');
require('./91-deferred-reports');
require('./92-notify');
require('./93-product-requests');
require('./93-pentest');
require('./95-launch-scenario'); // שלב 2.11: תרחיש ההשקה ובדיקה עיוורת
// === שלב 3.1 – התחלה ===
require('./96-table-set');
// === שלב 3.1 – סוף ===
// === שלב 5.1 – התחלה ===
require('./97-promotions-coupons'); // מבצעים וקופונים; תמונת מצב של הזמנות בלי הנחה
// === שלב 5.1 – סוף ===
// === שלב 3.2 – התחלה ===
require('./98-inspirations');
// === שלב 3.2 – סוף ===
// === שלב 3.3 – התחלה ===
require('./110-inspirations-list');
// === שלב 3.3 – סוף ===
// === שלב 3.5 – התחלה ===
require('./108-favorites');
// === שלב 3.5 – סוף ===
// === שלב 3.6 – התחלה ===
require('./99-list-to-cart');
// === שלב 3.6 – סוף ===
// === שלב 3.9 – התחלה ===
require('./101-staging-compose');
// === שלב 3.9 – סוף ===
// === שלב 3.7 – התחלה ===
require('./100-assistant');
// === שלב 3.7 – סוף ===
// === שלב 4.2א – התחלה ===
require('./109-table-designs');
// === שלב 4.2א – סוף ===
// === שלב 4.4 – התחלה ===
require('./103-customer-table-photo'); // השולחן שלי בצילום (המתאם הריץ כשלב 4.6)
// === שלב 4.4 – סוף ===
// === שלב 5.3 – התחלה ===
require('./105-credits'); // זיכויים; תמונת מצב של הזמנות בלי זיכוי
// === שלב 5.3 – סוף ===
// === שלב 4.3 – התחלה ===
require('./104-order-design'); // עיצוב עם ההזמנה – תמונה וסידור מקום לעובד
// === שלב 4.3 – סוף ===
// === שלב 4.6 – התחלה ===
require('./102-model-jobs'); // תור "תלת-ממד מכל תמונה" (מסלול B, ענף 4.6q)
// === שלב 4.6 – סוף ===
// === שלב 5.5 – התחלה ===
require('./106-channels'); // ערוצי SMS ו-וואטסאפ – תשתית כבויה
// === שלב 5.5 – סוף ===
// === שלב 5.4 – התחלה ===
require('./107-advanced-reports'); // דוחות מתקדמים (ב16)
// === שלב 5.4 – סוף ===
// === א3 – התחלה ===
require('./111-multibiz'); // ריבוי עסקים: מסד site, b/{bizId}, שמות site*, members, רשימת האוספים
require('./112-app-catalog'); // א5: מוצר מקושר לאפליקציה – מחיר, הסתרה ואזל בקופה
require('./113-app-status'); // א7: גשר הסטטוס מהאפליקציה – חוסר ← חיוב מופחת, מעברים, ביטול/זיכוי
// === א3 – סוף ===
// === א4 – התחלה ===
require('./112-site-data-copy'); // כלי העתקת נתוני האתר למסד site (פרויקטי דמה נפרדים)
// === א4 – סוף ===
// === ב1 – התחלה ===
require('./114-site-mode-off'); // מתג SITE_MODE: כל 86 הייצואים כבויים בלי גישה למסד (בלי אמולטור, תהליך נפרד)
// === ב1 – סוף ===
require('./90-coverage');
const H = require('./helpers');
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* האמולטור כבר נסגר */ } });
