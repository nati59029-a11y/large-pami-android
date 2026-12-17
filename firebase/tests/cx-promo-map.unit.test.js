'use strict';
// שלב 3: ייבוא מבצעים מכספית – ההמרה הטהורה (functions/lib/cx-promo-map.js). כל הנתונים מומצאים.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../functions/lib/cx-promo-map.js');
const PP = require('../functions/lib/pos-promo.js');

const T = '2026-12-17';
const base = (o) => Object.assign({ xid: '501', act: true, nm: 'קולה  2 ב-12', dt: 'Fix', tiers: 1, grp: false, cust: false, tm: false, unk: 0, bm: 'mul', qty: 2, val: 12, from: '2026-12-01', to: '2026-12-31', it: [{ c: '101' }, { c: '102', b: '7290000000024' }] }, o);
const cl = (o) => { const r = M.clean(base(o)); assert.ok(r.c, JSON.stringify(r)); return r.c; };
const all = { pids: ['p1', 'p2'], miss: [] };

describe('cx-promo-map – אימות הקלט מהתוסף', () => {
  it('מפתח לא מוכר / סוג לא צפוי → err (לא ניחוש)', () => {
    for (const [o, e] of [[{ x: 1 }, 'key'], [{ xid: 'a1' }, 'xid'], [{ xid: 501 }, 'xid'], [{ act: 1 }, 'act'], [{ tiers: 1.5 }, 'tiers'], [{ grp: 'no' }, 'grp'], [{ cust: undefined }, 'cust'],
      [{ bm: 'x' }, 'bm'], [{ qty: 'שלוש' }, 'qty'], [{ val: {} }, 'val'], [{ from: 5 }, 'from'], [{ it: 'a' }, 'it'], [{ it: [{ c: 'a b' }] }, 'it'], [{ it: [{}] }, 'it'], [{ it: [{ c: '1', z: 1 }] }, 'it'],
      [{ it: [{ b: '12ab' }] }, 'it'], [{ it: Array.from({ length: 501 }, () => ({ c: '1' })) }, 'it'], [{ unk: -1 }, 'unk']]) assert.equal(M.clean(base(o)).err, e, JSON.stringify(o));
    assert.equal(M.clean(null).err, 'item');
    assert.equal(M.clean([]).err, 'item');
  });
  it('מספרים כמחרוזת (כמו בניקוי של התוסף) מתקבלים; שם מנורמל וקצוץ ל-80', () => {
    const c = cl({ qty: '3', val: '19.90', nm: '  א'.concat('ב'.repeat(100)) });
    assert.deepEqual([c.qty, c.val, c.nm.length, c.nm[0]], [3, 19.9, 80, 'א']);
  });
});

describe('cx-promo-map – תאריכים', () => {
  it('פורמטים מוכרים, ריק, לא תקין, אזור זמן → לא תקין', () => {
    assert.equal(M.dateOf('2026-12-01'), '2026-12-01');
    assert.equal(M.dateOf('2026-12-01 23:59:00'), '2026-12-01');
    assert.equal(M.dateOf('2026-12-01T00:00:00'), '2026-12-01');
    assert.equal(M.dateOf('1/2/2027'), '2027-02-01');
    assert.equal(M.dateOf('31.12.2026 10:00'), '2026-12-31');
    assert.deepEqual([M.dateOf(''), M.dateOf(null), M.dateOf(undefined)], ['', '', '']);
    for (const v of ['2026-02-30', '31/02/2026', '2026-12-01T22:00:00Z', '2026-12-01T00:00:00+02:00', '2026-13-01', 'מחר', 20261201, '1999-01-01', '2026-12-01 25:00']) assert.equal(M.dateOf(v), null, String(v));
  });
});

describe('cx-promo-map – סוג 1 (X יחידות ב-Y ₪) מול מנוע המבצעים', () => {
  it('qty 1 → fixed (מחיר ליחידה, באגורות); qty 2 בכפולות → nForX cnt 2; עובר את PosPromo.check ונותן את המחיר בקופה', () => {
    const f = M.build(cl({ qty: 1, val: 5.9 }), T, all);
    assert.equal(f.ro, false);
    assert.deepEqual([f.doc.type, f.doc.price, f.doc.cnt, f.doc.src, f.doc.on, f.doc.ro], ['fixed', 590, undefined, 'cx', true, false]);
    assert.equal(PP.check(f.doc), null);
    const n = M.build(cl({}), T, all);
    assert.deepEqual([n.doc.type, n.doc.cnt, n.doc.price, n.doc.pids.join(','), n.doc.from, n.doc.to], ['nForX', 2, 1200, 'p1,p2', '2026-12-01', '2026-12-31']);
    assert.equal(PP.check(n.doc), null);
    // במנוע: 2 קולה ב-8 ₪ ליחידה → 12 ₪ ביחד
    const at = Date.UTC(2026, 11, 17, 10);
    const r = PP.apply([{ pid: 'p1', qty: 2, unit: 800 }], [Object.assign({ id: 'cx_501' }, n.doc)], { at });
    assert.equal(r.lines[0].pdisc, 400);
    const r1 = PP.apply([{ pid: 'p1', qty: 3, unit: 800 }], [Object.assign({ id: 'cx_9' }, f.doc)], { at });
    assert.equal(r1.lines[0].pdisc, 3 * (800 - 590));
    assert.ok(!('crAt' in n.doc) && !('cx' in n.doc), 'בלי crAt ובלי cx:q – לא חוזר לכספית');
  });
  it('לצפייה בלבד: כמות שבר (3.01), "לפחות" / לא ידוע, ערך לא תקין, אגורות חלקיות, רמות, קבוצות, לקוחות, שעות, מפתח לא מוכר, סוג אחר', () => {
    const why = (o, m) => { const r = M.build(cl(o), T, m || all); assert.equal(r.ro, true, JSON.stringify(o)); assert.ok(!PP.TYPES.includes(r.doc.type), 'המנוע לא מכיר את הסוג'); assert.equal(r.doc.price, undefined); return r.doc.why; };
    assert.deepEqual(why({ qty: 3.01 }), ['qty']);
    assert.deepEqual(why({ qty: '3.01' }), ['qty']);
    assert.deepEqual(why({ qty: 0 }), ['qty']);
    assert.deepEqual(why({ qty: 101 }), ['qty']);
    assert.deepEqual(why({ qty: null }), ['qty']);
    assert.deepEqual(why({ bm: 'min' }), ['mode']);
    assert.deepEqual(why({ bm: undefined }), ['mode']);
    assert.deepEqual(why({ val: 0 }), ['value']);
    assert.deepEqual(why({ val: -5 }), ['value']);
    assert.deepEqual(why({ val: 12.345 }), ['value']);
    assert.deepEqual(why({ val: 100001 }), ['value']);
    assert.deepEqual(why({ val: '' }), ['value']);
    assert.deepEqual(why({ tiers: 2 }), ['tier']);
    assert.equal(M.build(cl({ tiers: 2 }), T, all).doc.type, 'cxTier');
    assert.deepEqual(why({ tiers: 0 }), ['tier']);
    assert.deepEqual(why({ grp: true }), ['grp']);
    assert.deepEqual(why({ cust: true }), ['cust']);
    assert.deepEqual(why({ tm: true }), ['time']);
    assert.deepEqual(why({ unk: 2 }), ['keys']);
    assert.deepEqual(why({ dt: 'Percent' }), ['type']);
    assert.equal(M.build(cl({ dt: 'Percent' }), T, all).doc.type, 'cxOther');
    assert.deepEqual(why({ dt: '' }), ['type']);
    assert.deepEqual(why({ from: '2027-01-10', to: '2027-01-01' }), ['dates'], 'תאריך הפוך');
    assert.deepEqual(why({ to: '2026-12-01T00:00:00Z' }), ['dates']);
    assert.deepEqual(why({ it: [] }, { pids: [], miss: [] }), ['no-items']);
    assert.deepEqual(why({ qty: 3.01, cust: true, val: -1 }), ['cust', 'qty', 'value']);
    assert.equal(M.build(cl({ dt: 'fix', qty: 1 }), T, all).ro, false, 'Fix בלי תלות באותיות גדולות');
  });
  it('התאמה חלקית → לצפייה בלבד עם קודי הפריט החסרים; בלי אף מוצר → לצפייה', () => {
    const r = M.build(cl({}), T, { pids: ['p1'], miss: ['102'] });
    assert.deepEqual([r.ro, r.doc.type, r.doc.why, r.doc.miss, r.doc.pids, r.miss], [true, 'cxFix', ['miss'], ['102'], ['p1'], 1]);
    assert.equal(M.build(cl({}), T, { pids: [], miss: [] }).ro, true);
  });
  it('תאריכים ופעילות: עתידי → כבוי עד התאריך (ובתאריך – פעיל); הסתיים / לא פעיל → skip (on:false); בלי תאריכים – פעיל', () => {
    const fut = M.build(cl({ from: '2026-12-20', to: '' }), T, all);
    assert.deepEqual([fut.on, fut.skip, fut.ro, fut.doc.to], [false, undefined, false, undefined]);
    const onDay = M.build(cl({ from: '2026-12-20', to: '' }), '2026-12-20', all);
    assert.equal(onDay.on, true);
    assert.notEqual(onDay.h, fut.h, 'הטביעה משתנה כשהמבצע נדלק – כדי שהשרת יעדכן');
    const ended = M.build(cl({ to: '2026-12-16' }), T, all);
    assert.deepEqual([ended.on, ended.skip], [false, 'ended']);
    const off = M.build(cl({ act: false }), T, all);
    assert.deepEqual([off.on, off.skip], [false, 'off']);
    const none = M.build(cl({ from: '', to: '' }), T, all);
    assert.deepEqual([none.on, none.doc.from, none.doc.to], [true, undefined, undefined]);
  });
  it('טביעה יציבה: אותו קלט → אותה טביעה (גם בסדר מוצרים אחר); שינוי מחיר / התאמה → טביעה אחרת', () => {
    const a = M.build(cl({}), T, { pids: ['p2', 'p1'], miss: [] }), b = M.build(cl({}), T, all);
    assert.equal(a.h, b.h);
    assert.notEqual(M.build(cl({ val: 13 }), T, all).h, b.h);
    assert.notEqual(M.build(cl({}), T, { pids: ['p1'], miss: ['102'] }).h, b.h);
    assert.match(b.h, /^[0-9a-f]{24}$/);
  });
  it('שם ריק → "מבצע <מזהה>"', () => {
    assert.equal(M.build(cl({ nm: '   ' }), T, all).doc.n, 'מבצע 501');
  });
});
