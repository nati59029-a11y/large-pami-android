'use strict';
// שלב 3: ייבוא מבצעים מכספית – ההמרה הטהורה (functions/lib/cx-promo-map.js). כל הנתונים מומצאים.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const M = require('../functions/lib/cx-promo-map.js');
const PP = require('../functions/lib/pos-promo.js');

const T = '2026-12-17';
const base = (o) => Object.assign({ xid: '501', act: true, nm: 'קולה  2 ב-12', dt: 'Fix', tiers: 1, grp: false, cust: false, tm: false, sel: false, wt: false, pad: false, hbc: false, aw: true, mba: 1, unk: 0, bm: 'mul', qty: 2, val: 12, from: '2026-12-01', to: '2026-12-31', it: [{ c: '101' }, { c: '102', b: '7290000000024' }] }, o);
const cl = (o) => { const r = M.clean(base(o)); assert.ok(r.c, JSON.stringify(r)); return r.c; };
const all = { pids: ['p1', 'p2'], miss: [] };

describe('cx-promo-map – אימות הקלט מהתוסף', () => {
  it('מפתח לא מוכר / סוג לא צפוי → err (לא ניחוש)', () => {
    for (const [o, e] of [[{ x: 1 }, 'key'], [{ xid: 'a1' }, 'xid'], [{ xid: 501 }, 'xid'], [{ act: 1 }, 'act'], [{ tiers: 1.5 }, 'tiers'], [{ grp: 'no' }, 'grp'], [{ cust: undefined }, 'cust'],
      [{ bm: 'x' }, 'bm'], [{ bm: 'min' }, 'bm'], [{ qty: 'שלוש' }, 'qty'], [{ val: {} }, 'val'], [{ from: 5 }, 'from'], [{ it: 'a' }, 'it'], [{ it: [{ c: '1', z: 1 }] }, 'it'],
      [{ it: Array.from({ length: 501 }, () => ({ c: '1' })) }, 'it'], [{ unk: -1 }, 'unk'], [{ sel: undefined }, 'sel'], [{ aw: 1 }, 'aw'], [{ mba: 'x' }, 'mba'], [{ nm: 5 }, 'nm']]) assert.equal(M.clean(base(o)).err, e, JSON.stringify(o));
    assert.equal(M.clean(null).err, 'item');
    assert.equal(M.clean([]).err, 'item');
  });
  it('סבב בדיקה 1: ערך פגום בשורת פריט לא דוחה את המנה – נזרק ונספר; שורה ריקה → לצפייה בלבד (items)', () => {
    const c = cl({ it: [{ c: '201', b: '12' }, { c: 'a b', b: '7290000000024' }, { b: '12ab' }, {}, { c: 203 }, { c: '201', b: '12' }] });
    assert.deepEqual(c.it, [{ c: '201', b: '' }, { c: '', b: '7290000000024' }, { c: '203', b: '' }]);
    assert.deepEqual([c.drop, c.bad], [4, 2]);
    assert.deepEqual(M.build(c, T, { pids: ['p1', 'p2', 'p3'], miss: [] }).doc.why, ['items']);
    assert.equal(cl({ nm: 'א'.repeat(500) }).nm.length, 80, 'שם ארוך – נחתך, לא נדחה');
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
    for (const q of [1, 2]) { const r = M.build(cl({ bm: 'one', qty: q }), T, all); assert.deepEqual([r.ro, r.doc.maxPerCust], [false, q], 'פעם אחת בעסקה (28.12.2026)'); }
    assert.deepEqual(why({ bm: undefined }), ['mode']);
    assert.deepEqual(why({ sel: true }), ['sel']);
    assert.deepEqual(why({ wt: true }), ['weight']);
    assert.deepEqual(why({ pad: true }), ['pad']);
    assert.deepEqual(why({ hbc: true }), ['pbc']);
    assert.deepEqual(why({ aw: false }), ['stack']);
    assert.deepEqual(why({ mba: 2 }), ['amount']);
    assert.equal(M.build(cl({ mba: null }), T, all).ro, false, 'minimum_buy_amount לא קיים – בסדר');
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
  it('התאמה חלקית → חל על מה שהותאם, והקודים החסרים נשמרים; בלי אף מוצר → לצפייה; מחיר חריג → לצפייה', () => {
    const r = M.build(cl({}), T, { pids: ['p1'], miss: ['102'] });
    assert.deepEqual([r.ro, r.doc.type, r.doc.why, r.doc.miss, r.doc.pids, r.miss], [false, 'nForX', undefined, ['102'], ['p1'], 1]);
    assert.deepEqual(M.build(cl({}), T, { pids: [], miss: ['102'] }).doc.why, ['miss']);
    const v = M.build(cl({}), T, all).doc, unit = v.price / v.cnt;
    assert.deepEqual([M.build(cl({}), T, Object.assign({ pr: Math.ceil(unit / 0.44) }, all)).doc.why, M.build(cl({}), T, Object.assign({ pr: Math.ceil(unit * 2) }, all)).ro], [['low'], false], '1+1 (50%) עובר; פחות מ-45% מהמחיר – לבדיקה');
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

describe('cx-promo-map – fromCaspit (המפתחות האמיתיים, fixture מומצא)', () => {
  const FX = require('./fixtures/cx-promo-get.json');
  const J = () => JSON.parse(JSON.stringify(FX));
  const go = (j, act) => { const r = M.clean(M.fromCaspit(j, act === undefined ? true : act)); assert.ok(r.c, JSON.stringify(r)); return r.c; };
  it('מבצע טיפוסי: איחוד הפריטים מכל salim[0][*], code = קוד פריט, ברקוד קצר נזרק; בכפולות → nForX', () => {
    const c = go(J());
    assert.deepEqual([c.xid, c.act, c.nm, c.dt, c.tiers, c.qty, c.val, c.bm, c.mba, c.grp, c.cust, c.tm, c.sel, c.wt, c.unk], ['4501', true, 'שתייה 2 ב-12', 'Fix', 1, 2, 12, 'mul', 1, false, false, false, false, false, 0]);
    assert.deepEqual(c.it, [{ c: '201', b: '7290000002013' }, { c: '202', b: '' }, { c: '203', b: '' }]);
    assert.equal(c.drop, 1);
    const r = M.build(c, T, { pids: ['a', 'b', 'c'], miss: [] });
    assert.deepEqual([r.ro, r.doc.type, r.doc.cnt, r.doc.price, r.doc.from, r.doc.to, r.on], [false, 'nForX', 2, 1200, '2026-12-01', '2026-12-31', true]);
  });
  it('שעות ברירת מחדל ("כל היום") – לא הגבלה', () => {
    for (const [sh, sm, eh, em] of [[0, 0, 23, 59], [0, 0, 0, 0], [0, 0, 24, 0], [null, 0, null, null], ['0', '0', '23', '59']]) {
      const j = J(); Object.assign(j.promotion, { start_hour: sh, start_minute: sm, end_hour: eh, end_minute: em, happy_hour_starting_minutes: 0, happy_hour_ending_minutes: 0 });
      const r = M.build(go(j), T, { pids: ['a', 'b', 'c'], miss: [] });
      assert.equal(r.ro, false, JSON.stringify([sh, sm, eh, em, r.doc.why]));
    }
  });
  it('שמרני – כל אחד מאלה → לצפייה בלבד', () => {
    const ro = (f, w, act) => { const j = J(); f(j.promotion); const r = M.build(go(j, act), T, { pids: ['a', 'b', 'c'], miss: [] }); assert.equal(r.ro, true, w); assert.ok(r.doc.why.includes(w), w + ': ' + JSON.stringify(r.doc.why)); };
    ro((p) => { p.data.salim[0][1].selectAllMode = true; }, 'sel');
    ro((p) => { p.data.salim[0][0].filter.by_code = '20'; }, 'sel');
    ro((p) => { delete p.data.salim[0][0].selectAllMode; p.data.salim[0][0].selectAllMode = 'yes'; }, 'sel');
    ro((p) => { p.data.salim[0][1].manualySelectedRows[0].has_weight = true; }, 'weight');
    ro((p) => { p.data.is_item_groups_promotion = true; }, 'grp');
    ro((p) => { delete p.data.is_item_groups_promotion; }, 'grp');
    ro((p) => { p.customer_group_id = 3; }, 'cust');
    ro((p) => { p.is_club_member_only = true; }, 'cust');
    ro((p) => { p.club_memeber_promotion_type = 1; }, 'cust');
    ro((p) => { p.is_happy_hour = true; }, 'time');
    ro((p) => { p.start_hour = 8; }, 'time');
    ro((p) => { p.happy_hour_days = '1,2'; }, 'time');
    ro((p) => { p.start_hour = 0; p.start_minute = 30; }, 'time');
    ro((p) => { p.end_hour = 18; p.end_minute = 0; }, 'time');
    ro((p) => { p.happy_hour_starting_hour = 10; }, 'time');
    ro((p) => { p.promotion_as_discount = true; }, 'pad');
    ro((p) => { p.has_barcode = true; }, 'pbc');
    ro((p) => { p.quantity_sal2 = 3; }, 'tier');
    ro((p) => { p.discount_percent1 = 10; }, 'tier');
    ro((p) => { p.data.salim.push([]); }, 'tier');
    ro((p) => { delete p.allow_multiple_times_same_sale; }, 'mode');
    ro((p) => { p.minimum_buy_amount = 50; }, 'amount');
    ro((p) => { p.allow_with_other_promotions = false; }, 'stack');
    ro((p) => { p.minimum_buy_quantity = 3.01; }, 'qty');
    ro((p) => { p.minimum_buy_quantity = { x: 1 }; }, 'qty');
    ro((p) => { p.discount_type = 'Percent'; }, 'type');
    ro((p) => { p.data.discount_value = '13.00'; }, 'keys'); // אותו מפתח בשני מקומות בערכים שונים
    ro((p) => { p.data.salim[0][0].manualySelectedRows.push('x'); }, 'items');
    ro((p) => { p.data.salim = [{}]; }, 'sel');
  });
  it('לא פעיל: בעמודת הרשימה או is_active', () => {
    assert.equal(go(J(), false).act, false);
    const j = J(); j.promotion.is_active = false;
    assert.equal(go(j).act, false);
    assert.equal(M.build(go(j), T, { pids: ['a', 'b', 'c'], miss: [] }).skip, 'off');
  });
});
