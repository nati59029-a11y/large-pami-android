'use strict';
// ב1 (14.12.2026): ההגנות של מעבר אתר החנות לייצור כשהאתר כבוי – בלי אמולטור ובלי רשת (node --test).
//   א3: השער ב-scripts/site-align-cloud.js – site-hosting-create / site-secrets ב-largpeami רק עם PROD_SITE_OK ומ-main.
//   א4: site-secrets בייצור יוצר רק SITE_BACKUP_MASTER_KEY; סודות האפליקציה רק נבדקים, וחסר ← עצירה בלי ליצור כלום.
//   א6: predeploy-guard.js של האתר – largpeami רק עם DEPLOY_PROD_SITE=largpeami ורק functions/firestore (הערה 1 של הבודק).
//   א7: inspect בייצור – בלי מספרי הזמנות (רק "0 / יותר מ-0"), עם גרסאות סודות, "יש מסמכים במסד site", PITR ותוכניות גיבוי.
//   א2: deploy-firebase-manual.yml – קלט prod_site, רק מ-main, SITE_MODE=off, DEPLOY_PROD_SITE רק בשני צעדי פרסום האתר.
// הסקריפט האמיתי רץ כתהליך נפרד עם tests/site-align-cloud-mock.js (אסימון ו-fetch מדומים, כל קריאה נרשמת).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const SCRIPT = path.join(ROOT, 'scripts', 'site-align-cloud.js');
const MOCK = path.join(__dirname, 'site-align-cloud-mock.js');
const SITE_SCRIPTS = path.join(ROOT, 'site', 'scripts');
const WF = path.resolve(ROOT, '..', '.github', 'workflows', 'deploy-firebase-manual.yml');
const { gate, PROD_SITE_OK } = require(SCRIPT);

function run(args, env = {}) {
  const log = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sac-')), 'calls.log');
  const e = Object.assign({}, process.env, { MOCK_LOG: log }, env);
  for (const k of ['GITHUB_STEP_SUMMARY', 'GITHUB_ACTIONS', 'DEPLOYED_FUNCTIONS_FILE']) delete e[k];
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete e[k];
  const r = spawnSync(process.execPath, ['-r', MOCK, SCRIPT, ...args], { env: e, encoding: 'utf8', cwd: ROOT, timeout: 120000 });
  const calls = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
  return { code: r.status, out: (r.stdout || '') + (r.stderr || ''), calls };
}
const MAIN = { GITHUB_REF: 'refs/heads/main', PROD_SITE_OK };

describe('א3: השער של site-align-cloud.js', () => {
  it('largpeami: inspect ו-site-db-create כמו קודם; hosting/secrets רק עם PROD_SITE_OK ומ-main', () => {
    assert.equal(gate('inspect', 'largpeami', {}), null);
    assert.equal(gate('site-db-create', 'largpeami', {}), null);
    for (const m of ['site-hosting-create', 'site-secrets']) {
      assert.match(gate(m, 'largpeami', {}), /מסרב/);
      assert.match(gate(m, 'largpeami', { PROD_SITE_OK }), /מסרב/, m + ' בלי main');
      assert.match(gate(m, 'largpeami', { GITHUB_REF: 'refs/heads/main' }), /מסרב/, m + ' בלי PROD_SITE_OK');
      assert.match(gate(m, 'largpeami', { GITHUB_REF: 'refs/heads/feature/x', PROD_SITE_OK }), /מסרב/);
      assert.match(gate(m, 'largpeami', { GITHUB_REF: 'refs/heads/main', PROD_SITE_OK: 'yes' }), /מסרב/);
      assert.equal(gate(m, 'largpeami', MAIN), null);
    }
    assert.equal(PROD_SITE_OK, 'site-off-to-largpeami');
  });
  it('פרויקט הבדיקה – הכול; פרויקט אחר / מצב לא מוכר – מסרב', () => {
    for (const m of ['inspect', 'site-db-create', 'site-hosting-create', 'site-secrets']) assert.equal(gate(m, 'largpeami-test-f4691', {}), null);
    assert.match(gate('inspect', 'largpeami-test', MAIN), /מסרב/);
    assert.match(gate('site-secrets', 'other-proj', MAIN), /מסרב/);
    assert.equal(gate('delete', 'largpeami-test-f4691', {}), 'usage');
  });
  it('הסקריפט עצמו: בלי אישור – יוצא 1 בלי אף קריאה לענן', () => {
    for (const m of ['site-hosting-create', 'site-secrets']) {
      const r = run([m, 'largpeami', 'largpeami-store'], { GITHUB_REF: 'refs/heads/main', PROD_SITE_OK: undefined });
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, /מסרב/);
      assert.deepEqual(r.calls, []);
    }
  });
  it('עם אישור ומ-main: site-hosting-create לאתר קיים – לא נוצר כלום', () => {
    const r = run(['site-hosting-create', 'largpeami', 'largpeami-store'], MAIN);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.calls.filter((c) => c.method !== 'GET'), []);
  });
});

describe('א4/א5: site-secrets', () => {
  it('ייצור: סודות האפליקציה רק נבדקים, נוצר רק SITE_BACKUP_MASTER_KEY', () => {
    const r = run(['site-secrets', 'largpeami'], Object.assign({ MOCK_SECRETS: JSON.stringify({ SITE_BACKUP_MASTER_KEY: 404 }), GEMINI_API_KEY_TEST: 'should-not-be-used' }, MAIN));
    assert.equal(r.code, 0, r.out);
    const writes = r.calls.filter((c) => c.method !== 'GET');
    assert.equal(writes.length, 2, JSON.stringify(writes));
    assert.ok(writes.every((c) => /\/secrets(\?secretId=|\/)SITE_BACKUP_MASTER_KEY/.test(c.url)), JSON.stringify(writes));
    assert.ok(r.calls.some((c) => c.url.endsWith('/secrets/BACKUP_MASTER_KEY')) && r.calls.some((c) => c.url.endsWith('/secrets/GEMINI_API_KEY')));
    assert.doesNotMatch(r.out, /should-not-be-used/);
  });
  it('ייצור: סוד של האפליקציה חסר ← עצירה בלי ליצור כלום', () => {
    for (const miss of ['GEMINI_API_KEY', 'BACKUP_MASTER_KEY']) {
      const r = run(['site-secrets', 'largpeami'], Object.assign({ MOCK_SECRETS: JSON.stringify({ [miss]: 404, SITE_BACKUP_MASTER_KEY: 404 }) }, MAIN));
      assert.equal(r.code, 1, r.out);
      assert.match(r.out, new RegExp(miss));
      assert.deepEqual(r.calls.filter((c) => c.method !== 'GET'), []);
    }
  });
  it('ייצור: הכול קיים – לא נכתב כלום', () => {
    const r = run(['site-secrets', 'largpeami'], MAIN);
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.calls.filter((c) => c.method !== 'GET'), []);
  });
  it('פרויקט הבדיקה: נוצרים SITE_BACKUP_MASTER_KEY ו-GEMINI_API_KEY שחסרים, לא BACKUP_MASTER_KEY', () => {
    const r = run(['site-secrets', 'largpeami-test-f4691'], { MOCK_SECRETS: JSON.stringify({ SITE_BACKUP_MASTER_KEY: 404, GEMINI_API_KEY: 404, BACKUP_MASTER_KEY: 404 }) });
    assert.equal(r.code, 0, r.out);
    const created = r.calls.filter((c) => c.method === 'POST' && /secretId=/.test(c.url)).map((c) => c.url.split('secretId=')[1]).sort();
    assert.deepEqual(created, ['GEMINI_API_KEY', 'SITE_BACKUP_MASTER_KEY']);
  });
});

describe('א7: inspect', () => {
  it('ייצור: בלי מספרי הזמנות; גרסאות סודות, מסמכים ב-site, PITR ותוכניות גיבוי; רק GET וקריאות שאילתה', () => {
    const r = run(['inspect', 'largpeami']);
    assert.equal(r.code, 0, r.out);
    const orderLines = r.out.split('\n').filter((l) => /הזמנות/.test(l));
    assert.equal(orderLines.length, 4, r.out);
    for (const l of orderLines) {
      assert.match(l, /: (0|יותר מ-0)( |$)/, l);
      assert.doesNotMatch(l, /: [1-9]\d*( |$)/, l);
    }
    assert.match(r.out, /יש מסמכים במסד site: כן \(נבדקו \d+ אוספים\)$/m);
    for (const n of ['BACKUP_MASTER_KEY', 'GEMINI_API_KEY', 'SITE_BACKUP_MASTER_KEY']) assert.match(r.out, new RegExp('סוד ' + n + ': קיים, גרסה פעילה אחרונה 4'));
    assert.match(r.out, /PITR \(default\): כבוי/);
    assert.match(r.out, /תוכניות גיבוי \(default\): 1 \(יומי, שמירה 14 יום\)/);
    assert.ok(r.calls.every((c) => c.method === 'GET' || /:(runQuery|runAggregationQuery|getIamPolicy)$/.test(c.url)), 'inspect לא כותב');
    assert.doesNotMatch(r.out, /mock-token/);
  });
  it('פרויקט הבדיקה: המספרים מודפסים כרגיל (הצמצום רק בייצור)', () => {
    const r = run(['inspect', 'largpeami-test-f4691']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /src site\), ord בשורש: 7/);
    assert.match(r.out, /יש מסמכים במסד site: כן .* – /);
  });
});

describe('א6: predeploy-guard של האתר', () => {
  const G = require(path.join(SITE_SCRIPTS, 'lib', 'project-guard.js'));
  it('prodSiteDeployAllowed: רק largpeami + DEPLOY_PROD_SITE=largpeami + functions/firestore', () => {
    const ok = { DEPLOY_PROD_SITE: 'largpeami' };
    assert.equal(G.prodSiteDeployAllowed('largpeami', 'functions', ok), true);
    assert.equal(G.prodSiteDeployAllowed('largpeami', 'firestore', ok), true);
    assert.equal(G.prodSiteDeployAllowed('largpeami', 'storage', ok), false);
    assert.equal(G.prodSiteDeployAllowed('largpeami', 'hosting', ok), false);
    assert.equal(G.prodSiteDeployAllowed('largpeami', 'functions', {}), false);
    assert.equal(G.prodSiteDeployAllowed('largpeami', 'functions', { DEPLOY_PROD_SITE: 'yes' }), false);
    assert.equal(G.prodSiteDeployAllowed('largpeami-test-f4691', 'functions', ok), false);
  });
  it('הסקריפט: largpeami נחסם בלי המשתנה ובכל חלק אחר; פרויקט הבדיקה כמו קודם', () => {
    const g = (part, env) => {
      const e = Object.assign({}, process.env, env);
      for (const k of ['DEPLOY_PROD_SITE', 'DEPLOY_TEST_PROJECT']) if (!(k in env)) delete e[k];
      return spawnSync(process.execPath, [path.join(SITE_SCRIPTS, 'predeploy-guard.js'), part], { env: e, encoding: 'utf8' }).status;
    };
    assert.equal(g('functions', { GCLOUD_PROJECT: 'largpeami', DEPLOY_PROD_SITE: 'largpeami' }), 0);
    assert.equal(g('firestore', { GCLOUD_PROJECT: 'largpeami', DEPLOY_PROD_SITE: 'largpeami' }), 0);
    assert.equal(g('storage', { GCLOUD_PROJECT: 'largpeami', DEPLOY_PROD_SITE: 'largpeami' }), 1);
    assert.equal(g('hosting', { GCLOUD_PROJECT: 'largpeami', DEPLOY_PROD_SITE: 'largpeami' }), 1);
    assert.equal(g('functions', { GCLOUD_PROJECT: 'largpeami' }), 1);
    assert.equal(g('functions', { GCLOUD_PROJECT: 'largpeami', DEPLOY_TEST_PROJECT: 'largpeami' }), 1);
    assert.equal(g('functions', { GCLOUD_PROJECT: 'largpeami-test-f4691', DEPLOY_TEST_PROJECT: 'largpeami-test-f4691' }), 0);
    assert.equal(g('functions', { GCLOUD_PROJECT: 'largpeami-test-f4691' }), 1);
  });
});

describe('א2: deploy-firebase-manual.yml', () => {
  const yaml = require(require.resolve('js-yaml', { paths: [ROOT] }));
  const txt = fs.readFileSync(WF, 'utf8');
  const y = yaml.load(txt);
  const steps = y.jobs.deploy.steps;
  const step = (name) => steps.find((s) => s.name === name);
  it('קלט prod_site; השומר: ל-largpeami רק מ-main, מזהה פעמיים ו-site-off-to-largpeami', () => {
    const on = y.on || y[true];
    assert.equal(on.workflow_dispatch.inputs.prod_site.required, false);
    const g = steps[0].run;
    assert.match(g, /\[ "\$P" = "largpeami" \][\s\S]*refs\/heads\/main[\s\S]*\[ "\$PS" = "site-off-to-largpeami" \]/);
  });
  it('Site guard: SITE_MODE=off ב-.env.largpeami, ורק אז PROD_SITE_OK', () => {
    const s = step('Site guard (test project, or largpeami with the site off; site config points only to the site database)').run;
    const iOff = s.indexOf("grep -qx 'SITE_MODE=off' firebase/site/functions/.env.largpeami");
    const iOk = s.indexOf('PROD_SITE_OK=site-off-to-largpeami');
    assert.ok(iOff > 0 && iOk > iOff, 'PROD_SITE_OK נכתב רק אחרי בדיקת SITE_MODE');
    assert.ok(s.indexOf('refs/heads/main') < iOk && s.indexOf('"$PS" = "site-off-to-largpeami"') < iOk);
  });
  it('DEPLOY_PROD_SITE רק בשני צעדי הפרסום של האתר; GEMINI_API_KEY_TEST רק לפרויקט הבדיקה', () => {
    const withVar = steps.filter((s) => s.env && 'DEPLOY_PROD_SITE' in s.env).map((s) => s.name).sort();
    assert.deepEqual(withVar, ['Deploy site Firestore rules (database site only)', 'Deploy site indexes and functions']);
    for (const n of withVar) assert.match(step(n).env.DEPLOY_PROD_SITE, /inputs\.project == 'largpeami' && env\.PROD_SITE_OK == 'site-off-to-largpeami'/);
    assert.equal((txt.match(/DEPLOY_PROD_SITE:/g) || []).length, 2);
    assert.match(step('Site secrets (create if missing, never overwrite)').env.GEMINI_API_KEY_TEST, /inputs\.project == 'largpeami-test-f4691' && secrets\.GEMINI_API_KEY_TEST/);
  });
  it('.env.largpeami של שרת האתר: SITE_MODE=off', () => {
    assert.match(fs.readFileSync(path.join(ROOT, 'site', 'functions', '.env.largpeami'), 'utf8'), /^SITE_MODE=off$/m);
  });
});
