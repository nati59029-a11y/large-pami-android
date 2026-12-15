'use strict';
// א8 (12.12.2026): פעולות ענן להעלאת אתר החנות לפרויקט הבדיקה בלבד (largpeami-test-f4691). רץ מתוך deploy-firebase-manual.yml.
// שימוש: node scripts/site-align-cloud.js <inspect|site-db-create|site-hosting-create|site-secrets> <project> [siteName]
//   inspect             – קריאה בלבד: מסדי Firestore, אתרי Hosting, פונקציות לפי codebase מול הקוד, אינדקסים, חוקים פרוסים מול הענף,
//                         סודות שהאתר צריך (קיים/חסר בלבד), והרשאת Storage לקרוא מ-Firestore. לא כותב כלום.
//   site-db-create      – יוצר מסד Firestore בשם site באותו אזור כמו (default), עם הגנת מחיקה. אם קיים – לא עושה כלום.
//   site-hosting-create – יוצר אתר Hosting נפרד לחנות (siteName). אם קיים בפרויקט – לא עושה כלום.
//   site-secrets        – הסודות של שרת האתר (SITE_BACKUP_MASTER_KEY, GEMINI_API_KEY): נוצר רק סוד שחסר (404), סוד קיים לא נדרס.
//                         ב1/א4 (14.12.2026): בייצור נוצר רק SITE_BACKUP_MASTER_KEY (ערך אקראי). סודות האפליקציה (BACKUP_MASTER_KEY, GEMINI_API_KEY)
//                         רק נבדקים שהם קיימים – אם חסר, עוצרים. אין ערך זמני ואין GEMINI_API_KEY_TEST בייצור.
// הגנות: largpeami-test-f4691 – הכול. largpeami (ב1/א3, 14.12.2026): inspect ו-site-db-create כמו קודם; site-hosting-create ו-site-secrets
//   רק כש-PROD_SITE_OK=site-off-to-largpeami (התהליך מגדיר אותו רק אחרי כל ההגנות) וגם GITHUB_REF=refs/heads/main. כל מצב אחר – מסרב.
// אין מחיקה בשום מצב. לא מודפסים סודות, אסימונים או תוכן חוקים. בייצור inspect מדפיס ספירות הזמנות רק כ"0 / יותר מ-0" (המאגר ציבורי).
// דורש GOOGLE_APPLICATION_CREDENTIALS (חשבון השירות של פרויקט הבדיקה, נבדק בתהליך). אופציונלי: DEPLOYED_FUNCTIONS_FILE (קובץ עם פלט functions:list --json; קובץ ולא משתנה סביבה – סבב 2, מגבלת 128KB למשתנה).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TEST_PROJECT = 'largpeami-test-f4691';
const PROD_PROJECT = 'largpeami';
const PROD_SITE_OK = 'site-off-to-largpeami';
const SITE_DB = 'site';
// ב1/א5: לשרת האתר סוד גיבוי משלו (SITE_BACKUP_MASTER_KEY); GEMINI_API_KEY משותף עם האפליקציה (החלטה ה3)
const SITE_SECRETS = ['SITE_BACKUP_MASTER_KEY', 'GEMINI_API_KEY'];
// ב1/א4: בייצור – סודות האפליקציה רק נבדקים; נוצר רק סוד האתר
const PROD_CHECK_ONLY = ['BACKUP_MASTER_KEY', 'GEMINI_API_KEY'];
const PROD_CREATE = ['SITE_BACKUP_MASTER_KEY'];
// ב1/א7: inspect מציג קיים/חסר ומספר גרסה (בלי ערך) לכל אלה
const INSPECT_SECRETS = ['BACKUP_MASTER_KEY', 'GEMINI_API_KEY', 'SITE_BACKUP_MASTER_KEY'];
const MODES = ['inspect', 'site-db-create', 'site-hosting-create', 'site-secrets'];

// ב1/א3: השער. מחזיר null כשמותר, או הודעת סירוב. טהור – נבדק ב-firebase/tests/site-align-cloud-guard.test.js
function gate(m, p, env = process.env) {
  if (!MODES.includes(m)) return 'usage';
  if (p === TEST_PROJECT) return null;
  if (p === PROD_PROJECT) {
    if (m === 'inspect' || m === 'site-db-create') return null;
    if (env.PROD_SITE_OK === PROD_SITE_OK && env.GITHUB_REF === 'refs/heads/main') return null;
    return m + ' ב-' + PROD_PROJECT + ' מותר רק מ-main ועם האישור prod_site=' + PROD_SITE_OK + ' – מסרב';
  }
  return 'פעולות האתר מותרות רק בפרויקט הבדיקה ' + TEST_PROJECT + ' (ובייצור לפי השער) – מסרב';
}
const mode = process.argv[2];
const project = process.argv[3];
const siteName = process.argv[4] || '';
const out = [];
const say = (m) => { console.log(m); out.push(m); };
const fail = (m) => { console.error('::error::' + m); flush(); process.exit(1); };
function flush() { if (process.env.GITHUB_STEP_SUMMARY && out.length) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, out.join('\n') + '\n'); out.length = 0; }

const MAIN = require.main === module;
if (MAIN) { const g = gate(mode, project); if (g) fail(g); }

const ROOT = path.join(__dirname, '..');
const fnDir = path.join(ROOT, 'functions');
const req = (m) => require(require.resolve(m, { paths: [fnDir] }));

let tok = null;
async function token() {
  if (!tok) {
    const { applicationDefault } = req('firebase-admin/app');
    tok = (await applicationDefault().getAccessToken()).access_token;
    if (process.env.GITHUB_ACTIONS) console.log('::add-mask::' + tok);
  }
  return tok;
}
async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch (e) { j = null; }
  return { status: r.status, j };
}
const FS = `https://firestore.googleapis.com/v1/projects/${project}/databases`;
const HOST = `https://firebasehosting.googleapis.com/v1beta1/projects/${project}/sites`;
const RULES = `https://firebaserules.googleapis.com/v1/projects/${project}`;
const SM = `https://secretmanager.googleapis.com/v1/projects/${project}/secrets`;
const norm = (s) => String(s || '').replace(/\r\n/g, '\n').trim();
const sha = (s) => crypto.createHash('sha256').update(norm(s)).digest('hex').slice(0, 12);

async function waitOp(name, what) {
  for (let i = 0; i < 60; i++) {
    const r = await api('GET', `https://firestore.googleapis.com/v1/${name}`);
    if (r.status !== 200) fail(`${what}: בדיקת הפעולה נכשלה (HTTP ${r.status})`);
    if (r.j.done) { if (r.j.error) fail(`${what}: נכשל (${r.j.error.code || ''} ${String(r.j.error.message || '').slice(0, 200)})`); return; }
    await new Promise((ok) => setTimeout(ok, 5000));
  }
  fail(`${what}: לא הסתיים תוך 5 דקות – לבדוק במסוף ולהריץ inspect`);
}

function exportsOf(dir) {
  try { return Object.keys(require(path.join(dir, 'index.js'))).sort(); } catch (e) { return null; }
}

// מפתח השוואה לאינדקס מורכב: אוסף + scope + שדות (בלי __name__ שהשרת מוסיף)
function idxKey(i) {
  const f = (i.fields || []).filter((x) => x.fieldPath !== '__name__').map((x) => x.fieldPath + ':' + (x.order || x.arrayConfig || x.vectorConfig && 'vector' || ''));
  return [i.collectionGroup, i.queryScope || 'COLLECTION', ...f].join('|');
}

async function rulesRelease(release) {
  const r = await api('GET', `${RULES}/releases/${release}`);
  if (r.status === 404) return null;
  if (r.status !== 200) return { err: r.status };
  const s = await api('GET', `https://firebaserules.googleapis.com/v1/${r.j.rulesetName}`);
  if (s.status !== 200) return { err: s.status };
  return { content: ((s.j.source || {}).files || []).map((f) => f.content || '').join('\n') };
}

// ב1/א7(ד): בייצור (מאגר ציבורי) ספירות של הזמנות מודפסות רק כ"0 / יותר מ-0"
const shown = (n) => (project === PROD_PROJECT ? (n > 0 ? 'יותר מ-0' : '0') : String(n));

// ב1/א7(א): מספר הגרסה הפעילה האחרונה של סוד (מספר בלבד, בלי ערך)
async function secretVersion(n) {
  const r = await api('GET', `${SM}/${n}/versions?filter=state:ENABLED&pageSize=100`);
  if (r.status !== 200) return null;
  const nums = ((r.j && r.j.versions) || []).map((v) => Number(String(v.name || '').split('/').pop())).filter((x) => Number.isInteger(x));
  return nums.length ? Math.max(...nums) : 0;
}

async function inspect() {
  say(`## inspect – ${project} (קריאה בלבד)`);
  // 1. מסדי Firestore
  const dbs = await api('GET', FS);
  let defLoc = null;
  let defDb = null;
  if (dbs.status !== 200) say(`- מסדי Firestore: לא נקרא (HTTP ${dbs.status})`);
  else {
    for (const d of dbs.j.databases || []) {
      const id = d.name.split('/').pop();
      if (id === '(default)') { defLoc = d.locationId; defDb = d; }
      say(`- מסד Firestore \`${id}\`: אזור ${d.locationId}, סוג ${d.type}, הגנת מחיקה ${d.deleteProtectionState || '-'}`);
    }
    const hasSite = (dbs.j.databases || []).some((d) => d.name.endsWith('/' + SITE_DB));
    say(hasSite ? '- מסד site: קיים' : `- מסד site: **לא קיים** – הצעד הבא: site-db-create (ייווצר באזור ${defLoc || '?'})`);
  }
  // 2. אתרי Hosting
  const sites = await api('GET', HOST);
  if (sites.status !== 200) say(`- אתרי Hosting: לא נקרא (HTTP ${sites.status})`);
  else for (const s of sites.j.sites || []) say(`- אתר Hosting \`${s.name.split('/').pop()}\` (${s.type || 'USER_SITE'}): ${s.defaultUrl || ''}`);
  // 3. פונקציות לפי codebase מול הקוד (שמות בלבד)
  let deployed = null;
  try { const j = JSON.parse(fs.readFileSync(process.env.DEPLOYED_FUNCTIONS_FILE || '', 'utf8')); deployed = j.result || []; } catch (e) { deployed = null; }
  if (!deployed) say('- פונקציות פרוסות: לא נקרא (functions:list נכשל)');
  else {
    const by = {};
    for (const f of deployed) { const cb = f.codebase || 'default'; (by[cb] = by[cb] || new Set()).add(f.id || f.entryPoint); }
    for (const [cb, set] of Object.entries(by)) say(`- פונקציות פרוסות ב-codebase \`${cb}\`: ${set.size}`);
    const all = new Set(deployed.map((f) => f.id || f.entryPoint));
    for (const [cb, dir] of [['default', fnDir], ['site', path.join(ROOT, 'site', 'functions')]]) {
      const ex = exportsOf(dir);
      if (!ex) { say(`- קוד ${cb}: לא נטען (חסרות חבילות?)`); continue; }
      const miss = ex.filter((n) => !all.has(n));
      say(`- קוד ${cb}: ${ex.length} פונקציות; לא פרוסות: ${miss.length}${miss.length ? ' – ' + miss.slice(0, 80).join(', ') + (miss.length > 80 ? ' …' : '') : ''}`);
      if (cb === 'default') {
        const extra = [...(by.default || [])].filter((n) => !ex.includes(n));
        if (extra.length) say(`  - פרוסות ב-default ולא בקוד (לא נמחקות – אין --force לפונקציות): ${extra.slice(0, 40).join(', ')}`);
      }
    }
  }
  // 4. אינדקסים מורכבים של האפליקציה ((default)) מול firestore.indexes.json
  try {
    const want = (JSON.parse(fs.readFileSync(path.join(ROOT, 'firestore.indexes.json'), 'utf8')).indexes || []);
    const have = await api('GET', `${FS}/(default)/collectionGroups/-/indexes?pageSize=500`);
    if (have.status !== 200) say(`- אינדקסים (default): לא נקרא (HTTP ${have.status})`);
    else {
      const hs = new Set((have.j.indexes || []).map(idxKey));
      const miss = want.filter((i) => !hs.has(idxKey(i)));
      const building = (have.j.indexes || []).filter((i) => i.state && i.state !== 'READY').length;
      say(`- אינדקסים (default): בקובץ ${want.length}, חסרים בענן ${miss.length}${miss.length ? ' – צריך firestore-indexes' : ''}; בבנייה ${building}`);
    }
  } catch (e) { say('- אינדקסים (default): השוואה נכשלה'); }
  // 5. חוקים פרוסים מול הענף (טביעת אצבע קצרה בלבד, לא תוכן)
  const rel = await api('GET', `${RULES}/releases?pageSize=100`);
  const stRel = rel.status === 200 ? (rel.j.releases || []).map((x) => x.name.split('/releases/')[1]).filter((n) => n.startsWith('firebase.storage/')) : [];
  if (stRel.length !== 1) say(`- releases של Storage: ${stRel.length ? stRel.join(', ') : 'אין / לא נקרא'}`);
  for (const [label, release, file] of [
    ['firestore.rules (default)', 'cloud.firestore', 'firestore.rules'],
    ['firestore.rules (site)', 'cloud.firestore/site', 'site/firestore.rules'],
    ...stRel.map((r) => ['storage.rules (' + r.split('/')[1] + ')', r, 'storage.rules']),
  ]) {
    const mine = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const live = await rulesRelease(release);
    if (!live) say(`- ${label}: לא פרוס (אין release ${release})`);
    else if (live.err) say(`- ${label}: לא נקרא (HTTP ${live.err})`);
    else say(`- ${label}: ${norm(live.content) === norm(mine) ? 'זהה לענף' : 'שונה מהענף'} (בענן ${sha(live.content)}, בענף ${sha(mine)})`);
  }
  // 5ב. גשר ההזמנות (א6, סבב 2 של א8): siteOrderToApp מכניס לתור האפליקציה ומשריין מלאי לכל הזמנת אתר במצב received בלי appOrdId,
  // בכל כתיבה אליה (SITE_BIZ_ID=largpeami בפרויקט הבדיקה). לכן: ההעתקה רצה לפני שהגשר עולה, ואחר כך יודעים כמה הזמנות כאלה יש.
  if (deployed) {
    const names = new Set(deployed.map((f) => f.id || f.entryPoint));
    const br = ['siteOrderToApp', 'siteOrdStatus', 'siteOrdStatusB'].filter((n) => names.has(n));
    say(`- גשרי ההזמנות פרוסים: ${br.length ? '**' + br.join(', ') + '** – לא להריץ copy בלי החלטה (ראו מסמך ההרצה, צעד 3ב)' : 'לא – אפשר להעתיק לפני שהם עולים'}`);
  }
  for (const [label, db, parent] of [['(default) בשורש – מקור ההעתקה', '(default)', ''], ['site תחת b/largpeami – יעד ההעתקה', SITE_DB, '/b/largpeami']]) {
    const r = await api('POST', `${FS}/${db}/documents${parent}:runQuery`, { structuredQuery: { from: [{ collectionId: 'orders' }], where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'received' } } }, select: { fields: [{ fieldPath: 'appOrdId' }, { fieldPath: 'isDemo' }] }, limit: 5000 } });
    if (r.status === 404) { say(`- הזמנות received בלי appOrdId, ${label}: המסד לא קיים`); continue; }
    if (r.status !== 200 || !Array.isArray(r.j)) { say(`- הזמנות received בלי appOrdId, ${label}: לא נקרא (HTTP ${r.status})`); continue; }
    const docs = r.j.filter((x) => x.document).map((x) => x.document.fields || {});
    const open = docs.filter((f) => !(f.appOrdId && f.appOrdId.stringValue) && !(f.isDemo && f.isDemo.booleanValue === true)).length;
    say(`- הזמנות received בלי appOrdId, ${label}: ${shown(open)}${open ? ' – כל כתיבה להזמנה כזו אחרי שהגשר עולה תכניס אותה לתור ותשריין מלאי' : ''}`);
  }
  for (const [label, parent] of [['ord בשורש', ''], ['b/largpeami/ord', '/b/largpeami']]) {
    const r = await api('POST', `${FS}/(default)/documents${parent}:runAggregationQuery`, { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: 'ord' }], where: { fieldFilter: { field: { fieldPath: 'src' }, op: 'EQUAL', value: { stringValue: 'site' } } } }, aggregations: [{ alias: 'n', count: {} }] } });
    const n = r.status === 200 && Array.isArray(r.j) && r.j[0] && r.j[0].result ? Number(r.j[0].result.aggregateFields.n.integerValue) : null;
    say(`- הזמנות בתור האפליקציה שהגיעו מהאתר (src site), ${label}: ${n === null ? 'לא נקרא (HTTP ' + r.status + ')' : shown(n)}`);
  }
  // 5ג. ב1/א7(ב): יש מסמכים במסד site? ספירה (עד 1) לכל אוסף ברשימת site-collections.js, בכל עומק. בייצור מודפס רק כן/לא
  try {
    const { ALL_IDS } = require(path.join(ROOT, 'site', 'scripts', 'lib', 'site-collections.js'));
    const full = [];
    let err = null;
    for (const c of ALL_IDS) {
      const r = await api('POST', `${FS}/${SITE_DB}/documents:runAggregationQuery`, { structuredAggregationQuery: { structuredQuery: { from: [{ collectionId: c, allDescendants: true }] }, aggregations: [{ alias: 'n', count: { upTo: 1 } }] } });
      if (r.status === 404) { err = 'המסד לא קיים'; break; }
      if (r.status !== 200 || !Array.isArray(r.j) || !r.j[0] || !r.j[0].result) { err = 'לא נקרא (HTTP ' + r.status + ')'; break; }
      if (Number(r.j[0].result.aggregateFields.n.integerValue) > 0) full.push(c);
    }
    if (err) say(`- יש מסמכים במסד site: ${err}`);
    else say(`- יש מסמכים במסד site: ${full.length ? 'כן' : 'לא'} (נבדקו ${ALL_IDS.length} אוספים)${full.length && project !== PROD_PROJECT ? ' – ' + full.join(', ') : ''}`);
  } catch (e) { say('- יש מסמכים במסד site: הבדיקה נכשלה'); }
  // 6. סודות – קיים/חסר ומספר הגרסה הפעילה האחרונה (ב1/א7(א)). לא ערך
  for (const n of INSPECT_SECRETS) {
    const r = await api('GET', `${SM}/${n}`);
    let ver = '';
    if (r.status === 200) { const v = await secretVersion(n); ver = v === null ? ', גרסה: לא נקרא' : v === 0 ? ', אין גרסה פעילה' : ', גרסה פעילה אחרונה ' + v; }
    const missing = n === 'SITE_BACKUP_MASTER_KEY' ? 'חסר (ייווצר ב-site-functions)' : 'חסר';
    say(`- סוד ${n}: ${r.status === 200 ? 'קיים' + ver : r.status === 404 ? missing : 'לא נקרא (HTTP ' + r.status + ')'}`);
  }
  // 6ב. ב1/א7(ג): גיבוי מסד (default) – PITR ותוכניות גיבוי
  if (defDb) {
    const pitr = defDb.pointInTimeRecoveryEnablement;
    say(`- PITR (default): ${pitr === 'POINT_IN_TIME_RECOVERY_ENABLED' ? 'מופעל' : pitr === 'POINT_IN_TIME_RECOVERY_DISABLED' ? 'כבוי' : (pitr || 'לא ידוע')}`);
  }
  const bs = await api('GET', `${FS}/(default)/backupSchedules`);
  if (bs.status !== 200) say(`- תוכניות גיבוי (default): לא נקרא (HTTP ${bs.status})`);
  else {
    const list = (bs.j && bs.j.backupSchedules) || [];
    const desc = list.map((b) => (b.dailyRecurrence ? 'יומי' : b.weeklyRecurrence ? 'שבועי' : '?') + ', שמירה ' + (Math.round(parseInt(String(b.retention || '0'), 10) / 86400) || '?') + ' יום');
    say(`- תוכניות גיבוי (default): ${list.length}${list.length ? ' (' + desc.join('; ') + ')' : ''}`);
  }
  // 7. הרשאת Storage לקרוא מ-Firestore בחוקים (firestore.get) – סוכן השירות של Storage צריך firebaserules.firestoreServiceAgent
  const pr = await api('GET', `https://cloudresourcemanager.googleapis.com/v1/projects/${project}`);
  if (pr.status === 200) {
    const sa = `serviceAccount:service-${pr.j.projectNumber}@gcp-sa-firebasestorage.iam.gserviceaccount.com`;
    const pol = await api('POST', `https://cloudresourcemanager.googleapis.com/v1/projects/${project}:getIamPolicy`, {});
    if (pol.status !== 200) say(`- הרשאת Storage→Firestore: לא נקרא (HTTP ${pol.status})`);
    else {
      const ok = (pol.j.bindings || []).some((b) => b.role === 'roles/firebaserules.firestoreServiceAgent' && (b.members || []).includes(sa));
      say(`- הרשאת Storage→Firestore (roles/firebaserules.firestoreServiceAgent לסוכן של Storage): ${ok ? 'קיימת' : '**חסרה** – חוקי Storage שקוראים מ-Firestore ייכשלו (הפרסום מהתהליך לא מוסיף אותה)'}`);
    }
  } else say(`- פרטי הפרויקט: לא נקרא (HTTP ${pr.status})`);
  say('inspect הסתיים. לא נכתב כלום.');
}

async function dbCreate() {
  const def = await api('GET', `${FS}/(default)`);
  if (def.status !== 200) fail(`לא הצלחתי לקרוא את מסד (default) (HTTP ${def.status}) – לא נוצר כלום`);
  const loc = def.j.locationId;
  const cur = await api('GET', `${FS}/${SITE_DB}`);
  if (cur.status === 200) {
    say(`מסד site כבר קיים (אזור ${cur.j.locationId}) – לא נעשה כלום.`);
    if (cur.j.locationId !== loc) say(`::warning::מסד site באזור ${cur.j.locationId} ו-(default) באזור ${loc}`);
    return;
  }
  if (cur.status !== 404) fail(`בדיקת מסד site נכשלה (HTTP ${cur.status}) – לא נוצר כלום`);
  const r = await api('POST', `${FS}?databaseId=${SITE_DB}`, { type: 'FIRESTORE_NATIVE', locationId: loc, deleteProtectionState: 'DELETE_PROTECTION_ENABLED' });
  if (r.status === 409) { say('מסד site כבר קיים (409) – לא נעשה כלום.'); return; }
  if (r.status !== 200) fail(`יצירת מסד site נכשלה (HTTP ${r.status}${r.j && r.j.error ? ': ' + String(r.j.error.message).slice(0, 200) : ''})`);
  await waitOp(r.j.name, 'יצירת מסד site');
  say(`נוצר מסד Firestore בשם site באזור ${loc} (עם הגנת מחיקה).`);
}

async function hostingCreate() {
  if (!/^[a-z0-9][a-z0-9-]{4,61}[a-z0-9]$/.test(siteName) || !siteName.includes('store') || siteName === project || siteName.includes('desktop')) {
    fail('שם אתר החנות לא תקין: אותיות קטנות, ספרות ומקף, חייב לכלול store, לא שם הפרויקט ולא אתר גרסת המחשב');
  }
  const cur = await api('GET', `${HOST}/${siteName}`);
  if (cur.status === 200) { say(`אתר Hosting \`${siteName}\` כבר קיים בפרויקט – לא נעשה כלום. ${cur.j.defaultUrl || ''}`); return; }
  if (cur.status !== 404 && cur.status !== 403) fail(`בדיקת האתר נכשלה (HTTP ${cur.status}) – לא נוצר כלום`);
  const r = await api('POST', `${HOST}?siteId=${siteName}`, {});
  if (r.status === 409 || (r.status === 400 && /exist|taken|reserved/i.test(JSON.stringify(r.j || {})))) {
    fail(`השם ${siteName} תפוס (כנראה בפרויקט אחר). להריץ שוב עם site_name אחר, למשל ${project}-store2 (חייב לכלול store)`);
  }
  if (r.status !== 200) fail(`יצירת האתר נכשלה (HTTP ${r.status}${r.j && r.j.error ? ': ' + String(r.j.error.message).slice(0, 200) : ''})`);
  say(`נוצר אתר Hosting \`${siteName}\`: ${r.j.defaultUrl || 'https://' + siteName + '.web.app'}. היעד store במאגר האתר צריך להצביע עליו.`);
}

async function secrets() {
  const prod = project === PROD_PROJECT;
  if (prod) {
    // ב1/א4: קודם בודקים את סודות האפליקציה – אם אחד חסר, עוצרים לפני שנוצר משהו
    for (const n of PROD_CHECK_ONLY) {
      const r = await api('GET', `${SM}/${n}`);
      if (r.status === 403) fail('לחשבון השירות אין הרשאה ל-Secret Manager (roles/secretmanager.admin) – לא נוצר כלום');
      if (r.status !== 200) fail(`הסוד של האפליקציה ${n} לא נמצא בייצור (HTTP ${r.status}) – עוצר. לא יוצרים סוד של האפליקציה מכאן`);
      say(`${n}: קיים (של האפליקציה) – לא נוגעים`);
    }
  }
  for (const n of (prod ? PROD_CREATE : SITE_SECRETS)) {
    const r = await api('GET', `${SM}/${n}`);
    if (r.status === 200) { say(`${n}: קיים – לא נוגעים`); continue; }
    if (r.status === 403) fail('לחשבון השירות אין הרשאה ל-Secret Manager (roles/secretmanager.admin) – לא נוצר כלום');
    if (r.status !== 404) fail(`בדיקת הסוד ${n} נכשלה (HTTP ${r.status}) – לא נוצר כלום`);
    if (prod && n !== 'SITE_BACKUP_MASTER_KEY') fail(`${n}: בייצור נוצר רק SITE_BACKUP_MASTER_KEY – מסרב`);
    const c = await api('POST', `${SM}?secretId=${n}`, { replication: { automatic: {} }, labels: { 'firebase-managed': 'true' } });
    if (c.status !== 200) fail(`יצירת הסוד ${n} נכשלה (HTTP ${c.status})`);
    // כמו ensure-test-secrets.js של מאגר האתר: מפתח-אב = 32 בתים אקראיים ב-base64; GEMINI_API_KEY (בדיקה בלבד) = GEMINI_API_KEY_TEST או ערך-ממלא
    const val = n === 'SITE_BACKUP_MASTER_KEY' ? crypto.randomBytes(32).toString('base64') : (String(process.env.GEMINI_API_KEY_TEST || '').trim() || 'not-configured-placeholder');
    const v = await api('POST', `${SM}/${n}:addVersion`, { payload: { data: Buffer.from(val).toString('base64') } });
    if (v.status !== 200) fail(`שמירת ערך לסוד ${n} נכשלה (HTTP ${v.status})`);
    say(`${n}: נוצר (הערך לא מודפס)`);
  }
}

if (MAIN) {
  (async () => {
    if (mode === 'inspect') await inspect();
    else if (mode === 'site-db-create') await dbCreate();
    else if (mode === 'site-hosting-create') await hostingCreate();
    else await secrets();
    flush();
  })().catch((e) => fail('נכשל: ' + (e && e.code ? e.code : (e && e.message ? String(e.message).slice(0, 200) : 'error'))));
}

module.exports = { gate, TEST_PROJECT, PROD_PROJECT, PROD_SITE_OK, SITE_SECRETS, PROD_CHECK_ONLY, PROD_CREATE };
