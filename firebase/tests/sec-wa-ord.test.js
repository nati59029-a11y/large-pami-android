'use strict';
// הזמנה מהודעת ווטסאפ (7.12.2026, feature/wa-orders): doSec (secretary-wa.js) → waOrd (secretary-google.js) → ordCreateFromSec → createCore.
// בתוך התהליך מול אמולטור Firestore, מודל מדומה (o.ai), בלי פנייה לרשת.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-swo', PN = '777000555';
const CUST_WA = '972541234567', NEW_WA = '972549999999', TWO_WA = '972548888888';
let env, WA, W;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
let AI_ARGS = null;
const fakeAi = async () => ({ text: '', calls: [{ name: 'prepareReplyDraft', args: AI_ARGS }], usage: { in: 100, out: 20 } });
let n = 0;
async function msg(from, text, name) {
  const wamid = 'wamid.WO' + (++n), id = W.msgId(wamid), now = Date.now();
  await prep(async (d) => {
    await d.doc(`b/${A}/sec_in/${id}`).set({ wamid, ch: 'wa', from, pnid: PN, name: name || 'רינה', t: now, rt: now, type: 'text', text, own: 'sec', st: 'new', flags: [], tf: now });
    await d.doc(`b/${A}/sec_snd/${from}`).set({ wa: from, lastIn: now, n: 1 }, { merge: true });
  });
  const r = await WA.work(A, id, { now, send: async () => ({ wamid: 'x' }), ai: fakeAi, token: 'tok' });
  return { id, r };
}
const ORDER = (lines) => ({ text: 'קיבלנו את ההזמנה, נעדכן בהמשך.', cls: 'order', order: { lines } });

async function seed(o) {
  const opt = o || {};
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('b/' + A), { name: 'ס', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: Object.assign({ secretary: true, orders: true }, opt.f || {}),
      org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: true, pay: {}, mgr: {} });
    b.set(d.doc(`b/${A}/sec_cfg/wa`), Object.assign({ pnid: PN, num: '97230000005', mgr: {} }, opt.stop ? { stop: { on: true } } : {}));
    b.set(d.doc('sec_route/' + PN), { biz: A, mgr: {} });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגת גבינה', price: 89, on: true, q: { br1: 10 } });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם מחמצת', price: 20, on: true, q: { br1: 10 } });
    b.set(d.doc(`b/${A}/cust/c1`), { name: 'יוסי', phone: '0541234567' });
    b.set(d.doc(`b/${A}/cust/c2`), { name: 'א', phone: '0548888888' });
    b.set(d.doc(`b/${A}/cust/c3`), { name: 'ב', phone: '0548888888' });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  WA = require('../functions/secretary-wa')._core;
  W = require('../functions/lib/sec-wa');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('הזמנה מהודעת ווטסאפ', () => {
  it('לקוח קיים: הזמנה "חדשה", src wa, מקושרת, כל השורות "לבדיקה"; שורה שלא זוהתה – בהערה; טיוטת התשובה נשמרת כרגיל', async () => {
    AI_ARGS = ORDER([{ txt: 'עוגת גבינה', qty: 2 }, { txt: 'לחם מחמצת', qty: 1 }, { txt: 'פיצה משפחתית', qty: 1 }]);
    const { id, r } = await msg(CUST_WA, 'אפשר 2 עוגות גבינה, לחם מחמצת ופיצה משפחתית?');
    assert.equal(r.wo.ordered, true, JSON.stringify(r.wo));
    const L = await coll(`b/${A}/ord`);
    assert.equal(L.length, 1);
    const d = L[0];
    assert.equal(d.status, 'new'); assert.equal(d.src, 'wa'); assert.deepEqual(d.sec, { in: id, ch: 'wa' });
    assert.equal(d.custId, 'c1'); assert.equal(d.cust.phone, '0541234567');
    assert.deepEqual([...d.chk].sort(), ['pA', 'pB']);
    assert.equal(d.total, 198);
    assert.match(d.note, /לבירור: פיצה משפחתית × 1/);
    const so = await get(`b/${A}/sec_ord/${id}`);
    assert.equal(so.ch, 'wa'); assert.equal(so.ordId, d.id); assert.equal(so.st, 'ordered');
    assert.ok(await get(`b/${A}/sec_draft/${id}`), 'טיוטת התשובה');
    assert.equal((await get(`b/${A}/prod/pA`)).r.br1, 2, 'מלאי שמור');
  });

  it('לקוח חדש – נוצרת עם השם מווטסאפ והטלפון של השולח; עיבוד חוזר – הזמנה אחת', async () => {
    AI_ARGS = ORDER([{ txt: 'לחם מחמצת', qty: 3 }]);
    const { id } = await msg(NEW_WA, 'שלושה לחמים בבקשה', 'משה');
    const d = (await coll(`b/${A}/ord`))[0];
    assert.equal(d.custId, undefined); assert.equal(d.cust.name, 'משה'); assert.equal(d.cust.phone, '0549999999');
    const r2 = await require('../functions/lib/tenant').runInBiz({ bizId: A, prefix: 'b/' + A + '/', biz: await require('../functions/lib/tenant').loadBiz(A) },
      () => require('../functions/secretary-google')._core.waOrd(require('../functions/lib/tenant').tdb(), id, { from: NEW_WA, name: 'משה' }, { lines: [{ txt: 'לחם מחמצת', qty: 3 }] }, Date.now()));
    assert.equal(r2.skip, 'exists');
    assert.equal((await coll(`b/${A}/ord`)).length, 1);
  });

  it('לא נוצרת הזמנה: שני לקוחות עם אותו טלפון / אף מוצר לא זוהה / "עצור הכל" / בלי תוספת הזמנות / לא בקשת הזמנה', async () => {
    AI_ARGS = ORDER([{ txt: 'עוגת גבינה', qty: 1 }]);
    const a = await msg(TWO_WA, 'עוגה');
    assert.equal(a.r.wo.ordered, false); assert.equal(a.r.wo.why, 'cust');
    assert.equal((await get(`b/${A}/sec_ord/${a.id}`)).st, 'mgr');
    AI_ARGS = ORDER([{ txt: 'פיצה', qty: 1 }]);
    assert.equal((await msg(CUST_WA, 'פיצה')).r.wo.why, 'none');
    await seed({ stop: true });
    AI_ARGS = ORDER([{ txt: 'עוגת גבינה', qty: 1 }]);
    assert.equal((await msg(CUST_WA, 'עוגה')).r.wo.why, 'stop');
    await seed({ f: { orders: false } });
    assert.equal((await msg(CUST_WA, 'עוגה')).r.wo.skip, 'off');
    await seed();
    AI_ARGS = { text: 'שלום', cls: 'hours', order: { lines: [{ txt: 'עוגת גבינה', qty: 1 }] } };
    assert.equal((await msg(CUST_WA, 'מתי פתוח?')).r.wo, null);
    assert.equal((await coll(`b/${A}/ord`)).length, 0);
  });
});
