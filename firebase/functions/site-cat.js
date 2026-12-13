'use strict';
// סנכרון קטלוג האתר מהאפליקציה (8.12.2026, יישור האתר לאפליקציה – שלב א5; חוזה א0 סעיפים 1, 3, 6).
// למה בשרת האפליקציה (codebase default) ולא בשרת האתר: כאן כבר יש קריאת המוצרים בשני מצבי העסק (lib/tenant.js – legacy בשורש
// או b/{bizId}), מחיר האתר (web-price.js), הסניף ו"אזל" של דף הקישור (ord-web.js), וזיהוי מנהל האפליקציה (orders.who).
// firebase-admin קורא את מסד האפליקציה וכותב למסד האתר (site) באותו פרויקט – בלי חוקים בין המסדים ובלי עותק של הלוגיקה.
//
// הגדרות (מסד האפליקציה, בנתיב העסק): ordcfg/site = { cats: [catId], hide: [prodId], br: סניף|null, upd, by, last? }
//   cats – קטגוריות שמוצגות באתר (ברירת מחדל: אין – כל המוצרים מוסתרים). מוצר מוצג כשהקטגוריה או תת־הקטגוריה שלו ב-cats.
//   hide – מוצרים מוסתרים באתר. br – סניף המחיר והמלאי (null = הסניף הפעיל הראשון, כמו דף הקישור – webBr).
//   last – דוח הסנכרון האחרון (נכתב רק כשהשתנה). כתיבה: setSiteCfg (מנהל) והסנכרון בלבד. קריאה: siteCfgGet (מנהל) – אין קריאה מהלקוח.
// לאיזה עסק יש אתר: SITE_BIZ_ID בהגדרות הפונקציות (functions/.env.<פרויקט>). ריק = לאף עסק (כך בייצור כרגע). אותו עסק כמו שרת האתר.
// בלי ordcfg/site (מנהל עוד לא שמר) – הסנכרון לא עושה כלום, כדי שמוצרי אתר קיימים לא יוסתרו לפני שהמנהל בחר קטגוריות.
//
// מה נכתב באתר (site:/b/{bizId}/products/{id}) – רק המפה app (חוזה סעיף 3), ורק כשהחתימה h השתנתה:
//   app = { pid, name, barcode, sku, cat, price, out, hidden, at, h }
//   price  – webPrice: מחיר האתר (p/web) אם > 0, אחרת bp[br], אחרת price. כולל מע"מ.
//   out    – אין סניף מלאי עם q − r > 0 (outOf/stockBrs של דף הקישור). מוצר בלי q = לא מנוהל במלאי = במלאי.
//   hidden – on:false, או קטגוריה שלא ב-cats, או ב-hide, או מחיר לא חיובי (אי אפשר למכור בלי מחיר), או שהמוצר נמחק באפליקציה.
//   שדות שהאתר מנהל (תיאור, תמונות, צבעים, כשרות, unitsPerPack, active, pricePrivate…) – לא נוגעים בהם.
// קישור מוצר אתר קיים (בלי app) למוצר מוצג באפליקציה: אוטומטי רק לפי ברקוד, ורק כש-unitsPerPack === 1 (החלטה 8, 12.12.2026).
//   התאמה לפי מק"ט בלבד – הצעה למנהל (last.sug) עם "אשר קישור" / "דחה" (siteLinkDecide); עד האישור לא מקשרים ולא יוצרים מוצר אתר.
// החלטה 14 (12.12.2026): ריצה מלאה פעם ביום / ידנית / אחרי שינוי הגדרות; בין לבין – רק prod שה-upd שלהם השתנה (כל הכותבים בשרת מסמנים upd).
//   כמה מוצרי אתר לאותו מוצר, או כמה מוצרים לאותו מוצר אתר, או חבילה ≠ 1 – לא מקשרים, ונרשם בדוח (conf).
// מוצר מוצג באפליקציה בלי מוצר אתר – נוצר מוצר אתר מינימלי products/a_{pid} (פעם אחת; אחר כך רק app מתעדכן):
//   שם, מק"ט (של האפליקציה אם תקין ופנוי, אחרת A-{pid}), ברקוד (רק ספרות), pricePrivate = המחיר ביצירה (לתאימות – האתר מחייב לפי app.price),
//   קטגוריה: קטגוריית אתר באותו שם אם יש אחת כזו, אחרת נוצרת categories/a_{catId} (פעם אחת). פעיל, חבילה של 1, לא מוצר אפייה.
// מוצרים שמוסתרים באפליקציה לא נוצרים ולא מקושרים. מוצר מקושר שהוסתר – app.hidden = true (המוצר באתר לא נמחק).
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const { inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const W = require('./ord-web')._core;
const WP = require('./web-price')._core;

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const DB_RE = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const SKU_RE = /^[\p{L}\p{N}.-]{1,64}$/u; // כמו באתר (firebase/site/functions/lib/catalog.js)
const MAX_CATS = 500, MAX_HIDE = 5000, MAX_CONF = 50, CHUNK = 300, BATCH = 400;
const NOW_GAP = 20 * 1000; // "סנכרן עכשיו" – לכל היותר פעם ב-20 שניות
// החלטה 14: ריצה מלאה פעם ביום; בין לבין רק מוצרים שה-upd שלהם השתנה. מרווח ביטחון: upd נקבע לפני ה-commit של הכתיבה
const FULL_EVERY = 24 * 3600 * 1000, DELTA_MARGIN = 5 * 60 * 1000, DELTA_SAVE = 20, MAX_SKIP = 1000;
// החלטה 8: הצעות קישור לפי מק"ט (בדוח) וזוגות שנדחו (ordcfg/site.rej = ['pid|siteId'])
const MAX_SUG = 50, MAX_REJ = 2000;
const REJ_RE = /^[A-Za-z0-9_-]{1,40}\|[A-Za-z0-9_-]{1,64}$/;
const rejOf = (d) => (d && Array.isArray(d.rej) ? d.rej.filter((x) => typeof x === 'string' && REJ_RE.test(x)) : []);

const emulator = () => !!process.env.FIRESTORE_EMULATOR_HOST;
// העסק שיש לו אתר (ריק = אין)
function siteBiz() { const v = String(process.env.SITE_BIZ_ID || '').trim(); return T.BIZ_RE.test(v) ? v : ''; }
// מסד האתר: כמו firebase/site/functions/lib/siteDb.js – בענן 'site' (מסד האפליקציה חסום), באמולטור ברירת המחדל
function siteDbId() {
  const v = String(process.env.SITE_DB_ID || '').trim();
  if (!v) return emulator() ? '(default)' : 'site';
  if (v === '(default)') { if (!emulator()) throw new Error('SITE_DB_ID=(default) מותר רק באמולטור'); return v; }
  if (!DB_RE.test(v)) throw new Error('SITE_DB_ID לא תקין');
  return v;
}
function siteDb(bizId) { const id = siteDbId(); return T.prefixed(id === '(default)' ? getFirestore() : getFirestore(id), 'b/' + bizId + '/'); }

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && ID_RE.test(x)) : []);
function cfgOf(d) { d = d || {}; return { cats: ids(d.cats), hide: ids(d.hide), br: typeof d.br === 'string' && d.br ? d.br : null }; }
// הסניף בפועל: הסניף שנבחר אם הוא עדיין פעיל, אחרת ברירת המחדל של דף הקישור
function brOfCfg(cfg, brs) {
  if (!brs.length) return '_';
  return cfg.br && brs.some((b) => b.id === cfg.br && b.on !== false) ? cfg.br : W.brPick(brs);
}
const sig = (a) => crypto.createHash('sha1').update(JSON.stringify([a.pid, a.name, a.barcode, a.sku, a.cat, a.price, a.out, a.hidden])).digest('hex').slice(0, 16);
const r2 = (v) => Math.round(v * 100) / 100;
function keywords(name, catName, sku) { // כמו buildKeywords של האתר (בלי צבעים)
  const w = new Set();
  for (const s of [name, catName]) if (typeof s === 'string') for (const x of s.toLowerCase().split(/[\s,.;:()"'/\-–]+/)) if (x.length > 1) w.add(x);
  if (typeof sku === 'string') w.add(sku.toLowerCase());
  return [...w].slice(0, 50);
}

// ההקשר של ריצה אחת (הגדרות, סניף, "מוצג", חישוב app) – משותף לריצה מלאה, לריצת שינויים ולמוצר בודד (החלטה 9). null = אין ordcfg/site
async function ctxOf(b, now) {
  const db = T.prefixed(getFirestore(), b.prefix);
  const cs = await db.doc('ordcfg/site').get();
  if (!cs.exists) return null;
  const cfg = cfgOf(cs.data());
  const cats = new Set(cfg.cats), hide = new Set(cfg.hide);
  const brs = await W.brsOf(b.biz);
  const br = brOfCfg(cfg, brs);
  const main = await db.doc('ordcfg/main').get();
  const sb = W.stockBrs(brs, br, main);
  const shown = (p) => p.on !== false && !hide.has(p.id) && ((typeof p.cat === 'string' && cats.has(p.cat)) || (typeof p.sub === 'string' && cats.has(p.sub)));
  const appOf = (p, pw) => {
    const price = r2(Number(WP.webPrice(p, pw, br)) || 0);
    const a = {
      pid: p.id, name: str(p.name, 200), barcode: str(p.barcode, 32) || null, sku: str(p.sku, 64) || null,
      cat: typeof p.sub === 'string' && cats.has(p.sub) ? p.sub : (typeof p.cat === 'string' ? p.cat : null),
      price, out: W.outOf(p, sb), hidden: !shown(p) || !(price > 0) || !str(p.name, 200),
    };
    return Object.assign(a, { at: now, h: sig(a) });
  };
  // החלטה 14: חתימת ההקשר – שינוי בקטגוריות, בהסתרות, בסניף, בסניפי המלאי או בדחיות קישור ← הריצה הבאה מלאה
  const ctx = crypto.createHash('sha1').update(JSON.stringify([cfg.cats.slice().sort(), cfg.hide.slice().sort(), br, sb || null, rejOf(cs.data()).slice().sort()])).digest('hex').slice(0, 16);
  return { db, cs, cfg, cats, br, sb, shown, appOf, ctx, rej: new Set(rejOf(cs.data())) };
}
const pwOf = async (db, list) => { // מחיר האתר (p/web) למוצרים ברשימה
  const pw = new Map();
  for (let i = 0; i < list.length; i += CHUNK) {
    const part = list.slice(i, i + CHUNK);
    (await db.getAll(...part.map((p) => db.doc(`prod/${p.id}/p/web`)))).forEach((s, k) => { if (s.exists) pw.set(part[k].id, s.data()); });
  }
  return pw;
};
// מוצרי אתר שמקושרים למזהים האלה (app.pid) – בשאילתה (30 בכל פעם), בלי לקרוא את כל הקטלוג
async function linkedOf(sdb, pids) {
  const m = new Map();
  for (let i = 0; i < pids.length; i += 30) (await sdb.collection('products').where('app.pid', 'in', pids.slice(i, i + 30)).get()).forEach((d) => { if (!m.has(d.get('app.pid'))) m.set(d.get('app.pid'), d); });
  return m;
}
async function writeApps(sdb, upd) {
  for (let i = 0; i < upd.length; i += BATCH) {
    const bt = sdb.batch();
    for (const [ref, a] of upd.slice(i, i + BATCH)) bt.update(ref, { app: a });
    await bt.commit();
  }
}

// הסנכרון של עסק אחד. b = { biz, prefix }. מחזיר דוח. opt: { now?, manual?, full? }.
// החלטה 14 (12.12.2026): ריצה מלאה (כל prod וכל מוצרי האתר) – פעם ביום, בהרצה ידנית, כשההקשר השתנה (חתימת ctx), או כשמוצר מוצג
// שעוד לא מקושר השתנה (מוצר חדש / שעבר לקטגוריה מוצגת). אחרת – ריצת שינויים: רק prod שה-upd שלהם מאז הריצה הקודמת (פחות מרווח ביטחון).
async function syncBiz(b, opt) {
  const now = (opt && opt.now) || Date.now();
  const C = await ctxOf(b, now);
  if (!C) return { ok: false, reason: 'no-cfg' };
  const prev = C.cs.get('last') || null;
  const full = !!(opt && (opt.full || opt.manual)) || !prev || !Number.isFinite(prev.since) || prev.ctx !== C.ctx || !Number.isFinite(prev.fullAt) || now - prev.fullAt >= FULL_EVERY || now < prev.since
    || await bakSince(C.db, prev.since);
  if (!full) {
    const r = await deltaBiz(b, C, prev, now);
    if (!r.escalate) return r;
  }
  return fullBiz(b, C, prev, now, opt);
}

// סבב 2 (ליקוי 2): מחיקת מלאי ושחזור (orders.js wipeAll/restoreAll) מוחקים / מחזירים prod בלי upd חדש ← הריצה הבאה מלאה.
// stockBak: wAt (סוף המחיקה) / rAt (שחזור). קריאה של עד 3 מסמכים בריצת שינויים
async function bakSince(db, since) {
  const q = await db.collection('stockBak').orderBy('at', 'desc').limit(3).get();
  return q.docs.some((d) => Math.max(Number(d.get('wAt')) || 0, Number(d.get('rAt')) || 0) >= since - DELTA_MARGIN);
}

// ריצת שינויים: prod שהשתנו (upd) – עדכון app של המקושרים. מוצר מוצג שלא מקושר ולא ידוע (skip) ← { escalate } (ריצה מלאה)
async function deltaBiz(b, C, prev, now) {
  const qs = await C.db.collection('prod').where('upd', '>=', prev.since - DELTA_MARGIN).get();
  const P = qs.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));
  const sdb = siteDb(b.biz.bizId);
  const linked = P.length ? await linkedOf(sdb, P.map((p) => p.id)) : new Map();
  const pw = await pwOf(C.db, P);
  const skip = new Set(Array.isArray(prev.skip) ? prev.skip : []);
  const upd = [];
  for (const p of P) {
    const a = C.appOf(p, pw.get(p.id));
    const s = linked.get(p.id);
    if (!s) { if (!a.hidden && !skip.has(p.id)) return { escalate: true }; continue; }
    if ((s.get('app') || {}).h !== a.h) upd.push([s.ref, a]);
  }
  await writeApps(sdb, upd);
  const rep = Object.assign({}, prev, { ok: true, at: now, mode: 'delta', since: now, manual: false, n: Object.assign({}, prev.n || {}, { written: upd.length, read: P.length }) });
  // הדוח נשמר רק כשמשהו נכתב או כשנקראו הרבה מוצרים (כדי שהחלון הבא יתקצר). ריצה בלי שינוי – בלי שום כתיבה
  if (upd.length || P.length > DELTA_SAVE) await C.db.doc('ordcfg/site').set({ last: rep }, { merge: true });
  return rep;
}

async function fullBiz(b, C, prev, now, opt) {
  const { db, cats, br, appOf, shown } = C;
  const [ps, cs2] = await Promise.all([db.collection('prod').get(), db.collection('cat').get()]);
  const catName = new Map(cs2.docs.map((d) => [d.id, str(d.get('name'), 100)]));
  const catOrd = new Map(cs2.docs.map((d) => [d.id, Number.isInteger(d.get('ord')) && d.get('ord') >= 0 ? d.get('ord') : 0]));
  const P = ps.docs.map((d) => Object.assign({}, d.data(), { id: d.id }));

  const sdb = siteDb(b.biz.bizId);
  const [ss, sc] = await Promise.all([sdb.collection('products').get(), sdb.collection('categories').get()]);
  const byPid = new Map(); const free = [];
  for (const d of ss.docs) { const a = d.get('app'); if (a && typeof a === 'object' && typeof a.pid === 'string' && a.pid) byPid.set(a.pid, d); else free.push(d); }
  const usedSku = new Set(ss.docs.map((d) => d.get('sku')).filter((x) => typeof x === 'string'));

  // מחיר האתר – רק למוצרים שמוצגים או מקושרים
  const pw = await pwOf(db, P.filter((p) => shown(p) || byPid.has(p.id)));

  const rep = { ok: true, br, n: { prods: P.length, shown: 0, linked: 0, newLinks: 0, created: 0, cats: 0, written: 0, gone: 0, conf: 0, sug: 0 }, conf: [], sug: [] };
  const skip = new Set(); // מוצרים מוצגים שלא קושרו ולא נוצרו (התנגשות / הצעה / בלי קטגוריה) – ריצת שינויים לא מסלימה בגללם
  const conf = (p, why, extra) => { skip.add(p.id); rep.n.conf++; if (rep.conf.length < MAX_CONF) rep.conf.push(Object.assign({ pid: p.id, name: str(p.name, 80), why }, extra || {})); };
  const upd = []; // [ref, app]
  const seen = new Set();
  // 1. מוצרים שכבר מקושרים
  for (const p of P) {
    const s = byPid.get(p.id);
    if (!s) continue;
    seen.add(p.id); rep.n.linked++;
    const a = appOf(p, pw.get(p.id));
    if (!a.hidden) rep.n.shown++;
    if ((s.get('app') || {}).h !== a.h) upd.push([s.ref, a]);
  }
  // מוצר אתר שהמוצר שלו נמחק באפליקציה – מוסתר (שאר השדות נשארים)
  for (const [pid, s] of byPid) {
    if (seen.has(pid)) continue;
    rep.n.gone++;
    const old = s.get('app') || {};
    const a = { pid, name: str(old.name, 200), barcode: old.barcode || null, sku: old.sku || null, cat: old.cat || null, price: typeof old.price === 'number' ? old.price : 0, out: true, hidden: true };
    Object.assign(a, { at: now, h: sig(a) });
    if (old.h !== a.h) upd.push([s.ref, a]);
  }
  // 2. מוצרים מוצגים בלי קישור. החלטה 8 (12.12.2026): קישור אוטומטי רק לפי ברקוד (חבילה של 1). התאמה לפי מק"ט בלבד ← הצעה למנהל
  //    (rep.sug, "אשר קישור" / "דחה" – siteLinkDecide); עד האישור לא מקשרים ולא יוצרים מוצר אתר חדש. זוג שנדחה (rej) – כאילו אין התאמה
  const fBc = new Map(), fSku = new Map();
  const push = (m, k, d) => { if (!k) return; if (!m.has(k)) m.set(k, []); m.get(k).push(d); };
  for (const d of free) { push(fBc, typeof d.get('barcode') === 'string' ? d.get('barcode') : null, d); push(fSku, typeof d.get('sku') === 'string' ? d.get('sku') : null, d); }
  const prop = new Map(); // site id → [p]
  const create = [];
  for (const p of P) {
    if (byPid.has(p.id)) continue;
    const a = appOf(p, pw.get(p.id));
    if (a.hidden) continue;
    rep.n.shown++;
    let c = a.barcode ? (fBc.get(a.barcode) || []) : [];
    let by = 'barcode';
    if (!c.length && a.sku) { c = (fSku.get(a.sku) || []).filter((d) => !C.rej.has(p.id + '|' + d.id)); by = 'sku'; }
    if (c.length > 1) { conf(p, 'many-site', { by, site: c.slice(0, 5).map((d) => d.id) }); continue; }
    if (c.length === 1) {
      if (c[0].get('unitsPerPack') !== 1) { conf(p, 'pack', { by, site: [c[0].id] }); continue; }
      if (!prop.has(c[0].id)) prop.set(c[0].id, []);
      prop.get(c[0].id).push({ p, a, s: c[0], by });
      continue;
    }
    create.push({ p, a });
  }
  for (const L of prop.values()) {
    if (L.length > 1) { for (const x of L) conf(x.p, 'many-app', { by: x.by, site: [x.s.id] }); continue; }
    const x = L[0];
    if (x.by === 'sku') { // הצעה – לא מקשרים
      skip.add(x.p.id); rep.n.sug++;
      if (rep.sug.length < MAX_SUG) rep.sug.push({ pid: x.p.id, name: str(x.p.name, 80), site: x.s.id, sname: str(x.s.get('name'), 80), sku: x.a.sku });
      continue;
    }
    upd.push([x.s.ref, x.a]); rep.n.newLinks++;
  }
  // 3. כתיבת app (רק מה שהשתנה)
  await writeApps(sdb, upd);
  rep.n.written = upd.length;
  // 4. מוצרים חדשים באתר
  if (create.length) {
    const scByName = new Map();
    for (const d of sc.docs) { const nm = str(d.get('name'), 100); if (nm) scByName.set(nm, scByName.has(nm) ? null : d.id); }
    const scIds = new Set(sc.docs.map((d) => d.id));
    const catFor = async (catId) => {
      const nm = catName.get(catId) || '';
      if (nm && scByName.get(nm)) return scByName.get(nm);
      const id = 'a_' + catId;
      if (scIds.has(id)) return id;
      try { await sdb.doc('categories/' + id).create({ name: nm || 'קטגוריה', parentId: null, order: catOrd.get(catId) || 0, active: true, isBakingProduct: false, imagePath: null }); rep.n.cats++; } catch (e) { if (!(e && e.code === 6)) throw e; } // 6 = ALREADY_EXISTS
      scIds.add(id); if (nm) scByName.set(nm, id);
      return id;
    };
    for (const { p, a } of create) {
      const top = typeof p.cat === 'string' ? p.cat : null;
      if (!top) { conf(p, 'no-cat'); continue; }
      const categoryId = await catFor(top);
      let sku = a.sku && SKU_RE.test(a.sku) && !usedSku.has(a.sku) ? a.sku : 'A-' + p.id.replace(/_/g, '-');
      if (usedSku.has(sku)) sku = sku + '-' + crypto.createHash('sha1').update(p.id).digest('hex').slice(0, 6);
      usedSku.add(sku);
      const data = {
        name: a.name, description: null, categoryId, sku, barcode: a.barcode && /^\d{4,32}$/.test(a.barcode) ? a.barcode : null,
        pricePrivate: a.price, unitsPerPack: 1, isBakingProduct: false, kashrut: null, allergens: [], leadTimeHoursOverride: null,
        deliveryAllowed: true, inTableEditor: false, relatedIds: [], complementIds: [], active: true, sortOrder: 0,
        keywords: keywords(a.name, catName.get(top), sku), colorSummary: [], soldOutAll: false, app: a,
      };
      try { await sdb.doc('products/a_' + p.id).create(data); rep.n.created++; } catch (e) { if (!(e && e.code === 6)) throw e; }
    }
  }
  // 5. הדוח – בריצה מלאה תמיד נשמר (כולל since / fullAt / ctx / skip לריצות השינויים שאחריה). ריצה מלאה היא פעם ביום, ידנית, או אחרי שינוי
  const sk = [...skip];
  Object.assign(rep, { mode: 'full', since: now, fullAt: now, ctx: C.ctx, skip: sk.length <= MAX_SKIP ? sk : sk.slice(0, MAX_SKIP) });
  await db.doc('ordcfg/site').set({ last: Object.assign({ at: now }, rep, { manual: !!(opt && opt.manual) }) }, { merge: true });
  return Object.assign({ at: now }, rep);
}

// החלטה 9 (12.12.2026): עדכון מיידי של app למוצר אחד (אחרי setWebPrice). אותו חישוב כמו בסנכרון. מוצר שלא מקושר – כלום (הסנכרון ייצור/יקשר)
async function syncProd(b, pid) {
  const C = await ctxOf(b, Date.now());
  if (!C) return { ok: false, skip: 'no-cfg' };
  const sdb = siteDb(b.biz.bizId);
  const s = (await linkedOf(sdb, [pid])).get(pid);
  if (!s) return { ok: false, skip: 'not-linked' };
  const ps = await C.db.doc('prod/' + pid).get();
  if (!ps.exists) return { ok: false, skip: 'no-prod' };
  const p = Object.assign({}, ps.data(), { id: pid });
  const a = C.appOf(p, (await pwOf(C.db, [p])).get(pid));
  if ((s.get('app') || {}).h === a.h) return { ok: true, same: true };
  await s.ref.update({ app: a });
  return { ok: true, price: a.price };
}

const bOf = (biz) => ({ biz, prefix: T.bizPrefix(biz) });
const inB = (b, fn) => T.runInBiz({ bizId: b.biz.bizId, prefix: b.prefix, biz: b.biz }, fn);

async function mgrSite(request) {
  const w = await O.who(request);
  if (w.role !== 'manager') throw O.deny('manager-only', 'רק מנהל יכול לנהל את קטלוג האתר');
  return w;
}
const siteOn = (w) => !!siteBiz() && w.bizId === siteBiz();
const noSite = () => O.pre('no-site', 'לעסק הזה אין אתר חנות מחובר');

// siteCfgGet() – מנהל. { site: bool, cfg: {cats,hide,br}|null, brDef, last }
async function siteCfgGet(request) {
  const w = await mgrSite(request);
  inputObject(request);
  if (!siteOn(w)) return { site: false };
  const s = await T.tdb().doc('ordcfg/site').get();
  const brDef = await WP.webBr(w.biz);
  const errs = (await require('./site-ord')._core.errsOf().catch(() => [])) // א6 (סבב 1): הזמנות אתר ששולמו ולא נכנסו לתור – עם "נסה שוב" (siteOrdRetry)
    .concat(await require('./site-st')._core.errsOf(w.bizId).catch(() => [])); // א7: עדכוני סטטוס לאתר שלא הושלמו (k:'st')
  const last = (s.exists && s.get('last')) || null;
  if (last) delete last.skip; // רשימה פנימית של ריצת השינויים – לא נשלחת למסך
  return { site: true, cfg: s.exists ? cfgOf(s.data()) : null, brDef, last, errs };
}

// setSiteCfg({ cats?, hide?, br? }) – מנהל. שדה שלא נשלח לא משתנה. br: null = ברירת המחדל (הסניף הפעיל הראשון)
async function setSiteCfg(request) {
  const w = await mgrSite(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['cats', 'hide', 'br']);
  if (!siteOn(w)) throw noSite();
  if (!Object.keys(input).length) throw O.bad('bad-site', 'אין מה לשמור');
  const db = T.tdb();
  const out = {};
  const list = (v, max, label) => {
    if (!Array.isArray(v) || v.length > max) throw O.bad('bad-site', `${label}: רשימה לא תקינה (עד ${max})`);
    for (const x of v) if (typeof x !== 'string' || !ID_RE.test(x)) throw O.bad('bad-site', `${label}: מזהה לא תקין`);
    return [...new Set(v)];
  };
  if (input.cats !== undefined) {
    out.cats = list(input.cats, MAX_CATS, 'קטגוריות');
    if (out.cats.length) {
      const ex = new Set((await db.collection('cat').get()).docs.map((d) => d.id));
      const bad = out.cats.find((c) => !ex.has(c));
      if (bad) throw O.bad('bad-cat', 'קטגוריה לא קיימת: ' + bad.slice(0, 40));
    }
  }
  if (input.hide !== undefined) out.hide = list(input.hide, MAX_HIDE, 'מוצרים מוסתרים');
  if (input.br !== undefined) {
    if (input.br === null || input.br === '') out.br = null;
    else if (!w.branches.length) { if (input.br !== '_') throw O.bad('bad-br', 'בעסק אין סניפים'); out.br = null; }
    else if (typeof input.br !== 'string' || !w.activeBr.includes(input.br)) throw O.bad('bad-br', 'סניף מחיר: בחרו סניף פעיל');
    else out.br = input.br;
  }
  const now = Date.now();
  await db.doc('ordcfg/site').set(Object.assign({}, out, { upd: now, by: w.uid }), { merge: true });
  if (w.biz.exists) await getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: now, act: 'setSiteCfg', note: Object.entries(out).map(([k, v]) => k + '=' + (Array.isArray(v) ? v.length : v)).join(';').slice(0, 500) });
  const s = await db.doc('ordcfg/site').get();
  return { ok: true, cfg: cfgOf(s.data()) };
}

// החלטה 8 (12.12.2026): siteLinkDecide({ pid, site, ok }) – מנהל. הצעת קישור לפי מק"ט (last.sug):
//   ok:true  – "אשר קישור": בודקים שוב (בטרנזקציה במסד האתר) שמוצר האתר קיים, לא מקושר, חבילה של 1, אותו מק"ט, ושאין מוצר אתר אחר שמקושר
//              לאותו מוצר; המוצר באפליקציה קיים ומוצג. ואז נכתב רק app (כמו בסנכרון).
//   ok:false – "דחה": הזוג נשמר ב-ordcfg/site.rej, לא מוצע שוב, והמוצר יקבל מוצר אתר משלו בסנכרון הבא (כמו מוצר בלי התאמה).
//   בשני המקרים ההצעה יורדת מהרשימה (last.sug). מחזיר { ok, linked?|rejected?, sug }.
async function siteLinkDecide(request) {
  const w = await mgrSite(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['pid', 'site', 'ok']);
  if (!siteOn(w)) throw noSite();
  if (typeof input.pid !== 'string' || !ID_RE.test(input.pid) || typeof input.site !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.site) || typeof input.ok !== 'boolean') throw O.bad('bad-link', 'בקשה לא תקינה');
  const { pid, site } = input;
  const sc = T.scope();
  const b = { biz: w.biz, prefix: (sc && sc.prefix) || '' };
  const db = T.tdb();
  const C = await ctxOf(b, Date.now());
  if (!C) throw O.pre('no-cfg', 'שמרו קודם את הגדרות האתר (קטגוריות)');
  const now = Date.now();
  const dropSug = async () => {
    const last = C.cs.get('last');
    if (!last || !Array.isArray(last.sug)) return [];
    const sug = last.sug.filter((x) => !(x && x.pid === pid && x.site === site));
    if (sug.length !== last.sug.length) await db.doc('ordcfg/site').set({ last: { sug, n: Object.assign({}, last.n || {}, { sug: Math.max(0, ((last.n && last.n.sug) || 0) - 1) }) } }, { merge: true });
    return sug;
  };
  const audit = (act) => (w.biz.exists ? getFirestore().collection(`b/${w.bizId}/audit`).add({ by: w.uid, t: now, act, note: (pid + '→' + site).slice(0, 200) }) : null);
  if (!input.ok) {
    const cur = rejOf(C.cs.data());
    const k = pid + '|' + site;
    if (!cur.includes(k)) {
      if (cur.length >= MAX_REJ) throw O.bad('too-many', 'יותר מדי דחיות שמורות');
      await db.doc('ordcfg/site').set({ rej: FieldValue.arrayUnion(k), upd: now, by: w.uid }, { merge: true });
    }
    await audit('siteLinkReject');
    return { ok: true, rejected: true, sug: await dropSug() };
  }
  const ps = await db.doc('prod/' + pid).get();
  if (!ps.exists) throw new HttpsError('not-found', 'המוצר לא נמצא באפליקציה', { reason: 'no-prod' });
  const p = Object.assign({}, ps.data(), { id: pid });
  const a = C.appOf(p, (await pwOf(db, [p])).get(pid));
  if (a.hidden) throw O.pre('not-shown', 'המוצר לא מוצג באתר (קטגוריה כבויה, מוסתר או בלי מחיר)');
  const sdb = siteDb(w.bizId);
  const sref = sdb.doc('products/' + site);
  await sdb.runTransaction(async (tx) => {
    const [s, q] = await Promise.all([tx.get(sref), tx.get(sdb.collection('products').where('app.pid', '==', pid).limit(1))]);
    if (!s.exists) throw new HttpsError('not-found', 'המוצר לא נמצא באתר', { reason: 'no-site-prod' });
    const sa = s.get('app');
    if (sa && typeof sa === 'object' && sa.pid) throw O.pre('linked', 'המוצר באתר כבר מקושר');
    if (!q.empty) throw O.pre('linked', 'המוצר באפליקציה כבר מקושר למוצר אחר באתר');
    if (s.get('unitsPerPack') !== 1) throw O.pre('pack', 'במוצר באתר יש כמה יחידות בחבילה – אי אפשר לקשר');
    if (!a.sku || s.get('sku') !== a.sku) throw O.pre('sku-changed', 'המק"ט השתנה מאז ההצעה – לא קושר');
    tx.update(sref, { app: a });
  });
  await audit('siteLinkApprove');
  return { ok: true, linked: true, sug: await dropSug() };
}

// siteCatSyncNow() – מנהל. מריץ את הסנכרון עכשיו ומחזיר את הדוח
async function siteCatSyncNow(request) {
  const w = await mgrSite(request);
  inputObject(request);
  if (!siteOn(w)) throw noSite();
  const s = await T.tdb().doc('ordcfg/site').get();
  if (!s.exists) throw O.pre('no-cfg', 'שמרו קודם את הגדרות האתר (קטגוריות)');
  const last = s.get('last');
  if (last && last.manual && typeof last.at === 'number' && Date.now() - last.at < NOW_GAP) throw new HttpsError('resource-exhausted', 'הסנכרון רץ ממש עכשיו. נסו שוב בעוד רגע.', { reason: 'too-soon' });
  const sc = T.scope();
  return syncBiz({ biz: w.biz, prefix: (sc && sc.prefix) || '' }, { manual: true });
}

// המתוזמנת: כל 30 דקות, רק לעסק שיש לו אתר, פעיל, עם תוספת ההזמנות
async function tick(opt) {
  const id = siteBiz();
  if (!id) return { ok: false, reason: 'no-site' };
  const biz = await T.loadBiz(id);
  if (!biz || biz.status !== 'active' || !biz.features || biz.features.orders !== true) return { ok: false, reason: 'biz-off' };
  const b = bOf(biz);
  const r = await inB(b, () => syncBiz(b, opt));
  // א6 (סבב 1): ניסיון חוזר להזמנות אתר שלא נכנסו לתור (siteerr) – באותה ריצה, בלי לשנות את דוח הסנכרון
  try { await require('./site-ord')._core.retryAll(id); } catch (e) { logger.warn('siteCatSync: site order retry failed', { name: e && e.name, code: e && e.code }); }
  try { await require('./site-st')._core.pokeAll(id); } catch (e) { logger.warn('siteCatSync: site status retry failed', { name: e && e.name, code: e && e.code }); } // א7
  return r;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`site-cat: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.siteCfgGet = onCall({}, wrap('siteCfgGet', siteCfgGet));
exports.setSiteCfg = onCall({}, wrap('setSiteCfg', setSiteCfg));
exports.siteLinkDecide = onCall({}, wrap('siteLinkDecide', siteLinkDecide));
exports.siteCatSyncNow = onCall({ timeoutSeconds: 300, memory: '512MiB' }, wrap('siteCatSyncNow', siteCatSyncNow));
exports.siteCatSync = onSchedule({ region: LEGACY_REGION, schedule: 'every 30 minutes', timeZone: 'Asia/Jerusalem', timeoutSeconds: 300, memory: '512MiB' }, async () => {
  try { const r = await tick(); logger.info('siteCatSync', { ok: r.ok, reason: r.reason, n: r.n }); } catch (e) { logger.error('siteCatSync failed', { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) }); }
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { syncBiz, syncProd, ctxOf, siteLinkDecide, tick, siteBiz, siteDbId, siteDb, cfgOf, brOfCfg, sig, setSiteCfg, siteCfgGet, siteCatSyncNow } });
