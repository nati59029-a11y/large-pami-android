'use strict';
// שלב 1: בדיקות "אוסף × תפקיד × פעולה" לאוספי האתר והחנות, לפי permissions-matrix.json (החלק stage1).
// 7 תפקידים: גולש, לקוח פרטי, סיטונאי פעיל, סיטונאי מושבת, עובד מושבת, עובד פעיל, מנהל.
// לכל תא: "מותר" – הפעולה חייבת להצליח; "נחסם" – חייבת להיחסם (permission-denied).
// שאילתות נבדקות כמו שהאתר והאפליקציה יריצו אותן (כללי Firestore לא מסננים: שאילתה שעלולה להחזיר מסמך אסור נדחית כולה).
// באוספים הרגישים (sensitive) יש לכל קריאה "תנאי קיום": המסמך קיים, והמנהל מצליח לקרוא אותו – ורק אז בודקים את התפקיד.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const firebase = require('firebase/compat/app');
require('firebase/compat/firestore');
const matrix = require('./permissions-matrix.json');
const H = require('./helpers');

const M = matrix.stage1;
const UID = {
  guest: null, customerPrivate: 'c_priv', wholesale: 'c_whl', wholesaleDisabled: 'c_whl_off',
  disabledEmployee: 'u_off', employee: 'u_emp', manager: 'u_mgr',
};
const OTHER_C = 'c_whl2'; // לקוח אחר (סיטונאי פעיל נוסף)
const OPEN = ['pending_payment', 'received', 'stock_check', 'awaiting_packing', 'packing', 'ready', 'out_for_delivery', 'delivered'];
const DAY = 24 * 3600 * 1000;
const serverTime = () => firebase.firestore.FieldValue.serverTimestamp();

function ctx(env, role) {
  const uid = UID[role];
  return uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext();
}

// ---- נתוני הבדיקה: האוספים הקיימים (H.seed) + אוספי שלב 1 ----
async function seedStage1(env) {
  await H.seed(env);
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    const now = new Date();
    const cust = (uid, type, active) => b.set(db.doc('customers/' + uid), { type, name: 'דמו – ' + uid, email: uid + '@example.invalid', createdVia: 'manager', active });
    cust('c_priv', 'customer_private', true);
    cust('c_whl', 'customer_wholesale', true);
    cust(OTHER_C, 'customer_wholesale', true);
    cust('c_whl_off', 'customer_wholesale', false);
    const everyone = ['c_priv', 'c_whl', OTHER_C, 'c_whl_off', 'u_off', 'u_emp', 'u_emp2', 'u_mgr'];
    const customers = ['c_priv', 'c_whl', OTHER_C, 'c_whl_off'];
    // גם לצוות יש כאן מסמכים "משלו", כדי שבדיקות ה"שלו" של הצוות ייחסמו על מסמך קיים (ולא על מסמך שאינו קיים)
    for (const u of everyone) b.set(db.doc(`customers/${u}/favorites/f1`), { productId: 'p_on', variantId: 'v1', addedAt: now });
    b.set(db.doc('customer_sessions/s1'), { customerUid: 'c_priv', kind: 'device' });
    b.set(db.doc('categories/cat_on'), { name: 'דמו – פעילה', active: true, order: 1 });
    b.set(db.doc('categories/cat_off'), { name: 'דמו – כבויה', active: false, order: 2 });
    b.set(db.doc('products/p_on'), { name: 'דמו – פעיל', active: true, categoryId: 'cat_on', pricePrivate: 10, sortOrder: 1 });
    b.set(db.doc('products/p_off'), { name: 'דמו – כבוי', active: false, categoryId: 'cat_on', pricePrivate: 10, sortOrder: 2 });
    // בצבע: רק מה שהאתר צריך. מי סימן "אזל" ובאיזו הזמנה – ב-variant_internal (רק צוות)
    for (const p of ['p_on', 'p_off']) {
      b.set(db.doc(`products/${p}/product_variants/v1`), { colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: true, soldOutSource: 'staff_missing' });
      b.set(db.doc(`products/${p}/variant_internal/v1`), { soldOutBy: 'u_emp', soldOutOrderId: 'o_open_c_priv', restockedBy: null });
    }
    b.set(db.doc('quantity_rules/p_on'), { perGuest: 1 });
    b.set(db.doc('event_types/e1'), { name: 'דמו' });
    b.set(db.doc('inspirations/i_now'), { active: true, showFrom: new Date(now - DAY), showUntil: new Date(+now + DAY) });
    b.set(db.doc('inspirations/i_old'), { active: true, showFrom: new Date(now - 10 * DAY), showUntil: new Date(now - DAY) });
    b.set(db.doc('staging_items/s_on'), { active: true, name: 'דמו' });
    b.set(db.doc('staging_items/s_off'), { active: false, name: 'דמו' });
    b.set(db.doc('product_costs/p_on'), { cost: 4.5, assistantPriority: 0 });
    b.set(db.doc('wholesale_prices/p_on'), { price: 7.5 });
    for (const u of ['c_whl', OTHER_C, 'c_whl_off']) {
      b.set(db.doc('wholesale_terms/' + u), { discountPercent: 5, paymentTerms: 'card', active: true });
      b.set(db.doc(`wholesale_terms/${u}/prices/p_on`), { price: 6.9 });
    }
    for (const u of everyone) {
      b.set(db.doc(`carts/${u}/cart_items/ci_seed`), { productId: 'p_on', packs: 1 });
      b.set(db.doc(`carts/${u}/cart_items/ci_del`), { productId: 'p_on', packs: 1 });
      b.set(db.doc('table_designs/td_' + u), { ownerUid: u, guests: 10, tableShape: 'rect' });
      b.set(db.doc('table_designs/tddel_' + u), { ownerUid: u, guests: 10 });
      // === שלב 4.4 – התחלה === עיצוב עם צילום (השדות שהשרת כתב)
      for (const k of ['tdph_', 'tdph2_']) {
        b.set(db.doc('table_designs/' + k + u), { ownerUid: u, guests: 10, tableShape: 'rect', photoPath: `customer_tables/${k}${u}/photo_a.webp`, photoExpiresAt: '2099-01-01T00:00:00.000Z', corners: [{ points: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }] }] });
      }
      // === שלב 4.4 – סוף ===
    }
    // מסמכים "של הלקוח" – לכולם, כדי שגם החסימה של הצוות תיבדק על מסמך קיים
    for (const u of everyone) {
      b.set(db.doc('notifications/n_' + u), { customerUid: u, channel: 'site', content: 'דמו', readAt: null });
      b.set(db.doc('invoices/inv_' + u), { buyerUid: u, number: 1, total: 10 });
      b.set(db.doc('credits/cr_' + u), { customerUid: u, amount: 10 });
      b.set(db.doc('product_requests/pr_' + u), { customerUid: u, text: 'דמו', status: 'new' });
    }
    // הזמנות לפי החוזה (stage1.orderFieldContract): במסמכים שהעובד קורא אין מחיר ואין עלות.
    // המחירים ב-order_pricing, והעלות והרווח ב-order_costs.
    for (const u of everyone) {
      const type = u === 'c_priv' ? 'customer_private' : 'customer_wholesale';
      for (const [id, status] of [[`o_open_${u}`, 'received'], [`o_done_${u}`, 'completed']]) {
        b.set(db.doc('orders/' + id), {
          customerUid: u, customerType: type, status, orderNumber: '291026-0001', fulfillment: 'delivery', zoneId: 'beit_shemesh',
          contact: { name: 'דמו', phone: '050-0000000', email: u + '@example.invalid' }, address: { street: 'דמו 1', city: 'בית שמש' },
        });
        b.set(db.doc(`orders/${id}/order_items/it1`), { productId: 'p_on', variantId: 'v1', nameSnapshot: 'דמו – פעיל', colorSnapshot: 'לבן', packs: 3, stockStatus: 'pending' });
        b.set(db.doc(`orders/${id}/order_pricing/summary`), { subtotal: 20.7, shippingFee: 50, total: 70.7, installments: 1 });
        b.set(db.doc(`orders/${id}/order_pricing/it1`), { unitPrice: 6.9, priceSource: type === 'customer_private' ? 'private' : 'wholesale_personal', lineTotal: 20.7, discountPercent: 5 });
        b.set(db.doc(`orders/${id}/order_costs/main`), { lines: [{ itemId: 'it1', unitCost: 4.5 }], totalCost: 13.5, vatRate: 18, profit: 4.77 });
        b.set(db.doc(`orders/${id}/order_internal/main`), { staffNotes: 'פנימי', riskFlags: [] });
        b.set(db.doc(`orders/${id}/order_events/ev_c`), { type: 'status', visibility: 'customer' });
        b.set(db.doc(`orders/${id}/order_events/ev_s`), { type: 'missing', visibility: 'staff' });
        b.set(db.doc(`orders/${id}/order_events/ev_m`), { type: 'manual', visibility: 'manager' });
        b.set(db.doc(`orders/${id}/attachments/att_d`), { kind: 'delivery', storagePath: 'x' });
        b.set(db.doc(`orders/${id}/attachments/att_p`), { kind: 'packing', storagePath: 'x' });
        // === שלב 4.3 – התחלה === תמונת העיצוב ושורת סידור המקום (createOrder עם designId)
        b.set(db.doc(`orders/${id}/attachments/design`), { kind: 'design', designId: 'td_' + u, imagePath: `orders/${id}/design/design.png`, placeSettingText: 'סידור מקום: כוס – שמאל; מפיון – משולש, על הצלחת' });
        // === שלב 4.3 – סוף ===
      }
    }
    b.set(db.doc('payments/pay1'), { orderId: 'o_open_c_priv', status: 'authorized' });
    b.set(db.doc('invoice_counters/tax_invoice_receipt'), { next: 1, year: 2026 });
    b.set(db.doc('site_income_daily/2026-10-28'), { total: 0 });
    b.set(db.doc('credit_rules/r_on'), { active: true, type: 'amount', value: 10 });
    b.set(db.doc('credit_rules/r_off'), { active: false, type: 'amount', value: 10 });
    // === שלב 5.1 – התחלה ===
    b.set(db.doc('promotions/pr_on'), { name: 'דמו – מבצע', kind: 'percent', value: 10, scope: 'site', targetIds: [], customerTypes: ['customer_private'], validFrom: null, validUntil: null, active: true, isDemo: true });
    b.set(db.doc('promotions/pr_off'), { name: 'דמו – מבצע כבוי', kind: 'percent', value: 10, scope: 'site', targetIds: [], customerTypes: ['customer_private'], validFrom: null, validUntil: null, active: false, isDemo: true });
    b.set(db.doc('coupons/DEMO10'), { kind: 'percent', value: 10, validFrom: null, validUntil: null, maxUses: null, usedCount: 0, customerTypes: ['customer_private'], minOrderNet: null, active: true, isDemo: true });
    // === שלב 5.1 – סוף ===
    // === שלב 4.6 – התחלה ===
    b.set(db.doc('model_jobs/mj1'), { productId: 'p_on', variantId: 'v1', sourcePaths: [], status: 'ready_for_review', modelPath: 'models/pending/mj1/model.gltf', shapeKind: 'plate', reviewedBy: null, isDemo: true });
    // === שלב 4.6 – סוף ===
    b.set(db.doc('settings/public'), { siteMode: 'demo' });
    b.set(db.doc('settings/private'), { invoices: { vatRate: 18 } });
    b.set(db.doc('settings/manager'), { limits: { loginLinkDailyCap: 20 } });
    b.set(db.doc('audit_log/a1'), { action: 'דמו', at: now });
    for (const col of ['faqs', 'recipes']) {
      b.set(db.doc(`${col}/on`), { active: true, title: 'דמו' });
      b.set(db.doc(`${col}/off`), { active: false, title: 'דמו' });
    }
    b.set(db.doc('ai_conversations/c1'), { messages: [] });
    b.set(db.doc('ai_usage/2026-10'), { calls: 0 });
    b.set(db.doc('improvement_ideas/ii1'), { topic: 'site', text: 'דמו', status: 'new' });
    for (const u of everyone) b.set(db.doc('photo_jobs/pj_' + u), { uploadedBy: u, status: 'processing' });
    b.set(db.doc('recognition_jobs/rj1'), { status: 'pending_review' });
    b.set(db.doc('not_a_collection/x'), { x: 1 });
    await b.commit();
  });
}

let seq = 0;
const fresh = (p) => `${p}_${Date.now()}_${++seq}`;
// קריאה: { path } מאפשר לבדוק "תנאי קיום" לפני הבדיקה עצמה
const read = (path) => ({ path, run: (db) => db.doc(path).get() });

const OPS = {
  customers: {
    // לצוות אין מסמך ב-customers: הקריאה של "המסמך שלי" מותרת ומחזירה "לא קיים"
    'get-own':   (me) => ({ ...read(`customers/${me}`), mayNotExist: true }),
    'get-other': () => read(`customers/${OTHER_C}`),
    // כרטיסי הסיטונאים – כמו שהלשונית באפליקציה תשאל (עודכן 29.10, החלטת המשתמש)
    'list-wholesale': () => ({ run: (db) => db.collection('customers').where('type', '==', 'customer_wholesale').get() }),
    'list':      () => ({ run: (db) => db.collection('customers').get() }),
    'set-own':   (me) => ({ run: (db) => db.doc(`customers/${me}`).set({ type: 'customer_wholesale', active: true }) }),
  },
  'customers/{uid}/favorites': {
    'get-own':    (me) => read(`customers/${me}/favorites/f1`),
    'get-other':  () => read(`customers/${OTHER_C}/favorites/f1`),
    'create-own': (me) => ({ run: (db) => db.doc(`customers/${me}/favorites/${fresh('f')}`).set({ productId: 'p_on' }) }),
  },
  customer_sessions: {
    'get':    () => read('customer_sessions/s1'),
    'list':   () => ({ run: (db) => db.collection('customer_sessions').where('customerUid', '==', 'c_priv').get() }),
    'create': () => ({ run: (db) => db.doc('customer_sessions/' + fresh('s')).set({ customerUid: 'c_priv' }) }),
  },
  categories: {
    'get-active':     () => read('categories/cat_on'),
    'get-inactive':   () => read('categories/cat_off'),
    'list-active':    () => ({ run: (db) => db.collection('categories').where('active', '==', true).get() }),
    'list-no-filter': () => ({ run: (db) => db.collection('categories').get() }),
    'create':         () => ({ run: (db) => db.doc('categories/' + fresh('c')).set({ name: 'x', active: true }) }),
  },
  products: {
    'get-active':              () => read('products/p_on'),
    'get-inactive':            () => read('products/p_off'),
    'list-active':             () => ({ run: (db) => db.collection('products').where('active', '==', true).get() }),
    'list-active-by-category': () => ({ run: (db) => db.collection('products').where('active', '==', true).where('categoryId', '==', 'cat_on').orderBy('sortOrder').get() }),
    'list-no-filter':          () => ({ run: (db) => db.collection('products').where('categoryId', '==', 'cat_on').get() }),
    'update':                  () => ({ run: (db) => db.doc('products/p_on').update({ pricePrivate: 1 }) }),
    'create':                  () => ({ run: (db) => db.doc('products/' + fresh('p')).set({ name: 'x', active: true }) }),
  },
  'products/{productId}/product_variants': {
    'get-active-product':    () => read('products/p_on/product_variants/v1'),
    // כמו האתר (getVariants): כל הצבעים של מוצר
    'list-active-product':   () => ({ path: 'products/p_on/product_variants/v1', run: (db) => db.collection('products/p_on/product_variants').get() }),
    'get-inactive-product':  () => read('products/p_off/product_variants/v1'),
    'list-inactive-product': () => ({ path: 'products/p_off/product_variants/v1', run: (db) => db.collection('products/p_off/product_variants').get() }),
    'update-soldOut': () => ({ run: (db) => db.doc('products/p_on/product_variants/v1').update({ soldOut: true }) }),
  },
  'products/{productId}/variant_internal': {
    'get':    () => read('products/p_on/variant_internal/v1'),
    'list':   () => ({ path: 'products/p_on/variant_internal/v1', run: (db) => db.collection('products/p_on/variant_internal').get() }),
    'create': () => ({ run: (db) => db.doc('products/p_on/variant_internal/' + fresh('v')).set({ soldOutBy: 'x' }) }),
  },
  quantity_rules: {
    'get':    () => read('quantity_rules/p_on'),
    'create': () => ({ run: (db) => db.doc('quantity_rules/' + fresh('q')).set({ perGuest: 2 }) }),
  },
  event_types: {
    'get':    () => read('event_types/e1'),
    'create': () => ({ run: (db) => db.doc('event_types/' + fresh('e')).set({ name: 'x' }) }),
  },
  inspirations: {
    'get-shown-today': () => read('inspirations/i_now'),
    'get-ended':       () => read('inspirations/i_old'),
    'list-no-filter':  () => ({ run: (db) => db.collection('inspirations').get() }),
    'create':          () => ({ run: (db) => db.doc('inspirations/' + fresh('i')).set({ active: true }) }),
  },
  staging_items: {
    'get-active':     () => read('staging_items/s_on'),
    'get-inactive':   () => read('staging_items/s_off'),
    'list-active':    () => ({ run: (db) => db.collection('staging_items').where('active', '==', true).get() }),
    'list-no-filter': () => ({ run: (db) => db.collection('staging_items').get() }),
    'create':         () => ({ run: (db) => db.doc('staging_items/' + fresh('s')).set({ active: true }) }),
  },
  product_costs: {
    'get':  () => read('product_costs/p_on'),
    'list': () => ({ path: 'product_costs/p_on', run: (db) => db.collection('product_costs').get() }),
    'set':  () => ({ run: (db) => db.doc('product_costs/p_on').set({ cost: 0 }) }),
  },
  wholesale_prices: {
    'get':  () => read('wholesale_prices/p_on'),
    'list': () => ({ path: 'wholesale_prices/p_on', run: (db) => db.collection('wholesale_prices').get() }),
    'set':  () => ({ run: (db) => db.doc('wholesale_prices/p_on').set({ price: 0 }) }),
  },
  wholesale_terms: {
    // לגולש ולמי שאין לו תנאים: התנאים של הסיטונאי הפעיל c_whl (קיימים), כדי שתנאי הקיום יתקיים
    'get-own':   (me) => read(`wholesale_terms/${me && me.startsWith('c_whl') ? me : 'c_whl'}`),
    'get-other': () => read(`wholesale_terms/${OTHER_C}`),
    'list':      () => ({ path: `wholesale_terms/${OTHER_C}`, run: (db) => db.collection('wholesale_terms').get() }),
    'set-own':   (me) => ({ run: (db) => db.doc(`wholesale_terms/${me}`).set({ discountPercent: 90 }) }),
  },
  'wholesale_terms/{customerUid}/prices': {
    'get-own':    (me) => read(`wholesale_terms/${me && me.startsWith('c_whl') ? me : 'c_whl'}/prices/p_on`),
    'list-own':   (me) => {
      const u = me && me.startsWith('c_whl') ? me : 'c_whl';
      return { path: `wholesale_terms/${u}/prices/p_on`, run: (db) => db.collection(`wholesale_terms/${u}/prices`).get() };
    },
    'get-other':  () => read(`wholesale_terms/${OTHER_C}/prices/p_on`),
    'list-other': () => ({ path: `wholesale_terms/${OTHER_C}/prices/p_on`, run: (db) => db.collection(`wholesale_terms/${OTHER_C}/prices`).get() }),
    'set-own':    (me) => ({ run: (db) => db.doc(`wholesale_terms/${me}/prices/p_on`).set({ price: 0 }) }),
  },
  'carts/{uid}/cart_items': {
    'read-own':                   (me) => read(`carts/${me}/cart_items/ci_seed`),
    'read-other':                 () => read(`carts/${OTHER_C}/cart_items/ci_seed`),
    'list-own':                   (me) => ({ run: (db) => db.collection(`carts/${me}/cart_items`).get() }),
    'create-own':                 (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'p_on', variantId: 'v1', packs: 2 }) }),
    'create-own-with-price':      (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'p_on', packs: 2, price: 1 }) }),
    'create-own-unitPrice':       (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'p_on', packs: 2, unitPrice: 1 }) }),
    'create-own-unknown-product': (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'no_such_product', packs: 2 }) }),
    'create-own-inactive-product': (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'p_off', packs: 2 }) }),
    'create-own-nested-id':        (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'p_on/product_variants/v1', packs: 1 }) }),
    'create-own-bad-packs':       (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/${fresh('ci')}`).set({ productId: 'p_on', packs: 0 }) }),
    'create-other':               () => ({ run: (db) => db.doc(`carts/${OTHER_C}/cart_items/${fresh('ci')}`).set({ productId: 'p_on', packs: 2 }) }),
    'update-own':                 (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/ci_seed`).update({ packs: 3 }) }),
    'update-own-add-price':       (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/ci_seed`).update({ price: 1 }) }),
    'delete-own':                 (me) => ({ run: (db) => db.doc(`carts/${me}/cart_items/ci_del`).delete() }),
    'delete-other':               () => ({ run: (db) => db.doc(`carts/${OTHER_C}/cart_items/ci_del`).delete() }),
  },
  table_designs: {
    'get-own':              (me) => read(`table_designs/td_${me}`),
    'get-other':            () => read(`table_designs/td_${OTHER_C}`),
    'list-own':             (me) => ({ run: (db) => db.collection('table_designs').where('ownerUid', '==', me).get() }),
    'create-own':           (me) => ({ run: (db) => db.doc('table_designs/' + fresh('td')).set({ ownerUid: me, guests: 12, tableShape: 'round', items: [] }) }),
    'create-own-photoPath': (me) => ({ run: (db) => db.doc('table_designs/' + fresh('td')).set({ ownerUid: me, photoPath: 'customer_tables/x/a.jpg' }) }),
    'create-for-other':     () => ({ run: (db) => db.doc('table_designs/' + fresh('td')).set({ ownerUid: OTHER_C, guests: 1 }) }),
    'update-own':           (me) => ({ run: (db) => db.doc(`table_designs/td_${me}`).update({ guests: 20 }) }),
    'update-own-corners':   (me) => ({ run: (db) => db.doc(`table_designs/td_${me}`).update({ corners: [1, 2, 3, 4] }) }),
    'delete-own':           (me) => ({ run: (db) => db.doc(`table_designs/tddel_${me}`).delete() }),
    'delete-other':         () => ({ run: (db) => db.doc(`table_designs/tddel_${OTHER_C}`).delete() }),
    // === שלב 4.4 – התחלה === עיצוב עם צילום: הבעלים מעדכן את השדות שלו, אבל לא מוסיף ולא משנה שדה של השרת. הסרה מותרת (שמירה מלאה מהעורך)
    'update-own-with-photo': (me) => ({ run: (db) => db.doc(`table_designs/tdph_${me}`).update({ guests: 22 }) }),
    'change-own-photoPath':  (me) => ({ run: (db) => db.doc(`table_designs/tdph_${me}`).update({ photoPath: `customer_tables/td_${OTHER_C}/photo_a.webp` }) }),
    'add-own-photoUpload':   (me) => ({ run: (db) => db.doc(`table_designs/td_${me}`).update({ photoUpload: { id: 'a'.repeat(24), uid: me, expiresAt: new Date(Date.now() + 3600 * 1000) } }) }),
    'drop-own-photo-fields': (me) => ({ run: (db) => db.doc(`table_designs/tdph2_${me}`).set({ ownerUid: me, guests: 12, tableShape: 'round' }) }),
    // === שלב 4.4 – סוף ===
  },
  credits: {
    'get-own':   (me) => read(`credits/cr_${me}`),
    'get-other': () => read(`credits/cr_${OTHER_C}`),
    'list-own':  (me) => ({ run: (db) => db.collection('credits').where('customerUid', '==', me).get() }),
    'create':    (me) => ({ run: (db) => db.doc('credits/' + fresh('cr')).set({ customerUid: me, amount: 1000 }) }),
  },
  credit_rules: {
    'get-active':   () => read('credit_rules/r_on'),
    'get-inactive': () => read('credit_rules/r_off'),
    'list-active':  () => ({ run: (db) => db.collection('credit_rules').where('active', '==', true).get() }),
    'create':       () => ({ run: (db) => db.doc('credit_rules/' + fresh('r')).set({ active: true }) }),
  },
  // === שלב 5.1 – התחלה ===
  promotions: {
    'get-active':     () => read('promotions/pr_on'),
    'get-inactive':   () => read('promotions/pr_off'),
    'list-active':    () => ({ run: (db) => db.collection('promotions').where('active', '==', true).get() }),
    'list-no-filter': () => ({ run: (db) => db.collection('promotions').get() }),
    'create':         () => ({ run: (db) => db.doc('promotions/' + fresh('pr')).set({ name: 'x', kind: 'percent', value: 90, scope: 'site', targetIds: [], customerTypes: ['customer_private'], active: true }) }),
    'update-active':  () => ({ run: (db) => db.doc('promotions/pr_on').update({ value: 99 }) }),
  },
  coupons: {
    'get':              () => read('coupons/DEMO10'),
    'list':             () => ({ run: (db) => db.collection('coupons').get() }),
    'list-active':      () => ({ run: (db) => db.collection('coupons').where('active', '==', true).get() }),
    'create':           () => ({ run: (db) => db.doc('coupons/' + fresh('HACK').toUpperCase()).set({ kind: 'percent', value: 100, active: true, usedCount: 0, maxUses: null, customerTypes: ['customer_private'] }) }),
    'update-usedCount': () => ({ run: (db) => db.doc('coupons/DEMO10').update({ usedCount: 0, maxUses: null }) }),
  },
  // === שלב 5.1 – סוף ===
  orders: {
    'get-own-open':   (me) => read(`orders/o_open_${me}`),
    'get-other-open': () => read(`orders/o_open_${OTHER_C}`),
    'get-other-done': () => read(`orders/o_done_${OTHER_C}`),
    // כמו האזור האישי: רק ההזמנות שלי
    'list-own':       (me) => ({ run: (db) => db.collection('orders').where('customerUid', '==', me).get() }),
    // כמו האפליקציה אצל עובד: רק הזמנות פתוחות
    'list-open':      () => ({ run: (db) => db.collection('orders').where('status', 'in', OPEN).get() }),
    'list-no-filter': () => ({ run: (db) => db.collection('orders').get() }),
    'create':         (me) => ({ run: (db) => db.doc('orders/' + fresh('o')).set({ customerUid: me, status: 'received', total: 1 }) }),
    'cancel-own':     (me) => ({ run: (db) => db.doc(`orders/o_open_${me}`).update({ status: 'cancelled' }) }),
  },
  'orders/{orderId}/order_items': {
    'get-own':         (me) => read(`orders/o_open_${me}/order_items/it1`),
    'list-own':        (me) => ({ run: (db) => db.collection(`orders/o_open_${me}/order_items`).get() }),
    'get-other-open':  () => read(`orders/o_open_${OTHER_C}/order_items/it1`),
    'get-other-done':  () => read(`orders/o_done_${OTHER_C}/order_items/it1`),
    'update-own-price': (me) => ({ run: (db) => db.doc(`orders/o_open_${me}/order_items/it1`).update({ unitPrice: 0 }) }),
  },
  'orders/{orderId}/order_internal': {
    // ללקוח: ההזמנה הפתוחה שלו עצמו (קיימת). לשאר: ההזמנה הפתוחה של הלקוח הפרטי.
    'get-own-order':  (me) => read(`orders/o_open_${me && me.startsWith('c_') ? me : 'c_priv'}/order_internal/main`),
    'list-own-order': (me) => {
      const o = `orders/o_open_${me && me.startsWith('c_') ? me : 'c_priv'}`;
      return { path: `${o}/order_internal/main`, run: (db) => db.collection(`${o}/order_internal`).get() };
    },
    'get-other-open': () => read(`orders/o_open_${OTHER_C}/order_internal/main`),
    'get-other-done': () => read(`orders/o_done_${OTHER_C}/order_internal/main`),
    'create':         () => ({ run: (db) => db.doc(`orders/o_open_${OTHER_C}/order_internal/${fresh('x')}`).set({ staffNotes: 'x' }) }),
  },
  'orders/{orderId}/order_events': {
    'list-own-customer-visible':     (me) => ({ run: (db) => db.collection(`orders/o_open_${me}/order_events`).where('visibility', '==', 'customer').get() }),
    'list-own-no-filter':            (me) => ({ run: (db) => db.collection(`orders/o_open_${me}/order_events`).get() }),
    'get-own-staff-event':           (me) => read(`orders/o_open_${me && me.startsWith('c_') ? me : 'c_priv'}/order_events/ev_s`),
    'get-other-open-staff-event':    () => read(`orders/o_open_${OTHER_C}/order_events/ev_s`),
    'get-other-open-manager-event':  () => read(`orders/o_open_${OTHER_C}/order_events/ev_m`),
    'list-other-open-staff-visible': () => ({ run: (db) => db.collection(`orders/o_open_${OTHER_C}/order_events`).where('visibility', 'in', ['customer', 'staff']).get() }),
    'update':                        () => ({ run: (db) => db.doc(`orders/o_open_${OTHER_C}/order_events/ev_c`).update({ type: 'x' }) }),
    'delete':                        () => ({ run: (db) => db.doc(`orders/o_open_${OTHER_C}/order_events/ev_c`).delete() }),
  },
  'orders/{orderId}/attachments': {
    'get-own-delivery':       (me) => read(`orders/o_open_${me}/attachments/att_d`),
    'get-own-packing':        (me) => read(`orders/o_open_${me && me.startsWith('c_') ? me : 'c_priv'}/attachments/att_p`),
    'get-other-open-packing': () => read(`orders/o_open_${OTHER_C}/attachments/att_p`),
    'create':                 () => ({ run: (db) => db.doc(`orders/o_open_${OTHER_C}/attachments/${fresh('a')}`).set({ kind: 'delivery' }) }),
    // === שלב 4.3 – התחלה === העיצוב: עובד רק בהזמנה פתוחה, הלקוח לא (גם לא של ההזמנה שלו)
    'get-own-design':         (me) => read(`orders/o_open_${me && me.startsWith('c_') ? me : 'c_priv'}/attachments/design`),
    'get-other-open-design':  () => read(`orders/o_open_${OTHER_C}/attachments/design`),
    'get-other-done-design':  () => read(`orders/o_done_${OTHER_C}/attachments/design`),
    'list-other-done-attachments': () => ({ run: (db) => db.collection(`orders/o_done_${OTHER_C}/attachments`).get() }),
    // === שלב 4.3 – סוף ===
  },
  'orders/{orderId}/order_pricing': {
    'get-own-summary': (me) => read(`orders/o_open_${me}/order_pricing/summary`),
    'get-own-line':    (me) => read(`orders/o_open_${me}/order_pricing/it1`),
    'list-own':        (me) => ({ path: `orders/o_open_${me}/order_pricing/it1`, run: (db) => db.collection(`orders/o_open_${me}/order_pricing`).get() }),
    'get-other-open':  () => read(`orders/o_open_${OTHER_C}/order_pricing/it1`),
    'list-other-open': () => ({ path: `orders/o_open_${OTHER_C}/order_pricing/it1`, run: (db) => db.collection(`orders/o_open_${OTHER_C}/order_pricing`).get() }),
    'get-other-done':  () => read(`orders/o_done_${OTHER_C}/order_pricing/summary`),
    'create':          (me) => ({ run: (db) => db.doc(`orders/o_open_${me}/order_pricing/${fresh('x')}`).set({ unitPrice: 0 }) }),
  },
  'orders/{orderId}/order_costs': {
    'get-own-order':   (me) => read(`orders/o_open_${me && me !== 'nobody' ? me : 'c_priv'}/order_costs/main`),
    'get-other-open':  () => read(`orders/o_open_${OTHER_C}/order_costs/main`),
    'list-other-open': () => ({ path: `orders/o_open_${OTHER_C}/order_costs/main`, run: (db) => db.collection(`orders/o_open_${OTHER_C}/order_costs`).get() }),
    'get-other-done':  () => read(`orders/o_done_${OTHER_C}/order_costs/main`),
    'create':          () => ({ run: (db) => db.doc(`orders/o_open_${OTHER_C}/order_costs/${fresh('x')}`).set({ totalCost: 0 }) }),
  },
  payments: {
    'get':    () => read('payments/pay1'),
    'list':   () => ({ run: (db) => db.collection('payments').get() }),
    'create': () => ({ run: (db) => db.doc('payments/' + fresh('pay')).set({ status: 'charged' }) }),
  },
  invoices: {
    'get-own':        (me) => read(`invoices/inv_${me}`),
    'get-other':      () => read(`invoices/inv_${OTHER_C}`),
    'list-own':       (me) => ({ run: (db) => db.collection('invoices').where('buyerUid', '==', me).get() }),
    'list-wholesale': () => ({ run: (db) => db.collection('invoices').where('buyerUid', '==', OTHER_C).get() }),
    'list-no-filter': () => ({ run: (db) => db.collection('invoices').get() }),
    'create':         (me) => ({ run: (db) => db.doc('invoices/' + fresh('inv')).set({ buyerUid: me, number: 99 }) }),
  },
  invoice_counters: {
    'get':    () => read('invoice_counters/tax_invoice_receipt'),
    'update': () => ({ run: (db) => db.doc('invoice_counters/tax_invoice_receipt').update({ next: 1000 }) }),
  },
  notifications: {
    'get-own':                 (me) => read(`notifications/n_${me}`),
    'get-other':               () => read(`notifications/n_${OTHER_C}`),
    'list-own':                (me) => ({ run: (db) => db.collection('notifications').where('customerUid', '==', me).get() }),
    'mark-read-own':           (me) => ({ run: (db) => db.doc(`notifications/n_${me}`).update({ readAt: serverTime() }) }),
    'mark-read-other':         () => ({ run: (db) => db.doc(`notifications/n_${OTHER_C}`).update({ readAt: serverTime() }) }),
    'mark-read-own-past-time': (me) => ({ run: (db) => db.doc(`notifications/n_${me}`).update({ readAt: new Date(Date.now() - DAY) }) }),
    'update-own-content':      (me) => ({ run: (db) => db.doc(`notifications/n_${me}`).update({ content: 'שונה', readAt: serverTime() }) }),
    'create':                  (me) => ({ run: (db) => db.doc('notifications/' + fresh('n')).set({ customerUid: me, content: 'x' }) }),
    'delete-own':              (me) => ({ run: (db) => db.doc(`notifications/n_${me}`).delete() }),
  },
  'settings/public':  { 'get': () => read('settings/public'),  'update': () => ({ run: (db) => db.doc('settings/public').update({ siteMode: 'live' }) }) },
  'settings/private': { 'get': () => read('settings/private'), 'update': () => ({ run: (db) => db.doc('settings/private').update({ 'invoices.vatRate': 0 }) }) },
  'settings/manager': { 'get': () => read('settings/manager'), 'update': () => ({ run: (db) => db.doc('settings/manager').update({ 'limits.loginLinkDailyCap': 9999 }) }) },
  settings: {
    'list':             () => ({ run: (db) => db.collection('settings').get() }),
    'create-other-doc': () => ({ run: (db) => db.doc('settings/' + fresh('x')).set({ x: 1 }) }),
  },
  audit_log: {
    'get':    () => read('audit_log/a1'),
    'list':   () => ({ run: (db) => db.collection('audit_log').get() }),
    'create': () => ({ run: (db) => db.doc('audit_log/' + fresh('a')).set({ action: 'x' }) }),
    'update': () => ({ run: (db) => db.doc('audit_log/a1').update({ action: 'שונה' }) }),
    'delete': () => ({ run: (db) => db.doc('audit_log/a1').delete() }),
  },
  site_income_daily: {
    'get':    () => read('site_income_daily/2026-10-28'),
    'create': () => ({ run: (db) => db.doc('site_income_daily/' + fresh('d')).set({ total: 1 }) }),
  },
  faqs: {
    'get-active':     () => read('faqs/on'),
    'get-inactive':   () => read('faqs/off'),
    'list-active':    () => ({ run: (db) => db.collection('faqs').where('active', '==', true).get() }),
    'list-no-filter': () => ({ run: (db) => db.collection('faqs').get() }),
    'create':         () => ({ run: (db) => db.doc('faqs/' + fresh('f')).set({ active: true }) }),
  },
  recipes: {
    'get-active':   () => read('recipes/on'),
    'get-inactive': () => read('recipes/off'),
    'list-active':  () => ({ run: (db) => db.collection('recipes').where('active', '==', true).get() }),
    'create':       () => ({ run: (db) => db.doc('recipes/' + fresh('r')).set({ active: true }) }),
  },
  ai_conversations: {
    'get':    () => read('ai_conversations/c1'),
    'delete': () => ({ run: (db) => db.doc('ai_conversations/c1').delete() }),
  },
  ai_usage: {
    'get':    () => read('ai_usage/2026-10'),
    'update': () => ({ run: (db) => db.doc('ai_usage/2026-10').update({ calls: 0 }) }),
  },
  product_requests: {
    'get-own':   (me) => read(`product_requests/pr_${me}`),
    'get-other': () => read(`product_requests/pr_${OTHER_C}`),
    'list-own':  (me) => ({ run: (db) => db.collection('product_requests').where('customerUid', '==', me).get() }),
    'create':    (me) => ({ run: (db) => db.doc('product_requests/' + fresh('pr')).set({ customerUid: me, text: 'x' }) }),
  },
  improvement_ideas: {
    'get':    () => read('improvement_ideas/ii1'),
    'list':   () => ({ run: (db) => db.collection('improvement_ideas').get() }),
    'create': () => ({ run: (db) => db.doc('improvement_ideas/' + fresh('ii')).set({ topic: 'site', text: 'x' }) }),
  },
  photo_jobs: {
    'get-own':   (me) => read(`photo_jobs/pj_${me}`),
    'get-other': () => read('photo_jobs/pj_u_emp2'),
    'list-own':  (me) => ({ run: (db) => db.collection('photo_jobs').where('uploadedBy', '==', me).get() }),
    'create':    (me) => ({ run: (db) => db.doc('photo_jobs/' + fresh('pj')).set({ uploadedBy: me, status: 'approved' }) }),
  },
  recognition_jobs: {
    'get':    () => read('recognition_jobs/rj1'),
    'update': () => ({ run: (db) => db.doc('recognition_jobs/rj1').update({ status: 'approved' }) }),
  },
  // === שלב 4.6 – התחלה ===
  model_jobs: {
    'get':    () => read('model_jobs/mj1'),
    'list':   () => ({ run: (db) => db.collection('model_jobs').get() }),
    'create': () => ({ run: (db) => db.doc('model_jobs/' + fresh('mj')).set({ productId: 'p_on', variantId: 'v1', status: 'queued' }) }),
    'update': () => ({ run: (db) => db.doc('model_jobs/mj1').update({ status: 'approved', reviewedBy: 'me' }) }),
  },
  // === שלב 4.6 – סוף ===
  _not_in_table: {
    'get-unlisted':        () => read('not_a_collection/x'),
    'create-unlisted':     () => ({ run: (db) => db.doc('not_a_collection/' + fresh('x')).set({ x: 1 }) }),
    'create-carts-parent': (me) => ({ run: (db) => db.doc(`carts/${me}`).set({ x: 1 }) }),
  },
};

describe('שלב 1 – Firestore: אוסף × תפקיד × פעולה (טבלאות 3.3 ו-20.3)', () => {
  let env;
  before(async () => { env = await H.getEnv(); await seedStage1(env); });

  for (const [coll, spec] of Object.entries(M.firestore)) {
    for (const [op, flags] of Object.entries(spec.ops)) {
      if (!OPS[coll] || !OPS[coll][op]) throw new Error(`חסר מימוש לפעולה ${coll}/${op}`);
      if (flags.length !== M.roles.length) throw new Error(`${coll}/${op}: צריך תו לכל אחד מ-${M.roles.length} התפקידים`);
      M.roles.forEach((role, i) => {
        const expected = flags[i] === 'A' ? 'allow' : 'deny';
        const key = `stage1-firestore|${coll}|${role}|${op}`;
        it(`${coll} | ${M.roleNames[role]} | ${op} → ${expected === 'allow' ? 'מותר' : 'נחסם'}`, async () => {
          const me = UID[role] || 'nobody';
          const o = OPS[coll][op](me);
          // תנאי קיום: כל קריאה (חוץ מגולש, שאין לו "שלו") היא של מסמך קיים – כדי ש"נחסם" לא יעבור רק כי אין מסמך.
          // באוספים הרגישים בנוסף: המנהל מצליח לקרוא אותו.
          if (o.path && role !== 'guest' && !o.mayNotExist) {
            await env.withSecurityRulesDisabled(async (c) => {
              assert.ok((await c.firestore().doc(o.path).get()).exists, `תנאי קיום: ${o.path} לא קיים`);
            });
            if (spec.sensitive) await assertSucceeds(ctx(env, 'manager').firestore().doc(o.path).get());
          }
          const p = o.run(ctx(env, role).firestore());
          if (expected === 'allow') await assertSucceeds(p); else await assertFails(p);
          H.record('matrix', { key, expected });
        });
      });
    }
  }
});

// לקוחות (פרטי וסיטונאי) מול האוספים הקיימים של אפליקציית הכספים: בדיוק כמו "מחובר שאינו ב-staff".
describe('שלב 1 – לקוחות לא נוגעים באוספים של אפליקציית הכספים', () => {
  const LEGACY = require('./10-firestore-matrix').OPS;
  let env;
  // הפעולות המותרות כאן ל"מחובר שאינו ב-staff" הן קריאות בלבד, ולכן מספיק לטעון את הנתונים פעם אחת
  before(async () => { env = await H.getEnv(); await seedStage1(env); });
  for (const [coll, spec] of Object.entries(matrix.firestore)) {
    for (const [op, flags] of Object.entries(spec.ops)) {
      const expected = flags[H.ROLES.indexOf('signedIn')] === 'A' ? 'allow' : 'deny';
      for (const role of ['customerPrivate', 'wholesale']) {
        it(`${coll} | ${M.roleNames[role]} | ${op} → ${expected === 'allow' ? 'מותר' : 'נחסם'} (כמו מחובר שאינו ב-staff)`, async () => {
          const db = ctx(env, role).firestore();
          const p = LEGACY[coll][op](db, UID[role], env);
          if (expected === 'allow') await assertSucceeds(p); else await assertFails(p);
          H.record('special', { key: `stage1-legacy|${coll}|${role}|${op}` });
        });
      }
    }
  }
});

// החוזה (עודכן 29.10, החלטת המשתמש): עובד רואה מחירים, סכומים ודמי משלוח, אבל אף פעם לא עלות או רווח – בהזמנה קיימת של סיטונאי ושל לקוח פרטי.
describe('שלב 1 – עובד רואה מחיר ולא עלות בהזמנה', () => {
  let env;
  before(async () => { env = await H.getEnv(); await seedStage1(env); });
  const C = M.orderFieldContract;
  const found = (obj, out = [], at = '') => {
    if (obj && typeof obj === 'object') {
      for (const [k, v] of Object.entries(obj)) {
        if (C.forbiddenFields.includes(k)) out.push(at + k);
        found(v, out, at + k + '.');
      }
    }
    return out;
  };
  for (const [cust, label] of [['c_whl', 'סיטונאי'], ['c_priv', 'לקוח פרטי']]) {
    it(`הזמנה פתוחה של ${label}: העובד קורא מחיר שורה, סכום כולל ומשלוח; אין לו עלות או רווח בשום מסמך; העלות קיימת וחסומה לו`, async () => {
      const o = `orders/o_open_${cust}`;
      const emp = ctx(env, 'employee').firestore();
      const docs = [];
      docs.push(await assertSucceeds(emp.doc(o).get()));
      for (const sub of ['order_items', 'order_internal', 'attachments', 'order_pricing']) docs.push(...(await assertSucceeds(emp.collection(`${o}/${sub}`).get())).docs);
      docs.push(...(await assertSucceeds(emp.collection(`${o}/order_events`).where('visibility', 'in', ['customer', 'staff']).get())).docs);
      assert.ok(docs.length >= 8, 'העובד קרא את ההזמנה ואת תתי-האוספים שלה');
      assert.equal(docs[0].data().customerUid, cust);
      assert.ok(docs.some((d) => d.data().packs === 3), 'העובד רואה כמות');
      // "חייב": העובד רואה את המחיר של השורה, את הסכום הכולל ואת דמי המשלוח – גם בהזמנה של סיטונאי
      const line = (await assertSucceeds(emp.doc(`${o}/order_pricing/it1`).get())).data();
      const sum = (await assertSucceeds(emp.doc(`${o}/order_pricing/summary`).get())).data();
      assert.deepEqual([line.unitPrice, line.lineTotal, sum.total, sum.shippingFee], [6.9, 20.7, 70.7, 50]);
      const bad = docs.flatMap((d) => found(d.data()).map((f) => `${d.ref.path}: ${f}`));
      assert.deepEqual(bad, [], 'שדה עלות או רווח במסמך שהעובד קורא');
      // העלות של אותה הזמנה קיימת, והעובד חסום ממנה – בקריאה, ברשימה וב-collectionGroup; המנהל קורא; הלקוח – לא
      const pc = `${o}/order_costs/main`;
      await env.withSecurityRulesDisabled(async (c) => assert.ok((await c.firestore().doc(pc).get()).exists, pc));
      await assertSucceeds(ctx(env, 'manager').firestore().doc(pc).get());
      await assertFails(emp.doc(pc).get());
      await assertFails(emp.collection(`${o}/order_costs`).get());
      await assertFails(emp.collectionGroup('order_costs').get());
      await assertFails(emp.doc('product_costs/p_on').get());
      await assertFails(emp.collection('product_costs').get());
      await assertFails(emp.collectionGroup('order_pricing').get());
      const me = env.authenticatedContext(cust).firestore();
      await assertSucceeds(me.doc(`${o}/order_pricing/it1`).get());
      await assertFails(me.doc(pc).get());
      H.record('special', { key: `stage1-order-no-prices-for-staff|${cust}` });
    });
  }
  it('החוזה עצמו: כל האוספים שהעובד קורא בהזמנה מופיעים בחוזה; order_costs ו-product_costs חסומים לעובד בכל פעולה במטריצה', () => {
    for (const k of C.staffReadable) assert.ok(M.firestore[k], k);
    const i = M.roles.indexOf('employee');
    for (const k of ['orders/{orderId}/order_costs', 'product_costs']) {
      assert.ok(Object.values(M.firestore[k].ops).every((f) => f[i] === 'D'), k);
    }
    assert.equal(M.firestore['orders/{orderId}/order_pricing'].ops['get-other-open'][i], 'A');
    H.record('special', { key: 'stage1-order-contract' });
  });
});

// השבתה מיידית: אותו טוקן, בלי להתחבר מחדש – הבקשה הבאה כבר נחסמת.
describe('שלב 1 – השבתה מיידית', () => {
  let env;
  before(async () => { env = await H.getEnv(); await seedStage1(env); });
  const setActive = (path, active) => env.withSecurityRulesDisabled((c) => c.firestore().doc(path).update({ active }));

  // עודכן 29.10 (החלטת המשתמש, סעיף 1): סיטונאי שהושבת "יכול לראות הכל ולעשות הכל רק לא לשלוח את ההזמנה"
  it('סיטונאי שהושבת ממשיך מיד לראות מחירים ותנאים ולהשתמש בעגלה (רק שליחת ההזמנה נחסמת – בשרת)', async () => {
    const db = ctx(env, 'wholesale').firestore();
    await setActive('customers/c_whl', false);
    try {
      await assertSucceeds(db.collection('wholesale_prices').get());
      await assertSucceeds(db.doc('wholesale_prices/p_on').get());
      await assertSucceeds(db.doc('wholesale_terms/c_whl').get());
      await assertSucceeds(db.collection('wholesale_terms/c_whl/prices').get());
      await assertSucceeds(db.doc('carts/c_whl/cart_items/' + fresh('ci')).set({ productId: 'p_on', packs: 1 }));
      await assertSucceeds(db.collection('carts/c_whl/cart_items').get());
      await assertSucceeds(db.collection('orders').where('customerUid', '==', 'c_whl').get());
      // ועדיין רק את שלו
      await assertFails(db.collection('wholesale_terms/c_whl2/prices').get());
    } finally { await setActive('customers/c_whl', true); }
    H.record('special', { key: 'stage1-wholesale-disabled-immediately' });
  });

  it('עובד שהושבת נחסם מיד בהזמנות הפתוחות ובנתונים הפנימיים שלהן', async () => {
    const db = ctx(env, 'employee').firestore();
    await assertSucceeds(db.collection('orders').where('status', 'in', OPEN).get());
    await assertSucceeds(db.doc(`orders/o_open_${OTHER_C}/order_internal/main`).get());
    await setActive('staff/u_emp', false);
    try {
      await assertFails(db.collection('orders').where('status', 'in', OPEN).get());
      await assertFails(db.doc(`orders/o_open_${OTHER_C}/order_internal/main`).get());
      await assertFails(db.doc('settings/private').get());
      await assertFails(db.doc('products/p_off').get());
    } finally { await setActive('staff/u_emp', true); }
    H.record('special', { key: 'stage1-employee-disabled-immediately' });
  });

  it('לקוח פרטי לא מגיע למחיר סיטונאי בשום דרך: מסמך, שאילתה, תת-אוסף של סיטונאי, ומסמך המוצר בלי שדה כזה', async () => {
    const db = ctx(env, 'customerPrivate').firestore();
    await assertFails(db.doc('wholesale_prices/p_on').get());
    await assertFails(db.collection('wholesale_prices').where('price', '>', 0).get());
    await assertFails(db.collection('wholesale_terms/c_whl/prices').get());
    await assertFails(db.collectionGroup('prices').get());
    await assertFails(db.collectionGroup('order_internal').get());
    const p = await assertSucceeds(db.doc('products/p_on').get());
    for (const k of ['wholesalePrice', 'price', 'cost']) assert.equal(k in p.data(), false, `שדה ${k} במסמך המוצר`);
    H.record('special', { key: 'stage1-private-no-wholesale-any-way' });
  });
});

module.exports = { OPS, UID, OTHER_C, seedStage1, ctx };
