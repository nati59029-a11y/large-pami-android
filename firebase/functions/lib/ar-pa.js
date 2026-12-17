'use strict';
// קבלה אוטומטית מאסמכתא של לקוח (16.12.2026, משימה 2026-12-16_קבלה-אוטומטית-מאסמכתא, סבב 1) – ספרייה טהורה, בלי קריאות לשרת ובלי רשת.
// הזרימה עצמה (קבצים, לקוח, קבלה, שליחה, התראה) – secretary-pa.js. כאן רק ההחלטות, כדי שאפשר לבדוק כל אחת בבדיקת יחידה:
//   agOf(v)            – סכום מה-AI (שקלים) → אגורות שלמות, או null (לא מספר / אפס / שלילי / יותר משתי ספרות אחרי הנקודה / מעל התקרה)
//   matchOne(invs, ag) – בדיוק חשבונית פתוחה אחת של הלקוח עם יתרה ששווה בדיוק לסכום → { inv }; אחרת { why }
//   dateWhy(d, now)    – תאריך האסמכתא: חסר / לא תקין / עתידי / ישן מ-30 יום → סיבה; תקין → ''
//   aiOf(raw)          – תשובת המודל → { proof, method, amt, ag, date, cur, ref, payer, via, to:{bank,branch,acct,name} } (נתונים בלבד, מנוקים)
//   bankWhy(bank, ai, name) – החלטה 8: הכסף הועבר לחשבון של העסק (מספר חשבון / שם מוטב) → '' או סיבה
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
  const via = VIA.includes(r.via) ? (r.via === 'app' ? 'bank' : r.via) : '';
  const sv = (v, n) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : clean(v, n));
  return { proof: method !== 'other', method, amt: ag == null ? null : ag / 100, ag, date: typeof r.date === 'string' ? clean(r.date, 10) : '', cur, ref: refOf(r.ref), payer: clean(r.payer, 80),
    via, to: { bank: sv(r.toBank, 40), branch: sv(r.toBranch, 20), acct: sv(r.toAcct, 40), name: clean(r.toName, 80) } };
}

// ---------- החלטה 8 (16.12.2026): הכסף הועבר לחשבון של העסק (arcfg/main.bank) ----------
// העברה בנקאית / אפליקציית בנק (או לא ידוע) – מספר החשבון של המוטב באסמכתא חייב להתאים (ספרות בלבד, בלי אפסים מובילים).
//   מוסתר חלקית (***877 / 12***7) – הספרות הגלויות חייבות להתאים לתחילת / לסוף החשבון, ולפחות 3 גלויות. סניף – אם מופיע, חייב להתאים.
// ביט / פייבוקס – שם המוטב חייב להיות שווה (מילים שלמות, אחרי ניקוי) לשם בעל החשבון או לשם העסק.
// אין מספר חשבון בהגדרות – אף קבלה לא יוצאת לבד ('no-bank'). מחזיר '' (מותר) או סיבה
const VIA = Object.freeze(['bank', 'app', 'bit', 'paybox']);
const MASK_RE = /[*xX×•·●∙#]/;
const dig = (v) => String(v == null ? '' : v).replace(/\D/g, '');
const nz = (v) => dig(v).replace(/^0+/, '');
const LEGAL = new Set(['בעמ', 'בע', 'ltd', 'inc', 'עמ', 'עפ']);
// שם → מילים: בלי גרשיים / מירכאות / סימנים, רווחים מצומצמים, אותיות קטנות, בלי סיומת משפטית (בע"מ, Ltd) בסוף
function nameWords(v) {
  const w = String(v == null ? '' : v).normalize('NFKC').toLowerCase().replace(/["'`״׳\u2018\u2019\u201c\u201d]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  while (w.length > 1 && LEGAL.has(w[w.length - 1])) w.pop();
  return w;
}
const sameName = (a, b) => { const x = nameWords(a), y = nameWords(b); return x.length > 0 && x.join(' ') === y.join(' '); };
function acctWhy(seen, acct) {
  const raw = String(seen || '').trim();
  if (!dig(raw)) return 'no-acct';
  const A = nz(acct);
  if (!MASK_RE.test(raw)) return nz(raw) === A ? '' : 'acct-diff';
  // מוסתר חלקית: לכל היותר חלק גלוי בתחילה וחלק גלוי בסוף
  const parts = raw.replace(/[\s\-–/.]/g, '').split(/[*xX×•·●∙#]+/);
  if (parts.length > 2 && parts.slice(1, -1).some((g) => dig(g))) return 'acct-diff';
  const head = MASK_RE.test(raw.trim()[0]) ? '' : dig(parts[0]);
  const tail = parts.length > 1 ? dig(parts[parts.length - 1]) : '';
  // סבב 2: אפסים מובילים בחלק הגלוי שבתחילה לא נספרים – לפחות 3 ספרות בעלות משמעות (00***6 / 0***56 – לא מספיק)
  const headS = head.replace(/^0+/, '');
  if (headS.length + tail.length < 3) return 'acct-short';
  if (headS.length + tail.length > A.length) return 'acct-diff';
  if (headS && !A.startsWith(headS)) return 'acct-diff';
  if (tail && !A.endsWith(tail)) return 'acct-diff';
  return '';
}
// קוד בנק (סבב 2): ספרות → הקוד; שם → לפי מילה שלמה מהטבלה. יותר מקוד אחד / לא מוכר → null (לא משווים – לא מנחשים)
// הקודים של הבנקים הגדולים בישראל (הנחה – לא נבדק מול מקור רשמי בסבב הזה). בטבלה רק מילים חד-משמעיות ("בינלאומי" ≠ "לאומי" – מילה שלמה)
const BANK_W = Object.freeze({ 'לאומי': 10, 'leumi': 10, 'דיסקונט': 11, 'discount': 11, 'הפועלים': 12, 'פועלים': 12, 'hapoalim': 12, 'poalim': 12,
  'מרכנתיל': 17, 'mercantile': 17, 'מזרחי': 20, 'טפחות': 20, 'mizrahi': 20, 'tefahot': 20, 'הבינלאומי': 31, 'בינלאומי': 31, 'fibi': 31,
  'מסד': 46, 'massad': 46, 'יהב': 4, 'yahav': 4 });
function bankCode(v) {
  const w = nameWords(v);
  if (!w.length) return null;
  const set = new Set();
  for (const t of w) {
    if (/^\d{1,3}$/.test(t)) set.add(Number(t));
    else if (Object.prototype.hasOwnProperty.call(BANK_W, t)) set.add(BANK_W[t]);
  }
  return set.size === 1 ? [...set][0] : null;
}
function bankWhy(bank, ai, bizName) {
  const b = bank && typeof bank === 'object' && !Array.isArray(bank) ? bank : {};
  // חשבון שכולו אפסים (או פחות מ-3 ספרות בעלות משמעות) – לא נחשב פרטי בנק תקינים
  if (!/^\d{3,12}$/.test(String(b.acct || '')) || nz(b.acct).length < 3) return 'no-bank';
  const a = ai || {}, to = a.to || {};
  // סבב 2: יש באסמכתא ספרות של מספר חשבון – תמיד בודקים חשבון + סניף + בנק, בלי קשר ל-via (המודל לא בוחר את המסלול)
  if (dig(to.acct)) {
    const w = acctWhy(to.acct, b.acct);
    if (w) return w;
    if (dig(to.branch) && dig(b.branch) && nz(to.branch) !== nz(b.branch)) return 'branch-diff';
    const c1 = bankCode(to.bank), c2 = bankCode(b.bankName);
    if (c1 != null && c2 != null && c1 !== c2) return 'bank-diff';
    return '';
  }
  // 16.12.2026 (החלטת בעל העסק): ביט / פייבוקס בלי מספר חשבון באסמכתא – תמיד למנהל (אין יותר אישור לפי שם המוטב בלבד).
  //   sameName / no-payee / payee-diff נשארים מיוצאים (תאימות), אבל לא משמשים להחלטה.
  if (a.via === 'bit' || a.via === 'paybox') return 'no-acct-app';
  return 'no-acct';
}
// x: { stop, off (רשמי), arOn (מסמכים פעילים), auth, sus, old, staff, cust:{ n, blk }, ai (aiOf), dateWhy, invD (תאריך החשבונית), match, refDup, dupMail, dayN, custDayN, ownerOk, perm (סיבת חסימה או ''), bankWhy (החלטה 8 – bankWhy() או ''), refInv }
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
  if (x.bankWhy) out.push(x.bankWhy); // החלטה 8
  if (x.refInv) out.push('ref-inv'); // סבב 2: מספר האסמכתא = מספר מסמך של העסק (כנראה חשבונית / תזכורת שנשלחה בחזרה)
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
  'no-bank': 'לא מולאו פרטי חשבון הבנק של העסק (בהגדרות אישור הזמנה – "פרטי חשבון בנק להעברה"). בלעדיהם אי אפשר לוודא שהכסף הגיע אליכם, ולכן קבלה לא יוצאת לבד. מלאו מספר חשבון כדי שהקבלות יצאו לבד',
  'no-acct-app': 'ביט / פייבוקס בלי מספר חשבון באסמכתא – לפי ההחלטה שלך עובר לבדיקה שלך ולא מפיק קבלה לבד',
  'no-acct': 'באסמכתא לא מופיע מספר החשבון שאליו הועבר הכסף – אי אפשר לוודא שהועבר לחשבון של העסק',
  'acct-short': 'מספר החשבון באסמכתא מוסתר כמעט כולו – אי אפשר לוודא שהועבר לחשבון של העסק',
  'acct-diff': 'מספר החשבון באסמכתא שונה ממספר החשבון של העסק', 'branch-diff': 'מספר הסניף באסמכתא שונה מהסניף של העסק',
  'bank-diff': 'הבנק באסמכתא שונה מהבנק של העסק', 'ref-inv': 'מספר האסמכתא זהה למספר של מסמך של העסק – ייתכן שנשלחה בחזרה החשבונית או התזכורת ולא אישור העברה',
  'no-payee': 'באסמכתא (ביט / פייבוקס) לא מופיע שם המוטב – אי אפשר לוודא שהכסף הועבר לעסק',
  'payee-diff': 'שם המוטב באסמכתא (ביט / פייבוקס) לא זהה לשם בעל החשבון או לשם העסק',
});
const whyTxt = (no) => [...new Set((no || []).map((k) => WHY[k] || k))].join('; ');
const sha = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
// מזהה האסמכתא לפי טביעת הקובץ (sec_inv/{f+sha}): אותו קובץ → אותו מזהה → create נכשל → אין טיפול כפול
function proofIdOf(invId) { const m = /^f([0-9a-f]{40})$/.exec(String(invId || '')); return m ? 'pa' + m[1].slice(0, 38) : ''; }
// מזהה בקשה קבוע ללקוח + קובץ (arcfg/req_*): ניסיון חוזר מחזיר את אותה קבלה (REQ_RE: 8–40 תווים)
function reqOf(custId, invId) { return 'pa' + sha(String(custId) + '|' + String(invId)).slice(0, 36); }
// מפתח לבדיקת "מספר אסמכתא שכבר שימש" – לקוח + מספר (לא נשמר המספר לבדו במפתח של לקוח אחר)
function refKey(custId, ref) { return ref && ID_RE.test(String(custId || '')) ? sha(custId + '|' + ref).slice(0, 32) : ''; }

module.exports = { VIA, nameWords, sameName, acctWhy, bankCode, bankWhy, AG_MAX, OLD_DAYS, DAY_MAX, CUST_DAY_MAX, FAIL_MAX, AUTO_M, PROOF_M, WHY, agOf, matchOne, dateWhy, refOf, aiOf, paNo, whyTxt, proofIdOf, reqOf, refKey };
