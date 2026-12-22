'use strict';
// שלב 3 (17.12.2026, סבב בדיקה 1): קריאת כל המבצעים (אוסף promo) בעמודים – במקום limit(500), שהשמיט מבצעים בשקט כשהאוסף גדל
//   (הייבוא מכספית מוסיף promo/cx_<xid> ולא מוחק). עד MAX – הגנה; הגעה לתקרה נרשמת ביומן (מספרים בלבד).
// scope (החלטת בעל העסק 17.12.2026): מבצע מיובא מכספית (src:'cx') חל בכל המקומות; promoInAll === false → רק בקופה (posSale – pos:true).
//   הזמנות, האתר, ההמלצות (ai-assist) והסוכן מדלגים עליו – רק אם cxcfg/main.promoInAll === false (ברירת מחדל: חל בכל המקומות – החלטת בעל העסק 17.12.2026; מנהל – cxBotTok op:'promoInAll').
const { FieldPath } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');

const PAGE = 1000, MAX = 20000;
async function all(db, o) {
  const opt = o || {};
  const out = [];
  let full = false;
  for (let last = null; ;) {
    if (out.length >= MAX) { full = true; break; }
    let q = db.collection('promo').orderBy(FieldPath.documentId()).limit(PAGE);
    if (last) q = q.startAfter(last);
    const g = await q.get();
    for (const d of g.docs) out.push(Object.assign({}, d.data(), { id: d.id }));
    if (g.size < PAGE) break;
    last = g.docs[g.size - 1].id;
  }
  if (full) logger.warn('promo-read: cap reached', { n: out.length, max: MAX, who: String(opt.who || '').slice(0, 20) });
  if (opt.pos) return out;
  const c = await db.doc('cxcfg/main').get();
  if (!c.exists || c.get('promoInAll') !== false) return out;
  return out.filter((p) => p.src !== 'cx');
}
module.exports = { all, PAGE, MAX };
