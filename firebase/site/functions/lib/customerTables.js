'use strict';
// שלב 4.4 (בתוכנית; המתאם הריץ אותו כ-4.6): "השולחן שלי בצילום" – השרת. אפיון 20.2–20.4, ב19.
//
// צילום של שולחן בבית הוא מידע פרטי. ההגנות:
// 1. מי: רק לקוח שמשתמש בעגלה ובשולחנות (כמו isCartUser בכללים: לקוח פעיל, או סיטונאי גם אם הושבת). עובד, מנהל וגולש – לא.
//    הבעלות נקבעת רק מהחיבור (request.auth.uid) ומ-table_designs.ownerUid. עיצוב של אחר ועיצוב שלא קיים מקבלים אותה תשובה.
// 2. העלאה בשני שלבים, דרך "אישור העלאה" חד-פעמי וקצר שהשרת יוצר (20.4: "העלאה רק דרך קישור חד-פעמי וקצר שהשרת יוצר"):
//    step=start  – השרת סופר את ההעלאה (עד limits.customerPhotoUploadsPerDay ביום, ברירת מחדל 10, ותקרה כללית לכל האתר לשעה),
//                  ורושם ב-table_designs/{id}.photoUpload = { id, uid, expiresAt } (10 דקות). הדפדפן מעלה קובץ אחד בדיוק לנתיב
//                  customer_tables/{designId}/upload_{id}. כלל ה-Storage בודק את האישור, את הבעלים, את הזמן, סוג מוצהר ו-10MB, ובלי דריסה.
//    step=finish – השרת קורא את הקובץ, בודק את **התוכן** (לא את הסיומת): JPEG, PNG, HEIC או WebP, עד 10MB ועד 6,000 פיקסלים בצד,
//                  יוצר עותק חדש ב-WebP (עד כ-2MB) מהפיקסלים בלבד – כך EXIF, GPS ושאר המידע הנסתר לא עוברים – ומוחק את המקור.
//                  המקור נמחק תמיד, גם כשהקובץ נדחה. האישור נמחק, ולכן אי אפשר להשתמש בו שוב.
//    step=corners – שמירת הפינות (4 נקודות לכל שולחן, 0–1). רק דרך השרת (הכללים חוסמים את השדה).
// 3. אף אחד לא קורא את customer_tables/ ישירות (כללי Storage). הבעלים מקבל קישור חתום לקריאה ל-10 דקות (getCustomerTablePhotoUrl).
// 4. לא נשלח לשום מודל או שירות חיצוני (הכרעה 40). אין כאן זיהוי פנים או אנשים, ואין שום ספק.
// 5. משך שמירה (ב19): עיצוב שלא נשמר – 24 שעות מההעלאה. עיצוב שמור – 90 יום מהשימוש האחרון (העלאה, קישור, פינות, או שמירה של העיצוב).
//    cleanupCustomerTables קורא כל מסמך מחדש בטרנזקציה לפני המחיקה. מסמך שהשתנה מאז הסריקה (שימוש בזמן הריצה) לא נמחק בריצה הזו.
//    קבצים בלי מסמך (העיצוב נמחק), קבצים של לקוח שהכרטיס שלו נמחק, ושאריות העלאה – נמחקים בסריקת הקבצים.
//
// שמות: הפונקציות מהחוזה (uploadCustomerTablePhoto, getCustomerTablePhotoUrl, deleteCustomerTablePhoto, cleanupCustomerTables),
// השדות photoPath, corners, photoExpiresAt מהאפיון 20.2. שמות חדשים (דורשים עדכון בחוזה): השדה photoUpload, הקלט step,
// limits.customerPhotoSitePerHour, limits.customerPhotoUrlSitePerHour, ומסמכי ai_usage/rate_customer_photo_<תקציר>.

const crypto = require('node:crypto');
const sharp = require('sharp');
const { HttpsError } = require('firebase-functions/v2/https');
const { Timestamp, FieldValue } = require('firebase-admin/firestore');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const S = require('./sessions');
const { _util: U } = require('./catalogApi');
const VL = require('./visitorLimit');
const { sniff } = require('./photos');

const DAY_MS = 24 * 3600 * 1000;
const MAX_BYTES = 10 * 1024 * 1024;           // 20.4: עד 10MB
const MAX_SIDE = 6000;                          // 20.4: עד 6,000 פיקסלים בצד
const OUT_MAX_BYTES = 2 * 1024 * 1024;          // 20.4: עותק עד כ-2MB
const OUT_STEPS = [[2560, 82], [2560, 70], [2048, 70], [2048, 60], [1600, 60], [1280, 55]]; // [צלע ארוכה, איכות] – עד שהעותק קטן מ-2MB
const TICKET_MS = 10 * 60 * 1000;               // אישור העלאה: 10 דקות
const LINK_MS = 10 * 60 * 1000;                 // קישור קריאה: 10 דקות (20.3)
const UNSAVED_MS = DAY_MS;                      // ב19: 24 שעות
const SAVED_MS = 90 * DAY_MS;                   // ב19: 90 יום מהשימוש האחרון
const DEFAULT_PER_DAY = 10;                     // 20.4 / 20.5 (הנחה מהאפיון): limits.customerPhotoUploadsPerDay
const MAX_TABLES = 8;                           // הנחה: עד 8 שולחנות מחוברים בצילום אחד
const STRAY_MIN_AGE_MS = 3600 * 1000;           // קובץ שלא שייך למסמך נמחק רק אם הוא בן שעה לפחות (לא נוגעים בהעלאה שבאמצע)
const SERVER_FIELDS = ['photoPath', 'corners', 'photoExpiresAt', 'photoUpload'];
// השדות שהדפדפן כותב (כמו validTableDesign בכללים). מסמך שיש בו לפחות אחד מהם (חוץ מ-ownerUid) = "עיצוב שמור"
const CLIENT_FIELDS = ['sourceInspirationId', 'items', 'layout', 'guests', 'placeSetting', 'staging', 'tableShape', 'dimensions'];
const ROOT = 'customer_tables/';
const ACCEPTED = ['jpeg', 'png', 'webp', 'heic'];

const iso = (ms) => new Date(ms).toISOString();
const notFound = () => new HttpsError('not-found', 'העיצוב לא נמצא', { reason: 'design-not-found' });
const IL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDay = (ms) => IL_DATE.format(new Date(ms)); // YYYY-MM-DD לפי שעון ישראל

class PhotoReject extends Error {}

// ---------------------------------------------------------------------------------------------
// עזרים טהורים (נבדקים בבדיקות יחידה)
// ---------------------------------------------------------------------------------------------
const isSaved = (d) => !!d && CLIENT_FIELDS.some((k) => k in d);
// תוקף הצילום אחרי שימוש: עיצוב שמור – 90 יום מעכשיו; לא שמור – 24 שעות מההעלאה (שימוש לא מאריך)
function expiryAfterUse(d, nowMs, uploadedMs) {
  if (isSaved(d)) return iso(nowMs + SAVED_MS);
  return iso((uploadedMs != null ? uploadedMs : nowMs) + UNSAVED_MS);
}

// פינות: [{ points: [{x,y} × 4] }, ...] – 1 עד MAX_TABLES שולחנות, כל נקודה בין 0 ל-1 (יחסית לרוחב ולגובה של הצילום)
function parseCorners(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_TABLES) throw U.bad(`פינות: צריך בין 1 ל-${MAX_TABLES} שולחנות`, 'bad-corners');
  return v.map((t, i) => {
    if (!t || typeof t !== 'object' || Array.isArray(t) || Object.keys(t).some((k) => k !== 'points')) throw U.bad(`פינות: שולחן ${i + 1} לא תקין`, 'bad-corners');
    const pts = t.points;
    if (!Array.isArray(pts) || pts.length !== 4) throw U.bad(`פינות: לשולחן ${i + 1} צריך בדיוק 4 נקודות`, 'bad-corners');
    return {
      points: pts.map((p) => {
        if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some((k) => k !== 'x' && k !== 'y')) throw U.bad('פינות: נקודה לא תקינה', 'bad-corners');
        const ok = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
        if (!ok(p.x) || !ok(p.y)) throw U.bad('פינות: כל נקודה צריכה x ו-y בין 0 ל-1', 'bad-corners');
        return { x: Math.round(p.x * 1e5) / 1e5, y: Math.round(p.y * 1e5) / 1e5 };
      }),
    };
  });
}

// בדיקת הקובץ לפי התוכן, ועותק חדש ב-WebP מהפיקסלים בלבד. זורק PhotoReject עם הודעה בעברית.
async function cleanCopy(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) throw new PhotoReject('הקובץ ריק');
  if (buf.length > MAX_BYTES) throw new PhotoReject('הצילום גדול מ-10MB. צלמו באיכות נמוכה יותר ונסו שוב');
  const kind = sniff(buf);
  if (!kind || !ACCEPTED.includes(kind)) throw new PhotoReject('הקובץ אינו תמונה מסוג JPG, PNG, HEIC או WebP');
  let meta;
  try { meta = await sharp(buf, { limitInputPixels: MAX_SIDE * MAX_SIDE }).metadata(); } catch (e) {
    throw new PhotoReject(kind === 'heic' ? 'לא הצלחנו לקרוא את קובץ ה-HEIC. שמרו את התמונה כ-JPG ונסו שוב' : 'התמונה פגומה ואי אפשר לקרוא אותה');
  }
  if (!meta.width || !meta.height) throw new PhotoReject('התמונה פגומה ואי אפשר לקרוא אותה');
  if (meta.width > MAX_SIDE || meta.height > MAX_SIDE) throw new PhotoReject(`התמונה גדולה מדי (עד ${MAX_SIDE} פיקסלים בצד)`);
  let out = null; let info = null;
  try {
    for (const [side, quality] of OUT_STEPS) {
      // rotate() מיישר לפי כיוון הצילום. sharp לא מעתיק מטא-דאטה (EXIF, GPS, XMP, הערות) לקובץ החדש, כי לא ביקשנו withMetadata
      const r = await sharp(buf, { limitInputPixels: MAX_SIDE * MAX_SIDE }).rotate()
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
        .webp({ quality }).toBuffer({ resolveWithObject: true });
      out = r.data; info = r.info;
      if (out.length <= OUT_MAX_BYTES) break;
    }
  } catch (e) {
    throw new PhotoReject(kind === 'heic' ? 'לא הצלחנו לקרוא את קובץ ה-HEIC. שמרו את התמונה כ-JPG ונסו שוב' : 'התמונה פגומה ואי אפשר לקרוא אותה');
  }
  if (out.length > OUT_MAX_BYTES) throw new PhotoReject('לא הצלחנו להקטין את הצילום. נסו צילום אחר');
  return { data: out, width: info.width, height: info.height, sourceKind: kind };
}

// ---------------------------------------------------------------------------------------------
// מי רשאי
// ---------------------------------------------------------------------------------------------
async function requireCartUser(request) {
  const { uid, customer } = await S.requireCustomer(request);
  if (!(customer.active === true || customer.type === 'customer_wholesale')) {
    throw new HttpsError('permission-denied', 'החשבון אינו פעיל', { reason: 'customer-inactive' });
  }
  return uid;
}
function readDesignId(input) { return U.id(input.designId, 'עיצוב'); }
function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
const ownDesign = (snap, uid) => snap.exists && snap.get('ownerUid') === uid;
const rateRef = (db, uid) => db.doc('ai_usage/rate_customer_photo_' + VL.hashOf('u:' + uid, 32));
function dayLimit(mSnap) {
  const v = mSnap.exists ? mSnap.get('limits.customerPhotoUploadsPerDay') : null;
  return Number.isInteger(v) && v >= 1 && v <= 1000 ? v : DEFAULT_PER_DAY;
}

// ---------------------------------------------------------------------------------------------
// uploadCustomerTablePhoto – { step: 'start', designId? } | { step: 'finish', designId } | { step: 'corners', designId, corners }
// ---------------------------------------------------------------------------------------------
async function uploadCustomerTablePhoto(request, bucket, nowMs = Date.now()) {
  const uid = await requireCartUser(request);
  const input = U.safeInput(request);
  if (input.step === 'start') return start(uid, input, nowMs);
  if (input.step === 'finish') return finish(uid, input, bucket, nowMs);
  if (input.step === 'corners') return saveCorners(uid, input, nowMs);
  throw U.bad('step: start, finish או corners', 'bad-step');
}

async function start(uid, input, nowMs) {
  onlyKeys(input, ['step', 'designId']);
  const db = getFirestore();
  const ref = input.designId === undefined ? db.collection('table_designs').doc() : db.doc('table_designs/' + readDesignId(input));
  const ticket = crypto.randomBytes(12).toString('hex'); // 24 תווים
  const day = ilDay(nowMs);
  const sRef = VL.siteRef(db, 'customer_photo');
  try {
    await db.runTransaction(async (tx) => {
      const [m, d, r, s] = await Promise.all([tx.get(db.doc('settings/manager')), tx.get(ref), tx.get(rateRef(db, uid)), tx.get(sRef)]);
      if (input.designId !== undefined && !ownDesign(d, uid)) throw notFound();
      const limit = dayLimit(m);
      const count = r.exists && r.get('day') === day && Number.isInteger(r.get('count')) ? r.get('count') : 0;
      if (count >= limit) throw new HttpsError('resource-exhausted', `אפשר להעלות עד ${limit} צילומים ביום. נסו שוב מחר`, { reason: 'daily-limit', limit });
      VL.siteTakeTx(tx, sRef, 'customer_photo', VL.siteStateOf(s, nowMs), VL.siteLimitOf(m, 'customer_photo'), nowMs);
      tx.set(rateRef(db, uid), { kind: 'customer_photo_day', day, count: count + 1, updatedAt: iso(nowMs) });
      const photoUpload = { id: ticket, uid, expiresAt: Timestamp.fromMillis(nowMs + TICKET_MS) };
      if (d.exists) tx.update(ref, { photoUpload });
      // עיצוב חדש שעוד לא נשמר (רק הבעלים והצילום): תוקף של 24 שעות כבר עכשיו, כדי שהניקוי ימחק אותו גם אם הקובץ לא הועלה לעולם
      else tx.set(ref, { ownerUid: uid, photoUpload, photoExpiresAt: iso(nowMs + UNSAVED_MS) });
    });
  } catch (e) { throw VL.busyOnConflict(e); }
  return {
    designId: ref.id, uploadPath: `${ROOT}${ref.id}/upload_${ticket}`, expiresAt: iso(nowMs + TICKET_MS),
    maxBytes: MAX_BYTES, contentTypes: ['image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp'],
  };
}

async function finish(uid, input, bucket, nowMs) {
  onlyKeys(input, ['step', 'designId']);
  const db = getFirestore();
  const designId = readDesignId(input);
  const ref = db.doc('table_designs/' + designId);
  const snap = await ref.get();
  if (!ownDesign(snap, uid)) throw notFound();
  const t = snap.get('photoUpload');
  if (!t || t.uid !== uid || typeof t.id !== 'string') throw new HttpsError('failed-precondition', 'אין העלאה פתוחה. התחילו העלאה חדשה', { reason: 'no-upload' });
  const raw = bucket.file(`${ROOT}${designId}/upload_${t.id}`);
  let buf = null;
  try {
    const [exists] = await raw.exists();
    if (!exists) throw new HttpsError('failed-precondition', 'הצילום לא הועלה. נסו שוב', { reason: 'no-file' });
    const [m] = await raw.getMetadata();
    if (Number(m.size) > MAX_BYTES) throw new PhotoReject('הצילום גדול מ-10MB. צלמו באיכות נמוכה יותר ונסו שוב');
    [buf] = await raw.download();
  } catch (e) {
    await dropRaw(raw); await clearTicket(db, ref, t.id);
    if (e instanceof PhotoReject) throw U.bad(e.message, 'bad-photo');
    throw e;
  }
  let clean;
  try { clean = await cleanCopy(buf); } catch (e) {
    await dropRaw(raw); await clearTicket(db, ref, t.id);
    if (e instanceof PhotoReject) throw U.bad(e.message, 'bad-photo');
    throw e;
  } finally { buf = null; }
  const outPath = `${ROOT}${designId}/photo_${t.id}.webp`;
  await bucket.file(outPath).save(clean.data, { contentType: 'image/webp', resumable: false, metadata: { cacheControl: 'private, max-age=0, no-store' } });
  await dropRaw(raw); // המקור נמחק מיד. מכאן והלאה רק העותק הנקי קיים
  let oldPath = null;
  try {
    await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      const ct = cur.exists ? cur.get('photoUpload') : null;
      if (!ownDesign(cur, uid) || !ct || ct.id !== t.id) throw notFound(); // העיצוב נמחק או שהתחילה העלאה אחרת בינתיים
      oldPath = cur.get('photoPath') || null;
      tx.update(ref, {
        photoPath: outPath, photoExpiresAt: expiryAfterUse(cur.data(), nowMs, nowMs),
        corners: FieldValue.delete(), photoUpload: FieldValue.delete(),
      });
    });
  } catch (e) {
    await bucket.file(outPath).delete({ ignoreNotFound: true });
    throw e;
  }
  if (oldPath && oldPath !== outPath) await bucket.file(oldPath).delete({ ignoreNotFound: true });
  return { designId, photoPath: outPath, width: clean.width, height: clean.height, bytes: clean.data.length };
}
async function dropRaw(file) { try { await file.delete({ ignoreNotFound: true }); } catch (e) { console.error('customerTables: מחיקת המקור נכשלה', e && e.message); } }
async function clearTicket(db, ref, ticketId) {
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    const ct = cur.exists ? cur.get('photoUpload') : null;
    if (ct && ct.id === ticketId) tx.update(ref, { photoUpload: FieldValue.delete() });
  });
}

async function saveCorners(uid, input, nowMs) {
  onlyKeys(input, ['step', 'designId', 'corners']);
  const designId = readDesignId(input);
  const corners = parseCorners(input.corners);
  const db = getFirestore();
  const ref = db.doc('table_designs/' + designId);
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!ownDesign(cur, uid)) throw notFound();
    if (!cur.get('photoPath')) throw new HttpsError('failed-precondition', 'אין צילום בעיצוב הזה', { reason: 'no-photo' });
    tx.update(ref, { corners, photoExpiresAt: touchExpiry(cur, nowMs) });
  });
  return { designId, tables: corners.length };
}
// שימוש: עיצוב שמור – 90 יום מעכשיו. לא שמור – התוקף לא משתנה (24 שעות מההעלאה)
function touchExpiry(snap, nowMs) {
  const cur = snap.get('photoExpiresAt');
  if (isSaved(snap.data())) return iso(nowMs + SAVED_MS);
  return typeof cur === 'string' ? cur : iso(nowMs + UNSAVED_MS);
}

// ---------------------------------------------------------------------------------------------
// getCustomerTablePhotoUrl – { designId } ← { url, expiresAt }. הבעלים בלבד. קישור חתום לקריאה ל-10 דקות.
// ---------------------------------------------------------------------------------------------
async function getCustomerTablePhotoUrl(request, bucket, nowMs = Date.now()) {
  const uid = await requireCartUser(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['designId']);
  const designId = readDesignId(input);
  const db = getFirestore();
  const ref = db.doc('table_designs/' + designId);
  const sRef = VL.siteRef(db, 'customer_photo_url');
  let photoPath = null;
  try {
    await db.runTransaction(async (tx) => {
      const [m, cur, s] = await Promise.all([tx.get(db.doc('settings/manager')), tx.get(ref), tx.get(sRef)]);
      if (!ownDesign(cur, uid)) throw notFound();
      photoPath = cur.get('photoPath') || null;
      if (!photoPath) throw new HttpsError('not-found', 'אין צילום בעיצוב הזה', { reason: 'no-photo' });
      VL.siteTakeTx(tx, sRef, 'customer_photo_url', VL.siteStateOf(s, nowMs), VL.siteLimitOf(m, 'customer_photo_url'), nowMs);
      tx.update(ref, { photoExpiresAt: touchExpiry(cur, nowMs) });
    });
  } catch (e) { throw VL.busyOnConflict(e); }
  const file = bucket.file(photoPath);
  const [exists] = await file.exists();
  if (!exists) throw new HttpsError('not-found', 'הצילום כבר נמחק', { reason: 'no-photo' });
  const expires = nowMs + LINK_MS;
  const url = await signedReadUrl(bucket, photoPath, expires);
  return { url, expiresAt: iso(expires) };
}

// קישור חתום (Signed URL, גרסה 4): הקישור עצמו נושא את זמן היצירה (X-Goog-Date) ואת משך התוקף (X-Goog-Expires=600),
// ו-Google Cloud Storage מסרב לו אחרי 10 דקות. בענן החתימה נעשית בחשבון השירות של הפונקציה (צריך הרשאת signBlob – לא מאומת).
// באמולטור אין חשבון שירות, ולכן חותמים במפתח זמני שנוצר בזיכרון (רק כש-FUNCTIONS_EMULATOR=true ולא בפרויקט largpeami).
// האמולטור של Storage לא בודק חתימה ותוקף – לכן הבדיקה בודקת את זמן התפוגה שבקישור (לא מאומת שהענן מסרב בפועל).
let emuSigner = null;
function emulatorSigner(bucket) {
  const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
  if (process.env.FUNCTIONS_EMULATOR !== 'true' || project === 'largpeami' || !process.env.FIREBASE_STORAGE_EMULATOR_HOST) return null;
  if (!emuSigner) {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const StorageCtor = bucket.storage.constructor;
    emuSigner = new StorageCtor({
      projectId: project,
      credentials: { client_email: `emulator-signer@${project}.iam.gserviceaccount.com`, private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) },
    });
  }
  return emuSigner.bucket(bucket.name);
}
async function signedReadUrl(bucket, path, expiresMs) {
  const b = emulatorSigner(bucket) || bucket;
  const [url] = await b.file(path).getSignedUrl({ version: 'v4', action: 'read', expires: expiresMs });
  return url;
}
// זמן התפוגה מתוך קישור חתום (לבדיקות ולתמיכה): X-Goog-Date (YYYYMMDDTHHMMSSZ) + X-Goog-Expires (שניות). null אם לא נמצא
function signedUrlExpiry(url) {
  let u; try { u = new URL(url); } catch (e) { return null; }
  const d = u.searchParams.get('X-Goog-Date'); const s = Number(u.searchParams.get('X-Goog-Expires'));
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(d || '');
  if (!m || !Number.isInteger(s)) return null;
  const start = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return { start, seconds: s, end: start + s * 1000 };
}

// ---------------------------------------------------------------------------------------------
// deleteCustomerTablePhoto – { designId } ← { deleted }. הבעלים בלבד. "מחק את הצילום" – זמין תמיד.
// עיצוב שלא נשמר (רק בעלים וצילום) נמחק כולו. עיצוב שמור נשאר, בלי הצילום.
// ---------------------------------------------------------------------------------------------
async function deleteCustomerTablePhoto(request, bucket) {
  const uid = await requireCartUser(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['designId']);
  const designId = readDesignId(input);
  const db = getFirestore();
  const ref = db.doc('table_designs/' + designId);
  let removedDoc = false;
  await db.runTransaction(async (tx) => {
    const cur = await tx.get(ref);
    if (!ownDesign(cur, uid)) throw notFound();
    removedDoc = !isSaved(cur.data());
    if (removedDoc) tx.delete(ref);
    else tx.update(ref, Object.fromEntries(SERVER_FIELDS.map((k) => [k, FieldValue.delete()])));
  });
  const [files] = await bucket.getFiles({ prefix: `${ROOT}${designId}/` });
  await Promise.all(files.map((f) => f.delete({ ignoreNotFound: true })));
  return { deleted: files.length, designRemoved: removedDoc };
}

// ---------------------------------------------------------------------------------------------
// cleanupCustomerTables – מתוזמן (פעם ביום). nowMs מוזרק לבדיקות (שעון מוזז). opts.hooks.afterScan – לבדיקה של "שימוש בזמן הריצה".
// ---------------------------------------------------------------------------------------------
async function cleanupCustomerTables(db, bucket, nowMs = Date.now(), opts = {}) {
  const budgetEnd = Date.now() + (opts.budgetMs || 420000);
  const hooks = opts.hooks || {};
  const out = { expired: 0, extended: 0, skippedInUse: 0, strayFiles: 0, designsRemoved: 0 };
  const nowIso = iso(nowMs);
  const photoDeletes = [];

  // שלב 1: עיצובים שהתוקף של הצילום שלהם עבר
  let last = null;
  for (;;) {
    if (Date.now() > budgetEnd) break;
    let q = db.collection('table_designs').where('photoExpiresAt', '<=', nowIso).orderBy('photoExpiresAt').limit(200);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    last = page.docs[page.docs.length - 1];
    if (hooks.afterScan) await hooks.afterScan(page.docs.map((d) => d.id));
    for (const seen of page.docs) {
      const r = await db.runTransaction(async (tx) => {
        const cur = await tx.get(seen.ref);
        if (!cur.exists) return 'gone';
        // נקרא מחדש: כל כתיבה למסמך מאז הסריקה (פתיחת קישור, פינות, שמירה של העיצוב) = שימוש. לא נוגעים בריצה הזו
        if (!cur.updateTime.isEqual(seen.updateTime)) return 'in-use';
        const exp = cur.get('photoExpiresAt');
        if (typeof exp !== 'string' || exp > nowIso) return 'in-use';
        if (isSaved(cur.data())) {
          // עיצוב שנשמר בדפדפן אחרי ההעלאה: 90 יום מהשימוש האחרון (הכתיבה האחרונה למסמך)
          const lastUse = Math.max(cur.updateTime.toMillis(), Date.parse(exp) - SAVED_MS);
          if (lastUse + SAVED_MS > nowMs) { tx.update(cur.ref, { photoExpiresAt: iso(lastUse + SAVED_MS) }); return 'extended'; }
          tx.update(cur.ref, Object.fromEntries(SERVER_FIELDS.map((k) => [k, FieldValue.delete()])));
          return { path: cur.get('photoPath'), removed: false };
        }
        tx.delete(cur.ref);
        return { path: cur.get('photoPath'), removed: true };
      });
      if (r === 'in-use') out.skippedInUse++;
      else if (r === 'extended') out.extended++;
      else if (r && typeof r === 'object') { out.expired++; if (r.removed) out.designsRemoved++; if (r.path) photoDeletes.push(r.path); }
    }
    if (page.size < 200) break;
  }
  for (const p of photoDeletes) await bucket.file(p).delete({ ignoreNotFound: true });

  // שלב 2: סריקת הקבצים – קובץ בלי מסמך, של לקוח שהכרטיס שלו נמחק, שארית העלאה, או צילום ישן שהוחלף
  let token = null;
  do {
    if (Date.now() > budgetEnd) break;
    const [files, next] = await bucket.getFiles({ prefix: ROOT, maxResults: 500, autoPaginate: false, pageToken: token || undefined });
    token = next && next.pageToken;
    const byDesign = new Map();
    for (const f of files) {
      const m = /^customer_tables\/([A-Za-z0-9_-]{1,100})\/([^/]+)$/.exec(f.name);
      const id = m ? m[1] : null;
      if (!byDesign.has(id)) byDesign.set(id, []);
      byDesign.get(id).push(f);
    }
    for (const [id, list] of byDesign) {
      const old = list.filter((f) => nowMs - Date.parse(f.metadata.timeCreated || f.metadata.updated || 0) >= STRAY_MIN_AGE_MS);
      if (!old.length) continue;
      let keep = new Set();
      if (id) {
        const d = await db.doc('table_designs/' + id).get();
        if (d.exists) {
          const owner = d.get('ownerUid');
          const card = typeof owner === 'string' && owner ? await db.doc('customers/' + owner).get() : null;
          if (card && card.exists) {
            if (d.get('photoPath')) keep.add(d.get('photoPath'));
            const t = d.get('photoUpload');
            if (t && t.expiresAt && t.expiresAt.toMillis() > nowMs) keep.add(`${ROOT}${id}/upload_${t.id}`);
            // צילום בלי תוקף (הדפדפן מחק את השדה) – מקבל תוקף לפי הכללים, כדי שלא יישאר לתמיד
            if (d.get('photoPath') && typeof d.get('photoExpiresAt') !== 'string') {
              await d.ref.update({ photoExpiresAt: isSaved(d.data()) ? iso(d.updateTime.toMillis() + SAVED_MS) : nowIso });
            }
          } else {
            // הכרטיס נמחק – הצילומים נמחקים איתו (20.4). העיצוב עצמו נשאר (לא נמחק כאן), בלי הצילום
            await db.runTransaction(async (tx) => {
              const cur = await tx.get(d.ref);
              if (cur.exists && SERVER_FIELDS.some((k) => k in cur.data())) tx.update(d.ref, Object.fromEntries(SERVER_FIELDS.map((k) => [k, FieldValue.delete()])));
            });
          }
        }
      }
      for (const f of old) {
        if (keep.has(f.name)) continue;
        await f.delete({ ignoreNotFound: true });
        out.strayFiles++;
      }
    }
  } while (token);
  return out;
}

module.exports = {
  uploadCustomerTablePhoto, getCustomerTablePhotoUrl, deleteCustomerTablePhoto, cleanupCustomerTables,
  _test: { cleanCopy, parseCorners, isSaved, expiryAfterUse, signedUrlExpiry, ilDay, PhotoReject },
  MAX_BYTES, MAX_SIDE, OUT_MAX_BYTES, TICKET_MS, LINK_MS, UNSAVED_MS, SAVED_MS, DEFAULT_PER_DAY, SERVER_FIELDS, CLIENT_FIELDS,
};
