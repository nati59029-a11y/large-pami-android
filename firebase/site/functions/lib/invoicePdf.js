'use strict';
// שלב 2.3: קובץ PDF של חשבונית, בעברית מימין לשמאל.
//
// הספרייה: pdfkit (רישיון MIT). הגופן: Heebo (רישיון SIL OFL 1.1), נכלל בקוד: functions/assets/fonts/Heebo-wght.ttf
// (הרישיון לידו: Heebo-OFL.txt). אין פנייה לרשת – הגופן נטען מהקובץ.
//
// כיווניות (bidi): pdfkit מסדר מילים משמאל לימין, ו-fontkit (שבתוך pdfkit) הופך את כל המחרוזת כשיש בה עברית –
// כולל ספרות ("12" יוצא "21"). לכן כל שורה מפורקת כאן ל"קטעים" (runs) לפי כיוון: עברית (RTL) ומספרים/לטינית (LTR).
// סימנים ניטרליים (רווח, נקודה, מקף) מקבלים את הכיוון של השכנים, ואם השכנים שונים – את כיוון הפסקה (ימין לשמאל).
// הקטעים נכתבים אחד-אחד, מימין לשמאל, במיקום שמחושב כאן. בתוך קטע עברי fontkit הופך את סדר האותיות (נכון לעברית),
// ובקטע של מספרים הסדר נשמר. זו גרסה מצומצמת של אלגוריתם הכיווניות של יוניקוד (UBA), שמספיקה לטקסט של חשבונית:
// עברית, מספרים, תאריכים, סכומים וסימן ₪. היא לא מטפלת בהטבעה (embedding) ובסימני כיוון מפורשים.

const path = require('node:path');
const PDFDocument = require('pdfkit');

const FONT_FILE = path.join(__dirname, '..', 'assets', 'fonts', 'Heebo-wght.ttf');
const DEMO_TEXT = 'מסמך בדיקה – אינו חשבונית מס';

// ---------- כיווניות ----------
const isHeb = (c) => /[֐-׿יִ-ﭏ]/.test(c);
const isLtrStrong = (c) => /[0-9A-Za-zÀ-ɏ]/.test(c);
const NUM_SEP = new Set(['.', ',', ':', '/', '-']);
const MIRROR = { '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{', '<': '>', '>': '<' };

// מחרוזת לוגית ← רשימת קטעים בסדר חזותי משמאל לימין: [{ text, rtl }]
function visualRuns(text) {
  const s = String(text == null ? '' : text);
  const ch = Array.from(s);
  if (!ch.length) return [];
  // 1. סיווג: R / L / N
  const cls = ch.map((c) => (isHeb(c) ? 'R' : isLtrStrong(c) ? 'L' : 'N'));
  // מפריד בתוך מספר (1,234.50 / 30/10/2026 / 10:30) – שייך למספר. מינוס לפני ספרה – שייך למספר.
  for (let i = 0; i < ch.length; i++) {
    if (cls[i] !== 'N' || !NUM_SEP.has(ch[i])) continue;
    const prevDigit = i > 0 && /[0-9]/.test(ch[i - 1]);
    const nextDigit = i + 1 < ch.length && /[0-9]/.test(ch[i + 1]);
    if ((prevDigit && nextDigit) || (ch[i] === '-' && nextDigit && !prevDigit && (i === 0 || /\s/.test(ch[i - 1])))) cls[i] = 'L';
  }
  // אחוז מיד אחרי ספרה (18%) – חלק מהמספר
  for (let i = 1; i < ch.length; i++) if (ch[i] === '%' && /[0-9]/.test(ch[i - 1])) cls[i] = 'L';
  // 2. ניטרליים: בין שני חזקים מאותו כיוון – הכיוון שלהם. אחרת – כיוון הפסקה (R).
  const res = cls.slice();
  for (let i = 0; i < ch.length; i++) {
    if (cls[i] !== 'N') continue;
    let j = i;
    while (j < ch.length && cls[j] === 'N') j++;
    const before = i > 0 ? res[i - 1] : 'R';
    const after = j < ch.length ? cls[j] : 'R';
    const d = before === 'L' && after === 'L' ? 'L' : 'R';
    for (let k = i; k < j; k++) res[k] = d;
    i = j - 1;
  }
  // 3. קטעים בסדר לוגי
  const runs = [];
  for (let i = 0; i < ch.length; i++) {
    const rtl = res[i] === 'R';
    const last = runs[runs.length - 1];
    if (last && last.rtl === rtl) last.chars.push(ch[i]); else runs.push({ rtl, chars: [ch[i]] });
  }
  // 4. פסקה מימין לשמאל: הקטע הראשון בצד ימין, ולכן משמאל לימין – בסדר הפוך
  return runs.reverse().map((r) => {
    let t = r.chars;
    if (r.rtl) {
      t = t.map((c) => MIRROR[c] || c);
      // קטע עברי בלי אף אות עברית (למשל " – " או " ₪") – fontkit לא הופך אותו, אז הופכים כאן
      if (!t.some(isHeb)) t = t.slice().reverse();
    }
    return { text: t.join(''), rtl: r.rtl };
  });
}

// ---------- עיצוב ----------
const nf = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// אגורות ← "1,234.50 ₪" (מינוס לפני המספר)
function money(agorot) {
  const neg = agorot < 0;
  return `${neg ? '-' : ''}${nf.format(Math.abs(agorot) / 100)} ₪`;
}
const ag = (shekels) => Math.round(Number(shekels) * 100);
// "2026-10-30" ← "30/10/2026"
function dmy(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}
const IL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDay = (isoTs) => IL_DATE.format(new Date(isoTs));

const LABELS = {
  tax_invoice_receipt: 'חשבונית מס/קבלה',
  tax_invoice: 'חשבונית מס',
  credit_invoice: 'חשבונית זיכוי',
  receipt: 'קבלה',
};

// ---------- ציור ----------
const PAGE = { size: 'A4', margin: 40 };
const W = 595.28; // רוחב A4 בנקודות
const L = 40;
const R = W - 40;
const BOTTOM = 841.89 - 60;

// כותב שורה אחת: align = 'right' (ברירת מחדל) / 'left' / 'center', בתוך התחום [x1, x2]
function line(doc, text, x1, x2, y, opt) {
  const o = Object.assign({ size: 10, align: 'right', color: '#1f1a14' }, opt);
  doc.fontSize(o.size).fillColor(o.color);
  const runs = visualRuns(text);
  // features: [] – כדי ש-pdfkit יעביר את כל הקטע ל-fontkit בבת אחת (בלי זה הוא מפרק לפי רווחים, וכל מילה עברית
  // מתהפכת לבד, כך שסדר המילים יוצא הפוך)
  const widths = runs.map((r) => doc.widthOfString(r.text, { features: [] }));
  const total = widths.reduce((a, b) => a + b, 0);
  let x = o.align === 'left' ? x1 : o.align === 'center' ? (x1 + x2 - total) / 2 : x2 - total;
  runs.forEach((r, i) => {
    doc.text(r.text, x, y, { lineBreak: false, features: [] });
    x += widths[i];
  });
  return total;
}

// קיצור טקסט ארוך כך שייכנס ברוחב (בסוף הטקסט הלוגי)
function fit(doc, text, width, size) {
  doc.fontSize(size);
  let t = String(text || '');
  if (doc.widthOfString(t) <= width) return t;
  while (t.length > 1 && doc.widthOfString(t + '…') > width) t = t.slice(0, -1);
  return t + '…';
}

function demoBanner(doc, y) {
  doc.save().rect(L, y, R - L, 22).fill('#b3261e').restore();
  line(doc, DEMO_TEXT, L, R, y + 5, { size: 11, align: 'center', color: '#ffffff' });
}

// עמודות הטבלה, מימין לשמאל: תיאור, כמות, מחיר ליחידה, סה"כ
const COLS = [
  { key: 'description', title: 'תיאור', x1: 300, x2: R - 4, align: 'right' },
  { key: 'quantity', title: 'כמות', x1: 240, x2: 296, align: 'center' },
  { key: 'unitPrice', title: 'מחיר ליחידה', x1: 140, x2: 236, align: 'center' },
  { key: 'lineTotal', title: 'סה"כ', x1: L + 4, x2: 136, align: 'center' },
];

function tableHeader(doc, y, wholesale) {
  doc.save().rect(L, y, R - L, 20).fill('#efe7d6').restore();
  for (const c of COLS) {
    const title = c.key === 'unitPrice' || c.key === 'lineTotal' ? `${c.title}${wholesale ? ' (לפני מע"מ)' : ''}` : c.title;
    line(doc, title, c.x1, c.x2, y + 5, { size: 9, align: c.align });
  }
  return y + 24;
}

// עמוד (או כמה עמודים) של חשבונית אחת. inv – מסמך החשבונית כפי שנשמר (סכומים בשקלים).
function drawInvoice(doc, inv) {
  doc.font('he');
  const wholesale = inv.pricesIncludeVat === false;
  let y = 40;
  if (inv.isDemo) { demoBanner(doc, y); y += 30; }

  // מוכר (פרטי העסק – settings/private.invoices.*, ברגע ההפקה)
  const s = inv.seller || {};
  line(doc, s.name, L, R, y, { size: 16 }); y += 22;
  line(doc, `עוסק מורשה / ח"פ: ${s.businessId || ''}`, L, R, y); y += 14;
  line(doc, s.address, L, R, y); y += 22;

  // כותרת המסמך
  const title = `${LABELS[inv.docType] || inv.docType} מס' ${inv.number}`;
  line(doc, title, L, R, y, { size: 15 });
  line(doc, `תאריך: ${dmy(ilDay(inv.issuedAt))}`, L, R, y + 3, { align: 'left', size: 11 });
  y += 24;
  if (inv.allocationNumber) { line(doc, `מספר הקצאה: ${inv.allocationNumber}`, L, R, y); y += 14; }
  if (inv.related) { line(doc, `מתייחס ל${LABELS[inv.related.docType] || ''} מס' ${inv.related.number}`, L, R, y); y += 14; }
  if (inv.dueDate) { line(doc, `לתשלום עד: ${dmy(inv.dueDate)}`, L, R, y); y += 14; }
  y += 6;

  // קונה
  const b = inv.buyer || {};
  line(doc, `לכבוד: ${b.name || ''}`, L, R, y, { size: 11 }); y += 16;
  if (b.businessId) { line(doc, `ח"פ / עוסק מורשה: ${b.businessId}`, L, R, y); y += 14; }
  if (b.address) { line(doc, `כתובת: ${b.address}`, L, R, y); y += 14; }
  if (inv.orderNumber) { line(doc, `הזמנה: ${inv.orderNumber}`, L, R, y); y += 14; }
  y += 8;

  // שורות
  y = tableHeader(doc, y, wholesale);
  for (const ln of inv.lines || []) {
    if (y > BOTTOM - 90) {
      doc.addPage(PAGE);
      doc.font('he');
      y = 40;
      if (inv.isDemo) { demoBanner(doc, y); y += 30; }
      line(doc, `${title} – המשך`, L, R, y, { size: 11 }); y += 20;
      y = tableHeader(doc, y, wholesale);
    }
    const desc = fit(doc, ln.description, COLS[0].x2 - COLS[0].x1, 10);
    line(doc, desc, COLS[0].x1, COLS[0].x2, y, { align: 'right' });
    line(doc, ln.quantity == null ? '' : String(ln.quantity), COLS[1].x1, COLS[1].x2, y, { align: 'center' });
    line(doc, ln.unitPrice == null ? '' : money(ag(ln.unitPrice)), COLS[2].x1, COLS[2].x2, y, { align: 'center' });
    line(doc, money(ag(ln.lineTotal)), COLS[3].x1, COLS[3].x2, y, { align: 'center' });
    y += 16;
    doc.save().moveTo(L, y - 3).lineTo(R, y - 3).lineWidth(0.3).strokeColor('#d9cfbb').stroke().restore();
  }
  y += 8;

  // סכומים
  const sumRow = (label, amount, big) => {
    line(doc, label, 140, 300, y, { size: big ? 12 : 10 });
    line(doc, money(ag(amount)), L + 4, 136, y, { size: big ? 12 : 10, align: 'center' });
    y += big ? 20 : 15;
  };
  const rate = inv.vatPercent;
  if (inv.docType === 'receipt') {
    sumRow('סה"כ התקבל', inv.total, true);
  } else if (wholesale) {
    sumRow('סה"כ לפני מע"מ', inv.subtotalNet);
    sumRow(`תוספת מע"מ (${rate}%)`, inv.vat);
    sumRow('סה"כ לתשלום', inv.total, true);
  } else {
    sumRow('סה"כ כולל מע"מ', inv.total, true);
    sumRow(`מתוכו מע"מ (${rate}%)`, inv.vat);
    sumRow('סכום לפני מע"מ', inv.subtotalNet);
  }
  // === שלב 5.3 – התחלה === תשלום מיתרת זיכוי (ב15) – אחרי הסכומים, ולא כהנחה: הסכום והמע"מ לא משתנים. רק כשיש
  if (typeof inv.creditPayment === 'number' && inv.creditPayment !== 0) {
    sumRow('תשלום מיתרת זיכוי', inv.creditPayment);
    sumRow(inv.docType === 'credit_invoice' ? 'הוחזר לכרטיס' : 'שולם בכרטיס', (ag(inv.total) - ag(inv.creditPayment)) / 100);
  }
  // === שלב 5.3 – סוף ===
  if (wholesale && inv.docType !== 'receipt') { line(doc, 'המחירים בשורות לפני מע"מ. המע"מ מתווסף בסכום הכולל.', L, R, y + 4, { size: 8, color: '#6b5a48' }); y += 16; }

  // תחתית
  if (inv.isDemo) demoBanner(doc, 841.89 - 52);
  else line(doc, 'המסמך הופק במערכת לארג\' פעמי', L, R, 841.89 - 40, { size: 8, align: 'center', color: '#6b5a48' });
}

// חשבונית אחת ← Buffer של PDF
function renderInvoicePdf(inv) {
  return renderMany([inv], { title: `${LABELS[inv.docType] || ''} ${inv.number}` });
}

// כמה חשבוניות בקובץ אחד (PDF מרוכז לרואה החשבון). כל חשבונית מתחילה בעמוד חדש.
function renderMany(list, meta) {
  return new Promise((resolve, reject) => {
    // CreationDate קבוע לפי תאריך ההפקה (ולא שעת היצירה), כדי ששתי הפקות של אותו מסמך יהיו זהות
    const first = list[0] || {};
    const doc = new PDFDocument(Object.assign({ autoFirstPage: false, info: { Title: (meta && meta.title) || 'חשבוניות', Producer: 'large-pami', Creator: 'large-pami', CreationDate: first.issuedAt ? new Date(first.issuedAt) : new Date(0) } }, PAGE));
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    try {
      doc.registerFont('he', FONT_FILE);
      if (!list.length) { doc.addPage(PAGE); doc.font('he'); line(doc, 'אין חשבוניות בתקופה', L, R, 60, { size: 12 }); }
      for (const inv of list) { doc.addPage(PAGE); drawInvoice(doc, inv); }
      doc.end();
    } catch (e) { reject(e); }
  });
}

module.exports = { renderInvoicePdf, renderMany, visualRuns, money, dmy, LABELS, DEMO_TEXT, FONT_FILE };
