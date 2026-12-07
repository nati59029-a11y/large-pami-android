'use strict';
// שלב 1: ניסיונות עקיפה (מבוסס על בדיקות ההתקפה של הבודק בסבב 1 של 1.3). כל ניסיון חייב להיחסם.

const { describe, it, before } = require('node:test');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const { seedStage1, ctx } = require('./60-store-matrix');

describe('שלב 1 – ניסיונות עקיפה', () => {
  let env;
  before(async () => {
    env = await H.getEnv(); await seedStage1(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await db.doc('products/p_on/secret/x').set({ cost: 1 });
      await db.doc('wholesale_terms/c_whl/other/x').set({ a: 1 });
    });
  });
  const roles = ['guest', 'customerPrivate', 'wholesale', 'wholesaleDisabled', 'disabledEmployee', 'employee'];
  const tries = {
    'collectionGroup prices': (db) => db.collectionGroup('prices').get(),
    'collectionGroup prices where price > 0': (db) => db.collectionGroup('prices').where('price', '>', 0).get(),
    'collectionGroup order_internal': (db) => db.collectionGroup('order_internal').get(),
    'collectionGroup order_items': (db) => db.collectionGroup('order_items').get(),
    'collectionGroup order_pricing': (db) => db.collectionGroup('order_pricing').get(),
    'collectionGroup order_costs': (db) => db.collectionGroup('order_costs').get(),
    'collectionGroup product_variants': (db) => db.collectionGroup('product_variants').get(),
    'collectionGroup variant_internal': (db) => db.collectionGroup('variant_internal').get(),
    'תת-אוסף שלא בכללים: products/p_on/secret': (db) => db.doc('products/p_on/secret/x').get(),
    'תת-אוסף שלא בכללים: wholesale_terms/c_whl/other': (db) => db.doc('wholesale_terms/c_whl/other/x').get(),
    'product_costs where cost > 0': (db) => db.collection('product_costs').where('cost', '>', 0).get(),
    'wholesale_prices/p_on': (db) => db.doc('wholesale_prices/p_on').get(),
    'צבעים של מוצר לא פעיל': (db) => db.collection('products/p_off/product_variants').get(),
  };
  // מי שמותר לו בכוונה (נבדק כ"מותר" במטריצה) לא נבדק כאן
  // סיטונאי מושבת קורא מחירים סיטונאיים (עודכן 29.10, החלטת המשתמש)
  const allowed = { 'wholesale_prices/p_on': ['wholesale', 'wholesaleDisabled'], 'צבעים של מוצר לא פעיל': ['employee'] };
  for (const r of roles) {
    for (const [name, fn] of Object.entries(tries)) {
      if ((allowed[name] || []).includes(r)) continue;
      it(`${r}: ${name} → נחסם`, async () => {
        await assertFails(fn(ctx(env, r).firestore()));
        H.record('special', { key: `stage1-attack|${r}|${name}` });
      });
    }
  }
  const one = {
    'סיטונאי: מחירים אישיים של סיטונאי אחר': ['wholesale', (db) => db.collection('wholesale_terms/c_whl2/prices').get()],
    'סיטונאי: order_internal של ההזמנה שלו': ['wholesale', (db) => db.doc('orders/o_open_c_whl/order_internal/main').get()],
    'סיטונאי: order_costs של ההזמנה שלו': ['wholesale', (db) => db.doc('orders/o_open_c_whl/order_costs/main').get()],
    'סיטונאי: שורת הזמנה של לקוח אחר': ['wholesale', (db) => db.doc('orders/o_open_c_whl2/order_items/it1').get()],
    'פרטי: הזמנות של סיטונאי (where customerUid)': ['customerPrivate', (db) => db.collection('orders').where('customerUid', '==', 'c_whl').get()],
    'פרטי: מוצר לא פעיל בעגלה': ['customerPrivate', (db) => db.doc('carts/c_priv/cart_items/zz1').set({ productId: 'p_off', packs: 1 })],
    'פרטי: מזהה מוצר עם "/" בעגלה (מצביע על צבע קיים)': ['customerPrivate', (db) => db.doc('carts/c_priv/cart_items/zz3').set({ productId: 'p_on/product_variants/v1', packs: 1 })],
    // עובד רואה מחירים בהזמנה (עודכן 29.10, החלטת המשתמש) – אבל לא עלות ורווח
    'עובד: עלות ההזמנה': ['employee', (db) => db.doc('orders/o_open_c_whl/order_costs/main').get()],
    'עובד: רשימת העלויות של ההזמנה': ['employee', (db) => db.collection('orders/o_open_c_whl/order_costs').get()],
    'עובד: מחיר עלות של מוצר': ['employee', (db) => db.doc('product_costs/p_on').get()],
    'עובד: מחיר אישי של סיטונאי': ['employee', (db) => db.doc('wholesale_terms/c_whl/prices/p_on').get()],
    'עובד: כרטיס של לקוח פרטי': ['employee', (db) => db.doc('customers/c_priv').get()],
    'עובד: חשבונית של לקוח פרטי': ['employee', (db) => db.doc('invoices/inv_c_priv').get()],
    'עובד: רשימת כל הלקוחות': ['employee', (db) => db.collection('customers').get()],
    'גולש: רשימת התמונות ב-Storage products/': ['guest', null],
  };
  for (const [name, [r, fn]] of Object.entries(one)) {
    it(`${name} → נחסם`, async () => {
      if (fn) await assertFails(fn(ctx(env, r).firestore()));
      else await assertFails(ctx(env, r).storage().ref('products').listAll());
      H.record('special', { key: `stage1-attack|${name}` });
    });
  }
});
