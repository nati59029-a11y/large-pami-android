'use strict';
// סנכרון קטלוג האתר (8.12.2026, יישור האתר – שלב א5): site-cat.js. חלק מ-test:multibiz:1. כל הנתונים מומצאים.
// באמולטור מסד האתר = מסד ברירת המחדל (כמו firebase/site/functions/lib/siteDb.js), תחת b/{SITE_BIZ_ID}/products ו-categories.
//   - בלי ordcfg/site – לא נכתב כלום. הרשאות: רק מנהל; עובד – permission-denied; עסק בלי אתר – no-site.
//   - קישור לפי ברקוד ואז מק"ט, רק כש-unitsPerPack=1; התנגשויות – בדוח בלי קישור. מוצר חדש – מוצר אתר מינימלי + קטגוריה.
//   - מחיר: שינוי בכספית (bp/price) מופיע; p/web גובר ומתבטל; סניף המחיר לפי הבחירה. אזל לפי q − r.
//   - on:false / קטגוריה כבויה / hide / מחיקה – hidden. שדות האתר לא משתנים. ריצה שנייה בלי שינוי – בלי כתיבות. אין עלות במפה app.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-sc1', B = 'biz-sc2';
const MGR = 'sc_mgr', M2 = 'sc_m2', E1 = 'sc_e1', LM = 'sc_lmgr';
const FN = path.join(H.ROOT, 'functions');
let FX, env, adm, SC;
async function call(name, uid, data) {
  FX = FX || require('../functions/index.js');
  try { return { status: 'OK', result: await FX[name].run({ auth: uid ? { uid, token: { uid } } : null, data: data || {}, rawRequest: { headers: {} } }) }; } catch (e) {
    return { status: (e && e.code) || 'ERR', reason: e && e.details && e.details.reason, text: String(e && e.message).slice(0, 300) };
  }
}
const ok = async (name, uid, data) => { const r = await call(name, uid, data); assert.equal(r.status, 'OK', name + ': ' + r.text); return r.result; };
const get = async (p) => { const s = await adm().doc(p).get(); return s.exists ? s.data() : null; };
const upd = async (p) => (await adm().doc(p).get()).updateTime;
const set = (p, d, m) => adm().doc(p).set(d, m ? { merge: true } : {});
const SP = (id) => `b/${A}/products/${id}`;
const BIZ = (id) => ({ name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: 'x', features: { orders: true }, brand: { name: 'חנות' },
  org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }], banks: [], cards: [] } });
const SITE_P = (o) => Object.assign({ name: 'מוצר אתר', description: 'תיאור של האתר', categoryId: 'sc1', pricePrivate: 50, unitsPerPack: 1, active: true, kashrut: 'בד"ץ', images: ['x.webp'] }, o);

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
    const P = `b/${A}/`;
    b.set(d.doc(P + 'cat/c1'), { name: 'עוגות', ord: 1 });
    b.set(d.doc(P + 'cat/c2'), { name: 'לחם', ord: 2 });
    b.set(d.doc(P + 'cat/c3'), { name: 'משקאות', ord: 3 });
    b.set(d.doc(P + 'prod/pA'), { name: 'עוגה', price: 10, bp: { br1: 12, br2: 20 }, barcode: '1110001', on: true, q: { br1: 5 }, cat: 'c1' });
    b.set(d.doc(P + 'prod/pA/p/cost'), { cost: 4 });
    b.set(d.doc(P + 'prod/pB'), { name: 'עוגיות', price: 7, sku: 'SKU-B', on: true, q: { br1: 0, br2: 0 }, cat: 'c1' });
    b.set(d.doc(P + 'prod/pC'), { name: 'מארז', price: 30, barcode: '3330003', on: true, cat: 'c1' });
    b.set(d.doc(P + 'prod/pD'), { name: 'פאי חדש', price: 25, barcode: '4440004', sku: 'D_1', on: true, cat: 'c1' });
    b.set(d.doc(P + 'prod/pE'), { name: 'לחם שיפון', price: 9, barcode: '5550005', on: true, cat: 'c2' });
    b.set(d.doc(P + 'prod/pF'), { name: 'כבוי', price: 9, on: false, cat: 'c1' });
    b.set(d.doc(P + 'prod/pG'), { name: 'מוסתר', price: 9, on: true, cat: 'c1' });
    b.set(d.doc(P + 'prod/pH'), { name: 'מיץ', price: 6, on: true, cat: 'c3' });
    b.set(d.doc(P + 'prod/pI'), { name: 'כפול 1', price: 5, barcode: '9990009', on: true, cat: 'c1' });
    b.set(d.doc(P + 'prod/pJ'), { name: 'כפול 2', price: 5, barcode: '9990009', on: true, cat: 'c1' });
    // האתר (באמולטור – אותו מסד, תחת b/{A}/products)
    b.set(d.doc(P + 'categories/sc1'), { name: 'עוגות', parentId: null, order: 0, active: true, isBakingProduct: false });
    b.set(d.doc(SP('sp1')), SITE_P({ barcode: '1110001', sku: 'S1' }));
    b.set(d.doc(SP('sp2')), SITE_P({ sku: 'SKU-B' }));
    b.set(d.doc(SP('sp3')), SITE_P({ barcode: '3330003', sku: 'S3', unitsPerPack: 6 }));
    b.set(d.doc(SP('sp5')), SITE_P({ barcode: '5550005', sku: 'S5' }));
    b.set(d.doc(SP('sp9')), SITE_P({ barcode: '9990009', sku: 'S9' }));
    b.set(d.doc(SP('sp0')), SITE_P({ sku: 'S0' })); // מוצר אתר בלי מקבילה (החלטה 8)
    // לארג' פעמי במצב legacy
    b.set(d.doc('admins/' + LM), { email: LM + '@x.invalid' });
    b.set(d.doc('staff/' + LM), { name: LM, role: 'manager', active: true });
    b.set(d.doc('cat/lc'), { name: 'מאפים' });
    b.set(d.doc('prod/pL'), { name: 'לחם', price: 8, on: true, q: { _: 3 }, cat: 'lc', barcode: '7770007' });
    await b.commit();
  });
}
const cfgA = (x) => ok('setSiteCfg', MGR, Object.assign({ cats: ['c1', 'c3'], hide: ['pG'] }, x));
const tick = () => SC.tick();

before(async () => {
  env = await H.getEnv();
  process.env.GCLOUD_PROJECT = process.env.GCLOUD_PROJECT || H.PROJECT_ID;
  process.env.SITE_BIZ_ID = A;
  adm = () => require(require.resolve('firebase-admin/firestore', { paths: [FN] })).getFirestore();
  require('../functions/index.js');
  SC = require('../functions/site-cat')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => { process.env.SITE_BIZ_ID = A; return seed(); });

describe('קטלוג האתר – הגדרות והרשאות (א5)', () => {
  it('בלי ordcfg/site – הסנכרון לא כותב כלום', async () => {
    const t = await upd(SP('sp1'));
    assert.deepEqual(await tick(), { ok: false, reason: 'no-cfg' });
    assert.equal((await get(SP('sp1'))).app, undefined);
    assert.deepEqual(await upd(SP('sp1')), t);
    assert.equal((await call('siteCatSyncNow', MGR)).reason, 'no-cfg');
  });
  it('רק מנהל: עובד – permission-denied; עסק בלי אתר – no-site; קלט לא תקין נדחה', async () => {
    assert.deepEqual((await ok('siteCfgGet', MGR)).site, true);
    assert.equal((await call('siteCfgGet', E1)).status, 'permission-denied');
    assert.equal((await call('setSiteCfg', E1, { cats: ['c1'] })).status, 'permission-denied');
    assert.equal((await call('siteCatSyncNow', E1)).status, 'permission-denied');
    assert.equal((await call('setSiteCfg', null, { cats: ['c1'] })).status, 'unauthenticated');
    assert.deepEqual(await ok('siteCfgGet', M2), { site: false });
    assert.equal((await call('setSiteCfg', M2, { cats: ['c1'] })).reason, 'no-site');
    assert.equal((await call('siteCatSyncNow', M2)).reason, 'no-site');
    assert.equal((await call('setSiteCfg', MGR, { cats: ['nope'] })).reason, 'bad-cat');
    assert.equal((await call('setSiteCfg', MGR, { cats: 'c1' })).reason, 'bad-site');
    assert.equal((await call('setSiteCfg', MGR, { hide: ['../x'] })).reason, 'bad-site');
    assert.equal((await call('setSiteCfg', MGR, { br: 'zz' })).reason, 'bad-br');
    assert.equal((await call('setSiteCfg', MGR, { x: 1 })).reason, 'bad-field');
    assert.equal((await call('setSiteCfg', MGR, {})).reason, 'bad-site');
    const r = await cfgA({ br: 'br2' });
    assert.deepEqual(r.cfg, { cats: ['c1', 'c3'], hide: ['pG'], br: 'br2' });
    assert.deepEqual((await ok('setSiteCfg', MGR, { br: null })).cfg.br, null);
    const g = await ok('siteCfgGet', MGR);
    assert.deepEqual([g.cfg.cats, g.brDef], [['c1', 'c3'], 'br1']);
    delete process.env.SITE_BIZ_ID; // בלי SITE_BIZ_ID (כמו בייצור) – לאף עסק אין אתר
    assert.deepEqual(await ok('siteCfgGet', MGR), { site: false });
    assert.deepEqual(await tick(), { ok: false, reason: 'no-site' });
  });
});

describe('קטלוג האתר – הסנכרון (א5)', () => {
  it('קישור, יצירה, התנגשויות; שדות האתר לא משתנים; אין עלות', async () => {
    await cfgA();
    const r = await ok('siteCatSyncNow', MGR);
    const a1 = (await get(SP('sp1')));
    assert.deepEqual(Object.keys(a1.app).sort(), ['at', 'barcode', 'cat', 'h', 'hidden', 'name', 'out', 'pid', 'price', 'sku']);
    assert.deepEqual([a1.app.pid, a1.app.price, a1.app.out, a1.app.hidden, a1.app.barcode], ['pA', 12, false, false, '1110001']);
    assert.deepEqual([a1.description, a1.pricePrivate, a1.kashrut, a1.images, a1.name, a1.active, a1.categoryId], ['תיאור של האתר', 50, 'בד"ץ', ['x.webp'], 'מוצר אתר', true, 'sc1']);
    const a2 = await get(SP('sp2'));
    assert.deepEqual([a2.app.pid, a2.app.out, a2.app.price], ['pB', true, 7]); // לפי מק"ט; אזל (q=0 בכל הסניפים)
    assert.equal((await get(SP('sp3'))).app, undefined); // חבילה של 6 – לא מקושר
    assert.equal((await get(SP('sp5'))).app, undefined); // קטגוריה כבויה – לא מקושר
    assert.equal((await get(SP('sp9'))).app, undefined); // שני מוצרים באפליקציה לאותו ברקוד
    assert.equal((await get(SP('sp0'))).app, undefined); // מוצר אתר בלי מקבילה – כמו היום
    const d = await get(SP('a_pD'));
    assert.deepEqual([d.name, d.categoryId, d.sku, d.barcode, d.pricePrivate, d.unitsPerPack, d.active, d.app.pid, d.app.price], ['פאי חדש', 'sc1', 'A-pD', '4440004', 25, 1, true, 'pD', 25]);
    const h = await get(SP('a_pH'));
    assert.equal(h.categoryId, 'a_c3');
    assert.deepEqual(await get(`b/${A}/categories/a_c3`), { name: 'משקאות', parentId: null, order: 3, active: true, isBakingProduct: false, imagePath: null });
    for (const id of ['a_pF', 'a_pG', 'a_pE', 'a_pC', 'a_pI', 'a_pJ', 'a_pB', 'a_pA']) assert.equal(await get(SP(id)), null, id);
    assert.deepEqual(r.conf.map((x) => [x.pid, x.why]).sort(), [['pC', 'pack'], ['pI', 'many-app'], ['pJ', 'many-app']]);
    assert.deepEqual([r.n.newLinks, r.n.created, r.n.cats, r.n.conf, r.br], [2, 2, 1, 3, 'br1']);
    assert.equal((await get(`b/${A}/ordcfg/site`)).last.n.created, 2);
    for (const id of ['sp1', 'sp2', 'a_pD', 'a_pH']) assert.ok(!JSON.stringify((await get(SP(id))).app).includes('cost'), id);
  });

  it('ריצה שנייה בלי שינוי – בלי כתיבות (גם לא לדוח)', async () => {
    await cfgA();
    await tick();
    const ids = ['sp1', 'sp2', 'a_pD', 'a_pH'];
    const t0 = await Promise.all(ids.map((id) => upd(SP(id))));
    const c0 = await upd(`b/${A}/ordcfg/site`);
    const r = await tick();
    assert.deepEqual([r.n.written, r.n.created, r.n.newLinks], [0, 0, 0]);
    assert.deepEqual(await Promise.all(ids.map((id) => upd(SP(id)))), t0);
    assert.deepEqual(await upd(`b/${A}/ordcfg/site`), c0);
  });

  it('מחיר: שינוי בכספית מופיע; מחיר אתר גובר ומתבטל; סניף המחיר', async () => {
    await cfgA();
    await tick();
    await set(`b/${A}/prod/pA`, { bp: { br1: 13, br2: 20 } }, true); // כמו עדכון מחיר מסנכרון כספית
    await tick();
    assert.equal((await get(SP('sp1'))).app.price, 13);
    await ok('setWebPrice', MGR, { pid: 'pA', price: 15 });
    await tick();
    assert.equal((await get(SP('sp1'))).app.price, 15);
    await ok('setWebPrice', MGR, { pid: 'pA', price: null });
    await tick();
    assert.equal((await get(SP('sp1'))).app.price, 13);
    await cfgA({ br: 'br2' });
    await tick();
    assert.equal((await get(SP('sp1'))).app.price, 20);
    await set(`b/${A}/prod/pD`, { price: 26 }, true);
    await tick();
    const d = await get(SP('a_pD'));
    assert.deepEqual([d.app.price, d.pricePrivate], [26, 25]); // המוצר שנוצר: pricePrivate לא משתנה, האתר מחייב לפי app.price
  });

  it('אזל לפי q − r; הסתרה: on:false, קטגוריה כבויה, hide, מחיקה', async () => {
    await cfgA();
    await tick();
    await set(`b/${A}/prod/pA`, { r: { br1: 5 } }, true); // כל המלאי שמור
    await tick();
    assert.equal((await get(SP('sp1'))).app.out, true);
    await set(`b/${A}/prod/pA`, { q: { br1: 5, br2: 1 } }, true);
    await tick();
    assert.equal((await get(SP('sp1'))).app.out, false);
    await set(`b/${A}/prod/pA`, { on: false }, true);
    await tick();
    assert.equal((await get(SP('sp1'))).app.hidden, true);
    await set(`b/${A}/prod/pA`, { on: true }, true);
    await tick();
    assert.equal((await get(SP('sp1'))).app.hidden, false);
    await ok('setSiteCfg', MGR, { hide: ['pG', 'pA'] });
    await tick();
    assert.equal((await get(SP('sp1'))).app.hidden, true);
    await ok('setSiteCfg', MGR, { hide: [], cats: ['c3'] });
    await tick();
    assert.equal((await get(SP('sp1'))).app.hidden, true);
    assert.equal((await get(SP('a_pD'))).app.hidden, true);
    assert.equal((await get(SP('a_pH'))).app.hidden, false);
    await adm().doc(`b/${A}/prod/pH`).delete();
    const r = await tick();
    assert.equal(r.n.gone, 1);
    const h = await get(SP('a_pH'));
    assert.deepEqual([h.app.hidden, h.app.out, h.name, h.active], [true, true, 'מיץ', true]);
  });

  it('legacy (לארג\' פעמי בשורש): מנהל שומר, הסנכרון כותב ל-b/largpeami/products', async () => {
    process.env.SITE_BIZ_ID = 'largpeami';
    await ok('setSiteCfg', LM, { cats: ['lc'] });
    assert.ok(await get('ordcfg/site'));
    const r = await ok('siteCatSyncNow', LM);
    assert.equal(r.n.created, 1);
    const p = await get('b/largpeami/products/a_pL');
    assert.deepEqual([p.app.pid, p.app.price, p.app.out, p.categoryId], ['pL', 8, false, 'a_lc']);
    assert.equal((await call('siteCatSyncNow', LM)).reason, 'too-soon');
  });
});
