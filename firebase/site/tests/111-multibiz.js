'use strict';
// א3 (7.12.2026): ריבוי עסקים באתר – מסד site, נתיבי b/{bizId}/, codebase site, עותק הרשאות הצוות (members).
// 1. שמות הפונקציות: 8 השמות ששונו, ואין אף שם זהה לפונקציה של האפליקציה (firebase/functions, codebase default).
// 2. רשימת האוספים (scripts/lib/site-collections.js): כל אוסף בכללים ובשרת נמצא בה. נכשלת אם נוסף אוסף בלי לעדכן אותה.
// 3. העזר siteDb: תחילית, מסד, וחסימת עסק אחר.
// 4. באמולטור: עסק אחר נחסם (כללים ושרת), הנתיבים הישנים בשורש סגורים, השרת כותב רק תחת b/{bizId}/.
// 5. members: כללים, requireStaff, הסנכרון מהאפליקציה (users/admins/staff) והטריגר.

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const SDB = require('../functions/lib/siteDb');
const COLL = require('../scripts/lib/site-collections');

const FUNCS = path.join(H.ROOT, 'functions');
const APP_FUNCS = path.resolve(H.ROOT, '..', 'functions'); // codebase default של האפליקציה
const OTHER_BIZ = 'otherbiz';
const RENAMED_8 = ['siteScanDocument', 'siteRegisterPushToken', 'siteReportBackupStatus', 'siteGetBackupKey', 'siteSaveProduct', 'siteImportProducts', 'siteCreateOrder', 'siteCancelOrder'];

// רשימת ה-exports של index.js, בתהליך נפרד, כשכל חבילה חיצונית מוחלפת ב"דמה" (כך לא צריך node_modules של האפליקציה)
function exportNames(indexFile) {
  const code = `
    const Module = require('module'); const builtin = new Set(Module.builtinModules);
    const stub = () => { const f = function () { return stub(); }; return new Proxy(f, { get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k === 'then') return undefined; if (k === Symbol.iterator) return function* () {}; if (k === 'prototype') return {}; return stub(); }, apply() { return stub(); }, construct() { return stub(); } }); };
    const orig = Module._load;
    Module._load = function (req) { if (!req.startsWith('.') && !req.startsWith('/') && !req.startsWith('node:') && !builtin.has(req.split('/')[0])) return stub(); return orig.apply(this, arguments); };
    process.stdout.write(JSON.stringify(Object.keys(require(process.argv[1])).sort()));`;
  const env = Object.assign({}, process.env);
  for (const k of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'FUNCTIONS_EMULATOR', 'FIREBASE_CONFIG']) delete env[k];
  env.GCLOUD_PROJECT = 'demo-exports';
  const r = spawnSync(process.execPath, ['-e', code, indexFile], { encoding: 'utf8', env, cwd: path.dirname(indexFile), timeout: 60000 });
  assert.equal(r.status, 0, 'טעינת ' + indexFile + ' נכשלה: ' + String(r.stderr).slice(0, 800));
  return JSON.parse(r.stdout);
}

// אוספים לפי הכללים: [אב או null, אוסף] – לפי מבנה ה-match המקונן, בתוך b/{bizId}
function rulesCollections() {
  const t = fs.readFileSync(path.join(H.ROOT, 'firestore.rules'), 'utf8').replace(/\/\/.*$/gm, '');
  const out = [];
  const stack = []; let depth = 0;
  for (const line of t.split('\n')) {
    const m = line.match(/^\s*match\s+\/(\S+)\s*\{/);
    if (m) {
      const segs = [...stack.flatMap((x) => x.segs), ...m[1].split('/').filter(Boolean)];
      stack.push({ depth, segs: m[1].split('/').filter(Boolean) });
      // databases/{database}/documents/b/{bizId}/<אוסף>/{id}/<תת-אוסף>/{id}
      if (segs[0] === 'databases' && segs[3] === 'b' && segs.length > 5) {
        const rel = segs.slice(5);
        const colls = rel.filter((_, i) => i % 2 === 0).filter((s) => !s.startsWith('{'));
        colls.forEach((c, i) => out.push([i === 0 ? null : colls[i - 1], c]));
      }
    }
    for (const ch of line.replace(/\{[\w=*]+\}/g, '')) {
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop(); }
    }
  }
  return out;
}

// אוספים שהשרת פונה אליהם (מחרוזות קבועות ב-doc()/collection()/collectionGroup(), כולל קבועים ו-`${ref.path}/<תת-אוסף>`)
function serverCollections() {
  const files = [path.join(FUNCS, 'index.js'), ...fs.readdirSync(path.join(FUNCS, 'lib')).filter((f) => f.endsWith('.js')).map((f) => path.join(FUNCS, 'lib', f))];
  const found = new Map(); // אוסף ← קבצים
  const add = (name, f) => { if (!found.has(name)) found.set(name, new Set()); found.get(name).add(path.basename(f)); };
  for (const f of files) {
    if (/[/\\](members|siteDb)\.js$/.test(f)) continue; // members.js קורא גם את מסד האפליקציה (users/admins/staff)
    const t = fs.readFileSync(f, 'utf8');
    const lit = /[a-z_][a-z0-9_]*/.source;
    for (const m of t.matchAll(new RegExp(`\\.collection\\(\\s*['"\`](${lit})`, 'g'))) add(m[1], f);
    for (const m of t.matchAll(new RegExp(`\\.collection\\(\\s*\`\\$\\{[^}]+\\}\\/(${lit})\``, 'g'))) add(m[1], f);
    for (const m of t.matchAll(new RegExp(`\\.doc\\(\\s*['"\`](${lit})\\/`, 'g'))) add(m[1], f);
    for (const m of t.matchAll(new RegExp(`\\.doc\\(\\s*\`\\$\\{[^}]+\\}\\/(${lit})\\/`, 'g'))) add(m[1], f);
    for (const m of t.matchAll(new RegExp(`subc\\([^,()]+,\\s*'(${lit})'\\)`, 'g'))) add(m[1], f);
    for (const m of t.matchAll(new RegExp(`collectionGroup\\(\\s*'(${lit})'`, 'g'))) add(m[1], f);
    // קבוע או משתנה: doc(X), doc(`${X}/…`), doc(X + …), collection(X) ← כל המחרוזות בהגדרה const X = …;
    const ids = new Set();
    for (const m of t.matchAll(/\.(?:doc|collection)\(\s*(?:`\$\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*)\s*[)+,])/g)) ids.add(m[1] || m[2]);
    for (const id of ids) {
      for (const d of t.matchAll(new RegExp(`(?:const|let)\\s+${id}\\s*=([^;\\n]*)`, 'g'))) {
        for (const s of d[1].matchAll(new RegExp(`'(${lit})(?:\\/[^']*)?'`, 'g'))) if (/^[a-z]+_[a-z_]+$|^[a-z]{3,}s$/.test(s[1])) add(s[1], f);
      }
    }
  }
  return found;
}

const rel = (p) => p.slice(H.PREFIX.length);
const FN_EMU = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (name) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${H.fn(name)}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data === undefined ? {} : data }) });
  let json = null; try { json = JSON.parse(await r.text()); } catch (e) { /* */ }
  const status = json && json.error ? json.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status);
  return { status, reason: json && json.error && json.error.details && json.error.details.reason, result: json && json.result };
}

describe('א3: שמות הפונקציות ו-codebase site', () => {
  it('firebase.json: codebase site, מסד site (לא דורס את חוקי האפליקציה)', () => {
    const cfg = JSON.parse(fs.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8'));
    assert.deepEqual(cfg.functions.map((f) => f.codebase), ['site']);
    assert.ok(Array.isArray(cfg.firestore) && cfg.firestore.length === 1);
    assert.equal(cfg.firestore[0].database, 'site');
    assert.equal(cfg.firestore[0].rules, 'firestore.rules');
    const appCfg = JSON.parse(fs.readFileSync(path.resolve(H.ROOT, '..', 'firebase.json'), 'utf8'));
    const appCodebases = [].concat(appCfg.functions || []).map((f) => f.codebase || 'default');
    assert.ok(!appCodebases.includes('site'), 'גם האפליקציה משתמשת ב-codebase site');
  });

  it('8 השמות שהשתנו קיימים, והשמות הישנים לא', () => {
    const site = exportNames(path.join(FUNCS, 'index.js'));
    for (const n of RENAMED_8) assert.ok(site.includes(n), 'חסר: ' + n);
    for (const old of Object.keys(H.RENAMED)) assert.ok(!site.includes(old), 'שם ישן עדיין קיים: ' + old);
    assert.deepEqual(Object.values(H.RENAMED).sort(), [...RENAMED_8].sort());
  });

  it('אין אף שם פונקציה זהה בין האתר (site) לאפליקציה (default)', () => {
    const site = exportNames(path.join(FUNCS, 'index.js'));
    const app = exportNames(path.join(APP_FUNCS, 'index.js'));
    assert.ok(app.length > 100, 'רשימת הפונקציות של האפליקציה קצרה מדי: ' + app.length);
    const clash = site.filter((n) => app.includes(n));
    console.log(`# פונקציות: אתר ${site.length}, אפליקציה ${app.length}, שמות זהים: ${clash.length}`);
    assert.deepEqual(clash, []);
  });
});

describe('א3: רשימת האוספים (scripts/lib/site-collections.js)', () => {
  it('כל אוסף בכללים נמצא ברשימה, באותו מבנה (אוסף ראשי / תת-אוסף של אותו אב)', () => {
    const missing = [];
    for (const [parent, c] of rulesCollections()) {
      if (c === 'settings' || ['public', 'private', 'manager'].includes(c)) continue; // settings/public וכו' – מזהי מסמכים
      if (parent === null ? !COLL.ROOT.includes(c) : !COLL.SUB.some(([p, s]) => p === parent && s === c)) missing.push((parent ? parent + '/' : '') + c);
    }
    assert.ok(COLL.ROOT.includes('settings'));
    assert.deepEqual(missing, [], 'אוסף בכללים שלא ברשימה');
  });

  it('כל אוסף שהשרת פונה אליו נמצא ברשימה', () => {
    const found = serverCollections();
    assert.ok(found.size > 30, 'הסריקה מצאה מעט מדי אוספים: ' + found.size);
    const missing = [...found.keys()].filter((c) => !COLL.ALL_IDS.includes(c)).map((c) => `${c} (${[...found.get(c)].join(', ')})`);
    assert.deepEqual(missing, [], 'אוסף בשרת שלא ברשימה');
  });

  it('הבדיקה באמת נכשלת על אוסף חסר (בדיקת הבדיקה)', () => {
    assert.ok(serverCollections().has('scan_usage'), 'קבוע (USAGE) לא זוהה');
    assert.ok(serverCollections().has('order_events'), 'תת-אוסף דרך `${ref.path}/…` לא זוהה');
    const without = COLL.ALL_IDS.filter((c) => c !== 'orders');
    assert.ok([...serverCollections().keys()].some((c) => !without.includes(c)));
  });

  it('אין כפילויות, ואין אוסף בשם b (שמור לעסקים)', () => {
    assert.equal(new Set(COLL.ROOT).size, COLL.ROOT.length);
    assert.ok(!COLL.ALL_IDS.includes('b'));
  });
});

describe('א3: העזר siteDb וקבצי הכללים', () => {
  const withEnv = (vars, fn) => {
    const old = {}; for (const k of Object.keys(vars)) { old[k] = process.env[k]; if (vars[k] == null) delete process.env[k]; else process.env[k] = vars[k]; }
    try { return fn(); } finally { for (const k of Object.keys(old)) { if (old[k] == null) delete process.env[k]; else process.env[k] = old[k]; } }
  };
  it('תחילית b/{bizId}/: מוסיפה, לא מכפילה, וחוסמת עסק אחר', () => {
    const P = 'b/largpeami/';
    assert.equal(SDB.scopePath('orders/o1', P), 'b/largpeami/orders/o1');
    assert.equal(SDB.scopePath('/orders/o1', P), 'b/largpeami/orders/o1');
    assert.equal(SDB.scopePath('b/largpeami/orders/o1/order_events', P), 'b/largpeami/orders/o1/order_events');
    assert.throws(() => SDB.scopePath('b/otherbiz/orders/o1', P), /מחוץ לעסק/);
    assert.throws(() => SDB.scopePath('b', P), /מחוץ לעסק/);
    assert.equal(SDB.relPath('b/largpeami/inspirations/i1'), 'inspirations/i1');
  });
  it('העסק מהגדרת השרת בלבד; ברירת מחדל largpeami; ערך לא תקין נדחה', () => {
    assert.equal(withEnv({ SITE_BIZ_ID: null }, () => SDB.siteBizId()), 'largpeami');
    assert.equal(withEnv({ SITE_BIZ_ID: 'other-biz' }, () => SDB.bizPrefix()), 'b/other-biz/');
    assert.throws(() => withEnv({ SITE_BIZ_ID: 'Bad/Biz' }, () => SDB.siteBizId()));
    const env = fs.readFileSync(path.join(FUNCS, '.env'), 'utf8');
    assert.match(env, /^SITE_BIZ_ID=largpeami$/m);
    assert.match(env, /^SITE_DB_ID=site$/m);
  });
  it('המסד: site בענן; (default) רק באמולטור', () => {
    assert.equal(withEnv({ FIRESTORE_EMULATOR_HOST: null, SITE_DB_ID: null }, () => SDB.siteDbId()), 'site');
    assert.equal(withEnv({ FIRESTORE_EMULATOR_HOST: null, SITE_DB_ID: 'site' }, () => SDB.siteDbId()), 'site');
    assert.throws(() => withEnv({ FIRESTORE_EMULATOR_HOST: null, SITE_DB_ID: '(default)' }, () => SDB.siteDbId()), /רק באמולטור/);
    assert.throws(() => withEnv({ FIRESTORE_EMULATOR_HOST: null, SITE_DB_ID: 'Bad DB' }, () => SDB.siteDbId()));
    assert.equal(withEnv({ FIRESTORE_EMULATOR_HOST: '127.0.0.1:1', SITE_DB_ID: null }, () => SDB.siteDbId()), '(default)');
  });
  it('אף קובץ בשרת לא פונה ל-Firestore בלי העזר (חוץ מ-siteDb.js ו-members.js)', () => {
    const bad = [];
    const files = [path.join(FUNCS, 'index.js'), ...fs.readdirSync(path.join(FUNCS, 'lib')).filter((f) => f.endsWith('.js')).map((f) => path.join(FUNCS, 'lib', f))];
    for (const f of files) {
      const b = path.basename(f);
      if (b === 'siteDb.js' || b === 'members.js') continue;
      const t = fs.readFileSync(f, 'utf8');
      if (/getFirestore[^;]*require\(\s*['"]firebase-admin\/firestore['"]\s*\)|require\(\s*['"]firebase-admin\/firestore['"]\s*\)\.getFirestore/.test(t)) bad.push(b);
      if (/collectionGroup\(/.test(t) && !/inBiz\(/.test(t)) bad.push(b + ' (collectionGroup בלי inBiz)');
      // ref.firestore הוא המסד בלי התחילית – מותר רק עם נתיב מלא (`${ref.path}/…`); אחרת dbOf(ref)
      for (const m of t.matchAll(/\.firestore\b(?!\.(?:collection|doc)\(`\$\{)/g)) { const line = t.slice(t.lastIndexOf('\n', m.index) + 1, t.indexOf('\n', m.index)); if (!/require\(|^\s*\/\//.test(line)) bad.push(b + ': ' + line.trim().slice(0, 80)); }
    }
    assert.deepEqual(bad, []);
  });
  it('storage.rules: מפנה למסד site ולאותו עסק כמו השרת', () => {
    // א8: קובץ מאוחד עם חוקי האפליקציה (bucket אחד). העותק כאן זהה ל-firebase/storage.rules; הבדיקה על החלק של האתר בלבד
    const full = fs.readFileSync(path.join(H.ROOT, 'storage.rules'), 'utf8');
    assert.equal(full, fs.readFileSync(path.join(H.ROOT, '..', 'storage.rules'), 'utf8'), 'firebase/site/storage.rules שונה מ-firebase/storage.rules');
    const t = full.slice(full.indexOf('// ===== SITE-STORAGE-BEGIN ====='), full.indexOf('// ===== SITE-STORAGE-END ====='));
    assert.ok(t.length > 1000, 'לא נמצא החלק של האתר');
    assert.ok(!t.includes('/databases/(default)/'), 'נשארה הפניה למסד האפליקציה');
    const biz = t.match(/function siteBiz\(\)\s*\{\s*return '([a-z0-9-]+)';\s*\}/);
    assert.ok(biz, 'חסרה siteBiz()');
    assert.equal(biz[1], SDB.DEFAULT_BIZ);
    assert.ok(!/\/databases\/(?!site\/)/.test(t.replace(/\/\/.*$/gm, '')), 'הפניה למסד אחר');
  });
  it('גודל קובצי הכללים רחוק מהתקרה (256KB)', () => {
    const fsz = fs.statSync(path.join(H.ROOT, 'firestore.rules')).size;
    const ssz = fs.statSync(path.join(H.ROOT, 'storage.rules')).size;
    console.log(`# firestore.rules: ${fsz} בתים; storage.rules: ${ssz} בתים (תקרה 262144; הגודל המעובד בענן לא נמדד כאן)`);
    assert.ok(fsz < 128 * 1024 && ssz < 128 * 1024);
  });
});

describe('א3: עסק אחר והנתיבים הישנים (כללים, באמולטור)', () => {
  let env;
  const raw = (ctx) => ctx.firestore().rawDb;
  before(async () => {
    env = await H.getEnv();
    await H.seed(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = raw(c);
      const b = db.batch();
      const o = `b/${OTHER_BIZ}/`;
      b.set(db.doc(o + 'admins/u_boss2'), { email: 'x' });
      b.set(db.doc(o + 'staff/u_emp2b'), { role: 'employee', active: true });
      b.set(db.doc(o + 'members/u_mem2'), { role: 'admin', at: 1 });
      b.set(db.doc(o + 'cfg/main'), { data: '{}' });
      b.set(db.doc(o + 'bk/meta'), { data: '{}' });
      b.set(db.doc(o + 'orders/o_x'), { status: 'received', customerUid: 'c_o' });
      b.set(db.doc(o + 'customers/c_o'), { type: 'customer_private', active: true });
      b.set(db.doc(o + 'product_costs/p1'), { cost: 1 });
      b.set(db.doc('b/' + H.BIZ + '/orders/o_l'), { status: 'received', customerUid: 'c_o' });
      b.set(db.doc('b/' + H.BIZ + '/product_costs/p1'), { cost: 1 });
      // נתיבים ישנים בשורש (כמו לפני א3). בלי admins/staff בשורש: באמולטור אלה מסמכי ההרשאות של האפליקציה (העסק הישן),
      // והטריגר היה הופך אותם לחברי צוות – בכוונה (lib/members.js)
      b.set(db.doc('cfg/main'), { data: '{}' });
      b.set(db.doc('orders/o_root'), { status: 'received' });
      b.set(db.doc('products/p_root'), { active: true });
      await b.commit();
    });
  });
  const as = (uid) => raw(uid ? env.authenticatedContext(uid, { email: uid + '@example.invalid' }) : env.unauthenticatedContext());
  const L = (p) => `b/${H.BIZ}/${p}`;
  const O = (p) => `b/${OTHER_BIZ}/${p}`;

  it('הכללים עובדים גם בעסק אחר (בדיקת קיום): מנהל העסק האחר קורא את שלו', async () => {
    await assertSucceeds(as('u_boss2').doc(O('cfg/main')).get());
    await assertSucceeds(as('u_mem2').doc(O('bk/meta')).get());
    await assertSucceeds(as('u_mgr').doc(L('cfg/main')).get());
  });
  it('מנהל ועובד של largpeami נחסמים בעסק האחר', async () => {
    for (const uid of ['u_mgr', 'u_emp']) {
      await assertFails(as(uid).doc(O('cfg/main')).get());
      await assertFails(as(uid).doc(O('bk/meta')).get());
      await assertFails(as(uid).collection(O('orders')).get());
      await assertFails(as(uid).doc(O('orders/o_x')).get());
      await assertFails(as(uid).doc(O('product_costs/p1')).get());
      await assertFails(as(uid).doc(O('shelf/x')).set({ data: '{}', at: '1' }));
      // מסמך התפקיד של עצמו: הכלל מתיר לקרוא (isSelf), אבל בעסק האחר הוא לא קיים – אין דליפה
      assert.equal((await assertSucceeds(as(uid).doc(O('admins/' + uid)).get())).exists, false);
    }
  });
  it('מנהל, חבר ועובד של העסק האחר נחסמים ב-largpeami', async () => {
    for (const uid of ['u_boss2', 'u_mem2', 'u_emp2b']) {
      await assertFails(as(uid).doc(L('cfg/main')).get());
      await assertFails(as(uid).doc(L('bk/meta')).get());
      await assertFails(as(uid).collection(L('orders')).get());
      await assertFails(as(uid).doc(L('orders/o_l')).get());
      await assertFails(as(uid).doc(L('product_costs/p1')).get());
      await assertFails(as(uid).doc(L('shelf/price')).set({ data: '{}', at: '2' }));
    }
  });
  it('לקוח של העסק האחר אינו לקוח ב-largpeami', async () => {
    await assertSucceeds(as('c_o').doc(O('customers/c_o')).get());
    // הכרטיס של עצמו: הכלל מתיר לקרוא (isSelf), אבל ב-largpeami הוא לא קיים – ולכן הוא לא לקוח שם
    assert.equal((await assertSucceeds(as('c_o').doc(L('customers/c_o')).get())).exists, false);
    await assertFails(as('c_o').collection(L('orders')).where('customerUid', '==', 'c_o').get());
    await assertFails(as('c_o').doc(L('orders/o_l')).get());
  });
  it('הנתיבים הישנים בשורש ומסמך העסק עצמו – סגורים לכולם', async () => {
    for (const uid of [null, 'u_mgr', 'u_emp', 'u_boss2']) {
      await assertFails(as(uid).doc('cfg/main').get());
      await assertFails(as(uid).doc('orders/o_root').get());
      await assertFails(as(uid).doc('products/p_root').get());
      await assertFails(as(uid).collection('products').get());
      await assertFails(as(uid).doc('b/' + H.BIZ).get());
      await assertFails(as(uid).doc('shelf/new').set({ data: '{}', at: '1' }));
    }
  });
});

describe('א3: השרת כותב רק בעסק שלו, ועסק אחר נחסם (באמולטור)', () => {
  let env;
  before(async () => {
    env = await H.getEnv();
    await H.seed(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore().rawDb;
      await db.doc(`b/${OTHER_BIZ}/admins/u_boss2`).set({ email: 'x' });
      await db.doc(`b/${OTHER_BIZ}/staff/u_boss2`).set({ role: 'manager', active: true, pushTokens: [] });
    });
  });
  const rawGet = async (p) => { let v; await env.withSecurityRulesDisabled(async (c) => { const s = await c.firestore().rawDb.doc(p).get(); v = s.exists ? s.data() : null; }); return v; };

  it('siteRegisterPushToken כותב ל-b/largpeami/staff/{uid} ולא לשורש', async () => {
    const token = 'tok_multibiz_' + 'a'.repeat(30);
    const r = await call('registerPushToken', 'u_emp', { token });
    assert.equal(r.status, 'OK');
    assert.ok((await rawGet(`b/${H.BIZ}/staff/u_emp`)).pushTokens.includes(token));
    assert.equal(await rawGet('staff/u_emp'), null);
  });
  it('מנהל של עסק אחר נחסם בשרת (bizId לא נלקח מהלקוח)', async () => {
    const r = await call('saveProduct', 'u_boss2', {});
    assert.equal(r.status, 'PERMISSION_DENIED');
    assert.equal(r.reason, 'not-staff');
    const r2 = await call('saveProduct', 'u_boss2', { bizId: OTHER_BIZ });
    assert.equal(r2.status, 'PERMISSION_DENIED');
    const r3 = await call('getBackupKey', 'u_boss2');
    assert.equal(r3.status, 'PERMISSION_DENIED');
  });
});

describe('א3: members – עותק הרשאות הצוות מהאפליקציה', () => {
  let env; let X;
  const L = (p) => `b/${H.BIZ}/${p}`;
  before(async () => {
    env = await H.getEnv();
    await H.seed(env);
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await db.doc('members/u_ms').set({ role: 'staff', at: 1 });
      await db.doc('members/u_ma').set({ role: 'admin', at: 1 });
      await db.doc('members/u_mx').set({ role: 'owner', at: 1 }); // תפקיד לא מוכר – לא נותן כלום
    });
    if (!process.env.GCLOUD_PROJECT) process.env.GCLOUD_PROJECT = H.PROJECT_ID;
    require('../functions/index.js');
    const A = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    if (!A.getApps().length) A.initializeApp();
    X = { M: require('../functions/lib/members'), adb: require(require.resolve('firebase-admin/firestore', { paths: [FUNCS] })).getFirestore(), sdb: H.siteDb() };
  });
  after(async () => {
    const { getApps, deleteApp } = require(require.resolve('firebase-admin/app', { paths: [FUNCS] }));
    await Promise.all(getApps().map((a) => deleteApp(a)));
  });
  const as = (uid) => env.authenticatedContext(uid, { email: uid + '@example.invalid' }).firestore();

  it('כללים: חבר staff = עובד, חבר admin = מנהל, תפקיד לא מוכר = כלום', async () => {
    await assertSucceeds(as('u_ms').doc('cfg/main').get());
    await assertFails(as('u_ms').doc('bk/meta').get());
    await assertSucceeds(as('u_ma').doc('bk/meta').get());
    await assertSucceeds(as('u_ma').doc('cfg/main').update({ data: '{"cats":[]}' }));
    await assertFails(as('u_mx').doc('cfg/main').get());
  });
  it('כללים על members: כל אחד קורא את שלו, מנהל קורא הכול, אף אחד לא כותב', async () => {
    await assertSucceeds(as('u_ms').doc('members/u_ms').get());
    await assertFails(as('u_ms').doc('members/u_ma').get());
    await assertFails(as('u_ms').collection('members').get());
    await assertSucceeds(as('u_mgr').collection('members').get());
    await assertSucceeds(as('u_ma').doc('members/u_ms').get());
    await assertFails(as('u_ms').doc('members/u_ms').set({ role: 'admin', at: 2 }));
    await assertFails(as('u_ma').doc('members/u_new').set({ role: 'admin', at: 2 }));
    await assertFails(as('u_mgr').doc('members/u_ms').delete());
    await assertFails(env.unauthenticatedContext().firestore().doc('members/u_ms').get());
  });
  it('שרת (requireStaff): חבר staff = עובד, חבר admin = מנהל', async () => {
    assert.equal((await call('getBackupKey', 'u_ms')).status, 'OK');
    const s = await call('saveProduct', 'u_ms', {});
    assert.equal(s.status, 'PERMISSION_DENIED'); assert.equal(s.reason, 'not-manager');
    const a = await call('saveProduct', 'u_ma', { unknownField: 1 });
    assert.equal(a.status, 'INVALID_ARGUMENT'); // עבר את בדיקת המנהל ונעצר בבדיקת הקלט
    const x = await call('getBackupKey', 'u_mx');
    assert.equal(x.status, 'PERMISSION_DENIED');
  });

  // הסנכרון הישיר רץ כאן בעסק נפרד (SITE_BIZ_ID=synctest בתהליך הבדיקה), כדי שהטריגרים באמולטור (שעובדים על largpeami)
  // לא יכתבו במקביל לאותם מסמכים
  const SYNC = 'synctest';
  const inSync = async (fn) => { const old = process.env.SITE_BIZ_ID; process.env.SITE_BIZ_ID = SYNC; try { return await fn(); } finally { if (old == null) delete process.env.SITE_BIZ_ID; else process.env.SITE_BIZ_ID = old; } };
  const memIn = async (biz, uid) => { const s = await X.adb.doc(`b/${biz}/members/${uid}`).get(); return s.exists ? s.get('role') : null; };

  // עסק שאינו largpeami קיים רק אם יש לו מסמך b/{bizId} במסד האפליקציה (כמו loadBiz). באמולטור זה אותו מסד.
  const bizDoc = (d) => (d ? X.adb.doc('b/' + SYNC).set(d) : X.adb.doc('b/' + SYNC).delete());

  it('סנכרון: users/{uid} באפליקציה ← members/{uid} באתר, לפי עסק, תפקיד ו-active', () => inSync(async () => {
    await bizDoc({ status: 'active', name: 'בדיקה' });
    const put = (uid, d) => X.adb.doc('users/' + uid).set(d);
    const mem = (uid) => memIn(SYNC, uid);
    await put('u_s1', { bizId: SYNC, role: 'worker', active: true });
    assert.equal(await X.M.syncMember('u_s1'), 'set'); assert.equal(await mem('u_s1'), 'staff');
    assert.equal(await X.M.syncMember('u_s1'), 'same', 'הרצה שנייה לא כותבת');
    await put('u_s1', { bizId: SYNC, role: 'admin', active: true });
    assert.equal(await X.M.syncMember('u_s1'), 'set'); assert.equal(await mem('u_s1'), 'admin');
    await put('u_s1', { bizId: SYNC, role: 'admin', active: false });
    assert.equal(await X.M.syncMember('u_s1'), 'delete'); assert.equal(await mem('u_s1'), null);
    await put('u_s3', { bizId: OTHER_BIZ, role: 'admin', active: true });
    assert.equal(await X.M.syncMember('u_s3'), 'same'); assert.equal(await mem('u_s3'), null);
    await put('u_s4', { bizId: SYNC, role: 'superuser', active: true });
    assert.equal(await X.M.syncMember('u_s4'), 'same'); assert.equal(await mem('u_s4'), null);
    // עסק שאינו largpeami: admins/staff בשורש (העסק הישן) לא נותנים כלום
    await X.adb.doc('admins/u_s5').set({ email: 'x' });
    assert.equal(await X.M.syncMember('u_s5'), 'same'); assert.equal(await mem('u_s5'), null);
    // מסד האפליקציה לא השתנה, ולא נכתב בו members
    assert.deepEqual((await X.adb.doc('users/u_s3').get()).data(), { bizId: OTHER_BIZ, role: 'admin', active: true });
    assert.ok(!(await X.adb.doc('members/u_s1').get()).exists, 'נכתב לשורש המסד');
    // מזהה לא תקין – לא נוגעים בכלום
    assert.equal(await X.M.syncMember('a/b'), 'same');
  }));
  it('השעיית עסק (b/{bizId}.status במסד האפליקציה, כמו loadBiz) מוחקת את כל העותקים, והחזרה מחזירה', () => inSync(async () => {
    const mem = (uid) => memIn(SYNC, uid);
    await bizDoc({ status: 'active' });
    await X.adb.doc('users/u_z1').set({ bizId: SYNC, role: 'admin', active: true });
    await X.adb.doc('users/u_z2').set({ bizId: SYNC, role: 'worker', active: true });
    assert.equal(await X.M.syncMember('u_z1'), 'set'); assert.equal(await X.M.syncMember('u_z2'), 'set');
    await bizDoc({ status: 'suspended' });
    const r = await X.M.onBizWrite(SYNC); // מה שהטריגר siteMembersFromBiz מריץ
    assert.ok(r && r.delete >= 2, JSON.stringify(r));
    assert.equal(await mem('u_z1'), null); assert.equal(await mem('u_z2'), null);
    assert.equal(await X.M.syncMember('u_z1'), 'same', 'עסק מושעה – אין העתקה מחדש');
    await bizDoc({ name: 'בלי status' }); // חסר = לא פעיל
    assert.equal(await X.M.appRoleFor('u_z1'), null);
    await bizDoc(null); // עסק שאינו largpeami בלי מסמך = לא קיים
    assert.equal(await X.M.appRoleFor('u_z1'), null);
    await bizDoc({ status: 'active' });
    await X.M.onBizWrite(SYNC);
    assert.equal(await mem('u_z1'), 'admin'); assert.equal(await mem('u_z2'), 'staff');
    assert.equal(await X.M.onBizWrite(OTHER_BIZ), null, 'שינוי בעסק אחר לא מסנכרן');
    // מסד האפליקציה לא השתנה מהסנכרון
    assert.deepEqual((await X.adb.doc('users/u_z1').get()).data(), { bizId: SYNC, role: 'admin', active: true });
  }));
  it('העסק הישן largpeami: בלי מסמך b/largpeami = פעיל; מסמך עם status מושעה = לא פעיל', async () => {
    const adb = { doc: (p) => (p === 'b/' + H.BIZ ? { get: async () => ({ exists: true, get: (k) => (k === 'status' ? 'suspended' : undefined) }) } : X.adb.doc(p)) };
    assert.equal(await X.M.bizActive(H.BIZ, X.adb), true);
    assert.equal(await X.M.bizActive(H.BIZ, adb), false);
    assert.equal(await X.M.bizActive('BAD/ID', X.adb), false);
  });
  it('מרוץ: מינוי והסרה מהירים – הטריגר של המינוי מסיים אחרון, וההרשאה לא נשארת', () => inSync(async () => {
    await bizDoc({ status: 'active' });
    const uid = 'u_race';
    await X.adb.doc('users/' + uid).set({ bizId: SYNC, role: 'worker', active: true });
    // הטריגר הראשון קורא 'staff'; לפני שהוא כותב, ההסרה קורית והטריגר השני רץ עד הסוף (לא מוצא מה למחוק)
    let first = true;
    const slowAdb = { doc: (p) => { const ref = X.adb.doc(p); return { get: async () => {
      const snap = await ref.get();
      if (first && p === 'users/' + uid) {
        first = false;
        await X.adb.doc('users/' + uid).delete();
        assert.equal(await X.M.syncMember(uid), 'same');
      }
      return snap;
    } }; } };
    const r = await X.M.syncMember(uid, { adb: slowAdb });
    assert.equal(first, false, 'התרחיש לא הופעל');
    assert.equal(r, 'delete', 'אחרי הכתיבה המקור נקרא שוב והעותק נמחק');
    assert.equal(await memIn(SYNC, uid), null, 'הרשאה שבוטלה נשארה באתר');
  }));
  it('סנכרון מלא: מוסיף, מעדכן ומוחק עותקים ישנים; הרצה שנייה לא כותבת', () => inSync(async () => {
    await bizDoc({ status: 'active' });
    await X.adb.doc('users/u_s6').set({ bizId: SYNC, role: 'worker', active: true });
    await X.adb.doc(`b/${SYNC}/members/u_gone`).set({ role: 'admin', at: 1 });
    const r = await X.M.syncAllMembers();
    assert.ok(r.checked >= 2 && r.set >= 1 && r.delete >= 1, JSON.stringify(r));
    assert.equal(await memIn(SYNC, 'u_s6'), 'staff');
    assert.equal(await memIn(SYNC, 'u_gone'), null, 'עותק של מי שכבר לא באפליקציה נשאר');
    const again = await X.M.syncAllMembers();
    assert.equal(again.set + again.delete, 0, 'הרצה שנייה כתבה: ' + JSON.stringify(again));
  }));
  it('סנכרון: העסק הישן largpeami (בלי users) – admins/staff בשורש מסד האפליקציה', async () => {
    await X.adb.doc('admins/u_l1').set({ email: 'x' });
    await X.adb.doc('staff/u_l2').set({ active: true });
    await X.adb.doc('staff/u_l3').set({ active: false });
    await X.M.syncMember('u_l1'); await X.M.syncMember('u_l2'); await X.M.syncMember('u_l3');
    assert.equal(await memIn(H.BIZ, 'u_l1'), 'admin'); assert.equal(await memIn(H.BIZ, 'u_l2'), 'staff'); assert.equal(await memIn(H.BIZ, 'u_l3'), null);
    assert.equal(await X.M.appRoleFor('u_l1'), 'admin');
  });
  it('טריגר: שינוי ב-users/{uid} באפליקציה מגיע ל-members תוך כמה שניות', async () => {
    const uid = 'u_trig_' + Date.now();
    await X.adb.doc('users/' + uid).set({ bizId: H.BIZ, role: 'worker', active: true });
    let role = null;
    for (let i = 0; i < 60 && role !== 'staff'; i++) { await new Promise((r) => setTimeout(r, 250)); const s = await X.sdb.doc('members/' + uid).get(); role = s.exists ? s.get('role') : null; }
    assert.equal(role, 'staff');
    await X.adb.doc('users/' + uid).update({ active: false });
    let gone = false;
    for (let i = 0; i < 60 && !gone; i++) { await new Promise((r) => setTimeout(r, 250)); gone = !(await X.sdb.doc('members/' + uid).get()).exists; }
    assert.ok(gone, 'members לא נמחק אחרי השבתה באפליקציה');
  });
});

module.exports = { rel };
