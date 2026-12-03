'use strict';
// עמלות עובדים (פרק 11 באפיון, 3.12.2026). כל הנתיבים תחת b/{bizId}/ (T.tdb()). כל כתיבה רק כאן; האוספים החדשים סגורים בחוקים (ברירת מחדל),
// הקריאה מהאפליקציה – רק דרך הפונקציות. בלי שינוי בהזמנות עצמן ובלי מיגרציה: הזמנה בלי עמלה – כמו קודם.
//
//   commcfg/main  { cond:'paid'|'done'|'ok', fx?, ps?, pp?, pb?, pg?, nb?, cb?, tiers?:[{ t, b?, p? }], emp?:{ <uid>: { אותם שדות בלי cond } }, st, upd, by }
//                 fx – ₪ קבוע להזמנה; ps – % מהמכירות לפני מע"מ; pp / pb – % ללקוח פרטי / עסקי (גובר על ps כשמוגדר; עסקי = הזמנה עם vm:'ex');
//                 pg – % מהרווח הגולמי (אותה נוסחה של ordProfit – lib/ord-profit.js); nb – ₪ על לקוח חדש (ההזמנה הראשונה של הלקוח שלא בוטלה);
//                 cb – % מהמכירות לפני מע"מ, בונוס גבייה – רק כשההזמנה שולמה; tiers – מדרגות לפי יעד חודשי של מכירות לפני מע"מ:
//                 המדרגה הגבוהה שהושגה – b (₪) ו/או p (% מכל מכירות החודש). נכתבת בסגירת החודש בלבד.
//                 cond – מתי העמלה נצברת: paid (ברירת מחדל – ההזמנה שולמה), done (סופקה), ok (אושרה: עברה את "חדשה" ולא בוטלה).
//                 st – מאיזה רגע הצבירה מתחילה (תחילת החודש שבו נשמרו ההגדרות לראשונה).
//   commcfg/sync  { o, c } – הסמן של הסנכרון (upd אחרון של הזמנה / מסמך זיכוי שעובד)
//   cmo/{ordId}   { u, un, amt, b, r:{ השיעורים שהוקפאו בצבירה הראשונה }, no, at, upd } – מה נצבר עד עכשיו להזמנה (אגורות), ולמי
//   cmu/{ordId}   { u, un, by, at } – עובד מזוכה שמנהל קבע (ברירת מחדל: מי שיצר את ההזמנה – ord.by)
//   cml/{auto}    { m:'YYYY-MM', u, un, k:'ord'|'tier', ord?, no?, amt, b, why, at } – שורות העמלה. amt / b באגורות (b – מכירות לפני מע"מ, להתקדמות ליעד).
//                 שורה לא נמחקת ולא משתנה: שינוי (ביטול, זיכוי, ביטול "שולם", החלפת עובד) – שורת תיקון (גם שלילית) בחודש הפתוח הנוכחי.
//   cmm/{YYYY-MM} { cl:true, at, by, tot } – חודש סגור. אחרי הסגירה לא נכתבות אליו שורות; תיקון הולך לחודש הפתוח הבא.
// הסנכרון (sync) רץ בכל קריאה לדוח / למסך העובד / לסגירה: הזמנות וזיכויים שהשתנו מאז הסמן, עד SYNC_MAX בכל פעם, בטרנזקציה לכל קבוצה.
// הרשאות: הגדרות, דוח, סגירה והחלפת עובד – מנהל. עובד – רק השורות שלו וההתקדמות שלו (commMine).

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region');
const logger = require('firebase-functions/logger');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const { profitOf } = require('./lib/ord-profit');
const AC = require('./lib/ar-calc');
const O = require('./orders')._core;

const { bad, deny, pre } = O;
const CONDS = ['paid', 'done', 'ok'];
const RK = ['fx', 'ps', 'pp', 'pb', 'pg', 'nb', 'cb'];
const M_RE = /^20\d\d-(0[1-9]|1[0-2])$/;
const MAX_TIERS = 10, MAX_EMP = 200, SYNC_MAX = 300, MAX_LINES = 3000;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const ag = (x) => Math.round(x) / 100;
const ilMonth = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
const nextM = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`; };
const mStart = (m) => require('./lib/ord-profit').ilDayStart(m + '-01');

async function staff(request) { return O.withBr(await requireStaff(request, { feature: 'orders' })); }
async function mgrW(request) { const w = await staff(request); if (w.role !== 'manager') throw deny('manager-only', 'הפעולה מותרת למנהל בלבד'); return w; }

// ---------- הגדרות ----------
function num(v, label, max) {
  if (v == null || v === '') return null;
  if (!isNum(v) || v < 0 || v > max) throw bad('bad-rate', `${label}: מספר בין 0 ל-${max}`);
  return Math.round(v * 100) / 100;
}
const LBL = { fx: 'עמלה קבועה להזמנה', ps: 'אחוז מהמכירות', pp: 'אחוז ללקוח פרטי', pb: 'אחוז ללקוח עסקי', pg: 'אחוז מהרווח הגולמי', nb: 'בונוס לקוח חדש', cb: 'בונוס גבייה' };
const MAXV = { fx: 10000, ps: 100, pp: 100, pb: 100, pg: 100, nb: 10000, cb: 100 };
function rates(v, label) {
  if (v == null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw bad('bad-cfg', 'הגדרות לא תקינות');
  O.onlyKeys(v, RK.concat(['tiers']), label);
  const o = {};
  for (const k of RK) { const x = num(v[k], LBL[k], MAXV[k]); if (x != null) o[k] = x; }
  if (v.tiers != null) {
    if (!Array.isArray(v.tiers) || v.tiers.length > MAX_TIERS) throw bad('bad-tiers', `עד ${MAX_TIERS} מדרגות`);
    const ts = v.tiers.map((x) => {
      if (!x || typeof x !== 'object') throw bad('bad-tiers', 'מדרגה לא תקינה');
      O.onlyKeys(x, ['t', 'b', 'p'], 'מדרגה');
      const t = num(x.t, 'יעד', 1e8), b = num(x.b, 'בונוס מדרגה', 1e6), p = num(x.p, 'אחוז מדרגה', 100);
      if (!t) throw bad('bad-tiers', 'יעד חודשי חסר');
      if (!b && !p) throw bad('bad-tiers', 'לכל מדרגה – בונוס או אחוז');
      return Object.assign({ t }, b ? { b } : {}, p ? { p } : {});
    }).sort((a, b) => a.t - b.t);
    for (let i = 1; i < ts.length; i++) if (ts[i].t === ts[i - 1].t) throw bad('bad-tiers', 'שתי מדרגות עם אותו יעד');
    o.tiers = ts;
  }
  return o;
}
// השיעורים של עובד: הגדרה אישית גוברת, שדה בשדה, על הגדרת העסק
function effOf(cfg, u) {
  const e = (cfg.emp && cfg.emp[u]) || {};
  const o = {};
  for (const k of RK.concat(['tiers'])) { const v = e[k] !== undefined ? e[k] : cfg[k]; if (v !== undefined) o[k] = v; }
  return o;
}
async function cfgOf(db) { const s = await db.doc('commcfg/main').get(); return s.exists ? s.data() : null; }

// commCfg({ set?:{ cond, ...שיעורים, emp? } }) → { cfg, staff:[{ id, name }] } – מנהל
async function commCfg(request) {
  const w = await mgrW(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['set']);
  const db = T.tdb();
  if (input.set !== undefined) {
    const v = input.set;
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('bad-cfg', 'הגדרות לא תקינות');
    O.onlyKeys(v, RK.concat(['tiers', 'cond', 'emp']), 'הגדרות');
    const cond = v.cond == null || v.cond === '' ? 'paid' : v.cond;
    if (!CONDS.includes(cond)) throw bad('bad-cond', 'מתי העמלה נצברת: שולם / סופק / אושר');
    const base = rates(Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'cond' && k !== 'emp')), 'הגדרות');
    const emp = {};
    if (v.emp != null) {
      if (typeof v.emp !== 'object' || Array.isArray(v.emp) || Object.keys(v.emp).length > MAX_EMP) throw bad('bad-cfg', 'הגדרות עובדים לא תקינות');
      for (const [u, x] of Object.entries(v.emp)) { O.idOf(u, 'עובד'); const r = rates(x, 'הגדרת עובד'); if (Object.keys(r).length) emp[u] = r; }
    }
    const now = Date.now();
    await db.runTransaction(async (tx) => {
      const ref = db.doc('commcfg/main');
      const s = await tx.get(ref);
      const st = s.exists && isNum(s.get('st')) ? s.get('st') : mStart(ilMonth(now));
      tx.set(ref, Object.assign({ cond, st, upd: now, by: w.uid, emp }, base));
      if (!s.exists) tx.set(db.doc('commcfg/sync'), { o: st, c: st });
    });
  }
  const [cfg, ss] = await Promise.all([cfgOf(db), db.collection('staff').limit(300).get()]);
  return { cfg: cfg || null, staff: ss.docs.filter((s) => s.get('active') !== false).map((s) => ({ id: s.id, name: String(s.get('name') || '').slice(0, 40) })) };
}

// ---------- חישוב עמלה של הזמנה ----------
const netA = (o) => { // מכירות לפני מע"מ, באגורות
  if ((o.vm === 'ex' || o.vm === 'inc') && isNum(o.net)) return Math.round(o.net * 100);
  const vr = isNum(o.vr) ? o.vr : AC.VAT0;
  return Math.round((isNum(o.total) ? o.total : 0) * 10000 / (100 + vr));
};
const isPaid = (o) => !!o.paid && typeof o.paid === 'object' && ['paid', 'out', 'done'].includes(o.status);
function condOk(o, cond) {
  if (o.status === 'cancel') return false;
  if (cond === 'ok') return o.status !== 'new';
  if (cond === 'done') return o.status === 'done' || !!(o.dv && o.dv.st === 'done' && !o.dv.pt);
  return isPaid(o);
}
// מחזיר { amt, b, why } באגורות. r – השיעורים (קפואים מהצבירה הראשונה). crN – סכום הזיכויים לפני מע"מ (אגורות). first – לקוח חדש
function calc(o, r, cond, crN, first, cur, nc) {
  if (!condOk(o, cond)) return { amt: 0, b: 0, why: o.status === 'cancel' ? 'בוטלה' : 'התנאי לא מתקיים' };
  const n0 = netA(o);
  const n = Math.max(0, n0 - (crN || 0));
  if (n <= 0) return { amt: 0, b: 0, why: 'זוכתה במלואה' };
  const k = n0 ? n / n0 : 0;
  const pct = o.vm === 'ex' ? (isNum(r.pb) ? r.pb : r.ps) : (isNum(r.pp) ? r.pp : r.ps);
  const parts = [];
  let a = 0;
  if (r.fx) { a += r.fx * 100; parts.push('קבוע'); }
  if (pct) { a += n * pct / 100; parts.push(pct + '% מכירות'); }
  if (r.pg) { const p = profitOf(o, cur, nc).profit * k; a += Math.max(0, p) * r.pg / 100; parts.push(r.pg + '% רווח'); }
  if (r.nb && first) { a += r.nb * 100; parts.push('לקוח חדש'); }
  if (r.cb && isPaid(o)) { a += n * r.cb / 100; parts.push('גבייה'); }
  return { amt: Math.round(a), b: n, why: parts.join(' + ') + (crN ? ' · אחרי זיכוי' : '') };
}

// ---------- סנכרון ----------
async function sync(db) {
  const cfg = await cfgOf(db);
  if (!cfg) return { n: 0 };
  let total = 0;
  for (let round = 0; round < 3; round++) {
    const cur0 = await db.doc('commcfg/sync').get();
    const so = cur0.exists && isNum(cur0.get('o')) ? cur0.get('o') : cfg.st || 0;
    const sc = cur0.exists && isNum(cur0.get('c')) ? cur0.get('c') : cfg.st || 0;
    const [oq, cq] = await Promise.all([
      db.collection('ord').where('upd', '>', so).orderBy('upd').limit(SYNC_MAX).get(),
      db.collection('ardoc').where('upd', '>', sc).orderBy('upd').limit(SYNC_MAX).get(),
    ]);
    const ids = new Set(oq.docs.filter((s) => (s.get('at') || 0) >= (cfg.st || 0)).map((s) => s.id));
    for (const s of cq.docs) if (s.get('t') === 'cr') for (const x of s.get('ord') || []) if (typeof x === 'string' && O.ID_RE.test(x)) ids.add(x);
    if (ids.size) await syncIds(db, cfg, [...ids]);
    total += ids.size;
    const no = oq.size ? oq.docs[oq.size - 1].get('upd') : so, nc = cq.size ? cq.docs[cq.size - 1].get('upd') : sc;
    if (no !== so || nc !== sc) await db.doc('commcfg/sync').set({ o: no, c: nc }, { merge: true });
    if (oq.size < SYNC_MAX && cq.size < SYNC_MAX) break;
  }
  return { n: total };
}
async function crOf(db, id, o) { // זיכויים לפני מע"מ (אגורות) של ההזמנה; זיכוי לכמה הזמנות – לפי היחס של המכירות
  const q = await db.collection('ardoc').where('ord', 'array-contains', id).limit(50).get();
  let s = 0;
  for (const d of q.docs) {
    const x = d.data();
    if (x.t !== 'cr' || x.void || x.st === 'void' || !Number.isInteger(x.net)) continue;
    const L = (x.ord || []).filter((v) => typeof v === 'string');
    if (L.length <= 1) { s += x.net; continue; }
    const os = await db.getAll(...L.slice(0, 30).map((k) => db.doc('ord/' + k)));
    const tot = os.reduce((a, z) => a + (z.exists ? netA(z.data()) : 0), 0);
    s += tot ? Math.round(x.net * netA(o) / tot) : 0;
  }
  return s;
}
async function firstOf(db, id, o) {
  if (!o.custId) return false;
  const q = await db.collection('ord').where('custId', '==', o.custId).limit(100).get();
  return !q.docs.some((s) => s.id !== id && s.get('status') !== 'cancel' && ((s.get('at') || 0) < (o.at || 0) || ((s.get('at') || 0) === (o.at || 0) && s.id < id)));
}
async function syncIds(db, cfg, ids) {
  const cs = await db.doc('ordcfg/main').get();
  const nc = cs.exists && cs.get('nc') === 'zero' ? 'zero' : 'skip';
  for (let k = 0; k < ids.length; k += 40) {
    const part = ids.slice(k, k + 40);
    // מה שלא תלוי בטרנזקציה – לפני (זיכויים, לקוח חדש, עלויות נוכחיות)
    const os = await db.getAll(...part.map((id) => db.doc('ord/' + id)));
    const pre0 = new Map();
    const need = new Set();
    for (const s of os) {
      if (!s.exists) continue;
      const o = s.data();
      pre0.set(s.id, { cr: await crOf(db, s.id, o), first: await firstOf(db, s.id, o) });
      for (const it of o.items || []) if (it && it.pid && typeof it.c !== 'number' && O.ID_RE.test(it.pid)) need.add(it.pid);
    }
    const cur = new Map();
    const nl = [...need];
    for (let j = 0; j < nl.length; j += 300) (await db.getAll(...nl.slice(j, j + 300).map((id) => db.doc(`prod/${id}/p/cost`)))).forEach((s) => { if (s.exists && isNum(s.get('cost'))) cur.set(s.ref.parent.parent.id, s.get('cost')); });
    await db.runTransaction(async (tx) => {
      const now = Date.now();
      const m0 = ilMonth(now);
      const ms = [m0, nextM(m0), nextM(nextM(m0)), nextM(nextM(nextM(m0)))];
      const mm = await tx.getAll(...ms.map((m) => db.doc('cmm/' + m)));
      const tgt = ms[mm.findIndex((s) => !(s.exists && s.get('cl')))] || ms[3];
      const oss = await tx.getAll(...part.map((id) => db.doc('ord/' + id)));
      const cmo = await tx.getAll(...part.map((id) => db.doc('cmo/' + id)));
      const cmu = await tx.getAll(...part.map((id) => db.doc('cmu/' + id)));
      const names = new Map();
      for (let i = 0; i < part.length; i++) {
        const s = oss[i];
        if (!s.exists || !pre0.has(s.id)) continue;
        const o = s.data();
        const old = cmo[i].exists ? cmo[i].data() : null;
        if (!old && (o.at || 0) < (cfg.st || 0)) continue; // הזמנה מלפני שהעמלות הופעלו
        const ov = cmu[i].exists ? cmu[i].data() : null;
        const u = (ov && ov.u) || o.by || '';
        if (!u) continue;
        const un = (ov && ov.un) || (u === o.by ? String(o.byName || '') : '') || (old && old.u === u ? old.un : '') || '';
        names.set(u, un);
        const r = old && old.r ? old.r : effOf(cfg, u);
        const p = pre0.get(s.id);
        const c = calc(o, r, cfg.cond || 'paid', p.cr, p.first, cur, nc);
        const line = (uu, unn, amt, b, why) => tx.set(db.collection('cml').doc(), { m: tgt, u: uu, un: String(unn || '').slice(0, 40), k: 'ord', ord: s.id, no: o.no || 0, amt, b, why: String(why).slice(0, 120), at: now });
        if (old && old.u && old.u !== u) {
          if (old.amt || old.b) line(old.u, old.un, -old.amt, -old.b, 'הועבר לעובד אחר');
          if (c.amt || c.b) line(u, un, c.amt, c.b, c.why + ' · הועבר מעובד אחר');
        } else {
          const da = c.amt - (old ? old.amt : 0), db0 = c.b - (old ? old.b : 0);
          if (!da && !db0) continue;
          line(u, un, da, db0, old && (old.amt || old.b) ? (da < 0 ? 'תיקון: ' : 'עדכון: ') + c.why : c.why);
        }
        if (!old && !c.amt && !c.b) continue;
        tx.set(db.doc('cmo/' + s.id), { u, un: String(un).slice(0, 40), amt: c.amt, b: c.b, r, no: o.no || 0, at: (old && old.at) || now, upd: now });
      }
    });
  }
}

// ---------- דוחות ----------
async function linesOf(db, m, u) {
  let q = db.collection('cml').where('m', '==', m);
  if (u) q = q.where('u', '==', u);
  const s = await q.limit(MAX_LINES + 1).get();
  if (s.size > MAX_LINES) throw pre('too-many', 'יותר מדי שורות בחודש');
  return s.docs.map((d) => Object.assign({ id: d.id }, d.data())).sort((a, b) => a.at - b.at);
}
function tierOf(tiers, b) { // המדרגה הגבוהה שהושגה והבאה
  const L = Array.isArray(tiers) ? tiers : [];
  let hit = null, next = null;
  for (const t of L) { if (b >= t.t * 100) hit = t; else if (!next) next = t; }
  return { hit, next };
}
const tierAmt = (hit, b) => (hit ? Math.round((hit.b || 0) * 100 + b * (hit.p || 0) / 100) : 0);
function monthArg(input) {
  const m = input.m == null || input.m === '' ? ilMonth(Date.now()) : input.m;
  if (typeof m !== 'string' || !M_RE.test(m)) throw bad('bad-m', 'חודש לא תקין');
  return m;
}
function sumBy(lines, cfg, closed) {
  const E = new Map();
  for (const l of lines) {
    if (!E.has(l.u)) E.set(l.u, { u: l.u, un: l.un || '', amt: 0, b: 0, n: 0, tier: 0, L: [] });
    const e = E.get(l.u);
    if (l.un) e.un = l.un;
    e.amt += l.amt; if (l.k === 'ord') e.b += l.b; else e.tier += l.amt;
    if (l.k === 'ord' && l.amt > 0) e.n++;
    e.L.push({ m: l.m, k: l.k, ord: l.ord || '', no: l.no || 0, amt: ag(l.amt), b: ag(l.b || 0), why: l.why || '', at: l.at });
  }
  return [...E.values()].map((e) => {
    const t = tierOf(effOf(cfg || {}, e.u).tiers, e.b);
    const est = closed ? 0 : tierAmt(t.hit, e.b);
    return { u: e.u, un: e.un, amt: ag(e.amt), b: ag(e.b), n: e.n, tier: ag(e.tier), est: ag(est), hit: t.hit, next: t.next, L: e.L };
  }).sort((a, b) => b.amt - a.amt);
}

// commRep({ m? }) → { m, closed, cl?, cfg, E:[{ u, un, amt, b, n, tier, est, hit, next, L }], tot } – מנהל
async function commRep(request) {
  await mgrW(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['m']);
  const m = monthArg(input);
  const db = T.tdb();
  await sync(db);
  const [cfg, ms, lines] = await Promise.all([cfgOf(db), db.doc('cmm/' + m).get(), linesOf(db, m)]);
  const closed = ms.exists && !!ms.get('cl');
  const E = sumBy(lines, cfg, closed);
  return { m, closed, cl: closed ? { at: ms.get('at'), by: ms.get('by') } : null, cfg: cfg || null, E, tot: ag(E.reduce((a, e) => a + Math.round(e.amt * 100), 0)) };
}
// commMine({ m? }) → { m, closed, on, cond, amt, b, est, hit, next, L } – העובד רואה רק את שלו
async function commMine(request) {
  const w = await staff(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['m']);
  const m = monthArg(input);
  const db = T.tdb();
  const cfg = await cfgOf(db);
  if (!cfg) return { m, on: false };
  await sync(db);
  const [ms, lines] = await Promise.all([db.doc('cmm/' + m).get(), linesOf(db, m, w.uid)]);
  const closed = ms.exists && !!ms.get('cl');
  const e = sumBy(lines, cfg, closed)[0] || Object.assign({ amt: 0, b: 0, n: 0, tier: 0, est: 0, L: [] }, tierOf(effOf(cfg, w.uid).tiers, 0));
  const tiers = effOf(cfg, w.uid).tiers || [];
  return { m, on: true, closed, cond: cfg.cond || 'paid', amt: e.amt, b: e.b, n: e.n, tier: e.tier, est: e.est, hit: e.hit || null, next: e.next || null, tiers, L: e.L };
}
// commClose({ m }) – מנהל: סנכרון, שורות מדרגה לכל עובד, נעילת החודש. חודש עתידי / סגור – נדחה
async function commClose(request) {
  const w = await mgrW(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['m']);
  if (input.m == null) throw bad('bad-m', 'בחרו חודש');
  const m = monthArg(input);
  if (m > ilMonth(Date.now())) throw pre('future', 'אי אפשר לסגור חודש שעוד לא התחיל');
  const db = T.tdb();
  await sync(db);
  const cfg = (await cfgOf(db)) || {};
  let res = null;
  await db.runTransaction(async (tx) => {
    const ref = db.doc('cmm/' + m);
    const s = await tx.get(ref);
    if (s.exists && s.get('cl')) throw pre('closed', 'החודש כבר סגור');
    const q = await tx.get(db.collection('cml').where('m', '==', m).limit(MAX_LINES + 1));
    if (q.size > MAX_LINES) throw pre('too-many', 'יותר מדי שורות בחודש');
    const lines = q.docs.map((d) => d.data());
    const E = sumBy(lines, cfg, false);
    const now = Date.now();
    let tot = 0;
    for (const e of E) {
      const b = Math.round(e.b * 100), a = tierAmt(e.hit, b);
      tot += Math.round(e.amt * 100);
      if (a > 0) { tot += a; tx.set(db.collection('cml').doc(), { m, u: e.u, un: e.un, k: 'tier', amt: a, b: 0, why: `מדרגה: יעד ₪${e.hit.t}${e.hit.b ? ' · בונוס ₪' + e.hit.b : ''}${e.hit.p ? ' · ' + e.hit.p + '%' : ''}`, at: now }); }
    }
    tx.set(ref, { cl: true, at: now, by: w.uid, tot });
    res = { ok: true, m, tot: ag(tot), n: E.length };
  });
  return res;
}
// commSetEmp({ id, u }) – מנהל: העובד המזוכה בהזמנה. התיקון (שלילי לישן, חיובי לחדש) – בסנכרון, בחודש הפתוח
async function commSetEmp(request) {
  const w = await mgrW(request);
  const input = inputObject(request);
  O.onlyKeys(input, ['id', 'u']);
  const id = O.idOf(input.id, 'הזמנה');
  const u = O.idOf(input.u, 'עובד');
  const db = T.tdb();
  const [o, st] = await Promise.all([db.doc('ord/' + id).get(), db.doc('staff/' + u).get()]);
  if (!o.exists) throw new HttpsError('not-found', 'ההזמנה לא נמצאה', { reason: 'no-ord' });
  if (!st.exists || st.get('active') === false) throw bad('bad-u', 'העובד אינו פעיל');
  const un = String(st.get('name') || '').slice(0, 40);
  const now = Date.now();
  await db.doc('cmu/' + id).set({ u, un, by: w.uid, at: now });
  await db.collection(`ord/${id}/log`).add(O.logData(w, 'cmu', 'עמלה: העובד המזוכה – ' + un));
  const cfg = await cfgOf(db);
  if (cfg) await syncIds(db, cfg, [id]);
  return { ok: true, u, un };
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`comm: ${name} failed`, { name: e && e.name, code: e && e.code, msg: String(e && e.message).slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const FNS = { commCfg, commRep, commMine, commClose, commSetEmp };
for (const [k, f] of Object.entries(FNS)) exports[k] = onCall({ timeoutSeconds: 120, memory: '512MiB' }, wrap(k, f));
Object.defineProperty(exports, '_core', { enumerable: false, value: { calc, condOk, netA, effOf, tierOf, tierAmt, sync, ilMonth, nextM, linesOf } });
