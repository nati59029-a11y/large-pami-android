'use strict';
// יוצר קובץ ייבוא של 1,000 שורות לבדיקת importProducts (שלב 1.4), ואת התוצאה הצפויה לכל שורה.
// הקובץ בנוי מראש מקבוצות ידועות, כך שאפשר לספור בכלי כמה שורות צריכות להיות בכל תוצאה:
//   600 חדשות (added), 150 שמשנות מוצר קיים (updated), 150 זהות לקיים (unchanged), 100 עם שגיאה (error):
//   25 מחיר שלילי, 25 טקסט במקום מספר, 20 שורות כפולות (10 מק"טים × 2), 15 מוצר אפייה בלי כשרות, 15 קטגוריה שלא קיימת.
// במסד יש מראש 300 מוצרים קיימים (IMP-0001 עד IMP-0300). נתוני דמו בלבד.
// הרצה ידנית: node tests/import-file.js <קובץ-יעד.json>   ← כותב { rows, expected } לקובץ.

const fs = require('node:fs');

const CAT = { id: 'cat_a', name: 'דמו – כלים' };
const CAT_BAKE = { id: 'cat_bake', name: 'דמו – אפייה' };
const pad = (n) => String(n).padStart(4, '0');

// 300 המוצרים שקיימים במסד לפני הייבוא
function existingProducts() {
  const out = [];
  for (let i = 1; i <= 300; i++) {
    out.push({
      id: 'imp_' + pad(i),
      data: {
        name: 'דמו – מוצר קיים ' + i, description: null, categoryId: CAT.id, sku: 'IMP-' + pad(i), barcode: null,
        pricePrivate: 10 + (i % 50) + 0.9, unitsPerPack: 1 + (i % 12), isBakingProduct: false, kashrut: null, allergens: [],
        leadTimeHoursOverride: null, deliveryAllowed: true, inTableEditor: false, soldOutAll: false, colorSummary: ['#FFFFFF'],
        relatedIds: [], complementIds: [], keywords: ['דמו'], active: true, sortOrder: i, isDemo: true,
      },
      cost: { cost: 4 + (i % 20), assistantPriority: 0, marginScore: null, updatedBy: 'seed', isDemo: true },
    });
  }
  return out;
}

// מערבב בסדר קבוע (אותו סדר בכל הרצה)
function shuffle(arr) {
  let s = 1234567;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; }
  return arr;
}

function buildImportCase() {
  const existing = existingProducts();
  const items = [];
  // 600 חדשות. חלק עם שם קטגוריה במקום מזהה, חלק עם מחיר כטקסט מספרי ("12.90"), חלק מוצרי אפייה עם כשרות, חלק עם עלות ומחיר סיטונאי
  for (let i = 1; i <= 600; i++) {
    const baking = i % 10 === 0;
    const row = {
      sku: 'NEW-' + pad(i), name: 'דמו – מוצר חדש ' + i,
      categoryId: baking ? CAT_BAKE.id : (i % 3 === 0 ? CAT.name : CAT.id),
      pricePrivate: i % 4 === 0 ? String(12 + (i % 30)) + '.90' : 12 + (i % 30) + 0.5,
      unitsPerPack: 1 + (i % 24),
    };
    if (baking) row.kashrut = 'דמו – כשרות';
    if (i % 2 === 0) { row.cost = 3 + (i % 9) + 0.25; row.wholesalePrice = 9 + (i % 20); }
    items.push({ row, expect: 'added' });
  }
  // 150 שמשנות מוצר קיים (IMP-0001..0150): מחיר, עלות או שם
  for (let i = 1; i <= 150; i++) {
    const e = existing[i - 1];
    const row = { sku: e.data.sku };
    if (i % 3 === 1) row.pricePrivate = e.data.pricePrivate + 1;
    else if (i % 3 === 2) row.cost = e.cost.cost + 0.5;
    else row.name = e.data.name + ' (חדש)';
    items.push({ row, expect: 'updated' });
  }
  // 150 זהות לקיים (IMP-0151..0300): אותם ערכים בדיוק, ותא ריק לא משנה כלום
  for (let i = 151; i <= 300; i++) {
    const e = existing[i - 1];
    items.push({ row: { sku: e.data.sku, name: e.data.name, pricePrivate: e.data.pricePrivate, cost: e.cost.cost, description: '' }, expect: 'unchanged' });
  }
  // 100 שגיאות
  for (let i = 1; i <= 25; i++) items.push({ row: { sku: 'BADNEG-' + pad(i), name: 'דמו – שלילי', categoryId: CAT.id, pricePrivate: -5 - i }, expect: 'error', why: 'negative' });
  for (let i = 1; i <= 25; i++) items.push({ row: { sku: 'BADTXT-' + pad(i), name: 'דמו – טקסט', categoryId: CAT.id, pricePrivate: i % 2 ? 'שלושים' : 'abc' }, expect: 'error', why: 'text' });
  for (let i = 1; i <= 10; i++) {
    for (let k = 0; k < 2; k++) items.push({ row: { sku: 'DUP-' + pad(i), name: 'דמו – כפול ' + k, categoryId: CAT.id, pricePrivate: 20 + k }, expect: 'error', why: 'duplicate' });
  }
  for (let i = 1; i <= 15; i++) items.push({ row: { sku: 'BAKE-' + pad(i), name: 'דמו – עוגה בלי כשרות', categoryId: CAT_BAKE.id, pricePrivate: 30 }, expect: 'error', why: 'kashrut' });
  for (let i = 1; i <= 15; i++) items.push({ row: { sku: 'NOCAT-' + pad(i), name: 'דמו – בלי קטגוריה', categoryId: 'קטגוריה-שלא-קיימת', pricePrivate: 30 }, expect: 'error', why: 'category' });

  shuffle(items);
  return { existing, rows: items.map((x) => x.row), expected: items.map((x) => ({ expect: x.expect, why: x.why || null })), categories: [CAT, CAT_BAKE] };
}

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('שימוש: node tests/import-file.js <קובץ-יעד.json>'); process.exit(1); }
  const c = buildImportCase();
  fs.writeFileSync(out, JSON.stringify({ rows: c.rows, expected: c.expected }, null, 1));
  console.log(`נכתבו ${c.rows.length} שורות ל-${out}`);
}

module.exports = { buildImportCase, CAT, CAT_BAKE };
