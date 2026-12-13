'use strict';
// שלב 3.2: השראות בשרת – שמירה, עיבוד סדרות צילומים, סימון מוצרים על הצילום, זיהוי (הצעה בלבד) ופרסום.
// אפיון: פרקים 4.2, 15 ו-20.1–20.3. תוכנית שלבים 3–5: שלב 3.2, הנחות ב1, ב2 ו-ב5.
//
// כל הפונקציות כאן – מנהל בלבד (requireManager). הדפדפן לא כותב ישירות לאוסף inspirations (כללי Firestore: write: false).
//
//   saveInspiration          – יצירה או עריכה של השראה (טיוטה). שינוי ברשימת הפריטים של השראה מפורסמת מחזיר אותה לטיוטה.
//   processInspirationFrames – צילום אחד בכל קריאה (זיכרון הפונקציה – "סיכונים – טכני"): מ-inspiration_frames_raw/ אל
//                              inspirations/{id}/frames/{angle}/. בודק את התוכן (לא את הסיומת), חותך סביב המרכז ומאחיד בהירות.
//                              הקובץ החדש נוצר מהפיקסלים, ולכן המידע הנסתר (EXIF, כולל מיקום GPS) לא עובר אליו. בלי AI.
//   setInspirationHotspots   – סימון ידני של המנהל (ב2). במסמך הקריא נשמרות רק נקודות שהמנהל אישר בקריאה הזו.
//   recognizeTableProducts   – זיהוי אוטומטי כהצעה בלבד, ל-recognition_jobs (רק מנהל קורא). לא כותב להשראה.
//                              RECOGNITION_PROVIDER: none (ברירת מחדל) – אין שום פנייה החוצה. mock – רק לשרת דמה מקומי.
//   publishInspiration       – פרסום: כל פריט חייב להיות מוצר פעיל (פרק 4.2). אחרת נכשל עם רשימת הפריטים.
//   recheckProduct           – אחרי שינוי מוצר (saveProduct, setVariantSoldOut): מוצר שהושבת מסתיר את ההשראות המפורסמות שלו,
//                              ומוצר שאזל משאיר אותן (ב5). בשני המקרים – התראה למנהל ב-notifications.

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { getFirestore, relPath } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const P = require('./photos');
const Push = require('./push');
const { demoMark } = require('./demo');

const nowIso = () => new Date().toISOString();
const MAX_RAW_BYTES = 15 * 1024 * 1024;
const MAX_ITEMS = 50;
const MAX_HOTSPOTS = 60;
// סדרות הצילום (פרק 15.3) ושמות השדות (פרק 20.2: frames.side[], frames.seat[], frames.top[])
const ANGLES = { side: 36, seat: 12, top: 2 };
// 3 גדלים (פרק 15.3: "נייד, מחשב, תמונה ראשונה קטנה"). הצלע הארוכה בפיקסלים – הנחה. לא מגדילים תמונה קטנה.
const FRAME_SIZES = { small: 320, medium: 640, large: 1280 };
// חיתוך סביב המרכז ליחס קבוע 4:3 לרוחב (הנחה), כדי שכל הסדרה באותו מרכז ובאותה מסגרת
const ASPECT_W = 4; const ASPECT_H = 3;
// האחדת בהירות: הממוצע של הצילום מוזז אל TARGET_MEAN, בטווח מוגבל (לא "מתקנים" צילום חשוך מדי לגמרי)
const TARGET_MEAN = 128; const MIN_GAIN = 0.75; const MAX_GAIN = 1.33;
// ברירות מחדל להשראה (פרק 20.2: placeSetting ו-staging כמו ב-table_designs). הנחה – האפיון לא קובע את הערכים.
const PLACE_SETTING_VALUES = {
  glassPosition: ['right_above_knife', 'center', 'left'],
  napkinPosition: ['on_plate', 'left', 'in_glass', 'under_cutlery'],
  napkinFold: ['flat_rect', 'triangle', 'fan', 'cutlery_pocket', 'roll_ring'],
};
const DEFAULT_PLACE_SETTING = { glassPosition: 'right_above_knife', napkinPosition: 'on_plate', napkinFold: 'flat_rect' };
const STAGING_KINDS = ['drinks', 'rolls', 'salads'];
const DEFAULT_STAGING = { drinks: true, rolls: true, salads: true };
// השראה רגילה (לא שולחן חג) מוצגת מרגע הפרסום, בלי תאריך סיום (כמו בנתוני הדמו של 3.1)
const FOREVER = new Date('2099-12-31T23:59:59Z');
const RECOGNITION_OFF_MESSAGE = 'הזיהוי האוטומטי כבוי – סמנו ידנית';
const RAW_RE = /^inspiration_frames_raw\/([A-Za-z0-9_-]{1,100})\/([A-Za-z0-9_.-]{1,120})$/;

const fail = (msg, reason, extra) => new HttpsError('failed-precondition', msg, Object.assign({ reason }, extra));
const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : (t instanceof Date ? t.getTime() : NaN));

// ---------------------------------------------------------------------------------------------
// עזרים טהורים (בלי מסד) – נבדקים בבדיקות יחידה
// ---------------------------------------------------------------------------------------------
function framePaths(inspirationId, angle, index) {
  const b = `inspirations/${inspirationId}/frames/${angle}/${String(index + 1).padStart(2, '0')}`;
  return { small: `${b}_small.webp`, medium: `${b}.webp`, large: `${b}_large.webp` };
}

// מסגרת החיתוך: הגדולה ביותר ביחס 4:3 שנכנסת בתמונה, במרכז
function centerCrop(width, height) {
  let w = width; let h = Math.round((width * ASPECT_H) / ASPECT_W);
  if (h > height) { h = height; w = Math.round((height * ASPECT_W) / ASPECT_H); }
  w = Math.min(w, width); h = Math.min(h, height);
  return { left: Math.floor((width - w) / 2), top: Math.floor((height - h) / 2), width: w, height: h };
}
function brightnessGain(mean) {
  if (!(mean > 0)) return 1;
  return Math.min(MAX_GAIN, Math.max(MIN_GAIN, TARGET_MEAN / mean));
}

// עיבוד צילום אחד ← { small, medium, large } (Buffer של WebP). בודק את התוכן לפני כל דבר.
async function makeFrameSizes(buf) {
  await P.checkImage(buf); // HEIC, קובץ שאינו תמונה, תמונה פגומה וגדולה מדי – PhotoError עם הודעה בעברית
  const sharp = require('sharp');
  // rotate() מיישר לפי כיוון הצילום. raw = פיקסלים בלבד, בלי שום מידע נסתר.
  const { data, info } = await sharp(buf).rotate().removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const raw = { raw: { width: info.width, height: info.height, channels: info.channels } };
  const box = centerCrop(info.width, info.height);
  const st = await sharp(data, raw).extract(box).stats();
  const rgb = st.channels.slice(0, 3);
  const gain = brightnessGain(rgb.reduce((s, c) => s + c.mean, 0) / rgb.length);
  const out = {};
  for (const [name, side] of Object.entries(FRAME_SIZES)) {
    out[name] = await sharp(data, raw).extract(box).modulate({ brightness: gain })
      .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 }).toBuffer();
  }
  return { sizes: out, crop: box, gain };
}

// ספק הזיהוי. null = מותר; אחרת { code, message, reason }.
function recognitionState(env) {
  const e = env || process.env;
  const provider = e.RECOGNITION_PROVIDER || 'none';
  const project = e.GCLOUD_PROJECT || e.GOOGLE_CLOUD_PROJECT || '';
  if (provider === 'none') return { provider, enabled: false };
  if (provider === 'mock') {
    if (e.SITE_ENV === 'prod' || project === 'largpeami') return { provider, enabled: false, error: { code: 'failed-precondition', message: 'זיהוי בדמה אסור בפרויקט האמיתי', reason: 'mock-not-allowed-here' } };
    if (!(e.FUNCTIONS_EMULATOR === 'true' || /^demo-/.test(project) || project === 'largpeami-test-f4691')) {
      return { provider, enabled: false, error: { code: 'failed-precondition', message: 'זיהוי בדמה מותר רק באמולטור או בפרויקט הבדיקה', reason: 'mock-not-allowed-here' } };
    }
    return { provider, enabled: true };
  }
  // מקום שמור לספק אמיתי (Gemini דרך Vertex AI) – לא נבנה בשלב הזה
  return { provider, enabled: false, error: { code: 'failed-precondition', message: 'ספק לא מחובר', reason: 'provider-not-connected' } };
}

// ---------------------------------------------------------------------------------------------
// בדיקת קלט
// ---------------------------------------------------------------------------------------------
function parseDate(v, label) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(v)) {
    throw new C.FieldError(`${label}: תאריך לא תקין (למשל 2026-12-01)`);
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw new C.FieldError(`${label}: תאריך לא תקין`);
  return d;
}
function cleanItems(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > MAX_ITEMS) throw new C.FieldError(`פריטים: רשימה של 1 עד ${MAX_ITEMS}`);
  const seen = new Set();
  return v.map((it, i) => {
    const L = `פריט ${i + 1}`;
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw new C.FieldError(`${L}: לא תקין`);
    for (const k of Object.keys(it)) if (!['productId', 'variantId'].includes(k)) throw new C.FieldError(`${L}: שדה לא מוכר ${String(k).slice(0, 40)}`);
    if (typeof it.productId !== 'string' || !C.ID_RE.test(it.productId)) throw new C.FieldError(`${L}: מזהה מוצר לא תקין`);
    if (it.variantId != null && (typeof it.variantId !== 'string' || !C.ID_RE.test(it.variantId))) throw new C.FieldError(`${L}: מזהה צבע לא תקין`);
    const key = it.productId + '/' + (it.variantId || '');
    if (seen.has(key)) throw new C.FieldError(`${L}: המוצר כבר ברשימה`);
    seen.add(key);
    return { productId: it.productId, variantId: it.variantId == null ? null : it.variantId };
  });
}
function cleanEnumObject(v, allowed, label) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new C.FieldError(`${label}: לא תקין`);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (!allowed[k]) throw new C.FieldError(`${label}: שדה לא מוכר ${String(k).slice(0, 40)}`);
    if (!allowed[k].includes(x)) throw new C.FieldError(`${label}.${k}: ערך לא מוכר`);
    out[k] = x;
  }
  return out;
}
function cleanStaging(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new C.FieldError('השלמה להמחשה: לא תקין');
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (!STAGING_KINDS.includes(k)) throw new C.FieldError(`השלמה להמחשה: שדה לא מוכר ${String(k).slice(0, 40)}`);
    out[k] = C.bool(x, 'השלמה להמחשה – ' + k);
  }
  return out;
}
// המקום של נקודה ברשימת הפריטים: אותו מוצר, ואותו צבע אם לשניהם יש צבע. -1 אם לא נמצא
function itemIndexOf(items, productId, variantId) {
  return items.findIndex((x) => x && x.productId === productId && (variantId == null || x.variantId == null || x.variantId === variantId));
}
const sameItems = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
function audit(db, tx, uid, action, target, before, after) {
  tx.set(db.collection('audit_log').doc(), { actorUid: uid, action, target, before: before == null ? null : before, after: after == null ? null : after, at: nowIso() });
}

// =============================================================================================
// saveInspiration – מנהל בלבד.
// קלט: { inspirationId?, name, eventTypeId, items: [{ productId, variantId? }], baseGuests?, isHoliday?, showFrom?, showUntil?,
//        placeSetting?, staging?, isDemo? }
//   שולחן חג (isHoliday): showFrom ו-showUntil חובה. השראה רגילה: מוצגת מהפרסום ועד 2099 (אפשר לשלוח תאריכים).
//   השראה חדשה נשמרת כטיוטה (active: false). שינוי ב-items של השראה מפורסמת מחזיר אותה לטיוטה (פרסום מחדש = בדיקה מחדש).
//   isDemo: מה שנשלח. בלי ערך – בהשראה חדשה כמו בכל השרת (demoMark: דמו כל עוד האתר לא "live"), ובעריכה – לא משתנה.
// פלט: { inspirationId, created, active }
// =============================================================================================
const SAVE_FIELDS = ['inspirationId', 'name', 'eventTypeId', 'items', 'baseGuests', 'isHoliday', 'showFrom', 'showUntil', 'placeSetting', 'staging', 'isDemo'];
async function saveInspiration(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  const errors = [];
  for (const k of Object.keys(input)) if (!SAVE_FIELDS.includes(k)) errors.push(`שדה לא מוכר: ${String(k).slice(0, 40)}`);
  const out = {};
  const tryField = (fn) => { try { fn(); } catch (e) { if (e instanceof C.FieldError || e instanceof HttpsError) errors.push(e.message); else throw e; } };
  tryField(() => { out.name = C.str(input.name, 'שם ההשראה', { required: true, max: 120 }); });
  tryField(() => { out.eventTypeId = U.id(input.eventTypeId, 'סוג אירוע'); });
  tryField(() => { out.items = cleanItems(input.items); });
  tryField(() => { out.baseGuests = C.int(input.baseGuests == null ? 10 : input.baseGuests, 'מספר מקומות בצילום', 1, 1000); });
  tryField(() => { out.isHoliday = input.isHoliday == null ? false : C.bool(input.isHoliday, 'שולחן חג'); });
  tryField(() => {
    const from = input.showFrom == null ? null : parseDate(input.showFrom, 'מוצג מתאריך');
    const until = input.showUntil == null ? null : parseDate(input.showUntil, 'מוצג עד תאריך');
    if (out.isHoliday && (!from || !until)) throw new C.FieldError('שולחן חג: צריך תאריך התחלה ותאריך סיום');
    if (from && until && from.getTime() >= until.getTime()) throw new C.FieldError('תאריך הסיום צריך להיות אחרי תאריך ההתחלה');
    out.showFrom = from; out.showUntil = until;
  });
  tryField(() => { out.placeSetting = input.placeSetting == null ? null : Object.assign({}, DEFAULT_PLACE_SETTING, cleanEnumObject(input.placeSetting, PLACE_SETTING_VALUES, 'סידור מקום')); });
  tryField(() => { out.staging = input.staging == null ? null : Object.assign({}, DEFAULT_STAGING, cleanStaging(input.staging)); });
  tryField(() => { out.isDemo = input.isDemo == null ? null : C.bool(input.isDemo, 'דמו'); });
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });

  const db = getFirestore();
  const ref = input.inspirationId == null ? db.collection('inspirations').doc() : db.doc('inspirations/' + U.id(input.inspirationId, 'השראה'));
  return db.runTransaction(async (tx) => {
    const [cur, et] = await Promise.all([tx.get(ref), tx.get(db.doc('event_types/' + out.eventTypeId))]);
    if (input.inspirationId != null && !cur.exists) throw new HttpsError('not-found', 'ההשראה לא קיימת', { reason: 'no-inspiration' });
    if (!et.exists) throw U.bad('סוג האירוע לא קיים', 'no-event-type');
    const old = cur.exists ? cur.data() : null;
    const mark = old ? {} : await demoMark(db, tx);
    const doc = {
      name: out.name, eventTypeId: out.eventTypeId, items: out.items, baseGuests: out.baseGuests, isHoliday: out.isHoliday,
      showFrom: out.showFrom || (old && old.showFrom) || new Date(), showUntil: out.showUntil || (old && !old.isHoliday && old.showUntil) || FOREVER,
      placeSetting: out.placeSetting || (old && old.placeSetting) || DEFAULT_PLACE_SETTING,
      staging: out.staging || (old && old.staging) || DEFAULT_STAGING,
    };
    if (!out.isHoliday && out.showUntil == null && old && old.isHoliday) doc.showUntil = FOREVER;
    if (out.isDemo != null) doc.isDemo = out.isDemo; else if (!old) Object.assign(doc, mark.isDemo ? { isDemo: true } : { isDemo: false });
    if (!old) Object.assign(doc, { active: false, hidden: false, createdBy: who.uid, frames: { side: [], seat: [], top: [] }, hotspots: { side: [], seat: [], top: [] } });
    // השראה מפורסמת שהפריטים שלה השתנו – חוזרת לטיוטה. נקודות על מוצר שיצא מהרשימה נמחקות.
    let unpublished = false;
    if (old && !sameItems(old.items, out.items)) {
      if (old.active === true) { doc.active = false; unpublished = true; }
      // סבב 2: המספר על הצילום = המקום ברשימה החדשה. נקודה שהפריט שלה יצא מהרשימה – נמחקת
      const hs = old.hotspots || {};
      doc.hotspots = Object.fromEntries(Object.keys(ANGLES).map((a) => [a, (Array.isArray(hs[a]) ? hs[a] : []).map((h) => {
        const n = h ? itemIndexOf(out.items, h.productId, h.variantId) : -1;
        return n < 0 ? null : Object.assign({}, h, { number: n + 1 });
      }).filter(Boolean)]));
    }
    tx.set(ref, doc, { merge: true });
    audit(db, tx, who.uid, old ? 'inspiration_update' : 'inspiration_create', relPath(ref), old ? { items: old.items || null, active: old.active === true } : null, { items: doc.items, active: doc.active != null ? doc.active : old.active === true });
    return { inspirationId: ref.id, created: !old, active: doc.active != null ? doc.active : old.active === true, unpublished };
  });
}

// =============================================================================================
// processInspirationFrames – מנהל בלבד. צילום אחד בכל קריאה.
// קלט: { inspirationId, rawPath: 'inspiration_frames_raw/{inspirationId}/{קובץ}', angle: 'side' | 'seat' | 'top', index (0..) }
// פלט: { inspirationId, angle, index, paths: { small, medium, large }, width, height }
// ההשראה שומרת ב-frames.{angle}[index] את הנתיב של הגודל הבינוני. הקטן והגדול – אותו שם עם _small / _large.
// =============================================================================================
async function processInspirationFrames(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['inspirationId', 'rawPath', 'angle', 'index'].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const inspirationId = U.id(input.inspirationId, 'השראה');
  const m = typeof input.rawPath === 'string' ? RAW_RE.exec(input.rawPath) : null;
  if (!m || m[1] !== inspirationId || m[2].includes('..')) throw U.bad('נתיב הצילום לא תקין (צריך להיות inspiration_frames_raw/<מזהה ההשראה>/<קובץ>)', 'bad-raw-path');
  if (!Object.prototype.hasOwnProperty.call(ANGLES, input.angle)) throw U.bad('זווית: side, seat או top', 'bad-angle');
  const angle = input.angle;
  let index;
  try { index = C.int(input.index, 'מספר הצילום', 0, ANGLES[angle] - 1); } catch (e) { throw U.bad(e.message, 'bad-index'); }

  const db = getFirestore();
  const iref = db.doc('inspirations/' + inspirationId);
  if (!(await iref.get()).exists) throw new HttpsError('not-found', 'ההשראה לא קיימת', { reason: 'no-inspiration' });
  const file = bucket.file(input.rawPath);
  const [exists] = await file.exists();
  if (!exists) throw new HttpsError('not-found', 'הצילום לא נמצא בשרת. העלו אותו קודם', { reason: 'no-raw-file' });
  const [meta] = await file.getMetadata();
  if (Number(meta.size) > MAX_RAW_BYTES) throw U.bad('הצילום גדול מ-15MB. צלמו באיכות נמוכה יותר ונסו שוב', 'raw-too-big');
  const [buf] = await file.download();
  if (buf.length > MAX_RAW_BYTES) throw U.bad('הצילום גדול מ-15MB. צלמו באיכות נמוכה יותר ונסו שוב', 'raw-too-big');

  let made;
  try { made = await makeFrameSizes(buf); } catch (e) { if (e instanceof P.PhotoError) throw U.bad(e.message, 'bad-image'); throw e; }
  const paths = framePaths(inspirationId, angle, index);
  for (const [name, b] of Object.entries(made.sizes)) {
    await bucket.file(paths[name]).save(b, { contentType: 'image/webp', resumable: false, metadata: { cacheControl: 'public, max-age=86400' } });
  }
  // קוראים מחדש בתוך טרנזקציה לפני הכתיבה (ייתכן שצילום אחר של אותה סדרה נשמר בינתיים)
  await db.runTransaction(async (tx) => {
    const s = await tx.get(iref);
    if (!s.exists) throw new HttpsError('not-found', 'ההשראה לא קיימת', { reason: 'no-inspiration' });
    const arr = Array.isArray(s.get('frames.' + angle)) ? s.get('frames.' + angle).slice() : [];
    while (arr.length < index) arr.push(null);
    arr[index] = paths.medium;
    tx.update(iref, { ['frames.' + angle]: arr });
  });
  const sharp = require('sharp');
  const lm = await sharp(made.sizes.large).metadata();
  return { inspirationId, angle, index, paths, width: lm.width, height: lm.height, by: who.uid };
}

// =============================================================================================
// setInspirationHotspots – מנהל בלבד (ב2). הסימון של צילום מפתח אחד (הצילום הראשון בכל סדרה).
// קלט: { inspirationId, angle, hotspots: [{ productId, variantId?, x, y, approved }], recognitionJobId? }
//   x, y – מיקום על הצילום, בין 0 ל-1. productId חייב להיות פריט בהשראה (המספר על הצילום = המספר ברשימה).
//   רק נקודה עם approved === true נשמרת. נקודה אחרת לא נכנסת למסמך הקריא (נספרת ב-skipped).
//   recognitionJobId – הצעת זיהוי שהמנהל עבר עליה: מסומנת approved ו-reviewedBy.
// פלט: { saved, skipped }
// =============================================================================================
async function setInspirationHotspots(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['inspirationId', 'angle', 'hotspots', 'recognitionJobId'].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const inspirationId = U.id(input.inspirationId, 'השראה');
  if (!Object.prototype.hasOwnProperty.call(ANGLES, input.angle)) throw U.bad('זווית: side, seat או top', 'bad-angle');
  const angle = input.angle;
  if (!Array.isArray(input.hotspots) || input.hotspots.length > MAX_HOTSPOTS) throw U.bad(`נקודות: רשימה של עד ${MAX_HOTSPOTS}`, 'bad-hotspots');
  const jobId = input.recognitionJobId == null ? null : U.id(input.recognitionJobId, 'עבודת זיהוי');
  const errors = [];
  const clean = [];
  let skipped = 0;
  input.hotspots.forEach((h, i) => {
    const L = `נקודה ${i + 1}`;
    if (!h || typeof h !== 'object' || Array.isArray(h)) { errors.push(`${L}: לא תקינה`); return; }
    for (const k of Object.keys(h)) if (!['productId', 'variantId', 'x', 'y', 'approved'].includes(k)) errors.push(`${L}: שדה לא מוכר ${String(k).slice(0, 40)}`);
    if (h.approved !== true) { skipped++; return; }
    if (typeof h.productId !== 'string' || !C.ID_RE.test(h.productId)) errors.push(`${L}: מזהה מוצר לא תקין`);
    if (h.variantId != null && (typeof h.variantId !== 'string' || !C.ID_RE.test(h.variantId))) errors.push(`${L}: מזהה צבע לא תקין`);
    for (const c of ['x', 'y']) if (typeof h[c] !== 'number' || !Number.isFinite(h[c]) || h[c] < 0 || h[c] > 1) errors.push(`${L}: ${c} צריך להיות בין 0 ל-1`);
    clean.push({ productId: h.productId, variantId: h.variantId == null ? null : h.variantId, x: h.x, y: h.y });
  });
  if (errors.length) throw U.bad(errors.join(' | '), 'invalid-fields', { errors });

  const db = getFirestore();
  const iref = db.doc('inspirations/' + inspirationId);
  const jref = jobId ? db.doc('recognition_jobs/' + jobId) : null;
  return db.runTransaction(async (tx) => {
    const [s, j] = await Promise.all([tx.get(iref), jref ? tx.get(jref) : Promise.resolve(null)]);
    if (!s.exists) throw new HttpsError('not-found', 'ההשראה לא קיימת', { reason: 'no-inspiration' });
    if (jref && (!j.exists || j.get('inspirationId') !== inspirationId)) throw new HttpsError('not-found', 'עבודת הזיהוי לא נמצאה בהשראה הזו', { reason: 'no-recognition-job' });
    const items = Array.isArray(s.get('items')) ? s.get('items') : [];
    const at = nowIso();
    const bad = [];
    const saved = clean.map((h, i) => {
      const n = itemIndexOf(items, h.productId, h.variantId);
      if (n < 0) bad.push(`נקודה ${i + 1}: המוצר לא ברשימת הפריטים של ההשראה`);
      return { productId: h.productId, variantId: h.variantId || (n >= 0 ? items[n].variantId || null : null), x: h.x, y: h.y, number: n + 1, approvedBy: who.uid, approvedAt: at };
    });
    if (bad.length) throw U.bad(bad.join(' | '), 'hotspot-not-in-items', { errors: bad });
    tx.update(iref, { ['hotspots.' + angle]: saved });
    if (jref) tx.update(jref, { status: 'approved', reviewedBy: who.uid, reviewedAt: at });
    audit(db, tx, who.uid, 'inspiration_hotspots', relPath(iref), null, { angle, count: saved.length });
    return { saved: saved.length, skipped };
  });
}

// =============================================================================================
// recognizeTableProducts – מנהל בלבד. הצעה בלבד: נשמרת ב-recognition_jobs (status: pending_review), ולא בהשראה.
// קלט: { inspirationId, angle }  ← הצילום הראשון של הסדרה (frames.{angle}[0]).
// RECOGNITION_PROVIDER=none (ברירת מחדל): { enabled: false, message } – בלי שום פנייה החוצה ובלי כתיבה.
// mock: פנייה אחת לשרת דמה מקומי בלבד (כתובת 127.0.0.1 / localhost). מסרב בפרויקט largpeami.
// opts (לבדיקות ולאינדקס): { base, key, env }
// =============================================================================================
async function recognizeTableProducts(request, bucket, opts) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['inspirationId', 'angle'].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const inspirationId = U.id(input.inspirationId, 'השראה');
  if (!Object.prototype.hasOwnProperty.call(ANGLES, input.angle)) throw U.bad('זווית: side, seat או top', 'bad-angle');
  const o = opts || {};
  const st = recognitionState(o.env);
  if (st.error) throw new HttpsError(st.error.code, st.error.message, { reason: st.error.reason });
  if (!st.enabled) return { enabled: false, provider: st.provider, message: RECOGNITION_OFF_MESSAGE };

  const base = String(o.base || '').replace(/\/+$/, '');
  if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) throw new HttpsError('failed-precondition', 'זיהוי בדמה פונה רק לשרת דמה מקומי', { reason: 'mock-base-not-local' });
  const db = getFirestore();
  const s = await db.doc('inspirations/' + inspirationId).get();
  if (!s.exists) throw new HttpsError('not-found', 'ההשראה לא קיימת', { reason: 'no-inspiration' });
  const framePath = (s.get('frames.' + input.angle) || [])[0];
  if (typeof framePath !== 'string') throw fail('אין עדיין צילום בסדרה הזו. עבדו קודם את הצילום הראשון', 'no-frame');
  const items = (Array.isArray(s.get('items')) ? s.get('items') : []).filter((x) => x && typeof x.productId === 'string');
  const [img] = await bucket.file(framePath).download();
  const body = {
    contents: [{ parts: [
      { text: 'בתמונה שולחן ערוך. סמנו כל מוצר: x, y (0 עד 1) ומזהה מוצר מתוך הרשימה. רשימה: ' + items.map((x) => x.productId).join(', ') },
      { inline_data: { mime_type: 'image/webp', data: img.toString('base64') } },
    ] }],
    generationConfig: { responseMimeType: 'application/json' },
  };
  const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 30000);
  let text = '';
  try {
    const r = await fetch(`${base}/v1beta/models/gemini-2.5-flash:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': o.key || 'mock' }, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) throw new Error('status ' + r.status);
    const j = await r.json();
    text = (((j.candidates || [])[0] || {}).content || {}).parts ? j.candidates[0].content.parts.map((p) => p.text || '').join('') : '';
  } catch (e) {
    throw new HttpsError('unavailable', 'הזיהוי לא הצליח. אפשר לסמן ידנית', { reason: 'recognition-failed' });
  } finally { clearTimeout(tm); }
  await db.doc('ai_usage/recognition_' + nowIso().slice(0, 7)).set({ kind: 'recognition', recognitionCalls: FieldValue.increment(1), updatedAt: nowIso() }, { merge: true });
  let parsed = null;
  try { parsed = JSON.parse(text); } catch (e) { parsed = null; }
  const known = new Set(items.map((x) => x.productId));
  const detections = (parsed && Array.isArray(parsed.detections) ? parsed.detections : []).slice(0, MAX_HOTSPOTS).map((d) => ({
    x: Number.isFinite(d && d.x) ? Math.min(1, Math.max(0, d.x)) : null,
    y: Number.isFinite(d && d.y) ? Math.min(1, Math.max(0, d.y)) : null,
    label: d && typeof d.label === 'string' ? C.cleanText(d.label).slice(0, 60) : '',
    suggestions: (d && Array.isArray(d.productIds) ? d.productIds : []).filter((p) => typeof p === 'string' && known.has(p)).slice(0, 3),
  })).filter((d) => d.x != null && d.y != null);
  const ref = db.collection('recognition_jobs').doc();
  await ref.set(Object.assign({
    inspirationId, framePath, angle: input.angle, detections, status: 'pending_review', reviewedBy: null, provider: st.provider,
    createdBy: who.uid, createdAt: nowIso(),
  }, await demoMark(db)));
  return { enabled: true, provider: st.provider, recognitionJobId: ref.id, detections };
}

// =============================================================================================
// בדיקת הפריטים של השראה. מחזיר { blocking: [...], soldOut: [...] }. blocking – מוצר חסר / לא פעיל / צבע חסר.
// =============================================================================================
async function checkItems(db, tx, items) {
  const get = (refs) => (tx ? tx.getAll(...refs) : db.getAll(...refs));
  const list = Array.isArray(items) ? items.filter((x) => x && typeof x.productId === 'string' && C.ID_RE.test(x.productId)) : [];
  if (!list.length) return { blocking: [{ index: 0, productId: null, variantId: null, name: null, reason: 'no-items' }], soldOut: [] };
  const prods = await get(list.map((x) => db.doc('products/' + x.productId)));
  const withV = list.map((x, i) => [x, i]).filter(([x]) => typeof x.variantId === 'string' && C.ID_RE.test(x.variantId));
  const vars = withV.length ? await get(withV.map(([x]) => db.doc(`products/${x.productId}/product_variants/${x.variantId}`))) : [];
  const vOf = new Map(withV.map(([, i], k) => [i, vars[k]]));
  const blocking = []; const soldOut = [];
  list.forEach((x, i) => {
    const p = prods[i];
    const row = { index: i + 1, productId: x.productId, variantId: x.variantId || null, name: p.exists ? p.get('name') || null : null };
    if (!p.exists) blocking.push(Object.assign(row, { reason: 'missing' }));
    else if (p.get('active') !== true) blocking.push(Object.assign(row, { reason: 'inactive' }));
    else if (vOf.has(i) && !vOf.get(i).exists) blocking.push(Object.assign(row, { reason: 'variant-missing' }));
    else if ((vOf.has(i) && vOf.get(i).get('soldOut') === true) || (!vOf.has(i) && p.get('soldOutAll') === true)) soldOut.push(Object.assign(row, { reason: 'sold-out' }));
  });
  return { blocking, soldOut };
}
const REASON_TEXT = { missing: 'המוצר לא קיים', inactive: 'המוצר לא פעיל', 'variant-missing': 'הצבע לא קיים', 'no-items': 'אין פריטים בהשראה' };

// =============================================================================================
// publishInspiration – מנהל בלבד. קלט: { inspirationId, publish?: true | false }.
// פרסום: כל פריט – מוצר פעיל (פרק 4.2). אחרת failed-precondition עם רשימת הפריטים (details.items).
//        צריך לפחות צילום אחד בסדרה "מהצד" (הנחה – בלי צילום אין מה להציג).
//        פריט שאזל לא חוסם (ב5): הוא מוחזר ב-soldOut, ובאתר מוצעות לו חלופות (buildTableSet).
// publish: false – הורדה מהאתר (active: false).
// =============================================================================================
async function publishInspiration(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['inspirationId', 'publish'].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const inspirationId = U.id(input.inspirationId, 'השראה');
  const publish = input.publish == null ? true : input.publish;
  if (typeof publish !== 'boolean') throw U.bad('publish: כן או לא', 'invalid-fields');
  const db = getFirestore();
  const iref = db.doc('inspirations/' + inspirationId);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(iref);
    if (!s.exists) throw new HttpsError('not-found', 'ההשראה לא קיימת', { reason: 'no-inspiration' });
    const at = nowIso();
    if (!publish) {
      tx.update(iref, { active: false });
      audit(db, tx, who.uid, 'inspiration_unpublish', relPath(iref), { active: s.get('active') === true }, { active: false });
      return { inspirationId, active: false, soldOut: [] };
    }
    const { blocking, soldOut } = await checkItems(db, tx, s.get('items'));
    if (blocking.length) {
      const lines = blocking.map((b) => (b.productId ? `${b.index}. ${b.name || b.productId} – ${REASON_TEXT[b.reason]}` : REASON_TEXT[b.reason]));
      throw fail(`אי אפשר לפרסם: ${blocking.length} פריטים לא תקינים. ${lines.join('; ')}`, 'inactive-items', { items: blocking });
    }
    const side = s.get('frames.side');
    if (!Array.isArray(side) || !side.some((x) => typeof x === 'string')) throw fail('אי אפשר לפרסם: אין עדיין צילום בסדרה "מהצד"', 'no-frames');
    tx.update(iref, { active: true, hidden: false, publishedAt: at, publishedBy: who.uid });
    audit(db, tx, who.uid, 'inspiration_publish', relPath(iref), { active: s.get('active') === true, hidden: s.get('hidden') === true }, { active: true, hidden: false });
    return { inspirationId, active: true, soldOut };
  });
}

// =============================================================================================
// התראה למנהל (notifications, to: 'manager', channel: 'site') + Push ביומן (PUSH_PROVIDER=log), כמו התראות התפעול של 2.5.
// docId קבוע – לא נוצרת התראה כפולה לאותו אירוע.
// =============================================================================================
async function notifyManager(db, docId, kind, title, body, extra, isDemo) {
  const ref = db.doc('notifications/' + docId);
  try {
    await ref.create(Object.assign({
      channel: 'site', kind, essential: false, to: 'manager', customerUid: null, orderId: null, state: 'site_only',
      sendAfter: null, attempts: 0, createdAt: nowIso(), title, body,
    }, extra, isDemo ? { isDemo: true } : {}));
  } catch (e) {
    if (e && (e.code === 6 || /already exists/i.test(String(e.message)))) return false;
    throw e;
  }
  const r = await Push.sendPush({ audience: 'manager', kind, title, body, isDemo }, { db }).catch(() => ({ sent: false }));
  await ref.update({ pushState: r.sent ? 'sent' : 'off', pushAt: nowIso() }).catch(() => {});
  return true;
}

// =============================================================================================
// recheckProduct(db, productId) – נקרא אחרי saveProduct ו-setVariantSoldOut (lib/catalogApi.js, בלוק 3.2).
// לכל השראה מפורסמת (active == true) שהמוצר בה:
//   מוצר לא פעיל / לא קיים ← ההשראה מוסתרת (active: false, hidden: true) והמנהל מקבל התראה.
//   מוצר (או צבע בהשראה) שאזל ← ההשראה נשארת, והמנהל מקבל התראה (פעם ביום לכל השראה ומוצר).
// לפני ההסתרה – קוראים מחדש בטרנזקציה את ההשראה ואת המוצר ("המצב לא השתנה בזמן ההמתנה").
// פלט: { checked, hidden: [ids], soldOutNotified: [ids] }
// =============================================================================================
const RECHECK_LIMIT = 500; // השראות מפורסמות שנבדקות (הנחה: יש עשרות, לא אלפים)
const activeInspirations = async (db) => (await db.collection('inspirations').where('active', '==', true).limit(RECHECK_LIMIT).get()).docs;
// activeDocs (לא חובה) – רשימת ההשראות המפורסמות שכבר נקראה (recheckProducts קורא אותה פעם אחת לכל המוצרים)
async function recheckProduct(db, productId, activeDocs) {
  const out = { checked: 0, hidden: [], soldOutNotified: [] };
  if (typeof productId !== 'string' || !C.ID_RE.test(productId)) return out;
  const docs = activeDocs || await activeInspirations(db);
  const mine = docs.filter((d) => (Array.isArray(d.get('items')) ? d.get('items') : []).some((x) => x && x.productId === productId));
  out.checked = mine.length;
  if (!mine.length) return out;
  const pref = db.doc('products/' + productId);
  for (const d of mine) {
    const r = await db.runTransaction(async (tx) => {
      const [s, p] = await Promise.all([tx.get(d.ref), tx.get(pref)]);
      if (!s.exists || s.get('active') !== true) return null;
      const items = (Array.isArray(s.get('items')) ? s.get('items') : []).filter((x) => x && x.productId === productId);
      if (!items.length) return null;
      if (!p.exists || p.get('active') !== true) {
        const at = nowIso();
        tx.update(d.ref, { active: false, hidden: true, hiddenAt: at });
        tx.set(db.collection('audit_log').doc(), { actorUid: 'system', action: 'inspiration_auto_hide', target: relPath(d.ref), before: { active: true }, after: { active: false, hidden: true, productId }, at });
        return { kind: 'hidden', name: s.get('name') || '', at, isDemo: s.get('isDemo') === true };
      }
      const vIds = items.map((x) => x.variantId).filter((v) => typeof v === 'string' && C.ID_RE.test(v));
      const vs = vIds.length ? await tx.getAll(...vIds.map((v) => db.doc(`products/${productId}/product_variants/${v}`))) : [];
      const sold = vs.some((v) => v.exists && v.get('soldOut') === true) || (items.some((x) => !x.variantId) && p.get('soldOutAll') === true);
      return sold ? { kind: 'sold_out', name: s.get('name') || '', isDemo: s.get('isDemo') === true } : null;
    });
    if (!r) continue;
    if (r.kind === 'hidden') {
      out.hidden.push(d.id);
      await notifyManager(db, `insp_hidden_${d.id}_${Date.parse(r.at)}`, 'inspiration_hidden', 'השראה הוסתרה מהאתר',
        `ההשראה "${r.name}" הוסתרה: מוצר בה לא פעיל. תקנו אותה ופרסמו מחדש`, { inspirationId: d.id, productId }, r.isDemo);
    } else {
      const day = nowIso().slice(0, 10);
      if (await notifyManager(db, `insp_soldout_${d.id}_${productId}_${day}`, 'inspiration_item_sold_out', 'מוצר בהשראה אזל',
        `מוצר בהשראה "${r.name}" אזל. ההשראה עדיין מוצגת, ומוצעות בה חלופות`, { inspirationId: d.id, productId }, r.isDemo)) out.soldOutNotified.push(d.id);
    }
  }
  return out;
}

// =============================================================================================
// סבב 2: בדיקה חוזרת לכמה מוצרים (ייבוא), עטיפה שלא בולעת שגיאות, וסריקה יומית כגיבוי.
// =============================================================================================
// recheckProducts – קורא את ההשראות המפורסמות פעם אחת, ובודק רק מוצרים שמופיעים באחת מהן
async function recheckProducts(db, productIds) {
  const ids = [...new Set((productIds || []).filter((x) => typeof x === 'string' && C.ID_RE.test(x)))];
  const out = { products: 0, hidden: [], soldOutNotified: [] };
  if (!ids.length) return out;
  const docs = await activeInspirations(db);
  const used = new Set(docs.flatMap((d) => (Array.isArray(d.get('items')) ? d.get('items') : []).map((x) => x && x.productId)));
  for (const id of ids.filter((x) => used.has(x))) {
    const r = await recheckProduct(db, id, docs);
    out.products++; out.hidden.push(...r.hidden); out.soldOutNotified.push(...r.soldOutNotified);
  }
  return out;
}

// recheckSafe – לשמירות מוצר: כישלון לא מכשיל את השמירה, אבל נרשם ביומן השרת והמנהל מקבל התראה.
// impl – לבדיקות בלבד (כדי לדמות כישלון).
async function recheckSafe(db, productIds, source, impl) {
  try {
    return { ok: true, result: await (impl || recheckProducts)(db, productIds) };
  } catch (e) {
    console.error('inspirations recheck failed', source, productIds, e && e.message);
    const at = nowIso();
    await notifyManager(db, `insp_recheck_failed_${Date.parse(at)}_${Math.random().toString(36).slice(2, 8)}`, 'inspiration_recheck_failed',
      'בדיקת ההשראות נכשלה', 'אחרי שינוי מוצר לא הצלחנו לבדוק את ההשראות. הסריקה הלילית תנסה שוב. כדאי לבדוק את ההשראות המפורסמות',
      { source: String(source || ''), productIds: (productIds || []).slice(0, 50) }, false).catch((e2) => console.error('inspirations recheck alert failed', e2 && e2.message));
    return { ok: false, error: e && e.message };
  }
}

// sweepInspirations – כל ההשראות המפורסמות: מוצר לא פעיל או חסר ← הסתרה (דרך recheckProducts, שקורא מחדש בטרנזקציה)
async function sweepInspirations(db) {
  const docs = await activeInspirations(db);
  const ids = [...new Set(docs.flatMap((d) => (Array.isArray(d.get('items')) ? d.get('items') : []).map((x) => x && x.productId)).filter((x) => typeof x === 'string' && C.ID_RE.test(x)))];
  const bad = [];
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100);
    const snaps = await db.getAll(...part.map((x) => db.doc('products/' + x)));
    snaps.forEach((p, k) => { if (!p.exists || p.get('active') !== true) bad.push(part[k]); });
  }
  const r = bad.length ? await recheckProducts(db, bad) : { hidden: [] };
  return { inspirations: docs.length, products: ids.length, inactive: bad, hidden: r.hidden };
}

// dailySweep – נקרא מ-scheduledAlerts (כל 5 דקות, index.js בלוק 3.2). רץ רק בשעה 03 בישראל, כלומר עד 12 ריצות קטנות בלילה.
const SWEEP_HOUR_IL = 3;
const IL_HOUR_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' });
async function dailySweep(db, nowMs) {
  const t = Number.isFinite(nowMs) ? nowMs : Date.now();
  if (Number(IL_HOUR_FMT.format(new Date(t))) !== SWEEP_HOUR_IL) return { skipped: true };
  const r = await recheckSafe(db, [], 'daily-sweep', () => sweepInspirations(db));
  return Object.assign({ skipped: false }, r);
}

module.exports = {
  saveInspiration, processInspirationFrames, setInspirationHotspots, recognizeTableProducts, publishInspiration, recheckProduct,
  recheckProducts, recheckSafe, sweepInspirations, dailySweep, SWEEP_HOUR_IL,
  // לבדיקות היחידה ולשלבים אחרים
  makeFrameSizes, framePaths, centerCrop, brightnessGain, recognitionState, checkItems,
  ANGLES, FRAME_SIZES, MAX_RAW_BYTES, RECOGNITION_OFF_MESSAGE, DEFAULT_PLACE_SETTING, DEFAULT_STAGING,
};
