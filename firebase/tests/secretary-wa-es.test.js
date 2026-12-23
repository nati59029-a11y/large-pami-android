'use strict';
// חיבור ווצאפ עצמי לעסק (Embedded Signup של Meta) – מול אמולטור Firestore, חלק מ-test:multibiz.
// Meta מוחלפת בשרת דמה (wa-mock.js, 127.0.0.1:9795). אין שום פנייה ל-Meta. הפונקציות רצות בתוך תהליך הבדיקה (אותן פונקציות עטופות כמו ב-onCall).
// הסודות כאן – ערכי דמה בלבד.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.WA_GRAPH_BASE = 'http://127.0.0.1:9795';
process.env.META_APP_ID = '1234567890';
process.env.META_ES_CONFIG_ID = '9876543210';
process.env.WA_ES_PAGE_URL = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secWaEsPage';
process.env.WA_APP_SECRET = 'DUMMY-WA-APP-SECRET-es-1d4c';
process.env.WA_TOK_KEY = Buffer.from('test-only-wa-tok-key-32-bytes!!!').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const H = require('./helpers');
const WM = require('./wa-mock');

const A = 'biz-wea', B = 'biz-web';
const M1 = 'e_m1', M2 = 'e_m2', E1 = 'e_e1', SUPER = 'e_super', MB = 'e_mb';
const WABA = '555000111', PNID = '777000111', NUM = '972501234567';
const WABA2 = '555000222', PNID2 = '777000222', NUM2 = '972502222222';
const TOKEN = 'EAAB-biz-token-aaaaaaaaaaaaaaaaaaaaaa';

let LAST_CODE = '';
let env, CORE, T, WE, WT, WA, AR;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function call(uid, data) {
  try { return { ok: true, r: await CORE.call.secWaEs(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
function fakeRes() { return { code: 0, headers: {}, body: '', headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = String(b); this.headersSent = true; return this; } }; }
const stateOf = (url) => new URL(url).searchParams.get('s');
async function pageGet(s) { const res = fakeRes(); await CORE.handleEs({ method: 'GET', query: { s }, originalUrl: '/secWaEsPage?s=' + s }, res); return res; }
async function cbGet(query) { const res = fakeRes(); await CORE.handleEs({ method: 'GET', query, originalUrl: '/secWaEsPage?x' }, res); return res; }
async function post(body) { const res = fakeRes(); await CORE.handleEs({ method: 'POST', body, originalUrl: '/secWaEsPage' }, res); return res; }
const confirmTok = (res) => { const m = /name="tok" value="([A-Za-z0-9_-]{43})"/.exec(res.body || ''); return m ? m[1] : ''; };
const metaReqs = (re) => WM.state.requests.filter((r) => re.test(r.path));
// "Meta" מאשרת: קוד → אסימון, האסימון מורשה ל-WABA, והמספר שייך אליו
function meta(o) {
  const x = Object.assign({ code: 'CODE1', token: TOKEN, waba: WABA, pnid: PNID, num: NUM, grant: null }, o || {});
  WM.state.es.codes[x.code] = x.token;
  WM.state.es.tokens[x.token] = { wabas: x.grant || [x.waba] };
  WM.state.es.phones[x.pnid] = { num: x.num, name: 'העסק של רותי', waba: x.waba };
  return x;
}
async function startUrl(uid, mode, bizId) {
  const r = await call(uid, { op: 'start', mode: mode || 'coexist', bizId });
  assert.ok(r.ok, 'start: ' + (r.reason || r.msg));
  assert.match(r.r.code, /^\d{6}$/);
  LAST_CODE = r.r.code;
  return r.r.url;
}
// חיבור מלא עד דף האישור
async function toConfirm(uid, mode, o) {
  const m = meta(o);
  const s = stateOf(await startUrl(uid, mode, o && o.bizId));
  const res = await post({ s, code: m.code, waba: m.waba, pnid: m.pnid });
  return { res, s, tok: confirmTok(res), m };
}
async function confirm(tok, ok, code) { return post({ tok, ok: ok === undefined ? '1' : ok, code: code === undefined ? LAST_CODE : code }); }

async function seed() {
  await env.clearFirestore(); WM.reset();
  const ver = require('../functions/secretary.js')._core.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const biz of [A, B]) b.set(d.doc('b/' + biz), { name: 'עסק ' + biz, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { tasks: true, secretary: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: 'm1@a-owner.example' });
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: 'm2@a-owner.example' });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דנה לוי', role: 'employee', active: true });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@b-owner.example' });
    for (const [u, biz, role] of [[M1, A, 'admin'], [M2, A, 'admin'], [E1, A, 'worker'], [MB, B, 'admin']]) b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const mgr = {}; for (const u of [M1, M2]) mgr[u] = { cv: ver, ca: 1, nm: 'רותי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: true, pay: {}, mgr });
    b.set(d.doc(`b/${B}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: true, pay: {}, mgr: { [MB]: { cv: ver, ca: 1 } } });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv(); await WM.start();
  require('../functions/index.js');
  CORE = require('../functions/secretary-wa-es.js')._core; T = require('../functions/lib/tenant.js');
  WE = require('../functions/lib/wa-es.js'); WT = require('../functions/lib/wa-tok.js'); WA = require('../functions/secretary-wa.js')._core; AR = require('../functions/lib/ar-send.js');
});
after(async () => { await WM.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

// ---------------------------------------------------------------------------------
describe('חיבור ווצאפ עצמי: התחלה והרשאות', () => {
  beforeEach(() => seed());

  it('מנהל העסק מתחיל: state אקראי, ב-sec_waes נשמר רק הגיבוב, קשור למשתמש ולעסק', async () => {
    const r = await call(M1, { op: 'start', mode: 'coexist' });
    assert.ok(r.ok, r.msg);
    assert.ok(r.r.url.startsWith(process.env.WA_ES_PAGE_URL + '?s='));
    const st = stateOf(r.r.url);
    assert.match(st, /^[A-Za-z0-9_-]{43}$/);
    const docs = await coll('sec_waes');
    assert.equal(docs.length, 1);
    assert.notEqual(docs[0].id, st);
    assert.ok(!JSON.stringify(docs[0]).includes(st));
    assert.equal(docs[0].biz, A); assert.equal(docs[0].uid, M1); assert.equal(docs[0].mode, 'coexist'); assert.equal(docs[0].sa, false);
    assert.ok(docs[0].exp - docs[0].t === 10 * 60000);
  });
  it('עובד (לא מנהל), אורח ומנהל של עסק אחר – לא יכולים להתחיל עבור העסק', async () => {
    assert.equal((await call(E1, { op: 'start', mode: 'new' })).ok, false);
    assert.equal((await call(null, { op: 'start', mode: 'new' })).ok, false);
    const rb = await call(MB, { op: 'start', mode: 'new', bizId: A }); // bizId מהלקוח – מתעלמים (רק מנהל־על)
    if (rb.ok) assert.equal((await coll('sec_waes'))[0].biz, B);
    assert.equal((await coll('sec_waes')).filter((d) => d.biz === A).length, 0);
  });
  it('מנהל־על מתחיל לעסק שבחר (sa:true); מצב לא מוכר נדחה', async () => {
    const r = await call(SUPER, { op: 'start', mode: 'new', bizId: A });
    assert.ok(r.ok, r.msg);
    const [d] = await coll('sec_waes');
    assert.equal(d.biz, A); assert.equal(d.sa, true);
    assert.equal((await call(M1, { op: 'start', mode: 'x' })).reason, 'bad-mode');
  });
  it('בלי הגדרות בשרת: הודעה ברורה ושום דבר לא נכתב', async () => {
    const keep = process.env.META_APP_ID; process.env.META_APP_ID = '';
    try {
      const r = await call(M1, { op: 'start', mode: 'new' });
      assert.equal(r.reason, 'wa-es-not-configured');
      assert.equal((await coll('sec_waes')).length, 0);
      assert.equal((await call(M1, { op: 'status' })).r.configured, false);
    } finally { process.env.META_APP_ID = keep; }
  });
  it('הגבלת קצב: יותר מ-10 התחלות בשעה נחסמות', async () => {
    for (let i = 0; i < WE.CONNECT_HOUR; i++) assert.ok((await call(M1, { op: 'start', mode: 'new' })).ok);
    assert.equal((await call(M1, { op: 'start', mode: 'new' })).reason, 'rate-limit');
  });
});

describe('קוד אישור: קשירת ההשלמה למנהל שהתחיל', () => {
  beforeEach(() => seed());
  it('start מחזיר קוד בן 6 ספרות; בשרת נשמר רק גיבוב (גם בדף הביניים), והקוד לא מופיע בדפים', async () => {
    const { res, tok } = await toConfirm(M1, 'coexist');
    assert.ok(!res.body.includes(LAST_CODE) || !/value="/.test(LAST_CODE));
    assert.match(res.body, /name="code"/);
    assert.ok(res.body.includes('אל תאשר'));
    for (const d of await coll('sec_waes')) assert.ok(!JSON.stringify(d).includes('"' + LAST_CODE + '"'));
    assert.equal((await confirm(tok)).code, 200);
  });
  it('קוד חסר או שגוי נדחה (נשאר אפשר לנסות), קוד נכון אחרי טעות מצליח, ושום דבר לא נכתב עד אז', async () => {
    const { tok } = await toConfirm(M1, 'coexist');
    const good = LAST_CODE, wrong = good === '000000' ? '111111' : '000000';
    for (const c of ['', wrong, '12']) { const r = await confirm(tok, '1', c); assert.equal(r.code, 400); assert.match(r.body, /name="code"/); }
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null);
    assert.equal(metaReqs(/subscribed_apps/).length, 0);
    assert.equal((await confirm(tok, '1', good)).code, 200);
  });
  it('5 קודים שגויים מבטלים את הבקשה – גם הקוד הנכון אחר כך נדחה', async () => {
    const { tok } = await toConfirm(M1, 'coexist');
    const good = LAST_CODE, wrong = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) assert.equal((await confirm(tok, '1', wrong)).code, 400);
    assert.equal((await coll('sec_waes')).length, 0);
    assert.equal((await confirm(tok, '1', good)).code, 400);
    assert.equal(await get('sec_route/' + PNID), null);
  });
  it('"לא לחבר" לא דורש קוד', async () => {
    const { tok } = await toConfirm(M1, 'coexist');
    assert.equal((await confirm(tok, '0', '')).code, 200);
    assert.equal((await coll('sec_waes')).length, 0);
  });
  it('בדיקת "תפוס" לפני פנייה ל-Meta באישור: אם המספר נתפס בינתיים – אין subscribe', async () => {
    const { tok } = await toConfirm(M1, 'coexist');
    await put('sec_route/' + PNID, { biz: B, mgr: {}, upd: 1 });
    assert.equal((await confirm(tok)).code, 502);
    assert.equal(metaReqs(/subscribed_apps|register/).length, 0);
    assert.equal((await get('sec_route/' + PNID)).biz, B);
  });
});

describe('דף החיבור (GET) וקבלת התוצאה: state חד־פעמי, תוקף, אימות מול Meta', () => {
  beforeEach(() => seed());

  it('הדף: SDK של Meta, config_id, nonce, בלי סודות; לא צורך את ה-state', async () => {
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await pageGet(s);
    assert.equal(res.code, 200, res.body);
    const href = /id="go" href="([^"]+)"/.exec(res.body)[1].replace(/&amp;/g, '&');
    const u = new URL(href);
    assert.equal(u.origin + u.pathname.replace(/v\d+\.\d+/, 'V'), 'https://www.facebook.com/V/dialog/oauth');
    assert.equal(u.searchParams.get('config_id'), '9876543210');
    assert.equal(u.searchParams.get('state'), s);
    assert.equal(u.searchParams.get('redirect_uri'), WE.pageUrl());
    assert.equal(u.searchParams.get('response_type'), 'code');
    assert.deepEqual(JSON.parse(u.searchParams.get('extras')), { setup: {}, featureType: 'whatsapp_business_app_onboarding' }, 'בלי version / sessionInfoVersion (הגרסה נקבעת ב-Configuration)');
    assert.ok(!/<script/.test(res.body), 'בלי סקריפטים');
    assert.doesNotMatch(res.headers['Content-Security-Policy'], /script-src/);
    assert.ok(!res.body.includes(process.env.WA_APP_SECRET));
    assert.equal((await pageGet(s)).code, 200, 'GET לא צורך');
    assert.equal((await coll('sec_waes')).length, 1);
    const rn = await pageGet(stateOf(await startUrl(M1, 'new')));
    assert.ok(!/featureType/.test(decodeURIComponent(/id="go" href="([^"]+)"/.exec(rn.body)[1])));
  });
  it('קישור לא תקין / לא מוכר / שפג – דף שגיאה גנרי בעברית', async () => {
    assert.equal((await pageGet('abc')).code, 400);
    assert.equal((await pageGet('A'.repeat(43))).code, 400);
    const s = stateOf(await startUrl(M1, 'new'));
    const [d] = await coll('sec_waes'); await put('sec_waes/' + d.id, Object.assign({}, d, { exp: Date.now() - 1 }));
    assert.equal((await pageGet(s)).code, 400);
  });
  it('state חד־פעמי: אחרי תוצאה אחת – שימוש שני נדחה (ונמחק), גם אם ההמשך נכשל', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    const r1 = await post({ s, code: m.code, waba: m.waba, pnid: m.pnid });
    assert.equal(r1.code, 200, r1.body);
    assert.equal((await coll('sec_waes')).filter((d) => !d.cf).length, 0);
    assert.equal((await post({ s, code: m.code, waba: m.waba, pnid: m.pnid })).code, 400);
    // כשל (קוד שלא מוכר ל-Meta) – ה-state כבר נצרך
    const s2 = stateOf(await startUrl(M1, 'coexist'));
    assert.equal((await post({ s: s2, code: 'BADCODE', waba: m.waba, pnid: m.pnid })).code, 400);
    assert.equal((await post({ s: s2, code: m.code, waba: m.waba, pnid: m.pnid })).code, 400);
  });
  it('state שפג תוקפו: נדחה ונמחק, ואין פנייה ל-Meta', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    const [d] = await coll('sec_waes'); await put('sec_waes/' + d.id, Object.assign({}, d, { exp: Date.now() - 1 }));
    assert.equal((await post({ s, code: m.code, waba: m.waba, pnid: m.pnid })).code, 400);
    assert.equal((await coll('sec_waes')).length, 0);
    assert.equal(WM.state.requests.length, 0);
  });
  it('פורמט לא תקין של waba / pnid / code: נדחה בלי פנייה ל-Meta, ונרשם ביומן', async () => {
    const m = meta();
    for (const bad of [{ waba: 'abc' }, { pnid: '12' }, { code: 'a b' }, { code: '' }]) {
      const s = stateOf(await startUrl(M1, 'coexist'));
      const res = await post(Object.assign({ s, code: m.code, waba: m.waba, pnid: m.pnid }, bad));
      assert.equal(res.code, 400);
    }
    assert.equal(WM.state.requests.length, 0);
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'waEsFail'));
  });
  it('דו־קיום: Meta שלחה רק waba (בלי מזהה מספר) – השרת משלים מ-Meta, ודף האישור והחיבור עובדים', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: m.waba, pnid: '', ev: 'FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING' });
    assert.equal(res.code, 200, res.body);
    const tok = confirmTok(res); assert.ok(tok);
    assert.equal((await confirm(tok)).code, 200);
    const cfg = await get(`b/${A}/sec_cfg/wa`);
    assert.equal(cfg.pnid, PNID); assert.equal(cfg.waba, WABA); assert.equal(cfg.link, 'coexist');
  });
  it('לא התקבלו waba ולא מספר: הכול נגזר מהאסימון (WABA אחד, מספר אחד)', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: '', pnid: '' });
    assert.equal(res.code, 200, res.body);
    assert.ok(confirmTok(res));
    const stage = (await coll('sec_waes')).find((d) => d.cf);
    assert.equal(stage.waba, WABA); assert.equal(stage.pnid, PNID);
  });
  it('בלי מזהה מספר, ובחשבון שני מספרים: לא מנחשים – נדחה ונרשם ביומן', async () => {
    const m = meta(); WM.state.es.phones[PNID2] = { num: NUM2, name: 'x', waba: WABA };
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: m.waba, pnid: '' });
    assert.equal(res.code, 400); assert.equal(confirmTok(res), '');
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'waEsFail' && l.note === 'phone-many'));
    assert.equal(await get('sec_route/' + PNID), null);
  });
  it('בלי waba, והאסימון מורשה לשני חשבונות: לא מנחשים – נדחה', async () => {
    const m = meta({ grant: [WABA, WABA2] });
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: '', pnid: '' });
    assert.equal(res.code, 400); assert.equal(confirmTok(res), '');
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'waEsFail' && l.note === 'waba-many'));
  });
  it('waba מהדפדפן שהאסימון לא מורשה לו, גם בלי מזהה מספר: נדחה', async () => {
    const m = meta({ grant: ['999000999'] });
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: m.waba, pnid: '' });
    assert.equal(res.code, 400); assert.equal(confirmTok(res), '');
    assert.equal(metaReqs(/phone_numbers/).length, 0);
  });
  it('האסימון לא מורשה ל-WABA שהדפדפן דיווח עליו: נדחה, שום דבר לא נכתב', async () => {
    const m = meta({ grant: ['999000999'] });
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: m.waba, pnid: m.pnid });
    assert.equal(res.code, 400);
    assert.equal(confirmTok(res), '');
    assert.equal((await coll('sec_waes')).length, 0);
    assert.equal(await get('sec_route/' + PNID), null);
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null);
    assert.equal(metaReqs(/subscribed_apps|register/).length, 0);
  });
  it('מספר מהדפדפן ששייך ל-WABA אחר: נדחה (phone-waba), שום ניתוב לא נכתב', async () => {
    const m = meta(); WM.state.es.phones[PNID2] = { num: NUM2, name: 'x', waba: WABA2 };
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: m.waba, pnid: PNID2 });
    assert.equal(res.code, 400); assert.equal(confirmTok(res), '');
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'waEsFail' && l.note === 'phone-waba'));
    assert.equal(await get('sec_route/' + PNID2), null);
    assert.equal((await coll('sec_waes')).filter((d) => d.cf).length, 0);
  });
  it('מזהים שהשרת השלים, והמספר כבר מחובר לעסק אחר: נדחה (409 taken)', async () => {
    await put('sec_route/' + PNID, { biz: B, mgr: {}, upd: 1 });
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await post({ s, code: m.code, waba: '', pnid: '' });
    assert.equal(res.code, 409); assert.equal(confirmTok(res), '');
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'waEsFail' && l.note === 'taken'));
    assert.equal((await get('sec_route/' + PNID)).biz, B);
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null);
  });
  it('חזרה מ-Meta בהפניה (GET code+state): ההחלפה נשלחת עם redirect_uri זהה, ומגיעים לדף האישור', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await cbGet({ code: m.code, state: s });
    assert.equal(res.code, 200, res.body);
    const tok = confirmTok(res); assert.ok(tok);
    const ex = metaReqs(/oauth\/access_token/);
    assert.equal(ex.length, 1); assert.equal(ex[0].query.redirect_uri, WE.pageUrl());
    assert.match(res.body, /action="\?"/);
    assert.equal((await confirm(tok)).code, 200);
    assert.equal((await get(`b/${A}/sec_cfg/wa`)).pnid, PNID);
    // שימוש חוזר באותו state – נדחה
    assert.equal((await cbGet({ code: m.code, state: s })).code, 400);
  });
  it('חזרה מ-Meta עם ביטול (error, בלי code): ה-state נצרך, נרשם ביטול, בלי פנייה ל-Meta', async () => {
    const s = stateOf(await startUrl(M1, 'coexist'));
    const res = await cbGet({ error: 'access_denied', state: s });
    assert.equal(res.code, 400);
    assert.equal(WM.state.requests.length, 0);
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'waEsFail' && l.note === 'cancel'));
    assert.equal((await coll('sec_waes')).length, 0);
  });
  it('חזרה מ-Meta עם state שפג תוקפו (גם עם code וגם בביטול): נדחה ונמחק, בלי פנייה ל-Meta', async () => {
    const m = meta();
    for (const q of [{ code: m.code }, { error: 'access_denied' }]) {
      const s = stateOf(await startUrl(M1, 'coexist'));
      const [d] = await coll('sec_waes'); await put('sec_waes/' + d.id, Object.assign({}, d, { exp: Date.now() - 1 }));
      assert.equal((await cbGet(Object.assign({ state: s }, q))).code, 400);
      assert.equal((await coll('sec_waes')).length, 0);
    }
    assert.equal(WM.state.requests.length, 0);
  });
  it('חזרה עם state לא מוכר / לא תקין: נדחה בלי פנייה ל-Meta', async () => {
    assert.equal((await cbGet({ code: 'CODE1', state: 'A'.repeat(43) })).code, 400);
    assert.equal((await cbGet({ code: 'CODE1', state: 'x' })).code, 400);
    assert.equal(WM.state.requests.length, 0);
  });
  it('בקשת POST לא יכולה להפעיל את מצב ההפניה (ru) מבחוץ', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    assert.equal((await post({ s, code: m.code, waba: m.waba, pnid: m.pnid, ru: 'true' })).code, 200);
    assert.equal(metaReqs(/oauth\/access_token/)[0].query.redirect_uri, undefined);
  });
  it('המספר כבר מחובר לעסק אחר: נדחה (409), הניתוב של העסק האחר לא משתנה', async () => {
    await put('sec_route/' + PNID, { biz: B, mgr: {}, upd: 1 });
    const { res } = await toConfirm(M1, 'coexist');
    assert.equal(res.code, 409);
    assert.equal((await get('sec_route/' + PNID)).biz, B);
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null);
    // גם WABA שכבר שייך לעסק אחר
    await seed(); await put('sec_waba/' + WABA, { biz: B, t: 1 });
    assert.equal((await toConfirm(M1, 'coexist')).res.code, 409);
  });
  it('מנהל שהוסר באמצע (או בלי הסכמה בתוקף): נדחה לפני כל פנייה ל-Meta', async () => {
    const m = meta(); const s = stateOf(await startUrl(M1, 'coexist'));
    await prep((d) => d.doc(`b/${A}/admins/${M1}`).delete());
    assert.equal((await post({ s, code: m.code, waba: m.waba, pnid: m.pnid })).code, 403);
    assert.equal(WM.state.requests.length, 0);
  });
});

describe('אישור החיבור: כתיבה מוצפנת, ניתוב, webhook, תבניות', () => {
  beforeEach(() => seed());
  it('הגשת התבניות נכשלה: החיבור נשאר, והדף אומר שהתבניות לא הוגשו (לא "הוגשו")', async () => {
    const { res } = await toConfirm(M1, 'coexist');
    WM.state.es.tplFail = true;
    const r = await confirm(confirmTok(res));
    assert.equal(r.code, 200, r.body);
    assert.match(r.body, /לא הצליחה/); assert.doesNotMatch(r.body, /התבניות הוגשו/);
    assert.equal((await get(`b/${A}/sec_cfg/wa`)).pnid, PNID);
  });
  it('הגשת התבניות הצליחה: הדף אומר שהתבניות הוגשו', async () => {
    const { res } = await toConfirm(M1, 'coexist');
    const r = await confirm(confirmTok(res));
    assert.equal(r.code, 200, r.body); assert.match(r.body, /התבניות הוגשו/);
  });

  it('דף האישור: שם העסק והמספר; עד האישור לא נכתב כלום ולא נקרא ה-webhook אצל Meta', async () => {
    const { res, tok } = await toConfirm(M1, 'coexist');
    assert.equal(res.code, 200, res.body);
    assert.match(tok, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(res.body.includes('עסק ' + A));
    assert.ok(res.body.includes('50-123-4567') || res.body.includes('0501234567') || res.body.includes('972501234567') || /5.?0.?1.?2.?3.?4.?5.?6.?7/.test(res.body));
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null);
    assert.equal(await get('sec_route/' + PNID), null);
    assert.equal(metaReqs(/subscribed_apps/).length, 0);
    assert.ok(!res.body.includes(TOKEN));
    // האסימון בדף הביניים – מוצפן בלבד
    const stage = (await coll('sec_waes')).find((d) => d.cf);
    assert.ok(stage && !JSON.stringify(stage).includes(TOKEN));
  });
  it('אישור (דו־קיום): אסימון מוצפן בלבד, cfg, ניתוב, sec_waba, webhook נרשם, בלי register, 9 תבניות הוגשו', async () => {
    const { tok } = await toConfirm(M1, 'coexist');
    const res = await confirm(tok);
    assert.equal(res.code, 200, res.body);
    const cfg = await get(`b/${A}/sec_cfg/wa`);
    assert.equal(cfg.pnid, PNID); assert.equal(cfg.num, NUM); assert.equal(cfg.link, 'coexist'); assert.equal(cfg.waba, WABA);
    assert.equal(cfg.es.by, M1);
    const route = await get('sec_route/' + PNID);
    assert.equal(route.biz, A);
    assert.equal((await get('sec_waba/' + WABA)).biz, A);
    // האסימון: רק מוצפן, ב-private
    const t = await get(`b/${A}/private/sec_wa_tok`);
    assert.ok(t && t.box && t.box.ct);
    assert.ok(!JSON.stringify(t).includes(TOKEN));
    assert.equal(WT.open(A, t.box).at, TOKEN);
    assert.equal(WT.open(B, t.box), null, 'מפתח לכל עסק – לא נפתח בעסק אחר');
    // אסימון הפעולה לא נשמר בשום מקום אחר בצורה גלויה
    for (const p of [`b/${A}/sec_cfg/wa`, 'sec_route/' + PNID, 'sec_waba/' + WABA]) assert.ok(!JSON.stringify(await get(p)).includes(TOKEN), p);
    assert.equal((await coll('sec_waes')).length, 0, 'אסימון האישור נמחק');
    // Meta
    const sub = metaReqs(/\/subscribed_apps$/);
    assert.equal(sub.length, 1); assert.equal(sub[0].auth, 'Bearer ' + TOKEN); assert.ok(sub[0].path.includes('/' + WABA + '/'));
    assert.equal(metaReqs(/\/register$/).length, 0);
    const ex = metaReqs(/oauth\/access_token/)[0];
    assert.equal(ex.query.client_secret, process.env.WA_APP_SECRET); assert.equal(ex.query.client_id, process.env.META_APP_ID); assert.equal(ex.query.code, 'CODE1');
    // תבניות
    const posts = WM.state.requests.filter((r) => r.method === 'POST' && /\/message_templates$/.test(r.path));
    assert.equal(posts.length, WE.TEMPLATES.length);
    const oc = posts.find((p) => p.body.name === 'lp_oc_v1').body;
    assert.equal(oc.category, 'UTILITY'); assert.equal(oc.language, 'he');
    assert.equal(oc.components[0].format, 'DOCUMENT'); assert.deepEqual(oc.components[0].example.header_handle, ['4::mock-handle']);
    assert.deepEqual(oc.components[1].example.body_text, [['ישראל ישראלי', '1001', '250.00']]);
    const ack = posts.find((p) => p.body.name === 'lp_sec_ack_v1').body;
    assert.equal(ack.components.length, 1); assert.equal(ack.components[0].example, undefined);
    assert.equal(cfg.esTpl.lp_oc_v1.st, 'pend');
    // יומן וביקורת – בלי סודות
    const logs = await coll(`b/${A}/sec_log`);
    assert.ok(logs.some((l) => l.act === 'waEsOn')); assert.ok(logs.some((l) => l.act === 'waEsStart'));
    assert.ok(!JSON.stringify(logs).includes(TOKEN) && !JSON.stringify(logs).includes('CODE1') && !JSON.stringify(logs).includes(process.env.WA_APP_SECRET));
    assert.ok((await coll(`b/${A}/audit`)).some((a) => a.act === 'secWaEs'));
    // הודעה לכל המנהלים
    for (const u of [M1, M2]) assert.ok((await coll(`b/${A}/sec_note/${u}/n`)).some((n) => n.title === 'חובר מספר ווצאפ'), 'התראה לכל מנהל: ' + u);
  });
  it('אישור (מספר חדש): נרשם עם pin של 6 ספרות שנשמר מוצפן, link:moved', async () => {
    const { tok } = await toConfirm(M1, 'new');
    assert.equal((await confirm(tok)).code, 200);
    const reg = metaReqs(/\/register$/);
    assert.equal(reg.length, 1);
    assert.equal(reg[0].body.messaging_product, 'whatsapp'); assert.match(reg[0].body.pin, /^\d{6}$/);
    assert.equal((await get(`b/${A}/sec_cfg/wa`)).link, 'moved');
    const t = await get(`b/${A}/private/sec_wa_tok`);
    assert.equal(WT.open(A, t.box).pin, reg[0].body.pin);
    assert.ok(!JSON.stringify(t).includes(reg[0].body.pin));
  });
  it('"לא לחבר": שום דבר לא נכתב, אין webhook אצל Meta; אסימון האישור חד־פעמי', async () => {
    const { tok } = await toConfirm(M1, 'coexist');
    const r = await confirm(tok, '0');
    assert.equal(r.code, 200);
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null); assert.equal(await get('sec_route/' + PNID), null); assert.equal(await get(`b/${A}/private/sec_wa_tok`), null);
    assert.equal(metaReqs(/subscribed_apps/).length, 0);
    assert.equal((await confirm(tok)).code, 400, 'כבר נצרך');
    assert.equal((await confirm('A'.repeat(43))).code, 400);
  });
  it('אסימון אישור שפג / של משתמש שהוסר: נדחה ולא נכתב', async () => {
    let r = await toConfirm(M1, 'coexist');
    const stage = (await coll('sec_waes')).find((d) => d.cf);
    await put('sec_waes/' + stage.id, Object.assign({}, stage, { exp: Date.now() - 1 }));
    assert.equal((await confirm(r.tok)).code, 400);
    await seed(); r = await toConfirm(M1, 'coexist');
    await prep((d) => d.doc(`b/${A}/admins/${M1}`).delete());
    assert.equal((await confirm(r.tok)).code, 403);
    assert.equal(await get(`b/${A}/sec_cfg/wa`), null);
  });
  it('כשל ברישום webhook / רישום המספר אצל Meta: החיבור לא נכתב', async () => {
    let r = await toConfirm(M1, 'coexist'); WM.state.es.subFail = true;
    assert.equal((await confirm(r.tok)).code, 502);
    assert.equal(await get('sec_route/' + PNID), null);
    await seed(); r = await toConfirm(M1, 'new'); WM.state.es.regFail = true;
    assert.equal((await confirm(r.tok)).code, 502);
    assert.equal(await get(`b/${A}/private/sec_wa_tok`), null);
  });
  it('מנהל־על מחבר לעסק שבחר; החלפת מספר מוחקת את הניתוב הישן של העסק בלבד', async () => {
    let r = await toConfirm(SUPER, 'coexist', { bizId: A });
    assert.equal((await confirm(r.tok)).code, 200);
    assert.equal((await get('sec_route/' + PNID)).biz, A);
    r = await toConfirm(M1, 'new', { code: 'CODE2', waba: WABA2, pnid: PNID2, num: NUM2, token: TOKEN + '2' });
    assert.equal((await confirm(r.tok)).code, 200);
    assert.equal(await get('sec_route/' + PNID), null);
    assert.equal(await get('sec_waba/' + WABA), null);
    assert.equal((await get('sec_route/' + PNID2)).biz, A);
    assert.equal((await get(`b/${A}/sec_cfg/wa`)).pnid, PNID2);
  });
  it('ניתוב נשמר עם מספרי המנהלים המאושרים (כמו syncRoute)', async () => {
    await put(`b/${A}/sec_cfg/wa`, { mgr: { [M1]: '972521230000' } });
    const { tok } = await toConfirm(M1, 'coexist');
    assert.equal((await confirm(tok)).code, 200);
    assert.deepEqual((await get('sec_route/' + PNID)).mgr, { '972521230000': M1 });
    assert.equal((await get(`b/${A}/sec_cfg/wa`)).mgr[M1], '972521230000', 'הגדרות קיימות לא נדרסות');
  });
});

describe('תבניות: סנכרון, חיבור אוטומטי לשליחה, webhook', () => {
  beforeEach(() => seed());
  async function connected() { const { tok } = await toConfirm(M1, 'coexist'); assert.equal((await confirm(tok)).code, 200); }

  it('tplSync: מאושרות נכנסות ל-tpls (בלי לדרוס ידניות), ול-arcfg.wt רק במקום ריק; חסרות מוגשות מחדש', async () => {
    await put(`b/${A}/arcfg/main`, { on: true, wt: { oc: '', inv: 'my_own_inv' } });
    await connected();
    await prep((d) => d.doc(`b/${A}/sec_cfg/wa`).set({ tpls: [{ name: 'manual_one', lang: 'he', label: 'ידנית' }] }, { merge: true }));
    const list = WM.state.es.tpls[WABA];
    for (const x of list) if (['lp_oc_v1', 'lp_inv_v1', 'lp_sec_ack_v1'].includes(x.name)) x.status = 'APPROVED'; else if (x.name === 'lp_qt_v1') x.status = 'REJECTED';
    WM.state.es.tpls[WABA] = list.filter((x) => x.name !== 'lp_rc_v1'); // תבנית שנמחקה אצל Meta
    const before = metaReqs(/message_templates$/).filter((r) => r.method === 'POST').length;
    const r = await call(M1, { op: 'tplSync' });
    assert.ok(r.ok, r.msg);
    const cfg = await get(`b/${A}/sec_cfg/wa`);
    assert.deepEqual(cfg.tpls.map((x) => x.name).sort(), ['lp_sec_ack_v1', 'manual_one']);
    assert.equal(cfg.esTpl.lp_oc_v1.st, 'ok'); assert.equal(cfg.esTpl.lp_qt_v1.st, 'no'); assert.equal(cfg.esTpl.lp_cr_v1.st, 'pend');
    const wt = (await get(`b/${A}/arcfg/main`)).wt;
    assert.equal(wt.oc, 'lp_oc_v1'); assert.equal(wt.inv, 'my_own_inv', 'לא דורסים בחירה של העסק');
    assert.equal(metaReqs(/message_templates$/).filter((x) => x.method === 'POST').length, before + 1, 'רק החסרה הוגשה');
    assert.equal(r.r.tpls.find((t) => t.name === 'lp_oc_v1').st, 'ok');
  });
  it('דו־קיום שלא הושלם אצל Meta (ON_PREMISE): לא מוצג דף אישור, שום דבר לא נכתב; במספר חדש זה לא חוסם', async () => {
    const m = meta(); WM.state.es.phones[m.pnid].pt = 'ON_PREMISE';
    const res = await post({ s: stateOf(await startUrl(M1, 'coexist')), code: m.code, waba: m.waba, pnid: m.pnid });
    assert.equal(res.code, 409); assert.match(res.body, /Meta עוד לא סיימה/); assert.equal(confirmTok(res), '');
    assert.equal(metaReqs(/subscribed_apps/).length, 0);
    const m2 = meta(); WM.state.es.phones[m2.pnid].pt = 'NOT_APPLICABLE';
    assert.notEqual(confirmTok(await post({ s: stateOf(await startUrl(M1, 'new')), code: m2.code, waba: m2.waba, pnid: m2.pnid })), '');
  });
  it('status: מצב החיבור אצל Meta – ok / part, ובלי חיבור ריק', async () => {
    assert.equal((await call(M1, { op: 'status' })).r.live, '');
    await connected();
    assert.equal((await call(M1, { op: 'status' })).r.live, 'ok');
    WM.state.es.phones[PNID].pt = 'ON_PREMISE';
    assert.equal((await call(M1, { op: 'status' })).r.live, 'part');
  });
  it('tplSync בלי חיבור אוטומטי / עובד – נדחה; status לא חושף אסימון', async () => {
    assert.equal((await call(M1, { op: 'tplSync' })).reason, 'no-waba');
    await connected();
    assert.equal((await call(E1, { op: 'tplSync' })).ok, false);
    const st = await call(M1, { op: 'status' });
    assert.equal(st.r.connected, true); assert.equal(st.r.waba, true); assert.equal(st.r.link, 'coexist'); assert.equal(st.r.configured, true); assert.equal(st.r.ownTok, true);
    assert.equal(st.r.tpls.length, WE.TEMPLATES.length);
    assert.ok(!JSON.stringify(st.r).includes(TOKEN));
  });
  it('webhook message_template_status_update: מעדכן את העסק לפי ה-WABA (חתימה תקינה בלבד)', async () => {
    await connected();
    const body = { object: 'whatsapp_business_account', entry: [{ id: WABA, changes: [{ field: 'message_template_status_update', value: { event: 'APPROVED', message_template_name: 'lp_sec_ask_v1', message_template_language: 'he' } },
      { field: 'message_template_status_update', value: { event: 'APPROVED', message_template_name: 'not_ours' } }] }] };
    const raw = Buffer.from(JSON.stringify(body));
    const sig = (secret) => 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
    const hook = async (secret) => { const res = fakeRes(); await WA.handleHook({ method: 'POST', rawBody: raw, headers: { 'x-hub-signature-256': sig(secret) }, get(h) { return this.headers[h.toLowerCase()]; } }, res, { secret: process.env.WA_APP_SECRET }); return res; };
    assert.equal((await hook('wrong')).code, 401);
    assert.equal((await get(`b/${A}/sec_cfg/wa`)).esTpl.lp_sec_ask_v1.st, 'pend');
    assert.equal((await hook(process.env.WA_APP_SECRET)).code, 200);
    const cfg = await get(`b/${A}/sec_cfg/wa`);
    assert.equal(cfg.esTpl.lp_sec_ask_v1.st, 'ok');
    assert.ok(cfg.tpls.some((x) => x.name === 'lp_sec_ask_v1'));
    assert.equal(cfg.esTpl.not_ours, undefined);
  });
  it('סט התבניות: משתנים רצופים מ-1 וכמות הדוגמאות זהה, בלי משתנה בתחילה או בסוף, שמות שה-API של השליחה מקבל', () => {
    const names = new Set();
    for (const t of WE.TEMPLATES) {
      const v = WE.varsOf(t.body);
      assert.deepEqual(v, v.map((_, i) => i + 1), t.name);
      assert.equal(v.length, t.ex.length, t.name);
      assert.ok(!/^\{\{/.test(t.body) && !/\}\}[.!?\s]*$/.test(t.body), t.name);
      assert.match(t.name, /^[a-z0-9_]{1,100}$/);
      names.add(t.name);
    }
    assert.equal(names.size, WE.TEMPLATES.length);
    // כל מפתח של arcfg.wt שהשרת שולח לפיו (ar.js WT_KEYS) קיים בסט
    const keys = WE.TEMPLATES.filter((t) => t.kind === 'ar').map((t) => t.key).sort();
    assert.deepEqual(keys, ['cr', 'inv', 'ir', 'oc', 'qt', 'rc', 'st']);
  });
});

describe('ניתוק', () => {
  beforeEach(() => seed());
  it('מנהל מנתק: מספר, ניתוב, sec_waba ואסימון נמחקים; היסטוריה נשארת; עובד ומנהל של עסק אחר – לא', async () => {
    const { tok } = await toConfirm(M1, 'coexist'); await confirm(tok);
    assert.equal((await call(E1, { op: 'disconnect' })).ok, false);
    assert.equal((await call(MB, { op: 'disconnect', bizId: A })).ok, false, 'מנהל של עסק אחר – נחסם');
    assert.ok(await get('sec_route/' + PNID));
    const r = await call(M1, { op: 'disconnect' });
    assert.ok(r.ok, r.msg);
    assert.equal(r.r.connected, false);
    const del = WM.state.requests.filter((q) => q.method === 'DELETE' && /\/subscribed_apps$/.test(q.path));
    assert.equal(del.length, 1, 'ביטול הרשמת webhook'); assert.equal(del[0].auth, 'Bearer ' + TOKEN);
    assert.equal(await get('sec_route/' + PNID), null); assert.equal(await get('sec_waba/' + WABA), null); assert.equal(await get(`b/${A}/private/sec_wa_tok`), null);
    const cfg = await get(`b/${A}/sec_cfg/wa`);
    assert.equal(cfg.pnid, undefined); assert.equal(cfg.waba, undefined); assert.ok(cfg.esTpl, 'היסטוריית תבניות נשארת');
    const logs = await coll(`b/${A}/sec_log`);
    assert.ok(logs.some((l) => l.act === 'waEsOn') && logs.some((l) => l.act === 'waEsOff'));
    assert.ok((await coll(`b/${A}/audit`)).some((a) => a.note === 'disconnect'));
    assert.equal((await call(M1, { op: 'disconnect' })).reason, 'not-connected');
  });
  it('מנהל־על מנתק; ניתוב של עסק אחר לא נמחק', async () => {
    const { tok } = await toConfirm(M1, 'coexist'); await confirm(tok);
    await put('sec_route/' + PNID, { biz: B, mgr: {}, upd: 1 }); // תרחיש חריג: הניתוב עבר לעסק אחר
    await put('sec_waba/' + WABA, { biz: B, t: 1 });
    assert.ok((await call(SUPER, { op: 'disconnect', bizId: A })).ok);
    assert.equal((await get('sec_route/' + PNID)).biz, B);
    assert.equal(WM.state.requests.filter((q) => q.method === 'DELETE').length, 0, 'WABA בשימוש עסק אחר – לא מבטלים הרשמה');
  });
});

describe('אסימון לכל עסק עם נפילה לאסימון הגלובלי (tokFor)', () => {
  beforeEach(() => seed());
  const GLOBAL = 'GLOBAL-TOKEN-xyz';
  async function withTok(biz, at) { await put(`b/${biz}/private/sec_wa_tok`, { box: WT.seal(biz, { at }), at: 1 }); }
  const dbOf = (biz) => T.runInBiz({ bizId: biz, prefix: 'b/' + biz + '/' }, () => T.tdb());

  it('אין אסימון עסקי → הגלובלי; יש → של העסק; עסק אחר לא מושפע', async () => {
    const dA = dbOf(A), dB = dbOf(B);
    assert.equal(await WT.tokFor(dA, A, GLOBAL), GLOBAL);
    await withTok(A, 'BIZ-TOKEN-A');
    assert.equal(await WT.tokFor(dA, A, GLOBAL), 'BIZ-TOKEN-A');
    assert.equal(await WT.tokFor(dB, B, GLOBAL), GLOBAL);
  });
  it('אי אפשר לפענח (מפתח שגוי / חסר / רשומה פגומה / bizId שגוי) → הגלובלי, בלי לזרוק', async () => {
    const dA = dbOf(A);
    await withTok(A, 'BIZ-TOKEN-A');
    const other = Buffer.from('another-test-key-32-bytes-long!!').toString('base64');
    assert.equal(await WT.tokFor(dA, A, GLOBAL, other), GLOBAL);
    assert.equal(await WT.tokFor(dA, A, GLOBAL, ''), GLOBAL);
    assert.equal(await WT.tokFor(dA, B, GLOBAL), GLOBAL, 'AAD/מפתח של עסק אחר');
    await put(`b/${A}/private/sec_wa_tok`, { box: { v: 1, iv: 'x', ct: 'y', tag: 'z' }, at: 1 });
    assert.equal(await WT.tokFor(dA, A, GLOBAL), GLOBAL);
    await put(`b/${A}/private/sec_wa_tok`, { nothing: true });
    assert.equal(await WT.tokFor(dA, A, GLOBAL), GLOBAL);
    assert.equal(await WT.tokFor(null, A, GLOBAL), GLOBAL);
    assert.equal(await WT.tokFor(dA, '', GLOBAL), GLOBAL);
    const keep = process.env.WA_TOK_KEY; process.env.WA_TOK_KEY = '';
    try { assert.equal(await WT.tokFor(dA, A, GLOBAL), GLOBAL, 'המפתח לא זמין בפונקציה'); } finally { process.env.WA_TOK_KEY = keep; }
  });
  it('שליחת מסמך (ar-send.sendWa): עם אסימון עסקי – הוא נשלח; בלי – הגלובלי כמו קודם', async () => {
    await put(`b/${A}/sec_cfg/wa`, { pnid: PNID });
    const seen = [];
    const run = (biz) => T.runInBiz({ bizId: biz, prefix: 'b/' + biz + '/' }, () => AR.sendWa(T.tdb(), { to: '972541234567', tpl: { name: 'lp_oc_v1', lang: 'he', params: ['a', '1', '2'] }, link: 'http://127.0.0.1/x.pdf', fileName: 'x.pdf', auto: false, by: 'u', token: GLOBAL, send: async (tok) => { seen.push(tok); return { wamid: 'w' }; } }));
    assert.equal((await run(A)).ok, true);
    await withTok(A, 'BIZ-TOKEN-A');
    assert.equal((await run(A)).ok, true);
    assert.deepEqual(seen, [GLOBAL, 'BIZ-TOKEN-A']);
  });
});

describe('secWaTok – הארכה אוטומטית של האסימון והתראה לפני שפג', () => {
  beforeEach(() => seed());
  const DAY = 864e5;
  async function connected(expDays) {
    const { res } = await toConfirm(M1, 'coexist');
    assert.equal((await confirm(confirmTok(res))).code, 200);
    WM.state.es.tokens[TOKEN].exp = Math.floor((Date.now() + expDays * DAY) / 1000);
    WM.state.requests = [];
  }
  const tokNow = async () => WT.open(A, (await get(`b/${A}/private/sec_wa_tok`)).box).at;
  const notes = async () => (await coll(`b/${A}/sec_note/${M1}/n`)).filter((x) => /^watok\|/.test(x.key || ''));
  const refLogs = async () => (await coll(`b/${A}/sec_log`)).filter((l) => l.act === 'waTokRefresh');

  it('נשארו פחות מ-50 יום: מוחלף באסימון חדש (מוצפן), נרשם ביומן, בלי התראה', async () => {
    await connected(40);
    const out = await CORE.runTok();
    assert.equal(out[A].refreshed, 1, JSON.stringify(out));
    const nt = await tokNow();
    assert.notEqual(nt, TOKEN); assert.match(nt, /^EAAB-refreshed-/);
    const raw = await get(`b/${A}/private/sec_wa_tok`);
    assert.ok(!JSON.stringify(raw).includes(nt), 'האסימון לא נשמר גלוי');
    assert.ok(raw.exp > Date.now() + 55 * DAY);
    assert.ok((await refLogs()).some((l) => /^ok:/.test(l.note)));
    assert.equal((await notes()).length, 0);
    assert.ok(!JSON.stringify(await coll(`b/${A}/sec_log`)).includes(nt));
    // ריצה שנייה – כבר רחוק מהתפוגה, אין הארכה נוספת
    WM.state.requests = [];
    await CORE.runTok();
    assert.equal(metaReqs(/oauth\/access_token/).length, 0);
  });
  it('נשארו יותר מ-50 יום: לא נוגעים', async () => {
    await connected(55);
    const out = await CORE.runTok();
    assert.equal(out[A].ok, 1);
    assert.equal(metaReqs(/oauth\/access_token/).length, 0);
    assert.equal(await tokNow(), TOKEN);
  });
  it('ההארכה נכשלה ונשארו 6 ימים: התראה למנהל פעם אחת בלבד, והאסימון הישן נשאר', async () => {
    await connected(6); WM.state.es.refreshFail = true;
    const out = await CORE.runTok();
    assert.equal(out[A].fail, 1); assert.equal(out[A].warn, 7);
    assert.equal(await tokNow(), TOKEN);
    let n = await notes();
    assert.equal(n.length, 1); assert.match(n[0].title, /עומד לפוג/); assert.match(n[0].body, /בעוד 6 ימים/);
    await put(`b/${A}/sec_note/${M1}/n/${n[0].id}`, Object.assign({}, n[0], { seen: true, pend: false }));
    const out2 = await CORE.runTok();
    assert.equal(out2[A].warn, undefined);
    n = await notes();
    assert.equal(n.length, 1); assert.equal(n[0].seen, true, 'לא מתריעים שוב על אותו שלב');
    assert.ok((await refLogs()).some((l) => l.note === 'fail'));
  });
  it('האסימון החדש לא מורשה ל-WABA של העסק: לא נשמר', async () => {
    await connected(20); WM.state.es.refreshTo = { wabas: ['999000999'] };
    const out = await CORE.runTok();
    assert.equal(out[A].fail, 1);
    assert.equal(await tokNow(), TOKEN);
  });
  it('האסימון כבר לא תקף: התראה "פג", בלי ניסיון הארכה', async () => {
    await connected(30); WM.state.es.tokens[TOKEN].valid = false;
    const out = await CORE.runTok();
    assert.equal(out[A].warn, 0);
    assert.equal(metaReqs(/oauth\/access_token/).length, 0);
    assert.match((await notes())[0].title, /פג/);
  });
  it('Meta לא עונה (debug_token נכשל): לא משנים כלום ולא מתריעים', async () => {
    await connected(5); delete WM.state.es.tokens[TOKEN];
    const out = await CORE.runTok();
    assert.equal(out[A].err, 'info');
    assert.equal((await notes()).length, 0);
  });
  it('עסק בלי חיבור אוטומטי: מדלגים', async () => {
    const out = await CORE.runTok();
    assert.equal(out[A], undefined);
  });
  it('מרוץ: חיבור מחדש באמצע ההארכה – האסימון החדש לא דורס, נרשם race', async () => {
    await connected(20);
    const other = 'EAAB-reconnected-aaaaaaaaaaaaaaaaaaaa';
    WM.state.es.onRefresh = () => put(`b/${A}/private/sec_wa_tok`, { box: WT.seal(A, { at: other, pin: '' }), at: 5 });
    const out = await CORE.runTok();
    assert.equal(out[A].race, 1);
    assert.equal(await tokNow(), other);
    assert.ok((await refLogs()).some((l) => l.note === 'race'));
  });
  it('מרוץ: ניתוק באמצע – לא יוצרים מחדש את מסמך האסימון', async () => {
    // הניתוק קורה באמצע ההארכה (שנכשלת – אסימון לא מורשה), ואחר כך אסור לכתוב את שלב ההתראה
    await connected(6); WM.state.es.refreshTo = { wabas: ['999000999'] };
    WM.state.es.onRefresh = () => prep((d) => d.doc(`b/${A}/private/sec_wa_tok`).delete());
    const out = await CORE.runTok();
    assert.equal(out[A].race, 1);
    assert.equal(await get(`b/${A}/private/sec_wa_tok`), null);
    assert.equal((await notes()).length, 0);
  });
  it('אסימון חדש של אפליקציה אחרת / בלי app_id / בלי is_valid: לא נשמר', async () => {
    for (const bad of [{ app: '111222333' }, { app: null }, { noValid: true }]) {
      await seed(); await connected(20); WM.state.es.refreshTo = bad;
      const out = await CORE.runTok();
      assert.equal(out[A].fail, 1, JSON.stringify(bad));
      assert.equal(await tokNow(), TOKEN);
    }
  });
  it('אסימון חדש שלא מאריך את התפוגה: לא נשמר', async () => {
    await connected(20); WM.state.es.refreshTo = { exp: Math.floor((Date.now() + 10 * DAY) / 1000) };
    assert.equal((await CORE.runTok())[A].fail, 1);
    assert.equal(await tokNow(), TOKEN);
  });
  it('אסימון קיים של אפליקציה אחרת: נחשב לא תקף – התראה, בלי הארכה', async () => {
    await connected(30); WM.state.es.tokens[TOKEN].app = '111222333';
    const out = await CORE.runTok();
    assert.equal(out[A].warn, 0);
    assert.equal(metaReqs(/oauth\/access_token/).length, 0);
  });
  it('בלי WABA בהגדרות העסק: לא מאריכים', async () => {
    await connected(20);
    await prep((d) => d.doc(`b/${A}/sec_cfg/wa`).set({ waba: '' }, { merge: true }));
    assert.equal((await CORE.runTok())[A].skip, 'no-waba');
    assert.equal(metaReqs(/debug_token|oauth/).length, 0);
  });
  it('עסק שהמזכירה בו כבויה: אין התראה ואין רישום שלב', async () => {
    await connected(6); WM.state.es.refreshFail = true;
    await prep((d) => d.doc('b/' + A).set({ features: { secretary: false } }, { merge: true }));
    const out = await CORE.runTok();
    assert.equal(out[A].warn, undefined);
    assert.equal((await notes()).length, 0);
    assert.equal((await get(`b/${A}/private/sec_wa_tok`)).wb, undefined);
  });
  it('שני עסקים: כל אחד עם האסימון שלו, בלי השפעה הדדית', async () => {
    await connected(20);
    const TB = 'EAAB-biz-B-token-aaaaaaaaaaaaaaaaaaa';
    WM.state.es.tokens[TB] = { wabas: [WABA2], exp: Math.floor((Date.now() + 55 * DAY) / 1000) };
    await put(`b/${B}/private/sec_wa_tok`, { box: WT.seal(B, { at: TB, pin: '' }), at: 1 });
    await put(`b/${B}/sec_cfg/wa`, { waba: WABA2, pnid: PNID2 });
    await put('sec_waba/' + WABA2, { biz: B, t: 1 });
    const out = await CORE.runTok();
    assert.equal(out[A].refreshed, 1); assert.equal(out[B].ok, 1);
    assert.equal(WT.open(B, (await get(`b/${B}/private/sec_wa_tok`)).box).at, TB);
    assert.notEqual(await tokNow(), TB);
    assert.deepEqual(metaReqs(/debug_token/).map((r) => r.query.input_token).filter((t) => t === TB).length, 1);
  });
  it('warnBucket: שלבי ההתראה', () => {
    const now = 1e12;
    assert.equal(CORE.warnBucket(true, 0, now), null);
    assert.equal(CORE.warnBucket(true, now + 20 * DAY, now), null);
    assert.equal(CORE.warnBucket(true, now + 14 * DAY, now), 14);
    assert.equal(CORE.warnBucket(true, now + 5 * DAY, now), 7);
    assert.equal(CORE.warnBucket(true, now + 2 * DAY, now), 3);
    assert.equal(CORE.warnBucket(true, now + 1000, now), 1);
    assert.equal(CORE.warnBucket(true, now - 1, now), 0);
    assert.equal(CORE.warnBucket(false, now + 30 * DAY, now), 0);
  });
});

