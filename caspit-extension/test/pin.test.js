'use strict';
// 0.1.58 (שלב 3) – lib/pin.js: ההמרה בתוסף זהה ליישום לדוגמה בשרת (fromCaspit), כל פריט עובר את האימות של השרת (clean) בלי שגיאה,
// רק המפתחות שבחוזה, בלי שמות פריטים / ספקים / לקוחות / משתמשים, וערך חריג נהיה "לא תקין" (לצפייה בלבד) ולא דוחה את המנה.
const test = require('node:test');
const assert = require('node:assert/strict');
const PIN = require('../src/lib/pin.js');
const XM = require('../../firebase/functions/lib/cx-promo-map.js');
const FX = require('./fixtures/caspit/promo-detail.js');
const SRV_FX = require('../../firebase/tests/fixtures/cx-promo-get.json');

test('fromCaspit בתוסף = fromCaspit בשרת (כל המבצעים המומצאים + ה-fixture של השרת + קלט פגום)', () => {
  const cases = Array.from({ length: 30 }, (_, i) => FX.promo(501 + i)).concat([SRV_FX, {}, null, { promotion: { id: '12', data: { salim: 'x' } } }, { id: 7, salim: [[1, { manualySelectedRows: 'x' }]], data: { salim: [] } }]);
  for (const j of cases) for (const a of [true, false, null]) assert.deepEqual(PIN.fromCaspit(j, a), XM.fromCaspit(j, a), JSON.stringify(j).slice(0, 80));
  assert.deepEqual(XM.KEYS, PIN.KEYS);
});

test('item: רק מפתחות החוזה, עובר את clean של השרת, בלי סודות; ברקוד מבצע → hbc; ערכים חריגים → מסומנים ולא דוחים', () => {
  for (let id = 501; id <= 530; id++) {
    const x = PIN.item(FX.promo(id), id !== 503, FX.barcodes(id));
    assert.deepEqual(Object.keys(x), XM.KEYS, 'id ' + id);
    const r = XM.clean(x);
    assert.equal(r.err, undefined, 'id ' + id + ': ' + r.err);
    const t = JSON.stringify(x);
    for (const s of FX.SECRET) assert.ok(!t.includes(s), 'leaked ' + s);
    for (const e of x.it) assert.deepEqual(Object.keys(e).sort(), ['b', 'c']);
  }
  const P = (id, a) => PIN.item(FX.promo(id), a === undefined ? true : a, FX.barcodes(id));
  assert.equal(P(501).xid, '501'); assert.equal(P(501).act, true); assert.equal(P(503, false).act, false, '"לא" ברשימה'); assert.equal(P(505).act, false, 'is_active false');
  assert.equal(P(509).hbc, true, 'ברקוד מבצע ב-get_barcodes'); assert.equal(P(508).hbc, false);
  assert.equal(PIN.item(FX.promo(509), true).hbc, false, 'בלי תשובת ברקודים – has_barcode קובע');
  assert.deepEqual([P(507).pad, P(510).wt, P(511).bm, P(512).tiers, P(513).qty, P(514).cust, P(515).sel], [true, true, 'one', 2, 3.01, true, true]);
  assert.deepEqual(P(516).it.slice(-2), [{ c: '#', b: '1' }, { c: '#', b: '' }], 'קוד ארוך / אובייקט → # (נזרק בשרת)');
  assert.equal(XM.clean(P(516)).c.bad, 2, 'שתי השורות בלי קוד / ברקוד תקינים');
  // השרת: פשוט ומלא → חל בקופה (אחרי התאמת מוצרים); חריג → לצפייה בלבד
  const today = '2026-12-17';
  assert.equal(XM.plan(XM.clean(P(502)).c, today).app, true);
  assert.deepEqual([XM.plan(XM.clean(P(511)).c, today).app, XM.plan(XM.clean(P(511)).c, today).max], [true, P(511).qty], "פעם אחת בעסקה (28.12.2026)");
  for (const id of [507, 510, 512, 513, 514, 515]) assert.equal(XM.plan(XM.clean(P(id)).c, today).app, false, 'id ' + id);
  // ערכים חריגים
  const big = { promotion: Object.assign({}, FX.promo(520).promotion, { id: 520, name: 'x'.repeat(300), discount_type: 'F'.repeat(50), from_date: '2026-12-01 '.repeat(10), salim: undefined }) };
  const b = PIN.item(big, true);
  assert.equal(XM.clean(b).err, undefined);
  assert.deepEqual([b.nm.length, b.dt.length, b.from], [80, 20, 'x']);
  assert.equal(XM.plan(XM.clean(b).c, today).why.includes('dates'), true);
  assert.equal(PIN.item({ promotion: { id: 'abc' } }, true), null, 'מזהה לא תקין');
  assert.equal(PIN.item({ promotion: { id: 1e13 } }, true), null);
});

test('batches: עד 25 במנה', () => {
  const a = Array.from({ length: 81 }, (_, i) => i);
  assert.deepEqual(PIN.batches(a).map((x) => x.length), [25, 25, 25, 6]);
  assert.deepEqual(PIN.batches([]), []);
  assert.ok(PIN.BATCH <= 25);
});
