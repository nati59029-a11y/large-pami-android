'use strict';
// שלב 3.9: השלמה להמחשה (staging_items), בסיסי שולחן ריק (table_bases) ומנוע ההרכבה של "החלפת צורת השולחן".
// אפיון: פרקים 15.6 ו-15.7, 19 (יד). תוכנית שלבים 3–5: שלב 3.9, הנחה ב1, ו"סיכונים – טכני" (sharp לא מעוות פרספקטיבה).
//
//   saveStagingItem   – מנהל בלבד. פריט השלמה (בקבוק, לחמנייה, סלט): תמונה עם רקע שקוף, צבעים שמתאימים, כלים, איך מסדרים,
//                       ומאיפה התמונה. ברישיון (source = licensed) חובה licenseNote. הפריט הוא לא מוצר: אין מחיר, אין עגלה, אין ליקוט.
//   saveTableBase     – מנהל בלבד. צילום של שולחן ריק בצורה ובזווית אחת (5 צורות × 3 זוויות), עם מידות ו-4 נקודות פינה של השולחן.
//   composeTableScene – גולש, לקוח ועובד (לכן עם הגבלת קצב ותקרה כללית, lib/visitorLimit.js). מניח את גזירי המוצרים של השראה על
//                       צילום השולחן הריק בצורה שנבחרה, ואם נבחר – גם פריטי השלמה. רק הקטנה והזזה (בלי עיוות פרספקטיבה).
//                       הפלט נשמר במטמון לפי מפתח של הקלט: אותו קלט פעמיים = עיבוד אחד.
//
// כללי Storage: לא נוסף כלל. staging_items/ ו-table_bases/ כבר קיימים (כולם קוראים, רק השרת כותב). התוצאות המורכבות נשמרות
// ב-table_bases/_composed/ (באותו כלל), בשם שנגזר מתקציר של הקלט, ורק להשראה שמוצגת היום (ראו composeTableScene).
// פריט השלמה לא נכנס לשום חישוב מחיר, הזמנה או ליקוט: הקוד של tableSet.js, checkout.js ו-orderFlow.js לא קורא את staging_items בכלל.

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const C = require('./catalog');
const P = require('./photos');
const VL = require('./visitorLimit');
const { demoMark } = require('./demo');
const { inspirationShown } = require('./tableSet');

const nowIso = () => new Date().toISOString();
const bad = U.bad;

// ---- ערכים מותרים ----
// סוג הפריט ← המתג באתר (inspirations.staging.drinks|rolls|salads, שלב 3.2)
const KIND_TOGGLE = { drink_bottle: 'drinks', roll: 'rolls', salad: 'salads' };
const TOGGLE_KIND = { drinks: 'drink_bottle', rolls: 'roll', salads: 'salad' };
const PLACEMENTS = ['per_seat', 'per_table', 'in_vessel']; // לכל מקום / לכל שולחן / בתוך כלי
const VESSELS = ['plate', 'pickle_dish', 'oval', 'glass']; // צלחת, לפתנית, אובל, כוס
const SOURCES = ['own_photo', 'licensed'];
// ברירות מחדל לפי סוג (הנחה): לחמנייה על צלחת, סלט בלפתנית או באובל, בקבוק ליד הכוסות
const KIND_DEFAULTS = {
  drink_bottle: { fitsVessels: ['glass'], placement: 'per_table' },
  roll: { fitsVessels: ['plate'], placement: 'in_vessel' },
  salad: { fitsVessels: ['pickle_dish', 'oval'], placement: 'in_vessel' },
};
const SHAPES = ['rect', 'round', 'het3', 't', 'l']; // מלבני, עגול, ח', T, L (הכרעה 42)
const ANGLES = ['side', 'seat', 'top']; // מהצד, מגובה האורח, מלמעלה
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const STAGING_SIDE = 800;
const BASE_SIDE = 1600;
const OUT_MAX_WIDTH = 1280;
const CAPTION_HEIGHT = 56;
const CAPTION_REAL = 'הדמיה מצילומים אמיתיים';
const CAPTION_DEMO = 'תמונת דמה';
const MAX_ITEMS = 50;
const MAX_STAGING_DOCS = 100;
const ALGO_VERSION = 'v1';
const COMPOSED_DIR = 'table_bases/_composed';
const FONT_FILE = path.join(__dirname, '..', 'assets', 'fonts', 'Heebo-wght.ttf');

const stats = { renders: 0 }; // כמה פעמים באמת הורכבה תמונה (נבדק בבדיקות: אותו קלט פעמיים = פעם אחת)
const inflight = new Map(); // אותו מפתח שנמצא בעיבוד באותו מופע – ממתינים לאותה הרכבה

let sharpLib = null;
const sharp = (...a) => { if (!sharpLib) sharpLib = require('sharp'); return sharpLib(...a); };

// =============================================================================================
// עזרים
// =============================================================================================
function decodeImage(img, label) {
  if (!img || typeof img !== 'object' || Array.isArray(img) || typeof img.data !== 'string') throw bad(`${label}: תמונה לא תקינה`, 'bad-image');
  const data = img.data.replace(/^data:[^,]*,/, '');
  if (data.length > 7 * 1024 * 1024) throw bad(`${label}: התמונה גדולה מ-5MB`, 'image-too-big');
  const buf = Buffer.from(data, 'base64');
  if (buf.length > MAX_IMAGE_BYTES) throw bad(`${label}: התמונה גדולה מ-5MB`, 'image-too-big');
  return buf;
}
async function saveFile(bucket, buf, dest) {
  await bucket.file(dest).save(buf, { contentType: 'image/webp', resumable: false, metadata: { cacheControl: 'public, max-age=31536000' } });
  return dest;
}
function audit(db, tx, uid, action, target, before, after) {
  tx.set(db.collection('audit_log').doc(), { actorUid: uid, action, target, before: before == null ? null : before, after: after == null ? null : after, at: nowIso() });
}
function hexColors(v, label) {
  if (!Array.isArray(v) || v.length > 12) throw new C.FieldError(`${label}: רשימה של עד 12 צבעים`);
  const out = [];
  for (const x of v) {
    const h = typeof x === 'string' ? x.trim().toUpperCase() : '';
    if (!/^#[0-9A-F]{6}$/.test(h)) throw new C.FieldError(`${label}: קוד צבע צריך להיות בצורה #RRGGBB`);
    if (!out.includes(h)) out.push(h);
  }
  return out;
}
function enumList(v, allowed, label, max) {
  if (!Array.isArray(v) || v.length > max) throw new C.FieldError(`${label}: רשימה של עד ${max}`);
  const out = [];
  for (const x of v) {
    if (!allowed.includes(x)) throw new C.FieldError(`${label}: ערך לא מוכר`);
    if (!out.includes(x)) out.push(x);
  }
  return out;
}
const tryField = (errors, fn) => { try { fn(); } catch (e) { if (e instanceof C.FieldError || e instanceof HttpsError) errors.push(e.message); else throw e; } };

// =============================================================================================
// saveStagingItem – מנהל בלבד.
// קלט: { stagingId?, item: { kind, name, matchColors?, fitsVessels?, placement?, source?, licenseNote?, active?, isDemo? }, image?: { data /* base64 */ } }
//   kind: drink_bottle | roll | salad. matchColors: קודי #RRGGBB של צבעי העריכה שהפריט מתאים להם (ריק = מתאים לכולם).
//   source: own_photo (ברירת מחדל) | licensed. ברישיון, licenseNote חובה (מאיפה התמונה, איזה רישיון) – נבדק על התוצאה הסופית.
//   image: חובה בפריט חדש. חייבת רקע שקוף (PNG או WebP עם שקיפות). הסרת רקע אוטומטית עוד לא מחוברת (מצב דמה, כמו photos.js).
// פלט: { stagingId, created, imagePath, active }
// =============================================================================================
const ITEM_FIELDS = ['kind', 'name', 'matchColors', 'fitsVessels', 'placement', 'source', 'licenseNote', 'active', 'isDemo'];
async function stagingImage(buf) {
  let meta;
  try { meta = await P.checkImage(buf); } catch (e) { if (e instanceof P.PhotoError) throw bad(e.message, 'bad-image'); throw e; }
  const NO_BG = 'לתמונה צריך להיות רקע שקוף (קובץ PNG או WebP). הסרת רקע אוטומטית עוד לא מחוברת - אפשר להעלות תמונה שכבר בלי רקע';
  if (!meta.hasAlpha) throw bad(NO_BG, 'no-transparency');
  const st = await sharp(buf).stats();
  const alpha = st.channels[3];
  if (!alpha || alpha.min > 250) throw bad(NO_BG, 'no-transparency');
  // rotate() ויצירה מחדש מהפיקסלים: המידע הנסתר (EXIF, GPS) לא עובר לקובץ החדש
  const out = await sharp(buf).rotate().resize({ width: STAGING_SIDE, height: STAGING_SIDE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
  return { buf: out.data, width: out.info.width, height: out.info.height };
}
async function saveStagingItem(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['stagingId', 'item', 'image'].includes(k)) throw bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const stagingId = input.stagingId == null ? null : U.id(input.stagingId, 'פריט השלמה');
  const inItem = input.item == null ? {} : input.item;
  if (typeof inItem !== 'object' || Array.isArray(inItem)) throw bad('פרטי הפריט לא תקינים', 'bad-input');
  const errors = []; const ch = {};
  for (const k of Object.keys(inItem)) if (!ITEM_FIELDS.includes(k)) errors.push(`שדה לא מוכר: ${String(k).slice(0, 40)}`);
  if ('kind' in inItem) tryField(errors, () => { if (!KIND_TOGGLE[inItem.kind]) throw new C.FieldError('סוג הפריט: drink_bottle, roll או salad'); ch.kind = inItem.kind; });
  if ('name' in inItem) tryField(errors, () => { ch.name = C.str(inItem.name, 'שם הפריט', { required: true, max: 120 }); });
  if ('matchColors' in inItem) tryField(errors, () => { ch.matchColors = hexColors(inItem.matchColors, 'צבעים שמתאימים'); });
  if ('fitsVessels' in inItem) tryField(errors, () => { ch.fitsVessels = enumList(inItem.fitsVessels, VESSELS, 'כלים שהפריט מונח עליהם', 4); });
  if ('placement' in inItem) tryField(errors, () => { if (!PLACEMENTS.includes(inItem.placement)) throw new C.FieldError('איך מסדרים: per_seat, per_table או in_vessel'); ch.placement = inItem.placement; });
  if ('source' in inItem) tryField(errors, () => { if (!SOURCES.includes(inItem.source)) throw new C.FieldError('מקור התמונה: own_photo או licensed'); ch.source = inItem.source; });
  if ('licenseNote' in inItem) tryField(errors, () => { ch.licenseNote = inItem.licenseNote == null ? '' : C.str(inItem.licenseNote, 'פרטי הרישיון', { max: 500 }); });
  if ('active' in inItem) tryField(errors, () => { ch.active = C.bool(inItem.active, 'פעיל'); });
  if ('isDemo' in inItem) tryField(errors, () => { ch.isDemo = C.bool(inItem.isDemo, 'דמו'); });
  if (errors.length) throw bad(errors.join(' | '), 'invalid-fields', { errors });
  const imageBuf = input.image == null ? null : decodeImage(input.image, 'תמונת הפריט');
  if (!stagingId && !imageBuf) throw bad('פריט חדש: חובה להעלות תמונה עם רקע שקוף', 'image-required');
  if (!stagingId && !('kind' in ch)) throw bad('פריט חדש: חובה לבחור סוג (drink_bottle, roll או salad)', 'invalid-fields');
  if (!stagingId && !('name' in ch)) throw bad('פריט חדש: חובה שם', 'invalid-fields');

  const db = getFirestore();
  const ref = stagingId ? db.doc('staging_items/' + stagingId) : db.collection('staging_items').doc();
  // כל הבדיקות לפני שמירת הקובץ, כדי שלא יישאר קובץ יתום אחרי דחייה. הרישיון נבדק על התוצאה הסופית (מסמך קיים + שינויים)
  const cur0 = stagingId ? await ref.get() : null;
  if (stagingId && !cur0.exists) throw new HttpsError('not-found', 'פריט ההשלמה לא נמצא', { reason: 'no-staging-item' });
  const old0 = cur0 ? cur0.data() : null;
  const finalSource = 'source' in ch ? ch.source : (old0 ? old0.source : 'own_photo');
  const finalNote = 'licenseNote' in ch ? ch.licenseNote : (old0 ? old0.licenseNote : '');
  if (finalSource === 'licensed' && !(typeof finalNote === 'string' && finalNote.trim().length >= 3)) {
    throw bad('תמונה ברישיון (licensed): חובה לרשום את פרטי הרישיון (מאיפה התמונה, באיזה רישיון), לפחות 3 תווים', 'license-note-required');
  }
  let img = null;
  if (imageBuf) img = await stagingImage(imageBuf);
  const imagePath = img ? await saveFile(bucket, img.buf, `staging_items/${ref.id}_${Date.now()}.webp`) : null;

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (stagingId && !snap.exists) throw new HttpsError('not-found', 'פריט ההשלמה לא נמצא', { reason: 'no-staging-item' });
    const old = snap.exists ? snap.data() : null;
    const demo = old ? {} : await demoMark(db, tx);
    const kind = ch.kind || old.kind;
    const doc = Object.assign({}, ch);
    if (!old) {
      const d = KIND_DEFAULTS[kind];
      Object.assign(doc, {
        matchColors: [], fitsVessels: d.fitsVessels, placement: d.placement, source: 'own_photo', licenseNote: '', active: true,
        createdBy: who.uid, createdAt: nowIso(),
      }, demo, ch);
    }
    if (img) Object.assign(doc, { imagePath, imageWidth: img.width, imageHeight: img.height, transparent: true });
    doc.updatedAt = nowIso();
    doc.updatedBy = who.uid;
    if (old) tx.update(ref, doc); else tx.set(ref, doc);
    const after = Object.assign({}, old, doc);
    audit(db, tx, who.uid, old ? 'staging_item_update' : 'staging_item_create', 'staging_items/' + ref.id,
      old ? { kind: old.kind, source: old.source, active: old.active === true, imagePath: old.imagePath || null } : null,
      { kind: after.kind, source: after.source, active: after.active === true, imagePath: after.imagePath || null });
    return { stagingId: ref.id, created: !old, imagePath: after.imagePath || null, active: after.active === true };
  });
}

// =============================================================================================
// saveTableBase – מנהל בלבד. מסמך אחד לכל צורה וזווית: table_bases/{shape}_{angle}.
// קלט: { shape, angle, base: { widthCm?, depthCm?, corners?, active?, isDemo? }, image?: { data /* base64 */ } }
//   corners: 4 נקודות של פינות משטח השולחן בתמונה, בין 0 ל-1 (x משמאל, y מלמעלה), לפי הסדר: שמאל-עליון, ימין-עליון, ימין-תחתון, שמאל-תחתון.
//   widthCm, depthCm: מידות השולחן הריק בצילום (לפי הצורה: רוחב ועומק של התיבה שמקיפה אותו).
//   image: חובה בבסיס חדש. JPG, PNG או WebP, עד 5MB. נשמר כ-WebP עד 1600 פיקסלים ברוחב, בלי EXIF.
// פלט: { baseId, created, imagePath, active }
// =============================================================================================
const BASE_FIELDS = ['widthCm', 'depthCm', 'corners', 'active', 'isDemo'];
function cleanCorners(v) {
  if (!Array.isArray(v) || v.length !== 4) throw new C.FieldError('נקודות פינה: בדיוק 4 נקודות');
  const pts = v.map((p, i) => {
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).some((k) => k !== 'x' && k !== 'y')) throw new C.FieldError(`נקודת פינה ${i + 1}: צריך x ו-y`);
    for (const k of ['x', 'y']) if (typeof p[k] !== 'number' || !Number.isFinite(p[k]) || p[k] < 0 || p[k] > 1) throw new C.FieldError(`נקודת פינה ${i + 1}: ${k} צריך להיות מספר בין 0 ל-1`);
    return { x: Math.round(p.x * 10000) / 10000, y: Math.round(p.y * 10000) / 10000 };
  });
  // מרובע קמור ובגודל סביר: סימן המכפלה הווקטורית זהה בכל הפינות, והשטח לפחות 2% מהתמונה
  let sign = 0; let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i]; const b = pts[(i + 1) % 4]; const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (cross !== 0) { if (sign && Math.sign(cross) !== sign) throw new C.FieldError('נקודות פינה: צריך לסמן את הפינות לפי הסדר (שמאל-עליון, ימין-עליון, ימין-תחתון, שמאל-תחתון)'); sign = Math.sign(cross); }
    area += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area) / 2 < 0.02) throw new C.FieldError('נקודות פינה: השטח קטן מדי (פחות מ-2% מהתמונה)');
  return pts;
}
function dimension(v, label) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 20 || v > 2000) throw new C.FieldError(`${label}: מספר בין 20 ל-2000 (ס"מ)`);
  return Math.round(v * 10) / 10;
}
async function saveTableBase(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['shape', 'angle', 'base', 'image'].includes(k)) throw bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  if (!SHAPES.includes(input.shape)) throw bad('צורה: rect, round, het3, t או l', 'bad-shape');
  if (!ANGLES.includes(input.angle)) throw bad('זווית: side, seat או top', 'bad-angle');
  const inBase = input.base == null ? {} : input.base;
  if (typeof inBase !== 'object' || Array.isArray(inBase)) throw bad('פרטי הבסיס לא תקינים', 'bad-input');
  const errors = []; const ch = {};
  for (const k of Object.keys(inBase)) if (!BASE_FIELDS.includes(k)) errors.push(`שדה לא מוכר: ${String(k).slice(0, 40)}`);
  if ('widthCm' in inBase) tryField(errors, () => { ch.widthCm = dimension(inBase.widthCm, 'רוחב'); });
  if ('depthCm' in inBase) tryField(errors, () => { ch.depthCm = dimension(inBase.depthCm, 'עומק'); });
  if ('corners' in inBase) tryField(errors, () => { ch.corners = cleanCorners(inBase.corners); });
  if ('active' in inBase) tryField(errors, () => { ch.active = C.bool(inBase.active, 'פעיל'); });
  if ('isDemo' in inBase) tryField(errors, () => { ch.isDemo = C.bool(inBase.isDemo, 'דמו'); });
  if (errors.length) throw bad(errors.join(' | '), 'invalid-fields', { errors });
  const imageBuf = input.image == null ? null : decodeImage(input.image, 'צילום השולחן הריק');

  const db = getFirestore();
  const baseId = `${input.shape}_${input.angle}`;
  const ref = db.doc('table_bases/' + baseId);
  const cur0 = await ref.get();
  if (!cur0.exists) {
    for (const [k, label] of [['widthCm', 'רוחב'], ['depthCm', 'עומק'], ['corners', 'נקודות פינה']]) if (!(k in ch)) errors.push(`בסיס חדש: חובה ${label}`);
    if (!imageBuf) errors.push('בסיס חדש: חובה להעלות צילום של השולחן הריק');
    if (errors.length) throw bad(errors.join(' | '), 'invalid-fields', { errors });
  }
  let img = null;
  if (imageBuf) {
    let meta;
    try { meta = await P.checkImage(imageBuf); } catch (e) { if (e instanceof P.PhotoError) throw bad(e.message, 'bad-image'); throw e; }
    if (meta.width < 200 || meta.height < 150) throw bad('הצילום קטן מדי (לפחות 200×150 פיקסלים)', 'image-too-small');
    const out = await sharp(imageBuf).rotate().removeAlpha().resize({ width: BASE_SIDE, height: BASE_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 85 }).toBuffer({ resolveWithObject: true });
    img = { buf: out.data, width: out.info.width, height: out.info.height };
  }
  const imagePath = img ? await saveFile(bucket, img.buf, `table_bases/${input.shape}/${input.angle}_${Date.now()}.webp`) : null;

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const old = snap.exists ? snap.data() : null;
    const demo = old ? {} : await demoMark(db, tx);
    const doc = Object.assign({}, ch);
    if (!old) Object.assign(doc, { shape: input.shape, angle: input.angle, active: true, createdBy: who.uid, createdAt: nowIso() }, demo, ch);
    if (img) Object.assign(doc, { imagePath, width: img.width, height: img.height });
    doc.updatedAt = nowIso();
    doc.updatedBy = who.uid;
    if (old) tx.update(ref, doc); else tx.set(ref, doc);
    const after = Object.assign({}, old, doc);
    audit(db, tx, who.uid, old ? 'table_base_update' : 'table_base_create', 'table_bases/' + baseId,
      old ? { imagePath: old.imagePath || null, active: old.active === true } : null, { imagePath: after.imagePath || null, active: after.active === true });
    return { baseId, created: !old, imagePath: after.imagePath, active: after.active === true };
  });
}

// =============================================================================================
// מנוע ההרכבה – פונקציות טהורות (נבדקות בלי מסד)
// =============================================================================================
// נקודה על משטח השולחן: (u, v) בין 0 ל-1 בתוך המרובע של 4 הפינות (אינטרפולציה דו-לינארית, בלי עיוות פרספקטיבה של התמונות)
function quadPoint(corners, u, v) {
  const [tl, tr, br, bl] = corners;
  const top = { x: tl.x + (tr.x - tl.x) * u, y: tl.y + (tr.y - tl.y) * u };
  const bot = { x: bl.x + (br.x - bl.x) * u, y: bl.y + (br.y - bl.y) * u };
  return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v };
}
// הקטנה לפי עומק: מה שרחוק (v קטן, למעלה בתמונה) קטן יותר. במבט מלמעלה אין עומק
const depthScale = (angle, v) => (angle === 'top' ? 1 : 0.75 + 0.25 * v);

// תכנון המקומות. הפלט: רשימה לפי סדר הציור (מאחור לפנים) של { kind: 'product'|'staging', ref, left, top, size, anchorX, anchorY, shadow }
//   size = הריבוע (בפיקסלים) שהגזיר נכנס בו. מבט מהצד או מגובה האורח: הגזיר "עומד" – מרכז תחתית הריבוע = הנקודה על השולחן.
//   מבט מלמעלה: מרכז הריבוע = הנקודה.
// p: { corners, shape, angle, width, height, nProducts, baseGuests, staging: [{ id, kind, placement }] }
function layoutScene(p) {
  const { corners, angle, shape, width, height } = p;
  const px = corners.map((c) => ({ x: c.x * width, y: c.y * height }));
  const quadW = Math.max(...px.map((c) => c.x)) - Math.min(...px.map((c) => c.x));
  const quadH = Math.max(...px.map((c) => c.y)) - Math.min(...px.map((c) => c.y));
  const inset = shape === 'round' ? 0.7 : 0.86; // שולחן עגול: הפינות של המרובע מחוץ לשולחן, לכן מתקרבים למרכז
  const uv = (u, v) => quadPoint(corners, 0.5 + (u - 0.5) * inset, 0.5 + (v - 0.5) * inset);
  const out = [];
  const n = p.nProducts;
  let cell = null;
  const top = angle === 'top';
  const place = (kind, ref, u, v, sizeFactor, extraLift) => {
    const pt = uv(u, v);
    const base = Math.min(width * 0.3, Math.max(14, sizeFactor));
    const size = Math.max(10, Math.round(base * depthScale(angle, v)));
    const ax = pt.x * width; const ay = pt.y * height - (extraLift || 0);
    const left = Math.round(ax - size / 2);
    const topPx = Math.round(top ? ay - size / 2 : ay - size);
    out.push({ kind, ref, left, top: topPx, size, anchorX: Math.round(ax), anchorY: Math.round(ay), shadow: !top });
    return out[out.length - 1];
  };
  // מוצרים: רשת, כשכל שורה שנייה מוזזת חצי תא (כדי שלא יסתירו זה את זה במבט מהצד)
  if (n > 0) {
    const aspect = Math.max(0.5, quadW / Math.max(1, quadH));
    const cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * aspect))));
    const rows = Math.ceil(n / cols);
    const cellW = (quadW * inset) / (cols + 0.5);
    const cellH = (quadH * inset) / (rows + 1);
    const sizeFactor = 0.9 * (top ? Math.min(cellW, cellH * 1.4) : cellW);
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols); const c = i % cols;
      const u = (c + 0.5 + (r % 2 === 1 ? 0.5 : 0)) / (cols + 0.5);
      const v = rows === 1 ? 0.55 : 0.3 + (0.52 * r) / (rows - 1);
      place('product', i, Math.min(0.98, Math.max(0.02, u)), v, sizeFactor);
    }
    cell = { cellW, cellH, cols, rows, sizeFactor };
  }
  // פריטי השלמה
  const guests = Number.isInteger(p.baseGuests) && p.baseGuests > 0 ? p.baseGuests : 10;
  const cw = cell ? cell.sizeFactor : width * 0.08;
  for (const st of p.staging || []) {
    if (st.placement === 'per_table') {
      const k = Math.min(4, Math.max(1, Math.ceil(guests / 10)));
      for (let i = 0; i < k; i++) place('staging', st.id, (i + 1) / (k + 1), 1, cw * 0.8); // בשורה הקדמית: לא מוסתר על ידי המוצרים
    } else if (st.placement === 'per_seat') {
      const k = Math.min(12, guests);
      for (let i = 0; i < k; i++) place('staging', st.id, (i + 0.5) / k, 1, cw * 0.55);
    } else { // in_vessel: על המוצרים הראשונים (עד 4). אין עדיין סיווג של כלים במוצרים (shapeKind – שלב 4.6), לכן לפי הסדר
      // לחמנייה בצד שמאל של המוצר, וסלט (וכל סוג אחר) בצד ימין – כדי ששני סוגים על אותו מוצר לא יסתירו זה את זה
      const k = Math.min(4, n);
      const side = st.kind === 'roll' ? -1 : 1;
      for (let i = 0; i < k; i++) {
        const prod = out.find((o) => o.kind === 'product' && o.ref === i);
        const sz = Math.max(10, Math.round(prod.size * 0.42));
        const cx = prod.anchorX + side * prod.size * 0.2;
        out.push({ kind: 'staging', ref: st.id, left: Math.round(cx - sz / 2), top: Math.round(prod.top - sz * 0.35), size: sz, anchorX: Math.round(cx), anchorY: prod.anchorY, shadow: false, onProduct: i });
      }
    }
  }
  // סדר ציור: מאחור לפנים. פריט שמונח על מוצר – תמיד אחרי המוצר
  const order = out.map((o, i) => ({ o, i }));
  order.sort((a, b) => (a.o.anchorY + (a.o.onProduct != null ? 0.5 : 0)) - (b.o.anchorY + (b.o.onProduct != null ? 0.5 : 0)) || a.i - b.i);
  return order.map((x) => x.o);
}

const sha = (s, len) => crypto.createHash('sha256').update(s).digest('hex').slice(0, len || 40);
// מפתח המטמון: כל מה שמשפיע על התמונה. שינוי של תמונה (נתיב חדש בכל שמירה), של פינות או של פריטים – מפתח חדש
function cacheKeyOf(parts) { return sha(JSON.stringify([ALGO_VERSION, parts])); }
const captionKindOf = (flags) => (flags.some(Boolean) ? 'demo' : 'real');
const captionText = (kind) => (kind === 'demo' ? CAPTION_DEMO : CAPTION_REAL);

async function captionLayer(width, kind) {
  const text = await sharp({ text: { text: `<span foreground="#ffffff">${captionText(kind)}</span>`, font: 'Heebo Bold 24', fontfile: FONT_FILE, rgba: true, dpi: 72 } }).png().toBuffer();
  const meta = await sharp(text).metadata();
  return { input: text, left: Math.max(0, Math.round((width - meta.width) / 2)), top: Math.max(0, Math.round((CAPTION_HEIGHT - meta.height) / 2)) };
}
// פס הכיתוב התחתון (#111111, טקסט לבן באמצע). משמש גם את הבדיקות כתמונת ייחוס
async function captionBand(width, kind) {
  const layer = await captionLayer(width, kind);
  return sharp({ create: { width, height: CAPTION_HEIGHT, channels: 3, background: { r: 17, g: 17, b: 17 } } }).composite([layer]).png().toBuffer();
}
function shadowSvg(w, h) {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><radialGradient id="g"><stop offset="0" stop-color="#000" stop-opacity="0.38"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs><ellipse cx="${w / 2}" cy="${h / 2}" rx="${w / 2}" ry="${h / 2}" fill="url(#g)"/></svg>`);
}
// חיתוך שכבה כך שתיכנס בתוך הקנבס (sharp לא מקבל היסט שלילי)
async function clipLayer(buf, w, h, left, top, W, H) {
  const l0 = Math.max(0, left); const t0 = Math.max(0, top);
  const r0 = Math.min(W, left + w); const b0 = Math.min(H, top + h);
  if (r0 <= l0 || b0 <= t0) return null;
  if (l0 === left && t0 === top && r0 === left + w && b0 === top + h) return { input: buf, left, top };
  const cropped = await sharp(buf).extract({ left: l0 - left, top: t0 - top, width: r0 - l0, height: b0 - t0 }).png().toBuffer();
  return { input: cropped, left: l0, top: t0 };
}

// ההרכבה עצמה. base: Buffer של הבסיס. cutouts: Map מפתח ← Buffer. plan: פלט layoutScene. פלט: Buffer של WebP
async function renderScene({ baseBuf, W, H, plan, cutouts, kind }) {
  stats.renders++;
  const layers = [];
  for (const s of plan) {
    const src = cutouts.get(s.kind + ':' + s.ref);
    if (!src) continue;
    if (s.shadow) {
      const sw = Math.round(s.size * 0.9); const sh = Math.max(6, Math.round(s.size * 0.2));
      const sl = await clipLayer(await sharp(shadowSvg(sw, sh)).png().toBuffer(), sw, sh, Math.round(s.anchorX - sw / 2), Math.round(s.anchorY - sh * 0.5), W, H);
      if (sl) layers.push(sl);
    }
    const piece = await sharp(src).rotate().resize({ width: s.size, height: s.size, fit: 'inside' }).ensureAlpha().png().toBuffer({ resolveWithObject: true });
    const pw = piece.info.width; const ph = piece.info.height;
    // הגזיר ממורכז בתוך הריבוע שלו, ושומר על הגובה/אנך לפי סוג המבט
    const pl = await clipLayer(piece.data, pw, ph, s.left + Math.round((s.size - pw) / 2), s.top + (s.size - ph), W, H);
    if (pl) layers.push(pl);
  }
  const scene = await sharp(baseBuf).composite(layers).png().toBuffer();
  const cap = await captionLayer(W, kind);
  return sharp(scene).extend({ bottom: CAPTION_HEIGHT, background: { r: 17, g: 17, b: 17 } })
    .composite([{ input: cap.input, left: cap.left, top: H + cap.top }]).webp({ quality: 85 }).toBuffer();
}

// =============================================================================================
// composeTableScene – גולש, לקוח ועובד. השראה שמוצגת היום בלבד (אותה תשובה "לא נמצאה" להשראה בטיוטה, שהוסתרה או שהסתיימה).
// קלט: { inspirationId, shape, angle, staging?: { drinks?, rolls?, salads? } }  או  { listShapes: true } (אילו צורות וזוויות יש)
//   staging: מתג "הצג / הסתר" לכל סוג. בלי ערך – לפי ההשראה (inspirations.staging).
// פלט: { path, cached, width, height, caption: 'demo'|'real', captionText, placed: { products, staging: { drinks, rolls, salads } }, skipped, stagingNote }
// הגבלה: לכל מבקר (limits.composeScenePerHour, 120) ותקרה כללית לכל האתר (limits.composeSceneSitePerHour, 1200) – lib/visitorLimit.js.
// =============================================================================================
async function takeSlot(db, request, nowMs) {
  await VL.takeVisitorSlot(db, nowMs, {
    site: 'compose_scene', docId: 'rate_compose_' + VL.hashOf(VL.visitorKey(request)), kind: 'compose_scene_rate',
    limitKey: 'limits.composeScenePerHour', def: 120, max: 10000,
    message: () => 'ביקשתם הרבה הדמיות בשעה האחרונה. נסו שוב בעוד כמה דקות',
  });
}
const ms = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : (t instanceof Date ? t.getTime() : NaN));
const isId = (x) => typeof x === 'string' && C.ID_RE.test(x);

async function composeTableScene(request, bucket, nowMs = Date.now()) {
  const input = U.safeInput(request);
  const db = getFirestore();
  if (input.listShapes === true) {
    for (const k of Object.keys(input)) if (k !== 'listShapes') throw bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
    await takeSlot(db, request, nowMs);
    const s = await db.collection('table_bases').where('active', '==', true).limit(30).get();
    const shapes = {};
    for (const d of s.docs) { const x = d.data(); if (SHAPES.includes(x.shape) && ANGLES.includes(x.angle)) (shapes[x.shape] = shapes[x.shape] || []).push(x.angle); }
    for (const k of Object.keys(shapes)) shapes[k].sort((a, b) => ANGLES.indexOf(a) - ANGLES.indexOf(b));
    return { shapes };
  }
  for (const k of Object.keys(input)) if (!['inspirationId', 'shape', 'angle', 'staging'].includes(k)) throw bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  const inspirationId = U.id(input.inspirationId, 'השראה');
  if (!SHAPES.includes(input.shape)) throw bad('צורה: rect, round, het3, t או l', 'bad-shape');
  if (!ANGLES.includes(input.angle)) throw bad('זווית: side, seat או top', 'bad-angle');
  let toggles = {};
  if (input.staging != null) {
    if (typeof input.staging !== 'object' || Array.isArray(input.staging)) throw bad('השלמה להמחשה: לא תקין', 'bad-input');
    for (const [k, v] of Object.entries(input.staging)) {
      if (!TOGGLE_KIND[k]) throw bad(`השלמה להמחשה: שדה לא מוכר ${String(k).slice(0, 40)}`, 'unknown-field');
      if (typeof v !== 'boolean') throw bad(`השלמה להמחשה – ${k}: true או false`, 'bad-input');
      toggles[k] = v;
    }
  }
  await takeSlot(db, request, nowMs);

  const iSnap = await db.doc('inspirations/' + inspirationId).get();
  // אותה תשובה להשראה שלא קיימת, בטיוטה, שהוסתרה או שהסתיימה – כדי לא לחשוף מה יש במסד
  if (!iSnap.exists || !inspirationShown(iSnap.data(), nowMs)) throw new HttpsError('not-found', 'ההשראה לא נמצאה', { reason: 'inspiration-not-found' });
  const insp = iSnap.data();
  const bSnap = await db.doc(`table_bases/${input.shape}_${input.angle}`).get();
  const base = bSnap.exists ? bSnap.data() : null;
  if (!base || base.active !== true || typeof base.imagePath !== 'string' || !Array.isArray(base.corners) || base.corners.length !== 4) {
    throw new HttpsError('not-found', 'אין עדיין צילום של שולחן ריק בצורה הזו ובזווית הזו', { reason: 'no-table-base' });
  }

  // המוצרים של ההשראה ותמונת הגזיר של כל אחד (קריאה מקבצת)
  const items = (Array.isArray(insp.items) ? insp.items : []).filter((x) => x && isId(x.productId)).slice(0, MAX_ITEMS);
  const withVariant = items.filter((x) => isId(x.variantId));
  const refs = [];
  items.forEach((x) => refs.push(db.doc('products/' + x.productId)));
  withVariant.forEach((x) => refs.push(db.doc(`products/${x.productId}/product_variants/${x.variantId}`)));
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const prodSnap = new Map(); const varSnap = new Map();
  items.forEach((x, i) => prodSnap.set(x.productId, snaps[i]));
  withVariant.forEach((x, i) => varSnap.set(x.productId + '/' + x.variantId, snaps[items.length + i]));
  const resolved = []; let skipped = 0;
  for (const x of items) {
    const ps = prodSnap.get(x.productId);
    if (!ps || !ps.exists || ps.get('active') !== true) { skipped++; continue; }
    let vs = x.variantId ? varSnap.get(x.productId + '/' + x.variantId) : null;
    if (!x.variantId) { // בלי צבע מוגדר: הצבע הראשון שיש לו תמונה
      const q = await db.collection(`products/${x.productId}/product_variants`).limit(10).get();
      vs = q.docs.find((d) => Array.isArray(d.get('images')) && d.get('images').length) || null;
    }
    const imgs = vs && vs.exists && Array.isArray(vs.get('images')) ? vs.get('images').filter((im) => im && typeof im.path === 'string') : [];
    const im = imgs.find((y) => y.isMain === true) || imgs[0];
    const imgPath = im ? (typeof im.cutoutPath === 'string' ? im.cutoutPath : im.path) : null;
    if (!imgPath) { skipped++; continue; }
    resolved.push({ productId: x.productId, variantId: vs.id, path: imgPath, colorHex: String(vs.get('colorHex') || '').toUpperCase(), demo: ps.get('isDemo') === true || vs.get('isDemo') === true });
  }

  // פריטי השלמה: לכל סוג שמוצג – הפריט הפעיל שמתאים הכי טוב לצבעי ההשראה (אחד לכל סוג)
  const stagingCfg = insp.staging && typeof insp.staging === 'object' ? insp.staging : {};
  const wanted = Object.keys(TOGGLE_KIND).filter((k) => (k in toggles ? toggles[k] : stagingCfg[k] === true));
  const chosen = [];
  if (wanted.length) {
    const colors = new Set(resolved.map((r) => r.colorHex).filter(Boolean));
    const qs = await db.collection('staging_items').where('active', '==', true).limit(MAX_STAGING_DOCS).get();
    for (const k of wanted) {
      const kind = TOGGLE_KIND[k];
      const cands = qs.docs.map((d) => ({ id: d.id, d: d.data() })).filter((x) => x.d.kind === kind && typeof x.d.imagePath === 'string' && PLACEMENTS.includes(x.d.placement))
        .map((x) => {
          const mc = Array.isArray(x.d.matchColors) ? x.d.matchColors.map((c) => String(c).toUpperCase()) : [];
          return Object.assign(x, { score: mc.length === 0 ? 1 : (mc.some((c) => colors.has(c)) ? 2 : 0) });
        }).filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score || String(a.d.name).localeCompare(String(b.d.name), 'he') || a.id.localeCompare(b.id));
      if (cands.length) chosen.push({ id: cands[0].id, kind, toggle: k, placement: cands[0].d.placement, imagePath: cands[0].d.imagePath, updatedAt: cands[0].d.updatedAt || null, demo: cands[0].d.isDemo === true });
    }
  }

  const capKind = captionKindOf([base.isDemo === true, insp.isDemo === true, ...resolved.map((r) => r.demo), ...chosen.map((c) => c.demo)]);
  const guests = Number.isInteger(insp.baseGuests) ? insp.baseGuests : 10;
  const key = cacheKeyOf({
    i: inspirationId, shape: input.shape, angle: input.angle, guests,
    base: { p: base.imagePath, c: base.corners, w: base.width, h: base.height },
    items: resolved.map((r) => [r.productId, r.variantId, r.path]),
    staging: chosen.map((c) => [c.id, c.kind, c.placement, c.imagePath]), cap: capKind,
  });
  const dest = `${COMPOSED_DIR}/${key}.webp`;
  const W = Math.min(OUT_MAX_WIDTH, base.width);
  const H = Math.round(base.height * (W / base.width));
  // התכנון נגזר רק מהקלט (בלי תמונות), ולכן אותו תכנון גם כשהתמונה מגיעה מהמטמון
  const plan = layoutScene({ corners: base.corners, shape: input.shape, angle: input.angle, width: W, height: H, nProducts: resolved.length, baseGuests: guests, staging: chosen.map((c) => ({ id: c.id, kind: c.kind, placement: c.placement })) });
  const placedStaging = Object.fromEntries(Object.keys(TOGGLE_KIND).map((k) => [k, 0]));
  for (const s of plan) if (s.kind === 'staging') placedStaging[chosen.find((x) => x.id === s.ref).toggle]++;

  const [exists] = await bucket.file(dest).exists();
  const make = async () => {
    const [baseBuf0] = await bucket.file(base.imagePath).download();
    const baseBuf = await sharp(baseBuf0).rotate().removeAlpha().resize({ width: W, height: H, fit: 'fill' }).png().toBuffer();
    const cutouts = new Map();
    const need = [...resolved.map((r, i) => ['product:' + i, r.path]), ...chosen.map((c) => ['staging:' + c.id, c.imagePath])];
    await Promise.all(need.map(async ([k, p]) => { const [b] = await bucket.file(p).download(); cutouts.set(k, b); }));
    const buf = await renderScene({ baseBuf, W, H, plan, cutouts, kind: capKind });
    await bucket.file(dest).save(buf, { contentType: 'image/webp', resumable: false, metadata: { cacheControl: 'public, max-age=31536000' } });
  };
  if (!exists) {
    if (!inflight.has(dest)) inflight.set(dest, make().finally(() => inflight.delete(dest)));
    await inflight.get(dest);
  }
  const out = {
    path: dest, cached: exists, width: W, height: H + CAPTION_HEIGHT, caption: capKind, captionText: captionText(capKind),
    placed: { products: plan.filter((s) => s.kind === 'product').length, staging: placedStaging }, skipped,
  };
  if (chosen.length) out.stagingNote = 'הפריטים האלה נוספו להמחשה בלבד ואינם למכירה בחנות';
  return out;
}

module.exports = {
  saveStagingItem, saveTableBase, composeTableScene,
  layoutScene, quadPoint, depthScale, cacheKeyOf, captionKindOf, captionBand, renderScene, cleanCorners, stats,
  KIND_TOGGLE, TOGGLE_KIND, PLACEMENTS, VESSELS, SOURCES, SHAPES, ANGLES, KIND_DEFAULTS, CAPTION_HEIGHT, CAPTION_REAL, CAPTION_DEMO, COMPOSED_DIR, ms,
};
