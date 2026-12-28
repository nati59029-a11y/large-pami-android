'use strict';
// שלב 3 (17.12.2026): ייבוא מבצעים מכספית – המרה טהורה (בלי Firestore) ממבצע כספית, כפי שהתוסף שולח אותו (cxBot op:'promoIn',
//   חוזה: docs/caspit-handoff.md "שלב 3 – ייבוא מבצעים"), לרשומת promo של האפליקציה. caspit-bot.js מוסיף את התאמת המוצרים (pids / miss) ושומר.
//
// מה חל בקופה (החלטות בעל העסק 15.12.2026): רק מבצע פשוט מסוג 1 – discount_type 'Fix', רמה אחת, בלי קבוצות / הגבלת לקוחות / שעות,
//   כמות מינימום שלמה, מחיר באגורות שלמות, תאריכים תקינים, ולפחות מוצר אחד הותאם (28.12.2026). כל השאר – לצפייה בלבד (ro:true) בסוג שהמנוע לא מכיר
//   (cxFix / cxTier / cxOther – lib/pos-promo.js active: !TYPES.includes(type) → לא חל), עם why (הסיבות) ו-miss (קודי הפריט שלא הותאמו).
// משמעות סוג 1 (כמו pqPlan בכיוון ההפוך, caspit-bot.js): קנה qty ב-val ש"ח = qty יחידות במחיר val ביחד.
//   qty = 1 → 'fixed' { price } (מחיר קבוע ליחידה); qty ≥ 2 → 'nForX' { cnt: qty, price } (N יחידות ב-price). שניהם רק כש-bm === 'mul'
//   (allow_multiple_times_same_sale: true – בכפולות, בכל העסקה); 'one' (פעם אחת בעסקה) / לא ידוע → לצפייה בלבד (why 'mode') – המנוע לא תומך.
//   (לא מאומת: ש-discount_value עם qty ≥ 2 הוא המחיר של כל ה-qty יחד – לאמת בריצה היבשה מול מבצע אחד במסך כספית.)
// fromCaspit (סבב בדיקה 1, המפתחות האמיתיים מדוח ההיכרות 0.1.40): תשובת GET /bo/promotions/{id} → פריט בחוזה. יישום לדוגמה לתוסף (שלב 4)
//   ובדיקות; השרת מקבל רק את החוזה המנורמל (clean).
// פעיל (on): פעיל בכספית (act), בתוך התאריכים. עתידי (from > היום) – נשמר כבוי, ונדלק בריצה של יום ההתחלה (התוסף שולח את כל המבצעים בכל ריצה).
//   לא פעיל / הסתיים ולא יובא קודם – skip (לא מייבאים; caspit-bot.js מחליט לפי cxPromoX).
const crypto = require('node:crypto');
const PP = require('./pos-promo');

const KEYS = ['xid', 'act', 'nm', 'dt', 'tiers', 'grp', 'cust', 'tm', 'sel', 'wt', 'pad', 'hbc', 'aw', 'mba', 'unk', 'bm', 'qty', 'val', 'from', 'to', 'it'];
const BOOLS = ['act', 'grp', 'cust', 'tm', 'sel', 'wt', 'pad', 'hbc', 'aw'];
const XID_RE = /^\d{1,12}$/;
const CODE_RE = /^[0-9A-Za-z._-]{1,30}$/;
const BC_RE = /^[0-9]{4,20}$/;
const NUM_S = /^-?\d{1,9}(\.\d{1,6})?$/;
const ITEMS_MAX = 500, QTY_MAX = 100, VAL_MAX = 100000; // ש"ח
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const numOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && NUM_S.test(v.trim()) ? Number(v.trim()) : null);
const nmOf = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 80) : '');

// תאריך מכספית → 'YYYY-MM-DD' | '' (אין) | null (לא תקין). 'YYYY-MM-DD' (+ שעה בלי אזור זמן) או 'DD/MM/YYYY' / 'DD.MM.YYYY' (+ שעה).
// עם אזור זמן (Z / +02:00) – null: אי אפשר לדעת בוודאות איזה יום זה בישראל (לא מנחשים)
function dateOf(v) {
  if (v == null || v === '') return '';
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return '';
  let y, m, d;
  let r = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,6})?)?)?$/.exec(s);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; } else {
    r = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})(?: (\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s);
    if (!r) return null;
    d = +r[1]; m = +r[2]; y = +r[3];
  }
  if (r[4] != null && (+r[4] > 23 || +r[5] > 59 || (r[6] != null && +r[6] > 59))) return null;
  if (y < 2000 || y > 2100) return null;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return t.toISOString().slice(0, 10);
}

// אימות קפדני של מבצע אחד מהתוסף → { c } (מנורמל) | { err } (סיבה קצרה). מפתח לא מוכר / סוג לא צפוי → err (כל המנה נדחית – באג בתוסף, לא ניחוש).
// סבב בדיקה 1: ערך פגום בתוך שורת פריט (ברקוד קצר / עם אותיות, קוד לא תקין) לא דוחה את המנה – נזרק ונספר (c.drop); שורה שלא נשאר בה כלום
//   נספרת ב-c.bad (→ לצפייה בלבד, why 'items'). שם ארוך – נחתך.
function clean(it) {
  if (!isObj(it)) return { err: 'item' };
  for (const k of Object.keys(it)) if (!KEYS.includes(k)) return { err: 'key' };
  if (typeof it.xid !== 'string' || !XID_RE.test(it.xid)) return { err: 'xid' };
  for (const k of BOOLS) if (typeof it[k] !== 'boolean') return { err: k };
  if (it.nm !== undefined && it.nm !== null && typeof it.nm !== 'string') return { err: 'nm' };
  if (it.dt !== undefined && it.dt !== null && typeof it.dt !== 'string') return { err: 'dt' };
  if (!Number.isInteger(it.tiers) || it.tiers < 0 || it.tiers > 99) return { err: 'tiers' };
  if (it.unk !== undefined && (!Number.isInteger(it.unk) || it.unk < 0 || it.unk > 999)) return { err: 'unk' };
  if (it.bm !== undefined && !['mul', 'one', ''].includes(it.bm)) return { err: 'bm' };
  for (const k of ['qty', 'val', 'mba']) if (it[k] != null && it[k] !== '' && numOf(it[k]) === null) return { err: k };
  for (const k of ['from', 'to']) if (it[k] != null && (typeof it[k] !== 'string' || it[k].length > 40)) return { err: k };
  if (!Array.isArray(it.it) || it.it.length > ITEMS_MAX) return { err: 'it' };
  const items = [], seen = new Set();
  let drop = 0, bad = 0;
  for (const e of it.it) {
    if (!isObj(e) || Object.keys(e).some((k) => k !== 'c' && k !== 'b')) return { err: 'it' };
    const s0 = (v) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? String(v) : typeof v === 'string' ? v.trim() : v == null ? '' : null);
    let c = s0(e.c), b = s0(e.b);
    if (c === null || (c && !CODE_RE.test(c))) { drop++; c = ''; }
    if (b === null || (b && !BC_RE.test(b))) { drop++; b = ''; }
    if (!c && !b) { bad++; continue; }
    const k = c + '|' + b;
    if (seen.has(k)) continue;
    seen.add(k);
    items.push({ c, b });
  }
  return { c: { xid: it.xid, act: it.act, nm: nmOf(it.nm), dt: typeof it.dt === 'string' ? it.dt.trim().slice(0, 20) : '', tiers: it.tiers, grp: it.grp, cust: it.cust, tm: it.tm,
    sel: it.sel, wt: it.wt, pad: it.pad, hbc: it.hbc, aw: it.aw, mba: it.mba == null || it.mba === '' ? null : numOf(it.mba),
    unk: it.unk || 0, bm: it.bm || '', qty: numOf(it.qty), val: numOf(it.val), from: it.from == null ? '' : it.from, to: it.to == null ? '' : it.to, it: items, drop, bad } };
}

// מבצע מנורמל (clean) → התוכנית בלי מוצרים: { app (חל בקופה עד כאן), type, price?, cnt?, why[], from, to, on, skip?, ag (אגורות | null) }
function plan(c, today) {
  const why = [];
  let type = 'cxFix';
  if (c.dt.toLowerCase() !== 'fix') { why.push('type'); type = 'cxOther'; }
  if (c.tiers !== 1) { why.push('tier'); if (type === 'cxFix') type = 'cxTier'; }
  if (c.grp) why.push('grp');
  if (c.cust) why.push('cust');
  if (c.tm) why.push('time');
  if (c.sel) why.push('sel'); // selectAllMode / filter – לא ידוע אילו פריטים
  if (c.wt) why.push('weight'); // פריט במשקל – לא מאומת שהמנוע תומך
  if (c.pad) why.push('pad'); // promotion_as_discount
  if (c.hbc) why.push('pbc'); // ברקוד מבצע
  if (!c.aw) why.push('stack'); // לא "עם מבצעים אחרים"
  if (c.mba !== null && c.mba !== 1) why.push('amount'); // minimum_buy_amount (1 בכל המבצעים כיום)
  if (c.bad > 0) why.push('items'); // שורת פריט בלי קוד / ברקוד תקינים
  if (c.unk > 0) why.push('keys');
  const q = c.qty;
  const qOk = Number.isInteger(q) && q >= 1 && q <= QTY_MAX; // 3.01 → לא שלם → לצפייה בלבד
  if (!qOk) why.push('qty');
  else if (c.bm !== 'mul' && c.bm !== 'one') why.push('mode'); // 'one' = פעם אחת בעסקה → maxPerCust = qty (28.12.2026, בעל העסק: כל המבצעים של כספית חלים)
  const ag = c.val == null ? null : Math.round(c.val * 100);
  const vOk = c.val != null && c.val > 0 && c.val <= VAL_MAX && Math.abs(c.val * 100 - ag) < 1e-6; // אגורות שלמות בלבד (12.345 → לא)
  if (!vOk) why.push('value');
  const from = dateOf(c.from), to = dateOf(c.to);
  const dOk = from !== null && to !== null && !(from && to && from > to);
  if (!dOk) why.push('dates');
  if (!c.it.length) why.push('no-items');
  const ended = dOk && !!to && to < today, future = dOk && !!from && from > today;
  const out = { app: !why.length, type, why, from: dOk ? from : '', to: dOk ? to : '', ag: vOk ? ag : null, on: c.act && dOk && !ended && !future };
  if (out.app) { if (q === 1) { out.type = 'fixed'; out.price = ag; } else { out.type = 'nForX'; out.cnt = q; out.price = ag; } if (c.bm === 'one') out.max = q; }
  if (!c.act || ended) out.skip = c.act ? 'ended' : 'off';
  return out;
}

// הרשומה לשמירה ב-promo/cx_<xid>. m = { pids:[…], miss:['<קוד>'…] } (התאמת המוצרים בשרת). → { doc, h, ro, on, skip?, miss }
// doc בלי זמנים (at / upd / xAt – בשרת), כדי ש-h (טביעה) ישתנה רק כשמשהו במבצע או בהתאמה השתנה – גם כשהיום עבר את from (on משתנה)
function build(c, today, m) {
  const p = plan(c, today);
  const pids = [...new Set(m && Array.isArray(m.pids) ? m.pids : [])].sort();
  const miss = [...new Set(m && Array.isArray(m.miss) ? m.miss : [])].sort().slice(0, 50);
  const why = p.why.slice();
  // 28.12.2026 (בעל העסק: כל המבצעים של כספית חלים): מוצר שלא הותאם לא מבטל את המבצע – הוא חל על המוצרים שהותאמו, ו-miss נשמר לבדיקה
  if (miss.length && !pids.length) why.push('miss');
  let app = p.app && pids.length > 0;
  // הגנה: לא אומת שהמחיר בכספית של "קנה N" הוא לכל ה-N יחד. יוצא פחות מ-45% מהמחיר ליחידה (m.pr – הזול מהמוצרים, באגורות) → כנראה מחיר ליחידה: לצפייה, לבדיקה
  if (app && p.type === 'nForX' && m.pr > 0 && p.price / p.cnt < m.pr * 0.45) { app = false; why.push('low'); }
  const doc = { src: 'cx', xid: c.xid, n: c.nm || 'מבצע ' + c.xid, type: p.type, on: p.on, pids, ro: true,
    xv: { dt: c.dt.slice(0, 20), q: c.qty, v: p.ag, bm: c.bm, tiers: c.tiers, ni: c.it.length + c.bad } };
  if (p.from) doc.from = p.from;
  if (p.to) doc.to = p.to;
  if (app) {
    doc.price = p.price;
    if (p.type === 'nForX') doc.cnt = p.cnt;
    if (p.max) doc.maxPerCust = p.max;
    if (PP.check(doc)) { app = false; why.push('check'); delete doc.price; delete doc.cnt; delete doc.maxPerCust; }
  }
  if (app) { doc.ro = false; if (miss.length) doc.miss = miss; } else {
    if (doc.type === 'fixed' || doc.type === 'nForX') doc.type = 'cxFix';
    doc.why = why;
    if (miss.length) doc.miss = miss;
  }
  const h = crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex').slice(0, 24);
  return Object.assign({ doc, h, ro: !app, on: doc.on, miss: miss.length }, p.skip ? { skip: p.skip } : {});
}

// ---------- fromCaspit: תשובת GET /bo/promotions/{id} ({ promotion:{…} } או המבצע עצמו) + "מבצע פעיל" מהרשימה → פריט בחוזה ----------
// מפתח נקרא מהמבצע או מ-data (מה שקיים); קיים בשניהם בערכים שונים → unk (לצפייה בלבד). שמרני: כל ערך לא צפוי → דגל שמוביל ל"לצפייה בלבד".
const numOrBad = (v) => (v == null ? null : numOf(v) === null ? -1 : numOf(v)); // לא מספר → -1 (→ לצפייה בלבד), לא דחיית המנה
const nn = (v) => v !== null && v !== undefined && v !== false && v !== ''; // "בשימוש" (לא null / false / ריק)
function fromCaspit(j, listAct) {
  const P = isObj(j) && isObj(j.promotion) ? j.promotion : isObj(j) ? j : {};
  const D = isObj(P.data) ? P.data : {};
  let unk = 0;
  const g = (k) => { const a = P[k], b = D[k]; if (a !== undefined && b !== undefined && JSON.stringify(a) !== JSON.stringify(b)) { unk++; return undefined; } return a !== undefined ? a : b; };
  const salim = g('salim');
  const groups = Array.isArray(salim) && salim.length === 1 && Array.isArray(salim[0]) ? salim[0] : null;
  let tiers = Array.isArray(salim) ? salim.length : 0;
  for (const k of ['discount_percent1', 'discount_percent2', 'discount_percent3', 'discount_percent4', 'quantity_sal2', 'quantity_sal3', 'quantity_sal4']) if (g(k) != null) tiers = Math.max(tiers, 2);
  let sel = !groups, wt = false;
  const it = [];
  for (const o of groups || []) {
    if (!isObj(o)) { sel = true; continue; }
    if (o.selectAllMode !== false && o.selectAllMode !== undefined && o.selectAllMode !== null) sel = true;
    const f = o.filter;
    if (f != null && (!isObj(f) || Object.values(f).some(nn))) sel = true;
    const rows = o.manualySelectedRows;
    if (rows != null && !Array.isArray(rows)) { sel = true; continue; }
    for (const r of rows || []) {
      if (!isObj(r)) { it.push({ c: null }); continue; }
      if (r.has_weight === true) wt = true;
      it.push({ c: r.code == null ? '' : r.code, b: r.barcode == null ? '' : r.barcode });
    }
  }
  // 17.12.2026: בדוח ההיכרות start_minute = 0 בכל 80 המבצעים, ו-happy_hour_starting_minutes = 0 ב-60 – ערכי ברירת מחדל ולא הגבלה.
  // "כל היום" (לא הגבלה): התחלה ריקה / 00:00, וסיום ריק / 00:00 / 23:59 / 24:00. שדות happy_hour_* – רק 0 / ריק נחשבים "לא בשימוש".
  // כל ערך אחר (או is_happy_hour true) → הגבלת שעות → לצפייה בלבד (why 'time'). שמרני: לא ידוע = הגבלה.
  const z = (k) => { const v = g(k); return v == null || v === 0 || v === '0'; };
  const num = (k) => { const v = g(k); return v == null ? 0 : typeof v === 'number' ? v : /^\d{1,2}$/.test(String(v)) ? +v : NaN; };
  const sh = num('start_hour'), sm = num('start_minute'), eh = num('end_hour'), em = num('end_minute');
  const allDay = sh === 0 && sm === 0 && ((eh === 0 && em === 0) || (eh === 23 && em === 59) || (eh === 24 && em === 0));
  const happy = [P, D].some((o) => Object.keys(o).some((k) => /^happy_hour_/.test(k) && nn(o[k]) && !(o[k] === 0 || o[k] === '0')));
  const tm = g('is_happy_hour') === true || happy || !allDay;
  const amw = g('allow_multiple_times_same_sale');
  const id = P.id;
  // שורת פריט שאי אפשר לייצג (לא אובייקט) – c:null; clean מחשיב אותה כ"פגומה" (bad)
  const its = it.map((e) => (e.c === null ? { c: '#' } : { c: typeof e.c === 'number' ? String(e.c) : e.c, b: typeof e.b === 'number' ? String(e.b) : e.b }));
  return {
    xid: typeof id === 'number' && Number.isInteger(id) ? String(id) : typeof id === 'string' ? id : '',
    act: listAct === true && g('is_active') === true, nm: typeof g('name') === 'string' ? g('name') : '', dt: typeof g('discount_type') === 'string' ? g('discount_type') : '',
    tiers, grp: g('is_item_groups_promotion') !== false,
    cust: ['customer_group_id', 'is_club_member_only', 'club_memeber_promotion_type'].some((k) => nn(g(k))),
    tm, sel: sel || its.length > ITEMS_MAX, wt, pad: g('promotion_as_discount') === true, hbc: g('has_barcode') === true, aw: g('allow_with_other_promotions') === true,
    mba: g('minimum_buy_amount') == null ? null : numOrBad(g('minimum_buy_amount')),
    bm: amw === true ? 'mul' : amw === false ? 'one' : '',
    qty: numOrBad(g('minimum_buy_quantity')), val: numOrBad(g('discount_value')),
    from: typeof g('from_date') === 'string' ? g('from_date') : '', to: typeof g('to_date') === 'string' ? g('to_date') : '',
    it: its.slice(0, ITEMS_MAX),
    unk, // אחרון – אחרי כל הקריאות ל-g (שסופרות התנגשויות)
  };
}

module.exports = { fromCaspit, KEYS, XID_RE, CODE_RE, BC_RE, ITEMS_MAX, dateOf, clean, plan, build, nmOf };
