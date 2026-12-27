'use strict';
// 27.12.2026 (בקשת בעל העסק: "כל דבר חדש המזכירה תתעדכן לבד"): המדריך של גיטי נטען מ-app_guide/main בשורש המסד.
// את המסמך כותב רק התהליך giti-guide.yml (מ-main בלבד). ללקוחות אין גישה אליו (הכלל האחרון ב-firestore.rules סוגר הכול).
// אין במסמך נתוני עסק: רק טקסט המדריך ושמות הכפתורים. כל כשל – נשארים עם מה שיש, והשיחה לא נעצרת.
const { getFirestore } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');

const TTL = 10 * 60 * 1000, WAIT = 2500;
let at = 0, busy = null;

async function load(read) {
  let tm;
  try {
    const s = await Promise.race([read(), new Promise((_, no) => { tm = setTimeout(() => no(new Error('timeout')), WAIT); })]);
    if (!s || !s.exists) return false;
    let b = []; try { b = JSON.parse(s.get('btn') || '[]'); } catch (e) { b = []; }
    return require('./sec-tools').useGuide(s.get('text'), b);
  } catch (e) { logger.warn('sec-guide: load failed', { code: (e && (e.code || e.message)) || '' }); return false; } finally { clearTimeout(tm); }
}
// פעם ב-10 דקות לכל מופע של הפונקציה. read – לבדיקות
async function refresh(read) {
  if (Date.now() - at < TTL) return;
  if (!busy) busy = load(read || (() => getFirestore().doc('app_guide/main').get())).finally(() => { at = Date.now(); busy = null; });
  await busy;
}
module.exports = { refresh, _reset: () => { at = 0; } };
