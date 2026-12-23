'use strict';
// חיבור ווצאפ עצמי לעסק – "Embedded Signup" של Meta: כל עסק מחבר את המספר שלו למזכירה בלחיצה אחת.
// מבוסס על אותו דפוס אבטחה של חיבור Google (secretary-google.js): state חד־פעמי (נשמר כגיבוב, 10 דקות, קשור למשתמש ולעסק),
// דף אישור "לחבר את מספר X לעסק Y?" עם אסימון חד־פעמי לפני כל כתיבה, אסימון מוצפן לכל עסק, התראה לכל המנהלים, בלי סודות ביומן.
//
// הזרימה:
//   secWaEs {op:'start', mode:'coexist'|'new'} (מנהל העסק, או מנהל־על לעסק שבחר) → state ב-sec_waes/{sha256} → כתובת secWaEsPage?s=<state>
//   secWaEsPage (GET): דף עם ה-SDK של Meta וכפתור → FB.login (Embedded Signup) → הדפדפן שולח לאותה כתובת (POST) את code + waba + pnid.
//   POST (שלב א): state נמחק (שימוש אחד) → החלפת הקוד באסימון בשרת → בדיקה שהאסימון באמת מורשה ל-WABA ולמספר → המספר לא תפוס בעסק אחר
//                 → אסימון מוצפן לבקשת האישור (sec_waes/c_{sha}) ודף "לחבר את המספר לעסק?".
//   POST (שלב ב, אישור): אסימון האישור נמחק → רישום ה-webhook אצל Meta (ורישום המספר, אם חדש) → כתיבה בטרנזקציה: אסימון מוצפן ב-private/sec_wa_tok,
//                 sec_cfg/wa, sec_route/{pnid}, sec_waba/{waba} → הגשת סט התבניות (lib/wa-es.js) → דף "החיבור הושלם".
//   secWaEs: status (מצב + סטטוס תבניות), tplSync (קריאת סטטוסים מ-Meta והגשת תבניות חסרות), disconnect (ניתוק).
//
// אוספים: בשורש (שרת בלבד, חוקי Firestore סוגרים הכול): sec_waes/{sha256(state)} { biz, uid, sa, mode, t, exp }, sec_waes/c_{sha256(אסימון אישור)} { cf:true, … , box (מוצפן) },
//         sec_waba/{waba} { biz, t } – לאיתור העסק לפי אירוע webhook של תבנית. בתוך העסק: private/sec_wa_tok { box, at } (אף אחד מהאפליקציה),
//         sec_cfg/wa: pnid, num, link, waba, es { at, by, mode }, esTpl { שם: { st:'pend'|'ok'|'no', at } }.
// הגדרות: META_APP_ID, META_ES_CONFIG_ID, WA_ES_PAGE_URL (defineString), סודות WA_APP_SECRET (קיים), WA_TOK_KEY (חדש).
// כל מה שקשור לכללי Meta – (לא מאומת מול השירות האמיתי). בלי הגדרות – הודעה ברורה "לא הוגדר בשרת" ושום דבר אחר לא נפגע.

const { onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineSecret } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { inputObject, requireStaff } = require('./lib/roles');
const T = require('./lib/tenant');
const S = require('./lib/sec-sens');
const W = require('./lib/sec-wa');
const WE = require('./lib/wa-es');
const WT = require('./lib/wa-tok');
const C = require('./secretary')._core;
const WA = require('./secretary-wa')._core;
const { gate, logData, bad, deny, pre, wrap, hourKey } = C;

const WA_APP_SECRET = defineSecret('WA_APP_SECRET');
const sv = (s) => { try { return s.value() || ''; } catch (e) { return ''; } };
const elog = (by, who, act, extra) => Object.assign(logData(by, who, act, extra), { ch: 'wa' });
const BAD_LINK = 'הקישור לא תקין או שפג תוקפו. התחילו שוב מהאפליקציה.';
const NOT_SET = 'החיבור האוטומטי של ווצאפ עוד לא הוגדר בשרת. פנו למנהל המערכת.';
const FAIL_BODY = 'החיבור לא הושלם. התחילו שוב מהאפליקציה, ואם זה חוזר – פנו למנהל המערכת.';

// האם השרת מוגדר: מזהי Meta, כתובת הדף, סוד האפליקציה ומפתח ההצפנה (לפי אותם כללי חומר מפתח של sec-sens)
function configured() {
  const cfg = WE.cfgOf();
  let keyOk = true; try { S.material(WT.keyOf()); } catch (e) { keyOk = false; }
  return { ok: !!(cfg.appId && cfg.configId && WE.pageUrl() && sv(WA_APP_SECRET) && keyOk), cfg };
}

// =====================================================================================
// secWaEs – מנהל העסק (או מנהל־על לעסק שבחר): התחלת חיבור, מצב, סנכרון תבניות, ניתוק
// =====================================================================================
async function authz(request) {
  const w0 = await requireStaff(request, { feature: 'secretary' });
  if (w0.superadmin) {
    if (w0.biz.status !== 'active') throw deny('biz-suspended', 'החשבון מושהה – פנה לספק');
    return { who: w0, db: T.tdb(), sa: true };
  }
  const g = await gate(request, { consent: true }); // אותו שער כמו חיבור Google: מנהל העסק עם הסכמה בתוקף
  return { who: g.who, db: g.db, sa: false };
}
async function rateStart(db, uid, now) {
  const ref = db.doc('sec_cfg/waes_use'), h = hourKey(now);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const c = s.exists && s.get('c') && typeof s.get('c') === 'object' && s.get('c')[uid] ? s.get('c')[uid] : {};
    const n = c.h === h ? c.n || 0 : 0;
    if (n >= WE.CONNECT_HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי ניסיונות חיבור. נסו שוב בעוד שעה.', { reason: 'rate-limit' });
    tx.set(ref, { c: { [uid]: { h, n: n + 1 } } }, { merge: true });
  });
}
const rawOf = (snap) => (snap && snap.exists ? snap.data() || {} : {});
function statusOut(db, d, hasTok) {
  const cfg = WA.waCfgOf({ exists: true, data: () => d });
  const es = d.esTpl && typeof d.esTpl === 'object' ? d.esTpl : {};
  const tpls = WE.TEMPLATES.map((t) => {
    const x = es[t.name] && typeof es[t.name] === 'object' ? es[t.name] : null;
    return { name: t.name, label: t.label, st: x && ['ok', 'pend', 'no'].includes(x.st) ? x.st : '', at: x ? Number(x.at) || 0 : 0 };
  });
  return { connected: !!cfg.pnid, num: W.waShow(cfg.num || ''), link: cfg.link, waba: typeof d.waba === 'string' && !!d.waba, auto: !!(d.es && typeof d.es === 'object' && d.es.at), ownTok: hasTok, tpls,
    es: d.es && typeof d.es === 'object' ? { at: Number(d.es.at) || 0, mode: d.es.mode === 'coexist' ? 'coexist' : 'new' } : null };
}
async function syncTpl(db, bizId, now, d) {
  if (typeof d.waba !== 'string' || !d.waba) throw pre('no-waba', 'המספר לא חובר בחיבור האוטומטי, ולכן אי אפשר לעדכן תבניות מכאן');
  const token = await WT.tokFor(db, bizId, '');
  if (!token) throw pre('no-token', 'אין חיבור פעיל לווצאפ של העסק. אפשר לחבר מחדש.');
  const r = await WE.submitAll(WE.cfgOf(), token, d.waba);
  if (!r.list) throw new HttpsError('unavailable', 'הפנייה ל-Meta נכשלה. נסו שוב בעוד דקה.', { reason: 'wa-unavailable' });
  await WE.applyStatuses(db, r.list, now);
  return { sent: r.sent, failed: r.failed };
}
async function secWaEs(request) {
  const input = inputObject(request);
  const { who, db, sa } = await authz(request);
  const op = ['start', 'status', 'tplSync', 'disconnect'].includes(input.op) ? input.op : null;
  if (!op) throw bad('bad-op', 'פעולה לא מוכרת');
  const now = Date.now(), bizId = who.bizId;
  const ref = db.doc('sec_cfg/wa');
  if (op === 'status') {
    const [cs, ts] = await Promise.all([ref.get(), db.doc(WT.TOK_PATH).get()]);
    const out = Object.assign({ ok: true, configured: configured().ok, live: '' }, statusOut(db, rawOf(cs), ts.exists));
    if (out.connected && out.link === 'coexist' && ts.exists) { const tk = await WT.tokFor(db, bizId, ''); if (tk) out.live = await WE.coexLive(tk, WA.waCfgOf(cs).pnid); } // מצב אמיתי אצל Meta, קריאה בלבד
    return out;
  }
  if (op === 'start') {
    const mode = input.mode === 'coexist' ? 'coexist' : input.mode === 'new' ? 'new' : null;
    if (!mode) throw bad('bad-mode', 'המספר כבר באפליקציית WhatsApp Business, או מספר חדש');
    if (!configured().ok) throw pre('wa-es-not-configured', NOT_SET);
    await rateStart(db, who.uid, now);
    const st = WE.newState();
    const code = String(require('node:crypto').randomInt(0, 1000000)).padStart(6, '0'); // קוד אישור קצר: מוצג רק למי שהתחיל באפליקציה, ונדרש בדף האישור (נשמר רק גיבוב)
    await getFirestore().doc('sec_waes/' + st.hash).create({ biz: bizId, uid: who.uid, sa, mode, sh: st.hash, ch: WE.codeHash(st.hash, code), t: now, exp: now + WE.STATE_TTL });
    await db.collection('sec_log').doc().set(elog(who.uid, sa ? 'sa' : 'mgr', 'waEsStart', { note: mode }));
    return { ok: true, url: WE.pageUrl() + '?s=' + st.state, mode, code };
  }
  if (op === 'tplSync') {
    const d = rawOf(await ref.get());
    const r = await syncTpl(db, bizId, now, d);
    await db.collection('sec_log').doc().set(elog(who.uid, sa ? 'sa' : 'mgr', 'waEsTpl', { note: 'sync:' + r.sent + '/' + r.failed }));
    return Object.assign({ ok: true }, r, statusOut(db, rawOf(await ref.get()), true));
  }
  // disconnect: מנקים את המספר, הניתוב והאסימון. ההיסטוריה (sec_log, audit, הודעות שנקלטו, esTpl) נשארת
  const d = rawOf(await ref.get());
  const cfg = WA.waCfgOf({ exists: true, data: () => d });
  if (!cfg.pnid) throw pre('not-connected', 'אין מספר מחובר');
  const tokOld = await WT.tokFor(db, bizId, '');
  let unsub = false; // ביטול הרשמת ה-webhook אצל Meta רק אם אף עסק אחר לא משתמש ב-WABA הזה
  const b = getFirestore().batch();
  const rr = getFirestore().doc('sec_route/' + cfg.pnid);
  const rs = await rr.get();
  if (rs.exists && rs.get('biz') === bizId) b.delete(rr); // רק ניתוב של העסק הזה
  if (typeof d.waba === 'string' && d.waba) {
    const wr = getFirestore().doc('sec_waba/' + d.waba), ws = await wr.get();
    if (ws.exists && ws.get('biz') === bizId) b.delete(wr);
    unsub = !ws.exists || ws.get('biz') === bizId;
  }
  b.set(ref, { pnid: FieldValue.delete(), num: FieldValue.delete(), link: FieldValue.delete(), waba: FieldValue.delete(), es: FieldValue.delete() }, { merge: true });
  b.delete(db.doc(WT.TOK_PATH));
  b.set(db.collection('sec_log').doc(), elog(who.uid, sa ? 'sa' : 'mgr', 'waEsOff', { note: cfg.link || '' }));
  b.set(getFirestore().collection('b/' + bizId + '/audit').doc(), { by: who.uid, t: now, act: 'secWaEs', note: 'disconnect' });
  await b.commit();
  if (unsub && tokOld) { try { await WE.gcall('DELETE', d.waba + '/subscribed_apps', { token: tokOld }); } catch (e) { /* best-effort */ } }
  await WA.notifyMgrs(db, 'waesoff|' + now, 'ווצאפ נותק', 'מספר הווצאפ של העסק נותק מהמזכירה. אם לא ידוע לך על כך – אפשר לחבר מחדש בהגדרות המזכירה.', now).catch(() => {});
  return Object.assign({ ok: true }, statusOut(db, rawOf(await ref.get()), false), { configured: configured().ok });
}

// =====================================================================================
// secWaEsPage – הדף המתארח (GET) וקבלת התוצאה (POST). אותם כללים כמו secOAuthCb: state חד־פעמי, 10 דקות, קשור למנהל ולעסק
// =====================================================================================
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BASE_HEAD = (title) => '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(title) + '</title></head>'
  + '<body style="margin:0;background:#111;color:#eee;font-family:system-ui,sans-serif;padding:24px"><div style="max-width:480px;margin:auto;border:1px solid #c9a227;border-radius:14px;padding:18px">'
  + '<h1 style="color:#c9a227;font-size:1.25rem;margin:0 0 10px">' + esc(title) + '</h1>';
const SEC_HDR = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff' };
const BTN = 'style="display:block;width:100%;min-height:48px;margin:12px 0 0;border-radius:10px;font-size:1rem;font-family:inherit;cursor:pointer;';
function page(res, code, title, body, form) {
  res.status(code).set(Object.assign({}, SEC_HDR, { 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action " + (form ? "'self'" : "'none'") + "; frame-ancestors 'none'" }))
    .send(BASE_HEAD(title) + '<p style="line-height:1.6;margin:0">' + esc(body) + '</p>'
      + (form ? (form.biz ? '<p style="margin:12px 0 0;font-size:1.3rem;font-weight:700;color:#c9a227">העסק: ' + esc(form.biz) + '</p>' : '')
        + (form.err ? '<p style="margin:12px 0 0;color:#ff8a80;font-weight:700">' + esc(form.err) + '</p>' : '')
        + '<p style="line-height:1.6;margin:12px 0 0;color:#ccc">' + esc(form.note) + '</p><form method="post" action="' + esc(form.action) + '"><input type="hidden" name="tok" value="' + esc(form.tok) + '">'
        + (form.code ? '<label style="display:block;margin-top:12px">קוד אישור (מוצג באפליקציה)<input name="code" inputmode="numeric" autocomplete="off" maxlength="6" pattern="[0-9]{6}" style="display:block;width:100%;box-sizing:border-box;min-height:44px;margin-top:6px;font-size:1.2rem;direction:ltr;text-align:center"></label>' : '')
        + '<button name="ok" value="1" ' + BTN + 'background:#c9a227;color:#111;border:0;font-weight:700">' + esc(form.yes) + '</button>'
        + '<button name="ok" value="0" ' + BTN + 'background:transparent;color:#eee;border:1px solid #666">לא לחבר</button></form>' : '<p style="margin:14px 0 0;color:#aaa">אפשר לסגור את החלון ולחזור לאפליקציה.</p>')
      + '</div></body></html>');
}
// דף הפתיחה: קישור רגיל לחלון של Meta (זרימת הפניה, בלי SDK ובלי חלון קופץ). Meta מחזירה לאותה כתובת עם code ו-state.
// (16.12.2026: ב-SDK בדפדפן בטלפון Meta לא הציגה את מסכי ההרשמה, והחלפת הקוד נדחתה – redirect_uri לא תאם)
function signupPage(res, o) {
  res.status(200).set(Object.assign({}, SEC_HDR, { 'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }))
    .send(BASE_HEAD('חיבור ווצאפ לעסק') + '<p style="line-height:1.6;margin:0">' + esc(o.mode === 'coexist' ? 'מחברים מספר שכבר פועל באפליקציית WhatsApp Business, לעסק "' + o.bizName + '".' : 'מחברים מספר חדש ייעודי לעסק "' + o.bizName + '".')
      + '</p><p style="line-height:1.6;margin:10px 0 0;color:#ccc">לחצו על הכפתור וממשיכים במסכים של Meta. את התשלום ל-Meta מסדירים שם, ישירות מול Meta. בסוף תחזרו לכאן לאישור.</p>'
      + '<a id="go" href="' + esc(o.dialog) + '" ' + BTN.replace('display:block;', 'display:block;box-sizing:border-box;text-align:center;line-height:48px;text-decoration:none;') + 'background:#c9a227;color:#111;border:0;font-weight:700">התחברות עם Meta</a></div></body></html>');
}
const qp = (req, k) => { const v = req.query && req.query[k]; return typeof v === 'string' ? v : ''; };
function bodyOf(req) {
  let body = req.body;
  if ((!body || typeof body !== 'object' || Buffer.isBuffer(body) || !Object.keys(body).length) && Buffer.isBuffer(req.rawBody)) body = req.rawBody;
  if (typeof body === 'string' || Buffer.isBuffer(body)) body = String(body).length <= 8192 ? Object.fromEntries(new URLSearchParams(String(body))) : {};
  return body && typeof body === 'object' ? body : {};
}
const bizOk = (biz) => !!biz && biz.status === 'active' && !!biz.features && biz.features.secretary === true;
// עדיין מורשה לחבר: מנהל־על, או מנהל של העסק עם הסכמה בתוקף (עברו כמה דקות מאז שהתחיל)
async function stillOk(db, bizId, uid, sa) {
  if (sa) return (await getFirestore().doc('superadmins/' + uid).get()).exists ? { label: 'מנהל המערכת' } : null;
  const [adm, cs] = await Promise.all([db.doc('admins/' + uid).get(), db.doc('sec_cfg/main').get()]);
  const cfgM = C.cfgOf(cs, bizId);
  const me = cfgM.mgr[uid] && typeof cfgM.mgr[uid] === 'object' ? cfgM.mgr[uid] : {};
  if (!adm.exists || me.cv !== C.CONSENT_VER || (cfgM.mode === 'main' && cfgM.mainUid !== uid)) return null;
  return { label: (typeof adm.get('email') === 'string' && adm.get('email')) || (typeof me.nm === 'string' && me.nm) || 'מנהל העסק' };
}
const COEX_PART = 'Meta עוד לא סיימה לחבר את המספר, ולכן הודעות לא ייכנסו. באפליקציית WhatsApp Business בטלפון צריכה להגיע הודעה מ-Facebook: לוחצים בה על "התחברות" ומאשרים. אם אישרתם – חכו כמה דקות והתחילו שוב מהאפליקציה. אם לא הגיעה הודעה – פנו למנהל המערכת.';
const NO_MGR = { code: 403, title: 'אין הרשאה', body: 'רק מנהל של העסק יכול לחבר.' };
const inBiz = (biz, fn) => T.runInBiz({ bizId: biz.bizId, prefix: T.bizPrefix(biz), biz }, fn);

async function handleEs(req, res) {
  if (req.method === 'POST') {
    const f = bodyOf(req);
    return typeof f.tok === 'string' ? handleConfirm(f, res) : handlePrep(f, res);
  }
  if (req.method !== 'GET') return page(res, 405, 'לא נתמך', 'הכתובת הזו מיועדת לחיבור ווצאפ מהאפליקציה.');
  if (String(req.originalUrl || req.url || '').length > 2048) return page(res, 414, 'הקישור לא תקין', 'הקישור ארוך מדי.');
  // חזרה מ-Meta (זרימת הפניה): ?code=...&state=... או ?error=...&state=...
  if (!qp(req, 's') && qp(req, 'state')) return handlePrep({ s: qp(req, 'state'), code: qp(req, 'code'), waba: '', pnid: '', ev: qp(req, 'code') ? 'REDIRECT' : 'CANCEL' }, res, true);
  const state = qp(req, 's');
  if (!WE.STATE_RE.test(state)) { logger.warn('secretary-wa-es: page rejected', { reason: 'bad-state' }); return page(res, 400, 'הקישור לא תקין', BAD_LINK); }
  const { ok, cfg } = configured();
  if (!ok) return page(res, 503, 'לא הוגדר בשרת', NOT_SET);
  // בדיקה בלבד (בלי למחוק): ה-state נצרך רק בשלב קבלת התוצאה
  const s = await getFirestore().doc('sec_waes/' + WE.sha(state)).get();
  if (!s.exists || s.get('cf') || !(s.get('exp') > Date.now()) || typeof s.get('biz') !== 'string') return page(res, 400, 'הקישור לא תקין', BAD_LINK);
  const biz = await T.loadBiz(s.get('biz'));
  if (!bizOk(biz)) return page(res, 403, 'אין הרשאה', 'המזכירה לא פעילה בעסק.');
  const mode = s.get('mode') === 'coexist' ? 'coexist' : 'new';
  return signupPage(res, { mode, dialog: WE.dialogUrl(cfg, state, mode), bizName: (biz && biz.name) || biz.bizId });
}
// שלב א': קבלת התוצאה מהדפדפן
async function handlePrep(f, res, viaRedirect) {
  const state = typeof f.s === 'string' ? f.s : '', code = typeof f.code === 'string' ? f.code : '', waba = typeof f.waba === 'string' ? f.waba : '', pnid = typeof f.pnid === 'string' ? f.pnid : '';
  const ev = typeof f.ev === 'string' && /^[A-Z_]{1,60}$/.test(f.ev) ? f.ev : '';
  if (!WE.STATE_RE.test(state)) { logger.warn('secretary-wa-es: result rejected', { reason: 'bad-state' }); return page(res, 400, 'הקישור לא תקין', BAD_LINK); }
  const now = Date.now(), ref = getFirestore().doc('sec_waes/' + WE.sha(state));
  // שימוש אחד: נמחק לפני כל דבר אחר (גם אם ההמשך נכשל)
  const st = await getFirestore().runTransaction(async (tx) => { const s = await tx.get(ref); if (!s.exists) return null; tx.delete(ref); return s.data(); });
  if (!st || st.cf || !(st.exp > now) || typeof st.biz !== 'string' || typeof st.uid !== 'string') { logger.warn('secretary-wa-es: result rejected', { reason: st ? 'expired' : 'unknown-state' }); return page(res, 400, 'הקישור לא תקין', BAD_LINK); }
  const biz = await T.loadBiz(st.biz);
  if (!bizOk(biz)) return page(res, 403, 'אין הרשאה', 'המזכירה לא פעילה בעסק.');
  if (!configured().ok) return page(res, 503, 'לא הוגדר בשרת', NOT_SET);
  if (viaRedirect && !code) {
    await inBiz(biz, () => T.tdb().collection('sec_log').doc().set(elog(st.uid, st.sa ? 'sa' : 'mgr', 'waEsFail', { note: 'cancel' })));
    return page(res, 400, 'החיבור בוטל', 'החיבור לא הושלם במסכים של Meta. אפשר להתחיל שוב מהאפליקציה.');
  }
  if (!WE.CODE_RE.test(code) || (waba && !WE.ID_RE.test(waba)) || (pnid && !WE.ID_RE.test(pnid))) {
    await inBiz(biz, () => T.tdb().collection('sec_log').doc().set(elog(st.uid, st.sa ? 'sa' : 'mgr', 'waEsFail', { note: 'bad-input' })));
    return page(res, 400, 'החיבור לא הושלם', 'לא התקבלו כל הפרטים מ-Meta. התחילו שוב מהאפליקציה.');
  }
  if (!waba || !pnid) logger.info('secretary-wa-es: ids from token', { ev, waba: !!waba, pnid: !!pnid });
  const r = await inBiz(biz, () => prepConnect(st, { code, waba, pnid, ru: viaRedirect === true }, now, biz));
  return page(res, r.code, r.title, r.body, r.form);
}
const confirmForm = (tok, bizName, err) => ({ tok, action: '?', code: true, biz: bizName, err: err || '', yes: 'כן, לחבר לעסק "' + bizName + '"',
  note: 'אם לא ביקשת לחבר את המספר לעסק הזה – אל תאשר, ולחצו "לא לחבר". כל מנהלי העסק מקבלים הודעה על כל חיבור.' });
async function prepConnect(st, f, now, biz) {
  const db = T.tdb(), bizId = T.scope().bizId, by = st.sa ? 'sa' : 'mgr';
  if (!(await stillOk(db, bizId, st.uid, st.sa))) return NO_MGR;
  const { cfg } = configured(), secret = sv(WA_APP_SECRET);
  const fail = async (why, code, body) => {
    await db.collection('sec_log').doc().set(elog(st.uid, by, 'waEsFail', { note: why }));
    return { code: code || 400, title: 'החיבור לא הושלם', body: body || FAIL_BODY };
  };
  const token = await WE.exchangeCode(cfg, secret, f.code, f.ru ? WE.pageUrl() : '');
  if (!token) return fail('exchange');
  // לא סומכים על מה שהדפדפן שלח: האסימון חייב להיות מורשה ל-WABA, והמספר חייב להיות שייך לו
  // מה שחסר (בדו־קיום Meta לא תמיד שולחת את מזהה המספר) משלימים מ-Meta עצמה, ורק כשאין ספק: WABA אחד ומספר אחד
  const wabas = await WE.wabaTargets(cfg, secret, token);
  if (!wabas) return fail('waba-access');
  const waba = f.waba || (wabas.length === 1 ? wabas[0] : '');
  if (!waba) return fail(wabas.length ? 'waba-many' : 'waba-none', 400, wabas.length ? 'יש כמה חשבונות WhatsApp Business בהרשאה. התחילו שוב ובחרו בחלון של Meta רק את החשבון של העסק.' : FAIL_BODY);
  if (!wabas.includes(waba)) return fail('waba-access');
  const phones = await WE.wabaPhones(token, waba);
  if (!phones) return fail('phone-waba');
  const pnid = f.pnid || (phones.length === 1 ? phones[0] : '');
  if (!pnid) return fail(phones.length ? 'phone-many' : 'phone-none', 400, phones.length ? 'בחשבון WhatsApp Business יש כמה מספרים. פנו לתמיכה כדי לבחור את המספר.' : 'המספר עוד לא הופיע בחשבון ב-Meta. חכו דקה והתחילו שוב מהאפליקציה.');
  if (!phones.includes(pnid)) return fail('phone-waba');
  const info = await WE.phoneInfo(token, pnid);
  if (!info) return fail('phone');
  // 23.12.2026: החלון של Meta יכול להסתיים בלי שהמספר עבר לדו־קיום. אז לא נכנסות הודעות – לא מציגים "חובר" ולא נוגעים בחיבור הקיים
  if (st.mode === 'coexist' && info.part) return fail('coex-part', 409, COEX_PART);
  const [rs, ws] = await Promise.all([getFirestore().doc('sec_route/' + pnid).get(), getFirestore().doc('sec_waba/' + waba).get()]);
  if ((rs.exists && rs.get('biz') !== bizId) || (ws.exists && ws.get('biz') !== bizId)) return fail('taken', 409, 'המספר הזה כבר מחובר לעסק אחר.'); // בידוד: מספר אחד → עסק אחד
  const p = WE.newState(), path = 'sec_waes/c_' + p.hash;
  const box = S.seal(WT.keyOf(), bizId, path, { at: token, pin: st.mode === 'new' ? WE.newPin() : '' });
  await getFirestore().doc(path).create({ cf: true, biz: bizId, uid: st.uid, sa: !!st.sa, mode: st.mode === 'coexist' ? 'coexist' : 'new', waba, pnid, num: info.num, box, sh: typeof st.sh === 'string' ? st.sh : '', ch: typeof st.ch === 'string' ? st.ch : '', bn: (biz && biz.name) || bizId, tries: 0, t: now, exp: now + WE.STATE_TTL });
  const bizName = (biz && biz.name) || bizId;
  return { code: 200, title: 'אישור חיבור', body: 'לחבר את מספר הווצאפ ' + W.waShow(info.num) + (info.name ? ' (' + info.name + ')' : '') + ' לעסק "' + bizName + '"?',
    form: confirmForm(p.state, bizName) };
}
// שלב ב': אישור (POST מדף האישור). אסימון חד־פעמי, 10 דקות. "לא" – מבטלים ושום דבר לא נשמר
async function handleConfirm(f, res) {
  const tok = f.tok, yes = f.ok === '1';
  if (!WE.STATE_RE.test(tok) || !['0', '1'].includes(f.ok)) return page(res, 400, 'הבקשה לא תקינה', BAD_LINK);
  const now = Date.now(), path = 'sec_waes/c_' + WE.sha(tok), ref = getFirestore().doc(path);
  const code = typeof f.code === 'string' ? f.code.trim() : '';
  // "כן" דורש את קוד האישור שהוצג באפליקציה למי שהתחיל. קוד שגוי: עד 5 ניסיונות ואז הבקשה מתבטלת. "לא" – נמחק בלי קוד
  const st = await getFirestore().runTransaction(async (tx) => {
    const s = await tx.get(ref); if (!s.exists) return null;
    const d = s.data();
    if (d.cf !== true || !(d.exp > now)) { tx.delete(ref); return d; }
    if (yes && !(typeof d.ch === 'string' && typeof d.sh === 'string' && /^\d{6}$/.test(code) && WE.codeHash(d.sh, code) === d.ch)) {
      const n = (Number(d.tries) || 0) + 1;
      if (n >= WE.CODE_TRIES) tx.delete(ref); else tx.update(ref, { tries: n });
      return { wrong: true, left: WE.CODE_TRIES - n, bn: d.bn };
    }
    tx.delete(ref); return d;
  });
  if (st && st.wrong) return page(res, 400, 'קוד שגוי', st.left > 0 ? 'הקוד שהוזן שגוי.' : 'הקוד שגוי יותר מדי פעמים. התחילו שוב מהאפליקציה.', st.left > 0 ? confirmForm(tok, st.bn || '', 'קוד האישור שגוי. נשארו ' + st.left + ' ניסיונות.') : undefined);
  if (!st || st.cf !== true || !(st.exp > now) || typeof st.biz !== 'string' || typeof st.uid !== 'string') { logger.warn('secretary-wa-es: confirm rejected', { reason: st ? 'expired' : 'unknown' }); return page(res, 400, 'הבקשה לא תקינה', BAD_LINK); }
  const biz = await T.loadBiz(st.biz);
  if (!bizOk(biz)) return page(res, 403, 'אין הרשאה', 'המזכירה לא פעילה בעסק.');
  const r = await inBiz(biz, () => finishConnect(Object.assign({}, st, { path }), yes, now));
  return page(res, r.code, r.title, r.body);
}
async function finishConnect(st, yes, now) {
  const db = T.tdb(), bizId = T.scope().bizId, by = st.sa ? 'sa' : 'mgr';
  const o = S.open(WT.keyOf(), bizId, st.path, st.box);
  if (!o || typeof o.at !== 'string' || !o.at) return { code: 400, title: 'החיבור לא הושלם', body: BAD_LINK };
  if (!yes) {
    await db.collection('sec_log').doc().set(elog(st.uid, by, 'waEsNo', { note: 'confirm' }));
    return { code: 200, title: 'החיבור בוטל', body: 'שום דבר לא חובר.' };
  }
  const who = await stillOk(db, bizId, st.uid, st.sa);
  if (!who) return NO_MGR;
  const failP = async (why) => { await db.collection('sec_log').doc().set(elog(st.uid, by, 'waEsFail', { note: why })); return { code: 502, title: 'החיבור לא הושלם', body: FAIL_BODY }; };
  // בדיקת בידוד לפני כל פנייה ל-Meta (קריאה בלבד); הבדיקה הקובעת – בטרנזקציה בהמשך
  const [rs0, ws0] = await Promise.all([getFirestore().doc('sec_route/' + st.pnid).get(), getFirestore().doc('sec_waba/' + st.waba).get()]);
  if ((rs0.exists && rs0.get('biz') !== bizId) || (ws0.exists && ws0.get('biz') !== bizId)) return failP('taken');
  // רק אחרי אישור המנהל: רישום ה-webhook אצל Meta, ובמספר חדש – גם רישום המספר עם קוד אימות דו־שלבי אקראי
  if (!(await WE.subscribe(o.at, st.waba))) return failP('subscribe');
  if (st.mode === 'new' && !(await WE.registerPhone(o.at, st.pnid, o.pin || WE.newPin()))) return failP('register');
  const cref = db.doc('sec_cfg/wa'), rref = getFirestore().doc('sec_route/' + st.pnid), wref = getFirestore().doc('sec_waba/' + st.waba);
  const res = await getFirestore().runTransaction(async (tx) => {
    const [rs, ws, cs] = await Promise.all([tx.get(rref), tx.get(wref), tx.get(cref)]);
    if ((rs.exists && rs.get('biz') !== bizId) || (ws.exists && ws.get('biz') !== bizId)) return 'taken'; // בידוד – שוב, בטרנזקציה
    const cur = WA.waCfgOf(cs), old = rawOf(cs);
    const mgr = {};
    for (const [u, n] of Object.entries(cur.mgr)) if (typeof n === 'string' && W.waNum(n)) mgr[n] = u;
    let oldR = null, oldW = null;
    if (cur.pnid && cur.pnid !== st.pnid) { const x = getFirestore().doc('sec_route/' + cur.pnid); if ((await tx.get(x)).get('biz') === bizId) oldR = x; } // מספר שהוחלף – הניתוב הישן נמחק (רק אם הוא של העסק)
    if (typeof old.waba === 'string' && old.waba && old.waba !== st.waba) { const x = getFirestore().doc('sec_waba/' + old.waba); if ((await tx.get(x)).get('biz') === bizId) oldW = x; }
    tx.set(cref, { pnid: st.pnid, num: st.num, link: st.mode === 'coexist' ? 'coexist' : 'moved', waba: st.waba, es: { at: now, by: st.uid, mode: st.mode } }, { merge: true });
    tx.set(rref, { biz: bizId, mgr, upd: now });
    tx.set(wref, { biz: bizId, t: now });
    tx.set(db.doc(WT.TOK_PATH), { box: S.seal(WT.keyOf(), bizId, WT.TOK_PATH, { at: o.at, pin: o.pin || '' }), at: now }); // האסימון – מוצפן בלבד
    if (oldR) tx.delete(oldR);
    if (oldW) tx.delete(oldW);
    return 'ok';
  });
  if (res !== 'ok') return failP('taken');
  await db.collection('sec_log').doc().set(elog(st.uid, by, 'waEsOn', { note: st.mode }));
  await getFirestore().collection('b/' + bizId + '/audit').doc().set({ by: st.uid, t: now, act: 'secWaEs', note: 'connect:' + st.mode });
  await WA.notifyMgrs(db, 'waeson|' + now, 'חובר מספר ווצאפ', 'מספר הווצאפ ' + W.waShow(st.num) + ' חובר למזכירה של העסק, על ידי ' + who.label + '. אם לא ידוע לך על החיבור – אפשר לנתק בהגדרות המזכירה.', now).catch(() => {});
  // 22.12.2026 (מסך הוואטסאפ, mbx.js): מספר שנשאר גם בטלפון – מבקשים מ-Meta את אנשי הקשר ועד חצי שנה של היסטוריה (אפשר רק ב-24 השעות שאחרי החיבור)
  if (st.mode === 'coexist') try { const ok = await require('./mbx')._core.syncAsk(o.at, st.pnid); await db.doc('sec_cfg/mbx').set({ hs: { at: now, st: ok ? 'ask' : 'no' } }, { merge: true }); } catch (e) { /* אפשר לבקש שוב ממסך ההגדרות */ }
  // הגשת התבניות (נכשל? החיבור נשאר – אפשר "עדכן סטטוס תבניות" אחר כך)
  let tp = 'ok', tplOk = false;
  try {
    const r = await WE.submitAll(WE.cfgOf(), o.at, st.waba);
    if (r.list) await WE.applyStatuses(db, r.list, now);
    tp = r.list ? 'sent:' + r.sent + '/' + r.failed : 'list-fail';
    tplOk = !!r.list && !r.failed;
  } catch (e) { tp = 'error'; }
  await db.collection('sec_log').doc().set(elog(st.uid, by, 'waEsTpl', { note: tp })).catch(() => {});
  return { code: 200, title: 'החיבור הושלם', body: 'המספר ' + W.waShow(st.num) + ' חובר לעסק. ' + (tplOk ? 'התבניות הוגשו ל-Meta ומחכות לאישור, ואפשר לראות את הסטטוס באפליקציה.' : 'הגשת חלק מהתבניות ל-Meta לא הצליחה. אפשר לנסות שוב מהאפליקציה, בכפתור עדכון התבניות.') + ' אפשר לחזור לאפליקציה.' };
}

// =====================================================================================
// secWaTok – הארכה אוטומטית של האסימון של כל עסק (פעם ביום). אסימון של 60 יום מוחלף בחדש כשנשארו פחות מ-50 יום,
// כך שיש עשרות ניסיונות לפני שהוא פג. אם ההארכה לא מצליחה – התראה למנהלים 14, 7, 3 ויום אחד לפני, וכשפג.
// לא נוגעים בחיבור עצמו: האסימון החדש נשמר רק אם Meta אישרה שהוא תקף, של האפליקציה שלנו, ומורשה לאותו WABA.
// =====================================================================================
const DAY = 864e5, REFRESH_LEFT = 50 * DAY, WARN_DAYS = [1, 3, 7, 14];
function warnBucket(valid, exp, now) {
  if (!valid) return 0;
  if (!exp) return null;
  const left = Math.ceil((exp - now) / DAY);
  if (left <= 0) return 0;
  const d = WARN_DAYS.find((x) => left <= x);
  return d === undefined ? null : d;
}
async function tokBiz(biz, now, cfg, secret) {
  return inBiz(biz, async () => {
    const db = T.tdb(), bizId = biz.bizId, ref = db.doc(WT.TOK_PATH);
    const snap = await ref.get();
    if (!snap.exists) return { skip: 'none' };
    const box = snap.get('box'), boxJ = JSON.stringify(box), o = WT.open(bizId, box);
    if (!o || typeof o.at !== 'string' || !o.at) return { skip: 'open' };
    const wc = rawOf(await db.doc('sec_cfg/wa').get()), waba = typeof wc.waba === 'string' ? wc.waba : '';
    if (!waba) return { skip: 'no-waba' }; // בלי WABA ידוע אי אפשר לוודא שהאסימון החדש שייך לעסק – לא מאריכים
    const info = await WE.tokenInfo(cfg, secret, o.at);
    if (!info) return { err: 'info' }; // תקלה זמנית אצל Meta – מנסים שוב מחר, בלי התראה
    let exp = info.exp, out = { ok: 1 };
    if (info.valid && exp && exp - now < REFRESH_LEFT) {
      const nt = await WE.refreshToken(cfg, secret, o.at);
      const ni = nt ? await WE.tokenInfo(cfg, secret, nt) : null;
      if (ni && ni.strict && ni.wabas.includes(waba) && (ni.exp === 0 || ni.exp > exp)) {
        const saved = await getFirestore().runTransaction(async (tx) => {
          const c = await tx.get(ref);
          if (!c.exists || JSON.stringify(c.get('box')) !== boxJ) return false; // בינתיים חוברו מחדש או נותקו – לא דורסים
          tx.set(ref, { box: WT.seal(bizId, { at: nt, pin: o.pin || '' }), at: Number(c.get('at')) || now, rf: now, exp: ni.exp });
          return true;
        });
        await db.collection('sec_log').doc().set(elog('', 'auto', 'waTokRefresh', { note: saved ? 'ok:' + (ni.exp ? Math.round((ni.exp - now) / DAY) + 'd' : 'never') : 'race' }));
        return saved ? { refreshed: 1 } : { race: 1 };
      }
      out = { fail: 1 };
      await db.collection('sec_log').doc().set(elog('', 'auto', 'waTokRefresh', { note: 'fail' }));
    }
    const b = warnBucket(info.valid, exp, now);
    if (b !== null && b !== snap.get('wb') && bizOk(biz)) {
      // שלב ההתראה נרשם רק אם האסימון לא הוחלף בינתיים (ולא יוצרים מחדש מסמך שנמחק בניתוק)
      const mark = await getFirestore().runTransaction(async (tx) => {
        const c = await tx.get(ref);
        if (!c.exists || JSON.stringify(c.get('box')) !== boxJ) return false;
        tx.update(ref, { wb: b });
        return true;
      });
      if (!mark) return { race: 1 };
      const left = Math.max(0, Math.ceil((exp - now) / DAY));
      const title = b === 0 ? 'החיבור לווצאפ פג' : 'החיבור לווצאפ עומד לפוג';
      const when = left <= 1 ? 'עד מחר' : 'בעוד ' + left + ' ימים';
      const body = (b === 0 ? 'האישור של Meta לחיבור הווצאפ של העסק פג, והמזכירה לא יכולה לשלוח הודעות.' : 'האישור של Meta לחיבור הווצאפ של העסק יפוג ' + when + ', וההארכה האוטומטית לא הצליחה.')
        + ' כדי לחדש: המזכירה ← הגדרות ← ווצאפ ← "חבר וואטסאפ".';
      await WA.notifyMgrs(db, 'watok|' + (exp || 0) + '|' + b, title, body, now).catch(() => {});
      out.warn = b;
    }
    return out;
  });
}
async function runTok(opts) {
  const o = opts || {}, now = o.now || Date.now(), out = {};
  const { ok, cfg } = configured(), secret = sv(WA_APP_SECRET);
  if (!ok) return { skipped: 'not-configured' };
  const ids = new Set();
  for (const d of (await getFirestore().collection('sec_waba').get()).docs) { const b = d.get('biz'); if (typeof b === 'string' && b) ids.add(b); }
  const list = [...ids].sort(() => Math.random() - 0.5); // סדר מעורבב: עסק בסוף הרשימה לא נדחה כל יום
  for (const id of list) {
    try { const biz = await T.loadBiz(id); out[id] = biz ? await tokBiz(biz, now, cfg, secret) : { skip: 'biz' }; } catch (e) {
      logger.error('secWaTok: biz failed', { biz: id, name: e && e.name });
      out[id] = { error: 1 };
    }
  }
  return out;
}
const SECRETS = [WA_APP_SECRET, WT.WA_TOK_KEY];
exports.secWaEsPage = onRequest({ region: LEGACY_REGION, secrets: SECRETS, timeoutSeconds: 120, memory: '256MiB', maxInstances: 5 }, async (req, res) => {
  try { await handleEs(req, res); } catch (e) {
    logger.error('secretary-wa-es: page failed', { reason: (e && e.details && e.details.reason) || 'internal', name: e && e.name });
    if (!res.headersSent) page(res, 500, 'החיבור לא הושלם', 'אירעה שגיאה. התחילו שוב מהאפליקציה.');
  }
});
exports.secWaEs = onCall({ secrets: SECRETS, timeoutSeconds: 120 }, wrap('secWaEs', secWaEs));
exports.secWaTok = onSchedule({ region: LEGACY_REGION, schedule: 'every day 03:40', timeZone: 'Asia/Jerusalem', secrets: SECRETS, timeoutSeconds: 540, memory: '256MiB' }, async () => {
  const out = await runTok();
  if (Object.values(out).some((r) => r && (r.refreshed || r.fail || r.race || r.warn !== undefined || r.error || r.err))) logger.info('secWaTok', out);
});

Object.defineProperty(exports, '_core', { enumerable: false, value: { handleEs, runTok, warnBucket, prepConnect, finishConnect, configured, syncTpl, statusOut, call: { secWaEs: wrap('secWaEs', secWaEs) } } });
