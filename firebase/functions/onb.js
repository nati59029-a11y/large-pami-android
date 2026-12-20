'use strict';
// שאלון לקוח חדש (שלב 2א, 19.12.2026, החלטות בעל המוצר 1–15 ב-03-החלטות.md).
//   onbCreate  (מנהל־על בלבד) – שאלון לעסק קיים: אסימון אקראי (24 בתים), תוקף 14 יום, סטטוס sent. מחזיר קישור לדף onb.html.
//              עסק שכבר פועל (או מנהל־על ביקש) – mode='proposal': בסוף נוצרת רק הצעה בתור, ושום דבר בעסק לא משתנה.
//              שאלון פתוח קודם לאותו עסק – מסומן replaced, והתשובות שלו עוברות לחדש (הקישור הישן מפסיק לעבוד).
//   onbLoad / onbSave / onbSubmit – ציבוריות, בלי התחברות, רק לפי האסימון שבקישור. האסימון לא נשמר במסד: מזהה המסמך = sha256 שלו.
//              onbSave: רק מזהי שאלות שקיימים במאגר, ערכים מתוך האפשרויות (או "dk"), טקסט עד 500 תווים, עד 60 תשובות בקריאה,
//              מגבלת קצב למסמך (500 שמירות בשעה) ולכתובת IP (בזיכרון המופע). אסימון פג / לא קיים / נסגר – שגיאה.
//              onbSubmit: המשמעות מחושבת בשרת בלבד (lib/onb-core.js) לפי התשובות והתנאים. preview:true – רק הסיכום, בלי לשנות.
//                mode='new': תוספות סטנדרטיות (STD בלבד) נדלקות מיד במסמך העסק + audit; קטגוריות – b/{bizId}.onbCats (רשימה להוספה,
//                  האפליקציה של המנהל מוסיפה רק שמות שלא קיימים, בלי לשנות/למחוק – הקטגוריות נשמרות במכשיר ולא בשרת);
//                  תוספות בתשלום ושאר התוספות → onbq (kind 'paid'); "אחר", admin, טקסט חופשי, "לא יודע", new:* → onbq (kind 'handle').
//                mode='proposal': רק onbq (kind 'prop') עם כל התוצאה. אחרי submit האסימון סגור לעריכה; submit חוזר מחזיר את אותו סיכום.
//   onbAdmin (מנהל־על) – act: list | get | approve | reject | done | revoke | price.
//              approve של 'paid' מדליק דרך setBusinessFeatures הקיים (מנהל־על, audit). approve של 'prop' – כמו submit במצב new.
// סבב 1 (תיקונים): mode נבחר בדיאלוג (new מותר רק לעסק חדש – isNewBiz); בהגשה isNewBiz נבדק שוב (אחרת הצעה); תוספת שכבויה במפורש
//   לא נדלקת בהגשה (heldOff → onbq prop 'held'); approve/reject בטרנזקציה על סטטוס הפריט; הצעה לא מוחלת על לארג' פעמי; preview רק boolean.
// שלב 2ב: onbMine (מנהל העסק – באנר באפליקציה, אסימון חדש לאותו שאלון), onbRemind (מתוזמנת – תזכורת אחת אחרי 48 שעות: התראה למנהל־על
//   ומייל ללקוח עם קישור חדש), b/{bizId}.onbOpen (תוקף השאלון הפתוח, רק השרת כותב – האפליקציה שואלת את onbMine רק כשיש ערך).
// האוספים onb, onbq, onbcfg – בשורש, נכתבים רק מהשרת. אין להם כלל ב-firestore.rules, ולכן הכלל הסוגר חוסם כל קריאה/כתיבה מהאפליקציה;
// מנהל־על קורא אותם רק דרך onbAdmin. בכלי ההעברה – SHARED (טבלאות שרת משותפות לכל העסקים).

const crypto = require('node:crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { onCall, LEGACY_REGION } = require('./lib/region');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const T = require('./lib/tenant');
const { inputObject } = require('./lib/roles');
const C = require('./lib/onb-core');

const INVITE_SITE = defineString('INVITE_SITE', { default: '', description: 'שם אתר גרסת המחשב (בלי .web.app) – שם נמצא welcome.html' });
const SITE_RE = /^[a-z0-9-]{1,63}$/;
const TTL = 14 * 86400000;          // החלטה 3: 14 יום
const NEW_WINDOW = 30 * 86400000;   // הנחה: עסק שנפתח ב-30 הימים האחרונים ועוד לא הגיש שאלון = "חדש". אחרת – הצעה בלבד
const TOK_RE = /^[A-Za-z0-9_-]{32}$/;
const SAVE_MAX_KEYS = 60, ANS_MAX = 900, SAVE_PER_HOUR = 500;
const IP_RATE = 120, IP_WIN = 60000;
const PRICE_MAX = 100000;
const OPEN = ['sent', 'started'];

const bad = (reason, message) => new HttpsError('invalid-argument', message, { reason });
const deny = (reason, message) => new HttpsError('permission-denied', message, { reason });

let IDX = null;
function idx() { if (!IDX) IDX = C.index(C.load()); return IDX; }
const hashOf = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

// ---------- הגבלת קצב לפי IP (בזיכרון המופע, כמו publicBrand) ----------
const hits = new Map();
function ipLimited(request, now) {
  const r = request.rawRequest || {};
  const ip = String(r.ip || (r.headers && r.headers['x-forwarded-for']) || '?').split(',')[0].trim();
  if (hits.size > 5000) hits.clear();
  const h = hits.get(ip);
  if (!h || now - h.t > IP_WIN) { hits.set(ip, { t: now, n: 1 }); return false; }
  h.n++;
  return h.n > IP_RATE;
}

async function requireSuper(request) {
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw deny('not-superadmin', 'הפעולה מותרת למנהל המערכת בלבד');
  return uid;
}
function bizIdOf(v) {
  if (typeof v !== 'string' || !T.BIZ_RE.test(v)) throw bad('bad-biz', 'מזהה עסק לא תקין');
  return v;
}
function onlyKeys(input, keys) {
  if (!Object.keys(input).every((k) => keys.includes(k))) throw bad('bad-input', 'שדה לא מוכר');
}
const auditRef = (bizId) => getFirestore().collection(`b/${bizId}/audit`).doc();
const auditData = (by, act, note) => ({ by, t: Date.now(), act: String(act).slice(0, 60), note: String(note || '').slice(0, 500) });
// אותו נרמול כמו T.loadBiz: show*/ordCard – דלוק אלא אם false; השאר – רק true
function featsOf(d) {
  const f = d && d.features && typeof d.features === 'object' ? d.features : {};
  return Object.fromEntries(T.FEATURES.map((k) => [k, (k === 'ordCard' || k.startsWith('show')) ? f[k] !== false : f[k] === true]));
}

// ---------- מחירון (onbcfg/price) ----------
async function priceOf(db) {
  const s = await db.doc('onbcfg/price').get();
  const d = s.exists ? s.data() : {};
  const items = {};
  if (d.items && typeof d.items === 'object') for (const [k, v] of Object.entries(d.items)) if (T.FEATURES.includes(k) && typeof v === 'number' && v >= 0) items[k] = v;
  return { base: typeof d.base === 'number' && d.base >= 0 ? d.base : null, items };
}

// ---------- האסימון ----------
async function byToken(db, t, tx) {
  if (typeof t !== 'string' || !TOK_RE.test(t)) throw new HttpsError('not-found', 'הקישור לא תקין. בקשו קישור חדש.', { reason: 'no-token' });
  const ref = db.doc('onb/' + hashOf(t));
  const s = tx ? await tx.get(ref) : await ref.get();
  if (!s.exists || !['sent', 'started', 'submitted'].includes(s.get('st'))) throw new HttpsError('not-found', 'הקישור לא תקין או שהוחלף בקישור חדש. בקשו קישור חדש.', { reason: 'no-token' });
  const d = s.data();
  if (d.st !== 'submitted' && !(d.exp > Date.now())) throw new HttpsError('failed-precondition', 'תוקף הקישור פג. בקשו קישור חדש.', { reason: 'expired' });
  return { ref, d };
}
function publicGate(request) {
  if (ipLimited(request, Date.now())) throw new HttpsError('resource-exhausted', 'יותר מדי בקשות. נסו שוב בעוד דקה.', { reason: 'rate' });
  const input = inputObject(request);
  return input;
}

// ---------- הסיכום ללקוח ----------
function summary(res, mode, price) {
  return {
    mode,
    on: res.std.map((x) => ({ k: x.k, label: C.FN[x.k] || x.k })),
    paid: res.paid.map((x) => ({ key: x.key, label: String(x.label).slice(0, 200), price: x.feat && typeof price.items[x.feat] === 'number' ? price.items[x.feat] : null })),
    handle: res.handle.map((x) => String(x.label).slice(0, 200)),
    cats: res.cats.map((x) => ({ k: x.k, n: x.n })),
    base: price.base,
    answered: res.answered,
  };
}
// מזהה דטרמיניסטי לפריט בתור – submit חוזר / אישור חוזר לא מכפיל
const qid = (onbId, kind, key) => onbId.slice(0, 20) + '_' + kind + '_' + hashOf(key).slice(0, 16);

// עסק "חדש" (פתיחה אוטומטית): קיים, פעיל, לא לארג' פעמי / legacy, עוד לא הגיש שאלון, ונפתח ב-30 הימים האחרונים.
// נבדק גם ביצירת הקישור וגם שוב בהגשה (סבב 1, ליקוי 1ב) – עסק שכבר לא עומד בזה מקבל הצעה בלבד.
function isNewBiz(bizId, bd, now) {
  return !!bd && bd.status === 'active' && bd.dataRoot !== 'legacy' && bizId !== T.BIZ0 && !bd.onbAt && typeof bd.createdAt === 'number' && now - bd.createdAt < NEW_WINDOW;
}
// מפתחות שנכבו בכוונה (סבב 1, ליקוי 1ג): features[k]===false במסמך העסק. חריג: show* שכבויים מהפתיחה (NEW_BIZ_OFF ב-business.js)
// ואף אחד לא שינה אותם מאז (אין להם הופעה ב-audit של setOwnFeatures / setBusinessFeatures) – זו ברירת המחדל, לא החלטה של הבעלים.
const CREATE_OFF = ['showHs', 'showLbl', 'showEdb', 'showAct', 'showEnt', 'requests'];
function heldOff(bizData, auditNotes) {
  const f = bizData && bizData.features && typeof bizData.features === 'object' ? bizData.features : {};
  const touched = new Set();
  for (const n of auditNotes) for (const m of String(n || '').matchAll(/(\w+)=(on|off)/g)) touched.add(m[1]);
  return new Set(Object.keys(f).filter((k) => f[k] === false && (!CREATE_OFF.includes(k) || touched.has(k))));
}
async function auditNotes(tx, db, bizId) {
  const s = await tx.get(db.collection(`b/${bizId}/audit`).where('act', 'in', ['setOwnFeatures', 'setBusinessFeatures']).limit(300));
  return s.docs.map((d) => d.get('note'));
}

// כתיבות "פתיחה" (מצב new, או אישור הצעה): תוספות סטנדרטיות, קטגוריות, ותורים. tx = טרנזקציה אחרי כל הקריאות.
// held – תוספות שנכבו בכוונה: לא נדלקות כאן, אלא נכנסות להצעה בתור (רק מנהל־על מדליק). באישור הצעה (מנהל־על) – held ריק.
function applyNew(tx, db, { bizId, bizData, onbId, res, by, price, held }) {
  const F = featsOf(bizData);
  const H = held || new Set();
  const want = res.std.filter((x) => C.STD.includes(x.k) && F[x.k] !== true);
  const on = want.filter((x) => !H.has(x.k)).map((x) => x.k);
  const kept = want.filter((x) => H.has(x.k));
  if (kept.length) tx.set(db.doc('onbq/' + qid(onbId, 'prop', 'held')), { onb: onbId, bizId, kind: 'prop', key: 'held', label: 'תוספות שהעסק כיבה – הצעה להדלקה', res: { std: kept.map((x) => ({ k: x.k, why: String(x.why || '').slice(0, 300) })), cats: [], paid: [], handle: [] }, st: 'open', at: Date.now() });
  const upd = { onbAt: Date.now() };
  for (const k of on) upd['features.' + k] = true;
  if (res.cats.length) {
    const old = bizData.onbCats && Array.isArray(bizData.onbCats.add) ? bizData.onbCats.add : [];
    const seen = new Set(old.map((c) => c.k + ':' + c.n)), add = old.slice(0, 300);
    for (const c of res.cats) if (!seen.has(c.k + ':' + c.n) && add.length < 300) { seen.add(c.k + ':' + c.n); add.push({ k: c.k, n: c.n }); }
    upd.onbCats = { id: onbId.slice(0, 20) + '-' + Date.now().toString(36), at: Date.now(), add };
  }
  tx.update(db.doc('b/' + bizId), upd);
  // שלב 4א (20.12.2026): תדירות מע"מ, מעמד ומייל הרו"ח מהשאלון → acctcfg/main.onb (merge; הגדרה שמנהל העסק שמר – בשדות אחרים, וגוברת)
  if (res.acct && typeof res.acct === 'object' && Object.keys(res.acct).length) tx.set(db.doc('b/' + bizId + '/acctcfg/main'), { onb: Object.assign({}, res.acct, { at: Date.now() }) }, { merge: true });
  tx.set(auditRef(bizId), auditData(by, 'onbApply', (on.length ? 'features ' + on.join(',') : 'no features') + '; cats ' + res.cats.length));
  queueItems(tx, db, { bizId, onbId, res, price, F });
  return on;
}
function queueItems(tx, db, { bizId, onbId, res, price, F }) {
  const now = Date.now();
  for (const p of res.paid) {
    if (p.feat && F && F[p.feat] === true) continue;
    tx.set(db.doc('onbq/' + qid(onbId, 'paid', p.key)), { onb: onbId, bizId, kind: 'paid', key: p.key, feat: p.feat || null, label: String(p.label).slice(0, 300), why: String(p.why || '').slice(0, 300), price: p.feat && typeof price.items[p.feat] === 'number' ? price.items[p.feat] : null, st: 'open', at: now });
  }
  for (const h of res.handle) tx.set(db.doc('onbq/' + qid(onbId, 'handle', h.key)), { onb: onbId, bizId, kind: 'handle', key: h.key, label: String(h.label).slice(0, 300), a: String(h.a || '').slice(0, 6000), st: 'open', at: now });
}

// =====================================================================================
async function onbCreate(request) {
  const by = await requireSuper(request);
  const input = inputObject(request);
  onlyKeys(input, ['bizId', 'mode']);
  const bizId = bizIdOf(input.bizId);
  if (input.mode !== undefined && input.mode !== 'proposal' && input.mode !== 'new') throw bad('bad-mode', 'מצב לא תקין');
  const db = getFirestore();
  const bs = await db.doc('b/' + bizId).get();
  if (!bs.exists) throw new HttpsError('not-found', 'העסק לא נמצא', { reason: 'no-biz' });
  const bd = bs.data() || {};
  const now = Date.now();
  const can = isNewBiz(bizId, bd, now);
  // מנהל־על בוחר בדיאלוג (סבב 1, ליקוי 1א). "פתיחה אוטומטית" – רק לעסק שעומד בתנאים; אחרת שגיאה ברורה. בלי בחירה – מה שהשרת מחשב
  if (input.mode === 'new' && !can) throw new HttpsError('failed-precondition', 'העסק כבר פועל (או מושהה / כבר הגיש שאלון) – אפשר לשלוח רק הצעה', { reason: 'not-new' });
  const prev = (await db.collection('onb').where('bizId', '==', bizId).get()).docs.filter((d) => OPEN.includes(d.get('st')));
  // שליחה חוזרת בלי בחירה – שאלון קודם שנשלח כ"הצעה" נשאר הצעה
  const mode = input.mode === 'proposal' || !can || (input.mode === undefined && prev.some((p) => p.get('mode') === 'proposal')) ? 'proposal' : 'new';
  const token = crypto.randomBytes(24).toString('base64url');
  const id = hashOf(token);
  let A = {};
  for (const p of prev) if (p.get('A') && typeof p.get('A') === 'object') A = Object.assign(A, p.get('A'));
  const b = db.batch();
  for (const p of prev) b.update(p.ref, { st: 'replaced', upd: now });
  b.set(db.doc('onb/' + id), { bizId, mode, st: 'sent', exp: now + TTL, at: now, by, upd: now, A, rl: { w: 0, n: 0 } });
  // שלב 2ב: onbOpen = תוקף השאלון הפתוח, במסמך העסק (רק השרת כותב). האפליקציה של מנהל העסק שואלת את onbMine רק כשיש ערך עתידי
  b.update(db.doc('b/' + bizId), { onbOpen: now + TTL });
  b.set(auditRef(bizId), auditData(by, 'onbCreate', mode + (prev.length ? '; replaced ' + prev.length : '')));
  await b.commit();
  const site = String(INVITE_SITE.value() || '');
  const link = SITE_RE.test(site) ? `https://${site}.web.app/onb.html#t=${token}` : '';
  return { ok: true, id, mode, exp: now + TTL, link, token, carried: Object.keys(A).length };
}

async function onbLoad(request) {
  const input = publicGate(request);
  onlyKeys(input, ['t']);
  const db = getFirestore();
  const { d } = await byToken(db, input.t);
  const [bs, price] = await Promise.all([db.doc('b/' + d.bizId).get(), priceOf(db)]);
  const br = bs.exists && bs.get('brand') && typeof bs.get('brand') === 'object' ? bs.get('brand') : {};
  const name = String((typeof br.name === 'string' && br.name.trim()) || (bs.exists && bs.get('name')) || '').slice(0, 60);
  return { ok: true, st: d.st, mode: d.mode, exp: d.exp, name, A: d.st === 'submitted' ? {} : (d.A || {}), price, sum: d.st === 'submitted' ? d.sum || null : null };
}

async function onbSave(request) {
  const input = publicGate(request);
  onlyKeys(input, ['t', 'a']);
  const a = input.a;
  if (!a || typeof a !== 'object' || Array.isArray(a) || !Object.keys(a).length || Object.keys(a).length > SAVE_MAX_KEYS) throw bad('bad-input', 'אין תשובות לשמירה');
  const I = idx();
  const clean = {};
  for (const [k, v] of Object.entries(a)) {
    try { clean[k] = C.cleanVal(I, k, v); } catch (e) {
      if (e && e.code) throw bad(e.code, e.code === 'too-long' ? 'הטקסט ארוך מדי (עד 500 תווים)' : 'תשובה לא תקינה');
      throw e;
    }
  }
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const { ref, d } = await byToken(db, input.t, tx);
    if (d.st === 'submitted') throw new HttpsError('failed-precondition', 'השאלון כבר נשלח ואי אפשר לשנות אותו.', { reason: 'closed' });
    const now = Date.now(), hour = Math.floor(now / 3600000);
    const rl = d.rl && d.rl.w === hour ? { w: hour, n: (d.rl.n || 0) + 1 } : { w: hour, n: 1 };
    if (rl.n > SAVE_PER_HOUR) throw new HttpsError('resource-exhausted', 'יותר מדי שמירות. נסו שוב מאוחר יותר.', { reason: 'rate' });
    const A = Object.assign({}, d.A || {});
    for (const [k, v] of Object.entries(clean)) { if (v === null) delete A[k]; else A[k] = v; }
    if (Object.keys(A).length > ANS_MAX) throw bad('too-many', 'יותר מדי תשובות');
    tx.update(ref, { A, rl, upd: now, st: 'started', last: Object.keys(clean).slice(-1)[0] || '' });
    return { ok: true, n: Object.keys(A).length };
  });
}

async function onbSubmit(request) {
  const input = publicGate(request);
  onlyKeys(input, ['t', 'preview']);
  if (input.preview !== undefined && typeof input.preview !== 'boolean') throw bad('bad-input', 'קלט לא תקין');
  const db = getFirestore();
  const I = idx();
  const price = await priceOf(db);
  if (input.preview === true) {
    const { d } = await byToken(db, input.t);
    if (d.st === 'submitted') return { ok: true, done: true, sum: d.sum || null };
    const bs = await db.doc('b/' + d.bizId).get();
    // אותה בדיקה חוזרת כמו בהגשה – הסיכום ללקוח מראה מה באמת יקרה
    const pm = d.mode === 'new' && isNewBiz(d.bizId, bs.data(), Date.now()) ? 'new' : 'proposal';
    return { ok: true, done: false, sum: summary(C.result(I, d.A || {}, featsOf(bs.data())), pm, price) };
  }
  const out = await db.runTransaction(async (tx) => {
    const { ref, d } = await byToken(db, input.t, tx);
    if (d.st === 'submitted') return { again: true, sum: d.sum || null };
    const onbId = ref.id;
    const bref = db.doc('b/' + d.bizId);
    const bs = await tx.get(bref);
    const bizData = bs.exists ? bs.data() : {};
    const now = Date.now();
    // בדיקה חוזרת בהגשה: העסק עדיין חדש? אחרת – הצעה בלבד (גם אם הקישור נוצר כ"פתיחה אוטומטית")
    const mode = d.mode === 'new' && isNewBiz(d.bizId, bizData, now) ? 'new' : 'proposal';
    const notes = mode === 'new' ? await auditNotes(tx, db, d.bizId) : [];
    const res = C.result(I, d.A || {}, featsOf(bizData));
    const sum = summary(res, mode, price);
    if (mode === 'new') {
      sum.opened = applyNew(tx, db, { bizId: d.bizId, bizData, onbId, res, by: 'onb', price, held: heldOff(bizData, notes) });
    } else {
      tx.set(db.doc('onbq/' + qid(onbId, 'prop', 'prop')), { onb: onbId, bizId: d.bizId, kind: 'prop', key: 'prop', label: 'הצעת שינוי מהשאלון', res: JSON.parse(JSON.stringify(res)), st: 'open', at: now });
      if (bs.exists) tx.set(auditRef(d.bizId), auditData('onb', 'onbProposal', 'std ' + res.std.length + ', paid ' + res.paid.length + ', handle ' + res.handle.length));
    }
    tx.update(ref, { st: 'submitted', subAt: now, upd: now, sum });
    if (bs.exists) tx.update(bref, { onbOpen: FieldValue.delete() });
    return { again: false, sum };
  });
  return { ok: true, again: out.again, sum: out.sum };
}

// =====================================================================================
function ansText(q, a) {
  if (a === C.DK || (Array.isArray(a) && a.includes(C.DK))) return 'לא יודע';
  if (q.type === 'text' || q.type === 'number') return String(a);
  const vs = Array.isArray(a) ? a : [String(a)];
  return (q.opts || []).filter((o) => vs.includes(o.v)).map((o) => o.t).join(', ');
}
function stOf(d, now) { return OPEN.includes(d.st) && !(d.exp > now) ? 'expired' : d.st; }

async function onbAdmin(request) {
  const by = await requireSuper(request);
  const input = inputObject(request);
  const act = input.act;
  const db = getFirestore();
  const now = Date.now();
  if (act === 'list') {
    onlyKeys(input, ['act', 'bizId']);
    const bizId = input.bizId === undefined ? null : bizIdOf(input.bizId);
    const oq = bizId ? db.collection('onb').where('bizId', '==', bizId) : db.collection('onb').orderBy('at', 'desc').limit(200);
    const qq = bizId ? db.collection('onbq').where('bizId', '==', bizId) : db.collection('onbq').where('st', '==', 'open').limit(500);
    const [os, qs, price, bs] = await Promise.all([oq.get(), qq.get(), priceOf(db), bizId ? db.doc('b/' + bizId).get() : null]);
    const I = idx();
    const onb = os.docs.map((s) => {
      const d = s.data();
      let shown = 0, answered = 0;
      try { const r = C.visible(I, d.A || {}); shown = r.vis.length; answered = r.vis.filter((q) => r.eff[q.id] != null).length; } catch (e) { /* */ }
      return { id: s.id, bizId: d.bizId, mode: d.mode, st: stOf(d, now), exp: d.exp, at: d.at, upd: d.upd, subAt: d.subAt || null, shown, answered, sum: d.sum || null };
    }).filter((x) => x.st !== 'replaced').sort((a, b) => b.at - a.at);
    const q = qs.docs.map((s) => Object.assign({ id: s.id }, s.data())).sort((a, b) => a.at - b.at);
    // expect – המצב שהשרת יחשב לשליחה חדשה בלי בחירה (לדיאלוג "שלח שאלון")
    const out = { ok: true, onb, q, price };
    if (bizId) {
      const can = !!bs && bs.exists && isNewBiz(bizId, bs.data(), now);
      out.canNew = can;
      out.expect = !can || onb.some((o) => OPEN.includes(o.st) && o.mode === 'proposal') ? 'proposal' : 'new';
    }
    return out;
  }
  if (act === 'get') {
    onlyKeys(input, ['act', 'id']);
    if (typeof input.id !== 'string' || !/^[0-9a-f]{64}$/.test(input.id)) throw bad('bad-id', 'מזהה לא תקין');
    const s = await db.doc('onb/' + input.id).get();
    if (!s.exists) throw new HttpsError('not-found', 'השאלון לא נמצא', { reason: 'no-onb' });
    const d = s.data(), I = idx();
    const { vis, eff } = C.visible(I, d.A || {});
    const rows = vis.filter((q) => eff[q.id] != null && eff[q.id] !== '').map((q) => ({ sec: q.sec, q: q.q, a: ansText(q, eff[q.id]) + (eff[q.id + '#o'] ? ' (' + eff[q.id + '#o'] + ')' : '') }));
    return { ok: true, id: s.id, bizId: d.bizId, mode: d.mode, st: stOf(d, now), rows };
  }
  if (act === 'revoke') {
    onlyKeys(input, ['act', 'id']);
    if (typeof input.id !== 'string' || !/^[0-9a-f]{64}$/.test(input.id)) throw bad('bad-id', 'מזהה לא תקין');
    const ref = db.doc('onb/' + input.id);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists) throw new HttpsError('not-found', 'השאלון לא נמצא', { reason: 'no-onb' });
      if (!OPEN.includes(s.get('st'))) throw new HttpsError('failed-precondition', 'השאלון כבר סגור', { reason: 'closed' });
      const bref = db.doc('b/' + s.get('bizId'));
      const bs = await tx.get(bref);
      tx.update(ref, { st: 'revoked', upd: now });
      if (bs.exists) tx.update(bref, { onbOpen: FieldValue.delete() });
      tx.set(auditRef(s.get('bizId')), auditData(by, 'onbRevoke', ''));
    });
    return { ok: true };
  }
  if (act === 'price') {
    onlyKeys(input, ['act', 'base', 'items']);
    const num = (v) => v === null || (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= PRICE_MAX);
    if (!num(input.base)) throw bad('bad-price', 'מחיר לא תקין');
    const it = input.items;
    if (!it || typeof it !== 'object' || Array.isArray(it) || Object.keys(it).length > T.FEATURES.length) throw bad('bad-price', 'מחירון לא תקין');
    const items = {};
    for (const [k, v] of Object.entries(it)) {
      if (!T.FEATURES.includes(k)) throw bad('unknown-feature', 'תוספת לא מוכרת');
      if (!num(v)) throw bad('bad-price', 'מחיר לא תקין');
      if (v !== null) items[k] = Math.round(v * 100) / 100;
    }
    const doc = { base: input.base === null ? null : Math.round(input.base * 100) / 100, items, upd: now, by };
    await db.doc('onbcfg/price').set(doc);
    return { ok: true, price: { base: doc.base, items } };
  }
  if (['approve', 'reject', 'done'].includes(act)) {
    onlyKeys(input, ['act', 'id']);
    if (typeof input.id !== 'string' || !/^[0-9a-f]{20}_(paid|handle|prop)_[0-9a-f]{16}$/.test(input.id)) throw bad('bad-id', 'מזהה לא תקין');
    const ref = db.doc('onbq/' + input.id);
    const s = await ref.get();
    if (!s.exists) throw new HttpsError('not-found', 'הפריט לא נמצא', { reason: 'no-item' });
    const it = s.data();
    if (it.st !== 'open') return { ok: true, st: it.st, already: true };
    if (act === 'done' && it.kind !== 'handle') throw bad('bad-act', 'רק פריט לטיפול מסמנים "טופל"');
    if (act !== 'done' && it.kind === 'handle') throw bad('bad-act', 'פריט לטיפול מסמנים "טופל"');
    // הצעה לא מוחלת על לארג' פעמי / legacy (סבב 1, הערה 4) – שם משנים ידנית בלבד
    if (act === 'approve' && it.kind === 'prop' && it.bizId === T.BIZ0) throw new HttpsError('failed-precondition', "לא מחילים הצעה על לארג' פעמי – משנים ידנית", { reason: 'biz0' });
    const st = act === 'approve' ? 'approved' : act === 'reject' ? 'rejected' : 'done';
    if (act === 'approve' && it.kind === 'prop') {
      const price = await priceOf(db);
      const opened = await db.runTransaction(async (tx) => {
        const cur = await tx.get(ref);
        if (cur.get('st') !== 'open') return null;
        const bref = db.doc('b/' + it.bizId);
        const bs = await tx.get(bref);
        if (!bs.exists) throw new HttpsError('not-found', 'העסק לא נמצא', { reason: 'no-biz' });
        if (bs.get('dataRoot') === 'legacy') throw new HttpsError('failed-precondition', 'לא מחילים הצעה על עסק במבנה הישן', { reason: 'biz0' });
        // מנהל־על מאשר – גם תוספת שנכבתה בעבר נדלקת (held ריק)
        const o = applyNew(tx, db, { bizId: it.bizId, bizData: bs.data(), onbId: it.onb, res: it.res, by, price });
        tx.update(ref, { st: 'approved', doneAt: now, doneBy: by });
        return o;
      });
      if (opened === null) return { ok: true, st: (await ref.get()).get('st'), already: true };
      return { ok: true, st: 'approved', opened };
    }
    // סבב 1, הערה 5: הסטטוס נתפס בטרנזקציה לפני הפעולה – אישור/דחייה במקביל: רק אחד מצליח.
    // תוספת בתשלום: "approving" ← setBusinessFeatures ← "approved"; כשל – חוזר ל-"open".
    const claim = act === 'approve' && it.kind === 'paid' && it.feat && T.FEATURES.includes(it.feat) ? 'approving' : st;
    const won = await db.runTransaction(async (tx) => {
      const cur = await tx.get(ref);
      if (cur.get('st') !== 'open') return false;
      tx.update(ref, { st: claim, doneAt: now, doneBy: by });
      if (claim === st) tx.set(auditRef(it.bizId), auditData(by, 'onbQueue', st + ' ' + String(it.key).slice(0, 80)));
      return true;
    });
    if (!won) return { ok: true, st: (await ref.get()).get('st'), already: true };
    if (claim === 'approving') {
      try {
        // המנגנון הקיים של מנהל־על (בדיקת הרשאה, audit, טעינת תוכניות סלולר)
        const B = require('./business')._core;
        await B.setBusinessFeatures({ auth: request.auth, data: { bizId: it.bizId, features: { [it.feat]: true } } });
      } catch (e) {
        await ref.update({ st: 'open', doneAt: FieldValue.delete(), doneBy: FieldValue.delete() });
        throw e;
      }
      const b = db.batch();
      b.update(ref, { st: 'approved' });
      b.set(auditRef(it.bizId), auditData(by, 'onbQueue', 'approved ' + String(it.key).slice(0, 80)));
      await b.commit();
    }
    return { ok: true, st };
  }
  throw bad('bad-act', 'פעולה לא מוכרת');
}

// =====================================================================================
// שלב 2ב (החלטה 1): שאלון בכניסה הראשונה לאפליקציה – onbMine, למנהל העסק בלבד (לא עובד, לא מנהל־על, לא legacy).
// status – יש שאלון פתוח לעסק שלי? (בלי אסימון). open – מנפיק אסימון חדש לאותו שאלון ומחזיר אותו.
// למה אסימון חדש ולא "להחזיר את הקיים": במסד נשמר רק ה-hash של האסימון (לא אפשר להחזיר אותו), ואסימון חדש שמוחזר רק למנהל המחובר
// לא חושף כלום שלא היה לו. המחיר: הקישור הקודם (מהוואטסאפ) מפסיק לעבוד – התשובות עוברות לחדש, כמו בשליחה חוזרת. מנפיקים רק בלחיצה.
const ROT_MAX = 30;
// העתק של שאלון פתוח לאסימון חדש – בטרנזקציה, על מסמך שנקרא בה. הישן ← replaced. מחזיר את האסימון.
function rotateTx(tx, db, oldRef, d, extra) {
  const token = crypto.randomBytes(24).toString('base64url');
  const now = Date.now();
  const nd = { bizId: d.bizId, mode: d.mode, st: d.st, exp: d.exp, at: d.at, by: d.by, upd: now, A: d.A || {}, rl: d.rl || { w: 0, n: 0 }, rotN: (d.rotN || 0) + 1 };
  if (d.rem) nd.rem = d.rem;
  Object.assign(nd, extra || {});
  tx.set(db.doc('onb/' + hashOf(token)), nd);
  tx.update(oldRef, { st: 'replaced', upd: now, rep: hashOf(token) });
  return { token, id: hashOf(token) };
}
async function openOf(db, bizId, now) {
  const L = (await db.collection('onb').where('bizId', '==', bizId).get()).docs.filter((x) => OPEN.includes(x.get('st')) && x.get('exp') > now);
  return L.sort((a, b) => b.get('upd') - a.get('upd'))[0] || null;
}
async function onbMine(request) {
  const R = require('./lib/roles');
  const who = await R.requireStaff(request);
  const input = inputObject(request);
  onlyKeys(input, ['act', 'bizId']);
  if (who.superadmin || who.role !== 'manager' || !who.biz || who.biz.dataRoot !== 'b' || who.bizId === T.BIZ0) return { ok: true, open: false };
  const db = getFirestore();
  const now = Date.now();
  const s = await openOf(db, who.bizId, now);
  if (input.act === 'status') {
    if (!s) return { ok: true, open: false };
    const d = s.data();
    let shown = 0, answered = 0;
    try { const r = C.visible(idx(), d.A || {}); shown = r.vis.length; answered = r.vis.filter((q) => r.eff[q.id] != null).length; } catch (e) { /* */ }
    return { ok: true, open: true, st: d.st, exp: d.exp, shown, answered };
  }
  if (input.act !== 'open') throw bad('bad-act', 'פעולה לא מוכרת');
  if (!s) throw new HttpsError('failed-precondition', 'אין שאלון פתוח לעסק', { reason: 'no-onb' });
  const out = await db.runTransaction(async (tx) => {
    const cur = await tx.get(s.ref);
    const d = cur.data() || {};
    if (!OPEN.includes(d.st) || !(d.exp > Date.now())) throw new HttpsError('failed-precondition', 'אין שאלון פתוח לעסק', { reason: 'no-onb' });
    if ((d.rotN || 0) >= ROT_MAX) throw new HttpsError('resource-exhausted', 'יותר מדי פתיחות. פנו למנהל המערכת.', { reason: 'rate' });
    const r = rotateTx(tx, db, s.ref, d);
    tx.set(auditRef(who.bizId), auditData(who.uid, 'onbMine', 'open'));
    return { token: r.token, exp: d.exp };
  });
  return Object.assign({ ok: true }, out);
}

// =====================================================================================
// שלב 2ב (החלטה 5): תזכורת אחת אחרי 48 שעות – onbRemind (מתוזמנת, כל שעה). שאלון שנשלח / באמצע, בתוקף, לא הוגש, ועוד בלי תזכורת (rem).
// 1. "תופסים" את התזכורת בטרנזקציה (rem) – פעם אחת בלבד, גם בריצה כפולה.
// 2. התראה למנהלי־העל (k:'onbr', biz) – הלחיצה פותחת באפליקציה "שלח תזכורת בוואטסאפ" (קישור חדש דרך onbCreate, עם ההודעה המוכנה).
// 3. מייל ללקוח: המייל הראשון בתשובה g.009 ("פרטי קשר"), ואם אין – ownerEmail של העסק. דרך מנגנון המייל של ההזמנות (invite-mail.js).
//    במייל קישור חדש (אסימון חדש לאותו שאלון). אם השליחה נכשלה – הקישור הקודם חוזר לעבוד. בלי מייל / בלי הגדרות מייל – רק התראה.
const REM_AFTER = 48 * 3600000;
const MAIL_RE = /[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}/;
function mailOf(A, info) {
  const m = MAIL_RE.exec(String((A && A['g.009']) || ''));
  const e = (m ? m[0] : String((info && info.ownerEmail) || '')).trim().toLowerCase();
  if (!/^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}$/.test(e)) return '';
  try { if (require('./lib/pos-acct').isSynth(e)) return ''; } catch (e2) { /* */ }
  return e;
}
function remindMail({ to, from, name, link, exp }) {
  const IM = require('./invite-mail')._core;
  const n = IM.headerSafe(name);
  const until = new Date(exp).toLocaleDateString('he-IL', { timeZone: 'Asia/Jerusalem' });
  const text = `שלום,\nעוד לא סיימתם את שאלון ההקמה של ${n}. התשובות שכבר מילאתם שמורות – אפשר להמשיך מאותה נקודה:\n${link}\nהקישור בתוקף עד ${until}. הקישור הקודם שקיבלתם כבר לא פעיל – השתמשו בזה.`;
  const html = `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6"><p>שלום,</p><p>עוד לא סיימתם את שאלון ההקמה של <b>${IM.esc(n)}</b>. התשובות שכבר מילאתם שמורות – אפשר להמשיך מאותה נקודה.</p><p><a href="${IM.esc(link)}" style="display:inline-block;background:#c9a227;color:#111;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">להמשך השאלון</a></p><p style="color:#666;font-size:13px">הקישור בתוקף עד ${IM.esc(until)}. הקישור הקודם שקיבלתם כבר לא פעיל.</p></div>`;
  return { to, from: `"${n}" <${from}>`, subject: `תזכורת: שאלון ההקמה – ${n}`, text, html };
}
async function pushSupers(db, msg, data, tag, o) {
  const RM = require('./secretary-remind')._core;
  const sa = await db.collection('superadmins').limit(10).get();
  const toks = new Set();
  const dbs = [db, T.prefixed(db, 'b/' + T.BIZ0 + '/')];
  for (const u of sa.docs) for (const d of dbs) (await RM.tokensOf(d, u.id).catch(() => [])).forEach((t) => toks.add(t));
  if (!toks.size) return 0;
  const L = [...toks].slice(0, 100);
  if (o && o.push) { await o.push(L, msg, data); return L.length; }
  const { getMessaging } = require('firebase-admin/messaging');
  await getMessaging().sendEachForMulticast(RM.fcmPayload(L, msg, { data, tag }));
  return L.length;
}
async function runRemind(now, deps) {
  const IM = require('./invite-mail')._core;
  const D = Object.assign(IM.defaultDeps(), deps || {});
  const db = getFirestore();
  const qs = await db.collection('onb').where('st', 'in', OPEN).limit(300).get();
  const due = qs.docs.filter((x) => !x.get('rem') && x.get('at') <= now - REM_AFTER && x.get('exp') > now);
  const out = { due: due.length, push: 0, mail: 0, mailFail: 0 };
  for (const s of due) {
    const d0 = s.data();
    // 1. תפיסה – פעם אחת
    const got = await db.runTransaction(async (tx) => {
      const c = await tx.get(s.ref);
      if (!c.exists || c.get('rem') || !OPEN.includes(c.get('st'))) return false;
      tx.update(s.ref, { rem: now });
      return true;
    });
    if (!got) continue;
    const [bs, inf] = await Promise.all([db.doc('b/' + d0.bizId).get(), db.doc(`b/${d0.bizId}/private/info`).get()]);
    const br = bs.exists && bs.get('brand') && typeof bs.get('brand') === 'object' ? bs.get('brand') : {};
    const name = String((typeof br.name === 'string' && br.name.trim()) || (bs.exists && bs.get('name')) || d0.bizId).slice(0, 60);
    // 2. התראה למנהל־על
    try {
      const n = await pushSupers(db, { title: 'שאלון הקמה לא הושלם', body: name + ' · נשלח לפני יותר מ-48 שעות. לחצו לשליחת תזכורת בוואטסאפ', id: d0.bizId }, { k: 'onbr', biz: d0.bizId }, 'onbr_' + d0.bizId, D);
      if (n) out.push++;
    } catch (e) { logger.warn('onbRemind: push failed', { name: e && e.name }); }
    // 3. מייל ללקוח
    const to = mailOf(d0.A, inf.exists ? inf.data() : {});
    const sec = to ? D.secrets() : null;
    const sm = sec && D.smtp ? D.smtp() || {} : {};
    const smtp = sec ? IM.smtpOk(sm.host, sm.port, sm.from, sec.user) : null;
    const site = String(D.site() || '');
    if (!to || !smtp || !SITE_RE.test(site)) continue;
    let rot = null;
    try {
      rot = await db.runTransaction(async (tx) => {
        const c = await tx.get(s.ref);
        const d = c.data() || {};
        if (!OPEN.includes(d.st) || !(d.exp > Date.now())) return null;
        return rotateTx(tx, db, s.ref, d, { remBy: 'mail' });
      });
    } catch (e) { logger.warn('onbRemind: rotate failed', { name: e && e.name }); }
    if (!rot) continue;
    try {
      const tr = D.transport({ host: smtp.host, port: smtp.port, secure: smtp.secure, requireTLS: !smtp.secure, auth: { user: sec.user, pass: sec.pass }, connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 20000, logger: false, debug: false });
      await tr.sendMail(remindMail({ to, from: smtp.from, name, link: `https://${site}.web.app/onb.html#t=${rot.token}`, exp: d0.exp }));
      if (typeof tr.close === 'function') tr.close();
      out.mail++;
      await db.collection(`b/${d0.bizId}/audit`).doc().set(auditData('onbRemind', 'onbRemind', 'mail')).catch(() => {});
    } catch (e) {
      out.mailFail++;
      logger.warn('onbRemind: send failed', { reason: 'send', code: e && typeof e.code === 'string' ? e.code.slice(0, 40) : '' });
      // הקישור הקודם חוזר לעבוד (אם הלקוח עוד לא התחיל בחדש)
      await db.runTransaction(async (tx) => {
        const nref = db.doc('onb/' + rot.id);
        const [o, n] = [await tx.get(s.ref), await tx.get(nref)];
        if (!o.exists || !n.exists || o.get('st') !== 'replaced' || !OPEN.includes(n.get('st'))) return;
        tx.update(s.ref, { st: n.get('st'), A: n.get('A') || {}, upd: Date.now(), rep: FieldValue.delete() });
        tx.update(nref, { st: 'replaced', upd: Date.now() });
      }).catch(() => {});
    }
  }
  return out;
}

const wrap = (name, fn) => T.scoped(async (request) => {
  try { return await fn(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error(`onb: ${name} failed`, { reason: 'internal', name: e && e.name, code: e && e.code });
    throw new HttpsError('internal', 'שגיאה בפעולה. נסו שוב.', { reason: 'internal' });
  }
});
const PUB = { maxInstances: 3, timeoutSeconds: 30, memory: '256MiB' };
exports.onbCreate = onCall(wrap('onbCreate', onbCreate));
exports.onbLoad = onCall(PUB, wrap('onbLoad', onbLoad));
exports.onbSave = onCall(PUB, wrap('onbSave', onbSave));
exports.onbSubmit = onCall(PUB, wrap('onbSubmit', onbSubmit));
exports.onbAdmin = onCall(wrap('onbAdmin', onbAdmin));
exports.onbMine = onCall(wrap('onbMine', onbMine));
exports.onbRemind = onSchedule({ region: LEGACY_REGION, schedule: 'every 60 minutes', timeZone: 'Asia/Jerusalem', timeoutSeconds: 300, memory: '256MiB', secrets: require('./invite-mail')._core.SECRETS }, async () => {
  const r = await runRemind(Date.now());
  if (r.due) logger.info('onbRemind', r);
});
Object.defineProperty(exports, '_core', { enumerable: false, value: { onbCreate, onbLoad, onbSave, onbSubmit, onbAdmin, hashOf, hits, TTL, idx, isNewBiz, heldOff, onbMine, runRemind, mailOf, remindMail, REM_AFTER } });
