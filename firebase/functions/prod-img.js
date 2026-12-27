'use strict';
// תמונות מוצר (27.12.2026) – העלאה, בחירת ראשית והסרה. מנהל, או עובד עם הרשאת הזמנות (כמו עריכת מוצר).
// prodImg { op:'add', pid, b64 } | { op:'main', pid, id } | { op:'del', pid, id } → { ok, im:[מזהים] }
const crypto = require('crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const { getStorage } = require('firebase-admin/storage');
const logger = require('firebase-functions/logger');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const PI = require('./lib/prod-img');
const ORD = () => require('./orders')._core;
const err = (code, reason, msg) => new HttpsError(code, msg, { reason });
const B64_MAX = 9e6; // ~6.7MB. הטלפון מקטין לפני השליחה

const SIDE = 600; // Meta דורשת לפחות 500×500 בקטלוג: תמונה צרה או קטנה מקבלת שוליים לבנים
async function pad(b) { const sharp = require('sharp'), m = await sharp(b).metadata(), w = Math.max(m.width, SIDE), h = Math.max(m.height, SIDE); if (w === m.width && h === m.height) return b; const x = w - m.width, y = h - m.height; return sharp(b).extend({ top: y >> 1, bottom: y - (y >> 1), left: x >> 1, right: x - (x >> 1), background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer(); }
async function pics(buf) { // JPEG נקי: כיוון נכון, רקע לבן, בלי נתוני מיקום של הצילום
  const sharp = require('sharp');
  const mk = (n, q) => sharp(buf, { limitInputPixels: 60e6 }).rotate().resize(n, n, { fit: 'inside', withoutEnlargement: n < 1000 }).flatten({ background: '#ffffff' }).jpeg({ quality: q }).toBuffer();
  try { const m = await sharp(buf).metadata(); if (!['jpeg', 'png', 'webp'].includes(m.format)) throw new Error('fmt'); const small = Math.max(m.width || 0, m.height || 0) < 500; return [await pad(await (small ? sharp(buf).rotate().resize(600, 600, { fit: 'inside' }).flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).toBuffer() : mk(1200, 84))), await mk(240, 78)]; } catch (e) { throw err('invalid-argument', 'bad-img', 'התמונה לא נפתחה. אפשר JPEG, PNG או WEBP.'); }
}
async function prodImg(request, o0) {
  const o = o0 || {}, w = await ORD().who(request), input = inputObject(request), db = T.tdb(), op = String(input.op || '');
  if (!['add', 'main', 'del'].includes(op)) throw err('invalid-argument', 'bad-op', 'פעולה לא מוכרת');
  const pid = ORD().idOf(input.pid, 'מוצר'), ref = db.doc('prod/' + pid), bkt = o.bucket || getStorage().bucket(PI.bucketName());
  let id = '';
  if (op === 'add') {
    if (typeof input.b64 !== 'string' || !input.b64 || input.b64.length > B64_MAX || !/^[A-Za-z0-9+/]+=*$/.test(input.b64)) throw err('invalid-argument', 'bad-img', 'התמונה לא תקינה או גדולה מדי');
    const s = await ref.get();
    if (!s.exists) throw err('not-found', 'no-prod', 'המוצר לא נמצא');
    const buf = Buffer.from(input.b64, 'base64'); id = crypto.createHash('sha256').update(buf).update('|' + (Number((s.data() || {}).imv) || 0)).digest('hex').slice(0, 20);
    if (!PI.imgs(s.data()).includes(id)) {
      if (PI.imgs(s.data()).length >= PI.MAX) throw err('failed-precondition', 'max', 'עד ' + PI.MAX + ' תמונות למוצר. אפשר להסיר תמונה ולהוסיף אחרת.');
      const [big, small] = await pics(buf), opt = { resumable: false, metadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000' } };
      try { await Promise.all([bkt.file(PI.path(w.bizId, pid, id)).save(big, opt), bkt.file(PI.path(w.bizId, pid, id, true)).save(small, opt)]); } catch (e) { logger.error('prod-img: save failed', { name: e && e.name, code: e && e.code }); throw err('unavailable', 'save', 'שמירת התמונה נכשלה. נסו שוב.'); }
    }
  } else { id = String(input.id || ''); if (!PI.ID.test(id)) throw err('invalid-argument', 'bad-id', 'תמונה לא מוכרת'); }
  let gone = false;
  const im = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref); if (!s.exists) throw err('not-found', 'no-prod', 'המוצר לא נמצא');
    let L = PI.imgs(s.data()); const had = L.includes(id); gone = false;
    if (op === 'add') { if (!had) { if (L.length >= PI.MAX) throw err('failed-precondition', 'max', 'עד ' + PI.MAX + ' תמונות למוצר'); L = L.concat(id); } }
    else if (!had) return L;
    else { L = L.filter((x) => x !== id); if (op === 'main') L.unshift(id); else gone = true; }
    tx.update(ref, Object.assign({ im: L, upd: Date.now() }, gone ? { imv: (Number((s.data() || {}).imv) || 0) + 1 } : {})); // imv: העלאה חוזרת של תמונה שהוסרה מקבלת מזהה חדש, כדי שמחיקת הקובץ הישן לא תמחק אותה
    return L;
  });
  if (gone) await Promise.all([false, true].map((t) => bkt.file(PI.path(w.bizId, pid, id, t)).delete({ ignoreNotFound: true }).catch(() => {})));
  return { ok: true, im, id };
}
exports.prodImg = onCall({ memory: '1GiB', timeoutSeconds: 60 }, T.scoped(async (r) => { try { return await prodImg(r); } catch (e) { if (e instanceof HttpsError) throw e; logger.error('prod-img failed', { name: e && e.name, msg: String(e && e.message).slice(0, 200) }); throw err('internal', 'internal', 'הפעולה נכשלה. נסו שוב.'); } }));
Object.defineProperty(exports, '_core', { enumerable: false, value: { prodImg, pics } });
