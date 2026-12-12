'use strict';
// אשראי במסוף שמחובר למחשב החנות (13.12.2026, mode 'pinpad' ב-pos-card.js).
// cxPP (HTTP, europe-west1, POST JSON, Authorization: Bearer <אסימון רובוט כספית>) – רק לתוסף (CORS כמו cxBot). העסק נקבע רק מהאסימון.
//   { op:'next' }               – "דופק" העמדה (poscfg/card.stnAt) והמתנה עד WAIT_MS לעבודה: { job:{ id, amt, n } } או { job:null }.
//                                 אשראי במסוף לא במצב pinpad → { off:true } (התוסף ממתין דקה ושואל שוב). ההמתנה – onSnapshot על poscard (בלי סקירה חוזרת).
//   { op:'done', id, r }        – התוצאה מהמסוף: r = { st:'ok'|'no'|'cancel'|'unk', appr?, last4?, brand?, msg? } → { card } (מה שהקופה רואה).
// פונקציה נפרדת מ-cxBot: 256MiB (ההמתנה הארוכה לא מחזיקה מכונה של 1GiB). אסימון שגוי – אותו מונה IP כמו cxBot.
// פרטיות: אין כאן מספר כרטיס לעולם – רק סכום, מצב, מספר אישור, 4 ספרות.

const { onRequest } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { NEW_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const C = require('./pos-card')._core;
const B = require('./caspit-bot')._core;

const WAIT_MS = 25000;
const ilDay = (t) => new Date(t + 2 * 3600e3).toISOString().slice(0, 10); // למונה ה-IP בלבד

// המתנה לעבודה: קודם ניסיון מיידי, ואחר כך כל שינוי ברשומות pinpad 'wait' – עד WAIT_MS
async function next(db, o) {
  const now = () => (o.now ? o.now() : Date.now());
  await C.ppBeat(db, now());
  let job = await C.ppClaim(db, now());
  if (job || o.noWait) return job;
  const end = now() + (o.wait || WAIT_MS);
  return new Promise((resolve) => {
    let busy = false, done = false, unsub = () => {};
    const fin = (v) => { if (done) return; done = true; clearTimeout(to); try { unsub(); } catch (e) { /* */ } resolve(v); };
    const to = setTimeout(() => fin(null), Math.max(0, end - now()));
    unsub = db.collection('poscard').where('mode', '==', 'pinpad').where('st', '==', 'wait').onSnapshot(async (snap) => {
      if (done || busy || snap.empty) return;
      busy = true;
      try { job = await C.ppClaim(db, now()); if (job) fin(job); } catch (e) { /* ננסה בשינוי הבא */ } finally { busy = false; }
    }, () => fin(null));
  });
}

async function handle(req, res, opts) {
  const o = opts || {};
  const h = req.headers || {};
  const send = (code, body) => { res.status(code).set('Cache-Control', 'no-store').json(body); };
  const no = (code, reason, msg) => send(code, { ok: false, reason, msg });
  const origin = typeof h.origin === 'string' ? h.origin : '';
  if (origin && origin !== B.EXT_ORIGIN) return no(403, 'origin', 'מקור לא מורשה');
  if (origin) res.set('Access-Control-Allow-Origin', B.EXT_ORIGIN).set('Vary', 'Origin');
  if (req.method === 'OPTIONS') { res.set('Access-Control-Allow-Methods', 'POST').set('Access-Control-Allow-Headers', 'authorization,content-type').set('Access-Control-Max-Age', '3600'); return res.status(204).send(''); }
  if (req.method !== 'POST') return no(405, 'method', 'רק POST');
  if (!/^application\/json\b/i.test(String(h['content-type'] || ''))) return no(415, 'bad-type', 'נדרש JSON');
  const size = req.rawBody ? req.rawBody.length : Buffer.byteLength(JSON.stringify(req.body || ''));
  if (size > 4096) return no(413, 'too-big', 'הבקשה גדולה מדי');
  const m = /^Bearer\s+(\S{1,200})$/.exec(String(h.authorization || ''));
  const v = m ? await B.verify(m[1]) : null;
  if (!v) {
    const ip = B.clientIp(req), day = ilDay(Date.now());
    if (await B.ipBlocked(ip, day)) return no(429, 'rate', 'יותר מדי ניסיונות כושלים. נסו שוב מחר.');
    await B.ipFail(ip, day);
    logger.warn('cxPP: rejected', { reason: 'bad-token' });
    return no(401, 'auth', 'החיבור לאפליקציה בוטל או לא תקין');
  }
  const biz = await T.loadBiz(v.bizId);
  if (!biz || biz.status !== 'active' || !biz.features.pos) return no(403, 'biz-off', 'העסק לא פעיל או שתוספת הקופה כבויה');
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return no(400, 'bad-json', 'קלט לא תקין');
  const keys = b.op === 'next' ? ['op', 'ver'] : b.op === 'done' ? ['op', 'ver', 'id', 'r'] : null;
  if (!keys) return no(400, 'bad-op', 'פעולה לא מותרת');
  if (Object.keys(b).some((k) => !keys.includes(k))) return no(400, 'bad-field', 'שדה לא מוכר');
  try {
    const r = await T.runInBiz({ bizId: v.bizId, prefix: T.bizPrefix(biz), biz, uid: 'cxbot:' + v.dev.id }, async () => {
      const db = T.tdb();
      if (b.op === 'done') return { card: await C.ppDone(db, b.id, b.r, Date.now()) };
      if (!(await C.ppOn(db))) return { off: true };
      return { job: await next(db, o) };
    });
    if (b.op === 'done' || r.job) logger.info('cxPP', { biz: v.bizId, op: b.op, st: r.card ? r.card.st : undefined });
    return send(200, Object.assign({ ok: true }, r));
  } catch (e) {
    const d = (e && e.details) || {};
    if (d.reason) return no(e.code === 'not-found' ? 404 : 400, d.reason, String(e.message || '').slice(0, 160));
    throw e;
  }
}

exports.cxPP = onRequest({ region: NEW_REGION, timeoutSeconds: 60, memory: '256MiB', concurrency: 1, maxInstances: 3 }, async (req, res) => {
  try { await handle(req, res); } catch (e) {
    logger.error('cxPP: crashed', { name: e && e.name, code: e && e.code });
    if (!res.headersSent) res.status(500).json({ ok: false, reason: 'internal', msg: 'תקלה בשרת. ננסה שוב.' });
  }
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { handle, next, WAIT_MS } });
