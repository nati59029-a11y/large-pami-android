// תוסף כספית – מכונת המצבים של ריצת סנכרון (טהורה: מקבלת מצב ומחזירה מצב חדש, בלי chrome.*).
// המצב נשמר ב-storage.local אחרי כל שלב, כך שאם Chrome סוגר את ה-service worker באמצע – ממשיכים מאותו שלב.
// שלבים: hello → login → catalog (הורדה + העלאה) → catPreview → catApply → exportNew → exportPrice → exportUpd → sales (יום אחרי יום) → hours (0.1.14: שעות העובדים) → hk (0.1.21: יתרות הקפה) → report
// 0.1.23 (26.11.2026): שלבי המוצרים ראשונים, בלי שום החלפת סניף – כשל בסניף במכירות לא מבטל אותם.
// שגיאת רשת / שרת (5xx) / זמן: ניסיון חוזר אחרי 1, 4, 15 דקות (3 פעמים). אחרי זה – נכשל.
// צריך התחברות / כפתור לא נמצא / הרשאה / מגבלה – בלי ניסיון חוזר (הודעה למנהל). צריך התחברות – הבדיקה הבאה (כל 15 דקות) מנסה שוב.
(function (root) {
'use strict';
const STEPS = ['hello', 'login', 'catalog', 'catPreview', 'catApply', 'exportNew', 'exportPrice', 'exportUpd', 'sales', 'hours', 'hk', 'report'];
const BACKOFF = [60e3, 4 * 60e3, 15 * 60e3];
const RETRY = new Set(['network', 'timeout', 'server', 'rate', 'offline', 'stale', 'busy', 'tab']);
const STALE_MS = 6 * 3600e3; // ריצה שלא התקדמה 6 שעות – לא ממשיכים אותה, מתחילים חדשה
const LOG_MAX = 60;
const MSG = {
  ok: 'הסנכרון הצליח',
  run: 'הסנכרון רץ עכשיו',
  wait: 'תקלה זמנית – ננסה שוב בעוד כמה דקות',
  'needs-login': 'צריך להתחבר לכספית בדפדפן הזה. אחרי ההתחברות הסנכרון ימשיך לבד תוך רבע שעה.',
  'selector-miss': 'מסך בכספית השתנה ולא נמצא כפתור או שדה. נשלחה הודעה למנהל.',
  'endpoint-changed': 'הקובץ שהתקבל מכספית לא נראה כמו שציפינו. נשלחה הודעה למנהל.',
  'upd-format': 'קובץ עדכוני הפריטים מהשרת לא במבנה של "עדכון פריטים" – לא נטען לכספית. נשלחה הודעה למנהל.',
  'import-errors': 'כספית טענה את הקובץ עם שגיאות (או שהטעינה נכשלה). הפרטים נשלחו למנהל.',
  'import-timeout': 'כספית לא סיימה את הטעינה בזמן. נשלחה הודעה למנהל – כדאי לבדוק ב"טעינות קודמות".',
  'import-queue-not-empty': 'במסך הייבוא של כספית כבר ממתינים קבצים אחרים – התוסף לא העלה כלום ולא נגע בהם. נשלחה הודעה למנהל.',
  'wrong-page': 'התוסף הגיע לדף שאינו המשרד האחורי של כספית ועצר בלי לגעת בו. נשלחה הודעה למנהל.',
  'branch-switch': 'לא הצלחנו לעבור לסניף השני בכספית. המכירות של הסניף שהיה מוצג נשלחו; נשלחה הודעה למנהל.',
  'branch-same': 'הדוח של הסניף השני הראה את אותו סניף כמו הסניף שהיה מוצג (או בלי סניף) – הוא לא נשלח. המכירות של הסניף שהיה מוצג נשלחו; נשלחה הודעה למנהל.',
  'branch-sales': 'דוח המכירות של הסניף השני לא התקבל. המכירות של הסניף שהיה מוצג נשלחו; נשלחה הודעה למנהל.',
  // 0.1.28 – היכרות טופסי המבצע: מספר המבצעים בכספית השתנה / תקלה אחרי לחיצה – ההיכרות נעצרה
  'promo-alarm': 'אזעקה: בזמן ההיכרות של טופסי המבצע מספר המבצעים בכספית השתנה, או שהייתה תקלה אחרי לחיצה. ההיכרות נעצרה. בדקו ברשימת המבצעים בכספית שלא נוסף או השתנה מבצע, ושלחו את הדוח למנהל.',
  // 0.1.31 – העברת מבצעים לכספית
  'promo-push-alarm': 'אזעקה: בהעברת המבצעים לכספית קרה משהו לא צפוי (מספר המבצעים בכספית, בקשה לא צפויה, או שהמבצע לא נמצא אחרי השמירה). ההעברה נעצרה. בדקו ברשימת המבצעים בכספית שאין מבצע כפול או חסר, ושלחו צילום למנהל.',
  'promo-list': 'רשימת המבצעים בכספית (או שדה החיפוש בה) לא נמצאה כמו שציפינו – ההעברה נעצרה בלי לשמור כלום.',
  'promo-form': 'טופס המבצע בכספית לא נפתח כמו שציפינו – ההעברה נעצרה בלי לשמור.',
  'promo-ids': 'רשימת המבצעים לאישור חסרה או לא תקינה – לא הועבר כלום. לחצו שוב על "העברת מבצעים לכספית".',
  'promo-mark': 'המבצע נשמר בכספית ואומת, אבל הסימון באפליקציה נכשל. ההעברה נעצרה; בפעם הבאה התוסף יזהה את המבצע בשם ולא ייצור אותו שוב.',
  'promo-halted': 'העברת המבצעים עצורה אחרי אזעקה – מנהל צריך להפעיל מחדש באפליקציה (כרטיס "רובוט").', // סבב בדיקה 1
  'promo-auto-off': 'ההעברה האוטומטית של המבצעים כובתה באמצע הריצה (באפליקציה או באזעקה) – התוסף עצר בלי לשמור עוד מבצעים.', // 0.1.32
  'branch-restore': 'לא הצלחנו להחזיר את כספית לסניף שהיה מוצג. נשלחה הודעה למנהל.',
  // 0.1.23: אין "סניף בית" קבוע – החזרה לסניף שהיה מוצג בתחילת הריצה נכשלה. לא עוצר; הריצה הבאה מתחילה מהסניף שמוצג אז
  'branch-back': 'לא הצלחנו להחזיר את כספית לסניף שהיה מוצג בתחילת הסנכרון. הנתונים נשלחו; הסנכרון הבא יתחיל מהסניף שמוצג אז.',
  'branch-unsure': 'לא היה בסיס להשוואה בין הסניפים (פעם ראשונה, בלי מכירות בסניף המוצג) – מכירות היום הזה לא נשלחו וייקלטו בריצה הבאה.',
  'branch-unknown': 'לא זיהינו איזה סניף מוצג בכספית – נשלחו רק המכירות של הסניף המוצג, בלי מעבר לסניף השני.',
  // 0.1.14 – שעות העובדים (שלב hours): כישלון לא מפיל את המכירות ולא את ההעלאות לכספית; הריצה מסתיימת "נכשלה" עם הקוד
  'hours-format': 'קובץ השעות מכספית במבנה שלא הכרנו – השעות לא נשלחו (המכירות כן). נשלחה הודעה למנהל.',
  'hours-list': 'רשימת העובדים בכספית לא נקראה – השעות לא נשלחו (המכירות כן). נשלחה הודעה למנהל.',
  'hours-month': 'לא הצלחנו לבחור את החודש הקודם בדף השעות בכספית – נשלח רק החודש הנוכחי. נשלחה הודעה למנהל.',
  'hours-branch': 'השעות של הסניף השני לא התקבלו – השעות של הסניף שהיה מוצג נשלחו. נשלחה הודעה למנהל.',
  'hours-fail': 'השעות של העובדים לא התקבלו מכספית (המכירות כן). נשלחה הודעה למנהל.',
  // 0.1.21 – יתרות הקפה (שלב hk): כישלון לא מפיל את הריצה; נרשם בנפרד (flags.hk) ומדווח לשרת
  'hk-export': 'יצוא לקוחות ההקפה מכספית לא התקבל – היתרות לא נשלחו (כל השאר כן). נשלחה הודעה למנהל.',
  'hk-branch': 'החלפת הסניף בכספית לא נקלטה – יתרות ההקפה לא נשלחו (כל השאר כן). נשלחה הודעה למנהל.', // 0.1.35 (עד כאן דווח בטעות כ-hk-format)
  'hk-format': 'קובץ לקוחות ההקפה מכספית במבנה שלא הכרנו – היתרות לא נשלחו (כל השאר כן). נשלחה הודעה למנהל.',
  'hk-empty': 'בקובץ לקוחות ההקפה מכספית לא נמצא אף לקוח – היתרות לא נשלחו (כל השאר כן). נשלחה הודעה למנהל.',
  'hk-limit': 'יותר מדי לקוחות הקפה בקובץ מכספית – היתרות לא נשלחו (כל השאר כן). נשלחה הודעה למנהל.',
  'hk-server': 'השרת לא קיבל את יתרות ההקפה (כל השאר נשלח). נשלחה הודעה למנהל.',
  'first-manual': 'את הסנכרון הראשון של הקטלוג עושים באפליקציה. המכירות ממשיכות להיקלט.',
  remote: 'הסנכרון התחיל מבקשה בטלפון ("סנכרן עכשיו" באפליקציה).',
  'req-gone': 'הבקשה מהטלפון כבר טופלה או פגה – לא הופעל סנכרון נוסף.',
  limit: 'יותר מדי שינויים בבת אחת – הסנכרון נעצר לבדיקה של המנהל.',
  auth: 'החיבור לאפליקציה בוטל או לא תקין. יש לחבר מחדש עם קוד חדש מהאפליקציה.',
  'min-ver': 'צריך לעדכן את התוסף לגרסה חדשה.',
  disabled: 'הסנכרון האוטומטי כבוי באפליקציה.',
  network: 'אין חיבור לאינטרנט או לשרת.',
  offline: 'אין חיבור לאינטרנט.',
  timeout: 'הפעולה לקחה יותר מדי זמן.',
  server: 'תקלה זמנית בשרת.',
  rate: 'יותר מדי פניות היום – ננסה מחר.',
  stale: 'הנתונים השתנו באמצע – ננסה שוב.',
  busy: 'סנכרון אחר רץ עכשיו.',
  tab: 'תקלה זמנית בלשונית של כספית.',
  parse: 'לא הצלחנו לקרוא את הקובץ מכספית.',
  fail: 'הסנכרון נכשל.',
};
function err(code, msg, extra) {
  const e = new Error(msg || MSG[code] || code);
  e.code = code;
  if (extra) Object.assign(e, extra);
  return e;
}
const codeOf = (e) => (e && typeof e.code === 'string' ? e.code : 'fail');
function newRun(o) {
  const now = o.now;
  return { id: o.id, mode: o.mode || 'sync', manual: !!o.manual, req: o.req || null, slot: o.slot || null, st: 'run', step: STEPS[0], day: 0, days: [], attempt: 0,
    retryAt: 0, startedAt: now, touchedAt: now, err: null, flags: {}, info: {}, log: [] };
}
function push(run, rec) {
  run.log = (run.log || []).concat([rec]).slice(-LOG_MAX);
}
// השלב הצליח → השלב הבא. info נשמר תחת run.info[step]
function advance(run, now, info) {
  const r = JSON.parse(JSON.stringify(run));
  const step = r.step;
  push(r, { s: step, d: step === 'sales' ? r.days[r.day] || null : undefined, ok: true, at: now });
  if (info !== undefined) {
    if (step === 'sales') { r.info.sales = r.info.sales || {}; const d = r.days[r.day]; if (d) r.info.sales[d] = info; } else r.info[step] = info;
  }
  r.attempt = 0; r.retryAt = 0; r.err = null; r.touchedAt = now; r.st = 'run';
  if (step === 'sales' && r.day + 1 < r.days.length) { r.day++; return r; }
  let i = STEPS.indexOf(step) + 1;
  // בלי ימים להבאה – מדלגים על המכירות. בלי קטלוג (סנכרון ראשון ידני) – מדלגים על הקבצים לכספית
  for (;;) {
    const s = STEPS[i];
    if (s === 'sales' && !r.days.length) { i++; continue; }
    if ((s === 'exportNew' || s === 'exportPrice' || s === 'exportUpd') && (r.flags.noCat || r.flags.noImp)) { i++; continue; } // noImp: העלאה לכספית כבויה (selectors.json importEnabled:false)
    break;
  }
  if (i >= STEPS.length) { r.st = 'ok'; r.step = 'done'; return r; }
  r.step = STEPS[i];
  if (r.step === 'sales') r.day = 0;
  return r;
}
// השלב נכשל
function fail(run, now, e) {
  const r = JSON.parse(JSON.stringify(run));
  const code = codeOf(e);
  const msg = String((e && e.message) || MSG[code] || code).slice(0, 300);
  push(r, { s: r.step, d: r.step === 'sales' ? r.days[r.day] || null : undefined, ok: false, code, msg, at: now });
  r.touchedAt = now;
  r.err = { code, msg, step: r.step };
  if (RETRY.has(code) && r.attempt < BACKOFF.length) {
    r.retryAt = now + BACKOFF[r.attempt];
    r.attempt++;
    r.st = 'wait';
    return r;
  }
  r.st = code === 'needs-login' ? 'needs-login' : 'fail';
  return r;
}
const isTerminal = (run) => !run || ['ok', 'fail', 'needs-login'].includes(run.st);
// אפשר להמשיך ריצה קיימת? ('run' = ה-service worker נסגר באמצע שלב; 'wait' = הגיע זמן הניסיון החוזר)
function canResume(run, now) {
  if (!run || isTerminal(run)) return false;
  if (now - (run.touchedAt || run.startedAt || 0) > STALE_MS) return false;
  if (run.st === 'wait') return now >= run.retryAt;
  return run.st === 'run';
}
// שלב שמתחיל מחדש אחרי הפסקה: catalog שנקטע חוזר להורדה (המידע לא נשמר), וכך גם יום מכירות שנקטע
function resumeFrom(run) {
  const r = JSON.parse(JSON.stringify(run));
  r.st = 'run';
  return r;
}
const msgOf = (code) => MSG[code] || MSG.fail;
// "סנכרן עכשיו" מהטלפון: תשובת poll → מזהה הבקשה להתחיל, או null. מתחילים רק כשיש בקשה חדשה (לא זו שכבר התחלנו – lastReq),
// כשאין ריצה עכשיו (busy) וכשאין ריצה שממתינה לניסיון חוזר (כמו trigger). o: { busy, run, lastReq, now }
const REQ_RE = /^q[a-z0-9]{6,30}$/;
function wantRemote(r, o) {
  const x = o || {};
  if (!r || r.want !== true || typeof r.id !== 'string' || !REQ_RE.test(r.id)) return null;
  if (x.busy || r.id === x.lastReq) return null;
  const run = x.run;
  if (run && !isTerminal(run) && x.now - (run.touchedAt || run.startedAt || 0) < STALE_MS) return null;
  return r.id;
}
// 0.1.19: מה לדווח על העדכון השעתי האחרון (todaySt) → { s:'YYYY-MM-DD HH', c:קוד } | null.
// נכשל → הקוד שלו; "רץ" יותר מ-20 דקות (ה-service worker נסגר באמצע / נתקע) → 'stuck'; הצליח / today-off (בלי slot) → לא מדווחים
const TF_C = /^[a-z0-9-]{1,30}$/;
function tfOf(st, now) {
  if (!st || typeof st.slot !== 'string' || !/^\d{4}-\d{2}-\d{2} \d{2}$/.test(st.slot)) return null;
  if (st.st === 'fail') return { s: st.slot, c: TF_C.test(st.code || '') ? st.code : 'fail' };
  if (st.st === 'ok' && st.back) return { s: st.slot, c: 'branch-back' }; // 0.1.23: המכירות נשלחו, אבל החזרה לסניף שהיה מוצג נכשלה
  if (st.st === 'run' && now - (+st.at || 0) > 20 * 60e3) return { s: st.slot, c: 'stuck' };
  return null;
}
const api = { tfOf, STEPS, BACKOFF, RETRY, STALE_MS, MSG, REQ_RE, err, codeOf, newRun, advance, fail, isTerminal, canResume, resumeFrom, msgOf, wantRemote };
if (typeof module === 'object' && module.exports) module.exports = api; else root.CxPlan = api;
})(typeof self !== 'undefined' ? self : this);
