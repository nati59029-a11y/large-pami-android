'use strict';
// קבוצת פונקציות נפרדת (codebase "forms", מילוי טפסים W2, 29.11.2026): secFormWeb – דפדפן בלי מסך למילוי ושליחה של טופס באתר.
// נפרדת מ-firebase/functions כדי ש-Chromium (~75MB) לא ייכנס לשאר הפונקציות. נפרסת רק בבקשה מפורשת (deploy-functions.yml, הסימון forms), מ-main.
// מי קורא: רק secMail (שרת), אחרי gate ואישור המנהל. האפליקציה לא קוראת לכאן.
// אימות: אסימון זהות (OIDC) של Google שהשרת הקורא מקבל משרת המטא־דאטה, עם audience = הכתובת של הפונקציה הזו. בודקים חתימה, audience,
//   ושהזהות היא אותו חשבון שירות שהפונקציה הזו רצה בו (שתי הקבוצות רצות בחשבון השירות של הפרויקט). אחרת 401 – בלי להפעיל דפדפן.
// הפונקציה לא ניגשת למסד, ל-Storage או לסודות. כל ריצה: דפדפן חדש, הקשר חדש, נסגר בסוף.
const { onRequest } = require('firebase-functions/v2/https');
const H = require('./lib/http');

exports.secFormWeb = onRequest({ region: H.REGION, memory: '2GiB', cpu: 2, timeoutSeconds: 90, concurrency: 1, maxInstances: 2, minInstances: 0 }, H.handler());
