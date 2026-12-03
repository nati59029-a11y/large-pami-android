'use strict';
// 3.12.2026 – גיטי כסוכנת כללית, שלב 8 (חלק א'): גיטי לעובדים בתוך האפליקציה. כל ההחלטות על עובד בקובץ אחד.
// עיקרון: רשימה מותרת (allow-list) סגורה וקפואה – STAFF. כלי, מקור נתונים (dataset), op ב-secPrefs או פעולה שלא כתובים כאן – לא קיימים לעובד:
// לא מוצעים למודל (toolsFor / namesFor) ונדחים בביצוע (runTool / run של כל מודול) גם אם המודל ביקש. כלי חדש לא נפתח לעובד אוטומטית.
// כל הרשאה נגזרת רק מ-hasPerm (lib/roles.js – אותה הגדרה כמו כללי Firestore), מהרשומה הטרייה של העובד (requireStaff בכל קריאה, בלי מטמון).
// כשהכלל באפליקציה ובגיטי שונים – הכלל של האפליקציה (כללי Firestore) גובר, ובגיטי אפשר רק פחות (למשל משימות: רק שלו).
// מבנה ב-sec_cfg/main (תוספת בלבד, בלי הגירה): stf: true = "גיטי לעובדים" דלוק לעסק (ברירת מחדל כבוי; מנהל העסק – secPrefs op:'stfOn');
//   stc: { <uid>: { cv, ca } } – הסכמה של כל עובד לנוסח של עובדים (STAFF_CONSENT). מונה ניצול לכל עובד: sec_usage/{YYYY-MM}.st.<uid> { n, mc } – מספרים בלבד.
// הגבלת קצב: עד RATE.hour הודעות בשעה לעובד (המונה הקיים r.<uid> ב-sec_cfg/use, בתוך הטרנזקציה של meter – לפני השמירה מראש ולפני המודל). בלי מגבלה יומית.

const { hasPerm, PERM_KEYS } = require('./roles');
const AG = require('./sec-agent');

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
function deepFreeze(o) { Object.values(o).forEach((v) => { if (v && typeof v === 'object') deepFreeze(v); }); return Object.freeze(o); }

// ---------- הרשימה הסגורה ----------
// כל פריט: { always: true } או { need: <מפתח מ-PERM_KEYS>, feat?: [תוספת אחת מהן מספיקה], noBr?: true (רק לעובד בלי הגבלת סניפים) }.
// any: [...] – אחד מהתנאים מספיק. own – סינון "רק שלו" בשרת (sec-agent-data.js rowOk), full – מפתח שנותן "של כולם".
// מקורות (datasets) – אותם תנאים כמו כללי Firestore של האוסף; br – סינון לפי סניפי העובד (brOk בחוקים).
// בכוונה לא ברשימה (ולכן אף פעם לא לעובד): כל FIN_TOOLS, queryData על מקור fin (months, categories, supplierMonths, openInvoices, recentEntries, checks, payroll),
//   getPayroll, getEmployeeActivity, getEmployeeNotes, getSensitiveInfo, getBusinessFacts, getCalendar, getCashClosings, getTasks (של כולם), getStaffRequests,
//   getPendingQueue, getGroupMessages, getProducts וקובצי המוצרים (קוראים גם אוספים שחוקיהם שונים – bake, cxItem), כל כלי מייל, noFeature / toNati (פריט בתור של נתי),
//   proposeFact / proposeCalendarEvent / proposeTask (ה-ops שלהם למנהל בלבד), סגירות קופה (closings – מנהל בלבד בחוקים).
const STAFF = deepFreeze({
  tools: {
    getAppHelp: { always: true },
    loanCalc: { always: true },
    refuseOffTopic: { always: true },
    calc: { always: true },
    webSearch: { always: true },
    readPage: { always: true },
    makeDocument: { always: true }, // רק מתוצאות הכלים שבתור (ctx.results) – כלומר רק ממה שמותר לו
    proposeMemory: { always: true }, // זיכרון אישי – sec_mem/{uid} של העובד עצמו
    proposeJob: { always: true },    // משימה ברקע – עד 2 פעילות, הכלים נחתכים שוב בכל ריצה
    queryData: { always: true },     // רק כשיש לו לפחות מקור אחד מותר (staffOf)
    getOrders: { need: 'ord', feat: ['orders'], noBr: true },
    getStock: { need: 'ord', feat: ['orders'], noBr: true },
    getShifts: { need: 'shf', feat: ['tasks'] },
    // proposeAppAction (שלב 7) – רק אחרי חלק ב' (sec-agent-act.js בודק היום admins/{uid}); בינתיים לא ברשימה המוצעת. ACTIONS לפי need – actionsOf
  },
  datasets: {
    orders: { need: 'ord', feat: ['orders'], br: true },
    stockMoves: { need: 'ord', feat: ['orders'], br: true },
    products: { any: [{ need: 'ord', feat: ['orders'] }, { need: 'lbl', feat: ['orders'] }, { need: 'pos', feat: ['pos'] }, { need: 'posMgr', feat: ['pos'] }] },
    tasks: { always: true, feat: ['tasks'], own: true, full: null }, // רק משימות שלו (ow), ועם tkS – גם מה ששלח (dg '1'). אף פעם לא של כולם
    shifts: { always: true, feat: ['tasks'], own: true, full: 'shf' }, // בלי shf – רק המשמרות שלו (כמו shifts.js)
  },
  // ops מותרים ב-secPrefs – כולם פועלים רק על who.uid (המודולים מקבלים uid רק מהשער)
  ops: ['memList', 'memAdd', 'memNo', 'memDel', 'memClear', 'jobList', 'jobStart', 'jobNo', 'jobCancel', 'attGet'],
});
const ACT_ON = false; // חלק ב': פעולות בכרטיס לעובד (אחרי שינוי מינימלי ב-sec-agent-act.js). כבוי = proposeAppAction לא מוצע לעובד

// ---------- הגדרות ----------
const RATE = Object.freeze({ hour: 30, day: Number.MAX_SAFE_INTEGER }); // החלטה 26: עד 30 בשעה, בלי מגבלה יומית
const CONSENT_VER = 'sec-staff-2026-12-v1';
const CONSENT = Object.freeze({
  ver: CONSENT_VER,
  title: 'לפני שמתחילים לעבוד עם גיטי',
  items: Object.freeze([
    'גיטי היא עוזרת ממוחשבת. היא עונה, מסבירה, כותבת ומחפשת – ושום דבר לא נשלח, לא משולם ולא נמחק בלי אישור שלך.',
    'כדי לענות, גיטי שולחת את השאלה ואת הנתונים הנדרשים לה לשירות בינה מלאכותית חיצוני (ספק AI מחוץ לאפליקציה, ייתכן שבחו"ל). נשלח רק מה שנחוץ לשאלה.',
    'גיטי רואה רק מה שמותר לך לראות באפליקציה עצמה. אין לה גישה לכספים, לשכר, לרווחים ולנתונים של עובדים אחרים.',
    'מנהל העסק לא רואה את תוכן השיחות שלך – רק כמה הודעות נשלחו ומה העלות. מנהל המערכת (בעל האפליקציה) רשאי לקרוא שיחות לצורך תמיכה, וכל צפייה נרשמת ביומן.',
    'השיחות נשמרות עד 12 חודשים. בנוסף נשמר עותק גיבוי יומי בשרת, וכל עותק גיבוי נמחק אוטומטית אחרי 35 יום.',
    'עד 30 הודעות בשעה. גיטי עלולה לטעות – לפני החלטה חשובה כדאי לבדוק עם המנהל.',
  ]),
  ok: 'קראתי ואני מסכים/ה',
});
const PROMPT_STAFF = 'חשוב: את מדברת עכשיו עם עובד בעסק, לא עם המנהל. כל מקום בהנחיה שכתוב בו "המנהל" או "בעל העסק" – הכוונה לעובד שמולך. '
  + 'אין לך גישה לכספים, לשכר, לרווחים ולרווחיות, להערות ולמידע רגיש על עובדים, ולנתונים של עובדים אחרים. אם מבקשים – סרבי בנימוס, בלי לנחש ובלי לרמוז על הנתונים, והפני למנהל העסק. '
  + 'ידע כללי, כתיבה וניסוח, חיפוש באינטרנט והסבר על האפליקציה – פתוחים לו. בקשה לתכונה שלא קיימת באפליקציה – הציעי לפנות למנהל העסק.';
const NOT_STAFF = 'המזכירה זמינה למנהלי העסק בלבד'; // אותו נוסח בדיוק כמו היום (not-manager) כשגיטי לעובדים כבויה

// מהמסמך הגולמי (sec_cfg/main) – ערכים תקינים בלבד
function cfgFields(d) {
  const x = d && typeof d === 'object' ? d : {};
  const stc = x.stc && typeof x.stc === 'object' && !Array.isArray(x.stc) ? x.stc : {};
  return { stf: x.stf === true, stc };
}
// עובד נכנס רק כשהכול מתקיים: הדגל agent דלוק לו + המתג "גיטי לעובדים" דלוק לעסק + עובד פעיל (requireStaff כבר אכף active === true)
const staffOn = (cfg, who) => !!(who && who.role === 'employee' && cfg && cfg.stf === true && AG.agentOn(cfg, who.uid));

// ---------- הרשימה האפקטיבית לעובד (מהרשומה הטרייה) ----------
function permOf(who) {
  const sw = { role: 'employee', staff: who.staff }; // אף פעם לא null (hasPerm(null) = true)
  return (k) => typeof k === 'string' && PERM_KEYS.includes(k) && hasPerm(sw, k) === true;
}
function staffOf(who) {
  if (!who || who.role !== 'employee' || typeof who.uid !== 'string' || !UID_RE.test(who.uid) || !who.staff || typeof who.staff.get !== 'function') return null;
  const perm = permOf(who);
  const feat = (who.biz && who.biz.features) || {};
  const br0 = who.staff.get('br');
  const brs = Array.isArray(br0) ? br0.filter((b) => typeof b === 'string') : null; // null = בלי הגבלת סניפים (כמו brOk בחוקים)
  const featOk = (L) => !Array.isArray(L) || L.some((k) => feat[k] === true);
  const one = (r) => !!r && (r.always === true || perm(r.need)) && featOk(r.feat) && !(r.noBr === true && brs);
  const ok = (r) => (Array.isArray(r.any) ? r.any.some(one) && featOk(r.feat) : one(r));
  const ds = Object.keys(STAFF.datasets).filter((id) => ok(STAFF.datasets[id]));
  const tools = Object.keys(STAFF.tools).filter((n) => ok(STAFF.tools[n]) && (n !== 'queryData' || ds.length));
  return deepFreeze({ uid: who.uid, tools, ds, brs, shf: perm('shf'), tkS: perm('tkS'), ops: STAFF.ops.slice(), acts: ACT_ON ? actionsOf(who) : [] });
}
// פעולות (שלב 7) שה-need שלהן מותר לעובד לפי hasPerm. פעולה בלי need (פתיחת מסך) – לא נכללת (אין need = אין החלטה)
function actionsOf(who) {
  const ACTIONS = require('./sec-agent-act').ACTIONS;
  const perm = permOf(who);
  const feat = (who && who.biz && who.biz.features) || {};
  return Object.keys(ACTIONS).filter((id) => { const a = ACTIONS[id]; return typeof a.need === 'string' && perm(a.need) && (!a.feat || feat[a.feat] === true); });
}

// ---------- חיבורים ----------
const toolOk = (name, s) => !!s && Array.isArray(s.tools) && s.tools.includes(name);
const dsOk = (id, s) => !!s && Array.isArray(s.ds) && s.ds.includes(id);
// toolsFor: החיתוך של STAFF עם מה שמוצע היום (base – הרשימה של מנהל בלי הגבלות אישיות: בלי שכר, מידע רגיש, הערות, מייל ובקשה ממתינה)
const baseOpts = (p) => ({ pay: false, emp: false, brLimited: false, sens: false, notes: false, pend: false, mail: false, agent: p.agent === true, feat: p.feat || {} });
const cut = (L, s) => L.filter((n) => toolOk(n, s));
// sec-agent-tools.js: כל מודול עטוף – namesFor ו-run בודקים שוב את STAFF כשהתור הוא של עובד (p.staff / ctx.staff). מנהל – בדיוק המודול המקורי
function wrap(mods) {
  return mods.map((m) => Object.assign({}, m, {
    namesFor: (p) => { const L = m.namesFor(p); return p && p.staff ? L.filter((n) => toolOk(n, p.staff)) : L; },
    run: (name, a, ctx) => (ctx && ctx.staff && !toolOk(name, ctx.staff) ? { error: 'not-available', note: 'הכלי לא זמין' } : m.run(name, a, ctx)),
  }));
}
// sec-agent-data.js: סינון "רק שלו" / סניפים על הרשומה הגולמית (לפני המיפוי). null = בלי סינון (מנהל, או עובד עם הרשאת "של כולם")
function rowOk(id, s) {
  if (!s) return null;
  if (id === 'tasks') return (t) => !!t && (t.ow === s.uid || (s.tkS === true && t.dg === '1' && t.owner === s.uid)); // כמו isSender בחוקים
  if (id === 'shifts') return s.shf ? null : (o) => !!o && o.u === s.uid; // כמו shifts.js (full = shf)
  if ((id === 'orders' || id === 'stockMoves') && s.brs) return (x) => !!x && typeof x.br === 'string' && s.brs.includes(x.br); // brOk בחוקים
  return null;
}
// secPrefs: op שלא ברשימה – not-manager, בדיוק כמו היום
const opsFor = (who) => (who && who.role === 'employee' ? STAFF.ops.slice() : []);

// ---------- השער לעובד (secretary.js gate עם { staff: true }) ----------
// h = { o, cfgOf, T, deny, pre }. זורק בדיוק כמו היום (not-manager) כשגיטי לעובדים לא דלוקה לו
async function gate(who, h) {
  if (who.biz.status !== 'active') throw h.deny('biz-suspended', 'החשבון מושהה – פנה לספק');
  const db = h.T.tdb();
  const cfg0 = h.cfgOf(await db.doc('sec_cfg/main').get(), who.bizId);
  if (!staffOn(cfg0, who)) throw h.deny('not-manager', NOT_STAFF);
  const stf = staffOf(who);
  if (!stf) throw h.deny('not-manager', NOT_STAFF);
  const me0 = cfg0.stc[who.uid];
  const me = me0 && typeof me0 === 'object' && !Array.isArray(me0) ? { cv: me0.cv, ca: me0.ca } : {}; // בלי שם / פנייה / הגדרות של מנהל
  const consented = me.cv === CONSENT_VER;
  if (h.o && h.o.consent && !consented) throw h.pre('no-consent', 'צריך לאשר את תנאי השימוש בגיטי לפני שמתחילים');
  // אין לעובד: שכר, מידע רגיש, כלי מייל, קצב של מנהל. brLimited: true – כל מסלול קיים של מנהל מתייחס אליו כמוגבל (בלי נתוני כספים, בלי מראה, בלי מייל)
  const cfg = Object.assign({}, cfg0, { rate: RATE, pay: {}, sens: {}, mailChat: false, learn: false });
  return { who, cfg, me, consented, db, brLimited: true, sensOn: false, brs: [], hasBr: false, stf };
}
// secState לעובד: רק מה שהמסך צריך
const stateOf = (g) => Object.assign({ ok: true, staff: true, bizId: g.who.bizId, consented: g.consented, consentAt: g.consented && Number.isFinite(g.me.ca) ? g.me.ca : null, consentVer: CONSENT_VER, name: 'גיטי', rate: RATE.hour }, g.consented ? {} : { consent: CONSENT });

// ---------- ניצול לכל עובד (למנהל: מספרים בלבד, בלי תוכן) ----------
function useAdd(db, FieldValue, month, uid, mc) {
  if (!UID_RE.test(String(uid || '')) || !/^\d{4}-\d{2}$/.test(String(month || ''))) return Promise.resolve();
  const n = Number.isFinite(mc) && mc > 0 ? Math.round(mc) : 0;
  return db.doc('sec_usage/' + month).set({ st: { [uid]: { n: FieldValue.increment(1), mc: FieldValue.increment(n) } } }, { merge: true });
}
// op 'stfUse' (מנהל בלבד, קריאה בלבד): לכל עובד – שם תצוגה, מספר הודעות ועלות בחודש. אין כאן שום קריאה של sec_chat
async function useOf(db, month, capCents) {
  const s = await db.doc('sec_usage/' + month).get();
  const st = s.exists && s.get('st') && typeof s.get('st') === 'object' ? s.get('st') : {};
  const uids = Object.keys(st).filter((u) => UID_RE.test(u)).slice(0, 200);
  const names = {};
  if (uids.length) (await db.getAll(...uids.map((u) => db.doc('staff/' + u)))).forEach((d, i) => { names[uids[i]] = d.exists ? String(d.get('name') || d.get('nm') || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60) : ''; });
  const capMc = Number.isFinite(capCents) && capCents > 0 ? capCents * 1000 : 0;
  const items = uids.map((u) => {
    const x = st[u] && typeof st[u] === 'object' ? st[u] : {};
    const n = Number.isFinite(x.n) ? x.n : 0, mc = Number.isFinite(x.mc) ? x.mc : 0;
    return { name: names[u] || 'עובד', n, usd: Math.round(mc / 1000) / 100, pct: capMc ? Math.round((mc / capMc) * 1000) / 10 : null };
  }).sort((a, b) => b.n - a.n);
  return { month, items };
}

module.exports = {
  STAFF, ACT_ON, RATE, CONSENT, CONSENT_VER, PROMPT_STAFF, NOT_STAFF,
  cfgFields, staffOn, staffOf, actionsOf, toolOk, dsOk, baseOpts, cut, wrap, rowOk, opsFor, gate, stateOf, useAdd, useOf,
};
