'use strict';
// אליאקספרס סבב 1 שלב B (21.12.2026): aex.js – הגדרות העסק, רמה ותקרות לכל עובד, ואכיפת ההרשאות.
// רץ מול האמולטור, חלק מ-test:multibiz:1 (כמו po.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-aex', B = 'biz-aexb';
const MGR = 'x_mgr', MGR2 = 'x_mgr2', E1 = 'x_e1', E2 = 'x_e2', OFF = 'x_off', BM = 'x_bmgr', BE = 'x_be', SUPER = 'x_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
async function ok(p) { const r = await p; assert.equal(r.status, 'OK', r.text); return r.result; }
async function no(p, status, reason) { const r = await p; assert.equal(r.status, status, r.text); if (reason) assert.equal(r.reason, reason, r.text); return r; }
let env;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const MON = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' }).slice(0, 7);
async function seed(feat) {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    for (const [id, f] of [[A, feat === false ? {} : { aex: true }], [B, { aex: true }]]) {
      b.set(d.doc('b/' + id), { name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: f, org: { v: 1, branches: [], banks: [], cards: [] } });
    }
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/admins/${MGR2}`), { email: 'm2@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: 'דני', role: 'employee', active: true });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: 'רותי', role: 'employee', active: true });
    b.set(d.doc(`b/${A}/staff/${OFF}`), { name: 'מושבת', role: 'employee', active: false });
    b.set(d.doc(`b/${B}/admins/${BM}`), { email: 'bm@x.invalid' });
    b.set(d.doc(`b/${B}/staff/${BE}`), { name: 'עובד ב', role: 'employee', active: true });
    for (const [u, biz, role] of [[MGR, A, 'admin'], [MGR2, A, 'admin'], [E1, A, 'worker'], [E2, A, 'worker'], [OFF, A, 'worker'], [BM, B, 'admin'], [BE, B, 'worker']]) {
      b.set(d.doc('users/' + u), { bizId: biz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('אליאקספרס – הגדרות העסק', () => {
  it('מנהל: ברירות מחדל (200/500/1000 ₪ באגורות, סף בלי אישור 500 ₪, בלי מתג "פעיל"); שינוי חלקי נשמר ונרשם ביומן; מנהל שני רואה', async () => {
    const c = await ok(call('aexCfgGet', MGR));
    assert.deepEqual([c.on, c.defItem, c.defBuy, c.defMon, c.noAprMax, c.canSet], [undefined, 20000, 50000, 100000, 50000, true]);
    const s = await ok(call('aexCfgSet', MGR, { noAprMax: 30000, sup: { id: 'sup_aex', name: 'אליאקספרס' } }));
    assert.deepEqual([s.on, s.noAprMax, s.defItem, s.sup.name], [undefined, 30000, 20000, 'אליאקספרס']);
    const d = await get(`b/${A}/aexcfg/main`);
    assert.equal(d.by, MGR); assert.equal(d.on, undefined);
    const lg = await coll(`b/${A}/aexcfg/main/log`);
    assert.equal(lg.length, 1); assert.equal(lg[0].name, 'מנהל');
    assert.equal((await ok(call('aexCfgGet', MGR2))).noAprMax, 30000);
    await ok(call('aexCfgSet', MGR2, { defMon: 150000 }));
    assert.deepEqual([(await get(`b/${A}/aexcfg/main`)).defMon, (await get(`b/${A}/aexcfg/main`)).noAprMax], [150000, 30000]);
  });
  it('עובד לא קורא ולא משנה את הגדרות העסק', async () => {
    await no(call('aexCfgGet', E1), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexCfgSet', E1, { noAprMax: 0 }), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexCfgSet', E1, { defItem: 9000000 }), 'PERMISSION_DENIED', 'manager-only');
    assert.equal(await get(`b/${A}/aexcfg/main`), null);
  });
  it('ערכים שליליים / שבר / מחרוזת / מעל 100,000 ₪ / שדה לא מוכר – נדחים, ושום דבר לא נכתב', async () => {
    for (const bad of [{ defItem: -1 }, { defBuy: 10.5 }, { defMon: '1000' }, { noAprMax: 10000001 }, { noAprMax: null }, { on: 'yes' }, { on: true }, { lead: 0 }, { dsp: 0 }, { dsp: 91 }, { x: 1 }, {}]) {
      const r = await call('aexCfgSet', MGR, bad);
      assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(bad) + ' ' + r.text);
    }
    assert.equal(await get(`b/${A}/aexcfg/main`), null);
  });
  it('תוספת aex כבויה בעסק – כל הפונקציות נדחות (aexMe מחזיר on:false בלי שגיאה)', async () => {
    await seed(false);
    await no(call('aexCfgGet', MGR), 'FAILED_PRECONDITION', 'feature-off');
    await no(call('aexUserSet', MGR, { uid: E1, lv: 'buy' }), 'FAILED_PRECONDITION', 'feature-off');
    assert.deepEqual(await ok(call('aexMe', E1)), { on: false, lv: null });
  });
});

describe('אליאקספרס – הרשאה ותקרות לעובד', () => {
  it('מנהל קובע רמה ותקרות; העובד רואה ב-aexMe רק את שלו; שדה חסר = ברירת המחדל; יומן', async () => {
    await ok(call('aexUserSet', MGR, { uid: E1, lv: 'buy', item: 15000 })); // בלי מתג "פעיל" – התוספת aex מספיקה
    const u = await get(`b/${A}/aexu/${E1}`);
    assert.deepEqual([u.lv, u.item, u.buy, u.mon, u.by], ['buy', 15000, undefined, undefined, MGR]);
    await prep((d) => d.doc(`b/${A}/aexm/${E1}_${MON}`).set({ sum: 12345 }));
    const me = await ok(call('aexMe', E1));
    assert.deepEqual([me.on, me.mgr, me.lv, me.item, me.buy, me.mon, me.used], [true, false, 'buy', 15000, 50000, 100000, 12345]);
    const me2 = await ok(call('aexMe', E2));
    assert.deepEqual([me2.lv, me2.used], [null, 0]);
    const mm = await ok(call('aexMe', MGR));
    assert.deepEqual([mm.lv, mm.mgr, mm.item], ['free', true, null]);
    const L = await ok(call('aexUsers', MGR));
    assert.deepEqual(L.rows.map((r) => [r.uid, r.lv, r.item, r.used]).sort(), [[E1, 'buy', 15000, 12345], [E2, null, null, 0]]);
    assert.equal(L.rows.find((r) => r.uid === E1).set.item, 15000);
    assert.equal((await coll(`b/${A}/aexu/${E1}/log`)).length, 1);
  });
  it('הפעלת עובד בלי רמה – "קנייה עד תקרה" (buy) עם ברירות המחדל; קנייה עד 500 ₪ בלי אישור', async () => {
    await ok(call('aexUserSet', MGR, { uid: E2 }));
    assert.equal((await get(`b/${A}/aexu/${E2}`)).lv, 'buy');
    const me = await ok(call('aexMe', E2));
    assert.deepEqual([me.on, me.lv, me.item, me.buy, me.mon, me.noAprMax], [true, 'buy', 20000, 50000, 100000, 50000]);
  });
  it('הסרת הרשאה (lv:null) – המסמך נמחק, היומן נשאר', async () => {
    await ok(call('aexUserSet', MGR, { uid: E1, lv: 'req' }));
    await ok(call('aexUserSet', MGR, { uid: E1, lv: null }));
    assert.equal(await get(`b/${A}/aexu/${E1}`), null);
    assert.deepEqual((await coll(`b/${A}/aexu/${E1}/log`)).map((x) => x.act).sort(), ['off', 'on']);
    assert.equal((await ok(call('aexMe', E1))).lv, null);
  });
  it('עובד לא יכול לשנות לעצמו תקרה או רמה, ולא לעובד אחר', async () => {
    await ok(call('aexUserSet', MGR, { uid: E1, lv: 'buy' }));
    await no(call('aexUserSet', E1, { uid: E1, lv: 'free' }), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexUserSet', E1, { uid: E1, lv: 'buy', mon: 9000000 }), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexUserSet', E1, { uid: E2, lv: 'buy' }), 'PERMISSION_DENIED', 'manager-only');
    assert.deepEqual(await get(`b/${A}/aexu/${E1}`).then((u) => [u.lv, u.mon]), ['buy', undefined]);
    assert.equal(await get(`b/${A}/aexu/${E2}`), null);
  });
  it('עובד בלי הרשאה / עובד מושבת / לא מחובר – נדחים', async () => {
    await no(call('aexUsers', E2), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexUserSet', E2, { uid: E2, lv: 'buy' }), 'PERMISSION_DENIED', 'manager-only');
    await no(call('aexMe', OFF), 'PERMISSION_DENIED', 'staff-disabled');
    await no(call('aexUserSet', OFF, { uid: OFF, lv: 'buy' }), 'PERMISSION_DENIED', 'staff-disabled');
    await no(call('aexMe', null), 'UNAUTHENTICATED');
  });
  it('מנהל מעסק אחר נדחה: לא משנה ולא רואה עובד של עסק A, ולא בוחר עסק A בקלט', async () => {
    await ok(call('aexUserSet', MGR, { uid: E1, lv: 'buy' }));
    await no(call('aexUserSet', BM, { uid: E1, lv: 'free' }), 'INVALID_ARGUMENT', 'no-staff');
    assert.equal((await get(`b/${A}/aexu/${E1}`)).lv, 'buy');
    assert.equal(await get(`b/${B}/aexu/${E1}`), null);
    await no(call('aexUserSet', BM, { uid: E1, lv: 'free', bizId: A }), 'PERMISSION_DENIED', 'foreign-biz');
    await no(call('aexCfgSet', BM, { noAprMax: 0, bizId: A }), 'PERMISSION_DENIED', 'foreign-biz');
    const L = await ok(call('aexUsers', BM));
    assert.deepEqual(L.rows.map((r) => r.uid), [BE]);
    assert.equal(await get(`b/${A}/aexcfg/main`), null);
  });
  it('ערכים שליליים / לא מספריים / רמה לא מוכרת / עובד לא קיים / מנהל כיעד – נדחים', async () => {
    const cases = [
      [{ uid: E1, lv: 'buy', item: -100 }, 'bad-amount'], [{ uid: E1, lv: 'buy', buy: '500' }, 'bad-amount'], [{ uid: E1, lv: 'buy', mon: 100.5 }, 'bad-amount'],
      [{ uid: E1, lv: 'buy', item: 10000001 }, 'bad-amount'], [{ uid: E1, lv: 'super' }, 'bad-lv'], [{ uid: E1, lv: '' }, 'bad-lv'],
      [{ uid: E1, lv: null, mon: 5000 }, 'bad-field'], [{ uid: 'nobody', lv: 'buy' }, 'no-staff'], [{ uid: OFF, lv: 'buy' }, 'no-staff'], [{ uid: MGR2, lv: 'look' }, 'is-mgr'],
      [{ uid: 'a/b', lv: 'buy' }, 'bad-uid'], [{ uid: E1, lv: 'buy', x: 1 }, 'bad-field'],
    ];
    for (const [inp, why] of cases) {
      const r = await call('aexUserSet', MGR, inp);
      assert.equal(r.status, 'INVALID_ARGUMENT', JSON.stringify(inp) + ' ' + r.text);
      if (why) assert.equal(r.reason, why, JSON.stringify(inp));
    }
    assert.deepEqual(await coll(`b/${A}/aexu`), []);
  });
});

describe('אליאקספרס – aexMe: מוצרים מאושרים מראש לעובד', () => {
  const e = (n, br) => Object.assign({ k: '100500612345678' + n, n: 'מוצר ' + n, url: `https://he.aliexpress.com/item/100500612345678${n}.html`, max: n, unit: 1000 * n, pid: 'p' + n, by: MGR, at: 5 }, br ? { br } : {});
  const out = (n, extra) => Object.assign({ n: 'מוצר ' + n, url: `https://he.aliexpress.com/item/100500612345678${n}.html`, max: n, unit: 1000 * n }, extra || {});
  it('רמה req / buy / free: רק של הסניף שלו (בלי סניף / "*" = הכול), בלי שדות יומן; בלי רמה / "חיפוש" / מנהל – בלי רשימה', async () => {
    await prep(async (d) => {
      await d.doc(`b/${A}/aexcfg/pre`).set({ L: [Object.assign(e(1), { cat: 'ניקיון' }), e(2, 'br1'), e(3, 'br2'), e(4, '*')], at: 1, by: MGR });
      await d.doc(`b/${A}/staff/${E1}`).update({ br: ['br1'] });
    });
    assert.equal((await ok(call('aexMe', E1))).pre, undefined); // בלי רמה
    await ok(call('aexUserSet', MGR, { uid: E1, lv: 'look' }));
    assert.equal((await ok(call('aexMe', E1))).pre, undefined);
    const mine = [out(1, { cat: 'ניקיון' }), out(2), out(4)];
    for (const lv of ['req', 'buy', 'free']) {
      await ok(call('aexUserSet', MGR, { uid: E1, lv }));
      assert.deepEqual((await ok(call('aexMe', E1))).pre, mine, lv);
    }
    await ok(call('aexUserSet', MGR, { uid: E2, lv: 'buy' })); // בלי סניף מוגדר
    assert.equal((await ok(call('aexMe', E2))).pre.length, 4);
    await prep((d) => d.doc(`b/${A}/staff/${E2}`).update({ br: ['*'] }));
    assert.equal((await ok(call('aexMe', E2))).pre.length, 4);
    assert.equal((await ok(call('aexMe', MGR))).pre, undefined);
    await ok(call('aexUserSet', BM, { uid: BE, lv: 'buy' })); // עסק אחר לא רואה
    assert.deepEqual((await ok(call('aexMe', BE))).pre, []);
  });
});

describe('אליאקספרס – האוספים סגורים בחוקים', () => {
  it('גם מנהל לא קורא ולא כותב ישירות aexcfg / aexu / aexm (ובהמשך aexr, aexo, aexx, aexl, lowq, minsug)', async () => {
    await prep(async (d) => { await d.doc(`b/${A}/aexcfg/main`).set({ on: true }); await d.doc(`b/${A}/aexu/${E1}`).set({ lv: 'buy' }); await d.doc(`b/${A}/aexm/${E1}_${MON}`).set({ sum: 1 }); });
    for (const u of [MGR, E1]) {
      const db = env.authenticatedContext(u).firestore();
      for (const p of ['aexcfg/main', `aexu/${E1}`, `aexm/${E1}_${MON}`, 'aexr/r1', 'aexo/o1', 'aexx/x1', 'aexrem/o1', 'aexdev/devAAAA', 'aexl/p1', 'lowq/p1_br', 'minsug/p1_br']) {
        await assertFails(db.doc(`b/${A}/${p}`).get());
        await assertFails(db.doc(`b/${A}/${p}`).set({ lv: 'free', sum: 0 }));
      }
      await assertFails(db.collection(`b/${A}/aexu`).get());
    }
    assert.equal((await get(`b/${A}/aexu/${E1}`)).lv, 'buy');
  });
});
