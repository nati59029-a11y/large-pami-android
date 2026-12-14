'use strict';
// א3 (7.12.2026): רשימה אחת של כל האוספים של האתר (במסד site, תחת b/{bizId}/).
// נמצאת מחוץ ל-functions/: השרת לא נוגע בעגלות (carts), ו-87-review-fixes.js בודק שהשם לא מופיע בקוד השרת.
// משמשת את כלי העתקת הנתונים (א4) ואת הבדיקה tests/111-multibiz.js, שנכשלת אם אוסף מופיע בכללים (firestore.rules)
// או בכתיבה/קריאה של השרת (functions/) ולא מופיע כאן. אוסף חדש באתר ← מוסיפים כאן, אחרת הבדיקה נכשלת וההעתקה תדלג עליו.
//   ROOT – אוספים ישירות תחת b/{bizId}/ (לפני א3: בשורש המסד).
//   SUB  – תתי-אוספים: [אוסף-אב, תת-אוסף]. בהעתקה הם עוברים יחד עם מסמך האב.

const ROOT = Object.freeze([
  // אוספי האפליקציה הישנים (שלב 0) שהכללים עדיין מגדירים
  'admins', 'staff', 'cfg', 'shelf', 'fb', 'bk', 'chunks', 'inbox', 'app_backup_status', 'scan_usage',
  // עותק הרשאות הצוות מהאפליקציה (א3, רק השרת כותב)
  'members',
  // האתר והחנות
  'customers', 'customer_sessions', 'categories', 'products', 'quantity_rules', 'event_types', 'inspirations',
  'staging_items', 'table_bases', 'product_costs', 'wholesale_prices', 'wholesale_terms', 'carts', 'table_designs',
  'orders', 'payments', 'invoices', 'invoice_counters', 'site_income_daily', 'credits', 'credit_rules',
  'promotions', 'coupons', 'notifications', 'settings', 'audit_log', 'faqs', 'recipes', 'ai_conversations',
  'ai_usage', 'product_requests', 'improvement_ideas', 'photo_jobs', 'recognition_jobs', 'model_jobs',
  // גשר הסטטוס מהאפליקציה (א7): מצב רצוי לכל הזמנה – שרת האפליקציה כותב, שרת האתר מבצע וכותב res. אף לקוח לא קורא/כותב (אין כלל)
  'app_status',
]);

const SUB = Object.freeze([
  ['customers', 'favorites'],
  ['products', 'product_variants'],
  ['products', 'variant_internal'],
  ['wholesale_terms', 'prices'],
  ['carts', 'cart_items'],
  ['orders', 'order_items'],
  ['orders', 'order_internal'],
  ['orders', 'order_pricing'],
  ['orders', 'order_costs'],
  ['orders', 'order_events'],
  ['orders', 'attachments'],
]);

const ALL_IDS = Object.freeze([...new Set([...ROOT, ...SUB.map(([, s]) => s)])]);

// א4 (8.12.2026, החלטת המתאם): מה מועתק למסד site בכלי ההעתקה (scripts/copy-site-data.js).
//   APP  – אוספים ב-ROOT שהאפליקציה כותבת (firebase/firestore.rules או firebase/functions). לא מועתקים: הם לא של האתר,
//          ובמסד (default) של הפרויקט הם עלולים להכיל נתוני אפליקציה וגיבויים. ההרשאות באתר מגיעות מ-members (א3).
//          שרת האתר עדיין משתמש בחלקם במסד site (admins, staff, app_backup_status, scan_usage) – הם נבנים שם מחדש, לא מועתקים.
//   APP_ONLY – אוספים של האפליקציה בלבד (לא ב-ROOT). חסומים בכלי גם אם יתווספו לרשימה בטעות.
//   COPY – מה שמועתק בפועל: ROOT בלי APP. בדיקה (tests/112) נכשלת אם אוסף שהאפליקציה כותבת נכנס ל-COPY.
const APP = Object.freeze(['admins', 'staff', 'cfg', 'shelf', 'fb', 'bk', 'chunks', 'inbox', 'app_backup_status', 'scan_usage']);
const APP_ONLY = Object.freeze(['b', 'users', 'superadmins', 'private', 'ord', 'prod', 'cat']);
const COPY = Object.freeze(ROOT.filter((c) => !APP.includes(c)));

module.exports = { ROOT, SUB, ALL_IDS, APP, APP_ONLY, COPY };
