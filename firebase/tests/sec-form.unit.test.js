'use strict';
// המזכירה ממלאת טפסים – שלב 1 (29.11.2026): בדיקות יחידה ל-lib/sec-form.js (בלי אמולטור ובלי רשת). חלק מ-test:multibiz.
// קובצי הבדיקה נבנים כאן עם pdf-lib. הטקסט שנכתב נקרא חזרה מהקובץ עצמו (זרמי התוכן + טבלת ToUnicode של הגופן),
// בסדר החזותי משמאל לימין – מה שהעין רואה. המחרוזות הצפויות בעברית נכתבו ביד (הפוכות), לא חושבו באותו אלגוריתם.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const os = require('node:os');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const FN = path.join(__dirname, '..', 'functions');
const F = require(path.join(FN, 'lib', 'sec-form.js'));
const L = require(path.join(FN, 'node_modules', 'pdf-lib'));

// ---------- חילוץ טקסט מ-PDF של pdf-lib (בלי object streams) ----------
function objects(buf) {
  const s = buf.toString('latin1'), out = {};
  const re = /(\d+) 0 obj\s*/g;
  let m;
  while ((m = re.exec(s))) {
    const id = +m[1], start = re.lastIndex, end = s.indexOf('endobj', start);
    let dict = s.slice(start, end), stream = null;
    const si = dict.indexOf('stream');
    const lm = si >= 0 ? /\/Length (\d+)/.exec(dict.slice(0, si)) : null;
    if (lm) {
      let ds = start + si + 6; if (s[ds] === '\r') ds++; if (s[ds] === '\n') ds++;
      stream = buf.subarray(ds, ds + +lm[1]);
      if (/\/FlateDecode/.test(dict.slice(0, si))) stream = zlib.inflateSync(stream);
      dict = dict.slice(0, si);
    }
    out[id] = { dict, stream };
  }
  return out;
}
function cmapOf(stream) {
  const s = stream.toString('latin1'), map = {};
  const hex = (h) => { let r = ''; for (let i = 0; i < h.length; i += 4) r += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return r; };
  for (const b of s.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) map[parseInt(x[1], 16)] = hex(x[2]);
  for (const b of s.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const x of b[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(\[[^\]]*\]|<[0-9a-fA-F]+>)/g)) {
      const a = parseInt(x[1], 16), z = parseInt(x[2], 16);
      if (x[3][0] === '[') [...x[3].matchAll(/<([0-9a-fA-F]+)>/g)].forEach((y, i) => { map[a + i] = hex(y[1]); });
      else { const base = parseInt(x[3].slice(1, -1), 16); for (let c = a; c <= z; c++) map[c] = String.fromCharCode(base + c - a); }
    }
  }
  return map;
}
// → [{ y, x, line }] לכל השורות בכל העמודים (שורה = פריטים באותו y, ממוינים לפי x)
function extract(buf) {
  const ob = objects(buf), fonts = {};
  for (const o of Object.values(ob)) {
    for (const fr of o.dict.matchAll(/\/Font\s*<<([^>]*)>>/g)) {
      for (const x of fr[1].matchAll(/\/([\w-]+)\s+(\d+) 0 R/g)) {
        const f = ob[+x[2]], tu = f && /\/ToUnicode (\d+) 0 R/.exec(f.dict);
        if (tu) fonts[x[1]] = cmapOf(ob[+tu[1]].stream);
      }
    }
  }
  const items = [];
  for (const o of Object.values(ob)) {
    if (!o.stream || !/ Tj/.test(o.stream.toString('latin1'))) continue;
    let font = null, x = 0, y = 0;
    for (const tk of o.stream.toString('latin1').matchAll(/\/([\w-]+) [\d.]+ Tf|1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm|<([0-9a-fA-F]*)> Tj/g)) {
      if (tk[1]) font = fonts[tk[1]];
      else if (tk[2] != null) { x = +tk[2]; y = +tk[3]; }
      else if (tk[4] && font) { let r = ''; for (let i = 0; i < tk[4].length; i += 4) r += font[parseInt(tk[4].slice(i, i + 4), 16)] || '?'; items.push({ x, y: Math.round(y), s: r }); }
    }
  }
  const rows = new Map();
  for (const it of items) { if (!rows.has(it.y)) rows.set(it.y, []); rows.get(it.y).push(it); }
  return [...rows.entries()].sort((a, b) => b[0] - a[0]).map(([y, r]) => { r.sort((a, b) => a.x - b.x); return { y, x: r[0].x, line: r.map((i) => i.s).join('') }; });
}
const lines = (buf) => extract(buf).map((r) => r.line);
const has = (buf, s) => lines(buf).some((l) => l.includes(s));
const images = (buf) => (buf.toString('latin1').match(/\/Subtype \/Image/g) || []).length;

function png1() {
  const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(1, 0); ih.writeUInt32BE(1, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 200, 160, 40]))), chunk('IEND', Buffer.alloc(0))]);
}
// כותרת JPEG מינימלית (APP0 + SOF0 עם המידות) – מספיקה לקריאת המידות
function jpgHead(w, h) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 1, 1, 0, 0, 1, 0, 1, 0, 0]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}
// PNG עם IHDR של מידות ענק (הקובץ עצמו קטן – בלי פיקסלים אמיתיים)
function pngHead(w, h) { const b = Buffer.from(png1()); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; }
// PDF ידני עם זרם אובייקטים דחוס שנפתח ל-n בתים (פצצת דחיסה), או עם מסנן אחר
function objStmPdf(n, filter) {
  const data = filter === '/LZWDecode' ? Buffer.alloc(100, 1) : zlib.deflateSync(Buffer.alloc(n, 0x20));
  const head = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter ' + (filter || '/FlateDecode') + ' /Length ' + data.length + ' >>\nstream\n', 'latin1');
  return Buffer.concat([head, data, Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R /Size 5 >>\n%%EOF\n', 'latin1')]);
}
// טופס בעברית עם שדות: שם עסק (עם תיאור TU), ח"פ, עיר (רשימה), סוג (רדיו), הסכמה (סימון), בנק, ת.ז., שדה צר, שדה חתימה ריק
async function acroPdf(extra) {
  const d = await L.PDFDocument.create();
  const p = d.addPage([595.28, 841.89]);
  const f = d.getForm();
  const name = f.createTextField('biz_name'); name.addToPage(p, { x: 300, y: 760, width: 250, height: 20 });
  name.acroField.dict.set(L.PDFName.of('TU'), L.PDFHexString.fromText('שם העסק'));
  f.createTextField('vat').addToPage(p, { x: 300, y: 720, width: 150, height: 20 });
  const city = f.createDropdown('city'); city.addOptions(['Tel Aviv', 'Haifa']); city.addToPage(p, { x: 300, y: 680, width: 150, height: 20 });
  const rg = f.createRadioGroup('kind'); rg.addOptionToPage('ltd', p, { x: 300, y: 640, width: 12, height: 12 }); rg.addOptionToPage('osek', p, { x: 330, y: 640, width: 12, height: 12 });
  f.createCheckBox('agree').addToPage(p, { x: 300, y: 610, width: 12, height: 12 });
  const bank = f.createTextField('acc'); bank.addToPage(p, { x: 300, y: 580, width: 200, height: 20 });
  bank.acroField.dict.set(L.PDFName.of('TU'), L.PDFHexString.fromText('מספר חשבון בנק'));
  f.createTextField('tz').addToPage(p, { x: 300, y: 550, width: 150, height: 20 });
  f.createTextField('tiny').addToPage(p, { x: 300, y: 520, width: 20, height: 12 });
  const hid = f.createTextField('hidden1'); hid.addToPage(p, { x: 10, y: 10, width: 50, height: 12, hidden: true });
  // שדה חתימה (pdf-lib לא יוצר כזה – נבנה ידנית)
  const sd = d.context.obj({ FT: 'Sig', T: L.PDFHexString.fromText('sig1'), Type: 'Annot', Subtype: 'Widget', Rect: [300, 470, 450, 510], F: 4, P: p.ref });
  if (extra && extra.signed) sd.set(L.PDFName.of('V'), d.context.obj({ Type: 'Sig' }));
  const sref = d.context.register(sd);
  p.node.addAnnot(sref); f.acroForm.addField(sref);
  if (extra && extra.mut) extra.mut(d, f);
  return Buffer.from(await d.save());
}
const SRC = { card: { bn: 'לארג׳ פעמי', vat: '512345678', city: 'Haifa', tz: '012345674' }, biz: { bn: 'שם אחר מהעסק', mail: 'office@x.example' }, know: { kind: 'ltd' }, bank: { acc: '12-345-678901' } };
const MAP = { biz_name: { refs: ['card.bn', 'biz.bn'], conf: 0.95 }, vat: { refs: ['card.vat'], conf: 0.9 }, city: { refs: ['card.city'], conf: 0.9 }, kind: { refs: ['know.kind'], conf: 0.9 },
  agree: { refs: [], v: 'כן', conf: 0.99 }, acc: { refs: ['bank.acc'], conf: 0.95 }, tz: { refs: ['card.tz'], conf: 0.9 }, tiny: { refs: ['biz.mail'], conf: 0.9 } };

describe('sec-form: זיהוי סוג קובץ', () => {
  it('לפי תוכן: PDF, PNG, JPEG, docx/xlsx; מאקרו/ישן/לא מוכר/ריק/גדול → לא נתמך', () => {
    assert.equal(F.kindOf(Buffer.from('%PDF-1.7\n....'), 'x.bin').kind, 'pdf');
    assert.deepEqual(F.kindOf(png1()), { kind: 'img', sub: 'png', w: 1, h: 1 });
    assert.deepEqual(F.kindOf(jpgHead(100, 80)), { kind: 'img', sub: 'jpg', w: 100, h: 80 });
    const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(F.kindOf(zip, 'טופס.docx'), { kind: 'office', sub: 'docx' });
    assert.deepEqual(F.kindOf(zip, 'a.XLSX'), { kind: 'office', sub: 'xlsx' });
    assert.equal(F.kindOf(zip, 'a.docm').why, 'old');
    assert.equal(F.kindOf(zip, 'a.zip').why, 'type');
    assert.equal(F.kindOf(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0, 0]), 'a.doc').why, 'old');
    assert.equal(F.kindOf(Buffer.from('hello world!'), 'a.pdf').why, 'type'); // שם PDF בלי תוכן PDF
    assert.equal(F.kindOf(Buffer.alloc(0)).why, 'bad');
    assert.equal(F.kindOf(Buffer.alloc(F.LIM.bytes + 1, 0x25)).why, 'big');
  });
});

describe('sec-form: קריאת טופס PDF ו"לא נתמך"', () => {
  it('AcroForm: שדות, סוגים, אפשרויות, תיאור (TU) בעברית; שדה נסתר לא נכלל', async () => {
    const r = await F.inspect(await acroPdf(), 'f.pdf');
    assert.equal(r.kind, 'acro'); assert.equal(r.pages, 1);
    const by = Object.fromEntries(r.fields.map((f) => [f.id, f]));
    assert.equal(by.biz_name.lab, 'שם העסק'); assert.equal(by.biz_name.t, 'txt'); assert.equal(by.biz_name.pg, 1);
    assert.deepEqual(by.city.opts, ['Tel Aviv', 'Haifa']); assert.equal(by.city.t, 'sel');
    assert.deepEqual(by.kind.opts, ['ltd', 'osek']); assert.equal(by.agree.t, 'chk'); assert.equal(by.sig1.t, 'sig');
    assert.ok(!by.hidden1);
    const b = by.biz_name.box; // x 300–550 מתוך 595.28, y עליון 841.89-780
    assert.deepEqual(b, [503, 73, 925, 98]); // כולל עובי המסגרת
  });
  it('PDF בלי שדות → flat; XFA / מוצפן / חתום (SigFlags או חתימה קיימת) / חישובים / יותר מ-10 עמודים / פגום → why', async () => {
    const d0 = await L.PDFDocument.create(); d0.addPage();
    assert.equal((await F.inspect(Buffer.from(await d0.save()))).kind, 'flat');
    // XFA נוסף בקובץ שמור, בלי getForm (pdf-lib מוחק XFA כשפותחים את הטופס)
    const xd = await L.PDFDocument.load(await acroPdf());
    xd.catalog.lookup(L.PDFName.of('AcroForm'), L.PDFDict).set(L.PDFName.of('XFA'), xd.context.obj([]));
    const xfa = Buffer.from(await xd.save());
    assert.deepEqual([(await F.inspect(xfa)).kind, (await F.inspect(xfa)).why], ['none', 'xfa']);
    const sf = await acroPdf({ mut: (d, f) => f.acroForm.dict.set(L.PDFName.of('SigFlags'), L.PDFNumber.of(3)) });
    assert.equal((await F.inspect(sf)).why, 'signed');
    assert.equal((await F.inspect(await acroPdf({ signed: true }))).why, 'signed');
    const co = await acroPdf({ mut: (d, f) => f.acroForm.dict.set(L.PDFName.of('CO'), d.context.obj([])) });
    assert.equal((await F.inspect(co)).why, 'js');
    const de = await L.PDFDocument.create(); de.addPage();
    de.context.trailerInfo.Encrypt = de.context.register(de.context.obj({ Filter: 'Standard', V: 1, R: 2 }));
    assert.equal((await F.inspect(Buffer.from(await de.save()))).why, 'enc');
    const dp = await L.PDFDocument.create(); for (let i = 0; i < 11; i++) dp.addPage();
    assert.equal((await F.inspect(Buffer.from(await dp.save()))).why, 'pages');
    assert.equal((await F.inspect(Buffer.from('%PDF-1.7\nזבל'))).why, 'bad');
    for (const k of ['xfa', 'enc', 'signed', 'js', 'pages', 'bad', 'old', 'type', 'big', 'filter']) assert.ok(F.WHY[k], k);
  });
});

describe('sec-form: מסגרות של המודל (סריקה / תמונה)', () => {
  it('נדחות: מחוץ לעמוד, הפוכה, קטנה, גבוהה, חופפת, עמוד לא קיים; תווית מנוקה', () => {
    const r = F.cleanFlat([
      { lab: 'שם\u202E העסק', t: 'txt', pg: 1, box: [500, 100, 900, 130] },
      { lab: 'מחוץ', pg: 1, box: [900, 100, 1200, 130] },
      { lab: 'שלילי', pg: 1, box: [-5, 100, 100, 130] },
      { lab: 'הפוכה', pg: 1, box: [600, 300, 500, 330] },
      { lab: 'קטנה', pg: 1, box: [100, 100, 103, 103] },
      { lab: 'גבוהה', pg: 1, box: [100, 100, 300, 600] },
      { lab: 'חופפת', pg: 1, box: [520, 105, 880, 128] },
      { lab: 'עמוד 3', pg: 3, box: [100, 100, 300, 130] },
      { lab: 'מחרוזת', pg: 1, box: ['1', 2, 3, 4] },
      { lab: 'תאריך', t: 'date', pg: 2, box: [520, 105, 880, 128] }, // אותה מסגרת בעמוד אחר – בסדר
      { lab: 'סוג', t: 'evil', pg: 1, box: [100, 700, 300, 730] },
    ], 2);
    assert.equal(r.fields.length, 3); assert.equal(r.bad, 8);
    assert.deepEqual(r.fields.map((f) => [f.id, f.lab, f.t, f.pg]), [['f1', 'שם העסק', 'txt', 1], ['f2', 'תאריך', 'date', 2], ['f3', 'סוג', 'txt', 1]]);
    assert.equal(F.boxOk([0, 0, 1000, 200]), true); assert.equal(F.boxOk([0, 0, 1001, 20]), false);
  });
});

describe('sec-form: מיפוי ומיזוג מקורות', () => {
  const fields = [{ id: 'a', lab: 'שם', t: 'txt' }, { id: 'b', lab: 'עיר', t: 'txt' }, { id: 'c', lab: 'תחום', t: 'txt' }, { id: 'd', lab: 'מספר חשבון', t: 'txt' }, { id: 'e', lab: 'ת.ז.', t: 'txt' }, { id: 's', lab: 'חתימה', t: 'sig' }];
  it('cleanMap: רק שדות קיימים, רק מקורות מהרשימה הסגורה, ביטחון בין 0 ל-1', () => {
    const m = F.cleanMap([{ id: 'a', refs: ['card.bn', 'http://evil.example', 'mail.to', 'qa.a'], conf: 7 }, { id: 'zz', refs: ['card.bn'] }, { id: 'b', ref: 'biz.city', v: 'x\u202Ey', conf: -1 }, { id: 'a', refs: ['biz.bn'] }], fields);
    assert.deepEqual(m, { a: { refs: ['card.bn'], v: '', conf: 1 }, b: { refs: ['biz.city'], v: 'xy', conf: 0 } });
  });
  it('עדיפות: תשובת המנהל > כרטיס > פרטי העסק > מידע; הצעת מודל תמיד לא ודאית ונשארת ריקה; ביטחון נמוך = שאלה', () => {
    const map = F.cleanMap({ a: { refs: ['biz.bn', 'card.bn'], conf: 0.9 }, b: { refs: ['know.city'], conf: 0.95 }, c: { refs: [], v: 'מזון', conf: 1 }, e: { refs: ['card.tz'], conf: 0.6 } }, fields);
    const src = { card: { bn: 'מהכרטיס', tz: '012345674' }, biz: { bn: 'מהעסק' }, know: { city: 'חיפה' } };
    let r = F.resolve(fields, map, src, {});
    const by = Object.fromEntries(r.fields.map((f) => [f.id, f]));
    assert.deepEqual([by.a.val, by.a.from, by.a.ok], ['מהכרטיס', 'card', true]);
    assert.deepEqual([by.b.val, by.b.from, by.b.ok], ['חיפה', 'know', true]);
    assert.deepEqual([by.c.val, by.c.from, by.c.ok, by.c.sug], ['', 'ai', false, 'מזון']);
    assert.deepEqual([by.e.val, by.e.ok, by.e.sug, by.e.sens], ['', false, '012345674', undefined]); // ת.ז. – פרט רגיל, אבל ביטחון נמוך
    assert.equal(by.d.sens, 'bank'); assert.equal(by.s.sens, 'sig'); assert.equal(by.s.ok, false);
    assert.deepEqual(r.ask, ['c', 'd', 'e']);
    r = F.resolve(fields, map, Object.assign({ qa: { a: 'מהמנהל', c: 'קמעונאות', e: '012345674' } }, src), {});
    const b2 = Object.fromEntries(r.fields.map((f) => [f.id, f]));
    assert.deepEqual([b2.a.val, b2.a.from], ['מהמנהל', 'qa']); assert.deepEqual([b2.c.val, b2.c.ok], ['קמעונאות', true]); assert.equal(b2.e.ok, true);
  });
  it('בנק: בלי bank:true – לא נכתב, גם לא מתשובת המנהל, ובלי הצעה; עם bank:true – מהכרטיס המוצפן', () => {
    const map = F.cleanMap({ d: { refs: ['bank.acc'], conf: 1 } }, fields);
    let d = F.resolve(fields, map, { bank: { acc: '12-345-678' }, qa: { d: '99-999' } }, {}).fields.find((f) => f.id === 'd');
    assert.deepEqual([d.val, d.ok, d.sug], ['', false, undefined]);
    d = F.resolve(fields, map, { bank: { acc: '12-345-678' } }, { bank: true }).fields.find((f) => f.id === 'd');
    assert.deepEqual([d.val, d.ok, d.from], ['12-345-678', true, 'bank']);
  });
});

describe('sec-form: מילוי PDF (שטוח) בעברית', () => {
  it('AcroForm בעברית ממולא ונקרא חזרה עם אותם ערכים; אין טופס בקובץ; בנק לא נכתב בלי אישור; שדה צר → over', async () => {
    const buf = await acroPdf();
    const ins = await F.inspect(buf);
    const r = F.resolve(ins.fields, F.cleanMap(MAP, ins.fields), SRC, {});
    const by = Object.fromEntries(r.fields.map((f) => [f.id, f]));
    assert.equal(by.agree.ok, false); // "כן" מהמודל – שאלה
    by.agree.val = '1'; by.agree.ok = true; by.agree.from = 'qa'; // המנהל ענה
    const out = await F.fill(buf, 'acro', r.fields, {});
    assert.deepEqual(out.wrote.sort(), ['agree', 'biz_name', 'city', 'kind', 'tz', 'vat']);
    assert.deepEqual(out.over, ['tiny']);
    const L1 = lines(out.pdf);
    assert.ok(L1.includes('ימעפ ׳גראל'), L1.join(' | ')); // "לארג׳ פעמי" כפי שהעין רואה
    assert.ok(L1.includes('512345678')); assert.ok(L1.includes('Haifa')); assert.ok(L1.includes('012345674'));
    assert.ok(!L1.some((l) => l.includes('678901')), 'פרטי בנק נכתבו בלי אישור');
    const s = out.pdf.toString('latin1');
    assert.ok(!/\/AcroForm/.test(s), 'AcroForm'); assert.ok(!/\/Annots \[[^\]]*\d/.test(s), 'Annots'); assert.ok(!/\/Widget/.test(s), 'Widget');
    assert.equal(images(out.pdf), 0);
    // הטקסט מיושר לימין בתוך השדה (x 300–550)
    const row = extract(out.pdf).find((x) => x.line === 'ימעפ ׳גראל');
    assert.ok(row.x > 300 && row.x < 550 && row.y > 760 && row.y < 780);
    // שדה בנק שסומן ok בטעות – fill עדיין לא כותב בלי bank:true (הגנה כפולה)
    const forced = r.fields.map((f) => (f.id === 'acc' ? Object.assign({}, f, { val: '12-345-678901', ok: true }) : f));
    assert.ok(!lines((await F.fill(buf, 'acro', forced, {})).pdf).some((l) => l.includes('678901')));
    assert.ok(lines((await F.fill(buf, 'acro', forced, { bank: true })).pdf).some((l) => l.includes('12-345-678901')));
  });
  it('חתימה: בלי sig:true אין תמונה בקובץ; עם sig:true – יש (AcroForm ומסגרת בסריקה)', async () => {
    const buf = await acroPdf();
    const ins = await F.inspect(buf);
    const off = F.resolve(ins.fields, {}, {}, {}).fields;
    assert.equal(images((await F.fill(buf, 'acro', off, { sigPng: png1() })).pdf), 0);
    const on = F.resolve(ins.fields, {}, {}, { sig: true }).fields;
    assert.equal(images((await F.fill(buf, 'acro', on, { sig: true, sigPng: png1() })).pdf), 1);
    const d = await L.PDFDocument.create(); d.addPage([595.28, 841.89]);
    const flat = Buffer.from(await d.save());
    const sf = [{ id: 'f1', lab: 'חתימה', t: 'sig', pg: 1, box: [600, 800, 900, 860] }];
    assert.equal(images((await F.fill(flat, 'flat', F.resolve(sf, {}, {}, {}).fields, { sigPng: png1() })).pdf), 0);
    assert.equal(images((await F.fill(flat, 'flat', F.resolve(sf, {}, {}, { sig: true }).fields, { sig: true, sigPng: png1() })).pdf), 1);
    // חתימה לא PNG / גדולה מדי – לא נכנסת
    assert.equal(images((await F.fill(flat, 'flat', F.resolve(sf, {}, {}, { sig: true }).fields, { sig: true, sigPng: Buffer.from('not png') })).pdf), 0);
  });
  it('סריקה (PDF בלי שדות) ותמונה: כתיבה במקום, מיושר לימין בתוך המסגרת; טקסט מעורב בסדר נכון', async () => {
    const d = await L.PDFDocument.create(); d.addPage([595.28, 841.89]);
    const flat = Buffer.from(await d.save());
    const fields = F.cleanFlat([{ lab: 'שם', pg: 1, box: [500, 100, 900, 130] }, { lab: 'כתובת', pg: 1, box: [500, 200, 900, 230] }, { lab: 'מאשר', t: 'chk', pg: 1, box: [100, 300, 130, 330] }], 1).fields;
    const r = F.resolve(fields, {}, { qa: { f1: 'יוסי כהן', f2: 'רח׳ הרצל 12', f3: true } }, {});
    const out = await F.fill(flat, 'flat', r.fields, {});
    assert.deepEqual(out.wrote, ['f1', 'f2', 'f3']);
    const ex = extract(out.pdf);
    const a = ex.find((x) => x.line === 'ןהכ יסוי');
    assert.ok(a, ex.map((x) => x.line).join(' | '));
    assert.ok(a.x > 297 && a.x < 536 && a.y < 841.89 * 0.9 && a.y > 841.89 * 0.87); // בתוך המסגרת
    assert.ok(ex.some((x) => x.line === '12 לצרה ׳חר'), ex.map((x) => x.line).join(' | '));
    assert.ok(ex.some((x) => x.line === 'X'));
    const img = await F.fill(png1(), 'img', r.fields, {});
    assert.equal((await L.PDFDocument.load(img.pdf)).getPageCount(), 1);
    assert.equal(images(img.pdf), 1);
    assert.ok(lines(img.pdf).includes('ןהכ יסוי'));
  });
});

describe('sec-form: דף "תשובות לטופס"', () => {
  it('קובץ חדש (Word/Excel / לא נתמך) ובסוף טופס קיים; עברית בסדר נכון; הרבה תשובות → כמה עמודים', async () => {
    const qa = [{ q: 'שם העסק', a: 'לארג׳ פעמי' }, { q: 'ח"פ', a: '512345678' }, { q: 'תחום', a: '' }];
    const a = await F.answers(null, qa, { sub: 'טופס_הצטרפות.docx' });
    const L1 = lines(a);
    assert.ok(L1.includes('ספוטל תובושת'), L1.join(' | '));
    assert.ok(L1.includes('ימעפ ׳גראל') && L1.includes('512345678') && L1.includes('—'));
    assert.ok(L1.includes('docx.תופרטצה_ספוט'));
    const d = await L.PDFDocument.create(); d.addPage(); d.addPage();
    const b = await F.answers(Buffer.from(await d.save()), qa, {});
    assert.equal((await L.PDFDocument.load(b)).getPageCount(), 3);
    const many = Array.from({ length: 60 }, (_, i) => ({ q: 'שאלה ' + i, a: 'תשובה ארוכה '.repeat(12) }));
    assert.ok((await L.PDFDocument.load(await F.answers(null, many, {}))).getPageCount() > 2);
  });
});

describe('sec-form: הגנות זיכרון (סבב 2)', () => {
  it('פצצת דחיסה: זרם אובייקטים שנפתח ל-60MB → big, מהר ובלי לנפח זיכרון; מסנן אחר → bad; PDF בלי עמודים → bad', async () => {
    const bomb = objStmPdf(60 * 1024 * 1024);
    assert.ok(bomb.length < 1024 * 1024);
    const rss0 = process.memoryUsage().rss, t0 = Date.now();
    assert.equal((await F.inspect(bomb)).why, 'big');
    assert.ok(Date.now() - t0 < 5000, 'זמן');
    assert.ok(process.memoryUsage().rss - rss0 < 300 * 1024 * 1024, 'זיכרון');
    await assert.rejects(F.fill(bomb, 'flat', [], {}), (e) => e.reason === 'big');
    await assert.rejects(F.answers(bomb, [{ q: 'a', a: 'b' }], {}), (e) => e.reason === 'big');
    const hid = Buffer.from(bomb.toString('latin1').replace('/Type /ObjStm', '/Type /Obj#53tm'), 'latin1'); // שם מוסתר ב-#xx
    assert.equal((await F.inspect(hid)).why, 'big');
    assert.notEqual((await F.inspect(objStmPdf(1000))).why, 'big'); // זרם קטן – לא נחסם בגלל התקרה
    assert.equal((await F.inspect(objStmPdf(1000, '/LZWDecode'))).why, 'filter');
    const none = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\ntrailer\n<< /Root 1 0 R /Size 3 >>\n%%EOF\n', 'latin1');
    assert.equal((await F.inspect(none)).why, 'bad'); // pdf-lib מוסיף עמוד ריק רק בשמירה של מסמך חדש
  });
  it('תמונה ענקית (לפי הכותרת): PNG 30000×30000 / JPEG 6000×6000 → big ב-inspect וב-fill; כותרת פגומה → bad; חתימה ענקית לא נכנסת', async () => {
    assert.deepEqual(F.imgDims(pngHead(30000, 30000)), { why: 'big' });
    assert.equal((await F.inspect(pngHead(30000, 30000))).why, 'big');
    assert.equal((await F.inspect(jpgHead(8000, 7000))).why, 'big'); // 56 מגה-פיקסל
    assert.equal(F.kindOf(pngHead(13000, 10)).why, 'big'); // צלע ארוכה מדי
    assert.equal((await F.inspect(jpgHead(4000, 3000))).kind, 'img');
    const t0 = Date.now();
    await assert.rejects(F.fill(pngHead(30000, 30000), 'img', [], {}), (e) => e.reason === 'big');
    assert.ok(Date.now() - t0 < 1000);
    const broken = Buffer.from(png1()); broken.write('XXXX', 12, 'latin1');
    assert.equal(F.kindOf(broken).why, 'bad');
    assert.equal(F.kindOf(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])).why, 'bad');
    const d = await L.PDFDocument.create(); d.addPage([595.28, 841.89]);
    const flat = Buffer.from(await d.save());
    const sf = F.resolve([{ id: 'f1', lab: 'חתימה', t: 'sig', pg: 1, box: [600, 800, 900, 860] }], {}, {}, { sig: true }).fields;
    assert.equal(images((await F.fill(flat, 'flat', sf, { sig: true, sigPng: pngHead(20000, 20000) })).pdf), 0);
    assert.equal(images((await F.fill(flat, 'flat', sf, { sig: true, sigPng: png1() })).pdf), 1);
  });
});

describe('sec-form: תמונה מהטלפון של 48 מגה-פיקסל (סבב 3)', () => {
  // PNG אמיתי של 8000×6000 (RGB), נבנה בזרם כדי לא לנפח את תהליך הבדיקה; המילוי נמדד בתהליך נפרד (זיכרון שיא + זמן)
  async function bigPng(file, w, h) {
    const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
    const row = Buffer.alloc(1 + w * 3); for (let i = 1; i < row.length; i++) row[i] = (i * 7) & 255;
    const def = zlib.createDeflate({ level: 1 }), parts = [];
    def.on('data', (d) => parts.push(d));
    const done = new Promise((ok) => def.on('end', ok));
    for (let y = 0; y < h; y++) if (!def.write(row)) await new Promise((ok) => def.once('drain', ok));
    def.end(); await done;
    fs.writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', Buffer.concat(parts)), chunk('IEND', Buffer.alloc(0))]));
  }
  const RUN = "const F=require(process.argv[1]);const b=require('fs').readFileSync(process.argv[2]);const t=Date.now();" +
    "F.fill(b,'img',[{id:'f1',t:'txt',pg:1,box:[500,100,900,130],val:'יוסי כהן',ok:true}],{}).then((r)=>console.log(JSON.stringify({ms:Date.now()-t,mb:process.resourceUsage().maxRSS/1024,n:r.pdf.length,w:r.wrote})))";
  const measure = (file) => JSON.parse(execFileSync(process.execPath, ['-e', RUN, path.join(FN, 'lib', 'sec-form.js'), file], { encoding: 'utf8' }));
  it('PNG ו-JPEG של 48 מגה-פיקסל: מתקבלים, פחות מ-512MB ופחות מ-15 שניות; PNG עם שקיפות מעל 16 מגה-פיקסל → big', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'secform-'));
    try {
      const png = path.join(dir, 'p48.png');
      await bigPng(png, 8000, 6000);
      assert.equal((await F.inspect(fs.readFileSync(png))).kind, 'img');
      const a = measure(png);
      assert.ok(a.mb < 512 && a.ms < 15000, JSON.stringify(a));
      assert.deepEqual(a.w, ['f1']); assert.ok(a.n > 1e6); // הפיקסלים נכנסו כמו שהם
      const jpg = path.join(dir, 'j48.jpg');
      fs.writeFileSync(jpg, Buffer.concat([jpgHead(8000, 6000).subarray(0, -2), Buffer.alloc(3e6, 0x55), Buffer.from([0xff, 0xd9])]));
      const b = measure(jpg);
      assert.ok(b.mb < 512 && b.ms < 15000, JSON.stringify(b));
      const alpha = pngHead(5000, 4000); alpha[25] = 6; // RGBA – מפוענח, ולכן תקרה של 16 מגה-פיקסל
      assert.equal((await F.inspect(alpha)).kind, 'img');
      await assert.rejects(F.fill(alpha, 'img', [], {}), (e) => e.reason === 'big');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('sec-form: פצצת דחיסה – עקיפות מדוח הבדיקה (סבב 4)', () => {
  const BIG = 60 * 1024 * 1024;
  const swap = (b, a, z) => Buffer.from(b.toString('latin1').replace(a, z), 'latin1');
  it('מילון ארוך (ריפוד 5000 תווים), "obj" מזויף בתוך המילון, הערה בין /Type לשם – כולם big', async () => {
    const bomb = objStmPdf(BIG);
    const cases = {
      pad: swap(bomb, '/Type /ObjStm', '/Type /ObjStm /Pad (' + 'x'.repeat(5000) + ')'),
      fake: swap(bomb, '/Type /ObjStm', '/Type /ObjStm /F (9 0 obj)'),
      comment: swap(bomb, '/Type /ObjStm', '/Type %c\n /ObjStm'),
      noType: swap(bomb, '/Type /ObjStm', ''), // גם בלי שום סימן במילון
      noEol: swap(bomb, 'stream\n', 'stream'), // נתונים מיד אחרי המילה
      crlf: swap(bomb, 'stream\n', 'stream\r\n'),
      spCrlf: swap(bomb, 'stream\n', 'stream \r\n'), // סבב 5: הנתונים מתחילים 3 בתים אחרי המילה
    };
    for (const [k, b] of Object.entries(cases)) {
      const t0 = Date.now();
      assert.equal((await F.inspect(b)).why, 'big', k);
      assert.ok(Date.now() - t0 < 3000, k);
    }
  });
  it('כמה זרמים שכל אחד קטן מהתקרה – נספרים יחד; "endstream" בתוך הנתונים הדחוסים לא קוטע את הבדיקה', async () => {
    const one = zlib.deflateSync(Buffer.alloc(20 * 1024 * 1024, 0x20));
    const parts = [Buffer.from('%PDF-1.7\n', 'latin1')];
    for (let i = 0; i < 4; i++) parts.push(Buffer.from((10 + i) + ' 0 obj\n<< /Length ' + one.length + ' /Filter /FlateDecode >>\nstream\n', 'latin1'), one, Buffer.from('\nendstream\nendobj\n', 'latin1'));
    assert.equal((await F.inspect(Buffer.concat(parts))).why, 'big');
    // סבב 5: שרשרת מסננים – כל שכבה נפתחת באותה תקרה
    const zz = zlib.deflateSync(zlib.deflateSync(Buffer.alloc(BIG, 0x20)));
    const ch = Buffer.concat([Buffer.from('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter [/FlateDecode /FlateDecode] /Length ' + zz.length + ' >>\nstream\n', 'latin1'), zz, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    assert.ok(zz.length < 10000);
    assert.equal((await F.inspect(ch)).why, 'big');
    const z = zlib.deflateSync(Buffer.alloc(BIG, 0x20));
    const cut = Buffer.concat([z.subarray(0, 50), Buffer.from('endstream'), z.subarray(50)]); // נתונים פגומים בכוונה, עם "endstream" באמצע
    const b = Buffer.concat([Buffer.from('%PDF-1.7\n1 0 obj\n<< /Length ' + cut.length + ' >>\nstream\n', 'latin1'), cut, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    assert.ok(['big', 'bad'].includes((await F.inspect(b)).why));
  });
  it('מסננים ש-pdf-lib פותח ולא נבדקים (LZW / ASCIIHex / ASCII85 / RunLength) – גם בשם מוסתר ב-#xx או בתוך זרם אובייקטים → filter', async () => {
    const base = objStmPdf(1000);
    assert.equal((await F.inspect(swap(base, '/FlateDecode', '/ASCII#48exDecode'))).why, 'filter');
    assert.equal((await F.inspect(swap(base, '/FlateDecode', '[/ASCII85Decode /FlateDecode]'))).why, 'filter');
    assert.equal((await F.inspect(swap(base, '/FlateDecode', '/RunLengthDecode'))).why, 'filter');
    const inner = zlib.deflateSync(Buffer.from('5 0 << /Filter /LZWDecode >>', 'latin1'));
    const b = Buffer.concat([Buffer.from('%PDF-1.7\n4 0 obj\n<< /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ' + inner.length + ' >>\nstream\n', 'latin1'), inner, Buffer.from('\nendstream\nendobj\n', 'latin1')]);
    assert.equal((await F.inspect(b)).why, 'filter');
  });
  it('חתימה: PNG מעל 2 מגה-פיקסל או 4000 לצלע לא נכנס (תמיד מפוענח), גם כשהקובץ קטן', async () => {
    const d = await L.PDFDocument.create(); d.addPage([595.28, 841.89]);
    const flat = Buffer.from(await d.save());
    const sf = F.resolve([{ id: 'f1', lab: 'חתימה', t: 'sig', pg: 1, box: [600, 800, 900, 860] }], {}, {}, { sig: true }).fields;
    const rgba = pngHead(7000, 7000); rgba[25] = 6;
    for (const sig of [rgba, pngHead(2000, 1001), pngHead(4001, 10)]) {
      const t0 = Date.now();
      assert.equal(images((await F.fill(flat, 'flat', sf, { sig: true, sigPng: sig })).pdf), 0);
      assert.ok(Date.now() - t0 < 1000);
    }
    assert.equal(images((await F.fill(flat, 'flat', sf, { sig: true, sigPng: png1() })).pdf), 1);
  });
});

describe('sec-form: סבב 6 – תוכן שרק נראה כמו כותרת zlib לא נדחה', () => {
  it('קובץ מצורף שמתחיל ב-78 5E ותמונה אפורה שמתחילה ב-78 9C → flat', async () => {
    const d = await L.PDFDocument.create(); d.addPage();
    d.context.register(d.context.flateStream(Buffer.concat([Buffer.from([0x78, 0x5e]), Buffer.from('hello world binary data that is not zlib')]), { Type: 'EmbeddedFile' }));
    assert.equal((await F.inspect(Buffer.from(await d.save()), 'f.pdf')).kind, 'flat');
    const d2 = await L.PDFDocument.create(); d2.addPage();
    const px = Buffer.alloc(10000, 0x80); px[0] = 0x78; px[1] = 0x9c;
    d2.context.register(d2.context.flateStream(px, { Type: 'XObject', Subtype: 'Image', Width: 100, Height: 100, ColorSpace: 'DeviceGray', BitsPerComponent: 8 }));
    assert.equal((await F.inspect(Buffer.from(await d2.save()), 'f.pdf')).kind, 'flat');
  });
});
