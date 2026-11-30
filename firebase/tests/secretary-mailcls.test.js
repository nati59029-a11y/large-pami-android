'use strict';
// 30.11.2026 (בעל העסק): "מה זה?" + "ספאם" על מייל, וכללי שולח ("לעשות ככה תמיד") – secMail op:'cls' / 'sndRule' / 'sndList' / 'sndDel'.
// מול אמולטור Firestore, חלק מ-test:multibiz:3. Google מוחלפת בשרת דמה (google-mock.js) ו-Gemini בשרת דמה (gemini-mock.js). אין שום פנייה החוצה.
// הפונקציות רצות בתוך תהליך הבדיקה (_core.call), כמו secretary-google.test.js. הסודות כאן – ערכי דמה בלבד.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GOOGLE_API_BASE = 'http://127.0.0.1:9794';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.invalid';
process.env.GOOGLE_OAUTH_REDIRECT = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secOAuthCb';
process.env.GOOGLE_CLIENT_SECRET = 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = Buffer.from('test-only-sec-google-key-32bytes').toString('base64');
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GM = require('./gemini-mock');
const GO = require('./google-mock');

const A = 'biz-mc';
const M1 = 'mc_m1', M2 = 'mc_m2', E1 = 'mc_e1';
const BOX_A = 'office@mc-biz.example', M1_MAIL = 'm1@mc-owner.example';
const SUP = 'sup@sup.example', SHOP = 'news@shop.example';

let env, G, CORE;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data, merge) { await prep((d) => d.doc(p).set(data, merge ? { merge: true } : {})); }
const logs = () => coll(`b/${A}/sec_log`);
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function call(fn, uid, data) {
  try { return { ok: true, r: await CORE.call[fn](req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
function fakeRes() { return { code: 0, headers: {}, body: '', headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = b; this.headersSent = true; return this; } }; }
const confirmTok = (res) => { const m = /name="tok" value="([A-Za-z0-9_-]{43})"/.exec(res.body || ''); return m ? m[1] : ''; };
async function cb(query) {
  const res = fakeRes(); await CORE.handleCb({ method: 'GET', query, originalUrl: '/secOAuthCb?' + new URLSearchParams(query) }, res);
  const tok = confirmTok(res); if (!tok) return res;
  const r2 = fakeRes(); await CORE.handleCb({ method: 'POST', body: { tok, ok: '1' }, originalUrl: '/secOAuthCb' }, r2); return r2;
}
async function connect(uid, email, clean) {
  const r = await call('secGoogle', uid, { op: 'connect', kind: 'mail', clean });
  assert.ok(r.ok, 'connect: ' + (r.reason || r.msg));
  const u = new URL(r.r.url);
  const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope'), email });
  assert.equal((await cb({ state: u.searchParams.get('state'), code })).code, 200);
}
const pdfB = (i) => Buffer.from('%PDF-1.4\n1 0 obj<</Type /Catalog /Pages 2 0 R>>endobj\n2 0 obj<</Type /Pages /Count 1>>endobj\n3 0 obj<</Type /Page /Parent 2 0 R>>endobj\n%uniq mc ' + i + '\ntrailer<<>>\n%%EOF', 'latin1');
const authH = (from) => { const dom = G.addrOf(from).split('@')[1]; return [{ name: 'Authentication-Results', value: 'mx.google.com; dkim=pass header.i=@' + dom + '; dmarc=pass (p=NONE) header.from=' + dom }]; };
const inA = async () => (await coll(`b/${A}/sec_in`)).filter((x) => x.ch === 'mail');
const invA = () => coll(`b/${A}/sec_inv`);
async function mail(o) { GO.addMail(BOX_A, Object.assign({ headers: o.noAuth ? [] : authH(o.from) }, o)); await CORE.mailHook(GO.note(BOX_A)); return (await inA()).find((x) => x.subj === o.subject); }

async function seed() {
  await env.clearFirestore();
  GO.reset(); GM.reset(); GM.state.sec = null;
  const ver = require('../functions/secretary.js')._core.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), { name: A, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { tasks: true, secretary: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: M1_MAIL });
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: 'm2@mc-owner.example' });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דנה', role: 'employee', active: true });
    for (const [u, role] of [[M1, 'admin'], [M2, 'admin'], [E1, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const mgr = {}; for (const u of [M1, M2]) mgr[u] = { cv: ver, ca: 1, nm: 'רותי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: true, pay: {}, mgr });
    b.set(d.doc(`b/${A}/sec_cfg/mail_auto`), { on: false, init: 1 });
    b.set(d.doc(`b/${A}/sec_cfg/mail_rep`), { cap: 0 });
    await b.commit();
  });
  await connect(M1, BOX_A, true);
}

before(async () => {
  env = await H.getEnv(); await GM.start(); await GO.start();
  require('../functions/index.js');
  G = require('../functions/lib/sec-google.js'); CORE = require('../functions/secretary-google.js')._core;
  process.env.SEC_INV_TEST_NOQUEUE = '1';
});
after(async () => { delete process.env.SEC_INV_TEST_NOQUEUE; await GM.stop(); await GO.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('"מה זה?" על מייל (secMail op:cls)', () => {
  beforeEach(seed);

  it('"קבלה" על מייל שהקובץ שלו נדחה לבד כ"לא חשבונית" – הקובץ חוזר לאישור (אותה רשומה, בלי כפילות), המייל טופל, ונשאל "לעשות ככה תמיד"', async () => {
    const m = await mail({ from: 'Supplier <' + SUP + '>', subject: 'מסמך מהספק', text: 'מצורף', files: [{ name: 'doc.pdf', data: pdfB(1) }] });
    let I = await invA();
    assert.equal(I.length, 1);
    await put(`b/${A}/sec_inv/${I[0].id}`, { st: 'rej', rejBy: 'auto', rejAt: 1, notInv: 'type', purgeAt: Date.now() + 864e5 }, true);
    const r = await call('secMail', M1, { op: 'cls', id: m.id, text: 'קבלה' });
    assert.ok(r.ok, r.msg);
    assert.equal(r.r.kind, 'inv'); assert.equal(r.r.how, 'kw'); assert.equal(r.r.files, 1); assert.equal(r.r.body, false);
    assert.equal(r.r.sndAsk, true); assert.equal(r.r.addr, SUP);
    I = await invA();
    assert.equal(I.length, 1, 'בלי רשומה כפולה');
    assert.equal(I[0].st, 'new'); assert.equal(I[0].hold, 'undo'); assert.equal(I[0].frc, true); assert.equal(I[0].rejBy, undefined);
    const x = await get(`b/${A}/sec_in/${m.id}`);
    assert.equal(x.hd, true); assert.equal(x.mc.k, 'inv'); assert.ok(x.inv.includes(I[0].id));
    const L = await logs();
    assert.ok(L.some((l) => l.act === 'mailCls' && l.by === M1 && /^inv:kw/.test(l.note)));
    assert.ok(L.some((l) => l.act === 'invForce'));
    assert.equal(GO.state.trashed.length + GO.state.deleted.length, 0, 'שום מייל לא נמחק');
  });

  it('קובץ שנדחה ידנית אצל מנהל אחר / בגלל חסימה – לא משוחזר', async () => {
    const m = await mail({ from: SUP, subject: 'נדחה', text: 'x', files: [{ name: 'a.pdf', data: pdfB(2) }] });
    const [i0] = await invA();
    await put(`b/${A}/sec_inv/${i0.id}`, { st: 'rej', rejBy: M2, rejAt: 1 }, true);
    assert.ok((await call('secMail', M1, { op: 'cls', id: m.id, kind: 'inv' })).ok);
    assert.equal((await get(`b/${A}/sec_inv/${i0.id}`)).st, 'rej');
  });

  it('מייל בלי קובץ + "מסמך להכניס למערכת" – גוף המייל נכנס כמסמך PDF (בכוח); לחיצה שנייה – אותה רשומה', async () => {
    const m = await mail({ from: SUP, subject: 'פרטי תשלום', text: 'שולם 500 ש"ח בהעברה' });
    assert.equal((await invA()).length, 0);
    const r = await call('secMail', M1, { op: 'cls', id: m.id, text: 'מסמך להכניס למערכת' });
    assert.ok(r.ok, r.msg); assert.equal(r.r.kind, 'inv'); assert.equal(r.r.body, true); assert.equal(r.r.files, 0);
    let I = await invA();
    assert.equal(I.length, 1);
    assert.equal(I[0].mime, 'application/pdf'); assert.equal(I[0].frc, true); assert.match(I[0].fn, /^מייל - פרטי תשלום/);
    assert.equal(I[0].src[0].from, SUP);
    assert.ok((await call('secMail', M2, { op: 'cls', id: m.id, kind: 'inv' })).ok);
    I = await invA();
    assert.equal(I.length, 1, 'בלי כפילות');
  });

  it('פרסומת / לא חשוב – המייל יוצא מ"לטיפול"; טיוטה ממתינה נסגרת', async () => {
    const m1 = await mail({ from: SHOP, subject: 'מבצע', text: 'הנחה' });
    await put(`b/${A}/sec_draft/${m1.id}`, { in: m1.id, ch: 'mail', st: 'pend', text: 'x', t: 1 });
    const r = await call('secMail', M1, { op: 'cls', id: m1.id, text: 'פרסומת' });
    assert.equal(r.r.kind, 'promo');
    const x = await get(`b/${A}/sec_in/${m1.id}`);
    assert.equal(x.cls, 'promo'); assert.ok(x.flags.includes('promo')); assert.equal(x.hd, true);
    assert.equal((await get(`b/${A}/sec_draft/${m1.id}`)).st, 'done');
    const m2 = await mail({ from: 'a@b.example', subject: 'סתם', text: 'x' });
    assert.equal((await call('secMail', M1, { op: 'cls', id: m2.id, text: 'לא חשוב' })).r.kind, 'ignore');
    assert.equal((await get(`b/${A}/sec_in/${m2.id}`)).hd, true);
  });

  it('לא ברור – המודל (מדומה) מחליט; גם הוא לא – שאלה עם אפשרויות; בחירה מפורשת (kind)', async () => {
    const m = await mail({ from: 'a@b.example', subject: 'משהו', text: 'x' });
    GM.state.sec = () => ({ calls: [{ name: 'mailIntent', args: { k: 'promo' } }] });
    const r1 = await call('secMail', M1, { op: 'cls', id: m.id, text: 'בלה בלה' });
    assert.ok(r1.ok, r1.msg); assert.equal(r1.r.kind, 'promo'); assert.equal(r1.r.how, 'ai');
    GM.state.sec = null; // ברירת המחדל של הדמה: טקסט בלי כלי → לא ברור
    const r2 = await call('secMail', M1, { op: 'cls', id: m.id, text: 'בלה בלה' });
    assert.equal(r2.r.ask, true); assert.deepEqual(r2.r.opts.map((o) => o.k), ['inv', 'spam', 'promo', 'ignore']);
    const r3 = await call('secMail', M1, { op: 'cls', id: m.id, kind: 'ignore' });
    assert.equal(r3.r.kind, 'ignore'); assert.equal(r3.r.how, 'pick');
  });

  it('ספאם: מטקסט – רק בקשת אישור (שום דבר לא נחסם); בבחירה מפורשת – אותה חסימה כמו blkAdd, המייל טופל; כתובת של מנהל – לא', async () => {
    const m = await mail({ from: 'Spammer <spam@x.example>', subject: 'זבל', text: 'x' });
    const r1 = await call('secMail', M1, { op: 'cls', id: m.id, text: 'ספאם' });
    assert.equal(r1.r.confirm, 'spam'); assert.equal(r1.r.own, false);
    assert.equal(await get(`b/${A}/sec_cfg/mail_blk`), null, 'עוד לא נחסם');
    const r2 = await call('secMail', M1, { op: 'cls', id: m.id, kind: 'spam' });
    assert.ok(r2.ok, r2.msg);
    assert.equal(r2.r.kind, 'spam'); assert.deepEqual(r2.r.blk.list.map((x) => x.a), ['spam@x.example']); assert.equal(r2.r.sndAsk, undefined);
    assert.equal((await get(`b/${A}/sec_in/${m.id}`)).hd, true);
    assert.ok(GO.state.trashed.some((t) => t.id === m.gid), 'לאשפה של Gmail');
    assert.equal(GO.state.deleted.length, 0, 'לא מחיקה לצמיתות');
    const L = await logs();
    assert.ok(L.some((l) => l.act === 'mailBlock')); assert.ok(L.some((l) => l.act === 'mailCls' && /^spam:pick/.test(l.note)));
    const mm = await mail({ from: M1_MAIL, subject: 'ממנהל', text: 'x' });
    assert.equal((await call('secMail', M1, { op: 'cls', id: mm.id, text: 'ספאם' })).r.own, true);
    assert.equal((await call('secMail', M1, { op: 'cls', id: mm.id, kind: 'spam' })).reason, 'own-addr');
  });

  it('הרשאות ותקינות: עובד, מנהל עם הגבלת סניפים, מזהה/סוג/טקסט לא תקינים, וקצב', async () => {
    const m = await mail({ from: 'a@b.example', subject: 'בדיקה', text: 'x' });
    assert.equal((await call('secMail', E1, { op: 'cls', id: m.id, kind: 'ignore' })).reason, 'not-manager');
    await put(`b/${A}/admins/${M2}`, { email: 'm2@mc-owner.example', br: ['north'] });
    assert.equal((await call('secMail', M2, { op: 'cls', id: m.id, kind: 'ignore' })).reason, 'branch-limited');
    assert.equal((await call('secMail', M2, { op: 'sndList' })).reason, 'branch-limited');
    assert.equal((await call('secMail', M1, { op: 'cls', id: 'nope', kind: 'ignore' })).reason, 'bad-id');
    assert.equal((await call('secMail', M1, { op: 'cls', id: m.id, kind: 'delete' })).reason, 'bad-kind');
    assert.equal((await call('secMail', M1, { op: 'cls', id: m.id })).reason, 'bad-text');
    assert.equal((await call('secMail', M1, { op: 'cls', id: m.id, text: 'א'.repeat(201) })).reason, 'bad-text');
    const hk = require('../functions/secretary.js')._core.hourKey || ((ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Asia/Jerusalem' }).slice(0, 13));
    await put(`b/${A}/sec_cfg/mail_use`, { k: { [M1]: { h: hk(Date.now()), n: 60 } } }, true);
    assert.equal((await call('secMail', M1, { op: 'cls', id: m.id, kind: 'ignore' })).reason, 'rate-limit');
    assert.equal((await get(`b/${A}/sec_in/${m.id}`)).hd, undefined, 'שום דבר לא השתנה');
  });
});

describe('כללי שולח ("לעשות ככה תמיד") – sndRule / sndList / sndDel, והחלה על מייל חדש', () => {
  beforeEach(seed);

  it('חשבונית: מייל חדש ומאומת בלי קובץ – גוף המייל לחשבוניות, המייל טופל, בלי טיוטה; לא מאומת – לא חל', async () => {
    const r = await call('secMail', M1, { op: 'sndRule', addr: 'Supplier <SUP@sup.example>', kind: 'inv' });
    assert.ok(r.ok, r.msg); assert.equal(r.r.addr, SUP); assert.deepEqual(r.r.list.map((x) => [x.a, x.k]), [[SUP, 'inv']]);
    const m = await mail({ from: SUP, subject: 'קבלה 77', text: 'שולם' });
    assert.equal(m.hd, true); assert.equal(m.mc.k, 'inv'); assert.equal(m.hum, false); assert.equal(m.hw, 'rule');
    const I = await invA();
    assert.equal(I.length, 1); assert.equal(I[0].frc, true); assert.deepEqual(m.inv || (await get(`b/${A}/sec_in/${m.id}`)).inv, [I[0].id]);
    assert.ok((await logs()).some((l) => l.act === 'mailSndAuto' && l.note === 'inv'));
    const u = await mail({ from: SUP, subject: 'לא מאומת', text: 'x', noAuth: true });
    assert.equal(u.hd, undefined); assert.equal((await invA()).length, 1, 'זיוף כתובת לא מכניס מסמך');
  });

  it('חשבונית עם קובץ: הקובץ נקלט בכוח (frc) ולא גוף המייל', async () => {
    await call('secMail', M1, { op: 'sndRule', addr: SUP, kind: 'inv' });
    await mail({ from: SUP, subject: 'עם קובץ', text: 'x', files: [{ name: 'i.pdf', data: pdfB(9) }] });
    const I = await invA();
    assert.equal(I.length, 1); assert.equal(I[0].fn, 'i.pdf'); assert.equal(I[0].frc, true);
  });

  it('פרסומת / לא חשוב: מייל חדש מסומן לבד; מחיקת כלל – חוזר לרגיל; רשימה, כתובת של מנהל, סוג לא מותר', async () => {
    await call('secMail', M1, { op: 'sndRule', addr: SHOP, kind: 'promo' });
    const p = await mail({ from: SHOP, subject: 'מבצע חדש', text: 'x' });
    assert.equal(p.cls, 'promo'); assert.ok(p.flags.includes('promo')); assert.equal(p.hd, true);
    const L = await call('secMail', M2, { op: 'sndList' });
    assert.deepEqual(L.r.list.map((x) => x.k), ['promo']);
    const d = await call('secMail', M1, { op: 'sndDel', addr: SHOP });
    assert.ok(d.ok); assert.equal(d.r.list.length, 0);
    const p2 = await mail({ from: SHOP, subject: 'אחרי מחיקה', text: 'x' });
    assert.equal(p2.hd, undefined);
    assert.equal((await call('secMail', M1, { op: 'sndRule', addr: M1_MAIL, kind: 'ignore' })).reason, 'own-addr');
    assert.equal((await call('secMail', M1, { op: 'sndRule', addr: BOX_A, kind: 'ignore' })).reason, 'own-addr');
    assert.equal((await call('secMail', M1, { op: 'sndRule', addr: SHOP, kind: 'spam' })).reason, 'bad-kind');
    assert.equal((await call('secMail', M1, { op: 'sndRule', addr: 'bad', kind: 'promo' })).reason, 'bad-addr');
    assert.equal((await call('secMail', E1, { op: 'sndRule', addr: SHOP, kind: 'promo' })).reason, 'not-manager');
    const acts = (await logs()).map((l) => l.act);
    assert.ok(acts.includes('mailSndRule')); assert.ok(acts.includes('mailSndDel'));
  });

  it('כלל לפי מזהה המייל (id) – הכתובת נלקחת מהמייל; עדכון כלל קיים לא מכפיל', async () => {
    const m = await mail({ from: 'Shop <' + SHOP + '>', subject: 'א', text: 'x' });
    assert.equal((await call('secMail', M1, { op: 'sndRule', id: m.id, kind: 'ignore' })).r.addr, SHOP);
    const r = await call('secMail', M1, { op: 'sndRule', id: m.id, kind: 'promo' });
    assert.deepEqual(r.r.list.map((x) => [x.a, x.k]), [[SHOP, 'promo']]);
    const c = await call('secMail', M1, { op: 'cls', id: m.id, kind: 'promo' });
    assert.equal(c.r.sndAsk, false, 'כבר יש אותו כלל – לא שואלים שוב');
  });
});
