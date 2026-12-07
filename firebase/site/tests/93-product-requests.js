'use strict';
// שלב 2.7: בקשה למוצר שאין באתר – submitProductRequest (הגבלת קצב) ו-addRequestedItemToOrder (מנהל, דרך אישור לקוח).
// הכול דרך HTTP מול האמולטור. כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים ושמצב מותר כן מצליח (תנאי קיום).
// סכומים מחושבים בבדיקה מחדש, באגורות, בלי קוד השרת.

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('./helpers');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  const reason = json && json.error && json.error.details ? json.error.details.reason : undefined;
  return { status, reason, result: json && json.result, message: json && json.error && json.error.message };
}

const CONTACT = { name: 'דמו לקוחה', phone: '050-7654321', email: 'c_priv@example.invalid' };
const PRICES = { pA: 100, pB: 50 };
const HOUR = 3600000;

async function seed(env, perHour) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: 'checkout', active: true }, extra));
    cust('c_priv', 'customer_private'); cust('c_priv2', 'customer_private');
    for (const [id, price] of Object.entries(PRICES)) {
      b.set(db.doc('products/' + id), { name: 'דמו – ' + id, categoryId: 'cat_a', sku: id.toUpperCase(), pricePrivate: price, active: true, soldOutAll: false });
      b.set(db.doc(`products/${id}/product_variants/v1`), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
    }
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: [{ id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false }] }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, customerApproval: { timeoutHours: 24 }, payments: { pendingPaymentTimeoutMinutes: 60, authValidityHours: 168, authExpiryWarnPercent: 25, retryTimeoutHours: 48 } });
    b.set(db.doc('settings/manager'), perHour == null ? { limits: { paymentAttemptsPerHour: 50 } } : { limits: { paymentAttemptsPerHour: 50, productRequestsPerHour: perHour } });
    await b.commit();
  });
}
// הזמנת איסוף של c_priv: pA×2 (200) + pB×1 (50) = 250 ₪, מסגרת 250
async function mkOrder(env, id, o) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const items = [{ itemId: 'i1', productId: 'pA', variantId: 'v1', packs: 2, unitPrice: 100, lineTotal: 200, priceSource: 'private' }, { itemId: 'i2', productId: 'pB', variantId: 'v1', packs: 1, unitPrice: 50, lineTotal: 50, priceSource: 'private' }];
    const b = db.batch();
    b.set(db.doc('orders/' + id), Object.assign({
      orderNumber: 'T-' + id, customerUid: o.uid || 'c_priv', customerType: 'customer_private', contact: CONTACT, status: o.status || 'stock_check', hold: null, fulfillment: 'pickup', address: null, zoneId: null,
      earliestDate: '2026-11-01', estimatedDate: null, paymentTerms: 'card', source: 'site', createdAt: '2026-10-30T08:00:00.000Z', cancelReason: null, isDemo: true,
    }, o.extra || {}));
    for (const l of items) b.set(db.doc(`orders/${id}/order_items/${l.itemId}`), { productId: l.productId, variantId: 'v1', nameSnapshot: 'דמו – ' + l.productId, colorSnapshot: 'זהב', packs: l.packs, designId: null, stockStatus: 'pending', isDemo: true });
    b.set(db.doc(`orders/${id}/order_pricing/main`), { vatPercent: 18, pricesIncludeVat: true, subtotal: 250, shippingFee: 0, shippingFeeSetBy: 'auto', total: 250, installments: 1, maxInstallmentsAllowed: 1, authorizedAmount: 250, chargedAmount: null, isDemo: true, items });
    b.set(db.doc(`payments/${id}_mocka_${id}`), { orderId: id, provider: 'mock', providerTxId: 'mocka_' + id, idempotencyKey: 'mocka_' + id, status: 'authorized', authorizedAmount: 250, installments: 1, attempts: [{ at: '2026-10-30T08:00:00.000Z', result: 'authorized' }], createdAt: new Date().toISOString(), isDemo: true });
    await b.commit();
  });
}
const adminDb = async (env, fn) => { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; };
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const requestsOf = (env, field, val) => adminDb(env, async (db) => (await db.collection('product_requests').where(field, '==', val).get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const REQ = (extra) => Object.assign({ text: 'מפיות בד בצבע זהב', qty: 3, details: 'מידה 40×40' }, extra);

describe('שלב 2.7 – בקשה למוצר שאין באתר (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });

  describe('submitProductRequest – יצירה וקלט', () => {
    beforeEach(() => seed(env, 3));
    it('לקוח מחובר: נוצרת בקשה חדשה עם הלקוח, הטקסט והכמות (ומסומנת דמו)', async () => {
      const r = await call('submitProductRequest', 'c_priv', REQ({ link: 'https://example.invalid/p/1' }));
      assert.equal(r.status, 'OK'); assert.equal(r.result.status, 'new');
      const d = await docOf(env, 'product_requests/' + r.result.requestId);
      assert.deepEqual([d.customerUid, d.contact, d.text, d.qty, d.status, d.price, d.isDemo, d.link], ['c_priv', null, 'מפיות בד בצבע זהב', 3, 'new', null, true, 'https://example.invalid/p/1']);
    });
    it('גולש: חובה מייל (תנאי קיום: עם מייל תקין עובר); המייל נשמר באותיות קטנות', async () => {
      for (const contact of [undefined, {}, { phone: '050-1234567' }, { email: 'לא-מייל' }]) {
        const r = await call('submitProductRequest', null, REQ({ contact }));
        assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(contact)); assert.match(r.reason, /contact-required|bad-email/);
      }
      const ok = await call('submitProductRequest', null, REQ({ contact: { name: 'גולש', email: 'Guest@Example.invalid' } }));
      assert.equal(ok.status, 'OK');
      const d = await docOf(env, 'product_requests/' + ok.result.requestId);
      assert.equal(d.customerUid, null); assert.equal(d.contact.email, 'guest@example.invalid');
    });
    it('קלט לא תקין נדחה ולא נוצרת בקשה (שדה לא מוכר, כמות, קישור, טקסט קצר)', async () => {
      const bad = [REQ({ hack: 1 }), REQ({ qty: 0 }), REQ({ qty: 1.5 }), REQ({ qty: 10000 }), REQ({ link: 'javascript:alert(1)' }), REQ({ text: 'א' }), REQ({ text: 'x'.repeat(201) }), REQ({ details: 'x'.repeat(501) })];
      for (const b of bad) assert.equal((await call('submitProductRequest', 'c_priv', b)).status, 'INVALID_ARGUMENT', JSON.stringify(b).slice(0, 60));
      assert.equal((await requestsOf(env, 'customerUid', 'c_priv')).length, 0);
      assert.equal((await call('submitProductRequest', 'c_priv', REQ())).status, 'OK');
    });
    it('קישור להזמנה: רק הזמנה פתוחה שלי. הזמנה של אחר, הזמנה שהושלמה, או גולש – נדחים', async () => {
      await mkOrder(env, 'o_mine', {}); await mkOrder(env, 'o_other', { uid: 'c_priv2' }); await mkOrder(env, 'o_done', { status: 'completed' });
      const ok = await call('submitProductRequest', 'c_priv', REQ({ orderId: 'o_mine' }));
      assert.equal(ok.status, 'OK'); assert.equal((await docOf(env, 'product_requests/' + ok.result.requestId)).orderId, 'o_mine');
      assert.equal((await call('submitProductRequest', 'c_priv', REQ({ orderId: 'o_other' }))).reason, 'no-order');
      assert.equal((await call('submitProductRequest', 'c_priv', REQ({ orderId: 'o_done' }))).reason, 'no-order');
      assert.equal((await call('submitProductRequest', null, REQ({ orderId: 'o_mine', contact: { email: 'g2@example.invalid' } }))).reason, 'order-needs-login');
    });
  });

  describe('submitProductRequest – הגבלת קצב', () => {
    it('N מההגדרות (3): 3 עוברות, הרביעית נדחית. לקוח אחר לא מושפע. אחרי שעה עוברת שוב. נדחות לא נשמרות', async () => {
      await seed(env, 3);
      for (let i = 1; i <= 3; i++) assert.equal((await call('submitProductRequest', 'c_priv', REQ({ text: 'מוצר מספר ' + i }))).status, 'OK', 'בקשה ' + i);
      const rej = await call('submitProductRequest', 'c_priv', REQ({ text: 'מוצר מספר 4' }));
      assert.equal(rej.status, 'RESOURCE_EXHAUSTED'); assert.equal(rej.reason, 'rate-limited');
      assert.equal((await requestsOf(env, 'customerUid', 'c_priv')).length, 3, 'הנדחית לא נשמרה');
      assert.equal((await call('submitProductRequest', 'c_priv2', REQ())).status, 'OK', 'לקוח אחר לא מושפע');
      // שעה וקצת אחרי: אותן בקשות ישנות כבר לא נספרות
      await adminDb(env, async (db) => { for (const r of await requestsOf(env, 'customerUid', 'c_priv')) await db.doc('product_requests/' + r.id).update({ createdAt: new Date(Date.now() - 61 * 60000).toISOString() }); });
      assert.equal((await call('submitProductRequest', 'c_priv', REQ())).status, 'OK', 'אחרי שעה מותר שוב');
      // בקשה בת 59 דקות עדיין נספרת
      await adminDb(env, async (db) => { for (const r of await requestsOf(env, 'customerUid', 'c_priv')) await db.doc('product_requests/' + r.id).update({ createdAt: new Date(Date.now() - 59 * 60000).toISOString() }); });
      assert.equal((await call('submitProductRequest', 'c_priv', REQ())).reason, 'rate-limited', '4 בקשות בתוך 59 דקות');
    });
    it('בלי הגדרה: ברירת מחדל 5. הגדרה לא חוקית (0, טקסט) נחשבת כאילו אין', async () => {
      for (const v of [null, 0, 'abc']) {
        await seed(env, null);
        if (v !== null) await adminDb(env, (db) => db.doc('settings/manager').update({ 'limits.productRequestsPerHour': v }));
        for (let i = 1; i <= 5; i++) assert.equal((await call('submitProductRequest', 'c_priv', REQ())).status, 'OK', `${v}: ${i}`);
        assert.equal((await call('submitProductRequest', 'c_priv', REQ())).reason, 'rate-limited', String(v));
      }
    });
    it('6 בקשות במקביל עם הגבלה 3 = בדיוק 3 נשמרות', async () => {
      await seed(env, 3);
      const rs = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => call('submitProductRequest', 'c_priv', REQ({ text: 'מקבילי ' + i }))));
      const ok = rs.filter((r) => r.status === 'OK').length;
      const saved = (await requestsOf(env, 'customerUid', 'c_priv')).length;
      assert.equal(saved, 3, rs.map((r) => r.status).join(','));
      assert.equal(ok, 3);
    });
    it('גולש: ההגבלה לפי המייל (בלי הבדל אותיות). מייל אחר לא מושפע', async () => {
      await seed(env, 2);
      assert.equal((await call('submitProductRequest', null, REQ({ contact: { email: 'a@example.invalid' } }))).status, 'OK');
      assert.equal((await call('submitProductRequest', null, REQ({ contact: { email: 'A@Example.invalid' } }))).status, 'OK');
      assert.equal((await call('submitProductRequest', null, REQ({ contact: { email: 'a@example.invalid' } }))).reason, 'rate-limited');
      assert.equal((await call('submitProductRequest', null, REQ({ contact: { email: 'b@example.invalid' } }))).status, 'OK');
    });
    it('כללי Firestore: לקוח לא יכול ליצור בקשה ישירות (רק דרך השרת)', async () => {
      await seed(env, 3);
      const ctx = env.authenticatedContext('c_priv', { email: 'c_priv@example.invalid' });
      await assert.rejects(ctx.firestore().doc('product_requests/direct1').set({ customerUid: 'c_priv', text: 'x' }));
      const ok = await call('submitProductRequest', 'c_priv', REQ());
      const { assertSucceeds } = require('@firebase/rules-unit-testing');
      await assertSucceeds(ctx.firestore().doc('product_requests/' + ok.result.requestId).get());
    });
  });

  describe('addRequestedItemToOrder – מנהל, ודרך אישור הלקוח', () => {
    let reqId;
    beforeEach(async () => {
      await seed(env, 10);
      await mkOrder(env, 'a1', {});
      reqId = (await call('submitProductRequest', 'c_priv', REQ({ text: 'מפיות בד זהב', qty: 2, orderId: 'a1' }))).result.requestId;
    });
    const ADD = (extra) => Object.assign({ requestId: reqId, orderId: 'a1', unitPrice: 40 }, extra);

    it('רק מנהל: עובד, לקוח וגולש נחסמים ושום דבר לא משתנה; המנהל מצליח (תנאי קיום)', async () => {
      const before = JSON.stringify(await docOf(env, 'orders/a1/order_pricing/main'));
      for (const uid of ['u_emp', 'u_off', 'c_priv', null]) {
        const r = await call('addRequestedItemToOrder', uid, ADD());
        assert.match(r.status, /PERMISSION_DENIED|UNAUTHENTICATED/, String(uid));
      }
      assert.equal(JSON.stringify(await docOf(env, 'orders/a1/order_pricing/main')), before);
      assert.equal((await docOf(env, 'orders/a1')).hold, null);
      const ok = await call('addRequestedItemToOrder', 'u_mgr', ADD());
      assert.equal(ok.status, 'OK', ok.message);
    });
    it('המוצר נוסף, הסכום מחושב מחדש בשרת (250 + 2×40 = 330), וההזמנה ממתינה לאישור הלקוח. אין חיוב', async () => {
      const r = await call('addRequestedItemToOrder', 'u_mgr', ADD());
      assert.equal(r.result.total, 330); assert.equal(r.result.approvalRequested, true);
      const p = await docOf(env, 'orders/a1/order_pricing/main');
      const agorot = p.items.filter((x) => x.removed !== true).reduce((s, x) => s + Math.round(x.unitPrice * 100) * x.packs, 0);
      assert.equal(agorot, 33000); assert.equal(Math.round(p.total * 100), 33000);
      assert.equal(p.customerApproval.amount, 330); assert.equal(p.customerApproval.answer, null);
      const line = p.items.find((x) => x.addedFromRequestId === reqId);
      assert.deepEqual([line.packs, line.unitPrice, line.lineTotal, line.productId], [2, 40, 80, null]);
      const o = await docOf(env, 'orders/a1');
      assert.equal(o.hold, 'awaiting_customer_approval'); assert.equal(o.customerApproval.answer, null); assert.equal(o.status, 'stock_check');
      const it = await docOf(env, `orders/a1/order_items/${line.itemId}`);
      assert.deepEqual([it.nameSnapshot, it.packs, it.addedFromRequestId], ['מפיות בד זהב', 2, reqId]);
      const rq = await docOf(env, 'product_requests/' + reqId);
      assert.deepEqual([rq.status, rq.orderId, rq.price], ['added_to_order', 'a1', 40]);
      const charges = await adminDb(env, async (db) => (await db.collection('payments').where('orderId', '==', 'a1').get()).docs.filter((d) => d.get('kind') === 'charge'));
      assert.equal(charges.length, 0, 'אין חיוב לפני אישור');
      const evs = await adminDb(env, async (db) => (await db.collection('orders/a1/order_events').get()).docs.map((d) => d.data()));
      assert.equal(evs.filter((e) => e.action === 'approval_request' && e.visibility === 'customer').length, 1);
      const notes = await adminDb(env, async (db) => (await db.collection('notifications').where('orderId', '==', 'a1').get()).docs.map((d) => d.data()).filter((n) => n.channel === 'site' && n.kind === 'approval_requested'));
      assert.equal(notes.length, 1);
    });
    it('"יש הכול" לפני אישור לא מחייב; אישור על הסכום הישן (250) נדחה; אישור על 330 עובר; ואז הסכום מעל המסגרת (250) = חיוב המסגרת + קישור תשלום להפרש (80), לפי ה8', async () => {
      await call('addRequestedItemToOrder', 'u_mgr', ADD());
      const c1 = await call('confirmStock', 'u_emp', { orderId: 'a1' });
      assert.equal(c1.status === 'OK' ? 'OK' : c1.reason, 'on-hold', JSON.stringify(c1));
      assert.equal((await call('customerApprove', 'c_priv', { orderId: 'a1', amount: 250 })).reason, 'amount-changed');
      assert.equal((await call('customerApprove', 'c_priv2', { orderId: 'a1', amount: 330 })).reason, 'no-order', 'לקוח אחר לא מאשר');
      const ok = await call('customerApprove', 'c_priv', { orderId: 'a1', amount: 330 });
      assert.equal(ok.status, 'OK', ok.message); assert.equal(ok.result.amount, 330);
      assert.equal((await docOf(env, 'orders/a1')).hold, null);
      const c2 = await call('confirmStock', 'u_emp', { orderId: 'a1' });
      assert.equal(c2.status, 'OK', c2.message);
      // 330 גבוה מהמסגרת (250): לפי ה8 מחייבים את המסגרת, והפער (80 = 33000 - 25000 באגורות) נשלח בקישור תשלום
      assert.equal(c2.result.result, 'payment_retry');
      const pays = await adminDb(env, async (db) => (await db.collection('payments').where('orderId', '==', 'a1').get()).docs.map((d) => d.data()).filter((d) => d.kind === 'charge'));
      assert.equal(pays.length, 1); assert.equal(Math.round(pays[0].chargedAmount * 100), 25000);
      const p = await docOf(env, 'orders/a1/order_pricing/main');
      assert.equal(Math.round(p.total * 100) - Math.round(pays[0].chargedAmount * 100), 8000); assert.equal(p.paymentRetryAmount, 80);
      assert.equal((await docOf(env, 'orders/a1')).hold, 'payment_retry');
    });
    it('בקשה שנוספה פעמיים, או להזמנה של לקוח אחר, או להזמנה שלא בבדיקת מלאי, או שחויבה – נדחית', async () => {
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', ADD())).status, 'OK');
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', ADD())).reason, 'already-added');
      await mkOrder(env, 'a2', {}); await mkOrder(env, 'a3', { status: 'received' }); await mkOrder(env, 'a4', { uid: 'c_priv2' });
      const r2 = (await call('submitProductRequest', 'c_priv', REQ())).result.requestId;
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', { requestId: r2, orderId: 'a4', unitPrice: 10 })).reason, 'request-other-customer');
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', { requestId: r2, orderId: 'a3', unitPrice: 10 })).reason, 'not-stock-check');
      await call('confirmStock', 'u_emp', { orderId: 'a2' }); // חיוב
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', { requestId: r2, orderId: 'a2', unitPrice: 10 })).reason, 'not-stock-check');
      assert.equal((await docOf(env, 'orders/a2/order_pricing/main')).total, 250, 'ההזמנה שחויבה לא השתנתה');
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', { requestId: r2, orderId: 'a1x', unitPrice: 10 })).reason, 'no-order');
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', { requestId: r2, orderId: 'a1', unitPrice: 0 })).status, 'INVALID_ARGUMENT');
      assert.equal((await call('addRequestedItemToOrder', 'u_mgr', { requestId: r2, orderId: 'a1', unitPrice: 10, extra: 1 })).status, 'INVALID_ARGUMENT');
    });
  });
});
