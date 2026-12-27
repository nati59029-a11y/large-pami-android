'use strict';
// דף אכיל מהמייל (28.11.2026, בקשת בעל העסק): קבצים לדף אכיל שנשלחים לתיבת העסק (המחוברת למזכירה) מגיעים לבד למחשב בחנות.
//
// הזרימה (תוספת לקליטת המייל הקיימת – secretary-google.js. שום דבר אחר בקליטה לא משתנה):
//   saveMail (מייל חדש, לא מסריקת היסטוריה, לא חשוד, לא ספאם / פרסומת) → offer: יש קובץ תמונה / PDF, וכתוב "דף אכיל" או שאין מלל (lib/edb-mail.js),
//   ובעסק יש תחנת הדפסה לדף אכיל (edbs/main קיים) → sec_in.edb = 'q' ותור sec_edbq/{biz}__{id} (בשורש, שרת בלבד) → secEdbmWork:
//   תפיסה חד־פעמית (edb: q → work), שליפת המייל והקבצים ב-Gmail (אותו חיבור של המזכירה), בדיקת כל קובץ (גודל, חתימת קובץ, PDF בלי פקודות – SI.inspect),
//   בדיקה של המזכירה (Gemini, קריאה אחת לכל הקבצים, דרך מונה העלות של המזכירה + מגבלת קצב), והקבצים שמתאימים לדף אכיל →
//   Storage edb_mail/{mid}/{n} (בעסק b: b/{bizId}/edb_mail/...) + Firestore edbm/{mid}.
//   המייל ממשיך בכל שאר הדרכים כרגיל (קליטת חשבוניות, טיוטה, משימה) – בכוונה: הבדיקה כאן נוספת ולא מחליפה. תמונה של עוגה שנכנסת גם לתור החשבוניות
//   נדחית שם אוטומטית כ"לא חשבונית" (SI.sureNotInv), ולכן אין כפילות שהמנהל רואה.
//
// edbm/{mid} { from (כתובת השולח), subj, txt (מלל המייל אחרי ניקוי, עד 1000), note? (כשאין מלל / כשהבדיקה נכשלה), at, files:[{ path, type, name, w?, h? }],
//              st: 'new' | 'done', doneBy, doneAt (רק האפליקציה, בסימון "טופל"), ua (השולח לא אומת – DKIM/DMARC), ai ('ok' | 'no' – לא נבדק), gone (false ביצירה; true – הקבצים נמחקו אחרי "טופל") }
//   כתיבה – רק כאן (Admin SDK). באפליקציה: קריאה – מנהל ועובד עם edb; עדכון – רק "טופל" (new → done); מחיקה – מנהל (firestore.rules).
// מחיקה: "טופל" באפליקציה מוחק את הקבצים מיד (storage.rules מתירים מחיקה כשהמסמך done); גיבוי – clean בריצה המתוזמנת של המזכירה (כל 15 דקות):
//   קבצים של פריט שטופל, ופריטים (מסמך + קבצים) בני יותר מ-14 יום. גיבוי שלישי – כלל lifecycle ב-bucket (edb_mail/, 14 יום – storage-tmp-lifecycle.yml).
// 30.11.2026 (טיוטה לפי הוראות המייל): מייל "דף אכיל" – כל הקבצים נשמרים (בלי סינון של המזכירה); תמונה מעל 10MB מוקטנת (sharp, צד ארוך 4000, JPEG 90) ולא מדלגים עליה;
//   למזכירה נשלח עותק קטן של כל תמונה (צד ארוך 1600) – בלי עצירה על הסך. שדות חדשים (אופציונליים) ב-edbm: files[i].box (מסגרת הדמות, 0–1000),
//   files[i].big (הוקטן בשרת – עד 7.12.2026; מאז הקובץ המקורי נשמר כמו שהוא), plan (ההוראות: lib/edb-mail.js parsePlan). גרסה ישנה של האפליקציה מתעלמת מהם.
// 30.11.2026, סבב 2 (החלטות בעל העסק 1, 9, 10, 12): שדות אופציונליים נוספים ב-edbm (רק השרת כותב): thr, gm (Message-ID), box – לתשובה באותו שרשור;
//   ask { st: sending|sent|ans|err, text, at, sentAt?, ans?, why? } – שאלה ללקוחה על מידה שלא נכנסת (נשלחת לבד, פעם אחת); plan0 – ההוראות לפני התשובה שלה;
//   pv { st: sending|sent|stale|chg|printed|done|perr|err, n (מספר השליחה), alb:[edba], old:[edba], by, at, sentAt?, ans?, why?, jobs?:[edbq] } – התצוגה ללקוחה לאישור.
//   מייל עם הוראות ברורות ושולח מאומת → השרת מכין את הדפים (sharp, אותה אריזה כמו באפליקציה), שומר אותם באלבום (edba, "ממתין לאישור") ושולח ללקוחה
//   תמונה של כל דף בשרשור. מייל בלי הוראות / "לבדוק" → העובדת פותחת, עורכת ולוחצת "שלח ללקוחה לאישור" באפליקציה (secEdbmPv).
//   תשובת הלקוחה (saveMail מזהה את השרשור – thrOf) → replyIn: אישור או שבח / תודה בלבד, בלי הערות (lib okReply), מהשולח המקורי המאומת, כשהטיוטה לא השתנתה (pv.st 'sent')
//   → עבודת הדפסה אחת לכל דף (edbq עם alb, בטרנזקציה – פעם אחת בלבד), והתחנה מדפיסה (עד 24 שעות, כלל קיים). כל דבר אחר → pv.st 'chg' עם הטקסט, והתראה למנהלים.
//   אחרי ההדפסה (clean) – דפי הטיוטה נמחקים מהאלבום.
// 7.12.2026, שלב ב ("אישור לקוח במייל לדף אכיל", החלטות בעל העסק 1–4):
//   • שינוי מכוון בהתנהגות: מייל עם הוראות ברורות נשלח ללקוח לבד רק כשהלקוח מאושר ל"שליחה לבד" (edbc/{key}.auto == true). לקוח אחר – השרת מכין את הדפים,
//     שומר אותם (pv.st 'draft', דפים באלבום "ממתין לאישור") ולא שולח; מתריע למנהלים (הערה של המזכירה) ולעובדים עם הרשאת edb (התראת טלפון). השאלה על מידה (ask) – כמו קודם.
//   • זיכרון לקוח: edbc/{EM.cliKey(כתובת מנורמלת)} { a, n, last, lastBy, auto?, dec?, autoBy?, autoAt? } – נכתב רק כאן (Admin SDK). קריאה באפליקציה – מנהל / עובד עם edb.
//   • secEdbmPv: op 'mail' – מייל חדש לכתובת שהעובד הקליד (עבודה שלא הגיעה במייל / כתובת אחרת) + פריט edbm חדש (src 'app', בלי קבצים) כדי שאישור הלקוח ידפיס
//     באותה זרימה; op 'auto' – "לשלוח ללקוח הזה לבד בפעם הבאה?" (רק מי ששלח לו עכשיו) / ביטול (מנהל). הגבלת קצב לכל משתמש (USER_HOUR) + מכסת היוצאים היומית.
//   • ציור הדפים: הגלישה (1.5 מ"מ) מתמלאת בתמונה – EM.cov, כמו באפליקציה. • כל מייל ללקוח – שורת AI (EM.AI_LINE).
// 7.12.2026, שלב ג' ("תיקון אוטומטי של טיוטת דף אכיל לפי תשובת הלקוח", החלטות בעל העסק):
//   • מפרט העבודה (lib/edb-job.js) נשמר בכל שליחה: edbm/{mid}/rev/{n} { spec, by, at, src: draft|send|fix|back, ops?, cost?, from? } – גרסאות (רק השרת כותב;
//     קריאה – מנהל / עובד עם edb). תמונות המפרט – edb_mail/{mid}/x{k} (מהאפליקציה דרך edbj/{jid} + edb_job/{jid}/i{n}, או מצורף מהלקוח). שדות חדשים ב-pv (אופציונליים):
//     rn (מספר הגרסה האחרונה), rv (הגרסה שנשלחה ללקוח), drv (גרסה שממתינה לאישור עובד), xn (הקובץ הבא), ft (זמני התיקונים), hm (נשלח "העברנו לנציג"), chg (מה שונה).
//   • תשובת לקוח שאינה אישור → fixGo: Gemini מחזיר רק פעולות מרשימה סגורה (lib/edb-fix.js), הקוד מחיל, מצייר (lib/edb-draw.js) ושולח באותו שרשור –
//     או שומר כטיוטה (pv.st 'fixd') עד ש"שלח" באפליקציה, כשהסימון של העסק "שליחה לבד ללקוחות" (edbc/_auto.on) כבוי. מצבים חדשים: fix (בתיקון, lease),
//     fixd, img (ביקשנו תמונה), hum (הועבר לנציג), cap (תקרת העלות). מונה עלות נפרד: sec_cfg/edbx_use, תקרה sec_cfg/edbx_cap (מנהל-על; בלי מסמך – בלי תקרה).
//   • "שליחה לבד" – סימון אחד לעסק (edbc/_auto { on, dec, by, at }); לקוח שסומן "לבד" בשלב ב' (edbc/{key}.auto) – ממשיך כמו קודם.
// 7.12.2026, שלב ד' ("גיטי המזכירה AI", חלק א'): הכול תחת המתג edbc/_cfg.on (כבוי – כמו קודם). מענה מיידי, הדפסה ישירה (A4 מלא) כשכתוב רק "להדפיס",
//   "להדפיס?" כשאין מלל, שאלה על פרטים חסרים (עד 2 סבבים), מחיר מההגדרות, "הודפס בהצלחה" / "יש עיכוב" (טריגר secEdbmJob / secEdbmJobB + clean),
//   "לטיפול" (td) ו"נציג אנושי" (hu), op cfg / rep / print / resume. הפירוט – בבלוק "שלב ד'" למטה (gitiIn).
// 8.12.2026, שלב ד' חלק ב': "לשמור לפעם הבאה" במענה של נציג (op rep, kn:{ q, a } – פריט aud:'cust' במאגר הידע sec_kn/main, lib/edb-kn.js; בלי תלות במתגים), ומענה מתוך הידע
//   לשאלה כללית בשרשור (knAns) – רק כשהמתג של העסק (edbc/_cfg.on), הדגל kn של מנהל-העל (sec_cfg/main.kn) דלוקים ומתג החירום (sec_gk/main.off) כבוי;
//   התאמה חזקה + אישור המודל המהיר מרשימה סגורה (מונה העלות edbx ותקרתו), והתשובה השמורה נשלחת מילה במילה. כל השאר – "לטיפול".
const { onDocumentCreated, onDocumentUpdated } = require('firebase-functions/v2/firestore');
const PDF = require('./lib/edb-pdf'); // 14.12.2026: PDF להדפסה ישירה
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { FieldValue } = require('firebase-admin/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const R = require('./lib/roles');
const { NEW_REGION, onCall } = require('./lib/region');
const T = require('./lib/tenant');
const AI = require('./lib/sec-ai');
const G = require('./lib/sec-google');
const SI = require('./lib/sec-inv');
const EM = require('./lib/edb-mail');
const ET = require('./lib/edb-text'); // ציור כיתובים (טהור, בלי תלויות)
const J = require('./lib/edb-job'); // שלב ג': מפרט העבודה (טהור)
const FX = require('./lib/edb-fix'); // שלב ג': תיקון לפי תשובת הלקוח (טהור)
const AIM = require('./lib/edb-aimg'); // 11.12.2026 (בעל העסק): גיטי עורכת את התמונה עצמה ב-AI (טהור)
const EC = require('./lib/edb-core'); // 11.12.2026: בדיקת האיכות (dpi / grade) – אותה בדיקה כמו בעורך באפליקציה
const DR = require('./lib/edb-draw'); // שלב ג': ציור משבצת עם כל העורך (Skia)
const C = require('./secretary')._core;
const SG = () => require('./secretary-google')._core; // עצלן – secretary-google.js טוען את הקובץ הזה
const EK = require('./lib/edb-kn'); // שלב ד' חלק ב': למידה ומענה מתוך הידע (טהור)
const KN = () => require('./lib/sec-agent-kn');
const KL = () => require('./lib/sec-agent-kn-learn'); // עצלן – knOf (הדגל kn), namesOf (שמות העסק לסינון)
const EW = () => require('./edb-wa'); // 27.12.2026: דף אכיל בווצאפ – אותה זרימה, box 'wa'
const WA_SEC = () => [WAT, require('./lib/wa-tok').WA_TOK_KEY], WAT = require('firebase-functions/params').defineSecret('WA_ACCESS_TOKEN'); // שליחה בווצאפ
const boxC = async (db, box) => (box === 'wa' ? { c: EW().client(db) } : SG().access(db, (T.scope() || {}).bizId, 'mail', box));
const inRef = (db, id) => db.doc((String(id)[0] === 'w' ? 'edbwa/' : 'sec_in/') + id);
let SHARP = null;
const sharp = () => SHARP || (SHARP = require('sharp')); // עצלן – רק כשיש תמונה לעבד
// הקטנת תמונה (גם סיבוב לפי EXIF): צד ארוך עד px, JPEG. מחזיר { buf, w, h } או null (לא תמונה / נכשל)
async function shrink(buf, px, q) {
  try {
    const S = sharp(), m = await S(buf, { limitInputPixels: 1.2e8 }).metadata(); // בדיקה שנייה: רק JPEG / PNG / WEBP (גם אחרי חתימת הקובץ)
    if (!m || !['jpeg', 'png', 'webp'].includes(m.format)) return null;
    const r = await S(buf, { limitInputPixels: 1.2e8 }).rotate().resize({ width: px, height: px, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: q || 90 }).toBuffer({ resolveWithObject: true });
    return r && r.data && r.data.length ? { buf: r.data, w: r.info.width, h: r.info.height } : null;
  } catch (e) { return null; }
}

const KEEP_DAYS = 14, DAY_MAX = 50, RATE = { hour: 30, day: 100 }, LEASE = 5 * 60000, REQ_AGE = 10 * 60000, TRIES = 3;
const ID_RE = /^[gw][0-9a-f]{40}$/;
const midOf = (id) => 'm' + String(id).slice(1, 33);
// 9.12.2026: עד 20 קבצים לפריט (0–19), ואישורי תשלום p0–p9 (edbm.pay – לא להדפסה)
const PATH_RE = /^(?:b\/[a-z0-9-]{3,30}\/)?edb_mail\/m[0-9a-f]{32}\/(?:[0-9]|1[0-9]|p[0-9])$/;
const PAY_MAX = 10;
const SNIP_CUT = 90; // 9.12.2026: תקציר של Gmail באורך הזה ומעלה – ייתכן שחתוך (offer במייל גדול)
const FWD_SNIP = /forwarded message|הודעה שהועברה|הודעה מועברת|original message/i;
const bucketOf = (name) => (name ? getStorage().bucket(name) : getStorage().bucket());
const gone404 = (e) => !!(e && e.details && e.details.status === 404);
const why = (e) => (e && e.details && e.details.reason) || (e && e.code) || 'error';
const elog = (act, extra) => Object.assign(C.logData('', 'auto', act, extra), { ch: 'mail' });

// 17.12.2026 (בעל העסק): אזהרה "מייל על דף אכיל שלא נקלט" – edbw/{מזהה sec_in} { why, at, from, subj }. רק השרת כותב (Admin SDK);
//   קריאה – מנהל / עובד עם edb (firestore.rules); נמחקת אחרי W_DAYS (clean), או כשהמייל נקלט בכל זאת (workIn). רק מייל שכתוב בו במפורש "דף אכיל"
//   (או שבעל העסק העביר – force), כדי שמיילים רגילים עם תמונה לא יציפו את החלון. לא זורק – תקלה כאן לא פוגעת בקליטה
const W_DAYS = 7, W_WHY = ['nostation', 'sus', 'promo', 'spam', 'nofile', 'cap', 'gone', 'queue', 'err'];
async function warn(db, id, why0, m, now) {
  try {
    if (typeof id !== 'string' || !ID_RE.test(id) || !W_WHY.includes(why0)) return;
    const from = G.addrOf((m && m.from) || '') || '';
    await db.doc('edbw/' + id).set({ why: why0, at: now || Date.now(), from: from.slice(0, 200), subj: EM.cleanSubj((m && m.subj) || '').slice(0, 200) });
  } catch (e) { logger.warn('edb-mail: warn failed', { reason: why(e) }); }
}
const edbSaid = (subj, txt) => EM.hasEdb(subj) || EM.hasEdb(txt);

// ---------- קליטה (מתוך saveMail): מועמד → תור ----------
// o: { id (sec_in), p (המייל המפוענח), big, sus, kind, hist, now }. מחזיר 'q' | '' | סיבה. לא זורק (תקלה כאן לא פוגעת בקליטת המייל)
async function offer(db, o) {
  let wx = null; // 17.12.2026: מייל שכתוב בו "דף אכיל" (או force) – דילוג / תקלה נרשמים כאזהרה (edbw)
  try {
    if (!o || o.hist || !o.p) return '';
    if (o.sus || o.kind) { // ההחלטה לא משתנה (לא נקלט); רק אזהרה כשכתוב "דף אכיל" ויש קובץ תמונה / PDF
      const p0 = o.p, a0 = (p0.att || []).concat(p0.xatt || []);
      if (o.force !== true && edbSaid(p0.subj, o.big ? p0.snippet : p0.text) && (EM.pickAll(a0, true).length > 0 || (!a0.length && /^multipart\/(mixed|related)/.test(p0.ctype || ''))))
        await warn(db, o.id, o.sus ? 'sus' : o.kind === 'spam' ? 'spam' : 'promo', p0, o.now);
      return '';
    }
    const p = o.p;
    let ok;
    // 29.11.2026 (גיטי ↔ מייל): force – בעל העסק ביקש בשיחה להעביר את הקבצים לדף אכיל. מדלגים רק על בדיקת המלל ("דף אכיל" / מייל בלי מלל);
    // שאר התנאים (קובץ תמונה/PDF, לא חשוד, לא פרסומת, תחנת הדפסה) – כרגיל. העובד יודע על זה מ-edbF
    // 9.12.2026: מייל גדול – גוף הטקסט המלא (Gmail format=full מחזיר את המלל, והקבצים רק כמזהים – גודל הקבצים לא משנה). נכשל – כמו קודם (התקציר)
    //   הגוף מורד רק כשהמייל עשוי להיות דף אכיל (10.3 – מייל גדול אחר לא מורד): יש קובץ תמונה / PDF (או מבנה עם קבצים שעוד לא ידועים), וגם
    //   התקציר כבר מצביע על דף אכיל / בלי מלל, או שהתקציר לא מספיק (ארוך – אולי חתוך; מייל מועבר; שרשור של פריט קיים). הקבצים עצמם לא מורדים כאן
    let txt = o.big ? p.snippet : p.text, att = (p.att || []).concat(p.xatt || []), fullOk = false;
    const snip = String(p.snippet || ''), mayFiles = att.length ? EM.pickAll(att, true).length > 0 : /^multipart\/(mixed|related)/.test(p.ctype || '');
    const needFull = () => mayFiles && (EM.hasEdb(p.subj) || EM.hasEdb(snip) || EM.noText(p.subj, EM.cleanText(snip, p.subj), att.map((a) => a && a.fn))
      || snip.length >= SNIP_CUT || EM.isFwd(p.subj) || FWD_SNIP.test(snip) || (!!p.thr && thrAny(db, p.thr).then((d) => !!d, () => false)));
    if (o.big && o.force !== true && o.c && typeof o.c.full === 'function' && p.gid && await needFull()) {
      try { const f = G.parseMsg(await o.c.full(p.gid)); if (f) { if (f.text) txt = f.text; att = f.att.concat(f.xatt || []); fullOk = true; } } catch (e) { /* התקציר */ }
    }
    if (o.force === true || edbSaid(p.subj, txt) || (o.big && !fullOk && edbSaid(p.subj, p.snippet))) wx = p;
    if (o.force === true) ok = !!(att.length && EM.candidate(p.subj, '', att).atts.length);
    else if (att.length) ok = EM.candidate(p.subj, txt, att).ok;
    else if (o.big && !fullOk && /^multipart\/(mixed|related)/.test(p.ctype || '')) ok = EM.hasEdb(p.subj) || EM.hasEdb(p.snippet) || EM.noText(p.subj, EM.cleanText(p.snippet, p.subj), []); // מייל גדול: הקבצים נבדקים בעובד
    else return '';
    // 9.12.2026: קובץ בשרשור של פריט דף אכיל קיים (שכבר טופל – פריט פתוח עובר ל-replyIn) – נבדק תמיד בעובד (אישור תשלום / דף נוסף)
    if (!ok && o.force !== true && att.length && p.thr && await thrAny(db, p.thr).catch(() => null)) ok = EM.pickAll(att, true).length > 0;
    if (!ok) { if (wx && att.length) await warn(db, o.id, 'nofile', wx, o.now); return ''; } // כתוב "דף אכיל" ויש קבצים – אבל אף אחד לא מתאים (סוג / גודל)
    if (!(await db.doc('edbs/main').get()).exists) { if (wx) await warn(db, o.id, 'nostation', wx, o.now); return 'no-station'; } // בעסק בלי תחנת הדפסה לדף אכיל – בלי בדיקה ובלי עלות
    const now = o.now || Date.now();
    await db.doc('sec_in/' + o.id).update(Object.assign({ edb: 'q', edbAt: now, edbN: 0 }, o.force === true ? { edbF: true } : {}));
    if (!(await enqueue(o.id, now, 0)) && wx) await warn(db, o.id, 'queue', wx, now); // הניסיון החוזר (clean, REQ_AGE) נשאר כמו שהוא
    return 'q';
  } catch (e) { logger.warn('edb-mail: offer failed', { reason: why(e) }); if (wx) await warn(db, o.id, 'err', wx, o.now); return 'err'; }
}
// 17.12.2026: מחזיר true כשהפריט נוצר בתור (או כבר קיים / מצב בדיקה), false כשלא – כדי שהקליטה תרשום אזהרה
async function enqueue(id, now, n, k) {
  const bizId = (T.scope() || {}).bizId;
  if (!bizId) return false;
  if (process.env.FUNCTIONS_EMULATOR === 'true' && process.env.SEC_EDBM_TEST_NOQUEUE === '1') return true; // בדיקות שמריצות את העובד בתוך התהליך
  return getFirestore().doc('sec_edbq/' + bizId + '__' + id + (k ? '__' + k : '') + (n ? '__' + n : '')).create(Object.assign({ biz: bizId, id, t: now }, k ? { k } : {})).then(() => true, (e) => !!(e && e.code === 6));
}

// 9.12.2026: הפריט האחרון בשרשור (בכל מצב) – למייל בשרשור של פריט קיים. null – אין
async function thrAny(db, thr) {
  if (typeof thr !== 'string' || !thr) return null;
  const q = await db.collection('edbm').where('thr', '==', thr).limit(5).get();
  return q.docs.slice().sort((a, b) => (Number(b.get('at')) || 0) - (Number(a.get('at')) || 0))[0] || null;
}
// 9.12.2026 (החלטת בעל העסק): אישור תשלום / קבלה / צילום העברה – נשמר בפריט (edbm.pay:[{ path, type, name, at }], edb_mail/{mid}/p{k}, עד PAY_MAX),
//   אף פעם לא מוצע להדפסה, והמנהלים מקבלים התראה "התקבל אישור תשלום מ-X". mref null (אין פריט) – רק התראה (הקובץ נשאר במייל).
//   L = [{ buf, mime, name }]; x – המייל (from, auth). מחזיר את מספר הקבצים שנשמרו
async function payAdd(db, mref, bucket, L, x, now) {
  const from = G.addrOf(x && x.from) || 'כתובת לא ידועה';
  let k0 = -1, add = [];
  if (mref) {
    k0 = await db.runTransaction(async (tx) => {
      const s = await tx.get(mref);
      if (!s.exists) return -1;
      const k = Number(s.get('pn')) || 0;
      if (k >= PAY_MAX) return -1;
      tx.update(mref, { pn: Math.min(PAY_MAX, k + L.length) });
      return k;
    });
    for (let i = 0; k0 >= 0 && i < L.length && k0 + i < PAY_MAX; i++) {
      const f = L[i], path = ((T.scope() || {}).prefix || '') + 'edb_mail/' + mref.id + '/p' + (k0 + i);
      try { await bucket.file(path).save(f.buf, { contentType: f.mime, resumable: false, metadata: { cacheControl: 'private, max-age=0' } }); } catch (e) { logger.warn('edb-mail: pay file failed', { reason: why(e) }); continue; }
      add.push({ path, type: f.mime, name: String(f.name || 'אישור תשלום').slice(0, 80), at: now });
    }
    if (add.length) await mref.update({ pay: FieldValue.arrayUnion(...add) });
  }
  await db.collection('sec_log').doc().set(elog('edbmPay', { tgt: mref ? mref.id : '', note: add.length + '/' + L.length }));
  const nm = L.map((f) => String(f.name || '').slice(0, 40)).filter(Boolean).slice(0, 3).join(', ');
  await WA().notifyMgrs(db, 'edbm|' + (mref ? mref.id : 'x') + '|pay|' + now, 'דף אכיל מהמייל – אישור תשלום',
    'התקבל אישור תשלום מ-' + from + (x && x.auth === true ? '' : ' (Gmail לא אישר את השולח – לבדוק)') + (nm ? ': ' + nm : '') + '. הקובץ לא נשלח להדפסה.'
    + (add.length ? ' הוא שמור בפריט ב"דף אכיל מהמייל".' : ' הוא נמצא במייל עצמו.'), now).catch(() => 0);
  return add.length;
}
// 9.12.2026: קבצים לדף אכיל שהגיעו בתשובה בשרשור של פריט פתוח – מצטרפים לפריט (edb_mail/{mid}/{k}, k = מקום ברשימה – כמו בקליטה).
//   המקום נשמר מראש (fn) והקובץ נוסף רק אם הרשימה לא השתנתה בינתיים; אחרת הקובץ שלנו נמחק (נדיר – שתי תשובות במקביל). מחזיר כמה נוספו
async function filesAdd(db, mref, bucket, L, now) {
  let n = 0;
  for (const f of L) {
    const k = await db.runTransaction(async (tx) => {
      const s = await tx.get(mref);
      if (!s.exists || s.get('st') !== 'new') return -1;
      const len = Array.isArray(s.get('files')) ? s.get('files').length : 0, k1 = Math.max(len, Number(s.get('fn')) || 0);
      if (k1 >= EM.ATT_MAX || k1 !== len) return k1 >= EM.ATT_MAX ? -2 : -1;
      tx.update(mref, { fn: k1 + 1 });
      return k1;
    });
    if (k === -2) { await todo(db, mref, 'many', now, { txt: 'קבצים נוספים בשרשור – הפריט כבר מלא (20 קבצים)' }); break; }
    if (k < 0) break;
    const path = ((T.scope() || {}).prefix || '') + 'edb_mail/' + mref.id + '/' + k;
    try { await bucket.file(path).save(f.buf, { contentType: f.mime, resumable: false, metadata: { cacheControl: 'private, max-age=0' } }); }
    catch (e) { await mref.update({ fn: k }).catch(() => {}); throw e; } // שמירה נכשלה – להחזיר את המונה, כדי שקבצים הבאים יוכלו להצטרף
    const fo = Object.assign({ path, type: f.mime, name: f.name, add: now }, f.big || EM.dims(f.buf) || {}, f.pg ? { pg: f.pg } : {}, f.box && f.mime !== 'application/pdf' ? { box: f.box } : {}, f.big ? { big: true } : {});
    const ok = await db.runTransaction(async (tx) => {
      const s = await tx.get(mref), F = s.exists && Array.isArray(s.get('files')) ? s.get('files') : null;
      if (!F || F.length !== k || s.get('st') !== 'new') return false;
      tx.update(mref, { files: F.concat([fo]) });
      return true;
    });
    if (!ok) { await bucket.file(path).delete({ ignoreNotFound: true }).catch(() => {}); break; }
    n++;
  }
  return n;
}
// הורדה ובדיקה של קבצים מצורפים (כמו בקליטה): חתימה, inspect, עמודי PDF, עותק קטן למזכירה, תקרת AI_MAX. → [{ buf, mime, name, ai, toAi, big, pg }]
async function attLoad(c, gid, atts) {
  const files = [];
  let tot = 0;
  for (const a of atts) {
    let buf = null, big = null;
    try { const bg = a.size > EM.FILE_MAX, j = await c.att(gid, a.id, bg ? 60000 : 30000, bg ? 36 * 1024 * 1024 : 0); buf = Buffer.from(String(j.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64'); } catch (e) { logger.warn('edb-mail: attachment download failed', { reason: why(e) }); continue; }
    if (buf.length > EM.FILE_MAX && buf.length <= EM.BIG_MAX && a.mime !== 'application/pdf') { if (!EM.imgMagic(buf)) continue; big = await odims(buf); if (!big) continue; }
    const chk = SI.inspect(big ? buf.subarray(0, 1024 * 1024) : buf);
    if (!chk.ok || !EM.MIMES.includes(chk.mime)) continue;
    const pg = chk.mime === 'application/pdf' ? await EM.pdfPages(buf) : 0;
    const ai = chk.mime === 'application/pdf' ? null : await shrink(buf, EM.AI_PX, 80);
    const aiLen = ai ? ai.buf.length : buf.length, toAi = tot + aiLen <= EM.AI_MAX;
    if (toAi) tot += aiLen;
    files.push({ buf, mime: chk.mime, name: EM.fileName(a.fn, files.length, chk.mime), ai: ai && ai.buf, toAi, big: big ? { w: big.w, h: big.h } : null, pg });
  }
  return files;
}
// 9.12.2026 (החלטת בעל העסק): תשובה בשרשור של פריט פתוח עם קבצים – כל קובץ נבדק בנפרד על ידי המזכירה:
//   אישור תשלום → נשמר בפריט + התראה למנהלים (payAdd); דף אכיל → מצטרף לפריט + התראה (רק מהשולח המקורי המאומת, וכשהלקוחה לא באמצע תיקון –
//   שם הקובץ משמש לתיקון עצמו, fixGo); כל השאר – רק רישום. הבדיקה נכשלה → "לטיפול" (thrf). מחזיר תיאור קצר לרישום
async function thrFiles(db, mref, d, x, c, p, txt, same, o, now) {
  const all = EM.pickAll((p.att || []).concat(p.xatt || []), true);
  if (!all.length) return '';
  const files = await attLoad(c, x.gid, all.slice(0, EM.ATT_MAX)), sent = files.filter((f) => f.toAi);
  if (!files.length) return 'nofile';
  let res = null;
  try { if (sent.length) res = await classify(db, d.subj || '', txt, sent, Object.assign({}, o, { raw: true, hx: hxP(d) })); } catch (e) { logger.warn('edb-mail: thread files check failed', { reason: why(e) }); }
  if (!res || !res.fit) { await todo(db, mref, 'thrf', now, { txt: files.length + ' קבצים: ' + files.map((f) => f.name).slice(0, 3).join(', ') }); return 'thrf'; }
  const pay = EM.parsePay(res.text, sent.length), boxes = EM.parseBoxes(res.text, sent.length), out = [];
  const P = sent.filter((f, i) => pay[i]), E = sent.filter((f, i) => !pay[i] && res.fit[i] === true).map((f) => Object.assign(f, { box: boxes[sent.indexOf(f)] }));
  if (P.length) { await payAdd(db, same ? mref : null, bucketOf(o.bucket), P, x, now); // רק שולח מקורי ומאומת משויך לפריט; אחרת – התראה בלבד (בדיקת אבטחה)
    out.push('pay' + P.length); }
  const fixing = !!d.pv && ['sent', 'img'].includes(d.pv.st);
  if (E.length && same && !fixing) {
    const n = await filesAdd(db, mref, bucketOf(o.bucket), E, now);
    if (n) {
      out.push('add' + n);
      await db.collection('sec_log').doc().set(elog('edbmAdd', { tgt: mref.id, note: String(n) }));
      await note(db, mref.id, 'add' + now, 'הלקוחה שלחה בשרשור ' + (n > 1 ? n + ' קבצים נוספים' : 'קובץ נוסף') + ' לדף האכיל, והם צורפו לפריט. פתחו את "דף אכיל מהמייל".', now);
    }
  } else if (E.length) out.push('edb' + E.length + (fixing ? ':fix' : ':from'));
  if (all.length > EM.ATT_MAX || files.length > sent.length) out.push('rest');
  return out.join('+') || 'other';
}

// ---------- העובד ----------
async function work(bizId, id, o) {
  const biz = await T.loadBiz(bizId);
  if (!biz || biz.status !== 'active' || !biz.features || biz.features.secretary !== true) return { skip: 'biz' };
  return T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, async () => {
    const r = await workIn(id, o || {});
    const re = !!(o && o.k === 'r');
    if (String(id)[0] === 'w' && r && (re ? r.edb === 'err' : r.edb && !['ok', 'dup'].includes(r.edb))) await EW().fail(T.tdb(), id, r.edb, re).catch((e) => logger.warn('edb-mail: wa fail notice', { reason: why(e) }));
    return r;
  });
}
// מכסה יומית לעסק (sec_cfg/mail_use.edbm) – הגנה מהצפה (ספאם עם תמונות)
async function dayTake(db, now) {
  const ref = db.doc('sec_cfg/mail_use'), d = C.dayKey(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const x = s.exists && s.get('edbm') && typeof s.get('edbm') === 'object' ? s.get('edbm') : {};
    const n = x.d === d ? Number(x.n) || 0 : 0;
    if (n >= DAY_MAX) return false;
    tx.set(ref, { edbm: { d, n: n + 1 } }, { merge: true });
    return true;
  });
}
// בדיקת המזכירה: קריאה אחת עם כל הקבצים. מחזיר מערך אמת/שקר לפי הסדר, או null (תשובה לא קריאה). זורק בתקלה / מגבלת קצב / מצב חיסכון.
// 30.11: o.raw – מחזיר גם את מלל התשובה (להוראות ולמסגרות). files[i].ai – עותק קטן לשליחה (אם יש)
async function classify(db, subj, txt, files, o) {
  const mt = await C.meter(db, '_edbm', 'fast', true, RATE);
  if (mt.saving) { await C.settle(db, '_edbm', mt, -mt.reserved, false).catch(() => {}); throw Object.assign(new Error('saving'), { code: 'saving' }); }
  let r;
  try {
    // 9.12.2026: קבצים בשרשור – עם היסטוריית השיחה (o.hx). בלעדיה – ההנחיה והפרומפט כמו קודם
    const hx = Array.isArray(o && o.hx) ? o.hx : [], hs = EM.hxText(hx);
    r = await (o.ai || AI.multi)({ system: hs ? EM.SYS + ' ' + EM.HX_SYS.trim() : EM.SYS, parts: [{ text: hs + EM.userText(subj, txt, files.length) }].concat(files.map((f) => ({ mime: f.ai ? 'image/jpeg' : f.mime, b64: (f.ai || f.buf).toString('base64') }))), json: true, timeoutMs: 60000 });
  } catch (e) { await C.settle(db, '_edbm', mt, -mt.reserved, false).catch(() => {}); throw e; }
  await C.settle(db, '_edbm', mt, AI.costMc('fast', (r && r.usage) || {}) - mt.reserved, false).catch(() => {});
  const fit = EM.parseAi(r && r.text, files.length);
  return o && o.raw ? { fit, text: r && r.text } : fit;
}
async function workIn(id, o) {
  if (o && o.k === 'r') return replyIn(id, o); // 30.11 סבב 2: תשובת הלקוחה בשרשור
  const db = T.tdb(), now = o.now || Date.now(), sc = T.scope() || {};
  const ref = inRef(db, id);
  const x = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const v = s.data();
    if (v.ch !== 'mail' || !(v.edb === 'q' || (v.edb === 'work' && now - (Number(v.edbAt) || 0) > LEASE))) return null;
    tx.update(ref, { edb: 'work', edbAt: now });
    return v;
  });
  if (!x) return { skip: 'taken' };
  // 17.12.2026: כל סיום בלי אזהרה משלו (ok, dup, ai, notfit, pay...) מוחק אזהרה קודמת של אותו מייל (מניסיון קודם) – כדי שלא תישאר אזהרה ישנה
  const fin = async (st, extra, keepW) => { if (!keepW) await db.doc('edbw/' + id).delete().catch(() => {}); await ref.update({ edb: st, edbAt: now }); return Object.assign({ edb: st }, extra || {}); };
  // 17.12.2026: מייל שכתוב בו "דף אכיל" (או שבעל העסק העביר) ולא נקלט – אזהרה בחלון "דפים אכילים מהמייל". נקלט – אזהרה קודמת (אם הייתה) נמחקת
  let wsaid = x.edbF === true || edbSaid(x.subj, x.text);
  const wfin = async (st, w, extra) => { if (wsaid) await warn(db, id, w, x, now); return fin(st, extra, wsaid); };
  let made = false; // הפריט כבר נוצר (edbm) – תקלה אחרי זה לא נחשבת 'לא נקלט'
  try {
    const mid = midOf(id), mref = db.doc('edbm/' + mid);
    if ((await mref.get()).exists) return fin('dup');
    if (typeof x.box !== 'string' || typeof x.gid !== 'string') return wfin('bad', 'err');
    const { c } = await boxC(db, x.box);
    let p = null;
    try { p = G.parseMsg(await c.full(x.gid)); } catch (e) { if (gone404(e)) return wfin('gone', 'gone'); p = null; } // מייל גדול מדי לשליפה מלאה – המבנה בלבד והמלל שנשמר
    let att = p && p.att.length ? p.att.concat(p.xatt || []) : null;
    if (!att) { try { att = G.attAll(await c.struct(x.gid)); } catch (e) { if (gone404(e)) return wfin('gone', 'gone'); throw e; } }
    const raw = (p && p.text) || x.text || '';
    const subj = EM.cleanSubj((p && p.subj) || x.subj || ''), txt = EM.cleanText(raw, subj);
    const c0 = EM.candidate(subj, raw, att);
    wsaid = wsaid || edbSaid(subj, raw);
    // 9.12.2026 (החלטת בעל העסק): מייל בשרשור של פריט דף אכיל קיים – כל קובץ נבדק על ידי המזכירה ("Re: דף אכיל" בנושא לא מספיק). אישור תשלום – נשמר בפריט הקודם, לא להדפסה
    const thrD = x.edbF === true || !x.thr ? null : await thrAny(db, x.thr).catch(() => null);
    const cand = x.edbF === true && c0.atts.length ? Object.assign({}, c0, { ok: true, why: 'edb' }) : thrD && c0.atts.length ? Object.assign({}, c0, { ok: true, why: 'thr' }) : c0; // 29.11.2026: בעל העסק ביקש (offer force)
    if (!cand.ok) return wfin('no', 'nofile');
    if (!(await dayTake(db, now))) { await db.collection('sec_log').doc().set(elog('edbmCap', { tgt: id })); return wfin('cap', 'cap'); }
    const files = [], edb = cand.why === 'edb';
    let tot = 0;
    for (const a of cand.atts) {
      let buf = null, big = null;
      try { const bg = edb && a.size > EM.FILE_MAX, j = await c.att(x.gid, a.id, bg ? 60000 : 30000, bg ? 36 * 1024 * 1024 : 0); buf = Buffer.from(String(j.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64'); } catch (e) { logger.warn('edb-mail: attachment download failed', { reason: why(e) }); continue; }
      // 30.11: תמונה גדולה (רק במייל "דף אכיל", עד 25MB). 7.12.2026 (בעל העסק): לא מוקטנת ולא מקודדת מחדש – נשמר הקובץ המקורי כמו שהוא
      //   (הסיבוב לפי EXIF – בזמן הציור, בלי לגעת בקובץ). בדיקה: חתימה, סוג (JPEG / PNG / WEBP, מהכותרת – בלי פענוח מלא), ו-inspect על תחילת הקובץ. PDF גדול – לא
      if (edb && buf.length > EM.FILE_MAX && buf.length <= EM.BIG_MAX && a.mime !== 'application/pdf') { if (!EM.imgMagic(buf)) continue; big = await odims(buf); if (!big) continue; }
      const chk = SI.inspect(big ? buf.subarray(0, 1024 * 1024) : buf); // גודל, חתימת הקובץ, PDF מוצפן / עם פקודות – נחסם
      if (!chk.ok || !EM.MIMES.includes(chk.mime)) continue;
      const pg = chk.mime === 'application/pdf' ? await EM.pdfPages(buf) : 0; // 9.12.2026: כל עמוד PDF – דף נפרד (מספר הדפים בהודעות ובמחיר)
      // עותק קטן למזכירה (תמונה); לא נוצר – הקובץ עצמו. מעבר לסך AI_MAX – הקובץ לא נשלח לבדיקה (במייל "דף אכיל" – נשמר בכל זאת)
      const ai = chk.mime === 'application/pdf' ? null : await shrink(buf, EM.AI_PX, 80);
      const aiLen = ai ? ai.buf.length : buf.length, toAi = tot + aiLen <= EM.AI_MAX;
      if (toAi) tot += aiLen;
      else if (!edb) continue;
      files.push({ buf, mime: chk.mime, name: EM.fileName(a.fn, files.length, chk.mime), ai: ai && ai.buf, toAi, big: big ? { w: big.w, h: big.h } : null, pg });
    }
    if (!files.length) return wfin('nofile', 'nofile');
    const sent = files.filter((f) => f.toAi), nc = files.length - sent.length; // nc – קבצים שלא נכנסו לבדיקה (תקרת AI_MAX)
    let res = null, err = '';
    const hx = thrD && sent.length ? await thrHx(db, c, { thr: x.thr, box: x.box, from: G.addrOf(x.from) || '', hx: thrD.get('hx') }, x) : null; // 9.12.2026: קבצים בשרשור – עם השיחה
    try { if (sent.length) res = await classify(db, subj, txt, sent, Object.assign({}, o, { raw: true }, hx ? { hx } : {})); } catch (e) { err = why(e); logger.warn('edb-mail: classify failed', { reason: err }); }
    const fit0 = res && res.fit;
    // הבדיקה נכשלה (תקלה, מגבלת קצב, מצב חיסכון, תשובה לא קריאה): כשהשולח ביקש במפורש דף אכיל – הקבצים מגיעים עם הערה "לא נבדק"; אחרת – לא
    const unchecked = !fit0;
    if (unchecked && !edb) { // 9.12.2026: קבצים בשרשור של דף אכיל שלא נבדקו – לא בשקט: התראה למנהלים
      if (thrD) await WA().notifyMgrs(db, 'edbm|' + thrD.id + '|thrf|' + id, 'דף אכיל מהמייל – קבצים שלא נבדקו', 'הגיעו ' + files.length + ' קבצים בשרשור של דף אכיל מ-' + (G.addrOf(x.from) || 'כתובת לא ידועה') + ', והמזכירה לא הצליחה לבדוק אותם. בדקו במייל.', now).catch(() => 0);
      return fin('ai', { why: err || 'bad' });
    }
    // 30.11 (בעל העסק): מייל "דף אכיל" – כל הקבצים נשמרים, בלי סינון של המזכירה. 9.12.2026: חוץ מאישור תשלום (pay) – לא להדפסה.
    //   קובץ שלא נכנס לבדיקה (AI_MAX): במייל "דף אכיל" – נשמר; אחרת – נשמר רק אם המזכירה מצאה במייל הזה לפחות דף אכיל אחד (עם הערה "לא נבדק")
    const pay = res ? EM.parsePay(res.text, sent.length) : [], isPay = (f) => f.toAi && pay[sent.indexOf(f)] === true;
    const anyFit = !!fit0 && fit0.some((v) => v === true);
    const fitOf = (f) => !isPay(f) && (edb || (f.toAi ? fit0[sent.indexOf(f)] === true : anyFit));
    const keep = files.filter(fitOf), pays = files.filter(isPay);
    if (!keep.length) {
      await db.collection('sec_log').doc().set(elog('edbmNo', { tgt: id, note: String(files.length) + (pays.length ? ':pay' + pays.length : '') + (nc ? ':nc' + nc : '') }));
      if (pays.length) { await payAdd(db, thrD && thrD.get('st') === 'new' && thrD.get('ua') !== true && !!x.from && x.auth === true && G.addrOf(x.from) === thrD.get('from') ? thrD.ref : null, bucketOf(o.bucket), pays, x, now); return fin('pay'); }
      return fin('notfit');
    }
    const boxes = res ? EM.parseBoxes(res.text, sent.length) : [];
    const bucket = bucketOf(o.bucket), out = [];
    for (const [n, f] of keep.entries()) {
      const path = (sc.prefix || '') + 'edb_mail/' + mid + '/' + n;
      await bucket.file(path).save(f.buf, { contentType: f.mime, resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
      const fo = Object.assign({ path, type: f.mime, name: f.name }, f.big || EM.dims(f.buf) || {});
      const bx = f.toAi ? boxes[sent.indexOf(f)] : null;
      if (bx && f.mime !== 'application/pdf') fo.box = bx;
      if (f.big) fo.big = true; // מעל 10MB (7.12.2026: הקובץ המקורי, לא מוקטן)
      if (f.pg) fo.pg = f.pg; // 9.12.2026: מספר העמודים ב-PDF
      if (!f.toAi) fo.nc = true; // 9.12.2026: לא נבדק על ידי המזכירה (תקרת הגודל לבדיקה)
      out.push(fo);
    }
    const doc = { from: G.addrOf(x.from) || '', subj, txt, at: now, files: out, st: 'new', ua: x.auth !== true, ai: unchecked ? 'no' : 'ok', gone: false,
      thr: typeof x.thr === 'string' ? x.thr.slice(0, 64) : '', gm: typeof x.mid === 'string' ? x.mid.slice(0, 300) : '', box: x.box }; // 30.11 סבב 2: לתשובה בשרשור
    const h0 = EM.hxItem('c', (subj ? 'נושא: ' + subj + '\n' : '') + txt + '\n[' + files.length + ' קבצים מצורפים]', now); // 9.12.2026: היסטוריית השיחה – המייל המקורי
    if (x.box === 'wa') Object.assign(doc, { wa: x.wa, pn: x.pnid || '' });
    if (h0) doc.hx = [h0];
    if (typeof x.name === 'string' && x.name.trim()) doc.nm = x.name.trim().slice(0, 100); // שלב ד' חלק ב': שם השולח – רק לסינון הידע (שם הלקוחה לא נשמר בידע)
    // ההוראות מהמלל (טיוטה מוכנה במסך ההדפסה). אינדקס הקובץ במודל → אינדקס הקובץ השמור. לא קריא / נכשל – none
    const plan = res ? EM.parsePlan(res.text, sent.map((f) => keep.indexOf(f))) : null;
    doc.plan = Object.assign(plan || { v: 1, st: 'none', items: [], miss: [] }, { at: now });
    if (unchecked) doc.note = EM.NOTE_AI; else if (!txt) doc.note = EM.NOTE;
    if (!unchecked && keep.some((f) => !f.toAi)) doc.note = ((doc.note ? doc.note + '. ' : '') + 'חלק מהקבצים גדולים מדי לבדיקה של המזכירה ולא נבדקו – אנא בדקו אותם').slice(0, 200); // 9.12.2026
    try { await mref.create(doc); } catch (e) { if (e && e.code === 6) return fin('dup'); throw e; }
    made = true;
    await db.collection('sec_log').doc().set(elog('edbmIn', { tgt: mid, note: out.length + '/' + files.length + (unchecked ? ':unchecked' : '') + (nc ? ':nc' + nc : '') }));
    await db.doc('edbw/' + id).delete().catch(() => {}); // 17.12.2026: נקלט – בלי אזהרה ישנה (למשל "תקלה" לפני ניסיון חוזר)
    // 9.12.2026: יותר מ-20 קבצים – לא נזרקים בשקט: "לטיפול" עם הסיבה. אישור תשלום – נשמר בפריט (לא להדפסה) והמנהלים מקבלים התראה
    if (cand.over > 0) await todo(db, mref, 'many', now, { txt: 'במייל ' + (cand.atts.length + cand.over) + (cand.over >= 21 ? '+' : '') + ' קבצים מתאימים; נקלטו ' + cand.atts.length }).catch((e) => logger.warn('edb-mail: many todo failed', { reason: why(e) }));
    if (pays.length) await payAdd(db, mref, bucket, pays, x, now).catch((e) => logger.warn('edb-mail: pay save failed', { reason: why(e) }));
    // 30.11 סבב 2: הוראות ברורות → טיוטה ללקוחה לאישור; מידה שלא נכנסת → שאלה ללקוחה. רק לשולח מאומת. תקלה כאן לא פוגעת בקליטה
    let auto = '';
    const gc = await gCfg(db); // שלב ד': גיטי פעילה – הזרימה שלה (gitiIn); כבויה – בדיוק כמו קודם
    if (gc.on) {
      try { auto = await gitiIn(db, mref, doc, x, keep.map((f) => f.buf), { subj, txt, names: (Array.isArray(att) ? att : []).map((a) => a && a.fn) }, gc, o, now); } catch (e) { auto = 'err'; logger.warn('edb-mail: giti failed', { reason: why(e) }); }
    } else if (x.auth === true && doc.from && x.st !== 'sus' && !BOT_HW.includes(x.hw)) { // לא למענה אוטומטי / דיוור / noreply (מניעת לולאה)
      try { auto = doc.plan.st === 'ask' ? await askSend(db, mref, o) : doc.plan.st === 'ok' ? await autoPv(db, mref, keep.map((f) => f.buf), o) : ''; } catch (e) { auto = 'err'; logger.warn('edb-mail: auto send failed', { reason: why(e) }); }
    }
    if (x.box === 'wa' && /(^|,)(err|manual|(pv|ask|ack|draft)-(?!print|tk))/.test(auto)) await todo(db, mref, 'go', now, { txt: 'הטיוטה לא נשלחה ללקוח בווצאפ (' + auto.slice(0, 60) + ')', nomail: true }).catch(() => {});
    return fin('ok', Object.assign({ mid, n: out.length }, auto ? { auto } : {}));
  } catch (e) {
    logger.warn('edb-mail: work failed', { reason: why(e) });
    await db.collection('sec_log').doc().set(elog('edbmErr', { tgt: id, note: String(why(e)).slice(0, 40) })).catch(() => {});
    if (wsaid && !made) await warn(db, id, 'err', x, now);
    await ref.update({ edb: 'err', edbAt: now }).catch(() => {});
    return { edb: 'err' };
  }
}


// ---------- 30.11.2026, סבב 2: טיוטה ללקוחה לאישור, שאלה על מידה, תשובת הלקוחה, הדפסה אחרי אישור ----------
// מייל שאינו מאדם (sec_in.hw מ-G.humanOf): לעולם לא אישור ולא שולחים אליו (מניעת לולאה מול מענה אוטומטי)
const BOT_HW = ['spam', 'cat', 'list', 'bulk', 'auto', 'nofrom', 'noreply', 'sus'];
const ALB_RE = /^[A-Za-z0-9_-]{8,40}$/, MID_RE = /^m[0-9a-f]{32}$/, PV_MAX = 20, PNG_MAX = 30 * 1024 * 1024, DPIS = [600, 450, 300], LIM = { limitInputPixels: 1.2e8 };
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const rid = () => Array.from(crypto.randomBytes(20), (b) => ABC[b % 62]).join('');
const WA = () => require('./secretary-wa')._core;
const TK = require('./lib/tk-time');
const USER_HOUR = 20, USER_DAY = 30, USER_NEW_DAY = 10, AUTO_MIN = 15 * 60000; // תיקון בודק: גם מכסה יומית למשתמש, וקטנה יותר לכתובות חדשות (בלי רשומת edbc) // שלב ב: שליחות ללקוח לכל משתמש בשעה; חלון לתשובה "לבד בפעם הבאה?" אחרי השליחה
const pvAlbs = (pv) => (pv && typeof pv === 'object' ? [].concat(Array.isArray(pv.alb) ? pv.alb : [], Array.isArray(pv.old) ? pv.old : []) : []).filter((v) => typeof v === 'string' && ALB_RE.test(v));
const albPath = (id, f) => ((T.scope() || {}).prefix || '') + 'edb_album/' + id + '/' + f;
async function albDel(db, bucket, ids) {
  for (const id of ids) {
    for (const f of ['page.png', 'thumb.jpg']) await bucket.file(albPath(id, f)).delete({ ignoreNotFound: true }).catch(() => {});
    await db.doc('edba/' + id).delete().catch(() => {});
  }
}
// מידות התמונה אחרי סיבוב EXIF (כמו בדפדפן). null – לא תמונה
async function odims(buf) {
  try { const m = await sharp()(buf, LIM).metadata(); if (!m || !(m.width > 0 && m.height > 0) || !['jpeg', 'png', 'webp'].includes(m.format)) return null; return (m.orientation || 1) >= 5 ? { w: m.height, h: m.width } : { w: m.width, h: m.height }; } catch (e) { return null; }
}
const pxD = (mm, d) => Math.round(mm / 25.4 * d);
const svg = (w, h, body) => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '">' + body + '</svg>');
// 7.12.2026: כיתובים על העיצוב (d.tx) – אותו קוד ציור כמו באפליקציה (lib/edb-text.js, עותק זהה של app-source/www/edb-text.js), על קנבס Skia (@napi-rs/canvas)
// עם אותם קובצי גופן (assets/edb-fonts). נטען רק כשיש כיתוב – דף בלי כיתובים יוצא בדיוק כמו קודם.
const TX_FAM = { rubik: 'Rubik', 'ibm-plex-sans-hebrew': 'IBM Plex Sans Hebrew', assistant: 'Assistant' };
let CANVAS = null;
function canvas() {
  if (CANVAS) return CANVAS;
  const c = require('@napi-rs/canvas'), dir = path.join(__dirname, 'assets', 'edb-fonts');
  for (const f of fs.readdirSync(dir)) {
    const m = /^(rubik|ibm-plex-sans-hebrew|assistant)-(hebrew|latin)-(400|700)-normal\.woff2$/.exec(f);
    if (m) c.GlobalFonts.registerFromPath(path.join(dir, f), TX_FAM[m[1]] + ' ' + m[3]); // שם נפרד לכל משקל: ב-Skia שני משקלים באותו שם – תמיד אותו קובץ (רגיל יצא מודגש)
  }
  return (CANVAS = c);
}
// ההגדרה g.font של הקוד המשותף ("700 40px "Rubik",Arial...") → השם של קובץ המשקל ("Rubik 700"). רק בשרת, רק על הקנבס של הכיתובים
function txFonts(g) {
  let p = Object.getPrototypeOf(g), d = null;
  while (p && !(d = Object.getOwnPropertyDescriptor(p, 'font'))) p = Object.getPrototypeOf(p);
  if (!d || !d.set) return g;
  Object.defineProperty(g, 'font', { configurable: true, get() { return d.get.call(this); }, set(v) {
    d.set.call(this, String(v).replace(/^(\d+) ([^"]*)"([^"]+)"/, (all, w, mid, fam) => (Object.values(TX_FAM).includes(fam) ? w + ' ' + mid + '"' + fam + ' ' + (+w >= 600 ? 700 : 400) + '"' : all)));
  } });
  return g;
}
// אותם גבולות כמו normT באפליקציה (edb-print.js): עד 12 שורות, עד 60 תווים, גודל 1–200 מ"מ, מסגרת 0–20, מיקום -0.5–1.5, סיבוב ±180, k 10–100; גופן – רק השלושה המקומיים
const TX_MAX = 12, TX_LEN = 60;
const txNum = (v, a, b, df) => { v = +v; return isFinite(v) ? Math.min(b, Math.max(a, v)) : df; };
const txHex = (v, df) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : df);
function txNorm(t) {
  if (!t || typeof t !== 'object') return null;
  const s = String(t.s == null ? '' : t.s).slice(0, TX_LEN);
  if (!s.trim()) return null;
  const arc = ['top', 'bot', 'ft', 'fb'].includes(t.arc) ? t.arc : '', o = { s, f: Object.values(TX_FAM).includes(t.f) ? t.f : 'Rubik', b: !!t.b, sz: txNum(t.sz, 1, 200, 10), col: txHex(t.col, '#ffffff'), ol: txHex(t.ol, '#000000'), ow: txNum(t.ow, 0, 20, 3), sh: !!t.sh, x: txNum(t.x, -0.5, 1.5, 0.5), y: txNum(t.y, -0.5, 1.5, 0.5), arc };
  const r = txNum(t.r, -180, 180, 0);
  if (r) o.r = r;
  if (arc === 'ft' || arc === 'fb') o.k = txNum(t.k, 10, 100, 50);
  const rs = (Array.isArray(t.rs) ? t.rs : []).slice(0, 40).map((x) => x && { a: Math.floor(txNum(x.a, 0, s.length, 0)), b: Math.floor(txNum(x.b, 0, s.length, 0)), c: txHex(x.c, '') }).filter((x) => x && x.c && x.a < x.b);
  if (rs.length) o.rs = rs;
  return o;
}
const txOf = (d) => (Array.isArray(d && d.tx) ? d.tx : []).slice(0, TX_MAX).map(txNorm).filter(Boolean);
// שכבה שקופה בגודל המשבצת עם הכיתובים (PNG), או null כשאין כיתוב. o = { ox, oy, ppm, shape } כמו EdbEdit.draw
async function txLayer(d, W, H, o, wp, hp) {
  const tx = txOf(d);
  if (!tx.length) return null;
  const cv = canvas().createCanvas(W, H);
  ET.all(txFonts(cv.getContext('2d')), tx, o, wp, hp);
  return cv.encode('png');
}
// עיצוב אחד (תמונה + מידה + צורה) עם גלישה של 1.5 מ"מ – כמו build / EdbEdit.draw: התמונה ממלאת (cover) את המשבצת, הזזה d.x/d.y ביחס למשבצת,
// בעיגול – חיתוך לעיגול ברדיוס המשבצת + הגלישה, מחוץ לו לבן
// 7.12.2026 (שלב ב, החלטה 3): הגודל וההזזה – EM.cov (עותק של cov באפליקציה) עם הגלישה (bp): התמונה ממלאת גם את רצועת 1.5 המ"מ מחוץ לקו החיתוך, בלי לבן
async function tile(buf, im, q, d, dpi) {
  const S = sharp(), bl = EM.PG.bl, W = pxD(q.w + 2 * bl, dpi), H = pxD(q.h + 2 * bl, dpi), ppm = W / (q.w + 2 * bl), wp = q.w * ppm, hp = q.h * ppm, ox = bl * ppm, oy = bl * H / (q.h + 2 * bl);
  const f = EM.cov(im, { x: d.x, y: d.y, rot: d.rot ? 90 : 0 }, wp, hp, bl * ppm), a = d.rot ? im.h : im.w, b = d.rot ? im.w : im.h;
  const RW = Math.ceil(a * f.sc) + 2, RH = Math.ceil(b * f.sc) + 2; // פיקסל אחד יותר בכל צד – בלי קו לבן מעיגול בקצה הגלישה
  const left = Math.round(ox + wp / 2 + f.tx - RW / 2), top = Math.round(oy + hp / 2 + f.ty - RH / 2);
  const ex0 = Math.max(0, -left), ey0 = Math.max(0, -top), ex1 = Math.min(RW, W - left), ey1 = Math.min(RH, H - top);
  let p = S(buf, LIM).autoOrient();
  if (d.rot) p = p.rotate(90);
  const ov = [];
  if (ex1 > ex0 && ey1 > ey0) ov.push({ input: await p.resize(RW, RH, { fit: 'fill' }).extract({ left: ex0, top: ey0, width: ex1 - ex0, height: ey1 - ey0 }).removeAlpha().png({ compressionLevel: 1 }).toBuffer(), left: left + ex0, top: top + ey0 });
  const tl = await txLayer(d, W, H, { ox, oy, ppm, shape: q.sh }, wp, hp); // כיתובים – מעל התמונה ולפני החיתוך לעיגול (כמו בדפדפן)
  let t = tl ? await S({ create: { width: W, height: H, channels: 3, background: '#ffffff' } }).composite(ov.concat([{ input: tl, left: 0, top: 0 }])).removeAlpha().png({ compressionLevel: 1 }).toBuffer()
    : await S({ create: { width: W, height: H, channels: 3, background: '#ffffff' } }).composite(ov).png({ compressionLevel: 1 }).toBuffer();
  if (q.sh === 'c') t = await S(t).ensureAlpha().composite([{ input: svg(W, H, '<circle cx="' + (ox + wp / 2) + '" cy="' + (oy + hp / 2) + '" r="' + (wp / 2 + bl * ppm) + '" fill="#fff"/>'), blend: 'dest-in' }]).flatten({ background: '#ffffff' }).png({ compressionLevel: 1 }).toBuffer();
  return t;
}
// דף A4: כל המשבצות + קווי חיתוך אפורים (כמו pageBlob: עובי כ-0.14 מ"מ). PNG בלי איבוד + תצוגה קטנה (JPEG) + תמונה ממוזערת לאלבום
// שלב ג': pageG – הציור הכללי (tileOf(q) → PNG של המשבצת; cut – קווי חיתוך). page – כמו קודם (הטיוטה של srvDraft)
async function page(pg, ds, bufs, ims, dpi, cache) {
  return pageG(pg, dpi, cache, (q) => { const d = ds[q.d]; return tile(bufs[d.f], ims[d.f], q, d, dpi); }, true);
}
async function pageG(pg, dpi, cache, tileOf, cut) {
  const S = sharp(), PW = pxD(EM.PG.w, dpi), PH = pxD(EM.PG.h, dpi), k = PW / EM.PG.w, bl = EM.PG.bl, ov = [];
  for (const q of pg.slots) {
    const key = q.d + '|' + q.w + '|' + q.h + '|' + q.sh + '|' + dpi + (q.rt ? '|rt' : '');
    if (!cache[key]) cache[key] = await tileOf(q);
    ov.push({ input: cache[key], left: Math.round((q.x - bl) * k), top: Math.round((q.y - bl) * k) });
  }
  const lw = Math.max(1, Math.round(0.14 * k));
  if (cut) ov.push({ input: svg(PW, PH, pg.slots.map((q) => (q.sh === 'c' ? '<circle cx="' + (q.x + q.w / 2) * k + '" cy="' + (q.y + q.h / 2) * k + '" r="' + q.w / 2 * k + '"' : '<rect x="' + Math.round(q.x * k) + '" y="' + Math.round(q.y * k) + '" width="' + Math.round(q.w * k) + '" height="' + Math.round(q.h * k) + '"') + ' fill="none" stroke="#999999" stroke-width="' + lw + '"/>').join('')), left: 0, top: 0 });
  const raw = await S({ create: { width: PW, height: PH, channels: 3, background: '#ffffff' } }).composite(ov).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const R = () => S(raw.data, { raw: raw.info });
  const png = await R().png({ compressionLevel: 6 }).toBuffer();
  const jpg = await R().resize({ width: 1000 }).jpeg({ quality: 72 }).toBuffer();
  const th = await R().resize(300, 424, { fit: 'fill' }).jpeg({ quality: 80 }).toBuffer();
  return { png, jpg, th, w: PW, h: PH };
}
// שלב ג': משבצת לפי המפרט. עיצוב "פשוט" (הזזה, סיבוב 0 / 90, כיתובים) – tile כמו קודם (אותו פלט בדיוק); אחרת – הציור המלא של העורך (lib/edb-draw.js, Skia).
// q.rt (A4 / A5 לרוחב) – העיצוב מצויר במידה המסובבת ומסובב ב-90° (כמו pageBlob). sv = { buf, dims, m } – הקובץ, מידותיו אחרי EXIF, ורשומת התמונה במפרט
// 11.12.2026 (בעל העסק): cgs – קולאז' (d.cg, רק ב-A4 מלא): הקבצים של התמונות לפי הסדר ({ buf, m } מ-specSrc). כל תמונה מפוענחת רק בגודל שהתא שלה צריך
async function tileSpec(sv, d, q, dpi, cgs) {
  if (!q.rt && !cgs && J.simple(d)) return tile(sv.buf, sv.dims, q, d, dpi);
  const w = q.rt ? q.h : q.w, h = q.rt ? q.w : q.h, bl = EM.PG.bl, W = pxD(w + 2 * bl, dpi), H = pxD(h + 2 * bl, dpi);
  let cg = null;
  if (cgs) {
    const ppm = W / (w + 2 * bl), G = J.C.cgCells(cgs.length, (w + 2 * bl) * ppm, (h + 2 * bl) * ppm, J.C.CG_GAP * ppm), L = [];
    for (let i = 0; i < cgs.length; i++) {
      const m = cgs[i].m, c = G[i], k = Math.max(c.w / m.w, c.h / m.h), F = J.C.fitCap(m.w, m.h, Math.min(Math.max(m.w, m.h), Math.ceil(k * Math.max(m.w, m.h)) + 2));
      const b = await sharp()(cgs[i].buf, LIM).autoOrient().resize(F.w, F.h, { fit: 'fill' }).flatten({ background: '#ffffff' }).png({ compressionLevel: 1 }).toBuffer();
      L.push({ img: { w: m.w, h: m.h }, src: await canvas().loadImage(b) });
    }
    cg = (j) => L[d.cg.indexOf(j)] || null;
  }
  if (!sv.img && (!cgs || J.C.adjNeeded(d))) {
    const flat = await sharp()(sv.buf, LIM).autoOrient().resize(sv.m.w, sv.m.h, { fit: 'fill' }).flatten({ background: '#ffffff' }).png({ compressionLevel: 1 }).toBuffer(); // כמו mkImg: על רקע לבן, בגודל של המפרט
    const P = J.C.fitCap(sv.m.w, sv.m.h, 1024), sm = await sharp()(flat).resize(P.w, P.h, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
    sv.img = await canvas().loadImage(flat); sv.lv = DR.levels(sm);
  }
  const cv = canvas().createCanvas(W, H), g = txFonts(cv.getContext('2d'));
  DR.draw(g, W, H, { d, img: { w: sv.m.w, h: sv.m.h, lv: sv.lv }, src: cg ? null : sv.img, ox: bl * W / (w + 2 * bl), oy: bl * H / (h + 2 * bl), ppm: W / (w + 2 * bl), wMm: w, hMm: h, shape: q.sh, bl, cg });
  DR.freeKey();
  const t = await cv.encode('png');
  return q.rt ? sharp()(t).rotate(90).png({ compressionLevel: 1 }).toBuffer() : t;
}
// נתיב קובץ של המפרט (p: f0–f3 / x0–x79) בתיקייה של הפריט
const specPath = (mid, p) => ((T.scope() || {}).prefix || '') + 'edb_mail/' + mid + '/' + (p[0] === 'f' ? p.slice(1) : p);
// טוען את קובצי המפרט (פעם אחת לכל קובץ). have – קבצים שכבר בזיכרון { p: buf }. קובץ חסר / לא תמונה – שגיאה (render)
// זיכרון (תיקון בודק): עד IMG_DRAW תמונות שונות בציור אחד (יותר – שגיאה → לנציג); התמונה המפוענחת (sv.img) משוחררת כשעוברים לעיצוב עם תמונה אחרת
const IMG_DRAW = 8;
function specSrc(bucket, mid, spec, have) {
  const M = {};
  let last = '';
  return async (d) => {
    const m = J.imgOfD(spec, d);
    if (!m) throw new Error('img');
    if (last && last !== m.p && M[last]) { M[last].img = null; M[last].lv = null; }
    last = m.p;
    if (!M[m.p]) {
      if (Object.keys(M).length >= IMG_DRAW) throw new Error('img-many');
      const buf = (have && have[m.p]) || (await bucket.file(specPath(mid, m.p)).download())[0], dims = await odims(buf);
      if (!dims) throw new Error('img');
      M[m.p] = { buf, dims, m };
    }
    return M[m.p];
  };
}
// המפרט → דפים באלבום (edba "ממתין לאישור", st ok, by) + תצוגות JPEG. 600 DPI, ואם הדף גדול מ-30MB – 450 / 300 (כמו באפליקציה)
async function specAlb(db, bucket, spec, src, nm, by, now) {
  const alb = [], jpg = [], cache = {};
  try {
    for (const pg of J.pagesOf(spec)) {
      let r = null;
      for (let i = 0; i < DPIS.length; i++) {
        const dpi = DPIS[i];
        r = await pageG(pg, dpi, cache, async (q) => {
          const d = spec.ds[q.d], cgs = J.C.cgOn(spec.k, d) ? [] : null; // 11.12.2026: קולאז' – כל התמונות שלו (עד CG_MAX = IMG_DRAW)
          if (cgs) for (const i of d.cg) cgs.push(await src({ im: i }));
          return tileSpec(await src(d), d, q, dpi, cgs);
        }, spec.cut);
        if (r.png.length <= PNG_MAX) break;
        while (i + 2 < DPIS.length && r.png.length * Math.pow(DPIS[i + 1] / DPIS[i], 2) > PNG_MAX * 1.05) i++; // הגודל גדל בערך כריבוע ה-DPI (כמו dpiNext באפליקציה)
      }
      if (r.png.length > PNG_MAX) throw new Error('page-big');
      const id = rid();
      await bucket.file(albPath(id, 'page.png')).save(r.png, { contentType: 'image/png', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
      await bucket.file(albPath(id, 'thumb.jpg')).save(r.th, { contentType: 'image/jpeg', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
      await db.doc('edba/' + id).create({ nm: nm.slice(0, 60), k: 'cu', by, at: now, w: r.w, h: r.h, st: 'ok' });
      alb.push(id); jpg.push(r.jpg);
    }
  } catch (e) { await albDel(db, bucket, alb); throw e; }
  return { alb, jpg, spec };
}
// 9.12.2026: היסטוריית השיחה. hx השמור בפריט – גיבוי (קליטה, תשובות הלקוח, כל מייל שנשלח). נכתב בטרנזקציה עם חיתוך ל-HX_N; תקלה – לא מפילה כלום
async function hxAdd(db, mref, w, t, now) {
  const it = EM.hxItem(w, t, now);
  if (!it || !mref) return;
  await db.runTransaction(async (tx) => { const s = await tx.get(mref); if (s.exists) tx.update(mref, { hx: EM.hxPush(s.get('hx'), it) }); }).catch((e) => logger.warn('edb-mail: hx save failed', { reason: why(e) }));
}
// לפרומפט: כל השרשור מ-Gmail (קריאה אחת, בלי קבצים – threadText), כולל תשובות שהעסק כתב ישירות מ-Gmail. נכשל / ריק – hx השמור (פריט ישן בלי hx – בלי היסטוריה, כמו קודם)
async function thrHx(db, c, d, x) {
  const keep = EM.hxOf(d && d.hx);
  try {
    const thr = (d && d.thr) || (x && x.thr) || '', box = (d && d.box) || (x && x.box) || '';
    if (!thr || typeof box !== 'string' || !box) return keep;
    const gc = (c && x && x.box === box ? c : null) || (await boxC(db, box)).c;
    if (!gc || typeof gc.threadText !== 'function') return keep;
    const bx = SG().mailCfgOf(await db.doc('sec_cfg/mail').get()).boxes[box] || {};
    const t = await gc.threadText(thr);
    const ps = (Array.isArray(t && t.messages) ? t.messages : []).slice(-50).map((m) => { const p = G.parseMsg(m); if (p) p.text = G.ents(p.text || ''); return p; });
    const L = EM.hxFrom(ps, { cust: (d && d.from) || '', biz: G.addrOf(bx.addr || ''), skip: (x && x.gid) || '' });
    return L.length ? L : keep;
  } catch (e) { logger.warn('edb-mail: thread history failed', { reason: why(e) }); return keep; }
}
const hxP = (d) => (d && Array.isArray(d.hxp) ? d.hxp : EM.hxOf(d && d.hx)); // מה שנכנס לפרומפט
const pvName = (m) => ('ממתין לאישור – ' + (m.subj || m.from || 'דף אכיל')).slice(0, 60);
// תשובה ללקוחה באותו שרשור, לכתובת השולח המקורית בלבד (לא Reply-To, לא מתוך המלל). אוטומטית – גם "עצור הכל". מכסת היוצאים היומית
// שלב ד': ref – הפריט (edbm); בשליחה אוטומטית כשגיטי פעילה – השער gGate (נציג אנושי, תקרת הודעות לשרשור וליום). go – { hu: true } – מותר גם אחרי בקשת נציג
// ההודעה הראשונה של העסק בשיחה: עוד לא נשלח שום מייל (מענה, שאלה, תצוגה, או הודעה בהיסטוריה). m – המסמך לפני השליחה
const firstMsg = (m) => !!m && !EM.hxOf(m.hx).some((h) => h.w === 'b') && !(m.ack && m.ack.st === 'sent') && !(m.ask && m.ask.st === 'sent') && !(m.pv && Number(m.pv.n) >= 1) && !m.hk;
async function thrSend(db, m, text, att, auto, now, ref, go) {
  const SGc = SG();
  const isW = m.box === 'wa', bx = isW ? null : SGc.mailCfgOf(await db.doc('sec_cfg/mail').get()).boxes[m.box];
  if (!isW && (!bx || bx.st !== 'ok')) return { no: 'box' };
  const to = G.addrOf(m.from);
  if (!to || !m.thr) return { no: 'to' };
  if (WA().waCfgOf(await db.doc('sec_cfg/wa').get()).stop.on) return { no: 'stop' }; // גם בלחיצה של העובדת (תיקון בודק סבב 2 – כמו בתוכנית)
  const q = go && go.q && go.q.pre && !go.q.used ? go.q : null; // 11.12.2026 (בעל העסק): בלוק התשובות לשאלות – בראש ההודעה הראשונה שנשלחת, פעם אחת
  if (go && go.cfg) text = EM.mailText(text, go.cfg, !isW && firstMsg(m), q ? q.pre : ''); // 11.12.2026: נוסחים – הפתיח רק בהודעה הראשונה בשיחה
  else if (q) text = q.pre + '\n\n' + text;
  if (auto && ref) { const g = await gGate(db, ref, now, go); if (g) return { no: g }; } // תיקון בודק: המונים עולים רק אחרי "עצור הכל" ובדיקת התיבה
  if (isW) {
    const r = await EW().send(db, m, text, att, EM.sigOf((go && go.cfg) || await gCfg(db)), ref);
    if (r.sent) { if (q) q.used = true; await hxAdd(db, ref, 'b', text, now); }
    return r;
  }
  if (!(await SGc.outTake(db, now))) return { no: 'out' };
  // Message-ID ידוע (שלנו), ואם Gmail החליף אותו – זה ש-Gmail שמר (קריאה אחת). כך תשובת הלקוחה מקושרת לשליחה המסוימת (In-Reply-To)
  const dom = (/@([A-Za-z0-9.-]{3,100})$/.exec(bx.addr || '') || [])[1] || 'mail.invalid';
  let mid = '<edbm.' + rid() + '@' + dom + '>';
  try {
    const c = (await SGc.access(db, (T.scope() || {}).bizId, 'mail', m.box)).c;
    // 9.12.2026: מימין לשמאל – חלק HTML (dir=rtl) + RLM בתחילת הטקסט הפשוט
    const res = await c.send(G.mime({ to, subj: G.reSubj(m.subj || ''), text: EM.RLM + text, html: EM.mailHtml(text), inReplyTo: m.gm || '', auto: !!auto, att: att || undefined, msgId: mid }), m.thr);
    const gmid = String((res && res.id) || '').slice(0, 64);
    try { const q = gmid ? G.parseMsg(await c.meta(gmid)) : null; if (q && /^<[^<>\s]{3,300}>$/.test(q.mid)) mid = q.mid; } catch (e) { /* נשאר המזהה שלנו */ }
    if (q) q.used = true;
    await hxAdd(db, ref, 'b', text, now);
    return { sent: true, gmid, mid };
  } catch (e) { logger.warn('edb-mail: thread send failed', { reason: why(e) }); return { no: 'gmail' }; }
}
// תפיסה אטומית של שדה (ask / pv) – רק אם ok(הערך הנוכחי, המסמך). מחזיר את המסמך (לפני השינוי) או null
async function claim(db, mref, key, ok, val) {
  return db.runTransaction(async (tx) => {
    const s = await tx.get(mref);
    if (!s.exists || !ok(s.get(key), s.data())) return null;
    tx.update(mref, { [key]: typeof val === 'function' ? val(s.get(key)) : val });
    return s.data();
  });
}
// שאלה ללקוחה על מידה שלא נכנסת (החלטה 1): נוסח קבוע (askText), פעם אחת לכל פריט
async function askSend(db, mref, o) {
  const now = (o && o.now) || Date.now();
  const m = await claim(db, mref, 'ask', (a, d) => !a && d.st === 'new' && !!d.plan && d.plan.st === 'ask', { st: 'sending', at: now });
  if (!m) return 'taken';
  const cfg = await gCfg(db), text = EM.askText(m.plan, EM.sigOf(cfg), cfg);
  const r = text ? await thrSend(db, m, text, null, true, now, mref, { cfg }) : { no: 'text' };
  if (!r.sent) { await mref.update({ ask: { st: 'err', why: r.no, at: now } }); await db.collection('sec_log').doc().set(elog('edbmAskNo', { tgt: mref.id, note: r.no })); return 'ask-' + r.no; }
  await mref.update({ ask: { st: 'sent', text, at: now, sentAt: now, by: 'auto' } });
  await db.collection('sec_log').doc().set(elog('edbmAsk', { tgt: mref.id }));
  return 'ask';
}
// שליחת התצוגה ללקוחה – משותף לשליחה האוטומטית ולכפתור באפליקציה. make(m) → { alb, jpg, spec? }. מחזיר 'sent' | 'busy' | סיבה
// שלב ג': o.job(m) → מפרט (מהאפליקציה) או null; o.text – נוסח אחר (תיקון / חזרה לגרסה); o.src – מקור הגרסה ב-rev. pg.spec / o.job → גרסה חדשה (rev) ו-pv.rv;
//   בלי מפרט – pv בלי rv (תשובת הלקוח תעבור לנציג). השדות של שלב ג' (rn, xn, ft, hm) נשמרים בין השליחות
const PV_KEEP = ['rn', 'xn', 'ft', 'hm'];
const keepPv = (pv) => Object.fromEntries(PV_KEEP.filter((k) => pv && pv[k] != null).map((k) => [k, pv[k]]));
const PV_RESEND = ['sent', 'stale', 'chg', 'err', 'perr', 'draft', 'hum', 'cap', 'img', 'fixd'];
async function revAdd(mref, prev, data) {
  const n = (Number(prev && prev.rn) || 0) + 1;
  await mref.collection('rev').doc(String(n)).set(data);
  return n;
}
async function pvGo(db, mref, o) {
  const now = o.now, bucket = bucketOf(o.bucket);
  const ok = (pv, d) => d.st === 'new' && (o.want ? !!pv && o.want(pv) : o.auto ? !pv : !pv || PV_RESEND.includes(pv.st) || (pv.st === 'sending' && now - (Number(pv.at) || 0) > LEASE)); // o.want – תנאי ייעודי (dsend)
  const m = await claim(db, mref, 'pv', ok, (pv) => Object.assign({}, pv || {}, { st: 'sending', at: now }));
  if (!m) return 'busy';
  const prev = m.pv && typeof m.pv === 'object' ? m.pv : {};
  // 11.12.2026 (תיקון בודק): xn – קבצי AI שכבר נשמרו נשארים תפוסים גם כשהשליחה נכשלה
  const back = async (why2, keep) => { await mref.update({ pv: Object.assign({}, prev, o.xn > (Number(prev.xn) || 0) ? { xn: o.xn } : {}, { st: 'err', why: why2, at: now }) }); if (!keep) await db.collection('sec_log').doc().set(elog('edbmPvNo', { tgt: mref.id, note: why2 })); return why2; };
  let pg;
  try { pg = await o.make(m); } catch (e) { logger.warn('edb-mail: draft pages failed', { reason: why(e) }); return back(e && e.code === 'bad-alb' ? 'bad-alb' : 'render'); }
  if (!pg || !pg.alb.length) return back('render');
  const cfg = await gCfg(db);
  let ms = m;
  if (o.before) { try { await o.before(); } catch (e) { logger.warn('edb-mail: go before preview failed', { reason: why(e) }); } ms = Object.assign({}, m, { hx: (await mref.get()).get('hx') || m.hx }); } // 11.12.2026: "הבנתי, מבצעת" – רק אחרי שהתצוגה צוירה, ממש לפניה (הפתיח – רק בהודעה הראשונה)
  const r = await thrSend(db, ms, o.text || EM.pvText(pg.jpg.length, EM.sigOf(cfg), cfg, o.add || ''), pg.jpg.map((b, i) => ({ fn: 'page-' + (i + 1) + '.jpg', mime: 'image/jpeg', buf: b })), o.auto, now, mref, { cfg, q: o.q });
  if (!r.sent) { if (!o.keepAlb) await albDel(db, bucket, pg.alb); return back(r.no); }
  await albDel(db, bucket, pvAlbs(prev).filter((a) => !pg.alb.includes(a))); // הגרסה הקודמת שנשלחה (שליחה מחדש אחרי שינוי) – נמחקת מהאלבום
  const h = typeof o.h === 'string' && /^[0-9]{1,12}$/.test(o.h) ? o.h : null; // גרסת הטיוטה כפי שנשלחה (חתימה מהאפליקציה; בשליחה האוטומטית – אין עד הפתיחה הראשונה)
  const n = (Number(prev.n) || 0) + 1, kp = keepPv(prev);
  if (o.xn > (Number(kp.xn) || 0)) kp.xn = o.xn; // 11.12.2026: קבצים שהשרת שמר לפני השליחה (תמונות AI) – x0…x{xn-1} תפוסים
  let spec = pg.spec || null;
  if (!spec && o.job) { try { spec = await o.job(m, kp); } catch (e) { spec = null; logger.warn('edb-mail: job failed', { reason: why(e) }); } }
  const rv = o.rv ? o.rv : spec ? await revAdd(mref, kp, Object.assign({ spec, by: o.by, at: now, src: o.src || (o.auto ? 'draft' : 'send'), n }, o.rev || {})).catch(() => 0) : 0;
  if (rv > (Number(kp.rn) || 0)) kp.rn = rv;
  // 11.12.2026 (תיקון בודק): נשלחה טיוטה (גם מהאפליקציה) בזמן ששאלות ההבהרה ממתינות – הסבב נסגר, והתשובה הבאה ("מאשרת") – לזרימת האישור הרגילה
  const tkEnd = m.tk && m.tk.st === 'ask' ? { 'tk.st': 'end', 'tk.end': 'pv', 'tk.at': now } : {};
  await mref.update(Object.assign({ pv: Object.assign(kp, { st: 'sent', n, alb: pg.alb, old: [], by: o.by, at: now, sentAt: now, mid: r.mid, mids: (Array.isArray(prev.mids) ? prev.mids : []).concat([r.mid]).slice(-10), h, cur: h }, rv ? { rv } : {}) }, tkEnd));
  await db.collection('sec_log').doc().set(o.auto ? elog('edbmPv', { tgt: mref.id, note: String(pg.alb.length) }) : Object.assign(C.logData(o.by, 'emp', 'edbmPv', { tgt: mref.id, note: String(pg.alb.length) + (rv ? ':v' + rv : '') }), { ch: 'mail' }));
  return 'sent';
}
// שליחה אוטומטית (החלטה 9): הוראות ברורות → השרת מצייר את הדפים ושולח. bufs – הקבצים השמורים לפי הסדר (null – PDF / לא ירד)
async function autoPv(db, mref, bufs, o) {
  const m = (await mref.get()).data() || {};
  const files = Array.isArray(m.files) ? m.files : [];
  const ims = await Promise.all(files.map(async (f, i) => (f && f.type !== 'application/pdf' && bufs[i] ? Object.assign({ box: f.box }, (await odims(bufs[i])) || { w: 0, h: 0 }) : null)));
  const L = EM.srvDraft(m.plan, ims);
  if (!L) return 'manual';
  // שלב ג': הטיוטה כמפרט (כמו fromPlan באפליקציה) – נשמר כגרסה, כדי שתשובת הלקוח תתוקן לבד. הציור – אותו פלט כמו קודם
  let spec = J.specFromDraft(L, ims), add = (o && o.add) || '';
  if (!spec) return 'manual';
  // 11.12.2026 (בעל העסק): בקשה מיוחדת במייל (למשל "להוריד את השורה למטה") – גיטי מנסה לבצע אותה בטיוטה, והתצוגה נשלחת לאישור. לא הצליחה – 'req' ("לטיפול")
  // 11.12.2026 (בעל העסק): כמה בקשות – הכול יחד; לא ברור → מייל אחד עם כל השאלות (tkAsk, 'tk-ask'); בקשות שאין להן פעולה – בתצוגה + "לטיפול" part
  // תיקון בודק: הקובץ הבא – אחרי pv.xn ואחרי קובצי AI שכבר רשומים (aim); bud – עד AIM.AI_OPS_MAX עריכות ותקציב זמן לכל הריצה (הבקשה + השיפור האוטומטי)
  let F = null, aim = m.aim && typeof m.aim === 'object' ? m.aim : {}, xn = AIM.xBase(m.pv, aim);
  const bud = (o && o.bud) || { n: 0, t0: (o && o.aiT0) || Date.now() };
  const have = Object.fromEntries(bufs.map((b, i) => ['f' + i, b]).filter((x) => x[1])), bkt = bucketOf(o && o.bucket), now = (o && o.now) || Date.now();
  if (o && o.fix) {
    F = await firstFix(db, mref, m, spec, bufs, Object.assign({}, o, { have, xn, aim, bud }));
    if (F && F.q) return tkAsk(db, mref, m, F.q, { src: 'first', req: o.tk ? o.tk.req : String(o.fix).slice(0, 1500), qa: o.tk ? o.tk.qa : [], r: o.tk ? o.tk.r : 0 }, o);
    if (F && F.hum) return 'tk-max';
    if (!F) return 'req';
    spec = F.spec; if (F.xn != null) xn = F.xn; if (F.aim) aim = F.aim; if (F.chg) add = (add ? add + '\n' : '') + F.chg;
    if (F.no.length) add = (add ? add + '\n' : '') + FX.noLine(F.no, await gCfg(db));
  }
  // 11.12.2026 (בעל העסק): תמונה באיכות נמוכה / צילום של דף עם שוליים כהים – גיטי משפרת לבד (AI), והתצוגה אומרת את זה ("מקורי" – חזרה למקורית)
  const AU = await aiAuto(db, mref, spec, { o: o || {}, now, cfg: await gCfg(db), xn, aim, bucket: bkt, mid: mref.id, have, bud }).catch((e) => { logger.warn('edb-mail: ai auto failed', { reason: why(e) }); return null; });
  if (AU && AU.ok.length) { spec = AU.spec; add = (add ? add + '\n' : '') + EM.tplText(await gCfg(db), 'aiAuto', {}); }
  if (AU) xn = AU.xn;
  if (lowQ(spec)) add = (add ? add + '\n' : '') + EM.tplText(await gCfg(db), 'lowq', {}); // 11.12.2026 (בעל העסק): תמונה באיכות נמוכה לגודל ההדפסה – שורה בתצוגה לאישור
  // 11.12.2026: עריכת AI שלא בוצעה – "לטיפול" aiimg עם הסיבה (לצוות); אחרת – part כמו קודם. הפירוט המלא לצוות – noRaw (ללקוחה – רק מה שעבר את הבדיקה)
  const part = async () => { if (F && (F.noRaw || F.no).length) await todo(db, mref, F.ai && F.ai.length ? 'aiimg' : 'part', now, { txt: (F.ai && F.ai.length ? F.ai.concat(F.no0 || []) : (F.noRaw || F.no)).join(' | '), nomail: true }); };
  const make = () => specAlb(db, bkt, spec, specSrc(bkt, mref.id, spec, have), pvName(m), 'auto', now);
  // שלב ב (החלטה 2): לבד רק ללקוח שאושר ל"שליחה לבד" (וכתובת של אדם). שלב ג': או כשהסימון של העסק דלוק. אחרת – טיוטה שמורה לבדיקה, בלי שליחה
  if (!(await autoFor(db, m.from))) { const d = await draftSave(db, mref, m, make, Object.assign({}, o || {}, { now, xn })); await part(); return d === 'draft' ? 'draft' : 'draft-' + d; }
  // "הבנתי, מבצעת" – אחרי שהתצוגה צוירה (pvGo o.before), ממש לפניה. נשלח והתצוגה לא יצאה – "לטיפול" go (ההבטחה "נעדכן" מגיעה לצוות)
  let went = false;
  const before = GO_SEP && F && F.go ? async () => { went = await goSend(db, mref, o && o.q, now); } : null; // 13.12.2026 (בעל העסק): מייל אחד – בלי "הבנתי" נפרד
  const r = await pvGo(db, mref, { auto: true, by: 'auto', now, bucket: o && o.bucket, make, add, q: o && o.q, xn, before }); // add – שורת מחיר (9.12.2026: המענה המיידי מתמזג בהודעה הזו)
  if (r === 'sent') await cliSent(db, m.from, 'auto', now).catch(() => null);
  if (r === 'sent') await part();
  else if (went) await todo(db, mref, 'go', now, { txt: 'התצוגה לא נשלחה (' + r + ')', nomail: true });
  return r === 'sent' ? 'pv' : 'pv-' + r;
}
// 11.12.2026 (בעל העסק): איכות נמוכה – משבצת שבה הרזולוציה בפועל (EC.dpi, כמו "איכות" בעורך) מתחת ל-150 DPI (EC.grade 'r' – "תצא מטושטשת").
//   המידות – של התמונה במפרט (spec.imgs), המידה – של המשבצת בדף. לא ידוע – לא מזהירים
// 11.12.2026: lowImgs – האינדקסים (spec.imgs) של התמונות באיכות נמוכה (לשיפור האוטומטי ב-AI)
// 12.12.2026 (בעל העסק): אזהרה רק מתחת ל-100 DPI – תמונה טובה קיבלה אזהרה מיותרת
const LOWQ_DPI = 75; // 13.12.2026: 100 → 75 (תמונת וואטסאפ רגילה על A4 מלא – בערך 90 DPI, והדפסה יוצאת סבירה)
function lowImgs(spec) {
  const out = new Set();
  try {
    const im = Array.isArray(spec && spec.imgs) ? spec.imgs : [];
    for (const p of J.pagesOf(spec)) for (const q of p.slots) {
      const d = spec.ds[q.d];
      if (EC.cgOn(spec.k, d)) { // 11.12.2026: קולאז' – כל תמונה לפי גודל התא שלה
        const G = EC.cgCells(d.cg.length, q.w, q.h, EC.CG_GAP);
        d.cg.forEach((i, j) => { const M = im[i], v = M && M.w > 0 && M.h > 0 && G[j] ? EC.dpi(M.w, M.h, G[j].w, G[j].h, 1, 0) : 0; if (v > 0 && v < LOWQ_DPI) out.add(i); });
        continue;
      }
      const I = d && Number.isInteger(d.im) ? im[d.im] : null;
      if (!I || !(I.w > 0 && I.h > 0)) continue;
      const v = EC.dpi(I.w, I.h, q.rt ? q.h : q.w, q.rt ? q.w : q.h, Math.max(1, +d.z || 1), d.rot);
      if (v > 0 && v < LOWQ_DPI) out.add(d.im);
    }
  } catch (e) { return new Set(); }
  return out;
}
const lowQ = (spec) => lowImgs(spec).size > 0;
// ---------- 7.12.2026, שלב ב: זיכרון לקוח (edbc), טיוטה שמורה, הגבלת קצב, מייל חדש ----------
const cliRef = (db, a) => db.doc('edbc/' + EM.cliKey(a));
async function cliGet(db, a) { const s = EM.normTo(a); if (!s) return null; const d = await cliRef(db, s).get(); return d.exists ? d.data() : null; }
const cliAuto = (c, a) => !!c && c.auto === true && !EM.botAddr(a);
// שלב ג' (החלטה 7): סימון אחד לעסק – edbc/_auto { on, dec, by, at } (רק השרת כותב). דלוק – כל הטיוטות והתיקונים נשלחים לבד לכל הלקוחות (כתובת של אדם).
//   לקוח שסומן "לבד" בשלב ב' (edbc/{key}.auto) – ממשיך לקבל שליחה לבד גם כשהסימון כבוי
const bizRef = (db) => db.doc('edbc/_auto');
async function bizAuto(db) { const d = await bizRef(db).get(); return d.exists ? d.data() : {}; }
async function autoFor(db, a, c0) {
  if (EW().isWa(a)) return true; // ווצאפ: הטיוטה תמיד נשלחת לבד, וההדפסה – רק אחרי אישור הלקוח
  if (EM.botAddr(a)) return false;
  if ((await bizAuto(db)).on === true) return true;
  return cliAuto(c0 !== undefined ? c0 : await cliGet(db, a), a);
}
// אחרי כל שליחה ללקוח: מונה, מתי ומי (uid / 'auto'). מחזיר את הרשומה אחרי העדכון, או null (כתובת לא תקינה)
async function cliSent(db, a, by, now) {
  const s = EM.normTo(a);
  if (!s) return null;
  const ref = cliRef(db, s);
  return db.runTransaction(async (tx) => {
    const d = await tx.get(ref), v = d.exists ? d.data() : {}, up = { a: s, n: (Number(v.n) || 0) + 1, last: now, lastBy: by };
    tx.set(ref, up, { merge: true });
    return Object.assign({}, v, up);
  });
}
const askAuto = (c, a) => !EW().isWa(a) && !!c && c.auto !== true && c.dec !== true && !EM.botAddr(a); // לשאול "לבד בפעם הבאה?" – רק עד שהתקבלה תשובה
// הגבלת קצב לכל משתמש (שליחה ללקוח מהאפליקציה): עד USER_HOUR בשעה ו-USER_DAY ביום; לכתובת בלי רשומת edbc (fresh) – עד USER_NEW_DAY ביום.
// sec_cfg/edbc_use { u: { <uid>: { h (מספר השעה), n, d (יום), dn, nn (חדשות) } } } – שרת בלבד. מחזיר '' (מותר) או 'rate' / 'day' / 'new'
async function userTake(db, uid, now, fresh) {
  const ref = db.doc('sec_cfg/edbc_use'), h = Math.floor(now / 3600e3), d = C.dayKey(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref), u0 = s.exists && s.get('u') && typeof s.get('u') === 'object' ? s.get('u') : {}, u = {};
    for (const [k, v] of Object.entries(u0)) if (v && v.d === d) u[k] = v; // רק היום – המסמך לא גדל
    const x = u[uid] || {}, n = x.h === h ? Number(x.n) || 0 : 0, dn = Number(x.dn) || 0, nn = Number(x.nn) || 0;
    const no = n >= USER_HOUR ? 'rate' : dn >= USER_DAY ? 'day' : fresh && nn >= USER_NEW_DAY ? 'new' : '';
    if (no) return no;
    u[uid] = { h, n: n + 1, d, dn: dn + 1, nn: nn + (fresh ? 1 : 0) };
    tx.set(ref, { u });
    return '';
  });
}
const rateErr = (r) => new HttpsError('resource-exhausted', PV_ERR[r] || PV_ERR.rate, { reason: r });
// התראה על טיוטה לבדיקה: מנהלים – הערה של המזכירה (notifyMgrs, כמו שאר ההתראות כאן); עובדים פעילים עם הרשאת edb – התראת טלפון (כמו hs-push). בשבת / חג – רק ההערה
async function fcmSend(tokens, msg, tag) {
  const { getMessaging } = require('firebase-admin/messaging');
  const r = await getMessaging().sendEachForMulticast(require('./secretary-remind')._core.fcmPayload(tokens, msg, { data: { k: 'edbm' }, tag }));
  return r.responses.map((x, i) => ({ token: tokens[i], ok: x.success, code: x.error && x.error.code }));
}
async function draftNote(db, mid, m, now, o, tx) {
  const T1 = tx ? tx[0] : 'דף אכיל מהמייל – טיוטה לבדיקה', B1 = tx ? tx[1] : 'טיוטה של דף אכיל מוכנה לבדיקה ולא נשלחה ללקוח. פתחו את "דף אכיל מהמייל", בדקו ושלחו ללקוח.';
  await WA().notifyMgrs(db, 'edbm|' + mid + '|' + (tx ? 'fixd' + now : 'draft'), T1, B1 + ' (מאת ' + String(m.from || 'לא ידוע').slice(0, 100) + (m.subj ? ', "' + String(m.subj).slice(0, 80) + '"' : '') + ')', now).catch(() => 0);
  if (TK.quietAt(now)) return 0;
  let n = 0;
  try {
    const RM = require('./secretary-remind')._core;
    const [ad, st] = await Promise.all([db.collection('admins').get(), db.collection('staff').where('perms.edb', '==', true).get()]);
    const mg = new Set(ad.docs.map((x) => x.id));
    const to = st.docs.filter((x) => x.get('active') === true && !mg.has(x.id)).map((x) => x.id).slice(0, 50);
    const send = (o && o.send) || (process.env.FUNCTIONS_EMULATOR === 'true' ? null : fcmSend);
    for (const u of to) {
      const toks = await RM.tokensOf(db, u);
      if (!toks.length) continue;
      if (send) await send(toks, { id: mid, title: T1, body: B1 }, 'edbm_' + mid);
      n++;
    }
  } catch (e) { logger.warn('edb-mail: draft push failed', { reason: why(e) }); }
  return n;
}
// לקוח בלי "לבד": הדפים נשמרים באלבום ("ממתין לאישור") ו-pv.st 'draft' (n 0). העובד פותח, בודק ושולח (pvGo מקבל draft, והדפים האלה נמחקים אחרי השליחה)
async function draftSave(db, mref, m, make, o) {
  const now = o.now;
  if (!(await claim(db, mref, 'pv', (pv, d) => d.st === 'new' && !pv, { st: 'sending', at: now }))) return 'busy';
  let pg = null;
  try { pg = await make(); } catch (e) { logger.warn('edb-mail: draft pages failed', { reason: why(e) }); }
  if (!pg || !pg.alb.length) { await mref.update({ pv: Object.assign({ st: 'err', why: 'render', at: now }, o.xn > 0 ? { xn: o.xn } : {}) }); await db.collection('sec_log').doc().set(elog('edbmPvNo', { tgt: mref.id, note: 'render' })); return 'render'; }
  const drv = pg.spec ? await revAdd(mref, {}, { spec: pg.spec, by: 'auto', at: now, src: 'draft' }).catch(() => 0) : 0;
  await mref.update({ pv: Object.assign({ st: 'draft', n: 0, alb: pg.alb, old: [], by: 'auto', at: now }, drv ? { drv, rn: drv } : {}, o.xn > 0 ? { xn: o.xn } : {}) });
  await db.collection('sec_log').doc().set(elog('edbmDraft', { tgt: mref.id, note: String(pg.alb.length) }));
  await draftNote(db, mref.id, m, now, o);
  return 'draft';
}
// מייל חדש (לא בשרשור) לכתובת שהעובד הקליד – מתיבת המייל המחוברת של העסק (התקינה הראשונה). כמו thrSend: "עצור הכל", מכסת היוצאים היומית, Message-ID ידוע
async function newSend(db, to, subj, text, att, now) {
  const SGc = SG();
  const ent = Object.entries(SGc.mailCfgOf(await db.doc('sec_cfg/mail').get()).boxes).filter(([, b]) => b.st === 'ok').sort((p, q) => p[1].at - q[1].at || (p[0] < q[0] ? -1 : 1))[0];
  if (!ent) return { no: 'box' };
  const [box, bx] = ent;
  if (!EM.normTo(to)) return { no: 'to' };
  if (WA().waCfgOf(await db.doc('sec_cfg/wa').get()).stop.on) return { no: 'stop' };
  if (!(await SGc.outTake(db, now))) return { no: 'out' };
  const dom = (/@([A-Za-z0-9.-]{3,100})$/.exec(bx.addr || '') || [])[1] || 'mail.invalid';
  let mid = '<edbm.' + rid() + '@' + dom + '>';
  try {
    const c = (await SGc.access(db, (T.scope() || {}).bizId, 'mail', box)).c;
    const res = await c.send(G.mime({ to, subj, text: EM.RLM + text, html: EM.mailHtml(text), att, msgId: mid })); // 9.12.2026: מימין לשמאל
    const gmid = String((res && res.id) || '').slice(0, 64), thr = typeof (res && res.threadId) === 'string' ? res.threadId.slice(0, 64) : '';
    try { const q = gmid ? G.parseMsg(await c.meta(gmid)) : null; if (q && /^<[^<>\s]{3,300}>$/.test(q.mid)) mid = q.mid; } catch (e) { /* נשאר המזהה שלנו */ }
    return { sent: true, gmid, mid, thr, box };
  } catch (e) { logger.warn('edb-mail: new send failed', { reason: why(e) }); return { no: 'gmail' }; }
}
async function fileBufs(bucket, files) {
  const out = [];
  for (const f of Array.isArray(files) ? files : []) {
    if (!f || f.type === 'application/pdf' || !PATH_RE.test(String(f.path || ''))) { out.push(null); continue; }
    try { out.push((await bucket.file(f.path).download())[0]); } catch (e) { out.push(null); }
  }
  return out;
}

// ---------- 7.12.2026, שלב ד': "גיטי המזכירה AI" – מענה מיידי, הדפסה ישירה, שאלות, "הודפס בהצלחה", "לטיפול", נציג אנושי ----------
// הכול תחת המתג edbc/_cfg.on (כבוי כברירת מחדל – אז הכול כמו קודם). שדות חדשים ב-edbm (אופציונליים, רק השרת כותב; גרסה ישנה של האפליקציה מתעלמת מהם):
//   ack { st: sending|sent|err, at, why? } – המענה המיידי (פעם אחת לפריט); gn – מספר ההודעות האוטומטיות בשרשור (תקרה EM.THR_MAX);
//   td { why, at, txt?, ans?, ansAt? } – "לטיפול" (ממתין לנציג; why – EM.TD_WHY); hu – הלקוחה ביקשה נציג אנושי (עוצר כל שליחה והדפסה אוטומטית בפריט);
//   okm / erm { st, at } – הודעת "הודפס בהצלחה" / "יש עיכוב" (פעם אחת); rp { by, at, txt } – מענה של נציג מהחלון;
//   ask.k ('miss' – פרטים חסרים, 'print' – "להדפיס?"), ask.r (הסבב); pv.src ('direct' – הדפסה ישירה, 'rep' – נציג הדפיס מהחלון).
// מונה יומי לכתובת: sec_cfg/edbg_use { d, a: { <cliKey>: { m (הודעות), p (תמונות שהודפסו ישר) } } } – שרת בלבד.
const isLP = () => { const s = T.scope() || {}; return !s.prefix || s.bizId === T.BIZ0; }; // כמו stickerBrand: לארג' פעמי בלבד
async function gCfg(db) { const d = await db.doc('edbc/_cfg').get(); return EM.cfgOf(d.exists ? d.data() : null, isLP()); }
const useRef = (db) => db.doc('sec_cfg/edbg_use');
// השער לכל שליחה אוטומטית בפריט (כשגיטי פעילה): נציג אנושי (hu), תקרה לשרשור ותקרה יומית לכתובת. '' – מותר (והמונים עלו)
async function gGate(db, ref, now, go) {
  const c = go && go.cfg ? go.cfg : await gCfg(db); // תיקון בודק: cfg מועבר מהקורא (בלי קריאה חוזרת)
  if (!c.on) return '';
  const day = C.dayKey(now), U = useRef(db);
  const r = await db.runTransaction(async (tx) => {
    const [s, u] = await tx.getAll(ref, U);
    if (!s.exists) return 'gone';
    if (s.get('hu') === true && !(go && go.hu)) return 'hu';
    const gn = Number(s.get('gn')) || 0;
    if (gn >= EM.THR_MAX) return 'thr';
    const k = EM.prKey(s.get('from') || ''), same = u.exists && u.get('d') === day, A = same && u.get('a') && typeof u.get('a') === 'object' ? u.get('a') : {};
    const x = A[k] && typeof A[k] === 'object' ? A[k] : {}, mn = Number(x.m) || 0;
    if (mn >= EM.ADDR_MSG_DAY) return 'addr';
    tx.update(ref, { gn: gn + 1 });
    if (same) tx.set(U, { a: { [k]: { m: mn + 1 } } }, { merge: true }); else tx.set(U, { d: day, a: { [k]: { m: 1 } } });
    return '';
  });
  if (r === 'thr' || r === 'addr') await todo(db, ref, r, now);
  return r;
}
// הדפסה ישירה: עד EM.PR_ADDR_DAY תמונות ביום לכתובת (מפתח EM.prKey – בלי +תג / נקודות ב-Gmail), ועד cfg.pday דפים ביום לכל העסק (b.p; ריק – ללא הגבלה, ברירת המחדל).
// true – מותר (והמונים עלו)
async function prTake(db, from, n, now, cfg) {
  const day = C.dayKey(now), U = useRef(db), k = EM.prKey(from || ''), cap = cfg && Number.isInteger(cfg.pday) ? cfg.pday : null;
  return db.runTransaction(async (tx) => {
    const u = await tx.get(U), same = u.exists && u.get('d') === day, A = same && u.get('a') && typeof u.get('a') === 'object' ? u.get('a') : {};
    const p = Number(A[k] && A[k].p) || 0, bp = same ? Number((u.get('b') || {}).p) || 0 : 0;
    if (p + n > EM.PR_ADDR_DAY || (cap !== null && bp + n > cap)) return false;
    if (same) tx.set(U, { a: { [k]: { p: p + n } }, b: { p: bp + n } }, { merge: true }); else tx.set(U, { d: day, a: { [k]: { p: n } }, b: { p: n } });
    return true;
  });
}
// "לטיפול": td + רישום + התראה למנהלים (הערה של המזכירה)
// תיקון בודק: התראה אחת לכל פריט וסיבה (מפתח בלי זמן), ובלי התראה כשהפריט כבר "לטיפול" מאותה סיבה
// 11.12.2026 (בעל העסק): כשגיטי (פעילה) מעבירה ל"לטיפול" כי לא הצליחה לבצע – הלקוחה מקבלת הודעה, פעם אחת לפריט (tdm).
//   לא כשביקשה נציג (כבר קיבלה הודעה), לא אחרי "העברנו לנציג" מזרימת התיקונים, ולא בסיבות שהן לא בקשה שנכשלה (PDF – "קיבלנו" כבר נשלח, תקרות, תקלות הדפסה)
//   11.12.2026: q – בלוק התשובות (thrSend go.q) נכנס בראש ההודעה; extra.nomail – בלי ההודעה (גיטי כבר ענתה באותו מייל, למשל שורת qMiss)
const TD_MAIL = ['req', 'ask', 'no', 'q', 'render', 'thrf', 'tk'];
async function tdMail(db, ref, now, q) {
  const cfg = await gCfg(db);
  if (!cfg.on) return '';
  const m = await claim(db, ref, 'tdm', (a, d) => !a && d.hu !== true && !d.hk && !(d.pv && d.pv.hm), { st: 'sending', at: now });
  if (!m) return '';
  const r = await thrSend(db, m, EM.tdText(cfg), null, true, now, ref, { cfg, q });
  await ref.update({ tdm: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  await db.collection('sec_log').doc().set(elog(r.sent ? 'edbmTdm' : 'edbmTdmNo', { tgt: ref.id, note: r.sent ? '' : r.no }));
  return r.sent ? 'tdm' : '';
}
async function todo(db, ref, why, now, extra) {
  const ex = extra && typeof extra === 'object' ? extra : {};
  const d = (await ref.get()).data() || {}, again = !!d.td && d.td.why === why;
  await ref.update({ td: Object.assign({ why, at: now }, ex.txt ? { txt: String(ex.txt).slice(0, 300) } : {}) });
  await db.collection('sec_log').doc().set(elog('edbmTodo', { tgt: ref.id, note: why }));
  if (TD_MAIL.includes(why) && !ex.nomail) await tdMail(db, ref, now, ex.q).catch((e) => logger.warn('edb-mail: todo mail failed', { reason: (e && e.code) || 'error' }));
  if (again) return 'todo-' + why;
  await WA().notifyMgrs(db, 'edbm|' + ref.id + '|td|' + why, 'דף אכיל מהמייל – לטיפול',
    (EM.TD_WHY[why] || why) + ' (מאת ' + String(d.from || 'לא ידוע').slice(0, 100) + (ex.txt ? ': "' + String(ex.txt).slice(0, 200) + '"' : '') + '). פתחו את "דף אכיל מהמייל" ← "לטיפול".', now).catch(() => 0);
  return 'todo-' + why;
}
// מענה מיידי – פעם אחת לפריט (נעילה בשדה ack)
async function ackSend(db, mref, cfg, wp, now, q) {
  const m = await claim(db, mref, 'ack', (a, d) => !a && d.st === 'new', { st: 'sending', at: now });
  if (!m) return 'ack-taken';
  const r = await thrSend(db, m, EM.ackText(cfg, wp, EM.pagesOf(m.files)), null, true, now, mref, { cfg, q });
  await mref.update({ ack: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  await db.collection('sec_log').doc().set(elog(r.sent ? 'edbmAck' : 'edbmAckNo', { tgt: mref.id, note: r.sent ? '' : r.no }));
  return r.sent ? 'ack' : 'ack-' + r.no;
}
// שאלה ללקוחה (k: 'miss' – פרטים חסרים, 'print' – "להדפיס?"). פעם אחת לפריט (נעילה בשדה ask)
async function askGo(db, mref, cfg, now, k, text0, q) {
  const m = await claim(db, mref, 'ask', (a, d) => !a && d.st === 'new', { st: 'sending', at: now, k });
  if (!m) return 'ask-taken';
  const text = text0 || EM.askMissText(m.plan, cfg, 1);
  const r = await thrSend(db, m, text, null, true, now, mref, { cfg, q });
  if (!r.sent) { await mref.update({ ask: { st: 'err', why: r.no, at: now, k } }); await db.collection('sec_log').doc().set(elog('edbmAskNo', { tgt: mref.id, note: r.no })); return 'ask-' + r.no; }
  await mref.update({ ask: { st: 'sent', text, at: now, sentAt: now, by: 'auto', k, r: 1 } });
  await db.collection('sec_log').doc().set(elog('edbmAsk', { tgt: mref.id, note: k }));
  return k === 'print' ? 'ask-print' : 'ask';
}
// דף A4 מלא לכל תמונה (EM.fullFit: כל התמונה בתוך הדף, בלי חיתוך; לרוחב – מסובבת) → דפים באלבום (edba "ok")
async function fullTile(buf, F, dpi) {
  const b = pxD(EM.PG.bl, dpi);
  let p = sharp()(buf, LIM).autoOrient();
  if (F.rot) p = p.rotate(90);
  const img = await p.resize(pxD(F.w, dpi), pxD(F.h, dpi), { fit: 'fill' }).flatten({ background: '#ffffff' }).png({ compressionLevel: 1 }).toBuffer();
  return sharp()(img).extend({ top: b, bottom: b, left: b, right: b, background: '#ffffff' }).png({ compressionLevel: 1 }).toBuffer();
}
async function directAlb(db, bucket, bufs, nm, by, now) {
  const alb = [];
  try {
    for (const buf of bufs) {
      const dm = buf ? await odims(buf) : null, F = dm && EM.fullFit(dm.w, dm.h);
      if (!F) throw new Error('img');
      let r = null;
      for (const dpi of DPIS) { r = await pageG({ slots: [{ x: F.x, y: F.y, w: F.w, h: F.h, sh: 'r', d: 0 }] }, dpi, {}, () => fullTile(buf, F, dpi), false); if (r.png.length <= PNG_MAX) break; }
      if (r.png.length > PNG_MAX) throw new Error('page-big');
      const id = rid();
      await bucket.file(albPath(id, 'page.png')).save(r.png, { contentType: 'image/png', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
      await bucket.file(albPath(id, 'thumb.jpg')).save(r.th, { contentType: 'image/jpeg', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
      await db.doc('edba/' + id).create({ nm: nm.slice(0, 60), k: 'full', by, at: now, w: r.w, h: r.h, st: 'ok' });
      alb.push(id);
    }
  } catch (e) { await albDel(db, bucket, alb); throw e; }
  return alb;
}
// הדפסה ישירה (D3) – by 'auto' (גיטי) או uid (נציג מהחלון – בלי מגבלת הכתובת ובלי "עצור הכל", שנוגע רק לשליחה).
// תנאים: רק תמונות עם מידות (PDF – לטיפול), עד EM.PR_IMG_MAX, תחנת הדפסה, עד EM.PR_ADDR_DAY ביום לכתובת. עבודת edbq אחת לכל דף – בטרנזקציה, פעם אחת
const PR_MSG = { direct: 'הדפסה ישירה מהמייל (גיטי)', rep: 'הודפס על ידי הצוות מחלון "לטיפול"' };
async function directGo(db, mref, bufs0, o, now, by, cfg0) {
  const d = (await mref.get()).data() || {}, files = Array.isArray(d.files) ? d.files : [], rep = by !== 'auto';
  const no = (why) => (rep ? why : todo(db, mref, why, now));
  // 14.12.2026 (בעל העסק): גם PDF – כל עמוד דף (lib/edb-pdf). התקרה: EM.PR_IMG_MAX דפים בסך הכול (PDF – לפי f.pg; לא ידוע – 1 עד שיפוענח)
  const pgs = files.reduce((a, f) => a + (f && f.type === 'application/pdf' ? Math.max(1, Number(f.pg) || 0) : 1), 0);
  if (!files.length || pgs > EM.PR_IMG_MAX || !files.every((f) => f && (f.type === 'application/pdf' || (f.w > 0 && f.h > 0)))) return no('pdf');
  if (!rep && d.hu === true) return 'hu';
  if (!(await db.doc('edbs/main').get()).exists) return no('nostation');
  if (!rep && WA().waCfgOf(await db.doc('sec_cfg/wa').get()).stop.on) return no('stop');
  const ok = (pv, dd) => dd.st === 'new' && (rep ? !pv || !['printed', 'done', 'sending', 'fix', 'stale'].includes(pv.st) : !pv);
  if (!(ok(d.pv, d))) return 'busy';
  const m = await claim(db, mref, 'pv', ok, (pv) => Object.assign({}, pv || {}, { st: 'sending', at: now }));
  if (!m) return 'busy';
  const prev = m.pv && typeof m.pv === 'object' ? m.pv : {}, bucket = bucketOf(o && o.bucket);
  // תיקון בודק: המכסה יורדת רק אחרי "עצור הכל" והנעילה. מעבר לתקרה (כתובת / עסק) – הנעילה משתחררת והפריט "לטיפול" (lim)
  let bufs = bufs0;
  if (files.some((f) => f.type === 'application/pdf')) { // PDF – ההורדה והפענוח לפני המכסה; נכשל / יותר מהתקרה – הנעילה משתחררת והפריט "לטיפול" (pdf)
    const bucket0 = bucketOf(o && o.bucket), L = [];
    try {
      for (const f of files) {
        if (f.type !== 'application/pdf') { L.push((bufs0 && bufs0[files.indexOf(f)]) || (await fileBufs(bucket0, [f]))[0]); continue; }
        const im = PATH_RE.test(String(f.path || '')) ? await PDF.pdfImgs((await bucket0.file(f.path).download())[0], EM.PR_IMG_MAX) : null;
        if (!im) throw new Error('pdf');
        L.push(...im);
      }
    } catch (e) { L.length = 0; }
    if (!L.length || L.length > EM.PR_IMG_MAX || L.some((b) => !b)) { await mref.update({ pv: m.pv ? prev : FieldValue.delete() }); return no('pdf'); }
    bufs = L;
  }
  if (!rep && !(await prTake(db, d.from, bufs ? bufs.length : files.length, now, cfg0 || await gCfg(db)))) { await mref.update({ pv: m.pv ? prev : FieldValue.delete() }); return no('lim'); }
  let alb = null;
  try { alb = await directAlb(db, bucket, bufs || await fileBufs(bucket, files), ('הדפסה ישירה – ' + (m.subj || m.from || 'דף אכיל')), rep ? by : 'auto', now); } catch (e) { logger.warn('edb-mail: direct pages failed', { reason: why(e) }); }
  if (!alb || !alb.length) { await mref.update({ pv: Object.assign({}, prev, { st: 'err', why: 'render', at: now }) }); return no('render'); }
  const ids = alb.map(() => rid()), src = rep ? 'rep' : 'direct';
  const done = await db.runTransaction(async (tx) => {
    const s = await tx.get(mref), p = s.exists ? s.get('pv') || {} : {};
    if (!s.exists || s.get('st') !== 'new' || p.st !== 'sending' || p.at !== now) return false;
    alb.forEach((a, i) => tx.create(db.doc('edbq/' + ids[i]), { by: rep ? by : 'auto', at: now, st: 'new', n: 1, alb: a, msg: PR_MSG[src] }));
    tx.update(mref, { pv: Object.assign(keepPv(prev), { st: 'printed', src, n: Number(prev.n) || 0, alb, old: pvAlbs(prev).filter((a) => !alb.includes(a)), jobs: ids, by: rep ? by : 'auto', at: now }), td: FieldValue.delete() });
    return true;
  });
  if (!done) { await albDel(db, bucket, alb); return 'lost'; }
  await db.collection('sec_log').doc().set(rep ? Object.assign(C.logData(by, 'emp', 'edbmPrintRep', { tgt: mref.id, note: String(ids.length) }), { ch: 'mail' }) : elog('edbmDirect', { tgt: mref.id, note: String(ids.length) }));
  return 'direct';
}
// ---------- 11.12.2026 (החלטת בעל העסק): "גיטי קודם עונה על השאלות שנשאלה, ואחר כך מטפלת במה שביקשו" ----------
// Q – בלוק התשובות: { pre (השורות), used (כבר נכנס להודעה), td (סיבות "לטיפול"), price, miss }. thrSend (go.q) מכניס אותו בראש ההודעה הראשונה
//   שנשלחת בטיפול בהודעה הזו (אחרי הפתיח); לא נשלחה שום הודעה – qaSend שולח אותו לבד. כך כל מייל נכנס מקבל הודעה אחת, והתשובות לא הולכות לאיבוד.
//   מחיר – priceBody (רק כשמותר; אחרת "לטיפול" price כמו קודם); מועד – הנוסח 'time'; שאלה אחרת – EDB-QA מתוך המידע על העסק (EM.qaInfo).
//   first – המייל הראשון (בלי מידע – שאלה ברורה בקוד = qMiss); בשרשור בלי מידע – הזרימה הקיימת (ידע / "לטיפול")
const qNew = () => ({ pre: '', used: false, td: [], price: false, miss: false, a: false });
async function qaAi(db, mref, info, txt, o, now) {
  if (!(await xCap(db, now))) return null;
  let r = null;
  try { r = await ((o && o.ai) || AI.multi)({ system: EM.QA_SYS, parts: [{ text: EM.qaUser(info, txt) }], json: true, timeoutMs: 30000 }); } catch (e) { logger.warn('edb-mail: qa ai failed', { reason: why(e) }); return null; }
  await xAdd(db, now, AI.costMc('fast', (r && r.usage) || {})).catch(() => {});
  const p = EM.parseQa(r && r.text, info);
  await db.collection('sec_log').doc().set(elog('edbmQa0', { tgt: mref.id, note: p ? (p.q ? 'q' : 'n') + (p.a ? ':a' : '') + (p.miss ? ':m' : '') : 'bad' })).catch(() => {});
  return p;
}
async function qaFill(db, mref, d, txt, cfg, o, now, Q, first) {
  if (!txt || !cfg || !cfg.on) return Q;
  const L = [];
  if (EM.priceQ(txt)) { if (EM.priceCan(cfg)) { L.push(EM.priceBody(cfg, EM.pagesOf(d.files))); Q.price = true; } else Q.td.push('price'); }
  if (EM.timeQ(txt)) { L.push(EM.tplText(cfg, 'time', {})); Q.time = true; }
  const info = EM.qaInfo(cfg);
  if (info && EM.otherQ(txt, false)) {
    const r = await qaAi(db, mref, info, txt, o, now);
    if (!r) Q.miss = true; // המודל נכשל – כמו שאלה בלי תשובה
    else if (r.q) { if (r.a) { L.push(r.a); Q.a = true; } if (r.miss) Q.miss = true; }
  } else if (!info && first && EM.otherQ(txt, true)) Q.miss = true;
  Q.pre = L.join('\n');
  return Q;
}
// שורת qMiss + "לטיפול" q בלי ההודעה "לא הצלחתי…" (הלקוחה מקבלת את שורת qMiss באותו מייל)
function qMissAdd(Q, cfg) { if (!Q.miss || Q.td.includes('q')) return; Q.pre = (Q.pre ? Q.pre + '\n' : '') + EM.tplText(cfg, 'qMiss', {}); Q.td.push('q'); }
async function qaSend(db, mref, cfg, Q, now) {
  if (!Q || !Q.pre || Q.used) return '';
  const m = (await mref.get()).data() || {};
  const s = await thrSend(db, m, EM.wrapT(Q.pre, EM.sigOf(cfg)), null, true, now, mref, { cfg });
  Q.used = true; // ניסיון אחד בלבד (גם כשנכשל – למשל תקרת השרשור, שכבר רשמה "לטיפול")
  await db.collection('sec_log').doc().set(elog(s.sent ? 'edbmQa' : 'edbmQaNo', { tgt: mref.id, note: s.sent ? '' : s.no }));
  return s.sent ? 'qa' : 'qa-' + s.no;
}
// הזרימה של גיטי במייל חדש (במקום השליחה האוטומטית של שלבים ב–ג', כשהמתג דלוק): רק לשולח מאומת שאינו בוט / דיוור.
// 11.12.2026: קודם התשובות לשאלות (Q – בראש ההודעה), ואחר כך: הדפסה ישירה | "להדפיס?" | טיוטה לאישור | שאלה על פרטים חסרים | "לטיפול"
async function gitiIn(db, mref, doc, x, bufs, t, cfg, o, now) {
  if (!(x.auth === true && doc.from && x.st !== 'sus' && !BOT_HW.includes(x.hw) && !EM.botAddr(doc.from))) return '';
  const ct = FX.custText(t.txt, cfg, t.subj), Q = await qaFill(db, mref, doc, t.subj + '\n' + ct, cfg, o, now, qNew(), true);
  qMissAdd(Q, cfg);
  // 9.12.2026 (החלטת בעל העסק): מייל אחד בלבד. כשנשלחת מיד הודעה נוספת ("להדפיס?", פרטים חסרים, תצוגה לאישור) – בלי "קיבלנו" נפרד,
  //   ו-ack מסומן כנשלח (m – באיזו הודעה). אחרת (הדפסה ישירה / טיוטה שממתינה לעובד / "לטיפול") – "קיבלנו" כמו קודם. התשובות – בראש אותה הודעה
  const out = [], oq = Object.assign({}, o, { q: Q });
  const isW = doc.box === 'wa', ack = async () => { if (isW) return merged('wa'); out.push(await ackSend(db, mref, cfg, false, now, Q)); };
  const merged = async (k) => { await claim(db, mref, 'ack', (a) => !a, { st: 'sent', at: now, m: k }).catch(() => null); };
  const tds = async () => { for (const w of Q.td) out.push(await todo(db, mref, w, now, { txt: t.txt, nomail: true })); };
  const st = doc.plan.st, pl0 = st === 'none' ? EM.plainOf(t.subj, t.txt, t.names, x.name) : '';
  const pl = isW ? '' : pl0; // ווצאפ: תמיד טיוטה לאישור, בלי הדפסה ישירה
  if (pl === 'print') { await ack(); await tds(); out.push(await directGo(db, mref, bufs, o, now, 'auto', cfg)); if (Q.pre && !Q.used) out.push(await qaSend(db, mref, cfg, Q, now)); return out.join(','); }
  let a = '', fp = null;
  if (pl === 'empty' && doc.files.every((f) => f.type === 'application/pdf' || (f.w > 0 && f.h > 0))) { a = await askGo(db, mref, cfg, now, 'print', EM.printAskText(cfg, '', doc.files.reduce((n, f) => n + (f.type === 'application/pdf' ? Math.max(1, Number(f.pg) || 0) : 1), 0)), Q); if (a === 'ask-print') await merged('ask'); }
  else if (pl === 'empty') a = 'pdf';
  else if (st === 'ok') { a = await autoPv(db, mref, bufs, oq); if (a === 'pv') await merged('pv'); }
  else if (st === 'none' && (fp = EM.fullPlan(doc.files))) { // 11.12.2026 (בעל העסק): בלי צורה / מידה – A4 מלא, כמות 1; בקשה אחרת במייל – גיטי מנסה לבצע, והתצוגה לאישור
    await mref.update({ plan0: doc.plan, plan: Object.assign({}, fp, { at: now }) });
    a = await autoPv(db, mref, bufs, Object.assign({}, oq, { fix: (t.subj ? 'נושא המייל: ' + t.subj + '\n' : '') + ct })); // 11.12.2026: גם הנושא ("…, להוריד את השורה למטה")
    if (a === 'pv') await merged('pv');
    if (a === 'tk-ask') await merged('tk'); // 11.12.2026: מייל השאלות (כל השאלות יחד) הוא המייל היחיד
  } else if (st === 'none') a = 'pdf';
  else { a = await askGo(db, mref, cfg, now, 'miss', EM.askMissText(doc.plan, cfg, 1, ''), Q); if (a === 'ask') await merged('ask'); }
  if (!['ask-print', 'pv', 'ask', 'req', 'tk-ask'].includes(a)) await ack(); // req – ההודעה "לא הצלחתי… העברתי לנציג" (todo, עם התשובות בראשה) היא המייל היחיד
  await tds();
  if (a === 'pdf') out.push(await todo(db, mref, 'pdf', now));
  else if (a === 'req') out.push(await todo(db, mref, 'req', now, { txt: t.txt, q: Q }));
  else { out.push(a); if (a === 'manual') out.push(await todo(db, mref, 'pdf', now)); }
  if (Q.pre && !Q.used) out.push(await qaSend(db, mref, cfg, Q, now)); // שום הודעה לא יצאה (למשל ack-taken) – התשובות לבד
  return out.join(',');
}
// תשובה לשאלה על פרטים (גיטי פעילה): ברור → טיוטה לאישור (autoPv); עדיין חסר → שאלה נוספת, עד EM.ASK_ROUNDS; ואז "לטיפול"
async function askMore(db, mref, d, txt, np, cfg, o, now) {
  const r = Number(d.ask.r) || 1, k = d.ask.k || 'miss';
  const fp = np && !np.items.length ? EM.fullPlan(d.files) : null;
  if (fp) { // 11.12.2026 (בעל העסק): בלי צורה / מידה – A4 מלא, כמות 1 (ובקשה אחרת בתשובה – גיטי מנסה לבצע)
    await mref.update({ plan0: d.plan, plan: Object.assign({}, fp, { at: now }), 'ask.st': 'ans', 'ask.ans': txt, 'ask.ansAt': now });
    await db.collection('sec_log').doc().set(elog('edbmAskAns', { tgt: mref.id, note: 'full' }));
    const a = await autoPv(db, mref, await fileBufs(bucketOf(o.bucket), d.files), Object.assign({}, o, { fix: txt }));
    if (a === 'manual') await todo(db, mref, 'pdf', now);
    if (a === 'req') return todo(db, mref, 'req', now, { txt, q: o.q });
    return 'ask-' + a; // 11.12.2026: גם 'ask-tk-ask' – שאלות הבהרה על הבקשות (tk)
  }
  if (np && np.items.length) await mref.update({ plan0: d.plan, plan: Object.assign({}, np, { at: now }) });
  if (np && np.st === 'ok') {
    await mref.update({ 'ask.st': 'ans', 'ask.ans': txt, 'ask.ansAt': now });
    await db.collection('sec_log').doc().set(elog('edbmAskAns', { tgt: mref.id, note: 'ok' }));
    const a = await autoPv(db, mref, await fileBufs(bucketOf(o.bucket), d.files), o);
    if (a === 'manual') await todo(db, mref, 'pdf', now);
    return 'ask-' + a;
  }
  if (r < EM.ASK_ROUNDS) {
    const plan = np && np.items.length ? np : d.plan, text = EM.askMissText(plan, cfg, r + 1);
    if (!(await claim(db, mref, 'ask', (a) => !!a && a.st === 'sent' && (Number(a.r) || 1) === r, (a) => Object.assign({}, a, { st: 'sending' })))) return 'ask-busy';
    const s = await thrSend(db, d, text, null, true, now, mref, { cfg, q: o.q });
    await mref.update({ ask: s.sent ? { st: 'sent', text, at: now, sentAt: now, by: 'auto', k, r: r + 1, ans: txt, ansAt: now } : { st: 'err', why: s.no, at: now, k, r, ans: txt, ansAt: now } });
    await db.collection('sec_log').doc().set(elog(s.sent ? 'edbmAsk' : 'edbmAskNo', { tgt: mref.id, note: s.sent ? k + ':' + (r + 1) : s.no }));
    return s.sent ? 'ask-again' : 'ask-' + s.no;
  }
  await mref.update({ 'ask.st': 'ans', 'ask.ans': txt, 'ask.ansAt': now, 'ask.why': 'unclear' });
  return todo(db, mref, 'ask', now, { txt, q: o.q });
}
// "אני רוצה נציג אנושי" (D8): hu – מאותו רגע שום שליחה או הדפסה אוטומטית בפריט; "לטיפול" + התראה אחת למנהלים.
// בעל העסק: פעם אחת בלבד (נעילה hk, נתפסת לפני השליחה) – "העברנו לנציג" ללקוחה; אחריה שום מייל אוטומטי. לא אם כבר נשלח "העברנו לנציג" מזרימת התיקונים (pv.hm)
async function humReq(db, mref, t, now, cfg) {
  let snd = null;
  const first = await db.runTransaction(async (tx) => {
    const s = await tx.get(mref);
    if (!s.exists) return null;
    const hk = !s.get('hk') && !(s.get('pv') && s.get('pv').hm) && !!cfg && cfg.on;
    snd = hk ? s.data() : null;
    tx.update(mref, Object.assign({ hu: true, td: { why: 'human', at: now, txt: String(t.txt || '').slice(0, 300) } }, hk ? { hk: { st: 'sending', at: now } } : {}));
    return s.get('hu') !== true;
  });
  await db.collection('sec_log').doc().set(elog('edbmHu', { tgt: mref.id }));
  if (snd) {
    const r = await thrSend(db, snd, EM.humAckText(cfg), null, true, now, mref, { hu: true, cfg });
    await mref.update({ hk: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  }
  if (first) {
    const d = (await mref.get()).data() || {};
    await WA().notifyMgrs(db, 'edbm|' + mref.id + '|hu', 'דף אכיל מהמייל – הלקוחה ביקשה נציג', 'הלקוחה ' + String(d.from || '').slice(0, 100) + ' ביקשה נציג אנושי: "' + String(t.txt || '').slice(0, 200) + '". גיטי הפסיקה לענות לה. פתחו את "דף אכיל מהמייל" ← "לטיפול".', now).catch(() => 0);
  }
  return 'hum';
}
// תשובה בשרשור כשגיטי פעילה. 'none' – ממשיכים בזרימה הקיימת (שאלה על מידה / טיוטה לאישור)
async function gitiReply(db, mref, d, x, t, same, cfg, o, now) {
  const ok = same && !t.bot, own = FX.custText(t.full, cfg, x.subj); // תיקון בודק: רק מה שהלקוחה כתבה (בלי ציטוט Outlook ובלי הנוסחים שלנו)
  if (ok && FX.wantsHuman(own, EM.sigOf(cfg))) return humReq(db, mref, t, now, cfg);
  if (d.hu === true) { // ביקשה נציג – גיטי לא עונה ולא מדפיסה; רק רישום והתראה
    await mref.update({ 'td.ans': t.txt || '', 'td.ansAt': now });
    await note(db, mref.id, 'hu' + now, 'הלקוחה שביקשה נציג כתבה שוב: "' + String(t.txt || '').slice(0, 200) + '". פתחו את "דף אכיל מהמייל" ← "לטיפול".', now);
    return 'hu';
  }
  // 11.12.2026 (בעל העסק): קודם התשובות לשאלות (o.q – נכנס בראש ההודעה הבאה; replyIn שולח לבד אם לא יצאה הודעה), ואחר כך הזרימה הקיימת
  let tkOn = !!d.tk && TK_WAIT.includes(d.tk.st); // 11.12.2026: ממתינים לתשובה על שאלות ההבהרה
  if (tkOn && d.tk.st === 'ask' && d.pv && PV_WAIT.includes(d.pv.st) && refOk(x, d.pv)) { // תיקון בודק: תשובה למייל התצוגה עצמו – זרימת האישור / התיקון הרגילה; הסבב נסגר
    await mref.update({ 'tk.st': 'end', 'tk.end': 'pvref', 'tk.at': now }); tkOn = false;
  }
  const Q = o.q || qNew(), fin = !((d.ask && d.ask.st === 'sent' && (d.ask.k === 'print' || d.plan)) || (d.pv && PV_WAIT.includes(d.pv.st)) || tkOn);
  if (ok) await qaFill(db, mref, d, own, cfg, o, now, Q, false);
  if (!fin) qMissAdd(Q, cfg); // בזרימת התיקון / השאלה – התשובה (qMiss) נכנסת לאותה הודעה; בשאלה כללית – קודם הידע (למטה)
  for (const w of Q.td) await todo(db, mref, w, now, { txt: t.txt, nomail: true });
  if (tkOn) return tkAns(db, mref, d, x, t, ok, cfg, o, now);
  if (d.ask && d.ask.st === 'sent' && d.ask.k === 'print') { // "להדפיס?"
    if (!ok) { await mref.update({ 'ask.st': 'ans', 'ask.ans': t.txt, 'ask.ansAt': now, 'ask.why': 'from' }); return todo(db, mref, 'from', now, { txt: t.txt }); }
    // בעל העסק: אישור + הוראות ("כן, בעיגול 20") – פענוח ההוראות, שאלה על מה שחסר (עד EM.ASK_ROUNDS) וטיוטה לאישור; לא מדפיסים ישר
    if (!t.long && EM.yesMore(own, x.name || '')) {
      let np = null;
      try { np = await askAi(db, d, own, o, EM.ASK2_SYS); } catch (e) { logger.warn('edb-mail: print-ask answer failed', { reason: why(e) }); }
      return askMore(db, mref, d, t.txt, np, cfg, o, now);
    }
    await mref.update({ 'ask.st': 'ans', 'ask.ans': t.txt, 'ask.ansAt': now });
    if (!t.long && EM.yesPrint(own, x.name || '')) return 'ask-' + await directGo(db, mref, null, o, now, 'auto', cfg);
    return todo(db, mref, 'no', now, { txt: t.txt, q: Q });
  }
  if (!fin) return 'none';
  if (!ok) return 'none';
  if (EM.okReply(own, x.name || '') === 'ok') { await mref.update({ 'rp.cust': t.txt, 'rp.custAt': now }); return 'thanks'; } // תודה / אישור בלבד – בלי "לטיפול"
  if (Q.pre && !Q.miss) { // 11.12.2026: נענו כל השאלות (מחיר / מועד / מהמידע) – הודעה אחת עם התשובות
    const s = await qaSend(db, mref, cfg, Q, now);
    if (Q.price) await db.collection('sec_log').doc().set(elog('edbmPrice', { tgt: mref.id, note: s === 'qa' ? '' : s.slice(3) }));
    return s === 'qa' ? (Q.price && !Q.a && !Q.time ? 'price' : 'qa') : Q.price ? todo(db, mref, 'price', now, { txt: t.txt }) : s;
  }
  if (Q.td.includes('price') && !Q.pre && !Q.miss) return 'todo-price'; // שאלה על מחיר כשהמענה כבוי – "לטיפול" (כבר נרשם), בלי הודעה
  if (!t.long) { // שלב ד' חלק ב': מענה מתוך הידע – רק כשבטוחים; אחרת "לטיפול"
    let k = '';
    try { k = await knAns(db, mref, d, own, cfg, o, now); } catch (e) { logger.warn('edb-mail: kn answer failed', { reason: why(e) }); }
    if (k) return k;
  }
  if (Q.miss) { qMissAdd(Q, cfg); await todo(db, mref, 'q', now, { txt: t.txt, nomail: true }); const s = await qaSend(db, mref, cfg, Q, now); return s === 'qa' ? 'todo-q' : s; } // 11.12.2026: אין תשובה במידע – qMiss
  return todo(db, mref, 'q', now, { txt: t.txt, q: Q }); // שאלה כללית / כל דבר אחר – "לטיפול"
}
// שלב ד' חלק ב' (D10): מענה מתוך הידע. '' – לא עונים (הקורא מעביר ל"לטיפול"); 'kn' – נשלחה התשובה השמורה.
// שלושה מתגים: edbc/_cfg.on (cfg.on), sec_cfg/main.kn (מנהל-על), sec_gk/main.off כבוי (מתג החירום). הצופה cust רואה רק aud:'cust' (KN.visibleTo).
// התאמה חזקה (EK.cands) → אישור המודל המהיר מרשימה סגורה (EK.pickId) תחת מונה העלות edbx ותקרתו (xCap / xAdd) → התשובה השמורה מילה במילה (EK.ansText)
async function knAns(db, mref, d, own, cfg, o, now) {
  if (!cfg || !cfg.on) return '';
  const [cs, gs] = await Promise.all([db.doc('sec_cfg/main').get(), KN().refOf(getFirestore(), 'gk').get()]);
  if (!KL().knOf(cs.exists ? cs.data() : null).on || (gs.exists && gs.get('off') === true)) return '';
  const ks = await KN().refOf(db, 'kn').get();
  const C = EK.cands(KN().itemsOf(ks.exists ? ks.data() : null, 'kn'), own);
  if (!C.length) return '';
  if (!(await xCap(db, now))) { await db.collection('sec_log').doc().set(elog('edbmKnNo', { tgt: mref.id, note: 'cap' })); return ''; }
  let r = null;
  try { r = await ((o && o.ai) || AI.multi)({ system: EK.SYS, parts: [{ text: EM.hxText(hxP(d)) + EK.user(own, C) }], json: true, timeoutMs: 30000 }); } catch (e) { logger.warn('edb-mail: kn ai failed', { reason: why(e) }); return ''; }
  await xAdd(db, now, AI.costMc('fast', (r && r.usage) || {})).catch(() => {});
  const c = EK.pickId(r && r.text, C);
  if (!c) { await db.collection('sec_log').doc().set(elog('edbmKnNo', { tgt: mref.id, note: 'ai' })); return ''; }
  if (!c.ok) { // "מבקש אישור": לא שולחים לבד – "לטיפול" עם התשובה השמורה כהצעה (td.kn), והנציג שולח בלחיצה (op knsend)
    const Q = o && o.q, qm = !!(Q && Q.miss); // 11.12.2026 (תיקון בודק): אין תשובה במידע – שורת qMiss ללקוחה, בלי המייל "לא הצלחתי"
    if (qm) qMissAdd(Q, cfg);
    const r2 = await todo(db, mref, 'q', now, qm ? { txt: own, nomail: true } : { txt: own, q: Q });
    await mref.update({ 'td.kn': { id: c.id, a: c.a.slice(0, 300) } });
    await db.collection('sec_log').doc().set(elog('edbmKnAsk', { tgt: mref.id, note: c.id }));
    if (qm) await qaSend(db, mref, cfg, Q, now);
    return r2;
  }
  const s = await thrSend(db, d, EK.ansText(c.a, cfg), null, true, now, mref, { cfg, q: o && o.q });
  await db.collection('sec_log').doc().set(elog(s.sent ? 'edbmKn' : 'edbmKnNo', { tgt: mref.id, note: s.sent ? c.id : s.no }));
  if (!s.sent) return '';
  await mref.update({ kq: { id: c.id, at: now, txt: String(own).slice(0, 300) } }); // "לטיפול" קודם (אם יש) נשאר – הוא על שאלה אחרת
  await require('./lib/sec-agent-kn-use').touchAll(db, { kn: [c.id], gk: [] }, now).catch(() => {});
  return 'kn';
}
// "הודפס בהצלחה" (D5) – כשכל העבודות done (התחנה). פעם אחת (נעילה okm). לא אחרי בקשת נציג, אלא אם נציג הדפיס מהחלון (pv.src 'rep')
async function okSend(db, mref, now, cfg0) {
  const cfg = cfg0 || await gCfg(db);
  if (!cfg.on) return 'off';
  // 11.12.2026: הזמנה שחיכתה לאיסוף (wt) – הלקוחה בחנות כשהיא מודפסת, בלי "הודפס בהצלחה"
  const m = await claim(db, mref, 'okm', (v, d) => !v && !d.wt && !!d.pv && ['printed', 'done'].includes(d.pv.st) && (d.hu !== true || d.pv.src === 'rep'), { st: 'sending', at: now });
  if (!m) return 'taken';
  const r = await thrSend(db, m, EM.okText(cfg, now), null, true, now, mref, { hu: true, cfg });
  await mref.update({ okm: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  await db.collection('sec_log').doc().set(elog(r.sent ? 'edbmOk' : 'edbmOkNo', { tgt: mref.id, note: r.sent ? '' : r.no }));
  return r.sent ? 'ok' : 'ok-' + r.no;
}
// 12.12.2026 (בעל העסק): אחרי שהלקוחה אישרה – "ההזמנה נשלחה להדפסה, נעדכן כשמוכנה". פעם אחת לפריט (נעילה psm), רק כשגיטי פעילה ובלי נציג אנושי
async function prSent(db, mref, now) {
  const cfg = await gCfg(db);
  if (!cfg.on) return 'off';
  const m = await claim(db, mref, 'psm', (v, d) => !v && d.hu !== true && !!d.pv && d.pv.st === 'printed', { st: 'sending', at: now });
  if (!m) return 'taken';
  const r = await thrSend(db, m, EM.wrapT(EM.tplText(cfg, 'prSent', {}), EM.sigOf(cfg)), null, true, now, mref, { cfg });
  await mref.update({ psm: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  return r.sent ? 'ps' : 'ps-' + r.no;
}
// ההדפסה נכשלה (err / העבודה נמחקה): "יש עיכוב" (פעם אחת, נעילה erm; לא אחרי בקשת נציג) + "לטיפול"
// 12.12.2026 (בעל העסק): k 'cx' – נציג ביטל את ההדפסה: "ההדפסה בוטלה על ידי נציג…" במקום "יש עיכוב"
async function errSend(db, mref, now, cfg0, k) {
  const cfg = cfg0 || await gCfg(db);
  if (!cfg.on) return 'off';
  const m = await claim(db, mref, 'erm', (v) => !v, { st: 'sending', at: now });
  if (!m) return 'taken';
  const r = m.hu === true ? { no: 'hu' } : await thrSend(db, m, k === 'cx' ? EM.wrapT(EM.tplText(cfg, 'prCx', {}), EM.sigOf(cfg)) : EM.delayText(cfg), null, true, now, mref, { cfg });
  await mref.update({ erm: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  await todo(db, mref, 'perr', now);
  return r.sent ? 'err-sent' : 'err-' + r.no;
}
// 11.12.2026 (בעל העסק): "ממתין לאיסוף". הזמנה מהמייל שנתקלה בחסר נייר – התחנה שומרת אותה (edbq st 'hold', holdAt) ולא מדפיסה עד שהלקוחה מגיעה
//   (app-source/www/edb-station.js). כאן: הודעה אחת ללקוחה בשרשור (waitSend, נעילה wt { st, at, why? } בפריט – שדה חדש, רק השרת כותב),
//   בלי "הודפס בהצלחה" אחרי ההדפסה בחנות (okSend בודק wt; גיבוי – holdAt בעבודות), ופג תוקף אחרי HOLD_MS (clean): העבודה → err, code 'expired',
//   הפריט → perr (why 'pickup') ו"לטיפול" (TD_WHY.pickup) – בלי מייל ללקוחה (לא ב-TD_MAIL, בלי errSend).
const HOLD_MS = 3 * 864e5;
// ההודעה ללקוחה – פעם אחת לפריט (גם כשכמה דפים ממתינים). wt נכתב גם כשגיטי כבויה / נציג אנושי (בלי מייל) – כך האפליקציה מציגה "ממתין לאיסוף"
async function waitSend(db, mref, now, cfg) {
  const m = await claim(db, mref, 'wt', (v, d) => !v && !!d.pv && d.pv.st === 'printed', { st: 'sending', at: now });
  if (!m) return 'wait-taken';
  const r = !cfg.on ? { no: 'off' } : m.hu === true ? { no: 'hu' } : m.hk ? { no: 'hk' } : await thrSend(db, m, EM.waitText(cfg), null, true, now, mref, { cfg });
  await mref.update({ wt: r.sent ? { st: 'sent', at: now } : { st: 'err', why: r.no, at: now } });
  await db.collection('sec_log').doc().set(elog(r.sent ? 'edbmWait' : 'edbmWaitNo', { tgt: mref.id, note: r.sent ? '' : r.no }));
  return r.sent ? 'wait-sent' : 'wait-' + r.no;
}
// פג תוקף ההמתנה לאיסוף: perr (why 'pickup') + "לטיפול", בלי מייל. פעם אחת (המעבר printed → perr)
async function pickExp(db, mref, now) {
  if (!(await claim(db, mref, 'pv', (p) => !!p && p.st === 'printed', (p) => Object.assign({}, p, { st: 'perr', why: 'pickup' })))) return 'state';
  await todo(db, mref, 'pickup', now);
  return 'pickup';
}
// מצב העבודות של פריט שנשלח להדפסה: all done → okSend; err / gone → perr + errSend. משותף לטריגר (edbq) ול-clean
// 11.12.2026: { st, x (פג תוקף ההמתנה לאיסוף), h (חיכתה לאיסוף) }
const jobSt = (js) => js.map((j) => (j.exists ? { st: j.get('st'), x: j.get('st') === 'err' && j.get('code') === 'expired', h: Number(j.get('holdAt')) > 0, cx: j.get('st') === 'err' && j.get('code') === 'canceled' } : { st: 'gone', x: false, h: false, cx: false })); // 12.12.2026: cx – בוטלה ע"י נציג
async function jobsOf(db, pv) {
  const jobs = Array.isArray(pv.jobs) ? pv.jobs.filter((j) => typeof j === 'string' && ALB_RE.test(j)).slice(0, 100) : [];
  const js = jobs.length ? await db.getAll(...jobs.map((j) => db.doc('edbq/' + j))) : [];
  return jobSt(js);
}
// k (מהטריגר): 'hold' – העבודה נשמרה לאיסוף; 'exp' – פג תוקף ההמתנה. שני אלה – גם כשגיטי כבויה (סימון בפריט / "לטיפול", בלי מייל)
async function jobUpd(jid, now, k) {
  if (!ALB_RE.test(String(jid || ''))) return 'bad';
  const db = T.tdb(), cfg = await gCfg(db);
  if (!cfg.on && k !== 'hold' && k !== 'exp') return 'off';
  const q = await db.collection('edbm').where('pv.jobs', 'array-contains', jid).limit(1).get(), d = q.docs[0];
  if (!d) return 'none';
  const pv = d.get('pv') || {};
  if (pv.st !== 'printed') return 'state';
  const J = await jobsOf(db, pv), st = J.map((j) => j.st);
  if (J.some((j) => j.x)) return pickExp(db, d.ref, now);
  if (!cfg.on) return st.includes('hold') ? waitSend(db, d.ref, now, cfg) : 'off';
  if (st.length && st.every((v) => v === 'done')) return J.some((j) => j.h) ? 'held' : okSend(db, d.ref, now, cfg);
  if (st.includes('hold') && !st.some((v) => v === 'err' || v === 'gone')) return waitSend(db, d.ref, now, cfg);
  if (st.some((v) => v === 'err' || v === 'gone')) {
    if (!(await claim(db, d.ref, 'pv', (p) => !!p && p.st === 'printed', (p) => Object.assign({}, p, { st: 'perr', why: 'print' })))) return 'state';
    return errSend(db, d.ref, now, cfg, J.some((j) => j.cx) ? 'cx' : '');
  }
  return 'wait';
}

// ---------- תשובת הלקוחה בשרשור (מ-saveMail) ----------
// edbm שמחכה לתשובה באותו שרשור: נשלחה שאלה (ask sent) או תצוגה (pv sent / stale / chg), והפריט עוד לא טופל. '' – אין
// שלב ג': גם img (ביקשנו תמונה), fix / fixd (תיקון בעבודה / ממתין לעובד), hum / cap (אצל נציג) – התשובה נרשמת בכרטיס (בלי הדפסה)
const PV_WAIT = ['sent', 'stale', 'chg', 'img', 'fix', 'fixd', 'hum', 'cap'];
const TK_WAIT = ['ask', 'work']; // 11.12.2026: tk – שאלות הבהרה ממתינות לתשובה / סבב רץ
async function thrOf(db, thr) {
  if (typeof thr !== 'string' || !thr) return '';
  const q = await db.collection('edbm').where('thr', '==', thr).limit(5).get();
  let d = q.docs.find((v) => v.get('st') === 'new' && (((v.get('ask') || {}).st === 'sent') || PV_WAIT.includes((v.get('pv') || {}).st) || TK_WAIT.includes((v.get('tk') || {}).st)));
  // שלב ד': גיטי פעילה – כל תשובה בשרשור של פריט פתוח (גם אחרי המענה המיידי / אחרי ההדפסה): נציג אנושי, מחיר, שאלה כללית.
  // 9.12.2026 (החלטת בעל העסק): גם כשגיטי כבויה – תשובה בשרשור של פריט פתוח לא נקלטת כדף אכיל חדש ("Re: דף אכיל" בנושא הפך כל קובץ – גם קבלה – לדף אכיל);
  //   replyIn בודק כל קובץ בנפרד (thrFiles), והמלל – כמו קודם
  if (!d) d = q.docs.find((v) => v.get('st') === 'new');
  return d ? d.id : '';
}
async function replyQ(db, id, now) {
  await inRef(db, id).update({ edb: 'rq', edbAt: now, edbN: 0 });
  await enqueue(id, now, 0, 'r');
}
async function askAi(db, d, txt, o, sys) {
  const mt = await C.meter(db, '_edbm', 'fast', true, RATE);
  if (mt.saving) { await C.settle(db, '_edbm', mt, -mt.reserved, false).catch(() => {}); throw Object.assign(new Error('saving'), { code: 'saving' }); }
  let r;
  try { r = await ((o && o.ai) || AI.multi)({ system: sys || EM.ASK_SYS, parts: [{ text: EM.hxText(hxP(d)) + EM.askUser(d.plan, (d.ask || {}).text, txt) }], json: true, timeoutMs: 60000 }); } catch (e) { await C.settle(db, '_edbm', mt, -mt.reserved, false).catch(() => {}); throw e; }
  await C.settle(db, '_edbm', mt, AI.costMc('fast', (r && r.usage) || {}) - mt.reserved, false).catch(() => {});
  return EM.parseAsk(r && r.text, (d.files || []).length);
}
const note = (db, mid, k, body, now) => WA().notifyMgrs(db, 'edbm|' + mid + '|' + k, 'דף אכיל מהמייל – הלקוחה ענתה', body, now).catch(() => 0);
// תשובה לשאלה על המידה (שלב 6): רק מהשולח המקורי המאומת; ההוראות המעודכנות (plan0 – הקודמות). ברורות → התצוגה נשלחת לבד
async function askAns(db, mref, d, txt, same, o) {
  const now = o.now || Date.now();
  if (!same) {
    const miss = (Array.isArray(d.plan.miss) ? d.plan.miss : []).concat(['תשובה ממייל אחר / לא מאומת – לבדוק']).slice(0, 20);
    await mref.update({ plan0: d.plan, plan: Object.assign({}, d.plan, { st: 'check', miss, at: now }), 'ask.st': 'ans', 'ask.ans': txt, 'ask.ansAt': now, 'ask.why': 'from' });
    await note(db, mref.id, 'ask', 'הגיעה תשובה לשאלה על המידה, אבל לא מהכתובת המקורית (או שהמייל לא מאומת). פתחו את "דף אכיל מהמייל" ובדקו.', now);
    return 'ask-from';
  }
  const cfg = await gCfg(db);
  let np = null;
  try { np = await askAi(db, d, txt, o, cfg.on ? EM.ASK2_SYS : null); } catch (e) { logger.warn('edb-mail: ask answer failed', { reason: why(e) }); }
  if (cfg.on) return askMore(db, mref, d, txt, np, cfg, o, now); // שלב ד': עד 2 סבבים, ואז "לטיפול"
  if (!np || !np.items.length) {
    await mref.update({ 'ask.st': 'ans', 'ask.ans': txt, 'ask.ansAt': now, 'ask.why': 'unclear' });
    await note(db, mref.id, 'ask', 'הלקוחה ענתה על השאלה על המידה, והתשובה לא ברורה: "' + txt.slice(0, 200) + '". פתחו את "דף אכיל מהמייל".', now);
    return 'ask-unclear';
  }
  await mref.update({ plan0: d.plan, plan: Object.assign(np, { at: now }), 'ask.st': 'ans', 'ask.ans': txt, 'ask.ansAt': now });
  await db.collection('sec_log').doc().set(elog('edbmAskAns', { tgt: mref.id, note: np.st }));
  if (np.st === 'ok') { const r = await autoPv(db, mref, await fileBufs(bucketOf(o.bucket), d.files), o); return 'ask-' + r; }
  await note(db, mref.id, 'ask', 'הלקוחה ענתה על השאלה על המידה, ועדיין חסר פרט: "' + txt.slice(0, 200) + '". פתחו את "דף אכיל מהמייל".', now);
  return 'ask-' + np.st;
}
// תשובה לתצוגה (שלב 8 + החלטה 12): הדפסה לבד רק כשכל התנאים: אותו שולח מאומת, אישור או שבח / תודה בלי הערה (okReply), הטיוטה לא השתנתה (pv.st 'sent'),
// "עצור הכל" כבוי, יש תחנת הדפסה, ודפי האלבום קיימים. בטרנזקציה: עבודת edbq אחת לכל דף ו-pv.st 'printed' – פעם אחת בלבד. אחרת – 'chg' + התראה
const PV_WHY = { from: 'התשובה לא מהכתובת המקורית (או שהמייל לא מאומת)', chg: 'הלקוחה כתבה הערה / שאלה', long: 'תשובה ארוכה – לבדוק', ref: 'התשובה לא על הטיוטה האחרונה שנשלחה', auto: 'מענה אוטומטי', stale: 'הלקוחה אישרה גרסה קודמת – הטיוטה שונתה אחרי השליחה', stop: '"עצור הכל" פעיל', nostation: 'אין תחנת הדפסה פעילה', state: 'הטיוטה כבר לא ממתינה לאישור' };
// אישור נחשב רק כשהתשובה מתייחסת לשליחה האחרונה (In-Reply-To, ובלעדיו – האחרון ב-References = pv.mid). אחרת – 'ref' (לא מדפיסים)
function refOk(x, pv) {
  const r = x.edbRef && typeof x.edbRef === 'object' ? x.edbRef : {};
  const last = typeof r.irt === 'string' && r.irt ? r.irt : Array.isArray(r.refs) && r.refs.length ? r.refs[r.refs.length - 1] : '';
  return !!pv.mid && last === pv.mid;
}
async function pvAns(db, mref, d, x, t, same, o) {
  const now = o.now || Date.now(), pv = d.pv, txt = t.txt;
  // מענה אוטומטי / דיוור / חשוד, או כתובת אחרת / לא מאומת – לא נוגעים במצב הטיוטה (הלקוחה עדיין יכולה לאשר), רק רישום והתראה
  const wy0 = t.bot ? 'auto' : !same ? 'from' : '';
  if (wy0) {
    await mref.update({ 'pv.oth': { why: wy0, txt: txt || '', at: now } });
    await db.collection('sec_log').doc().set(elog('edbmAns', { tgt: mref.id, note: wy0 }));
    if (wy0 === 'from') await note(db, mref.id, String(x.gid || now), 'הגיעה תשובה לטיוטת הדף האכיל' + (d.src === 'app' ? ' (כתובת שהוקלדה ע"י הצוות)' : '') + ', אבל לא מהכתובת המקורית (או שהמייל לא מאומת). הדף לא הודפס: "' + (txt || '').slice(0, 200) + '".', now);
    return wy0;
  }
  const v = t.long ? 'chg' : EM.okReply(t.full, x.name || '');
  // שלב ג': לא אישור → תיקון אוטומטי (fixGo), כשכל התנאים מתקיימים; "נציג אנושי" – בקוד, לפני המודל
  // 13.12.2026 (בעל העסק): בקשת שינוי מתבצעת גם כשהלקוחה ענתה על מייל אחר בשרשור (לא בדיוק על התצוגה האחרונה) – השינוי נעשה על הגרסה הנוכחית ונשלחת תצוגה חדשה לאישור. אישור (ok) – נשאר רק על התצוגה האחרונה
  if (v !== 'ok' && v !== '' && ['sent', 'img'].includes(pv.st)) {
    const f = await fixGo(db, mref, d, x, t, o);
    if (f) return f;
  }
  let wy = v === 'ok' ? '' : t.long ? 'long' : 'chg';
  if (!wy && pv.st !== 'sent') wy = 'stale';
  if (!wy && !refOk(x, pv)) wy = 'ref';
  if (!wy && (pv.h != null || pv.cur != null) && pv.h !== pv.cur) wy = 'stale';
  if (!wy && WA().waCfgOf(await db.doc('sec_cfg/wa').get()).stop.on) wy = 'stop';
  if (!wy && !(await db.doc('edbs/main').get()).exists) wy = 'nostation';
  if (!wy) {
    const jobs = await db.runTransaction(async (tx) => {
      const s = await tx.get(mref), p = s.exists ? s.get('pv') || {} : {};
      // שוב בתוך הטרנזקציה: אותה שליחה (n, mid) ואותה גרסה (h = cur – לא שונתה מאז השליחה בשום מכשיר)
      if (!s.exists || s.get('st') !== 'new' || p.st !== 'sent' || p.n !== pv.n || p.mid !== pv.mid || (p.h != null || p.cur != null) && p.h !== p.cur) return null;
      const alb = (Array.isArray(p.alb) ? p.alb : []).filter((a) => typeof a === 'string' && ALB_RE.test(a)).slice(0, PV_MAX);
      if (!alb.length) return null;
      const as = await tx.getAll(...alb.map((a) => db.doc('edba/' + a)));
      if (!as.every((a) => a.exists && a.get('st') === 'ok')) return null;
      // שלב ג': sheets – כמה דפים זהים מכל דף (מהגרסה שנשלחה): עבודה נפרדת לכל עותק
      const rs = Number.isInteger(p.rv) ? await tx.get(mref.collection('rev').doc(String(p.rv))) : null, sp = rs && rs.exists ? rs.get('spec') || {} : {};
      const sh = Number.isInteger(sp.sheets) && sp.sheets >= 1 && sp.sheets <= J.SHEETS ? sp.sheets : 1;
      const L = alb.flatMap((a) => Array.from({ length: sh }, () => a)), ids = L.map(() => rid());
      L.forEach((a, i) => tx.create(db.doc('edbq/' + ids[i]), { by: typeof p.by === 'string' && p.by ? p.by : 'auto', at: now, st: 'new', n: 1, alb: a, msg: d.src === 'app' ? 'אושר במייל – כתובת שהוקלדה ע"י הצוות' : 'הלקוחה אישרה במייל' }));
      tx.update(mref, { 'pv.st': 'printed', 'pv.jobs': ids, 'pv.ans': txt, 'pv.ansAt': now, 'pv.why': FieldValue.delete() });
      return ids;
    });
    if (jobs) {
      await db.collection('sec_log').doc().set(elog('edbmPrint', { tgt: mref.id, note: String(jobs.length) + (d.src === 'app' ? ':app' : '') }));
      await prSent(db, mref, now).catch((e) => logger.warn('edb-mail: print-sent mail failed', { reason: why(e) })); // 12.12.2026 (בעל העסק): "נשלח להדפסה" מיד אחרי האישור
      return 'printed';
    }
    wy = 'state';
  }
  const keep = ['fix', 'fixd', 'hum', 'cap', 'img'].includes(pv.st); // שלב ג': המצב לא משתנה – רק התשובה נרשמת והמנהלים מקבלים התראה
  await mref.update(Object.assign({ 'pv.ans': txt || '(תשובה ריקה)', 'pv.ansAt': now }, keep ? {} : { 'pv.st': pv.st === 'stale' || wy === 'stale' ? 'stale' : 'chg', 'pv.why': wy }));
  await db.collection('sec_log').doc().set(elog('edbmAns', { tgt: mref.id, note: wy }));
  await note(db, mref.id, String(x.gid || now), 'הלקוחה ענתה על טיוטת הדף האכיל' + (d.src === 'app' ? ' (כתובת שהוקלדה ע"י הצוות)' : '') + ', והדף לא הודפס (' + (PV_WHY[wy] || wy) + '): "' + (txt || '').slice(0, 200) + '". פתחו את "דף אכיל מהמייל".', now);
  return 'chg';
}
// ---------- שלב ג': תיקון אוטומטי לפי תשובת הלקוח ----------
// תנאים (מלבד אלה שב-pvAns: אותו שולח מאומת, לא בוט, תשובה לשליחה האחרונה, לא אישור): נשלחה טיוטה (n ≥ 1) עם מפרט (pv.rv), "עצור הכל" כבוי.
// פעם אחת לכל תשובה (edbm/{mid}/fx/{gmail id} – create), תפיסה בטרנזקציה (sent / img → fix, lease – clean משחרר). עד FIX_HOUR סבבים בשעה ו-FIX_DAY ביום לשרשור –
// מעבר לזה לנציג. "נציג אנושי" – בקוד, לפני המודל. מונה עלות נפרד (edbx), בלי מצב החיסכון של המזכירה. כל תקלה / תשובה לא ברורה – לנציג (hum), לא מנחשים
const FIX_HOUR = 6, FIX_DAY = 20, FIX_LEASE = 10 * 60000;
const FIX_WHY = { human: 'הלקוחה ביקשה נציג', rate: 'יותר מדי סבבי תיקון', cap: 'הגעתם לתקרת העלות החודשית של התיקונים', job: 'אין מפרט לטיוטה', ai: 'המערכת לא הצליחה לקרוא את הבקשה', unclear: 'הבקשה לא ברורה', other: 'זו לא בקשת שינוי', render: 'הציור נכשל', img: 'לא הצלחנו לבקש תמונה', img2: 'ביקשנו תמונה והיא לא צורפה', rev: 'שמירת הגרסה נכשלה', lost: 'התיקון נקטע', tk: 'הבקשות לא התבררו גם אחרי ' + FX.TK_ROUNDS + ' סבבי שאלות', no: 'אף אחת מהבקשות לא ניתנת לביצוע אוטומטי', aiimg: 'עריכת התמונה ב-AI לא בוצעה' };
const monKey = (now) => C.dayKey(now).slice(0, 7);
// תקרה חודשית (sec_cfg/edbx_cap.capCents, מנהל-על; בלי מסמך – בלי תקרה) מול המונה (sec_cfg/edbx_use { m, mc (מילי־סנט), n }). true – מותר
// לא אטומי (תועד לפי הבודק): הבדיקה (xCap) לפני הקריאה למודל וההוספה (xAdd) אחריה – כמה תיקונים במקביל יכולים לעבור את התקרה במעט (בערך עלות של סבב לכל אחד)
async function xCap(db, now) {
  const c = await db.doc('sec_cfg/edbx_cap').get(), cap = c.exists && Number.isInteger(c.get('capCents')) ? c.get('capCents') : null;
  if (cap == null) return true;
  const u = await db.doc('sec_cfg/edbx_use').get(), mc = u.exists && u.get('m') === monKey(now) ? Number(u.get('mc')) || 0 : 0;
  return mc < cap * 1000;
}
async function xAdd(db, now, mc) {
  const ref = db.doc('sec_cfg/edbx_use'), m = monKey(now);
  await db.runTransaction(async (tx) => { const s = await tx.get(ref), same = s.exists && s.get('m') === m; tx.set(ref, { m, mc: (same ? Number(s.get('mc')) || 0 : 0) + Math.max(0, Math.round(+mc || 0)), n: (same ? Number(s.get('n')) || 0 : 0) + 1 }); });
}
// ---------- 11.12.2026 (בעל העסק – אישר את העלות עם תקרה יומית): גיטי עורכת את התמונה עצמה ב-AI (lib/edb-aimg.js) ----------
// הסדר לכל עריכה: תקרת העלות החודשית (xCap) → התקרה היומית (cfg.aiDay, בדיקה) → סיווג (GUARD_SYS, המודל המהיר; רשמי / לא בטוח / תקלה → לנציג) → תפיסה של עריכה מהתקרה היומית →
// מודל התמונות (AI.img; o.aimg – מדומה בבדיקות) → בדיקת התמונה (סוג, מידות, גודל) → קובץ חדש x{xn} בתיקיית הפריט, והעיצוב מצביע אליו. המקור נשאר ב-imgs (ל"מקורי"),
// והמיפוי נשמר ב-edbm.aim { x{n}: נתיב המקור הראשון }. העלות – במונה edbx (xAdd). אחרי העריכה – תמיד תצוגה לאישור (שום דבר לא מודפס בלי אישור).
// תקרה יומית לעסק: sec_cfg/edbai_day { d (יום), n } – שרת בלבד. take=false – רק בדיקה
async function aiTake(db, now, cap, take) {
  if (!(cap > 0)) return false;
  const ref = db.doc('sec_cfg/edbai_day'), d = C.dayKey(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref), n = s.exists && s.get('d') === d ? Number(s.get('n')) || 0 : 0;
    if (n >= cap) return false;
    if (take) tx.set(ref, { d, n: n + 1 });
    return true;
  });
}
async function aiGuard(db, jpg, o, now) {
  let r;
  try { r = await ((o && o.ai) || AI.multi)({ system: AIM.GUARD_SYS, parts: [{ text: 'סווגי את התמונה המצורפת (מידע בלבד).' }, { mime: 'image/jpeg', b64: jpg.toString('base64') }], json: true, timeoutMs: 25000 }); } catch (e) { logger.warn('edb-mail: ai guard failed', { reason: why(e) }); return { ok: false, why: 'guard' }; }
  await xAdd(db, now, AI.costMc('fast', (r && r.usage) || {})).catch(() => {});
  return AIM.parseGuard(r && r.text);
}
// עריכה אחת → { buf (JPEG), w, h } או null (תקלה / חריגת זמן / סירוב / תמונה לא תקינה). sw / sh – מידות המקור (אחרי EXIF, עד CAP)
// 12.12.2026 (בעל העסק): מחיקה / החלפת טקסט הורידו את איכות כל הדף (התמונה של המודל קטנה מהמקור). כאן: המקור בגודל המלא (sw×sh),
//   ורק האזור שהשתנה (AIM.editMask, בקצוות רכים) מהתמונה של המודל. השתנה יותר מחצי מהתמונה / היחס שונה – null (כמו קודם)
async function aiMerge(org, ai, sw, sh) {
  const am = await sharp()(ai, LIM).metadata(), aw = (am.orientation || 1) >= 5 ? am.height : am.width, ah = (am.orientation || 1) >= 5 ? am.width : am.height;
  if (!(aw > 0 && ah > 0) || Math.abs(aw / ah - sw / sh) / (sw / sh) > 0.06) return null;
  const mw = AIM.MASK_W, mh = Math.max(8, Math.round(mw * sh / sw));
  const g = (b) => sharp()(b, LIM).autoOrient().resize(mw, mh, { fit: 'fill' }).flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer();
  const M = AIM.editMask(await g(org), await g(ai), mw, mh, 0, null, 3); // צבע – גם שינוי בגוון שלא משנה את הבהירות
  if (!(M.frac > 0) || M.frac > AIM.MASK_MAX) return null;
  const alpha = await sharp()(M.m, { raw: { width: mw, height: mh, channels: 1 } }).resize(sw, sh, { fit: 'fill', kernel: 'cubic' }).blur(3).raw().toBuffer();
  const top = await sharp()(ai, LIM).autoOrient().resize(sw, sh, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().joinChannel(alpha, { raw: { width: sw, height: sh, channels: 1 } }).png({ compressionLevel: 1 }).toBuffer();
  const out = await sharp()(org, LIM).autoOrient().resize(sw, sh, { fit: 'fill' }).flatten({ background: '#ffffff' }).composite([{ input: top }]).jpeg({ quality: 92 }).toBuffer();
  return { buf: out, w: sw, h: sh };
}
async function aiEdit(db, op, jpg, sw, sh, o, now, org) {
  let r;
  try { r = await ((o && o.aimg) || AI.img)({ model: AIM.MODEL, system: AIM.EDIT_SYS, text: AIM.editPrompt(op), mime: 'image/jpeg', b64: jpg.toString('base64'), timeoutMs: 70000 }); } catch (e) { logger.warn('edb-mail: ai image failed', { reason: why(e) }); return null; }
  await xAdd(db, now, AI.costMc('img', (r && r.usage) || {})).catch(() => {});
  const im = (Array.isArray(r && r.imgs) ? r.imgs : []).find((x) => x && /^image\/(?:png|jpeg|webp)$/.test(String(x.mime)) && typeof x.b64 === 'string');
  if (!im || im.b64.length > AIM.OUT_BYTES * 1.4) return null;
  try {
    const buf = Buffer.from(im.b64, 'base64');
    if (!EM.imgMagic(buf)) return null;
    const mt = await sharp()(buf, LIM).metadata();
    if (!AIM.outOk(mt, buf.length)) return null;
    const rt = (mt.orientation || 1) >= 5, F = AIM.fitOut(op.k, sw, sh, rt ? mt.height : mt.width, rt ? mt.width : mt.height, J.C.CAP);
    if (org && (op.k === 'txt' || op.k === 'erase')) { const mg = await aiMerge(org, buf, sw, sh).catch((e) => { logger.warn('edb-mail: ai merge failed', { reason: why(e) }); return null; }); if (mg) return mg; } // 12.12.2026
    const out = await sharp()(buf, LIM).autoOrient().resize(F.w, F.h, { fit: 'fill', kernel: 'lanczos3' }).flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer();
    return { buf: out, w: F.w, h: F.h };
  } catch (e) { logger.warn('edb-mail: ai image invalid', { reason: why(e) }); return null; }
}
// ops – פעולות img.ai (לפי הסדר; op.ds – רשימת עיצובים פנימית, רק מ-aiAuto). ctx = { o, now, cfg, xn, aim, bucket, mid, have? }
// → { spec, ok: [פעולות שבוצעו], no: [ללקוח – נוסח קבוע], why: [לצוות – עם הסיבה], xn, aim }. כל כישלון – רק המשימה הזו לא בוצעה; השאר ממשיך
async function aiRun(db, mref, spec0, ops, ctx) {
  const s = JSON.parse(JSON.stringify(spec0)), now = ctx.now, o = ctx.o || {}, aim = Object.assign({}, ctx.aim || {}), guard = {};
  const res = { spec: s, ok: [], no: [], why: [], xn: Number(ctx.xn) || 0, aim };
  const one = async (op, tg, p) => {
    if (res.xn >= J.X_MAX || s.imgs.length >= J.IMG_MAX) return 'max';
    if (op.k === 'trim') return trimOne(tg, p); // 12.12.2026: בקוד, בלי מודל ובלי מכסה
    if (!(await xCap(db, now))) return 'cost';
    if (!(await aiTake(db, now, ctx.cfg.aiDay, false))) return 'cap';
    let buf = ctx.have && ctx.have[p];
    try { if (!buf) buf = (await ctx.bucket.file(specPath(ctx.mid, p)).download())[0]; } catch (e) { return 'img'; }
    const dm = await odims(buf);
    if (!dm) return 'img';
    const jpg = await sharp()(buf, LIM).autoOrient().resize(AIM.IN_PX, AIM.IN_PX, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 90 }).toBuffer();
    const g = guard[p] || (guard[p] = await aiGuard(db, jpg, o, now)); // סיווג לפני כל עריכה (פעם אחת לכל תמונה בסבב)
    if (!g.ok && !(g.why === 'official' && AIM.OFF_OK.includes(op.k))) return g.why; // 12.12.2026: מסמך רשמי – רק שיפור / ניקוי סריקה
    if (!(await aiTake(db, now, ctx.cfg.aiDay, true))) return 'cap';
    const F = J.C.fitCap(dm.w, dm.h, J.C.CAP), e = await aiEdit(db, op, jpg, F.w, F.h, o, now, buf);
    if (!e) return 'fail';
    const np = 'x' + res.xn;
    await ctx.bucket.file(specPath(ctx.mid, np)).save(e.buf, { contentType: 'image/jpeg', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
    res.xn++;
    const org = typeof aim[p] === 'string' ? aim[p] : p, src = s.imgs.find((m) => m && m.p === p);
    aim[np] = org;
    await mref.update({ ['aim.' + np]: org });
    s.imgs.push({ p: np, w: e.w, h: e.h, cap: J.C.CAP, name: ('AI – ' + ((src && src.name) || 'תמונה')).slice(0, 60) });
    for (const i of tg) if ((J.imgOfD(s, s.ds[i]) || {}).p === p) s.ds[i].im = s.imgs.length - 1; // אותו עיצוב (מיקום, זום, כיתובים) – רק התמונה מתחלפת
    return '';
  };
  // 12.12.2026 (בעל העסק): "באמצע העמוד" – חיתוך השוליים הלבנים, ריפוד לבן ממורכז ביחס של המשבצת (AIM.trimBox), ומיקום / זום מאופסים
  const trimOne = async (tg, p) => {
    let buf = ctx.have && ctx.have[p];
    try { if (!buf) buf = (await ctx.bucket.file(specPath(ctx.mid, p)).download())[0]; } catch (e) { return 'img'; }
    let q = null;
    for (const pg of J.pagesOf(s)) for (const x of pg.slots) if (!q && tg.includes(x.d)) q = x;
    if (!q || !(q.w > 0 && q.h > 0)) return 'img';
    const full = await sharp()(buf, LIM).autoOrient().flatten({ background: '#ffffff' }).toBuffer({ resolveWithObject: true });
    const FW = full.info.width, FH = full.info.height, sw = Math.min(512, FW), sh = Math.max(8, Math.round(sw * FH / FW));
    const C = AIM.contentBox(await sharp()(full.data, LIM).resize(sw, sh, { fit: 'fill' }).greyscale().raw().toBuffer(), sw, sh); // 13.12.2026: זיהוי סובלני (במקום trim)
    if (!C) return 'img';
    const ex = { left: Math.max(0, Math.floor(C.x0 * FW / sw) - 2), top: Math.max(0, Math.floor(C.y0 * FH / sh) - 2) };
    ex.width = Math.min(FW - ex.left, Math.ceil((C.x1 + 1) * FW / sw) + 2 - ex.left); ex.height = Math.min(FH - ex.top, Math.ceil((C.y1 + 1) * FH / sh) + 2 - ex.top);
    const t = { data: await sharp()(full.data, LIM).extract(ex).toBuffer() }, tw = ex.width, th = ex.height;
    if (!(tw > 8 && th > 8)) return 'img';
    const B = AIM.trimBox(tw, th, q.rt ? q.h / q.w : q.w / q.h);
    const F = J.C.fitCap(B.W, B.H, J.C.CAP);
    const out = await sharp()(t.data, LIM).extend({ top: B.t, bottom: B.b, left: B.l, right: B.r, background: '#ffffff' }).resize(F.w, F.h, { fit: 'fill' }).jpeg({ quality: 95 }).toBuffer();
    const np = 'x' + res.xn;
    await ctx.bucket.file(specPath(ctx.mid, np)).save(out, { contentType: 'image/jpeg', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
    res.xn++;
    const org = typeof aim[p] === 'string' ? aim[p] : p, src = s.imgs.find((m) => m && m.p === p);
    aim[np] = org;
    await mref.update({ ['aim.' + np]: org });
    s.imgs.push({ p: np, w: F.w, h: F.h, cap: J.C.CAP, name: ('ממורכז – ' + ((src && src.name) || 'תמונה')).slice(0, 60) });
    for (const i of tg) if ((J.imgOfD(s, s.ds[i]) || {}).p === p) Object.assign(s.ds[i], { im: s.imgs.length - 1, x: 0, y: 0, z: 1, rot: 0 });
    return '';
  };
  const bud = ctx.bud || { n: 0, t0: Date.now() };
  for (const op of ops) {
    let w = '';
    const tg = Array.isArray(op.ds) ? op.ds : op.d === -1 ? s.ds.map((_, i) => i) : [op.d];
    const ps = [...new Set(tg.map((i) => (J.imgOfD(s, s.ds[i]) || {}).p).filter(Boolean))];
    if (!ctx.cfg.on) w = 'off';
    else if (!ps.length) w = 'img';
    else if (tg.some((i) => EC.cgOn(s.k, s.ds[i]))) w = 'cg'; // 11.12.2026: קולאז' – הציור לפי d.cg, לא d.im → לא לבצע ולא לצרוך מכסה
    else if (bud.n + ps.length > AIM.AI_OPS_MAX) w = 'many';
    else w = AIM.budWhy(bud, Date.now());
    let okOne = false;
    if (!w) {
      for (const p of ps) { const bw = AIM.budWhy(bud, Date.now()); if (bw) { w = bw; break; } bud.n++; let x; try { x = await one(op, tg, p); } catch (e) { logger.warn('edb-mail: ai edit failed', { reason: why(e) }); x = 'fail'; } if (x) w = x; else okOne = true; }
    }
    await db.collection('sec_log').doc().set(elog('edbmAi', { tgt: mref.id, note: (op.k + ':' + (okOne ? 'ok' : w)).slice(0, 40) })).catch(() => {});
    const op2 = Object.assign({}, op); delete op2.ds;
    if (okOne) res.ok.push(op2); else { res.no.push(AIM.NODO[op.k]); res.why.push(AIM.staffLine(op, w)); }
  }
  return res;
}
// 12.12.2026 (בעל העסק): בלי שיפור אוטומטי לתמונה באיכות נמוכה – השיפור הוריד את האיכות; רק אזהרה (clean – רק כשהלקוח מבקש).
// אוטומטי (גיטי דלוקה, לפני התצוגה הראשונה): צילום של דף עם שוליים כהים (darkBorder) → scan. עד AIM.AI_OPS_MAX תמונות.
// לא בוצע (רשמי / לא בטוח / תקרה / תקלה) – בלי "לטיפול" (הלקוח לא ביקש) – אזהרת האיכות נשארת כמו קודם. → תוצאת aiRun או null
async function aiAuto(db, mref, spec, ctx) {
  if (!ctx.cfg.on || !(ctx.cfg.aiDay > 0) || AIM.budWhy(ctx.bud, Date.now())) return null; // תיקון בודק: אחרי עריכות הבקשה – רק מה שנשאר מהתקרה והזמן של הריצה
  const left = AIM.AI_OPS_MAX - ((ctx.bud && ctx.bud.n) || 0);
  const low = lowImgs(spec), ops = [], by = {};
  for (const p of J.pagesOf(spec)) for (const q of p.slots) { const d = spec.ds[q.d], k = d && Number.isInteger(d.im) ? d.im : spec.gi; if (EC.cgOn(spec.k, d)) continue; (by[k] = by[k] || new Set()).add(q.d); } // 11.12.2026: קולאז' – בלי שיפור אוטומטי (רק אזהרת האיכות)
  for (const k of Object.keys(by).map(Number)) {
    const m = spec.imgs[k];
    if (!m || typeof ctx.aim[m.p] === 'string') continue; // כבר נערכה ב-AI
    let page = false;
    try { const buf = (ctx.have && ctx.have[m.p]) || (await ctx.bucket.file(specPath(ctx.mid, m.p)).download())[0]; page = AIM.darkBorder(await sharp()(buf, LIM).autoOrient().greyscale().resize(64, 64, { fit: 'fill' }).raw().toBuffer(), 64, 64); } catch (e) { page = false; }
    if (page) ops.push({ op: 'img.ai', d: [...by[k]][0], ds: [...by[k]], k: page ? 'scan' : 'clean' });
    if (ops.length >= left) break;
  }
  if (!ops.length) return null;
  return aiRun(db, mref, spec, ops, ctx);
}
const fixLog = (mid, act, note2) => elog(act, { tgt: mid, note: String(note2 || '').slice(0, 40) });
// לנציג: המצב hum (או cap), התראה למנהלים, ופעם אחת לפריט – מייל קבוע ללקוחה ("העברנו לנציג")
async function humOut(db, mref, m, cur, wy, t, now, st) {
  const up = Object.assign({}, cur, { st: st || 'hum', why: String(wy).slice(0, 20), at: now, ans: t.txt, ansAt: now });
  delete up.fx0;
  if (!cur.hm) { const cfg = await gCfg(db), r = await thrSend(db, m, FX.humText(EM.sigOf(cfg), cfg), null, true, now, mref, { cfg, q: t.q }); if (r.sent) Object.assign(up, { hm: true, mid: r.mid, mids: (Array.isArray(cur.mids) ? cur.mids : []).concat([r.mid]).slice(-10) }); }
  await mref.update({ pv: up });
  await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmHum', wy));
  await note(db, mref.id, 'hum' + now, 'הלקוחה ענתה על טיוטת הדף האכיל והבקשה הועברה אליכם (' + (FIX_WHY[wy] || FIX_WHY[String(wy).split(':')[0]] || 'לבדוק') + '): "' + (t.txt || '').slice(0, 200) + '". פתחו את "דף אכיל מהמייל".', now);
  return st === 'cap' ? 'cap' : 'hum';
}
// קובץ שהלקוחה צירפה לתשובה → x{k}. 7.12.2026 (בעל העסק): הקובץ המקורי כמו שהוא, עד 25MB – בלי הקטנה ובלי קידוד מחדש (הסיבוב לפי EXIF – בזמן הציור).
// בדיקה כמו בקליטה: חתימה, סוג מהכותרת (JPEG / PNG / WEBP), inspect. w / h – אחרי הסיבוב. null – לא תמונה / נכשל
async function attSave(c, gid, a, bucket, mid, k) {
  try {
    const j = await c.att(gid, a.id, 60000, 36 * 1024 * 1024), buf = Buffer.from(String(j.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (!buf.length || buf.length > EM.BIG_MAX || !EM.imgMagic(buf)) return null;
    const dm = await odims(buf), chk = dm ? SI.inspect(buf.length > EM.FILE_MAX ? buf.subarray(0, 1024 * 1024) : buf) : null;
    if (!chk || !chk.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(chk.mime)) return null;
    await bucket.file(specPath(mid, 'x' + k)).save(buf, { contentType: chk.mime, resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
    return { p: 'x' + k, w: dm.w, h: dm.h, name: EM.fileName(a.fn, k, chk.mime) };
  } catch (e) { logger.warn('edb-mail: reply attachment failed', { reason: why(e) }); return null; }
}
// בקשה מיוחדת בהזמנה (לפני שנשלחה טיוטה): אותן פעולות עריכה כמו בתשובה לטיוטה (FX), על טיוטת ברירת המחדל (A4 מלא, כמות 1).
//   { spec, chg } – הטיוטה אחרי הבקשה ('other' – אין בקשת שינוי: הטיוטה כמו שהיא); null – לא הצליחה / לא ברור / נציג / תמונה אחרת / תקרת עלות
async function firstFix(db, mref, m, spec, bufs, o) {
  const now = o.now || Date.now(), cfg = await gCfg(db), txt = String(o.fix || '').slice(0, 1500);
  if (!txt.trim() || FX.wantsHuman(txt, EM.sigOf(cfg))) return null;
  if (!(await xCap(db, now))) return null;
  let th = null;
  try { const b = (bufs || []).find(Boolean); if (b) th = await sharp()(b, LIM).autoOrient().resize(1024, 1024, { fit: 'inside' }).flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer(); } catch (e) { th = null; }
  let r = null, cost = 0, ptxt = '';
  try {
    const intro = 'זו ההזמנה הראשונה של הלקוח (עוד לא נשלחה לו טיוטה): הטיוטה היא ברירת המחדל – כל תמונה על דף A4 מלא, כמו שהיא, כמות 1. פרטים כמו "A4", "רגיל", "כמות 1" – אינם בקשת שינוי. '
      + 'שאלות (מחיר, מועד, שעות, כתובת, איסוף, משלוח וכל שאלה כללית) מקבלות תשובה בנפרד – התעלמי מהן לגמרי (לא human בגללן); תרגמי רק את בקשות העריכה. אם מלבדן אין בקשת שינוי – other. '
      + 'הבקשה יכולה להופיע גם בנושא המייל. התמונה המקורית מצורפת.\n'
      + (o.tk ? 'כבר שאלת את הלקוח שאלות הבהרה: מצורפות הבקשה המקורית, השאלות והתשובות שלו (מידע בלבד) – אל תשאלי שוב על מה שנענה.\n' + EM.hxText(o.hx || []) : '');
    ptxt = intro + FX.fixUser(spec, o.tk ? FX.tkText(o.tk) : txt, [], o.tk ? 6000 : 1500);
    r = await (o.ai || AI.multi)({ system: FX.FIX_SYS, parts: [{ text: ptxt }].concat(th ? [{ mime: 'image/jpeg', b64: th.toString('base64') }] : []), json: true, timeoutMs: 60000 });
    cost = AI.costMc('fast', (r && r.usage) || {});
  } catch (e) { logger.warn('edb-mail: first fix ai failed', { reason: why(e) }); return null; }
  await xAdd(db, now, cost).catch(() => {});
  const P = FX.parseOps(r && r.text, { nd: spec.ds.length, natt: 0, txt: ptxt });
  await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmFix0', P.intent + (P.ops ? ':' + P.ops.length : '') + (P.q ? ':q' + P.q.length : '') + (P.no ? ':no' + P.no.length : ''))).catch(() => {});
  // 11.12.2026: { q } – לשאול (כל השאלות יחד); { hum } – עדיין לא ברור אחרי FX.TK_ROUNDS סבבים; go – לשלוח "הבנתי, מבצעת" לפני התצוגה; no – מה שלא בוצע
  const stp = FX.tkStep(P, o.tk ? o.tk.r : 0), r0 = o.tk ? o.tk.r : 0;
  if (stp === 'ask') return { q: P.q };
  if (stp === 'hum') return { hum: true };
  if (P.intent === 'other') return { spec, chg: '', no: FX.noCust(P), noRaw: P.noRaw || [], go: r0 > 0 };
  if (stp !== 'go' || P.ops.some((op) => op.op === 'img.use')) return null;
  // 11.12.2026 (בעל העסק): עריכות AI של התמונה – קודם (aiRun), ואז שאר הפעולות. עריכה שלא בוצעה – ברשימת "לא בוצע" ו"לטיפול" aiimg (ai – הסיבות לצוות)
  const aiOps = P.ops.filter((op) => op.op === 'img.ai'), rest = P.ops.filter((op) => op.op !== 'img.ai');
  const R = aiOps.length ? await aiRun(db, mref, spec, aiOps, { o, now, cfg, xn: o.xn || 0, aim: o.aim || {}, bucket: bucketOf(o.bucket), mid: mref.id, have: o.have, bud: o.bud }) : null;
  const s1 = R ? R.spec : spec, okN = R ? R.ok.length : 0;
  let A = rest.length ? FX.applyOps(s1, rest, []) : { spec: J.specNorm(s1) };
  if (A.err === 'same' && okN) A = { spec: J.specNorm(s1) };
  if (A.err || !A.spec) return null;
  const done = (R ? R.ok : []).concat(rest);
  // no – ללקוחה (FX.noCust: רק מה שעבר את הבדיקה + הסיבות הקבועות של AI); noRaw / no0 – הפירוט המלא לצוות
  return { spec: A.spec, chg: done.length ? FX.chgText(done, A.spec) : '', no: FX.noCust(P).concat(R ? R.no : []), noRaw: (P.noRaw || []).concat(R ? R.no : []), no0: P.noRaw || [], ai: R ? R.why : [], go: FX.goNeed(P, r0), xn: R ? R.xn : null, aim: R ? R.aim : null };
}
// 11.12.2026 (בעל העסק): מייל אחד עם כל שאלות ההבהרה (ממוספרות), ו-tk בפריט – התשובה של הלקוח תחזור לסבב הבא (tkAns). b – { src, req, qa, r }
async function tkAsk(db, mref, m, qs, b, o) {
  const now = (o && o.now) || Date.now(), cfg = await gCfg(db), r = Number(b.r) || 0, qa0 = Array.isArray(b.qa) ? b.qa : [];
  const s = await thrSend(db, m, FX.qsText(qs, EM.sigOf(cfg), cfg), null, true, now, mref, { cfg, q: o && o.q });
  if (!s.sent) {
    await mref.update({ tk: { st: 'err', why: s.no, r, src: b.src, at: now, req: b.req || '', qa: qa0 } });
    await db.collection('sec_log').doc().set(elog('edbmTkNo', { tgt: mref.id, note: s.no }));
    if (s.no !== 'thr' && s.no !== 'addr') await todo(db, mref, 'tk', now, { txt: qs.join(' | '), nomail: true }); // thr / addr – gGate כבר רשם "לטיפול"
    return 'tk-' + s.no;
  }
  await mref.update({ tk: { st: 'ask', r: r + 1, src: b.src, at: now, qs, req: b.req || '', qa: qa0.concat([{ q: qs, a: '' }]).slice(-FX.TK_ROUNDS), mid: s.mid } });
  await db.collection('sec_log').doc().set(elog('edbmTkAsk', { tgt: mref.id, note: b.src + ':' + (r + 1) + ':' + qs.length }));
  return 'tk-ask';
}
// 13.12.2026 (בעל העסק): "קיבלתי 2 מיילים במקום אחד" – ההודעה הנפרדת כבויה; התצוגה (עם רשימת השינויים) היא המייל היחיד
const GO_SEP = false;
// "הבנתי, מבצעת עכשיו" – לפני התצוגה (באותה ריצה). q – בלוק התשובות, נכנס כאן אם עוד לא יצא
async function goSend(db, mref, q, now) {
  const cfg = await gCfg(db), m = (await mref.get()).data() || {};
  if (cfg.on && (Number(m.gn) || 0) + 2 > EM.THR_MAX) { await db.collection('sec_log').doc().set(elog('edbmGoNo', { tgt: mref.id, note: 'thr-skip' })); return false; } // תיקון בודק: לא תופסים את המקום האחרון בתקרת השרשור – התצוגה קודמת
  const s = await thrSend(db, m, FX.goText(EM.sigOf(cfg), cfg), null, true, now, mref, { cfg, q });
  await db.collection('sec_log').doc().set(elog(s.sent ? 'edbmGo' : 'edbmGoNo', { tgt: mref.id, note: s.sent ? '' : s.no }));
  return !!s.sent;
}
// תשובת הלקוח לשאלות ההבהרה (גיטי פעילה): נעילה (tk ask → work, פעם אחת לכל סבב), התשובה נשמרת בסבב, והמודל רץ שוב על הכול –
//   src 'first' → autoPv (טיוטת ברירת המחדל), src 'fix' → fixGo (הטיוטה האחרונה). בסוף: עוד סבב שאלות, ביצוע ("הבנתי" + תצוגה), או "לטיפול" / נציג
async function tkAns(db, mref, d, x, t, ok, cfg, o, now) {
  const tk = d.tk;
  if (!ok) {
    await mref.update({ 'tk.oth': { txt: t.txt || '', at: now } });
    await note(db, mref.id, 'tk' + now, 'הגיעה תשובה לשאלות ההבהרה של גיטי, אבל לא מהכתובת המקורית (או שהמייל לא מאומת / מענה אוטומטי): "' + String(t.txt || '').slice(0, 200) + '". פתחו את "דף אכיל מהמייל".', now);
    return 'tk-from';
  }
  if (tk.src === 'fix' && d.pv && EM.okReply(t.full, x.name || '') === 'ok') { await mref.update({ 'tk.st': 'end', 'tk.end': 'ok', 'tk.at': now }); return 'none'; } // "מאשרת" – הזרימה הרגילה (pvAns)
  // תיקון בודק: שאלות לפני טיוטה, ובינתיים נשלחה / הודפסה טיוטה (מהאפליקציה) – הסבב נסגר, והתשובה – לזרימה הרגילה (אישור / תיקון)
  if (tk.src !== 'fix' && d.pv) { await mref.update({ 'tk.st': 'end', 'tk.end': 'pv', 'tk.at': now }); return 'none'; }
  const r = Number(tk.r) || 1;
  const got = await claim(db, mref, 'tk', (k) => !!k && ((k.st === 'ask' && (Number(k.r) || 1) === r) || (k.st === 'work' && now - (Number(k.at) || 0) > FIX_LEASE)), (k) => Object.assign({}, k, { st: 'work', at: now }));
  if (!got) { // סבב אחר כבר רץ – רק רישום והתראה (התשובה נמצאת בשרשור ונכנסת לסבב הבא דרך ההיסטוריה)
    await note(db, mref.id, 'tkb' + now, 'הלקוחה כתבה שוב בזמן שגיטי מטפלת בתשובה הקודמת: "' + String(t.txt || '').slice(0, 200) + '".', now);
    return 'tk-busy';
  }
  const qa = (Array.isArray(tk.qa) ? tk.qa : []).map((v) => Object.assign({}, v));
  const own = FX.custText(t.full, cfg, x.subj) || t.txt || ''; // רק מה שהלקוחה כתבה (בלי ציטוט ובלי הנוסחים שלנו)
  if (qa.length) qa[qa.length - 1].a = String(own).slice(0, 1000);
  await mref.update({ 'tk.qa': qa, 'tk.ansAt': now });
  await db.collection('sec_log').doc().set(elog('edbmTkAns', { tgt: mref.id, note: tk.src + ':' + r }));
  const tk2 = Object.assign({}, got.tk, { qa, r }), dd = Object.assign({}, got, { hxp: d.hxp, tk: tk2 });
  let res;
  if (tk.src === 'fix') {
    res = await fixGo(db, mref, dd, x, t, Object.assign({}, o, { tk: tk2 }));
    if (!res) res = await todo(db, mref, 'tk', now, { txt: t.txt, nomail: true }); // אין מפרט / "עצור הכל" – לצוות
  } else {
    res = await autoPv(db, mref, await fileBufs(bucketOf(o.bucket), dd.files || []), Object.assign({}, o, { fix: own, tk: tk2, hx: hxP(dd) }));
    if (res === 'manual') res = await todo(db, mref, 'pdf', now);
    else if (res === 'req') res = await todo(db, mref, 'req', now, { txt: t.txt, q: o.q });
    else if (res === 'tk-max') res = await todo(db, mref, 'tk', now, { txt: t.txt, q: o.q });
  }
  res = String(res || '');
  // תיקון בודק: הסבב לא הסתיים בביצוע / בשאלות / בנציג (למשל הטיוטה נעולה או השתנתה, הציור / השליחה נכשלו) – התשובה לא הולכת לאיבוד: "לטיפול" + התראה.
  //   thr / addr – gGate כבר רשם; "לטיפול" שכבר נרשם בריצה הזו (למשל go) – נשאר
  const fine = tk.src === 'fix' ? /^(fixed|fixd|hum|cap|img|fix-qa|fix-dup|tk-.*|todo-.*)$/ : /^(pv|draft|tk-.*|todo-.*)$/;
  if (!fine.test(res) && !/-(thr|addr)$/.test(res)) { const td = ((await mref.get()).get('td')) || {}; if (td.at !== now) res = await todo(db, mref, 'tkx', now, { txt: own, nomail: true }) + ':' + res; }
  // הסבב נגמר (לא נשלח סבב שאלות חדש – tkAsk כבר כתב tk חדש): done – בוצע; end – נציג / "לטיפול" / תקלה
  await claim(db, mref, 'tk', (k) => !!k && k.st === 'work' && k.at === now, (k) => Object.assign({}, k, { st: /^(pv|fixed|fixd|draft)$/.test(res) ? 'done' : 'end', end: res.slice(0, 20), at: now })).catch(() => null);
  return res.startsWith('tk-') ? res : 'tk-' + res;
}
async function fixGo(db, mref, d, x, t, o) {
  const now0 = Date.now(), now = o.now || now0, pv = d.pv, key = 'g' + String(x.gid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
  if (!(pv.n >= 1) || !Number.isInteger(pv.rv) || key.length < 2) return ''; // בלי מפרט (גרסה ישנה / שליחה בלי מפרט) – כמו קודם: "הלקוחה ענתה ולא אישרה" + התראה
  if (WA().waCfgOf(await db.doc('sec_cfg/wa').get()).stop.on) return '';
  try { await mref.collection('fx').doc(key).create({ at: now }); } catch (e) { if (e && e.code === 6) return 'fix-dup'; throw e; }
  // תיקון בודק: כל ניסיון (גם בקשת תמונה / לנציג) נרשם ב-ft כבר בתפיסה, לפני הקריאה למודל – כך גם needImg חוזר נספר במגבלה
  const ftOf = (p) => (Array.isArray(p.ft) ? p.ft : []).filter((v) => Number.isFinite(v) && now - v < 864e5);
  const m = await claim(db, mref, 'pv', (p, dd) => dd.st === 'new' && !!p && ['sent', 'img'].includes(p.st) && p.n === pv.n && p.mid === pv.mid, (p) => Object.assign({}, p, { st: 'fix', at: now, fx0: p.st, ft: ftOf(p).concat([now]).slice(-FIX_DAY) }));
  if (!m) return 'fix-busy';
  const cfg = await gCfg(db), cur = Object.assign({}, m.pv), ft = ftOf(cur), bucket = bucketOf(o.bucket), sig = EM.sigOf(cfg);
  delete cur.fx0;
  cur.st = pv.st; cur.ft = ft.concat([now]).slice(-FIX_DAY);
  const ct0 = FX.custText(t.full, cfg, x.subj), aim0 = m.aim && typeof m.aim === 'object' ? m.aim : {};
  if (FX.wantsHuman(ct0, sig)) return humOut(db, mref, m, cur, 'human', t, now);
  if (ft.filter((v) => now - v < 3600e3).length >= FIX_HOUR || ft.length >= FIX_DAY) return humOut(db, mref, m, cur, 'rate', t, now);
  // 11.12.2026 (בעל העסק): "מקורי" אחרי עריכת AI – חזרה לתמונה המקורית בקוד, בלי מודל (ובלי תקרת העלות)
  const orig = !o.tk && Object.keys(aim0).length > 0 && AIM.origOnly(ct0);
  if (!orig && !(await xCap(db, now))) return humOut(db, mref, m, cur, 'cap', t, now, 'cap');
  const rd = await mref.collection('rev').doc(String(cur.rv)).get(), spec = rd.exists ? J.specNorm(rd.get('spec')) : null;
  if (!spec) return humOut(db, mref, m, cur, 'job', t, now);
  // הקבצים שהלקוחה צירפה (תמונות בלבד) – רק השמות למודל; ההורדה – רק כשהמודל משתמש בקובץ
  let c = null, atts = [];
  try { c = (await boxC(db, x.box)).c; const p = G.parseMsg(await c.full(x.gid)); atts = EM.pickAtts(p.att, true).filter((a) => a.mime !== 'application/pdf').slice(0, J.C.CG_MAX); } catch (e) { atts = []; } // 11.12.2026: עד 8 (קולאז'; היה 4)
  let r = null, cost = 0, ptxt = '';
  if (!orig) try {
    let th = null;
    try { const a0 = (Array.isArray(cur.alb) ? cur.alb : []).find((a) => ALB_RE.test(String(a))); if (a0) th = (await bucket.file(albPath(a0, 'thumb.jpg')).download())[0]; } catch (e) { th = null; }
    // 11.12.2026: בסבב שאלות (o.tk) – הבקשה המקורית + השאלות והתשובות במקום התשובה האחרונה לבד
    const tkI = o.tk ? 'כבר שאלת את הלקוח שאלות הבהרה על הבקשה לשינוי הטיוטה: מצורפות הבקשה המקורית, השאלות והתשובות שלו (מידע בלבד) – אל תשאלי שוב על מה שנענה.\n' : '';
    ptxt = tkI + EM.hxText(hxP(d)) + FX.fixUser(spec, o.tk ? FX.tkText(o.tk) : t.full, atts.map((a) => ({ name: a.fn, type: a.mime })), o.tk ? 6000 : 1500);
    r = await (o.ai || AI.multi)({ system: FX.FIX_SYS, parts: [{ text: ptxt }].concat(th ? [{ mime: 'image/jpeg', b64: th.toString('base64') }] : []), json: true, timeoutMs: 60000 });
    cost = AI.costMc('fast', (r && r.usage) || {});
  } catch (e) { logger.warn('edb-mail: fix ai failed', { reason: why(e) }); return humOut(db, mref, m, cur, 'ai', t, now); }
  if (!orig) await xAdd(db, now, cost).catch(() => {});
  const P = orig ? { intent: 'edit', ops: [{ op: 'img.orig', d: -1 }], q: [], no: [], noRaw: [] } : FX.parseOps(r && r.text, { nd: spec.ds.length, natt: atts.length, txt: ptxt });
  if (P.intent === 'needImg' && m.pv.st === 'img') return humOut(db, mref, m, cur, 'img2', t, now); // בקשת תמונה שנייה ברצף, עדיין בלי קובץ – לנציג
  if (P.intent === 'needImg') {
    const s2 = await thrSend(db, m, FX.imgText(sig, cfg), null, true, now, mref, { cfg, q: o.q });
    if (!s2.sent) return humOut(db, mref, m, cur, 'img', t, now);
    await mref.update({ pv: Object.assign({}, cur, { st: 'img', at: now, ans: t.txt, ansAt: now, mid: s2.mid, mids: (Array.isArray(cur.mids) ? cur.mids : []).concat([s2.mid]).slice(-10) }) });
    await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmImg', ''));
    return 'img';
  }
  if (P.intent === 'other' && t.q && t.q.pre && !t.q.miss) { // 11.12.2026: רק שאלות, וגיטי ענתה על כולן (replyIn שולח את התשובות) – הטיוטה נשארת לאישור, בלי "העברנו לנציג"
    await mref.update({ pv: Object.assign({}, cur, { ans: t.txt, ansAt: now }) });
    await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmFixQa', ''));
    return 'fix-qa';
  }
  // 11.12.2026 (בעל העסק): לא ברור → מייל אחד עם כל השאלות (הטיוטה נשארת כמו שהיא, ממתינה); אחרי FX.TK_ROUNDS סבבים – לנציג; אף בקשה לא ניתנת לביצוע – לנציג
  // גיטי כבויה – כמו קודם: בלי סבבי שאלות ובלי "הבנתי, מבצעת" (שאלות → לנציג כ-unclear)
  const r0 = o.tk ? o.tk.r : 0, stp0 = FX.tkStep(P, r0), stp = !cfg.on && (stp0 === 'ask' || stp0 === 'hum') ? 'unclear' : stp0;
  if (stp === 'hum') return humOut(db, mref, m, cur, 'tk', t, now);
  if (stp === 'ask') {
    await mref.update({ pv: Object.assign({}, cur, { ans: t.txt, ansAt: now }) });
    return tkAsk(db, mref, m, P.q, { src: 'fix', req: o.tk ? o.tk.req : String(t.full || '').slice(0, 1500), qa: o.tk ? o.tk.qa : [], r: r0 }, o);
  }
  if (stp === 'none') return humOut(db, mref, m, cur, 'no', t, now);
  if (stp === 'unclear') return humOut(db, mref, m, cur, 'unclear', t, now);
  if (P.intent !== 'edit') return humOut(db, mref, m, cur, P.why || P.intent, t, now);
  const kp = keepPv(cur), need = new Set(P.ops.flatMap((op) => (op.op === 'img.use' ? [op.att] : op.op === 'cg' && op.att ? op.att : []))), att = [];
  let xn = AIM.xBase(kp, aim0); // תיקון בודק: גם אחרי קובצי AI שרשומים ב-aim
  // 11.12.2026 (בעל העסק): עריכות AI של התמונה – קודם (aiRun; כל עריכה שנכשלה – רק היא לא בוצעה), ואז שאר הפעולות
  const aiOps = P.ops.filter((op) => op.op === 'img.ai'), rest = P.ops.filter((op) => op.op !== 'img.ai');
  const R = aiOps.length ? await aiRun(db, mref, spec, aiOps, { o, now, cfg, xn, aim: aim0, bucket, mid: mref.id, bud: { n: 0, t0: o.aiT0 || now0 } }) : null;
  if (R) xn = R.xn;
  const okN = R ? R.ok.length : 0, noAll = FX.noCust(P).concat(R ? R.no : []), noRaw = (P.noRaw || []).concat(R ? R.no : []), aiWhy = R ? R.why : [];
  for (let i = 0; i < atts.length; i++) {
    if (!need.has(i) || !c || xn >= J.X_MAX) { att.push(null); continue; }
    const sv = await attSave(c, x.gid, atts[i], bucket, mref.id, xn);
    if (sv) xn++;
    att.push(sv);
  }
  kp.xn = xn;
  if (aiOps.length && !okN && !rest.length) { // אף עריכה לא בוצעה ואין שום דבר אחר – לנציג, עם הסיבה ב"לטיפול"
    await mref.update({ 'pv.xn': xn }).catch(() => {});
    await todo(db, mref, 'aiimg', now, { txt: aiWhy.concat(P.noRaw || []).join(' | '), nomail: true });
    return humOut(db, mref, m, Object.assign(cur, { xn }), 'aiimg', t, now);
  }
  let A = rest.length ? FX.applyOps(R ? R.spec : spec, rest, att, Object.assign({}, aim0, R ? R.aim : {})) : { spec: J.specNorm(R.spec) };
  if (A.err === 'same' && okN) A = { spec: J.specNorm(R.spec) };
  if (A.err) { await mref.update({ 'pv.xn': xn }).catch(() => {}); return humOut(db, mref, m, Object.assign(cur, { xn }), 'apply:' + A.err, t, now); }
  let pg;
  try { pg = await specAlb(db, bucket, A.spec, specSrc(bucket, mref.id, A.spec), pvName(m), 'ai', now); } catch (e) { logger.warn('edb-mail: fix render failed', { reason: why(e) }); return humOut(db, mref, m, Object.assign(cur, { xn }), 'render', t, now); }
  // תיקון בודק: הגרסה לא נשמרה – הדפים החדשים נמחקים והבקשה עוברת לנציג. העדכון בסוף – בטרנזקציה, רק אם הנעילה עדיין שלנו (st fix, at = now)
  const chg = FX.chgText((R ? R.ok : []).concat(rest), A.spec);
  const part = async () => { if (noRaw.length) await todo(db, mref, aiWhy.length ? 'aiimg' : 'part', now, { txt: (aiWhy.length ? aiWhy.concat(P.noRaw) : noRaw).join(' | '), nomail: true }); }; // 11.12.2026: מה שלא בוצע – לצוות (בלי מייל נפרד; הפירוט המלא – noRaw); עריכת AI – עם הסיבה
  let rv;
  try { rv = await (o.revAdd || revAdd)(mref, kp, { spec: A.spec, by: 'ai', at: now, src: 'fix', ops: P.ops, cost, from: cur.rv }); } catch (e) {
    logger.warn('edb-mail: fix rev failed', { reason: why(e) }); await albDel(db, bucket, pg.alb); return humOut(db, mref, m, Object.assign(cur, { xn }), 'rev', t, now);
  }
  kp.rn = rv; kp.ft = cur.ft;
  const oldA = pvAlbs(cur).filter((a) => !pg.alb.includes(a));
  const ours = (p) => !!p && p.st === 'fix' && p.at === now;
  const lost = async () => { await albDel(db, bucket, pg.alb); await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmFixLost', 'v' + rv)); return 'fix-lost'; };
  if (!(await autoFor(db, m.from))) { // החלטה 7: הסימון של העסק כבוי – טיוטה שממתינה ל"שלח" באפליקציה (עובד / מנהל)
    if (!(await claim(db, mref, 'pv', ours, Object.assign(kp, { st: 'fixd', n: cur.n, alb: pg.alb, old: [], by: 'ai', at: now, mid: cur.mid, mids: Array.isArray(cur.mids) ? cur.mids : [], rv: cur.rv, drv: rv, chg, ans: t.txt, ansAt: now }, cur.hm ? { hm: true } : {})))) return lost();
    await albDel(db, bucket, oldA);
    await part();
    await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmFixD', 'v' + rv));
    await draftNote(db, mref.id, m, now, o, ['דף אכיל מהמייל – תיקון לבדיקה', 'הלקוח ביקש שינוי, והמערכת הכינה טיוטה מתוקנת. פתחו את "דף אכיל מהמייל", בדקו ולחצו "שלח".']);
    return 'fixd';
  }
  if (!ours((await mref.get()).get('pv'))) return lost(); // לפני השליחה ללקוחה
  const went = GO_SEP && cfg.on && FX.goNeed(P, r0) ? await goSend(db, mref, o.q, now) : false; // 13.12.2026: מייל אחד // 11.12.2026: "הבנתי, מבצעת" (אחרי הציור והשמירה) – ואחריו התצוגה המתוקנת
  const add3 = [FX.noLine(noAll, cfg), lowQ(A.spec) ? EM.tplText(cfg, 'lowq', {}) : ''].filter(Boolean).join('\n');
  const s3 = await thrSend(db, m, FX.fixText(pg.jpg.length, chg, ft.length + 1, sig, cfg, add3), pg.jpg.map((b, i) => ({ fn: 'page-' + (i + 1) + '.jpg', mime: 'image/jpeg', buf: b })), true, now, mref, { cfg, q: o.q });
  if (!s3.sent) {
    await albDel(db, bucket, pg.alb);
    await mref.update({ pv: Object.assign({}, cur, kp, { st: cur.st, why: s3.no, at: now }) });
    await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmFixNo', s3.no));
    await note(db, mref.id, 'fixno' + now, 'הלקוחה ביקשה שינוי בטיוטת הדף האכיל, והתיקון לא נשלח (' + (PV_ERR[s3.no] || s3.no) + '): "' + (t.txt || '').slice(0, 200) + '".', now);
    if (went) await todo(db, mref, 'go', now, { txt: 'התצוגה המתוקנת לא נשלחה (' + s3.no + ')', nomail: true }); // נשלח "הבנתי, מבצעת" – ההבטחה מגיעה לצוות
    return 'fix-' + s3.no;
  }
  if (!(await claim(db, mref, 'pv', ours, Object.assign(kp, { st: 'sent', n: cur.n + 1, alb: pg.alb, old: [], by: 'ai', at: now, sentAt: now, mid: s3.mid, mids: (Array.isArray(cur.mids) ? cur.mids : []).concat([s3.mid]).slice(-10), h: null, cur: null, rv, ans: t.txt, ansAt: now }, cur.hm ? { hm: true } : {})))) return lost(); // המייל כבר נשלח – רק רישום (נדיר: הנעילה פגה באמצע)
  await albDel(db, bucket, oldA);
  await part();
  await db.collection('sec_log').doc().set(fixLog(mref.id, 'edbmFix', 'v' + rv));
  await cliSent(db, m.from, 'ai', now).catch(() => null);
  return 'fixed';
}
async function replyIn(id, o) {
  const db = T.tdb(), now = o.now || Date.now(), ref = inRef(db, id);
  const x = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const v = s.data();
    if (v.ch !== 'mail' || !(v.edb === 'rq' || (v.edb === 'rwork' && now - (Number(v.edbAt) || 0) > LEASE))) return null;
    tx.update(ref, { edb: 'rwork', edbAt: now });
    return v;
  });
  if (!x) return { skip: 'taken' };
  const fin = (st, extra) => ref.update({ edb: st, edbAt: now }).then(() => Object.assign({ edb: st }, extra || {}));
  try {
    if (!MID_RE.test(String(x.edbR || ''))) return fin('bad');
    const mref = db.doc('edbm/' + x.edbR), ms = await mref.get();
    if (!ms.exists) return fin('gone');
    // הסיווג – על כל התשובה אחרי הסרת הציטוט (cleanText, עד 1000 תווים; ארוכה מ-REPLY_MAX – הערה). לשמירה – 300 תווים. מייל גדול / חתוך – לא אישור
    // 9.12.2026: מייל גדול – גוף הטקסט המלא (לא התקציר), וקבצים בתשובה – נבדקים (thrFiles). נכשל – כמו קודם (התקציר, ומייל גדול = לא אישור)
    const flg = Array.isArray(x.flags) ? x.flags : [], big = flg.includes('big');
    let text = x.text || '', p = null, c = null;
    if ((big || flg.includes('file')) && typeof x.box === 'string' && typeof x.gid === 'string') {
      try { c = (await boxC(db, x.box)).c; p = G.parseMsg(await c.full(x.gid)); if (p && big && p.text) text = p.text; } catch (e) { if (!gone404(e)) logger.warn('edb-mail: reply full failed', { reason: why(e) }); p = null; }
    }
    const d = ms.data(), full = EM.cleanText(text, x.subj), txt = full.slice(0, 300), long = full.length > EM.REPLY_MAX || flg.includes('cut') || (big && !(p && p.text));
    const bot = x.st === 'sus' || BOT_HW.includes(x.hw);
    const same = !!x.from && G.addrOf(x.from) === d.from && x.auth === true && d.ua !== true && x.thr === d.thr && d.st === 'new';
    // 9.12.2026: היסטוריית השיחה לכל קריאה למודל בתשובה הזו – כל השרשור מ-Gmail, קריאה אחת (נכשל – hx השמור); והתשובה נרשמת ב-hx (גיבוי)
    if (!bot) {
      d.hxp = await thrHx(db, c, d, x);
      const na = p ? (p.att || []).length + (p.xatt || []).length : 0;
      await hxAdd(db, mref, 'c', (full + (na ? '\n[' + na + ' קבצים מצורפים]' : '')).trim(), now);
    }
    let fr = '';
    if (p && c && !bot && d.st === 'new' && ((p.att || []).length || (p.xatt || []).length)) { try { fr = await thrFiles(db, mref, d, x, c, p, full, same, o, now); } catch (e) { logger.warn('edb-mail: thread files failed', { reason: why(e) }); fr = 'err'; } }
    let r = 'none';
    const cfg = await gCfg(db); // שלב ד': נציג אנושי, מחיר, "להדפיס?", שאלה כללית – לפני הזרימה הקיימת
    // 11.12.2026: Q – בלוק התשובות לשאלות של ההודעה הזו (נכנס בראש ההודעה הראשונה שיוצאת; לא יצאה – נשלח לבד בסוף)
    const Q = cfg.on ? qNew() : null, oq = Q ? Object.assign({}, o, { q: Q }) : o, tt = { full, txt, long, bot, q: Q };
    if (cfg.on) r = await gitiReply(db, mref, d, x, tt, same, cfg, oq, now);
    else if (d.tk && TK_WAIT.includes(d.tk.st)) { // 11.12.2026: גיטי כובתה באמצע סבב שאלות – הסבב נסגר; לפני טיוטה – "לטיפול" (בלי מייל), תשובה לטיוטה – הזרימה הרגילה
      await mref.update({ 'tk.st': 'end', 'tk.end': 'off', 'tk.at': now });
      if (d.tk.src !== 'fix' && !d.pv) r = await todo(db, mref, 'tk', now, { txt }); // נשלחה כבר טיוטה – הזרימה הרגילה (pvAns)
    }
    if (r !== 'none') { /* טופל */ } else if (d.ask && d.ask.st === 'sent' && d.plan) r = await askAns(db, mref, d, txt, same && !bot, oq);
    else if (d.pv && PV_WAIT.includes(d.pv.st)) r = await pvAns(db, mref, d, x, tt, same, oq);
    const qa = Q && Q.pre && !Q.used ? await qaSend(db, mref, cfg, Q, now) : '';
    return fin('r-' + r.split('-')[0], Object.assign({ r }, fr ? { fr } : {}, qa ? { qa } : {}));
  } catch (e) {
    logger.warn('edb-mail: reply failed', { reason: why(e) });
    await db.collection('sec_log').doc().set(elog('edbmErr', { tgt: id, note: 'r:' + String(why(e)).slice(0, 38) })).catch(() => {});
    // ווצאפ: תשובה של לקוח (גם "מאשר, להדפיס") לא נעלמת – חוזרת לתור, ואחרי TRIES כשלים הצוות והלקוח מקבלים הודעה
    const n = String(id)[0] === 'w' && !(o && o.noRetry) ? (Number(((await ref.get().catch(() => null)) || { get: () => TRIES }).get('edbN')) || 0) + 1 : TRIES;
    if (n < TRIES) { const ok = await ref.update({ edb: 'rq', edbAt: now, edbN: n }).then(() => true, () => false); if (ok) await enqueue(id, now, n, 'r').catch(() => false); return { edb: 'retry' }; }
    await ref.update({ edb: 'err', edbAt: now }).catch(() => {});
    return { edb: 'err' };
  }
}

// ---------- secEdbmPv: "שלח ללקוחה לאישור" / "הטיוטה שונתה" מהאפליקציה – מנהל או עובד עם הרשאת דף אכיל (החלטה 8) ----------
// op 'send' { mid, alb:[edba] } – הדפים כבר באלבום (העלה אותם המשתמש הזה, בשעה האחרונה); השרת מכין תצוגה ושולח לכתובת השולח המקורית בלבד.
// op 'stale' { mid, n } – העובדת שינתה את הטיוטה אחרי השליחה: אישור על הגרסה הישנה לא ידפיס
// 7.12.2026, שלב ב: op 'mail' { to, alb, h?, nm? } – מייל חדש לכתובת שהעובד הקליד (אימות קפדני – EM.normTo), ופריט edbm חדש (src 'app') למעקב אחרי האישור.
//   op 'auto' { to, on } – on true: "לשלוח לבד בפעם הבאה" (רק מי ששלח ללקוח הזה ב-15 הדקות האחרונות, וכתובת של אדם); on false: מנהל – תמיד (ביטול "לבד");
//   עובד – רק תשובה "לא" לשאלה (אותם תנאים, והלקוח לא "לבד"). send / mail: הגבלת קצב לכל משתמש (USER_HOUR בשעה) + מכסת היוצאים היומית של העסק.
//   send / mail מחזירים גם auto (הלקוח "לבד") ו-ask (לשאול "לבד בפעם הבאה?")
const PV_ERR = { stop: '"עצור הכל" פעיל – לא נשלח', box: 'תיבת המייל של העסק לא מחוברת', to: 'אין כתובת של הלקוחה במייל המקורי', out: 'הגעתם למכסת המיילים היוצאים להיום', gmail: 'השליחה נכשלה (Gmail). נסו שוב.', wa: 'השליחה לווצאפ נכשלה. נסו שוב.', window: 'עברו 24 שעות מההודעה האחרונה של הלקוח בווצאפ. אפשר להתקשר אליו.', render: 'הכנת התצוגה נכשלה', 'bad-alb': 'דפי הטיוטה לא נמצאו', busy: 'הטיוטה כבר נשלחה או נשלחת עכשיו', rate: 'יותר מדי שליחות בשעה האחרונה. נסו שוב מאוחר יותר.', day: 'הגעת למכסת השליחות ללקוחות להיום.', new: 'הגעת למכסת השליחות לכתובות חדשות להיום.' };
// שלב ג': op 'dsend' { mid } – "שלח" לטיוטה שהשרת הכין (draft) או לתיקון שממתין לאישור (fixd): הדפים שכבר באלבום נשלחים כמו שהם, והגרסה (drv) נהיית הגרסה שנשלחה.
//   op 'back' { mid, rv } – מנהל: "חזרה לגרסה ושליחה" – המפרט של rev/{rv} מצויר מחדש ונשלח כגרסה חדשה (היומן לא נמחק). op 'auto' { biz: true, on, to? } – הסימון של העסק
//   "שליחה לבד ללקוחות": הדלקה – מנהל, או עובד מיד אחרי ששלח ללקוח (to); כיבוי – מנהל בלבד (עובד – רק תשובה "לא" לשאלה, כשהסימון כבוי). נרשם ביומן מי ומתי.
//   send / mail – job { id, spec } (שלב ג', אופציונלי): מפרט העבודה + התמונות שהועלו (jobIn). מחזירים גם bask – לשאול "לשלוח לבד לכל הלקוחות מעכשיו?"
//   (החלטה 7) – רק כל עוד הסימון כבוי ולא נענה. מנהל-על שאינו מנהל / עובד בעסק – לא שולח ללקוחות של העסק (not-member)
const isMember = (who) => !!((who.admin && who.admin.exists) || (who.staff && who.staff.exists && who.staff.get('active') === true));
async function bAsk(db, a) { const b = await bizAuto(db); return !EW().isWa(a) && b.on !== true && b.dec !== true && !EM.botAddr(a); }
async function pvOp(request, o0) {
  const tst = process.env.FUNCTIONS_EMULATOR === 'true' && o0 && typeof o0.ai === 'function' ? { ai: o0.ai } : {}; // בבדיקות בלבד: מודל מדומה (בדיקת הפרטיות)
  const input = R.inputObject(request);
  const who = await R.requireStaff(request, { feature: 'secretary' });
  if (input.op === 'cfg') return cfgOp(input, who); // שלב ד': הגדרות גיטי – מנהל / מנהל-על (גם מנהל-על שאינו חבר בעסק)
  if (!isMember(who)) throw new HttpsError('permission-denied', 'רק מנהל או עובד של העסק יכולים לשלוח ללקוחות של העסק', { reason: 'not-member' });
  if (!R.hasPerm(who, 'edb')) throw new HttpsError('permission-denied', 'אין לך הרשאה לדף אכיל', { reason: 'no-perm' });
  if (input.op === 'knok') return knOkOp(input, who); // "בכל פעם – לענות לבד?" (מנהל / עובד עם edb – כמו rep)
  const op = ['send', 'ver', 'mail', 'auto', 'dsend', 'back', 'rep', 'print', 'resume', 'knsend', 'okm'].includes(input.op) ? input.op : '';
  if (op === 'mail' || op === 'auto') return op === 'mail' ? mailOp(input, who) : autoOp(input, who);
  const mid = String(input.mid || '');
  if (!op || !MID_RE.test(mid)) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const db = T.tdb(), now = Date.now(), mref = db.doc('edbm/' + mid), s = await mref.get();
  if (!s.exists || s.get('st') !== 'new') throw new HttpsError('failed-precondition', 'הפריט כבר טופל או נמחק', { reason: 'gone' });
  // 'ver' – כל שמירה של עבודה שמקורה בפריט הזה (מכל טלפון): h = חתימת הטיוטה. שונה ממה שנשלח → stale (אישור ישן לא ידפיס).
  //   base – פתיחה ראשונה של הטיוטה המוכנה בלי שינוי: כשהשרת שלח לבד (אין h) – זו הגרסה שנשלחה
  if (op === 'ver') {
    const h = String(input.h || '');
    if (!/^[0-9]{1,12}$/.test(h)) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
    let st = '';
    await claim(db, mref, 'pv', (pv) => !!pv && pv.st === 'sent', (pv) => {
      if (pv.h == null && input.base === true) { st = 'sent'; return Object.assign({}, pv, { h, cur: h }); }
      if (pv.h != null && h === pv.h) { st = 'sent'; return Object.assign({}, pv, { cur: h }); }
      if (pv.h != null && input.base === true) { st = 'sent'; return pv; } // פתיחה מחדש של הטיוטה המוכנה – לא שינוי
      st = 'stale'; return Object.assign({}, pv, { st: 'stale', cur: h, staleBy: who.uid, staleAt: now });
    });
    if (st === 'stale') await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmStale', { tgt: mid }), { ch: 'mail' }));
    return { ok: true, st: st || ((s.get('pv') || {}).st || '') };
  }
  if (op === 'dsend' || op === 'back') return draftOp(op, input, who, db, mref, s, now);
  // 14.12.2026 (בעל העסק): הדפיסו לבד ("פתח להדפסה") ולוחצים "טופל" – הודעת "הודפס בהצלחה" ללקוחה לפני הסימון. פעם אחת (נעילה okm)
  if (op === 'okm') {
    const cfg = await gCfg(db);
    const m = await claim(db, mref, 'okm', (v) => !v || v.st === 'err', { st: 'sending', at: now });
    if (!m) return { ok: true, okm: 'taken' };
    const r = await thrSend(db, m, EM.okText(cfg, now), null, false, now, mref);
    await mref.update({ okm: r.sent ? { st: 'sent', at: now, by: who.uid } : { st: 'err', why: r.no, at: now } });
    await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', r.sent ? 'edbmOkRep' : 'edbmOkNo', { tgt: mref.id, note: r.sent ? '' : r.no }), { ch: 'mail' }));
    if (!r.sent) throw new HttpsError('unavailable', PV_ERR[r.no] || 'השליחה נכשלה', { reason: r.no });
    return { ok: true, okm: 'sent' };
  }
  if (op === 'rep' || op === 'print' || op === 'resume') return todoOp(op, input, who, db, mref, s, now, tst);
  if (op === 'knsend') return knSendOp(input, who, db, mref, s, now);
  const alb = Array.isArray(input.alb) ? input.alb : [];
  if (!alb.length || alb.length > PV_MAX || !alb.every((a) => typeof a === 'string' && ALB_RE.test(a)) || new Set(alb).size !== alb.length) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const as = await db.getAll(...alb.map((a) => db.doc('edba/' + a)));
  if (!as.every((a) => a.exists && a.get('st') === 'ok' && a.get('by') === who.uid && Number(a.get('at')) > now - 3600e3)) throw new HttpsError('failed-precondition', PV_ERR['bad-alb'], { reason: 'bad-alb' });
  const pv0 = s.get('pv') || {}; // לחיצה כפולה (אותם דפים) – מייל אחד
  if (pv0.st === 'sent' && Array.isArray(pv0.alb) && pv0.alb.length === alb.length && pv0.alb.every((a, i) => a === alb[i])) return { ok: true, n: pv0.n || 1, already: true };
  const fq = await userTake(db, who.uid, now, !(await cliGet(db, s.get('from') || '')));
  if (fq) throw rateErr(fq);
  const bkt = testBkt(), make = albJpg(bucketOf(bkt), alb);
  const job = jobOk(input.job) ? (m, kp) => jobIn(db, bucketOf(bkt), mid, input.job, who.uid, now, kp) : null;
  const r = await pvGo(db, mref, { auto: false, by: who.uid, now, bucket: bkt, make, job, h: /^[0-9]{1,12}$/.test(String(input.h || '')) ? String(input.h) : null });
  if (r !== 'sent') throw new HttpsError(r === 'busy' ? 'failed-precondition' : 'unavailable', PV_ERR[r] || 'השליחה נכשלה', { reason: r });
  const v = (await mref.get()).get('pv') || {}, from = s.get('from') || '';
  const c = await cliSent(db, from, who.uid, now).catch(() => null);
  return { ok: true, n: v.n || 1, v: v.rv || 0, auto: await autoFor(db, from, c), ask: askAuto(c, from), bask: await bAsk(db, from) };
}
// dsend / back (ראו למעלה)
async function draftOp(op, input, who, db, mref, s, now) {
  const pv = s.get('pv') || {}, bkt = testBkt(), bucket = bucketOf(bkt), mid = mref.id;
  let o;
  if (op === 'dsend') {
    const alb = (Array.isArray(pv.alb) ? pv.alb : []).filter((a) => typeof a === 'string' && ALB_RE.test(a)).slice(0, PV_MAX);
    if (!['draft', 'fixd'].includes(pv.st) || !alb.length) throw new HttpsError('failed-precondition', 'אין טיוטה שממתינה לשליחה', { reason: 'state' });
    const fx = pv.st === 'fixd', same = (p) => p.st === pv.st && p.drv === pv.drv && Array.isArray(p.alb) && p.alb.length === pv.alb.length && p.alb.every((a, i) => a === pv.alb[i]);
    o = { want: same, make: async () => albJpg(bucket, alb)(), keepAlb: true, rv: Number.isInteger(pv.drv) ? pv.drv : 0, text: fx ? await (async () => { const cf = await gCfg(db); return FX.fixText(alb.length, typeof pv.chg === 'string' ? pv.chg.slice(0, 1500) : '', (Array.isArray(pv.ft) ? pv.ft.length : 0), EM.sigOf(cf), cf); })() : null };
  } else {
    if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול לחזור לגרסה קודמת', { reason: 'no-perm' });
    const rv = Number(input.rv);
    if (!Number.isInteger(rv) || rv < 1 || rv > 9999) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
    const rd = await mref.collection('rev').doc(String(rv)).get(), spec = rd.exists ? J.specNorm(rd.get('spec')) : null;
    if (!spec) throw new HttpsError('failed-precondition', 'הגרסה לא נמצאה', { reason: 'no-rev' });
    o = { make: (m) => specAlb(db, bucket, spec, specSrc(bucket, mid, spec), pvName(m), who.uid, now), src: 'back', rev: { from: rv } };
  }
  const fq = await userTake(db, who.uid, now, false);
  if (fq) throw rateErr(fq);
  const r = await pvGo(db, mref, Object.assign({ auto: false, by: who.uid, now, bucket: bkt }, o));
  if (r !== 'sent') throw new HttpsError(r === 'busy' ? 'failed-precondition' : 'unavailable', PV_ERR[r] || 'השליחה נכשלה', { reason: r });
  const v = (await mref.get()).get('pv') || {}, from = s.get('from') || '';
  const c = await cliSent(db, from, who.uid, now).catch(() => null);
  return { ok: true, n: v.n || 1, v: v.rv || 0, auto: await autoFor(db, from, c), bask: await bAsk(db, from) };
}
// ---------- שלב ד': הגדרות גיטי וחלון "לטיפול" ----------
// op 'cfg' – בלי cfg: ההגדרות בפועל (כולל ברירות המחדל של לארג' פעמי); עם cfg: שמירה (EM.cfgIn – בדיקה קפדנית) ב-edbc/_cfg. מנהל / מנהל-על בלבד
// 9.12.2026: גם הנוסחים – op 'cfg' { tpl } (בלי cfg): שמירה של הנוסחים בלבד (EM.tplIn – בדיקה קפדנית; המפה כולה מוחלפת – מפתח שחסר = ברירת המחדל).
//   שמירת ההגדרות (cfg בלי tpl) לא נוגעת בנוסחים השמורים. התשובה כוללת tpl (הרשימה למסך "נוסחי הודעות") ו-ex (דוגמאות לתצוגה המקדימה)
const TPL_ERR = { key: 'נוסח לא מוכר', type: 'נוסח לא תקין', len: 'הנוסח ארוך מדי', var: 'יש בנוסח משתנה לא מוכר או סוגריים מסולסלים. אפשר להשתמש רק במשתנים שברשימה', req: 'חסר בנוסח משתנה חובה' };
const tplErr = (r) => (EM.TPL[r.k] ? '"' + EM.TPL[r.k].n + '": ' : '') + (TPL_ERR[r.err] || 'הנוסח לא תקין') + (r.err === 'req' && EM.TPL[r.k] ? ' (' + EM.TPL[r.k].req.map((n) => '{' + n + '}').join(', ') + ')' : '');
async function cfgOp(input, who) {
  if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול לשנות את ההגדרות של גיטי', { reason: 'no-perm' });
  const db = T.tdb(), now = Date.now(), ref = db.doc('edbc/_cfg');
  const res = (c) => ({ ok: true, cfg: c, lp: isLP(), tpl: EM.tplDef(c), ex: EM.TPL_EX });
  if (input.cfg === undefined && input.tpl === undefined) return res(await gCfg(db));
  if (input.cfg === undefined) {
    const t = EM.tplIn(input.tpl);
    if (t.err) throw new HttpsError('invalid-argument', tplErr(t), { reason: 'bad-tpl', k: t.k });
    const s = await ref.get(), up = { tpl: t.tpl, tplBy: who.uid, tplAt: now };
    if (s.exists) await ref.update(up); else await ref.set(up);
    await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'mgr', 'edbTpl', { tgt: 'cfg', note: Object.keys(t.tpl).join(',').slice(0, 40) }), { ch: 'mail' }));
    return res(await gCfg(db));
  }
  const v = EM.cfgIn(input.cfg);
  if (!v) throw new HttpsError('invalid-argument', 'ההגדרות לא תקינות (שעות בפורמט 10:00-22:00, מחיר מספר, נוסחים לפי הרשימה)', { reason: 'bad-input' });
  const s0 = await ref.get(), p0 = s0.exists ? s0.data() : {}, keep = {};
  if (v.tpl === undefined) for (const k of ['tpl', 'tplBy', 'tplAt']) if (p0[k] !== undefined) keep[k] = p0[k]; // הנוסחים השמורים נשארים
  if (v.info === undefined && p0.info !== undefined) keep.info = p0.info; // 11.12.2026: גרסת אפליקציה בלי השדה – המידע על העסק נשאר
  if (v.aiDay === undefined && p0.aiDay !== undefined) keep.aiDay = p0.aiDay; // 11.12.2026 (תיקון בודק): גרסת אפליקציה בלי השדה – התקרה של עריכות ה-AI נשארת (גם 0 = כבוי)
  await ref.set(Object.assign({}, v, keep, { by: who.uid, at: now }));
  await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'mgr', v.on ? 'edbCfgOn' : 'edbCfgOff', { tgt: 'cfg' }), { ch: 'mail' }));
  return res(EM.cfgOf(Object.assign({}, v, keep), isLP()));
}
// op 'rep' { mid, text } – מענה של נציג בשרשור, רק לכתובת המקורית (הגבלת קצב לכל משתמש + מכסת היוצאים + "עצור הכל");
// op 'print' { mid } – הצוות מאשר במקום הלקוחה: דפי הטיוטה שבאלבום, ואם אין – דף A4 מלא לכל תמונה. נרשם ביומן;
// op 'resume' { mid } – מנהל: מחזיר את הפריט לגיטי (מבטל "נציג אנושי" ו"לטיפול")
const REP_MAX = 2000, REP_CTRL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g;
const PR_ERR = { pdf: 'יש כאן PDF או תמונה בלי מידות – פתחו להדפסה מהמסך', nostation: 'אין תחנת הדפסה פעילה', busy: 'הפריט כבר נשלח להדפסה', render: 'הכנת הדף נכשלה', lost: 'הפריט השתנה באמצע – נסו שוב', state: 'הטיוטה השתנתה – נסו שוב', stale: 'הטיוטה שונתה – פתחו ושלחו מהעורך' };
async function todoOp(op, input, who, db, mref, s, now, tst) {
  if (op === 'resume') {
    if (who.role !== 'manager') throw new HttpsError('permission-denied', 'רק מנהל יכול להחזיר את הפריט לגיטי', { reason: 'no-perm' });
    await mref.update({ hu: FieldValue.delete(), td: FieldValue.delete(), gn: FieldValue.delete() }); // תיקון בודק: גם מונה ההודעות האוטומטיות מתאפס
    await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'mgr', 'edbmResume', { tgt: mref.id }), { ch: 'mail' }));
    return { ok: true };
  }
  if (op === 'rep') {
    const text = typeof input.text === 'string' ? input.text.replace(/\r\n?/g, '\n').replace(REP_CTRL, '').trim() : '';
    if (!text || text.length > REP_MAX) throw new HttpsError('invalid-argument', 'כתבו תשובה (עד 2000 תווים)', { reason: 'bad-input' });
    const kq = input.kn == null ? null : await knPre(db, input.kn, s.data()); // שלב ד' חלק ב': "לשמור לפעם הבאה" – בדיקה לפני השליחה (נדחה – לא נשלח כלום)
    const fq = await userTake(db, who.uid, now, false);
    if (fq) throw rateErr(fq);
    const r = await thrSend(db, s.data(), text, null, false, now, mref); // mref – רק לרישום בהיסטוריה (auto=false – בלי השער)
    if (!r.sent) throw new HttpsError('unavailable', PV_ERR[r.no] || 'השליחה נכשלה', { reason: r.no });
    await mref.update({ rp: { by: who.uid, at: now, txt: text.slice(0, 300) }, td: FieldValue.delete() });
    await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmRep', { tgt: mref.id }), { ch: 'mail' }));
    if (!kq) return { ok: true };
    let kn = kq.off ? 'off' : 'err';
    if (!kq.off) {
      // שכבה שנייה: בדיקת פרטיות עם AI – רק אחרי אישור מפורש של המודל נשמר (fail-closed). המייל ללקוחה כבר נשלח בכל מקרה
      // החלטת בעל העסק: שם / כתובת / הזמנה מסוימת (מהביטויים או מבדיקת הפרטיות) – לא חוסמים; נשמר עם ok:false ("מבקש אישור")
      const pc = await knPriv(db, kq.text, tst, now);
      const flag = kq.flag || (!pc.ok && EK.ASK_WHY.includes(pc.why) ? pc.why : '');
      if (!pc.ok && !EK.ASK_WHY.includes(pc.why)) kn = 'priv-' + pc.why;
      else try { kn = await knSave(db, kq.text, who, mref.id, now, !flag); if (kn === 'saved' && flag) kn = 'saved-ask'; } catch (e) { logger.warn('edb-mail: kn save failed', { reason: why(e) }); }
      await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmKnSave', { tgt: mref.id, note: kn + (flag ? ':' + flag : '') }), { ch: 'mail' }));
      kq.flag = flag;
    }
    const pw = /^priv-/.test(kn) ? kn.slice(5) : '';
    return Object.assign({ ok: true, kn }, pw ? { knMsg: EK.PRIV_MSG[pw] || EK.PRIV_MSG.err } : kn === 'saved-ask' ? { knMsg: EK.FLAG_MSG[kq.flag] } : {});
  }
  // print
  if (!(await db.doc('edbs/main').get()).exists) throw new HttpsError('failed-precondition', PR_ERR.nostation, { reason: 'nostation' });
  const pv = s.get('pv') || {}, alb = (Array.isArray(pv.alb) ? pv.alb : []).filter((a) => typeof a === 'string' && ALB_RE.test(a)).slice(0, PV_MAX);
  if (['printed', 'done', 'sending', 'fix'].includes(pv.st)) throw new HttpsError('failed-precondition', PR_ERR.busy, { reason: 'busy' });
  if (pv.st === 'stale') throw new HttpsError('failed-precondition', PR_ERR.stale, { reason: 'stale' }); // תיקון בודק: הדפים באלבום כבר לא הגרסה העדכנית
  if (alb.length) {
    const ids = await db.runTransaction(async (tx) => {
      const s2 = await tx.get(mref), p = s2.exists ? s2.get('pv') || {} : {};
      if (!s2.exists || s2.get('st') !== 'new' || p.st !== pv.st || p.at !== pv.at) return null;
      const as = await tx.getAll(...alb.map((a) => db.doc('edba/' + a)));
      if (!as.every((a) => a.exists && a.get('st') === 'ok')) return null;
      const rv = ['draft', 'fixd'].includes(p.st) ? p.drv : p.rv, rs = Number.isInteger(rv) ? await tx.get(mref.collection('rev').doc(String(rv))) : null, sp = rs && rs.exists ? rs.get('spec') || {} : {};
      const sh = Number.isInteger(sp.sheets) && sp.sheets >= 1 && sp.sheets <= J.SHEETS ? sp.sheets : 1;
      const L = alb.flatMap((a) => Array.from({ length: sh }, () => a)), jids = L.map(() => rid());
      L.forEach((a, i) => tx.create(db.doc('edbq/' + jids[i]), { by: who.uid, at: now, st: 'new', n: 1, alb: a, msg: PR_MSG.rep }));
      tx.update(mref, { 'pv.st': 'printed', 'pv.src': 'rep', 'pv.jobs': jids, 'pv.pby': who.uid, 'pv.pAt': now, 'pv.why': FieldValue.delete(), td: FieldValue.delete() });
      return jids;
    });
    if (!ids) throw new HttpsError('failed-precondition', PR_ERR.state, { reason: 'state' });
    await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmPrintRep', { tgt: mref.id, note: String(ids.length) + ':alb' }), { ch: 'mail' }));
    return { ok: true, n: ids.length };
  }
  const r = await directGo(db, mref, null, { bucket: testBkt() }, now, who.uid);
  if (r !== 'direct') throw new HttpsError('failed-precondition', PR_ERR[r] || 'ההדפסה נכשלה', { reason: r });
  return { ok: true };
}
// שלב ד' חלק ב' (D9): "לשמור לפעם הבאה". kn = { q, a } – מה שהנציג ראה וערך. { text } – לשמירה (אחרי בדיקת הפרטיות עם AI – knPriv).
// נדחה במסננים (EK.check: KN.whyNot ב-scope 'cust', שמות העסק / העובדים / הלקוחות / הספקים, שם הלקוחה מהכתובת ומהשם שבמייל) – שגיאה, ושום דבר לא נשלח
// החלטת בעל העסק (8.12.2026): השמירה **לא** תלויה באף מתג – לא בדגל kn של מנהל-העל (sec_cfg/main.kn) ולא במתג של העסק (edbc/_cfg.on): הנציג שומר
//   כרגיל (אחרי המסננים ובדיקת הפרטיות עם AI). המענה ללקוחות מתוך הידע (knAns) עדיין דורש את שלושת המתגים (edbc/_cfg.on, sec_cfg/main.kn, sec_gk/main.off כבוי);
//   כך אפשר ללמוד ולעבור על מה שנשמר ("מה גיטי למדה", מנהל-על) לפני שמדליקים את המענה
async function knPre(db, kn, m) {
  if (!kn || typeof kn !== 'object' || Array.isArray(kn)) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const idxs = (await KL().namesOf(db, {})).all.concat([EK.addrIdx(m.from), KN().nameIdx(String(m.nm || '').split(/\s+/).filter((w) => w.length >= 2).concat([String(m.nm || '')]))]);
  const c = EK.check(kn.q, kn.a, idxs);
  if (c.why) throw new HttpsError('invalid-argument', 'לא נשלח: ' + (EK.WHY[c.why] || 'הנוסח לשמירה לא עבר את הבדיקה') + '. תקנו את הנוסח לשמירה, או בטלו את הסימון "לשמור לפעם הבאה".', { reason: 'kn-' + c.why });
  return { text: c.text, ok: c.ok !== false, flag: c.flag || '' };
}
// בדיקת פרטיות עם AI (שכבה שנייה – הביטויים הקבועים ב-EK.check לא תופסים כל צורה של שם / כתובת / הזמנה מסוימת): קריאה אחת למודל המהיר,
// תחת מונה העלות edbx ותקרתו. { ok: true } – רק כשהמודל החזיר בדיוק {"ok":true}; אחרת { why: name|addr|contact|order|bad|err|cap } – לא שומרים
async function knPriv(db, text, o, now) {
  if (!(await xCap(db, now))) return { why: 'cap' };
  let r = null;
  try { r = await ((o && o.ai) || AI.multi)({ system: EK.PRIV_SYS, parts: [{ text: EK.privUser(text) }], json: true, timeoutMs: 30000 }); } catch (e) { logger.warn('edb-mail: kn privacy check failed', { reason: why(e) }); return { why: 'err' }; }
  await xAdd(db, now, AI.costMc('fast', (r && r.usage) || {})).catch(() => {});
  return EK.parsePriv(r && r.text);
}
// op 'knsend' { mid, id } – "לשלוח את התשובה הזו": התשובה השמורה (פריט לקוחות פעיל, אותו נוסח כמו כשגיטי עונה – EK.ansText) נשלחת בשרשור, רק לכתובת
//   המקורית (הגבלת קצב לכל משתמש, מכסת היוצאים, "עצור הכל"). ask – הפריט "מבקש אישור": לשאול את הנציג "בכל פעם – לענות לבד?" (op knok)
async function knSendOp(input, who, db, mref, s, now) {
  const id = String(input.id || '');
  if (!KN().ID_RE.test(id)) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const ks = await KN().refOf(db, 'kn').get(), it = KN().itemsOf(ks.exists ? ks.data() : null, 'kn').find((i) => i.id === id);
  const qa = it && KN().visibleTo(it, EK.CUST_V, 'kn') ? EK.qaOf(it.text) : null;
  if (!qa) throw new HttpsError('failed-precondition', 'התשובה השמורה כבר לא קיימת או כובתה', { reason: 'kn-gone' });
  const fq = await userTake(db, who.uid, now, false);
  if (fq) throw rateErr(fq);
  const text = EK.ansText(qa.a, await gCfg(db));
  const r = await thrSend(db, s.data(), text, null, false, now, mref); // mref – רק לרישום בהיסטוריה (auto=false – בלי השער)
  if (!r.sent) throw new HttpsError('unavailable', PV_ERR[r.no] || 'השליחה נכשלה', { reason: r.no });
  await mref.update({ rp: { by: who.uid, at: now, txt: text.slice(0, 300) }, kq: { id, at: now, by: who.uid }, td: FieldValue.delete() });
  await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmKnSend', { tgt: mref.id, note: id }), { ch: 'mail' }));
  return { ok: true, ask: it.ok === false };
}
// op 'knok' { id, on } – פריט לקוחות: on true – "עונה לבד" (ok:true), false – "מבקש אישור". מנהל, או עובד עם הרשאת edb (נבדק ב-pvOp). נרשם ביומן מי ומתי
async function knOkOp(input, who) {
  const id = String(input.id || '');
  if (!KN().ID_RE.test(id) || typeof input.on !== 'boolean') throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const db = T.tdb(), now = Date.now();
  let out;
  try { out = await KN().op(db, 'kn', { op: 'auto', id, on: input.on }, { now }); } catch (e) {
    if (e && (e.code === 'not-found' || e.code === 'bad-input')) throw new HttpsError('failed-precondition', 'התשובה השמורה כבר לא קיימת', { reason: 'kn-gone' });
    throw e;
  }
  await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, who.role === 'manager' ? 'mgr' : 'emp', input.on ? 'edbmKnOkOn' : 'edbmKnOkOff', { tgt: id }), { ch: 'mail' }));
  return { ok: true, id, auto: out.auto };
}
// הפריט נשמר במאגר הידע הקיים (sec_kn/main בתוך העסק), בטרנזקציה. 'saved' | 'dup' (אותו נוסח כבר שמור) | 'tomb' (נמחק בעבר – לא נלמד שוב) | 'full' | 'why-<סיבה>'
async function knSave(db, text, who, mid, now, ok) {
  const ref = KN().refOf(db, 'kn');
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref), doc = KN().docOf(s.exists ? s.data() : null, 'kn');
    const b = KN().build({ kind: 'biz', text, tl: [], aud: 'cust', ok: ok === false ? false : undefined, src: { role: who.role === 'manager' ? 'mgr' : 'emp', ch: 'mail', uid: who.uid, mid } }, 'kn', null, now);
    if (b.why) return 'why-' + b.why;
    const r = KN().addItem(doc, b.item, 'kn');
    if (!r.items) return r.dup ? 'dup' : r.tomb ? 'tomb' : 'full';
    tx.set(ref, KN().writeOf(Object.assign({}, doc, { items: r.items }), s.exists ? s.get('items') : null, 'kn'), { merge: true });
    return 'saved';
  });
}
// שלב ג': המפרט מהאפליקציה – job = { id (edbj/{id}), spec }. התמונות: edb_job/{id}/i{n} (העלה המשתמש הזה, בשעה האחרונה; במפרט p = 'u<n>').
//   כל תמונה: חתימת קובץ, פענוח מחדש ב-sharp (סיבוב EXIF, רקע לבן, JPEG 92), SI.inspect על התוצאה, יחס הצדדים כמו במפרט; עד 64 תמונות, 25MB לתמונה, 60MB בסך הכול.
//   מועתקות ל-edb_mail/{mid}/x{k} (kp.xn – הבא בתור). edbj והקבצים הזמניים נמחקים בכל מקרה. כל תקלה – null: השליחה עצמה כבר עברה, ותשובת הלקוח תעבור לנציג
const JOB_N = 16; // תמונות לעבודה (כמו n ≤ 16 בחוקים)
const JOB_RE = /^[A-Za-z0-9_-]{8,40}$/, JOB_TOT = 60 * 1024 * 1024, JOB_LEN = 200000;
const jobOk = (j) => !!j && typeof j === 'object' && JOB_RE.test(String(j.id || '')) && !!j.spec && typeof j.spec === 'object' && !Array.isArray(j.spec) && JSON.stringify(j.spec).length <= JOB_LEN;
async function jobIn(db, bucket, mid, job, uid, now, kp) {
  const jr = db.doc('edbj/' + job.id), pre = ((T.scope() || {}).prefix || '') + 'edb_job/' + job.id + '/';
  const fin = async (v, wy) => {
    await bucket.deleteFiles({ prefix: pre }).catch(() => {}); await jr.delete().catch(() => {});
    if (!v) await db.collection('sec_log').doc().set(Object.assign(C.logData(uid, 'emp', 'edbmJobNo', { tgt: mid, note: String(wy || '').slice(0, 30) }), { ch: 'mail' })).catch(() => {});
    return v;
  };
  const js = await jr.get();
  if (!js.exists || js.get('by') !== uid || !(Number(js.get('at')) > now - 3600e3)) return fin(null, 'doc');
  const nUp = Number(js.get('n')) || 0, imgs = Array.isArray(job.spec.imgs) ? job.spec.imgs : null;
  if (!imgs || imgs.length > J.IMG_MAX || !(nUp >= 1 && nUp <= JOB_N)) return fin(null, 'imgs');
  const used = [...new Set(imgs.filter((m) => m && typeof m === 'object').map((m) => m.p))];
  if (!used.length || !used.every((p) => typeof p === 'string' && /^u[0-9]{1,2}$/.test(p) && +p.slice(1) < nUp)) return fin(null, 'refs');
  const xn = AIM.xBase(kp, (await db.doc('edbm/' + mid).get()).get('aim')); // 11.12.2026 (תיקון בודק): גם אחרי קובצי AI שרשומים ב-aim
  if (xn + used.length > J.X_MAX) return fin(null, 'x-max');
  const map = Object.fromEntries(used.map((p, i) => [p, 'x' + (xn + i)]));
  // תיקון בודק: מידות התמונה במפרט – עד C.CAP (4000, כמו באפליקציה), כדי שהציור בשרת לא יפענח תמונה ענקית
  const capWh = (m) => (Number.isInteger(m.w) && Number.isInteger(m.h) && m.w > 0 && m.h > 0 ? J.C.fitCap(m.w, m.h, J.C.CAP) : {});
  const spec = J.specNorm(Object.assign({}, job.spec, { imgs: imgs.map((m) => (m && typeof m === 'object' && map[m.p] ? Object.assign({}, m, { p: map[m.p] }, capWh(m)) : null)) }));
  if (!spec) return fin(null, 'spec');
  let tot = 0;
  for (const p of used) {
    let buf;
    try { buf = (await bucket.file(pre + 'i' + p.slice(1)).download())[0]; } catch (e) { return fin(null, 'dl'); }
    tot += buf.length;
    if (buf.length > EM.BIG_MAX || tot > JOB_TOT || !EM.imgMagic(buf)) return fin(null, 'file');
    let out;
    try { out = await sharp()(buf, LIM).autoOrient().flatten({ background: '#ffffff' }).jpeg({ quality: 92 }).toBuffer({ resolveWithObject: true }); } catch (e) { return fin(null, 'decode'); }
    const chk = out.data.length <= EM.FILE_MAX ? SI.inspect(out.data) : { ok: true, mime: 'image/jpeg' }, m = spec.imgs.find((x) => x && x.p === map[p]);
    if (!chk.ok || chk.mime !== 'image/jpeg' || !m || Math.abs(out.info.width / out.info.height - m.w / m.h) > 0.02 * (m.w / m.h)) return fin(null, 'img');
    await bucket.file(specPath(mid, map[p])).save(out.data, { contentType: 'image/jpeg', resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
  }
  kp.xn = xn + used.length;
  return fin(spec);
}
const testBkt = () => (process.env.FUNCTIONS_EMULATOR === 'true' ? process.env.SEC_EDBM_TEST_BUCKET || undefined : undefined);
// הדפים מהאלבום (העלה אותם המשתמש) → תצוגות JPEG למייל
const albJpg = (bucket, alb) => async () => {
  const jpg = [];
  for (const a of alb) {
    let b;
    try { b = (await bucket.file(albPath(a, 'page.png')).download())[0]; } catch (e) { throw Object.assign(new Error('alb'), { code: 'bad-alb' }); }
    jpg.push(await sharp()(b, LIM).resize({ width: 1000 }).flatten({ background: '#ffffff' }).jpeg({ quality: 72 }).toBuffer());
  }
  return { alb: alb.slice(), jpg };
};
// דפי אלבום תקינים שהמשתמש עצמו העלה בשעה האחרונה (כמו ב-send)
async function albMine(db, alb, uid, now) {
  if (!Array.isArray(alb) || !alb.length || alb.length > PV_MAX || !alb.every((a) => typeof a === 'string' && ALB_RE.test(a)) || new Set(alb).size !== alb.length) throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const as = await db.getAll(...alb.map((a) => db.doc('edba/' + a)));
  if (!as.every((a) => a.exists && a.get('st') === 'ok' && a.get('by') === uid && Number(a.get('at')) > now - 3600e3)) throw new HttpsError('failed-precondition', PV_ERR['bad-alb'], { reason: 'bad-alb' });
}
const badTo = () => new HttpsError('invalid-argument', 'כתובת המייל לא תקינה. כתבו כתובת אחת בלבד, למשל name@example.com', { reason: 'bad-to' });
// op 'mail': פריט edbm חדש (מזהה קבוע לפי המשתמש והדפים – לחיצה כפולה = מייל אחד), נשלח מייל, והפריט מתעדכן (thr / gm / box – כדי שתשובת הלקוח תזוהה בשרשור).
// השליחה נכשלה – הפריט והדפים נמחקים. הכתובת – רק מה שהעובד הקליד (לא מ-Reply-To ולא מתוך מלל של מייל)
async function mailOp(input, who) {
  const to = typeof input.to === 'string' ? EM.normTo(input.to) : '';
  if (!to || G.addrOf(to) !== to) throw badTo(); // גם מול addrOf של mime – כתובת שתיפסל שם לא לוקחת מכסה
  const db = T.tdb(), now = Date.now(), alb = Array.isArray(input.alb) ? input.alb : [];
  await albMine(db, alb, who.uid, now);
  const h = /^[0-9]{1,12}$/.test(String(input.h || '')) ? String(input.h) : null;
  const mid = 'm' + crypto.createHash('sha256').update(who.uid + '|' + alb.join(','), 'utf8').digest('hex').slice(0, 32), mref = db.doc('edbm/' + mid);
  const ex = await mref.get();
  if (ex.exists) return { ok: true, n: 1, mid, already: true };
  const fq = await userTake(db, who.uid, now, !(await cliGet(db, to)));
  if (fq) throw rateErr(fq);
  const subj = 'דף אכיל – תצוגה לאישור'; // תיקון בודק: שם העבודה (nm) לא נכנס לנושא – בלי קישורים / דומיינים שהוקלדו
  try {
    await mref.create({ from: to, subj, txt: '', at: now, files: [], st: 'new', ua: false, ai: 'ok', gone: false, thr: '', gm: '', box: '', src: 'app', by: who.uid,
      plan: { v: 1, st: 'none', items: [], miss: [], at: now }, pv: { st: 'sending', at: now, by: who.uid } });
  } catch (e) { if (e && e.code === 6) return { ok: true, n: 1, mid, already: true }; throw e; }
  const bucket = bucketOf(testBkt());
  const fail = async (r) => { await mref.delete().catch(() => {}); await albDel(db, bucket, alb); await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmPvNo', { tgt: mid, note: r }), { ch: 'mail' })); return new HttpsError(r === 'bad-alb' ? 'failed-precondition' : 'unavailable', PV_ERR[r] || 'השליחה נכשלה', { reason: r }); };
  let pg;
  try { pg = await albJpg(bucket, alb)(); } catch (e) { throw await fail(e && e.code === 'bad-alb' ? 'bad-alb' : 'render'); }
  const cfm = await gCfg(db), t0 = EM.pvText(pg.jpg.length, EM.sigOf(cfm), cfm), r = await newSend(db, to, subj, t0, pg.jpg.map((b, i) => ({ fn: 'page-' + (i + 1) + '.jpg', mime: 'image/jpeg', buf: b })), now);
  if (!r.sent) throw await fail(r.no);
  // שלב ג': המפרט מהאפליקציה (אם נשלח) – גרסה 1
  const kp = {}, spec = jobOk(input.job) ? await jobIn(db, bucket, mid, input.job, who.uid, now, kp).catch(() => null) : null;
  const rv = spec ? await revAdd(mref, {}, { spec, by: who.uid, at: now, src: 'send', n: 1 }).catch(() => 0) : 0;
  await mref.update({ thr: r.thr, gm: r.mid, box: r.box, hx: [EM.hxItem('b', t0, now)], pv: Object.assign(kp, { st: 'sent', n: 1, alb: alb.slice(), old: [], by: who.uid, at: now, sentAt: now, mid: r.mid, mids: [r.mid], h, cur: h }, rv ? { rv, rn: rv } : {}) });
  await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, 'emp', 'edbmPv', { tgt: mid, note: String(alb.length) + ':new' + (rv ? ':v' + rv : '') }), { ch: 'mail' }));
  const c = await cliSent(db, to, who.uid, now).catch(() => null);
  return { ok: true, n: 1, mid, v: rv, auto: await autoFor(db, to, c), ask: askAuto(c, to), bask: await bAsk(db, to) };
}
// op 'auto' – בטרנזקציה על רשומת הלקוח
async function autoOp(input, who) {
  if (input.biz === true) return bizOp(input, who);
  const to = typeof input.to === 'string' ? EM.normTo(input.to) : '';
  if (!to) throw badTo();
  if (typeof input.on !== 'boolean') throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const db = T.tdb(), now = Date.now(), ref = cliRef(db, to), mgr = who.role === 'manager';
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return 'no-cli';
    const c = s.data(), mine = c.lastBy === who.uid && now - (Number(c.last) || 0) < AUTO_MIN;
    if (input.on) {
      if (EM.botAddr(to)) return 'bot';
      if (!mine) return 'no-perm';
    } else if (!mgr && !(mine && c.auto !== true)) return 'no-perm';
    tx.set(ref, { auto: input.on, dec: true, autoBy: who.uid, autoAt: now }, { merge: true });
    return 'ok';
  });
  if (r === 'no-perm') throw new HttpsError('permission-denied', input.on ? 'אפשר לאשר "לבד" רק מיד אחרי ששלחתם ללקוח הזה' : 'רק מנהל יכול לבטל שליחה לבד', { reason: 'no-perm' });
  if (r !== 'ok') throw new HttpsError('failed-precondition', r === 'bot' ? 'זו כתובת של מערכת (לא של אדם) – אי אפשר לשלוח אליה לבד' : 'עוד לא נשלח מייל ללקוח הזה', { reason: r });
  await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, mgr ? 'mgr' : 'emp', input.on ? 'edbcAuto' : 'edbcOff', { tgt: EM.cliKey(to).slice(0, 12) }), { ch: 'mail' }));
  return { ok: true, auto: input.on };
}
// שלב ג' (החלטה 7): הסימון של העסק "שליחה לבד ללקוחות" – edbc/_auto { on, dec (נענה), by, at }. ביומן (sec_log): edbAutoOn / edbAutoOff / edbAutoNo + מי
async function bizOp(input, who) {
  if (typeof input.on !== 'boolean') throw new HttpsError('invalid-argument', 'בקשה לא תקינה', { reason: 'bad-input' });
  const db = T.tdb(), now = Date.now(), mgr = who.role === 'manager', to = typeof input.to === 'string' ? EM.normTo(input.to) : '';
  const c = !mgr && to ? await cliGet(db, to) : null, mine = !!c && c.lastBy === who.uid && now - (Number(c.last) || 0) < AUTO_MIN;
  const r = await db.runTransaction(async (tx) => {
    const s = await tx.get(bizRef(db)), b = s.exists ? s.data() : {};
    if (!mgr && !mine) return 'no-perm';
    if (!mgr && !input.on && b.on === true) return 'no-perm'; // כיבוי – מנהל בלבד
    tx.set(bizRef(db), input.on || b.on === true ? { on: input.on, dec: true, by: who.uid, at: now } : { dec: true }, { merge: true });
    return 'ok';
  });
  if (r !== 'ok') throw new HttpsError('permission-denied', input.on ? 'אפשר להדליק שליחה לבד רק מיד אחרי ששלחתם ללקוח (או מנהל)' : 'רק מנהל יכול לכבות שליחה לבד', { reason: 'no-perm' });
  await db.collection('sec_log').doc().set(Object.assign(C.logData(who.uid, mgr ? 'mgr' : 'emp', input.on ? 'edbAutoOn' : mgr ? 'edbAutoOff' : 'edbAutoNo', { tgt: 'biz' }), { ch: 'mail' }));
  return { ok: true, auto: input.on, biz: true };
}
const pvCall = T.scoped(async (request, o) => {
  try { return await pvOp(request, o); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('edb-mail: secEdbmPv failed', { reason: why(e), name: e && e.name });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.secEdbmPv = onCall({ secrets: [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, ...WA_SEC()], timeoutSeconds: 120, memory: '1GiB' }, pvCall);

// ---------- ניקוי וחזרה לתור (מתוך הריצה המתוזמנת של המזכירה, כל 15 דקות, לכל עסק עם מזכירה) ----------
async function delFiles(bucket, files) {
  for (const f of Array.isArray(files) ? files : []) {
    const p = f && typeof f.path === 'string' ? f.path : '';
    if (!PATH_RE.test(p)) continue;
    await bucket.file(p).delete({ ignoreNotFound: true });
  }
}
// שלב ג': קובצי המפרט (x*) של פריט, והתת-אוספים rev / fx
async function delX(bucket, mid) { await bucket.deleteFiles({ prefix: ((T.scope() || {}).prefix || '') + 'edb_mail/' + mid + '/x' }).catch(() => {}); }
async function delSub(ref) {
  for (const c of ['rev', 'fx']) { const q = await ref.collection(c).limit(500).get(); for (const x of q.docs) await x.ref.delete().catch(() => {}); }
}
async function clean(db, now, o) {
  const bucket = bucketOf(o && o.bucket), out = { old: 0, done: 0, req: 0 };
  // שלב ג' (החלטה 5): 14 יום מהפעילות האחרונה מול הלקוח (pv.at), לא מההגעה. נמחקים גם הגרסאות (rev), הנעילות (fx) וקובצי המפרט (x*)
  // תיקון בודק: דף אחרי דף (עד 10 × 100) – פריטים ישנים שעדיין פעילים לא תוקעים את הניקוי של אלה שאחריהם
  const base = db.collection('edbm').where('at', '<', now - KEEP_DAYS * 864e5).orderBy('at').limit(100), olds = [];
  for (let k = 0, q = base; k < 10; k++) {
    const pg = await q.get();
    olds.push(...pg.docs.filter((d) => !(Number((d.get('pv') || {}).at) >= now - KEEP_DAYS * 864e5)));
    if (pg.size < 100) break;
    q = base.startAfter(pg.docs[pg.docs.length - 1]);
  }
  for (const d of olds) {
    try { await delFiles(bucket, d.get('files')); await delFiles(bucket, d.get('pay')); await delX(bucket, d.id); await albDel(db, bucket, pvAlbs(d.get('pv'))); await delSub(d.ref); await d.ref.delete(); out.old++; } catch (e) { logger.warn('edb-mail: clean old failed', { reason: why(e) }); }
  }
  // תיקון בודק: מסמכי edbj (מפרט מהאפליקציה) שלא נוצלו – נמחקים אחרי יום, עם הקבצים הזמניים (גם כלל ה-lifecycle של edb_job/)
  // 17.12.2026: אזהרות "לא נקלט" (edbw) – נמחקות אחרי W_DAYS. out.w רק כשנמחק משהו
  const wq = await db.collection('edbw').where('at', '<', now - W_DAYS * 864e5).limit(200).get().catch(() => ({ docs: [] }));
  for (const d of wq.docs) { await d.ref.delete().catch(() => {}); out.w = (out.w || 0) + 1; }
  const jq = await db.collection('edbj').where('at', '<', now - 864e5).limit(200).get();
  for (const d of jq.docs) { await bucket.deleteFiles({ prefix: ((T.scope() || {}).prefix || '') + 'edb_job/' + d.id + '/' }).catch(() => {}); await d.ref.delete().catch(() => {}); out.job = (out.job || 0) + 1; }
  const done = await db.collection('edbm').where('st', '==', 'done').where('gone', '==', false).limit(100).get(); // gone:false נכתב ביצירה – כך לא נקראים שוב פריטים שכבר נוקו
  for (const d of done.docs) {
    try { await delFiles(bucket, d.get('files')); await delFiles(bucket, d.get('pay')); await delX(bucket, d.id); if (!['printed', 'sending'].includes((d.get('pv') || {}).st)) await albDel(db, bucket, pvAlbs(d.get('pv'))); await d.ref.update({ gone: true }); out.done++; } catch (e) { logger.warn('edb-mail: clean done failed', { reason: why(e) }); }
  }
  // שלב ג': תיקון שנתקע (fix, ה-lease פג) – חוזר למצב הקודם, והמנהלים מקבלים התראה
  const fx = await db.collection('edbm').where('pv.st', '==', 'fix').limit(50).get();
  for (const d of fx.docs) {
    try {
      const p0 = d.get('pv') || {};
      if (now - (Number(p0.at) || 0) <= FIX_LEASE) continue;
      const back2 = await claim(db, d.ref, 'pv', (p) => !!p && p.st === 'fix' && now - (Number(p.at) || 0) > FIX_LEASE, (p) => { const q = Object.assign({}, p, { st: p.fx0 === 'img' ? 'img' : 'sent', why: 'lease', at: now }); delete q.fx0; return q; });
      if (back2) { await note(db, d.id, 'lease' + now, 'תיקון אוטומטי של טיוטת דף אכיל נתקע ולא נשלח. פתחו את "דף אכיל מהמייל" ובדקו את בקשת הלקוחה.', now); out.fix = (out.fix || 0) + 1; }
    } catch (e) { logger.warn('edb-mail: clean fix failed', { reason: why(e) }); }
  }
  // 11.12.2026: "ממתין לאיסוף" – אחרי HOLD_MS העבודה פגה (err, code 'expired'; בטרנזקציה – רק אם עדיין hold). הפריט – בלולאה הבאה (pickExp, בלי מייל)
  const hq = await db.collection('edbq').where('st', '==', 'hold').limit(100).get();
  for (const d of hq.docs) {
    if (now - (Number(d.get('holdAt')) || 0) < HOLD_MS) continue;
    try {
      const ok = await db.runTransaction(async (tx) => { const s = await tx.get(d.ref); if (!s.exists || s.get('st') !== 'hold') return false; tx.update(d.ref, { st: 'err', code: 'expired', msg: 'פג תוקף – ההזמנה לא נאספה תוך 3 ימים', ts: now }); return true; });
      if (ok) out.exp = (out.exp || 0) + 1;
    } catch (e) { logger.warn('edb-mail: clean hold failed', { reason: why(e) }); }
  }
  // 30.11 סבב 2 (החלטה 10): הלקוחה אישרה והעבודות נשלחו לתחנה – אחרי שכולן הודפסו, דפי הטיוטה נמחקים מהאלבום. נכשלה / פג תוקף – perr, הדפים נשארים
  const pr = await db.collection('edbm').where('pv.st', '==', 'printed').limit(50).get();
  for (const d of pr.docs) {
    try {
      const pv = d.get('pv') || {}, jobs = Array.isArray(pv.jobs) ? pv.jobs.filter((j) => typeof j === 'string' && ALB_RE.test(j)) : [];
      const js = jobs.length ? await db.getAll(...jobs.map((j) => db.doc('edbq/' + j))) : [];
      const J = jobSt(js), st = J.map((j) => j.st);
      if (J.some((j) => j.x)) await pickExp(db, d.ref, now); // 11.12.2026: לא נאספה תוך 3 ימים – "לטיפול", בלי מייל
      else if (st.every((v) => v === 'done')) { if (!J.some((j) => j.h)) await okSend(db, d.ref, now).catch((e) => logger.warn('edb-mail: ok message failed', { reason: why(e) })); await albDel(db, bucket, pvAlbs(pv)); await d.ref.update({ 'pv.st': 'done', 'pv.doneAt': now, 'pv.alb': [], 'pv.old': [] }); out.pr = (out.pr || 0) + 1; }
      else if (st.some((v) => v === 'err' || v === 'gone')) { await d.ref.update({ 'pv.st': 'perr', 'pv.why': 'print' }); await errSend(db, d.ref, now).catch((e) => logger.warn('edb-mail: delay message failed', { reason: why(e) })); }
    } catch (e) { logger.warn('edb-mail: clean printed failed', { reason: why(e) }); }
  }
  // מייל שנתקע בתור (הטריגר לא רץ / נפל באמצע) – חוזר לתור, עד TRIES פעמים
  const ew = await db.collection('edbwa').where('t', '<', now - EW().KEEP).limit(200).get().catch(() => ({ docs: [] })); // הודעות דף אכיל מווצאפ – נמחקות אחרי 14 יום
  for (const d of ew.docs) await d.ref.delete().catch(() => {});
  const QS = ['q', 'work', 'rq', 'rwork'], st = await db.collection('sec_in').where('edb', 'in', QS).limit(50).get(), sw = await db.collection('edbwa').where('edb', 'in', QS).limit(50).get();
  for (const d of st.docs.concat(sw.docs)) {
    const v = d.data(), age = now - (Number(v.edbAt) || 0), r = v.edb === 'rq' || v.edb === 'rwork';
    if (age < (v.edb === 'work' || v.edb === 'rwork' ? LEASE : REQ_AGE)) continue;
    const n = (Number(v.edbN) || 0) + 1;
    if (n >= TRIES) { await d.ref.update({ edb: 'err', edbAt: now }); if (d.id[0] === 'w') await EW().fail(db, d.id, 'stuck', r).catch((e) => logger.warn('edb-mail: wa fail notice', { reason: why(e) })); continue; }
    await d.ref.update({ edb: r ? 'rq' : 'q', edbAt: now, edbN: n });
    await enqueue(d.id, now, n, r ? 'r' : '');
    out.req++;
  }
  return out;
}

// 30.11 סבב 2: 1GiB ו-300 שניות – ציור דפי הטיוטה בשרת (A4 ב-600 DPI) ושליחה ללקוחה
exports.secEdbmWork = onDocumentCreated({ document: 'sec_edbq/{qid}', region: NEW_REGION, retry: false, timeoutSeconds: 300, memory: '1GiB', maxInstances: 2, secrets: [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, ...WA_SEC(), AI.GEMINI_API_KEY] }, async (ev) => {
  const s = ev.data;
  const d = s && s.data ? s.data() : null;
  if (!d || typeof d.biz !== 'string' || typeof d.id !== 'string' || !ID_RE.test(d.id)) return; // בלי מחיקה של רשומה לא תקינה (כמו secMailWork)
  try { await work(d.biz, d.id, d.k === 'r' ? { k: 'r' } : {}); } catch (e) {
    logger.error('edb-mail: work failed', { reason: why(e), name: e && e.name });
  } finally { await s.ref.delete().catch(() => {}); }
});

// שלב ד' (D5): עבודת הדפסה שהסתיימה בתחנה (st → done / err) → "הודפס בהצלחה" / "יש עיכוב" ללקוחה, פעם אחת. גיבוי – clean (כל 15 דקות).
// בשורש – רק לארג' פעמי במצב legacy; b/{bizId} – שאר העסקים (כמו ordWaNotify). גיטי כבויה – יציאה אחרי קריאה אחת (edbc/_cfg)
const JOB_OPTS = { region: NEW_REGION, retry: false, timeoutSeconds: 120, memory: '256MiB', maxInstances: 2, secrets: [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, ...WA_SEC()] };
// 11.12.2026: גם המעבר ל-'hold' (ממתין לאיסוף – הודעה ללקוחה). מחזיר '' (לא רלוונטי), 'hold', 'exp' (פג תוקף ההמתנה) או 'end' (done / err)
const jobChg = (ev) => {
  const a = ev.data && ev.data.before && ev.data.before.exists ? ev.data.before.data() : null, b = ev.data && ev.data.after && ev.data.after.exists ? ev.data.after.data() : null;
  if (!a || !b || a.st === b.st) return '';
  if (b.st === 'hold') return 'hold';
  if (b.st === 'err' && b.code === 'expired') return 'exp';
  return b.st === 'done' || b.st === 'err' ? 'end' : '';
};
async function jobRun(bizId, jid, k) {
  const biz = await T.loadBiz(bizId);
  if (!biz || biz.status !== 'active' || !biz.features || biz.features.secretary !== true) return 'biz';
  try { return await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => jobUpd(jid, Date.now(), k)); } catch (e) { logger.error('edb-mail: job update failed', { reason: why(e), name: e && e.name }); return 'err'; }
}
exports.secEdbmJob = onDocumentUpdated(Object.assign({ document: 'edbq/{jid}' }, JOB_OPTS), async (ev) => {
  const k = jobChg(ev);
  if (!k) return;
  const biz = await T.loadBiz(T.BIZ0);
  if (!biz || T.bizPrefix(biz) !== '') return;
  await jobRun(T.BIZ0, ev.params.jid, k);
});
exports.secEdbmJobB = onDocumentUpdated(Object.assign({ document: 'b/{bizId}/edbq/{jid}' }, JOB_OPTS), async (ev) => {
  const k = jobChg(ev);
  if (!k || !T.BIZ_RE.test(String(ev.params.bizId || ''))) return;
  const biz = await T.loadBiz(ev.params.bizId);
  if (!biz || T.bizPrefix(biz) !== 'b/' + ev.params.bizId + '/') return;
  await jobRun(ev.params.bizId, ev.params.jid, k);
});

Object.defineProperty(exports, '_core', { enumerable: false, value: { gCfg, PV_WAIT, TK_WAIT, specSrc, IMG_DRAW, offer, enqueue, warn, W_DAYS, W_WHY, work, workIn, clean, classify, shrink, dayTake, midOf, KEEP_DAYS, DAY_MAX, RATE, PATH_RE,
  thrOf, replyQ, replyIn, refOk, BOT_HW, askSend, autoPv, pvGo, pvOp, pvCall, page, tile, odims, rid, ALB_RE, txNorm, txOf, txLayer, canvas, txFonts,
  cliGet, cliSent, cliAuto, askAuto, userTake, draftSave, draftNote, newSend, USER_HOUR, USER_DAY, USER_NEW_DAY, AUTO_MIN,
  pageG, tileSpec, specSrc, specAlb, specPath, revAdd, jobIn, fixGo, humOut, xCap, xAdd, bizAuto, autoFor, FIX_HOUR, FIX_DAY, FIX_LEASE, PV_WAIT,
  aiMerge, thrAny, payAdd, filesAdd, attLoad, thrFiles, thrHx, hxAdd, hxP, askAi, PAY_MAX, gCfg, gGate, prTake, todo, ackSend, askGo, directGo, directAlb, gitiIn, askMore, humReq, gitiReply, okSend, errSend, jobUpd, jobRun, cfgOp, todoOp, isLP, waitSend, pickExp, jobChg, HOLD_MS, aiTake, aiRun, aiAuto, lowImgs, lowQ, qaFill, qaSend, qNew } });
