'use strict';
// מעבר לאירופה (11.11.2026): בדיקת אזורי הפונקציות, בלי אמולטור (טוען את הקוד ובודק את ההגדרות שהפרסום ישתמש בהן).
//   - כל onCall: בדיוק שני אזורים – europe-west1 (חדש) ו-us-central1 (לטלפונים עם גרסה ישנה).
//   - מתוזמנת, טריגרים ו-onRequest: אזור אחד בלבד (us-central1). ריצה כפולה של מתוזמנת/טריגר = פעולה כפולה.
//   - אין minInstances (בלי עלות קבועה).
//   - רשימת הפרסום שמופקת מהקוד (scripts/list-callable-functions.js) = כל ה-onCall, בלי אף פונקציה מיוחדת.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const FN_DIR = path.join(__dirname, '..', 'functions');
const ex = require(path.join(FN_DIR, 'index.js'));
const hook = require(path.join(FN_DIR, 'yemot-hook.js')); // tzintukJoin מושבת (לא מיוצא מ-index.js), אבל אם יופעל – אזור אחד
const R = require(path.join(FN_DIR, 'lib', 'region.js'));

const BOTH = ['europe-west1', 'us-central1'];
const SINGLE = ['aiAuto', 'ordPromoTick', 'expirePromosOnLine', 'syncLegacyAdmin', 'syncLegacyStaff', 'tzintukJoin', 'publicBrand', 'secBackupDaily', 'secRemind', 'secDaily', 'secWaHook', 'secWaWarm', 'secOAuthCb', 'secMailHook', 'secCalSync', 'recurringTasks', 's3Rounds', 's3Clean', 'arFile', 'arRemind', 'aexDue', 'secMediaClean', 'pushAct', 'drRemind', 'cxBotWatch', 'shTick', 'spOAuthCb', 'spCard', 'spDaily', 'ordRsvTick', 'ordWeb', 'siteCatSync', 'siteOrderToApp', 'siteOrdStatus', 'siteOrdStatusB'];
const ep = (f) => f && f.__endpoint;
const regions = (f) => [].concat(ep(f).region || []);
const entries = Object.entries(ex).filter(([, f]) => ep(f));
const callable = entries.filter(([, f]) => ep(f).callableTrigger).map(([n]) => n).sort();

describe('אזורי פונקציות (מעבר לאירופה)', () => {
  it('הקבועים: אזור חדש europe-west1, ישן us-central1', () => {
    assert.equal(R.NEW_REGION, 'europe-west1');
    assert.equal(R.LEGACY_REGION, 'us-central1');
    assert.deepEqual(R.CALL_REGIONS, BOTH);
  });

  it('כל פונקציה מיוצאת היא onCall או אחת מהפונקציות המיוחדות', () => {
    const other = entries.filter(([, f]) => !ep(f).callableTrigger).map(([n]) => n).sort();
    assert.deepEqual(other, ['aexDue', 'aiAuto', 'arFile', 'arRemind', 'cxBot', 'cxBotWatch', 'cxPP', 'drRemind', 'expirePromosOnLine', 'grpDel', 'grpDelB', 'grpMDel', 'grpMDelB', 'grpMsg', 'grpMsgB', 'grpNew', 'grpNewB', 'grpSch', 'hsPush', 'hsPushB', 'lowqPush', 'lowqPushB', 'mbxWork', 'ordPromoTick', 'ordRsvTick', 'ordWaNotify', 'ordWaNotifyB', 'ordWeb', 'payAccTick', 'piInbox', 'piInboxB', 'piRetry', 'posBackupDaily', 'posOpsWatch', 'posSaleSend', 'ptkPush', 'ptkPushB', 'publicBrand', 'pushAct', 'recurringTasks', 'runImportChunk', 's3Clean', 's3Rounds', 'secBackupDaily', 'secCalSync', 'secDaily', 'secEdbmJob', 'secEdbmJobB', 'secEdbmWork', 'secMailHook', 'secMailWork', 'secMediaClean', 'secOAuthCb', 'secRemind', 'secWaCatTick', 'secWaEsPage', 'secWaHook', 'secWaTok', 'secWaWarm', 'secWaWork', 'shTick', 'siteCatSync', 'siteOrdStatus', 'siteOrdStatusB', 'siteOrderToApp', 'spCard', 'spDaily', 'spOAuthCb', 'syncLegacyAdmin', 'syncLegacyStaff', 'tkPush', 'tkPushB']);
    assert.ok(callable.length >= 60, 'נמצאו רק ' + callable.length + ' פונקציות onCall');
  });

  it('כל onCall מוגדרת בדיוק בשני האזורים', () => {
    const bad = callable.filter((n) => JSON.stringify(regions(ex[n])) !== JSON.stringify(BOTH));
    assert.deepEqual(bad, [], 'פונקציות onCall בלי שני האזורים: ' + bad.join(', '));
  });

  it('17 הפונקציות המיוחדות (+arFile – כתובת קבועה בקישור ללקוח, +arRemind – תזכורות מתוזמנות) – באזור us-central1 בלבד', () => {
    for (const n of SINGLE) {
      const f = ex[n] || hook[n];
      assert.ok(ep(f), n + ' לא נמצאה');
      assert.equal(ep(f).callableTrigger, undefined, n + ' לא אמורה להיות onCall');
      assert.deepEqual(regions(f), ['us-central1'], n);
    }
    assert.ok(ep(ex.expirePromosOnLine).scheduleTrigger, 'expirePromosOnLine מתוזמנת');
    assert.ok(ep(ex.secBackupDaily).scheduleTrigger, 'secBackupDaily מתוזמנת (גיבוי המזכירה)');
    assert.ok(ep(ex.secRemind).scheduleTrigger && ep(ex.secDaily).scheduleTrigger, 'secRemind ו-secDaily מתוזמנות (המזכירה שלב 4)');
    assert.ok(ep(ex.recurringTasks).scheduleTrigger, 'recurringTasks מתוזמנת (משימות קבועות, 12.11.2026)');
    assert.ok(ep(ex.s3Rounds).scheduleTrigger, 's3Rounds מתוזמנת (סבבי store3d, 14.11.2026)');
    assert.ok(ep(ex.s3Clean).scheduleTrigger, 's3Clean מתוזמנת (ניקוי יומי של store3d, שלב 10)');
    assert.ok(ep(ex.shTick).scheduleTrigger, 'shTick מתוזמנת (משמרות, 18.11.2026)');
    assert.ok(ep(ex.drRemind).scheduleTrigger, 'drRemind מתוזמנת (תזכורת דיווח יומי, 16.11.2026)');
    assert.ok(ep(ex.secMediaClean).scheduleTrigger, 'secMediaClean מתוזמנת (ניקוי הקבצים הזמניים של המזכירה, 15.11.2026)');
    assert.ok(ep(ex.aexDue).scheduleTrigger, 'aexDue מתוזמנת (תזכורת מחלוקת אליאקספרס, 21.12.2026)');
    assert.ok(ep(ex.syncLegacyAdmin).eventTrigger && ep(ex.syncLegacyStaff).eventTrigger, 'טריגרים של Firestore');
  });

  it('המזכירה שלב 5: secWaHook – onRequest ב-us-central1 בלבד (כתובת קבועה אצל Meta); secWaWork – טריגר Firestore על התור, europe-west1 בלבד, בלי ניסיון חוזר', () => {
    assert.ok(ep(ex.secWaHook).httpsTrigger, 'secWaHook היא onRequest');
    const e = ep(ex.secWaWork);
    assert.deepEqual(regions(ex.secWaWork), ['europe-west1']);
    assert.ok(e.eventTrigger, 'טריגר');
    assert.equal(e.eventTrigger.retry, false);
  });
  it('המזכירה שלב 6: secOAuthCb – onRequest (כתובת חזרה קבועה אצל Google); secMailHook – Pub/Sub בלי ניסיון חוזר; secCalSync – מתוזמנת; כולן us-central1 בלבד', () => {
    assert.ok(ep(ex.secOAuthCb).httpsTrigger, 'secOAuthCb היא onRequest');
    const h = ep(ex.secMailHook);
    assert.ok(h.eventTrigger && /pubsub/.test(h.eventTrigger.eventType), 'secMailHook – טריגר Pub/Sub');
    assert.equal(h.eventTrigger.retry, false);
    assert.ok(ep(ex.secCalSync).scheduleTrigger, 'secCalSync מתוזמנת');
    for (const n of ['secGoogle', 'secMail', 'secMailSend', 'secAdminMail']) assert.deepEqual(regions(ex[n]), BOTH, n);
  });
  it('המזכירה – מענה אוטומטי למייל (14.11): secMailWork – טריגר Firestore על התור sec_mailq, europe-west1 בלבד, בלי ניסיון חוזר', () => {
    const e = ep(ex.secMailWork);
    assert.deepEqual(regions(ex.secMailWork), ['europe-west1']);
    assert.ok(e.eventTrigger && /document\.v1\.created$/.test(e.eventTrigger.eventType), 'טריגר יצירת מסמך');
    assert.equal(e.eventTrigger.eventFilterPathPatterns.document, 'sec_mailq/{qid}');
    assert.equal(e.eventTrigger.retry, false);
    assert.ok(e.maxInstances >= 1 && e.maxInstances <= 3, 'maxInstances נמוך');
  });
  it('קבוצות התכתבות (17.11.2026): grpMsg / grpMsgB – טריגרי יצירת הודעה, grpDel / grpDelB – מחיקה מדורגת; grpMDel / grpMDelB – מחיקת הודעה; europe-west1 בלבד, בלי ניסיון חוזר', () => {
    for (const [n, doc] of [['grpMsg', 'grp/{gid}/m/{mid}'], ['grpMsgB', 'b/{bizId}/grp/{gid}/m/{mid}'], ['grpNew', 'grp/{gid}'], ['grpNewB', 'b/{bizId}/grp/{gid}']]) {
      const e = ep(ex[n]);
      assert.deepEqual(regions(ex[n]), ['europe-west1'], n);
      assert.ok(e.eventTrigger && /document\.v1\.created$/.test(e.eventTrigger.eventType), n + ' – טריגר יצירת מסמך');
      assert.equal(e.eventTrigger.eventFilterPathPatterns.document, doc);
      assert.equal(e.eventTrigger.retry, false);
      assert.ok(e.maxInstances >= 1 && e.maxInstances <= 5, 'maxInstances נמוך');
    }
    for (const [n, doc] of [['grpDel', 'grp/{gid}'], ['grpDelB', 'b/{bizId}/grp/{gid}'], ['grpMDel', 'grp/{gid}/m/{mid}'], ['grpMDelB', 'b/{bizId}/grp/{gid}/m/{mid}']]) {
      const e = ep(ex[n]);
      assert.deepEqual(regions(ex[n]), ['europe-west1'], n);
      assert.ok(e.eventTrigger && /document\.v1\.deleted$/.test(e.eventTrigger.eventType), n + ' – טריגר מחיקת מסמך');
      assert.equal(e.eventTrigger.eventFilterPathPatterns.document, doc);
      assert.equal(e.eventTrigger.retry, false);
    }
  });
  it('התראות משימות (18.11.2026): tkPush / tkPushB – טריגר כתיבה (עם auth), ptkPush / ptkPushB – טריגר יצירה; europe-west1 בלבד, בלי ניסיון חוזר', () => {
    for (const [n, doc, re] of [['tkPush', 'tasks/{id}', /document\.v1\.written\.withAuthContext$/], ['tkPushB', 'b/{bizId}/tasks/{id}', /document\.v1\.written\.withAuthContext$/],
      ['ptkPush', 'ptk/{id}', /document\.v1\.created$/], ['ptkPushB', 'b/{bizId}/ptk/{id}', /document\.v1\.created$/],
      ['hsPush', 'hsr/{id}', /document\.v1\.created$/], ['hsPushB', 'b/{bizId}/hsr/{id}', /document\.v1\.created$/], // + אישור חוסרים (27.11.2026)
      ['lowqPush', 'lowq/{id}', /document\.v1\.written$/], ['lowqPushB', 'b/{bizId}/lowq/{id}', /document\.v1\.written$/]]) { // + מלאי חסר (G1, 21.12.2026)
      const e = ep(ex[n]);
      assert.deepEqual(regions(ex[n]), ['europe-west1'], n);
      assert.ok(e.eventTrigger && re.test(e.eventTrigger.eventType), n + ' – ' + (e.eventTrigger && e.eventTrigger.eventType));
      assert.equal(e.eventTrigger.eventFilterPathPatterns.document, doc);
      assert.equal(e.eventTrigger.retry, false);
      assert.ok(e.maxInstances >= 1 && e.maxInstances <= 5, 'maxInstances נמוך');
    }
  });
  it('חשבונית ספק של עובד → pinv (22.11.2026): piInbox / piInboxB – טריגר יצירה על inbox, europe-west1 בלבד, בלי ניסיון חוזר, עם GEMINI_API_KEY', () => {
    for (const [n, doc] of [['piInbox', 'inbox/{id}'], ['piInboxB', 'b/{bizId}/inbox/{id}']]) {
      const e = ep(ex[n]);
      assert.deepEqual(regions(ex[n]), ['europe-west1'], n);
      assert.ok(e.eventTrigger && /document\.v1\.created$/.test(e.eventTrigger.eventType), n + ' – ' + (e.eventTrigger && e.eventTrigger.eventType));
      assert.equal(e.eventTrigger.eventFilterPathPatterns.document, doc);
      assert.equal(e.eventTrigger.retry, false);
      assert.ok(e.maxInstances >= 1 && e.maxInstances <= 5, 'maxInstances נמוך');
      assert.ok((e.secretEnvironmentVariables || []).some((x) => x.key === 'GEMINI_API_KEY'), n + ' – סוד GEMINI_API_KEY');
    }
    // 25.11.2026: תור ניסיונות חוזרים לזיהוי שנכשל – piRetry מתוזמן, europe-west1, מופע אחד, עם GEMINI_API_KEY
    const q = ep(ex.piRetry);
    assert.deepEqual(regions(ex.piRetry), ['europe-west1']);
    assert.ok(q.scheduleTrigger, 'piRetry מתוזמן');
    assert.equal(q.maxInstances, 1);
    assert.ok((q.secretEnvironmentVariables || []).some((x) => x.key === 'GEMINI_API_KEY'), 'piRetry – סוד GEMINI_API_KEY');
  });
  it('ייבוא ברקע (11.11.2026): runImportChunk – טריגר Firestore חדש, רק europe-west1, עם retry ומגבלת מקביליות; startImport – onCall בשני האזורים', () => {
    const e = ep(ex.runImportChunk);
    assert.deepEqual(regions(ex.runImportChunk), ['europe-west1']);
    assert.ok(e.eventTrigger && /document\.v1\.created$/.test(e.eventTrigger.eventType), 'טריגר יצירת מסמך');
    assert.equal(e.eventTrigger.eventFilterPathPatterns.document, 'impQ/{qid}/c/{cid}');
    assert.equal(e.eventTrigger.retry, true);
    assert.ok(e.maxInstances >= 1 && e.maxInstances <= 3, 'maxInstances נמוך');
    assert.ok(e.timeoutSeconds > 60 && e.timeoutSeconds <= 540);
    assert.ok(ep(ex.startImport).callableTrigger);
    assert.deepEqual(regions(ex.startImport), BOTH);
  });

  it('רובוט כספית (18.11.2026): cxBot – onRequest ב-europe-west1 בלבד (כתובת קבועה בתוסף); cxBotWatch – מתוזמנת ב-us-central1 בלבד; cxBotTok/cxBotDisc – onCall בשני האזורים', () => {
    assert.ok(ep(ex.cxBot).httpsTrigger, 'cxBot היא onRequest');
    assert.deepEqual(regions(ex.cxBot), ['europe-west1']);
    assert.ok(ep(ex.cxBotWatch).scheduleTrigger, 'cxBotWatch מתוזמנת');
    for (const n of ['cxBotTok', 'cxBotDisc']) assert.deepEqual(regions(ex[n]), BOTH, n);
  });

  it('אשראי במסוף במחשב החנות (13.12.2026): cxPP – onRequest ב-europe-west1 בלבד, 256MiB, מכונה אחת לבקשה', () => {
    assert.ok(ep(ex.cxPP).httpsTrigger, 'cxPP היא onRequest');
    assert.deepEqual(regions(ex.cxPP), ['europe-west1']);
    assert.equal(ep(ex.cxPP).availableMemoryMb, 256);
  });

  it('אין פונקציה שאינה onCall ביותר מאזור אחד', () => {
    const bad = entries.filter(([, f]) => !ep(f).callableTrigger && regions(f).length !== 1).map(([n]) => n);
    assert.deepEqual(bad, []);
  });

  it('אין minInstances (בלי עלות קבועה)', () => {
    // ResetValue (ברירת המחדל של הספרייה) = 0. כל מספר גדול מ-0, או ערך מחושב, נחשב minInstances
    const isMin = (v) => (typeof v === 'number' ? v > 0 : !!v && !(v.constructor && v.constructor.name === 'ResetValue'));
    const bad = [...entries, ['tzintukJoin', hook.tzintukJoin]].filter(([, f]) => isMin(ep(f).minInstances)).map(([n]) => n);
    assert.deepEqual(bad, []);
  });

  it('רשימת הפרסום מהסקריפט = כל ה-onCall', () => {
    const out = execFileSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'list-callable-functions.js')], { encoding: 'utf8' }).trim();
    const list = out.split(',');
    assert.deepEqual([...list].sort(), callable);
    for (const n of SINGLE) assert.ok(!list.includes(n), n + ' לא אמורה להיות ברשימת הפרסום הכפול');
    for (const n of list) assert.match(n, /^[A-Za-z][A-Za-z0-9_]{0,62}$/); // אותו תנאי כמו ב-deploy-functions.yml
  });
});

// האפליקציה (המיזוג השני): פונה לאירופה, מכתובת אחת. us-central1 לא מופיע בקוד האפליקציה בכלל
// (publicBrand נקראת דרך hosting – /api/publicBrand – ו-tzintukJoin לא נקראת מהאפליקציה). vendor/ = ספריית Firebase הרשמית, לא נבדקת.
describe('אזור הפונקציות באפליקציה', () => {
  const fs = require('node:fs');
  const WWW = path.join(__dirname, '..', '..', 'app-source', 'www');
  const read = (f) => fs.readFileSync(path.join(WWW, f), 'utf8');
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));

  it("index.html: FN_REGION='europe-west1', ו-FNB בונה את הכתובת ממנו", () => {
    const h = read('index.html');
    assert.equal((h.match(/const FN_REGION='([^']+)'/) || [])[1], 'europe-west1');
    assert.ok(h.includes('const FNB=()=>EMU?`http://${EMU}:5001/${FB.projectId}/${FN_REGION}`:`https://${FN_REGION}-${FB.projectId}.cloudfunctions.net`;'), 'FNB השתנה');
  });

  it('orders/backend.js: אותו אזור; api.js ו-trial.js משתמשים בו', () => {
    assert.equal((read('orders/backend.js').match(/export const FN_REGION = '([^']+)'/) || [])[1], 'europe-west1');
    for (const f of ['orders/api.js', 'orders/trial.js']) {
      const s = read(f);
      assert.ok(/import \{[^}]*\bFN_REGION\b[^}]*\} from '\.\/backend\.js';/.test(s), f);
      assert.ok(/getFunctions\(app, FN_REGION\)/.test(s), f);
    }
  });

  it('yemot-promo.js ו-yemot-preview.js פונים דרך FNB()', () => {
    assert.ok(read('yemot-promo.js').includes('const YM_BASE=()=>FNB();'));
    assert.ok(read('yemot-preview.js').includes('const base=()=>FNB();'));
  });

  it('אין us-central1 בשום קובץ של האפליקציה (חוץ מ-vendor)', () => {
    // חריג יחיד ומכוון: sp.js – ניסיון אחד באזור הישן כשהשרת לא ענה (2.12.2026, משוב "אין חיבור"; FN_OLD בלבד)
    const OLD_OK = { 'sp.js': /^const FN_OLD=\(\)=>`https:\/\/us-central1-\$\{FB\.projectId\}\.cloudfunctions\.net`;$/ };
    const hits = walk(WWW).filter((f) => /\.(html|js|json|css)$/.test(f)).filter((f) => {
      const rel = path.relative(WWW, f), lines = fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.includes('us-central1'));
      return lines.length && !(OLD_OK[rel] && lines.every((l) => OLD_OK[rel].test(l.trim()) || /^\s*(\/\*|\*|\/\/)|^\s*ואז ניסיון/.test(l)));
    }).map((f) => path.relative(WWW, f));
    assert.deepEqual(hits, []);
  });
});
