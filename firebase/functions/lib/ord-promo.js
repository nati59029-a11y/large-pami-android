// מבצעי הקופה על הזמנות (5.12.2026). עטיפה דקה מעל מנוע המבצעים של הקופה (pos-promo.js – PosPromo.apply), בלי העתק של הלוגיקה.
// אותו קובץ בדיוק בשרת ובאפליקציה: firebase/functions/lib/ord-promo.js ↔ app-source/www/ord-promo-calc.js (בדיקה ב-ord-promo.unit.test.js).
// החלטות בעל העסק: רק ללקוח פרטי (לא עסקי); מחיר אישי מול מבצע – הנמוך מבין השניים, בלי לצרף הנחות.
// מחירים בהזמנה בשקלים (כולל מע"מ ללקוח פרטי); הקופה עובדת באגורות – ההמרה כאן. מחיר מבצע ליחידה = (בסיס השורה − הנחת המבצע) ÷ כמות, מעוגל לאגורה.
// סניף: למבצע בקופה אין היום שדה סניף, ולכן הוא חל בכל הסניפים. אם יתווסף p.brs (רשימת סניפים) – רק בסניפים שבה.
//
// calc(lines, promos, ctx) → [{ unit, id, n } | null] לכל שורה
//   lines: [{ pid, cat?, qty, base (מחיר מחירון ליחידה, ₪), def (המחיר בלי מבצע – כולל מחיר אישי, ₪), elig }]
//   ctx: { at (ms), br, stack? }
//   תוצאה רק כשהמבצע נותן מחיר נמוך מ-def (אחרת – null, נשאר def).
(function (root) {
'use strict';
const PP = typeof module === 'object' && module.exports ? require('./pos-promo') : root.PosPromo;
const ag = (x) => Math.round((+x || 0) * 100);
const brOk = (p, br) => !Array.isArray(p.brs) || !p.brs.length || p.brs.includes(br);
function live(promos, ctx) {
  return (Array.isArray(promos) ? promos : []).filter((p) => p && typeof p.id === 'string' && PP.active(p, { at: ctx.at }) && brOk(p, ctx.br));
}
function calc(lines, promos, ctx) {
  const c = ctx || {};
  const act = live(promos, c);
  const out = lines.map(() => null);
  if (!act.length) return out;
  const pl = lines.map((l) => ({ pid: l.pid, cat: l.cat, qty: l.qty, unit: ag(l.base), noPromo: !l.elig || !l.pid }));
  const r = PP.apply(pl, act, { at: c.at, stack: c.stack });
  lines.forEach((l, i) => {
    const x = r.lines[i];
    if (!l.elig || !x || !(x.pdisc > 0) || !(l.qty > 0)) return;
    const b = Math.round(pl[i].unit * Math.round(l.qty * 1000) / 1000);
    const u = Math.max(0, Math.round((b - x.pdisc) / l.qty));
    if (u >= ag(l.def)) return; // מחיר אישי / רגיל נמוך יותר – גובר
    const id = x.promo || x.bp, p = act.find((q) => q.id === id);
    out[i] = { unit: u / 100, id, n: String((p && p.n) || 'מבצע').slice(0, 80) };
  });
  return out;
}
// "הוסף עוד N וקבל…": מבצע כמות (nForX / bxgy) על המוצר, שחסרות לו יחידות מעטות (עד 2). להתראה במסך ההזמנה
function near(pid, qty, promos, ctx) {
  const c = ctx || {};
  for (const p of live(promos, c)) {
    const inS = (L) => Array.isArray(L) && L.includes(pid);
    let need = 0, txt = '';
    if (p.type === 'nForX' && inS(p.pids)) { const n = Number.isInteger(p.cnt) ? p.cnt : p.n; if (Number.isInteger(n) && n > 1) { need = (n - (qty % n)) % n; txt = `${n} ב-₪${(p.price || 0) / 100}`; } }
    if (p.type === 'bxgy' && inS(p.buy) && inS(p.get)) { const bn = Number.isInteger(p.bn) ? p.bn : 1, gn = Number.isInteger(p.gn) ? p.gn : 1; const k = bn + gn; need = (k - (qty % k)) % k; txt = `${bn}+${gn}`; }
    if (need > 0 && need <= 2) return { need, id: p.id, n: String(p.n || ''), txt };
  }
  return null;
}
const has = (pid, promos, ctx) => live(promos, ctx || {}).some((p) => [p.pids, p.buy, p.get].some((L) => Array.isArray(L) && L.includes(pid)));
const api = { calc, near, has, live };
if (typeof module === 'object' && module.exports) module.exports = api; else root.OrdPromo = api;
})(typeof self !== 'undefined' ? self : this);
