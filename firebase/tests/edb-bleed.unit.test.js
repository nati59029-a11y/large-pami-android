'use strict';
// 24.12.2026 (בעל העסק): בעיגולים קטנים ההדפסה הגדילה ומרכזה את התמונה בגלל הגלישה, ופס לבן בשולי התמונה חזר – כל עיגול יצא חתוך בימין.
// בודקים: עד קו החיתוך ההדפסה = התצוגה; הגלישה מלאה בלי לבן (עיגול, ריבוע, מלבן, סיבוב, היפוך).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { createCanvas } = require('../functions/node_modules/@napi-rs/canvas');
const D = require('../functions/lib/edb-draw');
const N = 1000, src = createCanvas(N, N), sg = src.getContext('2d');
sg.fillStyle = '#fff'; sg.fillRect(0, 0, N, N); sg.fillStyle = '#112233'; sg.fillRect(0, 0, 930, N); sg.fillStyle = '#cc2222'; sg.fillRect(400, 300, 200, 400);
const tile = (d, w, h, shape, bl) => { const ppm = 12, W = (w + 2 * bl) * ppm, H = (h + 2 * bl) * ppm, c = createCanvas(W, H), g = c.getContext('2d');
  D.draw(g, W, H, { d: Object.assign({ tx: [], z: 1, x: 0, y: 0, rot: 0 }, d), img: { w: N, h: N }, src, ox: bl * ppm, oy: bl * ppm, ppm, wMm: w, hMm: h, shape, bl }); return { W, H, p: g.getImageData(0, 0, W, H).data }; };
describe('דף אכיל – ההדפסה זהה לתצוגה, והגלישה בלי לבן', () => {
  for (const [name, d, w, h, sh] of [
    ['עיגול 2 ס"מ', { z: 1.17, x: 0.085 }, 20, 20, 'c'], ['עיגול 20 ס"מ', { z: 1.17, x: 0.085 }, 200, 200, 'c'],
    ['ריבוע', { z: 1.17, x: 0.085 }, 31, 31, 's'], ['מלבן', { z: 1.17, x: 0.085 }, 60, 40, 'r'],
    ['סיבוב 90', { z: 1.17, y: 0.085, rot: 90 }, 20, 20, 'c'], ['היפוך', { z: 1.17, x: -0.085, fl: true }, 20, 20, 'c'],
  ]) it(name, () => {
    const a = tile(d, w, h, sh, 0), b = tile(d, w, h, sh, 1.5), o = 18; let white = 0, diff = 0;
    for (let y = 0; y < b.H; y++) for (let x = 0; x < b.W; x++) {
      const i = (y * b.W + x) * 4, r = Math.hypot(x + 0.5 - b.W / 2, y + 0.5 - b.H / 2);
      const ins = sh !== 'c' || r < b.W / 2 - 1.5; if (ins && b.p[i] > 235 && b.p[i + 1] > 235) white++;
      const xx = x - o, yy = y - o; if (xx < 2 || yy < 2 || xx >= a.W - 2 || yy >= a.H - 2 || (sh === 'c' && r > a.W / 2 - 2)) continue;
      if (Math.abs(a.p[(yy * a.W + xx) * 4] - b.p[i]) > 30) diff++;
    }
    assert.equal(white, 0, 'פיקסלים לבנים בצורה המודפסת'); assert.equal(diff, 0, 'הבדל מהתצוגה בתוך קו החיתוך');
  });
});
