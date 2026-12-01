'use strict';
// גיטי – רשימת מוצרים, פתק מחיר לדוגמה וצרופה למייל חדש, ויומן "בקשות שגיטי לא ביצעה" (1.12.2026, docs/plans/2026-12-01-gitti-products-labels.md).
// מול אמולטור Firestore, חלק מ-test:multibiz:3. Gemini ו-Google – דמה בלבד (gemini-mock, google-mock). אין שליחת מייל אמיתי.
// הפונקציות רצות בתוך תהליך הבדיקה (כמו ב-sec-mail-chat.test.js). הסודות כאן – ערכי דמה בלבד.
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GOOGLE_API_BASE = 'http://127.0.0.1:9794';
process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.invalid';
process.env.GOOGLE_OAUTH_REDIRECT = 'http://127.0.0.1:5001/demo-largpeami/us-central1/secOAuthCb';
process.env.GOOGLE_CLIENT_SECRET = 'DUMMY-GOOGLE-CLIENT-SECRET-41ac';
process.env.SEC_GOOGLE_KEY = Buffer.from('test-only-sec-google-key-32bytes').toString('base64');
process.env.GEMINI_API_BASE = 'http://127.0.0.1:9799';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');
const GM = require('./gemini-mock');
const GO = require('./google-mock');

const A = 'biz-prd';
const M1 = 'pd_m1', M2 = 'pd_m2', MBR = 'pd_mbr', SUPER = 'pd_super';
const BOX = 'office@prd-biz.example';
const TO = 'dan@shop-prd.example';
const ASK = 'שלחי למייל ' + TO + ' רשימה של כל המוצרים בקטגוריה מוצרי אפייה, ופתק מחיר אחד לדוגמה';

let env, GC, SEC, SECF, AQ;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function put(p, data, merge) { await prep((d) => d.doc(p).set(data, merge ? { merge: true } : undefined)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function fn(name, uid, data) {
  const f = ['secMail', 'secMailSend', 'secGoogle'].includes(name) ? GC.call[name] : name === 'secAppQ' ? AQ.call : (r) => SECF[name].run(r);
  try { return { ok: true, r: await f(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
const fakeRes = () => ({ code: 0, headers: {}, body: '', headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = b; this.headersSent = true; return this; } });
async function connect() {
  const r = await GC.call.secGoogle(req(M1, { op: 'connect', kind: 'mail', clean: true }));
  const u = new URL(r.url);
  const code = GO.code({ challenge: u.searchParams.get('code_challenge'), scope: u.searchParams.get('scope'), email: BOX });
  const res = fakeRes(); await GC.handleCb({ method: 'GET', query: { state: u.searchParams.get('state'), code }, originalUrl: '/secOAuthCb' }, res);
  const tok = (/name="tok" value="([A-Za-z0-9_-]{43})"/.exec(res.body) || [])[1];
  await GC.handleCb({ method: 'POST', body: { tok, ok: '1' }, originalUrl: '/secOAuthCb' }, fakeRes());
}
const resp = (body, name) => { let v; for (const c of body.contents || []) for (const p of c.parts || []) if (p.functionResponse && p.functionResponse.name === name) v = p.functionResponse.response.content; return v; };
function model(steps) {
  let i = 0;
  GM.state.sec = (body) => {
    const si = body.systemInstruction.parts[0].text;
    if (si.startsWith('SEC-CHAT-V1 MAIL-IN')) return { text: 'x' };
    const f = steps[Math.min(i++, steps.length - 1)];
    return typeof f === 'function' ? f(body) : f;
  };
}
const chat = (uid, text, deep) => SECF.secChat.run(req(uid, deep ? { text, deep: true } : { text }));
const lastMsg = async (uid) => (await coll(`b/${A}/sec_chat/${uid}/m`)).filter((m) => m.role === 'a').sort((p, q) => q.t - p.t)[0];
const j = (o) => JSON.stringify(o);

async function seed(o) {
  const opt = Object.assign({ mailChat: true, box: true }, o);
  await env.clearFirestore();
  GM.reset(); GO.reset(); GM.state.sec = null;
  const ver = SEC.CONSENT_VER;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'מאפיית בדיקה', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { tasks: true, secretary: true, orders: true, shelf: true, bake: true } });
    b.set(d.doc(`b/${A}/admins/${M1}`), { email: 'm1@prd-owner.example', name: 'בעל העסק' });
    b.set(d.doc(`b/${A}/admins/${M2}`), { email: 'm2@prd-owner.example' });
    b.set(d.doc(`b/${A}/admins/${MBR}`), { email: 'mbr@prd-owner.example', br: ['br1'] });
    for (const u of [M1, M2, MBR]) b.set(d.doc('users/' + u), { bizId: A, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    const mgr = {}; for (const u of [M1, M2, MBR]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), Object.assign({ mode: 'all', mainUid: '', emp: true, pay: {}, mgr }, opt.mailChat ? { mailChat: true } : {}, opt.sens ? { sens: { [M1]: true } } : {}));
    b.set(d.doc(`b/${A}/sec_cfg/mail_rep`), { cap: 0 });
    b.set(d.doc(`b/${A}/sec_cfg/mail_auto`), { on: false, init: 1 });
    // נתוני מוצרים: קטלוג (קטגוריה + תת־קטגוריה, עלות בתת־אוסף), מוצרי אפייה, פתק מדף
    b.set(d.doc(`b/${A}/cat/c1`), { name: 'מוצרי אפייה' });
    b.set(d.doc(`b/${A}/cat/c2`), { name: 'עוגות', parent: 'c1' });
    b.set(d.doc(`b/${A}/cat/c3`), { name: 'שתייה' });
    b.set(d.doc(`b/${A}/prod/p1`), { name: 'חלה מתוקה', price: 18.9, cat: 'c1', on: true });
    b.set(d.doc(`b/${A}/prod/p1/p/cost`), { c: 4.2 });
    b.set(d.doc(`b/${A}/prod/p2`), { name: 'עוגת שמרים', price: 39.9, cat: 'c1', sub: 'c2', on: true });
    b.set(d.doc(`b/${A}/prod/p3`), { name: 'קולה', price: 8, cat: 'c3', on: true });
    b.set(d.doc(`b/${A}/bake/b1`), { t: 'p', j: j({ n: 'רוגלך', sp: 30 }), at: 1, by: M1 });
    b.set(d.doc(`b/${A}/bake/b2`), { t: 'p', j: '{broken', at: 1, by: M1 });
    b.set(d.doc(`b/${A}/shelf/price`), { data: j({ items: [{ id: 's1', n: 'עוגת שמרים', d: '800 גרם', p: '39.90' }], next: 1, at: 1 }), at: 1 });
    await b.commit();
  });
  if (opt.box) await connect();
}
// השרשרת המלאה: getProducts → makeProductList + makeShelfLabel → proposeNewEmail(attach)
async function chain(uid) {
  const R = {};
  model([
    { calls: [{ name: 'getProducts', args: { category: 'מוצרי אפייה' } }] },
    (b) => { R.get = resp(b, 'getProducts'); return { calls: [{ name: 'makeProductList', args: { category: 'מוצרי אפייה' } }, { name: 'makeShelfLabel', args: { product: 'עוגת שמרים', price: 1 } }] }; },
    (b) => { R.list = resp(b, 'makeProductList'); R.label = resp(b, 'makeShelfLabel'); return { calls: [{ name: 'proposeNewEmail', args: { to: TO, subject: 'רשימת מוצרי אפייה', text: 'שלום, מצורפות הרשימה ופתק לדוגמה.', attach: [R.list.file.id, R.label.file.id] } }] }; },
    (b) => { R.mail = resp(b, 'proposeNewEmail'); return { text: 'הכנתי מייל עם שני קבצים. הוא יישלח רק כשתלחצי.' }; },
  ]);
  R.r = await chat(uid, ASK);
  return R;
}

before(async () => {
  env = await H.getEnv(); await GM.start(); await GO.start();
  require('../functions/index.js');
  GC = require('../functions/secretary-google.js')._core; SEC = require('../functions/secretary.js')._core; SECF = require('../functions/secretary.js');
  AQ = require('../functions/secretary-appq.js')._core;
});
after(async () => { await GM.stop(); await GO.stop(); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('הבקשה המקורית: רשימת מוצרים ופתק לדוגמה כקבצים מצורפים למייל חדש', () => {
  beforeEach(() => seed());
  it('השרשרת getProducts → makeProductList / makeShelfLabel → proposeNewEmail(attach); כרטיס עם שני קבצים; שום דבר לא נשלח', async () => {
    const R = await chain(M1);
    assert.deepEqual(R.r.tools, ['getProducts', 'makeProductList', 'makeShelfLabel', 'proposeNewEmail']);
    assert.deepEqual(R.get.items.map((i) => i.name).sort(), ['חלה מתוקה', 'עוגת שמרים', 'רוגלך'].sort());
    assert.doesNotMatch(JSON.stringify(R.get), /4\.2|"cost"/, 'בלי עלות');
    assert.equal(R.label.price, 39.9, 'המחיר מהנתונים, לא מהמודל');
    assert.equal(R.mail.proposed, true, JSON.stringify(R.mail));
    const c = R.r.cards.find((x) => x.k === 'mlnew');
    assert.equal(c.att.length, 2); assert.ok(c.why.every((w) => /^מצורף: /.test(w)));
    const d = await get(`b/${A}/sec_draft/${c.did}`);
    assert.deepEqual(d.att, [R.list.file.id, R.label.file.id]);
    assert.deepEqual((await lastMsg(M1)).aref, [R.list.file.id, R.label.file.id]);
    const att = await get(`b/${A}/sec_att/${R.label.file.id}`);
    assert.equal(att.by, M1); assert.equal(att.k, 'label');
    assert.equal(await get(`sec_att/${R.label.file.id}`), null, 'לא בשורש');
    assert.equal(GO.state.sent.length, 0, 'לא נשלח בלי לחיצה');
  });
  it('לחיצה: נשלח עם 2 קובצי PDF; לחיצה כפולה – already; ביומן att:2; משתמש אחר לא שולח ולא רואה; "הצגה" למי שהכין', async () => {
    const R = await chain(M1);
    const c = R.r.cards.find((x) => x.k === 'mlnew');
    const v = await fn('secMail', M1, { op: 'attView', did: c.did, att: R.label.file.id });
    assert.ok(v.ok, JSON.stringify(v)); assert.equal(Buffer.from(v.r.b64, 'base64').subarray(0, 5).toString(), '%PDF-');
    assert.equal((await fn('secMail', M2, { op: 'attView', did: c.did, att: R.label.file.id })).reason, 'not-yours');
    assert.equal((await fn('secMail', M1, { op: 'attView', did: c.did, att: 'a' + '0'.repeat(20) })).reason, 'not-found');
    assert.equal((await fn('secMailSend', M2, { id: c.did, sendId: c.sid })).reason, 'not-yours');
    assert.ok((await fn('secMailSend', M1, { id: c.did, sendId: c.sid })).ok);
    assert.equal((await fn('secMailSend', M1, { id: c.did, sendId: c.sid })).r.already, true);
    assert.equal(GO.state.sent.length, 1);
    const raw = GO.state.sent[0].raw;
    assert.match(raw, /multipart\/mixed/); assert.match(raw, new RegExp('To: ' + TO.replace(/\./g, '\\.')));
    assert.equal((raw.match(/Content-Type: application\/pdf/g) || []).length, 2);
    const lg = (await coll(`b/${A}/sec_log`)).filter((l) => l.act === 'mailSend');
    assert.equal(lg.length, 1); assert.match(lg[0].note, /att:2/);
    assert.ok((await fn('secPrefs', M1, { op: 'mlCard', mid: R.r.id, cid: c.id, st: 'ok' })).ok);
  });
  it('קובץ שפג תוקפו – att-missing, המייל לא נשלח והטיוטה לא משתנה', async () => {
    const R = await chain(M1);
    const c = R.r.cards.find((x) => x.k === 'mlnew');
    await put(`b/${A}/sec_att/${R.label.file.id}`, { exp: Date.now() - 1 }, true);
    const s = await fn('secMailSend', M1, { id: c.did, sendId: c.sid });
    assert.equal(s.reason, 'att-missing', JSON.stringify(s));
    assert.equal(GO.state.sent.length, 0);
    assert.equal((await get(`b/${A}/sec_draft/${c.did}`)).st, 'new');
  });
  it('קובץ מתור קודם (aref) – אפשר לצרף; קובץ של מנהל אחר או מזהה שהמודל המציא – att-unknown בלי כרטיס', async () => {
    let L;
    model([{ calls: [{ name: 'makeShelfLabel', args: { product: 'רוגלך' } }] }, (b) => { L = resp(b, 'makeShelfLabel'); return { text: 'הכנתי פתק.' }; }]);
    await chat(M1, 'תכיני פתק מחיר לרוגלך');
    assert.ok(L.file, JSON.stringify(L));
    let P;
    model([{ calls: [{ name: 'proposeNewEmail', args: { to: TO, subject: 'פתק', text: 'מצורף', attach: [L.file.id] } }] }, (b) => { P = resp(b, 'proposeNewEmail'); return { text: 'x' }; }]);
    let r = await chat(M1, 'תשלחי את הפתק ל-' + TO);
    assert.equal(P.proposed, true, JSON.stringify(P)); assert.equal(r.cards.find((x) => x.k === 'mlnew').att[0].id, L.file.id);
    model([{ calls: [{ name: 'proposeNewEmail', args: { to: TO, subject: 'פתק', text: 'מצורף', attach: [L.file.id] } }] }, (b) => { P = resp(b, 'proposeNewEmail'); return { text: 'x' }; }]);
    r = await chat(M2, 'תשלחי את הפתק ל-' + TO);
    assert.equal(P.error, 'att-unknown'); assert.ok(!r.cards.some((x) => x.k === 'mlnew'));
    model([{ calls: [{ name: 'proposeNewEmail', args: { to: TO, subject: 'פתק', text: 'מצורף', attach: ['a' + 'f'.repeat(20)] } }] }, (b) => { P = resp(b, 'proposeNewEmail'); return { text: 'x' }; }]);
    r = await chat(M1, 'תשלחי את הפתק ל-' + TO);
    assert.equal(P.error, 'att-unknown'); assert.ok(!r.cards.some((x) => x.k === 'mlnew'));
  });
  it('מוצר שלא קיים – לא נוצר קובץ; מנהל עם הגבלת סניפים – בלי כלי המוצרים; בלי כלי המייל – כלי הקבצים כן (סבב 2), כלי המייל לא', async () => {
    let L;
    model([{ calls: [{ name: 'makeShelfLabel', args: { product: 'פיצה משפחתית' } }] }, (b) => { L = resp(b, 'makeShelfLabel'); return { text: 'לא מצאתי.' }; }]);
    await chat(M1, 'תכיני פתק לפיצה משפחתית');
    assert.equal(L.error, 'not-found');
    assert.equal((await coll(`b/${A}/sec_att`)).length, 0);
    model([{ text: 'שלום' }]);
    let r = await chat(MBR, 'שלום');
    assert.ok(!['getProducts', 'makeProductList', 'makeShelfLabel'].some((n) => r.offered.includes(n)));
    await seed({ mailChat: false, box: false });
    model([{ text: 'שלום' }]);
    r = await chat(M1, 'שלום');
    assert.ok(r.offered.includes('getProducts')); assert.ok(['makeShelfLabel', 'makeProductList', 'makeProductSticker'].every((n) => r.offered.includes(n))); assert.ok(!r.offered.includes('proposeNewEmail'));
  });
});

describe('סבב 2: קבצים בלי כלי המייל – כרטיס "הצגה" בתשובה (secPrefs attGet)', () => {
  beforeEach(() => seed({ mailChat: false, box: false }));
  it('מדבקה בלי מייל: הקובץ נוצר, מוחזר ב-files ונשמר בהודעה; "הצגה" – רק למי שביקש, בתוקף; מזהה לא תקין / לא קיים – נדחה', async () => {
    let S;
    model([{ calls: [{ name: 'makeProductSticker', args: { product: 'עוגת שמרים' } }] }, (b) => { S = resp(b, 'makeProductSticker'); return { text: 'הכנתי מדבקה.' }; }]);
    const r = await chat(M1, 'תכיני מדבקה לעוגת שמרים עם הלוגו והכשרות');
    assert.ok(S && S.file, JSON.stringify(S)); assert.doesNotMatch(S.note, /proposeNewEmail/);
    assert.deepEqual(r.files, [{ id: S.file.id, fn: S.file.name }]);
    assert.deepEqual((await lastMsg(M1)).files, [{ id: S.file.id, fn: S.file.name }]);
    const ld = await fn('secChatLoad', M1, { limit: 5 });
    assert.ok(ld.ok && ld.r.msgs.some((m) => Array.isArray(m.files) && m.files[0].id === S.file.id), 'נטען שוב עם הכרטיס');
    const v = await fn('secPrefs', M1, { op: 'attGet', id: S.file.id });
    assert.ok(v.ok, JSON.stringify(v)); assert.equal(Buffer.from(v.r.b64, 'base64').subarray(0, 5).toString(), '%PDF-'); assert.equal(v.r.fn, S.file.name);
    assert.equal((await fn('secPrefs', M2, { op: 'attGet', id: S.file.id })).reason, 'not-yours');
    assert.equal((await fn('secPrefs', M1, { op: 'attGet', id: 'a' + '0'.repeat(20) })).reason, 'att-missing');
    assert.equal((await fn('secPrefs', M1, { op: 'attGet', id: '../x' })).reason, 'bad-id');
    await put(`b/${A}/sec_att/${S.file.id}`, { exp: Date.now() - 1 }, true);
    assert.equal((await fn('secPrefs', M1, { op: 'attGet', id: S.file.id })).reason, 'att-missing');
  });
});

describe('סבב 2: תשובה ריקה (mode:"empty") – סבב הצלה אחד', () => {
  beforeEach(() => seed({ box: false }));
  const sys = (b) => b.systemInstruction.parts[0].text;
  it('הכלים החזירו נתונים והמודל לא כתב כלום – סבב נוסף בלי כלים עם "עני בקצרה ממה שנאסף"', async () => {
    let extra = null;
    model([{ calls: [{ name: 'getProducts', args: { category: 'מוצרי אפייה' } }] }, { text: '' }, (b) => { extra = b; return { text: 'נמצאו 3 מוצרי אפייה.' }; }]);
    const r = await chat(M1, 'אילו מוצרי אפייה יש?');
    assert.equal(r.mode, 'ok', JSON.stringify(r)); assert.match(r.reply, /נמצאו 3/);
    assert.match(sys(extra), /עני עכשיו במילים, בקצרה/);
    assert.equal(extra.toolConfig.functionCallingConfig.mode, 'NONE');
    assert.ok((await coll(`b/${A}/sec_log`)).some((l) => l.act === 'emptyRetry' && /data/.test(l.note) && /ok/.test(l.note)));
  });
  it('MAX_TOKENS בלי טקסט ובלי כלים – ניסיון חוזר אחד "בקצרה"; עדיין ריק – "לא הצלחתי"', async () => {
    let n = 0, extra = null;
    model([{ text: '', finish: 'MAX_TOKENS' }, (b) => { extra = b; return { text: 'תשובה קצרה.' }; }]);
    let r = await chat(M1, 'ספרי לי הכול על העסק');
    assert.equal(r.reply, 'תשובה קצרה.'); assert.match(sys(extra), /נחתכה/);
    model([(b) => { n++; return { text: '', finish: 'MAX_TOKENS' }; }]);
    r = await chat(M1, 'ספרי לי הכול על העסק');
    assert.equal(r.mode, 'empty'); assert.equal(n, 2, 'לכל היותר קריאה נוספת אחת');
  });
  it('סבב בדיקה 1: כל 5 הסבבים נוצלו (המודל ממשיך לבקש כלים) – אין קריאה שישית מעבר לשמירה מראש', async () => {
    let n = 0;
    model([(b) => { n++; return { calls: [{ name: 'getProducts', args: { query: 'חלה' } }] }; }]);
    const r = await chat(M1, 'אילו חלות יש?');
    assert.equal(n, 5, 'בדיוק MAX_ROUNDS קריאות'); assert.equal(r.mode, 'empty');
  });
  it('תשובה ריקה בלי נתונים ובלי MAX_TOKENS – אין קריאה נוספת; טקסט שהגיע יחד עם קריאה לכלי נשמר כשאין תשובה אחרת', async () => {
    let n = 0;
    model([(b) => { n++; return { text: '' }; }]);
    let r = await chat(M1, 'שלום');
    assert.equal(r.mode, 'empty'); assert.equal(n, 1);
    model([{ text: 'הנה מוצרי האפייה: חלה מתוקה, עוגת שמרים, רוגלך.', calls: [{ name: 'getProducts', args: { category: 'מוצרי אפייה' } }] }, { text: '' }, { text: '' }]);
    r = await chat(M1, 'אילו מוצרי אפייה יש?');
    assert.equal(r.mode, 'ok', JSON.stringify(r)); assert.match(r.reply, /חלה מתוקה/);
  });
});

describe('יומן בקשות שגיטי לא ביצעה (sec_unmet) ותצוגה למנהל־על', () => {
  beforeEach(() => seed({ box: false }));
  const unmet = () => coll('sec_unmet');
  it('noFeature / refuseOffTopic / כלי שלא הוצע / תוספת כבויה – רשומה אחת לכל תור; תור רגיל – לא נכתב', async () => {
    model([{ text: 'שלום, במה אפשר לעזור?' }]);
    await chat(M1, 'שלום');
    assert.equal((await unmet()).length, 0, 'תור רגיל');
    model([{ calls: [{ name: 'noFeature', args: { what: 'הזמנת מונית' } }] }, { text: 'x' }]);
    await chat(M1, 'תזמיני לי מונית');
    let L = await unmet();
    assert.equal(L.length, 1);
    assert.deepEqual(L[0].why, ['noFeature']); assert.equal(L[0].text, 'תזמיני לי מונית'); assert.equal(L[0].biz, A); assert.equal(L[0].bizName, 'מאפיית בדיקה'); assert.equal(L[0].uid, M1); assert.equal(L[0].name, 'בעל העסק'); assert.equal(L[0].st, 'open');
    model([{ calls: [{ name: 'refuseOffTopic', args: {} }] }]);
    await chat(M1, 'מה דעתך על הבחירות?');
    model([{ calls: [{ name: 'searchMail', args: { query: 'x' } }] }, { text: 'x' }]); // כלי המייל לא מוצעים (אין תיבה)
    await chat(M1, 'תחפשי מייל');
    await prep((d) => d.doc('b/' + A).update({ features: { tasks: true, secretary: true, showLbl: false } })); // סבב 2: גם מסך המדבקות מוסתר – אין שום מקור מוצרים
    model([{ calls: [{ name: 'getProducts', args: {} }] }, { text: 'x' }]);
    await chat(M1, 'מה המוצרים שלי?');
    L = (await unmet()).sort((p, q) => p.t - q.t);
    assert.deepEqual(L.map((x) => x.why), [['noFeature'], ['offTopic'], ['toolDenied'], ['notAvail']]);
    assert.deepEqual(L[2].tools, ['searchMail']); assert.deepEqual(L[3].tools, ['getProducts']);
  });
  it('סבב בדיקה 1: כשל בכתיבה ל-sec_unmet – התשובה חוזרת כרגיל', async () => {
    const W = SEC.UNMET.write;
    SEC.UNMET.write = () => Promise.reject(Object.assign(new Error('boom'), { code: 'unavailable' }));
    try {
      model([{ calls: [{ name: 'noFeature', args: { what: 'מונית' } }] }, { text: 'x' }]);
      const r = await chat(M1, 'תזמיני לי מונית');
      assert.equal(r.ok, true); assert.ok(r.reply && r.id);
      SEC.UNMET.write = () => { throw new Error('sync boom'); };
      model([{ calls: [{ name: 'refuseOffTopic', args: {} }] }]);
      const r2 = await chat(M1, 'מה דעתך על הבחירות?');
      assert.equal(r2.ok, true); assert.equal(r2.mode, 'offTopic');
    } finally { SEC.UNMET.write = W; }
    assert.equal((await unmet()).length, 0);
    assert.ok(await lastMsg(M1), 'השיחה נשמרה');
  });
  it('תור עם מידע רגיש בהיסטוריה – לא נכתב', async () => {
    await seed({ box: false, sens: true });
    const SENS = require('../functions/lib/sec-sens');
    await put(`b/${A}/sec_chat/${M1}/m/h1`, { t: 1, role: 'a', text: '', sens: true, box: SENS.seal(process.env.SEC_SENS_KEY, A, `sec_chat/${M1}/m/h1`, { text: 'מידע רגיש' }) });
    model([{ calls: [{ name: 'noFeature', args: { what: 'משהו' } }] }, { text: 'x' }]);
    await chat(M1, 'תזמיני לי מונית');
    assert.equal((await unmet()).length, 0);
  });
  it('secAppQ unmet: מנהל רגיל – not-superadmin; מנהל־על – רשימה, סגירה, ורשומה ישנה מ-180 יום נמחקת', async () => {
    model([{ calls: [{ name: 'noFeature', args: { what: 'מונית' } }] }, { text: 'x' }]);
    await chat(M1, 'תזמיני לי מונית');
    await put('sec_unmet/old0000000001', { t: Date.now() - 181 * 864e5, biz: A, text: 'ישן', why: ['noFeature'], st: 'open' });
    assert.equal((await fn('secAppQ', M1, { op: 'unmet' })).reason, 'not-superadmin');
    let r = await fn('secAppQ', SUPER, { op: 'unmet' });
    assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.r.L.length, 1); assert.equal(r.r.L[0].text, 'תזמיני לי מונית');
    assert.equal(await get('sec_unmet/old0000000001'), null, 'ישן מ-180 יום – נמחק');
    assert.equal((await fn('secAppQ', M1, { op: 'unmetClose', id: r.r.L[0].id })).reason, 'not-superadmin');
    const cl = await fn('secAppQ', SUPER, { op: 'unmetClose', id: r.r.L[0].id });
    assert.equal(cl.r.item.st, 'closed');
    assert.equal((await fn('secAppQ', SUPER, { op: 'unmet' })).r.L.length, 0, 'פתוחות בלבד');
    assert.equal((await fn('secAppQ', SUPER, { op: 'unmet', st: 'all' })).r.L.length, 1);
  });
});

// 1.12.2026 (תקלה 1.12 21:40 UTC – "שירות ה-AI לא ענה בזמן"): פלט קטן למודל, שומר תקציב ותשובה קצרה אחרי חריגת זמן
describe('זמן תגובה: פלט קטן, שומר תקציב, ותשובה קצרה אחרי חריגת זמן', () => {
  let T0;
  before(() => { T0 = Object.assign({}, SEC.CHAT_T); });
  beforeEach(async () => { Object.assign(SEC.CHAT_T, T0); GM.state.delayMs = 0; await seed({ box: false }); });
  after(() => { Object.assign(SEC.CHAT_T, T0); GM.state.delayMs = 0; });
  const secReqs = () => GM.state.requests.filter((r) => r.kind === 'sec' && !JSON.stringify(r.body.systemInstruction).includes('MAIL-IN'));
  const many = async (n) => prep(async (d) => { const b = d.batch(); for (let i = 0; i < n; i++) b.set(d.doc(`b/${A}/prod/m${String(i).padStart(3, '0')}`), { name: 'עוגיה ' + i, price: 5, cat: 'c2', on: true }); await b.commit(); });
  it('getProducts מחזיר למודל ספירה, קטגוריות ו-20 בלבד; makeProductList – כל הרשימה בקובץ', async () => {
    await many(70);
    const R = {};
    model([{ calls: [{ name: 'getProducts', args: { category: 'מוצרי אפייה' } }] },
      (b) => { R.get = resp(b, 'getProducts'); return { calls: [{ name: 'makeProductList', args: { category: 'מוצרי אפייה' } }] }; },
      (b) => { R.list = resp(b, 'makeProductList'); return { text: 'נמצאו 73 מוצרים, הכנתי קובץ.' }; }]);
    const r = await chat(M1, 'רשימת מוצרי אפייה');
    assert.equal(r.mode, 'ok');
    assert.equal(R.get.found, 73); assert.equal(R.get.items.length, 20); assert.equal(R.get.moreNames, undefined);
    assert.ok(R.get.categoriesIncluded.length >= 2);
    assert.ok(Buffer.byteLength(JSON.stringify(R.get)) < 6000, 'פלט קטן: ' + Buffer.byteLength(JSON.stringify(R.get)));
    assert.equal(R.list.products, 73);
  });
  it('חריגת זמן בסבב שאחרי הכלים → תשובה קצרה במודל המהיר, בלי כלים, עם תוצאות מקוצרות; לא נכשל', async () => {
    Object.assign(SEC.CHAT_T, { call: 800, fallback: 5000 });
    let k = 0;
    GM.state.sec = (body) => {
      const si = body.systemInstruction.parts[0].text;
      if (si.startsWith('SEC-CHAT-V1 MAIL-IN')) return { text: 'x' };
      k++;
      if (k === 1) { GM.state.delayMs = 2000; return { calls: [{ name: 'getProducts', args: { category: 'מוצרי אפייה' } }] }; } // הבקשה הבאה תתעכב
      GM.state.delayMs = 0;
      if (k === 2) return { calls: [{ name: 'getProducts', args: {} }] }; // מגיע אחרי שהזמן נגמר – לא נקרא
      return { text: 'נמצאו 3 מוצרי אפייה.' };
    };
    const r = await chat(M1, 'רשימת מוצרי אפייה', true);
    assert.equal(r.mode, 'ok', JSON.stringify(r)); assert.match(r.reply, /נמצאו 3/);
    const L = secReqs();
    assert.equal(L.length, 3);
    assert.match(L[0].model, /pro/, 'חשבי לעומק'); assert.match(L[2].model, /flash/, 'התשובה הקצרה – במודל המהיר');
    assert.equal(L[2].body.toolConfig.functionCallingConfig.mode, 'NONE');
    assert.match(L[2].body.systemInstruction.parts[0].text, /עני עכשיו במילים, בקצרה/);
  });
  it('חריגת זמן לפני שהכלים החזירו נתונים – השגיאה כמו קודם (deadline-exceeded, ai-timeout); השמירה מראש מוחזרת', async () => {
    Object.assign(SEC.CHAT_T, { call: 600 });
    GM.state.delayMs = 1500;
    GM.state.sec = () => ({ text: 'מאוחר' });
    const r = await fn('secChat', M1, { text: 'שלום' });
    GM.state.delayMs = 0;
    assert.equal(r.ok, false); assert.equal(r.code, 'deadline-exceeded'); assert.equal(r.reason, 'ai-timeout');
  });
  it('שומר תקציב: אחרי budget – לא עוד סבב כלים; תשובה קצרה אחת ממה שנאסף', async () => {
    Object.assign(SEC.CHAT_T, { budget: 0 });
    let k = 0;
    GM.state.sec = (body) => {
      const si = body.systemInstruction.parts[0].text;
      if (si.startsWith('SEC-CHAT-V1 MAIL-IN')) return { text: 'x' };
      k++;
      return k === 1 ? { calls: [{ name: 'getProducts', args: { category: 'מוצרי אפייה' } }] } : { text: 'יש 3 מוצרים.' };
    };
    const r = await chat(M1, 'כמה מוצרי אפייה יש?');
    assert.equal(r.mode, 'ok'); assert.match(r.reply, /יש 3/);
    const L = secReqs();
    assert.equal(L.length, 2);
    assert.equal(L[1].body.toolConfig.functionCallingConfig.mode, 'NONE');
  });
  it('compactData: רשימות עד 10, מחרוזות עד 300, עומק 3', () => {
    const c = SEC.compactData({ a: 'x'.repeat(500), L: Array.from({ length: 25 }, (_, i) => ({ n: i, d: { e: { f: 1 } } })) }, 0);
    assert.equal(c.a.length, 300); assert.equal(c.L.length, 11); assert.match(c.L[10], /ועוד 15/); assert.equal(c.L[0].d, '{…}');
  });
});
