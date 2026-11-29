'use strict';
// סבב 2 (ליקוי 1): כל חיבור רשת של הדפדפן עובר כאן **לפני** שהוא נפתח – proxy קטן בתוך התהליך (HTTP CONNECT בלבד).
//   - רק CONNECT לפורט מותר (443; בבדיקות – פורט השרת המקומי). בקשת http רגילה (GET http://...) – 403. אין חיבור ישיר מהדפדפן לשום מקום.
//   - השם מתפענח כאן (לא בדפדפן). אם אחת הכתובות פנימית / פרטית / loopback / link-local / metadata / IPv6 מקבילה – 403, בלי לפתוח חיבור.
//   - החיבור נפתח רק לכתובת שנבדקה (לא מפענחים שוב) – סוגר DNS rebinding. כך גם הפניות, משאבי משנה, fetch מהעמוד ו-WebSocket (wss עובר ב-CONNECT).
//   - only(allow) – שלב השליחה: חיבור רק לאתר שאושר (G.hostAllowed), גם GET וגם WebSocket; חיבורים קיימים נסגרים.
//   - lock() – ניתוק מלא (שלב הצילום / המילוי): כל CONNECT נדחה, וחיבורים פתוחים נסגרים.
// o: { lookup(host) → [{address}], ports:[443], dial(host, port, ip) → {host, port} (בדיקות בלבד: חיבור לשרת המקומי), log(ev) }
const http = require('node:http');
const net = require('node:net');
const dns = require('node:dns');
const G = require('./guard');

const MAX_CONN = 200;
async function check(host, o) {
  const h = String(host || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!h) return { why: 'url' };
  if (G.isIp(h)) return G.ipBad(h) ? { why: 'internal' } : { ip: h };
  if (!/^[a-z0-9.-]+$/.test(h) || h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return { why: 'internal' };
  let a;
  try { a = await (o.lookup || ((x) => dns.promises.lookup(x, { all: true, verbatim: true })))(h); } catch (e) { return { why: 'dns' }; }
  if (!Array.isArray(a) || !a.length || a.some((x) => !x || G.ipBad(x.address))) return { why: 'internal' };
  return { ip: a[0].address };
}
// → { url:'http://127.0.0.1:<port>', lock(), close(), denied:[{host, why}], ok:[host] }
async function start(o) {
  o = o || {};
  const ports = (o.ports || [443]).map(String);
  const st = { locked: false, denied: [], ok: [], socks: new Set(), n: 0 };
  const deny = (sock, host, why) => { st.denied.push({ host: String(host).slice(0, 200), why }); try { sock.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'); } catch (e) { /* */ } };
  const srv = http.createServer((req, res) => { st.denied.push({ host: String(req.headers.host || '').slice(0, 200), why: 'http' }); res.writeHead(403, { connection: 'close' }); res.end(); }); // רק https דרך CONNECT
  srv.on('connect', async (req, sock, head) => {
    sock.on('error', () => {});
    const m = /^(\[[0-9a-fA-F:.]+\]|[^:\s]+):(\d{1,5})$/.exec(String(req.url || ''));
    if (!m) return deny(sock, req.url, 'url');
    const host = m[1], port = m[2];
    if (st.locked) return deny(sock, host, 'locked');
    if (st.only && !G.hostAllowed(host, st.only)) return deny(sock, host, 'only'); // שלב השליחה: רק האתר שאושר
    if (!ports.includes(port)) return deny(sock, host, 'port');
    if (++st.n > MAX_CONN) return deny(sock, host, 'many');
    const c = await check(host, o);
    if (c.why) return deny(sock, host, c.why);
    // סבב 3 (בודק): המצב יכול להשתנות בזמן בירור ה-DNS (lock / only / unlock) – בודקים שוב את שניהם לפני פתיחת החיבור
    if (st.locked) return deny(sock, host, 'locked');
    if (st.only && !G.hostAllowed(host, st.only)) return deny(sock, host, 'only');
    const to = o.dial ? o.dial(host, port, c.ip) : { host: c.ip, port: Number(port) };
    const up = net.connect(to.port, to.host);
    st.socks.add(sock); st.socks.add(up);
    const done = () => { st.socks.delete(sock); st.socks.delete(up); sock.destroy(); up.destroy(); };
    up.setTimeout(30000, done); up.on('error', done); up.on('close', done); sock.on('close', done);
    up.on('connect', () => {
      st.ok.push(host.toLowerCase());
      sock.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head && head.length) up.write(head);
      sock.pipe(up); up.pipe(sock);
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return {
    url: 'http://127.0.0.1:' + srv.address().port,
    denied: st.denied, ok: st.ok,
    lock() { st.locked = true; for (const s of st.socks) s.destroy(); st.socks.clear(); },
    unlock() { st.locked = false; },
    only(allow) { st.only = Array.isArray(allow) ? allow.slice() : []; for (const s of st.socks) s.destroy(); st.socks.clear(); }, // סבב 3: מעכשיו רק לאתרים האלה; חיבורים קיימים (WebSocket שנפתח קודם) נסגרים
    close() { st.locked = true; for (const s of st.socks) s.destroy(); return new Promise((ok) => srv.close(() => ok())); },
  };
}

module.exports = { start, check };
