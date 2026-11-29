'use strict';
// המזכירה ממלאת טפסים – שלב 2 (29.11.2026): secretary-th.js fileSend – PDF מצורף כתשובה באותו שרשור Gmail.
// בלי אמולטור: Firestore מדומה בזיכרון (רק מה ש-fileSend משתמש בו) ולקוח Gmail מדומה (_t.gmail). חלק מ-test:multibiz.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const TH = require(path.join(__dirname, '..', 'functions', 'secretary-th.js'));

function fakeDb(init) {
  const data = new Map(Object.entries(init || {}).map(([k, v]) => [k, JSON.parse(JSON.stringify(v))]));
  let auto = 0;
  const snap = (p) => ({ exists: data.has(p), id: p.split('/').pop(), data: () => (data.has(p) ? JSON.parse(JSON.stringify(data.get(p))) : undefined), get: (k) => (data.has(p) ? data.get(p)[k] : undefined) });
  const merge = (p, v) => data.set(p, Object.assign({}, data.get(p) || {}, v));
  const ref = (p) => ({ id: p.split('/').pop(), path: p, get: async () => snap(p), set: async (v, o) => (o && o.merge ? merge(p, v) : data.set(p, v)), update: async (v) => { if (!data.has(p)) throw new Error('no doc ' + p); merge(p, v); } });
  const db = {
    data,
    doc: ref,
    collection: (c) => ({ doc: (id) => ref(c + '/' + (id || 'auto' + ++auto)) }),
    runTransaction: async (fn) => fn({ get: async (r) => snap(r.path), set: (r, v, o) => (o && o.merge ? merge(r.path, v) : data.set(r.path, v)), update: (r, v) => merge(r.path, v) }),
    batch: () => { const ops = []; return { set: (r, v, o) => ops.push(() => (o && o.merge ? merge(r.path, v) : data.set(r.path, v))), update: (r, v) => ops.push(() => merge(r.path, v)), commit: async () => ops.forEach((f) => f()) }; },
  };
  return db;
}
const dec = (raw) => Buffer.from(raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 1), Buffer.from('\n%%EOF')]);
const WHO = { uid: 'mgr1', bizId: 'b1' };
const ID = 'gm_abc123';
const base = () => ({ 'sec_form/gm_abc123': { in: ID, st: 'ready', ver: 1 }, 'sec_in/gm_abc123': { box: 'bx1', from: 'yossi@cust.example', subj: 'טופס הצטרפות', mid: '<m1@cust.example>', thr: 'thr9' } });
const O = (x) => Object.assign({ id: ID, sid: 'th1s3form0001', to: 'yossi@cust.example', allow: ['yossi@cust.example'], text: 'שלום, מצורף הטופס הממולא.', fn: 'טופס הצטרפות.pdf', buf: PDF }, x || {});
let sent;
beforeEach(() => { sent = []; TH._t.gmail = { send: async (raw, thr) => { sent.push({ raw, thr }); return { id: 'g' + sent.length }; } }; });
const reason = (why) => (e) => e && e.details && e.details.reason === why;

describe('fileSend: PDF מצורף בשרשור', () => {
  it('נשלח פעם אחת לשרשור הנכון, עם In-Reply-To ונושא Re:, הטופס מסומן sent והמייל replied; לחיצה כפולה (אותו sid) – בלי שליחה נוספת', async () => {
    const db = fakeDb(base());
    const r = await TH.fileSend(WHO, db, O(), 1000);
    assert.deepEqual(r, { sent: true, gmid: 'g1' });
    assert.equal(sent.length, 1); assert.equal(sent[0].thr, 'thr9');
    const raw = dec(sent[0].raw);
    assert.match(raw, /^To: yossi@cust\.example$/m); assert.match(raw, /^In-Reply-To: <m1@cust\.example>$/m); assert.match(raw, /multipart\/mixed/); assert.match(raw, /application\/pdf/);
    assert.match(raw, /^Subject: =\?UTF-8\?B\?/m);
    const f = db.data.get('sec_form/' + ID);
    assert.equal(f.st, 'sent'); assert.equal(f.done.gmid, 'g1'); assert.equal(f.done.sid, 'th1s3form0001');
    assert.equal(db.data.get('sec_in/' + ID).st, 'replied');
    assert.equal(db.data.get('sec_cfg/mail_use').odn, 1);
    assert.ok([...db.data.entries()].some(([k, v]) => k.startsWith('sec_log/') && v.act === 'formSend' && !JSON.stringify(v).includes('יוסי')));
    assert.deepEqual(await TH.fileSend(WHO, db, O(), 2000), { sent: true, already: true });
    await assert.rejects(TH.fileSend(WHO, db, O({ sid: 'th2s3form0002' }), 3000), reason('replied'));
    assert.equal(sent.length, 1);
  });
  it('יעד רק מהרשימה המותרת (לא מתוך הטופס / המייל); "עצור הכל" עוצר; טופס לא מוכן – לא נשלח', async () => {
    let db = fakeDb(base());
    await assert.rejects(TH.fileSend(WHO, db, O({ to: 'evil@x.example' }), 1000), reason('bad-to'));
    await assert.rejects(TH.fileSend(WHO, db, O({ allow: undefined }), 1000), reason('bad-to'));
    db = fakeDb(Object.assign(base(), { 'sec_cfg/wa': { stop: { on: true } } }));
    await assert.rejects(TH.fileSend(WHO, db, O(), 1000), reason('stop'));
    db = fakeDb(Object.assign(base(), { 'sec_form/gm_abc123': { st: 'ask' } }));
    await assert.rejects(TH.fileSend(WHO, db, O(), 1000), reason('not-ready'));
    db = fakeDb({ 'sec_in/gm_abc123': base()['sec_in/gm_abc123'] });
    await assert.rejects(TH.fileSend(WHO, db, O(), 1000), reason('not-found'));
    await assert.rejects(TH.fileSend(WHO, fakeDb(base()), O({ text: '' }), 1000), reason('bad-text'));
    await assert.rejects(TH.fileSend(WHO, fakeDb(base()), O({ sid: 'x' }), 1000), reason('bad-input'));
    assert.equal(sent.length, 0);
  });
  it('קובץ לא תקין נדחה לפני הסימון ולפני המונה; כשל Gmail → fail ואפשר לנסות שוב; שליחה שנתקעה → maybe-sent', async () => {
    let db = fakeDb(base());
    await assert.rejects(TH.fileSend(WHO, db, O({ buf: 'x' }), 1000), reason('bad-att'));
    assert.equal(db.data.get('sec_form/' + ID).st, 'ready'); assert.ok(!db.data.has('sec_cfg/mail_use'));
    TH._t.gmail = { send: async () => { throw new Error('boom'); } };
    await assert.rejects(TH.fileSend(WHO, db, O(), 1000), reason('google-error'));
    assert.equal(db.data.get('sec_form/' + ID).st, 'fail');
    TH._t.gmail = { send: async () => ({ id: 'g7' }) };
    assert.deepEqual(await TH.fileSend(WHO, db, O(), 2000), { sent: true, gmid: 'g7' });
    db = fakeDb(Object.assign(base(), { 'sec_form/gm_abc123': { st: 'sending', sid: 'th1s3form0001', sAt: 1000, sBy: 'mgr1' } }));
    await assert.rejects(TH.fileSend(WHO, db, O(), 1000 + 5000), reason('in-progress'));
    await assert.rejects(TH.fileSend(WHO, db, O(), 1000 + 60 * 60000), reason('maybe-sent'));
  });
});
