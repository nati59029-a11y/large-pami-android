'use strict';
// שמירה מפני פרסום או כתיבה לפרויקט הלא נכון.
// כל הסקריפטים שפונים לפרויקט (deploy:test, seed:demo) עוברים דרך הקובץ הזה.
// הכלל: הפרויקט האמיתי largpeami אסור תמיד. פרויקט ריק אסור. ב-deploy מותר רק לפי כינוי מ-.firebaserc.
// מזהה שמכיל largpeami מותר רק אם הוא פרויקט הבדיקה (TEST_PROJECT) או פרויקט דמה של האמולטור (demo-...).

const fs = require('node:fs');
const path = require('node:path');

const REAL_PROJECT = 'largpeami';
// פרויקט הבדיקה. Firebase הוסיף סיומת למזהה, ולכן הוא לא largpeami-test.
const TEST_PROJECT = 'largpeami-test-f4691';
// המזהה הישן שתוכנן לפני שהפרויקט הוקם. יש פרויקט כזה (נוצר בניסיון הראשון), אבל הוא לא פרויקט הבדיקה שלנו.
const OLD_TEST_PROJECT = 'largpeami-test';
const ROOT = path.join(__dirname, '..', '..');
const DEFAULT_RC = path.join(ROOT, '.firebaserc');
// מזהה פרויקט חוקי ב-Firebase: אותיות קטנות, ספרות ומקף, 6–30 תווים, מתחיל באות
const PROJECT_ID_RE = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/;

class GuardError extends Error {}

function norm(v) {
  return typeof v === 'string' ? v.trim().toLowerCase() : '';
}

function isRealProject(v) {
  return norm(v) === REAL_PROJECT;
}

function stop(msg) {
  throw new GuardError(msg);
}

// קורא את .firebaserc ובודק שאין בו כינוי לפרויקט האמיתי ואין ברירת מחדל
function loadRc(rcPath = DEFAULT_RC) {
  let raw;
  try {
    raw = fs.readFileSync(rcPath, 'utf8');
  } catch {
    stop(`עצירה: לא נמצא הקובץ ${path.relative(ROOT, rcPath) || rcPath}. בלי כינויים אי אפשר לדעת לאן לפרסם.`);
  }
  let rc;
  try {
    rc = JSON.parse(raw);
  } catch {
    stop('עצירה: הקובץ .firebaserc פגום (לא JSON תקין).');
  }
  const projects = (rc && typeof rc.projects === 'object' && rc.projects) || {};
  if (Object.prototype.hasOwnProperty.call(projects, 'default')) {
    stop('עצירה: ב-.firebaserc מוגדר פרויקט ברירת מחדל ("default"). זה אסור: הכלי של Firebase משתמש בו לבד בכל פקודה בלי --project. ' +
      '(גם כינוי יחיד נבחר לבד, ולכן כל פרסום ישיר נחסם ב-predeploy, ומותר רק דרך npm run deploy:test.)');
  }
  for (const [alias, id] of Object.entries(projects)) {
    if (isRealProject(id)) {
      stop(`עצירה: ב-.firebaserc הכינוי "${alias}" מצביע על הפרויקט האמיתי largpeami. זה אסור בשלב הזה.`);
    }
  }
  if (rc && rc.targets && Object.keys(rc.targets).some(isRealProject)) {
    stop('עצירה: ב-.firebaserc יש הגדרות (targets) לפרויקט האמיתי largpeami. זה אסור.');
  }
  return projects;
}

// בודק מזהה פרויקט אחרי שנקבע
function checkProjectId(id, { allowDemo = false } = {}) {
  if (typeof id !== 'string' || id.trim() === '') {
    stop('עצירה: לא נבחר פרויקט (המזהה ריק).');
  }
  if (isRealProject(id)) {
    stop('עצירה: זה הפרויקט האמיתי largpeami. בשלב הזה אסור לפרסם או לכתוב אליו.');
  }
  if (norm(id) === OLD_TEST_PROJECT) {
    stop(`עצירה: הפרויקט "${OLD_TEST_PROJECT}" אינו פרויקט הבדיקה שלנו. מזהה פרויקט הבדיקה הוא ${TEST_PROJECT}. צריך לתקן את הכינוי ב-.firebaserc.`);
  }
  if (id !== id.trim() || !PROJECT_ID_RE.test(id)) {
    stop(`עצירה: "${id}" אינו מזהה פרויקט תקין.`);
  }
  if (!allowDemo && id.startsWith('demo-')) {
    stop(`עצירה: "${id}" הוא פרויקט דמה של האמולטור. אי אפשר לפרסם אליו.`);
  }
  if (id.includes(REAL_PROJECT) && id !== TEST_PROJECT && !id.startsWith('demo-')) {
    stop(`עצירה: "${id}" דומה לפרויקט האמיתי largpeami, אבל אינו פרויקט הבדיקה (${TEST_PROJECT}). זה אסור.`);
  }
  return id;
}

// בדיקות על הסביבה: משתנים שבוחרים פרויקט, וקובץ מפתח הגישה
function checkEnvironment(id, env = process.env) {
  for (const name of ['GCLOUD_PROJECT', 'GOOGLE_CLOUD_PROJECT', 'FIREBASE_PROJECT']) {
    const v = env[name];
    if (v && isRealProject(v)) {
      stop(`עצירה: המשתנה ${name} בסביבה מצביע על הפרויקט האמיתי largpeami.`);
    }
    if (v && v.trim() !== id) {
      stop(`עצירה: המשתנה ${name} בסביבה מצביע על פרויקט אחר ("${v}") מזה שנבחר ("${id}").`);
    }
  }
  const credFile = env.GOOGLE_APPLICATION_CREDENTIALS;
  if (credFile) {
    let pid = null;
    try {
      pid = JSON.parse(fs.readFileSync(credFile, 'utf8')).project_id || null;
    } catch {
      stop('עצירה: לא הצלחתי לקרוא את קובץ מפתח הגישה (GOOGLE_APPLICATION_CREDENTIALS).');
    }
    if (isRealProject(pid)) {
      stop('עצירה: מפתח הגישה שבסביבה שייך לפרויקט האמיתי largpeami. בשלב 1 מותר רק מפתח של פרויקט הבדיקה.');
    }
    if (pid !== id) {
      stop(`עצירה: מפתח הגישה שבסביבה שייך לפרויקט אחר ("${pid}") מזה שנבחר ("${id}").`);
    }
  }
  if (env.FIREBASE_SERVICE_ACCOUNT) {
    let pid = null;
    try {
      pid = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT).project_id || null;
    } catch {
      stop('עצירה: המשתנה FIREBASE_SERVICE_ACCOUNT שבסביבה אינו JSON תקין, ולכן אי אפשר לדעת לאיזה פרויקט הוא שייך.');
    }
    if (isRealProject(pid)) {
      stop('עצירה: המשתנה FIREBASE_SERVICE_ACCOUNT שבסביבה שייך לפרויקט האמיתי largpeami. בשלב 1 אסור להשתמש בו.');
    }
    if (pid !== id) {
      stop(`עצירה: המשתנה FIREBASE_SERVICE_ACCOUNT שבסביבה שייך לפרויקט אחר ("${pid}") מזה שנבחר ("${id}").`);
    }
  }
}

// ב1/א6 (14.12.2026): פרסום שרת האתר לייצור (האתר כבוי, SITE_MODE=off) – רק דרך deploy-firebase-manual.yml, שמגדיר
// DEPLOY_PROD_SITE=largpeami רק בשני צעדי הפרסום (site-functions, site-rules) ורק אחרי ההגנות שלו (main, קלט אישור, SITE_MODE=off).
// מותרים רק החלקים functions ו-firestore (מסד site בלבד – firebase.json). storage ו-hosting לעולם לא מכאן לייצור (הערה 1 של הבודק).
const PROD_SITE_PARTS = Object.freeze(['functions', 'firestore']);
function prodSiteDeployAllowed(id, part, env = process.env) {
  return id === REAL_PROJECT && env.DEPLOY_PROD_SITE === REAL_PROJECT && PROD_SITE_PARTS.includes(part);
}

module.exports = { REAL_PROJECT, TEST_PROJECT, OLD_TEST_PROJECT, DEFAULT_RC, ROOT, GuardError, loadRc, checkProjectId, checkEnvironment, isRealProject, PROD_SITE_PARTS, prodSiteDeployAllowed };
