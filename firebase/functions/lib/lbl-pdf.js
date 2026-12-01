'use strict';
// גיטי – מדבקת מוצר להדפסה (סבב 2, 1.12.2026): PDF בשרת לפי תבנית מדבקה של העסק (lblt / ברירת המחדל ב-lbls/main), טהור: בלי Firestore ובלי רשת.
//   stickerPdf({ T, it: { name, price, code, pack }, brand: { lay, logo, stamp } | null }) → Promise<Buffer>
//   T – תבנית אחרי LblTpl.tplOk / builtin (lib/lbl-tpl.js – עותק זהה של app-source/www/lbl-tpl.js). עמוד אחד בגודל T.w×T.h מ"מ.
// אותה פריסה כמו drawT ב-app-source/www/lbl-print.js (קנבס 300 DPI, אותן קואורדינטות): שם, מחיר, מחיר ליחידה, גודל אריזה, ברקוד
// (EAN דרך lib/pos-barcode.js, אחר – Code128-B, אותה טבלה כמו LblPrint.P128 – נבדק בבדיקה), לוגו וחותמת (פריסת lay: top/bot, או רכיבי logo/stamp),
// טקסט קבוע, קווים, מסגרות וקופסה. רכיבים שאין להם נתון בשרת (מילה מודגשת, מחיר מבצע, "בתוקף עד", מבצע כמות) – לא מודפסים.
// הגופן: IBM Plex Sans Hebrew (כמו shelf-pdf) – לא Rubik של המכשיר, ולכן כמעט זהה ולא זהה בדיוק. עברית – bidiRuns של ar-pdf.
const AP = require('./ar-pdf');
const LT = require('./lbl-tpl');
const PB = require('./pos-barcode');

// ---------- Code128-B (כמו lbl-print.js) ----------
const P128 = ['212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', '211214', '211232', '2331112'];
const C128_OK = /^[ -~]{1,40}$/;
function code128(s) {
  const v = [104];
  for (let i = 0; i < s.length; i++) v.push(s.charCodeAt(i) - 32);
  let sum = v[0];
  for (let i = 1; i < v.length; i++) sum += v[i] * i;
  v.push(sum % 103, 106);
  let bars = '';
  for (const x of v) { const p = P128[x]; for (let i = 0; i < p.length; i++) bars += (i % 2 ? '0' : '1').repeat(+p[i]); }
  return bars;
}
function barsFor(code) {
  const c = String(code == null ? '' : code).trim();
  if (!c) return '';
  const e = PB.bars ? PB.bars(c) : '';
  if (e) return e;
  return C128_OK.test(c) ? code128(c) : '';
}
// ---------- מחיר ליחידת מידה (כמו lbl-print.js) ----------
const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const fmtP = (n) => { n = r2(+n || 0); return Number.isInteger(n) ? String(n) : n.toFixed(2); };
const UN = { g: ['גרם', 'גר', 'ג', 'g', 'gr', 'gram', 'grams'], kg: ['קג', 'קילו', 'קילוגרם', 'kg'], ml: ['מל', 'ml', 'מיליליטר'], l: ['ליטר', 'ל', 'l', 'lt', 'ltr', 'liter', 'litre'] };
function parsePack(s) {
  const m = String(s == null ? '' : s).trim().match(/^(\d+(?:[.,]\d+)?)\s*(.*)$/);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.'));
  if (!(n > 0)) return null;
  const u = m[2].toLowerCase().replace(/[\s.'"׳״]/g, '');
  if (UN.g.includes(u)) return { g: n }; if (UN.kg.includes(u)) return { g: n * 1000 }; if (UN.ml.includes(u)) return { ml: n }; if (UN.l.includes(u)) return { ml: n * 1000 };
  return null;
}
function unitPrice(price, pack) {
  const p = parsePack(pack), v = +price;
  if (!p || !(v >= 0) || price === null || String(price).trim() === '') return null;
  return p.g ? { per: '100 גרם', v: r2(v * 100 / p.g) } : { per: 'ליטר', v: r2(v * 1000 / p.ml) };
}
// ---------- לוגו וחותמת: פריסה (כמו layBox ב-lbl-print.js) ----------
const BH = 64, BX = 64, BW = 124, M = 14, SH = 'ש"ח';
function layBox(lay, w, h) {
  if (lay === 'top') { const s = (h - BH) / h; return { t: { s, dx: Math.round((w - w * s) / 2), dy: BH }, logo: [w / 2 + 4, 4, w / 2 - 10, BH - 8], stamp: [6, 4, w / 2 - 10, BH - 8], ib: 0 }; }
  if (lay === 'bot') return { t: null, logo: [w - 6 - BW, h - 6 - BX, BW, BX], stamp: [6, h - 6 - BX, BW, BX], ib: 6 + BW + 6 - 14 };
  return null;
}

async function stickerPdf(o) {
  const T = o && o.T, it = (o && o.it) || {};
  if (!T || !Array.isArray(T.els)) throw new Error('lbl-pdf: bad template');
  const D = LT.dims(T.w, T.h), W = D.W, H = D.H;
  const PDFDocument = require('pdfkit');
  const nm = AP.clean(it.name, 80).replace(/\n/g, ' ') || 'שם המוצר';
  const pdf = new PDFDocument({ size: [D.PW, D.PH], margin: 0, autoFirstPage: true, info: { Title: 'מדבקה – ' + nm, Creator: 'large-pami', Producer: 'large-pami' } });
  pdf.registerFont('R', AP.FONT); pdf.registerFont('B', AP.FONT_B);
  const chunks = [];
  const done = new Promise((ok, no) => { pdf.on('data', (c) => chunks.push(c)); pdf.on('end', () => ok(Buffer.concat(chunks))); pdf.on('error', no); });
  pdf.scale(D.PW / W, D.PH / H); // מכאן – יחידות הקנבס (300 DPI), כמו drawT
  const pr = it.price === null || it.price === undefined || it.price === '' || !Number.isFinite(+it.price) ? null : +it.price;
  const code = String(it.code || '').trim(), bars = code ? barsFor(code) : '', pk = AP.clean(it.pack, 30).replace(/\n/g, ' ');
  const b = o.brand && (o.brand.logo || o.brand.stamp) ? o.brand : null;
  const L = b && T.brand !== 'el' ? layBox(b.lay === 'bot' ? 'bot' : 'top', W, H) : null, ib = L ? L.ib : 0;
  // טקסט: y = מרכז אנכי. al: 'right' | 'center' | 'left' (x = הקצה / המרכז). ltr – מספרים
  const fontOf = (bold, size) => pdf.font(bold ? 'B' : 'R').fontSize(Math.max(1, size));
  const runs = (s, bold, size, ltr) => { fontOf(bold, size); return (ltr ? [{ s }] : AP.bidiRuns(s)).map((r) => ({ s: r.s, w: pdf.widthOfString(r.s) })); };
  const width = (s, bold, size, ltr) => runs(s, bold, size, ltr).reduce((t, r) => t + r.w, 0);
  function txt(s, x, y, size, bold, al, ltr, color) {
    const rs = runs(s, bold, size, ltr), tw = rs.reduce((t, r) => t + r.w, 0);
    let x0 = al === 'left' ? x : al === 'right' ? x - tw : x - tw / 2;
    pdf.fillColor(color || '#000');
    for (const r of rs) { pdf.text(r.s, x0, y, { lineBreak: false, baseline: 'middle' }); x0 += r.w; }
    return tw;
  }
  const fit = (s, max, size, min, bold, ltr) => { let f = size; while (f > min && width(s, bold, f, ltr) > max) f -= 2; return f; };
  function wrap2(s, max, size, min, bold) {
    const ws = String(s).split(/\s+/).filter(Boolean);
    for (let f = size; f >= min; f -= 2) {
      const ln = []; let cur = '';
      for (const x of ws) { const tr = cur ? cur + ' ' + x : x; if (!cur || width(tr, bold, f) <= max) cur = tr; else { ln.push(cur); cur = x; } }
      if (cur) ln.push(cur);
      if (ln.length <= 2 && ln.every((l) => width(l, bold, f) <= max)) return { f, ln };
    }
    const h = Math.ceil(ws.length / 2);
    return { f: min, ln: ws.length > 1 ? [ws.slice(0, h).join(' '), ws.slice(h).join(' ')] : [s] };
  }
  function img(buf, [x, y, w, h], al) {
    const bb = AP.logoBuf(buf);
    if (!bb) return;
    try { pdf.image(bb, x, y, { fit: [w, h], align: al === 'r' ? 'right' : al === 'l' ? 'left' : 'center', valign: 'center' }); } catch (e) { /* תמונה פגומה – בלי */ }
  }
  pdf.rect(0, 0, W, H).fill('#fff');
  if (L) { img(b.logo, L.logo, L.t ? 'r' : 'c'); img(b.stamp, L.stamp, L.t ? 'l' : 'c'); }
  pdf.save();
  if (L && L.t) { pdf.translate(L.t.dx, L.t.dy); pdf.scale(L.t.s); }
  const AL = { r: 'right', c: 'center', l: 'left' }, DAL = { name: 'r', text: 'r', exp: 'r', hl: 'l', logo: 'c', stamp: 'c' };
  const cond = (c) => !c || (c === 'bc' ? !!bars : c === '!bc' ? !bars : c === 'pp' ? false : c === '!pp' ? true : c === 'pack' ? !!pk : c === '!pack' ? !pk : true);
  for (const e of T.els) {
    if (!cond(e.if)) continue;
    const al = e.al || DAL[e.t] || 'c', fw = e.fw || (e.t === 'reg' ? 500 : e.t === 'unit' ? 600 : 700), bold = fw >= 600, cy = e.y + e.h / 2, mx = e.w - (e.ib === 1 && ib ? 2 * ib : 0);
    const X = al === 'r' ? e.x + e.w : al === 'l' ? e.x : e.x + e.w / 2;
    const cu = e.cur == null || e.cur === 'sh' ? SH : e.cur === 'ils' ? '₪' : '', sfx = (v) => fmtP(v) + (cu ? ' ' + cu : '');
    const line = (t) => { const f = fit(t, mx, e.fs || 40, e.min || 14, bold); txt(t, X, cy, f, bold, AL[al]); };
    try {
      switch (e.t) {
        case 'name': {
          const fs = e.fs || 40, mn = e.min || 14;
          if (e.fit === 'wrap2') {
            const w2 = wrap2(nm, e.w, fs, mn, bold), lh = w2.f * 1.12, y1 = e.y1 != null ? e.y1 : cy, y2 = e.y2 != null ? e.y2 : cy - lh / 2;
            w2.ln.forEach((l, i) => txt(l, X, w2.ln.length === 1 ? y1 : y2 + i * lh, w2.f, bold, AL[al]));
          } else txt(nm, X, cy, fit(nm, e.w, fs, mn, bold), bold, AL[al]);
          break;
        }
        case 'price': {
          if (pr === null) break; // אין מחיר שמור – לא מדפיסים 0
          if (e.sty === 'line') { line((e.lbl ? e.lbl + ' ' : '') + sfx(pr)); break; }
          // מחיר גדול: המספר (משמאל לימין) ומשמאלו סימן המטבע הקטן
          const ns = fmtP(pr), gp = cu ? 10 : 0;
          let s = e.fs || 96;
          const tw = () => width(ns, true, s, true) + gp + (cu ? width(cu, true, s * 0.38) : 0);
          while (s > 30 && tw() > mx) s -= 4;
          const a = width(ns, true, s, true), tot = tw(), r = al === 'r' ? X : al === 'l' ? X + tot : X + tot / 2;
          txt(ns, r, cy, s, true, 'right', true);
          if (cu) txt(cu, r - a - gp, cy + s * 0.18, s * 0.38, true, 'right');
          break;
        }
        case 'reg': if (pr !== null && cond('pp')) line((e.lbl != null ? e.lbl : 'מחיר רגיל') + ' ' + sfx(pr)); break; // מחיר רגיל – רק עם מחיר מבצע (אין בשרת)
        case 'unit': { const u = pr === null ? null : unitPrice(pr, pk); if (u) line('מחיר ל-' + u.per + ': ' + sfx(u.v)); break; }
        case 'pack': if (pk) line(pk); break;
        case 'text': if (e.txt) line(AP.clean(e.txt, 40)); break;
        case 'bc': {
          let x = e.x, w = e.w;
          if (e.ib === 'nx' && ib) { const a = Math.max(x, M + ib); w = Math.min(x + w, W - M - ib) - a; x = a; }
          const dg = e.dgs === 0 ? 0 : (e.dg || 0);
          if (!bars) { if (code) txt(code, x + w / 2, e.y + e.h / 2, fit(code, w, 30, 14, false, true), false, 'center', true); break; }
          const n = bars.length, mod = Math.max(1, Math.floor(w / (n + 20))), x0 = Math.round(x + (w - n * mod) / 2);
          for (let i = 0; i < n;) { if (bars[i] !== '1') { i++; continue; } let j = i; while (j < n && bars[j] === '1') j++; pdf.rect(x0 + i * mod, e.y, (j - i) * mod, e.h); i = j; }
          pdf.fill('#000');
          if (dg) txt(code, x + w / 2, e.y + e.h + dg * 0.75, fit(code, w, dg, 12, false, true), false, 'center', true);
          break;
        }
        case 'line': { const sw = e.sw || 3; if (e.w >= e.h) pdf.rect(e.x, cy - sw / 2, e.w, sw).fill('#000'); else pdf.rect(e.x + e.w / 2 - sw / 2, e.y, sw, e.h).fill('#000'); break; }
        case 'rect': { const sw = e.sw || 3; pdf.lineWidth(sw).rect(e.x + sw / 2, e.y + sw / 2, e.w - sw, e.h - sw).stroke('#000'); break; }
        case 'box': {
          pdf.rect(e.x, e.y, e.w, e.h).fill('#000');
          if (e.txt) { const t = AP.clean(e.txt, 40), f = fit(t, e.w - 16, e.fs || 40, e.min || 14, bold); txt(t, X, cy + Math.round((e.fs || 40) * 0.035), f, bold, AL[al], false, '#fff'); }
          break;
        }
        case 'logo': case 'stamp': if (b && T.brand === 'el') img(b[e.t], [e.x, e.y, e.w, e.h], al === 'c' ? 'c' : al); break;
        default: break; // hl / exp / multi – אין להם נתון בשרת
      }
    } catch (x) { /* רכיב אחד שנכשל לא מפיל את המדבקה */ }
  }
  pdf.restore();
  pdf.end();
  return done;
}

module.exports = { stickerPdf, barsFor, code128, P128, unitPrice, parsePack, fmtP, layBox };
