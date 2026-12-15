// תוסף כספית – 0.1.39: בקשות ותשובות של המסוף (PinPadAddon של כספית, XML). טהור – נבדק ב-test/emv.test.js.
// המבנה נלמד מדוחות ההאזנה (12.12.2026) של הקופה של כספית: 003 = מצב המסוף, 001 = חיוב. שום מספר כרטיס לא נקרא ולא נשמר כאן –
// מהתשובה נלקחים רק: הצלחה / כישלון, מספר אישור, 4 ספרות אחרונות וקודי המצב.
//
// 14.12.2026 – דוח האזנה של חיוב 1 ₪ שאושר וזיכוי שלו (0.1.42): התשובה <EMV_Output> עם ResultCode 0, Status 0, AshStatus 0, PinpadStep 9000,
// AuthManpikNo (7 תווים) = מספר האישור, Pan (19 תווים, מוסתר), CardName = שם הכרטיס. זיכוי = אותה פקודה 001 עם TranType 53 ובלי SwitchSend
// (הלקוח מעביר שוב את הכרטיס; התשובה באותו מבנה, ResponseId 3). ביטול מהמסוף: Status 1038, AshStatus 706.
// הזיהוי עדיין זהיר: 'ok' רק עם שלושת הקודים 0, וגם מספר אישור ו-4 ספרות; אחרת → 'unk' (לא ודאי – אצל המנהל, "בדקו במסוף").
(function (root) {
'use strict';
const pad2 = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/[<>&]/g, '');
// RequestId לפקודת מצב – כמו בקופה של כספית (14 ספרות: שנה עד שנייה)
function stampOf(now) { const d = new Date(now); return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds()); }
function xmlReq(fields) { return '<Request>\n' + fields.map(([k, v]) => '  <' + k + '>' + esc(v) + '</' + k + '>').join('\n') + '\n</Request>'; }
function status003(now, term) {
  return xmlReq([['Command', '003']].concat(term ? [['TerminalId', term]] : [], [['TimeoutInSeconds', '60'], ['TermNo', '1'], ['RequestId', stampOf(now)]]));
}
// חיוב רגיל (עסקה אחת, J4) – אותם שדות ובאותו סדר כמו הקופה של כספית. amt באגורות
// ref = זיכוי (TranType 53, בלי SwitchSend – כמו בקופה של כספית, דוח 14.12)
function sale001(amt, term, now, ref) {
  if (!Number.isInteger(amt) || amt <= 0 || amt > 5000000) throw new Error('bad-amt');
  if (!/^\d{1,12}$/.test(String(term || ''))) throw new Error('bad-term');
  const id = String(now);
  return xmlReq([['Command', '001'], ['TerminalId', term], ['TimeoutInSeconds', '60'], ['TermNo', '1'], ['RequestId', id], ['PanEntryMode', 'PinPad'], ['XField', id],
    ['Mti', '100'], ['TranType', ref ? '53' : '1'], ['Amount', String(amt)], ['Currency', '376'], ['CreditTerms', '1'], ['ParameterJ', '4']].concat(ref ? [] : [['SwitchSend', '0']]));
}
const refund001 = (amt, term, now) => sale001(amt, term, now, true);
// תשובת המארח → מחרוזת ה-XML (מחרוזת ישירה, או שדה כמו result / data / xml)
function xmlOf(r) {
  if (typeof r === 'string') return r.indexOf('<') >= 0 ? r : '';
  if (!r || typeof r !== 'object') return '';
  for (const k of ['result', 'xml', 'data', 'response', 'Result', 'Response']) if (typeof r[k] === 'string' && r[k].indexOf('<') >= 0) return r[k];
  for (const k of Object.keys(r).slice(0, 20)) if (typeof r[k] === 'string' && /<\w+>/.test(r[k])) return r[k];
  return '';
}
function tags(x) {
  const o = {}, re = /<([A-Za-z_][\w.-]{0,39})(?:\s[^<>]*)?>([^<]*)<\/\1\s*>/g;
  let m, n = 0;
  while ((m = re.exec(String(x || '').slice(0, 100000))) && n < 300) { if (!(m[1] in o)) o[m[1]] = m[2].trim(); n++; }
  return o;
}
const zero = (v) => v !== undefined && /^0+$/.test(v);
const APPR = ['AuthNo', 'AuthNum', 'AuthCode', 'AuthorizationNo', 'AuthorizationNumber', 'AuthorizationCode', 'ApprovalNumber', 'ApprovalNo', 'ConfirmationNo', 'AuthManpikNo', 'AuthSolekNo']; // AuthCodeManpik / AuthCodeSolek – תו אחד (דגל), לא מספר אישור
const LAST4 = ['Last4Digits', 'Last4', 'CardLast4', 'PanLast4', 'LastDigits'];
const MASKED = ['Pan', 'CardNum', 'CardNumber', 'MaskedPan', 'PanMasked', 'CardNo', 'TruncatedPan'];
// תגית המסוף → 4 הספרות האחרונות: 4 ספרות מפורשות, או 4 הספרות שבסוף מספר הכרטיס (Pan, 19 תווים – המסוף מחזיר אותו מוסתר).
// רק 4 הספרות האלה יוצאות מכאן; שאר המספר לא נשמר ולא נשלח
function last4Of(t) {
  for (const k of LAST4) if (t[k] && /^\d{4}$/.test(t[k])) return t[k];
  for (const k of MASKED) { const v = String(t[k] || '').trim(); const m = /^[\dA-Za-z*#.\s=-]{8,24}?(\d{4})$/.exec(v); if (m) return m[1]; }
  return '';
}
// צורת מספר הכרטיס בלי ספרות (ספרה → 9) – לאבחון בלבד, כשלא זוהו 4 ספרות
function panShape(t) { for (const k of MASKED) if (t[k]) return k + ':' + String(t[k]).slice(0, 30).replace(/\d/g, '9').replace(/[A-Za-z]/g, 'a'); return ''; }
// שם הכרטיס (CardName) – בלי ספרות, עד 20 תווים
// 0.1.49: המסוף מחזיר שם כרטיס בעברית בסדר תצוגה הפוך ("בהז הזיו" = ויזה זהב – חיוב אמיתי 15.12.2026). שם בלי אותיות לטיניות שיש בו עברית – הופכים את סדר התווים
function brandOf(t) {
  let v = String(t.CardName || '').replace(/[\u0000-\u001f\d<>&]/g, '').replace(/\s+/g, ' ').trim();
  if (/[\u0590-\u05ff]/.test(v) && !/[A-Za-z]/.test(v)) v = Array.from(v).reverse().join('').replace(/[()[\]{}]/g, (c) => ({ '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{' })[c]);
  return v.slice(0, 20);
}
function apprOf(t) { for (const k of APPR) { const v = t[k]; if (v && /^[A-Za-z0-9-]{1,20}$/.test(v) && !zero(v)) return v; } return ''; }
// סיווג תשובת חיוב (001). → { st:'ok'|'no'|'unk', appr?, last4?, code, msg? }
function classify001(xml) {
  const t = tags(xml);
  if (!Object.keys(t).length) return { st: 'unk', code: 'no-xml', msg: 'תשובה לא מוכרת מהמסוף' };
  const code = [t.ResultCode, t.Status, t.AshStatus].map((v) => (v === undefined ? '-' : /^\d{1,4}$/.test(v) ? v : '#')).join('/');
  const okish = zero(t.ResultCode) && zero(t.Status) && (t.AshStatus === undefined || zero(t.AshStatus));
  if (okish) {
    const appr = apprOf(t), last4 = last4Of(t), brand = brandOf(t);
    if (appr && last4) return Object.assign({ st: 'ok', appr, last4, code }, brand ? { brand } : {});
    return { st: 'unk', code, shape: panShape(t), msg: 'המסוף החזיר הצלחה, אבל לא זוהו מספר אישור / 4 ספרות – בדקו במסוף' };
  }
  if (t.Status !== undefined && /^\d{1,4}$/.test(t.Status) && !zero(t.Status)) return { st: 'no', code, msg: 'המסוף לא אישר (קוד ' + t.Status + (t.AshStatus ? '/' + t.AshStatus : '') + ')' };
  return { st: 'unk', code, msg: 'תשובה לא ודאית מהמסוף – בדקו במסוף' };
}
const api = Object.freeze({ stampOf, status003, sale001, refund001, xmlOf, tags, classify001, last4Of, apprOf, brandOf, panShape });
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxEmv = api;
})(typeof self !== 'undefined' ? self : this);
