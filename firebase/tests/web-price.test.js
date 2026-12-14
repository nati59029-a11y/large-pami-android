'use strict';
// מחיר לאתר החנות (7.12.2026, יישור האתר – שלב א1): setWebPrice → prod/{id}/p/web + priceLog k:'w'. חלק מ-test:multibiz:1. כל הנתונים מומצאים.
//   - הרשאות: רק מנהל משנה; עובד עם הזמנות – permission-denied (רואה לפי החוקים); עובד בלי הזמנות ומנהל של עסק אחר – לא רואים; אף אחד לא כותב ישירות.
//   - קלט: 0 / שלילי / טקסט / חסר / שדה זר – נדחים. null – חזרה למחיר החנות (webPrice מחזיר את מחיר הסניף).
//   - הדריסה שורדת saveProduct, importProducts, סנכרון כספית (ב-caspit.test.js), ומחיקת מלאי + שחזור (מגובה ומוחזר יחד עם המוצר).
//   - לא משפיעה על דף ההזמנה בקישור (ordWeb). עובד גם במצב legacy (לארג' פעמי בשורש).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-wp1', B = 'biz-wp2';
const MGR = 'wp_mgr', M2 = 'wp_m2', E1 = 'wp_e1', NOORD = 'wp_no', LM = 'wp_lmgr', LE = 'wp_le';
const FN = path.join(H.ROOT, 'functions');
let FX, env, adm, WP, W; let n = 0;
async function call(name, uid, data) {
  FX = FX || require('../functions/index.js');
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
const ok = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; };
const rid = () => 'req' + Date.now().toString(36) + (n++) + 'wp';
const db = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
const get = async (p) => { const s = await adm().doc(p).get(); return s.exists ? s.data() : null; };
const logs = async (pre, pid) => (await adm().collection(pre + 'priceLog').where('prod', '==', pid).get()).docs.map((d) => d.data()).filter((x) => x.k === 'w').sort((a, z) => a.at - z.at);
const BIZ = (id) => ({ name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true }, brand: { name: 'חנות' },
  org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }], banks: [], cards: [] } });
function fakeRes() { return { code: 0, headers: {}, body: '', j: null, headersSent: false, status(c) { this.code = c; return this; }, set(h) { Object.assign(this.headers, h); return this; }, send(b) { this.body = String(b); this.headersSent = true; return this; }, json(o) { this.j = o; this.headersSent = true; return this; } }; }

async function seed() {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const d = c.firestore(); const b = d.batch();
    for (const [biz, m] of [[A, MGR], [B, M2]]) {
      b.set(d.doc('b/' + biz), BIZ(biz));
      b.set(d.doc(`b/${biz}/admins/${m}`), { email: m + '@x.invalid' });
      b.set(d.doc(`b/${biz}/staff/${m}`), { name: m, role: 'manager', active: true });
      b.set(d.doc('users/' + m), { bizId: biz, role: 'admin', active: true, bizStatus: 'active', email: m + '@x.invalid', createdAt: 1 });
    }
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true, perms: { ord: true } });
    b.set(d.doc('users/' + E1), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: E1 + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/staff/${NOORD}`), { name: NOORD, role: 'employee', active: true, perms: { ord: false } });
    b.set(d.doc('users/' + NOORD), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: NOORD + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/cat/c1`), { name: 'עוגות', ord: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, bp: { br1: 12 }, barcode: '7290000000011', on: true, q: { br1: 5 }, cat: 'c1' });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    b.set(d.doc(`b/${A}/ordcfg/main`), { web: { on: true } });
    // לארג' פעמי במצב legacy: חברים בשורש, בלי users ובלי b/largpeami
    b.set(d.doc('admins/' + LM), { email: LM + '@x.invalid' });
    b.set(d.doc('staff/' + LM), { name: LM, role: 'manager', active: true });
    b.set(d.doc('staff/' + LE), { name: LE, role: 'employee', active: true, perms: { ord: true } });
    b.set(d.doc('prod/pL'), { name: 'לחם', price: 8, on: true, q: { _: 3 } });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || H.PROJECT_ID;
  adm = () => require(require.resolve('firebase-admin/firestore', { paths: [FN] })).getFirestore();
  require('../functions/index.js');
  WP = require('../functions/web-price')._core;
  W = require('../functions/ord-web')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('מחיר לאתר (setWebPrice, א1)', () => {
  it('מנהל קובע מחיר; נרשם ביומן (priceLog k:w); אותו מחיר שוב – בלי כתיבה; עיגול לאגורות', async () => {
    const r = await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    assert.deepEqual([r.price, r.same], [15, false]);
    const pw = await get(`b/${A}/prod/pA/p/web`);
    assert.deepEqual([pw.price, pw.by, typeof pw.at], [15, MGR, 'number']);
    assert.equal((await ok('setWebPrice', MGR, { pid: 'pA', price: 15 })).same, true);
    assert.equal((await ok('setWebPrice', MGR, { pid: 'pA', price: 12.345 })).price, 12.35);
    assert.deepEqual((await logs(`b/${A}/`, 'pA')).map((x) => [x.old, x.new, x.src, x.by]), [[null, 15, 'app', MGR], [15, 12.35, 'app', MGR]]);
    const h = await ok('cxHist', MGR, { pid: 'pA' }); // מוצג בהיסטוריית המחיר הקיימת
    assert.ok(h.log.some((x) => x.k === 'w' && x.new === 12.35));
    assert.equal((await get(`b/${A}/prod/pA`)).price, 10, 'מחיר החנות לא השתנה');
  });

  it('עובד עם הזמנות – permission-denied; עובד בלי הזמנות / בלי התחברות – נחסמים; מנהל של עסק אחר – המוצר לא נמצא', async () => {
    const e = await call('setWebPrice', E1, { pid: 'pA', price: 15 });
    assert.deepEqual([e.status, e.reason], ['permission-denied', 'manager-only']);
    assert.equal((await call('setWebPrice', NOORD, { pid: 'pA', price: 15 })).status, 'permission-denied');
    assert.equal((await call('setWebPrice', null, { pid: 'pA', price: 15 })).status, 'unauthenticated');
    assert.equal((await call('setWebPrice', M2, { pid: 'pA', price: 15 })).reason, 'no-prod');
    assert.equal(await get(`b/${A}/prod/pA/p/web`), null);
    assert.equal(await get(`b/${B}/prod/pA/p/web`), null);
  });

  it('קלט: 0, שלילי, טקסט, חסר, שדה זר, מוצר לא קיים – נדחים', async () => {
    for (const price of [0, -5, '12', 'abc', true, {}, 1000001]) {
      const r = await call('setWebPrice', MGR, { pid: 'pA', price });
      assert.deepEqual([r.status, r.reason], ['invalid-argument', 'bad-price'], JSON.stringify(price));
    }
    assert.equal((await call('setWebPrice', MGR, { pid: 'pA' })).reason, 'bad-price');
    assert.equal((await call('setWebPrice', MGR, { pid: 'pA', price: 5, by: 'x' })).reason, 'bad-field');
    assert.equal((await call('setWebPrice', MGR, { pid: '../x', price: 5 })).reason, 'bad-id');
    assert.equal((await call('setWebPrice', MGR, { pid: 'nope', price: 5 })).reason, 'no-prod');
    assert.equal(await get(`b/${A}/prod/pA/p/web`), null);
    assert.equal((await logs(`b/${A}/`, 'pA')).length, 0);
  });

  it('null מחזיר למחיר החנות: webPrice = מחיר הסניף הקבוע (כמו דף הקישור)', async () => {
    const biz = await require('../functions/lib/tenant').loadBiz(A);
    const br = await WP.webBr(biz);
    assert.equal(br, 'br1');
    const p = await get(`b/${A}/prod/pA`);
    await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    assert.equal(WP.webPrice(p, await get(`b/${A}/prod/pA/p/web`), br), 15);
    const r = await ok('setWebPrice', MGR, { pid: 'pA', price: null });
    assert.equal(r.price, null);
    const pw = await get(`b/${A}/prod/pA/p/web`);
    assert.equal(pw.price, null);
    assert.equal(WP.webPrice(p, pw, br), 12);
    assert.equal(WP.webPrice(p, null, br), 12);
    assert.equal(WP.webPrice(p, null, 'br2'), 10);
    assert.deepEqual((await logs(`b/${A}/`, 'pA')).map((x) => [x.old, x.new]), [[null, 15], [15, null]]);
    assert.equal((await ok('setWebPrice', MGR, { pid: 'pA', price: null })).same, true);
  });

  it('החוקים: עובד עם הזמנות ומנהל רואים p/web; עובד בלי הזמנות ומנהל של עסק אחר – לא; אף אחד לא כותב ישירות', async () => {
    await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    const ref = `b/${A}/prod/pA/p/web`;
    await assertSucceeds(db(E1).doc(ref).get());
    await assertSucceeds(db(MGR).doc(ref).get());
    await assertFails(db(NOORD).doc(ref).get());
    await assertFails(db(M2).doc(ref).get());
    await assertFails(db(E1).doc(ref).set({ price: 1, by: E1, at: 1 }));
    await assertFails(db(MGR).doc(ref).set({ price: 1, by: MGR, at: 1 }));
    await assertFails(db(E1).doc(`b/${A}/prod/pA/p/ws`).get()); // סיטונאי עדיין סגור לעובד
  });

  it('הדריסה שורדת saveProduct ו-importProducts (שינוי מחיר החנות לא נוגע בה)', async () => {
    await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    await ok('saveProduct', MGR, { id: 'pA', name: 'עוגה', price: 11, barcode: '7290000000011', cost: 5 });
    assert.equal((await get(`b/${A}/prod/pA`)).price, 11);
    assert.equal((await get(`b/${A}/prod/pA/p/web`)).price, 15);
    const im = await ok('importProducts', MGR, { reqId: rid(), rows: [{ name: 'עוגה', price: 13, barcode: '7290000000011', wp: 9, cost: 6 }] });
    assert.equal(im.updated, 1);
    assert.equal((await get(`b/${A}/prod/pA`)).price, 13);
    assert.equal((await get(`b/${A}/prod/pA/p/web`)).price, 15);
    assert.equal((await get(`b/${A}/prod/pA/p/web`)).by, MGR);
  });

  it('מחיקת כל המלאי מגבה את הדריסה עם המוצר; שחזור מחזיר אותה', async () => {
    await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    const w1 = await ok('wipeStock', MGR, { reqId: rid(), confirm: 'מחק' });
    assert.equal(w1.n, 1);
    assert.equal(await get(`b/${A}/prod/pA/p/web`), null);
    const rs = await ok('restoreStock', MGR, { reqId: rid() });
    assert.equal(rs.n, 1);
    assert.deepEqual([(await get(`b/${A}/prod/pA/p/web`)).price, (await get(`b/${A}/prod/pA/p/cost`)).cost], [15, 4]);
  });

  it('דף ההזמנה בקישור (ordWeb) לא מושפע מהדריסה – ממשיך במחיר הסניף', async () => {
    await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    const res = fakeRes();
    W.hits.clear();
    await W.handle({ method: 'POST', query: { b: A }, body: { op: 'cat' }, ip: '10.9.9.9', headers: {}, rawBody: Buffer.from('{"op":"cat"}') }, res, Date.now());
    const it0 = res.j && res.j.items && res.j.items.find((x) => x.id === 'pA');
    assert.ok(it0, JSON.stringify(res.j || res.body).slice(0, 300));
    assert.equal(it0.p, 12);
  });

  it('legacy (לארג\' פעמי בשורש): מנהל כותב ל-prod/{id}/p/web בשורש; עובד עם הזמנות רואה ולא משנה', async () => {
    const r = await ok('setWebPrice', LM, { pid: 'pL', price: 9.5 });
    assert.equal(r.price, 9.5);
    assert.equal((await get('prod/pL/p/web')).price, 9.5);
    assert.equal((await logs('', 'pL')).length, 1);
    assert.equal((await call('setWebPrice', LE, { pid: 'pL', price: 7 })).reason, 'manager-only');
    await assertSucceeds(db(LE).doc('prod/pL/p/web').get());
    await assertFails(db(LE).doc('prod/pL/p/web').set({ price: 1 }));
  });
});
