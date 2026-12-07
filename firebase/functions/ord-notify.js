'use strict';
// הזמנות מהמזכירה ועדכוני לקוח (7.12.2026).
//   ordLineOk({ id, pid }) – חלק ב: עובד עם הרשאת הזמנות (בסניף ההזמנה) מאשר שורה שסומנה "לבדיקה" (ord.chk, ראו orders.js). המוצר יוצא מהרשימה,
//                            ורשימה ריקה נמחקת. יומן ההזמנה: act 'chk'. הזמנה בלי chk / מוצר שלא ברשימה – no-chk.
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const T = require('./lib/tenant');
const { inputObject } = require('./lib/roles');
const O = require('./orders')._core;

async function ordLineOk(request) {
  const w = await O.who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'pid']);
  const id = O.idOf(input.id, 'הזמנה'), pid = O.idOf(input.pid, 'מוצר');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let left = 0;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    O.ordAccess(w, s.exists ? s.data() : null);
    const chk = Array.isArray(s.get('chk')) ? s.get('chk') : [];
    if (!chk.includes(pid)) throw O.pre('no-chk', 'השורה כבר אושרה או לא סומנה לבדיקה');
    const rest = chk.filter((x) => x !== pid);
    left = rest.length;
    tx.update(ref, { chk: rest.length ? rest : FieldValue.delete(), upd: Date.now() });
    const it = (s.get('items') || []).find((x) => x && x.pid === pid);
    tx.set(O.logRef(db, id), O.logData(w, 'chk', 'שורה אושרה: ' + String((it && it.n) || pid).slice(0, 80)));
  });
  return { ok: true, left };
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`ord-notify: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.ordLineOk = onCall({}, wrap('ordLineOk', ordLineOk));
Object.defineProperty(exports, '_core', { enumerable: false, value: { ordLineOk, call: { ordLineOk: wrap('ordLineOk', ordLineOk) } } });
