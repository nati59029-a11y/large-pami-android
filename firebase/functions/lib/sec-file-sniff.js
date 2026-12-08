'use strict';
// 8.12.2026 – גיטי מורידה קובץ מהאינטרנט ושולחת לקבוצה (lib/sec-agent-grpfile.js), שלב 1: זיהוי סוג הקובץ לפי התוכן בלבד, ושם קובץ בטוח.
// פונקציות טהורות, בלי רשת ובלי ספרייה חדשה (zlib המובנה בלבד).
//   sniff(buf) → { ok: true, ext, mime } או { why }:
//     PDF  – מתחיל ב-%PDF-. נדחה אם יש /Launch (הפעלת תוכנה) או /EmbeddedFile (קובץ מוטמע) – גם בכתיב #xx. JavaScript מותר (החלטת המשתמש, סבב 2).
//            זו בדיקת טקסט "במאמץ סביר": זרם דחוס בתוך ה-PDF יכול להסתיר אותן (לא הגנה מלאה).
//     PNG / JPEG – לפי החתימה. (בלי SVG, GIF, WEBP.)
//     docx / xlsx – zip: קוראים רק את תיקיית ה-zip (עד 5000 רשומות) ואת [Content_Types].xml (עם תקרת פלט). נדחה: מאקרו (vba*, macroEnabled),
//            activeX, קבצים מוטמעים (embeddings/), תבנית מרוחקת (attachedTemplate חיצוני), zip שאינו Word/Excel, zip64 / פגום.
//     doc / xls ישנים (OLE) – נדחים (החלטת המשתמש, סבב 2). כל השאר – נדחה.
//   הסוג (mime) והסיומת נקבעים רק כאן – לא לפי מה שהשרת או הכתובת אמרו.
//   fileName(cd, url, ext) – שם מ-Content-Disposition (גם filename*=UTF-8''), אחרת מסוף הנתיב, אחרת "קובץ"; בלי תווי בקרה / כיוון, / ו-\ → _,
//            עד 120 תווים (כמו fnOk באפליקציה), והסיומת תמיד לפי הזיהוי.
const zlib = require('node:zlib');

const MIME = Object.freeze({
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
});
const LIM = { entries: 5000, xml: 1024 * 1024 };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

// ---------- PDF ----------
// כל שם PDF (/Name) אחרי פענוח #xx – כדי ש-/L#61unch לא יעבור
function pdfWhy(buf) {
  const s = buf.toString('latin1');
  const re = /\/[^\s/[\]<>(){}%]{1,127}/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    let n = m[0];
    if (n.includes('#')) n = n.replace(/#([0-9a-fA-F]{2})/g, (z, h) => String.fromCharCode(parseInt(h, 16)));
    if (n === '/Launch') return 'pdf-launch';
    if (n.startsWith('/EmbeddedFile')) return 'pdf-embedded';
  }
  return '';
}

// ---------- ZIP (Office) ----------
// תיקיית ה-zip → [{ name, method, csize, lo }] או null (פגום / zip64 / יותר מדי רשומות)
function zipDir(buf) {
  if (buf.length < 22) return null;
  const min = Math.max(0, buf.length - 65557);
  let e = -1;
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) return null;
  const n = buf.readUInt16LE(e + 10), cdOff = buf.readUInt32LE(e + 16);
  if (n === 0xffff || cdOff === 0xffffffff || n > LIM.entries || cdOff >= buf.length) return null;
  const L = [];
  let p = cdOff;
  for (let k = 0; k < n; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return null;
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32);
    if (p + 46 + nl > buf.length) return null;
    L.push({ name: buf.toString('utf8', p + 46, p + 46 + nl), method: buf.readUInt16LE(p + 10), csize: buf.readUInt32LE(p + 20), lo: buf.readUInt32LE(p + 42) });
    p += 46 + nl + xl + cl;
  }
  return L;
}
// רשומה אחת → Buffer (עם תקרת פלט) או null
function zipRead(buf, ent) {
  const lo = ent.lo;
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) return null;
  const st = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
  if (st + ent.csize > buf.length) return null;
  const data = buf.subarray(st, st + ent.csize);
  if (ent.method === 0) return data.length <= LIM.xml ? data : null;
  if (ent.method !== 8) return null;
  try { return zlib.inflateRawSync(data, { maxOutputLength: LIM.xml }); } catch (e) { return null; }
}
function officeOf(buf) {
  const L = zipDir(buf);
  if (!L) return { why: 'zip-bad' };
  const names = new Set();
  for (const x of L) {
    const n = x.name.replace(/\\/g, '/').toLowerCase();
    if (/(^|\/)[^/]*vba[^/]*$/.test(n) || n.includes('activex/')) return { why: 'macro' };
    if (n.includes('/embeddings/')) return { why: 'embedded' };
    names.add(n);
  }
  const isW = names.has('word/document.xml'), isX = names.has('xl/workbook.xml');
  if (isW === isX) return { why: 'zip-other' };
  const find = (nm) => L.find((x) => x.name.toLowerCase() === nm);
  const ctE = find('[content_types].xml');
  const ct = ctE ? zipRead(buf, ctE) : null;
  if (!ct) return { why: 'zip-bad' };
  const cts = ct.toString('utf8');
  if (/macroEnabled|vbaProject/i.test(cts)) return { why: 'macro' };
  if (isW && !/wordprocessingml\.document\.main\+xml/.test(cts)) return { why: 'zip-other' };
  if (isX && !/spreadsheetml\.sheet\.main\+xml/.test(cts)) return { why: 'zip-other' };
  // תבנית מרוחקת (Word מוריד בפתיחה תבנית מאתר – דרך מוכרת להכניס מאקרו)
  const rel = find('word/_rels/settings.xml.rels');
  if (rel) {
    const r = zipRead(buf, rel);
    if (!r) return { why: 'zip-bad' };
    if (/TargetMode\s*=\s*["']External["']/i.test(r.toString('utf8'))) return { why: 'remote-template' };
  }
  return isW ? { ok: true, ext: 'docx', mime: MIME.docx } : { ok: true, ext: 'xlsx', mime: MIME.xlsx };
}

function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return { why: 'type' };
  try {
    if (buf.subarray(0, 5).toString('latin1') === '%PDF-') { const w = pdfWhy(buf); return w ? { why: w } : { ok: true, ext: 'pdf', mime: MIME.pdf }; }
    if (buf.subarray(0, 8).equals(PNG)) return { ok: true, ext: 'png', mime: MIME.png };
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ok: true, ext: 'jpg', mime: MIME.jpg };
    if (buf.readUInt32LE(0) === 0x04034b50) return officeOf(buf);
    if (buf.subarray(0, 8).equals(OLE)) return { why: 'old-office' };
  } catch (e) { return { why: 'type' }; }
  return { why: 'type' };
}

// ---------- שם קובץ ----------
const BAD = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩﻿]/g;
const dec = (s) => { try { return decodeURIComponent(s); } catch (e) { return s; } };
function fromCd(cd) {
  const s = String(cd || '');
  const a = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(s);
  if (a) return dec(a[1].trim().replace(/^"|"$/g, ''));
  const b = /filename\s*=\s*"([^"]*)"/i.exec(s) || /filename\s*=\s*([^;]+)/i.exec(s);
  return b ? b[1].trim() : '';
}
function fromUrl(u) {
  try { const p = new URL(u).pathname.split('/').filter(Boolean); return p.length ? dec(p[p.length - 1]) : ''; } catch (e) { return ''; }
}
function fileName(cd, url, ext) {
  const e = MIME[ext] ? ext : 'bin';
  const clean = (v) => String(v || '').replace(BAD, '').replace(/[\\/]/g, '_').replace(/\s+/g, ' ').trim().replace(/^\.+/, '');
  let base = clean(fromCd(cd)) || clean(fromUrl(url));
  base = base.replace(/\.[A-Za-z0-9]{1,5}$/, '').trim(); // הסיומת – רק לפי הזיהוי
  if (!base) base = 'קובץ';
  return base.slice(0, 120 - e.length - 1).trim() + '.' + e;
}

module.exports = { sniff, fileName, MIME, LIM, zipDir };
