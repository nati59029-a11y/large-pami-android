'use strict';
// גיטי – רשימת מוצרים ופתק מחיר לדוגמה (1.12.2026, docs/plans/2026-12-01-gitti-products-labels.md). קובצי PDF בשרת, טהור: בלי Firestore ובלי רשת.
//   slipPdf({ n, d, p }) → Promise<Buffer> – פתק מחיר אחד (98.5×27.5 מ"מ), באותה פריסה כמו shSlip באפליקציה (index.html):
//     פס שחור 37 מ"מ משמאל עם ₪, שקלים גדולים ואגורות קטנות עם קו; שם המוצר (עד 2 שורות, הקטנה הדרגתית), תיאור, "בס״ד", מסגרת כפולה.
//   listPdf({ title, at, rows:[{ name, cat, price }] }) → Promise<Buffer> – רשימת מוצרים בעמודי A4 (#, שם, קטגוריה, מחיר).
// הגופן: IBM Plex Sans Hebrew (רישיון OFL, assets/) – לא הגופן של פתקי המדף במכשיר, ולכן הפתק כמעט זהה ולא זהה בדיוק (החלטת בעל העסק 4).
// עברית ומספרים – דרך bidiRuns של ar-pdf (אותו סידור כמו בחשבוניות). מחיר – תמיד משמאל לימין. בלי לוגו ובלי תמונות.
// בלי מע"מ, עלות או רווח (החלטת בעל העסק 3): המחיר מודפס כפי שנשמר בנתונים, בלי סימון.

const AP = require('./ar-pdf');

const MM = 72 / 25.4;
const SLIP = { w: 98.5, h: 27.5, band: 37 };
const LIST_MAX = 500;

// מחיר → טקסט: מספר עם 2 ספרות אחרי הנקודה כשיש אגורות; מחרוזת מהמדף – כמו שהיא (רק ספרות ונקודה)
function priceTxt(p) {
  if (typeof p === 'number' && Number.isFinite(p) && p >= 0 && p < 1e7) return Number.isInteger(p) ? String(p) : p.toFixed(2);
  if (typeof p === 'string') { const s = p.replace(/[^\d.]/g, '').replace(/^\.+/, ''); return /^\d{1,7}(\.\d{0,2})?$/.test(s) ? s.replace(/\.$/, '') : ''; }
  return '';
}

function newDoc(size, title) {
  const PDFDocument = require('pdfkit');
  const pdf = new PDFDocument({ size, margin: 0, bufferPages: true, autoFirstPage: true, info: { Title: title, Creator: 'large-pami', Producer: 'large-pami' } });
  pdf.registerFont('R', AP.FONT); pdf.registerFont('B', AP.FONT_B);
  const chunks = [];
  const done = new Promise((ok, no) => { pdf.on('data', (c) => chunks.push(c)); pdf.on('end', () => ok(Buffer.concat(chunks))); pdf.on('error', no); });
  return { pdf, done };
}

// ---------- פתק מחיר ----------
async function slipPdf(it) {
  const o = it && typeof it === 'object' ? it : {};
  const nm = AP.clean(o.n, 80).replace(/\n/g, ' '), dt = AP.clean(o.d, 60).replace(/\n/g, ' ');
  const price = priceTxt(o.p);
  const { pdf, done } = newDoc([SLIP.w * MM, SLIP.h * MM], 'פתק מחיר – ' + nm);
  pdf.scale(MM); // מכאן הכול במילימטרים (כמו הקנבס במכשיר)
  const { w: W, h: H, band: BW } = SLIP;
  // טקסט בשורה אחת, y = קו הבסיס. al: 'center' | 'right' | 'left' (x = מרכז / קצה ימין / קצה שמאל)
  const runsW = (s, b, size) => { pdf.font(b ? 'B' : 'R').fontSize(size); return AP.bidiRuns(s).map((r) => ({ s: r.s, w: pdf.widthOfString(r.s) })); };
  const width = (s, b, size) => runsW(s, b, size).reduce((t, r) => t + r.w, 0);
  function draw(s, x, y, size, o2) {
    const p = o2 || {};
    const rs = p.ltr ? (pdf.font(p.b === false ? 'R' : 'B').fontSize(size), [{ s, w: pdf.widthOfString(s) }]) : runsW(s, p.b !== false, size);
    const tw = rs.reduce((t, r) => t + r.w, 0);
    let x0 = p.al === 'left' ? x : p.al === 'right' ? x - tw : x - tw / 2;
    pdf.fillColor(p.c || '#000');
    for (const r of rs) { pdf.text(r.s, x0, y, { lineBreak: false, baseline: 'alphabetic' }); x0 += r.w; }
    return tw;
  }
  // פירוק השם לשורות (על הטקסט הלוגי; מילה ארוכה מדי נחתכת)
  function wrap(s, w, size) {
    const out = []; let cur = '';
    for (const word of s.split(/ +/).filter(Boolean)) {
      const cand = cur ? cur + ' ' + word : word;
      if (width(cand, true, size) <= w) { cur = cand; continue; }
      if (cur) out.push(cur);
      cur = word;
      while (width(cur, true, size) > w && cur.length > 1) { let k = cur.length - 1; while (k > 1 && width(cur.slice(0, k), true, size) > w) k--; out.push(cur.slice(0, k)); cur = cur.slice(k); }
    }
    if (cur) out.push(cur);
    return out.length ? out : [''];
  }
  // רקע: פס שחור משמאל, לבן מימין, מסגרת כפולה
  pdf.rect(0, 0, BW, H).fill('#000');
  pdf.rect(BW, 0, W - BW, H).fill('#fff');
  pdf.lineJoin('miter').lineWidth(0.9).rect(0.45, 0.45, W - 0.9, H - 0.9).stroke('#000');
  pdf.lineWidth(0.3).rect(2.05, 2.05, W - 4.1, H - 4.1).stroke('#000');
  // השם והתיאור – באמצע החלק הלבן
  const aw = W - BW - 6, cx = BW + (W - BW) / 2;
  let dsz = dt.length <= 22 ? 4.3 : dt.length <= 27 ? 3.8 : 3.4;
  while (dsz > 2.8 && width(dt, false, dsz) > aw) dsz -= 0.2;
  let F = 5.6, lines = [nm];
  for (const f of [9.6, 9.0, 8.4, 7.8, 7.2, 6.6, 6.0, 5.6]) { const L = wrap(nm, aw, f); F = f; lines = L; if (L.length <= 2 && L.length * 1.04 * F + (dt ? dsz * 1.1 + 1.3 : 0) <= H - 5.6) break; }
  if (lines.length > 2) { let l2 = lines[1]; while (l2.length > 1 && width(l2 + '…', true, F) > aw) l2 = l2.slice(0, -1); lines = [lines[0], l2.trim() + '…']; } // שם ארוך מדי – שתי שורות, והשנייה מקוצרת
  const gh = lines.length * 1.04 * F + (dt ? 1.3 + dsz * 1.1 : 0), gy = 3.4 + ((H - 4) - gh) / 2;
  lines.forEach((l, i) => draw(l, cx, gy + i * 1.04 * F + 0.8 * F, F));
  if (dt) draw(dt, cx, gy + lines.length * 1.04 * F + 1.3 + 0.85 * dsz, dsz, { b: false });
  draw('בס״ד', W - 3, 1.2 + 2.5, 2.5, { al: 'right', b: false });
  // המחיר – בפס השחור, משמאל לימין: ₪ שקלים אגורות (עם קו)
  const pp = price.split('.'), a = pp[0] || '', ag = (pp[1] || '00').padEnd(2, '0').slice(0, 2);
  const big = a.length <= 1 ? 17.5 : a.length <= 3 ? 14.5 : 11;
  const wS = width('₪', true, 6.4), wN = a ? (pdf.font('B').fontSize(big), pdf.widthOfString(a)) : width('__', true, 9), wA = (pdf.font('B').fontSize(7), pdf.widthOfString(ag));
  const tot = wS + 1 + wN + 0.6 + wA;
  const x0 = (BW - tot) / 2, by = H / 2 + 0.35 * big;
  draw('₪', x0, by, 6.4, { al: 'left', ltr: true, c: '#fff' });
  if (a) {
    draw(a, x0 + wS + 1, by, big, { al: 'left', ltr: true, c: '#fff' });
    const ax = x0 + wS + 1 + wN + 0.6, ab = by - 0.7 * big + 0.7 * 7;
    draw(ag, ax, ab, 7, { al: 'left', ltr: true, c: '#fff' });
    pdf.rect(ax, ab + 0.9, wA, 0.55).fill('#fff');
  } else draw('__', x0 + wS + 1, H / 2 + 3, 9, { al: 'left', ltr: true, c: '#888' });
  pdf.end();
  return done;
}

// ---------- רשימת מוצרים (A4) ----------
async function listPdf(o) {
  const x = o && typeof o === 'object' ? o : {};
  const rows = (Array.isArray(x.rows) ? x.rows : []).slice(0, LIST_MAX);
  const title = AP.clean(x.title, 80).replace(/\n/g, ' ') || 'רשימת מוצרים';
  const { pdf, done } = newDoc('A4', title);
  const P = AP.painter(pdf);
  const PG = AP.PAGE, COL = AP.COL;
  const L = PG.m, R = PG.w - PG.m, W = R - L, BOTTOM = PG.h - PG.m - 24;
  let y = PG.m;
  P.text(title, { b: true, size: 18, color: COL.gold, x: L, w: W, y }); y += 26;
  const at = Number(x.at) > 0 ? new Date(Number(x.at)) : null;
  const atTxt = at ? at.toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\./g, '/') : '';
  const tot = Number(x.total) > rows.length ? Number(x.total) : 0; // רשימה שנחתכה – "מוצגים X מתוך Y"
  P.text((atTxt ? 'נכון ל-' + atTxt + ' · ' : '') + (tot ? 'מוצגים ' + rows.length + ' מתוך ' + tot + ' מוצרים (רשימה חלקית)' : rows.length + ' מוצרים'), { size: 10, color: COL.mute, x: L, w: W, y }); y += 18;
  pdf.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(COL.gold).stroke(); y += 10;
  // עמודות מימין לשמאל: # | שם המוצר | קטגוריה | מחיר
  const cols = [{ h: '#', w: 30 }, { h: 'שם המוצר', w: W - 30 - 150 - 80 }, { h: 'קטגוריה', w: 150 }, { h: 'מחיר', w: 80, num: true }];
  const head = () => {
    pdf.rect(L, y, W, 20).fill(COL.head);
    let cx = R;
    for (const c of cols) { cx -= c.w; P.text(c.h, { b: true, size: 9, x: cx + 4, w: c.w - 8, y: y + 5, align: c.num ? 'center' : 'right' }); }
    y += 22;
  };
  head();
  rows.forEach((r, i) => {
    const nl = P.wrap(AP.clean(r && r.name, 120), cols[1].w - 8, false, 9, 2);
    const hRow = nl.length * 12 + 6;
    if (y + hRow > BOTTOM) { pdf.addPage(); y = PG.m; head(); }
    const pt = priceTxt(r && r.price);
    const cells = [String(i + 1), null, AP.clean(r && r.cat, 60), pt ? '₪' + Number(pt).toFixed(2) : '—'];
    let cx = R;
    cols.forEach((c, ci) => {
      cx -= c.w;
      if (ci === 1) nl.forEach((ln, li) => P.text(ln, { size: 9, x: cx + 4, w: c.w - 8, y: y + 3 + li * 12 }));
      else if (c.num) P.ltr(cells[ci], { size: 9, x: cx + 4, w: c.w - 8, y: y + 3, align: 'center' });
      else P.text(cells[ci], { size: 9, x: cx + 4, w: c.w - 8, y: y + 3 });
    });
    y += hRow;
    pdf.moveTo(L, y - 2).lineTo(R, y - 2).lineWidth(0.5).strokeColor(COL.line).stroke();
  });
  if (!rows.length) P.text('לא נמצאו מוצרים', { size: 10, color: COL.mute, x: L, w: W, y });
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    pdf.switchToPage(i);
    P.text('עמוד ' + (i + 1) + ' מתוך ' + range.count, { size: 8, color: COL.mute, x: L, w: W, y: PG.h - PG.m + 4, align: 'center' });
  }
  pdf.end();
  return done;
}

module.exports = { slipPdf, listPdf, priceTxt, SLIP, MM, LIST_MAX };
