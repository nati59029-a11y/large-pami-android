'use strict';
// ספיישל פרינט – "חבר Gmail" ושליחת מייל ללקוח (משימה 2026-11-29, שלב 4).
// משתמש בספריית ה-OAuth הקיימת (lib/sec-google.js) – בלי לגעת בזרימת המזכירה (secGoogle / secOAuthCb): בלי watch, בלי sec_mailroute, בלי מכסת תיבות, בלי היסטוריה.
//
// spGmail({ op:'status' })      → { ok, configured, gm:{ addr, st:'ok'|'expired', at } | null }          – מנהל העסק (admins), תוספת sp
// spGmail({ op:'connect' })     → { ok, url, scopes }  – קישור ל-Google: בדיוק gmail.send + openid + email, state חד־פעמי (10 דקות) + PKCE,
//                                 הגבלה: 10 ניסיונות לשעה למנהל. ב-sp_oauth/{sha256(state)} נשמר רק הגיבוב.
// spGmail({ op:'disconnect' })  → { ok, revoked }      – מחיקת האסימון וההגדרה; ביטול אצל Google רק אם החשבון לא משמש את המזכירה (acctInUse)
// spGmail({ op:'test' })        → { ok, sent, why? }   – מייל בדיקה לכתובת שחוברה בלבד (לא לכתובת אחרת), דרך Gmail בלבד
// spOAuthCb (onRequest, us-central1) – החזרה מ-Google (GET) → בדיקת state, החלפת הקוד, בדיקת ההרשאות (G.grantedSp: בדיוק send+openid+email; readonly/modify/אסורה – נדחה),
//   הכתובת מ-userinfo (רק מאומתת) → דף אישור "לחבר את <כתובת>…?" (POST עם אסימון חד־פעמי, 10 דקות) → האסימון מוצפן (G.seal, SEC_GOOGLE_KEY) ב-b/{bizId}/private/sp_gsend,
//   ו-spcfg/main.gm = { addr, st:'ok', at, by } (תצוגה בלבד). חיבור מחדש מחליף את הקודם (הקודם מבוטל אצל Google רק אם זו כתובת אחרת ולא בשימוש המזכירה).
//   כתובת החזרה: אותה כתובת של secOAuthCb עם spOAuthCb בסוף (GOOGLE_OAUTH_REDIRECT) – צריך להוסיף אותה ל-Authorized redirect URIs בקונסולת Google (שלב 10, באישור).
// spSend({ kind, l? | p? | c?, reqId, ch?:'mail'|'wa', op?:'send'|'text', t?, d? }) → { ok, st:'sent'|'fail'|'none'|'dup'|'text', via?, why?, wa?, mail?, fb? } – מנהל / עובד sp.
//   kind: use | load | void | adj (לפי l – רשומת יומן), low | exp (לפי p – כרטיסייה), rep | link | pl (לפי c – לקוח). void / adj / link / pl – מנהל בלבד.
//   בלי ch – לפי ערוץ הלקוח (ווצאפ אוטומטי עם גיבוי למייל, lib/sp-mail.js deliver); מצב "כבוי" – mail-off. ch:'mail' – מייל בלבד, גם כשהמצב כבוי.
//   op:'text' או ch:'wa' – לא שולח: מחזיר { st:'text', kind, subj, text, wa (מספר מהכרטיס, או ''), ch } לפתיחת wa.me בממשק. reqId לא נדרש.
//   pl: t = מפתח סוג ('' / חסר = כל החבילות), d = הנחה % (0–100). link: רק קישור פעיל (spLink make) – אחרת none/no-link.
//   הנמען תמיד מהכרטיס (אין שדה כתובת/טלפון בקלט). אותו reqId שוב – לא נשלח שוב (dup).
//   pdf (2.12.2026, דו"ח מהמחשב): base64 של קובץ PDF אחד – רק ב-kind:'rep' עם ch:'mail' (שליחה). %PDF בתחילת הקובץ, עד 4MB. מצורף למייל כ"דוח-<שם הלקוח>.pdf";
//   לא נשמר בשום מקום (לא ב-spm, לא ביומן). שגיאות: bad-pdf (לא PDF / base64 לא תקין), pdf-big (גדול מדי), bad-input (בסוג אחר).
// אוספים: b/{bizId}/private/sp_gsend { box, at } (אף אחד מהאפליקציה), spcfg/main.gm, spm (יומן בלי תוכן);
//   בשורש (שרת בלבד): sp_oauth/{sha256(state)} בקשת חיבור, sp_oauth/c_{sha256(אסימון האישור)} חיבור שממתין לאישור (האסימון מוצפן), sp_oauth/r_<bizId>_<uid> מונה ניסיונות.

const { onRequest, HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const G = require('./lib/sec-google');
const M = require('./lib/sp-mail');

const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const pre = (reason, msg) => new HttpsError('failed-precondition', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
const REQ_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const PDF_MAX = 4 * 1024 * 1024; // הקובץ אחרי פענוח. base64 ≈ 5.6MB – מתחת למגבלת הבקשה של onCall (10MB)
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
// pdf מהאפליקציה → Buffer, או HttpsError. לא נשמר ולא נרשם ביומן
function pdfOf(v) {
  if (typeof v !== 'string' || !v.length) throw bad('bad-pdf', 'קובץ ה-PDF לא תקין');
  if (v.length > Math.ceil(PDF_MAX / 3) * 4) throw bad('pdf-big', 'הדו״ח גדול מדי לשליחה במייל (עד 4MB). הורידו את ה-PDF ושלחו אותו ידנית.');
  if (v.length % 4 !== 0 || !B64_RE.test(v)) throw bad('bad-pdf', 'קובץ ה-PDF לא תקין');
  const buf = Buffer.from(v, 'base64');
  if (buf.length > PDF_MAX) throw bad('pdf-big', 'הדו״ח גדול מדי לשליחה במייל (עד 4MB). הורידו את ה-PDF ושלחו אותו ידנית.');
  if (buf.length < 8 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') throw bad('bad-pdf', 'הקובץ אינו PDF');
  return buf;
}
const SECRETS = [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET];
const keyOf = () => G.sv(G.SEC_GOOGLE_KEY);
const spGate = (request, o) => require('./sp')._core.gate(request, o);

// הגדרות OAuth: אותו Client כמו המזכירה, כתובת החזרה של spOAuthCb
function spCfg() {
  const c = G.oauthCfg();
  if (!/\/secOAuthCb$/.test(c.redirect)) throw pre('google-not-configured', 'החיבור ל-Google עוד לא הוגדר בשרת. פנו למנהל המערכת.');
  return Object.assign({}, c, { redirect: c.redirect.replace(/secOAuthCb$/, 'spOAuthCb') });
}
// מנהל אמיתי של העסק (מסמך admins) – מנהל־על בלי מסמך מנהל לא מחבר תיבה של עסק
async function mgrGate(request) {
  const g = await spGate(request, { mgr: true });
  if (!g.who.admin || !g.who.admin.exists) throw deny('not-manager', 'רק מנהל של העסק יכול לחבר Gmail');
  return g;
}
async function rateConnect(bizId, uid, now) {
  const fs = getFirestore(), ref = fs.doc('sp_oauth/r_' + bizId + '_' + uid), h = Math.floor(now / 3600e3);
  await fs.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const n = s.exists && s.get('h') === h ? Number(s.get('n')) || 0 : 0;
    if (n >= G.CONNECT_HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי ניסיונות חיבור. נסו שוב בעוד שעה.', { reason: 'rate-limit' });
    tx.set(ref, { h, n: n + 1 });
  });
}
// ביטול אצל Google רק כשהחשבון לא משמש חיבור אחר: המזכירה (תיבה / יומן, בכל עסק), ספיישל פרינט או החבילה לרו"ח (בעסק הזה).
// skip – החיבור שמנתקים עכשיו ({ sp: true } / { acct: true }); בביטול / כישלון של חיבור חדש – {} (בודקים גם חיבור קיים של אותו שירות).
// הנחה (לא מאומת): ביטול אסימון מבטל את כל ההרשאות של החשבון לאפליקציה
async function safeRevoke(db, bizId, addr, token, skip) {
  if (!addr || !token) return 'local';
  const inUse = await require('./secretary-google')._core.acctInUse(db, bizId, addr, skip || {}).catch(() => true);
  if (inUse) return 'shared';
  return (await G.revoke(G.urls(), token)) ? 'revoked' : 'local';
}
const log = (db, o) => db.collection('spm').doc().set(Object.assign({ c: '', to: '', via: 'gmail', ok: true, why: '' }, o));

// =====================================================================================
// spGmail – מנהל העסק
// =====================================================================================
async function spGmail(request) {
  const input = inputObject(request);
  const { who, db } = await mgrGate(request);
  for (const k of Object.keys(input)) if (k !== 'op') throw bad('bad-input', 'שדה לא מוכר');
  const op = ['status', 'connect', 'disconnect', 'test'].includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const now = Date.now();
  const cfgS = await db.doc('spcfg/main').get();
  const gm = M.gmOf(cfgS.exists ? cfgS.get('gm') : null);
  if (op === 'status') {
    let configured = true; try { spCfg(); G.urls(); } catch (e) { configured = false; }
    return { ok: true, configured, gm: gm ? { addr: gm.addr, st: gm.st, at: gm.at } : null };
  }
  if (op === 'connect') {
    const u = G.urls(), cfg = spCfg();
    await rateConnect(who.bizId, who.uid, now);
    const scopes = G.scopesFor('spsend');
    const st = G.newState(), pk = G.pkce();
    await getFirestore().doc('sp_oauth/' + st.hash).create({ biz: who.bizId, uid: who.uid, ver: pk.verifier, t: now, exp: now + G.STATE_TTL });
    return { ok: true, url: G.authUrl(u, { clientId: cfg.clientId, redirect: cfg.redirect, scopes, state: st.state, challenge: pk.challenge }), scopes };
  }
  if (op === 'disconnect') {
    let how = 'local';
    const s = await db.doc(M.TOK).get();
    if (s.exists) {
      try { const tok = G.open(keyOf(), who.bizId, M.TOK, s.get('box')); how = await safeRevoke(db, who.bizId, gm && gm.addr, tok && tok.rt, { sp: true }); } catch (e) { /* מוחקים אצלנו בכל מקרה */ }
    }
    const b = db.batch();
    b.delete(db.doc(M.TOK));
    b.set(db.doc('spcfg/main'), { gm: FieldValue.delete() }, { merge: true });
    b.set(db.collection('spm').doc(), { c: '', kind: 'gmOff', to: gm ? gm.addr : '', via: 'gmail', at: now, ok: true, why: how, by: who.uid });
    await b.commit();
    return { ok: true, revoked: how === 'revoked' };
  }
  // test – רק לכתובת שחוברה, רק דרך Gmail
  if (!gm || gm.st !== 'ok') throw pre('not-connected', gm ? 'החיבור ל-Gmail פג. צריך לחבר מחדש.' : 'Gmail לא מחובר');
  if (!(await M.takeRate(who.bizId, now))) throw new HttpsError('resource-exhausted', 'הגעתם למגבלת המיילים לשעה. נסו שוב מאוחר יותר.', { reason: 'rate' });
  const biz = cfgS.exists && cfgS.get('biz') && typeof cfgS.get('biz') === 'object' ? cfgS.get('biz') : {};
  const name = G.hdr(M.mailCfg(cfgS.exists ? cfgS.get('mail') : null).name || biz.name || '').slice(0, 60) || 'ספיישל פרינט';
  const text = 'זהו מייל בדיקה מספיישל פרינט.\nאם קיבלתם אותו – החיבור ל-Gmail עובד, ומיילים ללקוחות יישלחו מהכתובת הזו.';
  const r = await M.viaGmail(db, who.bizId, gm, { to: gm.addr, subj: 'בדיקת חיבור – ' + name, text, fromName: name }, now);
  await log(db, { kind: 'test', to: gm.addr, at: now, ok: r.ok, why: r.ok ? '' : r.why, by: who.uid });
  return Object.assign({ ok: true, sent: r.ok }, r.ok ? {} : { why: r.why });
}

// =====================================================================================
// spSend – שליחה בלחיצה ("לשאול") / שליחה חוזרת
// =====================================================================================
async function spSend(request) {
  const input = inputObject(request);
  const { who, db } = await spGate(request);
  for (const k of Object.keys(input)) if (!['kind', 'l', 'p', 'c', 'reqId', 'ch', 'op', 't', 'd', 'pdf'].includes(k)) throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 20));
  const kind = input.kind;
  const op = input.op === undefined ? 'send' : input.op;
  if (!['send', 'text'].includes(op)) throw bad('bad-op', 'פעולה לא מוכרת');
  if (input.ch !== undefined && !['mail', 'wa'].includes(input.ch)) throw bad('bad-ch', 'ערוץ לא תקין (mail / wa)');
  // ווצאפ ידני = wa.me בממשק: השרת רק מחזיר את הטקסט (גם ch:'wa' בלי op)
  const text = op === 'text' || input.ch === 'wa';
  if (!text && (typeof input.reqId !== 'string' || !REQ_RE.test(input.reqId))) throw bad('bad-req', 'מזהה פעולה (reqId) לא תקין');
  if (text && input.reqId !== undefined && (typeof input.reqId !== 'string' || !REQ_RE.test(input.reqId))) throw bad('bad-req', 'מזהה פעולה (reqId) לא תקין');
  const need = M.ACT.includes(kind) ? 'l' : kind === 'low' || kind === 'exp' ? 'p' : ['rep', 'link', 'pl'].includes(kind) ? 'c' : null;
  if (!need) throw bad('bad-kind', 'סוג הודעה לא מוכר');
  for (const k of ['l', 'p', 'c']) if ((k === need) !== (input[k] !== undefined)) throw bad('bad-input', 'חסר מזהה או שיש מזהה מיותר');
  if (typeof input[need] !== 'string' || !ID_RE.test(input[need])) throw bad('bad-id', 'מזהה לא תקין');
  // מחירון: t = מפתח סוג (רשות, '' = כל החבילות), d = הנחה באחוזים 0–100 (רשות). רק בסוג pl
  if (kind !== 'pl' && (input.t !== undefined || input.d !== undefined)) throw bad('bad-input', 'שדה לא מוכר לסוג הזה');
  if (input.t !== undefined && (typeof input.t !== 'string' || !/^[A-Za-z0-9_]{0,30}$/.test(input.t))) throw bad('bad-input', 'סוג חבילה לא תקין');
  if (input.d !== undefined && !(typeof input.d === 'number' && Number.isFinite(input.d) && input.d >= 0 && input.d <= 100)) throw bad('bad-input', 'הנחה לא תקינה (0–100)');
  // דו"ח PDF מצורף: רק דו"ח, רק שליחה במייל (לא טקסט / ווצאפ / ערוץ הלקוח)
  if (input.pdf !== undefined && (kind !== 'rep' || text || input.ch !== 'mail')) throw bad('bad-input', 'קובץ מצורף מותר רק בשליחת דו״ח במייל');
  const pdf = input.pdf === undefined ? null : pdfOf(input.pdf);
  if (['void', 'adj'].includes(kind) && who.role !== 'manager') // 29.11: מחירון וקישור – גם לעובד עם sp (החלטת המשתמש)
   throw deny('not-manager', 'הפעולה זמינה למנהל בלבד');
  const o = { bizId: who.bizId, kind, [need]: input[need], by: who.uid, now: Date.now() };
  if (kind === 'pl') Object.assign(o, { t: input.t || '', d: input.d || 0 });
  if (text) return Object.assign({ ok: true }, await M.textOf(db, o));
  // בלי ערוץ מפורש (טיוטת "לשאול" / שליחה חוזרת) – לפי ערוץ הלקוח, וכפוף למצב הכבוי. ch:'mail' – שליחה ידנית, גם כשהמצב האוטומטי כבוי
  const cs = await db.doc('spcfg/main').get();
  if (input.ch === undefined && M.KINDS.includes(kind) && M.mailCfg(cs.exists ? cs.get('mail') : null).modes[kind] === 'off') throw pre('mail-off', 'המייל לסוג הפעולה הזה כבוי בהגדרות המייל');
  const r = await M.deliver(db, Object.assign(o, { mid: 's_' + input.reqId, auto: false }, input.ch === 'mail' ? { ch: 'mail' } : {}, pdf ? { pdf } : {}));
  if (r.st === 'dup') return { ok: true, st: 'dup', dup: true };
  return Object.assign({ ok: true }, r);
}

// =====================================================================================
// spOAuthCb – החזרה מ-Google (GET) ודף האישור (POST)
// =====================================================================================
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(res, code, title, body, form) {
  res.status(code).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action " + (form ? "'self'" : "'none'") + "; frame-ancestors 'none'" })
    .send('<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' + esc(title) + '</title></head>'
      + '<body style="margin:0;background:#111;color:#eee;font-family:system-ui,sans-serif;padding:24px"><div style="max-width:480px;margin:auto;border:1px solid #c9a227;border-radius:14px;padding:18px">'
      + '<h1 style="color:#c9a227;font-size:1.25rem;margin:0 0 10px">' + esc(title) + '</h1><p style="line-height:1.6;margin:0">' + esc(body) + '</p>'
      + (form ? confirmForm(form) : '<p style="margin:14px 0 0;color:#aaa">אפשר לסגור את החלון ולחזור לאפליקציה.</p>') + '</div></body></html>');
}
function confirmForm(f) {
  const btn = 'style="display:block;width:100%;min-height:48px;margin:12px 0 0;border-radius:10px;font-size:1rem;font-family:inherit;cursor:pointer;';
  return '<p style="line-height:1.6;margin:12px 0 0;color:#ccc">' + esc(f.note) + '</p><form method="post" action="' + esc(f.action) + '">'
    + '<input type="hidden" name="tok" value="' + esc(f.tok) + '">'
    + '<button name="ok" value="1" ' + btn + 'background:#c9a227;color:#111;border:0;font-weight:700">' + esc(f.yes) + '</button>'
    + '<button name="ok" value="0" ' + btn + 'background:transparent;color:#eee;border:1px solid #666">לא לחבר</button></form>';
}
const qp = (req, k) => { const v = req.query && req.query[k]; return typeof v === 'string' ? v : ''; };
const BAD_LINK = 'הקישור לא תקין או שפג תוקפו. התחילו שוב מהאפליקציה.';
const NO_MGR = { code: 403, title: 'אין הרשאה', body: 'רק מנהל של העסק יכול לחבר.' };
const FAIL = (body) => ({ code: 400, title: 'החיבור לא הושלם', body });
// שימוש אחד: נמחק לפני כל דבר אחר (גם אם ההמשך נכשל)
async function takeOnce(path) {
  const ref = getFirestore().doc(path);
  return getFirestore().runTransaction(async (tx) => { const s = await tx.get(ref); if (!s.exists) return null; tx.delete(ref); return s.data(); });
}
async function bizOk(bizId) {
  const biz = await T.loadBiz(bizId);
  return biz && biz.status === 'active' && biz.features && biz.features.sp === true && T.bizPrefix(biz) ? biz : null;
}
// חבילה לרו"ח (שלב 4א, 20.12.2026): אותה זרימה עם k:'acct' – בכל עסק פעיל (גם לארג' פעמי legacy), בלי תוספת sp. השמירה – acct.js (gmFinish)
async function acctBizOk(bizId) {
  const biz = await T.loadBiz(bizId);
  return biz && biz.status === 'active' ? biz : null;
}
const okBiz = (st) => (st.k === 'acct' ? acctBizOk(st.biz) : bizOk(st.biz));
const OFF_TXT = (st) => (st.k === 'acct' ? 'העסק לא פעיל.' : 'ספיישל פרינט לא פעיל בעסק.');
const inBiz = (biz, fn) => T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, fn);
const stillMgr = async (db, uid) => (await db.doc('admins/' + uid).get()).exists;

async function handleCb(req, res) {
  if (req.method === 'POST') return handleConfirm(req, res);
  if (req.method !== 'GET') return page(res, 405, 'לא נתמך', 'הכתובת הזו מקבלת רק חזרה מ-Google.');
  if (String(req.originalUrl || req.url || '').length > 4096) return page(res, 414, 'הקישור לא תקין', 'הקישור ארוך מדי.');
  const state = qp(req, 'state'), code = qp(req, 'code'), error = qp(req, 'error');
  if (!G.STATE_RE.test(state)) { logger.warn('sp-google: callback rejected', { reason: 'bad-state' }); return page(res, 400, 'הקישור לא תקין', BAD_LINK); }
  const now = Date.now();
  const st = await takeOnce('sp_oauth/' + G.sha(state));
  if (!st || st.cf || !(st.exp > now) || typeof st.biz !== 'string' || typeof st.uid !== 'string') { logger.warn('sp-google: callback rejected', { reason: st ? 'expired' : 'unknown-state' }); return page(res, 400, 'הקישור לא תקין', BAD_LINK); }
  const biz = await okBiz(st);
  if (!biz) return page(res, 403, 'אין הרשאה', OFF_TXT(st));
  if (error) return page(res, 200, 'החיבור בוטל', 'לא ניתנה הרשאה, ושום דבר לא חובר.');
  if (!code || code.length > 2048 || !/^[\x21-\x7e]+$/.test(code)) return page(res, 400, 'הקישור לא תקין', 'חסר קוד הרשאה. התחילו שוב מהאפליקציה.');
  const r = await inBiz(biz, () => prepConnect(st, code, now, biz));
  return page(res, r.code, r.title, r.body, r.form);
}
// שלב א': בדיקת הקוד, ההרשאות והכתובת – עוד לא מחברים. האסימון נשמר מוצפן לבקשת האישור (10 דקות, שימוש אחד)
async function prepConnect(st, code, now, biz) {
  const db = T.tdb(), bizId = T.scope().bizId;
  if (!(await stillMgr(db, st.uid))) return NO_MGR;
  const u = G.urls(), cfg = spCfg();
  let tk;
  try { tk = await G.exchange(u, cfg, code, st.ver); } catch (e) { return FAIL('Google לא אישרה את הקוד. התחילו שוב מהאפליקציה.'); }
  const gr = G.grantedSp(tk.scope);
  const addr = await G.userEmail(u, tk.at).catch(() => '');
  if (!gr.ok || !tk.rt || !addr) {
    await safeRevoke(db, bizId, addr, tk.rt || tk.at).catch(() => {});
    logger.warn('sp-google: connect rejected', { reason: !gr.ok ? gr.why : !tk.rt ? 'no-refresh' : 'no-addr' });
    return FAIL(!gr.ok ? 'יש לאשר רק את הרשאת השליחה (ובלי לבטל אותה). התחילו שוב מהאפליקציה.' : !tk.rt ? 'Google לא החזירה הרשאה קבועה. התחילו שוב מהאפליקציה.' : 'לא התקבלה כתובת מייל מאומתת מ-Google.');
  }
  const p = G.newState(), path = 'sp_oauth/c_' + p.hash;
  await getFirestore().doc(path).create(Object.assign({ cf: true, biz: bizId, uid: st.uid, addr, box: G.seal(keyOf(), bizId, path, { rt: tk.rt }), t: now, exp: now + G.STATE_TTL }, st.k === 'acct' ? { k: 'acct' } : {}));
  const bizName = (biz && biz.name) || bizId;
  if (st.k === 'acct') return { code: 200, title: 'אישור חיבור', body: 'לחבר את ' + addr + ' לשליחת החבילה לרו"ח של "' + bizName + '"?',
    form: { tok: p.state, action: cfg.redirect, yes: 'כן, לחבר', note: 'המערכת תוכל רק לשלוח מיילים מהכתובת הזו (לא לקרוא אותם), ורק כשמנהל לוחץ "שלח". אם לא ביקשת לחבר – לחצו "לא לחבר". כל מנהלי העסק מקבלים הודעה על החיבור.' } };
  return { code: 200, title: 'אישור חיבור', body: 'לחבר את ' + addr + ' לשליחת מיילים ללקוחות של "' + bizName + '"?',
    form: { tok: p.state, action: cfg.redirect, yes: 'כן, לחבר', note: 'המערכת תוכל רק לשלוח מיילים מהכתובת הזו (לא לקרוא אותם). אם לא ביקשת לחבר – לחצו "לא לחבר". כל מנהלי העסק מקבלים הודעה על החיבור.' } };
}
async function handleConfirm(req, res) {
  let body = req.body;
  if ((!body || typeof body !== 'object' || Buffer.isBuffer(body) || !Object.keys(body).length) && Buffer.isBuffer(req.rawBody)) body = req.rawBody;
  if (typeof body === 'string' || Buffer.isBuffer(body)) body = String(body).length <= 2048 ? Object.fromEntries(new URLSearchParams(String(body))) : {};
  if (!body || typeof body !== 'object') body = {};
  const tok = typeof body.tok === 'string' ? body.tok : '';
  if (!G.STATE_RE.test(tok) || !['0', '1'].includes(body.ok)) return page(res, 400, 'הבקשה לא תקינה', BAD_LINK);
  const now = Date.now(), path = 'sp_oauth/c_' + G.sha(tok);
  const st = await takeOnce(path);
  if (!st || st.cf !== true || !(st.exp > now) || typeof st.biz !== 'string' || typeof st.uid !== 'string') { logger.warn('sp-google: confirm rejected', { reason: st ? 'expired' : 'unknown' }); return page(res, 400, 'הבקשה לא תקינה', BAD_LINK); }
  const biz = await okBiz(st);
  if (!biz) return page(res, 403, 'אין הרשאה', OFF_TXT(st));
  const r = await inBiz(biz, () => finishConnect(Object.assign({}, st, { path }), body.ok === '1', now));
  return page(res, r.code, r.title, r.body);
}
async function finishConnect(st, yes, now) {
  const db = T.tdb(), bizId = T.scope().bizId;
  const tok = G.open(keyOf(), bizId, st.path, st.box);
  if (!tok || typeof tok.rt !== 'string') return FAIL(BAD_LINK);
  if (!yes) { await safeRevoke(db, bizId, st.addr, tok.rt).catch(() => {}); return { code: 200, title: 'החיבור בוטל', body: 'שום דבר לא חובר.' }; }
  if (!(await stillMgr(db, st.uid))) return NO_MGR;
  const u = G.urls(), cfg = spCfg();
  const addr = await G.userEmail(u, await G.refresh(u, cfg, tok.rt)).catch(() => '');
  if (!addr || addr !== st.addr) { await safeRevoke(db, bizId, st.addr, tok.rt).catch(() => {}); return FAIL('לא התקבלה כתובת התיבה.'); }
  if (st.k === 'acct') return require('./acct')._core.gmFinish(db, bizId, st, tok.rt, addr, now);
  // חיבור קודם: מוחלף. ביטול אצל Google – רק לכתובת אחרת (אותו חשבון – הביטול היה מבטל גם את החיבור החדש)
  const old = await db.doc(M.TOK).get();
  const cfgS = await db.doc('spcfg/main').get();
  const oldGm = M.gmOf(cfgS.exists ? cfgS.get('gm') : null);
  if (old.exists && oldGm && oldGm.addr !== addr) {
    try { const ot = G.open(keyOf(), bizId, M.TOK, old.get('box')); await safeRevoke(db, bizId, oldGm.addr, ot && ot.rt, { sp: true }); } catch (e) { /* */ }
  }
  const b = db.batch();
  b.set(db.doc(M.TOK), { box: G.seal(keyOf(), bizId, M.TOK, { rt: tok.rt, scope: G.SP_SCOPES.slice() }), at: now });
  b.set(db.doc('spcfg/main'), { gm: { addr, st: 'ok', at: now, by: st.uid } }, { merge: true });
  b.set(db.collection('spm').doc(), { c: '', kind: 'gmOn', to: addr, via: 'gmail', at: now, ok: true, why: oldGm ? 'replace' : '', by: st.uid });
  await b.commit();
  // spcfg/main.gm נכתב ב-merge – שדה exp ישן (מחיבור שפג) נמחק
  await db.doc('spcfg/main').update({ 'gm.exp': FieldValue.delete() }).catch(() => {});
  await M.notify(db, { id: 'gmon', title: 'חובר Gmail לספיישל פרינט', body: 'מיילים ללקוחות יישלחו מ-' + addr + '. אם לא ידוע לך על החיבור – אפשר לנתק בהגדרות המייל.' });
  return { code: 200, title: 'Gmail חובר', body: 'מיילים ללקוחות יישלחו מ-' + addr + ' לפי הגדרות המייל של העסק.' };
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`sp-google: ${name} failed`, { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.spGmail = onCall({ secrets: SECRETS }, wrap('spGmail', spGmail));
exports.spSend = onCall({ secrets: M.SECRETS }, wrap('spSend', spSend));
exports.spOAuthCb = onRequest({ region: LEGACY_REGION, secrets: SECRETS, timeoutSeconds: 60, memory: '256MiB', maxInstances: 3 }, async (req, res) => {
  try { await handleCb(req, res); } catch (e) {
    logger.error('sp-google: callback failed', { reason: (e && e.details && e.details.reason) || 'internal', name: e && e.name });
    if (!res.headersSent) page(res, 500, 'החיבור לא הושלם', 'אירעה שגיאה. התחילו שוב מהאפליקציה.');
  }
});

Object.defineProperty(exports, '_core', { enumerable: false, value: {
  handleCb, prepConnect, finishConnect, spCfg, safeRevoke,
  call: { spGmail: wrap('spGmail', spGmail), spSend: wrap('spSend', spSend) },
} });
