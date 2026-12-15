> **מעבר לייצור כשהאתר כבוי (ב1, 14.12.2026).**
> - **מתג `SITE_MODE`** (`functions/lib/siteMode.js`): כל 86 הפונקציות עטופות. `off` (או לא מוגדר בפרויקט `largpeami`, או ערך לא מוכר) ← `onCall` נדחית ב-`failed-precondition` "האתר כבוי כרגע", `onRequest` מחזירה 503, משימות וטריגרים חוזרים מיד – בלי שום גישה למסד. `functions/.env.largpeami` קובע `SITE_MODE=off`. שינוי הערך דורש פרסום מחדש של כל 86 הפונקציות (4 קבוצות `site-functions`). נבדק ב-`tests/114-site-mode-off.js`.
> - **סוד נפרד:** שרת האתר משתמש ב-`SITE_BACKUP_MASTER_KEY` (לא ב-`BACKUP_MASTER_KEY` של האפליקציה). הסוד נוצר עם ערך אקראי בצעד הסודות של `site-functions`, רק אם חסר.
> - **פרויקט הבדיקה `largpeami-test-f4691`:** בהרצה הבאה של `site-functions` (כל קבוצה מספיקה) ייווצר שם `SITE_BACKUP_MASTER_KEY` חדש. אחרי זה צריך לפרסם מחדש את **כל** 4 הקבוצות, אחרת פונקציות ישנות ימשיכו לקרוא את `BACKUP_MASTER_KEY`. מפתחות הגיבוי של האתר וחתימת התשלום בדמה בבדיקה משתנים (אין שם נתוני אמת; הזמנה בדמה שנפתחה לפני כן לא תאומת – פותחים חדשה). את `BACKUP_MASTER_KEY` הישן לא מוחקים: האפליקציה משתמשת בו.
> - **פרסום לייצור:** רק מ-`main` דרך `deploy-firebase-manual.yml` עם `prod_site=site-off-to-largpeami`. `predeploy-guard.js` מתיר `largpeami` רק ל-`functions` ול-`firestore` (מסד `site`), ורק כשהתהליך מגדיר `DEPLOY_PROD_SITE`.

> **ריבוי עסקים (א3, 7.12.2026).** codebase `site`; נתוני האתר במסד Firestore בשם `site`, תחת `b/{bizId}/` (העסק מ-`SITE_BIZ_ID` ב-`functions/.env`, ברירת מחדל `largpeami`).
> - כל השרת פונה למסד דרך `functions/lib/siteDb.js` (התחילית נוספת שם). באמולטור המסד הוא `(default)`, כי אמולטור Firestore לא מפעיל כללים על מסד בשם אחר.
> - 8 שמות קיבלו תחילית `site` (גם באפליקציה יש פונקציות בשמות האלה): `siteScanDocument`, `siteRegisterPushToken`, `siteReportBackupStatus`, `siteGetBackupKey`, `siteSaveProduct`, `siteImportProducts`, `siteCreateOrder`, `siteCancelOrder`.
> - הרשאות צוות מהאפליקציה: `functions/lib/members.js` מעתיק ל-`b/{bizId}/members/{uid}` (טריגרים על `users`/`admins`/`staff` במסד האפליקציה + סנכרון יומי). הכללים ו-`requireStaff` מכבדים אותו.
> - רשימת האוספים: `scripts/lib/site-collections.js` (גם לכלי ההעתקה; מחוץ ל-functions כדי שהשרת לא יכיל שמות אוספים שאינו נוגע בהם, כמו עגלות). `tests/111-multibiz.js` נכשל אם אוסף בכללים או בשרת חסר בה, או אם יש שם פונקציה זהה לאפליקציה.
> - פרסום (עוד לא, ורק באישור): `firebase deploy --only functions:site,firestore --config firebase/site/firebase.json` (כרגע `predeploy-guard` עוצר את זה). codebase `site` לא נוגע בפונקציות של codebase `default`, והחוקים הולכים רק למסד `site`. **אין לפרסם מכאן `storage` לפני החלטה** – אותו bucket כמו האפליקציה (יידרס).

> **העתק במאגר האפליקציה (א2, 7.12.2026).** התיקייה הזו הועתקה מ-`large-pami-site/firebase/` (קומיט `b89704b`) בלי שינוי התנהגות ובלי שינוי שמות.
> מכאן והלאה שרת האתר מתוחזק כאן; במאגר האתר הוא מוקפא. **עדיין לא מפרסמים מכאן** – ה-codebase עדיין `default` (שינוי ל-`site` ושמות חדשים – בשלב א3), ושמירת `predeploy` עוצרת כל פרסום שלא דרך `deploy:test`.
> מה נוסף כדי שהנתיבים יעבדו בלי שורש מאגר האתר:
> - `scripts/demo-data.js`, `scripts/names.json`, `scripts/make-demo-media.js`, `scripts/lib/project-guard.js` – הועתקו מ-`large-pami-site/scripts/` (בשני האחרונים תוקן רק נתיב: `functions` ו-`.firebaserc` יושבים כאן בשורש התיקייה).
> - `tests/fixtures/site-src/` – עותק של 4 קבצים מדפי האתר (`site/src/`: `table-layout.js`, `editor-design.js`, `main.js`, `views-account.js`) שבדיקות 104, 106, 109 משוות אליהם. כשהקבצים האלה משתנים במאגר האתר – מעתיקים אותם לכאן מחדש.
> - בבדיקות 96, 98, 99, 100, 101, 104, 106, 109 וב-`scripts/predeploy-guard.js` שונו רק נתיבי קבצים יחסיים.
> בדיקות ב-GitHub: `.github/workflows/site-backend-tests.yml` (רץ רק על שינוי ב-`firebase/site/**`).

# firebase/ – כללי הרשאות, פונקציות שרת ובדיקות באמולטור (שלב 0)

התיקייה הזו **לא** משתתפת בבניית האפליקציה, ושום דבר ממנה לא מפורסם מכאן.
פרסום הכללים והפונקציות לפרויקט האמיתי `largpeami` דורש אישור מפורש של בעל הפרויקט, ומעבר לתוכנית Blaze.

| קובץ | מה יש בו |
|---|---|
| `firestore.rules` | כללי Firestore: 7 האוספים הקיימים + `staff` + `app_backup_status` (שלב 0), ומשלב 1 – כל האוספים של טבלאות 3.3 ו-20.3 באפיון. כל השאר סגור. |
| `storage.rules` | כללי Storage: `app_backups/{uid}/`, `app_releases/` (שלב 0), ומשלב 1 – התיקיות של טבלאות 3.3 ו-20.3. כל השאר סגור. |
| `firebase.json` | הגדרות האמולטור (Firestore 8080, Storage 9199, Auth 9099, Functions 5001) ומיקום הפונקציות. |
| `functions/` | 4 פונקציות השרת: `scanDocument`, `registerPushToken`, `reportBackupStatus`, `getBackupKey` (`functions/index.js`). |
| `functions/.env` | הגדרות שאינן סודות: מגבלה יומית (100), גודל קובץ (10MB), מספר טלפונים (5). |
| `functions/.env.demo-largpeami` | רק לאמולטור: Gemini מוחלף בשרת דמה מקומי (127.0.0.1:9799). |
| `functions/lib/prompts.js` | ההנחיות ל-Gemini, מועתקות אוטומטית מהאפליקציה (`node scripts/app-prompts.js --write`). |
| `scripts/ensure-emulator-secrets.js` | יוצר `functions/.secret.local` עם ערכי דמה (לא נכנס למאגר). |
| `tests/permissions-matrix.json` | הרשימה "אוסף × תפקיד × פעולה" לפי טבלת ההרשאות באפיון (פרקים 3.3, 20.3). |
| `tests/permissions-matrix.json` → `stage1` | שלב 1: 7 תפקידים (גולש, פרטי, סיטונאי, סיטונאי מושבת, עובד מושבת, עובד, מנהל), כל השורות של 3.3 ו-20.3 (`tableRows`). נבדק ב-`tests/60-store-matrix.js` וב-`tests/65-store-storage.js`. |
| `tests/app-operations.json` | כל פעולה של האפליקציה מול Firestore, עם שורה בקוד (ה-ZIP של הבסיס c9bac16). |
| `tests/*.js` | הבדיקות. `tests/all.test.js` מריץ את כולן בסדר קבוע. |

## הרצה
```
cd firebase
npm install
npm test
```
דרוש: Node 20 ומעלה, Java 21 (לאמולטור). הפקודה מפעילה אמולטור מקומי בפרויקט דמה `demo-largpeami`, מריצה את הבדיקות, וסוגרת אותו.
בסוף מודפס: `==== סיכום: N בדיקות עברו, 0 נכשלו ====`.

`npm install` מתקין גם את התלויות של `functions/`. `npm test` יוצר (אם חסר) קובץ סודות דמה לאמולטור,
מפעיל את האמולטורים של Auth, Firestore, Storage ו-Functions, ושרת דמה של Gemini. אין שום פנייה החוצה.

הערה לסביבה עם שרת מתווך (proxy): אם האמולטור של Storage לא מצליח לקרוא מ-Firestore המקומי, מריצים כך:
`env -u JAVA_TOOL_OPTIONS -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy npm test`

הערה לפורטים: אם מריצים את האמולטור בפורטים שאינם הרגילים (למשל 19xxx), חובה להגדיר `FUNCTIONS_EMULATOR_HOST=127.0.0.1:<פורט הפונקציות>`. הכלי של Firebase לא מגדיר אותו לפונקציות, ובלעדיו קישור התשלום בדמה מצביע לפורט 5001.
