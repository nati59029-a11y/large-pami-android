'use strict';
// שלב 3.5: toggleFavorite – מועדפים של לקוח מזוהה (מוצר, צבע, השראה). אפיון 20.3, הכרעה 43.
// חלק 1 – יחידה (פענוח הקלט). חלק 2 – מול האמולטור: הפונקציה, ובדיקה ישירה של כללי Firestore על המסמכים שהיא כתבה.
// כל בדיקת "נחסם" מוודאת קודם שהמסמך קיים ושתפקיד מורשה כן מצליח (כלל 12).
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const F = require('../functions/lib/favorites');

describe('3.5 – יחידה: פענוח הקלט של toggleFavorite', () => {
  it('שלושה סוגים, ומזהה המסמך נגזר מהמועדף', () => {
    assert.deepEqual(F.parse({ kind: 'product', productId: 'p1' }), { kind: 'product', id: 'p_p1', fields: { productId: 'p1' } });
    assert.deepEqual(F.parse({ kind: 'variant', productId: 'p1', variantId: 'v1', on: true }), { kind: 'variant', id: 'v_p1_v1', fields: { productId: 'p1', variantId: 'v1' } });
    assert.deepEqual(F.parse({ kind: 'inspiration', inspirationId: 'i1' }), { kind: 'inspiration', id: 'i_i1', fields: { inspirationId: 'i1' } });
  });
  it('קלט לא תקין נדחה: שדה לא מוכר (גם "לקוח"), סוג שגוי, מזהה שגוי, שדה שלא מתאים לסוג, on שאינו true/false', () => {
    const reason = (x) => { try { F.parse(x); } catch (e) { return e.details && e.details.reason; } return 'לא נדחה'; };
    assert.equal(reason({ kind: 'product', productId: 'p1', uid: 'c_b' }), 'unknown-field');
    assert.equal(reason({ kind: 'product', productId: 'p1', customerUid: 'c_b' }), 'unknown-field');
    assert.equal(reason({ kind: 'product', productId: 'p1', path: 'customers/c_b/favorites/x' }), 'unknown-field');
    assert.equal(reason({ kind: 'cart', productId: 'p1' }), 'bad-kind');
    assert.equal(reason({ productId: 'p1' }), 'bad-kind');
    assert.equal(reason({ kind: 'product', productId: 'a/b' }), 'bad-id');
    assert.equal(reason({ kind: 'product', productId: '' }), 'bad-id');
    assert.equal(reason({ kind: 'variant', productId: 'p1' }), 'bad-id');
    assert.equal(reason({ kind: 'product', productId: 'p1', variantId: 'v1' }), 'unknown-field');
    assert.equal(reason({ kind: 'inspiration', inspirationId: 'i1', productId: 'p1' }), 'unknown-field');
    assert.equal(reason({ kind: 'product', productId: 'p1', on: 'yes' }), 'bad-on');
    assert.equal(reason({ kind: 'product', productId: 'p1', on: 1 }), 'bad-on');
  });
});

const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(`http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`, { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: json && json.error && json.error.details && json.error.details.reason, result: json && json.result, text };
}
const HEB = /[֐-׿]/;
const tf = (uid, data) => call('toggleFavorite', uid, data);

describe('3.5 – אמולטור: toggleFavorite והכללים של מועדפים', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env;
  before(async () => { env = await H.getEnv(); });
  const DAY = 24 * 3600 * 1000;
  beforeEach(async () => {
    await H.seed(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      const b = db.batch();
      const cust = (uid, type) => b.set(db.doc('customers/' + uid), { type, name: 'דמו – ' + uid, email: uid + '@example.invalid', createdVia: 'manager', active: true, isDemo: true });
      cust('c_a', 'customer_private'); cust('c_b', 'customer_private'); cust('c_whl', 'customer_wholesale');
      b.set(db.doc('products/p1'), { name: 'דמו – מוצר', active: true, categoryId: 'cat1', pricePrivate: 10, sortOrder: 1, isDemo: true });
      b.set(db.doc('products/p1/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
      b.set(db.doc('products/p_off'), { name: 'דמו – כבוי', active: false, categoryId: 'cat1', pricePrivate: 10, sortOrder: 2, isDemo: true });
      b.set(db.doc('products/p_off/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
      const insp = (id, x) => b.set(db.doc('inspirations/' + id), { name: 'דמו – ' + id, active: true, hidden: false, isDemo: true, showFrom: new Date(Date.now() - DAY), showUntil: new Date(Date.now() + DAY), ...x });
      insp('insp_ok'); insp('insp_hidden', { hidden: true }); insp('insp_draft', { active: false });
      insp('insp_past', { showFrom: new Date(Date.now() - 10 * DAY), showUntil: new Date(Date.now() - DAY) });
      await b.commit();
    });
  });
  const favDocs = async (uid) => {
    let out = [];
    await env.withSecurityRulesDisabled(async (c) => { out = (await c.firestore().collection(`customers/${uid}/favorites`).get()).docs.map((d) => ({ id: d.id, ...d.data() })); });
    return out;
  };
  const putFav = (uid, id, data) => env.withSecurityRulesDisabled((c) => c.firestore().doc(`customers/${uid}/favorites/${id}`).set(data));

  it('לקוח מוסיף ומסיר: מוצר, צבע והשראה. המסמך נכתב בכתובת שלו, בלי מחיר', async () => {
    assert.equal((await favDocs('c_a')).length, 0, 'תנאי קיום: אין מועדפים בהתחלה');
    let r = await tf('c_a', { kind: 'product', productId: 'p1' });
    assert.equal(r.status, 'OK', r.text); assert.deepEqual(r.result, { on: true, count: 1 });
    r = await tf('c_a', { kind: 'variant', productId: 'p1', variantId: 'v1' });
    assert.deepEqual(r.result, { on: true, count: 2 }, r.text);
    r = await tf('c_a', { kind: 'inspiration', inspirationId: 'insp_ok' });
    assert.deepEqual(r.result, { on: true, count: 3 }, r.text);
    const docs = await favDocs('c_a');
    assert.deepEqual(docs.map((d) => d.id).sort(), ['i_insp_ok', 'p_p1', 'v_p1_v1']);
    const p = docs.find((d) => d.id === 'p_p1');
    assert.equal(p.productId, 'p1'); assert.equal(p.isDemo, true); assert.match(p.addedAt, /^\d{4}-\d{2}-\d{2}T/);
    assert.ok(!Object.keys(p).some((k) => /price|cost|wholesale/i.test(k)), 'אין מחיר במסמך');
    // החלפה: אותה קריאה שוב מסירה
    r = await tf('c_a', { kind: 'variant', productId: 'p1', variantId: 'v1' });
    assert.deepEqual(r.result, { on: false, count: 2 }, r.text);
    assert.deepEqual((await favDocs('c_a')).map((d) => d.id).sort(), ['i_insp_ok', 'p_p1']);
  });

  it('on מפורש הוא קביעה ולא החלפה: true פעמיים נשאר שמור, false על מה שאין לא נכשל', async () => {
    assert.equal((await tf('c_a', { kind: 'product', productId: 'p1', on: true })).result.on, true);
    const again = await tf('c_a', { kind: 'product', productId: 'p1', on: true });
    assert.deepEqual(again.result, { on: true, count: 1 }, again.text);
    assert.equal((await favDocs('c_a')).length, 1);
    assert.equal((await tf('c_a', { kind: 'product', productId: 'p1', on: false })).result.on, false);
    const off = await tf('c_a', { kind: 'product', productId: 'p1', on: false });
    assert.deepEqual(off.result, { on: false, count: 0 }, off.text);
  });

  it('שתי קריאות במקביל לאותו מועדף: מסמך אחד', async () => {
    const rs = await Promise.all([1, 2, 3].map(() => tf('c_a', { kind: 'product', productId: 'p1', on: true })));
    assert.ok(rs.every((r) => r.status === 'OK'), rs.map((r) => r.text).join('|'));
    assert.equal((await favDocs('c_a')).length, 1);
  });

  it('גולש (בלי חיבור) נדחה, וצוות בלי כרטיס לקוח נדחה; לא נוצר שום מסמך', async () => {
    const g = await tf(null, { kind: 'product', productId: 'p1' });
    assert.equal(g.status, 'UNAUTHENTICATED', g.text); assert.equal(g.reason, 'not-signed-in');
    const s = await tf('u_emp', { kind: 'product', productId: 'p1' });
    assert.equal(s.status, 'PERMISSION_DENIED', s.text); assert.equal(s.reason, 'not-customer');
    assert.equal((await favDocs('u_emp')).length, 0);
    assert.equal((await tf('c_a', { kind: 'product', productId: 'p1' })).status, 'OK', 'תנאי קיום: לקוח מורשה מצליח');
  });

  it('לקוח לא יכול לגעת במועדפים של לקוח אחר: אי אפשר לשלוח לקוח בקלט, וכל כתיבה נוחתת בכתובת של המחובר', async () => {
    await putFav('c_b', 'p_p1', { productId: 'p1', addedAt: '2026-10-30T10:00:00.000Z' });
    assert.equal((await favDocs('c_b')).length, 1, 'תנאי קיום: ל-c_b יש מועדף');
    for (const extra of [{ uid: 'c_b' }, { customerUid: 'c_b' }, { path: 'customers/c_b/favorites/p_p1' }]) {
      const r = await tf('c_a', { kind: 'product', productId: 'p1', on: false, ...extra });
      assert.equal(r.status, 'INVALID_ARGUMENT', r.text); assert.equal(r.reason, 'unknown-field'); assert.match(r.text, HEB);
    }
    // "הסרה" של אותו מועדף ע"י c_a לא מסירה את של c_b, והוספה לא נכתבת אצל c_b
    assert.deepEqual((await tf('c_a', { kind: 'product', productId: 'p1', on: false })).result, { on: false, count: 0 });
    assert.equal((await tf('c_a', { kind: 'product', productId: 'p1', on: true })).status, 'OK');
    assert.equal((await favDocs('c_b')).length, 1, 'של c_b לא השתנה');
    assert.equal((await favDocs('c_b'))[0].addedAt, '2026-10-30T10:00:00.000Z');
    // ומכאן: c_b מסיר את שלו, ושל c_a נשאר
    assert.equal((await tf('c_b', { kind: 'product', productId: 'p1' })).result.on, false);
    assert.equal((await favDocs('c_a')).length, 1);
  });

  it('הוספה נבדקת מול הקטלוג; הסרה מותרת תמיד', async () => {
    const nf = async (d, reason) => { const r = await tf('c_a', d); assert.equal(r.status, 'NOT_FOUND', r.text); assert.equal(r.reason, reason); assert.match(r.text, HEB); };
    await nf({ kind: 'product', productId: 'p_off' }, 'product-not-found');
    await nf({ kind: 'product', productId: 'nope' }, 'product-not-found');
    await nf({ kind: 'variant', productId: 'p1', variantId: 'nope' }, 'variant-not-found');
    await nf({ kind: 'inspiration', inspirationId: 'insp_hidden' }, 'inspiration-not-found');
    await nf({ kind: 'inspiration', inspirationId: 'insp_draft' }, 'inspiration-not-found');
    await nf({ kind: 'inspiration', inspirationId: 'insp_past' }, 'inspiration-not-found');
    assert.equal((await favDocs('c_a')).length, 0, 'שום דבר לא נשמר');
    assert.equal((await tf('c_a', { kind: 'inspiration', inspirationId: 'insp_ok' })).status, 'OK', 'תנאי קיום: השראה מוצגת נשמרת');
    // מועדף שהמוצר שלו הוסר מהאתר: אפשר להסיר
    await putFav('c_a', 'p_p_off', { productId: 'p_off', addedAt: '2026-10-01T00:00:00.000Z' });
    const rm = await tf('c_a', { kind: 'product', productId: 'p_off', on: false });
    assert.deepEqual(rm.result, { on: false, count: 1 }, rm.text);
  });

  it('מגבלה: עד 200 מועדפים לכל לקוח', async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      for (let k = 0; k < 2; k++) {
        const b = db.batch();
        for (let i = 0; i < 100; i++) b.set(db.doc(`customers/c_a/favorites/p_x${k}_${i}`), { productId: `x${k}_${i}`, addedAt: '2026-10-01T00:00:00.000Z' });
        await b.commit();
      }
    });
    assert.equal((await favDocs('c_a')).length, 200, 'תנאי קיום: 200 מועדפים');
    const full = await tf('c_a', { kind: 'product', productId: 'p1' });
    assert.equal(full.status, 'RESOURCE_EXHAUSTED', full.text); assert.equal(full.reason, 'favorites-full'); assert.match(full.text, HEB);
    assert.equal((await tf('c_a', { kind: 'product', productId: 'x0_0', on: false })).result.on, false, 'הסרה עובדת גם כשמלא');
    assert.equal((await tf('c_a', { kind: 'product', productId: 'p1' })).result.count, 200);
  });

  it('סיטונאי מזוהה עובד כמו לקוח פרטי, והתשובה היא { on, count } בלבד', async () => {
    const r = await tf('c_whl', { kind: 'product', productId: 'p1' });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(Object.keys(r.result).sort(), ['count', 'on']);
    assert.equal((await favDocs('c_whl')).length, 1);
  });

  it('כללי Firestore: לקוח קורא רק את שלו, אחר נחסם (אחרי שהמסמך קיים), אין כתיבה ישירה', async () => {
    await tf('c_a', { kind: 'product', productId: 'p1' });
    await tf('c_b', { kind: 'variant', productId: 'p1', variantId: 'v1' });
    assert.equal((await favDocs('c_a')).length, 1, 'תנאי קיום: מסמך של c_a');
    assert.equal((await favDocs('c_b')).length, 1, 'תנאי קיום: מסמך של c_b');
    const as = (uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext()).firestore();
    // מורשים מצליחים (תנאי הקיום לחסימות)
    const own = await assertSucceeds(as('c_a').doc('customers/c_a/favorites/p_p1').get());
    assert.equal(own.exists, true); assert.equal(own.get('productId'), 'p1');
    assert.equal((await assertSucceeds(as('c_a').collection('customers/c_a/favorites').get())).size, 1);
    assert.equal((await assertSucceeds(as('u_mgr').doc('customers/c_a/favorites/p_p1').get())).exists, true, 'מנהל קורא');
    // חסומים
    await assertFails(as('c_b').doc('customers/c_a/favorites/p_p1').get());
    await assertFails(as('c_b').collection('customers/c_a/favorites').get());
    await assertFails(as('c_whl').doc('customers/c_a/favorites/p_p1').get());
    await assertFails(as(null).doc('customers/c_a/favorites/p_p1').get());
    await assertFails(as('u_emp').doc('customers/c_a/favorites/p_p1').get());
    // כתיבה ישירה: לא של עצמו, לא של אחר, גם לא מנהל
    for (const uid of ['c_a', 'c_b', 'u_mgr']) {
      await assertFails(as(uid).doc('customers/c_a/favorites/p_new').set({ productId: 'p1' }));
      await assertFails(as(uid).doc('customers/c_a/favorites/p_p1').update({ productId: 'p2' }));
      await assertFails(as(uid).doc('customers/c_a/favorites/p_p1').delete());
    }
    assert.equal((await favDocs('c_a')).length, 1, 'המסמך לא השתנה');
    assert.equal((await favDocs('c_a'))[0].productId, 'p1');
  });
});
