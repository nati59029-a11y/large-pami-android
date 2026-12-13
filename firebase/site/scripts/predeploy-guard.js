'use strict';
// שמירה שהכלי של Firebase מריץ לפני כל פרסום (predeploy ב-firebase.json), בכל אחד מארבעת החלקים:
// hosting, firestore, storage, functions. הכלי מעביר את הפרויקט שנבחר במשתנה GCLOUD_PROJECT.
// עוצר (קוד 1) אם:
//  - הפרויקט הוא largpeami, ריק, לא תקין, או פרויקט דמה (demo-...);
//  - הפרסום לא הופעל דרך npm run deploy:test (שמגדיר DEPLOY_TEST_PROJECT עם אותו מזהה).
// כך "firebase deploy" ישיר, גם אחרי "firebase use largpeami" או עם --project, לא מפרסם כלום.
// הערה: הכלי פונה לשרת (בדיקת הרשאות) עוד לפני השמירה הזו. היא מונעת את הפרסום עצמו.
const G = require('./lib/project-guard');

const part = process.argv[2] || '?';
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
