'use strict';
// קבלה אוטומטית מאסמכתא של לקוח (16.12.2026, משימה 2026-12-16_קבלה-אוטומטית-מאסמכתא, סבב 1) – ספרייה טהורה, בלי קריאות לשרת ובלי רשת.
// הזרימה עצמה (קבצים, לקוח, קבלה, שליחה, התראה) – secretary-pa.js. כאן רק ההחלטות, כדי שאפשר לבדוק כל אחת בבדיקת יחידה:
//   agOf(v)            – סכום מה-AI (שקלים) → אגורות שלמות, או null (לא מספר / אפס / שלילי / יותר משתי ספרות אחרי הנקודה / מעל התקרה)
//   matchOne(invs, ag) – בדיוק חשבונית פתוחה אחת של הלקוח עם יתרה ששווה בדיוק לסכום → { inv }; אחרת { why }
//   dateWhy(d, now)    – תאריך האסמכתא: חסר / לא תקין / עתידי / ישן מ-30 יום → סיבה; תקין → ''
//   aiOf(raw)          – תשובת המודל → { proof, method, amt, ag, date, cur, ref, payer } (נתונים בלבד, מנוקים)
//   paNo(x)            – כל הסיבות שבגללן לא מפיקים לבד (ריק = מותר), בסגנון autoNo של כלל לקוח (lib/sec-th.js)
//   reqOf / proofIdOf / refKey – מזהים קבועים (ניסיון חוזר = אותה קבלה; אותו קובץ = אותה אסמכתא)
// החלטות בעל הפרויקט (00-בקשה.md): לבד רק בהתאמה מדויקת לחשבונית פתוחה אחת, רק העברה (כולל ביט / פייבוקס / אפליקציית בנק), שולח רק לפי מייל / טלפון בכרטיס.
const crypto = require('node:crypto');

const AG_MAX = 100000000;          // ₪1,000,000 – כמו AMT_MAX של הקבלות (ar.js)
const OLD_DAYS = 30;               // הנחה: אסמכתא עד 30 יום אחורה
const FUT_MS = 36 * 3600e3;        // תאריך "עתידי" – יותר מיום וחצי קדימה (אזורי זמן ותאריך ערך של הבנק)
const DAY_MAX = 20, CUST_DAY_MAX = 3; // הנחה (כמו בכלל לקוח): עד 20 קבלות אוטומטיות ביום לעסק, 3 ללקוח
const FAIL_MAX = 3;                // 3 כשלים ברצף בהפקה → המתג נכבה לבד
const AUTO_M = Object.freeze(['transfer']); // החלטה 5: רק העברה. אשראי, צ'ק, מזומן ואחר – למנהל
const PROOF_M = Object.freeze(['transfer', 'card', 'chq', 'cash']);
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

function agOf(v) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) return null;
  const a = Math.round(v * 100);
  if (Math.abs(v * 100 - a) > 1e-6 || a <= 0 || a > AG_MAX) return null;
  return a;
}
// invs: [{ id, open (אגורות), dr (חשבונית חוב), void }] – רק חשבוניות פתוחות של הלקוח (isDr, לא מבוטלות, open > 0)
function matchOne(invs, ag) {
  const L = (Array.isArray(invs) ? invs : []).filter((x) => x && x.dr === true && !x.void && Number.isInteger(x.open) && x.open > 0 && typeof x.id === 'string');
  if (!Number.isInteger(ag) || ag <= 0) return { why: 'amt' };
  if (!L.length) return { why: 'no-open' };
  const ex = L.filter((x) => x.open === ag);
  if (ex.length === 1) return { inv: ex[0].id, open: ex[0].open };
  if (ex.length > 1) return { why: 'multi-match' };
  const sum = L.reduce((s, x) => s + x.open, 0);
  if (L.length > 1 && sum === ag) return { why: 'multi-sum' };
  if (ag > Math.max(...L.map((x) => x.open))) return { why: 'over' };
  return { why: 'partial' };
}
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
function dateWhy(d, now) {
  if (d == null || d === '') return 'no-date';
  const m = typeof d === 'string' ? YMD.exec(d) : null;
  if (!m) return 'bad-date';
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const dt = new Date(t);
  if (dt.getUTCFullYear() !== +m[1] || dt.getUTCMonth() !== +m[2] - 1 || dt.getUTCDate() !== +m[3]) return 'bad-date';
  if (t > now + FUT_MS) return 'date-future';
  if (t < now - (OLD_DAYS + 1) * 864e5) return 'date-old';
  return '';
}
const clean = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').trim().slice(0, n) : '');
// מספר אסמכתא – רק ספרות ואותיות (כמו conf בקבלה: עד 20), אחרת ריק
function refOf(v) {
  const s = (typeof v === 'number' && Number.isFinite(v) ? String(v) : clean(v, 60)).replace(/[\s\-–/.]/g, '');
  return /^[0-9A-Za-z]{1,20}$/.test(s) ? s : '';
}
function aiOf(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const method = PROOF_M.includes(r.method) ? r.method : 'other';
  const ag = agOf(r.amt);
  const cur = typeof r.cur === 'string' && /^[A-Za-z]{3}$/.test(r.cur.trim()) ? r.cur.trim().toUpperCase() : '';
  return { proof: method !== 'other', method, amt: ag == null ? null : ag / 100, ag, date: typeof r.date === 'string' ? clean(r.date, 10) : '', cur, ref: refOf(r.ref), payer: clean(r.payer, 80) };
}
// x: { stop, off (רשמי), arOn (מסמכים פעילים), auth, sus, old, staff, cust:{ n, blk }, ai (aiOf), dateWhy, invD (תאריך החשבונית), match, refDup, dupMail, dayN, custDayN, ownerOk, perm (סיבת חסימה או '') }
function paNo(x) {
  x = x || {};
  const out = [];
  if (x.stop) out.push('stop');
  if (x.arOn !== true) out.push('ar-off');
  if (x.off !== true) out.push('draft'); // לבד רק במצב רשמי (כמו כלל לקוח)
  if (x.auth !== true) out.push('not-auth');
  if (x.sus) out.push('sus');
  if (x.old) out.push('old');
  if (x.staff) out.push('staff');
  const c = x.cust || {};
  if (c.n !== 1) out.push(c.n > 1 ? 'multi-cust' : 'no-cust');
  if (c.blk === true) out.push('cust-blk');
  const a = x.ai || {};
  if (!AUTO_M.includes(a.method)) out.push('method');
  if (a.ag == null) out.push('amt');
  if (a.cur !== 'ILS') out.push('cur');
  if (x.dateWhy) out.push(x.dateWhy);
  // סבב 2 (החלטה 9): לבד רק כשזוהה מספר אסמכתא (בלעדיו אי אפשר לדעת שאותו תשלום לא נרשם כבר – למשל אותו צילום דחוס בווטסאפ)
  if (!a.ref) out.push('no-ref');
  // תאריך ההעברה לפני תאריך החשבונית שנבחרה – כנראה תשלום על משהו אחר
  if (x.invD && a.date && YMD.test(a.date) && YMD.test(x.invD) && a.date < x.invD) out.push('date-before-inv');
  if (a.ag != null && x.match && x.match.why) out.push(x.match.why);
  if (x.refDup) out.push('ref-dup');
  if (x.dupMail) out.push('dup-mail');
  if (Number.isInteger(x.dayN) && x.dayN >= DAY_MAX) out.push('day-cap');
  if (Number.isInteger(x.custDayN) && x.custDayN >= CUST_DAY_MAX) out.push('cust-day-cap');
  if (x.ownerOk !== true) out.push('owner');
  if (x.perm) out.push('perm');
  return [...new Set(out)];
}
// הסבר למנהל (התראה) – קצר, בעברית
const WHY = Object.freeze({
  stop: '"עצור הכל" פעיל', 'ar-off': 'מסמכים ללקוח כבויים', draft: 'העסק עוד במצב טיוטה (לבד – רק במצב רשמי)', 'not-auth': 'Gmail לא אישר שהמייל באמת נשלח מהכתובת',
  sus: 'ההודעה סומנה כחשודה', old: 'ההודעה ישנה (מעל 48 שעות)', staff: 'השולח הוא מנהל או עובד', 'no-cust': 'השולח לא מזוהה כלקוח', 'multi-cust': 'השולח רשום ביותר מכרטיס לקוח אחד',
  'cust-blk': 'הלקוח חסום', method: 'אמצעי התשלום אינו העברה (אשראי, צ\'ק ומזומן – רק בבדיקה שלך)', amt: 'הסכום לא זוהה בוודאות', cur: 'המטבע לא זוהה כשקלים',
  'no-date': 'אין תאריך באסמכתא', 'bad-date': 'התאריך באסמכתא לא תקין', 'date-future': 'התאריך באסמכתא עתידי', 'date-old': 'האסמכתא ישנה מ-30 יום',
  'no-open': 'אין ללקוח חשבונית פתוחה', 'multi-match': 'יש כמה חשבוניות פתוחות באותו סכום', 'multi-sum': 'הסכום שווה לכמה חשבוניות יחד', partial: 'הסכום קטן מהחשבונית (תשלום חלקי?)',
  over: 'הסכום גדול מהחשבונית', 'ref-dup': 'מספר האסמכתא כבר רשום אצל הלקוח הזה (בקבלה או באסמכתא קודמת)',
  'no-ref': 'לא זוהה מספר אסמכתא – אי אפשר לוודא שהתשלום לא נרשם כבר', 'date-before-inv': 'תאריך ההעברה לפני תאריך החשבונית', 'dup-mail': 'המייל כבר בטיפול (כלל לקוח / "תטפלי בזה")',
  'day-cap': 'הגעתם לתקרה היומית של קבלות אוטומטיות', 'cust-day-cap': 'הגעתם לתקרה היומית של קבלות אוטומטיות ללקוח הזה', owner: 'המנהל שהפעיל את המתג כבר לא מורשה',
  perm: 'אין הרשאה להפיק מסמכים לבד', fail: 'ההפקה נכשלה',
});
const whyTxt = (no) => [...new Set((no || []).map((k) => WHY[k] || k))].join('; ');
const sha = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
// מזהה האסמכתא לפי טביעת הקובץ (sec_inv/{f+sha}): אותו קובץ → אותו מזהה → create נכשל → אין טיפול כפול
function proofIdOf(invId) { const m = /^f([0-9a-f]{40})$/.exec(String(invId || '')); return m ? 'pa' + m[1].slice(0, 38) : ''; }
// מזהה בקשה קבוע ללקוח + קובץ (arcfg/req_*): ניסיון חוזר מחזיר את אותה קבלה (REQ_RE: 8–40 תווים)
function reqOf(custId, invId) { return 'pa' + sha(String(custId) + '|' + String(invId)).slice(0, 36); }
// מפתח לבדיקת "מספר אסמכתא שכבר שימש" – לקוח + מספר (לא נשמר המספר לבדו במפתח של לקוח אחר)
function refKey(custId, ref) { return ref && ID_RE.test(String(custId || '')) ? sha(custId + '|' + ref).slice(0, 32) : ''; }

module.exports = { AG_MAX, OLD_DAYS, DAY_MAX, CUST_DAY_MAX, FAIL_MAX, AUTO_M, PROOF_M, WHY, agOf, matchOne, dateWhy, refOf, aiOf, paNo, whyTxt, proofIdOf, reqOf, refKey };
