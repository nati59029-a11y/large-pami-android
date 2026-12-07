'use strict';
// שלב 2.3: חשבוניות (01-תוכנית-שלב-2.md, שלב 2.3). functions/lib/invoices.js, functions/lib/invoicePdf.js.
// כל בדיקה של "נחסם" מוודאת קודם שהנתון קיים, ושתפקיד מורשה כן מצליח (תנאי קיום).
// דרוש: pdftotext (poppler-utils) לחילוץ הטקסט מה-PDF. בלעדיו הבדיקה של הטקסט נכשלת (לא מדלגים).

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${name}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  const reason = json && json.error && json.error.details ? json.error.details.reason : undefined;
  return { status, reason, result: json && json.result, message: json && json.error && json.error.message };
}

// הפעלה בתהליך הבדיקות (firebase-admin מול האמולטור), כמו ב-88-order-flow.js
const BUCKET = 'demo-largpeami'; // אותו bucket שהפונקציות משתמשות בו באמולטור (functions/.env.demo-largpeami), וכמו 80-catalog-functions.js
function inProcess() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  require('../functions/index.js');
  const A = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  if (!A.getApps().length) A.initializeApp();
  const S = require(require.resolve('firebase-admin/storage', { paths: [path.join(H.ROOT, 'functions')] }));
  return {
    INV: require('../functions/lib/invoices'),
    db: require(require.resolve('firebase-admin/firestore', { paths: [path.join(H.ROOT, 'functions')] })).getFirestore(),
    bucket: S.getStorage().bucket(BUCKET),
  };
}
const PDFL = require('../functions/lib/invoicePdf');

// ---- חשבון עצמאי (לא מהקוד שנבדק): אגורות שלמות, Math.round ----
const ag = (v) => Math.round(v * 100);
const RATE = 18;
const addVat = (a) => Math.round((a * (100 + RATE)) / 100);
const removeVat = (a) => Math.round((a * 100) / (100 + RATE));

const IL = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' });
const ilDay = (isoTs) => IL.format(new Date(isoTs));
const dmy = (d) => d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4);

const CUSTOMERS = {
  c_priv: { type: 'customer_private', name: 'ישראלה דמו-בדיקה', email: 'c_priv@example.invalid', createdVia: 'checkout' },
  c_priv2: { type: 'customer_private', name: 'יעקב דמו-שני', email: 'c_priv2@example.invalid', createdVia: 'checkout' },
  c_whl: { type: 'customer_wholesale', name: 'איש קשר דמו', companyName: 'אולמות הדמו בע"מ', companyId: '512345678', email: 'c_whl@example.invalid', createdVia: 'manager' },
};

async function seed(env, privExtra) {
  await H.seed(env);
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    for (const [uid, d] of Object.entries(CUSTOMERS)) b.set(db.doc('customers/' + uid), Object.assign({ phone: '050-0000000', active: true }, d));
    b.set(db.doc('settings/public'), { siteMode: 'demo' });
    b.set(db.doc('settings/private'), { invoices: Object.assign({ vatRate: RATE, allocationThreshold: 5000 }, privExtra || {}) });
    await b.commit();
  });
}

// הזמנה ישירות במסד. o: { id, buyer: 'c_priv' | 'c_whl' | ..., lines: [[name, color, packs, unit]], fee, status, deferred, paid }
// הסכומים של ההזמנה מחושבים כאן בדיוק כמו בקופה (checkout.finishQuote): סיטונאי – addVat(סכום השורות) + משלוח; פרטי – סכום השורות + משלוח.
function orderTotals(o) {
  const wholesale = CUSTOMERS[o.buyer].type === 'customer_wholesale';
  const sum = o.lines.reduce((s, l) => s + ag(l[3]) * l[2], 0);
  const fee = ag(o.fee || 0);
  return { wholesale, sum, fee, subtotal: wholesale ? addVat(sum) : sum, total: (wholesale ? addVat(sum) : sum) + fee };
}
async function mkOrders(env, list) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    for (let k = 0; k < list.length; k += 100) {
      const b = db.batch();
      for (const o of list.slice(k, k + 100)) {
        const t = orderTotals(o);
        const cust = CUSTOMERS[o.buyer];
        b.set(db.doc('orders/' + o.id), {
          orderNumber: 'T-' + o.id, customerUid: o.buyer, customerType: cust.type,
          contact: { name: cust.name, phone: '050-0000000', email: cust.email }, status: o.status || 'stock_check', hold: null,
          fulfillment: o.fee ? 'delivery' : 'pickup', address: o.fee ? { street: 'רחוב הבדיקה 17', city: 'בית שמש', notes: null } : null,
          paymentTerms: o.deferred ? 'deferred' : 'card', source: 'site', createdAt: '2026-10-30T08:00:00.000Z', cancelReason: null, isDemo: true,
          ...(o.deferred ? { paymentStatus: o.paid ? 'paid' : 'open', deferredDays: 30 } : {}),
        });
        o.lines.forEach((l, i) => b.set(db.doc(`orders/${o.id}/order_items/i${i + 1}`), { productId: 'p' + i, variantId: 'v1', nameSnapshot: l[0], colorSnapshot: l[1], packs: l[2], stockStatus: 'ok', isDemo: true }));
        b.set(db.doc(`orders/${o.id}/order_pricing/main`), {
          vatPercent: RATE, pricesIncludeVat: !t.wholesale,
          items: o.lines.map((l, i) => ({ itemId: 'i' + (i + 1), productId: 'p' + i, variantId: 'v1', packs: l[2], unitPrice: l[3], lineTotal: (ag(l[3]) * l[2]) / 100 })),
          subtotalExVat: t.wholesale ? t.sum / 100 : removeVat(t.sum) / 100, subtotal: t.subtotal / 100, shippingFee: (o.fee || 0), shippingFeeSetBy: 'auto',
          total: t.total / 100, installments: 1, authorizedAmount: null, chargedAmount: o.charged == null ? null : o.charged, isDemo: true,
        });
      }
      await b.commit();
    }
  });
}
// מה ש-2.2 כותב אחרי זיכוי מלא (orderMoney.refundOrder): order_pricing.refundedAmount = מה שהוחזר, וההזמנה בוטלה
async function markRefunded(env, ids, amount) {
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    for (const id of ids) {
      const p = await db.doc(`orders/${id}/order_pricing/main`).get();
      b.update(db.doc(`orders/${id}/order_pricing/main`), { refundedAmount: amount == null ? p.get('total') : amount, refundedAt: '2026-10-30T09:00:00.000Z' });
      b.update(db.doc('orders/' + id), { status: 'cancelled', cancelReason: 'customer_request' });
    }
    await b.commit();
  });
}
async function adminDb(env, fn) { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; }
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });

// חילוץ טקסט מ-PDF (pdftotext -layout: שורה לכל קו בעמוד). pdftotext מסדר עברית בעצמו ומוסיף סימני כיוון, וסימני פיסוק
// ליד מספרים זזים לפעמים לצד השני. לכן הבדיקה: כל ה"מילים" של הביטוי (רצף אותיות עבריות, מספר, מילה לטינית או ₪)
// נמצאות **באותה שורה** של הטקסט שחולץ.
const MARKS = /[‎‏‪-‮]/g;
function pdfText(buf) {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'inv-')), 'x.pdf');
  fs.writeFileSync(f, buf);
  return execFileSync('pdftotext', ['-layout', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8' }).replace(MARKS, '');
}
const words = (s) => s.match(/[\u0590-\u05FF"]+|-?[0-9][0-9.,/]*%?|[A-Za-z][A-Za-z0-9-]*|₪/g) || [];
function lineHas(text, phrase) {
  const need = words(phrase);
  return text.split('\n').some((ln) => { const have = new Set(words(ln)); return need.every((w) => have.has(w)); });
}

// =====================================================================================
describe('שלב 2.3 – כיווניות (בדיקה טהורה, בלי מסד)', () => {
  it('עברית ← קטע אחד; מספרים, תאריך וסכום נשארים משמאל לימין; סוגריים מתהפכים בעברית', () => {
    assert.deepEqual(PDFL.visualRuns('הזמנה: T-17'), [{ text: 'T-17', rtl: false }, { text: 'הזמנה: ', rtl: true }]);
    assert.deepEqual(PDFL.visualRuns('תאריך: 30/10/2026'), [{ text: '30/10/2026', rtl: false }, { text: 'תאריך: ', rtl: true }]);
    assert.deepEqual(PDFL.visualRuns('1,234.50 ₪'), [{ text: '₪ ', rtl: true }, { text: '1,234.50', rtl: false }]);
    assert.deepEqual(PDFL.visualRuns('-12.30 ₪'), [{ text: '₪ ', rtl: true }, { text: '-12.30', rtl: false }]);
    assert.deepEqual(PDFL.visualRuns('מע"מ (18%)'), [{ text: '(', rtl: true }, { text: '18%', rtl: false }, { text: 'מע"מ )', rtl: true }]);
    assert.equal(PDFL.money(-123456), '-1,234.56 ₪');
  });
});

// =====================================================================================
describe('שלב 2.3 – 50 הפקות במקביל לכל סוג: מספרים 1..50, בלי כפילות ובלי חור', () => {
  let env; let P;
  before(async () => { env = await H.getEnv(); await seed(env); P = inProcess(); });

  it('4 סוגים × 50 הפקות במקביל (חלק דרך הפונקציה באמולטור, ועוד 10 קריאות כפולות) ← 1..50 לכל סוג', { timeout: 600000 }, async () => {
    const card = Array.from({ length: 50 }, (_, i) => ({ id: `pc${i}`, buyer: i % 2 ? 'c_priv' : 'c_priv2', lines: [['צלחת דמו', 'זהב', 1 + (i % 3), 19.9]], fee: 0 }));
    const def = Array.from({ length: 50 }, (_, i) => ({ id: `pd${i}`, buyer: 'c_whl', lines: [['כוס דמו', 'לבן', 10 + i, 3.37]], fee: 0, deferred: true, paid: true, status: 'delivered' }));
    await mkOrders(env, [...card, ...def]);
    // חלק מההפקות בתוך תהליך הבדיקה (firebase-admin), וחלק דרך הפונקציה issueInvoice באמולטור (תהליך אחר) –
    // כך שתי "מכונות" מתחרות על אותו מונה באותו זמן, והטרנזקציה היא מה שמונע כפילות.
    // אמולטור הפונקציות מפעיל תהליך חדש לכל בקשה במקביל, ולכן הקריאות דרכו עוברות "צינור" של 3 בכל רגע (אחרת הוא לא מספיק
    // לעלות). הן עדיין רצות בזמן שההפקות בתוך תהליך הבדיקה רצות – זו התחרות שנבדקת.
    let busy = 0; const waiting = [];
    const slot = () => (busy < 3 ? (busy++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
    const release = () => { const n = waiting.shift(); if (n) n(); else busy--; };
    let fnCalls = 0;
    const viaFn = async (orderId, docType) => {
      await slot();
      try {
        fnCalls++;
        const r = await call('issueInvoice', 'u_mgr', { orderId, docType });
        if (r.status !== 'OK') throw new Error(`${orderId}/${docType}: ${r.status} ${r.message}`);
        return r.result;
      } finally { release(); }
    };
    assert.equal((await call('issueInvoice', 'u_mgr', { orderId: 'pc0', docType: 'bogus' })).reason, 'bad-doc-type', 'חימום: הפונקציה עלתה');
    const issue = (o, t, i) => (i % 5 === 4 ? viaFn(o.id, t) : P.INV.issueInvoice(o.id, t, { bucket: P.bucket }));
    // סבב 1: חשבונית מס/קבלה וחשבונית מס – 100 במקביל (20 מהן דרך הפונקציה), ועוד 10 קריאות כפולות לאותן הזמנות
    const r1 = await Promise.all([
      ...card.map((o, i) => issue(o, 'tax_invoice_receipt', i)),
      ...def.map((o, i) => issue(o, 'tax_invoice', i)),
      ...card.slice(0, 5).map((o) => viaFn(o.id, 'tax_invoice_receipt')),
      ...def.slice(0, 5).map((o) => P.INV.issueInvoice(o.id, 'tax_invoice', { bucket: P.bucket })),
    ]);
    assert.equal(r1.filter((r) => r.created).length, 100, 'בדיוק 100 נוצרו; הקריאות הכפולות החזירו את הקיימת');
    // סבב 2: זיכוי וקבלה – 100 במקביל (20 דרך הפונקציה). לפני הזיכוי – החזר מלא, כמו ש-2.2 כותב
    await markRefunded(env, card.map((o) => o.id));
    // שלב 2.4 (סבב 2): חשבונית מס שהמנהל מפיק ידנית להזמנת שוטף שכבר "שולם" מפיקה מיד גם קבלה (deferred.afterTaxInvoice)
    const autoReceipts = await adminDb(env, async (db) => (await db.collection('invoices').where('docType', '==', 'receipt').get()).size);
    const r2 = await Promise.all([
      ...card.map((o, i) => issue(o, 'credit_invoice', i)),
      ...def.map((o, i) => issue(o, 'receipt', i)),
    ]);
    assert.equal(r2.filter((r) => r.created).length + autoReceipts, 100, `נוצרו עכשיו + קבלות שכבר הופקו אוטומטית (${autoReceipts})`);
    assert.deepEqual([...r1, ...r2].filter((r) => r.pdfError), [], 'כל הקבצים נוצרו');
    console.log(`# שלב 2.3: ${fnCalls} מההפקות (כולל 5 כפולות) עברו דרך הפונקציה באמולטור, השאר בתוך תהליך הבדיקה`);
    const all = await adminDb(env, async (db) => (await db.collection('invoices').get()).docs.map((d) => ({ id: d.id, ...d.data() })));
    for (const t of ['tax_invoice_receipt', 'tax_invoice', 'credit_invoice', 'receipt']) {
      const nums = all.filter((x) => x.docType === t).map((x) => x.number).sort((a, b) => a - b);
      console.log(`# שלב 2.3: ${t} – ${nums.length} מספרים, ממוינים: ${nums.join(',')}`);
      assert.deepEqual(nums, Array.from({ length: 50 }, (_, i) => i + 1), t);
      assert.equal((await docOf(env, 'invoice_counters/' + t)).next, 51, 'המונה: הבא בתור 51');
    }
    // כל הזמנה – בדיוק חשבונית אחת מכל סוג רלוונטי; כל זיכוי מפנה לחשבונית של אותה הזמנה
    for (const o of card) {
      const ord = await docOf(env, 'orders/' + o.id);
      assert.equal(ord.invoiceIds.length, 2, o.id);
      const credit = all.find((x) => x.orderId === o.id && x.docType === 'credit_invoice');
      const orig = all.find((x) => x.orderId === o.id && x.docType === 'tax_invoice_receipt');
      assert.equal(credit.relatedInvoiceId, orig.id);
      assert.equal(credit.total, -orig.total);
    }
    // קובץ PDF לכל חשבונית (בודקים לפי הנתיבים של החשבוניות: ב-bucket יש גם קבצים של בדיקות קודמות, למשל 65)
    const files = new Set((await P.bucket.getFiles({ prefix: 'invoices/' }))[0].map((f) => f.name));
    const paths = new Set(all.map((x) => x.pdfPath));
    assert.equal(paths.size, 200, '200 נתיבים שונים');
    assert.deepEqual([...paths].filter((p) => !files.has(p)), [], 'קובץ PDF לכל חשבונית');
  });
});

// =====================================================================================
describe('שלב 2.3 – חשבון: סכום השורות + מע"מ = סה"כ (3 סיטונאי, 3 פרטי), מחושב מחדש בבדיקה', () => {
  let env; let P;
  // ערכים "לא נוחים" כדי לבדוק עיגול: אגורות אי-זוגיות, כמויות שונות, משלוח עם מע"מ בפנים
  const ORDERS = [
    { id: 'w1', buyer: 'c_whl', lines: [['צלחת', 'זהב', 3, 33.33], ['כוס', 'לבן', 7, 4.99]], fee: 0 },
    { id: 'w2', buyer: 'c_whl', lines: [['מפה', 'שמנת', 1, 0.07], ['סכו"ם', 'כסף', 13, 12.41]], fee: 50 },
    { id: 'w3', buyer: 'c_whl', lines: [['קערה', 'שחור', 5, 17.17]], fee: 39.9 },
    { id: 'p1', buyer: 'c_priv', lines: [['צלחת', 'זהב', 2, 19.9], ['כוס', 'לבן', 3, 7.45]], fee: 0 },
    { id: 'p2', buyer: 'c_priv', lines: [['מפה', 'שמנת', 1, 99.99]], fee: 45 },
    { id: 'p3', buyer: 'c_priv2', lines: [['סכו"ם', 'כסף', 11, 3.33], ['קערה', 'שחור', 1, 0.01]], fee: 29.9 },
  ];
  before(async () => { env = await H.getEnv(); await seed(env); P = inProcess(); await mkOrders(env, ORDERS); });

  it('לכל חשבונית: החישוב מחדש באגורות שלמות שווה לחשבונית ולסכום ההזמנה', async () => {
    const rows = [];
    for (const o of ORDERS) {
      const r = await P.INV.issueInvoice(o.id, 'tax_invoice_receipt', { bucket: P.bucket });
      const inv = await docOf(env, 'invoices/' + r.invoiceId);
      const t = orderTotals(o);
      const linesAg = inv.lines.map((l) => ag(l.lineTotal));
      const sumLines = linesAg.reduce((a, b) => a + b, 0);
      if (t.wholesale) {
        // סיטונאי: שורות בלי מע"מ. מע"מ = עיגול(מוצרים × 18%) + (משלוח − עיגול(משלוח ÷ 1.18))
        const shipNet = removeVat(t.fee);
        const vat = (addVat(t.sum) - t.sum) + (t.fee - shipNet);
        assert.equal(sumLines, t.sum + shipNet, `${o.id}: סכום השורות`);
        assert.equal(ag(inv.subtotalNet), sumLines, `${o.id}: לפני מע"מ = סכום השורות`);
        assert.equal(ag(inv.vat), vat, `${o.id}: מע"מ`);
        assert.equal(sumLines + ag(inv.vat), ag(inv.total), `${o.id}: שורות + מע"מ = סה"כ`);
        assert.equal(inv.pricesIncludeVat, false);
      } else {
        // פרטי: שורות כולל מע"מ. לפני מע"מ = עיגול(סה"כ ÷ 1.18). מע"מ = סה"כ − לפני מע"מ
        assert.equal(sumLines, t.total, `${o.id}: סכום השורות (כולל מע"מ) = סה"כ`);
        assert.equal(ag(inv.subtotalNet), removeVat(t.total), `${o.id}: לפני מע"מ`);
        assert.equal(ag(inv.subtotalNet) + ag(inv.vat), ag(inv.total), `${o.id}: לפני מע"מ + מע"מ = סה"כ`);
        assert.equal(inv.pricesIncludeVat, true);
      }
      assert.equal(ag(inv.total), t.total, `${o.id}: סה"כ החשבונית = סכום ההזמנה`);
      assert.ok(Number.isInteger(ag(inv.vat)) && Math.abs(inv.vat * 100 - ag(inv.vat)) < 1e-6, 'מע"מ באגורות שלמות');
      rows.push(`${o.id} ${t.wholesale ? 'סיטונאי' : 'פרטי'}: שורות=${(sumLines / 100).toFixed(2)} לפני-מע"מ=${inv.subtotalNet.toFixed(2)} מע"מ=${inv.vat.toFixed(2)} סה"כ=${inv.total.toFixed(2)}`);
    }
    console.log('# שלב 2.3: חשבון בכלי\n# ' + rows.join('\n# '));
  });

  it('חשבונית זיכוי = מראה הפוכה: אותן שורות בסימן שלילי, והחשבון נשמר', async () => {
    await markRefunded(env, ['w2']);
    const r = await P.INV.issueInvoice('w2', 'credit_invoice', { bucket: P.bucket });
    const cr = await docOf(env, 'invoices/' + r.invoiceId);
    const orig = await docOf(env, 'invoices/' + cr.relatedInvoiceId);
    assert.equal(cr.relatedInvoiceId.startsWith('tax_invoice_receipt_'), true);
    assert.equal(cr.lines.length, orig.lines.length);
    cr.lines.forEach((l, i) => assert.equal(ag(l.lineTotal), -ag(orig.lines[i].lineTotal)));
    assert.equal(cr.lines.reduce((s, l) => s + ag(l.lineTotal), 0) + ag(cr.vat), ag(cr.total));
    assert.equal(ag(cr.total), -ag(orig.total));
  });

  it('הפקה שנכשלה לא "שורפת" מספר: הבאה בתור מקבלת את המספר הרציף', async () => {
    await mkOrders(env, [{ id: 'bad1', buyer: 'c_priv', lines: [['צלחת', 'זהב', 1, 10]], fee: 0 }, { id: 'ok7', buyer: 'c_priv', lines: [['צלחת', 'זהב', 1, 10]], fee: 0 }]);
    await adminDb(env, (db) => db.doc('orders/bad1/order_pricing/main').update({ total: 999 })); // סכום שלא מתאים לשורות
    const before = (await docOf(env, 'invoice_counters/tax_invoice_receipt')).next;
    await assert.rejects(P.INV.issueInvoice('bad1', 'tax_invoice_receipt', { bucket: P.bucket }), (e) => e.details && e.details.reason === 'pricing-mismatch');
    assert.equal((await docOf(env, 'invoice_counters/tax_invoice_receipt')).next, before, 'המונה לא זז');
    assert.equal((await docOf(env, 'orders/bad1')).invoiceIds, undefined, 'שום דבר לא נכתב בהזמנה');
    const ok = await P.INV.issueInvoice('ok7', 'tax_invoice_receipt', { bucket: P.bucket });
    assert.equal(ok.number, before);
    // ועוד מקרים שנדחים בלי לכתוב: סוג לא מתאים, הזמנה שלא שולמה, זיכוי בלי חשבונית, קבלה לפני תשלום, סכום חיוב שונה
    await mkOrders(env, [
      { id: 'np', buyer: 'c_priv', lines: [['צלחת', 'זהב', 1, 10]], fee: 0, status: 'pending_payment' },
      { id: 'dd', buyer: 'c_whl', lines: [['צלחת', 'זהב', 1, 10]], fee: 0, deferred: true, status: 'delivered' },
      { id: 'ch', buyer: 'c_priv', lines: [['צלחת', 'זהב', 1, 10]], fee: 0, charged: 11 },
    ]);
    const why = async (id, t) => { try { await P.INV.issueInvoice(id, t, { bucket: P.bucket }); return 'OK'; } catch (e) { return e.details && e.details.reason; } };
    assert.equal(await why('np', 'tax_invoice_receipt'), 'bad-status');
    assert.equal(await why('dd', 'tax_invoice_receipt'), 'wrong-doc-type');
    assert.equal(await why('ok7', 'tax_invoice'), 'wrong-doc-type');
    assert.equal(await why('np', 'credit_invoice'), 'no-original');
    assert.equal(await why('ch', 'tax_invoice_receipt'), 'charged-mismatch');
    assert.equal(await why('dd', 'tax_invoice'), 'OK');
    assert.equal(await why('dd', 'receipt'), 'not-paid');
    assert.equal(await why('ok7', 'bogus'), 'bad-doc-type');
    assert.equal((await docOf(env, 'invoice_counters/tax_invoice_receipt')).next, before + 1, 'רק ההפקה התקינה קידמה את המונה');
  });

  it('חשבונית מס בשוטף: לתשלום עד = תאריך החשבונית + ימי השוטף (ה10), ומצב "פתוחה"', async () => {
    await mkOrders(env, [{ id: 'dd2', buyer: 'c_whl', lines: [['כוס', 'לבן', 4, 2.5]], fee: 0, deferred: true, status: 'delivered' }]);
    const at = '2026-10-30T22:30:00.000Z'; // בישראל (שעון חורף, UTC+2) כבר 31.10, 00:30
    const r = await P.INV.issueInvoice('dd2', 'tax_invoice', { bucket: P.bucket, at });
    const inv = await docOf(env, 'invoices/' + r.invoiceId);
    assert.equal(inv.dueDate, '2026-11-30');
    assert.equal(inv.paymentStatus, 'open');
    assert.equal(inv.pdfPath, `invoices/2026/${r.invoiceId}.pdf`);
  });
});

// =====================================================================================
describe('שלב 2.3 – חשבונית זיכוי רק אחרי ביטול או החזר (גם בהפקה ידנית של מנהל)', () => {
  let env; let P;
  before(async () => {
    env = await H.getEnv(); await seed(env); P = inProcess();
    await mkOrders(env, [
      { id: 'C1', buyer: 'c_priv', lines: [['צלחת', 'זהב', 2, 19.9]], fee: 0 },
      { id: 'C2', buyer: 'c_priv', lines: [['צלחת', 'זהב', 3, 10]], fee: 0 },
      { id: 'C3', buyer: 'c_whl', lines: [['כוס', 'לבן', 4, 2.5]], fee: 0, deferred: true, status: 'delivered' },
    ]);
    for (const id of ['C1', 'C2']) await P.INV.issueInvoice(id, 'tax_invoice_receipt', { bucket: P.bucket });
    await P.INV.issueInvoice('C3', 'tax_invoice', { bucket: P.bucket });
  });

  it('בלי החזר – נחסם (גם דרך הפונקציה של המנהל); החזר חלקי – נחסם; החזר מלא – עובר; שוטף – רק אחרי ביטול', async () => {
    const counter = async () => ((await docOf(env, 'invoice_counters/credit_invoice')) || {}).next || null;
    const why = async (id) => { try { await P.INV.issueInvoice(id, 'credit_invoice', { bucket: P.bucket }); return 'OK'; } catch (e) { return e.details && e.details.reason; } };
    // תנאי קיום: יש חשבונית מקור לכל הזמנה
    for (const id of ['C1', 'C2', 'C3']) assert.equal((await docOf(env, 'orders/' + id)).invoiceIds.length, 1, id);
    assert.equal(await why('C1'), 'no-refund');
    const m = await call('issueInvoice', 'u_mgr', { orderId: 'C1', docType: 'credit_invoice' });
    assert.equal(m.reason, 'no-refund', 'גם מנהל, בהפקה ידנית');
    await markRefunded(env, ['C2'], 10); // החזר חלקי: 10 מתוך 30
    assert.equal(await why('C2'), 'refund-partial');
    assert.equal(await why('C3'), 'not-cancelled');
    assert.equal(await counter(), null, 'שום מספר זיכוי לא נלקח');
    // חייב: אחרי החזר מלא / ביטול – עובר
    await markRefunded(env, ['C1']);
    const ok = await call('issueInvoice', 'u_mgr', { orderId: 'C1', docType: 'credit_invoice' });
    assert.equal(ok.status, 'OK', ok.message);
    assert.equal(ok.result.number, 1);
    await adminDb(env, (db) => db.doc('orders/C3').update({ status: 'cancelled' }));
    assert.equal(await why('C3'), 'OK');
    assert.equal(await counter(), 3);
  });
});

// =====================================================================================
describe('שלב 2.3 – נעילה: אחרי ההפקה אף אחד לא משנה, רק מספר הקצאה ופעם אחת', () => {
  let env; let P; let invId;
  before(async () => {
    env = await H.getEnv(); await seed(env); P = inProcess();
    await mkOrders(env, [{ id: 'L1', buyer: 'c_priv', lines: [['צלחת', 'זהב', 2, 19.9]], fee: 45 }]);
    invId = (await P.INV.issueInvoice('L1', 'tax_invoice_receipt', { bucket: P.bucket })).invoiceId;
  });

  it('תנאי קיום: החשבונית קיימת ונעולה, המנהל והלקוח קוראים אותה', async () => {
    const inv = await docOf(env, 'invoices/' + invId);
    assert.equal(inv.locked, true);
    assert.equal(inv.buyerUid, 'c_priv');
    await assertSucceeds(env.authenticatedContext('u_mgr').firestore().doc('invoices/' + invId).get());
    await assertSucceeds(env.authenticatedContext('c_priv').firestore().doc('invoices/' + invId).get());
  });

  it('כתיבה ישירה (Firestore) נחסמת לכל תפקיד, כולל מנהל: עדכון סכום, מספר הקצאה, מחיקה, דריסה, מונה', async () => {
    for (const uid of ['u_mgr', 'u_emp', 'c_priv', 'c_whl']) {
      const db = env.authenticatedContext(uid).firestore();
      await assertFails(db.doc('invoices/' + invId).update({ total: 1 }));
      await assertFails(db.doc('invoices/' + invId).update({ allocationNumber: '123' }));
      await assertFails(db.doc('invoices/' + invId).update({ locked: false }));
      await assertFails(db.doc('invoices/' + invId).set({ number: 1 }));
      await assertFails(db.doc('invoices/' + invId).delete());
      await assertFails(db.doc('invoice_counters/tax_invoice_receipt').update({ next: 1 }));
      await assertFails(db.doc('invoice_counters/tax_invoice_receipt').set({ next: 1 }));
    }
    await assertFails(env.unauthenticatedContext().firestore().doc('invoices/' + invId).update({ total: 1 }));
  });

  it('דרך השרת: הפקה חוזרת לא משנה; מספר הקצאה – רק מנהל, רק ספרות, רק השדה הזה, ורק פעם אחת', async () => {
    const before = await docOf(env, 'invoices/' + invId);
    const again = await call('issueInvoice', 'u_mgr', { orderId: 'L1', docType: 'tax_invoice_receipt' });
    assert.equal(again.status, 'OK', again.message);
    assert.equal(again.result.created, false);
    assert.equal(again.result.invoiceId, invId);
    assert.deepEqual(await docOf(env, 'invoices/' + invId), before, 'הפקה חוזרת לא שינתה כלום');
    // נחסם: עובד, לקוח, גולש, עובד מושבת
    assert.equal((await call('setAllocationNumber', 'u_emp', { invoiceId: invId, allocationNumber: '123456789' })).reason, 'not-manager');
    assert.equal((await call('setAllocationNumber', 'c_priv', { invoiceId: invId, allocationNumber: '123456789' })).status, 'PERMISSION_DENIED');
    assert.equal((await call('setAllocationNumber', 'u_off', { invoiceId: invId, allocationNumber: '123456789' })).reason, 'staff-disabled');
    assert.equal((await call('setAllocationNumber', null, { invoiceId: invId, allocationNumber: '123456789' })).status, 'UNAUTHENTICATED');
    // נדחה: שדה נוסף (ניסיון לשנות סכום דרך הפונקציה), מספר לא תקין
    assert.equal((await call('setAllocationNumber', 'u_mgr', { invoiceId: invId, allocationNumber: '123456789', total: 1 })).reason, 'unknown-field');
    assert.equal((await call('setAllocationNumber', 'u_mgr', { invoiceId: invId, allocationNumber: '12a' })).reason, 'bad-allocation');
    assert.deepEqual(await docOf(env, 'invoices/' + invId), before, 'אחרי כל הניסיונות שנדחו – בלי שינוי');
    // חייב: מנהל מזין פעם אחת
    const ok = await call('setAllocationNumber', 'u_mgr', { invoiceId: invId, allocationNumber: '123456789' });
    assert.equal(ok.status, 'OK', ok.message);
    assert.equal(ok.result.pdfVersion, 2);
    const after1 = await docOf(env, 'invoices/' + invId);
    const strip = (d) => { const x = Object.assign({}, d); delete x.allocationNumber; delete x.pdfHistory; return x; };
    assert.deepEqual(strip(after1), strip(before), 'רק allocationNumber (ורישום ה-PDF) השתנו');
    assert.equal(after1.allocationNumber, '123456789');
    assert.equal(after1.pdfHistory.length, 2);
    assert.equal(after1.pdfHistory[0].path, after1.pdfPath.replace('.pdf', '.v1.pdf'), 'הגרסה הקודמת נשמרה בצד');
    assert.ok((await P.bucket.file(after1.pdfHistory[0].path).exists())[0]);
    assert.ok(lineHas(pdfText((await P.bucket.file(after1.pdfPath).download())[0]), 'מספר הקצאה: 123456789'), 'המספר בקובץ החדש');
    // פעם שנייה – נדחה, גם אותו מספר וגם מספר אחר
    for (const n of ['987654321', '123456789']) {
      const r2 = await call('setAllocationNumber', 'u_mgr', { invoiceId: invId, allocationNumber: n });
      assert.equal(r2.reason, 'allocation-already-set', n);
    }
    assert.deepEqual(await docOf(env, 'invoices/' + invId), after1, 'הניסיון השני לא שינה כלום');
    const audit = await adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', 'invoice_allocation').get()).docs.map((d) => d.data()));
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actorUid, 'u_mgr');
  });
});

// =====================================================================================
describe('שלב 2.3 – PDF: חילוץ טקסט וצילום', () => {
  let env; let P;
  before(async () => {
    env = await H.getEnv();
    await seed(env, { businessName: 'לארג\' פעמי – דמה לבדיקה', businessId: '000000018', businessAddress: 'יהודה הנשיא 2, בית שמש (דמה)' });
    P = inProcess();
    await mkOrders(env, [
      { id: 'X1', buyer: 'c_whl', lines: [['צלחת הגשה עגולה', 'זהב', 12, 14.9], ['כוס יין', 'שקוף', 24, 3.2], ['מפית בד', 'שמנת', 30, 1.75]], fee: 50 },
      { id: 'X2', buyer: 'c_priv', lines: [['סט סכו"ם', 'כסף', 4, 39.9]], fee: 0 },
    ]);
  });

  it('הטקסט כולל: מספר, תאריך, שם הלקוח, השורות, הסכומים ו"מסמך בדיקה"; צילום PNG', async () => {
    const at = '2026-10-30T09:15:00.000Z';
    const r = await P.INV.issueInvoice('X1', 'tax_invoice_receipt', { bucket: P.bucket, at });
    assert.equal(r.pdfError, undefined);
    const inv = await docOf(env, 'invoices/' + r.invoiceId);
    const buf = (await P.bucket.file(inv.pdfPath).download())[0];
    assert.equal(buf.slice(0, 5).toString(), '%PDF-');
    const text = pdfText(buf);
    const must = [
      `חשבונית מס/קבלה מס' ${inv.number}`,
      `תאריך: ${dmy(ilDay(at))}`,
      'לכבוד: אולמות הדמו בע"מ',
      'ח"פ / עוסק מורשה: 512345678',
      'הזמנה: T-X1',
      'מסמך בדיקה – אינו חשבונית מס',
      'לארג\' פעמי – דמה לבדיקה',
      ...inv.lines.map((l) => l.description),
      ...inv.lines.map((l) => PDFL.money(ag(l.lineTotal))),
      `סה"כ לפני מע"מ ${PDFL.money(ag(inv.subtotalNet))}`,
      `תוספת מע"מ (18%) ${PDFL.money(ag(inv.vat))}`,
      `סה"כ לתשלום ${PDFL.money(ag(inv.total))}`,
    ];
    const missing = must.filter((m) => !lineHas(text, m));
    assert.deepEqual(missing, [], 'כל הביטויים נמצאו בטקסט שחולץ');
    assert.equal(text.split('מסמך בדיקה').length - 1, 2, '"מסמך בדיקה" למעלה ולמטה');
    // שמירה לבודק: הקובץ (והצילום, אם יש pdftoppm) בתיקייה זמנית; הנתיב מודפס
    const dir = process.env.INVOICE_SAMPLE_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'inv-sample-'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'invoice-sample.pdf'), buf);
    fs.writeFileSync(path.join(dir, 'invoice-sample.txt'), text);
    try { execFileSync('pdftoppm', ['-r', '110', '-png', '-singlefile', '-f', '1', path.join(dir, 'invoice-sample.pdf'), path.join(dir, 'invoice-sample')]); } catch (e) { /* בלי pdftoppm – רק PDF */ }
    console.log(`# שלב 2.3: דוגמת PDF נשמרה ב-${dir} (מספר ${inv.number}, ${buf.length} בתים)`);
  });

  it('לקוח פרטי: "כולל מע"מ", ופרטי העסק מההגדרות; בלי הגדרות – ממלא "דמה"', async () => {
    const r = await P.INV.issueInvoice('X2', 'tax_invoice_receipt', { bucket: P.bucket });
    const inv = await docOf(env, 'invoices/' + r.invoiceId);
    const text = pdfText((await P.bucket.file(inv.pdfPath).download())[0]);
    for (const m of ['לכבוד: ישראלה דמו-בדיקה', `סה"כ כולל מע"מ ${PDFL.money(ag(inv.total))}`, `מתוכו מע"מ (18%) ${PDFL.money(ag(inv.vat))}`, 'סט סכו"ם – כסף']) assert.ok(lineHas(text, m), m);
    assert.equal(lineHas(text, 'תוספת מע"מ'), false);
    // בלי פרטי עסק בהגדרות
    await adminDb(env, (db) => db.doc('settings/private').set({ invoices: { vatRate: RATE } }));
    await mkOrders(env, [{ id: 'X3', buyer: 'c_priv', lines: [['כוס', 'לבן', 1, 5]], fee: 0 }]);
    const r3 = await P.INV.issueInvoice('X3', 'tax_invoice_receipt', { bucket: P.bucket });
    const inv3 = await docOf(env, 'invoices/' + r3.invoiceId);
    assert.deepEqual(inv3.seller, P.INV.SELLER_PLACEHOLDER);
    assert.equal(inv3.isDemo, true);
    assert.ok(lineHas(pdfText((await P.bucket.file(inv3.pdfPath).download())[0]), 'דמה – שם העסק'));
  });

  it('שליחה חוזרת: רק מנהל; קובץ שנמחק נוצר מחדש; מייל חיוני נכנס לתור', async () => {
    const inv = await docOf(env, 'invoices/tax_invoice_receipt_1');
    assert.ok(inv, 'תנאי קיום: החשבונית קיימת');
    for (const [uid, st] of [[null, 'UNAUTHENTICATED'], ['c_whl', 'PERMISSION_DENIED'], ['u_emp', 'PERMISSION_DENIED']]) {
      assert.equal((await call('resendInvoice', uid, { invoiceId: 'tax_invoice_receipt_1' })).status, st, String(uid));
    }
    await P.bucket.file(inv.pdfPath).delete();
    const r = await call('resendInvoice', 'u_mgr', { invoiceId: 'tax_invoice_receipt_1' });
    assert.equal(r.status, 'OK', r.message);
    assert.equal(r.result.pdfCreated, true);
    assert.ok((await P.bucket.file(inv.pdfPath).exists())[0], 'הקובץ נוצר מחדש');
    const n = await docOf(env, 'notifications/' + r.result.notificationId);
    assert.deepEqual([n.channel, n.kind, n.essential, n.state, n.to, n.customerUid, n.invoiceId], ['email', 'invoice_resend', true, 'queued', 'c_whl@example.invalid', 'c_whl', 'tax_invoice_receipt_1']);
    assert.equal((await call('resendInvoice', 'u_mgr', { invoiceId: 'tax_invoice_receipt_999' })).status, 'NOT_FOUND');
  });
});

// =====================================================================================
describe('שלב 2.3 – הרשאות: לקוח רק שלו, עובד לא, מנהל הכול (Firestore ו-Storage)', () => {
  let env; let P; let A; let B; let W;
  before(async () => {
    env = await H.getEnv(); await seed(env); P = inProcess();
    await mkOrders(env, [
      { id: 'A1', buyer: 'c_priv', lines: [['צלחת', 'זהב', 1, 10]], fee: 0 },
      { id: 'B1', buyer: 'c_priv2', lines: [['צלחת', 'זהב', 1, 20]], fee: 0 },
      { id: 'W1', buyer: 'c_whl', lines: [['צלחת', 'זהב', 1, 30]], fee: 0 },
    ]);
    A = await docOf(env, 'invoices/' + (await P.INV.issueInvoice('A1', 'tax_invoice_receipt', { bucket: P.bucket })).invoiceId);
    B = await docOf(env, 'invoices/' + (await P.INV.issueInvoice('B1', 'tax_invoice_receipt', { bucket: P.bucket })).invoiceId);
    W = await docOf(env, 'invoices/' + (await P.INV.issueInvoice('W1', 'tax_invoice_receipt', { bucket: P.bucket })).invoiceId);
  });
  const st = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).storage();
  const fsOf = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

  it('תנאי קיום: שלושת הקבצים קיימים, והמנהל מוריד את כולם', async () => {
    for (const x of [A, B, W]) {
      assert.ok((await P.bucket.file(x.pdfPath).exists())[0], x.pdfPath);
      await assertSucceeds(st('u_mgr').ref(x.pdfPath).getMetadata());
      await assertSucceeds(st('u_mgr').ref(x.pdfPath).getDownloadURL());
    }
  });

  it('לקוח א\' מוריד רק את שלו, ולא את של לקוח ב\' (וההפך)', async () => {
    await assertSucceeds(st('c_priv').ref(A.pdfPath).getDownloadURL());
    await assertFails(st('c_priv').ref(B.pdfPath).getDownloadURL());
    await assertFails(st('c_priv').ref(B.pdfPath).getMetadata());
    await assertFails(st('c_priv').ref(W.pdfPath).getDownloadURL());
    await assertSucceeds(st('c_priv2').ref(B.pdfPath).getDownloadURL());
    await assertFails(st('c_priv2').ref(A.pdfPath).getDownloadURL());
    await assertSucceeds(st('c_whl').ref(W.pdfPath).getDownloadURL());
    await assertFails(st('c_whl').ref(A.pdfPath).getDownloadURL());
    // Firestore: גם המסמך – רק שלו
    await assertSucceeds(fsOf('c_priv').doc('invoices/tax_invoice_receipt_' + A.number).get());
    await assertFails(fsOf('c_priv').doc('invoices/tax_invoice_receipt_' + B.number).get());
    await assertFails(fsOf('c_priv').collection('invoices').get());
    await assertSucceeds(fsOf('c_priv').collection('invoices').where('buyerUid', '==', 'c_priv').get());
  });

  it('עובד (וגם עובד מושבת וגולש) לא מוריד אף קובץ חשבונית, ולא קורא חשבונית של לקוח פרטי', async () => {
    for (const uid of ['u_emp', 'u_emp2', 'u_off', null]) {
      for (const x of [A, B, W]) {
        await assertFails(st(uid).ref(x.pdfPath).getDownloadURL());
        await assertFails(st(uid).ref(x.pdfPath).getMetadata());
      }
      await assertFails(st(uid).ref('invoices/2026').listAll());
      await assertFails(fsOf(uid).doc('invoices/tax_invoice_receipt_' + A.number).get());
      await assertFails(fsOf(uid).doc('invoice_counters/tax_invoice_receipt').get());
    }
    await assertFails(fsOf('u_emp').collection('invoices').get());
  });

  it('החלטת המשתמש 29.10 (סעיף 4) נשמרה: עובד פעיל קורא את מסמך החשבונית של סיטונאי ב-Firestore (לא את הקובץ)', async () => {
    await assertSucceeds(fsOf('u_emp').doc('invoices/tax_invoice_receipt_' + W.number).get());
    await assertFails(st('u_emp').ref(W.pdfPath).getDownloadURL());
  });

  it('כרטיס סיטונאי (2.6ב): עובד פעיל מקבל את רשימת החשבוניות של סיטונאי (where buyerUid == X); של לקוח פרטי – נחסם', async () => {
    // תנאי קיום: לשני הלקוחות יש חשבוניות במסד
    const n = await adminDb(env, async (db) => ({ w: (await db.collection('invoices').where('buyerUid', '==', 'c_whl').get()).size, p: (await db.collection('invoices').where('buyerUid', '==', 'c_priv').get()).size }));
    assert.ok(n.w >= 1 && n.p >= 1, JSON.stringify(n));
    const list = await assertSucceeds(fsOf('u_emp').collection('invoices').where('buyerUid', '==', 'c_whl').get());
    assert.equal(list.size, n.w);
    // עם מיון לפי תאריך (האינדקס buyerUid + issuedAt ב-firestore.indexes.json; האמולטור לא אוכף אינדקסים)
    await assertSucceeds(fsOf('u_emp').collection('invoices').where('buyerUid', '==', 'c_whl').orderBy('issuedAt', 'desc').get());
    await assertSucceeds(fsOf('u_mgr').collection('invoices').where('buyerUid', '==', 'c_whl').get());
    // נחסם: לקוח פרטי, עובד מושבת, לקוח אחר, ושאילתה בלי סינון
    await assertFails(fsOf('u_emp').collection('invoices').where('buyerUid', '==', 'c_priv').get());
    await assertFails(fsOf('u_off').collection('invoices').where('buyerUid', '==', 'c_whl').get());
    await assertFails(fsOf('c_priv').collection('invoices').where('buyerUid', '==', 'c_whl').get());
    await assertFails(fsOf('u_emp').collection('invoices').get());
  });

  it('אף אחד לא מעלה, דורס או מוחק קובץ חשבונית (גם לא מנהל)', async () => {
    for (const uid of ['u_mgr', 'c_priv', 'u_emp']) {
      await assertFails(st(uid).ref(A.pdfPath).put(new Uint8Array([1]), { contentType: 'application/pdf' }));
      await assertFails(st(uid).ref(A.pdfPath).delete());
      await assertFails(st(uid).ref('invoices/2026/tax_invoice_receipt_77777.pdf').put(new Uint8Array([1]), { contentType: 'application/pdf' }));
    }
  });

  it('הפונקציות של החשבוניות – מנהל בלבד', async () => {
    const DATA = {
      issueInvoice: { orderId: 'A1', docType: 'tax_invoice_receipt' },
      setAllocationNumber: { invoiceId: 'tax_invoice_receipt_999', allocationNumber: '1' },
      resendInvoice: { invoiceId: 'tax_invoice_receipt_999' },
      exportInvoices: { month: '2026-10', format: 'csv' },
    };
    for (const [fn, d] of Object.entries(DATA)) {
      assert.equal((await call(fn, null, d)).status, 'UNAUTHENTICATED', fn);
      assert.equal((await call(fn, 'c_priv', d)).status, 'PERMISSION_DENIED', fn);
      assert.equal((await call(fn, 'c_whl', d)).status, 'PERMISSION_DENIED', fn);
      assert.equal((await call(fn, 'u_emp', d)).reason, 'not-manager', fn);
      assert.equal((await call(fn, 'u_off', d)).reason, 'staff-disabled', fn);
      const m = await call(fn, 'u_mgr', d);
      assert.ok(m.status === 'OK' || m.status === 'NOT_FOUND', `${fn}: מנהל עובר את בדיקת ההרשאה (${m.status} ${m.message || ''})`);
    }
  });
});

// =====================================================================================
describe('שלב 2.3 – ייצוא לרואה החשבון: CSV עם BOM ו-PDF מרוכז לפי חודש', () => {
  let env; let P;
  // תאריכים (UTC) ← החודש בשעון ישראל. 30.09 22:30Z = 01.10 בישראל; 31.10 22:30Z = 01.11 בישראל (שעון חורף)
  const PLAN = [
    ['E1', '2026-09-15T10:00:00.000Z'], ['E2', '2026-09-30T20:00:00.000Z'], ['E3', '2026-09-30T22:30:00.000Z'],
    ['E4', '2026-10-05T08:00:00.000Z'], ['E5', '2026-10-20T08:00:00.000Z'], ['E6', '2026-10-31T21:00:00.000Z'], ['E7', '2026-10-31T22:30:00.000Z'],
  ];
  before(async () => {
    env = await H.getEnv(); await seed(env); P = inProcess();
    await mkOrders(env, PLAN.map(([id], i) => ({ id, buyer: i % 2 ? 'c_whl' : 'c_priv', lines: [['צלחת "מיוחדת", דמו', 'זהב', 1 + i, 10.01]], fee: 0 })));
    for (const [id, at] of PLAN) await P.INV.issueInvoice(id, 'tax_invoice_receipt', { bucket: P.bucket, at });
    await markRefunded(env, ['E5']);
    await P.INV.issueInvoice('E5', 'credit_invoice', { bucket: P.bucket, at: '2026-10-21T08:00:00.000Z' });
  });

  it('CSV לאוקטובר: BOM, כותרות בעברית, ומספר השורות = מספר החשבוניות בחודש (לפי שעון ישראל)', async () => {
    const all = await adminDb(env, async (db) => (await db.collection('invoices').get()).docs.map((d) => d.data()));
    const expected = all.filter((x) => ilDay(x.issuedAt).startsWith('2026-10')).length;
    assert.equal(expected, 5, 'E3, E4, E5, E6 + זיכוי של E5');
    const r = await call('exportInvoices', 'u_mgr', { month: '2026-10', format: 'csv' });
    assert.equal(r.status, 'OK', r.message);
    const csv = r.result.csv;
    assert.equal(csv.charCodeAt(0), 0xfeff, 'BOM בתחילת הקובץ');
    const rows = csv.slice(1).split('\r\n').filter(Boolean);
    assert.equal(rows[0], P.INV.CSV_HEADERS.map((h) => '"' + h.replace(/"/g, '""') + '"').join(','));
    assert.ok(/[֐-׿]/.test(rows[0]), 'כותרות בעברית');
    assert.equal(rows.length - 1, expected, 'שורה לכל חשבונית בחודש');
    assert.equal(r.result.count, expected);
    console.log(`# שלב 2.3: CSV אוקטובר – ${rows.length - 1} שורות, ${expected} חשבוניות בחודש`);
    // פענוח פשוט של CSV (מרכאות) – כל שורה עם אותו מספר עמודות
    const parse = (ln) => { const out = []; let cur = ''; let q = false; for (let i = 0; i < ln.length; i++) { const c = ln[i]; if (q) { if (c === '"' && ln[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; };
    const table = rows.map(parse);
    for (const t of table) assert.equal(t.length, P.INV.CSV_HEADERS.length);
    const credit = table.find((t) => t[0] === 'חשבונית זיכוי');
    assert.ok(credit && Number(credit[8]) < 0 && credit[12].startsWith('חשבונית מס/קבלה'), 'זיכוי: סכום שלילי והפניה למקור');
    // סכום הזיכוי מבטל את המקור
    const sumTotal = table.slice(1).reduce((s, t) => s + ag(Number(t[8])), 0);
    const sumExpected = all.filter((x) => ilDay(x.issuedAt).startsWith('2026-10')).reduce((s, x) => s + ag(x.total), 0);
    assert.equal(sumTotal, sumExpected);
    // ספטמבר: E1, E2
    const sep = await call('exportInvoices', 'u_mgr', { month: '2026-09', format: 'csv' });
    assert.equal(sep.result.count, 2);
    assert.equal(sep.result.csv.slice(1).split('\r\n').filter(Boolean).length, 3);
  });

  it('CSV: תא שמתחיל ב-= יוצא כטקסט (לא נוסחה)', async () => {
    await mkOrders(env, [{ id: 'E8', buyer: 'c_priv', lines: [['כוס', 'לבן', 1, 5]], fee: 0 }]);
    await adminDb(env, (db) => db.doc('orders/E8').update({ 'contact.name': '=HYPERLINK("x")' }));
    await P.INV.issueInvoice('E8', 'tax_invoice_receipt', { bucket: P.bucket, at: '2026-10-25T08:00:00.000Z' });
    const r = await call('exportInvoices', 'u_mgr', { month: '2026-10', format: 'csv' });
    assert.ok(r.result.csv.includes(`"'=HYPERLINK(""x"")"`));
    assert.equal(r.result.csv.includes('"=HYPERLINK'), false);
  });

  it('PDF מרוכז לחודש: עמוד לפחות לכל חשבונית, וכל המספרים בטקסט', async () => {
    const r = await call('exportInvoices', 'u_mgr', { month: '2026-10', format: 'pdf' });
    assert.equal(r.status, 'OK', r.message);
    const buf = Buffer.from(r.result.pdfBase64, 'base64');
    const pages = (buf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
    assert.ok(pages >= r.result.count, `${pages} עמודים ל-${r.result.count} חשבוניות`);
    const text = pdfText(buf);
    const list = await P.INV.invoicesOfMonth(P.db, '2026-10');
    for (const x of list) assert.ok(lineHas(text, `${PDFL.LABELS[x.docType]} מס' ${x.number}`), `${x.docType} ${x.number}`);
    assert.equal((await call('exportInvoices', 'u_mgr', { month: '2026-13', format: 'csv' })).reason, 'bad-month');
    assert.equal((await call('exportInvoices', 'u_mgr', { month: '2026-10', format: 'xlsx' })).reason, 'bad-format');
  });
});

// בסוף: סוגרים את החיבור של firebase-admin שנפתח כאן (כמו ב-86, 87 ו-88)
after(async () => {
  const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [path.join(H.ROOT, 'functions')] }));
  await Promise.all(getApps().map((a) => deleteApp(a)));
});
