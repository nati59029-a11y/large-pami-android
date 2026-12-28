'use strict';
// המזכירה העסקית – שלב 1 "שלד ותוספת" (משימה 2026-11-10_מזכירה-עסקית-באפליקציה, אפיון סעיפים 2, 8, 9.4–9.6, 10.6–10.8).
// כל הנתונים בתוך העסק (b/{bizId}/..., ובלארג' פעמי במצב legacy – בשורש; T.tdb()). כל כתיבה – רק כאן (השרת).
//
//   sec_cfg/main   { mode: 'all'|'main', mainUid, emp (ניתוח עובדים ומידע רגיש), pay: { <uid>: bool } (מתג שכר לכל מנהל, 7),
//                    mgr: { <uid>: { cv (מזהה נוסח ההסכמה), ca (מתי אושר, ms), nm (שם המזכירה), ad ('m'|'f' – פנייה), call } },
//                    upd, updBy }                                       – מנהלי העסק קוראים (חוקים); כתיבה רק כאן
//   sec_cfg/cap    { capCents, upd, updBy }                             – תקרה חודשית (82). מנהל־על בלבד (83: מנהל העסק רואה רק אחוז)
//   sec_cfg/media  { aud: שניות|0, img: bool, vid: שניות|0, upd, updBy } – 15.11.2026 (קול, תמונה וסרטון למזכירה, secretary-media.js): הגבלות לכל עסק.
//                    0 = כבוי. אין מסמך = ברירת מחדל (MEDIA_DEF). מנהל־על בלבד כותב (secAdminSetCfg media); secState מחזיר למנהל רק את הערכים
//   sec_log/{id}   { t, by, who: 'mgr'|'sa'|'sec'|'auto', act, ch, tgt?, note?, res?: 'ok'|'fail', why? } – הוספה בלבד (10.7). res/why – מ-23.11.2026 (logRes)
//   sec_chat/{uid}/m/{id} { t, role: 'u'|'a', text, src?, asOf?, mode?, deep? } – שלב 2: נכתב רק כאן (secChat); נקרא דרך secChatLoad / secAdminReadChat
//   sec_cfg/main   + שלב 2: mirror (מתג המראה, 45; ברירת מחדל פעיל), cfTh (סף תזרים שהמנהל אישר, 51), nr { <מפתח רעיון>: עד מתי לא להציע (56) }
//   sec_cfg/main   + 23.11.2026 (גיטי, סבב 3): grp [gid...] – קבוצות פנימיות שגיטי רשאית לקרוא (אין שדה = אף קבוצה). secPrefs op:'grp' בלבד (lib/sec-grp.js)
//   sec_cfg/main   + 24.11.2026 (גיטי, סבב 3 חלק ב): cmt – זיהוי התחייבויות (true = פעיל; ברירת מחדל כבוי). secPrefs op:'cmtOn'
//   sec_cfg/main   + 29.11.2026 (בקשות מנהלים, שלב 4): mrq – שיחת בירור עם מנהל שמבקש שינוי / מדווח על תקלה (true = פעיל; ברירת מחדל כבוי). secPrefs op:'mrqOn'
//   sec_cfg/main   + 29.11.2026 (גיטי עונה לצוות, סבב שינוי 2): idn { nm (שם המזכירה), of (המזכירה של) } – לכל העסק, לפתיחה בהודעות לצוות. secPrefs op:'idn'.
//                    אין שדה = ברירת מחדל (לארג' פעמי: גיטי / נתי; עסק אחר: "היי, כאן המזכירה"). lib/sec-staff.js idnOf/helloOf
//   sec_perm/{uid} + 24.11.2026 (גיטי, סבב 4 חלק א): { perm { <סוג>: { m, cap?, t } }, pq, upd } – הרשאות לפי סוג פעולה, לכל מנהל בנפרד. שרת בלבד (גם לא מנהל אחר);
//                    pq – שאלה בפעם הראשונה. אין מסמך = "טרם הוגדר". secPrefs op:'perm' – כל מנהל רק את שלו (לפי uid בשרת) (lib/sec-perm.js)
//   sec_cmt/{cid}  { t, ch, src, from, who, what, d, prev, st:'pend'|'act'|'ok'|'no', actBy?, actAt?, kind?, ref?, stBy?, stAt? } – הצעות התחייבות (lib/sec-cmt.js). השרת בלבד
//   sec_cmtq/{cid} { t, exp, n, lk?, ch, id?|gid,mid, wa?, from, text, grp? } – תור הזיהוי (נכתב בקליטה, מעובד ב-secRemind). השרת בלבד
//   sec_cfg/use    { m, mc, d, dmc, w80, w100, r: { <uid>: { h, n, d, dn } }, mp: { h, n } } – מונה עלות במילי־סנט + קצב. מנהל־על בלבד (83)
//   sec_usage/{YYYY-MM} { msgs, deep, pct, saving, upd }               – מספרים בלבד; מנהל העסק רואה אחוז ניצול
//   sec_mirror/fin { v, fin, at, devAt, by } ; sec_mirror/pay { pay, at, by } – מראה הכספים (5.2, 41–45). השרת בלבד
//
// פונקציות:
//   מנהל העסק:  secState, secConsent, secSetup; שלב 2: secChat, secChatLoad, secMirrorPut, secPrefs
//   מנהל־על:    secAdminGet, secAdminSetCfg, secAdminReadChat
//   מתוזמנת:    secBackupDaily – גיבוי כל אוספי sec_* לכל עסק ל-Storage (sec_backups/...). שחזור: _core.restoreSecBackup
//
// הרשאה (10.6): requireStaff + תוספת 'secretary' + מנהל אמיתי של העסק (admins/{uid}; מנהל־על שאינו מנהל העסק – לא) +
// עסק פעיל (גם למנהל־על) + מצב "מנהל ראשי בלבד" (6) + הסכמה (98) לכל פעולה חוץ מ-secState/secConsent.

const zlib = require('node:zlib');
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore, Timestamp, GeoPoint, FieldPath, FieldValue } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onCall, LEGACY_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const { requireStaff, inputObject } = require('./lib/roles');
const AI = require('./lib/sec-ai');
const ST = require('./lib/sec-tools');
const PROG = require('./lib/sec-prog'); // 13.12.2026: מה גיטי עושה עכשיו + התראה כשהתשובה מוכנה ויצאו מהאפליקציה
const AG = require('./lib/sec-agent'); // 2.12.2026: גיטי כסוכנת כללית – הדגל agent (agentOn), גבולות, מעבר אוטומטי למודל האיכותי
const WEB = require('./lib/sec-agent-web'); // 2.12.2026 (שלב 3): חיפוש באינטרנט – עלות החיפושים בתור ובשמירה מראש (רק כשהדגל דלוק)
const MEM = require('./lib/sec-agent-mem'); // 2.12.2026 (שלב 5): זיכרון אישי (sec_mem/{uid}) – בהנחיה, בשמירה מראש וב-secPrefs (רק כשהדגל דלוק; מחיקה תמיד)
const SK = require('./lib/sec-know');   // שלב 3: בנק תשובות
const SENS = require('./lib/sec-sens'); // שלב 3: מידע רגיש (מוצפן)
const RM = require('./lib/sec-remind'); // שלב 4: הגדרות התראות ודוחות
const GRP = require('./lib/sec-grp');   // 23.11.2026 (גיטי, סבב 3): הרשאת קריאה לקבוצות פנימיות
const STF = require('./lib/sec-agent-staff'); // 3.12.2026 (שלב 8): גיטי לעובדים – מתג, הסכמה, רשימה סגורה (STAFF), קצב 30 לשעה, ניצול לכל עובד
const PERM = require('./lib/sec-perm'); // 24.11.2026 (גיטי, סבב 4 חלק א): הרשאות לפי סוג פעולה

const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const deny = (reason, message) => new HttpsError('permission-denied', message, { reason });
const pre = (reason, message) => new HttpsError('failed-precondition', message, { reason });

const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const MAX_CAP_CENTS = 1000000; // 10,000$ לחודש – גבול עליון סביר להקלדה שגויה
const TZ = 'Asia/Jerusalem';
const BACKUP_KEEP_DAYS = 35; // מדיניות שמירה של עותקי הגיבוי (הנחת המתאם, תיקון סבב 1) – מופיעה גם בנוסח ההסכמה

// ---------- נוסח מסך ההסכמה (98). מקור אחד: השרת. שינוי בנוסח = מזהה חדש, וכל מנהל מתבקש לאשר שוב ----------
// v2 (תיקון סבב 1): נוסף משך השמירה של עותקי הגיבוי. חובה להחליף גם את הקבוע SEC_CONSENT_VER בחוקים (firestore.rules) – בדיקה ב-secretary.test.js
const CONSENT_VER = 'sec-terms-2026-11-v2';
const CONSENT = Object.freeze({
  ver: CONSENT_VER,
  title: 'לפני שמתחילים לעבוד עם המזכירה',
  items: Object.freeze([
    'המזכירה היא עוזרת ממוחשבת. היא מכינה הצעות, טיוטות ותזכורות – ושום דבר לא נשלח, לא משולם ולא נמחק בלי אישור שלך.',
    'כדי לענות, המזכירה שולחת את השאלה ואת הנתונים הנדרשים לה לשירות בינה מלאכותית חיצוני (ספק AI מחוץ לאפליקציה, ייתכן שבחו"ל). נשלח רק מה שנחוץ לשאלה.',
    'מנהל המערכת (בעל האפליקציה) רשאי לקרוא את השיחות שלך עם המזכירה. כל צפייה כזו נרשמת ביומן הפעולות, ואפשר לראות אותה במסך המזכירה.',
    'השיחות נשמרות עד 12 חודשים, ויומן הפעולות עד 24 חודשים. אפשר לבקש מחיקה של ההיסטוריה. בנוסף נשמר עותק גיבוי יומי בשרת, וכל עותק גיבוי נמחק אוטומטית אחרי 35 יום.',
    'המזכירה עלולה לטעות. לפני החלטה כספית, משפטית או החלטה לגבי עובד – יש לבדוק את הנתונים ולהתייעץ עם איש מקצוע.',
  ]),
  ok: 'קראתי ואני מסכים/ה',
});

const SEC_COLLS = Object.freeze(['sec_cfg', 'sec_chat', 'sec_in', 'sec_draft', 'sec_inv', 'sec_facts', 'sec_rules', 'sec_cal', 'sec_mirror', 'sec_rep', 'sec_log', 'sec_usage', 'sec_facts_sensitive', 'sec_note', 'sec_snd', 'sec_clean', 'sec_gcal', 'sec_learn', 'sec_mrule', 'sec_mlog', 'sec_cmt', 'sec_cmtq', 'sec_perm', 'sec_th', 'sec_crule', 'sec_fcard', 'sec_actq', 'sec_kn', 'sec_prog', 'sec_stq', 'sec_ord', 'sec_wo', 'sec_bcat', 'sec_bs', 'sec_bq', 'sec_bcard', 'sec_form', 'sec_job', 'sec_mrq', 'sec_mem']); // sec_stq – שאלות פתוחות ופרטי קשר של בקשות צוות (secretary-staff.js, secretary-appq.js), sec_ord – טיוטות הזמנה מהמייל (secretary-google.js): נוספו לגיבוי 16.12.2026; sec_att (קבצים זמניים של גיטי, תוקף 7 ימים, lib/sec-prod-tools.js) לא מגובה בכוונה. // sec_prog – מה גיטי עושה עכשיו, מסמך אחד לכל משתמש (13.12.2026, lib/sec-prog.js; שרת בלבד – הכלל הסוגר בחוקים; נוסף לגיבוי 16.12.2026); // sec_kn – מאגר הידע העסקי של גיטי (7.12.2026, lib/sec-agent-kn.js; שרת בלבד – הכלל הסוגר בחוקים); // sec_actq – תור "לבד" של גיטי להוצאות/הכנסות שהמכשיר קולט (3.12.2026, שלב 7ב, lib/sec-agent-act.js; שרת בלבד – הכלל הסוגר בחוקים); // sec_job – משימות ברקע של גיטי (3.12.2026, lib/sec-agent-job.js; שרת בלבד – הכלל הסוגר בחוקים); // sec_mem – זיכרון אישי של גיטי לכל משתמש (2.12.2026, lib/sec-agent-mem.js; שרת בלבד – הכלל הסוגר בחוקים); // sec_mrq – בקשות מנהלים לעדכון האפליקציה (29.11.2026, secretary-mrq.js; שרת בלבד; תת-האוסף m = הודעות השיחה, ב-SEC_SUBS); // sec_form – טופס שהמזכירה ממלאת (29.11.2026, secretary-form.js; שרת בלבד; הקבצים ב-Storage זמניים ולא מגובים); // sec_fcard – כרטיס "פרטי עסק לטפסים" (29.11.2026, secretary-know.js; שרת בלבד; בנק וחתימה מגובים מוצפנים – שחזור דורש אותו SEC_SENS_KEY); // sec_crule – כללי לקוח של המזכירה (29.11.2026, secretary-th.js; שרת בלבד); // sec_th – תוכנית "תטפלי בזה" (29.11.2026, secretary-th.js; שרת בלבד); // sec_perm – הרשאות לכל מנהל (24.11.2026, lib/sec-perm.js; שרת בלבד); // sec_cmt – הצעות התחייבות, sec_cmtq – תור הזיהוי (24.11.2026, lib/sec-cmt.js; שרת בלבד); sec_learn (למידה ממיילים שנענו, בלי תוכן אישי) – שלב ב של המייל; sec_note – שלב 4; sec_snd (כרטיס שולח בווצאפ) – שלב 5; sec_clean (רשימות ניקוי ספאם), sec_gcal (מיפוי ליומן Google) – שלב 6; sec_mrule (כללים אישיים של מנהל), sec_mlog (יומן "נשלח לבד") – 15.11.2026. אסימוני Google (private/sec_g*) לא מגובים בכוונה: אחרי שחזור מחברים מחדש
const SEC_ROOT_COLLS = Object.freeze(['sec_route', 'sec_mailroute', 'sec_gk']); // טבלאות ניתוב בשורש (שרת בלבד, משותפות לכל העסקים); sec_gk – מאגר הידע הכללי של גיטי, משותף לכל העסקים (7.12.2026, lib/sec-agent-kn.js; שרת בלבד)

function cleanText(v, max) {
  return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, max + 1) : '';
}

// ---------- הגדרות ----------
// ברירת מחדל (אין מסמך): כל המנהלים; ניתוח עובדים ומידע רגיש – פעיל רק בעסק הפיילוט (לארג' פעמי, פ4), כבוי בכל עסק אחר (10.8)
function cfgOf(snap, bizId) {
  const d = snap && snap.exists ? snap.data() || {} : {};
  const obj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
  return {
    exists: !!(snap && snap.exists),
    mode: d.mode === 'main' ? 'main' : 'all',
    mainUid: typeof d.mainUid === 'string' ? d.mainUid : '',
    emp: typeof d.emp === 'boolean' ? d.emp : bizId === T.BIZ0,
    pay: obj(d.pay),
    sens: obj(d.sens), // שלב 3: הרשאה אישית למידע רגיש על עובדים (10.8 המלצה 2), לכל מנהל – מנהל־על קובע
    mgr: obj(d.mgr),
    mirror: d.mirror !== false,
    cfTh: typeof d.cfTh === 'number' && Number.isFinite(d.cfTh) ? d.cfTh : null,
    nr: obj(d.nr),
    // קצב הודעות לכל מנהל (10.3, 89): מנהל־על קובע לכל עסק; בלי הגדרה – ברירת המחדל
    rate: { hour: Number.isInteger(d.rate && d.rate.hour) ? d.rate.hour : RATE_HOUR, day: Number.isInteger(d.rate && d.rate.day) ? d.rate.day : RATE_DAY },
    // 15.11.2026 ("תגובה למזכירה"): כללים אישיים של מנהל – פעיל כברירת מחדל (החלטת בעל הפרויקט); learn:false במסמך = כבוי בעסק
    learn: d.learn !== false,
    hlp: require('./secretary-help')._core.enabled(d, bizId), // 28.12.2026: עזרה לצוות בווצאפ
    mrq: d.mrq === true, // 29.11.2026 (בקשות מנהלים, שלב 4): שיחות בירור עם מנהלים – כבוי כברירת מחדל (secretary-mrq.js)
    cmt: d.cmt === true, // 24.11.2026 (גיטי, סבב 3 חלק ב): זיהוי התחייבויות – כבוי כברירת מחדל (lib/sec-cmt.js)
    idn: require('./lib/sec-staff').idnOf(d, bizId), // 29.11.2026 (סבב שינוי 2): שם המזכירה / המזכירה של
    grp: GRP.allowedOf(d), // 23.11.2026: קבוצות פנימיות שפתוחות לגיטי (לתצוגה בלבד – הכלי וה-feed קוראים מחדש בכל קריאה)
    mailChat: d.mailChat === true, // 29.11.2026 (גיטי ↔ מייל): כלי המייל בשיחה – כבוי כברירת מחדל; רק מנהל־על מפעיל (secAdminSetCfg)
    ...STF.cfgFields(d), // 3.12.2026 (שלב 8): stf – "גיטי לעובדים" (כבוי כברירת מחדל), stc – הסכמה של כל עובד
    kn: d.kn === true, // 7.12.2026 (זיכרון משותף, שלב 3): ידע נלמד בתשובות – כבוי כברירת מחדל; רק מנהל־על משנה (שלב 4). פועל רק יחד עם agent
    ...AG.cfgFields(d), // 2.12.2026 (גיטי כסוכנת): agent (לכל העסק) / agentUids (רק למשתמשים האלה) – כבוי כברירת מחדל; ההחלטה רק ב-AG.agentOn
  };
}
const empDefault = (bizId) => bizId === T.BIZ0;
// 15.11.2026 (קול, תמונה וסרטון): ברירות מחדל וגבולות שהשרת אוכף (קול עד 300 שניות, סרטון עד 60). 0 = כבוי
const MEDIA_DEF = Object.freeze({ aud: 120, img: true, vid: 60 });
const MEDIA_MAX = Object.freeze({ aud: 300, vid: 60 });
function mediaOf(snap) {
  const d = snap && snap.exists ? snap.data() || {} : {};
  const sec = (v, max, def) => (Number.isInteger(v) && v >= 0 && v <= max ? v : def);
  return { aud: sec(d.aud, MEDIA_MAX.aud, MEDIA_DEF.aud), img: typeof d.img === 'boolean' ? d.img : MEDIA_DEF.img, vid: sec(d.vid, MEDIA_MAX.vid, MEDIA_DEF.vid) };
}

// 23.11.2026 (גיטי, סבב 2): תוצאה ביומן – res: 'ok'|'fail', why: סיבה קצרה (קוד, עד 60 תווים) – רק בפעולות שליחה / חשבוניות / ניסיונות חוזרים.
// נגזר כאן משם הפעולה (כל הקבצים כותבים דרך logData), או נשלח במפורש ב-extra.res / extra.why. רשומות ישנות – בלי השדות (האפליקציה מציגה "לא נרשמה").
const LOG_FAIL = new Set(['sendFail', 'waFail', 'waErr', 'invErr', 'mailErr', 'mailWorkErr', 'autoFail', 'watchFail', 'gConnectFail', 'mrFail', 'mrOff', 'outLimit']);
// תיקון סבב 2 (ליקוי 1): שליחה לבד לפי כלל אישי נרשמת גם כ-mailMrAuto/waMrAuto וגם כ-mrSend/mrFail (secretary-learn.js, באותה טרנזקציה עם sec_mlog).
// התוצאה רק על mrSend/mrFail/mrOff, כדי שכל שליחה תיספר פעם אחת. arSend – שליחת מסמך ללקוח (lib/ar-send.js)
const LOG_OK = new Set(['send', 'autoSend', 'mailSend', 'mailAuto', 'ordSend', 'ordCfm', 'mrSend', 'ordAuto', 'invOk', 'invAuto', 'arSend']);
const LOG_WHY = { waFail: 'retries', mrFail: 'send', mrOff: 'send-off', outLimit: 'limit', watchFail: 'watch' };
function logRes(act, extra) {
  const x = extra || {};
  const res = x.res === 'ok' || x.res === 'fail' ? x.res : LOG_FAIL.has(act) ? 'fail' : LOG_OK.has(act) ? 'ok' : '';
  if (!res) return null;
  let why = '';
  if (res === 'fail') {
    if (typeof x.why === 'string') why = x.why;
    else if (LOG_WHY[act]) why = LOG_WHY[act];
    else { const n = String(x.note || ''); why = n.includes(':') ? n.slice(n.lastIndexOf(':') + 1) : n; }
  }
  return { res, why: why.replace(/[^\w.+-]/g, '').slice(0, 60) };
}
function logData(by, who, act, extra) {
  const o = { t: Date.now(), by: String(by || ''), who, act: String(act).slice(0, 40), ch: 'app' };
  if (extra && extra.tgt) o.tgt = String(extra.tgt).slice(0, 128);
  if (extra && extra.note) o.note = String(extra.note).slice(0, 300);
  const r = logRes(o.act, extra);
  if (r) { o.res = r.res; if (r.why) o.why = r.why; }
  return o;
}

// ---------- שער ההרשאה של מנהל העסק (10.6) ----------
async function gate(request, opts) {
  const o = opts || {};
  const who = await requireStaff(request, { feature: 'secretary' });
  if (who.role !== 'manager') { if (o.staff === true) return STF.gate(who, { o, cfgOf, T, deny, pre }); throw deny('not-manager', 'המזכירה זמינה למנהלי העסק בלבד'); } // 3.12.2026 (שלב 8): עובד – רק בפונקציות שביקשו { staff: true }, ורק כשגיטי לעובדים דלוקה לו
  // requireStaff נותן למנהל־על גישה גם לעסק מושהה – כאן חוסמים גם אותו (2.2)
  if (who.biz.status !== 'active') throw deny('biz-suspended', 'החשבון מושהה – פנה לספק');
  const db = T.tdb();
  const [adm, cs] = await Promise.all([db.doc('admins/' + who.uid).get(), db.doc('sec_cfg/main').get()]);
  // מנהל־על שאינו מנהל של העסק – לא משתמש במזכירה של העסק (הוא קורא שיחות רק דרך secAdminReadChat, עם רישום)
  if (!adm.exists) throw deny('not-biz-admin', 'המזכירה זמינה למנהלי העסק בלבד');
  const cfg = cfgOf(cs, who.bizId);
  if (cfg.mode === 'main' && cfg.mainUid !== who.uid) throw deny('not-main-manager', 'בעסק הזה המזכירה זמינה רק למנהל הראשי');
  const me = cfg.mgr[who.uid] && typeof cfg.mgr[who.uid] === 'object' ? cfg.mgr[who.uid] : {};
  const consented = me.cv === CONSENT_VER;
  if (o.consent && !consented) throw pre('no-consent', 'צריך לאשר את תנאי השימוש במזכירה לפני שמתחילים');
  // מנהל עם הגבלת סניפים (admins/{uid}.br): נתוני כל העסק (המראה, נתוני ענן) לא נמסרים לו בצ'אט (החלטת המתאם, סבב 1)
  const brLimited = !who.superadmin && Array.isArray(adm.get('br'));
  // מידע רגיש (10.8): המתג העסקי (ניתוח עובדים ומידע רגיש) + הרשאה אישית של המנהל + בלי הגבלת סניפים
  const sensOn = cfg.emp === true && cfg.sens[who.uid] === true && !brLimited;
  const brs = brLimited ? adm.get('br').filter((b) => typeof b === 'string') : null; // שלב 13ב (סריקת חנות): הסניפים המותרים
  return { who, cfg, me, consented, db, brLimited, sensOn, brs, hasBr: Array.isArray(adm.get('br')) }; // hasBr – גם מנהל־על (secretary-learn: כללי מייל/ווצאפ)
}

// secState: מה האפליקציה צריכה כדי להציג כפתור, כרטיס, הסכמה ואשף. לא דורש הסכמה (כדי להציג את מסך ההסכמה).
async function secState(request) {
  inputObject(request);
  const g0 = await gate(request, { staff: true });
  if (g0.stf) return STF.stateOf(g0); // 3.12.2026 (שלב 8): עובד – רק הסכמה ומצב
  const { who, cfg, me, consented, sensOn, brLimited } = g0;
  const out = {
    ok: true, bizId: who.bizId, mode: cfg.mode, isMain: cfg.mode === 'main',
    consented, consentAt: consented && Number.isFinite(me.ca) ? me.ca : null, consentVer: CONSENT_VER,
    name: typeof me.nm === 'string' ? me.nm : '', addr: me.ad === 'f' ? 'f' : me.ad === 'm' ? 'm' : '', call: typeof me.call === 'string' ? me.call : '',
    pay: cfg.pay[who.uid] === true, emp: cfg.emp === true,
    sens: sensOn, we: me.we === 'accept' ? 'accept' : 'warn', // שלב 3: מידע רגיש; פגישה בשישי/שבת/חג (72)
    learn: cfg.learn, brLimited, // 15.11.2026: "תגובה למזכירה" – כללים אישיים (פעיל כברירת מחדל); מנהל עם הגבלת סניפים – בלי כללים על מייל/ווצאפ
    rows: [], // כרטיס הבית מתמלא בהדרגה (11): ממתינים / חשבוניות / תזכורות – נוספים רק בשלבים שבונים אותם
  };
  out.setupDone = !!(out.name && out.addr);
  if (!consented) out.consent = CONSENT;
  // שלב 2: מתג המראה (45), סף התזרים שאושר (51), אחוז ניצול בלבד (83) ומצב חיסכון (84). בלי סכומי עלות ובלי התקרה עצמה
  const db = T.tdb();
  const [use, cap, mir, un, med] = await Promise.all([db.doc('sec_cfg/use').get(), db.doc('sec_cfg/cap').get(), cfg.mirror ? db.doc('sec_mirror/fin').get() : null,
    consented ? db.collection(`sec_note/${who.uid}/n`).where('seen', '==', false).count().get() : null, db.doc('sec_cfg/media').get()]);
  out.media = mediaOf(med); // 15.11.2026: אילו כפתורי קול/תמונה/סרטון להציג ועד כמה שניות (רק הערכים, בלי עלות). השרת אוכף בכל מקרה
  const u = usageOf(use, capOf(cap), Date.now());
  // שלב 4: הגדרות ההתראות האישיות + מספר התראות שלא נקראו (שורה בכרטיס הבית – 11)
  out.nt = RM.ntOf(me); out.types = Object.fromEntries(Object.entries(RM.TYPES).map(([k, v]) => [k, v.l]));
  out.unseen = un ? un.data().count : 0;
  if (out.unseen) out.rows.push({ k: 'notes', t: out.unseen === 1 ? 'התראה חדשה אחת' : out.unseen + ' התראות חדשות' });
  // שלב 5: טיוטות ווצאפ שממתינות לאישור (שורה בכרטיס הבית – 11)
  const wp = consented ? (await db.collection('sec_draft').where('st', '==', 'pend').count().get()).data().count : 0;
  if (wp) out.rows.unshift({ k: 'wa', t: wp === 1 ? 'הודעת ווצאפ אחת ממתינה לתשובה' : wp + ' הודעות ווצאפ ממתינות לתשובה' });
  // 23.11.2026 (גיטי, סבב 3): קבוצות פנימיות – האם התוספת פעילה וכמה קבוצות פתוחות לגיטי (מרכז שליטה והגדרות). בלי שמות ובלי תוכן
  // n – רק קבוצות שעדיין קיימות (קבוצה שנמחקה ונשארה ברשימה לא נספרת). קריאה רק כשיש רשימה (עד 50 מסמכים)
  const grpOn = GRP.grpOn(who);
  out.grp = { on: grpOn, n: grpOn && cfg.grp.length ? (await GRP.allowedGroups(T.tdb(), cfg.grp)).length : 0, edit: !!who.superadmin }; // edit – רק מנהל־העל (24.11.2026, החלטה 5)
  out.idn = { nm: cfg.idn.nm, of: cfg.idn.of, def: !!cfg.idn.def, max: require('./lib/sec-staff').IDN_MAX, edit: !brLimited }; // 29.11.2026 (סבב שינוי 2): שם המזכירה לכל העסק
  out.cmt = { on: cfg.cmt, edit: !brLimited };
  out.hlp = { on: cfg.hlp, edit: !!who.superadmin }; // 28.12.2026: עזרה לצוות בווצאפ
  out.mrq = { on: cfg.mrq, edit: !!who.superadmin }; // 29.11.2026 (בקשות מנהלים, שלב 4): מתג עסקי, כמו cmt // 24.11.2026: זיהוי התחייבויות (מתג עסקי; מנהל עם הגבלת סניפים – צפייה בלבד)
  if (AG.agentOn(cfg, who.uid)) out.ad = true; // 16.12.2026: גיטי עוברת לעומק לבד – האפליקציה מסתירה את הכפתור "חשבי לעומק"
  if (AG.agentOn(cfg, who.uid)) out.stf = { on: cfg.stf === true, edit: !brLimited }; // 3.12.2026 (שלב 8): מתג "גיטי לעובדים" – רק כשגיטי החדשה דלוקה למנהל
  out.perm = PERM.stateOf(await PERM.readRec(db, who.uid)); // 24.11.2026 (סבב 4 חלק א): מסך "הרשאות" – ההגדרות של המנהל המחובר בלבד (sec_perm/{uid})
  { // "עצור הכל" (sec_cfg/wa.stop.on) – לכלל "לבד" שרץ במכשיר (התראות מהטלפון, sec-notif.js). קריאה אחת
    const ws = await db.doc('sec_cfg/wa').get();
    out.stop = !!(ws.exists && ws.get('stop') && ws.get('stop').on === true);
  }
  Object.assign(out, { mirror: cfg.mirror, mirrorAt: mir && mir.exists && Number.isInteger(mir.get('at')) ? mir.get('at') : null, cfTh: cfg.cfTh, pct: u.pct, saving: u.saving });
  return out;
}

async function secConsent(request) {
  const input = inputObject(request);
  const { who, consented, db, stf } = await gate(request, { staff: true });
  if (stf) { // 3.12.2026 (שלב 8): הסכמה של עובד – לנוסח של עובדים, ב-stc.<uid> (לא ב-mgr)
    if (input.ver !== STF.CONSENT_VER) throw bad('bad-consent-ver', 'נוסח התנאים התעדכן. פתחו את המסך מחדש ואשרו שוב.');
    if (input.ok !== true) throw bad('bad-consent', 'צריך לסמן אישור');
    if (consented) return { ok: true, ver: STF.CONSENT_VER, already: true };
    const t = Date.now(), b = db.batch();
    b.set(db.doc('sec_cfg/main'), { stc: { [who.uid]: { cv: STF.CONSENT_VER, ca: t } } }, { merge: true });
    // שלב 8ב (החלטה 28.2): לעובד – אף שורה ב-sec_log (מנהלים קוראים אותו), גם לא הסכמה / זיכרון / משימות / actDone. ההסכמה נשמרת ב-stc (עם התאריך)
    await b.commit();
    return { ok: true, ver: STF.CONSENT_VER, at: t };
  }
  if (input.ver !== CONSENT_VER) throw bad('bad-consent-ver', 'נוסח התנאים התעדכן. פתחו את המסך מחדש ואשרו שוב.');
  if (input.ok !== true) throw bad('bad-consent', 'צריך לסמן אישור');
  if (consented) return { ok: true, ver: CONSENT_VER, already: true };
  const t = Date.now();
  const b = db.batch();
  b.set(db.doc('sec_cfg/main'), { mgr: { [who.uid]: { cv: CONSENT_VER, ca: t } }, upd: t }, { merge: true });
  b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'consent', { note: CONSENT_VER }));
  await b.commit();
  return { ok: true, ver: CONSENT_VER, at: t };
}

// secSetup – אשף ההקמה הקצר של המנהל (107): 1. שם המזכירה, 2. אופן פנייה. אישי לכל מנהל (שיחה אישית – 2.3).
async function secSetup(request) {
  const input = inputObject(request);
  const { who, db } = await gate(request, { consent: true });
  const nm = cleanText(input.name, 30);
  if (!nm || nm.length > 30) throw bad('bad-name', 'שם המזכירה: עד 30 תווים');
  if (!['m', 'f'].includes(input.addr)) throw bad('bad-addr', 'בחרו אופן פנייה');
  const call = cleanText(input.call, 30);
  if (call.length > 30) throw bad('bad-call', 'איך לפנות אליך: עד 30 תווים');
  const t = Date.now();
  const b = db.batch();
  b.set(db.doc('sec_cfg/main'), { mgr: { [who.uid]: { nm, ad: input.addr, call } }, upd: t }, { merge: true });
  b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'setup'));
  await b.commit();
  return { ok: true, name: nm, addr: input.addr, call };
}

// =====================================================================================
// שלב 2: מראה הכספים, צ'אט עם כלים, ייעוץ (אפיון 5.2–5.5, 6.1–6.3, 9.3, 10.1, 10.3, 11.3)
// =====================================================================================
const DEFAULT_CAP_CENTS = 1000;   // בלי תקרה שנקבעה – 10$ לחודש כרשת ביטחון (הנחה; מנהל־על קובע – 82)
const DAY_CAP_DIV = 10;           // תקרה יומית = עשירית מהחודשית (11.3)
const CHAT_MAX = 2000;            // תווים בשאלה (10.3)
const FIN_MAX = 400000;           // גודל נתוני הכספים שמגיעים מהמכשיר (JSON)
const RATE_HOUR = 40, RATE_DAY = 200; // הודעות לכל מנהל (10.3; הנחה)
const MIRROR_HOUR = 40;           // עדכוני מראה לעסק בשעה (האפליקציה שולחת לכל היותר פעם ב-3 דקות)
// שמירה מראש במונה לפני הקריאה למודל (11.3), מילי־סנט: העלות המרבית האפשרית – MAX_ROUNDS סבבים, כל אחד עד 20,000 טוקנים נכנסים
// ועד מגבלת הפלט של המודל (2,048 מהיר / 8,192 איכותי). מחושב לפי המחירים שבהגדרות (sec-ai.js)
const MAX_IN_ROUND = 20000;
// 2.12.2026 (גיטי כסוכנת, שלב 1): n – מספר הסבבים שבתוקף בתור (ברירת מחדל 5, כמו קודם); think – תקציב החשיבה של המודל המהיר.
// כל סבב: עד מגבלת הפלט + תקציב החשיבה (maxOutputTokens גדל בתקציב, והחשיבה נספרת שוב – הנחה שמרנית: לא מאומת אם היא בתוך maxOutputTokens)
const outMaxOf = (tier, think) => (tier === 'deep' ? 8192 : 2048 + 2 * (Number.isInteger(think) && think > 0 ? Math.min(think, 4096) : 0));
const reserveOf = (tier, n, think) => { const k = Number.isInteger(n) && n > 0 ? n : 5; return AI.costMc(tier, { in: k * MAX_IN_ROUND, out: k * outMaxOf(tier, think) }); };
// 2.12.2026 (גיטי כסוכנת, שלב 5): כשהדגל דלוק (mc מספר) – + הטוקנים של בלוק הזיכרון בכל סבב (lib/sec-agent-mem.js). undefined (כבוי) נשאר undefined – השמירה מראש כמו קודם
const withMem = (mc, tier, n) => (Number.isFinite(mc) ? mc + MEM.reserveMc(tier, n) : undefined);
// 7.12.2026 (זיכרון משותף, שלב 3): הדגל kn דלוק – + בלוק הידע הנלמד בכל סבב. כבוי – mc כמו שהוא (השמירה מראש בדיוק כמו קודם)
const withKn = (mc, on, tier, n) => (on && Number.isFinite(mc) ? mc + KU().reserve(tier, n) : mc);
const KU = () => require('./lib/sec-agent-kn-use');
const STALE_MS = 3 * 864e5;       // מראה ישן מ-3 ימים – אומרים ומתריעים (44)
const HIST = 10;                  // הודעות קודמות שנשלחות למודל
const MAX_ROUNDS = 5, MAX_CALLS = 4;
// 1.12.2026 (סבב 2): סבב הצלה אחד כשהמודל לא כתב תשובה (mode:'empty')
const EMPTY_DATA = 'חשוב: הכלים כבר החזירו את הנתונים שבהיסטוריה. עני עכשיו במילים, בקצרה (עד 8 שורות), רק ממה שנאסף. רשימה ארוכה – כמה נמצאו, מאילו קטגוריות, ודוגמאות ספורות; את הרשימה המלאה אפשר להציע כקובץ. אל תפעילי כלים נוספים.';
const EMPTY_LONG = 'חשוב: התשובה הקודמת נחתכה כי הייתה ארוכה מדי. עני שוב, בקצרה מאוד (עד 8 שורות).';
// 1.12.2026 (תיקון "שירות ה-AI לא ענה בזמן"): זמנים של תור שיחה, במילי־שניות. אובייקט – כדי שהבדיקה תוכל לקצר.
//   call – תקרה לקריאה אחת למודל; budget – אחרי זה לא מפעילים עוד סבב כלים, אלא עונים בקצרה ממה שנאסף;
//   hard – אף קריאה לא נמשכת מעבר לזה מתחילת התור (זמן הפונקציה 180 שניות); fallback – תקרה לתשובה הקצרה במודל המהיר
const CHAT_T = { big: 80000, /* 16.12.2026: סבב עם פלט מוגדל (AG.OUT_BIG) – קובץ ארוך לוקח יותר זמן */ call: 45000, budget: 120000, hard: 165000, fallback: 30000 };
const isTimeout = (e) => !!e && (e.code === 'deadline-exceeded' || (e.details && e.details.reason === 'ai-timeout'));
// תוצאות כלים מקוצרות לתשובה הקצרה (אחרי חריגת זמן): שדות פשוטים, מחרוזות עד 300 תווים, רשימות עד 10, עומק 3
function compactData(v, dep) {
  if (v === null || typeof v !== 'object') return typeof v === 'string' ? v.slice(0, 300) : v;
  if ((dep || 0) >= 3) return Array.isArray(v) ? '[' + v.length + ']' : '{…}';
  if (Array.isArray(v)) return v.slice(0, 10).map((x) => compactData(x, (dep || 0) + 1)).concat(v.length > 10 ? ['(ועוד ' + (v.length - 10) + ')'] : []);
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = compactData(x, (dep || 0) + 1);
  return o;
}
const compactTurns = (turns) => turns.map((t) => (t.role === 'res' ? { role: 'res', results: t.results.map((r) => ({ name: r.name, data: compactData(r.data, 0) })) } : t));
const jsonBytes = (v) => { try { return Buffer.byteLength(JSON.stringify(v), 'utf8'); } catch (e) { return -1; } };

const monthKey = (ms) => dayKey(ms).slice(0, 7);
const hourKey = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 13);
const capOf = (snap) => (snap && snap.exists && Number.isInteger(snap.get('capCents')) ? snap.get('capCents') : DEFAULT_CAP_CENTS);
function usageOf(snap, capCents, now) {
  const d = snap && snap.exists ? snap.data() || {} : {};
  const m = monthKey(now), day = dayKey(now);
  const mc = d.m === m && Number.isFinite(d.mc) ? d.mc : 0, dmc = d.d === day && Number.isFinite(d.dmc) ? d.dmc : 0;
  const capMc = capCents * 1000;
  const saving = capMc <= 0 || mc >= capMc ? 'month' : dmc >= capMc / DAY_CAP_DIV ? 'day' : '';
  return { m, day, mc, dmc, capMc, pct: capMc > 0 ? Math.min(100, Math.floor((mc / capMc) * 100)) : 100, saving };
}

// מונה: קצב לכל מנהל + עלות (שמירה מראש). reserve=false – רק קצב (תשובה שלא עולה כסף)
// maxMc (אופציונלי, 15.11.2026 – סרטון): גודל השמירה מראש במקום reserveOf(tier). קריאות קיימות – בלי שינוי
async function meter(db, uid, tier, reserve, rate, maxMc) {
  const RL = rate || { hour: RATE_HOUR, day: RATE_DAY };
  const now = Date.now();
  const useRef = db.doc('sec_cfg/use');
  return db.runTransaction(async (tx) => {
    const [us, cs] = await Promise.all([tx.get(useRef), tx.get(db.doc('sec_cfg/cap'))]);
    const u = usageOf(us, capOf(cs), now);
    const d = us.exists ? us.data() || {} : {};
    const r0 = d.r && typeof d.r === 'object' && d.r[uid] && typeof d.r[uid] === 'object' ? d.r[uid] : {};
    const h = hourKey(now);
    const r = { h, n: r0.h === h ? (r0.n || 0) : 0, d: u.day, dn: r0.d === u.day ? (r0.dn || 0) : 0 };
    if (r.n >= RL.hour || r.dn >= RL.day) throw new HttpsError('resource-exhausted', 'יותר מדי הודעות בזמן קצר. נסו שוב מאוחר יותר.', { reason: 'rate-limit' });
    r.n++; r.dn++;
    const upd = { m: u.m, mc: u.mc, d: u.day, dmc: u.dmc, r: Object.assign({}, d.r && typeof d.r === 'object' ? d.r : {}, { [uid]: r }) };
    let reserved = 0, low = '';
    if (reserve && !u.saving) {
      // מה שנשאר מהתקרה (החודשית והיומית). "חשבי לעומק" רק כשנשאר מספיק לעלות המרבית; מהיר – עד מה שנשאר
      const left = Math.min(u.capMc - u.mc, u.capMc / DAY_CAP_DIV - u.dmc);
      const max = Number.isInteger(maxMc) && maxMc > 0 ? maxMc : reserveOf(tier);
      if (tier === 'deep' && left < max) throw new HttpsError('resource-exhausted', 'לא נשאר מספיק מתקרת השימוש ל"חשבי לעומק". אפשר לשאול שאלה רגילה.', { reason: 'deep-over-cap' });
      reserved = Math.max(1, Math.min(max, Math.floor(left)));
      upd.mc += reserved; upd.dmc += reserved;
      low = u.capMc - u.mc <= u.capMc / DAY_CAP_DIV - u.dmc ? 'month' : 'day'; // 2.12.2026: איזו תקרה קרובה יותר (לגיטי כסוכנת – יתרה קטנה מסבב אחד)
    }
    tx.set(useRef, upd, { merge: true });
    return { saving: reserve ? u.saving : '', reserved, m: u.m, day: u.day, capMc: u.capMc, low };
  });
}
// 16.12.2026: מעבר למודל האיכותי באמצע תור – הגדלת השמירה מראש ל-want, או למה שנשאר בתקרות, ורק אם זה לפחות need. אין מקום – false, והתור ממשיך במהיר
async function topUp(db, mt, need, want) {
  if (mt.reserved >= want) return true;
  const useRef = db.doc('sec_cfg/use');
  const add = await db.runTransaction(async (tx) => {
    const [us, cs] = await Promise.all([tx.get(useRef), tx.get(db.doc('sec_cfg/cap'))]);
    const u = usageOf(us, capOf(cs), Date.now());
    if (u.m !== mt.m || u.day !== mt.day) return -1; // התחלף יום / חודש באמצע התור
    const a = Math.min(want - mt.reserved, Math.floor(Math.min(u.capMc - u.mc, u.capMc / DAY_CAP_DIV - u.dmc)));
    if (a <= 0 || mt.reserved + a < need) return -1;
    tx.set(useRef, { m: u.m, mc: u.mc + a, d: u.day, dmc: u.dmc + a }, { merge: true });
    return a;
  });
  if (add < 0) return false;
  mt.reserved += add;
  return true;
}
// אחרי הקריאה: מעדכנים לעלות בפועל (delta יכול להיות שלילי). התראה ב-80% וב-100% – פעם בחודש, ביומן (התראת push – שלב 4)
async function settle(db, uid, mt, delta, deep) {
  // שלב 8ב (החלטה 28.2): הודעה של עובד – uid '_stf' (כמו '_job' / '_mem'), כדי ששורת cap80 / cap100 ביומן לא תישא את ה-uid שלו. המונה – אותו מונה של העסק
  const useRef = db.doc('sec_cfg/use');
  const res = await db.runTransaction(async (tx) => {
    const us = await tx.get(useRef);
    const d = us.exists ? us.data() || {} : {};
    const upd = {};
    let mc = d.mc || 0;
    if (d.m === mt.m) { mc = Math.max(0, mc + delta); upd.mc = mc; }
    if (d.d === mt.day) upd.dmc = Math.max(0, (d.dmc || 0) + delta);
    const pct = mt.capMc > 0 ? Math.min(100, Math.floor((mc / mt.capMc) * 100)) : 100;
    const ev = [];
    if (pct >= 80 && d.w80 !== mt.m) { upd.w80 = mt.m; ev.push('cap80'); }
    if (pct >= 100 && d.w100 !== mt.m) { upd.w100 = mt.m; ev.push('cap100'); }
    if (Object.keys(upd).length) tx.update(useRef, upd);
    tx.set(db.doc('sec_usage/' + mt.m), { msgs: FieldValue.increment(1), deep: FieldValue.increment(deep ? 1 : 0), pct, saving: pct >= 100, upd: Date.now() }, { merge: true });
    for (const e of ev) tx.set(db.collection('sec_log').doc(), logData(uid, 'auto', e, { note: pct + '%' }));
    return { pct, saving: pct >= 100 };
  });
  return res;
}

function parseJ(s) { try { return typeof s === 'string' && s.length <= FIN_MAX ? JSON.parse(s) : null; } catch (e) { return null; } }
function finSize(x) { try { return Buffer.byteLength(JSON.stringify(x), 'utf8'); } catch (e) { return Infinity; } }
function readFin(x, o) {
  if (finSize(x) > FIN_MAX) throw bad('fin-too-big', 'נתוני הכספים גדולים מדי');
  const f = ST.cleanFin(x, o); // o.notes – רק בצ'אט עם sensOn; במראה – הערות העובדים נזרקות
  if (!f) throw bad('bad-fin', 'נתוני הכספים לא תקינים');
  if (f.at > Date.now() + 10 * 60000) f.at = Date.now(); // שעון מכשיר שקדים – לא "נכון ל" עתידי
  return f;
}

// secMirrorPut({ fin }) – האפליקציה של המנהל אחרי שמירה (43). מראה כבוי (45) = נדחה. עובד/עסק אחר – נחסמים ב-gate
async function secMirrorPut(request) {
  const input = inputObject(request);
  const { who, cfg, db, brLimited } = await gate(request, { consent: true });
  if (!cfg.mirror) throw pre('mirror-off', 'מראה הכספים כבוי בהגדרות');
  if (brLimited) throw deny('branch-limited', 'מנהל עם הגבלת סניפים לא מעדכן את מראה הכספים (הנתונים במכשיר שלו חלקיים)');
  const fin = readFin(input.fin);
  const now = Date.now();
  const useRef = db.doc('sec_cfg/use');
  await db.runTransaction(async (tx) => {
    const us = await tx.get(useRef);
    const mp = us.exists && us.get('mp') && typeof us.get('mp') === 'object' ? us.get('mp') : {};
    const h = hourKey(now), n = mp.h === h ? (mp.n || 0) : 0;
    if (n >= MIRROR_HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי עדכונים בשעה', { reason: 'rate-limit' });
    tx.set(useRef, { mp: { h, n: n + 1 } }, { merge: true });
    const pay = fin.pay; delete fin.pay;
    delete fin.rec; // פעולות אחרונות – רק לשיחה מהמכשיר, לא נשמרות במראה
    // נשמר כמחרוזת JSON (ב-Firestore אין מערך בתוך מערך), כמו התצוגות לעובדים (wv)
    tx.set(db.doc('sec_mirror/fin'), { v: 1, data: JSON.stringify(fin), at: now, devAt: fin.at, by: who.uid });
    if (pay) tx.set(db.doc('sec_mirror/pay'), { data: JSON.stringify(pay), at: now, by: who.uid });
  });
  return { ok: true, at: now };
}

// 29.11.2026 (גיטי ↔ מייל): האם הפעולה של כרטיס מייל באמת קרתה (נקרא בתוך הטרנזקציה של mlCard). mlo – פתיחה בטלפון, אין מה לבדוק בשרת
const MLT = require('./lib/sec-mail-tools');
async function mlDone(tx, db, who, c) {
  const okId = (v, re) => typeof v === 'string' && re.test(v);
  if (c.k === 'mls' || c.k === 'mlnew') {
    const id = c.k === 'mls' ? c.mail : c.did;
    if (!okId(id, c.k === 'mls' ? /^g[0-9a-f]{40}$/ : /^n[0-9a-f]{20}$/)) return false;
    const ds = await tx.get(db.doc('sec_draft/' + id));
    return ds.exists && ds.get('st') === 'sent' && typeof c.sid === 'string' && ds.get('sid') === c.sid;
  }
  if (c.k === 'mlb') { const bs = await tx.get(db.doc('sec_cfg/mail_blk')); return bs.exists && Array.isArray(bs.get('L')) && bs.get('L').some((x) => x && x.a === c.addr); }
  if (c.k === 'mlcl') {
    if (!okId(c.list, /^[A-Za-z0-9_-]{1,80}$/)) return false;
    const ls = await tx.get(db.doc('sec_clean/' + c.list));
    return ls.exists && ls.get('okBy') === who.uid && (Number(ls.get('trashed')) > 0 || ls.get('st') === 'done');
  }
  if (c.k === 'mldel') { if (!okId(c.mail, /^g[0-9a-f]{40}$/)) return false; const is = await tx.get(db.doc('sec_in/' + c.mail)); return is.exists && is.get('trash') === true; }
  return c.k === 'mlo';
}
// secPrefs – הגדרות של מנהל העסק: מתג המראה (45), אישור סף התזרים (51), "לא רלוונטי" לרעיון (56)
const NR_DAYS = 90, NR_MAX = 200, PREFS_HOUR = 30;
const CMT_ACT_MS = 10 * 60000; // תפיסת הצעת התחייבות (claim) בתוקף 10 דקות – אחר כך מנהל אחר יכול לתפוס / לדחות
async function secPrefs(request) {
  const input = inputObject(request);
  const { who, cfg, me, db, brLimited } = await gate(request, { consent: true, staff: true });
  const t = Date.now();
  // שלב 8ב (החלטה 28.2): ops של עובד (זיכרון, משימות, actDone) לא כותבים ל-sec_log – התנאי who.role === 'manager' בשורות היומן שלהם
  if (who.role !== 'manager' && !STF.opsFor(who).includes(input.op)) throw deny('not-manager', 'המזכירה זמינה למנהלי העסק בלבד'); // 3.12.2026 (שלב 8): עובד – רק ops מהרשימה הסגורה, כולם על who.uid
  if (input.op === 'stfUse' && brLimited) throw deny('branch-limited', 'מנהל עם הגבלת סניפים לא רואה את הניצול של העובדים'); // תיקון סבב 1 (שלב 8): כמו stfOn
  if (input.op === 'stfUse') return Object.assign({ ok: true }, await STF.useOf(db, monthKey(t), capOf(await db.doc('sec_cfg/cap').get()))); // 3.12.2026 (שלב 8): ניצול לכל עובד – למנהל, קריאה בלבד, מספרים בלבד
  if (input.op === 'jobList') return require('./lib/sec-agent-job').list(db, who.uid, AG.agentOn(cfg, who.uid)); // 3.12.2026 (שלב 6, החלטה 19): משימות ברקע – קריאה בלבד, רק של המשתמש עצמו (לפני מונה השינויים)
  if (input.op === 'memList') return MEM.list(db, who.uid, AG.agentOn(cfg, who.uid)); // 2.12.2026 (שלב 5): "מה גיטי זוכרת" – קריאה בלבד, רק של המשתמש עצמו (לפני מונה השינויים)
  if (require('./lib/sec-agent-act').QPRE.includes(input.op)) return Object.assign({ ok: true }, await require('./lib/sec-agent-act').qpre(db, who.uid, input, AG.agentOn(cfg, who.uid), t, (tx, act, tgt) => tx.set(db.collection('sec_log').doc(), logData(who.uid, 'auto', act, { tgt })))); // 3.12.2026 (שלב 7ב, תיקון סבב 1, ליקוי 1): תור "לבד" – בדיקה / קליטה במכשיר, לפני מונה השינויים ובלי כתיבה ל-sec_cfg/use; ביומן רק כשהמצב משתנה
  // 24.11.2026 (גיטי, סבב 4 חלק א; תיקון סבב 1, ליקוי 3): "אסור" במסך ההרשאות של המנהל הזה – נבדק לפני שנוצר משהו, ונרשם ביומן (permBlock):
  //   tkCard st:'chk' – בדיקה מקדימה שהאפליקציה עושה לפני שהיא יוצרת את המשימה מכרטיס בשיחה (בלי מונה הקצב); cmt claim – לפני יצירה מהתחייבות;
  //   tkCard/cmt st:'ok' – שוב, כהגנה. תזכורת מכרטיס נחסמת גם ב-secCal op:'add' (secretary-know.js) לפני הכתיבה
  let permTy = input.op === 'tkCard' && ['chk', 'ok'].includes(input.st) ? (input.kind === 'rem' ? 'rem' : 'task') : input.op === 'cmt' && ['claim', 'ok'].includes(input.st) ? 'cmt' : input.op === 'ordDraft' ? 'ord' : '';
  // 24.11.2026 (גיטי סבב 4 חלק ב): טיוטת הזמנה מספק נשמרת כהצעה ב-sec_cmt (ch:'ord') – אותו מנגנון אישור; ההרשאה שלה היא "הזמנה מספק" (תמיד באישור), ו"עצור הכל" גובר
  if (permTy === 'cmt' && typeof input.cid === 'string' && /^cm[0-9a-f]{16}$/.test(input.cid)) { const c0 = await db.doc('sec_cmt/' + input.cid).get(); if (c0.exists && c0.get('ch') === 'ord') permTy = 'ord'; }
  if (permTy && PERM.decide(await PERM.readRec(db, who.uid), permTy).d === 'deny') {
    await db.collection('sec_log').doc().set(logData(who.uid, 'mgr', 'permBlock', { tgt: permTy, note: input.op + ':' + (input.st || '') }));
    throw deny('perm-deny', 'לפי מסך ההרשאות שלך גיטי לא רשאית ' + ({ task: 'ליצור משימות', rem: 'לקבוע תזכורות', cmt: 'לאשר התחייבויות', ord: 'להכין הזמנות מספקים' }[permTy]) + '. לא נוצר כלום. אפשר לשנות בהגדרות המזכירה ← הרשאות.');
  }
  if (permTy === 'ord' && input.st !== 'no') {
    const ws = await db.doc('sec_cfg/wa').get();
    if (ws.exists && ws.get('stop') && ws.get('stop').on === true) {
      await db.collection('sec_log').doc().set(logData(who.uid, 'mgr', 'permBlock', { tgt: 'ord', note: 'stop:' + input.op + ':' + (input.st || '') }));
      throw pre('stopped', '"עצור הכל" פעיל – גיטי לא מכינה הזמנות מספקים עכשיו. לא נוצר כלום.');
    }
  }
  // תיקון בדיקה (ליקוי 1): אישור "לבד" (auto:true – כרטיס auto, או תשובה "לבד" לשאלה הראשונה) נעצר ב"עצור הכל" כאן, בשרת, לפני היצירה.
  // לחיצה ידנית (בלי auto) – לא נעצרת, כמו בכל המזכירה (החלטה 31)
  if (input.op === 'tkCard' && input.st === 'chk' && input.auto === true) {
    if (PERM.stopBlocks(input, await db.doc('sec_cfg/wa').get())) {
      await db.collection('sec_log').doc().set(logData(who.uid, 'auto', 'autoStopped', { tgt: input.kind === 'rem' ? 'rem' : 'task', note: 'tkCard' }));
      throw pre('stopped', '"עצור הכל" פעיל – גיטי לא מבצעת לבד. אפשר לאשר את הכרטיס בלחיצה.');
    }
  }
  if (input.op === 'tkCard' && input.st === 'chk') return { ok: true };
  if (input.op === 'attGet') { // קריאה בלבד – לפני מונה השינויים (PREFS_HOUR)
    // סבב 2 (החלטת בעל העסק): קובץ שגיטי הכינה (sec_att בתוך העסק) – לתצוגה בכרטיס "הצגה" בשיחה. רק מי שהכין (by), בתוקף, PDF
    const id = typeof input.id === 'string' && MLT.ATT_RE.test(input.id) ? input.id : '';
    if (!id) throw bad('bad-id', 'מזהה לא תקין');
    const s = await db.doc('sec_att/' + id).get();
    if (!s.exists) throw pre('att-missing', 'הקובץ כבר לא זמין (קבצים נשמרים 7 ימים). בקשו מגיטי להכין אותו מחדש.');
    if (s.get('by') !== who.uid) throw deny('not-yours', 'רק מי שביקש את הקובץ יכול לראות אותו');
    const buf = s.get('data');
    // 2.12.2026 (גיטי כסוכנת, שלב 4): גם xlsx (makeDocument). mime מהרשימה הסגורה; רשומה ישנה בלי mime – PDF; ערך אחר – כמו קודם (לא זמין)
    const mm = s.get('mime'), mime = mm === undefined || mm === null ? 'application/pdf' : require('./lib/sec-prod-tools').ATT_MIMES.includes(mm) ? mm : '';
    if (!(Number(s.get('exp')) > t) || !mime || !Buffer.isBuffer(buf) || !buf.length) throw pre('att-missing', 'הקובץ כבר לא זמין (קבצים נשמרים 7 ימים). בקשו מגיטי להכין אותו מחדש.');
    return { ok: true, fn: String(s.get('fn') || (mime === 'application/pdf' ? 'file.pdf' : 'file.xlsx')), mime, b64: buf.toString('base64') };
  }
  // קצב (10.3): כל שינוי נרשם ביומן שאי אפשר למחוק – עד PREFS_HOUR שינויים בשעה לכל מנהל. תפיסת הצעת התחייבות (cmt claim) – לא נרשמת ולא נספרת
  if (!(input.op === 'cmt' && input.st === 'claim')) await db.runTransaction(async (tx) => {
    const ref = db.doc('sec_cfg/use');
    const us = await tx.get(ref);
    const pp = us.exists && us.get('pp') && typeof us.get('pp') === 'object' && us.get('pp')[who.uid] ? us.get('pp')[who.uid] : {};
    const h = hourKey(t), n = pp.h === h ? (pp.n || 0) : 0;
    if (n >= PREFS_HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי שינויים בזמן קצר. נסו שוב בעוד שעה.', { reason: 'rate-limit' });
    tx.set(ref, { pp: { [who.uid]: { h, n: n + 1 } } }, { merge: true });
  });
  const b = db.batch();
  const main = db.doc('sec_cfg/main');
  let out;
  if (input.op === 'mirror') {
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    b.set(main, { mirror: input.on, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'mirror', { note: input.on ? 'on' : 'off' }));
    out = { mirror: input.on };
  } else if (input.op === 'threshold') {
    const a = input.amount;
    if (a !== null && !(typeof a === 'number' && Number.isFinite(a) && a >= 0 && a <= 1e8)) throw bad('bad-amount', 'סף לא תקין');
    b.set(main, { cfTh: a === null ? FieldValue.delete() : Math.round(a), upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'threshold', { note: a === null ? 'none' : String(Math.round(a)) }));
    out = { cfTh: a === null ? null : Math.round(a) };
  } else if (input.op === 'notRelevant') {
    const k = typeof input.key === 'string' ? input.key : '';
    // שם שדה ב-Firestore: בלי תווי בקרה, בלי "__x__" (שמור), בלי נקודה/לוכסן/סוגריים (נתיב)
    if (!k || k.length > 120 || /[\u0000-\u001f.\/\[\]`*~]/.test(k) || /^__.*__$/.test(k)) throw bad('bad-key', 'מפתח לא תקין');
    const nr = {};
    for (const [x, v] of Object.entries(cfg.nr)) if (Number.isInteger(v) && v > t) nr[x] = v; // ניקוי פגי תוקף
    nr[k] = t + NR_DAYS * 864e5;
    const keep = Object.entries(nr).sort((x, y) => y[1] - x[1]).slice(0, NR_MAX);
    b.update(main, { nr: Object.fromEntries(keep), upd: t });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'notRelevant', { note: k }));
    out = { key: k, until: nr[k] };
  } else if (input.op === 'calWe') {
    // פגישה בשישי, בשבת או בחג (72): 'warn' – להזהיר ולהציע יום אחר (ברירת מחדל), 'accept' – לקבל בלי הערה. אישי לכל מנהל
    if (!['warn', 'accept'].includes(input.v)) throw bad('bad-input', 'ערך לא תקין');
    b.set(main, { mgr: { [who.uid]: { we: input.v } }, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'calWe', { note: input.v }));
    out = { we: input.v };
  } else if (input.op === 'notify') {
    // שלב 4: דוח שבועי/חודשי – יום ושעה (67), תקציר יומי (69, כבוי), שעות שקטות (74), חזרות (76), מתג לכל סוג תזכורת (77). אישי לכל מנהל
    let nt;
    try { nt = RM.readNt(input.nt && typeof input.nt === 'object' && !Array.isArray(input.nt) ? input.nt : {}, RM.ntOf(me)); } catch (e) { if (e && e.badNt) throw bad('bad-input', 'הגדרה לא תקינה'); throw e; }
    b.set(main, { mgr: { [who.uid]: { nt } }, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'notify', { note: 'wd=' + nt.wd + ',wh=' + nt.wh + ',mh=' + nt.mh + ',dg=' + (nt.dg ? 1 : 0) + ',q=' + (nt.q.on ? nt.q.f + '-' + nt.q.t : 'off') + ',reps=' + nt.reps }));
    out = { nt, warn: RM.wkWarn(nt.wd) };
  } else if (input.op === 'tkCard') {
    // 23.11.2026 (גיטי, החלטה 3): כרטיס "משימה / תזכורת" מהשיחה (proposeTask, k:'tkp') הוכרע. היצירה עצמה נעשתה במנגנון הקיים –
    // משימה: האפליקציה כותבת ל-tasks/sec<cid> לפי החוקים; תזכורת: secCal op:'add' rem:true. כאן רק בודקים שהיא באמת נוצרה ע"י המנהל הזה,
    // מסמנים את הכרטיס בהודעה ורושמים ביומן. ביטול – סימון ורישום בלבד
    const mid = typeof input.mid === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(input.mid) ? input.mid : null;
    const cid = typeof input.cid === 'string' && /^tp[0-9a-f]{16}$/.test(input.cid) ? input.cid : null;
    if (!mid || !cid || !['ok', 'no'].includes(input.st)) throw bad('bad-input', 'ערך לא תקין');
    // תיקון סבב 2 (הערות אבטחה 1–2): גם התזכורת חייבת להיות זו שנוצרה מהכרטיס הזה (sec<cid>, secCal add עם cid) – לא כל תזכורת של המנהל.
    // הסוג – מה שהמנהל בחר בכרטיס (אפשר לשנות בעריכה), ונבדק מול מה שבאמת קיים במזהה של הכרטיס.
    // הקריאה, הסימון והרישום ביומן – בטרנזקציה אחת (שתי לחיצות בו-זמנית לא רושמות שורה כפולה)
    const mRef = db.doc(`sec_chat/${who.uid}/m/${mid}`);
    const r = await db.runTransaction(async (tx) => {
      let mlTask = '';
      const ms = await tx.get(mRef);
      const cards = ms.exists && Array.isArray(ms.get('cards')) ? ms.get('cards') : [];
      const c = cards.find((x) => x && x.k === 'tkp' && x.id === cid);
      if (!c) throw pre('not-found', 'הכרטיס לא נמצא');
      if (c.st) return { st: c.st, already: true };
      const kind = input.st === 'ok' ? (input.kind === 'rem' ? 'rem' : 'task') : c.kind === 'rem' ? 'rem' : 'task';
      let ref = '', patch;
      if (input.st === 'ok') {
        ref = 'sec' + cid;
        if (kind === 'task') {
          const ts = await tx.get(db.doc('tasks/' + ref));
          if (!ts.exists || ts.get('owner') !== who.uid) throw pre('not-done', 'המשימה לא נמצאה');
          // 29.11.2026 (גיטי ↔ מייל): משימה מכרטיס שהוצע על מייל – הקישור למייל (ml) נכתב כאן, בשרת (האפליקציה לא כותבת ml למשימה)
          if (typeof c.ml === 'string' && /^g[0-9a-f]{40}$/.test(c.ml) && ts.get('ml') !== c.ml) mlTask = c.ml;
        } else {
          const cs = await tx.get(db.doc('sec_cal/' + ref));
          if (!cs.exists || cs.get('by') !== who.uid || cs.get('rem') !== true) throw pre('not-done', 'התזכורת לא נמצאה');
        }
        patch = { st: 'ok', ref, kind };
      } else patch = { st: 'no' };
      let hit = false;
      if (mlTask) tx.update(db.doc('tasks/' + ref), { ml: mlTask });
      tx.update(mRef, { cards: cards.map((x) => (x && x.id === cid && !x.st && !hit ? ((hit = true), Object.assign({}, x, patch, { stAt: Date.now() })) : x)) });
      tx.set(db.collection('sec_log').doc(), input.st === 'ok' ? logData(who.uid, 'mgr', 'tkpOk', { tgt: ref, note: kind + (mlTask ? ':ml' : '') }) : logData(who.uid, 'mgr', 'tkpNo', { tgt: mid, note: kind }));
      return { st: input.st, ref };
    });
    if (r.already) return { ok: true, st: r.st, already: true };
    out = { st: r.st, ref: r.ref };
  } else if (input.op === 'mlCard') {
    // 29.11.2026 (גיטי ↔ מייל): כרטיס פעולה במייל מהשיחה (mls / mlnew / mlb / mlcl / mldel / mlo) הוכרע. הפעולה עצמה נעשתה בלחיצה במנגנון הקיים
    // (secMailSend, secMail blkAdd / cleanOk / trash; פתיחת קישור – בטלפון). כאן רק בודקים שהיא באמת קרתה, מסמנים את הכרטיס ורושמים ביומן – בטרנזקציה אחת
    const mid = typeof input.mid === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(input.mid) ? input.mid : null;
    const cid = typeof input.cid === 'string' && /^ml[0-9a-f]{16}$/.test(input.cid) ? input.cid : null;
    if (!mid || !cid || !['ok', 'no'].includes(input.st)) throw bad('bad-input', 'ערך לא תקין');
    const mRef = db.doc(`sec_chat/${who.uid}/m/${mid}`);
    const r = await db.runTransaction(async (tx) => {
      const ms = await tx.get(mRef);
      const cards = ms.exists && Array.isArray(ms.get('cards')) ? ms.get('cards') : [];
      const c = cards.find((x) => x && MLT.MAIL_CARDS.includes(x.k) && x.id === cid);
      if (!c) throw pre('not-found', 'הכרטיס לא נמצא');
      if (c.st) return { st: c.st, already: true };
      if (input.st === 'ok' && !(await mlDone(tx, db, who, c))) throw pre('not-done', 'הפעולה עוד לא בוצעה');
      let hit = false;
      tx.update(mRef, { cards: cards.map((x) => (x && x.id === cid && !x.st && !hit ? ((hit = true), Object.assign({}, x, { st: input.st, stAt: Date.now() })) : x)) });
      tx.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.st === 'ok' ? 'mlCardOk' : 'mlCardNo', { tgt: String(c.mail || c.did || c.list || mid).slice(0, 80), note: c.k + (c.dom ? ':' + String(c.dom).slice(0, 60) : '') }));
      return { st: input.st };
    });
    if (r.already) return { ok: true, st: r.st, already: true };
    out = { st: r.st };
  } else if (input.op === 'grp') {
    // 23.11.2026 (גיטי, סבב 3 חלק א): מתג לכל קבוצה פנימית – האם גיטי רשאית לקרוא אותה (כלי getGroupMessages ולשונית "תקשורת").
    // ברירת מחדל: כבוי. רק כשתוספת הקבוצות פעילה. הפעלה – רק לקבוצה שקיימת;
    // כיבוי – גם לקבוצה שנמחקה. נשמר ב-sec_cfg/main.grp ונקרא מחדש בכל קריאה, כך שכיבוי עוצר מיד
    // 24.11.2026 (החלטה 5 של סבב 3): רק מנהל־העל (superadmins/{uid} – who.superadmin, כמו secAdmin*) משנה. שאר המנהלים – צפייה בלבד
    if (!who.superadmin) throw deny('not-superadmin', 'רק מנהל־העל יכול לשנות את הרשאות הקבוצות');
    if (!GRP.grpOn(who)) throw pre('feature-off', 'קבוצות ההתכתבות לא פעילות בעסק הזה');
    const gid = typeof input.gid === 'string' && GRP.GID_RE.test(input.gid) ? input.gid : null;
    if (!gid || typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    // קריאה, בדיקת התקרה, כתיבה ויומן – בטרנזקציה אחת (שתי הפעלות בו-זמנית לא עוברות את תקרת MAX_ALLOWED)
    await db.runTransaction(async (tx) => {
      const [gs, ms] = await Promise.all([tx.get(db.doc('grp/' + gid)), tx.get(main)]);
      const cur = GRP.allowedOf(ms.exists ? ms.data() : null);
      if (input.on && !gs.exists) throw pre('not-found', 'הקבוצה לא נמצאה');
      if (!input.on && !gs.exists && !cur.includes(gid)) throw pre('not-found', 'הקבוצה לא נמצאה');
      if (input.on && !cur.includes(gid) && cur.length >= GRP.MAX_ALLOWED) throw pre('too-many', 'אפשר לפתוח לגיטי עד ' + GRP.MAX_ALLOWED + ' קבוצות');
      tx.set(main, { grp: input.on ? FieldValue.arrayUnion(gid) : FieldValue.arrayRemove(gid), upd: t }, { merge: true });
      tx.set(db.collection('sec_log').doc(), logData(who.uid, 'sa', input.on ? 'grpOn' : 'grpOff', { tgt: gid, note: gs.exists ? GRP.cleanName(gs.get('name')) : '' }));
    });
    out = { gid, on: input.on };
  } else if (input.op === 'grpAuto') {
    // 30.11.2026: "לפתוח לגיטי גם קבוצות חדשות" – כשפעיל, כל קבוצה שנוצרת מעכשיו נפתחת לגיטי מיד (grp-notify.js, grpNew/grpNewB).
    // קבוצות קיימות לא משתנות. ברירת מחדל: כבוי. רק מנהל־העל, כמו המתג של כל קבוצה. התקרה MAX_ALLOWED נשמרת
    if (!who.superadmin) throw deny('not-superadmin', 'רק מנהל־העל יכול לשנות את הרשאות הקבוצות');
    if (!GRP.grpOn(who)) throw pre('feature-off', 'קבוצות ההתכתבות לא פעילות בעסק הזה');
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    b.set(main, Object.assign({ grpAuto: input.on, upd: t }, input.on ? { grpAutoAt: t } : {}), { merge: true }); // grpAutoAt – רק קבוצה שנוצרה אחרי ההפעלה נפתחת (גם כשהטריגר מתעכב)
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'sa', input.on ? 'grpAutoOn' : 'grpAutoOff'));
    out = { auto: input.on };
  } else if (input.op === 'perm') {
    // 24.11.2026 (גיטי, סבב 4 חלק א, עדכון המשתמש): הרשאה לסוג פעולה – לכל מנהל בנפרד. מסך "הרשאות" או תשובה לשאלה בפעם הראשונה.
    // היעד תמיד המנהל המחובר (who.uid מהשרת) – מנהל לא משנה הרשאות של מנהל אחר (uid אחר בבקשה – נדחה).
    // "תמיד כך" נשמר ב-sec_perm/{uid}.perm.<סוג> (מחליף את הרשומה של הסוג); "רק הפעם" / "לשאול שוב" – לא נשמר, רק סוגר את השאלה. m:'unset' – חזרה ל"טרם הוגדר". הכול ביומן
    let s;
    try { s = PERM.parseSet(input, who.uid); } catch (e) {
      if (e && (e.code === 'not-yours' || e.code === 'not-allowed')) throw deny(e.code, e.message);
      if (e && typeof e.code === 'string') throw bad(e.code, e.message);
      throw e;
    }
    let ref = null; // החלטת המשתמש 1: הפריט שעורר את השאלה – האפליקציה מבצעת / מבטלת אותו לפי התשובה
    await PERM.writeRec(db, who.uid, (rec) => { ref = PERM.refOf(((rec.pq || {})[s.type] || {}).ref); return PERM.nextRec(rec, s, t); }, logData(who.uid, 'mgr', s.m === 'unset' ? 'permUnset' : s.save ? 'permSet' : 'permOnce', { tgt: s.type, note: PERM.noteOf(s) }));
    out = { type: s.type, m: s.m, scope: s.scope, saved: s.save && s.m !== 'unset' };
    if (ref && s.m !== 'unset') {
      out.ref = ref;
      const ws = await db.doc('sec_cfg/wa').get();
      out.stop = !!(ws.exists && ws.get('stop') && ws.get('stop').on === true); // "עצור הכל" – האפליקציה לא מבצעת "לבד" (וגם השרת חוסם)
    }
    if (s.cap !== undefined) out.cap = s.cap;
  } else if (input.op === 'permAsk') {
    // 24.11.2026 (סבב 4 חלק א): המכשיר (התראות מהטלפון – sec-notif.js) הגיע לביצוע לבד בסוג 'app' בלי הגדרה – שאלה למנהל עצמו. רק הסוג הזה
    if (input.type !== 'app') throw bad('bad-input', 'ערך לא תקין');
    // החלטת המשתמש 3: mig:true – במכשיר כבר יש כלל "כן, לבצע לבד" שאושר לפני הפריסה → "לבד, תמיד" לסוג 'app' בלבד (רק אם עוד לא הוגדר, ביומן permMig).
    // הכללים נשמרים רק במכשיר (בכוונה – התראות לא עולות לשרת), ולכן השרת סומך על המכשיר של המנהל עצמו; זה משנה רק את ההגדרה שלו
    if (input.mig === true) return { ok: true, mig: await PERM.legacyAuto(db, who.uid, 'app', {}, 'כלל "לבד" קיים בהתראות מהטלפון') };
    const first = await PERM.ask(db, who.uid, 'app', 'כלל אוטומטי על התראה מהטלפון', { k: 'app' });
    return { ok: true, asked: first };
  } else if (input.op === 'cmtOn') {
    // 24.11.2026 (גיטי, סבב 3 חלק ב): מתג זיהוי ההתחייבויות לכל העסק (מייל, ווצאפ, קבוצות פתוחות). רק מנהל בלי הגבלת סניפים – הערוצים של כל העסק
    if (brLimited) throw deny('branch-limited', 'מנהל עם הגבלת סניפים לא משנה את ההגדרה הזו');
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    b.set(main, { cmt: input.on, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.on ? 'cmtOn' : 'cmtOff'));
    out = { cmt: input.on };
  } else if (input.op === 'stfOn') {
    // 3.12.2026 (שלב 8, החלטה 26): "גיטי לעובדים" לכל העסק – מנהל העסק (בלי הגבלת סניפים). בנוסף לדגל agent; ברירת מחדל כבוי
    if (brLimited) throw deny('branch-limited', 'מנהל עם הגבלת סניפים לא משנה את ההגדרה הזו');
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    b.set(main, { stf: input.on, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.on ? 'stfOn' : 'stfOff'));
    out = { stf: input.on };
  } else if (input.op === 'hlpOn') {
    // 28.12.2026: מתג "עזרה לצוות בווצאפ" (secretary-help.js) לכל העסק. רק מנהל-על
    if (!who.superadmin) throw deny('super-only', 'רק מנהל-על יכול לשנות את ההגדרה הזו');
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    b.set(main, { hlp: input.on, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.on ? 'hlpOn' : 'hlpOff'));
    out = { hlp: input.on };
  } else if (input.op === 'mrqOn') {
    // 29.11.2026 (בקשות מנהלים, שלב 4): מתג שיחות הבירור עם מנהלים (secretary-mrq.js) לכל העסק. סבב 4: רק מנהל-על
    if (!who.superadmin) throw deny('super-only', 'רק מנהל-על יכול לשנות את ההגדרה הזו');
    if (typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    b.set(main, { mrq: input.on, upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.on ? 'mrqOn' : 'mrqOff'));
    out = { mrq: input.on };
  } else if (input.op === 'idn') {
    // 29.11.2026 (גיטי עונה לצוות, סבב שינוי 2): "שם המזכירה" ו"המזכירה של" – לכל העסק (נכנסים להודעות שגיטי שולחת לצוות). רק מנהל בלי הגבלת סניפים.
    // אותיות, רווח ומעט סימנים בלבד, עד IDN_MAX – בלי ספרות, נקודות, לוכסנים או @ (בלי קישורים). שני השדות ריקים = חזרה לברירת המחדל
    if (brLimited) throw deny('branch-limited', 'מנהל עם הגבלת סניפים לא משנה את ההגדרה הזו');
    const SS = require('./lib/sec-staff');
    const raw = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v == null ? '' : null);
    const nm = raw(input.nm), of = raw(input.of);
    if (nm === null || of === null || (nm && !SS.idnName(nm)) || (of && !SS.idnName(of))) throw bad('bad-name', 'שם לא תקין: עד ' + SS.IDN_MAX + ' אותיות, בלי ספרות, קישורים או סימנים');
    b.set(main, { idn: nm || of ? { nm, of } : FieldValue.delete(), upd: t }, { merge: true });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'idn', { note: (nm || '-') + '/' + (of || '-') }));
    const i = SS.idnOf({ idn: { nm, of } }, who.bizId);
    out = { idn: { nm: i.nm, of: i.of, def: !!i.def } };
  } else if (input.op === 'ordDraft') {
    // 24.11.2026 (גיטי סבב 4 חלק ב, החלטת המשתמש): "הכן הזמנה" ליד הצעת הזמנה במסך "ניתוחים". נוצרת הצעה בלבד במרכז האישורים (sec_cmt ch:'ord');
    // באישור – משימה "להזמין מספק X" עם נוסח להעתקה (אותה זרימה כמו התחייבות: claim → tasks/sec<cid> → ok). אין שום שליחה לספק.
    // מזהה קבוע לפי הספק ותאריך החשבונית האחרונה: לחיצה כפולה או שני מנהלים – הצעה אחת (create)
    if (brLimited) throw deny('branch-limited', 'מנהל עם הגבלת סניפים לא מכין הזמנות לכל העסק');
    const TRD = require('./lib/sec-trend');
    const od = TRD.orderDraft(input, dayKey(t));
    if (!od) throw bad('bad-input', 'ערך לא תקין');
    // 24.11.2026 (סבב 4ג, הערת הבודק): הספק חייב להופיע בנתוני הכספים שבענן (מראה הכספים, sec_mirror/fin). בלי מראה / בלי רשימת ספקים – אי אפשר לבדוק, ממשיכים (טיוטה לאישור בלבד)
    const fm = await db.doc('sec_mirror/fin').get();
    if (fm.exists && TRD.supKnown(ST.cleanFin(parseJ(fm.get('data'))), od.sup) === false) throw pre('not-found', 'הספק "' + od.sup + '" לא נמצא בנתוני הכספים. פתחו את האפליקציה במכשיר שבו נשמרים הנתונים ונסו שוב.');
    const pd = PERM.decide(await PERM.readRec(db, who.uid), 'ord');
    if (pd.d === 'ask') await PERM.ask(db, who.uid, 'ord', 'טיוטת הזמנה מספק');
    const cid = 'cm' + require('node:crypto').createHash('sha256').update(od.key, 'utf8').digest('hex').slice(0, 16);
    const doc = { t, ch: 'ord', src: { sup: od.sup, last: od.last, every: od.every }, from: od.sup, who: 'me', what: od.what, d: '', st: 'pend', by: who.uid, prev: od.prev };
    try { await db.doc('sec_cmt/' + cid).create(doc); } catch (e) {
      if (e && (e.code === 6 || /ALREADY_EXISTS/.test(String(e.message)))) { const x = await db.doc('sec_cmt/' + cid).get(); return { ok: true, cid, dup: true, st: x.get('st') || '' }; }
      throw e;
    }
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'ordDraft', { tgt: cid, note: od.sup, res: 'ok' }));
    out = { cid, st: 'pend' };
  } else if (input.op === 'cmt') {
    // 24.11.2026 (גיטי, החלטה 4): הצעת התחייבות (sec_cmt) במרכז האישורים. שלושה שלבים, כדי שלא תיפתח משימה מהצעה שכבר הוכרעה:
    //   st:'claim' – תפיסה: pend → act (actBy, actAt). רק אם התפיסה הצליחה האפליקציה יוצרת את המשימה / התזכורת. בלי רישום ביומן ובלי מונה הקצב.
    //     תפיסה של מנהל אחר שעדיין בתוקף (ACT_MS) – busy. הצעה שכבר הוכרעה – already עם המצב (והאפליקציה לא יוצרת כלום).
    //   st:'ok' – כמו tkCard: בודקים שהמשימה tasks/sec<cid> או התזכורת sec_cal/sec<cid> באמת נוצרה ע"י המנהל הזה, מסמנים ורושמים ביומן.
    //   st:'no' – דחייה: רק כשאין משימה / תזכורת במזהה של ההצעה (אחרת not-allowed – לא נשארת משימה פעילה מהצעה שנדחתה),
    //     ולא בזמן שמנהל אחר באמצע אישור (busy). הכול בטרנזקציה אחת.
    // מנהל עם הגבלת סניפים – רק הצעות מקבוצות פנימיות (מייל וווצאפ הם ערוצים של כל העסק)
    const cid = typeof input.cid === 'string' && /^cm[0-9a-f]{16}$/.test(input.cid) ? input.cid : null;
    if (!cid || !['claim', 'ok', 'no'].includes(input.st)) throw bad('bad-input', 'ערך לא תקין');
    const cRef = db.doc('sec_cmt/' + cid);
    const ref = 'sec' + cid;
    const r = await db.runTransaction(async (tx) => {
      const cs = await tx.get(cRef);
      if (!cs.exists || (brLimited && cs.get('ch') !== 'grp')) throw pre('not-found', 'ההצעה לא נמצאה');
      const st = cs.get('st');
      if (st !== 'pend' && st !== 'act') return { st, ref: cs.get('ref') || '', already: true };
      const other = st === 'act' && cs.get('actBy') !== who.uid && (cs.get('actAt') || 0) > t - CMT_ACT_MS;
      if (input.st === 'claim') {
        if (other) throw pre('busy', 'מנהל אחר מאשר את ההצעה הזו עכשיו');
        tx.update(cRef, { st: 'act', actBy: who.uid, actAt: t });
        return { st: 'act' };
      }
      const [ts, es] = await Promise.all([tx.get(db.doc('tasks/' + ref)), tx.get(db.doc('sec_cal/' + ref))]);
      let patch;
      if (input.st === 'ok') {
        const kind = input.kind === 'rem' ? 'rem' : 'task';
        if (cs.get('ch') === 'ord' && kind !== 'task') throw bad('bad-input', 'טיוטת הזמנה מאושרת רק כמשימה');
        if (kind === 'task' ? !ts.exists || ts.get('owner') !== who.uid : !es.exists || es.get('by') !== who.uid || es.get('rem') !== true) throw pre('not-done', kind === 'task' ? 'המשימה לא נמצאה' : 'התזכורת לא נמצאה');
        patch = { st: 'ok', kind, ref };
      } else {
        if (other) throw pre('busy', 'מנהל אחר מאשר את ההצעה הזו עכשיו');
        if (ts.exists || es.exists) throw pre('not-allowed', 'כבר נוצרה משימה או תזכורת מההצעה הזו. אשרו אותה כדי לסיים');
        patch = { st: 'no' };
      }
      tx.update(cRef, Object.assign({ stBy: who.uid, stAt: t }, patch));
      tx.set(db.collection('sec_log').doc(), input.st === 'ok' ? logData(who.uid, 'mgr', 'cmtOk', { tgt: ref, note: patch.kind + ':' + cs.get('ch'), res: 'ok' }) : logData(who.uid, 'mgr', 'cmtNo', { tgt: cid, note: String(cs.get('ch') || ''), res: 'ok' }));
      return { st: patch.st, ref: patch.ref || '' };
    });
    if (r.already) return { ok: true, st: r.st, ref: r.ref, already: true };
    out = { st: r.st, ref: r.ref || '' };
  } else if (MEM.OPS.includes(input.op)) { out = await MEM.prefs(db, who.uid, input, AG.agentOn(cfg, who.uid), t); if (who.role === 'manager') b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.op, { tgt: out.id || '' })); // 2.12.2026 (שלב 5): זיכרון – רק על who.uid; בלי הטקסט ביומן
  } else if (require('./lib/sec-agent-job').OPS.includes(input.op)) { out = await require('./lib/sec-agent-job').prefs(db, who.uid, input, AG.agentOn(cfg, who.uid), t); if (who.role === 'manager') b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', input.op, { tgt: out.id || '', note: out.full ? 'full' : out.already ? 'already' : '' })); // 3.12.2026 (שלב 6): משימות ברקע – רק על who.uid; בלי המטרה ביומן
  } else if (require('./lib/sec-agent-act').OPS.includes(input.op)) { out = await require('./lib/sec-agent-act').prefs(db, who.uid, input, AG.agentOn(cfg, who.uid), t, who.superadmin === true); if (input.op !== 'actQ' && who.role === 'manager') b.set(db.collection('sec_log').doc(), logData(who.uid, out.auto ? 'auto' : 'mgr', input.op, { tgt: out.id || '', note: out.already ? 'already' : out.why || '' })); // 3.12.2026 (שלב 7): פעולות בכרטיס – רק על who.uid; בלי נתוני הפעולה ביומן
  } else throw bad('bad-op', 'פעולה לא מוכרת');
  await b.commit();
  return Object.assign({ ok: true }, out);
}

// secChatLoad({ limit? }) – השיחה של המנהל עצמו, דרך השרת (גם למנהל־על שהוא מנהל של העסק – החוקים חוסמים אותו מקריאה ישירה)
async function secChatLoad(request) {
  const input = inputObject(request);
  const { who, db, sensOn } = await gate(request, { consent: true, staff: true }); // 3.12.2026 (שלב 8): גם עובד – רק sec_chat/{uid} שלו
  const lim = input.limit === undefined ? 50 : input.limit;
  if (!Number.isInteger(lim) || lim < 1 || lim > 200) throw bad('bad-limit', 'מספר הודעות: 1 עד 200');
  // 15.11.2026 (צ'אט נקי): "צ'אט קודם" נטען בדפים – before = זמן ההודעה הוותיקה ביותר שכבר מוצגת
  if (input.before !== undefined && !(Number.isInteger(input.before) && input.before > 0)) throw bad('bad-before', 'ערך לא תקין');
  let q = db.collection(`sec_chat/${who.uid}/m`).orderBy('t', 'desc');
  if (input.before !== undefined) q = q.where('t', '<', input.before);
  const s = await q.limit(lim).get();
  const msgs = s.docs.map((d) => msgOut(d.id, d.data(), msgText(d, who, sensOn))).reverse();
  await cardStates(db, msgs);
  return { ok: true, msgs, more: s.size === lim };
}
// כרטיס אישור (עובדה / אירוע) מהודעה ישנה, שנשמרה לפני שמצב הכרטיס נרשם בהודעה: המצב נגזר מההצעה עצמה –
// עדיין 'prop' = ממתין; אושרה = 'ok'; לא קיימת (בוטלה או נמחקה) = 'gone' ("כבר טופל"). קריאה בלבד – ההודעה לא משתנה
async function cardStates(db, msgs) {
  const need = [];
  for (const m of msgs) for (const c of Array.isArray(m.cards) ? m.cards : []) if (c && !c.st && (c.k === 'fact' || c.k === 'cal') && typeof c.id === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(c.id)) need.push(c);
  // 29.11.2026 (גיטי ↔ מייל): כרטיס שליחה (mls / mlnew) שלא סומן – המצב נגזר מהטיוטה: נשלחה מהכרטיס = 'ok'; נשלחה בדרך אחרת או טופלה = 'gone'
  const dn = [];
  for (const m of msgs) for (const c of Array.isArray(m.cards) ? m.cards : []) if (c && !c.st && ((c.k === 'mls' && /^g[0-9a-f]{40}$/.test(String(c.mail))) || (c.k === 'mlnew' && /^n[0-9a-f]{20}$/.test(String(c.did))))) dn.push(c);
  if (dn.length) {
    const ds = await db.getAll(...dn.slice(0, 100).map((c) => db.doc('sec_draft/' + (c.k === 'mls' ? c.mail : c.did))));
    ds.forEach((sn, i) => { const c = dn[i]; if (!sn.exists) c.st = 'gone'; else if (sn.get('st') === 'sent') c.st = sn.get('sid') === c.sid ? 'ok' : 'gone'; else if (sn.get('st') === 'done') c.st = 'gone'; });
  }
  if (!need.length) return;
  const snaps = await db.getAll(...need.slice(0, 100).map((c) => db.doc((c.k === 'fact' ? 'sec_facts/' : 'sec_cal/') + c.id)));
  snaps.forEach((sn, i) => { const c = need[i]; if (!sn.exists) c.st = 'gone'; else if (sn.get('st') !== 'prop') { c.st = 'ok'; if (c.k === 'cal' && sn.get('d') && sn.get('d') !== c.d) c.okD = sn.get('d'); } });
}
// מצב כרטיס בהודעה (15.11.2026): אחרי אישור / ביטול – נרשם על ההודעה עצמה, כך שהכרטיס מוצג "אושר ✓" / "בוטל" בלי כפתורים גם אחרי טעינה מחדש.
// נוסף ל-batch של הפעולה (אותה כתיבה). רק כרטיס שעוד לא הוכרע. uid = בעל השיחה
async function cardMark(db, b, uid, mid, cid, patch) {
  if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || typeof mid !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(mid) || typeof cid !== 'string') return null;
  const ref = db.doc(`sec_chat/${uid}/m/${mid}`);
  const s = await ref.get();
  if (!s.exists || !Array.isArray(s.get('cards'))) return null;
  let hit = null;
  const cards = s.get('cards').map((c) => { if (c && c.id === cid && !c.st && !hit) { hit = Object.assign({}, c, patch, { stAt: Date.now() }); return hit; } return c; });
  if (hit) b.update(ref, { cards });
  return hit;
}
// טקסט של הודעה: הודעה עם מידע רגיש – מפוענחת רק כש-sensOn (מתג עסקי + הרשאה אישית); אחרת hidden (ברירת מחדל: הנוסח הכללי; null = לא נשלחת)
function msgText(d, who, sensOn, hidden) {
  const x = d.data ? d.data() : d;
  if (x.sens !== true) return typeof x.text === 'string' ? x.text : '';
  const hid = hidden === undefined ? SENS.HIDDEN : hidden;
  if (!sensOn) return hid;
  const rel = d.ref.path.replace(/^b\/[^/]+\//, '');
  const o = SENS.open(SENS.SEC_SENS_KEY.value(), who.bizId, rel, x.box);
  return o && typeof o.text === 'string' ? o.text : hid;
}
function msgOut(id, x, text) {
  const o = { id, t: x.t || null, role: x.role === 'a' ? 'a' : 'u', text: text !== undefined ? text : typeof x.text === 'string' ? x.text : '' };
  if (x.sens === true) o.sens = true;
  if (Array.isArray(x.src)) o.src = x.src.slice(0, 12);
  for (const k of ['asOf', 'mode', 'deep', 'stale', 'ideas', 'th', 'cards', 'via', 'mvia', 'files', 'sx']) if (x[k] !== undefined && x[k] !== null) o[k] = x[k];
  return o;
}

// 1.12.2026: כתיבה ליומן sec_unmet (בשורש). דרך אובייקט – כדי שבדיקה תוכל לדמות כשל
const UNMET = { write: (d) => getFirestore().collection('sec_unmet').doc().set(d) };
const LR = () => require('./lib/sec-learn');
const CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g;
// secChat({ text, deep?, fin? }) – צ'אט עם כלים. הכלים נקבעים כאן לפי ערוץ (app) והרשאות – לא לפי בקשת המודל (5.5)
async function secChat(request) {
  const input = inputObject(request);
  const { who, cfg, me, db, brLimited, sensOn, brs, stf } = await gate(request, { consent: true, staff: true, ew: input.ew === 1 });
  const pg = PROG.tracker(db, who.uid, PROG.ridOf(input), { kind: input.deep === true ? 'deep' : 'chat' }); // 13.12.2026: בלי rid (מסך ישן) – כלום
  if (request && typeof request === 'object') request.__pg = pg; // 3.12.2026 (שלב 8): stf – עובד (רשימה סגורה); מנהל – undefined, הכול כמו קודם. תיקון 8ב סבב 1: ew – לעובד בלבד (STF.gate)
  if (typeof input.text !== 'string') throw bad('bad-text', 'כתבו שאלה');
  if (input.text.length > CHAT_MAX) throw bad('too-long', 'השאלה ארוכה מדי (עד ' + CHAT_MAX + ' תווים)');
  const text = input.text.replace(CTRL, '').trim();
  if (!text) throw bad('bad-text', 'כתבו שאלה');
  const deep = input.deep === true;
  // 15.11.2026 (קול): הודעה שתומללה מהקלטה – נשמר רק סימון בהודעת המשתמש (בלי ההקלטה). ערך אחר – נדחה
  if (input.via !== undefined && input.via !== null && input.via !== 'voice') throw bad('bad-via', 'ערך לא תקין');
  const via = input.via === 'voice' ? 'voice' : '';
  let tier = deep ? 'deep' : 'fast'; // 2.12.2026: let – מעבר אוטומטי ל-deep כשהדגל agent דלוק (למטה)
  const now = Date.now();
  // 2.12.2026 (גיטי כסוכנת, שלב 1): ההחלטה היחידה על הדגל לתור הזה. כבוי – הכול כמו קודם (LIM = 5 סבבים, 4 קריאות, בלי חשיבה)
  const agent = AG.agentOn(cfg, who.uid);
  let auto = false, LIM = AG.limitsOf(agent, tier);
  const knOn = agent && cfg.kn === true; // 7.12.2026 (זיכרון משותף, שלב 3): ידע נלמד – רק כששני הדגלים דלוקים. כבוי – אין קריאה של המאגרים
  // 29.11.2026 (גיטי עונה לצוות, סבב שינוי 2): אחרי "כרגע זה לא קיים" (כלי noFeature) הבקשה ממתינה ב-sec_stq/c{uid} – ונצרכת בהודעה הבאה בלבד (בתוך PEND_MS).
  // רק כשיש בקשה ממתינה מוצע הכלי toNati (פריט בתור של נתי, secretary-staff.js appItem)
  const SS = require('./lib/sec-staff');
  const pRef = db.doc('sec_stq/c' + who.uid);
  // בקשת המשתמש (29.11): עד PEND_MS – toNati מוצע (כמו קודם, ונצרך בהודעה הזו). אחרי זה ועד 7 ימים – הבקשה נשמרת; "כן" מקבל שאלת וידוא (askOf),
  // והתשובה לה (בתוך PEND_MS): "כן"/"זה" → פריט לנתי; "לא"/"משהו אחר" → לא נשלח; אחר → השיחה הרגילה
  // 10.12.2026 (sendWebFile – הצעה ואישור, lib/sec-agent-grpfile.js): אחרי "לשלוח לקבוצה X?" – ההצעה ב-sec_stq/f{uid} נצרכת בהודעה הזו בלבד.
  // "כן" / מספר / שם → שליחה בלי המודל (הרשאה נבדקת שוב); "לא" / אחר → ההצעה נמחקת והשיחה ממשיכה כרגיל. רק כשהדגל agent ותוספת הקבוצות דלוקים.
  // סבב בדיקה 1 (ליקוי 3): לפני noex/pold/pend – השאלה על הקובץ היא תמיד הטרייה (בתור הקודם); כשהיא טופלה, הבקשה הממתינה של noFeature לא נוגעת.
  // (הערה 2): בדיקת הקצב (meter) – רק כשהתשובה מטופלת כאן, לפני ההורדה (gate); כשל אחר – ליומן השרת, והשיחה ממשיכה כרגיל
  let gfFixed = null, gfStep = 0; // 1 – בתוך meter; 2 – אחרי meter
  if (agent && GRP.grpOn(who)) {
    try {
      gfFixed = await require('./lib/sec-agent-grpfile').confirmPending(db, { uid: who.uid, staff: !!stf, text, now, dl: input.dl === 1, // dl – הצעת הורדה דרך הטלפון: כרטיס dl רק כשהמכשיר הזה יודע להוריד
        who: { prefix: typeof who.prefix === 'string' ? who.prefix : null, byN: String((request.auth && request.auth.token && request.auth.token.email) || '').split('@')[0].slice(0, 100) },
        gate: async () => { gfStep = 1; await meter(db, who.uid, tier, false, cfg.rate); gfStep = 2; } });
    } catch (e) {
      if (gfStep === 1) throw e; // שגיאת הקצב – כמו בכל הודעה
      logger.warn('secChat: grpfile confirm failed', { code: e && e.code, step: gfStep });
      if (gfStep === 2) gfFixed = { text: 'לא הצלחתי לשלוח את הקובץ כרגע. אפשר לבקש שוב.', log: ['grpFileCf', 'error'] }; // לפני meter – השיחה ממשיכה כרגיל
    }
  }
  const pst = gfFixed ? {} : await db.runTransaction(async (tx) => {
    const p = await tx.get(pRef);
    if (!p.exists) return {};
    const pq = typeof p.get('pq') === 'string' && Number(p.get('pqUntil')) > now ? p.get('pq') : '';
    if (!pq) { tx.delete(pRef); return {}; }
    if (now - (Number(p.get('pqT')) || 0) <= SS.PEND_MS) { tx.delete(pRef); return { pend: pq }; }
    const pc = typeof p.get('pc') === 'string' && Number(p.get('pcUntil')) > now;
    if (p.get('pc') !== undefined) tx.update(pRef, { pc: FieldValue.delete(), pcUntil: FieldValue.delete() });
    return { pold: pq, pc };
  });
  const pend = pst.pend || '';
  const TB = (t) => SS.forBiz(t, who.bizId); // מחוץ ללארג' פעמי – "מפתח האפליקציה"
  // 8.12.2026: מנהל־על – "לרשום בתור הבקשות שלך" במקום "אשלח לנתי" / "פנה למנהל המערכת" (אותו מנגנון: noFeature → toNati → appItem)
  const saQ = who.superadmin === true && !stf;
  const NX = saQ ? SS.NOEX_SA : TB(SS.NOEX), NXS = saQ ? SS.NOEX_SENT_SA : TB(SS.NOEX_SENT_APP);
  let fixed = gfFixed;
  if (pst.pold && pst.pc) {
    const c = SS.confirmOf(text);
    if (c === 'yes') {
      const an = who.admin && who.admin.exists && typeof who.admin.get('name') === 'string' ? who.admin.get('name').slice(0, 80) : '';
      const it = await require('./secretary-staff')._core.appItem(db, { uid: who.uid, name: an }, pst.pold, now);
      await pRef.delete(); fixed = { text: NXS, log: ['toNati', '', it.id] };
    } else if (c === 'no') { await pRef.delete(); fixed = { text: SS.NOEX_NO, log: ['noexNo'] }; }
  } else if (pst.pold && SS.yesNo(text) === 'yes') {
    await pRef.set({ pc: '', pcUntil: now + SS.PEND_MS }, { merge: true });
    fixed = { text: SS.askOf(pst.pold), log: ['noexAsk'] };
  }
  let noexSaid = false, natiDone = '', gfAsk = null; // gfAsk – הצעת קובץ מהתור הזה (sendWebFile), נשמרת יחד עם התשובה
  const payOn = cfg.pay[who.uid] === true && !brLimited;
  // נתוני הכספים: קודם מהמכשיר (87 – רק לשיחה הזו, לא נשמרים), אחרת מהמראה (אם המתג פעיל)
  let fin = null, finFrom = '', mirrorAt = 0, pay = null, notes = null;
  if (brLimited) { /* מנהל עם הגבלת סניפים: לא נתוני מכשיר, לא מראה */ }
  else if (input.fin !== undefined && input.fin !== null) {
    fin = readFin(input.fin, { notes: sensOn }); finFrom = 'device'; pay = fin.pay || null; delete fin.pay;
    // 19.11.2026 (שלב F): הערות על עובדים – רק עם הרשאה למידע רגיש (בלי הרשאה cleanFin זורק אותן); נמסרות למודל רק דרך getEmployeeNotes
    notes = sensOn && Array.isArray(fin.notes) && fin.notes.length ? fin.notes : null; delete fin.notes;
  }
  else if (cfg.mirror) {
    const ms = await db.doc('sec_mirror/fin').get();
    if (ms.exists) { fin = ST.cleanFin(parseJ(ms.get('data'))); if (fin) { finFrom = 'mirror'; mirrorAt = ms.get('at') || fin.at; } }
  }
  if (!payOn) pay = null; // מתג השכר כבוי – שום נתון שכר לא נכנס לשיחה
  // 3.12.2026 (שלב 8 חלק ב', החלטה 27.2): המראה של השכר נטענת רק כשמתג השכר דלוק (קודם – גם כשהוא כבוי, כשאין fin.rec מהמכשיר / מהמראה)
  if (!payOn && fin && Array.isArray(fin.rec)) fin.rec = fin.rec.filter((r) => r[9] !== 1); // גם לא דרך רשימת הפעולות האחרונות
  else if (payOn && !pay && cfg.mirror) { const ps = await db.doc('sec_mirror/pay').get(); if (ps.exists) pay = (ST.cleanFin({ v: 1, at: 1, pay: parseJ(ps.get('data')) }) || {}).pay || null; }
  const asOf = finFrom === 'mirror' ? mirrorAt : fin ? fin.at : null;
  const stale = finFrom === 'mirror' && now - mirrorAt > STALE_MS;

  const pol = ST.policyOf(text);
  const logs = [];
  const results = [];
  let sensUsed = false; // תיקון סבב 1: התור הזה הפעיל את getSensitiveInfo
  let sensHist = false; // שלב 4: ההיסטוריה שנשלחה למודל כללה הודעה רגישה (מפוענחת)
  let thirdUsed = false; // 2.12.2026 (שלב 5, תיקון סבב 1): בתור / בהיסטוריה הוצג תוכן של צד שלישי (מייל, דף, עובדים) – אין proposeMemory
  const cards = []; // שלב 3: כרטיסי אישור (עובדה / אירוע) שהכלים propose* יצרו
  let reply = null, mode = 'ok', mt = null, usage = { in: 0, out: 0 }, sent = 0, denied = [], offered = [];
  const usageF = { in: 0, out: 0 }; // 1.12.2026: התשובה הקצרה אחרי חריגת זמן – תמיד במודל המהיר (במחיר שלו)
  const webUse = { mc: 0 }, webSx = []; // תיקון סבב 1: webSx – "הצעות החיפוש" של Google (HTML) מהחיפושים בתור, להצגה באפליקציה (am.sx)
  // 2.12.2026 (גיטי כסוכנת, שלב 3): עלות החיפושים באינטרנט בתור (webSearch) – נשאר 0 כשהדגל כבוי
  const costNow = () => AI.costMc(tier, usage) + (usageF.in || usageF.out ? AI.costMc('fast', usageF) : 0) + webUse.mc;
  let bank = null, bankCond = [];
  const knCtx = []; // 7.12.2026 (זיכרון משותף, תיקון בדיקה כוללת, ליקוי 2): מקורות שנכנסו להנחיה בלי כלי – 'ctx:s3' / 'ctx:mem' / 'ctx:mr' / 'ctx:kn' – נשמרים ב-am.tl, ולכן ידע שנלמד מהתור מוגבל (KN.visibleTo) ולא נכנס למאגר הכללי
  let s3 = null; // שלב 13ב: סיכום סבבי סריקת החנות שנכנס להקשר (ומשמש מקור לבדיקת המספרים)
  let mailOn = false; const mailNew = []; // 29.11.2026 (גיטי ↔ מייל): מיילים שהוצגו בתור הזה – נשמרים בהודעה (mref) לתורות הבאים
  const attFiles = []; // סבב 2: [{ id, fn }] – כרטיס קובץ בתשובה (am.files), גם בלי כלי המייל
  const attNew = []; // 1.12.2026: קבצים (sec_att) שהוכנו בתור הזה – נשמרים בהודעה (aref); רק אותם אפשר לצרף למייל חדש
  // 15.11.2026 (סעיף 6, תיקון סבב 1): הוראת ניתוב ("חשבוניות מהיום – למסך לטיפול") – המזכירה עונה כרגיל, וכרטיס הניתוב מצורף כהצעה נוספת; הכלל נשמר רק ב"אשר" (secLearn op:'route')
  const rt = cfg.learn && !pol.sensitive && !stf ? LR().routeOf(text) : null;
  if (!pol.sensitive && !deep && !stf) { // תיקון סבב 1 (שלב 8): בנק התשובות (sec_rules) – רק למנהלים, כמו בחוקים; לעובד גם לא כ-bankNote (bankCond נשאר ריק)
    // בנק תשובות (3.5): לפני כל פנייה למודל. התאמה בלי תנאים = התשובה השמורה, בלי AI ובלי עלות (נספר ב-sec_usage.bank).
    // "חשבי לעומק" – תמיד למודל. כלל עם תנאים – עובר למודל כמידע (עד 40)
    const rs = await db.collection('sec_rules').limit(SK.RULES_MAX).get();
    const m = SK.bankMatch(text, rs.docs.map((d) => Object.assign({ id: d.id }, d.data())));
    bank = m.hit; bankCond = m.cond;
    // שלב ב (מייל): כלל עם נתון חי ({{hours}}) – ממולא מ"מידע על העסק"; חסר נתון – כאילו אין התאמה (עובר למודל)
    if (bank && SK.hasTpl(bank.rule.a)) {
      const fs = await db.collection('sec_facts').limit(SK.FACTS_MAX + 10).get();
      const t = SK.fillTpl(bank.rule.a, SK.factMap(fs.docs, SK.dayOf(Date.now())));
      bank = t ? { rule: Object.assign({}, bank.rule, { a: t }), q: bank.q } : null;
    }
  }
  if (fixed) {
    if (!gfFixed) await meter(db, who.uid, tier, false, cfg.rate); // נוסח קבוע – בלי מודל ובלי עלות (הצעת קובץ – כבר נבדק ב-gate)
    reply = fixed.text; mode = 'ok';
    logs.push(fixed.log);
    if (gfFixed && Array.isArray(gfFixed.cards)) cards.push(...gfFixed.cards); // 10.12.2026: "כן" להצעת הורדה דרך הטלפון – כרטיס dl / open
  } else if (pol.sensitive) {
    // שאלה שמבקשת מסקנה לפי מצב בריאותי/משפחתי (6.3 כלל 3): תשובה קבועה, בלי מודל ובלי עלות
    await meter(db, who.uid, tier, false, cfg.rate);
    reply = ST.TXT.sensitive; mode = 'policy';
    logs.push(['policy', 'sensitive']);
  } else if (bank) {
    await meter(db, who.uid, tier, false, cfg.rate); // קצב בלבד – אין עלות
    reply = bank.rule.a; mode = 'bank';
    logs.push(['bank', '', bank.rule.id]);
  } else {
    // 2.12.2026 (גיטי כסוכנת): הדגל דלוק ושאלה מורכבת (AG.autoDeep – כלל בקוד) → המודל האיכותי. לא נשאר מספיק בתקרה ל-deep → המודל המהיר, בלי שגיאה
    if (agent && !deep && AG.autoDeep(text)) {
      const L2 = AG.limitsOf(true, 'deep');
      try { mt = await meter(db, who.uid, 'deep', true, cfg.rate, withKn(withMem(reserveOf('deep', L2.rounds, L2.think) + WEB.reserveMc(), 'deep', L2.rounds), knOn, 'deep', L2.rounds)); tier = 'deep'; auto = true; LIM = L2; } catch (e) { if (!(e && e.details && e.details.reason === 'deep-over-cap')) throw e; }
    }
    if (!mt) mt = await meter(db, who.uid, tier, true, cfg.rate, withKn(withMem(agent ? reserveOf(tier, LIM.rounds, LIM.think) + WEB.reserveMc() : undefined, tier, LIM.rounds), knOn, tier, LIM.rounds)); // 2.12.2026 (שלב 3): + כל החיפושים האפשריים בתור; (שלב 5) withMem – + בלוק הזיכרון בכל סבב (כבוי – undefined, כמו קודם)
    // תיקון סבב 1 (בודק, ליקוי 2): הדגל דלוק והיתרה בתקרה קטנה מסבב אחד במגבלות המקסימום – לא פונים למודל (מצב חיסכון), והשמירה מראש מוחזרת
    if (agent && !mt.saving && mt.reserved < AI.costMc(tier, { in: MAX_IN_ROUND, out: outMaxOf(tier, LIM.think) })) {
      await settle(db, stf ? '_stf' : who.uid, mt, -mt.reserved, false).catch(() => {});
      logs.push(['agentCost', 'first']);
      mt = { saving: mt.low === 'month' ? 'month' : 'day', reserved: 0 };
    }
    if (mt.saving) { reply = mt.saving === 'day' ? ST.TXT.savingDay : ST.TXT.saving; mode = 'saving'; }
  }
  if (reply === null) {
    // 29.11.2026 (גיטי ↔ מייל): כלי המייל – רק מנהל בלי הגבלת סניפים, המתג mailChat (מנהל־על, ברירת מחדל כבוי) ותיבת מייל מחוברת
    mailOn = !brLimited && cfg.mailChat === true && Object.values((require('./secretary-google')._core.mailCfgOf(await db.doc('sec_cfg/mail').get()) || {}).boxes || {}).some((b) => b && b.st === 'ok');
    offered = ST.toolsFor('app', Object.assign({ pay: payOn, emp: cfg.emp === true, brLimited, sens: sensOn, notes: !!notes, pend: !!pend, mail: mailOn }, agent ? { agent, feat: (who.biz && who.biz.features) || {} } : {}, stf ? { staff: stf } : {})); // 2.12.2026 (גיטי כסוכנת, שלב 2): agent + תוספות העסק – רק כשהדגל דלוק (כבוי = בדיוק כמו קודם)
    const ctx = { now, fin, finFrom, mirrorAt, finOff: !cfg.mirror, pay, threshold: cfg.cfTh, nr: cfg.nr, uid: who.uid, we: me.we === 'accept' ? 'accept' : 'warn', cards, notes, feat: (who.biz && who.biz.features) || {}, grpOn: GRP.grpOn(who) }; // feat: תוספות העסק (sec-biz-tools בודק בהפעלה); grpOn – קבוצות פנימיות (getGroupMessages)
    // גיטי ↔ מייל: מי שואל (who), הטקסט של בעל העסק עצמו בתור הזה (userText – לבדיקת כוונה), והמיילים שהוצגו בשיחה (mailSeen; mailNew – נשמרים ב-am.mref)
    Object.assign(ctx, { who: { uid: who.uid, bizId: who.bizId, superadmin: who.superadmin === true }, userText: text, mailOn, mailSeen: new Set(), mailNew });
    // 8.12.2026 (גיטי מורידה קובץ ושולחת לקבוצה – lib/sec-agent-grpfile.js): תוספת הקבוצות (גם לעובד – לפני הדריסה של grpOn למטה; getGroupMessages נשאר סגור לעובד),
    // התחילית של העסק (נתיב הקובץ ב-Storage) והשם שבהודעה (byN – תחילית המייל, כמו isMyName בחוקים)
    ctx.grpFeat = GRP.grpOn(who); ctx.who.prefix = typeof who.prefix === 'string' ? who.prefix : null; ctx.who.byN = String((request.auth && request.auth.token && request.auth.token.email) || '').split('@')[0].slice(0, 100);
    ctx.gfDefer = true; // 10.12.2026 (סבב בדיקה 1, ליקוי 1): הצעת קובץ לא נכתבת מהכלי – רק עם התשובה (למטה, באותו batch)
    ctx.dl = input.dl === 1; // 10.12.2026 (הורדה דרך הטלפון): רק אפליקציה שיודעת להוריד (CapacitorHttp) שולחת dl:1 – אחרת כשל סופי מקבל כרטיס "פתח והורד" בלבד
    Object.assign(ctx, { attNew, attFiles, attSeen: new Set(), brLimited }); // 1.12.2026: קבצים לצרופה – מהתור הזה (attNew) ומ-10 ההודעות האחרונות (aref)
    if (stf) Object.assign(ctx, { staff: stf, brLimited: false, fin: null, pay: null, notes: null, grpOn: false }); // 3.12.2026 (שלב 8): עובד – הכלים נבדקים מול STAFF (ctx.staff); בלי נתוני כספים ושכר בהקשר
    ctx.aq = input.aq === 1; // 3.12.2026 (שלב 7ב, תיקון סבב 1, ליקוי 4): רק אפליקציה שמכירה את התור שולחת aq:1; בלי זה – "לבד" כמו בשלב 7
    ctx.agent = agent; // 2.12.2026 (גיטי כסוכנת, שלב 2): מודולי הסוכנת (lib/sec-agent-tools.js) בודקים שוב את הדגל בהפעלה
    if (agent) { ctx.offered = offered; Object.defineProperty(ctx, 'third', { get: () => thirdUsed, enumerable: false }); } // 3.12.2026 (שלב 6): proposeJob שומר בכרטיס את הכלים של התור (tl0) ואם הוצג תוכן של צד שלישי (t3)
    if (agent) ctx.results = results; // 2.12.2026 (שלב 4, makeDocument): מספרים במסמך נבדקים מול תוצאות הכלים בתור הזה (אותו מערך – מתעדכן בלולאה)
    if (agent) ctx.mem = await MEM.load(db, who.uid).catch((e) => { logger.warn('secChat: memory load failed', { code: e && e.code }); return null; }); // 2.12.2026 (שלב 5): קריאה אחת של sec_mem/{uid}; כבוי – אין קריאה
    ctx.noFeature = async (what) => {
      await pRef.set({ pq: (what || text).slice(0, SS.TXT_MAX), pqT: now, pqUntil: now + SS.PEND_KEEP });
      noexSaid = true;
      return { say: NX, rule: 'עני למנהל בדיוק בנוסח say, בלי להוסיף.' };
    };
    ctx.toNati = async (details) => {
      if (!pend) return { error: 'not-available', note: 'אין בקשה ממתינה' };
      if (natiDone) return { ok: true, say: NXS };
      const an = who.admin && who.admin.exists && typeof who.admin.get('name') === 'string' ? who.admin.get('name').slice(0, 80) : '';
      const it = await require('./secretary-staff')._core.appItem(db, { uid: who.uid, name: an }, (pend + '\n' + (details || text)).slice(0, SS.TXT_MAX), now);
      natiDone = it.id;
      logs.push(['toNati', '', it.id]);
      return { ok: true, say: NXS };
    };
    // מידע רגיש (10.8): נמסר למודל רק דרך הכלי, רק כשהוא הוצע (מתג עסקי + הרשאה אישית), ורק הרשומות של העובד שנשאל עליו (מזעור, עד 5)
    if (sensOn && offered.includes('getSensitiveInfo')) ctx.sensRead = async (emp) => {
      const pk = SENS.pickEmp(await SENS.readAll(db, SENS.SEC_SENS_KEY.value(), who.bizId), emp);
      const items = pk.items;
      logs.push(['sensTool', pk.ambiguous ? 'ambiguous' : 'n=' + items.length, items.map((x) => x.id).join(',').slice(0, 120)]);
      sensUsed = true; // תיקון סבב 1: כל התור (שאלה ותשובה) נשמר מוצפן ומסומן
      if (pk.ambiguous) return { ambiguous: true, names: pk.names, note: 'יש כמה עובדים בשם הזה. שאלי את המנהל לאיזה מהם הכוונה (שם מלא). לא נמסר שום מידע.' };
      if (!items.length) return { employee: SENS.clean(emp, SENS.NAME_MAX), count: 0, note: 'אין מידע רגיש שמור על העובד הזה.' };
      return { employee: items[0].emp, count: items.length, items: items.map((x) => ({ text: x.text, saved: SK.dayOf(x.t || now) })), _at: items.reduce((m, x) => Math.max(m, x.t || 0), 0) };
    };
    let turns;
    try {
      const hs = await db.collection(`sec_chat/${who.uid}/m`).orderBy('t', 'desc').limit(HIST).get();
      // תיקון סבב 1: הודעה שמבוססת על מידע רגיש (sens) – נשלחת למודל רק כשהמתג וההרשאה פעילים (מפוענחת), אחרת לא נשלחת בכלל
      turns = hs.docs.reverse().map((d) => ({ role: d.get('role') === 'a' ? 'a' : 'u', text: String(msgText(d, who, sensOn, null) || '').slice(0, 1500) })).filter((x) => x.text);
      // שלב 4 (תיקון משלב 3): היסטוריה מפוענחת עם מידע רגיש נשלחה למודל – בתור הזה אין proposeFact (שלא יוצע לשמור מידע רגיש כעובדה גלויה)
      sensHist = sensOn && hs.docs.some((d) => d.get('sens') === true);
      if (agent && sensHist) { const i = offered.indexOf('proposeJob'); if (i >= 0) offered.splice(i, 1); } // 3.12.2026 (שלב 6, תיקון סבב 1): אחרי מידע רגיש – אין משימה ברקע (המטרה נשמרת גלויה)
      if (agent && hs.docs.some((d) => MEM.thirdIn(d.data()))) { thirdUsed = true; for (const n of require('./lib/sec-agent-act').BLOCK3) { const i = offered.indexOf(n); if (i >= 0) offered.splice(i, 1); } } // שלב 5, תיקון סבב 1: לא מוצע (splice – שומר את agentP של הרשימה); שלב 7: גם proposeAppAction (BLOCK3)
      // גיטי ↔ מייל: מזהי המיילים שהשרת עצמו הציג ב-10 ההודעות האחרונות (mref) – רק עליהם אפשר לפעול (לא מזהה שהמודל המציא)
      if (mailOn) for (const d of hs.docs) for (const v of Array.isArray(d.get('mref')) ? d.get('mref').slice(0, 20) : []) if (MLT.ID_OK(v)) ctx.mailSeen.add(v);
      // 1.12.2026: קבצים שהשרת עצמו הכין ב-10 ההודעות האחרונות (aref) – רק אותם אפשר לצרף (sendNew בודק שוב by ותוקף)
      if (mailOn) for (const d of hs.docs) for (const v of Array.isArray(d.get('aref')) ? d.get('aref').slice(0, 10) : []) if (MLT.ATT_RE.test(v)) ctx.attSeen.add(v);
    } catch (e) { await settle(db, stf ? '_stf' : who.uid, mt, -mt.reserved, deep || auto).catch(() => {}); throw e; } // לא משאירים את השמירה מראש במונה
    turns.push({ role: 'u', text });
    // 7.12.2026 (זיכרון משותף, שלב 3): ידע נלמד – שתי קריאות (sec_kn/main בעסק, sec_gk/main בשורש), ורק פריטים שמותרים לשואל מול הכלים שמוצעים לו עכשיו.
    //   מידע בלבד: לא נכנס ל-userText ולא מוסיף כלים. כשל – בלי הידע, השיחה ממשיכה
    let kn = null, knTouch = null;
    if (knOn) {
      const kv = stf ? { uid: who.uid, role: 'emp', offered: offered.slice(), staff: stf, ch: 'app' }
        : { uid: who.uid, role: 'mgr', offered: offered.slice(), pay: payOn, ch: 'app', brLimited: brLimited === true, ds: require('./lib/sec-agent-data').allowedIds({ brLimited: brLimited === true, pay: payOn, feat: (who.biz && who.biz.features) || {} }) };
      kn = await KU().load(db, text, kv, undefined, now).catch((e) => { logger.warn('secChat: knowledge load failed', { code: e && e.code }); return null; });
      if (kn && KU().dueAny(kn.due)) knTouch = KU().touchAll(db, kn.due, now).catch(() => {}); // סבב 1, ליקוי 1: רק כשיש פריט שלא עודכן היום; לא מעכב את הקריאה למודל (מחכים לו בסוף התור)
    }
    const finNote = brLimited ? 'למנהל הזה יש הגבלת סניפים, ולכן אין לו בצ\'אט נתוני כספים ונתוני העסק. אם שואלים על כספים, משימות, קופה או הזמנות – עני בנימוס: "' + ST.TXT.brLimited + '"' : fin ? (finFrom === 'device' ? 'מהמכשיר של המנהל, נכון ל-' + ST.fmtAt(fin.at) : 'מהמראה בענן, נכון ל-' + ST.fmtAt(mirrorAt) + (stale ? ' (ישן מ-3 ימים – אמרי זאת)' : '')) : (!cfg.mirror ? 'המראה כבוי ואין נתונים מהמכשיר' : 'אין נתוני כספים');
    const bankNote = bankCond.length ? JSON.stringify(bankCond.map((r) => ({ q: r.q, a: r.a, cond: r.cond }))).slice(0, 12000) : '';
    // שלב 13ב: סיכום סבבי סריקת החנות (רק כשהתוספת פעילה; מנהל עם הגבלת סניפים – רק הסניפים שלו). כשל – בלי הסיכום, השיחה ממשיכה
    s3 = stf ? null : await require('./store3d-extra')._x.secBrief(db, who, brs, now).catch((e) => { logger.warn('secChat: store3d brief failed', { code: e && e.code }); return null; });
    // 15.11.2026: ההנחיות הקבועות של המנהל הזה בלבד (sec_mrule, ערוץ השיחה) – גוברות על ברירת המחדל בסגנון, לא על הכללים המחייבים. כשל – בלי ההנחיות
    const mr = cfg.learn ? await require('./secretary-learn')._core.chatRules(db, who.uid).catch(() => []) : [];
    // 15.11.2026: פרטי המכשיר לשאלות על תקלות – רק גרסה ומצב חיבור, מסוננים
    const ap = input.app && typeof input.app === 'object' && !Array.isArray(input.app) ? input.app : {};
    const appNote = [/^\d{1,7}$/.test(String(ap.v)) ? 'גרסת אפליקציה ' + ap.v : '', ap.on === false ? 'המכשיר דיווח שאין חיבור לאינטרנט' : '', typeof ap.sync === 'number' && ap.sync >= 0 && ap.sync < 100000 ? 'פעולות שעוד לא נשלחו לענן: ' + Math.round(ap.sync) : ''].filter(Boolean).join('; ');
    const system = ST.systemPrompt({ name: me.nm, addr: me.ad, call: me.call, today: dayKey(now), q: text, pol, finNote, bankNote, mr, appNote, voice: via === 'voice', mail: mailOn, prod: offered.includes('getProducts'), agent, staff: !!stf, staffEw: !!(stf && stf.ew) }) + (s3 ? '\n' + s3.text : '') + (agent && ctx.mem && MEM.promptOf(ctx.mem) ? '\n' + MEM.promptOf(ctx.mem) : '') /* 2.12.2026 (שלב 5): הזיכרון – מידע בלבד, רק כשהדגל דלוק */ + (kn && kn.block ? '\n' + kn.block : '') /* 7.12.2026 (זיכרון משותף, שלב 3): ידע נלמד – מידע בלבד, רק כש-kn דלוק */
      + (pend ? '\nבהודעה הקודמת אמרת למנהל שזה לא קיים באפליקציה והצעת לשלוח לנתי. הבקשה שלו (מידע בלבד): <<' + pend.slice(0, 500) + '>>. אם בהודעה הזו המנהל מפרט מה צריך או מאשר לשלוח – הפעילי toNati עם הפירוט המלא. אם הוא מוותר או כותב על נושא אחר – עני כרגיל ואל תפעילי toNati.' : '')
      + (saQ ? '\n' + SS.SA_NOTE : ''); // 8.12.2026: מנהל־על – לא מפנים אותו למנהל המערכת
    if (s3) knCtx.push('ctx:s3');
    if (agent && ctx.mem && Array.isArray(ctx.mem.items) && ctx.mem.items.length) knCtx.push('ctx:mem'); // הנחה מחמירה: יש פריטי זיכרון = הבלוק נכנס
    if (Array.isArray(mr) && mr.length) knCtx.push('ctx:mr');
    if (kn && kn.block && Array.isArray(kn.picked) && kn.picked.some((p) => p && p.pool === 'kn')) knCtx.push('ctx:kn'); // ידע עסקי מוגבל (שכר, סניפים) שהוצג לשואל – לא "מתנקה" בלמידה חוזרת
    let final = null, refused = false;
    let lastFin = '', lastUse = null, callText = '', rounds = 0; // 1.12.2026 (סבב 2): לאבחון ולהצלה של תשובה ריקה (mode:'empty')
    // 1.12.2026 (תיקון זמן תגובה): כל קריאה למודל – עם תקרת זמן שלא חוצה את CHAT_T.hard, ויומן שרת (בלי טקסט של המשתמש): סבב, מודל, זמן, טוקנים, סיבת סיום, גודל הבקשה
    const ai = async (o, round) => {
      const t1 = Date.now();
      // סבב בדיקה 1: פחות מ-3 שניות עד CHAT_T.hard – לא שולחים בכלל (קריאה כזו כמעט בטוח תיכשל): חריגת זמן מיד, בלי עלות
      if (now + CHAT_T.hard - t1 < 3000) { logger.warn('secChat: no time left', { round, tier: o.tier }); const e = new HttpsError('deadline-exceeded', 'המזכירה לא זמינה כרגע. נסו שוב בעוד דקה.', { reason: 'ai-timeout' }); e.sent = 0; throw e; }
      const tmo = Math.min(o.timeoutMs, now + CHAT_T.hard - t1);
      try {
        const r = await AI.chat(Object.assign({}, o, { timeoutMs: tmo }));
        logger.info('secChat: ai', { round, tier: o.tier, ms: Date.now() - t1, inTokens: r.usage.in, outTokens: r.usage.out, finishReason: r.finish || '', reqBytes: r.bytes || 0 });
        return r;
      } catch (e) {
        logger.warn('secChat: ai failed', { round, tier: o.tier, ms: Date.now() - t1, code: e && e.code, reason: (e && e.details && e.details.reason) || '', reqBytes: (e && e.bytes) || 0 });
        throw e;
      }
    };
    // 2.12.2026 (גיטי כסוכנת): הערכת קלט לסבב הבא (פי 2 מהאחרון, לא פחות מ-MAX_IN_ROUND), ועלות מרבית של תשובה קצרה במודל המהיר בלי חשיבה
    const inEst = () => Math.max(MAX_IN_ROUND, 2 * ((lastUse && lastUse.in) || 0));
    const fastEst = () => AI.costMc('fast', { in: inEst(), out: 2048 });
    // 2.12.2026 (גיטי כסוכנת, שלב 3): חיפוש באינטרנט נספר ב-costNow (webUse), ונשלח רק כשנשאר לו מקום בשמירה מראש יחד עם תשובה קצרה, ובתוך זמן התור
    if (agent) ctx.web = { use: webUse, sx: webSx, room: (mc) => costNow() + mc + fastEst() <= mt.reserved, left: () => now + CHAT_T.hard - Date.now() };
    let slow = '', slowErr = null, fb = false; // slow: 'timeout' (קריאה חרגה מהזמן אחרי שהכלים כבר החזירו נתונים) | 'budget' (עבר CHAT_T.budget)
    try {
      for (let round = 0; round < LIM.rounds && final === null && !refused; round++) {
        // שומר תקציב: אחרי CHAT_T.budget – לא עוד סבב כלים; עונים בקצרה ממה שנאסף (למטה)
        if (round > 0 && results.length && Date.now() - now > CHAT_T.budget) { slow = 'budget'; break; }
        // 2.12.2026 (גיטי כסוכנת, רק כשהדגל דלוק): שומר עלות – סבב נוסף ועוד תשובה קצרה לא חוצים את השמירה מראש (גם אם הקלט גדל מעבר ל-MAX_IN_ROUND)
        if (agent && round > 0 && results.length && costNow() + AI.costMc(tier, { in: inEst(), out: outMaxOf(tier, LIM.think) }) + fastEst() > mt.reserved) { slow = 'budget'; logs.push(['agentCost']); break; }
        // 16.12.2026: אחרי שהכלים החזירו נתונים – תקרת פלט גדולה (תשובה מלאה / קובץ ארוך), רק כשהעלות המרבית נכנסת בשמירה מראש יחד עם תשובה קצרה
        const big = agent && results.length > 0 && costNow() + AI.costMc(tier, { in: inEst(), out: AG.OUT_BIG + 2 * LIM.think }) + fastEst() <= mt.reserved;
        const askDeep = agent && !stf && round === 0 && tier === 'fast';
        let r;
        pg.step(round === 0 ? (tier === 'deep' ? 'חושבת לעומק על השאלה' : 'מבינה את השאלה') : 'מנסחת את התשובה');
        try {
          r = await ai(Object.assign({ tier, system, turns, tools: ST.declsOf(offered, { agent }).concat(askDeep ? [AG.DEEP_DECL] : []), timeoutMs: big ? CHAT_T.big : CHAT_T.call, noCalls: round === LIM.rounds - 1 }, LIM.think ? { think: LIM.think } : {}, big ? { out: AG.OUT_BIG } : {}), round); // סבב אחרון: בלי כלים – עונים עם מה שנאסף
        } catch (e) {
          // חריגת זמן אחרי שהכלים כבר החזירו נתונים – לא מפילים את כל התור: ניסיון אחד במודל המהיר עם נתונים מקוצרים (למטה)
          if (isTimeout(e) && results.length) { slow = 'timeout'; slowErr = e; sent += e.sent ? 1 : 0; rounds++; break; }
          throw e;
        }
        sent += r.sent || 0; usage.in += r.usage.in; usage.out += r.usage.out;
        rounds++; lastFin = r.finish || ''; lastUse = r.usage;
        if (!r.calls.length) { final = r.text; break; }
        if (r.text && String(r.text).trim()) callText = (callText ? callText + '\n' : '') + String(r.text).trim(); // טקסט שהגיע יחד עם קריאות לכלים – נשמר לגיבוי
        // 16.12.2026: המודל המהיר ביקש לחשוב לעומק – התור מתחיל מחדש במודל האיכותי (הקריאה עצמה לא נכנסת להיסטוריה). אין מקום בתקרה – ממשיכים במהיר, בלי שגיאה
        if (askDeep && r.calls.some((c) => c.name === 'thinkDeep')) {
          const L2 = AG.limitsOf(true, 'deep'), used = costNow();
          const want = used + withKn(withMem(reserveOf('deep', L2.rounds, L2.think) + WEB.reserveMc(), 'deep', L2.rounds), knOn, 'deep', L2.rounds);
          const need = used + reserveOf('deep', 2, L2.think) + fastEst();
          const up = await topUp(db, mt, need, want).catch((e) => { logger.warn('secChat: deep top-up failed', { code: e && e.code }); return false; });
          logs.push(['autoDeep', up ? 'ok' : 'no-room']);
          if (up) { usageF.in += usage.in; usageF.out += usage.out; usage.in = 0; usage.out = 0; tier = 'deep'; auto = true; LIM = L2; pg.step('חושבת לעומק על השאלה'); } // מה שכבר נוצל – במחיר המהיר
          r.calls = r.calls.filter((c) => c.name !== 'thinkDeep');
          if (up || !r.calls.length) continue;
        }
        const calls = r.calls.slice(0, LIM.calls);
        turns.push({ role: 'call', calls });
        const res = [];
        for (const c of calls) {
          // כלי שלא הוצע בערוץ/בהרשאה הזו – לא מופעל, גם אם המודל ביקש (נרשם ביומן)
          if (!offered.includes(c.name)) { denied.push(String(c.name).slice(0, 40)); logs.push(['toolDenied', String(c.name).slice(0, 40)]); res.push({ name: c.name, data: { error: 'not-available', note: 'הכלי לא זמין' } }); continue; }
          if (c.name === 'refuseOffTopic') { refused = true; break; }
          // שלב 4 (תיקון משלב 3): בתור שבו המודל ראה מידע רגיש (הכלי הופעל, או היסטוריה רגישה) – אין הצעת עובדה. הכרטיס נשמר גלוי, והעובדה נמסרת אחר כך למודל בלי הגנה
          if (c.name === 'proposeFact' && (sensUsed || sensHist)) { denied.push('proposeFact'); logs.push(['toolDenied', 'proposeFact', '', 'sens']); res.push({ name: c.name, data: { error: 'not-available', note: 'אחרי שימוש במידע רגיש אי אפשר להציע לשמור עובדה בשיחה הזו. אפשר לשמור במסך "מידע על העסק".' } }); continue; }
          if (require('./lib/sec-agent-act').BLOCK3.includes(c.name) && (sensUsed || sensHist || thirdUsed)) { const mem = c.name === 'proposeMemory'; denied.push(c.name); logs.push(['toolDenied', c.name, '', 'sens']); res.push({ name: c.name, data: { error: 'not-available', note: thirdUsed ? (mem ? 'אחרי קריאת מייל, דף או הודעות של אחרים אי אפשר להציע לזכור בשיחה הזו. אם בעל העסק רוצה – שיכתוב בעצמו בהודעה חדשה מה לזכור.' : 'אחרי קריאת מייל, דף או הודעות של אחרים אי אפשר להכין פעולה בשיחה הזו. אם בעל העסק רוצה – שיכתוב בעצמו בהודעה חדשה מה לרשום.') : (mem ? 'אחרי שימוש במידע רגיש אי אפשר להציע לזכור בשיחה הזו.' : 'אחרי שימוש במידע רגיש אי אפשר להכין פעולה בשיחה הזו.') } }); continue; } // 2.12.2026 (שלב 5): הכרטיס נשמר גלוי; 3.12.2026 (שלב 7): BLOCK3 – גם proposeAppAction
          if (c.name === 'proposeJob' && (sensUsed || sensHist)) { denied.push('proposeJob'); logs.push(['toolDenied', 'proposeJob', '', 'sens']); res.push({ name: c.name, data: { error: 'not-available', note: 'אחרי שימוש במידע רגיש אי אפשר להציע משימה ברקע בשיחה הזו.' } }); continue; } // 3.12.2026 (שלב 6, תיקון סבב 1): כמו proposeFact
          if (c.name === 'getEmployeeNotes') sensUsed = true; // שלב F: תור שקרא הערות עובדים – נשמר מוצפן (sens), כמו מידע רגיש
          if (agent && MEM.THIRD.has(c.name)) { thirdUsed = true; for (const n of require('./lib/sec-agent-act').BLOCK3) { const i = offered.indexOf(n); if (i >= 0) offered.splice(i, 1); } } // שלב 5, תיקון סבב 1: מהסבב הבא – הכלי לא מוצע; שלב 7: גם proposeAppAction (BLOCK3)
          const t2 = Date.now(), dr0 = ctx._prodDocs || 0;
          pg.step(PROG.toolStep(c.name));
          const data = await ST.runTool(c.name, c.args, ctx);
          const tgt = data._tgt, at0 = data._at; delete data._tgt; delete data._at;
          // 1.12.2026: יומן שרת לכל כלי – שם, זמן, גודל הפלט (ובכלי המוצרים – כמה מסמכים נקראו). בלי תוכן
          logger.info('secChat: tool', Object.assign({ round, name: String(c.name).slice(0, 40), ms: Date.now() - t2, outBytes: jsonBytes(data) }, (ctx._prodDocs || 0) > dr0 ? { docsRead: ctx._prodDocs - dr0 } : {}));
          results.push({ name: c.name, data, src: ST.sourceOf(c.name, c.args, ctx, at0) });
          res.push({ name: c.name, data });
          logs.push(['tool', c.name, tgt, argNote(c.args, c.name)]);
          if (agent && sensUsed) { const i = offered.indexOf('proposeJob'); if (i >= 0) offered.splice(i, 1); } // 3.12.2026 (שלב 6, תיקון סבב 1): מהסבב הבא proposeJob לא מוצע
        }
        if (!refused) turns.push({ role: 'res', results: res });
      }
      // 1.12.2026: חריגת זמן / תקציב אחרי שהכלים החזירו נתונים – תשובה קצרה אחת במודל המהיר, בלי כלים, עם תוצאות מקוצרות.
      // רק בתוך השמירה מראש (MAX_ROUNDS קריאות); אחרת – השגיאה המקורית, כמו קודם
      if (slow && !refused && final === null) {
        pg.step('מסכמת את מה שמצאתי');
        if (rounds >= LIM.rounds) { if (slowErr) throw slowErr; }
        else {
          fb = true;
          logger.warn('secChat: slow turn – short answer', { why: slow, elapsedMs: Date.now() - now, rounds, tools: results.map((x) => x.name).slice(0, 10) });
          const r = await ai({ tier: 'fast', system: system + '\n' + EMPTY_DATA, turns: compactTurns(turns), tools: ST.declsOf(offered, { agent }), timeoutMs: CHAT_T.fallback, noCalls: true }, rounds);
          sent += r.sent || 0; usageF.in += r.usage.in; usageF.out += r.usage.out; rounds++;
          final = r.calls.length ? null : r.text;
          logs.push(['slowAnswer', slow, '', final && String(final).trim() ? 'ok' : 'empty']);
        }
      }
      // 1.12.2026 (סבב 2): אין תשובה במילים – ליומן השרת סיבת הסיום והטוקנים (בלי טקסט של המשתמש), ואז סבב אחד נוסף בלי כלים:
      // כשהכלים כבר החזירו נתונים – "עני בקצרה ממה שנאסף"; כשהפלט נחתך (MAX_TOKENS) – אותה בקשה, בקצרה. לכל היותר קריאה נוספת אחת
      if (!refused && (final === null || !String(final).trim())) {
        logger.warn('secChat: empty answer', { finish: lastFin, usage: lastUse, rounds, tools: results.map((x) => x.name).slice(0, 10), withText: !!callText });
        // תיקון סבב 1 (בודק, ליקוי 1): הדגל דלוק – הניסיון החוזר במודל המהיר בלי חשיבה (במחיר שלו, usageF), ורק אם הוא נכנס בשמירה מראש
        const agentNoRoom = agent && costNow() + fastEst() > mt.reserved;
        if (agentNoRoom) logs.push(['agentCost', 'retry']);
        if ((results.length || lastFin === 'MAX_TOKENS') && rounds < LIM.rounds && !fb && !agentNoRoom) { // סבב בדיקה 1: רק בתוך השמירה מראש (reserveOf = MAX_ROUNDS סבבים); אחרי התשובה הקצרה – לא עוד ניסיון
          const brief = results.length ? EMPTY_DATA : EMPTY_LONG;
          const r = await ai({ tier: agent ? 'fast' : tier, system: system + '\n' + brief, turns, tools: ST.declsOf(offered, { agent }), timeoutMs: CHAT_T.call, noCalls: true }, rounds);
          sent += r.sent || 0;
          if (agent) { usageF.in += r.usage.in; usageF.out += r.usage.out; } else { usage.in += r.usage.in; usage.out += r.usage.out; }
          final = r.calls.length ? null : r.text;
          if (!final || !String(final).trim()) logger.warn('secChat: empty answer after retry', { finish: r.finish || '', usage: r.usage, kind: results.length ? 'data' : 'long' });
          logs.push(['emptyRetry', results.length ? 'data' : 'long', '', final && String(final).trim() ? 'ok' : 'empty']);
        }
        if ((final === null || !String(final).trim()) && callText) final = callText; // הטקסט שהגיע עם הקריאות לכלים – עדיף על "לא הצלחתי"
      }
    } catch (e) {
      const realSent = sent + (e && e.sent ? 1 : 0);
      await settle(db, stf ? '_stf' : who.uid, mt, realSent ? costNow() - mt.reserved : -mt.reserved, deep || auto).catch(() => {});
      if (stf) await STF.useAdd(db, FieldValue, monthKey(now), who.uid, realSent ? costNow() : 0).catch(() => {}); // 3.12.2026 (שלב 8)
      if (logs.length && !stf) await writeLogs(db, who.uid, logs).catch(() => {}); // תיקון סבב 1 (שלב 8): עובד – שום שורה ביומן (מנהלים קוראים אותו)
      if (knTouch) await knTouch;
      throw e;
    }
    if (knTouch) await knTouch; // 7.12.2026 (זיכרון משותף, שלב 3): עדכון tu שהתחיל לפני הקריאה למודל – מסתיים לפני סוף הפונקציה
    // 3.12.2026 (גיטי כסוכנת, שלב 6): התור נגמר בלי סיום (תקציב זמן/עלות או כל הסבבים) והדגל דלוק – כרטיס "להמשיך ברקע?" (proposeJob, בלי כתיבה). לא אחרי מידע רגיש
    if (agent && !refused && (slow || rounds >= LIM.rounds) && results.length && !sensUsed && !sensHist && !natiDone && offered.includes('proposeJob') && !cards.some((c) => c && c.k === 'job') && text.length >= 3) { const jr = await require('./lib/sec-agent-job').run('proposeJob', { goal: text.slice(0, require('./lib/sec-agent-job').GOAL_MAX), steps: require('./lib/sec-agent-job').MORE_STEPS }, ctx).catch(() => null); if (jr && jr.proposed) logs.push(['jobOffer']); }
    if (refused) { reply = agent ? ST.TXT.offTopicAgent : ST.TXT.offTopic; mode = 'offTopic'; logs.push(['offTopic']); } // 2.12.2026: הדגל דלוק – הנוסח החדש
    else if (final === null || !String(final).trim()) { reply = lastFin === 'MAX_TOKENS' && results.length ? 'הרשימה ארוכה מדי לתשובה או לקובץ אחד. אפשר לבקש בחלקים – למשל קובץ לכל חודש, או רק חלק מהספקים.' : 'לא הצלחתי להשלים את התשובה. נסו לשאול שוב, בקצרה.'; mode = 'empty'; }
    else reply = final;
    // 29.11.2026 (סבב שינוי 2): הנוסחים הקבועים – גוברים על הטקסט של המודל
    if (natiDone) { reply = NXS; mode = 'ok'; } else if (noexSaid && mode === 'ok') reply = NX;
    // 10.12.2026 (סבב בדיקה 1, ליקוי 1): sendWebFile הציע יעד – השרת קובע את התשובה: שאלת האישור כלשונה, בלי טקסט של המודל (שקרא תוכן מאתר) ובלי verify
    else if (!refused && ctx._web && ctx._web.asked && ctx._web.prop) { reply = ctx._web.asked; mode = 'ok'; gfAsk = ctx._web.prop; logs.push(['grpFileAsk', '', '', String(gfAsk.c.length)]); }

    // 13.12.2026: גיטי עצרה לפני כשל סופי אחרי חסימה של אתר רשמי – השרת מציג בעצמו את השאלה / ההורדה דרך הטלפון / "פתח והורד"
    if (!refused && !gfAsk && !natiDone && !noexSaid && !sensUsed && !sensHist && ctx._web && ctx._web.fileOpen) { // סבב בדיקה 1: לא בתור רגיש ולא אחרי נוסח noFeature
      const de = await require('./lib/sec-agent-grpfile-dev').endTurn(ctx, now).catch(() => null);
      if (de && de.asked && ctx._web.prop) { reply = de.say; mode = 'ok'; gfAsk = ctx._web.prop; logs.push(['grpFileAsk', '', '', String(gfAsk.c.length)]); }
      else if (de && de.say) { reply = de.say; mode = 'ok'; }
    }
  }

  // אחרי המודל: כללי ניסוח מחייבים, בדיקת מספרים ומקורות (80, 5.4), רעננות (44)
  let srcs = [], nums = [], unverified = [];
  if (mode === 'ok' && !gfAsk && !gfFixed) { // הצעת קובץ / אישור – נוסח קבוע של השרת, כמו שהוא
    const pp = ST.applyPolicy(reply, pol, results);
    // שלב 13ב: מספרים מסיכום הסריקה מקבלים מקור (אחרון – תוצאות הכלים קודמות)
    const pool = s3 ? results.concat([{ name: 'store3d', data: { text: s3.text }, src: { k: 'store3d', l: 'סיכום סבבי סריקת החנות · נתוני הענן', at: s3.at, atText: ST.fmtAt(s3.at), s: '' } }]) : results;
    const v = ST.verify(pp.text, pool, text);
    srcs = v.srcs; nums = v.nums; unverified = v.unverified;
    // שלב 3: תשובה מתוך "מידע על העסק", מידע רגיש או יומן – המקור מוצג גם כשאין בה מספרים
    // 2.12.2026 (גיטי כסוכנת, שלב 3): גם חיפוש באינטרנט וקריאת דף – המקור מוצג גם בלי מספרים (הכלים מוצעים רק כשהדגל דלוק)
    for (const r of results) if (['getBusinessFacts', 'getSensitiveInfo', 'getCalendar', 'getEmployeeNotes', 'getStaffRequests', 'getPendingQueue', 'getShifts', 'getStock', 'searchMail', 'readMail', 'webSearch', 'readPage'].includes(r.name) && !r.data.error && !srcs.some((x) => x.k === r.src.k && x.l === r.src.l)) srcs.push(r.src);
    reply = v.text + (pp.notes.length ? '\n\n' + pp.notes.join('\n') : '');
    const usedFin = results.some((r) => ST.FIN_TOOLS.includes(r.name) || r.name === 'getPayroll');
    if (stale && usedFin) reply += '\n\nשימו לב: נתוני הכספים נכונים ל-' + ST.fmtAt(mirrorAt) + ' – לפני יותר מ-3 ימים. כדאי לפתוח את האפליקציה במכשיר שבו נשמרים הנתונים כדי לעדכן.';
    if (unverified.length) logs.push(['unverified', '', '', String(unverified.length)]);
  }
  const ideas = results.filter((r) => r.name === 'getImprovementIdeas').flatMap((r) => (r.data.ideas || []).map((x) => ({ key: x.key, seen: x.seen }))).slice(0, 5);
  const th = results.filter((r) => (r.name === 'getCashflowForecast' || r.name === 'simulateScenario')).map((r) => r.data.withScenario || r.data).find((d) => d && d.suggestedThreshold > 0);
  let u = { pct: null, saving: mode === 'saving' };
  if (mt && mode !== 'saving') u = await settle(db, stf ? '_stf' : who.uid, mt, (sent ? costNow() : 0) - mt.reserved, deep || auto);
  else { const [us, cs] = await Promise.all([db.doc('sec_cfg/use').get(), db.doc('sec_cfg/cap').get()]); const x = usageOf(us, capOf(cs), Date.now()); u = { pct: x.pct, saving: !!x.saving }; }
  if (stf) await STF.useAdd(db, FieldValue, monthKey(now), who.uid, mt && mode !== 'saving' && sent ? costNow() : 0).catch((e) => logger.warn('secChat: staff usage failed', { code: e && e.code })); // 3.12.2026 (שלב 8): ניצול לכל עובד (מספרים בלבד). תיקון סבב 1: שורה נפרדת אחרי ה-if/else של settle – מסלול המנהל כמו ב-main

  pg.step('שומרת את התשובה');
  if (request && typeof request === 'object') request.__pgSens = !!(sensUsed || sensHist || (pol && pol.sensitive)); // 13.12.2026: תוכן ההתראה – רק בלי מידע רגיש
  // שמירת השיחה (רק השרת כותב) + יומן לכל כלי (10.7; שאלה על עובד – עם tgt, 6.3 כלל 7)
  const b = db.batch();
  if (gfAsk) b.set(db.doc('sec_stq/f' + who.uid), gfAsk); // 10.12.2026: ההצעה נשמרת רק עם התשובה שהציגה אותה – תור שנכשל לא משאיר הצעה
  const col = db.collection(`sec_chat/${who.uid}/m`);
  const ua = col.doc(), aa = col.doc();
  const am = { t: now + 1, role: 'a', text: reply, mode, deep, src: srcs.map((x) => ({ k: x.k, l: x.l, at: x.at, s: x.s })) };
  if (auto) am.auto = true; // 2.12.2026 (גיטי כסוכנת): מעבר אוטומטי למודל האיכותי – ליומן
  if (agent && mode !== 'saving') am.tl = [...new Set(results.map((r) => String(r.name).slice(0, 40)))].slice(0, 20 - knCtx.length).concat(knCtx); // 2.12.2026 (שלב 5, תיקון סבב 1): שמות הכלים שהופעלו בתור (בלי תוכן) – לסינון הסיכום היומי ולחסימת proposeMemory. תוספת בלבד, רק כשהדגל דלוק
  if (sensUsed) {
    // תיקון סבב 1: תור שהשתמש במידע רגיש – שאלה ותשובה נשמרות מוצפנות (sec-sens, AAD = נתיב ההודעה), בלי טקסט קריא במסד ובגיבוי
    const key = SENS.SEC_SENS_KEY.value();
    b.set(ua, Object.assign({ t: now, role: 'u', text: '', sens: true, box: SENS.seal(key, who.bizId, ua.path.replace(/^b\/[^/]+\//, ''), { text }), deep }, via ? { via } : {}));
    am.sealed = { text: '', sens: true, box: SENS.seal(key, who.bizId, aa.path.replace(/^b\/[^/]+\//, ''), { text: reply }) };
  } else b.set(ua, Object.assign({ t: now, role: 'u', text, deep }, via ? { via } : {}));
  if (asOf && srcs.some((x) => x.at === asOf)) am.asOf = asOf;
  if (stale) am.stale = true;
  if (ideas.length) am.ideas = ideas;
  if (th) am.th = th.suggestedThreshold;
  // הצעת כלל ניתוב – בנוסף לתשובה (לא במקומה). לא בתור עם מידע רגיש (ההוראה נשמרת בכרטיס בטקסט גלוי)
  if (rt && !sensUsed) {
    cards.splice(Math.min(cards.length, 7), 0, { k: 'route', id: 'rt' + require('node:crypto').randomBytes(8).toString('hex'), kind: rt.kind, dest: rt.dest, instr: text.slice(0, 300) });
    logs.push(['route', rt.kind + ':' + rt.dest]);
  }
  if (cards.length) am.cards = cards.slice(0, 8);
  for (const q of require('./lib/sec-agent-act').queueOf(am.cards || [], who.uid, now, aa.id)) b.create(db.doc('sec_actq/' + q.id), q.doc); // 3.12.2026 (שלב 7ב): "לבד" – הרישום נשמר בתור בענן יחד עם התשובה (create – פעם אחת); המכשיר קולט ל-S.tx
  if (mailNew.length) am.mref = [...new Set(mailNew)].filter((v) => MLT.ID_OK(v)).slice(0, 20); // 29.11.2026 (גיטי ↔ מייל): תוספת בלבד
  if (webSx.length) am.sx = webSx.slice(0, 3); // 2.12.2026 (שלב 3, תיקון סבב 1): הצעות החיפוש של Google – חובה להציג עם תשובה שמבוססת על חיפוש. תוספת בלבד
  if (attFiles.length) am.files = attFiles.filter((f) => f && MLT.ATT_RE.test(f.id)).slice(0, 10).map((f) => ({ id: f.id, fn: String(f.fn || 'file.pdf').slice(0, 120) })); // סבב 2: כרטיס "הצגה" – תוספת בלבד
  if (attNew.length) am.aref = attNew.filter((v) => MLT.ATT_RE.test(v)).slice(0, 10); // 1.12.2026: קבצים שהוכנו בתור הזה – תוספת בלבד
  if (mode === 'bank') {
    am.src = [{ k: 'bank', l: 'בנק התשובות – "' + String(bank.q).slice(0, 60) + '"', at: bank.rule.upd || bank.rule.t || now, s: 'bank' }];
    b.set(db.doc('sec_usage/' + monthKey(now)), { bank: FieldValue.increment(1), upd: now }, { merge: true }); // המונה שמוכיח "בלי AI"
  }
  { const sealed = am.sealed; delete am.sealed; b.set(aa, sealed ? Object.assign({}, am, sealed) : am); } // התשובה עכשיו (למנהל עם הרשאה) – בטקסט; במסד – מוצפנת
  // תיקון סבב 1 (שלב 8, ליקוי 2): הודעה של עובד לא נרשמת ב-sec_log – שם כלי, toolDenied, policy, offTopic, bank + מזהה כלל מעידים על התוכן, וכל מנהל קורא את היומן.
  //   מה שהמנהל רואה על עובד: ניצול בלבד (sec_usage.st, op stfUse)
  for (const l of stf ? [] : logs) b.set(db.collection('sec_log').doc(), logData(who.uid, l[0] === 'tool' || l[0] === 'toolDenied' || l[0] === 'sensTool' ? 'sec' : 'auto', l[0], { tgt: l[2], note: [l[1], l[3]].filter(Boolean).join(' ') }));
  // 1.12.2026: יומן "בקשות שגיטי לא ביצעה" (sec_unmet בשורש, מנהל־על בלבד – secAppQ op:'unmet'). רק סירוב בפועל לפי הכלים (לא ניחוש מהטקסט):
  // noFeature, refuseOffTopic, כלי שלא הוצע (toolDenied), כלי שהחזיר not-available. לא בתור עם מידע רגיש. כשל – ליומן השרת בלבד, התשובה לא נפגעת
  // סבב בדיקה 1: הכתיבה רצה במקביל לשמירת השיחה (לא מעכבת את התשובה), וכשל בה לא מפיל אותה
  const why = [], tl = [];
  let unmetP = null;
  if (noexSaid) why.push('noFeature');
  if (mode === 'offTopic') why.push('offTopic');
  if (denied.length) { why.push('toolDenied'); tl.push(...denied); }
  const na = results.filter((r) => r.data && r.data.error === 'not-available' && r.name !== 'toNati').map((r) => r.name);
  if (na.length) { why.push('notAvail'); tl.push(...na); }
  if (why.length && !pol.sensitive && !sensUsed && !sensHist && !stf) { // 3.12.2026 (שלב 8): עובד – לא נרשם (הטקסט שלו לא מוצג לאף מנהל)
    const an = who.admin && who.admin.exists && typeof who.admin.get('name') === 'string' ? who.admin.get('name').slice(0, 80) : '';
    unmetP = Promise.resolve().then(() => UNMET.write({ t: now, biz: String(who.bizId || ''), bizName: String((who.biz && who.biz.name) || '').slice(0, 80), uid: who.uid, name: an, text: text.slice(0, 500), why, tools: [...new Set(tl)].map((x) => String(x).slice(0, 40)).slice(0, 10), st: 'open' }))
      .catch((e) => logger.warn('secChat: unmet log failed', { code: e && e.code }));
  }
  await b.commit();
  // 15.11.2026: ההצעות (עובדה / אירוע) יודעות באיזו הודעה הכרטיס שלהן – כדי לרשום עליה "אושר" / "בוטל" (גם כשמאשרים מלשונית אחרת). כשל – לא עוצר את התשובה
  const props = (am.cards || []).filter((c) => c.k === 'fact' || c.k === 'cal');
  if (props.length) { const b2 = db.batch(); for (const c of props) b2.update(db.doc((c.k === 'fact' ? 'sec_facts/' : 'sec_cal/') + c.id), { mid: aa.id }); await b2.commit().catch((e) => logger.warn('secChat: card mid failed', { code: e && e.code })); }
  if (unmetP) await unmetP;
  return { ok: true, id: aa.id, reply, mode, deep, src: am.src, cards: am.cards || [], files: am.files || [], ...(am.sx ? { sx: am.sx } : {}), nums, unverified, asOf: am.asOf || null, asOfText: am.asOf ? ST.fmtAt(am.asOf) : '', finFrom, stale, ideas, th: am.th || null, pct: u.pct, saving: u.saving, tools: results.map((r) => r.name), offered, denied, brLimited };
}
function argNote(a, name) {
  if (name === 'getSensitiveInfo' || name === 'getEmployeeNotes' || name === 'proposeMemory') return ''; // proposeMemory (2.12.2026, שלב 5): בלי תוכן הזיכרון ביומן // תיקון סבב 1: בלי שם העובד או טקסט מהמודל ביומן – רק שם הכלי
  // 29.11.2026 (גיטי ↔ מייל): ביומן רק מזהה, ימים, סוג ומספר – בלי מילות החיפוש, טקסט או כתובות שהמודל כתב
  if (MLT.NAMES.includes(name)) return a && typeof a === 'object' ? ['mail', 'days', 'action', 'to', 'mode', 'link', 'file'].filter((k) => a[k] !== undefined && !(name === 'proposeNewEmail' && k === 'to'))
    .map((k) => k + '=' + String(a[k]).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, k === 'mail' ? 80 : 12)).concat(Array.isArray(a.attach) && a.attach.length ? ['att=' + a.attach.length] : []).join(',').slice(0, 200) : '';
  if (!a || typeof a !== 'object') return '';
  // בלי תוכן רגיש: רק שמות שדות וערכים קצרים (חודש, טווח, שם ספק/עובד)
  return Object.entries(a).slice(0, 4).map(([k, v]) => String(k).slice(0, 16) + '=' + String(v).replace(CTRL, '').slice(0, 30)).join(',');
}
async function writeLogs(db, uid, logs) {
  const b = db.batch();
  for (const l of logs) b.set(db.collection('sec_log').doc(), logData(uid, 'sec', l[0], { tgt: l[2], note: [l[1], l[3]].filter(Boolean).join(' ') }));
  await b.commit();
}

// ---------- מנהל־על ----------
async function superIn(request, feature) {
  const who = await requireStaff(request, feature ? { feature: 'secretary' } : undefined);
  if (!who.superadmin) throw deny('not-superadmin', 'הפעולה מותרת למנהל המערכת בלבד');
  return who;
}
function auditRef(bizId) { return getFirestore().collection(`b/${bizId}/audit`).doc(); }

async function adminsOf(db) {
  const s = await db.collection('admins').get();
  return s.docs.map((d) => ({ uid: d.id, email: typeof d.get('email') === 'string' ? d.get('email') : '' }));
}

// secAdminGet({bizId}) – למסך מנהל־על (גם כשהתוספת כבויה, כדי להכין לפני הפעלה)
async function secAdminGet(request) {
  inputObject(request);
  const who = await superIn(request);
  const db = T.tdb();
  const [cs, cap, admins, med, ecap, euse] = await Promise.all([db.doc('sec_cfg/main').get(), db.doc('sec_cfg/cap').get(), adminsOf(db), db.doc('sec_cfg/media').get(), db.doc('sec_cfg/edbx_cap').get(), db.doc('sec_cfg/edbx_use').get()]);
  const cfg = cfgOf(cs, who.bizId);
  const consent = {};
  for (const [u, m] of Object.entries(cfg.mgr)) if (m && typeof m === 'object' && m.cv) consent[u] = { ver: m.cv, at: m.ca || null, cur: m.cv === CONSENT_VER };
  return {
    bizId: who.bizId, on: who.biz.features.secretary === true,
    mode: cfg.mode, mainUid: cfg.mainUid, emp: cfg.emp, empDefault: empDefault(who.bizId),
    pay: Object.fromEntries(admins.map((a) => [a.uid, cfg.pay[a.uid] === true])),
    sens: Object.fromEntries(admins.map((a) => [a.uid, cfg.sens[a.uid] === true])),
    capCents: cap.exists && Number.isInteger(cap.get('capCents')) ? cap.get('capCents') : null,
    edbCapCents: ecap.exists && Number.isInteger(ecap.get('capCents')) ? ecap.get('capCents') : null, // 7.12.2026: דף אכיל – תיקונים אוטומטיים
    edbUseCents: euse.exists && euse.get('m') === dayKey(Date.now()).slice(0, 7) ? Math.round((Number(euse.get('mc')) || 0) / 1000) : 0,
    rate: cfg.rate, rateDefault: { hour: RATE_HOUR, day: RATE_DAY },
    media: mediaOf(med), mediaSet: med.exists, mediaDefault: MEDIA_DEF, mediaMax: MEDIA_MAX, // 15.11.2026: הגבלות קול/תמונה/סרטון לעסק
    mailChat: cfg.mailChat, // 29.11.2026 (גיטי ↔ מייל): כלי המייל בשיחה – כבוי כברירת מחדל
    agent: cfg.agent, agentUids: cfg.agentUids, // 2.12.2026 (גיטי כסוכנת): לכל העסק / רק למשתמשים האלה – כבוי כברירת מחדל
    admins, consent, consentVer: CONSENT_VER,
  };
}

// secAdminSetCfg({bizId, mode?, mainUid?, emp?, pay?: {uid: bool}, capCents?}) – רק שדות שנשלחו משתנים
async function secAdminSetCfg(request) {
  const input = inputObject(request);
  const who = await superIn(request);
  const known = ['mode', 'mainUid', 'emp', 'pay', 'sens', 'capCents', 'rate', 'media', 'mailChat', 'agent', 'agentUids', 'edbCapCents'];
  for (const k of Object.keys(input)) if (!known.includes(k)) throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 30));
  const db = T.tdb();
  const [cs, admins] = await Promise.all([db.doc('sec_cfg/main').get(), adminsOf(db)]);
  const cur = cfgOf(cs, who.bizId);
  const isAdmin = (u) => admins.some((a) => a.uid === u);
  const upd = {}; const notes = [];
  if (input.mode !== undefined) {
    if (!['all', 'main'].includes(input.mode)) throw bad('bad-mode', 'מצב מנהלים לא תקין');
    upd.mode = input.mode; notes.push('mode=' + input.mode);
  }
  if (input.mainUid !== undefined) {
    if (input.mainUid !== '' && (typeof input.mainUid !== 'string' || !UID_RE.test(input.mainUid) || !isAdmin(input.mainUid))) throw bad('bad-main', 'המנהל הראשי חייב להיות מנהל של העסק');
    upd.mainUid = input.mainUid; notes.push('main=' + (input.mainUid ? 'set' : 'none'));
  }
  const mode = upd.mode || cur.mode, mainUid = upd.mainUid !== undefined ? upd.mainUid : cur.mainUid;
  if (mode === 'main' && (!mainUid || !isAdmin(mainUid))) throw bad('need-main', 'במצב "מנהל ראשי בלבד" צריך לבחור מנהל ראשי');
  if (input.emp !== undefined) {
    if (typeof input.emp !== 'boolean') throw bad('bad-emp', 'ערך לא תקין');
    upd.emp = input.emp; notes.push('emp=' + (input.emp ? 'on' : 'off'));
  }
  if (input.mailChat !== undefined) {
    // 29.11.2026 (גיטי ↔ מייל): מתג כלי המייל בשיחה עם גיטי לעסק הזה (ברירת מחדל כבוי)
    if (typeof input.mailChat !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    upd.mailChat = input.mailChat; notes.push('mailChat=' + (input.mailChat ? 'on' : 'off'));
  }
  if (input.agent !== undefined) {
    // 2.12.2026 (גיטי כסוכנת, שלב 1): הדגל לכל העסק (ברירת מחדל כבוי)
    if (typeof input.agent !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    upd.agent = input.agent; notes.push('agent=' + (input.agent ? 'on' : 'off'));
  }
  if (input.agentUids !== undefined) {
    // 2.12.2026: הדגל רק למשתמשים האלה – רשימה של עד AG.UIDS_MAX מזהים קצרים; [] = לאף אחד. מחליפה את הרשימה הקודמת
    const L = AG.cleanUids(input.agentUids);
    if (!L) throw bad('bad-input', 'רשימת משתמשים לא תקינה (עד ' + AG.UIDS_MAX + ' מזהים)');
    upd.agentUids = L; notes.push('agentUids=' + L.length);
  }
  if (input.pay !== undefined) {
    const p = input.pay;
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length > 50) throw bad('bad-pay', 'מתגי שכר לא תקינים');
    for (const [u, v] of Object.entries(p)) {
      if (!UID_RE.test(u) || !isAdmin(u) || typeof v !== 'boolean') throw bad('bad-pay', 'מתג שכר – רק למנהל של העסק, כן/לא');
      upd['pay.' + u] = v; notes.push('pay:' + u + '=' + (v ? 'on' : 'off'));
    }
  }
  if (input.sens !== undefined) {
    // שלב 3: הרשאה אישית למידע רגיש על עובדים (10.8 המלצה 2) – כמו מתג השכר
    const p = input.sens;
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length > 50) throw bad('bad-sens', 'הרשאות מידע רגיש לא תקינות');
    for (const [u, v] of Object.entries(p)) {
      if (!UID_RE.test(u) || !isAdmin(u) || typeof v !== 'boolean') throw bad('bad-sens', 'הרשאת מידע רגיש – רק למנהל של העסק, כן/לא');
      upd['sens.' + u] = v; notes.push('sens:' + u + '=' + (v ? 'on' : 'off'));
    }
  }
  let cap; // undefined = בלי שינוי; null = ניקוי התקרה; מספר = תקרה בסנטים
  if (input.capCents !== undefined) {
    if (input.capCents !== null && (!Number.isInteger(input.capCents) || input.capCents < 0 || input.capCents > MAX_CAP_CENTS)) throw bad('bad-cap', 'תקרה: מספר שלם של דולרים, בין 0 ל-' + (MAX_CAP_CENTS / 100).toLocaleString('en-US') + '$');
    cap = input.capCents; notes.push('cap=' + (cap === null ? 'none' : cap));
  }
  // 7.12.2026, דף אכיל שלב ג': תקרה חודשית לתיקונים האוטומטיים (sec_cfg/edbx_cap, מונה נפרד – functions/edb-mail.js). null = בלי תקרה (ברירת המחדל)
  let edbCap;
  if (input.edbCapCents !== undefined) {
    if (input.edbCapCents !== null && (!Number.isInteger(input.edbCapCents) || input.edbCapCents < 0 || input.edbCapCents > MAX_CAP_CENTS)) throw bad('bad-cap', 'תקרה לדף אכיל: מספר שלם של דולרים, בין 0 ל-' + (MAX_CAP_CENTS / 100).toLocaleString('en-US') + '$');
    edbCap = input.edbCapCents; notes.push('edbCap=' + (edbCap === null ? 'none' : edbCap));
  }
  if (input.rate !== undefined) {
    // קצב הודעות לכל מנהל בעסק (89): { hour: 1–500, day: 1–5000 }, או null = ברירת המחדל
    const r = input.rate;
    if (r === null) { upd.rate = FieldValue.delete(); notes.push('rate=default'); }
    else {
      if (!r || typeof r !== 'object' || Array.isArray(r) || !Number.isInteger(r.hour) || r.hour < 1 || r.hour > 500 || !Number.isInteger(r.day) || r.day < 1 || r.day > 5000 || r.day < r.hour) throw bad('bad-rate', 'קצב: הודעות לשעה 1–500, ליום 1–5,000 (ליום לא פחות מלשעה)');
      upd.rate = { hour: r.hour, day: r.day }; notes.push('rate=' + r.hour + '/' + r.day);
    }
  }
  let media; // 15.11.2026: undefined = בלי שינוי; null = חזרה לברירת המחדל (מחיקת המסמך); אובייקט = { aud?, img?, vid? } – רק מה שנשלח משתנה
  if (input.media !== undefined) {
    const m = input.media;
    if (m === null) { media = null; notes.push('media=default'); }
    else {
      if (!m || typeof m !== 'object' || Array.isArray(m) || !Object.keys(m).length || Object.keys(m).some((k) => !['aud', 'img', 'vid'].includes(k))) throw bad('bad-media', 'הגבלות קול/תמונה/סרטון לא תקינות');
      if (m.aud !== undefined && !(Number.isInteger(m.aud) && m.aud >= 0 && m.aud <= MEDIA_MAX.aud)) throw bad('bad-media', 'הודעה קולית: 0 (כבוי) עד ' + MEDIA_MAX.aud + ' שניות');
      if (m.vid !== undefined && !(Number.isInteger(m.vid) && m.vid >= 0 && m.vid <= MEDIA_MAX.vid)) throw bad('bad-media', 'סרטון: 0 (כבוי) עד ' + MEDIA_MAX.vid + ' שניות');
      if (m.img !== undefined && typeof m.img !== 'boolean') throw bad('bad-media', 'תמונות: כן/לא');
      media = Object.assign(mediaOf(await db.doc('sec_cfg/media').get()), m);
      notes.push('media=aud:' + media.aud + ',img:' + (media.img ? 1 : 0) + ',vid:' + media.vid);
    }
  }
  if (!notes.length) throw bad('bad-input', 'לא נשלח שום שינוי');
  const t = Date.now();
  const b = getFirestore().batch();
  const main = db.doc('sec_cfg/main');
  const fields = Object.assign({}, upd, { upd: t, updBy: who.uid });
  // update עם נתיבי שדות (pay.<uid>) כשהמסמך קיים; יצירה ראשונה – set עם מפה מקוננת. שינוי של media בלבד – לא נוגע ב-sec_cfg/main
  const mainTouched = Object.keys(upd).length > 0 || cap !== undefined;
  if (!mainTouched) { /* רק הגבלות מדיה */ }
  else if (cs.exists) b.update(main, fields);
  else {
    const first = { mode, mainUid, emp: upd.emp !== undefined ? upd.emp : empDefault(who.bizId), pay: {}, mgr: {}, upd: t, updBy: who.uid };
    for (const [k, v] of Object.entries(upd)) if (k.startsWith('pay.')) first.pay[k.slice(4)] = v;
    for (const [k, v] of Object.entries(upd)) if (k.startsWith('sens.')) { first.sens = first.sens || {}; first.sens[k.slice(5)] = v; }
    if (upd.rate && Number.isInteger(upd.rate.hour)) first.rate = upd.rate;
    if (upd.agent !== undefined) first.agent = upd.agent; // 2.12.2026
    if (upd.agentUids !== undefined) first.agentUids = upd.agentUids;
    b.set(main, first);
  }
  if (cap === null) b.delete(db.doc('sec_cfg/cap'));
  else if (cap !== undefined) b.set(db.doc('sec_cfg/cap'), { capCents: cap, upd: t, updBy: who.uid });
  if (edbCap === null) b.delete(db.doc('sec_cfg/edbx_cap'));
  else if (edbCap !== undefined) b.set(db.doc('sec_cfg/edbx_cap'), { capCents: edbCap, upd: t, updBy: who.uid });
  if (media === null) b.delete(db.doc('sec_cfg/media'));
  else if (media !== undefined) b.set(db.doc('sec_cfg/media'), { aud: media.aud, img: media.img, vid: media.vid, upd: t, updBy: who.uid });
  b.set(db.collection('sec_log').doc(), logData(who.uid, 'sa', 'cfg', { note: notes.join(',') }));
  b.set(auditRef(who.bizId), { by: who.uid, t, act: 'secAdminSetCfg', note: notes.join(',').slice(0, 500) });
  await b.commit();
  return Object.assign({ ok: true }, await secAdminGet({ auth: request.auth, data: { bizId: who.bizId } }));
}

// secAdminReadChat({bizId, uid, limit?}) – מנהל־על קורא שיחה (8). הצפייה נרשמת ב-sec_log לפני שהשיחה מוחזרת. קריאה בלבד.
async function secAdminReadChat(request) {
  const input = inputObject(request);
  const who = await superIn(request, true);
  const uid = input.uid;
  if (typeof uid !== 'string' || !UID_RE.test(uid)) throw bad('bad-uid', 'מזהה מנהל לא תקין');
  const lim = input.limit === undefined ? 100 : input.limit;
  if (!Number.isInteger(lim) || lim < 1 || lim > 200) throw bad('bad-limit', 'מספר הודעות: 1 עד 200');
  const db = T.tdb();
  // קודם הרישום. אם הרישום נכשל – לא מחזירים כלום
  await db.collection('sec_log').doc().set(logData(who.uid, 'sa', 'readChat', { tgt: uid }));
  await auditRef(who.bizId).set({ by: who.uid, t: Date.now(), act: 'secAdminReadChat', note: uid });
  const s = await db.collection(`sec_chat/${uid}/m`).orderBy('t', 'desc').limit(lim).get();
  // תיקון סבב 1: הודעות עם מידע רגיש לא נחשפות למנהל־על (אין לו הרשאת מידע רגיש בעסק) – רק נוסח כללי
  const msgs = s.docs.map((d) => ({ id: d.id, t: d.get('t') || null, role: d.get('role') === 'a' ? 'a' : 'u', text: d.get('sens') === true ? SENS.HIDDEN : typeof d.get('text') === 'string' ? d.get('text') : '' })).reverse();
  return { ok: true, uid, msgs, readOnly: true };
}

// ---------- גיבוי אוטומטי (94, 9.6) ----------
// קידוד ערכי Firestore ל-JSON בלי לאבד סוג (חותמת זמן, בתים, נקודה גאוגרפית, הפניה)
function enc(v) {
  if (v === null || typeof v !== 'object') return v;
  if (v instanceof Timestamp) return { __t: [v.seconds, v.nanoseconds] };
  if (v instanceof GeoPoint) return { __g: [v.latitude, v.longitude] };
  if (Buffer.isBuffer(v) || v instanceof Uint8Array) return { __b: Buffer.from(v).toString('base64') };
  if (v && typeof v.path === 'string' && typeof v.collection === 'function' && v.firestore) return { __r: v.path };
  if (Array.isArray(v)) return v.map(enc);
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = enc(x);
  return o;
}
function dec(v, db) {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map((x) => dec(x, db));
  const ks = Object.keys(v);
  if (ks.length === 1) {
    if (ks[0] === '__t') return new Timestamp(v.__t[0], v.__t[1]);
    if (ks[0] === '__g') return new GeoPoint(v.__g[0], v.__g[1]);
    if (ks[0] === '__b') return Buffer.from(v.__b, 'base64');
    if (ks[0] === '__r') return db.doc(v.__r);
  }
  const o = {};
  for (const [k, x] of Object.entries(v)) o[k] = dec(x, db);
  return o;
}

// קריאה לפי אוסף, בעמודים של 500 (שאילתה אחת לכל עמוד, לא מסמך־מסמך). תת־אוספים ידועים (SEC_SUBS):
// sec_chat/{uid}/m ו-sec_inv/{id}/p. מסמך אב "חסר" (רק תת־אוסף, כמו sec_chat/{uid}) נמצא ב-listDocuments (רשימת מזהים בלבד, בלי קריאת תוכן).
// path – יחסי לתחילית העסק (prefix), כדי שאפשר לשחזר לעסק/סביבה אחרים. תת־אוסף חדש בשלבים הבאים – להוסיף ל-SEC_SUBS (בדיקה ב-secretary.test.js).
const SEC_SUBS = Object.freeze({ sec_chat: ['m'], sec_inv: ['p'], sec_note: ['n'], sec_mrq: ['m'] });
const PAGE = 500;
async function pagedColl(db, prefix, rel, out) {
  let last = null;
  for (;;) {
    let q = db.collection(prefix + rel).orderBy(FieldPath.documentId()).limit(PAGE);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    for (const d of snap.docs) out.push({ p: rel + '/' + d.id, d: enc(d.data()) });
    if (snap.size < PAGE) return;
    last = snap.docs[snap.docs.length - 1];
  }
}
async function dumpColl(db, prefix, rel, out) {
  await pagedColl(db, prefix, rel, out);
  const subs = SEC_SUBS[rel];
  if (!subs) return;
  const parents = await db.collection(prefix + rel).listDocuments();
  for (const ref of parents) for (const sub of subs) await pagedColl(db, prefix, rel + '/' + ref.id + '/' + sub, out);
}

// עסקים לגיבוי: כל עסק שהתוספת פעילה אצלו, וגם עסק שהתוספת כובתה אבל יש לו הגדרות מזכירה (ניתוק לא מוחק נתונים – 9.5)
async function bizzesForBackup() {
  const db = getFirestore();
  const out = [];
  const seen = new Set();
  const all = (await db.collection('b').select().get()).docs.map((d) => d.id);
  if (!all.includes(T.BIZ0)) all.push(T.BIZ0);
  for (const id of all) {
    const biz = await T.loadBiz(id);
    if (!biz || seen.has(id)) continue;
    seen.add(id);
    const pfx = T.bizPrefix(biz);
    const has = biz.features.secretary === true || !(await db.collection(pfx + 'sec_cfg').limit(1).get()).empty;
    if (has) out.push(biz);
  }
  return out;
}

const dayKey = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD לפי שעון ישראל

// runSecBackup({ bucket, now }) – כותב קובץ דחוס לכל עסק: sec_backups/<bizId>/<יום>.json.gz, וקובץ לטבלאות השורש: sec_backups/_root/<יום>.json.gz
// מחזיר { day, files: [{ bizId, path, docs }], errors: [{ bizId, reason }], removed: [נתיבים שנמחקו] }.
// שגיאה בעסק אחד נרשמת וממשיכים לעסק הבא. בסוף: מחיקת עותקים בני יותר מ-BACKUP_KEEP_DAYS ימים (מדיניות השמירה).
async function runSecBackup(opts) {
  const o = opts || {};
  const db = getFirestore();
  const bucket = o.bucket ? getStorage().bucket(o.bucket) : getStorage().bucket();
  const now = o.now || Date.now();
  const day = dayKey(now);
  const files = [];
  const write = async (name, payload) => {
    const path = `sec_backups/${name}/${day}.json.gz`;
    const buf = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
    await bucket.file(path).save(buf, { resumable: false, contentType: 'application/gzip', metadata: { metadata: { docs: String(payload.docs.length), at: new Date(now).toISOString() } } });
    return path;
  };
  const errors = [];
  const fail = (bizId, e) => {
    errors.push({ bizId, reason: String(e && (e.code || e.name) || 'error').slice(0, 60) });
    logger.error('secretary: backup failed for business', { bizId, name: e && e.name, code: e && e.code });
  };
  const bizzes = o.bizzes || await bizzesForBackup();
  for (const biz of bizzes) {
    try {
      const prefix = T.bizPrefix(biz);
      const docs = [];
      for (const c of SEC_COLLS) await dumpColl(db, prefix, c, docs);
      const path = await write(biz.bizId, { v: 1, kind: 'sec', bizId: biz.bizId, dataRoot: biz.dataRoot, at: now, colls: SEC_COLLS, docs });
      files.push({ bizId: biz.bizId, path, docs: docs.length });
    } catch (e) { fail(biz.bizId, e); }
  }
  try {
    const rootDocs = [];
    for (const c of SEC_ROOT_COLLS) await dumpColl(db, '', c, rootDocs);
    if (rootDocs.length) files.push({ bizId: '_root', path: await write('_root', { v: 1, kind: 'sec-root', at: now, colls: SEC_ROOT_COLLS, docs: rootDocs }), docs: rootDocs.length });
  } catch (e) { fail('_root', e); }
  let removed = [];
  try { removed = await pruneSecBackups(bucket, now); } catch (e) { fail('_prune', e); }
  return { day, files, errors, removed };
}

// מחיקת עותקי גיבוי ישנים: רק קבצים בתבנית sec_backups/<שם>/<YYYY-MM-DD>.json.gz שהתאריך שלהם לפני (היום − BACKUP_KEEP_DAYS).
// קובץ בשם אחר לא נמחק (לא ננחש). התאריך נלקח משם הקובץ (יום הגיבוי לפי שעון ישראל).
const BK_RE = /^sec_backups\/[^/]+\/(\d{4}-\d{2}-\d{2})\.json\.gz$/;
async function pruneSecBackups(bucket, now) {
  const cutoff = dayKey(now - BACKUP_KEEP_DAYS * 86400000);
  const [list] = await bucket.getFiles({ prefix: 'sec_backups/' });
  const removed = [];
  for (const f of list) {
    const m = BK_RE.exec(f.name);
    if (m && m[1] < cutoff) { await f.delete({ ignoreNotFound: true }); removed.push(f.name); }
  }
  return removed;
}

// restoreSecBackup({ bucket, path, prefix, overwrite }) – שחזור קובץ גיבוי לתחילית נתונה ('' = שורש, 'b/<id>/' = עסק).
// ברירת מחדל: לא דורס מסמך קיים (מוסיף רק מה שחסר). לא נחשף כפונקציה לאפליקציה – כלי לשחזור ידני ולבדיקות.
async function restoreSecBackup(opts) {
  const o = opts || {};
  const db = getFirestore();
  const bucket = o.bucket ? getStorage().bucket(o.bucket) : getStorage().bucket();
  const prefix = typeof o.prefix === 'string' ? o.prefix : '';
  if (prefix && !/^b\/[a-z0-9-]{3,30}\/$/.test(prefix)) throw new Error('bad prefix');
  const [buf] = await bucket.file(o.path).download();
  const data = JSON.parse(zlib.gunzipSync(buf).toString('utf8'));
  if (!data || data.v !== 1 || !Array.isArray(data.docs)) throw new Error('bad backup file');
  const allowed = data.kind === 'sec-root' ? SEC_ROOT_COLLS : SEC_COLLS;
  let written = 0, skipped = 0;
  for (const x of data.docs) {
    const top = String(x.p).split('/')[0];
    if (!allowed.includes(top) || String(x.p).split('/').length % 2 !== 0) throw new Error('bad path in backup: ' + String(x.p).slice(0, 80));
    const ref = db.doc(prefix + x.p);
    if (!o.overwrite && (await ref.get()).exists) { skipped++; continue; }
    await ref.set(dec(x.d, db));
    written++;
  }
  return { written, skipped, total: data.docs.length };
}

const BACKUP_BUCKET = defineString('BACKUP_BUCKET', { default: '', description: 'שם ה-bucket של הגיבויים ב-Storage. ריק = ברירת המחדל של הפרויקט' });

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`secretary: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.secState = onCall(wrap('secState', secState));
exports.secConsent = onCall(wrap('secConsent', secConsent));
exports.secSetup = onCall(wrap('secSetup', secSetup));
// שלב 2. secChat: מפתח ה-AI מהכספת (אותו סוד של הזיהוי החכם – 9.3), זמן מספיק לכמה סבבי כלים
// 10.12.2026 (גיטי – הורדה דרך הטלפון, lib/sec-agent-grpfile-dev.js): secDevFile({ id, b64, cd?, fu? }) – המכשיר מחזיר את הקובץ שהוריד בעקבות כרטיס dl.
// אותו שער כמו secChat (מנהל / עובד עם הסכמה), הדגל agent ותוספת הקבוצות. הבדיקות עצמן (בעלות, חד-פעמיות, תוקף, 7MB, sniff, allowed, deliver) – ב-devFile.
// התוצאה נשמרת גם כהודעת גיטי בשיחה (sec_chat/{uid}/m), כדי שתופיע גם אחרי טעינה מחדש. רישום: מנהל – ב-deliver (via:'phone') או שורת כשל; עובד – בלי יומן
async function secDevFile(request) {
  const input = inputObject(request);
  const { who, cfg, db, stf } = await gate(request, { consent: true, staff: true });
  if (!AG.agentOn(cfg, who.uid) || !GRP.grpOn(who)) throw deny('not-available', 'האפשרות לא זמינה');
  for (const k of ['id', 'b64', 'cd', 'fu']) if (input[k] !== undefined && input[k] !== null && typeof input[k] !== 'string') throw bad('bad-input', 'הבקשה לא תקינה');
  const now = Date.now();
  const r = await require('./lib/sec-agent-grpfile-dev').devFile(db, { uid: who.uid, staff: !!stf, id: input.id, b64: input.b64, cd: input.cd, fu: input.fu, now,
    who: { prefix: typeof who.prefix === 'string' ? who.prefix : null, byN: String((request.auth && request.auth.token && request.auth.token.email) || '').split('@')[0].slice(0, 100) } });
  const b = db.batch();
  const ref = db.collection(`sec_chat/${who.uid}/m`).doc();
  b.set(ref, { t: now, role: 'a', text: r.text, mode: 'ok', deep: false });
  if (!stf && !r.sent) b.set(db.collection('sec_log').doc(), logData(who.uid, 'sec', 'grpFileDev', { note: String(r.code || '').slice(0, 30) }));
  await b.commit().catch((e) => logger.warn('secDevFile: save failed', { code: e && e.code }));
  return { ok: r.ok, sent: !!r.sent, asked: !!r.asked, code: r.code, text: r.text, id: ref.id };
}
exports.secDevFile = onCall({ timeoutSeconds: 60, memory: '512MiB' }, wrap('secDevFile', secDevFile));
// 13.12.2026: עטיפה – בסיום מסמנים "מוכן" (ומתריעים אם יצאו מהאפליקציה); בכישלון – "נכשל"
async function secChatP(request) {
  try {
    const r = await secChat(request);
    const pg = request && request.__pg;
    if (pg) await pg.done(r && r.id, PROG.doneMsg(r && r.reply, request.__pgSens !== false));
    return r;
  } catch (e) { const pg = request && request.__pg; if (pg) await pg.fail(); throw e; }
}
async function secChatProg(request) {
  const { who, db } = await gate(request, { consent: true, staff: true });
  return PROG.progOp(db, who.uid, inputObject(request));
}
exports.secChat = onCall({ secrets: [AI.GEMINI_API_KEY, SENS.SEC_SENS_KEY], timeoutSeconds: 180, memory: '512MiB' }, wrap('secChat', secChatP));
exports.secChatProg = onCall(wrap('secChatProg', secChatProg));
exports.secChatLoad = onCall({ secrets: [SENS.SEC_SENS_KEY] }, wrap('secChatLoad', secChatLoad));
exports.secMirrorPut = onCall(wrap('secMirrorPut', secMirrorPut));
exports.secPrefs = onCall(wrap('secPrefs', secPrefs));
exports.secAdminGet = onCall(wrap('secAdminGet', secAdminGet));
exports.secAdminSetCfg = onCall(wrap('secAdminSetCfg', secAdminSetCfg));
exports.secAdminReadChat = onCall(wrap('secAdminReadChat', secAdminReadChat));
// מתוזמנת – אזור אחד בלבד (ריצה כפולה = גיבוי כפול), כמו expirePromosOnLine
exports.secBackupDaily = onSchedule({ region: LEGACY_REGION, schedule: 'every day 03:30', timeZone: TZ, timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const r = await runSecBackup({ bucket: BACKUP_BUCKET.value() || undefined });
  logger.info('secretary: backup done', { day: r.day, files: r.files.length, docs: r.files.reduce((s, f) => s + f.docs, 0), removed: r.removed.length, errors: r.errors.length });
  // ריצה עם שגיאה בעסק כלשהו – מסומנת ככישלון (מופיעה כשגיאה בלוח הבקרה), אחרי שכל העסקים האחרים גובו
  if (r.errors.length) throw new Error('secretary backup: ' + r.errors.length + ' errors');
});

Object.defineProperty(exports, '_core', { enumerable: false, value: { UNMET,
  CONSENT, CONSENT_VER, SEC_COLLS, SEC_ROOT_COLLS, SEC_SUBS, BACKUP_KEEP_DAYS, cfgOf, runSecBackup, restoreSecBackup, pruneSecBackups, enc, dec, dayKey,
  topUp, usageOf, capOf, DEFAULT_CAP_CENTS, reserveOf, outMaxOf, MAX_ROUNDS, MAX_CALLS, CHAT_T, compactData, MEDIA_DEF, MEDIA_MAX, mediaOf, msgOut, PREFS_HOUR, CHAT_MAX, FIN_MAX, RATE_HOUR, STALE_MS,
  // לשלב 3 (secretary-know.js): אותו שער הרשאה ואותו יומן
  gate, logData, logRes, hourKey, bad, deny, pre, wrap,
  // 15.11.2026 (צ'אט נקי): מצב כרטיס אישור בהודעה
  cardMark,
  // שלב 5 (secretary-wa.js): אותו מונה עלות (11.3) לעיבוד הודעות ווצאפ ולתמלול
  meter, settle,
} });
