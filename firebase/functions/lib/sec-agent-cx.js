'use strict';
// 8.12.2026 – גיטי: "כמה נמכר מ-X" מתוך מכירות כספית (getCxSales). קריאה בלבד – אין כאן שום כתיבה למסד.
// הנתונים וההרשאה – של המסך "מכירות כספית" עצמו (functions/caspit.js), בלי לוגיקה שנייה:
//   • ההרשאה: caspit._core.viewGate = viewW + התוספת cxSales – בדיוק מה ש-phone() בודק לפני cxSales (מנהל / מנהל־על בעסק; עובד רק עם staff/{uid}.cxS,
//     הרשאת ord והתוספת orders). נבדק מחדש בכל הפעלה, מול רשומות טריות.
//   • הנתונים: caspit._core.FNS.cxSales (עם pt:true – כולל "חלקי – עד השעה" של היום), ואז CC.unpackDays / CC.aggDays / CC.itemList – כמו בטלפון.
// הגבלת סניפים (כמו כל נתוני העסק בגיטי): מנהל עם הגבלת סניפים ועובד עם הגבלת סניפים – הכלי לא מוצע ולא מבוצע (הנתונים של כל הקופות).
// עובד (באפליקציה ובערוץ החיצוני) – כמויות בלבד, בלי סכומי כסף (כמו כל גיטי לעובדים).
// שם מוצר / קטגוריה / קופה מהשאלה – טקסט חופשי: מנוקה, מקוצר, ומושווה רק בזיכרון מול הרשימה שחזרה (אין שאילתה שנבנית ממנו). תקרות על כל רשימה.
// ממשק המודול (lib/sec-agent-tools.js): NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor(p), run(name, a, ctx), srcOf(name, a, ctx, at0).

const T = require('./tenant');
const TK = require('./tk-time');
const CC = require('./caspit-core');
const STF = require('./sec-agent-staff');
const CX = () => require('../caspit')._core; // בזמן הקריאה – בלי תלות מעגלית בטעינה

const NAME = 'getCxSales';
const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const RANGE_MAX = 366, DAYS_DEF = 30, LIST_MAX = 20, LIST_DEF = 10, CAND_MAX = 10, BYDAY_MAX = 31, TXT_MAX = 60;
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d });
const DECL = {
  [NAME]: {
    description: 'מכירות מכספית (המסך "מכירות כספית", מתוך "דוח מכירות לפריטים"): כמה נמכר ממוצר, מקטגוריה או מקופה בתקופה, והמוצרים הנמכרים ביותר. קריאה בלבד. '
      + 'תקופה: from/to (YYYY-MM-DD) או days (למשל 14 = שבועיים אחרונים כולל היום). בלי תקופה – 30 הימים האחרונים. עד 366 ימים.',
    parameters: S({
      product: str('שם המוצר או קוד הפריט בכספית, במילים של המשתמש (לא חובה)'),
      category: str('שם קטגוריה (לא חובה)'),
      register: str('שם הקופה / הסניף בכספית (לא חובה)'),
      from: str('מתאריך YYYY-MM-DD'), to: str('עד תאריך YYYY-MM-DD (כולל)'),
      days: { type: 'number', description: 'במקום from/to: מספר הימים האחרונים כולל היום (1 עד 366)' },
      by: { type: 'string', enum: ['product', 'category', 'register'], description: 'בלי מוצר: פירוט לפי מוצר (ברירת מחדל), קטגוריה או קופה' },
      sort: { type: 'string', enum: ['units', 'revenue'], description: 'מיון: יחידות (ברירת מחדל) או פדיון' },
      limit: { type: 'number', description: 'כמה שורות ברשימה (עד 20, ברירת מחדל 10)' },
    }),
  },
};
const NAMES = Object.keys(DECL);
const SCREEN = { [NAME]: '' }; // אין עדיין קישור "למסך" באפליקציה (SCR ב-www/secretary.js) – המקור נכתב בטקסט
const WHERE = { [NAME]: 'מכירות כספית' };
const LABEL = { [NAME]: (a) => 'מכירות כספית' + (a && typeof a.product === 'string' && clean(a.product) ? ' – ' + clean(a.product, 40) : '') };
const PROMPT = 'מכירות מכספית: לשאלה "כמה נמכר מ..." (מוצר, קטגוריה, קופה, תקופה) – הפעילי getCxSales אם הכלי זמין, ועני רק לפי מה שחזר, עם המקור (המסך "מכירות כספית"). '
  + 'יום שמסומן "חלקי – עד השעה" – כתבי זאת ליד המספר. ask בתוצאה (מוצר לא נמצא, או כמה מוצרים דומים) – שאלי את המשתמש לאיזה מהם הכוונה, ואל תנחשי.';

// ---------- עזר ----------
function clean(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || TXT_MAX) : ''; }
const key = (s) => CC.nameKey(s || '');
const R3 = (v) => Math.round((+v || 0) * 1000) / 1000;
const NA = (note, reason) => ({ error: 'not-available', note: note || 'הכלי או המידע לא זמינים.', ...(reason ? { reason } : {}) });
const todayOf = (now) => TK.dayStr(TK.ymdOf(now));
const fmtAt = (ms) => { if (!ms) return ''; const d = new Date(ms); return d.toLocaleDateString('he-IL', { timeZone: TK.TZ, day: 'numeric', month: 'numeric', year: 'numeric' }) + ' ' + d.toLocaleTimeString('he-IL', { timeZone: TK.TZ, hour: '2-digit', minute: '2-digit' }); };
const brLimitedOf = (w) => (w.role === 'manager' ? !w.superadmin && !!w.admin && w.admin.exists === true && Array.isArray(w.admin.get('br')) : Array.isArray(w.mine));

// ---------- מה מוצע (בלי קריאה למסד) ----------
// p = הרשאות התור (toolsFor). עובד: הרשימה הסגורה (STAFF.tools.getCxSales – cxS + ord + orders + cxSales, בלי הגבלת סניפים). מנהל: התוספות, בלי הגבלת סניפים
function namesFor(p) {
  if (!p || p.agent !== true) return [];
  if (p.staff) return STF.toolOk(NAME, p.staff) ? [NAME] : [];
  if (p.brLimited === true) return [];
  const f = p.feat || {};
  return f.cxSales === true && f.orders === true ? [NAME] : [];
}

// ---------- תקופה ----------
function periodOf(a, now) {
  const today = todayOf(now);
  let from, to, def = false;
  if (a.from !== undefined || a.to !== undefined) {
    from = typeof a.from === 'string' ? a.from.trim() : ''; to = typeof a.to === 'string' && a.to.trim() ? a.to.trim() : today;
    if (!DAY_RE.test(from) || !DAY_RE.test(to) || CC.dateOf(from) !== from || CC.dateOf(to) !== to) return { error: 'bad-range', note: 'תאריך לא תקין. צריך YYYY-MM-DD.' };
  } else {
    const n = Number.isFinite(+a.days) && +a.days >= 1 ? Math.min(RANGE_MAX, Math.round(+a.days)) : (def = true, DAYS_DEF);
    to = today; from = CC.addDay(today, -(n - 1));
  }
  if (to > today) to = today;
  if (from > to) return { error: 'bad-range', note: 'תאריך ההתחלה אחרי תאריך הסיום (או בעתיד).' };
  if ((Date.parse(to) - Date.parse(from)) / 864e5 + 1 > RANGE_MAX) return { error: 'bad-range', note: 'עד ' + RANGE_MAX + ' ימים בכל שאלה.' };
  return { from, to, def };
}

// ---------- התאמת טקסט חופשי (בזיכרון בלבד) ----------
// L = [{ k (מפתח להשוואה), ... }]. → { one } | { many:[...] } | { none:true }
function pick(L, q, exactF, incF) {
  const ex = L.filter(exactF);
  if (ex.length === 1) return { one: ex[0], also: L.filter((x) => x !== ex[0] && incF(x)) };
  if (ex.length > 1) return { many: ex };
  const inc = L.filter(incF);
  if (inc.length === 1) return { one: inc[0], also: [] };
  if (inc.length > 1) return { many: inc };
  return { none: true };
}
function wordsOf(k) { return [...new Set(k.split(' ').filter((w) => w.length >= 2))].slice(0, 8); }

function findProduct(items, q) {
  const k = key(q);
  const exactF = (i) => key(i.n) === k || String(i.c) === q;
  const incF = (i) => key(i.n).includes(k) || (/^\d{3,}$/.test(q) && String(i.c).includes(q));
  let r = pick(items, q, exactF, incF);
  if (!r.none) return r;
  const W = wordsOf(k); // כל המילים מופיעות בשם (בכל סדר)
  if (W.length > 1) { r = pick(items, q, () => false, (i) => W.every((w) => key(i.n).includes(w))); if (!r.none) return r; }
  const near = W.length ? items.filter((i) => W.some((w) => w.length >= 3 && key(i.n).includes(w))) : [];
  return { none: true, near };
}

// ---------- הכלי ----------
async function run(name, a0, ctx0) {
  const ctx = ctx0 || {};
  const a = a0 && typeof a0 === 'object' && !Array.isArray(a0) ? a0 : {};
  if (name !== NAME) return { error: 'unknown-tool' };
  if (ctx.agent !== true) return NA('הכלי לא זמין');
  if (ctx.staff && !STF.toolOk(NAME, ctx.staff)) return NA('הכלי לא זמין');
  if (!ctx.staff && ctx.brLimited === true) return NA('נתוני המכירות זמינים בצ\'אט רק למנהל בלי הגבלת סניפים. אפשר לראות אותם במסך "מכירות כספית".', 'branch-limited');
  const who = ctx.who || {};
  if (typeof who.uid !== 'string' || !who.uid) return NA('הכלי לא זמין');
  const per = periodOf(a, ctx.now || Date.now());
  if (per.error) return per;
  const s0 = T.scope();
  // עותק של ההקשר: requireStaff (בתוך viewGate) מעדכן את ההקשר – כך שההקשר של שאר השיחה לא משתנה
  return T.runInBiz(Object.assign({}, s0 || {}), async () => {
    let w;
    try {
      w = await CX().viewGate({ auth: { uid: who.uid }, data: who.bizId ? { bizId: who.bizId } : {} });
    } catch (e) {
      const why = (e && e.details && e.details.reason) || 'no-perm';
      return NA(why === 'feature-off' ? 'התוספת "מכירות כספית" לא מופעלת בעסק.' : 'אין הרשאה למכירות כספית.', why);
    }
    if (s0 && s0.bizId !== undefined && w.bizId !== s0.bizId) return NA('אין הרשאה למכירות כספית.', 'foreign-biz'); // הגנה: רק העסק של השיחה
    if (ctx.staff && w.role !== 'employee') return NA('הכלי לא זמין');
    if (brLimitedOf(w)) return NA('נתוני המכירות זמינים בצ\'אט רק בלי הגבלת סניפים. אפשר לראות אותם במסך "מכירות כספית".', 'branch-limited');
    return answer(w, a, ctx, per);
  });
}

async function answer(w, a, ctx, per) {
  const money = !ctx.staff; // עובד – כמויות בלבד
  const FNS = CX().FNS;
  let days = [], cats = {}, last = null;
  for (const [f, t] of CC.chunks(per.from, per.to, 92)) {
    const x = await FNS.cxSales(w, { from: f, to: t, pt: true });
    days = days.concat(CC.unpackDays(x));
    if (x.cats) cats = Object.assign(cats, x.cats);
    if (x.cfg && x.cfg.lastSales && (!last || (+x.cfg.lastSales.at || 0) > (+last.at || 0))) last = x.cfg.lastSales;
  }
  const out = { period: { from: per.from, to: per.to }, source: 'המסך "מכירות כספית" – דוח מכירות לפריטים מכספית' + (last && last.at ? ', הדוח המלא האחרון נקלט ' + fmtAt(+last.at) : '') };
  if (per.def) out.period.note = 'לא צוינה תקופה – 30 הימים האחרונים.';
  // ימים חלקיים (תמונת מצב מהרובוט, היום)
  const pt = {};
  let ptAt = 0;
  for (const x of days) if (x && x.pt && typeof x.pt.hm === 'string') { if (!pt[x.d] || x.pt.hm > pt[x.d]) pt[x.d] = x.pt.hm; ptAt = Math.max(ptAt, +x.pt.at || 0); }
  const partial = Object.keys(pt).sort().map((d) => ({ date: d, label: 'חלקי – עד השעה ' + pt[d] }));
  if (partial.length) out.partial = partial;
  const have = new Set(days.map((x) => x.d));
  out.daysWithData = have.size;
  if (!days.length) {
    return Object.assign(out, { found: 0, note: 'אין מכירות מכספית בתקופה הזו (ייתכן שהדוח עוד לא נקלט). לא להמציא נתון.', _at: (last && +last.at) || ctx.now });
  }
  const span = Math.round((Date.parse(per.to) - Date.parse(per.from)) / 864e5) + 1;
  if (have.size < span) out.daysWithoutData = span - have.size;
  // קופה
  const regs = new Map(); for (const x of days) if (x && x.bk) regs.set(x.bk, x.bn || regs.get(x.bk) || x.bk);
  const regL = [...regs.entries()].map(([bk, bn]) => ({ bk, bn }));
  let bk = null;
  if (a.register !== undefined && a.register !== null && a.register !== '') {
    const q = clean(String(a.register)), k = key(q);
    if (!k) return Object.assign(out, { ask: true, note: 'לא הבנתי איזו קופה. שאלי את המשתמש.', registers: regL.map((r) => r.bn).slice(0, CAND_MAX) });
    const r = pick(regL, q, (x) => key(x.bn) === k || x.bk === q, (x) => key(x.bn).includes(k));
    if (!r.one) return Object.assign(out, { ask: true, note: 'לא ברור לאיזו קופה הכוונה. שאלי את המשתמש.', registers: (r.many || regL).map((x) => x.bn).slice(0, CAND_MAX) });
    bk = r.one.bk; out.register = r.one.bn;
  }
  // קטגוריה (מזהה ← שם, מהמסך)
  let cat = null;
  if (a.category !== undefined && a.category !== null && a.category !== '') {
    const q = clean(String(a.category)), k = key(q);
    const used = new Set(); for (const x of days) for (const v of Object.values(x.it || {})) if (v && v.cat) used.add(v.cat);
    const CL = [...used].map((id) => ({ id, n: cats[id] || '' })).filter((c) => c.n);
    const r = k ? pick(CL, q, (c) => key(c.n) === k, (c) => key(c.n).includes(k)) : { none: true };
    if (!r.one) return Object.assign(out, { ask: true, note: r.many ? 'יש כמה קטגוריות בשם דומה. שאלי לאיזו הכוונה.' : 'לא נמצאה קטגוריה בשם הזה במכירות של התקופה. שאלי את המשתמש.', categories: (r.many || CL).map((c) => c.n).slice(0, CAND_MAX * 2) });
    cat = r.one.id; out.category = r.one.n;
  }
  const A = CC.aggDays(days, Object.assign({}, bk ? { bk } : {}, cat != null ? { cat } : {}));
  const catN = (id) => cats[id] || '';
  const row = (i) => Object.assign({ code: i.c, name: i.n || '(בלי שם)', sold: R3(i.q), returned: R3(i.r), netUnits: R3(i.q - i.r) }, money ? { revenue: i.a } : {}, i.u ? { unsureLines: i.u } : {}, i.sp ? { special: true } : {});
  // מוצר
  if (a.product !== undefined && a.product !== null && a.product !== '') {
    const q = clean(String(a.product));
    if (key(q).length < 2) return Object.assign(out, { ask: true, note: 'שם המוצר קצר מדי. שאלי את המשתמש לשם מלא יותר.' });
    const r = findProduct(A.items, q);
    if (r.many) {
      const L = CC.itemList(r.many, 'q');
      return Object.assign(out, { ask: true, matches: L.length, candidates: L.slice(0, CAND_MAX).map((i) => ({ code: i.c, name: i.n || '(בלי שם)', sold: R3(i.q) })),
        note: 'נמצאו ' + L.length + ' מוצרים בשם דומה' + (L.length > CAND_MAX ? ' (מוצגים ' + CAND_MAX + ')' : '') + '. שאלי את המשתמש לאיזה מהם הכוונה (או אם לחבר את כולם). אל תבחרי בעצמך.', _at: (last && +last.at) || ctx.now });
    }
    if (r.none) {
      return Object.assign(out, { ask: true, found: 0, note: 'לא נמצא מוצר בשם הזה במכירות מכספית בתקופה. ייתכן שלא נמכר בתקופה, או שהשם בכספית שונה. שאלי את המשתמש, ואל תנחשי.',
        ...(r.near && r.near.length ? { similar: CC.itemList(r.near, 'q').slice(0, 5).map((i) => i.n || i.c) } : {}), _at: (last && +last.at) || ctx.now });
    }
    const i = r.one;
    const p = Object.assign(row(i), { category: catN(i.cat) });
    const ds = Object.keys(i.days).sort().reverse();
    p.byDay = ds.slice(0, BYDAY_MAX).map((d) => Object.assign({ date: d, sold: R3(i.days[d].q), returned: R3(i.days[d].r) }, money ? { revenue: i.days[d].a } : {}, pt[d] ? { partial: 'חלקי – עד השעה ' + pt[d] } : {}));
    if (ds.length > BYDAY_MAX) p.byDayMore = ds.length - BYDAY_MAX;
    if (!bk && regL.length > 1) {
      p.byRegister = regL.map((x) => { const it = CC.aggDays(days, Object.assign({ bk: x.bk }, cat != null ? { cat } : {})).items.find((y) => y.c === i.c); return it ? Object.assign({ register: x.bn, sold: R3(it.q), returned: R3(it.r) }, money ? { revenue: it.a } : {}) : null; }).filter(Boolean);
    }
    if (p.unsureLines) p.unsureNote = 'יש שורות שהכמות בהן "לא בטוחה" (חושבה מהסכום) – ייתכן שהכמות לא מדויקת.';
    if (r.also && r.also.length) p.otherSimilar = CC.itemList(r.also, 'q').slice(0, 5).map((x) => ({ code: x.c, name: x.n || '(בלי שם)', sold: R3(x.q) }));
    out.product = p;
  } else {
    const lim = Number.isFinite(+a.limit) && +a.limit >= 1 ? Math.min(LIST_MAX, Math.round(+a.limit)) : LIST_DEF;
    const byA = money && a.sort === 'revenue';
    out.totals = Object.assign({ transactions: A.ntx, unitsSold: R3(A.items.reduce((s, i) => s + i.q, 0)), unitsReturned: R3(A.items.reduce((s, i) => s + i.r, 0)), products: A.items.length },
      money && cat == null ? { revenue: A.net, revenueBeforeReturnsAndDiscounts: A.gross, returnsAmount: A.ret, discounts: A.disc } : {}, money && cat != null ? { revenue: Math.round(A.items.reduce((s, i) => s + i.a, 0) * 100) / 100 } : {});
    if (a.by === 'category') {
      const L = Object.values(A.cats).sort((x, y) => (byA ? y.a - x.a : y.q - x.q));
      out.byCategory = L.slice(0, lim).map((c) => Object.assign({ category: catN(c.cat) || '(בלי קטגוריה)', netUnits: R3(c.q), products: c.n }, money ? { revenue: c.a } : {}));
      if (L.length > lim) out.more = L.length - lim;
    } else if (a.by === 'register') {
      const L = Object.values(A.br).sort((x, y) => (money ? y.net - x.net : y.ntx - x.ntx));
      out.byRegister = L.slice(0, lim).map((b) => Object.assign({ register: b.bn, transactions: b.ntx }, money ? { revenue: b.net } : {}));
    } else {
      const L = CC.itemList(A.items, byA ? 'a' : 'q');
      out.top = L.slice(0, lim).map(row);
      if (L.length > lim) out.more = L.length - lim;
    }
  }
  out.rule = 'עני רק לפי המספרים כאן, וציייני את המקור: המסך "מכירות כספית" (דוח מכירות לפריטים מכספית). יום עם partial – כתבי "חלקי – עד השעה" ליד המספר.'
    + (money ? ' revenue = פדיון נטו בש"ח אחרי הנחות והחזרות.' : ' אין כאן סכומי כסף – כמויות בלבד.')
    + (ctx.ext === true ? ' בערוץ הזה: בלי המילים "סה"כ" ו"מחיר" ובלי סכומים – למשל "נמכרו 12 יחידות (לפי מכירות כספית)".' : '');
  out._at = Math.max((last && +last.at) || 0, ptAt) || ctx.now;
  return out;
}

// מקור לכל מספר: "מכירות כספית – <מוצר> · דוח מכירות לפריטים", נכון לקליטה האחרונה (או לתמונת המצב החלקית של היום)
function srcOf(name, a, ctx, at0) { return { where: 'דוח מכירות לפריטים מכספית', at: at0 || ctx.now }; }

module.exports = { NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor, run, srcOf, periodOf, findProduct, clean, NAME, RANGE_MAX, LIST_MAX, CAND_MAX };
