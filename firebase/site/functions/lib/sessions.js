'use strict';
// זיהוי לקוח בלי סיסמה (פרק 4.6, ארכיטקטורה פרק 5): קישורי כניסה חד-פעמיים במייל, מכשירים מחוברים, ו"התנתק מכל המכשירים".
// כל קישור וכל מכשיר נרשמים ב-customer_sessions. רק השרת קורא וכותב שם (גם לא המנהל ישירות).
// במסד נשמרת רק "טביעה" של הקוד (tokenHash = sha256), ולא הקוד עצמו.
// sendLoginLink מחזיר תמיד אותה תשובה – בין אם המייל רשום ובין אם לא – כדי לא לגלות מי לקוח.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { getAuth } = require('firebase-admin/auth');
const { sendMail } = require('./mail');
const N = require('./notify'); // שלב 2.5: מונה "שלחו לי קישור"
const { _util: U } = require('./catalogApi');

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const newToken = () => crypto.randomBytes(32).toString('base64url');
const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');
const LINK_FAIL = 'הקישור לא תקף, כבר נוצל או שפג תוקפו. אפשר לבקש קישור חדש';

function normEmail(v) {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(e) || e.length > 254) throw U.bad('מייל: לא תקין', 'bad-email');
  return e;
}

async function settingsOf(db) {
  const [priv, mgr] = await Promise.all([db.doc('settings/private').get(), db.doc('settings/manager').get()]);
  const num = (v, d) => (Number.isInteger(v) && v > 0 ? v : d);
  return {
    // ברירות המחדל כאן רק לגיבוי, אם השדה חסר במסד. הערכים עצמם נקראים מההגדרות (פרק 8.4).
    loginLinkMinutes: num(priv.exists ? priv.get('customerSession.loginLinkMinutes') : null, 30),
    perHourPerEmail: num(mgr.exists ? mgr.get('limits.loginLinksPerHourPerEmail') : null, 3),
    dailyCap: num(mgr.exists ? mgr.get('limits.loginLinkDailyCap') : null, 20),
  };
}

// לקוח מחובר: יש לו מסמך ב-customers, והחיבור שלו לא בוטל ב"התנתק מכל המכשירים".
async function assertNotRevoked(request) {
  const uid = request.auth && request.auth.uid;
  const authTime = request.auth && request.auth.token && request.auth.token.auth_time;
  if (!uid || !authTime) return;
  let user = null;
  try { user = await getAuth().getUser(uid); } catch (e) { if (e && e.code === 'auth/user-not-found') return; throw e; }
  const validAfter = user.tokensValidAfterTime ? Date.parse(user.tokensValidAfterTime) : 0;
  if (validAfter && authTime * 1000 < validAfter) throw new HttpsError('unauthenticated', 'החיבור במכשיר הזה בוטל. התחברו מחדש בקישור מהמייל', { reason: 'session-revoked' });
}

// תוקף החיבור במכשיר: customerSession.deviceRememberDays (90 יום – פרק 4.6.2). נמדד מרגע הכניסה (auth_time),
// ולא מתחדש כשהטוקן מתחדש. אחרי זה – צריך קישור כניסה חדש מהמייל (תוקן בסבב 1).
async function assertFreshDevice(request) {
  const authTime = request.auth && request.auth.token && request.auth.token.auth_time;
  if (!authTime) return;
  const s = await getFirestore().doc('settings/private').get();
  const v = s.exists ? s.get('customerSession.deviceRememberDays') : null;
  const days = Number.isInteger(v) && v > 0 ? v : 90;
  if (Date.now() - authTime * 1000 > days * 24 * 3600 * 1000) {
    throw new HttpsError('unauthenticated', `עברו יותר מ-${days} יום מהכניסה במכשיר הזה. התחברו מחדש בקישור מהמייל`, { reason: 'device-expired' });
  }
}

async function requireCustomer(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר', { reason: 'not-signed-in' });
  await assertNotRevoked(request);
  await assertFreshDevice(request);
  const c = await getFirestore().doc('customers/' + uid).get();
  if (!c.exists) throw new HttpsError('permission-denied', 'אין לך כרטיס לקוח', { reason: 'not-customer' });
  return { uid, customer: c.data() };
}

// יוצר קישור כניסה ושולח במייל. מחזיר את הקוד (לשימוש פנימי בלבד – לא מוחזר לדפדפן).
// הקישור נשלח **רק** למייל שרשום בכרטיס (customers/{uid}.email), ולא לשום מייל אחר (תוקן בסבב 1).
async function createLoginLink(db, customerUid, reason) {
  const c = await db.doc('customers/' + customerUid).get();
  const email = c.exists && typeof c.get('email') === 'string' ? c.get('email') : null;
  if (!email || c.get('active') !== true) return { token: null, mailSent: false };
  // סיטונאי נכנס רק בסיסמה (החלטת המשתמש 29.10, סעיף 14) – לא שולחים לו קישור כניסה
  if (c.get('type') === 'customer_wholesale') return { token: null, mailSent: false };
  const token = newToken();
  await db.collection('customer_sessions').add({
    customerUid, email, kind: 'login_link', sentAt: new Date().toISOString(), reason, usedAt: null, revokedAt: null, tokenHash: hashToken(token),
  });
  // כתובת האתר המלאה עוד לא מוגדרת (שם חדש – ראו "דורש החלטה"), ולכן הקישור הוא נתיב יחסי
  const mail = await sendMail({ to: email, kind: 'login_link', subject: 'לארג\' פעמי – קישור כניסה לאזור האישי', text: `קישור כניסה חד-פעמי לאזור האישי: /login?t=${token}` });
  return { token, mailSent: mail.sent === true };
}

// sendLoginLink – "שלחו לי קישור כניסה". גולש. קלט: { email }. פלט קבוע: { ok: true }.
async function sendLoginLink(request) {
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (k !== 'email') throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const email = normEmail(input.email);
  const db = getFirestore();
  const S = await settingsOf(db);
  const now = Date.now();
  const same = { ok: true, message: 'אם המייל רשום אצלנו, נשלח אליו קישור כניסה. הקישור תקף לזמן קצר' };
  // מגבלה לכל האתר ביום (limits.loginLinkDailyCap) – נבדקת קודם, ונכשלת בגלוי (לא מגלה דבר על מייל מסוים)
  // === שלב 2.5 – התחלה === המונה היומי (יום בישראל) של פרק 9.3 – בטרנזקציה, וההודעה של פרק 9.3. נספרים רק קישורים שנשלחו לפי בקשה.
  const capFail = () => new HttpsError('resource-exhausted', N.LOGIN_CAP_MESSAGE, { reason: 'daily-cap' });
  if ((await N.loginRequestsLeft(db, S.dailyCap, now)) <= 0) throw capFail();
  // === שלב 2.5 – סוף ===
  const c = await db.collection('customers').where('email', '==', email).limit(2).get();
  if (c.empty) return same;
  const cust = c.docs[0];
  if (cust.get('active') !== true) return same;
  // מגבלה לכל מייל בשעה (limits.loginLinksPerHourPerEmail): מעבר לה – לא שולחים, והתשובה זהה
  const prev = await db.collection('customer_sessions').where('email', '==', email).limit(200).get();
  const hourAgo = new Date(now - 3600 * 1000).toISOString();
  const recent = prev.docs.filter((d) => d.get('kind') === 'login_link' && typeof d.get('sentAt') === 'string' && d.get('sentAt') >= hourAgo).length;
  if (recent >= S.perHourPerEmail) return same;
  if (!(await N.reserveLoginRequest(db, S.dailyCap, now))) throw capFail(); // שלב 2.5
  await createLoginLink(db, cust.id, 'customer_request');
  return same;
}

// redeemLoginLink – הלקוח לחץ על הקישור. קלט: { token, rememberDevice?, deviceLabel? }. פלט: { customToken } לכניסה במכשיר.
// הקישור עובד פעם אחת בלבד, ופג אחרי customerSession.loginLinkMinutes.
async function redeemLoginLink(request) {
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['token', 'rememberDevice', 'deviceLabel'].includes(k)) throw U.bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  if (typeof input.token !== 'string' || !TOKEN_RE.test(input.token)) throw new HttpsError('permission-denied', LINK_FAIL, { reason: 'bad-link' });
  const label = typeof input.deviceLabel === 'string' ? input.deviceLabel.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80) : null;
  const db = getFirestore();
  const S = await settingsOf(db);
  const h = hashToken(input.token);
  const now = Date.now();
  const res = await db.runTransaction(async (tx) => {
    const q = await tx.get(db.collection('customer_sessions').where('tokenHash', '==', h).limit(2));
    if (q.size !== 1) return null;
    const s = q.docs[0];
    const d = s.data();
    const sent = Date.parse(d.sentAt || '');
    if (d.kind !== 'login_link' || d.usedAt || d.revokedAt || !sent || now - sent > S.loginLinkMinutes * 60 * 1000 || now < sent - 60 * 1000) return null;
    const c = await tx.get(db.doc('customers/' + d.customerUid));
    if (!c.exists || c.get('active') !== true || c.get('type') === 'customer_wholesale') return null;
    const at = new Date(now).toISOString();
    tx.update(s.ref, { usedAt: at });
    const dev = db.collection('customer_sessions').doc();
    tx.set(dev, { customerUid: d.customerUid, email: d.email, kind: 'device', reason: d.reason, deviceLabel: label, lastSeenAt: at, usedAt: at, revokedAt: null, rememberDevice: input.rememberDevice !== false });
    return { uid: d.customerUid, email: c.get('email'), label };
  });
  if (!res) throw new HttpsError('permission-denied', LINK_FAIL, { reason: 'bad-link' });
  // "לא אתם?" (פרק 4.6.2): הודעה למייל שבכרטיס על כל כניסה ממכשיר חדש
  await sendMail({ to: res.email, kind: 'new_device', subject: 'לארג\' פעמי – כניסה חדשה לאזור האישי', text: `נכנסו עכשיו לאזור האישי שלכם${res.label ? ' (' + res.label + ')' : ''}. לא אתם? היכנסו לאזור האישי ולחצו "התנתק מכל המכשירים", או פנו לשירות הלקוחות.` }).catch(() => {});
  const customToken = await getAuth().createCustomToken(res.uid);
  return { customToken, rememberDevice: input.rememberDevice !== false };
}

// revokeAllSessions – "התנתק מכל המכשירים". לקוח מחובר. מבטל את כל הקישורים והמכשירים, וכל חיבור קיים (refresh tokens).
async function revokeAllSessions(request) {
  const { uid } = await requireCustomer(request);
  const input = U.safeInput(request);
  if (Object.keys(input).length) throw U.bad('אין צורך בקלט', 'unknown-field');
  const db = getFirestore();
  const s = await db.collection('customer_sessions').where('customerUid', '==', uid).get();
  const at = new Date().toISOString();
  const open = s.docs.filter((d) => !d.get('revokedAt'));
  for (let i = 0; i < open.length; i += 450) {
    const b = db.batch();
    for (const d of open.slice(i, i + 450)) b.update(d.ref, { revokedAt: at });
    await b.commit();
  }
  try { await getAuth().revokeRefreshTokens(uid); } catch (e) { if (!(e && e.code === 'auth/user-not-found')) throw e; }
  return { revoked: open.length };
}

module.exports = {
  sendLoginLink, redeemLoginLink, revokeAllSessions, createLoginLink, requireCustomer, assertNotRevoked, assertFreshDevice,
  normEmail, newToken, hashToken, TOKEN_RE, EMAIL_RE,
};
