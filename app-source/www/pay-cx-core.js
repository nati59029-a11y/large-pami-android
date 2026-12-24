// שעות עובדים מכספית → שכר (24.12.2026). חישוב טהור: בלי DOM, בלי רשת ובלי גלובלים. נטען באפליקציה (window.PayCx) ובבדיקות node.
// בדיקה: firebase/tests/pay-cx.unit.test.js
//
// הקישור: כרטיס עובד (S.subs[]) .cxe = [{ br, e, nm }] – סניף ומזהה העובד בכספית (אדם אחד יכול להופיע בשני סניפים). לא צריך משתמש באפליקציה.
// שורת שעות שהגיעה מכספית ב-S.wh: { id, sub, d, in, out, brk, src:'cx', n, ck[, cx, okv, chg] }
//   ck  – מפתח השורה בכספית (סניף|עובד|תאריך|כניסה). cx – הערכים המקוריים, קיים רק אחרי עריכה ידנית (payroll.js): שורה כזו לא נדרסת.
//   okv – המנהל אישר שהשורה תקינה. chg – השתנתה בכספית אחרי העריכה.
// .cxx = [ck] בכרטיס – שורות שהמנהל מחק / בחר לא לספור: לא חוזרות.
// שעון אחד: כספית + השעון באפליקציה (posclock – משתמש או קוד אישי), merge():
//   שתי משמרות שחופפות = אותה משמרת (מהכניסה המוקדמת עד היציאה המאוחרת; הפרש מעל 30 דקות → לבדיקה). כניסה באחד ויציאה בשני = משמרת אחת.
//   שתי כניסות פתוחות, אחת בכל שעון, בהפרש של 45 דקות עד 14 שעות: המוקדמת היא הכניסה והמאוחרת היציאה.
//   שורה מהאפליקציה: ck = 'app|who|תאריך|מזהה'. w.sr = 'cx' | 'app' | 'both' – מאיפה השעות.
// שעות שהוקלדו ביד (src אחר) וחופפות לשורה מכספית – הידני נשאר, והשורה מכספית לא נוספת (אין ספירה כפולה).
(function (root) {
'use strict';
const DAY = 1440, LONG = 14 * 60;
const nk = (s) => String(s || '').replace(/["'`׳״]/g, '').replace(/\s+/g, ' ').trim();
const lk = (br, e) => String(br || '') + '|' + String(e || '');
const hm = (v) => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(v || ''); return m ? +m[1] * 60 + +m[2] : null; };
const dn = (d) => Math.round(Date.parse(d + 'T00:00:00Z') / 864e5);
// טווח מוחלט בדקות [התחלה, סוף]; יציאה מוקדמת מהכניסה = למחרת. לא תקין → null
function span(r) {
  const a = hm(r && r.in), b = hm(r && r.out), k = dn(r && r.d);
  if (a === null || b === null || !Number.isFinite(k)) return null;
  return [k * DAY + a, k * DAY + (b < a ? b + DAY : b)];
}
const over = (x, y) => !!x && !!y && x[0] < y[1] && y[0] < x[1];
const minOf = (r) => { const s = span(r); return s ? Math.max(0, s[1] - s[0] - (+r.brk || 0)) : 0; };
// השורות של העובד המקושר לחודש, עם מפתח קבוע
function rowsOf(links, list, mon) {
  const L = new Set((links || []).map((x) => lk(x.br, x.e))), out = [], cnt = {};
  (list || []).forEach((x) => {
    if (!x || !L.has(lk(x.br, x.e))) return;
    (x.rows || []).forEach((r) => {
      if (!r || typeof r.d !== 'string' || r.d.slice(0, 7) !== mon || hm(r.i) === null) return;
      let k = lk(x.br, x.e) + '|' + r.d + '|' + r.i;
      cnt[k] = (cnt[k] || 0) + 1; if (cnt[k] > 1) k += '#' + cnt[k];
      out.push({ k, g: lk(x.br, x.e) + '|' + r.d, br: x.br, d: r.d, in: r.i, out: hm(r.o) === null ? '' : r.o, brk: Number.isFinite(+r.b) && +r.b > 0 ? Math.round(+r.b) : 0 });
    });
  });
  return out;
}
// החתמות האפליקציה של העובד (who – המשתמש ו/או 'c_'+כרטיס), עם זמן מוחלט בדקות לפי שעון ישראל
const wallM = (t) => { const p = {}; IF.formatToParts(new Date(t)).forEach((x) => { p[x.type] = x.value; }); const d = p.year + '-' + p.month + '-' + p.day; return { d, m: dn(d) * DAY + +p.hour * 60 + +p.minute }; };
const IF = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function appOf(who, recs) {
  const W = new Set((who || []).filter(Boolean)), out = [];
  (recs || []).forEach((r) => {
    if (!r || !W.has(r.who) || !Number.isFinite(r.in)) return;
    const a = wallM(r.in), b = Number.isFinite(r.out) && !r.eo && !r.xo ? wallM(r.out).m : null;
    out.push({ k: 'app|' + r.who + '|' + a.d + '|' + r.id, a: 1, s: r.xo ? null : a.m, e: r.xo ? a.m : b, brk: 0 });
  });
  return out;
}
const dOf = (m) => new Date(Math.floor(m / DAY) * 864e5).toISOString().slice(0, 10);
const tOf = (m) => { const x = ((m % DAY) + DAY) % DAY; return String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0'); };
const NEAR = 30, SAME = 45, MAXS = 14 * 60;
// → [{ k, ks, d, in, out:'' = בלי יציאה, brk, br, sr, diff?, noin? }]
function merge(cx, app) {
  const C = cx.map((r) => { const s = dn(r.d) * DAY + hm(r.in), z = r.out ? span({ d: r.d, in: r.in, out: r.out }) : null; return { k: r.k, br: r.br, s, e: z ? z[1] : null, brk: r.brk }; });
  const A = app.map((x) => Object.assign({}, x)), S = [], done = new Set();
  const mk = (s, e, L, x) => { L.forEach((y) => done.add(y)); const c = L.find((y) => !y.a), o = Object.assign({ s, e, L, brk: c ? c.brk || 0 : 0 }, x); S.push(o); return o; };
  const full = (x) => x.s !== null && x.e !== null;
  // 1. שתי משמרות מלאות שחופפות – החפיפה הגדולה קודם
  const P = [];
  C.filter(full).forEach((c) => A.filter(full).forEach((a) => { const o = Math.min(c.e, a.e) - Math.max(c.s, a.s); if (o > 0) P.push([o, c, a]); }));
  P.sort((x, y) => y[0] - x[0]).forEach(([, c, a]) => { if (!done.has(c) && !done.has(a)) mk(Math.min(c.s, a.s), Math.max(c.e, a.e), [c, a], Math.abs(c.s - a.s) > NEAR || Math.abs(c.e - a.e) > NEAR ? { diff: 1 } : {}); });
  // משמרת מלאה שנשארה: חופפת למשמרת שכבר אוחדה – נבלעת (לבדיקה), אחרת עומדת לבד
  C.concat(A).filter((x) => full(x) && !done.has(x)).forEach((x) => { const o = S.find((z) => z.L.length > 1 && over([x.s, x.e], [z.s, z.e])); if (o) { o.L.push(x); o.diff = 1; done.add(x); } else mk(x.s, x.e, [x]); });
  // 2. החתמה בודדת (כניסה או יציאה) שנופלת על משמרת מלאה של השעון השני – אותה משמרת
  C.concat(A).filter((x) => !done.has(x)).forEach((x) => { const t = x.s === null ? x.e : x.s, o = S.find((z) => z.L.some((y) => !!y.a !== !!x.a) && t >= z.s - NEAR && t <= z.e + NEAR); if (o) { o.L.push(x); done.add(x); if (t > o.s + NEAR && t < o.e - NEAR) o.diff = 1; } });
  // 3. כניסה באחד ויציאה בשני
  const cand = [];
  const R = C.concat(A).filter((x) => !done.has(x));
  R.forEach((i) => { if (i.s === null) return; R.forEach((o) => { if (o === i || !!o.a === !!i.a) return; const t = o.s === null ? o.e : o.s, g = t - i.s; if (g > (o.s === null ? 0 : SAME) && g <= MAXS) cand.push([o.s === null ? 0 : 1, g, i, o, t]); }); });
  cand.sort((x, y) => x[0] - y[0] || x[1] - y[1]).forEach(([, , i, o, t]) => { if (!done.has(i) && !done.has(o)) mk(i.s, t, [i, o]); });
  // 4. מה שנשאר: כניסה בלי יציאה (אותה כניסה בשני השעונים – פעם אחת), או יציאה בלי כניסה
  R.filter((x) => !done.has(x)).forEach((x) => { if (done.has(x)) return; if (x.s === null) { mk(x.e, null, [x], { noin: 1 }); return; } const y = R.find((z) => z !== x && !done.has(z) && !!z.a !== !!x.a && z.s !== null && Math.abs(z.s - x.s) <= SAME); mk(y ? Math.min(x.s, y.s) : x.s, null, y ? [x, y] : [x]); });
  return S.map((o) => { const c = o.L.find((y) => !y.a), a = o.L.find((y) => y.a), brk = o.e !== null && o.brk < o.e - o.s ? o.brk : o.e === null ? o.brk : 0; return Object.assign({ k: (c || a).k, ks: o.L.map((y) => y.k), d: dOf(o.s), in: tOf(o.s), out: o.e === null ? '' : tOf(o.e), brk, br: c ? c.br : '', sr: c && a ? 'both' : c ? 'cx' : 'app' }, o.diff ? { diff: 1 } : {}, o.noin ? { noin: 1 } : {}); }).sort((x, y) => (x.d + x.in < y.d + y.in ? -1 : 1));
}
// o = { sub, links, who, app, skip, wh, list, mon, today, uid() } → { add, upd:[{id,set,unset?}], del:[id], issues, man }  – לא משנה את הקלט
function plan(o) {
  const src = merge(rowsOf(o.links, o.list, o.mon), appOf(o.who, o.app)).filter((r) => r.d.slice(0, 7) === o.mon), by = new Map(), skip = new Set(o.skip || []), hit = new Set();
  const all = (o.wh || []).filter((w) => w && w.sub === o.sub), upd = [], del = [], add = [], issues = [];
  src.forEach((r) => r.ks.forEach((k) => by.set(k, r)));
  const skd = (r) => r.ks.some((k) => skip.has(k)), noCx = !(o.list || []).length, noApp = !(o.app || []).length;
  const ckMon = (w) => String(w.ck || '').split('|')[2] || '';
  const mine = all.filter((w) => w.src === 'cx' && w.ck && ckMon(w).slice(0, 7) === o.mon);
  const ed = (w) => !!w.cx && typeof w.cx === 'object';
  const fin = new Map(all.map((w) => [w.id, Object.assign({}, w)]));
  const set = (w, s) => { upd.push({ id: w.id, set: s }); Object.assign(fin.get(w.id), s); };
  const lost = [];
  mine.forEach((w) => {
    const r = by.get(w.ck);
    if (!r) { if (/^app\|/.test(w.ck) ? noApp : noCx) return; lost.push(w); return; } // מקור ריק לגמרי – לא מוחקים לפיו
    if (hit.has(r.k)) { if (!ed(w)) { del.push(w.id); fin.delete(w.id); } return; } // שתי שורות שהתאחדו למשמרת אחת
    hit.add(r.k);
    if (ed(w)) return;
    if (!r.out) { del.push(w.id); fin.delete(w.id); hit.delete(r.k); return; }
    if (w.d !== r.d || w.in !== r.in || w.out !== r.out || (+w.brk || 0) !== r.brk) set(w, { d: r.d, in: r.in, out: r.out, brk: r.brk, sr: r.sr, okv: 0 });
    else if ((w.sr || 'cx') !== r.sr) set(w, { sr: r.sr });
  });
  lost.forEach((w) => {
    if (!ed(w)) { del.push(w.id); fin.delete(w.id); return; }
    const day = w.ck.split('|')[2], r = src.find((x) => x.d === day && !hit.has(x.k) && !skd(x));
    if (r) { hit.add(r.k); set(w, { ck: r.k, chg: 1, okv: 0 }); } else if (!w.chg) set(w, { chg: 1, okv: 0 });
  });
  const manual = all.filter((w) => w.src !== 'cx').map(span).filter(Boolean);
  let man = 0;
  src.forEach((r) => {
    if (hit.has(r.k) || skd(r)) return;
    if (!r.out) {
      // בלי יציאה: היום – עדיין בעבודה. יום שעבר – לבדיקה (אלא אם הוקלדו ביד שעות שמכסות את הכניסה)
      const t = dn(r.d) * DAY + hm(r.in);
      if (manual.some((s) => t >= s[0] - 30 && t < s[1])) { man++; return; }
      if (r.d < o.today) issues.push(r.noin ? { k: 'noin', ck: r.k, d: r.d, in: '', out: r.in, brk: 0, br: r.br } : { k: 'noout', ck: r.k, d: r.d, in: r.in, out: '', brk: r.brk, br: r.br });
      return;
    }
    if (manual.some((s) => over(s, span(r)))) { man++; return; }
    const w = { id: o.uid(), sub: o.sub, d: r.d, in: r.in, out: r.out, brk: r.brk, src: 'cx', n: '', ck: r.k, sr: r.sr };
    add.push(w); fin.set(w.id, w);
  });
  const F = [...fin.values()];
  F.forEach((w) => {
    if (w.src !== 'cx' || !w.ck || String(w.d).slice(0, 7) !== o.mon || w.okv) return;
    const m = minOf(w), s = span(w), i = { id: w.id, d: w.d, in: w.in, out: w.out, brk: +w.brk || 0, br: (by.get(w.ck) || {}).br || '' };
    if (w.chg) issues.push(Object.assign({ k: 'chg' }, i));
    else if ((by.get(w.ck) || {}).diff && !w.cx) issues.push(Object.assign({ k: 'diff' }, i));
    else if (!m) issues.push(Object.assign({ k: 'zero' }, i));
    else if (m > LONG) issues.push(Object.assign({ k: 'long' }, i));
    else if (F.some((y) => y !== w && over(s, span(y)))) issues.push(Object.assign({ k: 'over' }, i));
  });
  issues.sort((a, b) => (a.d + a.in < b.d + b.in ? -1 : 1));
  return { add, upd, del, issues, man };
}
// מפעיל את התוכנית על המערך (S.wh). → true אם משהו השתנה
function apply(wh, p) {
  if (!p.add.length && !p.upd.length && !p.del.length) return false;
  const D = new Set(p.del);
  for (let i = wh.length - 1; i >= 0; i--) if (wh[i] && D.has(wh[i].id)) wh.splice(i, 1);
  p.upd.forEach((u) => { const w = wh.find((x) => x && x.id === u.id); if (w) { Object.assign(w, u.set); if (!w.okv) delete w.okv; } });
  p.add.forEach((w) => wh.push(w));
  return true;
}
// האנשים בכספית: אותו שם בשני סניפים = אדם אחד; שם שמופיע פעמיים באותו סניף = אנשים נפרדים
function people(list) {
  const seen = new Map();
  (list || []).forEach((x) => { if (x && x.e) seen.set(lk(x.br, x.e), { br: x.br || '', e: String(x.e), nm: String(x.nm || '').replace(/\s+/g, ' ').trim() }); });
  const G = new Map();
  seen.forEach((x) => { const k = nk(x.nm); const g = G.get(k) || []; g.push(x); G.set(k, g); });
  const out = [];
  G.forEach((g, k) => {
    const dup = !k || new Set(g.map((x) => x.br)).size !== g.length;
    (dup ? g.map((x) => [x]) : [g]).forEach((ids) => out.push({ nm: ids[0].nm || 'עובד ' + ids[0].e, ids, dup }));
  });
  return out.sort((a, b) => (a.nm < b.nm ? -1 : a.nm > b.nm ? 1 : 0));
}
const IL = (t) => { const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(t)).forEach((x) => { p[x.type] = x.value; }); return { d: p.year + '-' + p.month + '-' + p.day, h: +p.hour }; };
// האם השעות של העובד המקושר סופיות לחודש: כל קובץ שלו עודכן אחרי שהחודש נגמר, או ביום האחרון מ-22:00. → 'ok' | 'none' (אין שעות) | 'wait'
function finalOf(links, list, mon) {
  const L = new Set((links || []).map((x) => lk(x.br, x.e))), docs = (list || []).filter((x) => x && L.has(lk(x.br, x.e)) && (x.rows || []).length);
  if (!docs.length) return 'none';
  const [y, m] = mon.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return docs.every((x) => { const t = IL(x.at || 0); return t.d > last || (t.d === last && t.h >= 22); }) ? 'ok' : 'wait';
}
const API = { merge, appOf, nk, lk, span, minOf, rowsOf, plan, apply, people, finalOf, LONG };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.PayCx = API;
})(typeof window !== 'undefined' ? window : this);
