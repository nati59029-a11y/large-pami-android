'use strict';
// המזכירה העסקית – שלב 4 "דוחות ותזכורות + התראות push + שמירת היסטוריה" (אפיון 6.4, 7.2–7.4, 9.5, 10.7; החלטות 55, 61, 66–69, 73–77, 91–95).
//
// אוספים (בתוך העסק, T.tdb(); כתיבה רק כאן):
//   sec_note/{uid}/n/{id} { k: 'rem'|'rep'|'emp'|'dig', typ, key, title, body, t, at (מוצג מ-), pend (התראת טלפון ממתינה), pushAt, pushed,
//                           n (כמה פעמים נשלחה), rep (חזרות שנותרו, 0–3 – 76), nextAt (החזרה הבאה), st: 'open'|'done'|'gone', seen, ref? }
//                           – רשימת ההתראות של המנהל. אין גישה מהאפליקציה (חוקים) – רק דרך secNotes.
//   sec_rep/{id}            { uid, kind: 'w'|'m', key, t, title, secs, ideas, done[], src, why } – הדוחות (באפליקציה בלבד – 68). המנהל קורא רק את שלו.
//   sec_cfg/rem             { empT, scan } – מצב הריצה המתוזמנת (שרת בלבד)
//   sec_cfg/del_<uid>       { h, exp } – אישור שני למחיקת היסטוריה (93), חד־פעמי, 10 דקות (שרת בלבד)
//   push_tokens/{uid}       { pushTokens } – טלפונים של מנהל בלי רשומת עובד (registerPushToken ב-index.js)
//
// פונקציות:
//   מנהל העסק (אותו שער כמו בשלבים 1–3: requireStaff+secretary, מנהל אמיתי, הסכמה, מצב מנהלים): secNotes, secReports, secHistory.
//   הגדרות ההתראות – secPrefs op:'notify' (secretary.js).
//   מתוזמנות (אזור אחד): secRemind – כל 15 דקות: תזכורות, דוחות, התראה על עובד, שליחת התראות; secDaily – שמירה ומחיקה לפי 9.5.
// התראת הטלפון (16.11.2026, בקשת בעל העסק): התראה נפרדת לכל פריט, עם הכותרת והתוכן שלו, והלחיצה פותחת אותו.
// במסך נעול – visibility 'private': התוכן מוסתר לפי הגדרות הטלפון ("הסתרת תוכן רגיש").
const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const ST = require('./lib/sec-tools');
const K = require('./lib/sec-know');
const R = require('./lib/sec-remind');
// מפתחות התראה (notifyMgrs) שמקורם במייל – ראו secretary-google.js
const MAIL_KEYS = new Set(['gmailon', 'mailover', 'maillag', 'mailgap', 'mailskip', 'mailerr', 'mailheld', 'draftcap', 'mailask', 'ordre', 'ordauto', 'ordautono', 'ordauto-sent', 'clean', 'histcap', 'form']);
const C = require('./secretary')._core;
const { gate, logData, bad, pre, wrap } = C;

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const hh = (n) => String(n).padStart(2, '0') + ':00';
const nid = (uid, key) => crypto.createHash('sha256').update(uid + '|' + key, 'utf8').digest('hex').slice(0, 32);
const RESOLVE = ['task', 'backup', 'fact', 'inv']; // נעלם מהנתונים (טופל) – התזכורת נסגרת לבד ולא חוזרת
const FIN_RESOLVE = ['invDue', 'chk']; // תיקון סבב 1: נסגרת רק כשהחשבונית/הצ'ק באמת נעלמו ממראה תקין – לא כשאין מראה ולא בגלל חלון זמן

// ---------- תוכן התראת הטלפון ----------
// pushText – הנוסח הכללי הישן; נשאר כגיבוי להתראה בלי כותרת
function pushText(notes) {
  if (notes.length > 1) return { title: 'המזכירה', body: 'יש ' + notes.length + ' התראות חדשות. פתחו את האפליקציה כדי לראות.' };
  const x = notes[0];
  const body = x.k === 'rep' ? (x.typ === 'm' ? 'הדוח החודשי מוכן' : 'הדוח השבועי מוכן') : x.k === 'emp' ? 'התראה על עובד – הפרטים באפליקציה'
    : x.k === 'dig' ? 'התקציר היומי מוכן' : x.typ === 'cal' ? 'תזכורת מהיומן' : 'תזכורת: ' + ((R.TYPES[x.typ] || {}).l || 'יש משהו לטפל בו');
  return { title: 'המזכירה', body: (x.n > 1 ? '(שוב) ' : '') + body };
}

// 16.11.2026: התראה אחת לכל פריט – הכותרת והתוכן שלו (מקוצרים לגודל של התראה), והמזהה שלו לפתיחה בלחיצה
const cut = (v, n) => { const t = String(v || '').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
function noteMsg(x, id) {
  const title = cut(String(x.title || '').replace(/\s+/g, ' '), 120);
  if (!title) return Object.assign(pushText([x]), { id });
  return { title: (x.n > 1 ? '(שוב) ' : '') + title, body: cut(x.body, 400), id };
}

// ---------- שליחה (FCM דרך firebase-admin). בבדיקות – opts.send מדומה ----------
// tag – אותו פריט שנשלח שוב מחליף את ההתראה הקודמת שלו, ופריטים שונים מופיעים כהתראות נפרדות. private – מוסתר במסך נעול (לפי הגדרות הטלפון)
const androidOf = (tag) => ({ priority: 'high', notification: Object.assign({ visibility: 'private' }, tag ? { tag } : {}) });
const BAD_TOKEN = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'];
// 16.11.2026 (כפתורים בהתראה): גוף ההודעה ל-FCM. base = { data: { k, v? }, tag }.
// טלפון ישן (msg בלי act) – בדיוק כמו קודם: הודעת notification. טלפון עם כפתורים (msg.act = { at, acts, u }) – הודעת data בלבד, priority high:
// הטלפון בונה את ההתראה בעצמו (כותרת, תוכן, tag, כפתורים), והכפתור שולח את האסימון (at) לכתובת u (pushAct – push-act.js)
function fcmPayload(tokens, msg, base) {
  const data = Object.assign({}, base.data, msg.id ? { id: String(msg.id) } : {});
  if (!msg.act) return { tokens, notification: { title: msg.title, body: msg.body }, data, android: androidOf(base.tag) };
  return { tokens, data: Object.assign(data, { title: String(msg.title || ''), body: String(msg.body || ''), tag: base.tag || '', at: msg.act.at, acts: msg.act.acts, u: msg.act.u }), android: { priority: 'high' } };
}
async function fcmSend(tokens, msg) {
  const { getMessaging } = require('firebase-admin/messaging');
  const r = await getMessaging().sendEachForMulticast(fcmPayload(tokens, msg, { data: { k: 'sec', v: 'notes' }, tag: msg.id ? 'sec_' + msg.id : '' }));
  return r.responses.map((x, i) => ({ token: tokens[i], ok: x.success, code: x.error && x.error.code }));
}
const strArr = (d, f) => (d.exists && Array.isArray(d.get(f)) ? d.get(f).filter((t) => typeof t === 'string') : []);
async function tokensOf(db, uid) {
  const [s, p] = await Promise.all([db.doc('staff/' + uid).get(), db.doc('push_tokens/' + uid).get()]);
  const arr = (d) => strArr(d, 'pushTokens');
  return [...new Set(arr(s).concat(arr(p)))];
}
// 16.11.2026: הטלפונים של המשתמש שתומכים בכפתורים. טלפון נחשב "עם כפתורים" רק אם כל התנאים מתקיימים (registerPushToken ב-index.js):
//   1. ב-pushTokens וגם ב-pushAct;
//   2. pushActAt[sha256(טלפון)] – רישום אחרון עם act:1 – לפני פחות מ-ACT_DAYS ימים (האפליקציה נרשמת מחדש בכל פתיחה);
//   3. אין אחריו רישום בלי act (pushPlainAt[sha256]) – כלומר מסכים ישנים / APK ישן בלי כפתורים. מסכים חדשים שולחים תמיד act (0/1).
// טלפון שלא עומד בזה מקבל את ההודעה הרגילה (notification) – שכל APK מציג. pushAct בלי pushActAt (נתונים מלפני 16.11) = בלי כפתורים עד הרישום הבא.
const ACT_DAYS = 30;
const mapOf = (d, f) => { const v = d.exists ? d.get(f) : null; return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; };
async function tokensAct(db, uid, now) {
  const t0 = now || Date.now();
  const [s, p] = await Promise.all([db.doc('staff/' + uid).get(), db.doc('push_tokens/' + uid).get()]);
  const PA = require('./push-act')._core;
  const out = [];
  for (const d of [s, p]) {
    const reg = new Set(strArr(d, 'pushTokens')), at = mapOf(d, 'pushActAt'), plain = mapOf(d, 'pushPlainAt');
    out.push(...strArr(d, 'pushAct').filter((t) => {
      if (!reg.has(t)) return false;
      const h = PA.hashOf(t), a = at[h], pl = plain[h];
      return typeof a === 'number' && t0 - a <= ACT_DAYS * 864e5 && !(typeof pl === 'number' && pl > a);
    }));
  }
  return [...new Set(out)];
}
// 24.11.2026 (אישור קבלה בקבוצות, תיקון אבטחה): הטלפונים שה-APK שלהם גם שולח אישור קבלה (LpActJob.receipt). תת־קבוצה של tokensAct:
//   pushRcvAt[sha256] – נכתב רק ברישום עם rcv:1 (הדגל מגיע מ-Java, PushGatePlugin.state), באותו רישום כמו act:1, ולכן לא ישן מ-pushActAt.
//   APK ישן עם כפתורים בלבד (בלי rcv) – לא כאן: מקבל בקבוצות את ההודעה הרגילה של היום (Firebase), ולא נוצר לו אסימון.
async function tokensRcv(db, uid, now) {
  const act = await tokensAct(db, uid, now);
  if (!act.length) return [];
  const [s, p] = await Promise.all([db.doc('staff/' + uid).get(), db.doc('push_tokens/' + uid).get()]);
  const PA = require('./push-act')._core;
  const ok = new Set();
  for (const d of [s, p]) {
    const at = mapOf(d, 'pushActAt'), rc = mapOf(d, 'pushRcvAt');
    for (const t of act) {
      const h = PA.hashOf(t);
      if (typeof rc[h] === 'number' && typeof at[h] === 'number' && rc[h] >= at[h]) ok.add(t);
    }
  }
  return act.filter((t) => ok.has(t));
}
async function dropTokens(db, uid, bad) {
  if (!bad.length) return;
  for (const p of ['staff/' + uid, 'push_tokens/' + uid]) {
    const ref = db.doc(p);
    const s = await ref.get();
    // pushAct – רק אם השדה כבר קיים (מסמך ישן נשאר באותו מבנה)
    if (s.exists) await ref.update(Object.assign({ pushTokens: FieldValue.arrayRemove(...bad) }, Array.isArray(s.get('pushAct')) ? { pushAct: FieldValue.arrayRemove(...bad) } : {}));
  }
  // השיוך הגלובלי (push_dev, בשורש) – נמחק רק אם הוא עדיין של אותו משתמש (אם הטלפון כבר עבר למשתמש אחר – לא נוגעים)
  const { getFirestore } = require('firebase-admin/firestore');
  const PA = require('./push-act')._core;
  for (const t of bad) {
    try {
      const ref = getFirestore().doc(PA.devPath(t));
      await getFirestore().runTransaction(async (tx) => { const m = await tx.get(ref); if (m.exists && m.get('uid') === uid) tx.delete(ref); });
    } catch (e) { logger.warn('push: push_dev cleanup failed', { name: e && e.name, code: e && e.code }); }
  }
}
// 16.11.2026: שליחה לפריט אחד – טלפונים ישנים כמו קודם (קריאה אחת, אותה הודעה); טלפונים עם כפתורים – קריאה נפרדת עם אסימון אחד לפריט למשתמש.
// אם יצירת האסימון נכשלה – גם הם מקבלים את ההודעה הרגילה (בלי כפתורים). a = { bizId, uid, kind, id, acts (לשרת), show (מה מוצג בטלפון) }
async function sendItem(send, toks, actT, msg, meta, a) {
  const old = toks.filter((t) => !actT.has(t)), act = toks.filter((t) => actT.has(t));
  const res = [];
  if (old.length) res.push(...(await send(old, msg, meta)));
  if (act.length) {
    let x = null;
    try { x = await require('./push-act')._core.mkAct(a); } catch (e) { logger.warn('push: act token failed', { bizId: a.bizId, name: e && e.name, code: e && e.code }); }
    res.push(...(await send(act, x ? Object.assign({}, msg, { act: { at: x.token, acts: a.show, u: x.u } }) : msg, meta)));
  }
  return res;
}

// ---------- מי מקבל: מנהלים שמשתמשים במזכירה (הסכמה בנוסח הנוכחי, מצב מנהלים) ----------
async function managersOf(db, cfg) {
  const s = await db.collection('admins').get();
  const out = [];
  for (const d of s.docs) {
    const me = cfg.mgr[d.id] && typeof cfg.mgr[d.id] === 'object' ? cfg.mgr[d.id] : {};
    if (me.cv !== C.CONSENT_VER) continue;
    if (cfg.mode === 'main' && cfg.mainUid !== d.id) continue;
    const brs = Array.isArray(d.get('br')) ? d.get('br').filter((b) => typeof b === 'string') : null; // שלב 8: הסניפים עצמם (לתזכורת החשבוניות)
    out.push({ uid: d.id, br: !!brs, brs, me, nt: R.ntOf(me), learn: cfg.learn });
  }
  return { list: out, ids: new Set(s.docs.map((d) => d.id)) };
}

async function loadFin(db, cfg) {
  if (!cfg.mirror) return null;
  const s = await db.doc('sec_mirror/fin').get();
  if (!s.exists) return null;
  let j = null; try { j = JSON.parse(s.get('data')); } catch (e) { j = null; }
  const fin = ST.cleanFin(j);
  return fin ? { fin, at: s.get('at') || fin.at } : null;
}

// יצירת התראה – מזהה קבוע (uid+key): ריצה כפולה לא יוצרת כפילות
async function addNote(db, m, n, now, autoDay) {
  // 15.11.2026: המנהל השתיק התראות כאלה בכלל אישי ("אל תתריעי לי על זה") – לא נוצרת התראה (נספר בכלל ונרשם ביומן). התראות בטיחות לא מושתקות
  if (m.learn !== false) {
    const LC = require('./secretary-learn')._core;
    m._mc = m._mc || {};
    const mu = await LC.muteRule(db, m.uid, n, m._mc).catch(() => null);
    if (mu) { await LC.muted(db, mu, n, now); return false; }
  }
  const ref = db.doc(`sec_note/${m.uid}/n/${nid(m.uid, n.key)}`);
  const at = n.at || now;
  // תזכורת אוטומטית ביום שאינו יום עסקים – גם התראת הטלפון מחכה ליום העסקים הבא בבוקר (7.4)
  let pushAt = R.pushAtOf(at, m.nt.q);
  if (autoDay && !K.bizDay(R.il(pushAt).day)) pushAt = R.pushAtOf(R.nextBizMorning(pushAt), m.nt.q);
  const rep = n.k === 'rem' && !R.NO_REPEAT.includes(n.typ) ? m.nt.reps : 0;
  // שלב 8: תזכורת עם מועד אחרון (חלון 24 השעות) – אם בגלל שעות שקטות התראת הטלפון תצא רק אחרי המועד, היא לא נשלחת (נשארת באפליקציה)
  const late = Number.isFinite(n.until) && pushAt >= n.until;
  const doc = { k: n.k, typ: n.typ || '', key: n.key.slice(0, 300), title: n.title.slice(0, 120), body: String(n.body || '').slice(0, 2000), t: now, at, pend: !late, pushAt, n: 1, rep, st: 'open', seen: false };
  if (Number.isFinite(n.until)) doc.until = n.until;
  if (rep > 0) doc.nextAt = R.nextBizMorning(at);
  if (n.ref) doc.ref = n.ref;
  if (n.item) doc.item = String(n.item).slice(0, 300);
  try { await ref.create(doc); return true; } catch (e) { if (e && (e.code === 6 || /ALREADY_EXISTS/.test(String(e.message)))) return false; throw e; }
}

// =====================================================================================
// ריצה לעסק אחד (בתוך T.runInBiz). opts: { now, send }
// =====================================================================================
async function remindBiz(opts) {
  const db = T.tdb();
  const scope = T.scope();
  const now = opts.now || Date.now();
  const P = R.il(now), today = P.day, biz = K.bizDay(today);
  const [cs, ckS] = await Promise.all([db.doc('sec_cfg/main').get(), db.doc('sec_cfg/rem').get()]);
  const cfg = C.cfgOf(cs, scope.bizId);
  const { list: mgrs, ids: adminIds } = await managersOf(db, cfg);
  const ck = ckS.exists ? ckS.data() : {};
  const upd = {};
  const out = { notes: 0, reports: 0, emp: 0, repeats: 0, pushed: 0, gone: 0 };
  let finP = null, tasksP = null, closP = null;
  const finGet = () => finP || (finP = loadFin(db, cfg));
  const tasksGet = () => tasksP || (tasksP = db.collection('tasks').orderBy('cr', 'desc').limit(400).get().then((s) => s.docs.map((d) => d.data())));
  const closGet = () => closP || (closP = db.collection('closings').orderBy('t', 'desc').limit(300).get().then((s) => s.docs.map((d) => Object.assign({ id: d.id }, d.data()))));
  const logs = [];
  // 23.11.2026: נתונים לסיכום בוקר / ערב – נטענים רק כשיש סיכום לשלוח, פעם אחת בריצה
  let sumP = null;
  const sumGet = () => sumP || (sumP = (async () => {
    const dayStart = R.ilMs(today, '00:00'), q = (p) => p.get().then((s) => s.docs.map((d) => d.data())).catch(() => []);
    const [F, tasks, cal, calNext, inv, dr, facts, prop, lg] = await Promise.all([finGet(), tasksGet(),
      q(db.collection('sec_cal').where('d', '==', today).limit(200)), q(db.collection('sec_cal').where('d', '==', K.addDays(today, 1)).limit(200)),
      db.collection('sec_inv').where('st', 'in', R.INV_WAIT).count().get().then((s) => s.data().count).catch(() => 0),
      q(db.collection('sec_draft').where('st', '==', 'pend').limit(50)),
      db.collection('sec_facts').where('st', '==', 'prop').count().get().then((s) => s.data().count).catch(() => 0),
      q(db.collection('sec_cal').where('st', '==', 'prop').limit(50)),
      q(db.collection('sec_log').where('t', '>=', dayStart).limit(1000))]);
    const acts = { ok: lg.filter((l) => l.res === 'ok').length, fail: lg.filter((l) => l.res === 'fail').length };
    return { dayStart, F, tasks, cal, calNext, inv, draft: dr.filter((x) => x.auto !== true).length, facts, prop, acts };
  })());

  // 0. שלב 5: הודעות ווצאפ שלא עובדו (טריגר שנכשל / נקטע) – חוזרות לתור, ואחרי 3 ניסיונות – סימון והתראה. תקלה כאן לא עוצרת את התזכורות
  try { const q = await require('./secretary-wa')._core.requeue(db, scope.bizId, now); if (q.requeued || q.failed) Object.assign(out, { waq: q.requeued, waFail: q.failed }); } catch (e) { logger.warn('secretary: wa requeue failed', { bizId: scope.bizId, code: e && e.code }); }
  // 0ב. שלב 8: חשבוניות שהזיהוי שלהן נתקע – חוזרות לתור (עד 3 פעמים), ואחר כך לטיפול ידני. לא נעלמות
  try { const q = await require('./secretary-inv')._core.requeue(db, scope.bizId, now); if (q.requeued || q.failed) Object.assign(out, { invq: q.requeued, invFail: q.failed }); } catch (e) { logger.warn('secretary: inv requeue failed', { bizId: scope.bizId, code: e && e.code }); }

  // 1. יומן (sec_cal): תזכורות שהמנהל קבע ואירועים – בכל ריצה. גם אירוע מ-3 הימים האחרונים שנדחה ליום העסקים הבא
  if (mgrs.some((m) => m.nt.rt.cal)) {
    const days = [today, K.addDays(today, -1), K.addDays(today, -2), K.addDays(today, -3)];
    const s = await db.collection('sec_cal').where('d', 'in', days).limit(500).get();
    for (const d of s.docs) {
      const e = d.data();
      if (e.st !== 'ok') continue;
      const w = R.calAt(e);
      if (w.at > now || now - w.at > 2 * 864e5) continue;
      for (const m of mgrs) {
        if (!m.nt.rt.cal || (e.uid && e.uid !== m.uid)) continue;
        const title = (e.rem ? 'תזכורת: ' : 'ביומן: ') + String(e.title || '').slice(0, 100);
        const body = R.dayHm(e.d, e.tm) + (w.moved ? ' (נפל ביום שאינו יום עסקים – הועבר לבוקר יום העסקים הבא)' : '') + (e.note ? '\n' + e.note : '');
        if (await addNote(db, m, { k: 'rem', typ: 'cal', key: 'cal:' + d.id + ':' + e.d + ':' + (e.tm || ''), title, body, at: w.at, ref: d.id }, now, false)) out.notes++;
      }
    }
  }

  // 1ב. שלב 8 (7.3): הודעת ווצאפ שלא נענתה ועומד להיסגר חלון 24 השעות – שעתיים לפני הסוף. בכל ריצה (כל 15 דקות), רק ביום עסקים (7.4;
  // ביום שאינו יום עסקים אין טעם לדחות – החלון כבר ייסגר עד הבוקר). תזכורת שההודעה שלה נענתה בינתיים – נסגרת
  if (biz && mgrs.some((m) => m.nt.rt.win)) {
    const W = require('./lib/sec-wa');
    const s = await db.collection('sec_snd').where('lastIn', '>', now - R.WIN_MS).where('lastIn', '<=', now - R.WIN_MS + R.WIN_LEAD).limit(300).get();
    for (const d of s.docs) {
      const x = d.data();
      if (x.mgr === true || typeof x.lastId !== 'string' || !x.lastId) continue;
      const ms = await db.doc('sec_in/' + x.lastId).get();
      const c = R.winCand(Object.assign({ wa: d.id }, x), ms.exists ? Object.assign({ id: ms.id }, ms.data()) : null, now, W.waShow);
      if (!c) continue;
      for (const m of mgrs) if (m.nt.rt.win && (await addNote(db, m, Object.assign({ k: 'rem' }, c), now, false))) out.notes++;
    }
  }
  for (const m of mgrs) {
    const open = await db.collection(`sec_note/${m.uid}/n`).where('typ', '==', 'win').where('st', '==', 'open').limit(200).get();
    for (const d of open.docs) {
      // החלון נסגר – התזכורת כבר לא רלוונטית (ההודעה עצמה נשארת בתיבה). בלי זה היא נשארת פתוחה לתמיד ונקראת כל 15 דקות (הערת בודק, שלב 8)
      if (Number.isFinite(d.get('until')) && now >= d.get('until')) { await d.ref.update({ st: 'gone', pend: false }); out.gone++; continue; }
      const ms = await db.doc('sec_in/' + String(d.get('item') || '').replace(/^win:/, '')).get();
      if (!ms.exists || !R.winOpen(ms.data())) { await d.ref.update({ st: 'gone', pend: false }); out.gone++; }
    }
  }

  // 2. התראה מיידית על עובד (61) – רק כשמתג ניתוח העובדים פעיל. הפרש מזומן בסגירת קופה של עובד (לא של מנהל)
  if (cfg.emp === true) {
    const since = Number.isFinite(ck.empT) ? ck.empT : now - 2 * 3600e3;
    const s = await db.collection('closings').where('t', '>', since).orderBy('t').limit(100).get();
    let maxT = since;
    const rcpt = mgrs.filter((m) => !m.br && m.nt.rt.emp);
    for (const d of s.docs) {
      const c = d.data();
      if (Number.isFinite(c.t)) maxT = Math.max(maxT, c.t);
      if (!c.uid || adminIds.has(c.uid) || !R.notRej(c)) continue; // תיקון סבב 1: סגירה שנדחתה – לא
      const a = R.cashDiff(c);
      if (a === null || a < R.EMP_MIN) continue;
      const mon = String(c.d || today).slice(0, 7);
      const all = (await db.collection('closings').where('uid', '==', c.uid).limit(300).get()).docs.map((x) => x.data())
        .filter((x) => R.notRej(x) && String(x.d || '').slice(0, 7) === mon).map((x) => ({ d: x.d, a: R.cashDiff(x) })).filter((x) => x.a !== null && x.a >= R.EMP_MIN).sort((p, q) => String(p.d).localeCompare(String(q.d)));
      const name = String(c.by || '').slice(0, 40) || 'עובד';
      const nth = Math.max(1, all.length);
      const title = 'הפרש בקופה – ' + name;
      const body = (nth === 1 ? 'הפרש ראשון החודש' : 'הפרש מספר ' + nth + ' החודש') + ' בקופה של ' + name + ': ' + (all.length ? all.map((x) => R.ils(x.a)).join(', ') : R.ils(a)) + '.\n'
        + 'הסגירה: ' + (c.d || '') + (c.reg ? ', קופה ' + String(c.reg).slice(0, 20) : '') + ', הפרש מזומן ' + R.ils(a) + '.\n'
        + 'מה לא ידוע: טעות ספירה או הקלדה, עודף שניתן בטעות, הוצאה מהקופה שלא נרשמה, החלפת משמרת. הפרש בקופה אינו הוכחה לגניבה.';
      let any = false;
      for (const m of rcpt) if (await addNote(db, m, { k: 'emp', typ: 'emp', key: 'emp:' + d.id, title, body, ref: d.id }, now, true)) { out.emp++; any = true; }
      if (any) logs.push(logData('', 'auto', 'empAlert', { tgt: c.uid, note: 'closing ' + d.id }));
    }
    upd.empT = maxT;
  } else upd.empT = now; // כבוי: כשיודלק – רק סגירות חדשות, בלי מבול של ישנות

  // 3. תזכורות מהנתונים (7.3) – פעם ביום עסקים, מ-08:00 (שישי/שבת/חג – לא; מה שנפל בהם יוצא ביום העסקים הבא בבוקר)
  if (biz && P.hm >= R.MORNING && ck.scan !== today) {
    upd.scan = today;
    const need = (k) => mgrs.some((m) => m.nt.rt[k] && (!m.br || k === 'fact'));
    const F = (need('invDue') || need('chk')) ? await finGet() : null;
    const items = F ? R.finItems(F.fin) : null; // null = אין מראה תקין: לא סוגרים שום תזכורת כספים
    const base = [];
    if (F) base.push(...R.finCands(F.fin, today, { invDue: true, chk: true }));
    if (need('task')) { const [tk, ns] = await Promise.all([tasksGet(), db.collection('staff').limit(300).get()]); const names = {}; ns.docs.forEach((x) => { names[x.id] = String(x.get('name') || '').slice(0, 40); }); base.push(...R.taskCands(tk, names, now, today)); }
    if (need('close')) base.push(...R.closeCands(await closGet(), today, scope.bizId !== T.BIZ0));
    if (need('backup')) base.push(...R.backupCands((await db.collection('app_backup_status').limit(100).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())), now, today));
    // שלב 8 (7.3): חשבוניות שהתקבלו ומחכות – לכל מנהל לפי הסניפים שלו (כמו ב-secInv)
    const invL = mgrs.some((m) => m.nt.rt.inv) ? (await db.collection('sec_inv').where('st', 'in', R.INV_WAIT).limit(300).get()).docs.map((x) => x.data()) : [];
    if (need('fact')) base.push(...R.factCands((await db.collection('sec_facts').limit(K.FACTS_MAX + K.PROP_MAX + 50).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())), today));
    for (const m of mgrs) {
      const mine = base.filter((c) => m.nt.rt[c.typ] && (!m.br || c.typ === 'fact')); // מנהל עם הגבלת סניפים – בלי נתוני כל העסק (כמו בצ'אט)
      if (m.nt.rt.inv) mine.push(...R.invCands(invL, today, m.brs));
      for (const c of mine) if (await addNote(db, m, Object.assign({ k: 'rem' }, c), now, true)) out.notes++;
      // מה שנעלם מהנתונים (שולם/נפרע/טופל) – נסגר ולא חוזר
      const keys = new Set(mine.map((c) => c.key));
      const open = await db.collection(`sec_note/${m.uid}/n`).where('st', '==', 'open').limit(500).get();
      const b = db.batch(); let nb = 0;
      for (const d of open.docs) {
        if (d.get('k') !== 'rem') continue;
        const typ = d.get('typ'), item = d.get('item');
        const gone = RESOLVE.includes(typ) ? !keys.has(d.get('key')) : FIN_RESOLVE.includes(typ) ? !!(items && item && !items.has(item)) : false;
        if (gone) { b.update(d.ref, { st: 'gone', nextAt: FieldValue.delete(), pend: false }); nb++; }
      }
      if (nb) { await b.commit(); out.gone += nb; }
    }
  }

  // 4. דוחות שבועי וחודשי (66–68) – ביום ובשעה שהמנהל קבע; באפליקציה בלבד. מנהל עם הגבלת סניפים – אין (נתוני כל העסק)
  for (const m of mgrs) {
    if (m.br || !biz) continue;
    const jobs = [];
    const W = R.weeklyDue(today, m.nt.wd);
    if (today >= W.fire && today <= K.addDays(W.fire, 2) && (today > W.fire || P.hm >= hh(m.nt.wh))) jobs.push({ kind: 'w', key: W.key, why: W.why });
    for (const M of R.monthlyDue(today, m.nt.md)) if (today >= M.fire && today <= K.addDays(M.fire, 3) && (today > M.fire || P.hm >= hh(m.nt.mh))) jobs.push({ kind: 'm', key: M.key, why: M.why });
    for (const j of jobs) {
      const ref = db.doc('sec_rep/' + j.kind + '_' + m.uid + '_' + j.key);
      if ((await ref.get()).exists) continue;
      const F = await finGet();
      const [tk, cl] = await Promise.all([tasksGet(), closGet()]);
      let payTotal = null;
      if (j.kind === 'm' && cfg.pay[m.uid] === true && cfg.mirror) {
        const ps = await db.doc('sec_mirror/pay').get();
        let pj = null; try { pj = ps.exists ? JSON.parse(ps.get('data')) : null; } catch (e) { pj = null; }
        const pay = (ST.cleanFin({ v: 1, at: 1, pay: pj }) || {}).pay || {};
        const pm = R.prevMon(j.key);
        if (pay[pm]) payTotal = Math.round(pay[pm].reduce((s, r) => s + r[1], 0) * 100) / 100;
      }
      const rep = R.buildReport({ kind: j.kind, mon: j.kind === 'm' ? R.prevMon(j.key) : undefined, today, now, fin: F && F.fin, finAt: F && F.at, nr: cfg.nr, tasks: tk, closings: cl, rt: m.nt.rt, payTotal, threshold: cfg.cfTh, why: j.why });
      try { await ref.create(Object.assign({ uid: m.uid, key: j.key, t: now, done: [] }, rep)); } catch (e) { if (e && (e.code === 6 || /ALREADY_EXISTS/.test(String(e.message)))) continue; throw e; }
      out.reports++;
      await addNote(db, m, { k: 'rep', typ: j.kind, key: 'rep:' + j.kind + ':' + j.key, title: rep.title + (j.why ? ' (' + j.why + ')' : ''), body: rep.secs.slice(0, 2).map((x) => x.h + ': ' + x.lines[0]).join('\n'), ref: ref.id }, now, true);
      logs.push(logData('', 'auto', 'report', { tgt: m.uid, note: j.kind + ' ' + j.key }));
    }
    // תקציר יומי (69) – רק אם המנהל הדליק
    if (m.nt.dg && P.hm >= hh(m.nt.dh)) {
      const F = await finGet();
      const dueToday = F ? F.fin.open.filter((r) => r[3] === today && r[5] > 0.004).length : 0;
      const ev = (await db.collection('sec_cal').where('d', '==', today).limit(200).get()).docs.filter((d) => d.get('st') === 'ok' && (!d.get('uid') || d.get('uid') === m.uid)).length;
      const op = (await db.collection(`sec_note/${m.uid}/n`).where('st', '==', 'open').limit(500).get()).docs.filter((d) => d.get('k') === 'rem').length;
      await addNote(db, m, { k: 'dig', typ: 'dig', key: 'dig:' + today, title: 'תקציר יומי', body: 'ביומן היום: ' + ev + '\nתזכורות פתוחות: ' + op + (F ? '\nחשבוניות לתשלום היום: ' + dueToday : '') }, now, true);
    }
    // 23.11.2026 (גיטי, סבב 2): סיכום בוקר / ערב – רק אם המנהל הדליק, פעם ביום (מזהה קבוע), מנתונים בלבד (בלי AI). קריאות משותפות לכל המנהלים בריצה
    for (const [kind, on, h] of [['am', m.nt.sm, m.nt.smh], ['pm', m.nt.se, m.nt.seh]]) {
      if (!on || !R.sumDue(P.hm, h)) continue;
      const key = kind + ':' + today;
      if ((await db.doc(`sec_note/${m.uid}/n/${nid(m.uid, key)}`).get()).exists) continue;
      const S = await sumGet();
      const mine = (e) => e.st === 'ok' && (!e.uid || e.uid === m.uid);
      // 24.11.2026 (גיטי סבב 4 חלק ב): חריגות שכבר הופיעו בסיכום בוקר קודם של המנהל – sec_note/{uid}.an (השרת בלבד, לפי החוקים). נשמר 120 יום
      const anRef = db.doc(`sec_note/${m.uid}`);
      let anSeen = {};
      if (kind === 'am' && S.F) { const a = (await anRef.get()).get('an'); if (a && typeof a === 'object') anSeen = a; }
      const sm = R.daySum({ kind, today, now, dayStart: S.dayStart, fin: S.F && S.F.fin, tasks: S.tasks,
        cal: S.cal.filter(mine), calNext: S.calNext.filter(mine).length,
        wait: { tk: S.tasks.filter((t) => t.st === 'wait').length, inv: S.inv, draft: S.draft, prop: S.facts + S.prop.filter((e) => e.uid === m.uid).length }, acts: S.acts, anSeen });
      if (await addNote(db, m, { k: 'dig', typ: kind, key, title: sm.title, body: sm.body }, now, true)) {
        logs.push(logData('', 'auto', 'daySum', { tgt: m.uid, note: kind + ' ' + today }));
        if (sm.an && sm.an.length) {
          const keep = {}; for (const [k, t] of Object.entries(anSeen)) if (Number.isFinite(t) && now - t < 120 * 864e5) keep[k] = t;
          sm.an.forEach((k) => { keep[k] = now; });
          await anRef.set({ an: keep }, { mergeFields: ['an'] }).catch((e) => logger.warn('secretary: anSeen save failed', { code: e && e.code }));
        }
      }
    }
  }

  // 5. חזרות (76): עד 3 פעמים, פעם ביום עסקים, רק ביום עסקים
  if (biz) {
    for (const m of mgrs) {
      const s = await db.collection(`sec_note/${m.uid}/n`).where('nextAt', '<=', now).limit(200).get();
      for (const d of s.docs) {
        const x = d.data();
        if (x.st !== 'open' || !(x.rep > 0)) { await d.ref.update({ nextAt: FieldValue.delete() }); continue; }
        if (x.typ === 'cal' && x.ref && !(await db.doc('sec_cal/' + x.ref).get()).exists) { await d.ref.update({ st: 'gone', nextAt: FieldValue.delete() }); continue; }
        const left = x.rep - 1;
        await d.ref.update({ rep: left, n: (x.n || 1) + 1, at: now, seen: false, pend: true, pushAt: R.pushAtOf(now, m.nt.q), nextAt: left > 0 ? R.nextBizMorning(now) : FieldValue.delete() });
        out.repeats++;
      }
    }
  }

  // 6. שליחת התראות שממתינות (שעות שקטות – 74: מחכות לסופן)
  for (const m of mgrs) {
    const s = await db.collection(`sec_note/${m.uid}/n`).where('pend', '==', true).limit(100).get();
    const due = s.docs.filter((d) => (d.get('pushAt') || 0) <= now);
    if (!due.length) continue;
    let toks, actT;
    try { toks = await tokensOf(db, m.uid); actT = new Set(await tokensAct(db, m.uid, now)); } catch (e) {
      logger.error('secretary: push failed', { bizId: scope.bizId, name: e && e.name, code: e && e.code });
      out.pushErr = (out.pushErr || 0) + 1;
      continue;
    }
    // 16.11.2026: התראה נפרדת לכל פריט (בלי הגבלת כמות – החלטת בעל העסק), עם התוכן שלו והמזהה שלו
    const b = db.batch(), badT = new Set();
    let any = false, errd = false;
    for (const d of due) {
      let sent = 0;
      if (toks.length) {
        try {
          const live = toks.filter((t) => !badT.has(t));
          const res = live.length ? await sendItem(opts.send || fcmSend, live, actT, noteMsg(d.data(), d.id), { uid: m.uid, bizId: scope.bizId }, { bizId: scope.bizId, uid: m.uid, kind: 'sec', id: d.id, acts: ['done', 'h1', 'd1'], show: 'done,h1,d1', now }) : [];
          sent = res.filter((x) => x.ok).length;
          res.filter((x) => !x.ok && BAD_TOKEN.includes(x.code)).forEach((x) => badT.add(x.token));
        } catch (e) {
          // תיקון סבב 1: תקלה בשליחה לא עוצרת את שאר העסק. הפריט הזה נשאר ממתין ויישלח בריצה הבאה
          if (!errd) logger.error('secretary: push failed', { bizId: scope.bizId, name: e && e.name, code: e && e.code });
          errd = true;
          continue;
        }
      }
      b.update(d.ref, { pend: false, pushed: sent ? now : 0 });
      if (sent) any = true;
    }
    if (errd) out.pushErr = (out.pushErr || 0) + 1;
    await b.commit();
    try { await dropTokens(db, m.uid, [...badT]); } catch (e) { logger.warn('secretary: drop tokens failed', { bizId: scope.bizId }); }
    if (any) out.pushed++;
  }

  const b = db.batch();
  b.set(db.doc('sec_cfg/rem'), Object.assign({ upd: now }, upd), { merge: true });
  for (const l of logs) b.set(db.collection('sec_log').doc(), l);
  await b.commit();
  return out;
}

// כל העסקים שהתוספת פעילה אצלם; תקלה בעסק אחד לא עוצרת את האחרים (כמו בגיבוי)
async function forAll(fn, opts, label) {
  const o = opts || {};
  const res = {}, errors = [];
  // רק עסקים שהתוספת פעילה אצלם בפועל (bizzesWith מוסיף את לארג' פעמי במצב legacy בלי לבדוק את המתג). מנותק – לא נוגעים (95)
  const list = o.bizzes || (await T.bizzesWith('secretary')).filter((b) => b.features && b.features.secretary === true);
  for (const biz of list) {
    if (biz.status !== 'active' && !o.bizzes) { res[biz.bizId] = { skipped: 'suspended' }; continue; }
    try { res[biz.bizId] = await T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => fn(o)); } catch (e) {
      errors.push({ bizId: biz.bizId, reason: String(e && (e.code || e.name) || 'error').slice(0, 60) });
      logger.error('secretary: ' + label + ' failed for business', { bizId: biz.bizId, name: e && e.name, code: e && e.code });
    }
  }
  return { res, errors };
}
const runRemind = (opts) => forAll(remindBiz, opts, 'remind');

// =====================================================================================
// secDaily – שמירה ומחיקה לפי 9.5 (91–95): שיחות הצ'אט – 12 חודשים; רשימת ההתראות – 12 חודשים (הנחה, כמו הצ'אט);
// יומן הפעולות – 24 חודשים, ולא נמחק מוקדם. עסק שהתוספת נותקה בו – לא נוגעים (95: הנתונים נשמרים עד בקשת מחיקה).
// =====================================================================================
const monthsAgo = (ms, k) => { const d = new Date(ms); d.setUTCMonth(d.getUTCMonth() - k); return d.getTime(); };
async function delWhere(db, path, cutoff) {
  let n = 0;
  for (;;) {
    const s = await db.collection(path).where('t', '<', cutoff).limit(400).get();
    if (s.empty) return n;
    const b = db.batch(); s.docs.forEach((d) => b.delete(d.ref)); await b.commit();
    n += s.size;
    if (s.size < 400) return n;
  }
}
async function dailyBiz(opts) {
  const db = T.tdb();
  const now = opts.now || Date.now();
  const c12 = monthsAgo(now, 12), c24 = monthsAgo(now, 24);
  const out = { chat: 0, notes: 0, log: 0 };
  for (const p of await db.collection('sec_chat').listDocuments()) out.chat += await delWhere(db, `sec_chat/${p.id}/m`, c12);
  for (const p of await db.collection('sec_note').listDocuments()) out.notes += await delWhere(db, `sec_note/${p.id}/n`, c12);
  out.notes += await delWhere(db, 'sec_cmt', c12);
  await delWhere(db, 'sec_cmtq', now - require('./lib/sec-cmt').Q_TTL); // תור הזיהוי – מה שלא עובד תוך 3 ימים // 24.11.2026: הצעות התחייבות (עם קטע מההודעה) – 12 חודשים, כמו ההתראות
  out.log = await delWhere(db, 'sec_log', c24);
  out.log += await delWhere(db, 'sec_mlog', c24); // 15.11.2026: יומן "נשלח לבד" – כמו sec_log, 24 חודשים
  out.inbox = await require('./secretary-wa')._core.shrinkOld(db, c12); // שלב 5: הודעות ווצאפ וטיוטות בנות יותר מ-12 חודשים – רק תקציר (9.5)
  await require('./secretary-wa-bot')._core.daily(db, now).catch(() => 0); // 28.12.2026 (הבוט בווצאפ): קטגוריה שהסתיימה, ומחיקת פרטי פונים 6 חודשים אחרי הסגירה
  await require('./secretary-mrq')._core.idle(db, now).catch(() => 0); // 29.11.2026 (בקשות מנהלים): שיחת בירור בלי מענה 7 ימים – הופסקה + התראה
  const iv = await require('./secretary-inv')._core.retention(db, now); // שלב 7: עותק בתור של חשבונית שאושרה / קובץ שנדחה – 30 יום (9.5); תפיסה שלא הושלמה – 24 שעות (4.7)
  if (out.chat || out.notes || out.log || out.inbox || iv.purged) await db.collection('sec_log').doc().set(logData('', 'auto', 'retention', { note: 'chat=' + out.chat + ',notes=' + out.notes + ',log=' + out.log + ',inbox=' + out.inbox + (iv.purged ? ',inv=' + iv.purged : '') }));
  return out;
}
const runSecDaily = (opts) => forAll(dailyBiz, opts, 'daily');

// =====================================================================================
// secNotes – רשימת ההתראות של המנהל + פעולות על תזכורת (76: לשנות מספר חזרות או לבטל; "טופל")
// =====================================================================================
// "תזכירי לי שוב" (15.11.2026, סעיף 7): ההתראה של המנהל עצמו (sec_note/{uid}) חוזרת ברגע שבחר – באפליקציה ובטלפון.
// זמן שהמנהל בחר במפורש יוצא בזמן הזה גם בשעות השקטות (pushAt = at). עד אז היא לא ברשימה (at בעתיד). התראה שנסגרה (טופלה) – נפתחת מחדש;
// התראה שכבר לא רלוונטית (gone) – לא. חזרות (rep): אם נשארו – הבאה ביום העסקים שאחרי הזמן שנבחר (לא לפניו). עד 60 יום, לפחות דקה קדימה.
// מחזיר { at, l }. גם מ"↩ תגובה" על התראה (secLearn, "תשלחי שוב בעוד שעה")
async function snooze(db, uid, id, at, now, by) {
  if (!R.snzOk(at, now)) throw bad('bad-at', 'אפשר לבחור זמן מעכשיו ועד 60 יום קדימה');
  const ref = db.doc(`sec_note/${uid}/n/${id}`);
  const s = await ref.get();
  if (!s.exists) throw pre('not-found', 'ההתראה לא נמצאה');
  const x = s.data();
  if (x.st === 'gone') throw pre('gone', 'ההתראה הזו כבר לא רלוונטית');
  if (Number.isFinite(x.until) && at >= x.until) throw pre('too-late', 'בזמן הזה כבר יהיה מאוחר מדי לטפל בזה');
  const b = db.batch();
  b.update(ref, { st: 'open', at, pushAt: at, pend: true, seen: false, n: (x.n || 1) + 1, snz: at, nextAt: x.rep > 0 ? R.nextBizMorning(at) : FieldValue.delete() });
  b.set(db.collection('sec_log').doc(), logData(uid, 'mgr', 'remSnooze', { tgt: id, note: by + ':' + new Date(at).toISOString().slice(0, 16) }));
  await b.commit();
  return { at, l: R.whenL(at, now) };
}

// "טופל" – מהאפליקציה (secNotes op:'done') ומהכפתור בהתראה (pushAct, by = 'push'). אותה התנהגות; מהכפתור נרשם גם המקור ביומן
async function doneNote(db, uid, id, by) {
  const ref = db.doc(`sec_note/${uid}/n/${id}`);
  const s = await ref.get();
  if (!s.exists) throw pre('not-found', 'ההתראה לא נמצאה');
  const b = db.batch();
  b.update(ref, { st: 'done', nextAt: FieldValue.delete(), pend: false, seen: true });
  b.set(db.collection('sec_log').doc(), logData(uid, 'mgr', 'remDone', by && by !== 'app' ? { tgt: id, note: by } : { tgt: id }));
  await b.commit();
}

async function secNotes(request) {
  const input = inputObject(request);
  const op = ['list', 'seen', 'done', 'reps', 'snooze'].includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const { who, db } = await gate(request, { consent: true });
  const col = db.collection(`sec_note/${who.uid}/n`);
  const now = Date.now();
  if (op === 'list') {
    const s = await col.orderBy('at', 'desc').limit(80).get();
    const L = s.docs.filter((d) => (d.get('at') || 0) <= now).slice(0, 60).map((d) => {
      const x = d.data();
      const o = { id: d.id, k: x.k, typ: x.typ || '', title: x.title || '', body: x.body || '', at: x.at || 0, t: x.t || 0, seen: x.seen === true, st: x.st || 'open', rep: x.rep || 0, n: x.n || 1 };
      if (x.ref && x.k === 'rep') o.ref = x.ref;
      // 17.11.2026: "המזכירה שואלת לגבי מייל" – מזהה המייל, כדי לענות לה ולטפל במייל מתוך ההתראה עצמה
      const mk = /^mailask\|(g[0-9a-f]{40})$/.exec(String(x.key || ''));
      if (mk) o.mail = mk[1];
      // 29.11.2026 (שלב 6): התראות כלל לקוח – מזהה הכלל (בוצע לבד: כפתור ביטול) או מזהה המייל (לא בוצע לבד: פתיחת התוכנית)
      const cr = /^crule\|([A-Za-z0-9_-]{1,128})\|g[0-9a-f]{40}$/.exec(String(x.key || ''));
      if (cr) o.crule = cr[1];
      const cn = /^cruleno\|(g[0-9a-f]{40})\|/.exec(String(x.key || ''));
      if (cn) o.cmail = cn[1];
      // 29.11.2026 (מילוי טפסים שלב 6): "יש טופס במייל – למלא?" – מזהה המייל וסוג הטופס (קובץ / קישור), לכפתורים "כן, למלא" / "לא"
      const fmk = /^form\|(g[0-9a-f]{40})\|(att|url)$/.exec(String(x.key || ''));
      if (fmk) { o.fmail = fmk[1]; o.fk = fmk[2]; }
      // 23.11.2026: התראות מייל ו-Google נשמרות עם typ 'wa' (notifyMgrs) – המקור לפי תחילית המפתח, לסימון נכון ולכפתור "חיבור מחדש"
      const sk = /^([a-z-]+)\|/.exec(String(x.key || ''));
      if (sk && x.typ === 'wa') {
        if (sk[1] === 'gexp') { o.src = /^הסנכרון עם יומן Google/.test(String(x.body || '')) ? 'cal' : 'mail'; o.gx = 1; }
        else if (sk[1] === 'gcalon') o.src = 'cal';
        else if (MAIL_KEYS.has(sk[1])) o.src = 'mail';
      }
      return o;
    });
    return { ok: true, notes: L, unseen: L.filter((x) => !x.seen).length, types: Object.fromEntries(Object.entries(R.TYPES).map(([k, v]) => [k, v.l])) };
  }
  if (op === 'seen') {
    const ids = Array.isArray(input.ids) ? input.ids.filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 100) : [];
    if (!ids.length) throw bad('bad-id', 'מזהה לא תקין');
    const snaps = await db.getAll(...ids.map((i) => col.doc(i)));
    const b = db.batch(); let n = 0;
    for (const s of snaps) if (s.exists && s.get('seen') !== true) { b.update(s.ref, { seen: true }); n++; }
    if (n) await b.commit();
    return { ok: true, n };
  }
  const id = typeof input.id === 'string' && ID_RE.test(input.id) ? input.id : null;
  if (!id) throw bad('bad-id', 'מזהה לא תקין');
  if (op === 'snooze') {
    // 15.11.2026 (סעיף 7): "תזכירי לי שוב" – at (ms) או when:'morning' (יום העסקים הבא 08:00)
    const at = input.when === 'morning' ? R.snzMorning(now) : (Number.isFinite(input.at) ? Math.floor(input.at / 60e3) * 60e3 : NaN);
    const out = await snooze(db, who.uid, id, at, now, 'app');
    return { ok: true, id, at: out.at, l: out.l };
  }
  if (op === 'done') { await doneNote(db, who.uid, id, 'app'); return { ok: true, id }; }
  const ref = col.doc(id);
  const s = await ref.get();
  if (!s.exists) throw pre('not-found', 'ההתראה לא נמצאה');
  // reps
  if (!Number.isInteger(input.n) || input.n < 0 || input.n > 3) throw bad('bad-reps', 'מספר חזרות: 0 עד 3');
  if (s.get('k') !== 'rem') throw pre('no-repeat', 'אפשר לשנות חזרות רק בתזכורת');
  const open = s.get('st') === 'open' && input.n > 0;
  const b = db.batch();
  b.update(ref, { rep: input.n, nextAt: open ? (s.get('nextAt') || R.nextBizMorning(now)) : FieldValue.delete() });
  b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'remReps', { tgt: id, note: String(input.n) }));
  await b.commit();
  return { ok: true, id };
}

// =====================================================================================
// secReports – "דוחות ותובנות" (8.2 מסך 7): הדוחות של המנהל עצמו; "סמן כטופל" לתובנה. "לא רלוונטי" – secPrefs op:'notRelevant' (56, 90 יום)
// =====================================================================================
async function secReports(request) {
  const input = inputObject(request);
  const op = ['list', 'get', 'done'].includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const { who, db } = await gate(request, { consent: true });
  if (op === 'list') {
    const s = await db.collection('sec_rep').where('uid', '==', who.uid).limit(300).get();
    const L = s.docs.map((d) => ({ id: d.id, kind: d.get('kind'), title: d.get('title') || '', key: d.get('key') || '', t: d.get('t') || 0, why: d.get('why') || '' })).sort((a, b) => b.t - a.t).slice(0, 100);
    return { ok: true, reports: L };
  }
  const id = typeof input.id === 'string' && ID_RE.test(input.id) ? input.id : null;
  if (!id) throw bad('bad-id', 'מזהה לא תקין');
  const ref = db.doc('sec_rep/' + id);
  const s = await ref.get();
  if (!s.exists || s.get('uid') !== who.uid) throw pre('not-found', 'הדוח לא נמצא'); // דוח של מנהל אחר – כאילו לא קיים
  if (op === 'get') { const x = s.data(); return { ok: true, report: { id, kind: x.kind, title: x.title, key: x.key, t: x.t, secs: x.secs || [], ideas: x.ideas || [], done: x.done || [], src: x.src || '', why: x.why || '' } }; }
  const k = typeof input.key === 'string' ? input.key : '';
  if (!(s.get('ideas') || []).some((x) => x.key === k)) throw bad('bad-key', 'תובנה לא נמצאה');
  const b = db.batch();
  b.update(ref, { done: FieldValue.arrayUnion(k) });
  b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'insightDone', { tgt: id, note: k.slice(0, 120) }));
  await b.commit();
  return { ok: true, id, key: k };
}

// =====================================================================================
// secHistory – מחיקה יזומה של ההיסטוריה של המנהל (93: אישור כפול; נרשם ביומן). המחיקה רק בשרת.
//   op:'ask' – מחזיר כמה יימחק + קוד אישור חד־פעמי ל-10 דקות. op:'del' – רק עם הקוד ו-sure:true. בלי – נדחה.
//   נמחקים: שיחת הצ'אט של המנהל, רשימת ההתראות שלו והדוחות שלו. יומן הפעולות (sec_log) לא נמחק (10.7).
// =====================================================================================
const DEL_MS = 10 * 60000;
async function secHistory(request) {
  const input = inputObject(request);
  const op = ['ask', 'del'].includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const { who, db } = await gate(request, { consent: true });
  const tokRef = db.doc('sec_cfg/del_' + who.uid);
  const chat = db.collection(`sec_chat/${who.uid}/m`), notes = db.collection(`sec_note/${who.uid}/n`), reps = db.collection('sec_rep').where('uid', '==', who.uid);
  const now = Date.now();
  if (op === 'ask') {
    const [a, b2, c] = await Promise.all([chat.count().get(), notes.count().get(), reps.count().get()]);
    const tok = crypto.randomBytes(16).toString('hex');
    const b = db.batch();
    b.set(tokRef, { h: crypto.createHash('sha256').update(tok).digest('hex'), exp: now + DEL_MS });
    b.set(db.collection('sec_log').doc(), logData(who.uid, 'mgr', 'histAsk'));
    await b.commit();
    return { ok: true, token: tok, exp: now + DEL_MS, counts: { chat: a.data().count, notes: b2.data().count, reports: c.data().count } };
  }
  if (typeof input.token !== 'string' || !input.token || input.sure !== true) throw pre('need-confirm', 'צריך אישור שני כדי למחוק את ההיסטוריה');
  const h = crypto.createHash('sha256').update(input.token).digest('hex');
  await db.runTransaction(async (tx) => {
    const s = await tx.get(tokRef);
    if (!s.exists || s.get('h') !== h || !(s.get('exp') > now)) throw pre('bad-confirm', 'האישור פג או לא תקין. התחילו שוב.');
    tx.delete(tokRef); // חד־פעמי
  });
  const n = { chat: 0, notes: 0, reports: 0 };
  const drain = async (q, k) => { for (;;) { const s = await q.limit(400).get(); if (s.empty) return; const b = db.batch(); s.docs.forEach((d) => b.delete(d.ref)); await b.commit(); n[k] += s.size; if (s.size < 400) return; } };
  await drain(chat, 'chat'); await drain(notes, 'notes'); await drain(reps, 'reports');
  // 7.12.2026 (זיכרון משותף, תיקון בדיקה כוללת, ליקוי 4): גם הידע העסקי שנלמד מהשיחות של המנהל הזה (sec_kn, src.uid) – יוצא מהרשימה והטביעה נכנסת ל-tomb (לא נלמד שוב).
  //   המאגר הכללי (sec_gk) לא נמחק: הפריטים בו כלליים ובלי מקור מזהה (src = עסק + זמן בלבד). כשל – לא מפיל את מחיקת ההיסטוריה (נרשם ביומן)
  let kd = 0;
  try { kd = (await require('./lib/sec-agent-kn').op(db, 'kn', { op: 'delBySrc', uid: who.uid }, { now: Date.now() })).deleted || 0; } catch (e) { kd = -1; logger.warn('secHistory: knowledge delete failed', { code: e && e.code }); }
  await db.collection('sec_log').doc().set(logData(who.uid, 'mgr', 'histDel', { note: 'chat=' + n.chat + ',notes=' + n.notes + ',reports=' + n.reports + ',kn=' + kd }));
  return { ok: true, deleted: n };
}

exports.secNotes = onCall(wrap('secNotes', secNotes));
exports.secReports = onCall(wrap('secReports', secReports));
exports.secHistory = onCall(wrap('secHistory', secHistory));
// מתוזמנות – אזור אחד בלבד (ריצה כפולה = התראות כפולות), כמו secBackupDaily
// 24.11.2026 (גיטי, סבב 3 חלק ב): אחרי התזכורות – תור זיהוי ההתחייבויות (lib/sec-cmt.js), בתקציב זמן כולל. לכן המפתח של ה-AI כאן
const runCmt = (opts) => forAll((o) => require('./lib/sec-cmt').runSafe(T.tdb(), o), Object.assign({ deadline: Date.now() + require('./lib/sec-cmt').BUDGET_MS }, opts), 'cmt');
exports.secRemind = onSchedule({ region: LEGACY_REGION, schedule: 'every 15 minutes', timeZone: R.TZ, timeoutSeconds: 300, memory: '256MiB', secrets: [require('./lib/sec-ai').GEMINI_API_KEY] }, async () => {
  const r = await runRemind({});
  try { await runCmt({}); } catch (e) { logger.warn('secretary: commitments queue failed', { name: e && e.name, code: e && e.code }); }
  try { await forAll((o) => require('./lib/sec-agent-mem').daySafe(T.tdb(), o), { deadline: Date.now() + require('./lib/sec-agent-mem').BUDGET_MS }, 'mem'); } catch (e) { logger.warn('secretary: memory summary failed', { name: e && e.name, code: e && e.code }); } // 2.12.2026 (גיטי, שלב 5): סיכום יומי לזיכרון – רק למי שהדגל agent דלוק לו
  try { await forAll((o) => require('./lib/sec-agent-job').runSafe(T.tdb(), o), { deadline: Date.now() + require('./lib/sec-agent-job').BUDGET_MS }, 'job'); } catch (e) { logger.warn('secretary: background jobs failed', { name: e && e.name, code: e && e.code }); } // 3.12.2026 (גיטי, שלב 6): משימות ברקע – אחרי התזכורות, ההתחייבויות והזיכרון; דגל כבוי = בלי קריאה ל-sec_job
  try { await forAll((o) => require('./lib/sec-agent-kn-learn').runSafe(T.tdb(), o), { deadline: Date.now() + require('./lib/sec-agent-kn-learn').BUDGET_MS }, 'kn'); } catch (e) { logger.warn('secretary: knowledge learning failed', { name: e && e.name, code: e && e.code }); } // 7.12.2026 (גיטי – זיכרון משותף, שלב 2): למידה ברקע – רק בעסק שהדגל kn דלוק בו; כבוי = רק קריאת sec_cfg/main
  logger.info('secretary: remind done', { bizzes: Object.keys(r.res).length, errors: r.errors.length });
  if (r.errors.length) throw new Error('secretary remind: ' + r.errors.length + ' errors');
});
exports.secDaily = onSchedule({ region: LEGACY_REGION, schedule: 'every day 04:15', timeZone: R.TZ, timeoutSeconds: 540, memory: '512MiB' }, async () => {
  const r = await runSecDaily({});
  logger.info('secretary: daily retention done', { bizzes: Object.keys(r.res).length, errors: r.errors.length });
  // 16.11.2026: אסימוני הכפתורים בהתראות (pact, בשורש) שפג תוקפם – נמחקים. תקלה כאן לא מפילה את הריצה
  try { const n = await require('./push-act')._core.cleanPact(Date.now()); if (n) logger.info('secretary: pact cleanup', { n }); } catch (e) { logger.warn('secretary: pact cleanup failed', { name: e && e.name, code: e && e.code }); }
  if (r.errors.length) throw new Error('secretary daily: ' + r.errors.length + ' errors');
});

Object.defineProperty(exports, '_core', { enumerable: false, value: { snooze, doneNote, runRemind, runCmt, remindBiz, runSecDaily, dailyBiz, pushText, noteMsg, androidOf, fcmPayload, sendItem, tokensOf, tokensAct, tokensRcv, ACT_DAYS, dropTokens, BAD_TOKEN, nid, monthsAgo } }); // dropTokens, BAD_TOKEN, fcmPayload, sendItem, tokensAct – גם ל-tasks-nudge.js (tkNudge); snooze, doneNote – גם ל-push-act.js
