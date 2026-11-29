'use strict';
// המזכירה ממלאת טפסים – שלב 1 (משימה 2026-11-29_מזכירה-מילוי-טפסים): לוגיקה טהורה + מילוי PDF.
// בלי Firestore, בלי רשת, בלי Storage: מקבל Buffer ונתונים, מחזיר Buffer ונתונים. כל השימוש ב-pdf-lib מרוכז כאן (קל להחליף ספרייה).
//
//   kindOf(buf, fn)                 → { kind:'pdf'|'img'|'office', sub?, why? }   (why = סיבת "לא נתמך", ראו WHY)
//   inspect(buf, fn)      (async)   → { kind:'acro'|'flat'|'img'|'office'|'none', why?, pages, sizes:[{w,h}], fields? }
//   cleanFlat(raw, pages)           → { fields, bad }   מסגרות שהמודל החזיר (סריקה/תמונה): 0–1000 מהפינה השמאלית העליונה של העמוד
//   cleanMap(raw, fields)           → { [id]: { refs, v, conf } }   מיפוי שדה → מקור מהמודל, בסכמה סגורה (תוכן הטופס הוא מידע, לא הוראה)
//   resolve(fields, map, src, opt)  → { fields, ask }   מיזוג מקורות לפי עדיפות + כללי "לא ודאי"
//   fill(buf, kind, fields, opt)  (async) → { pdf, wrote:[ids], over:[ids] }   PDF ממולא ושטוח (לא ניתן לעריכה – החלטת סבב 2)
//   answers(base, qa, o)          (async) → Buffer   דף "תשובות לטופס" (Word/Excel, "לא נתמך", או בסוף טופס קיים)
//
// עברית: pdf-lib לא מסדר כיוון. כל טקסט מצויר לפי bidiRuns של ar-pdf.js (אותו סידור של המסמכים): רצף משמאל לימין – מחרוזת אחת,
// אות עברית – אשכול אחד במקומו (fontkit לא הופך אותה שוב). גופן: IBM Plex Sans Hebrew (אותו גופן של המסמכים).
// רגיש: פרטי בנק נכתבים רק עם opt.bank === true, תמונת חתימה רק עם opt.sig === true (נבדק גם ב-resolve וגם ב-fill). ת.ז. – פרט רגיל (החלטת סבב 2).

const fs = require('node:fs');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const P = require('./ar-pdf');

let LIB = null;
// בדיקות בלבד: scan:false מכבה את הסריקה המקדימה כדי לבדוק שהתהליך הנפרד (sec-form-safe.js) עוצר פצצה גם בלעדיה
const OPT = { scan: true };
const lib = () => LIB || (LIB = Object.assign({ fontkit: require('@pdf-lib/fontkit') }, require('pdf-lib')));

const LIM = { bytes: 10 * 1024 * 1024, inflate: 50 * 1024 * 1024, mpx: 50e6, mpxDec: 16e6, sigMpx: 2e6, sigSide: 4000, side: 12000, pages: 10, fields: 200, lab: 120, val: 500, opts: 50, refs: 4, sig: 200 * 1024, qa: 100, q: 300, a: 1000 };
const CONF_OK = 0.8;
const MIN_PT = 6, MAX_PT = 12;
const TYPES = ['txt', 'chk', 'rad', 'sel', 'date', 'sig'];
const SRC_ORDER = ['card', 'biz', 'know', 'bank']; // אחרי תשובת המנהל (qa) ולפני הצעת המודל (ai)
const REF_RE = /^(card|biz|know|bank)\.[A-Za-z0-9_-]{1,40}$/;
const BANK_RE = /בנק|סניף|מס(?:פר)?['׳]?\s*חשבון|חשבון\s*בנק|iban|swift|bank|account\s*(?:no|num)/i;
const CHK_YES = ['1', 'true', 'yes', 'v', 'x', 'on', 'כן'];
const WHY = {
  xfa: 'טופס XFA (טופס Adobe דינמי) – אי אפשר למלא אותו בקוד',
  enc: 'הקובץ מוצפן או נעול בסיסמה',
  signed: 'בקובץ כבר יש חתימה דיגיטלית – מילוי ישבור אותה',
  js: 'בטופס יש חישובים אוטומטיים (JavaScript)',
  pages: 'יותר מ-' + LIM.pages + ' עמודים',
  big: 'הקובץ גדול מ-10MB',
  fields: 'יותר מ-' + LIM.fields + ' שדות',
  bad: 'הקובץ פגום או לא נקרא',
  filter: 'בקובץ יש סוג דחיסה שלא נתמך',
  busy: 'עסוק כרגע בטופס אחר – נסו שוב בעוד דקה',
  old: 'קובץ Word/Excel ישן או עם מאקרו',
  type: 'סוג קובץ לא נתמך',
};

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const txt = (v, n) => P.clean(v, n || LIM.val).replace(/\n+/g, ' ');
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const extOf = (fn) => { const m = /\.([A-Za-z0-9]{1,8})$/.exec(String(fn || '')); return m ? m[1].toLowerCase() : ''; };

// ---------- זיהוי סוג (לפי תוכן הקובץ, לא רק לפי השם) ----------
function kindOf(buf, fn) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return { kind: 'none', why: 'bad' };
  if (buf.length > LIM.bytes) return { kind: 'none', why: 'big' };
  if (buf.subarray(0, 1024).includes('%PDF-')) return { kind: 'pdf' };
  const im = imgDims(buf);
  if (im) return im.why ? { kind: 'none', why: im.why } : { kind: 'img', sub: im.sub, w: im.w, h: im.h };
  const ext = extOf(fn);
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) {
    if (ext === 'docx' || ext === 'xlsx') return { kind: 'office', sub: ext };
    if (ext === 'docm' || ext === 'xlsm') return { kind: 'none', why: 'old' };
    return { kind: 'none', why: 'type' };
  }
  if (buf.readUInt32BE(0) === 0xd0cf11e0) return { kind: 'none', why: 'old' }; // doc/xls ישנים
  return { kind: 'none', why: 'type' };
}

// ---------- מידות תמונה מהכותרת (סבב 2, ליקוי 2): תמונה ענקית נדחית לפני פענוח הפיקסלים ----------
// → null (לא PNG/JPEG) | { sub, w, h } | { why:'big'|'bad' }
function imgDims(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 8) return null;
  let sub = null, w = 0, h = 0;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    sub = 'png';
    if (buf.length < 24 || buf.toString('latin1', 12, 16) !== 'IHDR') return { why: 'bad' };
    w = buf.readUInt32BE(16); h = buf.readUInt32BE(20);
  } else if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    sub = 'jpg';
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return { why: 'bad' };
      const m = buf[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = buf.readUInt16BE(i + 2);
      if (len < 2) return { why: 'bad' };
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); break; }
      if (m === 0xda || m === 0xd9) break; // תחילת הנתונים בלי SOF
      i += 2 + len;
    }
  } else return null;
  if (!w || !h) return { why: 'bad' };
  if (w * h > LIM.mpx || w > LIM.side || h > LIM.side) return { why: 'big' };
  return { sub, w, h };
}

// ---------- פצצת דחיסה (סבב 4: בלי לפענח מילונים) ----------
// לפני pdf-lib עוברים ברמת בתים על כל מופע של המילה stream בקובץ (בלי קשר למילון, להערות או ל-obj), ובודקים את המקומות שבהם
// pdf-lib מתחיל לקרוא נתוני זרם (מיד אחרי המילה, או אחרי \r / \n / \r\n). אם שם מתחילה כותרת zlib תקינה (כמו שמפענח ה-Flate
// של pdf-lib דורש) – הזרם נפתח כאן עד הסוף, עם תקרה מצטברת לכל הקובץ (LIM.inflate). חריגה → 'big'; דחיסה פגומה → 'bad'.
// הפלט נבדק גם הוא (זרם אובייקטים יכול להכיל שם מסנן). מסננים אחרים ש-pdf-lib יודע לפתוח (LZW, ASCII85, ASCIIHex, RunLength)
// לא נבדקים כאן, ולכן קובץ שמזכיר אותם → 'filter' ("לא נתמך").
const PDF_ENC = /\/(?:LZWDecode|ASCII85Decode|ASCIIHexDecode|RunLengthDecode)(?![A-Za-z0-9])/;
const unhash = (t) => t.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const zhead = (a, b) => (a & 0x0f) === 8 && ((a << 8) + b) % 31 === 0 && !(b & 0x20);
function pdfBomb(buf) {
  const s = buf.toString('latin1');
  if (PDF_ENC.test(unhash(s))) return 'filter';
  let left = LIM.inflate, i = 0;
  while ((i = s.indexOf('stream', i)) >= 0) {
    const at = i; i += 6;
    if (s.slice(Math.max(0, at - 3), at) === 'end') continue;
    // סבב 5: גם "stream \r\n" (הנתונים מתחילים 3 בתים אחרי המילה) – בודקים כל היסט מ-0 עד 3
    for (let k = 0; k <= 3; k++) {
      const q = i + k;
      if (q + 2 > buf.length || !zhead(buf[q], buf[q + 1])) continue; // לא דחוס ב-Flate במקום הזה
      // שרשרת מסננים (/FlateDecode /FlateDecode): פלט שמתחיל שוב בכותרת zlib נפתח שוב, באותה תקרה מצטברת; יותר מ-4 שכבות → filter
      let data = buf.subarray(q), depth = 0;
      for (;;) {
        let out;
        // בלי שני בתי הכותרת ובלי בדיקת סיכום (כמו המפענח של pdf-lib); נתונים אחרי סוף הזרם – לא נקראים; זרם קטוע – נספר מה שנפתח
        try { out = zlib.inflateRawSync(data.subarray(2), { maxOutputLength: Math.max(1, left), finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch (e) {
          if (e && (e.code === 'ERR_BUFFER_TOO_LARGE' || e instanceof RangeError)) return 'big';
          if (depth > 0) break; // סבב 6: שכבה פנימית שרק נראית כמו כותרת zlib (תמונה / קובץ מצורף) – זה תוכן, לא עוד שכבת דחיסה
          return 'bad';
        }
        left -= out.length;
        if (left <= 0) return 'big';
        if (PDF_ENC.test(unhash(out.toString('latin1')))) return 'filter';
        if (!(out.length >= 2 && zhead(out[0], out[1]))) break;
        if (++depth > 4) return 'filter';
        data = out;
      }
    }
  }
  return null;
}

// ---------- קריאת PDF ----------
async function loadPdf(buf) {
  const L = lib();
  const bomb = OPT.scan ? pdfBomb(buf) : null;
  if (bomb) return { why: bomb };
  try { return { doc: await L.PDFDocument.load(buf, { updateMetadata: false }) }; } catch (e) {
    if ((e && e.constructor && e.constructor.name === 'EncryptedPDFError') || /encrypt/i.test(String(e && e.message))) return { why: 'enc' };
    return { why: 'bad' };
  }
}
const sizesOf = (doc) => doc.getPages().map((p) => { const b = p.getMediaBox(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
function typeOf(f) {
  const L = lib();
  if (f instanceof L.PDFTextField) return 'txt';
  if (f instanceof L.PDFCheckBox) return 'chk';
  if (f instanceof L.PDFRadioGroup) return 'rad';
  if (f instanceof L.PDFDropdown || f instanceof L.PDFOptionList) return 'sel';
  if (f instanceof L.PDFSignature) return 'sig';
  return null; // כפתור וכו' – לא ממלאים
}
function strOf(o) { const L = lib(); return o instanceof L.PDFString || o instanceof L.PDFHexString ? o.decodeText() : ''; }
const hidden = (w) => { const f = w.getFlags ? w.getFlags() : 0; return (f & 2) !== 0 || (f & 32) !== 0; }; // Hidden / NoView
function wref(doc, w) { return doc.context.getObjectRef(w.dict); }
function pageOf(doc, w) {
  const pages = doc.getPages();
  const pr = w.P();
  let i = pr ? pages.findIndex((p) => p.ref === pr) : -1;
  if (i < 0) {
    const r = wref(doc, w);
    i = pages.findIndex((p) => { const a = p.node.Annots(); return !!(a && r && a.asArray().some((x) => x === r)); });
  }
  return i;
}
// בדיקות "לא נתמך" של טופס: XFA, חתימה קיימת, חישובים
function formWhy(doc) {
  const L = lib();
  const af = doc.catalog.lookupMaybe(L.PDFName.of('AcroForm'), L.PDFDict);
  if (!af) return null;
  if (af.has(L.PDFName.of('XFA'))) return 'xfa';
  const sf = af.lookupMaybe(L.PDFName.of('SigFlags'), L.PDFNumber);
  if (sf && (sf.asNumber() & 1)) return 'signed';
  if (af.has(L.PDFName.of('CO'))) return 'js'; // סדר חישוב = יש שדות מחושבים
  let fields = [];
  try { fields = doc.getForm().getFields(); } catch (e) { return 'bad'; }
  for (const f of fields) {
    if (f instanceof L.PDFSignature && f.acroField.dict.has(L.PDFName.of('V'))) return 'signed';
    const dicts = [f.acroField.dict].concat(f.acroField.getWidgets().map((w) => w.dict));
    for (const d of dicts) { const aa = d.lookupMaybe(L.PDFName.of('AA'), L.PDFDict); if (aa && aa.has(L.PDFName.of('C'))) return 'js'; }
  }
  return null;
}
async function inspect(buf, fn) {
  try { return await inspect0(buf, fn); } catch (e) { return { kind: 'none', why: 'bad', pages: 0, sizes: [] }; } // מבנה פגום שנטען חלקית
}
async function inspect0(buf, fn) {
  const k = kindOf(buf, fn);
  if (k.kind === 'none') return { kind: 'none', why: k.why, pages: 0, sizes: [] };
  if (k.kind === 'office') return { kind: 'office', sub: k.sub, pages: 0, sizes: [] };
  if (k.kind === 'img') return { kind: 'img', sub: k.sub, pages: 1, sizes: [] };
  const { doc, why } = await loadPdf(buf);
  if (!doc) return { kind: 'none', why, pages: 0, sizes: [] };
  const sizes = sizesOf(doc), pages = sizes.length;
  if (!pages) return { kind: 'none', why: 'bad', pages, sizes }; // סבב 2: PDF בלי עמודים
  if (pages > LIM.pages) return { kind: 'none', why: 'pages', pages, sizes };
  const fw = formWhy(doc);
  if (fw) return { kind: 'none', why: fw, pages, sizes };
  const out = [];
  let all = [];
  try { all = doc.getForm().getFields(); } catch (e) { return { kind: 'none', why: 'bad', pages, sizes }; }
  for (const f of all) {
    const t = typeOf(f);
    if (!t || f.isReadOnly()) continue;
    const ws = f.acroField.getWidgets().filter((w) => !hidden(w));
    if (!ws.length) continue; // שדה נסתר – לא נוגעים
    const pg = pageOf(doc, ws[0]);
    if (pg < 0) continue;
    const r = ws[0].getRectangle(), s = sizes[pg];
    const box = [r.x - s.x, s.h - (r.y - s.y) - r.height, r.x - s.x + r.width, s.h - (r.y - s.y)].map((v, i) => Math.round(Math.min(1000, Math.max(0, (v / (i % 2 ? s.h : s.w)) * 1000))));
    const id = f.getName();
    const tu = strOf(f.acroField.dict.lookup(lib().PDFName.of('TU')));
    const fd = { id, lab: txt(tu || id.split('.').pop(), LIM.lab), t, pg: pg + 1, box, req: f.isRequired() };
    if (t === 'rad' || t === 'sel') fd.opts = f.getOptions().slice(0, LIM.opts).map((o) => String(o).slice(0, 120));
    if (t === 'txt') { const ml = f.getMaxLength(); if (ml) fd.max = ml; }
    out.push(fd);
    if (out.length > LIM.fields) return { kind: 'none', why: 'fields', pages, sizes };
  }
  return out.length ? { kind: 'acro', pages, sizes, fields: out } : { kind: 'flat', pages, sizes };
}

// ---------- מסגרות של המודל (סריקה / תמונה) ----------
// box = [x0,y0,x1,y1] ב-0–1000 מהפינה השמאלית העליונה. נדחה: לא מספרים, מחוץ לעמוד, הפוך, קטן מדי, גבוה מדי, חופף למסגרת שכבר התקבלה
function boxOk(b) {
  if (!Array.isArray(b) || b.length !== 4 || !b.every((v) => num(v) && v >= 0 && v <= 1000)) return false;
  const w = b[2] - b[0], h = b[3] - b[1];
  return w >= 8 && h >= 8 && h <= 200;
}
function overlap(a, b) {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const sm = Math.min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]));
  return sm > 0 && (ix * iy) / sm > 0.3;
}
function cleanFlat(raw, pages) {
  const out = [];
  let bad = 0;
  for (const x of (Array.isArray(raw) ? raw : []).slice(0, LIM.fields * 2)) {
    const pg = x && Number.isInteger(x.pg) ? x.pg : 1;
    if (!x || pg < 1 || pg > (pages || 1) || !boxOk(x.box)) { bad++; continue; }
    const box = x.box.map((v) => Math.round(v));
    if (out.some((o) => o.pg === pg && overlap(o.box, box))) { bad++; continue; }
    if (out.length >= LIM.fields) { bad++; continue; }
    const fd = { id: 'f' + (out.length + 1), lab: txt(x.lab, LIM.lab), t: TYPES.includes(x.t) ? x.t : 'txt', pg, box, req: x.req === true };
    if ((fd.t === 'rad' || fd.t === 'sel') && Array.isArray(x.opts)) fd.opts = x.opts.slice(0, LIM.opts).map((o) => txt(o, 120)).filter(Boolean);
    out.push(fd);
  }
  return { fields: out, bad };
}

// ---------- מיפוי מהמודל: רק מזהי שדות קיימים, רק מקורות מרשימה סגורה ----------
function cleanMap(raw, fields) {
  const ids = new Set((fields || []).map((f) => f.id));
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? Object.entries(raw).map(([id, v]) => Object.assign({ id }, v)) : [];
  const out = {};
  for (const x of list) {
    if (!x || typeof x.id !== 'string' || !ids.has(x.id) || out[x.id]) continue;
    const refs = (Array.isArray(x.refs) ? x.refs : typeof x.ref === 'string' ? [x.ref] : []).filter((r) => typeof r === 'string' && (REF_RE.test(r) || r === 'sig')).slice(0, LIM.refs);
    const conf = num(x.conf) ? Math.min(1, Math.max(0, x.conf)) : 0;
    out[x.id] = { refs, v: typeof x.v === 'string' ? txt(x.v) : '', conf };
  }
  return out;
}

// ---------- מיזוג מקורות ----------
// src = { qa:{[id]:ערך}, card:{}, biz:{}, know:{}, bank:{} }   opt = { bank, sig }
// עדיפות: (1) תשובת המנהל לטופס (qa) (2) כרטיס (3) פרטי העסק (4) מידע על העסק (בנק – רק עם opt.bank) (5) הצעת המודל – תמיד לא ודאי.
// שדה לא ודאי נשאר ריק (val:''), והמועמד נשמר ב-sug להצגה למנהל (בנק – בלי sug).
const isEmpty = (v) => v == null || (typeof v === 'string' && !v.trim());
function norm(f, v) {
  if (typeof v === 'boolean') return f.t === 'chk' ? (v ? '1' : '') : '';
  const s = txt(v);
  if (f.t === 'chk') return CHK_YES.includes(s.toLowerCase()) ? '1' : '';
  return s;
}
function resolve(fields, map, src, opt) {
  const S = src || {}, O = opt || {}, M = map || {};
  const out = [], ask = [];
  for (const f0 of fields || []) {
    const m = M[f0.id] || { refs: [], v: '', conf: 0 };
    const f = Object.assign({}, f0, { val: '', from: '', conf: 0, ok: false });
    delete f.sug;
    if (f.t === 'sig' || m.refs.includes('sig')) f.sens = 'sig';
    else if (m.refs.some((r) => r.startsWith('bank.')) || BANK_RE.test(f.lab || '')) f.sens = 'bank';
    else delete f.sens;
    if (f.sens === 'sig') { // חתימה: אין ערך טקסט; נכנסת רק עם המתג לטופס הזה
      f.from = 'card'; f.ok = O.sig === true; f.conf = f.ok ? 1 : 0;
      out.push(f); continue;
    }
    let cand = null;
    const qa = S.qa && Object.prototype.hasOwnProperty.call(S.qa, f.id) ? S.qa[f.id] : undefined;
    if (!isEmpty(qa)) cand = { v: norm(f, qa), from: 'qa', conf: 1 };
    if (!cand) {
      for (const k of SRC_ORDER) {
        if (k === 'bank' && O.bank !== true) continue;
        const r = m.refs.find((x) => x.startsWith(k + '.'));
        const bag = S[k];
        if (!r || !bag || typeof bag !== 'object') continue;
        const v = bag[r.slice(k.length + 1)];
        if (!isEmpty(v)) { cand = { v: norm(f, v), from: k, conf: m.conf }; break; }
      }
    }
    if (!cand && !isEmpty(m.v)) cand = { v: norm(f, m.v), from: 'ai', conf: Math.min(m.conf, 0.5) };
    let ok = !!cand && cand.from !== 'ai' && cand.conf >= CONF_OK && (cand.v !== '' || f.t === 'chk');
    if (ok && (f.t === 'rad' || f.t === 'sel') && !(f.opts || []).includes(cand.v)) ok = false;
    if (ok && f.t === 'txt' && f.max && cand.v.length > f.max) ok = false;
    if (f.sens === 'bank' && O.bank !== true) ok = false;
    if (cand) { f.from = cand.from; f.conf = cand.conf; }
    if (ok) { f.val = cand.v; f.ok = true; } else {
      if (cand && cand.v && f.sens !== 'bank') f.sug = cand.v;
      ask.push(f.id);
    }
    out.push(f);
  }
  return { fields: out, ask };
}

// ---------- ציור ----------
async function fontOf(doc) {
  const L = lib();
  doc.registerFontkit(L.fontkit);
  return doc.embedFont(fs.readFileSync(P.FONT), { subset: true });
}
const PAGE_FONT = new WeakMap();
function runsOf(font, s, size) { return P.bidiRuns(s).map((r) => ({ s: r.s, w: font.widthOfTextAtSize(r.s, size) })); }
const widthOf = (font, s, size) => runsOf(font, s, size).reduce((a, r) => a + r.w, 0);
function drawLine(page, font, s, o) {
  const L = lib();
  const rs = runsOf(font, s, o.size);
  const tw = rs.reduce((a, r) => a + r.w, 0);
  let x = o.align === 'left' ? o.x : o.align === 'center' ? o.x + (o.w - tw) / 2 : o.x + o.w - tw;
  // גופן נקבע פעם אחת לעמוד (drawText עם font יוצר משאב גופן חדש בכל קריאה)
  if (PAGE_FONT.get(page) !== font) { page.setFont(font); PAGE_FONT.set(page, font); }
  for (const r of rs) { page.drawText(r.s, { x, y: o.y, size: o.size, color: o.color || L.rgb(0.05, 0.05, 0.25) }); x += r.w; }
  return tw;
}
// טקסט בתוך מסגרת (נקודות PDF): מיושר לימין, גופן מוקטן עד MIN_PT; לא נכנס → false (המנהל יישאל)
function fitOf(font, s, r) {
  const pad = Math.min(2, r.width / 10);
  const w1 = widthOf(font, s, 1);
  const size = w1 ? Math.min(MAX_PT, r.height * 0.75, (r.width - 2 * pad) / w1) : MAX_PT;
  return size < MIN_PT ? null : { size, pad };
}
function textIn(page, font, s, r) {
  const ft = fitOf(font, s, r);
  if (!ft) return false;
  const { size, pad } = ft;
  drawLine(page, font, s, { x: r.x + pad, w: r.width - 2 * pad, y: r.y + (r.height - size * 0.7) / 2, size });
  return true;
}
function imgIn(page, img, r) {
  const k = Math.min(r.width / img.width, r.height / img.height);
  const w = img.width * k, h = img.height * k;
  page.drawImage(img, { x: r.x + (r.width - w) / 2, y: r.y + (r.height - h) / 2, width: w, height: h });
}
// חתימה תמיד מפוענחת (embedPng) – תקרה נמוכה: 2 מגה-פיקסל, 4000 לצלע (סבב 4)
function sigBuf(b) { const d = Buffer.isBuffer(b) && b.length <= LIM.sig ? imgDims(b) : null; return d && d.sub === 'png' && !d.why && d.w * d.h <= LIM.sigMpx && d.w <= LIM.sigSide && d.h <= LIM.sigSide ? b : null; }
// מסגרת יחסית (0–1000, פינה שמאלית עליונה) → מלבן בנקודות PDF של העמוד
function rectOf(page, box) {
  const b = page.getMediaBox();
  const x = b.x + (box[0] / 1000) * b.width, w = ((box[2] - box[0]) / 1000) * b.width;
  const top = b.y + b.height - (box[1] / 1000) * b.height, h = ((box[3] - box[1]) / 1000) * b.height;
  return { x, y: top - h, width: w, height: h };
}
// השטחה: מראה קיים של שדה שלא מילאנו נשאר כציור בעמוד; שדה שמילאנו בעצמנו – רק הציור שלנו. בסוף אין טופס בקובץ.
function flatOut(doc, form, drawn) {
  const L = lib(), del = new Set();
  for (const f of form.getFields()) {
    for (const w of f.acroField.getWidgets()) {
      const pi = pageOf(doc, w);
      if (pi < 0) continue;
      const page = doc.getPage(pi), r = wref(doc, w) || f.ref;
      if (!drawn.has(f.getName()) && !hidden(w)) {
        let ap = null;
        try { ap = form.findWidgetAppearanceRef(f, w); } catch (e) { ap = null; }
        if (ap) {
          const key = page.node.newXObject('FlatWidget', ap), rc = w.getRectangle();
          page.pushOperators(L.pushGraphicsState(), L.translate(rc.x, rc.y), L.drawObject(key), L.popGraphicsState());
        }
      }
      if (r) { page.node.removeAnnot(r); del.add(r); }
    }
    if (f.ref) del.add(f.ref); // לא משאירים בקובץ את נתוני השדה (גם ערך קודם)
  }
  doc.catalog.delete(L.PDFName.of('AcroForm'));
  for (const r of del) doc.context.delete(r);
}
const may = (f, O) => !(f.sens === 'bank' && O.bank !== true) && f.sens !== 'sig';

// PNG רגיל (8/16 ביט, אפור או RGB, בלי שקיפות, בלי שזירה) נכנס ל-PDF כמו שהוא: נתוני IDAT הם כבר זרם zlib עם מסנני PNG,
// ו-PDF יודע לפענח אותם בעצמו (FlateDecode + Predictor 15). כך תמונה של 48 מגה-פיקסל לא מפוענחת בשרת (סבב 3).
// אחרת → null (מפוענח ב-embedPng של pdf-lib, עם התקרה LIM.mpxDec)
function pngRaw(doc, buf) {
  const L = lib();
  let i = 8, w = 0, h = 0, bd = 0, ct = -1, il = 1;
  const idat = [];
  while (i + 12 <= buf.length) {
    const len = buf.readUInt32BE(i), t = buf.toString('latin1', i + 4, i + 8), d = i + 8;
    if (d + len + 4 > buf.length) return null;
    if (t === 'IHDR') { w = buf.readUInt32BE(d); h = buf.readUInt32BE(d + 4); bd = buf[d + 8]; ct = buf[d + 9]; il = buf[d + 12]; }
    else if (t === 'IDAT') idat.push(buf.subarray(d, d + len));
    else if (t === 'tRNS' || t === 'PLTE') return null;
    else if (t === 'IEND') break;
    i = d + len + 4;
  }
  if (!w || !h || il !== 0 || (bd !== 8 && bd !== 16) || (ct !== 0 && ct !== 2) || !idat.length) return null;
  const colors = ct === 2 ? 3 : 1;
  const st = doc.context.stream(Buffer.concat(idat), {
    Type: 'XObject', Subtype: 'Image', Width: w, Height: h, ColorSpace: colors === 3 ? 'DeviceRGB' : 'DeviceGray', BitsPerComponent: bd,
    Filter: 'FlateDecode', DecodeParms: { Predictor: 15, Colors: colors, BitsPerComponent: bd, Columns: w },
  });
  return doc.context.register(st);
}

// fields = תוצאת resolve (רק val של שדות ok נכתב). opt = { bank, sig, sigPng }
async function fill(buf, kind, fields, opt) {
  const L = lib(), O = opt || {};
  const sig = O.sig === true ? sigBuf(O.sigPng) : null;
  const wrote = [], over = [];
  let doc;
  if (kind === 'img') {
    const k = kindOf(buf);
    if (k.kind !== 'img') throw Object.assign(new Error('sec-form: image ' + (k.why || 'bad')), { reason: k.why || 'bad' });
    doc = await L.PDFDocument.create();
    const W = 595.28, H = (W * k.h) / k.w;
    const page = doc.addPage([W, H]);
    const raw = k.sub === 'png' ? pngRaw(doc, buf) : null;
    if (raw) { // PNG בלי פענוח פיקסלים
      const key = page.node.newXObject('Image', raw);
      page.pushOperators(L.pushGraphicsState(), L.concatTransformationMatrix(W, 0, 0, H, 0, 0), L.drawObject(key), L.popGraphicsState());
    } else {
      // JPEG – pdf-lib לא מפענח (מעביר כמו שהוא). PNG עם שקיפות / פלטה / שזירה – מפוענח, ולכן תקרה נמוכה יותר
      if (k.sub === 'png' && k.w * k.h > LIM.mpxDec) throw Object.assign(new Error('sec-form: image big'), { reason: 'big' });
      const img = k.sub === 'png' ? await doc.embedPng(buf) : await doc.embedJpg(buf);
      page.drawImage(img, { x: 0, y: 0, width: W, height: H });
    }
  } else {
    const r = await loadPdf(buf);
    if (!r.doc) throw Object.assign(new Error('sec-form: ' + r.why), { reason: r.why });
    doc = r.doc;
  }
  const font = await fontOf(doc);
  const sigImg = sig ? await doc.embedPng(sig) : null;
  const list = (fields || []).filter((f) => f && f.ok === true);
  if (kind === 'acro') {
    const form = doc.getForm(), drawn = new Set();
    for (const f of list) {
      const pf = form.getFieldMaybe(f.id);
      if (!pf) continue;
      const t = typeOf(pf);
      if (f.sens === 'sig' || t === 'sig') {
        if (!sigImg) continue;
        for (const w of pf.acroField.getWidgets()) { const pi = pageOf(doc, w); if (pi >= 0) imgIn(doc.getPage(pi), sigImg, w.getRectangle()); }
        drawn.add(f.id); wrote.push(f.id); continue;
      }
      if (!may(f, O)) continue;
      if (t === 'chk') { if (f.val === '1') pf.check(); else pf.uncheck(); wrote.push(f.id); continue; }
      if (t === 'rad') { if ((f.opts || []).includes(f.val)) { pf.select(f.val); wrote.push(f.id); } continue; }
      if (!f.val) continue;
      const ws = pf.acroField.getWidgets().filter((w) => !hidden(w));
      const on = ws.map((w) => ({ pi: pageOf(doc, w), r: w.getRectangle() })).filter((x) => x.pi >= 0);
      if (!on.length) continue;
      if (!on.every((x) => fitOf(font, f.val, x.r))) { over.push(f.id); continue; }
      for (const x of on) textIn(doc.getPage(x.pi), font, f.val, x.r);
      drawn.add(f.id); wrote.push(f.id);
    }
    // תיבת סימון / רדיו בלי מראה – מראה ברירת מחדל (לא צריך גופן)
    for (const pf of form.getFields()) {
      if (!(pf instanceof L.PDFCheckBox || pf instanceof L.PDFRadioGroup)) continue;
      if (pf.acroField.getWidgets().some((w) => !w.getAppearances())) { try { pf.defaultUpdateAppearances(); } catch (e) { /* ללא מראה – יוסר */ } }
    }
    flatOut(doc, form, drawn);
  } else {
    for (const f of list) {
      if (!boxOk(f.box) || !Number.isInteger(f.pg) || f.pg < 1 || f.pg > doc.getPageCount()) continue;
      const page = doc.getPage(f.pg - 1), r = rectOf(page, f.box);
      if (f.sens === 'sig' || f.t === 'sig') { if (sigImg) { imgIn(page, sigImg, r); wrote.push(f.id); } continue; }
      if (!may(f, O) || !f.val) continue;
      const s = f.t === 'chk' ? 'X' : f.val;
      if (textIn(page, font, s, r)) wrote.push(f.id); else over.push(f.id);
    }
    if (kind === 'flat') { try { flatOut(doc, doc.getForm(), new Set()); } catch (e) { /* אין טופס */ } }
  }
  const pdf = Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
  return { pdf, wrote, over };
}

// ---------- דף "תשובות לטופס" ----------
function wrap(font, s, w, size) {
  const out = [];
  for (const para of P.clean(s, LIM.a).split('\n')) {
    let cur = '';
    for (const word of para.split(/ +/).filter(Boolean)) {
      const c = cur ? cur + ' ' + word : word;
      if (widthOf(font, c, size) <= w) { cur = c; continue; }
      if (cur) out.push(cur);
      cur = word;
      while (widthOf(font, cur, size) > w && cur.length > 1) {
        let k = cur.length - 1; while (k > 1 && widthOf(font, cur.slice(0, k), size) > w) k--;
        out.push(cur.slice(0, k)); cur = cur.slice(k);
      }
    }
    out.push(cur);
  }
  return out;
}
// base = PDF קיים (מוסיפים בסופו) או null (קובץ חדש). qa = [{ q, a }]. o = { title, sub }
async function answers(base, qa, o) {
  const L = lib(), O = o || {};
  let doc;
  if (base) { const r = await loadPdf(base); if (!r.doc) throw Object.assign(new Error('sec-form: ' + r.why), { reason: r.why }); doc = r.doc; } else doc = await L.PDFDocument.create();
  doc.registerFontkit(L.fontkit);
  const font = await doc.embedFont(fs.readFileSync(P.FONT), { subset: true });
  const bold = await doc.embedFont(fs.readFileSync(P.FONT_B), { subset: true });
  const PW = 595.28, PH = 841.89, M = 40, W = PW - 2 * M;
  const ink = L.rgb(0.1, 0.1, 0.1), mute = L.rgb(0.4, 0.4, 0.4), gold = L.rgb(0.54, 0.43, 0.12);
  let page = doc.addPage([PW, PH]), y = PH - M;
  const need = (h) => { if (y - h < M) { page = doc.addPage([PW, PH]); y = PH - M; } };
  y -= 18; drawLine(page, bold, txt(O.title || 'תשובות לטופס', 80), { x: M, w: W, y, size: 16, color: gold });
  if (O.sub) { y -= 16; drawLine(page, font, txt(O.sub, 120), { x: M, w: W, y, size: 10, color: mute }); }
  y -= 14;
  const rows = (Array.isArray(qa) ? qa : []).slice(0, LIM.qa);
  for (const x of rows) {
    const q = wrap(bold, txt(x && x.q, LIM.q), W, 11), a = wrap(font, P.clean(x && x.a != null ? String(x.a) : '', LIM.a) || '—', W, 11);
    for (const l of q) { need(16); y -= 15; drawLine(page, bold, l, { x: M, w: W, y, size: 11, color: ink }); }
    for (const l of a) { need(16); y -= 15; drawLine(page, font, l, { x: M, w: W, y, size: 11, color: ink }); }
    y -= 8;
  }
  return Buffer.from(await doc.save({ useObjectStreams: false, updateFieldAppearances: false }));
}

module.exports = { OPT, kindOf, imgDims, inspect, cleanFlat, cleanMap, resolve, fill, answers, boxOk, sha, WHY, LIM, CONF_OK, TYPES };
