'use strict';
// מסך "מייל" באפליקציה (22.12.2026): פענוח מלא של שרשור Gmail לתצוגה, ובניית מייל יוצא עם כמה נמענים וקבצים. לוגיקה טהורה – בלי מסד נתונים ובלי רשת.
// תוכן המייל הוא מידע מצד זר: ה-HTML מנוקה כאן, ובאפליקציה מוצג במסגרת סגורה בלי הרצת קוד (sandbox + CSP) ובלי טעינת תמונות מרוחקות עד שמבקשים.
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const G = require('./sec-google');

const bad = (r, m) => new HttpsError('invalid-argument', m, { reason: r });
const HTML_MAX = 600 * 1024, TEXT_MAX = 200 * 1024, TO_MAX = 50, ATT_N = 10, ATT_TOT = 18 * 1024 * 1024, BODY_MAX = 50000;
const FOLD = Object.freeze({ inbox: ['INBOX'], sent: ['SENT'], star: ['STARRED'], all: [], spam: ['SPAM'], trash: ['TRASH'] });

const hOf = (p, n) => { const x = (p && Array.isArray(p.headers) ? p.headers : []).find((h) => h && String(h.name).toLowerCase() === n); return x ? String(x.value || '') : ''; };
const dec = (s) => G.clean(G.decodeWords(String(s || '').replace(/\?=\s+=\?/g, '?==?')), 2000);
// "שם" <a@b>, c@d → [{ n, a }]
function addrs(v) {
  const s = dec(v), out = [];
  for (const m of s.matchAll(/(?:"((?:[^"\\]|\\.)*)"|([^<>",;]*?))\s*<([^<>\s]+@[^<>\s]+)>|([^\s<>",;]+@[^\s<>",;]+)/g)) {
    const a = G.addrOf(m[3] || m[4]);
    if (a && !out.some((x) => x.a === a)) out.push({ n: G.clean((m[1] || m[2] || '').replace(/\\(.)/g, '$1'), 80), a });
    if (out.length >= 100) break;
  }
  return out;
}
// Gmail מחזיר את הבתים של החלק. לרוב UTF-8; מייל ישן בעברית יכול להיות windows-1255 / iso-8859-8
function bytesText(buf, ct) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { /* לא UTF-8 */ }
  let cs = ((/charset\s*=\s*"?([\w-]+)/i.exec(ct || '') || [])[1] || 'windows-1255').toLowerCase();
  if (/^iso-8859-8/.test(cs) || /^utf-?8$/.test(cs)) cs = 'windows-1255';
  try { return new TextDecoder(cs).decode(buf); } catch (e) { return buf.toString('utf8'); }
}
const b64 = (s) => Buffer.from(String(s || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');

function cleanHtml(h) {
  let s = String(h).slice(0, HTML_MAX * 2);
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  for (let i = 0; i < 3; i++) {
    s = s.replace(/<(script|iframe|object|embed|applet|noscript|template|svg|math|title)\b[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<\/?(script|iframe|object|embed|applet|noscript|template|svg|math|title|form|input|button|textarea|select|base|meta|link|frame|frameset|html|head|body|!doctype)\b[^>]*>/gi, '');
  }
  s = s.replace(/<([a-z][a-z0-9:]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/gi, (all, t, a) => '<' + t + a
    .replace(/(?<=[\s/"'])on[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\b(href|src|action|background|srcset|formaction)\s*=\s*("\s*(?:javascript|vbscript|data:text)[^"]*"|'\s*(?:javascript|vbscript|data:text)[^']*'|(?:javascript|vbscript):[^\s>]*)/gi, '') + '>');
  return s.slice(0, HTML_MAX);
}
function bodyOf(payload) {
  let html = '', plain = '';
  const att = [];
  const walk = (p, dep) => {
    if (!p || dep > 12) return;
    const mt = String(p.mimeType || '').toLowerCase(), b = p.body || {};
    if (p.filename || (b.attachmentId && !/^text\/(html|plain)$/.test(mt))) {
      const cid = hOf(p, 'content-id').replace(/[<>\s]/g, '').slice(0, 200);
      if (att.length < 60) att.push({ id: typeof b.attachmentId === 'string' ? b.attachmentId : '', fn: dec(p.filename).slice(0, 150) || (cid ? 'image' : 'file'), mime: mt.slice(0, 80), size: Number(b.size) || 0, cid, inl: /^inline/i.test(hOf(p, 'content-disposition')), data: b.attachmentId ? '' : String(b.data || '') });
      return;
    }
    if (mt === 'text/plain' && b.data) plain += (plain ? '\n' : '') + bytesText(b64(b.data), hOf(p, 'content-type'));
    else if (mt === 'text/html' && b.data) html += bytesText(b64(b.data), hOf(p, 'content-type'));
    for (const c of Array.isArray(p.parts) ? p.parts.slice(0, 80) : []) walk(c, dep + 1);
  };
  walk(payload, 0);
  return { html: html ? cleanHtml(html) : '', text: plain.slice(0, TEXT_MAX), att };
}
function msgOf(m) {
  const p = m.payload || {}, L = Array.isArray(m.labelIds) ? m.labelIds : [], b = bodyOf(p);
  return {
    id: String(m.id || ''), from: addrs(hOf(p, 'from'))[0] || { n: dec(hOf(p, 'from')).slice(0, 100), a: '' }, to: addrs(hOf(p, 'to')), cc: addrs(hOf(p, 'cc')), bcc: addrs(hOf(p, 'bcc')), rto: addrs(hOf(p, 'reply-to')),
    subj: dec(hOf(p, 'subject')).slice(0, 400), t: Number(m.internalDate) || 0, mid: (/<[^<>\s]{3,300}>/.exec(hOf(p, 'message-id')) || [''])[0],
    refs: (hOf(p, 'references').match(/<[^<>\s]{3,300}>/g) || []).slice(-20), un: L.includes('UNREAD'), star: L.includes('STARRED'), sent: L.includes('SENT'), draft: L.includes('DRAFT'), spam: L.includes('SPAM'), trash: L.includes('TRASH'),
    html: b.html, text: b.text, att: b.att,
  };
}
// שורה ברשימה: שרשור (format=metadata)
function rowOf(th, me) {
  const M = (Array.isArray(th && th.messages) ? th.messages : []).filter((m) => m && !(m.labelIds || []).includes('DRAFT'));
  if (!M.length) return null;
  const last = M[M.length - 1], who = [];
  for (const m of M) { const a = addrs(hOf(m.payload, 'from'))[0], sent = (m.labelIds || []).includes('SENT') || (a && a.a === me); const n = sent ? 'אני' : a ? a.n || a.a : ''; if (n && !who.includes(n)) who.push(n); }
  const to = addrs(hOf(last.payload, 'to'));
  return {
    id: String(th.id), subj: dec(hOf(M[0].payload, 'subject')).slice(0, 200), who: who.slice(-4), to: to.slice(0, 3).map((x) => x.n || x.a), snip: G.clean(G.ents(last.snippet || ''), 160), t: Number(last.internalDate) || 0, n: M.length,
    un: M.some((m) => (m.labelIds || []).includes('UNREAD')), star: M.some((m) => (m.labelIds || []).includes('STARRED')), att: M.some((m) => /^multipart\/mixed/i.test(String((m.payload || {}).mimeType || ''))),
  };
}

// ---------- מייל יוצא ----------
const list = (v, max) => {
  const L = Array.isArray(v) ? v : [];
  if (L.length > (max || TO_MAX)) throw bad('too-many', 'עד ' + (max || TO_MAX) + ' נמענים במייל אחד');
  return [...new Set(L.map((x) => { const a = G.addrOf(x); if (!a) throw bad('bad-to', 'כתובת לא תקינה: ' + String(x).slice(0, 80)); return a; }))];
};
// eslint-disable-next-line no-control-regex
const fnOf = (v) => String(v || '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069"\\/;:<>*?|=]/g, '_').replace(/\s+/g, ' ').trim().slice(-120) || 'file';
const mimeOk = (v) => (/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/i.test(String(v || '')) && String(v).length < 100 ? String(v).toLowerCase() : 'application/octet-stream');
function files(v) {
  const L = Array.isArray(v) ? v : [];
  if (L.length > ATT_N) throw bad('bad-att', 'עד ' + ATT_N + ' קבצים במייל');
  let tot = 0;
  return L.map((f) => {
    const s = f && typeof f.b64 === 'string' ? f.b64 : '';
    if (!s || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw bad('bad-att', 'קובץ מצורף לא תקין');
    const buf = Buffer.from(s, 'base64'); tot += buf.length;
    if (tot > ATT_TOT) throw bad('att-big', 'הקבצים גדולים מדי (עד 18MB במייל אחד)');
    return { fn: fnOf(f.fn), mime: mimeOk(f.mime), buf };
  });
}
const wrap76 = (b) => b.toString('base64').replace(/(.{76})/g, '$1\r\n').replace(/\r\n$/, '');
const escH = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const link = (s) => s.replace(/https?:\/\/[^\s<>"]+/g, (u) => '<a href="' + u + '">' + u + '</a>');
// כותרת ארוכה: כל מילה מקודדת עד 75 תווים (RFC 2047), בלי לחתוך תו באמצע
function word(s) {
  const v = G.hdr(s);
  if (/^[\x20-\x7e]*$/.test(v)) return v;
  const out = []; let cur = '';
  for (const ch of v) { if (Buffer.byteLength(cur + ch) > 42) { out.push(cur); cur = ''; } cur += ch; }
  out.push(cur);
  return out.map((x) => '=?UTF-8?B?' + Buffer.from(x, 'utf8').toString('base64') + '?=').join('\r\n ');
}
function build(o) {
  const to = list(o.to), cc = list(o.cc), bcc = list(o.bcc);
  if (!to.length && !cc.length && !bcc.length) throw bad('bad-to', 'צריך לכתוב למי לשלוח');
  if (to.length + cc.length + bcc.length > TO_MAX) throw bad('too-many', 'עד ' + TO_MAX + ' נמענים במייל אחד');
  const text = typeof o.text === 'string' ? o.text.replace(/\r\n?/g, '\n').slice(0, BODY_MAX) : '', att = o.att || [];
  if (!text.trim() && !att.length) throw bad('empty', 'המייל ריק');
  const H = [];
  if (to.length) H.push('To: ' + to.join(',\r\n '));
  if (cc.length) H.push('Cc: ' + cc.join(',\r\n '));
  if (bcc.length) H.push('Bcc: ' + bcc.join(',\r\n '));
  H.push('Subject: ' + word(String(o.subj || '').slice(0, 300)), 'MIME-Version: 1.0');
  const ok = (x) => /^<[^<>\s]{3,300}>$/.test(String(x || ''));
  if (ok(o.irt)) H.push('In-Reply-To: ' + o.irt, 'References: ' + [...new Set((Array.isArray(o.refs) ? o.refs : []).filter(ok).slice(-15).concat(o.irt))].join('\r\n '));
  const rtl = /[\u0590-\u06ff]/.test(text + String(o.subj || ''));
  // מייל שהועבר / צוטט: המקור המנוקה מצורף מתחת לטקסט
  const quote = typeof o.quote === 'string' && o.quote ? '<br><div style="border-top:1px solid #ccc;margin-top:12px;padding-top:12px">' + o.quote + '</div>' : '';
  const html = '<div dir="' + (rtl ? 'rtl' : 'ltr') + '" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;text-align:' + (rtl ? 'right' : 'left') + '">' + link(escH(text)).replace(/\n/g, '<br>') + '</div>' + quote;
  const a = 'alt_' + crypto.randomBytes(12).toString('hex'), m = 'mix_' + crypto.randomBytes(12).toString('hex');
  const part = (ct, s) => '--' + a + '\r\nContent-Type: ' + ct + '; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n' + wrap76(Buffer.from(s, 'utf8')) + '\r\n';
  const alt = part('text/plain', text + (o.quoteText ? '\n\n----------\n' + String(o.quoteText).slice(0, TEXT_MAX) : '')) + part('text/html', html) + '--' + a + '--';
  if (!att.length) return Buffer.from(H.concat('Content-Type: multipart/alternative; boundary="' + a + '"').join('\r\n') + '\r\n\r\n' + alt + '\r\n', 'utf8');
  const P = [H.concat('Content-Type: multipart/mixed; boundary="' + m + '"').join('\r\n') + '\r\n', '--' + m, 'Content-Type: multipart/alternative; boundary="' + a + '"\r\n', alt];
  for (const f of att) {
    const asc = /^[\x20-\x7e]+$/.test(f.fn) ? f.fn : 'file' + (/\.[a-z0-9]{1,8}$/i.exec(f.fn) || [''])[0];
    P.push('--' + m, 'Content-Type: ' + f.mime + '; name="' + asc + '"', 'Content-Disposition: attachment; filename="' + asc + '"' + (asc === f.fn ? '' : ";\r\n filename*=UTF-8''" + encodeURIComponent(f.fn).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())), 'Content-Transfer-Encoding: base64\r\n', wrap76(f.buf));
  }
  P.push('--' + m + '--', '');
  return Buffer.from(P.join('\r\n'), 'utf8');
}

module.exports = { FOLD, hOf, dec, addrs, msgOf, rowOf, build, files, cleanHtml, bytesText, fnOf, mimeOk, ATT_TOT, bodyOf };
