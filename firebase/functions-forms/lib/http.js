'use strict';
// secFormWeb: אימות הקורא, הפעלת הדפדפן והחזרת התוצאה (index.js רק מגדיר את הפונקציה). ראו את ההסבר ב-index.js.
const log = () => { try { return require('firebase-functions/logger'); } catch (e) { return console; } }; // בבדיקות מקומיות – בלי התלויות של הקבוצה
const P = require('./page');

const REGION = 'europe-west1';
const NAME = 'secFormWeb';
const projectId = () => process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || (() => { try { return JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || ''; } catch (e) { return ''; } })();
const audOf = () => 'https://' + REGION + '-' + projectId() + '.cloudfunctions.net/' + NAME;

// סבב 2 (ליקוי 3): הפונקציה רצה בחשבון שירות ייעודי בלי הרשאות (FORMS_RUN_SA), ומקבלת קריאות רק מחשבון השירות של secMail (FORMS_CALLER_SA).
// שתי הכתובות מגיעות מ-.env.<project> שתהליך הפריסה כותב (deploy-functions.yml – בלעדיהן הפריסה של forms נעצרת). חסר → כל קריאה נדחית.
const SA_RE = /^[a-z0-9-]{6,63}@([a-z0-9-]+\.iam|developer|appspot)\.gserviceaccount\.com$/;
const callerSa = () => { const v = String(process.env.FORMS_CALLER_SA || '').trim().toLowerCase(); return SA_RE.test(v) ? v : ''; };
let OC = null;
async function verify(tok) {
  const want = callerSa();
  if (!want) return false;
  const { OAuth2Client } = require('google-auth-library');
  OC = OC || new OAuth2Client();
  const t = await OC.verifyIdToken({ idToken: tok, audience: audOf() });
  const p = t.getPayload() || {};
  return p.email_verified === true && typeof p.email === 'string' && p.email.toLowerCase() === want;
}
// סבב 2 (ליקוי 1): הדגלים שלנו (P.ARGS) – לא chromium.args של sparticuz; כל התעבורה דרך ה-proxy שבתוך התהליך
async function launch(proxyUrl) {
  const chromium = (await import('@sparticuz/chromium')).default;
  const { chromium: pw } = require('playwright-core');
  return pw.launch(P.launchOpts(await chromium.executablePath(), proxyUrl));
}

// deps (בדיקות): { verify, launch, run }
function handler(deps) {
  const d = Object.assign({ verify, launch, run: P.run }, deps || {});
  return async (req, res) => {
    if (req.method !== 'POST') { res.status(405).json({ ok: false }); return; }
    const m = /^Bearer ([A-Za-z0-9._-]{20,4096})$/.exec(String(req.get ? req.get('authorization') || '' : (req.headers || {}).authorization || ''));
    let ok = false;
    try { ok = !!m && (await d.verify(m[1])); } catch (e) { ok = false; }
    if (!ok) { res.status(401).json({ ok: false, stop: 'auth' }); return; }
    const b = req.body && typeof req.body === 'object' ? req.body : null;
    const t0 = Date.now();
    let r;
    try { r = await d.run(d.launch, b, { ms: 75000 }); } catch (e) { r = { ok: false, stop: 'load' }; }
    log().info('secFormWeb', { op: b && b.op, ok: r.ok === true, stop: r.stop || '', res: r.res || '', clicked: r.clicked === true, err: String(r.err || '').slice(0, 160), n: (r.fields || []).length, ms: Date.now() - t0 }); // בלי כתובת, בלי ערכים
    res.status(200).json(r);
  };
}

module.exports = { REGION, NAME, SA_RE, handler, audOf, verify, launch, callerSa };
