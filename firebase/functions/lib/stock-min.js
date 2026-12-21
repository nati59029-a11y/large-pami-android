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

// הצעת מינימום לפי קצב מכירות (אליאקספרס סבב 1 שלב G2 – 21.12.2026). המנהל מאשר כל הצעה; כאן רק החישוב.
//   net  = נמכר בקופה (possale, בלי void) + הזמנות מהאתר (addSite, בלי מבוטלות) פחות הוחזר (posret) בחלון של days ימים אחורה, לסניף אחד.
//   sug  = ceil(net / days × lead × (1 + SAFE)) – קצב יומי × זמן הגעה (aexcfg.lead, ברירת מחדל 20) + 20% ביטחון. מספר שלם (כמו minQ בקופה).
//   אין מכירות נטו (0 / שלילי / לא מספר) ← null (אין הצעה). עד SUG_MAX.
const SUG_DAYS = 30, SUG_SAFE = 0.2, SUG_MAX = 1e6;
function sugOf(net, days, lead, safe) {
  const d = isNum(days) && days > 0 ? days : SUG_DAYS;
  const l = isNum(lead) && lead > 0 ? lead : 20;
  const k = isNum(safe) && safe >= 0 ? safe : SUG_SAFE;
  if (!isNum(net) || !(net > 0)) return null;
  const v = Math.ceil(r3((net / d) * l * (1 + k)) - 1e-9);
  return Math.min(SUG_MAX, Math.max(1, v));
}
// סכימת כמויות לפי מוצר מתוך שורות של מסמכי מכירה / החזרה (possale.lines / posret.lines), רק לסניף br. sign = 1 (מכירה) / -1 (החזרה).
// עמיד לנתונים חסרים: מסמך בלי lines, שורה בלי pid / עם כמות לא חיובית – מדולגים. מכירה בוטלה (st 'void') – לא נספרת.
function addQty(acc, docs, br, sign) {
  for (const d of docs || []) {
    if (!d || typeof d !== 'object' || (d.br || '_') !== br || d.st === 'void' || !Array.isArray(d.lines)) continue;
    for (const l of d.lines) {
      if (!l || typeof l.pid !== 'string' || !ID_RE.test(l.pid) || !isNum(l.qty) || !(l.qty > 0)) continue;
      acc[l.pid] = r3((acc[l.pid] || 0) + sign * l.qty);
    }
  }
  return acc;
}

// מכירות מהאתר (21.12.2026, תוספת לבקשת בעל העסק): הזמנה מחנות האינטרנט נכנסת לאפליקציה כ-ord עם src:'site' (site-ord.js → createCore),
//   שומרת מלאי ומורידה אותו כשהיא יוצאת (orders.js rsvExit, stockLog why:'order'). כאן – סכימת items של הזמנות כאלה לסניף br.
//   הסניף של שורה = הסניף שממנו יורד המלאי: it.from (שורה מסניף אחר), אחרת ord.br. הזמנה שבוטלה (status 'cancel') – לא נספרת (כמו void בקופה).
//   הזמנה מהקישור (web-link) / של עובד – לא נספרות (רק חנות האינטרנט). עמיד לנתונים חסרים כמו addQty.
function addSite(acc, docs, br) {
  for (const d of docs || []) {
    if (!d || typeof d !== 'object' || d.src !== 'site' || d.status === 'cancel' || !Array.isArray(d.items)) continue;
    for (const l of d.items) {
      if (!l || typeof l.pid !== 'string' || !ID_RE.test(l.pid) || !isNum(l.qty) || !(l.qty > 0)) continue;
      if ((l.from || d.br || '_') !== br) continue;
      acc[l.pid] = r3((acc[l.pid] || 0) + l.qty);
    }
  }
  return acc;
}
// דחיית הצעה (21.12.2026): minsugx/{pid}_{br} { pid, br, sug?, at, until, by, byName } – אוסף חדש, רק השרת (חוקים: אין match = סגור).
//   עד until (REJ_DAYS ימים) ההצעה לא מוצגת לאותו מוצר ולאותו סניף; אחר כך – מוצגת שוב (אם עדיין שונה מהרף).
const REJ_DAYS = 30;
const rejId = (pid, br) => `${pid}_${br}`;
const rejOn = (d, now) => !!(d && isNum(d.until) && d.until > now);

module.exports = { minOf, qOf, crossed, up, lowOf, closeUp, closeSafe, openLate, TX_MAX, sugOf, addQty, addSite, REJ_DAYS, rejId, rejOn, SUG_DAYS, SUG_SAFE, SUG_MAX };
