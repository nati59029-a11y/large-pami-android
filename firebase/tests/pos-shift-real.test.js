'use strict';
// קופה – משמרת מול המכירה האמיתית (8.12.2026): posSale / posReturn / posDebtPay כותבים shift, ודוח X / Z, המזומן הצפוי, בדיקת "אין מספיק מזומן"
// ותקרת המזומן (posCash / posZ) רואים את המכירות. מכירה בלי רשת שהגיעה אחרי ה-Z של המשמרת שלה – לא משנה את ה-Z הסגור, מסומנת ומוצגת במשמרת הבאה.
// משמרת שנפתחה לפני העדכון (בלי sv) – רואה גם רשומות בלי shift של הקופה מאז הפתיחה.
process.env.FUNCTIONS_EMULATOR = 'true';

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-shr';
const SUPER = 'shr_super', MGR = 'shr_mgr', CASH = 'shr_cash', LEAD = 'shr_lead';
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false };
const W = (o) => Object.assign({}, NONE, o);
const INST1 = 'inst_aaaaaaaaaaaaaaaa';

let env, S, CA, ZZ;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const P = (p) => `b/${A}/${p}`;
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(P(p)).get(); v = s.exists ? s.data() : null; }); return v; }
async function all(coll, f) { let v = []; await prep(async (d) => { let q = d.collection(P(coll)); if (f) q = q.where(f[0], '==', f[1]); v = (await q.get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())); }); return v; }
async function set(p, o, merge) { await prep(async (d) => d.doc(P(p)).set(o, merge ? { merge: true } : {})); }
const req = (uid, data) => ({ auth: { uid, token: { email: uid + '@x.invalid' } }, data: data || {} });
async function run(f, uid, data) { try { return { ok: true, r: await f()(req(uid, data)) }; } catch (e) { return { ok: false, reason: e.details && e.details.reason, msg: e.message }; } }
const R = (r) => (r.ok ? 'ok' : r.reason + ' ' + r.msg);
const call = (fn, uid, data) => run(S.call[fn], uid, data);
const cash = (uid, data) => run(CA.call, uid, data);
const zz = (uid, data) => run(ZZ.call, uid, data);
let rq = 0;
const reqId = () => 'rq' + String(++rq).padStart(8, '0') + 'h';
const L = (o) => Object.assign({ pid: 'p1', n: 'מטען', qty: 1, unit: 4990 }, o || {});
const sale = (o) => Object.assign({ reqId: reqId(), dev: 'K1', inst: INST1, soldAt: Date.now() - 1000, lines: [L()], pays: [{ m: 'cash', amt: 4990 }] }, o || {});
async function sell(uid, o) { const r = await call('posSale', uid, sale(o)); if (!r.ok) throw new Error('sale failed: ' + R(r)); return r.r; }
const ret = (o) => Object.assign({ reqId: reqId(), dev: 'K1', inst: INST1, why: 'לא מתאים', tag: true }, o);

async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: A, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { orders: true, pos: true } });
    b.set(d.doc(P('admins/' + MGR)), { email: 'm@x.invalid', perms: { pos: true, posMgr: true } });
    b.set(d.doc(P('staff/' + MGR)), { name: 'מנהל', role: 'manager', active: true });
    b.set(d.doc(P('staff/' + CASH)), { name: 'קופאית', role: 'employee', active: true, perms: W({ pos: true }) });
    b.set(d.doc(P('staff/' + LEAD)), { name: 'אחראי', role: 'employee', active: true, perms: W({ posMgr: true }) });
    for (const [u, role] of [[MGR, 'admin'], [CASH, 'worker'], [LEAD, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(P('poscfg/main')), { type: 'general', v: { retMgrAbove: 100000 }, openCashDef: 50000 });
    b.set(d.doc(P('posdev/K1')), { name: 'קופה 1', code: 'K1', br: 'b1', on: true, st: 'active', inst: INST1, lastSeq: 0, at: 1, appr: { by: 'seed', at: 1 } });
    b.set(d.doc(P('prod/p1')), { name: 'מטען', price: 49.9, q: { b1: 50 }, cat: 'c1' });
    b.set(d.doc(P('prod/pa')), { name: 'צלחת', price: 12.5, q: { b1: 50 }, cat: 'c3' });
    b.set(d.doc(P('cust/c2')), { name: 'רותי', phone: '0502222222', lim: 1000 });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  S = require('../functions/pos-sale.js')._core;
  CA = require('../functions/pos-cash.js')._core;
  ZZ = require('../functions/pos-z.js')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('משמרת מול המכירה האמיתית (posSale / posReturn / posDebtPay → X / Z)', () => {
  beforeEach(seed);

  it('מזומן + אשראי עם עודף, הקפה, תשלום חוב, החזרה חלקית → X / Z, מזומן צפוי, הוצאה ותקרה רואים את המכירות; מכירה מאוחרת אחרי Z – מסומנת ולא משנה את ה-Z', async () => {
    const op = await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 });
    assert.equal(R(op), 'ok');
    const S1 = op.r.shift;
    assert.equal((await get('posshift/' + S1)).sv, 2);
    // A: 49.90 במזומן, שולם 100 – עודף 50.10 · B: 62.40 = אשראי 30 + מזומן 40 – עודף 7.60
    const a = await sell(CASH, { pays: [{ m: 'cash', amt: 10000 }], chg: 5010 });
    const b = await sell(CASH, { lines: [L(), L({ pid: 'pa', n: 'צלחת', unit: 1250 })], pays: [{ m: 'card', amt: 3000, last4: '4242', appr: 'A1' }, { m: 'cash', amt: 4000 }], chg: 760 });
    const tMid = Date.now();
    // C: הקפה 29.90 + מזומן 20 · תשלום חוב 10 ₪ במזומן, שולם 20 – עודף 10
    const c = await sell(CASH, { cust: 'c2', debt: 2990, pays: [{ m: 'cash', amt: 2000 }] });
    const dp = await call('posDebtPay', CASH, { reqId: reqId(), dev: 'K1', inst: INST1, cust: 'c2', amt: 1000, pays: [{ m: 'cash', amt: 2000 }], chg: 1000 });
    assert.equal(R(dp), 'ok');
    for (const id of [a.id, b.id, c.id]) assert.equal((await get('possale/' + id)).shift, S1);
    const pays = await all('pospay');
    assert.equal(pays.length, 5);
    assert.ok(pays.every((p) => p.shift === S1));
    assert.deepEqual(pays.filter((p) => p.debtPay).map((p) => p.chg), [1000]);
    // החזרה חלקית של B: הצלחת (12.50) – במזומן
    const r = await call('posReturn', LEAD, ret({ sale: b.id, items: [{ i: 1, qty: 1 }], refunds: [{ m: 'cash', amt: 1250 }] }));
    assert.equal(R(r), 'ok');
    assert.equal((await get('posret/' + r.r.id)).shift, S1);

    const salesSum = 4990 + 6240 + 4990, cashIn = 4990 + 3240 + 2000;
    const exp = 50000 + cashIn + 1000 - 1250;
    const x = await zz(CASH, { op: 'x', shift: S1 });
    assert.equal(R(x), 'ok');
    const rep = x.r.rep;
    assert.deepEqual([rep.n, rep.sales, rep.nRet, rep.rets, rep.z, rep.bad], [3, salesSum, 1, 1250, salesSum - 1250, 0]);
    assert.deepEqual(rep.pay, { cash: cashIn, card: 3000 });
    assert.deepEqual(rep.retBy, { cash: 1250 });
    assert.equal(rep.debt, 2990);
    assert.deepEqual(rep.dpay, { cash: 1000 });
    assert.deepEqual([rep.cash.open, rep.cash.sales, rep.cash.debt, rep.cash.refunds, rep.cash.expected], [50000, cashIn, 1000, 1250, exp]);

    // הוצאה מעל מזומן הפתיחה, אבל בתוך המזומן מהמכירות – עוברת; מעל המזומן הצפוי – no-cash
    const out = await cash(CASH, { op: 'mv', shift: S1, k: 'out', a: 55000, note: 'ספק' });
    assert.equal(R(out), 'ok');
    assert.equal(out.r.cash.expected, exp - 55000);
    assert.equal((await cash(CASH, { op: 'mv', shift: S1, k: 'drop', a: exp - 55000 + 1 })).reason, 'no-cash');
    // תקרת מזומן: מעל – אזהרה (בזכות המכירות)
    await set('poscfg/main', { v: { retMgrAbove: 100000, cashMax: exp - 55000 - 100 } }, true);
    const st = await cash(CASH, { op: 'state', shift: S1 });
    assert.deepEqual([st.r.cash.expected, st.r.cap.over, st.r.cap.warn], [exp - 55000, true, true]);
    await set('poscfg/main', { v: { retMgrAbove: 100000, cashMax: 0 } }, true);

    // Z
    const z = await zz(CASH, { op: 'close', shift: S1, counted: exp - 55000 });
    assert.equal(R(z), 'ok');
    const zd = await get('posz/' + z.r.id);
    assert.deepEqual([zd.n, zd.sales, zd.rets, zd.z, zd.diff], [3, salesSum, 1250, salesSum - 1250, 0]);
    assert.deepEqual(zd.pay, { cash: cashIn, card: 3000 });

    // משמרת חדשה; מכירה בלי רשת שנמכרה במשמרת הקודמת מגיעה עכשיו
    const S2 = (await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 })).r.shift;
    const late = await sell(CASH, { off: true, soldAt: tMid });
    const ls = await get('possale/' + late.id);
    assert.deepEqual([ls.shift, ls.shLate, ls.lateTo, ls.lateOrph], [S1, true, S2, undefined]);
    assert.ok((await all('pospay', ['sale', late.id])).every((p) => p.shift === S1 && p.shLate === true));
    const lg = await all('poslog', ['act', 'shiftLate']);
    assert.equal(lg.length, 1); assert.equal(lg[0].sale, late.id); assert.equal(lg[0].shift, S1);
    // ה-Z הסגור לא משתנה; X של המשמרת הסגורה – בלי המאוחרת (lateOut)
    assert.deepEqual(await get('posz/' + z.r.id), zd);
    const x1 = await zz(CASH, { op: 'x', shift: S1 });
    assert.deepEqual([x1.r.rep.n, x1.r.rep.sales, x1.r.rep.lateOut], [3, salesSum, 1]);
    // מכירה בלי רשת מהמשמרת הנוכחית – רגילה
    const now2 = await sell(CASH, { rs: true, soldAt: Date.now() });
    const n2 = await get('possale/' + now2.id);
    assert.deepEqual([n2.shift, n2.shLate, n2.lateTo], [S2, undefined, undefined]);
    // המשמרת הנוכחית: המאוחרת מוצגת בנפרד – לא ב-Z ולא במזומן
    const x2 = await zz(CASH, { op: 'x', shift: S2 });
    assert.deepEqual([x2.r.rep.n, x2.r.rep.sales, x2.r.rep.cash.sales, x2.r.rep.late.n, x2.r.rep.late.sales], [1, 4990, 4990, 1, 4990]);
    assert.equal(x2.r.rep.late.ids[0].id, late.id);
    const z2 = await zz(CASH, { op: 'close', shift: S2, counted: 50000 + 4990 });
    assert.equal(z2.r.rep.diff, 0); assert.equal(z2.r.rep.late.n, 1);
    assert.equal((await get('posz/' + z2.r.id)).late.n, 1);
  });

  it('מכירה בלי רשת שנמכרה בין משמרות / כשאין משמרת – המשמרת הפתוחה עכשיו, או בלי shift; מאוחרת שהגיעה כשאין משמרת – מוצגת במשמרת הבאה; מכירה מקוונת בלי משמרת – בלי shift', async () => {
    const s0 = await sell(CASH);
    assert.equal((await get('possale/' + s0.id)).shift, undefined);
    const S1 = (await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 })).r.shift;
    assert.equal(R(await zz(CASH, { op: 'close', shift: S1, counted: 50000 })), 'ok');
    // נמכרה בלי רשת במשמרת S1, הגיעה אחרי ה-Z כשאין משמרת פתוחה – shLate בלי lateTo; פתיחת המשמרת הבאה מצרפת אותה
    const tIn = (await get('posshift/' + S1)).openAt;
    const o0 = await sell(CASH, { off: true, soldAt: tIn });
    const ov = await get('possale/' + o0.id);
    assert.deepEqual([ov.shift, ov.shLate, ov.lateTo, ov.lateOrph], [S1, true, undefined, true]);
    assert.match((await all('poslog', ['act', 'shiftLate']))[0].note, /המשמרת הבאה/);
    const tGap = Date.now() + 10;
    await new Promise((r) => setTimeout(r, 30));
    const g0 = await sell(CASH, { off: true, soldAt: tGap });
    assert.equal((await get('possale/' + g0.id)).shift, undefined); // אין משמרת פתוחה
    const S2 = (await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 })).r.shift;
    const g1 = await sell(CASH, { off: true, soldAt: tGap });
    const v = await get('possale/' + g1.id);
    assert.deepEqual([v.shift, v.shLate], [S2, undefined]);
    assert.equal((await all('poslog', ['act', 'shiftLate'])).length, 1);
    assert.deepEqual([(await get('possale/' + o0.id)).lateTo, (await get('possale/' + o0.id)).lateOrph], [S2, false]);
    const x2 = await zz(CASH, { op: 'x', shift: S2 });
    assert.deepEqual([x2.r.rep.n, x2.r.rep.late.n, x2.r.rep.late.sales, x2.r.rep.late.ids[0].id], [1, 1, 4990, o0.id]);
    const z2 = await zz(CASH, { op: 'close', shift: S2, counted: 50000 + 4990 });
    assert.deepEqual([z2.r.rep.diff, z2.r.rep.late.n], [0, 1]);
    // משמרת שלישית – כבר לא מצרפת אותה שוב
    const S3 = (await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 })).r.shift;
    assert.equal((await get('possale/' + o0.id)).lateTo, S2);
    assert.equal((await zz(CASH, { op: 'x', shift: S3 })).r.rep.late, undefined);
  });

  it('משמרת פתוחה מלפני העדכון (בלי sv): גם מכירות / החזרות של הקופה בלי shift מאז הפתיחה נספרות', async () => {
    const S1 = (await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 })).r.shift;
    const sh = await get('posshift/' + S1);
    await set('posshift/' + S1, Object.assign({}, sh, { sv: null, openAt: sh.openAt - 1000 }));
    // השרת הישן: מכירה והחזרה בלי shift (צורה אמיתית)
    const at = Date.now();
    await set('possale/K1-000901', { id: 'K1-000901', dev: 'K1', gross: 6000, pm: { cash: 3000, card: 3000 }, chg: 0, st: 'ok', soldAt: at, at });
    await set('pospay/K1-000901-1', { sale: 'K1-000901', m: 'cash', amt: 3000, dev: 'K1', at });
    await set('posret/K1-R000901', { id: 'K1-R000901', dev: 'K1', amt: 500, refunds: [{ m: 'cash', src: 'cash', amt: 500 }], debtOff: 0, at });
    // של קופה אחרת / לפני הפתיחה – לא
    await set('possale/K2-000901', { id: 'K2-000901', dev: 'K2', gross: 7000, pm: { cash: 7000 }, st: 'ok', soldAt: at, at });
    await set('possale/K1-000900', { id: 'K1-000900', dev: 'K1', gross: 8000, pm: { cash: 8000 }, st: 'ok', soldAt: sh.openAt - 5000, at: sh.openAt - 5000 });
    // תשלום חוב מהשרת הישן: חוב 10 ₪ ששולם ב-20 ₪ (עודף 10 – רק בקבלה); ועוד אחד: 30 ₪ = אשראי 20 + מזומן 20 (עודף 10); ועוד אחד בלי קבלה – bad
    await set('ardoc/rcD-K1-901', { t: 'rc', gross: 1000 });
    await set('pospay/D-rcD-K1-901-1', { debtPay: 'rcD-K1-901', cust: 'c2', m: 'cash', amt: 2000, i: 1, dev: 'K1', at });
    await set('ardoc/rcD-K1-902', { t: 'rc', gross: 3000 });
    await set('pospay/D-rcD-K1-902-1', { debtPay: 'rcD-K1-902', cust: 'c2', m: 'card', amt: 2000, i: 1, dev: 'K1', at });
    await set('pospay/D-rcD-K1-902-2', { debtPay: 'rcD-K1-902', cust: 'c2', m: 'cash', amt: 2000, i: 2, dev: 'K1', at });
    await set('pospay/D-rcD-K1-903-1', { debtPay: 'rcD-K1-903', cust: 'c2', m: 'cash', amt: 5000, i: 1, dev: 'K1', at });
    await sell(CASH, { pays: [{ m: 'cash', amt: 4990 }] }); // השרת החדש – עם shift
    const x = await zz(CASH, { op: 'x', shift: S1 });
    const rep = x.r.rep;
    assert.deepEqual([rep.n, rep.sales, rep.rets, rep.bad], [2, 10990, 500, 1]);
    assert.deepEqual(rep.pay, { cash: 7990, card: 3000 });
    assert.deepEqual(rep.dpay, { cash: 1000 + 1000, card: 2000 });
    assert.equal(rep.cash.debt, 2000);
    assert.equal(rep.cash.expected, 50000 + 7990 + 2000 - 500);
  });

  // היתומה – מזהה שממוין אחרי כל ה-320 (שאילתה עם limit בלי סינון במסד הייתה מפספסת אותה)
  it('פתיחת משמרת: 320 מאוחרות שכבר שויכו + יתומה אחת (וגם יתומה של קופה אחרת) – רק היתומה של הקופה משויכת, בלי לגעת בשאר', async () => {
    await prep(async (d) => {
      for (let k = 0; k < 320; k += 160) {
        const b = d.batch();
        for (let i = k; i < k + 160; i++) {
          const id = 'K1-9' + String(i).padStart(5, '0');
          b.set(d.doc(P('possale/' + id)), { id, dev: 'K1', gross: 100, pm: { cash: 100 }, st: 'ok', shift: 'K1-S000001', shLate: true, lateTo: 'K1-S000002', lateOrph: false, soldAt: 1, at: 2 });
        }
        await b.commit();
      }
    });
    await set('possale/K1-999999', { id: 'K1-999999', dev: 'K1', gross: 777, pm: { cash: 777 }, st: 'ok', shift: 'K1-S000003', shLate: true, lateOrph: true, soldAt: 1, at: 3 });
    await set('possale/K2-099999', { id: 'K2-099999', dev: 'K2', gross: 555, pm: { cash: 555 }, st: 'ok', shift: 'K2-S000001', shLate: true, lateOrph: true, soldAt: 1, at: 3 });
    await set('posdev/K1', { lastShift: 3 }, true);
    const S4 = (await cash(CASH, { op: 'open', dev: 'K1', inst: INST1 })).r.shift;
    assert.equal(S4, 'K1-S000004');
    const o = await get('possale/K1-999999');
    assert.deepEqual([o.lateTo, o.lateOrph], [S4, false]);
    assert.deepEqual([(await get('possale/K2-099999')).lateOrph, (await get('possale/K2-099999')).lateTo], [true, undefined]);
    const moved = (await all('possale', ['lateTo', S4])).map((x) => x._id);
    assert.deepEqual(moved, ['K1-999999']);
    assert.equal((await all('possale', ['lateTo', 'K1-S000002'])).length, 320);
    const x = await zz(CASH, { op: 'x', shift: S4 });
    assert.deepEqual([x.r.rep.n, x.r.rep.late.n, x.r.rep.late.sales, x.r.rep.cash.expected], [0, 1, 777, 50000]);
  });
});
