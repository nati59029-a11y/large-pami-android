'use strict';
// דף אכיל מהמייל (28.11.2026, בקשת בעל העסק): קבצים לדף אכיל שנשלחים לתיבת העסק (המחוברת למזכירה) מגיעים לבד למחשב בחנות.
//
// הזרימה (תוספת לקליטת המייל הקיימת – secretary-google.js. שום דבר אחר בקליטה לא משתנה):
//   saveMail (מייל חדש, לא מסריקת היסטוריה, לא חשוד, לא ספאם / פרסומת) → offer: יש קובץ תמונה / PDF, וכתוב "דף אכיל" או שאין מלל (lib/edb-mail.js),
//   ובעסק יש תחנת הדפסה לדף אכיל (edbs/main קיים) → sec_in.edb = 'q' ותור sec_edbq/{biz}__{id} (בשורש, שרת בלבד) → secEdbmWork:
//   תפיסה חד־פעמית (edb: q → work), שליפת המייל והקבצים ב-Gmail (אותו חיבור של המזכירה), בדיקת כל קובץ (גודל, חתימת קובץ, PDF בלי פקודות – SI.inspect),
//   בדיקה של המזכירה (Gemini, קריאה אחת לכל הקבצים, דרך מונה העלות של המזכירה + מגבלת קצב), והקבצים שמתאימים לדף אכיל →
//   Storage edb_mail/{mid}/{n} (בעסק b: b/{bizId}/edb_mail/...) + Firestore edbm/{mid}.
//   המייל ממשיך בכל שאר הדרכים כרגיל (קליטת חשבוניות, טיוטה, משימה) – בכוונה: הבדיקה כאן נוספת ולא מחליפה. תמונה של עוגה שנכנסת גם לתור החשבוניות
//   נדחית שם אוטומטית כ"לא חשבונית" (SI.sureNotInv), ולכן אין כפילות שהמנהל רואה.
//
// edbm/{mid} { from (כתובת השולח), subj, txt (מלל המייל אחרי ניקוי, עד 1000), note? (כשאין מלל / כשהבדיקה נכשלה), at, files:[{ path, type, name, w?, h? }],
//              st: 'new' | 'done', doneBy, doneAt (רק האפליקציה, בסימון "טופל"), ua (השולח לא אומת – DKIM/DMARC), ai ('ok' | 'no' – לא נבדק), gone (false ביצירה; true – הקבצים נמחקו אחרי "טופל") }
//   כתיבה – רק כאן (Admin SDK). באפליקציה: קריאה – מנהל ועובד עם edb; עדכון – רק "טופל" (new → done); מחיקה – מנהל (firestore.rules).
// מחיקה: "טופל" באפליקציה מוחק את הקבצים מיד (storage.rules מתירים מחיקה כשהמסמך done); גיבוי – clean בריצה המתוזמנת של המזכירה (כל 15 דקות):
//   קבצים של פריט שטופל, ופריטים (מסמך + קבצים) בני יותר מ-14 יום. גיבוי שלישי – כלל lifecycle ב-bucket (edb_mail/, 14 יום – storage-tmp-lifecycle.yml).
// 30.11.2026 (טיוטה לפי הוראות המייל): מייל "דף אכיל" – כל הקבצים נשמרים (בלי סינון של המזכירה); תמונה מעל 10MB מוקטנת (sharp, צד ארוך 4000, JPEG 90) ולא מדלגים עליה;
//   למזכירה נשלח עותק קטן של כל תמונה (צד ארוך 1600) – בלי עצירה על הסך. שדות חדשים (אופציונליים) ב-edbm: files[i].box (מסגרת הדמות, 0–1000),
//   files[i].big (הוקטן בשרת), plan (ההוראות: lib/edb-mail.js parsePlan). גרסה ישנה של האפליקציה מתעלמת מהם.
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { NEW_REGION } = require('./lib/region');
const T = require('./lib/tenant');
const AI = require('./lib/sec-ai');
const G = require('./lib/sec-google');
const SI = require('./lib/sec-inv');
const EM = require('./lib/edb-mail');
const C = require('./secretary')._core;
const SG = () => require('./secretary-google')._core; // עצלן – secretary-google.js טוען את הקובץ הזה
let SHARP = null;
const sharp = () => SHARP || (SHARP = require('sharp')); // עצלן – רק כשיש תמונה לעבד
// הקטנת תמונה (גם סיבוב לפי EXIF): צד ארוך עד px, JPEG. מחזיר { buf, w, h } או null (לא תמונה / נכשל)
async function shrink(buf, px, q) {
  try {
    const S = sharp(), m = await S(buf, { limitInputPixels: 1.2e8 }).metadata(); // בדיקה שנייה: רק JPEG / PNG / WEBP (גם אחרי חתימת הקובץ)
    if (!m || !['jpeg', 'png', 'webp'].includes(m.format)) return null;
    const r = await S(buf, { limitInputPixels: 1.2e8 }).rotate().resize({ width: px, height: px, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: q || 90 }).toBuffer({ resolveWithObject: true });
    return r && r.data && r.data.length ? { buf: r.data, w: r.info.width, h: r.info.height } : null;
  } catch (e) { return null; }
}

const KEEP_DAYS = 14, DAY_MAX = 50, RATE = { hour: 30, day: 100 }, LEASE = 5 * 60000, REQ_AGE = 10 * 60000, TRIES = 3;
const ID_RE = /^g[0-9a-f]{40}$/;
const midOf = (id) => 'm' + String(id).slice(1, 33);
const PATH_RE = /^(?:b\/[a-z0-9-]{3,30}\/)?edb_mail\/m[0-9a-f]{32}\/[0-3]$/;
const bucketOf = (name) => (name ? getStorage().bucket(name) : getStorage().bucket());
const gone404 = (e) => !!(e && e.details && e.details.status === 404);
const why = (e) => (e && e.details && e.details.reason) || (e && e.code) || 'error';
const elog = (act, extra) => Object.assign(C.logData('', 'auto', act, extra), { ch: 'mail' });

// ---------- קליטה (מתוך saveMail): מועמד → תור ----------
// o: { id (sec_in), p (המייל המפוענח), big, sus, kind, hist, now }. מחזיר 'q' | '' | סיבה. לא זורק (תקלה כאן לא פוגעת בקליטת המייל)
async function offer(db, o) {
  try {
    if (!o || o.hist || o.sus || o.kind || !o.p) return '';
    const p = o.p;
    let ok;
    if (p.att && p.att.length) ok = EM.candidate(p.subj, o.big ? p.snippet : p.text, p.att).ok;
    else if (o.big && /^multipart\/(mixed|related)/.test(p.ctype || '')) ok = EM.hasEdb(p.subj) || EM.hasEdb(p.snippet) || EM.noText(p.subj, EM.cleanText(p.snippet), []); // מייל גדול: הקבצים נבדקים בעובד
    else return '';
    if (!ok) return '';
    if (!(await db.doc('edbs/main').get()).exists) return 'no-station'; // בעסק בלי תחנת הדפסה לדף אכיל – בלי בדיקה ובלי עלות
    const now = o.now || Date.now();
    await db.doc('sec_in/' + o.id).update({ edb: 'q', edbAt: now, edbN: 0 });
    await enqueue(o.id, now, 0);
    return 'q';
  } catch (e) { logger.warn('edb-mail: offer failed', { reason: why(e) }); return 'err'; }
}
async function enqueue(id, now, n) {
  const bizId = (T.scope() || {}).bizId;
  if (!bizId) return;
  if (process.env.FUNCTIONS_EMULATOR === 'true' && process.env.SEC_EDBM_TEST_NOQUEUE === '1') return; // בדיקות שמריצות את העובד בתוך התהליך
  await getFirestore().doc('sec_edbq/' + bizId + '__' + id + (n ? '__' + n : '')).create({ biz: bizId, id, t: now }).catch(() => {});
}

// ---------- העובד ----------
async function work(bizId, id, o) {
  const biz = await T.loadBiz(bizId);
  if (!biz || biz.status !== 'active' || !biz.features || biz.features.secretary !== true) return { skip: 'biz' };
  return T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, () => workIn(id, o || {}));
}
// מכסה יומית לעסק (sec_cfg/mail_use.edbm) – הגנה מהצפה (ספאם עם תמונות)
async function dayTake(db, now) {
  const ref = db.doc('sec_cfg/mail_use'), d = C.dayKey(now);
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const x = s.exists && s.get('edbm') && typeof s.get('edbm') === 'object' ? s.get('edbm') : {};
    const n = x.d === d ? Number(x.n) || 0 : 0;
    if (n >= DAY_MAX) return false;
    tx.set(ref, { edbm: { d, n: n + 1 } }, { merge: true });
    return true;
  });
}
// בדיקת המזכירה: קריאה אחת עם כל הקבצים. מחזיר מערך אמת/שקר לפי הסדר, או null (תשובה לא קריאה). זורק בתקלה / מגבלת קצב / מצב חיסכון.
// 30.11: o.raw – מחזיר גם את מלל התשובה (להוראות ולמסגרות). files[i].ai – עותק קטן לשליחה (אם יש)
async function classify(db, subj, txt, files, o) {
  const mt = await C.meter(db, '_edbm', 'fast', true, RATE);
  if (mt.saving) { await C.settle(db, '_edbm', mt, -mt.reserved, false).catch(() => {}); throw Object.assign(new Error('saving'), { code: 'saving' }); }
  let r;
  try {
    r = await (o.ai || AI.multi)({ system: EM.SYS, parts: [{ text: EM.userText(subj, txt, files.length) }].concat(files.map((f) => ({ mime: f.ai ? 'image/jpeg' : f.mime, b64: (f.ai || f.buf).toString('base64') }))), json: true, timeoutMs: 60000 });
  } catch (e) { await C.settle(db, '_edbm', mt, -mt.reserved, false).catch(() => {}); throw e; }
  await C.settle(db, '_edbm', mt, AI.costMc('fast', (r && r.usage) || {}) - mt.reserved, false).catch(() => {});
  const fit = EM.parseAi(r && r.text, files.length);
  return o && o.raw ? { fit, text: r && r.text } : fit;
}
async function workIn(id, o) {
  const db = T.tdb(), now = o.now || Date.now(), sc = T.scope() || {};
  const ref = db.doc('sec_in/' + id);
  const x = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) return null;
    const v = s.data();
    if (v.ch !== 'mail' || !(v.edb === 'q' || (v.edb === 'work' && now - (Number(v.edbAt) || 0) > LEASE))) return null;
    tx.update(ref, { edb: 'work', edbAt: now });
    return v;
  });
  if (!x) return { skip: 'taken' };
  const fin = (st, extra) => ref.update({ edb: st, edbAt: now }).then(() => Object.assign({ edb: st }, extra || {}));
  try {
    const mid = midOf(id), mref = db.doc('edbm/' + mid);
    if ((await mref.get()).exists) return fin('dup');
    if (typeof x.box !== 'string' || typeof x.gid !== 'string') return fin('bad');
    const { c } = await SG().access(db, sc.bizId, 'mail', x.box);
    let p = null;
    try { p = G.parseMsg(await c.full(x.gid)); } catch (e) { if (gone404(e)) return fin('gone'); p = null; } // מייל גדול מדי לשליפה מלאה – המבנה בלבד והמלל שנשמר
    let att = p && p.att.length ? p.att : null;
    if (!att) { try { att = G.attOf(await c.struct(x.gid)); } catch (e) { if (gone404(e)) return fin('gone'); throw e; } }
    const raw = (p && p.text) || x.text || '';
    const subj = EM.cleanSubj((p && p.subj) || x.subj || ''), txt = EM.cleanText(raw);
    const cand = EM.candidate(subj, raw, att);
    if (!cand.ok) return fin('no');
    if (!(await dayTake(db, now))) { await db.collection('sec_log').doc().set(elog('edbmCap', { tgt: id })); return fin('cap'); }
    const files = [], edb = cand.why === 'edb';
    let tot = 0;
    for (const a of cand.atts) {
      let buf = null, big = null;
      try { const bg = edb && a.size > EM.FILE_MAX, j = await c.att(x.gid, a.id, bg ? 60000 : 30000, bg ? 36 * 1024 * 1024 : 0); buf = Buffer.from(String(j.data || '').replace(/-/g, '+').replace(/_/g, '/'), 'base64'); } catch (e) { logger.warn('edb-mail: attachment download failed', { reason: why(e) }); continue; }
      // 30.11: תמונה גדולה (רק במייל "דף אכיל", עד 25MB) – מוקטנת לפני כל בדיקה, ונשמרת המוקטנת. PDF גדול – לא (נחסם ב-inspect)
      if (edb && buf.length > EM.FILE_MAX && buf.length <= EM.BIG_MAX && a.mime !== 'application/pdf') { if (!EM.imgMagic(buf)) continue; big = await shrink(buf, EM.CAP_PX, 90); if (!big) continue; buf = big.buf; } // חתימה לפני כל פענוח; inspect – שוב על התוצאה
      const chk = SI.inspect(buf); // גודל, חתימת הקובץ, PDF מוצפן / עם פקודות – נחסם
      if (!chk.ok || !EM.MIMES.includes(chk.mime)) continue;
      // עותק קטן למזכירה (תמונה); לא נוצר – הקובץ עצמו. מעבר לסך AI_MAX – הקובץ לא נשלח לבדיקה (במייל "דף אכיל" – נשמר בכל זאת)
      const ai = chk.mime === 'application/pdf' ? null : await shrink(buf, EM.AI_PX, 80);
      const aiLen = ai ? ai.buf.length : buf.length, toAi = tot + aiLen <= EM.AI_MAX;
      if (toAi) tot += aiLen;
      else if (!edb) continue;
      files.push({ buf, mime: chk.mime, name: EM.fileName(a.fn, files.length, chk.mime), ai: ai && ai.buf, toAi, big: big ? { w: big.w, h: big.h } : null });
    }
    if (!files.length) return fin('nofile');
    const sent = files.filter((f) => f.toAi);
    let res = null, err = '';
    try { if (sent.length) res = await classify(db, subj, txt, sent, Object.assign({}, o, { raw: true })); } catch (e) { err = why(e); logger.warn('edb-mail: classify failed', { reason: err }); }
    const fit0 = res && res.fit;
    // הבדיקה נכשלה (תקלה, מגבלת קצב, מצב חיסכון, תשובה לא קריאה): כשהשולח ביקש במפורש דף אכיל – הקבצים מגיעים עם הערה "לא נבדק"; אחרת – לא
    const unchecked = !fit0;
    if (unchecked && !edb) return fin('ai', { why: err || 'bad' });
    // 30.11 (בעל העסק): מייל "דף אכיל" – כל הקבצים נשמרים, בלי סינון של המזכירה
    const fitOf = (f) => edb || fit0[sent.indexOf(f)] === true;
    const keep = files.filter(fitOf);
    if (!keep.length) { await db.collection('sec_log').doc().set(elog('edbmNo', { tgt: id, note: String(files.length) })); return fin('notfit'); }
    const boxes = res ? EM.parseBoxes(res.text, sent.length) : [];
    const bucket = bucketOf(o.bucket), out = [];
    for (const [n, f] of keep.entries()) {
      const path = (sc.prefix || '') + 'edb_mail/' + mid + '/' + n;
      await bucket.file(path).save(f.buf, { contentType: f.mime, resumable: false, metadata: { cacheControl: 'private, max-age=0' } });
      const fo = Object.assign({ path, type: f.mime, name: f.name }, f.big || EM.dims(f.buf) || {});
      const bx = f.toAi ? boxes[sent.indexOf(f)] : null;
      if (bx && f.mime !== 'application/pdf') fo.box = bx;
      if (f.big) fo.big = true;
      out.push(fo);
    }
    const doc = { from: G.addrOf(x.from) || '', subj, txt, at: now, files: out, st: 'new', ua: x.auth !== true, ai: unchecked ? 'no' : 'ok', gone: false };
    // ההוראות מהמלל (טיוטה מוכנה במסך ההדפסה). אינדקס הקובץ במודל → אינדקס הקובץ השמור. לא קריא / נכשל – none
    const plan = res ? EM.parsePlan(res.text, sent.map((f) => keep.indexOf(f))) : null;
    doc.plan = Object.assign(plan || { v: 1, st: 'none', items: [], miss: [] }, { at: now });
    if (unchecked) doc.note = EM.NOTE_AI; else if (!txt) doc.note = EM.NOTE;
    try { await mref.create(doc); } catch (e) { if (e && e.code === 6) return fin('dup'); throw e; }
    await db.collection('sec_log').doc().set(elog('edbmIn', { tgt: mid, note: out.length + '/' + files.length + (unchecked ? ':unchecked' : '') }));
    return fin('ok', { mid, n: out.length });
  } catch (e) {
    logger.warn('edb-mail: work failed', { reason: why(e) });
    await db.collection('sec_log').doc().set(elog('edbmErr', { tgt: id, note: String(why(e)).slice(0, 40) })).catch(() => {});
    await ref.update({ edb: 'err', edbAt: now }).catch(() => {});
    return { edb: 'err' };
  }
}

// ---------- ניקוי וחזרה לתור (מתוך הריצה המתוזמנת של המזכירה, כל 15 דקות, לכל עסק עם מזכירה) ----------
async function delFiles(bucket, files) {
  for (const f of Array.isArray(files) ? files : []) {
    const p = f && typeof f.path === 'string' ? f.path : '';
    if (!PATH_RE.test(p)) continue;
    await bucket.file(p).delete({ ignoreNotFound: true });
  }
}
async function clean(db, now, o) {
  const bucket = bucketOf(o && o.bucket), out = { old: 0, done: 0, req: 0 };
  const old = await db.collection('edbm').where('at', '<', now - KEEP_DAYS * 864e5).limit(100).get();
  for (const d of old.docs) { try { await delFiles(bucket, d.get('files')); await d.ref.delete(); out.old++; } catch (e) { logger.warn('edb-mail: clean old failed', { reason: why(e) }); } }
  const done = await db.collection('edbm').where('st', '==', 'done').where('gone', '==', false).limit(100).get(); // gone:false נכתב ביצירה – כך לא נקראים שוב פריטים שכבר נוקו
  for (const d of done.docs) {
    try { await delFiles(bucket, d.get('files')); await d.ref.update({ gone: true }); out.done++; } catch (e) { logger.warn('edb-mail: clean done failed', { reason: why(e) }); }
  }
  // מייל שנתקע בתור (הטריגר לא רץ / נפל באמצע) – חוזר לתור, עד TRIES פעמים
  const st = await db.collection('sec_in').where('edb', 'in', ['q', 'work']).limit(50).get();
  for (const d of st.docs) {
    const v = d.data(), age = now - (Number(v.edbAt) || 0);
    if (age < (v.edb === 'work' ? LEASE : REQ_AGE)) continue;
    const n = (Number(v.edbN) || 0) + 1;
    if (n >= TRIES) { await d.ref.update({ edb: 'err', edbAt: now }); continue; }
    await d.ref.update({ edb: 'q', edbAt: now, edbN: n });
    await enqueue(d.id, now, n);
    out.req++;
  }
  return out;
}

exports.secEdbmWork = onDocumentCreated({ document: 'sec_edbq/{qid}', region: NEW_REGION, retry: false, timeoutSeconds: 180, memory: '512MiB', maxInstances: 2, secrets: [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, AI.GEMINI_API_KEY] }, async (ev) => {
  const s = ev.data;
  const d = s && s.data ? s.data() : null;
  if (!d || typeof d.biz !== 'string' || typeof d.id !== 'string' || !ID_RE.test(d.id)) return; // בלי מחיקה של רשומה לא תקינה (כמו secMailWork)
  try { await work(d.biz, d.id, {}); } catch (e) {
    logger.error('edb-mail: work failed', { reason: why(e), name: e && e.name });
  } finally { await s.ref.delete().catch(() => {}); }
});

Object.defineProperty(exports, '_core', { enumerable: false, value: { offer, enqueue, work, workIn, clean, classify, shrink, dayTake, midOf, KEEP_DAYS, DAY_MAX, RATE, PATH_RE } });
