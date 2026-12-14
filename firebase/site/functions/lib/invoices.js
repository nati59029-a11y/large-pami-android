'use strict';
// שלב 2.3: חשבוניות (אפיון פרקים 6.2 מסך 8, 6.5, 8.1, 8.2, 8.4; תוכנית שלב 2, ה1–ה5).
//
//   issueInvoice(orderId, docType, opts?)  – הממשק לשלבים 2.2 ו-2.4 (קריאה פנימית בשרת, לא דרך הדפדפן).
//   issueInvoiceCall      – הפונקציה issueInvoice לאפליקציה: הפקה ידנית, מנהל בלבד.
//   setAllocationNumber   – מספר הקצאה, פעם אחת בלבד (מנהל). החריג היחיד לנעילה.
//   resendInvoice         – שליחה חוזרת (מנהל): מוודא שקובץ ה-PDF קיים, ומכניס מייל חיוני לתור (notifications).
//   exportInvoices        – ייצוא חודש לרואה החשבון (מנהל): CSV עם BOM, או PDF מרוכז.
//
// עקרונות:
// 1. מונה נפרד לכל סוג מסמך (invoice_counters/{docType}), ומספר חדש נלקח רק בתוך טרנזקציה – יחד עם כתיבת החשבונית.
//    אין increment מחוץ לטרנזקציה, ולכן אין כפילות ואין חור (גם ב-50 הפקות במקביל).
// 2. מזהה החשבונית קבוע: {docType}_{number} (למשל tax_invoice_receipt_17). כך גם כללי Storage יודעים של מי הקובץ.
// 3. חשבונית נוצרת נעולה (locked: true). כללי Firestore חוסמים כל כתיבה מהדפדפן ומהאפליקציה, גם של מנהל.
//    בשרת: אף פונקציה לא משנה את התוכן. מה שנכתב אחרי ההפקה: allocationNumber (פעם אחת, setAllocationNumber),
//    ו-pdfHistory (רישום של כל גרסת PDF שנוצרה – שדה של המערכת, לא של התוכן).
// 4. מניעת כפילות: חשבונית אחת לכל (הזמנה, סוג מסמך). orders/{id}.invoiceIds נבדק ונכתב באותה טרנזקציה.
// 5. סכומים: החישוב באגורות שלמות. במסד – שקלים עם 2 ספרות (כמו בכל המערכת). כלל העיגול (מתועד גם בדוח):
//    סיטונאי (שורות בלי מע"מ): מע"מ המוצרים = עיגול(סכום השורות × שיעור) – פעם אחת למסמך, לא לכל שורה.
//      דמי המשלוח נקבעים במערכת כולל מע"מ, ולכן שורת המשלוח = עיגול(משלוח ÷ (1 + שיעור)), והמע"מ שלה = ההפרש.
//      סה"כ = סכום השורות + מע"מ = בדיוק הסכום של ההזמנה (מה שחויב).
//    פרטי (שורות כולל מע"מ): סה"כ = סכום השורות. לפני מע"מ = עיגול(סה"כ ÷ (1 + שיעור)). מע"מ = סה"כ פחות לפני מע"מ.
//    "עיגול" = Math.round על אגורות (חצי אגורה ומעלה – למעלה).
// 6. בכל מסמך שאינו בפרויקט האמיתי במצב חי – isDemo: true, ובקובץ: "מסמך בדיקה – אינו חשבונית מס".

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('./siteDb'); // א3: מסד האתר (site) ונתיבי b/{bizId}/
const { getStorage } = require('firebase-admin/storage');

const { requireManager } = require('./roles');
const { _util: U } = require('./catalogApi');
const { validVatRate } = require('./money');
const PR = require('./pricing');
const PDF = require('./invoicePdf');

const DOC_TYPES = ['tax_invoice_receipt', 'tax_invoice', 'credit_invoice', 'receipt'];
const ID_RE = /^(tax_invoice_receipt|tax_invoice|credit_invoice|receipt)_([1-9]\d{0,9})$/;
const MAX_ATTEMPTS = 20; // ניסיונות לטרנזקציה (בתוך runTransaction)
const OUTER_ATTEMPTS = 6; // ואם כולם נכשלו בגלל עומס על המונה – עוד סבבים, עם המתנה אקראית ביניהם

// עומס על המונה: מונה אחד = מסמך אחד, וכל הפקה מאותו סוג כותבת אליו. כדי לא "להתנגש" בתוך אותו שרת,
// ההפקות מאותו סוג בתוך אותו מופע של השרת עוברות בתור (אחת אחרי השנייה). בין מופעים שונים – הטרנזקציה מגינה.
// התור משפר רק מהירות: הנכונות (בלי כפילות ובלי חור) באה מהטרנזקציה בלבד.
const queues = new Map();
function inQueue(key, fn) {
  const prev = queues.get(key) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  queues.set(key, tail);
  tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}
const isContention = (e) => !(e instanceof HttpsError) && (e && (e.code === 10 || e.code === 'aborted' || /Exceeded maximum number of retries|lock timeout|contention|ABORTED/i.test(String(e.message))));
async function withRetry(fn) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (!isContention(e) || i >= OUTER_ATTEMPTS) throw e;
      await new Promise((r) => setTimeout(r, 100 + Math.floor(Math.random() * 400 * i)));
    }
  }
}
// ערכי "דמה" לפרטי העסק עד שימולאו בהגדרות (ה5)
const SELLER_PLACEHOLDER = { name: 'דמה – שם העסק', businessId: 'דמה – 000000000', address: 'דמה – כתובת העסק' };

// ---- שעון מוזרק (לבדיקות: ייצוא לפי חודש) ----
let nowFn = () => Date.now();
const clock = { now: () => nowFn(), _set(fn) { nowFn = typeof fn === 'function' ? fn : () => Date.now(); } };
const iso = (ms) => new Date(ms).toISOString();
const IL_DATE = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDay = (ms) => IL_DATE.format(new Date(ms));
function addDays(date, n) { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

const ag = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) : null);
const sh = (a) => Number((a / 100).toFixed(2));
const idOf = (docType, n) => `${docType}_${n}`;
function parseId(id) {
  const m = ID_RE.exec(String(id || ''));
  return m ? { docType: m[1], number: Number(m[2]) } : null;
}
const pdfPathOf = (year, invoiceId) => `invoices/${year}/${invoiceId}.pdf`;

function projectId() { return process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || ''; }
// מסמך בדיקה: כל עוד זה לא הפרויקט האמיתי במצב חי, או שהמנהל ביקש סימון (invoices.demoWatermark)
function isDemoDoc(priv, pub) {
  const live = pub && pub.siteMode === 'live';
  const wm = priv && priv.invoices && priv.invoices.demoWatermark === true;
  return projectId() !== 'largpeami' || !live || wm;
}
function sellerOf(priv) {
  const i = (priv && priv.invoices) || {};
  const t = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);
  return { name: t(i.businessName, SELLER_PLACEHOLDER.name), businessId: t(i.businessId, SELLER_PLACEHOLDER.businessId), address: t(i.businessAddress, SELLER_PLACEHOLDER.address) };
}
function startNumberOf(priv, docType) {
  const v = priv && priv.invoices && priv.invoices.startNumbers ? priv.invoices.startNumbers[docType] : undefined;
  return Number.isInteger(v) && v >= 1 && v <= 999999999 ? v : 1;
}
const fail = (msg, reason) => new HttpsError('failed-precondition', msg, { reason });
// אותו bucket כמו siteBucket() ב-index.js: BACKUP_BUCKET אם הוגדר (באמולטור: demo-largpeami), אחרת ברירת המחדל של הפרויקט
const defaultBucket = () => (process.env.BACKUP_BUCKET ? getStorage().bucket(process.env.BACKUP_BUCKET) : getStorage().bucket());

// =====================================================================================
// חישוב התוכן של חשבונית מס / חשבונית מס-קבלה מתוך ההזמנה (בלי מספר). זורק אם משהו לא מתאים.
// =====================================================================================
function invoiceBody(order, pricing, items, rate) {
  const names = new Map(items.map((d) => [d.id, d.data()]));
  const wholesale = pricing.pricesIncludeVat === false;
  if (wholesale && pricing.vatPercent !== rate) throw fail(`אחוז המע"מ בהגדרות (${rate}%) שונה מזה שבהזמנה (${pricing.vatPercent}%). צריך לחשב את ההזמנה מחדש לפני הפקה`, 'vat-changed');
  const lines = [];
  let sum = 0;
  for (const it of Array.isArray(pricing.items) ? pricing.items : []) {
    if (!Number.isInteger(it.packs) || it.packs <= 0) continue;
    if (it.removed === true) continue; // שלב 2.4 (אינטגרציה עם 2.2): שורה שהוחלפה או הורדה (lineTotal 0) לא נכנסת לחשבונית
    const unit = ag(it.unitPrice);
    const total = ag(it.lineTotal);
    if (unit === null || total === null || total < 0) throw fail('שורה בלי מחיר בהזמנה', 'line-without-price');
    const n = names.get(it.itemId) || {};
    const name = n.nameSnapshot || it.productId || 'מוצר';
    lines.push({ description: n.colorSnapshot ? `${name} – ${n.colorSnapshot}` : name, quantity: it.packs, unitPrice: sh(unit), lineTotal: sh(total) });
    sum += total;
  }
  if (!lines.length) throw fail('אין שורות בהזמנה', 'no-lines');
  // === שלב 5.1 – התחלה === שורת הנחה (מבצע / קופון) לכל רשומה ב-order_pricing.discounts, בסכום שלילי ובאותו בסיס של השורות
  // (פרטי – כולל מע"מ; סיטונאי – לפני מע"מ). המע"מ מחושב מהסכום אחרי ההנחה. אופן הרישום – (לא מאומת – לרואה חשבון).
  const PROMO = require('./promotions');
  for (const d of PROMO.discountLinesOf(pricing, sum)) {
    lines.push({ description: PROMO.DISCOUNT_LABEL[d.source] || 'הנחה', quantity: null, unitPrice: null, lineTotal: sh(-d.amount) });
    sum -= d.amount;
  }
  // === שלב 5.1 – סוף ===
  let fee = ag(pricing.shippingFee);
  if (fee === null) {
    if (order.fulfillment === 'pickup') fee = 0;
    else throw fail('מחיר המשלוח עוד לא נקבע', 'shipping-not-set');
  }
  let subtotalNet; let vat; let total;
  if (wholesale) {
    const vatProducts = PR.addVat(sum, rate) - sum;
    const shipNet = PR.removeVat(fee, rate);
    if (fee > 0) lines.push({ description: 'משלוח', quantity: 1, unitPrice: sh(shipNet), lineTotal: sh(shipNet) });
    subtotalNet = sum + shipNet;
    vat = vatProducts + (fee - shipNet);
    total = subtotalNet + vat;
  } else {
    if (fee > 0) lines.push({ description: 'משלוח', quantity: 1, unitPrice: sh(fee), lineTotal: sh(fee) });
    total = sum + fee;
    subtotalNet = PR.removeVat(total, rate);
    vat = total - subtotalNet;
  }
  // הגנה: החשבונית חייבת להיות בדיוק הסכום של ההזמנה (מה שהלקוח ראה ומה שחויב)
  if (ag(pricing.total) !== total) throw fail(`הסכום שחושב לחשבונית (${sh(total)}) שונה מסכום ההזמנה (${pricing.total})`, 'pricing-mismatch');
  return { lines, subtotalNet: sh(subtotalNet), vat: sh(vat), total: sh(total), pricesIncludeVat: !wholesale };
}

function buyerOf(order, cust) {
  const c = cust && cust.exists ? cust.data() : {};
  const contact = order.contact || {};
  const wholesale = order.customerType === 'customer_wholesale' || c.type === 'customer_wholesale';
  const a = order.address;
  return {
    name: (wholesale ? c.companyName || c.name : contact.name || c.name) || contact.name || '',
    businessId: wholesale ? c.companyId || null : null,
    address: a && (a.street || a.city) ? [a.street, a.city].filter(Boolean).join(', ') : null,
    email: contact.email || c.email || null,
  };
}

// =====================================================================================
// issueInvoice(orderId, docType, opts?) – הממשק שמחייב את 2.2 ו-2.4.
//   orderId: מזהה ההזמנה. docType: 'tax_invoice_receipt' | 'tax_invoice' | 'credit_invoice' | 'receipt'.
//   opts: { actorUid?: מי הפעיל (נרשם ב-issuedBy), at?: ISO (ברירת מחדל – עכשיו), bucket?: bucket של Storage (ברירת מחדל – כמו siteBucket), db? }
//   → Promise<{ invoiceId, number, docType, total /* שקלים; בזיכוי – שלילי */, created /* false = כבר הייתה */, pdfPath, pdfError? }>
// מתי קוראים:
//   tax_invoice_receipt – אחרי חיוב מוצלח ("יש הכול" / "חייב", 2.2). אם order_pricing.chargedAmount מולא – חייב להיות שווה לסכום.
//   tax_invoice         – במסירה בשוטף (2.4). dueDate = תאריך החשבונית + order.deferredDays (ה10).
//   credit_invoice      – אחרי זיכוי מלא (2.2, ה6). מראה הפוכה של החשבונית המקורית, relatedInvoiceId. תנאי: בכרטיס –
//                         order_pricing.refundedAmount = סכום החשבונית; בשוטף – ההזמנה בוטלה. אחרת 'no-refund' / 'refund-partial' / 'not-cancelled'.
//   receipt             – אחרי "התקבל תשלום" בשוטף (order.paymentStatus = 'paid'), relatedInvoiceId = חשבונית המס.
// קריאה חוזרת לאותה הזמנה ולאותו סוג – מחזירה את החשבונית הקיימת (created: false), בלי מספר חדש.
// נכשל עם HttpsError ('invalid-argument' / 'not-found' / 'failed-precondition'), ואז לא נכתב כלום.
// הקובץ (PDF) נוצר אחרי שהחשבונית נשמרה. אם יצירת הקובץ נכשלה – החשבונית קיימת, pdfError מוחזר,
// ו-resendInvoice יוצר את הקובץ שוב.
// =====================================================================================
async function issueInvoice(orderId, docType, opts) {
  const o = opts || {};
  if (typeof orderId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(orderId)) throw U.bad('מזהה הזמנה לא תקין', 'bad-id');
  if (!DOC_TYPES.includes(docType)) throw U.bad(`סוג מסמך: אחד מ-${DOC_TYPES.join(' / ')}`, 'bad-doc-type');
  const db = o.db || getFirestore();
  const at = o.at || iso(clock.now());
  const orderRef = db.doc('orders/' + orderId);

  const res = await inQueue(docType, () => withRetry(() => db.runTransaction(async (tx) => {
    const os = await tx.get(orderRef);
    if (!os.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-order' });
    const order = os.data();
    const ids = Array.isArray(order.invoiceIds) ? order.invoiceIds : [];
    const existing = ids.find((x) => { const p = parseId(x); return p && p.docType === docType; });
    if (existing) {
      const ex = await tx.get(db.doc('invoices/' + existing));
      return { invoiceId: existing, number: parseId(existing).number, docType, total: ex.exists ? ex.get('total') : null, created: false, pdfPath: ex.exists ? ex.get('pdfPath') : null };
    }
    const [pricingSnap, itemsSnap, privSnap, pubSnap, custSnap] = await Promise.all([
      tx.get(db.doc(`orders/${orderId}/order_pricing/main`)),
      tx.get(db.collection(`orders/${orderId}/order_items`)),
      tx.get(db.doc('settings/private')),
      tx.get(db.doc('settings/public')),
      order.customerUid ? tx.get(db.doc('customers/' + order.customerUid)) : Promise.resolve(null),
    ]);
    const priv = privSnap.exists ? privSnap.data() : {};
    const pub = pubSnap.exists ? pubSnap.data() : {};
    let body; let relatedInvoiceId = null; let extra = {};

    if (docType === 'tax_invoice_receipt' || docType === 'tax_invoice') {
      const deferred = order.paymentTerms === 'deferred';
      if (docType === 'tax_invoice_receipt' && deferred) throw fail('בשוטף מפיקים חשבונית מס (tax_invoice), ולא חשבונית מס/קבלה', 'wrong-doc-type');
      if (docType === 'tax_invoice' && !deferred) throw fail('חשבונית מס בלבד – רק לסיטונאי בשוטף', 'wrong-doc-type');
      if (order.status === 'pending_payment' || order.status === 'cancelled') throw fail('אי אפשר להפיק חשבונית להזמנה במצב הזה', 'bad-status');
      if (!pricingSnap.exists) throw fail('אין מחירים להזמנה', 'no-pricing');
      const rate = validVatRate(priv.invoices ? priv.invoices.vatRate : null);
      if (rate === null) throw fail('חסר אחוז מע"מ בהגדרות (invoices.vatRate)', 'no-vat');
      const pricing = pricingSnap.data();
      body = Object.assign(invoiceBody(order, pricing, itemsSnap.docs, rate), { vatPercent: rate });
      // === שלב 5.3 – התחלה === תשלום מיתרת זיכוי (ב15): הסכום והמע"מ לא משתנים; החלק ששולם מהזיכוי נרשם ב-creditPayment,
      // והבדיקה היא שהחיוב בכרטיס + הזיכוי = סכום החשבונית. בלי זיכוי – בדיוק כמו קודם. אופן הרישום – (לא מאומת – לרואה חשבון).
      const credit53 = docType === 'tax_invoice_receipt' ? (ag(pricing.creditUsed) || 0) : 0;
      if (credit53 > 0) body.creditPayment = sh(credit53);
      if (docType === 'tax_invoice_receipt' && typeof pricing.chargedAmount === 'number' && ag(pricing.chargedAmount) + credit53 !== ag(body.total)) {
        throw fail(`הסכום שחויב (${pricing.chargedAmount}) שונה מסכום החשבונית (${body.total})`, 'charged-mismatch');
      }
      // === שלב 5.3 – סוף ===
      if (docType === 'tax_invoice') {
        if (!Number.isInteger(order.deferredDays) || order.deferredDays < 0) throw fail('חסרים ימי שוטף בהזמנה', 'no-deferred-days');
        extra = { dueDate: addDays(ilDay(Date.parse(at)), order.deferredDays), paymentStatus: 'open' };
      }
    } else {
      // זיכוי / קבלה: מתבססים על חשבונית קיימת של אותה הזמנה
      const want = docType === 'credit_invoice' ? ['tax_invoice_receipt', 'tax_invoice'] : ['tax_invoice'];
      const origId = want.map((t) => ids.find((x) => { const p = parseId(x); return p && p.docType === t; })).find(Boolean);
      if (!origId) throw fail(docType === 'credit_invoice' ? 'אין חשבונית להזמנה, ולכן אין מה לזכות' : 'אין חשבונית מס בשוטף להזמנה', 'no-original');
      if (docType === 'receipt' && order.paymentStatus !== 'paid') throw fail('קבלה מופקת רק אחרי "התקבל תשלום"', 'not-paid');
      const os2 = await tx.get(db.doc('invoices/' + origId));
      if (!os2.exists) throw fail('החשבונית המקורית לא נמצאה', 'no-original');
      const orig = os2.data();
      relatedInvoiceId = origId;
      if (docType === 'credit_invoice') {
        // זיכוי רק כשיש בפועל ביטול או החזר (כמו ב-2.2, orderMoney.refundOrder / cancelOrder):
        //   חשבונית מס/קבלה (כרטיס) ← order_pricing.refundedAmount (2.2 כותב אחרי זיכוי בספק) שווה לסכום החשבונית.
        //     אין החזר ← 'no-refund'. החזר חלקי ← 'refund-partial' (ה6: רק זיכוי מלא, ולכן לא מפיקים מראה מלאה).
        //   חשבונית מס (שוטף, בלי סליקה) ← רק כשההזמנה בוטלה (status = 'cancelled'), אחרת 'not-cancelled'.
        if (orig.docType === 'tax_invoice_receipt') {
          const refunded = pricingSnap.exists ? ag(pricingSnap.get('refundedAmount')) : null;
          // === שלב 5.3 – התחלה === חשבונית ששולמה בחלקה (או כולה) מיתרת זיכוי: ההחזר בכרטיס + מה שחזר ליתרה = סכום החשבונית
          const credit53 = ag(orig.creditPayment) || 0;
          const back53 = credit53 > 0 && pricingSnap.exists && pricingSnap.get('creditReturnedAt') ? (ag(pricingSnap.get('creditReturned')) || 0) : 0;
          if (credit53 > 0) {
            if (!back53 && !refunded) throw fail('אין החזר בהזמנה – חשבונית זיכוי מופקת רק אחרי ביטול או זיכוי (cancelOrder / refundOrder)', 'no-refund');
            if ((refunded || 0) + back53 !== ag(orig.total)) throw fail(`ההחזר (${sh(refunded || 0)} בכרטיס + ${sh(back53)} ליתרת הזיכוי) שונה מסכום החשבונית (${orig.total}). זיכוי חלקי עוד לא נתמך (ה6)`, 'refund-partial');
          } else {
          // === שלב 5.3 – סוף ===
          if (!refunded) throw fail('אין החזר כספי בהזמנה – חשבונית זיכוי מופקת רק אחרי ביטול או זיכוי (cancelOrder / refundOrder)', 'no-refund');
          if (refunded !== ag(orig.total)) throw fail(`ההחזר (${sh(refunded)}) שונה מסכום החשבונית (${orig.total}). זיכוי חלקי עוד לא נתמך (ה6)`, 'refund-partial');
          } // שלב 5.3
        } else if (order.status !== 'cancelled') {
          throw fail('חשבונית זיכוי לשוטף – רק אחרי ביטול ההזמנה', 'not-cancelled');
        }
        // ה6: זיכוי מלא בלבד – מראה הפוכה של החשבונית המקורית (אותן שורות ואותו עיגול, בסימן שלילי)
        const neg = (v) => (v === null || v === undefined ? v : (v === 0 ? 0 : -v));
        body = {
          lines: (orig.lines || []).map((l) => Object.assign({}, l, { lineTotal: neg(l.lineTotal) })),
          subtotalNet: neg(orig.subtotalNet), vat: neg(orig.vat), total: neg(orig.total), pricesIncludeVat: orig.pricesIncludeVat, vatPercent: orig.vatPercent,
        };
        if (typeof orig.creditPayment === 'number' && orig.creditPayment > 0) body.creditPayment = neg(orig.creditPayment); // שלב 5.3: אותה שורה, בסימן הפוך
      } else {
        body = {
          lines: [{ description: `תשלום עבור ${PDF.LABELS[orig.docType]} מס' ${orig.number}`, quantity: null, unitPrice: null, lineTotal: orig.total }],
          subtotalNet: orig.total, vat: 0, total: orig.total, pricesIncludeVat: true, vatPercent: orig.vatPercent,
        };
      }
    }

    // המספר: מהמונה, בתוך הטרנזקציה
    const cRef = db.doc('invoice_counters/' + docType);
    const cs = await tx.get(cRef);
    const n = cs.exists && Number.isInteger(cs.get('next')) ? cs.get('next') : startNumberOf(priv, docType);
    const invoiceId = idOf(docType, n);
    const invRef = db.doc('invoices/' + invoiceId);
    if ((await tx.get(invRef)).exists) throw new HttpsError('internal', 'המספר כבר בשימוש – המונה לא תקין', { reason: 'counter-conflict' });
    const year = ilDay(Date.parse(at)).slice(0, 4);
    const cust = order.customerUid ? custSnap : null;
    const inv = Object.assign({
      number: n, docType, buyerUid: order.customerUid || null, orderId, orderNumber: order.orderNumber || null, issuedAt: at,
      lines: body.lines, subtotalNet: body.subtotalNet, vat: body.vat, total: body.total, vatPercent: body.vatPercent, pricesIncludeVat: body.pricesIncludeVat,
      ...(typeof body.creditPayment === 'number' ? { creditPayment: body.creditPayment } : {}), // שלב 5.3 – רק כשיש
      buyer: buyerOf(order, cust), seller: sellerOf(priv), allocationNumber: null, locked: true,
      pdfPath: pdfPathOf(year, invoiceId), pdfHistory: [], relatedInvoiceId, issuedBy: o.actorUid || 'system', isDemo: isDemoDoc(priv, pub),
    }, extra);
    tx.set(cRef, { next: n + 1, updatedAt: at });
    tx.set(invRef, inv);
    tx.update(orderRef, { invoiceIds: ids.concat([invoiceId]) });
    return { invoiceId, number: n, docType, total: inv.total, created: true, pdfPath: inv.pdfPath };
  }, { maxAttempts: MAX_ATTEMPTS })));

  if (res.created) {
    try { await storeInvoicePdf(db, o.bucket || defaultBucket(), res.invoiceId, 'issued'); } catch (e) { res.pdfError = String(e && e.message ? e.message : e).slice(0, 200); }
  }
  return res;
}

// =====================================================================================
// יצירת קובץ ה-PDF ושמירתו ב-pdfPath. גרסה קודמת (אם יש) נשמרת בצד: {id}.v{N}.pdf. pdfHistory מתעדכן.
// reason: 'issued' | 'allocation' | 'missing'
// =====================================================================================
async function storeInvoicePdf(db, bucket, invoiceId, reason) {
  const ref = db.doc('invoices/' + invoiceId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('no-invoice');
  const inv = snap.data();
  const buf = await PDF.renderInvoicePdf(Object.assign({}, inv, { related: parseId(inv.relatedInvoiceId) }));
  const hist = Array.isArray(inv.pdfHistory) ? inv.pdfHistory : [];
  let archived = null;
  if (hist.length) {
    const cur = bucket.file(inv.pdfPath);
    const [exists] = await cur.exists();
    if (exists) { archived = inv.pdfPath.replace(/\.pdf$/, `.v${hist.length}.pdf`); await cur.copy(bucket.file(archived)); }
  }
  await bucket.file(inv.pdfPath).save(buf, { resumable: false, contentType: 'application/pdf', metadata: { contentType: 'application/pdf', metadata: { invoiceId, version: String(hist.length + 1) } } });
  const entry = { version: hist.length + 1, at: iso(clock.now()), reason, bytes: buf.length, sha256: crypto.createHash('sha256').update(buf).digest('hex') };
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const h = Array.isArray(s.get('pdfHistory')) ? s.get('pdfHistory').slice() : [];
    if (h.length !== hist.length) return; // מישהו אחר יצר גרסה באותו רגע – לא דורסים את הרישום שלו
    if (archived && h.length) h[h.length - 1] = Object.assign({}, h[h.length - 1], { path: archived });
    h.push(Object.assign({ path: inv.pdfPath }, entry));
    tx.update(ref, { pdfHistory: h });
  });
  return { bytes: buf.length, version: entry.version, buffer: buf };
}

// מוודא שיש קובץ: אם אין גרסה, או שהקובץ חסר ב-Storage – יוצר
async function ensurePdf(db, bucket, invoiceId) {
  const s = await db.doc('invoices/' + invoiceId).get();
  const hist = s.get('pdfHistory') || [];
  if (hist.length) {
    const [exists] = await bucket.file(s.get('pdfPath')).exists();
    if (exists) return { created: false };
  }
  await storeInvoicePdf(db, bucket, invoiceId, hist.length ? 'missing' : 'issued');
  return { created: true };
}

function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw U.bad(`שדה לא מוכר: ${String(k).slice(0, 40)}`, 'unknown-field');
}
function invoiceIdOf(v) {
  if (!parseId(v)) throw U.bad('מזהה חשבונית לא תקין', 'bad-id');
  return v;
}

// =====================================================================================
// issueInvoice (הפונקציה לאפליקציה) – הפקה ידנית, מנהל בלבד. קלט: { orderId, docType }. פלט: כמו issueInvoice.
// =====================================================================================
async function issueInvoiceCall(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['orderId', 'docType']);
  const r = await issueInvoice(input.orderId, input.docType, { actorUid: who.uid, bucket });
  if (r.created) {
    await getFirestore().collection('audit_log').add({ actorUid: who.uid, action: 'invoice_issue_manual', target: 'invoices/' + r.invoiceId, before: null, after: { orderId: input.orderId, docType: r.docType, number: r.number }, at: iso(clock.now()) });
    // === שלב 2.4 – התחלה === חשבונית מס ידנית בשוטף: מועד, תזכורות, "שולם" + קבלה אם כבר שולם, וחסימה (lib/deferred.js)
    // החשבונית כבר נשמרה – תקלה כאן (למשל עומס על כרטיס הלקוח) לא מכשילה את ההפקה. overdueCheck היומי מיישר בכל מקרה.
    if (r.docType === 'tax_invoice') await require('./deferred').afterTaxInvoice(getFirestore(), input.orderId, r.invoiceId, who, iso(clock.now())).catch((e) => console.error('afterTaxInvoice', e && e.message));
    // === שלב 2.4 – סוף ===
  }
  return r;
}

// =====================================================================================
// setAllocationNumber – מנהל בלבד. קלט: { invoiceId, allocationNumber /* ספרות בלבד, עד 20 */ }.
// פעם אחת בלבד: אם כבר יש מספר – נדחה (גם אם זה אותו מספר). אחרי ההזנה נוצרת גרסה חדשה של ה-PDF.
// פורמט מספר ההקצאה של רשות המסים לא נבדק (לא מאומת) – כאן רק ספרות.
// פלט: { invoiceId, allocationNumber, pdfVersion }
// =====================================================================================
async function setAllocationNumber(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['invoiceId', 'allocationNumber']);
  const invoiceId = invoiceIdOf(input.invoiceId);
  const num = typeof input.allocationNumber === 'string' ? input.allocationNumber.trim() : '';
  if (!/^\d{1,20}$/.test(num)) throw U.bad('מספר הקצאה: ספרות בלבד (עד 20)', 'bad-allocation');
  const db = getFirestore();
  const ref = db.doc('invoices/' + invoiceId);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'החשבונית לא נמצאה', { reason: 'no-invoice' });
    if (s.get('docType') === 'receipt') throw fail('לקבלה אין מספר הקצאה', 'no-allocation-for-receipt');
    if (s.get('allocationNumber') != null) throw fail('מספר הקצאה כבר הוזן לחשבונית הזו, ואי אפשר לשנות אותו', 'allocation-already-set');
    const at = iso(clock.now());
    tx.update(ref, { allocationNumber: num });
    tx.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'invoice_allocation', target: 'invoices/' + invoiceId, before: { allocationNumber: null }, after: { allocationNumber: num }, at });
  });
  let pdfVersion = null;
  try { pdfVersion = (await storeInvoicePdf(db, bucket || defaultBucket(), invoiceId, 'allocation')).version; } catch (e) { pdfVersion = null; }
  return { invoiceId, allocationNumber: num, pdfVersion };
}

// =====================================================================================
// resendInvoice – מנהל בלבד. קלט: { invoiceId }. מוודא שהקובץ קיים (ויוצר אם חסר), ומכניס לתור מייל חיוני
// (notifications: channel 'email', kind 'invoice_resend', state 'queued'). השליחה עצמה – processMailQueue (שלב 2.5).
// פלט: { invoiceId, queued: true, notificationId, pdfCreated }
// =====================================================================================
async function resendInvoice(request, bucket) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['invoiceId']);
  const invoiceId = invoiceIdOf(input.invoiceId);
  const db = getFirestore();
  const s = await db.doc('invoices/' + invoiceId).get();
  if (!s.exists) throw new HttpsError('not-found', 'החשבונית לא נמצאה', { reason: 'no-invoice' });
  const to = s.get('buyer.email');
  if (!to) throw fail('אין כתובת מייל ללקוח בחשבונית', 'no-email');
  const p = await ensurePdf(db, bucket || defaultBucket(), invoiceId);
  const at = iso(clock.now());
  const ref = db.collection('notifications').doc();
  const b = db.batch();
  b.set(ref, Object.assign({
    channel: 'email', kind: 'invoice_resend', essential: true, to, customerUid: s.get('buyerUid') || null, orderId: s.get('orderId') || null,
    invoiceId, state: 'queued', sendAfter: at, attempts: 0, createdAt: at,
  }, s.get('isDemo') ? { isDemo: true } : {}));
  b.set(db.collection('audit_log').doc(), { actorUid: who.uid, action: 'invoice_resend', target: 'invoices/' + invoiceId, before: null, after: { notificationId: ref.id }, at });
  await b.commit();
  return { invoiceId, queued: true, notificationId: ref.id, pdfCreated: p.created };
}

// =====================================================================================
// exportInvoices – מנהל בלבד. קלט: { month: 'YYYY-MM', format: 'csv' | 'pdf' }.
// החודש לפי שעון ישראל (issuedAt). CSV: UTF-8 עם BOM (נפתח באקסל בעברית), שורת כותרות בעברית ושורה לכל חשבונית.
// PDF: קובץ אחד, כל חשבונית מתחילה בעמוד חדש. הקובץ חוזר בתשובה (base64), ולא נשמר בשום מקום.
// פלט: { month, format, count, filename, csv? , pdfBase64? }
// =====================================================================================
const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const EXPORT_MAX = 2000; // הגבלה לחודש – גודל התשובה (הנחה)
// חצות בשעון ישראל של יום מסוים ← זמן UTC (ישראל: UTC+2 בחורף, UTC+3 בקיץ)
const IL_HOUR = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', hourCycle: 'h23' });
function ilMidnight(y, m, d) {
  const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  for (const off of [2, 3]) {
    const t = Date.UTC(y, m - 1, d) - off * 3600 * 1000;
    if (ilDay(t) === date && IL_HOUR.format(new Date(t)) === '00') return t;
  }
  throw new Error('ilMidnight');
}
function monthRange(month) {
  const m = MONTH_RE.exec(month || '');
  if (!m) throw U.bad('חודש בצורה YYYY-MM', 'bad-month');
  const y = Number(m[1]); const mo = Number(m[2]);
  const start = ilMidnight(y, mo, 1);
  const end = mo === 12 ? ilMidnight(y + 1, 1, 1) : ilMidnight(y, mo + 1, 1);
  return [iso(start), iso(end)];
}
async function invoicesOfMonth(db, month) {
  const [a, b] = monthRange(month);
  const snap = await db.collection('invoices').where('issuedAt', '>=', a).where('issuedAt', '<', b).limit(EXPORT_MAX + 1).get();
  if (snap.size > EXPORT_MAX) throw fail(`יותר מ-${EXPORT_MAX} חשבוניות בחודש – צריך לפצל את הייצוא`, 'too-many');
  return snap.docs.map((d) => Object.assign({ id: d.id }, d.data()))
    .sort((x, y) => DOC_TYPES.indexOf(x.docType) - DOC_TYPES.indexOf(y.docType) || x.number - y.number);
}

const CSV_HEADERS = ['סוג מסמך', 'מספר', 'תאריך', 'מספר הזמנה', 'לקוח', 'ח"פ / עוסק מורשה', 'סכום לפני מע"מ', 'מע"מ', 'סה"כ', 'אחוז מע"מ', 'מספר הקצאה', 'חסר מספר הקצאה', 'מסמך מקור', 'לתשלום עד', 'מסמך בדיקה'];
// תא טקסט: מרכאות כפולות, ונטרול נוסחה (תא שמתחיל ב- = + - @ נפתח באקסל כנוסחה)
function csvText(v) {
  let t = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = "'" + t;
  return '"' + t.replace(/"/g, '""') + '"';
}
const csvNum = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : '');
function toCsv(list, threshold) {
  const rows = [CSV_HEADERS.map(csvText).join(',')];
  for (const i of list) {
    const rel = parseId(i.relatedInvoiceId);
    const needsAlloc = threshold != null && i.docType !== 'receipt' && Math.abs(ag(i.subtotalNet)) > ag(threshold) && !i.allocationNumber;
    rows.push([
      csvText(PDF.LABELS[i.docType]), String(i.number), csvText(PDF.dmy(ilDay(Date.parse(i.issuedAt)))), csvText(i.orderNumber),
      csvText(i.buyer && i.buyer.name), csvText(i.buyer && i.buyer.businessId), csvNum(i.subtotalNet), csvNum(i.vat), csvNum(i.total),
      csvNum(i.vatPercent), csvText(i.allocationNumber), csvText(needsAlloc ? 'כן' : ''), csvText(rel ? `${PDF.LABELS[rel.docType]} ${rel.number}` : ''),
      csvText(i.dueDate ? PDF.dmy(i.dueDate) : ''), csvText(i.isDemo ? 'כן' : ''),
    ].join(','));
  }
  return '﻿' + rows.join('\r\n') + '\r\n';
}

async function exportInvoices(request) {
  const who = await requireManager(request);
  const input = U.safeInput(request);
  onlyKeys(input, ['month', 'format']);
  if (!['csv', 'pdf'].includes(input.format)) throw U.bad('format: csv או pdf', 'bad-format');
  const db = getFirestore();
  const list = await invoicesOfMonth(db, input.month);
  const priv = await db.doc('settings/private').get();
  const thr = priv.exists ? priv.get('invoices.allocationThreshold') : null;
  const out = { month: input.month, format: input.format, count: list.length, filename: `invoices-${input.month}.${input.format}` };
  if (input.format === 'csv') out.csv = toCsv(list, typeof thr === 'number' ? thr : null);
  else out.pdfBase64 = (await PDF.renderMany(list.map((i) => Object.assign({}, i, { related: parseId(i.relatedInvoiceId) })), { title: `חשבוניות ${input.month}` })).toString('base64');
  await db.collection('audit_log').add({ actorUid: who.uid, action: 'invoice_export', target: 'invoices', before: null, after: { month: input.month, format: input.format, count: list.length }, at: iso(clock.now()) });
  return out;
}

module.exports = {
  issueInvoice, issueInvoiceCall, setAllocationNumber, resendInvoice, exportInvoices,
  storeInvoicePdf, ensurePdf, invoicesOfMonth, toCsv, monthRange, parseId, invoiceBody,
  DOC_TYPES, CSV_HEADERS, SELLER_PLACEHOLDER, clock,
};
