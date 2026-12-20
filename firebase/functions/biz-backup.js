'use strict';
// איחוד הגיבויים (שלב 5א, 20.12.2026; החלטות בעל המוצר 41–43 ב-03-החלטות.md): גיבוי אחד יומי לענן לכל עסק + "שמור קובץ לטלפון" (באפליקציה).
//
// לפני האיחוד היו שני מנגנוני גיבוי לענן של האפליקציה:
//   א. "גיבוי אוטומטי ל-Firebase" (bkCloud באפליקציה): אוסף Firestore bk/ (meta, d{a|b}_N, f_<id>_N) – עותק אחד בלבד, לא מוצפן.
//      המנגנון הזה מתבטל: האפליקציה כבר לא כותבת אליו. הנתונים שבו נשארים לשחזור (bkCloudGet באפליקציה) ולדוחות לרו"ח (acct.js – גיבוי
//      חלופי כשאין קובץ מוצפן חדש יותר).
//   ב. "גיבוי אחרון" מוצפן (abkRun באפליקציה): Storage {prefix}app_backups/{uid}/bk-<זמן>-<אקראי>.lpb (AES-GCM, מפתח getBackupKey),
//      מצב בשרת: app_backup_status/{uid} (reportBackupStatus). זה המנגנון שנשאר – יומי (ואחרי שינוי, לכל היותר פעם ב-3 שעות) וידני.
//   השרת משלים את מה שאין במכשיר: אוספים שרק השרת כותב (שעון נוכחות, דוחות לרו"ח) – הקובץ srv_backups (למטה).
//
// bizBkDaily (מתוזמנת, כל לילה 03:50 שעון ישראל, אזור אחד): לכל עסק (כל b/*, וגם לארג' פעמי במצב legacy – בשורש; חוץ מעסק ההדגמה).
//   מגבלת זמן: אחרי 420 שניות לא מתחילים עסק חדש; הריצה הבאה ממשיכה ממנו (srv_backups/_night.json).
//   "גיבוי העסק" (מקור הדוחות, תנאי מחיקת bk) = רק קבצים של מנהל העסק בלי הגבלת סניפים או מנהל־על – לא של עובד:
//   1. גיבוי השרת: SRV_COLLS (רק מסמכים ברמה העליונה), JSON → gzip → AES-256-GCM (אותו פורמט של גיבוי הקופה, pos-backup.js),
//      מפתח לכל עסק: HKDF מ-BACKUP_MASTER_KEY עם המזהה 'srv:'+bizId. נשמר ב-{prefix}srv_backups/s<13 ספרות>[m|p].lpbk.
//      עסק בלי אף מסמך באוספים האלה – לא נכתב קובץ (אין מה לגבות).
//      לא מגובים: acctlog/q_* (מונה מכסה יומי – לא נתון), clkcfg/f_* (מוני קודים שגויים – שחזור שלהם היה נועל מחדש).
//   2. ניקוי (ההחלטה: כל גיבוי נשמר 90 יום): בכל תיקייה (app_backups/{uid}/ לכל משתמש, srv_backups/) – נמחק רק קובץ שנוצר לפני יותר מ-90 יום
//      (לפי timeCreated של Storage – שעון השרת, לא שם הקובץ ולא שעון הטלפון), ורק אם הקובץ החדש ביותר באותה תיקייה נפתח במלואו
//      (פענוח AES-GCM מלא במפתח שלו – סבב 2) ונוצר אחריו. הקובץ החדש ביותר בתיקייה לא נמחק לעולם (גם אם הוא ישן). שם קובץ לא מוכר – לא נמחק.
//   3. המנגנון שמתבטל (bk/ ב-Firestore): יום האיחוד נרשם פעם אחת לכל עסק – {prefix}srv_backups/_uni.json ({ at }, נוצר עם
//      ifGenerationMatch: 0, ולכן לא נדרס לעולם). bk/ נמחק רק כשכל התנאים מתקיימים: עברו 90 יום מיום האיחוד, עברו 90 יום מהעדכון האחרון
//      של bk/meta לפי זמן השרת (updateTime; אם התאריך שבתוכו מאוחר יותר – לפיו), ויש בעסק קובץ מוצפן של מנהל העסק שנפתח במלואו ונוצר אחרי זה.
//      מ-20.12.2026 (סבב 2) האפליקציה רק קוראת מ-bk/ (firestore.rules) – גם גרסה ישנה לא דורסת אותו. נמחקים רק מזהים
//      בתבנית של המנגנון (d[ab]_N, f_*_N), עד 2,000 בלילה; bk/meta – אחרון. כל ספק (meta לא קריא, אין תאריך) = לא מוחקים.
//
// bizBk({ op }) – רק מנהל העסק (admins, בלי הגבלת סניפים) או מנהל־על בתוך העסק. תמיד רק העסק של הקורא (T.tdb() / prefix):
//   st                         → { srv: [{ id, at, n, kind }], last: { srv, app }, old: { at } | null, keepDays }
//   now                        → גיבוי שרת ידני (kind 'manual'). לכל היותר פעם בדקה (אחרת מחזיר את האחרון).
//   restore { id, confirm:'שחזור' } → שחזור אוספי השרת מגיבוי: רק מסמכים שחסרים היום נכתבים. מסמך קיים לא נדרס ולא נמחק.
//                                     לפני השחזור – גיבוי של המצב הנוכחי (kind 'pre'). נרשם ב-audit.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');
const { deriveBackupKey } = require('./lib/backupKey');

const BACKUP_MASTER_KEY = defineSecret('BACKUP_MASTER_KEY');
const BACKUP_BUCKET = defineString('BACKUP_BUCKET', { default: '', description: 'שם ה-bucket של הגיבויים ב-Storage. ריק = ברירת המחדל של הפרויקט' });

// אוספים שרק השרת כותב, ושלא מגובים במקום אחר (הקופה – pos-backup.js, המזכירה – SEC_COLLS ב-secretary.js, נתוני המכשיר – app_backups).
// אוסף חדש של השרת שאין לו גיבוי משלו – מוסיפים כאן.
const SRV_COLLS = ['clk', 'clkreq', 'clkemp', 'clkcfg', 'acctcfg', 'acctlog'];
const SKIP = { acctlog: /^q_/, clkcfg: /^f_/ };
const KEEP_DAYS = 90;
const DAY = 864e5;
const ID_RE = /^s[0-9]{13}[mp]?$/;
const APP_RE = /\/bk-\d{8}T\d{6}(\.\d{3})?Z-[a-z0-9]+\.lpb$/;
const APP_MAGIC = Buffer.from([76, 80, 66, 49]); // "LPB1" – הקובץ המוצפן של האפליקציה (abkEnc)
const SRV_MAGIC = Buffer.from('LPBK1');
const BK_DOC_RE = /^(d[ab]_\d{1,4}|f_[A-Za-z0-9_-]{1,200}_\d{1,3})$/;
const PURGE_MAX = 2000;

const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
const pre = (reason, msg) => new HttpsError('failed-precondition', msg, { reason });
const nf = (reason, msg) => new HttpsError('not-found', msg, { reason });

function masterKey() {
  let v = '';
  try { v = BACKUP_MASTER_KEY.value(); } catch (e) { v = ''; }
  if (!v && process.env.FUNCTIONS_EMULATOR === 'true') v = process.env.BACKUP_MASTER_KEY || process.env.POS_TEST_BK_KEY || '';
  return v;
}
const keyOf = (bizId) => deriveBackupKey(masterKey(), 'srv:' + bizId);
const bucket = () => { const n = BACKUP_BUCKET.value(); return n ? getStorage().bucket(n) : getStorage().bucket(); };
const PB = () => require('./pos-backup')._core; // seal / open / enc / decv – אותו פורמט מוצפן של גיבוי הקופה
const srvDir = (prefix) => prefix + 'srv_backups/';
const appDir = (prefix) => prefix + 'app_backups/';
const tc = (f) => Date.parse((f.metadata && f.metadata.timeCreated) || '') || 0;

// ---------- גיבוי השרת ----------
async function dump(db) {
  const data = {}, cnt = {};
  for (const c of SRV_COLLS) {
    data[c] = {};
    let last = null, n = 0;
    for (;;) {
      let q = db.collection(c).orderBy('__name__').limit(500);
      if (last) q = q.startAfter(last);
      const s = await q.get();
      for (const d of s.docs) { if (SKIP[c] && SKIP[c].test(d.id)) continue; data[c][d.id] = PB().enc(d.data()); n++; }
      if (s.size < 500) break;
      last = s.docs[s.docs.length - 1];
    }
    cnt[c] = n;
  }
  return { data, cnt, n: Object.values(cnt).reduce((a, b) => a + b, 0) };
}
async function srvList(prefix) {
  const [files] = await bucket().getFiles({ prefix: srvDir(prefix) });
  return files.map((f) => { const id = f.name.slice(srvDir(prefix).length).replace(/\.lpbk$/, ''); return { f, id, at: Number((f.metadata.metadata || {}).at) || tc(f), t: tc(f), n: Number((f.metadata.metadata || {}).n) || 0, kind: (f.metadata.metadata || {}).kind || '' }; })
    .filter((x) => ID_RE.test(x.id) && x.f.name === srvDir(prefix) + x.id + '.lpbk').sort((a, b) => b.at - a.at);
}
// kind: 'auto' | 'manual' | 'pre'. auto בלי מסמכים – לא נכתב קובץ
async function srvBackupOnce(db, ctx, kind, by, now) {
  now = now || Date.now();
  const { data, cnt, n } = await dump(db);
  if (!n && kind === 'auto') return { skip: true, n: 0 };
  const id = 's' + String(now).padStart(13, '0') + (kind === 'pre' ? 'p' : kind === 'manual' ? 'm' : '');
  const file = PB().seal({ v: 1, kind: 'srv', biz: ctx.bizId, at: now, colls: SRV_COLLS, data }, keyOf(ctx.bizId));
  await bucket().file(srvDir(ctx.prefix) + id + '.lpbk').save(file, { resumable: false, contentType: 'application/octet-stream',
    metadata: { cacheControl: 'private, no-store', metadata: { at: String(now), n: String(n), kind, by: String(by || 'auto').slice(0, 128), cnt: JSON.stringify(cnt) } } });
  return { id, n, size: file.length };
}
async function srvRestore(db, ctx, id, who) {
  const f = bucket().file(srvDir(ctx.prefix) + id + '.lpbk');
  const [ex] = await f.exists();
  if (!ex) throw nf('no-backup', 'הגיבוי לא נמצא');
  const [buf] = await f.download();
  let obj;
  try { obj = PB().open(buf, keyOf(ctx.bizId)); } catch (e) { throw pre('bad-backup', 'קובץ הגיבוי לא תקין'); }
  if (!obj || obj.kind !== 'srv' || obj.biz !== ctx.bizId || !obj.data || typeof obj.data !== 'object') throw pre('bad-backup', 'הגיבוי שייך לעסק אחר או לא תקין');
  await srvBackupOnce(db, ctx, 'pre', who.uid);
  let n = 0, skipped = 0;
  for (const c of SRV_COLLS) {
    const docs = obj.data[c] && typeof obj.data[c] === 'object' ? obj.data[c] : {};
    const ids = Object.keys(docs).filter((d) => /^[A-Za-z0-9_.-]{1,200}$/.test(d) && !(SKIP[c] && SKIP[c].test(d)));
    for (let i = 0; i < ids.length; i += 200) {
      const part = ids.slice(i, i + 200), refs = part.map((d) => db.doc(c + '/' + d));
      const ss = await db.getAll(...refs);
      const b = db.batch();
      let w = 0;
      ss.forEach((s, k) => { if (s.exists) { skipped++; return; } b.create(refs[k], PB().decv(docs[part[k]])); w++; });
      if (w) await b.commit();
      n += w;
    }
  }
  await db.collection('audit').doc().set({ by: who.uid, t: Date.now(), act: 'bizBkRestore', note: id });
  return { ok: true, n, skipped };
}

// ---------- פענוח (סבב 2: "תקין" = פענוח מלא, לא רק כותרת) ----------
// הקובץ של האפליקציה (abkEnc): "LPB1" + IV(12) + AES-GCM(JSON) + תג(16), additionalData 'large-pami:'+uid, מפתח getBackupKey של המשתמש
function openApp(buf, uid) {
  if (!Buffer.isBuffer(buf) || buf.length < 33 || !buf.subarray(0, 4).equals(APP_MAGIC)) throw new Error('bad app backup');
  const d = crypto.createDecipheriv('aes-256-gcm', deriveBackupKey(masterKey(), uid), buf.subarray(4, 16));
  d.setAAD(Buffer.from('large-pami:' + uid, 'utf8'));
  d.setAuthTag(buf.subarray(buf.length - 16));
  const o = JSON.parse(Buffer.concat([d.update(buf.subarray(16, buf.length - 16)), d.final()]).toString('utf8'));
  if (!o || typeof o !== 'object' || !o.data || typeof o.data !== 'object') throw new Error('bad app backup');
  return o;
}
async function appOk(x) { try { const [buf] = await x.f.download(); openApp(buf, x.uid); return true; } catch (e) { return false; } }
async function srvOk(x, bizId) {
  try { const [buf] = await x.f.download(); const o = PB().open(buf, keyOf(bizId)); return !!o && o.kind === 'srv' && o.biz === bizId && !!o.data; } catch (e) { return false; }
}
// "גיבוי העסק" = רק קבצים של מי שהוא כרגע מנהל העסק בלי הגבלת סניפים, או מנהל־על (סבב 2, ליקוי 1). קובץ בתיקייה של עובד לא נחשב
async function mgrOf(prefix) {
  const db = getFirestore(), memo = {};
  return async (uid) => {
    if (!(uid in memo)) {
      const [a, sa] = await Promise.all([db.doc(prefix + 'admins/' + uid).get(), db.doc('superadmins/' + uid).get()]);
      memo[uid] = sa.exists || (a.exists && !Array.isArray(a.get('br')));
    }
    return memo[uid];
  };
}

// ---------- ניקוי: 90 יום, ורק כשיש קובץ חדש ותקין יותר באותה תיקייה ----------
// files: [{ f, t, ... }] של תיקייה אחת; ok(x) – פענוח מלא של הקובץ החדש ביותר. מחזיר את הקבצים שמותר למחוק
async function prunable(files, ok, now) {
  if (files.length < 2) return [];
  const s = files.slice().sort((a, b) => b.t - a.t);
  const top = s[0];
  const cand = s.slice(1).filter((x) => x.t && x.t < now - KEEP_DAYS * DAY && x.t < top.t);
  if (!cand.length || !top.t) return [];
  if (!(await ok(top))) return []; // הקובץ החדש ביותר לא נפתח – לא מוחקים כלום בתיקייה
  return cand;
}
async function pruneBiz(ctx, now) {
  const out = { app: 0, srv: 0 };
  const [af] = await bucket().getFiles({ prefix: appDir(ctx.prefix) });
  const byUid = {};
  for (const f of af) {
    const rest = f.name.slice(appDir(ctx.prefix).length), m = /^([A-Za-z0-9_-]{1,128})\/[^/]+$/.exec(rest);
    if (!m || !APP_RE.test(f.name)) continue; // שם לא מוכר – לא נוגעים
    (byUid[m[1]] = byUid[m[1]] || []).push({ f, t: tc(f), uid: m[1] });
  }
  for (const list of Object.values(byUid)) for (const x of await prunable(list, appOk, now)) { await x.f.delete({ ignoreNotFound: true }); out.app++; }
  const sl = (await srvList(ctx.prefix)).map((x) => ({ f: x.f, t: x.t }));
  for (const x of await prunable(sl, (x) => srvOk(x, ctx.bizId), now)) { await x.f.delete({ ignoreNotFound: true }); out.srv++; }
  return out;
}
// הקבצים המוצפנים החדשים ביותר של האפליקציה בעסק – רק של מנהל העסק / מנהל־על (mgrOf).
// full: פענוח מלא (מחזיר גם obj); אחרת – רק כותרת (למסך המצב). acct.js משתמש בזה (full) כמקור לדוחות
async function appLatest(prefix, max, full) {
  const [af] = await bucket().getFiles({ prefix: appDir(prefix) });
  const list = af.filter((f) => APP_RE.test(f.name) && /^[A-Za-z0-9_-]{1,128}\/[^/]+$/.test(f.name.slice(appDir(prefix).length)))
    .map((f) => ({ f, t: tc(f), uid: f.name.slice(appDir(prefix).length).split('/')[0], size: Number(f.metadata.size) || 0 })).sort((a, b) => b.t - a.t);
  const isMgr = await mgrOf(prefix);
  const out = [];
  for (const x of list) {
    if (out.length >= (max || 1)) break;
    if (!(await isMgr(x.uid))) continue;
    if (full) { try { const [buf] = await x.f.download(); x.obj = openApp(buf, x.uid); out.push(x); } catch (e) { /* לא נפתח – הבא */ } } else if (await headOk(x.f, APP_MAGIC)) out.push(x);
  }
  return out;
}
async function headOk(f, magic) {
  if ((Number(f.metadata.size) || 0) < 33) return false;
  try { const [b] = await f.download({ start: 0, end: magic.length - 1 }); return Buffer.from(b).subarray(0, magic.length).equals(magic); } catch (e) { return false; }
}

// ---------- המנגנון שמתבטל: bk/ ----------
async function uniAt(ctx, now) {
  const f = bucket().file(srvDir(ctx.prefix) + '_uni.json');
  const [ex] = await f.exists();
  if (!ex) {
    // ifGenerationMatch: 0 – נוצר רק אם אין קובץ (בשתי ריצות במקביל – אחת מצליחה, השנייה קוראת את הקיים)
    try { await f.save(JSON.stringify({ at: now }), { resumable: false, contentType: 'application/json', preconditionOpts: { ifGenerationMatch: 0 } }); } catch (e) { /* כבר קיים */ }
  }
  const [b] = await f.download();
  const at = Number(JSON.parse(b.toString('utf8')).at);
  if (!Number.isFinite(at) || at <= 0) throw new Error('bad uni marker');
  return at;
}
// גיל bk – לפי זמן השרת (updateTime של bk/meta), ולא לפי התאריך שהטלפון כתב (סבב 2, ליקוי 2). אם התאריך שבפנים מאוחר יותר – לפיו
async function bkOld(db) {
  const ms = await db.doc('bk/meta').get();
  if (!ms.exists) return null;
  let m = null;
  try { m = JSON.parse(String(ms.get('data') || '')); } catch (e) { m = null; }
  const d = m && typeof m.date === 'string' ? Date.parse(m.date) : NaN;
  const upd = ms.updateTime && typeof ms.updateTime.toMillis === 'function' ? ms.updateTime.toMillis() : NaN;
  if (!Number.isFinite(upd) || !Number.isFinite(d)) return { at: null, date: Number.isFinite(d) ? d : 0 };
  return { at: Math.max(upd, d), date: d };
}
async function purgeOld(db, ctx, now, uni) {
  const old = await bkOld(db);
  if (!old) return { st: 'none', del: 0 };
  if (!old.at) return { st: 'doubt', del: 0 }; // זמן לא קריא – לא מוחקים
  if (now - uni < KEEP_DAYS * DAY || now - old.at < KEEP_DAYS * DAY) return { st: 'keep', del: 0 };
  const [top] = await appLatest(ctx.prefix, 1, true);
  if (!top || top.t <= old.at) return { st: 'keep', del: 0 }; // אין גיבוי חדש יותר של מנהל העסק שנפתח במלואו – לא מוחקים
  let del = 0, rest = false;
  const s = await db.collection('bk').select().limit(PURGE_MAX + 1).get();
  const ids = s.docs.map((d) => d.id).filter((id) => BK_DOC_RE.test(id));
  rest = s.size > PURGE_MAX;
  for (let i = 0; i < Math.min(ids.length, PURGE_MAX); i += 400) {
    const b = db.batch();
    for (const id of ids.slice(i, i + 400)) { b.delete(db.doc('bk/' + id)); del++; }
    await b.commit();
  }
  if (!rest) { await db.doc('bk/meta').delete(); del++; }
  return { st: rest ? 'partial' : 'done', del };
}

// ---------- לילה ----------
// עסק ההדגמה (lib/demo-core.js) – לא מגובה ולא מנוקה: הנתונים מומצאים ומתאפסים כל לילה
const isDemo = (id) => { try { return require('./lib/demo-core').isDemoBiz(id); } catch (e) { return false; } };
async function allBizzes() {
  const db = getFirestore();
  const ids = (await db.collection('b').select().get()).docs.map((d) => d.id);
  if (!ids.includes(T.BIZ0)) ids.push(T.BIZ0);
  const out = [];
  for (const id of ids.sort()) { if (isDemo(id)) continue; const biz = await T.loadBiz(id); if (biz) out.push(biz); }
  return out;
}
async function nightBiz(db, ctx, now) {
  const res = { srv: null, prune: null, old: null };
  try { res.srv = await srvBackupOnce(db, ctx, 'auto', 'auto', now); } catch (e) { res.err = true; logger.error('biz-backup: srv failed', { bizId: ctx.bizId, name: e && e.name, reason: e && e.reason }); }
  try { res.prune = await pruneBiz(ctx, now); } catch (e) { res.err = true; logger.warn('biz-backup: prune failed', { bizId: ctx.bizId, name: e && e.name }); }
  try { res.old = await purgeOld(db, ctx, now, await uniAt(ctx, now)); } catch (e) { res.err = true; logger.warn('biz-backup: old failed', { bizId: ctx.bizId, name: e && e.name }); }
  return res;
}
// מגבלת זמן (540 שניות לריצה): לא מתחילים עסק חדש אחרי BUDGET_MS. מאיפה להמשיך – srv_backups/_night.json ({ next }),
// והריצה הבאה מתחילה ממנו (כך כל עסק מגיע לתורו גם כשיש הרבה עסקים)
const BUDGET_MS = 420e3;
const CUR = 'srv_backups/_night.json';
async function nightAll(opts) {
  const o = opts || {};
  const now = o.now || Date.now(), t0 = Date.now(), budget = o.budgetMs !== undefined ? o.budgetMs : BUDGET_MS;
  const list = o.bizzes || await allBizzes();
  let start = 0;
  try { const [b] = await bucket().file(CUR).download(); const nx = String(JSON.parse(b.toString('utf8')).next || ''); const i = list.findIndex((x) => x.bizId === nx); if (i > 0) start = i; } catch (e) { /* אין – מההתחלה */ }
  const order = list.slice(start).concat(list.slice(0, start));
  const out = {};
  let next = '';
  for (let i = 0; i < order.length; i++) {
    if (i > 0 && Date.now() - t0 > budget) { next = order[i].bizId; break; }
    const biz = order[i];
    if (isDemo(biz.bizId)) continue;
    const prefix = T.bizPrefix(biz);
    try { out[biz.bizId] = await T.runInBiz({ bizId: biz.bizId, prefix, biz }, () => nightBiz(T.tdb(), { bizId: biz.bizId, prefix }, now)); } catch (e) { logger.warn('biz-backup: night failed', { bizId: biz.bizId, name: e && e.name }); }
  }
  try { await bucket().file(CUR).save(JSON.stringify({ next, at: now }), { resumable: false, contentType: 'application/json' }); } catch (e) { logger.warn('biz-backup: cursor save failed', { name: e && e.name }); }
  if (next) logger.warn('biz-backup: time budget reached, continuing next run', { next, done: Object.keys(out).length, total: list.length });
  return Object.defineProperty(out, '_next', { enumerable: false, value: next });
}

// ---------- bizBk ----------
async function gate(request) {
  const who = await requireStaff(request);
  if (who.role !== 'manager') throw deny('manager-only', 'גיבוי ושחזור – למנהל העסק בלבד');
  if (!who.superadmin && who.admin && who.admin.exists && Array.isArray(who.admin.get('br'))) throw deny('br-limited', 'גיבוי ושחזור – רק למנהל בלי הגבלת סניפים');
  return { who, db: T.tdb(), ctx: { bizId: who.bizId, prefix: who.prefix } };
}
async function api(request) {
  const input = inputObject(request);
  const op = input.op;
  if (!['st', 'now', 'restore'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  const { who, db, ctx } = await gate(request);
  if (op === 'st') {
    const [sl, app, old] = await Promise.all([srvList(ctx.prefix), appLatest(ctx.prefix, 1), bkOld(db)]);
    const srv = sl.slice(0, 30).map((x) => ({ id: x.id, at: x.at, n: x.n, kind: x.kind }));
    return { ok: true, srv, last: { srv: srv[0] ? srv[0].at : 0, app: app[0] ? app[0].t : 0 }, old: old ? { at: old.date || old.at || 0 } : null, keepDays: KEEP_DAYS };
  }
  if (op === 'now') {
    const [top] = await srvList(ctx.prefix);
    if (top && Date.now() - top.at < 60e3) return { ok: true, id: top.id, n: top.n, recent: true };
    return Object.assign({ ok: true }, await srvBackupOnce(db, ctx, 'manual', who.uid));
  }
  if (typeof input.id !== 'string' || !ID_RE.test(input.id)) throw bad('bad-input', 'קלט לא תקין');
  if (input.confirm !== 'שחזור') throw bad('no-confirm', 'חסר אישור שני');
  return srvRestore(db, ctx, input.id, who);
}
const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('biz-backup: bizBk failed', { name: e && e.name, code: e && e.code, reason: e && e.reason });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.bizBk = onCall({ secrets: [BACKUP_MASTER_KEY], timeoutSeconds: 300, memory: '512MiB' }, wrap(api));
exports.bizBkDaily = onSchedule({ region: LEGACY_REGION, schedule: '50 3 * * *', timeZone: 'Asia/Jerusalem', timeoutSeconds: 540, memory: '1GiB', secrets: [BACKUP_MASTER_KEY] },
  async () => { await nightAll(); });

Object.defineProperty(exports, '_core', { enumerable: false, value: {
  api: wrap(api), nightAll, nightBiz, srvBackupOnce, srvRestore, pruneBiz, purgeOld, uniAt, appLatest, srvList, masterKey, openApp, bkOld, isDemo, allBizzes,
  SRV_COLLS, SKIP, KEEP_DAYS, APP_RE, APP_MAGIC,
} });
