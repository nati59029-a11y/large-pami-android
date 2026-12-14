'use strict';
// א4 (8.12.2026): כלי העתקת נתוני האתר (scripts/copy-site-data.js) – באמולטור Firestore בלבד.
// מקור: (default) בשורש. יעד: מסד site, b/largpeami/. פרויקטי דמה נפרדים (demo-sitecopy*), כדי לא לגעת בנתוני שאר הבדיקות.
// נבדק: plan בלי כתיבה; copy + verify שווים (כולל טיפוס double ותתי-אוספים); הרצה חוזרת לא כותבת; מסמך ששונה ביעד לא נדרס
// (אלא עם --update-changed); המקור לא משתנה; largpeami ופרויקט אחר נחסמים; הפניות עוצרות את ההעתקה; בדיקת הגיבוי.
// א8 סבב 3: גיבוי JSON (backup) ל-Storage + copy עם --backup-json (אמולטור Storage).
// אפשר להריץ לבד: npx firebase emulators:exec --only firestore,storage --project demo-sitecopy "node --test tests/112-site-data-copy.js"

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const T = require('../scripts/copy-site-data');

const HOST = process.env.FIRESTORE_EMULATOR_HOST;
const P = 'demo-sitecopy';
const CONF = 'largpeami-test-f4691';
const SCRIPT = path.join(__dirname, '..', 'scripts', 'copy-site-data.js');
const quiet = () => {};

const url = (project, db, p) => `http://${HOST}/v1/projects/${project}/databases/${db}/documents${p ? '/' + p : ''}`;
async function call(method, u, body) {
  const r = await fetch(u, { method, headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : {} };
}
async function put(project, db, p, fields) {
  const i = p.lastIndexOf('/');
  const r = await call('POST', url(project, db, p.slice(0, i)) + '?documentId=' + encodeURIComponent(p.slice(i + 1)), { fields });
  assert.equal(r.status, 200, 'זריעה נכשלה: ' + p + ' ' + JSON.stringify(r.body));
}
const get = (project, db, p) => call('GET', url(project, db, p));
async function rootIds(project, db) {
  return ((await call('POST', url(project, db) + ':listCollectionIds', { pageSize: 300 })).body.collectionIds || []).sort();
}
const run = (mode, extra = {}) => T.run({ mode, project: P, confirm: CONF, log: quiet, ...extra });

describe('א4: כלי העתקת נתוני האתר (copy-site-data.js)', () => {
  before(async () => {
    assert.ok(HOST, 'הבדיקה רצה רק באמולטור');
    const s = (v) => ({ stringValue: v });
    await put(P, '(default)', 'customers/c1', { name: s('דנה'), bal: { doubleValue: 5 }, at: { timestampValue: '2026-11-01T10:00:00.123Z' }, tags: { arrayValue: { values: [s('a'), { integerValue: '7' }] } }, m: { mapValue: { fields: { x: { nullValue: null } } } } });
    await put(P, '(default)', 'customers/c1/favorites/f1', { pid: s('p1') });
    await put(P, '(default)', 'products/p1', { name: s('בלון'), price: { doubleValue: 12.5 } });
    await put(P, '(default)', 'products/p1/product_variants/v1', { color: s('אדום') });
    await put(P, '(default)', 'orders/o1', { total: { integerValue: '100' }, status: s('received') });
    await put(P, '(default)', 'orders/o1/order_items/i1', { qty: { integerValue: '2' } });
    await put(P, '(default)', 'orders/o2/order_events/e1', { type: s('created') }); // אב "ריק" – רק תת-אוסף
    await put(P, '(default)', 'orders/o1/odd_sub/z1', { k: s('תת-אוסף שלא ברשימה') });
    // נתוני האפליקציה במסד (default) – לא ברשימה, לא מועתקים
    await put(P, '(default)', 'b/largpeami/ord/x1', { app: { booleanValue: true } });
    await put(P, '(default)', 'users/u1', { role: s('admin') });
    await put(P, '(default)', 'appOnly/z', { a: s('1') });
    // אוספי האפליקציה שגם באתר יש להם כללים (APP) – לא מועתקים (החלטת המתאם, 8.12.2026)
    await put(P, '(default)', 'staff/u1', { role: s('manager'), active: { booleanValue: true } });
    await put(P, '(default)', 'cfg/main', { x: s('1') });
    await put(P, '(default)', 'bk/b1', { blob: s('גיבוי') });
    await put(P, '(default)', 'bk/b2', { blob: s('גיבוי') });
  });

  it('plan: ספירות וחתימות, אפס כתיבות, מסד site נשאר ריק', async () => {
    const r = await run('plan');
    assert.equal(r.ok, true);
    assert.equal(r.writes, 0);
    assert.equal(r.srcTotal, 8);
    assert.equal(r.collections.orders.srcCount, 5); // o1, o1/i1, o1/odd_sub/z1, o2 (ריק), o2/e1
    assert.equal(r.collections.orders.toCreate, 4);
    assert.equal(r.allEqual, false);
    for (const c of ['b', 'users', 'appOnly', 'staff', 'cfg', 'bk']) assert.ok(r.rootNotCopied.includes(c), c);
    assert.equal(r.notCopiedCounts.staff, 1);
    assert.equal(r.notCopiedCounts.bk, 2);
    assert.equal(r.notCopiedCounts.users, 1);
    assert.equal(r.collections.staff, undefined, 'staff לא בהשוואה');
    assert.deepEqual(r.unknownSubcollections, ['orders/odd_sub']);
    assert.deepEqual(await rootIds(P, 'site'), []);
  });

  it('copy ואז verify: ספירות וחתימות שוות, אותם מזהים, טיפוסים ותתי-אוספים', async () => {
    const before = (await get(P, '(default)', 'customers/c1')).body.updateTime;
    const r = await run('copy');
    assert.equal(r.ok, true);
    assert.equal(r.copy.created, 8);
    assert.equal(r.allEqual, true);
    const v = await run('verify');
    assert.equal(v.ok, true);
    assert.equal(v.allEqual, true);
    assert.equal(v.collections.customers.srcSig, v.collections.customers.dstSig);
    const c1 = (await get(P, 'site', 'b/largpeami/customers/c1')).body;
    assert.deepEqual(c1.fields.bal, { doubleValue: 5 }); // double נשאר double
    assert.equal((await get(P, 'site', 'b/largpeami/orders/o2/order_events/e1')).status, 200);
    assert.equal((await get(P, 'site', 'b/largpeami/customers/c1/favorites/f1')).status, 200);
    assert.equal((await get(P, 'site', 'b/largpeami/orders/o1/odd_sub/z1')).status, 200);
    assert.deepEqual(await rootIds(P, 'site'), ['b']);
    assert.equal((await get(P, 'site', 'b/largpeami/users/u1')).status, 404);
    assert.equal((await get(P, 'site', 'b/largpeami/appOnly/z')).status, 404);
    for (const p of ['staff/u1', 'cfg/main', 'bk/b1']) assert.equal((await get(P, 'site', 'b/largpeami/' + p)).status, 404, p);
    assert.equal((await get(P, '(default)', 'customers/c1')).body.updateTime, before, 'המקור לא השתנה');
    assert.deepEqual(await rootIds(P, '(default)'), ['appOnly', 'b', 'bk', 'cfg', 'customers', 'orders', 'products', 'staff', 'users'], 'שום דבר לא נוסף למסד (default)');
  });

  it('הרצה חוזרת לא משכפלת ולא כותבת', async () => {
    const r = await run('copy');
    assert.equal(r.writes, 0);
    assert.equal(r.copy.created, 0);
    assert.equal(r.collections.orders.dstCount, 5);
    assert.equal(r.allEqual, true);
  });

  it('מסמך ששונה ביעד לא נדרס; עם --update-changed מתעדכן מהמקור', async () => {
    await call('PATCH', url(P, 'site', 'b/largpeami/products/p1'), { fields: { name: { stringValue: 'שונה ביעד' }, price: { doubleValue: 12.5 } } });
    const r = await run('copy');
    assert.equal(r.writes, 0);
    assert.equal(r.copy.changedNotWritten, 1);
    assert.deepEqual(r.copy.changedByCollection, { products: 1 }); // רק ספירה לפי אוסף, בלי נתיבים
    assert.equal((await get(P, 'site', 'b/largpeami/products/p1')).body.fields.name.stringValue, 'שונה ביעד');
    assert.equal((await run('verify')).ok, false);
    const u = await run('copy', { updateChanged: true });
    assert.equal(u.copy.updated, 1);
    assert.equal(u.allEqual, true);
    assert.equal((await get(P, 'site', 'b/largpeami/products/p1')).body.fields.name.stringValue, 'בלון');
  });

  it('מסמך עם הפניה (reference) עוצר את ההעתקה לפני כל כתיבה', async () => {
    const PR = 'demo-sitecopy-ref';
    await put(PR, '(default)', 'orders/r1', { ref: { referenceValue: `projects/${PR}/databases/(default)/documents/products/p1` } });
    const plan = await T.run({ mode: 'plan', project: PR, confirm: CONF, log: quiet });
    assert.equal(plan.refs, 1);
    await assert.rejects(T.run({ mode: 'copy', project: PR, confirm: CONF, log: quiet }), /הפניה/);
    assert.deepEqual(await rootIds(PR, 'site'), []);
  });

  it('חסימות: largpeami, אישור שגוי, פרויקט שאינו דמה באמולטור, פרויקט אחר בענן', async () => {
    await assert.rejects(T.run({ mode: 'plan', project: 'largpeami', confirm: CONF, log: quiet }), /largpeami/);
    await assert.rejects(T.run({ mode: 'copy', project: P, confirm: 'largpeami', log: quiet }), /largpeami/);
    await assert.rejects(T.run({ mode: 'copy', project: P, confirm: 'yes', log: quiet }), /--confirm/);
    await assert.rejects(T.run({ mode: 'copy', project: CONF, confirm: CONF, log: quiet }), /demo-/);
    await assert.rejects(T.run({ mode: 'wipe', project: P, confirm: CONF, log: quiet }), /מצב לא מוכר/);
    // מצב ענן (בלי אמולטור) – השומר עוצר לפני כל פנייה לרשת
    const cloud = (project, env = {}) => () => T.checkTarget({ project, confirm: CONF, emulatorHost: '', env });
    assert.throws(cloud('largpeami'), /largpeami/);
    assert.throws(cloud('other-project-1'), /מותר רק פרויקט הבדיקה/);
    assert.throws(cloud('largpeami-test'), /מותר רק פרויקט הבדיקה/);
    assert.throws(cloud(CONF), /GOOGLE_APPLICATION_CREDENTIALS/);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-'));
    const wrong = path.join(dir, 'sa.json');
    fs.writeFileSync(wrong, JSON.stringify({ project_id: 'largpeami' }));
    assert.throws(cloud(CONF, { GOOGLE_APPLICATION_CREDENTIALS: wrong }), /largpeami/);
    const right = path.join(dir, 'sa2.json');
    fs.writeFileSync(right, JSON.stringify({ project_id: CONF }));
    assert.deepEqual(cloud(CONF, { GOOGLE_APPLICATION_CREDENTIALS: right })(), { project: CONF, emulator: false });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('שורת הפקודה: largpeami נעצר בקוד 2 בלי כתיבה', () => {
    const env = { ...process.env };
    const r = spawnSync(process.execPath, [SCRIPT, 'copy', '--project', 'largpeami', '--confirm', CONF], { encoding: 'utf8', env, timeout: 30000 });
    assert.equal(r.status, 2, r.stderr);
    assert.match(r.stderr, /largpeami/);
    const r2 = spawnSync(process.execPath, [SCRIPT, 'plan', '--project', P, '--confirm', CONF], { encoding: 'utf8', env, timeout: 60000 });
    assert.equal(r2.status, 0, r2.stderr);
    assert.match(r2.stdout, /customers \| 2 \| 2/);
  });

  it('כתיבה רק למסד site תחת b/largpeami/; אין דרך למחוק', async () => {
    assert.throws(() => new T.SiteFs({ project: P, db: '(default)', writable: true, emulatorHost: HOST, token: async () => 'owner' }), /site/);
    const ro = new T.SiteFs({ project: P, db: '(default)', writable: false, emulatorHost: HOST, token: async () => 'owner' });
    assert.throws(() => ro.assertWritable('b/largpeami/orders/x'), /קריאה בלבד/);
    const w = new T.SiteFs({ project: P, db: 'site', writable: true, emulatorHost: HOST, token: async () => 'owner' });
    for (const p of ['orders/x', 'b/otherbiz/orders/x', 'b/largpeami', 'b/largpeami/orders', 'users/u1']) assert.throws(() => w.assertWritable(p), /נחסמה/, p);
    await assert.rejects(w.req('DELETE', url(P, 'site', 'b/largpeami/orders/o1')), /שיטה אסורה/);
    await assert.rejects(w.writeDocs([{ path: 'b/largpeami/orders/o1', fields: {}, kind: 'update' }]), /לא מותר/);
    const src = fs.readFileSync(SCRIPT, 'utf8');
    assert.ok(!/['"]DELETE['"]/.test(src), 'אין DELETE בקוד');
    assert.ok(!/\bdelete:\s/.test(src), 'אין כתיבת delete ב-batchWrite');
    assert.ok(!T.checkCollections().some((c) => T.NEVER.includes(c)));
    assert.throws(() => T.checkCollections(['orders', 'users']), /אסורים/);
  });

  it('אוספי האפליקציה לא נכנסים להעתקה (לפי firebase/firestore.rules ו-firebase/functions)', () => {
    const C = require('../scripts/lib/site-collections');
    const appRoot = path.resolve(__dirname, '..', '..');
    // כל שם אוסף שהאפליקציה מגדירה בכללים או כותבת/קוראת בשרת שלה
    const names = new Set();
    const rules = fs.readFileSync(path.join(appRoot, 'firestore.rules'), 'utf8');
    for (const m of rules.matchAll(/match\s+\/([A-Za-z0-9_-]+)\//g)) names.add(m[1]);
    const files = [];
    (function walk(d) {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        if (['node_modules', 'test', 'tests'].includes(f.name)) continue;
        const p = path.join(d, f.name);
        // א8 (איחוד עם א5–א7): site-*.js בשרת האפליקציה הם הגשרים שכותבים למסד site (sdb: products, categories, app_status) –
        // אלה אוספים של האתר ולא של האפליקציה, ולכן לא נספרים כאן
        if (!f.isDirectory() && /^site-/.test(f.name)) continue;
        if (f.isDirectory()) walk(p); else if (/\.(js|cjs|mjs)$/.test(f.name)) files.push(p);
      }
    })(path.join(appRoot, 'functions'));
    assert.ok(files.length > 10, 'קוד השרת של האפליקציה נמצא');
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/['"`]([A-Za-z0-9_-]+)\/[^'"`\s]/g)) names.add(m[1]);
      for (const m of src.matchAll(/\.(?:collection|collectionGroup)\(\s*['"`]([A-Za-z0-9_-]+)['"`]/g)) names.add(m[1]);
    }
    const appInRoot = C.ROOT.filter((c) => names.has(c));
    assert.ok(appInRoot.includes('staff') && appInRoot.includes('bk'), 'הזיהוי עובד');
    assert.deepEqual(appInRoot.filter((c) => !C.APP.includes(c)), [], 'אוסף שהאפליקציה כותבת חייב להיות ב-APP (לא מועתק)');
    const bad = C.COPY.filter((c) => names.has(c) || C.APP.includes(c) || C.APP_ONLY.includes(c));
    assert.deepEqual(bad, [], 'אוסף של האפליקציה נכנס ל-COPY');
    for (const c of [...C.APP, ...C.APP_ONLY]) assert.throws(() => T.checkCollections(['orders', c]), /אסורים/, c);
    assert.deepEqual(T.checkCollections(), C.COPY);
    assert.ok(C.COPY.includes('audit_log') && C.COPY.includes('table_bases') && C.COPY.includes('members'));
  });

  it('מסד site שלא קיים מזוהה (exists=false)', async () => {
    const c = new T.SiteFs({ project: P, db: 'site', emulatorHost: HOST, token: async () => 'owner' });
    c.req = async (m, u, b, o) => { assert.equal(o.allow404, true); return null; };
    assert.equal(await c.exists(), false);
  });

  it('בדיקת הגיבוי: bucket של פרויקט הבדיקה וקובץ overall_export_metadata', () => {
    assert.deepEqual(T.parseGsUri('gs://largpeami-test-f4691.firebasestorage.app/site_copy_backups/run1'), { bucket: 'largpeami-test-f4691.firebasestorage.app', prefix: 'site_copy_backups/run1' });
    assert.throws(() => T.parseGsUri('/tmp/x'), /gs:/);
    assert.equal(T.bucketOfProject('largpeami-test-f4691.firebasestorage.app', CONF), true);
    assert.equal(T.bucketOfProject('largpeami.firebasestorage.app', CONF), false);
    assert.equal(T.bucketOfProject('largpeami-test-f4691-evil', CONF), false);
    const pre = 'site_copy_backups/run1';
    assert.equal(T.backupLooksComplete([{ name: pre + '/run1.overall_export_metadata', size: '120' }], pre), true);
    assert.equal(T.backupLooksComplete([{ name: pre + '/run1.overall_export_metadata', size: '0' }], pre), false);
    assert.equal(T.backupLooksComplete([{ name: pre + '/all_namespaces/x', size: '9' }], pre), false);
    assert.equal(T.backupLooksComplete([], pre), false);
  });

  // א8 סבב 3: export של gcloud נכשל בפרויקט הבדיקה (bucket ב-us-east1) – גיבוי JSON לקריאה בלבד במקומו
  describe('גיבוי JSON (backup) ו-copy עם --backup-json', () => {
    const PB = 'demo-sitecopy-bk';
    const BUCKET = PB + '.firebasestorage.app';
    const URI = `gs://${BUCKET}/site_copy_backups/run1-1`;
    const SHOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scb-'));
    const local = path.join(dir, 'backup.json');
    const runB = (mode, extra = {}) => T.run({ mode, project: PB, confirm: CONF, log: quiet, ...extra });
    const gcs = () => new T.Gcs({ token: async () => 'owner', emulatorHost: SHOST });
    let plan;
    before(async () => {
      assert.ok(SHOST, 'צריך אמולטור Storage');
      await put(PB, '(default)', 'products/p1', { name: { stringValue: 'בלון' }, price: { doubleValue: 3 } });
      await put(PB, '(default)', 'products/p1/product_variants/v1', { c: { stringValue: 'כחול' } });
      await put(PB, '(default)', 'orders/o9/order_events/e1', { t: { stringValue: 'x' } }); // אב "ריק"
      await put(PB, '(default)', 'staff/u1', { role: { stringValue: 'manager' } }); // של האפליקציה – לא בגיבוי
      plan = await runB('plan');
    });

    it('backup: קריאה בלבד, תואם ל-plan, נכתב לקובץ מקומי ול-bucket ונבדק בקריאה חוזרת', async () => {
      const r = await runB('backup', { backupOut: URI, backupLocal: local, expectPlan: plan });
      assert.equal(r.ok, true);
      assert.equal(r.verified, true);
      assert.equal(r.matchesPlan, true);
      assert.equal(r.total, plan.srcTotal);
      assert.equal(r.total, 3); // p1, v1, e1 (o9 "ריק" לא נספר)
      assert.equal(r.writes, 2, 'רק backup.json ו-manifest.json');
      const b = JSON.parse(fs.readFileSync(local, 'utf8'));
      assert.deepEqual(b.docs.map((d) => d.path), ['orders/o9', 'orders/o9/order_events/e1', 'products/p1', 'products/p1/product_variants/v1']);
      assert.deepEqual(b.docs[2].fields.price, { doubleValue: 3 }, 'double נשאר double');
      assert.ok(!b.docs.some((d) => d.path.startsWith('staff/')), 'אוסף של האפליקציה לא בגיבוי');
      assert.ok(fs.existsSync(path.join(dir, 'manifest.json')));
      const v = await T.verifyJsonBackup(gcs(), URI, PB, T.checkCollections());
      assert.equal(v.total, 3);
      assert.equal(v.sha256, r.sha256);
      assert.deepEqual(await rootIds(PB, 'site'), [], 'הגיבוי לא כותב ל-Firestore');
      assert.deepEqual(await rootIds(PB, '(default)'), ['orders', 'products', 'staff']);
      await assert.rejects(runB('backup', { backupOut: URI, backupLocal: local }), /כבר קיים/, 'אין דריסה של גיבוי');
    });

    it('backup עוצר אם לא תואם ל-plan, ונשמר רק תחת site_copy_backups/ של הפרויקט', async () => {
      const bad = JSON.parse(JSON.stringify(plan));
      bad.srcTotal += 1;
      await assert.rejects(runB('backup', { backupOut: URI + 'x', backupLocal: local, expectPlan: bad }), /לא תואם ל-plan/);
      assert.equal(await gcs().meta(BUCKET, 'site_copy_backups/run1-1x/backup.json'), null, 'שום דבר לא נכתב');
      await assert.rejects(runB('backup', { backupOut: `gs://${BUCKET}/other/run1`, backupLocal: local }), /site_copy_backups/);
      await assert.rejects(runB('backup', { backupOut: `gs://${BUCKET}/site_copy_backups/../x`, backupLocal: local }), /site_copy_backups/);
      await assert.rejects(runB('backup', { backupOut: 'gs://largpeami.firebasestorage.app/site_copy_backups/r', backupLocal: local }), /אינו של/);
      await assert.rejects(runB('backup', { backupOut: URI + 'y' }), /--backup-local/);
      await assert.rejects(runB('backup', { backupOut: URI + 'z', backupLocal: path.join(__dirname, 'x.json') }), /בתוך המאגר/);
      await assert.rejects(gcs().uploadNew(BUCKET, 'product_photos/x.json', Buffer.from('{}'), 'application/json'), /נחסמה/);
    });

    it('copy עם --backup-json: עובד עם גיבוי תקין, ועוצר עם גיבוי פגום, חסר או ישן', async () => {
      // גיבוי פגום: התוכן לא תואם ל-sha256 שב-manifest
      const g = gcs();
      const man = JSON.parse((await g.download(BUCKET, 'site_copy_backups/run1-1/manifest.json')).toString('utf8'));
      await g.uploadNew(BUCKET, 'site_copy_backups/bad/backup.json', Buffer.from('{"kind":"x"}'), 'application/json');
      await g.uploadNew(BUCKET, 'site_copy_backups/bad/manifest.json', Buffer.from(JSON.stringify(man)), 'application/json');
      await assert.rejects(runB('copy', { backupJson: `gs://${BUCKET}/site_copy_backups/bad` }), /sha256/);
      await assert.rejects(runB('copy', { backupJson: `gs://${BUCKET}/site_copy_backups/none` }), /לא נמצא/);
      assert.deepEqual(await rootIds(PB, 'site'), [], 'שום דבר לא הועתק');
      const r = await runB('copy', { backupJson: URI });
      assert.equal(r.ok, true);
      assert.equal(r.backupJson.total, 3);
      assert.equal(r.copy.created, 3);
      assert.equal(r.allEqual, true);
      // המקור השתנה אחרי הגיבוי ← לא מעתיקים עד גיבוי חדש
      await put(PB, '(default)', 'products/p2', { name: { stringValue: 'חדש' } });
      await assert.rejects(runB('copy', { backupJson: URI }), /השתנה מאז הגיבוי/);
      assert.equal((await get(PB, 'site', 'b/largpeami/products/p2')).status, 404);
    });

    it('שורת הפקודה מכירה את backup ו---backup-json', () => {
      const src = fs.readFileSync(SCRIPT, 'utf8');
      for (const k of ["a['backup-json']", "a['backup-out']", "a['backup-local']", "a['expect-plan']"]) assert.ok(src.includes(k), k);
      assert.ok(!/['"]DELETE['"]/.test(src) && !/\bdelete:\s/.test(src), 'אין מחיקה');
    });

    it('manifest של פרויקט/מסד אחר, רשימת אוספים אחרת, וגודל/ספירה/חתימה שונים (כש-sha256 תקין) ← עצירה', async () => {
      const g = gcs();
      const body = await g.download(BUCKET, 'site_copy_backups/run1-1/backup.json');
      const man0 = JSON.parse((await g.download(BUCKET, 'site_copy_backups/run1-1/manifest.json')).toString('utf8'));
      const colls = T.checkCollections();
      const cases = {
        proj: [(m) => { m.project = 'demo-other'; }, /פרויקט או מסד אחר/],
        db: [(m) => { m.srcDb = 'site'; }, /פרויקט או מסד אחר/],
        colls: [(m) => { m.collections = m.collections.filter((c) => c !== 'products'); }, /רשימת האוספים/],
        size: [(m) => { m.size += 1; }, /הגודל או ה-sha256/],
        total: [(m) => { m.total += 1; }, /ספירה 3 מול 4/],
        count: [(m) => { m.perCollection.products.count += 1; }, /ספירה או חתימה של products/],
        sig: [(m) => { m.perCollection.products.sig = '0'.repeat(64); }, /ספירה או חתימה של products/],
      };
      for (const [k, [mut, re]] of Object.entries(cases)) {
        const m = JSON.parse(JSON.stringify(man0));
        mut(m);
        assert.equal(m.sha256, man0.sha256, 'sha256 נשאר תקין');
        await g.uploadNew(BUCKET, `site_copy_backups/t-${k}/backup.json`, body, 'application/json');
        await g.uploadNew(BUCKET, `site_copy_backups/t-${k}/manifest.json`, Buffer.from(JSON.stringify(m)), 'application/json');
        await assert.rejects(T.verifyJsonBackup(g, `gs://${BUCKET}/site_copy_backups/t-${k}`, PB, colls), re, k);
      }
      // דרך copy: עוצר לפני כל כתיבה
      const before = await rootIds(PB, 'site');
      await assert.rejects(runB('copy', { backupJson: `gs://${BUCKET}/site_copy_backups/t-proj` }), /פרויקט או מסד אחר/);
      await assert.rejects(runB('copy', { backupJson: `gs://${BUCKET}/site_copy_backups/t-colls` }), /רשימת האוספים/);
      assert.deepEqual(await rootIds(PB, 'site'), before);
    });

    it('copy בענן (לא אמולטור) בלי גיבוי נעצר לפני כל פנייה לרשת', async () => {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), 'scc-'));
      const sa = path.join(d, 'sa.json');
      fs.writeFileSync(sa, JSON.stringify({ project_id: CONF }));
      const realFetch = global.fetch;
      let calls = 0;
      global.fetch = async () => { calls++; throw new Error('אסור לפנות לרשת בבדיקה'); };
      try {
        await assert.rejects(T.run({ mode: 'copy', project: CONF, confirm: CONF, log: quiet, env: { GOOGLE_APPLICATION_CREDENTIALS: sa } }), /copy בענן דורש גיבוי/);
      } finally { global.fetch = realFetch; fs.rmSync(d, { recursive: true, force: true }); }
      assert.equal(calls, 0, 'אין שום פנייה לרשת, ולכן אין כתיבה');
    });
  });

  it('אין נתיבי מסמכים בדוחות וביומנים (plan, copy, שונים, verify, הפניות)', async () => {
    const PN = 'demo-sitecopy-np';
    const SECRET = ['zzSecretProd1', 'zzSecretOrd2', 'zzSecretSub3'];
    await put(PN, '(default)', 'products/zzSecretProd1', { name: { stringValue: 'x' } });
    await put(PN, '(default)', 'orders/zzSecretOrd2/order_items/zzSecretSub3', { q: { integerValue: '1' } });
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'scn-'));
    const lines = [];
    const log = (x) => lines.push(String(x));
    const go = (mode, extra = {}) => T.run({ mode, project: PN, confirm: CONF, log, report: path.join(d, 'r-' + mode + '.json'), ...extra });
    await go('plan');
    await go('copy');
    await call('PATCH', url(PN, 'site', 'b/largpeami/products/zzSecretProd1'), { fields: { name: { stringValue: 'שונה' } } });
    const c = await go('copy');
    assert.deepEqual(c.copy.changedByCollection, { products: 1 });
    assert.equal(c.copy.changedPaths, undefined);
    assert.equal(c.copy.failedPaths, undefined);
    await go('verify');
    // הפניה: הודעת העצירה רק עם ספירה לפי אוסף
    const PR2 = 'demo-sitecopy-np2';
    await put(PR2, '(default)', 'orders/zzSecretOrd2', { ref: { referenceValue: `projects/${PR2}/databases/(default)/documents/products/zzSecretProd1` } });
    const e = await T.run({ mode: 'copy', project: PR2, confirm: CONF, log }).catch((x) => x);
    assert.match(e.message, /לפי אוסף: \{"orders":1\}/);
    lines.push(e.message);
    const all = lines.join('\n') + fs.readdirSync(d).map((f) => fs.readFileSync(path.join(d, f), 'utf8')).join('\n');
    assert.equal(fs.readdirSync(d).length, 3);
    for (const id of SECRET) assert.ok(!all.includes(id), 'מזהה מסמך דלף לדוח או ליומן: ' + id);
    assert.ok(/products/.test(all), 'שמות אוספים מותרים');
    fs.rmSync(d, { recursive: true, force: true });
  });

  it('הודעות שגיאה בלי גוף התשובה: רק קוד הסטטוס', () => {
    assert.equal(T.errCode('{"error":{"code":409,"message":"Document already exists: projects/p/databases/site/documents/b/largpeami/orders/zzSecret","status":"ALREADY_EXISTS"}}'), 'ALREADY_EXISTS');
    assert.equal(T.errCode('not json zzSecret'), '');
    assert.deepEqual(T.countByColl(['orders/a', 'orders/b/x/y', 'products/c']), { orders: 2, products: 1 });
    const src = fs.readFileSync(SCRIPT, 'utf8');
    assert.ok(!/txt\.slice/.test(src), 'אין הדפסה של גוף תשובה');
    assert.ok(!/s\.message/.test(src), 'אין שמירה של הודעת השגיאה של Firestore');
  });

  it('site-data-copy.yml: אין artifact לגיבוי, Copy תלוי בגיבוי, הגשר נבדק לפני הגיבוי, פרויקט קבוע, בלי יצירת bucket', () => {
    const yml = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', '.github', 'workflows', 'site-data-copy.yml'), 'utf8');
    const steps = yml.split(/\n\s+- (?=name:|uses:)/).slice(1);
    const idx = (re) => steps.findIndex((b) => re.test(b.split('\n')[0]));
    for (const b of steps.filter((x) => /upload-artifact/.test(x))) {
      assert.ok(!/backup/i.test(b.replace(/r-\*\.json/g, '')), 'artifact של גיבוי: ' + b.split('\n')[0]);
      assert.ok(!/runner\.temp \}\}\/backup/.test(b));
    }
    const iBridge = idx(/Order bridge must not be deployed/);
    const iBk = idx(/^name: Backup/);
    const iCopy = idx(/^name: Copy \/ verify/);
    assert.ok(iBridge >= 0 && iBk > iBridge && iCopy > iBk, 'הסדר: גשר ← גיבוי ← העתקה');
    assert.match(steps[iBridge], /mode == 'copy'/);
    assert.match(steps[iBk], /id: bk/);
    assert.match(steps[iBk], /mode == 'copy'/);
    assert.match(steps[iBk], /--expect-plan/);
    assert.match(steps[iBk], /r\.ok&&r\.verified&&r\.matchesPlan/);
    assert.match(steps[iBk], /site_copy_backups\/run/);
    assert.match(steps[iCopy], /BK: \$\{\{ steps\.bk\.outputs\.uri \}\}/);
    assert.match(steps[iCopy], /\[ -n "\$BK" \] \|\| \{[^}]*exit 1; \}/);
    assert.match(steps[iCopy], /copy [^\n]*--backup-json "\$BK"/);
    assert.ok(!/--backup-uri/.test(steps[iCopy]));
    assert.match(yml, /\n  PROJECT: largpeami-test-f4691\n/);
    assert.ok(!/inputs\.project|inputs\[project\]/.test(yml), 'הפרויקט לא נבחר בקלט');
    const script = fs.readFileSync(SCRIPT, 'utf8');
    for (const [n, t] of [['yml', yml], ['script', script]]) {
      assert.ok(!/gsutil\s+mb|buckets\s+create|createBucket|storage\/v1\/b\?|storage\/v1\/b['"`]\s*,\s*\{?\s*method:\s*['"]POST/.test(t), 'יצירת bucket ב-' + n);
    }
  });
});
