#!/usr/bin/env node
'use strict';
// א4 (8.12.2026): העתקת נתוני האתר בפרויקט הבדיקה – מהמבנה הישן אל מסד site, תחת b/largpeami/.
//   מקור: מסד (default), האוספים בשורש לפי scripts/lib/site-collections.js (COPY = אוספי האתר בלבד), כולל כל תתי-האוספים שלהם.
//   אוספי האפליקציה (APP, APP_ONLY) לא מועתקים לעולם; ב-plan מוצגת רק ספירה שלהם (מסמכים ברמה העליונה, קריאה בלבד).
//   יעד:  מסד site, b/largpeami/<אוסף>/... – אותם מזהי מסמכים ואותם ערכים בדיוק.
//
// מצבים:
//   plan    ספירה וחתימות של המקור והיעד, ומה ההעתקה הייתה עושה. אפס כתיבות.
//   copy    העתקה בלי מחיקה. מסמך שכבר קיים ביעד וזהה – מדלגים. מסמך חסר – נוצר (רק אם עדיין לא קיים).
//           מסמך שקיים ביעד ושונה – לא נדרס ("שונה"), אלא אם --update-changed (ואז רק אם לא השתנה מאז שנקרא).
//           בענן: חייב --backup-uri של גיבוי export של מסד (default) שהסתיים (נבדק כאן שקובץ ה-metadata קיים).
//   verify  השוואת ספירה וחתימה לכל אוסף, מקור מול יעד. קוד יציאה 1 אם יש הבדל.
//
// הגנות (בקוד, לא רק בתהליך GitHub):
//   1. --confirm חייב להיות בדיוק largpeami-test-f4691. הפרויקט largpeami חסום תמיד.
//   2. בענן: מותר רק הפרויקט largpeami-test-f4691, ומפתח הגישה (GOOGLE_APPLICATION_CREDENTIALS) חייב להיות שלו.
//      באמולטור (FIRESTORE_EMULATOR_HOST): מותר רק פרויקט demo-*.
//   3. מסד (default) נפתח לקריאה בלבד. כתיבה רק למסד site, רק לנתיב b/largpeami/<אוסף>/<מסמך>..., ורק עם תנאי מוקדם.
//   4. אין מחיקה בכלל (רק GET ו-POST; אין DELETE ואין כתיבת delete).
//   5. מסד site לא קיים ← דיווח ועצירה (יצירת המסד היא פעולת ענן נפרדת).
//
// למה REST ולא firebase-admin: firebase-admin הופך מספר שלם שנשמר כ-double ל-integer, כלומר משנה את הטיפוס.
// כאן הערכים עוברים בדיוק כפי ש-Firestore מחזיר אותם (כמו בכלי ההעברה של האפליקציה, firebase/migrate/fsrest.js).
// הדוח (--report) מכיל ספירות, חתימות ונתיבים בלבד – לא נתונים.

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { hashFields, MISSING, pmap, encPath } = require('../../migrate/fsrest');
const G = require('./lib/project-guard');
const COLL = require('./lib/site-collections');

const TEST_PROJECT = G.TEST_PROJECT; // largpeami-test-f4691
const SRC_DB = '(default)';
const DST_DB = 'site';
const BIZ = 'largpeami';
const DST_PREFIX = 'b/' + BIZ;
const MODES = ['plan', 'copy', 'verify'];
// אוספים שלעולם לא מועתקים, גם אם נוספו לרשימה בטעות (נתוני האפליקציה במסד (default))
const NEVER = Object.freeze([...new Set([...COLL.APP_ONLY, ...COLL.APP])]);

class StopError extends Error {}
const stop = (msg) => { throw new StopError(msg); };

// ---- שומר: נבדק לפני כל פנייה לרשת ----
function checkTarget({ project, confirm, emulatorHost, env = process.env } = {}) {
  const p = typeof project === 'string' ? project.trim() : '';
  const c = typeof confirm === 'string' ? confirm.trim() : '';
  if (G.isRealProject(p) || G.isRealProject(c)) stop('עצירה: הפרויקט largpeami (ייצור) חסום תמיד בכלי הזה.');
  if (!p) stop('עצירה: חסר --project.');
  if (c !== TEST_PROJECT) stop(`עצירה: --confirm חייב להיות בדיוק ${TEST_PROJECT}.`);
  if (emulatorHost) {
    if (!/^demo-[a-z0-9-]+$/.test(p)) stop('עצירה: באמולטור מותר רק פרויקט demo-*.');
    return { project: p, emulator: true };
  }
  if (p !== TEST_PROJECT) stop(`עצירה: מותר רק פרויקט הבדיקה ${TEST_PROJECT} (התקבל "${p}").`);
  G.checkProjectId(p);
  if (!env.GOOGLE_APPLICATION_CREDENTIALS) stop('עצירה: חסר GOOGLE_APPLICATION_CREDENTIALS (מפתח חשבון השירות של פרויקט הבדיקה).');
  try { G.checkEnvironment(p, env); } catch (e) { stop(e.message); }
  return { project: p, emulator: false };
}

function checkCollections(list = COLL.COPY) {
  const bad = list.filter((c) => NEVER.includes(c) || !/^[A-Za-z0-9_-]{1,100}$/.test(c));
  if (bad.length) stop('עצירה: אוספים אסורים ברשימה: ' + bad.join(', '));
  return list;
}

// ---- גיבוי: export של (default) שהסתיים = קיים קובץ <שם>.overall_export_metadata לא ריק בתיקייה ----
function parseGsUri(uri) {
  const m = /^gs:\/\/([a-z0-9][a-z0-9._-]{1,220}[a-z0-9])\/(.+?)\/?$/.exec(String(uri || '').trim());
  if (!m) stop('עצירה: --backup-uri חייב להיות gs://<bucket>/<תיקייה>.');
  return { bucket: m[1], prefix: m[2] };
}
function bucketOfProject(bucket, project) {
  return bucket === project + '.firebasestorage.app' || bucket === project + '.appspot.com';
}
// files: [{name, size}] – רשימת הקבצים בתיקיית הגיבוי
function backupLooksComplete(files, prefix) {
  const leaf = prefix.split('/').pop();
  const meta = (files || []).find((f) => f.name === prefix + '/' + leaf + '.overall_export_metadata');
  return !!meta && Number(meta.size) > 0;
}
async function checkBackup(uri, project) {
  const { bucket, prefix } = parseGsUri(uri);
  if (!bucketOfProject(bucket, project)) stop(`עצירה: ה-bucket של הגיבוי (${bucket}) אינו של ${project}.`);
  const req = createRequire(path.join(__dirname, '..', 'functions', 'package.json'));
  const { initializeApp, getApps, applicationDefault } = req('firebase-admin/app');
  const { getStorage } = req('firebase-admin/storage');
  const app = getApps().find((a) => a.name === 'site-copy') || initializeApp({ projectId: project, credential: applicationDefault() }, 'site-copy');
  const [files] = await getStorage(app).bucket(bucket).getFiles({ prefix: prefix + '/' });
  const list = files.map((f) => ({ name: f.name, size: f.metadata.size }));
  if (!backupLooksComplete(list, prefix)) stop(`עצירה: הגיבוי ב-${uri} לא נמצא או לא הסתיים (אין קובץ overall_export_metadata). לא מעתיקים בלי גיבוי.`);
  return { uri, files: list.length };
}

// ---- לקוח REST קטן למסד אחד ----
class SiteFs {
  constructor({ project, db, writable = false, emulatorHost, token }) {
    if (writable && db !== DST_DB) throw new Error('כתיבה מותרת רק למסד ' + DST_DB + ' (התבקש ' + db + ')');
    this.db = db;
    this.writable = !!writable;
    this.prefix = `projects/${project}/databases/${db}/documents`;
    this.root = (emulatorHost ? `http://${emulatorHost}` : 'https://firestore.googleapis.com') + '/v1/';
    this.base = this.root + this.prefix;
    this.token = token;
    this.stats = { reads: 0, writes: 0 };
  }

  rel(name) { return name.startsWith(this.prefix + '/') ? name.slice(this.prefix.length + 1) : name; }

  async req(method, url, body, { allow404 = false } = {}) {
    if (method !== 'GET' && method !== 'POST') throw new Error('שיטה אסורה: ' + method);
    for (let attempt = 1; ; attempt++) {
      const r = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await this.token()) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const txt = await r.text();
      if (r.ok) return txt ? JSON.parse(txt) : {};
      if (allow404 && r.status === 404) return null;
      if ((r.status === 429 || r.status >= 500) && attempt < 5) { await new Promise((res) => setTimeout(res, 500 * attempt * attempt)); continue; }
      const e = new Error(`Firestore ${r.status} (${this.db}): ${txt.slice(0, 300)}`);
      e.status = r.status;
      throw e;
    }
  }

  // האם המסד קיים (בענן: מסד site אולי עוד לא נוצר)
  async exists() {
    const r = await this.req('POST', this.base + ':listCollectionIds', { pageSize: 1 }, { allow404: true });
    return r !== null;
  }

  async listCollectionIds(docPath) {
    const out = [];
    let pageToken;
    do {
      const r = await this.req('POST', this.base + (docPath ? '/' + encPath(docPath) : '') + ':listCollectionIds', { pageSize: 300, pageToken });
      this.stats.reads++;
      out.push(...(r.collectionIds || []));
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out.sort();
  }

  async listDocuments(collPath) {
    const out = [];
    let pageToken;
    do {
      const q = new URLSearchParams({ pageSize: '300', showMissing: 'true' });
      if (pageToken) q.set('pageToken', pageToken);
      const r = await this.req('GET', this.base + '/' + encPath(collPath) + '?' + q);
      this.stats.reads++;
      for (const d of r.documents || []) {
        const missing = !d.createTime;
        out.push({ path: this.rel(d.name), missing, fields: missing ? undefined : (d.fields || {}), updateTime: d.updateTime });
      }
      pageToken = r.nextPageToken;
    } while (pageToken);
    return out;
  }

  // ספירת מסמכים ברמה העליונה של אוסף (בלי תתי-אוספים ובלי שדות) – לאוספים שלא מועתקים
  async countTop(collPath) {
    let n = 0, pageToken;
    do {
      const q = new URLSearchParams({ pageSize: '300', 'mask.fieldPaths': '__name__' });
      if (pageToken) q.set('pageToken', pageToken);
      const r = await this.req('GET', this.base + '/' + encPath(collPath) + '?' + q);
      this.stats.reads++;
      n += (r.documents || []).length;
      pageToken = r.nextPageToken;
    } while (pageToken);
    return n;
  }

  assertWritable(p) {
    if (!this.writable || this.db !== DST_DB) throw new Error('כתיבה נחסמה: המסד ' + this.db + ' פתוח לקריאה בלבד');
    const s = String(p).split('/');
    if (s.length < 4 || s.length % 2 !== 0 || s.some((x) => !x) || s[0] !== 'b' || s[1] !== BIZ) throw new Error('כתיבה מחוץ ל-' + DST_PREFIX + '/ נחסמה: ' + p);
  }

  // writes: [{path, fields, kind:'create'|'update', updateTime?}] → [{path, ok, error?}]
  async writeDocs(writes) {
    const results = [];
    for (let i = 0; i < writes.length; i += 300) {
      const chunk = writes.slice(i, i + 300);
      const body = {
        writes: chunk.map((w) => {
          this.assertWritable(w.path);
          const update = { name: this.prefix + '/' + w.path, fields: w.fields };
          if (w.kind === 'create') return { update, currentDocument: { exists: false } };
          if (w.kind === 'update' && w.updateTime) return { update, currentDocument: { updateTime: w.updateTime } };
          throw new Error('סוג כתיבה לא מותר: ' + w.kind);
        }),
      };
      const r = await this.req('POST', this.base + ':batchWrite', body);
      const st = r.status || [];
      chunk.forEach((w, k) => {
        const s = st[k] || {};
        const ok = !s.code;
        if (ok) this.stats.writes++;
        results.push({ path: w.path, ok, error: ok ? undefined : `${s.code}: ${s.message || ''}` });
      });
    }
    return results;
  }
}

// ---- סריקה ----
function hasReference(fields) {
  const walk = (v) => {
    if (!v || typeof v !== 'object') return false;
    if ('referenceValue' in v) return true;
    if (v.mapValue) return Object.values(v.mapValue.fields || {}).some(walk);
    if (v.arrayValue) return (v.arrayValue.values || []).some(walk);
    return false;
  };
  return Object.values(fields || {}).some(walk);
}

// כל המסמכים באוספים (וכל תתי-האוספים שלהם) מתחת ל-parent. Map: נתיב יחסי ← {missing, fields, hash, updateTime}
async function scanTree(client, parent, collIds, subsSeen) {
  const out = new Map();
  const strip = (p) => (parent ? p.slice(parent.length + 1) : p);
  async function walk(collPath) {
    const docs = await client.listDocuments(collPath);
    await pmap(docs, 16, async (d) => {
      const rel = strip(d.path);
      out.set(rel, { missing: d.missing, fields: d.fields, hash: d.missing ? MISSING : hashFields(d.fields), updateTime: d.updateTime });
      for (const s of await client.listCollectionIds(d.path)) {
        if (subsSeen) subsSeen.add(rel.split('/')[0] + '/' + s);
        await walk(d.path + '/' + s);
      }
    });
  }
  for (const c of collIds) await walk((parent ? parent + '/' : '') + c);
  return out;
}

function sigOf(map, coll) {
  const lines = [];
  for (const [rel, d] of map) if (rel.split('/')[0] === coll) lines.push(rel + '\t' + d.hash);
  lines.sort();
  return { count: lines.length, sig: crypto.createHash('sha256').update(lines.join('\n')).digest('hex') };
}

function compare(src, dst, colls) {
  const per = {};
  for (const c of colls) {
    const s = sigOf(src, c);
    const t = dst ? sigOf(dst, c) : { count: 0, sig: sigOf(new Map(), c).sig };
    per[c] = { srcCount: s.count, srcSig: s.sig, dstCount: t.count, dstSig: t.sig, toCreate: 0, same: 0, changed: 0, extraInDst: 0, equal: s.count === t.count && s.sig === t.sig };
  }
  const creates = [], changed = [], refs = [];
  for (const [rel, d] of src) {
    const c = per[rel.split('/')[0]];
    if (d.missing) continue; // מסמך "ריק" (רק אב של תת-אוסף) – נוצר מעצמו ביעד
    if (hasReference(d.fields)) refs.push(rel);
    const t = dst && dst.get(rel);
    if (!t || t.missing) { c.toCreate++; creates.push(rel); } else if (t.hash === d.hash) c.same++; else { c.changed++; changed.push(rel); }
  }
  if (dst) for (const [rel, t] of dst) if (!t.missing && !(src.get(rel) && !src.get(rel).missing) && per[rel.split('/')[0]]) per[rel.split('/')[0]].extraInDst++;
  return { per, creates, changed, refs };
}

// ---- הרצה ----
async function run(opts) {
  const { mode, project, confirm, report, backupUri, updateChanged = false, log = console.log, env = process.env } = opts;
  if (!MODES.includes(mode)) stop('עצירה: מצב לא מוכר "' + mode + '". מותר: ' + MODES.join(', '));
  const emulatorHost = env.FIRESTORE_EMULATOR_HOST || '';
  const tgt = checkTarget({ project, confirm, emulatorHost, env });
  const colls = checkCollections(COLL.COPY.slice());
  if (report) {
    const abs = path.resolve(report);
    const repo = path.resolve(__dirname, '..', '..', '..');
    if (abs === repo || abs.startsWith(repo + path.sep)) stop('עצירה: הדוח לא נכתב בתוך המאגר (' + report + ').');
  }

  let token;
  if (tgt.emulator) token = async () => 'owner';
  else {
    const req = createRequire(path.join(__dirname, '..', 'functions', 'package.json'));
    const cred = req('firebase-admin/app').applicationDefault();
    let cached = null;
    token = async () => {
      if (!cached || cached.exp < Date.now() + 60000) {
        const t = await cred.getAccessToken();
        cached = { tok: t.access_token, exp: Date.now() + (t.expires_in || 3000) * 1000 };
      }
      return cached.tok;
    };
  }

  const src = new SiteFs({ project: tgt.project, db: SRC_DB, writable: false, emulatorHost, token });
  const dst = new SiteFs({ project: tgt.project, db: DST_DB, writable: mode === 'copy', emulatorHost, token });
  const out = { mode, project: tgt.project, emulator: tgt.emulator, srcDb: SRC_DB, dstDb: DST_DB, dstPrefix: DST_PREFIX + '/', at: new Date().toISOString() };

  log(`== העתקת נתוני האתר: ${mode} | פרויקט ${tgt.project}${tgt.emulator ? ' (אמולטור)' : ''} | ${SRC_DB} → ${DST_DB}:/${DST_PREFIX}/ ==`);
  const dstExists = await dst.exists();
  out.dstExists = dstExists;
  if (!dstExists) {
    log(`מסד "${DST_DB}" לא קיים בפרויקט ${tgt.project}. צריך ליצור אותו (פעולת ענן נפרדת, באישור) לפני העתקה.`);
    if (mode !== 'plan') { writeReport(report, { ...out, ok: false, error: 'dst-db-missing' }); stop('עצירה: מסד היעד site לא קיים.'); }
  }
  if (mode === 'copy' && !tgt.emulator) {
    if (!backupUri) stop('עצירה: copy בענן דורש --backup-uri (גיבוי export של מסד (default) שהסתיים).');
    out.backup = await checkBackup(backupUri, tgt.project);
    log(`גיבוי נמצא: ${out.backup.uri} (${out.backup.files} קבצים)`);
  }

  const rootIds = await src.listCollectionIds('');
  out.rootNotCopied = rootIds.filter((c) => !colls.includes(c));
  out.notCopiedCounts = {};
  if (mode === 'plan') for (const c of out.rootNotCopied) out.notCopiedCounts[c] = await src.countTop(c);
  const subs = new Set();
  const srcMap = await scanTree(src, '', colls, subs);
  const known = new Set(COLL.SUB.map(([a, b]) => a + '/' + b));
  out.unknownSubcollections = [...subs].filter((s) => !known.has(s)).sort();
  let dstMap = dstExists ? await scanTree(dst, DST_PREFIX, colls) : null;
  let cmp = compare(srcMap, dstMap, colls);

  if (mode === 'copy') {
    if (cmp.refs.length) stop(`עצירה: ${cmp.refs.length} מסמכים מכילים הפניה (reference) למסד (default), למשל ${cmp.refs.slice(0, 3).join(', ')}. צריך החלטה לפני העתקה.`);
    const writes = cmp.creates.map((rel) => ({ path: DST_PREFIX + '/' + rel, fields: srcMap.get(rel).fields, kind: 'create' }));
    if (updateChanged) for (const rel of cmp.changed) writes.push({ path: DST_PREFIX + '/' + rel, fields: srcMap.get(rel).fields, kind: 'update', updateTime: dstMap.get(rel).updateTime });
    const res = await dst.writeDocs(writes);
    const failed = res.filter((r) => !r.ok);
    out.copy = { created: res.filter((r, i) => r.ok && writes[i].kind === 'create').length, updated: res.filter((r, i) => r.ok && writes[i].kind === 'update').length, failed: failed.length, failedPaths: failed.slice(0, 50).map((f) => f.path + ' (' + f.error + ')'), changedNotWritten: updateChanged ? 0 : cmp.changed.length, changedPaths: updateChanged ? [] : cmp.changed.slice(0, 50) };
    log(`נכתבו: ${out.copy.created} חדשים, ${out.copy.updated} עודכנו, ${out.copy.failed} נכשלו. דולגו (זהים): ${Object.values(cmp.per).reduce((a, c) => a + c.same, 0)}. שונים שלא נכתבו: ${out.copy.changedNotWritten}.`);
    dstMap = await scanTree(dst, DST_PREFIX, colls);
    cmp = compare(srcMap, dstMap, colls);
  }

  out.collections = cmp.per;
  out.refs = cmp.refs.length;
  out.writes = dst.stats.writes;
  out.srcTotal = [...srcMap.values()].filter((d) => !d.missing).length;
  out.allEqual = Object.values(cmp.per).every((c) => c.equal);
  printTable(cmp.per, log);
  log(`סה"כ במקור: ${out.srcTotal} מסמכים. כתיבות בהרצה הזו: ${out.writes}. הפניות: ${out.refs}.`);
  if (out.rootNotCopied.length) {
    log('אוספים בשורש (default) שלא מועתקים (של האפליקציה או לא ברשימה):');
    for (const c of out.rootNotCopied) log(`  ${c}${COLL.APP.includes(c) || COLL.APP_ONLY.includes(c) ? ' [אפליקציה]' : ' [לא ברשימה]'}${mode === 'plan' ? ' – ' + out.notCopiedCounts[c] + ' מסמכים ברמה העליונה' : ''}`);
  }
  if (out.unknownSubcollections.length) log('תתי-אוספים שלא ברשימה (מועתקים עם האב): ' + out.unknownSubcollections.join(', '));
  out.ok = mode === 'plan' ? true : (mode === 'copy' ? out.copy.failed === 0 : out.allEqual);
  if (mode === 'verify') log(out.allEqual ? 'אימות: כל האוספים שווים (ספירה וחתימה).' : 'אימות: יש הבדלים – ראו את השורות המסומנות ✗.');
  writeReport(report, out);
  return out;
}

function printTable(per, log) {
  log('אוסף | מקור | יעד | ליצירה | זהים | שונים | רק ביעד | שווה');
  for (const [c, r] of Object.entries(per)) {
    if (!r.srcCount && !r.dstCount) continue;
    log(`${c} | ${r.srcCount} | ${r.dstCount} | ${r.toCreate} | ${r.same} | ${r.changed} | ${r.extraInDst} | ${r.equal ? '✓' : '✗'}`);
  }
}

function writeReport(file, obj) {
  if (!file) return;
  fs.writeFileSync(file, JSON.stringify(obj, null, 1));
}

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    if (x.startsWith('--')) {
      const k = x.slice(2);
      if (k === 'update-changed') a[k] = true; else a[k] = argv[++i];
    } else a._.push(x);
  }
  return a;
}

if (require.main === module) {
  const a = parseArgs(process.argv.slice(2));
  run({ mode: a._[0], project: a.project, confirm: a.confirm, report: a.report, backupUri: a['backup-uri'], updateChanged: !!a['update-changed'] })
    .then((r) => { process.exitCode = r.ok ? 0 : 1; })
    .catch((e) => { console.error(e instanceof StopError ? e.message : 'שגיאה: ' + (e && e.message)); process.exitCode = 2; });
}

module.exports = { run, checkTarget, checkCollections, parseGsUri, bucketOfProject, backupLooksComplete, hasReference, SiteFs, StopError, TEST_PROJECT, SRC_DB, DST_DB, DST_PREFIX, NEVER };
