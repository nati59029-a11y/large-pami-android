'use strict';
// שלב 3.6: רשימה לעגלה (listToCart). חלק 1 – בדיקות יחידה בלי מסד (מפרש, הסרת פרטים אישיים, מגבלות, ספק,
// ומסד מדומה שסופר קריאות). חלק 2 – מול אמולטור הפונקציות.
// הנתונים: buildDemoDocs + buildTableSetDemoDocs (scripts/demo-data.js) – נתוני דמו בלבד.
// הרשימה של 10 השורות והתשובות הצפויות: fixtures/list-to-cart-10.json – נכתבה ונשמרה לפני המפרש (קומיט e259edc).

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const L = require('../functions/lib/listToCart');
const T = require('../functions/lib/tableSet');
const matrix = require('./permissions-matrix.json');
const { buildDemoDocs, buildTableSetDemoDocs } = require('../scripts/demo-data');
const FIX = require('./fixtures/list-to-cart-10.json');

const DEMO_DOCS = [...buildDemoDocs(), ...buildTableSetDemoDocs().docs];
const FORBIDDEN = new Set(matrix.stage1.orderFieldContract.forbiddenFields);
const HEBREW = /[א-ת]/;

function keysDeep(v, out, p) {
  if (Array.isArray(v)) v.forEach((x, i) => keysDeep(x, out, `${p}[${i}]`));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push({ key: k, at: `${p}.${k}` }); keysDeep(x, out, `${p}.${k}`); }
  return out;
}
function assertNoSecrets(result, label) {
  const keys = keysDeep(result, [], 'result');
  assert.ok(keys.length > 20, `${label}: התשובה ריקה – אין מה לסרוק`);
  const bad = keys.filter((k) => FORBIDDEN.has(k.key) || /cost|profit|margin|priority|score|wholesale/i.test(k.key));
  assert.deepEqual(bad, [], `${label}: שדות אסורים בתשובה`);
}
// השוואה לתשובות הצפויות. מחזיר { correct, details }
function grade(lines) {
  const details = FIX.lines.map((f, i) => {
    const l = lines[i]; const e = f.expect;
    let ok = l && l.status === e.status;
    if (ok && e.status === 'matched') {
      ok = l.choice && l.choice.productId === e.productId && l.choice.variantId === e.variantId && l.choice.packs === e.packs
        && (e.quantityGuessed === undefined || l.quantity.guessed === e.quantityGuessed);
    }
    if (ok && e.status === 'not_found') ok = l.choice === null && l.alternatives.length === 0;
    return { line: f.text, ok: !!ok, got: l && { status: l.status, reason: l.reason, productId: l.choice && l.choice.productId, variantId: l.choice && l.choice.variantId, packs: l.choice && l.choice.packs } };
  });
  return { correct: details.filter((d) => d.ok).length, details };
}

// מסד בזיכרון עם אותו ממשק (כמו ב-96). נספר כמו בחיוב של Firestore: כל מסמך שנקרא = קריאה, שאילתה ריקה = קריאה אחת.
function fakeDb(data) {
  const stats = { reads: 0 };
  const getPath = (o, f) => f.split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
  const snap = (p) => ({ id: p.split('/').pop(), ref: { path: p }, exists: data.has(p), data: () => data.get(p), get: (f) => getPath(data.get(p), f) });
  const doc = (p) => ({ path: p, get: async () => { stats.reads++; return snap(p); } });
  const keys = () => [...data.keys()];
  const query = (coll, filters, lim) => ({
    where: (f, op, v) => query(coll, [...filters, { f, op, v }], lim),
    limit: (n) => query(coll, filters, n),
    get: async () => {
      let docs = keys().filter((p) => p.startsWith(coll + '/') && !p.slice(coll.length + 1).includes('/')).sort();
      docs = docs.filter((p) => filters.every(({ f, op, v }) => {
        const x = getPath(data.get(p), f);
        return op === '==' ? x === v : op === 'array-contains-any' ? Array.isArray(x) && x.some((y) => v.includes(y)) : false;
      }));
      if (lim != null) docs = docs.slice(0, lim);
      stats.reads += Math.max(1, docs.length);
      return { empty: docs.length === 0, size: docs.length, docs: docs.map(snap) };
    },
  });
  return { stats, doc, collection: (c) => query(c, [], null), getAll: async (...refs) => { stats.reads += refs.length; return refs.map((r) => snap(r.path)); } };
}
const demoMap = () => new Map(DEMO_DOCS.map((d) => [d.path, d.data]));
const GUEST = { kind: 'guest', uid: null };
const SETTINGS = { defaultMarginPercent: 10, vatPct: 18, reserve: {}, servingTypes: [] };

// =============================================================================================
// חלק 1: בדיקות יחידה (בלי מסד)
// =============================================================================================
describe('3.6 – יחידה: המפרש', () => {
  it('הרשימה הקבועה נשמרה לפני המפרש: 10 שורות, ולכל אחת תשובה צפויה', () => {
    assert.equal(FIX.lines.length, 10);
    for (const l of FIX.lines) assert.ok(['matched', 'uncertain', 'not_found'].includes(l.expect.status), l.text);
  });
  it('מספרים במילים: שלושים, שלושים וחמש, שתים עשרה, מאה ועשרים, שלוש מאות', () => {
    const q = (t) => L.parseLine(t).qty;
    assert.equal(q('שלושים צלחות'), 30);
    assert.equal(q('שלושים וחמש כוסות'), 35);
    assert.equal(q('שתים עשרה מפות'), 12);
    assert.equal(q('מאה ועשרים כוסות'), 120);
    assert.equal(q('שלוש מאות מפיות'), 300);
    assert.equal(q('צלחות x30'), 30);
  });
  it('כמות, חבילות, אורחים, מידה, צבע ומחיר שנכתב בטקסט', () => {
    assert.deepEqual(pick(L.parseLine('30 צלחות זהב')), { qty: 30, unit: 'units', guests: null, color: 'זהב', tokens: ['צלחות'] });
    assert.deepEqual(pick(L.parseLine('3 חבילות כוסות שתייה')), { qty: 3, unit: 'packs', guests: null, color: null, tokens: ['כוסות', 'שתייה'] });
    assert.deepEqual(pick(L.parseLine('סכו"ם זהב ל-30 איש')), { qty: null, unit: null, guests: 30, color: 'זהב', tokens: ['סכומ'] });
    assert.deepEqual(pick(L.parseLine('100 מפיות 33×33')), { qty: 100, unit: 'units', guests: null, color: null, tokens: ['מפיות', '33×33'] });
    assert.deepEqual(pick(L.parseLine('20 צלחות 26 ס"מ')), { qty: 20, unit: 'units', guests: null, color: null, tokens: ['צלחות', '26'] });
    // מחיר שנכתב ברשימה – לא כמות ולא מילת חיפוש
    assert.deepEqual(pick(L.parseLine('30 צלחות זהב ב-5 ₪')), { qty: 30, unit: 'units', guests: null, color: 'זהב', tokens: ['צלחות'] });
    assert.deepEqual(L.parseLine('משהו יפה לשולחן').tokens, []);
    assert.equal(L.parseLine('כמה כוסות').vague, true);
  });
  it('פיצול: שורות, פסיקים ונקודה-פסיק; תבליטים ומספור מוסרים; 1,000 לא מתפצל', () => {
    assert.deepEqual(L.splitItems(['30 צלחות, 2 מפות; כוסות', '1,000 מפיות', '- 3 מגשים', '1. 5 קערות']), ['30 צלחות', '2 מפות', 'כוסות', '1,000 מפיות', '3 מגשים', '5 קערות']);
  });
  it('הגבלות קלט: 2,000 תווים עוברים, 2,001 נחסמים; 50 שורות עוברות, 51 נחסמות; גם 51 פריטים בפסיקים. ההודעות בעברית', () => {
    const at = (n) => 'א'.repeat(n);
    assert.equal(L.validateText({ text: at(2000) }).length, 1);
    assert.throws(() => L.validateText({ text: at(2001) }), (e) => e.code === 'invalid-argument' && e.details.reason === 'too-long' && HEBREW.test(e.message) && /2,000/.test(e.message));
    const lines = (n) => Array.from({ length: n }, (_, i) => `${i + 1} צלחות`).join('\n');
    assert.equal(L.validateText({ text: lines(50) }).length, 50);
    assert.throws(() => L.validateText({ text: lines(51) }), (e) => e.code === 'invalid-argument' && e.details.reason === 'too-many-lines' && HEBREW.test(e.message) && /50/.test(e.message));
    // שורות ריקות לא נספרות
    assert.equal(L.validateText({ text: lines(50) + '\n\n\n' }).length, 50);
    assert.throws(() => L.splitItems([Array.from({ length: 51 }, () => 'צלחות').join(', ')]), (e) => e.details.reason === 'too-many-lines');
    assert.throws(() => L.validateText({ text: '   ' }), (e) => e.details.reason === 'empty-list' && HEBREW.test(e.message));
    assert.throws(() => L.validateText({ text: 'צלחות', hack: 1 }), (e) => e.details.reason === 'unknown-field');
    // שדות מחיר מהדפדפן – מתעלמים מהם (לא נדחים ולא משמשים)
    assert.equal(L.validateText({ text: 'צלחות', price: 1, prices: [1], customerType: 'customer_wholesale' }).length, 1);
  });
  it('מילה ארוכה מאוד (2,000 אותיות) לא נשלחת לשאילתה במסד, והשורה "לא מצאנו"', () => {
    assert.deepEqual(L.parseLine('א'.repeat(2000)).tokens, []);
    assert.deepEqual(L.parseLine('צלחות ' + 'ב'.repeat(41)).tokens, ['צלחות']);
    // סבב 2: התקרה נבדקת על המילה המקורית – גרשיים וניקוד לא "נעלמים" בנרמול
    assert.deepEqual(L.parseLine('א' + '"'.repeat(1990) + 'ב').tokens, []);
    assert.deepEqual(L.parseLine('צלחות'.split('').join('ְ'.repeat(160))).tokens, []);
    assert.deepEqual(L.parseLine('סכו"ם זהב').tokens, ['סכומ']); // תנאי קיום: מילה רגילה עם גרשיים עדיין נמצאת
    // אף ערך שנשלח לשאילתה לא עובר 40 תווים או 160 בתים
    for (const w of ['א' + '"'.repeat(1990) + 'ב', 'צ'.repeat(100), 'צלחות'.split('').join('ְ'.repeat(160))]) {
      assert.ok(L.formsOf(w).every((f) => f.length <= 40 && Buffer.byteLength(f) <= L.MAX_WORD_BYTES), w.slice(0, 5));
    }
  });
  it('הסרת פרטים אישיים: טלפון (גם +972), מייל ורצף ספרות של כרטיס. מידות כמו 33×33 ו-120×220 נשארות', () => {
    const r = L.scrubPersonal('צלחות 054-9876543 list.pii.check@example.com +972 52-765-4321 4580 1111 2222 3337\n30 מפיות 33×33 מפה 120×220');
    assert.equal(r.removed, 3);
    assert.equal(/9876543|list\.pii|7654321|765-4321|1111|3337/.test(r.text), false, r.text);
    assert.match(r.text, /33×33/); assert.match(r.text, /120×220/);
    assert.equal(L.scrubPersonal('30 צלחות\n20 כוסות').removed, 0);
    // הסימון [הוסר] לא נחשב מילה של מוצר
    assert.deepEqual(L.parseLine(L.scrubPersonal('3 חבילות כוסות שתייה 054-9876543').text).tokens, ['כוסות', 'שתייה']);
  });
  it('ספק המפרש: rules ברירת מחדל; mock רק באמולטור או בפרויקט הבדיקה, ונחסם ב-largpeami; ערך אחר – "ספק לא מחובר"', () => {
    assert.deepEqual(L.parserState({}), { provider: 'rules' });
    assert.deepEqual(L.parserState({ LIST_PARSER_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-largpeami' }), { provider: 'mock' });
    assert.equal(L.parserState({ LIST_PARSER_PROVIDER: 'mock', GCLOUD_PROJECT: 'largpeami' }).error.reason, 'mock-not-allowed-here');
    assert.equal(L.parserState({ LIST_PARSER_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'largpeami' }).error.reason, 'mock-not-allowed-here');
    assert.equal(L.parserState({ LIST_PARSER_PROVIDER: 'mock', GCLOUD_PROJECT: 'other' }).error.reason, 'mock-not-allowed-here');
    assert.equal(L.parserState({ LIST_PARSER_PROVIDER: 'gemini', GCLOUD_PROJECT: 'demo-largpeami' }).error.message, 'ספק לא מחובר');
  });
  it('בקוד אין שום כתיבה ליומן (console) – הטקסט של הלקוח לא נכתב לשום יומן', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'functions', 'lib', 'listToCart.js'), 'utf8');
    assert.equal(/console\.|logger\.|audit_log/.test(src), false);
  });
});
function pick(p) { return { qty: p.qty, unit: p.unit, guests: p.guests, color: p.color, tokens: p.tokens }; }

describe('3.6 – יחידה: 10 השורות מול נתוני הדמו (מסד מדומה)', () => {
  it('לפחות 8 מתוך 10 נכונות; "לא מצאנו" בלי ניחוש; "לא בטוחים" מסומן', async () => {
    const db = fakeDb(demoMap());
    const r = await L.listToCartCore(db, GUEST, L.splitItems(FIX.lines.map((l) => l.text)), SETTINGS);
    const g = grade(r.lines);
    console.log(`# 10 השורות (מסד מדומה): ${g.correct}/10 נכונות. ${JSON.stringify(g.details.filter((d) => !d.ok))}`);
    assert.ok(g.correct >= 8, JSON.stringify(g.details, null, 1));
    for (const l of r.lines.filter((x) => x.status === 'not_found')) { assert.equal(l.choice, null); assert.deepEqual(l.alternatives, []); }
  });
  it('"30 צלחות זהב" בחבילות של 10 ← 3 חבילות, במחיר מהמסד', async () => {
    const data = demoMap();
    data.set('products/demo-p-001', Object.assign({}, data.get('products/demo-p-001'), { pricePrivate: 27.5 }));
    const r = await L.listToCartCore(fakeDb(data), GUEST, ['30 צלחות זהב ב-5 ₪'], SETTINGS);
    const c = r.lines[0].choice;
    assert.deepEqual([c.productId, c.variantId, c.unitsPerPack, c.units, c.packs, c.unitPrice, c.lineTotal], ['demo-p-001', 'v2', 10, 30, 3, 27.5, 82.5]);
  });
});

// מספר הקריאות המרבי: 50 שורות, כל אחת עם 3 מילים שונות, לכל מילה 10 מוצרים (שאילתה מלאה), לכל מוצר 10 צבעים, קונה סיטונאי
function worstData() {
  const d = new Map();
  for (let i = 0; i < 50; i++) {
    for (const w of ['a', 'b', 'c']) {
      for (let k = 0; k < 10; k++) {
        const id = `p${i}${w}${k}`;
        d.set('products/' + id, { name: `דמו – x${i}a x${i}b x${i}c`, keywords: [`x${i}${w}`], pricePrivate: 10, unitsPerPack: 10, active: true, soldOutAll: false, sortOrder: 1 });
        for (let v = 0; v < 10; v++) d.set(`products/${id}/product_variants/v${v}`, { colorName: 'אחר', colorHex: '#000000', soldOut: false });
      }
    }
  }
  return d;
}
describe('3.6 – יחידה: תקרת הקריאות מהמסד בבקשה אחת', () => {
  const W = L.worstCaseReads();
  it(`הערכת התקרה: עד ${W.total} קריאות בבקשה אחת (${W.perLine} לשורה × 50 + ${W.fixed} קבועות)`, () => {
    assert.ok(W.total <= 4500, JSON.stringify(W));
  });
  it('בתרחיש הגרוע: נספרו קריאות ≤ ההערכה, והתרחיש באמת קרוב אליה', async () => {
    const db = fakeDb(worstData());
    const items = Array.from({ length: 50 }, (_, i) => `x${i}a x${i}b x${i}c`);
    const r = await L.listToCartCore(db, { kind: 'wholesale', uid: 'w1', terms: { discountPercent: 0 } }, items, SETTINGS);
    assert.equal(r.lines.length, 50);
    assert.ok(r.lines.every((l) => l.status === 'matched' && l.alternatives.length === 2), JSON.stringify(r.lines[0]));
    console.log(`# listToCart – קריאות בתרחיש הגרוע (בלי ${W.fixed} הקבועות): ${db.stats.reads}; תקרה: ${W.core}`);
    assert.ok(db.stats.reads <= W.core, `${db.stats.reads} > ${W.core}`);
    assert.ok(db.stats.reads >= W.core - 50, 'התרחיש לא באמת הגרוע – הבדיקה לא מוכיחה כלום');
  });
});

// =============================================================================================
// חלק 2: מול האמולטור
// =============================================================================================
const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
const fnUrl = (name) => `http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data, extraHeaders) {
  const headers = Object.assign({ 'Content-Type': 'application/json' }, extraHeaders);
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, error: json && json.error, message: json && json.error && json.error.message, text };
}
const LIST10 = FIX.lines.map((l) => l.text).join('\n');

async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (let i = 0; i < DEMO_DOCS.length; i += 400) {
      const b = db.batch();
      for (const d of DEMO_DOCS.slice(i, i + 400)) b.set(db.doc(d.path), d.data);
      await b.commit();
    }
    const b = db.batch();
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 } }, { merge: true });
    b.set(db.doc('settings/public'), { quantity: { defaultMarginPercent: 10 } }, { merge: true });
    b.set(db.doc('customers/c_priv'), { type: 'customer_private', name: 'דמו – פרטי', email: 'c_priv@example.invalid', createdVia: 'checkout', active: true });
    await b.commit();
  });
}
async function setDoc(env, p, data) { await env.withSecurityRulesDisabled(async (c) => { await c.firestore().doc(p).set(data, { merge: true }); }); }
// === שלב 3.6ב – התחלה ===
const VL = require('../functions/lib/visitorLimit');
async function docOf(env, p) { let v = null; await env.withSecurityRulesDisabled(async (c) => { const x = await c.firestore().doc(p).get(); v = x.exists ? x.data() : null; }); return v; }
// התקרה הכללית היא לשעה עגולה – לא מתחילים בדיקה ב-30 השניות האחרונות של שעה
async function awayFromHourEdge() { const left = 3600000 - (Date.now() % 3600000); if (left < 30000) await new Promise((r) => setTimeout(r, left + 1000)); }
// === שלב 3.6ב – סוף ===
async function usageDocs(env) {
  let docs = [];
  await env.withSecurityRulesDisabled(async (c) => { docs = (await c.firestore().collection('ai_usage').get()).docs.map((d) => ({ id: d.id, ...d.data() })); });
  return docs;
}
// כל המסמכים בכל האוספים (גם תתי-אוספים), דרך ה-REST של האמולטור (owner)
async function dumpAll() {
  const base = `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${H.PROJECT_ID}/databases/(default)/documents`;
  const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  const out = [];
  const collIds = async (docPath) => {
    const r = await fetch(`${base}${docPath ? '/' + docPath : ''}:listCollectionIds`, { method: 'POST', headers, body: '{"pageSize":300}' });
    return ((await r.json()).collectionIds) || [];
  };
  const walk = async (docPath) => {
    for (const cid of await collIds(docPath)) {
      const cpath = docPath ? `${docPath}/${cid}` : cid;
      let tok = '';
      do {
        const j = await (await fetch(`${base}/${cpath}?pageSize=300&showMissing=true${tok ? '&pageToken=' + tok : ''}`, { headers })).json();
        for (const d of j.documents || []) {
          const p = d.name.split('/documents/')[1];
          out.push({ path: p.startsWith(H.PREFIX) ? p.slice(H.PREFIX.length) : p, json: JSON.stringify(d.fields || {}) }); // א3: נתיב יחסי לעסק
          await walk(p);
        }
        tok = j.nextPageToken || '';
      } while (tok);
    }
  };
  await walk('');
  return out;
}

describe('3.6 – אמולטור: listToCart', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env;
  before(async () => { env = await H.getEnv(); });
  beforeEach(async () => { await seed(env); });

  it('הרשימה הקבועה של 10 שורות: לפחות 8 התאמות נכונות מול התשובות הצפויות, וגם לגולש וגם ללקוח פרטי', async () => {
    for (const uid of [null, 'c_priv']) {
      const r = await call('listToCart', uid, { text: LIST10 });
      assert.equal(r.status, 'OK', r.text);
      assert.equal(r.result.provider, 'rules');
      assert.equal(r.result.lines.length, 10);
      const g = grade(r.result.lines);
      console.log(`# 10 השורות (אמולטור, ${uid || 'גולש'}): ${g.correct}/10 נכונות. ${JSON.stringify(g.details.filter((d) => !d.ok))}`);
      assert.ok(g.correct >= 8, JSON.stringify(g.details, null, 1));
      // "לא מצאנו" – בלי מוצר ובלי חלופות; "לא בטוחים" – עם הסיבה
      const nf = r.result.lines.find((l) => l.text === 'משהו יפה לשולחן');
      assert.deepEqual([nf.status, nf.choice, nf.alternatives], ['not_found', null, []]);
      const un = r.result.lines.find((l) => l.text === 'מפיות שחורות');
      assert.deepEqual([un.status, un.reason], ['uncertain', 'color-unavailable']);
      // "שנה": לשורה עם כמה מוצרים מתאימים יש 2 חלופות, עם מחיר מהשרת
      const plates = r.result.lines[0];
      assert.equal(plates.alternatives.length, 2);
      assert.ok(plates.alternatives.every((a) => a.packs === 3 && typeof a.unitPrice === 'number'));
    }
  });

  it('"30 צלחות זהב" בחבילות של 10 ← 3 חבילות. המחיר מהמסד: אחרי שינוי במסד הוא משתנה, ומחיר בקלט או בטקסט – מתעלמים ממנו', async () => {
    const r1 = await call('listToCart', null, { text: '30 צלחות זהב' });
    assert.equal(r1.status, 'OK', r1.text);
    const c1 = r1.result.lines[0].choice;
    assert.deepEqual([c1.productId, c1.variantId, c1.unitsPerPack, c1.packs, c1.unitPrice, c1.lineTotal], ['demo-p-001', 'v2', 10, 3, 24.9, 74.7]);
    await setDoc(env, 'products/demo-p-001', { pricePrivate: 27.5 });
    const r2 = await call('listToCart', null, { text: '30 צלחות זהב ב-5 ₪', price: 1, unitPrice: 1, prices: { 'demo-p-001': 1 }, total: 1 });
    assert.equal(r2.status, 'OK', r2.text);
    const c2 = r2.result.lines[0].choice;
    assert.deepEqual([c2.productId, c2.packs, c2.unitPrice, c2.lineTotal], ['demo-p-001', 3, 27.5, 82.5]);
  });

  it('ההודעה ה-6 בשעה נחסמת, בעברית. תנאי קיום: 5 הראשונות מצליחות. מבקר אחר לא מושפע. קלט שגוי לא נספר', async () => {
    for (let i = 1; i <= 5; i++) assert.equal((await call('listToCart', 'c_priv', { text: `${i} צלחות` })).status, 'OK', String(i));
    const sixth = await call('listToCart', 'c_priv', { text: '6 צלחות' });
    assert.equal(sixth.status, 'RESOURCE_EXHAUSTED', sixth.text);
    assert.ok(HEBREW.test(sixth.message) && /5 רשימות בשעה/.test(sixth.message), sixth.message);
    assert.equal(sixth.error.details.reason, 'rate-limited-hour');
    // מבקר אחר (גולש) – מונה נפרד
    assert.equal((await call('listToCart', null, { text: 'צלחות' })).status, 'OK');
    // 2,001 תווים ו-51 שורות נחסמים בעברית – ולא נספרים (לא נוצר מונה חדש, והמונה של הגולש לא עלה)
    const before = await usageDocs(env);
    const long = await call('listToCart', 'u_emp', { text: 'א'.repeat(2001) });
    assert.equal(long.status, 'INVALID_ARGUMENT'); assert.ok(HEBREW.test(long.message) && /2,000 תווים/.test(long.message), long.message);
    const many = await call('listToCart', 'u_emp', { text: Array.from({ length: 51 }, () => 'צלחות').join('\n') });
    assert.equal(many.status, 'INVALID_ARGUMENT'); assert.ok(HEBREW.test(many.message) && /50 שורות/.test(many.message), many.message);
    const okAt = await call('listToCart', 'u_emp', { text: 'א'.repeat(2000) });
    assert.equal(okAt.status, 'OK', okAt.text); // 2,000 בדיוק – מותר (תנאי קיום לחסימה של 2,001)
    const after = await usageDocs(env);
    assert.equal(after.length, before.length + 2); // רק הבקשה התקינה של u_emp יצרה מונה (שעה + יום)
    // במונים אין טקסט, כתובת IP או uid גלויים
    assert.equal(/127\.0\.0\.1|::1|c_priv|u_emp|צלחות/.test(JSON.stringify(after)), false, JSON.stringify(after));
    assert.deepEqual(after.filter((d) => /^rate_list_to_cart_h_/.test(d.id)).map((d) => d.count).sort(), [1, 1, 5]);
  });

  it('מגבלה יומית: הבקשה ה-11 ביום נחסמת בעברית (גם כשהמגבלה לשעה לא הגיעה). ההגדרות של המנהל קובעות', async () => {
    await setDoc(env, 'settings/manager', { limits: { listToCartPerHour: 100, listToCartPerDay: 10 } });
    const ids = L.rateIds({ auth: { uid: 'c_priv' } });
    await setDoc(env, 'ai_usage/' + ids.day, { kind: 'list_to_cart_day', windowStart: Date.now() - 3600 * 1000, count: 9 });
    assert.equal((await call('listToCart', 'c_priv', { text: 'צלחות' })).status, 'OK'); // העשירית
    const r = await call('listToCart', 'c_priv', { text: 'צלחות' });
    assert.equal(r.status, 'RESOURCE_EXHAUSTED', r.text);
    assert.ok(/10 רשימות ביום/.test(r.message), r.message);
    // אחרי יום – מתחיל מחדש
    await setDoc(env, 'ai_usage/' + ids.day, { windowStart: Date.now() - 25 * 3600 * 1000 });
    assert.equal((await call('listToCart', 'c_priv', { text: 'צלחות' })).status, 'OK');
  });

  // ממצא (30.10, סבב 1): באמולטור, וכנראה גם בענן (functions-framework מפעיל trust proxy – לא מאומת בענן), rawRequest.ip נלקח
  // מהכותרת X-Forwarded-For שהדפדפן שולח. הזיהוי לפי rawRequest.ip בלבד הוא החלטת המתאם (5.1), ולכן הבדיקה מסומנת todo:
  // היא רצה ומדווחת, אבל לא מכשילה את ההרצה, עד החלטה. ראו "דורש החלטה" בדוח 3.6. (3.6ב: הוחלפה בבדיקה של התקרה הכללית, שעוברת – למטה)
  // סבב 2: קלט זדוני – מילה אחת מרופדת בגרשיים או בניקוד. לפני התיקון: HTTP 500, INTERNAL באנגלית
  it('מילה מרופדת ב-1,990 גרשיים: OK, והשורה "לא מצאנו" (לא שגיאת שרת)', async () => {
    const r = await call('listToCart', null, { text: 'א' + '"'.repeat(1990) + 'ב' });
    assert.equal(r.status, 'OK', r.text.slice(0, 300));
    assert.deepEqual([r.result.lines.length, r.result.lines[0].status, r.result.lines[0].choice], [1, 'not_found', null]);
  });
  it('"צלחות" עם 800 סימני ניקוד (יותר מ-1,500 בתים): OK, והשורה "לא מצאנו". תנאי קיום: "צלחות" רגיל נמצא', async () => {
    const word = 'צלחות'.split('').join('ְ'.repeat(200));
    assert.ok(Buffer.byteLength(word) > 1500 && word.length < 2000);
    const r = await call('listToCart', null, { text: word });
    assert.equal(r.status, 'OK', r.text.slice(0, 300));
    assert.deepEqual([r.result.lines[0].status, r.result.lines[0].choice], ['not_found', null]);
    const plain = await call('listToCart', null, { text: 'צלחות' });
    assert.equal(plain.result.lines[0].status, 'matched');
  });

  // === שלב 3.6ב – התחלה === (היה todo בשלב 3.6). ה-IP ניתן לזיוף (trust proxy), ולכן המגבלה לכל מבקר לא עוצרת תוקף.
  // מה שעוצר הוא התקרה הכללית לאתר (limits.listToCartSitePerHour), שלא תלויה ב-IP או ב-uid.
  it('3.6ב: X-Forwarded-For מזויף – 6 בקשות מ-6 "כתובות" שונות: התקרה הכללית (5 בשעה בבדיקה) עוצרת את השישית. תנאי קיום: כל כתובת קיבלה מונה משלה (הזיוף עובד), והחמש הראשונות הצליחו', async () => {
    await awayFromHourEdge();
    await setDoc(env, 'settings/manager', { limits: { listToCartSitePerHour: 5 } });
    for (let i = 1; i <= 5; i++) assert.equal((await call('listToCart', null, { text: 'צלחות' }, { 'X-Forwarded-For': `10.0.0.${i}` })).status, 'OK', String(i));
    const visitors = (await usageDocs(env)).filter((d) => /^rate_list_to_cart_h_/.test(d.id));
    assert.deepEqual(visitors.map((d) => d.count), [1, 1, 1, 1, 1], 'תנאי קיום: 5 מבקרים שונים – כל אחד עם מונה 1');
    const sixth = await call('listToCart', null, { text: 'צלחות' }, { 'X-Forwarded-For': '10.0.0.6' });
    assert.equal(sixth.status, 'RESOURCE_EXHAUSTED', sixth.text);
    assert.equal(sixth.error.details.reason, 'site-rate-limited');
    assert.ok(HEBREW.test(sixth.message) && /בעוד \d+ דקות/.test(sixth.message), sixth.message);
    // גם משתמש מחובר נעצר (התקרה לא תלויה ב-uid), והבקשה החסומה לא נספרה אצל המבקר החדש
    assert.equal((await call('listToCart', 'c_priv', { text: 'צלחות' })).error.details.reason, 'site-rate-limited');
    assert.equal((await usageDocs(env)).filter((d) => /^rate_list_to_cart_h_/.test(d.id)).length, 5);
    const site = await docOf(env, 'notifications/sys_sitecap_list_to_cart');
    assert.deepEqual([site.sys, site.count, site.hourStart % 3600000], ['site_cap', 5, 0]);
    assert.equal(/10\.0\.0\.|c_priv/.test(JSON.stringify(site)), false, 'במונה אין IP או uid');
    // שעה עגולה חדשה ← מתחיל מחדש
    await setDoc(env, 'notifications/sys_sitecap_list_to_cart', { hourStart: site.hourStart - 3600000 });
    assert.equal((await call('listToCart', null, { text: 'צלחות' }, { 'X-Forwarded-For': '10.0.0.7' })).status, 'OK');
  });
  it('3.6ב: ברירת המחדל של התקרה הכללית ל-listToCart היא 60 בשעה (בלי הגדרה)', async () => {
    await awayFromHourEdge();
    assert.equal(VL.SITE_DEFAULTS.list_to_cart.def, 60);
    await setDoc(env, 'notifications/sys_sitecap_list_to_cart', { sys: 'site_cap', name: 'list_to_cart', hourStart: VL.hourStartOf(Date.now()), count: 59 });
    assert.equal((await call('listToCart', null, { text: 'צלחות' })).status, 'OK');
    assert.equal((await call('listToCart', 'c_priv', { text: 'צלחות' })).error.details.reason, 'site-rate-limited');
  });
  // === שלב 3.6ב – סוף ===

  it('טלפון ומייל שהודבקו לא נשמרים בשום מסמך (סריקה של כל האוספים במסד) ולא חוזרים בתשובה. תנאי קיום: הפונקציה כן כתבה (מוני ai_usage)', async () => {
    const text = 'צלחות 054-9876543\nlist.pii.check@example.com 30 כוסות\nלהתקשר ל +972 52-765-4321\nכרטיס 4580 1111 2222 3337';
    const r = await call('listToCart', null, { text });
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.removedPersonalInfo, true);
    const resp = JSON.stringify(r.result);
    const PII = /9876543|987-?6543|list\.pii\.check|7654321|765-4321|1111 2222|3337/;
    assert.equal(PII.test(resp), false, resp);
    assert.ok(resp.includes(L.REMOVED));
    const all = await dumpAll();
    const usage = all.filter((d) => /^ai_usage\//.test(d.path));
    assert.ok(usage.length >= 2, 'הפונקציה לא כתבה – הסריקה לא מוכיחה כלום');
    assert.ok(all.length > 150, `נסרקו רק ${all.length} מסמכים`);
    const leaks = all.filter((d) => PII.test(d.json) || /list\.pii/.test(d.path));
    assert.deepEqual(leaks.map((d) => d.path), []);
    // גם ביומן הפעולות (audit_log) אין שום רישום של הבקשה
    assert.equal(all.filter((d) => /^audit_log\//.test(d.path)).length, 0);
    console.log(`# פרטיות: נסרקו ${all.length} מסמכים בכל האוספים, ${usage.length} מהם ב-ai_usage. לא נמצא טלפון או מייל`);
  });

  it('אין בתשובה עלות, רווח, עדיפות או מחיר סיטונאי ללקוח שאינו סיטונאי. תנאי קיום: הם קיימים במסד, וסיטונאי כן מקבל את המחיר שלו', async () => {
    const whl = 'demo-wholesale-1';
    // תנאי קיום: עלות, עדיפות ומחיר סיטונאי אישי קיימים
    let cost = null; let personal = null;
    await env.withSecurityRulesDisabled(async (c) => {
      cost = (await c.firestore().doc('product_costs/demo-ts-05').get()).data();
      personal = (await c.firestore().doc(`wholesale_terms/${whl}/prices/demo-p-001`).get()).data();
    });
    assert.ok(cost.cost > 0 && cost.assistantPriority === 2 && personal.price === 15.9);
    const ws = await call('listToCart', whl, { text: LIST10 });
    assert.equal(ws.status, 'OK', ws.text);
    assert.equal(ws.result.pricesIncludeVat, false);
    // המחיר של הסיטונאי = אותו מחיר ש"תכין לי שולחן" (3.1) מחשב לו
    const bt = await call('buildTableSet', whl, { guests: 1, items: [{ productId: 'demo-p-001', variantId: 'v2' }] });
    assert.equal(bt.status, 'OK', bt.text);
    const wsPrice = ws.result.lines[0].choice.unitPrice;
    assert.equal(wsPrice, bt.result.lines[0].unitPrice);
    assert.notEqual(wsPrice, 24.9);
    assertNoSecrets(ws.result, 'סיטונאי');
    for (const uid of [null, 'c_priv', 'u_emp', 'u_mgr']) {
      const r = await call('listToCart', uid, { text: LIST10, customerType: 'customer_wholesale' });
      assert.equal(r.status, 'OK', r.text);
      assert.equal(r.result.pricesIncludeVat, true, String(uid));
      assert.equal(r.result.lines[0].choice.unitPrice, 24.9, String(uid));
      assertNoSecrets(r.result, String(uid));
      const s = JSON.stringify(r.result);
      assert.equal(s.includes(String(wsPrice)), false, `${uid}: המחיר הסיטונאי בתשובה`);
      assert.equal(s.includes(String(cost.cost)), false, `${uid}: העלות בתשובה`);
    }
  });
});
