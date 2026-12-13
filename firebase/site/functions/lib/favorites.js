'use strict';
// שלב 3.5: מועדפים של לקוח מזוהה (אפיון 20.3, הכרעה 43).
//   toggleFavorite – לקוח מחובר בלבד. מוסיף או מסיר מועדף: מוצר (product), צבע של מוצר (variant) או השראה (inspiration).
// עקרונות:
// 1. הכתובת של המועדף נקבעת **רק** מהחיבור (request.auth.uid). אין בקלט שדה "לקוח": שדה כזה נדחה כ"שדה לא מוכר",
//    ולכן אי אפשר לגעת במועדפים של לקוח אחר. הדפדפן לא כותב ל-Firestore ישירות (הכללים: write: false). הוא רק קורא את שלו.
// 2. מזהה המסמך נגזר מהמועדף עצמו (p_<מוצר>, v_<מוצר>_<צבע>, i_<השראה>), כך שאותו מועדף לא נשמר פעמיים גם בשתי קריאות במקביל.
// 3. הוספה נבדקת מול הקטלוג: מוצר פעיל, צבע שקיים אצלו, השראה שמוצגת היום. הסרה מותרת תמיד (גם אם המוצר כבר הוסר מהאתר).
// 4. עד MAX_FAVORITES מועדפים ללקוח, כדי שלא יצטברו ללא גבול.
// 5. אין כאן מחיר או כל נתון רגיש. הפונקציה מחזירה רק { on, count }.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { _util: U } = require('./catalogApi');
const S = require('./sessions');
const OF = require('./orderFlow');
const { demoMark } = require('./demo');
const { inspirationShown } = require('./tableSet');

const MAX_FAVORITES = 200;
const KINDS = ['product', 'variant', 'inspiration'];
const KEYS = ['kind', 'productId', 'variantId', 'inspirationId', 'on'];
const notFound = (msg, reason) => new HttpsError('not-found', msg, { reason });

// קלט נקי: { kind, productId?, variantId?, inspirationId?, on? } ← { kind, id (מזהה המסמך), fields }
function parse(input) {
  for (const k of Object.keys(input)) if (!KEYS.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  if (!KINDS.includes(input.kind)) throw U.bad('סוג מועדף: product, variant או inspiration', 'bad-kind');
  if (input.on !== undefined && typeof input.on !== 'boolean') throw U.bad('on: צריך true או false', 'bad-on');
  const need = (name, label) => U.id(input[name], label);
  const forbid = (...names) => { for (const n of names) if (input[n] !== undefined) throw U.bad(`שדה לא מתאים לסוג הזה: ${n}`, 'unknown-field'); };
  if (input.kind === 'product') { forbid('variantId', 'inspirationId'); const productId = need('productId', 'מוצר'); return { kind: 'product', id: `p_${productId}`, fields: { productId } }; }
  if (input.kind === 'variant') {
    forbid('inspirationId');
    const productId = need('productId', 'מוצר'); const variantId = need('variantId', 'צבע');
    return { kind: 'variant', id: `v_${productId}_${variantId}`, fields: { productId, variantId } };
  }
  forbid('productId', 'variantId');
  const inspirationId = need('inspirationId', 'השראה');
  return { kind: 'inspiration', id: `i_${inspirationId}`, fields: { inspirationId } };
}

// הוספה: הפריט חייב להיות קיים ומוצג עכשיו (אותה מדיניות כמו האתר: מוצר פעיל, השראה בתוקף)
async function assertAddable(db, tx, p, nowMs) {
  if (p.kind === 'inspiration') {
    const s = await tx.get(db.doc('inspirations/' + p.fields.inspirationId));
    if (!s.exists || !inspirationShown(s.data(), nowMs)) throw notFound('ההשראה לא נמצאה', 'inspiration-not-found');
    return;
  }
  const s = await tx.get(db.doc('products/' + p.fields.productId));
  if (!s.exists || s.get('active') !== true) throw notFound('המוצר לא נמצא', 'product-not-found');
  if (p.kind === 'variant') {
    const v = await tx.get(db.doc(`products/${p.fields.productId}/product_variants/${p.fields.variantId}`));
    if (!v.exists) throw notFound('הצבע לא נמצא', 'variant-not-found');
  }
}

// toggleFavorite – { kind, productId? , variantId?, inspirationId?, on? }. on חסר = החלפה (נשמר ← מוסר, ולהפך). on=true/false = קביעה מפורשת
// (משמש בהעברה מהמכשיר לכרטיס: קריאה חוזרת לא מסירה בטעות).
async function toggleFavorite(request, nowMs = OF.clock.now()) {
  const { uid } = await S.requireCustomer(request);
  const input = U.safeInput(request);
  const p = parse(input);
  const db = getFirestore();
  const col = db.collection(`customers/${uid}/favorites`);
  const ref = col.doc(p.id);
  return db.runTransaction(async (tx) => {
    // כל הקריאות לפני הכתיבות (דרישה של טרנזקציה)
    const cur = await tx.get(ref);
    const all = await tx.get(col.limit(MAX_FAVORITES));
    const on = input.on === undefined ? !cur.exists : input.on;
    if (on && !cur.exists) {
      await assertAddable(db, tx, p, nowMs);
      if (all.size >= MAX_FAVORITES) throw new HttpsError('resource-exhausted', `אפשר לשמור עד ${MAX_FAVORITES} מועדפים. הסירו כמה כדי להוסיף עוד`, { reason: 'favorites-full' });
      const demo = await demoMark(db, tx);
      tx.set(ref, { ...p.fields, addedAt: new Date(nowMs).toISOString(), ...demo });
      return { on: true, count: all.size + 1 };
    }
    if (!on && cur.exists) {
      tx.delete(ref);
      return { on: false, count: Math.max(0, all.size - 1) };
    }
    return { on: cur.exists, count: all.size };
  });
}

module.exports = { toggleFavorite, parse, MAX_FAVORITES };
