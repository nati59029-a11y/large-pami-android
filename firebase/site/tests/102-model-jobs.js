'use strict';
// שלב 4.6: תור "תלת-ממד מכל תמונה" – submitModelJob, processModelJobs (runModelJobs), reviewModelJob, ספק הדמה, והכללים.
// חלק 1 – יחידה (בלי מסד). חלק 2 – מול האמולטור: פונקציות, Firestore ו-Storage.
// כל התמונות והמודלים הם דמה. אין שום פנייה החוצה (אין ממיר אמיתי, אין Gemini).

const { describe, it, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const MJ = require('../functions/lib/modelJobs');

const FUNCS = path.join(H.ROOT, 'functions');
const sharp = require(require.resolve('sharp', { paths: [FUNCS] }));
const HEB = /[֐-׿]/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MOCK_ENV = { MODEL3D_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'demo-largpeami' };

// =============================================================================================
// חלק 1: יחידה
// =============================================================================================
describe('4.6 – יחידה: ספק, צורה, קובץ glTF ותמונת תצוגה', () => {
  it('ספק: none (ברירת מחדל) כבוי; mock רק באמולטור / פרויקט דמה / פרויקט הבדיקה; ב-largpeami, ב-prod ובכל ערך אחר – סירוב', () => {
    assert.deepEqual(MJ.providerState({}), { provider: 'none', enabled: false });
    assert.deepEqual(MJ.providerState({ MODEL3D_PROVIDER: 'none' }), { provider: 'none', enabled: false });
    assert.equal(MJ.providerState(MOCK_ENV).enabled, true);
    assert.equal(MJ.providerState({ MODEL3D_PROVIDER: 'mock', GCLOUD_PROJECT: 'largpeami-test-f4691' }).enabled, true);
    for (const env of [
      { MODEL3D_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'largpeami' },
      { MODEL3D_PROVIDER: 'mock', GCLOUD_PROJECT: 'largpeami' },
      { MODEL3D_PROVIDER: 'mock', GCLOUD_PROJECT: 'demo-largpeami', SITE_ENV: 'prod' },
      { MODEL3D_PROVIDER: 'mock', GCLOUD_PROJECT: 'some-other' },
      { MODEL3D_PROVIDER: 'mock' },
    ]) {
      const s = MJ.providerState(env);
      assert.equal(s.enabled, false, JSON.stringify(env));
      assert.equal(s.error.reason, 'mock-not-allowed-here', JSON.stringify(env));
      assert.match(s.error.message, HEB);
    }
    assert.equal(MJ.providerState({ MODEL3D_PROVIDER: 'meshy', GCLOUD_PROJECT: 'demo-largpeami' }).error.reason, 'provider-not-connected');
  });

  it('סוג הצורה לפי השם: צלחת, כוס, קערה, מגש, מפית, מפה; בלי התאמה – צלחת', () => {
    const t = [['צלחת פלסטיק לבנה', 'plate'], ['כוס שתייה שקופה', 'glass'], ['קערה עמוקה', 'bowl'], ['מגש הגשה', 'tray'],
      ['מפית נייר', 'napkin'], ['מפיות בד', 'napkin'], ['מפה לשולחן', 'tablecloth'], ['מפות ניילון', 'tablecloth'], ['משהו אחר', 'plate'], ['', 'plate']];
    for (const [name, kind] of t) assert.equal(MJ.shapeKindOf(name), kind, name);
    assert.deepEqual(MJ.SHAPES, ['plate', 'glass', 'bowl', 'tray', 'napkin', 'tablecloth']);
  });

  it('לכל אחת מ-6 הצורות: glTF תקין (מספרים, גבולות, אורך מאגר), מסומן דמה, והצבע של הצבע', () => {
    for (const kind of MJ.SHAPES) {
      const g = JSON.parse(MJ.buildGltf(kind, '#336699').toString('utf8'));
      assert.equal(g.asset.version, '2.0');
      assert.equal(g.asset.extras.demo, true, kind);
      assert.equal(g.asset.extras.shapeKind, kind);
      assert.match(g.asset.extras.label, /דמה/);
      const buf = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64');
      assert.equal(buf.length, g.buffers[0].byteLength, kind);
      const [pos, idx] = g.accessors;
      assert.equal(g.bufferViews[0].byteLength, pos.count * 12);
      assert.equal(g.bufferViews[1].byteLength, idx.count * 2);
      assert.equal(idx.count % 3, 0);
      const maxIdx = Math.max(...Array.from({ length: idx.count }, (_, i) => buf.readUInt16LE(g.bufferViews[1].byteOffset + i * 2)));
      assert.ok(maxIdx < pos.count, kind + ': אינדקס בתוך הטווח');
      assert.ok(pos.max.every((v, i) => v >= pos.min[i]) && pos.max[1] > pos.min[1] - 1e-9);
      assert.deepEqual(g.materials[0].pbrMetallicRoughness.baseColorFactor.map((x) => Math.round(x * 255)), [0x33, 0x66, 0x99, 255]);
    }
  });

  it('תמונת התצוגה: WebP בגודל קבוע, ועל התמונה כיתוב בעברית (הפס העליון אינו חלק)', async () => {
    for (const kind of MJ.SHAPES) {
      const b = await MJ.buildPreview(kind, '#cc3322');
      const m = await sharp(b).metadata();
      assert.deepEqual([m.format, m.width, m.height], ['webp', 480, 360], kind);
      const top = await sharp(b).extract({ left: 0, top: 6, width: 480, height: 36 }).stats();
      assert.ok(top.channels.some((c) => c.stdev > 10), kind + ': יש כיתוב בפס העליון');
    }
    assert.match(MJ.LABEL, /דמה/);
  });
});

// =============================================================================================
// חלק 2: אמולטור
// =============================================================================================
const HAS_EMU = !!process.env.FIRESTORE_EMULATOR_HOST;
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const FN_HOST = () => process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(`http://${FN_HOST()}/${H.PROJECT_ID}/us-central1/${name}`, { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, result: json && json.result, message: json && json.error && json.error.message, details: json && json.error && json.error.details, text };
}
const BUCKET = 'demo-largpeami';
function admin() {
  if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
  const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
  if (!A.getApps().length) A.initializeApp({ projectId: H.PROJECT_ID, storageBucket: BUCKET });
  return {
    db: require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore(),
    bucket: require(require.resolve('firebase-admin/storage', { paths: [FUNCS] })).getStorage().bucket(BUCKET),
  };
}

const NAMES = ['צלחת', 'כוס', 'קערה', 'מגש', 'מפית', 'מפה'];
const N = 20;
const pid = (i) => 'mp' + String(i).padStart(2, '0');
const photoOf = (i) => `products/${pid(i)}/v1/front_1.webp`;
let WEBP = null;

async function seed(env, A, { files = true } = {}) {
  await H.seed(env);
  await env.clearStorage();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    const b = db.batch();
    b.set(db.doc('settings/public'), { siteMode: 'demo' });
    b.set(db.doc('customers/c_priv'), { type: 'customer_private', name: 'דמו – פרטי', email: 'c_priv@example.invalid', createdVia: 'checkout', active: true });
    b.set(db.doc('categories/demo-cat'), { name: 'דמו', parentId: null, order: 1, active: true, isBakingProduct: false });
    for (let i = 1; i <= N; i++) {
      b.set(db.doc('products/' + pid(i)), { name: `דמו – ${NAMES[i % NAMES.length]} ${i}`, sku: 'MP' + i, categoryId: 'demo-cat', pricePrivate: 10, unitsPerPack: 10, active: true, soldOutAll: false, isDemo: true });
      b.set(db.doc(`products/${pid(i)}/product_variants/v1`), { colorName: 'כחול', colorHex: '#336699', images: [{ path: photoOf(i), angle: 'front', order: 1, isMain: true }], soldOut: false, isDemo: true });
    }
    await b.commit();
  });
  // clearStorage מנקה רק את ה-bucket של הכללים; הקבצים שהשרת כותב (BACKUP_BUCKET) נמחקים כאן, באמולטור בלבד
  await A.bucket.deleteFiles({ force: true });
  if (files) for (let i = 1; i <= N; i++) await A.bucket.file(photoOf(i)).save(WEBP, { contentType: 'image/webp', resumable: false });
}
// קובץ שלא קיים: הכלל מתיר קריאה (get) ולכן השגיאה היא "לא נמצא" ולא "אין הרשאה"
const assertNotFound = (p) => assert.rejects(p, (e) => /object-not-found/.test(String(e && (e.code || e.message))));
const modelFiles = async (bucket) => (await bucket.getFiles({ prefix: 'models/' }))[0].filter((f) => f.name.startsWith('models/'));
const adminDb = async (env, fn) => { let v; await env.withSecurityRulesDisabled(async (c) => { v = await fn(c.firestore()); }); return v; };
const docOf = (env, p) => adminDb(env, async (db) => { const s = await db.doc(p).get(); return s.exists ? s.data() : null; });
const allJobs = (env) => adminDb(env, async (db) => (await db.collection('model_jobs').get()).docs.map((d) => Object.assign({ id: d.id }, d.data())));
const submitAll = async (n = N) => {
  const ids = [];
  for (let i = 1; i <= n; i++) { const r = await call('submitModelJob', 'u_mgr', { productId: pid(i), variantId: 'v1' }); assert.equal(r.status, 'OK', r.text); ids.push(r.result.jobId); }
  return ids;
};

describe('4.6 – אמולטור: תור המודלים', { skip: !HAS_EMU && 'אין אמולטור' }, () => {
  let env; let A;
  before(async () => {
    env = await H.getEnv();
    A = admin();
    WEBP = await sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 51, g: 102, b: 153 } } }).webp().toBuffer();
  });
  beforeEach(async () => { await seed(env, A); });
  after(async () => {
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });

  // ---------------- submitModelJob ----------------
  it('submitModelJob: עובד, לקוח, גולש ועובד מושבת נחסמים (בלי עבודה); מנהל מכניס לתור עם השדות מהחוזה', async () => {
    for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      const r = await call('submitModelJob', uid, { productId: pid(1), variantId: 'v1' });
      assert.equal(r.status, st, `${uid}: ${r.text}`);
    }
    assert.equal((await allJobs(env)).length, 0, 'החסימות לא יצרו עבודה');
    const r = await call('submitModelJob', 'u_mgr', { productId: pid(1), variantId: 'v1' });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual([r.result.status, r.result.deduped], ['queued', false]);
    const j = await docOf(env, 'model_jobs/' + r.result.jobId);
    assert.deepEqual([j.productId, j.variantId, j.sourcePaths, j.status, j.modelPath, j.shapeKind, j.reviewedBy], [pid(1), 'v1', [photoOf(1)], 'queued', null, null, null]);
    assert.deepEqual([j.origin, j.createdBy, j.attempts, j.isDemo], ['manual', 'u_mgr', 0, true]);
  });

  it('submitModelJob: בלי ספק (none) זו לא שגיאה; כפילות לצבע עם עבודה פעילה לא נוצרת; קלט לא תקין נדחה בעברית', async () => {
    const a = await call('submitModelJob', 'u_mgr', { productId: pid(2), variantId: 'v1' });
    assert.equal(a.status, 'OK', a.text);
    assert.deepEqual([a.result.provider, a.result.processing], ['none', false], 'ב-emulator MODEL3D_PROVIDER לא מוגדר');
    const b = await call('submitModelJob', 'u_mgr', { productId: pid(2), variantId: 'v1' });
    assert.deepEqual([b.status, b.result.deduped, b.result.jobId], ['OK', true, a.result.jobId]);
    assert.equal((await allJobs(env)).length, 1);
    const bads = [
      [{ productId: 'nope', variantId: 'v1' }, 'NOT_FOUND'],
      [{ productId: pid(3), variantId: 'nope' }, 'NOT_FOUND'],
      [{ productId: pid(3), variantId: 'v1', sourcePaths: ['products/other/x.webp'] }, 'INVALID_ARGUMENT'],
      [{ productId: pid(3), variantId: 'v1', sourcePaths: [] }, 'INVALID_ARGUMENT'],
      [{ productId: pid(3), variantId: 'v1', extra: 1 }, 'INVALID_ARGUMENT'],
      [{ productId: pid(3) }, 'INVALID_ARGUMENT'],
      [{ productId: '../x', variantId: 'v1' }, 'INVALID_ARGUMENT'],
    ];
    for (const [d, st] of bads) { const r = await call('submitModelJob', 'u_mgr', d); assert.equal(r.status, st, JSON.stringify(d) + ' ' + r.text); assert.match(r.message, HEB); }
    // צבע בלי תמונה מאושרת
    await adminDb(env, (db) => db.doc(`products/${pid(4)}/product_variants/v1`).update({ images: [] }));
    const np = await call('submitModelJob', 'u_mgr', { productId: pid(4), variantId: 'v1' });
    assert.equal(np.status, 'FAILED_PRECONDITION'); assert.equal(np.details && np.details.reason, 'no-photo');
    assert.equal((await allJobs(env)).length, 1);
    // תנאי קיום: מנהל כן מצליח עם נתיב שכן שייך לצבע
    const ok = await call('submitModelJob', 'u_mgr', { productId: pid(3), variantId: 'v1', sourcePaths: [photoOf(3)] });
    assert.equal(ok.status, 'OK', ok.text);
  });

  it('תור מלא: מעל 500 עבודות ממתינות נדחה בהודעה בעברית', async () => {
    await adminDb(env, async (db) => {
      for (let k = 0; k < 5; k++) { const b = db.batch(); for (let i = 0; i < 100; i++) b.set(db.doc(`model_jobs/fill_${k}_${i}`), { productId: 'x', variantId: 'v1', status: 'queued' }); await b.commit(); }
    });
    const r = await call('submitModelJob', 'u_mgr', { productId: pid(1), variantId: 'v1' });
    assert.equal(r.status, 'RESOURCE_EXHAUSTED'); assert.match(r.message, HEB);
    await adminDb(env, async (db) => { await db.doc('model_jobs/fill_0_0').delete(); });
    assert.equal((await call('submitModelJob', 'u_mgr', { productId: pid(1), variantId: 'v1' })).status, 'OK', 'תנאי קיום: כשיש מקום – מצליח');
  });

  // ---------------- 20 עבודות ברקע ----------------
  it('20 עבודות נכנסות לתור ומעובדות ברקע עד ready_for_review: קבצים ב-pending, מסומנים דמה, ולא מוחזרות לעורך', async () => {
    const ids = await submitAll();
    assert.equal(new Set(ids).size, N);
    assert.deepEqual([...new Set((await allJobs(env)).map((j) => j.status))], ['queued']);
    const stats = { converted: 0 };
    const t0 = Date.now();
    const r = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, stats });
    const ms = Date.now() - t0;
    assert.deepEqual([r.enabled, r.claimed, r.ready, r.failed, r.requeued, r.lost], [true, N, N, 0, 0, 0], JSON.stringify(r));
    assert.equal(stats.converted, N);
    const jobs = await allJobs(env);
    assert.deepEqual([...new Set(jobs.map((j) => j.status))], ['ready_for_review']);
    for (const j of jobs) {
      const want = MJ.shapeKindOf((await docOf(env, 'products/' + j.productId)).name);
      assert.equal(j.shapeKind, want, j.productId);
      assert.equal(j.attempts, 1);
      assert.deepEqual([j.modelPath, j.previewPath, j.lockedBy, j.lockUntil, j.provider], [`models/pending/${j.id}/model.gltf`, `models/pending/${j.id}/preview.webp`, null, null, 'mock']);
      const [m] = await A.bucket.file(j.modelPath).download();
      const g = JSON.parse(m.toString('utf8'));
      assert.equal(g.asset.extras.demo, true); assert.equal(g.asset.extras.shapeKind, want);
      const [pv] = await A.bucket.file(j.previewPath).download();
      assert.equal((await sharp(pv).metadata()).format, 'webp');
    }
    assert.deepEqual([...new Set(jobs.map((j) => j.shapeKind))].sort(), [...MJ.SHAPES].sort(), 'כל 6 הסוגים הופיעו');
    // לא מוחזר לעורך: אין model3d בשום צבע, והקבצים ב-pending סגורים לכולם חוץ ממנהל
    for (let i = 1; i <= N; i++) assert.equal((await docOf(env, `products/${pid(i)}/product_variants/v1`)).model3d, undefined);
    const j0 = jobs[0];
    for (const role of ['guest', 'signedIn', 'employee']) await assertFails(H.ctxFor(env, role).storage().ref(j0.modelPath).getMetadata());
    await assertSucceeds(H.ctxFor(env, 'manager').storage().ref(j0.modelPath).getMetadata());
    assert.equal((await A.bucket.file(`models/approved/${j0.id}/model.gltf`).exists())[0], false, 'אין עותק מאושר');
    await assertNotFound(H.ctxFor(env, 'guest').storage().ref(`models/approved/${j0.id}/model.gltf`).getMetadata());
    console.log(`# 20 עבודות עובדו ב-${ms}ms, תפיסות: ${r.claimed}`);
  });

  // ---------------- none ו-mock ב-largpeami ----------------
  it('MODEL3D_PROVIDER=none: העבודות נשארות queued (בלי שינוי ובלי שגיאה). mock ב-largpeami (ובכל פרויקט לא מותר) – סירוב, בלי נגיעה', async () => {
    await submitAll(5);
    const before = await allJobs(env);
    const stats = { converted: 0 };
    for (const env0 of [{}, { MODEL3D_PROVIDER: 'none' }]) {
      const r = await MJ.runModelJobs(A.db, A.bucket, { env: env0, stats });
      assert.deepEqual([r.enabled, r.refused, r.claimed], [false, null, 0]);
    }
    for (const env0 of [
      { MODEL3D_PROVIDER: 'mock', FUNCTIONS_EMULATOR: 'true', GCLOUD_PROJECT: 'largpeami' },
      { MODEL3D_PROVIDER: 'mock', GCLOUD_PROJECT: 'demo-largpeami', SITE_ENV: 'prod' },
      { MODEL3D_PROVIDER: 'mock', GCLOUD_PROJECT: 'some-other-project' },
      { MODEL3D_PROVIDER: 'meshy', GCLOUD_PROJECT: 'demo-largpeami' },
    ]) {
      const r = await MJ.runModelJobs(A.db, A.bucket, { env: env0, stats });
      assert.equal(r.enabled, false, JSON.stringify(env0));
      assert.ok(['mock-not-allowed-here', 'provider-not-connected'].includes(r.refused), JSON.stringify(r));
      assert.equal(r.claimed, 0);
    }
    assert.equal(stats.converted, 0, 'הממיר לא הופעל אף פעם');
    const after = await allJobs(env);
    assert.deepEqual(after.sort((a, b) => a.id.localeCompare(b.id)), before.sort((a, b) => a.id.localeCompare(b.id)), 'אף עבודה לא השתנתה');
    assert.deepEqual([...new Set(after.map((j) => j.status + '/' + j.attempts))], ['queued/0']);
    assert.equal((await modelFiles(A.bucket)).length, 0, 'אין קבצי מודל');
    // תנאי קיום: עם mock מותר באותו מצב – אותן עבודות כן מעובדות
    const ok = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, stats });
    assert.deepEqual([ok.enabled, ok.ready], [true, 5]);
  });

  // ---------------- ריצה כפולה ----------------
  it('ריצה כפולה: שתי ריצות במקביל (Promise.all) – כל עבודה מעובדת פעם אחת בדיוק', async () => {
    await submitAll();
    const calls = new Map();
    const convert = async (ctx) => { const k = ctx.product.sku; calls.set(k, (calls.get(k) || 0) + 1); await sleep(40); return MJ.convertMock(ctx); };
    const stats = { converted: 0 };
    const [r1, r2] = await Promise.all([
      MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, convert, stats }),
      MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, convert, stats }),
    ]);
    assert.equal(r1.claimed + r2.claimed, N, JSON.stringify([r1, r2]));
    assert.equal(r1.ready + r2.ready, N);
    assert.equal(r1.lost + r2.lost, 0);
    assert.equal(calls.size, N);
    assert.deepEqual([...new Set(calls.values())], [1], 'כל עבודה הגיעה לממיר פעם אחת');
    assert.equal(stats.converted, N);
    const jobs = await allJobs(env);
    assert.deepEqual([...new Set(jobs.map((j) => j.status + '/' + j.attempts))], ['ready_for_review/1']);
    console.log(`# ריצה כפולה: ריצה א תפסה ${r1.claimed}, ריצה ב תפסה ${r2.claimed}`);
    // ושליש ריצה אחרי שהכול גמור: אין מה לתפוס
    const r3 = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, convert, stats });
    assert.equal(r3.claimed, 0);
  });

  it('נעילה בטרנזקציה: 8 תפיסות של אותה עבודה באותו רגע (Promise.all) – בדיוק אחת מצליחה', async () => {
    const [id] = await submitAll(1);
    const ref = A.db.doc('model_jobs/' + id);
    const rs = await Promise.all(Array.from({ length: 8 }, (_, k) => MJ._internal.claim(A.db, ref, 'run' + k, Date.now())));
    assert.equal(rs.filter(Boolean).length, 1);
    const j = await docOf(env, 'model_jobs/' + id);
    assert.deepEqual([j.status, j.attempts, rs.findIndex(Boolean) >= 0 && j.lockedBy === 'run' + rs.findIndex(Boolean)], ['processing', 1, true]);
  });

  it('תפיסה: עבודה שנתפסה ועוד בתוקף לא נתפסת שוב; אחרי שפג הזמן – נתפסת מחדש (ניסיון 2)', async () => {
    const [id] = await submitAll(1);
    const now = 1_800_000_000_000;
    await adminDb(env, (db) => db.doc('model_jobs/' + id).update({ status: 'processing', lockedBy: 'other-run', lockUntil: now + 60_000, attempts: 1 }));
    const stats = { converted: 0 };
    const r1 = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, now, stats });
    assert.equal(r1.claimed, 0);
    assert.deepEqual([(await docOf(env, 'model_jobs/' + id)).status, stats.converted], ['processing', 0]);
    const r2 = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, now: now + 61_000, stats });
    assert.deepEqual([r2.claimed, r2.ready], [1, 1]);
    const j = await docOf(env, 'model_jobs/' + id);
    assert.deepEqual([j.status, j.attempts, j.lockedBy], ['ready_for_review', 2, null]);
  });

  it('תפיסה שפגה אחרי 3 ניסיונות: failed בהודעה בעברית, והממיר לא נקרא', async () => {
    const [id] = await submitAll(1);
    const now = 1_800_000_000_000;
    await adminDb(env, (db) => db.doc('model_jobs/' + id).update({ status: 'processing', lockedBy: 'old', lockUntil: now - 1000, attempts: 3 }));
    const stats = { converted: 0 };
    const convert = async (c) => { stats.converted += 1; return MJ.convertMock(c); };
    const r = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, now, convert, stats });
    assert.deepEqual([r.claimed, r.ready, stats.converted], [0, 0, 0]);
    const j = await docOf(env, 'model_jobs/' + id);
    assert.deepEqual([j.status, j.attempts, j.lockedBy], ['failed', 3, null]);
    assert.match(j.errorMessage, HEB);
  });

  it('כישלון: ממיר שנכשל חוזר ל-queued, ואחרי 3 ניסיונות failed עם הודעה בעברית; קובץ מקור חסר – אותו דבר', async () => {
    await submitAll(2);
    const boom = async () => { throw new Error('שגיאת בדיקה'); };
    for (let k = 1; k <= 3; k++) {
      const r = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV, convert: boom, batch: 1 });
      assert.equal(r.claimed, 1);
      const j = (await allJobs(env)).find((x) => x.attempts === k);
      assert.ok(j, 'ניסיון ' + k);
      assert.equal(j.status, k < 3 ? 'queued' : 'failed');
      if (k === 3) { assert.match(j.errorMessage, HEB); assert.equal(j.lockedBy, null); }
    }
    // קובץ מקור חסר (העבודה השנייה): 3 ריצות ← failed
    const left = (await allJobs(env)).filter((j) => j.status === 'queued');
    assert.equal(left.length, 1, 'נשארה עבודה אחת');
    await A.bucket.file(photoOf(Number(left[0].productId.slice(2)))).delete();
    for (let k = 0; k < 3; k++) await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV });
    const lj = await docOf(env, 'model_jobs/' + left[0].id);
    assert.equal(lj.status, 'failed'); assert.match(lj.errorMessage, /קובץ המקור חסר/);
    // failed לא נתפסת שוב
    assert.equal((await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV })).claimed, 0);
  });

  // ---------------- אישור ----------------
  async function readyJobs(n) {
    await submitAll(n);
    const r = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV });
    assert.equal(r.ready, n);
    return allJobs(env);
  }

  it('reviewModelJob: עובד, לקוח, גולש ועובד מושבת לא מאשרים (העבודה נשארת); מנהל מאשר ← model3d בצבע, והקובץ הציבורי נקרא רק עכשיו', async () => {
    const [j] = await readyJobs(1);
    for (const [uid, st] of [['u_emp', 'PERMISSION_DENIED'], ['c_priv', 'PERMISSION_DENIED'], ['u_off', 'PERMISSION_DENIED'], [null, 'UNAUTHENTICATED']]) {
      for (const decision of ['approve', 'reject']) {
        const r = await call('reviewModelJob', uid, { jobId: j.id, decision });
        assert.equal(r.status, st, `${uid}/${decision}: ${r.text}`);
      }
    }
    const still = await docOf(env, 'model_jobs/' + j.id);
    assert.deepEqual([still.status, still.reviewedBy], ['ready_for_review', null]);
    assert.equal((await docOf(env, `products/${j.productId}/product_variants/v1`)).model3d, undefined, 'לא אושר ← לא מוחזר לעורך');
    await assertNotFound(H.ctxFor(env, 'guest').storage().ref(`models/approved/${j.id}/model.gltf`).getMetadata());
    // מנהל מאשר
    const r = await call('reviewModelJob', 'u_mgr', { jobId: j.id, decision: 'approve', note: 'נראה טוב' });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual([r.result.status], ['approved']);
    const d = await docOf(env, 'model_jobs/' + j.id);
    assert.deepEqual([d.status, d.reviewedBy, d.modelPath, d.reviewNote], ['approved', 'u_mgr', `models/approved/${j.id}/model.gltf`, 'נראה טוב']);
    const v = await docOf(env, `products/${j.productId}/product_variants/v1`);
    assert.deepEqual([v.model3d.jobId, v.model3d.path, v.model3d.previewPath, v.model3d.shapeKind, v.model3d.isDemo], [j.id, d.modelPath, `models/approved/${j.id}/preview.webp`, j.shapeKind, true]);
    // הקובץ המאושר נקרא לכולם (קובץ בודד), רשימה רק לצוות; ה-pending נשאר סגור
    for (const role of ['guest', 'signedIn', 'employee', 'manager']) await assertSucceeds(H.ctxFor(env, role).storage().ref(d.modelPath).getMetadata());
    await assertFails(H.ctxFor(env, 'guest').storage().ref(`models/approved/${j.id}`).listAll());
    await assertSucceeds(H.ctxFor(env, 'employee').storage().ref(`models/approved/${j.id}`).listAll());
    await assertFails(H.ctxFor(env, 'guest').storage().ref(j.modelPath).getMetadata());
    await assertFails(H.ctxFor(env, 'employee').storage().ref(j.modelPath).getMetadata());
    const [m1] = await A.bucket.file(d.modelPath).download(); const [m0] = await A.bucket.file(j.modelPath).download();
    assert.ok(m1.equals(m0), 'העותק המאושר זהה למקור');
    const al = await adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', 'model_approve').get()).docs.map((x) => x.data()));
    assert.deepEqual([al.length, al[0].actorUid, al[0].target], [1, 'u_mgr', 'model_jobs/' + j.id]);
    // כבר טופלה
    const again = await call('reviewModelJob', 'u_mgr', { jobId: j.id, decision: 'approve' });
    assert.equal(again.status, 'FAILED_PRECONDITION'); assert.equal(again.details.reason, 'job-done');
  });

  it('reviewModelJob: דחייה ← rejected, הצבע בלי model3d, ואין קובץ מאושר; עבודה שעוד בתור או בעיבוד לא מאושרת; קלט לא תקין נדחה', async () => {
    const [j] = await readyJobs(1);
    const rj = await call('reviewModelJob', 'u_mgr', { jobId: j.id, decision: 'reject' });
    assert.equal(rj.status, 'OK', rj.text);
    const d = await docOf(env, 'model_jobs/' + j.id);
    assert.deepEqual([d.status, d.reviewedBy], ['rejected', 'u_mgr']);
    assert.equal((await docOf(env, `products/${j.productId}/product_variants/v1`)).model3d, undefined);
    assert.equal((await A.bucket.file(`models/approved/${j.id}/model.gltf`).exists())[0], false);
    assert.equal((await call('reviewModelJob', 'u_mgr', { jobId: j.id, decision: 'approve' })).status, 'FAILED_PRECONDITION', 'אי אפשר לאשר אחרי דחייה');
    // עבודה בתור
    const q = await call('submitModelJob', 'u_mgr', { productId: pid(2), variantId: 'v1' });
    const rq = await call('reviewModelJob', 'u_mgr', { jobId: q.result.jobId, decision: 'approve' });
    assert.equal(rq.status, 'FAILED_PRECONDITION'); assert.equal(rq.details.reason, 'not-ready'); assert.match(rq.message, HEB);
    assert.equal((await docOf(env, 'model_jobs/' + q.result.jobId)).status, 'queued');
    for (const [dd, st] of [[{ jobId: j.id, decision: 'maybe' }, 'INVALID_ARGUMENT'], [{ jobId: 'nope', decision: 'approve' }, 'NOT_FOUND'], [{ jobId: j.id, decision: 'reject', x: 1 }, 'INVALID_ARGUMENT'], [{ decision: 'approve' }, 'INVALID_ARGUMENT']]) {
      assert.equal((await call('reviewModelJob', 'u_mgr', dd)).status, st, JSON.stringify(dd));
    }
  });

  it('אישור שנכשל באמצע (העבודה נדחתה אחרי ההעתקה): העותק הציבורי נמחק ולא נשאר קובץ יתום', async () => {
    const [j] = await readyJobs(1);
    // bucket עוטף: אחרי שהעותק נוצר, מנהל אחר דוחה את העבודה (לפני הטרנזקציה של האישור)
    const wrap = (p) => { const real = A.bucket.file(p); return { real, copy: async (d) => { await real.copy(d.real); await adminDb(env, (db) => db.doc('model_jobs/' + j.id).update({ status: 'rejected' })); }, setMetadata: (m) => real.setMetadata(m), delete: (o) => real.delete(o) }; };
    const bucket = { file: wrap };
    await assert.rejects(MJ.reviewModelJob({ auth: { uid: 'u_mgr', token: {} }, data: { jobId: j.id, decision: 'approve' } }, bucket), (e) => e.code === 'failed-precondition');
    assert.equal((await docOf(env, 'model_jobs/' + j.id)).status, 'rejected');
    for (const f of ['model.gltf', 'preview.webp']) assert.equal((await A.bucket.file(`models/approved/${j.id}/${f}`).exists())[0], false, f + ' – אין עותק יתום');
    assert.equal((await A.bucket.file(j.modelPath).exists())[0], true, 'המקור ב-pending נשאר');
    assert.equal((await docOf(env, `products/${j.productId}/product_variants/v1`)).model3d, undefined);
  });

  it('אישור כפול במקביל: אחד מצליח, השני נדחה, ומתועד פעם אחת', async () => {
    const [j] = await readyJobs(1);
    const rs = await Promise.all([1, 2, 3].map(() => call('reviewModelJob', 'u_mgr', { jobId: j.id, decision: 'approve' })));
    assert.equal(rs.filter((r) => r.status === 'OK').length, 1, rs.map((r) => r.status).join());
    assert.equal(rs.filter((r) => r.status === 'FAILED_PRECONDITION').length, 2);
    const al = await adminDb(env, async (db) => (await db.collection('audit_log').where('action', '==', 'model_approve').get()).size);
    assert.equal(al, 1);
  });

  it('מודל שאושר מוחזר, ומי שלא אושר לא: 20 עבודות, 10 מאושרות ו-10 לא, ובכל צבע model3d רק אם אושר', async () => {
    const jobs = await readyJobs(N);
    const approve = jobs.slice(0, 10);
    for (const j of approve) assert.equal((await call('reviewModelJob', 'u_mgr', { jobId: j.id, decision: 'approve' })).status, 'OK');
    const approvedIds = new Set(approve.map((j) => j.productId));
    for (let i = 1; i <= N; i++) {
      const v = await docOf(env, `products/${pid(i)}/product_variants/v1`);
      assert.equal(!!v.model3d, approvedIds.has(pid(i)), pid(i));
    }
    const rest = jobs.slice(10);
    for (const j of rest) assert.equal((await A.bucket.file(`models/approved/${j.id}/model.gltf`).exists())[0], false, 'עבודה שלא אושרה – אין עותק מאושר');
    for (const j of rest.slice(0, 3)) await assertNotFound(H.ctxFor(env, 'guest').storage().ref(`models/approved/${j.id}/model.gltf`).getMetadata());
  });

  // ---------------- קריאה אוטומטית אחרי אישור צילום ----------------
  it('אישור צילום מוצר (assignProductPhoto) מכניס עבודה לתור אוטומטית; דחיית צילום לא; אישור נוסף לאותו צבע לא מכפיל', async () => {
    await H.seed(env);
    await env.clearStorage();
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await db.doc('settings/public').set({ siteMode: 'demo' });
      await db.doc('products/pA').set({ name: 'דמו – צלחת', sku: 'PA', categoryId: 'demo-cat', pricePrivate: 10, unitsPerPack: 10, active: true, soldOutAll: false, isDemo: true });
      await db.doc('products/pA/product_variants/v1').set({ colorName: 'לבן', colorHex: '#FFFFFF', images: [], soldOut: false, placeholder: true, isDemo: true });
    });
    const img = await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 10, g: 100, b: 200 } } }).jpeg().toBuffer();
    const upJob = async (i) => {
      const p = `product_photos_raw/u_emp/PA_v1_top_${i}.jpg`;
      await H.ctxFor(env, 'employee').storage().ref(p).put(new Uint8Array(img), { contentType: 'image/jpeg' });
      const r = await call('processProductPhoto', 'u_emp', { rawPath: p });
      assert.equal(r.status, 'OK', r.text);
      return r.result.jobId;
    };
    const [j1, j2, j3] = [await upJob(1), await upJob(2), await upJob(3)];
    const rej = await call('assignProductPhoto', 'u_mgr', { jobId: j1, decision: 'reject' });
    assert.equal(rej.status, 'OK', rej.text);
    assert.equal((await allJobs(env)).length, 0, 'דחיית צילום לא יוצרת עבודה');
    const a = await call('assignProductPhoto', 'u_mgr', { jobId: j2, decision: 'approve', productId: 'pA', variantId: 'v1', angle: 'front' });
    assert.equal(a.status, 'OK', a.text);
    let jobs = await allJobs(env);
    assert.equal(jobs.length, 1);
    assert.deepEqual([jobs[0].status, jobs[0].origin, jobs[0].productId, jobs[0].variantId, jobs[0].sourcePaths], ['queued', 'auto', 'pA', 'v1', [a.result.image.path]]);
    const b = await call('assignProductPhoto', 'u_mgr', { jobId: j3, decision: 'approve', productId: 'pA', variantId: 'v1', angle: 'side' });
    assert.equal(b.status, 'OK', b.text);
    assert.equal((await allJobs(env)).length, 1, 'יש כבר עבודה פעילה לצבע');
    // והעבודה האוטומטית מעובדת כמו כל עבודה
    const r = await MJ.runModelJobs(A.db, A.bucket, { env: MOCK_ENV });
    assert.deepEqual([r.claimed, r.ready], [1, 1]);
    assert.equal((await allJobs(env))[0].shapeKind, 'plate');
  });

  // ---------------- כללי Firestore ----------------
  it('model_jobs ב-Firestore: מנהל קורא (תנאי קיום); עובד, לקוח וגולש לא קוראים ולא כותבים', async () => {
    const [id] = await submitAll(1);
    await assertSucceeds(H.ctxFor(env, 'manager').firestore().doc('model_jobs/' + id).get());
    for (const role of ['guest', 'signedIn', 'employee', 'disabledEmployee']) {
      const db = H.ctxFor(env, role).firestore();
      await assertFails(db.doc('model_jobs/' + id).get());
      await assertFails(db.collection('model_jobs').get());
      await assertFails(db.doc('model_jobs/' + id).update({ status: 'approved' }));
      await assertFails(db.doc('model_jobs/x1').set({ status: 'queued' }));
    }
    await assertFails(H.ctxFor(env, 'manager').firestore().doc('model_jobs/' + id).update({ status: 'approved' }));
  });
});
