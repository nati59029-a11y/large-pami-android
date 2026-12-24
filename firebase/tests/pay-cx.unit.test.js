'use strict';
// שעות מכספית → שכר (www/pay-cx-core.js, 24.12.2026). חישוב טהור, נתונים מומצאים.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../app-source/www/pay-cx-core.js');
let n = 0; const uid = () => 'n' + (++n);
const L = [{ br: 'א', e: '1' }], M = '2026-12';
const doc = (rows, br, e, at) => ({ br: br || 'א', e: e || '1', nm: 'דנה', at: at || 1, rows });
const run = (wh, rows, o) => { const p = C.plan(Object.assign({ sub: 's', links: L, wh, list: [doc(rows)], mon: M, today: '2026-12-20', uid }, o)); C.apply(wh, p); return p; };
const R = (d, i, o, b) => ({ d: '2026-12-' + d, i, o, b: b || 0 });
const hrs = (wh) => wh.map((w) => [w.d.slice(8), w.in, w.out, w.brk].join(' ')).sort();

describe('שעות מכספית לשכר', () => {
  it('נוספות פעם אחת, מתעדכנות ונמחקות עם כספית', () => {
    const wh = []; run(wh, [R('01', '08:00', '16:00', 30), R('02', '08:00', '15:00')]); assert.deepEqual(hrs(wh), ['01 08:00 16:00 30', '02 08:00 15:00 0']);
    const id = wh[0].id; let p = run(wh, [R('01', '08:00', '16:00', 30), R('02', '08:00', '15:00')]); assert.equal(p.add.length + p.upd.length + p.del.length, 0);
    p = run(wh, [R('01', '08:00', '17:00', 30)]); assert.deepEqual(hrs(wh), ['01 08:00 17:00 30']); assert.equal(wh[0].id, id);
  });
  it('בלי יציאה: היום – לא חריג ולא נספר; יום שעבר – חריג ולא נספר; כשנוספה יציאה – נכנס', () => {
    const wh = []; let p = run(wh, [R('19', '08:00', ''), R('20', '08:00', '')]); assert.equal(wh.length, 0); assert.deepEqual(p.issues.map((x) => [x.k, x.d]), [['noout', '2026-12-19']]);
    p = run(wh, [R('19', '08:00', '14:00'), R('20', '08:00', '')]); assert.equal(p.issues.length, 0); assert.deepEqual(hrs(wh), ['19 08:00 14:00 0']);
  });
  it('עריכה ביד לא נדרסת; שינוי בכספית אחרי העריכה – חריג, בלי ספירה כפולה', () => {
    const wh = []; run(wh, [R('01', '08:00', '16:00')]); wh[0].cx = { d: wh[0].d, in: '08:00', out: '16:00', brk: 0 }; wh[0].out = '18:00';
    let p = run(wh, [R('01', '08:00', '15:00')]); assert.deepEqual(hrs(wh), ['01 08:00 18:00 0']); assert.equal(p.issues.length, 0);
    p = run(wh, [R('01', '08:10', '15:00')]); assert.deepEqual(hrs(wh), ['01 08:00 18:00 0']); assert.deepEqual(p.issues.map((x) => x.k), ['chg']);
    p = run(wh, [R('01', '08:10', '15:00')]); assert.equal(p.add.length + p.upd.length, 0);
  });
  it('שורה שנמחקה / לא נספרת – לא חוזרת', () => {
    const wh = []; const p = run(wh, [R('01', '08:00', '16:00'), R('02', '08:00', '')], { skip: ['א|1|2026-12-01|08:00', 'א|1|2026-12-02|08:00'] }); assert.equal(wh.length, 0); assert.equal(p.issues.length, 0);
  });
  it('שעות שהוקלדו ביד באותו זמן – אין כפילות; משמרת אחרת באותו יום נכנסת', () => {
    const wh = [{ id: 'm', sub: 's', d: '2026-12-01', in: '08:00', out: '16:00', brk: 0, src: 'man' }]; const p = run(wh, [R('01', '08:05', '16:10'), R('01', '18:00', '20:00')]);
    assert.equal(p.man, 1); assert.deepEqual(hrs(wh), ['01 08:00 16:00 0', '01 18:00 20:00 0']);
  });
  it('חריגים: ארוכה מ-14 שעות, חפיפה בין סניפים; "תקין" מסיר; עד אחרי חצות – תקין', () => {
    const wh = []; let p = run(wh, [R('01', '06:00', '21:00'), R('03', '20:00', '02:00')]); assert.deepEqual(p.issues.map((x) => x.k), ['long']);
    wh.find((w) => w.d.endsWith('01')).okv = 1; p = run(wh, [R('01', '06:00', '21:00'), R('03', '20:00', '02:00')]); assert.equal(p.issues.length, 0);
    const w2 = [], links = L.concat({ br: 'ב', e: '9' }), list = [doc([R('05', '08:00', '14:00')]), doc([R('05', '13:00', '18:00')], 'ב', '9')]; p = C.plan({ sub: 's', links, wh: w2, list, mon: M, today: '2026-12-20', uid }); assert.deepEqual(p.issues.map((x) => x.k), ['over', 'over']);
  });
  it('רק העובד המקושר והחודש המבוקש; שעות של כרטיס אחר לא נוגעים', () => {
    const wh = [{ id: 'z', sub: 'q', d: '2026-12-01', in: '08:00', out: '09:00', src: 'cx', ck: 'א|7|2026-12-01|08:00' }];
    const p = C.plan({ sub: 's', links: L, wh, list: [doc([R('01', '08:00', '10:00'), { d: '2026-11-30', i: '08:00', o: '10:00', b: 0 }]), doc([R('01', '08:00', '10:00')], 'א', '7')], mon: M, today: '2026-12-20', uid }); assert.equal(p.add.length, 1); assert.equal(p.del.length, 0);
  });
  it('אנשים: אותו שם בשני סניפים = אחד; כפול באותו סניף = נפרדים', () => {
    const P = C.people([{ br: 'א', e: '1', nm: 'דנה' }, { br: 'ב', e: '5', nm: ' דנה ' }, { br: 'א', e: '2', nm: 'משה' }, { br: 'א', e: '3', nm: 'משה' }]); assert.deepEqual(P.map((x) => [x.nm, x.ids.length, x.dup]), [['דנה', 2, false], ['משה', 1, true], ['משה', 1, true]]);
  });
  describe('שעון אחד: כספית + אפליקציה', () => {
    const t = (d, h) => Date.parse('2026-12-' + d + 'T' + h + ':00+02:00'), A = (id, d, i, o, x) => Object.assign({ id, who: 'u', in: t(d, i), out: o ? t(d, o) : null }, x), xo = (id, d, h) => ({ id, who: 'c_s', in: t(d, h), out: t(d, h), xo: 1 });
    const both = (rows, app, wh, o) => { wh = wh || []; const p = run(wh, rows, Object.assign({ who: ['u', 'c_s'], app }, o)); return { h: hrs(wh), k: p.issues.map((x) => x.k), wh, p }; };
    it('כניסה בכספית ויציאה באפליקציה', () => { const r = both([R('01', '08:00', '', 30)], [xo('a', '01', '16:00')]); assert.deepEqual([r.h, r.k, r.wh[0].sr], [['01 08:00 16:00 30'], [], 'both']); });
    it('כניסה באפליקציה ויציאה בכספית (נרשמת שם ככניסה פתוחה) – גם כשהכניסה נסגרה אחר כך כ"כניסה בלבד"', () => { for (const a of [A('a', '01', '08:00', null), A('a', '01', '08:00', '08:00', { eo: 1 })]) assert.deepEqual([both([R('01', '16:00', '')], [a]).h, both([R('01', '16:00', '')], [a]).k], [['01 08:00 16:00 0'], []]); });
    it('שני השעונים מלאים – נספר פעם אחת; הפרש מעל חצי שעה – לבדיקה', () => { let r = both([R('01', '08:05', '16:00')], [A('a', '01', '08:00', '16:10')]); assert.deepEqual([r.h, r.k], [['01 08:00 16:10 0'], []]); r = both([R('01', '08:00', '12:00')], [A('a', '01', '08:00', '16:00')]); assert.deepEqual([r.h, r.k], [['01 08:00 16:00 0'], ['diff']]); });
    it('שעון אחד מלא ובשני חסרה יציאה – המלא קובע', () => { assert.deepEqual(both([R('01', '08:00', '')], [A('a', '01', '08:03', '16:00')]).h, ['01 08:03 16:00 0']); assert.deepEqual(both([R('01', '08:00', '16:00')], [A('a', '01', '08:03', null)]).h, ['01 08:00 16:00 0']); });
    it('רק באפליקציה; כניסה בשניהם בלי יציאה – חריג אחד; יציאה בלי כניסה – חריג', () => { const r = both([], [A('a', '01', '09:00', '12:00')]); assert.deepEqual([r.h, r.wh[0].sr], [['01 09:00 12:00 0'], 'app']); assert.deepEqual(both([R('01', '08:00', '')], [A('a', '01', '08:20', null)]).k, ['noout']); assert.deepEqual(both([], [xo('a', '01', '16:00')]).k, ['noin']); });
    it('השורה מתעדכנת כשהשעון השני מגיע אחר כך, בלי כפילות; שורה שנמחקה לא חוזרת; תיקון ידני נשמר', () => {
      const a = [A('a', '01', '08:00', '16:00')], wh = both([], a).wh, id = wh[0].id; let r = both([R('01', '08:02', '16:05')], a, wh); assert.deepEqual([r.h, wh.length, wh[0].id], [['01 08:00 16:05 0'], 1, id]);
      wh[0].cx = { d: wh[0].d }; wh[0].out = '15:00'; r = both([R('01', '08:02', '16:05')], a, wh); assert.deepEqual([r.h, r.k], [['01 08:00 15:00 0'], []]);
      assert.deepEqual(both([R('01', '08:02', '16:05')], a, [], { skip: ['app|u|2026-12-01|a'] }).h, []); });
    it('כשרשימת האפליקציה ריקה לגמרי – לא מוחקים לפיה; עובד אחר לא נכנס', () => { const wh = both([], [A('a', '01', '08:00', '16:00')]).wh; assert.equal(both([], [], wh).h.length, 1); assert.equal(both([], [Object.assign(A('a', '01', '08:00', '16:00'), { who: 'zz' })]).h.length, 0); });
    it('משמרת לילה וכניסה בשעון אחד ליום הבא', () => { const r = both([R('01', '22:00', '')], [Object.assign(xo('a', '02', '06:00'))]); assert.deepEqual([r.h, r.k], [['01 22:00 06:00 0'], []]); });
  });
  it('שעות סופיות לחודש', () => {
    const at = (s) => Date.parse(s), rows = [R('01', '08:00', '10:00')], f = (t) => C.finalOf(L, [doc(rows, 'א', '1', at(t))], M);
    assert.equal(f('2026-12-31T21:00:00+02:00'), 'wait'); assert.equal(f('2026-12-31T22:30:00+02:00'), 'ok'); assert.equal(f('2027-01-01T03:00:00+02:00'), 'ok'); assert.equal(C.finalOf(L, [], M), 'none');
  });
});
