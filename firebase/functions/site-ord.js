'use strict';
// גשר הזמנות: אתר החנות → תור ההזמנות של האפליקציה (8.12.2026, יישור האתר – שלב א6; חוזה א0 סעיפים 4 ו-6; החלטות 4, 5, 6, 8).
// למה בשרת האפליקציה (codebase default) ולא בשרת האתר: כאן createCore (orders.js – מספור, שמירת מלאי, יומן), מצבי העסק (lib/tenant.js),
// הגדרות האתר (ordcfg/site, site-cat.js) והסניפים. firebase-admin קורא את מסד האתר (site) וכותב למסד האפליקציה באותו פרויקט.
// שרת האתר חסום בכוונה ממסד האפליקציה (firebase/site/functions/lib/siteDb.js), ולכן הטריגר לא יכול להיות שם.
//
// siteOrderToApp – טריגר על site:/b/{bizId}/orders/{orderId} (באמולטור – מסד ברירת המחדל, כמו site-cat.js). רץ רק כש:
//   bizId = SITE_BIZ_ID (בייצור ריק = כבוי), העסק פעיל עם תוספת ההזמנות, ההזמנה במצב received (התשלום אושר / שוטף / זיכוי מלא),
//   בלי appOrdId ולא הזמנת דמו (isDemo). pending_payment / cancelled / כל מצב אחר – לא נכנס לעולם.
//   received בלי appOrdId (גם אחרי כשל זמני – הכתיבה הבאה להזמנה מפעילה שוב) – נכנס. מצבים מתקדמים יותר – לא (הזמנות ישנות לא נשאבות לתור).
// מה נוצר: ord/os{orderId} דרך createCore (מזהה בקשה 's'+orderId – פעם אחת בלבד, גם בהפעלה כפולה/מקבילה: טרנזקציה על מסמך קבוע):
//   src:'site', site:{ id, no, total, ship:'pick'|'ship', d? }, by 'site'. הסכום (total) = מה שהלקוח משלם באתר (order_pricing.total פחות creditUsed):
//   שורת מוצר לכל פריט – במחיר ששולם ליחידה כולל מע"מ (סיטונאי: + מע"מ, מעוגל לאגורה), pid רק כשמוצר האתר מקושר (app.pid, חבילה של 1) וקיים באפליקציה;
//   אחרת שורה בלי מלאי (החלטה 8). שורות התאמה (adj): 'disc' הנחה/קופון (וגם עיגול מע"מ של סיטונאי), 'ship' משלוח, 'cred' זיכוי מיתרה, 'fix' התאמה אחרונה
//   (לא אמורה לקרות – נרשמת אזהרה). שריון מלאי רגיל (rsv) בסניף ordcfg/site.br (כמו מחיר האתר); rsv.due = סוף יום האספקה/האיסוף באתר + יום.
// אחר כך: site:/b/{bizId}/orders/{orderId}.appOrdId = מזהה ההזמנה באפליקציה (רק השרת כותב; רק כשעוד אין), והתראה לעובדים (כמו דף הקישור).
// הכנסה: לא נרשמת באפליקציה – אין "שולם" ואין חשבונית להזמנה מהאתר (orders.js isSite), ההכנסה באה מהאתר (site_income_daily).
// שגיאה זמנית – נזרקת והפונקציה מנסה שוב (retry). שגיאה קבועה (סבב 1) – רשומה למנהל (siteerr/{oid} + orders.appSyncError + התראה פעם אחת לכל סיבה),
//   ניסיון חוזר אוטומטי כל 30 דקות (site-cat.js tick) ו"נסה שוב" למנהל (siteOrdRetry). עד 60 פריטים (כמו קופת האתר; סבב 2 – ספירת הכתיבות ב-orders.js SITE_MAX_ITEMS).
//   ord/os{oid} שכבר קיים ואינו של הגשר (src/site.id) – שגיאה קבועה, בלי appOrdId. createOrder דוחה reqId שמתחיל ב-s.
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const { LEGACY_REGION, onCall } = require('./lib/region');
const T = require('./lib/tenant');
const { ilDayStart } = require('./lib/ord-profit');
const SC = require('./site-cat')._core;

const BY = { uid: 'site', name: 'הזמנה מהאתר' };
const OID_RE = /^[A-Za-z0-9_-]{7,39}$/; // 's' + המזהה = מזהה בקשה של 8–40 תווים
const DAY_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_LINES = 60; // כמו קופת האתר (site/functions/lib/checkout.js MAX_LINES). + עד 4 שורות התאמה = SITE_MAX_ITEMS ב-orders.js (סבב 2: ספירת הכתיבות שם)
const DAY = 864e5;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const agOf = (v) => (isNum(v) ? Math.round(v * 100) : 0); // שקלים (כמו באתר) → אגורות
const s = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
class Perm extends Error {} // שגיאה קבועה – בלי ניסיון חוזר

// תאריך ההזמנה באתר (אין באתר "תאריך אירוע"): צפי האספקה שהצוות קבע → יום האיסוף → המועד המוקדם ביותר בקופה
function dayOf(o) {
  for (const d of [o.estimatedDate, o.pickupSlot && o.pickupSlot.date, o.earliestDate]) if (typeof d === 'string' && DAY_RE.test(d)) return d;
  return '';
}
// סוף היום (שעון ישראל) + יום אחד. rsvDue (orders.js) לוקח את המאוחר מבין זה ל-7 הימים הרגילים
function dueOf(d) {
  if (!d) return null;
  try { const [y, m, dd] = d.split('-').map(Number); return ilDayStart(new Date(Date.UTC(y, m - 1, dd + 1)).toISOString().slice(0, 10)) + DAY; } catch (e) { return null; }
}

// השורות של ord מהמסמכים של האתר. pr = order_pricing/main, its = order_items (Map itemId → data), sp = מוצרי האתר (Map id → data),
// app = מוצרי האפליקציה הקיימים (Set pid). מחזיר { raw, due /* אגורות */, fix /* אגורות */ }
function linesOf(o, pr, its, sp, app, br) {
  const P = Array.isArray(pr.items) ? pr.items : [];
  if (!P.length) throw new Perm('no-items');
  if (P.length > MAX_LINES) throw new Perm('too-many-items');
  const vat = isNum(pr.vatPercent) && pr.vatPercent >= 0 && pr.vatPercent <= 100 ? pr.vatPercent : null;
  const inc = pr.pricesIncludeVat !== false;
  if (!inc && vat == null) throw new Perm('no-vat');
  const raw = [];
  let sum = 0;
  for (const l of P) {
    if (!l || !Number.isInteger(l.packs) || l.packs < 1 || !isNum(l.unitPrice) || l.unitPrice < 0) throw new Perm('bad-line');
    const it = its.get(l.itemId) || {};
    const p = sp.get(l.productId) || null;
    const unit = inc ? agOf(l.unitPrice) : Math.round(agOf(l.unitPrice) * (100 + vat) / 100);
    const nm = s(it.nameSnapshot || (p && p.name) || 'מוצר מהאתר', 60);
    const col = s(it.colorSnapshot, 18);
    const a = p && p.app && typeof p.app === 'object' ? p.app : null;
    const pid = a && typeof a.pid === 'string' && app.has(a.pid) && (p.unitsPerPack == null || p.unitsPerPack === 1) ? a.pid : null;
    const r = { n: (col ? nm + ' – ' + col : nm).slice(0, 80), qty: l.packs, price: unit / 100 };
    if (pid) r.pid = pid;
    if (typeof l.itemId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(l.itemId)) r.sid = l.itemId; // א7: מזהה השורה באתר – לגשר הסטטוס (חוסר בליקוט ← חיוב מופחת באתר)
    if (pid && br && br !== '_') r.from = br; // סבב 1 (הערה 1): השריון בסניף האתר, לא "לפי המלאי" (סניף מקור קבוע של העסק – ordcfg/main.src – עדיין גובר, כמו בכל הזמנה)
    raw.push(r);
    sum += unit * l.packs;
  }
  const sub = agOf(pr.subtotal);
  const ship = agOf(pr.shippingFee);
  const cred = Math.max(agOf(pr.creditUsed), agOf(o.creditUsed));
  const due = agOf(pr.total) - cred;
  const adj = (n, a, k) => { if (a) raw.push({ n, qty: 1, price: a / 100, adj: k }); };
  const hasDisc = Array.isArray(pr.discounts) && pr.discounts.length > 0;
  adj(hasDisc ? 'הנחה באתר (קופון / מבצע)' : 'עיגול מע"מ (האתר)', sub - sum, 'disc');
  adj('דמי משלוח (האתר)', ship > 0 ? ship : 0, 'ship');
  adj('זיכוי מיתרה באתר', cred > 0 ? -cred : 0, 'cred');
  const got = raw.reduce((t, r) => t + Math.round(r.qty * r.price * 100), 0);
  const fix = due - got;
  adj('התאמה לסכום באתר', fix, 'fix');
  return { raw, due, fix };
}

function custOf(o) {
  const c = o.contact && typeof o.contact === 'object' ? o.contact : {};
  const a = o.address && typeof o.address === 'object' ? o.address : null;
  const addr = a ? [s(a.street, 100), s(a.city, 48)].filter(Boolean).join(', ') : '';
  const O = require('./orders')._core;
  const base = { name: s(c.name, 60) || 'לקוח מהאתר', phone: c.phone };
  for (const x of [Object.assign({}, base, addr ? { addr } : {}), base]) { try { return O.cleanCust(x); } catch (e) { /* ננסה פשוט יותר */ } }
  // טלפון שהאפליקציה לא מכירה (למשל מחו"ל) – נשמר רק בספרות, כדי שההזמנה לא תיתקע (הלקוח כבר שילם)
  return Object.assign({ name: base.name, phone: String(c.phone || '').replace(/[^\d+]/g, '').slice(0, 16) }, addr ? { addr: addr.slice(0, 150) } : {});
}

// ליבת הגשר. bizId – העסק של האתר, oid – מזהה ההזמנה באתר. מחזיר { ok, id?, dup?, skip? }. opt.notify=false – בלי התראה (בדיקות)
async function bridge(bizId, oid, opt) {
  if (!SC.siteBiz() || bizId !== SC.siteBiz()) return { ok: false, skip: 'no-site' };
  if (!OID_RE.test(oid)) return { ok: false, skip: 'bad-id' };
  const biz = await T.loadBiz(bizId);
  if (!biz || biz.status !== 'active' || !biz.features || biz.features.orders !== true) return { ok: false, skip: 'biz-off' };
  const sdb = SC.siteDb(bizId);
  const oref = sdb.doc('orders/' + oid);
  const os = await oref.get();
  if (!os.exists) return { ok: false, skip: 'no-order' };
  const o = os.data();
  if (o.status !== 'received') return { ok: false, skip: 'status' }; // pending_payment (ועוד לא שולם) / מבוטלת / מתקדמת – לא נכנסת
  if (o.isDemo === true) return { ok: false, skip: 'demo' };
  if (typeof o.appOrdId === 'string' && o.appOrdId) return { ok: true, dup: true, id: o.appOrdId };
  const prefix = T.bizPrefix(biz);
  return T.runInBiz({ bizId, prefix, biz }, async () => {
    const O = require('./orders')._core;
    const W = require('./ord-web')._core;
    const db = T.tdb();
    const [ps, is, cs] = await Promise.all([oref.collection('order_pricing').doc('main').get(), oref.collection('order_items').get(), db.doc('ordcfg/site').get()]);
    if (!ps.exists) throw new Perm('no-pricing');
    const pr = ps.data();
    const its = new Map(is.docs.map((d) => [d.id, d.data()]));
    const pids = [...new Set((Array.isArray(pr.items) ? pr.items : []).map((l) => l && l.productId).filter((x) => typeof x === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(x)))];
    const spl = pids.length ? await sdb.getAll(...pids.map((id) => sdb.doc('products/' + id))) : [];
    const sp = new Map(spl.filter((d) => d.exists).map((d) => [d.id, d.data()]));
    const apids = [...new Set([...sp.values()].map((p) => p.app && p.app.pid).filter((x) => typeof x === 'string' && O.ID_RE.test(x)))];
    const apl = apids.length ? await db.getAll(...apids.map((id) => db.doc('prod/' + id))) : [];
    const app = new Set(apl.filter((d) => d.exists).map((d) => d.id));
    const brs = await W.brsOf(biz);
    const br = SC.brOfCfg(SC.cfgOf(cs.exists ? cs.data() : {}), brs);
    if (!br) throw new Perm('no-branch');
    const L = linesOf(o, pr, its, sp, app, br);
    if (L.fix) logger.warn('siteOrderToApp: total mismatch, fix line added', { bizId, oid, fix: L.fix });
    const w = Object.assign({}, BY, { biz, bizId, branches: brs, activeBr: brs.filter((y) => y.on !== false).map((y) => y.id), mine: null });
    const ship = o.fulfillment === 'delivery' ? 'ship' : 'pick';
    const day = dayOf(o);
    const no = s(String(o.orderNumber || ''), 20);
    const notes = s(o.address && o.address.notes, 120);
    const note = ['הזמנה מהאתר' + (no ? ' ' + no : ''), ship === 'ship' ? 'משלוח' : 'איסוף עצמי', day ? 'תאריך: ' + day.split('-').reverse().join('.') : '',
      pr.shippingFee === null && ship === 'ship' ? 'דמי המשלוח ייקבעו באתר' : '', notes].filter(Boolean).join(' · ').slice(0, 300);
    const site = Object.assign({ id: oid, no, total: L.due / 100, ship }, day ? { d: day } : {});
    const cust = custOf(o);
    let r;
    try {
      r = await O.createCore(db, w, { reqId: 's' + oid, br, cust, raw: L.raw, note, custId: '', input: {}, src: 'site', site, fixed: true, rsvDue: dueOf(day) });
    } catch (e) {
      if (e instanceof HttpsError && ['invalid-argument', 'not-found', 'failed-precondition', 'permission-denied'].includes(e.code)) throw new Perm('core:' + ((e.details && e.details.reason) || e.code));
      throw e;
    }
    // סבב 1 (ליקוי 3): ord/os{oid} שכבר קיים – רק אם זו באמת ההזמנה של הגשר (src 'site' ו-site.id). אחרת – שגיאה קבועה (התראה), בלי appOrdId
    if (r.dup) {
      const ex = await db.doc('ord/' + r.id).get();
      if (!ex.exists || ex.get('src') !== 'site' || !ex.get('site') || ex.get('site').id !== oid) throw new Perm('dup-foreign');
    }
    // appOrdId – רק כשעוד אין (בהפעלה מקבילה שתי ההפעלות מגיעות לאותה ord, וכותבות את אותו ערך פעם אחת). סימון שגיאה קודם (appSyncError) נמחק
    await sdb.runTransaction(async (tx) => {
      const x = await tx.get(oref);
      if (x.exists && !x.get('appOrdId')) tx.update(oref, Object.assign({ appOrdId: r.id }, x.get('appSyncError') !== undefined ? { appSyncError: FieldValue.delete() } : {}));
    });
    await db.doc('siteerr/' + oid).delete().catch(() => {});
    if (!r.dup && !(opt && opt.notify === false)) await W.notifyStaff(db, bizId, r, cust.name, 'הזמנה חדשה מהאתר');
    return { ok: true, id: r.id, no: r.no, total: r.total, dup: !!r.dup, warn: r.warn };
  });
}

// סבב 1 (ליקוי 5): שגיאה קבועה – ההזמנה שולמה באתר ולא נכנסה לתור. נרשם במקום שהמנהל רואה ויכול לנסות שוב:
//   (default): siteerr/{oid} (בנתיב העסק) = { oid, no, why, at, first, n } – רשימה בכרטיס "קטלוג באתר החנות" (siteCfgGet.errs) עם "נסה שוב" (siteOrdRetry);
//   site: orders/{oid}.appSyncError = { why, at } – רק כשהסיבה השתנתה (הכתיבה הזו לא מפעילה את הגשר שוב – onWrite);
//   התראה למנהלים (pushMgrs, כמו ord-rsv.js) – פעם אחת לכל סיבה. ניסיון חוזר אוטומטי: כל 30 דקות עם הסנכרון (site-cat.js tick → retryAll).
const WHY_HE = { 'no-branch': 'לא נבחר סניף פעיל לאתר', 'too-many-items': 'יותר מ-60 מוצרים שונים בהזמנה', 'no-items': 'בהזמנה אין פריטים', 'no-pricing': 'חסרים פרטי המחיר של ההזמנה',
  'no-vat': 'חסר אחוז מע"מ', 'bad-line': 'שורה לא תקינה בהזמנה', 'dup-foreign': 'כבר קיימת באפליקציה הזמנה אחרת עם אותו מזהה' };
const whyHe = (w) => WHY_HE[w] || (String(w).startsWith('core:') ? 'האפליקציה דחתה את ההזמנה (' + String(w).slice(5, 40) + ')' : String(w).slice(0, 60));
async function fail(bizId, oid, why, now) {
  try {
    const biz = await T.loadBiz(bizId);
    if (!biz) return null;
    const sdb = SC.siteDb(bizId), oref = sdb.doc('orders/' + oid);
    const os = await oref.get();
    const no = os.exists ? s(String(os.get('orderNumber') || ''), 20) : '';
    let changed = false;
    await T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, async () => {
      const db = T.tdb(), ref = db.doc('siteerr/' + oid);
      await db.runTransaction(async (tx) => {
        const e = await tx.get(ref);
        changed = !e.exists || e.get('why') !== why;
        tx.set(ref, { oid, no, why, at: now, first: e.exists ? e.get('first') || now : now, n: (e.exists ? Number(e.get('n')) || 0 : 0) + 1 });
      });
      if (changed) {
        const DR = require('./daily-rep')._core;
        await DR.pushMgrs(db, { uid: BY.uid, bizId }, '', '', { msg: { k: 'ord', id: '', title: 'הזמנה מהאתר לא נכנסה לתור', body: `הזמנה ${no || oid} שולמה באתר ולא נכנסה לתור: ${whyHe(why)}. בדקו ב"הגדרות הזמנות" ← "קטלוג באתר החנות" ונסו שוב` } }).catch((e) => logger.warn('siteOrd: push failed', { code: e && e.code }));
      }
    });
    if (os.exists && (!os.get('appSyncError') || os.get('appSyncError').why !== why)) await oref.update({ appSyncError: { why, at: now } });
    return { changed };
  } catch (e) { logger.error('siteOrd: fail record failed', { bizId, oid, name: e && e.name, code: e && e.code }); return null; }
}
// הרצה אחת עם רישום שגיאה קבועה. שגיאה זמנית – נזרקת (הטריגר מנסה שוב)
async function run(bizId, oid, opt) {
  try {
    const r = await bridge(bizId, oid, opt);
    if (r && r.skip && ['status', 'demo', 'no-order'].includes(r.skip)) await clearErr(bizId, oid); // ההזמנה כבר לא ממתינה (בוטלה / טופלה) – יוצאת מהרשימה
    return r;
  } catch (e) {
    if (e instanceof Perm) { logger.error('siteOrderToApp: permanent', { bizId, oid, why: e.message }); await fail(bizId, oid, e.message, Date.now()); return { ok: false, err: e.message }; }
    throw e;
  }
}
async function clearErr(bizId, oid) {
  const biz = await T.loadBiz(bizId);
  if (biz) await T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, () => T.tdb().doc('siteerr/' + oid).delete()).catch(() => {});
}
// כל ההזמנות שנכשלו (עד 50) – שוב. מהסנכרון כל 30 דקות ומ"נסה שוב"
async function retryAll(bizId, only) {
  const biz = await T.loadBiz(bizId);
  if (!biz) return { n: 0 };
  const ids = await T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, async () => (await T.tdb().collection('siteerr').limit(50).get()).docs.map((d) => d.id));
  const out = { n: 0, ok: 0, err: 0 };
  for (const oid of ids) {
    if (only && oid !== only) continue;
    out.n++;
    try { const r = await run(bizId, oid); if (r && r.ok) out.ok++; else if (r && r.err) out.err++; } catch (e) { out.err++; logger.warn('siteOrd: retry failed', { bizId, oid, code: e && e.code }); }
  }
  return out;
}
async function errsOf() { // בתוך העסק (siteCfgGet)
  return (await T.tdb().collection('siteerr').orderBy('at', 'desc').limit(50).get()).docs.map((d) => ({ oid: d.id, no: d.get('no') || '', why: d.get('why') || '', he: whyHe(d.get('why')), at: d.get('at') || 0, n: d.get('n') || 0 }));
}

// === א7 – גשר הפוך (ביטול באתר) – התחלה ===
// מנהל האתר ביטל (או החזיר הכול לפני מסירה – גם זה מבטל) הזמנה שכבר בתור האפליקציה (appOrdId): מבטלים גם את ord ומשחררים את השריון, פעם אחת
// (cancelCore, כמו ביטול של מנהל באפליקציה). האתר לא כותב ל-ord – קוד האפליקציה קורא את מצב ההזמנה באתר (הטריגר siteOrderToApp).
// בלי לולאה: ord שכבר בוטל ← כלום (dup). ביטול באפליקציה ← app_status cancel ← האתר מבטל ← כאן dup; ובאתר הזמנה מבוטלת ← cancel לא עושה כלום.
// ord שכבר "יצא" / "הושלם" (או שנחסם לביטול: נשלח / סופק) – לא מבטלים אוטומטית: התראה אחת למנהלים + רישום ביומן (ord.siteCx)
const SITE_ACT = { uid: 'site', name: 'ביטול באתר', role: 'manager' };
const _hooks = {}; // בדיקות בלבד (site-st.test.js): beforeCancel – לדמות מרוץ (ord עובר ל"יצא" לפני הטרנזקציה)
const cxWhy = (st, lock) => (st === 'done' ? 'כבר הושלמה' : st === 'out' ? 'כבר יצאה' : (lock || 'ננעלה לביטול'));
async function siteCancelled(bizId, oid, after) {
  if (!SC.siteBiz() || bizId !== SC.siteBiz() || !OID_RE.test(oid)) return { ok: false, skip: 'no-site' };
  const id = after && after.appOrdId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return { ok: false, skip: 'no-ord' };
  const biz = await T.loadBiz(bizId);
  if (!biz) return { ok: false, skip: 'biz-off' };
  return T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, async () => {
    const O = require('./orders')._core;
    const db = T.tdb(), ref = db.doc('ord/' + id);
    const snap = await ref.get();
    if (!snap.exists) return { ok: false, skip: 'no-ord' };
    const d = snap.data();
    if (d.src !== 'site' || !d.site || d.site.id !== oid) return { ok: false, skip: 'foreign' };
    if (d.status === 'cancel') return { ok: true, dup: true };
    const brs = await require('./ord-web')._core.brsOf(biz);
    const w = Object.assign({}, SITE_ACT, { biz, bizId, branches: brs, activeBr: brs.filter((y) => y.on !== false).map((y) => y.id), mine: null });
    const why = ('בוטלה באתר' + (after.cancelReason ? ' (' + s(String(after.cancelReason), 80) + ')' : '')).slice(0, 200);
    let lock = '';
    // הבדיקה "יצא / הושלם / ננעלה" – בתוך הטרנזקציה של cancelCore (noOut), כדי שמעבר ל"יצא" באותו רגע לא יבוטל אוטומטית
    try { if (_hooks.beforeCancel) await _hooks.beforeCancel(); const c = await O.cancelCore(db, w, id, why, false, { noOut: true }); return { ok: true, st: 'cancel', dup: !!(c && c.dup) }; } catch (e) {
      if (!(e instanceof HttpsError) || e.code !== 'failed-precondition') throw e;
      lock = String(e.message || '').slice(0, 120); // יצאה / הושלמה / נשלחה / סופקה – התראה במקום ביטול
    }
    const now = Date.now();
    let first = false, no = '', stNow = '';
    await db.runTransaction(async (tx) => {
      const x = await tx.get(ref);
      first = false;
      if (!x.exists || x.get('status') === 'cancel' || x.get('siteCx')) return;
      first = true; no = String(x.get('no') || ''); stNow = x.get('status') || '';
      tx.update(ref, { siteCx: { at: now, st: x.get('status') || '' } });
      tx.set(O.logRef(db, id), O.logData(w, 'siteCx', why + ' – לא בוטלה כאן אוטומטית (' + cxWhy(x.get('status'), lock) + '). החליטו: ביטול ידני / זיכוי'));
    });
    if (first) {
      const DR = require('./daily-rep')._core;
      await DR.pushMgrs(db, { uid: SITE_ACT.uid, bizId }, '', '', { msg: { k: 'ord', id, title: 'הזמנה מהאתר בוטלה באתר', body: `הזמנה ${no || id} בוטלה באתר, אבל באפליקציה היא לא בוטלה אוטומטית (${cxWhy(stNow, lock)}). בדקו ובטלו ידנית או זכו.` } }).catch((e) => logger.warn('siteCancelled: push failed', { code: e && e.code }));
    }
    return { ok: false, alert: true, first };
  });
}
// === א7 – גשר הפוך – סוף ===

// === החלטה 12 (12.12.2026) – מחיר משלוח שנקבע באתר – התחלה ===
// מנהל האתר קבע מחיר משלוח בהזמנה שבתור האפליקציה (setOrderPricing({ orderId, shippingFee }) בשרת האתר ← orders.appShipAt).
// כאן (קוד האפליקציה – האתר לא כותב ל-ord) קוראים את order_pricing/main באתר ומעדכנים את שורת המשלוח (adj 'ship') ב-ord: total, net/vat/gross,
// site.total, יומן. פעם אחת: אותו סכום ← dup. ההזמנה ב-ord שהשתנתה מפעילה את גשר הסטטוס (site-st.js), והסכום החדש (due) נשלח לאתר –
// גם אחרי סיום הליקוט, כשהאתר עצר על shipping-fee-missing (lib/site-st.js next). הזמנה שבוטלה / הושלמה – לא נוגעים.
async function siteShip(bizId, oid, after) {
  if (!SC.siteBiz() || bizId !== SC.siteBiz() || !OID_RE.test(oid)) return { ok: false, skip: 'no-site' };
  const id = after && after.appOrdId;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return { ok: false, skip: 'no-ord' };
  const biz = await T.loadBiz(bizId);
  if (!biz) return { ok: false, skip: 'biz-off' };
  const ps = await SC.siteDb(bizId).doc(`orders/${oid}/order_pricing/main`).get();
  if (!ps.exists || !isNum(ps.get('shippingFee')) || ps.get('shippingFee') < 0) return { ok: false, skip: 'no-fee' };
  const ship = agOf(ps.get('shippingFee'));
  return T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, async () => {
    const O = require('./orders')._core;
    const AC = require('./lib/ar-calc');
    const db = T.tdb(), ref = db.doc('ord/' + id);
    return db.runTransaction(async (tx) => {
      const x = await tx.get(ref);
      if (!x.exists) return { ok: false, skip: 'no-ord' };
      const d = x.data();
      if (d.src !== 'site' || !d.site || d.site.id !== oid) return { ok: false, skip: 'foreign' };
      if (d.status === 'cancel' || d.status === 'done') return { ok: false, skip: 'closed' };
      const items = (Array.isArray(d.items) ? d.items : []).map((it) => Object.assign({}, it));
      const i = items.findIndex((it) => it && it.adj === 'ship');
      const cur = i >= 0 ? Math.round((isNum(items[i].qty) ? items[i].qty : 0) * (isNum(items[i].price) ? items[i].price : 0) * 100) : 0;
      if (cur === ship) return { ok: true, dup: true };
      if (i >= 0 && ship > 0) Object.assign(items[i], { qty: 1, price: ship / 100 });
      else if (i >= 0) items.splice(i, 1);
      else items.push({ n: 'דמי משלוח (האתר)', qty: 1, price: ship / 100, adj: 'ship' });
      const total = O.totalOf(items);
      const st = isNum(d.site.total) ? Math.round(d.site.total * 100) : 0;
      const upd = { items, total, upd: Date.now(), site: Object.assign({}, d.site, { total: (st + ship - cur) / 100 }) };
      if (d.vm) { const t = AC.totals(total, d.vm, d.vr, d.disc); Object.assign(upd, { net: t.net, vat: t.vat, gross: t.gross }); }
      tx.update(ref, upd);
      tx.set(O.logRef(db, id), O.logData(BY, 'siteShip', `דמי משלוח נקבעו באתר: ₪${cur / 100} → ₪${ship / 100} · סכום ₪${d.total} → ₪${total}`));
      return { ok: true, total, ship: ship / 100 };
    });
  });
}
// === החלטה 12 – סוף ===

// גוף הטריגר: רק received בלי appOrdId (כל כתיבה אחרת – בלי קריאה נוספת). before – לזיהוי הכתיבה של סימון השגיאה עצמו (בלי לולאה)
async function onWrite(bizId, oid, after, opt, before) {
  if (after && after.status === 'cancelled' && after.appOrdId && after.isDemo !== true) { // א7: ביטול באתר ← ביטול ord (גשר הפוך)
    try { return await siteCancelled(bizId, oid, after); } catch (e) {
      logger.error('siteOrderToApp cancel failed (retry)', { bizId, oid, name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
      throw e;
    }
  }
  // החלטה 12: מחיר משלוח שנקבע באתר (appShipAt השתנה) ← שורת המשלוח ב-ord
  if (after && after.appOrdId && after.appShipAt && after.isDemo !== true && (!before || before.appShipAt !== after.appShipAt)) {
    try { return await siteShip(bizId, oid, after); } catch (e) {
      logger.error('siteOrderToApp ship failed (retry)', { bizId, oid, name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
      throw e;
    }
  }
  if (!after || after.status !== 'received' || after.appOrdId || after.isDemo === true) return { ok: false, skip: 'filter' };
  const se = (x) => JSON.stringify((x && x.appSyncError) || null);
  if (after.appSyncError && se(before) !== se(after)) return { ok: false, skip: 'mark' };
  try { return await run(bizId, oid, opt); } catch (e) {
    logger.error('siteOrderToApp failed (retry)', { bizId, oid, name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw e;
  }
}

// siteOrdRetry({ id? }) – מנהל: ניסיון חוזר להזמנות אתר שלא נכנסו (id – אחת). מחזיר את התוצאה ואת הרשימה המעודכנת
async function siteOrdRetry(request) {
  const O = require('./orders')._core;
  const w = await O.who(request);
  if (w.role !== 'manager') throw O.deny('manager-only', 'רק מנהל יכול לנסות שוב');
  const input = require('./lib/roles').inputObject(request);
  O.onlyKeys(input, ['id']);
  if (input.id !== undefined && (typeof input.id !== 'string' || !OID_RE.test(input.id))) throw O.bad('bad-id', 'מזהה לא תקין');
  if (!SC.siteBiz() || w.bizId !== SC.siteBiz()) throw O.pre('no-site', 'לעסק הזה אין אתר חנות מחובר');
  const r = await retryAll(w.bizId, input.id);
  const ST = require('./site-st')._core; // א7: גם עדכוני סטטוס לאתר שנכשלו (poke – שרת האתר מנסה שוב)
  r.st = (await ST.pokeAll(w.bizId, input.id).catch(() => ({ n: 0 }))).n;
  return Object.assign(r, { errs: (await errsOf()).concat(await ST.errsOf(w.bizId).catch(() => [])) });
}
const wrapCall = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('siteOrdRetry failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.siteOrdRetry = onCall({ timeoutSeconds: 300 }, wrapCall(siteOrdRetry));

const dbId = (() => { try { return SC.siteDbId(); } catch (e) { return 'site'; } })();
exports.siteOrderToApp = onDocumentWritten({ document: 'b/{bizId}/orders/{orderId}', database: dbId, region: LEGACY_REGION, retry: true, timeoutSeconds: 60, memory: '256MiB', maxInstances: 5 }, async (ev) => {
  const bizId = String((ev.params && ev.params.bizId) || '');
  if (!T.BIZ_RE.test(bizId) || bizId !== SC.siteBiz()) return;
  const after = ev.data && ev.data.after && ev.data.after.exists ? ev.data.after.data() : null;
  const before = ev.data && ev.data.before && ev.data.before.exists ? ev.data.before.data() : null;
  await onWrite(bizId, String(ev.params.orderId || ''), after, undefined, before);
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { bridge, onWrite, siteCancelled, siteShip, _hooks, run, fail, retryAll, errsOf, siteOrdRetry: wrapCall(siteOrdRetry), linesOf, dueOf, dayOf, custOf, Perm, whyHe } });
