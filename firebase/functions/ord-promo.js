'use strict';
// מבצעי הקופה בהזמנות (5.12.2026). שתי פונקציות:
//   ordPromos()   – המבצעים הפעילים היום, לעובד עם הרשאת הזמנות (האוסף promo פתוח בחוקים רק לקופה). קריאה בלבד.
//                   האפליקציה מחשבת איתם את המחיר בזמן ההקלדה (אותו מנוע – PosPromo / OrdPromo); המחיר הסופי – בשרת (createOrder / updateOrder).
//   ordPromoTick  – מתוזמנת, כל שעה: מבצע שהתחיל (פעיל היום ועוד לא הודיעו עליו) → התראה אחת לעובדים עם הרשאת הזמנות (pushTo הקיים, k:'ox').
//                   פעם אחת לכל מבצע (promonote/{id}, create). בריצה הראשונה בעסק – רק מסמנים את המבצעים שכבר פעילים, בלי התראה.
//                   מנהל מכבה ב"עוזר ניהולי" ← התראות (aicfg/main.promo === false). ברירת מחדל: דולק.
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { onCall, LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const OPR = require('./lib/ord-promo');
const { inputObject, hasPerm } = require('./lib/roles');
const O = require('./orders')._core;

const F = ['n', 'type', 'on', 'from', 'to', 'pids', 'cats', 'clubOnly', 'custGrp', 'maxPerCust', 'prio', 'pct', 'amt', 'price', 'cnt', 'buy', 'get', 'bn', 'gn', 'getPct', 'need', 'minAmt', 'giftPid', 'brs'];
const pick = (p) => { const o = { id: p.id }; for (const k of F) if (p[k] !== undefined) o[k] = p[k]; if (typeof p.n === 'number' && o.cnt === undefined) o.cnt = p.n; return o; };
// שלב 3: כל המבצעים בעמודים, כולל מיובאים מכספית, חוץ מכש-promoInAll כבוי (lib/promo-read.js)
async function promosOf(db) { return require('./lib/promo-read').all(db, { who: 'ord-promo' }); }

async function ordPromos(request) {
  await O.who(request);
  O.onlyKeys(inputObject(request), []);
  const now = Date.now();
  const L = OPR.live(await promosOf(T.tdb()), { at: now }).filter((p) => p.clubOnly !== true && !p.custGrp).map(pick);
  return { L, at: now };
}

async function tickBiz(o) {
  const db = T.tdb();
  const now = o.now || Date.now();
  const s = T.scope();
  const cs = await db.doc('aicfg/main').get();
  if (cs.exists && cs.get('promo') === false) return { skip: 'off' };
  const act = OPR.live(await promosOf(db), { at: now }).filter((p) => p.clubOnly !== true && !p.custGrp);
  const init = db.doc('promonote/_init');
  const first = !(await init.get()).exists;
  const fresh = [];
  for (const p of act) {
    try { await db.doc('promonote/' + p.id).create({ at: now, n: String(p.n || '').slice(0, 80), push: !first }); if (!first) fresh.push(p); } catch (e) { /* כבר הודיעו */ }
  }
  if (first) { await init.set({ at: now }); return { init: act.length }; }
  if (!fresh.length) return { sent: 0 };
  const st = await db.collection('staff').where('active', '==', true).limit(300).get();
  const to = st.docs.filter((d) => hasPerm({ role: d.get('role') === 'manager' ? 'manager' : 'employee', staff: d }, 'ord')).map((d) => d.id);
  const DR = require('./daily-rep')._core;
  const names = fresh.map((p) => String(p.n || 'מבצע').slice(0, 40));
  const sent = await DR.pushTo(db, to, { k: 'ox', id: 'promo_' + fresh[0].id, title: 'מבצע חדש התחיל', body: names.join(' · ') + ' – חל גם על הזמנות של לקוחות פרטיים' }, o, s && s.bizId);
  return { sent, n: fresh.length };
}
async function runTick(opts) {
  const o = opts || {};
  const list = o.bizzes || (await T.bizzesWith('orders')).filter((b) => b.status === 'active' && T.bizPrefix(b));
  const out = {};
  for (const biz of list) {
    try { out[biz.bizId] = await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => tickBiz(o)); } catch (e) {
      logger.error('ordPromoTick: biz failed', { bizId: biz.bizId, name: e && e.name, code: e && e.code });
      out[biz.bizId] = { error: true };
    }
  }
  return out;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`ord-promo: ${name} failed`, { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.ordPromos = onCall({}, wrap('ordPromos', ordPromos));
exports.ordPromoTick = onSchedule({ region: LEGACY_REGION, schedule: 'every 60 minutes', timeZone: TK.TZ, timeoutSeconds: 300, memory: '256MiB' }, async () => { await runTick({}); });
Object.defineProperty(exports, '_core', { enumerable: false, value: { runTick, tickBiz, pick, promosOf } });
