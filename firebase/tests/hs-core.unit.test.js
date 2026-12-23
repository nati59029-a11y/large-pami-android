'use strict';
// בדיקות יחידה לחוסרים (app-source/www/hs-core.js, שלב 1) – בלי אמולטור. הרצה: node --test tests/hs-core.unit.test.js
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const PM = require('../functions/lib/prod-match');
const WWW = path.join(__dirname, '../../app-source/www/hs-core.js');
const ctx = { self: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(WWW, 'utf8'), ctx);
const C = ctx.self.HsCore;
const J = (x) => JSON.parse(JSON.stringify(x));
const SUPS = [{ id: 's1', name: 'תנובה' }, { id: 's2', name: 'שטראוס' }, { id: 's3', name: 'אסם' }];
const it_ = (id, o) => Object.assign({ id, n: 'מוצר ' + id, nk: 'מוצר ' + id, gen: false, sups: [], supN: [], why: 'store', st: 'open' }, o);

describe('חוסרים – hs-core', () => {
  it('נטען בדפדפן מדומה (window.HsCore) עם כל הפונקציות', () => {
    for (const k of ['build', 'forSup', 'groups', 'suggest', 'xIndex', 'prevIndex', 'picks', 'split', 'waText', 'custText', 'intl', 'hAdd']) assert.equal(typeof C[k], 'function', k);
  });

  it('build: שם ריק או רווחים נדחה; שם ארוך מ-80 נדחה; 80 מותר', () => {
    assert.equal(C.build({ n: '', why: 'store' }, PM).ok, false);
    assert.equal(C.build({ n: '   ', why: 'store' }, PM).ok, false);
    assert.equal(C.build({ n: 'א'.repeat(81), why: 'store' }, PM).ok, false);
    assert.equal(C.build({ n: 'א'.repeat(80), why: 'store' }, PM).ok, true);
  });

  it('build: מטרה חובה ורק store/order/both', () => {
    assert.equal(C.build({ n: 'חלב' }, PM).ok, false);
    assert.equal(C.build({ n: 'חלב', why: 'x' }, PM).ok, false);
    for (const w of ['store', 'order', 'both']) assert.equal(C.build({ n: 'חלב', why: w }, PM).d.why, w);
  });

  it('build: כמות שלילית, אפס, לא מספר או גדולה מדי – נדחית; ריקה – בלי q; עשרונית עם פסיק – מתקבלת', () => {
    for (const q of ['-1', '0', 'abc', '100001', -3]) assert.equal(C.build({ n: 'חלב', why: 'store', q }, PM).ok, false, String(q));
    assert.equal('q' in C.build({ n: 'חלב', why: 'store', q: '' }, PM).d, false);
    assert.equal(C.build({ n: 'חלב', why: 'store', q: '2,5' }, PM).d.q, 2.5);
    assert.equal(C.build({ n: 'חלב', why: 'store', q: '100000' }, PM).d.q, 100000);
  });

  it('build: בלי ספקים = פריט כללי; עם ספקים – רשימה בלי כפילויות ובלי מזהים לא תקינים; gen מוחק ספקים', () => {
    const a = C.build({ n: 'חלב', why: 'store', sups: [] }, PM).d;
    assert.equal(a.gen, true); assert.deepEqual(J(a.sups), []);
    const b = C.build({ n: 'חלב', why: 'store', sups: [SUPS[0], SUPS[1], SUPS[0], { id: '../x', name: 'רע' }] }, PM).d;
    assert.equal(b.gen, false); assert.deepEqual(J(b.sups), ['s1', 's2']); assert.deepEqual(J(b.supN), ['תנובה', 'שטראוס']);
    const c = C.build({ n: 'חלב', why: 'store', gen: true, sups: [SUPS[0]] }, PM).d;
    assert.equal(c.gen, true); assert.deepEqual(J(c.sups), []);
    const many = Array.from({ length: 11 }, (_, i) => ({ id: 'q' + i, name: 'ספק ' + i }));
    assert.equal(C.build({ n: 'חלב', why: 'store', sups: many }, PM).ok, false);
  });

  it('build: nk מנורמל (ProdMatch.key), לקוח וקישור להזמנה', () => {
    const d = C.build({ n: '  חָלָב   תנובה ', why: 'both', cust: { nm: 'דני', ph: '050-123-4567', cid: 'c1' }, ord: { id: 'o1', no: 17 } }, PM).d;
    assert.equal(d.n, 'חָלָב תנובה'); assert.equal(d.nk, PM.key('חלב תנובה'));
    assert.deepEqual(J(d.cust), { nm: 'דני', ph: '0501234567', cid: 'c1' });
    assert.deepEqual(J(d.ord), { id: 'o1', no: 17 });
    assert.equal(C.build({ n: 'חלב', why: 'store', cust: { nm: 'דני', ph: '123' } }, PM).ok, false, 'טלפון לא תקין');
    assert.equal('cust' in C.build({ n: 'חלב', why: 'store', cust: { nm: ' ', ph: '' } }, PM).d, false, 'לקוח ריק = בלי לקוח');
  });

  it('forSup: פריט כללי מופיע אצל כל ספק עם all; פריט עם 2 ספקים אצל שניהם; פריט שהגיע/נמחק – לא', () => {
    const L = [it_('a', { sups: ['s1', 's2'] }), it_('g', { gen: true }), it_('b', { sups: ['s3'] }), it_('x', { sups: ['s1'], st: 'arr' }), it_('y', { gen: true, st: 'del' })];
    const s1 = C.forSup(L, 's1'), s2 = C.forSup(L, 's2'), s3 = C.forSup(L, 's3');
    assert.deepEqual(s1.map((r) => [r.it.id, r.all]), [['a', false], ['g', true]]);
    assert.deepEqual(s2.map((r) => [r.it.id, r.all]), [['a', false], ['g', true]]);
    assert.deepEqual(s3.map((r) => [r.it.id, r.all]), [['b', false], ['g', true]]);
    assert.deepEqual(C.forSup(L, 'none').map((r) => r.it.id), ['g']);
  });

  it('groups: ספקים עם פריטים + שורות "להזמין מספקים" לפי שם (מוכר / לא מוכר), כולל הכלליים בכל קבוצה', () => {
    const L = [it_('a', { sups: ['s1', 's2'] }), it_('g', { gen: true })];
    const so = [{ id: 'so1', n: 'קוטג', qty: 2, sup: ' תנובה ', st: 'open', ord: 'o1', no: 5 }, { id: 'so2', n: 'ברגים', qty: 10, sup: 'ספק חדש', st: 'ord', ord: 'o2', no: 6 }];
    const G = C.groups(L, SUPS, so, PM);
    const by = Object.fromEntries(G.map((g) => [g.name, g]));
    assert.deepEqual(Object.keys(by).sort(), ['ספק חדש', 'שטראוס', 'תנובה'].sort());
    assert.equal(by['תנובה'].id, 's1'); assert.equal(by['תנובה'].O.length, 1); assert.deepEqual(by['תנובה'].L.map((r) => r.it.id), ['a', 'g']);
    assert.equal(by['ספק חדש'].known, false); assert.equal(by['ספק חדש'].id, C.nameId('ספק חדש')); assert.deepEqual(by['ספק חדש'].L.map((r) => r.it.id), ['g']);
    assert.ok(/^[A-Za-z0-9_-]{1,80}$/.test(C.nameId('ספק חדש')));
    assert.equal(C.nameId('ספק חדש'), C.nameId('  ספק   חדש '));
  });

  it('מזהה ספק מהענן שאינו בתבנית מותרת (../ וכו׳) לא נהיה קבוצה ולא מוצע – לא נכנס לנתיב', () => {
    const L = [it_('a', { sups: ['../../cats/X', 's1', { a: 1 }], supN: ['רע', 'תנובה', 'x'] })];
    const G = C.groups(L, SUPS, [], PM);
    assert.deepEqual(J(G.map((g) => g.id)), ['s1']);
    assert.equal(C.forSup(L, '../../cats/X').length, 0);
    const r = C.suggest('מוצר a', { items: [it_('p', { nk: PM.key('מוצר a'), sups: ['../x', 's2'] })], sups: SUPS.concat([{ id: '../x', name: 'רע' }]) }, PM);
    assert.deepEqual(J(r.map((x) => x.id)), ['s2']);
  });

  it('suggest: ספק מחשבוניות קודמות (hsx), מבחירה קודמת ומהקטלוג; מוצר לא מוכר – אין הצעה', () => {
    const idx = C.xIndex([{ id: 's1', it: [PM.key('חלב תנובה 3% 1 ליטר'), PM.key('קוטג 5%')] }, { id: 's2', it: [PM.key('שוקו בשקית')] }], PM);
    const r1 = C.suggest('חלב 3%', { idx, sups: SUPS }, PM);
    assert.equal(r1[0].id, 's1'); assert.equal(r1[0].src, 'inv');
    assert.equal(C.suggest('מברג חשמלי', { idx, sups: SUPS }, PM).length, 0);
    const prev = [it_('p', { nk: PM.key('במבה'), sups: ['s3'], st: 'arr' })];
    const r2 = C.suggest('במבה', { idx, items: prev, sups: SUPS }, PM);
    assert.equal(r2[0].id, 's3'); assert.equal(r2[0].src, 'prev');
    const cidx = C.catIndex([{ name: 'יוגורט דנונה', sup: 'שטראוס' }], SUPS, PM);
    assert.equal(C.suggest('יוגורט', { cidx, sups: SUPS }, PM)[0].id, 's2', 'אינדקס קטלוג מוכן מראש');
    const r3 = C.suggest('יוגורט', { prods: [{ name: 'יוגורט דנונה', sup: 'שטראוס' }, { name: 'יוגורט', sup: 'ספק לא קיים' }], sups: SUPS }, PM);
    assert.deepEqual(J(r3.map((x) => [x.id, x.src])), [['s2', 'cat']]);
    assert.equal(C.suggest('ח', { idx, sups: SUPS }, PM).length, 0, 'פחות משתי אותיות');
  });

  it('waText / custText / intl', () => {
    const g = { name: 'תנובה', L: [{ it: { n: 'חלב', q: 3 }, all: false }, { it: { n: 'שקיות', cust: { nm: 'סוד', ph: '0501111111' } }, all: true }], O: [{ n: 'קוטג', qty: 2, cust: 'לקוח' }] };
    const t = C.waText(g, 'החנות');
    assert.match(t, /שלום תנובה/); assert.match(t, /• חלב – כמות 3/); assert.match(t, /• שקיות/); assert.match(t, /• קוטג – כמות 2/);
    assert.ok(!/סוד|0501111111|לקוח/.test(t), 'בלי פרטי לקוחות בהודעה לספק');
    assert.match(C.custText({ n: 'חלב', cust: { nm: 'דני' } }, ''), /שלום דני,\nהמוצר "חלב" שביקשת הגיע לחנות\./);
    assert.equal(C.intl('050-123-4567'), '972501234567'); assert.equal(C.intl('+972 50 1234567'), '972501234567');
    assert.equal(C.phOk('0501234567'), true); assert.equal(C.phOk('12345'), false);
  });

  it('hAdd: שומר רק 30 רשומות אחרונות', () => {
    let h = []; for (let i = 0; i < 35; i++) h = C.hAdd(h, { k: 'man', t: i });
    assert.equal(h.length, 30); assert.equal(h[0].t, 5); assert.equal(h[29].t, 34);
  });
});

// ---------- שלב 2: הורדה אוטומטית בקליטת חשבונית (matchInv / invEntry / unpartQ) ----------
describe('חוסרים – שלב 2: matchInv', () => {
  const T = 1000;
  const I = (id, n, o) => Object.assign({ id, n, nk: n, gen: false, sups: ['s1'], supN: ['תנובה'], why: 'store', st: 'open', t: T }, o);
  const INV = (lines, o) => Object.assign({ id: 'iRQ1', sup: 'תנובה', supId: 's1', inv: '5001', at: T + 1, lines }, o);
  const M = (items, inv) => J(C.matchInv(items, inv, PM)).map((r) => ({ id: r.id, k: r.k, got: r.got, q0: r.q0, q: r.q }));
  const L1 = [{ n: 'חלב תנובה 3% 1 ליטר', qty: 4 }];

  it('פריט בלי כמות של ספק החשבונית – יורד כולו (inv)', () => {
    assert.deepEqual(M([I('a', 'חלב 3%')], INV(L1)), [{ id: 'a', k: 'inv', got: 4, q0: undefined, q: undefined }]);
  });
  it('כמות חלקית: נדרשו 10, הגיעו 4 – נשאר 6 (part)', () => {
    assert.deepEqual(M([I('a', 'חלב 3%', { q: 10 })], INV(L1)), [{ id: 'a', k: 'part', got: 4, q0: 10, q: 6 }]);
  });
  it('כמות מלאה או יותר – יורד כולו; כמה שורות של אותו מוצר מצטברות', () => {
    assert.equal(M([I('a', 'חלב 3%', { q: 4 })], INV(L1))[0].k, 'inv');
    assert.equal(M([I('a', 'חלב 3%', { q: 3 })], INV(L1))[0].k, 'inv');
    const r = M([I('a', 'חלב 3%', { q: 10 })], INV([{ n: 'חלב 3% ליטר', qty: 4 }, { n: 'חלב 3% קרטון', qty: 5 }]));
    assert.deepEqual(r, [{ id: 'a', k: 'part', got: 9, q0: 10, q: 1 }]);
  });
  it('יש כמות נדרשת ואין כמות ידועה בשורה – לא יורד (עדיף לפספס)', () => {
    assert.deepEqual(M([I('a', 'חלב 3%', { q: 10 })], INV([{ n: 'חלב 3% ליטר', qty: 0 }])), []);
    assert.equal(M([I('a', 'חלב 3%')], INV([{ n: 'חלב 3% ליטר' }]))[0].k, 'inv'); // בלי כמות נדרשת – יורד
  });
  it('ספק אחר לא מוריד (supId)', () => {
    assert.deepEqual(M([I('a', 'חלב 3%')], INV(L1, { supId: 's2', sup: 'שטראוס' })), []);
  });
  it('חשבונית בלי supId – לפי שם הספק המנורמל; שם אחר לא מוריד', () => {
    assert.equal(M([I('a', 'חלב 3%')], INV(L1, { supId: undefined, sup: ' תנובה ' })).length, 1);
    assert.deepEqual(M([I('a', 'חלב 3%')], INV(L1, { supId: undefined, sup: 'שטראוס' })), []);
    assert.deepEqual(M([I('a', 'חלב 3%')], INV(L1, { supId: undefined, sup: '' })), []);
  });
  it('פריט כללי יורד מכל ספק (גם מספק לא מוכר)', () => {
    const g = I('g', 'שקיות גדולות', { gen: true, sups: [], supN: [] });
    const L = [{ n: 'שקיות גדולות 50 יח', qty: 3 }];
    assert.equal(M([g], INV(L, { supId: 's2', sup: 'שטראוס' }))[0].k, 'inv');
    assert.equal(M([g], INV(L, { supId: undefined, sup: 'ספק חדש' }))[0].k, 'inv');
  });
  it('פריט עם כמה ספקים – יורד מכל אחד מהם', () => {
    const x = I('a', 'חלב 3%', { sups: ['s1', 's2'], supN: ['תנובה', 'שטראוס'] });
    assert.equal(M([x], INV(L1, { supId: 's2' })).length, 1);
    assert.deepEqual(M([x], INV(L1, { supId: 's3' })), []);
  });
  it('שמות דומים אבל שונים – לא יורד', () => {
    const cases = [['חלב', 'חלבה'], ['חלב 3%', 'חלב 1% ליטר'], ['שמן זית', 'שמן קנולה'], ['קולה זירו', 'קולה 1.5 ליטר'], ['שוקו', 'שוקולד מריר'], ['במבה', 'ביסלי גריל']];
    for (const [n, l] of cases) assert.deepEqual(M([I('a', n)], INV([{ n: l, qty: 1 }])), [], n + ' / ' + l);
  });
  it('סבב בדיקה 1 – חמשת המקרים השגויים לא יורדים', () => {
    assert.deepEqual(M([I('a', 'חלב 3%')], INV([{ n: 'חלב 1% 3 ליטר', qty: 1 }])), [], '3% מול 3 ליטר');
    assert.deepEqual(M([I('g', 'סוכר', { gen: true, sups: [], supN: [] })], INV([{ n: 'מסטיק ללא סוכר', qty: 1 }], { supId: 's2', sup: 'שטראוס' })), [], 'סוכר / מסטיק ללא סוכר');
    assert.deepEqual(M([I('a', 'חלב'), I('b', 'שוקולד')], INV([{ n: 'שוקולד חלב', qty: 1 }])), [], 'שוקולד חלב – תיקו בין שני פריטים');
    assert.deepEqual(M([I('a', 'חלב')], INV([{ n: 'שוקולד חלב', qty: 1 }])), [], 'חלב / שוקולד חלב – המילה הראשונה אחרת');
    assert.deepEqual(M([I('a', 'חלב תנובה')], INV([{ n: 'חלבה תנובה', qty: 1 }])), [], 'חלב / חלבה');
    assert.deepEqual(M([I('a', 'יוגורט')], INV([{ n: 'משקה יוגורט תות', qty: 1 }])), [], 'יוגורט / משקה יוגורט');
  });
  it('מספרים לפי יחידה: 3% ל-3%, 1.5 ליטר ל-1.5 ליטר (גם "1.5 ל"), מספר בלי יחידה לכל יחידה חוץ מאחוז', () => {
    assert.equal(M([I('a', 'חלב 3%')], INV([{ n: 'חלב 3% 1 ליטר', qty: 1 }])).length, 1);
    assert.equal(M([I('a', 'קולה 1.5 ליטר')], INV([{ n: 'קולה 1.5 ל', qty: 1 }])).length, 1);
    assert.equal(M([I('a', 'קולה 1.5')], INV([{ n: 'קולה 1.5 ליטר', qty: 1 }])).length, 1);
    assert.deepEqual(M([I('a', 'קולה 1.5 ליטר')], INV([{ n: 'קולה 1.5 גרם', qty: 1 }])), []);
    assert.deepEqual(M([I('a', 'חלב 3')], INV([{ n: 'חלב 3%', qty: 1 }])), []);
  });
  it('זהים לגמרי (אותו מוצר פעמיים) – תיקו, לא יורד אף אחד', () => {
    assert.deepEqual(M([I('a', 'חלב 3%'), I('b', 'חלב 3%')], INV(L1)), []);
  });
  it('יחיד/רבים עם מילה זהה – יורד; בלי אף מילה זהה – לא', () => {
    assert.equal(M([I('a', 'שקיות גדולות')], INV([{ n: 'שקיות גדולה', qty: 1 }])).length, 1);
    assert.deepEqual(M([I('a', 'שקיות גדולות')], INV([{ n: 'שקית גדולה', qty: 1 }])), []);
  });
  it('הוחזר ידנית אחרי החשבונית (undo / unp / res) – החשבונית לא מורידה שוב (גם כשההיסטוריה נחתכה)', () => {
    assert.deepEqual(M([I('a', 'חלב 3%', { h: [{ k: 'undo', t: T + 2 }] })], INV(L1)), []);
    assert.equal(M([I('a', 'חלב 3%', { h: [{ k: 'undo', t: T }] })], INV(L1)).length, 1); // הוחזר לפני החשבונית
  });
  it('צורות כתיבה של אותו מוצר – יורד (גרש, ספרות צמודות, כתיב מלא)', () => {
    assert.equal(M([I('a', 'קוטג 5%')], INV([{ n: "קוטג' 5% 250 גרם", qty: 2 }])).length, 1);
    assert.equal(M([I('a', 'שקיות גדולות')], INV([{ n: 'שקיות גדולות 50יח', qty: 2 }])).length, 1);
  });
  it('שורה שמתאימה לשני פריטים – נזקפת רק לספציפי יותר', () => {
    const r = M([I('a', 'חלב'), I('b', 'חלב 3%')], INV(L1));
    assert.deepEqual(r.map((x) => x.id), ['b']);
  });
  it('אותה חשבונית פעמיים – פעם אחת (pinv בהיסטוריה), גם אחרי ביטול', () => {
    const x = I('a', 'חלב 3%', { q: 10, h: [{ k: 'part', t: 5, byN: 'm', u: 'm', pinv: 'iRQ1', inv: '5001', sup: 'תנובה', q0: 10, q: 6 }, { k: 'unp', t: 6, byN: 'm', u: 'm' }] });
    assert.deepEqual(M([x], INV(L1)), []);
    assert.equal(M([x], INV(L1, { id: 'iRQ2' })).length, 1); // חשבונית אחרת – כן
  });
  it('עיבוד חוזר: פריט שכבר ירד באותה חשבונית תופס את השורה – פריט כללי יותר לא יורד במקומו', () => {
    const hb = [{ k: 'inv', t: 5, byN: 'm', u: 'm', pinv: 'iRQ1', inv: '5001', sup: 'תנובה' }];
    assert.deepEqual(M([I('a', 'חלב'), I('b', 'חלב 3%', { st: 'arr', h: hb })], INV(L1)), []);
    assert.deepEqual(M([I('a', 'חלב'), I('b', 'חלב 3%', { st: 'open', h: hb.concat([{ k: 'undo' }]) })], INV(L1)), []); // אחרי "החזר"
    assert.deepEqual(M([I('a', 'חלב'), I('b', 'חלב 3%', { st: 'arr', h: hb })], INV(L1, { id: 'iRQ2' })).map((r) => r.id), ['a']); // חשבונית אחרת
  });
  it('רק פריטים פתוחים, שנוספו לפני החשבונית, עם מזהה תקין', () => {
    assert.deepEqual(M([I('a', 'חלב 3%', { st: 'arr' }), I('b', 'חלב 3%', { st: 'del' })], INV(L1)), []);
    assert.deepEqual(M([I('a', 'חלב 3%', { t: T + 5 })], INV(L1)), []);
    assert.deepEqual(M([I('a/../x', 'חלב 3%')], INV(L1)), []);
  });
  it('ln: שמות שורות החשבונית (לא קודי המספרים "3|%")', () => {
    const r = J(C.matchInv([I('a', 'חלב 3%', { q: 10 })], INV([{ n: 'חלב 3% ליטר', qty: 4 }, { n: 'חלב 3% קרטון', qty: 5 }]), PM));
    assert.deepEqual(r[0].ln, ['חלב 3% ליטר', 'חלב 3% קרטון']);
  });
  it('קלט פגום – רשימה ריקה, בלי חריגה', () => {
    assert.deepEqual(M([I('a', 'חלב 3%')], INV(L1, { id: 'bad/id' })), []);
    assert.deepEqual(M([I('a', 'חלב 3%')], INV(null)), []);
    assert.deepEqual(M(null, INV(L1)), []);
    assert.deepEqual(J(C.matchInv([I('a', 'חלב')], INV(L1), null)), []);
    assert.deepEqual(M([I('a', '3%')], INV([{ n: '3%', qty: 1 }])), []); // שם בלי מילה – לא מתאים
  });
  // 6.12.2026: התאמה בטוחה (sf) – קוד זהה, או שם זהה בדיוק עם ספק תואם / כללי
  const SF = (items, inv) => J(C.matchInv(items, inv, PM, { any: 1 })).map((r) => ({ id: r.id, k: r.k, sf: r.sf, so: r.so }));
  it('בטוח: ברקוד / קוד פריט / מזהה מוצר זהים – גם כשהשם בחשבונית שונה', () => {
    const it0 = (pr) => I('a', 'חלב 3%', { pr });
    assert.deepEqual(SF([it0({ bc: '7290000000017' })], INV([{ n: 'משהו אחר לגמרי', qty: 2, bc: '7290000000017' }])), [{ id: 'a', k: 'inv', sf: true, so: true }]);
    assert.deepEqual(SF([it0({ sku: 'ab-12' })], INV([{ n: 'שורה', qty: 2, sku: 'AB-12' }])), [{ id: 'a', k: 'inv', sf: true, so: true }]);
    assert.deepEqual(SF([it0({ id: 'P9' })], INV([{ n: 'שורה', qty: 2, pid: 'P9' }])), [{ id: 'a', k: 'inv', sf: true, so: true }]);
    assert.deepEqual(SF([it0({ bc: '111' })], INV([{ n: 'שורה', qty: 2, bc: '222' }])), [], 'ברקוד שונה ושם לא תואם – אין התאמה');
  });
  it('בטוח: שם זהה בדיוק + ספק החשבונית או פריט כללי; לא בטוח: שם כלול בשורה או ספק אחר', () => {
    assert.deepEqual(SF([I('a', 'חלב תנובה 3% 1 ליטר')], INV(L1)), [{ id: 'a', k: 'inv', sf: true, so: true }]);
    assert.deepEqual(SF([I('a', 'חלב תנובה 3% 1 ליטר', { gen: true, sups: [], supN: [] })], INV(L1)), [{ id: 'a', k: 'inv', sf: true, so: true }]);
    assert.deepEqual(SF([I('a', 'חלב 3%')], INV(L1)), [{ id: 'a', k: 'inv', sf: false, so: true }], 'שם בקירוב – לאישור');
    assert.deepEqual(SF([I('a', 'חלב תנובה 3% 1 ליטר', { sups: ['s2'], supN: ['טרה'] })], INV(L1)), [{ id: 'a', k: 'inv', sf: false, so: false }], 'ספק אחר – לאישור');
  });
  it('קוד של שני פריטים – לא יורד; build שומר pr מנורמל ו-picks מחזיר pr ממוצר המלאי', () => {
    assert.deepEqual(SF([I('a', 'חלב', { pr: { bc: '5' } }), I('b', 'גבינה', { pr: { bc: '5' } })], INV([{ n: 'שורה', qty: 1, bc: '5' }])), []);
    const b = C.build({ n: 'חלב', why: 'store', pr: { id: 'P1', bc: ' 72 ', sku: 'A B' } }, PM);
    assert.deepEqual(J(b.d.pr), { id: 'P1', bc: '72', sku: 'ab' });
    assert.equal(C.build({ n: 'חלב', why: 'store', pr: {} }, PM).d.pr, undefined);
  });
  it('invEntry: au – ירד אוטומטית', () => {
    assert.equal(J(C.invEntry({ k: 'inv' }, { id: 'iRQ1' }, 7, 'm', 'u1', true)).au, true);
    assert.equal('au' in J(C.invEntry({ k: 'inv' }, { id: 'iRQ1' }, 7, 'm', 'u1')), false);
  });
  it('invEntry: רשומת היסטוריה לפי החוזה', () => {
    const inv = INV(L1, { inv: 'x'.repeat(40), sup: 'תנובה' });
    assert.deepEqual(J(C.invEntry({ k: 'inv' }, inv, 7, 'm', 'u1')), { k: 'inv', t: 7, byN: 'm', u: 'u1', pinv: 'iRQ1', inv: 'x'.repeat(30), sup: 'תנובה' });
    assert.deepEqual(J(C.invEntry({ k: 'part', q0: 10, q: 6 }, inv, 7, 'm', 'u1')).q0, 10);
  });
  it('unpartQ: ביטול הגעה חלקית מחזיר בדיוק את הכמות הקודמת; לא אחרי שינוי', () => {
    const e = { k: 'part', t: 5, byN: 'm', u: 'm', pinv: 'iRQ1', inv: '1', sup: '', q0: 10, q: 6 };
    assert.equal(C.unpartQ({ st: 'open', q: 6, h: [e] }), 10);
    assert.equal(C.unpartQ({ st: 'open', q: 5, h: [e] }), null);
    assert.equal(C.unpartQ({ st: 'open', q: 6, h: [e, { k: 'unp' }] }), null);
    assert.equal(C.unpartQ({ st: 'arr', q: 6, h: [e] }), null);
  });
  it('picks: מוצרים מתאימים – המלאי קודם, אחריו חוסרים קודמים, בלי כפילות, עד 6', () => {
    const prod = PM.index([{ id: 'p1', name: 'קוטג 5%', sup: 'תנובה' }, { id: 'p2', name: 'קוטג 9%' }, { id: 'p3', name: 'חומוס אחלה' }]);
    const items = [it_('a', { n: 'קוטג 5%', sups: ['s1'], supN: ['תנובה'], t: 2 }), it_('b', { n: 'קוטג עיזים', sups: ['s2'], supN: ['שטראוס'], t: 1, st: 'arr' }),
      it_('c', { n: 'קוטג גדול', st: 'del' }), it_('d', { n: 'קוטג עיזים', sups: ['s3'], supN: ['אסם'], t: 5 }), it_('e', { n: 'שקיות', gen: true, sups: ['s1'] })];
    const prev = C.prevIndex(items, PM, '');
    const L = J(C.picks('קוטג', { prod, prev }, PM));
    assert.deepEqual(L.map((x) => [x.n, x.src]), [['קוטג 5%', 'prod'], ['קוטג 9%', 'prod'], ['קוטג עיזים', 'prev']]);
    assert.deepEqual(L[0].sups, [{ name: 'תנובה' }]); assert.deepEqual(L[1].sups, []);
    assert.deepEqual(L[2].sups, [{ id: 's3', name: 'אסם' }], 'החוסר החדש ביותר עם אותו שם');
    assert.ok(!L.some((x) => /גדול/.test(x.n)), 'נמחק – לא מוצע');
    const g = J(C.picks('שקיות', { prev }, PM)); assert.deepEqual(g, [], 'הצעה יחידה זהה לשם – אין רשימה');
    assert.deepEqual(J(C.picks('שקית', { prev }, PM)).map((x) => [x.n, x.sups.length]), [['שקיות', 0]], 'פריט כללי – בלי ספק');
    assert.deepEqual(J(C.picks('ק', { prod, prev }, PM)), [], 'פחות מ-2 תווים');
    assert.deepEqual(J(C.picks('מברג', { prod, prev }, PM)), []);
    assert.equal(C.prevIndex(items, PM, 'd') && J(C.picks('קוטג עיזים', { prev: C.prevIndex(items, PM, 'd') }, PM)).length, 0, 'בלי החוסר שבעריכה – רק b, זהה לשם');
    const many = PM.index(Array.from({ length: 20 }, (_, i) => ({ id: 'q' + i, name: 'חלב ' + i })));
    assert.equal(C.picks('חלב', { prod: many }, PM).length, 6);
  });
  it('picks: 2 מקומות שמורים לחוסרים קודמים; בלי חוסרים קודמים – המלאי ממלא; בלי כפילות', () => {
    const many = PM.index(Array.from({ length: 20 }, (_, i) => ({ id: 'q' + i, name: 'חלב ' + (i + 1) })));
    const hist = (names) => C.prevIndex(names.map((n, i) => it_('h' + i, { n, t: 10 - i })), PM, '');
    const L3 = J(C.picks('חלב', { prod: many, prev: hist(['חלב שקדים', 'חלב סויה', 'חלב עיזים']) }, PM));
    assert.equal(L3.length, 6);
    assert.deepEqual(L3.map((x) => x.src), ['prod', 'prod', 'prod', 'prod', 'prev', 'prev'], 'המלאי מלא, ובכל זאת 2 מקומות לחוסרים קודמים');
    const L1 = J(C.picks('חלב', { prod: many, prev: hist(['חלב שקדים']) }, PM));
    assert.deepEqual(L1.map((x) => x.src), ['prod', 'prod', 'prod', 'prod', 'prod', 'prev'], 'רק חוסר קודם אחד – המלאי ממלא את המקום הפנוי');
    const L0 = J(C.picks('חלב', { prod: many, prev: null }, PM));
    assert.deepEqual(L0.map((x) => x.src), Array(6).fill('prod'), 'אין חוסרים קודמים – 6 מהמלאי');
    const LD = J(C.picks('חלב', { prod: many, prev: hist(['חלב 1', 'חלב 2', 'חלב שקדים']) }, PM));
    assert.equal(new Set(LD.map((x) => x.k)).size, LD.length, 'בלי כפילויות');
    assert.ok(LD.length === 6 && LD.filter((x) => x.src === 'prev').length >= 1 && LD.some((x) => x.n === 'חלב שקדים'), 'חוסר קודם שכבר מוצע מהמלאי לא תופס מקום שמור');
    const few = PM.index([{ id: 'p1', name: 'חלב 1' }]);
    assert.deepEqual(J(C.picks('חלב', { prod: few, prev: hist(['חלב שקדים', 'חלב סויה', 'חלב עיזים', 'חלב אורז']) }, PM)).map((x) => x.src), ['prod', 'prev', 'prev', 'prev', 'prev'], 'מעט מלאי – חוסרים קודמים ממלאים');
  });
  it('split / waText: פריט שהוזמן (od) לא נשלח; ההפרדה שומרת על הסדר', () => {
    const L = [{ it: { n: 'חלב', q: 2 }, all: false }, { it: { n: 'קוטג', od: { sup: 'תנובה', t: 1 } }, all: false }, { it: { n: 'שקיות' }, all: true }, { it: { n: 'במבה', od: { sup: '' } }, all: true }];
    const s = C.split(L);
    assert.deepEqual(J(s.need.map((r) => r.it.n)), ['חלב', 'שקיות']); assert.deepEqual(J(s.done.map((r) => r.it.n)), ['קוטג', 'במבה']);
    assert.deepEqual(J(C.split(null)), { need: [], done: [] });
    assert.equal(C.split([null, {}, { it: { n: 'x', od: null } }]).need.length, 1, 'od ריק – עוד צריך להזמין');
    const t = C.waText({ name: 'תנובה', L, O: [] }, '');
    assert.match(t, /• חלב – כמות 2/); assert.match(t, /• שקיות/); assert.ok(!/קוטג|במבה/.test(t), t);
  });
});

describe('חוסרים – אישור מנהל (27.11.2026)', () => {
  it('orOf: בלי שינוי בשם/ספקים/כמות/מטרה – null (גם כשרק הלקוח השתנה)', () => {
    const old = it_('a', { n: 'ניילון נצמד', sups: ['s1'], supN: ['תנובה'], q: 2 });
    assert.equal(C.orOf(old, { n: 'ניילון נצמד', gen: false, sups: ['s1'], supN: ['תנובה'], why: 'store', q: 2, cust: { nm: 'x', ph: '' } }), null);
    assert.equal(C.orOf(old, { n: ' ניילון  נצמד ', gen: false, sups: ['s1'], supN: ['תנובה'], why: 'store', q: 2 }), null, 'רווחים בלבד');
  });
  it('orOf: שינוי שם – הערכים המקוריים בלבד, בלי q כשלא הייתה', () => {
    const old = it_('a', { n: 'ניילון נצמד', sups: ['s1'], supN: ['תנובה'] });
    assert.deepEqual(J(C.orOf(old, { n: 'ניילון נצמד 100 מטר', gen: false, sups: ['s1'], supN: ['תנובה'], why: 'store' })),
      { n: 'ניילון נצמד', supN: ['תנובה'], gen: false, why: 'store' });
  });
  it('orOf: ספקים / כללי / כמות / מטרה נחשבים שינוי; סדר ספקים לא', () => {
    const old = it_('a', { sups: ['s1', 's2'], supN: ['תנובה', 'שטראוס'], q: 3 });
    const d = (o) => Object.assign({ n: old.n, gen: false, sups: ['s2', 's1'], supN: ['שטראוס', 'תנובה'], why: 'store', q: 3 }, o);
    assert.equal(C.orOf(old, d({})), null);
    assert.equal(C.orOf(old, d({ sups: ['s1'], supN: ['תנובה'] })).q, 3);
    assert.ok(C.orOf(old, d({ gen: true, sups: [], supN: [] })));
    assert.ok(C.orOf(old, d({ q: undefined })));
    assert.ok(C.orOf(old, d({ why: 'order' })));
  });
  it('orDiff: רק מה שהשתנה, עם טקסט קריא', () => {
    const x = it_('a', { n: 'ניילון נצמד 100 מטר', sups: ['s1'], supN: ['תנובה'], q: 6, or: { n: 'ניילון נצמד', supN: [], gen: true, why: 'store' } });
    assert.deepEqual(J(C.orDiff(x)), [
      { k: 'n', l: 'שם', a: 'ניילון נצמד', b: 'ניילון נצמד 100 מטר' },
      { k: 'sup', l: 'ספקים', a: 'כללי', b: 'תנובה' },
      { k: 'q', l: 'כמות', a: '—', b: '6' }]);
    assert.deepEqual(J(C.orDiff(it_('b'))), []);
  });
  it('prevIndex: פריט שנדחה לא מוצע; ממתין כן', () => {
    const items = [it_('a', { n: 'קוטג עיזים', st: 'rej' }), it_('b', { n: 'חלב סויה', st: 'pend' })];
    assert.equal(J(C.picks('קוטג עיזים טרי', { prev: C.prevIndex(items, PM, '') }, PM)).length, 0);
    assert.equal(J(C.picks('קוטג עיזים טרי', { prev: C.prevIndex([it_('a', { n: 'קוטג עיזים' })], PM, '') }, PM)).length, 1, 'אותו פריט פתוח – מוצע');
    assert.equal(J(C.picks('חלב סויה טבעי', { prev: C.prevIndex(items, PM, '') }, PM))[0].n, 'חלב סויה');
  });
});

// 23.12.2026: דחיפות (ur), שם אצל ספק (sx) ואוסף ספקים (prod.alts)
describe('מעבר על המוצרים – דחיפות ואוסף ספקים', () => {
  const idOf = (n) => ({ 'תנובה': 's1', 'שטראוס': 's2' }[n] || C.nameId(n));
  it('bundle: ספק ראשי + אוסף, בלי כפילות; sx רק כשהשם שונה; מוצר בלי ספק – ריק', () => {
    const b = C.bundle({ name: 'קוטג', sup: 'תנובה', alts: [{ sup: 'שטראוס', n: 'קוטג׳ סקי', bc: '7291' }, { sup: 'תנובה' }, { sup: 'חדש' }, null] }, idOf);
    assert.deepEqual(J(b), { sups: [{ id: 's1', name: 'תנובה' }, { id: 's2', name: 'שטראוס' }, { id: C.nameId('חדש'), name: 'חדש' }], sx: { s2: 'קוטג׳ סקי (ברקוד 7291)' } });
    assert.deepEqual(J(C.bundle({ name: 'א' }, idOf)), { sups: [], sx: {} });
    assert.equal(C.bundle({ name: 'א', alts: [...Array(15)].map((_, i) => ({ sup: 'ס' + i })) }, idOf).sups.length, 10);
  });
  it('build: ur ו-sx נשמרים; sx רק לספקים שנבחרו; ur לא מוכר נזרק', () => {
    const r = C.build({ n: 'קוטג', why: 'store', sups: [{ id: 's1', name: 'תנובה' }], ur: 'week', sx: { s1: 'אחר', s9: 'זר' } }, PM);
    assert.equal(r.d.ur, 'week'); assert.deepEqual(J(r.d.sx), { s1: 'אחר' });
    const g = C.build({ n: 'קוטג', why: 'store', ur: 'x', sx: { s1: 'א' } }, PM).d; assert.ok(!('ur' in g) && !('sx' in g));
  });
  // [שם, קטגוריה, הפרדה] → הקבוצות לפי הסדר במסך
  const grp = (L) => { const M = C.groupAll(L.map((x, i) => { const [n, cat = 'c', sep = ''] = [].concat(x); return { id: 'i' + i, n, cat, sub: '', sep }; })); return L.map((x, i) => M.get('i' + i)); };
  const same = (...a) => { const g = grp(a); g.forEach((x, i) => assert.equal(x.f, g[0].f, a[i] + ' = ' + a[0])); };
  const diff = (...a) => assert.equal(new Set(grp(a).map((x) => x.f)).size, a.length, a.join(' ≠ '));
  it('groupAll: צבע, גודל, יחיד/רבים ומילת קישוט – אותו מוצר; מוצר אחר – לא', () => {
    same('צלחות אדום 20 יח׳', 'צלחת כחולה', 'צלחות צבעוניות', 'צלחות - גדול', 'סט צלחות יוקרתיות', 'צלחת BLACK 7"');
    same('כוס אדומה', 'כוסות כחולות', 'סט 12 כוסות ורוד בהיר', 'כוס יוקרתית'); same('מפה 140*180 בורדו', 'מפות לבנות'); same('מזלג כסוף', 'מזלגות זהב'); same('כפית', 'כפיות שקופות 50 יח\'');
    same('כוס קריסטל אדומה', 'כוסות קריסטל כחולות', 'כוס יוקרתית'); same('חולצה XL שחורה', 'חולצות מידה 38'); same('בלון מס׳ 5 כסף', 'בלונים מס 3 זהב'); same('קופסה', 'קופסאות', 'קופסאות לבנות');
    diff('כוס נייר', 'כוס זכוכית', 'כוס'); diff('מגב', 'מגבת'); diff('מסך', 'מסכה'); { const g = grp(['מגב', 'מגבת', 'מגבות']); assert.equal(g[1].f, g[2].f); assert.notEqual(g[0].f, g[1].f); } diff('שמנת מתוקה', 'שמנת חמוצה'); diff('כפות כסופות', 'כפיות כסופות'); diff('קרם ידיים', 'סבון ידיים'); diff('לבנה 5%', 'שמנת 5%'); diff('', '20');
  });
  it('groupAll: אותו שם ראשי קרוב גם כשהמוצר אחר, גם עם שגיאת כתיב; כל קטגוריה בנפרד', () => {
    const g = grp(['כוס נייר', 'כוסות זכוכית', 'צלחות', 'צלחות עמוקות', 'צללחות מרק']); assert.equal(g[0].h, g[1].h); assert.equal(g[2].h, g[4].h); assert.notEqual(g[0].h, g[2].h);
    const k = grp([['כוס אדומה', 'a'], ['כוס כחולה', 'b']]); assert.deepEqual([k[0].k, k[1].k], ['a', 'b']); assert.notEqual(k[0].f, k[1].f);
  });
  it('groupAll: בלי קטגוריה – ליד הדומה ביותר, גם בדמיון חלקי; שניים בלי קטגוריה – יחד', () => {
    let g = grp([['כוס אדומה', 'a'], ['כוסות ירוקות', '']]); assert.equal(g[1].k, 'a'); assert.equal(g[0].f, g[1].f);
    g = grp([['אגרטל קריסטל', 'a'], ['סבון', 'b'], ['קערת קריסטל', '']]); assert.equal(g[2].k, 'a'); assert.equal(g[2].h, g[0].h); assert.notEqual(g[2].f, g[0].f);
    g = grp([['פמוט קריסטל', ''], ['מגש קריסטל', ''], ['סבון', 'b'], ['ברגים', '']]); assert.equal(g[0].h, g[1].h); assert.equal(g[0].k, ''); assert.notEqual(g[3].h, g[0].h);
  });
  it('groupAll: הפרדה לא משנה קטגוריה ומקום ברשימה', () => {
    let g = grp([['כוס אדומה', 'a'], ['כוס כחולה', 'a'], ['כוסות ירוקות', '', 'z']]); assert.equal(g[2].k, 'a'); assert.equal(g[2].h, g[0].h); assert.notEqual(g[2].f, g[0].f);
    g = grp([['כוס אדומה', 'a'], ['כוס כחולה', 'a', 'z'], ['כוסות ירוקות', '', 'z']]); assert.equal(g[1].f, g[2].f); assert.notEqual(g[1].f, g[0].f);
    g = grp([['כוס קריסטל', 'a', 'z'], ['כוס יוקרתית', '']]); assert.equal(g[1].k, 'a'); assert.equal(g[1].h, g[0].h); assert.notEqual(g[1].f, g[0].f);
  });
  it('groupAll: הפרדה ידנית – יוצא מהקבוצה; אותו ערך = קבוצה משלו; 6,000 מוצרים מהר', () => {
    const g = grp(['כוס אדומה', 'כוס כחולה', ['כוס ירוקה', 'c', 'z1'], ['כוס לבנה', 'c', 'z1'], ['כוס שחורה', 'c', 'z2']]); assert.equal(g[0].f, g[1].f); assert.equal(g[2].f, g[3].f); assert.equal(new Set(g.map((x) => x.f)).size, 3);
    const A = ['כוס', 'צלחות', 'מפה', 'אגרטל', 'קערות', 'מגש'], B = [...'אבגדהוזחטיכלמנסעפצקרשת'], L = []; for (let i = 0; i < 6000; i++) L.push({ id: 'p' + i, n: A[i % 6] + ' ' + B[i % 22] + B[(i * 7) % 21] + B[(i * 3) % 19] + ' אדום ' + i, cat: i % 3 ? 'c' + (i % 9) : '', sub: '', sep: '' });
    const t = Date.now(); assert.equal(C.groupAll(L).size, 6000); const ms = Date.now() - t; assert.ok(ms < 3000, ms + 'ms'); console.log('groupAll 6000: ' + ms + 'ms');
  });
  it('צבעים (vr): נשמרים בלי כפילות, ומופיעים בהודעה לספק', () => {
    const d = C.build({ n: 'מפיות', why: 'store', ur: 'week', vr: ['אדום', 'אדום', ' כחול ', 5, ''] }, PM).d; assert.deepEqual(J(d.vr), ['אדום', 'כחול']);
    assert.equal(C.lineAt(d, 's1'), 'מפיות: אדום, כחול (לשבוע הקרוב, לא דחוף)');
  });
  it('הודעה לספק: כל ספק מקבל את השם שלו, והלא דחופים בסוף', () => {
    const L = [it_('a', { n: 'חלב', ur: 'week', sups: ['s1', 's2'], supN: ['תנובה', 'שטראוס'] }), it_('b', { n: 'קוטג', ur: 'shelf', q: 3, sups: ['s1', 's2'], supN: ['תנובה', 'שטראוס'], sx: { s2: 'סקי' } })];
    const t = (id) => C.waText({ id, name: '', L: C.forSup(L, id), O: [] }, '');
    assert.match(t('s1'), /• קוטג – כמות 3\n• חלב \(לשבוע הקרוב, לא דחוף\)/); assert.match(t('s2'), /• סקי – כמות 3\n/); assert.doesNotMatch(t('s2'), /קוטג/);
  });
});
