'use strict';
// מערכת הזמנות – שלב 1 (משימה 2026-11-08_בוט-הזמנות): עובד מכניס הזמנות + מלאי לכל סניף + תשלום ידני.
// כל הנתיבים תחת b/{bizId}/ (או בשורש ללארג' פעמי במצב legacy – T.tdb()). כל כתיבה רק כאן; מהאפליקציה – קריאה לפי החוקים.
//
//   prod/{id}          { name, price, barcode, on, q: { <br>|'_': כמות }, at, by, upd }   – מוצר + כמות לכל סניף ('_' = עסק בלי סניפים)
//   prod/{id}          + r?: { <br>|'_': כמות שמורה } – 2.12.2026 (מלאי שמור): כמות שהזמנות במודל החדש שמרו ועוד לא יצאה. זמין = q - r (avOf).
//                        מוצר בלי r – r=0. נכתב רק בשרת (applyRsv), בטרנזקציה. q = המלאי הפיזי, כמו קודם
//   prod/{id}/p/cost   { cost }                                                     – עלות: מנהל ועובד עם ord (החלטה 00:12)
//   prod/{id}/p/ws     { wp }                                                       – מחיר סיטונאי (אחד לעסק). נקרא רק דרך getWsPrices (ראו WS_SHOW)
//   prod/{id}          + { cat?, sub?, bp?: { <br>: מחיר }, pk?, ct?, home? }       – fb/ord-catalog, תוספתי: מוצר ישן בלי השדות עובד כמו קודם
//   cat/{id}           { name, parent?, ord, upd }                                  – קטגוריה (parent ריק) / תת־קטגוריה. מנהל, דרך saveCat
//   xfer/{id}          { prod, name, from, to, qty, why:'order'|'cancel'|'edit'|'manual', ord?, no?, by, at, reqId }  – העברה פנימית בין סניפים
//   stockLog/{id}      { prod, name, br, delta, why, ord?, no?, by, at }             – כל תנועת מלאי. why: in/set/zero/order/xout/xin/cancel/edit
//                        + שמירה (2.12.2026): { delta: 0, rd: ±כמות } why: rsv (נשמר) / edit / rsvout (יצא – השמירה שוחררה, q יורד ברשומות order/xout/xin) /
//                          rsvcancel (ביטול) / rsvexp (תפוגה, ord-rsv.js). delta 0 – סכומי התנועות של המלאי הפיזי לא משתנים
//                          + 3.12.2026: rsvre (שמירה מחדש בעריכה אחרי תפוגה) / credit עם delta 0 ו-rd שלילי (זיכוי עם החזרה למלאי לפני יציאה, ar.js)
//   ord/{id}           { no, src:'staff', br, cust, items:[{pid?,n,qty,price,from?,c?,ct?}], total, status, paid?, calledAt?, shp?:{at,by}, by, byName, at, upd, cancel? }  – shp: "נשלח" ללקוח בשוטף (משוב סבב 2); cancel.rs: בביטול הזמנה שנשלחה – האם המלאי הוחזר (החלטה 21)
//   ord/{id}           + pk?: סימוני ליקוט ואישור הלקוח (משוב סבב 3) – ראו ord-pick.js; כאן רק החסימה ב-setOrderStatus
//   ord/{id}           + inv?: { id, no, t:'inv'|'ir', draft } – חשבונית של ההזמנה (שלב 4, lib/ar-doc.js), paid.rc – קבלה שנרשמה ב"שולם". רק כש-arcfg/main.on;
//                        מתג כבוי / הזמנה ישנה בלי vm – בלי שום שינוי. setOrderStatus ו-markOrderPaid מחזירים ar:{…} רק כשהופק מסמך.
//   ord/{id}           + rv?: 1, rsv?: { on, at, out?, rel?, cx?, wn? } – 2.12.2026 (מלאי שמור). הזמנה חדשה (createCore) נוצרת עם rv:1 ו-rsv.on:true:
//                        שומרת (prod.r += כמות, בסניף המקור של כל שורה) ולא מורידה q. q יורד והשמירה משתחררת כשהסחורה יוצאת (rsvExit):
//                        setOrderStatus ל-out / done (בלי out קודם) / "נשלח" (shp), ו"טופל" (orderPickFin, ord-fin.js) → rsv.out = זמן.
//                        עריכה (updateOrder) – הקטנה משחררת, הגדלה שומרת עוד (רק כש-rsv.on). ביטול לפני יציאה – משחרר (rsv.cx); אחרי יציאה – כמו קודם (החלטה 21).
//                        תפוגה (ord-rsv.js, כל שעה): rsv.on ו-upd לא השתנה 7 ימים → שחרור (rsv.rel, upd), יומן ו-stockLog, התראה למנהלים; יום לפני – התראה (rsv.wn = upd).
//                        הזמנה ששוחררה ויוצאת – q יורד כרגיל. הזמנה ישנה בלי rv – בדיוק כמו קודם בכל המעברים (q ירד ביצירה), בלי מיגרציה.
//                        חריגה מהזמין – אזהרה בלבד (warn), הזמין יכול לרדת מתחת לאפס
//   ord/{id}           + rsv.re?, rsv.cq? – 3.12.2026: re = מתי נשמר מחדש בעריכה אחרי תפוגה (updateOrder); cq = כמות שזוכתה לפני היציאה (crLess)
//   ord/{id}/log/{k}   { t, by, act, note }                                         – act גם rsvwarn / rsvexp (ord-rsv.js), rsvre (updateOrder)
//   ordcfg/main        { pay: { mode: 'link'|'phone', has }, src: { <br>: 'stock' | <br> }, upd }   – הקישור עצמו לא כאן
//                        15.11.2026 (החלטה 32, חלק א) – תוספות ב-pay, רק כשאינן ברירת מחדל: kind:'both' (פרטי אשראי וגם קישור), after:true (חיוב אחרי ליקוט),
//                        mg (אחוז מרווח למסגרת, ברירת מחדל 10), chg:'auto' (נשמר בלבד – בלי חיבור לחברת הסליקה מתנהג כמו 'man'). עסק בלי השדות – כמו קודם
//                        7.12.2026: + web?: { on, url } – דף הזמנה בקישור ללקוחות (ord-web.js). חסר = כבוי
//                        7.12.2026: + wn?: { <אירוע>: bool } (מנהל) ו-owt?: { <אירוע>: שם תבנית שאושרה } (רק wa-es.js) – הודעות ווטסאפ לפי סטטוס (ord-notify.js)
//   ord/{id}           + chk?: [pid] – 7.12.2026 (חלק ב): שורות מהמזכירה שזוהו לא בוודאות ("לבדיקה"). עובד מאשר שורה – ordLineOk (ord-notify.js) מוציא את המוצר מהרשימה
//   ord/{id}           + src:'web-link', web?: { ship:'pick'|'ship', cid? } – 7.12.2026: הזמנה מדף הקישור (cid = לקוח קיים לפי טלפון – רמז בלבד, לא custId)
//   ordcfg/seq         { n }                                                        – מספור רץ לכל עסק
//   private/pay        { link, mode, at, by, kind?, after?, mg?, chg? }             – רק השרת (setBusinessPayLink, מנהל־על)
//   ord/{id}           + auth?: { amt, due, mg, via:'link'|'call', last4?, at, by } – "המסגרת אושרה" (orderAuth ב-ord-pick.js); paid.fr – המסגרת שמולה חויב
//   private/payCred    { box, at, by }                                              – 2026-11-12: פרטי כניסה לאתר הסליקה, מוצפנים (CARD.seal, AAD 'private/payCred'). ב-ordcfg/main.pay רק cred:true/false
//
// מלאי בין סניפים (החלטת המשתמש 16:39, אפשרות ב): הזמנה בסניף A, שורה שמקורה בסניף B → ב-B יורד (xout), ב-A העברה נכנסת (xin)
// ומיד יוצאת ללקוח (order). מקור לכל שורה: ordcfg/main.src[A] = 'stock' (העובד בוחר, ברירת מחדל = הסניף שיש בו) או מזהה סניף קבוע.
// אין מספיק במלאי → ההזמנה נשמרת, הכמות יכולה לרדת מתחת לאפס, ומוחזרת אזהרה (תשובה 5). ביטול מחזיר את כל התנועות של ההזמנה.
// 2.12.2026 (מלאי שמור): בהזמנה במודל החדש (rv) התנועות האלה (xout/xin/order) נרשמות רק כשהסחורה יוצאת; עד אז – שמירה בסניף המקור (prod.r),
// והאזהרה – לפי הזמין (q - r). "לפי המלאי" (resolveItems) בוחר סניף לפי הזמין.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region'); // שני אזורים (europe-west1 + us-central1) – lib/region.js
const logger = require('firebase-functions/logger');
const { getFirestore, FieldPath } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const { seedLinePlans } = require('./lib/line-plans-seed');
const { requireStaff, inputObject, hasPerm } = require('./lib/roles');
const LD = require('./lib/line-discount');
const { profitOf, ilDayStart } = require('./lib/ord-profit'); // 2026-11-12: רווחיות הזמנות
const { defineSecret } = require('firebase-functions/params');
const CARD = require('./lib/card');
const AC = require('./lib/ar-calc'); // 14.11.2026: לקוח עסקי ומחירים (מחיר ברירת מחדל ללקוח, מינימום, סכומי מע"מ)
const OPR = require('./lib/ord-promo'); // 5.12.2026: מבצעי הקופה על הזמנות
const PM = require('./lib/prod-match'); // 14.11.2026 (שלב 2 חלק ב'): כינויים (PM.key) וחיפוש מוצר לרשימה חופשית (ordParse)
const AI = require('./lib/sec-ai');
const ARD = require('./lib/ar-doc'); // 15.11.2026 (שלב 4): חשבונית ב"נשלח" / "שולם" / "יצא" – רק כש-arcfg/main.on
const SM = require('./lib/stock-min'); // 21.12.2026 (אליאקספרס G1): סגירת התראת מלאי חסר כשהמלאי עולה
const AR_SEC = [defineSecret('WA_ACCESS_TOKEN'), require('./lib/wa-tok').WA_TOK_KEY].concat(require('./lib/ar-send').MAIL_SECRETS); // שליחת המסמך ללקוח אחרי ההפקה (ar.js afterIssue)
const { ORD_SYS } = require('./lib/prompts-ord');
const { defineInt } = require('firebase-functions/params');
const ORD_AI_DAILY = defineInt('ORD_AI_DAILY', { default: 30, description: 'זיהוי חכם של רשימת הזמנה (ordParse): מספר קריאות AI ביום לכל עסק (הנחה)' });
// 2026-11-12: אותו סוד כמו ב-customers.js (defineSecret עם אותו שם – פרמטר אחד). פרטי הכניסה לאתר הסליקה מוצפנים בו.
const CARD_ENC_KEY = defineSecret('CARD_ENC_KEY');
const PAY_CRED = 'private/payCred';

const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const deny = (reason, message) => new HttpsError('permission-denied', message, { reason });
const pre = (reason, message) => new HttpsError('failed-precondition', message, { reason });

const NB = '_'; // מפתח הכמות בעסק בלי סניפים
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const REQ_RE = /^[A-Za-z0-9_-]{8,40}$/;
const BR_RE = /^[a-z0-9_]{2,20}$/;
const STATUSES = ['new', 'work', 'wait_pay', 'paid', 'out', 'done', 'cancel'];
// מעברים ב-setOrderStatus. 'paid' רק דרך markOrderPaid, 'cancel' רק דרך cancelOrder, ביטול "שולם" רק unpayOrder (מנהל).
const NEXT = { new: ['work', 'wait_pay'], work: ['wait_pay', 'new'], wait_pay: ['work'], paid: ['out', 'done'], out: ['done'], done: [], cancel: [] };
const PAYABLE = ['new', 'work', 'wait_pay'];
// 14.11.2026 (משוב סבב 2, החלטות 13–16): לקוח בשוטף (תנאי תשלום שאינם מיידי) – "נשלח" (בקשה status:'out' מ-work, או מ-wait_pay בלי shp)
// נרשם כ-status:'wait_pay' + shp:{at,by}. הזמנה עם shp נעולה לעריכה, לא חוזרת ל"בטיפול", ואחרי "שולם" עוברת ישר ל-done. הזמנה בלי shp – כמו קודם.
const SHIP_FROM = ['work', 'wait_pay'];
const PAY_METHODS = ['link', 'phone', 'cash', 'transfer', 'other'];
const MAX_ITEMS = 50;
// 8.12.2026 (א6, סבב 2): הזמנה מהאתר – עד 60 פריטים (כמו קופת האתר, site/functions/lib/checkout.js MAX_LINES) + עד 4 שורות התאמה (בלי מלאי).
// המקרה הגרוע (פריט = מוצר אחר, סניף מקור קבוע אחר → xout+xin+order+xfer): "יצא"/"הושלם"/מסירה = 7 כתיבות לפריט + עד 5 קבועות
// = 425 ≤ 450 (מתחת ל-500 של טרנזקציה). יצירה 2/פריט, עריכה 3, ביטול אחרי יציאה 5, שחרור/תפוגה 2, ליקוט ≤2
const SITE_MAX_ITEMS = 64;
const MAX_IMPORT = 200;
// מי רואה מחיר סיטונאי (החלטת המשתמש 22:07): 'wsCust' = מנהל תמיד; עובד עם ord – רק ללקוח שמסומן wholesale.
// אפשרויות נוספות לשינוי מהיר: 'mgr' (מנהל בלבד), 'ord' (כל עובד עם הרשאת הזמנות).
const WS_SHOW = 'wsCust';

// ---------- ניקוי קלט ----------
// הרצף הארוך ביותר של ספרות, כשביניהן מותר כל תו שאינו אות (רווח, פיסוק, מקפים –—־, =, !, תווים בלתי נראים כמו U+200F/U+200B). אות מפרידה בין רצפים.
const digRun = (v) => String(v == null ? '' : v).split(/\p{L}+/u).reduce((m, p) => Math.max(m, p.replace(/\D/g, '').length), 0);
// 2026-11-10 (ייבוא לקוחות מלא): מספר כרטיס אפשרי = קבוצות ספרות רצופות (מופרדות בכל תו שאינו אות) שסכום אורכן 13–19.
// משמש במייל ובשדות המידע החדשים של הלקוח: מספר טלפון (10 ספרות) או שני טלפונים (20) מותרים, מספר כרטיס – לא.
// luhn=true (טלפון/ת"ז לא תקינים בלקוח): רק רצף שעובר ספרת ביקורת של כרטיס – שני טלפונים מודבקים (19 ספרות) נשמרים.
const luhn = (d) => { let t = 0; for (let i = 0; i < d.length; i++) { let x = +d[d.length - 1 - i]; if (i % 2) { x *= 2; if (x > 9) x -= 9; } t += x; } return t % 10 === 0; };
function cardAt(v, lu) {
  const s = String(v == null ? '' : v), G = [], re = /\d+/g; let m;
  while ((m = re.exec(s))) G.push([m.index, m.index + m[0].length]);
  for (let i = 0; i < G.length; i++) {
    let n = 0, d = '';
    for (let j = i; j < G.length; j++) {
      if (j > i && (/\p{L}/u.test(s.slice(G[j - 1][1], G[j][0])) || (lu && G[j][0] - G[j - 1][1] > 2))) break;
      if (lu && j > i && [i, j].some((q) => G[q][1] - G[q][0] < 3 || G[q][1] - G[q][0] > 6)) break; // מצב ספרת ביקורת: קבוצות כמו בכרטיס (4-4-4-4, 4-6-5)
      n += G[j][1] - G[j][0]; d += s.slice(G[j][0], G[j][1]);
      if (n > 19) break;
      if (n >= 13 && (!lu || luhn(d))) return [G[i][0], G[j][1]];
    }
  }
  return null;
}
const cardLike = (v, lu) => !!cardAt(v, lu);
function txt(v, max, reason, label, required) {
  const s = typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : (v == null ? '' : null);
  if (s === null) throw bad(reason, label + ' לא תקין');
  if (required && !s) throw bad(reason, label + ' – חובה');
  if (s.length > max) throw bad(reason, `${label} – עד ${max} תווים`);
  // הגנה מפני הקלדת מספר כרטיס בשדה טקסט (תקן PCI): 8 ספרות ומעלה ברצף (גם עם רווחים/מקפים ביניהן) – נדחה
  if (digRun(s) >= 8 && reason !== 'bad-phone') throw bad('card-like', `${label}: אסור להקליד מספר כרטיס אשראי או מספר ארוך. מותר רק 4 ספרות אחרונות.`);
  return s;
}
function phone(raw) {
  let p = String(raw == null ? '' : raw).trim().replace(/[\s-]/g, '');
  if (/^\+?972\d{8,9}$/.test(p)) p = '0' + p.replace(/^\+?972/, '');
  if (!/^0(5\d{8}|7\d{8}|[23489]\d{7})$/.test(p)) throw bad('bad-phone', 'מספר הטלפון לא תקין');
  return p;
}
function money(v, label) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1000000) throw bad('bad-price', label + ': מספר בין 0 ל-1,000,000');
  return Math.round(v * 100) / 100;
}
function qtyOf(v, allowZero, allowNeg) {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 100000) throw bad('bad-qty', 'כמות לא תקינה');
  const q = Math.round(v * 1000) / 1000;
  if (!allowNeg && q < 0) throw bad('bad-qty', 'כמות לא תקינה');
  if (!allowZero && q === 0) throw bad('bad-qty', 'כמות חייבת להיות גדולה מ-0');
  return q;
}
const agor = (x) => Math.round(x * 100);
const r3 = (x) => Math.round(x * 1000) / 1000;
function reqIdOf(input) {
  const r = input.reqId;
  if (typeof r !== 'string' || !REQ_RE.test(r)) throw bad('bad-req', 'מזהה בקשה חסר (reqId)');
  return r;
}
function idOf(v, label) {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw bad('bad-id', (label || 'מזהה') + ' לא תקין');
  return v;
}
function onlyKeys(o, keys, label) {
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad('bad-field', `שדה לא מוכר${label ? ' ב' + label : ''}: ` + String(k).slice(0, 30));
}

// ---------- הרשאות וסניפים ----------
async function who(request) {
  const w = await requireStaff(request, { feature: 'orders' });
  if (!hasPerm(w, 'ord')) throw deny('no-perm', 'אין לך הרשאה להזמנות. פנה למנהל.');
  return withBr(w);
}
// סניפים של העסק ושל העובד (משותף ל-who ולתמחור חשבונית – pricing.js, שם ההרשאה היא prc ולא ord)
async function withBr(w) {
  const bd = w.biz.exists ? await getFirestore().doc('b/' + w.bizId).get() : null;
  const org = bd && bd.exists && bd.get('org') && typeof bd.get('org') === 'object' ? bd.get('org') : {};
  w.branches = (Array.isArray(org.branches) ? org.branches : []).filter((b) => b && typeof b.id === 'string');
  w.activeBr = w.branches.filter((b) => b.on !== false).map((b) => b.id);
  const mine = w.role === 'manager' ? null : (w.staff && Array.isArray(w.staff.get('br')) ? w.staff.get('br') : null);
  w.mine = mine; // null = כל הסניפים
  w.name = (w.staff && typeof w.staff.get === 'function' && typeof w.staff.get('name') === 'string' ? w.staff.get('name') : '').slice(0, 60);
  return w;
}
const hasBranches = (w) => w.branches.length > 0;
const canBr = (w, br) => !w.mine || w.mine.includes(br);
// סניף ההזמנה/פעולת המלאי: עסק בלי סניפים = NB. יש סניפים: חובה, פעיל, ומשויך לעובד.
function brOf(w, v, label) {
  if (!hasBranches(w)) {
    if (v != null && v !== '' && v !== NB) throw bad('bad-br', 'בעסק אין סניפים');
    return NB;
  }
  if (typeof v !== 'string' || !BR_RE.test(v) || !w.activeBr.includes(v)) throw bad('bad-br', (label || 'סניף') + ': בחרו סניף פעיל');
  if (!canBr(w, v)) throw deny('foreign-br', 'אין לך הרשאה לסניף הזה');
  return v;
}
function mgr(w) { if (w.role !== 'manager') throw deny('manager-only', 'הפעולה מותרת למנהל בלבד'); }

function logRef(db, ordId) { return db.collection(`ord/${ordId}/log`).doc(); }
function logData(w, act, note) { return { t: Date.now(), by: w.uid, act, note: String(note || '').slice(0, 300) }; }
function stockRef(db) { return db.collection('stockLog').doc(); }
// 17.11.2026 (סנכרון כספית A1): היסטוריית מחיר ועלות – priceLog/{id} { prod, k:'p'|'c', old, new, src:'app'|'caspit', code?, run?, by, at }. רק השרת קורא/כותב
function priceRef(db) { return db.collection('priceLog').doc(); }
const qOf = (p, br) => { const q = p && p.q && typeof p.q === 'object' ? p.q[br] : 0; return typeof q === 'number' ? q : 0; };

// =====================================================================================
// מוצרים ומלאי
// =====================================================================================
// שדות הקטלוג (fb/ord-catalog). רק מה שנשלח נכתב; '' / null בשדה טקסט = מחיקה מהמוצר (FieldValue.delete בעדכון).
const FV = () => require('firebase-admin/firestore').FieldValue;
function prodExt(w, input) {
  const o = {};
  for (const k of ['cat', 'sub']) {
    if (input[k] === undefined) continue;
    if (input[k] === null || input[k] === '') o[k] = FV().delete();
    else o[k] = idOf(input[k], 'קטגוריה');
  }
  if (input.bp !== undefined) {
    const bp = input.bp;
    if (bp !== null && (typeof bp !== 'object' || Array.isArray(bp))) throw bad('bad-bp', 'מחיר לסניף לא תקין');
    const m = {};
    for (const [br, v] of Object.entries(bp || {})) {
      if (!w.branches.some((b) => b.id === br)) throw bad('bad-bp', 'מחיר לסניף: סניף לא קיים');
      if (v === null || v === '') continue;
      m[br] = money(v, 'מחיר לסניף');
    }
    o.bp = m;
  }
  for (const [k, l] of [['pk', 'כמות במארז'], ['ct', 'כמות בקרטון']]) {
    if (input[k] === undefined) continue;
    if (input[k] === null || input[k] === '' || input[k] === 0) { o[k] = FV().delete(); continue; }
    o[k] = qtyOf(input[k]);
    if (!Number.isInteger(o[k])) throw bad('bad-qty', l + ': מספר שלם');
  }
  if (input.note !== undefined) { // הערות למוצר: טקסט חופשי עד 500 תווים, עם חסימת מספר כרטיס (txt)
    const n = input.note === null ? '' : txt(input.note, 500, 'bad-note', 'הערות');
    o.note = n ? n : FV().delete();
  }
  // 12.11.2026: קוד פריט (מהנהלת החשבונות) וספק – טקסט חופשי, ריק = מחיקה
  for (const [k, l, mx] of [['sku', 'קוד פריט', 30], ['sup', 'ספק', 60]]) {
    if (input[k] === undefined) continue;
    const v = input[k] === null || input[k] === '' ? '' : txt(String(input[k]), mx, 'bad-' + k, l);
    o[k] = v ? v : FV().delete();
  }
  if (input.alts !== undefined) { // 23.12.2026: אוסף ספקים – [{ sup, n?, bc? }]: אותו מוצר (ברקוד אחר) או מוצר משלים אצל ספק נוסף. ריק = מחיקה
    const L = input.alts === null ? [] : input.alts;
    if (!Array.isArray(L) || L.length > 9) throw bad('bad-alts', 'אפשר עד 9 ספקים נוספים למוצר');
    const a = L.map((x) => {
      if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-alts', 'ספק נוסף לא תקין');
      onlyKeys(x, ['sup', 'n', 'bc']);
      const r = { sup: txt(x.sup, 60, 'bad-alts', 'ספק נוסף', true) }, n = txt(x.n, 60, 'bad-alts', 'שם המוצר אצל הספק'), bc = x.bc == null ? '' : String(x.bc).trim();
      if (bc && !/^[0-9A-Za-z-]{3,30}$/.test(bc)) throw bad('bad-barcode', 'ברקוד: ספרות/אותיות, 3 עד 30');
      if (n) r.n = n;
      if (bc) r.bc = bc;
      return r;
    });
    o.alts = a.length ? a : FV().delete();
  }
  if (input.cols !== undefined) { // 23.12.2026: צבעים / גדלים של מוצר עם ברקוד אחד – רשימת טקסטים. ריק = מחיקה
    const L = input.cols === null ? [] : input.cols;
    if (!Array.isArray(L) || L.length > 40) throw bad('bad-cols', 'אפשר עד 40 צבעים או גדלים למוצר');
    const a = [...new Set(L.map((x) => txt(x, 30, 'bad-cols', 'צבע או גודל', true)))];
    o.cols = a.length ? a : FV().delete();
  }
  if (input.sep !== undefined) { // הפרדה ידנית מקבוצת הצבעים / הגדלים: מוצרים עם אותו ערך הם קבוצה. ריק = סידור אוטומטי
    if (input.sep !== null && !(typeof input.sep === 'string' && /^[a-z0-9]{0,20}$/.test(input.sep))) throw bad('bad-sep', 'ההפרדה לא תקינה');
    o.sep = input.sep || FV().delete();
  }
  if (input.cto !== undefined) { // 12.11.2026 (תמחור חשבונית, החלטה 3): רק קרטונים סגורים ללקוח סיטונאי. false / null = מחיקה
    if (input.cto !== null && typeof input.cto !== 'boolean') throw bad('bad-field', 'קרטונים סגורים חייב להיות כן/לא');
    o.cto = input.cto === true ? true : FV().delete();
  }
  if (input.home !== undefined) {
    if (input.home === null || input.home === '') o.home = FV().delete();
    else if (typeof input.home !== 'string' || !w.branches.some((b) => b.id === input.home)) throw bad('bad-br', 'סניף בית לא קיים');
    else o.home = input.home;
  }
  return o;
}
const noDel = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => !(v && v.constructor && /Delete/.test(v.constructor.name))));
// ניקוי קלט של מוצר – משותף ל-saveProduct ולסיום תמחור חשבונית (pricing.js piFinish), כדי שאותם כללים יחולו בשניהם.
function prodClean(w, input) {
  const name = txt(input.name, 60, 'bad-name', 'שם המוצר', true);
  const price = money(input.price, 'מחיר');
  const barcode = input.barcode == null || input.barcode === '' ? '' : String(input.barcode).trim();
  if (barcode && !/^[0-9A-Za-z-]{3,30}$/.test(barcode)) throw bad('bad-barcode', 'ברקוד: ספרות/אותיות, 3 עד 30');
  if (input.on !== undefined && typeof input.on !== 'boolean') throw bad('bad-field', 'זמין חייב להיות כן/לא');
  const cost = input.cost !== undefined && input.cost !== null ? money(input.cost, 'עלות') : null;
  const wp = input.wp !== undefined && input.wp !== null ? money(input.wp, 'מחיר סיטונאי') : null;
  return { name, price, barcode, on: input.on !== false, cost, wp, noteIn: input.note !== undefined, ext: prodExt(w, input) };
}
// כתיבת מוצר בתוך טרנזקציה (c = prodClean). o = הנתונים הקיימים (עדכון, עם רישום שינויים ב-stockLog why:'prod') או null (מוצר חדש).
// extra = שדות נוספים לאותה כתיבה (q למוצר חדש / q.<סניף> בעדכון). עלות וסיטונאי – רק כשנשלחו.
// 14.11.2026 (שלב 2 חלק ב', תשובה 47): שינוי שם – השם הקודם נשמר בכינויים (al), בלי כפילות (PM.key). מי שקובע al בעצמו (piFinish) – לא נוגעים.
function prodPut(tx, db, w, id, o, c, now, extra) {
  const ref = db.doc('prod/' + id);
  if (o) {
    if (o.name && o.name !== c.name && !(extra && 'al' in extra)) extra = Object.assign({}, extra, { al: alJoin(o.al, [o.name], c.name) });
    const ch = [];
    if (o.name !== c.name) ch.push(`שם: ${String(o.name || '').slice(0, 60)} → ${c.name}`);
    if (o.price !== c.price) ch.push(`מחיר: ₪${o.price} → ₪${c.price}`);
    if ((o.barcode || '') !== c.barcode) ch.push('ברקוד');
    if ((o.on !== false) !== c.on) ch.push(c.on ? 'זמין' : 'לא זמין');
    if (c.ext.bp && JSON.stringify(c.ext.bp) !== JSON.stringify(o.bp || {})) ch.push('מחיר לסניף');
    if (c.ext.alts !== undefined && JSON.stringify(Array.isArray(c.ext.alts) ? c.ext.alts : []) !== JSON.stringify(o.alts || [])) ch.push('ספקים נוספים');
    if (c.ext.cols !== undefined && JSON.stringify(Array.isArray(c.ext.cols) ? c.ext.cols : []) !== JSON.stringify(o.cols || [])) ch.push('צבעים וגדלים');
    if (c.ext.sep !== undefined && (typeof c.ext.sep === 'string' ? c.ext.sep : '') !== (o.sep || '')) ch.push('הפרדה מקבוצת צבעים');
    if (c.noteIn && (o.note || '') !== (typeof c.ext.note === 'string' ? c.ext.note : '')) ch.push('הערות');
    tx.update(ref, Object.assign({ name: c.name, price: c.price, barcode: c.barcode, on: c.on, upd: now }, c.ext, extra || {}));
    if (ch.length) tx.set(stockRef(db), { prod: id, name: c.name, br: NB, delta: 0, why: 'prod', note: ch.join('; ').slice(0, 300), by: w.uid, at: now });
    if (o.price !== c.price) tx.set(priceRef(db), { prod: id, k: 'p', old: typeof o.price === 'number' ? o.price : null, new: c.price, src: 'app', by: w.uid, at: now });
    if (c.cost != null && 'oc' in c && c.oc !== c.cost) tx.set(priceRef(db), { prod: id, k: 'c', old: c.oc, new: c.cost, src: 'app', by: w.uid, at: now });
  } else {
    tx.set(ref, Object.assign({ name: c.name, price: c.price, barcode: c.barcode, on: c.on, q: {}, at: now, by: w.uid, upd: now }, noDel(c.ext), extra || {}));
  }
  if (c.wp != null) tx.set(db.doc(`prod/${id}/p/ws`), { wp: c.wp, at: now, by: w.uid });
  if (c.cost != null) tx.set(db.doc(`prod/${id}/p/cost`), { cost: c.cost, at: now, by: w.uid });
}
// כינויים (prod.al): השם החדש לא נשמר ככינוי, כינוי ששווה לשם החדש יוצא, השוואה אחרי נרמול (כמו alMerge ב-pricing.js). תקרה טכנית 200 (הנחה)
const AL_MAX = 200;
function alJoin(cur, add, name) {
  const seen = new Set([PM.key(name)]), out = [];
  for (const a of (Array.isArray(cur) ? cur : []).concat(add || [])) {
    if (typeof a !== 'string') continue;
    const v = a.trim().slice(0, 60), k = PM.key(v);
    if (!k || seen.has(k)) continue;
    seen.add(k); out.push(v);
  }
  return out.slice(-AL_MAX);
}
// saveProduct({ id?, name, price, barcode?, on?, cost?, br?, qty? }) – מוצר חדש: מנהל או עובד עם ord (עם כמות פתיחה לסניף).
// עריכת מוצר קיים (שם/מחיר/ברקוד/זמין) – מנהל או עובד עם ord (החלטה 18:56), נרשם ב-stockLog (why:'prod', delta 0).
// עלות וסיטונאי – גם עובד עם ord (החלטות 00:12, 00:13). cto (רק קרטונים סגורים) – 12.11.2026, תוספתי.
// 26.11.2026: קטגוריה חובה במוצר (חדש וגם בעריכה); תת קטגוריה – רשות, ורק מתוך הקטגוריה שנבחרה.
// cat = קטגוריה ראשית קיימת. sub (אם יש) = תת קטגוריה קיימת שהקטגוריה הראשית שלה היא cat.
async function catChk(db, cat, sub) {
  const [c, u] = await Promise.all([db.doc('cat/' + cat).get(), sub ? db.doc('cat/' + sub).get() : null]);
  if (!c.exists) throw new HttpsError('not-found', 'הקטגוריה לא נמצאה', { reason: 'no-cat' });
  if (c.get('parent')) throw bad('bad-cat', 'בחרו קטגוריה ראשית (תת קטגוריה נבחרת בשדה הנפרד)');
  if (sub && (!u.exists || u.get('parent') !== cat)) throw bad('bad-cat', 'תת הקטגוריה לא שייכת לקטגוריה שנבחרה');
}
const NO_CAT = 'קטגוריה – חובה. בחרו קטגוריה למוצר';
async function saveProduct(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'name', 'price', 'barcode', 'on', 'cost', 'br', 'qty', 'reqId', 'cat', 'sub', 'bp', 'wp', 'pk', 'ct', 'cto', 'home', 'note', 'sku', 'sup', 'alts', 'cols', 'sep']);
  const c = prodClean(w, input);
  const db = T.tdb();
  const now = Date.now();
  if (input.sub != null && input.sub !== '' && input.cat === undefined) throw bad('bad-cat', 'תת קטגוריה בלי קטגוריה');
  if (input.cat !== undefined) {
    if (input.cat === null || input.cat === '') throw bad('bad-cat', NO_CAT);
    await catChk(db, c.ext.cat, input.sub == null || input.sub === '' ? '' : c.ext.sub);
  } else if (input.id == null) throw bad('bad-cat', NO_CAT);
  if (input.id != null) {
    const id = idOf(input.id, 'מוצר');
    const ref = db.doc('prod/' + id);
    const cp0 = await cpPre(db, [id]); // 14.11.2026: התראה למנהל אם המחירון השתנה ויש מחיר קבוע ללקוח
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
      if (c.cost != null) { const cs = await tx.get(db.doc(`prod/${id}/p/cost`)); c.oc = cs.exists && typeof cs.get('cost') === 'number' ? cs.get('cost') : null; } // להיסטוריית העלות
      prodPut(tx, db, w, id, s.data() || {}, c, now);
    });
    await SM.closeSafe(db, [id], null, 'prod'); // G1: עריכת מוצר – התראת מלאי חסר שכבר לא בתוקף נסגרת
    await cpAlert(db, w, cp0);
    ixDrop(w);
    return { ok: true, id };
  }
  const reqId = reqIdOf(input);
  const br = input.qty ? brOf(w, input.br) : (hasBranches(w) ? (input.br ? brOf(w, input.br) : null) : NB);
  const qty = input.qty == null ? 0 : qtyOf(input.qty, true);
  const id = 'p' + reqId;
  const ref = db.doc('prod/' + id);
  let dup = false;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (s.exists) { dup = true; return; }
    const q = {};
    if (br && qty) q[br] = qty;
    prodPut(tx, db, w, id, null, c, now, br && qty ? { q, lin: now } : { q }); // lin = תאריך הגעה אחרון (מיון 'הגיע לאחרונה' בהזמנה)
    if (br && qty) tx.set(stockRef(db), { prod: id, name: c.name, br, delta: qty, why: 'in', by: w.uid, at: now });
  });
  ixDrop(w);
  return { ok: true, id, dup };
}

// stockIn({ br, lines:[{pid, qty, nm?}], reqId }) – הכנסת מלאי (הוספת כמות), כמה שורות בבת אחת. מנהל או עובד עם ord בסניף שלו.
// nm (14.11.2026, תשובה 46) = שם חדש למוצר: הופך לשם הראשי, והשם הקודם נשמר בכינויים (al).
async function stockIn(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['br', 'lines', 'reqId']);
  const reqId = reqIdOf(input);
  const br = brOf(w, input.br);
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > MAX_ITEMS) throw bad('bad-lines', `שורות: 1 עד ${MAX_ITEMS}`);
  const sum = new Map(), nms = new Map();
  for (const l of input.lines) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', 'שורה לא תקינה');
    onlyKeys(l, ['pid', 'qty', 'nm'], 'שורה');
    const pid = idOf(l.pid, 'מוצר');
    sum.set(pid, r3((sum.get(pid) || 0) + qtyOf(l.qty)));
    if (l.nm != null && l.nm !== '') nms.set(pid, txt(l.nm, 60, 'bad-name', 'שם המוצר', true));
  }
  const db = T.tdb();
  const mark = db.doc('ordcfg/req_' + reqId);
  const now = Date.now();
  const out = {};
  let dup = false;
  await db.runTransaction(async (tx) => {
    const m = await tx.get(mark);
    if (m.exists) { dup = true; return; }
    const refs = [...sum.keys()].map((pid) => db.doc('prod/' + pid));
    const snaps = await tx.getAll(...refs);
    snaps.forEach((s) => { if (!s.exists) throw new HttpsError('not-found', 'מוצר לא נמצא', { reason: 'no-prod' }); });
    snaps.forEach((s) => {
      const d = sum.get(s.id);
      const nq = r3(qOf(s.data(), br) + d);
      const o = s.data() || {}, nm = nms.get(s.id), ren = !!nm && nm !== o.name;
      const back = o.on === false ? ['on', true] : []; // 22.12.2026: מוצר מוסתר ("מלאי לא פעיל") שנכנס לו מלאי – חוזר להיות פעיל
      if (ren) tx.update(s.ref, new FieldPath('q', br), nq, 'upd', now, 'lin', now, 'name', nm, 'al', alJoin(o.al, [o.name], nm), 'nc', FV().delete(), ...back); // nc = "לא נספר" (ייבוא מכספית) – יורד בהכנסת מלאי
      else tx.update(s.ref, new FieldPath('q', br), nq, 'upd', now, 'lin', now, 'nc', FV().delete(), ...back); // lin = תאריך הגעה אחרון
      if (ren) tx.set(stockRef(db), { prod: s.id, name: nm, br: NB, delta: 0, why: 'prod', note: `שם: ${String(o.name || '').slice(0, 60)} → ${nm}`, by: w.uid, at: now });
      tx.set(stockRef(db), { prod: s.id, name: ren ? nm : (s.get('name') || ''), br, delta: d, why: 'in', by: w.uid, at: now });
      out[s.id] = nq;
    });
    tx.set(mark, { t: now, by: w.uid, k: 'stockIn' });
  });
  if (!dup) await SM.closeSafe(db, [...sum.keys()], br, 'in'); // G1: המלאי עלה – סגירת התראת מלאי חסר (אחרי השמירה, לא זורק)
  if (nms.size) ixDrop(w);
  return { ok: true, dup, q: out };
}

// stockSet({ pid, br, qty, reqId }) – הכמות שנספרה. מנהל או עובד עם ord בסניף שלו (23.12.2026, החלטת בעל העסק: עובד מזין מלאי לבד, עם רישום ב-stockLog). כמות שלילית – מנהל בלבד.
async function stockSet(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['pid', 'br', 'qty', 'reqId']);
  const reqId = reqIdOf(input);
  const pid = idOf(input.pid, 'מוצר');
  const br = brOf(w, input.br);
  const qty = qtyOf(input.qty, true, true);
  if (qty < 0) mgr(w);
  const db = T.tdb();
  const ref = db.doc('prod/' + pid);
  const mark = db.doc('ordcfg/req_' + reqId);
  const now = Date.now();
  let res = null;
  await db.runTransaction(async (tx) => {
    const [m, s] = await tx.getAll(mark, ref);
    if (m.exists) { res = { ok: true, dup: true }; return; }
    if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
    const old = qOf(s.data(), br);
    const delta = r3(qty - old);
    tx.update(ref, new FieldPath('q', br), qty, 'upd', now, 'nc', FV().delete());
    if (delta !== 0) tx.set(stockRef(db), { prod: pid, name: s.get('name') || '', br, delta, why: qty === 0 ? 'zero' : 'set', by: w.uid, at: now });
    tx.set(mark, { t: now, by: w.uid, k: 'stockSet' });
    res = { ok: true, dup: false, q: qty, delta };
  });
  if (res && !res.dup && res.delta > 0) await SM.closeSafe(db, [pid], br, 'set'); // G1
  return res;
}

// 11.11.2026: מחיקת כל המלאי (מנהל) – מוצרים וכמויות, כולל עלות ומחיר סיטונאי (prod/{id}/p/*).
// לפני כל מחיקה נשמר גיבוי מלא: stockBak/{id} { at, by, byName, n, st:'partial'|'done'|'restored' } + stockBak/{id}/items/{pid} { d, p }.
// המחיקה מתחילה רק אחרי שהגיבוי נכתב כולו (st:'done'). רק השרת קורא/כותב stockBak (חוקים: ברירת מחדל – חסום).
// לא נמחקים: קטגוריות, הזמנות, היסטוריית תנועות (stockLog/xfer) והגדרות. שחזור: restoreStock – מהגיבוי האחרון, מוצר שקיים כבר לא נדרס.
// אותו מנגנון (wipeAll/restoreAll) משמש גם למחיקת כל הלקוחות (customers.js: cust → custBak, כולל p/card* המוצפנים כמו שהם).
const WIPE_WORD = 'מחק';
const CHUNK = 400;
// groups = מערך של קבוצות פעולות; קבוצה (מסמך + תת־אוסף p שלו) תמיד באותו batch – כשל באמצע לא מפריד ביניהם
async function inChunks(db, groups) {
  let b = db.batch(), k = 0;
  for (const g of groups) {
    if (k && k + g.length > CHUNK) { await b.commit(); b = db.batch(); k = 0; }
    g.forEach((f) => f(b)); k += g.length;
  }
  if (k) await b.commit();
}
const BAK_OK = ['done', 'wiped'];
// גיבוי אחרון שאפשר לשחזר ממנו (מדלגים על גיבוי חלקי – partial – שנכתב בזמן תקלה, לפני שנמחק משהו)
async function lastBak(db, bak) {
  const q = await db.collection(bak).orderBy('at', 'desc').limit(20).get();
  return q.docs.find((d) => d.get('st') !== 'partial') || null;
}
// כללי: מחיקת כל המסמכים באוסף coll (כולל תת־אוסף p) אחרי גיבוי מלא ל-bak. mark = מסמך כפילות הבקשה (reqId)
// st: partial (נכתב) → done (הגיבוי שלם, מוחקים) → wiped (המחיקה הסתיימה) → restored.
// מחיקה שנעצרה באמצע (הגיבוי האחרון done): ניסיון חוזר ממשיך את אותו גיבוי – לא נוצר גיבוי חדש של מה שנשאר בלבד.
async function wipeAll(db, w, input, coll, bak, mark, label) {
  if (input.confirm !== WIPE_WORD) throw bad('bad-confirm', `כדי למחוק את כל ${label} יש להקליד "${WIPE_WORD}"`);
  const m = await mark.get();
  if (m.exists) return { ok: true, dup: true, n: m.get('n') || 0 };
  const now = Date.now();
  const all = await db.collection(coll).get();
  const last = await lastBak(db, bak);
  const resume = !!last && last.get('st') === 'done';
  if (all.empty) {
    if (resume) await last.ref.update({ st: 'wiped', wAt: now });
    await mark.set({ t: now, by: w.uid, k: 'wipe:' + coll, n: 0 }); return { ok: true, dup: false, n: 0 };
  }
  const subs = [];
  for (let i = 0; i < all.docs.length; i += 50) subs.push(...await Promise.all(all.docs.slice(i, i + 50).map((d) => d.ref.collection('p').get())));
  const bref = resume ? last.ref : db.collection(bak).doc();
  let have = new Set();
  if (resume) have = new Set((await bref.collection('items').select().get()).docs.map((x) => x.id));
  else await bref.set({ at: now, by: w.uid, byName: w.name || '', n: all.size, st: 'partial' });
  const add = [];
  all.docs.forEach((d, i) => {
    if (have.has(d.id)) return; // כבר בגיבוי (ניסיון קודם) – לא דורסים את העותק המקורי
    const p = {}; subs[i].docs.forEach((x) => { p[x.id] = x.data(); });
    add.push([(b) => b.set(bref.collection('items').doc(d.id), { d: d.data(), p })]);
  });
  await inChunks(db, add);
  if (resume) { if (add.length) await bref.update({ n: have.size + add.length }); } else await bref.update({ st: 'done' }); // מכאן הגיבוי שלם – רק עכשיו מוחקים
  await inChunks(db, all.docs.map((d, i) => subs[i].docs.map((x) => (b) => b.delete(x.ref)).concat([(b) => b.delete(d.ref)])));
  await bref.update({ st: 'wiped', wAt: Date.now() }); // wAt – site-cat: ריצה מלאה אחרי מחיקה (סבב 2, החלטה 14)
  await mark.set({ t: now, by: w.uid, k: 'wipe:' + coll, n: all.size, bak: bref.id });
  logger.info('wipe ' + coll, { biz: w.bizId || '', n: all.size, bak: bref.id, resume });
  return { ok: true, dup: false, n: all.size };
}
// כללי: שחזור מהגיבוי האחרון שלם (done/wiped). מסמך שקיים כבר לא נדרס. מסמך ו-p שלו נכתבים יחד, כך שניסיון חוזר אחרי תקלה בטוח
async function restoreAll(db, w, coll, bak, mark) {
  const m = await mark.get();
  if (m.exists) return { ok: true, dup: true, n: m.get('n') || 0, skip: m.get('skip') || 0 };
  const b0 = await lastBak(db, bak);
  if (!b0) throw pre('no-bak', 'אין גיבוי לשחזור');
  if (b0.get('st') === 'restored') throw pre('bak-used', 'הגיבוי האחרון כבר שוחזר');
  if (!BAK_OK.includes(b0.get('st'))) throw pre('bak-partial', 'הגיבוי האחרון לא שלם – אי אפשר לשחזר ממנו');
  const items = await b0.ref.collection('items').get();
  const refs = items.docs.map((x) => db.collection(coll).doc(x.id));
  const ex = [];
  for (let i = 0; i < refs.length; i += 100) ex.push(...await db.getAll(...refs.slice(i, i + 100)));
  const groups = []; let n = 0, skip = 0;
  items.docs.forEach((x, i) => {
    if (ex[i].exists) { skip++; return; }
    n++;
    const it = x.data() || {};
    groups.push([(b) => b.set(refs[i], it.d || {})].concat(Object.entries(it.p && typeof it.p === 'object' ? it.p : {}).map(([k, v]) => (b) => b.set(refs[i].collection('p').doc(k), v || {}))));
  });
  await inChunks(db, groups);
  const now = Date.now();
  await b0.ref.update({ st: 'restored', rAt: now, rBy: w.uid });
  await mark.set({ t: now, by: w.uid, k: 'restore:' + coll, n, skip, bak: b0.id });
  return { ok: true, dup: false, n, skip };
}
// 17.11.2026 (סנכרון כספית A1): גיבוי מלא בלי מחיקה, באותו מבנה של wipeAll (bak/{id} + items/{pid} { d, p }). st: partial → snap.
// נשמר באוסף נפרד (caspit.js: cxBak) – לא נכנס לרשימת הגיבויים של מחיקת מלאי/שחזור (stockBak). לעיון ולשחזור ידני של מוצרים.
async function snapAll(db, w, coll, bak, note) {
  const all = await db.collection(coll).get();
  const now = Date.now();
  const bref = db.collection(bak).doc();
  await bref.set({ at: now, by: w.uid, byName: w.name || '', n: all.size, st: 'partial', note: String(note || '').slice(0, 60) });
  const subs = [];
  for (let i = 0; i < all.docs.length; i += 50) subs.push(...await Promise.all(all.docs.slice(i, i + 50).map((d) => d.ref.collection('p').get())));
  await inChunks(db, all.docs.map((d, i) => { const p = {}; subs[i].docs.forEach((x) => { p[x.id] = x.data(); }); return [(b) => b.set(bref.collection('items').doc(d.id), { d: d.data(), p })]; }));
  await bref.update({ st: 'snap' });
  return { id: bref.id, n: all.size };
}
async function wipeStock(request) {
  const w = await who(request);
  mgr(w);
  const input = inputObject(request);
  onlyKeys(input, ['reqId', 'confirm']);
  const reqId = reqIdOf(input);
  const db = T.tdb();
  return wipeAll(db, w, input, 'prod', 'stockBak', db.doc('ordcfg/req_' + reqId), 'המלאי');
}
async function restoreStock(request) {
  const w = await who(request);
  mgr(w);
  const input = inputObject(request);
  onlyKeys(input, ['reqId']);
  const reqId = reqIdOf(input);
  const db = T.tdb();
  return restoreAll(db, w, 'prod', 'stockBak', db.doc('ordcfg/req_' + reqId));
}

// =====================================================================================
// הזמנות
// =====================================================================================
// 00:19: שם פרטי/משפחה ורחוב/עיר/קומה/דירה בנפרד. name ו-addr נשמרים גם כרשור – תצוגה וחיפוש זהים לרשומות ישנות (שם/כתובת בשדה אחד).
const CPARTS = [['fn', 30, 'שם פרטי'], ['ln', 30, 'שם משפחה'], ['st', 80, 'רחוב ומספר'], ['city', 40, 'עיר'], ['fl', 10, 'קומה'], ['apt', 10, 'דירה']];
const CPART_KEYS = CPARTS.map((x) => x[0]);
const NAME_MAX = 60, ADDR_MAX = 150;
const cap = (v, n) => v.slice(0, n).trim(); // אותה ספירה כמו txt (length)
function custParts(c, o) {
  for (const [k, max, label] of CPARTS) if (c[k] != null && c[k] !== '') o[k] = txt(c[k], max, 'bad-' + k, label);
  // הרשור לא עובר את מגבלות השדה המלא (שם 60, כתובת 150): 30+1+30 / 80+40+10+10+מפרידים עלולים לחרוג – נחתך בגבול תו
  if (o.fn || o.ln) o.name = cap([o.fn, o.ln].filter(Boolean).join(' '), NAME_MAX);
  if (o.st || o.city || o.fl || o.apt) o.addr = cap([o.st, o.city, o.fl && 'קומה ' + o.fl, o.apt && 'דירה ' + o.apt].filter(Boolean).join(', '), ADDR_MAX);
  return o;
}
function cleanCust(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw bad('bad-cust', 'פרטי לקוח חסרים');
  onlyKeys(c, ['name', 'phone', 'tz', 'addr', 'mail', 'phs', 'ship'].concat(CPART_KEYS), 'פרטי לקוח');
  const o = custParts(c, {});
  if (!o.name) o.name = txt(c.name, 60, 'bad-name', 'שם הלקוח', true);
  o.phone = phone(c.phone);
  if (c.tz != null && c.tz !== '') {
    const tz = String(c.tz).replace(/\D/g, '');
    if (!/^\d{5,9}$/.test(tz)) throw bad('bad-tz', 'ת.ז: 5 עד 9 ספרות');
    o.tz = tz.padStart(9, '0');
  }
  if (!o.addr && c.addr != null && c.addr !== '') o.addr = txt(c.addr, 150, 'bad-addr', 'כתובת');
  if (c.mail != null && c.mail !== '') {
    const m = String(c.mail).trim().toLowerCase();
    if (m.length > 254 || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(m)) throw bad('bad-email', 'כתובת המייל לא תקינה');
    if (cardLike(m)) throw bad('card-like', 'מייל: אסור מספר כרטיס (13–19 ספרות).'); // 2026-11-10: מייל עם מספר טלפון מותר
    o.mail = m;
  }
  // 2026-11-10 (טלפון נוסף): phs = עד 3 טלפונים נוספים (בלי הראשי ובלי כפילות)
  const ph = phsOf(c.phs, o.phone);
  if (ph.length) o.phs = ph;
  // כתובת משלוח נפרדת להזמנה בלבד (לא משנה את כתובת הלקוח): { st, city, fl?, apt? } → גם addr כרשור
  if (c.ship != null && c.ship !== '') {
    if (typeof c.ship !== 'object' || Array.isArray(c.ship)) throw bad('bad-ship', 'כתובת משלוח לא תקינה');
    onlyKeys(c.ship, ['st', 'city', 'fl', 'apt'], 'כתובת משלוח');
    const sp = {};
    for (const [k, max, label] of CPARTS.slice(2)) if (c.ship[k] != null && c.ship[k] !== '') sp[k] = txt(c.ship[k], max, 'bad-ship', 'משלוח – ' + label);
    if (!sp.st) throw bad('bad-ship', 'כתובת משלוח: רחוב ומספר – חובה');
    sp.addr = cap([sp.st, sp.city, sp.fl && 'קומה ' + sp.fl, sp.apt && 'דירה ' + sp.apt].filter(Boolean).join(', '), ADDR_MAX);
    o.ship = sp;
  }
  return o;
}
const MAX_PHS = 3;
function phsOf(v, main) {
  if (v == null || v === '') return [];
  if (!Array.isArray(v) || v.length > MAX_PHS) throw bad('bad-phs', `טלפונים נוספים: עד ${MAX_PHS}`);
  const out = [];
  for (const x of v) { const p = phone(x); if (p !== main && !out.includes(p)) out.push(p); }
  return out;
}
// =====================================================================================
// ניוד קווים (fb/ord-lines; החלטות 00:59, 01:45, 07:35, 07:38) – רק כשמנהל־העל הפעיל את cellular בעסק. כבוי = השרת דוחה כל שדה ניוד.
//   ord/{id}.cell   { lines:[{phone, same?, tz?, sameTz?, plan?, carrier?, nw?}], n (כמות קווים – אוטומטי), ad?, bank?:{bank,br,acct}, ctz?, ack?, prof? }
//   12.12.2026: nw = קו חדש בלי ניוד (טלפון – רשות; לא נרשם ב-lineLog/ports ב"שולם"). prof = רווח משוער מהקווים (₪, רשות, מה שהעובד הזין)
//   lineplan/{id}   { name, carrier, days (טווח התראה, ברירת מחדל 60), on, upd, details?, monthly?, ship?:{amt,pay}, sim?:{amt,pay}, promo? } – saveLinePlan
//                   promo = { disc?, gifts?:[{pid,price}], qty?:{n,amt,scope?}, from?, to? } – מבצע של החבילה (פישוט 9.11 22:35)
//                   promos = [promo, ...] (עד 5) – כמה מבצעים לחבילה (23:52). promo הישן נקרא כרשימה עם פריט אחד (LD.promosOf); שמירה חדשה כותבת promos ומוחקת promo.
//   קו בהזמנה: pr = אינדקס המבצע שהעובד בחר (‎-1 = בלי מבצע; חסר = הראשון הפעיל), gift = המתנה שנבחרה לקו
//   ordcfg/cell     { carriers:[שם], ads:[שם] }                                    – רשימות המנהל (setCellCfg)
//   בהזמנה: cell.man = "סה"כ הנחה" שהעובד הזין (₪, גם 0/גם מעל המוצע). cell.calc = { store, sug, disc } (השרת; lib/line-discount.js).
//   total = פריטים + משלוח/סים "לחנות" − הנחה, לא מתחת ל-0. חל רק כשלפחות קו אחד עם חבילה חדשה (monthly/ship/sim/details/promo).
//   מתנות – שורות מוצר רגילות (במחיר 0 או מחיר מבצע), יורדות מהמלאי והעלות לפי המוצר. הזמנה/חבילה ישנה – total = סכום הפריטים כמו קודם.
//   lineLog/{id}    { phone, tz?, plan?, carrier?, br, ord, at, by }               – נכתב ב"שולם"; גם ports בלקוח (היסטוריה)
// בנק/ת"ז בעל כרטיס (07:38): לא מוצפנים, הרשאות כמו שאר ההזמנה (ord + סניף), ספרות בלבד.
// =====================================================================================
const DEF_DAYS = 60, MAX_LINES = 20, MAX_LIST = 30;
const cellOn = (w) => !!(w && w.biz && w.biz.features && w.biz.features.cellular === true);
function needCell(w) { if (!cellOn(w)) throw deny('feature-off', 'ניוד קווים – התוספת "סלולר" כבויה בעסק הזה'); }
function tzOk(raw, label) {
  const t = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (!/^\d{5,9}$/.test(t)) throw bad('bad-tz', (label || 'ת.ז') + ': 5 עד 9 ספרות');
  const z = t.padStart(9, '0');
  let s = 0;
  for (let i = 0; i < 9; i++) { let d = +z[i] * ((i % 2) + 1); if (d > 9) d -= 9; s += d; }
  if (s % 10 !== 0 || z === '000000000') throw bad('bad-tz', (label || 'ת.ז') + ' לא תקינה');
  return z;
}
const digs = (v, re, reason, msg) => { const s = String(v == null ? '' : v).trim(); if (typeof v !== 'string' && typeof v !== 'number') throw bad(reason, msg); if (!re.test(s)) throw bad(reason, msg); return s; };
async function cellCfg(tx, db) {
  const s = tx ? await tx.get(db.doc('ordcfg/cell')) : await db.doc('ordcfg/cell').get();
  const g = (k) => (s.exists && Array.isArray(s.get(k)) ? s.get(k).filter((x) => typeof x === 'string') : []);
  return { carriers: g('carriers'), ads: g('ads') };
}
const D_RE = /^\d{4}-\d{2}-\d{2}$/;
// fee {amt, pay:'store'|'carrier'} של חבילה (משלוח/סים)
function feeOf(f, label) {
  if (f == null || f === '') return null;
  if (!f || typeof f !== 'object' || Array.isArray(f)) throw bad('bad-fee', label + ' לא תקין');
  onlyKeys(f, ['amt', 'pay'], label);
  if (f.pay !== 'store' && f.pay !== 'carrier') throw bad('bad-fee', label + ': לחנות או לחברה');
  return { amt: money(f.amt, label), pay: f.pay };
}
// מבצע של חבילה: { disc?, gifts?:[{pid, price}] (עד 10), qty?:{n 2–20, amt, scope}, from?, to? }. ריק = בלי מבצע (null)
function promoOf(p) {
  if (p == null || p === '') return null;
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw bad('bad-promo', 'מבצע לא תקין');
  onlyKeys(p, ['disc', 'gifts', 'qty', 'from', 'to'], 'מבצע');
  const o = {};
  if (p.disc != null && p.disc !== '') { const v = money(p.disc, 'הנחה בקנייה'); if (v > 0) o.disc = v; }
  if (p.gifts != null) {
    if (!Array.isArray(p.gifts) || p.gifts.length > 10) throw bad('bad-promo', 'מתנות: עד 10');
    const seen = new Set();
    const gs = p.gifts.map((g) => {
      if (!g || typeof g !== 'object' || Array.isArray(g)) throw bad('bad-promo', 'מתנה לא תקינה');
      onlyKeys(g, ['pid', 'price'], 'מתנה');
      const pid = idOf(g.pid, 'מוצר מתנה');
      if (seen.has(pid)) throw bad('bad-promo', 'אותה מתנה פעמיים');
      seen.add(pid);
      return { pid, price: g.price == null || g.price === '' ? 0 : money(g.price, 'מחיר המתנה') };
    });
    if (gs.length) o.gifts = gs;
  }
  if (p.qty != null && p.qty !== '') {
    const q = p.qty;
    if (!q || typeof q !== 'object' || Array.isArray(q)) throw bad('bad-promo', 'מבצע כמות לא תקין');
    onlyKeys(q, ['n', 'amt', 'scope'], 'מבצע כמות');
    if (!Number.isInteger(q.n) || q.n < 2 || q.n > MAX_LINES) throw bad('bad-promo', `מבצע כמות: 2 עד ${MAX_LINES} קווים`);
    if (q.scope != null && !['plan', 'carrier', 'all'].includes(q.scope)) throw bad('bad-promo', 'מבצע כמות: אילו קווים נספרים'); // מ-23:52 נספרים רק קווים שבחרו במבצע; scope נשמר לתאימות
    const amt = money(q.amt, 'הנחת מבצע הכמות');
    if (!(amt > 0)) throw bad('bad-promo', 'מבצע כמות: חסרה הנחה');
    o.qty = { n: q.n, amt }; if (q.scope != null) o.qty.scope = q.scope;
  }
  for (const k of ['from', 'to']) if (p[k] != null && p[k] !== '') { if (typeof p[k] !== 'string' || !D_RE.test(p[k])) throw bad('bad-promo', 'תאריך לא תקין'); o[k] = p[k]; }
  if (o.from && o.to && o.from > o.to) throw bad('bad-promo', 'מבצע: תאריך התחלה אחרי הסיום');
  if (!o.disc && !o.gifts && !o.qty) return null; // רק תאריכים – אין מבצע
  return o;
}
function cleanCell(c, cust, cfg, plans) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw bad('bad-cell', 'פרטי ניוד לא תקינים');
  onlyKeys(c, ['lines', 'ad', 'bank', 'ctz', 'ack', 'man', 'prof'], 'פרטי ניוד');
  const o = { lines: [] };
  const L = c.lines == null ? [] : c.lines;
  if (!Array.isArray(L) || L.length > MAX_LINES) throw bad('bad-lines', `קווים לניוד: עד ${MAX_LINES}`);
  const seen = new Set();
  for (const l of L) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', 'קו לא תקין');
    onlyKeys(l, ['phone', 'same', 'tz', 'sameTz', 'plan', 'carrier', 'pr', 'gift', 'nw'], 'קו לניוד');
    const r = {};
    if (l.nw != null && l.nw !== true) throw bad('bad-lines', 'קו חדש: true בלבד');
    if (l.nw === true) { if (l.same === true) throw bad('bad-lines', 'קו חדש – בלי "הטלפון של הלקוח"'); r.nw = true; if (l.phone != null && l.phone !== '') r.phone = phone(l.phone); } // קו חדש: המספר עוד לא ידוע (רשות)
    else if (l.same === true) { if (!cust.phone) throw bad('bad-lines', 'אין טלפון ללקוח'); r.phone = cust.phone; r.same = true; } else r.phone = phone(l.phone);
    if (l.sameTz === true) { if (!cust.tz) throw bad('bad-lines', 'אין ת.ז ללקוח'); r.tz = cust.tz; r.sameTz = true; } else if (l.tz != null && l.tz !== '') r.tz = tzOk(l.tz, 'ת.ז לניוד');
    if (l.plan != null && l.plan !== '') {
      const id = idOf(l.plan, 'תוכנית');
      const p = plans.get(id);
      if (!p || p.on === false) throw bad('bad-plan', 'תוכנית הניוד לא קיימת או כבויה');
      r.plan = id;
    }
    // המבצע שנבחר לקו (23:52): אינדקס ברשימת המבצעים של החבילה, או ‎-1 = בלי מבצע
    if (l.pr != null) {
      const n = r.plan ? LD.promosOf(plans.get(r.plan)).length : 0;
      if (!Number.isInteger(l.pr) || l.pr < -1 || l.pr >= n) throw bad('bad-promo', 'המבצע שנבחר לא קיים בחבילה');
      r.pr = l.pr;
    }
    // מתנה שנבחרה לקו (החלטה 23:50): חייבת להיות ברשימת המתנות של המבצע שחל על הקו. ההפרש מחושב ב-lib/line-discount.js
    if (l.gift != null && l.gift !== '') {
      const g = idOf(l.gift, 'מתנה');
      const pk = r.plan ? LD.pick(plans.get(r.plan), r.pr, LD.ilDay()) : null;
      const pr = pk && pk.pr;
      if (!pr || !Array.isArray(pr.gifts) || !pr.gifts.some((x) => x && x.pid === g)) throw bad('bad-gift', 'המתנה לא שייכת למבצע של החבילה');
      r.gift = g;
    }
    if (l.carrier != null && l.carrier !== '') {
      if (typeof l.carrier !== 'string' || !cfg.carriers.includes(l.carrier)) throw bad('bad-carrier', 'חברת ניוד: בחרו מהרשימה');
      r.carrier = l.carrier;
    }
    if (r.phone) { if (seen.has(r.phone)) throw bad('bad-lines', 'אותו טלפון פעמיים'); seen.add(r.phone); }
    o.lines.push(r);
  }
  o.n = o.lines.length; // כמות קווים – אוטומטי (07:35)
  if (c.ad != null && c.ad !== '') {
    if (typeof c.ad !== 'string' || !cfg.ads.includes(c.ad)) throw bad('bad-ad', 'מאיזה פרסום הגיעו: בחרו מהרשימה');
    o.ad = c.ad;
  }
  if (c.bank != null && c.bank !== '') {
    const b = c.bank;
    if (!b || typeof b !== 'object' || Array.isArray(b)) throw bad('bad-bank', 'פרטי בנק לא תקינים');
    onlyKeys(b, ['bank', 'br', 'acct'], 'פרטי בנק');
    o.bank = {
      bank: digs(b.bank, /^\d{2,3}$/, 'bad-bank', 'מספר בנק: 2–3 ספרות'),
      br: digs(b.br, /^\d{3,4}$/, 'bad-bank', 'מספר סניף: 3–4 ספרות'),
      acct: digs(b.acct, /^\d{4,12}$/, 'bad-bank', 'מספר חשבון: 4–12 ספרות'),
    };
  }
  if (c.ctz != null && c.ctz !== '') o.ctz = tzOk(c.ctz, 'ת.ז בעל הכרטיס');
  if (c.ack != null) { if (typeof c.ack !== 'boolean') throw bad('bad-cell', 'אישור לא תקין'); if (c.ack) o.ack = true; }
  if (c.man != null && c.man !== '') o.man = money(c.man, 'סה"כ הנחה');
  if (c.prof != null && c.prof !== '') o.prof = money(c.prof, 'רווח משוער מהקווים'); // 12.12.2026: רשות, לידיעה בלבד – לא משנה סכום // מה שהעובד הזין (גם 0, גם מעל המוצע)
  return o;
}
const PKG_KEYS = ['monthly', 'ship', 'sim', 'details', 'promo', 'promos'];
// סכום ההזמנה עם ניוד. בלי קו עם חבילה חדשה (או בלי cell) – סכום הפריטים בלבד, בלי calc (תאימות להזמנות ישנות).
function cellTotal(items, cell, plans) {
  const base = totalOf(items);
  const L = cell && Array.isArray(cell.lines) ? cell.lines : [];
  const pkg = L.some((l) => { const p = l.plan && plans.get(l.plan); return p && PKG_KEYS.some((k) => p[k] != null); });
  if (!pkg) { if (cell && cell.man != null) throw bad('bad-disc', 'הנחת ניוד – רק לקווים עם חבילה'); return { total: base, calc: null }; }
  const man = typeof cell.man === 'number' ? cell.man : null;
  const r = LD.calcCell(L, plans, man, { itemsAg: Math.round(base * 100), today: LD.ilDay(), items });
  return { total: r.net, calc: Object.assign({ store: r.store, sug: r.sug, disc: r.disc }, r.gift ? { gift: r.gift } : {}), hint: r.hint };
}
async function loadPlans(tx, db, cell) {
  const ids = [...new Set(((cell && Array.isArray(cell.lines)) ? cell.lines : []).map((l) => l && l.plan).filter((x) => typeof x === 'string' && ID_RE.test(x)))];
  const m = new Map();
  if (ids.length) { const ss = await tx.getAll(...ids.map((i) => db.doc('lineplan/' + i))); ss.forEach((s) => { if (s.exists) m.set(s.id, s.data()); }); }
  return m;
}
// מחזיר { cell, cfg, plans } (cell: undefined = לא נשלח; null = מחיקה). old = cell השמור (לחישוב מחדש כשמשנים רק פריטים)
async function prepCell(tx, db, w, input, cust, old) {
  if (input.cell === undefined) {
    if (!old || !cellOn(w)) return { cell: undefined };
    const [cfg, plans] = await Promise.all([cellCfg(tx, db), loadPlans(tx, db, old)]);
    return { cell: undefined, cfg, plans };
  }
  needCell(w);
  if (input.cell === null) return { cell: null };
  const [cfg, plans] = await Promise.all([cellCfg(tx, db), loadPlans(tx, db, input.cell)]);
  return { cell: cleanCell(input.cell, cust, cfg, plans), cfg, plans };
}

// שורות מהלקוח: { pid?, n?, qty, price, from?, c?, lb? }. c/lb – רק בשורה ידנית (00:18): עלות וסניף השורה (ברירת מחדל = סניף ההזמנה), לא משנה מלאי.
// השם של שורת מוצר נלקח מהמוצר; המחיר – מה שנשלח (העובד רשאי לשנות, תשובה 4).
// neg (8.12.2026, א6) – רק updateOrder של הזמנה מהאתר (src 'site'): שורה ידנית במחיר שלילי (הנחה/קופון/זיכוי מהאתר) מותרת, ועד SITE_MAX_ITEMS שורות. אחרת – כמו קודם
function rawItems(items, neg) {
  const mx = neg === true ? SITE_MAX_ITEMS : MAX_ITEMS;
  if (!Array.isArray(items) || !items.length || items.length > mx) throw bad('bad-items', `פריטים: 1 עד ${mx}`);
  return items.map((it) => {
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw bad('bad-items', 'פריט לא תקין');
    onlyKeys(it, ['pid', 'n', 'qty', 'price', 'from', 'c', 'lb', 'sup', 'dk', 'lp', 'dp', 'nc'], 'פריט');
    const o = { qty: qtyOf(it.qty) };
    // 21.12.2026: nc = "ללא קרטון" בשורה של לקוח סיטונאי (מחיר חנות). אצל לקוח אחר / מוצר בלי כמות בקרטון – יורד (resolveItems, cartons)
    if (it.nc != null) { if (typeof it.nc !== 'boolean') throw bad('bad-items', 'ללא קרטון: כן/לא'); if (it.pid != null && it.pid !== '') o.nc = it.nc; }
    if (it.pid != null && it.pid !== '') o.pid = idOf(it.pid, 'מוצר');
    else o.n = txt(it.n, 80, 'bad-items', 'שם הפריט', true);
    // מחיר: מה שהעובד שלח (רשאי לשנות, תשובה 4). בשורת מוצר בלי מחיר – השרת לוקח את מחיר הסניף (bp[br] ?? price)
    if (neg === true && !o.pid && typeof it.price === 'number' && Number.isFinite(it.price) && it.price < 0 && it.price >= -1000000) o.price = Math.round(it.price * 100) / 100;
    else if (it.price != null || !o.pid) o.price = money(it.price, 'מחיר');
    if (it.from != null && it.from !== '') {
      if (typeof it.from !== 'string' || !BR_RE.test(it.from)) throw bad('bad-from', 'סניף מקור לא תקין');
      o.from = it.from;
    }
    if ((it.c != null && it.c !== '') || (it.lb != null && it.lb !== '')) {
      if (o.pid) throw bad('bad-items', 'עלות/סניף לשורה – רק בשורה ידנית');
      if (it.c != null && it.c !== '') o.c = money(it.c, 'עלות');
      if (it.lb != null && it.lb !== '') { if (typeof it.lb !== 'string' || !BR_RE.test(it.lb)) throw bad('bad-br', 'סניף השורה לא תקין'); o.lb = it.lb; }
    }
    // 16.12.2026 (שלב ב'): sup = ספק של שורה ידנית (מוצר שלא במלאי), עד 60 תווים
    if (it.sup != null && it.sup !== '') { if (o.pid) throw bad('bad-items', 'ספק לשורה – רק בשורה ידנית'); o.sup = txt(it.sup, 60, 'bad-items', 'ספק'); }
    Object.assign(o, lineDisc(it, o.price));

    return o;
  });
}
// 16.12.2026 (שלב ב'): איך מוצגת הנחה בשורה (רק תצוגה – המחיר לתשלום הוא price, כמו קודם; כל החישובים, המלאי והמגבלות לפי price).
//   dk 'pct' – lp = המחיר לפני ההנחה, dp = אחוז (עד 2 ספרות): price = lp × (100 − dp) / 100 (סטייה עד אגורה). בחשבונית: מחיר lp, הנחה dp%.
//   dk 'cust' – "הנחת לקוח": lp = המחיר הרגיל, price = מחיר הלקוח (נמוך ממנו). בחשבונית: מחיר רגיל lp, הנחת לקוח price.
//   בלי dk – שורה רגילה ("שינוי מחיר" = רק price), כמו קודם.
function lineDisc(it, price) {
  const has = (v) => v != null && v !== '';
  if (!has(it.dk)) { if (has(it.lp) || has(it.dp)) throw bad('bad-disc', 'הנחה בשורה: חסר סוג ההנחה'); return {}; }
  if (it.dk !== 'pct' && it.dk !== 'cust') throw bad('bad-disc', 'הנחה בשורה: סוג לא תקין');
  if (typeof price !== 'number' || price < 0) throw bad('bad-disc', 'הנחה בשורה: מחיר לא תקין');
  const lp = money(it.lp, 'מחיר לפני הנחה');
  if (!(lp > price)) throw bad('bad-disc', 'הנחה בשורה: המחיר אחרי ההנחה חייב להיות נמוך מהמחיר הרגיל');
  if (it.dk === 'cust') { if (has(it.dp)) throw bad('bad-disc', 'הנחת לקוח – בלי אחוז'); return { dk: 'cust', lp }; }
  const dp = it.dp;
  if (typeof dp !== 'number' || !Number.isFinite(dp) || dp <= 0 || dp >= 100 || Math.abs(Math.round(dp * 100) - dp * 100) > 1e-6) throw bad('bad-disc', 'הנחה באחוזים: בין 0 ל-100');
  if (Math.abs(Math.round(lp * (100 - dp)) - Math.round(price * 100)) > 1) throw bad('bad-disc', 'הנחה באחוזים: המחיר לא מתאים לאחוז');
  return { dk: 'pct', lp, dp };
}
function discFix(items) {
  for (const it of items) {
    if (!it.dk) continue;
    const ok = typeof it.lp === 'number' && it.lp > it.price && (it.dk !== 'pct' || Math.abs(Math.round(it.lp * (100 - it.dp)) - Math.round(it.price * 100)) <= 1);
    if (!ok) { delete it.dk; delete it.lp; delete it.dp; }
  }
}
// מחיר המוצר בסניף: bp[br] אם הוגדר, אחרת מחיר הבסיס (מוצר ישן בלי bp – בדיוק כמו קודם)
const brPrice = (p, br) => (p && p.bp && typeof p.bp === 'object' && typeof p.bp[br] === 'number' ? p.bp[br] : (typeof (p && p.price) === 'number' ? p.price : 0));
const totalOf = (items) => items.reduce((s, it) => s + Math.round(it.qty * it.price * 100), 0) / 100;

// קובע את סניף המקור לכל שורת מוצר ומחזיר את השורות הסופיות + שינויי המלאי.
// cfgSrc = ordcfg/main.src[br]: 'stock' (ברירת מחדל) או מזהה סניף קבוע (גובר על מה שנשלח).
function resolveItems(w, br, raw, prods, cfgSrc) {
  const fixed = hasBranches(w) && cfgSrc && cfgSrc !== 'stock' && w.activeBr.includes(cfgSrc) ? cfgSrc : null;
  const warn = [];
  const items = raw.map((it) => {
    if (!it.pid) {
      const o = { n: it.n, qty: it.qty, price: it.price };
      if (it.c != null) o.c = it.c;
      if (it.sup) o.sup = it.sup;
      if (it.dk) Object.assign(o, it.dk === 'pct' ? { dk: it.dk, lp: it.lp, dp: it.dp } : { dk: it.dk, lp: it.lp });
      if (it.lb != null && it.lb !== br) o.lb = brOf(w, it.lb, 'סניף השורה'); // עובד – רק סניף שמותר לו
      return o;
    }
    if (!prods.get(it.pid)) throw new HttpsError('not-found', 'מוצר לא נמצא', { reason: 'no-prod' });
    const p = prods.get(it.pid);
    if (!p) throw new HttpsError('not-found', 'מוצר לא נמצא', { reason: 'no-prod' });
    let from = br;
    if (hasBranches(w)) {
      if (fixed) from = fixed;
      else if (it.from) {
        if (!w.activeBr.includes(it.from)) throw bad('bad-from', 'סניף מקור לא פעיל');
        from = it.from;
      } else if (avOf(p, br) < it.qty) {
        // "לפי המלאי": מוצע הסניף שיש בו מספיק זמין (q פחות השמור, 2.12.2026) – קודם הסניף של ההזמנה, אחרת זה שיש בו הכי הרבה
        const cand = w.activeBr.filter((b) => avOf(p, b) >= it.qty);
        from = cand.length ? cand[0] : w.activeBr.reduce((a, b) => (avOf(p, b) > avOf(p, a) ? b : a), br);
      }
    }
    const o = { pid: it.pid, n: String(p.name || '').slice(0, 80), qty: it.qty, price: it.price != null ? it.price : brPrice(p, br) };
    if (from !== br) o.from = from;
    if (it.nc === true && ctOf(p)) o.nc = true;
    if (it.dk && it.price != null) Object.assign(o, it.dk === 'pct' ? { dk: it.dk, lp: it.lp, dp: it.dp } : { dk: it.dk, lp: it.lp });
    return o;
  });
  return { items, warn, fixed };
}
// תנועות מלאי של שורות: מפה "pid|br" → delta (שלילי = יורד). שורה מסניף אחר: from -qty, br +qty (xin) -qty (order).
function moves(br, items) {
  const m = [];
  for (const it of items) {
    if (!it.pid) continue;
    if (it.from && it.from !== br) {
      m.push({ pid: it.pid, br: it.from, delta: -it.qty, why: 'xout', to: br });
      m.push({ pid: it.pid, br, delta: it.qty, why: 'xin', fromBr: it.from });
      m.push({ pid: it.pid, br, delta: -it.qty, why: 'order' });
    } else m.push({ pid: it.pid, br, delta: -it.qty, why: 'order' });
  }
  return m;
}
function applyMoves(tx, db, w, prodSnaps, mv, extra, warnings, reqId) {
  // reqId של רשומות xfer (חוזה): בהזמנה חדשה – reqId שלה; בעריכה/ביטול – מזהה ההזמנה + פעולה + זמן (אין reqId בקריאות האלה)
  const cur = new Map(); // pid → {q}
  for (const [pid, s] of prodSnaps) cur.set(pid, Object.assign({}, (s.data() || {}).q || {}));
  const now = Date.now();
  for (const x of mv) {
    const q = cur.get(x.pid);
    q[x.br] = r3((typeof q[x.br] === 'number' ? q[x.br] : 0) + x.delta);
    const rec = { prod: x.pid, name: (prodSnaps.get(x.pid).get('name') || '').slice(0, 80), br: x.br, delta: r3(x.delta), why: x.why, by: w.uid, at: now };
    if (x.to) rec.to = x.to;
    if (x.fromBr) rec.from = x.fromBr;
    tx.set(stockRef(db), Object.assign(rec, extra));
    // העברה פנימית: רשומת xfer אחת לכל שורה מסניף אחר (צד המקור). בהיפוך (ביטול/עריכה) הכיוון מתהפך.
    if (x.to) {
      const back = x.delta > 0;
      tx.set(db.collection('xfer').doc(), Object.assign({ reqId: reqId || (extra.ord + '_' + x.why + '_' + now).slice(0, 40), prod: x.pid, name: rec.name, from: back ? x.to : x.br, to: back ? x.br : x.to, qty: r3(Math.abs(x.delta)),
        why: x.why === 'xout' ? 'order' : x.why, by: w.uid, at: now }, extra.ord ? { ord: extra.ord, no: extra.no } : {}));
    }
  }
  for (const [pid, q] of cur) {
    const s = prodSnaps.get(pid);
    const old = (s.data() || {}).q || {};
    const changed = Object.keys(q).filter((k) => q[k] !== old[k]);
    if (!changed.length) continue;
    const args = [];
    for (const k of changed) { args.push(new FieldPath('q', k), q[k]); if (q[k] < 0 && warnings) warnings.push({ pid, br: k, q: q[k], n: s.get('name') || '' }); }
    args.push('upd', now);
    tx.update(s.ref, ...args);
  }
}
// היפוך: כל התנועות שנשלחו נגד (ביטול / עריכה)
const invert = (mv, why) => mv.map((x) => Object.assign({}, x, { delta: -x.delta, why: why || 'cancel' }));

// ---------- מלאי שמור (2.12.2026, החלטות בעל העסק 1–7) ----------
// הזמנה במודל החדש (rv:1) לא מורידה את q ביצירה – רק שומרת: prod.r[<סניף המקור>] += כמות. זמין = q - r (מוצר בלי r – r=0).
// q יורד (התנועות הרגילות: order/xout/xin) רק כשהסחורה יוצאת (rsvExit), ואז השמירה משתחררת. הזמנה ישנה בלי rv – בדיוק כמו קודם.
// ord.rsv = { on, at, out?, rel?, cx?, wn? }: on – המלאי שמור עכשיו; out – מתי ירד המלאי הפיזי; rel – שחרור אוטומטי (תפוגה);
// cx – שוחרר בביטול; wn – ה-upd שעליו נשלחה ההתראה "מחר משתחרר" (ord-rsv.js).
const RSV_DAYS = 7;
const rOf = (p, br) => { const r = p && p.r && typeof p.r === 'object' ? p.r[br] : 0; return typeof r === 'number' ? r : 0; };
const avOf = (p, br) => r3(qOf(p, br) - rOf(p, br));
const isRv = (d) => !!(d && d.rv === 1);
const rsvOn = (d) => isRv(d) && !!(d.rsv && d.rsv.on === true);
const stkOut = (d) => !isRv(d) || !!(d.rsv && d.rsv.out); // המלאי הפיזי כבר ירד (הזמנה ישנה – תמיד, כבר ביצירה)
// שמירה לפי סניף המקור של כל שורה (it.from, אחרת סניף ההזמנה). sign: +1 שמירה, -1 שחרור
function rsvMoves(br, items, sign, why) {
  const m = [];
  for (const it of items || []) if (it && it.pid) m.push({ pid: it.pid, br: it.from || br, rd: sign * it.qty, why });
  return m;
}
// עדכון prod.r בתוך טרנזקציה (אחרי כל הקריאות) + רשומת stockLog (delta 0 – המלאי הפיזי לא זז; rd = השינוי בשמור).
// warnings – רק כשהשמור עלה והזמין ירד מתחת לאפס (אזהרה בלבד, החלטה 4). q מוחזר כזמין (כמו האזהרה הקיימת: { pid, br, q, n }).
function applyRsv(tx, db, w, prodSnaps, rm, extra, warnings) {
  const cur = new Map(), up = new Map();
  for (const [pid, s] of prodSnaps) cur.set(pid, Object.assign({}, (s.data() || {}).r || {}));
  const now = Date.now();
  for (const x of rm) {
    const s = prodSnaps.get(x.pid);
    if (!s || !x.rd) continue;
    const r = cur.get(x.pid);
    r[x.br] = r3((typeof r[x.br] === 'number' ? r[x.br] : 0) + x.rd);
    if (!up.has(x.pid)) up.set(x.pid, new Map());
    up.get(x.pid).set(x.br, r3((up.get(x.pid).get(x.br) || 0) + x.rd));
    tx.set(stockRef(db), Object.assign({ prod: x.pid, name: (s.get('name') || '').slice(0, 80), br: x.br, delta: 0, rd: r3(x.rd), why: x.why, by: w.uid, at: now }, extra));
  }
  for (const [pid, m] of up) {
    const s = prodSnaps.get(pid), old = (s.data() || {}).r || {}, r = cur.get(pid);
    const args = [];
    for (const k of m.keys()) {
      if (r[k] === old[k]) continue;
      args.push(new FieldPath('r', k), r[k]);
      const av = r3(qOf(s.data(), k) - r[k]);
      if (warnings && m.get(k) > 0 && av < 0) warnings.push({ pid, br: k, q: av, n: s.get('name') || '' });
    }
    if (!args.length) continue;
    args.push('upd', now);
    tx.update(s.ref, ...args);
  }
}
// יציאת הסחורה בהזמנה במודל החדש (out / done / "נשלח" / "טופל"): השמירה של d.items משתחררת, והמלאי הפיזי יורד לפי items
// (ברירת מחדל d.items; "טופל" עם עריכה – הפריטים החדשים). הזמנה שהשמירה שלה כבר שוחררה (תפוגה) – רק המלאי הפיזי יורד.
// הזמנה ישנה / שכבר יצאה – null, בלי שום שינוי. מחזיר את ord.rsv החדש. prods – כל המוצרים של d.items ושל items (נקראו לפני הכתיבות).
function rsvExit(tx, db, w, d, id, prods, items, warn) {
  if (stkOut(d)) return null;
  const has = (x) => !x.pid || prods.has(x.pid);
  const ex = { ord: id, no: d.no };
  // 3.12.2026: כמות שזוכתה עם "החזרה למלאי" לפני היציאה (rsv.cq) – השמירה שלה כבר שוחררה בזיכוי, והיא גם לא יוצאת מהמלאי
  if (rsvOn(d)) applyRsv(tx, db, w, prods, rsvMoves(d.br, crLess(d, (d.items || []).filter(has)), -1, 'rsvout'), ex);
  applyMoves(tx, db, w, prods, moves(d.br, crLess(d, (items || d.items || []).filter(has))), ex, warn);
  return Object.assign({}, d.rsv || {}, { on: false, out: Date.now() });
}
// 3.12.2026 (החלטת בעל העסק): זיכוי עם "החזרה למלאי" בהזמנה rv:1 שהסחורה שלה עוד לא יצאה (ar.js arCredit) – q לא עולה; השמירה של הכמות
// שזוכתה משתחררת, והכמות נרשמת ב-ord.rsv.cq = { '<pid>|<סניף המקור>': כמות }. כל שחרור/יציאה אחר כך (rsvExit, תפוגה, ביטול) מוריד אותה
// מהשורות (crLess) – כך שאותה כמות לא משתחררת פעמיים ולא יוצאת מהמלאי. הזמנה בלי cq – בדיוק כמו קודם.
const crKey = (pid, br) => pid + '|' + br;
function crLess(d, items) {
  // 3.12.2026 (משלוחים, dlv.js): גם rsv.dq – כמות שכבר סופקה במסירה חלקית (השמירה שלה שוחררה והיא כבר ירדה מהמלאי). cq + dq מצטרפים
  const rs = d && d.rsv ? d.rsv : null, cq = {};
  for (const m of [rs && rs.cq, rs && rs.dq]) if (m && typeof m === 'object') for (const [k, v] of Object.entries(m)) if (typeof v === 'number') cq[k] = r3((cq[k] || 0) + v);
  if (!Object.keys(cq).length) return items || [];
  const out = [];
  for (const it of items || []) {
    if (!it || !it.pid) { out.push(it); continue; }
    const k = crKey(it.pid, it.from || d.br), c = typeof cq[k] === 'number' ? cq[k] : 0;
    if (c <= 0) { out.push(it); continue; }
    const take = Math.min(c, it.qty);
    cq[k] = r3(c - take);
    if (r3(it.qty - take) > 0) out.push(Object.assign({}, it, { qty: r3(it.qty - take) }));
  }
  return out;
}
// התפוגה הצפויה (לתצוגה ולפונקציה המתוזמנת): upd + 7 ימים.
// 8.12.2026 (א6, החלטה 4): הזמנה מהאתר – rsv.due (סוף יום האספקה/האיסוף באתר + יום) כשהוא מאוחר יותר. הזמנה בלי rsv.due – כמו קודם
const rsvDue = (d) => { const u = (typeof (d && d.upd) === 'number' ? d.upd : 0) + RSV_DAYS * 864e5; const x = d && d.rsv && d.rsv.due; return typeof x === 'number' && Number.isFinite(x) && x > u ? x : u; };

async function loadProds(tx, db, pids) {
  const ids = [...new Set(pids)];
  const m = new Map();
  if (!ids.length) return m;
  const snaps = await tx.getAll(...ids.map((id) => db.doc('prod/' + id)));
  for (const s of snaps) if (s.exists) m.set(s.id, s);
  return m;
}
const plain = (prods) => new Map([...prods].map(([k, s]) => [k, s.data()]));
// 2026-11-12 (רווחיות הזמנות, החלטת המשתמש: "העלות ביום ההזמנה"): לשורת מוצר נשמרת העלות של המוצר ברגע ההזמנה (it.c).
// בעריכה – שורה שהמוצר שלה כבר היה בהזמנה שומרת את העלות הקודמת שלה. בלי עלות למוצר – בלי c (בחישוב: העלות הנוכחית, אם תוגדר).
async function loadCosts(tx, db, pids) {
  const ids = [...new Set(pids)];
  const m = new Map();
  if (!ids.length) return m;
  const snaps = await tx.getAll(...ids.map((id) => db.doc(`prod/${id}/p/cost`)));
  for (const s of snaps) if (s.exists && typeof s.get('cost') === 'number') m.set(s.ref.parent.parent.id, s.get('cost'));
  return m;
}
function snapCosts(items, costs, oldItems) {
  const prev = new Map();
  for (const it of oldItems || []) if (it && it.pid && typeof it.c === 'number' && !prev.has(it.pid)) prev.set(it.pid, it.c);
  for (const it of items) {
    if (!it.pid) continue;
    const c = prev.has(it.pid) ? prev.get(it.pid) : costs.get(it.pid);
    if (typeof c === 'number') it.c = c;
  }
  return items;
}

// 15.12.2026 (מבצעים בקנייה, משימה 2026-12-15_מבצעים-בחשבונית; החלטה: "רווח המבצע לפי כמות המבצע"): בסיום תמחור חשבונית (pricing.js)
// היחידות שנקנו במבצע נכנסות למאגר prod/{id}/p/deal { q: יחידות שנשארו, u: רווח מבצע ליחידה, כולל מע"מ כמו העלות }. במלאי נשמרת העלות הרגילה,
// כך ש-it.c = העלות הרגילה. הזמנה שמוכרת את המוצר לוקחת יחידות מהמאגר עד שנגמרות: בשורה dq = יחידות מבצע, du = רווח מבצע ליחידה
// (רווח המבצע של השורה = dq × du, בנוסף לרווח הרגיל). עריכה – רק ההפרש (הקטנה מחזירה למאגר, הגדלה לוקחת עוד); ביטול – הכול חוזר.
// הצעת מחיר ושורות שנוספו בסיום ההזמנה (ord-fin.js) לא לוקחות מהמאגר.
async function loadDeals(tx, db, pids) {
  const ids = [...new Set(pids)], m = new Map();
  if (!ids.length) return m;
  for (const s of await tx.getAll(...ids.map((id) => db.doc(`prod/${id}/p/deal`)))) {
    const q = s.exists ? s.get('q') : null, u = s.exists ? s.get('u') : null;
    m.set(s.ref.parent.parent.id, { q: isNum(q) && q > 0 ? q : 0, u: isNum(u) && u > 0 ? u : 0, ex: s.exists });
  }
  return m;
}
// מעדכן את השורות (dq / du) ומחזיר את מצב המאגר החדש לכל מוצר שהשתנה. בלי כתיבה – הכתיבה אחרי כל הקריאות.
// לפי הכמות הכוללת של המוצר בהזמנה (סבב 1, ליקוי 1): הגדלה לוקחת מהמאגר רק את ההפרש; הקטנה מורידה קודם יחידות רגילות, ורק מה שחורג
// מהכמות החדשה חוזר למאגר; בלי שינוי כמות – המאגר לא משתנה (גם בהזמנה ישנה בלי dq). keepOut – ביטול אחרי שהסחורה יצאה בלי החזרה למלאי:
// יחידות המבצע לא חוזרות למאגר (ליקוי 7). du – רווח מבצע ליחידה, 4 ספרות אחרי הנקודה (ליקוי 4: העיגול לאגורות רק בסכום)
function dealMove(items, oldItems, deals, keepOut) {
  const r4 = (x) => Math.round(x * 10000) / 10000;
  const old = new Map();
  for (const it of oldItems || []) {
    if (!it || !it.pid) continue;
    const o = old.get(it.pid) || { q: 0, d: 0, v: 0 };
    o.q = r3(o.q + (isNum(it.qty) && it.qty > 0 ? it.qty : 0));
    if (isNum(it.dq) && it.dq > 0) { o.d = r3(o.d + it.dq); o.v += it.dq * (isNum(it.du) ? it.du : 0); }
    old.set(it.pid, o);
  }
  const want = new Map();
  for (const it of items) { if (!it || !it.pid) continue; delete it.dq; delete it.du; if (!want.has(it.pid)) want.set(it.pid, { L: [], q: 0 }); const w = want.get(it.pid); w.L.push(it); w.q = r3(w.q + (isNum(it.qty) && it.qty > 0 ? it.qty : 0)); }
  const upd = new Map();
  for (const pid of new Set([...old.keys(), ...want.keys()])) {
    const o = old.get(pid) || { q: 0, d: 0, v: 0 }, w = want.get(pid), nq = w ? w.q : 0, ou = o.d ? o.v / o.d : 0;
    const P = deals.get(pid);
    let kq = Math.min(o.d, nq), kv = kq * ou;
    if (P) {
      let pq = P.q, pu = P.u;
      const back = r3(o.d - kq);
      if (back > 0 && !keepOut) { pu = (pq * pu + back * ou) / (pq + back); pq = r3(pq + back); }
      else if (nq > o.q && pq > 0) { const take = Math.min(pq, r3(nq - o.q)); kv += take * pu; kq = r3(kq + take); pq = r3(pq - take); }
      if (pq !== P.q || r4(pu) !== r4(P.u)) upd.set(pid, { q: pq, u: pq > 0 ? r4(pu) : 0 });
    }
    if (w && kq > 0) { // פיזור על שורות המוצר, כל שורה עד הכמות שלה
      const du = r4(kv / kq);
      let left = kq;
      for (const it of w.L) { if (left <= 0) break; const t = Math.min(left, isNum(it.qty) && it.qty > 0 ? it.qty : 0); if (t > 0) { it.dq = r3(t); it.du = du; left = r3(left - t); } }
    }
  }
  return upd;
}
const dealWrite = (tx, db, upd, now) => { for (const [pid, v] of upd) tx.set(db.doc(`prod/${pid}/p/deal`), Object.assign({ at: now }, v), { merge: true }); };

// 12.11.2026 (תמחור חשבונית, שלב 5א; החלטה 3 + הבהרה): מוצר "רק קרטונים סגורים" (cto, עם ct ≥ 2) בהזמנה של לקוח סיטונאי (cust.wholesale) –
// הכמות בשורה נשמרת במארזים (כמו תמיד) וחייבת להיות כפולה של ct. המחיר נשאר מחיר מארז, כך שסה"כ = קרטונים × ct × מחיר מארז,
// והמלאי, הרווחיות והדוחות לא משתנים. בשורה כזו נשמר ct (מארזים בקרטון) – לתצוגה בקרטונים. לקוח רגיל / מוצר בלי ct תקין – כמו קודם.
// עריכה: שורה שלא השתנתה (אותו מוצר ואותה כמות כמו בהזמנה הקיימת) לא נחסמת – כדי לא לחסום עריכה של הזמנות קיימות.
// 21.12.2026 (החלטת בעל העסק): קרטון סגור הוא ברירת המחדל לכל מוצר שיש לו "כמות בקרטון" (ct ≥ 2), בלי סימון cto. שורה שסומנה "ללא קרטון" (it.nc) –
// כל כמות, במחיר חנות (defPrice בלי סיטונאי). מוצר בלי ct – כמו קודם. cto במוצר נשאר רק כרמז למחירים קבועים ישנים (AC.cpFor).
const ctOf = (p) => (p && Number.isInteger(p.ct) && p.ct >= 2 ? p.ct : 0);
async function isWs(tx, db, custId) {
  if (!custId) return false;
  const s = await tx.get(db.doc('cust/' + custId));
  return s.exists && s.get('wholesale') === true;
}
// 12.11.2026 (החלטה 9): מתנה ממבצע (cell.lines[].gift) = מארז אחד בלבד, לא קרטון – כל קו עם מתנה בבקשה הנוכחית פוטר שורה אחת של אותו מוצר בכמות 1 (בלי ct).
// oldCell = הניוד השמור בהזמנה: שורה ישנה שהייתה מתנה לפיו לא מקבלת פטור "שורה ישנה" – הפטור היחיד שלה הוא מתנה בבקשה הנוכחית
// (בלי פטור כפול; ביטול הניוד/המתנה → מארז בודד נדחה, וצריך להסיר אותו או להשלים לקרטון).
const giftCnt = (cell) => { const m = new Map(); for (const l of (cell && Array.isArray(cell.lines) ? cell.lines : [])) if (l && l.gift) m.set(l.gift, (m.get(l.gift) || 0) + 1); return m; };
// פריטים שמורים בלי שורות המתנה (מארז בודד לפי הניוד) – מתנה לא מכשירה מארז "ללא קרטון" במחיר סיטונאי
const noGift = (L, cell) => { const g = giftCnt(cell); return (L || []).filter((x) => { if (x && x.pid && x.qty === 1 && !x.ct && x.nc !== true && g.get(x.pid) > 0) { g.set(x.pid, g.get(x.pid) - 1); return false; } return true; }); };
function cartons(items, prods, ws, oldItems, cell, oldCell) {
  if (!ws) { for (const it of items) delete it.nc; return items; }
  const was = giftCnt(oldCell); // מוצר → כמה שורות ישנות בכמות 1 היו מתנה
  const keep = new Map(); // מוצר|כמות → כמה שורות כאלה היו בהזמנה (כל שורה ישנה פוטרת שורה אחת בלבד)
  for (const x of oldItems || []) {
    if (!x || !x.pid) continue;
    if (x.qty === 1 && !x.ct && was.get(x.pid) > 0) { was.set(x.pid, was.get(x.pid) - 1); continue; }
    if (x.nc === true) continue; // שורה "ללא קרטון" (מחיר חנות) לא פוטרת שורת קרטון במחיר סיטונאי
    keep.set(x.pid + '|' + x.qty, (keep.get(x.pid + '|' + x.qty) || 0) + 1);
  }
  const gift = giftCnt(cell); // מוצר → כמה קווים בבקשה הנוכחית בחרו אותו כמתנה
  for (const it of items) {
    const ct = it.pid ? ctOf(prods.get(it.pid)) : 0;
    if (!ct) { delete it.nc; continue; }
    if (it.nc === true) continue;
    const k = it.pid + '|' + it.qty;
    if (Number.isInteger(it.qty / ct)) it.ct = ct;
    else if (it.qty === 1 && gift.get(it.pid) > 0) gift.set(it.pid, gift.get(it.pid) - 1);
    else if (keep.get(k) > 0) keep.set(k, keep.get(k) - 1);
    else throw bad('cto-qty', `"${it.n}": ללקוח סיטונאי נמכר בקרטונים שלמים (${ct} מארזים בקרטון). לכמות אחרת – לבחור "ללא קרטון" בשורה (מחיר חנות)`);
  }
  return items;
}

function ordAccess(w, d) {
  if (!d) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-ord' });
  if (d.br && d.br !== NB && !canBr(w, d.br)) throw deny('foreign-br', 'אין לך הרשאה להזמנה של סניף אחר');
}

// =====================================================================================
// 8.12.2026 (יישור האתר – שלב א6, חוזה א0 סעיף 4): הזמנה מאתר החנות – ord.src 'site' (נוצרת רק בשרת, site-ord.js).
//   התשלום, החשבונית והמיילים – באתר (החלטה 5). לכן כאן: אין "שולם" / ביטול "שולם" / קישור תשלום / מסגרת / חשבונית, המחירים קבועים כפי ששולמו,
//   ומותר רק להוריד מוצר או להקטין כמות (חוסר בליקוט). שורות ההתאמה מהאתר (adj: 'disc' הנחה/קופון, 'ship' משלוח, 'cred' זיכוי, 'fix' עיגול) נעולות.
//   ביטול – מנהל בלבד (החיבור לביטול/החזר באתר – שלב א7). הכנסה: נרשמת באתר (site_income_daily) – כאן אין ordpay ואין ardoc, ולכן אין הכנסה כפולה.
//   מעברי סטטוס: new→work, work→new/out/done, out→done (בלי wait_pay/paid – התשלום כבר באתר).
// =====================================================================================
const SITE_SRC = 'site';
const isSite = (d) => !!(d && d.src === SITE_SRC);
const SITE_NEXT = { new: ['work'], work: ['new', 'out', 'done'], out: ['done'] };
const SITE_MSG = 'הזמנה מהאתר – התשלום והחשבונית נעשים באתר. אין רישום תשלום או חשבונית באפליקציה';
const siteNo = (d, msg) => { if (isSite(d)) throw pre('site-locked', msg || SITE_MSG); };
// עריכת פריטים בהזמנה מהאתר: כל שורה שנשלחה חייבת להתאים לשורה קיימת (אותו מוצר / אותו תיאור, אותו מחיר), בכמות שלא גדולה מהקיימת.
// שורות ההתאמה (adj) – בדיוק כמו שהן (תיאור, מחיר, כמות), ואף אחת לא יורדת. מחזיר את הפריטים החדשים (העתק של השורה הקיימת עם הכמות החדשה).
function siteLines(raw, old) {
  const left = old.map((x) => (x ? Object.assign({}, x) : null));
  const L = 'הזמנה מהאתר – המחירים נקבעו באתר. אפשר רק להוריד מוצר או להקטין כמות';
  const items = raw.map((r) => {
    const i = left.findIndex((x) => x && (r.pid ? x.pid === r.pid : (!x.pid && x.n === r.n)) && (r.price == null || AC.ag(r.price) === AC.ag(x.price)) && (x.adj ? r.qty === x.qty : r.qty <= x.qty));
    if (i < 0) throw pre('site-locked', L);
    const x = left[i];
    left[i] = null;
    return Object.assign({}, x, { qty: r.qty });
  });
  if (left.some((x) => x && x.adj)) throw pre('site-locked', 'הזמנה מהאתר – שורות ההנחה, המשלוח והזיכוי מהאתר לא יורדות');
  if (!items.some((x) => !x.adj)) throw pre('site-locked', 'הזמנה מהאתר – אי אפשר להוריד את כל המוצרים. אם אין אף מוצר – מבטלים את ההזמנה (מנהל)'); // סבב 1: בלי סכום שלילי
  return items;
}

// =====================================================================================
// 14.11.2026 (משימה 2026-11-14_הזמנות-לקוח-עסקי-וחשבוניות, שלב 1): מחיר ברירת מחדל ללקוח ומינימום מחיר – נאכף כאן, בשרת.
//   ordcfg/price  { pct?, pp?, cat?:{<catId>:X}, disc?, nco?, upd }  – מגבלות המחיר (מנהל, setPriceCfg). המסמך קיים = המגבלה פעילה; חסר = בלי מינימום (כמו קודם).
//   cprice/{custId}_{pid}  { cust, pid, p?, n, vm, mg?, h:[{f,t,by,at}], by, at, del? } – מחיר קבוע ללקוח (customers.js). p חסר = נמחק (ההיסטוריה נשמרת).
//     mg (סבב 3, החלטה 8) = true כשמנהל שמר – מאושר לעובד גם מתחת למינימום. חסר (רשומה ישנה) / false = עובד שמר – נבדק כרגיל.
//   aralert/p_{pid}  { t:'cp', pid, n, from, to, cnt, custs, st:'new'|'done', at, by } – המחירון השתנה ויש ללקוחות מחיר קבוע (מנהל).
//   ord (+) { vm:'ex'|'inc', vr, net, vat, gross, disc? } – הזמנה חדשה: vm לפי סוג הלקוח, vr = אחוז המע"מ, סכומים בשקלים. total לא משתנה (סכום השורות).
// סדר המחיר לשורה בלי מחיר: מחיר קבוע ← סיטונאי ← רגיל (לקוח עסקי בלי סיטונאי: רגיל ÷ (1+מע"מ), החלטה 7). מנהל עוקף את המינימום.
// =====================================================================================
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
async function priceCtx(tx, db, custId, pids, cfgMain) {
  const ids = [...new Set(pids)];
  const head = [db.doc('ordcfg/price')].concat(custId ? [db.doc('cust/' + custId)] : []);
  const tail = ids.flatMap((p) => [db.doc(`prod/${p}/p/ws`)].concat(custId ? [db.doc(`cprice/${custId}_${p}`)] : []));
  const all = await tx.getAll(...head, ...tail);
  const cfg = all[0].exists ? all[0].data() : null;
  const cs = custId ? all[1] : null;
  const biz = !!(cs && cs.exists && cs.get('wholesale') === true);
  const wp = new Map(), cp = new Map();
  const per = custId ? 2 : 1;
  ids.forEach((p, i) => {
    const w0 = all[head.length + i * per], c0 = custId ? all[head.length + i * per + 1] : null;
    if (w0.exists && isNum(w0.get('wp'))) wp.set(p, w0.get('wp'));
    if (c0 && c0.exists && (isNum(c0.get('p')) || isNum(c0.get('pn')))) cp.set(p, c0.data());
  });
  const v = cfgMain && cfgMain.exists ? cfgMain.get('vat') : null;
  const b0 = cs && cs.exists ? cs.get('brs') : null; // שלב ב': סניפי הלקוח (customers.js) – ריק/חסר = כל הסניפים
  return { cfg, biz, blk: !!(cs && cs.exists && cs.get('blk') === true), brs: Array.isArray(b0) ? b0.filter((x) => typeof x === 'string') : [], wp, cp, vm: biz ? 'ex' : 'inc', vat: isNum(v) && v >= 0 && v <= 100 ? v : AC.VAT0 };
}
// מחיר קבוע ביחידה של ההזמנה (סבב 2, ליקוי 5): נשמר עם vm; לקוח שעבר מפרטי לעסקי (או להפך) – המרה לפי אחוז המע"מ
// 21.12.2026: f = צורת המכירה של השורה (formOf) – מחיר קבוע לקרטון / ללא קרטון (AC.cpFor)
const formOf = (pc, p, it) => (pc.vm === 'ex' && ctOf(p) ? (it && it.nc === true ? 'nc' : 'ct') : '');
const cpOf = (pc, pid, f, p) => { const x = AC.cpFor(pc.cp.get(pid), f, p && p.cto); return x ? AC.cpConv(x.p, x.vm, pc.vm, pc.vat) : undefined; };
// סבב 3 (החלטה 8): מחיר קבוע שמנהל שמר (mg) – לבדיקת העובד; אחר – undefined
const mcpOf = (pc, pid, f, p) => { const x = AC.cpFor(pc.cp.get(pid), f, p && p.cto); return x && x.mg ? cpOf(pc, pid, f, p) : undefined; };
// סבב 2 (ליקוי 4): שמות (מנורמלים, ProdMatch.key) של מוצרים קיימים שתואמים לשורות החופשיות – לעובד בלבד, ורק כשיש שורה חופשית.
// קריאה אחת של שם וכינויים (select), לפני הטרנזקציה. שורה חופשית אחרת (משלוח וכד') – כמו קודם.
// סבב 3: רק ללקוח עסקי (לקוח פרטי – כמו לפני המשימה; התוכנית לא דורשת). לכן קודם בודקים את הלקוח (קריאה אחת), ורק ללקוח עסקי קוראים את המוצרים.
//   custId – ביצירה; ordRef – בעריכה (הלקוח ו-vm של ההזמנה). ההחלטה הסופית בטרנזקציה: freeCheck רק כש-vm = 'ex'.
//   לא שאילתה ממוקדת: ההתאמה אחרי נרמול (PM.key), ואין במוצר שדה מנורמל לשאילתה. לא המטמון ixOf: הוא מסנן מוצרים כבויים ומתעדכן רק במופע שכתב (עד דקה).
async function freeHits(db, w, raw, custId, ordRef) {
  if (w.role === 'manager' || !raw) return null;
  const ks = new Set(raw.filter((x) => !x.pid).map((x) => PM.key(x.n)).filter(Boolean));
  if (!ks.size) return null;
  let vm = null;
  if (ordRef) { const o = await ordRef.get(); if (!o.exists) return null; custId = typeof o.get('custId') === 'string' && ID_RE.test(o.get('custId')) ? o.get('custId') : ''; vm = o.get('vm'); }
  if (vm !== 'ex') { if (!custId) return null; const c = await db.doc('cust/' + custId).get(); if (!c.exists || c.get('wholesale') !== true) return null; }
  const hit = new Set();
  (await db.collection('prod').select('name', 'al').get()).docs.forEach((d) => {
    for (const n of [d.get('name')].concat(Array.isArray(d.get('al')) ? d.get('al') : [])) { const k = typeof n === 'string' ? PM.key(n) : ''; if (k && ks.has(k)) hit.add(k); }
  });
  return hit.size ? hit : null;
}
function freeCheck(raw, hit, old) {
  if (!hit) return;
  const keep = new Set((old || []).filter((x) => x && !x.pid).map((x) => x.n + '|' + x.price + '|' + x.qty));
  for (const x of raw) if (!x.pid && hit.has(PM.key(x.n)) && !keep.has(x.n + '|' + x.price + '|' + x.qty)) throw bad('use-stock', `"${x.n}": המוצר קיים במלאי – בחר את המוצר מהמלאי (לא שורה חופשית)`);
}
// לכל שורת מוצר: מחיר ברירת המחדל (שורה שנשלחה בלי מחיר מקבלת אותו), בדיקת מינימום לעובד, והערות "מחיר שונה מברירת המחדל" ליומן (הבהרה 29).
// keep = "pid|מחיר" של שורות שלא השתנו בעריכה – לא נבדקות שוב (כדי לא לחסום הזמנה קיימת כשהעלות עלתה).
// floorOk (24.11.2026, הצעת מחיר) = true רק מקוד השרת (qtConvert, אחרי אישור מנהל להצעה) – בלי בדיקת מינימום. ברירת מחדל כבוי; לעולם לא מקלט.
// old (21.12.2026) = פריטי ההזמנה לפני העריכה: שורה שאינה בקרטונים, באותו מחיר ובכמות שלא גדלה (ליקוט חלקי של הזמנה מלפני "קרטון כברירת מחדל") – נבדקת
// מול המחיר הסיטונאי, כמו לפני השינוי; אותה כמות בדיוק – לא נבדקת. כל שורה ישנה מכסה שורה אחת בלבד, ושורת קרטונים (ct) לא מכסה "ללא קרטון".
function priceRun(w, items, raw, pc, pd, br, costs, keep, floorOk, old) {
  const notes = [], left = (old || []).filter((x) => x && x.pid && !x.ct);
  // סבב 4: שורה ישנה מכסה רק שורה מאותו סוג, ושורה שאינה "ללא קרטון" תופסת את הישנה שלה קודם, בכל מחיר (גם בלי מחיר) ובלי תלות בסדר השורות:
  //   קרטונים שלמים ← ישנה בלי סימון בקרטונים שלמים; כמות חלקית בלי סימון ← ישנה בלי סימון באותה כמות. ישנה "ללא קרטון" – רק לשורת "ללא קרטון".
  const whole = (x) => { const c = ctOf(pd.get(x.pid)); return c > 0 && Number.isInteger(x.qty / c); };
  // הקטנה ביותר שמספיקה; big – אם אין, הגדולה ביותר
  const take = (it, ok, big) => {
    let k = -1, b = -1;
    left.forEach((x, j) => {
      if (x.pid !== it.pid || !ok(x)) return;
      if (it.qty <= x.qty && (k < 0 || x.qty < left[k].qty)) k = j;
      if (b < 0 || x.qty > left[b].qty) b = j;
    });
    if (k < 0 && big) k = b;
    return k < 0 ? null : left.splice(k, 1)[0];
  };
  for (const it of items) if (it.pid && it.nc !== true) { const w1 = whole(it); take(it, (x) => x.nc !== true && whole(x) === w1 && (w1 || x.qty === it.qty), w1); }
  const same = (it) => (x) => AC.ag(x.price) === AC.ag(it.price);
  // "ללא קרטון" שלא השתנתה (אותם כמות ומחיר) תופסת את שלה לפני שורות שהוקטנו
  const kept = new Set();
  items.forEach((it, i) => { if (it.pid && it.nc === true && !(raw && raw[i] && raw[i].price == null) && take(it, (x) => x.qty === it.qty && same(it)(x))) kept.add(it); });
  items.forEach((it, i) => {
    if (!it.pid) return;
    const p = pd.get(it.pid) || {};
    const f = formOf(pc, p, it), wp = f === 'nc' ? undefined : pc.wp.get(it.pid); // ללא קרטון – מחיר חנות, לא סיטונאי
    const base = AC.defPrice({ wp, price: brPrice(p, br), vm: pc.vm, vat: pc.vat });
    const def = AC.defPrice({ cp: cpOf(pc, it.pid, f, p), wp, price: brPrice(p, br), vm: pc.vm, vat: pc.vat });
    if (raw && raw[i] && raw[i].price == null) it.price = def;
    // 16.12.2026 (בדיקה עצמאית, ליקוי 3): "המחיר הרגיל" בתצוגת ההנחה חייב להיות המחיר האמיתי של הלקוח בסניף (def, או המחירון בלי מחיר קבוע – base). אחרת התצוגה יורדת
    if (it.dk && ![def, base].some((v) => Math.abs(AC.ag(v) - AC.ag(it.lp)) <= 1)) { delete it.dk; delete it.lp; delete it.dp; }
    if (AC.ag(it.price) !== AC.ag(def)) notes.push(`${it.n}: ₪${def} → ₪${it.price}`);
    if (w.role === 'manager' || floorOk === true || (f !== 'nc' && keep && keep.has(it.pid + '|' + it.price + '|' + it.qty))) return;
    // סבב 2 (ליקויים 2, 3): מחיר קבוע לא מכשיר את עצמו (בודקים מול base); לקוח עסקי – לא מתחת לעלות גם בלי מגבלה
    // סבב 3 (החלטה 8): mcp = מחיר קבוע שמנהל שמר – מאושר לעובד
    if (f === 'nc' && kept.has(it)) return;
    const was = f === 'nc' ? take(it, same(it)) : null;
    const f1 = was ? 'ct' : f, base1 = was ? AC.defPrice({ wp: pc.wp.get(it.pid), price: brPrice(p, br), vm: pc.vm, vat: pc.vat }) : base;
    const r = AC.staffOk({ price: it.price, base: base1, mcp: mcpOf(pc, it.pid, f1, p), cost: costs.get(it.pid), vm: pc.vm, vat: pc.vat, pct: AC.pctFor(pc.cfg, pc.vm === 'ex', p.cat, p.sub), on: !!pc.cfg, biz: pc.vm === 'ex', nco: !!pc.cfg && pc.cfg.nco === true });
    if (r.ok) return;
    const why = r.why === 'zero' ? ' – אי אפשר לתת במחיר 0' : r.why === 'below-cost' ? ' – מתחת לעלות' : r.why === 'no-cost' ? ` – למוצר אין עלות, אפשר רק ₪${r.min} ומעלה` : ` – המינימום ₪${r.min}`;
    throw new HttpsError('invalid-argument', `"${it.n}": אין אפשרות לתת במחיר הזה${why}`, { reason: 'price-floor', why: r.why, pid: it.pid, min: r.min });
  });
  return notes;
}
// 5.12.2026 – מבצעי הקופה על הזמנות (lib/ord-promo.js מעל PosPromo): רק ללקוח פרטי, לא בהזמנת ניוד קווים. מבצעים פעילים בתאריך ההזמנה ובסניף שלה.
// promoPre – לפני priceRun: שורה שהמחיר שנשלח בה הוא מחיר המבצע (או המחיר הרגיל / בלי מחיר) נשלחת ל-priceRun בלי מחיר, כך שבדיקת המינימום של העובד
// רצה על המחיר הרגיל; promoPost – אחריו: המחיר בשורה = מחיר המבצע, ו-it.pr = { id, n, op } (המבצע שהופעל והמחיר בלעדיו). מחיר אישי נמוך יותר – גובר (calc).
// keep – שורות שלא השתנו בעריכה ושכבר יש להן pr: נשארות כמו שהן (שינוי מבצע אחר כך לא משנה הזמנה קיימת).
// שלב 3: כל המבצעים בעמודים, כולל מיובאים מכספית, חוץ מכש-promoInAll כבוי (lib/promo-read.js)
async function promosOf(db) { return require('./lib/promo-read').all(db, { who: 'orders' }); }
function promoPre(items, raw, pc, pd, br, promos, at, keep) {
  const raw2 = raw.map((x) => Object.assign({}, x));
  const L = items.map((it, i) => {
    if (!it.pid || (keep && keep.get(i))) return { pid: it.pid, qty: it.qty, base: it.price || 0, def: it.price || 0, elig: false };
    const p = pd.get(it.pid) || {}, base = brPrice(p, br);
    const def = AC.defPrice({ cp: cpOf(pc, it.pid, '', p), wp: pc.wp.get(it.pid), price: base, vm: pc.vm, vat: pc.vat });
    const rp = raw[i] ? raw[i].price : null;
    return { pid: it.pid, cat: p.cat, qty: it.qty, base, def, rp, elig: rp == null || AC.ag(rp) <= AC.ag(def) };
  });
  const R = OPR.calc(L, promos, { at, br });
  const res = R.map((r, i) => {
    const l = L[i];
    if (!r || !(l.rp == null || AC.ag(l.rp) === AC.ag(l.def) || AC.ag(l.rp) === AC.ag(r.unit))) return null;
    if (raw2[i]) raw2[i].price = null;
    return { unit: r.unit, id: r.id, n: r.n, op: l.def };
  });
  return { raw2, res };
}
function promoPost(items, pre, keep) {
  items.forEach((it, i) => {
    const k = keep && keep.get(i);
    if (k) { it.pr = k; return; }
    const r = pre.res[i];
    if (r) { it.price = r.unit; it.pr = { id: r.id, n: r.n, op: r.op }; } else delete it.pr;
  });
}
// הנחה כללית על ההזמנה (27, 28): אחוז 0–100 (עד שתי ספרות), מנהל בלבד, עד ordcfg/price.disc אם הוגדר. 0 / null = בלי הנחה
function discIn(v) {
  if (v === undefined) return undefined;
  if (v === null || v === 0) return 0;
  if (!isNum(v) || v < 0 || v > 100 || Math.abs(Math.round(v * 100) - v * 100) > 1e-6) throw bad('bad-disc', 'הנחה כללית: אחוז בין 0 ל-100');
  return v;
}
function discOk(w, disc, pc) {
  if (!disc) return;
  if (w.role !== 'manager') throw deny('manager-only', 'הנחה כללית על ההזמנה – מנהל בלבד');
  if (pc.cfg && isNum(pc.cfg.disc) && disc > pc.cfg.disc) throw bad('disc-limit', `הנחה כללית: עד ${pc.cfg.disc}%`);
}
const sums = (total, vm, vr, disc) => { const t = AC.totals(total, vm, vr, disc); return { net: t.net, vat: t.vat, gross: t.gross }; };
// 14.11.2026 (תשובה 24): המחירון השתנה (סיטונאי / מחיר רגיל) ויש ללקוחות מחיר קבוע למוצר → התראה למנהל (aralert/p_{pid}, נדרסת בכל שינוי).
// cpPre – קריאה לפני הכתיבה; cpAlert – אחריה, משווה ויוצר התראה. כישלון לא מפיל את הפעולה עצמה (רק נרשם ביומן).
async function cpPre(db, pids) {
  const ids = [...new Set(pids)].filter((p) => typeof p === 'string' && ID_RE.test(p)).slice(0, 200);
  const m = new Map();
  if (!ids.length) return m;
  const s = await db.getAll(...ids.flatMap((p) => [db.doc('prod/' + p), db.doc(`prod/${p}/p/ws`)]));
  ids.forEach((p, i) => { const a = s[2 * i], b = s[2 * i + 1]; m.set(p, { price: a.exists && isNum(a.get('price')) ? a.get('price') : null, wp: b.exists && isNum(b.get('wp')) ? b.get('wp') : null, n: a.exists ? String(a.get('name') || '') : '' }); });
  return m;
}
async function cpAlert(db, w, pre) {
  try {
    if (!pre || !pre.size) return 0;
    const now = await cpPre(db, [...pre.keys()]);
    let n = 0;
    for (const [pid, a] of pre) {
      const b = now.get(pid);
      if (!b || (a.price === b.price && a.wp === b.wp)) continue;
      const q = await db.collection('cprice').where('pid', '==', pid).limit(100).get();
      const L = q.docs.filter((x) => isNum(x.get('p')) || isNum(x.get('pn')));
      if (!L.length) continue;
      await db.doc('aralert/p_' + pid).set({ t: 'cp', pid, n: b.n.slice(0, 80), from: { price: a.price, wp: a.wp }, to: { price: b.price, wp: b.wp }, cnt: L.length, custs: L.slice(0, 20).map((x) => x.get('cust')), st: 'new', at: Date.now(), by: w.uid });
      n++;
    }
    return n;
  } catch (e) {
    logger.warn('orders: cpAlert failed', { name: e && e.name, code: e && e.code });
    return 0;
  }
}

// createOrder({ reqId, br?, cust, items, note? }) → { id, no, total, warn: [{pid, br, q, n}] }
async function createOrder(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['reqId', 'br', 'cust', 'custId', 'items', 'note', 'total', 'cell', 'disc']); // custId = לקוח מקושר (cust/{id}); total נשלח? מתעלמים – השרת מחשב
  const reqId = reqIdOf(input);
  if (reqId[0] === 's') throw bad('bad-req', 'מזהה בקשה לא תקין'); // 8.12.2026 (א6, סבב 1): מזהים שמתחילים ב-s שמורים לגשר האתר (ord/os{orderId}). המסך שולח r…
  const br = brOf(w, input.br);
  const cust = cleanCust(input.cust);
  const raw = rawItems(input.items);
  const note = input.note == null ? '' : txt(input.note, 300, 'bad-note', 'הערה');
  const custId = input.custId == null || input.custId === '' ? '' : idOf(input.custId, 'לקוח');
  const disc = discIn(input.disc);
  if (input.cell !== undefined) needCell(w);
  const db = T.tdb();
  const cid = custId || await autoCust(db, cust); // 16.12.2026: לקוח שנכתב ידנית – מקושר ללקוח קיים (ואז גם בדיקת הסניף, החסימה והמחירים שלו)
  return createCore(db, w, { reqId, br, cust, raw, note, custId: cid, input, disc, brChk: true });
}
// 16.12.2026 (בקשת בעל העסק): הזמנה מהאפליקציה בלי custId – מחפשים לקוח קיים: ת"ז → טלפון (phx/ראשי/נוסף, גם איש קשר) → שם מדויק (name או bn).
// מקשרים רק כשיש התאמה אחת בלבד. טלפון שמתאים לכמה לקוחות או ללקוח עם ת"ז אחרת – לא מקשרים (וגם לא ממשיכים לשם). mv = לקוח שהועבר – לא מועמד.
// שם בלבד (הטלפון לא של אף לקוח) – מקשרים לפי בקשת בעל העסק; הסיכון (שני אנשים באותו שם) ידוע לו.
// רק createOrder (האפליקציה). האתר, המזכירה, הצעות המחיר וקישור ההזמנה – בלי שינוי.
async function autoCust(db, cust) {
  // ת"ז שהוקלדה ולקוח עם ת"ז אחרת – לא אותו אדם (למשל בן/בת זוג עם אותו טלפון) → לא מקשרים
  const live = (s) => s.docs.filter((d) => !d.get('mv') && !(cust.tz && d.get('tz') && d.get('tz') !== cust.tz));
  const one = (docs) => { const ids = [...new Set(docs.map((d) => d.id))]; return ids.length === 1 ? ids[0] : ''; };
  if (cust.tz) { const t = await db.doc('cust/t' + cust.tz).get(); if (t.exists && !t.get('mv')) return t.id; }
  if (cust.phone) { // כמו findCust (customers.js): phx = כל הטלפונים לזיהוי (גם אנשי קשר); phone/phs – לרשומות ישנות בלי phx
    const qs = await Promise.all([['phx', 'array-contains'], ['phone', '=='], ['phs', 'array-contains']].map(([f, op]) => db.collection('cust').where(f, op, cust.phone).limit(10).get()));
    if (qs.some((q) => q.docs.some((d) => !d.get('mv')))) return one(qs.flatMap(live)) || ''; // הטלפון שייך ללקוח – מחליטים לפיו בלבד (לא ממשיכים לשם)
  }
  const nm = typeof cust.name === 'string' ? cust.name.trim() : '';
  if (!nm) return '';
  const qn = await Promise.all(['name', 'bn'].map((f) => db.collection('cust').where(f, '==', nm).limit(10).get())); // bn = שם העסק (לקוח עסקי)
  return one(qn.flatMap(live)) || '';
}
// 15.11.2026 (המזכירה, שלב ג/6): גוף הטרנזקציה של createOrder – בלי בדיקת הרשאות ובלי ניקוי קלט (הקורא אחראי לשניהם).
// w = היוצר: { uid, name, branches, activeBr, mine, biz? } (by/byName בהזמנה). p = { reqId, br, cust, raw, note, custId, input, src?, sec? }.
// לא נחשף כ-callable/HTTP – רק דרך _core (כמו saveCore ב-customers.js). createOrder עצמה לא השתנתה: src:'staff', בלי sec.
// p.floorOk (24.11.2026, רשות) – רק qtConvert שולח true (הצעה שמנהל אישר): המחירים השמורים לא נבדקים מול המינימום של היום.
//   createOrder והמזכירה לא שולחים אותו (כבוי). רק הערך הבוליאני true מפעיל.
// p.qt (24.11.2026, רשות) – רק qtConvert שולח: מזהה ההצעה נשמר בהזמנה החדשה (ord.qt), כדי שההמרה תוודא שההזמנה o{cvReq} באמת נוצרה ממנה.
//   לא מקלט (createOrder לא מקבל qt – onlyKeys), ולא נכתב בהזמנה קיימת (dup).
// p.fixed (8.12.2026, א6, רשות) – רק site-ord.js שולח true: המחירים כפי ששולמו באתר – בלי מבצעים, בלי מחיר ברירת מחדל ובלי בדיקת מינימום (priceRun),
//   ובלי חסימת מוצר כבוי (הלקוח כבר שילם). כל שורה חייבת מחיר (גם שלילי – שורת התאמה). התיאור (n) ו-adj של השורה נשמרים כפי שנשלחו.
//   p.site – ord.site = { id, no, total, ship?, d? }; p.rsvDue – ord.rsv.due (תפוגת השמירה לפי תאריך ההזמנה באתר, rsvDue). createOrder והשאר לא שולחים – בלי שינוי.
async function createCore(db, w, p) {
  const { reqId, br, cust, raw, note, custId, input, disc } = p;
  const ref = db.doc('ord/o' + reqId);
  const fh = await freeHits(db, w, raw, custId, null);
  const seq = db.doc('ordcfg/seq');
  const cfg = db.doc('ordcfg/main');
  let out = null;
  await db.runTransaction(async (tx) => {
    const [s, q, c, wb] = await tx.getAll(ref, seq, cfg, db.doc('ordcfg/wsb_' + reqId));
    if (s.exists) { out = { id: s.id, no: s.get('no'), total: s.get('total'), dup: true, warn: [] }; return; }
    // טיוטה שקיבלה מחיר סיטונאי ללקוח מסוים – נשמרת רק עם אותו לקוח
    if (wb.exists && wb.get('cust') !== custId) throw deny('ws-not-linked', 'מחיר הסיטונאי נטען ללקוח אחר. בחרו שוב את הלקוח');
    const prods = await loadProds(tx, db, raw.filter((x) => x.pid).map((x) => x.pid));
    const costs = await loadCosts(tx, db, raw.filter((x) => x.pid).map((x) => x.pid));
    const deals = await loadDeals(tx, db, raw.filter((x) => x.pid).map((x) => x.pid)); // 15.12.2026: מאגר המבצעים
    const pc = await priceCtx(tx, db, custId, raw.filter((x) => x.pid).map((x) => x.pid), c);
    if (pc.blk && w.role !== 'manager') throw deny('cust-blocked', 'הלקוח חסום. רק מנהל יכול לפתוח לו הזמנה');
    discOk(w, disc, pc);
    // הערת בודק (שלב ב'): לקוח משויך לסניפים – עובד פותח לו הזמנה רק באחד מהם (מהאפליקציה בלבד: p.brChk). מנהל – רשאי, כמו שינוי השיוך
    if (p.brChk === true && w.role !== 'manager' && br !== NB && pc.brs.length && !pc.brs.includes(br)) throw deny('cust-br', 'הלקוח לא משויך לסניף הזה. בחרו אחד מהסניפים שלו');
    const { cell, plans } = await prepCell(tx, db, w, input, cust);
    const src = c.exists && c.get('src') && typeof c.get('src') === 'object' ? c.get('src')[br] : null;
    const pd = plain(prods);
    const { items } = resolveItems(w, br, raw, pd, src);
    const fixed = p.fixed === true;
    if (fixed) items.forEach((it, i) => { if (raw[i].n) it.n = raw[i].n; if (raw[i].adj) it.adj = raw[i].adj; if (raw[i].sid) it.sid = raw[i].sid; }); // א7: sid = מזהה השורה באתר (site-st.js)
    freeCheck(raw, pc.vm === 'ex' ? fh : null, null);
    const ppre = !fixed && !pc.biz && !cell ? promoPre(items, raw, pc, pd, br, p.dry === true && p.promos ? p.promos : await promosOf(db), Date.now(), null) : null; // 5.12.2026: מבצעים – לקוח פרטי
    const pnotes = fixed ? [] : priceRun(w, items, ppre ? ppre.raw2 : raw, pc, pd, br, costs, null, p.floorOk === true);
    if (ppre) promoPost(items, ppre, null);
    snapCosts(items, costs);
    const dlu = dealMove(items, null, deals);
    if (p.qt) for (const it of items) { const k = it.pid ? ctOf(pd.get(it.pid)) : 0; if (k && !Number.isInteger(it.qty / k)) it.nc = true; } // הצעת מחיר (גם מלפני 21.12.2026): הכמות והמחיר כבר סוכמו – לא נחסמת
    cartons(items, pd, await isWs(tx, db, custId), null, cell);
    discFix(items); // 16.12.2026: תצוגת הנחה בשורה שהמחיר שלה השתנה בדרך (מבצע וכו') – יורדת, המחיר נשאר
    if (!fixed) for (const it of items) if (it.pid && prods.get(it.pid).get('on') === false) throw pre('prod-off', `המוצר "${it.n}" לא זמין`);
    const ct = cell ? cellTotal(items, cell, plans) : { total: totalOf(items), calc: null };
    const total = ct.total;
    if (ct.calc) cell.calc = ct.calc;
    // 27.12.2026 (הזמנות בווצאפ; שרת בלבד, לא מקלט): dry – חישוב בלי שום כתיבה; expect – הסכום שהלקוח אישר, ואם המחיר השתנה בינתיים לא נוצרת הזמנה
    if (p.dry === true) { out = Object.assign({ dry: true, total, vm: pc.vm, items: items.map((it) => ({ pid: it.pid || '', n: it.n, qty: it.qty, price: it.price })) }, sums(total, pc.vm, pc.vat, disc)); return; }
    if (typeof p.expect === 'number' && Math.round(p.expect * 100) !== Math.round(total * 100)) throw pre('price-changed', 'המחיר השתנה מאז שהלקוח אישר');
    const no = (q.exists && typeof q.get('n') === 'number' ? q.get('n') : 0) + 1;
    const now = Date.now();
    const warn = [];
    // 2.12.2026 (מלאי שמור): הזמנה חדשה רק שומרת (prod.r), q לא יורד עד שהסחורה יוצאת. האזהרה – לפי הזמין
    applyRsv(tx, db, w, prods, rsvMoves(br, items, 1, 'rsv'), { ord: ref.id, no }, warn);
    const doc = Object.assign({ no, src: p.src || 'staff', br, cust, items, total, status: 'new', by: w.uid, byName: w.name, at: now, upd: now, rv: 1, rsv: { on: true, at: now } }, { vm: pc.vm, vr: pc.vat }, sums(total, pc.vm, pc.vat, disc));
    if (disc) doc.disc = disc;
    if (p.sec) doc.sec = p.sec;
    if (Array.isArray(p.chk)) { const ck = [...new Set(p.chk.filter((x) => typeof x === 'string' && ID_RE.test(x) && items.some((it) => it.pid === x)))].slice(0, MAX_ITEMS); if (ck.length) doc.chk = ck; } // 7.12.2026 (חלק ב): מוצרים "לבדיקה" (המזכירה)
    if (p.web && typeof p.web === 'object') doc.web = p.web; // 7.12.2026: הזמנה מדף הקישור (ord-web.js) – { ship, cid? }. לא מקלט של createOrder
    if (p.site && typeof p.site === 'object') doc.site = p.site; // 8.12.2026 (א6): הזמנה מהאתר (site-ord.js). לא מקלט של createOrder
    if (isNum(p.rsvDue)) doc.rsv.due = p.rsvDue;
    if (typeof p.qt === 'string' && p.qt) doc.qt = p.qt;
    if (note) doc.note = note;
    if (custId) doc.custId = custId;
    if (cell && cell.n + Object.keys(cell).length > 2) doc.cell = cell;
    tx.set(ref, doc);
    dealWrite(tx, db, dlu, now);
    tx.set(seq, { n: no });
    tx.set(logRef(db, ref.id), logData(w, 'create', `₪${total}${doc.cell && doc.cell.n ? ` · ${doc.cell.n} קווים לניוד${doc.cell.ack ? ' (אושר למרות ניוד קודם)' : ''}` : ''}${disc ? ` · הנחה ${disc}%` : ''}${pnotes.length ? ' · מחיר שונה: ' + pnotes.join('; ') : ''}`));
    out = Object.assign({ id: ref.id, no, total, gross: doc.gross, dup: false, warn }, ct.calc ? { calc: ct.calc, hint: ct.hint || null } : {});
  });
  return out;
}

// updateOrder({ id, items, cust?, note? }) – עד "שולם" או חשבונית (ולא בוטלה). מנהל או עובד עם ord בסניף; אחרי שנשלחה/יצאה/הושלמה – מנהל בלבד. מלאי מתעדכן לפי ההפרש.
async function updateOrder(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'items', 'cust', 'note', 'total', 'cell', 'disc', 'ver']); // ver (משוב סבב 3, רשות): ord.upd שהמסך מכיר – השתנתה בינתיים → stale (מסך הליקוט)
  const id = idOf(input.id, 'הזמנה');
  if (input.ver !== undefined && (typeof input.ver !== 'number' || !Number.isFinite(input.ver))) throw bad('bad-field', 'ver לא תקין');
  const disc = discIn(input.disc);
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  // 8.12.2026 (א6): שורה במחיר שלילי / יותר מ-50 שורות – רק בהזמנה מהאתר (שורות ההנחה/הזיכוי שלה, עד 60 פריטים). נבדק שוב בטרנזקציה. אחרת – כמו קודם
  const neg = Array.isArray(input.items) && (input.items.length > MAX_ITEMS || input.items.some((it) => it && typeof it === 'object' && typeof it.price === 'number' && it.price < 0)) && isSite((await ref.get()).data());
  const raw = input.items === undefined ? null : rawItems(input.items, neg);
  const cust = input.cust === undefined ? null : cleanCust(input.cust);
  const note = input.note === undefined ? null : txt(input.note, 300, 'bad-note', 'הערה');
  if (input.cell !== undefined) needCell(w);
  const fh = await freeHits(db, w, raw, '', ref);
  let out = null;
  await db.runTransaction(async (tx) => {
    const [s, c] = await tx.getAll(ref, db.doc('ordcfg/main'));
    ordAccess(w, s.exists ? s.data() : null);
    const d = s.data();
    // 17.12.2026 (החלטת בעל העסק): עריכה בכל שלב עד חשבונית, כל עוד לא שולם. שולם – נעול (תיקון = הזמנה חדשה).
    // אחרי שההזמנה נסגרה (נשלח / יצא / הושלם) – מנהל בלבד. הזמנה מהאתר – כמו קודם (רק בשלבים הפתוחים ולפני "נשלח").
    if (d.status === 'cancel') throw pre('locked', 'ההזמנה בוטלה');
    if (d.status === 'paid' || d.paid) throw pre('locked', 'ההזמנה שולמה – אי אפשר לשנות אותה. לתיקון – הזמנה חדשה');
    if (isSite(d) && (!PAYABLE.includes(d.status) || d.shp)) throw pre('locked', 'הזמנה מהאתר שנשלחה – אי אפשר לשנות אותה');
    if (d.inv) throw pre('locked', 'להזמנה יש חשבונית – אי אפשר לשנות אותה. תיקון – בזיכוי'); // שלב 4
    if (d.dv && Array.isArray(d.dv.dl)) throw pre('locked', 'חלק מההזמנה כבר סופק – אי אפשר לשנות פריטים. תיקון – בזיכוי'); // 3.12.2026 (משלוחים, dlv.js)
    if ((!PAYABLE.includes(d.status) || d.shp) && w.role !== 'manager') throw deny('manager-only', 'ההזמנה כבר נשלחה – עריכה רק למנהל'); // 17.12.2026
    if (input.ver !== undefined && d.upd !== input.ver) throw pre('stale', 'ההזמנה השתנתה בינתיים. טענו אותה מחדש ונסו שוב');
    const site = isSite(d); // 8.12.2026 (א6): הזמנה מהאתר – מחירים קבועים, רק הורדה/הקטנה (siteLines), בלי הנחה כללית
    if (site && raw && d.pk && d.pk.st === 'ok') throw pre('site-charged', 'הזמנה מהאתר: הליקוט הסתיים והסכום נשלח לחיוב באתר. אי אפשר לשנות פריטים – רק ביטול (מנהל)'); // א7: החיוב באתר – פעם אחת, לפי סיום הליקוט (site-st.js)
    if (!site && raw && raw.some((x) => x.price < 0)) throw bad('bad-price', 'מחיר: מספר בין 0 ל-1,000,000');
    if (!site && raw && raw.length > MAX_ITEMS) throw bad('bad-items', `פריטים: 1 עד ${MAX_ITEMS}`);
    if (site && input.cell !== undefined) throw pre('site-locked', 'הזמנה מהאתר – המחירים נקבעו באתר (בלי חבילות והנחה ידנית)'); // סבב 1: cell משנה total/gross
    if (site && disc !== undefined && disc !== (d.disc || 0)) throw pre('site-locked', 'הזמנה מהאתר – המחירים וההנחות נקבעו באתר');
    // 14.11.2026: מחיר ברירת מחדל ומינימום – כמו ביצירה. הזמנה עם vm שומרת את אופן המחירים ואחוז המע"מ שלה; הזמנה ישנה בלי vm – בלי שדות חדשים
    const prc = await priceCtx(tx, db, typeof d.custId === 'string' && ID_RE.test(d.custId) ? d.custId : '', raw ? raw.filter((x) => x.pid).map((x) => x.pid) : [], c);
    if (d.vm === 'ex' || d.vm === 'inc') prc.vm = d.vm;
    if (isNum(d.vr)) prc.vat = d.vr;
    if (disc !== undefined && disc !== (d.disc || 0)) { if (!d.vm) throw bad('no-vm', 'הנחה כללית – רק בהזמנה שנוצרה מהגרסה הזו ואילך'); discOk(w, disc, prc); if (!disc && w.role !== 'manager') throw deny('manager-only', 'הנחה כללית על ההזמנה – מנהל בלבד'); }
    const pc0 = await prepCell(tx, db, w, input, cust || d.cust || {}, d.cell && d.cell.calc ? d.cell : null);
    let cell = pc0.cell;
    const upd = { upd: Date.now() };
    const warn = [];
    const notes = [];
    // 3.12.2026 (החלטת בעל העסק): עריכה של הזמנה rv:1 שהשמירה שלה פגה (rsv.rel) ועוד לא יצאה/בוטלה – שומרים מלאי מחדש לכל הכמויות,
    // מאפסים את מצב השחרור (rel, wn) ואת ספירת 7 הימים (upd = עכשיו). יומן ההזמנה (act 'rsvre') ו-stockLog (why 'rsvre')
    const reRsv = isRv(d) && !rsvOn(d) && !!(d.rsv && d.rsv.rel) && !d.rsv.out && !d.rsv.cx;
    let reDone = false, dlu = null; // dlu – 15.12.2026: מאגר המבצעים
    if (raw) {
      const oldItems = Array.isArray(d.items) ? d.items : [];
      const prods = await loadProds(tx, db, raw.filter((x) => x.pid).map((x) => x.pid).concat(oldItems.filter((x) => x.pid).map((x) => x.pid)));
      // מוצר ישן שנמחק מהמאגר – מדלגים עליו בהחזרה
      const src = c.exists && c.get('src') && typeof c.get('src') === 'object' ? c.get('src')[d.br] : null;
      // שורה קיימת שנשארת עם אותו מוצר – שומרת את סניף המקור שלה, אלא אם נשלח אחר
      const pd = plain(prods);
      // 2.12.2026: הזמנה ששומרת מלאי – הבחירה "לפי המלאי" לא סופרת את השמירה של ההזמנה עצמה (היא משתחררת בעריכה)
      if (rsvOn(d)) for (const x of rsvMoves(d.br, oldItems.filter((y) => y && y.pid && pd.has(y.pid)), -1)) { const o = pd.get(x.pid); pd.set(x.pid, Object.assign({}, o, { r: Object.assign({}, o.r || {}, { [x.br]: r3(rOf(o, x.br) + x.rd) }) })); }
      let items;
      // 21.12.2026: אפליקציה ישנה לא שולחת nc – שורה שכבר נשמרה "ללא קרטון" נשארת כזו
      for (const x of raw) if (x.pid && x.nc === undefined && oldItems.some((y) => y && y.pid === x.pid && y.nc === true) && (!oldItems.some((y) => y && y.pid === x.pid && y.nc !== true)
        || (oldItems.some((y) => y && y.pid === x.pid && y.nc === true && y.qty === x.qty) && !oldItems.some((y) => y && y.pid === x.pid && y.nc !== true && y.qty === x.qty)))) x.nc = true;
      const deals = await loadDeals(tx, db, raw.filter((x) => x.pid).map((x) => x.pid).concat(oldItems.filter((x) => x && x.pid).map((x) => x.pid))); // 15.12.2026: מאגר המבצעים
      if (site) { items = siteLines(raw, oldItems); dlu = dealMove(items, oldItems, deals); }
      else {
      const costs = await loadCosts(tx, db, raw.filter((x) => x.pid).map((x) => x.pid));
      ({ items } = resolveItems(w, d.br, raw, pd, src));
      freeCheck(raw, prc.vm === 'ex' ? fh : null, oldItems);
      // 5.12.2026: מבצעים – לקוח פרטי, לפי תאריך ההזמנה; שורה שלא השתנתה ושכבר הופעל בה מבצע – נשארת כמו שהיא
      const pkeep = new Map();
      items.forEach((it, i) => { const o = oldItems.find((x) => x && x.pid && x.pr && x.pid === it.pid && x.qty === it.qty && raw[i] && raw[i].price != null && AC.ag(x.price) === AC.ag(raw[i].price)); if (o) pkeep.set(i, o.pr); });
      const cellNow = cell !== undefined ? cell : d.cell;
      const ppre = !prc.biz && !cellNow ? promoPre(items, raw, prc, pd, d.br, await promosOf(db), d.at || Date.now(), pkeep) : null;
      priceRun(w, items, ppre ? ppre.raw2 : raw, prc, pd, d.br, costs, new Set(oldItems.filter((x) => x && x.pid).map((x) => x.pid + '|' + x.price + '|' + x.qty)), false, noGift(oldItems, d.cell));
      if (ppre) promoPost(items, ppre, pkeep);
      snapCosts(items, costs, oldItems);
      dlu = dealMove(items, oldItems, deals);
      cartons(items, pd, d.vm !== 'inc' && await isWs(tx, db, d.custId), oldItems, cell !== undefined ? cell : d.cell, d.cell);
      discFix(items);
      }
      if (stkOut(d)) { // הזמנה ישנה, או הזמנה שהסחורה שלה כבר יצאה (17.12.2026: עריכה אחרי "נשלח"/"יצא"/"הושלם") – המלאי הפיזי לפי ההפרש
        const mv = invert(moves(d.br, oldItems.filter((x) => !x.pid || prods.has(x.pid))), 'edit').concat(moves(d.br, items).map((x) => Object.assign(x, { why: x.why === 'order' ? 'order' : x.why })));
        applyMoves(tx, db, w, prods, mv, { ord: id, no: d.no }, warn);
      } else if (rsvOn(d)) { // 2.12.2026 (החלטה 3): הקטנה משחררת, הגדלה שומרת עוד
        applyRsv(tx, db, w, prods, rsvMoves(d.br, oldItems.filter((x) => x.pid && prods.has(x.pid)), -1, 'edit').concat(rsvMoves(d.br, items, 1, 'edit')), { ord: id, no: d.no }, warn);
      } else if (reRsv) { // 3.12.2026: השמירה פגה – העריכה שומרת מחדש את כל הכמויות של ההזמנה (הפריטים החדשים)
        applyRsv(tx, db, w, prods, rsvMoves(d.br, items.filter((x) => x.pid && prods.has(x.pid)), 1, 'rsvre'), { ord: id, no: d.no }, warn);
        reDone = true;
      }
      upd.items = items;
      const pc = items.filter((it, i) => oldItems[i] && oldItems[i].pid === it.pid && oldItems[i].price !== it.price).map((it) => `${it.n}: ₪${oldItems[items.indexOf(it)].price} → ₪${it.price}`);
      notes.push(...pc);
      out = { warn };
    }
    // 12.11.2026 (החלטה 9, סבב 2): רק הניוד השתנה (בלי items) – בודקים את הפריטים השמורים מול הניוד החדש, כדי שביטול המתנה לא ישאיר מארז בודד ללקוח סיטונאי.
    // על עותק בלבד – הפריטים לא נשמרים מחדש. הזמנה בלי מוצרי cto (או לקוח לא סיטונאי) – לא נחסמת.
    if (!raw && cell !== undefined && Array.isArray(d.items) && d.items.some((x) => x && x.pid)) {
      const its = d.items.map((x) => Object.assign({}, x));
      const ws = d.vm !== 'inc' && await isWs(tx, db, d.custId);
      if (ws) cartons(its, plain(await loadProds(tx, db, its.filter((x) => x.pid).map((x) => x.pid))), ws, d.items, cell, d.cell);
    }
    if (reRsv && !raw) { // עריכה בלי שינוי פריטים (פרטים / הערה / ניוד) – שומרים מחדש את הפריטים הקיימים. אחרי כל הקריאות
      const its = (Array.isArray(d.items) ? d.items : []).filter((x) => x && x.pid);
      const pr = await loadProds(tx, db, its.map((x) => x.pid));
      applyRsv(tx, db, w, pr, rsvMoves(d.br, its.filter((x) => pr.has(x.pid)), 1, 'rsvre'), { ord: id, no: d.no }, warn);
      out = Object.assign(out || {}, { warn });
      reDone = true;
    }
    if (reDone) {
      const r0 = Object.assign({}, d.rsv);
      delete r0.rel; delete r0.wn;
      upd.rsv = Object.assign(r0, { on: true, re: upd.upd });
      notes.push('המלאי נשמר מחדש');
      out = Object.assign(out || {}, { re: true });
    }
    // סכום: מחושב מחדש כשהפריטים או הניוד השתנו. הזמנה בלי חבילות חדשות – סכום הפריטים (כמו קודם)
    if (raw || cell !== undefined) {
      const its = raw ? upd.items : (Array.isArray(d.items) ? d.items : []);
      const cl = cell !== undefined ? cell : (d.cell ? Object.assign({}, d.cell) : null);
      if (cl) delete cl.calc;
      const ct = cl && pc0.plans ? cellTotal(its, cl, pc0.plans) : { total: totalOf(its), calc: null };
      if (cl) { if (ct.calc) cl.calc = ct.calc; if (cell === undefined && (ct.calc || d.cell.calc)) cell = cl; }
      if (raw || ct.total !== d.total || ct.calc || (d.cell && d.cell.calc)) upd.total = ct.total;
      if (upd.total !== undefined && upd.total !== d.total) notes.push(`סכום ₪${d.total} → ₪${upd.total}`);
      out = Object.assign(out || {}, { total: ct.total }, ct.calc ? { calc: ct.calc, hint: ct.hint || null } : {});
    }
    if (d.vm && (upd.total !== undefined || (disc !== undefined && disc !== (d.disc || 0)))) {
      const dd = disc !== undefined ? disc : d.disc;
      Object.assign(upd, sums(upd.total !== undefined ? upd.total : d.total, prc.vm, prc.vat, dd));
      if (disc !== undefined && disc !== (d.disc || 0)) { upd.disc = disc ? disc : FV().delete(); notes.push(`הנחה ${d.disc || 0}% → ${disc}%`); }
      out = Object.assign(out || {}, { gross: upd.gross });
    }
    if (cust) upd.cust = cust;
    if (note !== null) upd.note = note;
    if (cell !== undefined) { upd.cell = cell && cell.n + Object.keys(cell).length > 2 ? cell : FV().delete(); notes.push('פרטי ניוד'); }
    tx.update(ref, upd);
    if (dlu) dealWrite(tx, db, dlu, Date.now());
    tx.set(logRef(db, id), logData(w, 'edit', notes.join('; ') || 'פרטים'));
    if (reDone) tx.set(logRef(db, id), logData(w, 'rsvre', `המלאי נשמר מחדש בעריכה (השמירה שוחררה ב-${new Date(d.rsv.rel).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' })}). ספירת ${RSV_DAYS} הימים מתחילה מחדש`));
  });
  return Object.assign({ ok: true }, out || {});
}

// setOrderStatus({ id, status }) – לפי טבלת NEXT.
async function setOrderStatus(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'status', 'force']); // force (משוב סבב 3): מנהל עוקף "הלקוח עוד לא אישר את השינויים"
  const id = idOf(input.id, 'הזמנה');
  const st = input.status;
  if (input.force !== undefined && input.force !== true) throw bad('bad-field', 'force לא תקין');
  if (!STATUSES.includes(st)) throw bad('bad-status', 'סטטוס לא מוכר');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    res = null;
    const s = await tx.get(ref);
    ordAccess(w, s.exists ? s.data() : null);
    const cur = s.get('status');
    const shp = s.get('shp');
    // 2.12.2026 (מלאי שמור): מעבר ל"יצא" / "הושלם" / "נשלח" בהזמנה במודל החדש שהמלאי שלה עוד לא ירד – המוצרים נקראים כאן (לפני כל כתיבה)
    const d0 = s.data();
    const xp = (st === 'out' || st === 'done') && !stkOut(d0) ? await loadProds(tx, db, (d0.items || []).filter((x) => x && x.pid).map((x) => x.pid)) : null;
    const xw = [];
    const xOut = () => { const r = xp ? rsvExit(tx, db, w, d0, id, xp, null, xw) : null; return r ? { rsv: r } : {}; };
    // משוב סבב 2: "נשלח" ללקוח בשוטף – התנאים נקראים מהלקוח בתוך הטרנזקציה (לא מהמכשיר)
    if (st === 'out' && cur === 'wait_pay' && shp) { res = { ok: true, status: 'wait_pay', dup: true }; return; }
    // משוב סבב 3 (סעיף 6, החלטה 20): יש שינויים בליקוט שהלקוח עוד לא אישר (pk.st 'chg', ord-pick.js) – אין "נשלח" / "ממתין לתשלום" / "יצא" / "הושלם".
    // מנהל עוקף רק עם force:true (נרשם ביומן). הזמנה בלי pk או עם pk.st 'ok' – כמו קודם.
    const pk = s.get('pk');
    const pkHold = !!(pk && pk.st === 'chg' && ['out', 'wait_pay', 'done'].includes(st) && st !== cur);
    if (pkHold && !(w.role === 'manager' && input.force === true)) throw pre('pick-chg', 'יש שינויים במוצרים שהלקוח עוד לא אישר. התקשרו ללקוח וסמנו "הלקוח אישר את השינויים"');
    let finF = '';
    const forced = () => { if (pkHold) tx.set(logRef(db, id), logData(w, 'pickforce', 'מנהל עקף אישור לקוח לשינויים')); if (finF) tx.set(logRef(db, id), logData(w, 'finforce', finF)); }; // אחרי כל הקריאות (טרנזקציה)
    // תיקון סבב 1 (ליקוי 3, ord-fin.js): לקוח עסקי (מ-1.12.2026 גם מיידי), הזמנה עם vm ומסמכים פעילים – "נשלח" / "ממתין לתשלום" מ"חדשה"/"בטיפול"/"ממתין לתשלום" לא מפיקים כאן חשבונית;
    // מסיימים ב"טופל" (תצוגה מקדימה ואישור). מנהל עוקף רק עם force:true (נרשם ביומן). לקוח פרטי / מיידי / מתג כבוי – כמו קודם
    // 1.12.2026 (החלטת בעל העסק): גם לקוח עסקי מיידי; וגם "שולם" → "יצא"/"הושלם" בלי חשבונית (היה מפיק חשבונית מס קבלה) – רק דרך "טופל" / מנהל עם force
    const finGate = !shp && s.get('vm') && ((st === 'out' && SHIP_FROM.includes(cur)) || (st === 'wait_pay' && ['new', 'work'].includes(cur)) || (cur === 'paid' && ['out', 'done'].includes(st) && !s.get('inv')));
    if (finGate) {
      const cid0 = s.get('custId');
      const [c0, a0] = await tx.getAll(db.doc('cust/' + (typeof cid0 === 'string' && ID_RE.test(cid0) ? cid0 : '_')), db.doc('arcfg/main'));
      const bt = c0.exists && c0.get('wholesale') === true && a0.exists && a0.get('on') === true;
      if (bt && !(w.role === 'manager' && input.force === true)) throw pre('use-fin', 'ללקוח עסקי מסיימים ב"טופל" – תצוגה מקדימה של החשבונית ואישור');
      if (bt) finF = 'מנהל עקף "טופל": ' + cur + '→' + st; // נרשם ב-forced(), אחרי כל הקריאות
    }
    if (st === 'out' && SHIP_FROM.includes(cur) && !shp && !isSite(d0)) {
      const cid = s.get('custId');
      const cs = typeof cid === 'string' && ID_RE.test(cid) ? await tx.get(db.doc('cust/' + cid)) : null;
      if (cs && cs.exists && AC.termsOfCust(cs.data()).b !== 'imm') {
        const ar = await ARD.planOrder(tx, db, w, s, 'ship'); // שלב 4 (החלטה 22): חשבונית מס ללקוח בשוטף – באותה טרנזקציה
        const now = Date.now();
        tx.update(ref, Object.assign({ status: 'wait_pay', shp: { at: now, by: w.uid }, upd: now }, xOut()));
        tx.set(logRef(db, id), logData(w, 'ship', cur + '→wait_pay'));
        forced();
        res = { ok: true, status: 'wait_pay' };
        arDoc(tx, db, w, id, ar, res);
        return;
      }
    }
    if (isSite(d0) && !(SITE_NEXT[cur] || []).includes(st)) throw pre(cur === 'cancel' || cur === 'done' ? 'bad-status' : 'site-locked', 'הזמנה מהאתר: התשלום נעשה באתר. אפשר רק "בטיפול", "יצא" ו"הושלם"'); // 8.12.2026 (א6)
    if (!isSite(d0) && !(NEXT[cur] || []).includes(st)) throw pre('bad-status', 'אי אפשר לעבור מהסטטוס הנוכחי לסטטוס הזה');
    // 30.11.2026 (ord-fin.js): "ממתין למשלוח" של לקוח עסקי (pkf) – "הגיע" רק מנהל (כאן) או שליח עם המתג dlv (orderArrived)
    if (s.get('pkf') && st === 'done' && w.role !== 'manager') throw deny('dlv-only', 'רק השליח או מנהל מסמנים "הגיע"');
    if (shp && st === 'work') throw pre('locked', 'ההזמנה נשלחה – אי אפשר להחזיר אותה לטיפול');
    const ar = cur === 'paid' && (st === 'out' || st === 'done') ? await ARD.planOrder(tx, db, w, s, 'out') : null; // שלב 4: לקוח עסקי ששילם – חשבונית מס קבלה כשהסחורה יוצאת
    tx.update(ref, Object.assign({ status: st, upd: Date.now() }, xOut()));
    tx.set(logRef(db, id), logData(w, 'status', cur + '→' + st));
    forced();
    if (ar) { res = { ok: true, status: st }; arDoc(tx, db, w, id, ar, res); }
  });
  await arAfter(w, res);
  return res || { ok: true, status: st };
}
// שלב 4: כתיבת המסמך שתוכנן (planOrder) באותה טרנזקציה, ורישום ביומן ההזמנה. res.ar – רק כשיש מסמך (מתג כבוי – התשובה כמו קודם)
function arDoc(tx, db, w, id, ar, res) {
  if (!ar) return;
  const r = ar.write();
  if (!r) return;
  res.ar = r;
  if (r.id) tx.set(logRef(db, id), logData(w, 'ardoc', `${{ inv: 'חשבונית מס', ir: 'חשבונית מס קבלה', rc: 'קבלה' }[r.t] || r.t} #${r.no}${r.draft ? ' (טיוטה)' : ''}`));
}
// אחרי הטרנזקציה: קובץ PDF ושליחה ללקוח (ar.js). כשל כאן לא מבטל את המסמך ולא את הפעולה – המסמך זמין להפקה ולשליחה מהכרטיס
async function arAfter(w, res) {
  if (!res || !res.ar || !res.ar.id) return;
  try { res.ar.sent = await require('./ar')._core.afterIssue(w, res.ar.id); } catch (e) { logger.error('orders: ar after failed', { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) }); }
}

const LL_PRE = 'o_'; // מזהה דטרמיניסטי ל-lineLog: o_<ordId>_<מספר הקו>
const portK = (r) => [r.d || '', r.phone || '', r.tz || ''].join('|');
// החלטה 32, תיקון סבב 1 (ליקוי 2): חותמת ההזמנה בסיום הליקוט – pk.fin = { due: הסכום לתשלום, k: הפריטים (שם, כמות, מחיר, מוצר) }.
// נכתבת כש-pk.st נהיה 'ok' (orderPick בלי שינויים / orderPickOk). "חויב" (amt) על הזמנה שהשתנתה מאז → pick-old עד ליקוט מחדש.
// אותו חישוב בדיוק במסך (orders-staff.js, pkKey). הזמנה ישנה בלי pk.fin – בלי בדיקה הזו (רק pk.st, כמו קודם)
const pickKey = (items) => JSON.stringify((Array.isArray(items) ? items : []).map((x) => [String((x && x.n) || '').slice(0, 80), x ? x.qty : null, x ? x.price : null, (x && x.pid) || '']));
const pickFin = (d) => ({ due: AC.payOf(d), k: pickKey(d && d.items) });
// markOrderPaid({ id, method, last4?, conf?, note?, amt? }) – "שולם" ידני. אחרי זה הסכום והפריטים נעולים.
// amt (החלטה 32, חלק א – "חויב" מול מסגרת): רק method 'link', רק אחרי ליקוט (pk.st 'ok') ומסגרת מאושרת (ord.auth), רק הסכום הסופי (אחרת amt-mismatch),
// ורק בתוך המסגרת (אחרת over-auth – קישור חדש ללקוח). בלי amt – כמו קודם.
// תיקון סבב 1: עסק עם "חיוב אחרי ליקוט" (private/pay.after) – method 'link' בלי amt נדחה (use-charge); שאר האמצעים כמו קודם.
// הזמנה שהשתנתה אחרי סיום הליקוט (pk.fin) – amt נדחה (pick-old) עד ליקוט מחדש.
async function markOrderPaid(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'method', 'last4', 'conf', 'note', 'proofId', 'amt', 'force']); // force (1.12.2026): מנהל עוקף "תשלום עסקי מכרטיס הלקוח"; proofId (שלב 4): אסמכתא לקבלה על חשבונית פתוחה (עובד – חובה, החלטה 25)
  if (input.force !== undefined && input.force !== true) throw bad('bad-field', 'force לא תקין');
  const id = idOf(input.id, 'הזמנה');
  if (!PAY_METHODS.includes(input.method)) throw bad('bad-method', 'בחרו אמצעי תשלום');
  const amtIn = input.amt === undefined ? undefined : money(input.amt, 'סכום החיוב');
  if (amtIn !== undefined && input.method !== 'link') throw bad('bad-method', 'חיוב מול מסגרת – בקישור לתשלום בלבד');
  if (input.proofId !== undefined && (typeof input.proofId !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(input.proofId))) throw bad('bad-proof', 'אסמכתא לא תקינה');
  const paid = { method: input.method };
  if (input.last4 != null && input.last4 !== '') {
    if (typeof input.last4 !== 'string' || !/^\d{4}$/.test(input.last4)) throw bad('bad-last4', '4 ספרות אחרונות: בדיוק 4 ספרות');
    paid.last4 = input.last4;
  }
  if (input.conf != null && input.conf !== '') {
    const c = txt(input.conf, 20, 'bad-conf', 'מספר אישור');
    if (!/^[0-9A-Za-z-]{1,20}$/.test(c)) throw bad('bad-conf', 'מספר אישור: ספרות/אותיות בלבד, עד 20');
    paid.conf = c;
  }
  if (input.note != null && input.note !== '') paid.note = txt(input.note, 200, 'bad-note', 'הערה');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    const [s, pp] = await tx.getAll(ref, db.doc('private/pay'));
    ordAccess(w, s.exists ? s.data() : null);
    siteNo(s.data()); // 8.12.2026 (א6): הזמנה מהאתר שולמה באתר – אין "שולם" (ולכן אין ordpay ואין חשבונית מס קבלה – בלי הכנסה כפולה)
    const cur = s.get('status');
    if (cur === 'paid' || cur === 'out' || cur === 'done') { res = { ok: true, dup: true }; return; }
    // 1.12.2026 (החלטה 4 של בעל העסק, ord-fin.js): לקוח עסקי, הזמנה עם vm, מסמכים פעילים ובלי חשבונית – התשלום נרשם מכרטיס הלקוח (קבלה), לא כאן.
    // מנהל עוקף רק עם force:true (נרשם ביומן). הזמנה שכבר יש לה חשבונית (מסלול "נשלח" הישן) – כמו קודם: קבלה על החשבונית
    let payF = false;
    if (!s.get('inv') && s.get('vm')) {
      const cid1 = s.get('custId');
      const [c1, a1] = await tx.getAll(db.doc('cust/' + (typeof cid1 === 'string' && ID_RE.test(cid1) ? cid1 : '_')), db.doc('arcfg/main'));
      if (c1.exists && c1.get('wholesale') === true && a1.exists && a1.get('on') === true) {
        if (!(w.role === 'manager' && input.force === true)) throw pre('use-card', 'תשלום של לקוח עסקי נרשם מכרטיס הלקוח (קבלה). את ההזמנה מסיימים ב"טופל"');
        payF = true;
      }
    }
    if (!PAYABLE.includes(cur)) throw pre('bad-status', 'ההזמנה בוטלה');
    if (amtIn === undefined && paid.method === 'link' && pp.exists && pp.get('after') === true) throw pre('use-charge', "בעסק הזה החיוב בקישור נעשה דרך 'חויב' אחרי הליקוט");
    // החלטה 36: עסק עם "חיוב אחרי ליקוט" – כל רישום תשלום (גם מזומן/העברה/טלפון/אחר) רק אחרי שהליקוט הסתיים (pk.st 'ok') ולא השתנה מאז (pk.fin).
    // לקוח בשוטף – כמו קודם. "חויב" (amt) נבדק למטה עם הקודים שלו. קבלה מכרטיס הלקוח (arReceipt) לא עוברת כאן – כסף שהתקבל בפועל נרשם כמו קודם
    if (amtIn === undefined && pp.exists && pp.get('after') === true) {
      const cid = s.get('custId'), cs0 = typeof cid === 'string' && ID_RE.test(cid) ? await tx.get(db.doc('cust/' + cid)) : null;
      if (!(cs0 && cs0.exists && AC.termsOfCust(cs0.data()).b !== 'imm')) {
        const pk = s.get('pk');
        if (!pk || pk.st !== 'ok') throw pre('pay-pick', 'אפשר לרשום תשלום רק אחרי שהליקוט הסתיים');
        if (pk.fin && typeof pk.fin === 'object') { const f = pickFin(s.data()); if (f.k !== pk.fin.k || agor(f.due) !== agor(pk.fin.due)) throw pre('pick-old', 'ההזמנה השתנתה אחרי הליקוט – יש ללקט מחדש לפני רישום התשלום'); }
      }
    }
    delete paid.fr;
    if (amtIn !== undefined) { // החלטה 32: "חויב" – הסכום הסופי, אחרי ליקוט, בתוך המסגרת
      const due = AC.payOf(s.data()), au = s.get('auth'), pk = s.get('pk');
      if (!au || !isNum(au.amt)) throw pre('no-auth', 'אין להזמנה מסגרת מאושרת. קודם "המסגרת אושרה"');
      if (!pk || pk.st !== 'ok') throw pre(pk ? 'pick-chg' : 'no-pick', pk ? 'יש שינויים שהלקוח עוד לא אישר' : 'החיוב – רק אחרי סיום הליקוט');
      if (pk.fin && typeof pk.fin === 'object') { const f = pickFin(s.data()); if (f.k !== pk.fin.k || agor(f.due) !== agor(pk.fin.due)) throw pre('pick-old', 'ההזמנה השתנתה אחרי הליקוט – יש ללקט מחדש'); }
      if (agor(amtIn) !== agor(due)) throw pre('amt-mismatch', `הסכום הסופי של ההזמנה הוא ₪${due}. אפשר לסמן "חויב" רק על הסכום הסופי`);
      if (agor(due) > agor(au.amt)) throw pre('over-auth', 'הסכום חורג מהמסגרת – יש לשלוח ללקוח קישור חדש');
      paid.fr = au.amt;
    }
    const now = Date.now();
    // 14.11.2026: הזמנה עם vm (מהגרסה הזו) – הסכום לתשלום הוא gross (כולל מע"מ והנחה). הזמנה ישנה – total, כמו קודם
    Object.assign(paid, { at: now, by: w.uid, amt: s.get('vm') && isNum(s.get('gross')) ? s.get('gross') : s.get('total') }); delete paid.pk; delete paid.rc; // pk/rc מנוסה קודם של הטרנזקציה לא נשארים
    // שלב 4: חשבונית פתוחה → קבלה; לקוח פרטי → חשבונית מס קבלה (החלטה 22). מתג כבוי – null, בלי שום קריאה נוספת שמשנה משהו
    const ar = await ARD.planOrder(tx, db, w, s, 'paid', Object.assign({}, paid, input.proofId ? { proofId: input.proofId } : {}));
    // ניוד: כל קו נרשם ב-lineLog (בדיקת ניוד חוזר בכל הסניפים) ובהיסטוריית ports של הלקוח (רק כשהמתג פעיל)
    const cl = s.get('cell'), lines = cellOn(w) && cl && Array.isArray(cl.lines) ? cl.lines.filter((l) => l && !l.nw && l.phone) : []; // קו חדש (nw) – לא ניוד
    if (lines.length) {
      const cid = s.get('custId'), cref = typeof cid === 'string' && ID_RE.test(cid) ? db.doc('cust/' + cid) : null;
      const cs = cref ? await tx.get(cref) : null;
      const old = await tx.get(db.collection('lineLog').where('ord', '==', id)); // 12.11.2026: רישומים קודמים של ההזמנה (גם ישנים עם מזהה אקראי)
      const d0 = new Date(now).toISOString().slice(0, 10), br0 = s.get('br');
      const lid = (i) => LL_PRE + id + '_' + i, keep = new Set(lines.map((l, i) => lid(i)));
      old.forEach((x) => { if (!keep.has(x.id)) tx.delete(x.ref); }); // אידמפוטנטי: רישום אחד לכל הזמנה+קו
      lines.forEach((l, i) => tx.set(db.collection('lineLog').doc(lid(i)), Object.assign({ phone: l.phone, br: br0, ord: id, at: now, by: w.uid }, l.tz ? { tz: l.tz } : {}, l.plan ? { plan: l.plan } : {}, l.carrier ? { carrier: l.carrier } : {})));
      if (cs && cs.exists) {
        const op = Array.isArray(cs.get('ports')) ? cs.get('ports') : (cs.get('port') ? [{ d: cs.get('port') }] : []);
        const ks = new Set(op.map(portK));
        const add = lines.map((l) => Object.assign({ d: d0, phone: l.phone }, l.tz ? { tz: l.tz } : {}, br0 && br0 !== NB ? { br: br0 } : {})).filter((r) => !ks.has(portK(r)));
        if (add.length) { tx.update(cref, { ports: op.concat(add).slice(-30), upd: now }); paid.pk = add.map(portK); } // pk: מה נוסף ללקוח – כדי שביטול "שולם" יסיר רק אותו
      }
    }
    // 17:47: "שולם" דרך קישור הספק → הכנסה של העסק + זיכוי אצל הספק (רשומת ordpay; מכשיר המנהל קולט אותה ליומן)
    const sup = paid.method === 'link' && pp.exists && pp.get('mode') === 'link' && pp.get('sup') && typeof pp.get('sup').id === 'string' ? pp.get('sup') : null;
    if (sup) {
      paid.sup = { id: sup.id, name: sup.name || '' };
      tx.set(db.doc('ordpay/' + id), { ord: id, no: s.get('no'), br: s.get('br'), amt: paid.amt, at: now, sup: paid.sup, st: 'paid', upd: now });
    }
    res = { ok: true, dup: false };
    if (ar) { const r = ar.write(); if (r && r.t === 'rc' && r.id) paid.rc = r.id; } // לפני עדכון ההזמנה – כדי ש-paid.rc יישמר
    if (payF) tx.set(logRef(db, id), logData(w, 'finforce', 'מנהל עקף "תשלום מכרטיס הלקוח"'));
    tx.update(ref, { status: s.get('shp') ? 'done' : 'paid', paid, upd: now }); // משוב סבב 2 (החלטה 15): הזמנה שנשלחה ושולמה – ישר "הושלם"
    tx.set(logRef(db, id), logData(w, 'paid', `${paid.method} ₪${paid.amt}${paid.last4 ? ' ****' + paid.last4 : ''}${paid.conf ? ' אישור ' + paid.conf : ''}${paid.fr != null ? ' (מסגרת ₪' + paid.fr + ')' : ''}`));
    if (ar && ar.res) { res.ar = ar.res; if (ar.res.id) tx.set(logRef(db, id), logData(w, 'ardoc', `${{ ir: 'חשבונית מס קבלה', rc: 'קבלה' }[ar.res.t] || ar.res.t} #${ar.res.no}${ar.res.draft ? ' (טיוטה)' : ''}`)); }
  });
  await arAfter(w, res);
  return res;
}

// 12.11.2026: ביטול ניוד של הזמנה (ביטול "שולם" / ביטול הזמנה ששולמה). קורא עכשיו, מחזיר פונקציה שכותבת (בטרנזקציה כל הקריאות לפני הכתיבות).
// מוחק את רישומי lineLog של ההזמנה (כל מזהה, לפי ord) ומסיר מ-ports של הלקוח את מה שנוסף: לפי paid.pk, ובהזמנה ישנה – רק רשומה זהה לגמרי.
async function linesUndo(tx, db, id, s) {
  const ll = await tx.get(db.collection('lineLog').where('ord', '==', id));
  const pd = s.get('paid') || {}, cl = s.get('cell'), lines = cl && Array.isArray(cl.lines) ? cl.lines.filter((l) => l && !l.nw && l.phone) : [];
  const cid = s.get('custId'), cref = lines.length && typeof cid === 'string' && ID_RE.test(cid) ? db.doc('cust/' + cid) : null;
  const cs = cref ? await tx.get(cref) : null;
  return () => {
    ll.forEach((x) => tx.delete(x.ref));
    if (!(cs && cs.exists && Array.isArray(cs.get('ports')))) return;
    let rm = null, brOk = () => true;
    if (Array.isArray(pd.pk)) rm = new Set(pd.pk);
    else if (ll.size && typeof pd.at === 'number') { // הזמנה ששולמה לפני התיקון: רק רשומה זהה לגמרי למה ש"שולם" כתב (תאריך, טלפון, ת"ז, סניף)
      const d0 = new Date(pd.at).toISOString().slice(0, 10), br0 = s.get('br'), bv = br0 && br0 !== NB ? br0 : undefined;
      rm = new Set(lines.map((l) => portK(Object.assign({ d: d0, phone: l.phone }, l.tz ? { tz: l.tz } : {}))));
      brOk = (r) => r.br === bv;
    }
    if (rm && rm.size) { // רשומה שהמשתמש העשיר אחר כך (חברה, נויד בפועל וכו') נשארת
      const op = cs.get('ports'), np = op.filter((r) => !(r && rm.has(portK(r)) && brOk(r) && !r.co && !r.act && !r.bph && !r.btz));
      if (np.length !== op.length) tx.update(cref, { ports: np, upd: Date.now() });
    }
  };
}

// unpayOrder({ id, reason }) – ביטול "שולם" (חוזר ל"ממתין לתשלום"). מנהל בלבד, עם סיבה (תשובה 3).
async function unpayOrder(request) {
  const w = await who(request);
  mgr(w);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'reason']);
  const id = idOf(input.id, 'הזמנה');
  const reason = txt(input.reason, 200, 'bad-reason', 'סיבה', true);
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    ordAccess(w, s.exists ? s.data() : null);
    siteNo(s.data()); // 8.12.2026 (א6)
    // משוב סבב 2: הזמנה שנשלחה (shp) ושולמה עוברת ישר ל-done – גם בה מנהל יכול לבטל "שולם" (חוזרת ל"ממתין לתשלום", ה-shp נשאר)
    if (s.get('status') !== 'paid' && !(s.get('status') === 'done' && s.get('shp') && s.get('paid'))) throw pre('bad-status', 'אפשר לבטל "שולם" רק בהזמנה במצב שולם');
    // שלב 4: התשלום נרשם בקבלה / בחשבונית מס קבלה – ביטול רק דרך המסמכים (ביטול קבלה / זיכוי), לא כאן
    if ((s.get('paid') && s.get('paid').rc) || (s.get('inv') && s.get('inv').t === 'ir')) throw pre('locked', 'התשלום נרשם בקבלה או בחשבונית מס קבלה. לביטול: "ביטול קבלה" (מנהל) או זיכוי');
    const undo = await linesUndo(tx, db, id, s); // 12.11.2026: ניוד שבוטל לא נשאר בהיסטוריה
    undo();
    if (s.get('paid') && s.get('paid').sup) tx.set(db.doc('ordpay/' + id), { st: 'void', upd: Date.now(), why: 'unpay' }, { merge: true });
    tx.update(ref, { status: 'wait_pay', paid: require('firebase-admin/firestore').FieldValue.delete(), upd: Date.now() });
    tx.set(logRef(db, id), logData(w, 'unpay', reason));
  });
  return { ok: true };
}

// cancelOrder({ id, reason }) – מכל מצב לפני "הושלם". הזמנה ששולמה – מנהל בלבד. המלאי חוזר.
async function cancelOrder(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'reason', 'restock']);
  const id = idOf(input.id, 'הזמנה');
  const reason = txt(input.reason, 200, 'bad-reason', 'סיבת ביטול', true);
  if (input.restock !== undefined && typeof input.restock !== 'boolean') throw bad('bad-field', 'החזרה למלאי: כן או לא');
  return cancelCore(T.tdb(), w, id, reason, input.restock === true);
}
// הביטול עצמו (טרנזקציה). א7: גם מהגשר ההפוך – הזמנה שבוטלה באתר (site-ord.js siteCancelled, w = הגשר כמנהל)
// opt.noOut (הגשר ההפוך): הסחורה כבר יצאה (יצא / נשלחה / המלאי הפיזי ירד) – locked בתוך הטרנזקציה, בלי ביטול (הגשר עובר להתראה)
async function cancelCore(db, w, id, reason, restock, opt) {
  const input = { restock };
  const ref = db.doc('ord/' + id);
  let res = null;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    ordAccess(w, s.exists ? s.data() : null);
    const d = s.data();
    if (d.status === 'cancel') { res = { ok: true, dup: true }; return; }
    if (d.status === 'done') throw pre('bad-status', 'הזמנה שהושלמה לא מבוטלת');
    if (opt && opt.noOut && (d.status === 'out' || d.shp || (d.dv && Array.isArray(d.dv.dl)) || stkOut(d))) throw pre('locked', 'ההזמנה כבר יצאה'); // א7: הגשר ההפוך
    if (isSite(d) && w.role !== 'manager') throw deny('manager-only', 'הזמנה מהאתר – רק מנהל יכול לבטל אותה'); // 8.12.2026 (א6, החלטה 6). ההחזר באתר – שלב א7
    // החלטה 21 (משוב סבב 2): הזמנה עם חשבונית (inv, שלב 4) – לאף אחד, רק זיכוי. הזמנה שנשלחה (shp) – מנהל בלבד, והמלאי חוזר רק עם restock:true.
    // הזמנה שלא נשלחה – כמו קודם (restock לא משנה כלום, המלאי חוזר תמיד)
    if (d.inv) throw pre('locked', 'להזמנה יש חשבונית – אי אפשר לבטל אותה. תיקון – בזיכוי');
    if (d.shp && w.role !== 'manager') throw pre('locked', 'ההזמנה נשלחה – רק מנהל יכול לבטל אותה');
    if (d.dv && Array.isArray(d.dv.dl)) throw pre('locked', 'ההזמנה סופקה (כולה או חלקה) – אי אפשר לבטל אותה. תיקון – בזיכוי'); // 3.12.2026 (משלוחים, dlv.js)
    const back = !d.shp || input.restock === true;
    if (d.status === 'paid') mgr(w); // 18:56: "יצא למשלוח" – גם עובד; "שולם" (לפני משלוח) – מנהל, כמו קודם
    const items = Array.isArray(d.items) ? d.items : [];
    const prods = await loadProds(tx, db, items.filter((x) => x.pid).map((x) => x.pid));
    const dlu = dealMove([], items, await loadDeals(tx, db, items.filter((x) => x && x.pid && isNum(x.dq) && x.dq > 0).map((x) => x.pid)), stkOut(d) && !(!d.shp || input.restock === true)); // 15.12.2026: יחידות המבצע חוזרות למאגר (לא כשהסחורה יצאה ולא חזרה למלאי)
    const undo = ['paid', 'out'].includes(d.status) ? await linesUndo(tx, db, id, s) : null; // 12.11.2026: ביטול הזמנה ששולמה מבטל גם את הניוד
    if (undo) undo();
    // 2.12.2026 (החלטה 3): הזמנה במודל החדש שהסחורה שלה עוד לא יצאה – רק משחררים את השמירה (שמירה שפגה – כלום). יצאה – כמו קודם (החלטה 21)
    const out0 = stkOut(d);
    if (out0 && back) applyMoves(tx, db, w, prods, invert(moves(d.br, items.filter((x) => !x.pid || prods.has(x.pid)))), { ord: id, no: d.no });
    const rel = rsvOn(d);
    if (rel) applyRsv(tx, db, w, prods, rsvMoves(d.br, crLess(d, items.filter((x) => x.pid && prods.has(x.pid))), -1, 'rsvcancel'), { ord: id, no: d.no });
    if (['paid', 'out'].includes(d.status) && d.paid && d.paid.sup) tx.set(db.doc('ordpay/' + id), { st: 'void', upd: Date.now(), why: 'cancel' }, { merge: true });
    const now = Date.now();
    dealWrite(tx, db, dlu, now);
    tx.update(ref, Object.assign({ status: 'cancel', cancel: Object.assign({ at: now, by: w.uid, reason, from: d.status }, d.shp ? { rs: back } : {}), upd: now }, rel ? { rsv: Object.assign({}, d.rsv, { on: false, cx: now }) } : {}));
    tx.set(logRef(db, id), logData(w, 'cancel', reason + (d.shp ? (back ? ' · הוחזר למלאי' : ' · בלי החזרה למלאי') : '') + (rel ? ' · המלאי השמור שוחרר' : '')));
    res = { ok: true, dup: false };
  });
  return res;
}

// markOrderCalled({ id }) – "חייגתי ללקוח".
async function markOrderCalled(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id']);
  const id = idOf(input.id, 'הזמנה');
  const db = T.tdb();
  const ref = db.doc('ord/' + id);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    ordAccess(w, s.exists ? s.data() : null);
    const now = Date.now();
    tx.update(ref, { calledAt: now, upd: now });
    tx.set(logRef(db, id), logData(w, 'called', ''));
  });
  return { ok: true };
}

// =====================================================================================
// תשלום: הקישור של העסק (מנהל־על) ופתיחתו מתוך הזמנה
// =====================================================================================
// getPayLink({ id, auto? }) – מחזיר את קישור הסליקה לפתיחה מיידית (האפליקציה לא מציגה אותו). רק להזמנה שעוד לא שולמה.
// 2026-11-12: auto:true (רק מהאפליקציה, לפתיחה בדפדפן הפנימי) – אם מנהל־העל שמר פרטי כניסה, מוחזרים גם auto:{user,pass} לצורך מילוי.
// בלי auto – אין שדה auto בתשובה. היומן: note 'auto' בלבד, בלי הערכים.
// 15.11.2026 (החלטה 32): send:true – הקישור נשלח ללקוח (ווטסאפ/SMS/שיתוף מהמכשיר); ביומן 'paySend' במקום 'payOpen'.
// בעסק עם "חיוב אחרי ליקוט" (private/pay.after) מוחזר גם fr – המסגרת (ArCalc.frameOf). בלי after – התשובה כמו קודם.
async function getPayLink(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['id', 'auto', 'send']);
  const id = idOf(input.id, 'הזמנה');
  if (input.auto !== undefined && typeof input.auto !== 'boolean') throw bad('bad-field', 'auto: true או false');
  if (input.send !== undefined && typeof input.send !== 'boolean') throw bad('bad-field', 'send: true או false');
  const db = T.tdb();
  const [s, p, c] = await Promise.all([db.doc('ord/' + id).get(), db.doc('private/pay').get(), input.auto === true ? db.doc(PAY_CRED).get() : null]);
  ordAccess(w, s.exists ? s.data() : null);
  siteNo(s.data()); // 8.12.2026 (א6): התשלום באתר
  if (!PAYABLE.includes(s.get('status'))) throw pre('bad-status', 'ההזמנה כבר שולמה או בוטלה');
  const link = p.exists && p.get('mode') === 'link' && typeof p.get('link') === 'string' ? p.get('link') : '';
  if (!link) throw pre('no-pay-link', 'לעסק לא הוגדר קישור תשלום. תשלום בטלפון.');
  let auto = null, note = '';
  if (c && c.exists && c.get('box')) {
    // פרטי הכניסה קשורים ל-host של הקישור שאליו נשמרו (בתוך המוצפן). host אחר – בלי auto. כשל פענוח – הקישור בלי auto (לא נכשלים)
    try {
      const v = CARD.open(CARD_ENC_KEY.value(), w.bizId, PAY_CRED, c.get('box'));
      if (v && typeof v.pass === 'string' && v.pass && typeof v.host === 'string' && v.host === new URL(link).hostname.toLowerCase()) auto = { user: typeof v.user === 'string' ? v.user : '', pass: v.pass };
      note = auto ? 'auto' : 'auto-host';
    } catch (e) { note = 'auto-fail'; } // בלי פרטי השגיאה
  }
  await db.collection(`ord/${id}/log`).add(logData(w, input.send === true ? 'paySend' : 'payOpen', note));
  const amt = AC.payOf(s.data()); // סבב 2 (ליקוי 6): הסכום לתשלום – gross בהזמנה עם vm, total בהזמנה ישנה
  const fr = p.get('after') === true ? { fr: AC.frameOf(amt, p.get('mg')) } : {};
  return Object.assign(auto ? { link, total: amt, auto } : { link, total: amt }, fr);
}

// פרטי כניסה לאתר הסליקה: undefined = בלי שינוי, null = מחיקה, { user?, pass } = שמירה. הערכים לא מופיעים בשום הודעת שגיאה.
const CTRL_RE = /[\u0000-\u001f\u007f]/;
function credOf(v) {
  if (v === undefined || v === null) return v;
  const e = () => bad('bad-cred', 'פרטי כניסה לא תקינים: סיסמה 1 עד 200 תווים, שם משתמש עד 120 תווים, בלי תווים מיוחדים');
  if (typeof v !== 'object' || Array.isArray(v)) throw e();
  for (const k of Object.keys(v)) if (!['user', 'pass'].includes(k)) throw e();
  const user = v.user == null ? '' : v.user;
  if (typeof user !== 'string' || user.length > 120 || CTRL_RE.test(user)) throw e();
  if (typeof v.pass !== 'string' || v.pass.length < 1 || v.pass.length > 200 || CTRL_RE.test(v.pass)) throw e();
  return { user: user.trim(), pass: v.pass };
}

// setBusinessPayLink({ bizId, mode: 'link'|'phone', link?, sup?, cred?, kind?, after?, mg?, chg? }) – מנהל־על בלבד. https בלבד, עד 500 תווים.
// 15.11.2026 (החלטה 32, חלק א): kind – אמצעי הגבייה: 'phone' (פרטי אשראי, mode 'phone') / 'link' / 'both' (שניהם, mode 'link'). after – חיוב רק אחרי ליקוט
// (רק עם קישור). mg – מרווח למסגרת 0–50 (ברירת מחדל 10). chg – 'man' / 'auto' (נשמר; בלי חיבור API מתנהג כמו ידני).
// שדה שלא נשלח – נשמר הקודם (אפליקציה ישנה ששולחת רק mode לא מאפסת), חוץ מ-mode 'phone' שמאפס after ו-kind.
// 2026-11-12: cred – פרטי כניסה לאתר (ראו credOf). רק במצב link; מעבר ל-phone מוחק אותם. בלי cred – הקיימים נשמרים.
async function setBusinessPayLink(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw deny('not-superadmin', 'הפעולה מותרת למנהל המערכת בלבד');
  const input = inputObject(request);
  onlyKeys(input, ['bizId', 'mode', 'link', 'sup', 'cred', 'kind', 'after', 'mg', 'chg']);
  const bizId = input.bizId;
  if (typeof bizId !== 'string' || !T.BIZ_RE.test(bizId)) throw bad('bad-biz', 'מזהה עסק לא תקין');
  const biz = await T.loadBiz(bizId);
  // לארג' פעמי במצב legacy (גם בלי מסמך b/largpeami) – הנתונים בשורש (bizPrefix = '')
  if (!biz || (!biz.exists && bizId !== T.BIZ0)) throw new HttpsError('not-found', 'העסק לא נמצא', { reason: 'no-biz' });
  if (!['link', 'phone'].includes(input.mode)) throw bad('bad-mode', 'בחרו: קישור או תשלום בטלפון');
  const db = getFirestore();
  const pfx = T.bizPrefix(biz);
  const payRef = db.doc(pfx + 'private/pay'), credRef = db.doc(pfx + PAY_CRED);
  const [old, oldCred] = await Promise.all([payRef.get(), credRef.get()]);
  let link = '';
  // 2026-11-12: במצב link בלי קישור (למשל עדכון פרטי כניסה בלבד) – הקישור הקיים נשמר (וגם הספק שלו, אם sup לא נשלח). אין קישור קיים – bad-link כמו קודם
  const keep = input.mode === 'link' && (input.link == null || (typeof input.link === 'string' && !input.link.trim()))
    && old.exists && old.get('mode') === 'link' && typeof old.get('link') === 'string' && old.get('link');
  if (input.mode === 'link') {
    link = keep ? old.get('link') : typeof input.link === 'string' ? input.link.trim() : '';
    let u = null;
    try { u = new URL(link); } catch (e) { /* */ }
    if (!u || u.protocol !== 'https:' || !u.hostname.includes('.') || link.length > 500 || /[\s<>"']/.test(link) || u.username || u.password) throw bad('bad-link', 'קישור לא תקין: חייב להתחיל ב-https:// ועד 500 תווים');
  }
  // 17:47: לאיזה ספק שייך הקישור (ספק קיזוז). { id, name } מתוך רשימת הספקים של העסק (cfg/main). null = בלי ספק
  let sup = null;
  if (keep && input.sup === undefined) { const o = old.get('sup'); sup = o && typeof o === 'object' && typeof o.id === 'string' ? { id: o.id, name: String(o.name || '') } : null; }
  if (input.mode === 'link' && input.sup != null) {
    const x = input.sup;
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-sup', 'ספק לא תקין');
    onlyKeys(x, ['id', 'name'], 'ספק');
    if (typeof x.id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(x.id)) throw bad('bad-sup', 'ספק לא תקין');
    sup = { id: x.id, name: txt(x.name, 60, 'bad-sup', 'שם הספק', true) };
  }
  const cred = credOf(input.cred);
  if (cred && input.mode !== 'link') throw bad('bad-cred', 'פרטי כניסה – רק לקישור תשלום');
  // החלטה 32: אמצעי גבייה, חיוב אחרי ליקוט, מרווח ואופן חיוב
  const o0 = old.exists ? old.data() : {};
  if (input.kind !== undefined && !['phone', 'link', 'both'].includes(input.kind)) throw bad('bad-kind', 'אמצעי גבייה: פרטי אשראי, קישור לתשלום או שניהם');
  const kind = input.kind !== undefined ? input.kind : input.mode === 'link' && o0.kind === 'both' ? 'both' : input.mode;
  if ((kind === 'phone') !== (input.mode === 'phone')) throw bad('bad-kind', 'אמצעי הגבייה לא תואם (פרטי אשראי = בלי קישור)');
  if (input.after !== undefined && typeof input.after !== 'boolean') throw bad('bad-field', 'חיוב אחרי ליקוט: כן או לא');
  if (input.after === true && input.mode !== 'link') throw bad('bad-after', 'חיוב אחרי ליקוט – רק עם קישור לתשלום');
  const after = input.mode === 'link' && (input.after !== undefined ? input.after : o0.after === true);
  const mgOk = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 50 && Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
  if (input.mg !== undefined && !mgOk(input.mg)) throw bad('bad-mg', 'אחוז מרווח: מספר בין 0 ל-50');
  const mg = input.mg !== undefined ? input.mg : mgOk(o0.mg) ? o0.mg : AC.MG0;
  if (input.chg !== undefined && !['man', 'auto'].includes(input.chg)) throw bad('bad-chg', 'אופן חיוב: ידני או אוטומטי');
  const chg = input.chg !== undefined ? input.chg : o0.chg === 'auto' ? 'auto' : 'man';
  const host = link ? new URL(link).hostname.toLowerCase() : '';
  const had = oldCred.exists;
  // פרטי הכניסה קשורים ל-host (בתוך המוצפן, ו-host גלוי לצדו להחלטה כאן). קישור ל-host אחר בלי cred חדש – הישנים נמחקים
  const box = cred ? CARD.seal(CARD_ENC_KEY.value(), bizId, PAY_CRED, Object.assign({}, cred, { host })) : null; // לפני הכתיבה: מפתח חסר → שום דבר לא נשמר
  const del = had && !box && (cred === null || input.mode !== 'link' || oldCred.get('host') !== host);
  const hasCred = !!box || (cred === undefined && input.mode === 'link' && had && !del);
  const now = Date.now();
  const b = db.batch();
  b.set(payRef, { mode: input.mode, link, sup, at: now, by: uid, kind, after, mg, chg });
  if (box) b.set(credRef, { box, host, at: now, by: uid });
  else if (del) b.delete(credRef);
  const ext = Object.assign(kind === 'both' ? { kind } : {}, after ? { after } : {}, mg !== AC.MG0 ? { mg } : {}, chg !== 'man' ? { chg } : {}); // החלטה 32 – רק מה שאינו ברירת מחדל
  b.set(db.doc(pfx + 'ordcfg/main'), { pay: Object.assign({ mode: input.mode, has: !!link, cred: hasCred }, sup ? { sup } : {}, ext), upd: now }, { mergeFields: ['pay', 'upd'] }); // pay מוחלף כולו (בלי sup ישן)
  b.set(db.collection(`b/${bizId}/audit`).doc(), { by: uid, t: now, act: 'setBusinessPayLink', note: input.mode + (link ? ':' + new URL(link).hostname : '') + (sup ? ' sup=' + sup.id : '') + (box ? ' cred:set' : del ? ' cred:del' : '') + (kind === 'both' ? ' kind=both' : '') + (after ? ' after' : '') + (mg !== AC.MG0 ? ' mg=' + mg : '') + (chg !== 'man' ? ' chg=' + chg : '') });
  await b.commit();
  return { ok: true, bizId, mode: input.mode, has: !!link, sup, cred: hasCred, kind, after, mg, chg };
}

// 2026-11-12: copyF – השדות (וסדרם) ב"העתק פרטי לקוח" של הזמנת ניוד. רשימה סגורה + 'x:'+מפתח של שדה חופשי מ-custcfg/main.xKeys.
// שדות הלקוח: name, phone, phs (טלפונים נוספים), tz, mail, st/city/fl/apt (כתובת), bank..od (שדות המידע).
// שדות ההזמנה: lines (קווים לניוד), no (מספר הזמנה), total. כרטיס: cnum, cexp, cname, ccvv (נחשף רק ב-getCard act:'copyAll').
const COPY_F = ['name', 'phone', 'phs', 'tz', 'mail', 'st', 'city', 'fl', 'apt', 'bank', 'prod', 'due', 'orig', 'stat', 'note', 'od', 'lines', 'no', 'total', 'cnum', 'cexp', 'cname', 'ccvv'];
const COPY_MAX = 40;
const XK_RE = /^x[0-9a-z_]{1,20}$/; // כמו customers.js
async function copyFOf(v) {
  const e = () => bad('bad-copyf', 'רשימת השדות להעתקה לא תקינה');
  if (!Array.isArray(v) || v.length > COPY_MAX) throw bad('bad-copyf', `שדות להעתקה: עד ${COPY_MAX}`);
  let xk = null;
  const out = [];
  for (const k of v) {
    if (typeof k !== 'string' || out.includes(k)) throw e();
    if (k.startsWith('x:')) {
      if (!XK_RE.test(k.slice(2))) throw e();
      if (!xk) { const c = await T.tdb().doc('custcfg/main').get(); xk = (c.exists && Array.isArray(c.get('xKeys')) ? c.get('xKeys') : []).map((x) => x && x.k).filter((x) => typeof x === 'string'); }
      if (!xk.includes(k.slice(2))) throw bad('bad-copyf', 'שדה נוסף לא מוגדר: ' + k.slice(2, 25));
    } else if (!COPY_F.includes(k)) throw e();
    out.push(k);
  }
  return out;
}

// setOrderCfg({ src: { <br>: 'stock' | <br> } }) – מנהל העסק (או מנהל־על). מקור המלאי לכל סניף (16:42).
async function setOrderCfg(request) {
  const w = await who(request);
  mgr(w);
  const input = inputObject(request);
  onlyKeys(input, ['src', 'vat', 'nc', 'copyF', 'web', 'wn']);
  if (input.wn !== undefined) { // 7.12.2026 (חלק ג): הודעות ווטסאפ אוטומטיות לפי סטטוס (ord-notify.js) – ordcfg/main.wn = { <אירוע>: true/false }. שינוי חלקי
    const x = input.wn, EVS = require('./ord-notify')._core.EV;
    if (Object.keys(input).length > 1 || !x || typeof x !== 'object' || Array.isArray(x) || !Object.keys(x).length) throw bad('bad-wn', 'הגדרה לא תקינה');
    onlyKeys(x, EVS, 'הודעות ווטסאפ');
    for (const v of Object.values(x)) if (typeof v !== 'boolean') throw bad('bad-wn', 'ערך: true או false');
    const db = T.tdb();
    await db.doc('ordcfg/main').set({ wn: x, upd: Date.now() }, { merge: true });
    const wn = ((await db.doc('ordcfg/main').get()).get('wn')) || {};
    if (w.biz.exists) await getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: Date.now(), act: 'setOrderCfg', note: ('wn=' + Object.entries(x).map(([k, v]) => k + ':' + v).join(',')).slice(0, 500) });
    return { ok: true, wn };
  }
  if (input.web !== undefined) { // 7.12.2026: דף הזמנה בקישור (ord-web.js) – הגדרה נפרדת. ordcfg/main.web = { on, url }
    const x = input.web;
    if (Object.keys(input).length > 1 || !x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-web', 'הגדרה לא תקינה');
    onlyKeys(x, ['on'], 'דף ההזמנה');
    if (typeof x.on !== 'boolean') throw bad('bad-web', 'on: true או false');
    if (w.biz && w.biz.features && w.biz.features.sp === true) throw pre('feature-off', 'דף ההזמנה לא זמין בעסק הזה');
    const web = { on: x.on, url: require('./ord-web')._core.pageUrl(w.bizId) };
    await T.tdb().doc('ordcfg/main').set({ web, upd: Date.now() }, { merge: true });
    if (w.biz.exists) await getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: Date.now(), act: 'setOrderCfg', note: 'web=' + x.on });
    return { ok: true, web };
  }
  if (input.copyF !== undefined) { // הגדרה נפרדת (כמו nc). נשמר ב-ordcfg/main.copyF
    if (input.src !== undefined || input.vat !== undefined || input.nc !== undefined) throw bad('bad-copyf', 'שדות להעתקה – הגדרה נפרדת');
    const copyF = await copyFOf(input.copyF);
    await T.tdb().doc('ordcfg/main').set({ copyF, upd: Date.now() }, { merge: true });
    if (w.biz.exists) await getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: Date.now(), act: 'setOrderCfg', note: ('copyF=' + copyF.join(',')).slice(0, 500) });
    return { ok: true, copyF };
  }
  if (input.nc !== undefined) { // 2026-11-12: שורה בלי מחיר עלות ברווחיות – 'skip' (לא נספרת, ומסומנת) או 'zero' (עלות 0). נשמר ב-ordcfg/main.nc
    if (!['skip', 'zero'].includes(input.nc)) throw bad('bad-nc', 'הגדרה לא תקינה');
    if (input.src !== undefined || input.vat !== undefined) throw bad('bad-nc', 'שורות בלי עלות – הגדרה נפרדת');
    await T.tdb().doc('ordcfg/main').set({ nc: input.nc, upd: Date.now() }, { merge: true });
    if (w.biz.exists) await getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: Date.now(), act: 'setOrderCfg', note: 'nc=' + input.nc });
    return { ok: true, nc: input.nc };
  }
  if (input.vat !== undefined) { // אחוז מע"מ (0 עד 100, עד שתי ספרות אחרי הנקודה) – נשמר ב-ordcfg/main.vat
    const v = input.vat;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100 || Math.abs(Math.round(v * 100) - v * 100) > 1e-6) throw bad('bad-vat', 'אחוז מע"מ: מספר בין 0 ל-100');
    await T.tdb().doc('ordcfg/main').set({ vat: v, upd: Date.now() }, { merge: true });
    if (input.src === undefined) {
      const w0 = w;
      if (w0.biz.exists) await getFirestore().collection(`b/${w0.bizId}/audit`).add({ by: w0.uid, t: Date.now(), act: 'setOrderCfg', note: 'vat=' + v });
      return { ok: true, vat: v };
    }
  }
  const src = input.src;
  if (!src || typeof src !== 'object' || Array.isArray(src)) throw bad('bad-src', 'הגדרה לא תקינה');
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (!w.branches.some((b) => b.id === k)) throw bad('bad-src', 'סניף לא קיים: ' + String(k).slice(0, 20));
    if (v !== 'stock' && !w.activeBr.includes(v)) throw bad('bad-src', 'סניף מקור לא פעיל');
    out[k] = v;
  }
  const db = T.tdb();
  await db.doc('ordcfg/main').set({ src: out, upd: Date.now() }, { merge: true });
  if (w.biz.exists) await getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: Date.now(), act: 'setOrderCfg', note: Object.entries(out).map(([k, v]) => k + '=' + v).join(';').slice(0, 500) });
  return { ok: true, src: out };
}

// =====================================================================================
// קטלוג (fb/ord-catalog): קטגוריות, ייבוא מוצרים, העברה ידנית, מחיר סיטונאי
// =====================================================================================
const crypto = require('crypto');
const NO_CAT_NAME = 'ללא קטגוריה';
const catIdOf = (name, parent) => (parent ? 's_' : 'c_') + crypto.createHash('sha1').update((parent || '') + '|' + name).digest('hex').slice(0, 16);

// saveCat({ id?, name, parent?, ord? }) – מנהל. parent ריק = קטגוריה; מלא = תת־קטגוריה של קטגוריה קיימת.
// 26.11.2026 (קטגוריה חובה במוצר חדש): גם מי שמורשה להוסיף מוצר פותח קטגוריה / תת קטגוריה חדשה מתוך טופס המוצר –
// מנהל (הזמנות או קופה), או עובד עם ord / prc בעסק עם הזמנות. עובד רק יוצר: בלי id ובלי סדר, וקטגוריה שכבר קיימת (אותו שם) לא משתנה.
async function saveCat(request) {
  const w = await requireStaff(request);
  const f = (w.biz && w.biz.features) || {};
  const isMgr = w.role === 'manager';
  if (!w.superadmin && !(f.orders === true || (isMgr && f.pos === true))) T.requireFeature(w.biz, 'orders');
  if (!isMgr && !(hasPerm(w, 'ord') || hasPerm(w, 'prc'))) throw deny('no-perm', 'אין לך הרשאה להוסיף קטגוריה. פנה למנהל.');
  const input = inputObject(request);
  onlyKeys(input, ['id', 'name', 'parent', 'ord']);
  if (!isMgr && (input.id != null || input.ord != null)) throw deny('manager-only', 'שינוי קטגוריה קיימת – למנהל בלבד');
  const name = txt(input.name, 40, 'bad-name', 'שם הקטגוריה', true);
  const db = T.tdb();
  let parent = '';
  if (input.parent != null && input.parent !== '') {
    parent = idOf(input.parent, 'קטגוריה ראשית');
    const ps = await db.doc('cat/' + parent).get();
    if (!ps.exists || ps.get('parent')) throw bad('bad-parent', 'קטגוריה ראשית לא קיימת');
  }
  const ord = input.ord == null ? 0 : Math.max(0, Math.min(9999, Math.round(Number(input.ord) || 0)));
  const id = input.id != null ? idOf(input.id, 'קטגוריה') : catIdOf(name, parent);
  if (input.id != null && !(await db.doc('cat/' + id).get()).exists) throw new HttpsError('not-found', 'הקטגוריה לא נמצאה', { reason: 'no-cat' });
  if (!isMgr && (await db.doc('cat/' + id).get()).exists) return { ok: true, id, ex: true };
  const doc = { name, ord, upd: Date.now() };
  if (parent) doc.parent = parent;
  await db.doc('cat/' + id).set(doc, { merge: true });
  return { ok: true, id };
}

// importProducts({ reqId, br?, addQty: bool, rows:[{ name, price, barcode?, qty?, cat?, sub?, wp?, cost?, pk?, ct?, bpx? }] }) – מנהל, או עובד עם ord (סניפים שלו; גם wp ועלות – 00:12). עד 200 שורות למנה.
// התאמה: ברקוד, אחר כך קוד פריט (sku), אחר כך שם מדויק → עדכון (לא כפילות). כמות: מוצר חדש – כמות פתיחה; קיים – נוספת רק אם addQty. כל כמות = stockLog why:'in'.
// cat/sub = שמות; קטגוריה שלא קיימת נוצרת (מזהה קבוע לפי השם – ייבוא חוזר לא משכפל). שורה שגויה – נדחית ומוחזרת ב-bad, השאר נשמרות.
async function importProducts(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['reqId', 'br', 'addQty', 'skipEx', 'rows']);
  return prodRows(w, input);
}
// הסניף של מנת ייבוא (אותו כלל לייבוא הישן ולייבוא ברקע – imports.js)
function prodBr(w, inBr, rows) {
  const anyQty = rows.some((r) => r && r.qty != null && r.qty !== '' && r.qty !== 0);
  return anyQty ? brOf(w, inBr) : (hasBranches(w) && inBr ? brOf(w, inBr) : (hasBranches(w) ? null : NB));
}
// 11.11.2026 (ייבוא ברקע): הליבה של importProducts – משותפת לייבוא הישן (קריאה מהטלפון) ולעיבוד בשרת (imports.js). בלי שינוי בתוצאה.
// input = { reqId, br, addQty, rows }. הסימון ordcfg/req_<reqId> (עם התוצאה) – ניסיון חוזר לא מכפיל.
async function prodRows(w, input) {
  // החלטה 23:19: גם עובד עם ord מייבא – רק לסניף שלו (חובה לבחור סניף כשיש סניפים). החלטה 00:12: כולל עלות וסיטונאי
  const staff = w.role !== 'manager';
  if (staff && hasBranches(w) && (input.br == null || input.br === '')) throw bad('bad-br', 'בחרו סניף');
  const reqId = reqIdOf(input);
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > MAX_IMPORT) throw bad('bad-rows', `שורות: 1 עד ${MAX_IMPORT}`);
  const br = prodBr(w, input.br, input.rows);
  const addQty = input.addQty === true;
  const skipEx = input.skipEx === true; // 12.11.2026: מוצר שכבר קיים (לפי ברקוד/שם) – לא נוגעים בו בכלל
  const ok = []; const badRows = [];
  input.rows.forEach((r, i) => {
    try {
      if (!r || typeof r !== 'object' || Array.isArray(r)) throw bad('bad-row', 'שורה לא תקינה');
      onlyKeys(r, ['name', 'price', 'barcode', 'qty', 'cat', 'sub', 'wp', 'cost', 'pk', 'ct', 'note', 'sku', 'sup'], 'שורה');
      const o = { i, name: txt(r.name, 60, 'bad-name', 'שם המוצר', true), price: money(r.price, 'מחיר') };
      const bc = r.barcode == null ? '' : String(r.barcode).trim();
      if (bc && !/^[0-9A-Za-z-]{3,30}$/.test(bc)) throw bad('bad-barcode', 'ברקוד לא תקין');
      o.barcode = bc;
      o.qty = r.qty == null || r.qty === '' ? 0 : qtyOf(r.qty, true);
      if (r.wp != null && r.wp !== '') o.wp = money(r.wp, 'מחיר סיטונאי');
      if (r.cost != null && r.cost !== '') o.cost = money(r.cost, 'עלות');
      for (const k of ['pk', 'ct']) if (r[k] != null && r[k] !== '' && r[k] !== 0) { const v = qtyOf(r[k]); if (!Number.isInteger(v)) throw bad('bad-qty', 'מארז/קרטון: מספר שלם'); o[k] = v; }
      if (r.note != null && r.note !== '') o.note = txt(r.note, 500, 'bad-note', 'הערות');
      if (r.sku != null && r.sku !== '') o.sku = txt(String(r.sku), 30, 'bad-sku', 'קוד פריט');
      if (r.sup != null && r.sup !== '') o.sup = txt(String(r.sup), 60, 'bad-sup', 'ספק');
      if (r.cat != null && r.cat !== '') o.cat = txt(r.cat, 40, 'bad-cat', 'קטגוריה');
      if (r.sub != null && r.sub !== '') { if (!o.cat) throw bad('bad-cat', 'תת־קטגוריה בלי קטגוריה'); o.sub = txt(r.sub, 40, 'bad-cat', 'תת־קטגוריה'); }
      ok.push(o);
    } catch (e) { badRows.push({ i, reason: (e.details && e.details.reason) || 'bad-row', msg: String(e.message || '').slice(0, 120) }); }
  });
  const db = T.tdb();
  const mark = db.doc('ordcfg/req_' + reqId);
  const res = { ok: true, dup: false, added: 0, updated: 0, same: 0, bad: badRows };
  if (!ok.length) return res;
  let upPids = [];
  await db.runTransaction(async (tx) => {
    upPids = [];
    const m = await tx.get(mark);
    if (m.exists) { Object.assign(res, m.get('res') || {}, { dup: true }); return; }
    const byBc = new Map(); const byName = new Map(); const bySku = new Map();
    const skus = [...new Set(ok.map((o) => o.sku).filter(Boolean))];
    for (let k = 0; k < skus.length; k += 30) (await tx.get(db.collection('prod').where('sku', 'in', skus.slice(k, k + 30)))).forEach((s) => { if (!bySku.has(s.get('sku'))) bySku.set(s.get('sku'), s); });
    const bcs = [...new Set(ok.map((o) => o.barcode).filter(Boolean))];
    const names = [...new Set(ok.map((o) => o.name))];
    for (let k = 0; k < bcs.length; k += 30) (await tx.get(db.collection('prod').where('barcode', 'in', bcs.slice(k, k + 30)))).forEach((s) => { if (!byBc.has(s.get('barcode'))) byBc.set(s.get('barcode'), s); });
    for (let k = 0; k < names.length; k += 30) (await tx.get(db.collection('prod').where('name', 'in', names.slice(k, k + 30)))).forEach((s) => { if (!byName.has(s.get('name'))) byName.set(s.get('name'), s); });
    const cats = new Map();
    // 26.11.2026 (החלטת בעל העסק): מוצר חדש מקובץ בלי קטגוריה נכנס תחת "ללא קטגוריה" (נוצרת רק אם נדרשה). מוצר קיים – לא משתנה
    const noCat = catIdOf(NO_CAT_NAME, '');
    if (ok.some((o) => !o.cat)) cats.set(noCat, { name: NO_CAT_NAME, lazy: true });
    for (const o of ok) if (o.cat) { cats.set(catIdOf(o.cat, ''), { name: o.cat }); if (o.sub) cats.set(catIdOf(o.sub, catIdOf(o.cat, '')), { name: o.sub, parent: catIdOf(o.cat, '') }); }
    const catSnaps = cats.size ? await tx.getAll(...[...cats.keys()].map((id) => db.doc('cat/' + id))) : [];
    // 17.11.2026 (סנכרון כספית, תיקון סבב 1): עלות קודמת של מוצרים קיימים – להיסטוריית העלות (priceLog k:'c'). נקרא לפני כל כתיבה
    const oldCost = new Map();
    const exIds = [...new Set(ok.filter((o) => o.cost != null && !skipEx).map((o) => ((o.barcode && byBc.get(o.barcode)) || (o.sku && bySku.get(o.sku)) || byName.get(o.name) || {}).id).filter(Boolean))];
    if (exIds.length) (await tx.getAll(...exIds.map((id) => db.doc(`prod/${id}/p/cost`)))).forEach((x) => oldCost.set(x.ref.parent.parent.id, x.exists && typeof x.get('cost') === 'number' ? x.get('cost') : null));
    const now = Date.now();
    catSnaps.forEach((s) => { if (!s.exists && !cats.get(s.id).lazy) tx.set(s.ref, Object.assign({ ord: 0, upd: now }, cats.get(s.id))); });
    let noCatUsed = false;
    const seen = new Map(); // מוצר חדש שכבר נוצר במנה הזו (שורה כפולה בקובץ)
    for (const o of ok) {
      const ex = (o.barcode && byBc.get(o.barcode)) || (o.sku && bySku.get(o.sku)) || byName.get(o.name) || seen.get(o.barcode || ('n:' + o.name)) || null;
      const ext = { upd: now };
      if (o.cat) { ext.cat = catIdOf(o.cat, ''); if (o.sub) ext.sub = catIdOf(o.sub, ext.cat); }
      if (o.pk) ext.pk = o.pk;
      if (o.ct) ext.ct = o.ct;
      if (o.sku) ext.sku = o.sku;
      if (o.sup) ext.sup = o.sup;
      if (o.note) ext.note = o.note; // ריק בקובץ = ההערה הקיימת לא משתנה
      let id; let qty = 0;
      if (ex && skipEx) { res.same++; continue; } // דילוג: בלי שם/מחיר/עלות/סיטונאי/כמות
      if (ex && ex.ref) {
        id = ex.id;
        const upd = Object.assign({ name: o.name, price: o.price }, o.barcode ? { barcode: o.barcode } : {}, ext);
        if (ex.get('price') !== o.price) tx.set(priceRef(db), { prod: ex.id, k: 'p', old: typeof ex.get('price') === 'number' ? ex.get('price') : null, new: o.price, src: 'app', by: w.uid, at: now });
        if (br && addQty && o.qty) { qty = o.qty; upd[`q.${br}`] = FV().increment(qty); upd.lin = now; upPids.push(id); }
        tx.update(ex.ref, upd);
        res.updated++;
      } else if (ex && ex.newId) {
        id = ex.newId; // שורה כפולה בקובץ – רק מצטרפת לכמות אם addQty
        if (br && addQty && o.qty) { qty = o.qty; ex.q = r3(ex.q + qty); tx.set(db.doc('prod/' + id), { q: { [br]: ex.q }, upd: now }, { merge: true }); }
      } else {
        id = 'p' + crypto.createHash('sha1').update(reqId + '|' + o.i).digest('hex').slice(0, 24); // מזהה קבוע לכל מנה+שורה
        qty = br && o.qty ? o.qty : 0;
        if (!ext.cat) { ext.cat = noCat; noCatUsed = true; }
        tx.set(db.doc('prod/' + id), Object.assign({ name: o.name, price: o.price, barcode: o.barcode, on: true, q: qty ? { [br]: qty } : {}, at: now, by: w.uid, src: 'import' }, ext));
        seen.set(o.barcode || ('n:' + o.name), { newId: id, q: qty });
        res.added++;
      }
      if (o.wp != null) tx.set(db.doc(`prod/${id}/p/ws`), { wp: o.wp, at: now, by: w.uid });
      if (o.cost != null) tx.set(db.doc(`prod/${id}/p/cost`), { cost: o.cost, at: now, by: w.uid });
      if (o.cost != null && ex && ex.ref && oldCost.has(id) && oldCost.get(id) !== o.cost) tx.set(priceRef(db), { prod: id, k: 'c', old: oldCost.get(id), new: o.cost, src: 'app', by: w.uid, at: now });
      if (qty) tx.set(stockRef(db), { prod: id, name: o.name, br, delta: qty, why: 'in', note: 'ייבוא', by: w.uid, at: now });
    }
    if (noCatUsed) { const ns = catSnaps.find((x) => x.id === noCat); if (ns && !ns.exists) tx.set(ns.ref, { name: NO_CAT_NAME, ord: 0, upd: now }); }
    tx.set(mark, { t: now, by: w.uid, k: 'importProducts', res: { added: res.added, updated: res.updated, same: res.same } });
  });
  if (br && upPids.length && !res.dup) await SM.closeSafe(db, upPids, br, 'import'); // G1: ייבוא עם "הוסף לכמות" – סגירת התראות מלאי חסר
  return res;
}

// transferStock({ pid, from, to, qty, reqId, note? }) – העברה ידנית. מנהל, או עובד עם ord שמשויך לסניף המקור (לא מעביר מסניף זר).
async function transferStock(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['pid', 'from', 'to', 'qty', 'reqId', 'note']);
  if (!hasBranches(w)) throw pre('no-branches', 'בעסק אין סניפים');
  const reqId = reqIdOf(input);
  const pid = idOf(input.pid, 'מוצר');
  const from = brOf(w, input.from, 'סניף מקור');
  if (typeof input.to !== 'string' || !w.activeBr.includes(input.to)) throw bad('bad-br', 'סניף יעד: בחרו סניף פעיל');
  const to = input.to;
  if (from === to) throw bad('bad-br', 'סניף המקור והיעד זהים');
  const qty = qtyOf(input.qty);
  const note = input.note == null ? '' : txt(input.note, 200, 'bad-note', 'הערה');
  const db = T.tdb();
  const mark = db.doc('ordcfg/req_' + reqId);
  const ref = db.doc('prod/' + pid);
  let res = null;
  await db.runTransaction(async (tx) => {
    const [m, s] = await tx.getAll(mark, ref);
    if (m.exists) { res = { ok: true, dup: true }; return; }
    if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
    const now = Date.now(); const name = (s.get('name') || '').slice(0, 80);
    const qf = r3(qOf(s.data(), from) - qty), qt = r3(qOf(s.data(), to) + qty);
    tx.update(ref, new FieldPath('q', from), qf, new FieldPath('q', to), qt, 'upd', now);
    tx.set(stockRef(db), { prod: pid, name, br: from, delta: -qty, why: 'xout', to, by: w.uid, at: now });
    tx.set(stockRef(db), { prod: pid, name, br: to, delta: qty, why: 'xin', from, by: w.uid, at: now });
    const x = { prod: pid, name, from, to, qty, why: 'manual', by: w.uid, at: now, reqId };
    if (note) x.note = note;
    tx.set(db.doc('xfer/x' + reqId), x);
    tx.set(mark, { t: now, by: w.uid, k: 'transferStock' });
    res = { ok: true, dup: false, q: { [from]: qf, [to]: qt }, warn: qf - rOf(s.data(), from) < 0 }; // 2.12.2026: אזהרה לפי הזמין (q פחות השמור)
  });
  if (res && !res.dup) await SM.closeSafe(db, [pid], to, 'xin'); // G1: סניף היעד קיבל מלאי
  return res;
}

// getWsPrices({ custId?, reqId?, ordId?, pids?, after? }) → { wp: { <pid>: מחיר }, next? }
// מנהל – תמיד, כל המוצרים בעמודים של WS_PAGE (next = מזהה להמשך; אין חיתוך שקט). עובד עם ord – לפי WS_SHOW (ברירת מחדל:
// רק ללקוח wholesale שמקושר להזמנה הנוכחית): ordId = הזמנה קיימת בסניף שלו עם custId זהה; reqId = טיוטה – הקישור נרשם ב-ordcfg/wsb_<reqId>
// ו-createOrder עם אותו reqId חייב את אותו custId. לעובד מוחזרים רק המוצרים שב-pids (שורות ההזמנה, עד WS_PIDS).
const WS_PAGE = 1000, WS_PIDS = 100;
async function getWsPrices(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['custId', 'reqId', 'ordId', 'pids', 'after']);
  const db = T.tdb();
  const wp = {};
  const put = (snaps) => snaps.forEach((s) => { if (s.exists && typeof s.get('wp') === 'number') wp[s.ref.parent.parent.id] = s.get('wp'); });
  if (w.role !== 'manager' && WS_SHOW !== 'ord') {
    if (WS_SHOW === 'mgr') throw deny('manager-only', 'מחיר סיטונאי – מנהל בלבד');
    const cid = idOf(input.custId, 'לקוח');
    if (!Array.isArray(input.pids) || !input.pids.length || input.pids.length > WS_PIDS) throw bad('bad-pids', `מוצרי ההזמנה: 1 עד ${WS_PIDS}`);
    const pids = [...new Set(input.pids.map((p) => idOf(p, 'מוצר')))];
    const c = await db.doc('cust/' + cid).get();
    if (!c.exists || c.get('wholesale') !== true) throw deny('not-wholesale', 'הלקוח לא מסומן כסיטונאי');
    if (input.ordId != null) {
      const o = await db.doc('ord/' + idOf(input.ordId, 'הזמנה')).get();
      ordAccess(w, o.exists ? o.data() : null);
      if (o.get('custId') !== cid) throw deny('ws-not-linked', 'הלקוח לא מקושר להזמנה הזו');
    } else {
      const reqId = reqIdOf(input);
      const bind = db.doc('ordcfg/wsb_' + reqId);
      await db.runTransaction(async (tx) => {
        const [b, o] = await tx.getAll(bind, db.doc('ord/o' + reqId));
        if (o.exists) throw deny('ws-not-linked', 'ההזמנה כבר נשמרה – פתחו אותה מחדש');
        if (b.exists && (b.get('cust') !== cid || b.get('by') !== w.uid)) throw deny('ws-not-linked', 'הטיוטה מקושרת ללקוח אחר');
        if (!b.exists) tx.set(bind, { cust: cid, by: w.uid, t: Date.now() });
      });
    }
    put(await db.getAll(...pids.map((p) => db.doc(`prod/${p}/p/ws`))));
    return { wp };
  }
  // 22.12.2026: מנהל עם pids – רק המוצרים האלה (מחיר עדכני בלי לקרוא את כל המלאי)
  if (input.pids != null) {
    if (!Array.isArray(input.pids) || !input.pids.length || input.pids.length > WS_PIDS) throw bad('bad-pids', `מוצרים: 1 עד ${WS_PIDS}`);
    put(await db.getAll(...[...new Set(input.pids.map((p) => idOf(p, 'מוצר')))].map((p) => db.doc(`prod/${p}/p/ws`))));
    return { wp };
  }
  // מנהל: עמוד של WS_PAGE מוצרים לפי מזהה (לא collectionGroup, שאינו מוגבל לעסק); next = להמשך
  let q = db.collection('prod').orderBy(FieldPath.documentId()).select().limit(WS_PAGE);
  if (input.after != null) q = q.startAfter(idOf(input.after, 'המשך'));
  const prods = await q.get();
  const refs = prods.docs.map((d) => db.doc(`prod/${d.id}/p/ws`));
  for (let k = 0; k < refs.length; k += 300) put(await db.getAll(...refs.slice(k, k + 300)));
  const out = { wp };
  if (prods.size === WS_PAGE) out.next = prods.docs[prods.size - 1].id;
  return out;
}

// ordProfit({ from, to, br?, paid? }) → { n, total, cost, profit, miss, nc, more?, rows:[{ id, no, name, at, br, st, total, cost, profit, miss }] } – סכומים בשקלים.
// 2026-11-12: רווחיות הזמנות – מנהל, או עובד עם ord + ordP (רק הסניפים שלו). from/to = 'YYYY-MM-DD' לפי שעון ישראל (כולל), עד 366 יום.
// בלי מבוטלות. paid = true – רק הזמנות ששולמו. נשלף לפי at (שדה אחד, בלי אינדקס מורכב); עד ORD_PROF_MAX הזמנות בתקופה.
// 2026-11-12 (סיכום יומי בכניסה להזמנות): בתשובה גם paid (סכום ששולם – paid.amt, ואם חסר total) ו-paidN של הזמנות שנוצרו בתקופה ושולמו.
// lite:true – לכל מי שיש לו ord (גם בלי ordP), מחזיר רק { n, total, paid, paidN } – בלי עלות, רווח ושורות.
const ORD_PROF_MAX = 3000;
const isPaid = (o) => !!o.paid && typeof o.paid === 'object' && ['paid', 'out', 'done'].includes(o.status);
const DAY_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
async function ordProfit(request) {
  const w = await who(request);
  const input = inputObject(request);
  if (input.lite !== undefined && typeof input.lite !== 'boolean') throw bad('bad-field', 'lite: true או false');
  const lite = input.lite === true;
  if (!lite && w.role !== 'manager' && !hasPerm(w, 'ordP')) throw deny('no-perm', 'אין לך הרשאה לרווחיות הזמנות. פנה למנהל.');
  onlyKeys(input, ['from', 'to', 'br', 'paid', 'lite']);
  if (typeof input.from !== 'string' || !DAY_RE.test(input.from) || typeof input.to !== 'string' || !DAY_RE.test(input.to)) throw bad('bad-date', 'בחרו תאריכים');
  const [ty, tm, td] = input.to.split('-').map(Number);
  ilDayStart(input.to); // תאריך שקיים בלוח השנה (31.2 – נדחה)
  const t0 = ilDayStart(input.from), t1 = ilDayStart(new Date(Date.UTC(ty, tm - 1, td + 1)).toISOString().slice(0, 10)); // עד סוף יום to
  if (t1 <= t0) throw bad('bad-date', 'תאריך הסיום לפני תאריך ההתחלה');
  if (t1 - t0 > 367 * 86400e3) throw bad('bad-date', 'תקופה של עד שנה');
  let br = null;
  if (input.br != null && input.br !== '') {
    if (typeof input.br !== 'string' || !BR_RE.test(input.br) || !w.branches.some((b) => b.id === input.br)) throw bad('bad-br', 'סניף לא תקין');
    if (!canBr(w, input.br)) throw deny('foreign-br', 'אין לך הרשאה לסניף הזה');
    br = input.br;
  }
  if (input.paid != null && typeof input.paid !== 'boolean') throw bad('bad-paid', 'סינון לא תקין');
  const db = T.tdb();
  const [qs, cfg] = await Promise.all([db.collection('ord').where('at', '>=', t0).where('at', '<', t1).orderBy('at', 'desc').limit(ORD_PROF_MAX + 1).get(), db.doc('ordcfg/main').get()]);
  if (qs.size > ORD_PROF_MAX) throw pre('too-many', `יותר מ-${ORD_PROF_MAX} הזמנות בתקופה – בחרו תקופה קצרה יותר`);
  const nc = cfg.exists && cfg.get('nc') === 'zero' ? 'zero' : 'skip';
  const L = qs.docs.map((s) => Object.assign({ id: s.id }, s.data())).filter((o) => o.status !== 'cancel'
    && (!br || o.br === br) && canBr(w, o.br) // כמו brOk בחוקים: עובד משויך לסניפים – רק הזמנות שהסניף שלהן ברשימה שלו (גם לא '_' / חסר)
    && (!input.paid || isPaid(o)));
  let paidA = 0, paidN = 0;
  for (const o of L) if (isPaid(o)) { paidN++; paidA += Math.round((typeof o.paid.amt === 'number' ? o.paid.amt : (typeof o.total === 'number' ? o.total : 0)) * 100); }
  if (lite) return { n: L.length, total: Math.round(L.reduce((a, o) => a + Math.round(AC.payOf(o) * 100), 0)) / 100, paid: Math.round(paidA) / 100, paidN };
  const need = [...new Set(L.flatMap((o) => (Array.isArray(o.items) ? o.items : []).filter((it) => it && it.pid && typeof it.c !== 'number' && ID_RE.test(it.pid)).map((it) => it.pid)))];
  const cur = new Map();
  for (let k = 0; k < need.length; k += 300) (await db.getAll(...need.slice(k, k + 300).map((id) => db.doc(`prod/${id}/p/cost`)))).forEach((s) => { if (s.exists && typeof s.get('cost') === 'number') cur.set(s.ref.parent.parent.id, s.get('cost')); });
  const ag = (x) => Math.round(x) / 100;
  const T0 = { total: 0, cost: 0, profit: 0, miss: 0, deal: 0 }; // deal – 15.12.2026: רווח ממבצע בקנייה (בנפרד מ-profit)
  const rows = L.map((o) => {
    const r = profitOf(o, cur, nc);
    T0.total += r.total; T0.cost += r.cost; T0.profit += r.profit; T0.miss += r.miss; T0.deal += r.deal || 0;
    return Object.assign({ id: o.id, no: o.no || 0, name: String((o.cust && o.cust.name) || '').slice(0, 60), at: o.at || 0, br: o.br || NB, st: o.status || '', total: ag(r.total), cost: ag(r.cost), profit: ag(r.profit), miss: r.miss }, r.deal ? { deal: ag(r.deal) } : {});
  });
  return Object.assign({ n: rows.length, total: ag(T0.total), cost: ag(T0.cost), profit: ag(T0.profit), miss: T0.miss, nc, paid: ag(paidA), paidN, rows }, T0.deal ? { deal: ag(T0.deal) } : {});
}

// getCosts({ after? }) → { cost: { <pid>: עלות }, next? } – מנהל ועובד עם ord (החלטה 00:12: עובד רואה עלות בכל מקום).
// עמודים של WS_PAGE מוצרים (כמו getWsPrices למנהל). העלות נקראת גם ישירות מ-prod/{id}/p/cost לפי החוקים.
async function getCosts(request) {
  await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['after']);
  const db = T.tdb();
  const cost = {};
  let q = db.collection('prod').orderBy(FieldPath.documentId()).select().limit(WS_PAGE);
  if (input.after != null) q = q.startAfter(idOf(input.after, 'המשך'));
  const prods = await q.get();
  const refs = prods.docs.map((d) => db.doc(`prod/${d.id}/p/cost`));
  for (let k = 0; k < refs.length; k += 300) (await db.getAll(...refs.slice(k, k + 300))).forEach((s) => { if (s.exists && typeof s.get('cost') === 'number') cost[s.ref.parent.parent.id] = s.get('cost'); });
  const out = { cost };
  if (prods.size === WS_PAGE) out.next = prods.docs[prods.size - 1].id;
  return out;
}

// =====================================================================================
// ניוד קווים – הגדרות המנהל ובדיקת ניוד חוזר
// =====================================================================================
const nameList = (a, label) => {
  if (!Array.isArray(a) || a.length > MAX_LIST) throw bad('bad-list', `${label}: עד ${MAX_LIST}`);
  const out = [];
  for (const x of a) { const v = txt(x, 40, 'bad-list', label, true); if (!out.includes(v)) out.push(v); }
  return out;
};
// setCellCfg({ carriers?:[שם], ads?:[שם] }) – מנהל העסק, רק עם cellular
async function setCellCfg(request) {
  const w = await who(request);
  mgr(w); needCell(w);
  const input = inputObject(request);
  onlyKeys(input, ['carriers', 'ads']);
  const o = { upd: Date.now() };
  if (input.carriers !== undefined) o.carriers = nameList(input.carriers, 'חברות ניוד');
  if (input.ads !== undefined) o.ads = nameList(input.ads, 'מקורות פרסום');
  await T.tdb().doc('ordcfg/cell').set(o, { merge: true });
  return Object.assign({ ok: true }, o);
}
// שדות הטקסט של תוכנית (כמו העמודות באקסל): [מפתח, אורך מרבי, שם בעברית]
const PLAN_TXT = [['incl', 300, 'מה כלול'], ['priceTxt', 120, 'מחיר (טקסט)'], ['pair', 200, 'בזוג ומעלה'], ['simvm', 200, 'עלות סים ותא קולי'],
  ['abroad', 400, 'דקות לחו"ל'], ['abroadUrl', 300, 'קישור לרשימת המדינות'], ['after', 200, 'מחיר בסיום תקופה'], ['extras', 400, 'תוספות כלולות'], ['howto', 400, 'הנחיות לחיבור']];
// ensureLinePlans() – טוען את תוכניות ברירת המחדל פעם אחת לעסק שהסלולר פעיל בו (עסק קיים). חוזר בלי שינוי אם כבר נטען
async function ensureLinePlans(request) {
  const w = await who(request);
  needCell(w);
  return Object.assign({ ok: true }, await seedLinePlans(T.tdb(), { days: DEF_DAYS }));
}
// saveLinePlan({ id?, name, carrier?, days?, on? }) – מנהל העסק, ועובד עם הרשאת הזמנות/מלאי (ord) – חבילות ניוד (החלטה 9.11 ערב).
// days = טווח התראה לניוד חוזר (1–3650, ברירת מחדל 60) – מנהל ועובד עם הרשאה (החלטה 9.11 21:25); עובד שעורך בלי days – הטווח נשאר.
async function saveLinePlan(request) {
  const w = await who(request);
  needCell(w);
  const isMgr = w.role === 'manager';
  const input = inputObject(request);
  onlyKeys(input, ['id', 'name', 'carrier', 'days', 'on', 'details', 'monthly', 'ship', 'sim', 'promo', 'promos', 'del', 'sector'].concat(PLAN_TXT.map((x) => x[0])));
  const db = T.tdb();
  // מחיקת תוכנית (2026-11-12) – מנהל העסק בלבד. הזמנות קיימות שומרות את הקווים שלהן
  if (input.del === true) {
    if (!isMgr) throw deny('no-perm', 'רק מנהל העסק מוחק תוכניות');
    const ref = db.doc('lineplan/' + idOf(input.id, 'תוכנית'));
    if (!(await ref.get()).exists) throw new HttpsError('not-found', 'התוכנית לא נמצאה', { reason: 'no-plan' });
    await ref.delete();
    return { ok: true, id: ref.id, deleted: true };
  }
  if (input.del !== undefined) throw bad('bad-field', 'מחיקה: כן/לא');
  const d = { name: txt(input.name, 80, 'bad-name', 'שם התוכנית', true), upd: Date.now(), by: w.uid };
  // פרטי התוכנית כמו באקסל (2026-11-12): מגזר + שדות טקסט. נשלח ''/null = מחיקה; לא נשלח = לא משתנה
  if (input.sector !== undefined) {
    if (input.sector == null || input.sector === '') d.sector = FV().delete();
    else if (!['kosher', 'general'].includes(input.sector)) throw bad('bad-sector', 'מגזר: כשר או כללי');
    else d.sector = input.sector;
  }
  for (const [k, max, label] of PLAN_TXT) {
    if (input[k] === undefined) continue;
    let t;
    if (k === 'abroadUrl') { // קישור: בלי בדיקת "מספר ארוך" (מזהים בקישורים), רק https תקין
      t = input[k] == null ? '' : (typeof input[k] === 'string' ? input[k].trim() : null);
      if (t === null || t.length > max || (t && !/^https:\/\/[^\s<>"']+$/.test(t))) throw bad('bad-abroadUrl', 'קישור: חייב להתחיל ב-https:// (עד ' + max + ' תווים)');
    } else t = txt(input[k], max, 'bad-' + k, label);
    d[k] = t || FV().delete();
  }
  if (input.carrier != null && input.carrier !== '') {
    const cfg = await cellCfg(null, db);
    if (typeof input.carrier !== 'string' || !cfg.carriers.includes(input.carrier)) throw bad('bad-carrier', 'חברה: בחרו מהרשימה');
    d.carrier = input.carrier;
  } else d.carrier = '';
  // טווח ההתראה: גם עובד עם הרשאת הזמנות רשאי לשנות (החלטה 9.11 21:25). עובד בעריכה שלא שלח days – הטווח נשאר כמו שהוא
  if (!isMgr && input.id != null && input.id !== '' && input.days === undefined) { /* נשאר */ }
  else if (input.days == null || input.days === '') d.days = DEF_DAYS;
  else if (!Number.isInteger(input.days) || input.days < 1 || input.days > 3650) throw bad('bad-days', 'טווח התראה: 1 עד 3650 ימים');
  else d.days = input.days;
  if (input.on !== undefined) { if (typeof input.on !== 'boolean') throw bad('bad-field', 'פעיל: כן/לא'); d.on = input.on; } else d.on = true;
  // חבילות ניוד (2026-11-09): שדות אופציונליים. נשלח null/'' = מחיקה; לא נשלח = לא משתנה (תוכנית ישנה נשארת כמו שהיא)
  const del = () => FV().delete();
  if (input.details !== undefined) { const t = txt(input.details, 300, 'bad-details', 'פרטי התוכנית'); d.details = t || del(); }
  if (input.monthly !== undefined) d.monthly = input.monthly == null || input.monthly === '' ? del() : money(input.monthly, 'עלות חודשית');
  if (input.ship !== undefined) d.ship = feeOf(input.ship, 'משלוח') || del();
  if (input.sim !== undefined) d.sim = feeOf(input.sim, 'סים') || del();
  // מבצעים בחבילה (פישוט 9.11; כמה מבצעים 23:52): מי שעורך חבילות. promo (יחיד) = רשימה עם פריט אחד. נשמר תמיד כ-promos; promo הישן נמחק
  if (input.promo !== undefined || input.promos !== undefined) {
    if (input.promo !== undefined && input.promos !== undefined) throw bad('bad-promo', 'מבצעים: promo או promos');
    let raw = input.promos !== undefined ? input.promos : (input.promo == null || input.promo === '' ? [] : [input.promo]);
    if (raw == null) raw = [];
    if (!Array.isArray(raw) || raw.length > 5) throw bad('bad-promo', 'עד 5 מבצעים לחבילה');
    const ps = raw.map(promoOf).filter(Boolean);
    const pids = [...new Set(ps.flatMap((p) => (p.gifts || []).map((g) => g.pid)))];
    if (pids.length) { const ss = await db.getAll(...pids.map((x) => db.doc('prod/' + x))); if (ss.some((x) => !x.exists)) throw bad('bad-promo', 'מוצר המתנה לא נמצא במלאי'); }
    d.promos = ps.length ? ps : del();
    d.promo = del();
  }
  const ref = input.id == null || input.id === '' ? db.collection('lineplan').doc() : db.doc('lineplan/' + idOf(input.id, 'תוכנית'));
  if (input.id && !(await ref.get()).exists) throw new HttpsError('not-found', 'התוכנית לא נמצאה', { reason: 'no-plan' });
  await ref.set(d, { merge: true });
  return { ok: true, id: ref.id, days: d.days };
}
// checkLines({ lines:[{phone, tz?, plan?}], ord? }) → { hits:[{i, phone, d, br?, src}] }
// מחפש ניוד קודם של אותו טלפון בכל סניפי העסק (lineLog + ports של הלקוח שהטלפון/הת"ז שלו), בתוך טווח התוכנית (ברירת מחדל 60 יום).
// port הישן (תאריך בלבד) נחשב רק כשהלקוח נמצא לפי הת"ז של הקו. לא כותב דבר. ord = הזמנה נוכחית (לא מתריעים על עצמה).
async function checkLines(request) {
  const w = await who(request);
  needCell(w);
  const input = inputObject(request);
  onlyKeys(input, ['lines', 'ord']);
  if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > MAX_LINES) throw bad('bad-lines', `קווים: 1 עד ${MAX_LINES}`);
  const self = input.ord == null || input.ord === '' ? '' : idOf(input.ord, 'הזמנה');
  const db = T.tdb();
  const now = Date.now(), hits = [];
  const plans = new Map();
  for (let i = 0; i < input.lines.length; i++) {
    const l = input.lines[i];
    if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', 'קו לא תקין');
    onlyKeys(l, ['phone', 'tz', 'plan'], 'קו');
    const ph = phone(l.phone);
    const tz = l.tz != null && l.tz !== '' ? tzOk(l.tz) : '';
    let days = DEF_DAYS;
    if (l.plan != null && l.plan !== '') {
      const pid = idOf(l.plan, 'תוכנית');
      if (!plans.has(pid)) { const ps = await db.doc('lineplan/' + pid).get(); plans.set(pid, ps.exists ? ps.data() : null); }
      const p = plans.get(pid);
      if (p && Number.isInteger(p.days)) days = p.days;
    }
    const from = now - days * 86400000, fromD = new Date(from).toISOString().slice(0, 10);
    const found = [];
    const q = await db.collection('lineLog').where('phone', '==', ph).limit(50).get();
    q.forEach((s) => { const x = s.data(); if (typeof x.at === 'number' && x.at >= from && x.ord !== self) found.push({ d: new Date(x.at).toISOString().slice(0, 10), br: x.br && x.br !== NB ? x.br : '', src: 'ord' }); });
    const cids = ['p' + ph].concat(tz ? ['t' + tz] : []);
    const cs = await db.getAll(...cids.map((c) => db.doc('cust/' + c)));
    for (const s of cs) {
      if (!s.exists) continue;
      const byTz = tz && s.id === 't' + tz;
      const P = Array.isArray(s.get('ports')) ? s.get('ports') : (s.get('port') ? [{ d: s.get('port') }] : []);
      for (const r of P) {
        if (!r || typeof r.d !== 'string' || r.d < fromD) continue;
        if (r.phone ? r.phone === ph : byTz) found.push({ d: r.d, br: typeof r.br === 'string' ? r.br : '', src: 'cust' });
      }
    }
    const uniq = new Map();
    for (const f of found) { const k = f.d + '|' + f.br; if (!uniq.has(k)) uniq.set(k, f); }
    [...uniq.values()].sort((a, b) => (a.d < b.d ? 1 : -1)).slice(0, 5).forEach((f) => hits.push(Object.assign({ i, phone: ph, days }, f)));
  }
  return { hits };
}

// =====================================================================================
// כינויים ורשימה חופשית (משימה 2026-11-14, שלב 2 חלק ב'; תשובות 30–54)
// delAlias({ pid, al }) – מחיקת כינוי ממוצר (תשובה 54): מנהל או עובד עם ord. השוואה אחרי נרמול. כינוי שלא קיים – ok, removed 0.
async function delAlias(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['pid', 'al']);
  const id = idOf(input.pid, 'מוצר');
  if (typeof input.al !== 'string' || !PM.key(input.al)) throw bad('bad-al', 'כינוי לא תקין');
  const k = PM.key(input.al);
  const db = T.tdb();
  const ref = db.doc('prod/' + id);
  let removed = 0;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא', { reason: 'no-prod' });
    const A = Array.isArray(s.get('al')) ? s.get('al') : [];
    const keep = A.filter((a) => !(typeof a === 'string' && PM.key(a) === k));
    removed = A.length - keep.length;
    if (!removed) return;
    const now = Date.now();
    tx.update(ref, { al: keep, upd: now });
    tx.set(stockRef(db), { prod: id, name: s.get('name') || '', br: NB, delta: 0, why: 'prod', note: ('כינוי נמחק: ' + input.al.trim()).slice(0, 300), by: w.uid, at: now });
  });
  ixDrop(w);
  return { ok: true, removed };
}

// ordParse({ text? | lines?:[{name, qty?, unit?}], custId?, ai? }) → { lines, need, none, est, ai, quota }
// 1. התאמה רגילה בשרת (prod-match, חינם) לכל שורה. 2. רק כש-ai:true – השורות שלא זוהו ויש להן מועמדים נשלחות ל-AI (מודל מהיר),
//    עם עד 20 מועמדים לכל שורה. ה-AI בוחר רק מתוך הרשימה (id שלא ברשימה – נזרק). לא כותב דבר למסד, חוץ ממונה המכסה היומית.
// בנוי כך שבוט ההזמנות (38, עתידי) יוכל לקרוא לו באותה צורה. עלות משוערת לפני הפעולה (113) – הערכה בלבד (לא מאומת).
const OP_TEXT_MAX = 4000, OP_LINES = 60, OP_LINE_MAX = 120, OP_CAND = 20, OP_ALTS = 5;
const OP_SURE = 0.7, OP_GAP = 0.1; // "זוהה" = ציון ≥ 0.7 והבא אחריו נמוך ממנו לפחות ב-0.1 (או ברקוד/מק"ט). (הנחה – כוונון לפי קובץ המקרים)
const OP_TTL = 60000;
const IX = new Map(); // bizId → { at, idx } – אינדקס מנורמל, נבנה פעם אחת לדקה בכל מופע
function ixDrop(w) { IX.delete(w && w.bizId); }
// ttl: בשיחת ווצאפ (secretary-wa-ord.js) 10 דקות – שם, מחיר, פעיל ומלאי של מוצר שנבחר נקראים תמיד מהמוצר עצמו
async function ixOf(w, db, ttl) {
  const c = IX.get(w.bizId);
  if (c && Date.now() - c.at < (ttl || OP_TTL)) return c.idx;
  const q = await db.collection('prod').select('name', 'al', 'barcode', 'sku', 'on', 'ct', 'cto', 'pk', 'cat').get();
  const P = q.docs.map((s) => Object.assign({ id: s.id }, s.data())).filter((p) => p.on !== false && typeof p.name === 'string');
  const idx = PM.index(P);
  IX.set(w.bizId, { at: Date.now(), idx });
  return idx;
}
const UNITS_OP = ['u', 'pk', 'ct'];
// רצף שנראה כמו מספר כרטיס (ספרת ביקורת) – מוסר מהשורה לפני כל עיבוד, ולא נשלח ל-AI
const opMask = (r) => { let x = r; for (let i = 0, c; i < 5 && (c = cardAt(x, true)); i++) x = x.slice(0, c[0]) + '#' + x.slice(c[1]); return x; };
function opLines(input) {
  if (input.lines != null) {
    if (!Array.isArray(input.lines) || !input.lines.length || input.lines.length > OP_LINES) throw bad('bad-lines', `שורות: 1 עד ${OP_LINES}`);
    return input.lines.map((l) => {
      if (!l || typeof l !== 'object' || Array.isArray(l)) throw bad('bad-lines', 'שורה לא תקינה');
      onlyKeys(l, ['name', 'qty', 'unit'], 'שורה');
      const name = opMask(txt(String(l.name == null ? '' : l.name), OP_LINE_MAX, 'bad-lines', 'שם'));
      const qty = l.qty == null || l.qty === '' ? null : qtyOf(l.qty);
      return { raw: name, name, qty, unit: UNITS_OP.includes(l.unit) ? l.unit : (qty == null ? '' : 'u') };
    }).filter((l) => l.name);
  }
  if (typeof input.text !== 'string' || !input.text.trim()) throw bad('bad-text', 'אין טקסט לזיהוי');
  if (input.text.length > OP_TEXT_MAX) throw bad('bad-text', `הרשימה ארוכה מדי (עד ${OP_TEXT_MAX} תווים)`);
  // שורה = שורה בטקסט, או פריט אחרי ";" / "," (פסיק בין ספרות – מספר עשרוני, לא מפריד)
  const L = input.text.split(/\r?\n|;|,(?=\s*\D)/).map((x) => x.trim()).filter(Boolean);
  if (L.length > OP_LINES) throw bad('bad-lines', `עד ${OP_LINES} שורות בכל פעם`);
  return L.map((raw) => {
    const r = opMask(raw.slice(0, OP_LINE_MAX));
    const q = PM.qtyOf(r);
    return { raw: r, name: q.name || r, qty: q.qty, unit: q.unit };
  });
}
// כמות להזמנה (33): "5 קרטונים" = 5 × כמות בקרטון. לקוח עסקי + מוצר עם כמות בקרטון – הכמות בקרטונים (כמו בטופס ההזמנה), עם סימון
function opQty(l, p, ws) {
  const n = l.qty == null ? 1 : l.qty;
  const ct = p && Number.isInteger(p.ct) && p.ct >= 2 ? p.ct : 0;
  // 21.12.2026: נכתב במפורש "חבילות" / "מארזים" – הכמות במארזים: קרטונים שלמים אם יוצא בדיוק, אחרת "ללא קרטון"
  if (p && ws && ct && l.unit === 'pk') return Number.isInteger(n / ct) && n > 0 ? { q: n / ct, cto: true } : { q: n, nc: true };
  if (p && ws && ct) return { q: n, cto: true };
  if (l.unit === 'ct') return ct ? { q: r3(n * ct), conv: ct } : { q: n, noCt: true };
  return { q: n };
}
async function opBought(db, custId) {
  if (!custId) return new Set();
  const q = await db.collection('ord').where('custId', '==', custId).limit(100).get();
  const S = new Set();
  q.forEach((s) => { for (const it of (Array.isArray(s.get('items')) ? s.get('items') : [])) if (it && typeof it.pid === 'string') S.add(it.pid); });
  return S;
}
// עלות משוערת (לא מאומת): טוקנים ≈ תווים ÷ 2.5 (עברית) + הנחיה; פלט ≈ 15 טוקנים לשורה. מחיר – SEC_PRICE_FAST (sec-ai.js)
const opEst = (payload) => { const tin = Math.ceil(JSON.stringify(payload).length / 2.5) + 250, tout = 15 * payload.length + 20; const mc = AI.costMc('fast', { in: tin, out: tout }); return { in: tin, out: tout, usd: mc / 100000 }; };
const OP_USAGE = 'scan_usage/_ordai';
async function ordParse(request) {
  const w = await who(request);
  const input = inputObject(request);
  onlyKeys(input, ['text', 'lines', 'custId', 'ai']);
  const L = opLines(input);
  if (!L.length) throw bad('bad-text', 'אין שורות לזיהוי');
  const db = T.tdb();
  const custId = input.custId == null || input.custId === '' ? '' : idOf(input.custId, 'לקוח');
  const [idx, bought, cs] = await Promise.all([ixOf(w, db), opBought(db, custId), custId ? db.doc('cust/' + custId).get() : null]);
  const ws = !!(cs && cs.exists && cs.get('wholesale') === true);
  const P = new Map(idx.P.map((x) => [x.id, x.p]));
  const out = L.map((l, i) => {
    const R = PM.search(idx, l.name, { limit: OP_CAND, bought, min: 0.3 });
    const byS = R.slice().sort((a, b) => b.s - a.s);
    const top = byS[0], nx = byS[1];
    let pick = null, by = null;
    if (top && (top.k === 'bc' || top.k === 'sku')) { pick = top; by = 'code'; } else if (top && top.s >= OP_SURE && (!nx || top.s - nx.s >= OP_GAP)) { pick = top; by = 'match'; } else if (top && top.s >= OP_SURE) {
      const tb = byS.filter((x) => top.s - x.s < OP_GAP && x.b); // כמה מוצרים קרובים (למשל כינוי כפול) – מה שהלקוח קנה בעבר, אם רק אחד כזה
      if (tb.length === 1) { pick = tb[0]; by = 'match'; }
    }
    return { i, raw: l.raw, name: l.name, qty: l.qty, unit: l.unit, pid: pick ? pick.id : null, by, s: top ? top.s : 0,
      alts: R.slice(0, OP_ALTS).map((x) => ({ id: x.id, n: x.p.name, k: x.k, al: x.k === 'al' ? x.n : undefined, b: x.b || undefined })), _c: R };
  });
  const need = out.filter((x) => !x.pid && x._c.length);
  const payload = need.map((x) => ({ i: x.i, t: x.raw, c: x._c.slice(0, OP_CAND).map((c) => Object.assign({ id: c.id, n: c.p.name }, c.k === 'al' ? { a: c.n } : {})) }));
  const res = { need: need.length, none: out.filter((x) => !x.pid && !x._c.length).length, est: need.length ? opEst(payload) : null, ai: null, ws };
  if (input.ai === true && need.length) {
    if (!(w.biz && w.biz.features && w.biz.features.scan === true)) throw pre('feature-off', 'הזיהוי החכם (AI) לא מופעל בעסק שלך. אפשר לבחור את המוצרים ידנית.');
    const limit = ORD_AI_DAILY.value(), day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
    const uref = db.doc(OP_USAGE);
    const used = await db.runTransaction(async (tx) => {
      const s = await tx.get(uref);
      const n = s.exists && s.get('day') === day ? (s.get('count') || 0) : 0;
      if (n >= limit) throw new HttpsError('resource-exhausted', `העסק הגיע למכסה היומית של זיהוי רשימות (${limit}). אפשר לבחור ידנית, או לנסות מחר.`, { reason: 'ord-ai-limit', limit });
      tx.set(uref, { day, count: n + 1, lines: (s.exists && s.get('day') === day ? (s.get('lines') || 0) : 0) + payload.length, at: Date.now() });
      return n + 1;
    });
    let r;
    try {
      r = await AI.chat({ tier: 'fast', system: ORD_SYS, turns: [{ role: 'u', text: JSON.stringify(payload) }], timeoutMs: 30000 });
    } catch (e) {
      if (!e || !e.sent) await db.runTransaction(async (tx) => { const s = await tx.get(uref); if (s.exists && s.get('day') === day && s.get('count') > 0) tx.update(uref, { count: s.get('count') - 1 }); }).catch(() => {});
      if (e instanceof HttpsError) throw new HttpsError(e.code, 'הזיהוי החכם לא זמין כרגע. אפשר לבחור את המוצרים ידנית.', e.details);
      throw e;
    }
    let j = null;
    try { j = JSON.parse(String(r.text || '').replace(/```json|```/g, '').trim()); } catch (e) { j = null; }
    const A = j && Array.isArray(j.r) ? j.r : [];
    let got = 0;
    for (const a of A) {
      const x = a && Number.isInteger(a.i) ? out[a.i] : null;
      if (!x || x.pid || typeof a.id !== 'string' || !x._c.some((c) => c.id === a.id)) continue; // רק מתוך המועמדים של אותה שורה
      x.pid = a.id; x.by = 'ai'; got++;
      if (!x.alts.some((c) => c.id === a.id)) { const c = x._c.find((y) => y.id === a.id); x.alts.unshift({ id: c.id, n: c.p.name, k: c.k }); x.alts = x.alts.slice(0, OP_ALTS); }
    }
    res.ai = { sent: payload.length, got, usd: AI.costMc('fast', r.usage) / 100000, model: r.model };
    res.quota = { used, limit };
  }
  res.lines = out.map((x) => { const p = x.pid ? P.get(x.pid) : null; const q = opQty(x, p, ws); delete x._c; return Object.assign(x, q, p ? { pn: p.name } : {}); });
  return res;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`orders: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const FNS = { setCellCfg, saveLinePlan, ensureLinePlans, checkLines, saveCat, importProducts, transferStock, getWsPrices, getCosts, ordProfit, saveProduct, stockIn, delAlias, ordParse, stockSet, wipeStock, restoreStock, createOrder, updateOrder, setOrderStatus, markOrderPaid, unpayOrder, cancelOrder, markOrderCalled, getPayLink, setBusinessPayLink, setOrderCfg };
const BIG = ['wipeStock', 'restoreStock']; // 11.11.2026: אלפי מוצרים – 60 שניות לא מספיקות
const SEC = ['getPayLink', 'setBusinessPayLink']; // 2026-11-12: פרטי הכניסה לאתר הסליקה מוצפנים ב-CARD_ENC_KEY
const AIF = ['ordParse']; // 14.11.2026: זיהוי חכם של רשימת הזמנה – אותו מפתח Gemini של המזכירה (sec-ai.js)
const ARF = ['setOrderStatus', 'markOrderPaid']; // 15.11.2026 (שלב 4): מפיקות חשבונית/קבלה ושולחות ללקוח (PDF + ווטסאפ/מייל)
for (const [k, f] of Object.entries(FNS)) exports[k] = onCall(BIG.includes(k) ? { timeoutSeconds: 540, memory: '512MiB' } : SEC.includes(k) ? { secrets: [CARD_ENC_KEY] } : AIF.includes(k) ? { secrets: [AI.GEMINI_API_KEY], timeoutSeconds: 60, memory: '512MiB' } : ARF.includes(k) ? { secrets: AR_SEC, timeoutSeconds: 120, memory: '512MiB' } : {}, wrap(k, f));
Object.defineProperty(exports, '_core', { enumerable: false, value: { who, withBr, createCore, cancelCore, cleanCust, rawItems, prodClean, prodPut, catChk, NO_CAT, stockRef, priceRef, snapAll, ixDrop, qOf, r3, money, qtyOf, idOf, reqIdOf, onlyKeys, brOf, hasBranches, NB, ID_RE, bad, deny, pre, prodRows, prodBr, MAX_IMPORT, wipeAll, restoreAll, phsOf, MAX_PHS, custParts, CPART_KEYS, NAME_MAX, ADDR_MAX, digRun, cardLike, cardAt, NEXT, STATUSES, PAYABLE, PAY_METHODS, WS_SHOW, txt, totalOf, moves, invert, resolveItems, brPrice, catIdOf, priceCtx, cpPre, cpAlert, discIn, alJoin, opLines, opQty, ixOf, OP_SURE, OP_GAP, applyMoves, loadProds, ordAccess, rOf, avOf, isRv, rsvOn, stkOut, rsvMoves, applyRsv, rsvExit, rsvDue, RSV_DAYS, crLess, crKey, logRef, logData, pickFin, isSite, siteNo, SITE_SRC, SITE_MAX_ITEMS,
  // 24.11.2026 (הצעת מחיר, quotes.js): ייצוא בלבד – אותו תמחור ואותו ניקוי כמו createCore, בלי שינוי התנהגות
  ctOf, priceRun, discOk, discFix, cartons, loadCosts, snapCosts, loadDeals, dealMove, dealWrite, plain, freeHits, freeCheck, sums } });
