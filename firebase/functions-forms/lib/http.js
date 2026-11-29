'use strict';
// secFormWeb: אימות הקורא, הפעלת הדפדפן והחזרת התוצאה (index.js רק מגדיר את הפונקציה). ראו את ההסבר ב-index.js.
const log = () => { try { return require('firebase-functions/logger'); } catch (e) { return console; } }; // בבדיקות מקומיות – בלי התלויות של הקבוצה
const P = require('./page');

const REGION = 'europe-west1';
const NAME = 'secFormWeb';
const projectId = () => process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || (() => { try { return JSON.parse(process.env.FIREBASE_CONFIG || '{}').projectId || ''; } catch (e) { return ''; } })();
const audOf = () => 'https://' + REGION + '-' + projectId() + '.cloudfunctions.net/' + NAME;

let SA = null;
async function myEmail() { // חשבון השירות שהפונקציה רצה בו (משרת המטא־דאטה)
  if (SA) return SA;
  const r = await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email', { headers: { 'Metadata-Flavor': 'Google' }, signal: AbortSignal.timeout(3000) });
  if (!r.ok) throw new Error('metadata');
  SA = (await r.text()).trim().toLowerCase();
  return SA;
}
let OC = null;
async function verify(tok) {
  const { OAuth2Client } = require('google-auth-library');
  OC = OC || new OAuth2Client();
  const t = await OC.verifyIdToken({ idToken: tok, audience: audOf() });
  const p = t.getPayload() || {};
  const me = await myEmail();
  return p.email_verified === true && typeof p.email === 'string' && p.email.toLowerCase() === me;
}
async function launch() {
  const chromium = (await import('@sparticuz/chromium')).default;
  const { chromium: pw } = require('playwright-core');
  return pw.launch({ executablePath: await chromium.executablePath(), args: chromium.args, headless: true });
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
    log().info('secFormWeb', { op: b && b.op, ok: r.ok === true, stop: r.stop || '', res: r.res || '', clicked: r.clicked === true, n: (r.fields || []).length, ms: Date.now() - t0 }); // בלי כתובת, בלי ערכים
    res.status(200).json(r);
  };
}

module.exports = { REGION, NAME, handler, audOf, verify, launch };
