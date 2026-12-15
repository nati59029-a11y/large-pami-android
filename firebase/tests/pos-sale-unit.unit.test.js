'use strict';
// קופה גל 2 – ש2 (17.11.2026): בדיקות יחידה בלי אמולטור – מנוע המבצעים (pos-promo.js), כלל הסגירה, תקרות ההחזרה, Luhn, ושהקבצים המשותפים זהים.
// קריטריונים (אפיון ב 5): 1 (1,000 עגלות אקראיות), 5 (100 פיצולים אקראיים + חסימות), 7 (Luhn, שדות מותרים), 11 (חלוקת החזר), 13 (מבצעים).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ROOT = path.join(__dirname, '..', '..');
const PP = require('../functions/lib/pos-promo');
const PC = require('../functions/lib/pos-calc');
const S = require('../functions/pos-sale')._core;

const CFG = Object.assign({}, S.CFG0, { vatRate: 18 });
const rej = (fn, reason) => { try { fn(); } catch (e) { assert.equal(e.details && e.details.reason, reason, e.message); return; } assert.fail('expected ' + reason); };
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const AT = Date.parse('2026-11-17T10:00:00+02:00');

describe('קבצים משותפים', () => {
  it('pos-promo.js זהה במכשיר ובשרת', () => {
    assert.equal(fs.readFileSync(path.join(ROOT, 'app-source/www/pos-promo.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'firebase/functions/lib/pos-promo.js'), 'utf8'));
  });
});

describe('מבצעים (ב 5.13)', () => {
  const P = (o) => Object.assign({ on: true }, o);
  it('2.12.2026: nForX עם cnt (n = שם המבצע) – אותה תוצאה, ו-promoClean שומר שם + כמות', () => {
    const r = PP.apply([{ pid: 'a', qty: 3, unit: 500 }], [P({ id: 'p1', type: 'nForX', n: '3 ב-10', cnt: 3, price: 1000, pids: ['a'] })], { at: AT });
    assert.equal(r.lines[0].pdisc, 500);
    assert.equal(PP.check({ type: 'nForX', n: 'שם', cnt: 3, price: 1000 }), null);
    assert.equal(PP.check({ type: 'nForX', n: 'שם', price: 1000 }), 'bad-n');
    const o = S.promoClean({ n: '3 ב-10', type: 'nForX', cnt: 3, price: 1000, on: true, pids: ['a'] });
    assert.equal(o.n, '3 ב-10'); assert.equal(o.cnt, 3);
  });
  it('2 ב-X (nForX) – הדוגמה מהאפיון: 2 × 12.50 ₪ במבצע 2 ב-20 ₪ → pdisc 500', () => {
    const r = PP.apply([{ pid: 'a', qty: 2, unit: 1250 }], [P({ id: 'p1', type: 'nForX', n: 2, price: 2000, pids: ['a'] })], { at: AT });
    assert.equal(r.lines[0].pdisc, 500); assert.equal(r.lines[0].promo, 'p1');
    const c = PC.sale([{ unit: 1250, qty: 2, disc: 500 }], { rate: 18 });
    assert.deepEqual([c.gross, c.net, c.vat], [2000, 1695, 305]);
  });
  it('קנה X קבל Y: 1+1 – הזולה חינם; קבל מוצר אחר ב-50%', () => {
    let r = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }, { pid: 'b', qty: 1, unit: 800 }], [P({ id: 'x', type: 'bxgy', buy: ['a', 'b'], get: ['a', 'b'] })], { at: AT });
    assert.deepEqual(r.lines.map((l) => l.pdisc), [0, 800]);
    r = PP.apply([{ pid: 'a', qty: 3, unit: 1000 }, { pid: 'c', qty: 2, unit: 600 }], [P({ id: 'y', type: 'bxgy', buy: ['a'], get: ['c'], getPct: 50 })], { at: AT });
    assert.deepEqual(r.lines.map((l) => l.pdisc), [0, 600]);
  });
  it('חבילה, קטגוריה, סכום כולל, מתנה בקנייה מעל סכום', () => {
    let r = PP.apply([{ pid: 'a', qty: 2, unit: 1000 }, { pid: 'b', qty: 1, unit: 500 }], [P({ id: 'bd', type: 'bundle', pids: ['a', 'b'], price: 1200 })], { at: AT });
    assert.equal(r.lines[0].pdisc + r.lines[1].pdisc, 300);
    r = PP.apply([{ pid: 'a', cat: 'c1', qty: 1, unit: 1000 }, { pid: 'b', cat: 'c2', qty: 1, unit: 1000 }], [P({ id: 'ct', type: 'pct', pct: 10, cats: ['c1'] })], { at: AT });
    assert.deepEqual(r.lines.map((l) => l.pdisc), [100, 0]);
    r = PP.apply([{ pid: 'a', qty: 1, unit: 6000 }, { pid: 'b', qty: 1, unit: 4000 }], [P({ id: 'bk', type: 'basket', minAmt: 10000, amt: 1000 })], { at: AT });
    assert.equal(r.lines[0].pdisc + r.lines[1].pdisc, 1000); assert.deepEqual(r.lines.map((l) => l.pdisc), [600, 400]);
    r = PP.apply([{ pid: 'a', qty: 1, unit: 9000 }, { pid: 'g', qty: 1, unit: 1500 }], [P({ id: 'gf', type: 'basketGift', minAmt: 9000, giftPid: 'g' })], { at: AT });
    assert.deepEqual(r.lines.map((l) => l.pdisc), [0, 1500]); assert.deepEqual(r.gifts, ['g']);
  });
  it('שני מבצעים על מוצר – המשתלם ללקוח; פג תוקף / כבוי / מועדון בלבד – לא חל', () => {
    const ps = [P({ id: 'a10', type: 'pct', pct: 10, pids: ['a'] }), P({ id: 'f', type: 'fixed', price: 700, pids: ['a'] })];
    let r = PP.apply([{ pid: 'a', qty: 2, unit: 1000 }], ps, { at: AT });
    assert.equal(r.lines[0].promo, 'f'); assert.equal(r.lines[0].pdisc, 600);
    r = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }], [P({ id: 'old', type: 'pct', pct: 50, to: '2026-11-16' })], { at: AT });
    assert.equal(r.lines[0].pdisc, 0);
    r = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }], [{ id: 'off', type: 'pct', pct: 50, on: false }], { at: AT });
    assert.equal(r.lines[0].pdisc, 0);
    r = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }], [P({ id: 'cl', type: 'pct', pct: 50, clubOnly: true })], { at: AT });
    assert.equal(r.lines[0].pdisc, 0);
    r = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }], [P({ id: 'cl', type: 'pct', pct: 50, clubOnly: true })], { at: AT, club: true });
    assert.equal(r.lines[0].pdisc, 500);
    r = PP.apply([{ pid: 'a', qty: 5, unit: 1000 }], [P({ id: 'lim', type: 'pct', pct: 50, maxPerCust: 2 })], { at: AT });
    assert.equal(r.lines[0].pdisc, 1000);
  });
  it('קופונים: שניים יחד; לא על מוצר במבצע (cpnOnPromo=false)', () => {
    const ps = [P({ id: 'a10', type: 'pct', pct: 10, pids: ['a'] })];
    const cp = [{ code: 'C1', promo: { type: 'amt', amt: 300 } }, { code: 'C2', promo: { type: 'pct', pct: 10 } }];
    const r = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }, { pid: 'b', qty: 1, unit: 2000 }], ps, { at: AT, cpns: cp, cpnStack: true, cpnOnPromo: false });
    assert.equal(r.lines[0].pdisc, 100); assert.equal(r.lines[0].cpn, undefined);
    assert.equal(r.lines[1].pdisc, 300 + 170); assert.ok(r.cpns.every((c) => c.ok));
    const r2 = PP.apply([{ pid: 'a', qty: 1, unit: 1000 }], ps, { at: AT, cpns: [cp[0]] });
    assert.equal(r2.cpns[0].ok, false); assert.equal(r2.cpns[0].why, 'cpn-no-line');
  });
});

describe('סכומים (ב 5.1): 1,000 עגלות אקראיות', () => {
  it('Σtot − manDisc = gross, net + vat = gross, הכול שלם, ואותה תוצאה במכשיר ובשרת', () => {
    const promos = [{ id: 'n', on: true, type: 'nForX', n: 3, price: 2500, pids: ['p1', 'p2'] }, { id: 'x', on: true, type: 'bxgy', buy: ['p3'], get: ['p3'] },
      { id: 'c', on: true, type: 'pct', pct: 15, cats: ['k2'] }, { id: 'b', on: true, type: 'basket', minAmt: 20000, pct: 5 }];
    for (let k = 0; k < 1000; k++) {
      const n = ri(1, 8);
      const lines = Array.from({ length: n }, () => {
        const pid = 'p' + ri(1, 9);
        const l = { pid, n: pid, cat: 'k' + ri(1, 3), qty: ri(1, 6), unit: ri(1, 30000) };
        if (rnd() < 0.2) l.mdisc = rnd() < 0.5 ? { pct: ri(0, 10) } : { amt: ri(0, 100) };
        return l;
      });
      const input = rnd() < 0.3 ? { manDisc: rnd() < 0.5 ? { pct: ri(1, 10) } : { amt: ri(1, 500) } } : {};
      let co;
      try { co = S.compute(S.linesIn(lines), input, CFG, promos, {}, [], { at: AT }); } catch (e) { if (e.details && e.details.reason === 'bad-disc') continue; throw e; }
      const c = co.calc;
      const sumTot = co.lines.reduce((s, l) => s + l.tot, 0);
      assert.equal(sumTot - c.sdisc, c.gross);
      assert.equal(c.net + c.vat, c.gross);
      assert.equal(co.lines.reduce((s, l) => s + l.pg, 0), c.gross);
      for (const v of [c.gross, c.net, c.vat, c.sdisc].concat(co.lines.flatMap((l) => [l.tot, l.pdisc, l.fin, l.pg]))) assert.ok(Number.isInteger(v));
      // המכשיר: אותו קוד (www) – אותה תוצאה
      const W = require(path.join(ROOT, 'app-source/www/pos-promo.js'));
      const pl = lines.map((l) => ({ pid: l.pid, cat: l.cat, qty: l.qty, unit: l.unit }));
      assert.deepEqual(W.apply(pl, promos, { at: AT, stack: 'best', cpnStack: true }).lines.map((x) => x.pdisc), co.lines.map((l) => l.pdisc));
    }
  });
});

describe('תשלומים (ב 5.4–5.7)', () => {
  const T0 = '2026-11-17';
  it('100 פיצולים אקראיים: כל מכירה שנשמרת מקיימת paid + debt = gross; עודף רק במזומן', () => {
    const ms = ['card', 'check', 'transfer', 'bit', 'paybox', 'extGift'];
    let ok = 0;
    for (let k = 0; k < 100; k++) {
      const gross = ri(100, 500000);
      const n = ri(2, 6);
      const pays = []; let left = gross;
      const debt = rnd() < 0.3 ? ri(0, Math.floor(gross / 3)) : 0;
      left -= debt;
      for (let i = 0; i < n - 1 && left > 1; i++) {
        const m = ms[ri(0, ms.length - 1)], a = ri(1, Math.max(1, Math.floor(left / 2)));
        const p = { m, amt: a };
        if (['transfer', 'bit', 'paybox', 'extGift'].includes(m)) p.ref = 'R' + k + i;
        if (m === 'check') p.chk = { no: '100' + i, bank: '12' };
        if (m === 'card') { p.last4 = '1234'; p.appr = 'A' + k; }
        pays.push(p); left -= a;
      }
      const chg = rnd() < 0.5 ? ri(0, 5000) : 0;
      if (left > 0 || chg > 0) pays.push({ m: 'cash', amt: Math.max(left, 0) + chg });
      const list = S.paysIn(pays, gross, CFG, T0);
      const cl = S.closeOk(gross, list, left > 0 || chg > 0 ? chg : 0, debt);
      assert.equal(cl.paid + debt, gross);
      assert.ok(!list.some((p) => p.m === 'credit'));
      ok++;
    }
    assert.equal(ok, 100);
  });
  it('5 אמצעים שונים נסגרים; לא סגור – נדחה; עודף בלי מזומן / מעל המזומן – נדחה', () => {
    const p = [{ m: 'card', amt: 100, last4: '1111', appr: '9' }, { m: 'bit', amt: 100, ref: 'b' }, { m: 'check', amt: 100, chk: { no: '1', bank: '2' } }, { m: 'transfer', amt: 100, ref: 't' }, { m: 'cash', amt: 200 }];
    assert.equal(S.closeOk(500, S.paysIn(p, 500, CFG, T0), 100, 0).paid, 500);
    rej(() => S.closeOk(500, S.paysIn(p, 500, CFG, T0), 0, 0), 'not-closed');
    rej(() => S.closeOk(100, S.paysIn([{ m: 'bit', amt: 100, ref: 'x' }], 100, CFG, T0), 10, 0), 'chg-no-cash');
    rej(() => S.closeOk(100, S.paysIn([{ m: 'cash', amt: 50 }, { m: 'bit', amt: 50, ref: 'x' }], 100, CFG, T0), 60, 0), 'chg-over-cash');
    // 200 ₪ על 137.40 ₪ → עודף 62.60 ₪
    assert.equal(S.closeOk(13740, S.paysIn([{ m: 'cash', amt: 20000 }], 13740, CFG, T0), 6260, 0).paid, 13740);
  });
  it('אמצעי שאינו מזומן מעל היתרה – נחסם (ביט, צ\'ק, העברה, פייבוקס, מתנה, פתק, אשראי ידני)', () => {
    for (const p of [{ m: 'bit', ref: 'x' }, { m: 'check', chk: { no: '1', bank: '1' } }, { m: 'transfer', ref: 'x' }, { m: 'paybox', ref: 'x' },
      { m: 'gift', code: '980000000001' }, { m: 'voucher', code: '980000000002' }, { m: 'card', last4: '1234', appr: '1' }, { m: 'extGift', ref: 'x' }]) {
      rej(() => S.paysIn([Object.assign({ amt: 101 }, p)], 100, CFG, T0), 'over-balance');
      rej(() => S.paysIn([{ m: 'cash', amt: 50 }, Object.assign({ amt: 51 }, p)], 100, CFG, T0), 'over-balance');
    }
  });
  it('ערך m לא ברשימה הסגורה (כולל credit) – נדחה; אסמכתא חובה; צ\'ק דחוי בלי תאריך – נדחה', () => {
    for (const m of ['credit', 'phone', 'points']) rej(() => S.paysIn([{ m, amt: 1 }], 1, CFG, T0), 'bad-pay-m');
    for (const m of ['transfer', 'bit', 'paybox']) rej(() => S.paysIn([{ m, amt: 1 }], 1, CFG, T0), 'need-ref');
    rej(() => S.paysIn([{ m: 'check', amt: 1, chk: { no: '1', bank: '2' }, post: true }], 1, CFG, T0), 'need-due');
    assert.equal(S.paysIn([{ m: 'check', amt: 1, chk: { no: '1', bank: '2' }, post: true, due: '2026-12-31' }], 1, CFG, T0)[0].due, '2026-12-31');
    rej(() => S.paysIn([{ m: 'check', amt: 1, chk: { no: '1', bank: '2' }, due: '2026-12-31' }], 1, Object.assign({}, CFG, { checkPostdated: false }), T0), 'no-postdated');
  });
  it('אשראי: רק שדות מותרים; last4 בדיוק 4 ספרות; 4 תשלומים / מתחת ל-instMinAmt – נחסם', () => {
    rej(() => S.paysIn([{ m: 'card', amt: 100, last4: '1234', appr: '1', cvv: '123' }], 100, CFG, T0), 'bad-pay-field');
    rej(() => S.paysIn([{ m: 'card', amt: 100, last4: '1234', appr: '1', exp: '12/29' }], 100, CFG, T0), 'bad-pay-field');
    rej(() => S.paysIn([{ m: 'card', amt: 100, last4: '12345', appr: '1' }], 100, CFG, T0), 'need-last4');
    rej(() => S.paysIn([{ m: 'card', amt: 100000, last4: '1234', appr: '1', inst: 4 }], 100000, CFG, T0), 'bad-inst');
    rej(() => S.paysIn([{ m: 'card', amt: 20000, last4: '1234', appr: '1', inst: 3 }], 20000, CFG, T0), 'bad-inst');
    assert.equal(S.paysIn([{ m: 'card', amt: 90000, last4: '1234', appr: '1', inst: 3 }], 90000, CFG, T0)[0].tx, 'inst');
  });
  it('Luhn: רצף 13–19 ספרות (גם עם רווחים/מקפים) שעובר – מזוהה; קוד כרטיס מתנה (12) ומזהים – לא', () => {
    assert.ok(S.luhn('4580458045804580') === true || S.luhn('4580458045804580') === false);
    for (const c of ['4111111111111111', '4111 1111 1111 1111', '4111-1111-1111-1111', 'note 5555555555554444 x', '378282246310005']) assert.equal(S.cardIn(c), true, c);
    for (const c of ['980000000001', 'K1-000001-1', '0501234567', 'irO-K1-12', '4111111111111112']) assert.equal(S.cardIn(c), false, c);
    assert.equal(S.hasCard({ a: [{ note: '4111111111111111' }] }), true);
  });
});

describe('החזרה – חלוקה (ב ה15)', () => {
  const sale = (o) => Object.assign({ debt: 0, pays: [], pm: {}, retByM: {}, lines: [] }, o);
  it('100 ₪ אשראי + 50 ₪ מזומן: לכרטיס מעל 100 – נחסם; מזומן מעל 50 – נחסם; מזומן על עסקת אשראי – נחסם', () => {
    const s = sale({ pays: [{ m: 'card', amt: 10000 }, { m: 'cash', amt: 5000 }], pm: { card: 10000, cash: 5000 } });
    rej(() => S.retAlloc(s, 11000, CFG, { refunds: [{ m: 'card', amt: 11000 }] }), 'ret-over-method');
    rej(() => S.retAlloc(s, 6000, CFG, { refunds: [{ m: 'cash', amt: 6000 }] }), 'ret-over-method');
    const ok = S.retAlloc(s, 15000, CFG, { refunds: [{ m: 'card', amt: 10000 }, { m: 'cash', amt: 5000 }] });
    assert.deepEqual(ok.byM, { card: 10000, cash: 5000 });
    const s2 = sale({ pays: [{ m: 'card', amt: 10000 }], pm: { card: 10000 } });
    rej(() => S.retAlloc(s2, 5000, CFG, { refunds: [{ m: 'cash', amt: 5000 }] }), 'ret-over-method');
    assert.deepEqual(S.targets(CFG, 'card'), ['card']);
    assert.deepEqual(S.targets(CFG, 'voucher'), ['voucher']);
  });
  it('מכירה 200 ₪ עם debt 80: החזרה 100 → חוב −80, כסף 20; נוספת 50 – כולה כסף; כולה בהקפה – בלי כסף; חוב ששולם – לפי *', () => {
    const s = sale({ debt: 8000, pays: [{ m: 'cash', amt: 12000 }], pm: { cash: 12000 } });
    let r = S.retAlloc(s, 10000, CFG, { bal: 8000, openSum: 8000 });
    assert.deepEqual([r.debtOff, r.debtCash, r.money], [8000, 0, 2000]);
    s.retByM = { debt: 8000, cash: 2000 };
    r = S.retAlloc(s, 5000, CFG, { bal: 0, openSum: 0 });
    assert.deepEqual([r.debtOff, r.money], [0, 5000]);
    const all = sale({ debt: 15000, pays: [], pm: {} });
    r = S.retAlloc(all, 15000, CFG, { bal: 15000, openSum: 15000 });
    assert.deepEqual([r.debtOff, r.debtCash, r.money], [15000, 0, 0]);
    r = S.retAlloc(all, 15000, CFG, { bal: 5000, openSum: 5000 });
    assert.deepEqual([r.debtOff, r.debtCash, r.debtTo], [5000, 10000, 'cash']);
  });
  it('1 מתוך 3 = שליש ממה ששולם בשורה; 3 החזרות חלקיות = בדיוק מה ששולם', () => {
    const s = { lines: [{ qty: 3, pg: 1000, fin: 1000, unit: 400 }], retQty: [0], retAmt: [0] };
    const a = S.retLines(s, [{ i: 0, qty: 1 }]); assert.equal(a[0].amt, 333);
    s.retQty = [1]; s.retAmt = [333];
    const b = S.retLines(s, [{ i: 0, qty: 1 }]); assert.equal(b[0].amt, 333);
    s.retQty = [2]; s.retAmt = [666];
    const c = S.retLines(s, [{ i: 0, qty: 1 }]); assert.equal(c[0].amt, 334);
    s.retQty = [3]; s.retAmt = [1000];
    rej(() => S.retLines(s, [{ i: 0, qty: 1 }]), 'ret-qty');
  });
});

describe('קבלה (ב 5.10, ה 5.16) – pos-receipt.js', () => {
  const RC = require(path.join(ROOT, 'app-source/www/pos-receipt.js'));
  const data = { sale: { id: 'K1-000007', lines: [{ n: 'צלחת', qty: 2, unit: 1250, disc: 500, promo: 'n2' }], net: 1695, vat: 305, gross: 2000, rate: 18, soldAt: AT, chg: 0, debt: 0 },
    pays: [{ m: 'cash', amt: 1000 }, { m: 'bit', amt: 1000, ref: '88231' }], docs: [{ t: 'ir', id: 'irO-K1-12', no: 12, ser: 'O' }], hdr: { name: 'עסק', bn: '123456789' } };
  it('80 מ"מ: מע"מ בנפרד, מספר קופאי, הנחה בשורה נפרדת, QR וברקוד של המסמך; בלי מזהה מכירה פנימי', () => {
    const r = RC.build(data, { fmt: '80', cashNo: 3 });
    assert.equal(r.cols, 48);
    assert.ok(r.rows.some((x) => x.t === 'lr' && x.a === 'מע"מ' && x.b === '3.05 ש"ח'));
    assert.ok(r.rows.some((x) => x.t === 'lr' && /חייב במע"מ 18%/.test(x.a) && x.b === '16.95 ש"ח'));
    assert.ok(r.rows.some((x) => x.t === 'lr' && x.a === 'שם קופאי' && x.b === 'קופאי 3'));
    assert.ok(r.rows.some((x) => x.t === 'r4' && x.a.join('|') === 'צלחת|2|12.50|25.00'));
    // 15.12.2026: שם קופאי מלא כשהוגדר rcptCashier=name; off – בלי שורת קופאי
    assert.ok(RC.build(data, { cashNo: 3, cashName: 'ישראל ישראלי', cfg: { rcptCashier: 'name' } }).rows.some((x) => x.a === 'שם קופאי' && x.b === 'ישראל ישראלי'));
    assert.ok(!RC.build(data, { cashNo: 3, cfg: { rcptCashier: 'off' } }).rows.some((x) => x.a === 'שם קופאי'));
    assert.ok(r.rows.some((x) => x.t === 'lr' && /הנחה/.test(x.a) && x.b === '-5.00'));
    assert.ok(r.rows.some((x) => x.t === 'qr' && x.a === 'irO-K1-12') && r.rows.some((x) => x.t === 'bc' && x.a === 'irO-K1-12'));
    assert.ok(!r.text.includes('K1-000007'));
    assert.ok(RC.build(data, { fmt: 'a4' }).html.includes('190mm'));
  });
  it('קבלת מתנה – בלי אף מחיר', () => {
    const r = RC.build(data, { gift: true, cashNo: 3 });
    for (const x of r.rows) if (x.t === 'lr' && x.a !== RC.build(data, {}).rows.find((y) => y.t === 'lr').a) assert.ok(!/\d+\.\d\d$/.test(String(x.b)), JSON.stringify(x));
    assert.ok(!r.rows.some((x) => /סה"כ|מע"מ|מזומן|ביט/.test(String(x.a))));
  });
  it('15.12.2026: אשראי במסוף – סוג הכרטיס ומספר האישור; ידני – כמו קודם; לעולם לא יותר מ-4 ספרות מהכרטיס', () => {
    const d = (p) => Object.assign({}, data, { pays: [p] });
    const t = { m: 'card', amt: 2000, last4: '4321', appr: '0654321', brand: 'CAL VISA', src: 'term' };
    const r80 = RC.build(d(t), { fmt: '80' });
    const has = (rows, a, b) => rows.some((x) => x.t === 'lr' && x.a === a && x.b === b);
    for (const f of ['80', '58']) {
      const rr = RC.build(d(t), { fmt: f }).rows;
      assert.ok(has(rr, 'אשראי', '20.00') && has(rr, 'שם כרטיס', 'CAL VISA') && has(rr, 'מספר כרטיס', '4321') && has(rr, 'מספר אישור', '0654321'), JSON.stringify(rr));
    }
    // בלי brand – בלי שורת שם כרטיס; ידני – בלי אישור (כמו קודם)
    assert.ok(!RC.build(d(Object.assign({}, t, { brand: undefined })), { fmt: '80' }).rows.some((x) => x.a === 'שם כרטיס'));
    const man = RC.build(d({ m: 'card', amt: 2000, last4: '4321', appr: '777', src: 'manual' }), { fmt: '80' }).rows;
    assert.ok(has(man, 'מספר כרטיס', '4321') && !man.some((x) => x.a === 'מספר אישור'));
    // ערכים חריגים: last4 ארוך / brand עם מספר כרטיס – לא מודפסים
    const bad = RC.build(d(Object.assign({}, t, { last4: '4580123412344321', brand: 'VISA 4580123412344321' })), { fmt: 'a4' }).text;
    assert.ok(!bad.includes('45801234') && !bad.includes('1234432') && /שם כרטיס\s+VISA/.test(bad) && /מספר כרטיס\s+4321/.test(bad), bad);
  });
});

// POS:W2 סבב 2 (ליקוי 6): החלון (posAuth → discNeed, וגם הקופה – PosCalc.discNeed) והשרת (posSale → discCheck) מחליטים אותו דבר בכל הצירופים
describe('POS:W2 – הנחה ידנית: החלון והשרת מחליטים אותו דבר (discRoles × discMax × אחוז × מאשר)', () => {
  const AG = require('../functions/lib/pos-agg');
  const PCW = require(path.join(ROOT, 'app-source', 'www', 'pos-calc.js'));
  // שורה אחת של 100 ₪ עם הנחה ידנית של pct%
  const co = (pct) => { const md = Math.round(pct * 100); return { cl: [{ md, base: 10000, pd: 0, disc: md }], below: [], calc: { sdisc: 0, lines: [{ sd: 0 }] }, manual: md, pct: md / 100 }; };
  const lines = (ap) => [{ pid: 'p1', mdisc: ap ? { amt: 1, ap } : { amt: 1 } }];
  const ok = (fn) => { try { fn(); return 'ok'; } catch (e) { return (e.details && e.details.reason) || e.message; } };
  it('בלי אישור – עובר בדיוק כשהחלון אומר "לא צריך"; עם אישור אחראי – בדיוק כשהחלון אומר "אחראי"; מנהל – תמיד', () => {
    const W = require('../functions/pos-sale')._core;
    assert.equal(typeof W.discCheck, 'function');
    let n = 0;
    for (const discRoles of ['lead', 'cashier', 'all', 'none', 'mgr', 'posMgr', 'cashierCap']) for (const cashier of [0, 3, 5]) for (const lead of [6, 10, 15]) for (const pct of [0.5, 3, 5, 6, 10, 12]) {
      const cfg = { discMax: { cashier, lead }, discRoles };
      const need = AG.discNeed(pct, cfg);
      assert.equal(PCW.discNeed(pct, cfg), need, 'הקופה והשרת – אותו קובץ');
      const tag = JSON.stringify({ discRoles, cashier, lead, pct, need });
      const cash = { uid: 'c', role: 'employee', perms: { pos: true } };
      const noAp = ok(() => W.discCheck(cash, cfg, co(pct), lines(), {}, []));
      assert.equal(noAp === 'ok', need === null, tag + ' בלי אישור: ' + noAp);
      const leadAp = ok(() => W.discCheck(cash, cfg, co(pct), lines('L'), {}, [{ id: 'L', role: 'lead', need: 'lead', pct, ref: 'l:p1' }]));
      assert.equal(leadAp === 'ok', need !== 'manager', tag + ' אישור אחראי: ' + leadAp);
      const mgrAp = ok(() => W.discCheck(cash, cfg, co(pct), lines('M'), {}, [{ id: 'M', role: 'mgr', need: 'manager', pct, ref: 'l:p1' }]));
      assert.equal(mgrAp, 'ok', tag + ' אישור מנהל');
      n++;
    }
    assert.ok(n > 300);
  });
});

// 8.12.2026 (חלק ב): "לכבוד" – שם לחשבונית בלי כרטיס, וסוג עסקת אשראי (רשימה סגורה)
describe('"לכבוד" וסוג עסקת אשראי (8.12.2026)', () => {
  const T0 = '2026-12-08';
  it('custNameIn: חותך רווחים, עד 80 תווים, בלי תווי בקרה; ריק = ""', () => {
    assert.equal(S.custNameIn(undefined), '');
    assert.equal(S.custNameIn(''), '');
    assert.equal(S.custNameIn('  ישראל ישראלי  '), 'ישראל ישראלי');
    assert.equal(S.custNameIn('א'.repeat(80)), 'א'.repeat(80));
    rej(() => S.custNameIn('א'.repeat(81)), 'bad-cust-name');
    for (const v of ['שם\nשני', 'שם\u0000', 'שם\u007f', 'שם\u2028', 'שם\u202e', 'שם\u2066', 'שם\u200f', 5, {}, ['x']]) rej(() => S.custNameIn(v), 'bad-cust-name');
  });
  it('issueSale: בלי כרטיס ועם custName – השם במסמך (custSnap) בלי לקוח; עם כרטיס – כמו קודם', () => {
    const D = require('../functions/pos-doc')._core;
    const got = [];
    const B = { issue: (t, body) => { got.push(body); return { id: t + '1', d: { no: 1 } }; }, set: () => {}, alloc: () => {} };
    const s = { lines: [{ n: 'x', qty: 1, unit: 1000 }], vm: 'inc', rate: 18, net: 847, vat: 153, gross: 1000, paid: 1000, debt: 0, chg: 0, pays: [{ m: 'cash', amt: 1000 }], br: '_', id: 'K1-000001', ks: ['ir'] };
    D.issueSale(B, {}, Object.assign({}, s, { custName: 'משה כהן' }));
    assert.equal(got[0].cust, '');
    assert.equal(got[0].custSnap.name, 'משה כהן');
    assert.equal(got[0].custSnap.bn, '');
    D.issueSale(B, {}, s);
    assert.equal(got[1].custSnap, undefined);
    D.issueSale(B, {}, Object.assign({}, s, { cust: 'c1', custData: { name: 'כרטיס' }, custName: 'לא זה' }));
    assert.equal(got[2].custSnap.name, 'כרטיס');
  });
  it('paysIn: tx מתוך הרשימה הסגורה וההגדרה בלבד (קרדיט, חיוב מיידי)', () => {
    const card = (tx) => [{ m: 'card', amt: 1000, last4: '1234', appr: '55', tx }];
    assert.deepEqual(S.TX_ALL, ['reg', 'inst', 'defer', 'credit', 'imm']);
    for (const tx of ['reg', 'credit', 'imm', 'defer']) assert.equal(S.paysIn(card(tx), 1000, CFG, T0)[0].tx, tx);
    rej(() => S.paysIn(card('xx'), 1000, Object.assign({}, CFG, { txTypes: ['reg', 'xx'] }), T0), 'bad-tx');
    rej(() => S.paysIn(card('credit'), 1000, Object.assign({}, CFG, { txTypes: ['reg'] }), T0), 'bad-tx');
    rej(() => S.paysIn(card('imm'), 1000, Object.assign({}, CFG, { txTypes: ['reg', 'inst'] }), T0), 'bad-tx');
  });
  it('קבלה: "לכבוד" כשאין כרטיס ואין צילום לקוח במסמך; לא מוצג ללקוח עם כרטיס', () => {
    const RC = require(path.join(ROOT, 'app-source/www/pos-receipt.js'));
    const base = { lines: [{ n: 'x', qty: 1, unit: 1000 }], net: 847, vat: 153, gross: 1000, rate: 18, soldAt: AT };
    const r = RC.build({ sale: Object.assign({ custName: 'משה כהן' }, base), pays: [], docs: [{ t: 'ir', id: 'a', no: 1 }] }, {});
    assert.ok(r.rows.some((x) => x.t === 'lr' && x.a === 'לכבוד' && x.b === 'משה כהן'));
    const r2 = RC.build({ sale: Object.assign({ custName: 'כרטיס', cust: 'c1' }, base), pays: [], docs: [{ t: 'ir', id: 'a', no: 1 }] }, {});
    assert.ok(!r2.rows.some((x) => x.a === 'לכבוד'));
  });
});

// 8.12.2026: עיגול מזומן (cashRound + cap 'round') ו"לכבוד" בחשבונית הזיכוי
describe('עיגול מזומן ו"לכבוד" בזיכוי (8.12.2026)', () => {
  const C10 = Object.assign({}, CFG, { cashRound: 10 });
  const cash = (amt) => ({ m: 'cash', amt, i: 0 });
  it('rndIn: 0 / חסר = 0; שלם עד ±50; אחרת bad-rnd', () => {
    assert.equal(S.rndIn(undefined), 0); assert.equal(S.rndIn(0), 0); assert.equal(S.rndIn(-4), -4); assert.equal(S.rndIn(50), 50);
    for (const v of [51, -51, 1.5, '1', {}]) rej(() => S.rndIn(v), 'bad-rnd');
  });
  it('rndOk: 1.39 → 1.40 (+1); 12.34 → 12.30 (−4); 12.35 → 12.40 (+5, חצי כלפי מעלה); מעורב – לפי חלק המזומן', () => {
    S.rndOk(139, [cash(140)], 0, 1, C10, 'inc');
    S.rndOk(1234, [cash(1230)], 0, -4, C10, 'inc');
    S.rndOk(1235, [cash(2000)], 0, 5, C10, 'inc');
    S.rndOk(1234, [{ m: 'card', amt: 1000 }, cash(230)], 0, -4, C10, 'inc');
    S.rndOk(1234, [{ m: 'card', amt: 1000 }, cash(230)], 0, 0, C10, 'inc'); // 0 – תמיד מותר (כמו היום)
    rej(() => S.rndOk(1234, [cash(1230)], 0, -3, C10, 'inc'), 'rnd-bad');
    rej(() => S.rndOk(1234, [cash(1230)], 0, -4, CFG, 'inc'), 'rnd-off'); // cashRound 0
    rej(() => S.rndOk(1234, [{ m: 'card', amt: 1230 }], 0, -4, C10, 'inc'), 'rnd-no-cash');
    rej(() => S.rndOk(1234, [cash(1230)], 0, -4, C10, 'ex'), 'rnd-vm');
    rej(() => S.rndOk(1234, [cash(230)], 1000, -4, C10, 'inc'), 'rnd-debt');
    rej(() => S.rndOk(1234, [{ m: 'card', amt: 1231 }, cash(3)], 0, -3, C10, 'inc'), 'rnd-bad'); // עיגול ל-0 – אין עיגול
    S.rndOk(13450, [cash(13500)], 0, 50, Object.assign({}, CFG, { cashRound: 100 }), 'inc');
  });
  it('closeOk עם gross + rnd: מזומן 12.30 על מכירה 12.34 נסגר; עודף לפי הסכום המעוגל', () => {
    assert.equal(S.closeOk(1234 - 4, [cash(1230)], 0, 0).paid, 1230);
    assert.equal(S.closeOk(1235 + 5, [cash(2000)], 760, 0).paid, 1240);
    rej(() => S.closeOk(1234, [cash(1230)], 0, 0), 'not-closed');
  });
  it('issueSale עם rnd: שורת "עיגול" בתוך המסמך, net + vat = הסכום המעוגל = ששולם (ir, inv+rc, rc)', () => {
    const D = require('../functions/pos-doc')._core;
    const got = [];
    const B = { issue: (t, body) => { got.push(Object.assign({ t }, body)); return { id: t + got.length, d: { no: got.length, open: body.gross } }; }, set: () => {}, alloc: (src, inv, a) => { got.push({ alloc: a }); return a; } };
    const s = { lines: [{ n: 'x', qty: 1, unit: 139 }], vm: 'inc', rate: 18, net: 118, vat: 21, gross: 139, paid: 140, debt: 0, chg: 60, rnd: 1, pays: [cash(200)], br: '_', id: 'K1-000001', ks: ['ir'] };
    D.issueSale(B, {}, s);
    const ir = got[0];
    assert.equal(ir.gross, 140); assert.equal(ir.net + ir.vat, 140); assert.equal(ir.vat, PC.vatIn(140, 18).vat); assert.equal(ir.rnd, 1);
    assert.deepEqual(ir.lines[ir.lines.length - 1], { n: 'עיגול', q: 1, p: 0.01 });
    assert.equal(Math.round(ir.lines.reduce((a, l) => a + l.q * l.p * 100, 0)), 140);
    assert.equal(ir.pay.reduce((a, p) => a + p.amt, 0), 140); // תשלום = סה"כ המסמך
    got.length = 0;
    D.issueSale(B, {}, Object.assign({}, s, { gross: 1234, net: 1046, vat: 188, paid: 1230, chg: 0, rnd: -4, pays: [cash(1230)], lines: [{ n: 'x', qty: 1, unit: 1234 }], ks: ['inv', 'rc'] }));
    assert.equal(got[0].t, 'inv'); assert.equal(got[0].gross, 1230); assert.equal(got[1].t, 'rc'); assert.equal(got[1].gross, 1230); assert.equal(got[2].alloc, 1230);
    got.length = 0;
    D.issueSale(B, {}, Object.assign({}, s, { ks: ['rc'] }));
    assert.equal(got[0].gross, 140);
    got.length = 0;
    D.issueSale(B, {}, Object.assign({}, s, { rnd: 0, paid: 139 })); // בלי עיגול – כמו קודם
    assert.equal(got[0].gross, 139); assert.equal(got[0].vat, 21); assert.equal(got[0].rnd, undefined); assert.equal(got[0].lines.length, 1);
  });
  it('retFull: רק ההחזרה שמשלימה את כל השורות', () => {
    const sale = { lines: [{ qty: 2 }, { qty: 1 }], retQty: [1, 0] };
    assert.equal(S.retFull(sale, [{ i: 0, qty: 1 }]), false);
    assert.equal(S.retFull(sale, [{ i: 0, qty: 1 }, { i: 1, qty: 1 }]), true);
    assert.equal(S.retFull({ lines: [{ qty: 0.5 }] }, [{ i: 0, qty: 0.5 }]), true);
  });
  it('issueCr עם custName (בלי כרטיס) – השם בזיכוי, בלי לקוח בהנהלת החשבונות', () => {
    const D = require('../functions/pos-doc')._core;
    let body;
    const B = { issue: (t, b) => { body = b; return { id: 'cr1', d: Object.assign({ no: 1, open: b.gross }, b) }; }, set: (x, p) => Object.assign(x.d, p), custs: {} };
    D.issueCr(B, { lines: [{ n: 'x', q: 1, p: 10 }], gross: 1000, rate: 18, cust: '', custName: 'משה כהן', refund: 1000, refM: 'cash', br: '_' });
    assert.equal(body.cust, ''); assert.equal(body.custSnap.name, 'משה כהן');
    D.issueCr(B, { lines: [{ n: 'x', q: 1, p: 10 }], gross: 1000, rate: 18, cust: '', refund: 1000, refM: 'cash', br: '_' });
    assert.equal(body.custSnap, undefined);
  });
  it('קבלה עם rnd: שורת "עיגול", סה"כ מעוגל, מע"מ מהסכום המעוגל; בלי rnd – כמו קודם', () => {
    const RC = require(path.join(ROOT, 'app-source/www/pos-receipt.js'));
    const sale = { lines: [{ n: 'x', qty: 1, unit: 139 }], net: 118, vat: 21, gross: 139, rate: 18, soldAt: AT, rnd: 1, chg: 60 };
    const r = RC.build({ sale, pays: [{ m: 'cash', amt: 200 }], docs: [{ t: 'ir', id: 'a', no: 1 }] }, {});
    assert.ok(r.rows.some((x) => x.t === 'lr' && x.a === 'עיגול' && x.b === '+0.01'));
    assert.ok(r.rows.some((x) => x.t === 'lrb' && /1\.40/.test(x.b)));
    const v = PC.vatIn(140, 18);
    assert.ok(r.rows.some((x) => x.t === 'lr' && x.a === 'מע"מ' && x.b.startsWith(RC.sh(v.vat))));
    assert.ok(r.rows.some((x) => x.t === 'lr' && /חייב במע"מ/.test(x.a) && x.b.startsWith(RC.sh(v.net))));
    const r2 = RC.build({ sale: Object.assign({}, sale, { rnd: -4, gross: 1234, net: 1046, vat: 188 }), pays: [], docs: [] }, {});
    assert.ok(r2.rows.some((x) => x.a === 'עיגול' && x.b === '-0.04') && r2.rows.some((x) => x.t === 'lrb' && /12\.30/.test(x.b)));
    const r3 = RC.build({ sale: Object.assign({}, sale, { rnd: 0 }), pays: [], docs: [] }, {});
    assert.ok(!r3.rows.some((x) => x.a === 'עיגול') && r3.rows.some((x) => x.t === 'lrb' && /1\.39/.test(x.b)));
  });
  it('PayCalc.cashDue (מסך התשלום) = אותו כלל כמו השרת (PC.cashRound) בכל סכום', () => {
    const { PayCalc } = require(path.join(ROOT, 'app-source/www/pos-pay.js'));
    assert.deepEqual(PayCalc.cashDue(139, [], 0, 10), { due: 140, rnd: 1 });
    assert.deepEqual(PayCalc.cashDue(139, [], 0, 0), { due: 139, rnd: 0 });
    assert.deepEqual(PayCalc.cashDue(1234, [{ m: 'card', amt: 1231 }], 0, 10), { due: 3, rnd: 0 });
    for (const step of [10, 50, 100]) for (let g = 1; g <= 3000; g += 7) {
      const c = PayCalc.cashDue(g, [], 0, step), r = PC.cashRound(g, step);
      if (r.amt > 0) { assert.equal(c.due, r.amt); assert.equal(c.rnd, r.diff); S.rndOk(g, [cash(c.due)], 0, c.rnd, Object.assign({}, CFG, { cashRound: step }), 'inc'); } else assert.equal(c.rnd, 0);
    }
  });
  it('סבב 2 (ליקוי 1): כלל אחד במסך ובשרת גם בכמה תשלומים – מזומן חלקי ואז מזומן, אשראי ואז מזומן, מזומן ואז אשראי', () => {
    const { PayCalc } = require(path.join(ROOT, 'app-source/www/pos-pay.js'));
    const card = (amt) => ({ m: 'card', amt, last4: '1234', appr: '1' });
    const cfgS = (step) => Object.assign({}, CFG, { cashRound: step });
    // המקרים מדוח הבדיקה: 12.34, מזומן חלקי 5.03 (עיגול 10 אגורות) / 2.50 (עיגול לשקל), ואז "מדויק" במזומן
    let c = PayCalc.cashDue(1234, [cash(503)], 0, 10);
    assert.deepEqual(c, { due: 727, rnd: -4 }); S.rndOk(1234, [cash(503), cash(727)], 0, -4, cfgS(10), 'inc');
    c = PayCalc.cashDue(1234, [cash(250)], 0, 100);
    assert.deepEqual(c, { due: 950, rnd: -34 }); S.rndOk(1234, [cash(250), cash(950)], 0, -34, cfgS(100), 'inc');
    assert.equal(S.closeOk(1234 - 34, [cash(250), cash(950)], 0, 0).paid, 1200);
    // אשראי ואז מזומן – עיגול רק של חלק המזומן
    c = PayCalc.cashDue(1234, [card(1000)], 0, 10);
    assert.deepEqual(c, { due: 230, rnd: -4 }); S.rndOk(1234, [card(1000), cash(230)], 0, -4, cfgS(10), 'inc');
    // מזומן ואז אשראי שסוגר בדיוק – בלי עיגול (rnd 0, מותר תמיד); המזומן כבר מכסה את הסכום המעוגל – בלי עיגול
    assert.equal(PayCalc.isClosed(1234, [cash(503), card(731)], 0), true);
    S.rndOk(1234, [cash(503), card(731)], 0, 0, cfgS(10), 'inc');
    assert.deepEqual(PayCalc.cashDue(1234, [cash(503), card(730)], 0, 10), { due: 1, rnd: 0 });
    // לולאה: כל gross × מזומן קודם × אשראי קודם – מה שהמסך מחשב השרת מקבל
    for (const step of [10, 50, 100]) for (let g = 50; g <= 2600; g += 37) for (const pc of [0, 3, 250, 503]) for (const pk of [0, 111]) {
      const pays = [].concat(pc && pc < g ? [cash(pc)] : [], pk && pk + pc < g ? [card(pk)] : []);
      const d = PayCalc.cashDue(g, pays, 0, step);
      if (!d.rnd) continue;
      const all = pays.concat([cash(d.due)]);
      S.rndOk(g, all, 0, d.rnd, cfgS(step), 'inc');
      assert.equal(S.closeOk(g + d.rnd, all, 0, 0).paid, g + d.rnd);
    }
  });
  it('PC.cashPart זהה במכשיר ובשרת (קובץ אחד)', () => {
    assert.equal(fs.readFileSync(path.join(ROOT, 'app-source/www/pos-calc.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'firebase/functions/lib/pos-calc.js'), 'utf8'));
    assert.deepEqual(PC.cashPart(1234, 1000, 10), { part: 234, amt: 230, diff: -4 });
    assert.deepEqual(PC.cashPart(1234, 1231, 10), { part: 3, amt: 3, diff: 0 });
    assert.deepEqual(PC.cashPart(1234, 1234, 10), { part: 0, amt: 0, diff: 0 });
  });
});
