'use strict';
// המזכירה ממלאת טפסים – סבב 5 (29.11.2026): lib/sec-form-safe.js – כל פתיחה של PDF / תמונה מבחוץ בתהליך ילד מוגבל.
// כל העקיפות מכל סבבי הבדיקה נדחות – גם כשהסריקה המקדימה כבויה (noScan, בדיקות בלבד), כלומר ההגבלות על התהליך לבדן עוצרות;
// תהליך הבדיקה (במקום השרת) לא עובר 300MB; קבצים תקינים עדיין נקראים וממולאים. חלק מ-test:multibiz.
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const fs = require('node:fs');
const cp = require('node:child_process');
const path = require('node:path');
const FN = path.join(__dirname, '..', 'functions');
const S = require(path.join(FN, 'lib', 'sec-form-safe.js'));
const L = require(path.join(FN, 'node_modules', 'pdf-lib'));

// דחיסה בזרם של n בתים של רווחים – בלי להחזיק n בזיכרון של תהליך הבדיקה
async function deflateN(n) {
  const d = zlib.createDeflate({ level: 9 }), parts = [], chunk = Buffer.alloc(1024 * 1024, 0x20);
  d.on('data', (x) => parts.push(x));
  const done = new Promise((ok) => d.on('end', ok));
  for (let left = n; left > 0; left -= chunk.length) if (!d.write(left >= chunk.length ? chunk : chunk.subarray(0, left))) await new Promise((ok) => d.once('drain', ok));
  d.end(); await done;
  return Buffer.concat(parts);
}
const BIG = 600 * 1024 * 1024;
function pdfWith(data, dict, kw) {
  const head = '%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>\nendobj\n' +
    '4 0 obj\n<< ' + dict + ' /Length ' + data.length + ' >>\n' + (kw || 'stream\n');
  return Buffer.concat([Buffer.from(head, 'latin1'), data, Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R /Size 5 >>\n%%EOF\n', 'latin1')]);
}

let peak = 0;
const iv = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 10);
after(() => clearInterval(iv));

describe('sec-form-safe: פצצות דחיסה – כל העקיפות מכל הסבבים', () => {
  let cases;
  it('הכנת הקבצים', async () => {
    const z = await deflateN(BIG), zz = zlib.deflateSync(z), zzz = zlib.deflateSync(zz);
    const os = '/Type /ObjStm /N 1 /First 4';
    cases = {
      'סבב 1: זרם אובייקטים רגיל': pdfWith(z, os + ' /Filter /FlateDecode'),
      'סבב 2: מילון ארוך': pdfWith(z, os + ' /Pad (' + 'x'.repeat(5000) + ') /Filter /FlateDecode'),
      'סבב 2: obj מזויף': pdfWith(z, '/Type /ObjStm /F (9 0 obj) /N 1 /First 4 /Filter /FlateDecode'),
      'סבב 2: הערה בין /Type לשם': pdfWith(z, '/Type %c\n /ObjStm /N 1 /First 4 /Filter /FlateDecode'),
      'סבב 3: שרשרת של 2 מסננים': pdfWith(zz, os + ' /Filter [/FlateDecode /FlateDecode]'),
      'סבב 3: שרשרת של 3 מסננים': pdfWith(zzz, os + ' /Filter [/FlateDecode /FlateDecode /FlateDecode]'),
      'סבב 3: stream + רווח + CRLF': pdfWith(z, os + ' /Filter /FlateDecode', 'stream \r\n'),
    };
    for (const b of Object.values(cases)) assert.ok(b.length < 2 * 1024 * 1024);
  });
  for (const noScan of [false, true]) {
    it((noScan ? 'בלי הסריקה המקדימה (רק הגבלות התהליך)' : 'עם הסריקה המקדימה') + ': כולן big; תהליך האב מתחת ל-300MB', async () => {
      for (const [k, b] of Object.entries(cases)) {
        const t0 = Date.now();
        const r = await S.inspect(b, 'f.pdf', { noScan });
        assert.equal(r.why, 'big', k + ' ' + JSON.stringify(r) + ' ' + JSON.stringify(S.last));
        assert.ok(Date.now() - t0 < 10000, k);
        assert.ok(S.last.peakMb < S.LIM.rssMb + 150, k + ' ילד: ' + S.last.peakMb + 'MB');
        await assert.rejects(S.fill(b, 'flat', [], {}, { noScan }), (e) => e.reason === 'big', k);
      }
      assert.ok(peak < 300 * 1024 * 1024, 'תהליך האב: ' + (peak >> 20) + 'MB');
    });
  }
});

describe('sec-form-safe: קבצים תקינים ותקלות', () => {
  it('AcroForm בעברית: inspect + fill דרך התהליך הנפרד; דף תשובות; תמונה', async () => {
    const d = await L.PDFDocument.create();
    const p = d.addPage([595.28, 841.89]);
    d.getForm().createTextField('biz_name').addToPage(p, { x: 300, y: 760, width: 250, height: 20 });
    const buf = Buffer.from(await d.save());
    const ins = await S.inspect(buf, 'f.pdf');
    assert.equal(ins.kind, 'acro'); assert.equal(ins.fields[0].id, 'biz_name');
    const r = S.resolve(ins.fields, S.cleanMap({ biz_name: { refs: ['card.bn'], conf: 0.9 } }, ins.fields), { card: { bn: 'לארג׳ פעמי' } }, {});
    const out = await S.fill(buf, 'acro', r.fields, {});
    assert.ok(Buffer.isBuffer(out.pdf)); assert.deepEqual(out.wrote, ['biz_name']);
    assert.ok(!/\/AcroForm/.test(out.pdf.toString('latin1')));
    assert.equal((await L.PDFDocument.load(out.pdf)).getPageCount(), 1);
    const a = await S.answers(null, [{ q: 'שם העסק', a: 'לארג׳ פעמי' }], {});
    assert.ok(Buffer.isBuffer(a) && a.subarray(0, 5).toString() === '%PDF-');
    const png = zlib.deflateSync(Buffer.from([0, 200, 160, 40]));
    const crcT = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcT[n] = c >>> 0; }
    const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const chunk = (t, x) => { const l = Buffer.alloc(4); l.writeUInt32BE(x.length); const td = Buffer.concat([Buffer.from(t), x]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ih = Buffer.alloc(13); ih.writeUInt32BE(1, 0); ih.writeUInt32BE(1, 4); ih[8] = 8; ih[9] = 2;
    const img = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IDAT', png), chunk('IEND', Buffer.alloc(0))]);
    assert.equal((await S.inspect(img, 'a.png')).kind, 'img');
    assert.equal((await L.PDFDocument.load((await S.fill(img, 'img', [], {})).pdf)).getPageCount(), 1);
  });
  it('פסק זמן → big; קובץ פגום → bad; קריאות במקביל עוברות בתור', async () => {
    const d = await L.PDFDocument.create(); d.addPage();
    const buf = Buffer.from(await d.save());
    const ms = S.LIM.ms;
    S.LIM.ms = 1;
    try { assert.equal((await S.inspect(buf, 'f.pdf')).why, 'big'); assert.equal(S.last.why, 'time'); } finally { S.LIM.ms = ms; }
    assert.equal((await S.inspect(Buffer.from('%PDF-1.7\nזבל'), 'f.pdf')).why, 'bad');
    await assert.rejects(S.fill(Buffer.from('%PDF-1.7\nזבל'), 'flat', [], {}), (e) => e.reason === 'bad');
    const rs = await Promise.all([1, 2, 3].map(() => S.inspect(buf, 'f.pdf')));
    assert.deepEqual(rs.map((r) => r.kind), ['flat', 'flat', 'flat']);
    assert.equal((await S.inspect('not a buffer')).why, 'bad');
  });
});

describe('sec-form-safe: סבב 6 – תור, כשל סגור, שומר זיכרון בילד', () => {
  let bomb;
  it('הכנה', async () => { bomb = pdfWith(await deflateN(BIG), '/Type /ObjStm /N 1 /First 4 /Filter /FlateDecode'); });
  it('תור: עד 3 ממתינים; הקריאה הבאה נדחית מיד כ"עסוק"; מועד אחרון שעבר בזמן ההמתנה – לא מופעל', async () => {
    const run = [0, 1, 2, 3].map(() => S.inspect(bomb, 'f.pdf', { noScan: true })); // 1 רץ + 3 ממתינים
    const t0 = Date.now();
    assert.equal((await S.inspect(bomb, 'f.pdf', { noScan: true })).why, 'busy');
    await assert.rejects(S.fill(bomb, 'flat', [], {}), (e) => e.reason === 'busy');
    assert.ok(Date.now() - t0 < 200, 'נדחה מיד');
    const rs = await Promise.all(run);
    assert.deepEqual(rs.map((r) => r.why), ['big', 'big', 'big', 'big']);
    const slow = [0, 1].map(() => S.inspect(bomb, 'f.pdf', { noScan: true }));
    const late = S.inspect(bomb, 'f.pdf', { deadline: Date.now() + 300 }); // תורו יגיע אחרי שהמועד עבר
    assert.equal((await late).why, 'busy');
    await Promise.all(slow);
    const d = await L.PDFDocument.create(); d.addPage();
    assert.equal((await S.inspect(Buffer.from(await d.save()), 'f.pdf')).kind, 'flat'); // השירות ממשיך
  });
  it('כשל סגור: אי אפשר לקרוא את הזיכרון של הילד → נהרג, bad, ונרשם ביומן', async () => {
    const d = await L.PDFDocument.create(); d.addPage();
    const ok = Buffer.from(await d.save());
    S._t.rss = () => 0;
    try {
      assert.equal((await S.inspect(bomb, 'f.pdf', { noScan: true })).why, 'bad');
      assert.equal(S.last.why, 'noproc');
    } finally { S._t.rss = null; }
    assert.equal((await S.inspect(ok, 'f.pdf')).kind, 'flat');
  });
  it('אב חסום (לולאה סינכרונית של 1.5 שניות): הילד נעצר בעצמו מתחת לתקרה', async () => {
    let samp = null, file = null;
    const hasPgrep = (() => { try { cp.execFileSync('pgrep', ['-V'], { stdio: 'ignore' }); return true; } catch (e) { return false; } })();
    if (hasPgrep) { // דוגם חיצוני: שיא ה-RSS של תהליכי הילד של הבדיקה (האב חסום ולא יכול לדגום)
      file = path.join(require('node:os').tmpdir(), 'secform-peak-' + process.pid);
      fs.writeFileSync(file, '0');
      samp = cp.spawn('bash', ['-c', 'm=0; while kill -0 ' + process.pid + ' 2>/dev/null; do for p in $(pgrep -P ' + process.pid + '); do r=$(awk \'/VmRSS/{print $2}\' /proc/$p/status 2>/dev/null); [ -n "$r" ] && [ "$r" -gt "$m" ] && m=$r && echo $m > ' + file + '; done; sleep 0.005; done'], { stdio: 'ignore' });
      await new Promise((ok) => setTimeout(ok, 200));
    }
    try {
      const p = S.inspect(bomb, 'f.pdf', { noScan: true });
      await new Promise((ok) => setTimeout(ok, 30));
      const e = Date.now() + 1500; while (Date.now() < e) { /* חסימה */ }
      assert.equal((await p).why, 'big');
      assert.ok(['exit:SIGKILL', 'rss'].includes(S.last.why), S.last.why);
      if (file) { const kb = Number(fs.readFileSync(file, 'utf8')); assert.ok(kb > 0 && kb / 1024 < S.LIM.rssMb + 100, 'שיא הילד: ' + (kb >> 10) + 'MB'); }
    } finally { if (samp) samp.kill(); if (file) fs.rmSync(file, { force: true }); }
  });
  it('רק sec-form-safe.js ו-sec-form-worker.js טוענים את sec-form.js', () => {
    const files = [];
    const walk = (d) => { for (const n of fs.readdirSync(d)) { const f = path.join(d, n); if (n === 'node_modules') continue; if (fs.statSync(f).isDirectory()) walk(f); else if (n.endsWith('.js')) files.push(f); } };
    walk(FN);
    const bad = files.filter((f) => !/sec-form-(safe|worker)\.js$/.test(f) && /require\(\s*['"][./a-z-]*\/sec-form(\.js)?['"]\s*\)/.test(fs.readFileSync(f, 'utf8')));
    assert.deepEqual(bad.map((f) => path.relative(FN, f)), []);
  });
});
