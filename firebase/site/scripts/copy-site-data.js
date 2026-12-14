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
//   backup  (א8 סבב 3) גיבוי JSON לקריאה בלבד של כל אוספי ההעתקה במסד (default), כולל תתי-אוספים, עם הערכים בדיוק כפי ש-Firestore
//           מחזיר. נכתב לקובץ מקומי (--backup-local, לשמירה כ-artifact) ול-bucket הקיים של הפרויקט (--backup-out gs://.../site_copy_backups/...):
//           backup.json ואחריו manifest.json (גודל, sha256, ספירה וחתימה לכל אוסף). אין דריסה (ifGenerationMatch=0) ואין מחיקה.
//           אחרי הכתיבה הקבצים נקראים בחזרה מה-bucket ונבדקים. עם --expect-plan <r-plan.json> הספירה והחתימה חייבות להתאים ל-plan.
//           הסיבה: export של gcloud נכשל בפרויקט הבדיקה (ה-bucket ב-us-east1, ומסד (default) ב-nam5), ולא יוצרים bucket חדש.
//           copy מקבל את הגיבוי הזה ב---backup-json gs://... (במקום --backup-uri), בודק אותו, ועוצר אם המקור השתנה מאז הגיבוי.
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
const MODES = ['plan', 'copy', 'verify', 'backup'];
// אוספים שלעולם לא מועתקים, גם אם נוספו לרשימה בטעות (נתוני האפליקציה במסד (default))
const NEVER = Object.freeze([...new Set([...COLL.APP_ONLY, ...COLL.APP])]);

class StopError extends Error {}
// א8 סבב 4: המאגר ציבורי – ביומנים ובדוחות רק ספירות, שמות אוספים וקודי שגיאה, לעולם לא נתיבי מסמכים או טקסט שגיאה גולמי
function errCode(txt) {
  try { const s = JSON.parse(txt).error.status; return /^[A-Z_]{1,40}$/.test(s) ? s : ''; } catch { return ''; }
}
// מספר פריטים לכל אוסף (החלק הראשון בנתיב היחסי)
function countByColl(paths) {
  const o = {};
  for (const p of paths) { const c = String(p).split('/')[0]; o[c] = (o[c] || 0) + 1; }
  return o;
}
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

// ---- גיבוי JSON (א8 סבב 3): Storage דרך REST (JSON API), רק GET ו-POST, רק תחת site_copy_backups/, בלי דריסה ----
const JSON_BACKUP_DIR = 'site_copy_backups/';
const JSON_BACKUP_FILE = 'backup.json';
const JSON_BACKUP_MANIFEST = 'manifest.json';
const JSON_BACKUP_KIND = 'site-copy-json-backup';

class Gcs {
  constructor({ token, emulatorHost }) {
    this.root = emulatorHost ? `http://${emulatorHost}` : 'https://storage.googleapis.com';
    this.token = token;
  }
  objUrl(bucket, name) { return `${this.root}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}`; }
  async req(method, url, body, { allow404 = false, raw = false, type = 'application/json' } = {}) {
    if (method !== 'GET' && method !== 'POST') throw new Error('שיטה אסורה: ' + method);
    for (let attempt = 1; ; attempt++) {
      const r = await fetch(url, { method, headers: { 'Content-Type': type, Authorization: 'Bearer ' + (await this.token()) }, body });
      if (r.ok) return raw ? Buffer.from(await r.arrayBuffer()) : JSON.parse((await r.text()) || '{}');
      const txt = await r.text();
      if (allow404 && r.status === 404) return null;
      if ((r.status === 429 || r.status >= 500) && attempt < 5) { await new Promise((res) => setTimeout(res, 500 * attempt * attempt)); continue; }
      const e = new Error(`Storage ${r.status} ${errCode(txt)}`); // בלי גוף התשובה: עלול לכלול נתיב
      e.status = r.status;
      throw e;
    }
  }
  meta(bucket, name) { return this.req('GET', this.objUrl(bucket, name), undefined, { allow404: true }); }
  async download(bucket, name) {
    const b = await this.req('GET', this.objUrl(bucket, name) + '?alt=media', undefined, { allow404: true, raw: true });
    if (b === null) stop(`עצירה: הקובץ gs://${bucket}/${name} לא נמצא.`);
    return b;
  }
  // יצירה בלבד: קובץ שכבר קיים לא נדרס (בדיקה מוקדמת + ifGenerationMatch=0)
  async uploadNew(bucket, name, buf, type) {
    if (!name.startsWith(JSON_BACKUP_DIR)) throw new Error('כתיבה ל-Storage מחוץ ל-' + JSON_BACKUP_DIR + ' נחסמה: ' + name);
    if (await this.meta(bucket, name)) stop(`עצירה: gs://${bucket}/${name} כבר קיים – לא דורסים גיבוי.`);
    const q = new URLSearchParams({ uploadType: 'media', name, ifGenerationMatch: '0' });
    return this.req('POST', `${this.root}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?${q}`, buf, { type });
  }
}

function jsonBackupTarget(uri, project) {
  const { bucket, prefix } = parseGsUri(uri);
  if (!bucketOfProject(bucket, project)) stop(`עצירה: ה-bucket של הגיבוי (${bucket}) אינו של ${project}.`);
  if (!prefix.startsWith(JSON_BACKUP_DIR) || prefix.length <= JSON_BACKUP_DIR.length || prefix.split('/').some((x) => !x || x === '..' || x === '.')) {
    stop(`עצירה: גיבוי JSON נשמר רק תחת gs://${bucket}/${JSON_BACKUP_DIR}<תיקייה>.`);
  }
  return { bucket, prefix };
}
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// ספירה וחתימה לכל אוסף, מתוך רשימת המסמכים שבגיבוי (אותו חישוב כמו sigOf על הסריקה)
function perFromDocs(docs, colls) {
  const m = new Map(docs.map((d) => [d.path, { missing: !!d.missing, hash: d.missing ? MISSING : hashFields(d.fields || {}) }]));
  const per = {};
  for (const c of colls) per[c] = sigOf(m, c);
  return { per, total: docs.filter((d) => !d.missing).length };
}

// קורא את הגיבוי מה-bucket ובודק: manifest קיים ותואם, sha256 וגודל, הפרויקט והמסד, רשימת האוספים, וספירה+חתימה שמחושבות מחדש
async function verifyJsonBackup(gcs, uri, project, colls) {
  const { bucket, prefix } = jsonBackupTarget(uri, project);
  const man = JSON.parse((await gcs.download(bucket, prefix + '/' + JSON_BACKUP_MANIFEST)).toString('utf8'));
  const bad = (why) => stop(`עצירה: גיבוי ה-JSON ב-${uri} לא תקין (${why}). לא מעתיקים בלי גיבוי.`);
  if (man.kind !== JSON_BACKUP_KIND || man.version !== 1) bad('manifest לא מוכר');
  if (man.project !== project || man.srcDb !== SRC_DB) bad('פרויקט או מסד אחר');
  if (JSON.stringify(man.collections) !== JSON.stringify(colls)) bad('רשימת האוספים שונה מזו שמועתקת');
  const buf = await gcs.download(bucket, prefix + '/' + JSON_BACKUP_FILE);
  if (buf.length !== man.size || sha256(buf) !== man.sha256) bad('הגודל או ה-sha256 לא תואמים ל-manifest');
  const b = JSON.parse(buf.toString('utf8'));
  if (b.kind !== JSON_BACKUP_KIND || b.project !== project || b.srcDb !== SRC_DB || !Array.isArray(b.docs)) bad('תוכן הקובץ');
  const { per, total } = perFromDocs(b.docs, colls);
  if (total !== man.total) bad(`ספירה ${total} מול ${man.total} ב-manifest`);
  for (const c of colls) if (!(man.perCollection || {})[c] || per[c].count !== man.perCollection[c].count || per[c].sig !== man.perCollection[c].sig) bad('ספירה או חתימה של ' + c);
  return { uri, total, size: buf.length, sha256: man.sha256, perCollection: per };
}

// הספירה והחתימה של הגיבוי (או של הסריקה) מול דוח plan / מול הגיבוי. מחזיר רשימת אוספים שלא תואמים
function perMismatch(per, ref, colls, key = (r) => r) {
  return colls.filter((c) => { const r = ref[c] && key(ref[c]); return !r || r.count !== per[c].count || r.sig !== per[c].sig; });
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
      const e = new Error(`Firestore ${r.status} ${errCode(txt)} (${this.db})`); // בלי גוף התשובה: עלול לכלול נתיב מסמך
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
    if (s.length < 4 || s.length % 2 !== 0 || s.some((x) => !x) || s[0] !== 'b' || s[1] !== BIZ) throw new Error('כתיבה מחוץ ל-' + DST_PREFIX + '/<אוסף>/<מסמך> נחסמה (הנתיב לא מודפס)');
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
        results.push({ path: w.path, ok, code: ok ? undefined : String(s.code) }); // בלי הודעת השגיאה של Firestore (כוללת נתיב)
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
  const { mode, project, confirm, report, backupUri, backupJson, backupOut, backupLocal, expectPlan, updateChanged = false, log = console.log, env = process.env } = opts;
  if (!MODES.includes(mode)) stop('עצירה: מצב לא מוכר "' + mode + '". מותר: ' + MODES.join(', '));
  const emulatorHost = env.FIRESTORE_EMULATOR_HOST || '';
  const tgt = checkTarget({ project, confirm, emulatorHost, env });
  const colls = checkCollections(COLL.COPY.slice());
  const repo = path.resolve(__dirname, '..', '..', '..');
  for (const f of [report, backupLocal]) {
    if (!f) continue;
    const abs = path.resolve(f);
    if (abs === repo || abs.startsWith(repo + path.sep)) stop('עצירה: הדוח והגיבוי לא נכתבים בתוך המאגר (' + f + ').');
  }
  if (mode === 'backup' && (!backupOut || !backupLocal)) stop('עצירה: backup דורש --backup-out gs://... ו---backup-local <קובץ>.');
  // א8 סבב 4: copy בענן בלי גיבוי נעצר כאן – לפני כל פנייה לרשת ולפני כל כתיבה
  if (mode === 'copy' && !tgt.emulator && !backupJson && !backupUri) stop('עצירה: copy בענן דורש גיבוי: --backup-json (גיבוי JSON שנבדק) או --backup-uri (export של מסד (default) שהסתיים).');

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
  const storageHost = tgt.emulator ? env.FIREBASE_STORAGE_EMULATOR_HOST || '' : '';
  const useGcs = mode === 'backup' || (mode === 'copy' && backupJson);
  if (useGcs && tgt.emulator && !storageHost) stop('עצירה: באמולטור גיבוי JSON דורש FIREBASE_STORAGE_EMULATOR_HOST.');
  const gcs = useGcs ? new Gcs({ token, emulatorHost: storageHost }) : null;
  if (mode === 'backup') return runBackup({ tgt, src, gcs, colls, backupOut, backupLocal, expectPlan, report, log });
  const dst = new SiteFs({ project: tgt.project, db: DST_DB, writable: mode === 'copy', emulatorHost, token });
  const out = { mode, project: tgt.project, emulator: tgt.emulator, srcDb: SRC_DB, dstDb: DST_DB, dstPrefix: DST_PREFIX + '/', at: new Date().toISOString() };

  log(`== העתקת נתוני האתר: ${mode} | פרויקט ${tgt.project}${tgt.emulator ? ' (אמולטור)' : ''} | ${SRC_DB} → ${DST_DB}:/${DST_PREFIX}/ ==`);
  const dstExists = await dst.exists();
  out.dstExists = dstExists;
  if (!dstExists) {
    log(`מסד "${DST_DB}" לא קיים בפרויקט ${tgt.project}. צריך ליצור אותו (פעולת ענן נפרדת, באישור) לפני העתקה.`);
    if (mode !== 'plan') { writeReport(report, { ...out, ok: false, error: 'dst-db-missing' }); stop('עצירה: מסד היעד site לא קיים.'); }
  }
  if (mode === 'copy' && backupJson) {
    out.backupJson = await verifyJsonBackup(gcs, backupJson, tgt.project, colls);
    log(`גיבוי JSON נבדק: ${out.backupJson.uri} (${out.backupJson.total} מסמכים, sha256 ${out.backupJson.sha256.slice(0, 12)}…)`);
  } else if (mode === 'copy' && !tgt.emulator) {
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

  if (mode === 'copy' && out.backupJson) {
    const per = {};
    for (const c of colls) per[c] = sigOf(srcMap, c);
    const diff = perMismatch(per, out.backupJson.perCollection, colls);
    if (diff.length) stop('עצירה: המקור השתנה מאז הגיבוי (' + diff.join(', ') + '). צריך גיבוי חדש לפני העתקה.');
  }
  if (mode === 'copy') {
    if (cmp.refs.length) stop(`עצירה: ${cmp.refs.length} מסמכים מכילים הפניה (reference) למסד (default), לפי אוסף: ${JSON.stringify(countByColl(cmp.refs))}. צריך החלטה לפני העתקה.`);
    const writes = cmp.creates.map((rel) => ({ path: DST_PREFIX + '/' + rel, fields: srcMap.get(rel).fields, kind: 'create' }));
    if (updateChanged) for (const rel of cmp.changed) writes.push({ path: DST_PREFIX + '/' + rel, fields: srcMap.get(rel).fields, kind: 'update', updateTime: dstMap.get(rel).updateTime });
    const res = await dst.writeDocs(writes);
    const failed = res.filter((r) => !r.ok);
    const failedCodes = {};
    for (const f of failed) failedCodes[f.code] = (failedCodes[f.code] || 0) + 1;
    out.copy = { created: res.filter((r, i) => r.ok && writes[i].kind === 'create').length, updated: res.filter((r, i) => r.ok && writes[i].kind === 'update').length, failed: failed.length, failedByCollection: countByColl(failed.map((f) => f.path.slice(DST_PREFIX.length + 1))), failedCodes, changedNotWritten: updateChanged ? 0 : cmp.changed.length, changedByCollection: updateChanged ? {} : countByColl(cmp.changed) };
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

// backup: סריקה לקריאה בלבד ← קובץ מקומי ← bucket (backup.json ואז manifest.json) ← קריאה חוזרת ובדיקה ← השוואה ל-plan
async function runBackup({ tgt, src, gcs, colls, backupOut, backupLocal, expectPlan, report, log }) {
  const { bucket, prefix } = jsonBackupTarget(backupOut, tgt.project);
  log(`== גיבוי JSON: פרויקט ${tgt.project}${tgt.emulator ? ' (אמולטור)' : ''} | ${SRC_DB} (קריאה בלבד) → gs://${bucket}/${prefix}/ ==`);
  const srcMap = await scanTree(src, '', colls);
  const docs = [...srcMap.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([p, d]) => (d.missing ? { path: p, missing: true } : { path: p, fields: d.fields, updateTime: d.updateTime }));
  const at = new Date().toISOString();
  const { per, total } = perFromDocs(docs, colls);
  const out = { mode: 'backup', project: tgt.project, emulator: tgt.emulator, srcDb: SRC_DB, at, uri: `gs://${bucket}/${prefix}`, total, perCollection: per, writes: 0 };
  if (expectPlan) {
    const plan = typeof expectPlan === 'string' ? JSON.parse(fs.readFileSync(expectPlan, 'utf8')) : expectPlan;
    const diff = perMismatch(per, plan.collections || {}, colls, (r) => ({ count: r.srcCount, sig: r.srcSig }));
    if (plan.srcTotal !== total || diff.length) { writeReport(report, { ...out, ok: false, error: 'plan-mismatch' }); stop(`עצירה: הגיבוי (${total} מסמכים) לא תואם ל-plan (${plan.srcTotal})${diff.length ? ': ' + diff.join(', ') : ''}. המקור השתנה? להריץ שוב.`); }
    out.matchesPlan = true;
  }
  const body = Buffer.from(JSON.stringify({ kind: JSON_BACKUP_KIND, version: 1, project: tgt.project, srcDb: SRC_DB, collections: colls, at, total, perCollection: per, docs }));
  fs.writeFileSync(backupLocal, body, { mode: 0o600 });
  const man = { kind: JSON_BACKUP_KIND, version: 1, project: tgt.project, srcDb: SRC_DB, collections: colls, at, total, perCollection: per, file: JSON_BACKUP_FILE, size: body.length, sha256: sha256(body) };
  fs.writeFileSync(path.join(path.dirname(backupLocal), JSON_BACKUP_MANIFEST), JSON.stringify(man, null, 1), { mode: 0o600 });
  await gcs.uploadNew(bucket, prefix + '/' + JSON_BACKUP_FILE, body, 'application/json');
  await gcs.uploadNew(bucket, prefix + '/' + JSON_BACKUP_MANIFEST, Buffer.from(JSON.stringify(man, null, 1)), 'application/json');
  out.writes = 2;
  const v = await verifyJsonBackup(gcs, out.uri, tgt.project, colls);
  if (v.total !== total || v.sha256 !== man.sha256) stop('עצירה: הגיבוי שנקרא מה-bucket לא זהה למה שנכתב.');
  Object.assign(out, { size: v.size, sha256: v.sha256, verified: true, ok: true });
  log(`גיבוי JSON נכתב ונבדק: ${out.uri}/${JSON_BACKUP_FILE} | ${total} מסמכים | ${v.size} בתים | sha256 ${v.sha256}${out.matchesPlan ? ' | תואם ל-plan' : ''}`);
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
  run({ mode: a._[0], project: a.project, confirm: a.confirm, report: a.report, backupUri: a['backup-uri'], backupJson: a['backup-json'], backupOut: a['backup-out'], backupLocal: a['backup-local'], expectPlan: a['expect-plan'], updateChanged: !!a['update-changed'] })
    .then((r) => { process.exitCode = r.ok ? 0 : 1; })
    .catch((e) => { console.error(e instanceof StopError ? e.message : 'שגיאה: ' + (e && e.message)); process.exitCode = 2; });
}

module.exports = { errCode, countByColl, run, checkTarget, checkCollections, parseGsUri, bucketOfProject, backupLooksComplete, hasReference, SiteFs, Gcs, jsonBackupTarget, verifyJsonBackup, JSON_BACKUP_DIR, StopError, TEST_PROJECT, SRC_DB, DST_DB, DST_PREFIX, NEVER };
