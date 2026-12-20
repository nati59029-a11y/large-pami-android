'use strict';
// מייל הזמנה עצמי (2026-11-08). עריכת תבניות המייל חסומה בפרויקט, ולכן המערכת שולחת את מייל ההזמנה בעצמה:
//   sendInviteMail({ bizId, email })  →  { ok: true, status: 'sent' }  או  { ok: true, status: 'fallback', why }
//   - מי מורשה: רק מנהל־על (כמו createBusiness / inviteBusinessAdmin / addStaff – רק הוא מזמין היום).
//   - למי: רק לכתובת ששייכת לעסק (ownerEmail ב-private/info, או מסמך admins/staff של העסק עם המייל הזה).
//     כך אי אפשר להשתמש בפונקציה לשליחת מייל לכתובת זרה.
//   - הקישור נוצר בשרת (generatePasswordResetLink) ומומר לקישור לדף שלנו:
//       https://<INVITE_SITE>.web.app/welcome.html?mode=resetPassword&oobCode=…&apiKey=…&continueUrl=…&biz=<bizId>
//   - השליחה: nodemailer דרך MAIL_HOST:MAIL_PORT (ברירת מחדל smtp.gmail.com:465 SSL; 587 = STARTTLS) עם הסודות MAIL_USER / MAIL_APP_PASSWORD.
//     MAIL_FROM (אופציונלי) = כתובת השולח; ריק = MAIL_USER. כך אפשר לעבור לשירות אחר (למשל Resend: smtp.resend.com, משתמש resend).
//     הסודות לא נכתבים ללוג ולא חוזרים בתשובה. גם הקישור לא נכתב ללוג.
//   - אם הסודות חסרים / לא תקינים, אין אתר מוגדר, או השליחה נכשלה – status 'fallback' (האפליקציה שולחת את המייל
//     המובנה של Firebase, כמו קודם). הזמנה לעולם לא נשברת בגלל המייל.
//   - הגבלת קצב (Firestore, mailRate/*): 10 מיילים לשעה לכל עסק, 40 ביום לכל שולח. חריגה – status 'fallback', why 'rate'.

const { HttpsError } = require('firebase-functions/v2/https');
const { onCall } = require('./lib/region'); // שני אזורים (europe-west1 + us-central1) – lib/region.js
const { defineSecret, defineString } = require('firebase-functions/params');
const logger = require('firebase-functions/logger');
const { getFirestore } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const T = require('./lib/tenant');
const R = require('./lib/roles');

const MAIL_USER = defineSecret('MAIL_USER');
const MAIL_APP_PASSWORD = defineSecret('MAIL_APP_PASSWORD');
const MAIL_HOST = defineString('MAIL_HOST', { default: 'smtp.gmail.com', description: 'שרת SMTP למייל ההזמנה (למשל smtp.resend.com)' });
const MAIL_PORT = defineString('MAIL_PORT', { default: '465', description: 'פורט SMTP: 465/2465 (SSL) או 587/2587 (STARTTLS)' });
const MAIL_FROM = defineString('MAIL_FROM', { default: '', description: 'כתובת השולח. ריק = MAIL_USER' });
const INVITE_SITE = defineString('INVITE_SITE', { default: '', description: 'שם אתר גרסת המחשב (בלי .web.app) – שם נמצא welcome.html' });

const DEFAULT_NAME = 'ניהול העסק';
const EMAIL_RE = /^[^\s@<>"',;:\\()[\]]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;
const SITE_RE = /^[a-z0-9-]{1,63}$/;
// הורדת ה-APK של העסק – כמו welcome.html (apk()): biz-<bizId> = APK עם הסמל של העסק; לארג' פעמי = latest; אחר = האפליקציה הכללית
const REPO = 'nati59029-a11y/large-pami-android';
const APK_RE = /^https:\/\/github\.com\/nati59029-a11y\/large-pami-android\/releases\/download\/(latest|business-latest|biz-[a-z0-9-]{3,30})\/(large-pami|business|biz-[a-z0-9-]{3,30})\.apk$/;
function apkUrl(bizId, tag) {
  const t = /^biz-[a-z0-9-]{3,30}$/.test(String(tag || '')) && tag === 'biz-' + bizId ? tag : bizId === T.BIZ0 ? 'latest' : 'business';
  return `https://github.com/${REPO}/releases/download/${t === 'business' ? 'business-latest' : t}/${t === 'latest' ? 'large-pami' : t}.apk`;
}
// שם העובד/המנהל מהמסמך שלו בעסק (staff.name / admins.name). אין – ''
async function memberName(biz, email, who) {
  if (who !== 'staff' && who !== 'admins') return '';
  try {
    const snap = await getFirestore().collection(T.bizRef(biz, who)).where('email', '==', String(email || '').trim().toLowerCase()).limit(1).get();
    const n = snap.empty ? '' : snap.docs[0].get('name');
    return typeof n === 'string' ? n.trim().slice(0, 60) : '';
  } catch (e) { return ''; }
}
const LIMITS = [
  { key: (bizId) => 'b-' + bizId, win: 3600000, max: 10 },
  { key: (bizId, uid) => 'u-' + uid, win: 86400000, max: 40 },
];

// ---------- ניקוי ו-escape ----------
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"'`=]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;', '=': '&#61;' }[c]));
// שם לכותרת From / Subject: בלי תווי שליטה (CR/LF = header injection), בלי תווי כיווניות מסוכנים, בלי <>"\ , עד 60 תווים
function headerSafe(s) {
  // eslint-disable-next-line no-control-regex
  const v = String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/[<>"\\]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  return v || DEFAULT_NAME;
}
// משתמש: כתובת מייל (Gmail) או שם משתמש (למשל "resend"). סיסמה: סיסמת אפליקציה (רווחים מוסרים) או מפתח API.
function secretsOk(user, pass) {
  const u = String(user || '').trim(), p = String(pass || '').replace(/\s+/g, '');
  return /^[\x21-\x7e]{1,254}$/.test(u) && /^[\x21-\x7e]{8,200}$/.test(p) ? { user: u, pass: p } : null;
}
// שרת, פורט וכתובת שולח (גמיש: Gmail כברירת מחדל, או שירות SMTP אחר). לא תקין → null (fallback)
const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
function smtpOk(host, port, from, user) {
  const h = String(host || 'smtp.gmail.com').trim().toLowerCase(), n = Number(String(port || '465').trim());
  if (!HOST_RE.test(h) || ![465, 587, 2465, 2587].includes(n)) return null;
  const f = String(from || '').trim() || String(user || '').trim();
  if (!EMAIL_RE.test(f)) return null;
  return { host: h, port: n, secure: n === 465 || n === 2465, from: f };
}

// ---------- הקישור: מהקישור של Firebase לדף שלנו ----------
function welcomeLink(fbLink, site, bizId, projectId) {
  if (!SITE_RE.test(String(site || ''))) return '';
  let u;
  try { u = new URL(fbLink); } catch (e) { return ''; }
  const oob = u.searchParams.get('oobCode') || '', key = u.searchParams.get('apiKey') || '';
  if (!/^[A-Za-z0-9_-]{10,2048}$/.test(oob) || !/^[A-Za-z0-9_-]{10,200}$/.test(key)) return '';
  const w = new URL(`https://${site}.web.app/welcome.html`);
  w.searchParams.set('mode', 'resetPassword');
  w.searchParams.set('oobCode', oob);
  w.searchParams.set('apiKey', key);
  if (T.BIZ_RE.test(bizId)) {
    w.searchParams.set('continueUrl', `https://${projectId}.firebaseapp.com/?biz=${bizId}`);
    w.searchParams.set('biz', bizId);
  }
  return w.href;
}

const STEPS = (email) => [
  'לחצו על הכפתור "קביעת סיסמה" במייל הזה.',
  'בדף שנפתח בחרו סיסמה, הקלידו אותה שוב ולחצו "קביעת סיסמה".',
  'לחצו "הורד את האפליקציה".',
  'כשההורדה מסתיימת, פתחו את הקובץ שירד (מההתראה למעלה או מתיקיית "הורדות").',
  'אם מופיעה הודעה שההתקנה חסומה: לחצו "הגדרות", הפעילו "אפשר ממקור זה" (התקנה ממקור לא ידוע) וחזרו אחורה.',
  'לחצו "התקן" ואחר כך "פתח".',
  `התחברו עם המייל ${email} והסיסמה שקבעתם.`,
];

// ---------- בניית המייל (טהור, נבדק ביחידה) ----------
// brand: { name, logo } – logo הוא data:image/(png|jpeg|webp);base64,… או ''. הלוגו מוטמע כקובץ מצורף (cid), לא כ-data URI.
// person – שם העובד/המנהל (לא חובה). apk – קישור ישיר להורדת האפליקציה של העסק (רק github.com/<REPO>/releases/download/...).
function buildMail({ to, from, brand, link, desktop, person, apk }) {
  const dk = typeof desktop === 'string' && /^https:\/\/[a-z0-9-]+\.web\.app\/$/.test(desktop) ? desktop : '';
  const ap = typeof apk === 'string' && APK_RE.test(apk) ? apk : '';
  const pn = headerSafe(person).slice(0, 60);
  const hi = pn && pn !== DEFAULT_NAME ? 'שלום ' + pn + ',' : 'שלום,';
  const name = headerSafe(brand && brand.name);
  const html1 = esc(name);
  const mailTo = String(to || '');
  const att = [];
  let logoHtml = '';
  const m = brand && typeof brand.logo === 'string' && /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(brand.logo);
  if (m) {
    att.push({ filename: 'logo.' + (m[1] === 'jpeg' ? 'jpg' : m[1]), content: Buffer.from(m[2], 'base64'), contentType: 'image/' + m[1], cid: 'bizlogo@invite' });
    logoHtml = `<img src="cid:bizlogo@invite" alt="${html1}" width="96" style="display:block;margin:0 auto 12px;max-width:96px;height:auto;border-radius:12px">`;
  }
  const steps = STEPS(mailTo);
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${html1}</title></head>`
    + `<body dir="rtl" style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#1f2937">`
    + `<div dir="rtl" style="max-width:560px;margin:0 auto;padding:24px 16px;text-align:right">`
    + `<div style="background:#ffffff;border-radius:16px;padding:24px">${logoHtml}`
    + `<h1 style="font-size:22px;margin:0 0 12px;text-align:center">הוזמנת לאפליקציית ${html1}</h1>`
    + `<p style="font-size:16px;line-height:1.6;margin:0 0 16px">${esc(hi)}<br>הוזמנת להצטרף לאפליקציית ${html1} עם החשבון <bdi dir="ltr">${esc(mailTo)}</bdi>.</p>`
    + `<div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:12px 14px;margin:0 0 20px;font-size:15px;line-height:1.8"><b>הפרטים שלך:</b><br>${pn && pn !== DEFAULT_NAME ? `שם: ${esc(pn)}<br>` : ''}העסק: ${html1}<br>מייל לכניסה: <bdi dir="ltr">${esc(mailTo)}</bdi><br>סיסמה: את הסיסמה קובעים בכפתור "קביעת סיסמה" למטה (הסיסמה לא נשלחת במייל)</div>`
    + `<p style="text-align:center;margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;background:#b8860b;color:#ffffff;text-decoration:none;font-size:18px;font-weight:bold;padding:14px 28px;border-radius:10px">קביעת סיסמה</a></p>`
    + `<p style="font-size:16px;font-weight:bold;margin:0 0 8px">איך מתחילים (בטלפון אנדרואיד):</p>`
    + `<ol style="font-size:15px;line-height:1.7;margin:0 0 20px;padding-right:20px;padding-left:0">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`
    + (ap ? `<p style="font-size:16px;font-weight:bold;margin:0 0 8px">הורדת האפליקציה:</p><p style="font-size:15px;line-height:1.7;margin:0 0 20px">אם כבר קבעתם סיסמה, אפשר להוריד את האפליקציה ישירות מהקישור: <a href="${esc(ap)}" dir="ltr">הורדת האפליקציה של ${html1}</a></p>` : '')
    + (dk ? `<p style="font-size:16px;font-weight:bold;margin:0 0 8px">התחברות ממחשב:</p><p style="font-size:15px;line-height:1.7;margin:0 0 20px">אחרי שקבעתם סיסמה, אפשר לעבוד גם מהמחשב: פתחו בדפדפן את הקישור <a href="${esc(dk)}" dir="ltr">${esc(dk)}</a> והתחברו עם אותו מייל ואותה סיסמה.</p>` : '')
    + `<p style="font-size:13px;color:#6b7280;line-height:1.6;margin:0">הקישור תקף לזמן מוגבל. אם פג תוקפו, בקשו מהמנהל לשלוח מייל חדש.<br>אם לא ציפיתם להזמנה, אפשר להתעלם מהמייל.</p>`
    + `<p style="font-size:12px;color:#9ca3af;line-height:1.5;margin:16px 0 0">אם הכפתור לא עובד, העתיקו את הקישור לדפדפן:<br><span dir="ltr" style="word-break:break-all">${esc(link)}</span></p>`
    + `</div><p style="font-size:13px;color:#6b7280;text-align:center;margin:16px 0 0">${html1}</p></div></body></html>`;
  const text = [
    hi, '',
    `הוזמנת להצטרף לאפליקציית ${name} עם החשבון ${mailTo}.`, '',
    'הפרטים שלך:', ...(pn && pn !== DEFAULT_NAME ? ['שם: ' + pn] : []), 'העסק: ' + name, 'מייל לכניסה: ' + mailTo, 'סיסמה: קובעים בקישור שלמטה (הסיסמה לא נשלחת במייל)', '',
    'קישור לקביעת סיסמה:', link, '',
    'איך מתחילים (בטלפון אנדרואיד):',
    ...steps.map((s, i) => `${i + 1}. ${i === 0 ? 'פתחו את הקישור שלמעלה.' : s}`), '',
    ...(ap ? ['הורדת האפליקציה (אחרי קביעת הסיסמה):', ap, ''] : []),
    ...(dk ? ['התחברות ממחשב:', 'אחרי שקבעתם סיסמה, פתחו בדפדפן את הקישור ' + dk + ' והתחברו עם אותו מייל ואותה סיסמה.', ''] : []),
    'הקישור תקף לזמן מוגבל. אם פג תוקפו, בקשו מהמנהל לשלוח מייל חדש.',
    'אם לא ציפיתם להזמנה, אפשר להתעלם מהמייל.', '', name,
  ].join('\n');
  return {
    from: { name, address: from },
    to: mailTo,
    subject: `הזמנה לאפליקציית ${name}`,
    text, html, attachments: att,
    headers: { 'Content-Language': 'he' },
    disableUrlAccess: true, disableFileAccess: true,
  };
}

// ---------- בדיקות הרשאה, שייכות, קצב ----------
// השוואה בלי תלות באותיות גדולות/קטנות בשני הצדדים. קודם שאילתה מדויקת (מהירה); אם אין – מעבר על עד 500 מסמכים (רשימות קטנות).
async function belongs(biz, email) {
  const db = getFirestore();
  const want = String(email || '').trim().toLowerCase();
  if (!want) return false;
  const same = (v) => typeof v === 'string' && v.trim().toLowerCase() === want;
  if (biz.exists) {
    const info = await db.doc(`b/${biz.bizId}/private/info`).get();
    if (info.exists && same(info.get('ownerEmail'))) return 'owner';
  }
  for (const c of ['admins', 'staff']) {
    const col = db.collection(T.bizRef(biz, c));
    if (!(await col.where('email', '==', want).limit(1).get()).empty) return c;
    const all = await col.select('email').limit(500).get();
    if (all.docs.some((d) => same(d.get('email')))) return c;
  }
  return false;
}
async function takeRate(bizId, uid, now) {
  const db = getFirestore();
  return db.runTransaction(async (tx) => {
    const refs = LIMITS.map((l) => db.doc('mailRate/' + l.key(bizId, uid)));
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));
    const next = [];
    for (let i = 0; i < LIMITS.length; i++) {
      const d = snaps[i].exists ? snaps[i].data() : {};
      const fresh = !(typeof d.t === 'number' && now - d.t < LIMITS[i].win);
      const n = fresh ? 0 : (+d.n || 0);
      if (n >= LIMITS[i].max) return false;
      next.push(fresh ? { t: now, n: 1 } : { t: d.t, n: n + 1 });
    }
    refs.forEach((r, i) => tx.set(r, next[i]));
    return true;
  });
}

// deps ניתנים להחלפה בבדיקות: { secrets(), site(), projectId, link(email, settings), brand(bizId), transport(cfg), now() }
function defaultDeps() {
  return {
    secrets: () => { try { return secretsOk(MAIL_USER.value(), MAIL_APP_PASSWORD.value()); } catch (e) { return null; } },
    smtp: () => { try { return { host: MAIL_HOST.value(), port: MAIL_PORT.value(), from: MAIL_FROM.value() }; } catch (e) { return {}; } },
    site: () => { try { return INVITE_SITE.value(); } catch (e) { return ''; } },
    projectId: () => process.env.GCLOUD_PROJECT || JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || '',
    link: (email, settings) => getAuth().generatePasswordResetLink(email, settings),
    brand: async (bizId) => { try { return await require('./public-brand')._core.brandOf(bizId); } catch (e) { return null; } },
    transport: (cfg) => require('nodemailer').createTransport(cfg),
    now: () => Date.now(),
  };
}

async function sendInvite(request, deps) {
  const D = Object.assign(defaultDeps(), deps || {});
  const uid = request.auth && request.auth.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'צריך להתחבר לאפליקציה', { reason: 'not-signed-in' });
  if (!(await T.isSuper(uid))) throw new HttpsError('permission-denied', 'הפעולה מותרת למנהל המערכת בלבד', { reason: 'not-superadmin' });
  const input = R.inputObject(request);
  const bizId = typeof input.bizId === 'string' ? input.bizId : '';
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
  if (!T.BIZ_RE.test(bizId)) throw new HttpsError('invalid-argument', 'מזהה העסק לא תקין', { reason: 'bad-biz' });
  if (!EMAIL_RE.test(email) || email.length > 254) throw new HttpsError('invalid-argument', 'כתובת המייל לא תקינה', { reason: 'bad-email' });
  // 15.12.2026: משתמש קופה בלי מייל (lib/pos-acct.js, ‎@pos.largepami.invalid) – הכתובת לא מקבלת דואר. לא שולחים, וגם לא fallback באפליקציה
  if (require('./lib/pos-acct').isSynth(email)) throw new HttpsError('failed-precondition', 'למשתמש קופה אין מייל. את הסיסמה מאפסים אצל מנהל־העל', { reason: 'no-mailbox' });
  require('./lib/demo-core').demoDeny(bizId, 'demo-no-members', 'בעסק הדגמה לא שולחים מייל הזמנה');
  const biz = await T.loadBiz(bizId);
  if (!biz) throw new HttpsError('not-found', 'העסק לא נמצא', { reason: 'no-biz' });
  const who = await belongs(biz, email);
  if (!who) throw new HttpsError('permission-denied', 'המייל לא שייך לעסק', { reason: 'not-member' });

  const sec = D.secrets();
  if (!sec) return { ok: true, status: 'fallback', why: 'no-secrets' };
  const sm = D.smtp ? D.smtp() || {} : {};
  const smtp = smtpOk(sm.host, sm.port, sm.from, sec.user);
  if (!smtp) return { ok: true, status: 'fallback', why: 'no-smtp' };
  const site = String(D.site() || '');
  if (!SITE_RE.test(site)) return { ok: true, status: 'fallback', why: 'no-site' };
  if (!(await takeRate(bizId, uid, D.now()))) return { ok: true, status: 'fallback', why: 'rate' };
  const projectId = D.projectId();
  let link = '';
  try {
    const fb = await D.link(email, { url: `https://${projectId}.firebaseapp.com/?biz=${bizId}` });
    link = welcomeLink(fb, site, bizId, projectId);
  } catch (e) {
    logger.warn('inviteMail: link failed', { reason: 'link', code: e && e.code });
    return { ok: true, status: 'fallback', why: 'link' };
  }
  if (!link) return { ok: true, status: 'fallback', why: 'link' };
  const br = (await D.brand(bizId)) || {};
  // 12.11.2026 (החלטת בעל המערכת): כולם – גם עובד – מקבלים את הקישור לגרסת המחשב, את פרטי הכניסה ואת קישור ההורדה של העסק
  const desktop = `https://${site}.web.app/`;
  const person = await memberName(biz, email, who);
  const mail = buildMail({ to: email, from: smtp.from, brand: br, link, desktop, person, apk: apkUrl(bizId, br.apkTag) });
  try {
    const tr = D.transport({ host: smtp.host, port: smtp.port, secure: smtp.secure, requireTLS: !smtp.secure, auth: { user: sec.user, pass: sec.pass }, connectionTimeout: 15000, greetingTimeout: 10000, socketTimeout: 20000, logger: false, debug: false });
    await tr.sendMail(mail);
    if (typeof tr.close === 'function') tr.close();
  } catch (e) {
    // רק קוד השגיאה – לא ההודעה (עלולה לכלול את שם המשתמש) ולא הקישור
    logger.warn('inviteMail: send failed', { reason: 'send', code: e && typeof e.code === 'string' ? e.code.slice(0, 40) : '' });
    return { ok: true, status: 'fallback', why: 'send' };
  }
  try {
    await getFirestore().collection(`b/${bizId}/audit`).doc().set({ by: uid, t: Date.now(), act: 'sendInviteMail', note: email });
  } catch (e) { /* audit לא חוסם */ }
  return { ok: true, status: 'sent' };
}

exports.sendInviteMail = onCall({ secrets: [MAIL_USER, MAIL_APP_PASSWORD], maxInstances: 3, timeoutSeconds: 60 }, T.scoped(async (request) => {
  try { return await sendInvite(request); } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.error('inviteMail failed', { reason: 'internal', name: e && e.name });
    return { ok: true, status: 'fallback', why: 'internal' };
  }
}));
Object.defineProperty(exports, '_core', { enumerable: false, value: { SECRETS: [MAIL_USER, MAIL_APP_PASSWORD], defaultDeps, buildMail, apkUrl, memberName, welcomeLink, headerSafe, secretsOk, smtpOk, esc, sendInvite, takeRate, belongs, LIMITS, DEFAULT_NAME } });
