'use strict';
// מחיר לאתר החנות (7.12.2026, יישור האתר לאפליקציה – שלב א1). בסיס לסנכרון הקטלוג לאתר (שלב א5); כאן אין עדיין שום כתיבה לאתר.
//   prod/{id}/p/web  { price: מספר|null, by, at } – דריסת מחיר לאתר בלבד (כולל מע"מ). null / חסר = מחיר החנות.
//     נכתב רק כאן (setWebPrice, מנהל בלבד; מעדכן גם prod.upd ומעדכן מיד את המוצר באתר – החלטות 9, 14). קריאה: מנהל ועובד עם הרשאת הזמנות (חוקים) – עובד רואה ולא משנה.
//     סנכרון כספית, saveProduct ו-importProducts לא כותבים ל-p/web, ולכן לא דורסים אותו. wipeStock מגבה ומוחק אותו יחד עם המוצר
//     (כמו p/cost ו-p/ws), ו-restoreStock מחזיר אותו.
//     לא משפיע על דף ההזמנה בקישור (ord-web.js) ולא על הזמנות באפליקציה (החלטת בעל העסק 7: רק לאתר).
//   priceLog/{id}    { prod, k:'w', old, new, src:'app', by, at } – יומן שינויי מחיר האתר (מוצג ב"היסטוריית מחיר ועלות" – cxHist).
//   webPrice(p, pw, br) – המחיר לאתר: הדריסה (pw.price > 0) אם יש, אחרת מחיר הסניף (bp[br] ← price) – אותה פונקציה של ord-web.
//   webBr(biz)          – הסניף הקבוע של המחיר: אותו סניף של דף הקישור (ord-web.js brPick – הסניף הפעיל הראשון; עסק בלי סניפים '_').
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { onCall } = require('./lib/region');
const T = require('./lib/tenant');
const { inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const W = require('./ord-web')._core;

const okP = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;
function webPrice(p, pw, br) { return pw && okP(pw.price) ? pw.price : W.brPrice(p || {}, br); }
async function webBr(biz) { return W.brPick(await W.brsOf(biz)); }

// setWebPrice({ pid, price }) – price: מספר גדול מ-0 (עד 1,000,000, מעוגל לאגורות) או null (חזרה למחיר החנות)
async function setWebPrice(request) {
  const w = await O.who(request);
  if (w.role !== 'manager') throw O.deny('manager-only', 'רק מנהל יכול לשנות את המחיר באתר');
  const input = inputObject(request);
  O.onlyKeys(input, ['pid', 'price']);
  const pid = O.idOf(input.pid, 'מוצר');
  if (!('price' in input)) throw O.bad('bad-price', 'מחיר באתר: חסר מחיר');
  let price = null;
  if (input.price !== null) {
    if (typeof input.price !== 'number' || !Number.isFinite(input.price) || input.price <= 0) throw O.bad('bad-price', 'מחיר באתר: מספר גדול מ-0 (ריק = מחיר החנות)');
    price = O.money(input.price, 'מחיר באתר');
    if (!(price > 0)) throw O.bad('bad-price', 'מחיר באתר: מספר גדול מ-0 (ריק = מחיר החנות)');
  }
  const db = T.tdb();
  const now = Date.now();
  const ref = db.doc('prod/' + pid), wRef = db.doc(`prod/${pid}/p/web`);
  let res;
  await db.runTransaction(async (tx) => {
    const [s, pw] = await tx.getAll(ref, wRef);
    if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
    const old = pw.exists && okP(pw.get('price')) ? pw.get('price') : null;
    if (old === price) { res = { ok: true, same: true, price }; return; }
    tx.set(wRef, { price, by: w.uid, at: now });
    tx.update(ref, { upd: now }); // החלטה 14: חותמת עדכון – ריצת השינויים של סנכרון האתר קולטת את המוצר (גם אם העדכון המיידי למטה נכשל)
    tx.set(O.priceRef(db), { prod: pid, k: 'w', old, new: price, src: 'app', by: w.uid, at: now });
    res = { ok: true, same: false, price };
  });
  // החלטה 9 (12.12.2026): עדכון מיידי של המוצר באתר (products.app) – אותה פונקציה של הסנכרון למוצר בודד (site-cat.js syncProd).
  // רק לעסק שיש לו אתר. כשל לא מכשיל את השמירה – הסנכרון הבא (כל 30 דקות) יתקן. res.site: 'ok' | 'same' | 'later' | סיבת דילוג
  if (!res.same) {
    const SC = require('./site-cat')._core;
    if (SC.siteBiz() && w.bizId === SC.siteBiz()) {
      try {
        const sc = T.scope();
        const r = await SC.syncProd({ biz: w.biz, prefix: (sc && sc.prefix) || '' }, pid);
        res.site = r.ok ? (r.same ? 'same' : 'ok') : r.skip;
      } catch (e) {
        res.site = 'later';
        logger.warn('setWebPrice: site update failed (next sync fixes)', { name: e && e.name, code: e && e.code });
      }
    }
  }
  return res;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`web-price: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.setWebPrice = onCall({}, wrap('setWebPrice', setWebPrice));
Object.defineProperty(exports, '_core', { enumerable: false, value: { setWebPrice, webPrice, webBr, okP } });
