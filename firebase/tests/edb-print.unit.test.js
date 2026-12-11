'use strict';
// הדפסת דף אכיל (26.11.2026) – app-source/www/edb-print.js, החלק הטהור (EdbCore): בלי אמולטור ובלי דפדפן.
// פריסות A4 (עיגולים / ריבועים 6/12/24/36, A5×2, A4 מלא, גודל חופשי), מד איכות DPI, PDF בגודל A4 בדיוק, חשבון הכיול.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const WWW = path.resolve(__dirname, '..', '..', 'app-source', 'www');
const EC = require(path.join(WWW, 'edb-print.js'));
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= (e || 0.01), (m || '') + ` ${a} ≠ ${b}`);
// כל הפריטים בתוך השוליים, בלי חפיפה, ורווח של 3 מ"מ לפחות ביניהם
function sane(L) {
  const m = EC.PG.m - 1e-6;
  for (const q of L.slots) { assert.ok(q.x >= m && q.y >= m && q.x + q.w <= 210 - m && q.y + q.h <= 297 - m, 'בתוך השוליים ' + JSON.stringify(q)); }
  for (let i = 0; i < L.slots.length; i++) for (let j = i + 1; j < L.slots.length; j++) {
    const a = L.slots[i], b = L.slots[j], gx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w)), gy = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
    assert.ok(Math.max(gx, gy) >= 3 - 1e-6, `רווח בין ${i} ל-${j}`);
  }
}

describe('edb-print – פריסות A4', () => {
  const EXP = { 6: [2, 3, 93.67], 12: [3, 4, 64.67], 24: [4, 6, 45.33], 36: [6, 6, 30.83] }; // ריבועים: רשת מסודרת; עיגולים 36/48 – ראו "מילוי הדף" למטה
  for (const sh of ['c', 's']) for (const n of [6, 12, 24, 36]) {
    if (sh === 'c' && n === 36) continue;
    it(`${sh === 'c' ? 'עיגולים' : 'ריבועים'} ${n}: רשת ${EXP[n][0]}×${EXP[n][1]}, ${EXP[n][2]} מ"מ`, () => {
      const L = EC.layout(sh + n);
      assert.equal(L.shape, sh); assert.equal(L.n, n); assert.equal(L.slots.length, n);
      assert.equal(L.cols, EXP[n][0]); assert.equal(L.rows, EXP[n][1]);
      near(L.w, EXP[n][2], 0.01); assert.equal(L.w, L.h);
      sane(L);
    });
  }
  it('הרשת הנבחרת היא הגדולה ביותר מכל האפשרויות (בפריסות הקבועות – מבין הרשתות המלאות, בלי שורה חלקית)', () => {
    for (const n of [6, 12, 24, 36]) {
      const b = EC.fitGrid(n), f = EC.fitGrid(n, 0, 0, null, true);
      assert.equal(f.cols * f.rows, n, `${n}: רשת מלאה`);
      for (let c = 1; c <= n; c++) {
        const r = Math.ceil(n / c), s = Math.min((200 - (c - 1) * 3) / c, (287 - (r - 1) * 3) / r);
        assert.ok(s <= b.s + 1e-9);
        if (c * r === n) assert.ok(s <= f.s + 1e-9);
      }
      const L = EC.layout('s' + n); assert.equal(L.cols * L.rows, n, `s${n}: אין משבצות ריקות`);
    }
    assert.deepEqual([EC.fitGrid(36).cols, EC.fitGrid(36).rows], [5, 8], 'בלי full – עדיין 5×8 (לגודל חופשי ולבדיקה)');
    assert.deepEqual([EC.fitGrid(7, 0, 0, null, true).cols, EC.fitGrid(7, 0, 0, null, true).rows].sort(), [1, 7], 'מספר ראשוני – רשת מלאה 1×7');
  });
  it('A5 ×2: שני חלקים 200×142 מ"מ, אחד מתחת לשני; A4 מלא: 200×287', () => {
    const L = EC.layout('a5');
    assert.equal(L.n, 2); assert.equal(L.shape, 'r'); near(L.w, 200); near(L.h, 142);
    near(L.slots[0].y, 5); near(L.slots[1].y, 5 + 142 + 3); sane(L);
    const F = EC.layout('full'); assert.equal(F.n, 1); near(F.w, 200); near(F.h, 287); near(F.slots[0].x, 5); near(F.slots[0].y, 5);
  });
  it('מילוי הדף: לכל פריסה – כמות מדויקת, בתוך השוליים, רווח ≥3 מ"מ בין כל זוג, והדף "מלא" (≥95% מהשטח המותר)', () => {
    const before = { c6: 93.67, c12: 64.67, c24: 45.33, c36: 30.83, s6: 93.67, s12: 64.67, s24: 45.33, s36: 30.83 };
    for (const sh of ['c', 's']) for (const n of [6, 12, 24, 36, 48]) {
      const L = EC.layout(sh + n), S = L.slots, d = L.w, e = 1e-6;
      assert.equal(L.n, n); assert.equal(S.length, n, sh + n + ': כמות');
      if (before[sh + n]) assert.ok(d >= before[sh + n] - 0.01, sh + n + ': לא קטן מהקודם');
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const q of S) { assert.ok(q.x >= 5 - e && q.y >= 5 - e && q.x + q.w <= 205 + e && q.y + q.h <= 292 + e, sh + n + ': בתוך השוליים'); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x + q.w); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y + q.h); }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        const a = S[i], b = S[j]; let gap;
        if (sh === 'c') gap = Math.hypot(a.x - b.x, a.y - b.y) - d;
        else gap = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) - d;
        assert.ok(gap >= 3 - 1e-6, `${sh}${n}: רווח ${gap.toFixed(3)} בין ${i} ל-${j}`);
      }
      assert.ok((x1 - x0) / 200 >= 0.95 && (y1 - y0) / 287 >= 0.95, `${sh}${n}: הדף מלא (${(x1 - x0).toFixed(1)}×${(y1 - y0).toFixed(1)})`);
    }
    assert.equal(EC.layout('s36').st || 0, 0); assert.equal(EC.layout('s48').st || 0, 0);
    assert.ok(EC.layout('c36').st); near(EC.layout('c36').w, 37.6, 0.05);
    assert.equal(EC.laySz(EC.layout('c36')), 'קוטר 3.8 ס"מ'.replace('3.8', EC.cm(EC.layout('c36').w)));
    assert.ok(!EC.layout('c48').st); near(EC.layout('c48').w, 30.83, 0.01); assert.equal(EC.layout('c48').cols * EC.layout('c48').rows, 48);
  });
  it('36 עיגולים (ישן): place – שורה אחרונה חלקית עדיין ממורכזת (5×8 עם פריט אחד בשורה האחרונה)', () => {
    const L = EC.layout('c36');
    const P = EC.place(5, 8, 33.25, 33.25, 36), last = P[35];
    near(last.x + last.w / 2, 105, 0.001);
  });
  it('גודל חופשי: הכמות מחושבת לבד; גדול מדי = 0 ולא נשבר', () => {
    const L = EC.layout('cu', { sh: 'c', w: 50 }); // (200+3)/53 = 3, (287+3)/53 = 5
    assert.equal(L.cols, 3); assert.equal(L.rows, 5); assert.equal(L.n, 15); sane(L);
    const R = EC.layout('cu', { sh: 'r', w: 90, h: 40 }); assert.equal(R.n, 2 * 6); assert.equal(R.shape, 'r'); sane(R);
    const B = EC.layout('cu', { sh: 's', w: 200 }); assert.equal(B.n, 1);
    assert.match(EC.layTxt(EC.layout('c12')), /12 עיגולים בקוטר 6\.5 ס"מ/);
    // סבב 2: הגדלים בכפתורים ובשורת הסיכום – בס"מ, ספרה אחת
    assert.equal(EC.laySz(EC.layout('c12')), 'קוטר 6.5 ס"מ'); assert.equal(EC.laySz(EC.layout('s36')), 'צלע 3.1 ס"מ');
    assert.equal(EC.laySz(EC.layout('s24')), 'צלע 4.5 ס"מ'); assert.equal(EC.laySz(EC.layout('full')), '20.0×28.7 ס"מ');
    assert.equal(EC.laySz(EC.layout('a5')), '20.0×14.2 ס"מ'); assert.match(EC.layTxt(EC.layout('a5')), /2 חלקים של 20\.0×14\.2 ס"מ/);
  });
});

describe('edb-print – איכות (DPI)', () => {
  it('DPI אפקטיבי: תמונה שממלאת משבצת', () => {
    assert.equal(EC.dpi(3000, 3000, 25.4 * 10, 25.4 * 10, 1, 0), 300);
    assert.equal(EC.dpi(3000, 3000, 25.4 * 10, 25.4 * 10, 2, 0), 150); // זום פי 2 = חצי
    assert.equal(EC.dpi(4000, 2000, 25.4 * 10, 25.4 * 10, 1, 0), 200); // הצד הקצר קובע (cover)
    assert.equal(EC.dpi(2000, 4000, 25.4 * 20, 25.4 * 10, 1, 90), 200); // סיבוב 90 – הצדדים מתחלפים
    assert.equal(EC.dpi(0, 100, 10, 10, 1, 0), 0);
  });
  it('דירוג: ירוק ≥250, צהוב 150–249, אדום <150', () => {
    assert.deepEqual(EC.grade(250), { c: 'g', t: 'מצוין' });
    assert.deepEqual(EC.grade(249), { c: 'y', t: 'סביר' });
    assert.deepEqual(EC.grade(150), { c: 'y', t: 'סביר' });
    assert.deepEqual(EC.grade(149), { c: 'r', t: 'תצא מטושטשת' });
  });
  it('הקטנה בטעינה – עד 4000 בצד הארוך; רינדור PDF – 450 לאינץ\' ולא מעבר ל-4000', () => {
    assert.deepEqual(EC.fitCap(8000, 6000), { w: 4000, h: 3000 });
    assert.deepEqual(EC.fitCap(1200, 900), { w: 1200, h: 900 });
    const s = EC.pdfScale(595, 842, 64.67, 64.67); near(595 * s, 64.67 / 25.4 * 600, 0.01); // 28.11: 600 DPI
    assert.ok(Math.max(595, 842) * EC.pdfScale(595, 842, 200, 287) <= 4000 + 1e-6);
  });
});

describe('edb-print – PDF', () => {
  const jpg = new Uint8Array([0xFF, 0xD8, 0xFF, 0xD9]);
  it('כותרת PDF, עמוד אחד, MediaBox בדיוק 595.28×841.89, תמונת JPEG, xref תקין', () => {
    const L = EC.layout('c12');
    const pg = { imgs: [{ w: 800, h: 800, jpg }], draws: L.slots.map((q) => ({ i: 0, x: q.x - 1.5, y: q.y - 1.5, w: q.w + 3, h: q.h + 3 })), cuts: L.slots.map((q) => ({ c: true, ...q })), cal: EC.CAL0 };
    const u = EC.mkPdf(pg), s = Buffer.from(u).toString('latin1');
    assert.ok(s.startsWith('%PDF-1.4\n')); assert.ok(s.trimEnd().endsWith('%%EOF'));
    assert.match(s, /\/Type \/Pages \/Count 1 /);
    assert.match(s, /\/MediaBox \[0 0 595\.28 841\.89\]/);
    assert.match(s, /\/PrintScaling \/None/);
    assert.match(s, /\/Width 800 \/Height 800 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length 4 /);
    assert.equal((s.match(/\/Im0 Do/g) || []).length, 12); // 12 משבצות, תמונה אחת משותפת
    assert.equal((s.match(/ c h S/g) || []).length, 12); // 12 קווי חיתוך עגולים
    // xref: כל היסט מצביע על "n 0 obj"
    const xr = +s.match(/startxref\n(\d+)/)[1]; assert.ok(s.slice(xr).startsWith('xref'));
    const offs = [...s.slice(xr).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => +m[1]);
    offs.forEach((o, i) => assert.ok(s.slice(o).startsWith((i + 1) + ' 0 obj'), 'היסט אובייקט ' + (i + 1)));
  });
  it('תמונה בלי איבוד (Flate): RGB גולמי דחוס, נפתח בחזרה לאותם בתים', () => {
    const zlib = require('node:zlib'), raw = Buffer.alloc(4 * 3 * 3); for (let i = 0; i < raw.length; i++) raw[i] = (i * 37) & 255;
    const u = EC.mkPdf({ imgs: [{ w: 4, h: 3, flate: new Uint8Array(zlib.deflateSync(raw)) }], draws: [{ i: 0, x: 0, y: 0, w: 10, h: 10 }] }), s = Buffer.from(u).toString('latin1');
    const m = s.match(/\/Width 4 \/Height 3 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/FlateDecode \/Length (\d+) >>\nstream\n/);
    assert.ok(m, 'מילון תמונה Flate'); const at = m.index + m[0].length;
    assert.deepEqual(zlib.inflateSync(Buffer.from(u.slice(at, at + +m[1]))), raw);
  });
  it('בלי קווי חיתוך – אין פקודות קו; ריבועים – re', () => {
    const L = EC.layout('s6');
    const a = Buffer.from(EC.mkPdf({ imgs: [{ w: 10, h: 10, jpg }], draws: [{ i: 0, x: 0, y: 0, w: 10, h: 10 }], cuts: [] })).toString('latin1');
    assert.ok(!/ S\n/.test(a));
    const b = Buffer.from(EC.mkPdf({ imgs: [], cuts: L.slots.map((q) => ({ c: false, ...q })) })).toString('latin1');
    assert.equal((b.match(/ re S/g) || []).length, 6);
  });
  it('מיקום: משבצת בפינה העליונה של הדף (מ"מ) → נקודות עם ציר y למעלה', () => {
    const s = Buffer.from(EC.mkPdf({ imgs: [{ w: 1, h: 1, jpg }], draws: [{ i: 0, x: 5, y: 5, w: 100, h: 50 }] })).toString('latin1');
    const K = 72 / 25.4, y = 841.89 - 55 * K;
    assert.ok(s.includes(`q ${Math.round(100 * K * 1000) / 1000} 0 0 ${Math.round(50 * K * 1000) / 1000} ${Math.round(5 * K * 1000) / 1000} ${Math.round(y * 1000) / 1000} cm /Im0 Do Q`));
  });
});

describe('edb-print – כיול', () => {
  it('קו של 100 מ"מ שנמדד 98 / 102 → קנה מידה 100/98, 100/102; צלב ב-21/18.5 → הזזה -1/+1.5', () => {
    const c = EC.calFrom(98, 102, 21, 18.5);
    near(c.sx, 100 / 98, 1e-9); near(c.sy, 100 / 102, 1e-9); near(c.ox, -1, 1e-9); near(c.oy, 1.5, 1e-9);
  });
  it('ערכים לא הגיוניים נחסמים; ריק = בלי שינוי', () => {
    const c = EC.calFrom(10, 0, 100, '');
    assert.equal(c.sx, 1.25); assert.equal(c.sy, 1); assert.equal(c.ox, -15); assert.equal(c.oy, 0);
    assert.deepEqual(EC.calNorm({ sx: 'x', sy: NaN }), { sx: 1, sy: 1, ox: 0, oy: 0 });
  });
  it('מיפוי: קנה מידה סביב מרכז הדף, הזזה במ"מ; מטריצת PDF מתאימה', () => {
    const cal = { sx: 1.02, sy: 0.98, ox: 2, oy: -1 }, m = EC.calMap(cal);
    near(m.e + m.a * 105, 105 + 2, 1e-9); near(m.f + m.d * 148.5, 148.5 - 1, 1e-9); // המרכז זז רק בהזזה
    near(m.a * 110 - m.a * 10, 102, 1e-9); // 100 מ"מ → 102
    const K = 72 / 25.4, xf = EC.calXf(cal), pt = (x, y) => [xf[0] * x * K + xf[4], xf[3] * (841.89 - y * K) + xf[5]];
    const [X, Y] = pt(30, 40); near(X, (m.e + m.a * 30) * K, 1e-6); near(Y, 841.89 - (m.f + m.d * 40) * K, 1e-6);
    assert.deepEqual(EC.calXf(EC.CAL0), [1, 0, 0, 1, 0, 0]);
    const s = Buffer.from(EC.mkPdf({ imgs: [], cal })).toString('latin1'); assert.match(s, /q 1\.02 0 0 0\.98 /);
  });
});

describe('edb-print – צבע וכיתוב', () => {
  it('רמות אוטומטיות מותחות 50..200 ל-0..255; בלי התאמות – הפיקסלים לא משתנים', () => {
    const d = new Uint8ClampedArray(400 * 4); for (let i = 0; i < 400; i++) { const v = 50 + Math.round(i * 150 / 399); d.set([v, v, v, 255], i * 4); }
    const lv = EC.levels(d); assert.ok(lv.lo[0] <= 51 && lv.hi[0] >= 199);
    const L = EC.luts(lv, true, 0, 0); assert.equal(L[0][lv.lo[0]], 0); assert.equal(L[0][lv.hi[0]], 255);
    const p = new Uint8ClampedArray([10, 120, 240, 255]); EC.adjust(p, EC.luts(null, false, 0, 0), 0); assert.deepEqual([...p], [10, 120, 240, 255]);
    const g = new Uint8ClampedArray([200, 100, 50, 255]); EC.adjust(g, EC.luts(null, false, 0, 0), -100); assert.equal(g[0], g[1]); assert.equal(g[1], g[2]); // רוויה -100 = אפור
    assert.equal(EC.adjNeeded(EC.newD()), false); assert.equal(EC.adjNeeded({ ...EC.newD(), br: 10 }), true);
  });
  it('סדר תצוגה לקשת: עברית הפוכה, מספרים בסדרם', () => {
    assert.equal(EC.visual('מזל טוב').join(''), 'בוט לזמ');
    assert.equal(EC.visual('בת 30').join(''), '30 תב');
    assert.equal(EC.visual('Happy').join(''), 'Happy');
  });
  it('מבנה נתונים מוכן לסבב 2: עיצוב חדש עם תמונה ורשימת כיתובים', () => {
    assert.deepEqual(EC.newD(0), { img: 0, x: 0, y: 0, z: 1, rot: 0, fl: false, auto: false, br: 0, ct: 0, sat: 0, tx: [] });
  });
});

// סבב 5 (27.11.2026): אלבום דפים מוכנים – פענוח מסמך edba, חיפוש לפי שם, כיול ברירת מחדל, חיתוך השוליים ב"פתח לעריכה"
describe('דף אכיל – סבב 5: אלבום', () => {
  it('albNorm: מסמך תקין נשמר; מזהה לא תקין – null; שדות חסרים / חריגים – ברירות מחדל בטווח', () => {
    const a = EC.albNorm({ id: 'Abc_def-123456', nm: 'עוגת יום הולדת', k: 'c12', by: 'u1', at: 5, w: 2480, h: 3508, st: 'ok' });
    assert.deepEqual(a, { id: 'Abc_def-123456', nm: 'עוגת יום הולדת', k: 'c12', by: 'u1', at: 5, w: 2480, h: 3508, st: 'ok' });
    for (const id of ['', 'short', 'a/b/c/d/e/f', 'x'.repeat(41), '<script>12', undefined]) assert.equal(EC.albNorm({ id, nm: 'x' }), null, String(id));
    assert.equal(EC.albNorm(null), null);
    const b = EC.albNorm({ id: 'abcdefgh', nm: 'x'.repeat(80), k: 'zz', w: 99999, h: -3, st: 'weird', at: 'x' });
    assert.equal(b.nm.length, 60); assert.equal(b.k, 'cu'); assert.equal(b.w, 0); assert.equal(b.h, 0); assert.equal(b.st, 'up'); assert.equal(b.at, 0);
    assert.equal(EC.albNorm({ id: 'abcdefgh' }).nm, 'דף', 'בלי שם – "דף"');
    for (const k of ['full', 'a5', 'c6', 'c36', 's24', 'cu']) assert.equal(EC.albNorm({ id: 'abcdefgh', k }).k, k);
  });
  it('albFind: חיפוש לפי חלק מהשם, בלי הבדל אותיות גדולות ורווחים כפולים; ריק – הכול', () => {
    const L = ['עוגת  יום הולדת', 'Happy Birthday', 'מגן דוד', 'עוגה כחולה'].map((nm, i) => EC.albNorm({ id: 'id_' + i + '_xxxxx', nm }));
    assert.equal(EC.albFind(L, '').length, 4);
    assert.equal(EC.albFind(L, '   ').length, 4);
    assert.deepEqual(EC.albFind(L, 'עוג').map((a) => a.nm), ['עוגת  יום הולדת', 'עוגה כחולה']);
    assert.deepEqual(EC.albFind(L, 'יום  הולדת').map((a) => a.id), ['id_0_xxxxx']);
    assert.deepEqual(EC.albFind(L, 'birth').map((a) => a.id), ['id_1_xxxxx']);
    assert.equal(EC.albFind(L, 'לא קיים').length, 0);
    assert.deepEqual(EC.albFind(null, 'x'), []);
  });
  it('albLay: טקסט הפריסה; גודל חופשי כשאין פריסה קבועה', () => {
    assert.equal(EC.albLay({ k: 'c12' }), EC.layTxt(EC.layout('c12')));
    assert.equal(EC.albLay({ k: 'cu' }), 'גודל חופשי');
    assert.equal(EC.albLay(null), 'גודל חופשי');
  });
  it('calId: רק כיול ברירת מחדל = הדפסת התמונה כמו שהיא (ולתחנה – הפניה לאלבום בלי העלאה)', () => {
    assert.equal(EC.calId(EC.CAL0), true);
    assert.equal(EC.calId(null), true);
    assert.equal(EC.calId({ sx: 1.01 }), false);
    assert.equal(EC.calId({ oy: -0.5 }), false);
    assert.equal(EC.calId({ sx: 'x', ox: 'y' }), true, 'ערכים לא תקינים – ברירת מחדל');
  });
  it('albCrop: החלק שבתוך השוליים (5 מ"מ) של עמוד 300 DPI – בדיוק אזור "A4 מלא"', () => {
    const W = Math.round(210 / 25.4 * 300), H = Math.round(297 / 25.4 * 300), r = EC.albCrop(W, H), L = EC.layout('full');
    assert.equal(r.x, Math.round(W * 5 / 210)); assert.equal(r.y, Math.round(H * 5 / 297));
    near(r.w / r.h, L.w / L.h, 0.002, 'יחס רוחב/גובה כמו המשבצת של A4 מלא');
    near(r.w / W * 210, L.w, 0.2, 'רוחב במ"מ'); near(r.h / H * 297, L.h, 0.2, 'גובה במ"מ');
    const t = EC.albCrop(1, 1); assert.ok(t.w >= 1 && t.h >= 1);
  });
});

describe('edb-print – בדיקת דף ריק (28.11.2026)', () => {
  const px = (n, rgb) => { const d = new Uint8ClampedArray(n * 4); for (let i = 0; i < n; i++) { d.set(rgb, i * 4); d[i * 4 + 3] = 255; } return d; };
  it('דף לבן לגמרי – 0; דף צבעוני – 1', () => {
    assert.equal(EC.inkFrac(px(100, [255, 255, 255])), 0);
    assert.equal(EC.inkFrac(px(100, [200, 30, 40])), 1);
  });
  it('כמעט לבן (סטייה של עד 16) נחשב לבן; ריק / חסר – 0', () => {
    assert.equal(EC.inkFrac(px(50, [240, 245, 250])), 0);
    assert.equal(EC.inkFrac(px(50, [238, 255, 255])), 1);
    assert.equal(EC.inkFrac(new Uint8ClampedArray(0)), 0);
    assert.equal(EC.inkFrac(null), 0);
  });
  it('חלק יחסי, והסף BLANK_MIN: 24 עיגולים עם תמונה – הרבה מעל; כמה פיקסלים בודדים – מתחת', () => {
    const d = px(1000, [255, 255, 255]); for (let i = 0; i < 250; i++) d.set([10, 10, 10], i * 4);
    near(EC.inkFrac(d), 0.25, 1e-9);
    const s = px(62370, [255, 255, 255]); for (let i = 0; i < 20; i++) s.set([0, 0, 0], i * 4); // 210×297, 20 פיקסלים
    assert.ok(EC.inkFrac(s) < EC.BLANK_MIN);
    assert.match(EC.BLANK_MSG, /הדף יצא ריק/);
  });
});

// 28.11.2026 (חדות): 600 DPI כשאפשר, נסיגה ל-450 / 300
describe('edb-print – רזולוציית עמוד ההדפסה (600 DPI ונסיגה)', () => {
  const MB = 1048576, blob = (mb) => ({ size: Math.round(mb * MB) });
  it('A4 ב-600 DPI = 4961×7016; ב-300 – 2480×3508', () => {
    assert.equal(EC.pxD(210, 600), 4961); assert.equal(EC.pxD(297, 600), 7016);
    assert.equal(EC.pxD(210, 300), 2480); assert.equal(EC.pxD(297), 3508);
  });
  it('תוכנית לפי זיכרון המכשיר: לא ידוע / 4GB+ – 600→450→300; 2GB – 450→300; 1GB – 300', () => {
    assert.deepEqual(EC.dpiPlan(0), [600, 450, 300]); assert.deepEqual(EC.dpiPlan(undefined), [600, 450, 300]);
    assert.deepEqual(EC.dpiPlan(8), [600, 450, 300]); assert.deepEqual(EC.dpiPlan(4), [600, 450, 300]);
    assert.deepEqual(EC.dpiPlan(2), [450, 300]); assert.deepEqual(EC.dpiPlan(1), [300]); assert.deepEqual(EC.dpiPlan(0.5), [300]);
  });
  it('הצלחה ראשונה – 600, בלי ניסיונות נוספים', async () => {
    const tried = []; const r = await EC.dpiTry([600, 450, 300], async (d) => { tried.push(d); return blob(12); }, 30 * MB);
    assert.equal(r.dpi, 600); assert.deepEqual(tried, [600]);
  });
  it('קנבס שלא הוקצה / toBlob שמחזיר null / קובץ ריק / חריגה – הרזולוציה הבאה', async () => {
    let tried = []; let r = await EC.dpiTry([600, 450, 300], async (d) => { tried.push(d); if (d === 600) throw new Error('אין מספיק זיכרון לציור הדף'); return blob(5); });
    assert.equal(r.dpi, 450); assert.deepEqual(tried, [600, 450]);
    tried = []; r = await EC.dpiTry([600, 450, 300], async (d) => { tried.push(d); return d === 300 ? blob(5) : d === 600 ? null : { size: 0 }; });
    assert.equal(r.dpi, 300); assert.deepEqual(tried, [600, 450, 300]);
  });
  it('הכול נכשל – השגיאה האחרונה נזרקת', async () => {
    await assert.rejects(EC.dpiTry([600, 450, 300], async () => { throw new Error('x'); }), /x/);
    await assert.rejects(EC.dpiTry([600, 450, 300], async () => null), /התמונה לא נוצרה/);
  });
  it('דף ריק (blank) – עוצר מיד, בלי ניסיון ברזולוציה אחרת', async () => {
    const tried = []; await assert.rejects(EC.dpiTry([600, 450, 300], async (d) => { tried.push(d); throw Object.assign(new Error(EC.BLANK_MSG), { blank: true }); }), /הדף יצא ריק/);
    assert.deepEqual(tried, [600]);
  });
  it('מגבלת 30MB (ענן): 24 עיגולים מצילום (נמדד: 51.4 / 27.3 / 12.3MB) – 450; דף מלא (60.7 / 37.5 / 18.5MB) – מדלג ישר ל-300', async () => {
    const S24 = { 600: 51.4, 450: 27.3, 300: 12.3 }, SF = { 600: 60.7, 450: 37.5, 300: 18.5 };
    let tried = []; let r = await EC.dpiTry([600, 450, 300], async (d) => { tried.push(d); return blob(S24[d]); }, 30 * MB);
    assert.equal(r.dpi, 450); assert.deepEqual(tried, [600, 450]);
    tried = []; r = await EC.dpiTry([600, 450, 300], async (d) => { tried.push(d); return blob(SF[d]); }, 30 * MB);
    assert.equal(r.dpi, 300); assert.deepEqual(tried, [600, 300]);
    // בתחנה עצמה (עוזר ההדפסה, 110MB) – 600 תמיד
    r = await EC.dpiTry([600, 450, 300], async (d) => blob(SF[d]), 110 * MB); assert.equal(r.dpi, 600);
  });
  it('גם 300 גדול מהמגבלה – שגיאה ברורה (לא נשלח קובץ שהחוקים ידחו)', async () => {
    await assert.rejects(EC.dpiTry([600, 450, 300], async () => blob(40), 30 * MB), /גדולה מדי/);
  });
  it('dpiNext: הערכה לפי ריבוע ה-DPI; האחרונה ברשימה תמיד נוסה', () => {
    assert.equal(EC.dpiNext([600, 450, 300], 0, 51.4 * MB, 30 * MB), 1);
    assert.equal(EC.dpiNext([600, 450, 300], 0, 60.7 * MB, 30 * MB), 2);
    assert.equal(EC.dpiNext([600, 450, 300], 2, 40 * MB, 30 * MB), -1);
    assert.equal(EC.dpiNext([600, 450, 300], 0, 0, 30 * MB), 1);
  });
  it('DPI של דף מהאלבום לפי הרוחב; התמונה הכללית עד 6000 רק עם 4GB+; תמונת משבצת – לפי 600 DPI', () => {
    assert.equal(EC.dpiOfW(2480), 300); assert.equal(EC.dpiOfW(3720), 450); assert.equal(EC.dpiOfW(4961), 600); assert.equal(EC.dpiOfW(0), 300);
    assert.equal(EC.capG(8), 6000); assert.equal(EC.capG(4), 6000); assert.equal(EC.capG(2), 4000); assert.equal(EC.capG(0), 4000);
    const L = EC.layout('c24'); assert.ok(EC.imgCap(L) >= Math.round(L.w / 25.4 * 600), 'לא מתחת לצורך של 600 DPI');
    const s = EC.pdfScale(595, 842, 64.67, 64.67); near(595 * s, 64.67 / 25.4 * 600, 0.01);
  });
  it('אלבום: מסמך עם 4961×7016 (600 DPI) תקין; מעל 8000 – 0', () => {
    const a = EC.albNorm({ id: 'abcdefghij', nm: 'x', k: 'c48', w: 4961, h: 7016, st: 'ok' });
    assert.equal(a.w, 4961); assert.equal(a.h, 7016); assert.equal(a.k, 'c48');
    assert.equal(EC.albNorm({ id: 'abcdefghij', w: 9000, h: 7016 }).w, 0);
  });
});

// 28.11.2026: תור הדפסה בתחנה (edb-station.js, החלק הטהור EdbQ)
describe('edb-station – תור הדפסה (FIFO)', () => {
  const Q = require(path.join(WWW, 'edb-station.js'));
  it('הסדר לפי at; בשוויון – לפי seq ואז המזהה', () => {
    const L = [{ id: 'c', at: 30 }, { k: 'L2', at: 10, seq: 2 }, { k: 'L1', at: 10, seq: 1 }, { id: 'a', at: 20 }];
    assert.deepEqual(L.slice().sort(Q.qCmp).map((x) => x.id || x.k), ['L1', 'L2', 'a', 'c']);
  });
  it('הבאה לביצוע – המוקדמת מבין ההדפסות הישירות והענן', () => {
    assert.deepEqual(Q.qNext([{ k: 'L1', at: 50 }], [{ id: 'x', at: 40 }, { id: 'y', at: 60 }]), { src: 'C', x: { id: 'x', at: 40 } });
    assert.equal(Q.qNext([{ k: 'L1', at: 30 }], [{ id: 'x', at: 40 }]).x.k, 'L1');
    assert.equal(Q.qNext([], []), null);
  });
  it('שתי הדפסות ברצף: הראשונה – "תודפס מיד" (0), השנייה – מספר 2; אחרי שהראשונה נלקחה – השנייה מספר 1', () => {
    const a = { id: 'a', at: 100 }, b = { id: 'b', at: 101 };
    assert.equal(Q.qNum([a, b], false, a), 0); assert.equal(Q.qNum([a, b], false, b), 2);
    assert.equal(Q.qNum([b], true, b), 1); // a מודפסת עכשיו (taken)
    assert.equal(Q.qNum([b], false, b), 0);
  });
  it('הדפסה פעילה = taken שדווחה ב-3 השעות האחרונות', () => {
    const now = 10 * 3600e3;
    assert.equal(Q.qBusy([{ ts: now - 60e3 }], now), true);
    assert.equal(Q.qBusy([{ at: now - 4 * 3600e3 }], now), false);
    assert.equal(Q.qBusy([], now), false);
  });
  it('סימולציה: 3 עבודות (2 מהטלפון, אחת מהמחשב) – מודפסות אחת-אחת לפי הסדר', () => {
    const loc = [{ k: 'L1', at: 205, seq: 1 }], cloud = [{ id: 'p2', at: 210 }, { id: 'p1', at: 200 }], out = [];
    for (;;) { const n = Q.qNext(loc, cloud); if (!n) break; out.push(n.x.id || n.x.k); (n.src === 'L' ? loc : cloud).splice((n.src === 'L' ? loc : cloud).indexOf(n.x), 1); }
    assert.deepEqual(out, ['p1', 'L1', 'p2']);
  });
});

// 11.12.2026: "ממתין לאיסוף" – רק הזמנות מהמייל של גיטי; 3 ימים במקום 24 שעות; קיבוץ לפי הפריט במייל
describe('edb-station – ממתין לאיסוף', () => {
  const Q = require(path.join(WWW, 'edb-station.js')), D = 864e5, now = 100 * D;
  it('isMail: by auto / ההודעות של גיטי – כן; הדפסה מהחנות / מהצוות – לא', () => {
    assert.equal(Q.isMail({ by: 'auto', msg: 'x' }), true);
    for (const msg of ['הלקוחה אישרה במייל', 'אושר במייל – כתובת שהוקלדה ע"י הצוות', 'הדפסה ישירה מהמייל (גיטי)']) assert.equal(Q.isMail({ by: 'u1', msg }), true, msg);
    for (const j of [{ by: 'u1' }, { by: 'u1', msg: 'הודפס על ידי הצוות מחלון "לטיפול"' }, { by: 'u1', msg: 'המחשב מדפיס' }, null]) assert.equal(Q.isMail(j), false, JSON.stringify(j));
  });
  it('fresh: עבודה רגילה – 24 שעות מ-at; חיכתה לאיסוף – 3 ימים מ-holdAt (גם כש-at ישן)', () => {
    assert.equal(Q.fresh({ at: now - D + 60e3 }, now), true);
    assert.equal(Q.fresh({ at: now - D - 60e3 }, now), false);
    assert.equal(Q.fresh({ at: now - 2.5 * D, holdAt: now - 2.4 * D }, now), true, 'לא נפסלת אחרי 24 שעות');
    assert.equal(Q.fresh({ at: now - 4 * D, holdAt: now - 3 * D - 1 }, now), false);
    assert.equal(Q.HOLD, 3 * D);
  });
  it('holdG: קיבוץ לפי הפריט במייל, הישנה ראשונה; בלי פריט – כל עבודה לבד; שפגו – לא מוצגות', () => {
    const M = new Map([['j1', { mid: 'm1', subj: 'עוגה לדנה', from: 'a@x.co' }], ['j2', { mid: 'm1', subj: 'עוגה לדנה', from: 'a@x.co' }], ['j3', { mid: 'm2', subj: 'בר מצווה' }]]);
    const L = [{ id: 'j3', holdAt: now - 5000 }, { id: 'j1', holdAt: now - 9000 }, { id: 'j2', holdAt: now - 8000 }, { id: 'j4', holdAt: now - 1000 }, { id: 'j5', holdAt: now - 3 * D }];
    const G = Q.holdG(L, M, now);
    assert.deepEqual(G.map((g) => [g.k, g.ids, g.subj]), [['m:m1', ['j1', 'j2'], 'עוגה לדנה'], ['m:m2', ['j3'], 'בר מצווה'], ['j:j4', ['j4'], '']]);
    assert.equal(G[0].at, now - 9000);
    assert.deepEqual(Q.holdG([], M, now), []);
  });
});

// 30.11.2026 – טיוטה לפי הוראות המייל: אריזה משולבת (pack), מרכוז על הדמות (focus), הטיוטה (draft), ורשומת פרויקט עם mx
describe('דף אכיל – טיוטה משולבת מהמייל', () => {
  const W = EC.PG.w - EC.PG.m, H = EC.PG.h - EC.PG.m, BL = EC.PG.bl;
  // אין חפיפה (כולל הגלישה 1.5 מ"מ מכל צד) ואין חריגה מהשוליים, בכל דף
  function packSane(P) {
    for (const p of P.pages) {
      for (const q of p.slots) { assert.ok(q.x >= EC.PG.m - 1e-6 && q.y >= EC.PG.m - 1e-6 && q.x + q.w <= W + 1e-6 && q.y + q.h <= H + 1e-6, 'בתוך השוליים ' + JSON.stringify(q)); }
      for (let i = 0; i < p.slots.length; i++) for (let j = i + 1; j < p.slots.length; j++) {
        const a = p.slots[i], b = p.slots[j];
        const sep = a.x + a.w + 2 * BL <= b.x + 1e-6 || b.x + b.w + 2 * BL <= a.x + 1e-6 || a.y + a.h + 2 * BL <= b.y + 1e-6 || b.y + b.h + 2 * BL <= a.y + 1e-6;
        assert.ok(sep, 'חפיפה ' + JSON.stringify([a, b]));
      }
    }
  }
  it('המקרה מהמייל: 10 עיגולים 8 ס"מ + עיגול 12 ס"מ → 2 דפים (כולם נארזו); מלבן 30×15 → over ("לא נכנס")', () => {
    const P = EC.pack([{ sh: 'c', w: 80, n: 10 }, { sh: 'c', w: 120, n: 1 }, { sh: 'r', w: 300, h: 150, n: 1 }]);
    assert.equal(P.pages.length, 2); assert.equal(P.lb, 2);
    const all = P.pages.flatMap((p) => p.slots);
    assert.equal(all.filter((q) => q.item === 0).length, 10); assert.equal(all.filter((q) => q.item === 1).length, 1);
    assert.ok(all.every((q) => q.sh === 'c' && q.w === q.h));
    assert.deepEqual(P.over, [2]);
    packSane(P);
  });
  it('12 עיגולים של 5 ס"מ – לא יותר דפים מהפריסה הקיימת (גודל חופשי באותה מידה); מלבן שנכנס רק בסיבוב – מסובב', () => {
    const P = EC.pack([{ sh: 'c', w: 50, n: 12 }]);
    assert.ok(P.pages.length <= Math.ceil(12 / EC.layout('cu', { sh: 'c', w: 50 }).n)); packSane(P);
    const R = EC.pack([{ sh: 'r', w: 250, h: 100, n: 2 }]);
    assert.equal(R.over.length, 0); assert.ok(R.pages[0].slots.every((q) => q.rot === 1 && q.w === 100 && q.h === 250)); packSane(R);
    const M = EC.pack([{ sh: 's', w: 60, n: 7 }, { sh: 'c', w: 40, n: 20 }, { sh: 'r', w: 90, h: 45, n: 5 }]); packSane(M);
    assert.equal(M.pages.flatMap((p) => p.slots).length, 32);
  });
  it('פריט לא תקין (בלי צורה / מידה / כמות) – over, בלי קריסה', () => {
    assert.deepEqual(EC.pack([null, { sh: 'x', w: 10, n: 1 }, { sh: 'c', w: 0, n: 1 }, { sh: 'c', w: 10, n: 0 }]).over, [0, 1, 2, 3]);
    assert.deepEqual(EC.pack().pages, []);
  });
  it('focus: דמות במרכז → 0,0; דמות בקצה → מוגבל, בלי שוליים לבנים; בלי box → 0,0', () => {
    assert.deepEqual(EC.focus([400, 400, 600, 600], 1000, 1000, 80, 80), { x: 0, y: 0 });
    // תמונה רוחבית 2000×1000 בעיגול 80: sc=0.08, רוחב התמונה 160 מ"מ – אפשר להזיז עד 0.5 מרוחב המשבצת
    const a = EC.focus([400, 0, 600, 100], 2000, 1000, 80, 80);
    assert.equal(a.x, 0.5); assert.equal(a.y, 0);
    const b = EC.focus([400, 650, 600, 750], 2000, 1000, 80, 80);
    near(b.x, -0.4); assert.equal(b.y, 0);
    // בדיקת "בלי לבן": התמונה עדיין מכסה את המשבצת
    for (const bx of [[0, 0, 10, 10], [990, 990, 1000, 1000]]) { const f = EC.focus(bx, 1200, 1600, 100, 60), sc = Math.max(100 / 1200, 60 / 1600); assert.ok(Math.abs(f.x) * 100 <= (1200 * sc - 100) / 2 + 1e-6 && Math.abs(f.y) * 60 <= (1600 * sc - 60) / 2 + 1e-6); }
    assert.deepEqual(EC.focus(null, 100, 100, 10, 10), { x: 0, y: 0 }); assert.deepEqual(EC.focus([1, 2, 3], 100, 100, 10, 10), { x: 0, y: 0 });
  });
  it('draft: המקרה מהמייל → 2 דפים, עיצוב לכל צירוף (תמונה+מידה), ממורכז; המלבן ופריט חסר – באזהרות', () => {
    const items = [{ f: 0, sh: 'c', w: 80, h: 80, n: 10, q: '10 עיגולים 8' }, { f: 0, sh: 'c', w: 120, h: 120, n: 1 }, { f: 1, sh: 'r', w: 300, h: 150, n: 1, big: true }, { f: 0, sh: 'c', n: 3 }];
    const D = EC.draft(items, [{ w: 2000, h: 1500, box: [100, 1200, 400, 1600] }, { w: 3000, h: 1500 }]);
    assert.equal(D.mx.pages.length, 2); assert.equal(D.ds.length, 2);
    assert.equal(D.mx.sd.length, 11); assert.deepEqual([0, 1].map((k) => D.mx.sd.filter((d) => d === k).length).sort((x, y) => x - y), [1, 10], 'עיצוב לעיגול 12 (1) ולעיגולי 8 (10)');
    assert.ok(D.ds.every((d) => d.f === 0 && d.rot === 0 && d.x < 0), 'הדמות מימין – הזזה שמאלה');
    assert.equal(D.mx.warn.length, 2); assert.ok(D.mx.warn.some((t) => /מלבן 30\.0×15\.0 ס"מ – לא נכנס/.test(t))); assert.ok(D.mx.warn.some((t) => /לבדוק/.test(t)));
    const N = EC.mxNorm(D.mx, D.ds.length); assert.ok(N); assert.equal(N.sd.length, 11);
  });
  it('רשומת פרויקט: עם mx – נשמרת ונפתחת; mx פגום / ישן בלי mx – נפתח כמו קודם (12 עיגולים)', () => {
    const D = EC.draft([{ f: 0, sh: 'c', w: 80, h: 80, n: 10 }, { f: 0, sh: 'c', w: 120, h: 120, n: 1 }], [{ w: 1000, h: 1000 }]);
    const imgs = [{ id: 'i1', name: 'baby', w: 1000, h: 1000, cap: 4000 }];
    const st = { name: 'טיוטה', k: 'mx', cu: { sh: 'c', w: 50, h: 50 }, ds: D.ds.map((x) => Object.assign(EC.newD(0), { im: x.f, x: x.x, y: x.y })), slots: D.mx.sd.map((d) => ({ d })), gi: 0, imgs, mx: D.mx, src: 'edbm:m' + 'a'.repeat(32) };
    const rec = EC.projPack(st), u = EC.projUnpack(rec);
    assert.equal(u.k, 'mx'); assert.equal(u.slots.length, 11); assert.deepEqual(u.mx.sd, D.mx.sd); assert.equal(u.src, st.src); assert.equal(u.mx.pages.length, 2);
    const old = EC.projPack(Object.assign({}, st, { mx: null, src: '' }));
    assert.equal(old.mx, undefined); assert.equal(old.src, undefined, 'בלי טיוטה – הרשומה כמו קודם');
    const o2 = EC.projUnpack(Object.assign({}, rec, { mx: undefined })); assert.equal(o2.k, 'c12'); assert.equal(o2.mx, undefined); assert.equal(o2.slots.length, 11);
    const bad = EC.projUnpack(Object.assign({}, rec, { mx: { pages: [{ slots: [{ x: -5, y: 0, w: 10, h: 10, sh: 'c' }] }], sd: [0] } })); assert.equal(bad.k, 'c12');
    const bad2 = EC.projUnpack(Object.assign({}, rec, { mx: Object.assign({}, D.mx, { sd: D.mx.sd.map(() => 99) }) })); assert.equal(bad2.k, 'c12');
    const legacy = EC.projUnpack({ v: 1, name: 'ישן', k: 'c24', ds: [{}], slots: [{ d: 0 }], gi: 0, imgs }); assert.equal(legacy.k, 'c24'); assert.equal(legacy.mx, undefined);
    assert.equal(legacy.src, undefined, 'רשומה ישנה – בלי src');
    // 30.11 סבב 2: קובץ מהמייל בלי טיוטה משולבת ("פתח להדפסה") – המקור נשמר ("שלח ללקוחה לאישור"); מקור לא תקין – נופל
    const one = EC.projUnpack(EC.projPack({ name: 'מהמייל', k: 'c12', ds: [EC.newD(0)], slots: [{ d: 0 }], gi: 0, imgs, src: 'edbm:m' + 'b'.repeat(32) }));
    assert.equal(one.k, 'c12'); assert.equal(one.mx, undefined); assert.equal(one.src, 'edbm:m' + 'b'.repeat(32));
    assert.equal(EC.projUnpack(Object.assign({}, legacy, { imgs, src: 'edbm:../x' })).src, undefined);
  });
  it('mxLay: הדף המוצג, אינדקס כללי j, וגודל המשבצת הנבחרת', () => {
    const D = EC.draft([{ f: 0, sh: 'c', w: 80, h: 80, n: 10 }, { f: 0, sh: 'c', w: 120, h: 120, n: 1 }], [{ w: 1000, h: 1000 }]);
    const L0 = EC.mxLay(D.mx, 0, -1), L1 = EC.mxLay(D.mx, 1, L0.n);
    assert.equal(L0.np, 2); assert.equal(L0.N, 11); assert.equal(L0.n + L1.n, 11); assert.equal(L1.j0, L0.n); assert.equal(L1.slots[0].j, L0.n);
    assert.equal(L0.w, L0.slots[0].w); assert.match(EC.layTxt(L0), /2 דפים, 11 צורות/);
  });
  it('PDF של כמה דפים: /Count 2, שני עמודים בגודל A4; עמוד אחד במערך = בדיוק כמו קודם', () => {
    const pg = { imgs: [], cuts: [{ c: true, x: 10, y: 10, w: 80, h: 80 }] };
    const s = Buffer.from(EC.mkPdf([pg, pg])).toString('latin1');
    assert.match(s, /\/Type \/Pages \/Count 2 \/Kids \[3 0 R 5 0 R\]/); assert.equal((s.match(/\/MediaBox \[0 0 595\.28 841\.89\]/g) || []).length, 2);
    assert.deepEqual(EC.mkPdf([pg]), EC.mkPdf(pg));
  });
});

// תיקון סבב 1 (בודק): תקרת הטיוטה – עד 20 דפים ועד 300 צורות בדף, כדי שהיא תמיד תיפתח מחדש
describe('דף אכיל – תקרת הטיוטה המשולבת', () => {
  const round = (D) => {
    const st = { name: 't', k: 'mx', cu: { sh: 'c', w: 50, h: 50 }, ds: D.ds.map((x) => Object.assign(EC.newD(0), { im: x.f, x: x.x, y: x.y })), slots: D.mx.sd.map((d) => ({ d })), gi: 0, imgs: [{ id: 'i1', name: 'a', w: 1000, h: 1000, cap: 4000 }], mx: D.mx };
    return EC.projUnpack(EC.projPack(st));
  };
  it('400 עיגולים של 1–1.1 ס"מ → לא יותר מ-300 בדף; אחרי שמירה ופתיחה – עדיין mx', () => {
    const D = EC.draft([{ f: 0, sh: 'c', w: 10, h: 10, n: 200 }, { f: 0, sh: 'c', w: 11, h: 11, n: 200 }], [{ w: 1000, h: 1000 }]);
    assert.ok(D.mx.pages.every((p) => p.slots.length <= EC.MXS)); assert.equal(D.mx.sd.length, 400);
    const u = round(D); assert.equal(u.k, 'mx'); assert.equal(u.slots.length, 400);
  });
  it('20 פריטים × 200 עיגולים של 5 ס"מ → עד 20 דפים, השאר באזהרה "כמות גדולה – לבדוק"; הטיוטה המרבית נפתחת מחדש', () => {
    const D = EC.draft(Array.from({ length: 20 }, () => ({ f: 0, sh: 'c', w: 50, h: 50, n: 200 })), [{ w: 1000, h: 1000 }]);
    assert.ok(D.mx.pages.length <= EC.MXP && D.mx.pages.length >= 1);
    assert.ok(D.mx.warn.some((t) => /כמות גדולה/.test(t)));
    const u = round(D); assert.equal(u.k, 'mx'); assert.equal(u.mx.pages.length, D.mx.pages.length);
  });
  it('פריט שהשרת סימן many – לא נארז, באזהרה', () => {
    const D = EC.draft([{ f: 0, sh: 'c', w: 80, h: 80, n: 10 }, { f: 0, sh: 'c', w: 50, h: 50, n: 200, many: true }], [{ w: 1000, h: 1000 }]);
    assert.equal(D.mx.sd.length, 10); assert.ok(D.mx.warn.some((t) => /כמות גדולה/.test(t)));
  });
});

// 2.12.2026: בפריסת 36 (חלת דבש) הריבוע של כל משבצת (עם הגלישה) עולה על העיגול השכן – בלי חיתוך לעיגול, הפינות הלבנות "חתכו" את העיגולים בהדפסה
describe('דף אכיל – משבצת עגולה נחתכת לעיגול לפני הציור', () => {
  it('ב-36 הריבועים אכן חופפים לעיגולים שכנים (לכן חובה חיתוך)', () => {
    const L = EC.layout('c36'), bl = EC.PG.bl; let hit = 0;
    for (const a of L.slots) for (const b of L.slots) { if (a === b) continue;
      const cx = a.x + a.w / 2, cy = a.y + a.h / 2, qx = Math.max(b.x - bl, Math.min(cx, b.x + b.w + bl)), qy = Math.max(b.y - bl, Math.min(cy, b.y + b.h + bl));
      if (Math.hypot(cx - qx, cy - qy) < a.w / 2) hit++; }
    assert.ok(L.st && hit > 0);
  });
  it('PDF: ציור עם c – מסלול חיתוך (W n) לפני התמונה; בלי c – בלי חיתוך', () => {
    const im = { w: 2, h: 2, flate: new Uint8Array([120, 156, 99, 0, 0, 0, 1, 0, 1]) };
    const s1 = Buffer.from(EC.mkPdf({ imgs: [im], draws: [{ i: 0, x: 10, y: 10, w: 40, h: 40, c: 1 }], cal: EC.CAL0 })).toString('latin1');
    const s0 = Buffer.from(EC.mkPdf({ imgs: [im], draws: [{ i: 0, x: 10, y: 10, w: 40, h: 40 }], cal: EC.CAL0 })).toString('latin1');
    assert.match(s1, / c h W n [\d.]+ 0 0 [\d.]+ [\d.]+ [\d.]+ cm \/Im0 Do Q/); assert.doesNotMatch(s0, / W n /);
  });
});

describe('דף אכיל – כמות עותקים', () => {
  it('cpN בין 1 ל-10, rep חוזר על העמודים', () => {
    assert.equal(EC.cpN(0), 1); assert.equal(EC.cpN(99), EC.CPMAX); assert.equal(EC.cpN('3'), 3); assert.equal(EC.cpN(2.7), 2); assert.equal(EC.cpN(NaN), 1);
    assert.deepEqual(EC.rep([1, 2], 3), [1, 2, 1, 2, 1, 2]); assert.deepEqual(EC.rep([1], 0), [1]);
  });
  it('PDF עם 5 עותקים: 5 עמודים, תמונה אחת בקובץ, טבלת xref תקינה', () => {
    const zlib = require('node:zlib');
    const pg = { imgs: [{ w: 4, h: 3, flate: new Uint8Array(zlib.deflateSync(Buffer.alloc(36, 200))) }], draws: [{ i: 0, x: 0, y: 0, w: 10, h: 10 }] };
    const s = Buffer.from(EC.mkPdf(EC.rep([pg], 5))).toString('latin1');
    assert.match(s, /\/Count 5 /); assert.equal((s.match(/\/Subtype \/Image/g) || []).length, 1); assert.equal((s.match(/\/Type \/Page /g) || []).length, 5);
    const xr = +s.match(/startxref\n(\d+)/)[1], N = +s.match(/xref\n0 (\d+)/)[1];
    s.slice(xr).split('\n').slice(3, 2 + N).forEach((l, i) => assert.ok(s.slice(+l.slice(0, 10)).startsWith((i + 1) + ' 0 obj'), 'אובייקט ' + (i + 1)));
  });
});

describe('דף אכיל – לרוחב / לאורך', () => {
  it('fullL / a5L: אותו מקום בדף, העיצוב מסובב', () => {
    const f = EC.layout('full'), fl = EC.layout('fullL'), a = EC.layout('a5'), al = EC.layout('a5L');
    assert.equal(fl.w, f.h); assert.equal(fl.h, f.w); assert.equal(al.w, a.h); assert.equal(al.h, a.w);
    assert.deepEqual(fl.slots.map(({ x, y, w, h }) => ({ x, y, w, h })), f.slots); assert.deepEqual(al.slots.map(({ x, y, w, h }) => ({ x, y, w, h })), a.slots);
    assert.ok(fl.slots.every((q) => q.rt === 1) && al.slots.every((q) => q.rt === 1)); sane(fl); sane(al);
  });
  it('PDF: ציור מסובב (r) – ראש התמונה לצד ימין של הדף', () => {
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const s = Buffer.from(EC.mkPdf({ imgs: [{ w: 3, h: 2, jpg }], draws: [{ i: 0, x: 10, y: 20, w: 100, h: 50, r: 1 }], cal: EC.CAL0 })).toString('latin1');
    const K = EC.K, n = (v) => +v.toFixed(3), m = s.match(/q (\S+) (\S+) (\S+) (\S+) (\S+) (\S+) cm \/Im0 Do Q/).slice(1).map(Number);
    assert.deepEqual(m.map(n), [0, n(-50 * K), n(100 * K), 0, n(10 * K), n(EC.PT.h - 20 * K)].map(n));
  });
});

describe('דף אכיל – צבע לחלק מהטקסט ושורות', () => {
  it('normT: rs נשמר רק בטווח הטקסט ועם צבע תקין', () => {
    const t = EC.normT({ s: 'שלום עולם', rs: [{ a: 0, b: 4, c: '#FF0000' }, { a: 5, b: 99, c: '#00ff00' }, { a: 3, b: 2, c: '#000000' }, { a: 1, b: 2, c: 'x' }] });
    assert.deepEqual(t.rs, [{ a: 0, b: 4, c: '#ff0000' }, { a: 5, b: 9, c: '#00ff00' }]);
    assert.equal(EC.normT({ s: 'א' }).rs, undefined);
  });
  it('עד 12 שורות בעיצוב', () => {
    assert.equal(EC.normD({ tx: Array.from({ length: 20 }, () => ({ s: 'א' })) }).tx.length, EC.TXMAX);
  });
});

describe('דף אכיל – סיבוב שורה וקשת חופשית', () => {
  it('normT: r ו-k בטווח, נשמרים רק כשצריך', () => {
    const t = EC.normT({ s: 'א', arc: 'ft', k: 300, r: -200 });
    assert.equal(t.arc, 'ft'); assert.equal(t.k, 100); assert.equal(t.r, -180);
    const u = EC.normT({ s: 'א', arc: 'zz', r: 0, k: 40 });
    assert.equal(u.arc, ''); assert.equal(u.r, undefined); assert.equal(u.k, undefined);
    assert.equal(EC.normT({ s: 'א', arc: 'fb' }).k, 50);
  });
});
