// תוסף כספית – שלב 3 (0.1.58): ייבוא המבצעים מכספית לאפליקציה (promoSync). טהור, בלי chrome.*.
// מתשובת GET /bo/promotions/{id} (ו-/get_barcodes) + "מבצע פעיל" ברשימה → פריט אחד בחוזה של cxBot op:'promoIn'
// (docs/caspit-handoff.md "שלב 3 – ייבוא מבצעים"; ההמרה בשרת: firebase/functions/lib/cx-promo-map.js).
// fromCaspit – עותק של היישום לדוגמה שבשרת (test/pin.test.js בודק שהתוצאה זהה). item – אכיפת החוזה: רק המפתחות שברשימה הלבנה (KEYS),
// בלי שמות פריטים, לקוחות, קבוצות או כל ערך אחר מהתשובה; ערך חריג נהיה "לא תקין" (→ לצפייה בלבד בשרת) ולא דוחה את המנה.
(function (root) {
'use strict';
const KEYS = ['xid', 'act', 'nm', 'dt', 'tiers', 'grp', 'cust', 'tm', 'sel', 'wt', 'pad', 'hbc', 'aw', 'mba', 'unk', 'bm', 'qty', 'val', 'from', 'to', 'it'];
const XID_RE = /^\d{1,12}$/;
const NUM_S = /^-?\d{1,9}(\.\d{1,6})?$/;
const ITEMS_MAX = 500, BATCH = 25, IDS_MAX = 3000;
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const numOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && NUM_S.test(v.trim()) ? Number(v.trim()) : null);
const numOrBad = (v) => (v == null ? null : numOf(v) === null ? -1 : numOf(v)); // לא מספר → -1 (→ לצפייה בלבד), לא דחיית המנה
const nn = (v) => v !== null && v !== undefined && v !== false && v !== ''; // "בשימוש" (לא null / false / ריק)

// ---------- fromCaspit: זהה ל-firebase/functions/lib/cx-promo-map.js (לא לשנות כאן בלי לשנות שם) ----------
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
  const num = (k) => { const v = g(k); return v == null ? 0 : typeof v === 'number' ? v : /^\d{1,2}$/.test(String(v)) ? +v : NaN; };
  const sh = num('start_hour'), sm = num('start_minute'), eh = num('end_hour'), em = num('end_minute');
  const allDay = sh === 0 && sm === 0 && ((eh === 0 && em === 0) || (eh === 23 && em === 59) || (eh === 24 && em === 0));
  const happy = [P, D].some((o) => Object.keys(o).some((k) => /^happy_hour_/.test(k) && nn(o[k]) && !(o[k] === 0 || o[k] === '0')));
  const tm = g('is_happy_hour') === true || happy || !allDay;
  const amw = g('allow_multiple_times_same_sale');
  const id = P.id;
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
    unk,
  };
}

// תשובת get_barcodes: יש ברקוד מבצע? (מערך לא ריק – בתשובה עצמה או ברמה העליונה שלה). לא ידוע / נכשל → לא משנה (has_barcode של המבצע קובע)
function bcHas(bc) {
  if (Array.isArray(bc)) return bc.length > 0;
  return isObj(bc) && Object.values(bc).some((v) => Array.isArray(v) && v.length > 0);
}
// קוד / ברקוד בשורת פריט: רק מחרוזת קצרה (או מספר שלם); כל דבר אחר → '#' (השרת זורק ערך כזה וסופר אותו – לא נשלח תוכן אחר)
const cell = (v, max) => (v === '' ? '' : typeof v === 'string' && v.length <= max ? v : '#');
// → פריט בחוזה, או null (אין מזהה תקין). listAct – "מבצע פעיל" ברשימה (true בלבד = פעיל). bc – תשובת get_barcodes (לא חובה)
function item(j, listAct, bc) {
  const x = fromCaspit(j, listAct);
  if (!XID_RE.test(x.xid)) return null;
  const date = (s) => (s.length <= 40 ? s : 'x'); // ארוך מהצפוי → תאריך לא תקין (לצפייה בלבד), לא דחיית המנה
  const out = {
    xid: x.xid, act: !!x.act, nm: x.nm.replace(/\s+/g, ' ').trim().slice(0, 80), dt: x.dt.trim().slice(0, 20), tiers: Math.min(99, x.tiers), grp: !!x.grp, cust: !!x.cust, tm: !!x.tm,
    sel: !!x.sel, wt: !!x.wt, pad: !!x.pad, hbc: !!x.hbc || bcHas(bc), aw: !!x.aw, mba: x.mba, unk: Math.min(999, x.unk), bm: x.bm, qty: x.qty, val: x.val,
    from: date(x.from), to: date(x.to), it: x.it.map((e) => ({ c: cell(e.c, 30), b: cell(e.b === undefined ? '' : e.b, 20) })),
  };
  return Object.fromEntries(KEYS.map((k) => [k, out[k]]));
}
// מנות של עד BATCH מבצעים
function batches(items, n) {
  const k = n || BATCH, out = [];
  for (let i = 0; i < items.length; i += k) out.push(items.slice(i, i + k));
  return out;
}
const api = { KEYS, XID_RE, BATCH, IDS_MAX, ITEMS_MAX, fromCaspit, item, bcHas, batches };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxPin = api;
})(typeof self !== 'undefined' ? self : this);
