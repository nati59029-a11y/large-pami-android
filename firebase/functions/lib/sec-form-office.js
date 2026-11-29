'use strict';
// המזכירה ממלאת טפסים – שלב 4 (29.11.2026): חילוץ טקסט מטופס Word / Excel (docx / xlsx) – כדי שהמודל יזהה את השאלות,
// והתשובות נשלחות כ-PDF "תשובות לטופס" (החלטת סבב 2: לא ממלאים בתוך הקובץ המקורי).
// השרת קורא לזה רק דרך lib/sec-form-safe.js (officeText). בלי ספרייה חדשה: קורא zip מינימלי עם zlib המובנה.
// הגנות: קובץ עד 10MB (נבדק קודם ב-kindOf), עד 5000 רשומות בתיקיית ה-zip, קורא רק רשומה אחת ידועה (word/document.xml / xl/sharedStrings.xml),
// פתיחה עם תקרת פלט (maxOutputLength) – פצצת דחיסה נעצרת בלי לתפוס זיכרון. כל כשל → null ("לא נתמך"), בלי זריקה.
const zlib = require('node:zlib');

const LIM = { entries: 5000, xml: 8 * 1024 * 1024, text: 20000 };
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function entryOf(buf, want) {
  const min = Math.max(0, buf.length - 65557);
  let e = -1;
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) return null;
  const n = buf.readUInt16LE(e + 10), cdOff = buf.readUInt32LE(e + 16);
  if (n > LIM.entries || cdOff >= buf.length) return null;
  let p = cdOff;
  for (let k = 0; k < n; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), lo = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nl);
    if (name === want) {
      if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) return null;
      const st = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
      if (st + csize > buf.length) return null;
      const data = buf.subarray(st, st + csize);
      if (method === 0) return data.length <= LIM.xml ? data : null;
      if (method !== 8) return null;
      try { return zlib.inflateRawSync(data, { maxOutputLength: LIM.xml }); } catch (err) { return null; } // חריגה מהתקרה / דחיסה פגומה
    }
    p += 46 + nl + xl + cl;
  }
  return null;
}
const dec = (s) => s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,4});/gi, (m, c) => {
  if (c[0] === '#') { const v = c[1] === 'x' || c[1] === 'X' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10); return v > 0 && v < 0x110000 ? String.fromCodePoint(v) : ''; }
  return ENT[c.toLowerCase()] || m;
});
const tidy = (s) => dec(s.replace(/<[^>]{0,2000}>/g, '')).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

// buf + sub ('docx' | 'xlsx') → טקסט (עד LIM.text תווים) או null
function text(buf, sub) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return null;
  try {
    if (sub === 'docx') {
      const x = entryOf(buf, 'word/document.xml');
      if (!x) return null;
      const s = x.toString('utf8').replace(/<w:tab\/>/g, ' ').replace(/<w:br\/>|<\/w:p>|<\/w:tc>/g, '\n');
      return tidy(s).slice(0, LIM.text) || null;
    }
    if (sub === 'xlsx') {
      const x = entryOf(buf, 'xl/sharedStrings.xml');
      if (!x) return null;
      const L = [...x.toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => tidy(m[1])).filter(Boolean);
      return L.join('\n').slice(0, LIM.text) || null;
    }
  } catch (e) { return null; }
  return null;
}

module.exports = { text, LIM };
