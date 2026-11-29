'use strict';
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
// כללים:
//   - הנמען רק מכתובת המייל במסמך הלקוח (spc/{id}.em), ורק אם noMail כבוי והלקוח לא נמחק. אין כתובת מהאפליקציה.
//   - Gmail של העסק קודם (spcfg/main.gm.st === 'ok', אסימון מוצפן ב-private/sp_gsend). From = הכתובת שחוברה.
//     החיבור פג (invalid_grant) → gm.st='expired' (פעם אחת) + התראה לכל המנהלים + נפילה ל-SMTP הכללי.
//     שגיאה אחרת של Gmail → נפילה ל-SMTP. בלי Gmail → SMTP.
//   - SMTP: nodemailer, אותם סודות כמו מייל ההזמנה (MAIL_USER / MAIL_APP_PASSWORD, MAIL_HOST/PORT/FROM), בלי קובץ מצורף.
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

const MAIL_USER = defineSecret('MAIL_USER');
const MAIL_APP_PASSWORD = defineSecret('MAIL_APP_PASSWORD');
const MAIL_HOST = defineString('MAIL_HOST', { default: 'smtp.gmail.com', description: 'שרת SMTP למייל ההזמנה (למשל smtp.resend.com)' });
const MAIL_PORT = defineString('MAIL_PORT', { default: '465', description: 'פורט SMTP: 465/2465 (SSL) או 587/2587 (STARTTLS)' });
const MAIL_FROM = defineString('MAIL_FROM', { default: '', description: 'כתובת השולח. ריק = MAIL_USER' });
// הסודות שכל פונקציה ששולחת מייל ללקוח צריכה (Gmail + SMTP)
const SECRETS = [G.SEC_GOOGLE_KEY, G.GOOGLE_CLIENT_SECRET, MAIL_USER, MAIL_APP_PASSWORD];

const TOK = 'private/sp_gsend';
const ACT = ['use', 'load', 'void', 'adj'];
const KINDS = ['use', 'load', 'void', 'adj', 'low', 'exp'];
const MODES = ['auto', 'ask', 'off'];
const DEF = Object.freeze({ modes: { use: 'ask', load: 'ask', void: 'ask', adj: 'ask', low: 'off', exp: 'off' }, inc: { bal: true, hist: true, exp: true, link: true }, name: '' });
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
const SUBJ = { use: 'עדכון הדפסה ויתרה', load: 'חבילת הדפסה חדשה', void: 'ביטול רישום הדפסה', adj: 'עדכון בחבילת ההדפסה', low: 'היתרה בחבילת ההדפסה עומדת להיגמר', exp: 'תוקף חבילת ההדפסה מסתיים בקרוב', rep: 'עדכון פעילות בחבילות ההדפסה', test: 'בדיקת חיבור' };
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
// טוען את הנתונים ובונה { cust, subj, text } – או { why } כשאין מה לשלוח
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
  if (cust.noMail === true) return { why: 'no-mail' };
  const to = G.addrOf(cust.em);
  if (!to) return { why: 'no-addr' };
  const name = String(cust.n || '').replace(/[\r\n]+/g, ' ').slice(0, 80);
  const tn = p ? p.tn || '' : '';
  const balL = p && inc.bal ? `\n\nיתרתך: ${m(p.bal)}` : '';
  const expL = p && inc.exp ? `\nהחבילה בתוקף עד: ${p.exp}` : '';
  let t;
  if (o.kind === 'use') {
    let hist = '';
    if (inc.hist) { const L = (await packHist(db, l.p)).slice(0, 5); if (L.length) hist = '\n\nהיסטוריה אחרונה:\n' + L.map((x) => `• ${day(x)} – ${opM(x)} – ${m(x.cost)}`).join('\n'); }
    t = `שלום ${name},\nהשתמשת כעת בחבילת ההדפסה (${tn}) בסך ${m(l.cost)} – ${opM(l)}.` + balL + expL + hist;
  } else if (o.kind === 'load') {
    t = `שלום ${name},\nתודה שרכשת חבילת הדפסה (${tn}) בסך ${m(l.amt)}.` + balL + expL;
  } else if (o.kind === 'void') {
    const os = l.of ? await db.doc('spl/' + l.of).get() : null;
    const what = os && os.exists ? ' (' + opM(os.data()) + ')' : '';
    t = `שלום ${name},\nבוטל רישום הדפסה${what} בסך ${m(l.cost)}, והסכום הוחזר לחבילת ההדפסה שלך (${tn}).` + balL + expL;
  } else if (o.kind === 'adj') {
    t = l.to ? `שלום ${name},\nחבילת ההדפסה (${tn}) הועברה לחשבון שלך.` + balL + expL
      : `שלום ${name},\nעודכנה היתרה בחבילת ההדפסה שלך (${tn}): ${l.amt > 0 ? '+' : '−'}${m(Math.abs(l.amt))}.` + balL + expL;
  } else if (o.kind === 'low') {
    t = `שלום ${name},\nיתרת חבילת ההדפסה שלך (${tn}) ירדה ל־${m(p.bal)} בלבד – כ־${p.price ? Math.round((p.bal / p.price) * 100) : 0}% מהחבילה.\nהתוקף עד: ${p.exp}\n\nהאם תרצה לחדש את החבילה?\nנשמח לעמוד לרשותך.`;
  } else if (o.kind === 'exp') {
    const dl = Number.isInteger(o.days) ? o.days : C.daysLeft(p.exp, today);
    t = `שלום ${name},\nתוקף חבילת ההדפסה שלך (${tn}) מסתיים בעוד ${dl} ימים (${p.exp}).` + (inc.bal ? `\nיתרה: ${m(p.bal)}` : '') + '\n\nכדאי לנצל את היתרה לפני שהתוקף יסתיים.';
  } else if (o.kind === 'rep') {
    const ps = (await db.collection('spp').where('c', '==', cid).limit(100).get()).docs.map((x) => x.data());
    const lv = ps.filter((x) => C.live(x, today));
    const lg = (await db.collection('spl').where('c', '==', cid).limit(300).get()).docs.map((x) => x.data()).filter((x) => x.k === 'use' && x.void !== true).sort((a, b) => (b.at || 0) - (a.at || 0));
    t = `שלום ${name},\nעדכון פעילות בחבילות ההדפסה שלך:\n\nיתרה כוללת: ${m(lv.reduce((a, x) => a + (x.bal || 0), 0))}\nסה״כ נוצל: ${m(lg.reduce((a, x) => a + (x.cost || 0), 0))}`;
    lv.forEach((x) => { t += `\n• ${x.tn || ''}: יתרה ${m(x.bal)}, בתוקף עד ${x.exp}`; });
    if (inc.hist && lg.length) t += '\n\nהדפסות אחרונות:\n' + lg.slice(0, 8).map((x) => `• ${day(x)} – ${opM(x)} – ${m(x.cost)}`).join('\n');
  } else return { why: 'bad-kind' };
  const lnk = inc.link ? await linkFor(db, o.bizId, cid) : '';
  if (lnk) t += '\n\nהאזור האישי שלך (יתרה והיסטוריה): ' + lnk;
  const sig = [bname, G.hdr(biz.phone || '')].filter(Boolean).join(' · ');
  const text = (t + '\n\n' + sig + '\n\n' + UNSUB).slice(0, TEXT_MAX);
  return { cust: Object.assign({ id: cid }, cust), to, subj: SUBJ[o.kind] + ' – ' + bname, text, fromName: mc.name || bname, replyTo: G.addrOf(biz.email) };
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
  if (was) await notify(db, { id: 'gmexp', title: 'החיבור ל-Gmail פג', body: 'המיילים ללקוחות של ספיישל פרינט נשלחים עכשיו מכתובת המערכת. אפשר לחבר מחדש את ' + was.addr + ' בהגדרות המייל.' });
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
    await G.client(u, at).send(G.mime({ to: msg.to, subj: msg.subj, text: msg.text, html: htmlOf(msg.text), from: gm.addr, fromName: msg.fromName }));
    return { ok: true };
  } catch (e) {
    const r = (e && e.details && typeof e.details.reason === 'string' && e.details.reason) || 'err';
    if (r === 'google-expired') { await markExpired(db, now).catch(() => {}); return { ok: false, why: 'gmail-expired' }; }
    logger.warn('sp-mail: gmail send failed', { reason: r, g: (e && e.details && e.details.g) || '' });
    return { ok: false, why: 'gmail-' + r.replace(/^google-/, '') };
  }
}
async function viaSmtp(msg, replyTo) {
  const IM = require('../invite-mail')._core;
  const D = deps();
  const sec = D.secrets();
  if (!sec) return { ok: false, why: 'no-secrets' };
  const sm = D.smtp() || {};
  const smtp = IM.smtpOk(sm.host, sm.port, sm.from, sec.user);
  if (!smtp) return { ok: false, why: 'no-smtp' };
  const mail = { from: { name: IM.headerSafe(msg.fromName), address: smtp.from }, to: msg.to, subject: IM.headerSafe(msg.subj), text: msg.text, html: htmlOf(msg.text) };
  if (replyTo) mail.replyTo = replyTo;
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
// שליחת הודעה מוכנה: Gmail ואז SMTP. מחזיר { ok, via, why }
async function sendMsg(db, bizId, cfgD, msg, now) {
  const gm = gmOf(cfgD.gm);
  let gw = '';
  if (gm && gm.st === 'ok') {
    const g = await viaGmail(db, bizId, gm, msg, now);
    if (g.ok) return { ok: true, via: 'gmail', why: '' };
    gw = g.why;
  }
  const s = await viaSmtp(msg, (gm && gm.addr) || msg.replyTo || '');
  return { ok: s.ok, via: 'smtp', why: [gw, s.ok ? '' : s.why].filter(Boolean).join(',') };
}
async function deliver(db, o) {
  const now = o.now || Date.now();
  const cs = await db.doc('spcfg/main').get();
  const cfgD = cs.exists ? cs.data() || {} : {};
  const msg = await compose(db, o, cfgD, C.ilDay(now));
  if (msg.why) return { st: 'none', why: msg.why };
  const ref = db.doc('spm/' + o.mid);
  try { await ref.create({ c: msg.cust.id, kind: o.kind, to: msg.to, via: '', at: now, ok: false, why: 'pend', by: o.by || '' }); } catch (e) {
    if (e && (e.code === 6 || /already exists/i.test(String(e.message)))) return { st: 'dup' };
    throw e;
  }
  if (!(await takeRate(o.bizId, now))) { await ref.update({ why: 'rate' }); return { st: 'fail', why: 'rate' }; }
  const r = await sendMsg(db, o.bizId, cfgD, msg, now);
  await ref.update({ via: r.via, ok: r.ok, why: r.why });
  return r.ok ? { st: 'sent', via: r.via } : { st: 'fail', via: r.via, why: r.why };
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
    return { st: 'ask', kind: info.kind, l: info.l, subj: msg.subj, text: msg.text };
  }
  if (want.skip === true) return { st: 'skip' };
  return deliver(db, { bizId: info.bizId, kind: info.kind, l: info.l, mid: 'a_' + info.l, by: info.uid, now });
}

module.exports = {
  after, cfgMail, mailCfg, gmOf, deliver, compose, linkFor, sendMsg, viaGmail, viaSmtp, markExpired, takeRate, notify, setDeps,
  SECRETS, TOK, KINDS, ACT, DEF, LIMITS, keyOf, htmlOf,
};
