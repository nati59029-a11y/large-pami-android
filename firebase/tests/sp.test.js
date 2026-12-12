'use strict';
// ספיישל פרינט (29.11.2026, שלב 3): spCust, spCfgSet, spLoad, spUse, spVoid, spAdj, spImport – מול אמולטור Firestore.
// הפונקציות רצות בתוך תהליך הבדיקה (כמו daily-rep.test.js), דרך _core.call, כדי לשלוט בשעון (now) ובנקודת ההרחבה למיילים (hook).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const A = 'biz-spf', B = 'biz-spf2', OFF = 'biz-spf-off', SUS = 'biz-spf-sus';
const MGR = 'f_mgr', EMP = 'f_emp', NOS = 'f_nos', OLD = 'f_old', OUT = 'f_out', MB = 'f_mb', EB = 'f_eb', MOFF = 'f_moff', MSUS = 'f_msus', SUPER = 'f_super', LE = 'f_legacy';
let env, SP, C;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function count(p, f) { let n = 0; await prep(async (d) => { let q = d.collection(p); if (f) q = q.where(f[0], '==', f[1]); n = (await q.get()).size; }); return n; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data === undefined ? {} : data });
let HOOK = [];
const hook = { after: async (info) => { HOOK.push(info); return { st: 'test', kind: info.kind }; } };
async function call(fn, uid, data, o) {
  try { return { ok: true, r: await SP.call[fn](Object.assign({ hook }, o || {}))(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
let n = 0;
const rid = () => 'req' + Date.now().toString(36) + '_' + (n++);
const NOW = Date.UTC(2026, 10, 29, 10, 0);

async function seed() {
  await env.clearFirestore();
  HOOK = [];
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    const biz = (id, sp, status) => b.set(d.doc('b/' + id), { name: id, status: status || 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { sp } });
    biz(A, true); biz(B, true); biz(OFF, false); biz(SUS, true, 'suspended');
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.example' });
    b.set(d.doc(`b/${A}/staff/${EMP}`), { name: 'דנה', role: 'employee', active: true, perms: { sp: true } });
    b.set(d.doc(`b/${A}/staff/${NOS}`), { name: 'יוסי', role: 'employee', active: true, perms: { sp: false, bake: true } });
    b.set(d.doc(`b/${A}/staff/${OLD}`), { name: 'ותיק', role: 'employee', active: true });
    b.set(d.doc(`b/${A}/staff/${OUT}`), { name: 'מושבת', role: 'employee', active: false, perms: { sp: true } });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.example' });
    b.set(d.doc(`b/${B}/staff/${EB}`), { name: 'אחר', role: 'employee', active: true, perms: { sp: true } });
    b.set(d.doc(`b/${OFF}/admins/${MOFF}`), { email: 'mo@x.example' });
    b.set(d.doc(`b/${SUS}/admins/${MSUS}`), { email: 'ms@x.example' });
    for (const [u, bz, role] of [[MGR, A, 'admin'], [EMP, A, 'worker'], [NOS, A, 'worker'], [OLD, A, 'worker'], [OUT, A, 'worker'], [MB, B, 'admin'], [EB, B, 'worker'], [MOFF, OFF, 'admin'], [MSUS, SUS, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: bz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    // לארג' פעמי במצב legacy (שורש), עם התוספת מופעלת – השרת חייב לדחות
    b.set(d.doc('b/largpeami'), { name: 'ל', status: 'active', dataRoot: 'legacy', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { sp: true } });
    b.set(d.doc('admins/' + LE), { email: 'le@x.example' });
    // כרטיסייה של עסק B (לבדיקת דליפה בין עסקים)
    b.set(d.doc(`b/${B}/spp/pb`), { c: 'cb', t: 'basic', tn: 'בסיס A4', start: '2026-01-01', exp: '2031-01-01', price: 80000, bal: 80000, pay: 10, nt: {}, at: 1, by: MB });
    await b.commit();
  });
}
// לקוח + כרטיסייה בעסק A דרך השרת
async function sell(t, o) {
  const r = await call('spLoad', MGR, Object.assign({ cust: { n: 'לקוח ' + (n++), ph: '050-1234567', em: 'c@x.example' }, t: t || 'basic', start: '2026-11-01', reqId: rid() }, o || {}), { now: NOW });
  assert.ok(r.ok, JSON.stringify(r));
  return r.r;
}
const print = (p, o, uid) => call('spUse', uid || EMP, Object.assign({ p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, o || {}), { now: NOW });

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  SP = require('../functions/sp.js')._core;
  C = require('../functions/lib/sp-calc.js');
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('ספיישל פרינט – הרשאות', () => {
  it('חסומים: אורח, עובד בלי sp, עובד ישן בלי perms, עובד מושבת, תוספת כבויה, עסק מושהה, legacy', async () => {
    const pk = await sell();
    const data = { p: pk.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() };
    assert.equal((await call('spUse', null, data)).code, 'unauthenticated');
    assert.equal((await call('spUse', NOS, data)).reason, 'no-perm');
    assert.equal((await call('spUse', OLD, data)).reason, 'no-perm');
    assert.equal((await call('spUse', OUT, data)).reason, 'staff-disabled');
    assert.equal((await call('spCust', MOFF, { op: 'add', n: 'x', reqId: rid() })).reason, 'feature-off');
    assert.equal((await call('spCust', MSUS, { op: 'add', n: 'x', reqId: rid() })).reason, 'biz-suspended');
    assert.equal((await call('spCust', LE, { op: 'add', n: 'x', reqId: rid() })).reason, 'legacy');
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000, 'שום חיוב לא עבר');
  });
  it('עסק זר: bizId של עסק אחר נדחה; כרטיסייה של עסק אחר לא נמצאת (אין דליפה)', async () => {
    const pk = await sell();
    assert.equal((await call('spUse', EB, { bizId: A, p: pk.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() })).reason, 'foreign-biz');
    assert.equal((await call('spUse', EB, { p: pk.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() })).reason, 'no-pack');
    assert.equal((await call('spUse', EMP, { p: 'pb', size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() })).reason, 'no-pack');
    assert.equal((await get(`b/${B}/spp/pb`)).bal, 80000);
    // מנהל־על בוחר עסק
    const s = await call('spUse', SUPER, { bizId: B, p: 'pb', size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() });
    assert.ok(s.ok, JSON.stringify(s));
    assert.equal((await get(`b/${B}/spp/pb`)).bal, 78400);
  });
  it('מנהל בלבד: spVoid, spAdj, spCfgSet, spImport, מחיקת לקוח – עובד עם sp נחסם', async () => {
    const pk = await sell();
    const u = await print(pk.p);
    assert.ok(u.ok);
    assert.equal((await call('spVoid', EMP, { l: u.r.id, reqId: rid() })).reason, 'not-manager');
    assert.equal((await call('spAdj', EMP, { p: pk.p, delta: 100, note: 'x', reqId: rid() })).reason, 'not-manager');
    assert.equal((await call('spCfgSet', EMP, { biz: { name: 'x' } })).reason, 'not-manager');
    assert.equal((await call('spImport', EMP, { mode: 'c', rows: [['x']], reqId: rid() })).reason, 'not-manager');
    assert.equal((await call('spCust', EMP, { op: 'del', id: pk.c })).reason, 'not-manager');
    // עובד עם sp: לקוח חדש, עדכון, מכירה והדפסה – מותר
    const c = await call('spCust', EMP, { op: 'add', n: 'רותי', reqId: rid() });
    assert.ok(c.ok);
    assert.ok((await call('spCust', EMP, { op: 'set', id: c.r.id, ph: '052-0000000', noMail: true })).ok);
    assert.ok((await call('spLoad', EMP, { c: c.r.id, t: 'inst', reqId: rid() }, { now: NOW })).ok);
  });
});

describe('ספיישל פרינט – לקוחות והגדרות', () => {
  it('spCust: הוספה (אותו reqId = לקוח אחד), עדכון, קלט לא תקין, מחיקה רכה רק בלי כרטיסיות', async () => {
    const r1 = rid();
    const a = await call('spCust', MGR, { op: 'add', n: ' שרה ', ph: '03-1234567', em: 's@x.example', reqId: r1 });
    const a2 = await call('spCust', MGR, { op: 'add', n: 'שרה', reqId: r1 });
    assert.ok(a.ok && a2.ok && a2.r.dup && a.r.id === a2.r.id);
    assert.equal(await count(`b/${A}/spc`), 1);
    const d = await get(`b/${A}/spc/${a.r.id}`);
    assert.equal(d.n, 'שרה'); assert.equal(d.noMail, false); assert.equal(d.by, MGR);
    assert.equal((await call('spCust', MGR, { op: 'add', n: '', reqId: rid() })).reason, 'bad-name');
    assert.equal((await call('spCust', MGR, { op: 'add', n: 'x', em: 'a@b', reqId: rid() })).reason, 'bad-email');
    assert.equal((await call('spCust', MGR, { op: 'add', n: 'x', em: 'a@b.co\r\nBcc: z@z.co', reqId: rid() })).reason, 'bad-email');
    assert.equal((await call('spCust', MGR, { op: 'add', n: 'x', ph: 'abc', reqId: rid() })).reason, 'bad-phone');
    assert.equal((await call('spCust', MGR, { op: 'add', n: 'x', reqId: 'short' })).reason, 'bad-req');
    assert.equal((await call('spCust', MGR, { op: 'add', n: 'x', reqId: rid(), admin: true })).reason, 'bad-input');
    assert.equal((await call('spCust', MGR, { op: 'zap' })).reason, 'bad-op');
    assert.equal((await call('spCust', MGR, { op: 'set', id: 'nope', n: 'x' })).reason, 'no-cust');
    assert.ok((await call('spCust', MGR, { op: 'set', id: a.r.id, noMail: true })).ok);
    assert.equal((await get(`b/${A}/spc/${a.r.id}`)).noMail, true);
    const pk = await sell();
    // 2.12.2026: מחיקה רכה גם ללקוח עם חבילות – החבילה והיומן לא משתנים
    const pk0 = await get(`b/${A}/spp/${pk.p}`), nl0 = await count(`b/${A}/spl`);
    assert.ok((await call('spCust', MGR, { op: 'del', id: pk.c })).ok);
    assert.deepEqual(await get(`b/${A}/spp/${pk.p}`), pk0);
    assert.equal(await count(`b/${A}/spl`), nl0);
    assert.equal((await get(`b/${A}/spc/${pk.c}`)).off, true);
    assert.ok((await call('spCust', MGR, { op: 'del', id: a.r.id })).ok);
    const del = await get(`b/${A}/spc/${a.r.id}`);
    assert.equal(del.off, true); assert.equal(del.n, 'שרה', 'מחיקה רכה – הרשומה נשארת');
    assert.equal((await call('spLoad', MGR, { c: a.r.id, t: 'basic', reqId: rid() })).reason, 'no-cust');
  });
  it('spCfgSet: סוגים ופריטים נשמרים ומשמשים לחישוב; קלט לא תקין; סוג שנמכר לא נמחק; מייל עוד לא זמין', async () => {
    const types = C.defTypes();
    types.a5 = { n: 'A5 מיוחד', price: 300, pay: 3, c: 0.4, b: null, thin: 0.1, thick: 0.3, col: '#ff00aa', ic: '⭐' };
    const items = [{ id: 'lam', name: 'למינציה', price: 1.5, mode: 'page' }, { id: 'bc', name: 'כרטיסי ביקור', price: 0.2, mode: 'unit', pk: 'a5' }];
    const r = await call('spCfgSet', MGR, { types, items, biz: { name: 'ספיישל פרינט', phone: '03-0000000', email: 'sp@x.example' } });
    assert.ok(r.ok, JSON.stringify(r));
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.equal(cfg.types.a5.price, 300); assert.equal(cfg.items.length, 2 + 19, 'שמירה ראשונה: + פריטי ההגירה (1.12.2026)'); assert.ok(['lam', 'bc'].every((x) => cfg.items.some((i) => i.id === x))); assert.equal(cfg.biz.name, 'ספיישל פרינט');
    const pk = await sell('a5');
    assert.equal(pk.price, 30000);
    const u = await print(pk.p, { qty: 20, paper: 'thin', item: 'lam' });
    assert.ok(u.ok, JSON.stringify(u));
    assert.equal(u.r.cost, C.totAg({ size: 'A4', mode: 'c', paper: 'thin', qty: 20, item: 'lam', iq: 1 }, types.a5, items)); // 20×(0.4+0.1) + 20×1.5 = 40
    assert.equal(u.r.cost, 4000);
    const bc = await print(pk.p, { act: 'bc', qty: 100 });
    assert.ok(bc.ok, JSON.stringify(bc)); assert.equal(bc.r.cost, 2000);
    assert.equal((await get(`b/${A}/spl/${bc.r.id}`)).actName, 'כרטיסי ביקור');
    // סוג שנמכר ממנו – לא נמחק
    const t2 = C.defTypes();
    assert.equal((await call('spCfgSet', MGR, { types: t2, items: [] })).reason, 'type-in-use');
    for (const bad of [{ x: { n: 'a', price: 0, c: 1 } }, { x: { n: 'a', price: 5, c: null, b: null } }, { 'bad key': { n: 'a', price: 5, c: 1 } }, { x: { n: 'a', price: 5, c: 1, col: 'red;background:url(x)' } }, { x: { n: 'a', price: 5, c: -1 } }, {}]) {
      assert.equal((await call('spCfgSet', MGR, { types: bad })).reason, 'bad-types', JSON.stringify(bad));
    }
    assert.equal((await call('spCfgSet', MGR, { items: [{ id: 'z', name: 'z', price: 1, mode: 'unit', pk: 'nope' }] })).reason, 'bad-items');
    assert.equal((await call('spCfgSet', MGR, { items: [{ id: 'z', name: 'z', price: 1, mode: 'x' }] })).reason, 'bad-items');
    assert.equal((await call('spCfgSet', MGR, { biz: { email: 'x\r\n@y.co' } })).reason, 'bad-biz');
    // שלב 4: הגדרות המייל נבדקות ב-lib/sp-mail.js (cfgMail) – מבנה שגוי נדחה (bad-mail); תקין נשמר מלא, עם ברירות המחדל
    assert.equal((await call('spCfgSet', MGR, { mail: { use: 'auto' } })).reason, 'bad-mail');
    assert.equal((await call('spCfgSet', MGR, { mail: { modes: { low: 'ask' } } })).reason, 'bad-mail');
    assert.equal((await call('spCfgSet', EMP, { mail: { modes: { use: 'auto' } } })).reason, 'not-manager');
    assert.ok((await call('spCfgSet', MGR, { mail: { modes: { use: 'auto' }, inc: { hist: false } } })).ok);
    assert.deepEqual((await get(`b/${A}/spcfg/main`)).mail, { modes: { use: 'auto', load: 'auto', void: 'ask', adj: 'ask', low: 'off', exp: 'off' }, inc: { bal: true, hist: false, exp: true, link: true }, name: '' });
    assert.equal((await call('spCfgSet', MGR, { other: 1 })).reason, 'bad-input');
  });
});

describe('ספיישל פרינט – איש קשר וסימון תשלום (12.12)', () => {
  it('spCust: איש קשר (שם + טלפון) בהוספה ובעדכון, ריק מוחק, קלט לא תקין נדחה', async () => {
    const a = await call('spCust', EMP, { op: 'add', n: 'דפוס', cn: ' משה ', cph: '052-1111111', reqId: rid() });
    assert.ok(a.ok);
    let d = await get(`b/${A}/spc/${a.r.id}`);
    assert.equal(d.cn, 'משה'); assert.equal(d.cph, '052-1111111');
    assert.ok((await call('spCust', EMP, { op: 'set', id: a.r.id, cn: 'יעקב', cph: '' })).ok);
    d = await get(`b/${A}/spc/${a.r.id}`);
    assert.equal(d.cn, 'יעקב'); assert.equal(d.cph, ''); assert.equal(d.n, 'דפוס');
    assert.equal((await call('spCust', EMP, { op: 'set', id: a.r.id, cph: 'abc' })).reason, 'bad-phone');
    assert.equal((await call('spCust', EMP, { op: 'set', id: a.r.id, cn: 'x'.repeat(81) })).reason, 'bad-name');
    assert.equal((await call('spCust', EMP, { op: 'set', id: a.r.id, cn: 5 })).reason, 'bad-name');
  });
  it('spCust paid: עובד sp מסמן ומבטל; היתרה והיומן לא משתנים; בלי הרשאה / קלט שגוי – נדחה', async () => {
    const pk = await sell();
    const p0 = await get(`b/${A}/spp/${pk.p}`), nl0 = await count(`b/${A}/spl`);
    assert.equal(p0.paid, undefined, 'חבילה חדשה בלי סימון = לא שולם');
    const r = await call('spCust', EMP, { op: 'paid', p: pk.p, paid: true });
    assert.ok(r.ok); assert.equal(r.r.paid, true);
    let p1 = await get(`b/${A}/spp/${pk.p}`);
    assert.equal(p1.paid, true); assert.equal(p1.paidBy, EMP); assert.ok(p1.paidAt > 0);
    assert.equal(p1.bal, p0.bal); assert.equal(p1.price, p0.price); assert.equal(p1.exp, p0.exp);
    assert.equal(await count(`b/${A}/spl`), nl0);
    assert.ok((await call('spCust', MGR, { op: 'paid', p: pk.p, paid: false })).ok);
    p1 = await get(`b/${A}/spp/${pk.p}`);
    assert.equal(p1.paid, false); assert.equal(p1.paidBy, MGR);
    assert.equal((await call('spCust', NOS, { op: 'paid', p: pk.p, paid: true })).reason, 'no-perm');
    assert.equal((await call('spCust', MB, { op: 'paid', p: pk.p, paid: true })).reason, 'no-pack', 'עסק אחר לא רואה את החבילה');
    assert.equal((await call('spCust', EMP, { op: 'paid', p: 'nope', paid: true })).reason, 'no-pack');
    assert.equal((await call('spCust', EMP, { op: 'paid', p: pk.p, paid: 'yes' })).reason, 'bad-input');
    assert.equal((await call('spCust', EMP, { op: 'paid', p: pk.p, paid: true, bal: 1 })).reason, 'bad-input');
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, p0.bal);
  });
  it('spLoad paid: סימון "שולם" כבר במכירה; ערך לא בוליאני נדחה', async () => {
    const pk = await sell('basic', { paid: true });
    const d = await get(`b/${A}/spp/${pk.p}`);
    assert.equal(d.paid, true); assert.equal(d.paidBy, MGR);
    const pk2 = await sell('basic', { paid: false });
    assert.equal((await get(`b/${A}/spp/${pk2.p}`)).paid, undefined);
    assert.equal((await call('spLoad', MGR, { cust: { n: 'x' }, t: 'basic', paid: 1, reqId: rid() }, { now: NOW })).reason, 'bad-input');
  });
});

describe('ספיישל פרינט – כסף', () => {
  it('spLoad: יתרת פתיחה = מחיר הסוג באגורות, תוקף 5 שנים, אותו reqId = מכירה אחת', async () => {
    const r = rid();
    const a = await call('spLoad', MGR, { cust: { n: 'דני' }, t: 'inst', start: '2024-02-29', reqId: r }, { now: NOW });
    const b = await call('spLoad', MGR, { cust: { n: 'דני' }, t: 'inst', start: '2024-02-29', reqId: r }, { now: NOW });
    assert.ok(a.ok && b.ok && b.r.dup, JSON.stringify(b));
    assert.equal(a.r.p, b.r.p);
    assert.equal(await count(`b/${A}/spp`), 1); assert.equal(await count(`b/${A}/spc`), 1); assert.equal(await count(`b/${A}/spl`), 1);
    const p = await get(`b/${A}/spp/${a.r.p}`);
    assert.deepEqual([p.price, p.bal, p.exp, p.t, p.c], [480000, 480000, '2029-02-28', 'inst', a.r.c]);
    const l = await get(`b/${A}/spl/${a.r.id}`);
    assert.deepEqual([l.k, l.amt, l.bal, l.p], ['load', 480000, 480000, a.r.p]);
    assert.equal((await call('spLoad', MGR, { cust: { n: 'x' }, t: 'nope', reqId: rid() })).reason, 'bad-type');
    assert.equal((await call('spLoad', MGR, { cust: { n: 'x' }, t: 'basic', start: '31/12/2026', reqId: rid() })).reason, 'bad-start');
    assert.equal((await call('spLoad', MGR, { t: 'basic', reqId: rid() })).reason, 'no-cust');
    assert.equal((await call('spLoad', MGR, { c: 'nope', t: 'basic', reqId: rid() })).reason, 'no-cust');
    assert.equal((await call('spLoad', MGR, { cust: { n: 'x' }, t: 'basic', price: 1, reqId: rid() })).reason, 'bad-input', 'מחיר לא מגיע מהאפליקציה');
  });
  it('spUse: העלות מחושבת בשרת (לא מהאפליקציה); יתרה; מינימום; צבע/ש"ל; תוקף; כמות לא תקינה', async () => {
    const pk = await sell();
    const u = await print(pk.p, { size: 'A3', mode: 'c', paper: 'thick', qty: 21 }); // 21×(1.6+1.0) = 54.60
    assert.ok(u.ok, JSON.stringify(u));
    assert.equal(u.r.cost, 5460); assert.equal(u.r.bal, 80000 - 5460);
    const l = await get(`b/${A}/spl/${u.r.id}`);
    assert.deepEqual([l.k, l.cost, l.amt, l.bal, l.qty, l.size, l.by, l.void, l.c], ['use', 5460, -5460, 74540, 21, 'A3', EMP, false, pk.c]);
    assert.equal((await print(pk.p, { cost: 1 })).reason, 'bad-input');
    assert.equal((await print(pk.p, { qty: 19 })).reason, 'min-pages');
    assert.equal((await print(pk.p, { qty: 2.5 })).reason, 'bad-qty');
    assert.equal((await print(pk.p, { qty: '20' })).reason, 'bad-qty');
    assert.equal((await print(pk.p, { mode: 'x' })).reason, 'bad-mode');
    assert.equal((await print(pk.p, { size: 'A2' })).reason, 'bad-size');
    assert.equal((await print(pk.p, { paper: 'gold' })).reason, 'bad-paper');
    assert.equal((await print(pk.p, { note: 'x'.repeat(201) })).reason, 'bad-note');
    assert.equal((await print(pk.p, { qty: 100000 })).reason, 'low-balance');
    const bw = await sell('bw');
    assert.equal((await print(bw.p, { mode: 'c' })).reason, 'no-color');
    const ads = await sell('ads');
    assert.equal((await print(ads.p, { mode: 'b' })).reason, 'no-bw');
    // תוקף: 5 שנים מ-1.11.2026 → 1.11.2031 בתוקף, 2.11.2031 פג
    assert.ok((await call('spUse', EMP, { p: pk.p, size: 'A4', mode: 'b', paper: 'reg', qty: 20, reqId: rid() }, { now: Date.UTC(2031, 10, 1, 10) })).ok);
    assert.equal((await call('spUse', EMP, { p: pk.p, size: 'A4', mode: 'b', paper: 'reg', qty: 20, reqId: rid() }, { now: Date.UTC(2031, 10, 2, 10) })).reason, 'expired');
    // ירידה ל-10% (פעם אחת): low:true רק בחציית הסף
    const small = await sell('basic');
    const big = await print(small.p, { qty: 900 }); // 900×0.8 = 720 → נשאר 80 = 10% בדיוק
    assert.ok(big.ok && big.r.low === true && big.r.bal === 8000, JSON.stringify(big));
    const more = await print(small.p, { qty: 20 });
    assert.ok(more.ok && more.r.low === false);
  });
  it('אותו reqId פעמיים = חיוב אחד; אותו reqId לפעולה אחרת = reqid-reused', async () => {
    const pk = await sell();
    const r = rid();
    const a = await print(pk.p, { reqId: r });
    const b = await print(pk.p, { reqId: r });
    assert.ok(a.ok && b.ok && b.r.dup === true && b.r.cost === a.r.cost && b.r.bal === a.r.bal, JSON.stringify(b));
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000 - 1600);
    assert.equal(await count(`b/${A}/spl`, ['k', 'use']), 1);
    const other = await sell();
    assert.equal((await print(other.p, { reqId: r })).reason, 'reqid-reused');
    assert.equal((await call('spAdj', MGR, { p: pk.p, delta: 5, note: 'x', reqId: r })).reason, 'reqid-reused');
    assert.equal((await get(`b/${A}/spp/${other.p}`)).bal, 80000);
    // שתי קריאות במקביל עם אותו reqId – חיוב אחד
    const r2 = rid();
    const both = await Promise.all([print(pk.p, { reqId: r2 }), print(pk.p, { reqId: r2 })]);
    assert.ok(both.every((x) => x.ok), JSON.stringify(both));
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000 - 3200);
    assert.equal(HOOK.filter((h) => h.kind === 'use').length, 2, 'המייל רק לפעולה חדשה, לא ל-dup');
  });
  it('הדפסות במקביל: היתרה נכונה; כשהיתרה מספיקה רק לאחת – רק אחת עוברת', async () => {
    const pk = await sell();
    const rs = await Promise.all([1, 2, 3, 4, 5].map(() => print(pk.p)));
    assert.ok(rs.every((x) => x.ok), JSON.stringify(rs.filter((x) => !x.ok)));
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000 - 5 * 1600);
    assert.equal(await count(`b/${A}/spl`, ['k', 'use']), 5);
    // יתרה 30.00: שלוש הדפסות של 16.00 במקביל → אחת עוברת, השאר low-balance
    assert.ok((await call('spAdj', MGR, { p: pk.p, delta: 3000 - 72000, note: 'בדיקה', reqId: rid() })).ok);
    const r3 = await Promise.all([1, 2, 3].map(() => print(pk.p)));
    assert.equal(r3.filter((x) => x.ok).length, 1, JSON.stringify(r3));
    assert.ok(r3.filter((x) => !x.ok).every((x) => x.reason === 'low-balance'));
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 1400);
  });
  it('spVoid: הסכום חוזר פעם אחת; ביטול כפול (גם במקביל) לא מחזיר פעמיים; רק רישום הדפסה', async () => {
    const pk = await sell();
    const u = await print(pk.p, { qty: 50 }); // 40.00
    assert.ok(u.ok);
    const r = rid();
    const v = await call('spVoid', MGR, { l: u.r.id, note: 'טעות', reqId: r });
    assert.ok(v.ok && v.r.cost === 4000 && v.r.bal === 80000, JSON.stringify(v));
    const again = await call('spVoid', MGR, { l: u.r.id, reqId: r });
    assert.ok(again.ok && again.r.dup === true);
    assert.equal((await call('spVoid', MGR, { l: u.r.id, reqId: rid() })).reason, 'already-void');
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000);
    const ol = await get(`b/${A}/spl/${u.r.id}`);
    assert.ok(ol.void === true && ol.voidBy === MGR && ol.voidId === v.r.id);
    const vl = await get(`b/${A}/spl/${v.r.id}`);
    assert.deepEqual([vl.k, vl.of, vl.amt, vl.bal], ['void', u.r.id, 4000, 80000]);
    // במקביל, שני reqId שונים
    const u2 = await print(pk.p, { qty: 50 });
    const vs = await Promise.all([call('spVoid', MGR, { l: u2.r.id, reqId: rid() }), call('spVoid', MGR, { l: u2.r.id, reqId: rid() })]);
    assert.equal(vs.filter((x) => x.ok).length, 1, JSON.stringify(vs));
    assert.equal(vs.find((x) => !x.ok).reason, 'already-void');
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000);
    // לא ניתן לבטל מכירה / ביטול / תיקון
    const loadL = (await call('spLoad', MGR, { c: pk.c, t: 'basic', reqId: rid() }, { now: NOW })).r.id;
    assert.equal((await call('spVoid', MGR, { l: loadL, reqId: rid() })).reason, 'not-use');
    assert.equal((await call('spVoid', MGR, { l: v.r.id, reqId: rid() })).reason, 'not-use');
    assert.equal((await call('spVoid', MGR, { l: 'nope', reqId: rid() })).reason, 'bad-id');
  });
  it('spAdj: תיקון יתרה ± (זיכוי/חיוב), לא מתחת לאפס, חובה סיבה; העברה ללקוח אחר', async () => {
    const pk = await sell();
    const plus = await call('spAdj', MGR, { p: pk.p, delta: 1050, note: 'זיכוי', reqId: rid() });
    assert.ok(plus.ok && plus.r.bal === 81050);
    const minus = await call('spAdj', MGR, { p: pk.p, delta: -81050, note: 'איפוס', reqId: rid() });
    assert.ok(minus.ok && minus.r.bal === 0);
    assert.equal((await call('spAdj', MGR, { p: pk.p, delta: -1, note: 'x', reqId: rid() })).reason, 'neg-balance');
    assert.equal((await call('spAdj', MGR, { p: pk.p, delta: 0, note: 'x', reqId: rid() })).reason, 'bad-delta');
    assert.equal((await call('spAdj', MGR, { p: pk.p, delta: 1.5, note: 'x', reqId: rid() })).reason, 'bad-delta');
    assert.equal((await call('spAdj', MGR, { p: pk.p, delta: 100, reqId: rid() })).reason, 'bad-note');
    assert.equal((await call('spAdj', MGR, { p: pk.p, delta: 100, to: pk.c, note: 'x', reqId: rid() })).reason, 'bad-input');
    const other = await call('spCust', MGR, { op: 'add', n: 'בעלים חדש', reqId: rid() });
    assert.equal((await call('spAdj', MGR, { p: pk.p, to: pk.c, reqId: rid() })).reason, 'same-cust');
    const mv = await call('spAdj', MGR, { p: pk.p, to: other.r.id, reqId: rid() });
    assert.ok(mv.ok && mv.r.c === other.r.id, JSON.stringify(mv));
    const p = await get(`b/${A}/spp/${pk.p}`);
    assert.equal(p.c, other.r.id); assert.equal(p.owners.length, 1); assert.equal(p.owners[0].from, pk.c); assert.equal(p.bal, 0);
    assert.equal(await count(`b/${A}/spl`, ['k', 'adj']), 3);
  });
  it('spImport: לקוחות (כותרת, כפולים, שגיאות) וחבילות (סוג לפי שם, תאריך, יתרה, לקוח חדש); אותו reqId = ייבוא אחד', async () => {
    await call('spCust', MGR, { op: 'add', n: 'דני כהן', ph: '050-1234567', reqId: rid() });
    const rc = await call('spImport', MGR, { mode: 'c', reqId: rid(), rows: C.parseTable('שם,טלפון,אימייל\nדני כהן,0501111111,\nרות לוי,+972521234567,r@x.example\nמשה,0501234567,\n,050,\nאבי,abc,') });
    assert.ok(rc.ok, JSON.stringify(rc));
    assert.deepEqual([rc.r.added, rc.r.skipped, rc.r.err.length], [1, 2, 2], JSON.stringify(rc.r));
    assert.match(rc.r.err[0], /^שורה 5: חסר שם/);
    const r = rid();
    const rows = C.parseTable('שם לקוח,סוג חבילה,תאריך רכישה,יתרה\nרות לוי,בסיס A4,15/03/2026,640\nחדש,מוסדית,01/01/2026,\nרות לוי,לא קיים,01/01/2026,\nרות לוי,בסיס A4,31/02/2026,\nרות לוי,בסיס A4,01/01/2026,-5');
    const rp = await call('spImport', MGR, { mode: 'p', reqId: r, rows }, { now: NOW });
    assert.ok(rp.ok, JSON.stringify(rp));
    assert.deepEqual([rp.r.added, rp.r.made, rp.r.err.length], [2, 1, 3], JSON.stringify(rp.r));
    const again = await call('spImport', MGR, { mode: 'p', reqId: r, rows }, { now: NOW });
    assert.ok(again.ok && again.r.dup === true);
    assert.equal(await count(`b/${A}/spp`), 2);
    const p0 = await get(`b/${A}/spp/i_${r}_0`);
    assert.deepEqual([p0.t, p0.bal, p0.price, p0.start, p0.exp], ['basic', 64000, 80000, '2026-03-15', '2031-03-15']);
    const p1 = await get(`b/${A}/spp/i_${r}_1`);
    assert.deepEqual([p1.t, p1.bal], ['inst', 480000]);
    assert.equal((await get(`b/${A}/spl/i_${r}_0`)).k, 'load');
    assert.equal((await call('spImport', MGR, { mode: 'x', rows: [['a']], reqId: rid() })).reason, 'bad-mode-imp');
    assert.equal((await call('spImport', MGR, { mode: 'c', rows: Array.from({ length: 101 }, () => ['a']), reqId: rid() })).reason, 'bad-rows');
    assert.equal((await call('spImport', MGR, { mode: 'c', rows: [[5]], reqId: rid() })).reason, 'bad-rows');
    assert.equal(HOOK.length, 0, 'ייבוא – בלי מיילים');
  });
  it('נקודת ההרחבה למיילים: נקראת אחרי השמירה עם המזהים; כשל במייל לא מכשיל את החיוב', async () => {
    const pk = await sell();
    assert.equal(HOOK.length, 1); assert.equal(HOOK[0].kind, 'load'); assert.equal(HOOK[0].p, pk.p); assert.equal(HOOK[0].bizId, A);
    const u = await call('spUse', EMP, { p: pk.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid(), mail: { send: true } }, { now: NOW });
    assert.ok(u.ok); assert.deepEqual(u.r.mail, { st: 'test', kind: 'use' });
    const h = HOOK[1];
    assert.deepEqual([h.kind, h.p, h.c, h.l, h.uid, h.role, h.mail.send], ['use', pk.p, pk.c, u.r.id, EMP, 'employee', true]);
    const boom = { after: async () => { throw new Error('smtp down'); } };
    const u2 = await call('spUse', EMP, { p: pk.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW, hook: boom });
    assert.ok(u2.ok, JSON.stringify(u2)); assert.deepEqual(u2.r.mail, { st: 'err' });
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, 80000 - 3200);
    const none = await call('spUse', EMP, { p: pk.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW, hook: null });
    assert.ok(none.ok && none.r.mail === undefined);
  });
});

// 1.12.2026: התמחור של print-cards_17 – נייר לכל סוג, pq, כמה תוספות (unit / page / batch, a3), הגירת mig25–27 של spcfg
describe('ספיישל פרינט – תמחור חדש (print-cards_17)', () => {
  const M0 = () => C.migCfg({});
  const iid = (pk, name) => M0().items.find((i) => i.pk === pk && i.name === name).id;
  it('עסק בלי הגדרות: ההגירה חלה בזיכרון בלבד (spcfg לא נכתב); העלות = SpCalc מול הסוגים אחרי ההגירה; הרשומה שומרת pn / pq / items', async () => {
    const pk = await sell('inst');
    const T = M0().types, I = M0().items;
    const its = [{ id: iid('inst', 'הידוק לחוברת'), iq: 4 }, { id: iid('inst', 'חיתוך') }, { id: iid('inst', 'למינציה – קפסולציה') }];
    const x = { size: 'A3', mode: 'c', paper: 'g300', qty: 60, pq: 30, items: its };
    const u = await print(pk.p, x);
    assert.ok(u.ok, JSON.stringify(u));
    assert.equal(u.r.cost, C.totAg(x, T.inst, I));
    assert.equal(u.r.cost, 60 * 96 + 30 * 100 + 4 * 35 + 30 * 100 + 60 * 300); // 0.96 A3, נייר 300 A3=1, הידוק 0.35×4, חיתוך 30 (ליחידה, iq 1), קפסולציה A3=3 לדף
    assert.equal(await get(`b/${A}/spcfg/main`), null, 'קריאה בלבד – בלי כתיבה להגדרות');
    const l = await get(`b/${A}/spl/${u.r.id}`);
    assert.deepEqual([l.paper, l.pn, l.pq, l.items.map((y) => [y.name, y.iq])], ['g300', '300 גרם', 30, [['הידוק לחוברת', 4], ['חיתוך', 1], ['למינציה – קפסולציה', 1]]]);
    // pq >= כמות – לא נשמר; פרסום – מחיר חדש
    const u2 = await print(pk.p, { paper: 'reg', qty: 20, pq: 20 });
    assert.ok(u2.ok); assert.equal((await get(`b/${A}/spl/${u2.r.id}`)).pq, undefined);
    const ads = await sell('ads');
    assert.equal((await print(ads.p, { size: 'A3', qty: 20 })).r.cost, 1800);
    // לכל 250 דף – בנייר כבד לפי 150
    const bs = await sell('basic');
    const cut = iid('basic', 'חיתוך לפי בקשת לקוח');
    assert.equal((await print(bs.p, { paper: 'thick', qty: 151, items: [{ id: cut }] })).r.cost, 151 * 130 + 2 * 3200);
    assert.equal((await print(bs.p, { paper: 'reg', qty: 151, items: [{ id: cut }] })).r.cost, 151 * 80 + 3200);
    // סוג פעילות לכל 250 / A3
    assert.equal((await print(bs.p, { act: cut, size: 'A3', qty: 300 })).r.cost, 2 * 3200);
  });
  it('קלט: נייר שלא קיים בסוג, pq / תוספות לא תקינים, תוספת של חבילה אחרת, מוצר בלי מחיר; האפליקציה הקודמת (item + iq, thin בשחור־לבן) עדיין עובדת', async () => {
    const bs = await sell('basic');
    assert.equal((await print(bs.p, { paper: 'g300' })).reason, 'bad-paper', 'g300 קיים רק במוסדית');
    assert.equal((await print(bs.p, { paper: 'a-b' })).reason, 'bad-paper');
    assert.equal((await print(bs.p, { pq: -1 })).reason, 'bad-pq');
    assert.equal((await print(bs.p, { pq: 1.5 })).reason, 'bad-pq');
    assert.equal((await print(bs.p, { items: [{ id: 'x' }, { id: 'x' }] })).reason, 'bad-item');
    assert.equal((await print(bs.p, { items: [{ id: 'x', price: 0 }] })).reason, 'bad-item');
    assert.equal((await print(bs.p, { items: [{ id: 'x' }], item: 'y' })).reason, 'bad-input');
    assert.equal((await print(bs.p, { items: [{ id: iid('inst', 'חיתוך') }] })).reason, 'item-pack');
    const ins = await sell('inst');
    assert.equal((await print(ins.p, { act: iid('inst', 'ספירלה מתכת/פלסטיק'), qty: 1 })).reason, 'no-price');
    const old = await print(bs.p, { paper: 'thin', item: iid('basic', 'ספירלה'), iq: 2 });
    assert.ok(old.ok, JSON.stringify(old)); assert.equal(old.r.cost, 20 * 100 + 2 * 2000);
    const ol = await get(`b/${A}/spl/${old.r.id}`);
    assert.deepEqual([ol.item, ol.itemName, ol.iq, ol.items], [iid('basic', 'ספירלה'), 'ספירלה', 2, undefined]);
    const bw = await sell('bw');
    assert.equal((await print(bw.p, { mode: 'b', paper: 'thin' })).r.cost, 280, 'כמו קודם: thin בלי תוספת');
  });
  it('spCfgSet: ההגירה נשמרת בפעם הראשונה (mig 27) בלי לדרוס מחירים ששונו; המסך הישן (בלי papers / a3 / ic) לא מוחק אותם; thin ישן מעדכן את הרשימה', async () => {
    const T = JSON.parse(JSON.stringify(C.DEF)); T.ads.c = 0.75; T.ads.a3c = 0.95; T.basic.c = 0.9;
    await put(`b/${A}/spcfg/main`, { types: T, items: [{ id: 'mine', name: 'כריכה', price: 7, mode: 'unit' }] });
    const pk = await sell('basic');
    const bal0 = (await get(`b/${A}/spp/${pk.p}`)).bal;
    assert.ok((await call('spCfgSet', MGR, { biz: { name: 'ספיישל פרינט' } })).ok);
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.equal(cfg.mig, 27);
    assert.deepEqual([cfg.types.basic.c, cfg.types.ads.c, cfg.types.ads.a3c], [0.9, 0.65, 0.9]);
    assert.equal(cfg.types.inst.papers.length, 11); assert.equal(cfg.types.basic.papers.length, 9);
    assert.equal(cfg.items.length, 20); assert.equal(cfg.items[0].id, 'mine');
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, bal0, 'יתרות לא משתנות');
    // מסך ישן: שולח את כל הסוגים בלי papers (ועם thin חדש לבסיס) ואת הפריטים בלי a3 / ic
    const old = JSON.parse(JSON.stringify(cfg.types)); Object.values(old).forEach((P) => delete P.papers); old.basic.thin = 0.3;
    const oldItems = cfg.items.map((i) => ({ id: i.id, name: i.name, price: i.price, mode: i.mode, pk: i.pk })).filter((i) => i.pk !== undefined || i.id === 'mine').map((i) => { if (i.pk === undefined) delete i.pk; return i; });
    oldItems.splice(2, 1); // מחיקת פריט אחד ("פריט כללי" של בסיס)
    const r = await call('spCfgSet', MGR, { types: old, items: oldItems });
    assert.ok(r.ok, JSON.stringify(r));
    const c2 = await get(`b/${A}/spcfg/main`);
    assert.deepEqual(c2.types.inst.papers, cfg.types.inst.papers);
    assert.equal(c2.types.basic.papers.find((x) => x.k === 'thin').p, 0.3);
    assert.equal(c2.items.length, 19);
    const big = c2.items.find((i) => i.name === 'ביגים' && i.pk === 'basic');
    assert.deepEqual([big.a3, big.ic], [35, '📑']);
    assert.equal(c2.items.find((i) => i.name === 'פריט כללי 0.85').a3, 0);
    // הפריט שנמחק לא חוזר (mig נשמר)
    const u = await print(pk.p, { paper: 'thin', qty: 20 });
    assert.equal(u.r.cost, 20 * 90 + 20 * 30);
    assert.equal((await get(`b/${A}/spcfg/main`)).items.length, 19);
    // ולידציה של המבנה החדש
    const bad = JSON.parse(JSON.stringify(c2.types));
    bad.basic.papers = [{ k: 'reg', n: 'רגיל', p: 0 }, { k: 'reg', n: 'כפול', p: 1 }];
    assert.equal((await call('spCfgSet', MGR, { types: bad })).reason, 'bad-types');
    bad.basic.papers = [{ k: 'reg', n: 'רגיל', p: -1 }];
    assert.equal((await call('spCfgSet', MGR, { types: bad })).reason, 'bad-types');
    assert.equal((await call('spCfgSet', MGR, { items: [{ id: 'z', name: 'z', price: 1, mode: 'batch', a3: -2 }] })).reason, 'bad-items');
    assert.ok((await call('spCfgSet', MGR, { items: [{ id: 'z', name: 'z', price: 1, mode: 'batch', a3: 2, ic: '✂️' }] })).ok);
  });
  it('שמירה ראשונה מאפליקציה ישנה (סוגים / פריטים לפני ההגירה): ההגירה מוחלת על מה שנשמר – פרסום 0.65, פריטי ההגירה נשמרים; מחיר ששונה נשאר', async () => {
    const T = JSON.parse(JSON.stringify(C.DEF)); T.ads.c = 0.75; T.ads.a3c = 0.95; T.basic.c = 0.9;
    const mine = { id: 'mine', name: 'כריכה', price: 7, mode: 'unit' };
    await put(`b/${A}/spcfg/main`, { types: T, items: [mine] });
    // כמו cfgItem באפליקציה הישנה: הרשימה השמורה (בלי הגירה) + פריט חדש, וגם הסוגים הגולמיים (cfgType)
    const r = await call('spCfgSet', MGR, { types: T, items: [mine, { id: 'nw', name: 'חדש', price: 2, mode: 'page' }] });
    assert.ok(r.ok, JSON.stringify(r));
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.equal(cfg.mig, 27);
    assert.deepEqual([cfg.types.ads.c, cfg.types.ads.a3c, cfg.types.basic.c], [0.65, 0.9, 0.9]);
    assert.equal(cfg.types.inst.papers.length, 11);
    for (const x of ['mine', 'nw', 'm25b1', 'm26i1', 'm27b1']) assert.ok(cfg.items.some((i) => i.id === x), x);
    assert.equal(cfg.items.length, 21);
    const ads = await sell('ads');
    assert.equal((await print(ads.p, { size: 'A4', mode: 'c', qty: 20 })).r.cost, 1300);
    // שמירה נוספת מהאפליקציה הישנה (כבר mig 27): לא נוגעים
    assert.ok((await call('spCfgSet', MGR, { items: [mine] })).ok);
    assert.equal((await get(`b/${A}/spcfg/main`)).items.length, 1);
  });
  it('שמירה ראשונה מאפליקציה חדשה (כבר אחרי הגירה בזיכרון) שמחקה פריט הגירה – הפריט לא מוחזר', async () => {
    const M = C.migCfg({});
    const items = M.items.filter((i) => i.id !== 'm25b1');
    assert.ok((await call('spCfgSet', MGR, { items })).ok);
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.equal(cfg.mig, 27); assert.equal(cfg.items.length, 18); assert.ok(!cfg.items.some((i) => i.id === 'm25b1'));
    assert.equal(cfg.types.ads.c, 0.65);
  });
  it('שמירה ראשונה מאפליקציה חדשה עם מחיר פרסום 0.75 שהמנהל קבע – לא נדרס ל-0.65', async () => {
    const M = C.migCfg({});
    const types = JSON.parse(JSON.stringify(M.types)); types.ads.c = 0.75; types.ads.a3c = 0.95;
    assert.ok((await call('spCfgSet', MGR, { types, items: M.items })).ok);
    const cfg = await get(`b/${A}/spcfg/main`);
    assert.equal(cfg.mig, 27); assert.equal(cfg.types.ads.c, 0.75); assert.equal(cfg.types.ads.a3c, 0.95);
  });
});

// ---------------- 2.12.2026 (משוב בעל העסק): מחיקה רכה ושחזור, "מחיקת כל הלקוחות", שינוי תאריך רכישה ----------------
describe('ספיישל פרינט – מינימום דפים להדפסה (minp, 2.12)', () => {
  it('חסר = 20; מנהל קובע 0–1000; ערכים לא תקינים ועובד – נחסמים; שמירה בלי minp לא דורסת אותו', async () => {
    const pk = await sell();
    assert.equal((await print(pk.p, { qty: 19 })).reason, 'min-pages', 'בלי הגדרה – 20');
    assert.equal((await print(pk.p, { qty: 0 })).reason, 'min-pages');
    assert.equal((await call('spCfgSet', EMP, { minp: 0 })).reason, 'not-manager');
    for (const v of [-1, 1001, 2.5, '5', null, true, {}]) assert.equal((await call('spCfgSet', MGR, { minp: v })).reason, 'bad-minp', JSON.stringify(v));
    assert.equal((await get(`b/${A}/spcfg/main`)), null, 'שום דבר לא נשמר');
    assert.ok((await call('spCfgSet', MGR, { minp: 5 })).ok);
    assert.equal((await get(`b/${A}/spcfg/main`)).minp, 5);
    const r4 = await print(pk.p, { qty: 4 });
    assert.equal(r4.reason, 'min-pages'); assert.match(r4.msg, /5 דפים/);
    const r5 = await print(pk.p, { qty: 5 });
    assert.ok(r5.ok, JSON.stringify(r5)); assert.equal(r5.r.cost, 400);
    // אפליקציה ישנה / שמירה אחרת בלי minp – הערך נשאר
    assert.ok((await call('spCfgSet', MGR, { biz: { name: 'ספיישל פרינט' } })).ok);
    assert.equal((await get(`b/${A}/spcfg/main`)).minp, 5);
    assert.equal((await call('spCfgSet', EMP, { minp: 0 })).reason, 'not-manager');
    assert.equal((await get(`b/${A}/spcfg/main`)).minp, 5);
  });
  it('minp 0: 0 דפים + תוספת – עובר והעלות = התוספת; 0 דפים בלי תוספת – נדחה; סוג פעילות – לא 0', async () => {
    const types = C.defTypes();
    const items = [{ id: 'bind', name: 'כריכה', price: 7.9, mode: 'unit' }, { id: 'lam', name: 'למינציה', price: 1.5, mode: 'page' }, { id: 'bc', name: 'כרטיסי ביקור', price: 0.2, mode: 'unit' }];
    assert.ok((await call('spCfgSet', MGR, { types, items, minp: 0 })).ok);
    assert.equal((await get(`b/${A}/spcfg/main`)).minp, 0);
    const pk = await sell();
    const u = await print(pk.p, { qty: 0, items: [{ id: 'bind', iq: 2 }] });
    assert.ok(u.ok, JSON.stringify(u));
    assert.equal(u.r.cost, 1580); assert.equal(u.r.bal, 80000 - 1580);
    const l = await get(`b/${A}/spl/${u.r.id}`);
    assert.deepEqual([l.qty, l.cost, l.amt, l.items.length], [0, 1580, -1580, 1]);
    const u2 = await print(pk.p, { qty: 0, item: 'bind', iq: 1 });
    assert.ok(u2.ok, JSON.stringify(u2)); assert.equal(u2.r.cost, 790);
    const b0 = (await get(`b/${A}/spp/${pk.p}`)).bal;
    for (const o of [{ qty: 0 }, { qty: 0, items: [] }, { qty: 0, items: [{ id: 'lam' }] }]) {
      const r = await print(pk.p, o);
      assert.equal(r.reason, 'bad-qty', JSON.stringify(o)); assert.match(r.msg, /כמות או תוספת/);
    }
    assert.equal((await print(pk.p, { qty: -1, items: [{ id: 'bind' }] })).reason, 'bad-qty');
    assert.equal((await print(pk.p, { act: 'bc', qty: 0 })).reason, 'bad-qty');
    assert.equal((await get(`b/${A}/spp/${pk.p}`)).bal, b0, 'שום חיוב לא עבר');
    const one = await print(pk.p, { qty: 1 });
    assert.ok(one.ok, JSON.stringify(one)); assert.equal(one.r.cost, 80);
  });
});

describe('ספיישל פרינט – מחיקה רכה ושחזור (2.12)', () => {
  it('undel: לקוח שנמחק חוזר עם החבילות שלו; עובד נחסם; לקוח פעיל – no-cust', async () => {
    const pk = await sell();
    assert.ok((await call('spCust', MGR, { op: 'del', id: pk.c })).ok);
    assert.equal((await call('spCust', EMP, { op: 'undel', id: pk.c })).reason, 'not-manager');
    const u = await call('spCust', MGR, { op: 'undel', id: pk.c });
    assert.ok(u.ok, JSON.stringify(u));
    const c = await get(`b/${A}/spc/${pk.c}`);
    assert.equal(c.off, false); assert.equal(c.unBy, MGR); assert.equal(c.offB, undefined);
    assert.equal((await call('spCust', MGR, { op: 'undel', id: pk.c })).reason, 'no-cust');
    assert.equal((await call('spCust', MGR, { op: 'undel', id: pk.c, batch: 'b_xxxxxxxxxx' })).reason, 'bad-input');
    assert.ok((await print(pk.p)).ok, 'אחרי שחזור – החבילה פעילה כרגיל');
  });
  it('delAll: מנהל בלבד, דורש sure, מסמן קבוצה; לא נוגע בחבילות וביומן ובעסק אחר; שחזור הקבוצה מחזיר רק אותה', async () => {
    const p1 = await sell(), p2 = await sell();
    const solo = await call('spCust', MGR, { op: 'add', n: 'נמחק קודם', reqId: rid() });
    assert.ok((await call('spCust', MGR, { op: 'del', id: solo.r.id })).ok);
    await put(`b/${B}/spc/cb`, { n: 'לקוח של B', at: 1, by: MB });
    const spp0 = await count(`b/${A}/spp`), spl0 = await count(`b/${A}/spl`), b1 = await get(`b/${A}/spp/${p1.p}`);
    assert.equal((await call('spCust', EMP, { op: 'delAll', sure: 'all', reqId: rid() })).reason, 'not-manager');
    assert.equal((await call('spCust', MGR, { op: 'delAll', reqId: rid() })).reason, 'not-sure');
    const d = await call('spCust', MGR, { op: 'delAll', sure: 'all', reqId: rid() });
    assert.ok(d.ok, JSON.stringify(d)); assert.equal(d.r.n, 2);
    for (const id of [p1.c, p2.c]) { const c = await get(`b/${A}/spc/${id}`); assert.equal(c.off, true); assert.equal(c.offB, d.r.batch); }
    assert.equal(await count(`b/${A}/spp`), spp0); assert.equal(await count(`b/${A}/spl`), spl0);
    assert.deepEqual(await get(`b/${A}/spp/${p1.p}`), b1);
    assert.equal((await get(`b/${B}/spc/cb`)).off, undefined, 'עסק אחר לא נפגע');
    const again = await call('spCust', MGR, { op: 'delAll', sure: 'all', reqId: rid() });
    assert.equal(again.r.n, 0);
    const u = await call('spCust', MGR, { op: 'undel', batch: d.r.batch });
    assert.ok(u.ok); assert.equal(u.r.n, 2);
    assert.equal((await get(`b/${A}/spc/${p1.c}`)).off, false);
    assert.equal((await get(`b/${A}/spc/${solo.r.id}`)).off, true, 'מי שנמחק לפני כן – לא חוזר עם הקבוצה');
  });
});

describe('ספיישל פרינט – שינוי תאריך רכישה (2.12)', () => {
  it('מנהל: התוקף מחושב מחדש (5 שנים), יתרה ומחיר לא משתנים, נרשם ביומן, אותו reqId = פעם אחת, בלי מייל', async () => {
    const pk = await sell();
    await print(pk.p);
    const before = await get(`b/${A}/spp/${pk.p}`);
    await put(`b/${A}/spp/${pk.p}`, Object.assign({}, before, { nt: { e30: true, e7: 'skip', low: true } }));
    HOOK = [];
    const r = rid();
    const x = await call('spAdj', MGR, { p: pk.p, start: '2026-06-15', note: 'תיקון תאריך', reqId: r }, { now: NOW });
    assert.ok(x.ok, JSON.stringify(x));
    const after = await get(`b/${A}/spp/${pk.p}`);
    assert.equal(after.start, '2026-06-15'); assert.equal(after.exp, C.addYears('2026-06-15', C.YEARS));
    assert.equal(after.bal, before.bal); assert.equal(after.price, before.price); assert.equal(after.c, before.c);
    assert.deepEqual(after.nt, { low: true }, 'רק התזכורות על תפוגה מתאפסות');
    const l = await get(`b/${A}/spl/r_${r}`);
    assert.equal(l.k, 'adj'); assert.equal(l.amt, 0); assert.equal(l.start, '2026-06-15'); assert.equal(l.start0, '2026-11-01'); assert.equal(l.exp0, before.exp); assert.equal(l.bal, before.bal);
    assert.equal(HOOK.length, 0, 'בלי מייל ללקוח');
    const dup = await call('spAdj', MGR, { p: pk.p, start: '2026-06-15', reqId: r }, { now: NOW });
    assert.ok(dup.ok && dup.r.dup);
    assert.equal((await call('spAdj', MGR, { p: pk.p, start: '2026-06-16', reqId: r }, { now: NOW })).reason, 'reqid-reused');
    assert.equal((await call('spAdj', MGR, { p: pk.p, start: '2026-06-15', reqId: rid() }, { now: NOW })).reason, 'same-start');
  });
  it('חסום: עובד, תאריך לא תקין / עתידי מדי / שהתוקף שלו כבר עבר, חבילה שפגה ונמחקה, שילוב עם תיקון יתרה', async () => {
    const pk = await sell();
    assert.equal((await call('spAdj', EMP, { p: pk.p, start: '2026-06-15', reqId: rid() }, { now: NOW })).reason, 'not-manager');
    assert.equal((await call('spAdj', MGR, { p: pk.p, start: '15/06/2026', reqId: rid() }, { now: NOW })).reason, 'bad-start');
    assert.equal((await call('spAdj', MGR, { p: pk.p, start: '2028-01-01', reqId: rid() }, { now: NOW })).reason, 'bad-start');
    assert.equal((await call('spAdj', MGR, { p: pk.p, start: '2020-01-01', reqId: rid() }, { now: NOW })).reason, 'start-expired');
    assert.equal((await call('spAdj', MGR, { p: pk.p, start: '2026-06-15', delta: 5, note: 'x', reqId: rid() }, { now: NOW })).reason, 'bad-input');
    assert.equal((await call('spAdj', MGR, { p: 'nope', start: '2026-06-15', reqId: rid() }, { now: NOW })).reason, 'no-pack');
    // חבילה שפג תוקפה: היתרה נמחקת (כמו בכל פעולה) והשינוי נחסם
    const old = await sell('basic', { start: '2021-11-01' });
    const r = await call('spAdj', MGR, { p: old.p, start: '2026-06-15', reqId: rid() }, { now: NOW });
    assert.equal(r.reason, 'wiped');
    const o2 = await get(`b/${A}/spp/${old.p}`);
    assert.equal(o2.start, '2021-11-01'); assert.equal(o2.bal, 0); assert.ok(o2.wiped > 0);
  });
});

describe('ספיישל פרינט – לוגו העסק spLogo (2.12)', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const BUCKET = (JSON.parse(process.env.FIREBASE_CONFIG || '{}').storageBucket) || `${H.PROJECT_ID}.appspot.com`;
  const logo = async (uid, data) => { try { return { ok: true, r: await require('../functions/sp-ops.js')._core.call.spLogo({ bucket: BUCKET })(req(uid, data)) }; } catch (e) { return { ok: false, reason: e.details && e.details.reason }; } };
  it('מנהל: הלוגו נשמר בנתיב המיתוג, brand.logoPath מתעדכן ושאר המיתוג נשמר; audit; clear; עובד וקובץ לא תקין – נחסמים', async () => {
    await prep((d) => d.doc('b/' + A).update({ brand: { name: 'ספיישל', colors: { acc: '#112233' }, theme: 'b', base: 'dark-gold', logoPath: '' } }));
    assert.equal((await logo(EMP, { op: 'set', type: 'image/png', img: PNG.toString('base64') })).reason, 'not-manager');
    assert.equal((await logo(MGR, { op: 'set', type: 'image/gif', img: PNG.toString('base64') })).reason, 'bad-logo');
    assert.equal((await logo(MGR, { op: 'set', type: 'image/png', img: Buffer.from('<svg/>').toString('base64') })).reason, 'bad-logo');
    assert.equal((await logo(MGR, { op: 'set', type: 'image/png', img: PNG.toString('base64'), path: 'x' })).reason, 'bad-input');
    assert.equal((await logo(MOFF, { op: 'clear' })).reason, 'feature-off');
    const r = await logo(MGR, { op: 'set', type: 'image/png', img: PNG.toString('base64') });
    assert.ok(r.ok, JSON.stringify(r));
    const b = (await get('b/' + A)).brand;
    assert.equal(b.logoPath, `b/${A}/brand/logo`); assert.equal(b.name, 'ספיישל'); assert.deepEqual(b.colors, { acc: '#112233' }); assert.equal(b.theme, 'b'); assert.equal(b.updatedBy, MGR);
    const [buf] = await require(require.resolve('firebase-admin/storage', { paths: [require('path').join(__dirname, '../functions')] })).getStorage().bucket(BUCKET).file(`b/${A}/brand/logo`).download();
    assert.ok(buf.equals(PNG));
    assert.ok(await count(`b/${A}/audit`, ['act', 'spLogo']) >= 1);
    assert.ok((await logo(MGR, { op: 'clear' })).ok);
    assert.equal((await get('b/' + A)).brand.logoPath, '');
  });
});
