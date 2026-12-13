'use strict';
// מלאי שמור – תפוגה (2.12.2026, החלטה 5 של בעל העסק). orders.js: הזמנה במודל החדש (rv:1) שומרת מלאי (prod.r) עד שהסחורה יוצאת.
//   ordRsvTick – מתוזמנת כל שעה (us-central1 בלבד, כמו arRemind), עוברת על כל העסקים עם תוספת ההזמנות (T.bizzesWith('orders')):
//   הזמנה עם rsv.on שלא התקדמה – ord.upd לא השתנה:
//     6 ימים ומעלה (יום לפני השחרור) – התראה למנהלי העסק (pushMgrs ב-daily-rep.js, k:'ord'), פעם אחת לכל upd: ord.rsv.wn = upd (upd לא משתנה),
//       ורישום ביומן ההזמנה (act 'rsvwarn').
//     7 ימים ומעלה – שחרור: prod.r יורד (stockLog why:'rsvexp', delta 0, rd שלילי), ord.rsv = { ...on:false, rel: עכשיו }, upd = עכשיו,
//       יומן ההזמנה (act 'rsvexp', כולל התאריך והשעה) והתראה למנהלים.
//   הכול בטרנזקציה שקוראת שוב את ההזמנה: הזמנה שהתקדמה / יצאה / בוטלה בינתיים – לא נוגעים בה.
//   הזמנה ששוחררה ואחר כך יוצאת – המלאי הפיזי יורד כרגיל (rsvExit ב-orders.js). הזמנה ישנה בלי rv – לא נבחרת (אין לה rsv).
// שאילתה: ord where rsv.on == true (שדה יחיד – בלי אינדקס מורכב). עד MAX_ORD לעסק בריצה.
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const C = require('./orders')._core;

const DAY = 864e5;
const WARN_BEFORE = DAY; // יום לפני השחרור (ביום השישי)
const MAX_ORD = 500;
const SYS = { uid: 'rsv', name: 'מערכת' };
const fmt = (t) => new Date(t).toLocaleString('he-IL', { timeZone: TK.TZ, day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const MSG = {
  // א7: הזמנה מהאתר – התפוגה לפי תאריך ההזמנה באתר (rsv.due), ולכן בלי "6/7 ימים"
  warn: (d, due) => ({ title: 'מלאי שמור – מחר משתחרר', body: `הזמנה #${d.no}${d.cust && d.cust.name ? ' (' + String(d.cust.name).slice(0, 40) + ')' : ''} ${C.isSite(d) ? 'מהאתר עוד לא יצאה, ומועד ההזמנה באתר עובר' : 'לא התקדמה 6 ימים'}. המלאי השמור לה ישתחרר ב-${fmt(due)}` }),
  rel: (d, at) => ({ title: 'מלאי שמור שוחרר', body: `הזמנה #${d.no}${d.cust && d.cust.name ? ' (' + String(d.cust.name).slice(0, 40) + ')' : ''} ${C.isSite(d) ? 'מהאתר לא יצאה עד מועד ההזמנה באתר' : 'לא התקדמה 7 ימים'} – המלאי השמור לה שוחרר (${fmt(at)})` }),
};

async function push(db, bizId, id, msg, deps) {
  try {
    const pushMgrs = require('./daily-rep')._core.pushMgrs;
    return await pushMgrs(db, { uid: SYS.uid, bizId }, id, '', Object.assign({}, deps || {}, { msg: Object.assign({ k: 'ord', id }, msg) }));
  } catch (e) { logger.warn('ordRsv: push failed', { bizId, name: e && e.name, code: e && e.code }); return 0; }
}

// התראה "מחר משתחרר" – פעם אחת לכל upd
async function warnOne(db, ref, now) {
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const d = s.data();
    if (!C.rsvOn(d)) return null;
    const due = C.rsvDue(d);
    if (now < due - WARN_BEFORE || now >= due || d.rsv.wn === d.upd) return null;
    tx.update(ref, { 'rsv.wn': d.upd }); // בלי upd – אחרת ההתראה עצמה הייתה דוחה את התפוגה
    tx.set(C.logRef(db, s.id), { t: now, by: SYS.uid, act: 'rsvwarn', note: 'התראה למנהלים: המלאי השמור ישתחרר ב-' + fmt(due) });
    return { d, due };
  });
}

// שחרור אוטומטי (תפוגה)
async function releaseOne(db, ref, now) {
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const d = s.data();
    if (!C.rsvOn(d) || now < C.rsvDue(d)) return null;
    const items = (Array.isArray(d.items) ? d.items : []).filter((x) => x && x.pid);
    const prods = await C.loadProds(tx, db, items.map((x) => x.pid));
    C.applyRsv(tx, db, SYS, prods, C.rsvMoves(d.br, C.crLess(d, items.filter((x) => prods.has(x.pid))), -1, 'rsvexp'), { ord: s.id, no: d.no, at: now });
    tx.update(ref, { rsv: Object.assign({}, d.rsv, { on: false, rel: now }), upd: now });
    tx.set(C.logRef(db, s.id), { t: now, by: SYS.uid, act: 'rsvexp', note: `המלאי השמור שוחרר אוטומטית ב-${fmt(now)} – ההזמנה לא התקדמה ${C.RSV_DAYS} ימים` });
    return { d };
  });
}

async function runBiz(biz, now, deps) {
  const res = { warn: 0, rel: 0 };
  await T.runInBiz({ prefix: T.bizPrefix(biz), bizId: biz.bizId }, async () => {
    const db = T.tdb();
    const q = await db.collection('ord').where('rsv.on', '==', true).limit(MAX_ORD).get();
    for (const s of q.docs) {
      const d = s.data();
      if (!C.rsvOn(d)) continue;
      const due = C.rsvDue(d);
      try {
        if (now >= due) {
          const r = await releaseOne(db, s.ref, now);
          if (r) { res.rel++; await push(db, biz.bizId, s.id, MSG.rel(r.d, now), deps); }
        } else if (now >= due - WARN_BEFORE && d.rsv.wn !== d.upd) {
          const r = await warnOne(db, s.ref, now);
          if (r) { res.warn++; await push(db, biz.bizId, s.id, MSG.warn(r.d, r.due), deps); }
        }
      } catch (e) {
        logger.error('ordRsv: order failed', { biz: biz.bizId, name: e && e.name, code: e && e.code });
        res.error = (res.error || 0) + 1;
      }
    }
  });
  return res;
}

async function runAll(opts) {
  const o = opts || {};
  const now = o.now || Date.now();
  const out = {};
  for (const biz of await T.bizzesWith('orders')) {
    if (o.only && biz.bizId !== o.only) continue;
    if (biz.status !== 'active' || !biz.features.orders) { out[biz.bizId] = { skipped: 'inactive' }; continue; }
    try { out[biz.bizId] = await runBiz(biz, now, o); } catch (e) {
      logger.error('ordRsv: biz failed', { biz: biz.bizId, name: e && e.name, code: e && e.code });
      out[biz.bizId] = { error: 1 };
    }
  }
  return out;
}

exports.ordRsvTick = onSchedule({ region: LEGACY_REGION, schedule: 'every 60 minutes', timeZone: TK.TZ, timeoutSeconds: 540 }, async () => {
  const out = await runAll();
  if (Object.values(out).some((r) => r.warn || r.rel || r.error)) logger.info('ordRsv', out);
});

// לבדיקות בלבד (לא נספר כפונקציה)
Object.defineProperty(exports, '_core', { enumerable: false, value: { runAll, runBiz, warnOne, releaseOne, MSG, WARN_BEFORE } });
