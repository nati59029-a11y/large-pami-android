'use strict';
// ספיישל פרינט, שלב 4 – סביבה משותפת ל-sp-google.test.js ול-sp-mail.test.js (לא קובץ בדיקה בעצמו).
// Google מוחלפת בשרת דמה (google-mock.js, 127.0.0.1:9794); SMTP והתראות הטלפון – מדומים (sp-mail.setDeps). אין שום פנייה החוצה. הסודות – ערכי דמה בלבד.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GOOGLE_API_BASE = 'http://127.0.0.1:9794';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.invalid';
process.env.GOOGLE_OAUTH_REDIRECT = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secOAuthCb';
process.env.GOOGLE_CLIENT_SECRET = 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = Buffer.from('test-only-sec-google-key-32bytes').toString('base64');

const assert = require('node:assert/strict');
const H = require('./helpers');
const GO = require('./google-mock');

const A = 'biz-spg', B = 'biz-spg2', OFF = 'biz-spg-off';
const MGR = 'sg_mgr', MGR2 = 'sg_mgr2', EMP = 'sg_emp', NOS = 'sg_nos', MB = 'sg_mb', MOFF = 'sg_moff', SUPER = 'sg_super';
const SHOP = 'shop@sp-biz.example', SHOP2 = 'other@sp-biz.example';
const SC = { read: 'https://www.googleapis.com/auth/gmail.readonly', send: 'https://www.googleapis.com/auth/gmail.send', modify: 'https://www.googleapis.com/auth/gmail.modify' };
const SP_SCOPE = [SC.send, 'openid', 'email'].join(' ');

const X = { env: null, SG: null, SP: null, M: null, G: null, SENT: [], PUSH: [] };
const prep = (fn) => X.env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
async function del(p) { await prep((d) => d.doc(p).delete()); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data === undefined ? {} : data });
async function wrapCall(fn, uid, data) {
  try { return { ok: true, r: await fn(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
const gcall = (fn, uid, data) => wrapCall(X.SG.call[fn], uid, data);
const scall = (fn, uid, data, o) => wrapCall(X.SP.call[fn](o || {}), uid, data);
let n = 0;
const rid = () => 'rq' + Date.now().toString(36) + '_' + (n++);

function fakeRes() { return { code: 0, headers: {}, body: '', headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = b; this.headersSent = true; return this; } }; }
const confirmTok = (res) => { const m = /name="tok" value="([A-Za-z0-9_-]{43})"/.exec(res.body || ''); return m ? m[1] : ''; };
async function confirmCb(tok, ok) { const res = fakeRes(); await X.SG.handleCb({ method: 'POST', body: { tok, ok: ok === undefined ? '1' : ok }, originalUrl: '/spOAuthCb' }, res); return res; }
async function cb(query) { const res = fakeRes(); await X.SG.handleCb({ method: 'GET', query, originalUrl: '/spOAuthCb?' + new URLSearchParams(query) }, res); return res; }
// חיבור מלא: קישור מהשרת → "הסכמה" בדמה → חזרה ל-spOAuthCb → דף אישור → "כן" (אלא אם o.raw)
async function connect(uid, o) {
  const opt = o || {};
  const r = await gcall('spGmail', uid, { op: 'connect' });
  assert.ok(r.ok, 'connect: ' + (r.reason || r.msg));
  const u = new URL(r.r.url);
  const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: opt.scope || u.searchParams.get('scope'), email: opt.email || SHOP, noRefresh: opt.noRefresh });
  const first = await cb({ state: u.searchParams.get('state'), code });
  const tok = confirmTok(first);
  const res = tok && !opt.raw ? await confirmCb(tok, opt.ok) : first;
  return { res, first, tok, url: u, state: u.searchParams.get('state') };
}

async function seed() {
  await X.env.clearFirestore();
  GO.reset();
  X.SENT.length = 0; X.PUSH.length = 0;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    const biz = (id, sp) => b.set(d.doc('b/' + id), { name: id === A ? 'דפוס הצפון' : id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { sp } });
    biz(A, true); biz(B, true); biz(OFF, false);
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.example' });
    b.set(d.doc(`b/${A}/admins/${MGR2}`), { email: 'm2@x.example' });
    b.set(d.doc(`b/${A}/staff/${EMP}`), { name: 'דנה', role: 'employee', active: true, perms: { sp: true } });
    b.set(d.doc(`b/${A}/staff/${NOS}`), { name: 'יוסי', role: 'employee', active: true, perms: { sp: false } });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.example' });
    b.set(d.doc(`b/${OFF}/admins/${MOFF}`), { email: 'mo@x.example' });
    for (const [u, bz, role] of [[MGR, A, 'admin'], [MGR2, A, 'admin'], [EMP, A, 'worker'], [NOS, A, 'worker'], [MB, B, 'admin'], [MOFF, OFF, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: bz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    b.set(d.doc(`b/${A}/spcfg/main`), { biz: { name: 'דפוס הצפון', phone: '04-1234567', email: 'office@sp-biz.example' } });
    await b.commit();
  });
}
async function start() {
  X.env = await H.getEnv();
  await GO.start();
  require('../functions/index.js');
  X.SG = require('../functions/sp-google.js')._core;
  X.SP = require('../functions/sp.js')._core;
  X.M = require('../functions/lib/sp-mail.js');
  X.G = require('../functions/lib/sec-google.js');
  X.M.setDeps({
    secrets: () => ({ user: 'system@mail.example', pass: 'dummy-app-pass-123' }),
    smtp: () => ({ host: 'smtp.example.com', port: '465', from: '' }),
    transport: () => ({ sendMail: async (m) => { X.SENT.push(m); return { messageId: 'x' }; }, close() {} }),
    push: async (db, msg) => { X.PUSH.push(msg); return 1; },
  });
}
async function stop() { await GO.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } }
// כל האסימונים שהדמה הנפיקה – לבדיקה שהם לא מופיעים בשום מקום
const allTokens = () => [...Object.keys(GO.state.rts), ...Object.keys(GO.state.ats)];
const rawOf = (s) => s.raw.replace(/\r\n/g, '\n');
// 6.12.2026: מיילים ללקוח יוצאים רק מה-Gmail של העסק (בלי SMTP) – פענוח ההודעות שנשלחו דרך google-mock לבדיקת התוכן
// מחזיר לכל הודעה { to, from, subject, text, html, raw } (text/html מפוענחים מ-base64)
function gmMsg(s) {
  const raw = rawOf(s);
  const head = raw.split('\n\n')[0];
  const h = (k) => { const m = new RegExp('^' + k + ': (.*)$', 'm').exec(head); return m ? m[1] : ''; };
  const dec = (v) => v.replace(/(\?=)\s+(?==\?UTF-8\?B\?)/g, '$1').replace(/=\?UTF-8\?B\?([^?]*)\?=/g, (_, b) => Buffer.from(b, 'base64').toString('utf8'));
  const part = (ct) => { const m = new RegExp('Content-Type: ' + ct + '; charset="UTF-8"\nContent-Transfer-Encoding: base64\n\n([A-Za-z0-9+/=\n]+)').exec(raw); return m ? Buffer.from(m[1].replace(/\n/g, ''), 'base64').toString('utf8').replace(/\r\n/g, '\n') : ''; };
  return { to: h('To'), from: dec(h('From')), subject: dec(h('Subject')), text: part('text/plain'), html: part('text/html'), raw };
}
const gsent = () => GO.state.sent.map(gmMsg);

module.exports = { X, GO, A, B, OFF, MGR, MGR2, EMP, NOS, MB, MOFF, SUPER, SHOP, SHOP2, SC, SP_SCOPE, get, coll, put, del, gcall, scall, rid, fakeRes, cb, confirmCb, confirmTok, connect, seed, start, stop, allTokens, rawOf, gsent };
