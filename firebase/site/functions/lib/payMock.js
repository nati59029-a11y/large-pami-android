'use strict';
// ספק סליקה בדמה (PAYMENT_PROVIDER=mock). אין שום פנייה לחברת סליקה, אין מספר כרטיס, ושום פרט כרטיס לא נשמר.
// הספק מסרב לרוץ כש-SITE_ENV=prod, בפרויקט largpeami, ובכל פרויקט שאינו אמולטור, פרויקט דמה (demo-) או פרויקט הבדיקה largpeami-test-f4691 (בשמו המדויק בלבד).
// "חתימה בדמה": ההודעה ל-paymentWebhook חתומה ב-HMAC-SHA256, במפתח שנגזר מסוד השרת (ראו mockKey). הדפדפן לא מכיר את המפתח.

const crypto = require('node:crypto');

function projectOf(env) {
  return env.GCLOUD_PROJECT || env.GOOGLE_CLOUD_PROJECT || '';
}
// מחזיר null אם מותר, או סיבה בעברית אם אסור
function mockBlockedReason(env) {
  const e = env || process.env;
  const p = projectOf(e);
  if (e.SITE_ENV === 'prod') return 'סליקת דמה אסורה בסביבת הייצור (SITE_ENV=prod)';
  if (p === 'largpeami') return 'סליקת דמה אסורה בפרויקט האמיתי largpeami';
  if (e.FUNCTIONS_EMULATOR === 'true' || /^demo-/.test(p) || p === 'largpeami-test-f4691') return null;
  return 'סליקת דמה מותרת רק באמולטור או בפרויקט בדיקה';
}
function providerOf(env) {
  return (env || process.env).PAYMENT_PROVIDER || '';
}

// מפתח החתימה של הדמה: נגזר מסוד קיים בשרת, עם תווית נפרדת (כך הוא שונה ממפתחות הגיבוי). הנחה – ראו "דורש החלטה".
function mockKey(serverSecret) {
  // סוד ריק = מפתח שכל אחד יכול לחשב. לכן עוצרים (תוקן בסבב 1)
  if (typeof serverSecret !== 'string' || serverSecret.length < 16) throw new Error('mock-secret-missing');
  return crypto.createHmac('sha256', String(serverSecret || '')).update('large-pami/mock-payment-webhook/v1').digest();
}
function sign(key, raw) {
  return crypto.createHmac('sha256', key).update(raw).digest('hex');
}
function verify(key, raw, sig) {
  if (typeof sig !== 'string' || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const a = Buffer.from(sign(key, raw), 'hex');
  const b = Buffer.from(sig, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// דף הסליקה בדמה: מציג את הסכום שהשרת חישב, ושני כפתורים. אין שדות כרטיס בכלל.
function pageHtml(o) {
  const body = o.done
    ? `<p class="msg">${esc(o.done)}</p><p>אפשר לסגור את הדף ולחזור לאתר.</p>`
    : `<p>הזמנה <b>${esc(o.orderNumber)}</b></p>
<p>${esc(o.label || 'סכום לשמירת מסגרת')}: <b>${esc(o.amount)} ₪</b>${o.installments > 1 ? ` ב-${esc(o.installments)} תשלומים` : ''}</p>
<p class="note">זה דף דמה. לא מקלידים כאן כרטיס, ושום כסף לא עובר.</p>
<form method="post"><input type="hidden" name="o" value="${esc(o.orderId)}"><input type="hidden" name="t" value="${esc(o.token)}">
<button name="action" value="approve">אשר תשלום (דמה)</button> <button name="action" value="decline">דחה תשלום (דמה)</button></form>`;
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>סליקת דמה – לארג' פעמי</title>
<style>body{font-family:system-ui,Arial,sans-serif;max-width:480px;margin:40px auto;padding:0 16px;background:#fffaf3;color:#2b2118}
.banner{background:#b54708;color:#fff;padding:8px 12px;border-radius:6px}button{font-size:1rem;padding:10px 16px;margin:6px 0;border-radius:6px;border:1px solid #2b2118;background:#fff;cursor:pointer}
.note{color:#6b5a48}.msg{font-size:1.2rem}</style></head>
<body><p class="banner">סביבת בדיקה – סליקת דמה</p><h1>תשלום</h1>${body}</body></html>`;
}

// =====================================================================================
// שלב 2.2: פעולות הכסף של ספק הדמה – חיוב מסגרת (capture), חיוב באסימון (chargeToken), שחרור מסגרת (release) וזיכוי (refund).
// אין פנייה לשום חברה. כל סכום באגורות (מספר שלם). כל פעולה:
//   1. מסרבת לרוץ כש-PAYMENT_PROVIDER אינו mock, ובכל מקום ש-mockBlockedReason אוסר (largpeami, SITE_ENV=prod, פרויקט לא מוכר).
//   2. מחייבת idempotencyKey. אותו מפתח פעמיים ← אותה תוצאה, בלי פעולה נוספת (כמו אצל חברת סליקה אמיתית).
//   3. נספרת (calls), כדי שבדיקה תוכל לוודא כמה פעמים פנו לספק.
// "מסגרת פגה" ו"תשלום נכשל" – לפי בקשה בבדיקה (_mock.force), או מסגרת שעבר זמנה (expiresAt <= now).
// המצב נשמר בזיכרון של התהליך בלבד (דמה). ההגנה מחיוב כפול במערכת עצמה – במסד (orderMoney.js), ולא כאן.
// =====================================================================================
const mockState = { calls: [], results: new Map(), forced: [] };
function assertMockAllowed(env) {
  const e = env || process.env;
  if (providerOf(e) !== 'mock') throw Object.assign(new Error('ספק לא מחובר (PAYMENT_PROVIDER אינו mock)'), { code: 'no-provider' });
  const why = mockBlockedReason(e);
  if (why) throw Object.assign(new Error(why), { code: 'mock-blocked' });
}
function takeForced(op) {
  const i = mockState.forced.findIndex((f) => f.op === op);
  return i < 0 ? null : mockState.forced.splice(i, 1)[0];
}
async function mockOp(op, a, decide) {
  const args = a || {};
  assertMockAllowed(args.env);
  if (typeof args.idempotencyKey !== 'string' || args.idempotencyKey.length < 8) throw Object.assign(new Error('חסר idempotencyKey'), { code: 'no-idempotency-key' });
  mockState.calls.push({ op, idempotencyKey: args.idempotencyKey, amount: Number.isInteger(args.amount) ? args.amount : null });
  const prev = mockState.results.get(op + '|' + args.idempotencyKey);
  if (prev) return Object.assign({}, prev, { duplicate: true });
  const f = takeForced(op);
  const res = f ? { result: f.result, code: f.code || null } : decide(args);
  if (['charged', 'released', 'refunded'].includes(res.result)) res.providerTxId = `mock${op[0]}_${crypto.randomBytes(9).toString('base64url')}`;
  // רק הצלחה נשמרת למפתח (כמו אצל ספק: ניסיון חוזר אחרי כישלון הוא ניסיון חדש, והצלחה לא חוזרת פעמיים)
  if (['charged', 'released', 'refunded'].includes(res.result)) mockState.results.set(op + '|' + args.idempotencyKey, res);
  return Object.assign({}, res);
}
const okAmount = (n) => Number.isInteger(n) && n > 0;
const provider = {
  // חיוב מתוך מסגרת קיימת. a: { idempotencyKey, providerTxId /* של המסגרת */, amount, authorizedAmount, expiresAt? (ms), now (ms) }
  capture: (a) => mockOp('capture', a, (x) => {
    if (!okAmount(x.amount)) return { result: 'failed', code: 'bad-amount' };
    if (Number.isFinite(x.expiresAt) && Number.isFinite(x.now) && x.now >= x.expiresAt) return { result: 'expired', code: 'authorization-expired' };
    if (!okAmount(x.authorizedAmount) || x.amount > x.authorizedAmount) return { result: 'failed', code: 'over-authorization' };
    return { result: 'charged', amount: x.amount };
  }),
  // חיוב באסימון כרטיס (שכבה 2). a: { idempotencyKey, cardToken, amount }
  chargeToken: (a) => mockOp('chargeToken', a, (x) => {
    if (!okAmount(x.amount)) return { result: 'failed', code: 'bad-amount' };
    if (typeof x.cardToken !== 'string' || !/^mocktok_[A-Za-z0-9_-]{6,80}$/.test(x.cardToken)) return { result: 'failed', code: 'bad-token' };
    return { result: 'charged', amount: x.amount };
  }),
  // שחרור מסגרת (ביטול לפני חיוב). a: { idempotencyKey, providerTxId }
  release: (a) => mockOp('release', a, () => ({ result: 'released' })),
  // זיכוי של חיוב. a: { idempotencyKey, providerTxId /* של החיוב */, amount }
  refund: (a) => mockOp('refund', a, (x) => (okAmount(x.amount) ? { result: 'refunded', amount: x.amount } : { result: 'failed', code: 'bad-amount' })),
};
// לבדיקות בלבד: ספירת קריאות, "בפעם הבאה – מסגרת פגה / נכשל", ואיפוס
const _mock = {
  calls: (op) => mockState.calls.filter((c) => !op || c.op === op).map((c) => Object.assign({}, c)),
  force: (op, result, code) => { mockState.forced.push({ op, result, code }); },
  reset: () => { mockState.calls.length = 0; mockState.results.clear(); mockState.forced.length = 0; },
};

module.exports = { mockBlockedReason, providerOf, mockKey, sign, verify, pageHtml, esc, provider, assertMockAllowed, _mock };
