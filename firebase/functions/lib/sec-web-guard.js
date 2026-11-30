'use strict';
// טופס באתר (מילוי טפסים W1/W2, 29.11.2026): בדיקות כתובת וטביעת מבנה – לוגיקה טהורה, בלי רשת.
// הקובץ קיים בשני עותקים זהים: firebase/functions-forms/lib/guard.js (הדפדפן) ו-firebase/functions/lib/sec-web-guard.js (secMail).
// בדיקה (sec-web.unit.test.js) מוודאת שהם זהים בייט־בבייט – משנים את שניהם יחד.
//   urlCheck(u, o) – רק https, פורט 443, בלי משתמש/סיסמה, בלי כתובת IP, בלי localhost / שמות פנימיים / metadata, בלי מקצרי קישורים.
//   ipBad(ip)      – כתובת פנימית / פרטית / loopback / link-local / metadata / CGNAT / multicast / שמורה (IPv4 ו-IPv6, כולל IPv4 בתוך IPv6).
//   hostAllowed(h, allow) – הדומיין של העמוד הראשי חייב להיות בדיוק אחד מהדומיינים שהמנהל אישר (ו-forms.gle → docs.google.com בלבד).
//   cleanFields(raw) – ניקוי רשימת השדות שהדפדפן החזיר (תוויות עד 120 תווים, סוגים מרשימה סגורה) – זה מה שהמודל רואה.
//   fpOf(form)     – טביעת מבנה הטופס (כתובת השליחה + שדות: סוג, שם, תווית, חובה, אפשרויות). שינוי במבנה → טביעה אחרת → לא שולחים.
const crypto = require('node:crypto');
const net = require('node:net');

const URL_MAX = 2000, LAB_MAX = 120, OPT_MAX = 30, OPT_LEN = 80, FIELDS_MAX = 80, NAME_MAX = 80;
const TYPES = Object.freeze(['txt', 'chk', 'rad', 'sel', 'date']);
const SHORT = new Set(['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'buff.ly', 'cutt.ly', 'rebrand.ly', 'shorturl.at', 'tiny.cc', 'rb.gy', 'lnkd.in', 'did.li', 's.id', 't.ly', 'bl.ink']);
const REDIR = Object.freeze({ 'forms.gle': 'docs.google.com' }); // הפניה מותרת יחידה: קישור מקוצר של Google Forms → הטופס עצמו
const BAD_HOST = /(^|\.)(localhost|local|internal|intranet|lan|home|corp|localdomain|home\.arpa|in-addr\.arpa|ip6\.arpa)$/;
// סיבות עצירה (הדפדפן ו-secMail) → הסבר למנהל
const WHY = Object.freeze({
  url: 'הקישור לא תקין', http: 'רק אתרים מאובטחים (https)', port: 'כתובת עם פורט מיוחד', ip: 'כתובת IP במקום שם אתר', host: 'כתובת פנימית', short: 'קישור מקוצר – פתחו אותו בעצמכם ושלחו את הקישור המלא',
  internal: 'האתר מפנה לכתובת פנימית', dom: 'האתר לא אושר', redir: 'האתר העביר לאתר אחר', pw: 'הטופס דורש סיסמה / כניסה', captcha: 'בטופס יש אימות "אני לא רובוט"',
  pay: 'הטופס כולל תשלום או פרטי כרטיס אשראי', file: 'הטופס מבקש להעלות קובץ', multi: 'בעמוד יש כמה טפסים', step: 'הטופס בנוי מכמה שלבים', 'no-form': 'לא מצאתי בעמוד טופס למילוי',
  'no-submit': 'לא מצאתי בטופס כפתור שליחה', action: 'הטופס נשלח לאתר אחר', changed: 'הטופס באתר השתנה מאז הצילום', req: 'חסר ערך בשדה חובה', download: 'האתר ניסה להוריד קובץ',
  popup: 'האתר פתח חלון נוסף', auto: 'האתר מנסה לשלוח או לעבור עמוד לבד בזמן ההקלדה', fill: 'לא הצלחתי למלא את אחד השדות', load: 'האתר לא נטען', time: 'האתר איטי מדי', big: 'העמוד גדול מדי', 'no-browser': 'הדפדפן של המזכירה עוד לא זמין', fields: 'יותר מדי שדות בטופס' });

function v4Bad(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) || (a === 192 && b === 0 && p[2] === 0) || (a === 192 && b === 0 && p[2] === 2) || (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && p[2] === 100) || (a === 203 && b === 0 && p[2] === 113);
}
// IPv6 → 8 מספרים של 16 סיביות (או null)
function v6Parts(ip) {
  let s = String(ip).toLowerCase().replace(/^\[|\]$/g, '');
  const pc = s.indexOf('%'); if (pc >= 0) s = s.slice(0, pc);
  const m = /^(.*:)(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (m) { if (!net.isIPv4(m[2])) return null; const q = m[2].split('.').map(Number); s = m[1] + ((q[0] << 8) + q[1]).toString(16) + ':' + ((q[2] << 8) + q[3]).toString(16); }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const h = (x) => (x ? x.split(':').filter((y) => y !== '').map((y) => parseInt(y, 16)) : []);
  const a = h(halves[0]), b = halves.length === 2 ? h(halves[1]) : [];
  let all;
  if (halves.length === 2) { const z = 8 - a.length - b.length; if (z < 1) return null; all = a.concat(new Array(z).fill(0), b); } else all = a;
  return all.length === 8 && all.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? all : null;
}
function ipBad(ip) {
  const s = String(ip || '').trim();
  if (net.isIPv4(s)) return v4Bad(s);
  if (!net.isIPv6(s.replace(/^\[|\]$/g, ''))) return true; // לא כתובת – חסום
  const p = v6Parts(s);
  if (!p) return true;
  if (p.every((x) => x === 0)) return true; // ::
  if (p.slice(0, 7).every((x) => x === 0) && p[7] === 1) return true; // ::1
  const v4 = (i) => [p[i] >> 8, p[i] & 255, p[i + 1] >> 8, p[i + 1] & 255].join('.');
  if (p.slice(0, 5).every((x) => x === 0) && (p[5] === 0xffff || p[5] === 0)) return v4Bad(v4(6)); // ::ffff:a.b.c.d / ::a.b.c.d
  if (p[0] === 0x64 && p[1] === 0xff9b) return v4Bad(v4(6)); // NAT64
  if (p[0] === 0x2002) return v4Bad(v4(1)); // 6to4
  if ((p[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((p[0] & 0xffc0) === 0xfe80 || (p[0] & 0xffc0) === 0xfec0) return true; // link-local / site-local
  if ((p[0] & 0xff00) === 0xff00) return true; // multicast
  if (p[0] === 0x2001 && p[1] === 0x0db8) return true; // תיעוד
  if (p[0] === 0x2001 && p[1] < 0x200) return true; // Teredo / שמורות
  if (p[0] === 0x0100 && p[1] === 0 && p[2] === 0 && p[3] === 0) return true;
  return false;
}
const isIp = (h) => net.isIP(String(h || '').replace(/^\[|\]$/g, '')) !== 0 || /^\d+$/.test(h) || /^0x[0-9a-f]+$/i.test(h) || /^[\d.]+$/.test(h);

// o: { ports:[443] } (בדיקות בלבד – פורט של שרת מקומי). מחזיר { ok:true, url, host } | { why }
function urlCheck(u, o) {
  const ports = (o && Array.isArray(o.ports) ? o.ports : [443]).map(String);
  if (typeof u !== 'string' || !u || u.length > URL_MAX || /[\s<>"\\^`{|}]/.test(u.trim())) return { why: 'url' };
  let x;
  try { x = new URL(u.trim()); } catch (e) { return { why: 'url' }; }
  if (x.protocol !== 'https:') return { why: 'http' };
  if (x.username || x.password) return { why: 'url' };
  if (!(x.port === '' ? ports.includes('443') : ports.includes(x.port))) return { why: 'port' };
  const h = x.hostname.toLowerCase().replace(/\.$/, '');
  if (!h || h.length > 253) return { why: 'url' };
  if (isIp(h)) return { why: 'ip' };
  if (!h.includes('.') || BAD_HOST.test(h) || h === 'metadata.google.internal' || h.startsWith('metadata.') || !/^[a-z0-9.-]+$/.test(h) || h.split('.').some((l) => !l || l.length > 63 || l.startsWith('-') || l.endsWith('-'))) return { why: 'host' };
  if (SHORT.has(h)) return { why: 'short' };
  x.hash = '';
  return { ok: true, url: x.href, host: h };
}
// הדומיינים שמותר לעמוד הראשי להיות בהם, לפי הדומיין שאושר (בדיוק אותו שם, בלי תת־דומיינים)
function allowOf(host) { const h = String(host || '').toLowerCase(); return REDIR[h] ? [h, REDIR[h]] : [h]; }
function hostAllowed(h, allow) {
  const x = String(h || '').toLowerCase().replace(/\.$/, '');
  return !!x && (Array.isArray(allow) ? allow : []).some((a) => allowOf(a).includes(x));
}

// ---------- שדות ----------
const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const clean = (v, n) => (typeof v === 'string' ? v.replace(CTRL, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
// raw: [{ id:'w1', t, name, lab, req, opts, max }] → רק שדות תקינים, עד FIELDS_MAX
function cleanFields(raw) {
  const out = [], seen = new Set();
  for (const f of Array.isArray(raw) ? raw.slice(0, FIELDS_MAX) : []) {
    if (!f || typeof f.id !== 'string' || !/^w\d{1,3}$/.test(f.id) || seen.has(f.id) || !TYPES.includes(f.t)) continue;
    seen.add(f.id);
    const o = { id: f.id, t: f.t, lab: clean(f.lab, LAB_MAX) || clean(f.name, LAB_MAX) || 'שדה ' + f.id.slice(1), name: clean(f.name, NAME_MAX), req: f.req === true };
    if (f.t === 'rad' || f.t === 'sel') o.opts = (Array.isArray(f.opts) ? f.opts : []).map((x) => clean(x, OPT_LEN)).filter(Boolean).slice(0, OPT_MAX);
    if (Number.isInteger(f.max) && f.max > 0 && f.max < 100000) o.max = f.max;
    out.push(o);
  }
  return out;
}
// form: { action:'https://host/path', fields:[...] } → sha256 hex. הכתובת בלי פרמטרים (אסימונים משתנים בכל טעינה)
function fpOf(form) {
  const f = form || {};
  let a = '';
  try { const x = new URL(String(f.action || '')); a = x.protocol + '//' + x.hostname.toLowerCase() + x.pathname; } catch (e) { a = ''; }
  const L = cleanFields(f.fields).map((x) => [x.id, x.t, x.name, x.lab, x.req ? 1 : 0, (x.opts || []).join('\u0001')]);
  return crypto.createHash('sha256').update(JSON.stringify({ a, L })).digest('hex');
}
// ערכים למילוי: רק לשדות שברשימה, טקסט עד 500 תווים
function cleanVals(vals, fields) {
  const ids = new Set((fields || []).map((f) => f.id)), out = {};
  if (!vals || typeof vals !== 'object' || Array.isArray(vals)) return out;
  for (const [k, v] of Object.entries(vals)) if (ids.has(k) && typeof v === 'string' && v.length <= 500) out[k] = v.replace(CTRL, ' ');
  return out;
}
const valsSha = (vals) => crypto.createHash('sha256').update(JSON.stringify(Object.keys(vals || {}).sort().map((k) => [k, vals[k]]))).digest('hex');

module.exports = { WHY, TYPES, SHORT, REDIR, URL_MAX, FIELDS_MAX, ipBad, isIp, urlCheck, allowOf, hostAllowed, cleanFields, fpOf, cleanVals, valsSha, clean };
