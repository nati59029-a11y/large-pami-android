'use strict';
// ספיישל פרינט (1.12.2026): התמחור החדש (print-cards_17.html) – lib/sp-calc.js מול קוד הקובץ, מועתק מילה במילה (fixtures/sp-print-cards-17.js).
// נייר לכל סוג (papers, a3, h), גיליונות חלקיים (pq), תוספות (unit / page / batch, a3), סוג פעילות, הנחה במחירון, והגירת mig25–27.
// בלי אמולטור. הרצה: node --test tests/sp-calc17.unit.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const C = require('../functions/lib/sp-calc');
const ref = require('./fixtures/sp-print-cards-17');

// סוגי ברירת המחדל הישנים (לפני 1.12.2026) – כמו שנשמרו בעסקים קיימים
const OLD_DEF = {
  basic: { n: 'בסיס A4', price: 800, pay: 10, c: 0.80, b: 0.18, thin: 0.20, thick: 0.50, col: 'var(--pr)' },
  inst: { n: 'מוסדית A4', price: 4800, pay: 12, c: 0.48, b: 0.15, thin: 0.20, thick: 0.50, col: 'var(--pk)' },
  ads: { n: 'פרסום A3', price: 950, pay: 10, c: 0.75, a3c: 0.95, b: null, thin: 0, thick: 0.50, col: 'var(--yl)' },
  bw: { n: 'שחור־לבן A4', price: 1400, pay: 10, c: null, b: 0.14, thin: 0, thick: 0, col: '#1b1d22' },
};
const clone = (v) => JSON.parse(JSON.stringify(v));
// הקובץ: טעינה (mig27) + normTypes (נגזרת + mig25 + mig26). מחזיר { S, PK, R }
function fileLoad(types, items) {
  const S = { items: clone(items || []) }, PK = clone(types);
  const R = ref(S, PK); R.normTypes();
  return { S, PK, R };
}
const itemKey = (i) => [i.pk || '', i.name, +i.price, i.a3 == null ? null : +i.a3, i.mode, i.ic || ''].join('|');

describe('sp-calc – הגירה (mig25–27) כמו בקובץ', () => {
  it('עסק בלי הגדרות: הסוגים, רשימות הנייר והפריטים זהים לקובץ (באותו סדר)', () => {
    const F = fileLoad(C.DEF, []);
    const M = C.migCfg({});
    assert.equal(M.mig, C.MIG);
    for (const k of Object.keys(F.PK)) {
      assert.deepEqual(C.papersOf(M.types[k]), F.PK[k].papers, 'נייר ' + k);
      assert.deepEqual([M.types[k].c, M.types[k].b, M.types[k].a3c ?? null], [F.PK[k].c, F.PK[k].b, F.PK[k].a3c ?? null], 'מחירים ' + k);
    }
    assert.deepEqual(M.items.map(itemKey), F.S.items.map(itemKey));
    assert.equal(M.items.length, 19);
  });
  it('עסק קיים עם ברירות המחדל הישנות ופריט משלו: אותה תוצאה כמו בקובץ (פרסום 0.65 / 0.90; פריט עם אותו שם לא נוסף שוב)', () => {
    const items = [{ id: 'lam', name: 'למינציה', price: 1.5, mode: 'page' }, { id: 'mine', name: 'ספירלה', price: 18, mode: 'unit', pk: 'basic' }];
    const F = fileLoad(OLD_DEF, items);
    const M = C.migCfg({ types: OLD_DEF, items });
    for (const k of Object.keys(F.PK)) {
      assert.deepEqual(C.papersOf(M.types[k]), F.PK[k].papers, 'נייר ' + k);
      assert.deepEqual([M.types[k].c, M.types[k].b, M.types[k].a3c ?? null], [F.PK[k].c, F.PK[k].b, F.PK[k].a3c ?? null], 'מחירים ' + k);
    }
    assert.deepEqual(M.items.map(itemKey), F.S.items.map(itemKey));
    assert.equal(M.items.find((i) => i.id === 'mine').price, 18, 'הפריט של המנהל לא השתנה');
    assert.deepEqual(OLD_DEF.ads.c, 0.75, 'הקלט לא שונה');
  });
  it('מחירים שהמנהל שינה נשמרים (החלטה: לא דורסים); אידמפוטנטי; mig=27 – לא נוגעים', () => {
    const T = clone(OLD_DEF);
    T.basic.thin = 0.25; T.basic.c = 0.9; T.basic.a3c = 1.5; T.ads.c = 0.7; T.inst.thick = 0.6;
    const M = C.migCfg({ types: T, items: [] });
    assert.equal(M.types.basic.c, 0.9); assert.equal(M.types.basic.a3c, 1.5); assert.equal(M.types.ads.c, 0.7); assert.equal(M.types.ads.a3c, 0.9);
    assert.equal(M.types.basic.papers.find((x) => x.k === 'thin').p, 0.25);
    assert.equal(M.types.inst.papers.find((x) => x.k === 'thick').p, 0.6);
    assert.deepEqual(C.migCfg(M), M, 'פעם שנייה – אותו דבר');
    const M2 = C.migCfg({ types: M.types, items: M.items.slice(0, 3), mig: M.mig });
    assert.equal(M2.items.length, 3, 'פריטים שנמחקו אחרי ההגירה לא חוזרים');
    const raw = { types: clone(OLD_DEF), items: [], mig: 27 };
    assert.deepEqual(C.migCfg(raw).types, OLD_DEF, 'mig=27: בלי שינוי');
  });
});

// ---- עלות: lib/sp-calc.js מול tot() של הקובץ ----
const T0 = C.migCfg({}).types, I0 = C.migCfg({}).items;
const MY = [
  { id: 'lam', name: 'למינציה', price: 1.5, mode: 'page' },
  { id: 'lam3', name: 'למינציה A3 קבוע', price: 1.5, a3: 2.2, mode: 'page' },
  { id: 'bind', name: 'כריכה', price: 7.9, mode: 'unit' },
  { id: 'bind3', name: 'כריכה A3', price: 7.9, a3: 11, mode: 'unit' },
  { id: 'cut', name: 'חיתוך', price: 32, mode: 'batch' },
  { id: 'cut3', name: 'חיתוך A3', price: 32, a3: 40, mode: 'batch' },
  { id: 'odd', name: 'שבר', price: 0.333, mode: 'page' },
  { id: 'a5', name: 'הדפסה A5', price: 0.35, mode: 'page', pk: 'basic' },
  { id: 'zero', name: 'בלי מחיר', price: 0, mode: 'unit' },
];
const ITEMS = I0.concat(MY);
const F = fileLoad(T0, ITEMS);
const id = (pk, name) => ITEMS.find((i) => i.pk === pk && i.name === name).id;
// [type, size, mode, paper, qty, pq, items | act]
const CASES = [];
// כל סוג × כל נייר × A4/A3 × צבע/ש"ל, עם כמות "עקומה" ו-pq בחלק מהמקרים
for (const t of Object.keys(T0)) {
  for (const pp of C.papersOf(T0[t])) {
    for (const size of ['A4', 'A3']) for (const mode of ['c', 'b']) {
      const q = 20 + (CASES.length * 7) % 113;
      CASES.push([t, size, mode, pp.k, q, CASES.length % 3 === 0 ? Math.ceil(q / 2) : 0]);
    }
  }
}
CASES.push(
  // pq: גדול מהכמות (= כמות הדפים), שווה, 1, דו־צדדי
  ['inst', 'A4', 'c', 'met', 40, 400], ['inst', 'A3', 'c', 'met', 40, 40], ['basic', 'A3', 'b', 'bri', 25, 1], ['basic', 'A4', 'c', 'stc', 33, 17],
  // תוספות: ליחידה (iq), לכל דף, לכל 250 (רגיל / כבד h), A3 קבוע / אוטומטי, כמה יחד, פריט שלא קיים
  ['basic', 'A4', 'c', 'reg', 20, 0, [{ id: 'lam' }]], ['basic', 'A3', 'c', 'thin', 31, 0, [{ id: 'lam' }]], ['basic', 'A3', 'c', 'reg', 31, 0, [{ id: 'lam3' }]],
  ['inst', 'A4', 'b', 'reg', 40, 0, [{ id: 'bind', iq: 3 }]], ['inst', 'A3', 'b', 'reg', 40, 0, [{ id: 'bind3', iq: 2 }]], ['inst', 'A3', 'b', 'reg', 40, 0, [{ id: 'bind', iq: 2 }]],
  ['basic', 'A4', 'c', 'reg', 251, 0, [{ id: 'cut' }]], ['basic', 'A4', 'c', 'thick', 151, 0, [{ id: 'cut' }]], ['inst', 'A4', 'c', 'g300', 300, 0, [{ id: 'cut' }]],
  ['inst', 'A3', 'c', 'lam300', 150, 0, [{ id: 'cut3' }]], ['inst', 'A3', 'c', 'g170', 250, 0, [{ id: 'cut3' }]], ['basic', 'A4', 'c', 'reg', 25, 0, [{ id: 'odd' }]],
  ['basic', 'A4', 'c', 'met', 60, 30, [{ id: 'lam' }, { id: 'bind', iq: 4 }, { id: 'cut' }, { id: id('basic', 'ביגים'), iq: 2 }]],
  ['basic', 'A3', 'c', 'bri', 70, 35, [{ id: id('basic', 'למינציה – קפסולציה') }, { id: id('basic', 'חיתוך לפי בקשת לקוח') }, { id: id('basic', 'הידוק צד בודד'), iq: 5 }]],
  ['inst', 'A3', 'b', 'g300', 500, 0, [{ id: id('inst', 'פריט כללי 0.85'), iq: 3 }, { id: id('inst', 'ביגים') }, { id: id('inst', 'למינציה – ציפוי בגלילים') }]],
  ['inst', 'A4', 'c', 'cr200', 99, 0, [{ id: id('inst', 'משלוח רחבי הארץ עד ארגז') }, { id: id('inst', 'הידוק לחוברת'), iq: 7 }]],
  ['ads', 'A3', 'c', 'thick', 77, 0, [{ id: 'lam' }]], ['basic', 'A4', 'c', 'reg', 20, 0, [{ id: 'missing' }]],
  // סוג פעילות: לכל דף / ליחידה / לכל 250, A4 / A3, עם a3 ובלי
  ['basic', 'A4', 'c', 'reg', 7, 0, 'a5'], ['basic', 'A3', 'c', 'reg', 7, 0, 'a5'], ['inst', 'A3', 'c', 'reg', 3, 0, 'bind'], ['inst', 'A3', 'c', 'reg', 3, 0, 'bind3'],
  ['basic', 'A4', 'c', 'reg', 501, 0, 'cut'], ['basic', 'A3', 'c', 'reg', 250, 0, 'cut3'], ['basic', 'A4', 'c', 'reg', 13, 0, 'odd'],
  ['inst', 'A3', 'c', 'reg', 4, 0, id('inst', 'למינציה – קפסולציה')], ['basic', 'A4', 'c', 'reg', 20, 0, 'missing'],
  // לא זמין: פרסום ש"ל, ש"ל בצבע
  ['ads', 'A4', 'b', 'reg', 20, 0], ['bw', 'A3', 'c', 'reg', 20, 0],
);

describe('sp-calc – עלות זהה לקובץ החדש', () => {
  it(`${CASES.length} מקרים: SpCalc.tot = tot() של הקובץ, ואגורות = עיגול של אותו מספר`, () => {
    let nulls = 0;
    for (const [t, size, mode, paper, qty, pq, its] of CASES) {
      const act = typeof its === 'string' ? its : '';
      const items = Array.isArray(its) ? its : [];
      const fx = { p: { type: t }, act, size, mode, paper: act ? '' : paper, qty, pq: act ? 0 : pq, items: act ? [] : items };
      const x = { act, items, size, mode, paper, qty, pq };
      const want = F.R.tot(fx);
      const got = C.tot(x, T0[t], ITEMS);
      assert.equal(got, want, JSON.stringify(x));
      if (!act) assert.equal(C.cost(T0[t], size, mode, paper, qty, pq), F.R.cost(fx.p, size, mode, paper, qty, pq));
      if (want == null) { nulls++; assert.equal(C.totAg(x, T0[t], ITEMS), null); }
      else { const a = C.totAg(x, T0[t], ITEMS); assert.ok(Number.isInteger(a)); assert.equal(a, Math.round(want * 100)); }
    }
    assert.ok(CASES.length >= 30);
    assert.equal(nulls, 1 + CASES.filter(([t, , mode]) => (t === 'ads' && mode === 'b') || (t === 'bw' && mode === 'c')).length);
  });
  it('דוגמאות ידועות: פרסום A3 צבע 0.90; מוסדית מטאלי A3 עם pq; חיתוך בנייר כבד לפי 150', () => {
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'reg', qty: 20 }, T0.ads, []), 1800);
    assert.equal(C.totAg({ size: 'A4', mode: 'c', paper: 'reg', qty: 20 }, T0.ads, []), 1300);
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'met', qty: 40, pq: 20 }, T0.inst, []), 40 * 96 + 20 * 460); // 40×0.96 + 20×4.60
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'g170', qty: 20 }, T0.inst, []), 20 * 96 + 20 * 50); // a3 = 0.5 (לא כפול)
    assert.equal(C.totAg({ size: 'A4', mode: 'c', paper: 'thick', qty: 151, items: [{ id: 'cut' }] }, T0.basic, ITEMS), 151 * 130 + 2 * 3200);
    assert.equal(C.totAg({ size: 'A4', mode: 'c', paper: 'reg', qty: 151, items: [{ id: 'cut' }] }, T0.basic, ITEMS), 151 * 80 + 3200);
  });
  it('האפליקציה הקודמת: item + iq = items עם פריט אחד; סוג ישן בלי papers = החישוב הישן (thin / thick)', () => {
    for (const [it, iq, size] of [['lam', 1, 'A3'], ['bind', 4, 'A4'], ['cut', 1, 'A4'], ['missing', 1, 'A4']]) {
      const a = { size, mode: 'c', paper: 'thin', qty: 40, item: it, iq };
      const b = { size, mode: 'c', paper: 'thin', qty: 40, items: [{ id: it, iq }] };
      assert.equal(C.tot(a, T0.basic, ITEMS), C.tot(b, T0.basic, ITEMS));
    }
    // סוג ישן: תוספת נייר A3 = כפול (כמו הנוסחה הישנה qty×(base+add×2))
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'thick', qty: 21 }, OLD_DEF.basic, []), 5460);
    assert.equal(C.totAg({ size: 'A4', mode: 'b', paper: 'thin', qty: 20 }, OLD_DEF.bw, []), 280, 'thin בסוג בלי כרומו דק – תוספת 0');
    assert.ok(C.paperOk(OLD_DEF.bw, 'thin') && C.paperOk(T0.inst, 'g300') && !C.paperOk(T0.inst, 'gold') && !C.paperOk(T0.basic, 'g300'));
  });
  it('checkUse: מוצר בלי מחיר (no-price), תוספת של חבילה אחרת (item-pack), pq לא משנה מינימום', () => {
    const pk = { t: 'inst', bal: 1e6, exp: '2030-01-01' };
    const x = (o) => Object.assign({ size: 'A4', mode: 'c', paper: 'reg', qty: 20, act: '', items: [] }, o);
    assert.equal(C.checkUse(x({ act: id('inst', 'ספירלה מתכת/פלסטיק'), qty: 1 }), pk, T0.inst, ITEMS, '2026-12-01').reason, 'no-price');
    assert.equal(C.checkUse(x({ items: [{ id: 'a5' }] }), pk, T0.inst, ITEMS, '2026-12-01').reason, 'item-pack');
    assert.equal(C.checkUse(x({ items: [{ id: id('inst', 'חיתוך') }], pq: 5 }), pk, T0.inst, ITEMS, '2026-12-01'), null);
    assert.equal(C.checkUse(x({ qty: 19, pq: 5 }), pk, T0.inst, ITEMS, '2026-12-01').reason, 'min-pages');
  });
  it('מחירון: itStr זהה לקובץ, עם הנחה ובלי', () => {
    for (const it of ITEMS) for (const d of [0, 0.1, 0.15]) assert.equal(C.itStr(it, d), F.R.itStr(it, d), it.name + ' ' + d);
  });
});
