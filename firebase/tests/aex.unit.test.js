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
    assert.deepEqual(cfg(null), { noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20, dsp: 10 }); // dsp – שלב F: תזכורת מחלוקת 10 ימים אחרי זמן ההגעה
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

// אליאקספרס סבב 1 שלב D (21.12.2026): הפונקציות הטהורות של aex-req.js – קישור, שורה, חלוקת סכום, קנייה חריגה
describe('aex-req – קישור ושורה', () => {
  let R;
  before(() => { R = require('../functions/aex-req.js')._core; });
  const bad = (fn, reason) => assert.throws(fn, (e) => e && e.details && e.details.reason === reason);
  it('קישור: רק https של אליאקספרס (הדומיין או תת־דומיין); כל השאר נדחה', () => {
    for (const u of ['https://www.aliexpress.com/item/1005006123456789.html', 'https://he.aliexpress.com/item/1.html', 'https://a.aliexpress.com/_mK1', 'https://aliexpress.ru/item/1.html', 'https://www.aliexpress.us/item/1.html']) assert.ok(R.urlOf(u).startsWith('https://'), u);
    for (const u of ['http://www.aliexpress.com/item/1.html', 'https://aliexpress.com.evil.io/x', 'https://evilaliexpress.com/x', 'https://www.alipay.com/x', 'https://login.alibaba.com/', 'https://aliexpress.com@evil.io/', 'https://u:p@www.aliexpress.com/', 'https://www.aliexpress.com:8443/x', 'javascript:alert(1)', 'intent://x', 'aliexpress.com/item/1', '', 5, null, 'https://' + 'a'.repeat(1000) + '.aliexpress.com/']) bad(() => R.urlOf(u), 'bad-url');
  });
  it('שורה: כמות שלמה 1–999, מחיר ליחידה ≥ 1 אגורה, est = מחיר × כמות; שם או קישור חובה; מוצר מהקטלוג רק "למלאי"', () => {
    const l = R.lineIn({ url: 'https://www.aliexpress.com/item/1.html', qty: 3, unit: 1990, var: 'אדום, XL', stock: true, pid: 'p1' });
    assert.deepEqual([l.n, l.qty, l.unit, l.est, l.var, l.stock, l.pid], ['מוצר מאליאקספרס', 3, 1990, 5970, 'אדום, XL', true, 'p1']);
    assert.equal(R.lineIn({ n: 'כבל', qty: 1, unit: 1 }).stock, false);
    for (const q of [0, -1, 1.5, 1000, '2', null]) bad(() => R.lineIn({ n: 'x', qty: q, unit: 100 }), 'bad-qty');
    for (const u of [0, -100, 10.5, '100', NaN, 10000001]) bad(() => R.lineIn({ n: 'x', qty: 1, unit: u }), 'bad-amount');
    bad(() => R.lineIn({ qty: 1, unit: 100 }), 'bad-name');
    bad(() => R.lineIn({ n: 'x', qty: 1, unit: 100, pid: 'p1' }), 'bad-line');
    bad(() => R.lineIn({ n: 'x', qty: 1, unit: 100, stock: 'yes' }), 'bad-line');
    bad(() => R.lineIn({ n: 'x', qty: 1, unit: 100, price: 1 }), 'bad-field');
    bad(() => R.lineIn({ n: '4580 1234 5678 9012', qty: 1, unit: 100 }), 'card-like');
    bad(() => R.linesIn([]), 'bad-lines');
    bad(() => R.linesIn(new Array(31).fill({ n: 'x', qty: 1, unit: 1 })), 'bad-lines');
  });
  it('חלוקת הסכום ששולם לשורות לפי המשוער – סכום מדויק, בלי שגיאת עיגול', () => {
    const L = [{ est: 1000 }, { est: 2000 }, { est: 3000 }];
    assert.deepEqual(R.split(6001, L), [1000, 2000, 3001]);
    const s = R.split(1000, [{ est: 1 }, { est: 1 }, { est: 1 }]);
    assert.equal(s.reduce((a, b) => a + b, 0), 1000);
    assert.deepEqual(R.amtsIn([{ i: 1, amt: 30 }, { i: 0, amt: 70 }], 100, [{ est: 1 }, { est: 1 }]), [70, 30]);
    bad(() => R.amtsIn([{ i: 0, amt: 70 }, { i: 1, amt: 20 }], 100, [{ est: 1 }, { est: 1 }]), 'bad-amount');
    bad(() => R.amtsIn([{ i: 0, amt: 70 }, { i: 0, amt: 30 }], 100, [{ est: 1 }, { est: 1 }]), 'bad-line');
    bad(() => R.amtsIn([{ i: 0, amt: -1 }], 100, [{ est: 1 }]), 'bad-amount');
  });
  it('קנייה חריגה: יותר מ-5% מעל המאושר; בדיוק 5% – לא', () => {
    assert.equal(R.overOf(10500, 10000), null);
    assert.deepEqual(R.overOf(10501, 10000), { why: 'pct', pct: 5.01, apr: 10000, paid: 10501 });
    assert.equal(R.overOf(9000, 10000), null);
    assert.equal(R.overOf(10000, 10000), null);
    assert.equal(R.overOf(50, 0).why, 'pct');
  });
});
