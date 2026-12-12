'use strict';
// שרת דמה מקומי שמחליף את Gemini בבדיקות (127.0.0.1:9799). אין שום פנייה החוצה.
// הפונקציות באמולטור פונות אליו, כי functions/.env.demo-largpeami מגדיר GEMINI_API_BASE=http://127.0.0.1:9799.
// השרת רושם כל בקשה (מודל, מפתח, גוף), ומחזיר תשובה במבנה של Gemini (candidates[0].content.parts[]).

const http = require('node:http');

const PORT = Number(process.env.GEMINI_MOCK_PORT) || 9799; // GEMINI_MOCK_PORT – כשכמה סוכנים מריצים בדיקות במקביל באותה מכונה
const MODELS = [
  { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-2.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/gemini-2.5-pro', supportedGenerationMethods: ['generateContent'] },
  { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
];

// תשובות דמה – באותו מבנה JSON שההנחיות של האפליקציה מבקשות
const ANSWERS = {
  invoice: { document_type: 'invoice', supplier: 'ספק דמה בע"מ', number: '123456', date: '2026-10-28', total_before_vat: 100, vat_amount: 18, total_with_vat: 118 },
  product: { name: 'כוסות קרטון', details: 'תבניכל, 50 יחידות' },
  // סגירת קופה – הערכים מדוח Z של יהודה הנשיא ומהצהרת הפתיחה של נחל לכיש (הצילומים לדוגמה מ-20.10.2026)
  zreport: { register: '6346053', store: 'לארג\' פעמי-יהודה הנשיא', date: '2026-10-20', time: '09:02', report_no: '777', credit: 4313.95, cash: 3260, checks: null, voucher_buy: null, voucher_credit: null, voucher_issue: -169.8, house: null, rounding: -0.02, total: 7404.15, open_float: 8919, cash_sales: 3260, cash_out: -10615, cash_in_drawer: 1564 },
  opening: { register: '6328947', store: 'לארג\' פעמי-נחל לכיש', date: '2026-10-20', time: '09:11', total: 970.3 },
  // אישור הפקדה מהבנק (הצילום לדוגמה מ-17.10.2026)
  deposit: { date: '2026-10-17', time: '22:26', amount: 25000, bank: 'דיסקונט', account: '611131' },
  // פתק "הוצאת מזומן מהקופה" (הצילום לדוגמה מ-20.10.2026, יהודה הנשיא)
  transfer: { document_type: 'bank_transfer', transfers: [{ amount: 1234.56, date: '2026-11-02', payee_name: 'ספק דמה בע"מ', payee_account: { bank: '12', branch: '345', account: '67890' }, reference: 'R-1001' }] },
  cashout: { register: '6346053', store: 'לארג\' פעמי-יהודה הנשיא', date: '2026-10-20', time: '09:02', amount: 4650 },
  // צילום רשימת הזמנה (ordlist, 14.11.2026)
  // POS:M6 – מחירון מצילום (pos-ocr.js): 3 שורות לדוגמה, אחת בלי מחיר
  posocr: { rows: [{ name: 'צלחות 20 יח׳ (דוגמה)', price: 12.9, bc: '7290000001012' }, { name: 'כוסות 50 יח׳ (דוגמה)', price: 9.9, bc: '' }, { name: 'מפיות (דוגמה)', price: null, bc: '' }] },
  ordlist: { lines: [{ name: 'צלחות עמוקות', qty: 5, unit: 'ct' }, { name: 'מפיות', qty: 2, unit: null }, { name: 'כוס חד פעמית', qty: null, unit: null }] },
  recipe: { title: 'עוגת שמרים', text: 'עוגת שמרים. המצרכים: שתי כוסות קמח. אופן ההכנה: לערבב ולאפות.' },
  feedback: { invoice_number: '8247460', purchase_amount: '58.86', liked: 'שירות מעולה', improve: 'עוד קופות', name: 'כהן', phone: '0541234567', address: 'הרצל 12/3', ratings: { availability: 9, service: 10, cleanliness: 8, prices: 7, bakery: null, overall: 9 }, uncertain: ['phone'] },
};

// תמחור חשבונית ספק, שלב 2: שורות מוצרים (invlines) – 3 חשבוניות לדוגמה. ברירת המחדל: units. בבדיקה: state.invlines = 'cartons' | 'discount' | 'units' | אובייקט
const INVLINES = {
  // יחידות ומארזים, מחיר ליחידה, שורה אחת שהסה"כ שלה לא מתאים (לבדיקה)
  units: { supplier: 'תבניכל בע"מ', number: '50123', date: '2026-11-10', prices_include_vat: false, lines: [
    { name: 'כוסות קרטון 250 מ"ל', barcode: '7290000000011', sku: 'K-250', qty: 12, unit: 'pk', pack_qty: 50, carton_qty: 20, price: 9.5, discount: null, total: 114 },
    { name: 'מפיות לבנות', barcode: null, sku: '3301', qty: 30, unit: 'u', pack_qty: null, carton_qty: null, price: 4.2, discount: null, total: 126 },
    { name: 'צלחות קרטון', barcode: '7290000000028', sku: null, qty: 10, unit: 'pk', pack_qty: 20, carton_qty: 12, price: 6, discount: null, total: 70 },
  ] },
  // מחיר לקרטון: עלות מארז = מחיר קרטון ÷ carton_qty, כמות במלאי = קרטונים × carton_qty
  cartons: { supplier: 'אריזות הדרום', number: '777', date: '2026-11-11', prices_include_vat: false, lines: [
    { name: 'תבנית אלומיניום 30', barcode: '7290000000035', sku: 'AL30', qty: 2, unit: 'ct', pack_qty: 10, carton_qty: 24, price: 216, discount: null, total: 432 },
    { name: 'נייר אפייה', barcode: '7290000000042', sku: 'NP', qty: 1, unit: 'ct', pack_qty: null, carton_qty: null, price: 150, discount: null, total: 150 },
  ] },
  // הנחה בשורה (אחוז), ומחירים כוללים מע"מ
  discount: { supplier: 'שפע ניקיון', number: '9001', date: '2026-11-12', prices_include_vat: true, lines: [
    { name: 'סכו"ם חד פעמי', barcode: '7290000000059', sku: 'S1', qty: 10, unit: 'pk', pack_qty: 100, carton_qty: 10, price: 11.8, discount: 10, total: 106.2 },
    { name: 'שקיות אשפה', barcode: '', sku: 'SH-9', qty: '5', unit: 'u', pack_qty: null, carton_qty: null, price: '23,60', discount: 0, total: null },
  ] },
};
// delayMs: כמה זמן שרת הדמה "חושב" לפני שהוא עונה לבקשת זיהוי (לבדיקת תקציב הזמן)
// סריקה אחידה: תשובות classify לדוגמה, לכל סוג
const CLASSIFY = {
  invoice: { type: 'invoice', type_confidence: 0.95, z_part: null, page_number: 1, page_count: 2, fields: { supplier: 'ספק דמה בע"מ', supplier_id: '512345678', number: '123456', date: '2026-10-28', total_before_vat: 100, vat_amount: 18, total_with_vat: 118 }, confidence: { supplier: 0.9, supplier_id: 0.95, number: 0.99, date: 0.5, total_before_vat: 0.9, vat_amount: 0.9, total_with_vat: 0.95 } },
  delivery_note: { type: 'delivery_note', type_confidence: 0.9, fields: { supplier: 'ספק', number: '77', date: null, total_with_vat: 50 }, confidence: { number: 0.9 } },
  receipt: { type: 'receipt', type_confidence: 0.9, fields: { supplier: 'ספק', number: '9', date: '2026-11-01', total_with_vat: 118, related_invoice: '123456' }, confidence: {} },
  credit_note: { type: 'credit_note', type_confidence: 0.9, fields: { supplier: 'ספק', number: '5', date: '2026-11-01', total_before_vat: 50, vat_amount: '9', total_with_vat: '59.00' }, confidence: {} },
  cashout: { type: 'cashout', type_confidence: 0.9, fields: { register: '6346053', store: 'יהודה הנשיא', date: '2026-10-20', time: '09:02', amount: 4650 }, confidence: { amount: 0.99 } },
  deposit: { type: 'deposit', type_confidence: 0.9, fields: { date: '2026-10-17', time: '22:26', amount: 25000, bank: 'דיסקונט', account: '611131' }, confidence: {} },
  transfer: { type: 'transfer', type_confidence: 0.9, fields: { transfers: [{ amount: 1234.56, date: '2026-11-02', payee_name: 'ספק', payee_account: { bank: '12', branch: '345', account: '67890' }, reference: 'R-1' }] }, confidence: {} },
  zreport: { type: 'zreport', type_confidence: 0.9, z_part: 'middle', fields: { open_float: 8919, cash_sales: 3260, cash_out: -10615, cash_in_drawer: 1564 }, confidence: {} },
  opening: { type: 'opening', type_confidence: 0.9, fields: { register: '6328947', store: 'נחל לכיש', date: '2026-10-20', time: '09:11', total: 970.3 }, confidence: {} },
  check: { type: 'check', type_confidence: 0.92, fields: { number: '000123', bank: 'לאומי', branch: '800', account: '1234567', date: '2026-12-15', amount: '2,360.00', payee: 'ספק דמה בע"מ' }, confidence: { amount: 0.95, date: 0.6, payee: 0.9 } },
  unknown: { type: 'unknown', type_confidence: 0.3, fields: {}, confidence: {} },
};
// המזכירה (שלב 2): בקשה עם הנחיית מערכת שמתחילה ב-SEC-CHAT-V1. התשובה נקבעת בבדיקה: state.sec = (body) => ({ calls: [{ name, args }] } | { text })
// usage = טוקנים מדומים לכל תשובה (לבדיקת מונה העלות)
// רשימת הזמנה חופשית (ordParse, 14.11.2026): הנחיית מערכת שמתחילה ב-ORD-PARSE-V1. state.ordparse = (payload) => ({ r:[{i,id}] }) | null.
// בלי – בוחר את המועמד הראשון בכל שורה. payload = מה שהשרת שלח (השורות שלא זוהו + המועמדים) – נשמר ב-requests לבדיקה
// סריקת חנות בתלת מימד (שלב 8): תשובות בדיקת מדף וטיוטת מפה – מקובצי הדוגמה של שלב 6 (tests/fixtures/store3d-*.json).
// ברירת מחדל: shelf-ok / mapdraft-ok. בבדיקה: state.shelf / state.mapdraft = שם דוגמה ('shelf-broken'), אובייקט, או מחרוזת גולמית.
const FIXTURES = {};
function fixture(name) {
  if (!FIXTURES[name]) FIXTURES[name] = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname, 'fixtures', 'store3d-' + name + '.json'), 'utf8'));
  return FIXTURES[name];
}
function s3Answer(kind, v0) {
  const v = v0 !== undefined ? v0 : kind === 's3shelf' ? state.shelf || 'shelf-ok' : kind === 's3fix' ? state.mapfix || 'mapdraft-ok' : state.mapdraft || 'mapdraft-ok';
  if (typeof v === 'string' && !/^(shelf|mapdraft)-/.test(v)) return v; // מחרוזת גולמית (למשל לא JSON)
  const o = Object.assign({}, typeof v === 'string' ? fixture(v) : v);
  delete o._example; delete o._meta;
  return JSON.stringify(o);
}
// טיוטת מפה (תיקון 15.11.2026): state.mapdraftSeq = תור תשובות לבקשות הבאות (כל בקשה מוציאה אחת; ריק = state.mapdraft).
// פריט: כמו state.mapdraft, או { cut: שם/אובייקט } = ה-JSON נחתך באמצע ו-finishReason: 'MAX_TOKENS' (תשובה קטועה).
// תיקון טיוטה בכתב (mapFix, שלב 20ג): state.mapfix / state.mapfixSeq – כמו state.mapdraft / state.mapdraftSeq (ברירת מחדל mapdraft-ok).
// שאלות הקמה (mapQs, הקמת חנות שלב 2): state.mapqs = אובייקט או מחרוזת גולמית; state.mapqsSeq – תור (כמו mapfixSeq). ברירת מחדל: QS_DEF.
const QS_DEF = { qs: [{ t: 'האם הגוף הראשון הוא גונדולה או מקרר?', o: ['גונדולה', 'מקרר'], ref: 'f1' }], conf: 0.7 };
// בדיקה חכמה בהקמה (s3CapCheck, הקמת חנות שלב 5): state.bayscan = אובייקט / פונקציה(body) / מחרוזת גולמית; state.bayscanSeq – תור. ברירת מחדל: BAY_DEF
const BAY_DEF = { retake: '', per: [], kind: 'dfr', kc: 0.9, lvl: 5, bays: 1, cov: 0.97, ends: ['l', 'r'], gaps: [],
  photos: [{ i: 1, quad: [10, 20, 990, 15, 985, 980, 12, 990], xr: { a: 0, b: 1000 }, q: 0.9 }],
  prods: [{ n: 'כוסות קרטון 250 מ"ל', brand: 'תבניכל', size: '50 יח\'', cat: 'כוסות', bc: '7290000000011', lv: 2, xr: { a: 100, b: 400 }, conf: 0.92 },
    { n: 'מפיות לבנות', cat: 'מפיות', bc: '12345', conf: 0.6 }],
  diff: [{ k: 'prod', was: 'צלחות', got: 'כוסות קרטון', conf: 0.85 }], conf: 0.88 };
// כלל שכר בכתב חופשי (payRuleAi, שלב D 19.11.2026): הנחיית מערכת שמתחילה ב-PAY-RULE-V1 (lib/pay-ai.js).
// state.payrule = שם תשובה קבועה מ-PAYRULE ('ok' | 'base' | 'broken' | 'bad' | 'empty'), אובייקט, פונקציה(body), או מחרוזת גולמית. ברירת מחדל: 'ok'.
const PAYRULE = {
  ok: { comp: [{ k: 'tk', m: 'all', a: 150, n: 'כל המשימות בזמן' }, { k: 'pc', p: 2, th: 20000, ss: 'hrs' }], base: null, explain: 'בונוס 150 ש"ח אם כל המשימות בזמן, ו-2% מהמכירות שמעל 20,000 ש"ח בשעות שעבד.', unsure: '' },
  base: { comp: [], base: { mode: 'hr', rate: 45, add: [{ n: 'נסיעות', k: 'day', a: 20 }], rules: [{ d: [5], s: '14:00', e: '24:00', r: 60 }] }, explain: 'שכר שעתי 45 ש"ח, 20 ש"ח נסיעות ליום, ו-60 ש"ח לשעה בשישי אחה"צ.', unsure: '' },
  broken: '{"comp":[{"k":"tk","m":"all","a":15',
  bad: { comp: [{ k: 'zz', a: 5 }, { k: 'pc', p: 250 }, { k: 'sl', t: [] }], base: { mode: 'week', rate: -3 }, explain: 'ניסיתי', unsure: 'לא ברור' },
  empty: { comp: [], base: null, explain: 'הטקסט אינו כלל שכר.', unsure: '' },
};
function payAnswer(body) {
  let r = state.payrule == null ? 'ok' : state.payrule;
  try { if (typeof r === 'function') r = r(body); } catch (e) { r = 'mock error'; }
  if (typeof r === 'string' && Object.hasOwn(PAYRULE, r)) r = PAYRULE[r];
  return { candidates: [{ content: { parts: [{ text: typeof r === 'string' ? r : JSON.stringify(r) }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: state.secUsage };
}
const state = { payrule: null, bayscan: null, bayscanSeq: [], dr: null, mapqs: null, mapqsSeq: [], mapfix: null, mapfixSeq: [], mapdraftSeq: [], ordparse: null, shelf: null, mapdraft: null, invlines: null, invMaxImg: 0, mode: 'ok', requests: [], listCalls: 0, split: false, fenced: false, delayMs: 0, listDelayMs: 0, gone: [], strict: false, classify: null, sec: null, secUsage: { promptTokenCount: 1000, candidatesTokenCount: 200 } };
function reset() { state.edbaim = null; state.aiask = null; state.edbm = null; state.secrule = null; state.payrule = null; state.bayscan = null; state.bayscanSeq = []; state.dr = null; state.mapqs = null; state.mapqsSeq = []; state.mapfix = null; state.mapfixSeq = []; state.mapdraftSeq = []; state.ordparse = null; state.shelf = null; state.mapdraft = null; state.invlines = null; state.invMaxImg = 0; state.gone = []; state.strict = false; state.sec = null; state.secUsage = { promptTokenCount: 1000, candidatesTokenCount: 200 }; state.classify = null; state.mode = 'ok'; state.requests = []; state.listCalls = 0; state.split = false; state.fenced = false; state.delayMs = 0; state.listDelayMs = 0; }

function kindOf(body) {
  const si = body && body.systemInstruction && body.systemInstruction.parts && body.systemInstruction.parts[0] && body.systemInstruction.parts[0].text;
  if (typeof si === 'string' && si.startsWith('SEC-CHAT-V1')) return 'sec';
  if (typeof si === 'string' && si.startsWith('AI-ASK-V1')) return 'aiask'; // עוזר ניהולי (4.12.2026, functions/ai-assist.js)
  if (typeof si === 'string' && si.startsWith('ORD-PARSE-V1')) return 'ordparse';
  if (typeof si === 'string' && si.startsWith('DR-REP-V1')) return 'dr'; // דיווח יומי (lib/prompts-dr.js)
  if (typeof si === 'string' && si.startsWith('SEC-INV-RULE-V1')) return 'secrule'; // 26.11.2026: הוראה למזכירה בכתיבה חופשית (secretary-inv.js ruleOp)
  if (typeof si === 'string' && si.startsWith('PAY-RULE-V1')) return 'payrule'; // כלל שכר בכתב חופשי (lib/pay-ai.js)
  if (typeof si === 'string' && si.startsWith('POS-OCR-V1')) return 'posocr'; // POS:M6 – מחירון מצילום (functions/pos-ocr.js)
  if (typeof si === 'string' && /^EDB-MAIL-V\d/.test(si)) return 'edbm';
  if (typeof si === 'string' && /^EDB-AIM-V\d/.test(si)) return 'edbaim'; // 11.12.2026: עריכת תמונה ב-AI (functions/lib/edb-aimg.js) // דף אכיל מהמייל (28.11.2026, functions/edb-mail.js)
  const t = (((body.contents || [])[0] || {}).parts || [])[0];
  const s = (t && t.text) || '';
  if (s.startsWith('אתה בודק פריט אחד בהקמת חנות')) return 's3bay'; // lib/prompts-bayscan.js (הקמת חנות שלב 5)
  if (s.startsWith('אתה בודק מדפים')) return 's3shelf';   // prompts-shelf.js (שלב 6)
  if (s.startsWith('אתה מקבל תמונות של חנות')) return 's3draft'; // prompts-mapdraft.js (שלב 6)
  if (s.startsWith('אתה עוזר להקים מפה של חנות')) return 's3qs'; // lib/store3d-setup.js (הקמת חנות שלב 2)
  if (s.startsWith('אתה מקבל טיוטת מפה של חנות')) return 's3fix'; // lib/store3d-fix.js (שלב 20ג)
  if (s.startsWith('סווג את המסמך')) return 'classify'; // סריקה אחידה – לפני כל השאר, כי ההנחיה מזכירה את כל הסוגים
  if (s.includes('רשימת הזמנה של מוצרים')) return 'ordlist';
  if (s.includes('טבלת שורות המוצרים')) return 'invlines'; // לפני invoice – גם היא מתחילה ב"חשבונית מס"
  if (s.includes('אישור על העברה בנקאית')) return 'transfer';
  if (s.includes('אישור הפקדת מזומן')) return 'deposit';
  if (s.includes('פתק "הוצאת מזומן מהקופה"')) return 'cashout';
  if (s.includes('דוח Z')) return 'zreport';
  if (s.includes('הצהרת פתיחת קופה')) return 'opening';
  if (s.includes('חשבונית מס')) return 'invoice';
  if (s.includes('טופס משוב לקוחות')) return 'feedback';
  if (s.includes('בתמונה מוצר')) return 'product';
  if (s.includes('בתמונה מתכון')) return 'recipe';
  return 'unknown';
}

// התשובה הגולמית שהשרת מחזיר לבקשה – נחשפת לבדיקה, כדי להשוות לתוצאה של הפונקציה
// classify: התשובה נקבעת בבדיקה (state.classify), ובלי – חשבונית רגילה
function secAnswer(body) {
  let r = { text: 'שלום' };
  try { if (typeof state.sec === 'function') r = state.sec(body) || r; } catch (e) { r = { text: 'mock error: ' + e.message }; }
  // 1.12.2026: { calls, text } – טקסט יחד עם הקריאות; { finish: 'MAX_TOKENS' } – סיבת סיום אחרת
  const parts = r.calls && r.calls.length ? (r.text ? [{ text: String(r.text) }] : []).concat(r.calls.map((c, i) => Object.assign({ functionCall: { name: c.name, args: c.args || {} } }, state.strict ? { thoughtSignature: 'SIG-' + i } : {}))) : [{ text: String(r.text || '') }];
  return { candidates: [{ content: { parts, role: 'model' }, finishReason: r.finish || 'STOP' }], usageMetadata: state.secUsage };
}
function ordPayload(body) { try { return JSON.parse(body.contents[0].parts[0].text); } catch (e) { return []; } }
function ordAnswer(body) {
  const P = ordPayload(body);
  let r = null;
  try { if (typeof state.ordparse === 'function') r = state.ordparse(P); } catch (e) { r = null; }
  if (!r) r = { r: P.map((l) => ({ i: l.i, id: l.c && l.c[0] ? l.c[0].id : null })) };
  return { candidates: [{ content: { parts: [{ text: typeof r === 'string' ? r : JSON.stringify(r) }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: state.secUsage };
}
// דיווח יומי (16.11.2026): בקשה עם כמה חלקים (טקסט + הקלטות + תמונות). state.dr = אובייקט / פונקציה(body) / מחרוזת גולמית; בלי – תשובת ברירת מחדל.
// inlineOf(body) – סוגי הקבצים שצורפו לבקשה, לפי הסדר (לבדיקת ריבוי קבצים).
const DR_DEF = { tr: 'תמלול דמה', sum: 'סיכום למנהל', sumW: 'סיכום לעובד' };
function inlineOf(body) { return (((body && body.contents) || [])[0] || { parts: [] }).parts.filter((p) => p && p.inlineData).map((p) => p.inlineData.mimeType); }
function drAnswer(body) {
  let r = DR_DEF;
  try { r = typeof state.dr === 'function' ? state.dr(body) : state.dr != null ? state.dr : DR_DEF; } catch (e) { r = 'mock error'; }
  return { candidates: [{ content: { parts: [{ text: typeof r === 'string' ? r : JSON.stringify(r) }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: state.secUsage };
}
function rawAnswer(kind, body) {
  if (kind === 'dr') return drAnswer(body || {});
  if (kind === 'payrule') return payAnswer(body || {});
  if (kind === 'secrule') { let r = state.secrule; try { if (typeof r === 'function') r = r(body); } catch (e) { r = 'mock error'; } return { candidates: [{ content: { parts: [{ text: typeof r === 'string' ? r : JSON.stringify(r || {}) }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: state.secUsage }; }
  if (kind === 'sec') return secAnswer(body || {});
  // עוזר ניהולי: state.aiask = (body) => ({ calls:[{name,args}] } | { text }). ברירת מחדל: סבב ראשון – הכלי sales, סבב שני (יש functionResponse) – טקסט
  if (kind === 'aiask') {
    const hasRes = (body.contents || []).some((c) => (c.parts || []).some((p) => p.functionResponse));
    let r = hasRes ? { text: 'תשובה מדומה' } : { calls: [{ name: 'sales', args: { period: 'week' } }] };
    try { if (typeof state.aiask === 'function') r = state.aiask(body) || r; } catch (e) { r = { text: 'mock error: ' + e.message }; }
    const parts = r.calls ? r.calls.map((c) => ({ functionCall: { name: c.name, args: c.args || {} } })) : [{ text: String(r.text) }];
    return { candidates: [{ content: { parts, role: 'model' }, finishReason: 'STOP' }], usageMetadata: state.secUsage };
  }
  // דף אכיל מהמייל: state.edbm = תשובה (אובייקט / מחרוזת) או פונקציה (body) → תשובה. ברירת מחדל: כל הקבצים מתאימים
  if (kind === 'edbm') {
    const nf = (((body.contents || [])[0] || {}).parts || []).filter((p) => p.inlineData || p.inline_data).length;
    let r = state.edbm; try { if (typeof r === 'function') r = r(body); } catch (e) { r = 'mock error'; }
    if (r == null) r = { files: Array.from({ length: nf }, (_, i) => ({ i, fit: true })), why: 'mock' };
    return { candidates: [{ content: { parts: [{ text: typeof r === 'string' ? r : JSON.stringify(r) }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: state.secUsage };
  }
  // עריכת תמונה (11.12.2026): state.edbaim = { mime, b64 } / פונקציה (body) → { mime, b64 } | null (סירוב – טקסט REFUSED). ברירת מחדל: מחזיר את התמונה שנשלחה
  if (kind === 'edbaim') {
    const inl = ((((body.contents || [])[0] || {}).parts || []).find((p) => p.inlineData) || {}).inlineData;
    let r = state.edbaim; try { if (typeof r === 'function') r = r(body); } catch (e) { r = null; }
    if (r === undefined || (r === null && state.edbaim == null)) r = inl ? { mime: inl.mimeType, b64: inl.data } : null;
    return { candidates: [{ content: { parts: r ? [{ inlineData: { mimeType: r.mime, data: r.b64 } }] : [{ text: 'REFUSED' }], role: 'model' }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1300, candidatesTokenCount: 1290 } };
  }
  if (kind === 'ordparse') return ordAnswer(body || {});
  if (state.mode === 'garbage') return { candidates: [{ content: { parts: [{ text: 'not json' }], role: 'model' }, finishReason: 'STOP' }] };
  const inl = () => (state.invlines && typeof state.invlines === 'object' ? state.invlines : INVLINES[state.invlines] || INVLINES.units);
  if (kind === 's3bay') {
    let it = state.bayscanSeq.length ? state.bayscanSeq.shift() : state.bayscan || BAY_DEF;
    if (typeof it === 'function') it = it(body);
    if (it && typeof it === 'object' && it.cut) { const t = JSON.stringify(it.cut); return { candidates: [{ content: { parts: [{ text: t.slice(0, Math.floor(t.length / 2)) }], role: 'model' }, finishReason: 'MAX_TOKENS' }] }; }
    return { candidates: [{ content: { parts: [{ text: typeof it === 'string' ? it : JSON.stringify(it) }], role: 'model' }, finishReason: 'STOP' }] };
  }
  if (kind === 's3qs') {
    const it = state.mapqsSeq.length ? state.mapqsSeq.shift() : state.mapqs || QS_DEF;
    if (it && typeof it === 'object' && it.cut) { const t = JSON.stringify(it.cut); return { candidates: [{ content: { parts: [{ text: t.slice(0, Math.floor(t.length / 2)) }], role: 'model' }, finishReason: 'MAX_TOKENS' }] }; }
    return { candidates: [{ content: { parts: [{ text: typeof it === 'string' ? it : JSON.stringify(it) }], role: 'model' }, finishReason: 'STOP' }] };
  }
  const seq = kind === 's3draft' ? state.mapdraftSeq : kind === 's3fix' ? state.mapfixSeq : null;
  if (seq && seq.length) {
    const it = seq.shift();
    if (it && typeof it === 'object' && it.cut) { const t = s3Answer(kind, it.cut); return { candidates: [{ content: { parts: [{ text: t.slice(0, Math.floor(t.length / 2)) }], role: 'model' }, finishReason: 'MAX_TOKENS' }] }; }
    return { candidates: [{ content: { parts: [{ text: s3Answer(kind, it) }], role: 'model' }, finishReason: 'STOP' }] };
  }
  let text = kind === 's3shelf' || kind === 's3draft' || kind === 's3fix' ? s3Answer(kind) : JSON.stringify(kind === 'classify' ? (state.classify || CLASSIFY.invoice) : kind === 'invlines' ? inl() : (ANSWERS[kind] || { ok: true }));
  if (state.fenced) text = '```json\n' + text + '\n```';
  const parts = state.split ? [{ text: text.slice(0, 10) }, { text: text.slice(10) }] : [{ text }];
  return { candidates: [{ content: { parts, role: 'model' }, finishReason: 'STOP' }] };
}

let server = null;
function start() {
  if (server) return Promise.resolve();
  server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const key = req.headers['x-goog-api-key'] || '';
      res.on('error', () => { /* הלקוח ויתר וסגר את החיבור */ });
      const send0 = (code, obj) => { if (res.destroyed || res.writableEnded) return; res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      let send = send0;
      if (req.method === 'GET' && req.url.startsWith('/v1beta/models')) { state.listCalls++; return state.listDelayMs ? setTimeout(() => send0(200, { models: MODELS }), state.listDelayMs) : send(200, { models: MODELS }); }
      const m = /^\/v1beta\/models\/([^:]+):generateContent$/.exec(req.url);
      if (req.method !== 'POST' || !m) return send(404, { error: { message: 'not found' } });
      let body = {};
      try { body = JSON.parse(raw); } catch (e) { /* */ }
      const kind = kindOf(body);
      state.requests.push({ model: m[1], key, body, kind, at: Date.now() });
      // השרת קיבל את כל הבקשה – ואז מנתק את החיבור בלי לענות
      if (state.mode === 'hangup') { req.socket.destroy(); return; }
      // שגיאה 400 שהכותרות שלה מגיעות מיד, אבל הגוף שלה מגיע לאט (delayMs)
      if (state.mode === 'slowErrorBody') {
        res.writeHead(400, { 'Content-Type': 'application/json' }); res.write('{"error":');
        setTimeout(() => { if (!res.destroyed && !res.writableEnded) res.end('{"message":"bad request"}}'); }, state.delayMs);
        return;
      }
      if (state.delayMs) { const d = state.delayMs; send = (code, obj) => setTimeout(() => send0(code, obj), d); }
      if (state.gone.includes(m[1])) return send(404, { error: { message: 'model not found' } }); // מודל שהוצא משימוש
      // מודל חדש (strict): דוחה thinkingBudget 0, ודוחה קריאת כלי בהיסטוריה בלי thoughtSignature
      if (state.strict && kind === 'sec') { const tc = body.generationConfig && body.generationConfig.thinkingConfig; const noSig = (body.contents || []).some((c) => c.role === 'model' && (c.parts || []).some((p) => p.functionCall && !p.thoughtSignature));
        if ((tc && tc.thinkingBudget === 0) || noSig) return send(400, { error: { code: 400, status: 'INVALID_ARGUMENT', message: noSig ? 'missing thought_signature' : 'thinking budget 0 not supported' } }); }
      if (state.mode === 'badkey') return send(400, { error: { message: 'API key not valid. Please pass a valid API key.' } });
      if (state.mode === 'quota') return send(429, { error: { message: 'quota' } });
      // שלב 10: תשובה 200 בלי תוכן (חסימת בטיחות) → no-answer; שגיאת 400 שאינה מפתח → gemini-error
      if (state.mode === 'noanswer') return send(200, { candidates: [], promptFeedback: { blockReason: 'SAFETY' } });
      if (state.mode === 'badreq') return send(400, { error: { message: 'bad request' } });
      if (state.mode === 'overloaded') return send(503, { error: { message: 'overloaded' } });
      // invMaxImg (25.11.2026): בקשת invlines עם יותר תמונות מזה – עמוס (503), כמו חשבונית ארוכה שלא מספיקה בזמן
      if (kind === 'invlines' && state.invMaxImg && ((body.contents || [])[0] || { parts: [] }).parts.filter((p) => p.inline_data).length > state.invMaxImg) return send(503, { error: { message: 'overloaded' } });
      return send(200, rawAnswer(kind, body));
    });
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(PORT, '127.0.0.1', ok); });
}
function stop() { if (!server) return Promise.resolve(); const s = server; server = null; return new Promise((ok) => s.close(ok)); }

module.exports = { PAYRULE, BAY_DEF, QS_DEF, inlineOf, DR_DEF, ordPayload, start, stop, reset, state, rawAnswer, fixture, ANSWERS, CLASSIFY, INVLINES, MODELS, PORT };
