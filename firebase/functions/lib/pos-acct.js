'use strict';
// קופה – "משתמש קופה למחשב (בלי מייל)" (15.12.2026, בקשת בעל החנות). מנהל־על בלבד, דרך posAuth:
//   op 'acList'                          → { accts: [{ uid, user, name, at }] } – חשבונות הקופה הפעילים בעסק הנוכחי.
//   op 'acAdd',  { user?, name?, pass? } → { ok, uid, user, email, pass } – חשבון Auth חדש עם מייל סינתטי שלא מקבל דואר
//                                           (<user>@pos.largepami.invalid; ‎.invalid שמור ב-RFC 2606), אומת מראש (emailVerified) כדי שאף זרימה לא תבקש אישור במייל.
//                                           user ריק = kupa-<6 תווים>. pass ריק = סיסמה שנוצרת בשרת (xxxx-xxxx-xxxx). הסיסמה חוזרת פעם אחת בלבד ולא נשמרת.
//                                           נרשם כעובד רגיל בדיוק כמו addStaff (staff + users), עם perms מלאה: רק pos דלוק – כל שאר המתגים כבויים במפורש
//                                           (גם expR/expW/incW/sup/ord, שבלי perms היו דלוקים כברירת מחדל). סימון: staff.kupa = true, staff.user = שם המשתמש.
//   op 'acPass', { uid, pass? }          → { ok, uid, user, pass } – סיסמה חדשה (החיבורים הקיימים מבוטלים).
//   op 'acDel',  { uid }                 → { ok, uid } – הסרה כמו השבתת עובד (setStaffActive): staff/users active:false, והחשבון ב-Auth מושבת
//                                           והחיבורים מבוטלים. לא נמחק דבר (ההיסטוריה של המכירות נשארת).
// acPass / acDel פועלים רק על חשבון קופה (staff.kupa === true, מייל ‎.invalid, users.bizId = העסק הנוכחי) – לא על עובד רגיל.
// כל פעולה נרשמת ב-b/{bizId}/audit (כמו פעולות הניהול ב-business.js) וב-poslog (acct-add / acct-pass / acct-del). אף פעם לא נשלח מייל.
// שגיאות (details.reason): not-superadmin, bad-input, bad-user, weak-pass, user-taken, no-acct.

const crypto = require('node:crypto');
const { getAuth } = require('firebase-admin/auth');
const { getFirestore } = require('firebase-admin/firestore');
const G = require('./pos-gate');
const R = require('./roles');

const DOM = 'pos.largepami.invalid';
const USER_RE = /^[a-z0-9][a-z0-9-]{2,23}$/;
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789'; // בלי i/l/o/0/1 – קל להקליד בלי להתבלבל
const isSynth = (e) => typeof e === 'string' && /@pos\.largepami\.invalid$/i.test(e.trim());
const rnd = (n) => Array.from({ length: n }, () => ABC[crypto.randomInt(ABC.length)]).join('');
const genPass = () => rnd(4) + '-' + rnd(4) + '-' + rnd(4);
const emailOf = (user) => user + '@' + DOM;
// כל מתגי ההרשאה כבויים במפורש, חוץ מ-pos (אותה צורה כמו cleanPerms ב-business.js: מפה מלאה)
const PERMS = () => Object.fromEntries(R.PERM_KEYS.map((k) => [k, k === 'pos']));

function passOf(v) {
  if (v === undefined || v === null || v === '') return genPass();
  // eslint-disable-next-line no-control-regex
  if (typeof v !== 'string' || v.length < 8 || v.length > 64 || /[\u0000-\u001f\u007f\s]/.test(v)) throw G.bad('weak-pass', 'סיסמה: 8 עד 64 תווים, בלי רווחים');
  return v;
}
function nameOf(v) {
  // eslint-disable-next-line no-control-regex
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim() : '';
  if (s.length > 60) throw G.bad('bad-input', 'השם עד 60 תווים');
  return s || 'קופה';
}
const audit = (b, bizId, by, act, note) => b.set(getFirestore().collection(`b/${bizId}/audit`).doc(), { by, t: Date.now(), act, note: String(note || '').slice(0, 500) });

async function acct(request, input) {
  const { who, db } = await G.gate(request, {});
  if (!who.superadmin) throw G.deny('not-superadmin', 'משתמש קופה – רק מנהל־על');
  require('./demo-core').demoDeny(who.bizId, 'demo-no-members', 'בעסק הדגמה אין חברים – גם לא משתמש קופה'); // 20.12.2026 (שלב 5ב): acAdd/acPass/acDel
  if (input.op === 'acList') return list(db);
  if (input.op === 'acAdd') return add(who, db, input);
  return change(who, db, input);
}

async function list(db) {
  const s = await db.collection('staff').where('kupa', '==', true).limit(100).get();
  const accts = s.docs.filter((d) => d.get('active') === true)
    .map((d) => ({ uid: d.id, user: d.get('user') || '', name: d.get('name') || '', at: d.get('addedAt') || null }))
    .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
  return { ok: true, accts };
}

async function add(who, db, input) {
  const chosen = input.user !== undefined && input.user !== null && input.user !== '';
  let user = chosen ? (typeof input.user === 'string' ? input.user.trim().toLowerCase() : '') : '';
  if (chosen && !USER_RE.test(user)) throw G.bad('bad-user', 'שם משתמש: 3 עד 24 תווים – אותיות באנגלית קטנות, ספרות ומקף');
  const pass = passOf(input.pass);
  const name = nameOf(input.name);
  const auth = getAuth();
  let rec = null;
  for (let i = 0; i < 6 && !rec; i++) {
    if (!chosen) user = 'kupa-' + rnd(6);
    try {
      rec = await auth.createUser({ email: emailOf(user), password: pass, emailVerified: true, disabled: false, displayName: name });
    } catch (e) {
      if (!e || e.code !== 'auth/email-already-exists') throw e;
      if (chosen) throw G.pre('user-taken', 'שם המשתמש הזה כבר תפוס. בחרו שם אחר');
    }
  }
  if (!rec) throw G.pre('user-taken', 'לא נמצא שם משתמש פנוי. נסו שוב');
  const uid = rec.uid, email = emailOf(user), now = Date.now();
  const root = getFirestore();
  const b = root.batch();
  // בדיוק כמו addStaff: staff/{uid} + users/{uid}; בלי טלפון (אין אדם מאחורי החשבון – המזכירה לא מזהה אותו)
  b.set(db.doc('staff/' + uid), { name, email, role: 'employee', active: true, addedAt: new Date(now).toISOString(), addedBy: who.uid, pushTokens: [], perms: PERMS(), rank: '', kupa: true, user });
  b.set(root.doc('users/' + uid), { bizId: who.bizId, role: 'worker', active: true, bizStatus: who.biz.status, email, createdAt: now });
  audit(b, who.bizId, who.uid, 'posAcctAdd', uid + ':' + user);
  b.set(db.collection('poslog').doc(), { k: 'acct-add', uid, user, by: who.uid, at: now });
  try { await b.commit(); } catch (e) {
    try { await auth.deleteUser(uid); } catch (e2) { /* החשבון נשאר בלי חברות בעסק – אין לו גישה */ }
    throw e;
  }
  return { ok: true, uid, user, email, pass };
}

async function change(who, db, input) {
  const uid = input.uid;
  if (typeof uid !== 'string' || !G.UID_RE.test(uid)) throw G.bad('bad-input', 'חשבון לא תקין');
  const root = getFirestore();
  const [s, u] = await Promise.all([db.doc('staff/' + uid).get(), root.doc('users/' + uid).get()]);
  const auth = getAuth();
  let rec = null;
  try { rec = await auth.getUser(uid); } catch (e) { if (!e || e.code !== 'auth/user-not-found') throw e; }
  if (!s.exists || s.get('kupa') !== true || !rec || !isSynth(rec.email) || (u.exists && u.get('bizId') !== who.bizId)) {
    throw G.nf('no-acct', 'משתמש הקופה לא נמצא בעסק');
  }
  const user = s.get('user') || String(rec.email).split('@')[0];
  const now = Date.now();
  if (input.op === 'acPass') {
    if (s.get('active') !== true) throw G.nf('no-acct', 'משתמש הקופה הוסר');
    const pass = passOf(input.pass);
    await auth.updateUser(uid, { password: pass, disabled: false });
    await auth.revokeRefreshTokens(uid);
    const b = root.batch();
    audit(b, who.bizId, who.uid, 'posAcctPass', uid + ':' + user);
    b.set(db.collection('poslog').doc(), { k: 'acct-pass', uid, user, by: who.uid, at: now });
    await b.commit();
    return { ok: true, uid, user, pass };
  }
  const b = root.batch();
  b.update(s.ref, { active: false });
  if (u.exists) b.update(u.ref, { active: false, bizStatus: who.biz.status });
  audit(b, who.bizId, who.uid, 'posAcctDel', uid + ':' + user);
  b.set(db.collection('poslog').doc(), { k: 'acct-del', uid, user, by: who.uid, at: now });
  await b.commit();
  await auth.updateUser(uid, { disabled: true });
  await auth.revokeRefreshTokens(uid);
  return { ok: true, uid };
}

module.exports = { acct, isSynth, DOM, USER_RE, genPass, PERMS };
