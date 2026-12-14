'use strict';
// שלב 1.4: הפונקציות של הקטלוג, המחירים, העלות, הייבוא, התמונות וההגדרות.
// כל פונקציה: (1) בודקת תפקיד מול המסד, בכל קריאה; (2) בודקת את הקלט; (3) כותבת; (4) רושמת ב-audit_log
// (מי, מתי, מה, ערך לפני וערך אחרי). מחירים ועלויות נבדקים באגורות (lib/money.js). הודעות השגיאה בעברית.
// מחיר העלות (product_costs.cost) נשמר **בלי מע"מ** (החלטת המשתמש, 28.10). הסכום עם מע"מ רק מחושב ומוחזר לתצוגה.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { FieldPath } = require('firebase-admin/firestore');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { getAuth } = require('firebase-admin/auth');

const { requireStaff, requireManager, inputObject } = require('./roles');
const { FieldError, parseMoney, toShekels, fromShekels, validVatRate, withVat, marginScore } = require('./money');
const C = require('./catalog');
const { planImport, excelRowNumbers, MAX_ROWS } = require('./importer');
const P = require('./photos');
const { cleanSettings, FIELDS: SETTINGS_FIELDS, cleanPaymentReminders } = require('./settings');
const { sendMail } = require('./mail');
const { demoMark } = require('./demo');

const nowIso = () => new Date().toISOString();
const bad = (msg, reason, extra) => new HttpsError('invalid-argument', msg, Object.assign({ reason }, extra));
const errorsToHttps = (errors) => bad(errors.join(' | '), 'invalid-fields', { errors });
const nn = (v) => (v === undefined ? null : v);

// הקלט: אובייקט רגיל בלבד, בכל עומק. מפתח "__proto__" ברשת הופך אצל ספריית הפונקציות ל-prototype של האובייקט,
// ואז שדות "מוסתרים" היו נקראים בלי לעבור את בדיקת השדות המותרים. לכן אובייקט עם prototype אחר נדחה.
function assertPlain(v, depth) {
  if (depth > 20) throw bad('קלט עמוק מדי', 'bad-input');
  if (Array.isArray(v)) { for (const x of v) assertPlain(x, depth + 1); return; }
  if (v && typeof v === 'object') {
    const pr = Object.getPrototypeOf(v);
    if (pr !== Object.prototype && pr !== null) throw bad('שדה לא מוכר: __proto__', 'unknown-field');
    for (const k of Object.keys(v)) assertPlain(v[k], depth + 1);
  }
}
function safeInput(request) {
  const input = inputObject(request);
  assertPlain(input, 0);
  return input;
}

function id(v, label) {
  if (typeof v !== 'string' || !C.ID_RE.test(v)) throw bad(`${label}: מזהה לא תקין`, 'bad-id');
  return v;
}

// רישום ביומן. action – ערך פנימי (שם חדש), target – נתיב המסמך.
function auditDoc(db, actorUid, action, target, before, after) {
  return [db.collection('audit_log').doc(), { actorUid, action, target, before: nn(before), after: nn(after), at: nowIso() }];
}

async function vatRateOf(db, tx) {
  const ref = db.doc('settings/private');
  const s = tx ? await tx.get(ref) : await ref.get();
  return validVatRate(s.exists ? s.get('invoices.vatRate') : null);
}

async function loadCategories(db, tx) {
  const q = db.collection('categories');
  return C.categoryMaps(tx ? await tx.get(q) : await q.get());
}

// ---- תמונה שמגיעה בבקשה (באנר, קטגוריה): base64, עד 5MB ----
function decodeImage(img, label) {
  if (!img || typeof img !== 'object' || typeof img.data !== 'string') throw bad(`${label}: תמונה לא תקינה`, 'bad-image');
  const data = img.data.replace(/^data:[^,]*,/, '');
  if (data.length > 7 * 1024 * 1024) throw bad(`${label}: התמונה גדולה מ-5MB`, 'image-too-big');
  const buf = Buffer.from(data, 'base64');
  if (buf.length > 5 * 1024 * 1024) throw bad(`${label}: התמונה גדולה מ-5MB`, 'image-too-big');
  return buf;
}
async function storeWebp(bucket, buf, destPath, side) {
  let out;
  try { out = (await P.makeSizes(buf, { one: side })).one; } catch (e) {
    if (e instanceof P.PhotoError) throw bad(e.message, 'bad-image');
    throw e;
  }
  await bucket.file(destPath).save(out, { contentType: 'image/webp', resumable: false, metadata: { cacheControl: 'public, max-age=31536000' } });
  return destPath;
}

// =====================================================================================
// saveProduct – יצירה או עריכה של מוצר, וצבעים (הוספה ועריכה של שם וקוד צבע). רק מנהל.
// קלט: { productId?, product: { שדות מ-PRODUCT_FIELDS }, variants?: [{ variantId?, colorName, colorHex }] }
// פלט: { productId, created, variantIds }
// =====================================================================================
async function saveProduct(request) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['productId', 'product', 'variants'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const productId = input.productId == null ? null : id(input.productId, 'מוצר');
  const product = input.product == null ? {} : input.product;
  if (typeof product !== 'object' || Array.isArray(product)) throw bad('פרטי המוצר לא תקינים', 'bad-input');
  const variantsIn = input.variants == null ? [] : input.variants;
  if (!Array.isArray(variantsIn) || variantsIn.length > 30) throw bad('צבעים: עד 30 צבעים למוצר', 'bad-variants');

  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const categories = await loadCategories(db, tx);
    const { changes, errors } = C.cleanProductFields(product, categories);
    const vErr = [];
    const vClean = variantsIn.map((v, i) => {
      if (!v || typeof v !== 'object') { vErr.push(`צבע ${i + 1}: לא תקין`); return null; }
      const r = C.variantFields(v, `צבע ${i + 1}`);
      vErr.push(...r.errors);
      if (v.variantId != null && !(typeof v.variantId === 'string' && C.ID_RE.test(v.variantId))) vErr.push(`צבע ${i + 1}: מזהה לא תקין`);
      return { variantId: v.variantId == null ? null : v.variantId, fields: r.fields };
    });
    if (errors.length || vErr.length) throw errorsToHttps(errors.concat(vErr));

    const ref = productId ? db.doc('products/' + productId) : db.collection('products').doc();
    const snap = productId ? await tx.get(ref) : null;
    if (productId && !snap.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-product' });
    const isNew = !productId;
    const existing = isNew ? {} : snap.data();
    const merged = Object.assign({}, isNew ? C.newProductDefaults(changes, categories) : existing, changes);
    const mErr = C.validateMerged(merged, isNew, ref.id, categories);
    if (mErr.length) throw errorsToHttps(mErr);
    // מק"ט ייחודי
    if (changes.sku !== undefined && changes.sku !== existing.sku) {
      const dup = await tx.get(db.collection('products').where('sku', '==', changes.sku).limit(2));
      if (dup.docs.some((d) => d.id !== ref.id)) throw bad(`המק"ט "${changes.sku}" כבר קיים במוצר אחר`, 'duplicate-sku');
    }
    const varSnap = await tx.get(db.collection(`products/${ref.id}/product_variants`));
    const variants = new Map(varSnap.docs.map((d) => [d.id, Object.assign({ id: d.id }, d.data())]));
    for (const v of vClean) if (v.variantId && !variants.has(v.variantId)) throw new HttpsError('not-found', `הצבע ${v.variantId} לא נמצא במוצר`, { reason: 'no-variant' });
    const costSnap = changes.pricePrivate !== undefined ? await tx.get(db.doc('product_costs/' + ref.id)) : null;
    const demo = await demoMark(db, tx);
    const vat = costSnap && costSnap.exists ? await vatRateOf(db, tx) : null;

    // --- כתיבה ---
    const variantIds = [];
    const varBefore = {}; const varAfter = {};
    for (const v of vClean) {
      const vref = v.variantId ? db.doc(`products/${ref.id}/product_variants/${v.variantId}`) : db.collection(`products/${ref.id}/product_variants`).doc();
      if (v.variantId) {
        const old = variants.get(v.variantId);
        varBefore[vref.id] = { colorName: nn(old.colorName), colorHex: nn(old.colorHex) };
        tx.update(vref, v.fields);
        Object.assign(old, v.fields);
      } else {
        const data = Object.assign({}, v.fields, { images: [], placeholder: true, soldOut: false, soldOutSource: null, soldOutAt: null, restockedAt: null }, demo);
        tx.set(vref, data);
        variants.set(vref.id, Object.assign({ id: vref.id }, data));
        varBefore[vref.id] = null;
      }
      varAfter[vref.id] = v.fields;
      variantIds.push(vref.id);
    }
    const allVariants = [...variants.values()];
    const cat = categories.byId.get(merged.categoryId);
    const computed = {
      keywords: C.buildKeywords(merged, cat && cat.name, allVariants.map((v) => v.colorName)),
      colorSummary: C.colorSummaryOf(allVariants),
      soldOutAll: C.soldOutAllOf(allVariants),
    };
    const write = Object.assign(isNew ? merged : changes, computed);
    if (isNew) tx.set(ref, Object.assign(write, demo)); else tx.update(ref, write);

    // לפני / אחרי: רק השדות שהשתנו
    const before = {}; const after = {};
    for (const [k, v] of Object.entries(isNew ? merged : changes)) {
      if (isNew || JSON.stringify(nn(existing[k])) !== JSON.stringify(v)) { before[k] = isNew ? null : nn(existing[k]); after[k] = v; }
    }
    if (Object.keys(varAfter).length) { before.variants = varBefore; after.variants = varAfter; }
    // מחיר פרטי השתנה ויש עלות ← ציון הרווחיות מחושב מחדש
    if (costSnap && costSnap.exists && typeof costSnap.get('cost') === 'number') {
      const score = marginScore(fromShekels(merged.pricePrivate), fromShekels(costSnap.get('cost')), vat);
      if (score !== nn(costSnap.get('marginScore'))) tx.update(costSnap.ref, { marginScore: score, updatedBy: who.uid });
    }
    const [aref, adata] = auditDoc(db, who.uid, isNew ? 'product_create' : 'product_update', 'products/' + ref.id, before, after);
    tx.set(aref, adata);
    return { productId: ref.id, created: isNew, variantIds };
  });
}

// =====================================================================================
// saveCategory – יצירה או עריכה של קטגוריה (שם, קטגוריית אב, סדר, פעילה, מוצרי אפייה, תמונה). רק מנהל.
// קלט: { categoryId?, category: { name, parentId, order, active, isBakingProduct }, image?: { data /* base64 */ } }
// =====================================================================================
const CATEGORY_FIELDS = ['name', 'parentId', 'order', 'active', 'isBakingProduct'];
async function assertBakingCategoryOk(db, tx, ref) {
  const q = db.collection('products').where('categoryId', '==', ref.id);
  const s = tx ? await tx.get(q) : await q.get();
  const n = s.docs.filter((d) => !C.hasKashrut(d.data())).length;
  if (n > 0) {
    throw new HttpsError('failed-precondition', `אי אפשר להפוך את הקטגוריה ל"מוצרי אפייה": יש בה ${n} מוצרים בלי כשרות. הוסיפו להם כשרות קודם, או העבירו אותם לקטגוריה אחרת`, { reason: 'baking-without-kashrut', count: n });
  }
}
async function saveCategory(request, bucket) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['categoryId', 'category', 'image'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const categoryId = input.categoryId == null ? null : id(input.categoryId, 'קטגוריה');
  const cIn = input.category == null ? {} : input.category;
  if (typeof cIn !== 'object' || Array.isArray(cIn)) throw bad('פרטי הקטגוריה לא תקינים', 'bad-input');
  const changes = {}; const errors = [];
  for (const k of Object.keys(cIn)) {
    if (!CATEGORY_FIELDS.includes(k)) { errors.push(`שדה לא מוכר: ${k}`); continue; }
    try {
      if (k === 'name') changes.name = C.str(cIn.name, 'שם הקטגוריה', { required: true, max: 100 });
      if (k === 'parentId') changes.parentId = cIn.parentId == null || cIn.parentId === '' ? null : id(cIn.parentId, 'קטגוריית אב');
      if (k === 'order') changes.order = C.int(cIn.order, 'סדר', 0, 100000);
      if (k === 'active') changes.active = C.bool(cIn.active, 'פעילה');
      if (k === 'isBakingProduct') changes.isBakingProduct = C.bool(cIn.isBakingProduct, 'מוצרי אפייה');
    } catch (e) { if (e instanceof FieldError || e instanceof HttpsError) errors.push(e.message); else throw e; }
  }
  if (errors.length) throw errorsToHttps(errors);
  const imageBuf = input.image == null ? null : decodeImage(input.image, 'תמונת הקטגוריה');
  const db = getFirestore();
  const ref = categoryId ? db.doc('categories/' + categoryId) : db.collection('categories').doc();
  if (changes.parentId && changes.parentId === ref.id) throw bad('קטגוריה לא יכולה להיות האב של עצמה', 'self-parent');
  // קטגוריה שהופכת ל"מוצרי אפייה": כל מוצר בה נחשב מוצר אפייה, ולכן חייב כשרות. בודקים לפני שמירת התמונה, ושוב בתוך הטרנזקציה.
  if (changes.isBakingProduct === true && categoryId) {
    const cur = await ref.get();
    if (cur.exists && cur.get('isBakingProduct') !== true) await assertBakingCategoryOk(db, null, ref);
  }
  // התמונה נשמרת לפני הכתיבה במסד, בשם חדש בכל פעם (כך אין בעיית זיכרון-מטמון בדפדפן)
  if (imageBuf) changes.imagePath = await storeWebp(bucket, imageBuf, `categories/${ref.id}_${Date.now()}.webp`, 800);
  return db.runTransaction(async (tx) => {
    const snap = categoryId ? await tx.get(ref) : null;
    if (categoryId && !snap.exists) throw new HttpsError('not-found', 'הקטגוריה לא נמצאה', { reason: 'no-category' });
    if (changes.parentId) {
      const p = await tx.get(db.doc('categories/' + changes.parentId));
      if (!p.exists) throw new HttpsError('not-found', 'קטגוריית האב לא נמצאה', { reason: 'no-parent' });
    }
    const existing = snap ? snap.data() : null;
    const demo = existing ? {} : await demoMark(db, tx);
    if (existing && changes.isBakingProduct === true && existing.isBakingProduct !== true) await assertBakingCategoryOk(db, tx, ref);
    const data = existing ? changes : Object.assign({ parentId: null, order: 0, active: true, isBakingProduct: false, imagePath: null }, changes);
    if (!existing && !data.name) throw bad('שם הקטגוריה: חובה בקטגוריה חדשה', 'invalid-fields');
    const before = {}; const after = {};
    for (const [k, v] of Object.entries(data)) if (!existing || JSON.stringify(nn(existing[k])) !== JSON.stringify(v)) { before[k] = existing ? nn(existing[k]) : null; after[k] = v; }
    if (existing) tx.update(ref, data); else tx.set(ref, Object.assign({}, data, demo));
    const [aref, adata] = auditDoc(db, who.uid, existing ? 'category_update' : 'category_create', 'categories/' + ref.id, before, after);
    tx.set(aref, adata);
    return { categoryId: ref.id, created: !existing, imagePath: nn(data.imagePath === undefined && existing ? existing.imagePath : data.imagePath) };
  });
}

// =====================================================================================
// setProductCost – מחיר עלות לחבילה, בלי מע"מ, ו"עדיפות לעוזר". רק מנהל. ציון הרווחיות מחושב כאן.
// קלט: { productId, cost /* בלי מע"מ, או null למחיקת הערך */, assistantPriority? /* 0–3 */ }
// פלט: { productId, cost, costWithVat, vatPercent, marginScore, assistantPriority }
// ביומן: action 'product_cost', before ו-after (cost, assistantPriority, marginScore).
// =====================================================================================
async function setProductCost(request) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['productId', 'cost', 'assistantPriority'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const productId = id(input.productId, 'מוצר');
  let costAg; let prio;
  try {
    if (!('cost' in input)) throw new FieldError('מחיר עלות: חסר ערך (או null למחיקה)');
    costAg = parseMoney(input.cost, 'מחיר עלות', { allowNull: true });
    if (input.assistantPriority !== undefined) prio = C.int(input.assistantPriority, 'עדיפות לעוזר', 0, 3);
  } catch (e) { if (e instanceof FieldError) throw bad(e.message, 'invalid-fields', { errors: [e.message] }); throw e; }
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const p = await tx.get(db.doc('products/' + productId));
    if (!p.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-product' });
    const ref = db.doc('product_costs/' + productId);
    const s = await tx.get(ref);
    const vat = await vatRateOf(db, tx);
    const demo = s.exists ? {} : await demoMark(db, tx);
    const old = s.exists ? s.data() : {};
    const cost = toShekels(costAg);
    const score = marginScore(fromShekels(p.get('pricePrivate')), costAg, vat);
    const next = {
      cost, assistantPriority: prio !== undefined ? prio : (typeof old.assistantPriority === 'number' ? old.assistantPriority : 0),
      marginScore: score, updatedBy: who.uid,
    };
    tx.set(ref, Object.assign({}, next, demo), { merge: true });
    const before = { cost: nn(old.cost), assistantPriority: nn(old.assistantPriority), marginScore: nn(old.marginScore) };
    const after = { cost: next.cost, assistantPriority: next.assistantPriority, marginScore: next.marginScore };
    const [aref, adata] = auditDoc(db, who.uid, 'product_cost', 'product_costs/' + productId, before, after);
    tx.set(aref, adata);
    return { productId, cost, costWithVat: toShekels(withVat(costAg, vat)), vatPercent: vat, marginScore: score, assistantPriority: next.assistantPriority };
  });
}

// =====================================================================================
// setWholesalePrices – מחיר סיטונאי בסיסי (wholesale_prices), או מחיר אישי לסיטונאי אחד (wholesale_terms/{uid}/prices).
// רק מנהל. קלט: { customerUid?, prices: [{ productId, price /* בלי מע"מ (החלטת המשתמש 29.10), או null להסרה */ }] } – עד 500 בבת אחת.
// שינוי כללי (בלי customerUid) – שני שלבים (החלטת המשתמש 29.10, סעיף 5):
//   preview: true  ← לא כותב. מחזיר fixedPriceCustomers: לקוחות שיש להם מחיר קבוע למוצרים האלה.
//   fixedPrices: [{ customerUid, productId, action: 'keep' | 'same_percent' | 'set', price? }] ← מה לעשות עם כל מחיר קבוע.
//   ברירת המחדל לכל מחיר קבוע שלא נבחר: 'keep' (להשאיר).
// =====================================================================================
async function setWholesalePrices(request) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['customerUid', 'prices', 'preview', 'fixedPrices'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const customerUid = input.customerUid == null ? null : id(input.customerUid, 'לקוח');
  if (customerUid && (input.preview != null || input.fixedPrices != null)) throw bad('preview ו-fixedPrices – רק בשינוי כללי (בלי customerUid)', 'bad-input');
  if (input.preview != null && typeof input.preview !== 'boolean') throw bad('preview: כן או לא', 'bad-input');
  if (!Array.isArray(input.prices) || input.prices.length < 1 || input.prices.length > 500) throw bad('מחירים: רשימה של 1 עד 500 מוצרים', 'bad-prices');
  const errors = []; const seen = new Set();
  const rows = input.prices.map((r, i) => {
    const L = `שורה ${i + 1}`;
    if (!r || typeof r !== 'object') { errors.push(`${L}: לא תקינה`); return null; }
    if (typeof r.productId !== 'string' || !C.ID_RE.test(r.productId)) { errors.push(`${L}: מזהה מוצר לא תקין`); return null; }
    if (seen.has(r.productId)) errors.push(`${L}: המוצר ${r.productId} מופיע פעמיים`);
    seen.add(r.productId);
    try { return { productId: r.productId, ag: parseMoney(r.price, `${L} – מחיר סיטונאי`, { allowNull: true, allowZero: false }) }; } catch (e) {
      if (e instanceof FieldError) { errors.push(e.message); return null; } throw e;
    }
  });
  // החלטות על מחירים קבועים של לקוחות
  const fixedIn = input.fixedPrices == null ? [] : input.fixedPrices;
  if (!Array.isArray(fixedIn) || fixedIn.length > 2000) throw bad('fixedPrices: רשימה לא תקינה', 'bad-input');
  const fixed = new Map();
  fixedIn.forEach((f, i) => {
    const L = `מחיר קבוע ${i + 1}`;
    if (!f || typeof f !== 'object' || typeof f.customerUid !== 'string' || !C.ID_RE.test(f.customerUid) || typeof f.productId !== 'string' || !seen.has(f.productId)) { errors.push(`${L}: לא תקין (המוצר חייב להיות ברשימת המחירים)`); return; }
    if (!['keep', 'same_percent', 'set'].includes(f.action)) { errors.push(`${L}: action – keep, same_percent או set`); return; }
    let ag = null;
    if (f.action === 'set') { try { ag = parseMoney(f.price, `${L} – מחיר`, { allowZero: false }); } catch (e) { if (e instanceof FieldError) { errors.push(e.message); return; } throw e; } }
    fixed.set(`${f.customerUid}|${f.productId}`, { action: f.action, ag });
  });
  if (errors.length) throw errorsToHttps(errors);
  const db = getFirestore();
  // לקוחות סיטונאים שיש להם מחיר קבוע לאחד המוצרים (רק בשינוי כללי)
  const findFixed = async (tx) => {
    if (customerUid) return [];
    const ws = await tx.get(db.collection('customers').where('type', '==', 'customer_wholesale'));
    const refs = [];
    for (const c of ws.docs) for (const r of rows) refs.push({ c, productId: r.productId, ref: db.doc(`wholesale_terms/${c.id}/prices/${r.productId}`) });
    const out = [];
    for (let i = 0; i < refs.length; i += 300) {
      const part = refs.slice(i, i + 300);
      const snaps = await tx.getAll(...part.map((x) => x.ref));
      snaps.forEach((sn, j) => { if (sn.exists && typeof sn.get('price') === 'number') out.push({ customerUid: part[j].c.id, customerName: part[j].c.get('companyName') || part[j].c.get('name') || null, productId: part[j].productId, price: sn.get('price'), ref: part[j].ref }); });
    }
    return out;
  };
  if (input.preview === true) {
    return db.runTransaction(async (tx) => {
      const list = await findFixed(tx);
      return { preview: true, fixedPriceCustomers: list.map(({ ref, ...x }) => x) };
    });
  }
  const res = await db.runTransaction(async (tx) => {
    const fixedList = await findFixed(tx);
    if (customerUid) {
      const c = await tx.get(db.doc('customers/' + customerUid));
      if (!c.exists || c.get('type') !== 'customer_wholesale') throw new HttpsError('not-found', 'הלקוח אינו סיטונאי', { reason: 'not-wholesale' });
    }
    const pSnaps = await tx.getAll(...rows.map((r) => db.doc('products/' + r.productId)));
    const missing = pSnaps.filter((s) => !s.exists).map((s) => s.id);
    if (missing.length) throw new HttpsError('not-found', `מוצרים שלא נמצאו: ${missing.slice(0, 10).join(', ')}`, { reason: 'no-product', missing });
    const refs = rows.map((r) => (customerUid ? db.doc(`wholesale_terms/${customerUid}/prices/${r.productId}`) : db.doc('wholesale_prices/' + r.productId)));
    const olds = await tx.getAll(...refs);
    const demo = await demoMark(db, tx);
    const before = {}; const after = {};
    const oldBase = new Map();
    rows.forEach((r, i) => {
      const old = olds[i].exists ? nn(olds[i].get('price')) : null;
      oldBase.set(r.productId, old);
      const price = toShekels(r.ag);
      if (old === price) return;
      before[r.productId] = old; after[r.productId] = price;
      if (price === null) tx.delete(refs[i]); else tx.set(refs[i], Object.assign({ price, updatedBy: who.uid }, olds[i].exists ? {} : demo));
    });
    // מחירים קבועים של לקוחות: רק מי שנבחר משתנה
    const fixedBefore = {}; const fixedAfter = {};
    const fixedErrors = [];
    for (const f of fixedList) {
      const d = fixed.get(`${f.customerUid}|${f.productId}`);
      if (!d || d.action === 'keep') continue;
      let ag;
      if (d.action === 'set') ag = d.ag;
      else {
        const ob = fromShekels(oldBase.get(f.productId));
        const nb = rows.find((r) => r.productId === f.productId).ag;
        if (!ob || !nb) { fixedErrors.push(`${f.customerUid}/${f.productId}: אי אפשר "באותו אחוז" בלי מחיר ישן וחדש`); continue; }
        ag = Math.round((fromShekels(f.price) * nb) / ob);
      }
      const key = `${f.customerUid}/${f.productId}`;
      fixedBefore[key] = f.price; fixedAfter[key] = toShekels(ag);
      tx.set(f.ref, { price: toShekels(ag), updatedBy: who.uid });
    }
    if (fixedErrors.length) throw errorsToHttps(fixedErrors);
    const changed = Object.keys(after).length;
    if (changed) {
      const target = customerUid ? `wholesale_terms/${customerUid}/prices` : 'wholesale_prices';
      const [aref, adata] = auditDoc(db, who.uid, customerUid ? 'wholesale_personal_price' : 'wholesale_price', target, before, after);
      tx.set(aref, adata);
    }
    if (Object.keys(fixedAfter).length) {
      const [aref, adata] = auditDoc(db, who.uid, 'wholesale_fixed_price_update', 'wholesale_terms/*/prices', fixedBefore, fixedAfter);
      tx.set(aref, adata);
    }
    return {
      changed, unchanged: rows.length - changed, fixedChanged: Object.keys(fixedAfter).length,
      fixedPriceCustomers: fixedList.map(({ ref, ...x }) => Object.assign(x, fixedAfter[`${x.customerUid}/${x.productId}`] !== undefined ? { newPrice: fixedAfter[`${x.customerUid}/${x.productId}`] } : {})),
    };
  });
  // שלב 2.5: שינוי במחירון הסיטונאי ← התראת אבטחה (פרק 7.3)
  if (res.changed || res.fixedChanged) await require('./securityAlerts').afterPriceChange(db, { changedProducts: res.changed, wholesale: true });
  return res;
}

// =====================================================================================
// setVariantSoldOut – "אזל" או "המלאי התחדש", ידנית, לצבע אחד. רק מנהל (soldOutSource = 'manager').
// מי סימן – ב-variant_internal (רק צוות קורא). soldOutAll במוצר מחושב מחדש.
// =====================================================================================
async function setVariantSoldOut(request) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['productId', 'variantId', 'soldOut'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const productId = id(input.productId, 'מוצר');
  const variantId = id(input.variantId, 'צבע');
  if (typeof input.soldOut !== 'boolean') throw bad('soldOut: צריך להיות כן או לא', 'invalid-fields');
  const db = getFirestore();
  const pref = db.doc('products/' + productId);
  return db.runTransaction(async (tx) => {
    const p = await tx.get(pref);
    if (!p.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-product' });
    const vs = await tx.get(db.collection(`products/${productId}/product_variants`));
    const v = vs.docs.find((d) => d.id === variantId);
    if (!v) throw new HttpsError('not-found', 'הצבע לא נמצא', { reason: 'no-variant' });
    const at = nowIso();
    const before = { soldOut: v.get('soldOut') === true, soldOutSource: nn(v.get('soldOutSource')) };
    const upd = input.soldOut ? { soldOut: true, soldOutSource: 'manager', soldOutAt: at } : { soldOut: false, soldOutSource: null, restockedAt: at };
    const internal = input.soldOut ? { soldOutBy: who.uid, soldOutOrderId: null } : { restockedBy: who.uid };
    tx.update(v.ref, upd);
    tx.set(db.doc(`products/${productId}/variant_internal/${variantId}`), internal, { merge: true });
    const all = vs.docs.map((d) => (d.id === variantId ? { soldOut: input.soldOut } : { soldOut: d.get('soldOut') === true }));
    const soldOutAll = C.soldOutAllOf(all);
    if (soldOutAll !== (p.get('soldOutAll') === true)) tx.update(pref, { soldOutAll });
    const [aref, adata] = auditDoc(db, who.uid, 'variant_sold_out', `products/${productId}/product_variants/${variantId}`, before, { soldOut: upd.soldOut, soldOutSource: upd.soldOutSource });
    tx.set(aref, adata);
    return { productId, variantId, soldOut: input.soldOut, soldOutAll };
  });
}

// =====================================================================================
// importProducts – ייבוא בכמות. רק מנהל.
// קלט: { mode: 'preview' | 'commit', rows: [{ sku, name, categoryId /* מזהה או שם */, pricePrivate, ..., wholesalePrice, cost }], previewHash /* ב-commit */ }
// preview: לא כותב כלום. מחזיר counts (added / updated / unchanged / error), שורות עם שגיאות ושינויים, ו-previewHash.
// commit: מחשב שוב, ואם הטביעה שונה מ-previewHash – מסרב. אחרת כותב בדיוק את השורות added ו-updated. שורות error לא נכתבות.
// =====================================================================================
async function loadImportState(db, rows) {
  const skus = [...new Set(rows.map((r) => (r && typeof r === 'object' && !Array.isArray(r) ? C.normSku(r.sku) : null)).filter(Boolean))];
  const productsBySku = new Map();
  const chunks = [];
  for (let i = 0; i < skus.length; i += 30) chunks.push(skus.slice(i, i + 30));
  const snaps = await Promise.all(chunks.map((ch) => db.collection('products').where('sku', 'in', ch).get()));
  for (const s of snaps) for (const d of s.docs) {
    const k = d.get('sku');
    productsBySku.set(k, (productsBySku.get(k) || []).concat([{ id: d.id, data: d.data() }]));
  }
  const ids = [...productsBySku.values()].flat().map((x) => x.id);
  const costs = new Map(); const wholesale = new Map();
  for (let i = 0; i < ids.length; i += 300) {
    const part = ids.slice(i, i + 300);
    const [cs, ws] = await Promise.all([
      db.getAll(...part.map((x) => db.doc('product_costs/' + x))),
      db.getAll(...part.map((x) => db.doc('wholesale_prices/' + x))),
    ]);
    cs.forEach((s) => { if (s.exists) costs.set(s.id, s.data()); });
    ws.forEach((s) => { if (s.exists) wholesale.set(s.id, s.data()); });
  }
  const [categories, vatPct] = await Promise.all([loadCategories(db), vatRateOf(db)]);
  return { categories, productsBySku, costs, wholesale, vatPct };
}

async function importProducts(request) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['mode', 'rows', 'previewHash'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  if (input.mode !== 'preview' && input.mode !== 'commit') throw bad('mode: preview או commit', 'bad-mode');
  if (!Array.isArray(input.rows) || input.rows.length < 1) throw bad('אין שורות לייבוא', 'no-rows');
  if (input.rows.length > MAX_ROWS) throw bad(`עד ${MAX_ROWS} שורות בבת אחת`, 'too-many-rows');
  const rn = excelRowNumbers(input.rows);
  if (rn.error) throw bad(rn.error, 'bad-excel-row');
  const t0 = Date.now();
  const db = getFirestore();
  const state = await loadImportState(db, input.rows);
  const plan = planImport(input.rows, state, rn.nums);
  const rows = plan.entries.filter((e) => e.result !== 'unchanged').map((e) => ({ row: e.row, sku: e.sku, result: e.result, productId: e.productId, errors: e.errors, changes: e.changes }));
  if (input.mode === 'preview') {
    return { mode: 'preview', counts: plan.counts, total: plan.entries.length, rows, previewHash: plan.hash, ms: Date.now() - t0 };
  }
  if (typeof input.previewHash !== 'string' || input.previewHash !== plan.hash) {
    throw new HttpsError('failed-precondition', 'הנתונים השתנו מאז התצוגה המקדימה (בקובץ או במסד). הצג תצוגה מקדימה חדשה ואשר שוב', { reason: 'preview-mismatch' });
  }
  // --- כתיבה ---
  const at = nowIso();
  const demo = await demoMark(db);
  const ops = [];
  const written = {};
  const catName = (cid) => { const c = state.categories.byId.get(cid); return c ? c.name : null; };
  // לעדכון מילות החיפוש במוצר קיים שהשם או הקטגוריה שלו השתנו – צריך את שמות הצבעים
  const needColors = plan.entries.filter((e) => e.result === 'updated' && (e.changes.name || e.changes.categoryId || e.changes.sku));
  const colorNames = new Map();
  await Promise.all(needColors.map(async (e) => {
    const vs = await db.collection(`products/${e.productId}/product_variants`).get();
    colorNames.set(e.productId, vs.docs.map((d) => d.get('colorName')));
  }));
  for (const e of plan.entries) {
    if (e.result !== 'added' && e.result !== 'updated') continue;
    const pid = e.productId || db.collection('products').doc().id;
    written[e.row] = pid;
    const pFields = {};
    for (const [k, ch] of Object.entries(e.changes)) if (C.PRODUCT_FIELDS.includes(k)) pFields[k] = ch.after;
    if (e.result === 'added') {
      Object.assign(pFields, { keywords: C.buildKeywords(pFields, catName(pFields.categoryId), []), colorSummary: [], soldOutAll: false }, demo);
      ops.push(['set', db.doc('products/' + pid), pFields]);
    } else if (Object.keys(pFields).length) {
      if (colorNames.has(pid)) {
        const existing = state.productsBySku.get(e.sku)[0].data;
        const m = Object.assign({}, existing, pFields);
        pFields.keywords = C.buildKeywords(m, catName(m.categoryId), colorNames.get(pid));
      }
      ops.push(['update', db.doc('products/' + pid), pFields]);
    }
    const costUpd = {};
    if (e.changes.cost) costUpd.cost = e.changes.cost.after;
    if (e.changes.marginScore) costUpd.marginScore = e.changes.marginScore.after;
    if (Object.keys(costUpd).length) {
      if (e.result === 'added' || !state.costs.has(pid)) Object.assign(costUpd, { assistantPriority: 0 }, demo);
      costUpd.updatedBy = who.uid;
      ops.push(['merge', db.doc('product_costs/' + pid), costUpd]);
    }
    if (e.changes.wholesalePrice) {
      if (e.changes.wholesalePrice.after === null) ops.push(['delete', db.doc('wholesale_prices/' + pid)]);
      else ops.push(['set', db.doc('wholesale_prices/' + pid), Object.assign({ price: e.changes.wholesalePrice.after, updatedBy: who.uid }, state.wholesale.has(pid) ? {} : demo)]);
    }
    const before = {}; const after = {};
    for (const [k, ch] of Object.entries(e.changes)) { before[k] = ch.before; after[k] = ch.after; }
    ops.push(['set', db.collection('audit_log').doc(), { actorUid: who.uid, action: 'product_import', target: 'products/' + pid, before: e.result === 'added' ? null : before, after, at }]);
  }
  ops.push(['set', db.collection('audit_log').doc(), { actorUid: who.uid, action: 'product_import_commit', target: 'products', before: null, after: { counts: plan.counts, previewHash: plan.hash }, at }]);
  // Firestore: עד 500 פעולות בכל batch. הכתיבה לא אטומית בין ה-batch-ים (הסבר בדוח).
  for (let i = 0; i < ops.length; i += 450) {
    const b = db.batch();
    for (const [kind, ref, data] of ops.slice(i, i + 450)) {
      if (kind === 'set') b.set(ref, data);
      else if (kind === 'merge') b.set(ref, data, { merge: true });
      else if (kind === 'update') b.update(ref, data);
      else if (kind === 'delete') b.delete(ref);
    }
    await b.commit();
  }
  // שלב 2.5: יותר מ-securityAlerts.priceChangeProducts מוצרים עם שינוי מחיר, או שינוי במחירון הסיטונאי ← התראת אבטחה
  const priced = plan.entries.filter((e) => e.changes && ((e.result === 'updated' && e.changes.pricePrivate) || e.changes.wholesalePrice));
  if (priced.length) await require('./securityAlerts').afterPriceChange(db, { changedProducts: priced.length, wholesale: priced.some((e) => e.changes.wholesalePrice) });
  return {
    mode: 'commit', counts: plan.counts, total: plan.entries.length, previewHash: plan.hash,
    written: Object.entries(written).map(([row, productId]) => ({ row: Number(row), productId })), ms: Date.now() - t0,
  };
}

// =====================================================================================
// processProductPhoto – עובד פעיל או מנהל. הצילום המקורי כבר הועלה ל-product_photos_raw/ (לפי כללי Storage).
// השרת: בודק את הקובץ, "מסיר רקע" במצב דמה (בלי שינוי ובלי שירות חיצוני), מקטין ל-3 גדלים WebP,
// שומר אותם בתיקייה הפנימית product_photos_raw/processed/{jobId}/ (רק צוות קורא), ומציע שיוך לפי המק"ט בשם הקובץ.
// קלט: { rawPath, fileName?, mode?: 'regular' | 'guided', productId?, variantId? }
// פלט: { jobId, status: 'ready_for_review', suggestedProductId, suggestedVariantId, processedPaths }
// =====================================================================================
// הגבלת קצב: עד P.PHOTO_JOBS_PER_HOUR עיבודים בשעה לכל משתמש (הנחה). המונה נשמר במסמך staff של המשתמש (photoRate),
// שאותו רק השרת כותב. מנהל שאין לו מסמך staff (רק admins) – לא מוגבל.
async function reservePhotoQuota(uid) {
  const db = getFirestore();
  const ref = db.doc('staff/' + uid);
  const hour = new Date().toISOString().slice(0, 13);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return;
    const r = s.get('photoRate');
    const count = r && r.hour === hour && typeof r.count === 'number' ? r.count : 0;
    if (count >= P.PHOTO_JOBS_PER_HOUR) {
      throw new HttpsError('resource-exhausted', `הגעת למגבלה של ${P.PHOTO_JOBS_PER_HOUR} תמונות בשעה. אפשר להמשיך בשעה הבאה`, { reason: 'photo-rate-limit', limit: P.PHOTO_JOBS_PER_HOUR });
    }
    tx.update(ref, { photoRate: { hour, count: count + 1 } });
  });
}

async function processProductPhoto(request, bucket) {
  const who = await requireStaff(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['rawPath', 'fileName', 'mode', 'productId', 'variantId'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const rawPath = typeof input.rawPath === 'string' ? input.rawPath : '';
  if (!/^product_photos_raw\/[A-Za-z0-9_.\-/]{1,300}$/.test(rawPath) || rawPath.includes('..') || rawPath.startsWith('product_photos_raw/processed/')) {
    throw bad('נתיב הצילום המקורי לא תקין (צריך להיות בתיקייה product_photos_raw/)', 'bad-raw-path');
  }
  const mode = input.mode == null ? 'regular' : input.mode;
  if (!['regular', 'guided'].includes(mode)) throw bad('mode: regular או guided', 'bad-mode');
  const fileName = input.fileName == null ? rawPath.split('/').pop() : C.str(input.fileName, 'שם הקובץ', { max: 200 });
  const file = bucket.file(rawPath);
  const [exists] = await file.exists();
  if (!exists) throw new HttpsError('not-found', 'הצילום המקורי לא נמצא בשרת. העלה אותו קודם', { reason: 'no-raw-file' });
  await reservePhotoQuota(who.uid);
  const [meta] = await file.getMetadata();
  if (Number(meta.size) > 15 * 1024 * 1024) throw bad('הצילום גדול מ-15MB', 'raw-too-big');
  const [buf] = await file.download();
  try { await P.checkImage(buf); } catch (e) { if (e instanceof P.PhotoError) throw bad(e.message, 'bad-image'); throw e; }

  const db = getFirestore();
  // הצעת שיוך: קודם מה שנשלח במפורש (צילום מודרך), אחרת לפי המק"ט בשם הקובץ
  let suggestedProductId = null; let suggestedVariantId = null;
  if (input.productId != null) {
    suggestedProductId = id(input.productId, 'מוצר');
    const p = await db.doc('products/' + suggestedProductId).get();
    if (!p.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-product' });
    if (input.variantId != null) suggestedVariantId = id(input.variantId, 'צבע');
  } else {
    const parsed = P.parseFileName(fileName);
    if (parsed) {
      let q = await db.collection('products').where('sku', '==', parsed.sku).limit(2).get();
      if (q.empty && parsed.sku !== parsed.sku.toUpperCase()) q = await db.collection('products').where('sku', '==', parsed.sku.toUpperCase()).limit(2).get();
      if (q.size === 1) {
        suggestedProductId = q.docs[0].id;
        const vs = await db.collection(`products/${q.docs[0].id}/product_variants`).get();
        suggestedVariantId = P.matchVariant(parsed.colorCode, vs.docs.map((d) => Object.assign({ id: d.id }, d.data())));
      }
    }
  }
  // תור העיבוד (החלטת המשתמש 29.10, סעיף 9): כל תמונה היא עבודה עם סטטוס משלה, וכמה עבודות רצות במקביל
  // (קריאה אחת לכל תמונה). steps – השלבים של העבודה. בשלב 4 יתווסף model3d (היום 'none'); האישור (assignProductPhoto) נשאר לפני פרסום.
  const jref = db.collection('photo_jobs').doc();
  const job = {
    productId: null, variantId: null, mode, rawPaths: [rawPath], processedPaths: [], status: 'processing',
    steps: { resize: 'processing', backgroundRemoval: 'pending', model3d: 'none' }, errorMessage: null, createdAt: nowIso(),
    uploadedBy: who.uid, approvedBy: null, fileName, suggestedProductId, suggestedVariantId,
  };
  Object.assign(job, await demoMark(db));
  await jref.set(job);
  const processedPaths = [];
  try {
    const sizes = await P.makeSizes(buf);
    for (const [name, b] of Object.entries(sizes)) {
      const p = `product_photos_raw/processed/${jref.id}/${name}.webp`;
      await bucket.file(p).save(b, { contentType: 'image/webp', resumable: false });
      processedPaths.push(p);
    }
  } catch (e) {
    await jref.update({ status: 'failed', 'steps.resize': 'failed', errorMessage: e instanceof P.PhotoError ? e.message : 'העיבוד נכשל. נסו שוב' });
    if (e instanceof P.PhotoError) throw bad(e.message, 'bad-image');
    throw e;
  }
  const done = { processedPaths, status: 'ready_for_review', steps: { resize: 'done', backgroundRemoval: 'mock', model3d: 'none' } };
  const b = db.batch();
  b.update(jref, done);
  const [aref, adata] = auditDoc(db, who.uid, 'photo_process', 'photo_jobs/' + jref.id, null, { rawPath, fileName, suggestedProductId, suggestedVariantId });
  b.set(aref, adata);
  await b.commit();
  return { jobId: jref.id, status: done.status, steps: done.steps, suggestedProductId, suggestedVariantId, processedPaths };
}

// =====================================================================================
// assignProductPhoto – המנהל מאשר שיוך של תמונה מעובדת למוצר ולצבע (או דוחה אותה). רק מנהל.
// קלט: { jobId, decision: 'approve' | 'reject', productId, variantId, angle?, isMain? }
// באישור: 3 הגדלים מועתקים ל-products/{productId}/{variantId}/{angle}_{n}[ _small | _large ].webp, והתמונה נוספת ל-images של הצבע.
// =====================================================================================
async function assignProductPhoto(request, bucket) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['jobId', 'decision', 'productId', 'variantId', 'angle', 'isMain'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const jobId = id(input.jobId, 'עבודת צילום');
  if (!['approve', 'reject'].includes(input.decision)) throw bad('decision: approve או reject', 'bad-decision');
  const db = getFirestore();
  const jref = db.doc('photo_jobs/' + jobId);
  const js = await jref.get();
  if (!js.exists) throw new HttpsError('not-found', 'עבודת הצילום לא נמצאה', { reason: 'no-job' });
  const job = js.data();
  if (job.status !== 'ready_for_review') throw new HttpsError('failed-precondition', 'התמונה הזו כבר טופלה', { reason: 'job-done' });

  if (input.decision === 'reject') {
    return db.runTransaction(async (tx) => {
      const s = await tx.get(jref);
      if (s.get('status') !== 'ready_for_review') throw new HttpsError('failed-precondition', 'התמונה הזו כבר טופלה', { reason: 'job-done' });
      tx.update(jref, { status: 'rejected', approvedBy: who.uid });
      const [aref, adata] = auditDoc(db, who.uid, 'photo_reject', 'photo_jobs/' + jobId, { status: 'ready_for_review' }, { status: 'rejected' });
      tx.set(aref, adata);
      return { jobId, status: 'rejected' };
    });
  }
  const productId = id(input.productId, 'מוצר');
  const variantId = id(input.variantId, 'צבע');
  const parsed = P.parseFileName(job.fileName) || {};
  const angle = input.angle == null ? (parsed.angle || 'front') : input.angle;
  if (!P.ANGLES.includes(angle)) throw bad(`זווית: אחת מ-${P.ANGLES.join(', ')}`, 'bad-angle');
  if (input.isMain != null && typeof input.isMain !== 'boolean') throw bad('isMain: כן או לא', 'invalid-fields');
  const vref = db.doc(`products/${productId}/product_variants/${variantId}`);
  const vs0 = await vref.get();
  if (!vs0.exists) throw new HttpsError('not-found', 'המוצר או הצבע לא נמצאו', { reason: 'no-variant' });
  const sizeOf = (p) => p.split('/').pop().replace('.webp', '');
  const src = Object.fromEntries((job.processedPaths || []).map((p) => [sizeOf(p), p]));
  if (!src.small || !src.medium || !src.large) throw new HttpsError('failed-precondition', 'חסרים קבצים מעובדים לתמונה הזו', { reason: 'no-processed' });
  // מספר פנוי לזווית הזו בצבע הזה. מעתיקים לפני העדכון במסד; אם המספר נתפס בינתיים – העדכון נכשל ומנסים שוב.
  const imgs0 = Array.isArray(vs0.get('images')) ? vs0.get('images') : [];
  const prefix = `products/${productId}/${variantId}/${angle}_`;
  const used = imgs0.filter((im) => im && typeof im.path === 'string' && im.path.startsWith(prefix)).map((im) => Number(im.path.slice(prefix.length).replace('.webp', '')));
  const nums = used.filter(Number.isFinite);
  const n = (nums.length ? Math.max(...nums) : 0) + 1;
  const dest = P.productImagePaths(productId, variantId, angle, n);
  for (const size of ['small', 'medium', 'large']) {
    await bucket.file(src[size]).copy(bucket.file(dest[size]));
    await bucket.file(dest[size]).setMetadata({ contentType: 'image/webp', cacheControl: 'public, max-age=31536000' });
  }
  return db.runTransaction(async (tx) => {
    const s = await tx.get(jref);
    if (s.get('status') !== 'ready_for_review') throw new HttpsError('failed-precondition', 'התמונה הזו כבר טופלה', { reason: 'job-done' });
    const v = await tx.get(vref);
    const imgs = (Array.isArray(v.get('images')) ? v.get('images') : []).map((im) => Object.assign({}, im));
    if (imgs.some((im) => im.path === dest.medium)) throw new HttpsError('aborted', 'תמונה אחרת נשמרה באותו זמן. נסה שוב', { reason: 'race' });
    const isMain = input.isMain === true || !imgs.some((im) => im.isMain === true);
    if (isMain) for (const im of imgs) im.isMain = false;
    const entry = { path: dest.medium, angle, order: n, isMain };
    imgs.push(entry);
    tx.update(vref, { images: imgs, placeholder: false });
    tx.update(jref, { status: 'approved', approvedBy: who.uid, productId, variantId });
    const [aref, adata] = auditDoc(db, who.uid, 'photo_assign', `products/${productId}/product_variants/${variantId}`, { images: imgs.length - 1 }, { added: entry, jobId });
    tx.set(aref, adata);
    return { jobId, status: 'approved', image: entry, paths: dest };
  });
}

// =====================================================================================
// updateSiteSettings – שינוי הגדרות (settings/public, private או manager). רק מנהל. כל שינוי נרשם ביומן, עם לפני ואחרי.
// קלט: { doc: 'public' | 'private' | 'manager', values?: { 'נתיב.בנקודות': ערך }, bannerImage?: { data /* base64 */ } }
// bannerImage: מעלה תמונה לתיקייה site/banners/ ומחזיר את הנתיב, כדי לשים אותו ב-home.banners.
// =====================================================================================
async function updateSiteSettings(request, bucket) {
  const who = await requireManager(request);
  const input = safeInput(request);
  for (const k of Object.keys(input)) if (!['doc', 'values', 'bannerImage'].includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  if (!Object.prototype.hasOwnProperty.call(SETTINGS_FIELDS, input.doc)) throw bad('doc: public, private או manager', 'bad-doc');
  const values = input.values == null ? {} : input.values;
  if (typeof values !== 'object' || Array.isArray(values)) throw bad('values: לא תקין', 'bad-input');
  const { clean, errors } = cleanSettings(input.doc, values);
  if (errors.length) throw errorsToHttps(errors);
  const db = getFirestore();
  let bannerPath = null;
  if (input.bannerImage != null) {
    if (input.doc !== 'public') throw bad('באנר שייך להגדרות public', 'bad-doc');
    bannerPath = await storeWebp(bucket, decodeImage(input.bannerImage, 'תמונת באנר'), `site/banners/${Date.now()}_${crypto.randomBytes(4).toString('hex')}.webp`, 2000);
  }
  // באנרים: כל תמונה חייבת להיות קיימת ב-Storage
  if (clean['home.banners']) {
    for (const b of clean['home.banners']) {
      const [ex] = await bucket.file(b.imagePath).exists();
      if (!ex) throw new HttpsError('not-found', `תמונת הבאנר לא נמצאה: ${b.imagePath}`, { reason: 'no-banner-image' });
    }
  }
  const paths = Object.keys(clean);
  if (!paths.length) {
    if (bannerPath) {
      const [aref, adata] = auditDoc(db, who.uid, 'banner_upload', bannerPath, null, { imagePath: bannerPath });
      await aref.set(adata);
    }
    return { doc: input.doc, changed: 0, bannerPath };
  }
  const ref = db.doc('settings/' + input.doc);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const before = {}; const after = {};
    const upd = [];
    for (const p of paths) {
      const old = s.exists ? nn(s.get(p)) : null;
      if (JSON.stringify(old) === JSON.stringify(clean[p])) continue;
      before[p] = old; after[p] = clean[p];
      upd.push(new FieldPath(...p.split('.')), clean[p]);
    }
    if (!upd.length) return { doc: input.doc, changed: 0, bannerPath };
    if (s.exists) tx.update(ref, ...upd);
    else {
      const obj = {};
      for (const p of Object.keys(after)) { const parts = p.split('.'); let o = obj; parts.slice(0, -1).forEach((x) => { o[x] = o[x] || {}; o = o[x]; }); o[parts[parts.length - 1]] = after[p]; }
      tx.set(ref, obj);
    }
    const [aref, adata] = auditDoc(db, who.uid, 'settings_update', 'settings/' + input.doc, before, after);
    tx.set(aref, adata);
    return { doc: input.doc, changed: Object.keys(after).length, bannerPath };
  });
}

// =====================================================================================
// createWholesaleCustomer – המנהל פותח כרטיס לסיטונאי: חשבון כניסה (מייל, בלי סיסמה), customers/{uid} ו-wholesale_terms/{uid}.
// הסיטונאי מקבל מייל עם קישור להגדרת סיסמה (בשלב 1: ליומן מקומי בלבד). המנהל לא רואה את הקישור ולא את הסיסמה.
// קלט: { email, name, companyName, companyId?, phone?, terms?: { discountPercent, paymentTerms, deferredDays, maxInstallmentsOverride, shippingOverride, minOrderAmount, paymentReminders } }
// =====================================================================================
const TERMS_FIELDS = ['discountPercent', 'paymentTerms', 'deferredDays', 'maxInstallmentsOverride', 'shippingOverride', 'minOrderAmount', 'paymentReminders'];
function cleanTerms(t) {
  const errors = [];
  const out = { discountPercent: null, paymentTerms: 'card', deferredDays: null, maxInstallmentsOverride: null, shippingOverride: null, minOrderAmount: null, paymentReminders: null };
  if (t == null) return { out, errors };
  if (typeof t !== 'object' || Array.isArray(t)) return { out, errors: ['תנאים: לא תקינים'] };
  for (const k of Object.keys(t)) if (!TERMS_FIELDS.includes(k)) errors.push(`תנאים: שדה לא מוכר: ${k}`);
  const run = (fn) => { try { fn(); } catch (e) { if (e instanceof FieldError) errors.push(e.message); else throw e; } };
  run(() => {
    if (t.discountPercent == null || t.discountPercent === '') return;
    const v = t.discountPercent;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new FieldError('הנחה אישית: אחוז בין 0 ל-100');
    if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) throw new FieldError('הנחה אישית: לכל היותר 2 ספרות אחרי הנקודה');
    out.discountPercent = v;
  });
  run(() => { if (t.paymentTerms != null) { if (!['card', 'deferred'].includes(t.paymentTerms)) throw new FieldError('תנאי תשלום: card או deferred'); out.paymentTerms = t.paymentTerms; } });
  run(() => { out.deferredDays = C.int(t.deferredDays, 'ימי שוטף', 1, 365, { allowNull: true }); });
  if (out.paymentTerms === 'deferred' && out.deferredDays == null) errors.push('ימי שוטף: חובה בתנאי תשלום "שוטף"');
  if (out.paymentTerms === 'card') out.deferredDays = null;
  run(() => { if (t.paymentReminders !== undefined) out.paymentReminders = cleanPaymentReminders(t.paymentReminders); });
  run(() => { out.maxInstallmentsOverride = C.int(t.maxInstallmentsOverride, 'מספר תשלומים מרבי', 1, 36, { allowNull: true }); });
  run(() => { out.minOrderAmount = toShekels(parseMoney(t.minOrderAmount, 'מינימום הזמנה', { allowNull: true })); });
  run(() => {
    const s = t.shippingOverride;
    if (s == null) return;
    if (typeof s !== 'object' || Array.isArray(s)) throw new FieldError('תנאי משלוח: לא תקינים');
    for (const k of Object.keys(s)) if (!['fee', 'freeFrom'].includes(k)) throw new FieldError(`תנאי משלוח: שדה לא מוכר: ${k}`);
    out.shippingOverride = {
      fee: toShekels(parseMoney(s.fee, 'תנאי משלוח – דמי משלוח', { allowNull: true })),
      freeFrom: toShekels(parseMoney(s.freeFrom, 'תנאי משלוח – משלוח חינם מ-', { allowNull: true })),
    };
  });
  return { out, errors };
}

async function createWholesaleCustomer(request) {
  const who = await requireManager(request);
  const input = safeInput(request);
  const allowed = ['email', 'name', 'companyName', 'companyId', 'phone', 'terms'];
  for (const k of Object.keys(input)) if (!allowed.includes(k)) throw bad(`שדה לא מוכר: ${k}`, 'unknown-field');
  const errors = [];
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email)) errors.push('מייל: לא תקין');
  const f = {};
  const run = (fn) => { try { fn(); } catch (e) { if (e instanceof FieldError) errors.push(e.message); else throw e; } };
  run(() => { f.name = C.str(input.name, 'שם איש הקשר', { required: true, max: 100 }); });
  run(() => { f.companyName = C.str(input.companyName, 'שם החברה', { required: true, max: 150 }); });
  run(() => { f.companyId = C.str(input.companyId, 'ח"פ / עוסק', { max: 12, acceptNumber: true }); if (f.companyId !== null && !/^\d{5,12}$/.test(f.companyId)) throw new FieldError('ח"פ / עוסק: רק ספרות'); });
  run(() => { f.phone = C.str(input.phone, 'טלפון', { max: 20, acceptNumber: true }); if (f.phone !== null && !/^[0-9+\-\s]{7,20}$/.test(f.phone)) throw new FieldError('טלפון: לא תקין'); });
  const terms = cleanTerms(input.terms);
  errors.push(...terms.errors);
  if (errors.length) throw errorsToHttps(errors);

  const auth = getAuth();
  let user;
  try {
    user = await auth.createUser({ email, displayName: f.name, emailVerified: false, disabled: false });
  } catch (e) {
    if (e && e.code === 'auth/email-already-exists') throw new HttpsError('already-exists', 'כבר יש חשבון עם המייל הזה. אם זה לקוח פרטי שצריך להפוך לסיטונאי – זה עוד לא נתמך', { reason: 'email-exists' });
    throw e;
  }
  const db = getFirestore();
  const at = nowIso();
  const demo = await demoMark(db);
  const customer = Object.assign({ type: 'customer_wholesale', email }, f, { createdVia: 'manager', createdBy: who.uid, active: true }, demo);
  const termsDoc = Object.assign({}, terms.out, { active: true, setBy: who.uid, setAt: at }, demo);
  try {
    const b = db.batch();
    b.create(db.doc('customers/' + user.uid), customer);
    b.create(db.doc('wholesale_terms/' + user.uid), termsDoc);
    const [aref, adata] = auditDoc(db, who.uid, 'wholesale_customer_create', 'customers/' + user.uid, null, { customer, terms: termsDoc });
    b.set(aref, adata);
    await b.commit();
  } catch (e) {
    await auth.deleteUser(user.uid).catch(() => {}); // מבטלים רק את החשבון שנוצר כאן עכשיו
    throw e;
  }
  // מייל עם קישור להגדרת סיסמה. אם השליחה נכשלה – הכרטיס נשאר, ואפשר לשלוח שוב בהמשך.
  let mail = { sent: false };
  try {
    const link = await auth.generatePasswordResetLink(email);
    mail = await sendMail({ to: email, kind: 'wholesale_set_password', subject: 'לארג\' פעמי – הגדרת סיסמה לחשבון הסיטונאי', text: `שלום ${f.name}, נפתח לך חשבון סיטונאי. להגדרת סיסמה: ${link}` });
  } catch (e) {
    mail = { sent: false, reason: 'error' };
  }
  return { customerUid: user.uid, mailSent: mail.sent === true };
}

module.exports = {
  saveProduct, saveCategory, setProductCost, setWholesalePrices, setVariantSoldOut,
  importProducts, processProductPhoto, assignProductPhoto, updateSiteSettings, createWholesaleCustomer,
  // כלי עזר משותפים לשלב 1.5 (lib/checkout.js, lib/sessions.js)
  _util: { safeInput, assertPlain, bad, id },
};

// === שלב 3.2 – התחלה ===
// בדיקה חוזרת של ההשראות אחרי שינוי מוצר (ב5): saveProduct (למשל השבתה), setVariantSoldOut (אזל), ו-importProducts
// (סבב 2: ייבוא מוצלח – כל המוצרים שנכתבו, כי בייבוא אפשר לשנות active).
// עטיפה של הפונקציות המיוצאות, בלי לשנות את הקוד שלהן. הבדיקה רצה רק אחרי שהשמירה הצליחה. כישלון שלה לא מכשיל את השמירה,
// אבל נרשם ביומן השרת והמנהל מקבל התראה (recheckSafe). גיבוי: סריקה לילית (dailySweep, מ-scheduledAlerts).
// lib/inspirations.js נטען כאן מאוחר – הוא טוען את הקובץ הזה.
{
  const recheck = (ids, source) => require('./inspirations').recheckSafe(getFirestore(), ids, source);
  const saveProduct0 = module.exports.saveProduct;
  const setVariantSoldOut0 = module.exports.setVariantSoldOut;
  const importProducts0 = module.exports.importProducts;
  module.exports.saveProduct = async (request) => { const r = await saveProduct0(request); await recheck([r.productId], 'saveProduct'); return r; };
  module.exports.setVariantSoldOut = async (request) => { const r = await setVariantSoldOut0(request); if (r.soldOut === true) await recheck([r.productId], 'setVariantSoldOut'); return r; };
  module.exports.importProducts = async (request) => {
    const r = await importProducts0(request);
    if (r && r.mode === 'commit' && Array.isArray(r.written) && r.written.length) await recheck(r.written.map((w) => w.productId), 'importProducts');
    return r;
  };
}
// === שלב 3.2 – סוף ===

// === שלב 4.6 – התחלה ===
// אחרי אישור צילום מוצר (assignProductPhoto, approve) נכנסת עבודת תלת-ממד לתור (model_jobs, queued).
// עטיפה של הפונקציה המיוצאת, בלי לשנות את הקוד שלה. כישלון כאן לא מכשיל את אישור הצילום (נרשם ביומן השרת בלבד).
// lib/modelJobs.js נטען כאן מאוחר – הוא טוען את הקובץ הזה.
{
  const assign0 = module.exports.assignProductPhoto;
  module.exports.assignProductPhoto = async (request, bucket) => {
    const r = await assign0(request, bucket);
    if (r && r.status === 'approved' && r.image) {
      try {
        const input = request.data || {};
        await require('./modelJobs').submitAfterPhotoApproval(getFirestore(), { productId: input.productId, variantId: input.variantId, path: r.image.path, uid: request.auth && request.auth.uid });
      } catch (e) { console.warn('model job not queued:', e && e.message); }
    }
    return r;
  };
}
// === שלב 4.6 – סוף ===
