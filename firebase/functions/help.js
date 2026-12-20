'use strict';
// עזרה ויצירת קשר (שלב 5ב, 20.12.2026; החלטה 35): טופס פנייה בתוך האפליקציה (נושא, תיאור, צילום מסך לא חובה) – נשמר בשרת
// ומופיע למנהל־על במסך העסקים. האוסף helpreq בשורש, שרת בלבד (אין לו כלל ב-firestore.rules – הכלל הסוגר חוסם כל גישה מהאפליקציה);
// בכלי ההעברה – SHARED (כמו onb/onbq). helpreq/rl_{uid} = מונה קצב (שעה / יום) של המשתמש.
//   helpApi – op: send (כל משתמש מחובר בעסק: מנהל / עובד / מנהל־על) | list | get | done (מנהל־על בלבד).
//   מגבלת קצב: 5 פניות בשעה ו-15 ביום למשתמש. עסק הדגמה לא שולח פניות.
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');

const PER_HOUR = 5, PER_DAY = 15;
const SUBJ_MAX = 80, BODY_MAX = 2000, SHOT_MAX = 400000;
const SHOT_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const onlyKeys = (input, keys) => { if (!Object.keys(input).every((k) => keys.includes(k))) throw bad('bad-input', 'שדה לא מוכר'); };
const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, max);

async function requireSuper(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw new HttpsError('permission-denied', 'הפעולה מותרת למנהל המערכת בלבד', { reason: 'not-superadmin' });
  return uid;
}

async function take(db, uid, now) {
  const ref = db.doc('helpreq/rl_' + uid);
  const hk = Math.floor(now / 3600000), dk = Math.floor(now / 86400000);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const hn = s.exists && s.get('hk') === hk ? s.get('hn') || 0 : 0;
    const dn = s.exists && s.get('dk') === dk ? s.get('dn') || 0 : 0;
    if (hn >= PER_HOUR || dn >= PER_DAY) return false;
    tx.set(ref, { kind: 'rl', hk, hn: hn + 1, dk, dn: dn + 1 });
    return true;
  });
}

async function opSend(request, input) {
  onlyKeys(input, ['op', 'subject', 'body', 'shot', 'bizId']);
  const w = await requireStaff(request);
  if (require('./lib/demo-core').isDemoBiz(w.bizId)) throw new HttpsError('failed-precondition', 'בעסק הדגמה לא שולחים פניות.', { reason: 'demo-no-send' });
  const subject = clean(input.subject, SUBJ_MAX), body = clean(input.body, BODY_MAX);
  if (!subject) throw bad('no-subject', 'כתבו נושא לפנייה');
  if (body.length < 5) throw bad('no-body', 'תארו במילים מה קרה');
  let shot = '';
  if (input.shot !== undefined && input.shot !== null && input.shot !== '') {
    if (typeof input.shot !== 'string' || input.shot.length > SHOT_MAX || !SHOT_RE.test(input.shot)) throw bad('bad-shot', 'צילום המסך לא תקין או גדול מדי');
    shot = input.shot;
  }
  const db = getFirestore(), now = Date.now();
  if (!(await take(db, w.uid, now))) throw new HttpsError('resource-exhausted', 'שלחתם הרבה פניות. נסו שוב מאוחר יותר.', { reason: 'rate' });
  const ref = db.collection('helpreq').doc();
  const email = clean(request.auth && request.auth.token && request.auth.token.email, 120);
  await ref.set({ kind: 'req', bizId: w.bizId, bizName: clean(w.biz && w.biz.name, 60), uid: w.uid, role: w.role, email, subject, body, hasShot: !!shot, shot, st: 'open', at: now });
  return { ok: true, id: ref.id };
}

const pub = (s) => { const d = s.data(); return { id: s.id, bizId: d.bizId, bizName: d.bizName || '', role: d.role, email: d.email || '', subject: d.subject, body: d.body, hasShot: !!d.hasShot, st: d.st, at: d.at, doneAt: d.doneAt || null }; };

async function opList() {
  const db = getFirestore();
  const F = ['bizId', 'bizName', 'role', 'email', 'subject', 'body', 'hasShot', 'st', 'at', 'doneAt'];
  const [o, d] = await Promise.all([
    db.collection('helpreq').where('kind', '==', 'req').where('st', '==', 'open').select(...F).limit(300).get(),
    db.collection('helpreq').where('kind', '==', 'req').where('st', '==', 'done').select(...F).limit(100).get(),
  ]);
  const open = o.docs.map(pub).sort((a, b) => b.at - a.at);
  const done = d.docs.map(pub).sort((a, b) => (b.doneAt || b.at) - (a.doneAt || a.at)).slice(0, 30);
  return { ok: true, open, done };
}

async function api(request) {
  const input = inputObject(request);
  const op = input.op;
  if (op === 'send') return opSend(request, input);
  const by = await requireSuper(request);
  const db = getFirestore();
  if (op === 'list') { onlyKeys(input, ['op']); return opList(); }
  const idOk = (v) => typeof v === 'string' && /^[A-Za-z0-9]{20}$/.test(v);
  if (op === 'get') {
    onlyKeys(input, ['op', 'id']);
    if (!idOk(input.id)) throw bad('bad-id', 'מזהה לא תקין');
    const s = await db.doc('helpreq/' + input.id).get();
    if (!s.exists || s.get('kind') !== 'req') throw new HttpsError('not-found', 'הפנייה לא נמצאה', { reason: 'no-req' });
    return { ok: true, req: pub(s), shot: s.get('shot') || '' };
  }
  if (op === 'done') {
    onlyKeys(input, ['op', 'id', 'done']);
    if (!idOk(input.id) || typeof input.done !== 'boolean') throw bad('bad-id', 'מזהה לא תקין');
    const ref = db.doc('helpreq/' + input.id);
    const s = await ref.get();
    if (!s.exists || s.get('kind') !== 'req') throw new HttpsError('not-found', 'הפנייה לא נמצאה', { reason: 'no-req' });
    await ref.update(input.done ? { st: 'done', doneAt: Date.now(), doneBy: by } : { st: 'open', doneAt: null, doneBy: null });
    return { ok: true, st: input.done ? 'done' : 'open' };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}

const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('help: failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.helpApi = onCall({ memory: '256MiB' }, wrap(api));
Object.defineProperty(exports, '_core', { enumerable: false, value: { api: wrap(api), take, PER_HOUR, PER_DAY } });
