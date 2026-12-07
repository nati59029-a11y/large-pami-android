'use strict';
// שליחת מייל. ספק אחד בלבד: MAIL_PROVIDER=log – המייל נכתב ליומן מקומי (קובץ במחשב), ולא נשלח לאף אחד ("דמה").
// הספק הזה מסרב לרוץ מחוץ לאמולטור, לפרויקט דמה (demo-) או לפרויקט הבדיקה largpeami-test-f4691 (בשמו המדויק בלבד), כי ביומן יש קישורים אישיים (למשל להגדרת סיסמה).
// בלי ספק מוגדר – המייל לא נשלח, והפונקציה מחזירה { sent: false }.
// שלב 2.5:
//   - sendMail עובר דרך מנגנון המכסה של פרק 9.3 (lib/notify.js – requestEmail): עד 70 הכול, מ-71 לא-חיוניים רק באזור האישי,
//     עד 100 חיוניים, ומעל זה תור למחר. כל מייל במערכת נספר, גם מיילים שנשלחים ישירות מהקוד של שלבים קודמים.
//   - transport – השליחה עצמה (אחרי ההחלטה). רק notify.js קורא לה.
//   - ספק אמיתי: מקום שמור. כל ערך אחר של MAIL_PROVIDER (חוץ מ-log / none) מחזיר "ספק לא מחובר", ולא שולח.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const LOG_FILE = path.join(os.tmpdir(), 'large-pami-mail.log');
const NOT_CONNECTED = 'ספק מיילים לא מחובר';

function projectId() {
  return process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || '';
}
function logProviderAllowed() {
  const p = projectId();
  if (process.env.SITE_ENV === 'prod' || p === 'largpeami') return false;
  return process.env.FUNCTIONS_EMULATOR === 'true' || /^demo-/.test(p) || p === 'largpeami-test-f4691';
}

// מצב הספק, בלי לשלוח: { ok: true, provider } או { ok: false, result } (התשובה שהייתה חוזרת משליחה)
function mailProviderState() {
  const provider = process.env.MAIL_PROVIDER || '';
  if (provider === 'log') return logProviderAllowed() ? { ok: true, provider } : { ok: false, result: { sent: false, provider, reason: 'log-not-allowed-here' } };
  if (provider === '' || provider === 'none') return { ok: false, result: { sent: false, provider: provider || 'none', reason: 'no-provider' } };
  // === מקום שמור לספק אמיתי (למשל שירות מיילים בתשלום). לא מחובר – החלטת המשתמש: חיבור ספק נדחה ===
  return { ok: false, result: { sent: false, provider, reason: 'provider-not-connected', error: NOT_CONNECTED } };
}

// mail: { to, kind, subject, text } – השליחה עצמה, בלי מכסה
async function transport(mail) {
  const st = mailProviderState();
  if (!st.ok) return st.result;
  const line = JSON.stringify(Object.assign({ at: new Date().toISOString(), provider: st.provider }, mail)) + '\n';
  await fs.promises.appendFile(LOG_FILE, line, { mode: 0o600 });
  return { sent: true, provider: st.provider };
}

// mail: { to, kind, subject, text, orderId?, status? (ל-order_status), essential? }. opts: { db?, at? }
// מחזיר { sent, provider, state, reason?, notificationId? }. בלי ספק – בדיוק כמו קודם ({ sent: false, provider, reason }).
async function sendMail(mail, opts) {
  return require('./notify').requestEmail(mail, opts); // טעינה מאוחרת – notify.js טוען את הקובץ הזה
}

module.exports = { sendMail, transport, mailProviderState, logProviderAllowed, LOG_FILE, NOT_CONNECTED };
