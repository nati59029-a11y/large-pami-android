#!/usr/bin/env node
'use strict';
// כלי העברת הנתונים של לארג' פעמי לעסק הראשון במבנה ריבוי העסקים (שלב 4, משימה 2026-11-05).
// הוראות מלאות: README.md. מסמך חזרה: ROLLBACK.md.
//
// עקרונות:
//  - ברירת המחדל: קריאה בלבד (readonly). כתיבה רק עם --mode write.
//  - המקור (האוספים בשורש) לא נמחק ולא מתעדכן, חוץ מהפקודה purge-root (מחיקת העותק הישן אחרי המעבר, באישור נפרד). הכתיבה רק ליעד b/<bizId>/..., למסמך העסק b/<bizId>,
//    וליצירה (בלבד) של users/<uid> חדשים. ראו ההגנות ב-fsrest.js.
//  - מסמך יעד שכבר קיים לא נדרס. שינוי בשני הצדדים = "התנגשות", מדווח ולא נכתב.
//  - בלי אמולטור (FIRESTORE_EMULATOR_HOST), חובה לעבור את בדיקת השומר (guard.js) באמצעות משתני סביבה.
//
// פקודות:
//   backup          גיבוי כל האוספים בשורש לקובץ JSON (--out)
//   dry-run         ספירה של מה שההעתקה תעשה, בלי לכתוב כלום
//   copy            העתקה / השלמה (אותה פקודה; בפעם הראשונה הכול חדש). דורש --mode write, --state, --backup
//   verify          השוואת ספירה וגיבוב לכל אוסף, מקור מול יעד, וקבצי Storage
//   compare-backup  השוואה מלאה של המקור (השורש) לקובץ גיבוי
//   report-since    דוח: מה נכתב ב-b/<bizId> מאז ההעתקה האחרונה (לפי קובץ המצב). לא כותב
//   set-dataroot    שינוי b/<bizId>.dataRoot ל-legacy או b (חזרה / מעבר). דורש --mode write
//   copy-docs       העתקה ממוקדת של מסמכים בודדים מהשורש (--paths a/1,b/2), גם אחרי המעבר. יצירה בלבד. דורש --mode write, --backup
//   purge-root      מחיקת העותק הישן בשורש אחרי המעבר (dataRoot=b). בלי --mode write: רק ספירה. עם --mode write: דורש
//                   --backup + --backup-gcs (גיבוי טרי שנשמר ב-bucket) ו-MIGRATE_PURGE_CONFIRM. מוחק רק מסמך שקיים גם ב-b/<bizId>

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { FsRest, scanTree, hashFields, MISSING, pmap, normTs } = require('./fsrest');
const { checkGuard, fromEnv, bucketBelongs } = require('./guard');

// firebase-admin שכבר מותקן בפונקציות השרת (בלי להוסיף תלות)
const requireFromFunctions = createRequire(path.join(__dirname, '..', 'functions', 'package.json'));

// ---- רשימות האוספים (לפי המיפוי של שלב 1, תוצרים/עזר/1-מיפוי-מלא.md סעיף ט, וחוקי השורש) ----
const COPY = [
  'admins', 'staff', 'cfg', 'bk', 'chunks', 'inbox', 'app_backup_status',
  'shelf', 'fb', 'tasks', 'supinv', 'appreq', 'closings', 'cashout', 'deposits', 'zlast',
  'yemot_items', 'yemot_line_backups', 'yemot_hook_usage', 'yemot_lexicon', 'yemot_fbsent', 'yemot_tzsend', // yemot_fbsent: לקוחות משוב שנשלחו לימות (2026-11-17); yemot_tzsend: שליחות צינתוק מהקו (2026-11-18)
  'yemot_promos', 'yemot_state', 'yemot_usage', 'yemot_test', 'voice_usage', 'scan_usage',
  'audit_log', 'table_bases', // אוספים שנמצאו בבדיקה 7.11 – הועברו בהחלטת המשתמש
  'ord', 'prod', 'stockLog', 'ordcfg', 'ordpay', 'private', // הזמנות שלב 1 (2026-11-08): לארג' פעמי ב-legacy כותב לשורש, באותם שמות כמו ב-b/{bizId}
  // סריקת חנות בתלת מימד (שלב 14, 15.11.2026): ב-legacy האוספים בשורש, באותם שמות כמו ב-b/{bizId}. תתי-האוספים (ver, bay, ph, ai, m) מועתקים עם ההורה.
  // קובצי התמונות כבר תחת b/largpeami/store3d/ ב-Storage בכל מצב, ולכן הנתיבים שבמסמכים נשארים נכונים אחרי ההעברה.
  // הזמנות ספק, מחירי לקוח וחובות לקוחות (#65, מוזג ל-main 15.11.2026): כללים רק תחת b/{bizId}; בבדיקת הייצור 15.11 לא היו מסמכים בשורש
  'supord', 'cprice', 'aralert', 'arcfg', 'ardoc', 'aralloc',
  's3br', 's3set', 'smap', 's3draft', 'sround', 'srun', 's3sum', 's3fix', 's3appeal', 's3short', 's3use', 's3perf', 's3qid', 's3ntf',
  // הקמת חנות (17.11.2026, שלב 3): תתי-האוספים n ו-cap מועתקים עם s3setup. התמונות כבר תחת b/largpeami/store3d/ ב-Storage.
  's3setup', 's3look',
  // משמרות (שלב 3, 18.11.2026, functions/shifts.js): השרת בלבד כותב דרך T.tdb(); ב-legacy בשורש, באותם שמות כמו ב-b/{bizId}
  'shf', 'shft', 'shfcfg', 'shfsent',
  // השלמה לפני ההעברה (15.11.2026): כל אוסף שהשרת כותב דרך T.tdb()/bizPrefix, או שיש לו כלל ב-b/{bizId} – ב-legacy נמצא בשורש.
  // תתי-האוספים (cust/p, pinv/p, rq/c, mq/p, sec_chat/m, sec_inv/p, sec_note/n, custBak/items, stockBak/items) מועתקים עם ההורה.
  'ptk', 'rtk', 'rq', 'mq', // משימות פרטיות, משימות חוזרות, בקשות, בקשות מנהל
  'grp', // קבוצות התכתבות (סבב 3, 17.11.2026): כלל ב-b/{bizId} וב-legacy בשורש; תתי-האוספים (m, m/p, r) כמו rq/c. סרטוני Storage (grpv/) לא מועתקים
  'grpSch', // הודעות מתוזמנות בקבוצות (30.11.2026): כלל ב-b/{bizId} וב-legacy בשורש – מועתק כמו grp
  'hsr', 'hsph', 'hsx', // חוסרים (18.11.2026): כלל ב-b/{bizId} וב-legacy בשורש; תת-האוסף p (תמונת המוצר) מועתק עם ההורה
  'pres', 'act', // נוכחות ויומן שימוש (23.11.2026): כלל ב-b/{bizId} וב-legacy בשורש
  'tkt', // תבניות משימה בענן (סבב 4, 18.11.2026): כלל ב-b/{bizId} וב-legacy בשורש; תת-האוסף p (תמונת דוגמה) מועתק עם ההורה
  'rv', // גלאי גרסת הכללים של מרכז העבודה במשימות (#74): מסמך rv/tk2 שלא קיים, אין כתיבה – נוסף כדי שהרשימה תכסה כל כלל ב-b/{bizId}
  'cust', 'custcfg', 'custBak', 'cardLog', 'cardQ', // לקוחות; custBak = גיבוי לפני "מחיקת כל הלקוחות" (customers.js)
  'cat', 'xfer', 'pinv', 'stockBak', // קטגוריות, העברות מלאי, חשבוניות מחיר; stockBak = גיבוי לפני "מחיקת כל המלאי" (orders.js)
  'impJobs', 'push_tokens', 'fn_rate', 'lineplan', 'lineLog', 'wv',
  // המזכירה העסקית: SEC_COLLS ב-functions/secretary.js (כולל sec_ord – הזמנות מהמייל, ו-sec_stq – מ-16.12.2026)
  'sec_cfg', 'sec_chat', 'sec_in', 'sec_draft', 'sec_inv', 'sec_facts', 'sec_rules', 'sec_cal', 'sec_mirror', 'sec_rep', 'sec_log',
  'sec_usage', 'sec_facts_sensitive', 'sec_note', 'sec_snd', 'sec_clean', 'sec_gcal', 'sec_learn', 'sec_ord', 'sec_wo', 'sec_bcat', 'sec_bs', 'sec_bq', 'sec_bcard', 'sec_mrule', 'sec_mlog', 'sec_cmt', 'sec_cmtq', 'sec_perm', 'sec_th', 'sec_crule', 'sec_fcard', 'sec_form', 'sec_mrq', 'sec_mem', 'sec_job', 'sec_actq', 'sec_kn', 'sec_prog', 'sec_stq', // sec_stq: שאלות פתוחות של בקשות צוות (נוסף 16.12.2026, ב-SEC_COLLS); sec_prog: מה גיטי עושה עכשיו (13.12.2026, lib/sec-prog.js) – ב-SEC_COLLS, לכן גם מועתק; sec_kn: מאגר הידע העסקי של גיטי (7.12.2026; שרת בלבד; sec_gk – המאגר הכללי – ב-SHARED); sec_actq: תור "לבד" של גיטי להוצאות/הכנסות (3.12.2026, שלב 7ב; שרת בלבד); sec_job: משימות ברקע של גיטי (3.12.2026; שרת בלבד); sec_mem: זיכרון אישי של גיטי לכל משתמש (2.12.2026; שרת בלבד); sec_mrq: בקשות מנהלים לעדכון האפליקציה (29.11.2026; שרת בלבד; תת-האוסף m מועתק עם ההורה); sec_form: טופס שהמזכירה ממלאת (29.11.2026); sec_fcard: כרטיס פרטי עסק לטפסים (29.11.2026; בנק/חתימה מוצפנים לפי bizId); sec_crule: כללי לקוח של המזכירה (29.11.2026); sec_th: "תטפלי בזה" (29.11.2026); sec_perm: הרשאות גיטי לכל מנהל (24.11.2026, סבב 4); sec_mrule/sec_mlog: #67 (צ'אט נקי), מוזג ל-main 15.11 אחרי ההעברה
  // קופה – pos (גל 2, 18.11.2026): קיימת רק במבנה b/{bizId} (השרת דוחה עסק legacy), ולכן אין לה מקור בשורש וההעתקה לא עושה בהם דבר.
  // נוספו כמו rv – כדי שהרשימה תכסה כל כלל ב-b/{bizId} וכל אוסף שהשרת כותב דרך T.tdb() (posalert, poslbl, poscnt, posbc, posbr – בלי כלל).
  // תתי-אוספים (prod/{id}/ph) מועתקים עם ההורה. postpl ו-posbug הם טבלאות שרת משותפות לכל העסקים – ב-SHARED.
  'possale', 'pospay', 'posret', 'posshift', 'posz', 'posdev', 'poscfg', 'promo', 'clubcfg', 'clublog', 'poslog', 'poserr', 'posconf',
  'posbk', 'posgift', 'posgiftlog', 'posclock', 'posimp', 'pos_income_daily', 'posreq', 'poscfglog', 'pospark', 'poscpn', 'pospin',
  'posalert', 'poslbl', 'poscnt', 'posbc', 'posbr', 'poscard', // poscard: גל 3 (19.11.2026) – חיובי אשראי במסוף מחובר
  'dr', 'drcfg', // main (#186–188, 23.11.2026): כללים רק תחת b/{bizId}, נוספו אחרי ההעברה – אין להם עותק בשורש
  'lblp', // מוצרים שהוקלדו ידנית במסך הדפסת המדבקות (main, 1d5a0bc): כלל ב-b/{bizId} וגם בשורש – נוסף 23.11.2026 כדי שבדיקה 13 תכסה אותו
  'lblt', 'lbls', // תבניות והגדרות מדבקות (24.11.2026): כלל ב-b/{bizId} וגם בשורש – כדי שבדיקה 13 תכסה אותם
  'qt', // הצעות מחיר (24.11.2026, functions/quotes.js): כלל ב-b/{bizId} וגם בשורש; תת-האוסף log מועתק עם ההורה – כדי שבדיקה 13 תכסה אותו
  'a4q', 'a4s', // הדפסת דפים רגילים A4 (22.12.2026): תור ההדפסה ומצב התחנה – כמו edbq / edbs
  'edbq', 'edbs', // הדפסת דף אכיל (26.11.2026): תור ההדפסה ומצב התחנה – כלל ב-b/{bizId} וגם בשורש; כדי שבדיקה 13 תכסה אותם
  'edbm', // דף אכיל מהמייל (28.11.2026): תיבת הקבצים מהמייל – כלל ב-b/{bizId} וגם בשורש. קובצי Storage (edb_mail/) לא מועתקים (נמחקים ממילא אחרי 14 יום)
  'edba', // הדפסת דף אכיל, סבב 5 (27.11.2026): אלבום דפים מוכנים – כלל ב-b/{bizId} וגם בשורש. קובצי Storage (edb_album/) לא מועתקים – כמו grpv
  'edbj', 'edbc', // דף אכיל, שלבים ב-ג (7.12.2026): edbj – מפרט זמני מהאפליקציה (השרת מוחק אחרי שימוש או אחרי יום; קובצי Storage edb_job/ לא מועתקים); edbc – זיכרון לקוח וסימון "לבד" (edbc/_auto), נכתב רק בשרת. כלל ב-b/{bizId} וגם בשורש, בלי תתי-אוספים – כדי שבדיקה 13 תכסה אותם
  // 22.12.2026 – כדי שבדיקה 13 תכסה אותם:
  'lblq', 'lblst', // תור הדפסת מדבקות ומצב תחנת המדבקות: כלל ב-b/{bizId} וגם בשורש
  'edbw', // אזהרות דף אכיל מהמייל: כלל ב-b/{bizId} וגם בשורש (השרת מוחק ישנות)
  'posprnq', 'posprns', 'posecode', 'posecodek', 'poseclk', // קופה: תור ותחנת הדפסת קבלות, קודי שעון (רק השרת), מונה שגיאות – רק תחת b/{bizId}, אין להם מקור בשורש
  'bake', // עלות מוצרי אפייה (main #248, 27.11.2026): כלל ב-b/{bizId} – נוסף כדי שבדיקה 13 תכסה אותו (חסר אחרי המיזוג)
];
// הזמנות אתר: נדחה לסבב נפרד (לפי התוכנית). מגובים, לא מועתקים.
const DEFERRED = [
  'site_income_daily', 'products', 'categories', 'settings', 'product_costs', 'wholesale_prices', 'photo_jobs',
  'customers', 'orders', 'invoices', 'wholesale_terms', 'payments', 'notifications', 'product_requests',
  'inspirations', 'event_types', 'quantity_rules', 'recognition_jobs', 'promotions', 'coupons', 'credits',
  'credit_rules', 'ai_usage', 'faqs', 'recipes', 'ai_conversations', 'staging_items',
];
// טבלאות שרת משותפות לכל העסקים (מפתח לפי bizId, נכתבות תמיד ב-getFirestore() בשורש): נשארות בשורש.
// מגובות, לא מועתקות, לא "לא ידוע", ולא מכשילות אימות. ב-compare-backup לא מושוות (עסקים אחרים כותבים אליהן כל הזמן).
// postpl (תבניות קופה לפי סוג עסק) ו-posbug (דיווחי תקלות קופה מכל העסקים) – קופה ש4, pos-cfg.js, נכתבות בשורש לכל העסקים.
const SHARED = ['sec_route', 'sec_mailroute', 'sec_oauth', 'sec_mailq', 'sec_edbq', 'sec_waq', 'mailRate', 'impQ', 'postpl', 'posbug', 'sec_gk']; // sec_gk: מאגר הידע הכללי של גיטי (7.12.2026) – משותף לכל העסקים, נשאר בשורש
// אוספים חדשים של ריבוי העסקים: לא מקור להעתקה. b לא נכלל אפילו בגיבוי (זה היעד)
const NEW_ROOT = ['users', 'superadmins'];
const FEATURES = ['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'];
const STORAGE_PREFIX = 'app_backups/';
// העסק היחיד שמותר להעתיק אליו (לארג' פעמי). עסק אחר = סירוב, כדי שטעות הקלדה לא תחשוף את הנתונים לעסק זר
const MIGRATION_BIZ = 'largpeami';
// גיבוי לפני ההעברה נשמר ב-bucket הפרטי של הפרויקט, בתיקייה הזו בלבד (יצירה בלבד, אף פעם לא דריסה)
const BACKUP_PREFIX = 'migrate_backups/';

// קבצים שהכלי כותב (גיבוי, מצב, דוח) אסורים בתוך תיקיית מאגר git: הם מכילים נתונים כספיים
function assertOutsideRepo(file) {
  let dir = path.dirname(path.resolve(file));
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) throw new Error('אסור לכתוב את ' + file + ' בתוך מאגר git (' + dir + '). כתבו לתיקייה זמנית מחוץ למאגר, למשל /tmp/lp-migrate/');
    const up = path.dirname(dir);
    if (up === dir) return;
    dir = up;
  }
}

// ---- פרמטרים ----
function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      const v = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
      o[k] = v;
    } else o._.push(a);
  }
  return o;
}

function log(...a) { console.log(...a); }

function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 1));
  fs.renameSync(tmp, file);
}

// ---- סביבה: אמולטור או פרויקט אמיתי (עם שומר) ----
function setup(args) {
  const project = args.project || process.env.MIGRATE_PROJECT;
  const bizId = args.biz || 'largpeami';
  const mode = args.mode || 'readonly';
  if (!/^[a-z0-9-]{3,30}$/.test(bizId)) throw new Error('מזהה עסק לא תקין: ' + bizId);
  if (mode !== 'readonly' && mode !== 'write') throw new Error('מצב לא מוכר: ' + mode);
  const emu = process.env.FIRESTORE_EMULATOR_HOST;
  const noStorage = !!args['no-storage'];
  const bucketName = args.bucket || process.env.MIGRATE_BUCKET || (emu && project ? project + '.appspot.com' : '');
  for (const k of ['out', 'state', 'report']) if (args[k] && args[k] !== 'true') assertOutsideRepo(args[k]);
  if (emu) {
    if (!/^demo-/.test(project || '')) throw new Error('באמולטור מותר רק פרויקט demo-*');
    // Storage חייב להיות מופנה גם הוא לאמולטור, אחרת firebase-admin היה פונה ל-bucket אמיתי בלי שומר
    if (!noStorage && !process.env.FIREBASE_STORAGE_EMULATOR_HOST && !process.env.STORAGE_EMULATOR_HOST) {
      throw new Error('מצב אמולטור בלי FIREBASE_STORAGE_EMULATOR_HOST: Storage היה פונה לענן. הגדירו אותו, או הוסיפו --no-storage');
    }
    if (!noStorage && !bucketBelongs(bucketName, project)) throw new Error('באמולטור ה-bucket חייב להיות של פרויקט הדמו (' + project + '.*), לא "' + bucketName + '"');
  } else {
    // פרויקט אמיתי: השומר חייב לעבור (כולל ה-bucket), והמצב שלו חייב להתאים למצב המבוקש
    if (!noStorage && !bucketName) throw new Error('חסר --bucket (שם ה-bucket של Storage בפרויקט)');
    const g = checkGuard({ ...fromEnv(), project, bucket: noStorage ? undefined : bucketName });
    if (!g.ok) throw new Error('השומר נכשל:\n - ' + g.errors.join('\n - '));
    if (mode === 'write' && g.mode !== 'write') throw new Error('מצב כתיבה לא אושר בשומר');
  }
  let tokenFn;
  if (emu) tokenFn = async () => 'owner';
  else {
    const { applicationDefault } = requireFromFunctions('firebase-admin/app');
    const cred = applicationDefault();
    let cached = null;
    tokenFn = async () => {
      if (!cached || cached.exp < Date.now() + 60000) {
        const t = await cred.getAccessToken();
        cached = { tok: t.access_token, exp: Date.now() + (t.expires_in || 3000) * 1000 };
      }
      return cached.tok;
    };
  }
  const fsr = new FsRest({ project, mode, bizId, token: tokenFn, emulatorHost: emu });
  return { project, bizId, mode, fsr, emu, args, bucketName };
}

let bucketCache = null;
function bucket(ctx) {
  if (bucketCache) return bucketCache;
  if (ctx.args['no-storage']) throw new Error('--no-storage: אין גישה ל-Storage');
  const name = ctx.bucketName;
  if (!bucketBelongs(name, ctx.project)) throw new Error('bucket לא שייך לפרויקט: ' + name);
  const { initializeApp, getApps } = requireFromFunctions('firebase-admin/app');
  const { getStorage } = requireFromFunctions('firebase-admin/storage');
  const app = getApps().find(a => a.name === 'migrate') || initializeApp({ projectId: ctx.project, storageBucket: name }, 'migrate');
  bucketCache = getStorage(app).bucket(name);
  return bucketCache;
}

async function listStorage(ctx, prefix) {
  const [files] = await bucket(ctx).getFiles({ prefix });
  return files.map(f => ({ name: f.name, size: Number(f.metadata.size), md5: f.metadata.md5Hash, contentType: f.metadata.contentType }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---- סיכומים ----
function topColl(rel) { return rel.split('/')[0]; }
function collSummary(map, colls) {
  const by = {};
  for (const c of colls) by[c] = [];
  for (const [rel, d] of map) { const c = topColl(rel); if (by[c]) by[c].push(rel + '\t' + d.hash); }
  const out = {};
  for (const c of colls) {
    const lines = by[c].sort();
    out[c] = {
      count: lines.length,
      countMissing: lines.filter(l => l.endsWith('\t' + MISSING)).length,
      hash: crypto.createHash('sha256').update(lines.join('\n')).digest('hex'),
    };
  }
  return out;
}

function classify(c) {
  if (COPY.includes(c)) return 'copy';
  if (DEFERRED.includes(c)) return 'deferred';
  if (SHARED.includes(c)) return 'shared';
  if (NEW_ROOT.includes(c)) return 'new';
  return 'unknown';
}

async function rootCollections(ctx) {
  return (await ctx.fsr.listCollectionIds('')).filter(c => c !== 'b');
}

// ---- 1. גיבוי ----
async function cmdBackup(ctx) {
  const out = ctx.args.out;
  if (!out) throw new Error('חסר --out (קובץ הגיבוי)');
  if (fs.existsSync(out)) throw new Error('קובץ הגיבוי כבר קיים, לא דורסים: ' + out);
  const takenAt = new Date().toISOString();
  const colls = await rootCollections(ctx);
  const map = await scanTree(ctx.fsr, '', colls);
  const docs = {};
  for (const [rel, d] of [...map].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    docs[rel] = d.missing ? { missing: true, hash: MISSING } : { hash: d.hash, updateTime: d.updateTime, fields: d.fields };
  }
  const sum = collSummary(map, colls);
  const collections = {};
  for (const c of colls) collections[c] = { ...sum[c], plan: classify(c) };
  let storage = [];
  try { storage = await listStorage(ctx, STORAGE_PREFIX); } catch (e) { if (!ctx.args['no-storage']) throw e; }
  const backup = { kind: 'lp-migrate-backup', version: 1, project: ctx.project, takenAt, collections, docs, storage };
  writeJsonAtomic(out, backup);
  // בדיקת סיבוב מלא: קוראים את הקובץ שנכתב ומחשבים מחדש את הגיבוב של כל מסמך
  const back = JSON.parse(fs.readFileSync(out, 'utf8'));
  let bad = 0;
  for (const [rel, d] of Object.entries(back.docs)) if (!d.missing && hashFields(d.fields) !== map.get(rel).hash) bad++;
  if (bad) throw new Error('בדיקת סיבוב של קובץ הגיבוי נכשלה: ' + bad + ' מסמכים');
  log(`גיבוי: ${Object.keys(docs).length} מסמכים ב-${colls.length} אוספים, ${storage.length} קבצי Storage → ${out}`);
  for (const c of colls) log(`  ${c}: ${collections[c].count} (${collections[c].plan}) ${collections[c].hash.slice(0, 16)}`);
  log('בדיקת סיבוב של קובץ הגיבוי: עברה (כל הגיבובים זהים אחרי קריאה חוזרת)');
  // שמירה ב-bucket הפרטי של הפרויקט (ברירת המחדל בתהליך הידני). יצירה בלבד, בשם ייחודי, אף פעם לא דריסה
  let uploaded = null;
  if (ctx.args.upload) {
    const tag = String(ctx.args['upload-tag'] || 'local').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'local';
    const dest = BACKUP_PREFIX + takenAt.replace(/[:.]/g, '-') + '_' + tag + '/backup.json';
    const f = bucket(ctx).file(dest);
    const [exists] = await f.exists();
    if (exists) throw new Error('קובץ גיבוי עם אותו שם כבר קיים ב-bucket, לא נדרס: ' + dest);
    await f.save(fs.readFileSync(out), { contentType: 'application/json', resumable: false, preconditionOpts: { ifGenerationMatch: 0 } });
    const [m] = await f.getMetadata();
    if (Number(m.size) !== fs.statSync(out).size) throw new Error('גודל קובץ הגיבוי ב-bucket לא תואם');
    uploaded = 'gs://' + ctx.bucketName + '/' + dest;
    log('הגיבוי נשמר ב-bucket הפרטי של הפרויקט: ' + uploaded);
  }
  const unknown = colls.filter(c => classify(c) === 'unknown');
  if (unknown.length) log('אוספים לא ידועים (מגובים, לא מועתקים, דורש החלטה): ' + unknown.join(', '));
  return { ok: true, docs: Object.keys(docs).length, collections, unknown, uploaded };
}

// ---- 2/3/5. תכנון והעתקה ----
function loadState(ctx, file, mustExist) {
  if (!file) throw new Error('חסר --state (קובץ המצב של ההעתקה)');
  if (!fs.existsSync(file)) {
    if (mustExist) throw new Error('קובץ מצב לא נמצא: ' + file);
    return { kind: 'lp-migrate-state', version: 1, project: ctx.project, bizId: ctx.bizId, runs: [], docs: {}, storage: {} };
  }
  const s = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (s.kind !== 'lp-migrate-state' || s.project !== ctx.project || s.bizId !== ctx.bizId) throw new Error('קובץ המצב שייך לפרויקט או לעסק אחר');
  return s;
}

// אוספים בשורש שלא מועתקים (נדחים / לא ידועים), עם מספר המסמכים בהם (רמה עליונה)
async function otherColls(ctx, colls) {
  const out = [];
  for (const c of colls) {
    const k = classify(c);
    if (k !== 'unknown' && k !== 'deferred' && k !== 'shared') continue;
    const docs = await ctx.fsr.listDocuments(c);
    out.push({ coll: c, plan: k, count: docs.length });
  }
  return out;
}
function printOther(list, ack) {
  for (const o of list) {
    if (o.plan === 'deferred') log(`  נדחה (מגובה, לא מועתק): ${o.coll} – ${o.count} מסמכים`);
    else if (o.plan === 'shared') log(`  משותף לכל העסקים (מגובה, נשאר בשורש): ${o.coll} – ${o.count} מסמכים`);
    else log(`  !!! אוסף לא ידוע (לא מועתק${ack.includes(o.coll) ? ', אושר ב---ack-unknown' : ', דורש החלטה'}): ${o.coll} – ${o.count} מסמכים`);
  }
}
const ackList = ctx => String(ctx.args['ack-unknown'] || '').split(',').map(x => x.trim()).filter(Boolean);

// העתקה ושינוי dataRoot מותרים רק לעסק ההעברה, ורק אם מסמך העסק (אם קיים) נוצר על ידי הכלי ומסומן כיעד ההעברה
function assertMigrationTarget(ctx, bizDoc, needLegacy) {
  if (ctx.bizId !== MIGRATION_BIZ) throw new Error(`כתיבה מותרת רק לעסק ההעברה "${MIGRATION_BIZ}", לא ל-"${ctx.bizId}"`);
  if (!bizDoc) return;
  const f = bizDoc.fields || {};
  const sv = k => (f[k] && f[k].stringValue) || '';
  if (!(f.migrationTarget && f.migrationTarget.booleanValue === true) || sv('createdBy') !== 'migrate') {
    throw new Error(`מסמך העסק b/${ctx.bizId} קיים ולא נוצר על ידי כלי ההעברה (חסר migrationTarget:true או createdBy:migrate). לא נוגעים בו`);
  }
  if (f.rootPurgedAt && needLegacy) throw new Error(`העותק בשורש נמחק (purge-root, rootPurgedAt=${f.rootPurgedAt.timestampValue || ''}). אין חזרה ל-legacy ואין העתקה מהשורש – שחזור רק מהגיבוי ב-bucket (ראו ROLLBACK.md)`);
  if (needLegacy === true && sv('dataRoot') !== 'legacy') throw new Error(`b/${ctx.bizId}.dataRoot הוא "${sv('dataRoot')}", לא legacy. העתקה/השלמה רק לפני המעבר (ראו ROLLBACK.md)`);
}

// מה צריך להיות ב-users/{uid} לכל חבר, באותו מבנה ש-syncLegacyMember (שרת, business.js) כותב:
// role: admin למי שב-admins, אחרת worker. active: מנהל = true, עובד = staff.active === true.
// email: של admins, אחרת של staff, אחרת ''. (bizId, bizStatus ו-createdAt במילישניות נוספים בכתיבה)
function expectedPeople(src) {
  const people = new Map();
  const str = (f, k) => (f && f[k] && typeof f[k].stringValue === 'string' ? f[k].stringValue : '');
  for (const [r, d] of src) {
    if (!/^staff\/[^/]+$/.test(r) || d.missing) continue;
    people.set(r.split('/')[1], { role: 'worker', active: !!(d.fields.active && d.fields.active.booleanValue === true), email: str(d.fields, 'email') });
  }
  for (const [r, d] of src) {
    if (!/^admins\/[^/]+$/.test(r) || d.missing) continue;
    const uid = r.split('/')[1], prev = people.get(uid);
    people.set(uid, { role: 'admin', active: true, email: str(d.fields, 'email') || (prev && prev.email) || '' });
  }
  return people;
}

async function plan(ctx, state) {
  const colls = await rootCollections(ctx);
  const copyColls = colls.filter(c => classify(c) === 'copy');
  const src = await scanTree(ctx.fsr, '', copyColls);
  const dst = await scanTree(ctx.fsr, 'b/' + ctx.bizId, copyColls);
  const P = { create: [], update: [], same: [], adopt: [], conflict: [], targetOnlyChanged: [], deletedInSource: [], newInTarget: [] };
  const keys = new Set([...src.keys(), ...Object.keys(state.docs)]);
  for (const rel of [...keys].sort()) {
    const s = src.get(rel), t = dst.get(rel), st = state.docs[rel];
    if (!s) { if (st) P.deletedInSource.push({ rel }); continue; }
    if (s.missing) continue; // אב "ריק": נוצר לבד מהתת-אוסף
    if (!st) {
      if (!t || t.missing) P.create.push({ rel, s });
      else if (t.hash === s.hash) P.adopt.push({ rel, s, t });
      else P.conflict.push({ rel, why: 'קיים ביעד עם תוכן אחר (לפני העתקה ראשונה)', src: s.hash, dst: t.hash });
      continue;
    }
    const srcCh = s.hash !== st.src;
    const dstCh = !t || t.missing ? true : t.hash !== st.dst;
    if (!srcCh && !dstCh) P.same.push({ rel });
    else if (srcCh && !dstCh) P.update.push({ rel, s, t });
    else if (!srcCh && dstCh) P.targetOnlyChanged.push({ rel, dst: t && !t.missing ? t.hash : 'נמחק ביעד' });
    else if (t && !t.missing && t.hash === s.hash) P.adopt.push({ rel, s, t });
    else P.conflict.push({ rel, why: 'השתנה גם במקור וגם ביעד', src: s.hash, dst: t && !t.missing ? t.hash : 'נמחק ביעד' });
  }
  for (const [rel, t] of dst) if (!t.missing && !src.has(rel) && !state.docs[rel]) P.newInTarget.push({ rel });
  // users/{uid} לכל מנהל ועובד
  const people = expectedPeople(src);
  const U = { create: [], same: [], conflict: [] };
  await pmap([...people.keys()].sort(), 16, async uid => {
    const p = people.get(uid);
    const cur = await ctx.fsr.getDoc('users/' + uid);
    if (!cur) { U.create.push({ uid, ...p }); return; }
    const cb = cur.fields.bizId && cur.fields.bizId.stringValue, cr = cur.fields.role && cur.fields.role.stringValue;
    if (cb === ctx.bizId && cr === p.role) U.same.push({ uid });
    else U.conflict.push({ uid, why: `קיים עם bizId=${cb} role=${cr}, לא נדרס` });
  });
  const bizDoc = await ctx.fsr.getDoc('b/' + ctx.bizId);
  const other = await otherColls(ctx, colls);
  // Storage
  const S = { create: [], same: [], conflict: [] };
  if (!ctx.args['no-storage']) {
    const sFiles = await listStorage(ctx, STORAGE_PREFIX);
    const dFiles = new Map((await listStorage(ctx, 'b/' + ctx.bizId + '/' + STORAGE_PREFIX)).map(f => [f.name, f]));
    for (const f of sFiles) {
      const to = 'b/' + ctx.bizId + '/' + f.name;
      const d = dFiles.get(to);
      if (!d) S.create.push({ from: f.name, to, size: f.size, md5: f.md5 });
      else if (d.md5 === f.md5 && d.size === f.size) S.same.push({ from: f.name, to, md5: f.md5 });
      else S.conflict.push({ from: f.name, to, src: f.md5, dst: d.md5, why: 'קובץ היעד שונה, לא נדרס' });
    }
  }
  return { P, U, S, bizDoc, src, dst, colls, copyColls, other };
}

function printPlan(pl, ctx, title) {
  const { P, U, S, bizDoc } = pl;
  log(`${title} (עסק ${ctx.bizId}, פרויקט ${ctx.project}):`);
  log(`  מסמכים: ייווצרו ${P.create.length}, יעודכנו (השלמה) ${P.update.length}, ללא שינוי ${P.same.length}, זהים כבר ${P.adopt.length}, התנגשויות ${P.conflict.length}`);
  log(`  השתנו רק ביעד ${P.targetOnlyChanged.length}, נמחקו במקור ${P.deletedInSource.length}, חדשים ביעד ${P.newInTarget.length}`);
  log(`  users: ייווצרו ${U.create.length}, קיימים ותואמים ${U.same.length}, התנגשויות ${U.conflict.length}`);
  log(`  מסמך העסק b/${ctx.bizId}: ${bizDoc ? 'קיים, לא נדרס' : 'ייווצר (dataRoot: legacy)'}`);
  log(`  Storage: ייווצרו ${S.create.length}, זהים ${S.same.length}, התנגשויות ${S.conflict.length}`);
  const byColl = {};
  for (const x of P.create) byColl[topColl(x.rel)] = (byColl[topColl(x.rel)] || 0) + 1;
  if (Object.keys(byColl).length) log('  ייווצרו לפי אוסף: ' + Object.entries(byColl).map(([c, n]) => c + '=' + n).join(', '));
  for (const c of P.conflict) log(`  התנגשות: ${c.rel} – ${c.why} (מקור ${String(c.src).slice(0, 12)}, יעד ${String(c.dst).slice(0, 12)})`);
  for (const c of U.conflict) log(`  התנגשות users/${c.uid}: ${c.why}`);
  for (const c of S.conflict) log(`  התנגשות Storage ${c.to}: ${c.why}`);
  printOther(pl.other, ackList(ctx));
}

function planSummary(pl) {
  const n = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.length]));
  return { docs: n(pl.P), users: n(pl.U), storage: n(pl.S), bizDocExists: !!pl.bizDoc, conflicts: pl.P.conflict.map(({ rel, why, src, dst }) => ({ rel, why, src, dst })), userConflicts: pl.U.conflict, storageConflicts: pl.S.conflict, other: pl.other, targetOnlyChanged: pl.P.targetOnlyChanged, deletedInSource: pl.P.deletedInSource, newInTarget: pl.P.newInTarget };
}

async function cmdDryRun(ctx) {
  const state = ctx.args.state && fs.existsSync(ctx.args.state) ? loadState(ctx, ctx.args.state, true) : loadState(ctx, ctx.args.state || '-', false);
  const pl = await plan(ctx, state);
  printPlan(pl, ctx, 'dry-run (לא נכתב כלום)');
  return { ok: true, ...planSummary(pl) };
}

function bizDocFields(ctx) {
  const now = new Date().toISOString();
  const name = ctx.args['biz-name'] || "לארג' פעמי";
  return {
    name: { stringValue: name },
    status: { stringValue: 'active' },
    dataRoot: { stringValue: 'legacy' },
    schemaVersion: { integerValue: '1' },
    createdAt: { timestampValue: now },
    createdBy: { stringValue: 'migrate' },
    migrationTarget: { booleanValue: true },
    features: { mapValue: { fields: Object.fromEntries(FEATURES.map(k => [k, { booleanValue: true }])) } },
  };
}

async function cmdCopy(ctx) {
  if (ctx.mode !== 'write') throw new Error('copy דורש --mode write. לספירה בלבד: dry-run');
  if (!ctx.args.backup || !fs.existsSync(ctx.args.backup)) throw new Error('copy דורש --backup עם קובץ גיבוי קיים (מריצים backup קודם)');
  const bk = JSON.parse(fs.readFileSync(ctx.args.backup, 'utf8'));
  if (bk.kind !== 'lp-migrate-backup' || bk.project !== ctx.project) throw new Error('קובץ הגיבוי לא שייך לפרויקט הזה');
  assertMigrationTarget(ctx, await ctx.fsr.getDoc('b/' + ctx.bizId), true);
  const stateFile = ctx.args.state;
  const state = loadState(ctx, stateFile, false);
  // נעילה: שתי העתקות במקביל אסורות
  const lock = stateFile + '.lock';
  let fd;
  try { fd = fs.openSync(lock, 'wx'); } catch (e) { throw new Error('העתקה אחרת רצה (או נעצרה באמצע). קובץ נעילה: ' + lock); }
  fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }));
  fs.closeSync(fd);
  try {
    const startedAt = new Date().toISOString();
    const pl = await plan(ctx, state);
    assertMigrationTarget(ctx, pl.bizDoc, true);
    printPlan(pl, ctx, 'העתקה');
    const { P, U, S } = pl;
    // מסמכים קיימים שזהים: נרשמים במצב בלי כתיבה
    for (const x of P.adopt) state.docs[x.rel] = { src: x.s.hash, dst: x.t.hash, dstUpdateTime: x.t.updateTime };
    const writes = [
      ...P.create.map(x => ({ path: 'b/' + ctx.bizId + '/' + x.rel, fields: x.s.fields, kind: 'create', rel: x.rel, hash: x.s.hash })),
      ...P.update.map(x => ({ path: 'b/' + ctx.bizId + '/' + x.rel, fields: x.s.fields, kind: 'update', updateTime: x.t.updateTime, rel: x.rel, hash: x.s.hash })),
    ];
    const failed = [];
    const res = await ctx.fsr.writeDocs(writes);
    res.forEach((r, i) => {
      const w = writes[i];
      if (r.ok) state.docs[w.rel] = { src: w.hash, dst: w.hash, dstUpdateTime: r.updateTime };
      else failed.push({ rel: w.rel, error: r.error });
    });
    // users/{uid}: יצירה בלבד
    const nowMs = String(Date.now());
    // bizStatus = הסטטוס של מסמך העסק (כמו בשרת). מסמך חדש נוצר עם active
    const bizStatus = (pl.bizDoc && pl.bizDoc.fields.status && pl.bizDoc.fields.status.stringValue) || 'active';
    const uw = U.create.map(p => ({
      path: 'users/' + p.uid, kind: 'create', fields: {
        bizId: { stringValue: ctx.bizId }, role: { stringValue: p.role }, email: { stringValue: p.email },
        createdAt: { integerValue: nowMs }, active: { booleanValue: p.active }, bizStatus: { stringValue: bizStatus },
      },
    }));
    const ur = await ctx.fsr.writeDocs(uw);
    ur.forEach((r, i) => { if (!r.ok) failed.push({ rel: uw[i].path, error: r.error }); });
    // מסמך העסק: רק אם לא קיים
    if (!pl.bizDoc) {
      const [br] = await ctx.fsr.writeDocs([{ path: 'b/' + ctx.bizId, kind: 'create', fields: bizDocFields(ctx) }]);
      if (!br.ok) failed.push({ rel: 'b/' + ctx.bizId, error: br.error });
    }
    // Storage: יצירה בלבד (ifGenerationMatch: 0 בענן; באמולטור נבדק קודם שהיעד לא קיים)
    for (const f of S.create) {
      try {
        const bk2 = bucket(ctx);
        const [exists] = await bk2.file(f.to).exists();
        if (exists) { failed.push({ rel: f.to, error: 'קובץ יעד נוצר בינתיים, לא נדרס' }); continue; }
        await bk2.file(f.from).copy(bk2.file(f.to), { preconditionOpts: { ifGenerationMatch: 0 } });
        const [m] = await bk2.file(f.to).getMetadata();
        if (m.md5Hash !== f.md5) failed.push({ rel: f.to, error: 'md5 לא תואם אחרי העתקה' });
        state.storage[f.from] = { to: f.to, md5: m.md5Hash, size: Number(m.size) };
      } catch (e) { failed.push({ rel: f.to, error: String(e.message || e) }); }
    }
    for (const f of S.same) state.storage[f.from] = { to: f.to, md5: f.md5 };
    state.runs.push({ startedAt, endedAt: new Date().toISOString(), created: P.create.length, updated: P.update.length, conflicts: P.conflict.length, failed: failed.length });
    state.lastCopyAt = startedAt;
    writeJsonAtomic(stateFile, state);
    log(`נכתבו ${ctx.fsr.stats.writes} מסמכים (כולל users ומסמך העסק). כשלים: ${failed.length}. התנגשויות: ${P.conflict.length + U.conflict.length + S.conflict.length}`);
    for (const f of failed) log('  כשל: ' + f.rel + ' – ' + f.error);
    return { ok: failed.length === 0, writes: ctx.fsr.stats.writes, failed, ...planSummary(pl) };
  } finally {
    fs.unlinkSync(lock); // קובץ הנעילה המקומי של ההרצה הזו בלבד
  }
}

// ---- 4. אימות ----
async function cmdVerify(ctx) {
  const all = await rootCollections(ctx);
  const colls = all.filter(c => classify(c) === 'copy');
  const src = await scanTree(ctx.fsr, '', colls);
  const dst = await scanTree(ctx.fsr, 'b/' + ctx.bizId, colls);
  const a = collSummary(src, colls), b = collSummary(dst, colls);
  const diffs = [];
  // אימות שלא בדק כלום = נכשל
  const problems = [];
  if (!colls.length) problems.push('לא נמצא במקור אף אוסף מהרשימה להעתקה');
  if (!src.size) problems.push('נמצאו 0 מסמכים במקור');
  const other = await otherColls(ctx, all);
  const ack = ackList(ctx);
  for (const o of other) if (o.plan === 'unknown' && o.count > 0 && !ack.includes(o.coll)) problems.push(`אוסף לא ידוע עם ${o.count} מסמכים לא הועתק: ${o.coll}`);
  log(`אימות: מקור (שורש) מול יעד (b/${ctx.bizId}), ${colls.length} אוספים`);
  for (const c of colls) {
    const eq = a[c].count === b[c].count && a[c].hash === b[c].hash;
    log(`  ${eq ? 'שווה ' : 'שונה '} ${c}: מקור ${a[c].count} ${a[c].hash.slice(0, 16)} | יעד ${b[c].count} ${b[c].hash.slice(0, 16)}`);
    if (!eq) diffs.push(c);
  }
  const docDiffs = [];
  for (const [rel, s] of src) { const t = dst.get(rel); if (!t || t.hash !== s.hash) docDiffs.push({ rel, src: s.hash, dst: t ? t.hash : 'חסר' }); }
  for (const [rel, t] of dst) if (!src.has(rel)) docDiffs.push({ rel, src: 'חסר', dst: t.hash });
  for (const d of docDiffs.slice(0, 50)) log(`  הבדל: ${d.rel} (מקור ${d.src.slice(0, 12)}, יעד ${d.dst.slice(0, 12)})`);
  let storage = null;
  if (!ctx.args['no-storage']) {
    const s = await listStorage(ctx, STORAGE_PREFIX), t = await listStorage(ctx, 'b/' + ctx.bizId + '/' + STORAGE_PREFIX);
    const tm = new Map(t.map(f => [f.name, f]));
    const miss = s.filter(f => { const x = tm.get('b/' + ctx.bizId + '/' + f.name); return !x || x.md5 !== f.md5 || x.size !== f.size; });
    const sum = l => l.reduce((n, f) => n + f.size, 0);
    storage = { srcCount: s.length, srcBytes: sum(s), dstCount: t.length, dstBytes: sum(t), mismatched: miss.map(f => f.name) };
    log(`  Storage: מקור ${s.length} קבצים / ${sum(s)} בתים | יעד ${t.length} קבצים / ${sum(t)} בתים | שונים/חסרים ${miss.length}`);
  }
  printOther(other, ack);
  // users/{uid} לכל מנהל ועובד, ומסמך העסק
  // לכל מסמך ב-admins וב-staff בשורש: users/{uid} תואם (bizId, role, active, bizStatus, createdAt במילישניות)
  const bizDoc = await ctx.fsr.getDoc('b/' + ctx.bizId);
  const wantStatus = (bizDoc && bizDoc.fields.status && bizDoc.fields.status.stringValue) || 'active';
  const expect = expectedPeople(src);
  const badUsers = [];
  await pmap([...expect.keys()], 16, async uid => {
    const e = expect.get(uid);
    const u = await ctx.fsr.getDoc('users/' + uid);
    const f = (u && u.fields) || {};
    const why = [];
    if (!u) why.push('חסר');
    else {
      if ((f.bizId || {}).stringValue !== ctx.bizId) why.push('bizId=' + (f.bizId || {}).stringValue);
      if ((f.role || {}).stringValue !== e.role) why.push('role=' + (f.role || {}).stringValue + ' (צפוי ' + e.role + ')');
      if ((f.active || {}).booleanValue !== e.active) why.push('active=' + (f.active || {}).booleanValue + ' (צפוי ' + e.active + ')');
      if ((f.bizStatus || {}).stringValue !== wantStatus) why.push('bizStatus=' + (f.bizStatus || {}).stringValue);
      if (!f.createdAt || !/^\d+$/.test(String(f.createdAt.integerValue || ''))) why.push('createdAt לא במילישניות');
    }
    if (why.length) badUsers.push(uid + ': ' + why.join(', '));
  });
  const people = [...expect.keys()];
  if (badUsers.length) problems.push(`users לא תואם ל-admins/staff: ${badUsers.sort().join('; ')}`);
  if (!bizDoc) problems.push(`מסמך העסק b/${ctx.bizId} לא קיים`);
  log(`  users: ${people.length - badUsers.length}/${people.length} תואמים ל-admins/staff. מסמך העסק: ${bizDoc ? 'קיים, dataRoot=' + ((bizDoc.fields.dataRoot || {}).stringValue) : 'חסר'}`);
  for (const p of problems) log('  בעיה: ' + p);
  const ok = !problems.length && !diffs.length && !docDiffs.length && (!storage || !storage.mismatched.length);
  log(ok ? 'אימות: עבר – הספירה והגיבוב של כל אוסף זהים במקור וביעד' : `אימות: נכשל – ${diffs.length} אוספים, ${docDiffs.length} מסמכים שונים, ${problems.length} בעיות`);
  return { ok, collections: Object.fromEntries(colls.map(c => [c, { src: a[c], dst: b[c] }])), docDiffs, storage, problems, other, srcDocs: src.size };
}

// ---- השוואת המקור לגיבוי ----
// --backup <קובץ מקומי> או --backup-gcs <נתיב בתוך migrate_backups/ ב-bucket של הפרויקט>
async function loadBackup(ctx) {
  let txt;
  if (ctx.args['backup-gcs']) {
    const p = String(ctx.args['backup-gcs']).replace(/^gs:\/\/[^/]+\//, '');
    if (!p.startsWith(BACKUP_PREFIX) || p.includes('..')) throw new Error('--backup-gcs חייב להיות בתוך ' + BACKUP_PREFIX);
    [txt] = await bucket(ctx).file(p).download();
    txt = txt.toString('utf8');
  } else if (ctx.args.backup && fs.existsSync(ctx.args.backup)) txt = fs.readFileSync(ctx.args.backup, 'utf8');
  else throw new Error('חסר --backup (קובץ קיים) או --backup-gcs');
  const bk = JSON.parse(txt);
  if (bk.kind !== 'lp-migrate-backup' || bk.project !== ctx.project) throw new Error('קובץ הגיבוי לא שייך לפרויקט הזה');
  return bk;
}
async function cmdCompareBackup(ctx) {
  const bk = await loadBackup(ctx);
  // users ו-superadmins הם אוספים חדשים שהכלי והשרת כותבים אליהם: לא חלק מ"המקור" שמושווה.
  // גם הטבלאות המשותפות (SHARED) לא מושוות: השרת כותב אליהן בשורש בשביל כל העסקים, גם אחרי המעבר
  const skip = c => NEW_ROOT.includes(c) || SHARED.includes(c);
  const colls = Object.keys(bk.collections).filter(c => !skip(c));
  bk.docs = Object.fromEntries(Object.entries(bk.docs).filter(([rel]) => !skip(topColl(rel)))); // סינון בזיכרון בלבד
  const now = await rootCollections(ctx);
  const map = await scanTree(ctx.fsr, '', colls);
  const diffs = [];
  for (const [rel, d] of Object.entries(bk.docs)) {
    const c = map.get(rel);
    if (!c) diffs.push({ rel, why: 'חסר עכשיו' });
    else if (c.hash !== d.hash) diffs.push({ rel, why: 'תוכן שונה' });
    else if (!d.missing && hashFields(d.fields) !== d.hash) diffs.push({ rel, why: 'קובץ הגיבוי פגום' });
  }
  for (const rel of map.keys()) if (!bk.docs[rel]) diffs.push({ rel, why: 'נוסף אחרי הגיבוי' });
  const newColls = now.filter(c => !colls.includes(c) && !skip(c));
  log(`השוואה לגיבוי מ-${bk.takenAt}: ${Object.keys(bk.docs).length} מסמכים בגיבוי, ${map.size} עכשיו, הבדלים ${diffs.length}`);
  for (const d of diffs.slice(0, 50)) log(`  ${d.rel}: ${d.why}`);
  if (newColls.length) log('  אוספים חדשים בשורש מאז הגיבוי (לא נכללים בהשוואה): ' + newColls.join(', '));
  log(diffs.length ? 'המקור שונה מהגיבוי' : 'המקור זהה לחלוטין לגיבוי');
  return { ok: diffs.length === 0, diffs, backupDocs: Object.keys(bk.docs).length, nowDocs: map.size, newColls };
}

// ---- 6. דוח לחזרה: מה נכתב ב-b/ מאז ההעתקה האחרונה ----
async function cmdReportSince(ctx) {
  const state = loadState(ctx, ctx.args.state, true);
  const colls = await ctx.fsr.listCollectionIds('b/' + ctx.bizId);
  const dst = await scanTree(ctx.fsr, 'b/' + ctx.bizId, colls);
  const changed = [], added = [], removed = [];
  for (const [rel, t] of dst) {
    if (t.missing) continue;
    const st = state.docs[rel];
    if (!st) added.push({ rel, updateTime: t.updateTime, coll: topColl(rel) });
    else if (st.dst !== t.hash) changed.push({ rel, updateTime: t.updateTime, coll: topColl(rel) });
  }
  for (const rel of Object.keys(state.docs)) { const t = dst.get(rel); if (!t || t.missing) removed.push({ rel }); }
  let storageNew = [];
  if (!ctx.args['no-storage']) {
    const known = new Set(Object.values(state.storage).map(x => x.to));
    storageNew = (await listStorage(ctx, 'b/' + ctx.bizId + '/')).filter(f => !known.has(f.name)).map(f => ({ name: f.name, size: f.size }));
  }
  log(`דוח מאז ההעתקה האחרונה (${state.lastCopyAt}) ב-b/${ctx.bizId}: חדשים ${added.length}, שונו ${changed.length}, נעלמו ${removed.length}, קבצי Storage חדשים ${storageNew.length}`);
  for (const x of [...added.map(a => ['חדש', a]), ...changed.map(a => ['שונה', a])].slice(0, 200)) log(`  ${x[0]}: ${x[1].rel} (${x[1].updateTime})`);
  for (const x of removed.slice(0, 200)) log(`  נעלם: ${x.rel}`);
  for (const f of storageNew.slice(0, 200)) log(`  קובץ חדש: ${f.name}`);
  log('הדוח לא משנה דבר. ההחלטה מה להחזיר לשורש – של המשתמש (ראו ROLLBACK.md).');
  return { ok: true, since: state.lastCopyAt, added, changed, removed, storageNew };
}

// ---- מעבר / חזרה: dataRoot ----
async function cmdSetDataRoot(ctx) {
  const to = ctx.args.to;
  if (to !== 'legacy' && to !== 'b') throw new Error('--to חייב להיות legacy או b');
  if (ctx.mode !== 'write') throw new Error('set-dataroot דורש --mode write');
  const cur = await ctx.fsr.getDoc('b/' + ctx.bizId);
  if (!cur) throw new Error('מסמך העסק b/' + ctx.bizId + ' לא קיים');
  assertMigrationTarget(ctx, cur, to === 'legacy' ? 'to-legacy' : false);
  const before = cur.fields.dataRoot && cur.fields.dataRoot.stringValue;
  const [r] = await ctx.fsr.writeDocs([{ path: 'b/' + ctx.bizId, kind: 'setField', fieldPaths: ['dataRoot'], fields: { dataRoot: { stringValue: to } } }]);
  if (!r.ok) throw new Error('הכתיבה נכשלה: ' + r.error);
  log(`dataRoot של b/${ctx.bizId}: ${before} ← ${to}`);
  return { ok: true, before, after: to };
}

// ---- העתקה ממוקדת של מסמכים בודדים (16.11.2026) ----
// מסמכים שנכתבו לשורש אחרי המעבר (מכשיר ישן שנשאר ב-legacy). עובד גם כש-dataRoot כבר b (וגם ב-legacy).
// רק המסמכים שברשימה, בלי תת-אוספים. יצירה בלבד: יעד קיים לא נדרס לעולם (זהה = "כבר קיים", שונה = התנגשות).
const DOC_PATHS_MAX = 50;
const DOC_SEG_RE = /^[A-Za-z0-9_-]{1,200}$/; // תווים בטוחים בלבד: בלי '/', '.', רווח, '%' וכו'
// אוספי הרשאות וזהות: לא מעתיקים מסמך בודד (למשל admins/<uid> היה מחזיר הרשאת מנהל למי שהוסר ב-b)
const DOC_PATHS_DENY = ['admins', 'staff', 'private', 'push_tokens', 'users', 'superadmins'];
function parseDocPaths(raw) {
  const list = String(raw === undefined || raw === 'true' ? '' : raw).split(',').map(s => s.trim()).filter(Boolean);
  if (!list.length) throw new Error('חסר --paths: רשימת נתיבי מסמכים בשורש, מופרדים בפסיק (למשל cashout/abc,tasks/xyz)');
  if (list.length > DOC_PATHS_MAX) throw new Error(`יותר מדי נתיבים (${list.length}). מותר עד ${DOC_PATHS_MAX} בהרצה אחת`);
  const bad = [];
  for (const p of list) {
    const segs = p.split('/');
    if (segs.length < 2 || segs.length % 2 !== 0) bad.push(p + ' (נתיב מסמך = מספר זוגי של קטעים: אוסף/מזהה)');
    else if (!segs.every(s => DOC_SEG_RE.test(s) && !/^__.*__$/.test(s))) bad.push(p + ' (מותרים רק אותיות לטיניות, ספרות, _ ו-)');
    else if (DOC_PATHS_DENY.includes(segs[0])) bad.push(p + ` (האוסף "${segs[0]}" הוא אוסף הרשאות/זהות – אסור בהעתקה ממוקדת)`);
    else if (!COPY.includes(segs[0])) bad.push(p + ` (האוסף "${segs[0]}" לא ברשימת האוספים המועתקים)`);
  }
  if (new Set(list).size !== list.length) bad.push('נתיב מופיע פעמיים ברשימה');
  if (bad.length) throw new Error('נתיבים לא תקינים, לא נכתב כלום:\n - ' + bad.join('\n - '));
  return list;
}

async function cmdCopyDocs(ctx) {
  if (ctx.mode !== 'write') throw new Error('copy-docs דורש --mode write');
  const paths = parseDocPaths(ctx.args.paths);
  if (!ctx.args.backup || !fs.existsSync(ctx.args.backup)) throw new Error('copy-docs דורש --backup עם קובץ גיבוי קיים (מריצים backup קודם)');
  const bk = JSON.parse(fs.readFileSync(ctx.args.backup, 'utf8'));
  if (bk.kind !== 'lp-migrate-backup' || bk.project !== ctx.project) throw new Error('קובץ הגיבוי לא שייך לפרויקט הזה');
  const bizDoc = await ctx.fsr.getDoc('b/' + ctx.bizId);
  if (!bizDoc) throw new Error(`מסמך העסק b/${ctx.bizId} לא קיים. copy-docs רק אחרי ההעתקה הראשונה`);
  assertMigrationTarget(ctx, bizDoc, false);
  const dataRoot = (bizDoc.fields.dataRoot || {}).stringValue || '';
  if (dataRoot !== 'b' && dataRoot !== 'legacy') throw new Error(`b/${ctx.bizId}.dataRoot הוא "${dataRoot}", לא b ולא legacy`);
  log(`העתקה ממוקדת: ${paths.length} מסמכים מהשורש אל b/${ctx.bizId}/ (dataRoot=${dataRoot}). יצירה בלבד, בלי תת-אוספים`);
  const rows = await pmap(paths, 8, async rel => {
    const s = await ctx.fsr.getDoc(rel);
    if (!s) return { rel, status: 'missing' };
    const sh = hashFields(s.fields);
    const t = await ctx.fsr.getDoc('b/' + ctx.bizId + '/' + rel);
    if (!t) return { rel, status: 'create', src: sh, fields: s.fields };
    const th = hashFields(t.fields);
    return th === sh ? { rel, status: 'already', src: sh, dst: th } : { rel, status: 'conflict', src: sh, dst: th };
  });
  const creates = rows.filter(r => r.status === 'create');
  const res = await ctx.fsr.writeDocs(creates.map(r => ({ path: 'b/' + ctx.bizId + '/' + r.rel, kind: 'create', fields: r.fields })));
  res.forEach((w, i) => {
    const r = creates[i];
    delete r.fields; // לא נשמר בדוח: רק נתיבים וגיבובים
    if (w.ok) r.status = 'copied';
    else { r.status = 'failed'; r.error = w.error; }
  });
  // אזהרה: תתי-אוספים מתחת למסמכי המקור לא מועתקים. מציגים את נתיבי המסמכים שבהם, כדי להחליט אם להעתיק אותם במפורש
  for (const r of rows) {
    if (r.status === 'missing') continue;
    const subs = await ctx.fsr.listCollectionIds(r.rel);
    if (!subs.length) continue;
    const tree = await scanTree(ctx.fsr, '', subs.map(c => r.rel + '/' + c));
    r.subDocs = [...tree.entries()].filter(([, d]) => !d.missing).map(([p]) => p).sort();
  }
  const label = { copied: 'הועתק', already: 'כבר קיים ביעד וזהה – לא נכתב', conflict: 'התנגשות: קיים ביעד עם תוכן אחר – לא נכתב', missing: 'לא נמצא בשורש – לא נכתב', failed: 'הכתיבה נכשלה (ייתכן שהיעד נוצר בינתיים) – לא נדרס' };
  for (const r of rows) log(`  ${r.rel}: ${label[r.status]}${r.src ? ' (מקור ' + r.src.slice(0, 12) + (r.dst ? ', יעד ' + r.dst.slice(0, 12) : '') + ')' : ''}${r.error ? ' – ' + r.error : ''}`);
  const withSubs = rows.filter(r => r.subDocs && r.subDocs.length);
  for (const r of withSubs) {
    log(`  אזהרה: ל-${r.rel} יש ${r.subDocs.length} מסמכים בתתי-אוספים שלא הועתקו (להעתקה – להוסיף את הנתיבים ל---paths):`);
    for (const p of r.subDocs.slice(0, 50)) log('    ' + p);
    if (r.subDocs.length > 50) log(`    ... ועוד ${r.subDocs.length - 50} (הרשימה המלאה בדוח)`);
  }
  const count = k => rows.filter(r => r.status === k).length;
  const sum = { copied: count('copied'), already: count('already'), conflict: count('conflict'), missing: count('missing'), failed: count('failed') };
  const ok = !sum.conflict && !sum.missing && !sum.failed;
  log(`סיכום: הועתקו ${sum.copied}, כבר קיימים וזהים ${sum.already}, התנגשויות ${sum.conflict}, לא נמצאו ${sum.missing}, כשלים ${sum.failed}`);
  log(ok ? 'העתקה ממוקדת: הצליחה' : 'העתקה ממוקדת: יש מסמכים שלא הועתקו – דורש בדיקה (שום מסמך קיים לא נדרס)');
  return { ok, dataRoot, ...sum, subDocWarnings: withSubs.length, docs: rows };
}

// ---- מחיקת העותק הישן בשורש אחרי המעבר (23.11.2026, בבקשת הבעלים) ----
// תחום: רק אוספים שב-COPY, חוץ מאוספי הזהות וההרשאות (PURGE_KEEP) שעדיין נקראים בשורש: כללי Firestore ו-Storage
// (isManager / isActiveEmployee), resolveMember בשרת (כשאין users/{uid}), syncLegacy*, ואתר ההזמנות (detectRole).
// לא נוגעים לעולם ב: DEFERRED (האתר), SHARED, users, superadmins, b, ואוסף שלא ב-COPY.
// לכל מסמך בשורש (כולל תתי-אוספים, כל מסמך בנפרד): נמחק רק אם אותו נתיב קיים ב-b/<bizId> (התוכן יכול להיות שונה – b חדש יותר),
// רק אם הוא בגיבוי הטרי עם אותו גיבוב (כלומר ניתן לשחזור), ורק אם לא השתנה מאז שנקרא (תנאי updateTime).
// Storage (app_backups/) לא נמחק – רק דוח. הסיבה: בגיבוי ב-bucket יש רק רשימת הקבצים, לא התוכן, וכללי app_backups/ בשורש
// עדיין פתוחים לכתיבה ממכשירים ישנים.
// grp: כלל Storage של grpv/{gid}/{mid} בשורש קורא את grp/{gid} בשורש (mem), והנתיב vp בהודעות שהועתקו נשאר שורשי
const PURGE_KEEP = ['admins', 'staff', 'private', 'grp'];
const PURGE_BACKUP_MAX_AGE_MS = 6 * 3600 * 1000;
const purgeConfirmText = ctx => `delete-root-copy-of-${ctx.bizId}-in-${ctx.project}`;
function purgeScope(colls) {
  return colls.filter(c => classify(c) === 'copy' && !PURGE_KEEP.includes(c));
}

async function purgeBackup(ctx) {
  if (!ctx.args.backup || ctx.args.backup === 'true' || !fs.existsSync(ctx.args.backup)) throw new Error('purge-root במצב כתיבה דורש --backup עם קובץ גיבוי טרי (מריצים backup --upload קודם)');
  const raw = fs.readFileSync(ctx.args.backup);
  const bk = JSON.parse(raw.toString('utf8'));
  if (bk.kind !== 'lp-migrate-backup' || bk.project !== ctx.project) throw new Error('קובץ הגיבוי לא שייך לפרויקט הזה');
  const age = Date.now() - Date.parse(bk.takenAt);
  if (!(age >= 0 && age <= PURGE_BACKUP_MAX_AGE_MS)) throw new Error('קובץ הגיבוי לא טרי (נדרש גיבוי מהשעות האחרונות, באותה הרצה): ' + bk.takenAt);
  // הגיבוי חייב להיות שמור ב-bucket הפרטי של הפרויקט, זהה לקובץ המקומי
  const g = String(ctx.args['backup-gcs'] || '').replace(/^gs:\/\/[^/]+\//, '');
  if (!g || g === 'true' || !g.startsWith(BACKUP_PREFIX) || g.includes('..')) throw new Error('purge-root במצב כתיבה דורש --backup-gcs: נתיב הגיבוי שנשמר ב-' + BACKUP_PREFIX + ' (backup --upload)');
  const f = bucket(ctx).file(g);
  const [exists] = await f.exists();
  if (!exists) throw new Error('קובץ הגיבוי לא נמצא ב-bucket: ' + g);
  const [m] = await f.getMetadata();
  const md5 = crypto.createHash('md5').update(raw).digest('base64');
  if (Number(m.size) !== raw.length || (m.md5Hash && m.md5Hash !== md5)) throw new Error('קובץ הגיבוי ב-bucket לא זהה לקובץ המקומי');
  return { bk, gcs: 'gs://' + ctx.bucketName + '/' + g };
}

async function cmdPurgeRoot(ctx) {
  const write = ctx.mode === 'write';
  if (ctx.bizId !== MIGRATION_BIZ) throw new Error(`purge-root מותר רק לעסק ההעברה "${MIGRATION_BIZ}", לא ל-"${ctx.bizId}"`);
  const bizDoc = await ctx.fsr.getDoc('b/' + ctx.bizId);
  if (!bizDoc) throw new Error(`מסמך העסק b/${ctx.bizId} לא קיים. אין מה למחוק`);
  assertMigrationTarget(ctx, bizDoc, false);
  const dataRoot = (bizDoc.fields.dataRoot || {}).stringValue || '';
  if (dataRoot !== 'b') throw new Error(`b/${ctx.bizId}.dataRoot הוא "${dataRoot}", לא b. מוחקים את העותק בשורש רק אחרי המעבר`);
  let backup = null;
  if (write) {
    const want = purgeConfirmText(ctx);
    if (String(process.env.MIGRATE_PURGE_CONFIRM || '').trim() !== want) throw new Error('חסר אישור מחיקה: MIGRATE_PURGE_CONFIRM חייב להיות בדיוק ' + want);
    backup = await purgeBackup(ctx);
  }
  const all = await rootCollections(ctx);
  const scope = purgeScope(all);
  const src = await scanTree(ctx.fsr, '', scope);
  const dst = await scanTree(ctx.fsr, 'b/' + ctx.bizId, scope);
  const C = {};
  const row = c => C[c] || (C[c] = { candidates: 0, deleted: 0, missingInB: 0, rootNewer: 0, keptHasChildren: 0, changedSinceBackup: 0, failed: 0, differsFromB: 0 });
  for (const c of scope) row(c);
  const pre = [], missing = [], changed = [], newer = [], parents = [];
  const staying = new Set(); // מסמכים שנשארים בשורש (כדי לא למחוק את האב שלהם)
  for (const [rel, d] of [...src].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (d.missing) continue; // אב "ריק" של תת-אוסף: נעלם לבד כשהתת-אוסף ריק
    const c = topColl(rel);
    const t = dst.get(rel);
    if (!t || t.missing) { row(c).missingInB++; missing.push(rel); staying.add(rel); continue; }
    if (d.hash !== t.hash) {
      row(c).differsFromB++;
      // השורש השתנה אחרי הכתיבה האחרונה ל-b: השינוי לא הגיע ל-b – לא מוחקים
      if (normTs(d.updateTime) > normTs(t.updateTime)) { row(c).rootNewer++; newer.push(rel); staying.add(rel); continue; }
    }
    if (backup) {
      const b = backup.bk.docs[rel];
      if (!b || b.missing || b.hash !== d.hash) { row(c).changedSinceBackup++; changed.push(rel); staying.add(rel); continue; }
    }
    pre.push({ path: rel, updateTime: d.updateTime });
  }
  // אב שיש לו צאצא שנשאר בשורש – לא נמחק (לא משאירים "יתום" בשורש)
  const hasStayingChild = p => { for (const x of staying) if (x.startsWith(p + '/')) return true; return false; };
  const del = [];
  for (const x of pre) {
    if (hasStayingChild(x.path)) { row(topColl(x.path)).keptHasChildren++; parents.push(x.path); }
    else { row(topColl(x.path)).candidates++; del.push(x); }
  }
  const failed = [];
  let mark = null;
  if (write && del.length) {
    // סימון במסמך העסק לפני המחיקה: אחרי זה set-dataroot --to legacy ו-copy מסרבים
    mark = { at: new Date().toISOString(), run: String(ctx.args['run-tag'] || process.env.GITHUB_RUN_ID || 'local').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'local' };
    const [mr] = await ctx.fsr.writeDocs([{ path: 'b/' + ctx.bizId, kind: 'setField', fieldPaths: ['rootPurgedAt', 'rootPurgeRun'], fields: { rootPurgedAt: { timestampValue: mark.at }, rootPurgeRun: { stringValue: mark.run } } }]);
    if (!mr.ok) throw new Error('רישום rootPurgedAt במסמך העסק נכשל, לא נמחק כלום: ' + mr.error);
    ctx.fsr.enablePurge(scope);
    // מהעמוק לרדוד: אם מחיקת צאצא נכשלה, האב שלו לא נמחק
    const depth = p => p.split('/').length;
    const levels = [...new Set(del.map(x => depth(x.path)))].sort((a, b) => b - a);
    for (const lv of levels) {
      const batch = [];
      for (const x of del.filter(y => depth(y.path) === lv)) {
        if (hasStayingChild(x.path)) { row(topColl(x.path)).candidates--; row(topColl(x.path)).keptHasChildren++; parents.push(x.path); } else batch.push(x);
      }
      const res = batch.length ? await ctx.fsr.deleteDocs(batch) : [];
      res.forEach(r => {
        if (r.ok) row(topColl(r.path)).deleted++;
        else { row(topColl(r.path)).failed++; failed.push({ rel: r.path, error: r.error }); staying.add(r.path); }
      });
    }
  }
  // Storage: דוח בלבד
  let storage = null;
  if (!ctx.args['no-storage']) {
    const s = await listStorage(ctx, STORAGE_PREFIX);
    const t = new Map((await listStorage(ctx, 'b/' + ctx.bizId + '/' + STORAGE_PREFIX)).map(f => [f.name, f]));
    const same = s.filter(f => { const x = t.get('b/' + ctx.bizId + '/' + f.name); return x && x.md5 === f.md5 && x.size === f.size; });
    const sum = l => l.reduce((n, f) => n + f.size, 0);
    storage = { rootFiles: s.length, rootBytes: sum(s), sameInB: same.length, sameInBBytes: sum(same), notInB: s.length - same.length, notInBBytes: sum(s) - sum(same) };
  }
  const outOfScope = all.filter(c => !scope.includes(c)).map(c => ({ coll: c, why: PURGE_KEEP.includes(c) ? 'זהות והרשאות – נשאר בשורש' : ({ deferred: 'אתר ההזמנות', shared: 'טבלה משותפת לכל העסקים', new: 'אוסף חדש של ריבוי העסקים' })[classify(c)] || 'לא ברשימת האוספים שהועתקו' }));
  // דוח בעברית: ספירות ונתיבים בלבד, אף פעם לא תוכן
  log(`${write ? 'מחיקת העותק הישן בשורש' : 'ספירה בלבד (לא נמחק כלום)'}: עסק ${ctx.bizId}, פרויקט ${ctx.project}, dataRoot=${dataRoot}`);
  if (backup) log('גיבוי טרי לפני המחיקה: ' + backup.gcs + ' (נלקח ' + backup.bk.takenAt + ')');
  for (const c of scope) {
    const x = C[c];
    if (!x.candidates && !x.missingInB && !x.rootNewer && !x.keptHasChildren && !x.changedSinceBackup && !x.failed) continue;
    log(`  ${c}: ${write ? 'נמחקו ' + x.deleted : 'יימחקו ' + x.candidates} | נשארו (חסרים ב-b) ${x.missingInB} | נשארו (השורש חדש מ-b) ${x.rootNewer} | נשארו (אב של מסמך שנשאר) ${x.keptHasChildren} | תוכן שונה מ-b ${x.differsFromB}${write ? ' | דולגו (השתנו מאז הגיבוי) ' + x.changedSinceBackup + ' | נכשלו ' + x.failed : ''}`);
  }
  for (const o of outOfScope) log(`  לא נוגעים: ${o.coll} (${o.why})`);
  for (const r of missing.slice(0, 50)) log('  חסר ב-b, לא נמחק: ' + r);
  if (missing.length > 50) log(`  ... ועוד ${missing.length - 50} חסרים ב-b (הרשימה המלאה בדוח)`);
  for (const r of newer.slice(0, 50)) log('  השורש חדש מ-b (שונה ונכתב אחרי b), לא נמחק: ' + r);
  for (const r of parents.slice(0, 50)) log('  אב של מסמך שנשאר בשורש, לא נמחק: ' + r);
  for (const r of changed.slice(0, 50)) log('  השתנה מאז הגיבוי (או לא בגיבוי), לא נמחק: ' + r);
  for (const f of failed.slice(0, 50)) log('  לא נמחק (השתנה בזמן הריצה או שגיאה): ' + f.rel + ' – ' + f.error);
  if (storage) log(`  Storage (${STORAGE_PREFIX} בשורש, לא נמחק): ${storage.rootFiles} קבצים / ${storage.rootBytes} בתים. זהים ב-b: ${storage.sameInB} / ${storage.sameInBBytes} בתים. חסרים או שונים ב-b: ${storage.notInB} / ${storage.notInBBytes} בתים`);
  const tot = k => Object.values(C).reduce((n, x) => n + x[k], 0);
  const sum = { candidates: tot('candidates'), deleted: tot('deleted'), missingInB: tot('missingInB'), rootNewer: tot('rootNewer'), keptHasChildren: tot('keptHasChildren'), differsFromB: tot('differsFromB'), changedSinceBackup: tot('changedSinceBackup'), failed: tot('failed') };
  const ok = !sum.missingInB && !sum.rootNewer && !sum.keptHasChildren && !sum.changedSinceBackup && !sum.failed;
  if (mark) log(`סומן במסמך העסק: rootPurgedAt=${mark.at}, rootPurgeRun=${mark.run} (מעכשיו set-dataroot --to legacy ו-copy מסרבים)`);
  log(`סיכום: ${write ? 'נמחקו ' + sum.deleted + ' מתוך ' + sum.candidates : 'יימחקו ' + sum.candidates + ' (לכל היותר – במחיקה עצמה מדלגים גם על מה שהשתנה מאז הגיבוי)'} | נשארו כי חסרים ב-b ${sum.missingInB} | השורש חדש מ-b ${sum.rootNewer} | אב של מסמך שנשאר ${sum.keptHasChildren} | תוכן שונה מ-b (b חדש יותר) ${sum.differsFromB}${write ? ' | דולגו ' + sum.changedSinceBackup + ' | נכשלו ' + sum.failed : ''}`);
  if (!ok) log('יש מסמכים שלא נמחקו – דורש בדיקה (למשל העברה ב-copy-docs, ואז הרצה חוזרת). שום מסמך שאין לו עותק ב-b לא נמחק.');
  return { ok, write, dataRoot, backup: backup ? backup.gcs : null, ...sum, collections: C, missingInBPaths: missing, rootNewerPaths: newer, keptParentPaths: parents, changedPaths: changed, failedPaths: failed, purgeMark: mark, outOfScope, storage, scope };
}

const COMMANDS = { 'purge-root': cmdPurgeRoot, backup: cmdBackup, 'dry-run': cmdDryRun, copy: cmdCopy, 'copy-docs': cmdCopyDocs, verify: cmdVerify, 'compare-backup': cmdCompareBackup, 'report-since': cmdReportSince, 'set-dataroot': cmdSetDataRoot };

async function main(argv) {
  const args = parseArgs(argv);
  const cmd = args._[0];
  if (!COMMANDS[cmd]) {
    console.error('פקודה לא מוכרת. אפשרויות: ' + Object.keys(COMMANDS).join(', ') + '. ראו README.md');
    return 2;
  }
  const ctx = setup(args);
  log(`== ${cmd} | פרויקט ${ctx.project} | עסק ${ctx.bizId} | מצב ${ctx.mode} | ${ctx.emu ? 'אמולטור ' + ctx.emu : 'פרויקט אמיתי'}`);
  const r = await COMMANDS[cmd](ctx);
  if (args.report) writeJsonAtomic(args.report, { cmd, at: new Date().toISOString(), project: ctx.project, bizId: ctx.bizId, mode: ctx.mode, reads: ctx.fsr.stats.reads, ...r });
  log(`קריאות: ${ctx.fsr.stats.reads}, כתיבות: ${ctx.fsr.stats.writes}${ctx.fsr.stats.deletes ? ', מחיקות: ' + ctx.fsr.stats.deletes : ''}`);
  return r.ok ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => { console.error('שגיאה: ' + (e && e.message ? e.message : e)); process.exitCode = 1; });
}

module.exports = { main, COPY, DEFERRED, SHARED, NEW_ROOT, PURGE_KEEP, purgeScope, FEATURES, classify, parseDocPaths, DOC_PATHS_MAX };
