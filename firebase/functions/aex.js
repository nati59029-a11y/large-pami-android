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
// מי: מנהל (admins) = רמה free אוטומטית, בלי תקרות. עובד – רק אם יש aexu.
// מי משנה הגדרות והרשאות: SET_BY. 'mgr' = כל מנהל בעסק (הנחה, ממתין לאישור); 'super' = רק מנהל־על ("בעל העסק").

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const O = require('./orders')._core;

const { bad, deny } = O;
const SET_BY = 'mgr'; // לשינוי ל"רק בעל העסק": 'super'
const LV = ['look', 'req', 'buy', 'free'];
const LV_HE = { look: 'חיפוש והשוואה', req: 'בקשת קנייה', buy: 'קנייה עד תקרה', free: 'בלי הגבלה' };
const AG_MAX = 10000000; // 100,000 ₪
const DEF = Object.freeze({ noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20, dsp: 10 });
const LV_DEF = 'buy'; // עובד שהמנהל מפעיל בלי לבחור רמה – "קנייה עד תקרה"
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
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
  return c;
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
  const s = await T.tdb().doc('aexcfg/main').get();
  return Object.assign(cfgOf(s.exists ? s.data() : null), { canSet: canSet(w), setBy: SET_BY });
}

// aexCfgSet({ noAprMax?, defItem?, defBuy?, defMon?, sup?:{id,name}|null, lead?, dsp? }) – מי שמורשה (SET_BY). רק השדות שנשלחו משתנים
async function aexCfgSet(request) {
  const w = await who(request);
  setter(w);
  const input = inputObject(request);
  O.onlyKeys(input, ['noAprMax', 'defItem', 'defBuy', 'defMon', 'sup', 'lead', 'dsp']);
  if (!Object.keys(input).length) throw bad('bad-input', 'לא נשלח שום שינוי');
  const upd = {};
  if (input.noAprMax !== undefined) upd.noAprMax = agIn(input.noAprMax, 'קנייה בלי אישור');
  if (input.defItem !== undefined) upd.defItem = agIn(input.defItem, 'ברירת מחדל למוצר בודד');
  if (input.defBuy !== undefined) upd.defBuy = agIn(input.defBuy, 'ברירת מחדל לקנייה');
  if (input.defMon !== undefined) upd.defMon = agIn(input.defMon, 'ברירת מחדל חודשית');
  if (input.lead !== undefined) { if (!isInt(input.lead) || input.lead < 1 || input.lead > 120) throw bad('bad-lead', 'זמן הגעה: 1 עד 120 ימים'); upd.lead = input.lead; }
  if (input.dsp !== undefined) { if (!isInt(input.dsp) || input.dsp < 1 || input.dsp > 90) throw bad('bad-dsp', 'תזכורת למחלוקת: 1 עד 90 ימים אחרי זמן ההגעה'); upd.dsp = input.dsp; }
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
    const note = Object.keys(upd).map((k) => (k === 'sup' ? `ספק: ${upd.sup ? upd.sup.name : '—'}` : k === 'lead' ? `זמן הגעה: ${upd.lead} ימים` : k === 'dsp' ? `תזכורת מחלוקת: ${upd.dsp} ימים` : `${k}: ${shek(upd[k])}`)).join(' · ');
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

// aexMe() – כל עובד ומנהל: ההרשאה של עצמו בלבד. on = התוספת aex דלוקה בעסק (המתג היחיד). תוספת כבויה – { on:false } (בלי שגיאה, כדי שהאפליקציה פשוט לא תציג כפתור)
async function aexMe(request) {
  const w0 = await requireStaff(request, {});
  O.onlyKeys(inputObject(request), []);
  if (!w0.biz || !w0.biz.features || w0.biz.features.aex !== true) return { on: false, lv: null };
  const db = T.tdb();
  const mgr = isMgr(w0);
  const mk = monKey();
  const [cs, us, ms] = await Promise.all([db.doc('aexcfg/main').get(), mgr ? null : db.doc('aexu/' + w0.uid).get(), db.doc(`aexm/${w0.uid}_${mk}`).get()]);
  const cfg = cfgOf(cs.exists ? cs.data() : null);
  const e = effOf(us && us.exists ? us.data() : null, cfg, mgr);
  return Object.assign({ on: true, v: 2, mgr, noAprMax: cfg.noAprMax, month: mk, used: ms.exists && isInt(ms.get('sum')) ? ms.get('sum') : 0 }, e);
}

const FNS = { aexCfgGet, aexCfgSet, aexUserSet, aexUsers, aexMe };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`aex: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall({}, wrap(k, fn));
// לבדיקות ולשלב D (לא נספר כפונקציה)
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ limitOf, effOf, cfgOf, agIn, monKey, canSet, SET_BY, LV, LV_DEF, DEF, AG_MAX }, FNS) });
