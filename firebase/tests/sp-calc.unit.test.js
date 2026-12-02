'use strict';
// ספיישל פרינט (29.11.2026, שלב 3): חישוב העלות ב-lib/sp-calc.js מול הקוד של הקובץ המקורי (מועתק כאן מילה במילה), ייבוא CSV, תאריכים,
// והתוספת / המתג sp ב-tenant / roles. בלי אמולטור. הרצה: node --test tests/sp-calc.unit.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../functions/lib/sp-calc');

// ---- המקור (special-print-original.html), מילה במילה. PK = סוגי הכרטיסיות, S.items = הפריטים ----
let PK, S;
function cost(pk,size,mode,paper,qty){
 const P=PK[pk.type],f=size==='A3'?2:1,r=mode==='c'?P.c:P.b;
 if(r==null)return null;
 const add=paper==='thin'?P.thin:paper==='thick'?P.thick:0;
 const base=size==='A3'?(mode==='c'&&P.a3c!=null?P.a3c:r*2):r;
 return Math.round(qty*(base+add*f)*100)/100;
}
function actCost(x,it){return it.mode==='unit'?it.price*x.qty:it.price*x.qty*(x.size==='A3'?2:1)}
function itemCost(x){const it=S.items.find(i=>i.id===x.item);if(!it)return 0;return it.mode==='unit'?it.price*(x.iq||1):it.price*x.qty*(x.size==='A3'?2:1)}
function tot(x){if(x.act){const it=S.items.find(i=>i.id===x.act);return it?Math.round(actCost(x,it)*100)/100:null}const c=cost(x.p,x.size,x.mode,x.paper,x.qty);return c==null?null:Math.round((c+itemCost(x))*100)/100}
// ---- סוף המקור ----

const ITEMS = [
  { id: 'lam', name: 'למינציה', price: 1.5, mode: 'page' },
  { id: 'bind', name: 'כריכה', price: 7.9, mode: 'unit' },
  { id: 'a5', name: 'הדפסה A5', price: 0.35, mode: 'page', pk: 'basic' },
  { id: 'card', name: 'כרטיסי ביקור', price: 0.17, mode: 'unit', pk: 'inst' },
  { id: 'odd', name: 'שבר', price: 0.333, mode: 'page' },
];
const CASES = [
  // [type, size, mode, paper, qty, act, item, iq]
  ['basic', 'A4', 'c', 'reg', 20], ['basic', 'A4', 'b', 'reg', 20], ['basic', 'A3', 'c', 'reg', 33], ['basic', 'A3', 'b', 'thin', 21],
  ['basic', 'A4', 'c', 'thick', 57], ['basic', 'A3', 'c', 'thick', 101], ['inst', 'A4', 'c', 'thin', 23], ['inst', 'A3', 'b', 'thick', 999],
  ['inst', 'A4', 'b', 'reg', 1234], ['ads', 'A3', 'c', 'reg', 20], ['ads', 'A3', 'c', 'thick', 77], ['ads', 'A4', 'c', 'thin', 45],
  ['ads', 'A4', 'b', 'reg', 20], ['bw', 'A4', 'b', 'reg', 20], ['bw', 'A3', 'b', 'thick', 63], ['bw', 'A4', 'c', 'reg', 20],
  ['basic', 'A4', 'c', 'reg', 20, '', 'lam'], ['basic', 'A3', 'c', 'thin', 31, '', 'lam'], ['inst', 'A4', 'b', 'reg', 40, '', 'bind', 3],
  ['basic', 'A4', 'c', 'reg', 25, '', 'odd'], ['basic', 'A4', 'c', 'reg', 7, 'a5'], ['basic', 'A3', 'c', 'reg', 7, 'a5'],
  ['inst', 'A4', 'c', 'reg', 250, 'card'], ['inst', 'A3', 'c', 'reg', 3, 'bind'], ['basic', 'A4', 'c', 'reg', 13, 'odd'],
  ['basic', 'A4', 'c', 'reg', 20, 'missing'], ['basic', 'A4', 'c', 'reg', 20, '', 'missing'],
];

describe('sp-calc – עלות זהה למקור', () => {
  it('הקובץ זהה בשרת ובאפליקציה (app-source/www/sp-calc.js)', () => {
    const a = fs.readFileSync(path.join(__dirname, '../../app-source/www/sp-calc.js'), 'utf8');
    const b = fs.readFileSync(path.join(__dirname, '../functions/lib/sp-calc.js'), 'utf8');
    assert.equal(a, b);
  });
  it(`${CASES.length} מקרים: tot / cost של המקור = SpCalc.tot, ואגורות = עיגול של אותו מספר`, () => {
    PK = C.defTypes(); S = { items: ITEMS };
    let nulls = 0;
    for (const [t, size, mode, paper, qty, act, item, iq] of CASES) {
      const x = { p: { type: t }, size, mode, paper, qty, act: act || '', item: item || '', iq: iq || 1 };
      const want = tot(x);
      const got = C.tot(x, C.DEF[t], ITEMS);
      assert.equal(got, want, JSON.stringify(x));
      if (!act) assert.equal(C.cost(C.DEF[t], size, mode, paper, qty), cost(x.p, size, mode, paper, qty));
      if (want == null) { nulls++; assert.equal(C.totAg(x, C.DEF[t], ITEMS), null); }
      else { const a = C.totAg(x, C.DEF[t], ITEMS); assert.ok(Number.isInteger(a)); assert.equal(a, Math.round(want * 100)); assert.ok(Math.abs(a / 100 - want) < 1e-9); }
    }
    assert.equal(nulls, 3, 'שילובים לא זמינים: פרסום ש"ל, ש"ל בצבע, סוג פעילות שלא קיים (פריט נוסף שלא קיים = 0, כמו במקור)');
  });
  it('דוגמאות ידועות: 20 דפי בסיס צבע = ₪16.00; 33 A3 צבע = ₪52.80; פרסום A3 צבע = a3c; כרומו עבה A3 כפול', () => {
    assert.equal(C.totAg({ size: 'A4', mode: 'c', paper: 'reg', qty: 20 }, C.DEF.basic, []), 1600);
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'reg', qty: 33 }, C.DEF.basic, []), 5280);
    // 1.12.2026 (print-cards_17): ברירת המחדל של פרסום – A3 צבע 0.90 (היה 0.95)
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'reg', qty: 20 }, C.DEF.ads, []), 1800);
    assert.equal(C.totAg({ size: 'A3', mode: 'c', paper: 'thick', qty: 20 }, C.DEF.ads, []), 3800);
    assert.equal(C.totAg({ size: 'A4', mode: 'c', paper: 'reg', qty: 20 }, C.DEF.bw, []), null);
  });
});

describe('sp-calc – בדיקת הדפסה, תאריכים ומצב', () => {
  const pk = { t: 'basic', bal: 2000, price: 80000, exp: '2030-01-01' };
  it('checkUse: מינימום 20 דפים, יתרה, תוקף, צבע/ש"ל, מוצר של חבילה אחרת', () => {
    const x = (o) => Object.assign({ size: 'A4', mode: 'c', paper: 'reg', qty: 20, act: '', item: '', iq: 1 }, o);
    assert.equal(C.checkUse(x(), pk, C.DEF.basic, ITEMS, '2026-11-29'), null);
    assert.equal(C.checkUse(x({ qty: 19 }), pk, C.DEF.basic, ITEMS, '2026-11-29').reason, 'min-pages');
    assert.equal(C.checkUse(x({ qty: 26 }), pk, C.DEF.basic, ITEMS, '2026-11-29').reason, 'low-balance'); // 26×0.8 = 20.80 > 20.00
    assert.equal(C.checkUse(x({ qty: 25 }), pk, C.DEF.basic, ITEMS, '2026-11-29'), null); // בדיוק כל היתרה
    assert.equal(C.checkUse(x(), Object.assign({}, pk, { exp: '2026-11-28' }), C.DEF.basic, ITEMS, '2026-11-29').reason, 'expired');
    assert.equal(C.checkUse(x(), Object.assign({}, pk, { exp: '2026-11-29' }), C.DEF.basic, ITEMS, '2026-11-29'), null, 'היום האחרון עדיין בתוקף');
    assert.equal(C.checkUse(x({ mode: 'c' }), Object.assign({}, pk, { t: 'bw' }), C.DEF.bw, ITEMS, '2026-11-29').reason, 'no-color');
    assert.equal(C.checkUse(x({ mode: 'b' }), Object.assign({}, pk, { t: 'ads' }), C.DEF.ads, ITEMS, '2026-11-29').reason, 'no-bw');
    assert.equal(C.checkUse(x({ act: 'card', qty: 5 }), pk, C.DEF.basic, ITEMS, '2026-11-29').reason, 'item-pack');
    assert.equal(C.checkUse(x({ act: 'a5', qty: 5 }), pk, C.DEF.basic, ITEMS, '2026-11-29'), null, 'סוג פעילות – בלי מינימום 20');
    assert.equal(C.checkUse(x({ act: 'nope', qty: 5 }), pk, C.DEF.basic, ITEMS, '2026-11-29').reason, 'no-item');
  });
  it('checkUse: מינימום דפים מההגדרות (minp, 2.12) – חסר / לא תקין = 20; 0 = רק עם תוספת בעלות; בלי NaN', () => {
    const x = (o) => Object.assign({ size: 'A4', mode: 'c', paper: 'reg', qty: 20, act: '', item: '', iq: 1 }, o);
    const T = '2026-11-29', P = C.DEF.basic;
    for (const v of [undefined, null, -1, 1.5, '5', 1001, NaN]) assert.equal(C.minpOf(v), 20, String(v));
    assert.equal(C.minpOf(0), 0); assert.equal(C.minpOf(1000), 1000);
    assert.equal(C.checkUse(x({ qty: 19 }), pk, P, ITEMS, T, undefined).reason, 'min-pages');
    assert.equal(C.checkUse(x({ qty: 4 }), pk, P, ITEMS, T, 5).reason, 'min-pages');
    assert.match(C.checkUse(x({ qty: 4 }), pk, P, ITEMS, T, 5).msg, /5 דפים/);
    assert.equal(C.checkUse(x({ qty: 5 }), pk, P, ITEMS, T, 5), null);
    // minp 0: 0 דפים + תוספת ליחידה – עובר, העלות = התוספת בלבד
    const z = x({ qty: 0, items: [{ id: 'bind', iq: 2 }] });
    assert.equal(C.checkUse(z, pk, P, ITEMS, T, 0), null);
    assert.equal(C.totAg(z, P, ITEMS), 1580);
    assert.equal(C.totAg(x({ qty: 0, item: 'bind', iq: 1 }), P, ITEMS), 790, 'האפליקציה הקודמת (item + iq)');
    // 0 דפים בלי תוספת, או עם תוספות שעלותן 0 (לכל דף / לכל 250 דף) – נדחה
    assert.equal(C.checkUse(x({ qty: 0 }), pk, P, ITEMS, T, 0).reason, 'bad-qty');
    assert.equal(C.checkUse(x({ qty: 0, items: [] }), pk, P, ITEMS, T, 0).reason, 'bad-qty');
    assert.equal(C.checkUse(x({ qty: 0, items: [{ id: 'lam' }] }), pk, P, ITEMS, T, 0).reason, 'bad-qty');
    assert.equal(C.totAg(x({ qty: 0, items: [{ id: 'lam' }] }), P, ITEMS), 0);
    assert.equal(C.checkUse(x({ qty: -1, items: [{ id: 'bind' }] }), pk, P, ITEMS, T, 0).reason, 'bad-qty');
    assert.equal(C.checkUse(x({ qty: 0, items: [{ id: 'bind' }] }), pk, P, ITEMS, T, 20).reason, 'min-pages');
    // 0 דפים + תוספת + pq / A3 – בלי NaN
    assert.equal(C.totAg(x({ qty: 0, pq: 5, size: 'A3', paper: 'thick', items: [{ id: 'bind' }] }), P, ITEMS), 790);
    assert.equal(C.checkUse(x({ qty: 1 }), pk, P, ITEMS, T, 0), null, 'דף אחד בלי תוספת – מותר כשהמינימום 0');
    // יתרה לא מספיקה לתוספת – low-balance; סוג פעילות לא מושפע (כמות 0 נדחית)
    assert.equal(C.checkUse(x({ qty: 0, items: [{ id: 'bind', iq: 3 }] }), Object.assign({}, pk, { bal: 2000 }), P, ITEMS, T, 0).reason, 'low-balance');
    assert.equal(C.checkUse(x({ act: 'a5', qty: 0 }), pk, P, ITEMS, T, 0).reason, 'bad-qty');
  });
  it('addYears (29.2), daysLeft, ilDay לפי שעון ישראל, validDay', () => {
    assert.equal(C.addYears('2026-11-29', 5), '2031-11-29');
    assert.equal(C.addYears('2028-02-29', 5), '2033-02-28');
    assert.equal(C.addYears('2028-02-29', 4), '2032-02-29');
    assert.equal(C.daysLeft('2026-12-01', '2026-11-29'), 2);
    assert.equal(C.daysLeft('2026-11-28', '2026-11-29'), -1);
    assert.equal(C.ilDay(Date.UTC(2026, 10, 28, 22, 30)), '2026-11-29', '00:30 בישראל');
    assert.ok(C.validDay('2026-02-28') && !C.validDay('2026-02-30') && !C.validDay('29/11/2026'));
  });
  it('pkStatus / isLow באגורות (כמו המקור: 10% ומטה, 60 יום)', () => {
    assert.equal(C.pkStatus({ bal: 50000, price: 80000, exp: '2031-01-01' }, '2026-11-29')[1], 'ok');
    assert.equal(C.pkStatus({ bal: 7999, price: 80000, exp: '2031-01-01' }, '2026-11-29')[1], 'warn');
    assert.equal(C.pkStatus({ bal: 0, price: 80000, exp: '2031-01-01' }, '2026-11-29')[1], 'bad');
    assert.equal(C.pkStatus({ bal: 50000, price: 80000, exp: '2027-01-15' }, '2026-11-29')[1], 'warn');
    assert.equal(C.isLow({ bal: 8000, price: 80000, exp: '2031-01-01' }, '2026-11-29'), true);
    assert.equal(C.isLow({ bal: 8001, price: 80000, exp: '2031-01-01' }, '2026-11-29'), false);
  });
});

describe('sp-calc – ייבוא', () => {
  it('parseTable: פסיק / נקודה-פסיק / טאב, מרכאות, BOM, שורות ריקות', () => {
    assert.deepEqual(C.parseTable('﻿שם,טלפון\r\n"כהן, דני",050\n\n'), [['שם', 'טלפון'], ['כהן, דני', '050']]);
    assert.deepEqual(C.parseTable('a;b;c\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);
    assert.deepEqual(C.parseTable('a\tb\n"x""y"\t2'), [['a', 'b'], ['x"y', '2']]);
  });
  it('normDate, findType, findCust, parseBal', () => {
    assert.equal(C.normDate('15/03/2026'), '2026-03-15');
    assert.equal(C.normDate('1.2.26'), '2026-02-01');
    assert.equal(C.normDate('2026-3-5'), '2026-03-05');
    assert.equal(C.normDate('31/02/2026'), null);
    assert.equal(C.normDate('', '2026-11-29'), '2026-11-29');
    assert.equal(C.findType(C.DEF, 'בסיס A4')[0], 'basic');
    assert.equal(C.findType(C.DEF, 'מוסדית')[0], 'inst');
    assert.equal(C.findType(C.DEF, 'לא קיים'), null);
    const L = [{ id: 'a', n: 'דני כהן', ph: '050-1234567' }];
    assert.equal(C.findCust(L, ' דני כהן ', '').id, 'a');
    assert.equal(C.findCust(L, 'אחר', '+972501234567').id, 'a');
    assert.equal(C.findCust(L, 'אחר', ''), null);
    assert.equal(C.parseBal('₪1,234.50'), 123450);
    assert.equal(C.parseBal(''), null);
    assert.ok(Number.isNaN(C.parseBal('-5')) && Number.isNaN(C.parseBal('abc')));
  });
});

describe('sp – tenant / roles', () => {
  it('sp ב-FEATURES, כבוי בעסק legacy (OFF_IN_LEGACY); המתג sp כבוי כברירת מחדל; setStaffPrc מכיר את sp', () => {
    const FN = path.join(__dirname, '..', 'functions');
    const T = require(path.join(FN, 'lib', 'tenant.js'));
    const R = require(path.join(FN, 'lib', 'roles.js'));
    assert.ok(T.FEATURES.includes('sp'));
    assert.equal(T.ALL_ON.sp, false);
    assert.ok(R.PERM_KEYS.includes('sp'));
    assert.equal(R.DEFAULT_PERMS.sp, false);
    assert.equal(R.hasPerm({ role: 'worker', staff: { get: () => undefined } }, 'sp'), false, 'עובד ישן בלי perms');
    assert.equal(R.hasPerm({ role: 'worker', staff: { get: () => ({ sp: true }) } }, 'sp'), true);
    assert.equal(R.hasPerm({ role: 'manager' }, 'sp'), true);
    assert.match(fs.readFileSync(path.join(FN, 'business.js'), 'utf8'), /sp: \['sp'\]/);
  });
});
