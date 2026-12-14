'use strict';
// שמירה שהכלי של Firebase מריץ לפני כל פרסום (predeploy ב-firebase.json), בכל אחד מארבעת החלקים:
// hosting, firestore, storage, functions. הכלי מעביר את הפרויקט שנבחר במשתנה GCLOUD_PROJECT.
// עוצר (קוד 1) אם:
//  - הפרויקט הוא largpeami, ריק, לא תקין, או פרויקט דמה (demo-...);
//  - הפרסום לא הופעל דרך npm run deploy:test (שמגדיר DEPLOY_TEST_PROJECT עם אותו מזהה).
// כך "firebase deploy" ישיר, גם אחרי "firebase use largpeami" או עם --project, לא מפרסם כלום.
// ב1/א6 (14.12.2026): חריג – largpeami מותר רק ל-functions ול-firestore, ורק כש-DEPLOY_PROD_SITE=largpeami (מוגדר רק בתהליך הפרסום הידני).
// הערה: הכלי פונה לשרת (בדיקת הרשאות) עוד לפני השמירה הזו. היא מונעת את הפרסום עצמו.
const G = require('./lib/project-guard');

const part = process.argv[2] || '?';
// ב1/א6: חריג יחיד לייצור – ראו prodSiteDeployAllowed ב-lib/project-guard.js (רק functions/firestore, רק עם DEPLOY_PROD_SITE מהתהליך)
if (G.prodSiteDeployAllowed(process.env.GCLOUD_PROJECT || '', part)) {
  console.log(`שמירה לפני פרסום (${part}): largpeami – פרסום שרת האתר כשהוא כבוי, מהתהליך deploy-firebase-manual.yml.`);
  process.exit(0);
}
try {
  const id = G.checkProjectId(process.env.GCLOUD_PROJECT || '');
  if (process.env.DEPLOY_TEST_PROJECT !== id) {
    throw new G.GuardError(
      `עצירה: הפרסום של "${part}" לפרויקט "${id}" לא הופעל דרך npm run deploy:test. ` +
        'מפרסמים רק משורש המאגר, בפקודה: npm run deploy:test -- --confirm <מזהה>.',
    );
  }
  console.log(`שמירה לפני פרסום (${part}): הפרויקט ${id} מאושר.`);
} catch (e) {
  if (!(e instanceof G.GuardError)) throw e;
  console.error(`[${part}] ${e.message}`);
  process.exit(1);
}
