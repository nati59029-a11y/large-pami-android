'use strict';
// שליחת שעות עובדי התלוש להנהלת החשבונות (24.12.2026, בקשת בעל העסק). הקובץ (PDF) מופק במכשיר המנהל – נתוני השכר שמורים רק בו – והשרת שולח אותו במייל.
//   payAcc({ op }) – מנהל בלבד (admins/{uid} של העסק, או מנהל־על), עסק במבנה b:
//     get  → { cfg:{ to, day, auto, dev, from }, sent:{ 'YYYY-MM': { at, auto } } }
//     set  { to, day:1–15, auto, dev } → כמו get. from = החודש שבו הופעלה השליחה האוטומטית: חודש קודם לו לא נשלח לבד.
//     send { m, b64, n, auto, rid } → { ok, sent, dup? }. הנמען – תמיד הכתובת השמורה, אף פעם לא מהבקשה.
//        auto: פעם אחת לחודש (גם משני מכשירים במקביל), ורק מהמכשיר השמור. ידני: אפשר שוב, אבל אותו rid לא נשלח פעמיים.
//   payAccTick – מתוזמנת, 09:00 שעון ישראל (us-central1 בלבד): מהיום שנבחר – התראה אחת למנהלים לחודש, "שכר … מוכן". לא בשבת ובחג (עובר ליום הבא).
// נשמר: b/{bizId}/paycfg/acc (סגור לאפליקציה – הכלל האחרון ב-firestore.rules). הקובץ, השמות והסכומים לא נשמרים ולא נכתבים ליומן.
// שגיאות (details.reason): not-manager, legacy, bad-input, no-to, bad-pdf, dev, busy, mail-<why>.
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { requireStaff, inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const SND = require('./lib/ar-send');

const MON = /^\d{4}-(0[1-9]|1[0-2])$/, ID = /^[A-Za-z0-9_-]{4,80}$/;
const PDF_MAX = 6 * 1024 * 1024, BUSY_MS = 5 * 60e3, KEEP = 24, WINDOW = 10;
const MN = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const mName = (m) => MN[+m.slice(5) - 1] + ' ' + m.slice(0, 4);
const bad = (r, m) => new HttpsError('invalid-argument', m, { reason: r });
const pre = (r, m) => new HttpsError('failed-precondition', m, { reason: r });
const curMon = (t) => TK.dayStr(TK.ymdOf(t)).slice(0, 7);
const prevMon = (m) => { const [y, k] = m.split('-').map(Number); return k === 1 ? (y - 1) + '-12' : y + '-' + String(k - 1).padStart(2, '0'); };
const view = (d) => ({ cfg: { to: d.to || '', day: d.day || 1, auto: d.auto === true, dev: d.dev || '', from: d.from || '' }, sent: d.sent || {} });
const WHY = { 'bad-to': 'כתובת המייל לא תקינה', 'bad-pdf': 'הקובץ לא תקין', rate: 'נשלחו יותר מדי מיילים. נסו שוב מאוחר יותר', 'no-secrets': 'שליחת המיילים לא מוגדרת בשרת', 'no-smtp': 'שליחת המיילים לא מוגדרת בשרת' };

async function payAcc(request, o) {
  const opt = o || {}, now = opt.now || Date.now();
  const d = inputObject(request);
  const w = await requireStaff(request);
  if (w.role !== 'manager') throw new HttpsError('permission-denied', 'הפעולה זמינה למנהל בלבד', { reason: 'not-manager' });
  if (!w.prefix) throw pre('legacy', 'זמין רק אחרי מעבר העסק למבנה החדש');
  const keys = { get: ['op'], set: ['op', 'to', 'day', 'auto', 'dev'], send: ['op', 'm', 'b64', 'n', 'auto', 'rid'] }[d.op];
  if (!keys || Object.keys(d).some((k) => !keys.includes(k))) throw bad('bad-input', 'בקשה לא תקינה');
  const db = getFirestore(), ref = db.doc(w.prefix + 'paycfg/acc'), uid = request.auth.uid;
  if (d.op === 'get') { const s = await ref.get(); return view(s.exists ? s.data() : {}); }
  if (d.op === 'set') {
    const to = String(d.to || '').trim().toLowerCase();
    if (!SND.EMAIL_RE.test(to) || to.length > 254) throw bad('bad-input', 'כתובת מייל לא תקינה');
    if (!Number.isInteger(d.day) || d.day < 1 || d.day > 15) throw bad('bad-input', 'יום בחודש: 1 עד 15');
    if (typeof d.auto !== 'boolean' || !ID.test(d.dev || '')) throw bad('bad-input', 'בקשה לא תקינה');
    return db.runTransaction(async (tx) => {
      const s = await tx.get(ref), old = s.exists ? s.data() : {};
      const x = Object.assign({}, old, { to, day: d.day, auto: d.auto, dev: d.dev, from: d.auto ? (old.auto === true && old.from) || curMon(now) : '', since: old.since || curMon(now), at: now, by: uid });
      tx.set(ref, x);
      return view(x);
    });
  }
  // send
  if (!MON.test(d.m || '') || d.m > curMon(now) || typeof d.auto !== 'boolean' || !ID.test(d.rid || '') || !Number.isInteger(d.n) || d.n < 1 || d.n > 500) throw bad('bad-input', 'בקשה לא תקינה');
  if (typeof d.b64 !== 'string' || d.b64.length > PDF_MAX * 4 / 3 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(d.b64)) throw bad('bad-pdf', 'הקובץ לא תקין או גדול מדי');
  const pdf = Buffer.from(d.b64, 'base64');
  if (pdf.length > PDF_MAX || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw bad('bad-pdf', 'הקובץ לא תקין או גדול מדי');
  // תפיסה לפני השליחה – שתי בקשות במקביל לא שולחות פעמיים
  const c = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref), x = s.exists ? s.data() : {}, sent = x.sent || {}, p = x.p;
    if (!x.to) throw pre('no-to', 'קודם מגדירים את המייל של הנהלת החשבונות');
    if ((sent[d.m] && (d.auto || sent[d.m].rid === d.rid))) return { dup: true, x };
    if (d.auto && (x.auto !== true || d.m < (x.from || '9999') || d.m >= curMon(now))) throw pre('dev', 'השליחה האוטומטית לא פעילה לחודש הזה');
    if (p && now - p.at < BUSY_MS) throw pre('busy', 'שליחה אחרת באמצע. נסו שוב בעוד כמה דקות');
    tx.set(ref, { p: { at: now, rid: d.rid, m: d.m } }, { merge: true });
    return { x };
  });
  if (c.dup) return { ok: true, dup: true, sent: c.x.sent };
  let name = '';
  try { const b = await T.loadBiz(w.bizId); name = String((b && ((b.brand && b.brand.name) || b.name)) || '').slice(0, 80); } catch (e) { /* בלי שם */ }
  const text = `שלום,\nמצורפות שעות העבודה של עובדי התלוש לחודש ${mName(d.m)} (${d.n} עובדים), עם תוספות ובונוסים.\n${name}`;
  let r;
  try {
    r = await SND.sendMail(w.bizId, { to: c.x.to, subject: `שעות עובדים ${mName(d.m)}${name ? ' – ' + name : ''}`, text, replyTo: (request.auth.token && request.auth.token.email) || '', fromName: name, pdf, fileName: 'hours-' + d.m + '.pdf', by: uid, now }, opt.mail);
  } catch (e) { r = { ok: false, why: 'send' }; }
  const sent = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref), x = s.exists ? s.data() : {}, L = Object.assign({}, x.sent || {});
    if (r.ok) L[d.m] = { at: now, auto: d.auto, rid: d.rid };
    Object.keys(L).sort().slice(0, -KEEP).forEach((k) => { delete L[k]; });
    tx.set(ref, Object.assign({}, x, { sent: L, p: x.p && x.p.rid !== d.rid ? x.p : null }));
    return L;
  });
  logger.info('payAcc: send', { bizId: w.bizId, ok: !!r.ok, why: r.why || '', auto: d.auto, n: d.n });
  if (!r.ok) throw new HttpsError('unavailable', WHY[r.why] || 'המייל לא נשלח. נסו שוב.', { reason: 'mail-' + (r.why || 'send') });
  return { ok: true, sent };
}

// התראה אחת לחודש, מהיום שנבחר (ועד 10 ימים אחריו, אם נפל על שבת / חג)
async function tickBiz(bizId, now, o) {
  const db = T.tdb(), ref = db.doc('paycfg/acc'), day = TK.ymdOf(now), m = prevMon(curMon(now));
  if (TK.isRest(day)) return false;
  const go = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref), x = s.exists ? s.data() : null;
    if (!x || !x.to || x.rem === m || day.d < (x.day || 1) || day.d > (x.day || 1) + WINDOW) return null;
    // לא מזכירים חודש שנגמר לפני שההגדרות נשמרו לראשונה
    if (m < (x.since || '9999')) return null;
    tx.set(ref, { rem: m }, { merge: true });
    return x;
  });
  if (!go) return false;
  await require('./daily-rep')._core.pushMgrs(db, { uid: 'payacc', bizId }, 'pay' + m, '', Object.assign({}, o, { msg: { k: 'pay', id: 'pay' + m, title: 'שכר ' + mName(m), body: 'סיכום השכר מוכן. פתחו את האפליקציה כדי לראות כמה מזומן להביא' + (go.auto ? ', ולשלוח את השעות להנהלת החשבונות.' : '.') } }));
  return true;
}
async function runTick(opts) {
  const o = opts || {}, now = o.now || Date.now(), out = {};
  for (const biz of o.bizzes || await T.bizzesWith('tasks')) {
    if (biz.status !== 'active' || !T.bizPrefix(biz)) continue;
    try { out[biz.bizId] = await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => tickBiz(biz.bizId, now, o)); } catch (e) { logger.error('payAccTick: biz failed', { bizId: biz.bizId, name: e && e.name, code: e && e.code }); out[biz.bizId] = { error: true }; }
  }
  return out;
}
const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('payAcc failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.payAcc = onCall({ secrets: SND.MAIL_SECRETS, timeoutSeconds: 120, memory: '512MiB', maxInstances: 5 }, wrap((r) => payAcc(r)));
exports.payAccTick = onSchedule({ region: LEGACY_REGION, schedule: '0 9 * * *', timeZone: TK.TZ, timeoutSeconds: 300, memory: '256MiB' }, async () => { await runTick({}); });
Object.defineProperty(exports, '_core', { enumerable: false, value: { call: (o) => wrap((r) => payAcc(r, o)), runTick, prevMon } });
