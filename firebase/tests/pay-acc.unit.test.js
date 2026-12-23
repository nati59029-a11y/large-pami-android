'use strict';
// payAcc / payAccTick (functions/payroll-acc.js, 24.12.2026). בלי אמולטור ובלי רשת: Firestore בזיכרון, מייל והתראות מדומים.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const FF = require('./fake-fs');
process.env.FUNCTIONS_EMULATOR = 'true'; process.env.GCLOUD_PROJECT = 'demo-largpeami';
let F = FF.make();
const stub = (m, k, v) => { const p = require.resolve(m, { paths: [path.join(__dirname, '../functions')] }), real = require(p); require.cache[p].exports = new Proxy(real, { get: (t, x) => (x === k ? v : t[x]) }); };
stub('firebase-admin/firestore', 'getFirestore', () => new Proxy({}, { get: (t, k) => F[k] }));
const P = require('../functions/payroll-acc.js')._core;
const DEC = Date.parse('2026-12-24T10:00:00+02:00'), JAN = Date.parse('2027-01-01T10:00:00+02:00');
const PDF = Buffer.from('%PDF-1.4 x').toString('base64');
let mails, fail;
const mail = { secrets: () => ({ user: 'u@x.example', pass: 'abcdabcdabcdabcd' }), smtp: () => ({ host: 'smtp.gmail.com', port: '465', from: '' }), transport: () => ({ sendMail: async (m) => { if (fail) throw new Error('x'); mails.push(m); } }) };
const call = async (uid, data, now) => { try { return await P.call({ now: now || JAN, mail })({ auth: { uid, token: { email: uid + '@x.example' } }, data }); } catch (e) { if (!e.details) throw e; return { err: e.details.reason }; } };
const send = (o, uid, now) => call(uid || 'm1', Object.assign({ op: 'send', m: '2026-12', b64: PDF, n: 2, auto: true, rid: 'rid-1' }, o), now);
const set = (o, now) => call('m1', Object.assign({ op: 'set', to: 'Acc@Books.example', day: 1, auto: true, dev: 'dev-1' }, o), now || DEC);
beforeEach(async () => { F = FF.make(); mails = []; fail = 0; const s = (p, v) => F.doc(p).set(v);
  for (const b of ['biza', 'bizb']) await s('b/' + b, { status: 'active', dataRoot: 'b', name: 'עסק ' + b, features: { tasks: true } });
  for (const [u, b, r] of [['m1', 'biza', 'admin'], ['e1', 'biza', 'worker'], ['mb', 'bizb', 'admin']]) { await s('users/' + u, { bizId: b, role: r, active: true }); await s('b/' + b + '/' + (r === 'admin' ? 'admins/' : 'staff/') + u, { name: u, active: true }); } });

describe('payAcc', () => {
  it('עובד נדחה, קלט לא תקין נדחה, עסק אחר לא רואה', async () => {
    for (const op of ['get', 'set', 'send']) assert.equal((await call('e1', { op })).err, 'not-manager');
    assert.equal((await set({ to: 'x' })).err, 'bad-input'); assert.equal((await set({ day: 16 })).err, 'bad-input'); assert.equal((await set({ zz: 1 })).err, 'bad-input');
    await set(); assert.equal((await call('mb', { op: 'get' })).cfg.to, '');
  });
  it('אוטומטי: נשלח פעם אחת לכתובת השמורה; חודש שלפני ההפעלה והחודש הנוכחי – לא', async () => {
    assert.equal((await send()).err, 'no-to'); const c = await set(); assert.equal(c.cfg.from, '2026-12'); assert.equal(c.cfg.to, 'acc@books.example');
    assert.equal((await send({ m: '2026-11' })).err, 'dev'); assert.equal((await send({ m: '2027-01' })).err, 'dev');
    const r = await send(); assert.equal(r.ok, true); assert.equal(r.sent['2026-12'].auto, true); assert.equal((await send({ rid: 'rid-2' })).dup, true); assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'acc@books.example'); assert.match(mails[0].subject, /דצמבר 2026/); assert.equal(mails[0].attachments.length, 1);
  });
  it('שתי שליחות במקביל – מייל אחד', async () => { await set(); await Promise.all([send(), send({ rid: 'rid-2' })]); assert.equal(mails.length, 1); });
  it('ידני: אפשר שוב, אותו rid – לא פעמיים; כישלון לא מסומן כנשלח ומשתחרר', async () => {
    await set(); fail = 1; assert.equal((await send()).err, 'mail-send'); assert.deepEqual((await call('m1', { op: 'get' })).sent, {}); fail = 0;
    await send(); await send({ auto: false, rid: 'rid-3' }); await send({ auto: false, rid: 'rid-3' }); assert.equal(mails.length, 2);
  });
  it('קובץ שאינו PDF, או נמען בבקשה – נדחים', async () => { await set(); assert.equal((await send({ b64: Buffer.from('hello world').toString('base64') })).err, 'bad-pdf'); assert.equal((await send({ to: 'x@x.example' })).err, 'bad-input'); assert.equal(mails.length, 0); });
  it('נשמר רק מה שצריך: בלי הקובץ', async () => { await set(); await send(); const d = (await F.doc('b/biza/paycfg/acc').get()).data(); assert.ok(!JSON.stringify(d).includes(PDF)); });
});
describe('payAccTick', () => {
  const pushes = [], tick = async (t) => { pushes.length = 0; await P.runTick({ now: Date.parse(t), bizzes: [{ bizId: 'biza', status: 'active', dataRoot: 'b' }], send: async (toks, msg) => { pushes.push(msg); return toks.map((x) => ({ ok: true, token: x })); } }); return (await F.doc('b/biza/paycfg/acc').get()).data(); };
  it('פעם אחת לחודש מהיום שנבחר, לא בשבת, ולא על חודש שלפני ההגדרה', async () => {
    await set(); assert.equal((await tick('2026-12-25T09:00:00+02:00')).rem, undefined);
    assert.equal((await tick('2027-01-01T09:00:00+02:00')).rem, '2026-12'); assert.equal((await tick('2027-02-01T09:00:00+02:00')).rem, '2027-01');
    F = F; await F.doc('b/biza/paycfg/acc').set({ to: 'a@b.example', day: 2, auto: true, since: '2026-12' }); assert.equal((await tick('2027-01-02T09:00:00+02:00')).rem, undefined, 'שבת'); assert.equal((await tick('2027-01-03T09:00:00+02:00')).rem, '2026-12');
    await F.doc('b/biza/paycfg/acc').set({ to: 'a@b.example', day: 1, since: '2027-01' }); assert.equal((await tick('2027-01-01T09:00:00+02:00')).rem, undefined);
  });
});
