'use strict';
// קופה נעולה ומוכר בקוד (16.12.2026): posAuth op 'owner' (קוד הבעלים לפתיחת קופה נעולה, מונה ונעילה נפרדים), op 'seller' (עובד בלי חשבון
// מקליד את קוד השעון שלו → אסימון חתום), posSale / posReturn עם ecTok (ec / ecn – רק מאסימון תקף; מזויף / ישן – המכירה נרשמת בלי מוכר).
// ומדריך הנעילה במכשיר (pos-lock.js – פונקציות טהורות). מול האמולטור.
process.env.FUNCTIONS_EMULATOR = 'true';
if (!process.env.CARD_ENC_KEY) process.env.CARD_ENC_KEY = Buffer.from('test-only-card-key-32-bytes-0000').toString('base64'); // מפתח דמה (כמו ensure-emulator-secrets)

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const H = require('./helpers');

const A = 'biz-lk';
const SUPER = 'lk_super', OWN = 'lk_own', MGR2 = 'lk_mgr2', KUPA = 'lk_kupa', LEAD = 'lk_lead', NOPOS = 'lk_none';
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false };
const W = (o) => Object.assign({}, NONE, o);
const INST1 = 'inst_aaaaaaaaaaaaaaaa';
const CFG = { cats: [{ id: 'c1', name: 'עובדים', kind: 'exp', beh: 'emp', subs: [{ id: 'e1', name: 'דנה' }, { id: 'e2', name: 'יוסי' }] }] };
const OWN_PIN = '4826';
const MIN = 60000;

let env, AU, CL, S, EC, G;
const PUSH = [];
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const P = (p) => `b/${A}/${p}`;
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(P(p)).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, v) { await prep((d) => d.doc(P(p)).set(v, { merge: true })); }
async function all(c) { let a = []; await prep(async (d) => { a = (await d.collection(P(c)).get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())); }); return a; }
const req = (uid, data) => ({ auth: { uid, token: { email: uid + '@x.invalid' } }, data: data || {} });
async function call(fn, uid, data) {
  try { return { ok: true, r: await fn(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
const R = (r) => (r.ok ? 'ok' : r.reason);
const auth = (u, d) => call(AU.call(), u, d);
const owner = (u, pin, dev) => auth(u, Object.assign({ op: 'owner' }, pin == null ? {} : { pin }, dev ? { dev } : {}));
const seller = (u, code, dev) => auth(u, Object.assign({ op: 'seller', code }, dev ? { dev } : {}));
const pos = (fn, u, d) => call(S.call[fn](), u, d);
let rq = 0;
const reqId = () => 'lk' + String(++rq).padStart(8, '0') + 's';
const sale = (o) => Object.assign({ reqId: reqId(), dev: 'K1', inst: INST1, soldAt: Date.now() - 1000, lines: [{ pid: 'p1', n: 'מטען', qty: 1, unit: 4990 }], pays: [{ m: 'cash', amt: 4990 }] }, o || {});
const logs = async (f) => (await all('poslog')).filter(f);
const flip = (tok) => { const [b, g] = tok.split('.'); return b + '.' + (g[0] === 'A' ? 'B' : 'A') + g.slice(1); }; // חתימה שונה (התו הראשון – ביטים מלאים)

async function seed() {
  await env.clearFirestore();
  PUSH.length = 0;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: A, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { pos: true } });
    b.set(d.doc(P('admins/' + OWN)), { email: 'o@x.invalid', own: true, perms: { pos: true, posMgr: true } });
    b.set(d.doc(P('staff/' + OWN)), { name: 'בעלים', role: 'manager', active: true, pushTokens: ['tok_own_' + 'x'.repeat(30)] });
    b.set(d.doc(P('admins/' + MGR2)), { email: 'm2@x.invalid', perms: { pos: true, posMgr: true } });
    b.set(d.doc(P('staff/' + KUPA)), { name: 'קופה', role: 'employee', active: true, perms: W({ pos: true }) }); // החשבון הייעודי של מחשב הקופה
    b.set(d.doc(P('staff/' + LEAD)), { name: 'אחראי', role: 'employee', active: true, perms: W({ posMgr: true }) });
    b.set(d.doc(P('staff/' + NOPOS)), { name: 'בלי', role: 'employee', active: true, perms: NONE });
    for (const [u, role] of [[OWN, 'admin'], [MGR2, 'admin'], [KUPA, 'worker'], [LEAD, 'worker'], [NOPOS, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(P('cfg/main')), { data: JSON.stringify(CFG) });
    b.set(d.doc(P('poscfg/main')), { type: 'general', v: {} });
    b.set(d.doc(P('posdev/K1')), { name: 'קופה K1', code: 'K1', br: 'b1', on: true, st: 'active', inst: INST1, lastSeq: 0, at: 1, appr: { by: 'seed', at: 1 } });
    b.set(d.doc(P('prod/p1')), { name: 'מטען', price: 49.9, q: { b1: 5 }, cat: 'c1' });
    await b.commit();
  });
  const sa = (x) => auth(SUPER, Object.assign({ bizId: A }, x));
  for (const [c, v] of [['e1', '2580'], ['e2', '3691']]) assert.equal(R(await sa({ op: 'ecSet', card: c, code: v })), 'ok');
}

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  AU = require('../functions/pos-auth.js')._core;
  CL = require('../functions/pos-clock.js')._core;
  S = require('../functions/pos-sale.js')._core;
  EC = require('../functions/lib/pos-ecode.js');
  G = require('../functions/lib/pos-gate.js');
  G.O.send = async (tokens, msg) => { PUSH.push({ tokens, msg }); };
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('קוד הבעלים לפתיחת קופה נעולה (posAuth op owner)', () => {
  beforeEach(seed);

  it('בלי קוד בעלים – has:false; אחרי שהבעלים קבע קוד – has:true. כל מי שבקופה; בלי הרשאת קופה – not-pos', async () => {
    let r = await owner(KUPA);
    assert.ok(r.ok, r.msg); assert.equal(r.r.has, false);
    assert.equal(R(await auth(OWN, { op: 'set', pin: OWN_PIN })), 'ok');
    r = await owner(KUPA);
    assert.equal(r.r.has, true);
    assert.equal(R(await owner(NOPOS)), 'not-pos');
    // מנהל שאינו בעלים (own) עם קוד – לא נחשב
    await put('admins/' + OWN, { own: false });
    assert.equal(R(await auth(MGR2, { op: 'set', pin: '7319' })), 'ok');
    assert.equal((await owner(KUPA)).r.has, false);
  });

  it('קוד נכון פותח ונרשם ביומן; קוד של מנהל שאינו בעלים / קוד שגוי – bad-pin; קלט לא תקין לא נספר', async () => {
    assert.equal(R(await auth(OWN, { op: 'set', pin: OWN_PIN })), 'ok');
    assert.equal(R(await auth(MGR2, { op: 'set', pin: '7319' })), 'ok');
    const ok = await owner(KUPA, OWN_PIN, 'K1');
    assert.ok(ok.ok, ok.msg);
    const lg = await logs((x) => x.k === 'pos-unlock');
    assert.equal(lg.length, 1); assert.equal(lg[0].by, KUPA); assert.equal(lg[0].own, OWN); assert.equal(lg[0].dev, 'K1');
    const b = await owner(KUPA, '7319');
    assert.equal(b.reason, 'bad-pin'); assert.match(b.msg, /נותרו 4/);
    assert.equal(R(await owner(KUPA, '12')), 'bad-pin');
    assert.equal(R(await owner(KUPA, 'abcd')), 'bad-pin');
    assert.equal((await get('poseclk/own_u_' + KUPA)).n, 1, 'רק הקוד השגוי (4 ספרות) נספר');
    assert.equal(await get('poseclk/u_' + KUPA), null, 'מונה נפרד מקודי העובדים');
    // הקוד של הבעלים עצמו לא נפגע (pospin.fails לא משתנה מניסיונות כאן)
    assert.ok(!((await get('pospin/' + OWN)).fails > 0));
  });

  it('5 שגויים → נעילה ל-5 דקות (גם קוד נכון נחסם), יומן והתראה למנהלים; נעילה נוספת בתוך 24 שעות → 30 דקות', async () => {
    assert.equal(R(await auth(OWN, { op: 'set', pin: OWN_PIN })), 'ok');
    for (let i = 0; i < 4; i++) assert.equal(R(await owner(KUPA, '1357', 'K1')), 'bad-pin');
    const r5 = await owner(KUPA, '1357', 'K1');
    assert.equal(r5.reason, 'code-locked'); assert.match(r5.msg, /5 דקות/);
    assert.equal(R(await owner(KUPA, OWN_PIN)), 'code-locked', 'בזמן נעילה גם קוד נכון נחסם');
    assert.equal((await logs((x) => x.k === 'own-lock')).length, 1);
    assert.equal((await logs((x) => x.k === 'pos-unlock')).length, 0);
    assert.equal(PUSH.length, 1); assert.match(PUSH[0].msg.title, /קוד בעלים/); assert.match(PUSH[0].msg.body, /K1/);
    // קודי העובדים לא ננעלו בגלל ניסיונות על קוד הבעלים
    assert.equal(R(await seller(KUPA, '2580')), 'ok');
    await put('poseclk/own_u_' + KUPA, { lockUntil: Date.now() - 1 });
    for (let i = 0; i < 5; i++) await owner(KUPA, '1357');
    const u = await get('poseclk/own_u_' + KUPA);
    assert.equal(u.lv, 2); assert.ok(u.lockUntil - Date.now() > 29 * MIN);
    await put('poseclk/own_u_' + KUPA, { lockUntil: Date.now() - 1 });
    assert.equal(R(await owner(KUPA, OWN_PIN)), 'ok');
  });

  it('תקרה לכל העסק: 20 שגויים ב-30 דקות → נעול בכל הקופות', async () => {
    assert.equal(R(await auth(OWN, { op: 'set', pin: OWN_PIN })), 'ok');
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 5; i++) await owner(KUPA, '1357');
      if (round < 3) await put('poseclk/own_u_' + KUPA, { lockUntil: 0, n: 0 });
    }
    assert.equal((await logs((x) => x.k === 'own-biz-lock')).length, 1);
    const r = await owner(LEAD, OWN_PIN);
    assert.equal(r.reason, 'code-locked');
  });
});

describe('מוכר בקוד (posAuth op seller) ואסימון', () => {
  beforeEach(seed);

  it('קוד נכון → כרטיס, שם ואסימון חתום; האסימון לא מכיל את הקוד; קוד שגוי נספר באותו מונה של השעון בקוד', async () => {
    const r = await seller(KUPA, '2580', 'K1');
    assert.ok(r.ok, r.msg);
    assert.equal(r.r.card, 'e1'); assert.equal(r.r.name, 'דנה');
    assert.ok(r.r.exp - Date.now() > 11 * 60 * MIN && r.r.exp - Date.now() <= 12 * 60 * MIN);
    const o = EC.tokOpen(A, r.r.tok);
    assert.ok(o.ok); assert.equal(o.p.u, KUPA); assert.equal(o.p.c, 'e1'); assert.equal(o.p.d, 'K1');
    assert.ok(!r.r.tok.includes('2580') && !Buffer.from(r.r.tok.split('.')[0], 'base64').toString().includes('2580'));
    assert.equal(EC.tokOpen('biz-other', r.r.tok).ok, false, 'עסק אחר – מפתח אחר');
    assert.equal(R(await seller(KUPA, '1357')), 'bad-code');
    assert.equal((await get('poseclk/u_' + KUPA)).n, 1);
    for (let i = 0; i < 3; i++) await call(CL.call(), KUPA, { op: 'code', code: '1357' });
    assert.equal(R(await seller(KUPA, '1357')), 'code-locked', 'השעון והמוכר – אותו מונה');
    assert.equal(R(await seller(KUPA, '2580')), 'code-locked');
    assert.equal(R(await seller(NOPOS, '2580')), 'not-pos');
    assert.equal(R(await seller(KUPA, '25')), 'bad-code');
  });

  it('כרטיס שהוסר מרשימת העובדים – no-card', async () => {
    await prep((d) => d.doc(P('cfg/main')).set({ data: JSON.stringify({ cats: [{ id: 'c1', beh: 'emp', subs: [{ id: 'e2', name: 'יוסי' }] }] }) }));
    assert.equal(R(await seller(KUPA, '2580')), 'no-card');
  });

  it('tokFits: משתמש אחר / קופה אחרת / לפני ההנפקה / אחרי התוקף – לא מתאים; מכירה בלי רשת שנמכרה בתוקף – מתקבלת עד 72 שעות', () => {
    const p = { u: 'u1', c: 'e1', n: 'x', d: 'K1', i: 1e12, e: 1e12 + 12 * 60 * MIN };
    const f = (o) => EC.tokFits(p, Object.assign({ uid: 'u1', dev: 'K1', soldAt: 1e12 + MIN, now: 1e12 + 2 * MIN, late: false }, o));
    assert.equal(f({}), null);
    assert.equal(f({ uid: 'u2' }), 'uid');
    assert.equal(f({ dev: 'K2' }), 'dev');
    assert.equal(f({ soldAt: 1e12 - 10 * MIN }), 'early');
    assert.equal(f({ now: p.e + 1, soldAt: p.e + 1 }), 'exp');
    assert.equal(f({ now: p.e + 60 * MIN, soldAt: p.e - MIN, late: true }), null);
    assert.equal(f({ now: p.e + 60 * MIN, soldAt: p.e - MIN, late: false }), 'exp');
    assert.equal(f({ now: p.e + 73 * 60 * MIN, soldAt: p.e - MIN, late: true }), 'exp');
  });
});

describe('posSale / posReturn עם מוכר (ecTok)', () => {
  beforeEach(seed);

  it('בלי אסימון – כמו היום (אין ec / ecn); עם אסימון – ec, ecn ו-cashier נשאר המשתמש המחובר', async () => {
    const a = await pos('posSale', KUPA, sale());
    assert.ok(a.ok, a.msg);
    const sa = await get('possale/' + a.r.id);
    assert.equal(sa.cashier, KUPA); assert.equal(sa.ec, undefined); assert.equal(sa.ecn, undefined);
    const t = (await seller(KUPA, '3691', 'K1')).r.tok;
    const b = await pos('posSale', KUPA, sale({ ecTok: t }));
    assert.ok(b.ok, b.msg);
    assert.equal(b.r.ec, 'e2'); assert.equal(b.r.ecn, 'יוסי'); assert.ok(!b.r.warn.includes('seller-drop'));
    const sb = await get('possale/' + b.r.id);
    assert.equal(sb.cashier, KUPA); assert.equal(sb.ec, 'e2'); assert.equal(sb.ecn, 'יוסי');
    assert.deepEqual(await get('possale/' + a.r.id), sa, 'מכירה קודמת לא השתנתה');
    // שליחה חוזרת (אותו reqId) – אותה תשובה
    const again = await pos('posSale', KUPA, Object.assign(sale(), { reqId: sb.reqId, ecTok: t }));
    assert.equal(again.r.dup, true); assert.equal(again.r.ec, 'e2');
  });

  it('אסימון מזויף / שונה / של משתמש אחר / של קופה אחרת / של עובד שהקוד שלו הוסר – המכירה נרשמת בלי מוכר, warn ויומן', async () => {
    const t = (await seller(KUPA, '2580', 'K1')).r.tok;
    const [body, sig] = t.split('.');
    const fake = Buffer.from(JSON.stringify({ v: 1, b: A, u: KUPA, c: 'e2', n: 'יוסי', d: 'K1', i: Date.now(), e: Date.now() + 1e6 })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const other = EC.tokSign(A, { u: KUPA, c: 'e2', n: 'יוסי', d: 'K1', i: Date.now(), e: Date.now() + 1e6 }, Buffer.from('another-test-key-32-bytes-000000').toString('base64'));
    const cases = [
      ['sig', fake + '.' + sig],                                        // גוף אחר עם החתימה המקורית
      ['sig', flip(body + '.' + sig)],
      ['sig', other],                                                   // חתום במפתח אחר
      ['format', 'not-a-token'],
      ['uid', (await seller(LEAD, '2580', 'K1')).r.tok],                // הונפק למשתמש אחר
      ['dev', (await seller(KUPA, '2580', 'K2')).r.tok],                // לקופה אחרת
    ];
    for (const [why, tok] of cases) {
      const r = await pos('posSale', KUPA, sale({ ecTok: tok }));
      assert.ok(r.ok, why + ': ' + r.msg);
      assert.equal(r.r.ec, undefined, why); assert.ok(r.r.warn.includes('seller-drop'), why);
      const s = await get('possale/' + r.r.id);
      assert.equal(s.ec, undefined, why); assert.equal(s.ecn, undefined, why);
      const lg = await logs((x) => x.act === 'ecBad' && x.sale === r.r.id);
      assert.equal(lg.length, 1, why); assert.equal(lg[0].note, why);
    }
    // הקוד של העובד הוסר אחרי ההנפקה – מכירה מקוונת בלי מוכר; מכירה מהתור (off) שנמכרה בזמן התוקף – עם המוכר
    await auth(SUPER, { bizId: A, op: 'ecDel', card: 'e1' });
    const g = await pos('posSale', KUPA, sale({ ecTok: t }));
    assert.equal(g.r.ec, undefined); assert.equal((await logs((x) => x.act === 'ecBad' && x.sale === g.r.id))[0].note, 'gone');
    const o = await pos('posSale', KUPA, sale({ ecTok: t, off: true }));
    assert.equal(o.r.ec, 'e1');
    // שדה ec / ecn ישיר מהקופה – נדחה (רק מתוך אסימון)
    assert.equal(R(await pos('posSale', KUPA, sale({ ec: 'e2', ecn: 'יוסי' }))), 'bad-input');
  });

  it('אסימון שפג: מכירה מקוונת – בלי מוכר; מכירה בלי רשת שנמכרה בתוקף – עם המוכר', async () => {
    const now = Date.now();
    const old = EC.tokSign(A, { u: KUPA, c: 'e1', n: 'דנה', d: 'K1', i: now - 13 * 60 * MIN, e: now - 60 * MIN }, process.env.CARD_ENC_KEY);
    const a = await pos('posSale', KUPA, sale({ ecTok: old }));
    assert.equal(a.r.ec, undefined); assert.equal((await logs((x) => x.act === 'ecBad' && x.sale === a.r.id))[0].note, 'exp');
    const b = await pos('posSale', KUPA, sale({ ecTok: old, off: true, soldAt: now - 2 * 60 * MIN }));
    assert.equal(b.r.ec, 'e1');
  });

  it('החזרה עם מוכר: posret.ec / ecn; by נשאר המשתמש המחובר; מזויף – בלי מוכר', async () => {
    const s = await pos('posSale', LEAD, sale({ lines: [{ pid: 'p1', n: 'מטען', qty: 3, unit: 4990 }], pays: [{ m: 'cash', amt: 14970 }] }));
    assert.ok(s.ok, s.msg);
    const t = (await seller(LEAD, '2580', 'K1')).r.tok;
    const ret = (o) => Object.assign({ reqId: reqId(), dev: 'K1', inst: INST1, why: 'לא מתאים', tag: true, sale: s.r.id, items: [{ i: 0, qty: 1 }] }, o);
    const r = await pos('posReturn', LEAD, ret({ ecTok: t }));
    assert.ok(r.ok, r.msg);
    assert.equal(r.r.ec, 'e1'); assert.equal(r.r.ecn, 'דנה');
    const d = await get('posret/' + r.r.id);
    assert.equal(d.by, LEAD); assert.equal(d.ec, 'e1'); assert.equal(d.ecn, 'דנה');
    const f = await pos('posReturn', LEAD, ret({ ecTok: flip(t) }));
    assert.ok(f.ok, f.msg);
    assert.equal((await get('posret/' + f.r.id)).ec, undefined); assert.deepEqual(f.r.warn, ['seller-drop']);
    // quote – לא בודק אסימון ולא נכשל בגללו
    assert.equal(R(await pos('posReturn', LEAD, { op: 'quote', dev: 'K1', sale: s.r.id, items: [{ i: 0, qty: 1 }], ecTok: 'x' })), 'ok');
  });
});

describe('נעילת הקופה במכשיר (pos-lock.js – פונקציות טהורות)', () => {
  const L = () => {
    const g = globalThis, keep = { window: g.window };
    g.window = g;
    try {
      const f = path.join(H.ROOT, '..', 'app-source', 'www', 'pos-lock.js');
      delete require.cache[require.resolve(f)];
      require(f);
      return g._posLock;
    } finally { if (keep.window === undefined) delete g.window; else g.window = keep.window; }
  };
  it('מסכים מותרים בזמן נעילה: הקופה, שעון הנוכחות, המשמרת; כל השאר → הקופה', () => {
    const X = L();
    for (const v of ['pos', 'posClk', 'posShift']) assert.equal(X.allowed(v), true, v);
    for (const v of ['home', 'wk', 'posAdm', 'posStaff', 'posHw', 'settings', 'more', 'inc', 'tk', '', undefined]) assert.equal(X.allowed(v), false, String(v));
  });
  it('מצב הנעילה במכשיר – לכל עסק בנפרד; ערך פגום = לא נעול', () => {
    const X = L();
    const st = { 'lp-pos-lock': JSON.stringify({ b1: { on: true, at: 5, by: 'u1' }, b2: { on: false } }) };
    const ls = (k) => (k in st ? st[k] : null);
    assert.equal(X.isOn(ls, 'b1'), true);
    assert.equal(X.isOn(ls, 'b2'), false);
    assert.equal(X.isOn(ls, 'b3'), false);
    assert.equal(X.isOn(() => '{bad', 'b1'), false);
    assert.equal(X.isOn(ls, ''), false);
    const w = X.put(ls, 'b3', { on: true, at: 9, by: 'u2' });
    assert.deepEqual(JSON.parse(w), { b1: { on: true, at: 5, by: 'u1' }, b2: { on: false }, b3: { on: true, at: 9, by: 'u2' } });
    assert.deepEqual(JSON.parse(X.put(ls, 'b1', null)), { b2: { on: false } });
  });
  it('המוכר הנוכחי: פג אחרי 15 דקות בלי שימוש, או כשהאסימון פג, או בעסק / משתמש אחר', () => {
    const X = L();
    const now = 1e12, s = { biz: 'b1', uid: 'u1', card: 'e1', name: 'דנה', tok: 'x', exp: now + 60 * MIN, last: now - 5 * MIN };
    assert.equal(X.sellerOk(s, 'b1', 'u1', now), true);
    assert.equal(X.sellerOk(Object.assign({}, s, { last: now - 16 * MIN }), 'b1', 'u1', now), false);
    assert.equal(X.sellerOk(Object.assign({}, s, { exp: now - 1 }), 'b1', 'u1', now), false);
    assert.equal(X.sellerOk(s, 'b2', 'u1', now), false);
    assert.equal(X.sellerOk(s, 'b1', 'u2', now), false);
    assert.equal(X.sellerOk(null, 'b1', 'u1', now), false);
  });
});
