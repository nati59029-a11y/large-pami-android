'use strict';
// בדיקת קלט של מוצרים וקטגוריות – משותפת ל-saveProduct ול-importProducts, כדי שהכללים יהיו זהים בשתי הדרכים.
// הכלל החשוב: מוצר אפייה (isBakingProduct) בלי כשרות (kashrut) נדחה – גם בעריכה, גם ביצירה וגם בייבוא.
// השדות שהשרת מחשב בעצמו (לא מתקבלים מהלקוח): keywords, colorSummary, soldOutAll.

const { FieldError, parseMoney, toShekels, fromShekels } = require('./money');

const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
// מק"ט: אותיות (גם עברית), ספרות, נקודה ומקף. בלי "_", כי בשם קובץ התמונה "_" מפריד בין המק"ט לצבע (פרק 14.2).
const SKU_RE = /^[\p{L}\p{N}.-]{1,64}$/u;

// ניקוי טקסט: תווי בקרה נמחקים, ורווחים בקצוות. אותו ניקוי בחיפוש ובכתיבה (למשל מק"ט).
function cleanText(s) {
  return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
}
// מק"ט מנוקה מכל ערך (גם מספר מאקסל). null אם ריק. זה הערך שמחפשים לפיו וזה הערך שנכתב.
function normSku(v) {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const t = cleanText(String(v));
  return t || null;
}
const hasOwn = (obj, k) => Object.prototype.hasOwnProperty.call(obj, k);

function str(v, label, opt) {
  const o = Object.assign({ max: 200, allowNull: true, required: false }, opt);
  if (v === null || v === undefined || (typeof v === 'string' && v.trim() === '')) {
    if (o.required) throw new FieldError(`${label}: חסר ערך`);
    return null;
  }
  if (typeof v === 'number' && o.acceptNumber) v = String(v);
  if (typeof v !== 'string') throw new FieldError(`${label}: צריך להיות טקסט`);
  const t = cleanText(v);
  if (t.length > o.max) throw new FieldError(`${label}: ארוך מדי (עד ${o.max} תווים)`);
  return t;
}

// כן/לא: true/false, וגם מאקסל: 1/0, "כן"/"לא", "true"/"false"
function bool(v, label) {
  if (v === true || v === false) return v;
  if (v === 1 || v === 0) return v === 1;
  if (typeof v === 'string') {
    const t = v.trim().toLowerCase();
    if (['כן', 'true', '1', 'v', 'yes'].includes(t)) return true;
    if (['לא', 'false', '0', 'no'].includes(t)) return false;
  }
  throw new FieldError(`${label}: צריך להיות כן או לא`);
}

function int(v, label, min, max, opt) {
  const o = Object.assign({ allowNull: false }, opt);
  if (v === null || v === undefined || v === '') {
    if (o.allowNull) return null;
    throw new FieldError(`${label}: חסר ערך`);
  }
  let n = v;
  if (typeof v === 'string') {
    const t = v.trim();
    if (!/^-?\d+$/.test(t)) throw new FieldError(`${label}: צריך להיות מספר שלם, ולא טקסט ("${v.slice(0, 30)}")`);
    n = Number(t);
  }
  if (typeof n !== 'number' || !Number.isInteger(n)) throw new FieldError(`${label}: צריך להיות מספר שלם`);
  if (n < min) throw new FieldError(min === 0 ? `${label}: מספר שלילי אסור` : `${label}: לפחות ${min}`);
  if (n > max) throw new FieldError(`${label}: לכל היותר ${max}`);
  return n;
}

function idList(v, label, max) {
  if (v === null || v === undefined || v === '') return [];
  const arr = typeof v === 'string' ? v.split(/[,\s]+/).filter(Boolean) : v;
  if (!Array.isArray(arr) || arr.length > max) throw new FieldError(`${label}: רשימה לא תקינה (עד ${max})`);
  for (const x of arr) if (typeof x !== 'string' || !ID_RE.test(x)) throw new FieldError(`${label}: מזהה לא תקין`);
  return [...new Set(arr)];
}

function strList(v, label, maxItems, maxLen) {
  if (v === null || v === undefined || v === '') return [];
  const arr = typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : v;
  if (!Array.isArray(arr) || arr.length > maxItems) throw new FieldError(`${label}: רשימה לא תקינה (עד ${maxItems})`);
  return arr.map((x) => {
    const t = str(x, label, { max: maxLen });
    if (t === null) throw new FieldError(`${label}: פריט ריק`);
    return t;
  });
}

// השדות שמותר לשלוח למוצר. השם = שם השדה במסד (רשימת השמות, שלב 1).
const PRODUCT_LABELS = {
  name: 'שם המוצר', description: 'תיאור', categoryId: 'קטגוריה', sku: 'מק"ט', barcode: 'ברקוד',
  pricePrivate: 'מחיר לפרטי', unitsPerPack: 'יחידות בחבילה', isBakingProduct: 'מוצר אפייה', kashrut: 'כשרות',
  allergens: 'אלרגנים', leadTimeHoursOverride: 'זמן הכנה מיוחד (שעות)', deliveryAllowed: 'אפשר משלוח',
  inTableEditor: 'בעורך השולחן', relatedIds: 'מוצרים קשורים', complementIds: 'מוצרים משלימים', active: 'פעיל', sortOrder: 'סדר',
};
const PRODUCT_FIELDS = Object.keys(PRODUCT_LABELS);

// categories: מפה id → { name, isBakingProduct }, ומפה של שם → id (לייבוא, שבו אפשר לכתוב שם קטגוריה)
function resolveCategory(v, categories) {
  const t = str(v, PRODUCT_LABELS.categoryId, { required: true, max: 200 });
  if (categories.byId.has(t)) return t;
  const byName = categories.byName.get(t);
  if (byName === null) throw new FieldError(`קטגוריה: יש כמה קטגוריות בשם "${t}". השתמש במזהה`);
  if (byName) return byName;
  throw new FieldError(`קטגוריה: לא קיימת ("${t.slice(0, 50)}")`);
}

// מנקה את השדות שנשלחו. מחזיר { changes, errors }. changes – רק שדות שנשלחו (עם ערך אחרי בדיקה).
// ריק = "לא נשלח" רק כש-emptyMeansSkip (בייבוא: תא ריק לא משנה את הערך הקיים).
function cleanProductFields(input, categories, opt) {
  const o = Object.assign({ emptyMeansSkip: false }, opt);
  const changes = {};
  const errors = [];
  for (const k of Object.keys(input)) {
    if (!hasOwn(PRODUCT_LABELS, k)) { errors.push(`שדה לא מוכר: ${String(k).slice(0, 40)}`); continue; }
    const v = input[k];
    if (o.emptyMeansSkip && (v === null || v === undefined || (typeof v === 'string' && v.trim() === ''))) continue;
    const L = PRODUCT_LABELS[k];
    try {
      switch (k) {
        case 'name': changes.name = str(v, L, { required: true, max: 200 }); break;
        case 'description': changes.description = str(v, L, { max: 5000 }); break;
        case 'categoryId': changes.categoryId = resolveCategory(v, categories); break;
        case 'sku': {
          const s = str(v, L, { required: true, max: 64, acceptNumber: true });
          if (!SKU_RE.test(s)) throw new FieldError(`${L}: רק אותיות, ספרות, נקודה ומקף (בלי רווח ובלי "_")`);
          changes.sku = s; break;
        }
        case 'barcode': {
          const s = str(v, L, { max: 32, acceptNumber: true });
          if (s !== null && !/^\d{4,32}$/.test(s)) throw new FieldError(`${L}: רק ספרות`);
          changes.barcode = s; break;
        }
        case 'pricePrivate': changes.pricePrivate = toShekels(parseMoney(v, L, { allowZero: false })); break;
        case 'unitsPerPack': changes.unitsPerPack = int(v, L, 1, 100000); break;
        case 'isBakingProduct': case 'deliveryAllowed': case 'inTableEditor': case 'active': changes[k] = bool(v, L); break;
        case 'kashrut': changes.kashrut = str(v, L, { max: 200 }); break;
        case 'allergens': changes.allergens = strList(v, L, 20, 50); break;
        case 'leadTimeHoursOverride': changes.leadTimeHoursOverride = int(v, L, 0, 2000, { allowNull: true }); break;
        case 'relatedIds': case 'complementIds': changes[k] = idList(v, L, 30); break;
        case 'sortOrder': changes.sortOrder = int(v, L, 0, 1000000); break;
        default: break;
      }
    } catch (e) {
      if (e instanceof FieldError) errors.push(e.message); else throw e;
    }
  }
  return { changes, errors };
}

// ברירות מחדל למוצר חדש (הנחה): פעיל, אפשר משלוח, לא בעורך, חבילה של 1, מוצר אפייה לפי הקטגוריה.
function newProductDefaults(changes, categories) {
  const cat = changes.categoryId ? categories.byId.get(changes.categoryId) : null;
  return {
    description: null, barcode: null, unitsPerPack: 1,
    isBakingProduct: !!(cat && cat.isBakingProduct === true),
    kashrut: null, allergens: [], leadTimeHoursOverride: null, deliveryAllowed: true, inTableEditor: false,
    relatedIds: [], complementIds: [], active: true, sortOrder: 0,
  };
}

// מוצר אפייה בפועל: מסומן כמוצר אפייה, או נמצא בקטגוריה של מוצרי אפייה (גם כשהוא עובר אליה בעריכה או בייבוא)
function isBaking(merged, categories) {
  const cat = categories && merged.categoryId ? categories.byId.get(merged.categoryId) : null;
  return merged.isBakingProduct === true || !!(cat && cat.isBakingProduct === true);
}
const hasKashrut = (p) => typeof p.kashrut === 'string' && p.kashrut.trim() !== '';

// בדיקות על המוצר המלא (אחרי המיזוג של הקיים והשינויים)
function validateMerged(merged, isNew, productId, categories) {
  const errors = [];
  if (isNew) {
    for (const k of ['name', 'sku', 'categoryId', 'pricePrivate']) {
      if (merged[k] === null || merged[k] === undefined) errors.push(`${PRODUCT_LABELS[k]}: חובה במוצר חדש`);
    }
  }
  if (isBaking(merged, categories) && !hasKashrut(merged)) {
    errors.push('מוצר אפייה חייב כשרות (kashrut). בלי כשרות המוצר לא נשמר');
  }
  if (productId) {
    for (const k of ['relatedIds', 'complementIds']) {
      if (Array.isArray(merged[k]) && merged[k].includes(productId)) errors.push(`${PRODUCT_LABELS[k]}: מוצר לא יכול להיות קשור לעצמו`);
    }
  }
  return errors;
}

// מילות חיפוש: מהשם, מהקטגוריה ומשמות הצבעים (נבנות בשרת – פרק 4.4 בארכיטקטורה)
function buildKeywords(product, categoryName, colorNames) {
  const words = new Set();
  const add = (s) => { if (typeof s === 'string') for (const w of s.toLowerCase().split(/[\s,.;:()"'\/\-–]+/)) if (w.length > 1) words.add(w); };
  add(product.name); add(categoryName); for (const c of colorNames || []) add(c);
  if (typeof product.sku === 'string') words.add(product.sku.toLowerCase());
  return [...words].slice(0, 50);
}

// סיכום הצבעים במסמך המוצר: רשימת קודי צבע, כמו בנתוני הדמו ובאתר (site/src/views.js קורא colorSummary כרשימת קודי צבע)
function colorSummaryOf(variants) {
  return variants.map((v) => v.colorHex).filter((h) => typeof h === 'string');
}
function soldOutAllOf(variants) {
  return variants.length > 0 && variants.every((v) => v.soldOut === true);
}

function variantFields(input, label) {
  const out = {};
  const errors = [];
  for (const k of Object.keys(input)) {
    if (!['variantId', 'colorName', 'colorHex'].includes(k)) errors.push(`${label}: שדה לא מוכר: ${String(k).slice(0, 40)}`);
  }
  try { out.colorName = str(input.colorName, `${label} – שם הצבע`, { required: true, max: 60 }); } catch (e) { errors.push(e.message); }
  const hex = typeof input.colorHex === 'string' ? input.colorHex.trim().toUpperCase() : '';
  if (!/^#[0-9A-F]{6}$/.test(hex)) errors.push(`${label} – קוד צבע: צריך להיות בצורה ‎#RRGGBB‎`);
  else out.colorHex = hex;
  return { fields: out, errors };
}

// מפות קטגוריות מתוך snapshot
function categoryMaps(snap) {
  const byId = new Map();
  const byName = new Map();
  snap.forEach((d) => {
    const data = d.data();
    byId.set(d.id, { name: data.name, isBakingProduct: data.isBakingProduct === true });
    if (typeof data.name === 'string') byName.set(data.name.trim(), byName.has(data.name.trim()) ? null : d.id);
  });
  return { byId, byName };
}

module.exports = {
  ID_RE, SKU_RE, PRODUCT_FIELDS, PRODUCT_LABELS, FieldError,
  cleanText, normSku, hasOwn, isBaking, hasKashrut, str, bool, int, idList, strList,
  cleanProductFields, newProductDefaults, validateMerged, buildKeywords, colorSummaryOf, soldOutAllOf,
  variantFields, categoryMaps, fromShekels,
};
