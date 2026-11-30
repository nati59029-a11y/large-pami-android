'use strict';
// "מה זה?" על מייל (30.11.2026, בעל העסק): המנהל כותב מילה או שתיים על מייל ("קבלה", "ספאם", "פרסומת", "לא חשוב"),
// והמזכירה מבינה מה לעשות. טהור – בלי Firestore ובלי רשת (השימוש: secretary-google.js, secMail op:'cls' / 'sndRule').
//
//   intentOf(text)  → 'inv' | 'spam' | 'promo' | 'ignore' | ''   ('' = לא ברור / יותר מכוונה אחת → AI ואז שאלה)
//   sndOf(snap)     → כללי שולח תקינים מ-sec_cfg/mail_snd { L:[{ a (כתובת, אותיות קטנות), k ('inv'|'promo'|'ignore'), t, by }] }
//   mailPdf(m)      → Promise<Buffer>: גוף המייל (שולח, נושא, תאריך, טקסט) כמסמך PDF – למייל בלי קובץ שהמנהל אמר שהוא חשבונית / מסמך.
//                     דטרמיניסטי (בלי תאריך יצירה משתנה), כך שאותו מייל = אותו קובץ = אותה רשומה בתור החשבוניות (בלי כפילות).
// "מסמך להכניס למערכת" = חשבונית (החלטת בעל העסק).

const KINDS = ['inv', 'spam', 'promo', 'ignore'];
const RULE_KINDS = ['inv', 'promo', 'ignore']; // ספאם – כבר קבוע דרך רשימת החסומים (mail_blk)
const SND_MAX = 500;
const TEXT_MAX = 200;
const LABELS = { inv: 'חשבונית / קבלה', spam: 'ספאם', promo: 'פרסומת', ignore: 'לא חשוב' };

// ניקוי: אותיות קטנות, בלי ניקוד וגרשיים, סימני פיסוק → רווח
function norm(v) {
  return String(v == null ? '' : v).toLowerCase().replace(/[֑-ׇ]/g, '').replace(/[״׳"'`]/g, '')
    .replace(/[^0-9a-zא-ת]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TEXT_MAX);
}
// מילים (ותחיליות עבריות נפוצות: ה ו ל ב ש כ מ, עד שתיים) וצירופים לכל כוונה
const W = {
  inv: ['קבלה', 'קבלות', 'חשבונית', 'חשבוניות', 'חשבון', 'חשבונות', 'מסמך', 'מסמכים', 'הוצאה', 'הוצאות', 'זיכוי', 'invoice', 'receipt', 'bill'],
  spam: ['ספאם', 'ספם', 'זבל', 'spam', 'לחסום', 'חסום', 'חסימה', 'תחסמי', 'תחסום'],
  promo: ['פרסומת', 'פרסומות', 'פרסום', 'דיוור', 'ניוזלטר', 'שיווק', 'שיווקי', 'promo', 'newsletter', 'ads', 'marketing'],
  ignore: ['להתעלם', 'התעלם', 'תתעלמי', 'טופל', 'סתם', 'ארכיון', 'לארכיון', 'ignore'],
};
const P = {
  inv: ['להכניס למערכת', 'להזין למערכת', 'להכניס להוצאות', 'תעודת משלוח', 'תעודות משלוח'],
  promo: ['קידום מכירות'],
  ignore: ['לא חשוב', 'לא רלוונטי', 'לא צריך', 'לא חשובה', 'לא רלבנטי', 'מידע בלבד', 'רק לידיעה', 'לא לטפל', 'אין צורך'],
};
const NEG = new Set(['לא', 'אינו', 'אינה', 'אין', 'בלי', 'not', 'no']);
const PRE = /^[והלבשכמ]{1,2}/;
function hitWord(tokens, words) {
  let hit = false, neg = false;
  tokens.forEach((t, i) => {
    const ok = words.includes(t) || (PRE.test(t) && words.includes(t.replace(PRE, '')));
    if (!ok) return;
    if (i > 0 && NEG.has(tokens[i - 1])) neg = true; else hit = true;
  });
  return hit && !neg ? 1 : neg ? -1 : 0;
}
function intentOf(text) {
  let s = norm(text);
  if (!s) return '';
  const got = new Set();
  // צירופים קודם (גם "לא חשוב" – שמכיל שלילה), ואז מוציאים אותם מהטקסט לפני בדיקת המילים הבודדות
  for (const k of Object.keys(P)) {
    for (const ph of P[k]) {
      const re = new RegExp('(^| )(?:[והלבשכמ]{0,2})' + ph + '(?= |$)', 'g');
      if (re.test(s)) { got.add(k); s = s.replace(re, ' '); }
    }
  }
  const tokens = s.split(' ').filter(Boolean);
  for (const k of Object.keys(W)) { const h = hitWord(tokens, W[k]); if (h > 0) got.add(k); else if (h < 0 && k !== 'ignore') got.add('neg'); }
  if (got.has('neg')) return ''; // "זה לא חשבונית" – לא מנחשים
  return got.size === 1 ? [...got][0] : '';
}

const sndOf = (s, addrOf) => (s && s.exists && Array.isArray(s.get('L')) ? s.get('L') : [])
  .filter((x) => x && typeof x.a === 'string' && addrOf(x.a) === x.a && RULE_KINDS.includes(x.k));

// ---------- מסמך PDF מגוף המייל ----------
const PDF_MAX_LINES = 150; // עד 3 עמודים בערך – מתחת לגבול החשבונית (4 עמודים), כך שהקובץ נסרק כרגיל
async function mailPdf(m) {
  const AP = require('./ar-pdf');
  const PDFDocument = require('pdfkit');
  const x = m && typeof m === 'object' ? m : {};
  const fixed = new Date(Number(x.t) > 0 ? Number(x.t) : 0);
  const pdf = new PDFDocument({ size: 'A4', margin: AP.PAGE.m, bufferPages: true, autoFirstPage: true,
    info: { Title: 'מייל שהתקבל', Creator: 'large-pami', Producer: 'large-pami', CreationDate: fixed, ModDate: fixed } });
  pdf.registerFont('R', AP.FONT); pdf.registerFont('B', AP.FONT_B);
  const chunks = [];
  const done = new Promise((ok, no) => { pdf.on('data', (c) => chunks.push(c)); pdf.on('end', () => ok(Buffer.concat(chunks))); pdf.on('error', no); });
  const Pn = AP.painter(pdf);
  const L = AP.PAGE.m, R = AP.PAGE.w - AP.PAGE.m, Wd = R - L, BOTTOM = AP.PAGE.h - AP.PAGE.m - 30;
  let y = AP.PAGE.m;
  Pn.text('מייל שהתקבל – הועבר לחשבוניות לפי בקשת המנהל', { b: true, size: 14, color: AP.COL.gold, x: L, w: Wd, y }); y += 24;
  const d = Number(x.t) > 0 ? new Date(Number(x.t)).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
  for (const [lab, val] of [['מאת', (x.name ? x.name + ' ' : '') + '<' + (x.from || '') + '>'], ['נושא', x.subj || '(בלי נושא)'], ['תאריך', d]]) {
    if (!val) continue;
    Pn.text(lab + ': ' + val, { size: 10, x: L, w: Wd, y, max: 200 }); y += 15;
  }
  y += 4;
  pdf.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(AP.COL.gold).stroke(); y += 10;
  // הטקסט: פסקה אחרי פסקה (כל אחת נחתכת לחלקים של עד 1400 תווים – הגבול של wrap)
  const body = String(x.text || '').replace(/\r\n?/g, '\n').slice(0, 20000);
  const lines = [];
  for (const para of body.split('\n')) {
    if (lines.length > PDF_MAX_LINES) break;
    const t = para.trim();
    if (!t) { if (lines.length && lines[lines.length - 1] !== '') lines.push(''); continue; }
    for (let i = 0; i < t.length; i += 1400) lines.push(...Pn.wrap(t.slice(i, i + 1400), Wd, false, 10));
  }
  let cut = false;
  if (lines.length > PDF_MAX_LINES) { lines.length = PDF_MAX_LINES; cut = true; }
  if (!lines.length) lines.push('(אין טקסט במייל)');
  if (cut) lines.push('… (הטקסט קוצר)');
  for (const ln of lines) {
    if (y > BOTTOM) { pdf.addPage(); y = AP.PAGE.m; }
    if (ln) Pn.text(ln, { size: 10, x: L, w: Wd, y, max: 2000 });
    y += 14;
  }
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    Pn.text('עמוד ' + (i + 1) + ' מתוך ' + range.count, { size: 8, color: AP.COL.mute, x: L, w: Wd, y: AP.PAGE.h - AP.PAGE.m + 4, align: 'center' });
  }
  pdf.end();
  return done;
}

module.exports = { KINDS, RULE_KINDS, SND_MAX, TEXT_MAX, LABELS, norm, intentOf, sndOf, mailPdf };
