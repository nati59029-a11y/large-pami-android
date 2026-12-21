'use strict';
// הצעת כמות מינימום לפי קצב מכירות (אליאקספרס סבב 1, שלב G2 – 21.12.2026). המנהל רואה הצעות ומאשר כל אחת (או כמה יחד).
// החישוב (lib/stock-min.js – sugOf / addQty): מכירות בקופה ב-30 הימים האחרונים לסניף (possale, בלי void) פחות החזרות (posret),
//   × זמן הגעה מהגדרות אליאקספרס (aexcfg/main.lead, ברירת מחדל 20 יום) + 20% ביטחון, מעוגל למעלה.
// השדה שנכתב באישור: prod.minQ[br] בלבד (FieldPath) – השדה הראשון ש-minOf קורא (minQ[br] ← min[br] ← min['*'] ← minQ['_']),
//   אותו שדה של "מלאי מינימום" בעריכת מוצר בקופה (posProdSave). שאר השדות במוצר (כולל min של רכש מספקים ו-minQ של סניפים אחרים) לא משתנים.
//   יומן: שורה ב-stockLog { why:'prod', delta:0, ref:'minsug', note: 'רף מינימום (הצעה לפי מכירות): ישן → חדש' } – כמו poMin.
//   אחרי השמירה – closeSafe: התראת מלאי חסר פתוחה שהמלאי שלה כבר מעל הרף החדש נסגרת (כמו בעריכת מוצר).
// פונקציות (onCall), מנהל בלבד:
//   aexMinSug({ br? }) → { br, lead, days, safe, L:[{ pid, n, q, min, minQ, sold, ret, net, sug }], cut, at }
//     רק מוצרים פעילים עם מעקב מלאי, עם מכירות נטו > 0, שההצעה שונה מהרף בפועל. בלי כתיבה למסד.
//   aexMinSet({ br?, L:[{ pid, min }] }) → { ok, n, same, miss } – 1 עד 100 מוצרים, min מספר שלם 1–1,000,000 (המנהל רשאי לתקן את ההצעה).
// בלי שדה חדש ובלי אוסף חדש: אין שינוי בחוקים.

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
  const [cs, ss, rs] = await Promise.all([
    db.doc('aexcfg/main').get(),
    db.collection('possale').where('at', '>=', since).select('br', 'lines', 'st').limit(DOC_MAX).get(),
    db.collection('posret').where('at', '>=', since).select('br', 'lines').limit(DOC_MAX).get(),
  ]);
  const lead = X.cfgOf(cs.exists ? cs.data() : null).lead;
  const sold = SM.addQty({}, ss.docs.map((d) => d.data()), br, 1);
  const ret = SM.addQty({}, rs.docs.map((d) => d.data()), br, 1);
  const pids = Object.keys(sold).filter((p) => (sold[p] - (ret[p] || 0)) > 0).sort((a, b) => (sold[b] - (ret[b] || 0)) - (sold[a] - (ret[a] || 0)));
  const ids = pids.slice(0, PROD_MAX);
  const L = [];
  for (let i = 0; i < ids.length; i += 300) {
    const part = ids.slice(i, i + 300);
    const ps = await db.getAll(...part.map((p) => db.doc('prod/' + p)));
    ps.forEach((s, k) => {
      if (!s.exists) return;
      const p = s.data();
      if (p.on === false || p.track === false) return;
      const pid = part[k], net = Math.round((sold[pid] - (ret[pid] || 0)) * 1000) / 1000;
      const sug = SM.sugOf(net, SM.SUG_DAYS, lead, SM.SUG_SAFE);
      const min = SM.minOf(p, br);
      if (sug == null || sug === min) return;
      const mq = obj(p.minQ)[br];
      L.push({ pid, n: String(p.name || '').slice(0, 80), q: SM.qOf(p, br), min, minQ: typeof mq === 'number' ? mq : null, sold: sold[pid], ret: ret[pid] || 0, net, sug });
    });
  }
  L.sort((a, b) => a.n.localeCompare(b.n, 'he'));
  return { br, lead, days: SM.SUG_DAYS, safe: SM.SUG_SAFE, L, cut: ss.size >= DOC_MAX || rs.size >= DOC_MAX || pids.length > PROD_MAX, at: now };
}

// =====================================================================================
async function aexMinSet(request) {
  const w = await who(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['br', 'L']);
  const br = brIn(w, input.br);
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
