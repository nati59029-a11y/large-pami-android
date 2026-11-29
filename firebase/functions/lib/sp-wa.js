'use strict';
// ספיישל פרינט – ערוץ לכל לקוח ווצאפ אוטומטי (משימה 2026-11-29, המשך "ערוץ לכל לקוח"). ספרייה בלבד – בלי onCall. נטענת מ-lib/sp-mail.js.
//
//   CH / chOf(cust)    – ערוץ הלקוח: spc/{id}.ch = 'mail' | 'wa' | 'both' | 'none'. לקוח בלי שדה (או ערך לא מוכר): 'mail' אם יש em תקין, אחרת 'none'.
//                        הערך המחושב לא נכתב למסד (אין מיגרציה). chSet(cust) – true רק אם השדה נשמר במפורש.
//   cfgWa(v) / waCfg(d) – spcfg/main.wa = { tpl: { <kind>: { n, lang, p:[...] } } }. מנהל מגדיר דרך spCfgSet({ wa }) (מחליף את כל הערך).
//                        n – שם התבנית המאושרת אצל Meta (a-z, 0-9, _). lang – ברירת מחדל 'he'. p – סדר הפרמטרים {{1}}…{{N}} (עד 10), מתוך PARAMS[kind];
//                        בלי p – DEFP[kind] (הסדר של נוסחי התבניות בדוח 10). סוג בלי תבנית = אין ווצאפ אוטומטי לסוג הזה (גיבוי למייל).
//   viaWa(db, a)       – שליחת תבנית אחת דרך WhatsApp Business הקיים של העסק (המזכירה): sec_cfg/wa.pnid, "עצור הכל" (stop.on – רק אוטומטי),
//                        מונה היציאות היומי של העסק (ar-send.countOut, sec_cfg/wa_use), lib/sec-wa.js send. מחזיר { ok, to, id?, why? } – לעולם לא זורק.
//                        why: no-tpl | no-phone | no-wa (אין מספר עסקי) | no-token | stopped | limit | no-link | wa-rejected | wa-quota | wa-network | wa-timeout | …
//   הנמען – רק מהטלפון שבכרטיס הלקוח (waNum). המפתח (WA_ACCESS_TOKEN) לא נכתב לשום יומן, תשובה או שגיאה.

const W = require('./sec-wa');

const CH = Object.freeze(['mail', 'wa', 'both', 'none']);
const WA_KINDS = Object.freeze(['use', 'load', 'void', 'adj', 'low', 'exp', 'rep', 'link', 'pl']);
const TPL_RE = /^[a-z0-9_]{1,100}$/;
const LANG_RE = /^[a-z]{2}(_[A-Z]{2})?$/;
const P_MAX = 10;
// פרמטרים מותרים לכל סוג (שמות קבועים; הערכים מחושבים בשרת בלבד)
const BASE = ['n', 'biz', 'link'];
const PACK = ['tn', 'bal', 'exp'];
const PARAMS = Object.freeze({
  use: BASE.concat(PACK, ['what', 'amt']),
  load: BASE.concat(PACK, ['amt']),
  void: BASE.concat(PACK, ['what', 'amt']),
  adj: BASE.concat(PACK, ['what', 'amt']),
  low: BASE.concat(PACK, ['pct']),
  exp: BASE.concat(PACK, ['days']),
  rep: BASE.concat(['tot', 'used']),
  link: BASE.slice(),
  pl: BASE.concat(['pl']),
});
// סדר ברירת המחדל – תואם לנוסחי התבניות להגשה ל-Meta (תוצרים/10-ערוצים-וואטסאפ-שרת.md)
const DEFP = Object.freeze({
  use: ['n', 'what', 'amt', 'bal', 'exp', 'biz'],
  load: ['n', 'tn', 'amt', 'exp', 'biz'],
  void: ['n', 'what', 'amt', 'bal', 'biz'],
  adj: ['n', 'tn', 'what', 'bal', 'biz'],
  low: ['n', 'tn', 'bal', 'pct', 'exp', 'biz'],
  exp: ['n', 'tn', 'days', 'exp', 'bal', 'biz'],
  rep: ['n', 'tot', 'used', 'biz'],
  link: ['n', 'link', 'biz'],
  pl: ['n', 'pl', 'biz'],
});

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const addrOk = (v) => typeof v === 'string' && /^[^\s@<>()",;:\\[\]]{1,64}@[A-Za-z0-9.-]{1,180}\.[A-Za-z]{2,24}$/.test(v.trim());
const chSet = (c) => !!c && CH.includes(c.ch);
const chOf = (c) => (chSet(c) ? c.ch : c && addrOk(c.em) ? 'mail' : 'none');

function badWa(msg) {
  const { HttpsError } = require('firebase-functions/v2/https');
  return new HttpsError('invalid-argument', msg, { reason: 'bad-wa' });
}
// spCfgSet({ wa }) → ערך נקי (או HttpsError bad-wa)
function cfgWa(v) {
  if (!isObj(v)) throw badWa('הגדרות הווצאפ לא תקינות');
  for (const k of Object.keys(v)) if (k !== 'tpl') throw badWa('שדה לא מוכר בהגדרות הווצאפ');
  const out = { tpl: {} };
  if (v.tpl === undefined) return out;
  if (!isObj(v.tpl)) throw badWa('תבניות הווצאפ לא תקינות');
  for (const [kind, t] of Object.entries(v.tpl)) {
    if (!WA_KINDS.includes(kind)) throw badWa('סוג הודעה לא מוכר בתבניות הווצאפ');
    if (t === null || (isObj(t) && (t.n === '' || t.n === undefined))) continue; // בלי תבנית לסוג הזה
    if (!isObj(t)) throw badWa('תבנית לא תקינה');
    for (const f of Object.keys(t)) if (!['n', 'lang', 'p'].includes(f)) throw badWa('שדה לא מוכר בתבנית');
    if (typeof t.n !== 'string' || !TPL_RE.test(t.n)) throw badWa('שם תבנית לא תקין (אותיות לועזיות קטנות, ספרות וקו תחתון)');
    const o = { n: t.n, lang: 'he' };
    if (t.lang !== undefined) { if (typeof t.lang !== 'string' || !LANG_RE.test(t.lang)) throw badWa('שפת תבנית לא תקינה (למשל he)'); o.lang = t.lang; }
    if (t.p !== undefined) {
      if (!Array.isArray(t.p) || t.p.length > P_MAX || t.p.some((x) => typeof x !== 'string' || !PARAMS[kind].includes(x))) throw badWa('פרמטרים לא תקינים בתבנית (' + kind + ')');
      o.p = t.p.slice();
    }
    out.tpl[kind] = o;
  }
  return out;
}
// הערך השמור → { tpl: { kind: { n, lang, p } } } (רק תבניות תקינות; בלי p – DEFP)
function waCfg(d) {
  const out = { tpl: {} };
  const t = isObj(d) && isObj(d.tpl) ? d.tpl : {};
  for (const k of WA_KINDS) {
    const x = t[k];
    if (!isObj(x) || typeof x.n !== 'string' || !TPL_RE.test(x.n)) continue;
    const p = Array.isArray(x.p) && x.p.length <= P_MAX && x.p.every((y) => PARAMS[k].includes(y)) ? x.p.slice() : DEFP[k].slice();
    out.tpl[k] = { n: x.n, lang: typeof x.lang === 'string' && LANG_RE.test(x.lang) ? x.lang : 'he', p };
  }
  return out;
}

// יומן המזכירה (sec_log) – כמו ar-send: עצירה, חריגת מונה וכשל נרשמים שם, כדי שהמנהל יראה אותם במקום אחד
async function secLog(db, by, act, extra) {
  try {
    const res = require('../secretary')._core.logRes(act, extra) || {};
    await db.collection('sec_log').doc().set(Object.assign({ t: Date.now(), by: String(by || ''), who: 'sp', act, ch: 'wa' }, extra || {}, res));
  } catch (e) { /* היומן לעולם לא מכשיל שליחה */ }
}
const reasonOf = (e) => String((e && e.details && e.details.reason) || (e && typeof e.code === 'string' && e.code) || 'error').slice(0, 40);

// a = { kind, ph (מכרטיס הלקוח), vals:{ n, biz, … }, cfgD (spcfg/main), auto, by, now, bizId?, token, send? }
async function viaWa(db, a) {
  const now = a.now || Date.now();
  const t = waCfg(a.cfgD && a.cfgD.wa).tpl[a.kind];
  if (!t) return { ok: false, to: '', why: 'no-tpl' };
  const to = W.waNum(a.ph);
  if (!to) return { ok: false, to: '', why: 'no-phone' };
  const params = t.p.map((k) => (a.vals && a.vals[k] != null ? String(a.vals[k]) : ''));
  if (t.p.includes('link') && !(a.vals && a.vals.link)) return { ok: false, to, why: 'no-link' };
  const cs = await db.doc('sec_cfg/wa').get();
  const cfg = cs.exists ? cs.data() || {} : {};
  if (!cfg.pnid) return { ok: false, to, why: 'no-wa' };
  if (!a.token) return { ok: false, to, why: 'no-token' };
  const stop = isObj(cfg.stop) ? cfg.stop : {};
  if (stop.on === true && a.auto !== false) {
    await secLog(db, a.by, 'spStopped', { tgt: to, note: 'sp:' + a.kind });
    return { ok: false, to, why: 'stopped' };
  }
  if (!(await require('./ar-send').countOut(db, now))) {
    await secLog(db, a.by, 'outLimit', { note: 'sp' });
    return { ok: false, to, why: 'limit' };
  }
  try {
    // אסימון של העסק (חיבור עצמי, lib/wa-tok.js) אם יש; אחרת הגלובלי – כמו ar-send.sendWa
    const r = await (a.send || W.send)(await require('./wa-tok').tokHere(db, a.token, a.bizId), cfg.pnid, to, { tpl: { name: t.n, lang: t.lang, params } });
    await secLog(db, a.by, 'spWa', { tgt: to, note: (a.auto !== false ? 'auto:' : 'click:') + a.kind, res: 'ok' });
    return { ok: true, to, id: r && r.wamid ? String(r.wamid).slice(0, 300) : '' };
  } catch (e) {
    const why = reasonOf(e);
    await secLog(db, a.by, 'sendFail', { tgt: to, note: 'sp:' + why });
    return { ok: false, to, why };
  }
}

module.exports = { CH, WA_KINDS, PARAMS, DEFP, P_MAX, chOf, chSet, cfgWa, waCfg, viaWa };
