'use strict';
// גיטי כסוכנת כללית – שלב 4 (2.12.2026): makeDocument (PDF / xlsx) – בדיקות יחידה בלי אמולטור.
// Firestore מדומה בזיכרון; T.tdb / T.scope מוחלפים בזמן הבדיקה. ה-xlsx נבדק על הקובץ שנשמר בפועל: פענוח עם xlsx.full.min.js שבמאגר
// (caspit-extension/src/lib) וחיפוש <f בקובצי ה-XML שבתוך ה-zip. ה-PDF נבדק במבנה (%PDF-, %%EOF) ובטעינה עם pdf-lib.
process.env.FUNCTIONS_EMULATOR = 'true';
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const T = require('../functions/lib/tenant');
const DOC = require('../functions/lib/sec-agent-doc');
const XL = require('../functions/lib/sec-agent-xlsx');
const PT = require('../functions/lib/sec-prod-tools');
const ST = require('../functions/lib/sec-tools');
const AGM = require('../functions/lib/sec-agent-tools');
const XLSX = require('../../caspit-extension/src/lib/xlsx.full.min.js');

// ---------- Firestore מדומה ----------
function fakeDb(data) {
  const D = new Map(Object.entries(data || {}));
  const snap = (p) => { const v = D.get(p); return { id: p.split('/').pop(), exists: v !== undefined, get: (k) => (v ? v[k] : undefined), data: () => v }; };
  const docRef = (p) => ({ path: p, id: p.split('/').pop(), get: async () => snap(p), set: async (v, o) => { D.set(p, o && o.merge ? Object.assign({}, D.get(p) || {}, v) : v); } });
  const deepMerge = (a, b) => { const o = Object.assign({}, a); for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v) && a[k] && typeof a[k] === 'object' ? deepMerge(a[k], v) : v; return o; };
  return {
    D,
    doc: docRef,
    collection: (c) => ({ doc: (id) => docRef(c + '/' + (id || 'auto' + Math.random().toString(16).slice(2))) }),
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.path), set: (r, v, o) => { D.set(r.path, o && o.merge ? deepMerge(D.get(r.path) || {}, v) : v); } }),
  };
}
let db, saved;
before(() => { saved = { tdb: T.tdb, scope: T.scope }; T.scope = () => ({ bizId: 'bz', prefix: 'b/bz/' }); T.tdb = () => db; });
after(() => { T.tdb = saved.tdb; T.scope = saved.scope; });
beforeEach(() => { db = fakeDb({}); });

const NOW = Date.parse('2026-12-02T10:00:00Z');
const ctxOf = (o) => Object.assign({ agent: true, uid: 'u1', now: NOW, userText: '', results: [], attNew: [], attFiles: [] }, o || {});
const atts = () => [...db.D.keys()].filter((k) => k.startsWith('sec_att/')).map((k) => db.D.get(k));
const XMIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// קורא zip פשוט (local headers) → { name: Buffer }
function unzip(buf) {
  const out = {}, order = [];
  let p = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const method = buf.readUInt16LE(p + 8), csize = buf.readUInt32LE(p + 18), nlen = buf.readUInt16LE(p + 26), xlen = buf.readUInt16LE(p + 28);
    const name = buf.slice(p + 30, p + 30 + nlen).toString('utf8'), data = buf.slice(p + 30 + nlen + xlen, p + 30 + nlen + xlen + csize);
    const raw = method === 8 ? zlib.inflateRawSync(data) : data;
    assert.equal(XL.crc32(raw), buf.readUInt32LE(p + 14), 'CRC ' + name);
    out[name] = raw; order.push(name);
    p += 30 + nlen + xlen + csize;
  }
  return { files: out, order };
}

const INJ = ['=1+1', '+1', '-1', '@SUM(A1)', '\t=1', '=HYPERLINK("http://x")', '\r=1', '\n=2', '\u0001=3', '-2+3'];

describe('דגל כבוי = כמו main', () => {
  it('namesFor: בלי agent – []; דלוק – makeDocument; מנהל עם הגבלת סניפים – []', () => {
    for (const p of [{}, { agent: false }, { agent: 'true' }, undefined, null]) assert.deepEqual(DOC.namesFor(p), []);
    assert.deepEqual(DOC.namesFor({ agent: true }), ['makeDocument']);
    assert.deepEqual(DOC.namesFor({ agent: true, brLimited: true }), []);
  });
  it('run: בלי הדגל / בלי משתמש / הגבלת סניפים – לא רץ ולא נשמר כלום', async () => {
    const a = { kind: 'pdf', title: 'x', blocks: [{ type: 'paragraph', text: 'שלום' }] };
    for (const c of [ctxOf({ agent: false }), ctxOf({ agent: undefined }), ctxOf({ uid: '' }), ctxOf({ brLimited: true })]) assert.equal((await DOC.run('makeDocument', a, c)).error, 'not-available');
    assert.equal((await DOC.run('other', a, ctxOf())).error, 'not-available');
    assert.equal(atts().length, 0);
  });
  it('sec-tools: כבוי – רשימת הכלים, ההצהרות וההנחיה זהות לבלי agent ובלי makeDocument; דלוק – מוצע לפני refuseOffTopic, PROMPT בהנחיה', () => {
    for (const o of [{}, { pay: true, emp: true, sens: true, notes: true, pend: true, mail: true }, { brLimited: true }]) {
      const a = ST.toolsFor('app', o), b = ST.toolsFor('app', Object.assign({ agent: false }, o));
      assert.deepEqual([...a], [...b]); assert.ok(!a.includes('makeDocument'));
      assert.deepEqual(ST.declsOf(a), ST.declsOf(b));
      assert.deepEqual(ST.declsOf(a), a.map((n) => Object.assign({ name: n }, ST.DECL[n])));
    }
    const P = { name: 'גיטי', addr: 'f', today: '2026-12-02', q: 'x', pol: ST.policyOf('x'), mr: [] };
    assert.equal(ST.systemPrompt(P), ST.systemPrompt(Object.assign({ agent: false }, P)));
    assert.ok(!ST.systemPrompt(P).includes(DOC.PROMPT));
    assert.ok(ST.systemPrompt(Object.assign({ agent: true }, P)).includes(DOC.PROMPT));
    const L = ST.toolsFor('app', { agent: true, feat: {} });
    assert.ok(L.includes('makeDocument') && L.indexOf('makeDocument') < L.indexOf('refuseOffTopic'));
    assert.deepEqual(L.slice(-6), ['queryData', 'calc', 'webSearch', 'readPage', 'sendWebFile', 'refuseOffTopic'] /* 8.12.2026: sendWebFile (sec-agent-grpfile) אחרון */, 'הסדר של data/web בסוף לא זז');
    assert.ok(!ST.toolsFor('app', { agent: true, brLimited: true, feat: {} }).includes('makeDocument'));
    assert.ok(AGM.includes(DOC));
    assert.match(ST.sourceOf('makeDocument', { kind: 'xlsx', title: 'הזמנות' }, { now: 5 }).l, /^קובץ Excel: הזמנות · קובץ מתוצאות הכלים$/);
  });
  it('ממשק אחיד: DECL / SCREEN / LABEL / WHERE, ו-kind מרשימה סגורה', () => {
    for (const n of DOC.NAMES) { assert.ok(DOC.DECL[n].description && DOC.DECL[n].parameters); assert.equal(typeof DOC.SCREEN[n], 'string'); assert.equal(typeof DOC.LABEL[n]({}), 'string'); assert.ok(DOC.WHERE[n]); }
    assert.deepEqual(DOC.DECL.makeDocument.parameters.properties.kind.enum, ['pdf', 'xlsx']);
    assert.ok(!/eval|Function\(|\.f\s*=|<f[ >]/.test(fs.readFileSync(path.join(__dirname, '../functions/lib/sec-agent-xlsx.js'), 'utf8').replace(/\/\/.*$/gm, '')), 'בקוד הכתיבה אין יצירת אלמנט <f>');
  });
});

describe('xlsx – הזרקת נוסחאות ותקינות (על הקובץ שנשמר)', () => {
  it('כל תא מסוכן נשמר כמחרוזת עם גרש, בלי נוסחה; בקובץ אין <f; נפתח ב-xlsx.full.min.js', async () => {
    const r = await DOC.run('makeDocument', { kind: 'xlsx', title: 'בדיקה', table: { head: ['ערך'], rows: INJ.map((v) => [{ text: v }]) } }, ctxOf());
    assert.ok(r.file && /\.xlsx$/.test(r.file.name), JSON.stringify(r));
    const [a] = atts();
    assert.equal(a.mime, XMIME); assert.equal(a.k, 'doc');
    const z = unzip(a.data);
    for (const [n, b] of Object.entries(z.files)) assert.ok(!/<f[\s>]/.test(b.toString('utf8')), 'אין <f> ב-' + n);
    const wb = XLSX.read(a.data, { type: 'buffer', cellFormula: true });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const vals = [];
    for (let i = 5; i < 5 + INJ.length; i++) { const c = ws['A' + i]; assert.equal(c.t, 's', 'A' + i); assert.equal(c.f, undefined, 'A' + i); vals.push(c.v); }
    for (const v of vals) assert.ok(v.startsWith("'"), JSON.stringify(v));
    assert.deepEqual(vals.slice(0, 6), ["'=1+1", "'+1", "'-1", "'@SUM(A1)", "'=1", "'=HYPERLINK(\"http://x\")"]);
    for (const c of Object.keys(ws).filter((k) => k[0] !== '!')) assert.equal(ws[c].f, undefined);
  });
  it('safeText ישירות: טאב / מעבר שורה / תו בקרה לפני = מקבלים גרש; טקסט רגיל ומספר-כמחרוזת נשארים טקסט בלי שינוי', () => {
    assert.equal(XL.safeText('\t=1'), "'\t=1"); assert.equal(XL.safeText('\r=1'), "'\r=1"); assert.equal(XL.safeText('\u0001=1'), "'=1");
    assert.equal(XL.safeText('שלום'), 'שלום'); assert.equal(XL.safeText('123'), '123');
  });
  it('מספר אמיתי (num) → תא מספרי (גם שלילי); מחרוזת שנראית כמו מספר → מחרוזת', async () => {
    const res = [{ name: 'queryData', data: { rows: [{ total: -250 }, { total: 1200.5 }] }, src: { k: 'queryData', l: 'ניתוח' } }];
    await DOC.run('makeDocument', { kind: 'xlsx', title: 'סכומים', table: { head: ['א', 'ב'], rows: [[{ num: -250 }, { text: '1200.5' }], [{ num: 1200.5 }, '-250']] } }, ctxOf({ results: res }));
    const ws = XLSX.read(atts()[0].data, { type: 'buffer' }).Sheets['סכומים'];
    assert.deepEqual([ws.A5.t, ws.A5.v], ['n', -250]); assert.deepEqual([ws.A6.t, ws.A6.v], ['n', 1200.5]);
    assert.equal(ws.B5.t, 's'); assert.equal(ws.B6.t, 's'); assert.equal(ws.B6.v, "'-250");
  });
  it('עברית ותווים מיוחדים (& < > " \') נפתחים בלי שגיאה; מבנה: Content_Types ראשון, גיליון מימין לשמאל, שם גיליון חוקי', async () => {
    const title = 'דוח "מיוחד" & <בדיקה> [1/2]: מס\' 3?*';
    await DOC.run('makeDocument', { kind: 'xlsx', title, blocks: [{ type: 'heading', text: 'כותרת & <משנה>' }, { type: 'paragraph', text: 'שורה א\nשורה ב' }, { type: 'list', items: ['אחד', 'שתיים'] }, { type: 'table', head: ['שם', 'הערה'], rows: [['חלה & עוגה', '<b>לא HTML</b>']] }] }, ctxOf());
    const a = atts()[0];
    const z = unzip(a.data);
    assert.deepEqual(z.order, ['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']);
    assert.match(z.files['xl/worksheets/sheet1.xml'].toString(), /<sheetView rightToLeft="1"/);
    for (const b of Object.values(z.files)) assert.match(b.toString('utf8'), /^<\?xml version="1\.0" encoding="UTF-8"/);
    const wb = XLSX.read(a.data, { type: 'buffer' });
    const sn = wb.SheetNames[0];
    assert.ok(sn.length <= 31 && !/[[\]:*?/\\]/.test(sn), sn);
    const ws = wb.Sheets[sn];
    const all = Object.keys(ws).filter((k) => k[0] !== '!').map((k) => ws[k].v);
    assert.ok(all.includes('כותרת & <משנה>')); assert.ok(all.includes('חלה & עוגה')); assert.ok(all.includes('<b>לא HTML</b>')); assert.ok(all.includes('שורה א\nשורה ב'));
    assert.ok(/^[^\\/:*?"<>|]+\.xlsx$/.test(a.fn), a.fn);
  });
});

describe('מספרים במסמך – רק מתוצאות כלים (verify)', () => {
  it('מספר שחזר מכלי – נשאר; מספר בלי מקור – "(לא אומת)" בתא ובטקסט; פטורים (תאריך, מספר קטן) – בלי סימון', async () => {
    const res = [{ name: 'getOrders', data: { orders: [{ total: 1850 }], count: 12 }, src: { k: 'getOrders', l: 'הזמנות' } }];
    const r = await DOC.run('makeDocument', { kind: 'xlsx', title: 'הזמנות נובמבר 2026', blocks: [{ type: 'paragraph', text: 'סה"כ 1850 ₪ ב-12 הזמנות, ועוד 4321 ₪ שהמודל המציא. תאריך 2026-11-30, 3 סניפים.' }, { type: 'table', head: ['לקוח', 'סכום'], rows: [['כהן', { num: 1850 }], ['לוי', { num: 999 }]] }] }, ctxOf({ results: res }));
    assert.equal(r.unverified, 2, JSON.stringify(r)); assert.match(r.note, /לא אומת/);
    const ws = XLSX.read(atts()[0].data, { type: 'buffer' }).Sheets[XLSX.read(atts()[0].data, { type: 'buffer' }).SheetNames[0]];
    const all = Object.keys(ws).filter((k) => k[0] !== '!').map((k) => ws[k]);
    assert.ok(all.some((c) => c.t === 'n' && c.v === 1850));
    assert.ok(all.some((c) => c.t === 's' && c.v === '999 (לא אומת)'));
    assert.ok(all.some((c) => c.t === 's' && /המציא\. תאריך 2026-11-30, 3 סניפים\. \(לא אומת\)$/.test(c.v)));
    assert.ok(all.some((c) => c.v === 'הזמנות נובמבר 2026'), 'שנה בכותרת – פטורה');
  });
  it('בלי ctx.results – כל מספר שאינו פטור מסומן (שמרני)', async () => {
    const r = await DOC.run('makeDocument', { kind: 'pdf', title: 'דוח', table: { head: ['סכום'], rows: [[{ num: 500 }], [{ num: 7 }]] } }, ctxOf({ results: undefined }));
    assert.equal(r.unverified, 1);
  });
});

describe('PDF עברי', () => {
  it('מתחיל ב-%PDF- ונגמר ב-%%EOF, נטען ב-pdf-lib, mime PDF, שם קובץ נקי', async () => {
    const r = await DOC.run('makeDocument', { kind: 'pdf', title: 'סיכום חודש נובמבר / 2026: "בדיקה"', blocks: [{ type: 'heading', text: 'כותרת' }, { type: 'paragraph', text: 'פסקה בעברית עם English ו-123 מספרים.' }, { type: 'list', items: ['פריט א', 'פריט ב'] }, { type: 'table', head: ['שם', 'סכום'], rows: Array.from({ length: 80 }, (_, i) => ['שורה ' + i, { num: -i }]) }] }, ctxOf());
    assert.ok(r.file, JSON.stringify(r));
    const a = atts()[0];
    assert.equal(a.mime, 'application/pdf'); assert.equal(r.file.name, 'סיכום חודש נובמבר 2026 בדיקה.pdf');
    assert.equal(a.data.slice(0, 5).toString(), '%PDF-'); assert.match(a.data.slice(-8).toString(), /%%EOF/);
    const { PDFDocument } = require('../functions/node_modules/pdf-lib');
    const p = await PDFDocument.load(a.data);
    assert.ok(p.getPageCount() >= 2, 'טבלה ארוכה – יותר מעמוד');
  });
  it('fileName: תווים אסורים, נקודות בהתחלה, אורך וסיומת', () => {
    assert.equal(DOC.fileName('..\\a/b:c*d?e"f<g>h|i\u0007', 'xlsx'), 'a b c d e f g h i.xlsx');
    assert.equal(DOC.fileName('', 'pdf'), 'מסמך.pdf');
    assert.ok(DOC.fileName('א'.repeat(200), 'pdf').length <= 64);
  });
});

describe('קלט לא תקין ותקרות', () => {
  it('סוג / כותרת / חלק לא מוכר – שגיאה בלי קובץ', async () => {
    for (const a of [{ kind: 'docx', title: 'x', blocks: [{ type: 'paragraph', text: 'a' }] }, { kind: 'pdf', title: '', blocks: [{ type: 'paragraph', text: 'a' }] }, { kind: 'pdf', title: 'x', blocks: [{ type: 'script', text: 'a' }] }, { kind: 'pdf', title: 'x' }]) {
      const r = await DOC.run('makeDocument', a, ctxOf());
      assert.ok(r.error, JSON.stringify(a));
    }
    assert.equal(atts().length, 0);
  });
  it('יותר מדי שורות / עמודות – "לצמצם", לא נחתך בשקט', async () => {
    const rows = await DOC.run('makeDocument', { kind: 'xlsx', title: 'x', table: { head: ['a'], rows: Array.from({ length: DOC.ROWS_MAX + 1 }, () => ['a']) } }, ctxOf());
    assert.equal(rows.error, 'too-big'); assert.match(rows.note, /לצמצם/);
    const cols = await DOC.run('makeDocument', { kind: 'xlsx', title: 'x', table: { head: Array.from({ length: DOC.COLS_MAX + 1 }, () => 'h'), rows: [] } }, ctxOf());
    assert.equal(cols.error, 'too-big');
    assert.equal(atts().length, 0);
  });
  it('קובץ מעל ATT_BYTES – "לצמצם", לא נשמר ולא נספר במכסה היומית', async () => {
    const rnd = () => require('node:crypto').randomBytes(100).toString('base64').slice(0, 190);
    const r = await DOC.run('makeDocument', { kind: 'xlsx', title: 'גדול', table: { head: [], rows: Array.from({ length: 1000 }, () => Array.from({ length: 12 }, rnd)) } }, ctxOf());
    assert.equal(r.error, 'too-big', JSON.stringify(r).slice(0, 200)); assert.match(r.note, /לצמצם/);
    assert.equal(atts().length, 0); assert.equal(db.D.get('sec_cfg/mail_use'), undefined);
  });
});

describe('sec_att – saveAtt ומכסות', () => {
  it('saveAtt בלי mime – בדיוק כמו קודם (application/pdf, אותם שדות)', async () => {
    const c = ctxOf();
    const s = await PT.saveAtt(db, c, { buf: Buffer.from('%PDF-1.3 x'), fn: 'a.pdf', n: 'a', k: 'list', src: {} }, NOW);
    assert.ok(s.id);
    const a = db.D.get('sec_att/' + s.id);
    assert.deepEqual(Object.keys(a).sort(), ['by', 'data', 'del', 'exp', 'fn', 'k', 'mime', 'n', 'src', 't']);
    assert.equal(a.mime, 'application/pdf'); assert.equal(a.exp, NOW + 7 * 864e5); assert.equal(a.by, 'u1');
    assert.deepEqual(c.attNew, [s.id]); assert.deepEqual(c.attFiles, [{ id: s.id, fn: 'a.pdf' }]);
  });
  it('saveAtt עם mime מהרשימה – נשמר; mime אחר – נדחה ולא נשמר ולא נספר', async () => {
    const c = ctxOf();
    assert.ok((await PT.saveAtt(db, c, { buf: Buffer.from('x'), fn: 'a.xlsx', n: 'a', k: 'doc', src: {}, mime: XMIME }, NOW)).id);
    assert.equal((await PT.saveAtt(db, c, { buf: Buffer.from('x'), fn: 'a.html', n: 'a', k: 'doc', src: {}, mime: 'text/html' }, NOW)).error, 'bad-mime');
    assert.equal(atts().length, 1); assert.deepEqual(PT.ATT_MIMES, ['application/pdf', XMIME]);
  });
  it('מכסת תור (3) ומכסה יומית (30) נאכפות גם ל-xlsx', async () => {
    const a = { kind: 'xlsx', title: 'x', table: { head: ['a'], rows: [['b']] } };
    const c = ctxOf();
    for (let i = 0; i < PT.ATT_TURN; i++) assert.ok((await DOC.run('makeDocument', a, c)).file);
    assert.equal((await DOC.run('makeDocument', a, c)).error, 'too-many');
    db = fakeDb({ 'sec_cfg/mail_use': { att: { u1: { d: '2026-12-02', n: PT.ATT_DAY } } } });
    const r = await DOC.run('makeDocument', a, ctxOf());
    assert.equal(r.error, 'limit'); assert.equal(atts().length, 0);
  });
  it('מייל: xlsx לא מוצע לצירוף (רשימת ה-mime במייל לא הורחבה); PDF – כן', async () => {
    const x = await DOC.run('makeDocument', { kind: 'xlsx', title: 'x', table: { head: ['a'], rows: [['b']] } }, ctxOf({ mailOn: true }));
    assert.match(x.note, /אי אפשר לצרף למייל/); assert.doesNotMatch(x.note, /proposeNewEmail/);
    const p = await DOC.run('makeDocument', { kind: 'pdf', title: 'x', table: { head: ['a'], rows: [['b']] } }, ctxOf({ mailOn: true }));
    assert.match(p.note, /proposeNewEmail עם attach/);
    assert.match(fs.readFileSync(path.join(__dirname, '../functions/lib/sec-mail-tools.js'), 'utf8'), /s\.get\('mime'\) !== 'application\/pdf'/);
  });
});

describe('attGet (secretary.js) – בדיקה סטטית של הבלוק', () => {
  const src = fs.readFileSync(path.join(__dirname, '../functions/secretary.js'), 'utf8');
  const blk = src.slice(src.indexOf("if (input.op === 'attGet')"), src.indexOf("if (input.op === 'attGet')") + 1600);
  it('רשומה בלי mime → PDF; xlsx מהרשימה הסגורה; ערך אחר → att-missing; mime מוחזר', () => {
    assert.match(blk, /mm === undefined \|\| mm === null \? 'application\/pdf'/);
    assert.match(blk, /ATT_MIMES\.includes\(mm\) \? mm : ''/);
    assert.match(blk, /!mime \|\| !Buffer\.isBuffer\(buf\)/);
    assert.match(blk, /return \{ ok: true, fn: [^}]*mime, b64/);
    assert.match(blk, /s\.get\('by'\) !== who\.uid/, 'רק מי שהכין');
  });
});
