'use strict';
// קופה – קוד שעון אישי לכל כרטיס עובד (15.12.2026, הכרעות בעל העסק). השרת: pos-auth.js (ecList / ecSet / ecDel – מנהל־על בלבד),
// pos-clock.js (op 'code' – החתמה בקוד בלבד). פונקציות טהורות + קריאת כרטיסי העובדים מ-cfg/main.
//
// כרטיסי העובדים = תתי־הקטגוריות של קטגוריה מסוג עובד (beh 'emp') ב-cfg/main, כפי שהמנהל פרסם (pubCfg: רק id ושם).
// הקישור של כרטיס למשתמש באפליקציה (pay.uid) נשמר רק במכשיר של המנהל ולא מגיע לשרת – לכן ההחתמה בקוד נרשמת תמיד
// על who = 'c_' + מזהה הכרטיס (ולא על uid).
//
// אחסון (כל האוספים – שרת בלבד, הכללים סוגרים):
//   posecode/{cardId}  = { k, n, setAt, setBy }   k = טביעת הקוד (למטה). n = שם הכרטיס בזמן הקביעה (לתצוגה אם הכרטיס הוסר).
//   posecodek/{k}      = { card, at }             אינדקס הפוך: טביעה → כרטיס. ייחודיות הקוד בעסק + חיפוש בהחתמה בקריאה אחת.
//   poseclk/u_{uid}    = מונה קודים שגויים לכל מכשיר / משתמש מחובר (המסך שמקלידים בו); poseclk/biz – מונה לכל העסק.
//   16.12.2026: poseclk/own_u_{uid}, poseclk/own_biz – אותו מבנה, לקוד הבעלים שפותח קופה נעולה (posAuth op 'owner'). השעון והמוכר בקוד – אותם מונים.
//
// טביעת הקוד: HMAC-SHA256 עם מפתח שנגזר (HKDF-SHA-256, salt נפרד) מהסוד CARD_ENC_KEY שב-Secret Manager, info = 'biz:' + bizId.
//   הקוד עצמו לא נשמר בשום מקום. בלי הסוד אי אפשר לחשב טביעה – גם מי שמחזיק עותק של המסד (גיבוי / ייצוא) לא יכול לנסות את 10,000
//   האפשרויות. לכל עסק מפתח אחר (אותו קוד בשני עסקים – טביעות שונות). אותו קוד ← אותה טביעה בתוך העסק, ולכן הייחודיות נבדקת
//   במסמך posecodek/{k} בתוך טרנזקציה (בלי לסרוק ולאמת מול כל הקודים).
//
// הגנה מניסיונות (אין "עובד יעד" – מגבילים את המכשיר שמקליד ואת העסק):
//   מכשיר (המשתמש המחובר): 5 קודים שגויים בתוך 5 דקות → נעילה ל-5 דקות. נעילה נוספת בתוך 24 שעות מהקודמת → 30 דקות.
//   עסק: 20 קודים שגויים בתוך 30 דקות (מכל המכשירים) → השעון בקוד נעול בכל העסק ל-30 דקות.
//   בזמן נעילה גם קוד נכון נדחה (אחרת הניחוש ממשיך). קוד נכון לא מאפס את המונים (אחרת עובד עם קוד אמיתי היה "מאפס" בין ניחושים).
//   כל נעילה – רשומה ב-poslog (k:'ecode-lock' / 'ecode-biz-lock') והתראה למנהלים, כמו נעילת PIN.

const crypto = require('node:crypto');
const { defineSecret } = require('firebase-functions/params');
const CARD = require('./card');

const KEY = defineSecret('CARD_ENC_KEY');
const SALT = Buffer.from('large-pami/pos-ecode/v1', 'utf8');
const CODE_RE = /^[0-9]{4}$/;
const CARD_RE = /^[A-Za-z0-9_-]{1,40}$/;
const WHO_PFX = 'c_';
// 27.12.2026 (הכרעת בעל העסק): כל 4 ספרות מותרות, גם 1234 / 1111 – כדי שהקוד יהיה זהה לכספית. ההגנה מניחוש: המונים והנעילות למטה.
const MIN = 60 * 1000;
const DEV = Object.freeze({ win: 5 * MIN, max: 5, locks: [5 * MIN, 30 * MIN], decay: 24 * 60 * MIN });
const BIZ = Object.freeze({ win: 30 * MIN, max: 20, locks: [30 * MIN], decay: 0 });
const JUST_IN_MS = 60 * 1000; // יציאה פחות מדקה אחרי הכניסה – כנראה הקשה כפולה; נדחית

const fail = (reason, msg) => { const e = new Error(msg || reason); e.reason = reason; return e; };

function checkNew(code) {
  if (typeof code !== 'string' || !CODE_RE.test(code)) throw fail('bad-code', 'הקוד – 4 ספרות בדיוק');
  return code;
}
// טביעת הקוד בעסק bizId. secret – לבדיקות; בלי – הסוד CARD_ENC_KEY (חסר → no-card-key, לפני כל כתיבה)
function lookup(bizId, code, secret) {
  if (typeof bizId !== 'string' || !bizId || typeof code !== 'string' || !CODE_RE.test(code)) throw fail('bad-code', 'הקוד – 4 ספרות בדיוק');
  const key = Buffer.from(crypto.hkdfSync('sha256', CARD.material(secret === undefined ? KEY.value() : secret), SALT, Buffer.from('biz:' + bizId, 'utf8'), 32));
  return crypto.createHmac('sha256', key).update('code:' + code, 'utf8').digest('hex');
}

// כרטיסי העובדים שפורסמו (cfg/main): Map id → שם. הגדרות פגומות / חסרות – ריק
// 27.12.2026: גם עובדים שנוספו במסך "עובדים" ועוד לא נקלטו במכשיר המנהל – empnew/{card} = { name, uid?, at, by } (posAuth empAdd). o.pub – רק מה שפורסם
async function cardsOf(db, o) {
  const m = new Map();
  try {
    const s = await db.doc('cfg/main').get();
    const j = s.exists && typeof s.get('data') === 'string' ? JSON.parse(s.get('data')) : null;
    for (const c of (j && Array.isArray(j.cats) ? j.cats : [])) {
      if (!c || c.beh !== 'emp' || !Array.isArray(c.subs)) continue;
      for (const x of c.subs) if (x && typeof x.id === 'string' && CARD_RE.test(x.id) && !m.has(x.id)) m.set(x.id, String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'עובד');
    }
  } catch (e) { /* הגדרות פגומות – אין כרטיסים */ }
  if (!(o && o.pub)) for (const d of (await db.collection('empnew').limit(300).get()).docs) if (CARD_RE.test(d.id) && !m.has(d.id) && typeof d.get('name') === 'string') m.set(d.id, d.get('name'));
  return m;
}

// ---------- מונים ונעילות ----------
const int = (v) => (Number.isInteger(v) ? v : 0);
function lockState(rec, now) {
  const u = rec ? int(rec.lockUntil) : 0;
  return u > now ? { locked: true, wait: u - now } : { locked: false, wait: 0 };
}
// אחרי קוד שגוי. → { n, w, lv, lockUntil, lastLock, lock, dur, left }
function afterFail(rec, now, conf) {
  const r = rec || {};
  const fresh = !Number.isInteger(r.w) || now - r.w >= conf.win;
  const n = (fresh ? 0 : int(r.n)) + 1, w = fresh ? now : r.w;
  if (n >= conf.max) {
    const prev = conf.decay > 0 && Number.isInteger(r.lastLock) && now - r.lastLock < conf.decay ? int(r.lv) : 0;
    const lv = prev + 1, dur = conf.locks[Math.min(lv, conf.locks.length) - 1];
    return { n: 0, w: now, lv, lockUntil: now + dur, lastLock: now, lock: true, dur, left: 0 };
  }
  return { n, w, lv: int(r.lv), lockUntil: int(r.lockUntil), lastLock: int(r.lastLock), lock: false, dur: 0, left: conf.max - n };
}
const minTxt = (ms) => Math.max(1, Math.ceil(ms / MIN));

// ---------- שמירה על ניסיון קוד בתוך טרנזקציה (16.12.2026 – משותף לשעון בקוד, למוכר בקוד ולקוד הבעלים בקופה נעולה) ----------
// check() – הקריאות של הבדיקה עצמה (לפני כל כתיבה) → true = קוד נכון. נעול – check לא נקרא. שגוי – המונים נכתבים (ואם הגיע לתקרה – נעילה + poslog).
//   o.pfx: '' – קודי העובדים (poseclk/u_{uid}, poseclk/biz – אותם מונים לשעון ולמוכר, כי זה אותו מרחב של 10,000 קודים);
//          'own_' – קוד הבעלים לפתיחת קופה נעולה (poseclk/own_u_{uid}, poseclk/own_biz – מונה נפרד).
//   o.logK – [מפתח יומן לנעילת מכשיר, מפתח יומן לנעילת עסק].
// → { ok: true } | { f: { why: 'code-locked', wait, biz, aU?, aB?, uDur?, bDur? } | { why: 'bad-code', left } }
async function guardTx(tx, db, uid, dev, now, check, o) {
  const pfx = (o && o.pfx) || '', logK = (o && o.logK) || ['ecode-lock', 'ecode-biz-lock'];
  const uRef = db.doc('poseclk/' + pfx + 'u_' + uid), bRef = db.doc('poseclk/' + pfx + 'biz');
  const u = await tx.get(uRef), b = await tx.get(bRef);
  const ur = u.exists ? u.data() : null, br = b.exists ? b.data() : null;
  const lu = lockState(ur, now), lb = lockState(br, now);
  if (lu.locked || lb.locked) return { f: { why: 'code-locked', wait: Math.max(lu.wait, lb.wait), biz: lb.locked } };
  if (await check()) return { ok: true };
  const nu = afterFail(ur, now, DEV), nb = afterFail(br, now, BIZ);
  const row = (x) => ({ n: x.n, w: x.w, lv: x.lv, lockUntil: x.lockUntil, lastLock: x.lastLock, upd: now });
  tx.set(uRef, Object.assign(row(nu), { uid, dev: dev || null }));
  tx.set(bRef, row(nb));
  if (nu.lock) tx.set(db.collection('poslog').doc(), { k: logK[0], by: uid, dev: dev || null, lv: nu.lv, until: nu.lockUntil, at: now });
  if (nb.lock) tx.set(db.collection('poslog').doc(), { k: logK[1], by: uid, dev: dev || null, until: nb.lockUntil, at: now });
  return { f: nu.lock || nb.lock ? { why: 'code-locked', wait: Math.max(nu.lock ? nu.dur : 0, nb.lock ? nb.dur : 0), aU: nu.lock, aB: nb.lock, uDur: nu.dur, bDur: nb.dur, biz: nb.lock }
    : { why: 'bad-code', left: nu.left } };
}

// ---------- אסימון מוכר (16.12.2026): מי מכר, בלי חשבון באפליקציה ----------
// posAuth op 'seller' (קוד העובד נכון) מחזיר אסימון חתום: { v, b: עסק, u: המשתמש המחובר, c: כרטיס, n: שם, d: קופה|null, i: הונפק, e: תוקף }.
// posSale / posReturn מקבלים ecTok ורושמים ec (כרטיס) ו-ecn (שם) רק מתוך אסימון שהחתימה שלו תקינה – הקופה לא יכולה "להמציא" מוכר.
// החתימה: HMAC-SHA256 במפתח שנגזר (HKDF, salt נפרד מטביעת הקוד) מ-CARD_ENC_KEY לכל עסק. הקוד עצמו לא באסימון.
const TSALT = Buffer.from('large-pami/pos-seller/v1', 'utf8');
const TOK_MS = 12 * 60 * MIN;            // תוקף האסימון (המכשיר מנקה את המוכר אחרי 15 דקות בלי שימוש – זה רק התקרה)
const TOK_LATE_MS = 72 * 60 * MIN;       // מכירה בלי רשת / מהתור שנמכרה בתוך התוקף – מתקבלת עד 72 שעות אחרי התוקף
const TOK_RE = /^[A-Za-z0-9_-]{20,600}\.[A-Za-z0-9_-]{43}$/;
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
function tokKey(bizId, secret) {
  return Buffer.from(crypto.hkdfSync('sha256', CARD.material(secret === undefined ? KEY.value() : secret), TSALT, Buffer.from('biz:' + bizId, 'utf8'), 32));
}
function tokSign(bizId, p, secret) {
  const body = b64u(JSON.stringify({ v: 1, b: bizId, u: p.u, c: p.c, n: p.n, d: p.d || null, i: p.i, e: p.e }));
  return body + '.' + b64u(crypto.createHmac('sha256', tokKey(bizId, secret)).update('sel:' + body, 'utf8').digest());
}
// → { ok: true, p } | { ok: false, why: 'format' | 'sig' | 'biz' }. לא זורק (חוץ מסוד חסר – no-card-key)
function tokOpen(bizId, tok, secret) {
  if (typeof tok !== 'string' || !TOK_RE.test(tok)) return { ok: false, why: 'format' };
  const [body, sig] = tok.split('.');
  const want = crypto.createHmac('sha256', tokKey(bizId, secret)).update('sel:' + body, 'utf8').digest();
  const got = unb64u(sig);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return { ok: false, why: 'sig' };
  let p = null;
  try { p = JSON.parse(unb64u(body).toString('utf8')); } catch (e) { return { ok: false, why: 'format' }; }
  if (!p || p.v !== 1 || typeof p.c !== 'string' || !CARD_RE.test(p.c) || typeof p.u !== 'string' || !Number.isInteger(p.i) || !Number.isInteger(p.e)) return { ok: false, why: 'format' };
  if (p.b !== bizId) return { ok: false, why: 'biz' };
  return { ok: true, p: { u: p.u, c: p.c, n: String(p.n || '').slice(0, 60), d: typeof p.d === 'string' ? p.d : null, i: p.i, e: p.e } };
}
// האם האסימון מתאים למכירה הזו. o = { uid, dev, soldAt, now, late (off / rs) } → null (מתאים) | סיבה
function tokFits(p, o) {
  if (p.u !== o.uid) return 'uid';
  if (p.d && o.dev && p.d !== o.dev) return 'dev';
  const at = Number.isInteger(o.soldAt) ? o.soldAt : o.now;
  if (at < p.i - 5 * MIN) return 'early';
  if (o.now <= p.e) return null;
  if (o.late && at <= p.e && o.now <= p.e + TOK_LATE_MS) return null;
  return 'exp';
}

module.exports = { KEY, CODE_RE, CARD_RE, WHO_PFX, DEV, BIZ, JUST_IN_MS, TOK_MS, TOK_LATE_MS, checkNew, lookup, cardsOf, lockState, afterFail, minTxt, guardTx, tokSign, tokOpen, tokFits };
