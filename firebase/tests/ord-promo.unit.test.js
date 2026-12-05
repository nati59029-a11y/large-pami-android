'use strict';
// מבצעים בהזמנות (5.12.2026): lib/ord-promo.js – אותו קובץ באפליקציה (www/ord-promo-calc.js), ותוצאות מעל PosPromo.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const OP = require('../functions/lib/ord-promo');

const at = Date.now();
const P = [{ id: 'a', n: '1+1', type: 'bxgy', on: true, buy: ['x'], get: ['x'] }, { id: 'b', n: '10%', type: 'pct', on: true, pct: 10, pids: ['y'] }];
describe('OrdPromo', () => {
  it('אותו קובץ בשרת ובאפליקציה', () => {
    assert.equal(fs.readFileSync(path.join(__dirname, '..', 'functions', 'lib', 'ord-promo.js'), 'utf8'), fs.readFileSync(path.join(__dirname, '..', '..', 'app-source', 'www', 'ord-promo-calc.js'), 'utf8'));
  });
  it('1+1 ואחוז; מחיר אישי נמוך גובר; שורה לא זכאית – בלי מבצע', () => {
    const r = OP.calc([{ pid: 'x', qty: 2, base: 10, def: 10, elig: true }, { pid: 'y', qty: 1, base: 10, def: 8, elig: true }, { pid: 'y', qty: 1, base: 10, def: 10, elig: true }, { pid: 'y', qty: 1, base: 10, def: 10, elig: false }], P, { at, br: 'b1' });
    assert.deepEqual(r, [{ unit: 5, id: 'a', n: '1+1' }, null, { unit: 9, id: 'b', n: '10%' }, null]);
  });
  it('סניף (brs), כבוי ותאריכים', () => {
    assert.equal(OP.calc([{ pid: 'y', qty: 1, base: 10, def: 10, elig: true }], [Object.assign({}, P[1], { brs: ['b2'] })], { at, br: 'b1' })[0], null);
    assert.equal(OP.calc([{ pid: 'y', qty: 1, base: 10, def: 10, elig: true }], [Object.assign({}, P[1], { on: false })], { at, br: 'b1' })[0], null);
    assert.equal(OP.calc([{ pid: 'y', qty: 1, base: 10, def: 10, elig: true }], [Object.assign({}, P[1], { to: '2020-01-01' })], { at, br: 'b1' })[0], null);
  });
  it('"הוסף עוד" ומוצר במבצע', () => {
    assert.deepEqual(OP.near('x', 1, P, { at }), { need: 1, id: 'a', n: '1+1', txt: '1+1' });
    assert.equal(OP.near('x', 2, P, { at }), null);
    assert.equal(OP.has('y', P, { at }), true); assert.equal(OP.has('z', P, { at }), false);
  });
});
