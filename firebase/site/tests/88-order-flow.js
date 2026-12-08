'use strict';
// שלב 2.1: מנוע הסטטוסים בשרת (01-תוכנית-שלב-2.md, שלב 2.1). functions/lib/orderFlow.js.
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים, ושתפקיד מורשה כן מצליח (תנאי קיום).

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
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
  return { status, reason, result: json && json.result, message: json && json.error && json.error.message, raw: text };
}

// הפעלה בתהליך הבדיקות (firebase-admin מול האמולטור), עם שעון מדומה – כמו ב-87-review-fixes.js
function inProcess() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  process.env.MAIL_PROVIDER = 'log';
  require('../functions/index.js');
  const A = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!A.getApps().length) A.initializeApp();
  return {
    OF: require('../functions/lib/orderFlow'), CO: require('../functions/lib/checkout'),
    db: H.siteDb(),
  };
}
const OF0 = require('../functions/lib/orderFlow'); // לבדיקות הטהורות (טבלה) – בלי מסד

const STATUSES = ['pending_payment', 'received', 'stock_check', 'awaiting_packing', 'packing', 'ready', 'out_for_delivery', 'delivered', 'completed', 'cancelled'];
const IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayPlus = (n) => IL.format(new Date(Date.now() + n * 86400000));
const EST = () => dayPlus(3);

// פרטים אישיים בהזמנה – לבדיקת "ההיסטוריה שלי" (תנאי קיום: הם באמת במסד)
const CONTACT = { name: 'ישראלה דמו-בדיקה', phone: '050-7654321', email: 'israela.demo@example.invalid' };
const ADDRESS = { street: 'רחוב הבדיקה 17', city: 'בית שמש', notes: null };
const ZONES = [
  { id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false },
  { id: 'jerusalem', name: 'ירושלים והסביבה', manualFee: true, pickupOnly: false },
];

async function seed(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const cust = (uid, type, extra) => b.set(db.doc('customers/' + uid), Object.assign({ type, name: 'דמו – ' + uid, email: uid + '@example.invalid', phone: '050-0000000', createdVia: 'manager', active: true }, extra));
    cust('c_priv', 'customer_private', { createdVia: 'checkout' });
    cust('c_whl', 'customer_wholesale');
    cust('c_off', 'customer_wholesale', { active: false });
    for (const u of ['c_whl', 'c_off']) b.set(db.doc('wholesale_terms/' + u), { discountPercent: 10, paymentTerms: 'card', active: true });
    b.set(db.doc('products/pA'), { name: 'דמו – צלחת', categoryId: 'cat_a', sku: 'PA', pricePrivate: 100, active: true, soldOutAll: false });
    b.set(db.doc('products/pA/product_variants/v1'), { colorName: 'זהב', colorHex: '#C9A227', images: [], soldOut: false });
    b.set(db.doc('products/pB'), { name: 'דמו – כוס', categoryId: 'cat_a', sku: 'PB', pricePrivate: 50, active: true, soldOutAll: false });
    b.set(db.doc('products/pB/product_variants/v1'), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false });
    b.set(db.doc('products/pB/product_variants/v2'), { colorName: 'שחור', colorHex: '#000000', images: [], soldOut: false });
    b.set(db.doc('wholesale_prices/pA'), { price: 80 });
    b.set(db.doc('settings/public'), { siteMode: 'demo', shipping: { zones: ZONES }, payments: { amountPerInstallment: 300, maxInstallments: 6 }, lead: { minLeadTimeHours: 48 }, pickup: { holdDays: 2 } });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 }, payments: { pendingPaymentTimeoutMinutes: 60 }, pickup: { reminderHoursBeforeExpiry: 12 } });
    b.set(db.doc('settings/manager'), { limits: { paymentAttemptsPerHour: 50 } });
    await b.commit();
  });
}

// הזמנה ישירות במסד, בסטטוס שבוחרים. pickup / delivery (בית שמש, משלוח חינם) / manual (ירושלים – מחיר ידני)
async function mkOrders(env, list) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    for (const o of list) {
      const kind = o.kind || 'pickup';
      const fulfillment = kind === 'pickup' ? 'pickup' : 'delivery';
      b.set(db.doc('orders/' + o.id), Object.assign({
        orderNumber: 'T-' + o.id, customerUid: 'c_priv', customerType: 'customer_private', contact: CONTACT, status: o.status, hold: null,
        fulfillment, address: fulfillment === 'delivery' ? ADDRESS : null, zoneId: kind === 'manual' ? 'jerusalem' : kind === 'delivery' ? 'beit_shemesh' : null,
        earliestDate: '2026-11-01', estimatedDate: null, paymentTerms: 'card', source: 'site', createdAt: '2026-10-30T08:00:00.000Z', cancelReason: null, isDemo: true,
      }, o.extra || {}));
      b.set(db.doc(`orders/${o.id}/order_items/i1`), { productId: 'pA', variantId: 'v1', nameSnapshot: 'דמו – צלחת', colorSnapshot: 'זהב', packs: 2, designId: null, stockStatus: 'pending', isDemo: true });
      b.set(db.doc(`orders/${o.id}/order_items/i2`), { productId: 'pB', variantId: 'v1', nameSnapshot: 'דמו – כוס', colorSnapshot: 'לבן', packs: 1, designId: null, stockStatus: 'pending', isDemo: true });
      b.set(db.doc(`orders/${o.id}/order_pricing/main`), {
        vatPercent: 18, pricesIncludeVat: true, subtotal: 250, shippingFee: kind === 'manual' ? null : 0, shippingFeeSetBy: kind === 'manual' ? null : 'auto',
        total: 250, installments: 1, maxInstallmentsAllowed: 1, authorizedAmount: null, chargedAmount: null, isDemo: true,
        items: [{ itemId: 'i1', productId: 'pA', variantId: 'v1', packs: 2, unitPrice: 100, lineTotal: 200 }, { itemId: 'i2', productId: 'pB', variantId: 'v1', packs: 1, unitPrice: 50, lineTotal: 50 }],
      });
      b.set(db.doc(`orders/${o.id}/order_events/seed`), { type: 'status', fromStatus: null, toStatus: o.status, actorUid: null, actorRole: 'system', at: '2026-10-30T08:00:00.000Z', data: {}, visibility: 'customer' });
    }
    await b.commit();
  });
}
async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const eventsOf = (env, id) => adminDb(env, async (db) => (await db.collection(`orders/${id}/order_events`).get()).docs.filter((d) => d.id !== 'seed').map((d) => d.data()));
// שלב 2.5: רק האזור האישי (channel 'site'). לצידו נוצרים גם מסמכי מייל (channel 'email'), שנבדקים ב-92-notify.js
const notesOf = (env, id) => adminDb(env, async (db) => (await db.collection('notifications').where('orderId', '==', id).get()).docs.map((d) => d.data()).filter((n) => n.channel === 'site'));
// "תמונת מצב" של ההזמנה: המסמך, השורות, המחירים, היומן, ההודעות והקבצים המצורפים – להשוואה לפני ואחרי ניסיון שנדחה
async function snapshot(env, id) {
  return adminDb(env, async (db) => {
    const sub = async (n) => (await db.collection(`orders/${id}/${n}`).get()).docs.map((d) => [d.id, d.data()]).sort();
    const o = await db.doc('orders/' + id).get();
    const n = await db.collection('notifications').where('orderId', '==', id).get();
    const v = await db.doc('products/pA/product_variants/v1').get();
    return JSON.stringify({ o: o.data(), items: await sub('order_items'), pricing: await sub('order_pricing'), events: await sub('order_events'), att: await sub('attachments'), notes: n.size, variant: v.data() });
  });
}
const putPhoto = (env, p, type) => env.withSecurityRulesDisabled((c) => new Promise((ok, no) => c.storage().ref(p).put(new Uint8Array([255, 216, 255]), { contentType: type || 'image/jpeg' }).then(ok, no)));

// איך מפעילים כל פעולה (פונקציה וקלט), ובאיזה סוג הזמנה
const ACTIONS = {
  claim:           { fn: 'claimOrder', kind: 'pickup', data: (id) => ({ orderId: id, estimatedDate: EST() }) },
  mark_item:       { fn: 'markItem', kind: 'pickup', data: (id) => ({ orderId: id, itemId: 'i1', mark: 'ok' }) },
  start_packing:   { fn: 'changeStatus', kind: 'pickup', data: (id) => ({ orderId: id, action: 'start_packing' }) },
  finish_packing:  { fn: 'changeStatus', kind: 'pickup', data: (id) => ({ orderId: id, action: 'finish_packing' }) },
  load:            { fn: 'changeStatus', kind: 'delivery', data: (id) => ({ orderId: id, action: 'load' }) },
  deliver:         { fn: 'changeStatus', kind: 'delivery', photo: true, data: (id) => ({ orderId: id, action: 'deliver', photoPath: `orders/${id}/delivery/p.jpg` }) },
  picked_up:       { fn: 'changeStatus', kind: 'pickup', data: (id) => ({ orderId: id, action: 'picked_up' }) },
  delivery_failed: { fn: 'changeStatus', kind: 'delivery', data: (id) => ({ orderId: id, action: 'delivery_failed', note: 'אין מענה בדלת' }) },
  cancel:          { fn: 'changeStatus', kind: 'pickup', data: (id) => ({ orderId: id, action: 'cancel' }) },
  // שלב 2.13: שינוי צפי אספקה (הסטטוס לא משתנה)
  update_estimate: { fn: 'changeStatus', kind: 'pickup', data: (id) => ({ orderId: id, action: 'update_estimate', estimatedDate: dayPlus(5) }) },
};
// כיסוי: כל זוג (פעולה, סטטוס) שנבדק – כולל confirm_stock (טבלה) ו-complete (משימה מתוזמנת)
const COVER = new Set();
// א7: מעברי גשר הסטטוס מהאפליקציה (lib/appStatus.js) – רק התפקיד 'app'. הבדיקה המלאה (חיוב, מייל, ביטול) – 113-app-status.js
const APP_ACTIONS = ['app_packing', 'app_ready', 'app_out', 'app_delivered', 'app_completed'];

describe('שלב 2.1 – טבלת המעברים (בדיקה טהורה, בלי מסד)', () => {
  it('הטבלה אחת ושלמה: 10 סטטוסים; כל פעולה מגיעה מסטטוסים קיימים לסטטוס קיים; עובד לא מבטל; complete רק למערכת', () => {
    assert.deepEqual(OF0.STATUSES, STATUSES);
    assert.deepEqual(Object.keys(OF0.TRANSITIONS).sort(), [...Object.keys(ACTIONS), 'confirm_stock', 'complete', ...APP_ACTIONS].sort());
    for (const [a, t] of Object.entries(OF0.TRANSITIONS)) {
      assert.ok(t.from.length && t.from.every((s) => STATUSES.includes(s)), a);
      assert.ok(t.to === null || STATUSES.includes(t.to), a);
      assert.ok(['customer', 'staff', 'manager'].includes(t.visibility), a);
      if (t.notify) assert.ok(OF0.NOTIFY_KINDS.includes(t.notify), a);
    }
    assert.deepEqual(OF0.TRANSITIONS.cancel.roles, ['manager']);
    assert.deepEqual(OF0.TRANSITIONS.complete.roles, ['system']);
  });
  it('confirm_stock ("יש הכול", שלב 2.2) × 10 סטטוסים: מותר רק מ"בבדיקת מלאי", לעובד ולמנהל; חסום כשממתינים לאישור לקוח', () => {
    for (const s of STATUSES) {
      for (const role of ['employee', 'manager']) {
        const run = () => OF0.checkTransition('confirm_stock', { status: s, fulfillment: 'pickup', hold: null }, role);
        if (s === 'stock_check') assert.equal(run().to, 'awaiting_packing');
        else assert.throws(run, (e) => e.details.reason === 'bad-transition');
      }
      COVER.add(`confirm_stock|${s}`);
    }
    assert.throws(() => OF0.checkTransition('confirm_stock', { status: 'stock_check', hold: 'awaiting_customer_approval' }, 'employee'), (e) => e.details.reason === 'on-hold');
    assert.throws(() => OF0.checkTransition('confirm_stock', { status: 'stock_check', hold: null }, 'system'), (e) => e.details.reason === 'role-not-allowed');
    assert.throws(() => OF0.checkTransition('nope', { status: 'stock_check' }, 'manager'), (e) => e.details.reason === 'unknown-action');
  });
  it('א7: מעברי הגשר מהאפליקציה × 10 סטטוסים: רק התפקיד app, רק מהסטטוסים שבטבלה, סוג מסירה נכון, חסום כשממתינים; עובד ומנהל – נחסמים', () => {
    const EXP = {
      app_packing: { from: ['received', 'stock_check', 'awaiting_packing'], to: 'packing' },
      app_ready: { from: ['received', 'stock_check', 'awaiting_packing', 'packing'], to: 'ready' },
      app_out: { from: ['ready'], to: 'out_for_delivery', f: 'delivery' },
      app_delivered: { from: ['ready', 'out_for_delivery'], to: 'delivered', f: 'delivery' },
      app_completed: { from: ['ready'], to: 'completed', f: 'pickup' },
    };
    for (const a of APP_ACTIONS) {
      const x = EXP[a];
      assert.deepEqual(OF0.TRANSITIONS[a].roles, ['app'], a);
      for (const s of STATUSES) {
        const f = x.f || 'pickup';
        const run = (role, o) => OF0.checkTransition(a, Object.assign({ status: s, fulfillment: f, hold: null }, o || {}), role);
        if (x.from.includes(s)) {
          assert.equal(run('app').to, x.to, `${a}/${s}`);
          assert.throws(() => run('app', { hold: 'payment_retry' }), (e) => e.details.reason === 'on-hold', `${a}/${s} hold`);
          if (x.f) assert.throws(() => run('app', { fulfillment: x.f === 'pickup' ? 'delivery' : 'pickup' }), (e) => e.details.reason === 'wrong-fulfillment', `${a}/${s} fulfillment`);
        } else assert.throws(() => run('app'), (e) => e.details.reason === 'bad-transition', `${a}/${s}`);
        for (const role of ['employee', 'manager', 'system']) assert.throws(() => run(role), (e) => e.code === 'permission-denied', `${a}/${s}/${role}`);
        COVER.add(`${a}|${s}`);
      }
    }
  });
});

describe('שלב 2.1 – מנוע הסטטוסים (אמולטור)', () => {
  let env;
  before(async () => {
    if (!process.env.FUNCTIONS_EMULATOR_HOST && !process.env.FIREBASE_EMULATOR_HUB) throw new Error('הבדיקות רצות רק בתוך האמולטור (npm test)');
    env = await H.getEnv();
  });
  beforeEach(async () => { await seed(env); });
  after(async () => {
    OF0.clock._set();
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ---------------- 1. כל זוג (סטטוס, פעולה) ----------------
  for (const [action, A] of Object.entries(ACTIONS)) {
    it(`${action} × 10 סטטוסים (עובד): מותר רק מ-${OF0.TRANSITIONS[action].from.length === 8 ? 'כל הפתוחים' : OF0.TRANSITIONS[action].from.join(', ')}; מעבר אסור נדחה ולא משנה כלום; מעבר מותר = רשומה אחת ביומן`, async () => {
      const ids = STATUSES.map((s) => ({ id: `m_${action}_${s}`, status: s, kind: A.kind }));
      await mkOrders(env, ids);
      if (A.photo) for (const o of ids) await putPhoto(env, `orders/${o.id}/delivery/p.jpg`);
      const t = OF0.TRANSITIONS[action];
      for (const o of ids) {
        const before = await snapshot(env, o.id);
        const r = await call(A.fn, 'u_emp', A.data(o.id));
        const allowed = action !== 'cancel' && t.from.includes(o.status);
        if (allowed) {
          assert.equal(r.status, 'OK', `${action}/${o.status}: ${r.message}`);
          const after = await docOf(env, 'orders/' + o.id);
          assert.equal(after.status, t.to === null ? o.status : t.to, `${action}/${o.status}`);
          const ev = await eventsOf(env, o.id);
          assert.equal(ev.length, 1, `${action}/${o.status}: בדיוק רשומה אחת ביומן`);
          assert.deepEqual([ev[0].fromStatus, ev[0].toStatus, ev[0].actorUid, ev[0].actorRole, ev[0].action], [o.status, after.status, 'u_emp', 'employee', action]);
          assert.ok(Date.parse(ev[0].at) > 0);
        } else {
          const expect = action === 'cancel' ? 'PERMISSION_DENIED' : 'FAILED_PRECONDITION';
          assert.equal(r.status, expect, `${action}/${o.status}: ${r.raw}`);
          assert.equal(await snapshot(env, o.id), before, `${action}/${o.status}: המסמך השתנה אחרי דחייה`);
        }
        COVER.add(`${action}|${o.status}`);
      }
    });
  }

  it('complete (אוטומטי) × 10 סטטוסים: רק "נמסרה" עוברת ל"הושלמה", ברשומה אחת של המערכת; השאר לא משתנים', async () => {
    const { OF, db } = inProcess();
    const ids = STATUSES.map((s) => ({ id: `c_${s}`, status: s }));
    await mkOrders(env, ids);
    const before = new Map();
    for (const o of ids) before.set(o.id, await snapshot(env, o.id));
    const r = await OF.runOrderFlowAlerts(db, Date.now());
    assert.equal(r.completed, 1);
    for (const o of ids) {
      if (o.status === 'delivered') {
        assert.equal((await docOf(env, 'orders/' + o.id)).status, 'completed');
        const ev = await eventsOf(env, o.id);
        assert.equal(ev.length, 1);
        assert.deepEqual([ev[0].fromStatus, ev[0].toStatus, ev[0].actorRole, ev[0].actorUid], ['delivered', 'completed', 'system', null]);
      } else assert.equal(await snapshot(env, o.id), before.get(o.id), o.status);
      COVER.add(`complete|${o.status}`);
    }
    // ריצה שנייה – בלי רשומה נוספת
    await OF.runOrderFlowAlerts(db, Date.now());
    assert.equal((await eventsOf(env, 'c_delivered')).length, 1);
  });

  it('המנהל: ביטול דרך changeStatus לא מבוצע (שלב 2.2, cancelOrder) – בכל 10 הסטטוסים, בלי שינוי', async () => {
    const ids = STATUSES.map((s) => ({ id: `x_${s}`, status: s }));
    await mkOrders(env, ids);
    for (const o of ids) {
      const before = await snapshot(env, o.id);
      const r = await call('changeStatus', 'u_mgr', { orderId: o.id, action: 'cancel' });
      assert.equal(r.status, 'FAILED_PRECONDITION'); assert.equal(r.reason, 'use-cancelOrder');
      assert.equal(await snapshot(env, o.id), before);
    }
    // ועובד – "רק מנהל" (גם כשההזמנה פתוחה וקיימת)
    const e = await call('changeStatus', 'u_emp', { orderId: 'x_received', action: 'cancel' });
    assert.equal(e.status, 'PERMISSION_DENIED'); assert.equal(e.reason, 'manager-only');
  });

  it('משלוח מול איסוף, ומצב המתנה: הועמס/נמסר/לא נמצא – רק במשלוח; נאסף – רק באיסוף; "ממתינה לאישור לקוח" עוצרת', async () => {
    await mkOrders(env, [
      { id: 'f_p_ready', status: 'ready', kind: 'pickup' }, { id: 'f_p_out', status: 'out_for_delivery', kind: 'pickup' },
      { id: 'f_d_ready', status: 'ready', kind: 'delivery' },
      { id: 'f_hold', status: 'awaiting_packing', extra: { hold: 'awaiting_customer_approval' } },
      { id: 'f_ok', status: 'awaiting_packing' },
    ]);
    await putPhoto(env, 'orders/f_p_out/delivery/p.jpg');
    const tries = [
      ['f_p_ready', { action: 'load' }], ['f_p_out', { action: 'deliver', photoPath: 'orders/f_p_out/delivery/p.jpg' }], ['f_p_out', { action: 'delivery_failed' }],
      ['f_d_ready', { action: 'picked_up' }], ['f_hold', { action: 'start_packing' }],
    ];
    for (const [id, d] of tries) {
      const before = await snapshot(env, id);
      const r = await call('changeStatus', 'u_emp', Object.assign({ orderId: id }, d));
      assert.equal(r.status, 'FAILED_PRECONDITION', `${id}/${d.action}`);
      assert.equal(r.reason, id === 'f_hold' ? 'on-hold' : 'wrong-fulfillment');
      assert.equal(await snapshot(env, id), before);
    }
    // תנאי קיום: אותה פעולה בלי המתנה – עוברת
    assert.equal((await call('changeStatus', 'u_emp', { orderId: 'f_ok', action: 'start_packing' })).status, 'OK');
  });

  // ---------------- 2. יומן שלא משנים ולא מוחקים ----------------
  it('order_events: רשומה קיימת (המנהל, העובד והלקוח קוראים אותה) – אף תפקיד לא יוצר, משנה או מוחק', async () => {
    await mkOrders(env, [{ id: 'ev1', status: 'received' }]);
    assert.equal((await call('claimOrder', 'u_emp', { orderId: 'ev1', estimatedDate: EST() })).status, 'OK');
    const ev = await adminDb(env, async (db) => (await db.collection('orders/ev1/order_events').where('action', '==', 'claim').get()).docs[0].id);
    const p = `orders/ev1/order_events/${ev}`;
    const ctx = (uid) => (uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext());
    // תנאי קיום: הרשומה קיימת ונקראת למורשים
    await assertSucceeds(ctx('u_mgr').firestore().doc(p).get());
    await assertSucceeds(ctx('u_emp').firestore().doc(p).get());
    await assertSucceeds(ctx('c_priv').firestore().doc(p).get());
    for (const uid of [null, 'u_out', 'c_priv', 'c_whl', 'c_off', 'u_off', 'u_emp', 'u_emp2', 'u_mgr']) {
      const db = ctx(uid).firestore();
      await assertFails(db.doc(p).update({ toStatus: 'cancelled' }));
      await assertFails(db.doc(p).set({ x: 1 }));
      await assertFails(db.doc(p).delete());
      await assertFails(db.collection('orders/ev1/order_events').doc('fake_' + (uid || 'g')).set({ type: 'status', toStatus: 'completed' }));
    }
    assert.equal((await eventsOf(env, 'ev1')).length, 1);
    assert.equal((await docOf(env, p)).toStatus, 'stock_check');
  });

  // ---------------- 3. "חסר" ← "אזל" באתר ----------------
  it('"חסר" על שורה: הצבע soldOut=true, soldOutSource=staff_missing מיד; גולש קורא "אזל" ולא יכול להזמין אותו; מי ובאיזו הזמנה – רק לצוות', async () => {
    await mkOrders(env, [{ id: 'mi1', status: 'stock_check' }]);
    const guest = env.unauthenticatedContext().firestore();
    // תנאי קיום: לפני הסימון הגולש רואה את הצבע כזמין, והצעת מחיר עליו עוברת
    assert.equal((await assertSucceeds(guest.doc('products/pA/product_variants/v1').get())).get('soldOut'), false);
    const q0 = await call('getCheckoutQuote', null, { items: [{ productId: 'pA', variantId: 'v1', packs: 1 }], fulfillment: 'pickup' });
    assert.equal(q0.status, 'OK', q0.message);
    const r = await call('markItem', 'u_emp', { orderId: 'mi1', itemId: 'i1', mark: 'missing' });
    assert.equal(r.status, 'OK', r.message);
    assert.deepEqual(r.result, { orderId: 'mi1', itemId: 'i1', stockStatus: 'missing', soldOutMarked: true, changed: true });
    const v = await assertSucceeds(guest.doc('products/pA/product_variants/v1').get());
    assert.equal(v.get('soldOut'), true); assert.equal(v.get('soldOutSource'), 'staff_missing');
    assert.equal((await assertSucceeds(guest.doc('products/pA').get())).get('soldOutAll'), true, 'לצלחת יש צבע אחד – כל המוצר אזל');
    const q1 = await call('getCheckoutQuote', null, { items: [{ productId: 'pA', variantId: 'v1', packs: 1 }], fulfillment: 'pickup' });
    assert.equal(q1.status, 'INVALID_ARGUMENT'); assert.match(q1.message, /אזל/);
    const line = await docOf(env, 'orders/mi1/order_items/i1');
    assert.deepEqual([line.stockStatus, line.markedSoldOut], ['missing', true]);
    assert.deepEqual(await docOf(env, 'products/pA/variant_internal/v1'), { soldOutBy: 'u_emp', soldOutOrderId: 'mi1' });
    await assertFails(guest.doc('products/pA/variant_internal/v1').get());
    const ev = await eventsOf(env, 'mi1');
    assert.equal(ev.length, 1); assert.equal(ev[0].type, 'item_mark'); assert.equal(ev[0].visibility, 'staff');
    // אותו סימון שוב – בלי רשומה נוספת. וי על שורה אחרת – רשומה אחת, והצבע שלה לא נוגע
    assert.equal((await call('markItem', 'u_emp', { orderId: 'mi1', itemId: 'i1', mark: 'missing' })).result.changed, false);
    assert.equal((await call('markItem', 'u_emp', { orderId: 'mi1', itemId: 'i2', mark: 'ok' })).result.stockStatus, 'ok');
    assert.equal((await eventsOf(env, 'mi1')).length, 2);
    assert.equal((await docOf(env, 'products/pB/product_variants/v1')).soldOut, false);
    // "חסר" בצבע אחד מתוך שניים: הצבע אזל, המוצר לא
    await mkOrders(env, [{ id: 'mi2', status: 'stock_check' }]);
    assert.equal((await call('markItem', 'u_emp', { orderId: 'mi2', itemId: 'i2', mark: 'missing' })).status, 'OK');
    assert.equal((await docOf(env, 'products/pB/product_variants/v1')).soldOut, true);
    assert.equal((await docOf(env, 'products/pB')).soldOutAll, false);
    // שורה שלא קיימת – נדחה בלי שינוי
    const before = await snapshot(env, 'mi2');
    assert.equal((await call('markItem', 'u_emp', { orderId: 'mi2', itemId: 'i9', mark: 'missing' })).status, 'NOT_FOUND');
    assert.equal(await snapshot(env, 'mi2'), before);
  });

  // ---------------- 4. מי רשאי ----------------
  it('גולש, מחובר בלי תפקיד, לקוח פרטי, סיטונאי, סיטונאי מושבת ועובד מושבת – נחסמים בכל 5 הפונקציות, בלי שינוי; עובד ומנהל מצליחים', async () => {
    await mkOrders(env, [{ id: 'r1', status: 'received' }, { id: 'r2', status: 'awaiting_packing' }, { id: 'r3', status: 'stock_check' }]);
    const CALLS = {
      claimOrder: { orderId: 'r1', estimatedDate: EST() }, markItem: { orderId: 'r3', itemId: 'i1', mark: 'ok' },
      changeStatus: { orderId: 'r2', action: 'start_packing' }, getMyHistory: {}, setCustomerActive: { customerUid: 'c_whl', active: false },
    };
    const before = { r1: await snapshot(env, 'r1'), r2: await snapshot(env, 'r2'), r3: await snapshot(env, 'r3'), c: JSON.stringify(await docOf(env, 'customers/c_whl')) };
    const outsiders = { guest: [null, 'UNAUTHENTICATED'], signedIn: ['u_out', 'PERMISSION_DENIED'], customerPrivate: ['c_priv', 'PERMISSION_DENIED'], wholesale: ['c_whl', 'PERMISSION_DENIED'], wholesaleDisabled: ['c_off', 'PERMISSION_DENIED'], disabledEmployee: ['u_off', 'PERMISSION_DENIED'] };
    let n = 0;
    for (const [fn, data] of Object.entries(CALLS)) {
      for (const [role, [uid, expect]] of Object.entries(outsiders)) {
        const r = await call(fn, uid, data);
        assert.equal(r.status, expect, `${fn}/${role}: ${r.raw}`);
        if (role === 'disabledEmployee') assert.equal(r.reason, 'staff-disabled');
        assert.ok(!/T-r1|ישראלה|רחוב הבדיקה/.test(r.raw), 'לא נחשף מידע');
        n++;
      }
    }
    assert.equal(n, 30);
    assert.equal(await snapshot(env, 'r1'), before.r1); assert.equal(await snapshot(env, 'r2'), before.r2); assert.equal(await snapshot(env, 'r3'), before.r3);
    assert.equal(JSON.stringify(await docOf(env, 'customers/c_whl')), before.c);
    // עובד שהושבת אחרי שעבד – נחסם כבר בקריאה הבאה
    assert.equal((await call('claimOrder', 'u_emp', CALLS.claimOrder)).status, 'OK');
    await adminDb(env, (db) => db.doc('staff/u_emp').update({ active: false }));
    const off = await call('changeStatus', 'u_emp', CALLS.changeStatus);
    assert.equal(off.status, 'PERMISSION_DENIED'); assert.equal(off.reason, 'staff-disabled');
    assert.equal(await snapshot(env, 'r2'), before.r2);
    // תנאי קיום: עובד פעיל אחר ומנהל – מצליחים
    assert.equal((await call('changeStatus', 'u_emp2', CALLS.changeStatus)).status, 'OK');
    assert.equal((await call('markItem', 'u_mgr', CALLS.markItem)).status, 'OK');
    assert.equal((await call('getMyHistory', 'u_emp2', {})).status, 'OK');
    // setCustomerActive – מנהל בלבד; עובד פעיל נחסם
    const emp = await call('setCustomerActive', 'u_emp2', CALLS.setCustomerActive);
    assert.equal(emp.status, 'PERMISSION_DENIED'); assert.equal(emp.reason, 'not-manager');
    assert.equal((await call('setCustomerActive', 'u_mgr', CALLS.setCustomerActive)).status, 'OK');
  });

  it('setCustomerActive: מנהל משבית סיטונאי (נרשם ביומן) – הסיטונאי לא שולח הזמנה; החזרה – שוב מזמין; לקוח פרטי – לא כאן', async () => {
    const ORDER = { items: [{ productId: 'pA', variantId: 'v1', packs: 1 }], fulfillment: 'pickup', contact: { name: 'דמו', phone: '050-0000000', email: 'whl-flow@example.invalid' }, installments: 1, termsAccepted: true };
    // תנאי קיום: הסיטונאי מזמין לפני ההשבתה
    assert.equal((await call('createOrder', 'c_whl', ORDER)).status, 'OK');
    const r = await call('setCustomerActive', 'u_mgr', { customerUid: 'c_whl', active: false });
    assert.deepEqual(r.result, { customerUid: 'c_whl', active: false, changed: true });
    assert.equal((await docOf(env, 'customers/c_whl')).active, false);
    const blocked = await call('createOrder', 'c_whl', ORDER);
    assert.equal(blocked.status, 'FAILED_PRECONDITION'); assert.equal(blocked.reason, 'wholesale-disabled');
    const log = await adminDb(env, async (db) => (await db.collection('audit_log').where('target', '==', 'customers/c_whl').get()).docs.map((d) => d.data()));
    assert.equal(log.length, 1); assert.deepEqual([log[0].action, log[0].actorUid, log[0].before.active, log[0].after.active], ['customer_active', 'u_mgr', true, false]);
    assert.equal((await call('setCustomerActive', 'u_mgr', { customerUid: 'c_whl', active: false })).result.changed, false);
    assert.equal((await call('setCustomerActive', 'u_mgr', { customerUid: 'c_whl', active: true })).result.active, true);
    assert.equal((await call('createOrder', 'c_whl', ORDER)).status, 'OK');
    assert.equal((await call('setCustomerActive', 'u_mgr', { customerUid: 'c_priv', active: false })).status, 'NOT_FOUND');
    assert.equal((await call('setCustomerActive', 'u_mgr', { customerUid: 'c_whl', active: 'no' })).status, 'INVALID_ARGUMENT');
  });

  // ---------------- 5. "ההיסטוריה שלי" ----------------
  it('getMyHistory: רק ההזמנות שהעובד טיפל בהן, בלי שם, כתובת, טלפון ומייל (והם באמת במסד); גם אחרי "הושלמה"', async () => {
    await mkOrders(env, [{ id: 'h1', status: 'received', kind: 'delivery' }, { id: 'h2', status: 'received', kind: 'delivery' }, { id: 'h3', status: 'received' }]);
    // תנאי קיום: ההזמנות כוללות שם, כתובת, טלפון ומייל במסד
    const raw = await docOf(env, 'orders/h1');
    assert.equal(raw.contact.name, CONTACT.name); assert.equal(raw.address.street, ADDRESS.street); assert.equal(raw.contact.phone, CONTACT.phone);
    assert.equal((await call('claimOrder', 'u_emp', { orderId: 'h1', estimatedDate: EST() })).status, 'OK');
    assert.equal((await call('markItem', 'u_emp', { orderId: 'h1', itemId: 'i1', mark: 'ok' })).status, 'OK');
    assert.equal((await call('claimOrder', 'u_emp2', { orderId: 'h2', estimatedDate: EST() })).status, 'OK');
    const r = await call('getMyHistory', 'u_emp', {});
    assert.equal(r.status, 'OK', r.message);
    assert.deepEqual(r.result.orders.map((o) => o.orderId), ['h1']);
    const h = r.result.orders[0];
    assert.deepEqual(Object.keys(h).sort(), ['actions', 'date', 'orderId', 'orderNumber', 'status']);
    assert.deepEqual([h.orderNumber, h.status, h.date], ['T-h1', 'stock_check', '2026-10-30']);
    assert.deepEqual(h.actions.map((a) => a.action).sort(), ['claim', 'mark_item']);
    for (const secret of [CONTACT.name, CONTACT.phone, CONTACT.email, ADDRESS.street, ADDRESS.city, '7654321']) assert.ok(!r.raw.includes(secret), 'נחשף: ' + secret);
    assert.ok(!/"(contact|address|phone|email|name|street|city|total|subtotal|shippingFee)"/.test(r.raw), r.raw);
    const r2 = await call('getMyHistory', 'u_emp2', {});
    assert.deepEqual(r2.result.orders.map((o) => o.orderId), ['h2']);
    assert.deepEqual((await call('getMyHistory', 'u_mgr', {})).result.orders, []);
    // אחרי "הושלמה": העובד כבר לא קורא את ההזמנה ישירות, אבל היא עדיין בהיסטוריה שלו (בלי פרטים)
    await adminDb(env, (db) => db.doc('orders/h1').update({ status: 'delivered' }));
    const emp = env.authenticatedContext('u_emp', { email: 'u_emp@example.invalid' }).firestore();
    await assertSucceeds(emp.doc('orders/h1').get()); // תנאי קיום: בהזמנה פתוחה – קורא
    const { OF, db } = inProcess();
    await OF.runOrderFlowAlerts(db, Date.now());
    await assertFails(emp.doc('orders/h1').get());
    await assertFails(emp.doc('orders/h1/order_items/i1').get());
    await assertSucceeds(env.authenticatedContext('u_mgr', { email: 'u_mgr@example.invalid' }).firestore().doc('orders/h1').get());
    const r3 = await call('getMyHistory', 'u_emp', {});
    assert.equal(r3.result.orders[0].status, 'completed');
    assert.equal((await call('getMyHistory', 'u_emp', { limit: 0 })).status, 'INVALID_ARGUMENT');
    assert.equal((await call('getMyHistory', 'u_emp', { uid: 'u_emp2' })).status, 'INVALID_ARGUMENT');
  });

  // ---------------- 6. איסוף: תזכורת ו-pickup_overdue בזמן מדומה ----------------
  it('איסוף: holdUntil = "סיימתי" + יומיים; תזכורת 12 שעות לפני – פעם אחת בלבד גם אחרי שתי ריצות של scheduledAlerts; אחרי יומיים – pickup_overdue פעם אחת', async () => {
    const { CO, db } = inProcess();
    await mkOrders(env, [{ id: 'pk1', status: 'packing' }]);
    assert.equal((await call('changeStatus', 'u_emp', { orderId: 'pk1', action: 'finish_packing' })).status, 'OK');
    const o = await docOf(env, 'orders/pk1');
    const ready = Date.parse(o.readyAt);
    assert.equal(Date.parse(o.holdUntil) - ready, 2 * 86400000, 'holdUntil = readyAt + 2 ימים');
    assert.equal(o.pickupReminderSentAt, null);
    const H_ = 3600000;
    const kinds = async () => (await notesOf(env, 'pk1')).map((n) => n.kind).sort();
    // יום אחד אחרי – כלום
    let r = await CO.runScheduledAlerts(ready + 24 * H_);
    assert.deepEqual(r.flow, { completed: 0, pickupReminders: 0, pickupOverdue: 0, skipped: 0, errors: 0 }); // skipped / errors – נוספו בשלב 2.2
    // 12 שעות לפני הסוף (36 שעות) – תזכורת. שתי ריצות ברצף, ועוד אחת שעה אחר כך – עדיין תזכורת אחת
    r = await CO.runScheduledAlerts(ready + 36 * H_);
    assert.equal(r.flow.pickupReminders, 1);
    r = await CO.runScheduledAlerts(ready + 36 * H_);
    assert.equal(r.flow.pickupReminders, 0);
    await CO.runScheduledAlerts(ready + 37 * H_);
    assert.deepEqual(await kinds(), ['pickup_reminder', 'status_ready']);
    const rem = (await notesOf(env, 'pk1')).find((n) => n.kind === 'pickup_reminder');
    assert.deepEqual([rem.channel, rem.state, rem.customerUid, rem.orderId], ['site', 'site_only', 'c_priv', 'pk1']);
    assert.equal((await docOf(env, 'orders/pk1')).pickupReminderSentAt, new Date(ready + 36 * H_).toISOString());
    // דקה לפני היומיים – עדיין לא overdue
    await CO.runScheduledAlerts(ready + 48 * H_ - 60000);
    assert.equal((await docOf(env, 'orders/pk1')).hold, null);
    // אחרי יומיים – pickup_overdue, התראה אחת למנהל; שתי ריצות נוספות – בלי כפילות
    r = await CO.runScheduledAlerts(ready + 48 * H_ + 60000);
    assert.equal(r.flow.pickupOverdue, 1);
    await CO.runScheduledAlerts(ready + 48 * H_ + 60000);
    await CO.runScheduledAlerts(ready + 72 * H_);
    assert.equal((await docOf(env, 'orders/pk1')).hold, 'pickup_overdue');
    assert.deepEqual(await kinds(), ['pickup_overdue', 'pickup_reminder', 'status_ready']);
    const od = (await notesOf(env, 'pk1')).find((n) => n.kind === 'pickup_overdue');
    assert.deepEqual([od.to, od.customerUid], ['manager', null]);
    const ev = (await eventsOf(env, 'pk1')).map((e) => e.action).sort();
    assert.deepEqual(ev, ['finish_packing', 'pickup_overdue', 'pickup_reminder']);
    // הלקוח הגיע באיחור: "נאסף" מבטל את ההמתנה
    const p = await call('changeStatus', 'u_emp', { orderId: 'pk1', action: 'picked_up' });
    assert.equal(p.status, 'OK', p.message);
    const after = await docOf(env, 'orders/pk1');
    assert.deepEqual([after.status, after.hold], ['delivered', null]);
  });

  it('המשימה המתוזמנת קוראת מחדש לפני כתיבה: הזמנה שנאספה בינתיים לא מסומנת pickup_overdue; הזמנה במשלוח לא מקבלת תזכורת', async () => {
    const { CO, OF, db } = inProcess();
    const past = new Date(Date.now() - 3 * 86400000).toISOString();
    await mkOrders(env, [
      { id: 'st1', status: 'ready', extra: { readyAt: past, holdUntil: past, pickupReminderSentAt: null } },
      { id: 'st2', status: 'ready', kind: 'delivery', extra: { readyAt: past, holdUntil: past } },
    ]);
    // תנאי קיום: לפי המצב שנקרא – st1 צריכה להיות overdue
    assert.equal(OF.pickupPlan(await docOf(env, 'orders/st1'), Date.now(), { holdDays: 2, reminderHours: 12 }), 'overdue');
    // הלקוח אסף רגע לפני הריצה
    assert.equal((await call('changeStatus', 'u_emp', { orderId: 'st1', action: 'picked_up' })).status, 'OK');
    const r = await CO.runScheduledAlerts(Date.now());
    assert.equal(r.flow.pickupOverdue, 0);
    assert.equal(r.flow.completed, 1);
    const s1 = await docOf(env, 'orders/st1');
    assert.deepEqual([s1.status, s1.hold], ['completed', null]);
    assert.equal((await docOf(env, 'orders/st2')).hold, null);
    assert.equal((await notesOf(env, 'st2')).length, 0);
  });

  // ---------------- 7. claimOrder: צפי, משלוח ידני, זמן איסוף ----------------
  it('claimOrder: צפי אספקה חובה; ירושלים – מחיר משלוח חובה (רק ב-order_pricing, הסכום מחושב מחדש); באזור רגיל – אסור; זמן איסוף רק באיסוף', async () => {
    await mkOrders(env, [{ id: 'cl1', status: 'received', kind: 'manual' }, { id: 'cl2', status: 'received', kind: 'delivery' }, { id: 'cl3', status: 'received' }]);
    const bad = [
      ['cl3', {}], ['cl3', { estimatedDate: '2026-02-30' }], ['cl3', { estimatedDate: dayPlus(-2) }], ['cl3', { estimatedDate: EST(), x: 1 }],
      ['cl1', { estimatedDate: EST() }], ['cl1', { estimatedDate: EST(), shippingFee: -5 }], ['cl1', { estimatedDate: EST(), shippingFee: 'abc' }],
      ['cl2', { estimatedDate: EST(), shippingFee: 30 }], ['cl2', { estimatedDate: EST(), pickupSlot: { date: EST(), start: '10:00' } }],
      ['cl3', { estimatedDate: EST(), pickupSlot: { date: EST(), start: '25:00' } }],
    ];
    for (const [id, d] of bad) {
      const before = await snapshot(env, id);
      const r = await call('claimOrder', 'u_emp', Object.assign({ orderId: id }, d));
      assert.equal(r.status, 'INVALID_ARGUMENT', `${id} ${JSON.stringify(d)}: ${r.raw}`);
      assert.equal(await snapshot(env, id), before);
    }
    const r1 = await call('claimOrder', 'u_emp', { orderId: 'cl1', estimatedDate: EST(), shippingFee: 35.5 });
    assert.equal(r1.status, 'OK', r1.message);
    const p1 = await docOf(env, 'orders/cl1/order_pricing/main');
    assert.deepEqual([p1.shippingFee, p1.total, p1.shippingFeeSetBy, p1.subtotal], [35.5, 285.5, 'u_emp', 250]);
    const o1 = await docOf(env, 'orders/cl1');
    assert.deepEqual([o1.status, o1.estimatedDate], ['stock_check', EST()]);
    assert.ok(!('shippingFee' in o1) && !('total' in o1), 'סכום לא נכתב למסמך ההזמנה');
    const ev = (await eventsOf(env, 'cl1'))[0];
    assert.deepEqual(ev.data, { estimatedDate: EST(), pickupSlot: null, shippingFeeSet: true });
    assert.equal((await call('claimOrder', 'u_emp', { orderId: 'cl2', estimatedDate: EST() })).status, 'OK');
    assert.equal((await docOf(env, 'orders/cl2/order_pricing/main')).shippingFee, 0);
    const r3 = await call('claimOrder', 'u_emp', { orderId: 'cl3', estimatedDate: EST(), pickupSlot: { date: dayPlus(4), start: '17:30' } });
    assert.equal(r3.status, 'OK', r3.message);
    const o3 = await docOf(env, 'orders/cl3');
    assert.deepEqual([o3.pickupSlot, o3.pickupSlotStatus], [{ date: dayPlus(4), start: '17:30' }, 'confirmed']);
    assert.deepEqual((await notesOf(env, 'cl3')).map((n) => n.kind), ['status_stock_check']);
    // פעם שנייה – כבר לא "התקבלה"
    assert.equal((await call('claimOrder', 'u_emp2', { orderId: 'cl3', estimatedDate: EST() })).status, 'FAILED_PRECONDITION');
    assert.equal((await call('claimOrder', 'u_emp', { orderId: 'nope', estimatedDate: EST() })).status, 'NOT_FOUND');
  });

  // ---------------- 8. מסירה עם צילום, ומסירה חוזרת ----------------
  it('נמסר: בלי צילום / צילום שלא הועלה / קובץ שאינו תמונה / נתיב של הזמנה אחרת – נדחה; עם צילום – קובץ מצורף שהלקוח רואה. לא נמצא ← מוכנה ← הועמס שוב', async () => {
    await mkOrders(env, [{ id: 'dl1', status: 'out_for_delivery', kind: 'delivery' }, { id: 'dl2', status: 'out_for_delivery', kind: 'delivery' }]);
    await putPhoto(env, 'orders/dl1/delivery/doc.pdf', 'application/pdf');
    await putPhoto(env, 'orders/dl2/delivery/p.jpg');
    const bad = [
      [{ action: 'deliver' }, 'INVALID_ARGUMENT'], [{ action: 'deliver', photoPath: 'orders/dl1/delivery/none.jpg' }, 'NOT_FOUND'],
      [{ action: 'deliver', photoPath: 'orders/dl1/delivery/doc.pdf' }, 'INVALID_ARGUMENT'], [{ action: 'deliver', photoPath: 'orders/dl2/delivery/p.jpg' }, 'INVALID_ARGUMENT'],
      [{ action: 'deliver', photoPath: 'orders/dl1/delivery/../x.jpg' }, 'INVALID_ARGUMENT'], [{ action: 'load', photoPath: 'orders/dl1/delivery/p.jpg' }, 'INVALID_ARGUMENT'],
    ];
    for (const [d, expect] of bad) {
      const before = await snapshot(env, 'dl1');
      const r = await call('changeStatus', 'u_emp', Object.assign({ orderId: 'dl1' }, d));
      assert.equal(r.status, expect, JSON.stringify(d) + ' ' + r.raw);
      assert.equal(await snapshot(env, 'dl1'), before);
    }
    // לא נמצא במסירה ← מוכנה; הועמס שוב; נמסר עם צילום
    const f = await call('changeStatus', 'u_emp', { orderId: 'dl1', action: 'delivery_failed', note: 'אין מענה' });
    assert.deepEqual(f.result, { orderId: 'dl1', from: 'out_for_delivery', to: 'ready' });
    const fe = (await eventsOf(env, 'dl1'))[0];
    assert.deepEqual([fe.visibility, fe.data.reason, fe.data.note], ['staff', 'customer_not_found', 'אין מענה']);
    assert.equal((await call('changeStatus', 'u_emp', { orderId: 'dl1', action: 'load' })).status, 'OK');
    await putPhoto(env, 'orders/dl1/delivery/p.jpg');
    const ok = await call('changeStatus', 'u_emp2', { orderId: 'dl1', action: 'deliver', photoPath: 'orders/dl1/delivery/p.jpg' });
    assert.equal(ok.status, 'OK', ok.message);
    const atts = await adminDb(env, async (db) => (await db.collection('orders/dl1/attachments').get()).docs.map((d) => ({ id: d.id, ...d.data() })));
    assert.equal(atts.length, 1);
    assert.deepEqual([atts[0].kind, atts[0].storagePath], ['delivery', 'orders/dl1/delivery/p.jpg']);
    await assertSucceeds(env.authenticatedContext('c_priv', { email: 'c_priv@example.invalid' }).firestore().doc(`orders/dl1/attachments/${atts[0].id}`).get());
    const evs = await eventsOf(env, 'dl1');
    assert.equal(evs.length, 3);
    assert.equal(evs.find((e) => e.action === 'deliver').data.attachmentId, atts[0].id);
    assert.equal((await docOf(env, 'orders/dl1')).status, 'delivered');
  });

  // ---------------- 9. "וו" ההודעה וזרימה מלאה ----------------
  it('זרימה מלאה (איסוף): התקבלה ← בדיקת מלאי ← (2.2) ← באריזה ← מוכנה ← נמסרה ← הושלמה; הודעה אחת באזור האישי לכל שלב ללקוח', async () => {
    const { OF, db } = inProcess();
    await mkOrders(env, [{ id: 'fl1', status: 'received' }]);
    const step = async (fn, d) => { const r = await call(fn, 'u_emp', Object.assign({ orderId: 'fl1' }, d)); assert.equal(r.status, 'OK', `${fn}: ${r.message}`); };
    await step('claimOrder', { estimatedDate: EST() });
    await step('markItem', { itemId: 'i1', mark: 'ok' });
    await step('markItem', { itemId: 'i2', mark: 'ok' });
    // "יש הכול" (confirmStock) נבנה בשלב 2.2 – כאן דרך applyTransition, אותה טבלה
    await db.runTransaction(async (tx) => {
      const ref = db.doc('orders/fl1'); const s = await tx.get(ref);
      OF.applyTransition(tx, ref, Object.assign({ id: s.id }, s.data()), 'confirm_stock', { uid: 'u_emp', role: 'employee' }, new Date().toISOString());
    });
    await step('changeStatus', { action: 'start_packing' });
    await step('changeStatus', { action: 'finish_packing' });
    await step('changeStatus', { action: 'picked_up' });
    await OF.runOrderFlowAlerts(db, Date.now());
    assert.equal((await docOf(env, 'orders/fl1')).status, 'completed');
    const ev = await eventsOf(env, 'fl1');
    assert.equal(ev.length, 8, 'claim + 2 סימונים + confirm_stock + 3 מעברים + complete');
    const notes = await notesOf(env, 'fl1');
    assert.deepEqual(notes.map((n) => n.kind).sort(), ['status_awaiting_packing', 'status_delivered', 'status_packing', 'status_ready', 'status_stock_check']);
    assert.ok(notes.every((n) => n.channel === 'site' && n.state === 'site_only' && n.customerUid === 'c_priv' && n.isDemo === true));
    // הלקוח קורא את ההודעות שלו, ולקוח אחר לא
    const id0 = await adminDb(env, async (d) => (await d.collection('notifications').where('orderId', '==', 'fl1').get()).docs.find((x) => x.get('channel') === 'site').id);
    await assertSucceeds(env.authenticatedContext('c_priv', { email: 'c_priv@example.invalid' }).firestore().doc('notifications/' + id0).get());
    await assertFails(env.authenticatedContext('c_whl', { email: 'c_whl@example.invalid' }).firestore().doc('notifications/' + id0).get());
    // הממשק: בלי order.id – נדחה; סוג לא מוכר – נדחה
    await assert.rejects(OF.notifyOrderEvent({ orderNumber: 'x' }, 'status_ready', { db }));
    await assert.rejects(OF.notifyOrderEvent({ id: 'fl1' }, 'bogus', { db }));
    // שלב 2.2: המקום השמור מומש (orderMoney.js, נבדק ב-89). קלט לא תקין – נדחה, בלי פנייה לספק
    await assert.rejects(OF.chargeOnStockConfirmed({ orderId: 'fl1', amount: 100, idempotencyKey: 'k', actorUid: 'u_emp', at: new Date().toISOString() }), (e) => e.code === 'invalid-argument');
  });

  // ---------------- 9ב. שלב 2.13: שינוי צפי אספקה או זמן איסוף ----------------
  it('שלב 2.13 – שינוי צפי: היסטוריה, רשומה אחת ביומן, הודעה אחת ומייל לא חיוני; אותו צפי שוב – בלי כלום; זמן איסוף רק באיסוף', async () => {
    const { db } = inProcess(); // רק לקריאת מסמכי המייל
    await mkOrders(env, [{ id: 'ue1', status: 'received', kind: 'delivery' }, { id: 'ue2', status: 'ready', kind: 'pickup' }]);
    // קלטתי עם צפי ראשון (תנאי קיום: יש צפי והיסטוריה של רשומה אחת)
    assert.equal((await call('claimOrder', 'u_emp', { orderId: 'ue1', estimatedDate: dayPlus(3) })).status, 'OK');
    const o0 = await docOf(env, 'orders/ue1');
    assert.equal(o0.estimatedDate, dayPlus(3)); assert.equal(o0.estimatedDateHistory.length, 1);
    const ev0 = (await eventsOf(env, 'ue1')).length;
    const mail0 = (await db.collection('notifications').where('orderId', '==', 'ue1').get()).docs.filter((d) => d.get('channel') === 'email').length;
    // שינוי הצפי
    const r = await call('changeStatus', 'u_emp', { orderId: 'ue1', action: 'update_estimate', estimatedDate: dayPlus(6) });
    assert.equal(r.status, 'OK', r.message);
    assert.deepEqual(r.result, { orderId: 'ue1', from: 'stock_check', to: 'stock_check', changed: true, estimatedDate: dayPlus(6), pickupSlot: null });
    const o1 = await docOf(env, 'orders/ue1');
    assert.equal(o1.status, 'stock_check'); assert.equal(o1.estimatedDate, dayPlus(6));
    assert.deepEqual(o1.estimatedDateHistory.map((h) => [h.date, h.by]), [[dayPlus(3), 'u_emp'], [dayPlus(6), 'u_emp']]);
    const ev = (await eventsOf(env, 'ue1')).filter((e) => e.action === 'update_estimate');
    assert.equal(ev.length, 1); assert.equal((await eventsOf(env, 'ue1')).length, ev0 + 1);
    assert.deepEqual([ev[0].type, ev[0].visibility, ev[0].actorUid, ev[0].data.estimatedDateBefore, ev[0].data.estimatedDate], ['estimate', 'customer', 'u_emp', dayPlus(3), dayPlus(6)]);
    const site = (await notesOf(env, 'ue1')).filter((n) => n.kind === 'estimate_changed');
    assert.equal(site.length, 1); assert.equal(site[0].customerUid, 'c_priv');
    const mails = (await db.collection('notifications').where('orderId', '==', 'ue1').get()).docs.map((d) => d.data()).filter((n) => n.channel === 'email');
    assert.equal(mails.length, mail0 + 1);
    const m = mails.find((n) => n.kind === 'estimate_changed');
    assert.ok(m, 'מייל estimate_changed'); assert.equal(m.essential, false); assert.equal(m.to, CONTACT.email);
    // אותו צפי שוב (לחיצה כפולה) – changed: false, בלי רשומה ובלי הודעה
    const same = await call('changeStatus', 'u_mgr', { orderId: 'ue1', action: 'update_estimate', estimatedDate: dayPlus(6) });
    assert.equal(same.status, 'OK'); assert.equal(same.result.changed, false);
    assert.equal((await eventsOf(env, 'ue1')).length, ev0 + 1);
    assert.equal((await notesOf(env, 'ue1')).filter((n) => n.kind === 'estimate_changed').length, 1);
    // מנהל משנה – מצליח
    assert.equal((await call('changeStatus', 'u_mgr', { orderId: 'ue1', action: 'update_estimate', estimatedDate: dayPlus(7) })).result.changed, true);
    assert.equal((await docOf(env, 'orders/ue1')).estimatedDateHistory.length, 3);
    // קלט לא תקין – נדחה בלי שינוי: תאריך עבר, תאריך לא קיים, בלי כלום, זמן איסוף במשלוח, צפי בפעולה אחרת, צילום/הערה
    const before = await snapshot(env, 'ue1');
    const bad = [
      [{ estimatedDate: dayPlus(-1) }, 'bad-estimated-date'], [{ estimatedDate: '2026-02-30' }, 'bad-estimated-date'], [{}, 'bad-estimated-date'],
      [{ pickupSlot: { date: dayPlus(4), start: '10:00' } }, 'bad-pickup-slot'], [{ estimatedDate: dayPlus(8), note: 'x' }, 'unknown-field'],
    ];
    for (const [d, reason] of bad) {
      const x = await call('changeStatus', 'u_emp', Object.assign({ orderId: 'ue1', action: 'update_estimate' }, d));
      assert.equal(x.status, 'INVALID_ARGUMENT', JSON.stringify(d)); assert.equal(x.reason, reason, JSON.stringify(d));
    }
    const other = await call('changeStatus', 'u_emp', { orderId: 'ue1', action: 'start_packing', estimatedDate: dayPlus(8) });
    assert.equal(other.status, 'INVALID_ARGUMENT'); assert.equal(other.reason, 'unknown-field');
    assert.equal(await snapshot(env, 'ue1'), before);
    // באיסוף: זמן איסוף חדש (בלי צפי) – נרשם ומאושר, רשומה אחת והודעה אחת
    const p = await call('changeStatus', 'u_emp', { orderId: 'ue2', action: 'update_estimate', pickupSlot: { date: dayPlus(2), start: '11:00' } });
    assert.equal(p.status, 'OK', p.message);
    const o2 = await docOf(env, 'orders/ue2');
    assert.deepEqual([o2.status, o2.pickupSlot, o2.pickupSlotStatus, o2.pickupSlotConfirmedBy, o2.estimatedDate], ['ready', { date: dayPlus(2), start: '11:00' }, 'confirmed', 'u_emp', null]);
    assert.equal(o2.estimatedDateHistory, undefined, 'רק זמן איסוף – ההיסטוריה של הצפי לא נוגעת');
    assert.equal((await eventsOf(env, 'ue2')).length, 1);
    assert.equal((await notesOf(env, 'ue2')).filter((n) => n.kind === 'estimate_changed').length, 1);
  });

  it('שלב 2.13 – שינוי צפי: גולש, לקוח, סיטונאי ועובד מושבת נחסמים בלי שינוי; ממתינה לאישור לקוח – נעצר; עובד ומנהל מצליחים', async () => {
    await mkOrders(env, [{ id: 'uw1', status: 'packing' }, { id: 'uw2', status: 'packing', extra: { hold: 'awaiting_customer_approval' } }]);
    const d = (id) => ({ orderId: id, action: 'update_estimate', estimatedDate: dayPlus(4) });
    const before = await snapshot(env, 'uw1');
    for (const [uid, st] of [[null, 'UNAUTHENTICATED'], ['u_out', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['c_whl', 'PERMISSION_DENIED'], ['c_off', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED']]) {
      const r = await call('changeStatus', uid, d('uw1'));
      assert.equal(r.status, st, String(uid));
    }
    assert.equal(await snapshot(env, 'uw1'), before);
    const beforeHold = await snapshot(env, 'uw2');
    const h = await call('changeStatus', 'u_emp', d('uw2'));
    assert.equal(h.status, 'FAILED_PRECONDITION'); assert.equal(h.reason, 'on-hold');
    assert.equal(await snapshot(env, 'uw2'), beforeHold);
    // תנאי קיום: אותה קריאה – עובד פעיל ומנהל מצליחים
    assert.equal((await call('changeStatus', 'u_emp', d('uw1'))).result.changed, true);
    assert.equal((await call('changeStatus', 'u_mgr', Object.assign(d('uw1'), { estimatedDate: dayPlus(9) }))).result.changed, true);
    assert.equal((await eventsOf(env, 'uw1')).length, 2);
  });

  it('שלב 2.13 – שינוי צפי במקביל: 6 קריאות זהות = שינוי אחד, רשומה אחת, הודעה אחת ומייל אחד; 2 צפיים שונים במקביל = 2 רשומות', async () => {
    const { db } = inProcess();
    await mkOrders(env, [{ id: 'up1', status: 'packing', kind: 'delivery' }, { id: 'up2', status: 'packing', kind: 'delivery' }]);
    const d = { orderId: 'up1', action: 'update_estimate', estimatedDate: dayPlus(5) };
    const rs = await Promise.all(Array.from({ length: 6 }, () => call('changeStatus', 'u_emp', d)));
    assert.ok(rs.every((r) => r.status === 'OK'), rs.map((r) => r.raw).join(' | '));
    assert.equal(rs.filter((r) => r.result.changed === true).length, 1, 'רק קריאה אחת משנה');
    assert.equal(rs.filter((r) => r.result.changed === false).length, 5);
    assert.equal((await eventsOf(env, 'up1')).length, 1);
    assert.equal((await docOf(env, 'orders/up1')).estimatedDateHistory.length, 1);
    const all = (await db.collection('notifications').where('orderId', '==', 'up1').get()).docs.map((x) => x.data()).filter((n) => n.kind === 'estimate_changed');
    assert.deepEqual(all.map((n) => n.channel).sort(), ['email', 'site'], 'הודעה אחת ומייל אחד');
    // שני צפיים שונים במקביל: שניהם נרשמים (הטרנזקציה חוזרת על עצמה ולא מאבדת שינוי)
    const two = await Promise.all([dayPlus(6), dayPlus(7)].map((e) => call('changeStatus', 'u_emp', { orderId: 'up2', action: 'update_estimate', estimatedDate: e })));
    assert.ok(two.every((r) => r.status === 'OK' && r.result.changed === true), two.map((r) => r.raw).join(' | '));
    assert.equal((await eventsOf(env, 'up2')).length, 2);
    const o = await docOf(env, 'orders/up2');
    assert.equal(o.estimatedDateHistory.length, 2);
    assert.ok([dayPlus(6), dayPlus(7)].includes(o.estimatedDate));
  });

  it('שלב 2.13 – שינוי צפי לפי שעון ישראל: ב-00:30 בישראל (22:30 UTC) "אתמול" נדחה ו"היום" עובר; ב-23:30 בישראל "היום" עובר', async () => {
    const { OF } = inProcess();
    const rq = (uid, data) => ({ auth: { uid, token: { email: uid + '@example.invalid' } }, data });
    const settle = async (p) => { try { return { ok: true, v: await p }; } catch (e) { return { ok: false, reason: e.details && e.details.reason }; } };
    await mkOrders(env, [{ id: 'tz1', status: 'awaiting_packing' }]);
    try {
      // 31.10.2026 00:30 בישראל = 30.10.2026 22:30 UTC (שעון חורף, UTC+2; המעבר לשעון חורף ב-25.10.2026)
      OF.clock._set(() => Date.parse('2026-10-30T22:30:00.000Z'));
      const before = await snapshot(env, 'tz1');
      const y = await settle(OF.changeStatus(rq('u_emp', { orderId: 'tz1', action: 'update_estimate', estimatedDate: '2026-10-30' })));
      assert.deepEqual([y.ok, y.reason], [false, 'bad-estimated-date'], 'ב-UTC זה עדיין 30.10, אבל בישראל כבר 31.10 – "אתמול"');
      assert.equal(await snapshot(env, 'tz1'), before);
      const t = await settle(OF.changeStatus(rq('u_emp', { orderId: 'tz1', action: 'update_estimate', estimatedDate: '2026-10-31' })));
      assert.ok(t.ok && t.v.changed === true, JSON.stringify(t));
      // 31.10.2026 23:30 בישראל = 31.10.2026 21:30 UTC: "היום" (31.10) עדיין מותר, ו-30.10 לא
      OF.clock._set(() => Date.parse('2026-10-31T21:30:00.000Z'));
      const p = await settle(OF.changeStatus(rq('u_emp', { orderId: 'tz1', action: 'update_estimate', estimatedDate: '2026-10-30' })));
      assert.equal(p.reason, 'bad-estimated-date');
      const t2 = await settle(OF.changeStatus(rq('u_emp', { orderId: 'tz1', action: 'update_estimate', pickupSlot: { date: '2026-10-31', start: '23:45' } })));
      assert.ok(t2.ok && t2.v.changed === true, JSON.stringify(t2));
    } finally { OF.clock._set(); }
  });

  // ---------------- 10. כיסוי ----------------
  it('כיסוי: כל 17 הפעולות × 10 הסטטוסים נבדקו (170 זוגות, כולל update_estimate של שלב 2.13 ו-5 מעברי הגשר של א7)', () => {
    const missing = [];
    for (const a of Object.keys(OF0.TRANSITIONS)) for (const s of STATUSES) if (!COVER.has(`${a}|${s}`)) missing.push(`${a}|${s}`);
    assert.deepEqual(missing, []);
    assert.equal(COVER.size, 170);
    console.log(`# שלב 2.1: זוגות (פעולה, סטטוס) שנבדקו: ${COVER.size}`);
  });
});
