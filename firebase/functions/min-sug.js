'use strict';
// הצעת כמות מינימום לפי קצב מכירות (אליאקספרס סבב 1, שלב G2 – 21.12.2026). המנהל רואה הצעות ומאשר כל אחת (או כמה יחד).
// החישוב (lib/stock-min.js – sugOf / addQty / addSite): מכירות בקופה ב-30 הימים האחרונים לסניף (possale, בלי void)
//   + הזמנות מחנות האינטרנט (ord עם src:'site', לפי ord.at, בלי מבוטלות – גם הן מורידות מלאי; תוספת 21.12.2026) פחות החזרות (posret),
//   × זמן הגעה מהגדרות אליאקספרס (aexcfg/main.lead, ברירת מחדל 20 יום) + 20% ביטחון, מעוגל למעלה.
// השדה שנכתב באישור: prod.minQ[br] בלבד (FieldPath) – השדה הראשון ש-minOf קורא (minQ[br] ← min[br] ← min['*'] ← minQ['_']),
//   אותו שדה של "מלאי מינימום" בעריכת מוצר בקופה (posProdSave). שאר השדות במוצר (כולל min של רכש מספקים ו-minQ של סניפים אחרים) לא משתנים.
//   יומן: שורה ב-stockLog { why:'prod', delta:0, ref:'minsug', note: 'רף מינימום (הצעה לפי מכירות): ישן → חדש' } – כמו poMin.
//   אחרי השמירה – closeSafe: התראת מלאי חסר פתוחה שהמלאי שלה כבר מעל הרף החדש נסגרת (כמו בעריכת מוצר).
// פונקציות (onCall), מנהל בלבד:
//   aexMinSug({ br? }) → { br, lead, days, safe, L:[{ pid, n, q, min, minQ, sold, web, ret, net, sug }], hid, cut, at }
//     רק מוצרים פעילים עם מעקב מלאי, עם מכירות נטו > 0, שההצעה שונה מהרף בפועל, ושלא נדחו ב-30 הימים האחרונים (hid = כמה הוסתרו).
//     sold = קופה, web = אתר, net = sold + web − ret. בלי כתיבה למסד.
//   aexMinSet({ br?, L:[{ pid, min }] }) → { ok, n, same, miss } – 1 עד 100 מוצרים, min מספר שלם 1–1,000,000 (המנהל רשאי לתקן את ההצעה).
//   aexMinSet({ br?, op:'rej', L:[{ pid, sug? }] }) → { ok, n, miss, until } – "דחה": minsugx/{pid}_{br} (lib/stock-min.js REJ_DAYS = 30 יום),
//     יומן: שורה ב-stockLog { why:'prod', delta:0, ref:'minsugx', note:'הצעת מינימום נדחתה ל-30 יום …' }. המוצר עצמו לא משתנה.
// שדה חדש אין. אוסף חדש: minsugx – רק השרת; בחוקים אין לו match, ולכן הוא סגור לאפליקציה (הכלל האחרון).

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldPath } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { onCall } = require('./lib/region');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const O = require('./orders')._core;
const X = require('./aex')._core;
const SM = require('./lib/stock-min');

const { bad, deny } = O;
const DAY = 86400000;
const DOC_MAX = 20000; // מסמכי מכירה / החזרה בחלון (מעבר לזה – cut:true, החישוב על החלק שנקרא)
const PROD_MAX = 500; // מוצרים שנבדקים (הנמכרים ביותר קודם)
const SET_MAX = 100;
const isInt = (v) => typeof v === 'number' && Number.isInteger(v);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

async function who(request) {
  const w = await requireStaff(request, {});
  if (w.role !== 'manager') throw deny('manager-only', 'הפעולה מותרת למנהל בלבד');
  await O.withBr(w);
  if (!w.name) w.name = 'מנהל';
  return w;
}
const brIn = (w, v) => O.brOf(w, v); // עסק בלי סניפים: ריק / '_' ← '_'. יש סניפים: חובה סניף פעיל

// =====================================================================================
async function aexMinSug(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['br']);
  const br = brIn(w, input.br);
  const db = T.tdb();
  const now = Date.now(), since = now - SM.SUG_DAYS * DAY;
  const [cs, ss, rs, os] = await Promise.all([
    db.doc('aexcfg/main').get(),
    db.collection('possale').where('at', '>=', since).select('br', 'lines', 'st').limit(DOC_MAX).get(),
    db.collection('posret').where('at', '>=', since).select('br', 'lines').limit(DOC_MAX).get(),
    db.collection('ord').where('at', '>=', since).select('src', 'br', 'items', 'status').limit(DOC_MAX).get(), // שדה יחיד – בלי אינדקס מורכב
  ]);
  const lead = X.cfgOf(cs.exists ? cs.data() : null).lead;
  const sold = SM.addQty({}, ss.docs.map((d) => d.data()), br, 1);
  const ret = SM.addQty({}, rs.docs.map((d) => d.data()), br, 1);
  const web = SM.addSite({}, os.docs.map((d) => d.data()), br);
  const netOf = (p) => (sold[p] || 0) + (web[p] || 0) - (ret[p] || 0);
  const pids = [...new Set([...Object.keys(sold), ...Object.keys(web)])].filter((p) => netOf(p) > 0).sort((a, b) => netOf(b) - netOf(a));
  const ids = pids.slice(0, PROD_MAX);
  const L = [];
  let hid = 0;
  for (let i = 0; i < ids.length; i += 300) {
    const part = ids.slice(i, i + 300);
    const ps = await db.getAll(...part.map((p) => db.doc('prod/' + p)));
    const xs = await db.getAll(...part.map((p) => db.doc('minsugx/' + SM.rejId(p, br))));
    ps.forEach((s, k) => {
      if (!s.exists) return;
      const p = s.data();
      if (p.on === false || p.track === false) return;
      const pid = part[k], net = Math.round(netOf(pid) * 1000) / 1000;
      const sug = SM.sugOf(net, SM.SUG_DAYS, lead, SM.SUG_SAFE);
      const min = SM.minOf(p, br);
      if (sug == null || sug === min) return;
      if (SM.rejOn(xs[k].exists ? xs[k].data() : null, now)) { hid++; return; }
      const mq = obj(p.minQ)[br];
      L.push({ pid, n: String(p.name || '').slice(0, 80), q: SM.qOf(p, br), min, minQ: typeof mq === 'number' ? mq : null, sold: sold[pid] || 0, web: web[pid] || 0, ret: ret[pid] || 0, net, sug });
    });
  }
  L.sort((a, b) => a.n.localeCompare(b.n, 'he'));
  return { br, lead, days: SM.SUG_DAYS, safe: SM.SUG_SAFE, L, hid, cut: ss.size >= DOC_MAX || rs.size >= DOC_MAX || os.size >= DOC_MAX || pids.length > PROD_MAX, at: now };
}

// =====================================================================================
async function aexMinSet(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['br', 'L', 'op']);
  if (input.op !== undefined && input.op !== 'rej') throw bad('bad-op', 'פעולה לא מוכרת');
  const br = brIn(w, input.br);
  if (input.op === 'rej') return rej(w, br, input.L);
  if (!Array.isArray(input.L) || !input.L.length || input.L.length > SET_MAX) throw bad('bad-lines', `בחרו 1 עד ${SET_MAX} מוצרים`);
  const want = new Map();
  for (const x of input.L) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-line', 'שורה לא תקינה');
    O.onlyKeys(x, ['pid', 'min'], 'שורה');
    const pid = O.idOf(x.pid, 'מוצר');
    if (!isInt(x.min) || x.min < 1 || x.min > SM.SUG_MAX) throw bad('bad-min', 'כמות מינימום: מספר שלם 1 עד 1,000,000');
    want.set(pid, x.min);
  }
  const db = T.tdb();
  const ids = [...want.keys()];
  const refs = ids.map((p) => db.doc('prod/' + p));
  const res = await db.runTransaction(async (tx) => {
    const ps = await tx.getAll(...refs);
    const r = { n: 0, same: 0, miss: 0, done: [] };
    const now = Date.now();
    ps.forEach((s, i) => {
      if (!s.exists) { r.miss++; return; }
      const v = want.get(ids[i]);
      const old = obj(s.get('minQ'))[br];
      if (old === v) { r.same++; return; }
      tx.update(refs[i], new FieldPath('minQ', br), v);
      tx.set(O.stockRef(db), { prod: ids[i], name: String(s.get('name') || '').slice(0, 80), br, delta: 0, why: 'prod', ref: 'minsug',
        note: `רף מינימום (הצעה לפי מכירות): ${typeof old === 'number' ? old : '—'} → ${v}`, by: w.uid, at: now });
      r.n++; r.done.push(ids[i]);
    });
    return r;
  });
  if (res.done.length) await SM.closeSafe(db, res.done, br, 'minsug');
  return { ok: true, br, n: res.n, same: res.same, miss: res.miss };
}

// "דחה" (op:'rej'): minsugx/{pid}_{br} עד עכשיו + 30 יום (דחייה חוזרת מאריכה). רק מוצר קיים; יומן ב-stockLog. המוצר לא משתנה.
async function rej(w, br, L) {
  if (!Array.isArray(L) || !L.length || L.length > SET_MAX) throw bad('bad-lines', `בחרו 1 עד ${SET_MAX} מוצרים`);
  const want = new Map();
  for (const x of L) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw bad('bad-line', 'שורה לא תקינה');
    O.onlyKeys(x, ['pid', 'sug'], 'שורה');
    const pid = O.idOf(x.pid, 'מוצר');
    if (x.sug !== undefined && (!isInt(x.sug) || x.sug < 1 || x.sug > SM.SUG_MAX)) throw bad('bad-sug', 'הצעה: מספר שלם 1 עד 1,000,000');
    want.set(pid, x.sug);
  }
  const db = T.tdb();
  const ids = [...want.keys()];
  const now = Date.now(), until = now + SM.REJ_DAYS * DAY;
  const r = await db.runTransaction(async (tx) => {
    const ps = await tx.getAll(...ids.map((p) => db.doc('prod/' + p)));
    const o = { n: 0, miss: 0 };
    ps.forEach((s, i) => {
      if (!s.exists) { o.miss++; return; }
      const pid = ids[i], sug = want.get(pid);
      tx.set(db.doc('minsugx/' + SM.rejId(pid, br)), Object.assign({ pid, br, at: now, until, by: w.uid, byName: String(w.name || '').slice(0, 60) }, sug !== undefined ? { sug } : {}));
      tx.set(O.stockRef(db), { prod: pid, name: String(s.get('name') || '').slice(0, 80), br, delta: 0, why: 'prod', ref: 'minsugx',
        note: `הצעת מינימום נדחתה ל-${SM.REJ_DAYS} יום${sug !== undefined ? ` (הוצע ${sug})` : ''}`, by: w.uid, at: now });
      o.n++;
    });
    return o;
  });
  return { ok: true, br, n: r.n, miss: r.miss, until };
}

const FNS = { aexMinSug, aexMinSet };
const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`minsug: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
for (const [k, fn] of Object.entries(FNS)) exports[k] = onCall({ memory: '512MiB', timeoutSeconds: 120 }, wrap(k, fn));
Object.defineProperty(exports, '_core', { enumerable: false, value: Object.assign({ DOC_MAX, PROD_MAX, SET_MAX }, FNS) });
