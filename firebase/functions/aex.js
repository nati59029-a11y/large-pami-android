'use strict';
// אליאקספרס – סבב 1, שלב B (21.12.2026): הגדרות העסק, רמת הרשאה ותקרות לכל עובד. כל הנתיבים תחת b/{bizId}/ (T.tdb()).
// האוספים סגורים לגמרי בחוקים (אין match = אין גישה מהאפליקציה); קריאה וכתיבה רק דרך הפונקציות כאן.
// כל הסכומים באגורות (מספרים שלמים), כמו בשאר המערכת (ar-doc / ar-calc). 200 ₪ = 20000.
//
//   aexcfg/main          { noAprMax, defItem, defBuy, defMon, sup?:{id,name}, lead, dsp, by, at }  – הגדרות העסק. dsp (שלב F) – ימים אחרי זמן ההגעה לתזכורת "לפתוח מחלוקת" (ברירת מחדל 10)
//                        מתג אחד בלבד – התוספת aex שמנהל־על ("בעל העסק") מדליק לכל עסק (החלטת בעל העסק 21.12.2026). המנהל מפעיל כל עובד ברמת ההרשאה.
//                        שדה on ישן (אם נשמר) – לא נקרא ולא נמחק.
//                        noAprMax – סף לקנייה אחת בלי אישור מנהל, לכל העסק. ברירת מחדל 50000 (500 ₪ – "עד 500 ₪ משלמים מיד"). 0 = בלי סף נוסף (רק התקרות של העובד)
//   aexcfg/main/log/{k}  { t, by, name, act, note }
//   aexu/{uid}           { lv:'look'|'req'|'buy'|'free', item?, buy?, mon?, by, at } – הרשאה ותקרות לעובד. אין מסמך = אין הרשאה. הפעלה בלי רמה = 'buy'.
//                        item – תקרה למחיר יחידה של מוצר (לא סכום השורה)
//                        שדה חסר = ברירת המחדל של העסק (aexcfg)
//   aexu/{uid}/log/{k}   { t, by, name, act, note }  – כל שינוי
//   aexm/{uid}_{YYYY-MM} { sum } – סכום חודשי לעובד (חודש לפי שעון ישראל). נכתב בשלב D; כאן רק נקרא
//   aexcfg/pre           { L:[{ k, n, url, max, unit, cat?, br?, pid?, by, at }], at } – סבב 2 שלב 2: מוצרים "מאושרים מראש" (עד PRE_MAX). רק מנהל (SET_BY) משנה, דרך aexCfgSet({ pre }).
//   aexcfg/main.ty       [{ n, kw:[...], sup?:{id,name} }] – סבב 2 שלב 3: סוגי מוצרים (עד TY_MAX). n = שם הסוג (נשמר בשורת הבקשה כ-cat); kw = מילות זיהוי;
//                        sup = כרטיס הספק שאליו נרשמת ההוצאה של שורה מהסוג הזה (בקטגוריה המתאימה). סוג בלי כרטיס – הספק הראשי (sup). אין רשימה = cat טקסט חופשי כמו קודם.
//   aexcfg/ai            { day, count, at } – מונה יומי להצעת סוג מוצר בבינה מלאכותית (aexMe({ sug }), תקרה AEX_TY_AI_DAILY לעסק)
//                        k = מספר המוצר מהקישור (itemKey); max = כמות מרבית לכל קנייה; unit = מחיר מרבי ליחידה (אגורות); br – רק לסניף הזה; pid – רק לשורה עם מוצר הקטלוג הזה.
//                        עובד ברמה req / buy שכל השורות שלו מתאימות – "אפשר לשלם" בלי אישור ובלי תקרת מוצר / קנייה; התקרה החודשית ו-NN_MAX עדיין חלים (aex-req.js, החלטת בעל העסק 2(א), 3(א)).
// מי: מנהל (admins) = רמה free אוטומטית, בלי תקרות. עובד – רק אם יש aexu.
// מי משנה הגדרות והרשאות: SET_BY. 'mgr' = כל מנהל בעסק (הנחה, ממתין לאישור); 'super' = רק מנהל־על ("בעל העסק").

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const AI = require('./lib/sec-ai');
const { defineInt } = require('firebase-functions/params');

const { bad, deny } = O;
const SET_BY = 'mgr'; // לשינוי ל"רק בעל העסק": 'super'
const LV = ['look', 'req', 'buy', 'free'];
const LV_HE = { look: 'חיפוש והשוואה', req: 'בקשת קנייה', buy: 'קנייה עד תקרה', free: 'בלי הגבלה' };
const AG_MAX = 10000000; // 100,000 ₪
const DEF = Object.freeze({ noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20, dsp: 10 });
const LV_DEF = 'buy'; // עובד שהמנהל מפעיל בלי לבחור רמה – "קנייה עד תקרה"
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const PRE_MAX = 200, PRE_QTY = 999;
const TY_MAX = 30, KW_MAX = 20, SUG_MAX = 30;
// הנחה: 100 הצעות (קריאות) ביום לעסק – כל קריאה עד SUG_MAX שמות מוצרים. אפשר לשנות בלי קוד (functions/.env)
const AEX_TY_AI_DAILY = defineInt('AEX_TY_AI_DAILY', { default: 100, description: 'אליאקספרס: הצעות סוג מוצר בבינה מלאכותית ביום לכל עסק (הנחה)' });
const AIH = { chat: null }; // בבדיקות – מודל מדומה (בלי רשת)
// בלי משתנה סביבה (הרצה בתוך תהליך הבדיקה) – ברירת המחדל. 0 = בלי בינה מלאכותית (רק מילות זיהוי)
const TY_DEF_DAILY = 100;
const tyDaily = () => (process.env.AEX_TY_AI_DAILY === undefined ? TY_DEF_DAILY : AEX_TY_AI_DAILY.value());
const isInt = (v) => typeof v === 'number' && Number.isInteger(v);

// ---------- עזר טהור ----------
// סכום באגורות: מספר שלם בין 0 ל-AG_MAX. כל דבר אחר (שלילי, שבר, NaN, מחרוזת) – נדחה
function agIn(v, label) {
  if (!isInt(v) || v < 0 || v > AG_MAX) throw bad('bad-amount', `${label}: סכום באגורות, מספר שלם בין 0 ל-${AG_MAX}`);
  return v;
}
// חודש לפי שעון ישראל: 'YYYY-MM'
const monKey = (t) => new Date(t == null ? Date.now() : t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
function cfgOf(d) {
  const c = Object.assign({}, DEF);
  if (d && typeof d === 'object') {
    for (const k of ['noAprMax', 'defItem', 'defBuy', 'defMon']) if (isInt(d[k]) && d[k] >= 0 && d[k] <= AG_MAX) c[k] = d[k];
    if (isInt(d.lead) && d.lead >= 1 && d.lead <= 120) c.lead = d.lead;
    if (isInt(d.dsp) && d.dsp >= 1 && d.dsp <= 90) c.dsp = d.dsp;
    if (d.sup && typeof d.sup === 'object' && typeof d.sup.id === 'string') c.sup = { id: d.sup.id, name: String(d.sup.name || '') };
  }
  c.ty = tyList(d && d.ty);
  return c;
}
// ---------- סבב 2 שלב 3: סוגי מוצרים ----------
// הרשימה מהמסמך (רק שורות תקינות)
function tyList(v) {
  if (!Array.isArray(v)) return [];
  return v.filter((t) => t && typeof t.n === 'string' && t.n).slice(0, TY_MAX).map((t) => Object.assign({ n: t.n, kw: Array.isArray(t.kw) ? t.kw.filter((k) => typeof k === 'string' && k) : [] },
    t.sup && typeof t.sup === 'object' && typeof t.sup.id === 'string' && t.sup.id ? { sup: { id: t.sup.id, name: String(t.sup.name || '').slice(0, 60) } } : {}));
}
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
// הצעת סוג לפי מילות זיהוי: הסוג הראשון ברשימה שאחת המילים שלו מופיעה בשם המוצר (בלי הבדל אותיות גדולות/קטנות). אין התאמה – ''
function tyGuess(name, ty) {
  const s = norm(name);
  if (!s || !Array.isArray(ty)) return '';
  for (const t of ty) for (const k of t.kw || []) { const w = norm(k); if (w.length >= 2 && s.includes(w)) return t.n; }
  return '';
}
// מה נשלח לבינה המלאכותית: רק שם המוצר, בלי קישורים, כתובות מייל ורצפי ספרות ארוכים (מספר הזמנה / טלפון). בלי סכומים ובלי פרטי העובד
const aiName = (s) => String(s || '').replace(/https?:\/\/\S+/gi, ' ').replace(/\S+@\S+/g, ' ').replace(/(?:\d[ -]?){6,}/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const TY_SYS = 'AEX-TY-V1. אתה מסווג מוצרים שנקנים באליאקספרס לסוגי הוצאה של עסק. מקבלים JSON: types (רשימת שמות הסוגים) ו-items (שמות מוצרים). '
  + 'לכל מוצר, לפי הסדר, בחר את שם הסוג המתאים ביותר מתוך types בדיוק כפי שנכתב, או "" אם אף סוג לא מתאים. החזר JSON בלבד: {"r":["…", …]} – באורך items.';
// הצעה בבינה מלאכותית → מערך שמות סוג ('' = בלי הצעה), רק ערכים מהרשימה
async function tyAi(names, ty) {
  const T0 = ty.map((t) => t.n), ok = new Set(T0);
  const r = await (AIH.chat || AI.chat)({ tier: 'fast', system: TY_SYS, turns: [{ role: 'u', text: JSON.stringify({ types: T0, items: names.map(aiName) }) }], timeoutMs: 15000 });
  let j = null;
  try { j = JSON.parse(String(r && r.text || '').replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch (e) { j = null; }
  const L = j && Array.isArray(j.r) ? j.r : [];
  return names.map((_, i) => (typeof L[i] === 'string' && ok.has(L[i]) ? L[i] : ''));
}
// ty מהמכשיר → רשימה שמורה. כל הרשימה נשלחת (החלפה). שם – חובה, ייחודי; עד KW_MAX מילות זיהוי; sup – כרטיס ספק (כמו sup הראשי) או null
function tyIn(v) {
  if (!Array.isArray(v) || v.length > TY_MAX) throw bad('bad-ty', `סוגי מוצרים: עד ${TY_MAX}`);
  const seen = new Set();
  return v.map((t) => {
    if (!t || typeof t !== 'object' || Array.isArray(t)) throw bad('bad-ty', 'סוג מוצר: נתונים לא תקינים');
    O.onlyKeys(t, ['n', 'kw', 'sup'], 'סוג מוצר');
    const n = O.txt(t.n, 40, 'bad-ty', 'שם הסוג', true);
    if (seen.has(norm(n))) throw bad('bad-ty', `הסוג "${n}" מופיע פעמיים`);
    seen.add(norm(n));
    if (t.kw != null && (!Array.isArray(t.kw) || t.kw.length > KW_MAX)) throw bad('bad-ty', `מילות זיהוי: עד ${KW_MAX} לכל סוג`);
    const kw = [...new Set((t.kw || []).map((k) => O.txt(k, 30, 'bad-ty', 'מילת זיהוי')).filter(Boolean))];
    const o = { n, kw };
    if (t.sup != null) {
      if (typeof t.sup !== 'object' || Array.isArray(t.sup)) throw bad('bad-sup', 'בחרו ספק מכרטיסי הספקים');
      O.onlyKeys(t.sup, ['id', 'name'], 'ספק');
      o.sup = { id: O.idOf(t.sup.id, 'ספק'), name: O.txt(t.sup.name, 60, 'bad-sup', 'שם הספק', true) };
    }
    return o;
  });
}
// מספר המוצר מקישור אליאקספרס: /item/<ספרות>.html (גם /i/<ספרות>.html), בדומיין של אליאקספרס או תת־דומיין. אחרת (קישור מקוצר, חיפוש, דומיין אחר) – null.
// התבנית לפי קישורים מוכרים (לא מאומת על כל סוגי הקישורים) – קישור שלא מזוהה פשוט לא נחשב "מאושר מראש".
const AEX_HOSTS = ['aliexpress.com', 'aliexpress.us', 'aliexpress.ru'];
function itemKey(v) {
  if (typeof v !== 'string' || !v || v.length > 1000) return null;
  let u;
  try { u = new URL(v.trim()); } catch (e) { return null; }
  const h = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || !AEX_HOSTS.some((a) => h === a || h.endsWith('.' + a))) return null;
  const m = /^\/(?:item|i)\/(\d{6,20})\.html$/i.exec(u.pathname);
  return m ? m[1] : null;
}
// רשימת המוצרים המאושרים מראש מהמסמך (רק שורות תקינות)
function preList(d) {
  const L = d && Array.isArray(d.L) ? d.L : [];
  return L.filter((e) => e && typeof e.k === 'string' && /^\d{6,20}$/.test(e.k) && isInt(e.max) && e.max >= 1 && isInt(e.unit) && e.unit >= 1);
}
// האם כל שורות הבקשה מאושרות מראש. L = preList, br = סניף הבקשה. → מערך מספרי המוצר (לכל שורה) או null.
// הכמות לכל קנייה: סכום הכמויות של אותו מוצר בכל השורות ≤ max (לא עוקפים בפיצול לשורות).
function preOf(lines, L, br) {
  if (!Array.isArray(lines) || !lines.length || !L || !L.length) return null;
  const M = new Map(L.map((e) => [e.k, e])), q = new Map(), ks = [];
  for (const l of lines) {
    const k = itemKey(l && l.url), e = k && M.get(k);
    if (!e || !isInt(l.qty) || !isInt(l.unit) || l.unit > e.unit) return null;
    if (e.br && e.br !== br) return null;
    if (e.pid && e.pid !== l.pid) return null;
    q.set(k, (q.get(k) || 0) + l.qty);
    if (q.get(k) > e.max) return null;
    ks.push(k);
  }
  return ks;
}
// בקשה מאושרת מראש: בלי תקרת מוצר / קנייה, רק החודשית (ובעסק – NN_MAX, ב-aex-req.js). רק רמות req / buy; אחרת null (הבדיקה הרגילה)
function preLim(e, used, est) {
  if (!e || (e.lv !== 'req' && e.lv !== 'buy')) return null;
  if (!isInt(used) || used < 0) throw bad('bad-amount', 'ניצול חודשי: סכום באגורות, מספר שלם לא שלילי');
  agIn(est, 'סכום הקנייה');
  if (used + est > e.mon) return { need: 'apr', why: 'mon' };
  return { ok: true };
}
// ההרשאה בפועל: mgr – free בלי תקרות; עובד – aexu, ושדה חסר = ברירת המחדל של העסק. בלי aexu = null
function effOf(u, cfg, mgr) {
  if (mgr) return { lv: 'free', item: null, buy: null, mon: null };
  if (!u || !LV.includes(u.lv)) return { lv: null, item: null, buy: null, mon: null };
  const pick = (k, dk) => (isInt(u[k]) && u[k] >= 0 ? u[k] : cfg[dk]);
  return { lv: u.lv, item: pick('item', 'defItem'), buy: pick('buy', 'defBuy'), mon: pick('mon', 'defMon') };
}
// האם קנייה צריכה אישור מנהל. e = effOf(...), used = ניצול החודש, est = סך הקנייה, itemMax = מחיר היחידה הגבוה ביותר בקנייה (לא כפול הכמות) – הכול באגורות.
// used – מספר שלם לא שלילי בלי תקרה (ניצול של מנהל / free יכול לעבור את AG_MAX בלי לחסום קנייה)
// → { ok:true } או { need:'apr', why:'item'|'buy'|'mon'|'lv' } או { need:'no', why:'lv' } (אין הרשאה / חיפוש בלבד – אין בקשה)
function limitOf(e, cfg, used, est, itemMax) {
  if (!isInt(used) || used < 0) throw bad('bad-amount', 'ניצול חודשי: סכום באגורות, מספר שלם לא שלילי');
  agIn(est, 'סכום הקנייה'); agIn(itemMax, 'מחיר יחידה');
  const lv = e && e.lv;
  if (!lv || lv === 'look') return { need: 'no', why: 'lv' };
  if (lv === 'free') return { ok: true };
  if (lv === 'req') return { need: 'apr', why: 'lv' };
  const c = cfg || DEF;
  if (itemMax > e.item) return { need: 'apr', why: 'item' };
  const buyMax = c.noAprMax > 0 ? Math.min(e.buy, c.noAprMax) : e.buy;
  if (est > buyMax) return { need: 'apr', why: 'buy' };
  if (used + est > e.mon) return { need: 'apr', why: 'mon' };
  return { ok: true };
}

// ---------- הרשאות ----------
const isMgr = (w) => w.role === 'manager';
const canSet = (w) => (SET_BY === 'super' ? !!w.superadmin : isMgr(w));
async function who(request) {
  const w = await requireStaff(request, { feature: 'aex' });
  w.name = (w.staff && w.staff.exists && w.staff.get('name')) || (isMgr(w) ? 'מנהל' : 'עובד');
  return w;
}
function setter(w) {
  if (!canSet(w)) throw deny(SET_BY === 'super' ? 'super-only' : 'manager-only', SET_BY === 'super' ? 'הפעולה מותרת לבעל העסק בלבד' : 'הפעולה מותרת למנהל בלבד');
}
const logData = (w, act, note) => ({ t: Date.now(), by: w.uid, name: w.name, act, note: String(note || '').slice(0, 300) });
const shek = (a) => (a == null ? '—' : (a / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 }) + ' ₪');

// =====================================================================================
// aexCfgGet() – מנהל: הגדרות העסק (עם ברירות המחדל)
// =====================================================================================
async function aexCfgGet(request) {
  const w = await who(request);
  if (!isMgr(w)) throw deny('manager-only', 'הפעולה מותרת למנהל בלבד');
  O.onlyKeys(inputObject(request), []);
  const db = T.tdb();
  const [s, p] = await Promise.all([db.doc('aexcfg/main').get(), db.doc('aexcfg/pre').get()]);
  return Object.assign(cfgOf(s.exists ? s.data() : null), { canSet: canSet(w), setBy: SET_BY, pre: preList(p.exists ? p.data() : null) });
}

// pre:{ op:'add', url, n?, max, unit, cat?, br?, pid? } / { op:'set', k, n?, max?, unit?, cat?, br?, pid? } / { op:'del', k } – מוצר מאושר מראש.
// cat / br / pid: '' או null = הסרה. → { ok, pre:[...] }
async function preSet(w, p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw bad('bad-pre', 'מוצר מאושר מראש: נתונים לא תקינים');
  O.onlyKeys(p, ['op', 'k', 'url', 'n', 'max', 'unit', 'cat', 'br', 'pid'], 'מוצר מאושר מראש');
  if (!['add', 'set', 'del'].includes(p.op)) throw bad('bad-pre', 'פעולה: הוספה / עדכון / הסרה');
  if (p.op === 'add' && p.k !== undefined) throw bad('bad-field', 'בהוספה – רק קישור');
  if (p.op !== 'add' && p.url !== undefined) throw bad('bad-field', 'אי אפשר לשנות קישור – הסירו והוסיפו מחדש');
  if (p.op === 'del' && Object.keys(p).some((x) => x !== 'op' && x !== 'k')) throw bad('bad-field', 'בהסרה – רק מספר המוצר');
  const upd = {};
  let k = null;
  if (p.op === 'add') {
    const url = require('./aex-req')._core.urlOf(p.url); // רק https של אליאקספרס
    k = itemKey(url);
    if (!k) throw bad('bad-url', 'קישור למוצר: צריך קישור ישיר לדף המוצר באליאקספרס (…/item/<מספר>.html)');
    upd.url = url;
    if (p.max === undefined || p.unit === undefined) throw bad('bad-pre', 'כמות מרבית ומחיר מרבי ליחידה – חובה');
  } else {
    if (typeof p.k !== 'string' || !/^\d{6,20}$/.test(p.k)) throw bad('bad-pre', 'מספר מוצר לא תקין');
    k = p.k;
  }
  if (p.max !== undefined) { if (!isInt(p.max) || p.max < 1 || p.max > PRE_QTY) throw bad('bad-qty', `כמות מרבית: מספר שלם 1 עד ${PRE_QTY}`); upd.max = p.max; }
  if (p.unit !== undefined) { agIn(p.unit, 'מחיר מרבי ליחידה'); if (p.unit < 1) throw bad('bad-amount', 'מחיר מרבי ליחידה – חובה'); upd.unit = p.unit; }
  if (p.n !== undefined) upd.n = O.txt(p.n, 120, 'bad-name', 'שם המוצר');
  if (p.cat !== undefined) upd.cat = O.txt(p.cat, 40, 'bad-cat', 'קטגוריה');
  if (p.pid !== undefined) upd.pid = p.pid === null || p.pid === '' ? '' : O.idOf(p.pid, 'מוצר');
  if (p.br !== undefined) {
    if (p.br === null || p.br === '') upd.br = '';
    else { const nm = w.name; await O.withBr(w); w.name = nm; upd.br = O.brOf(w, p.br); }
  }
  const db = T.tdb(), ref = db.doc('aexcfg/pre');
  if (upd.pid) { const ps = await db.doc('prod/' + upd.pid).get(); if (!ps.exists) throw bad('bad-pid', 'מוצר מהקטלוג לא נמצא'); }
  let out;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const L = (s.exists && Array.isArray(s.get('L')) ? s.get('L') : []).map((e) => Object.assign({}, e));
    const i = L.findIndex((e) => e && e.k === k), now = Date.now();
    let note;
    if (p.op === 'add') {
      if (i >= 0) throw bad('pre-dup', 'המוצר כבר ברשימה – עדכנו אותו');
      if (L.length >= PRE_MAX) throw bad('pre-full', `עד ${PRE_MAX} מוצרים מאושרים מראש`);
      const e = Object.assign({ k, n: upd.n || '' }, upd, { by: w.uid, at: now });
      for (const f of ['cat', 'br', 'pid']) if (!e[f]) delete e[f];
      L.push(e);
      note = `מאושר מראש – נוסף: ${e.n || k} · עד ${e.max} יח' · עד ${shek(e.unit)} ליחידה`;
    } else if (i < 0) throw bad('pre-none', 'המוצר לא נמצא ברשימה');
    else if (p.op === 'del') {
      note = `מאושר מראש – הוסר: ${L[i].n || k}`;
      L.splice(i, 1);
    } else {
      const e = Object.assign(L[i], upd, { by: w.uid, at: now });
      for (const f of ['cat', 'br', 'pid']) if (!e[f]) delete e[f];
      note = `מאושר מראש – עודכן: ${e.n || k} · עד ${e.max} יח' · עד ${shek(e.unit)} ליחידה`;
    }
    tx.set(ref, { L, at: now, by: w.uid });
    tx.set(db.collection('aexcfg/main/log').doc(), logData(w, 'pre', note));
    out = preList({ L });
  });
  return { ok: true, pre: out };
}

// aexCfgSet({ noAprMax?, defItem?, defBuy?, defMon?, sup?:{id,name}|null, lead?, dsp?, ty?:[{ n, kw?, sup? }] }) – מי שמורשה (SET_BY). רק השדות שנשלחו משתנים
// aexCfgSet({ pre:{...} }) – סבב 2 שלב 2: רשימת המוצרים המאושרים מראש (preSet). pre נשלח לבד
async function aexCfgSet(request) {
  const w = await who(request);
  setter(w);
  const input = inputObject(request);
  O.onlyKeys(input, ['noAprMax', 'defItem', 'defBuy', 'defMon', 'sup', 'lead', 'dsp', 'pre', 'ty']);
  if (!Object.keys(input).length) throw bad('bad-input', 'לא נשלח שום שינוי');
  if (input.pre !== undefined) {
    if (Object.keys(input).length > 1) throw bad('bad-field', 'מוצר מאושר מראש – בבקשה נפרדת');
    return preSet(w, input.pre);
  }
  const upd = {};
  if (input.noAprMax !== undefined) upd.noAprMax = agIn(input.noAprMax, 'קנייה בלי אישור');
  if (input.defItem !== undefined) upd.defItem = agIn(input.defItem, 'ברירת מחדל למוצר בודד');
  if (input.defBuy !== undefined) upd.defBuy = agIn(input.defBuy, 'ברירת מחדל לקנייה');
  if (input.defMon !== undefined) upd.defMon = agIn(input.defMon, 'ברירת מחדל חודשית');
  if (input.lead !== undefined) { if (!isInt(input.lead) || input.lead < 1 || input.lead > 120) throw bad('bad-lead', 'זמן הגעה: 1 עד 120 ימים'); upd.lead = input.lead; }
  if (input.dsp !== undefined) { if (!isInt(input.dsp) || input.dsp < 1 || input.dsp > 90) throw bad('bad-dsp', 'תזכורת למחלוקת: 1 עד 90 ימים אחרי זמן ההגעה'); upd.dsp = input.dsp; }
  if (input.ty !== undefined) upd.ty = tyIn(input.ty);
  if (input.sup !== undefined) {
    if (input.sup === null) upd.sup = null;
    else {
      if (!input.sup || typeof input.sup !== 'object' || Array.isArray(input.sup)) throw bad('bad-sup', 'בחרו ספק מכרטיסי הספקים');
      O.onlyKeys(input.sup, ['id', 'name'], 'ספק');
      upd.sup = { id: O.idOf(input.sup.id, 'ספק'), name: O.txt(input.sup.name, 60, 'bad-sup', 'שם הספק', true) };
    }
  }
  const db = T.tdb();
  const ref = db.doc('aexcfg/main');
  let out;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const old = s.exists ? s.data() : {};
    const next = Object.assign({}, old, upd, { by: w.uid, at: Date.now() });
    if (next.sup === null) delete next.sup;
    tx.set(ref, next);
    const note = Object.keys(upd).map((k) => (k === 'sup' ? `ספק: ${upd.sup ? upd.sup.name : '—'}` : k === 'ty' ? `סוגי מוצרים: ${upd.ty.map((t) => t.n + (t.sup ? ' → ' + t.sup.name : '')).join(', ') || '—'}` : k === 'lead' ? `זמן הגעה: ${upd.lead} ימים` : k === 'dsp' ? `תזכורת מחלוקת: ${upd.dsp} ימים` : `${k}: ${shek(upd[k])}`)).join(' · ');
    tx.set(db.collection('aexcfg/main/log').doc(), logData(w, 'cfg', note));
    out = cfgOf(next);
  });
  return Object.assign({ ok: true }, out);
}

// aexUserSet({ uid, lv?|null, item?, buy?, mon? }) – מי שמורשה (SET_BY). item/buy/mon: null או חסר = ברירת המחדל של העסק. lv חסר = 'buy'.
// lv: null = הסרת ההרשאה (המסמך נמחק; היומן נשאר). uid – עובד פעיל בעסק (לא מנהל – מנהל ממילא בלי הגבלה)
async function aexUserSet(request) {
  const w = await who(request);
  setter(w);
  const input = inputObject(request);
  O.onlyKeys(input, ['uid', 'lv', 'item', 'buy', 'mon']);
  const uid = input.uid;
  if (input.lv === undefined) input.lv = LV_DEF;
  if (typeof uid !== 'string' || !UID_RE.test(uid)) throw bad('bad-uid', 'עובד לא תקין');
  if (input.lv !== null && !LV.includes(input.lv)) throw bad('bad-lv', 'רמה: חיפוש והשוואה / בקשת קנייה / קנייה עד תקרה / בלי הגבלה');
  const lim = {};
  for (const [k, l] of [['item', 'מוצר בודד'], ['buy', 'קנייה'], ['mon', 'חודשי']]) {
    if (input[k] === undefined || input[k] === null) continue;
    if (input.lv === null) throw bad('bad-field', 'הסרת הרשאה – בלי תקרות');
    lim[k] = agIn(input[k], l);
  }
  const db = T.tdb();
  const [st, ad] = await Promise.all([db.doc('staff/' + uid).get(), db.doc('admins/' + uid).get()]);
  if (ad.exists) throw bad('is-mgr', 'למנהל אין צורך בהרשאה – הוא תמיד בלי הגבלה');
  if (!st.exists || st.get('active') !== true) throw bad('no-staff', 'העובד לא נמצא או לא פעיל בעסק');
  const ref = db.doc('aexu/' + uid);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (input.lv === null) {
      if (s.exists) tx.delete(ref);
      tx.set(db.collection(`aexu/${uid}/log`).doc(), logData(w, 'off', 'הוסרה הרשאת אליאקספרס'));
      return;
    }
    tx.set(ref, Object.assign({ lv: input.lv }, lim, { by: w.uid, at: Date.now() }));
    const note = `${LV_HE[input.lv]} · מוצר ${shek(lim.item)} · קנייה ${shek(lim.buy)} · חודשי ${shek(lim.mon)}`;
    tx.set(db.collection(`aexu/${uid}/log`).doc(), logData(w, s.exists ? 'edit' : 'on', note));
  });
  return { ok: true, uid, lv: input.lv };
}

// aexUsers() – מנהל: כל העובדים הפעילים, הרמה, התקרות בפועל והניצול החודשי
async function aexUsers(request) {
  const w = await who(request);
  if (!isMgr(w)) throw deny('manager-only', 'הפעולה מותרת למנהל בלבד');
  O.onlyKeys(inputObject(request), []);
  const db = T.tdb();
  const mk = monKey();
  const [cs, ss, as, us] = await Promise.all([db.doc('aexcfg/main').get(), db.collection('staff').where('active', '==', true).get(), db.collection('admins').get(), db.collection('aexu').get()]);
  const cfg = cfgOf(cs.exists ? cs.data() : null);
  const adm = new Set(as.docs.map((d) => d.id));
  const U = new Map(us.docs.map((d) => [d.id, d.data()]));
  const emps = ss.docs.filter((d) => !adm.has(d.id));
  const ms = emps.length ? await db.getAll(...emps.map((d) => db.doc(`aexm/${d.id}_${mk}`))) : [];
  const rows = emps.map((d, i) => {
    const u = U.get(d.id) || null, e = effOf(u, cfg, false), m = ms[i];
    return Object.assign({ uid: d.id, name: String(d.get('name') || '').slice(0, 60), set: u ? { item: isInt(u.item) ? u.item : null, buy: isInt(u.buy) ? u.buy : null, mon: isInt(u.mon) ? u.mon : null } : null,
      used: m && m.exists && isInt(m.get('sum')) ? m.get('sum') : 0 }, e);
  });
  return { cfg, month: mk, rows, canSet: canSet(w) };
}

// העתק לעובד של המוצרים המאושרים מראש של הסניפים שלו: רק מה שצריך לקנייה (בלי מספר מוצר / סניף / מוצר קטלוג / מי הוסיף).
// br = staff.br; לא מערך או '*' = כל הסניפים. מוצר בלי br (או '*') – לכולם
function preMine(L, br) {
  const all = !Array.isArray(br) || br.includes('*');
  return L.filter((e) => all || !e.br || e.br === '*' || br.includes(e.br))
    .map((e) => Object.assign({ n: e.n || '', url: e.url || '', max: e.max, unit: e.unit }, e.cat ? { cat: e.cat } : {}));
}

// aexMe() – כל עובד ומנהל: ההרשאה של עצמו בלבד. on = התוספת aex דלוקה בעסק (המתג היחיד). תוספת כבויה – { on:false } (בלי שגיאה, כדי שהאפליקציה פשוט לא תציג כפתור)
// עובד ברמה req / buy / free מקבל גם pre:[{ n, url, max, unit, cat? }] – המוצרים המאושרים מראש של הסניף שלו
// סבב 2 שלב 3: גם ty:[{ n, kw }] (סוגי המוצרים, בלי כרטיסי הספק) ו-tyAi (הצעה בבינה מלאכותית זמינה בעסק – התוספת scan).
// aexMe({ sug:[שם מוצר, ...] }) – הצעת סוג מוצר לכל שם (מי שמורשה לבקש): מילות זיהוי קודם, ואז בינה מלאכותית (רק השמות ורשימת הסוגים נשלחים).
//   → { on, sug:[{ t, by:'kw'|'ai'|'' }], ai:'ok'|'off'|'limit'|'err'|'' }. הבינה המלאכותית לא זמינה / נכשלה / נגמרה המכסה – בלי שגיאה, רק מילות הזיהוי.
//   הצעה בלבד: העובד משנה בטופס, והשרת (aexReq) מקבל רק סוג מהרשימה.
async function aexMe(request) {
  const w0 = await requireStaff(request, {});
  const input = inputObject(request);
  O.onlyKeys(input, ['sug']);
  if (!w0.biz || !w0.biz.features || w0.biz.features.aex !== true) return { on: false, lv: null };
  const db = T.tdb();
  const mgr = isMgr(w0);
  const mk = monKey();
  const [cs, us, ms] = await Promise.all([db.doc('aexcfg/main').get(), mgr ? null : db.doc('aexu/' + w0.uid).get(), db.doc(`aexm/${w0.uid}_${mk}`).get()]);
  const cfg = cfgOf(cs.exists ? cs.data() : null);
  const e = effOf(us && us.exists ? us.data() : null, cfg, mgr);
  const aiOn = w0.biz.features.scan === true;
  if (input.sug !== undefined) return sugOf(db, input.sug, cfg.ty, aiOn, ['req', 'buy', 'free'].includes(e.lv));
  const out = Object.assign({ on: true, v: 2, mgr, noAprMax: cfg.noAprMax, month: mk, used: ms.exists && isInt(ms.get('sum')) ? ms.get('sum') : 0 }, e);
  if (cfg.ty.length) { out.ty = cfg.ty.map((t) => ({ n: t.n, kw: t.kw })); out.tyAi = aiOn; }
  if (!mgr && ['req', 'buy', 'free'].includes(e.lv)) {
    const p = await db.doc('aexcfg/pre').get();
    out.pre = preMine(preList(p.exists ? p.data() : null), w0.staff && w0.staff.exists ? w0.staff.get('br') : null);
  }
  return out;
}

// הצעת סוג מוצר (aexMe({ sug })). המונה היומי נספר לפני הקריאה, ומוחזר אם הבקשה לא נשלחה בכלל (כמו aiAsk)
async function sugOf(db, v, ty, aiOn, can) {
  if (!can) throw deny('no-perm', 'אין לך הרשאה לבקשת קנייה באליאקספרס. פנו למנהל.');
  if (!Array.isArray(v) || !v.length || v.length > SUG_MAX) throw bad('bad-sug', `שמות מוצרים: 1 עד ${SUG_MAX}`);
  const names = v.map((s) => { if (typeof s !== 'string' || s.length > 120) throw bad('bad-sug', 'שם מוצר: עד 120 תווים'); return s; });
  const out = names.map((s) => { const t = tyGuess(s, ty); return { t, by: t ? 'kw' : '' }; });
  const rest = names.map((s, i) => [i, aiName(s)]).filter(([i, s]) => !out[i].t && s);
  let ai = '';
  if (rest.length && ty.length) {
    if (!aiOn) ai = 'off';
    else {
      const limit = tyDaily(), day = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }), uref = db.doc('aexcfg/ai');
      const got = await db.runTransaction(async (tx) => {
        const s = await tx.get(uref);
        const n = s.exists && s.get('day') === day ? (s.get('count') || 0) : 0;
        if (n >= limit) return false;
        tx.set(uref, { day, count: n + 1, at: Date.now() });
        return true;
      });
      if (!got) ai = 'limit';
      else {
        try {
          const r = await tyAi(rest.map(([, s]) => s), ty);
          rest.forEach(([i], k) => { if (r[k]) out[i] = { t: r[k], by: 'ai' }; });
          ai = 'ok';
        } catch (e) {
          ai = 'err';
          logger.warn('aex: ty ai failed', { code: e && e.code, reason: e && e.details && e.details.reason });
          if (!e || !e.sent) await db.runTransaction(async (tx) => { const s = await tx.get(uref); if (s.exists && s.get('day') === day && s.get('count') > 0) tx.update(uref, { count: s.get('count') - 1 }); }).catch(() => {});
        }
      }
    }
  }
  return { on: true, sug: out, ai };
}

const FNS = { aexCfgGet, aexCfgSet, aexUserSet, aexUsers, aexMe };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`aex: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
// aexMe – גם הצעת סוג מוצר בבינה מלאכותית (אותו מפתח כמו aiAsk); שאר הפונקציות בלי מפתח
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall(k === 'aexMe' ? { secrets: [AI.GEMINI_API_KEY], timeoutSeconds: 60 } : {}, wrap(k, fn));
// לבדיקות ולשלב D (לא נספר כפונקציה)
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ tyList, tyGuess, tyIn, tyAi, aiName, AIH, TY_MAX, itemKey, preList, preOf, preLim, PRE_MAX, limitOf, effOf, cfgOf, agIn, monKey, canSet, SET_BY, LV, LV_DEF, DEF, AG_MAX }, FNS) });
