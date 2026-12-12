'use strict';
// ספיישל פרינט – תזכורות מתוזמנות וגיבוי (משימה 2026-11-29, שלבים 6+8).
//
// spDaily (onSchedule, כל יום 08:00, Asia/Jerusalem, us-central1) – לכל עסק פעיל עם התוספת sp (T.bizzesWith('sp') + runInBiz):
//   1. כרטיסייה שפג תוקפה ויש בה יתרה → היתרה נמחקת (lib/sp-wipe.js, כמו במקור: wiped + שורה k:'exp' ביומן). פעם אחת, בטרנזקציה.
//   2. תזכורות מייל ללקוח (sp-mail.deliver) – רק כשהמצב ב-spcfg/main.mail.modes הוא 'auto' (ברירת המחדל 'off'):
//        low – היתרה 10% ומטה (C.isLow) · exp – 30 יום (e30) ו-7 יום (e7) לפני התוקף. כרטיסייה בלי יתרה / שפג תוקפה – בלי תזכורת.
//      פעם אחת לכל סף: אחרי שליחה מוצלחת נכתב nt.low / nt.e30 / nt.e7 = true על הכרטיסייה. כרטיסייה שנכנסה ישר לחלון 7 הימים – רק e7 (e30 מסומן "דולג").
//      הניתוב לפי ערוץ הלקוח (spc.ch) – ווצאפ עם גיבוי למייל, ראו lib/sp-mail.js deliver. אין לאן לשלוח (noMail / בלי כתובת / ch:'none' / נמחק) – לא נשלח ולא מסומן (ינוסה שוב אם יתוקן). כשל שליחה – ניסיון חוזר ביום הבא, עד 3 כשלים לסף (nt.<סף>F);
//      חריגת קצב – עוצרים לעסק להיום בלי לספור כשל. כשל בכרטיסייה אחת לא עוצר את הלולאה.
//      mid ביומן המיילים: d_<כרטיסייה>_<סף>_<תאריך> – שתי ריצות באותו יום לא שולחות פעמיים.
//
// spRestore (onCall, מנהל) – שחזור מגיבוי (שדה spx בקובץ הגיבוי, www/sp-backup.js). יוצר רק רשומות שחסרות (create) – לא דורס ולא מוחק:
//   spRestore({ s:'spc'|'spp'|'spl'|'cfg', docs:[{ id, d }] }) → { ok, made, dup, bad }   (עד 200 מסמכים בקריאה; cfg – מסמך אחד, id 'main')
//   כל מסמך עובר אימות מחמיר (שדות מותרים וסוגים; spc.ch – רק mail/wa/both/none); מסמך לא תקין נספר ב-bad ולא נכתב. cfg: types/items/biz/mail/wa עוברים את אותם ניקויים כמו spCfgSet,
//   ו-gm (חיבור Gmail) / אסימונים לא משוחזרים לעולם. שחזור כפול – הכול dup.

const { HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const TK = require('./lib/tk-time');
const C = require('./lib/sp-calc');
const W = require('./lib/sp-wipe');

const sp = () => require('./sp')._core;
const mail = () => require('./lib/sp-mail');
const FAIL_MAX = 3;

// ---------------------------------------------------------------------------------
// spDaily
// ---------------------------------------------------------------------------------
// סף התזכורת של הכרטיסייה היום: [{ thr:'low'|'e30'|'e7', kind:'low'|'exp', days? }]
function dueOf(p, today) {
  const out = [];
  if (!C.validDay(p.exp) || !Number.isInteger(p.bal) || !Number.isInteger(p.price) || !C.live(p, today)) return out;
  const nt = p.nt && typeof p.nt === 'object' ? p.nt : {};
  const d = C.daysLeft(p.exp, today);
  if (C.isLow(p, today) && nt.low !== true) out.push({ thr: 'low', kind: 'low' });
  if (d <= 7 && nt.e7 !== true) out.push({ thr: 'e7', kind: 'exp', days: d });
  else if (d > 7 && d <= 30 && nt.e30 !== true) out.push({ thr: 'e30', kind: 'exp', days: d });
  return out.filter((x) => !(Number(nt[x.thr + 'F']) >= FAIL_MAX));
}

async function runBiz(biz, now, o) {
  const db = T.tdb();
  const today = C.ilDay(now);
  const res = { wiped: 0, sent: 0, fail: 0, none: 0 };
  const cs = await db.doc('spcfg/main').get();
  const M = mail();
  const modes = M.mailCfg(cs.exists ? (cs.data() || {}).mail : null).modes;
  const snap = await db.collection('spp').limit(5000).get();
  const deliver = o.deliver || ((o2) => M.deliver(db, o2));
  let rate = false;
  for (const d of snap.docs) {
    const p = d.data() || {};
    try {
      if (C.validDay(p.exp) && C.daysLeft(p.exp, today) < 0) {
        if (await W.wipeOne(db, d.id, now, '')) res.wiped++;
        continue;
      }
      if (rate) continue;
      for (const x of dueOf(p, today)) {
        if (modes[x.kind] !== 'auto') continue;
        const r = await deliver({ bizId: biz.bizId, kind: x.kind, p: d.id, mid: `d_${d.id}_${x.thr}_${today}`, by: '', now, days: x.days });
        if (r.st === 'sent') {
          const upd = { ['nt.' + x.thr]: true };
          if (x.thr === 'e7' && (p.nt || {}).e30 !== true) upd['nt.e30'] = 'skip';
          await d.ref.update(upd);
          res.sent++;
        } else if (r.st === 'fail') {
          if (r.why === 'rate') { rate = true; break; }
          res.fail++;
          await d.ref.update({ ['nt.' + x.thr + 'F']: (Number((p.nt || {})[x.thr + 'F']) || 0) + 1 });
        } else if (r.st === 'dup') {
          // אותה ריצה/יום כבר טיפלה – לא מסמנים ולא שולחים שוב
        } else res.none++;
      }
    } catch (e) { logger.warn('spDaily: pack failed', { biz: biz.bizId, name: e && e.name, code: e && e.code }); }
  }
  return res;
}

async function runAll(opts) {
  const o = opts || {};
  const now = o.now || Date.now();
  const out = {};
  for (const biz of await T.bizzesWith('sp')) {
    if (o.only && biz.bizId !== o.only) continue;
    const prefix = T.bizPrefix(biz);
    if (biz.status !== 'active' || !biz.features || biz.features.sp !== true || !prefix || biz.dataRoot !== 'b') { out[biz.bizId] = { skipped: 'inactive' }; continue; }
    try { out[biz.bizId] = await T.runInBiz({ bizId: biz.bizId, prefix, biz }, () => runBiz(biz, now, o)); } catch (e) {
      logger.error('spDaily: biz failed', { biz: biz.bizId, name: e && e.name, code: e && e.code });
      out[biz.bizId] = { error: 1 };
    }
  }
  return out;
}

const MAIL_SECRETS = (() => { const M = sp().mailMod(); return M && Array.isArray(M.SECRETS) ? M.SECRETS : []; })();
exports.spDaily = onSchedule({ region: LEGACY_REGION, schedule: 'every day 08:00', timeZone: TK.TZ, timeoutSeconds: 540, memory: '512MiB',
  secrets: MAIL_SECRETS }, async () => {
  const out = await runAll();
  if (Object.values(out).some((r) => r.wiped || r.sent || r.fail || r.error)) logger.info('spDaily', out);
});

// ---------------------------------------------------------------------------------
// spRestore
// ---------------------------------------------------------------------------------
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const DOC_MAX = 200;
const S = (n) => (v) => typeof v === 'string' && v.length <= n;
const ID = (v) => typeof v === 'string' && ID_RE.test(v);
const DAY = (v) => C.validDay(v);
const INT = (v) => Number.isInteger(v) && Math.abs(v) <= 1e14;
const BOOL = (v) => typeof v === 'boolean';
const NT = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= 10
  && Object.entries(v).every(([k, x]) => /^[A-Za-z0-9]{1,8}$/.test(k) && (typeof x === 'boolean' || typeof x === 'string' && x.length <= 8 || (typeof x === 'number' && Number.isFinite(x))));
const OWN = (v) => Array.isArray(v) && v.length <= 50 && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)
  && Object.keys(x).every((k) => ['from', 'to', 'at', 'by'].includes(k)) && ID(x.from) && ID(x.to) && INT(x.at) && S(128)(x.by));
// תוספות של הדפסה (1.12.2026): [{ id, name, iq }]
const ITS = (v) => Array.isArray(v) && v.length <= 30 && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)
  && Object.keys(x).every((k) => ['id', 'name', 'iq'].includes(k)) && ID(x.id) && S(60)(x.name) && (x.iq === undefined || INT(x.iq)));
const MAX_BAL = 1e9; // אגורות (10 מיליון ₪) – תקרה לשחזור
const SCHEMA = {
  spc: { req: ['n'], f: { n: S(80), ph: S(20), em: S(200), noMail: BOOL, ch: (v) => ['mail', 'wa', 'both', 'none'].includes(v), cn: S(80), cph: S(20), at: INT, by: S(128), ut: INT, uby: S(128), off: BOOL, offAt: INT, offBy: S(128), offB: S(70), unAt: INT, unBy: S(128), imp: S(64) } },
  spp: { req: ['c', 't', 'exp', 'bal'], f: { c: ID, t: S(30), tn: S(60), start: DAY, exp: DAY, price: INT, bal: INT, pay: INT, nt: NT, at: INT, by: S(128), ut: INT, owners: OWN, imp: S(64), wiped: INT, wipedOn: DAY, paid: BOOL, paidAt: INT, paidBy: S(128) } },
  spl: { req: ['p', 'c', 'k'], f: { p: ID, c: ID, k: (v) => ['use', 'load', 'void', 'adj', 'imp', 'exp'].includes(v), amt: INT, bal: INT, at: INT, by: S(128), reqId: S(80), note: S(200),
    size: S(4), mode: S(2), paper: S(20), pn: S(60), pq: INT, items: ITS, qty: INT, cost: INT, act: S(100), actName: S(60), item: S(100), itemName: S(60), iq: INT, void: BOOL, voidAt: INT, voidBy: S(128), voidId: S(100),
    of: S(100), from: S(100), to: S(100), tn: S(60), exp: S(10), start: S(10), start0: S(10), exp0: S(10), wiped: INT, imp: S(64), added: INT, made: INT, skipped: INT, errN: INT } },
};
// מסמך אחד → אובייקט נקי או null
function cleanDoc(kind, id, d) {
  const sc = SCHEMA[kind];
  if (!ID(id) || !d || typeof d !== 'object' || Array.isArray(d)) return null;
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (v === null || v === undefined) continue;
    if (!sc.f[k] || !sc.f[k](v)) return null;
    out[k] = v;
  }
  const req = kind === 'spl' && out.k === 'imp' ? ['k'] : sc.req; // רשומת סיכום ייבוא – בלי p/c
  if (kind === 'spp' && (out.bal < 0 || out.bal > MAX_BAL)) return null; // טווח יתרה
  return req.every((k) => out[k] !== undefined) ? out : null;
}
async function cleanCfg(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const A = sp(), out = {};
  try {
    const types = d.types ? A.cleanTypes(d.types) : null;
    if (types) out.types = types;
    if (d.items) out.items = A.cleanItems(d.items, types || A.cfgFrom(null).types);
    if (d.biz) out.biz = A.cleanBiz(d.biz);
    if (d.mail) out.mail = await mail().cfgMail(d.mail);
    if (d.wa) out.wa = require('./lib/sp-wa').cfgWa(d.wa);
    if (Number.isInteger(d.minp) && d.minp >= 0 && d.minp <= 1000) out.minp = d.minp; // 2.12.2026: מינימום דפים (לא תקין – לא משוחזר)
  } catch (e) { return null; }
  return Object.keys(out).length ? out : null;
}

async function spRestore(request) {
  const { who, db } = await sp().gate(request, { mgr: true });
  const input = inputObject(request);
  for (const k of Object.keys(input)) if (!['s', 'docs'].includes(k)) throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 20));
  const kind = input.s;
  if (!['spc', 'spp', 'spl', 'cfg'].includes(kind)) throw bad('bad-input', 'סוג נתונים לא מוכר');
  const docs = input.docs;
  if (!Array.isArray(docs) || !docs.length || docs.length > DOC_MAX) throw bad('bad-input', `צריך בין 1 ל-${DOC_MAX} מסמכים בכל קריאה`);
  const res = { ok: true, made: 0, dup: 0, bad: 0 };
  const now = Date.now();
  const jobs = [];
  for (const x of docs) {
    if (!x || typeof x !== 'object') { res.bad++; continue; }
    if (kind === 'cfg') {
      const c = x.id === 'main' ? await cleanCfg(x.d) : null;
      if (!c) { res.bad++; continue; }
      jobs.push([db.doc('spcfg/main'), Object.assign(c, { ut: now, uby: who.uid })]);
      continue;
    }
    const c = cleanDoc(kind, x.id, x.d);
    if (!c) { res.bad++; continue; }
    jobs.push([db.doc(kind + '/' + x.id), c]);
  }
  const seen = new Set();
  for (const [ref, data] of jobs) {
    if (seen.has(ref.path)) { res.dup++; continue; }
    seen.add(ref.path);
    try { await ref.create(data); res.made++; } catch (e) {
      if (e && (e.code === 6 || /already exists/i.test(String(e.message)))) res.dup++;
      else { logger.error('spRestore: write failed', { name: e && e.name, code: e && e.code }); throw new HttpsError('internal', 'השחזור נכשל. נסו שוב.', { reason: 'internal' }); }
    }
  }
  return res;
}
const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('sp: spRestore/spLogo failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
exports.spRestore = onCall(wrap((r) => spRestore(r)));

// ---------------------------------------------------------------------------------
// spLogo (2.12.2026, בקשת בעל העסק): לוגו העסק מתוך אפליקציית ספיישל פרינט – מנהל בעסק עם התוספת sp (השער של sp.js).
// אותו מנגנון של מסך "מיתוג": הקובץ ב-Storage בנתיב b/{bizId}/brand/logo, ו-b/{bizId}.brand.logoPath. שם התצוגה, הצבעים והערכה לא משתנים.
// הכתיבה רק כאן (Admin) – כללי Storage לא השתנו (שם רק מנהל־על כותב). נרשם ב-audit של העסק.
//   { op:'set', type:'image/png'|'image/jpeg'|'image/webp', img:<base64> } (עד 1MB, נבדקת חתימת הקובץ) | { op:'clear' } (הלוגו לא מוצג; הקובץ לא נמחק)
// ---------------------------------------------------------------------------------
const LOGO_MAX = 1024 * 1024;
const LOGO_SIG = { 'image/png': (b) => b.length > 8 && b.readUInt32BE(0) === 0x89504e47, 'image/jpeg': (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' };
async function spLogo(request, o) {
  const { who } = await sp().gate(request, { mgr: true });
  const input = inputObject(request);
  for (const k of Object.keys(input)) if (!['op', 'type', 'img'].includes(k)) throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 20));
  const bizId = who.bizId, lp = `b/${bizId}/brand/logo`;
  let logoPath;
  if (input.op === 'set') {
    const type = input.type;
    if (!LOGO_SIG[type]) throw bad('bad-logo', 'הלוגו חייב להיות תמונה מסוג PNG, JPEG או WEBP');
    if (typeof input.img !== 'string' || input.img.length > Math.ceil(LOGO_MAX / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(input.img)) throw bad('bad-logo', 'הלוגו לא תקין או גדול מ-1MB');
    const buf = Buffer.from(input.img, 'base64');
    if (!buf.length || buf.length > LOGO_MAX || !LOGO_SIG[type](buf)) throw bad('bad-logo', 'הלוגו לא תקין או גדול מ-1MB');
    const bucket = o && o.bucket ? getStorage().bucket(o.bucket) : getStorage().bucket();
    await bucket.file(lp).save(buf, { contentType: type, resumable: false });
    logoPath = lp;
  } else if (input.op === 'clear') logoPath = '';
  else throw bad('bad-op', 'פעולה לא מוכרת');
  const db = getFirestore(), ref = db.doc('b/' + bizId);
  let brand = null;
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'העסק לא נמצא', { reason: 'no-biz' });
    const old = s.get('brand') && typeof s.get('brand') === 'object' ? s.get('brand') : {};
    brand = Object.assign({}, old, { logoPath, updatedAt: Date.now(), updatedBy: who.uid });
    if (typeof brand.name !== 'string') brand.name = String(s.get('name') || '');
    tx.update(ref, { brand });
    tx.set(db.collection(`b/${bizId}/audit`).doc(), { by: who.uid, t: Date.now(), act: 'spLogo', note: 'logo=' + (logoPath ? 'on' : 'off') });
  });
  return { ok: true, brand };
}
exports.spLogo = onCall(wrap((r) => spLogo(r)));

Object.defineProperty(exports, '_core', { enumerable: false, value: { runAll, runBiz, dueOf, cleanDoc, cleanCfg, FAIL_MAX, call: { spRestore: () => wrap((r) => spRestore(r)), spLogo: (o) => wrap((r) => spLogo(r, o)) } } });
