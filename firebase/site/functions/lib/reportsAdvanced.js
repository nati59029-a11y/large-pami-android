'use strict';
// שלב 5.4: דוחות מתקדמים (תוכנית שלבים 3–5, ב16; אפיון 6.2 ו-10). נקרא רק מתוך getReports (reports.js), אחרי requireManager –
// כלומר מנהל בלבד. הדוחות של 2.4 (sales, top_products, staff_times, deferred) לא משתנים.
//
// report:
//   'profit'          – רווח לפי מוצר (groupBy: 'product', ברירת מחדל) או לפי קטגוריה ('category'). מחיר פחות עלות, **בלי מע"מ**.
//   'customer_types'  – מכירות לפי סוג לקוח: פרטי רשום, גולש (פרטי בלי חשבון) וסיטונאי. כולל מע"מ – מה שהלקוח שילם.
//   'promotions'      – ביצועי מבצעים וקופונים: כמה הזמנות, כמה הנחה (כולל מע"מ), וסכום ההזמנות שבהן חלו.
//   'inspirations'    – הזמנות שהגיעו מהשראה (orders.source = 'inspiration'), לפי השראה כשאפשר לזהות אותה.
//   'tools_usage'     – הזמנות לפי מקור (אתר, צוות, השראה, רשימה לעגלה, עוזר), ושימוש בעוזר (שיחות, הודעות, דגל, עלות).
//   'deferred_aging'  – חובות סיטונאים לפי גיל החוב (ימים מהמועד לתשלום), נכון ליום `to` (ברירת מחדל: היום בשעון ישראל).
//
// הבסיס של כל הדוחות על הזמנות (חוץ מגיל החוב) – כמו "מוצרים מובילים" של 2.4:
//   הזמנות שחויבו (order_pricing.chargedAt) או ששולמו בשוטף (paidMarkedAt) בטווח, לפי שעון ישראל,
//   ולא זוכו (refundedAmount > 0) ולא בוטלו. כך כל הזמנה נספרת פעם אחת, ו"מכירות" (sales) נשאר הדוח של תנועות הכסף.
//
// כסף: הכול באגורות שלמות, ורק בסוף לשקלים.
//   - ההנחה (5.1) נשמרת ברמת ההזמנה (order_pricing.discounts). לדוח רווח היא מחולקת בין השורות: מבצע על מוצר – רק לשורות
//     של המוצרים שבמבצע; מבצע על קטגוריה – רק לשורות של הקטגוריה; מבצע על כל האתר, וקופון – לכל השורות. החלוקה יחסית לסכום
//     השורה, בשיטת "השארית הגדולה" (סכום החלקים שווה בדיוק להנחה). אם אין שורה מתאימה (המבצע השתנה) – לכל השורות.
//   - יתרת זיכוי (5.3) היא אמצעי תשלום ולא הנחה: היא לא מורידה הכנסה ולא רווח. היא מוצגת בעמודה נפרדת (creditUsed).
//   - עלות: מתוך order_costs של ההזמנה (העלות ברגע ההזמנה, בלי מע"מ), ולא העלות של היום.
//     שורה בלי עלות – ההכנסה שלה נספרת, אבל היא לא נכנסת לרווח (missingCostLines, revenueWithCost).
//   - סכום ידני (totalOverride, סבב 2): סכום המוצרים = הסכום הידני פחות המשלוח; ההפרש מתחלק בין השורות (manualTotalOrders).
//   - בלי מע"מ אצל פרטי: מסכום ההזמנה, ומתחלק בין השורות – סכום ההכנסה בדוח = סכום המוצרים של ההזמנות בלי מע"מ.

const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const PR = require('./pricing');
const PROMO = require('./promotions');
const D = require('./deferred');
const OF = require('./orderFlow');

const sh = PR.toShekels;
const ag = PR.fromShekels;
const iso = (ms) => new Date(ms).toISOString();

const ADV_REPORTS = ['profit', 'customer_types', 'promotions', 'inspirations', 'tools_usage', 'deferred_aging'];
const SOURCES = ['site', 'staff', 'inspiration', 'list', 'assistant'];
const SOURCE_HE = { site: 'אתר (רגיל)', staff: 'הזמנה בשם לקוח (צוות)', inspiration: 'השראה', list: 'רשימה לעגלה', assistant: 'העוזר' };
const TYPE_HE = { customer_private: 'פרטי (רשום)', guest: 'גולש (בלי חשבון)', customer_wholesale: 'סיטונאי' };
const DISC_HE = { promotion: 'מבצע', coupon: 'קופון' };
const AGE_KEYS = ['notDue', 'd1_30', 'd31_60', 'd61_90', 'd90plus', 'noDueDate'];
const UNPAID = ['open', 'to_collect'];

// getAll במנות (בלי תקרה של מספר מסמכים בקריאה אחת)
async function getAllChunked(db, refs) {
  const out = [];
  for (let i = 0; i < refs.length; i += 300) out.push(...(await db.getAll(...refs.slice(i, i + 300))));
  return out;
}
const dataOf = (s) => (s && s.exists ? s.data() : null);

// ---- ההזמנות שנמכרו בטווח (הבסיס המשותף) ----
async function soldOrders(db, inp, h) {
  const a = iso(h.ilMidnight(inp.from)); const b = iso(h.ilMidnight(D.addDays(inp.to, 1)));
  const [ch, pd] = await Promise.all([h.cgRange(db, 'chargedAt', a, b), h.cgRange(db, 'paidMarkedAt', a, b)]);
  const docs = new Map();
  for (const d of [...ch.docs, ...pd.docs]) if (h.isOrderPricing(d)) docs.set(d.ref.path, d);
  const list = [...docs.values()].sort((x, y) => x.ref.parent.parent.id.localeCompare(y.ref.parent.parent.id));
  const orderRefs = list.map((d) => d.ref.parent.parent);
  const [orders, costs] = await Promise.all([getAllChunked(db, orderRefs), getAllChunked(db, orderRefs.map((r) => db.doc(`${r.path}/order_costs/main`)))]);
  const out = []; let demo = false;
  list.forEach((d, i) => {
    const p = d.data(); const o = dataOf(orders[i]);
    if (!o || o.status === 'cancelled' || (ag(p.refundedAmount) || 0) > 0) return;
    demo = demo || p.isDemo === true;
    out.push({ id: orderRefs[i].id, order: o, pricing: p, costs: dataOf(costs[i]) });
  });
  return { list: out, isDemo: demo };
}

const liveItems = (p) => (Array.isArray(p.items) ? p.items : []).filter((it) => it && it.removed !== true && Number.isInteger(it.packs) && it.packs > 0);

// חלוקת amount (אגורות) בין weights יחסית למשקל, כך שסכום החלקים = amount בדיוק (השארית הגדולה; שוויון – לפי הסדר)
function splitProportional(amount, weights) {
  const total = weights.reduce((s, w) => s + Math.max(w, 0), 0);
  if (amount <= 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (Math.max(w, 0) * amount) / total);
  const parts = raw.map(Math.floor);
  let left = amount - parts.reduce((s, x) => s + x, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i]).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) parts[order[k][1]] += 1;
  return parts;
}

// שורות ההזמנה אחרי ההנחה, באגורות: { productId, packs, netAg (באותו בסיס כמו השורה), exAg (בלי מע"מ), costAg | null }
function netLines(o, products, promos) {
  const p = o.pricing;
  const items = liveItems(p);
  const net = items.map((it) => ag(it.lineTotal) || 0);
  const sum = net.reduce((s, x) => s + x, 0);
  for (const disc of PROMO.discountLinesOf(p, sum)) {
    const amount = disc.amount; // discountLinesOf מחזיר אגורות
    let ok = items.map(() => true);
    if (disc.source === 'promotion') {
      const pr = promos.get(disc.id);
      if (pr && pr.scope === 'product') ok = items.map((it) => (pr.targetIds || []).includes(it.productId));
      else if (pr && pr.scope === 'category') ok = items.map((it) => { const prod = products.get(it.productId); return !!prod && (pr.targetIds || []).includes(prod.categoryId); });
      if (!ok.some(Boolean)) ok = items.map(() => true);
    }
    const parts = splitProportional(amount, net.map((v, i) => (ok[i] ? v : 0)));
    parts.forEach((x, i) => { net[i] -= x; });
  }
  const incl = p.pricesIncludeVat !== false;
  // סבב 2: סכום ידני של המנהל (order_pricing.totalOverride, כולל מע"מ ומשלוח – staffOrders.js). סכום המוצרים הוא הסכום הידני פחות
  // המשלוח (כמו שם, ברווח של order_costs). ההפרש מסכום השורות (אחרי ההנחה) מתחלק בין השורות יחסית לסכום השורה, באגורות שלמות.
  const override = ag(p.totalOverride);
  const manual = Number.isInteger(override) && override > 0;
  if (manual) {
    const prodInc = Math.max(0, override - (ag(p.shippingFee) || 0));
    const target = incl ? prodInc : PR.removeVat(prodInc, p.vatPercent); // באותו בסיס כמו השורות
    const cur = net.reduce((s, x) => s + x, 0);
    const w = net.some((v) => v > 0) ? net : net.map(() => 1);
    const parts = splitProportional(Math.abs(target - cur), w);
    parts.forEach((x, i) => { net[i] += target >= cur ? x : -x; });
  }
  // בלי מע"מ: פרטי – המע"מ מורד מסכום ההזמנה כולו (כמו subtotalEx בחשבונית), ומתחלק בין השורות יחסית, בלי אגורה אבודה
  const sumNet = net.reduce((s, x) => s + x, 0);
  const ex = incl ? splitProportional(PR.removeVat(sumNet, p.vatPercent) || 0, net.some((v) => v > 0) ? net : net.map(() => 1)) : net;
  const costItems = new Map(((o.costs && o.costs.items) || []).map((c) => [c.itemId, c]));
  return items.map((it, i) => {
    const c = costItems.get(it.itemId);
    const unitCost = c && typeof c.unitCost === 'number' ? ag(c.unitCost) : null;
    return { productId: it.productId, packs: it.packs, netAg: net[i], exAg: ex[i], costAg: unitCost === null ? null : unitCost * it.packs, manual };
  });
}

async function loadMap(db, coll, ids) {
  const list = [...new Set(ids.filter((x) => typeof x === 'string' && x))].sort();
  const snaps = list.length ? await getAllChunked(db, list.map((id) => db.doc(coll + '/' + id))) : [];
  return new Map(snaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
}

const pct = (part, whole) => (whole > 0 ? Math.round((part * 10000) / whole) / 100 : null);

// ---- רווח לפי מוצר / קטגוריה ----
async function profitReport(db, inp, h) {
  const { list, isDemo } = await soldOrders(db, inp, h);
  const pids = list.flatMap((o) => liveItems(o.pricing).map((it) => it.productId));
  const promoIds = list.flatMap((o) => (o.pricing.discounts || []).filter((x) => x && x.source === 'promotion').map((x) => x.id));
  const [products, promos] = await Promise.all([loadMap(db, 'products', pids), loadMap(db, 'promotions', promoIds)]);
  const byCat = inp.groupBy === 'category';
  const groups = new Map();
  for (const o of list) {
    for (const l of netLines(o, products, promos)) {
      const prod = products.get(l.productId);
      const key = byCat ? (prod && prod.categoryId) || null : l.productId;
      const g = groups.get(key) || { key, packs: 0, orders: new Set(), manualOrders: new Set(), revenue: 0, revenueWithCost: 0, cost: 0, costed: 0, missingCostLines: 0 };
      g.packs += l.packs; g.orders.add(o.id); g.revenue += l.exAg;
      if (l.manual) g.manualOrders.add(o.id); // סבב 2
      if (l.costAg === null) g.missingCostLines += 1; else { g.revenueWithCost += l.exAg; g.cost += l.costAg; g.costed += 1; }
      groups.set(key, g);
    }
  }
  const cats = byCat ? await loadMap(db, 'categories', [...groups.keys()]) : null;
  const tot = { packs: 0, orders: new Set(), manualOrders: new Set(), revenue: 0, revenueWithCost: 0, cost: 0, costed: 0, missingCostLines: 0 };
  const rows = [...groups.values()].map((g) => {
    for (const k of ['packs', 'revenue', 'revenueWithCost', 'cost', 'costed', 'missingCostLines']) tot[k] += g[k];
    g.orders.forEach((x) => tot.orders.add(x)); g.manualOrders.forEach((x) => tot.manualOrders.add(x));
    const profit = g.costed ? g.revenueWithCost - g.cost : null;
    const base = byCat
      ? { categoryId: g.key, name: g.key ? ((cats.get(g.key) || {}).name || null) : 'בלי קטגוריה' }
      : { productId: g.key, name: (products.get(g.key) || {}).name || null };
    return Object.assign(base, {
      packs: g.packs, orders: g.orders.size, revenue: sh(g.revenue), revenueWithCost: sh(g.revenueWithCost),
      cost: g.costed ? sh(g.cost) : null, profit: profit === null ? null : sh(profit), profitPercent: profit === null ? null : pct(profit, g.revenueWithCost),
      missingCostLines: g.missingCostLines, manualTotalOrders: g.manualOrders.size, _p: profit,
    });
  }).sort((x, y) => (y._p ?? -Infinity) - (x._p ?? -Infinity) || String(x.productId || x.categoryId).localeCompare(String(y.productId || y.categoryId)));
  rows.forEach((r) => { delete r._p; });
  const tp = tot.costed ? tot.revenueWithCost - tot.cost : null;
  const totals = {
    packs: tot.packs, orders: tot.orders.size, revenue: sh(tot.revenue), revenueWithCost: sh(tot.revenueWithCost), cost: tot.costed ? sh(tot.cost) : null,
    profit: tp === null ? null : sh(tp), profitPercent: tp === null ? null : pct(tp, tot.revenueWithCost), missingCostLines: tot.missingCostLines,
    manualTotalOrders: tot.manualOrders.size, // סבב 2: הזמנות עם סכום ידני של המנהל
  };
  return { rows, totals, isDemo, vatIncluded: false };
}

// ---- מכירות לפי סוג לקוח (כולל מע"מ) ----
const typeOf = (o) => (o.customerType === 'customer_wholesale' ? 'customer_wholesale' : o.customerUid ? 'customer_private' : 'guest');
async function customerTypesReport(db, inp, h) {
  const { list, isDemo } = await soldOrders(db, inp, h);
  const g = new Map(['customer_private', 'guest', 'customer_wholesale'].map((k) => [k, { customerType: k, label: TYPE_HE[k], orders: 0, total: 0, discounts: 0, creditUsed: 0, customers: new Set() }]));
  for (const o of list) {
    const r = g.get(typeOf(o.order));
    r.orders += 1; r.total += ag(o.pricing.total) || 0; r.discounts += PROMO.discountIncOf(o.pricing); r.creditUsed += ag(o.pricing.creditUsed) || 0;
    if (o.order.customerUid) r.customers.add(o.order.customerUid);
  }
  const t = { orders: 0, total: 0, discounts: 0, creditUsed: 0 };
  const rows = [...g.values()].map((r) => {
    for (const k of Object.keys(t)) t[k] += r[k];
    return { customerType: r.customerType, label: r.label, orders: r.orders, customers: r.customerType === 'guest' ? null : r.customers.size, total: sh(r.total), discounts: sh(r.discounts), creditUsed: sh(r.creditUsed), paid: sh(r.total - r.creditUsed), avgOrder: r.orders ? sh(Math.round(r.total / r.orders)) : null };
  });
  return { rows, totals: { orders: t.orders, total: sh(t.total), discounts: sh(t.discounts), creditUsed: sh(t.creditUsed), paid: sh(t.total - t.creditUsed) }, isDemo };
}

// ---- ביצועי מבצעים וקופונים ----
async function promotionsReport(db, inp, h) {
  const { list, isDemo } = await soldOrders(db, inp, h);
  const g = new Map();
  for (const o of list) {
    const p = o.pricing;
    const sum = liveItems(p).reduce((s, it) => s + (ag(it.lineTotal) || 0), 0);
    for (const d of PROMO.discountLinesOf(p, sum)) {
      const key = d.source + ':' + d.id;
      const r = g.get(key) || { source: d.source, id: d.id, orders: new Set(), discount: 0, ordersTotal: 0 };
      const a = d.amount; // אגורות (discountLinesOf)
      r.discount += p.pricesIncludeVat === false ? PR.addVat(a, p.vatPercent) || 0 : a; // סיטונאי: ההנחה נשמרה בלי מע"מ
      if (!r.orders.has(o.id)) { r.orders.add(o.id); r.ordersTotal += ag(p.total) || 0; }
      g.set(key, r);
    }
  }
  const [promos, coupons] = await Promise.all([
    loadMap(db, 'promotions', [...g.values()].filter((r) => r.source === 'promotion').map((r) => r.id)),
    loadMap(db, 'coupons', [...g.values()].filter((r) => r.source === 'coupon').map((r) => r.id)),
  ]);
  const rows = [...g.values()].sort((x, y) => y.discount - x.discount || (x.source + x.id).localeCompare(y.source + y.id)).map((r) => {
    const c = r.source === 'coupon' ? coupons.get(r.id) : null;
    const pr = r.source === 'promotion' ? promos.get(r.id) : null;
    return {
      source: r.source, label: DISC_HE[r.source] || r.source, id: r.id, name: pr ? pr.name || null : r.id, orders: r.orders.size, discount: sh(r.discount), ordersTotal: sh(r.ordersTotal),
      usedCount: c && Number.isInteger(c.usedCount) ? c.usedCount : null, maxUses: c && Number.isInteger(c.maxUses) ? c.maxUses : null,
    };
  });
  const tot = [...g.values()].reduce((s, r) => s + r.discount, 0);
  const withDisc = new Set([...g.values()].flatMap((r) => [...r.orders]));
  return { rows, totals: { discount: sh(tot), orders: withDisc.size, ordersAll: list.length }, isDemo };
}

// ---- השראות שהזמינו מהן ----
// orders.source = 'inspiration'. ההשראה עצמה מזוהה רק כשההזמנה הגיעה מעיצוב שמור (orders.designId ← table_designs.sourceInspirationId).
// הזמנה מכפתור "הוסיפו הכול לעגלה" בדף ההשראה לא שומרת את מזהה ההשראה – היא נספרת בשורה "השראה לא מזוהה".
async function inspirationsReport(db, inp, h) {
  const { list, isDemo } = await soldOrders(db, inp, h);
  const mine = list.filter((o) => o.order.source === 'inspiration');
  const designs = await loadMap(db, 'table_designs', mine.map((o) => o.order.designId));
  const g = new Map();
  for (const o of mine) {
    const d = designs.get(o.order.designId);
    const key = d && typeof d.sourceInspirationId === 'string' ? d.sourceInspirationId : null;
    const r = g.get(key) || { inspirationId: key, orders: 0, total: 0 };
    r.orders += 1; r.total += ag(o.pricing.total) || 0;
    g.set(key, r);
  }
  const insp = await loadMap(db, 'inspirations', [...g.keys()]);
  const rows = [...g.values()].sort((x, y) => (x.inspirationId === null) - (y.inspirationId === null) || y.total - x.total || String(x.inspirationId).localeCompare(String(y.inspirationId)))
    .map((r) => ({ inspirationId: r.inspirationId, name: r.inspirationId === null ? 'השראה לא מזוהה' : (insp.get(r.inspirationId) || {}).name || null, orders: r.orders, total: sh(r.total) }));
  const t = [...g.values()].reduce((s, r) => ({ orders: s.orders + r.orders, total: s.total + r.total }), { orders: 0, total: 0 });
  return { rows, totals: { orders: t.orders, total: sh(t.total), ordersAll: list.length }, isDemo };
}

// ---- הזמנות לפי מקור, ושימוש בעוזר ----
// "רשימה לעגלה" לא שומרת היסטוריה של שימוש (רק מונה של חלון ההגבלה), ולכן אצלה מוצגות רק ההזמנות שהגיעו ממנה.
async function toolsUsageReport(db, inp, h) {
  const a = iso(h.ilMidnight(inp.from)); const b = iso(h.ilMidnight(D.addDays(inp.to, 1)));
  const [{ list, isDemo }, conv] = await Promise.all([soldOrders(db, inp, h), db.collection('ai_conversations').where('startedAt', '>=', a).where('startedAt', '<', b).get()]);
  const g = new Map(SOURCES.map((k) => [k, { orders: 0, total: 0 }]));
  for (const o of list) {
    const k = SOURCES.includes(o.order.source) ? o.order.source : 'site';
    const r = g.get(k); r.orders += 1; r.total += ag(o.pricing.total) || 0;
  }
  let msgs = 0; let flagged = 0; let costMil = 0; // עלות – באלפיות השקל (העוזר שומר עלות שאינה עגולה לאגורה)
  for (const d of conv.docs) {
    const m = d.get('messages');
    msgs += Array.isArray(m) ? m.filter((x) => x && x.role === 'customer').length : 0;
    if (d.get('flagged') === true) flagged += 1;
    const c = d.get('costIls'); if (typeof c === 'number' && Number.isFinite(c)) costMil += Math.round(c * 1000);
  }
  const rows = SOURCES.map((k) => {
    const r = g.get(k);
    const row = { source: k, label: SOURCE_HE[k], orders: r.orders, total: sh(r.total), ordersPercent: pct(r.orders, list.length), conversations: null, customerMessages: null, flaggedConversations: null, assistantCostIls: null };
    if (k === 'assistant') Object.assign(row, { conversations: conv.size, customerMessages: msgs, flaggedConversations: flagged, assistantCostIls: Math.round(costMil) / 1000 });
    return row;
  });
  return { rows, totals: { orders: list.length, total: sh(list.reduce((s, o) => s + (ag(o.pricing.total) || 0), 0)) }, isDemo, listToCartUsageStored: false };
}

// ---- חובות סיטונאים לפי גיל החוב ----
// חשבוניות מס פתוחות (open / to_collect) – אותו בסיס כמו "שוטף – יתרות" של 2.4. גיל = ימים מ-dueDate עד asOf (ימים קלנדריים).
// עד המועד (0 ימים ומטה) – "לא הגיע מועד". 1–30, 31–60, 61–90, ומעל 90. חשבונית בלי מועד – בעמודה נפרדת.
function ageKey(dueDate, asOf) {
  if (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return 'noDueDate';
  const days = Math.round((Date.parse(asOf + 'T00:00:00Z') - Date.parse(dueDate + 'T00:00:00Z')) / 86400000);
  if (days <= 0) return 'notDue';
  if (days <= 30) return 'd1_30';
  if (days <= 60) return 'd31_60';
  if (days <= 90) return 'd61_90';
  return 'd90plus';
}
async function deferredAgingReport(db, inp) {
  const asOf = inp.to || D.ilDate(OF.clock.now());
  const snap = await db.collection('invoices').where('paymentStatus', 'in', UNPAID).get();
  const by = new Map(); let demo = false;
  for (const d of snap.docs) {
    const i = d.data();
    if (i.docType !== 'tax_invoice' || !i.buyerUid) continue;
    const r = by.get(i.buyerUid) || Object.assign({ customerUid: i.buyerUid, invoices: 0, total: 0, oldestDueDate: null }, Object.fromEntries(AGE_KEYS.map((k) => [k, 0])));
    const a = ag(i.total) || 0;
    r[ageKey(i.dueDate, asOf)] += a; r.total += a; r.invoices += 1;
    if (typeof i.dueDate === 'string' && (!r.oldestDueDate || i.dueDate < r.oldestDueDate)) r.oldestDueDate = i.dueDate;
    demo = demo || i.isDemo === true;
    by.set(i.buyerUid, r);
  }
  const custs = await loadMap(db, 'customers', [...by.keys()]);
  const tot = Object.assign({ invoices: 0, total: 0 }, Object.fromEntries(AGE_KEYS.map((k) => [k, 0])));
  const rows = [...by.values()].sort((x, y) => y.total - x.total || x.customerUid.localeCompare(y.customerUid)).map((r) => {
    for (const k of Object.keys(tot)) tot[k] += r[k];
    const c = custs.get(r.customerUid) || {};
    const out = { customerUid: r.customerUid, name: c.companyName || c.name || null, invoices: r.invoices, oldestDueDate: r.oldestDueDate, total: sh(r.total) };
    for (const k of AGE_KEYS) out[k] = sh(r[k]);
    return out;
  });
  const totals = { invoices: tot.invoices, total: sh(tot.total) };
  for (const k of AGE_KEYS) totals[k] = sh(tot[k]);
  return { rows, totals, asOf, isDemo: demo };
}

async function run(inp, h) {
  const db = getFirestore();
  if (inp.report === 'profit') return profitReport(db, inp, h);
  if (inp.report === 'customer_types') return customerTypesReport(db, inp, h);
  if (inp.report === 'promotions') return promotionsReport(db, inp, h);
  if (inp.report === 'inspirations') return inspirationsReport(db, inp, h);
  if (inp.report === 'tools_usage') return toolsUsageReport(db, inp, h);
  return deferredAgingReport(db, inp);
}

// עמודות ה-CSV (כותרות בעברית). 'label' / 'name' הם טקסט ועוברים את ההגנה מנוסחאות של csvCell.
const ADV_COLUMNS = {
  profit: [['name', 'מוצר'], ['productId', 'מזהה מוצר'], ['packs', 'חבילות'], ['orders', 'הזמנות'], ['revenue', 'הכנסה בלי מע"מ (₪)'], ['revenueWithCost', 'הכנסה עם עלות ידועה (₪)'], ['cost', 'עלות בלי מע"מ (₪)'], ['profit', 'רווח (₪)'], ['profitPercent', 'רווח (%)'], ['missingCostLines', 'שורות בלי עלות'], ['manualTotalOrders', 'הזמנות עם סכום ידני']],
  profit_category: [['name', 'קטגוריה'], ['categoryId', 'מזהה קטגוריה'], ['packs', 'חבילות'], ['orders', 'הזמנות'], ['revenue', 'הכנסה בלי מע"מ (₪)'], ['revenueWithCost', 'הכנסה עם עלות ידועה (₪)'], ['cost', 'עלות בלי מע"מ (₪)'], ['profit', 'רווח (₪)'], ['profitPercent', 'רווח (%)'], ['missingCostLines', 'שורות בלי עלות'], ['manualTotalOrders', 'הזמנות עם סכום ידני']],
  customer_types: [['label', 'סוג לקוח'], ['orders', 'הזמנות'], ['customers', 'לקוחות'], ['total', 'סה"כ כולל מע"מ (₪)'], ['discounts', 'הנחות (₪)'], ['creditUsed', 'שולם מיתרת זיכוי (₪)'], ['paid', 'שולם בכרטיס / בשוטף (₪)'], ['avgOrder', 'ממוצע להזמנה (₪)']],
  promotions: [['label', 'סוג'], ['name', 'שם / קוד'], ['orders', 'הזמנות'], ['discount', 'הנחה כולל מע"מ (₪)'], ['ordersTotal', 'סכום ההזמנות (₪)'], ['usedCount', 'שימושים בקופון (כולל שבוטלו)'], ['maxUses', 'תקרת שימושים']],
  inspirations: [['name', 'השראה'], ['inspirationId', 'מזהה השראה'], ['orders', 'הזמנות'], ['total', 'סכום ההזמנות (₪)']],
  tools_usage: [['label', 'מקור ההזמנה'], ['orders', 'הזמנות'], ['ordersPercent', 'מתוך כל ההזמנות (%)'], ['total', 'סכום ההזמנות (₪)'], ['conversations', 'שיחות עם העוזר'], ['customerMessages', 'הודעות לקוחות'], ['flaggedConversations', 'שיחות מסומנות'], ['assistantCostIls', 'עלות העוזר (₪)']],
  deferred_aging: [['name', 'לקוח'], ['invoices', 'חשבוניות פתוחות'], ['notDue', 'לא הגיע מועד (₪)'], ['d1_30', '1–30 ימים (₪)'], ['d31_60', '31–60 ימים (₪)'], ['d61_90', '61–90 ימים (₪)'], ['d90plus', 'מעל 90 ימים (₪)'], ['noDueDate', 'בלי מועד (₪)'], ['total', 'סה"כ (₪)'], ['oldestDueDate', 'המועד הישן ביותר']],
};
const csvKey = (inp) => (inp.report === 'profit' && inp.groupBy === 'category' ? 'profit_category' : inp.report);

module.exports = { run, ADV_REPORTS, ADV_COLUMNS, csvKey, splitProportional, ageKey, _test: { netLines } };
