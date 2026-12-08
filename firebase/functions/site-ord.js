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
// שגיאה קבועה (נתונים לא תקינים) – נרשמת ביומן בלי ניסיון חוזר; שגיאה זמנית – נזרקת והפונקציה מנסה שוב (retry).
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const { ilDayStart } = require('./lib/ord-profit');
const SC = require('./site-cat')._core;

const BY = { uid: 'site', name: 'הזמנה מהאתר' };
const OID_RE = /^[A-Za-z0-9_-]{7,39}$/; // 's' + המזהה = מזהה בקשה של 8–40 תווים
const DAY_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MAX_LINES = 46; // 50 שורות בהזמנה (orders.js) פחות עד 4 שורות התאמה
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
function linesOf(o, pr, its, sp, app) {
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
    const L = linesOf(o, pr, its, sp, app);
    if (L.fix) logger.warn('siteOrderToApp: total mismatch, fix line added', { bizId, oid, fix: L.fix });
    const brs = await W.brsOf(biz);
    const br = SC.brOfCfg(SC.cfgOf(cs.exists ? cs.data() : {}), brs);
    if (!br) throw new Perm('no-branch');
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
    // appOrdId – רק כשעוד אין (בהפעלה מקבילה שתי ההפעלות מגיעות לאותה ord, וכותבות את אותו ערך פעם אחת)
    await sdb.runTransaction(async (tx) => {
      const x = await tx.get(oref);
      if (x.exists && !x.get('appOrdId')) tx.update(oref, { appOrdId: r.id });
    });
    if (!r.dup && !(opt && opt.notify === false)) await W.notifyStaff(db, bizId, r, cust.name, 'הזמנה חדשה מהאתר');
    return { ok: true, id: r.id, no: r.no, total: r.total, dup: !!r.dup, warn: r.warn };
  });
}

// גוף הטריגר: רק received בלי appOrdId (כל כתיבה אחרת – בלי קריאה נוספת)
async function onWrite(bizId, oid, after, opt) {
  if (!after || after.status !== 'received' || after.appOrdId || after.isDemo === true) return { ok: false, skip: 'filter' };
  try { return await bridge(bizId, oid, opt); } catch (e) {
    if (e instanceof Perm) { logger.error('siteOrderToApp: permanent', { bizId, oid, why: e.message }); return { ok: false, err: e.message }; }
    logger.error('siteOrderToApp failed (retry)', { bizId, oid, name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw e;
  }
}

const dbId = (() => { try { return SC.siteDbId(); } catch (e) { return 'site'; } })();
exports.siteOrderToApp = onDocumentWritten({ document: 'b/{bizId}/orders/{orderId}', database: dbId, region: LEGACY_REGION, retry: true, timeoutSeconds: 60, memory: '256MiB', maxInstances: 5 }, async (ev) => {
  const bizId = String((ev.params && ev.params.bizId) || '');
  if (!T.BIZ_RE.test(bizId) || bizId !== SC.siteBiz()) return;
  const after = ev.data && ev.data.after && ev.data.after.exists ? ev.data.after.data() : null;
  await onWrite(bizId, String(ev.params.orderId || ''), after);
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { bridge, onWrite, linesOf, dueOf, dayOf, custOf, Perm } });
