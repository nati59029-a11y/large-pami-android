'use strict';
// דף אכיל (7.12.2026) – כיתובים בדפים שהשרת מצייר: app-source/www/edb-text.js (משותף לאפליקציה ולשרת), העותק functions/lib/edb-text.js,
// הגופנים assets/edb-fonts, ו-tile / page ב-functions/edb-mail.js. בלי אמולטור.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const WWW = path.join(__dirname, '..', '..', 'app-source', 'www'), FN = path.join(__dirname, '..', 'functions');
const ET = require(path.join(WWW, 'edb-text.js'));
const EC = require(path.join(WWW, 'edb-print.js'));
const E = require('../functions/lib/edb-mail.js');
const sharp = require('../functions/node_modules/sharp');
const { createCanvas } = require('../functions/node_modules/@napi-rs/canvas');
const EMC = require('../functions/edb-mail.js')._core;

describe('דף אכיל – קוד הכיתובים המשותף', () => {
  it('העותק בשרת (functions/lib/edb-text.js) זהה בדיוק לקובץ של האפליקציה', () => {
    assert.equal(fs.readFileSync(path.join(FN, 'lib', 'edb-text.js'), 'utf8'), fs.readFileSync(path.join(WWW, 'edb-text.js'), 'utf8'));
  });
  it('הגופנים בשרת (assets/edb-fonts) – אותם קבצים כמו באפליקציה: 3 גופנים × עברית / לטינית × 400 / 700', () => {
    const L = fs.readdirSync(path.join(FN, 'assets', 'edb-fonts')).filter((f) => f.endsWith('.woff2'));
    assert.equal(L.length, 12);
    for (const f of L) assert.ok(fs.readFileSync(path.join(FN, 'assets', 'edb-fonts', f)).equals(fs.readFileSync(path.join(WWW, 'fonts', f))), f);
  });
  it('visual (סדר האותיות בקשת) – EdbCore.visual מחזיר את אותה תוצאה כמו EdbText.visual', () => {
    for (const s of ['מזל טוב', 'שנה 2027 טובה', 'Happy 40', 'דנה בת 3!', '']) assert.deepEqual(EC.visual(s), ET.visual(s));
    assert.deepEqual(ET.visual('אב 12'), ['1', '2', ' ', 'ב', 'א']);
  });
  it('txNorm בשרת – אותם ערכים כמו normT באפליקציה (בכיתוב תקין), וגבולות', () => {
    const cases = [
      { s: 'מזל טוב', f: 'Assistant', b: true, sz: 12, col: '#FF0000', ol: '#000000', ow: 2, sh: true, x: 0.3, y: 0.7, arc: 'ft', k: 70, r: 15, rs: [{ a: 0, b: 3, c: '#00ff00' }] },
      { s: 'abc', sz: 999, ow: 50, x: 9, y: -9, r: 400, arc: 'top', rs: [{ a: -2, b: 99, c: '#123456' }, { a: 2, b: 1, c: '#111111' }, { a: 0, b: 1, c: 'red' }] },
      { s: 'x'.repeat(80), f: 'IBM Plex Sans Hebrew', arc: 'bad', k: 5 },
    ];
    for (const t of cases) assert.deepEqual(EMC.txNorm(t), EC.normT(t));
    assert.equal(EMC.txNorm({ s: '   ' }), null);
    assert.equal(EMC.txNorm(null), null);
    assert.equal(EMC.txNorm({ s: 'a', f: 'Comic Sans' }).f, 'Rubik', 'רק הגופנים המקומיים');
    assert.equal(EMC.txOf({ tx: Array.from({ length: 20 }, () => ({ s: 'a' })) }).length, 12);
  });
});

// משבצת עם תמונה בצבע אחד: מה שהשרת מצייר (tile) מול ציור ישיר של אותה פונקציה משותפת על קנבס (כמו EdbEdit.draw בהדפסה)
describe('דף אכיל – כיתובים במשבצת שהשרת מצייר', () => {
  const BLUE = [32, 64, 208], DPI = 300, BL = E.PG.bl;
  const near = (a, b, d) => a.every((v, i) => Math.abs(v - b[i]) <= (d || 40));
  const TX = [
    { s: 'מזל טוב', f: 'Rubik', b: true, sz: 9, col: '#ff0000', ol: '#000000', ow: 0, sh: false, x: 0.5, y: 0.5, arc: '', rs: [{ a: 0, b: 3, c: '#00ff00' }] },
    { s: 'שנה טובה', f: 'IBM Plex Sans Hebrew', b: true, sz: 7, col: '#ffff00', ol: '#000000', ow: 3, sh: true, x: 0.5, y: 0.25, arc: '', r: 90 },
    { s: 'חג שמח', f: 'Assistant', b: true, sz: 7, col: '#ffffff', ol: '#000000', ow: 2, sh: false, x: 0.5, y: 0.8, arc: 'fb', k: 60 },
    { s: 'לארג׳ פעמי', f: 'Rubik', b: false, sz: 6, col: '#ffffff', ol: '#000000', ow: 2, sh: true, x: 0.5, y: 0.5, arc: 'top' },
  ];
  const q = { w: 80, h: 80, sh: 'c' };
  async function raw(buf) { const { data, info } = await sharp(buf).flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true }); return { data, info }; }
  async function both(tx) {
    const img = await sharp({ create: { width: 800, height: 800, channels: 3, background: { r: BLUE[0], g: BLUE[1], b: BLUE[2] } } }).png().toBuffer();
    const d = { f: 0, x: 0, y: 0, rot: 0, tx };
    const srv = await raw(await EMC.tile(img, { w: 800, h: 800 }, q, d, DPI));
    // הציור הצפוי: רקע כחול, הכיתובים באותה פונקציה (EdbText.all), חיתוך לעיגול + גלישה, לבן מחוץ לו
    const W = srv.info.width, H = srv.info.height, ppm = W / (q.w + 2 * BL), c = createCanvas(W, H), g = EMC.txFonts(c.getContext('2d'));
    g.fillStyle = 'rgb(' + BLUE.join(',') + ')'; g.fillRect(0, 0, W, H);
    ET.all(g, tx, { ox: BL * ppm, oy: BL * H / (q.h + 2 * BL), ppm, shape: 'c' }, q.w * ppm, q.h * ppm);
    g.globalCompositeOperation = 'destination-in'; g.beginPath(); g.arc(BL * ppm + q.w * ppm / 2, BL * H / (q.h + 2 * BL) + q.h * ppm / 2, q.w * ppm / 2 + BL * ppm, 0, Math.PI * 2); g.fill();
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    const exp = await raw(c.toBuffer('image/png'));
    return { srv, exp, ppm, W, H };
  }
  it('עברית, צבע לחלק מהטקסט, סיבוב, קשת חופשית וקשת לאורך שפת העיגול – כמו הציור של הפונקציה המשותפת, והצבעים במקומות הצפויים', async () => {
    const { srv, exp, ppm, W, H } = await both(TX);
    assert.equal(srv.info.width, exp.info.width); assert.equal(srv.info.height, exp.info.height);
    // השוואה בתוך קו החיתוך בלבד: בגלישה (1.5 מ"מ) השרת ממלא את התמונה רק עד המשבצת (התנהגות קיימת של tile, לא קשורה לכיתובים)
    let diff = 0, big = 0, n = 0;
    const R0 = (q.w / 2) * ppm - 2, C0 = W / 2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (Math.hypot(x + 0.5 - C0, y + 0.5 - C0) > R0) continue;
      const i = (y * W + x) * 3;
      for (let k = 0; k < 3; k++) { const v = Math.abs(srv.data[i + k] - exp.data[i + k]); diff += v; if (v > 60) big++; n++; }
    }
    assert.ok(diff / n < 0.5, 'הפרש ממוצע לפיקסל: ' + (diff / n).toFixed(3));
    assert.ok(big / n < 0.001, 'פיקסלים שונים מאוד: ' + big);
    // בדיקות מקום: ספירת צבעים באזור
    const cnt = (x0, y0, x1, y1, col, tol) => { let n = 0; for (let y = Math.round(y0); y < y1; y++) for (let x = Math.round(x0); x < x1; x++) { const i = (y * W + x) * 3; if (near([srv.data[i], srv.data[i + 1], srv.data[i + 2]], col, tol)) n++; } return n; };
    const ox = BL * ppm, mm = (v) => ox + v * ppm, cx = mm(40), cy = mm(40);
    // שורה אמצעית "מזל טוב": "מזל" (שלוש האותיות הראשונות, בצד ימין) ירוק, "טוב" (משמאל) אדום
    assert.ok(cnt(cx, cy - 4 * ppm, cx + 20 * ppm, cy + 4 * ppm, [0, 255, 0], 60) > 300, 'ירוק בצד ימין של השורה האמצעית');
    assert.ok(cnt(cx - 20 * ppm, cy - 4 * ppm, cx, cy + 4 * ppm, [255, 0, 0], 60) > 300, 'אדום בצד שמאל של השורה האמצעית');
    assert.equal(cnt(cx - 20 * ppm, cy - 4 * ppm, cx, cy + 4 * ppm, [0, 255, 0], 60), 0, 'אין ירוק בצד שמאל');
    // שורה מסובבת ב-90°: צהוב בעמודה צרה וגבוהה סביב (40, 20) מ"מ, ולא לרוחב
    assert.ok(cnt(cx - 3 * ppm, mm(20) - 12 * ppm, cx + 3 * ppm, mm(20) + 12 * ppm, [255, 255, 0], 60) > 300, 'צהוב לאורך (מסובב)');
    assert.equal(cnt(cx - 25 * ppm, mm(20) - 2 * ppm, cx - 8 * ppm, mm(20) + 2 * ppm, [255, 255, 0], 60), 0, 'אין צהוב לרוחב');
    // לבן: קשת חופשית למטה סביב 64 מ"מ (y 0.8), וקשת השפה למעלה ליד קצה העיגול
    assert.ok(cnt(cx - 15 * ppm, mm(58), cx + 15 * ppm, mm(70), [255, 255, 255], 30) > 200, 'לבן בקשת התחתונה');
    assert.ok(cnt(cx - 15 * ppm, mm(1), cx + 15 * ppm, mm(9), [255, 255, 255], 30) > 200, 'לבן בקשת השפה העליונה');
    assert.ok(near([srv.data[(Math.round(mm(1)) * W + Math.round(mm(1))) * 3], srv.data[(Math.round(mm(1)) * W + Math.round(mm(1))) * 3 + 1], srv.data[(Math.round(mm(1)) * W + Math.round(mm(1))) * 3 + 2]], [255, 255, 255], 2), 'פינה מחוץ לעיגול – לבן');
    assert.equal(H, W);
  });
  it('משקל הגופן: רגיל (400) ומודגש (700) יוצאים שונים בכל אחד משלושת הגופנים (בשרת – שם נפרד לכל קובץ משקל)', () => {
    EMC.canvas();
    const g = EMC.txFonts(createCanvas(10, 10).getContext('2d'));
    for (const f of ['Rubik', 'IBM Plex Sans Hebrew', 'Assistant']) {
      const w = (b) => { ET.tStyle(g, { f, b }, 50); return g.measureText('מזל טוב abc').width; };
      assert.notEqual(w(false), w(true), f);
      g.font = '400 50px "NoSuchFont",Arial'; const fb = g.measureText('מזל טוב abc').width; ET.tStyle(g, { f, b: false }, 50);
      assert.notEqual(g.measureText('מזל טוב abc').width, fb, f + ' – הגופן עצמו ולא גופן חלופי');
    }
  });
  it('בלי כיתובים (אין tx / tx ריק / שורות ריקות) – אותה משבצת בדיוק', async () => {
    const img = await sharp({ create: { width: 640, height: 480, channels: 3, background: '#d02020' } }).jpeg().toBuffer();
    const qr = { w: 60, h: 40, sh: 'r' };
    const a = await EMC.tile(img, { w: 640, h: 480 }, qr, { f: 0, x: 0.1, y: 0, rot: 0 }, DPI);
    for (const tx of [[], [{ s: '' }, { s: '   ' }, null]]) assert.ok(a.equals(await EMC.tile(img, { w: 640, h: 480 }, qr, { f: 0, x: 0.1, y: 0, rot: 0, tx }, DPI)));
  });
  it('דף A4 עם כיתובים (page) – עובר, ושמור לצפייה כשמוגדר EDB_TEXT_SHOT', async () => {
    const red = await sharp({ create: { width: 1200, height: 900, channels: 3, background: '#d07020' } }).jpeg().toBuffer();
    const blue = await sharp({ create: { width: 600, height: 1200, channels: 3, background: '#2040d0' } }).png().toBuffer();
    const ims = [{ w: 1200, h: 900 }, { w: 600, h: 1200 }];
    const L = E.srvDraft({ st: 'ok', items: [{ f: 0, sh: 'c', w: 80, h: 80, n: 4 }, { f: 1, sh: 'r', w: 120, h: 60, n: 1 }] }, ims);
    L.ds[0].tx = TX;
    L.ds[1].tx = [{ s: 'Happy 40 שמח', f: 'Rubik', b: true, sz: 10, col: '#ffffff', ol: '#000000', ow: 3, sh: true, x: 0.5, y: 0.5, rs: [{ a: 6, b: 8, c: '#ffd700' }] }];
    const r = await EMC.page(L.pages[0], L.ds, [red, blue], ims, DPI, {});
    assert.equal(r.w, 2480); assert.equal(r.h, 3508);
    if (process.env.EDB_TEXT_SHOT) { fs.mkdirSync(process.env.EDB_TEXT_SHOT, { recursive: true }); fs.writeFileSync(path.join(process.env.EDB_TEXT_SHOT, 'page-300dpi.png'), r.png); fs.writeFileSync(path.join(process.env.EDB_TEXT_SHOT, 'page-preview.jpg'), r.jpg); }
  });
});
