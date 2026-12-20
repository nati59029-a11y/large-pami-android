'use strict';
// דוחות לרו"ח (שלב 4א, 20.12.2026; החלטות בעל המוצר 13, 24, 26–31 והשלמות ב-03-החלטות.md): רווח והפסד, סיכום מע"מ וחבילה לרו"ח.
// פונקציה אחת: acctApi({ op, ... }) – רק מנהל העסק (admins) או מנהל־על בתוך העסק. עובד / מנהל עם הגבלת סניפים – נדחה. בלי מתג תוספת (סטנדרטי לכולם).
//   status                    → הגדרות (תדירות מע"מ, שיעור, עוסק פטור, מייל רו"ח, קטגוריות בלי מע"מ), חיבור Gmail, 10 השליחות האחרונות
//   setCfg { freq?, rate?, st?, mail?, nv? } → שמירת הגדרות העסק (acctcfg/main). תשובות השאלון (g.002 / g.106 / g.107 / g.113) – acctcfg/main.onb
//                                 נכתבות מ-onb.js בפתיחת העסק; הגדרה שהמנהל שמר גוברת עליהן.
//   gmConnect / gmOff         → חיבור Gmail לשליחה בלבד (gmail.send + openid + email) – אותה זרימת OAuth של ספיישל פרינט (spOAuthCb, sp-google.js),
//                                 עם k:'acct' ב-sp_oauth. האסימון מוצפן ב-private/acct_gsend (תוך העסק). לא דורש את המזכירה ולא פותח אותה.
//   build { from, to, inc[], mode, via } → רק סיכום ("מה יישלח"): קבצים, גודל, חלקים, למי. בלי שליחה.
//   part  { ...build, i }     → חלק i של החבילה כ-base64 (לשיתוף מהטלפון כשאין Gmail). עד 8MB לחלק.
//   send  { ...build, reqId } → שליחה למייל הרו"ח השמור (לא כתובת מהקלט), מה-Gmail של העסק. עד 15MB לחלק, עד 5 חלקים (75MB) – מעבר לזה נדחה
//                                 (too-big) ומציעים להוריד סימון או לקצר תקופה. בלי קישורי הורדה ציבוריים (החלטה: פיצול למיילים).
//                                 אותו reqId שוב – לא נשלח שוב (dup). עד 10 שליחות ביום לעסק. כל שליחה / שיתוף – ביומן acctlog.
// מקור הנתונים: הגיבוי האחרון בענן של העסק הזה בלבד – הקובץ המוצפן {prefix}app_backups/ (שלב 5א), ואם אין חדש ממנו – bk/meta + bk/d{gen}_N + bk/f_*
//   (המנגנון הישן, דרך T.tdb() – b/{bizId}/ או השורש בלארג' פעמי legacy). האפליקציה מעדכנת את הגיבוי לפני הבנייה (abkRun). אין קריאה של שום נתיב מחוץ לעסק (בדיקה: acct.test.js – בידוד בין עסקים).
//   שעון נוכחות: דוח שעות חודשי מ-clk (רק כשהתוספת clock דלוקה ובמבנה b).
// אוספים (שרת בלבד, אין קריאה/כתיבה מהאפליקציה – חוקים סגורים בשורש וב-b/{bizId}): acctcfg/main, acctlog/{id}, private/acct_gsend.

const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const crypto = require('node:crypto');
const { defineSecret } = require('firebase-functions/params');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { deriveBackupKey } = require('./lib/backupKey');
const { onCall } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');
const A = require('./lib/acct-core');
const Z = require('./lib/acct-zip');
const G = require('./lib/sec-google');

const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const pre = (reason, msg) => new HttpsError('failed-precondition', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });

const TOK = 'private/acct_gsend';
const CFG = 'acctcfg/main';
const SECRETS = [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, defineSecret('BACKUP_MASTER_KEY')]; // BACKUP_MASTER_KEY – פענוח הגיבוי המוצפן (שלב 5א)
const keyOf = () => G.sv(G.SEC_GOOGLE_KEY);
const MB = 1024 * 1024;
const PART = { mail: 15 * MB, share: 8 * MB };
const MAX_PARTS = 5;
const MAX_FILES = 400;
const FILE_MAX = 25 * MB;
const DAY_SENDS = 10;
const REQ_RE = /^[A-Za-z0-9_-]{8,64}$/;
const FD_RE = /^f_[A-Za-z0-9_-]{1,200}$/;
const OPS = ['status', 'setCfg', 'gmConnect', 'gmOff', 'build', 'part', 'send'];
const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n || 100) : '');
const onlyKeys = (o, keys) => { for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 20)); };

// ---------- שער: מנהל העסק או מנהל־על בתוך העסק ----------
async function gate(request) {
  const who = await requireStaff(request);
  if (who.role !== 'manager') throw deny('manager-only', 'המסך זמין למנהל העסק בלבד');
  if (!who.superadmin && who.admin && who.admin.exists && Array.isArray(who.admin.get('br'))) throw deny('br-limited', 'הדוחות של כל העסק זמינים רק למנהל בלי הגבלת סניפים');
  return { who, db: T.tdb() };
}

// ---------- הגדרות ----------
function cfgOf(d, vatDef) {
  const x = d && typeof d === 'object' ? d : {};
  const o = x.onb && typeof x.onb === 'object' ? x.onb : {};
  const src = {};
  const pick = (k, ok, def) => { if (ok(x[k])) { src[k] = 'mgr'; return x[k]; } if (ok(o[k])) { src[k] = 'onb'; return o[k]; } src[k] = 'def'; return def; };
  const freq = pick('freq', (v) => A.FREQ.includes(v), 'm1');
  const st = pick('st', (v) => v === 'patur' || v === 'murshe', 'murshe');
  const mail = pick('mail', (v) => typeof v === 'string' && !!G.addrOf(v), '');
  const rate = typeof x.rate === 'number' && x.rate >= 0 && x.rate <= 100 ? x.rate : A.rateOf(vatDef);
  const nv = Array.isArray(x.nv) ? x.nv.filter((v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(v)).slice(0, 200) : [];
  return { freq, st, patur: st === 'patur', mail: mail ? G.addrOf(mail) : '', rate, nv, nvInc: o.nvInc === true, src };
}
async function loadCfg(db) {
  const [c, oc] = await Promise.all([db.doc(CFG).get(), db.doc('ordcfg/main').get()]);
  const d = c.exists ? c.data() : {};
  return { raw: d, cfg: cfgOf(d, oc.exists ? oc.get('vat') : undefined) };
}
const gmOf = (d) => { const g = d && d.gm && typeof d.gm === 'object' ? d.gm : null; return g && G.addrOf(g.addr) ? { addr: G.addrOf(g.addr), st: g.st === 'ok' ? 'ok' : 'expired', at: Number(g.at) || 0 } : null; };
function configured() { try { G.urls(); spCfg(); return true; } catch (e) { return false; } }
const spCfg = () => require('./sp-google')._core.spCfg();

async function opStatus(g) {
  const { raw, cfg } = await loadCfg(g.db);
  const ls = await g.db.collection('acctlog').orderBy('at', 'desc').limit(10).get();
  const log = ls.docs.map((s) => { const x = s.data(); return { at: x.at || 0, kind: x.kind || '', to: x.to || '', from: x.from || '', toM: x.toM || '', inc: Array.isArray(x.inc) ? x.inc : [], parts: x.parts || 0, size: x.size || 0, ok: x.ok !== false, why: x.why || '' }; });
  return { ok: true, cfg, gm: gmOf(raw), configured: configured(), clock: !!(g.who.prefix && g.who.biz.features && g.who.biz.features.clock), log, name: g.who.biz.name || '' };
}

async function opSetCfg(g, input) {
  onlyKeys(input, ['op', 'freq', 'rate', 'st', 'mail', 'nv']);
  const up = {};
  if (input.freq !== undefined) { if (!A.FREQ.includes(input.freq)) throw bad('bad-freq', 'תדירות לא תקינה (חודשי / דו-חודשי)'); up.freq = input.freq; }
  if (input.st !== undefined) { if (!['patur', 'murshe'].includes(input.st)) throw bad('bad-st', 'מעמד לא תקין'); up.st = input.st; }
  if (input.rate !== undefined) { if (!(typeof input.rate === 'number' && Number.isFinite(input.rate) && input.rate >= 0 && input.rate <= 100)) throw bad('bad-rate', 'שיעור מע"מ לא תקין (0–100)'); up.rate = Math.round(input.rate * 100) / 100; }
  if (input.mail !== undefined) {
    if (input.mail === '') up.mail = '';
    else { const a = typeof input.mail === 'string' && input.mail.length <= 254 ? G.addrOf(input.mail) : ''; if (!a) throw bad('bad-mail', 'כתובת המייל לא תקינה'); up.mail = a; }
  }
  if (input.nv !== undefined) {
    if (!Array.isArray(input.nv) || input.nv.length > 200 || !input.nv.every((v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,60}$/.test(v))) throw bad('bad-nv', 'רשימת קטגוריות לא תקינה');
    up.nv = [...new Set(input.nv)];
  }
  if (!Object.keys(up).length) throw bad('bad-input', 'אין מה לשמור');
  await g.db.doc(CFG).set(Object.assign(up, { by: g.who.uid, upd: Date.now() }), { merge: true });
  return opStatus(g);
}

// ---------- Gmail (שליחה בלבד) ----------
async function opGmConnect(g) {
  if (!g.who.admin || !g.who.admin.exists) throw deny('not-manager', 'רק מנהל של העסק יכול לחבר Gmail');
  const u = G.urls(), cfg = spCfg(), now = Date.now();
  const fs = getFirestore(), rref = fs.doc('sp_oauth/r_' + g.who.bizId + '_' + g.who.uid), h = Math.floor(now / 3600e3);
  await fs.runTransaction(async (tx) => {
    const s = await tx.get(rref);
    const n = s.exists && s.get('h') === h ? Number(s.get('n')) || 0 : 0;
    if (n >= G.CONNECT_HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי ניסיונות חיבור. נסו שוב בעוד שעה.', { reason: 'rate-limit' });
    tx.set(rref, { h, n: n + 1 });
  });
  const scopes = G.scopesFor('spsend');
  const st = G.newState(), pk = G.pkce();
  await fs.doc('sp_oauth/' + st.hash).create({ k: 'acct', biz: g.who.bizId, uid: g.who.uid, ver: pk.verifier, t: now, exp: now + G.STATE_TTL });
  return { ok: true, url: G.authUrl(u, { clientId: cfg.clientId, redirect: cfg.redirect, scopes, state: st.state, challenge: pk.challenge }), scopes };
}
// ביטול אצל Google רק כשהחשבון לא משמש את המזכירה או את ספיישל פרינט (הבדיקה המשותפת ב-sp-google / secretary-google; מדלגים על החבילה עצמה – אותה מנתקים)
function safeRevoke(db, bizId, addr, token) {
  return require('./sp-google')._core.safeRevoke(db, bizId, addr, token, { acct: true });
}
async function opGmOff(g) {
  const cs = await g.db.doc(CFG).get();
  const gm = gmOf(cs.exists ? cs.data() : null);
  let how = 'local';
  const s = await g.db.doc(TOK).get();
  if (s.exists) { try { const tok = G.open(keyOf(), g.who.bizId, TOK, s.get('box')); how = await safeRevoke(g.db, g.who.bizId, gm && gm.addr, tok && tok.rt); } catch (e) { /* מוחקים אצלנו בכל מקרה */ } }
  const b = g.db.batch();
  b.delete(g.db.doc(TOK));
  b.set(g.db.doc(CFG), { gm: FieldValue.delete() }, { merge: true });
  b.set(g.db.collection('acctlog').doc(), { kind: 'gmOff', to: gm ? gm.addr : '', at: Date.now(), ok: true, why: how, by: g.who.uid });
  await b.commit();
  return { ok: true, revoked: how === 'revoked' };
}
// נקרא מ-sp-google.js (finishConnect) כשהבקשה היא k:'acct' – אחרי שהכתובת אומתה מול Google. db = T.tdb() של העסק
async function gmFinish(db, bizId, st, rt, addr, now) {
  const cs = await db.doc(CFG).get();
  const old = gmOf(cs.exists ? cs.data() : null);
  const os = await db.doc(TOK).get();
  if (os.exists && old && old.addr !== addr) { try { const ot = G.open(keyOf(), bizId, TOK, os.get('box')); await safeRevoke(db, bizId, old.addr, ot && ot.rt); } catch (e) { /* */ } }
  const b = db.batch();
  b.set(db.doc(TOK), { box: G.seal(keyOf(), bizId, TOK, { rt, scope: G.SP_SCOPES.slice() }), at: now });
  b.set(db.doc(CFG), { gm: { addr, st: 'ok', at: now, by: st.uid } }, { merge: true });
  b.set(db.collection('acctlog').doc(), { kind: 'gmOn', to: addr, at: now, ok: true, why: old ? 'replace' : '', by: st.uid });
  await b.commit();
  await require('./lib/sp-mail').notify(db, { id: 'acctgm', title: 'חובר Gmail לשליחת חומר לרו"ח', body: 'החבילה לרו"ח תישלח מ-' + addr + '. אם לא ידוע לך על החיבור – אפשר לנתק במסך "חבילה לרו"ח".' });
  return { code: 200, title: 'Gmail חובר', body: 'החבילה לרו"ח תישלח מ-' + addr + '. אפשר לחזור לאפליקציה.' };
}
async function markExpired(db, now) {
  const ref = db.doc(CFG);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const gm = gmOf(s.exists ? s.data() : null);
    if (!gm || gm.st !== 'ok') return;
    tx.set(ref, { gm: { st: 'expired', exp: now } }, { merge: true });
    tx.set(db.collection('acctlog').doc(), { kind: 'gmExp', to: gm.addr, at: now, ok: false, why: 'expired', by: '' });
  });
}

// ---------- קלט התקופה והסימונים ----------
function specOf(input) {
  const from = input.from, to = input.to;
  if (!A.okM(from) || !A.okM(to) || from > to) throw bad('bad-period', 'תקופה לא תקינה');
  if (A.months(from, to).length > 12 || A.addM(from, 11) < to) throw bad('bad-period', 'תקופה של עד 12 חודשים');
  if (!Array.isArray(input.inc) || !input.inc.length || input.inc.length > A.KEYS.length || !input.inc.every((k) => A.KEYS.includes(k))) throw bad('bad-inc', 'בחרו לפחות פריט אחד לחבילה');
  const mode = input.mode === undefined ? 'reg' : input.mode;
  if (!['reg', 'pay'].includes(mode)) throw bad('bad-mode', 'אופן חישוב לא תקין');
  return { from, to, inc: A.KEYS.filter((k) => input.inc.includes(k)), mode };
}

// ---------- הגיבוי בענן (של העסק הזה בלבד) ----------
// שלב 5א (איחוד הגיבויים, 20.12.2026): המקור הראשי – הקובץ המוצפן התקין החדש ביותר של העסק ({prefix}app_backups/{uid}/…lpb, abkRun באפליקציה).
// המפתח – אותו מפתח של getBackupKey למשתמש שבתיקייה, והשרת מפענח אותו כאן (AES-GCM, additionalData 'large-pami:'+uid).
// bk/ (המנגנון שהתבטל) – רק כשאין קובץ מוצפן חדש יותר ממנו.
const BKM = defineSecret('BACKUP_MASTER_KEY');
async function loadAbk(prefix) {
  const BB = require('./biz-backup')._core;
  let list; try { list = await BB.appLatest(prefix, 3); } catch (e) { return null; }
  for (const x of list) {
    try {
      const [buf] = await x.f.download();
      const key = deriveBackupKey(BB.masterKey() || (() => { try { return BKM.value(); } catch (e) { return ''; } })(), x.uid);
      const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(4, 16));
      d.setAAD(Buffer.from('large-pami:' + x.uid, 'utf8'));
      d.setAuthTag(buf.subarray(buf.length - 16));
      const o = JSON.parse(Buffer.concat([d.update(buf.subarray(16, buf.length - 16)), d.final()]).toString('utf8'));
      const data = o && o.data && typeof o.data === 'object' ? o.data : null;
      if (!data) continue;
      return { t: x.t, at: str(o.date, 40) || new Date(x.t).toISOString(), data, files: {}, inl: o.files && typeof o.files === 'object' ? o.files : {} };
    } catch (e) { logger.warn('acct: encrypted backup unreadable', { name: e && e.name }); }
  }
  return null;
}
async function loadBk(db) {
  const s = T.scope();
  const ab = await loadAbk(s && typeof s.prefix === 'string' ? s.prefix : '');
  let old = null;
  try { old = await loadBkOld(db); } catch (e) { if (!ab) throw e; }
  if (ab && (!old || !(Date.parse(old.at) > ab.t))) return ab;
  return old;
}
async function loadBkOld(db) {
  const ms = await db.doc('bk/meta').get();
  if (!ms.exists) throw pre('no-backup', 'אין עדיין גיבוי בענן. מגבים לענן ומנסים שוב.');
  let m; try { m = JSON.parse(String(ms.get('data') || '{}')); } catch (e) { m = {}; }
  if (!['a', 'b'].includes(m.gen) || !Number.isInteger(m.np) || m.np < 1 || m.np > 300) throw pre('no-backup', 'הגיבוי בענן לא תקין. מגבים לענן שוב ומנסים שוב.');
  const ss = await db.getAll(...Array.from({ length: m.np }, (_, k) => db.doc('bk/d' + m.gen + '_' + k)));
  if (ss.some((s) => !s.exists)) throw pre('bk-broken', 'הגיבוי בענן לא שלם. מגבים לענן שוב ומנסים שוב.');
  let body; try { body = JSON.parse(ss.map((s) => String(s.get('data') || '')).join('')); } catch (e) { throw pre('bk-broken', 'הגיבוי בענן לא תקין. מגבים לענן שוב ומנסים שוב.'); }
  const data = body && body.data && typeof body.data === 'object' ? body.data : {};
  return { at: str(m.date, 40) || str(body.date, 40), data, files: m.files && typeof m.files === 'object' ? m.files : {} };
}
const MIME_EXT = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/gif': 'gif' };
// קובץ מהגיבוי: רק לפי המפה שבגיבוי (fm[id] = { d: 'f_…', n }) – לא נתיב שמגיע מהקלט
async function fileOf(db, fm, id, inl) {
  if (inl) return duFile(typeof inl[id] === 'string' ? inl[id] : '');
  const e = fm[id];
  if (!e || typeof e.d !== 'string' || !FD_RE.test(e.d) || !Number.isInteger(e.n) || e.n < 1 || e.n > 40) return null;
  const ss = await db.getAll(...Array.from({ length: e.n }, (_, k) => db.doc('bk/' + e.d + '_' + k)));
  if (ss.some((s) => !s.exists)) return null;
  return duFile(ss.map((s) => String(s.get('data') || '')).join(''));
}
function duFile(du) {
  const mm = /^data:([a-z0-9.+/-]{3,60})(?:;[a-z0-9=.-]+)*;base64,/i.exec(du.slice(0, 200));
  if (!mm) return null;
  const buf = Buffer.from(du.slice(mm[0].length), 'base64');
  if (!buf.length || buf.length > FILE_MAX) return null;
  const mime = mm[1].toLowerCase();
  return { buf, ext: MIME_EXT[mime] || 'bin', store: mime !== 'text/plain' && mime !== 'text/csv' };
}
const FN_BAD = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff"\\/:;<>*?|=]/g;
const fnSafe = (s, n) => String(s == null ? '' : s).replace(FN_BAD, '_').replace(/\s+/g, ' ').trim().slice(0, n || 60) || '_';

// ---------- בניית החבילה ----------
const MON_HE = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const mHe = (m) => MON_HE[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
const perHe = (p) => (p.from === p.to ? mHe(p.from) : mHe(p.from) + ' – ' + mHe(p.to));
const hrs = (m) => Math.round((m || 0) / 6) / 10;
const UNVER = '(לא מאומת – לבדוק מול רו"ח)';

function plCsv(R, cfg) {
  const rows = [];
  for (const c of R.inc.cats) rows.push(['הכנסות', c.name, c.amt, '']);
  rows.push(['סה"כ הכנסות', '', R.inc.tot, '']);
  for (const c of R.exp.cats) rows.push(['הוצאות', c.name, c.amt, '']);
  rows.push(['סה"כ הוצאות', '', R.exp.tot, '']);
  rows.push(['משכורות', '', R.sal.tot, '']);
  rows.push(['רווח בפועל', '', R.profit, '']);
  for (const f of R.fix.items) rows.push(['הוצאה קבועה – צפוי', f.name + ' · ' + mHe(f.m), f.amt, 'צפוי – עוד לא אושרה']);
  rows.push(['סה"כ צפוי', '', R.fix.tot, 'צפוי']);
  rows.push(['רווח כולל צפוי', '', R.profitExp, 'צפוי']);
  rows.push(['אופן החישוב', R.mode === 'pay' ? 'לפי תאריך תשלום' : 'לפי תאריך רישום', '', R.mode === 'pay' ? 'חשבוניות ספק והוצאות קבועות – לפי התשלומים; שאר התנועות – לפי תאריך הרישום' : '']);
  return A.csv(['סעיף', 'פירוט', 'סכום (₪)', 'הערה'], rows);
}
function vatCsv(V, cfg) {
  if (V.patur) return A.csv(['סעיף', 'ערך'], [['מעמד', 'עוסק פטור – אין דיווח מע"מ']]);
  const rows = [['תקופה', V.from === V.to ? V.from : V.from + ' – ' + V.to], ['שיעור מע"מ', V.rate + '%'], ['הכנסות (כולל מע"מ)', V.incBase], ['מע"מ עסקאות', V.out], ['הוצאות (כולל מע"מ)', V.expBase], ['מע"מ תשומות', V.inp],
    [V.due >= 0 ? 'לתשלום' : 'להחזר', Math.abs(V.due)], ['הכנסות בלי מע"מ (קטגוריות שסומנו)', V.ex.nvInc], ['הוצאות בלי מע"מ (קטגוריות שסומנו)', V.ex.nvExp], ['הוצאות בלי חשבונית מס (תעודת משלוח / בלי חשבונית) – לא נספרו', V.ex.noInv], ['החזרי הלוואה וחיובי כרטיס אשראי – לא נספרו בתשומות', V.ex.lc || 0],
    ['הערה', 'המע"מ חושב מהסכום הכולל לפי השיעור – ברשומות אין שדה מע"מ נפרד ' + UNVER]];
  if (cfg.nvInc) rows.push(['הכנסות בלי מע"מ (ייצוא וכו\')', 'בשאלון סומן שיש. באפליקציה אין שדה כזה ברשומה – רק קטגוריות שסומנו "בלי מע"מ" ' + UNVER]);
  return A.csv(['סעיף', 'ערך'], rows);
}

async function build(g, input, via) {
  const sp = specOf(input);
  const { cfg } = await loadCfg(g.db);
  const bk = await loadBk(g.db);
  const D = bk.data, now = new Date();
  const tag = sp.from === sp.to ? sp.from : sp.from + '_' + sp.to;
  const small = [], big = [], notes = [];
  const R = A.pl(D, sp), V = A.vat(D, { from: sp.from, to: sp.to, rate: cfg.rate, patur: cfg.patur, nv: cfg.nv });
  let missing = 0, gN = 1, gCur = 0;
  const lim = PART[via] || PART.mail;
  // עצירה מוקדמת: אותה חלוקה כמו בסוף, רק על הקבצים (בלי הדוחות – לכן לא יותר חלקים מהחלוקה הסופית).
  // ברגע שיוצאים יותר מ-5 חלקים – "too-big", בלי לטעון את שאר הקבצים לזיכרון
  const TOO_BIG = () => pre('too-big', 'החבילה גדולה מדי (יותר מ-' + MAX_PARTS + ' חלקים). הורידו את סימון החשבוניות או בחרו תקופה קצרה יותר.');
  const addFile = async (id, name) => {
    const f = await fileOf(g.db, bk.files, id, bk.inl); if (!f) { missing++; return; }
    if (gCur && gCur + f.buf.length > lim) { gN++; gCur = 0; }
    gCur += f.buf.length;
    if (gN > MAX_PARTS) throw TOO_BIG();
    big.push({ name: name + '.' + f.ext, buf: f.buf, store: f.store });
  };
  if (sp.inc.includes('pl')) small.push({ name: 'רווח-והפסד_' + tag + '.csv', buf: plCsv(R, cfg) });
  if (sp.inc.includes('vat')) small.push({ name: 'סיכום-מעמ_' + tag + '.csv', buf: vatCsv(V, cfg) });
  if (sp.inc.includes('inc')) small.push({ name: 'הכנסות_' + tag + '.csv', buf: A.csv(['תאריך', 'קטגוריה', 'פירוט', 'מספר מסמך', 'סכום (₪)', 'הערה'], A.incRows(D, sp)) });
  if (sp.inc.includes('pay')) {
    small.push({ name: 'משכורות_' + tag + '.csv', buf: A.csv(['תאריך', 'עובד', 'חודש שכר', 'סכום (₪)', 'הערה'], A.salRows(D, sp)) });
    if (g.who.prefix && g.who.biz.features && g.who.biz.features.clock) {
      const CK = require('./clock')._core, CC = require('./lib/clock-core');
      const [cs, st] = await Promise.all([g.db.doc('clkcfg/main').get(), CK.staffAll(g.db)]);
      const ccfg = CC.cfgOf(cs.exists ? cs.data() : null), names = new Map(st.map((x) => [x.uid, x.name]));
      for (const m of A.months(sp.from, sp.to)) {
        const rg = CC.monthRange(m), d0 = m + '-01', ws = CC.atHM(CC.addDay(d0, -CC.wdOf(d0)), '00:00');
        const emps = CC.monthRep(await CK.recsIn(g.db, null, Math.min(ws, rg[0]), rg[1]), ccfg, Date.now(), names, d0);
        small.push({ name: 'שעון-נוכחות_' + m + '.csv', buf: A.csv(['עובד', 'ימים', 'שעות נטו', 'רגילות', '125%', '150%', 'נוספות שבועיות', 'מנוחה/חג', 'שעות לתשלום (משוקלל)', 'דיווח פתוח', 'הערה'],
          emps.map((e) => [e.name, e.tot.days, hrs(e.tot.net), hrs(e.tot.reg), hrs(e.tot.o1), hrs(e.tot.o2), hrs(e.tot.ow), hrs(e.tot.rs), hrs(e.tot.pay), e.tot.open, UNVER])) });
      }
    }
    for (const p of A.pslFiles(D, sp)) await addFile(p.id, 'תלושים/' + p.mon + '_' + fnSafe(p.name, 40));
  }
  if (sp.inc.includes('bank')) {
    const B = A.stmOf(D, sp);
    small.push({ name: 'דפי-בנק/שורות_' + tag + '.csv', buf: A.csv(['תאריך', 'חשבון', 'תיאור', 'כיוון', 'סכום (₪)'], B.lines) });
    for (const f of B.files) await addFile(f.id, 'דפי-בנק/' + fnSafe(f.acc, 20) + '_' + (f.from || '') + '_' + (f.to || ''));
  }
  if (sp.inc.includes('inv')) {
    const L = A.invFiles(D, sp);
    if (L.length > MAX_FILES) throw pre('too-many', 'יותר מ-' + MAX_FILES + ' חשבוניות בתקופה – בחרו תקופה קצרה יותר');
    const seen = new Map();
    for (const f of L) {
      let nm = 'חשבוניות-הוצאה/' + f.date + '_' + fnSafe(f.name, 40) + (f.inv ? '_' + fnSafe(f.inv, 20) : '');
      const k = seen.get(nm) || 0; seen.set(nm, k + 1); if (k) nm += '_' + (k + 1);
      await addFile(f.id, nm);
    }
  }
  if (missing) notes.push(missing + ' קבצים לא נמצאו בגיבוי בענן ולא נכללו.');
  if (sp.inc.includes('bank')) notes.push('דפי בנק: נכללו השורות שנקלטו; קובץ הדף המקורי – רק אם נשמר בגיבוי.');
  const text = [
    'חומר לרו"ח – ' + (g.who.biz.name || 'העסק'),
    'תקופה: ' + perHe(sp),
    'נכון לגיבוי בענן מ-' + (bk.at || 'לא ידוע'),
    'כולל: ' + sp.inc.map((k) => A.KEY_HE[k]).join(', '),
    '',
    sp.inc.includes('pl') ? 'רווח והפסד (' + (sp.mode === 'pay' ? 'לפי תאריך תשלום' : 'לפי תאריך רישום') + '): הכנסות ' + R.inc.tot + ' ₪, הוצאות ' + R.exp.tot + ' ₪, משכורות ' + R.sal.tot + ' ₪, רווח בפועל ' + R.profit + ' ₪; הוצאות קבועות צפויות ' + R.fix.tot + ' ₪, רווח כולל צפוי ' + R.profitExp + ' ₪.' : '',
    sp.inc.includes('vat') ? (V.patur ? 'מע"מ: עוסק פטור – אין דיווח מע"מ.' : 'מע"מ (' + V.rate + '%): עסקאות ' + V.out + ' ₪, תשומות ' + V.inp + ' ₪, ' + (V.due >= 0 ? 'לתשלום ' : 'להחזר ') + Math.abs(V.due) + ' ₪ ' + UNVER + '.') : '',
    notes.join('\n'),
  ].filter((l, i, a) => l !== '' || (i > 0 && a[i - 1] !== '')).join('\n');
  small.unshift({ name: 'קרא-אותי.txt', buf: '\ufeff' + text + '\n' });
  // חלוקה לחלקים: הדוחות בחלק הראשון, הקבצים לפי הסדר
  const groups = [[...small]];
  let cur = small.reduce((s, e) => s + Buffer.byteLength(e.buf), 0);
  for (const e of big) {
    if (cur + e.buf.length > lim && groups[groups.length - 1].length) { groups.push([]); cur = 0; }
    groups[groups.length - 1].push(e); cur += e.buf.length;
  }
  if (groups.length > MAX_PARTS) throw TOO_BIG();
  const zips = groups.map((gr) => Z.zip(gr, now));
  if (zips.some((z) => z.length > lim + MB)) throw pre('too-big', 'קובץ אחד גדול מדי לשליחה. הורידו את סימון החשבוניות ושלחו אותו בנפרד.');
  const base = fnSafe(g.who.biz.name || 'העסק', 30) + '_לרוח_' + tag;
  return {
    sp, cfg, text, zips,
    man: { from: sp.from, toM: sp.to, inc: sp.inc, mode: sp.mode, bkAt: bk.at, files: big.length, reports: small.length, missing, size: zips.reduce((s, z) => s + z.length, 0), parts: zips.length,
      names: zips.map((z, i) => base + (zips.length > 1 ? '_חלק-' + (i + 1) + '-מתוך-' + zips.length : '') + '.zip'), mail: cfg.mail, pl: sp.inc.includes('pl') ? { profit: R.profit, profitExp: R.profitExp } : null,
      vat: sp.inc.includes('vat') ? (V.patur ? { patur: true } : { out: V.out, inp: V.inp, due: V.due }) : null },
  };
}

// ---------- מייל עם קובץ ZIP (העלאה ישירה ל-Gmail – עד 35MB להודעה) ----------
function mimeZip(o) {
  const crypto = require('node:crypto');
  const bnd = '=_acct_' + crypto.randomBytes(12).toString('hex');
  const fn = G.hdr(o.fn).slice(0, 120), ascii = o.ascii;
  const b64 = (buf) => buf.toString('base64').replace(/(.{76})/g, '$1\r\n').replace(/\r\n$/, '');
  const pct = encodeURIComponent(fn).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  const head = ['From: ' + (o.fromName ? G.encWord(G.hdr(o.fromName).replace(/["\\<>]/g, '').slice(0, 60)) + ' <' + o.from + '>' : o.from), 'To: ' + o.to, 'Subject: ' + G.encWord(G.hdr(o.subj).slice(0, 200)), 'MIME-Version: 1.0', 'Content-Type: multipart/mixed; boundary="' + bnd + '"'];
  const parts = ['--' + bnd, 'Content-Type: text/plain; charset="UTF-8"', 'Content-Transfer-Encoding: base64', '', b64(Buffer.from(String(o.text).replace(/\r?\n/g, '\r\n'), 'utf8')),
    '--' + bnd, 'Content-Type: application/zip; name="' + G.encWord(fn) + '"', 'Content-Disposition: attachment; filename="' + ascii + '"; filename*=UTF-8\'\'' + pct, 'Content-Transfer-Encoding: base64', '', b64(o.buf), '--' + bnd + '--', ''];
  return Buffer.from(head.join('\r\n') + '\r\n\r\n' + parts.join('\r\n'), 'utf8');
}
async function gmailUpload(at, raw) {
  const u = G.urls();
  const url = u.gmail.replace(/\/gmail\/v1$/, '/upload/gmail/v1') + '/users/me/messages/send?uploadType=media';
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 120000);
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + at, 'Content-Type': 'message/rfc822' }, body: raw, signal: ctl.signal, redirect: 'error' }); } catch (e) { throw new HttpsError('unavailable', 'הפנייה ל-Google נכשלה. נסו שוב בעוד דקה.', { reason: 'google-network' }); } finally { clearTimeout(tm); }
  if (r.status === 401) throw new HttpsError('failed-precondition', 'החיבור ל-Gmail פג. צריך לחבר מחדש.', { reason: 'google-expired' });
  if (r.status === 403) throw new HttpsError('permission-denied', 'אין ל-Gmail הרשאה לשלוח. צריך לחבר מחדש.', { reason: 'google-scope' });
  if (!r.ok) throw new HttpsError('unavailable', 'Gmail לא קיבלה את המייל. נסו שוב מאוחר יותר.', { reason: r.status === 429 ? 'google-quota' : 'google-rejected' });
  return true;
}

// מכסה יומית (שליחות + שיתופים יחד) – מונה ביום (UTC) במסמך acctlog/q_<יום>, בלי שדה at (לא מופיע ביומן). נספר בטרנזקציה
const RATE_MSG = 'הגעתם למגבלה היומית (' + DAY_SENDS + ' שליחות ושיתופים). נסו שוב מחר.';
const qRef = (db, now) => db.doc('acctlog/q_' + new Date(now).toISOString().slice(0, 10));
async function quotaFull(db, now) { const s = await qRef(db, now).get(); return s.exists && (Number(s.get('n')) || 0) >= DAY_SENDS; }
function quotaTake(tx, q, now) {
  const n = q.exists ? Number(q.get('n')) || 0 : 0;
  if (n >= DAY_SENDS) throw new HttpsError('resource-exhausted', RATE_MSG, { reason: 'rate' });
  return { n: n + 1 };
}

async function opSend(g, input) {
  onlyKeys(input, ['op', 'from', 'to', 'inc', 'mode', 'reqId']);
  if (typeof input.reqId !== 'string' || !REQ_RE.test(input.reqId)) throw bad('bad-req', 'מזהה פעולה לא תקין');
  if (require('./lib/demo-core').isDemoBiz(g.who.bizId)) throw pre('demo-no-send', 'בעסק הדגמה לא שולחים מיילים.'); // 20.12.2026
  const ref = g.db.doc('acctlog/s_' + input.reqId);
  if ((await ref.get()).exists) return { ok: true, dup: true };
  const { raw } = await loadCfg(g.db);
  const gm = gmOf(raw);
  if (!gm || gm.st !== 'ok') throw pre('not-connected', gm ? 'החיבור ל-Gmail פג. צריך לחבר מחדש.' : 'Gmail של העסק לא מחובר. אפשר לשתף את הקבצים מהטלפון.');
  const now = Date.now();
  if (await quotaFull(g.db, now)) throw new HttpsError('resource-exhausted', RATE_MSG, { reason: 'rate' });
  const B = await build(g, input, 'mail');
  if (!B.cfg.mail) throw pre('no-mail', 'לא נשמר מייל של רו"ח. כתבו אותו בהגדרות המסך.');
  // תפיסת המזהה לפני השליחה – לחיצה כפולה לא שולחת פעמיים
  // תפיסת המזהה וספירת המכסה באותה טרנזקציה – גם שתי שליחות במקביל לא עוברות את המגבלה
  const qr = qRef(g.db, now);
  const dup = await g.db.runTransaction(async (tx) => {
    const [rs, q] = await Promise.all([tx.get(ref), tx.get(qr)]);
    if (rs.exists) return true;
    tx.set(qr, quotaTake(tx, q, now));
    tx.create(ref, { kind: 'send', at: now, by: g.who.uid, to: B.cfg.mail, from: B.sp.from, toM: B.sp.to, inc: B.sp.inc, mode: B.sp.mode, parts: B.zips.length, size: B.man.size, files: B.man.files, ok: false, why: 'sending' });
    return false;
  });
  if (dup) return { ok: true, dup: true };
  const ts = await g.db.doc(TOK).get();
  let sent = 0, why = '';
  try {
    if (!ts.exists) throw pre('not-connected', 'Gmail של העסק לא מחובר');
    const tok = G.open(keyOf(), g.who.bizId, TOK, ts.get('box'));
    if (!tok || typeof tok.rt !== 'string') throw pre('not-connected', 'Gmail של העסק לא מחובר');
    const at = await G.refresh(G.urls(), G.oauthCfg(), tok.rt);
    const subj0 = 'חומר לרו"ח – ' + (g.who.biz.name || 'העסק') + ' – ' + perHe(B.sp);
    for (let i = 0; i < B.zips.length; i++) {
      const n = B.zips.length;
      await gmailUpload(at, mimeZip({ from: gm.addr, fromName: g.who.biz.name || '', to: B.cfg.mail, subj: subj0 + (n > 1 ? ' (חלק ' + (i + 1) + ' מתוך ' + n + ')' : ''), text: B.text + (n > 1 ? '\n\nהחבילה נשלחה ב-' + n + ' מיילים בגלל הגודל. זה חלק ' + (i + 1) + '.' : ''), fn: B.man.names[i], ascii: 'acct_' + B.sp.from + '_' + B.sp.to + (n > 1 ? '_' + (i + 1) : '') + '.zip', buf: B.zips[i] }));
      sent++;
    }
  } catch (e) {
    why = (e && e.details && e.details.reason) || 'err';
    if (why === 'google-expired') await markExpired(g.db, now).catch(() => {});
    await ref.update({ ok: false, why, sent });
    logger.warn('acct: send failed', { reason: why, sent });
    if (e instanceof HttpsError) throw e;
    throw new HttpsError('unavailable', 'השליחה נכשלה. נסו שוב.', { reason: 'send-failed' });
  }
  await ref.update({ ok: true, why: '', sent });
  return { ok: true, sent, to: B.cfg.mail, man: B.man };
}

async function api(request) {
  const input = inputObject(request);
  const g = await gate(request);
  const op = OPS.includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  if (op === 'status') { onlyKeys(input, ['op']); return opStatus(g); }
  if (op === 'setCfg') return opSetCfg(g, input);
  if (op === 'gmConnect') { onlyKeys(input, ['op']); return opGmConnect(g); }
  if (op === 'gmOff') { onlyKeys(input, ['op']); return opGmOff(g); }
  if (op === 'build') {
    onlyKeys(input, ['op', 'from', 'to', 'inc', 'mode', 'via']);
    const B = await build(g, input, input.via === 'share' ? 'share' : 'mail');
    const cs = await g.db.doc(CFG).get();
    return { ok: true, man: B.man, gm: gmOf(cs.exists ? cs.data() : null) };
  }
  if (op === 'part') {
    onlyKeys(input, ['op', 'from', 'to', 'inc', 'mode', 'i']);
    const B = await build(g, input, 'share');
    const i = input.i === undefined ? 0 : input.i;
    if (!Number.isInteger(i) || i < 0 || i >= B.zips.length) throw bad('bad-part', 'חלק לא קיים');
    if (i === 0) {
      const now = Date.now(), qr = qRef(g.db, now);
      await g.db.runTransaction(async (tx) => { tx.set(qr, quotaTake(tx, await tx.get(qr), now)); });
    }
    if (i === 0) await g.db.collection('acctlog').doc().set({ kind: 'share', at: Date.now(), by: g.who.uid, to: '', from: B.sp.from, toM: B.sp.to, inc: B.sp.inc, mode: B.sp.mode, parts: B.zips.length, size: B.man.size, files: B.man.files, ok: true, why: '' });
    return { ok: true, i, parts: B.zips.length, name: B.man.names[i], b64: B.zips[i].toString('base64') };
  }
  return opSend(g, input);
}

const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('acct: failed', { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.acctApi = onCall({ secrets: SECRETS, memory: '1GiB', timeoutSeconds: 300 }, wrap(api));
Object.defineProperty(exports, '_core', { enumerable: false, value: { api: wrap(api), build, cfgOf, gmFinish, mimeZip, loadBk, TOK, CFG, PART, MAX_PARTS } });
