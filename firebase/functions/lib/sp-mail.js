'use strict';
const WA_WAIT = ['no-wa', 'no-link', 'no-tpl', 'no-token', 'no-phone', 'stopped', 'limit'];
// ספיישל פרינט – מיילים ללקוח (משימה 2026-11-29, שלב 4). ספרייה בלבד – בלי onCall. נטענת מ-sp.js (נקודת ההרחבה) ומ-sp-google.js (spSend, spGmail).
//
//   after(info)        – sp.js קורא אחרי שהטרנזקציה של פעולת כסף נשמרה (רק פעולה חדשה). מחזיר את מה שיופיע בתשובה כ-mail:
//                        { st:'off' } כבוי · { st:'none', why:'no-mail'|'no-addr'|'no-cust' } אי אפשר לשלוח ללקוח הזה ·
//                        { st:'ask', kind, l, subj, text } "לשאול" – טיוטה; שולחים ב-spSend · { st:'skip' } האפליקציה ביקשה לא לשלוח הפעם ·
//                        { st:'sent', via:'gmail'|'smtp' } · { st:'fail', why } · { st:'bad' } קלט mail לא תקין (לא נשלח כלום).
//                        input.mail מהאפליקציה: לא קיים, או { skip:true|false } בלבד.
//   cfgMail(v)         – spCfgSet({ mail }) → ערך נקי ל-spcfg/main.mail או HttpsError (bad-mail).
//                        { modes:{ use, load, void, adj, low, exp: 'auto'|'ask'|'off' }, inc:{ bal, hist, exp, link: bool }, name: שם השולח (עד 60) }
//                        ברירת מחדל (הנחה, 00-בקשה.md סעיף 5, 7): פעולות ידניות 'ask', תזכורות (low, exp) 'off'; כל התוכן מסומן.
//   deliver(db, o)     – שליחה אחת (גם spSend ו-spDaily של שלב 6): o = { bizId, kind, l?, p?, c?, mid, by, now, days? }.
//                        mid = מזהה מסמך ב-spm – שמור מראש (create), כך שאותה שליחה לא יוצאת פעמיים (ניסיון חוזר → { st:'dup' }).
//
//
// ערוץ לכל לקוח (המשך 29.11): spc/{id}.ch = 'mail' | 'wa' | 'both' | 'none' (lib/sp-wa.js chOf – בלי שדה: 'mail' אם יש em, אחרת 'none').
//   deliver מנתב לפי הערוץ: ווצאפ = תבנית Meta (spcfg/main.wa.tpl[kind]) דרך WhatsApp Business של העסק (sp-wa.viaWa). אין חיבור / אין תבנית /
//   השליחה נכשלה / עצור / מגבלה → גיבוי למייל (אם יש em ו-noMail כבוי). 'both' = שני הערוצים (ווצאפ ב-spm/{mid}_w, מייל ב-spm/{mid}).
//   o.ch:'mail' – מייל בלבד (שליחה ידנית). textOf – הטקסט המוכן ל-wa.me (שליחה ידנית בווצאפ), בלי שליחה.
//   סוגים נוספים ל-spSend: link (קישור לאזור האישי – רק קישור פעיל שהמנהל יצר), pl (מחירון, plMsg של המקור; t = סוג, d = הנחה %).
// כללים:
//   - הנמען רק מכתובת המייל במסמך הלקוח (spc/{id}.em), ורק אם noMail כבוי והלקוח לא נמחק. אין כתובת מהאפליקציה.
//   - Gmail של העסק קודם (spcfg/main.gm.st === 'ok', אסימון מוצפן ב-private/sp_gsend). From = הכתובת שחוברה.
//     החיבור פג (invalid_grant) → gm.st='expired' (פעם אחת) + התראה לכל המנהלים.
//     6.12.2026 (החלטת המשתמש): אין נפילה ל-SMTP הכללי – מיילים ללקוח יוצאים רק מה-Gmail של העסק.
//     בלי Gmail מחובר → { ok:false, why:'gmail-none' }; שגיאת Gmail → כשל (אפשר לשלוח שוב). viaSmtp נשאר בקובץ אבל לא בשימוש.
//   - SMTP: nodemailer, אותם סודות כמו מייל ההזמנה (MAIL_USER / MAIL_APP_PASSWORD, MAIL_HOST/PORT/FROM), בלי קובץ מצורף.
//   - חריג (2.12.2026): o.pdf (Buffer, נבדק ב-spSend) בדו"ח (rep) – PDF אחד מצורף, "דוח-<שם הלקוח>.pdf", ב-Gmail (multipart/mixed, בלי HTML) וב-SMTP.
//     הקובץ לא נשמר ולא נרשם (spm בלי תוכן, כמו תמיד).
//     From = שם העסק + כתובת המערכת; Reply-To = כתובת ה-Gmail שחוברה, או אימייל העסק (spcfg/main.biz.email).
//     ar-send.js ו-invite-mail.js לא משתנים (רק קריאה ל-headerSafe / smtpOk / secretsOk / esc).
//   - הגבלת קצב: spMailRate/b-<bizId> (בשורש, שרת בלבד) – 30 לשעה, 200 ליום לעסק. גם מייל הבדיקה נספר.
//   - יומן spm/{mid}: { c, kind, to, via, at, ok, why, by } – בלי נושא ובלי תוכן. אסימון / סוד לא נכתבים לשום יומן, תשובה או שגיאה.
//   - כל כותרת עוברת headerSafe / hdr (בלי CR/LF); הגוף – base64 (Gmail) או nodemailer.

const { HttpsError } = require('firebase-functions/v2/https');
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const G = require('./sec-google');
const C = require('./sp-calc');
const W = require('./sec-wa');
const WA = require('./sp-wa');

const MAIL_USER = defineSecret('MAIL_USER');
const MAIL_APP_PASSWORD = defineSecret('MAIL_APP_PASSWORD');
const MAIL_HOST = defineString('MAIL_HOST', { default: 'smtp.gmail.com', description: 'שרת SMTP למייל ההזמנה (למשל smtp.resend.com)' });
const MAIL_PORT = defineString('MAIL_PORT', { default: '465', description: 'פורט SMTP: 465/2465 (SSL) או 587/2587 (STARTTLS)' });
const MAIL_FROM = defineString('MAIL_FROM', { default: '', description: 'כתובת השולח. ריק = MAIL_USER' });
const WA_ACCESS_TOKEN = defineSecret('WA_ACCESS_TOKEN'); // אותו סוד של המזכירה (secretary-wa.js, ar.js)
// הסודות שכל פונקציה ששולחת הודעה ללקוח צריכה (Gmail + SMTP + ווצאפ)
const SECRETS = [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, MAIL_USER, MAIL_APP_PASSWORD, WA_ACCESS_TOKEN];

const TOK = 'private/sp_gsend';
const ACT = ['use', 'load', 'void', 'adj'];
const KINDS = ['use', 'load', 'void', 'adj', 'low', 'exp'];
const SEND_KINDS = ['use', 'load', 'void', 'adj', 'low', 'exp', 'rep', 'link', 'pl']; // spSend (link, pl – ידני בלבד)
const MODES = ['auto', 'ask', 'off'];
const DEF = Object.freeze({ modes: { use: 'ask', load: 'auto', void: 'ask', adj: 'ask', low: 'off', exp: 'off' }, inc: { bal: true, hist: true, exp: true, link: true }, name: '' });
const LIMITS = [{ k: 'h', win: 3600e3, max: 30 }, { k: 'd', win: 864e5, max: 200 }];
const TEXT_MAX = 8000;
const keyOf = () => G.sv(G.SEC_GOOGLE_KEY);
const bad = (msg) => new HttpsError('invalid-argument', msg, { reason: 'bad-mail' });

// ---------- הגדרות ----------
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function cfgMail(v) {
  if (!isObj(v)) throw bad('הגדרות המייל לא תקינות');
  for (const k of Object.keys(v)) if (!['modes', 'inc', 'name'].includes(k)) throw bad('שדה לא מוכר בהגדרות המייל');
  const out = mailCfg(null);
  if (v.modes !== undefined) {
    if (!isObj(v.modes)) throw bad('מצבי המייל לא תקינים');
    for (const [k, m] of Object.entries(v.modes)) {
      if (!KINDS.includes(k)) throw bad('סוג פעולה לא מוכר בהגדרות המייל');
      if (!MODES.includes(m)) throw bad('מצב מייל לא תקין (אוטומטי / לשאול / כבוי)');
      if ((k === 'low' || k === 'exp') && m === 'ask') throw bad('בתזכורות אפשר רק אוטומטי או כבוי');
      out.modes[k] = m;
    }
  }
  if (v.inc !== undefined) {
    if (!isObj(v.inc)) throw bad('תוכן המייל לא תקין');
    for (const [k, b] of Object.entries(v.inc)) {
      if (!Object.keys(DEF.inc).includes(k) || typeof b !== 'boolean') throw bad('תוכן המייל לא תקין');
      out.inc[k] = b;
    }
  }
  if (v.name !== undefined) {
    if (typeof v.name !== 'string' || v.name.length > 60 || /[\r\n<>"\\]/.test(v.name)) throw bad('שם השולח לא תקין (עד 60 תווים, בלי סימנים מיוחדים)');
    out.name = v.name.trim();
  }
  return out;
}
// הערך השמור (או חסר) → הגדרה מלאה, עם ברירות המחדל
function mailCfg(d) {
  const x = isObj(d) ? d : {};
  const modes = {}, inc = {};
  for (const k of KINDS) modes[k] = isObj(x.modes) && MODES.includes(x.modes[k]) && !((k === 'low' || k === 'exp') && x.modes[k] === 'ask') ? x.modes[k] : DEF.modes[k];
  for (const k of Object.keys(DEF.inc)) inc[k] = isObj(x.inc) && typeof x.inc[k] === 'boolean' ? x.inc[k] : DEF.inc[k];
  return { modes, inc, name: typeof x.name === 'string' ? x.name.slice(0, 60) : '' };
}
function gmOf(d) {
  const g = isObj(d) ? d : null;
  return g && G.addrOf(g.addr) ? { addr: G.addrOf(g.addr), st: g.st === 'ok' ? 'ok' : 'expired', at: Number(g.at) || 0, by: typeof g.by === 'string' ? g.by : '' } : null;
}

// ---------- תלויות (בבדיקות – setDeps) ----------
let OVR = {};
function defaultDeps() {
  const IM = require('../invite-mail')._core;
  return {
    secrets: () => { try { return IM.secretsOk(MAIL_USER.value(), MAIL_APP_PASSWORD.value()); } catch (e) { return null; } },
    smtp: () => { try { return { host: MAIL_HOST.value(), port: MAIL_PORT.value(), from: MAIL_FROM.value() }; } catch (e) { return {}; } },
    transport: (cfg) => require('nodemailer').createTransport(cfg),
    push: pushMgrs,
    waToken: () => { try { return WA_ACCESS_TOKEN.value() || ''; } catch (e) { return ''; } },
    waSend: undefined, // undefined = sec-wa.send (בבדיקות – wa-mock דרך WA_GRAPH_BASE)
  };
}
const deps = () => Object.assign(defaultDeps(), OVR);
function setDeps(o) { OVR = Object.assign({}, o || {}); }

// התראת טלפון לכל מנהלי העסק (admins). כשל – רק ביומן, לעולם לא מכשיל
async function pushMgrs(db, msg) {
  const RM = require('../secretary-remind')._core;
  const { getMessaging } = require('firebase-admin/messaging');
  const ad = await db.collection('admins').limit(50).get();
  let n = 0;
  for (const a of ad.docs) {
    try {
      const toks = await RM.tokensOf(db, a.id);
      if (!toks.length) continue;
      const r = await getMessaging().sendEachForMulticast(RM.fcmPayload(toks, msg, { data: { k: 'sp' }, tag: 'sp_' + msg.id }));
      if (r.responses.some((x) => x.success)) n++;
      await RM.dropTokens(db, a.id, r.responses.map((x, i) => (!x.success && x.error && RM.BAD_TOKEN.includes(x.error.code) ? toks[i] : null)).filter(Boolean));
    } catch (e) { logger.warn('sp-mail: push failed', { name: e && e.name, code: e && e.code }); }
  }
  return n;
}
async function notify(db, msg) { try { return await deps().push(db, msg); } catch (e) { logger.warn('sp-mail: notify failed', { name: e && e.name }); return 0; } }

// ---------- הגבלת קצב (בשורש, לכל עסק) ----------
async function takeRate(bizId, now) {
  const fs = getFirestore();
  const ref = fs.doc('spMailRate/b-' + bizId);
  return fs.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const d = s.exists ? s.data() || {} : {};
    const next = {};
    for (const l of LIMITS) {
      const c = d[l.k] && typeof d[l.k].t === 'number' && now - d[l.k].t < l.win ? d[l.k] : { t: now, n: 0 };
      if ((+c.n || 0) >= l.max) return false;
      next[l.k] = { t: c.t, n: (+c.n || 0) + 1 };
    }
    tx.set(ref, next);
    return true;
  });
}

// ---------- תוכן (התבניות של המקור: useMsg, renewMsg, repMsg) ----------
const m = (ag) => C.fmt(Number(ag) || 0);
const opM = (l) => (l.actName ? `${l.qty} × ${l.actName}` : `${l.qty} דפי ${l.size} ${l.mode === 'c' ? 'צבע' : 'ש״ל'}`);
const SUBJ = { use: 'עדכון הדפסה ויתרה', load: 'ברכות על רכישת חבילת ההדפסות', void: 'ביטול רישום הדפסה', adj: 'עדכון בחבילת ההדפסה', low: 'היתרה בחבילת ההדפסה עומדת להיגמר', exp: 'תוקף חבילת ההדפסה מסתיים בקרוב', rep: 'עדכון פעילות בחבילות ההדפסה', link: 'האזור האישי שלך', pl: 'מחירון מיוחד', test: 'בדיקת חיבור' };
const UNSUB = 'לא רוצים לקבל מאיתנו מיילים? השיבו למייל הזה ונסיר אתכם מהרשימה.';
const escH = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const htmlOf = (text) => '<div dir="rtl" style="font-family:Arial,sans-serif;white-space:pre-wrap;line-height:1.6">' + escH(text) + '</div>';
const day = (l) => C.ilDay(Number(l.at) || 0);

async function packHist(db, p) {
  const s = await db.collection('spl').where('p', '==', p).limit(200).get();
  return s.docs.map((x) => x.data()).filter((l) => l.k === 'use' && l.void !== true).sort((a, b) => (b.at || 0) - (a.at || 0));
}
// קישור לאזור האישי (sp-card.js): האסימון נשמר מוצפן על מסמך splink (box, AAD = נתיב) של הקישור שהמנהל יצר. אין קישור פעיל / אין מפתח → '' (המייל יוצא בלי קישור)
async function linkFor(db, bizId, cid) {
  if (!bizId || !cid) return '';
  try {
    const s = await getFirestore().collection('splink').where('biz', '==', bizId).where('c', '==', cid).get();
    const L = s.docs.filter((d) => !d.get('void') && d.get('box')).sort((a, b) => (Number(b.get('at')) || 0) - (Number(a.get('at')) || 0));
    for (const d of L) {
      const o = G.open(keyOf(), bizId, 'splink/' + d.id, d.get('box'));
      if (o && typeof o.t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(o.t)) return require('../sp-card')._core.urlOf(o.t);
    }
  } catch (e) { logger.warn('sp-mail: link failed', { name: e && e.name }); }
  return '';
}
// מחירון (plMsg של המקור): t = מפתח סוג ('' = כל החבילות), d = הנחה באחוזים 0–100. ערכי המחירון בשקלים (spcfg/main.types/items). מחזיר { text, line }
const sh = (v) => '₪' + (Number(v) || 0).toFixed(2);
const ICONS = { basic: '🖨️', inst: '🏫', ads: '📢', bw: '⚫' };
const icOf = (k, P) => (P && typeof P.ic === 'string' && P.ic) || ICONS[k] || '📦';
function rateRows(P, d) {
  const r = [], f = (v) => sh(v * (1 - d));
  if (P.c != null) { r.push(['הדפסת צבע A4', f(P.c)]); r.push(['הדפסת צבע A3', f(P.a3c != null ? P.a3c : P.c * 2)]); }
  else if (P.a3c != null) r.push(['הדפסת צבע A3', f(P.a3c)]);
  if (P.b != null) { r.push(['הדפסה שחור־לבן A4', f(P.b)]); r.push(['הדפסה שחור־לבן A3', f(P.b * 2)]); }
  // 1.12.2026 (print-cards_17): שורה לכל נייר מהרשימה של הסוג (סוג ישן – נגזרת מ-thin / thick)
  C.papersOf(P).filter((x) => x.k !== 'reg').forEach((x) => r.push(['נייר: ' + x.n, x.p > 0 ? `+${f(x.p)} לדף A4 · +${f(C.papA3(x))} לדף A3` : 'ללא תוספת']));
  return r;
}
function plText(cfgD, name, t, dPct) {
  const M = C.migCfg({ types: isObj(cfgD.types) && Object.keys(cfgD.types).length ? cfgD.types : null, items: cfgD.items, mig: cfgD.mig }); // כמו בשרת (הגירת mig25–27)
  const types = M.types, items = M.items;
  const d = Math.min(100, Math.max(0, Number(dPct) || 0)) / 100;
  const ks = t && types[t] ? [t] : Object.keys(types);
  let s = `שלום ${name},\nמחירון מיוחד עבורך` + (d > 0 ? `\nהנחה מיוחדת: ${Math.round(d * 100)}%` : '') + '';
  ks.forEach((x) => {
    const P = types[x], pr = P.price * (1 - d);
    s += `\n\n${icOf(x, P)} ${P.n} – ${sh(pr)}${d > 0 ? ` (במקום ${sh(P.price)})` : ''}\n` + rateRows(P, d).map(([a, b]) => `• ${a}: ${b}`).join('\n') + `\n• תוקף ${C.YEARS} שנים · עד ${P.pay || 1} תשלומים`;
    const L = items.filter((i) => i.pk === x);
    if (L.length) s += '\nמוצרים נוספים:\n' + L.map((i) => `• ${i.name}: ${C.itStr(i, d)}`).join('\n');
  });
  const g = items.filter((i) => !i.pk);
  if (g.length) s += '\n\nתוספות לכל החבילות:\n' + g.map((i) => `• ${i.name}: ${C.itStr(i, d)}`).join('\n');
  const line = ks.map((x) => `${types[x].n} – ${sh(types[x].price * (1 - d))}`).join(' · ') + (d > 0 ? ` (הנחה ${Math.round(d * 100)}%)` : '');
  return { text: s, line };
}
// מייל ברכה ברכישת חבילה (6.12.2026, בקשת בעל העסק): המחירון של סוג החבילה שנקנתה, בלי הנחה ובלי פתיחה. '' = הסוג לא נמצא
function packRates(cfgD, t) {
  const M = C.migCfg({ types: isObj(cfgD.types) && Object.keys(cfgD.types).length ? cfgD.types : null, items: cfgD.items, mig: cfgD.mig });
  const P = t && M.types[t];
  if (!P) return '';
  let s = `${icOf(t, P)} ${P.n} – ${sh(P.price)}\n` + rateRows(P, 0).map(([a, b]) => `• ${a}: ${b}`).join('\n') + `\n• תוקף ${C.YEARS} שנים`;
  const L = M.items.filter((i) => i.pk === t);
  if (L.length) s += '\nמוצרים נוספים:\n' + L.map((i) => `• ${i.name}: ${C.itStr(i, 0)}`).join('\n');
  const g = M.items.filter((i) => !i.pk);
  if (g.length) s += '\nתוספות:\n' + g.map((i) => `• ${i.name}: ${C.itStr(i, 0)}`).join('\n');
  return s;
}
const WEL_A = 'אנו מברכים אותך על רכישת חבילת הדפסות משתלמת.\nמהיום תתחילו לחסוך ובגדול!';
const WEL_B = 'בכל עת תוכלו לצפות ולעקוב אחרי העבודות שלכם באיזור האישי';
// HTML של מייל הברכה: לוגו (cid:splogo, רק אם יש), הטקסט, והשורה על האזור האישי בגדול (עם הקישור, אם יש)
function welHtml(top, rates, lnk, rest, logo) {
  const P = 'font-family:Arial,sans-serif;line-height:1.6;';
  return '<div dir="rtl" style="' + P + 'max-width:600px">' + (logo ? '<div style="text-align:center;margin:0 0 16px"><img src="cid:splogo" alt="" style="max-width:160px;max-height:110px"></div>' : '')
    + '<div style="white-space:pre-wrap;font-size:16px">' + escH(top) + '</div>'
    + (rates ? '<div style="white-space:pre-wrap;margin:16px 0;padding:12px 14px;border:1px solid #ddd;border-radius:10px;background:#fafafa">' + escH(rates) + '</div>' : '')
    + '<div style="font-size:24px;font-weight:bold;margin:20px 0 8px">' + escH(WEL_B) + '</div>'
    + (lnk ? '<div style="margin:0 0 16px"><a href="' + escH(lnk) + '" style="font-size:18px">לכניסה לאזור האישי</a></div>' : '')
    + '<div style="white-space:pre-wrap;color:#555">' + escH(rest) + '</div></div>';
}
// טוען את הנתונים ובונה { cust, subj, body, vals, fromName, replyTo } – בלי בדיקת ערוץ/נמען (mailTo / sp-wa בודקים) – או { why } כשאין מה לשלוח.
// body = התוכן + חתימה (ווצאפ ידני / wa.me); המייל = body + שורת הסרה (mailText). vals = ערכי הפרמטרים לתבנית ווצאפ (sp-wa.PARAMS)
async function compose(db, o, cfgD, today) {
  const mc = mailCfg(cfgD.mail), inc = mc.inc;
  const biz = isObj(cfgD.biz) ? cfgD.biz : {};
  const bname = G.hdr(biz.name || '').slice(0, 60) || 'ספיישל פרינט';
  let l = null, p = null, cid = o.c || '';
  if (ACT.includes(o.kind)) {
    const ls = await db.doc('spl/' + o.l).get();
    if (!ls.exists || ls.get('k') !== o.kind) return { why: 'no-rec' };
    l = ls.data(); cid = l.c;
    const ps = await db.doc('spp/' + l.p).get();
    p = ps.exists ? ps.data() : null;
  } else if (o.kind === 'low' || o.kind === 'exp') {
    const ps = await db.doc('spp/' + o.p).get();
    if (!ps.exists) return { why: 'no-pack' };
    p = ps.data(); cid = p.c;
  }
  if (!cid) return { why: 'no-cust' };
  const cs = await db.doc('spc/' + cid).get();
  if (!cs.exists || cs.get('off') === true) return { why: 'no-cust' };
  const cust = cs.data();
  const name = String(cust.n || '').replace(/[\r\n]+/g, ' ').slice(0, 80);
  const tn = p ? p.tn || '' : '';
  const vals = { n: name, biz: bname, tn, bal: p ? m(p.bal) : '', exp: p ? p.exp || '' : '' };
  const balL = p && inc.bal ? `\n\nיתרתך: ${m(p.bal)}` : '';
  const expL = p && inc.exp ? `\nהחבילה בתוקף עד: ${p.exp}` : '';
  let t, wel = null;
  if (o.kind === 'use') {
    let hist = '';
    if (inc.hist) { const L = (await packHist(db, l.p)).slice(0, 5); if (L.length) hist = '\n\nהיסטוריה אחרונה:\n' + L.map((x) => `• ${day(x)} – ${opM(x)} – ${m(x.cost)}`).join('\n'); }
    t = `שלום ${name},\nהשתמשת כעת בחבילת ההדפסה (${tn}) בסך ${m(l.cost)} – ${opM(l)}.` + balL + expL + hist;
    Object.assign(vals, { what: opM(l), amt: m(l.cost) });
  } else if (o.kind === 'load') {
    const rates = packRates(cfgD, p && p.t);
    const top = `שלום ${name},\n${WEL_A}`;
    t = top + (rates ? '\n\nהמחירון של החבילה שלך:\n' + rates : '') + balL + expL + '\n\n' + WEL_B;
    vals.amt = m(l.amt);
    wel = { top, rates, rest: (balL + expL).replace(/^\n+/, '') };
  } else if (o.kind === 'void') {
    const os = l.of ? await db.doc('spl/' + l.of).get() : null;
    const w = os && os.exists ? opM(os.data()) : '';
    t = `שלום ${name},\nבוטל רישום הדפסה${w ? ' (' + w + ')' : ''} בסך ${m(l.cost)}, והסכום הוחזר לחבילת ההדפסה שלך (${tn}).` + balL + expL;
    Object.assign(vals, { what: w || 'רישום הדפסה', amt: m(l.cost) });
  } else if (o.kind === 'adj') {
    const ch = `${l.amt > 0 ? '+' : '−'}${m(Math.abs(l.amt || 0))}`;
    t = l.to ? `שלום ${name},\nחבילת ההדפסה (${tn}) הועברה לחשבון שלך.` + balL + expL
      : `שלום ${name},\nעודכנה היתרה בחבילת ההדפסה שלך (${tn}): ${ch}.` + balL + expL;
    Object.assign(vals, { what: l.to ? 'החבילה הועברה לחשבון שלך' : 'עדכון יתרה ' + ch, amt: l.to ? '' : ch });
  } else if (o.kind === 'low') {
    const pct = p.price ? Math.round((p.bal / p.price) * 100) : 0;
    t = `שלום ${name},\nיתרת חבילת ההדפסה שלך (${tn}) ירדה ל־${m(p.bal)} בלבד – כ־${pct}% מהחבילה.\nהתוקף עד: ${p.exp}\n\nהאם תרצה לחדש את החבילה?\nנשמח לעמוד לרשותך.`;
    vals.pct = pct + '%';
  } else if (o.kind === 'exp') {
    const dl = Number.isInteger(o.days) ? o.days : C.daysLeft(p.exp, today);
    t = `שלום ${name},\nתוקף חבילת ההדפסה שלך (${tn}) מסתיים בעוד ${dl} ימים (${p.exp}).` + (inc.bal ? `\nיתרה: ${m(p.bal)}` : '') + '\n\nכדאי לנצל את היתרה לפני שהתוקף יסתיים.';
    vals.days = String(dl);
  } else if (o.kind === 'rep') {
    const ps = (await db.collection('spp').where('c', '==', cid).limit(100).get()).docs.map((x) => x.data());
    const lv = ps.filter((x) => C.live(x, today));
    const lg = (await db.collection('spl').where('c', '==', cid).limit(300).get()).docs.map((x) => x.data()).filter((x) => x.k === 'use' && x.void !== true).sort((a, b) => (b.at || 0) - (a.at || 0));
    const tot = m(lv.reduce((a, x) => a + (x.bal || 0), 0)), used = m(lg.reduce((a, x) => a + (x.cost || 0), 0));
    t = `שלום ${name},\nעדכון פעילות בחבילות ההדפסה שלך:\n\nיתרה כוללת: ${tot}\nסה״כ נוצל: ${used}`;
    lv.forEach((x) => { t += `\n• ${x.tn || ''}: יתרה ${m(x.bal)}, בתוקף עד ${x.exp}`; });
    if (inc.hist && lg.length) t += '\n\nהדפסות אחרונות:\n' + lg.slice(0, 8).map((x) => `• ${day(x)} – ${opM(x)} – ${m(x.cost)}`).join('\n');
    Object.assign(vals, { tot, used });
  } else if (o.kind === 'link') {
    t = `שלום ${name},\nזה הקישור לאזור האישי שלך – שם אפשר לראות את היתרה ואת היסטוריית ההדפסות:`;
  } else if (o.kind === 'pl') {
    const pl = plText(cfgD, name, o.t, o.d);
    t = pl.text; vals.pl = pl.line;
  } else return { why: 'bad-kind' };
  // קישור לאזור האישי: בסוג link – תמיד (בלי קישור פעיל אין מה לשלוח); בשאר – לפי inc.link
  const lnk = o.kind === 'link' || o.kind !== 'pl' ? await linkFor(db, o.bizId, cid) : '';
  if (o.kind === 'link') { if (!lnk) return { why: 'no-link' }; t += '\n' + lnk; } else if (wel) { if (lnk) t += '\n' + lnk; } else if (lnk && inc.link && o.kind !== 'pl') t += '\n\nהאזור האישי שלך (יתרה והיסטוריה): ' + lnk;
  vals.link = lnk;
  const sig = [bname, G.hdr(biz.phone || '')].filter(Boolean).join(' · ');
  const body = (t + '\n\n' + sig).slice(0, TEXT_MAX - UNSUB.length - 2);
  const subj = o.kind === 'pl' ? 'מחירון מיוחד – ' + bname : SUBJ[o.kind] + ' – ' + bname;
  const out = { cust: Object.assign({ id: cid }, cust), subj, body, vals, fromName: mc.name || bname, replyTo: G.addrOf(biz.email) };
  if (wel) out.wel = Object.assign(wel, { lnk, sig });
  return out;
}
// מייל ללקוח: רק מכתובת הכרטיס, ורק אם noMail כבוי
function mailTo(cust) {
  if (cust.noMail === true) return { why: 'no-mail' };
  const to = G.addrOf(cust.em);
  return to ? { to } : { why: 'no-addr' };
}
const mailText = (body) => body + '\n\n' + UNSUB;
// לוגו העסק למייל הברכה (מיתוג b/{bizId}.brand.logoPath, Storage). אין / נכשל → null (המייל יוצא בלי לוגו)
const LOGO_MIME = ['image/png', 'image/jpeg', 'image/webp'];
async function logoOf(db, bizId) {
  try {
    if (OVR.logo) return await OVR.logo(bizId);
    const b = await getFirestore().doc('b/' + bizId).get();
    const lp = b.exists && b.get('brand') && b.get('brand').logoPath;
    if (lp !== `b/${bizId}/brand/logo`) return null;
    const f = require('firebase-admin/storage').getStorage().bucket().file(lp);
    const [md] = await f.getMetadata();
    if (!LOGO_MIME.includes(md.contentType) || !(Number(md.size) <= 1048576)) return null;
    const [buf] = await f.download();
    return { buf, mime: md.contentType };
  } catch (e) { logger.warn('sp-mail: logo failed', { name: e && e.name, code: e && e.code }); return null; }
}

// ---------- שליחה ----------
// החיבור פג: פעם אחת בלבד (רק אם היה 'ok') – סימון, יומן והתראה למנהלים
async function markExpired(db, now) {
  const ref = db.doc('spcfg/main');
  const was = await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const gm = gmOf(s.exists ? s.get('gm') : null);
    if (!gm || gm.st !== 'ok') return null;
    tx.set(ref, { gm: { st: 'expired', exp: now } }, { merge: true });
    tx.set(db.collection('spm').doc(), { kind: 'gmExp', to: gm.addr, via: 'gmail', at: now, ok: false, why: 'expired', by: '' });
    return gm;
  });
  if (was) await notify(db, { id: 'gmexp', title: 'החיבור ל-Gmail פג', body: 'המיילים ללקוחות של ספיישל פרינט לא נשלחים עד שתחברו מחדש את ' + was.addr + ' בהגדרות המייל.' });
  return !!was;
}
async function viaGmail(db, bizId, gm, msg, now) {
  const s = await db.doc(TOK).get();
  if (!s.exists) return { ok: false, why: 'gmail-none' };
  try {
    const tok = G.open(keyOf(), bizId, TOK, s.get('box'));
    if (!tok || typeof tok.rt !== 'string') return { ok: false, why: 'gmail-none' };
    const u = G.urls(), cfg = G.oauthCfg();
    const at = await G.refresh(u, cfg, tok.rt);
    // עם צרופה – טקסט בלבד (G.mime לא משלב צרופה ו-HTML)
    await G.client(u, at).send(G.mime(Object.assign({ to: msg.to, subj: msg.subj, text: msg.text, from: gm.addr, fromName: msg.fromName }, msg.att ? { att: [msg.att] } : { html: msg.html || htmlOf(msg.text) }, !msg.att && msg.logo ? { inline: msg.logo } : {})));
    return { ok: true };
  } catch (e) {
    const r = (e && e.details && typeof e.details.reason === 'string' && e.details.reason) || 'err';
    if (r === 'google-expired') { await markExpired(db, now).catch(() => {}); return { ok: false, why: 'gmail-expired' }; }
    logger.warn('sp-mail: gmail send failed', { reason: r, g: (e && e.details && e.details.g) || '' });
    return { ok: false, why: 'gmail-' + r.replace(/^google-/, '') };
  }
}
async function viaSmtp(msg, replyTo) {
  if (require('./demo-core').demoScope()) return { ok: false, why: 'demo-no-send' }; // 20.12.2026
  const IM = require('../invite-mail')._core;
  const D = deps();
  const sec = D.secrets();
  if (!sec) return { ok: false, why: 'no-secrets' };
  const sm = D.smtp() || {};
  const smtp = IM.smtpOk(sm.host, sm.port, sm.from, sec.user);
  if (!smtp) return { ok: false, why: 'no-smtp' };
  const mail = { from: { name: IM.headerSafe(msg.fromName), address: smtp.from }, to: msg.to, subject: IM.headerSafe(msg.subj), text: msg.text, html: msg.html || htmlOf(msg.text) };
  if (msg.logo && !msg.att) mail.attachments = [{ filename: 'logo', content: msg.logo.buf, contentType: msg.logo.mime, cid: 'splogo' }];
  if (replyTo) mail.replyTo = replyTo;
  if (msg.att) mail.attachments = [{ filename: msg.att.fn, content: msg.att.buf, contentType: 'application/pdf' }];
  try {
    const tr = D.transport({ host: smtp.host, port: smtp.port, secure: smtp.secure, requireTLS: !smtp.secure, auth: { user: sec.user, pass: sec.pass }, connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 30000, logger: false, debug: false });
    await tr.sendMail(mail);
    if (typeof tr.close === 'function') tr.close();
    return { ok: true };
  } catch (e) {
    logger.warn('sp-mail: smtp failed', { code: e && typeof e.code === 'string' ? e.code.slice(0, 40) : '' });
    return { ok: false, why: 'smtp-send' };
  }
}
// שליחת הודעה מוכנה: רק Gmail של העסק (בלי נפילה לכתובת המערכת – 6.12.2026). מחזיר { ok, via, why }
async function sendMsg(db, bizId, cfgD, msg, now) {
  if (require('./demo-core').isDemoBiz(bizId)) return { ok: false, via: '', why: 'demo-no-send' }; // 20.12.2026
  const gm = gmOf(cfgD.gm);
  if (!gm || gm.st !== 'ok') return { ok: false, via: '', why: gm && gm.st === 'expired' ? 'gmail-expired' : 'gmail-none' };
  const g = await viaGmail(db, bizId, gm, msg, now);
  return g.ok ? { ok: true, via: 'gmail', why: '' } : { ok: false, via: 'gmail', why: g.why };
}
// הערוצים לשליחה: o.ch === 'mail' → מייל בלבד (שליחה ידנית). אחרת לפי ערוץ הלקוח (sp-wa.chOf).
// 'none' שנשמר במפורש → אין שליחה. לקוח בלי שדה – כמו קודם: מייל (ואם אין כתובת – none/no-addr)
function routeOf(o, cust) {
  if (o.ch === 'mail') return ['mail'];
  const ch = WA.chOf(cust);
  if (ch === 'wa') return o.kind === 'load' && cust.noMail !== true && G.addrOf(cust.em) ? ['wa', 'mail'] : ['wa']; // 6.12: מייל הברכה ברכישה – גם ללקוח ווצאפ עם כתובת
  if (ch === 'both') return ['wa', 'mail'];
  if (ch === 'none' && WA.chSet(cust)) return [];
  return ['mail'];
}
// מייל אחד (אחרי שה-spm נשמר): { ok, via, why, to?, none? }
async function mailOne(db, o, cfgD, msg, now) {
  const mt = mailTo(msg.cust);
  if (mt.why) return { ok: false, via: '', why: mt.why, none: true };
  if (!(await takeRate(o.bizId, now))) return { ok: false, via: '', why: 'rate', to: mt.to };
  const att = o.kind === 'rep' && Buffer.isBuffer(o.pdf) ? { fn: G.attFn('דוח-' + String(msg.cust.n || '').replace(/[\r\n]+/g, ' ').slice(0, 80), 'application/pdf'), mime: 'application/pdf', buf: o.pdf } : null;
  let welX = {};
  if (msg.wel && !att) { const lg = await logoOf(db, o.bizId); welX = { html: welHtml(msg.wel.top, msg.wel.rates, msg.wel.lnk, [msg.wel.rest, msg.wel.sig, UNSUB].filter(Boolean).join('\n\n'), !!lg) }; if (lg) welX.logo = lg; }
  const r = await sendMsg(db, o.bizId, cfgD, Object.assign({ to: mt.to, subj: msg.subj, text: mailText(msg.body), fromName: msg.fromName, replyTo: msg.replyTo }, att ? { att } : {}, welX), now);
  return { ok: r.ok, via: r.via, why: r.why, to: mt.to };
}
const waOne = (db, o, cfgD, msg, now) => {
  const D = deps();
  return WA.viaWa(db, { kind: o.kind, ph: msg.cust.ph, vals: msg.vals, cfgD, auto: o.auto !== false, by: o.by || '', now, token: D.waToken(), send: D.waSend });
};
// o = { bizId, kind, l? | p? | c?, mid, by, now, days?, ch?:'mail', auto?:bool (ברירת מחדל true – "עצור הכל" של ווצאפ חל), t?, d? (מחירון), pdf?:Buffer (rep בלבד) }
// מייל בלבד → { st:'sent', via } / { st:'fail', via, why } / { st:'none', why } / { st:'dup' } – בדיוק כמו קודם.
// עם ווצאפ → { st, via ('wa' | 'gmail' | 'smtp' | 'wa+gmail' …), why?, wa:{ ok, why? }, mail?:{ ok, via?, why? }, fb?:true (גיבוי למייל) }
async function deliver(db, o) {
  const now = o.now || Date.now();
  const cs = await db.doc('spcfg/main').get();
  const cfgD = cs.exists ? cs.data() || {} : {};
  const msg = await compose(db, o, cfgD, C.ilDay(now));
  if (msg.why) return { st: 'none', why: msg.why };
  const route = routeOf(o, msg.cust);
  if (!route.length) return { st: 'none', why: 'ch-none' };
  const mailOnly = route.length === 1 && route[0] === 'mail';
  const mt = mailTo(msg.cust);
  if (mailOnly && mt.why) return { st: 'none', why: mt.why };
  const ref = db.doc('spm/' + o.mid);
  try { await ref.create({ c: msg.cust.id, kind: o.kind, to: mailOnly ? mt.to : '', via: '', at: now, ok: false, why: 'pend', by: o.by || '' }); } catch (e) {
    if (e && (e.code === 6 || /already exists/i.test(String(e.message)))) return { st: 'dup' };
    throw e;
  }
  if (mailOnly) {
    const r = await mailOne(db, o, cfgD, msg, now);
    if (r.why === 'rate' && !r.via) { await ref.update({ why: 'rate' }); return { st: 'fail', why: 'rate' }; }
    await ref.update({ via: r.via, ok: r.ok, why: r.why });
    return r.ok ? { st: 'sent', via: r.via } : { st: 'fail', via: r.via, why: r.why };
  }
  const w = await waOne(db, o, cfgD, msg, now);
  const wa = w.ok ? { ok: true } : { ok: false, why: w.why };
  if (route.length === 2) {
    // שניהם: ווצאפ ב-spm/{mid}_w, מייל ב-spm/{mid}. המייל יוצא בכל מקרה – אין גיבוי נוסף (אין כפילות)
    await db.doc('spm/' + o.mid + '_w').set({ c: msg.cust.id, kind: o.kind, to: w.to, via: 'wa', at: now, ok: w.ok, why: w.ok ? '' : w.why, by: o.by || '' });
    const r = await mailOne(db, o, cfgD, msg, now);
    await ref.update({ to: r.to || '', via: r.via, ok: r.ok, why: r.why });
    const mail = r.ok ? { ok: true, via: r.via } : { ok: false, via: r.via, why: r.why };
    const via = [w.ok ? 'wa' : '', r.ok ? r.via : ''].filter(Boolean).join('+');
    return Object.assign({ st: w.ok || r.ok ? 'sent' : 'fail', via, wa, mail }, w.ok || r.ok ? {} : { why: r.why === 'rate' ? 'rate' : 'wa:' + w.why + ',' + r.why });
  }
  if (w.ok) { await ref.update({ to: w.to, via: 'wa', ok: true, why: '' }); return { st: 'sent', via: 'wa', wa }; }
  // ווצאפ בלבד ונכשל → גיבוי למייל (אם יש כתובת ו-noMail כבוי)
  const r = await mailOne(db, o, cfgD, msg, now);
  if (r.none) {
    await ref.update({ to: w.to, via: 'wa', ok: false, why: 'wa:' + w.why + ',' + r.why });
    // הגדרה חסרה או מצב זמני (ווצאפ לא מחובר, אין תבנית, עצור הכל, מכסה) – לא כשל: התזכורת תנוסה שוב כשיחובר (החלטת המשתמש)
    if (WA_WAIT.includes(w.why)) return { st: 'none', via: 'wa', why: w.why, wa, mail: { ok: false, why: r.why } };
    return { st: 'fail', via: 'wa', why: w.why, wa, mail: { ok: false, why: r.why } };
  }
  await ref.update({ to: r.to, via: r.via, ok: r.ok, why: ['wa:' + w.why, r.ok ? '' : r.why].filter(Boolean).join(','), fb: true });
  const mail = r.ok ? { ok: true, via: r.via } : { ok: false, via: r.via, why: r.why };
  return Object.assign({ st: r.ok ? 'sent' : 'fail', via: r.via, wa, mail, fb: true }, r.ok ? {} : { why: r.why === 'rate' ? 'rate' : r.why });
}

// טקסט מוכן לשליחה ידנית בווצאפ (wa.me) – בלי שליחה ובלי רישום. הנמען מכרטיס הלקוח בלבד
async function textOf(db, o) {
  const cs = await db.doc('spcfg/main').get();
  const cfgD = cs.exists ? cs.data() || {} : {};
  const msg = await compose(db, o, cfgD, C.ilDay(o.now || Date.now()));
  if (msg.why) return { st: 'none', why: msg.why };
  return { st: 'text', kind: o.kind, subj: msg.subj, text: msg.body, wa: W.waNum(msg.cust.ph) || '', ch: WA.chOf(msg.cust) };
}

// ---------- נקודת ההרחבה של sp.js ----------
function wantOf(v) {
  if (v === undefined) return {};
  if (!isObj(v) || Object.keys(v).some((k) => k !== 'skip') || (v.skip !== undefined && typeof v.skip !== 'boolean')) return null;
  return v;
}
async function after(info) {
  const want = wantOf(info.mail);
  if (!want) return { st: 'bad' };
  if (!ACT.includes(info.kind)) return undefined;
  const T = require('./tenant');
  const db = T.tdb();
  const cs = await db.doc('spcfg/main').get();
  const cfgD = cs.exists ? cs.data() || {} : {};
  const mode = mailCfg(cfgD.mail).modes[info.kind];
  if (mode === 'off') return { st: 'off' };
  const now = info.now || Date.now();
  if (mode === 'ask') {
    const msg = await compose(db, { kind: info.kind, l: info.l, bizId: info.bizId }, cfgD, C.ilDay(now));
    if (msg.why) return { st: 'none', why: msg.why };
    const route = routeOf({}, msg.cust);
    if (!route.length) return { st: 'none', why: 'ch-none' };
    const mt = mailTo(msg.cust);
    if (route.length === 1 && route[0] === 'mail' && mt.why) return { st: 'none', why: mt.why };
    return { st: 'ask', kind: info.kind, l: info.l, subj: msg.subj, text: mailText(msg.body), ch: WA.chOf(msg.cust) };
  }
  if (want.skip === true) return { st: 'skip' };
  return deliver(db, { bizId: info.bizId, kind: info.kind, l: info.l, mid: 'a_' + info.l, by: info.uid, now, auto: true });
}

module.exports = {
  after, cfgMail, mailCfg, gmOf, deliver, compose, textOf, mailTo, mailText, routeOf, plText, linkFor, sendMsg, viaGmail, viaSmtp, markExpired, takeRate, notify, setDeps,
  SECRETS, TOK, KINDS, SEND_KINDS, ACT, DEF, LIMITS, keyOf, htmlOf,
};
