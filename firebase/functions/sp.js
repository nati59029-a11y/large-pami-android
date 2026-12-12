'use strict';
// ספיישל פרינט – כרטיסיות הדפסה (תוספת sp, משימה 2026-11-29, שלב 3) – צד השרת: לקוחות, הגדרות ומחירון, ופעולות הכסף.
// כל הנתונים ב-b/{bizId}/ (רק מבנה b; עסק legacy נדחה), וכל כתיבה רק מכאן (החוקים: קריאה בלבד לאפליקציה).
// מי: מנהל, או עובד פעיל עם המתג sp; התוספת sp חייבת להיות פעילה; עסק מושהה נחסם (requireStaff). bizId – רק של הקורא (מנהל־על – לפי בחירה).
// כסף: אגורות (שלמים) בלבד. העלות מחושבת רק כאן (lib/sp-calc.js, זהה ל-cost() של המקור), בטרנזקציה, עם reqId:
//   אותו reqId פעמיים = פעולה אחת (התשובה השנייה dup:true ולא מחייבת שוב). reqId של פעולה אחרת = reqid-reused.
//
// spCust({ op:'add', n, ph?, em?, noMail?, ch?, reqId }) → { ok, id, dup? }       – מנהל / עובד sp. מזהה: 'c_' + reqId
// spCust({ op:'set', id, n?, ph?, em?, noMail?, ch? }) → { ok, id }              – מנהל / עובד sp. ch: 'mail'|'wa'|'both'|'none' (bad-ch)
// spCust({ op:'del', id }) → { ok, id }                                          – מנהל. מחיקה רכה (off:true); לקוח עם כרטיסיות – has-packs
//   (12.12.2026) add / set מקבלים גם איש קשר: cn (שם, עד 80) ו-cph (טלפון). ריק = אין איש קשר
// spCust({ op:'paid', p, paid:bool }) → { ok, p, paid }                          – (12.12.2026) סימון תשלום של חבילה. מנהל / עובד sp. לא נוגע ביתרה וביומן הכסף
// spCfgSet({ types?, items?, biz?, mail?, wa?, minp? }) → { ok, keys }                – מנהל. types מחליף את כל המפה; סוג שנמכר ממנו – type-in-use
//   minp (2.12.2026) – מינימום דפים להדפסה רגילה, מספר שלם 0–1000 (bad-minp). לא נשלח – לא משתנה; חסר במסמך = 20
// spLoad({ c | cust:{n,ph?,em?,noMail?}, t, start?, paid?, reqId, mail? }) → { ok, id, p, c, price, bal, exp, dup? } – מכירת כרטיסייה. מנהל / עובד sp
// spUse({ p, size, mode, paper, qty, pq?, act?, items?:[{id,iq?}] | item?+iq?, note?, reqId, mail? }) → { ok, id, cost, bal, low, dup? } – רישום הדפסה. מנהל / עובד sp
//   (1.12.2026, print-cards_17: paper = מפתח מרשימת הנייר של הסוג; pq = כמות גיליונות חלקית; items = כמה תוספות יחד; item+iq – האפליקציה הקודמת)
// spVoid({ l, note?, reqId, mail? }) → { ok, id, cost, bal, dup? }                – ביטול הדפסה (רק k:'use', פעם אחת). מנהל
// spAdj({ p, delta, note, reqId, mail? }) → { ok, id, bal, dup? }                 – תיקון יתרה (אגורות, ±). מנהל. יתרה שלילית – neg-balance
// spAdj({ p, to, note?, reqId, mail? }) → { ok, id, c, dup? }                     – העברת כרטיסייה ללקוח אחר. מנהל
// spImport({ mode:'c'|'p', rows:[[...]], line0?, reqId }) → { ok, added, made, skipped, err:[...], dup? } – ייבוא CSV (עד 100 שורות לקריאה). מנהל
//   לקוחות (mode 'c'): שם, טלפון, אימייל, ערוץ (רשות: מייל / וואטסאפ / שניהם / בלי, או mail/wa/both/none; ריק – לא נשמר)
//
// מבנה הנתונים (01-תוכנית.md, "מבנה נתונים"):
//   spc/{id}  { n, ph, em, noMail, ch?, cn?, cph?, at, by, ut?, uby?, off?, offAt?, offBy?, imp? }
//   spp/{id}  { c, t, tn, start, exp, price, bal, pay, nt:{}, at, by, ut?, owners?:[{from,to,at,by}], imp?, paid?, paidAt?, paidBy? }   (price, bal – אגורות)
//   paid (12.12.2026) – חסר = לא שולם. רק סימון לתצוגה; לא משפיע על חיוב, יתרה או תוקף
//   spl/{id}  { p, c, k:'use'|'load'|'void'|'adj'|'imp', amt (שינוי היתרה, אגורות, ±), bal (היתרה אחרי), at, by, reqId, note?,
//              use: size, mode, paper, pn? (שם הנייר), pq?, qty, cost, act?, actName?, item?, itemName?, iq?, items?:[{id,name,iq}], void?, voidAt?, voidBy?, voidId?;  void: of, cost;
//              adj: from?, to?;  load: tn, imp?;  imp (סיכום ייבוא, amt 0): mode, added, made, skipped, errN }
//   spcfg/main { types, items, mig? (הגירת mig25–27, lib/sp-calc.js migCfg), biz, minp? (חסר = 20), mail?, gm? (שלב 4), wa? (תבניות ווצאפ, lib/sp-wa.js), ut, uby }
//   הגירה (1.12.2026): נקראת תמיד דרך migCfg (בזיכרון; גם המסך). נשמרת בפועל רק ב-spCfgSet (mig: 27) – רשומות ויתרות לא משתנות.
//   ch (ערוץ ההודעות, המשך 29.11) – נשמר רק כשנבחר במפורש (spCust / לקוח חדש ב-spLoad / עמודה 4 בייבוא לקוחות). חסר = 'mail' אם יש em, אחרת 'none' (מחושב, לא נכתב)
// מזהי מסמכים: 'r_' + reqId לרשומת היומן של הפעולה; מכירה: 'p_' + reqId (כרטיסייה), 'c_' + reqId (לקוח חדש); ייבוא: 'i_' + reqId + '_' + n.
//
// נקודת הרחבה למיילים (שלב 4, lib/sp-mail.js – אם קיים): אחרי שהטרנזקציה נשמרה, ורק בפעולה חדשה (לא dup):
//   await SPM.after({ kind:'use'|'load'|'void'|'adj', bizId, biz, uid, role, p, c, l, mail, now }) → אובייקט (חוזר בתשובה כ-mail) או undefined.
//   כשל / חריגה במייל לעולם לא מכשילים את הפעולה (mail:{ st:'err' }). mail = מה שהאפליקציה שלחה (input.mail), כמו שהוא – sp-mail בודק.
//   spCfgSet({ mail }) – רק אם SPM.cfgMail(value) קיים (מחזיר ערך נקי או זורק HttpsError); אחרת mail-not-ready.
// שגיאות (details.reason): legacy, no-perm, not-manager, bad-input, bad-op, bad-id, bad-req, reqid-reused, bad-name, bad-phone, bad-email,
//   bad-note, no-cust, has-packs, bad-type, bad-start, no-pack, bad-size, bad-mode, bad-paper, bad-qty, bad-pq, bad-iq, bad-item, min-pages, bad-minp, expired, no-price,
//   no-color, no-bw, no-item, item-pack, low-balance, not-use, already-void, bad-delta, neg-balance, same-cust, bad-types, bad-items, bad-biz,
//   type-in-use, bad-mode-imp, bad-rows, mail-not-ready, feature-off (requireStaff), internal. ההודעה בעברית.

const { HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('./lib/region');
const { requireStaff, inputObject, hasPerm } = require('./lib/roles');
const T = require('./lib/tenant');
const C = require('./lib/sp-calc');
const W = require('./lib/sp-wipe');
const EXPIRED_MSG = 'הכרטיסייה פגה – אפשר למכור כרטיסייה חדשה';

const deny = (reason, msg) => new HttpsError('permission-denied', msg, { reason });
const pre = (reason, msg) => new HttpsError('failed-precondition', msg, { reason });
const bad = (reason, msg) => new HttpsError('invalid-argument', msg, { reason });
const nf = (reason, msg) => new HttpsError('not-found', msg, { reason });

const REQ_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,100}$/;
const KEY_RE = /^[A-Za-z0-9_]{1,30}$/;
const PAPER_RE = /^[A-Za-z0-9_]{1,20}$/;
const EM_RE = /^[^\s@<>()",;:\\[\]]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/;
const PH_RE = /^[0-9+\-() ]{0,20}$/;
const COL_RE = /^(#[0-9a-fA-F]{3,8}|var\(--[a-z]{1,10}\))$/;
const MAX_AG = 1e9; // ₪10,000,000 – תקרה לכל סכום באגורות
const IMP_MAX = 100;

// ---- הרחבת מיילים (שלב 4). נטען פעם אחת; קובץ שלא קיים = אין מיילים ----
let SPM;
function mailMod() {
  if (SPM !== undefined) return SPM;
  try { SPM = require('./lib/sp-mail'); } catch (e) {
    if (e && e.code === 'MODULE_NOT_FOUND' && String(e.message).split('\n')[0].includes('sp-mail')) SPM = null; else throw e;
  }
  return SPM;
}
async function runHook(o, info) {
  const M = o && o.hook !== undefined ? o.hook : mailMod();
  const fn = M && typeof M.after === 'function' ? M.after : null;
  if (!fn) return {};
  try { const r = await fn(info); return r && typeof r === 'object' ? { mail: r } : {}; } catch (e) {
    logger.error('sp: mail hook failed', { kind: info.kind, name: e && e.name, code: e && e.code });
    return { mail: { st: 'err' } };
  }
}

// ---- שער: תוספת sp, מבנה b, מתג sp, מנהל (אם נדרש) ----
async function gate(request, o) {
  const who = await requireStaff(request, { feature: 'sp' });
  if (!who.prefix) throw pre('legacy', 'ספיישל פרינט זמין רק בעסק במבנה החדש');
  if (!hasPerm(who, 'sp')) throw deny('no-perm', 'אין לך הרשאה לספיישל פרינט. פנו למנהל.');
  if (o && o.mgr && who.role !== 'manager') throw deny('not-manager', 'הפעולה זמינה למנהל בלבד');
  return { who, db: T.tdb() };
}

// ---- בדיקות קלט ----
function str(v, max, reason, msg, req) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw bad(reason, msg);
  const s = v.trim();
  if (s.length > max || (req && !s)) throw bad(reason, msg);
  return s;
}
const reqIdOf = (v) => { if (typeof v !== 'string' || !REQ_RE.test(v)) throw bad('bad-req', 'מזהה פעולה (reqId) לא תקין'); return v; };
const idOf = (v, reason) => { if (typeof v !== 'string' || !ID_RE.test(v)) throw bad(reason || 'bad-id', 'מזהה לא תקין'); return v; };
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const numIn = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const nameOf = (v) => str(v, 80, 'bad-name', 'שם הלקוח חסר או ארוך מדי', true);
const phoneOf = (v) => { const s = str(v, 20, 'bad-phone', 'טלפון לא תקין'); if (!PH_RE.test(s)) throw bad('bad-phone', 'טלפון לא תקין'); return s; };
const cnOf = (v) => str(v, 80, 'bad-name', 'שם איש הקשר ארוך מדי (עד 80 תווים)');
const emailOf = (v) => { const s = str(v, 200, 'bad-email', 'אימייל לא תקין'); if (s && !EM_RE.test(s)) throw bad('bad-email', 'אימייל לא תקין'); return s; };
// ערוץ ההודעות של הלקוח (המשך 29.11): 'mail' | 'wa' | 'both' | 'none'. חסר = לא נשמר (ברירת מחדל מחושבת ב-lib/sp-wa.js chOf)
const CHS = ['mail', 'wa', 'both', 'none'];
const chIn = (v) => { if (!CHS.includes(v)) throw bad('bad-ch', 'ערוץ לא תקין (מייל / וואטסאפ / שניהם / בלי)'); return v; };
const noteOf = (v, req) => str(v, 200, 'bad-note', req ? 'יש לכתוב סיבה (עד 200 תווים)' : 'ההערה ארוכה מדי (עד 200 תווים)', req);
// מוציא את input.mail (לשלב 4) – לא חלק מהבדיקות של הפעולה
function takeMail(input) { const m = input.mail; delete input.mail; return m === undefined ? undefined : m; }
function onlyKeys(input, keys) {
  for (const k of Object.keys(input)) if (!keys.includes(k)) throw bad('bad-input', 'שדה לא מוכר: ' + String(k).slice(0, 20));
}

// הגדרות העסק: סוגי כרטיסיות (ברירת מחדל = המקור) ופריטים
// (1.12.2026) אחרי הגירת mig25–27 בזיכרון (C.migCfg). mig0 = הגרסה השמורה (0 = עוד לא נשמרה)
function cfgFrom(snap) {
  const d = snap && snap.exists ? snap.data() || {} : {};
  const m = C.migCfg(d);
  return { types: m.types, items: m.items, mig: m.mig, mig0: Number.isInteger(d.mig) ? d.mig : 0, minp: C.minpOf(d.minp) };
}
// רשומת היומן של reqId: קיימת מאותו סוג → התשובה הקודמת (dup); מסוג אחר → reqid-reused
function dupOf(snap, k, same) {
  if (!snap.exists) return null;
  const d = snap.data() || {};
  if (d.k !== k || (same && !same(d))) throw bad('reqid-reused', 'מזהה הפעולה כבר שימש לפעולה אחרת');
  return d;
}

// =====================================================================================
// spCust – לקוחות
// =====================================================================================
async function spCust(request) {
  const { who, db } = await gate(request);
  const input = inputObject(request);
  const op = input.op;
  if (['del', 'undel', 'delAll'].includes(op) && who.role !== 'manager') throw deny('not-manager', 'הפעולה זמינה למנהל בלבד');
  const now = Date.now();
  if (op === 'add') {
    onlyKeys(input, ['op', 'n', 'ph', 'em', 'noMail', 'ch', 'cn', 'cph', 'reqId']);
    const reqId = reqIdOf(input.reqId);
    const doc = { n: nameOf(input.n), ph: phoneOf(input.ph), em: emailOf(input.em), noMail: input.noMail === true, at: now, by: who.uid };
    if (input.ch !== undefined) doc.ch = chIn(input.ch);
    if (input.cn !== undefined) doc.cn = cnOf(input.cn);
    if (input.cph !== undefined) doc.cph = phoneOf(input.cph);
    const ref = db.doc('spc/c_' + reqId);
    const dup = await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (s.exists) return true;
      tx.create(ref, doc);
      return false;
    });
    return Object.assign({ ok: true, id: ref.id }, dup ? { dup: true } : {});
  }
  if (op === 'set') {
    onlyKeys(input, ['op', 'id', 'n', 'ph', 'em', 'noMail', 'ch', 'cn', 'cph']);
    const id = idOf(input.id);
    const upd = {};
    if (input.n !== undefined) upd.n = nameOf(input.n);
    if (input.ph !== undefined) upd.ph = phoneOf(input.ph);
    if (input.em !== undefined) upd.em = emailOf(input.em);
    if (input.noMail !== undefined) { if (typeof input.noMail !== 'boolean') throw bad('bad-input', 'ערך לא תקין'); upd.noMail = input.noMail; }
    if (input.ch !== undefined) upd.ch = chIn(input.ch);
    if (input.cn !== undefined) upd.cn = cnOf(input.cn);
    if (input.cph !== undefined) upd.cph = phoneOf(input.cph);
    if (!Object.keys(upd).length) throw bad('bad-input', 'אין מה לעדכן');
    const ref = db.doc('spc/' + id);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists || s.get('off') === true) throw nf('no-cust', 'הלקוח לא נמצא');
      tx.update(ref, Object.assign(upd, { ut: now, uby: who.uid }));
    });
    return { ok: true, id };
  }
  // סימון תשלום של חבילה (12.12.2026): paid true/false, מי ומתי. לא משנה יתרה, תוקף או יומן פעולות הכסף
  if (op === 'paid') {
    onlyKeys(input, ['op', 'p', 'paid']);
    const p = idOf(input.p, 'no-pack');
    if (typeof input.paid !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
    const ref = db.doc('spp/' + p);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw nf('no-pack', 'החבילה לא נמצאה');
      tx.update(ref, { paid: input.paid, paidAt: now, paidBy: who.uid });
    });
    return { ok: true, p, paid: input.paid };
  }
  // מחיקה רכה (2.12.2026, משוב בעל העסק): off:true בלבד – גם ללקוח עם חבילות. החבילות, היתרות ויומן הפעולות לא נמחקים ולא משתנים,
  // ואפשר לשחזר (undel). לקוח מחוק: לא מקבל מיילים, האזור האישי שלו נסגר, ואי אפשר למכור לו או להעביר אליו חבילה (כמו קודם).
  if (op === 'del') {
    onlyKeys(input, ['op', 'id']);
    const id = idOf(input.id);
    const ref = db.doc('spc/' + id);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists || s.get('off') === true) throw nf('no-cust', 'הלקוח לא נמצא');
      tx.update(ref, { off: true, offAt: now, offBy: who.uid });
    });
    return { ok: true, id };
  }
  // "מחיקת כל הלקוחות": מחיקה רכה לכל הלקוחות הפעילים, עם סימון קבוצה (offB) כדי שאפשר יהיה לשחזר את כולם בבת אחת.
  // דורש sure === 'all' (אישור כפול במסך) ו-reqId. ריצה חוזרת – רק מי שעדיין פעיל
  if (op === 'delAll') {
    onlyKeys(input, ['op', 'sure', 'reqId']);
    const reqId = reqIdOf(input.reqId);
    if (input.sure !== 'all') throw bad('not-sure', 'צריך אישור למחיקת כל הלקוחות');
    const batch = 'b_' + reqId;
    const L = (await db.collection('spc').get()).docs.filter((d) => d.get('off') !== true);
    for (let i = 0; i < L.length; i += 400) {
      const b = db.batch();
      for (const d of L.slice(i, i + 400)) b.update(d.ref, { off: true, offAt: now, offBy: who.uid, offB: batch });
      await b.commit();
    }
    logger.info('sp: delAll', { n: L.length });
    return { ok: true, n: L.length, batch };
  }
  // שחזור לקוח שנמחק (id), או כל הלקוחות שנמחקו ב"מחיקת כל הלקוחות" אחת (batch)
  if (op === 'undel') {
    onlyKeys(input, ['op', 'id', 'batch']);
    if ((input.id === undefined) === (input.batch === undefined)) throw bad('bad-input', 'צריך לקוח אחד או קבוצה אחת');
    const up = { off: false, offB: FieldValue.delete(), unAt: now, unBy: who.uid };
    if (input.id !== undefined) {
      const id = idOf(input.id), ref = db.doc('spc/' + id);
      await db.runTransaction(async (tx) => {
        const s = await tx.get(ref);
        if (!s.exists || s.get('off') !== true) throw nf('no-cust', 'הלקוח לא נמצא ברשימת הלקוחות שנמחקו');
        tx.update(ref, up);
      });
      return { ok: true, id, n: 1 };
    }
    const batch = typeof input.batch === 'string' && /^b_[A-Za-z0-9_-]{8,64}$/.test(input.batch) ? input.batch : null;
    if (!batch) throw bad('bad-input', 'קבוצת מחיקה לא תקינה');
    const L = (await db.collection('spc').where('offB', '==', batch).get()).docs.filter((d) => d.get('off') === true);
    for (let i = 0; i < L.length; i += 400) {
      const b = db.batch();
      for (const d of L.slice(i, i + 400)) b.update(d.ref, up);
      await b.commit();
    }
    return { ok: true, n: L.length };
  }
  throw bad('bad-op', 'פעולה לא מוכרת');
}

// =====================================================================================
// spCfgSet – סוגי כרטיסיות, פריטים ומחירון, פרטי העסק, הגדרות מייל (מנהל)
// =====================================================================================
function cleanTypes(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('bad-types', 'סוגי הכרטיסיות לא תקינים');
  const E = Object.entries(v);
  if (!E.length || E.length > 30) throw bad('bad-types', 'צריך בין 1 ל-30 סוגי כרטיסיות');
  const out = {};
  const rate = (x) => x === null || x === undefined || x === '' ? null : numIn(x, 0, 1000) ? x : undefined;
  for (const [k, P] of E) {
    const e = (why) => bad('bad-types', 'סוג כרטיסייה לא תקין (' + String(k).slice(0, 30) + '): ' + why);
    if (!KEY_RE.test(k)) throw e('מזהה');
    if (!P || typeof P !== 'object' || Array.isArray(P)) throw e('מבנה');
    for (const f of Object.keys(P)) if (!['n', 'price', 'pay', 'c', 'b', 'a3c', 'thin', 'thick', 'papers', 'col', 'ic'].includes(f)) throw e('שדה לא מוכר ' + String(f).slice(0, 10));
    const n = typeof P.n === 'string' ? P.n.trim() : '';
    if (!n || n.length > 40) throw e('שם');
    if (!numIn(P.price, 0.01, 1e6)) throw e('מחיר');
    const pay = P.pay === undefined ? 1 : P.pay;
    if (!intIn(pay, 1, 36)) throw e('תשלומים');
    const c = rate(P.c), b = rate(P.b), a3c = rate(P.a3c);
    if (c === undefined || b === undefined || a3c === undefined) throw e('מחיר לדף');
    if (c == null && b == null && a3c == null) throw e('צריך לפחות מחיר אחד לדף (A4 צבע, A4 שחור־לבן או A3 צבע)');
    const thin = P.thin === undefined || P.thin === null ? 0 : P.thin, thick = P.thick === undefined || P.thick === null ? 0 : P.thick;
    if (!numIn(thin, 0, 1000) || !numIn(thick, 0, 1000)) throw e('תוספת נייר');
    const col = P.col === undefined || P.col === '' ? 'var(--pr)' : P.col;
    if (typeof col !== 'string' || !COL_RE.test(col)) throw e('צבע');
    const o = { n, price: P.price, pay, c, b, thin, thick, col };
    if (a3c != null) o.a3c = a3c;
    if (P.ic !== undefined && P.ic !== '') { if (typeof P.ic !== 'string' || P.ic.length > 8 || /[<>"'&]/.test(P.ic)) throw e('סמל'); o.ic = P.ic; }
    if (P.papers !== undefined && P.papers !== null) o.papers = cleanPapers(P.papers, e);
    out[k] = o;
  }
  return out;
}
// רשימת הנייר של סוג (1.12.2026): [{ k, n, p, a3?, h? }] – 1 עד 30, מפתחות שונים
function cleanPapers(v, e) {
  if (!Array.isArray(v) || !v.length || v.length > 30) throw e('רשימת נייר (1 עד 30)');
  const ks = new Set();
  return v.map((x) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) throw e('נייר');
    for (const f of Object.keys(x)) if (!['k', 'n', 'p', 'a3', 'h'].includes(f)) throw e('שדה לא מוכר בנייר');
    if (typeof x.k !== 'string' || !PAPER_RE.test(x.k) || ks.has(x.k)) throw e('מזהה נייר');
    ks.add(x.k);
    const n = typeof x.n === 'string' ? x.n.trim() : '';
    if (!n || n.length > 60) throw e('שם נייר');
    if (!numIn(x.p, 0, 1000)) throw e('תוספת נייר');
    const o = { k: x.k, n, p: x.p };
    if (x.a3 !== undefined && x.a3 !== null && x.a3 !== '') { if (!numIn(x.a3, 0, 1000)) throw e('תוספת נייר A3'); o.a3 = x.a3; }
    if (x.h !== undefined && x.h !== null) { if (x.h !== 0 && x.h !== 1 && typeof x.h !== 'boolean') throw e('נייר כבד'); if (x.h) o.h = 1; }
    return o;
  });
}
function cleanItems(v, types) {
  if (!Array.isArray(v) || v.length > 200) throw bad('bad-items', 'רשימת הפריטים לא תקינה (עד 200)');
  const ids = new Set();
  return v.map((it) => {
    const e = (why) => bad('bad-items', 'פריט לא תקין: ' + why);
    if (!it || typeof it !== 'object' || Array.isArray(it)) throw e('מבנה');
    for (const f of Object.keys(it)) if (!['id', 'name', 'price', 'a3', 'mode', 'pk', 'ic'].includes(f)) throw e('שדה לא מוכר');
    if (typeof it.id !== 'string' || !/^[A-Za-z0-9_-]{1,30}$/.test(it.id) || ids.has(it.id)) throw e('מזהה');
    ids.add(it.id);
    const name = typeof it.name === 'string' ? it.name.trim() : '';
    if (!name || name.length > 60) throw e('שם');
    if (!numIn(it.price, 0, 1e5)) throw e('מחיר');
    if (!['page', 'unit', 'batch'].includes(it.mode)) throw e('אופן חיוב');
    const o = { id: it.id, name, price: it.price, mode: it.mode };
    if (it.a3 !== undefined && it.a3 !== null && it.a3 !== '') { if (!numIn(it.a3, 0, 1e5)) throw e('מחיר A3'); o.a3 = it.a3; }
    if (it.ic !== undefined && it.ic !== '' && it.ic !== null) { if (typeof it.ic !== 'string' || it.ic.length > 8 || /[<>"'&]/.test(it.ic)) throw e('סמל'); o.ic = it.ic; }
    if (it.pk !== undefined && it.pk !== '' && it.pk !== null) { if (typeof it.pk !== 'string' || !types[it.pk]) throw e('סוג כרטיסייה'); o.pk = it.pk; }
    return o;
  });
}
function cleanBiz(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw bad('bad-biz', 'פרטי העסק לא תקינים');
  const L = { name: 60, phone: 30, email: 200, addr: 150, site: 150 };
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (!L[k]) throw bad('bad-biz', 'שדה לא מוכר בפרטי העסק');
    const s = str(x, L[k], 'bad-biz', 'פרטי העסק לא תקינים');
    if (k === 'email' && s && !EM_RE.test(s)) throw bad('bad-biz', 'אימייל העסק לא תקין');
    if (k === 'site' && s && !/^https:\/\/[^\s<>"]+$/.test(s)) throw bad('bad-biz', 'כתובת האתר חייבת להתחיל ב-https://');
    if (/[\r\n]/.test(s)) throw bad('bad-biz', 'פרטי העסק לא תקינים');
    out[k] = s;
  }
  return out;
}
// האפליקציה הקודמת שולחת סוגים בלי papers ופריטים בלי a3 / ic: שומרים את מה שכבר שמור, כדי שעריכה במסך הישן לא תמחק אותם.
// thin / thick שהשתנו במסך הישן מעדכנים את "כרומו דק" / "כרומו עבה" ברשימה השמורה.
function keepPapers(out, raw, curTypes) {
  for (const [k, P] of Object.entries(out)) {
    const C0 = curTypes && curTypes[k];
    if (P.papers || raw[k].papers !== undefined || !C0 || !Array.isArray(C0.papers)) continue;
    P.papers = C0.papers.map((x) => {
      const y = Object.assign({}, x);
      if ((x.k === 'thin' || x.k === 'thick') && P[x.k] !== (C0[x.k] == null ? 0 : C0[x.k])) y.p = P[x.k];
      return y;
    });
  }
  return out;
}
function keepItemFields(out, raw, curItems) {
  return out.map((o, j) => {
    const old = (curItems || []).find((i) => i.id === o.id);
    if (!old) return o;
    if (raw[j].a3 === undefined && old.a3 != null && old.a3 !== '') o.a3 = old.a3;
    if (raw[j].ic === undefined && old.ic) o.ic = old.ic;
    return o;
  });
}
async function spCfgSet(request) {
  const { who, db } = await gate(request, { mgr: true });
  const input = inputObject(request);
  onlyKeys(input, ['types', 'items', 'biz', 'mail', 'wa', 'minp']);
  const ref = db.doc('spcfg/main');
  const cur = cfgFrom(await ref.get());
  const upd = {};
  if (input.types !== undefined) {
    upd.types = keepPapers(cleanTypes(input.types), input.types, cur.types);
    for (const k of Object.keys(cur.types)) {
      if (upd.types[k]) continue;
      const used = await db.collection('spp').where('t', '==', k).limit(1).get();
      if (!used.empty) throw pre('type-in-use', 'לא ניתן למחוק סוג שנמכרו ממנו חבילות');
    }
  }
  const types = upd.types || cur.types;
  if (input.items !== undefined) upd.items = keepItemFields(cleanItems(input.items, types), input.items, cur.items);
  else if (upd.types && cur.items.some((it) => it.pk && !types[it.pk])) throw bad('bad-items', 'יש פריטים ששייכים לסוג שנמחק');
  if (input.biz !== undefined) upd.biz = cleanBiz(input.biz);
  if (input.mail !== undefined) {
    const M = mailMod();
    if (!M || typeof M.cfgMail !== 'function') throw pre('mail-not-ready', 'הגדרות המייל עוד לא זמינות');
    upd.mail = await M.cfgMail(input.mail);
  }
  if (input.wa !== undefined) upd.wa = require('./lib/sp-wa').cfgWa(input.wa);
  if (input.minp !== undefined) {
    if (!intIn(input.minp, 0, C.MINP_MAX)) throw bad('bad-minp', `מינימום הדפים: מספר שלם בין 0 ל-${C.MINP_MAX}`);
    upd.minp = input.minp;
  }
  const keys = Object.keys(upd);
  if (!keys.length) throw bad('bad-input', 'אין מה לעדכן');
  // הגירה (mig25–27) נשמרת עם השמירה הראשונה של המנהל: הסוגים והפריטים אחרי ההגירה, ו-mig – כדי שלא תוחל שוב (פריט שנמחק לא חוזר)
  // אפליקציה ישנה (בלי הגירה בזיכרון) שולחת סוגים / פריטים לפני ההגירה – לכן ההגירה מוחלת על מה שנשמר בפועל.
  // migCfg אידמפוטנטית (נייר רק לסוג בלי papers, מחיר רק אם הוא ברירת המחדל הישנה, פריט רק אם חסר לפי סוג + שם).
  // פריטים: אם האפליקציה שלחה כבר פריטי הגירה (m25b / m26i / m27b1) – היא עבדה אחרי ההגירה, ופריט שהמנהל מחק לא מוחזר.
  if (cur.mig0 < cur.mig) {
    const sentMig = Array.isArray(upd.items) && upd.items.some((i) => /^(m25b|m26i|m27b)\d+$/.test(i.id));
    const M = C.migCfg({ types: upd.types || cur.types, items: upd.items || cur.items, mig: cur.mig0 });
    // אפליקציה חדשה ששלחה סוגים אחרי הגירה – נשמרים כמו שנשלחו (מחיר שהמנהל קבע, גם 0.75, לא נדרס)
    if (!sentMig || !upd.types) { upd.types = M.types; if (!keys.includes('types')) keys.push('types'); }
    if (!sentMig) { upd.items = M.items; if (!keys.includes('items')) keys.push('items'); }
    upd.mig = cur.mig; keys.push('mig');
  }
  await ref.set(Object.assign(upd, { ut: Date.now(), uby: who.uid }), { mergeFields: keys.concat(['ut', 'uby']) });
  return { ok: true, keys };
}

// =====================================================================================
// spLoad – מכירת כרטיסייה (יתרת פתיחה = מחיר הסוג, לפני מע"מ, כמו במקור)
// =====================================================================================
async function spLoad(request, o) {
  const { who, db } = await gate(request);
  const input = inputObject(request);
  const mail = takeMail(input);
  onlyKeys(input, ['c', 'cust', 't', 'start', 'paid', 'reqId']);
  const reqId = reqIdOf(input.reqId);
  const now = (o && o.now) || Date.now();
  const today = C.ilDay(now);
  if (typeof input.t !== 'string' || !KEY_RE.test(input.t)) throw bad('bad-type', 'סוג החבילה לא תקין');
  let start = today;
  if (input.start !== undefined && input.start !== '') {
    if (!C.validDay(input.start) || input.start < '2000-01-01' || input.start > C.addYears(today, 1)) throw bad('bad-start', 'תאריך הרכישה לא תקין');
    start = input.start;
  }
  if (input.paid !== undefined && typeof input.paid !== 'boolean') throw bad('bad-input', 'ערך לא תקין');
  const paid = input.paid === true;
  let cid = null, nc = null;
  if (input.c !== undefined && input.cust !== undefined) throw bad('bad-input', 'לקוח קיים או חדש – לא שניהם');
  if (input.c !== undefined) cid = idOf(input.c, 'no-cust');
  else if (input.cust && typeof input.cust === 'object' && !Array.isArray(input.cust)) {
    const x = input.cust;
    for (const k of Object.keys(x)) if (!['n', 'ph', 'em', 'noMail', 'ch'].includes(k)) throw bad('bad-input', 'שדה לא מוכר בלקוח');
    nc = { n: nameOf(x.n), ph: phoneOf(x.ph), em: emailOf(x.em), noMail: x.noMail === true, at: now, by: who.uid };
    if (x.ch !== undefined) nc.ch = chIn(x.ch);
    cid = 'c_' + reqId;
  } else throw bad('no-cust', 'בחר לקוח או הזן שם לקוח חדש');

  const logRef = db.doc('spl/r_' + reqId), pRef = db.doc('spp/p_' + reqId), cRef = db.doc('spc/' + cid), cfgRef = db.doc('spcfg/main');
  const r = await db.runTransaction(async (tx) => {
    const [ls, cs, cfs] = await Promise.all([tx.get(logRef), tx.get(cRef), tx.get(cfgRef)]);
    const d = dupOf(ls, 'load');
    if (d) return { dup: true, id: logRef.id, p: d.p, c: d.c, price: d.amt, bal: d.amt, exp: d.exp };
    const P = cfgFrom(cfs).types[input.t];
    if (!P) throw bad('bad-type', 'סוג החבילה לא קיים');
    if (nc) { if (cs.exists) throw bad('reqid-reused', 'מזהה הפעולה כבר שימש לפעולה אחרת'); tx.create(cRef, nc); }
    else if (!cs.exists || cs.get('off') === true) throw nf('no-cust', 'הלקוח לא נמצא');
    const price = C.ag(P.price), exp = C.addYears(start, C.YEARS);
    if (!(price > 0 && price <= MAX_AG)) throw bad('bad-type', 'מחיר החבילה לא תקין');
    tx.create(pRef, Object.assign({ c: cid, t: input.t, tn: P.n, start, exp, price, bal: price, pay: P.pay || 1, nt: {}, at: now, by: who.uid }, paid ? { paid: true, paidAt: now, paidBy: who.uid } : {}));
    tx.create(logRef, { p: pRef.id, c: cid, k: 'load', tn: P.n, amt: price, bal: price, exp, at: now, by: who.uid, reqId });
    return { id: logRef.id, p: pRef.id, c: cid, price, bal: price, exp };
  });
  if (r.dup) return Object.assign({ ok: true }, r);
  const h = await runHook(o, { kind: 'load', bizId: who.bizId, biz: who.biz, uid: who.uid, role: who.role, p: r.p, c: r.c, l: r.id, mail, now });
  return Object.assign({ ok: true }, r, h);
}

// =====================================================================================
// spUse – רישום הדפסה: העלות מחושבת כאן בלבד (cost() של המקור), בדיקת תוקף ויתרה, ניכוי בטרנזקציה
// =====================================================================================
async function spUse(request, o) {
  const { who, db } = await gate(request);
  const input = inputObject(request);
  const mail = takeMail(input);
  onlyKeys(input, ['p', 'size', 'mode', 'paper', 'qty', 'pq', 'act', 'item', 'iq', 'items', 'note', 'reqId']);
  const reqId = reqIdOf(input.reqId);
  const p = idOf(input.p, 'no-pack');
  const act = input.act === undefined || input.act === '' || input.act === null ? '' : idOf(input.act, 'bad-item');
  const item = act || input.item === undefined || input.item === '' || input.item === null ? '' : idOf(input.item, 'bad-item');
  const size = input.size === undefined ? 'A4' : input.size;
  if (!['A4', 'A3'].includes(size)) throw bad('bad-size', 'גודל לא תקין');
  const mode = input.mode === undefined && act ? 'c' : input.mode;
  if (!['c', 'b'].includes(mode)) throw bad('bad-mode', 'סוג הדפסה לא תקין');
  const paper = input.paper === undefined ? 'reg' : input.paper;
  if (typeof paper !== 'string' || !PAPER_RE.test(paper)) throw bad('bad-paper', 'סוג נייר לא תקין');
  // qty 0 – רק בהדפסה רגילה (לא סוג פעילות); checkUse מאשר אותו רק כשהמינימום בהגדרות 0 ויש תוספת בעלות גדולה מ-0
  if (!intIn(input.qty, act ? 1 : 0, 100000)) throw bad('bad-qty', 'כמות לא תקינה');
  const iq = input.iq === undefined || input.iq === null ? 1 : input.iq;
  if (!intIn(iq, 1, 10000)) throw bad('bad-iq', 'כמות יחידות לא תקינה');
  // pq – כמות גיליונות הנייר (ריק / 0 = כמות הדפים). כמו בקובץ: נשמר רק כשהוא קטן מכמות הדפים; בסוג פעילות – לא רלוונטי
  const pq0 = input.pq === undefined || input.pq === null ? 0 : input.pq;
  if (!intIn(pq0, 0, 100000)) throw bad('bad-pq', 'כמות גיליונות לא תקינה');
  const pq = !act && pq0 > 0 && pq0 < input.qty ? pq0 : 0;
  // items – כמה תוספות להדפסה רגילה (הקובץ); item + iq – תוספת אחת (האפליקציה הקודמת). לא שניהם
  let its = null;
  if (input.items !== undefined && input.items !== null) {
    if (input.item !== undefined && input.item !== '' && input.item !== null) throw bad('bad-input', 'תוספת אחת או רשימה – לא שניהם');
    if (!Array.isArray(input.items) || input.items.length > 30) throw bad('bad-item', 'רשימת התוספות לא תקינה');
    const seen = new Set();
    its = act ? [] : input.items.map((y) => {
      if (!y || typeof y !== 'object' || Array.isArray(y) || Object.keys(y).some((k) => !['id', 'iq'].includes(k))) throw bad('bad-item', 'תוספת לא תקינה');
      const id = idOf(y.id, 'bad-item');
      if (seen.has(id)) throw bad('bad-item', 'תוספת כפולה');
      seen.add(id);
      const q = y.iq === undefined || y.iq === null ? 1 : y.iq;
      if (!intIn(q, 1, 10000)) throw bad('bad-iq', 'כמות יחידות לא תקינה');
      return { id, iq: q };
    });
  }
  const note = noteOf(input.note);
  const x = its ? { act, items: its, size, mode, paper, qty: input.qty, pq } : { act, item, iq, size, mode, paper, qty: input.qty, pq };
  const now = (o && o.now) || Date.now();
  const today = C.ilDay(now);

  await W.wipeOne(db, p, now, who.uid); // תפוגה (כמו במקור): כרטיסייה שפג תוקפה מאופסת לפני הפעולה
  const logRef = db.doc('spl/r_' + reqId), pRef = db.doc('spp/' + p), cfgRef = db.doc('spcfg/main');
  const r = await db.runTransaction(async (tx) => {
    const [ls, ps, cfs] = await Promise.all([tx.get(logRef), tx.get(pRef), tx.get(cfgRef)]);
    const d = dupOf(ls, 'use', (v) => v.p === p);
    if (d) return { dup: true, id: logRef.id, cost: d.cost, bal: d.bal, low: false };
    if (!ps.exists) throw nf('no-pack', 'החבילה לא נמצאה');
    const pk = ps.data();
    const cfg = cfgFrom(cfs), P = cfg.types[pk.t];
    if (!act && P && !C.paperOk(P, paper)) throw bad('bad-paper', 'סוג נייר לא תקין');
    const err = C.checkUse(x, { t: pk.t, bal: pk.bal, exp: pk.exp }, P, cfg.items, today, cfg.minp);
    if (err) throw pre(err.reason, err.msg);
    const cost = C.totAg(x, P, cfg.items);
    const bal = pk.bal - cost;
    const low = !(pk.bal * 10 <= pk.price) && bal * 10 <= pk.price;
    const rec = { p, c: pk.c, k: 'use', size, mode, paper, qty: x.qty, cost, amt: -cost, bal, note, at: now, by: who.uid, reqId, void: false };
    if (act) { const it = cfg.items.find((i) => i.id === act); Object.assign(rec, { act, actName: it.name }); }
    if (item && !its) { const it = cfg.items.find((i) => i.id === item); if (it) Object.assign(rec, { item, itemName: it.name, iq }); }
    if (its && its.length) { const L = its.map((y) => { const it = cfg.items.find((i) => i.id === y.id); return it ? { id: y.id, name: it.name, iq: y.iq } : null; }).filter(Boolean); if (L.length) rec.items = L; }
    if (!act) { if (pq) rec.pq = pq; const pp = C.papersOf(P).find((z) => z.k === paper); if (pp && paper !== 'reg') rec.pn = pp.n; }
    tx.update(pRef, { bal, ut: now });
    tx.create(logRef, rec);
    return { id: logRef.id, p, c: pk.c, cost, bal, low };
  });
  if (r.dup) return { ok: true, dup: true, id: r.id, cost: r.cost, bal: r.bal, low: false };
  const h = await runHook(o, { kind: 'use', bizId: who.bizId, biz: who.biz, uid: who.uid, role: who.role, p: r.p, c: r.c, l: r.id, mail, now, low: r.low });
  return Object.assign({ ok: true, id: r.id, cost: r.cost, bal: r.bal, low: r.low }, h);
}

// =====================================================================================
// spVoid – ביטול הדפסה (מנהל): הסכום חוזר ליתרה, פעם אחת בלבד
// =====================================================================================
async function spVoid(request, o) {
  const { who, db } = await gate(request, { mgr: true });
  const input = inputObject(request);
  const mail = takeMail(input);
  onlyKeys(input, ['l', 'note', 'reqId']);
  const reqId = reqIdOf(input.reqId);
  const l = idOf(input.l);
  const note = noteOf(input.note);
  const now = (o && o.now) || Date.now();
  const vRef = db.doc('spl/r_' + reqId), oRef = db.doc('spl/' + l);
  if (vRef.id === oRef.id) throw bad('reqid-reused', 'מזהה הפעולה כבר שימש לפעולה אחרת');
  const r = await db.runTransaction(async (tx) => {
    const [vs, os] = await Promise.all([tx.get(vRef), tx.get(oRef)]);
    const d = dupOf(vs, 'void', (v) => v.of === l);
    if (d) return { dup: true, id: vRef.id, cost: d.cost, bal: d.bal };
    if (!os.exists) throw nf('bad-id', 'הפעולה לא נמצאה');
    const ol = os.data();
    if (ol.k !== 'use') throw pre('not-use', 'אפשר לבטל רק רישום הדפסה');
    if (ol.void === true) throw pre('already-void', 'הפעולה כבר בוטלה');
    const pRef = db.doc('spp/' + ol.p);
    const ps = await tx.get(pRef);
    if (!ps.exists) throw nf('no-pack', 'החבילה לא נמצאה');
    if (C.daysLeft(ps.get('exp'), C.ilDay(now)) < 0) throw pre('expired', EXPIRED_MSG); // החלטת המשתמש: כרטיסייה שפגה סגורה
    const bal = ps.get('bal') + ol.cost;
    tx.update(pRef, { bal, ut: now });
    tx.update(oRef, { void: true, voidAt: now, voidBy: who.uid, voidId: vRef.id });
    tx.create(vRef, { p: ol.p, c: ps.get('c'), k: 'void', of: l, cost: ol.cost, amt: ol.cost, bal, note, at: now, by: who.uid, reqId });
    return { id: vRef.id, p: ol.p, c: ps.get('c'), cost: ol.cost, bal };
  });
  if (r.dup) return { ok: true, dup: true, id: r.id, cost: r.cost, bal: r.bal };
  const h = await runHook(o, { kind: 'void', bizId: who.bizId, biz: who.biz, uid: who.uid, role: who.role, p: r.p, c: r.c, l: r.id, mail, now });
  return Object.assign({ ok: true, id: r.id, cost: r.cost, bal: r.bal }, h);
}

// =====================================================================================
// spAdj – תיקון יתרה (delta באגורות, ±) או העברת כרטיסייה ללקוח אחר (to). מנהל
// =====================================================================================
async function spAdj(request, o) {
  const { who, db } = await gate(request, { mgr: true });
  const input = inputObject(request);
  const mail = takeMail(input);
  onlyKeys(input, ['p', 'delta', 'to', 'start', 'note', 'reqId']);
  const reqId = reqIdOf(input.reqId);
  const p = idOf(input.p, 'no-pack');
  if (input.start !== undefined) return spStart(who, db, input, reqId, p, o);
  const isMove = input.to !== undefined;
  if (isMove === (input.delta !== undefined)) throw bad('bad-input', 'צריך תיקון יתרה או העברה – אחד מהם');
  const to = isMove ? idOf(input.to, 'no-cust') : null;
  const delta = input.delta;
  if (!isMove && (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > MAX_AG)) throw bad('bad-delta', 'סכום התיקון לא תקין (אגורות, שלם, לא 0)');
  const note = noteOf(input.note, !isMove);
  const now = (o && o.now) || Date.now();
  await W.wipeOne(db, p, now, who.uid); // תפוגה: כמו ב-spUse
  const logRef = db.doc('spl/r_' + reqId), pRef = db.doc('spp/' + p), tRef = isMove ? db.doc('spc/' + to) : null;
  const r = await db.runTransaction(async (tx) => {
    const [ls, ps, ts] = await Promise.all([tx.get(logRef), tx.get(pRef), tRef ? tx.get(tRef) : Promise.resolve(null)]);
    const d = dupOf(ls, 'adj', (v) => v.p === p && (isMove ? v.to === to : v.amt === delta));
    if (d) return { dup: true, id: logRef.id, bal: d.bal, c: d.c };
    if (!ps.exists) throw nf('no-pack', 'החבילה לא נמצאה');
    const pk = ps.data();
    if (C.daysLeft(pk.exp, C.ilDay(now)) < 0) throw pre('expired', EXPIRED_MSG); // החלטת המשתמש: כרטיסייה שפגה סגורה
    if (isMove) {
      if (!ts.exists || ts.get('off') === true) throw nf('no-cust', 'הלקוח לא נמצא');
      if (to === pk.c) throw bad('same-cust', 'בחר לקוח אחר כדי להעביר אליו את החבילה');
      tx.update(pRef, { c: to, owners: FieldValue.arrayUnion({ from: pk.c, to, at: now, by: who.uid }), ut: now });
      tx.create(logRef, { p, c: to, k: 'adj', from: pk.c, to, amt: 0, bal: pk.bal, note, at: now, by: who.uid, reqId });
      return { id: logRef.id, p, c: to, bal: pk.bal };
    }
    const bal = pk.bal + delta;
    if (bal < 0) throw pre('neg-balance', 'היתרה לא יכולה לרדת מתחת לאפס');
    if (bal > MAX_AG) throw bad('bad-delta', 'סכום התיקון לא תקין');
    tx.update(pRef, { bal, ut: now });
    tx.create(logRef, { p, c: pk.c, k: 'adj', amt: delta, bal, note, at: now, by: who.uid, reqId });
    return { id: logRef.id, p, c: pk.c, bal };
  });
  if (r.dup) return { ok: true, dup: true, id: r.id, bal: r.bal, c: r.c };
  const h = await runHook(o, { kind: 'adj', bizId: who.bizId, biz: who.biz, uid: who.uid, role: who.role, p: r.p, c: r.c, l: r.id, mail, now });
  return Object.assign({ ok: true, id: r.id, bal: r.bal, c: r.c }, h);
}

// שינוי תאריך הרכישה של חבילה (2.12.2026, בקשת בעל העסק): spAdj({ p, start, note?, reqId }). מנהל.
// התוקף מחושב מחדש מהתאריך החדש לפי אותו כלל של spLoad (start + C.YEARS שנים). המחיר והיתרה לא משתנים.
// חסום: חבילה שפג תוקפה (כולל כזו שהיתרה שלה נמחקה בתום התוקף), ותאריך שהתוקף החדש שלו כבר עבר (היה מוחק את היתרה).
// נרשם ביומן: k:'adj', amt:0, start/start0, exp/exp0. בלי מייל ללקוח. התזכורות על תפוגה (nt.e30/e7) מתאפסות, כי התאריך השתנה.
async function spStart(who, db, input, reqId, p, o) {
  const now = (o && o.now) || Date.now();
  const today = C.ilDay(now);
  const start = input.start;
  if (typeof start !== 'string' || !C.validDay(start) || start < '2000-01-01' || start > C.addYears(today, 1)) throw bad('bad-start', 'תאריך הרכישה לא תקין');
  if (input.delta !== undefined || input.to !== undefined) throw bad('bad-input', 'שינוי תאריך – בלי תיקון יתרה או העברה באותה פעולה');
  const note = noteOf(input.note, false);
  const exp = C.addYears(start, C.YEARS);
  if (C.daysLeft(exp, today) < 0) throw bad('start-expired', 'בתאריך הזה התוקף של החבילה כבר עבר. בחר תאריך מאוחר יותר');
  await W.wipeOne(db, p, now, who.uid); // חבילה שפגה: היתרה נמחקת כמו בכל פעולה, והשינוי נחסם למטה
  const logRef = db.doc('spl/r_' + reqId), pRef = db.doc('spp/' + p);
  const r = await db.runTransaction(async (tx) => {
    const [ls, ps] = await Promise.all([tx.get(logRef), tx.get(pRef)]);
    const d = dupOf(ls, 'adj', (v) => v.p === p && v.start === start);
    if (d) return { dup: true, id: logRef.id, c: d.c, bal: d.bal, start: d.start, exp: d.exp };
    if (!ps.exists) throw nf('no-pack', 'החבילה לא נמצאה');
    const pk = ps.data() || {};
    if (Number.isInteger(pk.wiped) && pk.wiped > 0) throw pre('wiped', 'תוקף החבילה פג והיתרה נמחקה – אי אפשר לשנות את תאריך הרכישה');
    if (!C.validDay(pk.exp) || C.daysLeft(pk.exp, today) < 0) throw pre('expired', EXPIRED_MSG);
    if (pk.start === start) throw bad('same-start', 'זה כבר תאריך הרכישה של החבילה');
    tx.update(pRef, { start, exp, ut: now, 'nt.e30': FieldValue.delete(), 'nt.e7': FieldValue.delete(), 'nt.e30F': FieldValue.delete(), 'nt.e7F': FieldValue.delete() });
    const rec = { p, c: pk.c, k: 'adj', amt: 0, bal: pk.bal, start, exp, at: now, by: who.uid, reqId };
    if (C.validDay(pk.start)) rec.start0 = pk.start;
    if (C.validDay(pk.exp)) rec.exp0 = pk.exp;
    if (note) rec.note = note;
    tx.create(logRef, rec);
    return { id: logRef.id, c: pk.c, bal: pk.bal, start, exp };
  });
  return Object.assign({ ok: true }, r);
}

// =====================================================================================
// spImport – ייבוא לקוחות (mode 'c': שם, טלפון, אימייל) או חבילות (mode 'p': שם לקוח, סוג חבילה, תאריך רכישה, יתרה). מנהל
// כמו importRows של המקור: שורת כותרת מדולגת; לקוח קיים (שם/טלפון) מדולג; חבילה ללקוח שלא קיים – נוצר לקוח. בלי מיילים.
// =====================================================================================
// עמודה רביעית (רשות) בייבוא לקוחות: ערוץ. ריק = לא נשמר (ברירת המחדל המחושבת)
const CH_IMP = { mail: 'mail', 'מייל': 'mail', 'אימייל': 'mail', email: 'mail', wa: 'wa', whatsapp: 'wa', 'וואטסאפ': 'wa', 'ווצאפ': 'wa', both: 'both', 'שניהם': 'both', none: 'none', 'בלי': 'none', 'ללא': 'none' };
function chImp(v) {
  const k = String(v || '').trim().toLowerCase();
  if (!k) return '';
  if (!CH_IMP[k]) throw bad('bad-ch', 'ערוץ לא מוכר "' + k.slice(0, 20) + '" (מייל / וואטסאפ / שניהם / בלי)');
  return CH_IMP[k];
}
async function spImport(request, o) {
  const { who, db } = await gate(request, { mgr: true });
  const input = inputObject(request);
  onlyKeys(input, ['mode', 'rows', 'line0', 'reqId']);
  const reqId = reqIdOf(input.reqId);
  const mode = input.mode;
  if (!['c', 'p'].includes(mode)) throw bad('bad-mode-imp', 'סוג ייבוא לא תקין');
  let rows = input.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > IMP_MAX
    || rows.some((r) => !Array.isArray(r) || r.length > 10 || r.some((c) => typeof c !== 'string' || c.length > 300))) {
    throw bad('bad-rows', `השורות לא תקינות (עד ${IMP_MAX} שורות בכל שליחה)`);
  }
  const line0 = input.line0 === undefined ? 1 : input.line0;
  if (!intIn(line0, 1, 1e6)) throw bad('bad-input', 'מספר שורה לא תקין');
  rows = rows.map((r) => r.map((c) => c.trim()));
  let off = line0;
  if (/שם|לקוח|name|customer/i.test(rows[0][0] || '') && !/^\d/.test(rows[0][0])) { rows = rows.slice(1); off = line0 + 1; }
  const now = (o && o.now) || Date.now();
  const today = C.ilDay(now);
  const mRef = db.doc('spl/r_' + reqId), cfgRef = db.doc('spcfg/main');
  const r = await db.runTransaction(async (tx) => {
    const [ms, cfs, csnap] = await Promise.all([tx.get(mRef), tx.get(cfgRef), tx.get(db.collection('spc').limit(5000))]);
    const d = dupOf(ms, 'imp', (v) => v.mode === mode);
    if (d) return { dup: true, added: d.added, made: d.made, skipped: d.skipped, err: [] };
    const types = cfgFrom(cfs).types;
    const list = csnap.docs.filter((x) => x.get('off') !== true).map((x) => ({ id: x.id, n: x.get('n'), ph: x.get('ph') }));
    const err = [];
    let added = 0, skipped = 0, made = 0;
    const base = { at: now, by: who.uid, imp: reqId };
    const newCust = (i, n, ph, em, ch) => {
      const ref = db.doc('spc/i_' + reqId + '_c' + i);
      tx.create(ref, Object.assign({ n, ph, em, noMail: false }, ch ? { ch } : {}, base));
      list.push({ id: ref.id, n, ph });
      return ref.id;
    };
    rows.forEach((row, i) => {
      const ln = i + off;
      const name = row[0] || '';
      if (mode === 'c') {
        if (!name) { err.push(`שורה ${ln}: חסר שם`); return; }
        let n, ph, em, ch;
        try { n = nameOf(name); ph = phoneOf(row[1] || ''); em = emailOf(row[2] || ''); ch = chImp(row[3]); } catch (e) { err.push(`שורה ${ln}: ${e.message}`); return; }
        if (C.findCust(list, n, ph)) { skipped++; return; }
        newCust(i, n, ph, em, ch); added++;
        return;
      }
      if (!name) { err.push(`שורה ${ln}: חסר שם לקוח`); return; }
      let n; try { n = nameOf(name); } catch (e) { err.push(`שורה ${ln}: ${e.message}`); return; }
      const t = C.findType(types, row[1]);
      if (!t) { err.push(`שורה ${ln}: סוג חבילה לא מוכר "${String(row[1] || '').slice(0, 40)}"`); return; }
      const dt = C.normDate(row[2], today);
      if (!dt || dt < '2000-01-01' || dt > C.addYears(today, 1)) { err.push(`שורה ${ln}: תאריך לא תקין "${String(row[2] || '').slice(0, 20)}"`); return; }
      const P = t[1], price = C.ag(P.price);
      let bal = C.parseBal(row[3]);
      if (bal === null) bal = price;
      if (Number.isNaN(bal) || bal > MAX_AG) { err.push(`שורה ${ln}: יתרה לא תקינה "${String(row[3] || '').slice(0, 20)}"`); return; }
      let c = C.findCust(list, n, '');
      const cid = c ? c.id : newCust(i, n, '', '');
      if (!c) made++;
      const pid = 'i_' + reqId + '_' + i, exp = C.addYears(dt, C.YEARS);
      tx.create(db.doc('spp/' + pid), Object.assign({ c: cid, t: t[0], tn: P.n, start: dt, exp, price, bal, pay: P.pay || 1, nt: {} }, base));
      tx.create(db.doc('spl/' + pid), Object.assign({ p: pid, c: cid, k: 'load', tn: P.n, amt: bal, bal, exp, note: 'ייבוא', reqId }, base));
      added++;
    });
    tx.create(mRef, { k: 'imp', mode, added, made, skipped, errN: err.length, amt: 0, at: now, by: who.uid, reqId });
    return { added, made, skipped, err: err.slice(0, 50) };
  });
  return Object.assign({ ok: true }, r);
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`sp: ${name} failed`, { name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});

// שלב 4: פונקציות שעשויות לשלוח מייל ללקוח (lib/sp-mail.js) – צריכות את סודות Gmail וה-SMTP
const MAIL_SECRETS = (() => { const M = mailMod(); return M && Array.isArray(M.SECRETS) ? M.SECRETS : []; })();
const mo = MAIL_SECRETS.length ? { secrets: MAIL_SECRETS } : {};
exports.spCust = onCall(wrap('spCust', (r) => spCust(r)));
exports.spCfgSet = onCall(wrap('spCfgSet', (r) => spCfgSet(r)));
exports.spLoad = onCall(mo, wrap('spLoad', (r) => spLoad(r)));
exports.spUse = onCall(mo, wrap('spUse', (r) => spUse(r)));
exports.spVoid = onCall(mo, wrap('spVoid', (r) => spVoid(r)));
exports.spAdj = onCall(mo, wrap('spAdj', (r) => spAdj(r)));
exports.spImport = onCall({ timeoutSeconds: 120 }, wrap('spImport', (r) => spImport(r)));

// לבדיקות: o = { now, hook } (hook: null = בלי מיילים; { after } = מדומה)
Object.defineProperty(exports, '_core', { enumerable: false, value: {
  gate, cfgFrom, cleanTypes, cleanItems, cleanBiz, mailMod,
  call: {
    spCust: () => wrap('spCust', (r) => spCust(r)),
    spCfgSet: () => wrap('spCfgSet', (r) => spCfgSet(r)),
    spLoad: (o) => wrap('spLoad', (r) => spLoad(r, o)),
    spUse: (o) => wrap('spUse', (r) => spUse(r, o)),
    spVoid: (o) => wrap('spVoid', (r) => spVoid(r, o)),
    spAdj: (o) => wrap('spAdj', (r) => spAdj(r, o)),
    spImport: (o) => wrap('spImport', (r) => spImport(r, o)),
  },
} });
