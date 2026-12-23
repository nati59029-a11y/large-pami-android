'use strict';
// חיבור ווצאפ עצמי לעסק – "Embedded Signup" של Meta: לוגיקה טהורה + לקוח Graph API + סט התבניות הקבוע. ספרייה בלבד.
// כל מה שקשור לכללי Meta (שדות, נתיבים, הודעות הדפדפן, סטטוסים) לפי התיעוד הציבורי – (לא מאומת מול השירות האמיתי).
// הדף והזרימה – secretary-wa-es.js. אסימון לכל עסק – wa-tok.js. כתובת ה-Graph וגרסתו – sec-wa.js (WA_GRAPH_BASE / WA_GRAPH_VER).
// כלל: אף פונקציה כאן לא רושמת ולא מחזירה אסימון / קוד / סוד בשגיאה. שגיאת רשת → תוצאה ריקה (ok:false), בלי גוף התשובה.

const crypto = require('node:crypto');
const logger = require('firebase-functions/logger');
const { defineString } = require('firebase-functions/params');
const W = require('./sec-wa');

const P = {
  appId: defineString('META_APP_ID', { default: '', description: 'App ID של אפליקציית Meta (לא סוד). (לא מאומת)' }),
  configId: defineString('META_ES_CONFIG_ID', { default: '', description: 'מזהה ההגדרה (Configuration ID) של Embedded Signup. (לא מאומת)' }),
  pageUrl: defineString('WA_ES_PAGE_URL', { default: '', description: 'הכתובת המלאה של secWaEsPage. ריק = נגזרת משם הפרויקט (אזור us-central1)' }),
};
const str = (p, d) => { try { const v = p.value(); return typeof v === 'string' && v.trim() ? v.trim() : d; } catch (e) { return d; } };

const STATE_TTL = 10 * 60000;               // קישור חיבור תקף 10 דקות, לשימוש אחד (כמו Google)
const CONNECT_HOUR = 10;                    // ניסיונות התחלת חיבור לשעה לכל משתמש
const STATE_RE = /^[A-Za-z0-9_-]{43}$/;
const ID_RE = /^\d{5,25}$/;                 // waba_id / phone_number_id
const CODE_RE = /^[\x21-\x7e]{1,2048}$/;
const b64u = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const sha = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
function newState() { const state = b64u(crypto.randomBytes(32)); return { state, hash: sha(state) }; }
const CODE_TRIES = 5;                       // ניסיונות להקלדת קוד האישור
const codeHash = (salt, code) => sha(salt + ':' + code);
const newPin = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0'); // קוד אימות דו־שלבי למספר חדש (נשמר מוצפן)

// ---------- הגדרות ----------
function cfgOf() {
  const appId = str(P.appId, ''), configId = str(P.configId, '');
  return { appId: /^\d{5,25}$/.test(appId) ? appId : '', configId: /^\d{5,25}$/.test(configId) ? configId : '', ver: W.verOf() };
}
// כתובת החלון של Meta בזרימת הפניה (בלי SDK ובלי חלון קופץ – עובד גם בדפדפן בטלפון). (לא מאומת: extras בזרימה הזו)
function dialogUrl(cfg, state, mode) {
  // 23.12.2026: גרסאות 2/3 של Embedded Signup הופסקו ב-15.10.2026. הגרסה נקבעת ב-Configuration (META_ES_CONFIG_ID), ולא שולחים version / sessionInfoVersion.
  const extras = { setup: {} };
  if (mode === 'coexist') extras.featureType = 'whatsapp_business_app_onboarding';
  const u = new URL('https://www.facebook.com/' + cfg.ver + '/dialog/oauth');
  const q = { client_id: cfg.appId, redirect_uri: pageUrl(), state, config_id: cfg.configId, response_type: 'code', override_default_response_type: 'true', extras: JSON.stringify(extras) };
  for (const [k, v] of Object.entries(q)) u.searchParams.set(k, v);
  return u.toString();
}
function pageUrl() {
  const u = str(P.pageUrl, '');
  if (u) return u;
  const proj = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || '';
  if (!proj) return '';
  return process.env.FUNCTIONS_EMULATOR === 'true' ? 'http://127.0.0.1:5001/' + proj + '/us-central1/secWaEsPage' : 'https://us-central1-' + proj + '.cloudfunctions.net/secWaEsPage';
}

// ---------- סט התבניות הקבוע (עברית, UTILITY) ----------
// שמות ופרמטרים נגזרים ממה שהקוד כבר שולח: ar.js / quotes-pdf.js שולחים לפי arcfg/main.wt[key] (oc, inv, ir, rc, cr, st, qt),
// עם כותרת מסמך (PDF) ופרמטרים בגוף: oc/inv/ir/rc/cr/st – 3 פרמטרים, qt – 4. תבניות המזכירה (secSend) נשלחות בלי פרמטרים.
// אחרי אישור: תבנית מסוג ar נכנסת ל-arcfg/main.wt[key] (רק אם המקום ריק), תבנית מסוג sec – לרשימת sec_cfg/wa.tpls.
// (לא מאומת: משתנה לא יכול להיות בתחילת הטקסט או בסופו; כותרת מסמך דורשת דוגמה – ראו uploadSample)
const TEMPLATES = Object.freeze([
  { name: 'lp_oc_v1', kind: 'ar', key: 'oc', label: 'אישור הזמנה', doc: true, body: 'שלום {{1}}, מצורף אישור ההזמנה מספר {{2}} על סך {{3}}. תודה שבחרתם בנו.', ex: ['ישראל ישראלי', '1001', '250.00'] },
  { name: 'lp_inv_v1', kind: 'ar', key: 'inv', label: 'חשבונית', doc: true, body: 'שלום {{1}}, מצורפת חשבונית מספר {{2}} על סך {{3}}. תודה רבה.', ex: ['ישראל ישראלי', '1001', '250.00'] },
  { name: 'lp_ir_v1', kind: 'ar', key: 'ir', label: 'חשבונית מס קבלה', doc: true, body: 'שלום {{1}}, מצורפת חשבונית מס קבלה מספר {{2}} על סך {{3}}. תודה רבה.', ex: ['ישראל ישראלי', '1001', '250.00'] },
  { name: 'lp_rc_v1', kind: 'ar', key: 'rc', label: 'קבלה', doc: true, body: 'שלום {{1}}, מצורפת קבלה מספר {{2}} על סך {{3}}. תודה על התשלום.', ex: ['ישראל ישראלי', '1001', '250.00'] },
  { name: 'lp_cr_v1', kind: 'ar', key: 'cr', label: 'חשבונית זיכוי', doc: true, body: 'שלום {{1}}, מצורפת חשבונית זיכוי מספר {{2}} על סך {{3}}. נשמח לעמוד לשירותכם.', ex: ['ישראל ישראלי', '1001', '250.00'] },
  { name: 'lp_st_v1', kind: 'ar', key: 'st', label: 'סיכום חשבון', doc: true, body: 'שלום {{1}}, מצורף סיכום החשבון ({{2}}). היתרה לתשלום: {{3}}. תודה רבה.', ex: ['ישראל ישראלי', '11/2026', '250.00'] },
  { name: 'lp_qt_v1', kind: 'ar', key: 'qt', label: 'הצעת מחיר', doc: true, body: 'שלום {{1}}, מצורפת הצעת מחיר מספר {{2}} על סך {{3}}, בתוקף עד {{4}}. נשמח לעמוד לשירותכם.', ex: ['ישראל ישראלי', '1001', '250.00', '31/12/2026'] },
  // 7.12.2026 (עדכוני הזמנה ללקוח, ord-notify.js): kind 'ord' – בלי מסמך. אחרי אישור: ordcfg/main.owt[key] (רק אם המקום ריק); נדחה – יוצא משם
  { name: 'lp_os_new_v1', kind: 'ord', key: 'new', label: 'ההזמנה התקבלה', doc: false, body: 'שלום {{1}}, קיבלנו את ההזמנה שלך מספר {{2}} על סך {{3}}. נעדכן אותך בהמשך.', ex: ['ישראל ישראלי', '1001', '₪250'] },
  { name: 'lp_os_ok_v1', kind: 'ord', key: 'ok', label: 'ההזמנה אושרה', doc: false, body: 'שלום {{1}}, ההזמנה שלך מספר {{2}} אושרה ונמצאת בטיפול. תודה!', ex: ['ישראל ישראלי', '1001'] },
  { name: 'lp_os_rdy_v1', kind: 'ord', key: 'rdy', label: 'מוכנה לאיסוף', doc: false, body: 'שלום {{1}}, ההזמנה שלך מספר {{2}} מוכנה לאיסוף. מחכים לך!', ex: ['ישראל ישראלי', '1001'] },
  { name: 'lp_os_out_v1', kind: 'ord', key: 'out', label: 'יצאה למשלוח', doc: false, body: 'שלום {{1}}, ההזמנה שלך מספר {{2}} יצאה למשלוח ותגיע בקרוב.', ex: ['ישראל ישראלי', '1001'] },
  { name: 'lp_os_done_v1', kind: 'ord', key: 'done', label: 'סופקה', doc: false, body: 'שלום {{1}}, ההזמנה שלך מספר {{2}} סופקה. תודה שבחרתם בנו!', ex: ['ישראל ישראלי', '1001'] },
  { name: 'lp_os_bal_v1', kind: 'ord', key: 'bal', label: 'נותרה יתרה לתשלום', doc: false, body: 'שלום {{1}}, בהזמנה מספר {{2}} נותרה יתרה לתשלום של {{3}}. תודה!', ex: ['ישראל ישראלי', '1001', '₪250'] },
  { name: 'lp_os_when_v1', kind: 'ord', key: 'when', label: 'שינוי במועד', doc: false, body: 'שלום {{1}}, המועד של ההזמנה שלך מספר {{2}} עודכן ל-{{3}}. לשאלות אפשר להשיב להודעה הזו.', ex: ['ישראל ישראלי', '1001', '12/12/2026'] },
  { name: 'lp_sec_ack_v1', kind: 'sec', label: 'קיבלנו את פנייתך', doc: false, body: 'שלום, קיבלנו את פנייתך ונחזור אליך בהקדם. תודה על הסבלנות.', ex: [] },
  { name: 'lp_sec_ask_v1', kind: 'sec', label: 'אפשר לענות כאן', doc: false, body: 'שלום, ראינו שפנית אלינו. נשמח לעזור, אפשר לענות כאן בהודעה ונמשיך משם.', ex: [] },
]);
const TPL_BY = new Map(TEMPLATES.map((t) => [t.name, t]));
const STATUS_TXT = { ok: 'אושר', pend: 'ממתין', no: 'נדחה' };
// סטטוס של Meta → שלנו. לא מוכר = ממתין
const stOf = (s) => (s === 'APPROVED' ? 'ok' : ['REJECTED', 'DISABLED', 'PAUSED'].includes(s) ? 'no' : 'pend');
const varsOf = (body) => [...String(body).matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
// גוף הבקשה ל-POST /{waba}/message_templates. handle – מזהה הדוגמה של כותרת המסמך (uploadSample)
function tplBody(t, handle) {
  const comps = [];
  if (t.doc) comps.push({ type: 'HEADER', format: 'DOCUMENT', example: { header_handle: [handle] } });
  const b = { type: 'BODY', text: t.body };
  if (t.ex.length) b.example = { body_text: [t.ex] };
  comps.push(b);
  return { name: t.name, language: 'he', category: 'UTILITY', components: comps };
}
// אירוע webhook: שינוי סטטוס תבנית → [{ waba, name, status }] (רק תבניות מהסט שלנו; מזהה ה-WABA – entry.id)
function tplEvents(body) {
  const out = [];
  if (!body || typeof body !== 'object' || body.object !== 'whatsapp_business_account' || !Array.isArray(body.entry)) return out;
  for (const e of body.entry.slice(0, 20)) {
    const waba = e && typeof e.id === 'string' && ID_RE.test(e.id) ? e.id : '';
    if (!waba) continue;
    for (const c of (Array.isArray(e.changes) ? e.changes : []).slice(0, 20)) {
      if (!c || c.field !== 'message_template_status_update' || !c.value || typeof c.value !== 'object') continue;
      const name = c.value.message_template_name, ev = String(c.value.event || '').toUpperCase();
      if (typeof name !== 'string' || !TPL_BY.has(name)) continue;
      const status = ev === 'REINSTATED' ? 'APPROVED' : ['APPROVED', 'REJECTED', 'DISABLED', 'PAUSED', 'PENDING'].includes(ev) ? ev : '';
      if (status) out.push({ waba, name, status });
    }
  }
  return out;
}
// החלת סטטוסים על העסק (db = מסד העסק). esTpl תמיד; אושר → מתחבר לשימוש (tpls / arcfg.wt); נדחה → יוצא מ-tpls (wt לא נוגעים)
async function applyStatuses(db, list, now) {
  const es = {};
  for (const x of list) if (TPL_BY.has(x.name)) es[x.name] = { st: stOf(x.status), at: now };
  const names = Object.keys(es);
  if (!names.length) return { n: 0 };
  const ref = db.doc('sec_cfg/wa');
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    const cur = s.exists ? s.data() || {} : {};
    let tpls = Array.isArray(cur.tpls) ? cur.tpls.filter((x) => x && typeof x.name === 'string') : [];
    const before = JSON.stringify(tpls);
    for (const n of names) {
      const t = TPL_BY.get(n);
      if (t.kind !== 'sec') continue;
      if (es[n].st === 'ok' && !tpls.some((x) => x.name === n) && tpls.length < 20) tpls = tpls.concat([{ name: n, lang: 'he', label: t.label }]); // מוסיפים בלי לגעת בתבניות ידניות
      else if (es[n].st === 'no') tpls = tpls.filter((x) => x.name !== n);
    }
    tx.set(ref, Object.assign({ esTpl: es }, JSON.stringify(tpls) !== before ? { tpls } : {}), { merge: true });
  });
  // 7.12.2026: תבניות עדכוני ההזמנה (kind 'ord') → ordcfg/main.owt[key]. אושרה – רק מקום ריק; נדחתה/הושבתה – יוצאת (אם היא שם), כדי שלא יישלח בה
  const on = names.filter((n) => TPL_BY.get(n).kind === 'ord');
  if (on.length) {
    const oref = db.doc('ordcfg/main');
    await db.runTransaction(async (tx) => {
      const os = await tx.get(oref);
      const cur = os.exists && os.get('owt') && typeof os.get('owt') === 'object' ? Object.assign({}, os.get('owt')) : {};
      const before = JSON.stringify(cur);
      for (const n of on) { const t = TPL_BY.get(n); if (es[n].st === 'ok' && !cur[t.key]) cur[t.key] = n; else if (es[n].st === 'no' && cur[t.key] === n) delete cur[t.key]; }
      if (JSON.stringify(cur) !== before) tx.set(oref, { owt: cur }, { mergeFields: ['owt'] }); // owt כולו מוחלף, שאר ordcfg/main לא נוגע
    });
  }
  const ok = names.filter((n) => es[n].st === 'ok' && TPL_BY.get(n).kind === 'ar');
  if (ok.length) {
    const aref = db.doc('arcfg/main');
    const ac = await aref.get();
    const wt = ac.exists && ac.get('wt') && typeof ac.get('wt') === 'object' ? ac.get('wt') : {};
    const add = {};
    for (const n of ok) { const t = TPL_BY.get(n); if (!wt[t.key]) add[t.key] = n; } // רק מקום ריק – לא דורסים תבנית שהעסק בחר
    if (Object.keys(add).length) await aref.set({ wt: add }, { merge: true });
  }
  return { n: names.length };
}

// ---------- לקוח Graph API ----------
async function gcall(method, path, o) {
  const x = o || {};
  const url = new URL(W.baseOf() + '/' + W.verOf() + '/' + path);
  for (const [k, v] of Object.entries(x.query || {})) url.searchParams.set(k, String(v));
  const headers = Object.assign({}, x.headers || {});
  if (x.token) headers.Authorization = (x.scheme || 'Bearer') + ' ' + x.token;
  let body;
  if (x.json) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(x.json); } else if (x.raw) body = x.raw;
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(), x.ms || 20000);
  try {
    const r = await fetch(url, { method, headers, body, signal: ctl.signal, redirect: 'error' });
    let j = null; try { j = await r.json(); } catch (e) { j = null; }
    return { ok: r.ok, status: r.status, j };
  } catch (e) { return { ok: false, status: 0, j: null }; } finally { clearTimeout(tm); }
}
// החלפת הקוד באסימון של העסק (בשרת בלבד; ה-Client Secret לא יוצא מכאן אלא ל-Meta). (לא מאומת: אין redirect_uri בקוד של ה-JS SDK)
// אבחון: רק פרטי השגיאה ש-Meta החזירה (סוג, קוד, הודעה קצרה) – בלי הקוד, האסימון או הסוד
function metaErr(step, r) {
  const e = r && r.j && r.j.error && typeof r.j.error === 'object' ? r.j.error : {};
  const clean = (v, n) => String(v === undefined ? '' : v).replace(/[^\x20-\x7e]/g, '').slice(0, n);
  // ההסבר המפורט של Meta (error_user_title / error_user_msg, לפעמים בעברית) – בלי תווי בקרה, וקטע ארוך שנראה כמו אסימון מוסתר
  const txt = (v, n) => String(v === undefined ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n).replace(/[A-Za-z0-9_-]{25,}/g, '<x>');
  logger.warn('secretary-wa-es: meta error', { step, status: r ? r.status : 0, type: clean(e.type, 40), mcode: clean(e.code, 10), sub: clean(e.error_subcode, 10), msg: clean(e.message, 160).replace(/[A-Za-z0-9_-]{25,}/g, '<x>'),
    utitle: txt(e.error_user_title, 100), umsg: txt(e.error_user_msg, 300) });
}
// redirectUri: בזרימת ההפניה (dialog/oauth) חייבים לשלוח בדיוק את אותה כתובת חזרה, אחרת Meta דוחה (OAuthException 100/36008)
async function exchangeCode(cfg, secret, code, redirectUri) {
  const query = { client_id: cfg.appId, client_secret: secret, code };
  if (redirectUri) query.redirect_uri = redirectUri;
  const r = await gcall('GET', 'oauth/access_token', { query });
  if (!r.ok) metaErr('exchange', r);
  return r.ok && r.j && typeof r.j.access_token === 'string' && /^[\x21-\x7e]{10,2048}$/.test(r.j.access_token) ? r.j.access_token : '';
}
// האם האסימון באמת מורשה ל-WABA הזה (ולא רק מה שהדפדפן אמר): debug_token עם אסימון האפליקציה appId|secret. (לא מאומת: מבנה granular_scopes)
// חשבונות ה-WABA שהאסימון באמת מורשה להם (debug_token עם אסימון האפליקציה appId|secret). null = כשל או אסימון לא תקף. (לא מאומת: מבנה granular_scopes)
// פרטי אסימון מ-debug_token: { valid, exp (מילישניות; 0 = בלי תפוגה), wabas[] }. null = הפנייה נכשלה או אסימון של אפליקציה אחרת
async function tokenInfo(cfg, secret, token) {
  const r = await gcall('GET', 'debug_token', { query: { input_token: token, access_token: cfg.appId + '|' + secret }, ms: 10000 });
  if (!r.ok) metaErr('debug_token', r);
  const d = r.ok && r.j && r.j.data && typeof r.j.data === 'object' ? r.j.data : null;
  if (!d) return null;
  // strict: Meta אמרה במפורש שהאסימון תקף ושל האפליקציה שלנו (נדרש לאסימון חדש שמחליף קיים)
  const strict = d.is_valid === true && String(d.app_id) === cfg.appId;
  if (d.app_id !== undefined && String(d.app_id) !== cfg.appId) return { valid: false, foreign: true, strict: false, exp: 0, wabas: [] };
  const ids = [];
  for (const g of Array.isArray(d.granular_scopes) ? d.granular_scopes : []) if (g && g.scope === 'whatsapp_business_management' && Array.isArray(g.target_ids)) for (const t of g.target_ids) { const v = String(t); if (ID_RE.test(v) && !ids.includes(v)) ids.push(v); }
  const e = Number(d.expires_at);
  return { valid: d.is_valid !== false, strict, exp: Number.isFinite(e) && e > 0 ? e * 1000 : 0, wabas: ids };
}
// הארכת אסימון: החלפה באסימון חדש לפני שפג (לא מאומת: שזה עובד גם באסימון system-user של Embedded Signup – לכן בודקים את התוצאה ב-debug_token)
async function refreshToken(cfg, secret, token) {
  const r = await gcall('GET', 'oauth/access_token', { query: { grant_type: 'fb_exchange_token', client_id: cfg.appId, client_secret: secret, fb_exchange_token: token }, ms: 10000 });
  if (!r.ok) metaErr('refresh', r);
  return r.ok && r.j && typeof r.j.access_token === 'string' && /^[\x21-\x7e]{10,2048}$/.test(r.j.access_token) ? r.j.access_token : '';
}
async function wabaTargets(cfg, secret, token) {
  const r = await gcall('GET', 'debug_token', { query: { input_token: token, access_token: cfg.appId + '|' + secret } });
  if (!r.ok) metaErr('debug_token', r);
  const d = r.ok && r.j && r.j.data && typeof r.j.data === 'object' ? r.j.data : null;
  if (!d || d.is_valid === false) return null;
  if (d.app_id !== undefined && String(d.app_id) !== cfg.appId) return null;
  const gs = Array.isArray(d.granular_scopes) ? d.granular_scopes : [];
  const ids = [];
  for (const g of gs) if (g && g.scope === 'whatsapp_business_management' && Array.isArray(g.target_ids)) for (const t of g.target_ids) { const v = String(t); if (ID_RE.test(v) && !ids.includes(v)) ids.push(v); }
  return ids;
}
// האם האסימון באמת מורשה ל-WABA הזה (ולא רק מה שהדפדפן אמר)
async function wabaAccess(cfg, secret, token, waba) {
  const ids = await wabaTargets(cfg, secret, token);
  return !!ids && ids.includes(waba);
}
// דו־קיום: Meta מסמנת חיבור גמור ב-platform_type=CLOUD_API וגם is_on_biz_app=true. true = Meta אמרה במפורש שלא הושלם; שדה שלא חזר – לא קובעים
const coexPart = (j) => (typeof j.platform_type === 'string' && j.platform_type !== 'CLOUD_API') || j.is_on_biz_app === false;
// מצב החיבור כרגע אצל Meta, למסך ההגדרות: 'ok' | 'part' (לא הושלם – הודעות לא נכנסות) | '' (לא ידוע)
async function coexLive(token, pnid) {
  const r = await gcall('GET', pnid, { token, query: { fields: 'platform_type,is_on_biz_app' }, ms: 6000 });
  if (!r.ok || !r.j || typeof r.j.platform_type !== 'string') return '';
  return coexPart(r.j) ? 'part' : 'ok';
}
async function phoneInfo(token, pnid) {
  const r = await gcall('GET', pnid, { token, query: { fields: 'display_phone_number,verified_name,platform_type,is_on_biz_app' } });
  const num = r.ok && r.j && typeof r.j.display_phone_number === 'string' ? W.waNum(r.j.display_phone_number) : null;
  return num ? { num, name: typeof r.j.verified_name === 'string' ? r.j.verified_name.slice(0, 80) : '', part: coexPart(r.j) } : null;
}
// מזהי המספרים שב-WABA (null = כשל)
async function wabaPhones(token, waba) {
  const r = await gcall('GET', waba + '/phone_numbers', { token, query: { fields: 'id', limit: 100 } });
  if (!r.ok) metaErr('phone_numbers', r);
  if (!r.ok || !r.j || !Array.isArray(r.j.data)) return null;
  return r.j.data.map((x) => (x && x.id !== undefined ? String(x.id) : '')).filter((v) => ID_RE.test(v));
}
async function wabaHasPhone(token, waba, pnid) {
  const ids = await wabaPhones(token, waba);
  return !!ids && ids.includes(pnid);
}
async function subscribe(token, waba) {
  const r = await gcall('POST', waba + '/subscribed_apps', { token, json: {} });
  return r.ok && !!(r.j && r.j.success !== false);
}
// רישום מספר חדש (לא בדו־קיום): קוד אימות דו־שלבי (pin) אקראי. (לא מאומת)
async function registerPhone(token, pnid, pin) {
  const r = await gcall('POST', pnid + '/register', { token, json: { messaging_product: 'whatsapp', pin } });
  return r.ok && !!(r.j && r.j.success !== false);
}
async function listTemplates(token, waba) {
  const r = await gcall('GET', waba + '/message_templates', { token, query: { fields: 'name,status,language', limit: 200 } });
  if (!r.ok) metaErr('tpl_list', r);
  if (!r.ok || !r.j || !Array.isArray(r.j.data)) return null;
  return r.j.data.filter((x) => x && typeof x.name === 'string' && typeof x.status === 'string' && (!x.language || x.language === 'he')).map((x) => ({ name: x.name, status: x.status }));
}
// קובץ PDF קטן (דוגמה לכותרת מסמך בתבנית). ההעלאה: Resumable Upload API – יצירת סשן ואז שליחת הבתים; מחזירה handle. (לא מאומת)
const SAMPLE_PDF = Buffer.from('%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF\n', 'latin1');
async function uploadSample(cfg, token) {
  const a = await gcall('POST', cfg.appId + '/uploads', { token, query: { file_length: SAMPLE_PDF.length, file_type: 'application/pdf', file_name: 'sample.pdf' } });
  if (!a.ok) metaErr('upload_start', a);
  const id = a.ok && a.j && typeof a.j.id === 'string' && /^upload:[A-Za-z0-9_:=?&.-]{1,400}$/.test(a.j.id) ? a.j.id : '';
  if (!id) return '';
  const b = await gcall('POST', id, { token, scheme: 'OAuth', headers: { file_offset: '0', 'Content-Type': 'application/pdf' }, raw: SAMPLE_PDF });
  if (!b.ok) metaErr('upload_send', b);
  return b.ok && b.j && typeof b.j.h === 'string' && b.j.h ? b.j.h : '';
}
// הגשת כל התבניות שעוד לא קיימות אצל Meta. תבנית שכבר קיימת – לא מוגשת שוב (נקראת מהרשימה). מחזירה { list, sent, failed }
async function submitAll(cfg, token, waba) {
  const have = await listTemplates(token, waba);
  if (!have) return { list: null, sent: 0, failed: TEMPLATES.length };
  const names = new Set(have.map((x) => x.name));
  const list = have.slice();
  let sent = 0, failed = 0, handle = '';
  for (const t of TEMPLATES) {
    if (names.has(t.name)) continue;
    if (t.doc && !handle) { handle = await uploadSample(cfg, token); if (!handle) { failed++; continue; } }
    const r = await gcall('POST', waba + '/message_templates', { token, json: tplBody(t, handle) });
    if (r.ok && r.j && typeof r.j.id === 'string') { sent++; list.push({ name: t.name, status: typeof r.j.status === 'string' ? r.j.status : 'PENDING' }); } else { failed++; metaErr('tpl_create:' + t.name, r); }
  }
  return { list, sent, failed };
}

module.exports = {
  STATE_TTL, CONNECT_HOUR, STATE_RE, ID_RE, CODE_RE, STATUS_TXT, TEMPLATES, TPL_BY,
  CODE_TRIES, codeHash, sha, newState, newPin, cfgOf, pageUrl, dialogUrl, stOf, varsOf, tplBody, tplEvents, applyStatuses,
  gcall, exchangeCode, tokenInfo, refreshToken, wabaTargets, wabaAccess, phoneInfo, coexLive, wabaPhones, wabaHasPhone, subscribe, registerPhone, listTemplates, uploadSample, submitAll,
};
