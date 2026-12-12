'use strict';
// כלי עזר משותפים לבדיקות. רץ רק מול האמולטור המקומי (פרויקט דמה demo-largpeami).
// אין כאן שום פנייה לפרויקט Firebase אמיתי.

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { initializeTestEnvironment } = require('@firebase/rules-unit-testing');

const ROOT = path.resolve(__dirname, '..');
const PROJECT_ID = 'demo-largpeami';

// הגנה: לעולם לא רצים בלי אמולטור.
function requireEmulator() {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
    throw new Error('הבדיקות רצות רק בתוך האמולטור. הרץ: npm test (בתוך התיקייה firebase/)');
  }
}

// ---- המשתמשים בבדיקות: 5 התפקידים ----
const ROLES = ['guest', 'signedIn', 'disabledEmployee', 'employee', 'manager'];
const UID = {
  guest: null,
  signedIn: 'u_out',          // מחובר, אין לו מסמך ב-staff ולא ב-admins
  disabledEmployee: 'u_off',  // staff/u_off עם active == false
  employee: 'u_emp',          // staff/u_emp עם active == true
  manager: 'u_mgr',           // admins/u_mgr + staff/u_mgr (role: manager, active: true)
};
const OTHER = 'u_emp2';       // עובד פעיל נוסף – "מישהו אחר"
const MANAGER_ONLY_ADMINS = 'u_mgr_old'; // מנהל כמו היום: רק admins, בלי מסמך staff

// ---- א3 (7.12.2026): ריבוי עסקים ----
// כל נתוני האתר תחת b/{bizId}/ (במסד site). הבדיקות כותבות נתיבים כמו קודם ('orders/x'), והעטיפה כאן מוסיפה את התחילית –
// אותה עטיפה בדיוק כמו בשרת (functions/lib/siteDb.js). מסד אחר לגמרי (rawDb) – רק בבדיקות של עסק אחר (111-multibiz.js).
// באמולטור המסד הוא (default): אמולטור Firestore לא מפעיל כללים על מסד בשם אחר (firebase-tools 15.34.1). הכללים זהים לכל מסד.
const SDB = require('../functions/lib/siteDb');
const BIZ = SDB.siteBizId();
const PREFIX = 'b/' + BIZ + '/';
// 8 הפונקציות ששמן השתנה (חוזה א0 סעיף 2, ו-cancelOrder). הבדיקות קוראות בשם הישן, והכתובת נבנית לפי השם החדש.
const RENAMED = { scanDocument: 'siteScanDocument', registerPushToken: 'siteRegisterPushToken', reportBackupStatus: 'siteReportBackupStatus', getBackupKey: 'siteGetBackupKey', saveProduct: 'siteSaveProduct', importProducts: 'siteImportProducts', createOrder: 'siteCreateOrder', cancelOrder: 'siteCancelOrder' };
const fn = (name) => (Object.prototype.hasOwnProperty.call(RENAMED, name) ? RENAMED[name] : name);
const siteDb = () => SDB.siteDb();
// כללי Storage מפנים למסד site; באמולטור – (default)
// א8 (12.12.2026): לאתר ולאפליקציה bucket אחד, ולכן קובץ חוקים אחד (firebase/storage.rules). storage.rules כאן הוא עותק זהה
// (נבדק ב-111-multibiz.js). app_backups/ ו-app_releases/ שייכים לאפליקציה (נבדקים ב-firebase/tests), ולא נבדקים כאן.
const APP_OWNED_STORAGE = ['app_backups/{uid}/', 'app_releases/latest/'];
const storageRulesForEmulator = () => fs.readFileSync(path.join(ROOT, 'storage.rules'), 'utf8').split('/databases/site/documents/').join('/databases/(default)/documents/');
function wrapCtx(ctx) {
  return new Proxy(ctx, {
    get(t, k) {
      if (k === 'firestore') return (...a) => SDB.scoped(t.firestore(...a), PREFIX);
      const v = Reflect.get(t, k, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
}

let testEnv = null;
async function getEnv() {
  if (testEnv) return testEnv;
  requireEmulator();
  const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8') },
    storage: { rules: storageRulesForEmulator() },
  });
  const ac = env.authenticatedContext.bind(env);
  const uc = env.unauthenticatedContext.bind(env);
  const rd = env.withSecurityRulesDisabled.bind(env);
  env.authenticatedContext = (...a) => wrapCtx(ac(...a));
  env.unauthenticatedContext = (...a) => wrapCtx(uc(...a));
  env.withSecurityRulesDisabled = (cb) => rd((c) => cb(wrapCtx(c)));
  testEnv = env;
  return testEnv;
}

function ctxFor(env, role) {
  const uid = UID[role];
  return uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext();
}

// ---- נתוני דמו: נטענים מחדש לפני כל בדיקה, בלי כללים ----
async function seed(env) {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const b = db.batch();
    const now = '2026-10-28T10:00:00.000Z';
    b.set(db.doc('admins/u_mgr'), { email: 'u_mgr@example.invalid' });
    b.set(db.doc('admins/' + MANAGER_ONLY_ADMINS), { email: 'old@example.invalid' });
    const staff = (uid, role, active) => b.set(db.doc('staff/' + uid), {
      name: uid, email: uid + '@example.invalid', role, active, addedAt: now, addedBy: 'u_mgr', pushTokens: [],
    });
    staff('u_mgr', 'manager', true);
    staff('u_emp', 'employee', true);
    staff('u_emp2', 'employee', true);
    staff('u_off', 'employee', false);
    for (const uid of ['u_mgr', 'u_emp', 'u_emp2', 'u_off', 'u_out']) {
      b.set(db.doc('app_backup_status/' + uid), { lastBackupAt: now, size: 1234, device: 'demo' });
    }
    b.set(db.doc('cfg/main'), { data: JSON.stringify({ cats: [], th: 'paper', at: now }) });
    b.set(db.doc('shelf/price'), { data: JSON.stringify({ items: [], next: 0 }), at: '1' });
    b.set(db.doc('fb/fb_ok'), { data: '{}', img: '', owner: OTHER, at: '1', st: 'ok' });
    b.set(db.doc('fb/fb_new'), { data: '{}', img: '', owner: OTHER, at: '1', st: 'new' });
    b.set(db.doc('bk/meta'), { data: '{}', owner: 'u_mgr' });
    for (const uid of ['u_mgr', 'u_emp', 'u_off', 'u_out', OTHER]) {
      b.set(db.doc(`chunks/c_${uid}_0`), { owner: uid, data: 'x' });
      b.set(db.doc(`inbox/i_${uid}`), { owner: uid, by: uid, status: 'new', created: now, data: '{}', parts: '1' });
    }
    b.set(db.doc('not_a_collection/o1'), { x: 1 });
    await b.commit();
  });
}

async function clearStorageAndSeed(env) {
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const st = ctx.storage();
    for (const uid of ['u_mgr', 'u_emp', 'u_off', 'u_out', OTHER]) {
      await st.ref(`app_backups/${uid}/seed.bin`).put(new Uint8Array([1, 2, 3]), { contentType: 'application/octet-stream' });
    }
    await st.ref('unlisted/p1.jpg').put(new Uint8Array([1]), { contentType: 'image/jpeg' });
    // א8: קובץ שרק צוות האתר קורא (sStaff, כולל אימות דו-שלבי) – לבדיקות שקודם השתמשו ב-app_backups/ (שעבר לאפליקציה)
    await st.ref('product_photos_raw/seed_staff/p1.jpg').put(new Uint8Array([1]), { contentType: 'image/jpeg' });
    // עדכוני APK (app_releases/latest/): קובץ גרסה ו-APK לדוגמה, כמו שתהליך הבנייה מעלה
    await st.ref('app_releases/latest/version.json').put(new TextEncoder().encode(JSON.stringify({ versionCode: 1001, size: 2, sha256: '0'.repeat(64), file: 'large-pami.apk' })), { contentType: 'application/json' });
    await st.ref('app_releases/latest/large-pami.apk').put(new Uint8Array([80, 75]), { contentType: 'application/vnd.android.package-archive' });
  });
}

// ---- רישום תוצאות: כל בדיקה שעברה נרשמת, ובסוף בודקים כיסוי ----
const RESULTS = { matrix: [], app: [], special: [] };
function record(kind, entry) { RESULTS[kind].push(entry); }

// ---- בקשות REST בדיוק כמו באפליקציה (fsx, שורה 1341 ב-ZIP של הבסיס c9bac16) ----
// טוקן לא חתום – האמולטור מקבל אותו (כמו @firebase/rules-unit-testing).
function mockToken(uid) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const payload = {
    iss: 'https://securetoken.google.com/' + PROJECT_ID, aud: PROJECT_ID, iat, exp: iat + 3600, auth_time: iat,
    sub: uid, user_id: uid, email: uid + '@example.invalid',
    firebase: { sign_in_provider: 'password', identities: {} },
  };
  return b64({ alg: 'none', kid: 'fakekid', type: 'JWT' }) + '.' + b64(payload) + '.';
}
// א3: בסיס ה-REST הוא המסמך של העסק (b/{bizId}), כך ש-'/cfg/main' ו-':runQuery' פונים לנתונים של העסק
const FSB = () => `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${PROJECT_ID}/databases/(default)/documents/${PREFIX.slice(0, -1)}`;
const sv = (v) => ({ stringValue: String(v == null ? '' : v) });
// fsx(path, opt) – אותה חתימה כמו באפליקציה; מחזיר { status, json } במקום לזרוק.
async function fsx(uid, p, opt) {
  opt = opt || {};
  const headers = Object.assign({ 'Content-Type': 'application/json' }, opt.headers);
  if (uid) headers.Authorization = 'Bearer ' + mockToken(uid);
  const r = await fetch(FSB() + p, Object.assign({}, opt, { headers }));
  let json = null; try { json = await r.json(); } catch (e) { /* גוף ריק */ }
  return { status: r.status, json };
}

// ---- קריאת index.html המקורי מתוך ה-ZIP (בלי כלים חיצוניים) ----
function readFromZip(zipPath, entryName) {
  const buf = fs.readFileSync(zipPath);
  // חיפוש רשומת הסיום של ה-ZIP (End of Central Directory)
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('קובץ ZIP לא תקין: ' + zipPath);
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('מבנה ZIP לא צפוי');
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28), extraLen = buf.readUInt16LE(off + 30), commLen = buf.readUInt16LE(off + 32);
    const local = buf.readUInt32LE(off + 42);
    const name = buf.slice(off + 46, off + 46 + nameLen).toString('utf8');
    if (name === entryName) {
      const lNameLen = buf.readUInt16LE(local + 26), lExtraLen = buf.readUInt16LE(local + 28);
      const data = buf.slice(local + 30 + lNameLen + lExtraLen, local + 30 + lNameLen + lExtraLen + csize);
      if (method === 0) return data.toString('utf8');
      if (method === 8) return zlib.inflateRawSync(data).toString('utf8');
      throw new Error('שיטת דחיסה לא נתמכת: ' + method);
    }
    off += 46 + nameLen + extraLen + commLen;
  }
  throw new Error('הקובץ ' + entryName + ' לא נמצא ב-ZIP');
}
// במאגר האתר אין את ה-ZIP של האפליקציה (יש בו גם את מפתח החתימה, ולכן לא מעתיקים אותו).
// במקומו: ZIP קטן עם www/index.html בלבד, מקומיט 87d5e0c של stage0-security במאגר האפליקציה
// (sha256 של index.html: 6260eb6568f82184f10d947f0ae3eb5d5f5986113b0c8cea4665d8b42d19f0b6).
const APP_ZIP = path.join(__dirname, 'fixtures', 'app-www-index.zip');
function appSourceLines() { return readFromZip(APP_ZIP, 'www/index.html').split('\n'); }

module.exports = {
  ROOT, PROJECT_ID, ROLES, UID, OTHER, MANAGER_ONLY_ADMINS,
  getEnv, ctxFor, seed, clearStorageAndSeed, RESULTS, record,
  mockToken, fsx, sv, appSourceLines, APP_ZIP,
  BIZ, PREFIX, RENAMED, fn, siteDb, storageRulesForEmulator, APP_OWNED_STORAGE,
};
