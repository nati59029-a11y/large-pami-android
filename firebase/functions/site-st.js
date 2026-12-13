'use strict';
// גשר סטטוס: תור ההזמנות של האפליקציה → אתר החנות (8.12.2026, יישור האתר – שלב א7; חוזה א0 סעיף 5; החלטות 5, 6).
// siteOrdStatus (ord/{oid} – לארג' פעמי במצב legacy) / siteOrdStatusB (b/{bizId}/ord/{oid}) – טריגר על כל כתיבה בהזמנה.
//   רק הזמנה מהאתר (src 'site', נוצרה בגשר א6 – site-ord.js) ורק בעסק של האתר (SITE_BIZ_ID). הזמנה רגילה – יציאה מיד, בלי קריאה.
//   המצב הרצוי (lib/site-st.js want/next) נכתב ל-site:/b/{bizId}/app_status/{orderId} בטרנזקציה – רק כשהשתנה (הפעלה כפולה לא כותבת).
// למה כך (ולא כתיבה ישירה להזמנה באתר): החוזה קובע שהאפליקציה לא כותבת למסמכי האתר אלא דרך קוד שרת האתר. שרת האתר חסום בכוונה ממסד
//   האפליקציה (firebase/site/functions/lib/siteDb.js), ולכן הוא לא יכול לקרוא את ord. לכן האפליקציה כותבת בקשה אחת (מצב רצוי) למסד האתר,
//   וטריגר בשרת האתר (siteAppStatus, firebase/site/functions/lib/appStatus.js) מבצע אותה: מעבר סטטוס, חיוב הסכום הסופי (פעם אחת),
//   חשבונית, מייל, וביטול/החזר – כולם בקוד הקיים של האתר. כשל קבוע באתר נרשם ב-app_status.res ומוצג למנהל ב"קטלוג באתר החנות" (errsOf),
//   וניסיון חוזר: כל 30 דקות עם הסנכרון (site-cat.js tick → pokeAll) ו"נסה שוב" (siteOrdRetry).
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const logger = require('firebase-functions/logger');
const { LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const P = require('./lib/site-st');
const SC = () => require('./site-cat')._core;

// גוף הטריגר. after = ord אחרי הכתיבה. מחזיר { ok, st?, v?, dup?, skip? }
async function sync(bizId, oid, after) {
  const w = P.want(after);
  if (!w) return { ok: false, skip: 'no' };
  if (!SC().siteBiz() || bizId !== SC().siteBiz()) return { ok: false, skip: 'no-site' };
  const sdb = SC().siteDb(bizId);
  const ref = sdb.doc('app_status/' + after.site.id);
  return sdb.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const nx = P.next(s.exists ? s.data() : null, w);
    if (!nx) return { ok: true, dup: true };
    // המסמך נכתב מחדש כולו (q מוחלף – שורה שירדה יוצאת); res (התוצאה שהאתר כתב) ו-poke נשמרים
    const keep = {};
    if (s.exists && s.get('res') !== undefined) keep.res = s.get('res');
    if (s.exists && s.get('poke') !== undefined) keep.poke = s.get('poke');
    tx.set(ref, Object.assign({ oid: after.site.id, ord: oid, at: Date.now() }, nx, keep));
    return { ok: true, st: nx.st, v: nx.v };
  });
}
async function onOrd(bizId, oid, after) {
  try { return await sync(bizId, oid, after); } catch (e) {
    logger.error('siteOrdStatus failed (retry)', { bizId, oid, name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw e; // שגיאה זמנית – הטריגר מנסה שוב (retry)
  }
}

// "נסה שוב" לעדכונים שנכשלו באתר (res.ok === false): poke + 1 – שרת האתר מנסה שוב. only – הזמנה אחת (מזהה באתר)
async function pokeAll(bizId, only) {
  if (!SC().siteBiz() || bizId !== SC().siteBiz()) return { n: 0 };
  const sdb = SC().siteDb(bizId);
  const qs = await sdb.collection('app_status').where('res.ok', '==', false).limit(50).get();
  let n = 0;
  for (const d of qs.docs) {
    if (only && d.id !== only) continue;
    await d.ref.update({ poke: (Number(d.get('poke')) || 0) + 1 }).catch((e) => logger.warn('siteOrdStatus: poke failed', { code: e && e.code }));
    n++;
  }
  return { n };
}
// עדכונים לאתר שנכשלו – לרשימה בכרטיס "קטלוג באתר החנות" (בתוך העסק, siteCfgGet / siteOrdRetry)
async function errsOf(bizId) {
  if (!SC().siteBiz() || bizId !== SC().siteBiz()) return [];
  const qs = await SC().siteDb(bizId).collection('app_status').where('res.ok', '==', false).limit(50).get();
  return qs.docs.map((d) => { const r = d.get('res') || {}; return { k: 'st', oid: d.id, ord: d.get('ord') || '', st: d.get('st') || '', why: String(r.err || '').slice(0, 60), he: String(r.he || r.err || '').slice(0, 200), at: Number(Date.parse(r.at || '')) || d.get('at') || 0, n: 0 }; })
    .sort((a, b) => b.at - a.at);
}

const OPTS = { region: LEGACY_REGION, retry: true, timeoutSeconds: 60, memory: '256MiB', maxInstances: 5 };
const afterOf = (ev) => (ev.data && ev.data.after && ev.data.after.exists ? ev.data.after.data() : null);
// בשורש – רק לארג' פעמי במצב legacy (כמו ordWaNotify)
exports.siteOrdStatus = onDocumentWritten(Object.assign({ document: 'ord/{oid}' }, OPTS), async (ev) => {
  const a = afterOf(ev);
  if (!a || a.src !== 'site') return;
  const biz = await T.loadBiz(T.BIZ0);
  if (!biz || T.bizPrefix(biz) !== '') return;
  await onOrd(T.BIZ0, String(ev.params.oid || ''), a);
});
exports.siteOrdStatusB = onDocumentWritten(Object.assign({ document: 'b/{bizId}/ord/{oid}' }, OPTS), async (ev) => {
  const a = afterOf(ev);
  if (!a || a.src !== 'site') return;
  const bizId = String(ev.params.bizId || '');
  if (!T.BIZ_RE.test(bizId)) return;
  const biz = await T.loadBiz(bizId);
  if (!biz || T.bizPrefix(biz) !== 'b/' + bizId + '/') return;
  await onOrd(bizId, String(ev.params.oid || ''), a);
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { sync, onOrd, pokeAll, errsOf } });
