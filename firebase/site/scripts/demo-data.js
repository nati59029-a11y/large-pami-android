'use strict';
// נתוני דמו לסביבת הבדיקה בלבד. אלה לא נתוני העסק: כל שם מתחיל ב"דמו –", וכל מסמך מסומן isDemo: true.
// המחירים והעלויות כאן מומצאים לצורך בדיקה בלבד.
// הפונקציה buildDemoDocs מחזירה רשימה של { path, data }. הסדר קבוע, והמזהים קבועים,
// כך שהרצה חוזרת דורסת את אותם מסמכים ולא מכפילה אותם.

const SEED_BY = 'seed-demo';

const CATEGORIES = [
  { id: 'demo-cat-disposable', name: 'דמו – כלים חד-פעמיים', isBakingProduct: false },
  { id: 'demo-cat-tablecloths', name: 'דמו – מפות ומפיות', isBakingProduct: false },
  { id: 'demo-cat-glasses', name: 'דמו – כוסות', isBakingProduct: false },
  { id: 'demo-cat-serving', name: 'דמו – מגשים וכלי הגשה', isBakingProduct: false },
  { id: 'demo-cat-baking', name: 'דמו – מוצרי אפייה', isBakingProduct: true },
];

// 6 מוצרים לכל קטגוריה = 30. [שם, מחיר לפרטי כולל מע"מ, יחידות בחבילה]
const PRODUCTS_BY_CAT = {
  'demo-cat-disposable': [
    ['צלחת מנה עיקרית 26 ס"מ', 24.9, 10], ['צלחת מנה ראשונה 20 ס"מ', 19.9, 10], ['קערית מרק', 17.9, 10],
    ['סכו"ם מהודר – מזלגות', 14.9, 24], ['סכו"ם מהודר – סכינים', 14.9, 24], ['סכו"ם מהודר – כפות', 14.9, 24],
  ],
  'demo-cat-tablecloths': [
    ['מפה מלבנית 120×220', 29.9, 1], ['מפה עגולה קוטר 180', 32.9, 1], ['ראנר לשולחן', 19.9, 1],
    ['מפיות נייר 33×33', 12.9, 50], ['מפיות בד-נייר', 24.9, 25], ['מפיות קוקטייל', 9.9, 50],
  ],
  'demo-cat-glasses': [
    ['כוס יין על רגל', 34.9, 6], ['כוס שתייה קלה 250 מ"ל', 11.9, 20], ['כוס קוקטייל', 22.9, 10],
    ['כוס שוט', 9.9, 20], ['כוס שמפניה', 29.9, 6], ['קנקן מים 1 ליטר', 15.9, 1],
  ],
  'demo-cat-serving': [
    ['מגש מלבני 30×40', 18.9, 3], ['מגש עגול קוטר 35', 21.9, 3], ['קערת הגשה גדולה', 16.9, 2],
    ['כפות הגשה', 12.9, 6], ['מעמד עוגה', 39.9, 1], ['לפתנית', 14.9, 6],
  ],
  'demo-cat-baking': [
    ['תבנית אפייה מלבנית', 13.9, 5], ['תבנית עגולה קוטר 24', 11.9, 5], ['מנז\'טים לקאפקייקס', 9.9, 100],
    ['נייר אפייה', 8.9, 1], ['שקיות זילוף', 12.9, 20], ['קופסת עוגה עם חלון', 14.9, 5],
  ],
};

// צבעים: בכלים חד-פעמיים יש שני צבעים, בשאר צבע אחד
const COLORS = {
  'demo-cat-disposable': [['לבן', '#FFFFFF'], ['זהב', '#C9A24B']],
  default: [['לבן', '#FFFFFF']],
};

function round2(n) {
  return Math.round(n * 100) / 100;
}

function buildDemoDocs() {
  const docs = [];
  const add = (p, data) => docs.push({ path: p, data: { ...data, isDemo: true } });

  CATEGORIES.forEach((c, i) => {
    add(`categories/${c.id}`, {
      name: c.name, parentId: null, order: i + 1, active: true, isBakingProduct: c.isBakingProduct, imagePath: null,
    });
  });

  const productIds = [];
  let n = 0;
  for (const c of CATEGORIES) {
    PRODUCTS_BY_CAT[c.id].forEach(([title, price, units], j) => {
      n++;
      const id = `demo-p-${String(n).padStart(3, '0')}`;
      productIds.push({ id, price });
      const colors = COLORS[c.id] || COLORS.default;
      add(`products/${id}`, {
        name: `דמו – ${title}`,
        description: `דמו – תיאור לדוגמה של ${title}. לא מוצר אמיתי.`,
        categoryId: c.id,
        sku: `DEMO-${String(n).padStart(3, '0')}`,
        barcode: null,
        pricePrivate: price,
        unitsPerPack: units,
        isBakingProduct: c.isBakingProduct,
        kashrut: c.isBakingProduct ? 'דמו – כשרות לדוגמה' : null,
        allergens: [],
        leadTimeHoursOverride: null,
        deliveryAllowed: true,
        inTableEditor: false,
        soldOutAll: false,
        colorSummary: colors.map(([, hex]) => hex),
        relatedIds: [],
        complementIds: [],
        keywords: ['דמו', ...title.split(/\s+/).filter((w) => w.length > 1)],
        // 2 מוצרים לא פעילים, כדי שאפשר יהיה לבדוק שהאתר מציג רק מוצרים פעילים
        active: !(n === 6 || n === 30),
        sortOrder: j + 1,
      });
      colors.forEach(([colorName, colorHex], k) => {
        add(`products/${id}/product_variants/v${k + 1}`, {
          colorName, colorHex, images: [], placeholder: true,
          soldOut: false, soldOutSource: null, soldOutAt: null, restockedAt: null,
          // מי סימן "אזל" ובאיזו הזמנה (soldOutBy, soldOutOrderId, restockedBy) – ב-variant_internal, רק צוות. בדמו אין.
        });
      });
    });
  }

  // מחיר עלות לחבילה, בלי מע"מ (מומצא: 45% ממחיר הפרטי בלי מע"מ)
  for (const p of productIds) {
    add(`product_costs/${p.id}`, {
      cost: round2((p.price / 1.18) * 0.45), assistantPriority: 0, marginScore: null, updatedBy: SEED_BY,
    });
  }
  // מחיר סיטונאי בסיסי, כולל מע"מ (מומצא: 75% ממחיר הפרטי)
  for (const p of productIds) {
    add(`wholesale_prices/${p.id}`, { price: round2(p.price * 0.75), updatedBy: SEED_BY });
  }

  const wholesalers = [
    {
      uid: 'demo-wholesale-1', name: 'דמו – סיטונאי א\'', companyName: 'דמו – הפקות אירועים בע"מ', email: 'demo-wholesale-1@example.invalid',
      terms: { discountPercent: 5, paymentTerms: 'card', deferredDays: null, maxInstallmentsOverride: null, shippingOverride: null, minOrderAmount: 500, active: true },
      // מחירים אישיים ל-3 מוצרים (גוברים על המחיר הסיטונאי הבסיסי)
      personal: [['demo-p-001', 15.9], ['demo-p-002', 12.9], ['demo-p-013', 22.9]],
    },
    {
      uid: 'demo-wholesale-2', name: 'דמו – סיטונאי ב\'', companyName: 'דמו – קייטרינג לדוגמה', email: 'demo-wholesale-2@example.invalid',
      terms: { discountPercent: 8, paymentTerms: 'deferred', deferredDays: 30, maxInstallmentsOverride: 1, shippingOverride: null, minOrderAmount: 1000, active: true },
      personal: [],
    },
  ];
  for (const w of wholesalers) {
    add(`customers/${w.uid}`, { type: 'customer_wholesale', name: w.name, companyName: w.companyName, email: w.email, createdVia: 'manager', active: true });
    add(`wholesale_terms/${w.uid}`, w.terms);
    for (const [pid, price] of w.personal) {
      add(`wholesale_terms/${w.uid}/prices/${pid}`, { price, updatedBy: SEED_BY });
    }
  }

  // === שלב 5.1 – התחלה ===
  // מבצע דמו אחד (10% על מוצר אחד, לפרטי) ושני קופוני דמו – לבדיקה בשלבים 5.2 ו-3.11א. הקופונים חלים רק כשמזינים את הקוד.
  // המוצר נבחר כך שלא מופיע בבדיקות הקופה של האתר (site/tests), כדי שהסכומים שם לא ישתנו. הרצה חוזרת מאפסת את usedCount (דמו).
  add('promotions/demo-promo-tray10', {
    name: 'דמו – 10% הנחה על מגש מלבני', kind: 'percent', value: 10, scope: 'product', targetIds: ['demo-p-019'],
    customerTypes: ['customer_private'], validFrom: null, validUntil: null, active: true,
  });
  add('coupons/DEMO10', { kind: 'percent', value: 10, validFrom: null, validUntil: null, maxUses: null, usedCount: 0, customerTypes: ['customer_private'], minOrderNet: null, active: true });
  add('coupons/DEMO-ONCE20', { kind: 'fixed', value: 20, validFrom: null, validUntil: null, maxUses: 1, usedCount: 0, customerTypes: ['customer_private', 'customer_wholesale'], minOrderNet: 100, active: true });
  // === שלב 5.1 – סוף ===

  add('settings/public', publicSettings());
  add('settings/private', privateSettings());
  add('settings/manager', managerSettings());
  return docs;
}

// ברירות המחדל של פרק 8.4 באפיון. ערך "לא ידוע" באפיון נשמר כ-null.
function publicSettings() {
  return {
    siteMode: 'demo',
    shipping: {
      zones: [
        { id: 'beit_shemesh', name: 'בית שמש', fee: 50, freeFrom: 300, manualFee: false, pickupOnly: false },
        { id: 'jerusalem_area', name: 'ירושלים והסביבה', fee: null, freeFrom: null, manualFee: true, pickupOnly: false },
        { id: 'other', name: 'אחר', fee: null, freeFrom: null, manualFee: false, pickupOnly: true },
      ],
    },
    lead: { minLeadTimeHours: 48, busyPeriods: [] },
    pickup: {
      holdDays: 2,
      slotMinutes: 60,
      hours: {
        sunThu: { open: '10:00', close: '22:00' },
        friWinter: { open: '09:00', close: '13:30' },
        friSummer: { open: '09:00', close: '14:30' },
      },
    },
    support: { phone: '02-6737071', whatsapp: '053-5467094', email: 'Lp026737071@gmail.com', hours: 'כמו שעות החנות' },
    payments: { amountPerInstallment: 300, maxInstallments: 6, interestFree: true },
    quantity: { defaultMarginPercent: 10 },
    suggestions: {
      reserve: { active: true, percentOfGuests: 10, productIds: [] },
      serving: { types: ['קערות', 'מגשים', 'כפות הגשה'] },
    },
    home: { banners: [], texts: {} },
    copy: {},
    store: { address: null },
  };
}

function privateSettings() {
  return {
    pickup: { reminderHoursBeforeExpiry: 12 },
    stock: { checkTargetHours: 48, alertAfterHours: 24 },
    payments: { authValidityHours: null, authExpiryWarnPercent: 25, retryTimeoutHours: 48, pendingPaymentTimeoutMinutes: 60 },
    customerApproval: { timeoutHours: 24 },
    notifications: { channels: {}, templates: {}, essentialTypes: [], emailNonEssentialStopAt: 70, emailDailyHardLimit: 100 },
    invoices: { vatRate: 18, allocationThreshold: null },
    staffAlerts: { push: {} },
    staffSession: { idleLogoutMinutes: 30, fullLoginDays: 7, appLockMinutes: 5 },
    customerSession: { deviceRememberDays: 90, loginLinkMinutes: 30 },
    assistant: {
      enabled: true, model: null, rankingMode: 'priority', monthlyBudgetIls: 50, budgetAlertPercent: 80,
      maxMessagesPerVisitorPerHour: 15, maxMessagesPerVisitorPerDay: 40, maxMessagesSitePerHour: 100,
      maxMessagesPerConversation: 20, maxMessageChars: 500, retentionDays: 30, blockedPhrases: [], maxSuggestions: 6,
    },
  };
}

function managerSettings() {
  return {
    limits: {
      loginLinkDailyCap: 20, paymentAttemptsPerHour: 5, loginLinksPerHourPerEmail: 3, scanDailyPerEmployee: 100, maxFileMb: 10,
    },
    securityAlerts: {
      failedLoginsPerHour: 5, priceChangeProducts: 20, chargeAbove: 3000, failedPaymentsPerHour: 10,
      ordersByEmployeePerHour: 50, maxEmailsPerDay: 10, sameTypeIntervalMinutes: 60,
    },
  };
}

// === שלב 3.1 – התחלה ===
// נתוני הדמו של "תכין לי שולחן" (הנחה ב3): 8 סוגי האירועים (פרק 4.2), 7 המוצרים של טבלת "השולחן, 30 אורחים"
// במסמך העיצוב (סה"כ 487 ₪), כללי הכמות שלהם, השראה אחת, ועוד מוצרים לעגלה (כוס שתייה 12 ₪, מגש הגשה 43 ₪),
// לרזרבה (צלחת לבנה) ולכלי הגשה (קערת הגשה). המחירים מהטבלה. כוס השתייה (50 בחבילה, שקוף) והמגש (3 בחבילה, זהב) –
// לפי העגלה בהדמיית העיצוב (1-הדמיית-עיצוב.html). הצלחת הלבנה והקערה – מחיר ויחידות בחבילה מומצאים לצורך בדיקה. כל מסמך isDemo: true, וכל שם מוצר והשראה מתחיל ב"דמו –".
// לא נכלל ב-buildDemoDocs (שם יש בדיוק 30 מוצרים, ונבדק ב-scripts/tests/guards.test.js). את ההכנסה לפרויקט הבדיקה
// עושה שלב 3.11ב (ב18). השדה settings/public.suggestions.reserve.productIds מוחזר בנפרד (publicSettingsPatch),
// כדי שלא לדרוס את מסמך ההגדרות הקיים.
const TS_EVENT_TYPES = [
  ['sheva-brachot', 'שבע ברכות'], ['kiddush', 'קידוש'], ['brit', 'ברית'], ['birthday-boy', 'יום הולדת לבן'],
  ['birthday-girl', 'יום הולדת לבת'], ['bar-mitzvah', 'בר מצווה'], ['bat-mitzvah', 'בת מצווה'], ['shabbat', 'שבת'],
];
// [מזהה, שם, קטגוריה, מחיר לפרטי, יחידות בחבילה, [צבע, קוד], כלל כמות או null, בהשראה?]
const TS_PRODUCTS = [
  ['demo-ts-01', 'גליל מפה לבנה עם הדפס שולי תחרה וציפוי שקוף, 1.40 × 25 מ\'', 'demo-cat-tablecloths', 45, 1, ['לבן', '#FFFFFF'], { ruleType: 'per_table', amount: 40, safetyMarginPercent: 0 }, true],
  ['demo-ts-02', 'צלחת הגשה (תחתית) 33 ס"מ', 'demo-cat-disposable', 24, 10, ['זהב-נחושת', '#B87333'], { ruleType: 'per_guest', amount: 1, safetyMarginPercent: 0 }, true],
  ['demo-ts-03', 'קערה עגולה 16 ס"מ עם פס כהה', 'demo-cat-disposable', 18, 10, ['לבן', '#FFFFFF'], { ruleType: 'per_guest', amount: 1, safetyMarginPercent: 0 }, true],
  ['demo-ts-04', 'כוס יין שקופה', 'demo-cat-glasses', 22, 12, ['שקוף', '#F2F2F2'], { ruleType: 'per_guest', amount: 2, safetyMarginPercent: 10 }, true],
  ['demo-ts-05', 'סט סכו"ם זהב', 'demo-cat-disposable', 35, 8, ['זהב', '#C9A24B'], { ruleType: 'per_guest', amount: 1, safetyMarginPercent: 0 }, true],
  ['demo-ts-06', 'מפיות 33×33', 'demo-cat-tablecloths', 15, 50, ['לבן', '#FFFFFF'], { ruleType: 'per_guest', amount: 1, safetyMarginPercent: 10 }, true],
  ['demo-ts-07', 'גליל ראנר עלי אקליפטוס (מלאכותי), 10 מ\'', 'demo-cat-tablecloths', 29, 1, ['ירוק', '#5B7F5B'], { ruleType: 'per_table', amount: 30, safetyMarginPercent: 0 }, true],
  ['demo-ts-cup', 'כוס שתייה קלה 250 מ"ל', 'demo-cat-glasses', 12, 50, ['שקוף', '#F2F2F2'], null, false],
  ['demo-ts-tray', 'מגש הגשה מלבני', 'demo-cat-serving', 43, 3, ['זהב', '#C9A24B'], null, false],
  ['demo-ts-white-plate', 'צלחת לבנה 23 ס"מ', 'demo-cat-disposable', 12, 10, ['לבן', '#FFFFFF'], null, false],
  ['demo-ts-serving-bowl', 'קערת הגשה 25 ס"מ', 'demo-cat-serving', 29, 1, ['לבן', '#FFFFFF'], { ruleType: 'per_table', amount: 10, safetyMarginPercent: 0 }, false],
];
function buildTableSetDemoDocs() {
  const docs = [];
  const add = (p, data) => docs.push({ path: p, data: { ...data, isDemo: true } });
  TS_EVENT_TYPES.forEach(([id, name], i) => add(`event_types/${id}`, { name, order: i + 1, seasonal: false }));
  TS_PRODUCTS.forEach(([id, title, categoryId, price, units, [colorName, colorHex], rule], j) => {
    add(`products/${id}`, {
      name: `דמו – ${title}`, description: `דמו – תיאור לדוגמה של ${title}. לא מוצר אמיתי.`, categoryId,
      sku: id.toUpperCase(), barcode: null, pricePrivate: price, unitsPerPack: units, isBakingProduct: false, kashrut: null,
      allergens: [], leadTimeHoursOverride: null, deliveryAllowed: true, inTableEditor: true, soldOutAll: false,
      colorSummary: [colorHex], relatedIds: [], complementIds: [],
      keywords: ['דמו', ...title.toLowerCase().split(/[\s,.;:()"'\/\-–]+/).filter((w) => w.length > 1)],
      active: true, sortOrder: 100 + j,
    });
    add(`products/${id}/product_variants/v1`, { colorName, colorHex, images: [], placeholder: true, soldOut: false, soldOutSource: null, soldOutAt: null, restockedAt: null });
    // עלות ומחיר סיטונאי – מומצאים (כמו ב-buildDemoDocs), כדי שאפשר יהיה לבדוק שהם לא נחשפים ושהסיטונאי מקבל את שלו
    add(`product_costs/${id}`, { cost: round2((price / 1.18) * 0.45), assistantPriority: 2, marginScore: 3, updatedBy: SEED_BY });
    add(`wholesale_prices/${id}`, { price: round2(price * 0.75), updatedBy: SEED_BY });
    if (rule) add(`quantity_rules/${id}`, { ...rule, roundTo: 'pack', isDefault: true, changedBy: SEED_BY });
  });
  add('inspirations/demo-insp-30', {
    eventTypeId: 'kiddush', name: 'דמו – שולחן לדוגמה ל-30 אורחים', baseGuests: 30,
    items: TS_PRODUCTS.filter((p) => p[7]).map((p) => ({ productId: p[0], variantId: 'v1' })),
    showFrom: new Date('2026-01-01T00:00:00Z'), showUntil: new Date('2099-12-31T23:59:59Z'),
    active: true, hidden: false, isHoliday: false, createdBy: SEED_BY,
  });
  return { docs, publicSettingsPatch: { 'suggestions.reserve.productIds': ['demo-ts-white-plate'] } };
}
// === שלב 3.1 – סוף ===

module.exports = { buildDemoDocs, buildTableSetDemoDocs };
