// חוסרים (שלב 1, 18.11.2026) – פונקציות טהורות, בלי Firestore ובלי מסך. נטען לפני hs.js; בדיקות: firebase/tests/hs-core.unit.test.js.
// חוזה הנתונים (hsr/{id}): n שם (1..80), nk מפתח מנורמל, gen פריט כללי, sups/supN מזהי ושמות ספקים (עד 10), why store|order|both,
//   q כמות (רשות, >0 עד 100000), cust {nm, ph, cid?} (רשות), ord {id, no} (רשות), np 0/1 (יש תמונה), st open|arr|del,
//   by/byN/t – מי הוסיף ומתי, ub/ut – עדכון אחרון, h – היסטוריה (עד 30).
// 27.11.2026 (אישור חוסרים): st גם pend (ממתין לאישור) | rej (נדחה), rj סיבת דחייה (עד 200), h[].k גם ok|rej|res,
//   or {n, supN, gen, q?, why} – מה שהעובד רשם, כשהמאשר תיקן באישור (נקבע פעם אחת, לא משתנה אחר כך).
(function (root) {
'use strict';
const WHY = ['store', 'order', 'both'];
const WHY_L = { store: 'לחנות', order: 'להזמנה', both: 'לחנות ולהזמנה' };
// 23.12.2026: ur – דחיפות (רשות): shelf 'חסר במדף' | week 'צריך לשבוע הקרוב' (לא דחוף). sx (רשות) – { מזהה ספק: שם המוצר אצלו }, מאוסף הספקים של המוצר (prod.alts)
const UR = ['shelf', 'week'];
const UR_L = { shelf: 'חסר במדף', week: 'צריך לשבוע הקרוב · לא דחוף' };
const ID = /^[A-Za-z0-9_-]{1,80}$/;
const MAXN = 80, MAXS = 10, MAXH = 30, MAXQ = 100000;
const clean = (v, m) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, m || 1000);
const digits = (p) => String(p == null ? '' : p).replace(/\D/g, '');
// טלפון ישראלי (05x / 0x / 972…) → פורמט בינלאומי ל-wa.me; אחר – הספרות כמו שהן
const intl = (p) => { const d = digits(p); return /^0\d{8,9}$/.test(d) ? '972' + d.slice(1) : d; };
const phOk = (p) => { const d = digits(p); return /^0\d{8,9}$/.test(d) || /^972\d{8,9}$/.test(d); };
const keyOf = (n, PM) => { try { if (PM && typeof PM.key === 'function') return PM.key(n); } catch (e) { /* */ } return clean(n).toLowerCase(); };
// מזהה מסמך יציב לשם ספק חופשי (ספק מ"להזמין מספקים" שאין לו מזהה) – לשמירת הטלפון שלו
const nameId = (s) => { const k = clean(s).toLowerCase(); let h = 5381; for (let i = 0; i < k.length; i++) h = ((h * 33) ^ k.charCodeAt(i)) >>> 0; return 'x' + h.toString(36); };
const fmtQ = (q) => (typeof q === 'number' && isFinite(q) ? String(Math.round(q * 1000) / 1000) : '');

// build(x, PM) → { ok: true, d } | { ok: false, err }. x – מה שהמשתמש מילא. d – השדות לשמירה (בלי by/t/st – אלה נקבעים בשמירה)
function build(x, PM) {
  x = x || {};
  const n = clean(x.n, 1000);
  if (!n) return { ok: false, err: 'כתבו שם מוצר' };
  if (n.length > MAXN) return { ok: false, err: 'שם המוצר ארוך מדי (עד ' + MAXN + ' תווים)' };
  const ids = [], names = [];
  (Array.isArray(x.sups) ? x.sups : []).forEach((s) => {
    const id = s && typeof s === 'object' ? s.id : s, nm = s && typeof s === 'object' ? s.name : '';
    if (typeof id === 'string' && ID.test(id) && !ids.includes(id)) { ids.push(id); names.push(clean(nm, 60)); }
  });
  if (ids.length > MAXS) return { ok: false, err: 'אפשר עד ' + MAXS + ' ספקים למוצר' };
  const gen = !!x.gen || !ids.length; // לא נבחר ספק = פריט כללי (מופיע לכל הספקים)
  const why = WHY.includes(x.why) ? x.why : '';
  if (!why) return { ok: false, err: 'בחרו מטרה: לחנות, להזמנה או שניהם' };
  const d = { n, nk: keyOf(n, PM).slice(0, 200), gen, sups: gen ? [] : ids, supN: gen ? [] : names, why };
  const qs = String(x.q == null ? '' : x.q).trim().replace(',', '.');
  if (qs !== '') {
    const q = Number(qs);
    if (!isFinite(q) || q <= 0 || q > MAXQ) return { ok: false, err: 'כמות לא תקינה (מספר חיובי עד ' + MAXQ + ')' };
    d.q = Math.round(q * 1000) / 1000;
  }
  const c = x.cust && typeof x.cust === 'object' ? x.cust : null;
  if (c && (clean(c.nm) || digits(c.ph))) {
    const nm = clean(c.nm, 60), ph = digits(c.ph);
    if (ph && !phOk(ph)) return { ok: false, err: 'טלפון הלקוח לא תקין' };
    if (!nm && !ph) return { ok: false, err: 'פרטי לקוח חסרים' };
    d.cust = { nm, ph };
    if (typeof c.cid === 'string' && ID.test(c.cid)) d.cust.cid = c.cid;
  }
  const o = x.ord && typeof x.ord === 'object' ? x.ord : null;
  if (o && typeof o.id === 'string' && ID.test(o.id)) d.ord = { id: o.id, no: Number.isInteger(+o.no) ? +o.no : 0 };
  const pr = prOf(x.pr); if (pr) d.pr = pr;
  if (UR.includes(x.ur)) d.ur = x.ur;
  const vr = vrOf(x.vr); if (vr.length) d.vr = vr;
  if (!gen && x.sx && typeof x.sx === 'object') { const sx = {}; ids.forEach((id) => { const t = clean(x.sx[id], 150); if (t) sx[id] = t; }); if (Object.keys(sx).length) d.sx = sx; }
  return { ok: true, d };
}
// 6.12.2026: pr – המוצר מהמלאי שנבחר לפריט { id?, bc?, sku? } (רשות; רק בפריט שנבחר מהמלאי). מנורמל להשוואה עם שורת חשבונית
const bcN = (v) => clean(v, 80).toLowerCase();
const skuN = (v) => clean(v, 80).replace(/\s+/g, '').toLowerCase();
function prOf(p) {
  if (!p || typeof p !== 'object') return null;
  const o = {}, id = clean(p.id, 80), bc = bcN(p.bc), sku = skuN(p.sku);
  if (id) o.id = id; if (bc) o.bc = bc; if (sku) o.sku = sku;
  return Object.keys(o).length ? o : null;
}
// היסטוריה: מוסיף רשומה ושומר רק את 30 האחרונות
function hAdd(h, e) { const a = (Array.isArray(h) ? h : []).concat([e]); return a.slice(-MAXH); }

// forSup(items, supId) → הפריטים הפתוחים של הספק: המשויכים אליו ואחריהם כל הפריטים הכלליים (all: true = "מופיע לכל הספקים")
function forSup(items, supId) {
  const L = (Array.isArray(items) ? items : []).filter((x) => x && x.st === 'open');
  if (!ID.test(String(supId || ''))) return [];
  const own = L.filter((x) => !x.gen && Array.isArray(x.sups) && x.sups.includes(supId)).map((it) => ({ it, all: false }));
  const gen = L.filter((x) => x.gen).map((it) => ({ it, all: true }));
  const wk = (r) => (r.it.ur === 'week' ? 1 : 0); // הלא דחופים בסוף
  return own.concat(gen).sort((a, b) => wk(a) - wk(b));
}
// השם של הפריט אצל ספק מסוים (sx), ושורה להזמנה: שם + כמות + "לא דחוף"
const nameAt = (it, sid) => { const t = it && it.sx && typeof it.sx === 'object' && Object.prototype.hasOwnProperty.call(it.sx, sid) ? clean(it.sx[sid], 150) : ''; return t || (it && it.n) || ''; };
// vr (רשות) – הצבעים / הגדלים שחסרים, למוצר עם ברקוד אחד (prod.cols)
const vrOf = (a) => [...new Set((Array.isArray(a) ? a : []).filter((v) => typeof v === 'string').map((v) => clean(v, 30)).filter(Boolean))].slice(0, 40);
const vrT = (it) => { const v = vrOf(it && it.vr); return v.length ? ': ' + v.join(', ') : ''; };
// צבעים וגדלים – לא חלק משם המוצר (groupAll)
const COLW = 'אדום|אדומ|כחול|ירוק|צהוב|שחור|לבנ|ורוד|סגול|כתומ|אפור|חומ|זהוב|תכלת|טורקיז|בורדו|בז|קרמ|זהב|כספ|כסופ|שקופ|לילכ|מנטה|נחושת|רוזגולד|רוז|גולד|סילבר|אפרסק|חרדל|פוקסיה|שמנת|צבעוני|קטנ|גדול|בינוני|ענק|בהיר|כהה|נייבי|פודרה|מוקה|פסטל|מטאלי';
const COL1 = new RegExp('^ה?(' + COLW + ')(ה|ת|ימ|ות|ית|יות|יימ)?$'), SZ1 = /^(red|blue|green|yellow|black|white|pink|purple|orange|grey|gray|brown|gold|silver|beige|big|mini|מיני|xs|s|m|l|xl|xxl|xxxl|[2-5]xl|small|medium|large|מידה|מידות|צבע|צבעימ|גודל|קוטר|מס|מספר|אינצ|אינטש|סמ|ממ|מ|מטר|ליטר|מל|ל|גרמ|גר|קג|יח|יחידות|x|\*)$/;
const fin = (w) => w.replace(/ך/g, 'כ').replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ');
// מילים שלא משנות איזה מוצר זה (סט, דגם, יוקרתי…)
const FLUFF = /^(סט|סטימ|סדרה|סדרת|דגמ|מארז|מארזי|חבילה|חבילת|אריזה|אריזת|עמ|של|set|pack|new|premium|luxury|deluxe|דלוקס|פרימיומ|יוקרה|(יוקרתי|מהודר|איכותי|מעוצב|חדש|קלאסי|חגיגי|אלגנטי|מפואר|מיוחד)(ת|ה|ימ|ות)?)$/;
const RAW = new Map(); // שם → מילים, כדי לא לפרק כל שם מחדש בכל ציור
function rawW(n) {
  let r = RAW.get(n); if (r) return r;
  const W = clean(n, 200).toLowerCase().replace(/(\d)[.,](\d)/g, '$1$2').replace(/["'׳״`’]/g, '').replace(/[^0-9a-zא-ת]+/g, ' ').trim().split(' ').map(fin)
    .filter((w) => w && !/^\d+([x*]\d+)*[a-zא-ת]{0,4}$/.test(w) && !SZ1.test(w));
  r = W.filter((w, i) => (!i || !COL1.test(w)) && !FLUFF.test(w)); // המילה הראשונה היא שם המוצר (לבנה, שמנת, קרם)
  if (!r.length) r = W.slice(0, 1);
  if (RAW.size > 20000) RAW.clear();
  RAW.set(n, r); return r;
}
const bare = (w) => w.replace(/^([א-ת]{2,}?)(אות|ות|ימ|ת|ה)$/, '$1');
// שם המוצר עצמו: יחיד ורבים יחד (כוס/כוסות, צלחת/צלחות, מפה/מפות), אבל מגב ≠ מגבת. V = כל המילים שיש בחנות
function headOf(w, V) {
  let m = /^([א-ת]{2,}?)(אות|ות)$/.exec(w);
  if (m && m[2] === 'אות' && !V.has(m[1] + 'ה') && !V.has(m[1] + 'ת')) m = [w, m[1] + 'א', 'ות'];
  if (m) { const b = m[1]; return V.has(b + 'ת') || V.has(b + 'ה') || (!V.has(b) && b.length > 2) ? b + '~' : V.has(b) ? b : w; }
  m = /^([א-ת]{2,})ימ$/.exec(w); if (m) return V.has(m[1]) || m[1].length > 2 ? m[1] : w;
  return w.replace(/^([א-ת]{2,})[תה]$/, '$1~');
}
const near1 = (a, b) => { // אות אחת שונה, חסרה או מיותרת
  if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
  let x = a.length - 1, y = b.length - 1; while (x >= i && y >= i && a[x] === b[y]) { x--; y--; } return x - i < 1 && y - i < 1;
};
/* groupAll([{id,n,cat,sub,sep}]) → Map id → {k,h,f,s,u}
   k – הקטגוריה שבה מציגים (בלי קטגוריה – של המוצר הכי דומה, אחרת '') · h – קבוצת שם ראשי: רק קרבה ברשימה
   f – אותו מוצר בצבע / גודל אחר · s – סדר בתוך h · u – תת-קטגוריה אחת לכל h, כדי שלא תתפצל
   sep (prod.sep) – המשתמש הפריד: מוצרים עם אותו ערך הם קבוצה בפני עצמה. משנה רק את f, לא את המקום ברשימה */
function groupAll(L) {
  const V = new Set(), R = new Map(); L.forEach((p) => rawW(p.n).forEach((w) => V.add(w)));
  const G = new Map(); // קבוצה = אותה קטגוריה ואותן מילים
  L.forEach((p) => {
    const w = rawW(p.n), h = w.length ? headOf(w[0], V) : '', T = [...new Set(w.slice(1).map(bare))].filter((t) => t !== bare(w[0])).sort();
    const f = p.sep ? '§' + p.sep : [h].concat(T).join(' ') || '?' + p.id, k = p.cat || '', key = k + '|' + f;
    let g = G.get(key); if (!g) G.set(key, g = { key, k, h: h || f, f, T, B: [...new Set((w.length ? [bare(w[0])] : []).concat(T))], s: f, sep: !!p.sep, u: '', ids: [], c0: k });
    g.ids.push(p.id); if (p.sub && (!g.u || p.sub < g.u)) g.u = p.sub;
  });
  const A = [...G.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
  // שגיאת כתיב באות אחת בשם הראשי (לא בשמות קצרים) – קרוב לשם הנפוץ יותר
  const HN = new Map(); A.forEach((g) => { HN.set(g.h, (HN.get(g.h) || 0) + g.ids.length); });
  const by = new Map(), HM = new Map();
  [...HN].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).forEach(([h]) => {
    const n = (x) => x.replace('~', '').length, l = by.get(h[0]) || by.set(h[0], []).get(h[0]), t = l.find((x) => (Math.min(n(x), n(h)) > 4 || (n(x) !== n(h) && Math.max(n(x), n(h)) > 3)) && near1(x, h)); if (t) HM.set(h, t); else l.push(h);
  });
  A.forEach((g) => { g.h = HM.get(g.h) || g.h; });
  // בלי קטגוריה: ליד המוצר הכי דומה. מילה נדירה שווה יותר ממילה נפוצה, ואותו שם ראשי – הכי הרבה
  const I = new Map(), add = (g) => g.B.forEach((t) => { if (t.length > 2 || t === g.B[0]) (I.get(t) || I.set(t, []).get(t)).push(g); });
  const SP = new Map(); // הופרדו יחד – נשארים יחד גם אם לחלקם אין קטגוריה
  A.filter((g) => g.k).forEach((g) => { add(g); if (g.sep && !SP.has(g.f)) SP.set(g.f, g); });
  A.filter((g) => !g.k).sort((a, b) => b.ids.length - a.ids.length || (a.key < b.key ? -1 : 1)).forEach((g) => {
    const o = g.sep && SP.get(g.f); if (o) { g.k = o.k; g.h = o.h; return; }
    const P = new Map(); g.B.forEach((t) => { const l = I.get(t) || []; l.forEach((o) => P.set(o, (P.get(o) || 0) + 1 / (1 + Math.log(l.length)))); });
    let best = null, v = 0; P.forEach((n, o) => { const x = n + (o.h === g.h ? 5 : 0) + (o.f === g.f ? 5 : 0) + (o.c0 ? 0.01 : 0); if (x > v) { v = x; best = o; } });
    if (best) { g.k = best.k; g.h = best.h; if (best.f !== g.f) g.s = best.s + ' ' + g.f; }
    add(g);
  });
  // באותו שם ראשי: בלי תוספת + תוספת אחת ויחידה (כוסות יוקרתיות / כוסות קריסטל) = אותו מוצר
  const H = new Map(); A.forEach((g) => { const k = g.k + '|' + g.h; (H.get(k) || H.set(k, []).get(k)).push(g); });
  H.forEach((l) => {
    const u = l.map((g) => g.u).filter(Boolean).sort()[0] || '', F = [...new Set(l.filter((g) => !g.sep).map((g) => g.f))];
    const T = new Map(l.map((g) => [g.f, g])), root = F.filter((f) => !T.get(f).T.length), one = F.filter((f) => T.get(f).T.length);
    const to = root.length === 1 && one.length === 1 && one[0].split(' ')[0] === root[0] && T.get(one[0]).T.length <= 2 ? root[0] : null;
    const SM = new Map(); l.forEach((g) => { if (to && !g.sep) g.f = to; const s = SM.get(g.f); if (s === undefined || g.s < s) SM.set(g.f, g.s); });
    l.forEach((g) => { g.u = u; g.s = SM.get(g.f); g.ids.forEach((id) => R.set(id, { k: g.k, h: g.h, f: g.k + '|' + g.f, s: g.s, u })); });
  });
  return R;
}
const lineAt = (it, sid) => nameAt(it, sid) + vrT(it) + (it.q ? ' – כמות ' + fmtQ(it.q) : '') + (it.ur === 'week' ? ' (לשבוע הקרוב, לא דחוף)' : '');
// bundle(מוצר, idOf) → { sups:[{id,name}], sx }: ספק המוצר (sup) וכל הספקים באוסף (alts [{ sup, n?, bc? }]). idOf(שם) → מזהה ספק. עד 10 ספקים
function bundle(p, idOf) {
  const G = new Map(), put = (nm, t) => { nm = clean(nm, 60); const id = nm && idOf(nm); if (!id || !ID.test(id)) return; if (!G.has(id)) { if (G.size >= MAXS) return; G.set(id, { id, name: nm, t: [] }); } const g = G.get(id); if (!g.t.includes(t)) g.t.push(t); };
  const n0 = clean(p && p.name, MAXN);
  put(p && p.sup, n0);
  (p && Array.isArray(p.alts) ? p.alts : []).forEach((a) => { if (a && typeof a === 'object') put(a.sup, (clean(a.n, 60) || n0) + (a.bc ? ' (ברקוד ' + clean(a.bc, 30) + ')' : '')); });
  const sx = {}; G.forEach((g) => { const t = g.t.join(' / ').slice(0, 150); if (t !== n0) sx[g.id] = t; });
  return { sups: [...G.values()].map((g) => ({ id: g.id, name: g.name })), sx };
}
// groups(items, sups, so, PM) → קבוצות לתצוגה לפי ספק. sups: [{id,name}] (ספקי העסק), so: שורות "להזמין מספקים" ({sup (שם), …}).
// ספק מופיע אם יש לו פריט משויך או שורה מ"להזמין מספקים". שורת so משויכת לספק לפי שם מנורמל; אחרת – קבוצה משלה (id לפי השם).
// כל קבוצה: { id, name, known, L: [{it, all}], O: [שורות so] }. הפריטים הכלליים בכל קבוצה (L עם all).
function groups(items, sups, so, PM) {
  const S = (Array.isArray(sups) ? sups : []).filter((s) => s && ID.test(String(s.id || '')));
  const byKey = new Map(S.map((s) => [keyOf(s.name, PM), s]));
  const G = new Map();
  const get = (id, name, known) => { if (!G.has(id)) G.set(id, { id, name, known, L: [], O: [] }); return G.get(id); };
  const open = (Array.isArray(items) ? items : []).filter((x) => x && x.st === 'open');
  // מזהה ספק מהענן נכנס לנתיב (hsph/{id}) – רק מזהה בתבנית מותרת
  open.forEach((x) => { if (x.gen || !Array.isArray(x.sups)) return; x.sups.forEach((id, i) => { if (typeof id !== 'string' || !ID.test(id)) return; const s = S.find((y) => y.id === id); get(id, s ? s.name : clean((x.supN || [])[i], 60) || id, !!s); }); });
  (Array.isArray(so) ? so : []).forEach((r) => { const nm = clean(r && r.sup, 60); if (!nm) return; const s = byKey.get(keyOf(nm, PM)); (s ? get(s.id, s.name, true) : get(nameId(nm), nm, false)).O.push(r); });
  const out = [...G.values()];
  out.forEach((g) => { g.L = forSup(open, g.id); });
  return out.filter((g) => ID.test(g.id)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
}

// הצעת ספקים לשם מוצר. ctx: { idx: אינדקס של xIndex (שמות מוצרים מחשבוניות), items: פריטי חוסרים קיימים (כל מצב),
//   prods: מוצרי הקטלוג [{name, sup}], sups: [{id,name}] }. מחזיר עד 5: [{ id, name, src: 'prev'|'inv'|'cat', s }]
const MIN = 0.7;
function xIndex(hsx, PM) {
  const P = [];
  (Array.isArray(hsx) ? hsx : []).forEach((d) => { if (!d || !ID.test(String(d.id || ''))) return; (Array.isArray(d.it) ? d.it : []).forEach((k, i) => { if (typeof k === 'string' && k) P.push({ id: d.id + '#' + i, name: k, sup: d.id }); }); });
  return PM && P.length ? PM.index(P) : null;
}
// אינדקס של מוצרי הקטלוג (prod.sup = שם ספק חופשי) – רק מוצרים שהספק שלהם הוא אחד מספקי העסק (לפי שם מנורמל)
function catIndex(prods, sups, PM) {
  if (!PM || !Array.isArray(prods) || !prods.length) return null;
  const byKey = new Map((Array.isArray(sups) ? sups : []).filter((s) => s && ID.test(String(s.id || ''))).map((s) => [keyOf(s.name, PM), s.id]));
  const P = prods.filter((p) => p && p.name && typeof p.sup === 'string' && byKey.has(keyOf(p.sup, PM))).map((p, i) => ({ id: 'c' + i, name: p.name, al: p.al, sup: byKey.get(keyOf(p.sup, PM)) }));
  return P.length ? PM.index(P) : null;
}
function suggest(name, ctx, PM) {
  const n = clean(name, 200); if (n.length < 2) return [];
  ctx = ctx || {};
  const S = (Array.isArray(ctx.sups) ? ctx.sups : []).filter((s) => s && ID.test(String(s.id || '')));
  const nameOf = (id) => { const s = S.find((y) => y.id === id); return s ? s.name : ''; };
  const R = new Map();
  const put = (id, src, s) => { const nm = nameOf(id); if (!nm) return; const r = R.get(id); if (!r || s > r.s) R.set(id, { id, name: nm, src, s }); };
  const nk = keyOf(n, PM);
  (Array.isArray(ctx.items) ? ctx.items : []).forEach((x) => { if (x && !x.gen && x.nk === nk && Array.isArray(x.sups)) x.sups.forEach((id) => { if (typeof id === 'string' && ID.test(id)) put(id, 'prev', 3); }); });
  if (PM && ctx.idx) PM.search(ctx.idx, n, { limit: 40, min: MIN }).forEach((h) => put(h.p.sup, 'inv', h.s));
  const cidx = ctx.cidx || (Array.isArray(ctx.prods) ? catIndex(ctx.prods, S, PM) : null);
  if (PM && cidx) PM.search(cidx, n, { limit: 20, min: MIN }).forEach((h) => put(h.p.sup, 'cat', h.s));
  return [...R.values()].sort((a, b) => b.s - a.s || String(a.name).localeCompare(String(b.name), 'he')).slice(0, 5);
}

// ---------- מוצרים מתאימים בזמן הקלדת שם (20.11.2026) ----------
// prevIndex(items, PM, skipId) → אינדקס של שמות חוסרים קודמים (פתוחים / ממתינים / הגיעו; לא נמחקו, לא נדחו, לא skipId). שם אחד לכל מפתח – החדש ביותר.
//   כל רשומה: { id, name, sups: [{ id, name }] } (ספקי החוסר, מ-sups/supN; פריט כללי – בלי ספקים)
function prevIndex(items, PM, skipId) {
  if (!PM) return null;
  const L = (Array.isArray(items) ? items : []).filter((x) => x && typeof x.n === 'string' && clean(x.n) && x.st !== 'del' && x.st !== 'rej' && x.id !== skipId && ID.test(String(x.id || '')))
    .sort((a, b) => (+b.ut || +b.t || 0) - (+a.ut || +a.t || 0));
  const seen = new Set(), P = [];
  L.forEach((x) => { const k = keyOf(x.n, PM); if (!k || seen.has(k)) return; seen.add(k);
    const sups = x.gen || !Array.isArray(x.sups) ? [] : x.sups.map((id, i) => ({ id, name: clean((x.supN || [])[i], 60) })).filter((s) => typeof s.id === 'string' && ID.test(s.id));
    P.push({ id: 'h' + P.length, name: clean(x.n, MAXN), sups }); });
  return P.length ? PM.index(P) : null;
}
// picks(name, { prod: אינדקס המלאי (PM.index), prev: prevIndex }, PM) → עד 6 הצעות [{ n, k, src: 'prod'|'prev', sups: [{ id?, name }], s }].
// המלאי קודם, אחריו חוסרים קודמים; בלי כפילויות לפי PM.key. סף PICK_MIN (0.6): רוב המילים שהוקלדו צריכות להתאים.
// 21.11.2026: עד 2 מקומות (PICK_PREV) שמורים לחוסרים קודמים, אם יש כאלה; מקום שמור שלא נוצל – המלאי ממלא אותו.
// הצעה יחידה שזהה בדיוק לשם שהוקלד – אין רשימה (אין מה לבחור).
const PICK_MIN = 0.6, PICK_MAX = 6, PICK_PREV = 2;
function picks(name, ctx, PM) {
  const n = clean(name, 200); if (n.length < 2 || !PM) return [];
  ctx = ctx || {};
  const P = [], Q = [];
  const cand = (A, nm, src, sups, s) => { const t = clean(nm, MAXN), k = keyOf(t, PM); if (!t || !k || A.some((c) => c.k === k)) return; A.push({ n: t, k, src, sups, s }); };
  try { if (ctx.prod) PM.search(ctx.prod, n, { limit: PICK_MAX * 2, min: PICK_MIN }).forEach((h) => { const sp = h.p && typeof h.p.sup === 'string' ? clean(h.p.sup, 60) : ''; cand(P, h.p && h.p.name, 'prod', sp ? [{ name: sp }] : [], h.s); const c = P[P.length - 1]; if (c && h.p && c.n === clean(h.p.name, MAXN) && !c.pr) { const pr = prOf({ id: h.p.id != null ? String(h.p.id) : '', bc: h.p.barcode, sku: h.p.sku }); if (pr) c.pr = pr; } }); } catch (e) { /* */ }
  try { if (ctx.prev) PM.search(ctx.prev, n, { limit: PICK_MAX * 2, min: PICK_MIN }).forEach((h) => cand(Q, h.p.name, 'prev', (h.p.sups || []).slice(0, MAXS), h.s)); } catch (e) { /* */ }
  const seen = new Set(), op = [], oq = [];
  const take = (c, to) => { if (seen.has(c.k) || op.length + oq.length >= PICK_MAX) return; seen.add(c.k); to.push(c); };
  P.slice(0, PICK_MAX - PICK_PREV).forEach((c) => take(c, op));
  Q.filter((c) => !seen.has(c.k)).slice(0, PICK_PREV).forEach((c) => take(c, oq)); // המקומות השמורים
  P.slice(PICK_MAX - PICK_PREV).forEach((c) => take(c, op)); // מקום שמור שלא נוצל – למלאי
  Q.forEach((c) => take(c, oq));
  const out = op.concat(oq);
  if (out.length === 1 && out[0].k === keyOf(n, PM)) return [];
  return out;
}

// split(L) → { need: שורות שעוד צריך להזמין, done: שורות של פריטים שכבר סומנו "הוזמן" (it.od) }. L: [{it, all}] (g.L של groups)
function split(L) {
  const need = [], done = [];
  (Array.isArray(L) ? L : []).forEach((r) => { if (!r || !r.it) return; (r.it.od && typeof r.it.od === 'object' ? done : need).push(r); });
  return { need, done };
}
// הודעת וואטסאפ לספק: הפריטים שלו, הכלליים ושורות "להזמין מספקים" – שם וכמות בלבד (בלי פרטי לקוחות). פריט שכבר הוזמן (od) לא נכלל
function waText(g, biz) {
  const L = [];
  split(g && g.L).need.forEach((r) => L.push('• ' + lineAt(r.it, g.id)));
  (g && g.O || []).forEach((r) => L.push('• ' + clean(r.n, 120) + (typeof r.qty === 'number' ? ' – כמות ' + fmtQ(r.qty) : '')));
  return 'שלום' + (g && g.name ? ' ' + g.name : '') + ',\n' + (biz ? 'מ' + biz + '. ' : '') + 'אנחנו צריכים:\n' + L.join('\n') + '\nתודה!';
}
// הודעה ללקוח שהמוצר הגיע
function custText(it, biz) {
  const nm = it && it.cust && it.cust.nm ? ' ' + it.cust.nm : '';
  return 'שלום' + nm + ',\nהמוצר "' + (it && it.n || '') + '" שביקשת הגיע' + (biz ? ' ל' + biz : ' לחנות') + '.\nאפשר לבוא לאסוף. תודה!';
}

// ---------- שלב 2: הורדה אוטומטית בקליטת חשבונית ספק ----------
// matchInv(items, inv, PM) → [{ id, it, k: 'inv' (הגיע כולו) | 'part' (חלקי, נשאר ההפרש), got, q0?, q?, ln: [שמות השורות] }]
// inv: { id ('i'+בקשה), sup, supId?, inv, at? (מ"ש), lines: [{ n, qty }] }. סף מחמיר – עדיף לפספס מאשר להוריד בטעות (סבב בדיקה 1, 19.11.2026):
//  • רק פריט פתוח, שנוסף לפני החשבונית (t ≤ at), שלא טופל כבר באותה חשבונית (h עם pinv), שלא הוחזר ידנית אחרי החשבונית
//    (undo / unp / res עם t ≥ at), ושספק החשבונית הוא אחד מספקיו (לפי supId; אין supId – לפי שם מנורמל) או פריט כללי.
//  • מילים: זהה, יחיד/רבים (ים / ות, וגם ה/ת → ות במילה של 4+ אותיות) או כתיב מלא/חסר (ו/י, 4+ אותיות). הוספה או הסרה של ה'
//    בסוף לבד אינה התאמה ("חלב" ≠ "חלבה"). לפחות מילה אחת זהה בדיוק.
//  • מספר מתאים רק למספר עם אותה יחידה: "3%" רק ל-"3%" (לא ל-"3 ליטר"); מספר בלי יחידה – לכל יחידה חוץ מאחוז.
//  • המילה הראשונה בשורה (שאינה מספר / יחידה) היא מילה של הפריט ("משקה יוגורט" לא מוריד "יוגורט"),
//    והפריט מכסה לפחות חצי ממילות השורה ("מסטיק ללא סוכר" לא מוריד "סוכר").
//  • כמה פריטים שכל מילותיהם בשורה: יורד רק הספציפי ביותר, ורק אם השאר כלולים בו ("חלב" ⊂ "חלב 3%").
//    שני פריטים שאינם כלולים זה בזה ("שוקולד" ו"חלב" בשורה "שוקולד חלב") או זהים – לא יורד אף אחד.
//  • פריט (בכל מצב) שכבר טופל באותה חשבונית "תופס" את השורות שלו (עיבוד חוזר לא מוריד פריט אחר במקומו).
//  • כמות: פריט בלי כמות – יורד כולו. עם כמות – סכום הכמויות בשורות (ביחידות של שורת החשבונית); פחות מהנדרש = חלקי;
//    אין כמות ידועה בשורות – לא יורד.
const r3 = (v) => Math.round(v * 1000) / 1000;
const UNIT = { 'אחוז': '%', 'ליטר': 'l', 'ליטרימ': 'l', 'ל': 'l', 'מל': 'ml', 'מיליליטר': 'ml', 'גרמ': 'g', 'גר': 'g', 'ג': 'g', 'קג': 'kg', 'קילו': 'kg',
  'יח': 'u', 'יחידות': 'u', 'יחידה': 'u', 'מטר': 'm', 'מ': 'm', 'סמ': 'cm', 'ממ': 'mm' };
// טקסט → { w: מילים (בלי מספרים ויחידות), n: מספרים עם יחידה ['3|%', '1|l'] }
function toks(PM, s) {
  const raw = String(s == null ? '' : s).replace(/(\d)\s*%/g, '$1 אחוז ');
  const W = PM.words(raw), w = [], n = [];
  for (let i = 0; i < W.length; i++) {
    const t = W[i];
    if (/^\d+(\.\d+)?$/.test(t)) { const u = UNIT[W[i + 1]]; if (u) i++; n.push(String(+t) + '|' + (u || '')); }
    else if (!UNIT[t]) w.push(t);
  }
  return { w: [...new Set(w)], n: [...new Set(n)] };
}
const HEBW = /^[א-ת]+$/;
const skel = (x) => x[0] + x.slice(1).replace(/[וי]/g, '');
const plural = (x, y) => y === x + 'ימ' || y === x + 'ות' || (x.length >= 4 && /[הת]$/.test(x) && y === x.slice(0, -1) + 'ות');
// 2 – זהה, 1 – אותה מילה (יחיד/רבים, כתיב מלא/חסר), 0 – לא
function wEq(a, b) {
  if (a === b) return 2;
  if (!HEBW.test(a) || !HEBW.test(b)) return 0;
  if (plural(a, b) || plural(b, a)) return 1;
  if (a.length >= 4 && b.length >= 4 && Math.abs(a.length - b.length) <= 2 && skel(a) === skel(b)) return 1;
  return 0;
}
const nEq = (a, b) => { const [x, u] = a.split('|'), [y, v] = b.split('|'); return x === y && (u === v || (!u && v !== '%')); };
// כל מילות הפריט ומספריו נמצאים בשורה?
const inLine = (c, l) => c.w.every((a) => l.w.some((b) => wEq(a, b))) && c.n.every((a) => l.n.some((b) => nEq(a, b)));
// בנוסף לכך: מילה זהה, המילה הראשונה בשורה של הפריט, וכיסוי של חצי ממילות השורה
function fits(c, l) {
  if (!c.w.some((a) => l.w.includes(a))) return false;
  if (!c.w.some((a) => wEq(a, l.w[0]))) return false;
  return l.w.filter((b) => c.w.some((a) => wEq(a, b))).length * 2 >= l.w.length;
}
// c1 כלול ב-c2 (כל מילה ומספר של c1 נמצאים ב-c2)
const sub = (c1, c2) => c1.w.every((a) => c2.w.some((b) => wEq(a, b))) && c1.n.every((a) => c2.n.some((b) => nEq(a, b)));
// 6.12.2026 (החלטת בעל העסק): התאמה "בטוחה" – יורדת אוטומטית בלי לשאול. שורה בטוחה לפריט אם:
//   (1) קוד זהה: הפריט נבחר מהמלאי (pr) ולשורה אותו מזהה מוצר (pid = pr.id), או אותו ברקוד (bc), או אותו קוד פריט (sku); או
//   (2) שם מנורמל זהה בדיוק (keyOf של שם הפריט = keyOf של שם השורה, לא "כלול" ולא דומה) וגם ספק תואם – ספק החשבונית הוא ספק הפריט, או פריט כללי.
//   פריט בטוח (sf) = כל השורות שהותאמו לו בטוחות. שורה שהקוד שלה תואם לפריט אחד בדיוק משויכת אליו גם כשהשם שונה. כל השאר – הצעה לאישור העובד.
function codeEq(pr, l) { return !!pr && ((!!pr.id && !!l.pid && pr.id === l.pid) || (!!pr.bc && !!l.bc && pr.bc === l.bc) || (!!pr.sku && !!l.sku && pr.sku === l.sku)); }
// opts.any (2.12.2026): גם פריטים של ספק אחר (הצעה בלבד – העובד מאשר); so בתוצאה = ספק החשבונית הוא ספק הפריט
function matchInv(items, inv, PM, opts) {
  if (!PM || typeof PM.words !== 'function') return [];
  inv = inv || {};
  const pid = String(inv.id || ''); if (!ID.test(pid)) return [];
  const sid = typeof inv.supId === 'string' && ID.test(inv.supId) ? inv.supId : '';
  const sk = clean(inv.sup, 60) ? keyOf(clean(inv.sup, 60), PM) : '';
  const at = typeof inv.at === 'number' && isFinite(inv.at) ? inv.at : Date.now();
  const lines = (Array.isArray(inv.lines) ? inv.lines : []).slice(0, 200).map((l) => Object.assign({ nm: clean(l && l.n, 300), qty: l && typeof l.qty === 'number' && isFinite(l.qty) && l.qty > 0 ? l.qty : 0,
    pid: clean(l && l.pid, 80), /* nm – שם השורה (n של toks הוא רשימת המספרים; לפני 6.12.2026 השם נדרס ו-ln הציג מספרים) */ bc: bcN(l && l.bc), sku: skuN(l && l.sku) }, toks(PM, l && l.n)))
    .filter((l) => l.w.length || l.pid || l.bc || l.sku);
  if (!lines.length) return [];
  const supOk = (x) => x.gen || (Array.isArray(x.sups) && (sid ? x.sups.includes(sid) : !!sk && (Array.isArray(x.supN) ? x.supN : []).some((n) => clean(n) && keyOf(clean(n, 60), PM) === sk)));
  const hh = (x) => (Array.isArray(x.h) ? x.h : []).filter((e) => e && typeof e === 'object');
  const done = (x) => hh(x).some((e) => e.pinv === pid);
  const back = (x) => hh(x).some((e) => ['undo', 'unp', 'res'].includes(e.k) && typeof e.t === 'number' && e.t >= at);
  const C = (Array.isArray(items) ? items : []).filter((x) => x && typeof x.id === 'string' && ID.test(x.id) && typeof x.n === 'string'
    && (done(x) || (x.st === 'open' && typeof x.t === 'number' && x.t <= at && !back(x) && ((opts && opts.any) || supOk(x)))))
    .map((x) => Object.assign({ x, cl: done(x), pr: prOf(x.pr), k: keyOf(x.n, PM) }, toks(PM, x.n))).filter((c) => c.w.length || c.pr);
  if (!C.some((c) => !c.cl)) return [];
  const got = new Map(); // id → { q, unk, ln, sf }
  const add = (c, l, safe) => { const g = got.get(c.x.id) || { q: 0, unk: 0, ln: [], sf: true }; if (l.qty) g.q += l.qty; else g.unk++; if (g.ln.length < 5) g.ln.push(l.nm); if (!safe) g.sf = false; got.set(c.x.id, g); };
  lines.forEach((l) => {
    const K = C.filter((c) => codeEq(c.pr, l));
    if (K.length === 1) { if (!K[0].cl) add(K[0], l, true); return; } // קוד זהה – השורה של הפריט הזה (פריט שכבר טופל בחשבונית "תופס" אותה)
    if (K.length > 1 || !l.w.length) return; // קוד של כמה פריטים – לא מורידים
    const T = C.filter((c) => c.w.length && inLine(c, l)); if (!T.length) return;
    const top = T.filter((c) => T.every((d) => sub(d, c))); // פריט שכל השאר כלולים בו
    if (top.length !== 1) return; // לא כלולים זה בזה, או זהים – לא מורידים אף אחד
    const c = top[0]; if (c.cl || !fits(c, l)) return;
    add(c, l, !!c.k && c.k === keyOf(l.nm, PM) && !!supOk(c.x));
  });
  const out = [];
  C.forEach(({ x, cl }) => { const g = got.get(x.id); if (!g || cl) return;
    const base = { id: x.id, it: x, got: r3(g.q), ln: g.ln, so: !!supOk(x), sf: !!g.sf };
    if (!(typeof x.q === 'number' && x.q > 0)) { out.push(Object.assign(base, { k: 'inv' })); return; }
    if (!(g.q > 0)) return; // יש כמות נדרשת ואין כמות ידועה בחשבונית – לא מורידים
    const nq = r3(x.q - g.q);
    if (nq <= 0) out.push(Object.assign(base, { k: 'inv' }));
    else if (nq < x.q) out.push(Object.assign(base, { k: 'part', q0: x.q, q: nq }));
  });
  return out;
}
// רשומת היסטוריה להורדה מחשבונית (החוזה בכללים): { k: 'inv'|'part', t, byN, u, pinv, inv, sup, q0?, q? }
// au: true – ירד אוטומטית (התאמה בטוחה, בלי אישור העובד). מי ומתי – byN/u/t כמו בכל רשומה
function invEntry(r, inv, t, byN, u, au) {
  const e = { k: r.k, t, byN, u, pinv: String(inv && inv.id || ''), inv: clean(inv && inv.inv, 30), sup: clean(inv && inv.sup, 60) };
  if (au) e.au = true;
  if (r.k === 'part') { e.q0 = r.q0; e.q = r.q; }
  return e;
}
// ביטול הגעה חלקית: רק אם הרשומה האחרונה היא 'part' והכמות עדיין כמו שהשאירה. מחזיר את הכמות לשחזור, או null
function unpartQ(x) {
  const h = x && Array.isArray(x.h) ? x.h : [], e = h[h.length - 1];
  return x && x.st === 'open' && e && e.k === 'part' && typeof e.q0 === 'number' && e.q === x.q ? e.q0 : null;
}

// ---------- 27.11.2026: "מה נרשם ומה תוקן" ----------
const supT = (gen, supN) => (gen ? 'כללי' : (Array.isArray(supN) ? supN : []).map((n) => clean(n, 60)).filter(Boolean).join(', ') || '—');
const qOf = (v) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : null);
const sameSet = (a, b) => { const A = (Array.isArray(a) ? a : []).map(String), B = (Array.isArray(b) ? b : []).map(String); return A.length === B.length && A.every((x) => B.includes(x)); };
// orOf(old, d) → הערכים המקוריים של הפריט (old) אם המאשר שינה שם / ספקים / כמות / מטרה בעריכה (d – תוצאת build); אחרת null
function orOf(old, d) {
  if (!old || !d) return null;
  const supCh = !!old.gen !== !!d.gen || (!d.gen && !sameSet(old.sups, d.sups));
  const ch = clean(old.n, MAXN) !== clean(d.n, MAXN) || supCh || qOf(old.q) !== qOf(d.q) || String(old.why || '') !== String(d.why || '');
  if (!ch) return null;
  // בדיוק הערכים שבפריט (הכללים בודקים ש-or זהה לפריט לפני האישור)
  const o = { n: String(old.n == null ? '' : old.n), supN: Array.isArray(old.supN) ? old.supN.slice() : [], gen: !!old.gen, why: String(old.why || '') };
  if (typeof old.q === 'number') o.q = old.q;
  return o;
}
// orDiff(x) → [{ k: 'n'|'sup'|'q'|'why', l: תווית, a: מה נרשם, b: מה עכשיו }] – רק מה שהשתנה בין x.or לפריט
function orDiff(x) {
  const o = x && x.or && typeof x.or === 'object' ? x.or : null; if (!o) return [];
  const out = [], add = (k, l, a, b) => { if (a !== b) out.push({ k, l, a, b }); };
  add('n', 'שם', clean(o.n, MAXN), clean(x.n, MAXN));
  add('sup', 'ספקים', supT(o.gen, o.supN), supT(x.gen, x.supN));
  add('q', 'כמות', qOf(o.q) !== null ? fmtQ(o.q) : '—', qOf(x.q) !== null ? fmtQ(x.q) : '—');
  add('why', 'מטרה', WHY_L[o.why] || '—', WHY_L[x.why] || '—');
  return out;
}

const api = { vrOf, vrT, groupAll, UR, UR_L, nameAt, lineAt, bundle, ID, WHY, WHY_L, MAXN, MAXS, MAXH, build, hAdd, forSup, groups, xIndex, catIndex, suggest, prevIndex, picks, PICK_MIN, PICK_PREV, split, waText, custText, intl, phOk, nameId, keyOf, fmtQ, matchInv, codeEq, prOf, invEntry, unpartQ, orOf, orDiff };
if (typeof module === 'object' && module.exports) module.exports = api; else root.HsCore = api;
})(typeof self !== 'undefined' ? self : this);
