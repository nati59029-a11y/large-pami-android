'use strict';
// 13.12.2026 – גיטי: עוד נתונים מכספית שכבר נקלטים באפליקציה (בקשת בעל העסק: "כל נתון שאני רוצה לדעת מכספית – שתדע להגיד לי"). קריאה בלבד – אין כאן שום כתיבה למסד.
//   getCxHours  – שעות עובדים לפי כספית (cxHrs, מה שהרובוט מעלה; אותו חישוב כמו המסך "שעות עובדים" – www/cx-hours.js cRow).
//                 מנהל: כל העובדים. עובד (החלטת בעל העסק): רק השעות שלו – לפי טבלת ההתאמה shfcfg/map ({ m: { '<שם בכספית>': uid } }) שהמנהל אישר במסך.
//   getCxDebts  – יתרות לקוחות הקפה מכספית (hkc – היתרה האחרונה שנקלטה; שם הלקוח מ-cust/{id}.name בלבד, בלי טלפון / ת"ז / כתובת). מנהל בלבד.
//   getCxItems  – מחיר לצרכן ועלות (כולל מע"מ) של פריט כפי שהם בכספית (cxItem pr.fb / co.fb, מהסנכרון האחרון). מנהל בלבד.
//   getCxPromos – המבצעים באפליקציה ומצב ההעברה שלהם לכספית (promo.cx: q = ממתין, ok = הועבר, ed = שונה אחרי ההעברה). מנהל בלבד.
// כל הכלים: רק כשהדגל של הסוכנת דלוק (p.agent), לא למנהל עם הגבלת סניפים (נתוני כל העסק), ולא בערוץ החיצוני. ההרשאות נבדקות שוב ב-run.
// טקסט חופשי מהשאלה (שם עובד / לקוח / מוצר) – מנוקה, מקוצר ומושווה רק בזיכרון (אין שאילתה שנבנית ממנו). תקרות על כל רשימה.
// ממשק המודול (lib/sec-agent-tools.js): NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor(p), run(name, a, ctx), srcOf(name, a, ctx, at0).

const T = require('./tenant');
const TK = require('./tk-time');
const STF = require('./sec-agent-staff');

const H = 'getCxHours', D = 'getCxDebts', I = 'getCxItems', P = 'getCxPromos';
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MON_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONTHS_MAX = 12, LIST_MAX = 30, LIST_DEF = 10, CAND_MAX = 10, BYDAY_MAX = 31, TXT_MAX = 60, READ_MAX = 3000, HRS_READ = 1000;
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d });
const num = (d) => ({ type: 'number', description: d });
const DECL = {
  [H]: {
    description: 'שעות העבודה של העובדים לפי כספית (המסך "שעות עובדים"): כמה שעות עבד עובד, בכמה ימים, ופירוט לפי חודש ויום. קריאה בלבד. '
      + 'חודש אחד: month (YYYY-MM). כמה חודשים אחרונים: months (למשל 3 = החודש הנוכחי ושני הקודמים). בלי – החודש הנוכחי. עובד ששואל – מקבל רק את השעות שלו.',
    parameters: S({ employee: str('שם העובד כמו שהמשתמש כתב (לא חובה; בלי – כל העובדים)'), month: str('חודש YYYY-MM'), months: num('במקום month: מספר החודשים האחרונים כולל הנוכחי (1 עד 12)') }),
  },
  [D]: {
    description: 'יתרות החוב של לקוחות הקפה לפי כספית (התמונה האחרונה שנקלטה מכספית): חוב של לקוח מסוים, או הלקוחות עם החוב הגבוה ביותר וסך החובות. קריאה בלבד.',
    parameters: S({ customer: str('שם הלקוח (לא חובה)'), limit: num('כמה לקוחות ברשימה (עד 30, ברירת מחדל 10)') }),
  },
  [I]: {
    description: 'מחיר לצרכן ועלות (כולל מע"מ) של פריט כפי שהם בכספית (לפי הסנכרון האחרון), ואחוז הרווח הגולמי. לפי שם או קוד פריט. קריאה בלבד.',
    parameters: S({ product: str('שם המוצר או קוד הפריט בכספית') }, ['product']),
  },
  [P]: {
    description: 'המבצעים באפליקציה ומצב ההעברה שלהם לכספית (ממתין להעברה / הועבר / שונה אחרי ההעברה), עם התאריכים. קריאה בלבד.',
    parameters: S({ active: { type: 'boolean', description: 'true = רק מבצעים פעילים היום (ברירת מחדל: כולם)' }, name: str('שם מבצע (לא חובה)') }),
  },
};
const NAMES = Object.keys(DECL);
const SCREEN = { [H]: '', [D]: '', [I]: '', [P]: '' };
const WHERE = { [H]: 'שעות עובדים (כספית)', [D]: 'לקוחות הקפה (כספית)', [I]: 'פריטים בכספית', [P]: 'מבצעים' };
const LABEL = { [H]: () => 'שעות עובדים לפי כספית', [D]: () => 'חובות לקוחות הקפה מכספית', [I]: () => 'מחיר ועלות בכספית', [P]: () => 'מבצעים וכספית' };
const PROMPT = 'עוד נתונים מכספית: שעות עובדים (getCxHours), חובות לקוחות הקפה (getCxDebts), מחיר ועלות של פריט (getCxItems), מבצעים והעברתם לכספית (getCxPromos) – הפעילי את הכלי רק אם הוא זמין לך, ועני רק לפי מה שחזר, עם המקור. '
  + 'ask בתוצאה – שאלי את המשתמש לאיזה מהם הכוונה, ואל תנחשי. כלי שלא זמין לך – אין לך את הנתון: אל תמציאי. '
  + 'עובד מקבל רק את השעות של עצמו; שאלה של עובד על שעות של עובד אחר, חובות או עלויות – אמרי שזה זמין רק למנהל. '
  + 'נתון מכספית שאין לו כלי (למשל חשבוניות ספקים או דוח אחר בכספית) – עוד לא נקלט באפליקציה: אמרי זאת בפשטות, ואם noFeature זמין לך – הציעי לרשום כבקשה.';

// ---------- עזר ----------
function clean(v, n) { return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n || TXT_MAX) : ''; }
const nk = (s) => String(s || '').replace(/\s+/g, ' ').trim(); // כמו מפתח טבלת ההתאמה (shifts.js / cx-hours.js)
const key = (s) => nk(String(s || '').replace(/["'`׳״\-]/g, ' ')).toLowerCase();
const NA = (note, reason) => ({ error: 'not-available', note: note || 'הכלי או המידע לא זמינים.', ...(reason ? { reason } : {}) });
const R1 = (v) => Math.round((+v || 0) * 10) / 10;
const R2 = (v) => Math.round((+v || 0) * 100) / 100;
const hmMin = (s) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(s || '') ? +s.slice(0, 2) * 60 + +s.slice(3, 5) : null);
const hrs = (m) => R2((m || 0) / 60);
const dur = (m) => { m = Math.max(0, Math.round(m || 0)); return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
const todayOf = (now) => TK.dayStr(TK.ymdOf(now));
const addM = (m, n) => { const y = +m.slice(0, 4), k = +m.slice(5, 7) - 1 + n; return new Date(Date.UTC(y, k, 1)).toISOString().slice(0, 7); };
const fmtAt = (ms) => { if (!ms) return ''; const d = new Date(ms); return d.toLocaleDateString('he-IL', { timeZone: TK.TZ, day: 'numeric', month: 'numeric', year: 'numeric' }) + ' ' + d.toLocaleTimeString('he-IL', { timeZone: TK.TZ, hour: '2-digit', minute: '2-digit' }); };

// L = [{ k, ... }] → { one } | { many } | { none }
function pick(L, q) {
  const k = key(q);
  if (!k) return { none: true };
  const ex = L.filter((x) => x.k === k);
  if (ex.length === 1) return { one: ex[0] };
  if (ex.length > 1) return { many: ex };
  const inc = L.filter((x) => x.k.includes(k));
  if (inc.length === 1) return { one: inc[0] };
  if (inc.length > 1) return { many: inc };
  const W = [...new Set(k.split(' ').filter((w) => w.length >= 2))].slice(0, 8);
  if (W.length > 1) { const all = L.filter((x) => W.every((w) => x.k.includes(w))); if (all.length === 1) return { one: all[0] }; if (all.length > 1) return { many: all }; }
  return { none: true };
}

// ---------- מה מוצע ----------
function namesFor(p) {
  if (!p || p.agent !== true) return [];
  if (p.staff) return STF.toolOk(H, p.staff) ? [H] : [];
  if (p.brLimited === true) return [];
  return NAMES.slice();
}

// ---------- שעות ----------
// שורה מכספית → דקות עבודה (בדיוק כמו cRow ב-www/cx-hours.js)
function rowMin(r) {
  const i = hmMin(r.i), o = r.o ? (hmMin(r.o) == null ? null : hmMin(r.o) + (r.n === 1 ? 1440 : 0)) : null;
  return Number.isInteger(r.t) ? Math.max(0, r.t) : (o != null && i != null ? Math.max(0, o - i - (+r.b || 0)) : 0);
}
function monthsOf(a, now) {
  const cur = todayOf(now).slice(0, 7);
  if (a.month !== undefined && a.month !== null && a.month !== '') {
    const m = typeof a.month === 'string' ? a.month.trim() : '';
    if (!MON_RE.test(m)) return { error: 'bad-month', note: 'חודש לא תקין. צריך YYYY-MM.' };
    if (m > cur) return { error: 'bad-month', note: 'החודש בעתיד.' };
    return { L: [m] };
  }
  const n = Number.isFinite(+a.months) && +a.months >= 1 ? Math.min(MONTHS_MAX, Math.round(+a.months)) : 1;
  const L = []; for (let i = n - 1; i >= 0; i--) L.push(addM(cur, -i));
  return { L, def: !(Number.isFinite(+a.months) && +a.months >= 1) };
}
async function hours(a, ctx) {
  const per = monthsOf(a, ctx.now || Date.now());
  if (per.error) return per;
  const db = T.tdb();
  let mine = null; // עובד: השמות בכספית שמותאמים אליו
  if (ctx.staff) {
    const s = await db.doc('shfcfg/map').get();
    const m = s.exists && s.get('m') && typeof s.get('m') === 'object' ? s.get('m') : {};
    mine = new Set(Object.keys(m).filter((nm) => nk(nm) && typeof m[nm] === 'string' && UID_RE.test(m[nm]) && m[nm] === ctx.who.uid).map(nk));
    if (!mine.size) return NA('השם שלך בכספית עוד לא מקושר למשתמש שלך באפליקציה, ולכן אין לי את השעות שלך. המנהל יכול לקשר במסך "שעות עובדים".', 'not-mapped');
  }
  const emps = new Map(); // nk(שם) → { nm, months:{ m: { min, days:Set, open, brs:Set } }, rows:[] }
  let last = 0, cut = false;
  const docs = []; // [m, x]
  const ids = new Map(); // nk(שם) + סניף → מזהי עובד בכספית (שם כפול = שני עובדים שונים באותו שם, כמו g.dup במסך)
  for (const m of per.L) {
    const q = await db.collection('cxHrs').where('m', '==', m).limit(HRS_READ).get();
    if (q.size >= HRS_READ) cut = true;
    for (const d of q.docs) { const x = d.data() || {}; docs.push([m, x]); const k = nk(x.nm) + '|' + String(x.br || ''); if (!ids.has(k)) ids.set(k, new Set()); ids.get(k).add(String(x.e || '')); }
  }
  const dupNames = new Set([...ids.entries()].filter(([, v]) => v.size > 1).map(([k]) => k.split('|')[0]));
  if (mine && [...mine].some((n) => dupNames.has(n))) return NA('יש בכספית יותר מעובד אחד בשם שלך, ולכן אני לא יכולה לדעת בוודאות אילו שעות שלך. המנהל צריך לבדוק את זה במסך "שעות עובדים".', 'dup-name');
  {
    for (const [m, x] of docs) {
      const nm = clean(String(x.nm || ''), 60) || ('עובד' + (x.e ? ' ' + clean(String(x.e), 12) : ''));
      if (mine && !mine.has(nk(x.nm))) continue;
      const k = nk(nm);
      let e = emps.get(k); if (!e) { e = { nm, k: key(nm), months: {}, rows: [] }; emps.set(k, e); }
      const mm = e.months[m] || (e.months[m] = { min: 0, days: new Set(), open: 0, brs: new Set() });
      last = Math.max(last, +x.at || 0);
      for (const r of Array.isArray(x.rows) ? x.rows.slice(0, 400) : []) {
        if (!r || typeof r.d !== 'string') continue;
        const min = rowMin(r);
        mm.min += min; mm.days.add(r.d); if (!r.o) mm.open++;
        if (x.br) mm.brs.add(clean(String(x.br), 40));
        e.rows.push({ date: r.d, in: String(r.i || ''), out: r.o ? String(r.o) : '', breakMin: +r.b || 0, hours: hrs(min), branch: clean(String(x.br || ''), 40) });
      }
    }
  }
  const out = { months: per.L, source: 'המסך "שעות עובדים" – הנתונים מכספית' + (last ? ', עודכן לאחרונה ' + fmtAt(last) : '') };
  if (per.def) out.note = 'לא צוין חודש – החודש הנוכחי (עד היום).';
  if (cut) out.partialData = 'יותר מדי רשומות בחודש – ייתכן שחלק לא נספר.';
  let L = [...emps.values()];
  if (!L.length) return Object.assign(out, { found: 0, note: 'אין שעות מכספית בחודשים האלה (ייתכן שהרובוט עוד לא העלה אותן). לא להמציא נתון.', _at: last || ctx.now });
  if (!mine && a.employee !== undefined && a.employee !== null && a.employee !== '') {
    const q = clean(String(a.employee));
    const r = pick(L, q);
    if (r.many) return Object.assign(out, { ask: true, candidates: r.many.slice(0, CAND_MAX).map((e) => e.nm), note: 'יש כמה עובדים בשם דומה. שאלי את המשתמש לאיזה מהם הכוונה.', _at: last || ctx.now });
    if (r.none) return Object.assign(out, { ask: true, found: 0, employees: L.map((e) => e.nm).slice(0, LIST_MAX), note: 'לא נמצא עובד בשם הזה בשעות מכספית בתקופה. שאלי את המשתמש, ואל תנחשי.', _at: last || ctx.now });
    L = [r.one];
  }
  const sumOf = (e) => Object.values(e.months).reduce((s, x) => s + x.min, 0);
  const emp = (e, detail) => {
    const o = { employee: e.nm, ...(dupNames.has(nk(e.nm)) ? { dupName: 'בכספית יש יותר מעובד אחד בשם הזה – השעות כאן הן של כולם יחד. לבדוק במסך "שעות עובדים".' } : {}), totalHours: hrs(sumOf(e)), totalHM: dur(sumOf(e)), daysWorked: Object.values(e.months).reduce((s, x) => s + x.days.size, 0) };
    o.byMonth = per.L.filter((m) => e.months[m]).map((m) => { const x = e.months[m]; return Object.assign({ month: m, hours: hrs(x.min), hm: dur(x.min), days: x.days.size, branches: [...x.brs] }, x.open ? { noExitPunch: x.open } : {}); });
    const open = Object.values(e.months).reduce((s, x) => s + x.open, 0);
    if (open) o.noExitNote = 'ב-' + open + ' משמרות לא הוחתמה יציאה – הן לא נספרו בשעות.';
    if (detail) {
      const R = e.rows.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : x.in < y.in ? 1 : -1));
      o.byDay = R.slice(0, BYDAY_MAX); if (R.length > BYDAY_MAX) o.byDayMore = R.length - BYDAY_MAX;
    }
    return o;
  };
  if (L.length === 1) out.employee = emp(L[0], true);
  else {
    L.sort((x, y) => sumOf(y) - sumOf(x));
    out.employees = L.slice(0, LIST_MAX).map((e) => emp(e, false));
    if (L.length > LIST_MAX) out.more = L.length - LIST_MAX;
    out.allHours = hrs(L.reduce((s, e) => s + sumOf(e), 0));
  }
  out.rule = 'עני רק לפי המספרים כאן, וציייני שהמקור הוא כספית (המסך "שעות עובדים"). hours = שעות עשרוניות, hm = שעות:דקות. משמרת בלי יציאה לא נספרה – כתבי זאת אם יש.';
  out._at = last || ctx.now;
  return out;
}

// ---------- חובות הקפה ----------
async function debts(a, ctx) {
  const db = T.tdb();
  const q = await db.collection('hkc').limit(READ_MAX).get();
  const L0 = q.docs.map((d) => d.data() || {}).filter((x) => x.st !== 'del' && Number.isFinite(+x.bal));
  if (!L0.length) return NA('אין עדיין יתרות לקוחות הקפה מכספית באפליקציה (הייבוא הראשון לא אושר, או שהרובוט עוד לא שלח). לא להמציא נתון.', 'no-data');
  const ids = [...new Set(L0.map((x) => x.cust).filter((c) => typeof c === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(c)))];
  const names = new Map(), appBal = new Map();
  // 16.12.2026 (החלטת בעל העסק): לקוח שיצא מהסנכרון אחרי עריכה באפליקציה (hkc.st 'man') – היתרה מהאפליקציה (cust.ar.bal), לא היתרה הישנה מכספית
  for (let i = 0; i < ids.length; i += 300) (await db.getAll(...ids.slice(i, i + 300).map((c) => db.doc('cust/' + c)), { fieldMask: ['name', 'ar'] })).forEach((s) => {
    if (!s.exists) return;
    names.set(s.id, clean(String(s.get('name') || ''), 60));
    const ar = s.get('ar'); if (ar && typeof ar === 'object' && Number.isFinite(+ar.bal)) appBal.set(s.id, +ar.bal);
  });
  let day = '', at = 0;
  const L = L0.map((x) => {
    const man = x.st === 'man';
    if (!man) { if (typeof x.day === 'string' && x.day > day) day = x.day; at = Math.max(at, +x.at || 0); }
    const nm = names.get(x.cust) || ('לקוח ' + clean(String(x.xc || ''), 12));
    const ag = man ? (appBal.has(x.cust) ? appBal.get(x.cust) : 0) : +x.bal;
    return { nm, k: key(nm), bal: R2(ag / 100), chk: x.st === 'chk', app: man };
  });
  const out = { source: 'לקוחות הקפה מכספית – היתרה האחרונה שנקלטה' + (day ? ' (תמונה מ-' + day + ')' : '') };
  const row = (x) => Object.assign({ customer: x.nm, balance: x.bal }, x.chk ? { pendingCheck: true } : {}, x.app ? { fromApp: true } : {});
  if (a.customer !== undefined && a.customer !== null && a.customer !== '') {
    const r = pick(L, clean(String(a.customer)));
    if (r.many) return Object.assign(out, { ask: true, candidates: r.many.slice(0, CAND_MAX).map((x) => x.nm), note: 'יש כמה לקוחות בשם דומה. שאלי לאיזה מהם הכוונה.', _at: at || ctx.now });
    if (r.none) return Object.assign(out, { ask: true, found: 0, note: 'לא נמצא לקוח הקפה בשם הזה. שאלי את המשתמש, ואל תנחשי.', _at: at || ctx.now });
    out.customer = row(r.one);
  } else {
    const lim = Number.isFinite(+a.limit) && +a.limit >= 1 ? Math.min(LIST_MAX, Math.round(+a.limit)) : LIST_DEF;
    const deb = L.filter((x) => x.bal > 0).sort((x, y) => y.bal - x.bal);
    out.totals = { customers: L.length, withDebt: deb.length, totalDebt: R2(deb.reduce((s, x) => s + x.bal, 0)), withCredit: L.filter((x) => x.bal < 0).length };
    out.top = deb.slice(0, lim).map(row);
    if (deb.length > lim) out.more = deb.length - lim;
  }
  out.rule = 'balance בש"ח: חיובי = הלקוח חייב, שלילי = זכות ללקוח. pendingCheck = הלקוח ממתין לבדיקת התאמה באפליקציה. ציייני שהמקור הוא כספית ואת תאריך התמונה. fromApp = הלקוח כבר לא מסונכרן מכספית (נערך באפליקציה) – היתרה מהאפליקציה; ציייני זאת.';
  out._at = at || ctx.now;
  return out;
}

// ---------- מחיר ועלות ----------
const fb = (o) => (o && typeof o === 'object' && Number.isFinite(+o.fb) && o.fb !== null && o.fb !== '' ? R2(+o.fb) : null);
async function items(a, ctx) {
  const q0 = clean(String(a.product || ''));
  if (key(q0).length < 2) return { ask: true, note: 'שם המוצר קצר מדי. שאלי את המשתמש לשם מלא יותר או לקוד הפריט.' };
  const db = T.tdb();
  const q = await db.collection('cxItem').select('c', 'n', 'nm', 'pr', 'co', 'old', 'nw', 'at').limit(20000).get();
  let at = 0;
  const L = q.docs.map((d) => d.data() || {}).filter((x) => !x.old && !x.nw).map((x) => {
    at = Math.max(at, +x.at || 0);
    const nm = clean(String((x.nm && x.nm.fb) || x.n || ''), 80) || String(x.c || '');
    return { nm, k: key(nm), c: String(x.c || ''), pr: fb(x.pr), co: fb(x.co) };
  });
  if (!L.length) return NA('אין עדיין פריטים מכספית באפליקציה.', 'no-data');
  const code = /^\d{2,}$/.test(q0) ? L.filter((x) => x.c === q0) : [];
  const r = code.length === 1 ? { one: code[0] } : pick(L, q0);
  const out = { source: 'פריטים בכספית – לפי הסנכרון האחרון' + (at ? ' (' + fmtAt(at) + ')' : '') };
  if (r.many) return Object.assign(out, { ask: true, candidates: r.many.slice(0, CAND_MAX).map((x) => ({ code: x.c, name: x.nm })), note: 'נמצאו ' + r.many.length + ' פריטים בשם דומה. שאלי לאיזה מהם הכוונה.', _at: at || ctx.now });
  if (r.none) return Object.assign(out, { ask: true, found: 0, note: 'לא נמצא פריט בשם או בקוד הזה בכספית. שאלי את המשתמש, ואל תנחשי.', _at: at || ctx.now });
  const x = r.one;
  const it = { code: x.c, name: x.nm, price: x.pr, costInclVat: x.co };
  if (x.pr && x.co != null && x.pr > 0) it.grossMarginPct = R1(((x.pr - x.co) / x.pr) * 100);
  out.item = it;
  out.rule = 'price = מחיר לצרכן בכספית, costInclVat = עלות כולל מע"מ בכספית (null = לא הוזן בכספית). grossMarginPct = (מחיר − עלות) / מחיר. ציייני שהמקור הוא כספית.';
  out._at = at || ctx.now;
  return out;
}

// ---------- מבצעים ----------
const CXST = { q: 'ממתין להעברה לכספית', ok: 'הועבר לכספית', ed: 'שונה באפליקציה אחרי ההעברה – לבדוק בכספית' };
const dayStr = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : Number.isFinite(+v) && +v > 0 ? todayOf(+v) : '');
async function promos(a, ctx) {
  const db = T.tdb(), today = todayOf(ctx.now || Date.now());
  const q = await require('./promo-read').all(db, { who: 'sec-agent' }); // שלב 3: בעמודים, בלי מבצעים מיובאים מכספית
  let L = q.map((x) => { const nm = clean(String(typeof x.n === 'string' ? x.n : x.name || ''), 80) || '(בלי שם)'; const f = dayStr(x.from), t = dayStr(x.to);
    return { nm, k: key(nm), type: clean(String(x.type || ''), 20), on: x.on === true, from: f, to: t, act: x.on === true && (!f || f <= today) && (!t || t >= today), cx: typeof x.cx === 'string' ? x.cx : '' }; });
  if (a.active === true) L = L.filter((x) => x.act);
  if (a.name !== undefined && a.name !== null && a.name !== '') {
    const r = pick(L, clean(String(a.name)));
    if (r.none) return { ask: true, found: 0, note: 'לא נמצא מבצע בשם הזה. שאלי את המשתמש.', _at: ctx.now };
    L = r.one ? [r.one] : r.many;
  }
  const out = { source: 'המבצעים באפליקציה ומצב ההעברה לכספית', today, count: L.length };
  out.promos = L.slice(0, LIST_MAX).map((x) => Object.assign({ name: x.nm, type: x.type, activeToday: x.act, from: x.from || null, to: x.to || null }, x.on ? {} : { off: true }, { caspit: CXST[x.cx] || 'לא מועבר לכספית' }));
  if (L.length > LIST_MAX) out.more = L.length - LIST_MAX;
  out.rule = 'עני רק לפי הרשימה. caspit = מצב ההעברה לכספית.';
  out._at = ctx.now;
  return out;
}

// ---------- הכלי ----------
async function run(name, a0, ctx0) {
  const ctx = ctx0 || {};
  const a = a0 && typeof a0 === 'object' && !Array.isArray(a0) ? a0 : {};
  if (!NAMES.includes(name)) return { error: 'unknown-tool' };
  if (ctx.agent !== true || ctx.ext === true) return NA('הכלי לא זמין');
  const who = ctx.who || {};
  if (typeof who.uid !== 'string' || !who.uid) return NA('הכלי לא זמין');
  if (ctx.staff) { if (name !== H || !STF.toolOk(H, ctx.staff)) return NA('הכלי לא זמין'); return hours(a, ctx); }
  if (ctx.brLimited === true) return NA('הנתונים האלה מכספית זמינים בצ\'אט רק למנהל בלי הגבלת סניפים.', 'branch-limited');
  if (name === H) return hours(a, ctx);
  if (name === D) return debts(a, ctx);
  if (name === I) return items(a, ctx);
  return promos(a, ctx);
}

function srcOf(name, a, ctx, at0) { return { where: WHERE[name] || 'כספית', at: at0 || ctx.now }; }

module.exports = { NAMES, DECL, SCREEN, LABEL, WHERE, PROMPT, namesFor, run, srcOf, rowMin, monthsOf, pick, clean };
