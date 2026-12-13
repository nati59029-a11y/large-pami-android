'use strict';
// א7 (8.12.2026, יישור האתר לאפליקציה; חוזה א0 סעיף 5; החלטות 5, 6): גשר הסטטוס מהאפליקציה – הצד של האתר.
// האפליקציה (firebase/functions/site-st.js) כותבת מצב רצוי לכל הזמנה: app_status/{orderId} = { st, q, due, why?, v, poke? } (פירוט: firebase/functions/lib/site-st.js).
// הטריגר siteAppStatus (index.js) קורא לכאן, וכאן ההזמנה באתר מובאת למצב הזה – רק דרך הקוד הקיים של האתר:
//   'packing' → app_packing (באריזה).
//   'ready'   → חוסרים: השורות ב-order_pricing / order_items מתעדכנות לפי q (הקטנה / removed), הסכום מחושב מחדש (totalsOf) ומושווה ל-due של האפליקציה;
//               חיוב הסכום הסופי – chargeOnStockConfirmed (מסגרת ← אסימון), עם נעילה payments/{id}_charge_{טביעה} (פעם אחת, גם בהפעלה כפולה/מקבילה);
//               לעולם לא יותר ממה שאושר בקופה; ואז app_ready (מוכנה), חשבונית מס/קבלה אחת (issueInvoiceSafe). שוטף – בלי חיוב (החשבונית במסירה, כמו היום).
//   'out'     → app_out (בדרך אליכם; רק במשלוח – באיסוף נשאר "מוכנה").
//   'done'    → משלוח: app_delivered (נמסרה); איסוף: app_completed (הושלמה). שוטף – חשבונית מס במסירה (onDeferredDelivered), כמו היום.
//   'cancel'  → cancelOrRefund (שחרור מסגרת / זיכוי מלא + חשבונית זיכוי; הזמנה שהושלמה – זיכוי בלי שינוי סטטוס), בשם "מנהל" (האפליקציה בדקה שזה מנהל).
// מצב שכבר הושג – לא נוגעים (כל צעד נבדק שוב בטרנזקציה). מייל: רק דרך applyTransition (notifyOrderEvent) – הודעה אחת לכל שינוי סטטוס.
// אין סכומים ב-orders / order_events (החוזה משלב 1.3) – הסכומים רק ב-order_pricing וב-payments.
// תוצאה: app_status.res = { ok, at, did, err?, he? } (רק השרת כותב; הכללים חוסמים את app_status לכולם). כשל קבוע (סיבה חדשה) – רשומה ביומן ההזמנה
// (מנהל) והתראה למנהל (app_sync_failed). שגיאה זמנית (חיוב/ביטול שמתבצעים עכשיו, ספק לא זמין) – נזרקת, והטריגר מנסה שוב.

const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb');
const OF = require('./orderFlow');
const OM = require('./orderMoney');
const PR = require('./pricing');

const { clock } = OF;
const iso = (ms) => new Date(ms).toISOString();
const sh = PR.toShekels;
const ag = PR.fromShekels;
const subc = (ref, name) => ref.firestore.collection(`${ref.path}/${name}`);
const demoOf = (order) => (order && order.isDemo === true ? { isDemo: true } : {});
const ACTOR = { uid: 'app', role: 'app' };
const OID_RE = /^[A-Za-z0-9_-]{7,39}$/;
const STS = ['packing', 'ready', 'out', 'done', 'cancel'];
// מיקום הסטטוס באתר מול המצבים של האפליקציה
const RANK = { pending_payment: -1, received: 0, stock_check: 0, awaiting_packing: 0, packing: 1, ready: 2, out_for_delivery: 3, delivered: 4, completed: 5, cancelled: 9 };
const WANT = { packing: 1, ready: 2, out: 3, done: 4 };
class Perm extends Error { constructor(code) { super(code); this.code = code; } }
const TRANSIENT = ['aborted', 'unavailable', 'deadline-exceeded', 'resource-exhausted', 'internal'];
const HE = {
  'no-map': 'שורות ההזמנה באפליקציה לא מקושרות לשורות באתר', 'more-than-paid': 'כמות באפליקציה גדולה ממה שהוזמן באתר', 'all-removed': 'כל המוצרים ירדו – צריך ביטול (מנהל)',
  'shipping-fee-missing': 'עוד לא נקבע מחיר משלוח בהזמנה באתר', 'amount-mismatch': 'הסכום באפליקציה שונה מהסכום שהאתר חישב – לא חויב', 'over-frame': 'הסכום גבוה ממה שהלקוח אישר בקופה – לא חויב',
  overcharged: 'כבר חויב יותר מהסכום הסופי – נדרש זיכוי חלקי (מנהל)', 'charged-before-pick': 'ההזמנה חויבה באתר לפני סיום הליקוט, והליקוט באפליקציה שונה (חוסר או סכום אחר) – נדרש זיכוי חלקי ידני באתר (מנהל). לא חויב שוב ולא עבר ל"מוכנה"', 'on-hold': 'ההזמנה באתר ממתינה (לאישור לקוח או לתשלום)', 'no-payment-provider': 'ספק התשלום באתר לא מחובר',
  'mock-blocked': 'תשלום דמה חסום בסביבה הזו', 'bad-transition': 'המעבר לא אפשרי מהסטטוס הנוכחי באתר', 'wrong-fulfillment': 'סוג המסירה באתר לא מתאים', 'bad-request': 'בקשה לא תקינה מהאפליקציה',
  'payment-link-sent': 'החיוב בכרטיס לא הצליח – נשלח ללקוח קישור תשלום במייל. ההזמנה תתקדם לבד אחרי התשלום (לא צריך "נסה שוב")',
  'payment-link-no-mail': 'החיוב בכרטיס לא הצליח, ולהזמנה באתר אין מייל – הקישור לא נשלח. צרו קשר עם הלקוח (תשלום או ביטול)',
  'pricing-mismatch': 'הסכום השמור באתר לא תואם לחישוב', 'bad-pricing': 'שורת מחיר לא תקינה בהזמנה באתר', 'no-vat': 'חסר אחוז מע"מ בהזמנה באתר', 'no-order': 'ההזמנה לא נמצאה באתר',
};
const heOf = (c) => HE[c] || (String(c).startsWith('charge-') ? 'החיוב באתר לא הצליח (' + String(c).slice(7, 40) + ') – לא חויב. נסו שוב, או בטלו את ההזמנה' : 'שגיאה באתר (' + String(c).slice(0, 40) + ')');
const LINK_ERRS = ['payment-link-sent', 'payment-link-no-mail']; // החלטה 10
const isTransient = (e) => e instanceof HttpsError && TRANSIENT.includes(e.code) && !['bad-transition'].includes(e.details && e.details.reason);
const permOf = (e) => (e instanceof Perm ? e.code : (e instanceof HttpsError ? (e.details && e.details.reason) || e.code : null));

// מעבר אחד (טרנזקציה): רק אם ההזמנה עוד לא הגיעה לשם. השם של כל פעולה כתוב במפורש (92-notify סורק את הקוד)
const APPLY = {
  app_packing: (tx, ref, o, at, u) => OF.applyTransition(tx, ref, o, 'app_packing', ACTOR, at, u),
  app_ready: (tx, ref, o, at, u) => OF.applyTransition(tx, ref, o, 'app_ready', ACTOR, at, u),
  app_out: (tx, ref, o, at, u) => OF.applyTransition(tx, ref, o, 'app_out', ACTOR, at, u),
  app_delivered: (tx, ref, o, at, u) => OF.applyTransition(tx, ref, o, 'app_delivered', ACTOR, at, u),
  app_completed: (tx, ref, o, at, u) => OF.applyTransition(tx, ref, o, 'app_completed', ACTOR, at, u),
};
async function step(db, ref, action, rank, upd) {
  const at = iso(clock.now());
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new Perm('no-order');
    const order = Object.assign({ id: s.id }, s.data());
    if ((RANK[order.status] ?? -1) >= rank) return null; // כבר שם (או בוטלה)
    const t = APPLY[action](tx, ref, order, at, { update: Object.assign({ appStatusAt: at }, upd || {}), data: { by: 'app' } });
    return { order, t };
  });
  if (!r) return null;
  await require('./checkout').orderStatusMail(r.order, r.t.to).catch(() => ({ sent: false })); // הזמנה שהצוות פתח (source 'staff') – כמו changeStatus
  if ((r.t.to === 'delivered' || r.t.to === 'completed') && r.order.paymentTerms === 'deferred') {
    await require('./deferred').onDeferredDelivered(db, r.order, ACTOR, at).catch((e) => console.error('appStatus onDeferredDelivered', e && e.message));
  }
  return action;
}

// השורות אחרי החוסרים (q: itemId → כמות). מחזיר העתק של pricing.items וה-order_items שצריך לעדכן
function linesAfter(pricing, q) {
  const items = (pricing.items || []).map((x) => Object.assign({}, x));
  const ch = [];
  for (const it of items) {
    if (it.removed === true) continue;
    const n = Object.prototype.hasOwnProperty.call(q, it.itemId) ? q[it.itemId] : 0;
    if (!Number.isInteger(n) || n < 0) throw new Perm('bad-request');
    if (n > it.packs) throw new Perm('more-than-paid');
    if (n === it.packs) continue;
    const unit = ag(it.unitPrice);
    if (n === 0) { it.removed = true; it.lineTotal = 0; ch.push([it.itemId, { stockStatus: 'removed', checkedBy: 'app' }]); } else { it.packs = n; it.lineTotal = sh(unit * n); ch.push([it.itemId, { packs: n, stockStatus: 'ok', checkedBy: 'app' }]); }
  }
  return { items, ch };
}

// סיום ליקוט: חוסרים ← סכום ← חיוב (פעם אחת) ← "מוכנה" ← חשבונית
async function ready(db, ref, w) {
  const oid = ref.id;
  const pRef = subc(ref, 'order_pricing').doc('main');
  const now = clock.now();
  const at = iso(now);
  const plan = await db.runTransaction(async (tx) => {
    const [o, p, its, pays] = await Promise.all([tx.get(ref), tx.get(pRef), tx.get(subc(ref, 'order_items')), tx.get(OM.paymentsOf(db, oid))]);
    if (!o.exists || !p.exists) throw new Perm('no-order');
    const order = Object.assign({ id: o.id }, o.data());
    if ((RANK[order.status] ?? -1) >= 2) return { kind: 'skip' };
    // החלטה 10: אחרי חיוב שנכשל נשלח ללקוח קישור תשלום (hold = payment_retry). עד שישלם – בלי חיוב נוסף ובלי קישור נוסף; אותה שגיאה
    // כמו קודם (בלי התראה חוזרת למנהל). התשלום בקישור (orderMoney.handleRetryPayment) ממשיך מכאן לבד
    if (order.hold === 'payment_retry' && order.appOrdId) throw new Perm(LINK_ERRS.includes(w.res && w.res.err) ? w.res.err : 'payment-link-sent');
    OF.checkTransition('app_ready', order, ACTOR.role); // ממתינה (אישור לקוח / קישור תשלום) – נדחה כאן
    const pricing = p.data();
    const charged0 = OM.chargedOf(pays.docs);
    const deferred = order.paymentTerms === 'deferred';
    // חוסרים – רק לפני החיוב (אחרי חיוב השורות כבר נקבעו; ניסיון חוזר לא משנה אותן שוב)
    let np = pricing;
    if (charged0 === 0) {
      if (!Object.keys(w.q || {}).length || w.miss) throw new Perm('no-map');
      const L = linesAfter(pricing, w.q);
      const t = OM.totalsOf(pricing, L.items);
      if (t.live === 0) throw new Perm('all-removed');
      if (t.ship === null && !ag(pricing.totalOverride) && order.fulfillment !== 'pickup') throw new Perm('shipping-fee-missing');
      const total = ag(pricing.totalOverride) || t.subtotal + (t.ship || 0);
      np = Object.assign({}, pricing, { items: L.items, subtotal: sh(t.subtotal), subtotalExVat: t.subtotalEx === null ? null : sh(t.subtotalEx), vatAmount: t.vatAmount === null ? null : sh(t.vatAmount), total: sh(total) });
      if (pricing.shippingFee == null && order.fulfillment === 'pickup') np.shippingFee = 0;
      // הסכום של האפליקציה מול החישוב של האתר. סיטונאי: מע"מ מעוגל לשורה באפליקציה מול עיגול על הסכום באתר – עד אגורה לשורה
      const due = total - OM.creditAppliedOf(np);
      const due0 = ag(pricing.total) - OM.creditAppliedOf(pricing);
      const tol = pricing.pricesIncludeVat === false ? Math.max(1, (pricing.items || []).length) : 0;
      if (!Number.isInteger(w.due) || Math.abs(due - w.due) > tol) throw new Perm('amount-mismatch');
      if (due > due0) throw new Perm('over-frame'); // לעולם לא יותר ממה שהלקוח אישר בקופה
      if (L.ch.length) {
        tx.update(pRef, { items: np.items, subtotal: np.subtotal, subtotalExVat: np.subtotalExVat, vatAmount: np.vatAmount, total: np.total, ...(np.shippingFee !== pricing.shippingFee ? { shippingFee: np.shippingFee } : {}) });
        const ex = new Set(its.docs.map((d) => d.id));
        for (const [id, u] of L.ch) if (ex.has(id)) tx.update(subc(ref, 'order_items').doc(id), Object.assign({ checkedAt: at }, u));
      }
    } else {
      // א7 (סבב 1): כבר חויב באתר לפני סיום הליקוט באפליקציה (למשל confirmStock מהאתר לפני החסימה app-managed). מותר להמשיך רק אם
      // הליקוט באפליקציה תואם בדיוק לשורות ולסכום שחויבו. חוסר / סכום שונה ← בלי מעבר, התראה למנהל: נדרש זיכוי חלקי (לא מזכים אוטומטית)
      let diff = !Object.keys(w.q || {}).length || !!w.miss;
      if (!diff) { try { diff = linesAfter(pricing, w.q).ch.length > 0; } catch (e) { if (e instanceof Perm) diff = true; else throw e; } }
      const due1 = OM.chargeTotal(pricing) - OM.creditAppliedOf(pricing);
      const tol = pricing.pricesIncludeVat === false ? Math.max(1, (pricing.items || []).length) : 0;
      if (diff || !Number.isInteger(w.due) || Math.abs(due1 - w.due) > tol) throw new Perm('charged-before-pick');
    }
    if (deferred) return { kind: 'deferred' };
    const total = OM.chargeTotal(np);
    const due = total - OM.creditAppliedOf(np);
    if (charged0 > due) throw new Perm('overcharged');
    const key = `${oid}_charge_${OM.fingerprintOf(np)}`;
    if (charged0 === due) return { kind: 'finish', key, due };
    // סבב 2 (ליקוי 1): משלוח שהמנהל קבע (setAppShipping) – חיוב אוטומטי (מסגרת + אסימון) רק עד מה שהלקוח אישר בקופה; ההפרש בקישור תשלום
    // סבב 3: התקרה = מה שהלקוח אישר לשלם בכרטיס בקופה (appApprovedDue, נשמר פעם אחת) – לא הזיכוי אחרי החוסרים (חוסר הקטין את הזיכוי ← התקרה גדלה).
    // בלי appApprovedDue (נכתב לפני סבב 3) – הזהיר: כל הזיכוי שנוצל יורד מהסכום שאושר
    const autoCap = pricing.appApprovedDue != null ? Math.max(0, ag(pricing.appApprovedDue))
      : pricing.appApprovedTotal != null ? Math.max(0, ag(pricing.appApprovedTotal) - (ag(pricing.creditUsed) || 0)) : null;
    if (pays.docs.some((d) => ['cancel', 'refund'].includes(d.get('kind')) && d.get('status') === 'processing' && OM.fresh(d, now))) throw new HttpsError('aborted', 'ההזמנה מבוטלת עכשיו', { reason: 'cancel-in-progress' });
    if (pays.docs.some((d) => d.get('kind') === 'charge' && d.get('status') === 'processing' && OM.fresh(d, now))) throw new HttpsError('aborted', 'החיוב כבר מתבצע', { reason: 'charge-in-progress' });
    const PM = require('./payMock');
    if (PM.providerOf() !== 'mock') throw new Perm('no-payment-provider');
    if (PM.mockBlockedReason()) throw new Perm('mock-blocked');
    const lockRef = db.doc('payments/' + key);
    const lock = pays.docs.find((d) => d.id === key);
    tx.set(lockRef, Object.assign({
      orderId: oid, kind: 'charge', provider: 'mock', status: 'processing', idempotencyKey: key, amount: sh(due),
      chargedAmount: lock ? lock.get('chargedAmount') || 0 : 0, parts: lock ? lock.get('parts') || [] : [], fingerprint: OM.fingerprintOf(np),
      installments: Number.isInteger(pricing.installments) ? pricing.installments : 1, actorUid: ACTOR.uid, via: 'app',
      createdAt: lock ? lock.get('createdAt') : at, updatedAt: at,
    }, demoOf(order)), { merge: true });
    return { kind: 'charge', key, due, autoCap };
  });
  if (plan.kind === 'skip') return null;
  if (plan.kind === 'charge') {
    let c;
    try { c = await OM.chargeOnStockConfirmed({ orderId: oid, amount: plan.due, idempotencyKey: plan.key, actorUid: ACTOR.uid, at, autoCap: plan.autoCap }); } catch (e) {
      await db.doc('payments/' + plan.key).update({ status: 'failed', reason: 'provider-error', updatedAt: at }).catch(() => {});
      if (e instanceof HttpsError) throw e;
      throw new HttpsError('unavailable', 'ספק התשלום לא זמין כרגע', { reason: 'provider-error' });
    }
    if (c.status !== 'charged') {
      // החלטה 10 (12.12.2026): החיוב נכשל (מסגרת שפגה / נדחה / סכום מעל המסגרת בלי אסימון) – קישור תשלום ללקוח על היתרה, דרך המנגנון הקיים
      // של האתר (startPaymentRetry: hold = payment_retry, מייל payment_link). פעם אחת לכל כשל: הניסיון הבא נעצר למעלה (hold) לפני כל חיוב.
      // ההתראה למנהל – alertMgr (שגיאה חדשה). חיוב כפול לא אפשרי: התשלום בקישור נרשם על אותה נעילה (chargeKey), ואחריו charged0 === due
      let link = null;
      try { link = await OM.startPaymentRetry(db, oid, { due: c.remaining, chargeKey: plan.key, reason: c.reason || c.status, actor: ACTOR, once: true }); } catch (e) { console.error('appStatus payment link', e && e.message); }
      if (link && link.sent) throw new Perm(link.mailSent ? 'payment-link-sent' : 'payment-link-no-mail');
      throw new Perm('charge-' + (c.reason || c.status));
    }
  }
  // המעבר: רק קריאה אחת מצליחה – ורק היא מפיקה חשבונית
  const order = await db.runTransaction(async (tx) => {
    const [o, p, pays] = await Promise.all([tx.get(ref), tx.get(pRef), tx.get(OM.paymentsOf(db, oid))]);
    if (!o.exists || !p.exists) throw new Perm('no-order');
    const ord = Object.assign({ id: o.id }, o.data());
    if ((RANK[ord.status] ?? -1) >= 2) return null;
    const upd = { appStatusAt: at, readyAt: at, packedBy: ACTOR.uid };
    if (plan.kind !== 'deferred') {
      const total = OM.chargeTotal(p.data());
      const charged = OM.chargedOf(pays.docs);
      // סבב 1: כמו confirmStock (שלב 5.3) – אם הזיכוי שנוצל גדול מסכום המוצרים אחרי החוסר, ההפרש חוזר ליתרת הלקוח (הקריאות לפני הכתיבות)
      const applied53 = OM.creditAppliedOf(p.data());
      const cr53 = applied53 < (ag(p.get('creditUsed')) || 0) ? await require('./credits').prepareReturn(tx, db, ref, ord, p) : null;
      if (charged !== total - applied53) throw new Perm('amount-mismatch');
      tx.update(p.ref, { chargedAmount: sh(charged), chargedAt: at });
      require('./credits').writeExcess(tx, cr53, applied53, at);
    }
    APPLY.app_ready(tx, ref, ord, at, { update: upd, data: { by: 'app', payment: plan.kind === 'deferred' ? 'deferred' : 'charged' } });
    return ord;
  });
  if (!order) return null;
  const done = Object.assign({}, order, { status: 'ready' });
  if (plan.kind !== 'deferred') {
    if (plan.due === 0) await OM.releaseOpenAuths53(db, done, plan.key, at); // הכול מיתרת זיכוי – המסגרת משתחררת
    const inv = await OM.issueInvoiceSafe(db, done, 'tax_invoice_receipt', { idempotencyKey: plan.key + ':invoice' }, at);
    await db.doc('payments/' + plan.key).update(inv.invoiceId ? { invoiceId: inv.invoiceId } : { invoiceError: String(inv.error).slice(0, 200) }).catch(() => {});
  }
  await require('./checkout').orderStatusMail(order, 'ready').catch(() => ({ sent: false }));
  return 'app_ready';
}

async function cancel(db, ref, w) {
  const s = await ref.get();
  if (!s.exists) throw new Perm('no-order');
  const st = s.get('status');
  if (st === 'cancelled' || st === 'pending_payment') return null;
  const who = { uid: 'app', role: 'manager' }; // הביטול נעשה באפליקציה, ושם רק מנהל יכול (orders.js cancelOrder, החלטה 6)
  const inp = { orderId: ref.id, reason: 'manager_decision', note: ('בוטל באפליקציה' + (w.why ? ': ' + w.why : '')).slice(0, 500) };
  if (OF.OPEN.includes(st)) { await OM.cancelOrRefund(db, who, inp, true); return 'cancel'; }
  // הושלמה – זיכוי מלא בלי שינוי סטטוס (refundOrder). פעם אחת: נעילת הזיכוי הקודם
  const lk = await db.doc(`payments/${ref.id}_refund`).get();
  if (lk.exists && lk.get('status') === 'done') return null;
  try { await OM.cancelOrRefund(db, who, inp, false); return 'refund'; } catch (e) { if (permOf(e) === 'nothing-to-refund') return null; throw e; }
}

// האוסף של הבקשות. בבדיקות (113-app-status.js) – אוסף אחר, כדי שהטריגר האמיתי באמולטור (siteAppStatus, תהליך אחר) לא ירוץ במקביל לבדיקה
const COLL = { name: 'app_status' };

// ביצוע הבקשה הנוכחית של הזמנה אחת. מחזיר { ok, did, err? }. שגיאה זמנית – נזרקת
async function apply(oid) {
  if (!OID_RE.test(String(oid || ''))) return { ok: false, skip: 'bad-id' };
  const db = getFirestore();
  const bref = db.doc(COLL.name + '/' + oid);
  const ref = db.doc('orders/' + oid);
  const b = await bref.get();
  if (!b.exists) return { ok: false, skip: 'none' };
  const w = b.data();
  const did = [];
  let err = null;
  try {
    if (!STS.includes(w.st) || (w.q != null && (typeof w.q !== 'object' || Array.isArray(w.q)))) throw new Perm('bad-request');
    if (w.st === 'cancel') { const r = await cancel(db, ref, w); if (r) did.push(r); } else {
      const s = await ref.get();
      if (!s.exists) throw new Perm('no-order');
      const o = s.data();
      if (o.status !== 'cancelled') {
        const pick = o.fulfillment === 'pickup';
        let target = WANT[w.st];
        if (pick && target === 3) target = 2; // איסוף: אין "בדרך אליכם"
        const add = (x) => { if (x) did.push(x); };
        if (target >= 1) add(await step(db, ref, 'app_packing', 1));
        if (target >= 2) add(await ready(db, ref, w));
        if (target >= 3 && !pick) add(await step(db, ref, 'app_out', 3));
        if (target >= 4) {
          if (pick) { const cur = (await ref.get()).get('status'); if (cur !== 'delivered') add(await step(db, ref, 'app_completed', 4)); } // "נאסף" באתר (delivered) – משם הושלמה אוטומטית
          else add(await step(db, ref, 'app_delivered', 4));
        }
      }
    }
  } catch (e) {
    if (isTransient(e)) throw e;
    err = permOf(e);
    if (!err) throw e; // שגיאה לא צפויה – כמו זמנית (ניסיון חוזר)
  }
  const at = iso(clock.now());
  const res = err ? { ok: false, at, did, err: String(err).slice(0, 60), he: heOf(err) } : { ok: true, at, did };
  // סבב 2: השוואה לשגיאה האחרונה בתוך טרנזקציה – שתי ריצות מקבילות עם אותה שגיאה ← התראה אחת למנהל
  const fresh = await db.runTransaction(async (tx) => {
    const cur = await tx.get(bref);
    const prev = (cur.exists && cur.get('res')) || {};
    tx.update(bref, { res });
    return !!err && prev.err !== res.err;
  });
  if (fresh) await alertMgr(db, ref, res).catch((e) => console.error('appStatus alert', e && e.message));
  return res;
}
async function alertMgr(db, ref, res) {
  const s = await ref.get();
  if (!s.exists) return;
  const order = Object.assign({ id: s.id }, s.data());
  await subc(ref, 'order_events').doc().set(Object.assign({ type: 'app_sync', action: 'app_sync_failed', fromStatus: order.status, toStatus: order.status, actorUid: null, actorRole: 'system', at: res.at, data: { error: res.err }, visibility: 'manager' }, demoOf(order)));
  await OF.notifyOrderEvent(order, 'app_sync_failed', { db, at: res.at });
}

// גוף הטריגר: רק כשהבקשה השתנתה (st/q/due/why/v/poke). הכתיבה של res עצמה – בלי ריצה נוספת
async function onWrite(oid, before, after) {
  if (!after) return { ok: false, skip: 'deleted' };
  if (before && sigOf(before) === sigOf(after)) return { ok: false, skip: 'same' };
  return apply(oid);
}
// אותה חתימה כמו firebase/functions/lib/site-st.js sigOf (האפליקציה). העתק – שני ה-codebases מתפרסמים בנפרד
function sigOf(x) {
  if (!x) return '';
  return JSON.stringify([x.st || '', Object.keys(x.q || {}).sort().map((k) => [k, x.q[k]]), x.due == null ? null : x.due, x.why || '', x.v || 0, x.poke || 0, x.miss || 0]);
}

module.exports = { apply, onWrite, sigOf, linesAfter, RANK, HE, heOf, _coll: COLL };
