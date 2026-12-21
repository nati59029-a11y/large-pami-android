'use strict';
// אליאקספרס סבב 1 שלב B (21.12.2026): הפונקציות הטהורות של aex.js – limitOf (מתי צריך אישור מנהל), effOf (ברירות מחדל), cfgOf, agIn, monKey.
// בלי אמולטור. שימוש: node --test tests/aex.unit.test.js
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

let A;
before(() => {
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: 'demo-largpeami' });
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = 'demo-largpeami';
  A = require('../functions/aex.js')._core;
});
const cfg = (x) => A.cfgOf(x || {});
const emp = (u, c) => A.effOf(u, c || cfg(), false);

describe('aex – ברירות מחדל', () => {
  it('עסק בלי הגדרות: 200/500/1000 ₪ באגורות, סף בלי אישור 500 ₪, זמן הגעה 20; בלי מתג "פעיל" של המנהל; הפעלה בלי רמה = buy', () => {
    assert.deepEqual(cfg(null), { noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20 });
    assert.equal(cfg({ on: true }).on, undefined); // שדה on ישן – לא נקרא
    assert.equal(A.SET_BY, 'mgr');
    assert.equal(A.LV_DEF, 'buy');
  });
  it('ערכים לא תקינים במסמך – נשארת ברירת המחדל', () => {
    const c = cfg({ on: 'yes', defItem: -1, defBuy: 1.5, defMon: '100', noAprMax: NaN, lead: 0 });
    assert.deepEqual(c, A.DEF);
  });
  it('עובד: שדה חסר = ברירת המחדל של העסק; מנהל = free בלי תקרות; בלי מסמך / רמה לא מוכרת = בלי הרשאה', () => {
    const c = cfg({ defItem: 10000 });
    assert.deepEqual(emp({ lv: 'buy', mon: 30000 }, c), { lv: 'buy', item: 10000, buy: 50000, mon: 30000 });
    assert.deepEqual(A.effOf(null, c, true), { lv: 'free', item: null, buy: null, mon: null });
    assert.equal(emp(null).lv, null);
    assert.equal(emp({ lv: 'admin' }).lv, null);
  });
});

describe('aex – limitOf', () => {
  const buy = emp({ lv: 'buy' });
  it('רמות: אין הרשאה / חיפוש – אין בקשה; בקשת קנייה – תמיד אישור; בלי הגבלה – תמיד מותר', () => {
    assert.deepEqual(A.limitOf(emp(null), cfg(), 0, 100, 100), { need: 'no', why: 'lv' });
    assert.deepEqual(A.limitOf(emp({ lv: 'look' }), cfg(), 0, 100, 100), { need: 'no', why: 'lv' });
    assert.deepEqual(A.limitOf(emp({ lv: 'req' }), cfg(), 0, 100, 100), { need: 'apr', why: 'lv' });
    assert.deepEqual(A.limitOf(emp({ lv: 'free' }), cfg(), 99999, 9000000, 9000000), { ok: true });
    // ניצול חודשי מעל התקרה הכללית (100,000 ₪) – לא נחסם (מנהל / free); עובד buy – אישור לפי החודשי
    assert.deepEqual(A.limitOf(A.effOf(null, cfg(), true), cfg(), 10000001, 5000, 5000), { ok: true });
    assert.deepEqual(A.limitOf(emp({ lv: 'free' }), cfg(), 50000000, 5000, 5000), { ok: true });
    assert.deepEqual(A.limitOf(buy, cfg(), 10000001, 5000, 5000), { need: 'apr', why: 'mon' });
  });
  it('גבולות בדיוק על התקרה: מוצר 200 ₪ מותר, 200.01 – אישור', () => {
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 20000, 20000), { ok: true });
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 20001, 20001), { need: 'apr', why: 'item' });
  });
  it('ברירת המחדל: קנייה עד 500 ₪ בלי אישור (מחיר היחידה עד 200 ₪); 500.01 – אישור', () => {
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 50000, 20000), { ok: true }); // למשל 5 יחידות × 100 ₪ – מחיר יחידה 100, לא 500
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 40000, 10000), { ok: true });
  });
  it('קנייה 500 ₪ מותרת, 500.01 – אישור', () => {
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 50000, 10000), { ok: true });
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 50001, 10000), { need: 'apr', why: 'buy' });
  });
  it('חודשי: 600 שנוצלו + 400 = 1000 מותר; + 400.01 – אישור; חודש חדש (ניצול 0) – מותר', () => {
    assert.deepEqual(A.limitOf(buy, cfg(), 60000, 40000, 20000), { ok: true });
    assert.deepEqual(A.limitOf(buy, cfg(), 60000, 40001, 20000), { need: 'apr', why: 'mon' });
    assert.deepEqual(A.limitOf(buy, cfg(), 0, 40001, 20000), { ok: true });
  });
  it('סף בלי אישור של העסק נמוך מתקרת העובד – גובר; 0 = לא הוגדר', () => {
    assert.deepEqual(A.limitOf(buy, cfg({ noAprMax: 30000 }), 0, 30001, 10000), { need: 'apr', why: 'buy' });
    assert.deepEqual(A.limitOf(buy, cfg({ noAprMax: 30000 }), 0, 30000, 10000), { ok: true });
    assert.deepEqual(A.limitOf(buy, cfg({ noAprMax: 90000 }), 0, 50001, 10000), { need: 'apr', why: 'buy' });
  });
  it('סכום שלילי / שבר / NaN / מחרוזת / מעל התקרה הכללית – נדחים', () => {
    for (const bad of [-1, 1.5, NaN, Infinity, '100', null, undefined, A.AG_MAX + 1]) {
      assert.throws(() => A.limitOf(buy, cfg(), 0, bad, 0), (e) => e.details && e.details.reason === 'bad-amount', String(bad));
      if (bad !== A.AG_MAX + 1) assert.throws(() => A.limitOf(buy, cfg(), bad, 0, 0), (e) => e.details && e.details.reason === 'bad-amount', String(bad)); // ניצול – בלי תקרה כללית
    }
  });
});

describe('aex – monKey (שעון ישראל)', () => {
  it('31.12 22:30 UTC = כבר ינואר בישראל', () => {
    assert.equal(A.monKey(Date.UTC(2026, 11, 31, 22, 30)), '2027-01');
    assert.equal(A.monKey(Date.UTC(2026, 11, 31, 21, 0)), '2026-12');
  });
});
