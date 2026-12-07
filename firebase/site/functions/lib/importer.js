'use strict';
// ייבוא מוצרים (importProducts): השורות מגיעות מהאפליקציה (שקראה את קובץ האקסל בטלפון), והשרת בודק כל שורה.
// מספר השורה (row) = מספר השורה באקסל (החלטת המשתמש 29.10, סעיף 11):
//   האפליקציה שולחת בכל שורה את excelRow – מספר השורה בקובץ (שורת הכותרות היא 1). כך המספר נכון גם כשהאפליקציה דילגה על שורות ריקות.
//   excelRow: מספר שלם מ-2 ומעלה, בסדר עולה ממש (בלי כפילויות), בכל השורות או באף אחת.
//   בלי excelRow בכלל – ההתנהגות הקודמת: השורה הראשונה במערך היא 2, השנייה 3, וכן הלאה.
// planImport לא כותב כלום: הוא מחשב לכל שורה תוצאה – added / updated / unchanged / error – ואת השינויים המדויקים.
// "טביעה" (hash) של התוכנית מוחזרת ב-preview. ב-commit השרת מחשב את התוכנית מחדש מול המסד, ומסרב אם הטביעה שונה.
// כך commit כותב בדיוק את מה שהוצג: אם הקובץ או המסד השתנו בינתיים – צריך תצוגה מקדימה חדשה.

const crypto = require('node:crypto');
const { FieldError, parseMoney, toShekels, fromShekels, marginScore } = require('./money');
const C = require('./catalog');

// עמודות נוספות בשורת הייבוא (לא שדות במוצר): מחיר סיטונאי בסיסי ומחיר עלות בלי מע"מ
const EXTRA = { wholesalePrice: 'מחיר סיטונאי', cost: 'מחיר עלות (בלי מע"מ)' };
const MAX_ROWS = 2000;
const MAX_EXCEL_ROW = 1048576; // מספר השורות המרבי בגיליון אקסל

// מספרי השורות באקסל. מחזיר { nums } או { error } (הודעה בעברית). rows חייב להיות מערך.
function excelRowNumbers(rows) {
  const has = rows.map((r) => !!r && typeof r === 'object' && !Array.isArray(r) && C.hasOwn(r, 'excelRow'));
  if (!has.some(Boolean)) return { nums: rows.map((r, i) => i + 2) };
  if (!has.every(Boolean)) return { error: 'excelRow: חסר בחלק מהשורות. צריך לשלוח מספר שורה באקסל בכל השורות, או באף אחת' };
  const nums = rows.map((r) => r.excelRow);
  for (let i = 0; i < nums.length; i++) {
    const n = nums[i];
    if (!Number.isInteger(n) || n < 2 || n > MAX_EXCEL_ROW) return { error: `excelRow: מספר שורה לא תקין (${String(n).slice(0, 20)}). מספר שלם מ-2 (השורה שאחרי הכותרות) עד ${MAX_EXCEL_ROW}` };
    if (i > 0 && n <= nums[i - 1]) return { error: `excelRow: המספרים חייבים להיות בסדר עולה ובלי כפילויות (${nums[i - 1]} ואחריו ${n})` };
  }
  return { nums };
}

const same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
const isEmpty = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

// state: { categories, productsBySku: Map(sku → [{ id, data }]), costs: Map(id → data), wholesale: Map(id → data), vatPct }
function planImport(rows, state, rowNums) {
  const nums = rowNums || rows.map((r, i) => i + 2);
  // המק"ט מנוקה (C.normSku) לפני כל שימוש: אותו ערך לזיהוי כפילויות, לחיפוש במסד ולכתיבה
  const skuOf = (r) => (r && typeof r === 'object' && !Array.isArray(r) && C.hasOwn(r, 'sku') ? C.normSku(r.sku) : null);
  // שורות כפולות: כל השורות עם אותו מק"ט נדחות (לא ברור איזו מהן נכונה)
  const seen = new Map();
  rows.forEach((r, i) => { const s = skuOf(r); if (s) seen.set(s, (seen.get(s) || []).concat([nums[i]])); });

  const entries = rows.map((r, i) => {
    const e = { row: nums[i], sku: skuOf(r), result: 'error', productId: null, errors: [], changes: {} };
    if (!r || typeof r !== 'object' || Array.isArray(r)) { e.errors.push('השורה אינה רשומה תקינה'); return e; }
    if (!e.sku) { e.errors.push('מק"ט: חסר. בלי מק"ט אי אפשר לדעת איזה מוצר לעדכן'); return e; }
    const dup = seen.get(e.sku);
    if (dup.length > 1) e.errors.push(`המק"ט "${e.sku}" מופיע בכמה שורות (${dup.join(', ')}). השאר שורה אחת`);

    // אובייקטים בלי prototype: מפתח כמו "__proto__" או "constructor" הוא סתם שדה לא מוכר
    const productPart = Object.create(null);
    const extra = Object.create(null);
    for (const k of Object.keys(r)) {
      if (k === 'excelRow') continue; // מספר השורה – לא שדה במוצר
      if (C.hasOwn(EXTRA, k)) extra[k] = r[k];
      else productPart[k] = r[k];
    }
    if (C.hasOwn(productPart, 'sku')) productPart.sku = e.sku;
    const { changes, errors } = C.cleanProductFields(productPart, state.categories, { emptyMeansSkip: true });
    e.errors.push(...errors);
    let costAg; let wsAg;
    try { if (!isEmpty(extra.cost)) costAg = parseMoney(extra.cost, EXTRA.cost); } catch (x) { if (x instanceof FieldError) e.errors.push(x.message); else throw x; }
    try { if (!isEmpty(extra.wholesalePrice)) wsAg = parseMoney(extra.wholesalePrice, EXTRA.wholesalePrice, { allowZero: false }); } catch (x) { if (x instanceof FieldError) e.errors.push(x.message); else throw x; }

    const found = state.productsBySku.get(e.sku) || [];
    if (found.length > 1) e.errors.push(`המק"ט "${e.sku}" קיים במסד ביותר ממוצר אחד. תקן במסך המוצרים`);
    const existing = found.length === 1 ? found[0] : null;
    const isNew = !existing;
    const base = isNew ? C.newProductDefaults(changes, state.categories) : existing.data;
    const merged = Object.assign({}, base, changes);
    if (!isNew) e.productId = existing.id;
    e.errors.push(...C.validateMerged(merged, isNew, e.productId, state.categories));
    if (e.errors.length) { e.changes = {}; return e; }

    // השינויים בפועל: רק שדות שערכם שונה מהקיים
    const fields = isNew ? Object.assign({}, base, changes) : changes;
    for (const [k, v] of Object.entries(fields)) {
      const before = isNew ? null : existing.data[k];
      if (isNew || !same(before, v)) e.changes[k] = { before: before === undefined ? null : before, after: v };
    }
    const oldCost = isNew ? null : (state.costs.get(existing.id) || null);
    const oldWs = isNew ? null : (state.wholesale.get(existing.id) || null);
    if (costAg !== undefined) {
      const before = oldCost && typeof oldCost.cost === 'number' ? oldCost.cost : null;
      const after = toShekels(costAg);
      if (!same(before, after)) e.changes.cost = { before, after };
    }
    if (wsAg !== undefined) {
      const before = oldWs && typeof oldWs.price === 'number' ? oldWs.price : null;
      const after = toShekels(wsAg);
      if (!same(before, after)) e.changes.wholesalePrice = { before, after };
    }
    // ציון הרווחיות מחושב מחדש כשמשתנים המחיר או העלות (רק אם יש עלות)
    if (e.changes.pricePrivate || e.changes.cost) {
      const finalCost = e.changes.cost ? e.changes.cost.after : (oldCost ? oldCost.cost : null);
      const finalPrice = merged.pricePrivate;
      if (finalCost !== null && finalCost !== undefined) {
        const before = oldCost && oldCost.marginScore !== undefined ? oldCost.marginScore : null;
        const after = marginScore(fromShekels(finalPrice), fromShekels(finalCost), state.vatPct);
        if (!same(before, after)) e.changes.marginScore = { before, after };
      }
    }
    e.result = isNew ? 'added' : (Object.keys(e.changes).length ? 'updated' : 'unchanged');
    return e;
  });

  const counts = { added: 0, updated: 0, unchanged: 0, error: 0 };
  for (const e of entries) counts[e.result]++;
  const hash = crypto.createHash('sha256')
    .update(JSON.stringify(entries.map((e) => [e.row, e.sku, e.result, e.productId, e.changes, e.errors])))
    .digest('hex');
  return { entries, counts, hash };
}

module.exports = { planImport, excelRowNumbers, EXTRA, MAX_ROWS };
