'use strict';
// גיטי – רשימת מוצרים ופתק מחיר לדוגמה (1.12.2026): בדיקות יחידה ל-lib/sec-prod-tools.js, lib/shelf-pdf.js ולבדיקת הצרופה ב-proposeNewEmail.
// בלי אמולטור: Firestore מדומה בזיכרון (שרושם כל קריאה), ו-T.tdb / T.scope מוחלפים בזמן הבדיקה. חלק מ-test:multibiz:3.
process.env.FUNCTIONS_EMULATOR = 'true';
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const T = require('../functions/lib/tenant');
const PT = require('../functions/lib/sec-prod-tools');
const SP = require('../functions/lib/shelf-pdf');
const MT = require('../functions/lib/sec-mail-tools');
const ST = require('../functions/lib/sec-tools');
const G = require('../functions/lib/sec-google');

// ---------- Firestore מדומה: אוספים ומסמכים במפה, רישום כל נתיב שנקרא ----------
function fakeDb(data) {
  const D = new Map(Object.entries(data || {}));
  const reads = [];
  const snap = (p) => { const v = D.get(p); return { id: p.split('/').pop(), exists: v !== undefined, ref: { path: p }, data: () => (v === undefined ? undefined : Object.assign({}, v)), get: (k) => (v ? v[k] : undefined) }; };
  const docRef = (p) => ({ path: p, id: p.split('/').pop(), get: async () => { reads.push(p); return snap(p); }, set: async (v, o) => { D.set(p, o && o.merge ? Object.assign({}, D.get(p) || {}, v) : v); } });
  // orderBy / startAfter (סבב 2: קריאה בדפים) – לפי מזהה המסמך; pages = כמה דפים נקראו מכל אוסף
  function query(col, filters, lim, aft) {
    return {
      where: (f, op, v) => query(col, filters.concat([[f, op, v]]), lim, aft),
      select: () => query(col, filters, lim, aft),
      orderBy: () => query(col, filters, lim, aft),
      startAfter: (id) => query(col, filters, lim, id),
      limit: (n) => query(col, filters, n, aft),
      get: async () => {
        reads.push(col);
        const docs = [...D.keys()].filter((k) => k.startsWith(col + '/') && k.split('/').length === col.split('/').length + 1).sort().map(snap)
          .filter((s) => aft == null || s.id > aft)
          .filter((s) => filters.every(([f, op, v]) => (op === 'in' ? v.includes(s.get(f)) : s.get(f) === v))).slice(0, lim || 1e9);
        return { docs, size: docs.length };
      },
      doc: (id) => docRef(col + '/' + (id || 'auto' + Math.random().toString(16).slice(2))),
    };
  }
  return {
    D, reads,
    doc: docRef,
    collection: (c) => query(c, [], 0),
    getAll: async (...refs) => refs.filter((r) => r && typeof r.path === 'string').map((r) => { reads.push(r.path); return snap(r.path); }), // { fieldMask } בסוף – מתעלמים
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.path), set: (r, v, o) => { D.set(r.path, o && o.merge ? deepMerge(D.get(r.path) || {}, v) : v); } }),
  };
}
function deepMerge(a, b) { const o = Object.assign({}, a); for (const [k, v] of Object.entries(b)) o[k] = v && typeof v === 'object' && !Array.isArray(v) && !Buffer.isBuffer(v) && a[k] && typeof a[k] === 'object' ? deepMerge(a[k], v) : v; return o; }

const j = (o) => JSON.stringify(o);
const BASE = {
  'cat/c1': { name: 'מוצרי אפיה' }, 'cat/c2': { name: 'עוגות', parent: 'c1' }, 'cat/c3': { name: 'שתייה' },
  'prod/p1': { name: 'חלה מתוקה', price: 18.9, cat: 'c1', on: true, cost: 4 },
  'prod/p2': { name: 'עוגת שמרים', price: 39.9, cat: 'c1', sub: 'c2' },
  'prod/p3': { name: 'קולה', price: 8, cat: 'c3' },
  'prod/p4': { name: 'מוצר כבוי', price: 5, cat: 'c1', on: false },
  'bake/b1': { t: 'p', j: j({ n: 'רוגלך', sp: 30, L: [] }) },
  'bake/b2': { t: 'p', j: '{bad json' },
  'bake/b3': { t: 'p', j: j({ n: 'מוצר מוסתר', sp: 9, off: 1 }) },
  'bake/b4': { t: 'i', j: j({ n: 'קמח', p: 50 }) },
  'shelf/price': { data: j({ items: [{ id: 'x1', n: 'עוגת שמרים', d: '800 גרם', p: '39.90' }, null, { id: 'x2', n: 'בורקס גבינה', d: '', p: '12' }], next: 2, at: 1 }), at: 1 },
};
const FEAT = { orders: true, shelf: true, bake: true };
let db, saved;
const ctxOf = (o) => Object.assign({ now: Date.UTC(2026, 11, 1, 10), uid: 'u1', feat: FEAT, mailOn: true, attNew: [] }, o);
before(() => { saved = { tdb: T.tdb, scope: T.scope }; T.scope = () => ({ bizId: 'bz', prefix: 'b/bz/' }); T.tdb = () => db; });
after(() => { T.tdb = saved.tdb; T.scope = saved.scope; });

describe('getProducts – קריאה מכל המקורות', () => {
  it('קטגוריה "מוצרי אפייה": מוצרי הקטלוג בקטגוריה ובתת־הקטגוריה + כל מוצרי האפייה; בלי כבוי, בלי מוסתר, בלי עלות; j פגום לא מפיל', async () => {
    db = fakeDb(BASE);
    const r = await PT.run('getProducts', { category: 'מוצרי אפייה' }, ctxOf());
    const names = r.items.map((i) => i.name).sort();
    assert.deepEqual(names, ['חלה מתוקה', 'עוגת שמרים', 'רוגלך'].sort(), JSON.stringify(r.items));
    assert.equal(r.items.find((i) => i.name === 'עוגת שמרים').category, 'מוצרי אפיה / עוגות');
    assert.equal(r.items.find((i) => i.name === 'רוגלך').price, 30);
    assert.ok(!JSON.stringify(r).match(/"cost"|"profit"|"vat"/i), 'אין עלות, רווח או סימון מע"מ בפלט');
    assert.match(r.note, /אל תזכירי מע"מ/);
  });
  it('תת־קטגוריה בלבד ("עוגות"), מילה בשם, ומקור אחד', async () => {
    db = fakeDb(BASE);
    let r = await PT.run('getProducts', { category: 'עוגות', sources: ['catalog'] }, ctxOf());
    assert.deepEqual(r.items.map((i) => i.name), ['עוגת שמרים']);
    r = await PT.run('getProducts', { query: 'שמרים' }, ctxOf());
    assert.deepEqual(r.items.map((i) => [i.name, i.source]), [['עוגת שמרים', 'קטלוג המוצרים']], 'אותו שם ומחיר מהמדף – פעם אחת');
  });
  it('תוספת כבויה – המקור לא נקרא בכלל (גם לא legacy לאפייה); הכול כבוי – not-available', async () => {
    db = fakeDb(BASE);
    let r = await PT.run('getProducts', {}, ctxOf({ feat: { orders: true } }));
    assert.deepEqual(r.sourcesOff.sort(), ['מוצרי אפייה', 'פתקי מחיר למדף'].sort());
    assert.ok(!db.reads.some((p) => p === 'bake' || p.startsWith('shelf/')), db.reads.join(','));
    db = fakeDb(BASE); T.scope = () => ({ bizId: 'largpeami', prefix: '' });
    r = await PT.run('getProducts', {}, ctxOf());
    T.scope = () => ({ bizId: 'bz', prefix: 'b/bz/' });
    assert.ok(!db.reads.includes('bake'), 'legacy – אין קריאת bake');
    db = fakeDb(BASE);
    r = await PT.run('getProducts', {}, ctxOf({ feat: { showLbl: false } })); // סבב 2: מדבקות ידניות – בלי תוספת; כבוי רק כשהמסך מוסתר
    assert.equal(r.error, 'not-available'); assert.equal(db.reads.length, 0);
  });
  it('קטגוריה שלא קיימת – רשימת הקטגוריות הקיימות; למודל רק 20 מוצרים (1.12.2026), והספירה המלאה', async () => {
    db = fakeDb(BASE);
    let r = await PT.run('getProducts', { category: 'ירקות', sources: ['catalog'] }, ctxOf());
    assert.equal(r.found, 0); assert.ok(r.categories.includes('שתייה')); assert.equal(r.categoryNotFound, 'ירקות');
    const big = Object.assign({}, BASE); for (let i = 0; i < 260; i++) big['prod/z' + i] = { name: 'מוצר ' + i, price: i, cat: 'c3' };
    db = fakeDb(big);
    r = await PT.run('getProducts', { sources: ['catalog'] }, ctxOf());
    assert.equal(r.shown, 20); assert.equal(r.items.length, 20); assert.equal(r.truncated, true); assert.equal(r.found, 263); assert.equal(r.moreNames, undefined);
    assert.match(r.note, /makeProductList/);
  });
  it('הכלים מוצעים: getProducts – מנהל רגיל כן, הגבלת סניפים לא; קבצים – רק עם כלי המייל', () => {
    assert.ok(ST.toolsFor('app', {}).includes('getProducts'));
    assert.ok(!ST.toolsFor('app', { brLimited: true }).includes('getProducts'));
    assert.ok(!ST.toolsFor('app', { brLimited: true, mail: true }).some((n) => PT.NAMES.includes(n)));
    assert.ok(PT.FILE_TOOLS.every((n) => ST.toolsFor('app', {}).includes(n)), 'סבב 2: קבצים גם בלי כלי המייל');
    assert.ok(PT.FILE_TOOLS.every((n) => ST.toolsFor('app', { mail: true }).includes(n)));
    assert.ok(PT.FILE_TOOLS.every((n) => !ST.toolsFor('app', { brLimited: true }).includes(n)));
    for (const ch of ['wa', 'in']) assert.deepEqual(ST.toolsFor(ch, { mail: true }), []);
    assert.ok(ST.declsOf(ST.toolsFor('app', { mail: true })).every((d) => d.description && d.parameters));
    assert.ok(!('price' in PT.DECL.makeShelfLabel.parameters.properties), 'אין למודל פרמטר מחיר');
  });
  it('מספרים מהפלט מקבלים מקור ב-verify', async () => {
    db = fakeDb(BASE);
    const data = await PT.run('getProducts', { query: 'רוגלך' }, ctxOf());
    const v = ST.verify('הרוגלך עולה 30 ₪', [{ name: 'getProducts', data, src: ST.sourceOf('getProducts', {}, ctxOf(), 1) }], 'כמה עולה רוגלך?');
    assert.deepEqual(v.unverified, []); assert.equal(v.srcs[0].k, 'getProducts');
  });
});

describe('סבב 2: קטגוריה – כל הצאצאים, כספית, כל הקטלוג', () => {
  const CATS = {
    'cat/k1': { name: 'מוצרי אפייה' }, 'cat/k2': { name: 'גליליות', parent: 'k1' }, 'cat/k3': { name: 'עוגיות', parent: 'k2' }, 'cat/k4': { name: 'שתייה' },
    'cat/k5': { name: 'כלי אפייה' }, 'cat/kx': { name: 'מעגלי', parent: 'ky' }, 'cat/ky': { name: 'מעגלי 2', parent: 'kx' },
  };
  const F = { orders: true };
  it('תת־קטגוריה בכל עומק; מוצר שה-cat שלו הוא רק מזהה של צאצא (בלי sub); parent מעגלי לא תוקע', async () => {
    db = fakeDb(Object.assign({}, CATS, {
      'prod/a1': { name: 'לחמניה', price: 3, cat: 'k1' },
      'prod/a2': { name: 'גליליות וניל', price: 12, cat: 'k2' },
      'prod/a3': { name: 'עוגיות חמאה', price: 15, cat: 'k1', sub: 'k3' },
      'prod/a4': { name: 'מיץ', price: 6, cat: 'k4' },
      'prod/a5': { name: 'מוצר מעגלי', price: 1, cat: 'kx' },
    }));
    const r = await PT.run('getProducts', { category: 'מוצרי אפייה', sources: ['catalog'] }, ctxOf({ feat: F }));
    assert.deepEqual(r.items.map((i) => i.name).sort(), ['גליליות וניל', 'לחמניה', 'עוגיות חמאה'].sort(), JSON.stringify(r));
    assert.equal(r.items.find((i) => i.name === 'עוגיות חמאה').category, 'מוצרי אפייה / גליליות / עוגיות');
    assert.equal(r.items.find((i) => i.name === 'גליליות וניל').category, 'מוצרי אפייה / גליליות');
    assert.deepEqual(r.categoriesIncluded.map((x) => x.count).reduce((p, q) => p + q, 0), 3);
    assert.ok(r.categoriesIncluded.some((x) => x.name === 'מוצרי אפייה / גליליות' && x.count === 1));
    assert.match(r.note, /אילו קטגוריות נכללו/);
    const r2 = await PT.run('getProducts', { category: 'מעגלי', sources: ['catalog'] }, ctxOf({ feat: F }));
    assert.deepEqual(r2.items.map((i) => i.name), ['מוצר מעגלי']);
  });
  it('קטגוריה ממתינה בכספית (cxItem.ct pd / fb) שונה מהאפליקציה – נכלל ומסומן "(בכספית)"; cxItem בלי pid / ct פגום – מדלגים', async () => {
    db = fakeDb(Object.assign({}, CATS, {
      'prod/b1': { name: 'גליליות שוקולד', price: 14, cat: 'k4' },
      'prod/b2': { name: 'גליליות תות', price: 14 },
      'prod/b3': { name: 'קולה', price: 8, cat: 'k4' },
      'cxItem/100': { c: '100', pid: 'b1', ct: { fb: 'מוצרי אפייה›גליליות', ab: 'שתייה' } },
      'cxItem/101': { c: '101', pid: 'b2', ct: { fb: null, ab: null, pd: 'מוצרי אפיה' } },
      'cxItem/102': { c: '102', pid: 'b3', ct: { fb: 'שתייה', ab: 'שתייה' } },
      'cxItem/103': { c: '103', ct: { fb: 'מוצרי אפייה' } },
      'cxItem/104': { c: '104', pid: 'b3', ct: 'מוצרי אפייה' },
    }));
    const r = await PT.run('getProducts', { category: 'מוצרי אפייה', sources: ['catalog'] }, ctxOf({ feat: F }));
    assert.deepEqual(r.items.map((i) => i.name).sort(), ['גליליות שוקולד', 'גליליות תות'].sort(), JSON.stringify(r));
    assert.equal(r.items.find((i) => i.name === 'גליליות שוקולד').category, 'מוצרי אפייה / גליליות (בכספית)');
    assert.ok(!JSON.stringify(r).match(/"cost"/));
  });
  it('יותר מ-3000 מוצרים – כל מוצרי הקטגוריה נקראים (בדפים); found נכון; למודל רק 20', async () => {
    const big = Object.assign({}, CATS); for (let i = 0; i < 3450; i++) big['prod/z' + String(i).padStart(5, '0')] = { name: 'גלילית ' + i, price: 5, cat: i % 2 ? 'k2' : 'k4' };
    big['prod/zz-last'] = { name: 'גלילית אחרונה', price: 9, cat: 'k3' };
    db = fakeDb(big);
    const r = await PT.run('getProducts', { category: 'מוצרי אפייה', sources: ['catalog'] }, ctxOf({ feat: F }));
    assert.equal(r.found, 1726, 'כל המוצרים מהקטגוריה ומהצאצאים, גם אחרי 3000');
    assert.equal(r.items.length, PT.FULL_N); assert.equal(PT.FULL_N, 20); assert.equal(r.shown, 20); assert.equal(r.moreNames, undefined);
    assert.ok(db.reads.filter((x) => x === 'prod').length >= 2, 'קריאה בדפים');
    const L = await PT.run('makeProductList', { category: 'מוצרי אפייה', sources: ['catalog'] }, ctxOf({ feat: F }));
    assert.equal(L.found, 1726); assert.ok(L.categoriesIncluded.length >= 2);
  });
  it('כמה קטגוריות שונות מתאימות למילים – כולן נכללות, ונאמר במפורש', async () => {
    db = fakeDb(Object.assign({}, CATS, { 'prod/c1': { name: 'לחם', price: 8, cat: 'k1' }, 'prod/c2': { name: 'תבנית', price: 30, cat: 'k5' } }));
    const r = await PT.run('getProducts', { category: 'אפייה', sources: ['catalog'] }, ctxOf({ feat: F }));
    assert.deepEqual(r.items.map((i) => i.name).sort(), ['לחם', 'תבנית'].sort());
    assert.deepEqual(r.categoriesMatched.sort(), ['כלי אפייה', 'מוצרי אפייה'].sort());
    assert.match(r.note, /כמה קטגוריות התאימו/);
  });
});

describe('makeShelfLabel / makeProductList – קובץ מהנתונים בלבד', () => {
  it('מוצר שהמודל "המציא" – לא נוצר קובץ; כמה מתאימים – רשימת מועמדים בלי קובץ', async () => {
    db = fakeDb(BASE);
    const c = ctxOf();
    let r = await PT.run('makeShelfLabel', { product: 'מאפה שלא קיים בכלל' }, c);
    assert.equal(r.error, 'not-found');
    const two = Object.assign({}, BASE, { 'prod/p5': { name: 'חלה מתוקה גדולה', price: 25, cat: 'c1' } });
    db = fakeDb(two);
    r = await PT.run('makeShelfLabel', { product: 'חלה' }, c);
    assert.equal(r.error, 'ambiguous'); assert.equal(r.candidates.length, 2);
    assert.equal(c.attNew.length, 0);
    assert.ok(![...db.D.keys()].some((k) => k.startsWith('sec_att/')));
  });
  it('סבב בדיקה 1: שם זהה בכל המקורות קודם להתאמה חלקית ("חלה" במדף רק "חלה מתוקה", בקטלוג "חלה"); התאמה חלקית יחידה – שואלים, בלי קובץ', async () => {
    const D = Object.assign({}, BASE, { 'shelf/price': { data: j({ items: [{ id: 'x9', n: 'חלה מתוקה', d: '', p: '18.90' }], next: 1, at: 1 }), at: 1 }, 'prod/p1': { name: 'חלה', price: 15, cat: 'c1' } });
    db = fakeDb(D);
    let c = ctxOf();
    let r = await PT.run('makeShelfLabel', { product: 'חלה' }, c);
    assert.equal(r.product, 'חלה', JSON.stringify(r)); assert.equal(r.price, 15); assert.equal(r.source, 'קטלוג המוצרים');
    db = fakeDb(D); c = ctxOf();
    r = await PT.run('makeShelfLabel', { product: 'מתוקה' }, c);
    assert.equal(r.error, 'ambiguous'); assert.deepEqual(r.candidates.map((x) => x.name), ['חלה מתוקה']);
    assert.equal(c.attNew.length, 0);
  });
  it('סבב בדיקה 1: אותו שם בקטלוג ובמוצרי האפייה – שורה אחת, במחיר הקטלוג; מחיר מדף שאינו מספר נקי ("2 ב-10") – בלי מחיר', async () => {
    db = fakeDb(Object.assign({}, BASE, { 'bake/b5': { t: 'p', j: j({ n: 'חלה  מתוקה', sp: 16 }) }, 'shelf/imp': { data: j({ items: [{ n: 'במבה', p: '2 ב-10' }, { n: 'ביסלי', p: '₪7.90' }, { n: 'אפרופו', p: '3/20' }] }), at: 1 } }));
    let r = await PT.run('getProducts', { category: 'מוצרי אפייה' }, ctxOf());
    const ch = r.items.filter((i) => i.name.replace(/\s+/g, ' ') === 'חלה מתוקה');
    assert.equal(ch.length, 1, JSON.stringify(r.items)); assert.equal(ch[0].price, 18.9); assert.equal(ch[0].source, 'קטלוג המוצרים');
    r = await PT.run('getProducts', { sources: ['shelf'] }, ctxOf());
    const pr = Object.fromEntries(r.items.map((i) => [i.name, i.price]));
    assert.equal(pr['במבה'], null); assert.equal(pr['אפרופו'], null); assert.equal(pr['ביסלי'], 7.9);
  });
  it('סבב בדיקה 1: רשימה שנחתכה (500) – מסומן בתוצאה', async () => {
    const big = Object.assign({}, BASE); for (let i = 0; i < 520; i++) big['prod/z' + i] = { name: 'מוצר ' + i, price: i, cat: 'c3' };
    db = fakeDb(big);
    const r = await PT.run('makeProductList', { sources: ['catalog'] }, ctxOf());
    assert.equal(r.products, 500); assert.equal(r.truncated, true); assert.ok(r.found > 500); assert.match(r.note, /רק 500 מתוך/);
  });
  it('פתק: השם והמחיר מהנתונים (גם כשהמודל שולח מחיר אחר); נשמר ב-sec_att בתוך העסק עם by, תוקף 7 ימים ו-PDF', async () => {
    db = fakeDb(BASE);
    const c = ctxOf();
    const r = await PT.run('makeShelfLabel', { product: 'עוגת שמרים', price: 1 }, c);
    assert.ok(r.file && PT.ATT_RE.test(r.file.id), JSON.stringify(r));
    assert.equal(r.price, 39.9); assert.equal(r.source, 'פתקי מחיר למדף');
    const x = db.D.get('sec_att/' + r.file.id);
    assert.equal(x.by, 'u1'); assert.equal(x.exp - x.t, 7 * 864e5); assert.equal(x.mime, 'application/pdf');
    assert.deepEqual(x.src, { k: 'shelf', name: 'עוגת שמרים', price: 39.9 });
    assert.equal(x.data.subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual(c.attNew, [r.file.id]);
  });
  it('רשימה כ-PDF; מכסה: עד 3 קבצים בתור, עד 30 ביום למנהל; בלי כלי המייל – not-available', async () => {
    db = fakeDb(BASE);
    const c = ctxOf();
    const r = await PT.run('makeProductList', { category: 'מוצרי אפייה' }, c);
    assert.equal(r.products, 3); assert.ok(r.file.name.endsWith('.pdf'));
    await PT.run('makeShelfLabel', { product: 'רוגלך' }, c);
    await PT.run('makeShelfLabel', { product: 'קולה' }, c);
    assert.equal((await PT.run('makeShelfLabel', { product: 'בורקס גבינה' }, c)).error, 'too-many');
    db = fakeDb(Object.assign({}, BASE, { 'sec_cfg/mail_use': { att: { u1: { d: '2026-12-01', n: 30 } } } }));
    assert.equal((await PT.run('makeShelfLabel', { product: 'רוגלך' }, ctxOf())).error, 'limit');
    assert.equal((await PT.run('makeShelfLabel', { product: 'רוגלך' }, ctxOf({ brLimited: true }))).error, 'not-available');
    // סבב 2: בלי כלי המייל – הקובץ נוצר, נרשם ל-attFiles (כרטיס "הצגה"), וההערה לא מזכירה proposeNewEmail
    db = fakeDb(BASE);
    const c2 = ctxOf({ mailOn: false });
    const r2 = await PT.run('makeShelfLabel', { product: 'רוגלך' }, c2);
    assert.ok(r2.file, JSON.stringify(r2)); assert.deepEqual(c2.attFiles, [{ id: r2.file.id, fn: r2.file.name }]);
    assert.doesNotMatch(r2.note, /proposeNewEmail/); assert.match(r2.note, /הצגה/);
    assert.match((await PT.run('makeProductList', {}, ctxOf({ mailOn: true }))).note, /proposeNewEmail/);
  });
});

describe('shelf-pdf – קובצי PDF', () => {
  const pages = (buf) => (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
  it('פתק: %PDF-, קטן מ-200KB, עמוד אחד בגודל 98.5×27.5 מ"מ; שם ארוך, מחיר ריק ומחיר עשרוני לא נכשלים', async () => {
    for (const it of [{ n: 'עוגת שמרים', d: '800 גרם', p: 39.9 }, { n: 'א'.repeat(300) + ' ' + 'ב'.repeat(50), p: '' }, { n: 'לחם', p: '7.5' }, { n: '', p: null }]) {
      const b = await SP.slipPdf(it);
      assert.equal(b.subarray(0, 5).toString(), '%PDF-');
      assert.ok(b.length < 200 * 1024, String(b.length));
      assert.equal(pages(b), 1);
      const m = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(b.toString('latin1'));
      assert.ok(m && Math.abs(+m[1] - 98.5 * SP.MM) < 0.5 && Math.abs(+m[2] - 27.5 * SP.MM) < 0.5, m && m[0]);
    }
    assert.equal(SP.priceTxt(39.9), '39.90'); assert.equal(SP.priceTxt('12'), '12'); assert.equal(SP.priceTxt('abc'), '');
  });
  it('רשימה: כמה עמודים כשיש הרבה מוצרים, ועד 500 שורות', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => ({ name: 'מוצר ' + i, cat: 'קטגוריה', price: i + 0.5 }));
    const b = await SP.listPdf({ title: 'רשימת מוצרים', at: Date.now(), rows });
    assert.equal(b.subarray(0, 5).toString(), '%PDF-');
    assert.ok(pages(b) >= 3);
  });
});

describe('proposeNewEmail – צרופה רק ממזהה שנוצר בשיחה הזו', () => {
  const mk = (o) => Object.assign({ now: Date.now(), uid: 'u1', mailOn: true, userText: 'תשלחי מייל ל-dan@x.example עם הרשימה', cards: [], attNew: [], attSeen: new Set() }, o);
  const A1 = 'a' + '1'.repeat(20), A2 = 'a' + '2'.repeat(20);
  it('מזהה שלא נוצר בשיחה / של משתמש אחר / שפג תוקפו / לא בפורמט – att-unknown, ולא נוצר כרטיס', async () => {
    const now = Date.now();
    db = fakeDb({ ['sec_att/' + A1]: { by: 'u2', exp: now + 1e6, mime: 'application/pdf', fn: 'x.pdf' }, ['sec_att/' + A2]: { by: 'u1', exp: now - 1, mime: 'application/pdf', fn: 'y.pdf' } });
    const base = { to: 'dan@x.example', subject: 'רשימה', text: 'מצורפת הרשימה' };
    for (const [attach, c] of [[[A1], mk()], [['a' + '3'.repeat(20)], mk()], [[A1], mk({ attNew: [A1] })], [[A2], mk({ attSeen: new Set([A2]) })], [['https://evil.example/x.pdf'], mk()], [[A1, A1, A1, A1], mk({ attNew: [A1] })]]) {
      const r = await MT.run('proposeNewEmail', Object.assign({}, base, { attach }), c);
      assert.equal(r.error, 'att-unknown', JSON.stringify(attach) + ' ' + JSON.stringify(r));
      assert.equal(c.cards.length, 0);
    }
  });
  it('בלי att – ה-MIME זהה בייט־בבייט לפלט של היום', () => {
    const o = { to: 'dan@x.example', subj: 'שלום', text: 'היי' };
    assert.equal(G.mime(Object.assign({}, o, {})), G.mime(o));
    assert.equal(G.mime(Object.assign({}, o, { att: [] })), G.mime(o));
  });
});

describe('סבב 2: makeProductSticker – מדבקת מוצר עם הלוגו והכשרות, לפי תבנית העסק', () => {
  const fs = require('node:fs'), path = require('node:path');
  const ROOT = path.join(__dirname, '..', '..');
  const LP = require('../functions/lib/lbl-pdf');
  const PX = require('./pdf-text');
  const LOGO = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'app-source', 'www', 'lbl-def', 'lp-logo.png')).toString('base64');
  const STAMP = 'data:image/png;base64,' + fs.readFileSync(path.join(ROOT, 'app-source', 'www', 'lbl-def', 'edah-stamp.png')).toString('base64');
  const TPL = { v: 1, name: 'מדבקה גדולה', w: 60, h: 40, j: j({ grid: 12, brand: 'lay', els: [
    { id: 'n', t: 'name', x: 14, y: 14, w: 680, h: 70, fs: 60, min: 20 }, { id: 'p', t: 'price', x: 14, y: 90, w: 680, h: 120, fs: 110 },
    { id: 'k', t: 'pack', x: 14, y: 215, w: 300, h: 40, fs: 36 }, { id: 'u', t: 'unit', x: 320, y: 215, w: 380, h: 40, fs: 30 },
    { id: 'b', t: 'bc', x: 60, y: 270, w: 590, h: 110, dg: 24 }, { id: 't', t: 'text', txt: 'כשר לפסח', x: 14, y: 410, w: 680, h: 40, fs: 34 },
    { id: 'l', t: 'line', x: 14, y: 262, w: 680, h: 6 }, { id: 'r', t: 'rect', x: 2, y: 2, w: 704, h: 468 }, { id: 'x', t: 'box', txt: 'חדש', x: 560, y: 14, w: 140, h: 50 }] }) };
  const BIZ = Object.assign({}, BASE, {
    'prod/p1': { name: 'חלה מתוקה', price: 18.9, cat: 'c1', barcode: '7290000000011', pack: '500 גרם' },
    'lblt/t1': TPL, 'lbls/main': { def: 't1', sz: [] }, 'cfg/lbl': { logo: LOGO, stamp: STAMP, lay: 'top', on: true },
  });
  const box = (b) => { const m = /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(b.toString('latin1')); return m ? [+m[1], +m[2]] : null; };
  const MM = 72 / 25.4;
  it('הקבצים המשותפים זהים לאפליקציה: lib/lbl-tpl.js, הלוגו והחותמת; טבלת Code128 וברקודים כמו lbl-print.js', () => {
    assert.equal(fs.readFileSync(path.join(ROOT, 'firebase', 'functions', 'lib', 'lbl-tpl.js'), 'utf8'), fs.readFileSync(path.join(ROOT, 'app-source', 'www', 'lbl-tpl.js'), 'utf8'));
    for (const f of ['lp-logo.png', 'edah-stamp.png']) assert.ok(fs.readFileSync(path.join(ROOT, 'firebase', 'functions', 'assets', f)).equals(fs.readFileSync(path.join(ROOT, 'app-source', 'www', 'lbl-def', f))), f);
    const LPR = require(path.join(ROOT, 'app-source', 'www', 'lbl-print.js'));
    assert.deepEqual(LP.P128, LPR.P128);
    for (const c of ['7290000000011', '96385074', 'ABC-123', '12345', 'א']) assert.equal(LP.barsFor(c), LPR.barsFor(c).bars, c);
    assert.deepEqual(LP.unitPrice(18.9, '500 גרם'), LPR.unitPrice(18.9, '500 גרם'));
  });
  it('תבנית ברירת המחדל של העסק (60×40): PDF תקין, עמוד אחד בגודל התבנית, קטן, עם השם בעברית; השם, המחיר והברקוד מהנתונים; נשמר ב-sec_att', async () => {
    db = fakeDb(BIZ);
    const c = ctxOf();
    const r = await PT.run('makeProductSticker', { product: 'חלה מתוקה', price: 1 }, c);
    assert.ok(r.file && PT.ATT_RE.test(r.file.id), JSON.stringify(r));
    assert.equal(r.price, 18.9); assert.equal(r.template, 'מדבקה גדולה'); assert.equal(r.size, '60×40 מ"מ'); assert.equal(r.logo, true); assert.equal(r.stamp, true);
    const x = db.D.get('sec_att/' + r.file.id);
    assert.equal(x.k, 'sticker'); assert.equal(x.by, 'u1'); assert.deepEqual(x.src, { k: 'catalog', name: 'חלה מתוקה', price: 18.9, tpl: 'מדבקה גדולה' });
    const b = x.data;
    assert.equal(b.subarray(0, 5).toString(), '%PDF-'); assert.ok(b.length > 2000 && b.length < 300 * 1024, String(b.length));
    const { PDFDocument } = require('../functions/node_modules/pdf-lib');
    const d = await PDFDocument.load(b);
    assert.equal(d.getPageCount(), 1);
    const { width, height } = d.getPage(0).getSize();
    assert.ok(Math.abs(width - 60 * MM) < 0.5 && Math.abs(height - 40 * MM) < 0.5, width + 'x' + height);
    assert.equal((b.toString('latin1').match(/\/Subtype \/Image/g) || []).length >= 2, true, 'לוגו וחותמת');
    const t = PX.extract(b).join('\n');
    assert.match(t, /18\.9/); assert.match(t, /7290000000011/); assert.match(t, /חלה מתוקה|הקותמ הלח/); assert.match(t, /500/);
    assert.ok(!('price' in PT.DECL.makeProductSticker.parameters.properties), 'אין למודל פרמטר מחיר');
  });
  it('תבנית בשם; תבנית שלא קיימת – רשימת תבניות בלי קובץ; בלי lbls/main – תבנית 1 (50×25); לוגו כבוי – בלי תמונות ונאמר', async () => {
    db = fakeDb(BIZ);
    let r = await PT.run('makeProductSticker', { product: 'חלה מתוקה', template: 'מבצע' }, ctxOf());
    assert.equal(r.template, 'מבצע'); assert.equal(r.size, '50×25 מ"מ');
    db = fakeDb(BIZ);
    const c = ctxOf();
    r = await PT.run('makeProductSticker', { product: 'חלה מתוקה', template: 'תבנית שלא קיימת' }, c);
    assert.equal(r.error, 'template-not-found'); assert.ok(r.templates.includes('מדבקה גדולה') && r.templates.includes('ברקוד ומחיר')); assert.equal(c.attNew.length, 0);
    const B2 = Object.assign({}, BIZ, { 'cfg/lbl': { logo: LOGO, stamp: STAMP, on: false } }); delete B2['lbls/main'];
    db = fakeDb(B2);
    r = await PT.run('makeProductSticker', { product: 'רוגלך' }, ctxOf());
    assert.equal(r.template, 'ברקוד ומחיר'); assert.equal(r.logo, false); assert.match(r.note, /כבויים/);
    const b = db.D.get('sec_att/' + r.file.id).data;
    const m = box(b); assert.ok(Math.abs(m[0] - 50 * MM) < 0.5 && Math.abs(m[1] - 25 * MM) < 0.5);
    assert.ok(!/\/Subtype \/Image/.test(b.toString('latin1')));
  });
  it('העסק הרגיל (legacy) בלי לוגו בהגדרות – הלוגו וחותמת הבד"ץ מ-assets; עסק אחר – בלי; מוצר לא קיים / כמה מתאימים – בלי קובץ', async () => {
    const B3 = Object.assign({}, BIZ); delete B3['cfg/lbl'];
    db = fakeDb(B3); T.scope = () => ({ bizId: 'largpeami', prefix: '' });
    let r;
    try { r = await PT.run('makeProductSticker', { product: 'חלה מתוקה' }, ctxOf({ feat: { orders: true } })); } finally { T.scope = () => ({ bizId: 'bz', prefix: 'b/bz/' }); }
    assert.equal(r.logo, true, JSON.stringify(r)); assert.equal(r.stamp, true);
    db = fakeDb(B3);
    r = await PT.run('makeProductSticker', { product: 'חלה מתוקה' }, ctxOf());
    assert.equal(r.logo, false); assert.match(r.note, /לא הוגדרו/);
    db = fakeDb(BIZ);
    const c = ctxOf();
    assert.equal((await PT.run('makeProductSticker', { product: 'פיצה' }, c)).error, 'not-found');
    assert.equal((await PT.run('makeProductSticker', { product: 'עוגת' }, c)).error, 'ambiguous');
    assert.equal(c.attNew.length, 0);
    assert.equal((await PT.run('makeProductSticker', { product: 'רוגלך' }, ctxOf({ brLimited: true }))).error, 'not-available');
  });
  it('כל 5 התבניות המקוריות ושם ארוך / בלי מחיר / ברקוד לא תקין – PDF תקין', async () => {
    const LT = require('../functions/lib/lbl-tpl');
    for (let n = 1; n <= 5; n++) for (const it of [{ name: 'עוגת שמרים שוקולד גדולה במיוחד '.repeat(3), price: 39.9, code: '7290000000011', pack: '1 ק"ג' }, { name: 'לחם', price: null, code: 'שגוי' }]) {
      const b = await LP.stickerPdf({ T: LT.builtin(n), it, brand: { lay: n % 2 ? 'bot' : 'top', logo: LOGO, stamp: '' } });
      assert.equal(b.subarray(0, 5).toString(), '%PDF-');
      const m = box(b); assert.ok(Math.abs(m[0] - 50 * MM) < 0.5 && Math.abs(m[1] - 25 * MM) < 0.5);
    }
  });
  it('סבב בדיקה 1: אותו שם בקטלוג עם ברקוד / מחיר / אריזה שונים – ambiguous עם מועמדים, בלי קובץ (מדבקה ופתק); אותו שם ואותם נתונים – קובץ', async () => {
    const D = Object.assign({}, BIZ, { 'prod/p8': { name: 'חלה מתוקה', price: 24.9, cat: 'c1', barcode: '7290000000028', pack: '750 גרם' } });
    db = fakeDb(D);
    const c = ctxOf();
    for (const t of ['makeProductSticker', 'makeShelfLabel']) {
      const r = await PT.run(t, { product: 'חלה מתוקה' }, c);
      assert.equal(r.error, 'ambiguous', t + ' ' + JSON.stringify(r));
      assert.deepEqual(r.candidates.map((x) => [x.price, x.pack]).sort(), [[18.9, '500 גרם'], [24.9, '750 גרם']].sort());
      assert.match(r.note, /כמה מוצרים בשם הזה בדיוק/);
    }
    assert.equal(c.attNew.length, 0); assert.ok(![...db.D.keys()].some((k) => k.startsWith('sec_att/')));
    db = fakeDb(Object.assign({}, BIZ, { 'prod/p8': { name: 'חלה  מתוקה', price: 18.9, cat: 'c1', barcode: '7290000000011', pack: '500 גרם' } }));
    const r = await PT.run('makeProductSticker', { product: 'חלה מתוקה' }, ctxOf());
    assert.ok(r.file, JSON.stringify(r));
  });
  it('סבב בדיקה 1: קריאה אחת של הקטלוג לתור (getProducts ואחריו makeProductList); תקרת הקריאה – מסומן "חלקית"; לוגו ברירת המחדל גם ל-largpeami בתוך b/', async () => {
    db = fakeDb(BIZ);
    const c = ctxOf();
    await PT.run('getProducts', { category: 'מוצרי אפייה' }, c);
    const n0 = db.reads.filter((x) => x === 'prod').length;
    await PT.run('makeProductList', { category: 'מוצרי אפייה' }, c);
    assert.equal(db.reads.filter((x) => x === 'prod').length, n0, 'makeProductList לא קורא שוב: ' + db.reads.join(','));
    assert.ok(n0 >= 1 && n0 <= 2, 'cat in + sub in: ' + db.reads.join(','));
    const big = Object.assign({}, BASE); for (let i = 0; i < 30; i++) big['prod/q' + String(i).padStart(3, '0')] = { name: 'פריט ' + i, price: 1, cat: 'c3' };
    const R0 = Object.assign({}, PT.RD); Object.assign(PT.RD, { PAGE: 10, MAX: 20 });
    try {
      db = fakeDb(big);
      const r = await PT.run('getProducts', { sources: ['catalog'] }, ctxOf());
      assert.equal(r.partialRead, true); assert.equal(r.truncated, true); assert.match(r.note, /ייתכן שהרשימה חלקית/);
    } finally { Object.assign(PT.RD, R0); }
    const B3 = Object.assign({}, BIZ); delete B3['cfg/lbl'];
    db = fakeDb(B3); T.scope = () => ({ bizId: 'largpeami', prefix: 'b/largpeami/' });
    let r;
    try { r = await PT.run('makeProductSticker', { product: 'חלה מתוקה' }, ctxOf()); } finally { T.scope = () => ({ bizId: 'bz', prefix: 'b/bz/' }); }
    assert.equal(r.logo, true); assert.equal(r.stamp, true);
  });
  it('סבב 2: מוצרים שהוקלדו ידנית במסך המדבקות (lblp) – מקור "מדבקות (ידני)", בלי עלות; מדבקה עם הברקוד שלהם; אותו שם עם נתונים שונים מהקטלוג – ambiguous', async () => {
    const D = Object.assign({}, BIZ, { 'lblp/m1': { name: 'עוגיות שוקולד', price: 22, barcode: '7290000000035', pack: '300 גרם', at: 1, by: 'u1', cost: 9 }, 'lblp/m2': { name: '', price: 1 } });
    db = fakeDb(D);
    let r = await PT.run('getProducts', { query: 'עוגיות' }, ctxOf());
    assert.deepEqual(r.items.map((i) => [i.name, i.price, i.source]), [['עוגיות שוקולד', 22, 'מדבקות (ידני)']]);
    assert.ok(!JSON.stringify(r).match(/"cost"|7290000000035/), 'בלי עלות ובלי ברקוד בפלט למודל');
    db = fakeDb(D);
    r = await PT.run('makeProductSticker', { product: 'עוגיות שוקולד' }, ctxOf());
    assert.equal(r.source, 'מדבקות (ידני)'); assert.match(PX.extract(db.D.get('sec_att/' + r.file.id).data).join('\n'), /7290000000035/);
    db = fakeDb(Object.assign({}, D, { 'lblp/m3': { name: 'חלה מתוקה', price: 19.9, barcode: '7290000000011', pack: '500 גרם' } }));
    const c = ctxOf();
    r = await PT.run('makeProductSticker', { product: 'חלה מתוקה' }, c);
    assert.equal(r.error, 'ambiguous', JSON.stringify(r)); assert.equal(r.candidates.length, 2); assert.equal(c.attNew.length, 0);
    db = fakeDb(D);
    r = await PT.run('getProducts', {}, ctxOf({ feat: { orders: true, showLbl: false } }));
    assert.ok(!db.reads.includes('lblp'), 'מסך המדבקות מוסתר – lblp לא נקרא');
  });
  it('תיאורי הכלים: "מדבקה" → makeProductSticker, "פתק מחיר למדף" → makeShelfLabel; ההנחיה אומרת לשאול כשלא ברור', () => {
    assert.match(PT.DECL.makeProductSticker.description, /מדבקה/); assert.match(PT.DECL.makeProductSticker.description, /makeShelfLabel/);
    assert.match(PT.DECL.makeShelfLabel.description, /^פתק מחיר למדף \(לא מדבקה\)/);
    const sp = ST.systemPrompt({ name: 'גיטי', today: '2026-12-01', q: 'x', pol: {}, mail: true, prod: true });
    assert.match(sp, /makeProductSticker/); assert.match(sp, /לא ברור איזה מהשניים – שאלי/);
    assert.ok(ST.toolsFor('app', { mail: true }).includes('makeProductSticker')); assert.ok(ST.toolsFor('app', {}).includes('makeProductSticker')); assert.ok(!ST.toolsFor('app', { brLimited: true }).includes('makeProductSticker'));
    assert.doesNotMatch(ST.systemPrompt({ name: 'גיטי', today: '2026-12-01', q: 'x', pol: {}, mail: false, prod: true }), /proposeNewEmail/);
  });
});

// 1.12.2026 (תיקון זמן תגובה): קטגוריה – רק המוצרים שלה (where cat/sub in), ותוצאה זהה לקריאת כל הקטלוג
describe('getProducts מהיר: שאילתה לפי קטגוריה – אותה תוצאה כמו קריאת כל הקטלוג', () => {
  const CATS = {
    'cat/k1': { name: 'מוצרי אפייה' }, 'cat/k2': { name: 'גליליות', parent: 'k1' }, 'cat/k3': { name: 'עוגיות', parent: 'k2' }, 'cat/k4': { name: 'שתייה' },
  };
  const D = Object.assign({}, CATS, {
    'prod/a1': { name: 'לחמניה', price: 3, cat: 'k1' }, 'prod/a2': { name: 'גליליות וניל', price: 12, cat: 'k2' },
    'prod/a3': { name: 'עוגיות חמאה', price: 15, cat: 'k1', sub: 'k3' }, 'prod/a4': { name: 'מיץ', price: 6, cat: 'k4' },
    'prod/a5': { name: 'כבוי', price: 6, cat: 'k1', on: false }, 'prod/a6': { name: 'עוגיות תות', price: 7, cat: 'k4', sub: 'k3' },
    'prod/b1': { name: 'גליליות שוקולד', price: 14, cat: 'k4' }, 'prod/b2': { name: 'גליליות תות', price: 14 },
    'cxItem/100': { c: '100', pid: 'b1', ct: { fb: 'מוצרי אפייה›גליליות', ab: 'שתייה' } },
    'cxItem/101': { c: '101', pid: 'b2', ct: { fb: null, pd: 'מוצרי אפיה' } },
    'cxItem/102': { c: '102', pid: 'a2', ct: { fb: 'מוצרי אפייה' } }, 'cxItem/103': { c: '103', pid: 'nope', ct: { fb: 'מוצרי אפייה' } },
    'lblp/m1': { name: 'עוגיות ידניות', price: 22 }, 'lblp/m2': { name: 'מיץ ידני', price: 5 },
  });
  for (let i = 0; i < 40; i++) D['cat/q' + i] = { name: 'אפייה ' + i, parent: i ? 'q' + (i - 1) : 'k1' }; // יותר מ-30 צאצאים – כמה שאילתות
  for (let i = 0; i < 40; i++) D['prod/q' + String(i).padStart(2, '0')] = { name: 'פריט ' + i, price: i, cat: i % 2 ? 'q' + i : 'k4', sub: i % 2 ? undefined : 'q' + i };
  for (let i = 0; i < 200; i++) D['prod/zz' + i] = { name: 'אחר ' + i, price: 1, cat: 'k4' };
  const F = { orders: true };
  const run = async (a, by) => {
    const R0 = Object.assign({}, PT.RD); Object.assign(PT.RD, { PAGE: 7 }, by === undefined ? {} : { BY: by });
    try { db = fakeDb(D); const c = ctxOf({ feat: F }); const r = await PT.collect(db, c, a, 500); return { r, docs: c._prodDocs, reads: db.reads.slice() }; } finally { Object.assign(PT.RD, R0); }
  };
  for (const a of [{ category: 'מוצרי אפייה' }, { category: 'גליליות' }, { category: 'עוגיות' }, { category: 'אפייה', query: 'פריט' }, { category: 'שתייה', sources: ['catalog'] }, { category: 'ירקות' }]) {
    it('זהה: ' + JSON.stringify(a), async () => {
      const full = await run(a, -1), fast = await run(a);
      const pick = (x) => ({ items: x.items, count: x.count, byCat: x.byCat, hit: x.hit, catMiss: x.catMiss, cats: x.cats, partial: x.partial, raw: x.raw });
      assert.deepEqual(pick(fast.r), pick(full.r));
      if (!full.r.catMiss) assert.ok(fast.docs < full.docs, 'נקראו פחות מסמכים: ' + fast.docs + ' < ' + full.docs);
    });
  }
  it('מוצר בקטגוריה ממתינה בכספית (pd) ומוצר מהכספית – נכללים; cxItem למוצר שלא קיים – מדלגים; lblp לפי השם', async () => {
    const { r } = await run({ category: 'מוצרי אפייה' });
    const n = r.items.map((i) => i.name);
    assert.ok(n.includes('גליליות שוקולד') && n.includes('גליליות תות'), n.join(','));
    assert.equal(r.items.find((i) => i.name === 'גליליות תות').cat, 'מוצרי אפיה (בכספית)');
    assert.ok(!n.includes('כבוי') && !n.includes('אחר 1'));
    const m = await run({ category: 'עוגיות' });
    assert.ok(m.r.items.some((i) => i.name === 'עוגיות ידניות' && i.src === 'manual'));
  });
  it('קטלוג שכבר נקרא במלואו בתור (חיפוש מוצר למדבקה) – לא קוראים שוב לפי קטגוריה', async () => {
    db = fakeDb(D); const c = ctxOf({ feat: F });
    await PT.collect(db, c, { query: 'לחמניה', sources: ['catalog'] }, 50);
    const n0 = db.reads.filter((x) => x === 'prod').length;
    const r = await PT.collect(db, c, { category: 'מוצרי אפייה', sources: ['catalog'] }, 500);
    assert.equal(db.reads.filter((x) => x === 'prod').length, n0); assert.ok(r.count > 3);
  });
  it('תקרת הבטיחות בשאילתה לפי קטגוריה – מסומן partial', async () => {
    const R0 = Object.assign({}, PT.RD); Object.assign(PT.RD, { PAGE: 5, MAX: 50 }); // 44 קטגוריות נקראות במלואן; מוצרי הקטגוריה – מעל 50
    const D2 = Object.assign({}, D); for (let i = 0; i < 60; i++) D2['prod/k' + String(i).padStart(2, '0')] = { name: 'לחם ' + i, price: 1, cat: 'k1' };
    try { db = fakeDb(D2); const r = await PT.collect(db, ctxOf({ feat: F }), { category: 'אפייה' }, 500); assert.equal(r.partial, true, r.count + ' ' + db.reads.join(',')); } finally { Object.assign(PT.RD, R0); }
  });
});
