'use strict';
// א5 (8.12.2026): מוצר מקושר לאפליקציה (products.app – נכתב בסנכרון של שרת האפליקציה, site-cat.js). חוזה א0 סעיף 3.
// כשיש app: המחיר בקופה = app.price (מהמסד, לא מהדפדפן), app.hidden ← "לא זמין", app.out ← "אזל". מוצר בלי app – כמו קודם.
const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');
const PR = require('../functions/lib/pricing');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
async function call(name, data) {
  const r = await fetch(`http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) });
  const json = await r.json().catch(() => null);
  return { status: json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), result: json && json.result, message: json && json.error && json.error.message };
}
const APP = (o) => Object.assign({ pid: 'x1', name: 'עוגה', barcode: null, sku: null, cat: 'c1', price: 12, out: false, hidden: false, at: 1, h: 'h' }, o);
const ITEM = (productId, packs) => ({ productId, packs });

describe('א5 – מוצר מקושר לאפליקציה: בדיקות יחידה (pricing.js)', () => {
  it('privatePrice/appBlock: app.price גובר על pricePrivate; בלי app – כמו קודם; מחיר לא תקין = אין מחיר', () => {
    assert.equal(PR.privatePrice({ pricePrivate: 50 }), 50);
    assert.equal(PR.privatePrice({ pricePrivate: 50, app: APP() }), 12);
    assert.equal(PR.privatePrice({ pricePrivate: 50, app: APP({ price: 0 }) }), null);
    assert.equal(PR.privatePrice({ pricePrivate: 50, app: { price: 1 } }), 50); // בלי pid – לא מקושר
    assert.deepEqual(PR.unitPrice({ pricePrivate: 50, app: APP() }, null), { unit: 1200, priceSource: 'private' });
    assert.equal(PR.unitPrice({ pricePrivate: 50, app: APP({ price: -3 }) }, null), null);
    assert.deepEqual([PR.appBlock({}), PR.appBlock({ app: APP() }), PR.appBlock({ app: APP({ out: true }) }), PR.appBlock({ app: APP({ hidden: true, out: true }) })], [null, null, 'out', 'hidden']);
  });
});

describe('א6 סבב 2 – מגבלת שורות בקופה (ההזמנה עוברת לתור באפליקציה)', () => {
  it('עד 60 שורות בהזמנה; 61 – הודעה ברורה בעברית עם המספר (too-many-lines)', () => {
    const CO = require('../functions/lib/checkout');
    const many = (n) => Array.from({ length: n }, (_, i) => ITEM('p' + i, 1));
    assert.equal(CO.cleanItems(many(60)).length, 60);
    assert.throws(() => CO.cleanItems(many(61)), (e) => e.code === 'invalid-argument' && e.details.reason === 'too-many-lines' && e.details.max === 60 && /60 מוצרים שונים בהזמנה אחת/.test(e.message));
  });
});

describe('א5 – מוצר מקושר לאפליקציה: קופה (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => {
    await H.seed(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore(); const b = db.batch();
      const prod = (id, extra) => b.set(db.doc('products/' + id), Object.assign({ name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: 50, unitsPerPack: 1, active: true, deliveryAllowed: true }, extra));
      prod('pApp', { app: APP({ pid: 'a1', price: 12.5 }) });
      prod('pOut', { app: APP({ pid: 'a2', out: true }) });
      prod('pHid', { app: APP({ pid: 'a3', hidden: true }) });
      prod('pOld'); // בלי app – החלטה 8
      b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: [{ id: 'z', name: 'אזור', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }] }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 } });
      b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, customerSession: { loginLinkMinutes: 30 } });
      await b.commit();
    });
  });

  it('הצעת מחיר והזמנה: לפי app.price (מחיר מהדפדפן לא משנה); מוצר בלי app – pricePrivate', async () => {
    const q = await call('getCheckoutQuote', { items: [ITEM('pApp', 2), ITEM('pOld', 1)], fulfillment: 'pickup' });
    assert.equal(q.status, 'OK', q.message);
    assert.deepEqual(q.result.lines.map((l) => [l.productId, l.unitPrice, l.lineTotal]), [['pApp', 12.5, 25], ['pOld', 50, 50]]);
    assert.equal(q.result.total, 75);
    const o = await call('createOrder', {
      items: [Object.assign(ITEM('pApp', 2), { price: 1, unitPrice: 0.01 })], fulfillment: 'pickup', total: 1,
      contact: { name: 'דמו – קונה', phone: '050-0000000', email: `buyer-${Date.now()}@example.invalid` }, installments: 1, termsAccepted: true,
    });
    assert.equal(o.status, 'OK', o.message);
    let pr = null;
    await env.withSecurityRulesDisabled(async (c) => { pr = (await c.firestore().doc(`orders/${o.result.orderId}/order_pricing/main`).get()).data(); });
    assert.deepEqual([pr.total, pr.items[0].unitPrice], [25, 12.5]);
  });

  it('app.out ← "אזל"; app.hidden ← "לא זמין" (בהצעת מחיר ובהזמנה)', async () => {
    const a = await call('getCheckoutQuote', { items: [ITEM('pOut', 1)], fulfillment: 'pickup' });
    assert.equal(a.status, 'INVALID_ARGUMENT');
    assert.match(a.message, /אזל/);
    const b = await call('getCheckoutQuote', { items: [ITEM('pHid', 1)], fulfillment: 'pickup' });
    assert.equal(b.status, 'INVALID_ARGUMENT');
    assert.match(b.message, /לא זמין/);
    const o = await call('createOrder', { items: [ITEM('pHid', 1)], fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: `b2-${Date.now()}@example.invalid` }, installments: 1, termsAccepted: true });
    assert.equal(o.status, 'INVALID_ARGUMENT');
  });
});
