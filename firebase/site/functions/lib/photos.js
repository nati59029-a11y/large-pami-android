'use strict';
// תמונות מוצרים: בדיקת הקובץ, הקטנה ל-3 גדלים בפורמט WebP, והצעת שיוך לפי שם הקובץ (פרק 14.2, תוספת 3).
// הסרת רקע: בשלב 1 רק "מצב דמה" – התמונה עוברת כמו שהיא, בלי שום פנייה לשירות חיצוני (הנחה 3 בתוכנית).
// הקובץ החדש נוצר מחדש מהפיקסלים, ולכן המידע הנסתר בקובץ המקורי (כולל מיקום GPS) לא עובר אליו.

const sharp = require('sharp');

// 3 גדלים (הנחה – האפיון קובע "קטן לרשימה, בינוני לדף מוצר, גדול לזום", בלי מספרים): הצלע הארוכה בפיקסלים
const SIZES = { small: 400, medium: 1000, large: 2000 };
const MAX_SIDE = 12000;
// הגבלת קצב לעיבוד תמונות (הנחה – האפיון לא קבע): עד 200 בשעה לכל משתמש
const PHOTO_JOBS_PER_HOUR = 200;
const ANGLES = ['front', 'side', 'top', 'angle45', 'open', 'turntable', 'pack'];

// סוג הקובץ לפי התוכן עצמו (לא לפי הסיומת)
function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.slice(0, 4).toString('latin1') === 'RIFF' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (buf.length >= 12 && buf.slice(4, 8).toString('latin1') === 'ftyp' && /^(heic|heix|mif1|msf1|hevc)/.test(buf.slice(8, 12).toString('latin1'))) return 'heic';
  return null;
}

class PhotoError extends Error {}

// מחזיר { small, medium, large } – Buffer של WebP לכל גודל
// בדיקת הקובץ בלבד (סוג לפי התוכן, קריאה, גודל בפיקסלים) – לפני שנפתחת עבודה בתור
async function checkImage(buf) {
  const kind = sniff(buf);
  if (kind === 'heic') throw new PhotoError('קובץ HEIC (מהאייפון) עוד לא נתמך. שמור את התמונה כ-JPG ונסה שוב');
  if (!kind) throw new PhotoError('הקובץ אינו תמונה מסוג JPG, PNG או WebP');
  let meta;
  try { meta = await sharp(buf).metadata(); } catch (e) { throw new PhotoError('התמונה פגומה ואי אפשר לקרוא אותה'); }
  if (!meta.width || !meta.height) throw new PhotoError('התמונה פגומה ואי אפשר לקרוא אותה');
  if (meta.width > MAX_SIDE || meta.height > MAX_SIDE) throw new PhotoError(`התמונה גדולה מדי (עד ${MAX_SIDE} פיקסלים בצד)`);
  return meta;
}

async function makeSizes(buf, sizes) {
  const kind = sniff(buf);
  if (kind === 'heic') throw new PhotoError('קובץ HEIC (מהאייפון) עוד לא נתמך. שמור את התמונה כ-JPG ונסה שוב');
  if (!kind) throw new PhotoError('הקובץ אינו תמונה מסוג JPG, PNG או WebP');
  let meta;
  try { meta = await sharp(buf).metadata(); } catch (e) { throw new PhotoError('התמונה פגומה ואי אפשר לקרוא אותה'); }
  if (!meta.width || !meta.height) throw new PhotoError('התמונה פגומה ואי אפשר לקרוא אותה');
  if (meta.width > MAX_SIDE || meta.height > MAX_SIDE) throw new PhotoError(`התמונה גדולה מדי (עד ${MAX_SIDE} פיקסלים בצד)`);
  const out = {};
  for (const [name, side] of Object.entries(sizes || SIZES)) {
    // rotate() מיישר לפי כיוון הצילום, ואז המידע הנסתר (EXIF) לא נשמר בקובץ החדש
    out[name] = await sharp(buf).rotate().resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 }).toBuffer();
  }
  return out;
}

// שם קובץ לפי פרק 14.2: מק"ט_קוד-צבע_זווית_מספר.jpg (למשל 12345_GOLD_top_1.jpg). מחזיר null אם אין אפילו מק"ט.
function parseFileName(fileName) {
  if (typeof fileName !== 'string') return null;
  const base = fileName.split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]{1,5}$/, '').trim();
  if (!base) return null;
  const parts = base.split('_');
  const sku = parts[0].trim();
  if (!sku) return null;
  const rest = parts.slice(1).map((x) => x.trim());
  // בלי קוד צבע (מוצר עם צבע אחד): מק"ט_זווית_מספר
  if (rest[0] && ANGLES.includes(rest[0].toLowerCase())) rest.unshift(null);
  const colorCode = rest[0] || null;
  const angle = rest[1] && ANGLES.includes(rest[1].toLowerCase()) ? rest[1].toLowerCase() : null;
  const n = rest[2] && /^\d{1,3}$/.test(rest[2]) ? Number(rest[2]) : null;
  return { sku, colorCode, angle, n };
}

// בחירת הצבע לפי קוד הצבע מהשם: מזהה הצבע, שם הצבע, או קוד הצבע בלי "#". אם יש רק צבע אחד ואין קוד – הוא.
function matchVariant(colorCode, variants) {
  if (colorCode) {
    const c = colorCode.toLowerCase();
    const hit = variants.filter((v) => v.id.toLowerCase() === c
      || (typeof v.colorName === 'string' && v.colorName.trim().toLowerCase() === c)
      || (typeof v.colorHex === 'string' && v.colorHex.replace('#', '').toLowerCase() === c));
    return hit.length === 1 ? hit[0].id : null;
  }
  return variants.length === 1 ? variants[0].id : null;
}

// נתיבי התמונות במוצר: products/{productId}/{variantId}/{angle}_{n}.webp (בינוני, השם שבאפיון),
// ולצידו {angle}_{n}_small.webp ו-{angle}_{n}_large.webp (שם חדש – הסיומות של הגדלים).
function productImagePaths(productId, variantId, angle, n) {
  const b = `products/${productId}/${variantId}/${angle}_${n}`;
  return { medium: `${b}.webp`, small: `${b}_small.webp`, large: `${b}_large.webp` };
}

module.exports = { PHOTO_JOBS_PER_HOUR, SIZES, ANGLES, sniff, checkImage, makeSizes, parseFileName, matchVariant, productImagePaths, PhotoError };
