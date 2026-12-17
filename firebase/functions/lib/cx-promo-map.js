'use strict';
// שלב 3 (17.12.2026): ייבוא מבצעים מכספית – המרה טהורה (בלי Firestore) ממבצע כספית, כפי שהתוסף שולח אותו (cxBot op:'promoIn',
//   חוזה: docs/caspit-handoff.md "שלב 3 – ייבוא מבצעים"), לרשומת promo של האפליקציה. caspit-bot.js מוסיף את התאמת המוצרים (pids / miss) ושומר.
//
// מה חל בקופה (החלטות בעל העסק 15.12.2026): רק מבצע פשוט מסוג 1 – discount_type 'Fix', רמה אחת, בלי קבוצות / הגבלת לקוחות / שעות,
//   כמות מינימום שלמה, מחיר באגורות שלמות, תאריכים תקינים, וכל המוצרים הותאמו. כל השאר – לצפייה בלבד (ro:true) בסוג שהמנוע לא מכיר
//   (cxFix / cxTier / cxOther – lib/pos-promo.js active: !TYPES.includes(type) → לא חל), עם why (הסיבות) ו-miss (קודי הפריט שלא הותאמו).
// משמעות סוג 1 (כמו pqPlan בכיוון ההפוך, caspit-bot.js): קנה qty ב-val ש"ח = qty יחידות במחיר val ביחד.
//   qty = 1 → 'fixed' { price } (מחיר קבוע ליחידה); qty ≥ 2 → 'nForX' { cnt: qty, price } (N יחידות ב-price), רק כש-bm === 'mul' ("בכפולות של");
//   "לפחות" / לא ידוע → לצפייה בלבד (why 'mode'), כי nForX במנוע = בכפולות. (לא מאומת: ש-discount_value עם qty ≥ 2 הוא המחיר של כל ה-qty יחד.)
// פעיל (on): פעיל בכספית (act), בתוך התאריכים. עתידי (from > היום) – נשמר כבוי, ונדלק בריצה של יום ההתחלה (התוסף שולח את כל המבצעים בכל ריצה).
//   לא פעיל / הסתיים ולא יובא קודם – skip (לא מייבאים; caspit-bot.js מחליט לפי cxPromoX).
const crypto = require('node:crypto');
const PP = require('./pos-promo');

const KEYS = ['xid', 'act', 'nm', 'dt', 'tiers', 'grp', 'cust', 'tm', 'unk', 'bm', 'qty', 'val', 'from', 'to', 'it'];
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

// אימות קפדני של מבצע אחד מהתוסף → { c } (מנורמל) | { err } (סיבה קצרה). מפתח לא מוכר / סוג לא צפוי → err (כל המנה נדחית – באג בתוסף, לא ניחוש)
function clean(it) {
  if (!isObj(it)) return { err: 'item' };
  for (const k of Object.keys(it)) if (!KEYS.includes(k)) return { err: 'key' };
  if (typeof it.xid !== 'string' || !XID_RE.test(it.xid)) return { err: 'xid' };
  if (typeof it.act !== 'boolean') return { err: 'act' };
  if (it.nm !== undefined && (typeof it.nm !== 'string' || it.nm.length > 200)) return { err: 'nm' };
  if (it.dt !== undefined && (typeof it.dt !== 'string' || it.dt.length > 20)) return { err: 'dt' };
  if (!Number.isInteger(it.tiers) || it.tiers < 0 || it.tiers > 99) return { err: 'tiers' };
  for (const k of ['grp', 'cust', 'tm']) if (typeof it[k] !== 'boolean') return { err: k };
  if (it.unk !== undefined && (!Number.isInteger(it.unk) || it.unk < 0 || it.unk > 999)) return { err: 'unk' };
  if (it.bm !== undefined && !['mul', 'min', ''].includes(it.bm)) return { err: 'bm' };
  for (const k of ['qty', 'val']) if (it[k] != null && it[k] !== '' && numOf(it[k]) === null) return { err: k };
  for (const k of ['from', 'to']) if (it[k] != null && (typeof it[k] !== 'string' || it[k].length > 40)) return { err: k };
  if (!Array.isArray(it.it) || it.it.length > ITEMS_MAX) return { err: 'it' };
  const items = [];
  for (const e of it.it) {
    if (!isObj(e) || Object.keys(e).some((k) => k !== 'c' && k !== 'b')) return { err: 'it' };
    const c = e.c == null || e.c === '' ? '' : e.c, b = e.b == null || e.b === '' ? '' : e.b;
    if ((c && (typeof c !== 'string' || !CODE_RE.test(c))) || (b && (typeof b !== 'string' || !BC_RE.test(b))) || (!c && !b)) return { err: 'it' };
    items.push({ c, b });
  }
  return { c: { xid: it.xid, act: it.act, nm: nmOf(it.nm), dt: typeof it.dt === 'string' ? it.dt.trim() : '', tiers: it.tiers, grp: it.grp, cust: it.cust, tm: it.tm,
    unk: it.unk || 0, bm: it.bm || '', qty: numOf(it.qty), val: numOf(it.val), from: it.from == null ? '' : it.from, to: it.to == null ? '' : it.to, it: items } };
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
  if (c.unk > 0) why.push('keys');
  const q = c.qty;
  const qOk = Number.isInteger(q) && q >= 1 && q <= QTY_MAX; // 3.01 → לא שלם → לצפייה בלבד
  if (!qOk) why.push('qty');
  else if (q >= 2 && c.bm !== 'mul') why.push('mode');
  const ag = c.val == null ? null : Math.round(c.val * 100);
  const vOk = c.val != null && c.val > 0 && c.val <= VAL_MAX && Math.abs(c.val * 100 - ag) < 1e-6; // אגורות שלמות בלבד (12.345 → לא)
  if (!vOk) why.push('value');
  const from = dateOf(c.from), to = dateOf(c.to);
  const dOk = from !== null && to !== null && !(from && to && from > to);
  if (!dOk) why.push('dates');
  if (!c.it.length) why.push('no-items');
  const ended = dOk && !!to && to < today, future = dOk && !!from && from > today;
  const out = { app: !why.length, type, why, from: dOk ? from : '', to: dOk ? to : '', ag: vOk ? ag : null, on: c.act && dOk && !ended && !future };
  if (out.app) { if (q === 1) { out.type = 'fixed'; out.price = ag; } else { out.type = 'nForX'; out.cnt = q; out.price = ag; } }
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
  if (miss.length) why.push('miss');
  let app = p.app && !miss.length && pids.length > 0;
  const doc = { src: 'cx', xid: c.xid, n: c.nm || 'מבצע ' + c.xid, type: p.type, on: p.on, pids, ro: true,
    xv: { dt: c.dt.slice(0, 20), q: c.qty, v: p.ag, bm: c.bm, tiers: c.tiers, ni: c.it.length } };
  if (p.from) doc.from = p.from;
  if (p.to) doc.to = p.to;
  if (app) {
    doc.price = p.price;
    if (p.type === 'nForX') doc.cnt = p.cnt;
    if (PP.check(doc)) { app = false; why.push('check'); delete doc.price; delete doc.cnt; }
  }
  if (app) doc.ro = false; else {
    if (doc.type === 'fixed' || doc.type === 'nForX') doc.type = 'cxFix';
    doc.why = why;
    if (miss.length) doc.miss = miss;
  }
  const h = crypto.createHash('sha256').update(JSON.stringify(doc)).digest('hex').slice(0, 24);
  return Object.assign({ doc, h, ro: !app, on: doc.on, miss: miss.length }, p.skip ? { skip: p.skip } : {});
}

module.exports = { KEYS, XID_RE, CODE_RE, BC_RE, ITEMS_MAX, dateOf, clean, plan, build, nmOf };
