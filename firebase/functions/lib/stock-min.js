'use strict';
// מלאי מינימום והתראת מלאי חסר (אליאקספרס סבב 1, שלב G1 – 21.12.2026). עזר טהור + סגירת התראה אחרי שהמלאי עלה.
// שני שדות קיימים במוצר, בלי שדה חדש:
//   prod.minQ { <סניף>|'_': כמות } – מסך עריכת מוצר בקופה (posProdSave)
//   prod.min  { <סניף>|'*': כמות } – רכש מספקים (poMin, poSuggest)
// minOf(p, br) – הרף בפועל לסניף, בסדר: minQ[br] ← min[br] ← min['*'] ← minQ['_']. רק מספר חיובי נחשב; אין רף = null.
// "מתחת למינימום" = q < min. התראה נפתחת רק במעבר: לפני ≥ min, אחרי < min (crossed). נסגרת כשהמלאי חזר ל-≥ min (up).
//   lowq/{pid}_{br} { pid, br, n, q, min, st:'open'|'done', at, push, sale?, dAt?, dBy? } – מזהה קבוע: התראה אחת לכל מוצר וסניף.

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const pos = (v) => (isNum(v) && v > 0 ? v : null);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

function minOf(p, br) {
  if (!p || typeof p !== 'object') return null;
  const mq = obj(p.minQ), mn = obj(p.min);
  const b = typeof br === 'string' && br ? br : '_';
  for (const v of [mq[b], mn[b], mn['*'], mq['_']]) { const x = pos(v); if (x != null) return x; }
  return null;
}
const qOf = (p, br) => { const q = p && p.q && typeof p.q === 'object' ? p.q[br] : 0; return isNum(q) ? q : 0; };
const r3 = (v) => Math.round(v * 1000) / 1000;
// מעבר מ"לא מתחת" אל "מתחת" למינימום. ערך לא מספרי לפני = 0 (מוצר בלי כמות כבר "מתחת")
function crossed(before, after, min) {
  const m = pos(min);
  if (m == null || !isNum(after)) return false;
  const b = isNum(before) ? before : 0;
  return b >= m && after < m;
}
function up(before, after, min) {
  const m = pos(min);
  if (m == null || !isNum(after)) return false;
  const b = isNum(before) ? before : 0;
  return b < m && after >= m;
}
// מכירה: p = המוצר כפי שנקרא בטרנזקציה (לפני ההורדה), sold = הכמות שנמכרה. → { q, min } כשהמכירה חצתה את המינימום, אחרת null.
// מוצר כבוי (on:false) או בלי מעקב מלאי (track:false) – אין התראה
function lowOf(p, br, sold) {
  if (!p || typeof p !== 'object' || p.on === false || p.track === false || !isNum(sold) || !(sold > 0)) return null;
  const min = minOf(p, br);
  if (min == null) return null;
  const b = qOf(p, br), a = r3(b - sold);
  return crossed(b, a, min) ? { q: a, min } : null;
}

// אחרי החזרה / קליטה (מחוץ לטרנזקציה של הפעולה, לא מכשיל אותה): התראה פתוחה שהמלאי שלה חזר ל-≥ מינימום (או שהרף הוסר) ← done.
// קריאה אחת לכל המסמכים; טרנזקציה קטנה רק להתראות פתוחות
const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
async function closeUp(db, pids, br, by) {
  const b = typeof br === 'string' && ID_RE.test(br) ? br : null;
  const ids = [...new Set((pids || []).filter((x) => typeof x === 'string' && ID_RE.test(x)))].slice(0, 100);
  if (!b || !ids.length) return 0;
  const ls = await db.getAll(...ids.map((pid) => db.doc(`lowq/${pid}_${b}`)));
  let n = 0;
  for (let i = 0; i < ids.length; i++) {
    if (!ls[i].exists || ls[i].get('st') !== 'open') continue;
    const ref = ls[i].ref, pref = db.doc('prod/' + ids[i]);
    const did = await db.runTransaction(async (tx) => {
      const [l, p] = await tx.getAll(ref, pref);
      if (!l.exists || l.get('st') !== 'open') return false;
      const pd = p.exists ? p.data() : null;
      const m = minOf(pd, b), q = qOf(pd, b);
      if (pd && m != null && q < m) return false;
      tx.update(ref, { st: 'done', dAt: Date.now(), dBy: by || 'auto', q });
      return true;
    });
    if (did) n++;
  }
  return n;
}

// מכירה עם יותר מ-TX_MAX מוצרים שחצו את המינימום: השאר נכתבים כאן, אחרי שהמכירה נשמרה. לכל אחד – טרנזקציה קטנה שבודקת שהמלאי עדיין
// מתחת למינימום (אם בינתיים הייתה החזרה / קליטה – לא פותחים) ושלא נכתבה כבר אותה מכירה. L = [{ pid, br, n, q, min, st, at, push, sale }]
const TX_MAX = 20;
async function openLate(db, L) {
  let n = 0;
  for (const d of (L || []).slice(0, 300)) {
    if (!d || !ID_RE.test(String(d.pid)) || !ID_RE.test(String(d.br))) continue;
    const ref = db.doc(`lowq/${d.pid}_${d.br}`), pref = db.doc('prod/' + d.pid);
    const did = await db.runTransaction(async (tx) => {
      const [l, p] = await tx.getAll(ref, pref);
      if (l.exists && l.get('st') === 'open' && l.get('sale') === d.sale) return false;
      const pd = p.exists ? p.data() : null;
      const m = minOf(pd, d.br), q = qOf(pd, d.br);
      if (!pd || m == null || q >= m) return false;
      tx.set(ref, Object.assign({}, d, { q, min: m }));
      return true;
    });
    if (did) n++;
  }
  return n;
}

// תנועות מלאי אחרות שמעלות את המלאי (הכנסת מלאי, תיקון, ייבוא עם כמות, העברה בין סניפים, ספירה, עריכת מוצר): אחרי השמירה, לעולם לא זורק.
// br ידוע – closeUp לסניף הזה. br null (עריכת מוצר – אולי השתנה הרף) – כל ההתראות הפתוחות של המוצר (שאילתה לפי pid, עד 10 מוצרים)
async function closeSafe(db, pids, br, by) {
  try {
    if (br) return await closeUp(db, pids, br, by);
    let n = 0;
    for (const pid of [...new Set((pids || []).filter((x) => typeof x === 'string' && ID_RE.test(x)))].slice(0, 10)) {
      const q = await db.collection('lowq').where('pid', '==', pid).limit(50).get();
      for (const b of [...new Set(q.docs.filter((x) => x.get('st') === 'open').map((x) => x.get('br')))]) n += await closeUp(db, [pid], b, by);
    }
    return n;
  } catch (e) {
    try { require('firebase-functions/logger').warn('lowq: close failed', { by, name: e && e.name, code: e && e.code }); } catch (x) { /* */ }
    return 0;
  }
}

module.exports = { minOf, qOf, crossed, up, lowOf, closeUp, closeSafe, openLate, TX_MAX };
