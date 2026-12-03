'use strict';
// 2.12.2026 – גיטי כסוכנת כללית, שלב 4: כתיבת קובץ xlsx מינימלי ואמיתי (Office Open XML), בלי ספרייה חיצונית. טהור: בלי Firestore ובלי רשת.
//   build({ sheet, rows, bold, widths }) → Buffer
//     rows: מערך שורות; כל תא – { t:'s', v:string } (טקסט) | { t:'n', v:number } (מספר סופי) | null (ריק).
//     bold: Set של מספרי שורות (מ-0) בהדגשה; widths: רוחב עמודות (תווים).
// הגנות (כל טקסט בתא הגיע מהמודל ולכן לא מהימן):
//   - אף פעם לא נכתב אלמנט <f> (נוסחה). טקסט נכתב תמיד כ-inlineStr, ומספר נכתב כמספר רק כש-typeof v === 'number' וסופי.
//   - טקסט שמתחיל ב- = + - @ טאב או מעבר שורה – מקבל גרש מוביל (') כדי שגם העתקה ל-CSV / לגיליון אחר לא תהפוך אותו לנוסחה (safeText).
//   - בריחה של & < > " ' והסרת תווי בקרה שאסורים ב-XML 1.0 (וגם U+FFFE/U+FFFF וחצאי זוג בודדים).
//   - שם גיליון: עד 31 תווים, בלי [ ] : * ? / \ ובלי גרש בקצוות.
// ה-zip: סדר הקבצים קבוע ([Content_Types].xml ראשון), דחיסה deflate (zlib המובנה), CRC32 בטבלה בקוד (לא תלוי בגרסת Node), שמות ASCII, תאריך קבוע.
const zlib = require('node:zlib');

// ---------- CRC32 ----------
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_T[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

// ---------- zip ----------
const DOS_TIME = 0, DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // 1.1.2026 00:00 – קבוע (קובץ זהה לאותו תוכן)
function zip(files) {
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'ascii'), raw = Buffer.from(f.data, 'utf8');
    const comp = zlib.deflateRawSync(raw, { level: 9 }), crc = crc32(raw);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(DOS_TIME, 10); lh.writeUInt16LE(DOS_DATE, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, name, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(DOS_TIME, 12); ch.writeUInt16LE(DOS_DATE, 14); ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(name.length, 28);
    ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += lh.length + name.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat(parts.concat([cd, end]));
}

// ---------- טקסט ו-XML ----------
// תווים אסורים ב-XML 1.0 (טאב ומעבר שורה מותרים) ותווי שליטה בכיווניות
// eslint-disable-next-line no-control-regex
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g;
const xmlEsc = (s) => String(s).replace(BAD_XML, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const FORMULA_START = /^[=+\-@\t\r\n]/;
// טקסט לתא: קודם מסירים תווים אסורים (כדי שתו בקרה לא "יסתיר" = בתחילה), אחר כך בודקים את התו הראשון (כולל טאב / מעבר שורה) ומוסיפים גרש מוביל
function safeText(v) { const s = String(v == null ? '' : v).replace(BAD_XML, ''); return FORMULA_START.test(s) ? "'" + s : s; }
function sheetName(v) { const s = String(v == null ? '' : v).replace(BAD_XML, '').replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '').slice(0, 31).trim(); return s || 'גיליון1'; }
function col(n) { let s = ''; n += 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

// ---------- חלקי הקובץ ----------
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', NSR = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', NSP = 'http://schemas.openxmlformats.org/package/2006/relationships';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const CT = HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
  + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
  + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
  + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
const RELS = HEAD + '<Relationships xmlns="' + NSP + '"><Relationship Id="rId1" Type="' + NSR + '/officeDocument" Target="xl/workbook.xml"/></Relationships>';
const WB_RELS = HEAD + '<Relationships xmlns="' + NSP + '"><Relationship Id="rId1" Type="' + NSR + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + NSR + '/styles" Target="styles.xml"/></Relationships>';
// סגנונות: 0 = רגיל, 1 = מודגש, 2 = טקסט עם גלישת שורות (wrap). גופן Arial (קיים בכל מכשיר ותומך בעברית)
const STYLES = HEAD + '<styleSheet xmlns="' + NS + '"><fonts count="2"><font><sz val="11"/><name val="Arial"/><family val="2"/></font><font><b/><sz val="11"/><name val="Arial"/><family val="2"/></font></fonts>'
  + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs>'
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
const wbXml = (name) => HEAD + '<workbook xmlns="' + NS + '" xmlns:r="' + NSR + '"><bookViews><workbookView/></bookViews><sheets><sheet name="' + xmlEsc(name) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';

function cellXml(c, ref, bold) {
  if (!c) return '';
  if (c.t === 'n' && typeof c.v === 'number' && Number.isFinite(c.v)) return '<c r="' + ref + '"' + (bold ? ' s="1"' : '') + '><v>' + String(c.v) + '</v></c>';
  const s = xmlEsc(safeText(c.v));
  if (!s) return '';
  return '<c r="' + ref + '" t="inlineStr" s="' + (bold ? 1 : /\n/.test(s) ? 2 : 0) + '"><is><t xml:space="preserve">' + s + '</t></is></c>';
}
function sheetXml(rows, bold, widths) {
  const cols = (widths || []).map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + Math.max(6, Math.min(80, Math.round(+w || 10))) + '" customWidth="1"/>').join('');
  const body = rows.map((r, i) => {
    const cells = (Array.isArray(r) ? r : []).map((c, j) => cellXml(c, col(j) + (i + 1), bold && bold.has(i))).join('');
    return '<row r="' + (i + 1) + '">' + cells + '</row>';
  }).join('');
  return HEAD + '<worksheet xmlns="' + NS + '" xmlns:r="' + NSR + '"><sheetViews><sheetView rightToLeft="1" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>'
    + (cols ? '<cols>' + cols + '</cols>' : '') + '<sheetData>' + body + '</sheetData></worksheet>';
}

function build(o) {
  const x = o && typeof o === 'object' ? o : {};
  const rows = Array.isArray(x.rows) ? x.rows : [];
  const name = sheetName(x.sheet);
  return zip([
    { name: '[Content_Types].xml', data: CT },
    { name: '_rels/.rels', data: RELS },
    { name: 'xl/workbook.xml', data: wbXml(name) },
    { name: 'xl/_rels/workbook.xml.rels', data: WB_RELS },
    { name: 'xl/styles.xml', data: STYLES },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml(rows, x.bold instanceof Set ? x.bold : null, x.widths) },
  ]);
}

module.exports = { build, safeText, sheetName, xmlEsc, crc32, col, FORMULA_START };
