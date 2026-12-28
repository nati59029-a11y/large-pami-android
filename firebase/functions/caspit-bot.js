'use strict';
// רובוט כספית – צד השרת (שלב B, 18.11.2026). התוסף ב-Chrome במחשב החנות (caspit-extension/) פונה ל-cxBot; חוזה: caspit-extension/README.md.
//   cxBotTok({ op:'new'|'revoke'|'info'|'now' })  – מנהל. new: אסימון '<bizId>.<32 בתים base64url>' מוצג פעם אחת; נשמר רק sha256
//                                             ב-b/{bizId}/private/cxbot { h, id, by, at, last, ua, ver, sd, lr }. מחשב אחד לעסק (חדש מבטל ישן).
//                                             info: מצב, 14 הריצות האחרונות, newMax. אותו דפוס כמו yemot-hook.js (גיבוב, timingSafeEqual, מונה יומי).
//                                             now ("סנכרן עכשיו", 18.11): בקשה req:{id,at,by} ב-private/cxbot (טרנזקציה). בלי הגבלה יומית (בעל העסק);
//                                             מסרב: no-dev (אין מחשב), pending (בקשה ממתינה < 10 דקות – מחזיר אותה), running (סנכרון רץ).
//                                             התוסף (0.1.5) בודק כל דקה ב-poll; hello עם req לוקח את הבקשה פעם אחת (req.took, req.run).
//   cxBot (HTTP, europe-west1 בלבד, POST JSON, Authorization: Bearer) – העסק נקבע רק מהאסימון. עסק פעיל + תוספת orders.
//          זהות סינתטית { uid:'cxbot:<id>', role:'manager', bot:true }. רק הפעולות שב-README (hello, cfg, upload, preview, apply, export, report, importResult, poll, hkSnap, promoQ, promoMark)
//          – אף פעם לא cxSetCfg / cxDnOk / cxFix / אסימונים / לקוחות. מגבלות: 600 פניות ו-10 ריצות ביום לעסק; 30 ניסיונות כושלים ביום לכתובת IP (גיבוב);
//          poll (כל דקה) – פטור מהמונה היומי (600), אבל עובר אימות אסימון ומונה ה-IP; כותב pl לכל היותר פעם ב-5 דקות.
//          ריצה מבקשה בטלפון (hello עם req תקין) לא נספרת במגבלת 10 הריצות – כל בקשה נוצרה בלחיצה של מנהל.
//          גוף עד 10MB (דוח היכרות עד 1MB). CORS רק לתוסף (chrome-extension://mianlmahikfdnffiipdfpojnfjhcipbp). השדה log – לרישום בלבד.
//          קטלוג ראשון → 'first-manual' (רק באפליקציה). אישור קטלוג: take:'app' (האפליקציה מנצחת). מכירות: "לא בטוח" מסומן ולא עוצר.
//          export: מעל המגבלה (≤500 מחיר, ≤ min(50, cxcfg.bot.newMax) פריטים חדשים) → 'limit' לפני שמשהו מסומן pd.
//          מנעול משותף עם הטלפון: b/{bizId}/private/cxbot.lock (30 דקות, caspit.js lockTake). יומן ריצות: cxBotRun/{runId}.
//          דוח היכרות: cxBotDisc/{id} + p/{k} (חלקים) – מנהל־על צופה ומוריד (cxBotDisc).
//   cxBotDisc({ id? }) – מנהל־על: רשימת דוחות / דוח אחד (JSON כטקסט).
//   cxBotWatch – מתוזמנת כל שעה (us-central1 בלבד) → התראה למנהלים (pushMgrs ב-daily-rep.js), פעם ביום לכל סוג:
//          needs-login (גם מיד בדיווח), selector-miss / endpoint-changed, limit, "לא סנכרן הלילה" רק אחרי 10:00 כשהיום האחרון < אתמול (חזק יותר אחרי יומיים),
//          שורות שנשלחו לכספית ועדיין ממתינות (pd) אחרי 2 קטלוגים.
//   מכירות היום (19.11, תוסף 0.1.10): upload עם partial:true + hm – רק היום, 07:00–23:59 ולא בשבת וחג (SC.quiet), חלק אחד (עד 30,000 שורות).
//          נשמר כתמונת מצב חלקית (caspit.js cxPartial → cxDayP) – בלי מלאי, בלי cxRun, בלי לקדם sd; tp:{ d, hm, at, n } ב-private/cxbot.
//          דיווח ריצה שמקדם את sd מוחק את התמונות החלקיות של הימים שנקלטו. poll מחזיר caps:['today','uq'] – תוסף 0.1.10 מפעיל לפיהן.
//   "עדכון המחשב" (19.11): cxBotTok op:'upd' → ureq:{ id, at, by } ב-private/cxbot (רק לתוסף UPD_VER ומעלה; בקשה אחת בכל 10 דקות).
//          poll מחזיר uq (מזהה הבקשה); התוסף בודק את הדיסק (lib/upd.js) ומחזיר poll עם ack + res:{ st, cur, disk } (ureq.took, ureq.res).
//          poll מקבל גם upd (מצב העדכון האוטומטי, כשהשתנה – עד כל 10 דקות) – "נבדק לאחרונה" באפליקציה.
//   שעות העובדים (22.11, תוסף 0.1.14): upload עם kind:'hours' – { run?, br (שם הסניף בכספית), m 'YYYY-MM' (החודש הנוכחי או הקודם, שעון ישראל),
//          emps:[{ id (מזהה העובד בכספית – ספרות), nm (שם העובד בכספית, עד 60), rows:[{ d YYYY-MM-DD, i HH:MM, o HH:MM|'', b דקות הפסקה, t? סה"כ בדקות, n? 1 = חוצה חצות }] }] }.
//          אימות קפדני (שדות, טיפוסים, גבולות: עד 300 עובדים, 200 שורות לעובד, 10,000 בהעלאה). נשמר לכל עסק: cxHrs/{m}_{bk}_{id} (bk = 8 תווי sha של שם הסניף)
//          { m, br, bk, e, nm, rows, n, at, run } – כל העלאה מחליפה את המסמך של אותו סניף+חודש+עובד (עובדים אחרים לא נמחקים). סבב 2: אחרי השמירה – התראת איחור למנהל (shifts.js cxLate).
//          0.1.15 (caps hours2): empty:['<מזהה>'] – עובדים שהיצוא שלהם הצליח ואין בו שורה בחודש → נמחק cxHrs של אותו סניף+חודש+עובד בלבד (emps יכול להיות ריק). רק החודש הנוכחי (אחרת bad-empty-month).
//          קצב: עד 160 העלאות שעות ביום לעסק (0.1.15; היה 120), ולכל סניף+חודש לכל היותר פעם בדקה (hr ב-private/cxbot). poll מחזיר caps:[…, 'hours'].
//          מבצעים (0.1.31): cxBotTok({ op:'promoRel', id }) – מנהל בלבד: משחרר העברה תקועה (cxPromo p ישן / m → x); info.pstuck = התקועים.
//          קריאה: cxBotTok({ op:'hours', m }) – מנהל בלבד (mgrW) → { m, list:[{ br, e, nm, rows, n, at }] } (מסך "שעות עובדים" באפליקציה, cx-hours.js; התאמה לפי שם – shfcfg/map).
//   לקוחות הקפה (24.11, hk-import.js): op:'hkSnap' – { run?, day:'YYYY-MM-DD', rows:[{ xc, tz, name, ph, addr, bal }] } (bal אגורות, חוב = חיובי, עד 2000 שורות).
//          לפני אישור ראשון באפליקציה – נשמר כ"ממתין לאישור" בלבד; אחרי האישור – הפרשים מול התמונה הקודמת. עד HK_DAY תמונות ביום לעסק (hk ב-private/cxbot). caps כולל 'hk'.
//   מבצעים לכספית (7.12.2026, תוסף 0.1.31): promoQ / promoMark / report kind:'promo' – ראו "0.1.31" בהמשך הקובץ. רק בלחיצה של בעל העסק בחלון התוסף.
//          0.1.32 (8.12.2026, החלטת בעל העסק): גם אוטומטית בריצת המוצרים כל 30 דקות (promoQ / promoMark עם auto:true), בלי מגבלת מספר.
//          מתג: cxcfg/main.promoAuto (ברירת מחדל: פועל – רק לאוטומטי) ו-promoAutoOff { at, c, run, id, more[], n } – נקבע בכל אזעקה (report promo st:'alarm',
//          גם מהלחיצה; כל אזעקה נוספת נרשמת ב-more ומתריעה). סבב בדיקה 1: עצירה באזעקה עוצרת כל כתיבה של מבצעים (גם בלחיצה): promoQ ריק (halted),
//          promoMark p → promo-halted – עד שמנהל מפעיל מחדש באפליקציה (cxBotTok op:'promoAuto', on:true → promoAutoClr = מזהי האזעקות שנוקו). info.pauto / info.pa = התוצאה האוטומטית האחרונה.
//   מוצרים כל 30 דקות (26.11.2026, תוסף 0.1.23, caps 'prod30'): התוסף מוריד קטלוג → upload → preview → apply → export new/price/upd, בלי hello,
//          ומסיים ב-report { kind:'prod', run, st:'ok'|'fail'|'skip', c?, n? } → p30:{ at, st, c, n } ב-private/cxbot (ok → גם pok = "מוצרים סונכרנו לאחרונה") ושחרור המנעול.
//          export kind:'upd' – עדכוני שם/קטגוריה/ספק ("עדכון פריטים" בכספית, תוסף UPF_VER ומעלה), עד min(LIM.updMax, cxcfg.bot.updMax). קצב: CALLS_DAY 1500 (היה 600), עד CAT_DAY קטלוגים ביום לעסק.
//          דיווח ריצה: info.prod === true → pok; info.flags.back (החזרה לסניף שהיה מוצג נכשלה) → bw:{ at, msg } (אזהרה בכרטיס, לא עוצר).
// פרטיות: ביומן השרת רק סיבות וקודים – בלי אסימון, בלי תוכן קבצים (גם בלי שמות עובדים ושעות).

const crypto = require('node:crypto');
const { onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { getFirestore, FieldValue, FieldPath } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { onCall, NEW_REGION, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const O = require('./orders')._core;
const CX = require('./caspit')._core;
const SC = require('./lib/shifts-core');
const HK = require('./hk-import')._core;
const XM = require('./lib/cx-promo-map');

const EXT_ORIGIN = 'chrome-extension://mianlmahikfdnffiipdfpojnfjhcipbp';
const MIN_VER = '0.1.0';
const OPS = ['hello', 'cfg', 'upload', 'preview', 'apply', 'export', 'report', 'importResult', 'poll', 'hkSnap', 'promoQ', 'promoMark', 'promoIn', 'promoRaw']; // 0.1.31: promoQ / promoMark – העברת מבצעים חדשים לכספית; שלב 3: promoIn – ייבוא מבצעים מכספית
const HK_DAY = 12; // לקוחות הקפה: תמונות ביום לעסק (לילה + "סנכרן עכשיו" + ניסיונות חוזרים)
const MAX_BODY = 10 * 1024 * 1024;
const DISC_MAX = 1024 * 1024;
const DISC_PART = 300000; // תווים; גם ב-3 בייטים לתו – פחות מ-1MiB למסמך
const CALLS_DAY = 1500, RUNS_DAY = 10, FAIL_IP_DAY = 30; // 26.11.2026: 600 → 1500 – מוצרים כל 30 דקות (~16 פניות × 33) לצד המכירות השעתיות והשעות
const CAT_DAY = 60; // 26.11.2026: קטלוגים (upload part 0) ביום לעסק – 33 ריצות מוצרים + לילה + "סנכרן עכשיו" + ניסיונות חוזרים
const FAIL_BUCKETS = 64; // מוני כישלונות: מספר קבוע של מסמכים (cxbot_fail/b0..b63) – כתובת מזויפת לא יוצרת מסמכים חדשים
const LIM = { price: 500, newMax: 100000, updMax: 100000 }; // 24.11.2026 (בעל העסק): פריטים חדשים – ללא הגבלה (100000 = "ללא הגבלה", התקרה הטכנית של cxExport). עד אז 50
const SCHED = { at: '03:00', tz: TK.TZ };
const MAX_DAYS = 14;
const SRUN_RE = /^[A-Za-z0-9_-]{6,40}$/; // מזהה ריצה (runId מ-hello, או מזהה של התוסף אם hello נכשל)
const TOK_RE = /^([a-z0-9-]{3,30})\.([A-Za-z0-9_-]{43})$/;
// "סנכרן עכשיו": בקשה תקפה 10 דקות; סנכרון שהתחיל נחשב רץ עד 30 דקות (או עד הדיווח); pl נכתב לכל היותר פעם ב-5 דקות
const REQ_MS = 10 * 60e3, RUN_MS = 30 * 60e3, PL_MS = 5 * 60e3;
const REQ_RE = /^q[a-z0-9]{6,30}$/;
const NOW_VER = '0.1.5'; // הגרסה הראשונה של התוסף שמגיבה ל"סנכרן עכשיו"
const UPF_VER = '0.1.24'; // 26.11.2026: התוסף הראשון שטוען את export upd בסוג הייבוא "עדכון פריטים" (קודם – "פריטים חדשים", שלא מעדכן). לתוסף ישן יותר – upd ריק, בלי סימון
const UPD_VER = '0.1.10'; // הגרסה הראשונה שמגיבה ל"עדכון המחשב" ושולחת את מכירות היום
const CAPS = ['today', 'uq', 'hours', 'hours2', 'tf', 'hk', 'prod30', 'upf']; // upf (תוסף 0.1.24): export upd בתבנית "עדכון פריטים" (CC.HDR_UPD) – התוסף טוען upd רק כשהיכולת קיימת
// prod30 (תוסף 0.1.23): מוצרים כל 30 דקות + export upd + report kind:'prod' // hours2 (תוסף 0.1.15): upload kind:'hours' מקבל empty – עובדים שכל השעות שלהם בחודש נמחקו בכספית
// tf (תוסף 0.1.19, 24.11.2026): poll מקבל tf = { s:'YYYY-MM-DD HH', c:קוד } – העדכון השעתי של מכירות היום שנכשל במחשב (עד אז נשמר רק בתוסף)
const TF_S = /^\d{4}-\d{2}-\d{2} ([01]\d|2[0-3])$/, TF_C = /^[a-z0-9-]{1,30}$/;
const UST = ['reload', 'same', 'copying', 'busy', 'none'];
const VER3 = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const TODAY_FROM = 7; // מכירות היום: מ-07:00 (שעון ישראל)
const TODAY_SKEW = 2 * 60e3; // סובלנות שעון: שעון המחשב שמקדים עד 2 דקות – מתקבל מ-06:58 / 20:58 במוצאי שבת וחג
const TODAY_GAP = 20 * 60e3; // לכל היותר העלאה חלקית אחת ל-20 דקות לעסק
// שעות העובדים (0.1.14): גבולות, וקצב – עד HRS.day העלאות ביום לעסק, ולכל סניף+חודש פעם ב-HRS.gap
const HRS = { emps: 300, rows: 200, all: 10000, day: 160, gap: 60e3, read: 1000 }; // day: 0.1.15 – כל 30 דקות 07:00–23:00 = 33 × 2 סניפים + לילה + "סנכרן עכשיו" (היה 120)
const MON_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const reqLive = (q, now) => !!(q && typeof q.id === 'string' && !q.took && now - (q.at || 0) < REQ_MS);
const ALERT_CODES = ['needs-login', 'selector-miss', 'endpoint-changed', 'limit', 'wrong-page', 'import-errors', 'import-timeout', 'import-queue-not-empty',
  'hours-format', 'hours-list', 'hours-month', 'hours-branch', 'hours-fail']; // סבב 2 (22.11): תקלות בשעות העובדים (תוסף 0.1.14) – התראה למנהל
const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const pre = (reason, msg) => new HttpsError('failed-precondition', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
const priv = (bizId, k) => getFirestore().doc(`b/${bizId}/private/${k}`);
const sha = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
const str = (v, n) => (typeof v === 'string' ? v : '').slice(0, n);
// 0.1.12: תמונת מסך הייבוא מדיווח ריצה שנכשל (info.scr – התוסף כבר סינן). לאפליקציה רק השדות הצפויים, מקוצרים; כל השאר נזרק
const sArr = (a, n, f) => (Array.isArray(a) ? a.slice(0, n).map(f) : []);
const sNum = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(99999, Math.round(x))) : 0);
function scrOut(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = (x) => (x && typeof x === 'object' ? x : {});
  return {
    flow: str(v.flow, 20), op: str(v.op, 20), err: str(v.err, 30), qhead: str(v.qhead, 10),
    heads: sArr(v.heads, 25, (x) => str(x, 60)),
    wait: sArr(v.wait, 8, (w) => ({ t: str(o(w).t, 60), vis: o(w).vis === true })),
    tables: sArr(v.tables, 8, (t) => ({ rows: sNum(o(t).rows), vis: o(t).vis === true, th: sArr(o(t).th, 15, (x) => str(x, 30)) })),
    btns: sArr(v.btns, 15, (x) => str(x, 40)),
    files: sArr(v.files, 4, (f) => ({ vis: o(f).vis === true, multi: o(f).multi === true, accept: str(o(f).accept, 80), n: sNum(o(f).n), val: o(f).val === true, lbl: str(o(f).lbl, 60), up: sArr(o(f).up, 4, (u) => str(o(u).t, 100)).filter(Boolean) })),
    dialogs: sArr(v.dialogs, 3, (d) => str(o(d).t, 60)),
  };
}

// 27.11.2026: "פירוט פקד הסניף" – האבחון שהתוסף (0.1.23+) שולח בכישלון מעבר סניף (info.flags.br.brd / flags.back.brd, selectors.js branchDiag).
// לאפליקציה (מנהל, "הריצות האחרונות") רק השדות הצפויים, מקוצרים: סוג הפקד, מצב, הסניף המוצג (שם מתוך רשימת הסניפים), מספר אפשרויות,
// חלונות (רק "מזכיר סניף/חנות" ומילות כפתורים), שמות מפתחות אחסון (בלי ערכים), האירועים שנשלחו, האם השם הופיע ומי טען מחדש. כל השאר נזרק
const BRD_EV = ['select', 'focus', 'click', 'confirm', 'err'];
function brdDiag(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = (x) => (x && typeof x === 'object' ? x : {});
  return { found: v.found === true, tag: str(v.tag, 20), sel: v.sel === true, ms: v.ms === true, act: v.act === true, open: v.open === true, cur: str(v.cur, 40), nOpt: sNum(v.nOpt),
    dlg: sArr(v.dlg, 3, (d) => ({ kw: o(d).kw === true, btns: sArr(o(d).btns, 6, (x) => str(x, 20)) })), keys: sArr(v.keys, 10, (x) => str(x, 42)) };
}
function brdOne(v, src) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = (x) => (x && typeof x === 'object' ? x : {});
  const tr = (t) => ({ pre: brdDiag(o(t).pre), post: brdDiag(o(t).post), after: brdDiag(o(t).after), ev: sArr(o(t).ev, 8, (x) => str(x, 10)).filter((x) => BRD_EV.includes(x)), shown: o(t).shown === true, rel: ['cx', 'own'].includes(o(t).rel) ? o(t).rel : '' });
  return { src, want: str(v.want, 40), big: v.big === true, n: sNum(v.n), tries: v.big ? (v.last ? [tr(v.last)] : []) : sArr(v.tries, 3, tr) };
}
// 1.12.2026: תקלות "רכות" של הריצה (לקוחות הקפה / שעות / פריטים חדשים) – כדי שיוצגו ב"הריצות האחרונות" גם כשהתקלה הראשית אחרת. קוד והודעה בלבד
const FL_KEYS = ['hk', 'hrs', 'nw'];
function flOf(info, err) {
  const f = info && typeof info === 'object' && info.flags && typeof info.flags === 'object' ? info.flags : null;
  if (!f) return null;
  const ec = err && err.code;
  const L = FL_KEYS.map((k) => f[k]).filter((v) => v && typeof v === 'object' && typeof v.code === 'string' && v.code !== ec).map((v) => ({ code: str(v.code, 40), msg: str(v.msg, 300) }));
  return L.length ? L : null;
}
function brdOf(info) {
  const f = info && typeof info === 'object' && info.flags && typeof info.flags === 'object' ? info.flags : null;
  if (!f) return null;
  const L = [f.br && f.br.brd ? brdOne(f.br.brd, 'br') : null, f.back && f.back.brd ? brdOne(f.back.brd, 'back') : null].filter(Boolean);
  return L.length ? L : null;
}

// ---------- ימים ושעות בישראל ----------
const ilDay = (t) => TK.dayStr(TK.ymdOf(t));
const ilHour = (t) => TK.wall(t).hh;
const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
// כמו daysToFetch בתוסף (lib/days.js): מהיום שאחרי היום האחרון שנקלט ועד אתמול; בלי – רק אתמול; לכל היותר 14 ימים אחורה; אף פעם לא היום
function daysFor(sd, today) {
  const min = addDays(today, -MAX_DAYS);
  let d = sd && CX.DATE_RE.test(sd) ? addDays(sd, 1) : addDays(today, -1);
  if (d < min) d = min;
  const out = [];
  for (; d < today; d = addDays(d, 1)) out.push(d);
  return out;
}
function cmpVer(a, b) {
  const p = (v) => String(v || '0').split('.').map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1;
  return 0;
}

// ---------- אסימון ----------
async function verify(tok) {
  const m = TOK_RE.exec(typeof tok === 'string' ? tok : '');
  if (!m) return null;
  const s = await priv(m[1], 'cxbot').get();
  const h = s.exists ? s.get('h') : '';
  const mine = sha(tok);
  if (typeof h !== 'string' || h.length !== mine.length || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(mine))) return null;
  return { bizId: m[1], dev: s.data() };
}

// cxBotTok({ op }) – מנהל. new → { token, id } (פעם אחת). revoke → { ok }. info → מצב הרובוט
async function cxBotTok(w, input) {
  O.onlyKeys(input, input.op === 'hours' ? ['op', 'm'] : input.op === 'retry' ? ['op', 'c'] : input.op === 'promoRel' ? ['op', 'id'] : input.op === 'promoAuto' || input.op === 'promoInDry' || input.op === 'promoInAll' ? ['op', 'on'] : ['op']);
  if (!w.bizId) throw pre('no-biz', 'בחרו עסק');
  const ref = priv(w.bizId, 'cxbot');
  if (input.op === 'new') {
    const token = w.bizId + '.' + crypto.randomBytes(32).toString('base64url');
    const id = crypto.randomBytes(4).toString('hex');
    const old = await ref.get();
    // מחשב אחד לעסק: האסימון הקודם מתבטל. היום האחרון שנקלט (sd) נשמר – כדי לא להביא שוב ימים שכבר נקלטו
    await ref.set({ h: sha(token), id, by: w.uid, at: Date.now(), last: null, ua: '', ver: '', sd: old.exists ? old.get('sd') || null : null, lr: null });
    await CX.lockFree(w.bizId, 'bot:' + (old.exists ? old.get('id') : '')).catch(() => {});
    logger.info('cxBotTok: new', { biz: w.bizId, id });
    return { token, id };
  }
  if (input.op === 'revoke') {
    const old = await ref.get();
    if (old.exists) await ref.set({ h: '', rev: Date.now(), revBy: w.uid }, { merge: true });
    if (old.exists) await CX.lockFree(w.bizId, 'bot:' + old.get('id')).catch(() => {});
    logger.info('cxBotTok: revoke', { biz: w.bizId });
    return { ok: true };
  }
  if (input.op === 'info') {
    const db = T.tdb();
    const [s, c, runs] = await Promise.all([ref.get(), db.doc(CX.CFG).get(), db.collection('cxBotRun').orderBy('at', 'desc').limit(14).get()]);
    const d = s.exists ? s.data() : {};
    const cfg = CX.cfgOf(c);
    const out = {
      dev: d.h ? { id: d.id, at: d.at || null, last: d.last || null, ver: d.ver || '', ua: str(d.ua, 120), upd: d.upd || null } : null,
      sd: d.sd || null, lr: d.lr || null, lok: d.lok || null, li: d.li || null, nwDup: d.nwDup || null, nwVar: d.nwVar || null, newMax: cfg.bot.newMax, updMax: cfg.bot.updMax, limits: LIM,
      p30: d.h ? d.p30 || null : null, updOff: CX.updOff(cfg) || null, upStuck: d.upStuck || null, upMan: d.upMan || null, pok: d.pok || null, bw: d.h ? d.bw || null : null, schedule: SCHED, first: !cfg.last, sa: !!w.superadmin,
      req: d.h && d.req ? { id: d.req.id, at: d.req.at || 0, took: d.req.took || null, wait: d.req.wait || null } : null, pl: d.h ? d.pl || null : null, nowVer: NOW_VER, now: Date.now(), reqMs: REQ_MS,
      ureq: d.h && d.ureq && d.ureq.id ? { id: d.ureq.id, at: d.ureq.at || 0, took: d.ureq.took || null, res: d.ureq.res || null } : null, updVer: UPD_VER,
      tp: d.h && d.tp && d.tp.d === ilDay(Date.now()) ? d.tp : null, // מכירות היום – רק של היום (שעון ישראל)
      tf: d.h && d.tf && typeof d.tf.s === 'string' && d.tf.s.slice(0, 10) === ilDay(Date.now()) ? d.tf : null, // 0.1.19: עדכון שעתי שנכשל היום
      hrl: d.h ? d.hrl || null : null, // 0.1.14: העלאת השעות האחרונה (מספרים בלבד)
      runs: runs.docs.map((x) => { const r = x.data(); return { id: x.id, at: r.at, end: r.end || null, st: r.st, manual: !!r.manual, req: !!r.req, days: r.days || [], err: r.err || null, imp: r.imp || null, scr: r.st !== 'ok' && r.info ? scrOut(r.info.scr) : null, brd: brdOf(r.info), fl: flOf(r.info, r.err) }; }),
    };
    out.pstuck = await promoStuck(db, Date.now()).catch(() => []); // 0.1.31: מבצעים שההעברה שלהם נתקעה – כפתור "שחרור" בכרטיס
    out.pauto = pqAuto(c.exists ? c.data() : null); // 0.1.32: מתג ההעברה האוטומטית (ועצירה באזעקה)
    out.pa = d.h ? d.pa || null : null; // 0.1.32: התוצאה האוטומטית האחרונה (מספרים בלבד)
    out.pp = d.h ? d.pp || null : null;
    out.pi = d.h ? d.pi || null : null; // שלב 3: ייבוא המבצעים האחרון (מספרים בלבד)
    out.piDry = !(c.exists && c.get('promoInDry') === false); // שלב 3: ריצה יבשה (ברירת מחדל: כן)
    out.piWhy = c.exists && c.get('piWhy') ? c.get('piWhy').c || {} : {};
    out.piAll = !(c.exists && c.get('promoInAll') === false); // מבצע מיובא גם מחוץ לקופה (ברירת מחדל: כן – החלטת בעל העסק 17.12.2026)
    if (w.superadmin) out.disc = (await db.collection('cxBotDisc').orderBy('at', 'desc').limit(5).get()).docs.map((x) => ({ id: x.id, at: x.get('at'), size: x.get('size') }));
    return out;
  }
  if (input.op === 'now') {
    const now = Date.now(), id = 'q' + now.toString(36) + crypto.randomBytes(3).toString('hex');
    const r = await ref.firestore.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const d = s.exists ? s.data() : {};
      if (!d.h) return { no: 'no-dev' };
      const q = d.req, lr = d.lr;
      if (reqLive(q, now)) return { no: 'pending', req: { id: q.id, at: q.at } };
      // סנכרון רץ: התחיל מבקשה קודמת ועוד לא דווח, או דיווח "רץ" אחרון – עד 30 דקות
      if ((q && q.took && now - q.took < RUN_MS && !(lr && (lr.at || 0) >= q.took)) || (lr && lr.st === 'run' && now - (lr.at || 0) < RUN_MS)) return { no: 'running' };
      // update מחליף את המפה req כולה (set+merge היה ממזג took/run/wait מהבקשה הקודמת)
      tx.update(ref, { req: { id, at: now, by: w.uid } });
      return { req: { id, at: now } };
    });
    if (r.no === 'no-dev') throw pre('no-dev', 'אין מחשב מחובר. קודם מחברים את מחשב החנות.');
    if (r.no === 'pending') throw new HttpsError('failed-precondition', 'כבר נשלחה בקשה – ממתינים למחשב.', { reason: 'pending', req: r.req });
    if (r.no === 'running') throw pre('running', 'הסנכרון כבר רץ במחשב החנות.');
    logger.info('cxBotTok: now', { biz: w.bizId });
    return { ok: true, req: r.req };
  }
  // שעות העובדים מכספית (0.1.14) לחודש אחד – מנהל בלבד (cxBotTok עובר דרך mgrW), רק העסק שלו (T.tdb). לתצוגה בסבב הבא
  if (input.op === 'hours') {
    if (typeof input.m !== 'string' || !MON_RE.test(input.m)) throw bad('bad-month', 'חודש לא תקין (YYYY-MM)');
    const q = await T.tdb().collection('cxHrs').where('m', '==', input.m).limit(HRS.read).get();
    const list = q.docs.map((d) => { const x = d.data(); return { br: x.br || '', e: x.e || '', nm: x.nm || '', rows: Array.isArray(x.rows) ? x.rows : [], n: x.n || 0, at: x.at || 0 }; });
    list.sort((a, b) => (a.br < b.br ? -1 : a.br > b.br ? 1 : a.nm < b.nm ? -1 : a.nm > b.nm ? 1 : a.e < b.e ? -1 : 1));
    return { m: input.m, list };
  }
  // "עדכון המחשב": בקשה לתוסף לבדוק אם המשימה ב-Windows כבר הורידה גרסה חדשה, ולהיטען מחדש אם בטוח. לא מוריד כלום בעצמו.
  // סבב בדיקה 1: "נסה שוב" לעדכון פריט שנתקע (uq) – המונה מתאפס, והפריט יוצא מרשימת "לא נקלט" בכרטיס
  if (input.op === 'retry') {
    await CX.updRetry(input.c);
    await ref.firestore.runTransaction(async (tx) => {
      const s = await tx.get(ref), u = s.exists ? s.get('upStuck') : null;
      if (!u || !Array.isArray(u.l)) return;
      const l = u.l.filter((d) => d.c !== input.c);
      if (l.length !== u.l.length) tx.update(ref, { upStuck: Object.assign({}, u, { l, n: Math.max(0, (u.n || 0) - 1) }) });
    });
    return { ok: true };
  }
  if (input.op === 'upd') {
    const now = Date.now(), id = 'q' + now.toString(36) + crypto.randomBytes(3).toString('hex');
    const r = await ref.firestore.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const d = s.exists ? s.data() : {};
      if (!d.h) return { no: 'no-dev' };
      if (cmpVer(d.ver, UPD_VER) < 0) return { no: 'old-ext' };
      const u = d.ureq;
      if (reqLive(u, now)) return { no: 'pending', req: { id: u.id, at: u.at } };
      tx.update(ref, { ureq: { id, at: now, by: w.uid } });
      return { req: { id, at: now } };
    });
    if (r.no === 'no-dev') throw pre('no-dev', 'אין מחשב מחובר. קודם מחברים את מחשב החנות.');
    if (r.no === 'old-ext') throw pre('old-ext', `בתוסף שבמחשב אין עדיין "עדכון המחשב" (צריך גרסה ${UPD_VER} ומעלה). העדכון האוטומטי יביא אותה לבד.`);
    if (r.no === 'pending') throw new HttpsError('failed-precondition', 'כבר נשלחה בקשה – ממתינים למחשב.', { reason: 'pending', req: r.req });
    logger.info('cxBotTok: upd', { biz: w.bizId });
    return { ok: true, req: r.req };
  }
  // 0.1.31 (תיקון בודק 4): שחרור מבצע שההעברה שלו לכספית נתקעה – מנהל בלבד (mgrW), אחרי בדיקה בכספית
  if (input.op === 'promoRel') { const r = await promoRel(w, input.id, Date.now()); logger.info('cxBotTok: promoRel', { biz: w.bizId }); return r; }
  // 0.1.32: העברה אוטומטית של מבצעים – מנהל בלבד (mgrW). on:false → כבוי; on:true → פועל, ומנקה עצירה באזעקה (promoAutoOff) – "הפעלה מחדש"
  if (input.op === 'promoAuto') {
    if (typeof input.on !== 'boolean') throw bad('bad-on', 'ערך לא תקין');
    const now = Date.now(), ref2 = T.tdb().doc(CX.CFG);
    await ref2.firestore.runTransaction(async (tx) => {
      const s0 = await tx.get(ref2), off = s0.exists ? s0.get('promoAutoOff') : null;
      // סבב בדיקה 1: מזהי האזעקות שנוקו בהפעלה מחדש (עד PQ_CLR אחרונים) – התוסף מבטל את העצירה המקומית רק כשהמזהה שלו ביניהם
      const ids = off ? pqOffIds(off) : [], clr = (s0.exists && Array.isArray(s0.get('promoAutoClr')) ? s0.get('promoAutoClr') : []).concat(ids).slice(-PQ_CLR);
      tx.set(ref2, input.on ? Object.assign({ promoAuto: true, promoAutoOff: FieldValue.delete(), promoAutoOn: { at: now, by: w.uid, ids } }, ids.length ? { promoAutoClr: clr } : {}) : { promoAuto: false, promoAutoBy: { at: now, by: w.uid } }, { merge: true });
    });
    logger.info('cxBotTok: promoAuto', { biz: w.bizId, on: input.on });
    return { ok: true, pauto: pqAuto((await ref2.get()).data()) };
  }
  // שלב 3: ייבוא מבצעים מכספית – ריצה יבשה (on:true, ברירת מחדל: רק סופר) או כתיבה (on:false). מנהל בלבד (mgrW)
  if (input.op === 'promoInDry') {
    if (typeof input.on !== 'boolean') throw bad('bad-on', 'ערך לא תקין');
    await T.tdb().doc(CX.CFG).set({ promoInDry: input.on, promoInDryBy: { at: Date.now(), by: w.uid } }, { merge: true });
    logger.info('cxBotTok: promoInDry', { biz: w.bizId, on: input.on });
    return { ok: true, piDry: input.on };
  }
  // סבב בדיקה 1 (החלטת בעל העסק 17.12.2026): מבצע מיובא חל בכל המקומות (ברירת מחדל); on:false – רק בקופה (מתג חירום) (lib/promo-read.js). מנהל בלבד
  if (input.op === 'promoInAll') {
    if (typeof input.on !== 'boolean') throw bad('bad-on', 'ערך לא תקין');
    await T.tdb().doc(CX.CFG).set({ promoInAll: input.on, promoInAllBy: { at: Date.now(), by: w.uid } }, { merge: true });
    logger.info('cxBotTok: promoInAll', { biz: w.bizId, on: input.on });
    return { ok: true, piAll: input.on };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}

// cxBotDisc({ id? }) – מנהל־על בלבד: בלי id – 10 הדוחות האחרונים; עם id – הדוח (data: JSON כטקסט)
async function cxBotDisc(w, input) {
  O.onlyKeys(input, ['id']);
  if (!w.superadmin) throw deny('not-superadmin', 'הפעולה זמינה למנהל־על בלבד');
  const db = T.tdb();
  if (input.id === undefined) return { list: (await db.collection('cxBotDisc').orderBy('at', 'desc').limit(10).get()).docs.map((x) => ({ id: x.id, at: x.get('at'), size: x.get('size'), ver: x.get('ver') || '' })) };
  if (typeof input.id !== 'string' || !SRUN_RE.test(input.id)) throw bad('bad-id', 'מזהה לא תקין');
  const ref = db.doc('cxBotDisc/' + input.id);
  const [x, p] = await Promise.all([ref.get(), ref.collection('p').get()]);
  if (!x.exists) throw new HttpsError('not-found', 'הדוח לא נמצא', { reason: 'no-disc' });
  return { id: x.id, at: x.get('at'), size: x.get('size'), data: p.docs.sort((a, b) => +a.id - +b.id).map((d) => d.get('s') || '').join('') };
}

// ---------- מגבלות ----------
// כתובת הלקוח: הערך הימני ביותר ב-X-Forwarded-For – זה שהתשתית של Google (Cloud Run, שעליו רצות פונקציות v2) מוסיפה בסוף;
// הערכים משמאל נשלטים בידי הלקוח. (הנחה לפי מקורות משניים, לא מתיעוד רשמי – לא מאומת.) בלי הכותרת – req.ip.
// גם אם ההנחה שגויה: המונה רק מאט ניסיונות כושלים – בקשה עם אסימון תקין לעולם לא נחסמת בגללו.
function clientIp(req) {
  const xs = String((req.headers || {})['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return xs.length ? xs[xs.length - 1] : String(req.ip || '');
}
const failRef = (ip) => getFirestore().doc('cxbot_fail/b' + (parseInt(sha('cxip:' + ip).slice(0, 8), 16) % FAIL_BUCKETS));
async function ipBlocked(ip, day) {
  const s = await failRef(ip).get();
  return s.exists && s.get('day') === day && (s.get('n') || 0) >= FAIL_IP_DAY;
}
async function ipFail(ip, day) {
  const ref = failRef(ip);
  await ref.firestore.runTransaction(async (tx) => { const s = await tx.get(ref); const n = s.exists && s.get('day') === day ? s.get('n') || 0 : 0; tx.set(ref, { day, n: n + 1 }); });
}
// מונה יומי לעסק: פניות וריצות (hello במצב sync). מעל המגבלה → false
async function useOk(bizId, day, isRun, lim) {
  const ref = priv(bizId, 'cxbot.use');
  return ref.firestore.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const same = s.exists && s.get('day') === day;
    const n = (same ? s.get('n') || 0 : 0) + 1, runs = (same ? s.get('runs') || 0 : 0) + (isRun ? 1 : 0);
    if (n > lim.calls || runs > lim.runs) return false;
    tx.set(ref, { day, n, runs });
    return true;
  });
}

// ---------- הפעולות של הרובוט ----------
const runRef = (id) => T.tdb().doc('cxBotRun/' + id);
const limitsOf = (cfg) => ({ price: LIM.price, newMax: Math.max(0, Math.min(LIM.newMax, cfg.bot.newMax)), updMax: CX.updOff(cfg) ? 0 : Math.max(0, Math.min(LIM.updMax, cfg.bot.updMax)) }); // updOff = מתג החירום cxcfg.updOk:false (caspit.js)
async function cfgNow() { return CX.cfgOf(await T.tdb().doc(CX.CFG).get()); }
// מצב העדכון האוטומטי של התוסף (0.1.7, upd.json מהמחשב, ב-hello). לא תקין → מתעלמים (לא מכשילים את הסנכרון).
// { at, ok, ver, err, fails, rx (מתי התקבל) }; at לא בעתיד (שעון מחשב שגוי → rx)
function updOf(u, now) {
  if (!u || typeof u !== 'object' || Array.isArray(u) || typeof u.ok !== 'boolean' || !Number.isFinite(u.at) || u.at <= 0) return null;
  const ver = typeof u.ver === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(u.ver) ? u.ver : '';
  return { at: Math.min(Math.round(u.at), now), ok: u.ok, ver, err: str(u.err, 120).replace(/[^\w .:/()-]/g, ''), fails: Number.isInteger(u.fails) && u.fails > 0 ? Math.min(u.fails, 999) : 0, rx: now };
}
function pick(b, keys) { const o = {}; for (const k of keys) if (b[k] !== undefined) o[k] = b[k]; return o; }
async function runKind(run) { const r = await T.tdb().doc('cxRun/' + run).get(); return r.exists ? r.get('kind') || 'cat' : null; }
const runOf = (v) => { if (typeof v !== 'string' || !CX.RUN_RE.test(v)) throw bad('bad-run', 'מזהה סנכרון לא תקין'); return v; };

const OPF = {
  async hello(w, b, x) {
    const mode = b.mode === 'connect' ? 'connect' : 'sync';
    const cfg = await cfgNow();
    const today = ilDay(x.now), sd = x.dev.sd || null;
    const days = mode === 'connect' ? [] : daysFor(sd, today);
    const runId = 'r' + x.now.toString(36) + crypto.randomBytes(5).toString('hex');
    // ריצה מבקשה בטלפון ("סנכרן עכשיו"): לוקחים את הבקשה פעם אחת בלבד. בקשה שכבר נלקחה / פגה / אחרת → req-gone (בלי ריצה)
    let req = null;
    if (b.req !== undefined) {
      if (mode !== 'sync' || typeof b.req !== 'string' || !REQ_RE.test(b.req)) throw bad('bad-req', 'בקשה לא תקינה');
      const ref = priv(w.bizId, 'cxbot');
      req = await ref.firestore.runTransaction(async (tx) => {
        const s = await tx.get(ref), q = s.exists ? s.get('req') : null;
        if (!reqLive(q, x.now) || q.id !== b.req) return null;
        tx.set(ref, { req: Object.assign({}, q, { took: x.now, run: runId }) }, { merge: true });
        return q.id;
      });
      if (!req) throw pre('req-gone', 'הבקשה מהטלפון כבר טופלה או פגה');
    }
    if (mode === 'sync') await runRef(runId).set(Object.assign({ at: x.now, d: today, st: 'run', ver: x.ver, manual: b.manual === true || !!req, days, dev: x.dev.id }, req ? { req } : {}));
    const u = updOf(b.upd, x.now);
    await priv(w.bizId, 'cxbot').set(Object.assign({ last: x.now, ver: x.ver, ua: x.ua }, x.dev.conn ? {} : { conn: x.now }, u ? { upd: u } : {}), { merge: true });
    return { runId, minVer: MIN_VER, enabled: true, biz: { name: (w.biz && w.biz.name) || '' }, days, lastSales: sd, schedule: SCHED, limits: limitsOf(cfg) };
  },
  async cfg(w, b, x) {
    O.onlyKeys(b, []);
    return { schedule: SCHED, lastSales: x.dev.sd || null, limits: limitsOf(await cfgNow()) };
  },
  async upload(w, b, x, o) {
    const kind = b.kind == null ? 'cat' : b.kind;
    if (kind === 'hours') return uploadHours(w, b, x, o);
    if (kind === 'sales' && b.partial !== undefined) return uploadToday(w, b, x);
    if (kind === 'sales') {
      O.onlyKeys(b, ['run', 'kind', 'day', 'part', 'parts', 'lines']);
      if (typeof b.day !== 'string' || !CX.DATE_RE.test(b.day) || b.day >= ilDay(x.now)) throw bad('bad-day', 'יום מכירות לא תקין (רק ימים שלמים)');
      // כל שורה – מהיום שנשלח (ולכן רק ימים שלמים)
      if (Array.isArray(b.lines) && b.lines.some((l) => !l || typeof l !== 'object' || l.d !== b.day)) throw bad('day-mismatch', 'שורת מכירה מיום אחר מהיום שנשלח');
      return CX.FNS.cxUpload(w, pick(b, ['run', 'kind', 'part', 'parts', 'lines']));
    }
    O.onlyKeys(b, ['run', 'part', 'parts', 'items']);
    // 26.11.2026: עד CAT_DAY קטלוגים ביום (נספר בחלק הראשון) – מוצרים כל 30 דקות לא יכולים לברוח
    if (b.part === 0) {
      const ref = priv(w.bizId, 'cxbot'), day = ilDay(x.now);
      const okRate = await ref.firestore.runTransaction(async (tx) => {
        const s0 = await tx.get(ref), cu = (s0.exists && s0.get('cu')) || {};
        const n = cu.d === day ? +cu.n || 0 : 0;
        if (n >= CAT_DAY) return false;
        tx.set(ref, { cu: { d: day, n: n + 1 } }, { merge: true });
        return true;
      });
      if (!okRate) throw new HttpsError('resource-exhausted', 'יותר מדי קטלוגים היום', { reason: 'rate' });
    }
    return CX.FNS.cxUpload(w, pick(b, ['run', 'part', 'parts', 'items']));
  },
  async preview(w, b) {
    O.onlyKeys(b, ['run']);
    const run = runOf(b.run);
    const kind = await runKind(run);
    // קטלוג ראשון – רק באפליקציה: לא מחשבים תצוגה (חוסך זמן); האישור יסרב ב-first-manual
    if (kind === 'cat' && !(await cfgNow()).last) return { first: true, cnt: null, kind };
    const r = await CX.FNS.cxPreview(w, { run });
    return { cnt: r.cnt, first: !!r.first, kind: r.kind || 'cat' };
  },
  async apply(w, b, x) {
    O.onlyKeys(b, ['run']);
    const run = runOf(b.run);
    const kind = await runKind(run);
    if (kind === 'cat' && !(await cfgNow()).last) throw pre('first-manual', 'את הסנכרון הראשון של הקטלוג עושים באפליקציה (סנכרון כספית). המכירות ממשיכות להיקלט.');
    await CX.lockTake(w.bizId, 'bot:' + x.dev.id);
    const r = await CX.FNS.cxApply(w, kind === 'sales' ? { run } : { run, take: 'app' }); // האפליקציה מנצחת בהתנגשות מחיר/עלות
    return { done: !!r.done, next: r.next, res: r.res || {}, dup: !!r.dup };
  },
  async export(w, b, x) {
    O.onlyKeys(b, ['kind', 'max']);
    if (!['new', 'price', 'upd'].includes(b.kind)) throw bad('bad-kind', 'סוג קובץ לא תקין');
    const cap = (L) => (b.kind === 'new' ? L.newMax : b.kind === 'upd' ? L.updMax : L.price);
    if (!Number.isInteger(b.max) || b.max < 0 || b.max > cap(LIM)) throw bad('bad-max', 'מגבלה לא תקינה');
    const lim = limitsOf(await cfgNow());
    const max = Math.min(b.max, cap(lim));
    await CX.lockTake(w.bizId, 'bot:' + x.dev.id);
    if (b.kind === 'upd' && (cmpVer(x.ver, UPF_VER) < 0 || max === 0)) return { n: 0, csv: '', rows: [], added: 0 }; // תוסף ישן / updMax 0 = כבוי (בלי limit)
    const r = await CX.FNS.cxExport(w, { kind: b.kind, max });
    // 26.11.2026: מוצרים שהברקוד שלהם כבר בכספית – לא נשלחו; לכרטיס הרובוט (כמה + עד 20 שמות וברקודים)
    if (b.kind === 'new') await priv(w.bizId, 'cxbot').set({ nwDup: { n: r.dupN || 0, at: x.now, l: (r.dup || []).slice(0, 20).map((d) => ({ n: str(d.n, 80), bc: str(d.bc, 40), cx: str(d.cx, 40) })) },
      nwVar: { n: r.varN || 0, at: x.now, l: (r.vars || []).slice(0, 100).map((d) => ({ n: str(d.n, 80), cx: str(d.cx, 40) })) } }, { merge: true }); // 26.11.2026: וריאנטים של פריט בכספית (לא "כפולים")
    // סבב בדיקה 1: עדכוני פריטים שנשלחו 3 פעמים ולא נקלטו – לכרטיס הרובוט ("לבדוק")
    if (b.kind === 'upd' && !r.off && !r.noLast) await priv(w.bizId, 'cxbot').set({ upStuck: { n: r.stuckN || 0, at: x.now, l: (r.stuck || []).slice(0, 20).map((d) => ({ n: str(d.n, 80), c: str(d.c, 40) })) },
      upMan: { n: r.manN || 0, at: x.now, l: (r.man || []).slice(0, 20).map((d) => ({ n: str(d.n, 80), c: str(d.c, 40), k: (d.k || []).filter((k) => ['nm', 'ct', 'sp'].includes(k)) })) } }, { merge: true }); // סבב בדיקה 1: "לעדכן ידנית בכספית"
    return { n: r.n, csv: r.csv, rows: r.rows, added: r.added || 0 };
  },
  async importResult(w, b, x) {
    O.onlyKeys(b, ['run', 'kind', 'n', 'ok', 'text', 'hash', 'id', 'status', 'errors', 'loaded']);
    // תוסף 0.1.4: השורה בטבלת "טעינות קודמות" של כספית – מזהה, סטטוס, שגויים, נטענו (-1 = לא ידוע)
    const int = (v) => (v === undefined ? undefined : Number.isInteger(v) && v >= -1 && v <= 1e9 ? v : NaN);
    const ex = { id: int(b.id), errors: int(b.errors), loaded: int(b.loaded) };
    if (Object.values(ex).some((v) => Number.isNaN(v)) || (b.status !== undefined && typeof b.status !== 'string')) throw bad('bad-import', 'דיווח טעינה לא תקין');
    if (typeof b.run !== 'string' || !SRUN_RE.test(b.run) || !['new', 'price', 'upd'].includes(b.kind) || !Number.isInteger(b.n) || b.n < 0 || b.n > 100000) throw bad('bad-import', 'דיווח טעינה לא תקין');
    if (b.hash !== undefined && (typeof b.hash !== 'string' || !/^[0-9a-f]{64}$/.test(b.hash))) throw bad('bad-import', 'דיווח טעינה לא תקין');
    const rec = Object.assign({ n: b.n, ok: b.ok === true, text: str(b.text, 500), hash: b.hash || '', at: x.now }, ex.id !== undefined ? { id: ex.id, status: str(b.status, 40), errors: ex.errors === undefined ? -1 : ex.errors, loaded: ex.loaded === undefined ? -1 : ex.loaded } : {});
    await runRef(b.run).set({ imp: { [b.kind]: rec }, upd: x.now }, { merge: true });
    await priv(w.bizId, 'cxbot').set({ li: Object.assign({ kind: b.kind, run: b.run }, rec) }, { merge: true }); // הטעינה האחרונה לכספית (לכרטיס הרובוט)
    if (b.kind === 'upd' && ex.id > 0 && b.hash) await CX.updAck(b.hash); // סבב בדיקה 1: ניסיון נספר רק כשהקובץ באמת נטען
    return {};
  },
  async report(w, b, x, o) {
    if (b.kind === 'disc') {
      O.onlyKeys(b, ['kind', 'data']);
      const s = JSON.stringify(b.data === undefined ? null : b.data);
      if (s.length > DISC_MAX) throw bad('too-big', 'דוח ההיכרות גדול מדי (עד 1MB)');
      const db = T.tdb(), id = 'd' + x.now.toString(36) + crypto.randomBytes(3).toString('hex');
      const ref = db.doc('cxBotDisc/' + id), bt = db.batch();
      bt.set(ref, { at: x.now, size: s.length, ver: x.ver, dev: x.dev.id });
      for (let k = 0, i = 0; i < s.length; k++, i += DISC_PART) bt.set(ref.collection('p').doc(String(k)), { s: s.slice(i, i + DISC_PART) });
      await bt.commit();
      return { id };
    }
    // 26.11.2026: סיום ריצת מוצרים (30 דקות) – דיווח קצר בלבד, ושחרור המנעול
    if (b.kind === 'prod') {
      try {
        O.onlyKeys(b, ['run', 'kind', 'st', 'c', 'n']);
        if (typeof b.run !== 'string' || !SRUN_RE.test(b.run) || !['ok', 'fail', 'skip'].includes(b.st) || (b.c !== undefined && (typeof b.c !== 'string' || !TF_C.test(b.c)))) throw bad('bad-report', 'דיווח לא תקין');
        const nn = b.n && typeof b.n === 'object' && !Array.isArray(b.n) ? b.n : {};
        const n = {}; for (const k of ['cat', 'nw', 'pr', 'up']) if (Number.isInteger(nn[k]) && nn[k] >= 0) n[k] = Math.min(nn[k], 1e6);
        const up = { p30: Object.assign({ at: x.now, st: b.st, run: b.run, n }, b.c ? { c: b.c } : {}) };
        if (b.st === 'ok') up.pok = x.now;
        await priv(w.bizId, 'cxbot').set(up, { merge: true });
        return {};
      } finally {
        // סבב בדיקה 1: לא משחררים את המנעול כשריצה לילית של המחשב באמצע (אותו בעלים) – היא תשחרר בדיווח שלה
        const last = await T.tdb().collection('cxBotRun').orderBy('at', 'desc').limit(1).get().catch(() => null);
        const lr0 = last && last.docs[0] ? last.docs[0].data() : null;
        const busy = lr0 && ['run', 'wait'].includes(lr0.st) && x.now - (lr0.at || 0) < 3 * 3600e3;
        if (!busy) await CX.lockFree(w.bizId, 'bot:' + x.dev.id).catch(() => {});
      }
    }
    // 0.1.31: סיום העברת מבצעים לכספית – מספרים בלבד; אזעקה (ספירה / בקשת כתיבה לא צפויה) → התראה למנהל
    // 0.1.32: auto:true – הריצה האוטומטית (→ pa; הלחיצה → pp). n: ok, rec, man, err, skip, stk (תקועים), left (נשארו לריצה הבאה – תקציב הזמן).
    //   אזעקה (גם מהלחיצה) → cxcfg/main.promoAutoOff { at, c, run } – ההעברה האוטומטית כבויה עד הפעלה מחדש של מנהל באפליקציה
    if (b.kind === 'promo') {
      O.onlyKeys(b, ['run', 'kind', 'st', 'c', 'n', 'auto', 'aid']);
      if (typeof b.run !== 'string' || !SRUN_RE.test(b.run) || !['ok', 'fail', 'alarm', 'none'].includes(b.st) || (b.c !== undefined && (typeof b.c !== 'string' || !TF_C.test(b.c))) || (b.auto !== undefined && b.auto !== true)) throw bad('bad-report', 'דיווח לא תקין');
      if (b.aid !== undefined && (b.st !== 'alarm' || typeof b.aid !== 'string' || !SRUN_RE.test(b.aid))) throw bad('bad-report', 'דיווח לא תקין'); // סבב בדיקה 1: מזהה האזעקה
      const nn = b.n && typeof b.n === 'object' && !Array.isArray(b.n) ? b.n : {};
      const n = {}; for (const k of ['ok', 'man', 'err', 'rec', 'skip', 'stk', 'left']) if (Number.isInteger(nn[k]) && nn[k] >= 0) n[k] = Math.min(nn[k], 1000);
      // קודם העצירה – גם אם השמירה / ההתראה נכשלות. aid (תוסף 0.1.32) – מזהה האזעקה; בלי (תוסף ישן) – מזהה הריצה
      const aid = b.st === 'alarm' ? b.aid || b.run : null, stop = aid ? await pqAutoStop(T.tdb(), x.now, b.c || 'promo-push-alarm', b.run, aid) : null;
      await priv(w.bizId, 'cxbot').set({ [b.auto ? 'pa' : 'pp']: Object.assign({ at: x.now, st: b.st, run: b.run, n }, b.c ? { c: b.c } : {}) }, { merge: true });
      // סבב בדיקה 1: כל אזעקה חדשה מתריעה – בלי המגבלה של התראה אחת לסוג ביום. סבב בדיקה 2: לפחות התראה אחת לכל aid – הדגל al (מזהי האזעקות
      // שההתראה עליהן נשלחה) נרשם רק אחרי שליחה מוצלחת; כישלון (גם של השמירה למעלה) → שגיאה בלי aid, התוסף שולח שוב, ואז נשלחת ההתראה שחסרה.
      // o.alert – לבדיקות בלבד (כמו o.send)
      if (stop && stop.rec && !stop.alerted) {
        await ((o && o.alert) || alertBiz)(w.bizId, ['promo-alarm'], x.now, o, { force: true });
        await pqAlerted(T.tdb(), aid);
      }
      return stop && stop.rec ? { aid } : {}; // aid בתשובה = השרת רשם את האזעקה והתריע (התוסף מסמן sent רק כך); full → בלי aid, התוסף ינסה שוב
    }
    // שלב 3: סיום ייבוא המבצעים מכספית – מספרים בלבד (בלי שמות, בלי סכומים) → pi ב-private/cxbot (כרטיס "רובוט")
    if (b.kind === 'promoIn') {
      O.onlyKeys(b, ['run', 'kind', 'st', 'c', 'n', 'dry']);
      if (typeof b.run !== 'string' || !SRUN_RE.test(b.run) || !['ok', 'fail', 'alarm', 'part'].includes(b.st) || (b.c !== undefined && (typeof b.c !== 'string' || !TF_C.test(b.c))) || (b.dry !== undefined && typeof b.dry !== 'boolean')) throw bad('bad-report', 'דיווח לא תקין');
      const nn = b.n && typeof b.n === 'object' && !Array.isArray(b.n) ? b.n : {};
      const n = {}; for (const k of PI_N.concat(['tot', 'err', 'drop'])) if (Number.isInteger(nn[k]) && nn[k] >= 0) n[k] = Math.min(nn[k], 100000);
      await priv(w.bizId, 'cxbot').set({ pi: Object.assign({ at: x.now, st: b.st, run: b.run, n }, b.c ? { c: b.c } : {}, b.dry !== undefined ? { dry: b.dry } : {}) }, { merge: true });
      return {};
    }
    if (b.kind !== 'run') throw bad('bad-kind', 'סוג דיווח לא תקין');
    // דיווח ריצה שנכשל (קלט פגום, תקלה) – המנעול של הרובוט משתחרר בכל זאת
    try { return await reportRun(w, b, x, o); } catch (er) { await CX.lockFree(w.bizId, 'bot:' + x.dev.id).catch(() => {}); throw er; }
  },
  promoQ: (w, b, x) => promoQ(w, b, x),
  promoMark: (w, b, x) => promoMark(w, b, x),
  promoRaw: (w, b, x) => promoRaw(w, b, x), // 28.12.2026: מבנה המבצעים המורכבים (לאבחון)
  promoIn: (w, b, x) => promoIn(w, b, x), // שלב 3: ייבוא מבצעים מכספית
  // לקוחות הקפה (24.11): תמונת יתרות – אימות ושמירה ב-hk-import.js. קצב בטרנזקציה, לפני כל כתיבה
  async hkSnap(w, b, x) {
    O.onlyKeys(b, ['run', 'day', 'rows']);
    if (b.run !== undefined && (typeof b.run !== 'string' || !SRUN_RE.test(b.run))) throw bad('bad-run', 'מזהה לא תקין');
    const ref = priv(w.bizId, 'cxbot'), day = ilDay(x.now);
    const okRate = await ref.firestore.runTransaction(async (tx) => {
      const s = await tx.get(ref), hk = (s.exists && s.get('hk')) || {};
      const n = hk.d === day ? +hk.n || 0 : 0;
      if (n >= HK_DAY) return false;
      tx.set(ref, { hk: { d: day, n: n + 1 } }, { merge: true });
      return true;
    });
    if (!okRate) throw new HttpsError('resource-exhausted', 'יותר מדי תמונות לקוחות הקפה היום', { reason: 'rate' });
    return HK.snap(w, { day: b.day, rows: b.rows }, x.now);
  },
};
// ---------- 0.1.31: העברת מבצעים חדשים (cx:'q') לכספית – בלחיצה של בעל העסק בחלון התוסף ----------
// "חדש" (החלטת בעל העסק, תיקון בודק 1): רק מבצע שנוצר אחרי שההעברה הופעלה – crAt (נקבע רק ביצירה: pos-sale.js promoIn set חדש / dup,
//   pricing.js piPromo חדש; עריכה שומרת אותו ולא מוסיפה) ≥ promoCut (cxcfg/main, נקבע פעם אחת – בטרנזקציה – בקריאה הראשונה ל-promoQ).
//   מבצע בלי crAt (כל מבצע שנוצר לפני השינוי) או שנוצר לפני promoCut = ישן: לעולם לא מועבר אוטומטית, גם אם נערך / הודלק אחר כך וקיבל cx:'q' –
//   רק man עם why:'old' ("מבצע ישן – להוסיף בכספית ידנית אם צריך").
// promoQ { max, ids? } → { list, cl, man, ed, off, busy, tot, more? }. ids – רק המבצעים שבעל העסק אישר בחלון (כל השאר לא נבדקים).
//   list – מוכנים להעברה (עד max). מבצע שכבר הועבר ונערך אחר כך – cx:'q' → 'ed' ("שונה אחרי ההעברה", נספר ב-ed; לא נוגעים בכספית).
//   סוגים: fixed → קנה 1 ב-מחיר (ש"ח), nForX → קנה cnt ב-מחיר (ש"ח), pct → קנה 1 ב-אחוז (אחוז הנחה). כל השאר → man (טיפול ידני, why).
//   מוצר – רק לפי קוד פריט בכספית: p.cx מקושר (cxItem בלי nw / old), או הברקוד בקטלוג האחרון (cxcfg/seenBc).
//   רישום p ישן מ-PQ_STALE (קריסה / שחרור שנכשל): לא נספר ב-max, man why:'stale', ואם הוא מהמחשב הזה – גם cl (עד PQ_CL): התוסף רק מחפש את השם
//   בכספית – נמצא אחד → d (rc), לא → m (rc). רישום m → man why:'check'. מנהל משחרר p ישן / m מהאפליקציה (cxBotTok op:'promoRel' → x).
//   רישום p צעיר מ-PQ_STALE – ריצה אחרת באמצע: busy, לא נוגעים.
// promoMark { id, st, run, nm?, rc?, xid? (שלב 3 – רק עם d) } – cxPromo/{id} { st:'p'|'d'|'x'|'m', nm, at, run, dev, pu, done?, rel? } (אוסף חדש, שרת בלבד; לא מוחק ולא משנה רשומות קיימות).
//   run חובה. p = לפני "שמור מבצע": רק אם אין רישום או שוחרר, המבצע cx:'q', חדש (crAt ≥ promoCut) ומתאים לסוג 1; אחרת לא שומרים.
//   d = נשמר ואומת (N+1 ונמצא בשם) → promo.cx = 'ok' (נערך מאז p → 'ed'). x = שחרור – רק כשבטוח שלא נלחץ "שמור מבצע".
//   d / x – רק אותה ריצה ואותו מחשב כמו p (promo-not-owner). חריג: rc:true (בדיקת קריסה) – אותו מחשב, ו-p ישן מ-PQ_STALE; רק d או m.
// 0.1.32: PQ_MAX 10 → PQ_READ (בלי מגבלת מספר – "כולם"; מה שלא נכנס בתקציב הזמן של התוסף נשאר לריצה הבאה)
const PQ_T = ['fixed', 'nForX', 'pct'], PQ_ITEMS = 30, PQ_READ = 300, PQ_MAX = PQ_READ, PQ_CL = 3, PQ_STALE = 30 * 60e3, PQ_FLIP = 20;
const PQ_RE = /^[A-Za-z0-9_-]{1,80}$/;
const PQ_R = { old: 'מבצע ישן – להוסיף בכספית ידנית אם צריך', stale: 'ההעברה נעצרה באמצע – לבדוק ברשימת המבצעים בכספית, ואז לשחרר באפליקציה (כרטיס "רובוט")', check: 'לא נמצא בכספית אחרי העברה שנעצרה – לבדוק בכספית ידנית, ואז לשחרר באפליקציה (כרטיס "רובוט")' };
const dmy = (d) => { const [y, m, dd] = d.split('-'); return dd + '/' + m + '/' + y; };
const addYear = (d) => { const [y, m, dd] = d.split('-').map(Number); const x = new Date(Date.UTC(y + 1, m - 1, dd)); if (x.getUTCMonth() !== m - 1) x.setUTCDate(0); return x.toISOString().slice(0, 10); }; // 29.2 → 28.2
const pqNew = (p, cut) => Number.isInteger(cut) && cut > 0 && Number.isInteger(p.crAt) && p.crAt >= cut; // נוצר אחרי שההעברה הופעלה
const pqStale = (md, now) => md && md.st === 'p' && now - (md.at || 0) >= PQ_STALE;
// promoCut: נקבע פעם אחת (הקריאה הראשונה – בלחיצה או בריצה האוטומטית הראשונה, 0.1.32), בטרנזקציה – שתי קריאות במקביל לא דורסות זו את זו.
// לא משתנה אחר כך. → { cut, auto } (auto – מצב ההעברה האוטומטית, נקרא באותה טרנזקציה)
async function pqCut(db, now, aid) {
  const ref = db.doc(CX.CFG);
  return db.runTransaction(async (tx) => {
    const c = await tx.get(ref), v = c.exists ? c.get('promoCut') : null, auto = pqAuto(c.exists ? c.data() : null, aid);
    if (Number.isInteger(v) && v > 0) return { cut: v, auto };
    tx.set(ref, { promoCut: now }, { merge: true });
    return { cut: now, auto };
  });
}
// 0.1.32: מצב ההעברה האוטומטית מ-cxcfg/main. on = המתג פועל (ברירת מחדל – פועל, החלטת בעל העסק) ואין עצירה באזעקה
// off – עצירה באזעקה (עוצרת גם את הלחיצה, סבב בדיקה 1): הראשונה + more (אזעקות נוספות מאז, עד PQ_MORE) + n (כמה בסך הכול).
// clr – מזהי אזעקות שמנהל ניקה בהפעלה מחדש (התוסף מבטל עצירה מקומית רק לפי זה – בלי השוואת שעונים)
// aid (סבב בדיקה 2) – התוסף שואל על האזעקה שלו: clr = [aid] אם מנהל ניקה אותה, אחרת []. בלי aid – המזהים האחרונים שנוקו (עד PQ_CLR_SHOW)
function pqAuto(cfg, aid) {
  const c = cfg || {}, off = c.promoAutoOff && typeof c.promoAutoOff === 'object' ? c.promoAutoOff : null, en = c.promoAuto !== false;
  const one = (a) => ({ at: (a && a.at) || 0, c: str(a && a.c, 30), run: str(a && a.run, 40), id: str(a && a.id, 40) });
  return { on: en && !off, en, off: off ? Object.assign(one(off), { more: (Array.isArray(off.more) ? off.more : []).slice(0, PQ_MORE).map(one), n: Number.isInteger(off.n) ? off.n : 1 + (Array.isArray(off.more) ? off.more.length : 0) }) : null,
    onAt: (c.promoAutoOn && c.promoAutoOn.at) || null, clr: (() => { const l = (Array.isArray(c.promoAutoClr) ? c.promoAutoClr : []).filter((q) => typeof q === 'string'); return aid ? (l.includes(aid) ? [aid] : []) : l.slice(-PQ_CLR_SHOW); })() };
}
const PQ_MORE = 20, PQ_IDS = 300, PQ_CLR = 1000, PQ_CLR_SHOW = 50;
// כל המזהים של העצירה: ids (סבב בדיקה 2); עצירה ישנה בלי ids – הראשונה + more
const pqOffIds = (off) => (Array.isArray(off.ids) ? off.ids : [off.id || off.run].concat((Array.isArray(off.more) ? off.more : []).map((a) => a.id || a.run))).filter((q) => typeof q === 'string' && q);
// אזעקה → עצירה (פעם אחת: עצירה קיימת לא נדרסת – נשמרת הסיבה הראשונה)
// סבב בדיקה 1: אזעקה בזמן עצירה קיימת לא נבלעת – נוספת ל-more (עד PQ_MORE; n סופר הכול). אותה אזעקה שוב (שליחה חוזרת, aid קיים / שכבר נוקה) – לא נרשמת שוב.
// → { isNew }
// סבב בדיקה 2: ids – כל מזהי האזעקות של העצירה הנוכחית (עד PQ_IDS; more – רק פרטים, עד PQ_MORE), al – מזהים שההתראה עליהם נשלחה.
// ids מלא → האזעקה רק נספרת (n) ולא מאושרת (בלי aid בתשובה): התוסף ימשיך לשלוח, ואחרי הפעלה מחדש היא תפתח עצירה חדשה – אף פעם לא עצירה מקומית
// שהפעלה מחדש לא מנקה. → { rec (רשומה / קיימת), isNew, alerted, cleared, full }
async function pqAutoStop(db, now, c, run, aid) {
  const ref = db.doc(CX.CFG), rec = { at: now, c: str(c, 30), run: str(run, 40), id: str(aid, 40) };
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref), off = s.exists ? s.get('promoAutoOff') : null, clr = s.exists && Array.isArray(s.get('promoAutoClr')) ? s.get('promoAutoClr') : [];
    if (off && pqOffIds(off).includes(rec.id)) return { rec: true, isNew: false, alerted: Array.isArray(off.al) && off.al.includes(rec.id) };
    if (clr.includes(rec.id)) return { rec: true, isNew: false, alerted: true, cleared: true }; // מנהל כבר ניקה אותה (ראה אותה בכרטיס)
    if (!off) { tx.set(ref, { promoAutoOff: Object.assign({}, rec, { more: [], n: 1, ids: [rec.id], al: [] }) }, { merge: true }); return { rec: true, isNew: true, alerted: false }; }
    const ids = pqOffIds(off), n = (Number.isInteger(off.n) ? off.n : 1) + 1;
    if (ids.length >= PQ_IDS) { tx.set(ref, { promoAutoOff: Object.assign({}, off, { n }) }, { merge: true }); return { rec: false, full: true }; }
    const more = (Array.isArray(off.more) ? off.more : []).concat([rec]).slice(-PQ_MORE);
    tx.set(ref, { promoAutoOff: Object.assign({}, off, { more, n, ids: ids.concat([rec.id]), al: Array.isArray(off.al) ? off.al : [] }) }, { merge: true });
    return { rec: true, isNew: true, alerted: false };
  });
}
// אחרי התראה מוצלחת: aid → promoAutoOff.al (רק אם העצירה עדיין כוללת אותו)
async function pqAlerted(db, aid) {
  const ref = db.doc(CX.CFG);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref), off = s.exists ? s.get('promoAutoOff') : null;
    if (!off || !pqOffIds(off).includes(aid)) return;
    const al = Array.isArray(off.al) ? off.al : [];
    if (!al.includes(aid)) tx.set(ref, { promoAutoOff: Object.assign({}, off, { al: al.concat([aid]).slice(-PQ_IDS) }) }, { merge: true });
  });
}
// מבצע (נתוני promo) → { x } (מוכן למילוי בכספית) | { why } (טיפול ידני) | { off } (כבוי / הסתיים – לא עכשיו). codes: [קוד כספית לכל pid, '' = לא ידוע]
function pqPlan(id, p, today, codes) {
  const nm = typeof p.n === 'string' ? p.n.replace(/\s+/g, ' ').trim() : '';
  if (p.src === 'cx') return { why: 'cx' }; // שלב 3: מבצע שיובא מכספית – לעולם לא חוזר לכספית
  if (!PQ_T.includes(p.type)) return { why: 'type' };
  if (p.on !== true) return { off: 'off' };
  for (const k of ['from', 'to']) if (p[k] != null && p[k] !== '' && !(typeof p[k] === 'string' && CX.DATE_RE.test(p[k]))) return { why: 'dates' };
  if (p.to && p.to < today) return { off: 'ended' };
  if (!nm || nm.length > 80) return { why: 'name' };
  if (Array.isArray(p.cats) && p.cats.length) return { why: 'cats' };
  if (p.clubOnly === true || (p.custGrp != null && p.custGrp !== '')) return { why: 'club' };
  if (p.maxPerCust != null && p.maxPerCust !== 0) return { why: 'limit' };
  const pids = Array.isArray(p.pids) ? p.pids : [];
  if (!pids.length) return { why: 'no-items' };
  if (pids.length > PQ_ITEMS) return { why: 'many-items' };
  let buy = 1, val, dt = 'ש"ח';
  if (p.type === 'pct') { if (!(typeof p.pct === 'number' && p.pct > 0 && p.pct < 100)) return { why: 'value' }; val = Math.round(p.pct * 100) / 100; dt = 'אחוז הנחה'; }
  else {
    if (!(Number.isInteger(p.price) && p.price > 0 && p.price <= 10000000)) return { why: 'value' };
    val = p.price / 100;
    if (p.type === 'nForX') { buy = Number.isInteger(p.cnt) ? p.cnt : Number.isInteger(p.n) ? p.n : 0; if (!(buy >= 2 && buy <= 100)) return { why: 'value' }; }
  }
  if (!Array.isArray(codes) || codes.length !== pids.length || codes.some((c) => typeof c !== 'string' || !/^\d{1,20}$/.test(c))) return { why: 'no-code', miss: Array.isArray(codes) ? codes.filter((c) => !c).length : pids.length };
  const from = p.from && p.from > today ? p.from : today, to = p.to || addYear(today);
  if (to < from) return { why: 'dates' };
  return { x: { id, n: nm, k: p.type, buy, val, dt, from: dmy(from), to: dmy(to), items: [...new Set(codes)] } };
}
// קוד הפריט בכספית לכל מוצר: p.cx מקושר (cxItem קיים, לא nw / old), אחרת לפי הברקוד בקטלוג האחרון (seenBc). '' = לא ידוע
async function pqCodes(db, pids) {
  const ps = pids.length ? await db.getAll(...pids.map((x) => db.doc('prod/' + x))) : [];
  const cx = [...new Set(ps.filter((s) => s.exists && typeof s.get('cx') === 'string' && /^\d{1,20}$/.test(s.get('cx'))).map((s) => s.get('cx')))];
  const xs = cx.length ? await db.getAll(...cx.map((c) => db.doc('cxItem/' + c))) : [];
  const live = new Set(xs.filter((s) => s.exists && !s.get('nw') && !s.get('old')).map((s) => s.id));
  let BC = null;
  const out = [];
  for (const s of ps) {
    if (!s.exists) { out.push(''); continue; }
    const p = s.data() || {};
    if (typeof p.cx === 'string' && live.has(p.cx)) { out.push(p.cx); continue; }
    if (!BC) BC = CX.bcMapOf(await db.doc(CX.SEEN_BC).get());
    const h = CX.bcHit(BC, p);
    out.push(h && /^\d{1,20}$/.test(h.cx) ? h.cx : '');
  }
  return out;
}
// הועבר (d) ונערך אחר כך (cx חזר ל-'q') → 'ed', בטרנזקציה ורק אם עדיין כך
async function pqFlip(db, id, now) {
  const mref = db.doc('cxPromo/' + id), pref = db.doc('promo/' + id);
  await db.runTransaction(async (tx) => {
    const [m, p] = await tx.getAll(mref, pref);
    if (m.exists && m.get('st') === 'd' && p.exists && p.get('cx') === 'q') tx.update(pref, { cx: 'ed', cxAt: now });
  });
}
const pqIds = (v) => v === undefined ? null : Array.isArray(v) && v.length && v.length <= PQ_MAX + PQ_CL && v.every((q) => typeof q === 'string' && PQ_RE.test(q)) ? new Set(v) : false;
async function promoQ(w, b, x) {
  O.onlyKeys(b, ['max', 'ids', 'auto', 'aid']);
  if (b.aid !== undefined && (typeof b.aid !== 'string' || !SRUN_RE.test(b.aid))) throw bad('bad-ids', 'מזהה אזעקה לא תקין'); // סבב בדיקה 2: התוסף שואל אם האזעקה שלו נוקתה
  if (!Number.isInteger(b.max) || b.max < 0 || b.max > PQ_MAX) throw bad('bad-max', 'מגבלה לא תקינה');
  const ids = pqIds(b.ids);
  if (ids === false || (b.auto !== undefined && (b.auto !== true || ids))) throw bad('bad-ids', 'רשימת מבצעים לא תקינה'); // auto – בלי ids (כל התור)
  const db = T.tdb(), today = ilDay(x.now), { cut, auto } = await pqCut(db, x.now, b.aid); // 0.1.32: גם הריצה האוטומטית הראשונה קובעת את promoCut
  // 0.1.32: ריצה אוטומטית כשההעברה האוטומטית כבויה → כלום (התוסף לא פותח את כספית). סבב בדיקה 1: עצירה באזעקה → כלום גם בלחיצה (halted)
  if (auto.off || (b.auto && !auto.on)) return { list: [], cl: [], man: [], ed: 0, off: 0, busy: 0, tot: 0, auto: false, pauto: auto, halted: !!auto.off };
  // כל cx:'q' (עד PQ_READ), ובנוסף החדשים ביותר שנוצרו אחרי promoCut – כדי שמבצעים ישנים רבים לא ידחקו מבצע חדש מחוץ לקריאה
  const [g1, g2] = await Promise.all([db.collection('promo').where('cx', '==', 'q').limit(PQ_READ).get(), db.collection('promo').where('crAt', '>=', cut).orderBy('crAt', 'desc').limit(PQ_READ).get()]);
  const seen = new Set(), docs = [];
  // שלב 3: מבצע שיובא מכספית (src:'cx') לא נכנס לתור בכלל – גם אם מישהו סימן אותו cx:'q'
  for (const s of g1.docs.concat(g2.docs)) if (!seen.has(s.id) && s.get('cx') === 'q' && s.get('src') !== 'cx' && (!ids || ids.has(s.id))) { seen.add(s.id); docs.push(s); }
  docs.sort((a, c) => (a.get('at') || 0) - (c.get('at') || 0) || a.id.localeCompare(c.id)); // הישן קודם
  const ms = docs.length ? await db.getAll(...docs.map((s) => db.doc('cxPromo/' + s.id))) : [];
  const out = { list: [], cl: [], man: [], ed: 0, off: 0, busy: 0, tot: docs.length, auto: auto.on, pauto: auto };
  const flip = [];
  for (let i = 0; i < docs.length; i++) {
    const s = docs[i], m = ms[i].exists ? ms[i].data() || {} : null, p = s.data() || {};
    const nm = str(typeof p.n === 'string' ? p.n : '', 80);
    if (m && m.st === 'd') { out.ed++; if (flip.length < PQ_FLIP) flip.push(s.id); continue; }
    if (m && m.st === 'p') {
      if (!pqStale(m, x.now)) { out.busy++; continue; } // ריצה אחרת באמצע – לא נוגעים
      out.man.push({ id: s.id, n: str(m.nm || nm, 80), why: 'stale', r: PQ_R.stale }); // לא נספר ב-max
      if (m.dev === x.dev.id && out.cl.length < PQ_CL) out.cl.push({ id: s.id, n: str(m.nm || nm, 80), cl: true }); // רק בדיקה בשם, בלי ליצור
      continue;
    }
    if (m && m.st === 'm') { out.man.push({ id: s.id, n: str(m.nm || nm, 80), why: 'check', r: PQ_R.check }); continue; }
    const pids = Array.isArray(p.pids) ? p.pids.filter((q) => typeof q === 'string' && PQ_RE.test(q)) : [];
    const pre0 = pqPlan(s.id, p, today, pids.map(() => '0'));
    if (pre0.off) { out.off++; continue; }
    if (!pqNew(p, cut)) { out.man.push({ id: s.id, n: nm, why: 'old', r: PQ_R.old }); continue; } // ישן – לעולם לא מועבר אוטומטית
    if (pre0.why) { out.man.push({ id: s.id, n: nm, why: pre0.why }); continue; }
    if (out.list.length >= b.max) { out.more = (out.more || 0) + 1; continue; } // מעבר למגבלה – בלי לקרוא מוצרים (נספר בלבד)
    const r = pqPlan(s.id, p, today, await pqCodes(db, pids));
    if (r.x) out.list.push(r.x); else out.man.push(Object.assign({ id: s.id, n: nm, why: r.why || 'other' }, r.miss ? { miss: r.miss } : {}));
  }
  for (const id of flip) await pqFlip(db, id, x.now).catch((er) => logger.warn('promoQ: flip failed', { name: er && er.name }));
  const pri = { stale: 0, check: 1 };
  out.man = out.man.sort((a, c) => (pri[a.why] ?? 2) - (pri[c.why] ?? 2)).slice(0, 50); // תקועים קודם (sort יציב)
  return out;
}
async function promoMark(w, b, x) {
  O.onlyKeys(b, ['id', 'st', 'nm', 'run', 'rc', 'auto', 'xid']);
  if (typeof b.id !== 'string' || !PQ_RE.test(b.id) || !['p', 'd', 'x', 'm'].includes(b.st)) throw bad('bad-mark', 'סימון לא תקין');
  // שלב 3 (תוסף 0.1.58): xid – מזהה המבצע בכספית (השורה שנמצאה בשם אחרי השמירה), רק עם d; לא חובה. נשמר ב-cxPromo/{id}.xid – הקישור של promoIn (piLink)
  if (b.xid !== undefined && (b.st !== 'd' || typeof b.xid !== 'string' || !XM.XID_RE.test(b.xid))) throw bad('bad-mark', 'סימון לא תקין');
  if (b.auto !== undefined && (b.auto !== true || b.st !== 'p')) throw bad('bad-mark', 'סימון לא תקין');
  if (typeof b.run !== 'string' || !SRUN_RE.test(b.run) || (b.rc !== undefined && b.rc !== true)) throw bad('bad-mark', 'סימון לא תקין');
  if (b.rc && !['d', 'm'].includes(b.st)) throw bad('bad-mark', 'סימון לא תקין');
  if (b.st === 'm' && !b.rc) throw bad('bad-mark', 'סימון לא תקין');
  const db = T.tdb(), mref = db.doc('cxPromo/' + b.id), pref = db.doc('promo/' + b.id), cref = db.doc(CX.CFG);
  return db.runTransaction(async (tx) => {
    const [m, p, c] = await tx.getAll(mref, pref, cref);
    const md = m.exists ? m.data() || {} : null;
    if (!p.exists) throw new HttpsError('not-found', 'המבצע לא נמצא', { reason: 'no-promo' });
    if (b.st === 'p') {
      if (p.get('src') === 'cx') throw pre('promo-ro', 'מבצע שיובא מכספית – לא מועבר בחזרה לכספית'); // שלב 3
      if (md && md.st !== 'x') throw pre('promo-claimed', 'המבצע כבר בתהליך העברה או הועבר');
      if (p.get('cx') !== 'q') throw pre('promo-not-q', 'המבצע לא ממתין לכספית');
      const pd = p.data() || {};
      if (!pqNew(pd, c.exists ? c.get('promoCut') : null)) throw pre('promo-old', 'מבצע ישן – לא מועבר אוטומטית');
      const pa = pqAuto(c.exists ? c.data() : null); // 0.1.32: בטרנזקציה – גם מול אזעקה שנרשמה הרגע
      if (pa.off) throw pre('promo-halted', 'העברת המבצעים עצורה אחרי אזעקה – מנהל צריך להפעיל מחדש באפליקציה'); // סבב בדיקה 1: גם בלחיצה (ובתוסף ישן)
      if (b.auto && !pa.on) throw pre('promo-auto-off', 'ההעברה האוטומטית כבויה');
      const pl = pqPlan(b.id, pd, ilDay(x.now), (Array.isArray(pd.pids) ? pd.pids : []).map(() => '0'));
      if (!pl.x) throw pre('promo-not-ready', 'המבצע לא מתאים להעברה אוטומטית');
      tx.set(mref, { st: 'p', nm: str(b.nm, 80), at: x.now, run: b.run, dev: x.dev.id, pu: p.get('upd') || 0 });
      return { st: 'p' };
    }
    if (b.st === 'd' && md && md.st === 'd') { if (b.xid && !md.xid) tx.update(mref, { xid: b.xid }); return { st: 'd', dup: true }; } // שלב 3: d חוזר – משלים xid חסר (לא מחליף)
    if (!md || md.st !== 'p') throw pre('promo-not-claimed', b.st === 'x' ? 'אין מה לשחרר' : 'המבצע לא סומן לפני השמירה');
    const own = b.rc ? md.dev === x.dev.id && pqStale(md, x.now) : md.run === b.run && md.dev === x.dev.id;
    if (!own) throw pre('promo-not-owner', 'הרישום שייך לריצה או למחשב אחר');
    if (b.st === 'd') {
      tx.update(mref, Object.assign({ st: 'd', done: x.now, drun: b.run }, b.rc ? { rc: true } : {}, b.xid ? { xid: b.xid } : {}));
      if (p.get('cx') === 'q') tx.update(pref, (p.get('upd') || 0) === (md.pu || 0) ? { cx: 'ok', cxAt: x.now } : { cx: 'ed', cxAt: x.now }); // נערך מאז p → "שונה אחרי ההעברה"
      return { st: 'd' };
    }
    if (b.st === 'm') { tx.update(mref, { st: 'm', chk: x.now, crun: b.run }); return { st: 'm' }; }
    tx.update(mref, { st: 'x', rel: x.now });
    return { st: 'x' };
  });
}
// מנהל מהאפליקציה (cxBotTok op:'promoRel'): שחרור רישום תקוע – p ישן מ-PQ_STALE או m – אחרי שבדק בכספית. אחרי השחרור המבצע יכול לעבור שוב
//   (לפני יצירה התוסף מחפש את השם בכספית – אם כבר קיים, לא נוצר שני). → x, relBy
async function promoRel(w, id, now) {
  if (typeof id !== 'string' || !PQ_RE.test(id)) throw bad('bad-id', 'מזהה לא תקין');
  const db = T.tdb(), mref = db.doc('cxPromo/' + id);
  return db.runTransaction(async (tx) => {
    const m = await tx.get(mref), md = m.exists ? m.data() || {} : null;
    if (!md || !(md.st === 'm' || pqStale(md, now))) throw pre('promo-not-stuck', 'המבצע לא תקוע (אולי ההעברה עדיין רצה). נסו שוב בעוד חצי שעה.');
    tx.update(mref, { st: 'x', rel: now, relBy: w.uid });
    return { ok: true };
  });
}
// תקועים לכרטיס "רובוט" באפליקציה (מנהל): p ישן מ-PQ_STALE ו-m
async function promoStuck(db, now) {
  const g = await db.collection('cxPromo').where('st', 'in', ['p', 'm']).limit(50).get();
  return g.docs.map((s) => ({ id: s.id, nm: str(s.get('nm'), 80), st: s.get('st'), at: s.get('at') || 0 })).filter((r) => r.st === 'm' || pqStale(r, now)).slice(0, 20);
}
// ---------- שלב 3 (17.12.2026): ייבוא מבצעים מכספית – cxBot op:'promoIn' (חוזה: docs/caspit-handoff.md "שלב 3 – ייבוא מבצעים") ----------
// { run, items:[עד PI_MAX מבצעים – lib/cx-promo-map.js clean], snap?:{ ids:[כל מזהי המבצעים ברשימה], tot, full } } → { dry, n:{…} } (מספרים בלבד).
//   ריצה יבשה (cxcfg/main.promoInDry – ברירת מחדל: פועלת, כל ערך חוץ מ-false): השרת רק סופר ולא כותב כלום (לא promo, לא cxPromoX, לא cxPromo).
//   לכל מבצע – טרנזקציה אחת: cxPromoX/{xid} (אוסף שרת חדש) { imp?, app?, lnk?, h, seen, on, nf?, nfRun?, gone?, chg? } + promo/cx_<xid> (מזהה קבוע – בלי כפילות).
//   קישור למבצע שנוצר באפליקציה (cxPromo – העברה לכספית): cxPromoX.app, או cxPromo עם xid זהה, או – פעם אחת, כשאין עדיין cxPromoX –
//     cxPromo במצב d עם שם זהה בדיוק, רק כשההתאמה יחידה ו-cxPromo הזה לא מקושר כבר. אז לא יוצרים cx_<xid> ולא נוגעים במבצע של האפליקציה;
//     טביעה שהשתנתה → רק cxPromoX.chg ("שונה בכספית"). כמה התאמות בשם → amb: לא מקשרים ולא מייבאים (בדיקה ידנית), נבדק שוב בכל ריצה.
//   דריסה: רק רשומה עם src:'cx'. promo/cx_<xid> קיים בלי src:'cx' → conf, בלי כתיבה. רשומה מיובאת – בלי crAt ובלי cx:'q' (לא חוזרת לכספית).
//   לא פעיל / הסתיים ולא יובא קודם → off (לא מייבאים). יובא קודם → מתעדכן (on:false).
//   snap.full (ids.length === tot): מבצע שיובא / קושר ולא הופיע – nf+1 (פעם אחת לכל run); בשתי ריצות מלאות רצופות → gone + on:false (רק cx_<xid>;
//     מבצע של האפליקציה – רק cxPromoX.gone). אף פעם לא מוחקים. הופיע שוב → nf / gone מתאפסים (on חוזר לערך האחרון שחושב). snap לא מלא → כלום.
const PI_MAX = 25, PI_IDS = 3000, PI_PAGE = 1000, PI_SCAN = 20000;
const PI_N = ['new', 'upd', 'same', 'link', 'chg', 'ro', 'miss', 'off', 'amb', 'conf', 'gone', 'back', 'nf'];
const piZero = () => Object.fromEntries(PI_N.map((k) => [k, 0]));
// התאמת מוצרים לכל המבצעים במנה (קריאות בלבד): קוד פריט בכספית → prod.cx + cxItem חי (לא nw / old); אחרת ברקוד → prod.barcode / bcx.
//   שני מוצרים לאותו קוד / ברקוד → לא מותאם. → Map xid → { pids, miss:[קוד (או ברקוד) שלא הותאם] }
async function piMatch(db, list) {
  const codes = [...new Set(list.flatMap((c) => c.it.map((e) => e.c).filter(Boolean)))];
  const bcs = [...new Set(list.flatMap((c) => c.it.map((e) => e.b).filter(Boolean)))];
  const ch = (a) => { const o = []; for (let i = 0; i < a.length; i += 30) o.push(a.slice(i, i + 30)); return o; };
  const byCode = new Map(), byBc = new Map();
  const pr = new Map(), px = (s) => { const v = Math.round((+s.get('price') || 0) * 100); if (v > 0) pr.set(s.id, v); }; // מחיר רגיל באגורות – לבדיקת סבירות (cx-promo-map 'low')
  const add = (m, k, id) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(id); };
  for (const part of ch(codes)) for (const s of (await db.collection('prod').where('cx', 'in', part).get()).docs) { px(s); add(byCode, s.get('cx'), s.id); }
  const xs = codes.length ? await db.getAll(...codes.map((c) => db.doc('cxItem/' + c))) : [];
  const live = new Set(xs.filter((s) => s.exists && !s.get('nw') && !s.get('old')).map((s) => s.id));
  for (const part of ch(bcs)) {
    const [g1, g2] = await Promise.all([db.collection('prod').where('barcode', 'in', part).get(), db.collection('prod').where('bcx', 'array-contains-any', part).get()]);
    for (const s of g1.docs.concat(g2.docs)) px(s);
    for (const s of g1.docs) add(byBc, String(s.get('barcode')), s.id);
    for (const s of g2.docs) for (const b of (Array.isArray(s.get('bcx')) ? s.get('bcx') : [])) if (part.includes(b)) add(byBc, b, s.id);
  }
  const one = (m, k) => { const v = m.get(k); return v && v.size === 1 ? [...v][0] : ''; };
  const out = new Map();
  for (const c of list) {
    const pids = [], miss = [];
    for (const e of c.it) {
      const pid = (e.c && live.has(e.c) && one(byCode, e.c)) || (e.b && one(byBc, e.b)) || '';
      if (pid) pids.push(pid); else miss.push(e.c || e.b);
    }
    const P = pids.map((i) => pr.get(i)).filter(Boolean);
    out.set(c.xid, Object.assign({ pids, miss }, P.length ? { pr: Math.min(...P) } : {}));
  }
  return out;
}
// קישור למבצע שנוצר באפליקציה (רק כשאין עדיין cxPromoX): → { app, how:'xid'|'name' } | { amb:true } | null
async function piLink(tx, db, c) {
  const g = await tx.get(db.collection('cxPromo').where('xid', '==', c.xid).limit(2));
  if (g.size === 1) return { app: g.docs[0].id, how: 'xid' };
  if (g.size > 1) return { amb: true };
  if (!c.nm) return null;
  // סבב בדיקה 1: כל מצב, לא רק d – מבצע מהאפליקציה בשם הזה שההעברה שלו תקועה (p, גם צעיר) או ממתינה לבדיקה (m) כנראה כבר נוצר בכספית:
  //   ספק (amb) – לא מייבאים, ונבדק שוב בריצה הבאה (אחרת – כפילות קבועה). x (שוחרר, לא נוצר) – לא נחשב
  const n = await tx.get(db.collection('cxPromo').where('nm', '==', c.nm).limit(10));
  const live = n.docs.filter((s) => s.get('st') !== 'x');
  if (n.size >= 10 || live.some((s) => s.get('st') !== 'd')) return live.length || n.size >= 10 ? { amb: true } : null;
  const free = live.filter((s) => !s.get('xid'));
  if (!free.length) return null;
  if (free.length > 1 || live.length > free.length) return { amb: true }; // ספק – לא מקשרים, לא יוצרים
  const used = await tx.get(db.collection('cxPromoX').where('app', '==', free[0].id).limit(1));
  return used.size ? { amb: true } : { app: free[0].id, how: 'name' };
}
async function piOne(db, c, today, m, now, dry, uid) {
  const xref = db.doc('cxPromoX/' + c.xid), pref = db.doc('promo/cx_' + c.xid);
  const r = XM.build(c, today, m);
  return db.runTransaction(async (tx) => {
    const [xs, ps] = await tx.getAll(xref, pref);
    const X = xs.exists ? xs.data() || {} : null;
    const back = X && (X.gone || X.nf) ? { nf: 0, nfRun: FieldValue.delete(), gone: FieldValue.delete() } : {};
    let link = X && typeof X.app === 'string' && X.app ? { app: X.app } : null;
    if (!X && r.skip && !ps.exists) return { k: 'off' }; // סבב בדיקה 1: לא פעיל / הסתיים ולא יובא – בלי קישור (לא "תופס" את מבצע האפליקציה בשם הזה)
    if (!X) {
      link = await piLink(tx, db, c);
      if (link && link.amb) return { k: 'amb' };
    }
    if (link) { // מבצע של האפליקציה – לא נוגעים בו
      const k = !X ? 'link' : X.h !== r.h ? 'chg' : 'same';
      if (!dry) {
        tx.set(xref, Object.assign({ app: link.app, h: r.h, seen: now }, !X ? { lnk: link.how, lAt: now } : {}, k === 'chg' ? { chg: now } : {}, back), { merge: true });
        if (link.how === 'name') tx.update(db.doc('cxPromo/' + link.app), { xid: c.xid });
      }
      return { k };
    }
    if (ps.exists && ps.get('src') !== 'cx') return { k: 'conf' }; // לעולם לא דורסים רשומה שאינה מיובאת
    if (!ps.exists && !(X && X.imp) && r.skip) return { k: 'off' };
    const old = ps.exists ? ps.data() || {} : null;
    const k = !old ? 'new' : X && X.h === r.h && !old.gone ? 'same' : 'upd';
    if (!dry) {
      if (k !== 'same') tx.set(pref, Object.assign({}, r.doc, { at: (old && old.at) || now, xAt: now, upd: now, by: uid }));
      tx.set(xref, Object.assign({ imp: true, h: r.h, seen: now, on: r.on }, back), { merge: true });
    }
    return { k, ro: r.ro, miss: r.miss > 0, why: r.ro ? r.doc.why : [] };
  });
}
// snap מלא: מעבר על כל cxPromoX (בעמודים) – nf / gone / חזרה
async function piSnap(db, snap, run, now, dry, n) {
  const ids = new Set(snap.ids);
  for (let last = null, seen = 0; seen < PI_SCAN;) {
    let q = db.collection('cxPromoX').orderBy(FieldPath.documentId()).limit(PI_PAGE);
    if (last) q = q.startAfter(last);
    const g = await q.get();
    seen += g.size;
    for (const s of g.docs) {
      const d = s.data() || {}, here = ids.has(s.id);
      if (!d.imp && !d.app) continue;
      if (here ? !(d.nf || d.gone) : d.gone || d.nfRun === run) continue;
      const k = here ? 'back' : (d.nf || 0) + 1 >= 2 ? 'gone' : 'nf';
      n[k]++;
      if (dry) continue;
      const xref = s.ref, pref = db.doc('promo/cx_' + s.id);
      await db.runTransaction(async (tx) => {
        const [x2, p2] = await tx.getAll(xref, pref);
        const X = x2.exists ? x2.data() || {} : null;
        if (!X) return;
        const mine = X.imp && p2.exists && p2.get('src') === 'cx';
        if (k === 'back') {
          tx.update(xref, { nf: 0, nfRun: FieldValue.delete(), gone: FieldValue.delete() });
          if (X.gone && mine && p2.get('gone')) tx.update(pref, { gone: FieldValue.delete(), on: X.on === true, upd: now });
          return;
        }
        if (X.gone || X.nfRun === run) return;
        const nf = (X.nf || 0) + 1;
        if (nf < 2) { tx.update(xref, { nf, nfRun: run }); return; }
        tx.update(xref, { nf, nfRun: run, gone: now });
        if (mine) tx.update(pref, { gone: now, on: false, upd: now }); // מבצע של האפליקציה – רק הסימון ב-cxPromoX
      });
    }
    if (g.size < PI_PAGE) break;
    last = g.docs[g.size - 1].id;
    if (seen >= PI_SCAN) logger.warn('promoIn: snap scan cap', { n: seen, max: PI_SCAN }); // סבב בדיקה 1: תקרה – ביומן, מספרים בלבד
  }
}
async function promoIn(w, b, x) {
  O.onlyKeys(b, ['run', 'items', 'snap']);
  if (typeof b.run !== 'string' || !SRUN_RE.test(b.run)) throw bad('bad-run', 'מזהה לא תקין');
  if (!Array.isArray(b.items) || b.items.length > PI_MAX) throw bad('bad-items', 'מבצעים: עד ' + PI_MAX + ' במנה');
  const list = [];
  for (const it of b.items) { const r = XM.clean(it); if (r.err) throw bad('bad-items', 'מבצע לא תקין: ' + r.err); list.push(r.c); }
  if (new Set(list.map((c) => c.xid)).size !== list.length) throw bad('bad-items', 'מבצע כפול במנה');
  let snap = null;
  if (b.snap !== undefined) {
    const sp = b.snap;
    if (!sp || typeof sp !== 'object' || Array.isArray(sp) || Object.keys(sp).some((k) => !['ids', 'tot', 'full'].includes(k))) throw bad('bad-snap', 'רשימה לא תקינה');
    if (!Array.isArray(sp.ids) || typeof sp.full !== 'boolean' || !Number.isInteger(sp.tot) || sp.tot < 0) throw bad('bad-snap', 'רשימה לא תקינה');
    if (sp.ids.length > PI_IDS || sp.tot > PI_IDS) {
      // סבב בדיקה 1: מעל התקרה – הרשימה לא נחשבת (בלי gone), אבל המבצעים שבמנה נקלטים. ביומן – מספרים בלבד
      logger.warn('promoIn: snap over cap', { biz: w.bizId, n: sp.ids.length, tot: sp.tot, max: PI_IDS });
    } else {
      if (sp.ids.some((q) => typeof q !== 'string' || !XM.XID_RE.test(q)) || new Set(sp.ids).size !== sp.ids.length) throw bad('bad-snap', 'רשימה לא תקינה');
      if (list.some((c) => !sp.ids.includes(c.xid))) throw bad('bad-snap', 'מבצע שלא ברשימה');
      snap = sp;
    }
  }
  if (!list.length && b.snap === undefined) throw bad('bad-items', 'אין מה לייבא');
  const db = T.tdb(), today = ilDay(x.now), cfg = await db.doc(CX.CFG).get();
  const dry = !(cfg.exists && cfg.get('promoInDry') === false);
  const n = piZero(), mm = list.length ? await piMatch(db, list) : new Map();
  n.drop = list.reduce((t, c) => t + c.drop, 0); // ערכים פגומים בשורות פריט שנזרקו (ברקוד קצר / עם אותיות…)
  const why = {}; // למה מבצע לצפייה בלבד – מספרים בלבד, לכרטיס של הרובוט
  for (const c of list) {
    const r = await piOne(db, c, today, mm.get(c.xid), x.now, dry, w.uid);
    n[r.k]++;
    if (r.ro) { n.ro++; for (const q of r.why || []) why[q] = (why[q] || 0) + 1; }
    if (r.miss) n.miss++;
  }
  if (list.length) await db.runTransaction(async (tx) => { const s = await tx.get(db.doc(CX.CFG)), o = s.exists ? s.get('piWhy') : null, c = o && o.run === b.run ? Object.assign({}, o.c) : {}; for (const k of Object.keys(why)) c[k] = (c[k] || 0) + why[k]; tx.set(db.doc(CX.CFG), { piWhy: { run: b.run, at: x.now, c } }, { mergeFields: ['piWhy'] }); }).catch(() => {});
  const full = !!(snap && snap.full && snap.ids.length === snap.tot);
  if (full) await piSnap(db, snap, b.run, x.now, dry, n);
  return { dry, n, full, raw: 1 }; // raw: השרת מקבל promoRaw (תוסף 0.1.60+)
}
// 28.12.2026: מבנה המבצעים המורכבים כפי שהם בכספית (lib/pin.js rawOf – כללי המבצע וקודי פריט, בלי שמות ובלי לקוחות) → cxPromoRaw/{xid} (אוסף שרת, סגור לאפליקציה).
// נשמר גם בריצה יבשה: לא משפיע על שום מחיר. לפי זה בונים את החישוב של סוגי המבצעים האמיתיים
const PRAW_MAX = 8000;
async function promoRaw(w, b, x) {
  O.onlyKeys(b, ['run', 'raw']);
  if (typeof b.run !== 'string' || !SRUN_RE.test(b.run)) throw bad('bad-run', 'מזהה לא תקין');
  if (!Array.isArray(b.raw) || !b.raw.length || b.raw.length > PI_MAX) throw bad('bad-raw', 'מבנה לא תקין');
  for (const e of b.raw) {
    let ok = !!e && typeof e === 'object' && Object.keys(e).every((k) => k === 'xid' || k === 's') && typeof e.xid === 'string' && XM.XID_RE.test(e.xid) && typeof e.s === 'string' && e.s.length <= PRAW_MAX;
    if (ok) try { const v = JSON.parse(e.s); ok = !!v && typeof v === 'object' && !Array.isArray(v); } catch (er) { ok = false; }
    if (!ok) throw bad('bad-raw', 'מבנה לא תקין');
  }
  const db = T.tdb(), B = db.batch();
  for (const e of new Map(b.raw.map((q) => [q.xid, q])).values()) B.set(db.doc('cxPromoRaw/' + e.xid), { s: e.s, at: x.now, run: b.run });
  await B.commit();
  return { n: b.raw.length };
}
// מכירות היום (חלקי): רק היום, משעה 07:00 ולא בשבת וחג, חלק אחד. בלי cxRun, בלי מלאי, בלי sd – caspit.js cxPartial
async function uploadToday(w, b, x) {
  O.onlyKeys(b, ['run', 'kind', 'partial', 'day', 'hm', 'part', 'parts', 'lines']);
  if (b.partial !== true) throw bad('bad-field', 'שדה לא תקין: partial');
  if (b.run !== undefined && (typeof b.run !== 'string' || !SRUN_RE.test(b.run))) throw bad('bad-run', 'מזהה לא תקין');
  if (b.part !== 0 || b.parts !== 1) throw bad('bad-part', 'מכירות היום – בחלק אחד');
  const today = ilDay(x.now), wl = TK.wall(x.now), nowHm = String(wl.hh).padStart(2, '0') + ':' + String(wl.mm).padStart(2, '0');
  if (b.day !== today) throw bad('bad-day', 'מכירות חלקיות – רק של היום');
  const open = (t) => TK.wall(t).hh >= TODAY_FROM && !SC.quiet(t);
  if (!open(x.now) && !(open(x.now + TODAY_SKEW) && ilDay(x.now + TODAY_SKEW) === today)) throw pre('today-off', 'לא בשעות של עדכון מכירות היום (07:00–23:59, לא בשבת וחג)');
  if (typeof b.hm !== 'string' || !HM_RE.test(b.hm)) throw bad('bad-hm', 'שעה לא תקינה');
  const hm = b.hm > nowHm ? nowHm : b.hm; // שעון מחשב שמקדים – לא "עד השעה" שעוד לא הגיעה
  if (Array.isArray(b.lines) && b.lines.some((l) => !l || typeof l !== 'object' || l.d !== today)) throw bad('day-mismatch', 'שורת מכירה מיום אחר מהיום שנשלח');
  if (!Array.isArray(b.lines) || !b.lines.length || b.lines.length > 30000) throw bad('bad-lines', 'שורות: 1 עד 30000');
  // מגבלת קצב (לפני כל קריאה של cxItem / prod): העלאה חלקית אחת ל-20 דקות לעסק. השמירה בטרנזקציה – שתי העלאות במקביל לא עוברות יחד
  const ref = priv(w.bizId, 'cxbot');
  const okRate = await ref.firestore.runTransaction(async (tx) => {
    const s = await tx.get(ref), last = s.exists ? +s.get('tpr') || 0 : 0;
    if (last && x.now >= last && x.now - last < TODAY_GAP) return false;
    tx.set(ref, { tpr: x.now }, { merge: true });
    return true;
  });
  if (!okRate) throw new HttpsError('resource-exhausted', 'מכירות היום כבר עודכנו לפני פחות מ-20 דקות', { reason: 'rate' });
  const r = await CX.cxPartial(w, { day: today, hm, lines: b.lines, now: x.now });
  await priv(w.bizId, 'cxbot').set({ tp: { d: today, hm, at: x.now, n: r.n } }, { merge: true });
  return { n: r.n, bad: r.bad, partial: true };
}
// שעות העובדים (0.1.14): אימות קפדני, קצב, ושמירה – מסמך לכל סניף+חודש+עובד (מחליף את הקודם). → { n: עובדים, rows }
const ctl = /[\u0000-\u001f\u007f]/;
function hrsRow(r, m) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw bad('bad-row', 'שורת שעות לא תקינה');
  O.onlyKeys(r, ['d', 'i', 'o', 'b', 't', 'n'], 'שורת שעות');
  if (typeof r.d !== 'string' || !CX.DATE_RE.test(r.d) || r.d.slice(0, 7) !== m || addDays(r.d, 0) !== r.d) throw bad('bad-row', 'תאריך לא תקין בשורת שעות');
  if (typeof r.i !== 'string' || !HM_RE.test(r.i)) throw bad('bad-row', 'שעת כניסה לא תקינה');
  if (typeof r.o !== 'string' || (r.o !== '' && !HM_RE.test(r.o))) throw bad('bad-row', 'שעת יציאה לא תקינה');
  if (!Number.isInteger(r.b) || r.b < 0 || r.b > 1440) throw bad('bad-row', 'הפסקה לא תקינה');
  if (r.t !== undefined && (!Number.isInteger(r.t) || r.t < 0 || r.t > 2880)) throw bad('bad-row', 'סה"כ לא תקין');
  if (r.n !== undefined && (r.n !== 1 || r.o === '')) throw bad('bad-row', 'סימון חצות לא תקין');
  return Object.assign({ d: r.d, i: r.i, o: r.o, b: r.b }, r.t !== undefined ? { t: r.t } : {}, r.n === 1 ? { n: 1 } : {});
}
async function uploadHours(w, b, x, o) {
  O.onlyKeys(b, ['run', 'kind', 'br', 'm', 'emps', 'empty']);
  if (b.run !== undefined && (typeof b.run !== 'string' || !SRUN_RE.test(b.run))) throw bad('bad-run', 'מזהה לא תקין');
  if (typeof b.br !== 'string' || !b.br.trim() || b.br.length > 40 || ctl.test(b.br) || b.br.includes('/')) throw bad('bad-br', 'סניף לא תקין');
  const cur = ilDay(x.now).slice(0, 7), prev = addDays(cur + '-01', -1).slice(0, 7);
  if (typeof b.m !== 'string' || !MON_RE.test(b.m)) throw bad('bad-month', 'חודש לא תקין');
  if (b.m !== cur && b.m !== prev) throw bad('bad-month', 'שעות – רק החודש הנוכחי או הקודם');
  // 0.1.15 (hours2): empty – מזהי עובדים שהיצוא שלהם הצליח ואין בו אף שורה בחודש → המסמך שלהם בסניף+חודש נמחק. emps יכול להיות ריק רק עם empty
  const empty = b.empty === undefined ? [] : b.empty;
  if (!Array.isArray(empty) || (b.empty !== undefined && !empty.length) || empty.length > HRS.emps) throw bad('bad-empty', `רשימת עובדים בלי שעות: 1 עד ${HRS.emps}`);
  if (!Array.isArray(b.emps) || (!b.emps.length && !empty.length) || b.emps.length + empty.length > HRS.emps) throw bad('bad-emps', `עובדים: 1 עד ${HRS.emps}`);
  const ids = new Set();
  let total = 0;
  const emps = b.emps.map((e) => {
    if (!e || typeof e !== 'object' || Array.isArray(e)) throw bad('bad-emp', 'עובד לא תקין');
    O.onlyKeys(e, ['id', 'nm', 'rows'], 'עובד');
    if (typeof e.id !== 'string' || !/^\d{1,12}$/.test(e.id) || ids.has(e.id)) throw bad('bad-emp', 'מזהה עובד לא תקין או כפול');
    ids.add(e.id);
    if (e.nm !== undefined && (typeof e.nm !== 'string' || e.nm.length > 60 || ctl.test(e.nm))) throw bad('bad-emp', 'שם עובד לא תקין');
    if (!Array.isArray(e.rows) || !e.rows.length || e.rows.length > HRS.rows) throw bad('bad-rows', `שורות לעובד: 1 עד ${HRS.rows}`);
    total += e.rows.length;
    if (total > HRS.all) throw bad('bad-rows', `יותר מ-${HRS.all} שורות שעות בהעלאה אחת`);
    const rows = e.rows.map((r) => hrsRow(r, b.m)).sort((p, q) => (p.d + p.i < q.d + q.i ? -1 : p.d + p.i > q.d + q.i ? 1 : 0));
    return { id: e.id, nm: (e.nm || '').trim(), rows };
  });
  // מחיקה רק בחודש הנוכחי לפי שעון ישראל (התוסף לא שולח empty לחודש הקודם – קובץ ריק שם לא מוכיח שהבחירה נקלטה)
  if (empty.length && b.m !== cur) throw bad('bad-empty-month', 'עובדים בלי שעות – רק בחודש הנוכחי');
  for (const id of empty) {
    if (typeof id !== 'string' || !/^\d{1,12}$/.test(id) || ids.has(id)) throw bad('bad-empty', 'מזהה עובד לא תקין או כפול ברשימת העובדים בלי שעות');
    ids.add(id);
  }
  const br = b.br.trim(), bk = sha('cxbr:' + br).slice(0, 8), key = bk + '_' + b.m, day = ilDay(x.now);
  // קצב (לפני כל כתיבה): בטרנזקציה – שתי העלאות במקביל לא עוברות יחד
  const ref = priv(w.bizId, 'cxbot');
  const okRate = await ref.firestore.runTransaction(async (tx) => {
    const s = await tx.get(ref), hr = (s.exists && s.get('hr')) || {};
    const same = hr.d === day, n = same ? +hr.n || 0 : 0, k = same && hr.k && typeof hr.k === 'object' ? hr.k : {};
    const last = +k[key] || 0;
    if (n >= HRS.day || (last && x.now >= last && x.now - last < HRS.gap)) return false;
    tx.set(ref, { hr: { d: day, n: n + 1, k: Object.assign({}, k, { [key]: x.now }) } }, { merge: true });
    return true;
  });
  if (!okRate) throw new HttpsError('resource-exhausted', 'שעות העובדים כבר עודכנו לפני פחות מדקה (או יותר מדי העלאות היום)', { reason: 'rate' });
  const db = T.tdb(), bt = db.batch();
  for (const e of emps) bt.set(db.doc(`cxHrs/${b.m}_${bk}_${e.id}`), { m: b.m, br, bk, e: e.id, nm: e.nm, rows: e.rows, n: e.rows.length, at: x.now, run: b.run || '' });
  for (const id of empty) bt.delete(db.doc(`cxHrs/${b.m}_${bk}_${id}`)); // רק אותו סניף+חודש+עובד; עובד שלא הופיע בהעלאה – לא נוגעים
  await bt.commit();
  await ref.set({ hrl: { at: x.now, m: b.m, bk, n: emps.length, rows: total } }, { merge: true }); // ההעלאה האחרונה (מספרים בלבד)
  // סבב 2: התראת איחור למנהל (shifts.js cxLate – עובד ממופה עם משמרת היום, פעם ביום). כישלון כאן לא מפיל את ההעלאה
  try { await require('./shifts')._core.cxLate(emps, b.m, Object.assign({}, o, { now: x.now })); } catch (e) { logger.warn('cxBot: late check failed', { biz: w.bizId, name: e && e.name, code: e && e.code }); }
  return Object.assign({ n: emps.length, rows: total }, empty.length ? { del: empty.length } : {});
}
async function reportRun(w, b, x, o) {
  {
    O.onlyKeys(b, ['run', 'kind', 'st', 'err', 'steps', 'info']);
    if (typeof b.run !== 'string' || !SRUN_RE.test(b.run)) throw bad('bad-run', 'מזהה ריצה לא תקין');
    const st = ['ok', 'fail', 'needs-login', 'wait', 'run'].includes(b.st) ? b.st : 'fail';
    const e = b.err && typeof b.err === 'object' ? { code: str(b.err.code, 40), msg: str(b.err.msg, 300), step: str(b.err.step, 20) } : null;
    const steps = (Array.isArray(b.steps) ? b.steps.slice(-60) : []).filter((s) => s && typeof s === 'object').map((s) => {
      const z = { s: str(s.s, 20), ok: s.ok === true, at: typeof s.at === 'number' ? s.at : 0 };
      if (typeof s.d === 'string' && CX.DATE_RE.test(s.d)) z.d = s.d;
      if (s.code) z.code = str(s.code, 40);
      if (s.msg) z.msg = str(s.msg, 300);
      return z;
    });
    const info = b.info && typeof b.info === 'object' && !Array.isArray(b.info) ? b.info : {};
    let lite = JSON.parse(JSON.stringify(info));
    // 15.12.2026: רק דיווח גדול מדי מקוצר. קודם התנאי (lite.days) התקיים כמעט בכל ריצה, וה-flags המלאים (fmt / brd) נמחקו גם בדיווח רגיל
    if (JSON.stringify(lite).length > 8000) {
      lite = { days: (Array.isArray(info.days) ? info.days : []).filter((d) => typeof d === 'string' && CX.DATE_RE.test(d)).slice(0, MAX_DAYS) };
      if (flOf(info, null)) lite.flags = Object.fromEntries(FL_KEYS.filter((k) => info.flags[k] && typeof info.flags[k].code === 'string').map((k) => [k, { code: str(info.flags[k].code, 40), msg: str(info.flags[k].msg, 300) }]));
      // פירוט פקד הסניף (br / back) נשמר גם בדיווח מקוצר, אם הוא קטן (brdOf מסנן אותו בקריאה)
      const f = info.flags && typeof info.flags === 'object' ? info.flags : {};
      for (const k of ['br', 'back']) if (f[k] && typeof f[k] === 'object' && typeof f[k].code === 'string' && JSON.stringify(f[k]).length <= 3000) (lite.flags = lite.flags || {})[k] = f[k];
    }
    const ref = runRef(b.run), rs = await ref.get();
    const rv = Object.assign({ st, err: e, steps, info: lite, end: x.now, ver: x.ver, dev: x.dev.id }, rs.exists ? {} : { at: x.now, d: ilDay(x.now), days: [] });
    await ref.set(rv, { mergeFields: Object.keys(rv) }); // כל שדה מוחלף במלואו (info בלי שאריות מדיווח קודם)
    // היום האחרון שנקלט (sd): ימים שהשרת ביקש ב-hello, ברצף מההתחלה, שהתוסף דיווח שהושלמו (info.sales[day]) – רק ימים שלמים
    const asked = rs.exists && Array.isArray(rs.get('days')) ? rs.get('days') : [];
    const done = info.sales && typeof info.sales === 'object' ? info.sales : {};
    let last = null;
    for (const d of asked) { if (Object.prototype.hasOwnProperty.call(done, d)) last = d; else break; }
    const sd = x.dev.sd || null;
    const up = { last: x.now, lr: { id: b.run, at: x.now, st, code: e ? e.code : '', msg: e ? e.msg : '', step: e ? e.step : '', manual: rs.exists ? !!rs.get('manual') : false } };
    if (st === 'ok') up.lok = x.now;
    // 26.11.2026: שלבי המוצרים הצליחו (גם אם מכירות של סניף נכשלו אחר כך) → "מוצרים סונכרנו לאחרונה"
    if (info.prod === true) up.pok = x.now;
    // החזרה לסניף שהיה מוצג בתחילת הריצה נכשלה – אזהרה בכרטיס (לא עוצר). ריצה שהגיעה לסוף בלי זה – מנקה
    const back = info.flags && typeof info.flags === 'object' ? info.flags.back : null;
    if (back && typeof back === 'object') up.bw = { at: x.now, msg: str(back.msg, 200), br: str(back.br, 40) };
    else if (st === 'ok') up.bw = null;
    if (last && (!sd || last > sd) && last < ilDay(x.now)) up.sd = last;
    await priv(w.bizId, 'cxbot').set(up, { merge: true });
    if (up.sd) await CX.partDrop(up.sd).catch((er) => logger.warn('cxBot: partDrop failed', { name: er && er.name })); // תמונות חלקיות של ימים שנקלטו במלואם
    if (st !== 'run' && st !== 'wait') await CX.lockFree(w.bizId, 'bot:' + x.dev.id).catch(() => {});
    if (e && e.code === 'needs-login') await alertBiz(w.bizId, ['needs-login'], x.now, o).catch((er) => logger.warn('cxBot: alert failed', { name: er && er.name }));
    return { sd: up.sd || sd };
  }
}

// ---------- נקודת הקצה ----------
const STATUS = { 'invalid-argument': 400, 'failed-precondition': 409, 'not-found': 404, 'resource-exhausted': 429, unauthenticated: 401, 'already-exists': 409, aborted: 409, 'permission-denied': 409 };
// opts (לבדיקות בתוך התהליך): { now, send }
async function handle(req, res, opts) {
  const o = opts || {};
  const h = req.headers || {};
  const send = (code, body) => { res.status(code).set('Cache-Control', 'no-store').json(body); };
  const no = (code, reason, msg) => send(code, { ok: false, reason, msg });
  const origin = typeof h.origin === 'string' ? h.origin : '';
  if (origin && origin !== EXT_ORIGIN) { logger.warn('cxBot: rejected', { reason: 'origin' }); return no(403, 'origin', 'מקור לא מורשה'); }
  if (origin) res.set('Access-Control-Allow-Origin', EXT_ORIGIN).set('Vary', 'Origin');
  if (req.method === 'OPTIONS') { res.set('Access-Control-Allow-Methods', 'POST').set('Access-Control-Allow-Headers', 'authorization,content-type').set('Access-Control-Max-Age', '3600'); return res.status(204).send(''); }
  if (req.method !== 'POST') return no(405, 'method', 'רק POST');
  const size = req.rawBody ? req.rawBody.length : Buffer.byteLength(JSON.stringify(req.body || ''));
  if (size > MAX_BODY) return no(413, 'too-big', 'הבקשה גדולה מדי');
  if (!/^application\/json\b/i.test(String(h['content-type'] || ''))) return no(415, 'bad-type', 'נדרש JSON');
  const now = o.now || Date.now(), day = ilDay(now);
  const m = /^Bearer\s+(\S{1,200})$/.exec(String(h.authorization || ''));
  const v = m ? await verify(m[1]) : null;
  // מגבלת ניסיונות כושלים – רק אחרי שהאימות נכשל (אסימון תקין לא נחסם לעולם בגלל המונה)
  if (!v) {
    const ip = clientIp(req);
    if (await ipBlocked(ip, day)) { logger.warn('cxBot: rejected', { reason: 'ip-limit' }); return no(429, 'rate', 'יותר מדי ניסיונות כושלים. נסו שוב מחר.'); }
    await ipFail(ip, day); logger.warn('cxBot: rejected', { reason: 'bad-token' }); return no(401, 'auth', 'החיבור לאפליקציה בוטל או לא תקין. יש לחבר מחדש עם קוד חדש מהאפליקציה.');
  }
  const biz = await T.loadBiz(v.bizId);
  if (!biz || biz.status !== 'active' || !biz.features.orders) { logger.warn('cxBot: rejected', { reason: 'biz-off', biz: v.bizId }); return no(403, 'biz-off', 'העסק לא פעיל או שתוספת ההזמנות כבויה'); }
  const b = req.body;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return no(400, 'bad-json', 'קלט לא תקין');
  const op = b.op;
  if (typeof op !== 'string' || !OPS.includes(op)) { logger.warn('cxBot: rejected', { reason: 'bad-op', biz: v.bizId }); return no(400, 'bad-op', 'פעולה לא מותרת'); }
  const ver = str(b.ver, 20);
  // poll (כל דקה): פטור מהמונה היומי – אסימון ועסק כבר נבדקו למעלה, ובלי קריאות נוספות למסד (חוץ מכתיבת pl פעם ב-5 דקות)
  if (op === 'poll') {
    if (Object.keys(b).some((k) => !['op', 'ver', 'log', 'wait', 'upd', 'ack', 'res', 'tf'].includes(k))) return no(400, 'bad-field', 'שדה לא מוכר');
    if (b.tf !== undefined && !(b.tf && typeof b.tf === 'object' && !Array.isArray(b.tf) && Object.keys(b.tf).every((k) => k === 's' || k === 'c') && typeof b.tf.s === 'string' && TF_S.test(b.tf.s) && typeof b.tf.c === 'string' && TF_C.test(b.tf.c))) return no(400, 'bad-field', 'שדה לא תקין');
    if (b.wait !== undefined && !(Number.isInteger(b.wait) && b.wait > 0 && b.wait < now + 24 * 3600e3)) return no(400, 'bad-field', 'שדה לא תקין');
    // "עדכון המחשב": תשובת התוסף (ack = מזהה הבקשה, res = { st, cur, disk })
    if (b.ack !== undefined || b.res !== undefined) {
      const rs = b.res;
      if (typeof b.ack !== 'string' || !REQ_RE.test(b.ack) || !rs || typeof rs !== 'object' || Array.isArray(rs) || !UST.includes(rs.st) || Object.keys(rs).some((k) => !['st', 'cur', 'disk'].includes(k))) return no(400, 'bad-field', 'שדה לא תקין');
    }
    if (b.upd !== undefined && !updOf(b.upd, now)) return no(400, 'bad-field', 'שדה לא תקין');
    const q = v.dev.req, pl = v.dev.pl || 0, uq = v.dev.ureq;
    const up = !(pl && now - pl < PL_MS && now >= pl) ? Object.assign({ pl: now }, ver ? { ver } : {}) : {};
    // המחשב באמצע ריצה שממתינה לניסיון חוזר (wait = מתי): נרשם על הבקשה, כדי שהטלפון יציג "ינסה שוב ב-HH:MM" ולא "לא הגיב"
    if (reqLive(q, now) && b.wait && q.wait !== b.wait) up.req = { wait: b.wait };
    if (b.ack !== undefined && reqLive(uq, now) && uq.id === b.ack) {
      const vv = (z) => (typeof z === 'string' && VER3.test(z) ? z : '');
      up.ureq = { took: now, res: { st: b.res.st, cur: vv(b.res.cur), disk: vv(b.res.disk) } };
      if (ver) up.ver = ver;
    }
    if (b.upd !== undefined) { const u = updOf(b.upd, now), o0 = v.dev.upd; if (!o0 || o0.at !== u.at || o0.ok !== u.ok || o0.ver !== u.ver || o0.fails !== u.fails) up.upd = u; }
    // tf: נשמר רק כשהשתנה (התוסף שולח רק כשהשתנה) – בלי כתיבה בכל דקה
    if (b.tf !== undefined && !(v.dev.tf && v.dev.tf.s === b.tf.s && v.dev.tf.c === b.tf.c)) up.tf = { s: b.tf.s, c: b.tf.c, at: now };
    if (Object.keys(up).length) await priv(v.bizId, 'cxbot').set(up, { merge: true });
    const out = reqLive(q, now) ? { ok: true, want: true, id: q.id } : { ok: true, want: false };
    out.caps = CAPS;
    if (reqLive(uq, now) && cmpVer(ver, UPD_VER) >= 0 && !(b.ack === uq.id)) out.uq = uq.id;
    return send(200, out);
  }
  const lim = { calls: o.calls || CALLS_DAY, runs: o.runs || RUNS_DAY };
  // ריצה מבקשה בטלפון לא נספרת במגבלת הריצות היומית (בעל העסק: "סנכרן עכשיו" בלי הגבלה יומית)
  const fromApp = op === 'hello' && typeof b.req === 'string' && reqLive(v.dev.req, now) && v.dev.req.id === b.req;
  if (!(await useOk(v.bizId, day, op === 'hello' && b.mode !== 'connect' && !fromApp, lim))) { logger.warn('cxBot: rejected', { reason: 'rate', biz: v.bizId, op }); return no(429, 'rate', 'יותר מדי פניות היום'); }
  if (op !== 'hello' && cmpVer(ver, MIN_VER) < 0) return no(409, 'min-ver', 'צריך לעדכן את התוסף לגרסה חדשה');
  const body = Object.assign({}, b);
  delete body.op; delete body.ver;
  const lg = str(body.log, 40); delete body.log; // השדה log (runId) – לרישום בלבד
  const prefix = T.bizPrefix(biz);
  const w = await O.withBr({ uid: 'cxbot:' + v.dev.id, role: 'manager', bot: true, staff: null, bizId: v.bizId, biz, prefix, superadmin: false });
  const x = { now, ver, dev: v.dev, ua: str(h['user-agent'], 120) };
  try {
    const r = await T.runInBiz({ bizId: v.bizId, prefix, biz, uid: w.uid }, () => OPF[op](w, body, x, o));
    logger.info('cxBot', { biz: v.bizId, op, log: lg });
    return send(200, Object.assign({ ok: true }, r));
  } catch (e) {
    if (e instanceof HttpsError) {
      const reason = (e.details && e.details.reason) || e.code;
      logger.info('cxBot: refused', { biz: v.bizId, op, log: lg, reason });
      return no(STATUS[e.code] || 500, reason, e.message);
    }
    logger.error('cxBot: failed', { biz: v.bizId, op, log: lg, name: e && e.name, code: e && e.code, msg: logMsg(e) });
    return no(500, 'internal', 'תקלה בשרת. ננסה שוב.');
  }
}

// סבב 2 (24.11): הודעת שגיאה ליומן – בלי פרטים אישיים. נתיבי מסמכים (cust/t{ת.ז}, cust/p{טלפון}, hkc/{מספר לקוח}...) מוסתרים, וכל רצף של 5 ספרות ומעלה → #
function logMsg(e) {
  return String(e && e.message || '').replace(/\b([A-Za-z]+)\/[^\s"'`,;)\]}]+/g, '$1/…').replace(/\d{5,}/g, '#').slice(0, 200);
}
// ---------- התראות ----------
const MSG = {
  'needs-login': 'צריך להתחבר מחדש לכספית בדפדפן Chrome במחשב החנות. אחרי ההתחברות הסנכרון ימשיך לבד.',
  'selector-miss': 'מסך בכספית השתנה והרובוט לא מצא כפתור או קובץ. הסנכרון נעצר – פרטים באפליקציה, בסנכרון כספית.',
  'import-errors': 'הטעינה לכספית הסתיימה עם שורות שגויות (או נכשלה). המספרים באפליקציה, בסנכרון כספית; הקובץ השגוי – ב"טעינות קודמות" בכספית.',
  'import-timeout': 'כספית לא סיימה את הטעינה בזמן. כדאי לבדוק ב"טעינות קודמות" בכספית אם היא הסתיימה.',
  'import-queue-not-empty': 'במסך הייבוא של כספית ממתינים קבצים שמישהו הוסיף ולא העלה – הרובוט לא העלה כלום. כדאי לנקות את "ממתין לטעינה" בכספית.',
  'wrong-page': 'התוסף הגיע לדף שאינו המשרד האחורי של כספית ועצר (בלי לגעת בקופה). פרטים באפליקציה, בסנכרון כספית.',
  limit: 'יותר מדי שינויים לכספית בריצה אחת – הרובוט עצר לבדיקה. פרטים באפליקציה, בסנכרון כספית.',
  nosync: 'המחשב בחנות לא סנכרן מול כספית הלילה. בדקו שהמחשב דלוק ו-Chrome פתוח.',
  nosync2: 'כבר יומיים ויותר המחשב בחנות לא סנכרן מול כספית! בדקו שהמחשב דלוק, ש-Chrome פתוח ושאתם מחוברים לכספית.',
  updfail: 'העדכון האוטומטי של התוסף במחשב החנות נכשל כמה פעמים ברצף. הסנכרון ממשיך בגרסה הנוכחית – פרטים באפליקציה, בכרטיס "רובוט".',
  updstale: 'העדכון האוטומטי של התוסף במחשב החנות לא רץ כבר יומיים (המשימה המתוזמנת ב-Windows הופסקה או נמחקה?). פרטים באפליקציה, בכרטיס "רובוט".',
  updlag: 'גרסה חדשה של התוסף הורדה למחשב החנות אבל לא נטענה. כדאי לסגור ולפתוח את Chrome במחשב (או ללחוץ ⟳ ב-chrome://extensions).',
  'hours-format': 'קובץ השעות שירד מכספית לא נראה כמו שציפינו, ולכן שעות העובדים לא עודכנו. הסנכרון של השאר ממשיך – פרטים באפליקציה, בכרטיס "רובוט".',
  'hours-list': 'הרובוט לא הצליח לקרוא את רשימת העובדים בכספית, ולכן שעות העובדים לא עודכנו. פרטים באפליקציה, בכרטיס "רובוט".',
  'hours-month': 'הרובוט לא הצליח לבחור בכספית את החודש הקודם, ולכן השעות של החודש הקודם לא עודכנו. פרטים באפליקציה, בכרטיס "רובוט".',
  'hours-branch': 'שעות העובדים של סניף נחל לכיש לא עודכנו (יהודה הנשיא עודכן). פרטים באפליקציה, בכרטיס "רובוט".',
  'hours-fail': 'עדכון שעות העובדים מכספית נכשל. הסנכרון של השאר ממשיך – פרטים באפליקציה, בכרטיס "רובוט".',
  'promo-alarm': 'העברת המבצעים לכספית נעצרה: משהו לא היה צפוי (מספר המבצעים בכספית או בקשה לא צפויה). כדאי לבדוק ברשימת המבצעים בכספית שאין מבצע כפול – פרטים בחלון התוסף במחשב החנות. ההעברה האוטומטית כבויה עד שתפעילו אותה מחדש באפליקציה (כרטיס "רובוט").',
  pd: (n) => `${n} שינויים שנשלחו לכספית עדיין לא נקלטו שם, גם אחרי 2 סנכרוני קטלוג. כדאי לבדוק בכספית את ייבוא הקבצים.`,
};
// שולח לכל מנהלי העסק התראה אחת לכל סוג ביום (b/{bizId}/private/cxbot.watch). → הסוגים שנשלחו
async function alertBiz(bizId, list, now, o, extra) {
  const ref = priv(bizId, 'cxbot.watch'), day = ilDay(now);
  const todo = await ref.firestore.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const sent = s.exists && s.get('d') === day ? Object.assign({}, s.get('sent') || {}) : {};
    const t = [...new Set(list)].filter((k) => (extra && extra.force) || !sent[k]); // force – כל אזעקת מבצעים חדשה (סבב בדיקה 1)
    t.forEach((k) => { sent[k] = now; });
    if (t.length) tx.set(ref, { d: day, sent }, { merge: true });
    return t;
  });
  if (!todo.length) return [];
  const biz = await T.loadBiz(bizId);
  if (!biz) return [];
  const pushMgrs = require('./daily-rep')._core.pushMgrs;
  await T.runInBiz({ bizId, prefix: T.bizPrefix(biz), biz }, async () => {
    const db = T.tdb();
    for (const k of todo) {
      const body = typeof MSG[k] === 'function' ? MSG[k]((extra && extra.n) || 0) : MSG[k];
      await pushMgrs(db, { uid: 'cxbot', bizId }, 'cx' + k, '', Object.assign({}, o, { msg: { k: 'cx', id: k, title: 'רובוט כספית', body } }));
    }
  });
  logger.info('cxBotWatch: alert', { biz: bizId, k: todo });
  return todo;
}

// 23.12.2026: מתוך פריטים חדשים (nw) שממתינים – רק מה ש-cxExport new באמת שולח (אותו כלל כמו pendOk ב-caspit.js).
// וריאנט (var), מוצר שנמחק, וברקוד שכבר בכספית תחת קוד אחר – לא נשלחים בכוונה (מוצגים בכרטיס הרובוט), ולכן לא "נשלחו ולא נקלטו"
async function nwWaiting(db, docs) {
  const L = docs.filter((d) => !d.get('var') && d.get('pid'));
  if (!L.length) return [];
  const [bs, ps] = await Promise.all([db.doc(CX.SEEN_BC).get(), db.getAll(...L.map((d) => db.doc('prod/' + d.get('pid'))))]);
  const BC = CX.bcMapOf(bs);
  return L.filter((d, i) => {
    if (!ps[i].exists) return false;
    const h = CX.bcHit(BC, ps[i].data());
    return !h || h.cx === d.id || h.cx === d.get('from');
  });
}
// בדיקה לעסק אחד (בתוך T.runInBiz). → הסוגים שנשלחו
async function watchBiz(biz, dev, now, o) {
  const today = ilDay(now), yday = addDays(today, -1), hh = ilHour(now);
  const list = [];
  const lr = dev.lr;
  if (lr && ALERT_CODES.includes(lr.code) && now - (lr.at || 0) < 24 * 3600e3) list.push(lr.code === 'endpoint-changed' ? 'selector-miss' : lr.code);
  let n = 0;
  if (hh >= 10) {
    // עדכון אוטומטי (רק אם הותקן – יש upd): נכשל פעמיים ברצף / לא רץ 48 שעות כשהמחשב פעיל / גרסה שהורדה ולא נטענה
    const u = dev.upd;
    if (u && typeof u === 'object') {
      const seen = Math.max(dev.last || 0, dev.pl || 0);
      // 0.1.10: המשימה ב-Windows בודקת כל 10 דקות – תקלת רשת קצרה לא מתריעה: 6 כישלונות ברצף (שעה), או 2 כשהאחרון לפני 6 שעות ויותר (בדיקה יומית ישנה)
      if (u.ok === false && ((u.fails || 0) >= 6 || ((u.fails || 0) >= 2 && now - (u.at || 0) > 6 * 3600e3))) list.push('updfail');
      else if (now - (u.at || 0) > 48 * 3600e3 && now - seen < 24 * 3600e3) list.push('updstale');
      else if (u.ok && u.ver && dev.ver && cmpVer(dev.ver, u.ver) < 0 && now - (u.at || 0) > 3600e3) list.push('updlag');
    }
    // "לא סנכרן הלילה": היום האחרון שנקלט (או היום שלפני החיבור) קודם לאתמול
    const last = dev.sd || (dev.at ? addDays(ilDay(dev.at), -1) : yday);
    if (last < yday) list.push(last < addDays(yday, -1) ? 'nosync2' : 'nosync');
    // שורות שנשלחו לכספית וממתינות (pd) גם אחרי 2 קטלוגים – פעם ביום
    const wref = priv(biz.bizId, 'cxbot.watch'), ws = await wref.get();
    if (!(ws.exists && ws.get('pdChk') === today)) {
      const db = T.tdb(), cfg = CX.cfgOf(await db.doc(CX.CFG).get());
      if (cfg.cats.length >= 2) {
        const t2 = cfg.cats[cfg.cats.length - 2];
        const pend = (x) => (x.pr && x.pr.pd != null) || (x.co && x.co.pd != null);
        const [a, nw] = await Promise.all([
          db.collection('cxItem').where('xAt', '<', t2).where('xAt', '>=', t2 - 30 * 864e5).select('pr', 'co').limit(2000).get(),
          db.collection('cxItem').where('nw', '==', true).select('pr', 'co', 'at', 'pid', 'var', 'from').limit(500).get(),
        ]);
        n = a.docs.filter((d) => pend(d.data())).length + (await nwWaiting(db, nw.docs.filter((d) => (d.get('at') || 0) < t2 && pend(d.data())))).length;
        if (n) list.push('pd');
      }
      await wref.set({ pdChk: today }, { merge: true });
    }
  }
  return list.length ? alertBiz(biz.bizId, list, now, o, { n }) : [];
}
async function runWatch(opts) {
  const o = opts || {}, now = o.now || Date.now();
  const out = {};
  for (const biz of await T.bizzesWith('orders')) {
    try {
      if (biz.status !== 'active') continue;
      const s = await priv(biz.bizId, 'cxbot').get();
      if (!s.exists || !s.get('h')) continue;
      out[biz.bizId] = await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => watchBiz(biz, s.data(), now, o));
    } catch (e) {
      logger.error('cxBotWatch: biz failed', { biz: biz.bizId, name: e && e.name, code: e && e.code });
      out[biz.bizId] = { error: true };
    }
  }
  return out;
}

// ---------- ייצוא ----------
const mgr = (fn) => CX.wrap(fn.name, async (request) => fn(await CX.mgrW(request), inputObject(request)));
exports.cxBotTok = onCall(mgr(cxBotTok));
exports.cxBotDisc = onCall(mgr(cxBotDisc));
// HTTP – אזור אחד בלבד (כתובת קבועה בתוסף: build.js)
exports.cxBot = onRequest({ region: NEW_REGION, timeoutSeconds: 300, memory: '1GiB', maxInstances: 5 }, async (req, res) => {
  try { await handle(req, res); } catch (e) {
    logger.error('cxBot: crashed', { name: e && e.name, code: e && e.code });
    if (!res.headersSent) res.status(500).json({ ok: false, reason: 'internal', msg: 'תקלה בשרת. ננסה שוב.' });
  }
});
// מתוזמנת – אזור אחד בלבד (אסור להריץ כפול)
exports.cxBotWatch = onSchedule({ region: LEGACY_REGION, schedule: 'every 60 minutes', timeZone: TK.TZ, timeoutSeconds: 300, memory: '256MiB' }, async () => {
  const r = await runWatch({});
  if (Object.values(r).some((x) => x && (x.length || x.error))) logger.info('cxBotWatch', r);
});

Object.defineProperty(exports, '_core', { enumerable: false, value: { promoIn, piMatch, PI_MAX, pqPlan, pqNew, pqAuto, addYear, PQ_MAX, PQ_CL, PQ_STALE, handle, logMsg, verify, scrOut, clientIp, ipBlocked, ipFail, EXT_ORIGIN, FAIL_BUCKETS, REQ_MS, RUN_MS, PL_MS, NOW_VER, UPD_VER, CAPS, cxBotTok, cxBotDisc, runWatch, watchBiz, alertBiz, daysFor, cmpVer, updOf, ilDay, addDays, EXT_ORIGIN, MIN_VER, LIM, OPS, MSG, brdOf } });
