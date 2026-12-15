/* POS:M2 – קופה גל 2, ש2: בניית הקבלה (17.11.2026). פונקציות טהורות – בלי DOM ובלי רשת, כדי שאפשר יהיה לבדוק בשרת (node) ולהדפיס בכל מתאם.
   PosReceipt.build(data, opt) → { width, cols, rows:[…], text, html }
     data = התשובה של posDoc({op:'get'}): { sale, pays, docs, hdr }. sale.rnd (8.12.2026) – הפרש עיגול מזומן: שורת "עיגול" והסה"כ המעוגל.
     opt  = { fmt:'80'|'58'|'a4' (rcptWidth / rcptBizFmt), gift?:true (קבלת מתנה – בלי אף מחיר), copy?:true (הדפסה חוזרת),
              cashNo? (מספר הקופאי), cfg?:{ rcptCashier, rcptQr, rcptBarcode, rcptFooter, reprintMark, docShowSaleId } }
     rows – שורות מופשטות שמתאם ההדפסה (ש7, Devices.print) הופך לתמונה: { t:'c'|'b'|'lr'|'lrb'|'r4'|'img'|'hr'|'qr'|'bc'|'sp', a?, b? }.
     15.12.2026: img = לוגו (data URL), r4 = שורת טבלה [שם, כמות, מחיר, סה"כ] (b:'h' = כותרת), lrb = ימין-שמאל מודגש. hdr.lines / cfg.rcptFooter – כמה שורות (\n).
   כללים (אפיון ב מ3–מ14): מע"מ תמיד בנפרד; הנחה – גם בשורה נפרדת וגם במחיר; מספר קופאי בלבד; בלי מספר מכירה פנימי (רק מספר המסמך);
   ברקוד ו-QR של מספר המסמך; קבלת מתנה – הדפסה נוספת של אותו מסמך, בלי מחירים; הערה חופשית מודפסת. סכומים באגורות. */
(function (root) {
'use strict';
const DOC_N = { ir: 'חשבונית מס קבלה', inv: 'חשבונית מס', rc: 'קבלה', cr: 'חשבונית זיכוי' };
const PAY_N = { cash: 'מזומן', card: 'אשראי', check: 'צ\'ק', transfer: 'העברה בנקאית', bit: 'ביט', paybox: 'פייבוקס', gift: 'כרטיס מתנה', voucher: 'פתק זיכוי', extGift: 'כרטיס מתנה חיצוני', link: 'תשלום בקישור' };
const sh = (ag) => { const n = Math.round(Number(ag) || 0); const s = n < 0 ? '-' : ''; const a = Math.abs(n); return s + Math.floor(a / 100).toLocaleString('en-US') + '.' + String(a % 100).padStart(2, '0'); };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const qtyTxt = (q) => (Number.isInteger(q) ? String(q) : String(Math.round(q * 1000) / 1000));
const dt = (t) => { const d = new Date(t); const f = (o) => d.toLocaleString('he-IL', Object.assign({ timeZone: 'Asia/Jerusalem' }, o)); return f({ day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + f({ hour: '2-digit', minute: '2-digit', hour12: false }); };

function build(data, opt) {
  opt = opt || {};
  const cfg = opt.cfg || {};
  const s = (data && data.sale) || {}, hdr = (data && data.hdr) || {}, docs = (data && data.docs) || [], pays = (data && data.pays) || [];
  const fmt = opt.fmt === 'a4' ? 'a4' : opt.fmt === '58' || opt.fmt === 58 ? '58' : '80';
  const cols = fmt === '58' ? 32 : fmt === 'a4' ? 90 : 48;
  const gift = opt.gift === true;
  const rows = [];
  const add = (t, a, b) => rows.push(b === undefined ? { t, a } : { t, a, b });
  const lines = (x) => String(x || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 15);
  // ---- ראש (15.12.2026, החלטת בעל העסק: כמו קבלה של קופה רגילה) – לוגו, שורות פרטי העסק (rcptHdr), תאריך ושעה, לקוח ----
  if (hdr.logo && /^data:image\/png;base64,/.test(String(hdr.logo))) add('img', hdr.logo);
  else if (hdr.name) add('b', hdr.name);
  if (hdr.logo && hdr.name && hdr.showName) add('b', hdr.name);
  if (hdr.brand && hdr.brand !== hdr.name) add('c', hdr.brand);
  if (hdr.brName) add('c', hdr.brName);
  if (hdr.addr) add('c', hdr.addr);
  if (hdr.phone) add('c', 'טלפון: ' + hdr.phone);
  if (hdr.bn) add('c', 'ע.מ: ' + hdr.bn);
  for (const l of lines(hdr.lines)) add('c', l);
  if (hdr.rcptHdr) add('c', hdr.rcptHdr);
  add('c', dt(s.soldAt || s.at) + (opt.devNo ? ' קופה: ' + opt.devNo : ''));
  const main = docs[0];
  const cs = main && main.custSnap;
  if (cs && cs.name) { add('lr', 'לקוח', cs.name); if (cs.bn) add('lr', 'ע.מ', cs.bn); if (cs.addr) add('lr', 'כתובת', cs.addr); }
  else if (s.custName && !s.cust) add('lr', 'לכבוד', String(s.custName).slice(0, 80)); // 8.12.2026: שם לחשבונית בלי כרטיס לקוח
  else if (!gift) add('c', 'שם לקוח: לקוח כללי');
  if (main && main.alloc) add('lr', 'מספר הקצאה', main.alloc);
  add('hr');
  // ---- שם המסמך: "מקור" בהדפסה הראשונה, "העתק" בהדפסה חוזרת ----
  if (gift) add('b', 'קבלת מתנה');
  const mark = gift ? '' : opt.copy ? ' העתק' : ' מקור';
  for (const d of docs) add('b', (DOC_N[d.t] || d.t) + ' ' + d.no + (d.ser === 'D' ? ' (טיוטה)' : '') + mark);
  if (!docs.length) add('b', 'ממתין למסמך');
  if (cfg.docShowSaleId === true && s.id) add('c', 'מכירה ' + s.id);
  add('hr');
  // ---- שורות: טבלה שם | כמות | מחיר | סה"כ (קבלת מתנה – שם וכמות בלבד) ----
  let units = 0;
  if (!gift) add('r4', ['שם', 'כמות', 'מחיר', 'סה"כ'], 'h');
  for (const l of s.lines || []) {
    units += Number(l.qty) || 0;
    if (gift) { add('lr', l.n, '× ' + qtyTxt(l.qty)); continue; }
    add('r4', [l.n, qtyTxt(l.qty), sh(l.unit), sh(Math.round(l.unit * l.qty))]);
    if (l.disc > 0) add('lr', '  הנחה' + (l.promo ? ' (מבצע)' : l.cpn ? ' (קופון)' : ''), '-' + sh(l.disc));
  }
  add('hr');
  add('lr', 'פריטים', qtyTxt(Math.round(units * 1000) / 1000));
  if (!gift) {
    const md = s.manDisc && s.manDisc.amt;
    if (md > 0) add('lr', 'הנחה על החשבון', '-' + sh(md));
    // 8.12.2026 עיגול מזומן (החלטת בעל העסק): שורת "עיגול" שהיא חלק מהסה"כ; לפני מע"מ ומע"מ – מהסכום המעוגל (כמו המסמך בשרת, pos-doc issueSale)
    const rd = Number.isInteger(s.rnd) && s.rnd !== 0 ? s.rnd : 0;
    let net = s.net, vat = s.vat, tot = s.gross;
    if (rd) {
      tot = s.gross + rd;
      const PC = root.PosCalc || (typeof require === 'function' ? require('./pos-calc.js') : null);
      if (PC) { const v = PC.vatIn(tot, s.rate != null ? s.rate : undefined); net = v.net; vat = v.vat; } else { net = s.net + rd; }
      add('lr', 'עיגול', (rd > 0 ? '+' : '') + sh(rd));
    }
    add('sp');
    add('lr', 'חייב במע"מ ' + (s.rate != null ? s.rate : '') + '%', sh(net) + ' ש"ח');
    add('lr', 'מע"מ', sh(vat) + ' ש"ח');
    add('sp');
    add('lrb', 'לתשלום', sh(tot) + ' ש"ח');
    add('hr');
    for (const p of pays) {
      // אשראי: בלוק פרטים כמו בקופה רגילה. מהכרטיס – לעולם רק 4 ספרות אחרונות; brand בלי רצף של 5 ספרות ומעלה
      const term = p.m === 'card' && p.src === 'term';
      const l4 = p.m === 'card' && p.last4 ? String(p.last4).replace(/[^0-9]/g, '').slice(-4) : '';
      if (p.m === 'card') {
        add('lr', 'אשראי', sh(p.amt));
        const br = term && p.brand ? String(p.brand).replace(/[0-9]{5,}/g, '').replace(/\s+/g, ' ').trim().slice(0, 20) : '';
        if (br) add('lr', 'שם כרטיס', br);
        if (l4) add('lr', 'מספר כרטיס', l4);
        if (p.inst > 1) add('lr', 'תשלומים', String(p.inst));
        if (term && p.appr) add('lr', 'מספר אישור', String(p.appr).replace(/[^A-Za-z0-9-]/g, '').slice(0, 20));
        continue;
      }
      let x = PAY_N[p.m] || p.m;
      if (p.m === 'check' && p.chk) x += ' ' + p.chk.no + (p.due ? ' לפירעון ' + p.due : '');
      if (p.ref) x += ' אסמ\' ' + p.ref;
      add('lr', x, sh(p.amt));
    }
    if (s.chg > 0) add('lr', 'עודף', sh(s.chg));
    if (s.debt > 0) add('lr', 'יתרה בהקפה', sh(s.debt));
  }
  if (s.note) { add('sp'); add('c', s.note); }
  // ---- תחתית: ברקוד / QR, שורות חופשיות (rcptFooter – שורה לכל משפט), שם הקופאי ----
  if (main && cfg.rcptBarcode !== false) add('bc', main.id);
  if (main && cfg.rcptQr !== false) add('qr', main.id); // הקישור להורדה – גל 3 (posDocPdf); עד אז מזהה המסמך
  const foot = lines(cfg.rcptFooter);
  if (foot.length) { add('sp'); for (const l of foot) add('c', l); }
  if (cfg.rcptCashier !== 'none' && cfg.rcptCashier !== 'off') {
    const who = cfg.rcptCashier === 'name' && opt.cashName ? String(opt.cashName).slice(0, 40) : opt.cashNo != null ? 'קופאי ' + opt.cashNo : '';
    if (who) { add('sp'); add('lr', 'שם קופאי', who); }
  }
  return { width: fmt === 'a4' ? 210 : Number(fmt), cols, rows, text: toText(rows, cols), html: toHtml(rows, fmt) };
}
// טקסט (תצוגה מקדימה / מדפסת טקסט): שורת lr – ימין ושמאל באותה שורה
function toText(rows, cols) {
  const pad = (a, b) => { a = String(a || ''); b = String(b || ''); const n = Math.max(1, cols - a.length - b.length); return (a + ' '.repeat(n) + b).slice(0, Math.max(cols, a.length + b.length + 1)); };
  const ctr = (a) => { a = String(a || ''); const n = Math.max(0, Math.floor((cols - a.length) / 2)); return ' '.repeat(n) + a; };
  const r4 = (a) => { const w = [Math.max(6, cols - 24), 6, 9, 9]; return a.map((x, i) => { x = String(x == null ? '' : x).slice(0, w[i] - 1); return i ? x.padStart(w[i]) : x.padEnd(w[i]); }).join(''); };
  return rows.map((r) => (r.t === 'hr' ? '-'.repeat(cols) : r.t === 'sp' ? '' : r.t === 'img' ? ctr('[לוגו]') : r.t === 'r4' ? r4(r.a || []) : r.t === 'lr' || r.t === 'lrb' ? pad(r.a, r.b) : r.t === 'qr' ? ctr('[QR ' + r.a + ']') : r.t === 'bc' ? ctr('|| ' + r.a + ' ||') : ctr(r.a))).join('\n');
}
function toHtml(rows, fmt) {
  const w = fmt === 'a4' ? '190mm' : fmt === '58' ? '54mm' : '76mm';
  const body = rows.map((r) => {
    if (r.t === 'hr') return '<hr>';
    if (r.t === 'sp') return '<div style="height:6px"></div>';
    if (r.t === 'lr' || r.t === 'lrb') return `<div class="lr${r.t === 'lrb' ? ' b' : ''}"><span>${esc(r.a)}</span><span dir="ltr">${esc(r.b)}</span></div>`;
    if (r.t === 'img') return /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(String(r.a)) ? `<div class="c"><img src="${esc(r.a)}" alt="" style="max-width:60%;max-height:30mm"></div>` : '';
    if (r.t === 'r4') return `<div class="r4${r.b === 'h' ? ' b' : ''}">${(r.a || []).map((x, i) => `<span${i ? ' dir="ltr"' : ''}>${esc(x)}</span>`).join('')}</div>`;
    if (r.t === 'qr') return `<div class="c qr" data-qr="${esc(r.a)}">[QR]</div>`;
    if (r.t === 'bc') return `<div class="c bc" data-bc="${esc(r.a)}" dir="ltr">${esc(r.a)}</div>`;
    return `<div class="${r.t === 'b' ? 'c b' : 'c'}">${esc(r.a)}</div>`;
  }).join('');
  return `<div class="rcpt" dir="rtl" style="width:${w};font-family:monospace;font-size:${fmt === 'a4' ? '12pt' : '10pt'}"><style>.rcpt .lr{display:flex;justify-content:space-between;gap:8px}.rcpt .r4{display:grid;grid-template-columns:1fr 3em 5em 5em;gap:4px}.rcpt .r4 span+span{text-align:left}.rcpt .c{text-align:center}.rcpt .b{font-weight:700}.rcpt hr{border:0;border-top:1px dashed currentColor}</style>${body}</div>`;
}
const api = { build, toText, toHtml, sh, DOC_N, PAY_N };
if (typeof module === 'object' && module.exports) module.exports = api; else root.PosReceipt = api;
})(typeof self !== 'undefined' ? self : this);
