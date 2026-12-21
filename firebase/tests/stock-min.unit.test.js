'use strict';
// מלאי חסר (אליאקספרס סבב 1 שלב G1, 21.12.2026): הפונקציות הטהורות של lib/stock-min.js – minOf, crossed, up, lowOf.
// בלי אמולטור. שימוש: node --test tests/stock-min.unit.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const SM = require('../functions/lib/stock-min.js');

describe('minOf – הרף בפועל מתוך minQ / min', () => {
  it('סדר: minQ[br] ← min[br] ← min[*] ← minQ[_]', () => {
    const p = { minQ: { b1: 3, _: 9 }, min: { b1: 5, b2: 6, '*': 7 } };
    assert.equal(SM.minOf(p, 'b1'), 3);
    assert.equal(SM.minOf(p, 'b2'), 6);
    assert.equal(SM.minOf(p, 'b3'), 7);
    assert.equal(SM.minOf({ minQ: { _: 9 } }, 'b3'), 9);
    assert.equal(SM.minOf({ min: { b1: 5 } }, 'b1'), 5);
  });
  it('עסק בלי סניפים: "_" (minQ._ או min._ או min[*])', () => {
    assert.equal(SM.minOf({ minQ: { _: 4 } }, '_'), 4);
    assert.equal(SM.minOf({ min: { _: 2 } }, '_'), 2);
    assert.equal(SM.minOf({ min: { '*': 8 } }, '_'), 8);
    assert.equal(SM.minOf({ minQ: { _: 4 } }, ''), 4);
  });
  it('בלי רף / רף לא תקין (0, שלילי, מחרוזת, NaN) – מדלגים לבא בתור, ובסוף null', () => {
    assert.equal(SM.minOf({}, 'b1'), null);
    assert.equal(SM.minOf(null, 'b1'), null);
    assert.equal(SM.minOf({ minQ: { b1: 0 }, min: { b1: 2 } }, 'b1'), 2);
    assert.equal(SM.minOf({ minQ: { b1: -1 } }, 'b1'), null);
    assert.equal(SM.minOf({ minQ: { b1: '5' } }, 'b1'), null);
    assert.equal(SM.minOf({ minQ: { b1: NaN }, min: [3] }, 'b1'), null);
    assert.equal(SM.minOf({ minQ: 'x', min: { b1: 1.5 } }, 'b1'), 1.5);
  });
});

describe('crossed / up – רק מעבר', () => {
  it('5→4 עם מינימום 5 = כן; 4→3 = לא (כבר מתחת); 6→5 = לא (עדיין לא מתחת)', () => {
    assert.equal(SM.crossed(5, 4, 5), true);
    assert.equal(SM.crossed(4, 3, 5), false);
    assert.equal(SM.crossed(6, 5, 5), false);
    assert.equal(SM.crossed(10, 1, 5), true);
  });
  it('מלאי שלילי: 2→-1 עם מינימום 1 = כן; -1→-3 = לא; לפני לא מספרי = 0 (כבר מתחת)', () => {
    assert.equal(SM.crossed(2, -1, 1), true);
    assert.equal(SM.crossed(-1, -3, 1), false);
    assert.equal(SM.crossed(undefined, -1, 1), false);
  });
  it('בלי מינימום – אף פעם', () => {
    assert.equal(SM.crossed(5, 0, null), false);
    assert.equal(SM.crossed(5, 0, 0), false);
  });
  it('up: מתחת → ≥ מינימום', () => {
    assert.equal(SM.up(2, 5, 5), true);
    assert.equal(SM.up(5, 6, 5), false);
    assert.equal(SM.up(2, 4, 5), false);
    assert.equal(SM.up(-2, 9, 5), true);
  });
});

describe('lowOf – מכירה', () => {
  it('מינימום 3, במלאי 4, נמכרו 2 → { q:2, min:3 }; מכירה נוספת של 1 (2→1) → null', () => {
    assert.deepEqual(SM.lowOf({ q: { b1: 4 }, minQ: { b1: 3 } }, 'b1', 2), { q: 2, min: 3 });
    assert.equal(SM.lowOf({ q: { b1: 2 }, minQ: { b1: 3 } }, 'b1', 1), null);
  });
  it('שברים (משקל): 1.2 − 0.25 עם מינימום 1 → 0.95', () => {
    assert.deepEqual(SM.lowOf({ q: { _: 1.2 }, min: { '*': 1 } }, '_', 0.25), { q: 0.95, min: 1 });
  });
  it('בלי מינימום / מוצר כבוי / בלי מעקב מלאי / כמות לא תקינה – null', () => {
    assert.equal(SM.lowOf({ q: { b1: 4 } }, 'b1', 2), null);
    assert.equal(SM.lowOf({ q: { b1: 4 }, minQ: { b1: 3 }, on: false }, 'b1', 2), null);
    assert.equal(SM.lowOf({ q: { b1: 4 }, minQ: { b1: 3 }, track: false }, 'b1', 2), null);
    assert.equal(SM.lowOf({ q: { b1: 4 }, minQ: { b1: 3 } }, 'b1', 0), null);
    assert.equal(SM.lowOf({ q: { b1: 4 }, minQ: { b1: 3 } }, 'b1', -2), null);
    assert.equal(SM.lowOf(null, 'b1', 2), null);
  });
  it('סניף בלי כמות (q חסר) = 0 – כבר מתחת, אין התראה', () => {
    assert.equal(SM.lowOf({ q: { b2: 9 }, minQ: { b1: 3 } }, 'b1', 1), null);
  });
});

// G2 (21.12.2026): הצעת מינימום לפי קצב מכירות – sugOf, addQty
describe('sugOf / addQty – הצעת מינימום (G2)', () => {
  it('נוסחה: ceil(נטו/30 × זמן הגעה × 1.2)', () => {
    assert.equal(SM.sugOf(30, 30, 20, 0.2), 24); // יחידה ליום × 20 × 1.2
    assert.equal(SM.sugOf(15, 30, 20, 0.2), 12);
    assert.equal(SM.sugOf(1, 30, 20, 0.2), 1); // 0.8 ← 1
    assert.equal(SM.sugOf(10, 30, 7, 0.2), 3); // 2.8 ← 3
    assert.equal(SM.sugOf(25, 30, 20, 0.2), 20); // בדיוק 20 – לא 21 (שגיאת נקודה צפה)
    assert.equal(SM.sugOf(30), 24); // ברירות מחדל: 30 יום, 20 יום, 20%
  });
  it('אין מכירות / נטו שלילי / לא מספר ← אין הצעה', () => {
    for (const v of [0, -3, NaN, null, undefined, '5']) assert.equal(SM.sugOf(v, 30, 20, 0.2), null);
  });
  it('תקרה', () => { assert.equal(SM.sugOf(1e9, 30, 120, 0.2), SM.SUG_MAX); });
  it('addQty: רק הסניף, בלי void, החזרות מקזזות, נתונים חסרים מדולגים', () => {
    const sales = [
      { br: 'b1', st: 'ok', lines: [{ pid: 'p1', qty: 3 }, { pid: 'p2', qty: 1 }, { n: 'בלי מוצר', qty: 5 }, { pid: 'p1', qty: -2 }, { pid: 'p1', qty: 'x' }] },
      { br: 'b1', st: 'void', lines: [{ pid: 'p1', qty: 100 }] },
      { br: 'b2', lines: [{ pid: 'p1', qty: 50 }] },
      { br: 'b1' }, null, { br: 'b1', lines: 'x' },
      { br: 'b1', lines: [{ pid: 'p1', qty: 2.5 }, null, { pid: 'bad/id', qty: 1 }] },
    ];
    const s = SM.addQty({}, sales, 'b1', 1);
    assert.deepEqual(s, { p1: 5.5, p2: 1 });
    const r = SM.addQty({}, [{ br: 'b1', lines: [{ pid: 'p1', qty: 1.5 }, { pid: 'p2', qty: 1 }] }], 'b1', 1);
    const net = (p) => s[p] - (r[p] || 0);
    assert.equal(net('p1'), 4);
    assert.equal(SM.sugOf(net('p2'), 30, 20, 0.2), null); // נמכר והוחזר – אין הצעה
    assert.deepEqual(SM.addQty({}, [{ lines: [{ pid: 'p9', qty: 2 }] }], '_', 1), { p9: 2 }); // עסק בלי סניפים
  });
  it('מוצר עונתי: מכירות מחוץ לחלון לא נקראות (החלון בשאילתה) – רק החודש האחרון קובע', () => {
    assert.equal(SM.sugOf(SM.addQty({}, [], 'b1', 1).p1, 30, 20, 0.2), null);
  });
});
