'use strict';
// 29.11.2026 (גיטי עונה לצוות על האפליקציה): secAppQ – התור של נתי (מנהל־על בלבד, לכל העסקים).
// שאלות פתוחות ובקשות לשינוי שאנשי צוות שלחו לגיטי בווצאפ או במייל (secretary-staff.js). האוסף sec_appq בשורש – אין לו כלל Firestore,
// ולכן נסגר בכלל האחרון: קריאה וכתיבה רק דרך הפונקציה הזו, שבודקת superadmins/{uid}.
// op: list | img {id} | inv {id, n} (צילום → תור החשבוניות של העסק) | answer {id, text} | decide {id, ok, note?} | close {id} | resend {id}
//   answer – שאלה פתוחה: התשובה נשלחת לשואל בערוץ שבו פנה (ווצאפ מחוץ ל-24 שעות – 'window', לא נשלח).
//   decide – בקשה: אישור → רשומה חדשה ב-appreq של העסק בסטטוס "בטיפול" (doing) עם הצילומים, והודעה לשולח; דחייה → הודעה לשולח.
//   close – סגירה בלי הודעה. resend – שליחה חוזרת של ההודעה ששמורה (רק כשלא נשלחה).
// רשומות קיימות לא משתנות: appreq מקבל רשומה חדשה בלבד.
// סבב שינוי 2 (29.11):
//   op:'fwd' {id} – מנהל העסק (לא רק מנהל־על) מעביר בקשה מ-appreq של העסק לתור של נתי ("שלח לנתי"). פריט אחד לכל בקשה (מזהה קבוע),
//     עם הטקסט, הצילומים ופרטי הקשר שנשמרו בצד השרת (sec_stq/a{id}); הבקשה מסומנת fw/fwBy (שדות חדשים). בפריט: ar0 = מזהה הבקשה.
//     החלטה על פריט כזה מעדכנת את הסטטוס של אותה בקשה (doing / rej) במקום ליצור רשומה חדשה.
//   הפתיחה בהודעות – לפי "שם המזכירה" / "המזכירה של" של העסק (S.helloOf). פריט מהצ'אט באפליקציה (ch:'app') – התשובה מגיעה למנהל כהתראה במזכירה.

// 1.12.2026 (גיטי – בקשות שלא בוצעו): op:'unmet' {st?:'open'|'all'} – רשימת sec_unmet (בקשות שמנהלים כתבו לגיטי בצ'אט באפליקציה והיא סירבה בפועל:
//   noFeature / offTopic / toolDenied / notAvail – secretary.js). נשמרות 180 יום: בכל טעינה נמחקות עד 100 רשומות ישנות מ-180 יום (החלטת בעל העסק 5).
//   op:'unmetClose' {id} – סימון "טופל" (st:'closed'). מנהל־על בלבד, כמו כל שאר הפעולות כאן.
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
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
    t: x.t || 0, upd: x.upd || 0, ans: x.ans || '', note: x.note || '', sent: x.sent || '', ar: x.ar || '', at: x.ansAt || 0, fw: !!x.ar0,
    ...(x.k === 'mr' ? { mr: x.mr || '', mrSt: x.mrSt || '', typ: x.typ || '' } : {}) };
}
async function inBiz(bizId, fn) {
  const biz = await T.loadBiz(bizId);
  if (!biz) return null;
  return T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => fn(T.tdb(), biz));
}
// שליחה לשולח בערוץ שלו, בתוך העסק. o.send / o.token / o.mail – בדיקות בלבד
async function reply(x, body, now, o) {
  if (x.ch === 'app') { // סבב שינוי 2: מהצ'אט באפליקציה – התראה במזכירה למנהל ששאל (רק לו)
    const n = await inBiz(x.biz, (db) => require('./secretary-wa')._core.notifyMgrs(db, 'saq|' + (x.id || x.t), S.forBiz('תשובה מנתי על הבקשה שלך', x.biz), body, now, x.uid)).catch(() => 0);
    return n ? 'sent' : 'off';
  }
  if (!x.ch || !x.to) return 'off'; // בקשה שהועברה מהאפליקציה בלי ערוץ חוזר
  const r = await inBiz(x.biz, (db) => (x.ch === 'wa' ? require('./secretary-wa')._core.appqReply(db, x, body, now, o) : (o.mail || require('./secretary-google')._core.appqReply)(db, x, body, now, o)));
  return r || 'off';
}
// הפתיחה של העסק של הפריט ("היי, כאן <שם>, המזכירה של <מנהל>")
async function helloFor(bizId) {
  const h = await inBiz(bizId, async (db) => { const c = await db.doc('sec_cfg/main').get(); return S.helloOf(c.exists ? c.data() : null, bizId); }).catch(() => null);
  return h || S.helloOf(null, bizId);
}
// בקשה שהועברה מ-appreq (ar0): עדכון הסטטוס של אותה בקשה. מחזיר את המזהה, או '' אם הבקשה כבר לא קיימת
async function arSet(x, st, note, by, now) {
  const r = await inBiz(x.biz, async (db) => {
    await db.doc('appreq/' + x.ar0).update({ st, stBy: S.forBiz('נתי', x.biz), stAt: now, note: String(note || '').slice(0, 300) });
    await getFirestore().collection(x.biz === T.BIZ0 ? 'audit' : `b/${x.biz}/audit`).doc().set({ by, t: now, act: 'secAppQ', note: 'appreq:' + x.ar0 + ':' + st });
    return x.ar0;
  });
  return r || '';
}
// "שלח לנתי" – מנהל העסק מעביר בקשה מ-appreq לתור של נתי
const AR_RE = /^[A-Za-z0-9_-]{1,64}$/;
async function fwd(request, input, o) {
  const who = await requireStaff(request, { feature: 'requests' });
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול להעביר בקשה לנתי', { reason: 'manager-only' });
  const id = typeof input.id === 'string' && AR_RE.test(input.id) ? input.id : '';
  if (!id) throw bad('bad-id', 'מזהה לא תקין');
  const db = T.tdb(), fs = getFirestore(), now = Date.now();
  const arRef = db.doc('appreq/' + id);
  const [as, cs] = await Promise.all([arRef.get(), db.doc('sec_stq/a' + id).get()]);
  if (!as.exists) throw new HttpsError('not-found', 'הבקשה לא נמצאה', { reason: 'not-found' });
  const a = as.data();
  if (a.fw) return { ok: true, dup: true, fw: a.fw };
  // תיקון בודק (סבב 1, ליקוי 1): פרטי החזרה רק אם הם שייכים לבקשה הזו בדיוק – נוצרה ע"י המזכירה, אותו שולח ואותו זמן יצירה.
  // בקשה שנמחקה ונוצרה מחדש באותו מזהה – בלי ערוץ חוזר (לא שולחים לעובד אחר)
  const c0 = cs.exists && cs.get('arc') && typeof cs.get('arc') === 'object' ? cs.get('arc') : null;
  const c = c0 && a.src === 'sec' && c0.uid === a.uid && Number(cs.get('t')) === Number(a.t) ? c0 : {};
  // המזהה כולל את זמן היצירה – בקשה חדשה באותו מזהה מקבלת פריט חדש
  const qid = 'f' + require('node:crypto').createHash('sha256').update(who.bizId + '|' + id + '|' + (Number(a.t) || 0), 'utf8').digest('hex').slice(0, 30);
  const ref = fs.doc('sec_appq/' + qid);
  const doc = { biz: who.bizId, bizName: String((who.biz && who.biz.name) || '').slice(0, 60), ch: ['wa', 'mail'].includes(c.ch) ? c.ch : '', to: typeof c.to === 'string' ? c.to.slice(0, 300) : '',
    name: S.clean(a.by || '', 80), uid: typeof a.uid === 'string' ? a.uid : '', role: c.role === 'admin' ? 'admin' : 'worker', k: 'req', txt: S.clean(a.txt || '', S.TXT_MAX), more: [], ni: 0, st: 'open',
    t: now, upd: now, in: typeof c.in === 'string' ? c.in : '', ar0: id, fwBy: who.uid };
  for (const f of ['box', 'thr', 'mid', 'subj', 'pnid']) if (typeof c[f] === 'string' && c[f]) doc[f] = c[f].slice(0, 300);
  // תיקון בודק: לחיצה חוזרת אחרי כשל באמצע – ממשיכים את אותו פריט (בלי כפילות) עד שהבקשה מסומנת fw
  let fresh = true;
  try { await ref.create(doc); } catch (e) {
    if (!(e && (e.code === 6 || /ALREADY_EXISTS/.test(String(e.message))))) throw e;
    fresh = false;
  }
  if (o.fwFail) throw new Error('test'); // בדיקות בלבד: כשל אחרי יצירת הפריט
  const cur = fresh ? 0 : Number((await ref.get()).get('ni')) || 0;
  if (!cur) {
    // הצילומים של הבקשה (כמו באפליקציה: PAGES מפוצל ל-p/{k}) → img/{n} של הפריט
    let all = '';
    for (let k = 0; k < Math.min(Number(a.np) || 0, NP_MAX); k++) { const p = await arRef.collection('p').doc(String(k)).get(); all += p.exists ? String(p.get('data') || '') : ''; }
    const imgs = S.unpack(all).filter(S.imgOk).slice(0, S.IMG_MAX);
    for (const [i, data] of imgs.entries()) await ref.collection('img').doc(String(i)).set({ data });
    if (imgs.length) await ref.update({ ni: imgs.length });
  }
  await arRef.update({ fw: now, fwBy: who.uid });
  await fs.collection(who.bizId === T.BIZ0 ? 'audit' : `b/${who.bizId}/audit`).doc().set({ by: who.uid, t: now, act: 'secAppQFwd', note: 'appreq:' + id + ':' + qid }).catch(() => {});
  if (fresh) await require('./secretary-staff')._core.pushSuper(qid, doc, o);
  return { ok: true, id: qid, fw: now };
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
    b.set(ar, { uid: x.uid || '', by: String(x.name || (x.role === 'admin' ? 'מנהל' : 'עובד')).slice(0, 100), txt, t: now, st: 'doing', np, stBy: S.forBiz('נתי', x.biz), stAt: now, note: String(note || '').slice(0, 300), src: 'sec', sq: ref.id });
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
  if (request.data && request.data.op === 'fwd') return fwd(request, inputObject(request), request._t || {}); // סבב שינוי 2: מנהל העסק
  if (!(await T.isSuper(uid))) throw new HttpsError('permission-denied', 'הפעולה מותרת למנהל המערכת בלבד', { reason: 'not-superadmin' });
  const input = inputObject(request);
  const o = request._t || {}; // בדיקות בלבד (קריאה בתוך התהליך)
  // 29.11.2026 (בקשות מנהלים, שלב 2): op:'mr' {biz, id, act, v, ...} – פעולות בעל העסק על שיחת בירור (secretary-mrq.js): get / preview / ownReply / ready / setTyp
  //   שלב 3: approve / back / rej / stop / resume / resend / conv
  if (input.op === 'mr') return require('./secretary-mrq')._core.appq(uid, input, o);
  if (input.op === 'unmet' || input.op === 'unmetClose') return unmetOp(uid, input);
  const op = ['list', 'img', 'inv', 'answer', 'decide', 'close', 'resend'].includes(input.op) ? input.op : '';
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const fs = getFirestore();
  if (op === 'list') {
    // בקשות מנהלים, שלב 4: פריטי k:'mr' (מראה של sec_mrq) – רק לגרסת אפליקציה שמבקשת אותם (mr:true). גרסה ישנה לא מקבלת אותם (אין לה איך לטפל בהם)
    const s = await fs.collection('sec_appq').orderBy('t', 'desc').limit(300).get();
    return { ok: true, L: s.docs.filter((d) => input.mr === true || d.get('k') !== 'mr').map((d) => out(d.id, d.data())) };
  }
  const id = typeof input.id === 'string' && ID_RE.test(input.id) ? input.id : '';
  if (!id) throw bad('bad-id', 'מזהה לא תקין');
  const ref = fs.doc('sec_appq/' + id);
  const s0 = await ref.get();
  if (!s0.exists) throw new HttpsError('not-found', 'הפנייה לא נמצאה', { reason: 'not-found' });
  if (op === 'img') {
    const L = [], meta = [];
    for (let i = 0; i < Math.min(Number(s0.get('ni')) || 0, S.IMG_MAX); i++) { const s = await ref.collection('img').doc(String(i)).get(); if (s.exists && S.imgOk(s.get('data'))) { L.push(s.get('data')); meta.push({ n: i, inv: typeof s.get('inv') === 'string' ? s.get('inv') : '' }); } }
    return { ok: true, imgs: L, meta };
  }
  if (op === 'inv') {
    // בקשת המשתמש (29.11, אחרי סבב שינוי 2): צילום מהפריט → תור החשבוניות (sec_inv) של העסק של הפריט, דרך INV.ingest הקיים.
    // הצילום נשאר בפריט ומסומן inv (מזהה הכרטיס). לחיצה חוזרת – אותו כרטיס (מסומן כבר, ו-ingest מזהה קובץ זהה לפי התוכן)
    const n = Number.isInteger(input.n) && input.n >= 0 && input.n < S.IMG_MAX ? input.n : -1;
    if (n < 0) throw bad('bad-n', 'צילום לא תקין');
    const iRef = ref.collection('img').doc(String(n));
    const is = await iRef.get();
    if (!is.exists || !S.imgOk(is.get('data'))) throw new HttpsError('not-found', 'הצילום לא נמצא', { reason: 'not-found' });
    if (typeof is.get('inv') === 'string' && is.get('inv')) return { ok: true, dup: true, inv: is.get('inv') };
    const x = s0.data(), now = Date.now();
    const data = is.get('data'), mime = /^data:image\/(\w+);/.exec(data)[1];
    const buf = Buffer.from(data.slice(data.indexOf(',') + 1), 'base64');
    const r = await inBiz(x.biz, (db) => require('./secretary-inv')._core.ingest(db, { ch: x.ch === 'mail' ? 'mail' : 'wa', from: x.to || '', name: x.name || '', inId: 'saq_' + id, idx: n, fn: 'gitti-' + id.slice(0, 8) + '-' + (n + 1) + '.' + (mime === 'jpeg' ? 'jpg' : mime), buf, now }));
    if (!r || !r.id) throw new HttpsError('failed-precondition', 'העסק לא נמצא', { reason: 'no-biz' });
    await iRef.update({ inv: r.id, invAt: now, invBy: uid });
    await fs.collection(x.biz === T.BIZ0 ? 'audit' : `b/${x.biz}/audit`).doc().set({ by: uid, t: now, act: 'secAppQInv', note: (id + ':' + n + ':' + r.id).slice(0, 300) }).catch(() => {});
    return { ok: true, inv: r.id, dup: !!r.dup };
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
    k = 'req'; body = S.forBiz(TXT[input.ok ? 'ok' : 'rej'], s0.get('biz')) + (note ? '\n' + note : ''); up = { st: input.ok ? 'ok' : 'rej', note }; // מחוץ ללארג' פעמי – "מפתח האפליקציה"
  } else if (op === 'close') {
    up = { st: 'closed' };
  }
  if (op === 'resend') {
    const x = s0.data();
    if (!x.msg || x.sent === 'sent') throw new HttpsError('failed-precondition', 'אין הודעה לשליחה חוזרת', { reason: 'no-resend' });
    const sent = await reply(Object.assign({ id }, x), x.msg, now, o);
    await ref.update({ sent, upd: now });
    return { ok: true, item: out(id, Object.assign({}, x, { sent })) };
  }
  // תפיסה חד־פעמית: רק פנייה פתוחה, ומהסוג הנכון (שאלה ↔ תשובה, בקשה ↔ החלטה). close – כל פנייה פתוחה
  const hi = body ? await helloFor(s0.get('biz')) : '';
  const x = await fs.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const v = s.exists ? s.data() : null;
    if (!v || v.st !== 'open') throw new HttpsError('failed-precondition', 'הפנייה כבר טופלה', { reason: 'not-open' });
    if (k && (v.k || 'q') !== k) throw new HttpsError('failed-precondition', k === 'q' ? 'זו בקשה לשינוי – אשרו או דחו' : 'זו שאלה – כתבו תשובה', { reason: 'bad-kind' });
    tx.update(ref, Object.assign({ upd: now, ansAt: now, ansBy: uid }, up, body ? { msg: hi + '\n\n' + body, sent: 'wait' } : {}));
    return v;
  });
  if (up.st === 'ok') {
    let ar = '';
    try { if (o.arFail) throw new Error('test'); ar = x.ar0 ? await arSet(x, 'doing', up.note, uid, now) : await toAppreq(ref, x, up.note, uid, now); } catch (e) { logger.error('secAppQ: appreq failed', { reason: (e && e.code) || 'error' }); }
    if (ar) await ref.update({ ar }); else await ref.update({ ar: '', arErr: true, msg: FieldValue.delete(), sent: FieldValue.delete() });
    up.ar = ar;
    if (!ar) body = ''; // סבב 2: הרשומה לא נוצרה – לא מודיעים לשולח "אושרה" (נתי רואה "תקלה" בכרטיס)
  }
  if (up.st === 'rej' && x.ar0) await arSet(x, 'rej', up.note, uid, now).catch((e) => logger.warn('secAppQ: appreq status failed', { reason: (e && e.code) || 'error' }));
  let sent = '';
  if (body) { sent = await reply(Object.assign({ id }, x), hi + '\n\n' + body, now, o); await ref.update({ sent }); }
  await unhook(x, id);
  await fs.collection(`b/${x.biz}/audit`).doc().set({ by: uid, t: now, act: 'secAppQ', note: (op + ':' + id + ':' + (up.st || '') + (sent ? ':' + sent : '')).slice(0, 500) }).catch(() => {});
  return { ok: true, item: out(id, Object.assign({}, x, up, { sent, ansAt: now })) };
}

// ---------- בקשות שגיטי לא ביצעה (sec_unmet) – נקרא רק אחרי T.isSuper ----------
const UNMET_KEEP = 180 * 864e5;
const unmetOut = (id, x) => ({ id, t: Number(x.t) || 0, biz: String(x.biz || ''), bizName: String(x.bizName || ''), name: String(x.name || ''), text: String(x.text || ''),
  why: Array.isArray(x.why) ? x.why.slice(0, 6).map(String) : [], tools: Array.isArray(x.tools) ? x.tools.slice(0, 10).map(String) : [], st: x.st === 'closed' ? 'closed' : 'open' });
async function unmetOp(uid, input) {
  const fs = getFirestore(), now = Date.now();
  if (input.op === 'unmetClose') {
    const id = typeof input.id === 'string' && ID_RE.test(input.id) ? input.id : '';
    if (!id) throw bad('bad-id', 'מזהה לא תקין');
    const ref = fs.doc('sec_unmet/' + id);
    const s = await ref.get();
    if (!s.exists) throw new HttpsError('not-found', 'הרשומה לא נמצאה', { reason: 'not-found' });
    if (s.get('st') !== 'closed') await ref.update({ st: 'closed', cAt: now, cBy: uid });
    return { ok: true, item: unmetOut(id, Object.assign({}, s.data(), { st: 'closed' })) };
  }
  // ניקוי: רשומות ישנות מ-180 יום (עד 100 בכל טעינה). כשל – הרשימה עדיין נטענת
  try {
    const old = await fs.collection('sec_unmet').where('t', '<', now - UNMET_KEEP).limit(100).get();
    if (old.size) { const b = fs.batch(); old.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
  } catch (e) { logger.warn('secAppQ: unmet cleanup failed', { reason: (e && e.code) || 'error' }); }
  // סבב בדיקה 1: "פתוחות" – סינון בשאילתה עצמה (שוויון בשדה אחד, בלי אינדקס מורכב) לפני ההגבלה, ומיון כאן; "הכול" – 200 האחרונות
  const s = input.st === 'all' ? await fs.collection('sec_unmet').orderBy('t', 'desc').limit(200).get() : await fs.collection('sec_unmet').where('st', '==', 'open').limit(500).get();
  const L = s.docs.map((d) => unmetOut(d.id, d.data())).filter((x) => x.t >= now - UNMET_KEEP && (input.st === 'all' || x.st === 'open')).sort((p, q) => q.t - p.t).slice(0, 200);
  return { ok: true, L };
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
Object.defineProperty(exports, '_core', { enumerable: false, value: { secAppQ, reply, toAppreq, unmetOp, call: wrap('secAppQ', secAppQ) } });
