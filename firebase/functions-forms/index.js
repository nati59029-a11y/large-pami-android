'use strict';
// קבוצת פונקציות נפרדת (codebase "forms", מילוי טפסים W2, 29.11.2026): secFormWeb – דפדפן בלי מסך למילוי ושליחה של טופס באתר.
// נפרדת מ-firebase/functions כדי ש-Chromium (~75MB) לא ייכנס לשאר הפונקציות. נפרסת רק בבקשה מפורשת (deploy-functions.yml, הסימון forms), מ-main.
// מי קורא: רק secMail (שרת), אחרי gate ואישור המנהל. האפליקציה לא קוראת לכאן.
// סבב 2: רצה בחשבון שירות ייעודי בלי שום תפקיד (FORMS_RUN_SA), ומותר להפעיל אותה רק לחשבון השירות של secMail (FORMS_CALLER_SA) –
//   גם ברמת Cloud Run (invoker, לא allUsers) וגם בקוד: אסימון OIDC עם audience = כתובת הפונקציה, והזהות = FORMS_CALLER_SA. אחרת 401 בלי דפדפן.
//   שתי הכתובות ב-.env.<project> שתהליך הפריסה כותב; בלעדיהן הפריסה נעצרת (deploy-functions.yml). יצירת החשבון – פעולה של בעל הפרויקט.
// הפונקציה לא ניגשת למסד, ל-Storage או לסודות. כל ריצה: דפדפן חדש, הקשר חדש, proxy חדש, נסגר בסוף.
const { onRequest } = require('firebase-functions/v2/https');
const H = require('./lib/http');

const RUN_SA = String(process.env.FORMS_RUN_SA || '').trim().toLowerCase();
const CALLER = H.callerSa();
// סבב 3: מחוץ לאמולטור – בלי חשבון ייעודי תקין (ושונה מהקורא) אין פריסה בכלל, גם לא ידנית מהמחשב (השגיאה נזרקת בטעינת ההגדרה)
if (process.env.FUNCTIONS_EMULATOR !== 'true' && (!/^[a-z0-9-]{6,30}@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(RUN_SA) || !CALLER || RUN_SA === CALLER)) {
  throw new Error('secFormWeb: FORMS_RUN_SA (dedicated …@<project>.iam.gserviceaccount.com, no roles) and FORMS_CALLER_SA (the account secMail runs as) must be set in .env.<project> – see deploy-functions.yml');
}
exports.secFormWeb = onRequest(Object.assign({ region: H.REGION, memory: '2GiB', cpu: 2, timeoutSeconds: 90, concurrency: 1, maxInstances: 2, minInstances: 0,
  invoker: CALLER || 'private' }, H.SA_RE.test(RUN_SA) ? { serviceAccount: RUN_SA } : {}), H.handler());
