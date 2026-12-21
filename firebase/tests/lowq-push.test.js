'use strict';
// מלאי חסר (אליאקספרס סבב 1 שלב G1, 21.12.2026): lowq-push.js – התראת טלפון (onLow, שליחה מדומה, בדפוס של 47b-hs-push.js),
// הרשימה וה"טופל" (lowqList / lowqDone דרך אמולטור הפונקציות, כמו aex.test.js), והאוסף lowq סגור בחוקים.
// רץ מול האמולטור, חלק מ-test:multibiz:1.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');
const K = require('../functions/lib/tk-time.js');

const z = (y, m, d, hh, mm) => K.zoned(y, m - 1, d, hh, mm || 0); // שעון ישראל
const WED = z(2026, 11, 18, 10); // יום רביעי רגיל
const SAT = z(2026, 11, 21, 12); // שבת
const A = 'lqa', N = 'lqn', OFFB = 'lqo';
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

describe('lowq – התראת מלאי חסר (שרת)', { skip: !process.env.FIRESTORE_EMULATOR_HOST && 'אמולטור Firestore לא רץ' }, () => {
  let env, G;
  const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
  const get = async (p) => { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; };
  const tok = (biz, u) => 'fcm_' + biz + '_' + u + '_'.repeat(30);
  const who = (calls, biz) => {
    const all = calls.flatMap((c) => c.toks);
    for (const t of all) assert.ok(t.startsWith('fcm_' + (biz || 'root') + '_'), 'טלפון של עסק אחר: ' + t);
    return all.map((t) => t.replace(/^fcm_[a-z0-9]+_|_+$/g, '')).sort();
  };

  before(async () => {
    env = await H.getEnv();
    if (!process.env.FIREBASE_CONFIG) process.env.FIREBASE_CONFIG = JSON.stringify({ projectId: H.PROJECT_ID, storageBucket: H.PROJECT_ID + '.appspot.com' });
    require('../functions/index.js');
    G = require('../functions/lowq-push.js')._core;
  });
  after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
  beforeEach(async () => {
    await env.clearFirestore();
    await prep(async (d) => {
      const b = d.batch();
      // A – אליאקספרס דלוק; N – התוספת דלוקה ובמסמך נשאר aexcfg.on:false ישן (המתג בוטל – לא משנה כלום); OFFB – בלי התוספת
      for (const [biz, f] of [[A, { pos: true, aex: true }], [N, { pos: true, aex: true }], [OFFB, { pos: true }]]) {
        b.set(d.doc('b/' + biz), { name: biz, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, features: f, org: { v: 1, branches: [], banks: [], cards: [] } });
        const P = 'b/' + biz + '/';
        if (biz !== N) b.set(d.doc(P + 'aexcfg/main'), { on: true });
        else b.set(d.doc(P + 'aexcfg/main'), { on: false });
        for (const m of ['m1', 'm2']) b.set(d.doc(P + 'admins/' + biz + m), { email: m + '@x.invalid' });
        b.set(d.doc(P + 'staff/' + biz + 'm1'), { name: 'המנהל', role: 'manager', active: true, pushTokens: [tok(biz, 'm1')] });
        b.set(d.doc(P + 'push_tokens/' + biz + 'm2'), { pushTokens: [tok(biz, 'm2')] });
        // es – סניף b2 בלבד (לא מקבל/רואה את b1); et – b1; ez – br ריק (= בלי שיוך, הכול)
        for (const [u, act, lv, br] of [['er', true, 'req'], ['eb', true, 'buy'], ['ef', true, 'free'], ['el', true, 'look'], ['ex', false, 'free'], ['eo', true, null], ['e0', true, null],
          ['es', true, 'buy', ['b2']], ['et', true, 'buy', ['b1']], ['ez', true, 'buy', []]]) {
          b.set(d.doc(P + 'staff/' + biz + u), Object.assign({ name: 'עובד ' + u, role: 'employee', active: act, pushTokens: [tok(biz, u)] }, br ? { br } : {}));
          if (lv) b.set(d.doc(P + 'aexu/' + biz + u), { lv, by: 'seed', at: 1 });
        }
        b.set(d.doc(P + 'aexl/p1'), { by: biz + 'eo' }); // מי שהזמין את p1 דרך אליאקספרס (שלב D)
        b.set(d.doc(P + 'lowq/p1_b1'), { pid: 'p1', br: 'b1', n: 'מטען', q: 2, min: 3, st: 'open', at: WED - 60000, push: true, sale: 'K1-000001' });
        b.set(d.doc(P + 'lowq/p2_b1'), { pid: 'p2', br: 'b1', n: 'כוסות', q: 0, min: 1, st: 'done', at: WED - 60000, push: false });
        b.set(d.doc(P + 'lowq/p3_b2'), { pid: 'p3', br: 'b2', n: 'צלחת', q: 1, min: 2, st: 'open', at: WED - 30000, push: true, sale: 'K2-000001' });
        for (const [u, role] of [['m1', 'admin'], ['er', 'worker'], ['el', 'worker'], ['e0', 'worker'], ['es', 'worker'], ['et', 'worker']]) {
          b.set(d.doc('users/' + biz + u), { bizId: biz, role, active: true, bizStatus: 'active', email: biz + u + '@x.invalid', createdAt: 1 });
        }
      }
      b.set(d.doc('admins/rm'), { email: 'rm@x.invalid' });
      b.set(d.doc('staff/rm'), { name: 'מנהל', active: true, pushTokens: [tok('root', 'rm')] });
      b.set(d.doc('staff/re'), { name: 'דנה', active: true, pushTokens: [tok('root', 're')] });
      b.set(d.doc('aexu/re'), { lv: 'req' });
      b.set(d.doc('aexcfg/main'), { on: true });
      await b.commit();
    });
  });

  const low = (o) => Object.assign({ pid: 'p1', br: 'b1', n: 'מטען', q: 2, min: 3, st: 'open', at: WED - 60000, push: true, sale: 'K1-000001' }, o);
  const run = async (biz, b, a, now) => {
    const calls = [];
    const send = async (toks, msg, tag) => { calls.push({ toks, msg, tag }); return toks.map((t) => ({ token: t, ok: true })); };
    const out = await G.onLow(biz, 'p1_b1', b, a, { send, now: now || WED });
    return { out, calls, to: who(calls, biz) };
  };

  it('אליאקספרס דלוק: מנהלים + עובד פעיל ברמה req/buy/free + מי שהזמין; לא look, לא מושבת, לא עובד בלי הרשאה, לא עובד של סניף אחר; כותרת, גוף, tag', async () => {
    const r = await run(A, null, low());
    assert.deepEqual(r.out, { ok: true, k: 'lowq', n: 8, sent: 8 });
    assert.deepEqual(r.to, ['eb', 'ef', 'eo', 'er', 'et', 'ez', 'm1', 'm2']); // שמות הטלפונים בבדיקה – בלי קידומת העסק. es (סניף b2) – לא
    assert.equal(r.calls[0].msg.title, 'מלאי חסר');
    assert.equal(r.calls[0].msg.body, 'מטען · נשארו 2 (מינימום 3)');
    assert.equal(r.calls[0].msg.id, 'p1_b1');
    assert.ok(r.calls.every((c) => c.tag === 'lowq_p1_b1'));
  });

  it('בלי התוספת aex – מנהלים בלבד; aexcfg.on:false ישן לא משנה (המתג היחיד – התוספת)', async () => {
    assert.deepEqual((await run(OFFB, null, low())).to, ['m1', 'm2']);
    assert.equal((await run(N, null, low())).to.length, 8);
  });

  it('סניף: התראה של b2 – לעובד של b2 (es), לא לעובד של b1 (et); עובד בלי שיוך ומנהלים – כן', async () => {
    const r = await run(A, null, low({ pid: 'p3', br: 'b2', sale: 'K2-000001' }));
    assert.deepEqual(r.to, ['eb', 'ef', 'er', 'es', 'ez', 'm1', 'm2']); // eo הזמין את p1, לא את p3
  });

  it('חציה חוזרת: open→open ממכירה אחרת (sale / at חדשים) – push; עדכון בלי חציה חדשה (אותם sale ו-at) – לא', async () => {
    assert.equal((await run(A, low({ at: WED - 3600000, sale: 'K1-000001' }), low({ sale: 'K1-000009' }))).calls.length, 8);
    assert.equal((await run(A, low({ at: WED - 3600000 }), low())).calls.length, 8);
    assert.equal((await run(A, low(), low({ q: 1 }))).calls.length, 0);
  });

  it('בלי push: open→open (כבר פתוחה), done, push:false (inv.minAlert = app), ישן (יותר מ-10 דקות), שבת; done→open – כן', async () => {
    for (const [b, a, now] of [[low(), low()], [low(), low({ n: 'שם חדש' })], [null, low({ st: 'done' })], [null, low({ push: false })], [null, low({ at: WED - 11 * 60000 })], [null, low({ at: SAT - 60000 }), SAT]]) {
      const r = await run(A, b, a, now);
      assert.equal(r.calls.length, 0, JSON.stringify([b && b.st, a.st, a.push, a.at]));
    }
    assert.equal((await run(A, low({ st: 'done' }), low())).calls.length, 8);
  });

  it('שורש (legacy): אליאקספרס כבוי כברירת מחדל בעסק הישן – המנהל בלבד', async () => {
    const r = await run(null, null, low());
    assert.deepEqual(r.to, ['rm']);
  });

  it('runLow: אירוע כתיבה (before/after); שגיאה לא יוצאת החוצה', async () => {
    const snap = (d) => ({ exists: !!d, data: () => d });
    const calls = [];
    const send = async (toks, msg) => { calls.push(msg); return toks.map((t) => ({ token: t, ok: true })); };
    await G.runLow(A, { params: { id: 'p1_b1' }, data: { before: snap(null), after: snap(low()) } }, { send, now: WED });
    assert.equal(calls.length, 8);
    await G.runLow(A, { params: { id: 'p1_b1' }, data: { before: snap(null), after: snap(low()) } }, { send: async () => { throw new Error('x'); }, now: WED }); // לא זורק
  });

  it('lowqList / lowqDone: מנהל (הכול) ועובד ברמה req – כן; עובד של סניף – רק הסניף שלו; look / בלי הרשאה – לא; done ← dBy; פעם שנייה dup; עסק אחר לא רואה', async () => {
    const l = await ok(call('lowqList', A + 'm1'));
    assert.deepEqual(l.L.map((x) => [x.id, x.n, x.q, x.min]), [['p3_b2', 'צלחת', 1, 2], ['p1_b1', 'מטען', 2, 3]]);
    assert.equal(l.mgr, true);
    assert.equal((await ok(call('lowqList', A + 'er'))).L.length, 2);
    assert.deepEqual((await ok(call('lowqList', A + 'es'))).L.map((x) => x.id), ['p3_b2']);
    assert.deepEqual((await ok(call('lowqList', A + 'et'))).L.map((x) => x.id), ['p1_b1']);
    await no(call('lowqDone', A + 'es', { id: 'p1_b1' }), 'NOT_FOUND', 'not-found'); // סניף אחר
    await no(call('lowqList', A + 'el'), 'PERMISSION_DENIED', 'no-perm');
    await no(call('lowqList', A + 'e0'), 'PERMISSION_DENIED', 'no-perm');
    await no(call('lowqList', OFFB + 'er'), 'PERMISSION_DENIED', 'no-perm'); // בלי התוספת – רק מנהלים
    assert.equal((await ok(call('lowqList', OFFB + 'm1'))).L.length, 2);
    assert.equal((await ok(call('lowqList', N + 'er'))).L.length, 2); // aexcfg.on:false ישן – לא חוסם
    await no(call('lowqList', A + 'm1', { x: 1 }), 'INVALID_ARGUMENT', 'bad-input');
    await no(call('lowqDone', A + 'm1', { id: '../x' }), 'INVALID_ARGUMENT', 'bad-id');
    await no(call('lowqDone', A + 'm1', { id: 'nope_b1' }), 'NOT_FOUND', 'not-found');
    const d = await ok(call('lowqDone', A + 'er', { id: 'p1_b1' }));
    assert.deepEqual([d.ok, d.dup], [true, false]);
    const s = await get(`b/${A}/lowq/p1_b1`);
    assert.deepEqual([s.st, s.dBy, s.dN, s.q, s.min], ['done', A + 'er', 'עובד er', 2, 3]);
    assert.equal((await ok(call('lowqDone', A + 'm1', { id: 'p1_b1' }))).dup, true);
    assert.equal((await ok(call('lowqList', A + 'm1'))).L.length, 1);
    assert.equal((await get(`b/${N}/lowq/p1_b1`)).st, 'open'); // עסק אחר – בלי שינוי
  });

  it('חוקים: האוסף lowq סגור לקריאה ולכתיבה מהאפליקציה (גם למנהל)', async () => {
    for (const u of [A + 'm1', A + 'er']) {
      const db = env.authenticatedContext(u, { email: u + '@x.invalid' }).firestore();
      await assertFails(db.doc(`b/${A}/lowq/p1_b1`).get());
      await assertFails(db.collection(`b/${A}/lowq`).get());
      await assertFails(db.doc(`b/${A}/lowq/p9_b1`).set({ st: 'open' }));
    }
  });
});
