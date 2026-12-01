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
  function query(col, filters, lim) {
    return {
      where: (f, op, v) => query(col, filters.concat([[f, op, v]]), lim),
      select: () => query(col, filters, lim),
      limit: (n) => query(col, filters, n),
      get: async () => {
        reads.push(col);
        const docs = [...D.keys()].filter((k) => k.startsWith(col + '/') && k.split('/').length === col.split('/').length + 1).map(snap)
          .filter((s) => filters.every(([f, , v]) => s.get(f) === v)).slice(0, lim || 1e9);
        return { docs, size: docs.length };
      },
      doc: (id) => docRef(col + '/' + (id || 'auto' + Math.random().toString(16).slice(2))),
    };
  }
  return {
    D, reads,
    doc: docRef,
    collection: (c) => query(c, [], 0),
    getAll: async (...refs) => refs.map((r) => { reads.push(r.path); return snap(r.path); }),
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
    r = await PT.run('getProducts', {}, ctxOf({ feat: {} }));
    assert.equal(r.error, 'not-available'); assert.equal(db.reads.length, 0);
  });
  it('קטגוריה שלא קיימת – רשימת הקטגוריות הקיימות; תקרה של 200 מוצרים ל-getProducts', async () => {
    db = fakeDb(BASE);
    let r = await PT.run('getProducts', { category: 'ירקות', sources: ['catalog'] }, ctxOf());
    assert.equal(r.found, 0); assert.ok(r.categories.includes('שתייה')); assert.equal(r.categoryNotFound, 'ירקות');
    const big = Object.assign({}, BASE); for (let i = 0; i < 260; i++) big['prod/z' + i] = { name: 'מוצר ' + i, price: i, cat: 'c3' };
    db = fakeDb(big);
    r = await PT.run('getProducts', { sources: ['catalog'] }, ctxOf());
    assert.equal(r.shown, 200); assert.equal(r.truncated, true); assert.ok(r.found > 200);
  });
  it('הכלים מוצעים: getProducts – מנהל רגיל כן, הגבלת סניפים לא; קבצים – רק עם כלי המייל', () => {
    assert.ok(ST.toolsFor('app', {}).includes('getProducts'));
    assert.ok(!ST.toolsFor('app', { brLimited: true }).includes('getProducts'));
    assert.ok(!ST.toolsFor('app', { brLimited: true, mail: true }).some((n) => PT.NAMES.includes(n)));
    assert.ok(PT.FILE_TOOLS.every((n) => !ST.toolsFor('app', {}).includes(n)));
    assert.ok(PT.FILE_TOOLS.every((n) => ST.toolsFor('app', { mail: true }).includes(n)));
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
    assert.equal((await PT.run('makeShelfLabel', { product: 'רוגלך' }, ctxOf({ mailOn: false }))).error, 'not-available');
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
