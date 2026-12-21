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
