'use strict';
// המזכירה ממלאת טפסים – שלב 3 (29.11.2026): כרטיס "פרטי עסק לטפסים".
// sec_fcard/main – שדות קבועים + שדות חופשיים (טקסט רגיל; ת.ז. היא פרט רגיל לפי החלטת המשתמש, סבב 2).
// sec_fcard/bank – פרטי בנק, sec_fcard/sig – תמונת חתימה (PNG): מוצפנים בלבד (SENS.seal עם SEC_SENS_KEY, AAD = הנתיב היחסי),
// ונפתחים רק בשרת, בשלב המילוי ואחרי אישור המנהל לטופס הזה (שלב 4). לאפליקציה חוזר רק "יש/אין" + 4 ספרות אחרונות.
// כלל ברזל: שום שגיאה ושום רישום ביומן לא כוללים ערך מהכרטיס.

const SENS = require('./sec-sens');

const COLL = 'sec_fcard';
const P_MAIN = COLL + '/main', P_BANK = COLL + '/bank', P_SIG = COLL + '/sig';
// השדות הקבועים (מפתח → אורך מרבי). התוויות בעברית – באפליקציה
const FIX = Object.freeze({
  name: 80, vat: 20, type: 40, contact: 60, role: 40, idn: 20, phone: 30, email: 120,
  addr: 120, city: 60, zip: 12, site: 200, field: 80, est: 20,
});
const EXT_MAX = 50, LAB_MAX = 60, V_MAX = 300, DOM_MAX = 20;
const K_RE = /^[a-z0-9_]{1,30}$/;
const DOM_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const SIG_MAX = 200 * 1024; // בתים של ה-PNG אחרי פענוח base64
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const clean = (v, n) => SENS.clean(v, n);
const err = (reason, msg) => Object.assign(new Error(msg), { reason });

// קלט fcSet → { f, ext, doms }. שדה ריק לא נשמר. זורק { reason } על קלט לא תקין
function readMain(input) {
  const src = input && typeof input.f === 'object' && input.f && !Array.isArray(input.f) ? input.f : {};
  const f = {};
  for (const k of Object.keys(src)) {
    if (!Object.prototype.hasOwnProperty.call(FIX, k)) throw err('bad-field', 'שדה לא מוכר בכרטיס');
    if (src[k] == null || src[k] === '') continue;
    if (typeof src[k] !== 'string') throw err('bad-field', 'ערך לא תקין בכרטיס');
    const v = clean(src[k], FIX[k]);
    if (v.length > FIX[k]) throw err('too-long', 'ערך ארוך מדי בכרטיס (עד ' + FIX[k] + ' תווים)');
    if (v) f[k] = v;
  }
  const rawExt = input && input.ext == null ? [] : input && input.ext;
  if (!Array.isArray(rawExt)) throw err('bad-ext', 'שדות נוספים: רשימה לא תקינה');
  if (rawExt.length > EXT_MAX) throw err('too-many', 'עד ' + EXT_MAX + ' שדות נוספים');
  const ext = [], seen = new Set();
  for (const x of rawExt) {
    if (!x || typeof x !== 'object' || typeof x.k !== 'string' || !K_RE.test(x.k) || seen.has(x.k)) throw err('bad-ext', 'שדה נוסף לא תקין');
    const lab = clean(x.lab, LAB_MAX), v = clean(x.v, V_MAX);
    if (!lab || lab.length > LAB_MAX) throw err('bad-ext', 'שם השדה הנוסף: 1–' + LAB_MAX + ' תווים');
    if (v.length > V_MAX) throw err('too-long', 'ערך שדה נוסף: עד ' + V_MAX + ' תווים');
    seen.add(x.k); ext.push({ k: x.k, lab, v });
  }
  const rawDoms = input && input.doms == null ? [] : input && input.doms;
  if (!Array.isArray(rawDoms) || rawDoms.length > DOM_MAX) throw err('bad-doms', 'אתרים מאושרים: עד ' + DOM_MAX);
  const doms = [];
  for (const d of rawDoms) {
    const s = typeof d === 'string' ? d.trim().toLowerCase() : '';
    if (!DOM_RE.test(s)) throw err('bad-doms', 'כתובת אתר לא תקינה ברשימת האתרים המאושרים');
    if (!doms.includes(s)) doms.push(s);
  }
  return { f, ext, doms };
}

// קלט fcBank → { bank, br, acct, nm }, last4
function readBank(input) {
  const x = input && typeof input === 'object' ? input : {};
  const bank = clean(x.bank, 40), br = clean(x.br, 10), acct = clean(x.acct, 20), nm = clean(x.nm, 60);
  if (!bank || bank.length > 40) throw err('bad-bank', 'שם/מספר הבנק: 1–40 תווים');
  if (!/^\d{1,5}$/.test(br)) throw err('bad-bank', 'סניף: ספרות בלבד (עד 5)');
  if (!/^[\d-]{4,20}$/.test(acct) || acct.replace(/\D/g, '').length < 4) throw err('bad-bank', 'מספר חשבון: 4–20 ספרות');
  if (nm.length > 60) throw err('bad-bank', 'שם בעל החשבון: עד 60 תווים');
  const digits = acct.replace(/\D/g, '');
  return { v: { bank, br, acct, nm }, last4: digits.slice(-4) };
}

// קלט fcSig → { png (base64), w, h }. PNG בלבד, עד SIG_MAX
function readSig(input) {
  const x = input && typeof input === 'object' ? input : {};
  const b64 = typeof x.png === 'string' ? x.png.replace(/^data:image\/png;base64,/, '') : '';
  if (!b64 || b64.length > Math.ceil(SIG_MAX / 3) * 4 + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) throw err('bad-sig', 'החתימה: תמונת PNG עד 200KB');
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > SIG_MAX || buf.length < 60 || !buf.subarray(0, 8).equals(PNG_MAGIC)) throw err('bad-sig', 'החתימה: תמונת PNG עד 200KB');
  const w = Number(x.w), h = Number(x.h);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 2000 || h > 2000) throw err('bad-sig', 'מידות החתימה לא תקינות');
  return { png: buf.toString('base64'), w, h };
}

// תצוגה מוסתרת (לאפליקציה ולתכנון): בלי פרטי בנק ובלי תמונת החתימה
function view(main, bank, sig) {
  const m = main && main.exists ? main.data() : {};
  const b = bank && bank.exists ? bank.data() : null, s = sig && sig.exists ? sig.data() : null;
  return {
    f: m.f && typeof m.f === 'object' ? m.f : {}, ext: Array.isArray(m.ext) ? m.ext : [], doms: Array.isArray(m.doms) ? m.doms : [],
    ver: m.ver || 0, t: m.t || 0,
    bank: b ? { has: true, last4: typeof b.last4 === 'string' ? b.last4 : '', t: b.t || 0 } : { has: false },
    sig: s ? { has: true, w: s.w || 0, h: s.h || 0, t: s.t || 0 } : { has: false },
  };
}
async function read(db) {
  const [m, b, s] = await Promise.all([db.doc(P_MAIN).get(), db.doc(P_BANK).get(), db.doc(P_SIG).get()]);
  return view(m, b, s);
}
// פתיחה – רק בשרת, רק בשלב המילוי אחרי אישור המנהל לטופס (שלב 4). מחזיר null אם אין / לא נפתח
async function openBank(db, key, bizId) {
  const s = await db.doc(P_BANK).get();
  return s.exists ? SENS.open(key, bizId, P_BANK, s.get('box')) : null;
}
async function openSig(db, key, bizId) {
  const s = await db.doc(P_SIG).get();
  const o = s.exists ? SENS.open(key, bizId, P_SIG, s.get('box')) : null;
  return o && typeof o.png === 'string' ? { png: Buffer.from(o.png, 'base64'), w: s.get('w') || 0, h: s.get('h') || 0 } : null;
}

module.exports = { COLL, P_MAIN, P_BANK, P_SIG, FIX, EXT_MAX, SIG_MAX, readMain, readBank, readSig, view, read, openBank, openSig };
