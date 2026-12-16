'use strict';
// 2.12.2026 – גיטי כסוכנת כללית, שלב 4: יצירת מסמכים – makeDocument({ kind:'pdf'|'xlsx', title, blocks?, table? }). מוצע רק כשהדגל agent דלוק (namesFor), ונבדק שוב בהפעלה (run).
// ממשק אחיד למודול כלים (כמו sec-agent-data / sec-agent-web): NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor(p), run(name, a, ctx).
//   PDF  – pdfkit הקיים, הגופן העברי של ar-pdf (IBM Plex Sans Hebrew) והסידור מימין לשמאל של ar-pdf (painter / bidiRuns) – כמו רשימת המוצרים.
//   xlsx – קובץ אמיתי שנכתב כאן (lib/sec-agent-xlsx.js, בלי ספרייה חדשה): בלי נוסחאות בכלל, טקסט תמיד כמחרוזת (גרש מוביל ל- = + - @ טאב/מעבר שורה),
//          מספר כמספר רק כשהמודל העביר מספר אמיתי (num) – לא מחרוזת שנראית כמו מספר. גיליון מימין לשמאל.
// כל טקסט מהמודל לא מהימן: סוגים סגורים, תקרות (שורות, עמודות, אורך), ניקוי שם הקובץ.
// מספרים במסמך: כל מספר נבדק ב-verify של sec-tools מול תוצאות הכלים בתור הזה (ctx.results – [{ data, src }], כמו בתשובה). מספר בלי מקור מסומן "(לא אומת)".
//   (secretary.js צריך להעביר ctx.results = results; בלי זה – כל מספר שאינו פטור מסומן "(לא אומת)". ראו דוח שלב 4.)
// שמירה – saveAtt הקיים (sec_att: אותן מכסות, תפוגה 7 ימים, by, attNew/attFiles) עם mime מהרשימה הסגורה. אין כאן שליחה.
const AP = require('./ar-pdf');
const PT = require('./sec-prod-tools');
const XL = require('./sec-agent-xlsx');
const T = require('./tenant');

const KINDS = ['pdf', 'xlsx'];
const BTYPES = ['heading', 'paragraph', 'list', 'table'];
const TITLE_MAX = 80, BLOCKS_MAX = 30, TEXT_MAX = 1500, ITEMS_MAX = 50, ITEM_MAX = 300, COLS_MAX = 12, ROWS_MAX = 1000, CELL_MAX = 200;
const NOTE_MARK = ' (לא אומת)';
const MIME = { pdf: 'application/pdf', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

// eslint-disable-next-line no-control-regex
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g;
// טקסט מהמודל: בלי תווי בקרה ושליטה בכיווניות; מעבר שורה נשמר רק כשמותר (פסקה)
function txt(v, n, nl) {
  if (typeof v !== 'string' && typeof v !== 'number') return { s: '', cut: false };
  let s = String(v).replace(/\r\n?/g, '\n').replace(CTRL, '').replace(/\t/g, ' ');
  s = nl ? s.replace(/[ ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() : s.replace(/\s+/g, ' ').trim();
  return s.length > n ? { s: s.slice(0, n - 1) + '…', cut: true } : { s, cut: false };
}
// שם קובץ: בלי \ / : * ? " < > | ותווי בקרה, בלי נקודות בהתחלה, אורך מוגבל, סיומת נכונה
function fileName(title, kind) {
  const b = String(title || '').replace(CTRL, '').replace(/[\\/:*?"<>|]/g, ' ').replace(/ – /g, ' - ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 60).trim();
  return (b || 'מסמך') + '.' + kind;
}

// ---------- אימות הקלט → מבנה פנימי ----------
// תא: { text } | { num } (או מחרוזת / מספר ישירות). מספר רק כש-typeof === 'number' וסופי
function cellOf(c, st) {
  if (typeof c === 'number') return Number.isFinite(c) && Math.abs(c) < 1e15 ? { t: 'n', v: c } : null;
  if (c && typeof c === 'object' && !Array.isArray(c)) {
    if (typeof c.num === 'number') return cellOf(c.num, st);
    c = c.text;
  }
  const r = txt(c, CELL_MAX, false);
  if (r.cut) st.cut++;
  return r.s ? { t: 's', v: r.s } : null;
}
function tableOf(t, st) {
  if (!t || typeof t !== 'object') return { error: 'bad-table' };
  const head = (Array.isArray(t.head) ? t.head : []).map((h) => txt(h, 60, false).s);
  const rows0 = Array.isArray(t.rows) ? t.rows : [];
  const ncols = Math.max(head.length, ...rows0.map((r) => (Array.isArray(r) ? r.length : 0)), 0);
  if (!ncols) return { error: 'bad-table' };
  if (ncols > COLS_MAX) return { error: 'too-big', why: 'cols' };
  st.rows += rows0.length;
  if (st.rows > ROWS_MAX) return { error: 'too-big', why: 'rows' };
  const rows = rows0.map((r) => (Array.isArray(r) ? r : []).map((c) => cellOf(c, st)));
  st.cols = Math.max(st.cols, ncols);
  return { type: 'table', head, rows, ncols };
}
function parse(a) {
  const st = { rows: 0, cols: 0, cut: 0 };
  const kind = KINDS.includes(a.kind) ? a.kind : '';
  if (!kind) return { error: 'bad-kind' };
  const tt = txt(a.title, TITLE_MAX, false);
  if (!tt.s) return { error: 'bad-title' };
  const raw = Array.isArray(a.blocks) ? a.blocks : [];
  if (raw.length > BLOCKS_MAX) return { error: 'too-big', why: 'blocks' };
  const blocks = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object' || !BTYPES.includes(b.type)) return { error: 'bad-block' };
    if (b.type === 'heading') { const r = txt(b.text, 120, false); if (r.s) blocks.push({ type: 'heading', text: r.s }); }
    else if (b.type === 'paragraph') { const r = txt(b.text, TEXT_MAX, true); if (r.cut) st.cut++; if (r.s) blocks.push({ type: 'paragraph', text: r.s }); }
    else if (b.type === 'list') {
      const it = Array.isArray(b.items) ? b.items : [];
      if (it.length > ITEMS_MAX) return { error: 'too-big', why: 'items' };
      const items = it.map((x) => { const r = txt(x, ITEM_MAX, false); if (r.cut) st.cut++; return r.s; }).filter(Boolean);
      if (items.length) blocks.push({ type: 'list', items });
    } else { const t = tableOf(b, st); if (t.error) return t; blocks.push(t); }
  }
  if (a.table !== undefined && a.table !== null) { const t = tableOf(a.table, st); if (t.error) return t; blocks.push(t); }
  if (!blocks.length) return { error: 'empty' };
  return { kind, title: tt.s, blocks, st };
}

// ---------- בדיקת מספרים (verify של sec-tools, מול תוצאות הכלים בתור) ----------
function checker(ctx) {
  const ST = require('./sec-tools'); // בזמן ריצה: sec-tools טוען את המודול הזה (sec-agent-tools), ולכן לא בראש הקובץ
  const pool = Array.isArray(ctx.results) ? ctx.results.filter((r) => r && r.data && r.src) : [];
  let bad = 0;
  const one = (s) => { const v = ST.verify(s, pool, ctx.userText || ''); if (v.unverified.length) { bad += v.unverified.length; return true; } return false; };
  return {
    text: (s) => (s && one(s) ? s + NOTE_MARK : s),
    cell: (c) => {
      if (!c) return c;
      if (c.t === 'n') return one(String(c.v)) ? { t: 's', v: String(c.v) + NOTE_MARK } : c; // מספר בלי מקור – כטקסט עם הסימון
      return one(c.v) ? { t: 's', v: c.v + NOTE_MARK } : c;
    },
    get bad() { return bad; },
  };
}
function marked(doc, ctx) {
  const ck = checker(ctx);
  const title = ck.text(doc.title);
  const blocks = doc.blocks.map((b) => {
    if (b.type === 'heading' || b.type === 'paragraph') return Object.assign({}, b, { text: ck.text(b.text) });
    if (b.type === 'list') return Object.assign({}, b, { items: b.items.map(ck.text) });
    return Object.assign({}, b, { head: b.head.map(ck.text), rows: b.rows.map((r) => r.map(ck.cell)) });
  });
  return { title, blocks, bad: ck.bad };
}

// ---------- PDF ----------
const fmtNum = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const atTxt = (ms) => new Date(ms).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem', day: '2-digit', month: '2-digit', year: 'numeric' }).replace(/\./g, '/');
async function pdfOf(d, now) {
  const PDFDocument = require('pdfkit');
  const pdf = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, autoFirstPage: true, info: { Title: AP.clean(d.title, 80), Creator: 'large-pami', Producer: 'large-pami' } });
  pdf.registerFont('R', AP.FONT); pdf.registerFont('B', AP.FONT_B);
  const chunks = [];
  const done = new Promise((ok, no) => { pdf.on('data', (c) => chunks.push(c)); pdf.on('end', () => ok(Buffer.concat(chunks))); pdf.on('error', no); });
  const P = AP.painter(pdf), PG = AP.PAGE, COL = AP.COL;
  const L = PG.m, R = PG.w - PG.m, W = R - L, BOTTOM = PG.h - PG.m - 24;
  let y = PG.m;
  const room = (h) => { if (y + h > BOTTOM) { pdf.addPage(); y = PG.m; return true; } return false; };
  const lines = (s, size, b, w) => P.wrap(s, w || W, b, size).length ? P.wrap(s, w || W, b, size) : [''];
  for (const ln of lines(d.title, 18, true)) { room(26); P.text(ln, { b: true, size: 18, color: COL.gold, x: L, w: W, y, max: 200 }); y += 26; }
  P.text('נוצר ב-' + atTxt(now), { size: 10, color: COL.mute, x: L, w: W, y }); y += 18;
  pdf.moveTo(L, y).lineTo(R, y).lineWidth(1).strokeColor(COL.gold).stroke(); y += 12;
  for (const b of d.blocks) {
    if (b.type === 'heading') { room(30); y += 4; for (const ln of lines(b.text, 13, true)) { room(20); P.text(ln, { b: true, size: 13, x: L, w: W, y, max: 200 }); y += 20; } y += 2; continue; }
    if (b.type === 'paragraph') { for (const ln of P.wrap(b.text, W, false, 10)) { room(15); if (ln) P.text(ln, { size: 10, x: L, w: W, y, max: 400 }); y += 15; } y += 6; continue; }
    if (b.type === 'list') { for (const it of b.items) { const ls = P.wrap(it, W - 14, false, 10); ls.forEach((ln, i) => { room(15); if (!i) P.text('•', { size: 10, x: R - 10, w: 10, y }); P.text(ln, { size: 10, x: L, w: W - 14, y, max: 400 }); y += 15; }); } y += 6; continue; }
    // טבלה: עמודות מימין לשמאל, רוחב שווה; מספר – משמאל לימין (ltr), טקסט – עד 3 שורות
    const n = b.ncols, cw = W / n, size = n <= 6 ? 9 : 7, lh = size + 3;
    const head = () => { if (!b.head.some(Boolean)) return; pdf.rect(L, y, W, lh * 2 + 4).fill(COL.head); for (let i = 0; i < n; i++) { const x = R - (i + 1) * cw; P.wrap(b.head[i] || '', cw - 6, true, size, 2).forEach((ln, k) => P.text(ln, { b: true, size, x: x + 3, w: cw - 6, y: y + 2 + k * lh, max: 200 })); } y += lh * 2 + 6; };
    room(lh * 4); head();
    for (const r of b.rows) {
      const cells = Array.from({ length: n }, (_, i) => r[i] || null);
      const wr = cells.map((c) => (c && c.t === 's' ? P.wrap(c.v, cw - 6, false, size, 3) : ['']));
      const h = Math.max(1, ...wr.map((x) => x.length)) * lh + 4;
      if (room(h)) head();
      cells.forEach((c, i) => {
        const x = R - (i + 1) * cw;
        if (c && c.t === 'n') P.ltr(fmtNum(c.v), { size, x: x + 3, w: cw - 6, y: y + 2, align: 'center' });
        else wr[i].forEach((ln, k) => { if (ln) P.text(ln, { size, x: x + 3, w: cw - 6, y: y + 2 + k * lh, max: 400 }); });
      });
      y += h;
      pdf.moveTo(L, y - 1).lineTo(R, y - 1).lineWidth(0.5).strokeColor(COL.line).stroke();
    }
    y += 10;
  }
  const range = pdf.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) { pdf.switchToPage(i); P.text('עמוד ' + (i + 1) + ' מתוך ' + range.count, { size: 8, color: COL.mute, x: L, w: W, y: PG.h - PG.m + 4, align: 'center' }); }
  pdf.end();
  return done;
}

// ---------- xlsx ----------
function xlsxOf(d, now) {
  const rows = [], bold = new Set(), widths = [];
  const width = (i, s) => { const w = Math.min(50, Math.max(8, String(s).split('\n').reduce((m, x) => Math.max(m, x.length), 0) + 2)); if (!(widths[i] >= w)) widths[i] = w; };
  const push = (r, b) => { if (b) bold.add(rows.length); rows.push(r); };
  push([{ t: 's', v: d.title }], true);
  push([{ t: 's', v: 'נוצר ב-' + atTxt(now) }]);
  push([]);
  for (const b of d.blocks) {
    if (b.type === 'heading') { push([{ t: 's', v: b.text }], true); continue; }
    if (b.type === 'paragraph') { push([{ t: 's', v: b.text }]); continue; }
    if (b.type === 'list') { for (const it of b.items) push([{ t: 's', v: '• ' + it }]); push([]); continue; }
    if (b.head.some(Boolean)) { push(b.head.map((h) => (h ? { t: 's', v: h } : null)), true); b.head.forEach((h, i) => width(i, h)); }
    for (const r of b.rows) { push(r); r.forEach((c, i) => { if (c) width(i, c.t === 'n' ? fmtNum(c.v) : c.v); }); }
    push([]);
  }
  for (let i = 0; i < widths.length; i++) if (!(widths[i] > 0)) widths[i] = 10;
  if (!widths.length) widths.push(60);
  return XL.build({ sheet: d.title, rows, bold, widths });
}

// ---------- הצהרה ----------
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const CELL = S({ text: { type: 'string', description: 'טקסט (שם, תאריך, תיאור)' }, num: { type: 'number', description: 'מספר אמיתי (סכום, כמות). זיכוי / סכום שלילי – מספר שלילי' } });
const TABLE_P = { head: { type: 'array', items: { type: 'string' }, description: 'כותרות העמודות (עד ' + COLS_MAX + ')' }, rows: { type: 'array', items: { type: 'array', items: CELL }, description: 'שורות; כל תא – { text } או { num }. עד ' + ROWS_MAX + ' שורות בכל המסמך' } };
const DECL = {
  makeDocument: { description: 'הכנת מסמך להורדה ולשיתוף: PDF (מסמך, דוח, מכתב) או Excel – xlsx (טבלה). התוכן – רק מה שנאסף בכלים בתור הזה (queryData, calc, getOrders וכו\'); מספר שלא חזר מכלי מסומן במסמך "(לא אומת)". '
    + 'הקובץ מוצג לבעל העסק בשיחה (כפתור "הצגה" – פתיחה ושיתוף; ב-PDF גם הדפסה). לא שולח כלום.',
  parameters: S({
    kind: { type: 'string', enum: KINDS.slice(), description: 'pdf או xlsx (Excel)' },
    title: { type: 'string', description: 'כותרת קצרה (עד ' + TITLE_MAX + ' תווים) – גם שם הקובץ' },
    blocks: { type: 'array', description: 'תוכן המסמך לפי הסדר (עד ' + BLOCKS_MAX + '): heading = כותרת משנה (text), paragraph = פסקה (text), list = רשימה (items), table = טבלה (head, rows)', items: S(Object.assign({ type: { type: 'string', enum: BTYPES.slice() }, text: { type: 'string' }, items: { type: 'array', items: { type: 'string' } } }, TABLE_P), ['type']) },
    table: Object.assign(S(TABLE_P), { description: 'טבלה אחת (קיצור – במקום blocks, למשל ל-Excel)' }),
  }, ['kind', 'title']) },
};
const NAMES = Object.keys(DECL);
const SCREEN = { makeDocument: '' };
const LABEL = { makeDocument: (a) => (a && a.kind === 'xlsx' ? 'קובץ Excel' : 'מסמך PDF') + (a && typeof a.title === 'string' && txt(a.title, 40, false).s ? ': ' + txt(a.title, 40, false).s : '') };
const WHERE = { makeDocument: 'קובץ מתוצאות הכלים' };
const PROMPT = 'מסמכים (makeDocument): כשמבקשים קובץ, דוח, טבלה או מסמך (PDF או Excel) – קודם אספי את הנתונים בכלים (queryData, calc וכלים אחרים), ואז makeDocument. לרשימה מלאה – queryData עם limit: 200; אם יש יותר רשומות מזה – קובץ לכל תקופה, ואמרי זאת. '
  + 'במסמך – רק מספרים שחזרו מהכלים (מספר אחר יסומן "(לא אומת)"). בטבלה: סכום או כמות – num (זיכוי – מספר שלילי), כל השאר – text. אחרי שהקובץ נוצר – אל תכתבי "שלחתי".';

// מוצע רק כשהדגל דלוק, ולמנהל בלי הגבלת סניפים (כמו קובצי המוצרים – sec-prod-tools)
function namesFor(p) { return p && p.agent === true && p.brLimited !== true ? NAMES.slice() : []; }

const WHY = { cols: 'יותר מדי עמודות (עד ' + COLS_MAX + ')', rows: 'יותר מדי שורות (עד ' + ROWS_MAX + ' בכל המסמך)', blocks: 'יותר מדי חלקים (עד ' + BLOCKS_MAX + ')', items: 'יותר מדי פריטים ברשימה (עד ' + ITEMS_MAX + ')' };
const ERR = {
  'bad-kind': 'סוג לא מוכר – רק pdf או xlsx.', 'bad-title': 'חסרה כותרת.', 'bad-block': 'חלק במסמך לא תקין (רק heading, paragraph, list, table).', 'bad-table': 'טבלה ריקה או לא תקינה.', empty: 'אין תוכן למסמך.',
};
async function makeDocument(a, ctx) {
  const d = parse(a);
  if (d.error === 'too-big') return { error: 'too-big', note: 'המסמך גדול מדי: ' + WHY[d.why] + '. לא נוצר קובץ. הציעי לבעל העסק לצמצם (תקופה קצרה יותר, פחות עמודות או סיכום לפי קבוצות).' };
  if (d.error) return { error: d.error, note: ERR[d.error] + ' לא נוצר קובץ.' };
  const now = ctx.now || Date.now();
  const m = marked(d, ctx);
  const buf = d.kind === 'pdf' ? await pdfOf(m, now) : xlsxOf(m, now);
  if (buf.length > PT.ATT_BYTES) return { error: 'too-big', note: 'המסמך גדול מדי (מעל ' + Math.round(PT.ATT_BYTES / 1024) + 'KB). לא נוצר קובץ. הציעי לבעל העסק לצמצם (תקופה קצרה יותר, פחות שורות או עמודות).' };
  const fn = fileName(d.title, d.kind);
  const s = await PT.saveAtt(T.tdb(), ctx, { buf, fn, n: d.title, k: 'doc', mime: MIME[d.kind], src: { kind: d.kind, rows: d.st.rows, cols: d.st.cols, unv: m.bad } }, now);
  if (s.error) return s.error === 'too-big' ? { error: 'too-big', note: 'המסמך גדול מדי. לא נוצר קובץ. הציעי לבעל העסק לצמצם.' } : s;
  const pdf = d.kind === 'pdf';
  return { file: { id: s.id, name: fn }, kind: d.kind, rows: d.st.rows, unverified: m.bad, cut: d.st.cut,
    note: 'הקובץ מוכן ולא נשלח, ומוצג מתחת לתשובה עם כפתור "הצגה" (' + (pdf ? 'פתיחה, שיתוף והדפסה' : 'פתיחה ושיתוף') + ').'
      + (ctx.mailOn === true ? (pdf ? ' כדי לשלוח במייל – proposeNewEmail עם attach: ["' + s.id + '"].' : ' קובץ Excel אי אפשר לצרף למייל כרגע – רק PDF.') : '')
      + (m.bad ? ' ' + m.bad + ' מספרים במסמך לא נמצאו בתוצאות הכלים וסומנו "(לא אומת)" – אמרי זאת לבעל העסק.' : '')
      + (d.st.cut ? ' טקסט ארוך מדי בחלק מהתאים קוצר (…).' : '') + ' אל תכתבי "שלחתי".', _at: now };
}

// הגנה כפולה: בלי הדגל, בלי משתמש או במנהל עם הגבלת סניפים – לא רץ גם אם המודל ביקש
async function run(name, a, ctx) {
  if (!ctx || ctx.agent !== true || !ctx.uid || ctx.brLimited === true || name !== 'makeDocument') return { error: 'not-available', note: 'הכלי לא זמין' };
  return makeDocument(a && typeof a === 'object' ? a : {}, ctx);
}

module.exports = { NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor, run, parse, fileName, pdfOf, xlsxOf, MIME, KINDS, TITLE_MAX, BLOCKS_MAX, COLS_MAX, ROWS_MAX, CELL_MAX, NOTE_MARK };
