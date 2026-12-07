'use strict';
// שלב 2.4: הכנסות יומיות ודוחות (אפיון 6.2 מסך 9, 6.4; תוכנית שלב 2: ה14, ה15).
//   runDailyIncome / computeIncomeDay – הקוד של dailyIncomeSummary (כל לילה): site_income_daily/{YYYY-MM-DD}.
//   getReports – דוחות בסיסיים למנהל בלבד, ב-JSON או CSV (UTF-8 עם BOM, נפתח באקסל בעברית).
//
// הכנסה יומית (יום לפי שעון ישראל):
//   כרטיס  – לפי יום החיוב: order_pricing.chargedAt / chargedAmount (נכתבים כש"יש הכול"/"חייב" מסתיים, שלב 2.2).
//   שוטף   – לפי היום שבו המנהל סימן "התקבל תשלום": order_pricing.paidMarkedAt / paidAmount (lib/deferred.js).
//   זיכויים – בשורה נפרדת, לפי יום הזיכוי: order_pricing.refundedAt / refundedAmount.
//   total = חיובים + תשלומי שוטף − זיכויים ("תנועה אחת ליום", ה15). charges = לפני זיכויים. refunds = הזיכויים (חיובי).
//   הזמנה ב"ממתינה לתשלום" או שנזנחה – אין לה chargedAt, ולכן לא נספרת.
// המפתח הוא התאריך – הרצה חוזרת מחשבת מחדש ודורסת את אותו מסמך, ולא נכנסת פעמיים. importedToApp / importedAt נשמרים.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore, inBiz } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const PR = require('./pricing');
const OF = require('./orderFlow');
const D = require('./deferred');

const sh = PR.toShekels;
const ag = PR.fromShekels;
const iso = (ms) => new Date(ms).toISOString();
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// === שלב 5.6א – התחלה === תאריך כמו 2026-13-01: new Date נותן Invalid Date, ו-toISOString זורק. בודקים את המספר קודם, ולכן false ← "טווח לא תקין"
const validDate = (s) => typeof s === 'string' && DATE_RE.test(s) && Number.isFinite(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
// === שלב 5.6א – סוף ===

// חצות בשעון ישראל של תאריך ← זמן UTC (ישראל: UTC+2 בחורף, UTC+3 בקיץ; ביום מעבר השעון – הנכון מבין השניים)
const IL_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' });
function ilMidnight(date) {
  const [y, m, d] = date.split('-').map(Number);
  for (const off of [2, 3]) {
    const t = Date.UTC(y, m - 1, d) - off * 3600000;
    if (D.ilDate(t) === date && IL_HOUR.format(new Date(t)) === '00') return t;
  }
  throw new Error('ilMidnight ' + date);
}
const dayRange = (date) => [iso(ilMidnight(date)), iso(ilMidnight(D.addDays(date, 1)))];

// order_pricing/main של הזמנה (ולא מסמך באותו שם במקום אחר)
const isOrderPricing = (d) => d.id === 'main' && d.ref.parent.parent && d.ref.parent.parent.parent.id === 'orders';
// א3: collectionGroup עובר על כל המסד – רק מסמכים של העסק של האתר (inBiz). התוצאה: { docs } כמו snapshot
const bizDocs = (snap) => ({ docs: snap.docs.filter((d) => inBiz(d.ref)) });
const cgRange = (db, field, a, b) => db.collectionGroup('order_pricing').where(field, '>=', a).where(field, '<', b).get().then(bizDocs);

// =====================================================================================
// computeIncomeDay(db, date) → { date, total, charges, refunds, ordersCount, refundsCount, byTerms: { card, deferred }, isDemo }
// =====================================================================================
async function computeIncomeDay(db, date) {
  const [a, b] = dayRange(date);
  const [ch, pd, rf] = await Promise.all([cgRange(db, 'chargedAt', a, b), cgRange(db, 'paidMarkedAt', a, b), cgRange(db, 'refundedAt', a, b)]);
  let card = 0; let deferred = 0; let refunds = 0; let demo = false;
  const orders = new Set(); const refunded = new Set();
  for (const d of ch.docs) { if (!isOrderPricing(d)) continue; const v = ag(d.get('chargedAmount')) || 0; if (v <= 0) continue; card += v; orders.add(d.ref.parent.parent.id); demo = demo || d.get('isDemo') === true; }
  for (const d of pd.docs) { if (!isOrderPricing(d)) continue; const v = ag(d.get('paidAmount')) || 0; if (v <= 0) continue; deferred += v; orders.add(d.ref.parent.parent.id); demo = demo || d.get('isDemo') === true; }
  for (const d of rf.docs) { if (!isOrderPricing(d)) continue; const v = ag(d.get('refundedAmount')) || 0; if (v <= 0) continue; refunds += v; refunded.add(d.ref.parent.parent.id); demo = demo || d.get('isDemo') === true; }
  // === שלב 5.1 – התחלה === מתוך החיובים – כמה הנחה (מבצע / קופון) ניתנה, כולל מע"מ. השדה נכתב רק ביום שיש בו הנחה (יום בלי הנחה – כמו קודם).
  // total עצמו כבר נטו: הוא נבנה מ-chargedAmount / paidAmount, שהם הסכום אחרי ההנחה.
  const PROMO = require('./promotions');
  const seen = new Set(); let disc = 0;
  for (const d of [...ch.docs, ...pd.docs]) { if (!isOrderPricing(d) || seen.has(d.ref.path)) continue; seen.add(d.ref.path); disc += PROMO.discountIncOf(d.data()); }
  // === שלב 5.1 – סוף ===
  return Object.assign({
    date, total: sh(card + deferred - refunds), charges: sh(card + deferred), refunds: sh(refunds), ordersCount: orders.size, refundsCount: refunded.size,
    byTerms: { card: sh(card), deferred: sh(deferred) }, isDemo: demo,
  }, disc > 0 ? { discounts: sh(disc) } : {}); // שלב 5.1
}

// =====================================================================================
// runDailyIncome(db, now, days = 3) – הקוד של dailyIncomeSummary. מחשב את אתמול ועוד יומיים לפניו (אם ריצה של לילה נכשלה,
// הלילה הבא משלים). כתיבה רק כשמשהו השתנה. אם האפליקציה כבר רשמה את היום (importedToApp) והסכום השתנה – changedAfterImport.
// → { days: [{ date, written }] }
// =====================================================================================
const SUM_KEYS = ['total', 'charges', 'refunds', 'ordersCount', 'refundsCount'];
async function runDailyIncome(db, now, days) {
  const t = Number.isFinite(now) ? now : OF.clock.now();
  const n = Number.isInteger(days) && days >= 1 && days <= 31 ? days : 3;
  const today = D.ilDate(t);
  const out = [];
  for (let i = 1; i <= n; i++) {
    const date = D.addDays(today, -i);
    const sum = await computeIncomeDay(db, date);
    const ref = db.doc('site_income_daily/' + date);
    const written = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const old = s.exists ? s.data() : null;
      const same = old && SUM_KEYS.every((k) => old[k] === sum[k]) && JSON.stringify(old.byTerms || null) === JSON.stringify(sum.byTerms);
      if (same) return false;
      if (!old && sum.ordersCount === 0 && sum.refundsCount === 0) return false; // יום בלי תנועה – בלי מסמך ריק
      const doc = Object.assign({}, sum, {
        importedToApp: old ? old.importedToApp === true : false, importedAt: old ? old.importedAt || null : null, computedAt: iso(t),
      });
      if (!doc.isDemo) delete doc.isDemo;
      if (old && old.importedToApp === true) doc.changedAfterImport = true;
      tx.set(ref, doc);
      return true;
    });
    out.push({ date, written });
  }
  return { days: out };
}

// =====================================================================================
// getReports – מנהל בלבד (ה14). קלט: { report, from, to, groupBy?: 'day' | 'month', format?: 'json' | 'csv', limit? }
//   report: 'sales'        – מכירות לפי יום או חודש (מתוך site_income_daily – אותם מספרים שהאפליקציה רושמת)
//           'top_products' – מוצרים מובילים: חבילות והכנסה (כולל מע"מ), מהזמנות שחויבו / שולמו בטווח ולא זוכו או בוטלו
//           'staff_times'  – זמני טיפול לכל עובד: בדיקת מלאי ("קלטתי" ← "יש הכול"), אריזה, ומסירה (דקות, ממוצע)
//           'deferred'     – לקוחות בשוטף: יתרה לתשלום, באיחור, המועד הקרוב, ומצב (תקין / לגבות / חסום)
//   from / to: YYYY-MM-DD (שעון ישראל, כולל), עד 366 ימים. ב-'deferred' לא צריך טווח.
// פלט: { report, from, to, groupBy, rows, totals?, isDemo, csv?, filename? }
// =====================================================================================
const REPORTS = ['sales', 'top_products', 'staff_times', 'deferred'];
// === שלב 5.4 – התחלה === דוחות מתקדמים (ב16) – lib/reportsAdvanced.js. הקלט והפלט של ארבעת הדוחות של 2.4 לא משתנים.
const ADV = require('./reportsAdvanced');
// validDate של 2.4 זורק RangeError על תאריך כמו 2026-13-01 (שגיאה פנימית במקום "טווח לא תקין"). כאן – בלי לזרוק. 2.4 לא שונה.
const okDate = (s) => { try { return validDate(s); } catch (e) { return false; } };
// === שלב 5.6א – התחלה === מאז 5.6א validDate כבר לא זורק (ראו למעלה). okDate נשאר כמו שהוא – אותה תוצאה
// === שלב 5.6א – סוף ===
function advInput(input) {
  const format = input.format == null ? 'json' : input.format;
  if (!['json', 'csv'].includes(format)) throw U.bad('format: json או csv', 'bad-format');
  let groupBy = null;
  if (input.report === 'profit') {
    groupBy = input.groupBy == null ? 'product' : input.groupBy;
    if (!['product', 'category'].includes(groupBy)) throw U.bad('groupBy: product או category', 'bad-group');
  } else if (input.groupBy != null) throw U.bad('בדוח הזה אין קיבוץ', 'bad-group');
  if (input.limit != null) throw U.bad('בדוח הזה אין limit – מוחזרות כל השורות', 'bad-limit');
  let from = null; let to = null;
  if (input.report === 'deferred_aging') {
    if (input.from != null) throw U.bad('בדוח גיל החוב יש רק to (נכון לתאריך)', 'bad-range');
    if (input.to != null) { if (!okDate(input.to)) throw U.bad('to בצורה YYYY-MM-DD', 'bad-range'); to = input.to; }
  } else {
    if (!okDate(input.from) || !okDate(input.to) || input.from > input.to) throw U.bad('טווח: from ו-to בצורה YYYY-MM-DD, ו-from לפני to', 'bad-range');
    if (Date.parse(input.to) - Date.parse(input.from) > 365 * 86400000) throw U.bad('טווח של עד 366 ימים', 'bad-range');
    from = input.from; to = input.to;
  }
  return { report: input.report, from, to, groupBy, format, adv: true };
}
// === שלב 5.4 – סוף ===
function reportInput(request) {
  const input = U.safeInput(request);
  for (const k of Object.keys(input)) if (!['report', 'from', 'to', 'groupBy', 'format', 'limit'].includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
  if (ADV.ADV_REPORTS.includes(input.report)) return advInput(input); // שלב 5.4
  if (!REPORTS.includes(input.report)) throw U.bad(`דוח: ${REPORTS.join(' / ')}`, 'bad-report');
  const format = input.format == null ? 'json' : input.format;
  if (!['json', 'csv'].includes(format)) throw U.bad('format: json או csv', 'bad-format');
  const groupBy = input.groupBy == null ? 'day' : input.groupBy;
  if (!['day', 'month'].includes(groupBy)) throw U.bad('groupBy: day או month', 'bad-group');
  const limit = input.limit == null ? 20 : input.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw U.bad('limit: בין 1 ל-100', 'bad-limit');
  let from = null; let to = null;
  if (input.report !== 'deferred') {
    if (!validDate(input.from) || !validDate(input.to) || input.from > input.to) throw U.bad('טווח: from ו-to בצורה YYYY-MM-DD, ו-from לפני to', 'bad-range');
    if (Date.parse(input.to) - Date.parse(input.from) > 365 * 86400000) throw U.bad('טווח של עד 366 ימים', 'bad-range');
    from = input.from; to = input.to;
  }
  return { report: input.report, from, to, groupBy, format, limit };
}

async function salesReport(db, inp) {
  const snap = await db.collection('site_income_daily').where('date', '>=', inp.from).where('date', '<=', inp.to).get();
  const groups = new Map();
  let demo = false;
  for (const d of snap.docs.sort((x, y) => x.id.localeCompare(y.id))) {
    const key = inp.groupBy === 'month' ? d.id.slice(0, 7) : d.id;
    const g = groups.get(key) || { period: key, charges: 0, refunds: 0, total: 0, ordersCount: 0, refundsCount: 0 };
    g.charges += ag(d.get('charges')) || 0; g.refunds += ag(d.get('refunds')) || 0; g.total += ag(d.get('total')) || 0;
    g.ordersCount += d.get('ordersCount') || 0; g.refundsCount += d.get('refundsCount') || 0;
    demo = demo || d.get('isDemo') === true;
    groups.set(key, g);
  }
  const rows = [...groups.values()];
  const tot = rows.reduce((s, r) => ({ charges: s.charges + r.charges, refunds: s.refunds + r.refunds, total: s.total + r.total, ordersCount: s.ordersCount + r.ordersCount, refundsCount: s.refundsCount + r.refundsCount }), { charges: 0, refunds: 0, total: 0, ordersCount: 0, refundsCount: 0 });
  const money = (r) => Object.assign({}, r, { charges: sh(r.charges), refunds: sh(r.refunds), total: sh(r.total) });
  return { rows: rows.map(money), totals: money(tot), isDemo: demo };
}

async function topProducts(db, inp) {
  const a = iso(ilMidnight(inp.from)); const b = iso(ilMidnight(D.addDays(inp.to, 1)));
  const [ch, pd] = await Promise.all([cgRange(db, 'chargedAt', a, b), cgRange(db, 'paidMarkedAt', a, b)]);
  const docs = new Map();
  for (const d of [...ch.docs, ...pd.docs]) if (isOrderPricing(d)) docs.set(d.ref.path, d);
  const orderSnaps = docs.size ? await db.getAll(...[...docs.values()].map((d) => d.ref.parent.parent)) : [];
  const status = new Map(orderSnaps.map((s) => [s.id, s.exists ? s.get('status') : null]));
  const by = new Map(); let demo = false;
  for (const d of docs.values()) {
    const p = d.data();
    if ((ag(p.refundedAmount) || 0) > 0 || status.get(d.ref.parent.parent.id) === 'cancelled') continue;
    demo = demo || p.isDemo === true;
    for (const it of p.items || []) {
      if (it.removed === true || !Number.isInteger(it.packs) || it.packs <= 0) continue;
      let v = ag(it.lineTotal) || 0;
      if (p.pricesIncludeVat === false) v = PR.addVat(v, p.vatPercent) || v; // סיטונאי: השורה בלי מע"מ – משווים כולל מע"מ
      const r = by.get(it.productId) || { productId: it.productId, packs: 0, revenue: 0, orders: new Set() };
      r.packs += it.packs; r.revenue += v; r.orders.add(d.ref.parent.parent.id);
      by.set(it.productId, r);
    }
  }
  const list = [...by.values()].sort((x, y) => y.revenue - x.revenue || y.packs - x.packs).slice(0, inp.limit);
  const prods = list.length ? await db.getAll(...list.map((r) => db.doc('products/' + r.productId))) : [];
  const rows = list.map((r, i) => ({ rank: i + 1, productId: r.productId, name: prods[i] && prods[i].exists ? prods[i].get('name') || null : null, packs: r.packs, orders: r.orders.size, revenue: sh(r.revenue) }));
  return { rows, isDemo: demo };
}

// זמני טיפול: הזוגות (התחלה ← סוף) מתוך order_events. הזמן נזקף לעובד שביצע את פעולת הסוף.
const SPANS = [['stockCheck', 'claim', 'confirm_stock'], ['packing', 'start_packing', 'finish_packing'], ['delivery', 'load', 'deliver']];
async function staffTimes(db, inp) {
  const a = iso(ilMidnight(inp.from)); const b = iso(ilMidnight(D.addDays(inp.to, 1)));
  const snap = bizDocs(await db.collectionGroup('order_events').where('at', '>=', a).where('at', '<', b).get());
  const byOrder = new Map();
  const people = new Map();
  const person = (uid) => { if (!people.has(uid)) people.set(uid, { uid, actions: 0, orders: new Set(), stockCheck: [], packing: [], delivery: [] }); return people.get(uid); };
  for (const d of snap.docs) {
    const orderRef = d.ref.parent.parent;
    if (!orderRef || orderRef.parent.id !== 'orders') continue;
    const e = d.data();
    if (!e.actorUid || !['employee', 'manager'].includes(e.actorRole)) continue;
    const p = person(e.actorUid); p.actions++; p.orders.add(orderRef.id);
    if (!byOrder.has(orderRef.id)) byOrder.set(orderRef.id, []);
    byOrder.get(orderRef.id).push(e);
  }
  for (const evs of byOrder.values()) {
    evs.sort((x, y) => String(x.at).localeCompare(String(y.at)));
    for (const [key, start, end] of SPANS) {
      const s = evs.find((e) => e.action === start);
      const f = s && evs.find((e) => e.action === end && e.at >= s.at);
      if (s && f) person(f.actorUid)[key].push((Date.parse(f.at) - Date.parse(s.at)) / 60000);
    }
  }
  const avg = (l) => (l.length ? Math.round((l.reduce((x, y) => x + y, 0) / l.length) * 10) / 10 : null);
  const list = [...people.values()];
  const staff = list.length ? await db.getAll(...list.map((p) => db.doc('staff/' + p.uid))) : [];
  const rows = list.map((p, i) => ({
    uid: p.uid, name: staff[i] && staff[i].exists ? staff[i].get('name') || null : null, actions: p.actions, orders: p.orders.size,
    avgStockCheckMinutes: avg(p.stockCheck), avgPackingMinutes: avg(p.packing), avgDeliveryMinutes: avg(p.delivery),
  })).sort((x, y) => y.actions - x.actions);
  return { rows, isDemo: false };
}

async function deferredReport(db) {
  const [terms, unpaid] = await Promise.all([
    db.collection('wholesale_terms').where('paymentTerms', '==', 'deferred').get(),
    db.collection('invoices').where('paymentStatus', 'in', ['open', 'to_collect']).get(),
  ]);
  const uids = new Set(terms.docs.map((d) => d.id));
  for (const d of unpaid.docs) if (d.get('docType') === 'tax_invoice' && d.get('buyerUid')) uids.add(d.get('buyerUid'));
  const list = [...uids].sort();
  const rows = []; let demo = false;
  for (const uid of list) {
    const [c, t, inv] = await Promise.all([db.doc('customers/' + uid).get(), db.doc('wholesale_terms/' + uid).get(), D.taxInvoicesQuery(db, uid).get()]);
    const invs = inv.docs.map((d) => Object.assign({ id: d.id }, d.data()));
    const bal = D.balanceOf(invs); // אותה פונקציה שכותבת את "יתרה לתשלום" לאזור האישי (wholesale_terms)
    demo = demo || invs.some((i) => i.isDemo === true);
    const block = c.exists ? c.get('orderBlock') : null;
    const blocked = !!(block && block.active === true);
    rows.push({
      customerUid: uid, name: c.exists ? c.get('companyName') || c.get('name') || null : null,
      paymentTerms: t.exists ? t.get('paymentTerms') || 'card' : null, deferredDays: t.exists ? t.get('deferredDays') ?? null : null, creditLimit: t.exists ? t.get('creditLimit') ?? null : null,
      openBalance: bal.openBalance, overdueBalance: bal.overdueBalance, nextDueDate: bal.nextDueDate, openInvoices: bal.openInvoiceIds.length,
      state: blocked ? 'blocked' : (bal.overdueInvoiceIds.length ? 'to_collect' : 'ok'), blockReason: blocked ? block.reason || null : null,
    });
  }
  return { rows, isDemo: demo };
}

// ---- CSV: UTF-8 עם BOM, כותרות בעברית. תא טקסט שמתחיל ב- = + - @ מנוטרל (לא נפתח באקסל כנוסחה) ----
function csvCell(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}
const STATE_HE = { ok: 'תקין', to_collect: 'לגבות', blocked: 'חסום' };
const COLUMNS = {
  sales: [['period', 'תקופה'], ['charges', 'חיובים ותשלומים (₪)'], ['refunds', 'זיכויים (₪)'], ['total', 'סה"כ נטו (₪)'], ['ordersCount', 'הזמנות'], ['refundsCount', 'הזמנות שזוכו']],
  top_products: [['rank', 'מקום'], ['name', 'מוצר'], ['productId', 'מזהה מוצר'], ['packs', 'חבילות'], ['orders', 'הזמנות'], ['revenue', 'הכנסה כולל מע"מ (₪)']],
  staff_times: [['name', 'עובד'], ['actions', 'פעולות'], ['orders', 'הזמנות'], ['avgStockCheckMinutes', 'בדיקת מלאי – ממוצע (דקות)'], ['avgPackingMinutes', 'אריזה – ממוצע (דקות)'], ['avgDeliveryMinutes', 'מסירה – ממוצע (דקות)']],
  deferred: [['name', 'לקוח'], ['deferredDays', 'ימי שוטף'], ['creditLimit', 'תקרת חוב (₪)'], ['openBalance', 'יתרה לתשלום (₪)'], ['overdueBalance', 'באיחור (₪)'], ['nextDueDate', 'המועד הקרוב'], ['openInvoices', 'חשבוניות פתוחות'], ['state', 'מצב']],
};
// === שלב 5.4 – התחלה === עמודות הדוחות המתקדמים (מפתח נפרד ל"רווח לפי קטגוריה")
Object.assign(COLUMNS, ADV.ADV_COLUMNS);
// שורת סה"כ בסוף הקובץ – רק בדוחות המתקדמים (ל-2.4 לא מוסיפים שורה)
function totalsLine(report, totals) {
  const cols = COLUMNS[report];
  return cols.map(([k], i) => csvCell(i === 0 ? 'סה"כ' : totals && Object.prototype.hasOwnProperty.call(totals, k) ? totals[k] : '')).join(',');
}
// === שלב 5.4 – סוף ===
function toCsv(report, rows, isDemo, totals /* שלב 5.4 */) {
  const cols = COLUMNS[report];
  const lines = [cols.map((c) => csvCell(c[1])).join(',')];
  for (const r of rows) lines.push(cols.map(([k]) => csvCell(k === 'state' ? STATE_HE[r[k]] || r[k] : r[k])).join(','));
  if (totals) lines.push(totalsLine(report, totals)); // שלב 5.4
  if (isDemo) lines.push(csvCell('נתוני בדיקה (דמה) – לא נתוני העסק'));
  return '﻿' + lines.join('\r\n') + '\r\n';
}

async function getReports(request) {
  await requireManager(request);
  const inp = reportInput(request);
  const db = getFirestore();
  // === שלב 5.4 – התחלה ===
  if (inp.adv) {
    const ra = await ADV.run(inp, { ilMidnight, cgRange, isOrderPricing });
    const outA = Object.assign({ report: inp.report, from: inp.from, to: inp.to, groupBy: inp.groupBy }, ra);
    if (inp.format === 'csv') {
      outA.csv = toCsv(ADV.csvKey(inp), ra.rows, ra.isDemo, ra.totals);
      const range = inp.from ? `-${inp.from}_${inp.to}` : `-${ra.asOf}`;
      outA.filename = `report-${inp.report}${inp.groupBy === 'category' ? '-category' : ''}${range}.csv`;
    }
    return outA;
  }
  // === שלב 5.4 – סוף ===
  let r;
  if (inp.report === 'sales') r = await salesReport(db, inp);
  else if (inp.report === 'top_products') r = await topProducts(db, inp);
  else if (inp.report === 'staff_times') r = await staffTimes(db, inp);
  else r = await deferredReport(db);
  const out = Object.assign({ report: inp.report, from: inp.from, to: inp.to, groupBy: inp.report === 'sales' ? inp.groupBy : null }, r);
  if (inp.format === 'csv') {
    out.csv = toCsv(inp.report, r.rows, r.isDemo);
    out.filename = `report-${inp.report}${inp.from ? `-${inp.from}_${inp.to}` : ''}.csv`;
  }
  return out;
}

module.exports = { getReports, runDailyIncome, computeIncomeDay, toCsv, dayRange, ilMidnight, REPORTS, COLUMNS };
