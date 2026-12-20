'use strict';
// קובץ ZIP פשוט (שלב 4א, 20.12.2026 – חבילה לרו"ח). בלי ספרייה חיצונית: מבנה ZIP רגיל (PKWARE APPNOTE), שמות ב-UTF-8 (דגל 0x0800),
// CSV וטקסט – דחוס (deflate), PDF ותמונות – בלי דחיסה (כבר דחוסים). עד 65535 קבצים ו-4GB (בלי ZIP64) – הרבה מעל המגבלה שלנו.
const zlib = require('node:zlib');

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// זמן DOS (שעון ישראל אינו נשמר – שעה מקומית של השרת, UTC). d – Date
function dosTime(d) {
  const y = Math.max(1980, d.getUTCFullYear());
  return { t: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2), d: ((y - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate() };
}

// entries: [{ name, buf, store? }] → Buffer
function zip(entries, now) {
  const dt = dosTime(now instanceof Date ? now : new Date());
  const locals = [], central = [];
  let off = 0;
  for (const e of entries) {
    const name = Buffer.from(String(e.name), 'utf8');
    const raw = Buffer.isBuffer(e.buf) ? e.buf : Buffer.from(String(e.buf == null ? '' : e.buf), 'utf8');
    const crc = crc32(raw);
    const store = !!e.store || raw.length < 64;
    const data = store ? raw : zlib.deflateRawSync(raw, { level: 6 });
    const method = store ? 0 : 8;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(method, 8);
    lh.writeUInt16LE(dt.t, 10); lh.writeUInt16LE(dt.d, 12); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(method, 10);
    ch.writeUInt16LE(dt.t, 12); ch.writeUInt16LE(dt.d, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(raw.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat(locals.concat([cd, end]));
}

// קריאה (לבדיקות בלבד): Buffer → [{ name, buf }]
function unzip(buf) {
  const out = [];
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip');
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    const lnl = buf.readUInt16LE(lo + 26), lxl = buf.readUInt16LE(lo + 28);
    const data = buf.subarray(lo + 30 + lnl + lxl, lo + 30 + lnl + lxl + csize);
    const raw = method === 8 ? zlib.inflateRawSync(data) : Buffer.from(data);
    if (crc32(raw) !== buf.readUInt32LE(p + 16)) throw new Error('bad crc: ' + name);
    out.push({ name, buf: raw });
    p += 46 + nl + xl + cl;
  }
  return out;
}

module.exports = { zip, unzip, crc32 };
