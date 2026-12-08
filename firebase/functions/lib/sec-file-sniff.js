'use strict';
// 8.12.2026 – גיטי מורידה קובץ מהאינטרנט ושולחת לקבוצה (lib/sec-agent-grpfile.js), שלב 1: זיהוי סוג הקובץ לפי התוכן בלבד, ושם קובץ בטוח.
// פונקציות טהורות, בלי רשת ובלי ספרייה חדשה (zlib המובנה בלבד).
//   sniff(buf) → { ok: true, ext, mime } או { why }:
//     PDF  – מתחיל ב-%PDF-. נדחה אם יש /Launch (הפעלת תוכנה), /EmbeddedFile או /EF (קובץ מוטמע) – גם בכתיב #xx. JavaScript מותר (החלטת המשתמש, סבב 2).
//            סבב בדיקה 1 (ליקוי 1): נסרקים גם זרמים דחוסים (FlateDecode – כולל זרמי אובייקטים ObjStm), עם תקרה לכל זרם ולסך הכול.
//            זרם שאי אפשר לפרוס, מסנן אחר (חוץ מתמונות), PDF מוצפן או חריגה מהתקרה – נדחה (לא סורקים "חלקית").
//     PNG / JPEG – לפי החתימה. (בלי SVG, GIF, WEBP.)
//     docx / xlsx – zip: קוראים רק את תיקיית ה-zip (עד 5000 רשומות), את [Content_Types].xml ואת כל קובצי ה-.rels (עם תקרת פלט לכל קובץ ולסך הכול).
//            נדחה: מאקרו (vba*, macroEnabled), activeX, אובייקט מוטמע בכל מקום (embeddings/, oleObject*, קישור oleObject / package / aFChunk – גם פנימי),
//            קישור חיצוני מסוג attachedTemplate / frame / subDocument / externalLink / oleObject / package (למשל Follina – mhtml:), xl/externalLinks/ (DDE),
//            zip שאינו Word/Excel, zip64 / פגום. קישור רגיל (hyperlink) מותר.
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
const LIM = { entries: 5000, xml: 1024 * 1024, rels: 500, relsTotal: 8 * 1024 * 1024, stream: 8 * 1024 * 1024, pdfTotal: 40 * 1024 * 1024, streams: 5000 };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

// ---------- PDF ----------
// כל שם PDF (/Name) אחרי פענוח #xx – כדי ש-/L#61unch לא יעבור
const pdfNames = (s, fn) => {
  const re = /\/[^\s/[\]<>(){}%]{1,127}/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    let n = m[0];
    if (n.includes('#')) n = n.replace(/#([0-9a-fA-F]{2})/g, (z, h) => String.fromCharCode(parseInt(h, 16)));
    const r = fn(n);
    if (r) return r;
  }
  return '';
};
const badName = (n) => (n === '/Launch' ? 'pdf-launch' : n.startsWith('/EmbeddedFile') || n === '/EF' ? 'pdf-embedded' : '');
// סבב בדיקה 2 – בלי ניתוח מילונים (fail-closed):
//   1. מסנן שאינו Flate ואינו מסנן תמונה, בכל מקום בקובץ (גם בכתיב #xx) – נדחה. /Encrypt – נדחה.
//   2. בכל מופע של מילת המפתח stream (אחריה \r\n, \n, \r או כלום) – מנסים לפרוס מאותה נקודה ועד סוף הקובץ (inflate עוצר לבד בסוף זרם ה-deflate):
//      zlib, ואם נכשל – deflate גולמי (גם אחרי 2 בתי הכותרת – כמו קוראים סלחניים שמתעלמים מבדיקת adler). הצליח → סורקים את התוצאה.
//   3. אף ניסיון לא הצליח, ובקובץ מופיע FlateDecode (או /Fl) – נדחה, אלא אם הזרם מתחיל בחתימת JPEG / JPEG2000 (תמונה).
//   תקרה: LIM.stream לכל פריסה, LIM.pdfTotal לסך הכול, LIM.streams מופעים – חריגה = נדחה.
const OK_F = new Set(['/FlateDecode', '/Fl', '/DCTDecode', '/DCT', '/JPXDecode', '/CCITTFaxDecode', '/CCF', '/JBIG2Decode']);
const BAD_F = new Set(['/ASCIIHexDecode', '/AHx', '/ASCII85Decode', '/A85', '/LZWDecode', '/LZW', '/RunLengthDecode', '/RL', '/Crypt']);
const isImg = (b, o) => (b[o] === 0xff && b[o + 1] === 0xd8 && b[o + 2] === 0xff) || (b[o] === 0xff && b[o + 1] === 0x4f && b[o + 2] === 0xff && b[o + 3] === 0x51)
  || (b.readUInt32BE(o) === 0x0000000c && b.subarray(o + 4, o + 8).toString('latin1') === 'jP  ');
function tryInflate(buf, o) {
  const opt = { maxOutputLength: LIM.stream, finishFlush: zlib.constants.Z_SYNC_FLUSH };
  const tries = [() => zlib.inflateSync(buf.subarray(o), opt), () => zlib.inflateRawSync(buf.subarray(o + 2), opt), () => zlib.inflateRawSync(buf.subarray(o), opt)];
  for (const t of tries) {
    try { const out = t(); if (out.length) return out; } catch (e) { if (e && e.code === 'ERR_BUFFER_TOO_LARGE') return 'big'; }
  }
  return null;
}
function pdfWhy(buf) {
  const s = buf.toString('latin1');
  let w = pdfNames(s, badName);
  if (w) return w;
  if (pdfNames(s, (n) => n === '/Encrypt')) return 'pdf-encrypted'; // הזרמים מוצפנים – אי אפשר לבדוק אותם
  if (pdfNames(s, (n) => BAD_F.has(n) || (/Decode$/.test(n) && !OK_F.has(n)))) return 'pdf-filter';
  const hasFlate = !!pdfNames(s, (n) => n === '/FlateDecode' || n === '/Fl');
  let p = 0, total = 0, count = 0;
  for (;;) {
    const i = s.indexOf('stream', p);
    if (i < 0) break;
    p = i + 6;
    if (s.slice(Math.max(0, i - 3), i) === 'end') continue; // endstream
    if (++count > LIM.streams) return 'pdf-big';
    // נקודות התחלה אפשריות: מיד אחרי המילה, ואחרי עד 2 תווי רווח / שורה (\r\n, \n, \r)
    const starts = [i + 6];
    for (let k = i + 6; k < i + 8 && k < s.length && /[\r\n \t\f\0]/.test(s[k]); k++) starts.push(k + 1);
    let got = null;
    for (const o of starts.reverse()) { if (o >= buf.length) continue; got = tryInflate(buf, o); if (got) break; }
    if (got === 'big') return 'pdf-big';
    if (!got) {
      const o = starts[0];
      if (hasFlate && !(o + 8 <= buf.length && isImg(buf, o))) return 'pdf-stream';
      continue;
    }
    total += got.length;
    if (total > LIM.pdfTotal) return 'pdf-big';
    w = pdfNames(got.toString('latin1'), badName);
    if (w) return w;
    if (pdfNames(got.toString('latin1'), (n) => BAD_F.has(n) || (/Decode$/.test(n) && !OK_F.has(n)) || n === '/Encrypt')) return 'pdf-filter';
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
const REL_ANY = /(^|\/)(oleObject|package|aFChunk)$/i;                              // אובייקט / קובץ מוטמע – גם פנימי
const REL_EXT = /(^|\/)(attachedTemplate|frame|subDocument|externalLink|externalLinkPath|oleObject|package)$/i; // קישור חיצוני מסוכן
// סבב בדיקה 2 – ניתוח קשיח (fail-closed): מותרות רק התגיות ?xml, Relationships, Relationship (בלי קידומת namespace, בלי הערות / CDATA / DOCTYPE);
// מאפיין עם קידומת (חוץ מ-xmlns), מאפיין כפול, & ב-Type / TargetMode, & ב-Target (חוץ מ-&amp;), TargetMode לא מוכר – נדחה.
// קישור חיצוני: רק http:// או https:// (גם ב-hyperlink); סוג מסוכן – נדחה.
function relsWhy(xml) {
  const re = /<([^<>]*)>/g;
  let m, last = 0;
  while ((m = re.exec(xml)) !== null) {
    if (xml.slice(last, m.index).includes('<') || xml.slice(last, m.index).includes('>')) return 'zip-bad';
    last = re.lastIndex;
    const t = m[1];
    if (/^\?xml\s[^?]*\?$/.test(t) || /^\/(Relationships|Relationship)\s*$/.test(t)) continue;
    const tm = /^(Relationships|Relationship)(\s[\s\S]*?)?(\/?)$/.exec(t);
    if (!tm) return 'zip-bad';
    const attrs = {}, body = tm[2] || '';
    const ar = /\s*([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
    let pos = 0;
    while (pos < body.length) {
      if (/^\s*$/.test(body.slice(pos))) break;
      ar.lastIndex = pos;
      const x = ar.exec(body);
      if (!x) return 'zip-bad';
      pos = ar.lastIndex;
      const k = x[1], v = x[2] !== undefined ? x[2] : x[3];
      if (k.includes(':') && !/^xmlns:/.test(k)) return 'zip-bad';
      if (k in attrs) return 'zip-bad';
      attrs[k] = v;
    }
    if (tm[1] === 'Relationships') continue;
    const type = attrs.Type || '', mode = attrs.TargetMode, tgt0 = attrs.Target || '';
    if (/&/.test(type) || (mode !== undefined && /&/.test(mode))) return 'zip-bad';
    if (/&(?!amp;)/.test(tgt0)) return 'zip-bad';
    if (mode !== undefined && mode !== 'Internal' && mode !== 'External') return 'zip-bad';
    if (REL_ANY.test(type.trim())) return 'embedded';
    if (mode === 'External') {
      if (REL_EXT.test(type.trim())) return 'remote-link';
      if (!/^https?:\/\//i.test(tgt0.replace(/&amp;/g, '&').trim())) return 'remote-link';
    }
  }
  if (xml.slice(last).includes('<') || xml.slice(last).includes('>')) return 'zip-bad';
  return '';
}
// XML ב-UTF-16 / עם בתי אפס – לא נבדק כטקסט, ולכן נדחה
const notUtf8 = (b) => (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) || b.includes(0);
function officeOf(buf) {
  const L = zipDir(buf);
  if (!L) return { why: 'zip-bad' };
  const names = new Set();
  for (const x of L) {
    const n = x.name.replace(/\\/g, '/').toLowerCase();
    if (/(^|\/)[^/]*vba[^/]*$/.test(n) || n.includes('activex/')) return { why: 'macro' };
    if (n.includes('embeddings/') || /(^|\/)oleobject[^/]*$/.test(n)) return { why: 'embedded' };
    if (n.startsWith('xl/externallinks/')) return { why: 'remote-link' };
    names.add(n);
  }
  const isW = names.has('word/document.xml'), isX = names.has('xl/workbook.xml');
  if (isW === isX) return { why: 'zip-other' };
  const find = (nm) => L.find((x) => x.name.toLowerCase() === nm);
  const ctE = find('[content_types].xml');
  const ct = ctE ? zipRead(buf, ctE) : null;
  if (!ct || notUtf8(ct)) return { why: 'zip-bad' };
  const cts = ct.toString('utf8');
  if (/macroEnabled|vbaProject/i.test(cts)) return { why: 'macro' };
  if (isW && !/wordprocessingml\.document\.main\+xml/.test(cts)) return { why: 'zip-other' };
  if (isX && !/spreadsheetml\.sheet\.main\+xml/.test(cts)) return { why: 'zip-other' };
  // כל קובצי הקשרים (.rels) – תבנית / מסגרת / אובייקט מרוחק (Follina), אובייקט מוטמע
  const rels = L.filter((x) => /\.rels$/i.test(x.name));
  if (rels.length > LIM.rels) return { why: 'zip-bad' };
  let total = 0;
  for (const x of rels) {
    const r = zipRead(buf, x);
    if (!r || notUtf8(r)) return { why: 'zip-bad' };
    total += r.length;
    if (total > LIM.relsTotal) return { why: 'zip-bad' };
    const w = relsWhy(r.toString('utf8'));
    if (w) return { why: w };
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
