'use strict';
// הורדה בטוחה של קישור ממייל (29.11.2026, "גיטי ↔ מייל" שלב א). בלי חבילה חדשה – node:https בלבד.
// נגד SSRF (גישה של השרת לכתובות פנימיות דרך קישור במייל):
//   - רק https בפורט 443, בלי שם משתמש / סיסמה בכתובת, רק GET, בלי עוגיות ובלי הרשאות, זהות דפדפן כללית.
//   - שם השרת מתורגם לכתובת IP כאן; כל כתובת פרטית / מקומית / שמורה נחסמת (10/8, 127/8, 169.254/16 כולל שרת ה-metadata, 100.64/10,
//     172.16/12, 192.168/16, multicast ושמורות; ::1, fc00::/7, fe80::/10, ff00::/8, v4-mapped ועוד). החיבור נעשה לכתובת שנבדקה (בלי DNS rebinding).
//   - עד 3 הפניות (redirect), וכל אחת נבדקת מחדש מההתחלה. עד 10 שניות לכל ההורדה.
//   - גודל: דף / טקסט עד 1MB, קובץ (PDF / תמונה) עד SI.MAX_FILE – נעצר באמצע ההורדה; גם אחרי פריסת דחיסה (gzip/deflate/br).
//   - סוגי תוכן: text/html, text/plain, application/pdf, image/* בלבד.
//   - http רק ל-127.0.0.1, ורק באמולטור (FUNCTIONS_EMULATOR==='true') – לבדיקות.
// הקישור עצמו מגיע תמיד מרשימה שהשרת חילץ מהמייל (lib/sec-mail-tools.js), לעולם לא כתובת חופשית מהמודל.
// נקודת הרחבה לשלב ב (מילוי טפסים באתרים – לא עכשיו): fetchSafe מיוצא לשימוש חוזר.
// 8.12.2026 (גיטי מורידה קובץ ושולחת לקבוצה – lib/sec-agent-grpfile.js): אפשרויות חדשות, רק כשמעבירים אותן במפורש:
//   o.types  – רשימת סוגי תוכן מותרים (במקום typeOk), o.max – תקרה בבתים (לא מעל SI.MAX_FILE), o.accept – כותרת Accept.
//   עם o.types מוחזר גם cd (Content-Disposition, עד 300 תווים) לשם הקובץ. בלי האפשרויות – התנהגות זהה בדיוק לקודם (מייל, readPage).
// 10.12.2026 (שרשרת גיבוי – lib/sec-agent-grpfile-alt.js): תוספת מידע בלבד לשגיאה שנזרקת, בלי שינוי בהתנהגות:
//   blocked: true – כשל 403 / 429 / 503 עם סימן של חומת הגנה (cf-mitigated, server: cloudflare / akamai וכו'); host / url – הכתובת האחרונה שנוסתה (אחרי הפניות).
//   o.stop – רשימת דומיינים: כתובת (גם אחרי הפניה) שמגיעה לאחד מהם – נעצרת לפני הפנייה אליה (code 'stopped'). רק כשמעבירים אותה.
const dns = require('node:dns');
const net = require('node:net');
const https = require('node:https');
const http = require('node:http');
const zlib = require('node:zlib');

const MAX_REDIRECTS = 3, TOTAL_MS = 10000, HTML_MAX = 1024 * 1024;
const FILE_MAX = () => require('./sec-inv').MAX_FILE;
const UA = 'Mozilla/5.0 (compatible; LinkFetch/1.0)';
const fail = (code) => Object.assign(new Error(code), { code });

// ---------- כתובות IP ----------
function privV4(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  const [a, b, c] = p;
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0 && (c === 0 || c === 2)) || (a === 192 && b === 88 && c === 99) || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100) || (a === 203 && b === 0 && c === 113) || a >= 224;
}
// IPv6 → 8 מספרים (או null אם לא תקין)
function v6Groups(ip) {
  let s = String(ip).toLowerCase().replace(/^\[|\]$/g, '');
  const z = s.indexOf('%'); if (z >= 0) s = s.slice(0, z);
  let tail = [];
  const m = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (m) { const q = m[2].split('.').map(Number); if (q.some((x) => x > 255)) return null; tail = [(q[0] << 8) | q[1], (q[2] << 8) | q[3]]; s = m[1].endsWith('::') ? m[1] : m[1].slice(0, -1); }
  const parts = s.split('::');
  if (parts.length > 2) return null;
  const hx = (t) => (t ? t.split(':') : []).map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  const head = hx(parts[0]), back = parts.length === 2 ? hx(parts[1]) : [];
  const fill = 8 - head.length - back.length - tail.length;
  if (parts.length === 1 && fill !== 0) return null;
  if (fill < 0) return null;
  const g = head.concat(parts.length === 2 ? new Array(fill).fill(0) : [], back, tail);
  return g.length === 8 && g.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? g : null;
}
function privV6(ip) {
  const g = v6Groups(ip);
  if (!g) return true;
  const zero = (n) => g.slice(0, n).every((x) => x === 0);
  if (zero(8)) return true;                                   // ::
  if (zero(7) && g[7] === 1) return true;                     // ::1
  if (zero(5) && g[5] === 0xffff) return true;                // ::ffff:a.b.c.d (v4-mapped) – תמיד נחסם
  if (zero(6)) return true;                                   // ::a.b.c.d (v4-compatible, ישן)
  if ((g[0] & 0xfe00) === 0xfc00) return true;                // fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true; // fe80::/10, fec0::/10
  if ((g[0] & 0xff00) === 0xff00) return true;                // multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true;        // תיעוד
  if (g[0] === 0x64 && g[1] === 0xff9b) return true;          // NAT64 (עלול להוביל ל-IPv4 פרטי)
  if (g[0] === 0x2002) return true;                           // 6to4 (IPv4 מוטמע)
  if (g[0] === 0x2001 && g[1] === 0) return true;             // Teredo
  if (g[0] === 0x100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true; // discard
  return false;
}
function isPrivateIp(ip) {
  const v = net.isIP(String(ip || '').replace(/^\[|\]$/g, ''));
  if (v === 4) return privV4(ip);
  if (v === 6) return privV6(ip);
  return true; // לא כתובת – לא סומכים
}
const emuOk = (u) => process.env.FUNCTIONS_EMULATOR === 'true' && u.protocol === 'http:' && u.hostname === '127.0.0.1';
const BAD_HOST = /(^|\.)(localhost|local|internal|localdomain|home|lan|intranet|corp)$/i;
// בדיקת הכתובת לפני כל פנייה (גם אחרי הפניה). זורק fail(code)
function checkUrl(raw) {
  let u;
  try { u = new URL(String(raw || '')); } catch (e) { throw fail('bad-url'); }
  if (u.username || u.password) throw fail('userinfo');
  const emu = emuOk(u);
  if (!emu) {
    if (u.protocol !== 'https:') throw fail('not-https');
    if (u.port && u.port !== '443') throw fail('port');
  }
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, ''); // סבב בדיקה 1: בלי נקודה בסוף (localhost.)
  if (!host || host.length > 253) throw fail('bad-url');
  if (!emu) {
    if (net.isIP(host)) { if (isPrivateIp(host)) throw fail('private'); }
    else if (BAD_HOST.test(host) || !host.includes('.')) throw fail('private');
  }
  return { u, host, emu };
}
// תרגום שם → כתובת אחת שנבדקה. כל כתובת פרטית ברשימה – חסימה (גם אם יש ציבורית לידה)
async function vet(host, emu, resolve) {
  if (net.isIP(host)) return { address: host, family: net.isIP(host) };
  let L;
  try { L = await (resolve || ((h) => dns.promises.lookup(h, { all: true, verbatim: true })))(host); } catch (e) { throw fail('dns'); }
  L = Array.isArray(L) ? L : [];
  if (!L.length) throw fail('dns');
  if (!emu && L.some((a) => !a || isPrivateIp(a.address))) throw fail('private');
  return { address: L[0].address, family: L[0].family || net.isIP(L[0].address) };
}

// ---------- סוג התוכן ----------
const mainType = (ct) => String(ct || '').split(';')[0].trim().toLowerCase();
function typeOk(ct) { const t = mainType(ct); return t === 'text/html' || t === 'text/plain' || t === 'application/pdf' || /^image\/[a-z0-9.+-]{1,40}$/.test(t); }
const capOf = (ct) => (/^text\//.test(mainType(ct)) ? HTML_MAX : FILE_MAX());
// האפשרויות החדשות (8.12.2026) – מנוקות פעם אחת ב-fetchSafe. null = לא הועברו (ההתנהגות הקודמת)
function optsOf(opt) {
  const types = Array.isArray(opt.types) ? opt.types.filter((t) => typeof t === 'string' && /^[a-z0-9.+-]{1,60}\/[a-z0-9.+-]{1,100}$/.test(t)).map((t) => t.toLowerCase()) : null;
  const max = Number.isInteger(opt.max) && opt.max > 0 ? Math.min(opt.max, FILE_MAX()) : 0;
  const accept = typeof opt.accept === 'string' && opt.accept.length <= 300 && !/[\r\n\u0000-\u001f]/.test(opt.accept) ? opt.accept : '';
  const stop = Array.isArray(opt.stop) ? new Set(opt.stop.filter((h) => typeof h === 'string' && h.length <= 253).map((h) => h.toLowerCase()).slice(0, 50)) : null;
  return { types, max, accept, stop };
}

// סימן חסימה של חומת הגנה (WAF / Cloudflare) – לסיווג הכשל בלבד
const WAF_SRV = /cloudflare|akamai|incapsula|imperva|sucuri|ddos-guard/i;
function wafOf(st, h) {
  if (st !== 403 && st !== 429 && st !== 503) return false;
  h = h || {};
  return !!(h['cf-mitigated'] || h['x-iinfo'] || h['x-sucuri-id'] || WAF_SRV.test(String(h.server || '')));
}
// פנייה אחת (בלי הפניות). מחזירה { status, loc, ctype, buf }
function once(c, ip, o) {
  return new Promise((resolve, reject) => {
    let done = false;
    const end = (err, v) => { if (done) return; done = true; if (err) reject(err); else resolve(v); };
    const mod = c.emu ? http : https;
    const lookup = (h, opts, cb) => { if (opts && opts.all) cb(null, [{ address: ip.address, family: ip.family }]); else cb(null, ip.address, ip.family); };
    const req = mod.request({ protocol: c.u.protocol, hostname: c.host, port: c.u.port || (c.emu ? 80 : 443), path: (c.u.pathname || '/') + (c.u.search || ''), method: 'GET', lookup, agent: false,
      headers: { 'User-Agent': UA, Accept: o.x.accept || 'text/html,text/plain,application/pdf,image/*;q=0.9,*/*;q=0.1', 'Accept-Encoding': 'gzip, deflate, br' } }, (res) => {
      const st = res.statusCode || 0;
      if (st >= 300 && st < 400 && res.headers.location) { res.resume(); return end(null, { status: st, loc: String(res.headers.location) }); }
      if (st < 200 || st >= 300) { res.resume(); const e = fail('http-' + st); if (wafOf(st, res.headers)) e.blocked = true; return end(e); }
      const ctype = String(res.headers['content-type'] || '');
      if (o.x.types ? !o.x.types.includes(mainType(ctype)) : !typeOk(ctype)) { res.destroy(); return end(fail('type')); }
      const cap = o.x.max || capOf(ctype);
      if (Number(res.headers['content-length']) > cap) { res.destroy(); return end(fail('too-big')); }
      const enc = String(res.headers['content-encoding'] || 'identity').trim().toLowerCase();
      let src = res;
      if (enc === 'gzip' || enc === 'x-gzip') src = res.pipe(zlib.createGunzip());
      else if (enc === 'deflate') src = res.pipe(zlib.createInflate());
      else if (enc === 'br') src = res.pipe(zlib.createBrotliDecompress());
      else if (enc !== 'identity' && enc !== '') { res.destroy(); return end(fail('encoding')); }
      const chunks = []; let n = 0;
      src.on('data', (ch) => { n += ch.length; if (n > cap) { res.destroy(); if (src !== res) src.destroy(); return end(fail('too-big')); } chunks.push(ch); });
      src.on('end', () => end(null, { status: st, ctype, buf: Buffer.concat(chunks), cd: String(res.headers['content-disposition'] || '').slice(0, 300) }));
      src.on('error', () => end(fail('read')));
      res.on('error', () => end(fail('read')));
    });
    o.reqs.push(req);
    req.on('error', (e) => end(o.timedOut() ? fail('timeout') : fail('net')));
    req.end();
  });
}

// הורדה בטוחה. o: { resolve (לבדיקות – תרגום שם מדומה), totalMs, types?, max?, accept? }. מחזירה { url, status, ctype, type, buf } (+ cd עם types). זורקת Error עם code
async function fetchSafe(raw, o) {
  const opt = o || {};
  const x = optsOf(opt);
  const reqs = [];
  let to = false, timer;
  const tmo = new Promise((_, rej) => { timer = setTimeout(() => { to = true; reqs.forEach((r) => { try { r.destroy(); } catch (e) { /* */ } }); rej(fail('timeout')); }, opt.totalMs || TOTAL_MS); });
  let cur = null; // הכתובת האחרונה שנוסתה – רק לתיאור השגיאה
  const run = async () => {
    let url = String(raw || '');
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const c = checkUrl(url);
      cur = c;
      if (x.stop && x.stop.has(c.host.toLowerCase())) throw fail('stopped');
      const ip = await vet(c.host, c.emu, opt.resolve);
      if (to) throw fail('timeout');
      const r = await once(c, ip, { reqs, timedOut: () => to, x });
      if (r.loc) {
        if (hop === MAX_REDIRECTS) throw fail('redirects');
        try { url = new URL(r.loc, c.u).href; } catch (e) { throw fail('bad-url'); }
        continue;
      }
      const out = { url: c.u.href, status: r.status, ctype: r.ctype, type: mainType(r.ctype), buf: r.buf };
      if (x.types) out.cd = r.cd;
      return out;
    }
    throw fail('redirects');
  };
  try { return await Promise.race([run(), tmo]); } catch (e) {
    if (e && e.code && cur && !e.host) { e.host = cur.host; e.url = cur.u.href; }
    throw e;
  } finally { clearTimeout(timer); }
}

// דף HTML → טקסט פשוט (בלי סקריפטים וסגנונות), לקריאה בלבד
function htmlText(s) {
  const t = String(s || '');
  const title = (/<title[^>]*>([\s\S]{0,300}?)<\/title>/i.exec(t) || [])[1] || '';
  const body = t.replace(/<(script|style|noscript|template)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|li|h\d|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n').trim();
  return { title: title.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 200), text: body };
}

module.exports = { fetchSafe, checkUrl, isPrivateIp, typeOk, htmlText, wafOf, MAX_REDIRECTS, TOTAL_MS, HTML_MAX };
