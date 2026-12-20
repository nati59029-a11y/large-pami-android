'use strict';
// שעון נוכחות (שלב 3, 19.12.2026; החלטות בעל המוצר 12, 20–25). תוספת 'clock' – סטנדרטית: בעל העסק מדליק ומכבה לבד (setOwnFeatures).
// רק בעסק במבנה b/{bizId} (לארג' פעמי במצב legacy – לא נתמך: legacy). כל כתיבה – רק כאן (השרת). הכללים: clk / clkreq – קריאה למנהל,
// ועובד רק את שלו (who); clkemp / clkcfg – סגורים לגמרי (רק השרת).
//
// אוספים (בתוך העסק, T.tdb()):
//   clk/{uid}_{in}   – דיווח: { who, name, in, out: null|זמן, day 'YYYY-MM-DD' (שעון ישראל, יום הכניסה), br: סניף|null, src: 'ph'|'gps'|'tab'|'fix'|'mgr',
//                      by, dev?, loc?: { m (מרחק במטרים), acc }, brk: [{ s, e: null|זמן }], fix?: [{ in, out, brk?, by, at, note, req? }] }
//                      דיווח לא נמחק. תיקון (אישור בקשה / עריכת מנהל) – הערכים הקודמים נשמרים ב-fix (מי, מתי, למה).
//   clkreq/{id}      – בקשת תיקון של עובד: { who, name, rid: null|דיווח, day, in, out: null|זמן, note, st: 'wait'|'ok'|'no', at, ansBy?, ansAt?, ansNote? }
//   clkemp/{uid}     – הגדרות עובד (בעל העסק קובע): { on, m: { ph, gps, tab }, k: טביעת הקוד|null, kAt, upd, by }
//   clkcfg/main      – { wk: 5|6, std, ot1, r1, r2, wkh, rest, rd, rS, rE, rr, hol: ['YYYY-MM-DD'], pts: { br: { lat, lng } } } (lib/clock-core.js cfgOf)
//   clkcfg/k_{טביעה} – אינדקס הפוך קוד → { uid } (ייחודיות הקוד בעסק + חיפוש בקריאה אחת). clkcfg/f_d_{dev} / f_u_{uid}, clkcfg/f_biz – מוני קודים שגויים.
//
// קוד אישי לטאבלט: 4–6 ספרות. נשמרת רק טביעה – HMAC-SHA256 במפתח שנגזר (HKDF, salt נפרד מהקופה) מהסוד CARD_ENC_KEY, לכל עסק מפתח אחר
//   (כמו lib/pos-ecode.js). הקוד עצמו לא נשמר. ניסיונות שגויים: אותה נעילה מדורגת כמו בקופה (EC.DEV למכשיר המנהל, EC.BIZ לכל העסק).
//
// מיקום: הטלפון שולח קואורדינטות, והשרת מחשב את המרחק מנקודת הסניף (עד 100 מטר). זו לא הגנה מפני זיוף GPS (אפליקציית מיקום מזויף
//   בטלפון של העובד תעבור) – היא מונעת טעויות ודיווח "מהבית" בלי כוונה. המרחק נשמר בדיווח (loc.m) לבדיקה של המנהל.
//
// clkApi({ op, ... }):
//   me                                   – כל משתמש: ההגדרות שלו, המצב (out/in/brk), הדיווח הפתוח והדיווחים של היום.
//   punch { act, lat?, lng?, acc?, br? } – דיווח עצמי (act: in / out / bs = יציאה להפסקה / be = חזרה מהפסקה). רק אם השעון פעיל לעובד,
//                                          ובטלפון (ph) או טלפון עם מיקום (gps). gps בלי ph – חובה מיקום בטווח. אין uid בקלט – רק המתחבר עצמו.
//   tabWho { code, br, dev? }            – מצב טאבלט (מנהל מחובר במכשיר): מי בעל הקוד ומה אפשר לדווח. קוד שגוי נספר.
//   tab { code, act, br, dev? }          – דיווח מהטאבלט של סניף br בשם בעל הקוד (רק עובד שמותר לו tab). קוד שגוי נספר.
//   tabExit { code, dev? }               – יציאה ממצב טאבלט: רק הקוד האישי של המנהל המחובר. קוד שגוי נספר.
//   list { from, to, uid? }              – דיווחים בטווח (עד 62 יום). עובד – רק שלו (uid אחר נדחה).
//   rep { m: 'YYYY-MM', uid? }           – דוח חודשי (ימים, כניסה/יציאה, הפסקות, נטו, שעות נוספות). עובד – רק שלו.
//   req { rid?, day, in, out?, note }    – עובד מבקש תיקון לדיווח שלו (או דיווח חסר). out ריק = בלי יציאה.
//   reqs                                 – מנהל: בקשות שממתינות. עובד: הבקשות שלו (אחרונות).
//   ans { id, ok, note? }                – מנהל: אישור (התיקון נכנס לדיווח, הקודם נשמר ב-fix) / דחייה.
//   edit { id?, uid?, day, in, out?, note } – מנהל: תיקון ישיר של דיווח (id) או הוספת דיווח חסר לעובד (uid).
//   emps                                 – מנהל: העובדים וההגדרות שלהם (בלי הטביעה – רק hasCode).
//   setEmp { uid, on?, m?, code? }        – מנהל: שעון פעיל, אופני דיווח, קוד אישי (null = מחיקת הקוד).
//   cfg / setCfg { wk?, std?, ot1?, r1?, r2?, wkh?, rest?, rd?, rS?, rE?, rr?, hol? } / setPt { br, lat, lng } | { br, del: true } – מנהל: הגדרות, נקודת סניף.
// שגיאות (details.reason): legacy, feature-off, bad-op, bad-field, bad-act, bad-input, bad-time, bad-code, weak-code, code-taken, code-locked,
//   no-code, not-manager, not-on, mode, no-point, far, no-loc, state, no-rec, not-own, no-req, done, too-many, no-user, bad-br, bad-cfg, overlap.
// dev – מזהה הטאבלט (אקראי, נשמר במכשיר): מונה הקודים השגויים לכל טאבלט בנפרד (clkcfg/f_d_{dev}); בלעדיו – לפי המנהל המחובר.

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { getFirestore } = require('firebase-admin/firestore');
const logger = require('firebase-functions/logger');
const { onCall } = require('./lib/region');
const { requireStaff, inputObject } = require('./lib/roles');
const T = require('./lib/tenant');
const CC = require('./lib/clock-core');
const EC = require('./lib/pos-ecode');
const CARD = require('./lib/card');

const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
const pre = (reason, msg) => new HttpsError('failed-precondition', msg, { reason });
const nf = (reason, msg) => new HttpsError('not-found', msg, { reason });
const str = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const REC_RE = /^[A-Za-z0-9_-]{1,128}_[0-9]{13}$/;
const REQ_RE = /^[A-Za-z0-9]{1,40}$/;
const BR_RE = /^[a-z0-9_]{2,20}$/;
const ACT_N = { in: 'כניסה', out: 'יציאה', bs: 'יציאה להפסקה', be: 'חזרה מהפסקה' };
const RANGE_MAX = 62 * 24 * 3600 * 1000;
const MAX_WAIT = 20; // בקשות תיקון שממתינות לעובד
function onlyKeys(o, keys) { for (const k of Object.keys(o)) if (!keys.includes(k)) throw bad('bad-field', 'שדה לא מוכר: ' + String(k).slice(0, 30)); }

// ---------- שער ----------
async function gate(request) {
  const who = await requireStaff(request);
  if (!who.prefix) throw pre('legacy', 'שעון הנוכחות זמין רק בעסק במבנה החדש');
  if (!who.superadmin) T.requireFeature(who.biz, 'clock');
  return { who, db: T.tdb(), mgr: who.role === 'manager' };
}
const mgrOnly = (g) => { if (!g.mgr) throw deny('not-manager', 'הפעולה זמינה למנהל בלבד'); };

// סניפים של העסק (org.branches). בלי סניפים – 'main' (העסק כולו)
async function brIds(bizId) {
  const s = await getFirestore().doc('b/' + bizId).get();
  const org = s.exists && s.get('org') && typeof s.get('org') === 'object' ? s.get('org') : {};
  const L = (Array.isArray(org.branches) ? org.branches : []).filter((b) => b && typeof b.id === 'string' && BR_RE.test(b.id) && b.on !== false).map((b) => ({ id: b.id, name: str(b.name, 60) || b.id }));
  return L.length ? L : [{ id: 'main', name: 'העסק' }];
}
// עובד פעיל או מנהל של העסק → שם (או null)
async function nameOf(db, uid) {
  const [s, a] = await db.getAll(db.doc('staff/' + uid), db.doc('admins/' + uid));
  if (s.exists && s.get('active') === true) return str(s.get('name'), 60) || 'עובד';
  if (a.exists) return (s.exists && str(s.get('name'), 60)) || str(a.get('name'), 60) || str(a.get('email'), 200).split('@')[0].slice(0, 60) || 'מנהל';
  return null;
}
async function staffAll(db) {
  const [st, ad] = await Promise.all([db.collection('staff').where('active', '==', true).limit(300).get(), db.collection('admins').limit(50).get()]);
  const out = new Map();
  for (const d of st.docs) out.set(d.id, { uid: d.id, name: str(d.get('name'), 60) || 'עובד', mgr: false });
  for (const d of ad.docs) {
    const o = out.get(d.id);
    if (o) o.mgr = true; else out.set(d.id, { uid: d.id, name: str(d.get('name'), 60) || str(d.get('email'), 200).split('@')[0].slice(0, 60) || 'מנהל', mgr: true });
  }
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
const empOf = (d) => {
  const x = d && typeof d === 'object' ? d : {};
  const m = x.m && typeof x.m === 'object' ? x.m : {};
  return { on: x.on === true, m: { ph: m.ph === true, gps: m.gps === true, tab: m.tab === true }, hasCode: typeof x.k === 'string' && x.k.length === 64 };
};
const pub = (id, d) => ({ id, who: d.who, name: d.name || '', in: d.in, out: Number.isInteger(d.out) ? d.out : null, day: d.day, br: d.br || null, src: d.src || '',
  brk: Array.isArray(d.brk) ? d.brk.map((b) => ({ s: b.s, e: Number.isInteger(b.e) ? b.e : null })) : [], loc: d.loc || null, fix: Array.isArray(d.fix) ? d.fix : [] });

// ---------- קוד אישי ----------
const SALT = Buffer.from('large-pami/clock-code/v1', 'utf8');
function codeKey(bizId, code, secret) {
  if (typeof code !== 'string' || !CC.CODE_RE.test(code)) throw bad('bad-code', 'הקוד – 4 עד 6 ספרות');
  const key = Buffer.from(crypto.hkdfSync('sha256', CARD.material(secret === undefined ? EC.KEY.value() : secret), SALT, Buffer.from('biz:' + bizId, 'utf8'), 32));
  return crypto.createHmac('sha256', key).update('clk:' + code, 'utf8').digest('hex');
}
// ניסיון קוד בתוך טרנזקציה. check() → uid | null. → { uid } | { f: { why: 'code-locked', wait, biz } | { why: 'bad-code', left } }
// המונה – לפי מזהה הטאבלט (dev, מקומי במכשיר), ובלעדיו לפי המנהל המחובר. נעילת כל העסק – רק בסף גבוה יותר (BIZ_LK), כדי שטאבלט אחד
//   לא ינעל את כל הסניפים. בנעילה – התראה למנהלים (alertLock, אחרי הטרנזקציה).
const DEV_RE = /^[A-Za-z0-9_-]{8,40}$/;
const BIZ_LK = Object.freeze(Object.assign({}, EC.BIZ, { max: 50 }));
async function guardTx(tx, db, by, now, check, dev) {
  const uRef = db.doc(dev ? 'clkcfg/f_d_' + dev : 'clkcfg/f_u_' + by), bRef = db.doc('clkcfg/f_biz');
  const [u, b] = [await tx.get(uRef), await tx.get(bRef)];
  const ur = u.exists ? u.data() : null, br = b.exists ? b.data() : null;
  const lu = EC.lockState(ur, now), lb = EC.lockState(br, now);
  if (lu.locked || lb.locked) return { f: { why: 'code-locked', wait: Math.max(lu.wait, lb.wait), biz: lb.locked } };
  const uid = await check();
  if (uid) return { uid };
  const nu = EC.afterFail(ur, now, EC.DEV), nb = EC.afterFail(br, now, BIZ_LK);
  const row = (x) => ({ n: x.n, w: x.w, lv: x.lv, lockUntil: x.lockUntil, lastLock: x.lastLock, upd: now });
  tx.set(uRef, Object.assign(row(nu), { uid: by, dev: dev || null }));
  tx.set(bRef, row(nb));
  return { f: nu.lock || nb.lock ? { why: 'code-locked', wait: Math.max(nu.lock ? nu.dur : 0, nb.lock ? nb.dur : 0), biz: nb.lock, nw: true } : { why: 'bad-code', left: nu.left } };
}
const devOf = (input) => {
  if (input.dev == null) return null;
  if (typeof input.dev !== 'string' || !DEV_RE.test(input.dev)) throw bad('bad-input', 'מזהה מכשיר לא תקין');
  return input.dev;
};
// התראה למנהלים כשהשעון ננעל (נעילה חדשה בלבד). כשל בשליחה לא מפיל את הבקשה
const O = { send: null };
async function alertLock(g, f, input) {
  if (!f || !f.nw) return;
  try {
    const DR = require('./daily-rep')._core;
    const s = await g.db.collection('admins').limit(50).get();
    const br = typeof input.br === 'string' ? input.br : '';
    await DR.pushTo(g.db, s.docs.map((d) => d.id), { k: 'clk', id: 'lock', title: 'שעון הנוכחות ננעל',
      body: (f.biz ? 'יותר מדי קודים שגויים – השעון ננעל בכל העסק' : 'יותר מדי קודים שגויים בטאבלט' + (br ? ' (סניף ' + br.slice(0, 20) + ')' : '')) + ` ל-${EC.minTxt(f.wait)} דקות` }, O, g.who.bizId);
  } catch (e) { logger.warn('clkApi: lock alert failed', { name: e && e.name }); }
}
function guardThrow(f) {
  if (f.why === 'code-locked') throw pre('code-locked', `יותר מדי קודים שגויים. השעון נעול${f.biz ? ' בכל העסק' : ''} – נסו שוב בעוד ${EC.minTxt(f.wait)} דקות`);
  // failed-precondition (ולא permission-denied): האפליקציה מציגה את נוסח השרת רק לשגיאה שאינה 'אין הרשאה' (admMsg) – כאן הנוסח חשוב (כמה ניסיונות נותרו)
  throw pre('bad-code', f.left > 0 ? `קוד שגוי. נותרו ${f.left} ניסיונות` : 'קוד שגוי');
}

// ---------- דיווח (בתוך טרנזקציה; כל הקריאות לפני הכתיבות) ----------
const openQ = (db, uid) => db.collection('clk').where('who', '==', uid).where('out', '==', null).limit(1);
async function openRead(tx, db, uid) {
  const s = await tx.get(openQ(db, uid));
  return s.empty ? null : { ref: s.docs[0].ref, id: s.docs[0].id, d: s.docs[0].data() };
}
// → תוצאה ללקוח, או זורק (לפני כל כתיבה)
function punchWrite(tx, db, o) {
  const { uid, name, act, now, open } = o;
  const st = CC.stateOf(open && open.d);
  if (!CC.ACTS[st].includes(act)) {
    const msg = st === 'out' ? 'לא דיווחת כניסה' : act === 'in' ? 'כבר דיווחת כניסה' : st === 'brk' ? 'את/ה בהפסקה – קודם "חזרה מהפסקה"' : 'את/ה לא בהפסקה';
    throw pre('state', msg);
  }
  if (act === 'in') {
    const id = uid + '_' + now;
    const rec = { who: uid, name, in: now, out: null, day: CC.dayKey(now), br: o.br || null, src: o.src, by: o.by, brk: [] };
    if (o.dev) rec.dev = o.dev;
    if (o.loc) rec.loc = o.loc;
    tx.create(db.doc('clk/' + id), rec);
    return { ok: true, act, st: 'in', id, at: now, name };
  }
  const brk = Array.isArray(open.d.brk) ? open.d.brk.map((b) => Object.assign({}, b)) : [];
  if (act === 'bs') {
    if (brk.length >= CC.MAX_BRK) throw pre('too-many', 'יותר מדי הפסקות בדיווח אחד');
    brk.push({ s: now, e: null, by: o.by });
    tx.update(open.ref, { brk });
    return { ok: true, act, st: 'brk', id: open.id, at: now, name };
  }
  if (brk.length && brk[brk.length - 1].e == null) brk[brk.length - 1].e = now;
  if (act === 'be') { tx.update(open.ref, { brk }); return { ok: true, act, st: 'in', id: open.id, at: now, name }; }
  const upd = { out: now, outBy: o.by, brk };
  if (o.loc) upd.locOut = o.loc;
  tx.update(open.ref, upd);
  const m = CC.recMin(Object.assign({}, open.d, { out: now, brk }), now);
  return { ok: true, act, st: 'out', id: open.id, at: now, name, net: m.net };
}

async function runTx(db, fn) { return db.runTransaction(fn, { maxAttempts: 10 }); }

// ---------- פעולות ----------
async function opMe(g) {
  const uid = g.who.uid;
  const [es, cs, open, today] = await Promise.all([
    g.db.doc('clkemp/' + uid).get(), g.db.doc('clkcfg/main').get(), openQ(g.db, uid).get(),
    g.db.collection('clk').where('who', '==', uid).where('day', '==', CC.dayKey(Date.now())).limit(30).get(),
  ]);
  const e = empOf(es.exists ? es.data() : null);
  const o = open.empty ? null : pub(open.docs[0].id, open.docs[0].data());
  const cfg = CC.cfgOf(cs.exists ? cs.data() : null);
  const brs = await brIds(g.who.bizId);
  return { ok: true, on: e.on, m: e.m, hasCode: e.hasCode, mgr: g.mgr, st: CC.stateOf(o), open: o,
    today: today.docs.map((d) => pub(d.id, d.data())).sort((a, b) => a.in - b.in), brs: brs.map((b) => ({ id: b.id, name: b.name, pt: !!cfg.pts[b.id] })) };
}

async function opPunch(g, input) {
  onlyKeys(input, ['op', 'act', 'lat', 'lng', 'acc', 'br']);
  const act = input.act;
  if (!ACT_N[act]) throw bad('bad-act', 'פעולה לא מוכרת');
  const uid = g.who.uid, db = g.db;
  const [es, cs] = await Promise.all([db.doc('clkemp/' + uid).get(), db.doc('clkcfg/main').get()]);
  const e = empOf(es.exists ? es.data() : null);
  if (!e.on) throw pre('not-on', 'שעון הנוכחות לא הופעל לך. פנה/י למנהל');
  if (!e.m.ph && !e.m.gps) throw pre('mode', 'הדיווח שלך – רק מהטאבלט בסניף');
  const has = input.lat !== undefined || input.lng !== undefined;
  let at = null;
  if (has) {
    at = { lat: input.lat, lng: input.lng };
    if (!CC.isPt(at)) throw bad('bad-input', 'מיקום לא תקין');
  }
  const acc = typeof input.acc === 'number' && Number.isFinite(input.acc) && input.acc >= 0 ? Math.min(Math.round(input.acc), 100000) : null;
  const brs = await brIds(g.who.bizId);
  let br = null, loc = null, src = 'ph';
  if (e.m.gps && !e.m.ph) {
    if (!at) throw pre('no-loc', 'צריך לאשר גישה למיקום כדי לדווח');
    const cfg = CC.cfgOf(cs.exists ? cs.data() : null);
    const pts = Object.fromEntries(Object.entries(cfg.pts).filter(([k]) => brs.some((b) => b.id === k)));
    const n = CC.nearest(pts, at);
    if (!n) throw pre('no-point', 'בעל העסק עוד לא קבע את מיקום הסניף. פנה/י למנהל');
    if (n.m > CC.RANGE_M) throw pre('far', `את/ה במרחק של כ-${Math.round(n.m)} מטר מהסניף. אפשר לדווח עד ${CC.RANGE_M} מטר מהסניף`);
    br = n.br; loc = { m: Math.round(n.m), acc }; src = 'gps';
  } else if (typeof input.br === 'string' && brs.some((b) => b.id === input.br)) br = input.br;
  if (!br && brs.length === 1) br = brs[0].id;
  const name = (await nameOf(db, uid)) || 'עובד';
  const now = Date.now();
  let out = null;
  await runTx(db, async (tx) => {
    const open = await openRead(tx, db, uid);
    out = punchWrite(tx, db, { uid, name, act, now, open, br, loc, src, by: uid });
  });
  return out;
}

async function tabGate(g, input, keys) {
  mgrOnly(g);
  onlyKeys(input, keys);
  if (typeof input.code !== 'string' || !CC.CODE_RE.test(input.code)) throw bad('bad-code', 'הקוד – 4 עד 6 ספרות');
  return codeKey(g.who.bizId, input.code);
}
async function codeCheck(tx, db, k) {
  const s = await tx.get(db.doc('clkcfg/k_' + k));
  const uid = s.exists ? s.get('uid') : null;
  if (typeof uid !== 'string' || !UID_RE.test(uid)) return null;
  const e = await tx.get(db.doc('clkemp/' + uid));
  return e.exists && e.get('k') === k ? { uid, e: empOf(e.data()) } : null;
}
async function opTab(g, input, who) {
  const k = await tabGate(g, input, who ? ['op', 'code', 'br', 'dev'] : ['op', 'code', 'act', 'br', 'dev']);
  const dev = devOf(input);
  const brs = await brIds(g.who.bizId);
  if (typeof input.br !== 'string' || !brs.some((b) => b.id === input.br)) throw bad('bad-br', 'סניף לא תקין');
  if (!who && !ACT_N[input.act]) throw bad('bad-act', 'פעולה לא מוכרת');
  const db = g.db, now = Date.now();
  let r = null, f = null, out = null, x = null;
  await runTx(db, async (tx) => {
    r = null; f = null; out = null; x = null;
    const gd = await guardTx(tx, db, g.who.uid, now, async () => { x = await codeCheck(tx, db, k); return x ? x.uid : null; }, dev);
    if (gd.f) { f = gd.f; return; }
    if (!x.e.on || !x.e.m.tab) { r = 'mode'; return; }
    // עובד שהושבת (staff.active=false) – לא מדווח וגם לא "מזוהה" בטאבלט
    const sn = await tx.get(db.doc('staff/' + x.uid)), an = await tx.get(db.doc('admins/' + x.uid));
    if (!(sn.exists && sn.get('active') === true) && !an.exists) { r = 'no-user'; return; }
    const open = await openRead(tx, db, x.uid);
    const st = CC.stateOf(open && open.d);
    if (who) { out = { ok: true, st, acts: CC.ACTS[st], uid: x.uid }; return; }
    const name = str(sn.exists ? sn.get('name') : '', 60) || str(an.exists ? an.get('name') : '', 60) || 'עובד';
    out = punchWrite(tx, db, { uid: x.uid, name, act: input.act, now, open, br: input.br, src: 'tab', by: g.who.uid });
  });
  if (f) { await alertLock(g, f, input); guardThrow(f); }
  if (r === 'mode') throw pre('mode', 'לעובד הזה אין דיווח מהטאבלט. פנו למנהל');
  if (r === 'no-user') throw nf('no-user', 'העובד לא פעיל');
  if (who) out.name = (await nameOf(db, out.uid)) || 'עובד';
  delete out.uid;
  return out;
}
async function opTabExit(g, input) {
  const k = await tabGate(g, input, ['op', 'code', 'dev']);
  const dev = devOf(input);
  const db = g.db, now = Date.now();
  let f = null;
  await runTx(db, async (tx) => {
    f = null;
    const gd = await guardTx(tx, db, g.who.uid, now, async () => { const x = await codeCheck(tx, db, k); return x && x.uid === g.who.uid ? x.uid : null; }, dev);
    if (gd.f) f = gd.f;
  });
  if (f) { await alertLock(g, f, input); guardThrow(f); }
  return { ok: true };
}

function rangeOf(input) {
  const { from, to } = input;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from > to || to - from > RANGE_MAX) throw bad('bad-time', 'טווח תאריכים לא תקין (עד 62 יום)');
  return [from, to];
}
// עובד – רק הוא עצמו. מנהל – כל אחד (או כולם)
function targetOf(g, input) {
  if (input.uid == null) return g.mgr ? null : g.who.uid;
  if (typeof input.uid !== 'string' || !UID_RE.test(input.uid)) throw bad('bad-input', 'עובד לא תקין');
  if (!g.mgr && input.uid !== g.who.uid) throw deny('not-own', 'אפשר לראות רק את הדיווחים שלך');
  return input.uid;
}
async function recsIn(db, uid, from, to) {
  let q = db.collection('clk');
  if (uid) q = q.where('who', '==', uid);
  const s = await q.where('in', '>=', from).where('in', '<', to).orderBy('in', 'asc').limit(5000).get();
  return s.docs.map((d) => pub(d.id, d.data()));
}
async function opList(g, input) {
  onlyKeys(input, ['op', 'from', 'to', 'uid']);
  const [from, to] = rangeOf(input);
  return { ok: true, recs: await recsIn(g.db, targetOf(g, input), from, to) };
}
async function opRep(g, input) {
  onlyKeys(input, ['op', 'm', 'uid']);
  const rg = CC.monthRange(input.m);
  if (!rg) throw bad('bad-time', 'חודש לא תקין');
  const uid = targetOf(g, input);
  // שעות נוספות שבועיות: השבוע מתחיל ביום ראשון – נטענים גם ימי השבוע הראשון שבחודש הקודם (לצבירה בלבד; בדוח – רק ימי החודש)
  const d0 = input.m + '-01', ws = CC.atHM(CC.addDay(d0, -CC.wdOf(d0)), '00:00');
  const [recs, cs, st] = await Promise.all([recsIn(g.db, uid, Math.min(ws, rg[0]), rg[1]), g.db.doc('clkcfg/main').get(), g.mgr ? staffAll(g.db) : Promise.resolve([])]);
  const cfg = CC.cfgOf(cs.exists ? cs.data() : null);
  const names = new Map(st.map((x) => [x.uid, x.name]));
  const { pts, ...c } = cfg; // eslint-disable-line no-unused-vars
  return { ok: true, m: input.m, cfg: c, emps: CC.monthRep(recs, cfg, Date.now(), names, d0) };
}

// "YYYY-MM-DD" + in/out "HH:MM" → { tin, tout|null }. יציאה מוקדמת מהכניסה = למחרת
function timesOf(input, now) {
  const tin = CC.atHM(input.day, input.in);
  if (tin === null) throw bad('bad-time', 'תאריך או שעת כניסה לא תקינים');
  let tout = null;
  if (input.out != null && input.out !== '') {
    tout = CC.atHM(input.day, input.out);
    if (tout === null) throw bad('bad-time', 'שעת יציאה לא תקינה');
    if (tout <= tin) tout += 24 * 3600 * 1000;
    if (tout - tin > CC.MAX_REC_MS) throw bad('bad-time', 'דיווח ארוך מ-16 שעות');
  }
  if (tin > now + 60000 || (tout !== null && tout > now + 60000)) throw bad('bad-time', 'אי אפשר לדווח על זמן עתידי');
  return { tin, tout };
}
async function opReq(g, input) {
  onlyKeys(input, ['op', 'rid', 'day', 'in', 'out', 'note']);
  const uid = g.who.uid, db = g.db, now = Date.now();
  const es = await db.doc('clkemp/' + uid).get();
  if (!empOf(es.exists ? es.data() : null).on) throw pre('not-on', 'שעון הנוכחות לא פעיל עבורך. פנו למנהל');
  const note = str(input.note, 200);
  if (!note) throw bad('bad-input', 'כתבו סיבה לבקשה');
  const { tin, tout } = timesOf(input, now);
  let rid = null;
  if (input.rid != null) {
    if (typeof input.rid !== 'string' || !REC_RE.test(input.rid)) throw bad('bad-input', 'דיווח לא תקין');
    const s = await db.doc('clk/' + input.rid).get();
    if (!s.exists) throw nf('no-rec', 'הדיווח לא נמצא');
    if (s.get('who') !== uid) throw deny('not-own', 'אפשר לבקש תיקון רק לדיווח שלך');
    rid = input.rid;
  }
  const w = await db.collection('clkreq').where('who', '==', uid).where('st', '==', 'wait').limit(MAX_WAIT + 1).get();
  if (w.size >= MAX_WAIT) throw pre('too-many', 'יש לך יותר מדי בקשות שממתינות למנהל');
  const ref = db.collection('clkreq').doc();
  const name = (await nameOf(db, uid)) || 'עובד';
  await ref.create({ who: uid, name, rid, day: input.day, in: tin, out: tout, note, st: 'wait', at: now });
  return { ok: true, id: ref.id };
}
async function opReqs(g) {
  const q = g.mgr ? g.db.collection('clkreq').where('st', '==', 'wait').limit(200) : g.db.collection('clkreq').where('who', '==', g.who.uid).limit(200);
  const s = await q.get();
  const L = s.docs.map((d) => Object.assign({ id: d.id }, d.data())).sort((a, b) => b.at - a.at).slice(0, 100);
  return { ok: true, reqs: L };
}
// החלת תיקון על דיווח קיים (הערכים הקודמים נשמרים) – בתוך טרנזקציה, אחרי הקריאות
// ההפסקות לא נמחקות ולא מסוננות: recMin חותך אותן לגבולות הדיווח החדשים; העותק הקודם נשמר גם ב-fix (brk)
function applyFix(tx, ref, d, nin, nout, by, now, note, req) {
  const prev = Array.isArray(d.fix) ? d.fix : [];
  const brk = Array.isArray(d.brk) ? d.brk : [];
  const ent = { in: d.in, out: Number.isInteger(d.out) ? d.out : null, brk, by, at: now, note };
  if (req) ent.req = req;
  tx.update(ref, { in: nin, out: nout, day: CC.dayKey(nin), fix: prev.concat([ent]).slice(-30) });
}
// חפיפה עם דיווח אחר של אותו עובד (בתוך טרנזקציה, לפני הכתיבות). דיווח ארוך מ-16 שעות לא נספר (recMin חותך אותו) – לכן מחפשים
//   מ-16 שעות לפני הכניסה ועד היציאה (או עכשיו). self – הדיווח שמתקנים (לא נבדק מול עצמו). פתוח = עד עכשיו.
const OVERLAP_MSG = 'יש כבר דיווח בשעות האלה – אפשר לדחות את הבקשה או לתקן את הדיווח הקיים';
async function overlapTx(tx, db, uid, tin, tout, self, now) {
  const end = tout === null ? Math.max(now, tin + 1) : tout;
  const s = await tx.get(db.collection('clk').where('who', '==', uid).where('in', '>=', tin - CC.MAX_REC_MS).where('in', '<', end).limit(300));
  for (const d of s.docs) {
    if (d.id === self) continue;
    const x = d.data(), xo = Number.isInteger(x.out) ? x.out : Math.max(now, x.in + 1);
    if (Number.isInteger(x.in) && x.in < end && xo > tin) return true;
  }
  return false;
}
async function opAns(g, input) {
  mgrOnly(g);
  onlyKeys(input, ['op', 'id', 'ok', 'note']);
  if (typeof input.id !== 'string' || !REQ_RE.test(input.id) || typeof input.ok !== 'boolean') throw bad('bad-input', 'בקשה לא תקינה');
  const db = g.db, now = Date.now(), by = g.who.uid, note = str(input.note, 200);
  let res = null;
  await runTx(db, async (tx) => {
    const ref = db.doc('clkreq/' + input.id);
    const s = await tx.get(ref);
    if (!s.exists) throw nf('no-req', 'הבקשה לא נמצאה');
    const q = s.data();
    if (q.st !== 'wait') throw pre('done', 'הבקשה כבר טופלה');
    let rs = null, open = null;
    if (input.ok && q.rid) { rs = await tx.get(db.doc('clk/' + q.rid)); if (!rs.exists) throw nf('no-rec', 'הדיווח לא נמצא'); }
    if (input.ok && !q.rid && q.out === null) open = await openRead(tx, db, q.who);
    if (input.ok && rs && q.out === null && Number.isInteger(rs.get('out'))) {
      const o = await openRead(tx, db, q.who);
      if (o && o.id !== q.rid) throw pre('state', 'לעובד יש כבר דיווח פתוח – אי אפשר לפתוח עוד אחד');
    }
    if (open) throw pre('state', 'לעובד יש כבר דיווח פתוח – אי אפשר לפתוח עוד אחד');
    if (input.ok) {
      if (!rs && (await tx.get(db.doc('clk/' + q.who + '_' + q.in))).exists) throw pre('overlap', OVERLAP_MSG);
      if (await overlapTx(tx, db, q.who, q.in, q.out, rs ? q.rid : null, now)) throw pre('overlap', OVERLAP_MSG);
    }
    if (input.ok) {
      if (rs) applyFix(tx, rs.ref, rs.data(), q.in, q.out, by, now, q.note, input.id);
      else {
        const id = q.who + '_' + q.in;
        tx.create(db.doc('clk/' + id), { who: q.who, name: q.name || '', in: q.in, out: q.out, day: CC.dayKey(q.in), br: null, src: 'fix', by, brk: [], fix: [{ in: null, out: null, by, at: now, note: q.note, req: input.id }] });
        res = id;
      }
    }
    tx.update(ref, Object.assign({ st: input.ok ? 'ok' : 'no', ansBy: by, ansAt: now }, note ? { ansNote: note } : {}));
  });
  return Object.assign({ ok: true }, res ? { id: res } : {});
}
async function opEdit(g, input) {
  mgrOnly(g);
  onlyKeys(input, ['op', 'id', 'uid', 'day', 'in', 'out', 'note']);
  const db = g.db, now = Date.now(), by = g.who.uid;
  const note = str(input.note, 200);
  if (!note) throw bad('bad-input', 'כתבו סיבה לתיקון');
  const { tin, tout } = timesOf(input, now);
  if (input.id != null) {
    if (typeof input.id !== 'string' || !REC_RE.test(input.id)) throw bad('bad-input', 'דיווח לא תקין');
    await runTx(db, async (tx) => {
      const ref = db.doc('clk/' + input.id);
      const s = await tx.get(ref);
      if (!s.exists) throw nf('no-rec', 'הדיווח לא נמצא');
      if (tout === null && Number.isInteger(s.get('out'))) {
        const o = await openRead(tx, db, s.get('who'));
        if (o && o.id !== input.id) throw pre('state', 'לעובד יש כבר דיווח פתוח');
      }
      if (await overlapTx(tx, db, s.get('who'), tin, tout, input.id, now)) throw pre('overlap', OVERLAP_MSG);
      applyFix(tx, ref, s.data(), tin, tout, by, now, note);
    });
    return { ok: true, id: input.id };
  }
  if (typeof input.uid !== 'string' || !UID_RE.test(input.uid)) throw bad('bad-input', 'בחרו עובד');
  const name = await nameOf(db, input.uid);
  if (name === null) throw nf('no-user', 'העובד לא נמצא');
  const id = input.uid + '_' + tin;
  await runTx(db, async (tx) => {
    if (tout === null && (await openRead(tx, db, input.uid))) throw pre('state', 'לעובד יש כבר דיווח פתוח');
    if ((await tx.get(db.doc('clk/' + id))).exists) throw pre('overlap', OVERLAP_MSG);
    if (await overlapTx(tx, db, input.uid, tin, tout, null, now)) throw pre('overlap', OVERLAP_MSG);
    tx.create(db.doc('clk/' + id), { who: input.uid, name, in: tin, out: tout, day: CC.dayKey(tin), br: null, src: 'mgr', by, brk: [], fix: [{ in: null, out: null, by, at: now, note }] });
  });
  return { ok: true, id };
}

async function opEmps(g) {
  mgrOnly(g);
  const st = await staffAll(g.db);
  const docs = st.length ? await g.db.getAll(...st.map((x) => g.db.doc('clkemp/' + x.uid))) : [];
  return { ok: true, emps: st.map((x, i) => Object.assign({}, x, empOf(docs[i].exists ? docs[i].data() : null))) };
}
async function opSetEmp(g, input) {
  mgrOnly(g);
  onlyKeys(input, ['op', 'uid', 'on', 'm', 'code']);
  if (typeof input.uid !== 'string' || !UID_RE.test(input.uid)) throw bad('bad-input', 'עובד לא תקין');
  if (input.on !== undefined && typeof input.on !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
  let m = null;
  if (input.m !== undefined) {
    if (!input.m || typeof input.m !== 'object' || Array.isArray(input.m) || Object.keys(input.m).some((k) => !['ph', 'gps', 'tab'].includes(k) || typeof input.m[k] !== 'boolean')) throw bad('bad-input', 'אופן דיווח לא תקין');
    m = { ph: input.m.ph === true, gps: input.m.gps === true, tab: input.m.tab === true };
  }
  let k;
  if (input.code === null) k = null;
  else if (input.code !== undefined) {
    if (typeof input.code !== 'string' || !CC.CODE_RE.test(input.code)) throw bad('bad-code', 'הקוד – 4 עד 6 ספרות');
    if (CC.WEAK.has(input.code)) throw bad('weak-code', 'הקוד פשוט מדי. בחרו קוד אחר');
    k = codeKey(g.who.bizId, input.code);
  }
  const db = g.db, now = Date.now(), uid = input.uid;
  if ((await nameOf(db, uid)) === null) throw nf('no-user', 'העובד לא נמצא או לא פעיל');
  let out = null;
  await runTx(db, async (tx) => {
    const ref = db.doc('clkemp/' + uid);
    const s = await tx.get(ref);
    const cur = s.exists ? s.data() : {};
    let ks = null;
    if (typeof k === 'string') ks = await tx.get(db.doc('clkcfg/k_' + k));
    if (ks && ks.exists && ks.get('uid') !== uid) throw pre('code-taken', 'הקוד כבר שייך לעובד אחר. בחרו קוד אחר');
    const upd = { upd: now, by: g.who.uid };
    if (input.on !== undefined) upd.on = input.on;
    if (m) upd.m = m;
    if (k !== undefined) {
      if (typeof cur.k === 'string' && cur.k !== k) tx.delete(db.doc('clkcfg/k_' + cur.k));
      if (k) tx.set(db.doc('clkcfg/k_' + k), { uid, at: now });
      upd.k = k; upd.kAt = now;
    }
    tx.set(ref, upd, { merge: true });
    out = empOf(Object.assign({}, cur, upd));
  });
  return Object.assign({ ok: true, uid }, out);
}
async function opCfg(g) {
  mgrOnly(g);
  const [cs, brs] = await Promise.all([g.db.doc('clkcfg/main').get(), brIds(g.who.bizId)]);
  const cfg = CC.cfgOf(cs.exists ? cs.data() : null);
  return { ok: true, cfg, brs };
}
async function opSetCfg(g, input) {
  mgrOnly(g);
  onlyKeys(input, ['op', 'wk', 'std', 'ot1', 'r1', 'r2', 'wkh', 'rest', 'rd', 'rS', 'rE', 'rr', 'hol']);
  const upd = {};
  if (input.wk !== undefined) { if (input.wk !== 5 && input.wk !== 6) throw bad('bad-cfg', 'ימי עבודה בשבוע – 5 או 6'); upd.wk = input.wk; }
  const num = (k, lo, hi, msg) => {
    if (input[k] === undefined) return;
    if (input[k] === null) { upd[k] = null; return; }
    if (typeof input[k] !== 'number' || !Number.isFinite(input[k]) || input[k] < lo || input[k] > hi) throw bad('bad-cfg', msg);
    upd[k] = Math.round(input[k] * 100) / 100;
  };
  num('std', 1, 12, 'תקן יומי – בין 1 ל-12 שעות'); num('ot1', 0, 12, 'שעות ב-125% – בין 0 ל-12'); num('r1', 1, 3, 'אחוז לא תקין'); num('r2', 1, 4, 'אחוז לא תקין');
  num('wkh', 1, 80, 'תקן שבועי – בין 1 ל-80 שעות'); num('rr', 1, 4, 'אחוז לא תקין');
  if (input.rest !== undefined) { if (typeof input.rest !== 'boolean') throw bad('bad-cfg', 'ערך לא תקין'); upd.rest = input.rest; }
  if (input.rd !== undefined) { if (!Number.isInteger(input.rd) || input.rd < 0 || input.rd > 6) throw bad('bad-cfg', 'יום מנוחה לא תקין'); upd.rd = input.rd; }
  for (const k of ['rS', 'rE']) if (input[k] !== undefined) { if (typeof input[k] !== 'string' || !CC.HM_RE.test(input[k])) throw bad('bad-cfg', 'שעה לא תקינה (HH:MM)'); upd[k] = input[k]; }
  if (input.hol !== undefined) {
    if (!Array.isArray(input.hol) || input.hol.length > CC.MAX_HOL || input.hol.some((d) => typeof d !== 'string' || !CC.DAY_RE.test(d) || !CC.atHM(d, '00:00'))) throw bad('bad-cfg', `רשימת חגים לא תקינה (עד ${CC.MAX_HOL} תאריכים)`);
    upd.hol = [...new Set(input.hol)].sort();
  }
  if (!Object.keys(upd).length) throw bad('bad-cfg', 'אין מה לשמור');
  const { FieldValue } = require('firebase-admin/firestore');
  const w = Object.fromEntries(Object.entries(upd).map(([k, v]) => [k, v === null ? FieldValue.delete() : v]));
  await g.db.doc('clkcfg/main').set(Object.assign(w, { upd: Date.now(), by: g.who.uid }), { merge: true });
  return opCfg(g);
}
async function opSetPt(g, input) {
  mgrOnly(g);
  onlyKeys(input, ['op', 'br', 'lat', 'lng', 'del']);
  const brs = await brIds(g.who.bizId);
  if (typeof input.br !== 'string' || !brs.some((b) => b.id === input.br)) throw bad('bad-br', 'סניף לא תקין');
  const { FieldValue } = require('firebase-admin/firestore');
  if (input.del === true) {
    await g.db.doc('clkcfg/main').set({ pts: { [input.br]: FieldValue.delete() }, upd: Date.now(), by: g.who.uid }, { merge: true });
  } else {
    const p = { lat: input.lat, lng: input.lng };
    if (!CC.isPt(p)) throw bad('bad-input', 'מיקום לא תקין');
    await g.db.doc('clkcfg/main').set({ pts: { [input.br]: { lat: p.lat, lng: p.lng, at: Date.now(), by: g.who.uid } }, upd: Date.now(), by: g.who.uid }, { merge: true });
  }
  return opCfg(g);
}

const OPS = { me: opMe, punch: opPunch, tabWho: (g, i) => opTab(g, i, true), tab: (g, i) => opTab(g, i, false), tabExit: opTabExit, list: opList, rep: opRep,
  req: opReq, reqs: opReqs, ans: opAns, edit: opEdit, emps: opEmps, setEmp: opSetEmp, cfg: opCfg, setCfg: opSetCfg, setPt: opSetPt };
async function api(request) {
  const input = inputObject(request);
  const g = await gate(request);
  const fn = Object.prototype.hasOwnProperty.call(OPS, input.op) ? OPS[input.op] : null;
  if (!fn) throw bad('bad-op', 'פעולה לא מוכרת');
  if (['me', 'reqs', 'emps', 'cfg'].includes(input.op)) onlyKeys(input, ['op']);
  return fn(g, input);
}
const wrap = (fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('clkApi failed', { name: e && e.name, code: e && e.code, msg: String(e && e.message || '').slice(0, 200) });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

exports.clkApi = onCall({ secrets: [EC.KEY] }, wrap(api));
// לבדיקות בלבד (לא נספר כפונקציה)
Object.defineProperty(exports, '_core', { enumerable: false, value: { api: wrap(api), codeKey, O, recsIn, staffAll } }); // recsIn/staffAll – גם לחבילה לרו"ח (acct.js, שלב 4א): דוח השעות החודשי
