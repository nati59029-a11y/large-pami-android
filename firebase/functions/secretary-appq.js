'use strict';
// 29.11.2026 (גיטי עונה לצוות על האפליקציה): secAppQ – התור של נתי (מנהל־על בלבד, לכל העסקים).
// שאלות פתוחות ובקשות לשינוי שאנשי צוות שלחו לגיטי בווצאפ או במייל (secretary-staff.js). האוסף sec_appq בשורש – אין לו כלל Firestore,
// ולכן נסגר בכלל האחרון: קריאה וכתיבה רק דרך הפונקציה הזו, שבודקת superadmins/{uid}.
// op: list | img {id} | answer {id, text} | decide {id, ok, note?} | close {id} | resend {id}
//   answer – שאלה פתוחה: התשובה נשלחת לשואל בערוץ שבו פנה (ווצאפ מחוץ ל-24 שעות – 'window', לא נשלח).
//   decide – בקשה: אישור → רשומה חדשה ב-appreq של העסק בסטטוס "בטיפול" (doing) עם הצילומים, והודעה לשולח; דחייה → הודעה לשולח.
//   close – סגירה בלי הודעה. resend – שליחה חוזרת של ההודעה ששמורה (רק כשלא נשלחה).
// רשומות קיימות לא משתנות: appreq מקבל רשומה חדשה בלבד.

const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const S = require('./lib/sec-staff');

const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const ID_RE = /^[A-Za-z0-9]{10,40}$/;
const CH = 700000, NP_MAX = 8;
const TXT = { ok: 'הבקשה שלך אושרה ועברה לתיקוני האפליקציה.', rej: 'בדקתי עם נתי – כרגע לא נוכל לבצע את הבקשה.' };

const show = (x) => (x.ch === 'wa' ? require('./lib/sec-wa').waShow(x.to) : String(x.to || ''));
function out(id, x) {
  return { id, biz: x.biz || '', bizName: x.bizName || '', ch: x.ch || '', to: show(x), name: x.name || '', role: x.role || '', k: x.k || 'q', txt: x.txt || '',
    more: Array.isArray(x.more) ? x.more.slice(0, S.MORE_MAX).map((m) => ({ t: Number(m.t) || 0, text: String(m.text || '') })) : [], ni: Number(x.ni) || 0, st: x.st || 'open',
    t: x.t || 0, upd: x.upd || 0, ans: x.ans || '', note: x.note || '', sent: x.sent || '', ar: x.ar || '', at: x.ansAt || 0 };
}
async function inBiz(bizId, fn) {
  const biz = await T.loadBiz(bizId);
  if (!biz) return null;
  return T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => fn(T.tdb(), biz));
}
// שליחה לשולח בערוץ שלו, בתוך העסק. o.send / o.token / o.mail – בדיקות בלבד
async function reply(x, body, now, o) {
  const r = await inBiz(x.biz, (db) => (x.ch === 'wa' ? require('./secretary-wa')._core.appqReply(db, x, body, now, o) : (o.mail || require('./secretary-google')._core.appqReply)(db, x, body, now, o)));
  return r || 'off';
}
async function unhook(x, id) {
  await inBiz(x.biz, async (db) => {
    const ref = db.doc('sec_stq/' + S.keyOf(x.ch, x.to));
    await db.runTransaction(async (tx) => { const s = await tx.get(ref); if (s.exists && s.get('q') === id) tx.update(ref, { q: FieldValue.delete(), qUntil: FieldValue.delete() }); });
  }).catch(() => {});
}
// בקשה מאושרת → appreq של העסק (רשומה חדשה), עם הטקסט, ההודעות הנוספות והצילומים (כמו באפליקציה: 'PAGES:[...]' מפוצל ל-p/{k})
async function toAppreq(ref, x, note, by, now) {
  const imgs = [];
  for (let i = 0; i < Math.min(Number(x.ni) || 0, S.IMG_MAX); i++) { const s = await ref.collection('img').doc(String(i)).get(); if (s.exists && S.imgOk(s.get('data'))) imgs.push(s.get('data')); }
  let all = imgs.length ? 'PAGES:' + JSON.stringify(imgs) : '';
  while (imgs.length && Math.ceil(all.length / CH) > NP_MAX) { imgs.pop(); all = imgs.length ? 'PAGES:' + JSON.stringify(imgs) : ''; }
  const np = Math.ceil(all.length / CH);
  const txt = [x.txt].concat((x.more || []).map((m) => m.text)).filter(Boolean).join('\n').slice(0, 2000) || '(בלי טקסט)';
  const r = await inBiz(x.biz, async (db) => {
    const ar = db.collection('appreq').doc();
    const b = db.batch();
    b.set(ar, { uid: x.uid || '', by: String(x.name || (x.role === 'admin' ? 'מנהל' : 'עובד')).slice(0, 100), txt, t: now, st: 'doing', np, stBy: 'נתי', stAt: now, note: String(note || '').slice(0, 300), src: 'sec', sq: ref.id });
    for (let k = 0; k < np; k++) b.set(ar.collection('p').doc(String(k)), { data: all.slice(k * CH, (k + 1) * CH) });
    b.set(getFirestore().collection(`b/${x.biz}/audit`).doc(), { by, t: now, act: 'secAppQ', note: 'appreq:' + ar.id });
    await b.commit();
    return ar.id;
  });
  return r || '';
}

async function secAppQ(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw new HttpsError('permission-denied', 'הפעולה מותרת למנהל המערכת בלבד', { reason: 'not-superadmin' });
  const input = inputObject(request);
  const o = request._t || {}; // בדיקות בלבד (קריאה בתוך התהליך)
  const op = ['list', 'img', 'answer', 'decide', 'close', 'resend'].includes(input.op) ? input.op : '';
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const fs = getFirestore();
  if (op === 'list') {
    const s = await fs.collection('sec_appq').orderBy('t', 'desc').limit(300).get();
    return { ok: true, L: s.docs.map((d) => out(d.id, d.data())) };
  }
  const id = typeof input.id === 'string' && ID_RE.test(input.id) ? input.id : '';
  if (!id) throw bad('bad-id', 'מזהה לא תקין');
  const ref = fs.doc('sec_appq/' + id);
  const s0 = await ref.get();
  if (!s0.exists) throw new HttpsError('not-found', 'הפנייה לא נמצאה', { reason: 'not-found' });
  if (op === 'img') {
    const L = [];
    for (let i = 0; i < Math.min(Number(s0.get('ni')) || 0, S.IMG_MAX); i++) { const s = await ref.collection('img').doc(String(i)).get(); if (s.exists && S.imgOk(s.get('data'))) L.push(s.get('data')); }
    return { ok: true, imgs: L };
  }
  const now = Date.now();
  let k = '', body = '', up = {};
  if (op === 'answer') {
    const text = S.clean(input.text, 1500);
    if (!text) throw bad('bad-text', 'כתבו תשובה');
    k = 'q'; body = text; up = { st: 'ans', ans: text };
  } else if (op === 'decide') {
    if (typeof input.ok !== 'boolean') throw bad('bad-ok', 'אישור או דחייה');
    const note = S.clean(input.note || '', 300);
    k = 'req'; body = TXT[input.ok ? 'ok' : 'rej'] + (note ? '\n' + note : ''); up = { st: input.ok ? 'ok' : 'rej', note };
  } else if (op === 'close') {
    up = { st: 'closed' };
  }
  if (op === 'resend') {
    const x = s0.data();
    if (!x.msg || x.sent === 'sent') throw new HttpsError('failed-precondition', 'אין הודעה לשליחה חוזרת', { reason: 'no-resend' });
    const sent = await reply(x, x.msg, now, o);
    await ref.update({ sent, upd: now });
    return { ok: true, item: out(id, Object.assign({}, x, { sent })) };
  }
  // תפיסה חד־פעמית: רק פנייה פתוחה, ומהסוג הנכון (שאלה ↔ תשובה, בקשה ↔ החלטה). close – כל פנייה פתוחה
  const x = await fs.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const v = s.exists ? s.data() : null;
    if (!v || v.st !== 'open') throw new HttpsError('failed-precondition', 'הפנייה כבר טופלה', { reason: 'not-open' });
    if (k && (v.k || 'q') !== k) throw new HttpsError('failed-precondition', k === 'q' ? 'זו בקשה לשינוי – אשרו או דחו' : 'זו שאלה – כתבו תשובה', { reason: 'bad-kind' });
    tx.update(ref, Object.assign({ upd: now, ansAt: now, ansBy: uid }, up, body ? { msg: S.HELLO + '\n\n' + body, sent: 'wait' } : {}));
    return v;
  });
  if (up.st === 'ok') {
    let ar = '';
    try { if (o.arFail) throw new Error('test'); ar = await toAppreq(ref, x, up.note, uid, now); } catch (e) { logger.error('secAppQ: appreq failed', { reason: (e && e.code) || 'error' }); }
    if (ar) await ref.update({ ar }); else await ref.update({ ar: '', arErr: true, msg: FieldValue.delete(), sent: FieldValue.delete() });
    up.ar = ar;
    if (!ar) body = ''; // סבב 2: הרשומה לא נוצרה – לא מודיעים לשולח "אושרה" (נתי רואה "תקלה" בכרטיס)
  }
  let sent = '';
  if (body) { sent = await reply(x, S.HELLO + '\n\n' + body, now, o); await ref.update({ sent }); }
  await unhook(x, id);
  await fs.collection(`b/${x.biz}/audit`).doc().set({ by: uid, t: now, act: 'secAppQ', note: (op + ':' + id + ':' + (up.st || '') + (sent ? ':' + sent : '')).slice(0, 500) }).catch(() => {});
  return { ok: true, item: out(id, Object.assign({}, x, up, { sent, ansAt: now })) };
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`secretary-appq: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const SECRETS = [require('./secretary-wa')._core.WA_ACCESS_TOKEN, ...require('./secretary-google')._core.SECRETS];
exports.secAppQ = onCall({ secrets: SECRETS, timeoutSeconds: 120 }, wrap('secAppQ', secAppQ));
Object.defineProperty(exports, '_core', { enumerable: false, value: { secAppQ, reply, toAppreq, call: wrap('secAppQ', secAppQ) } });
