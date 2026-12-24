'use strict';
// 2026-11-12: תמחור מחשבונית ספק (functions/pricing.js) – pinv, נעילה ותפוגה, הרשאת prc, סיום שמעדכן מלאי, חוקים בשורש וב-b/{bizId}. חלק מ-test:multibiz.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-pi', S = 'biz-pi-shelf', X = 'biz-pi-none';
const ALL = { scan: true, shelf: true, feedback: true, tasks: true, suppliers: true, requests: true, cashClose: true, yemot: true, orders: true };
const MGR = 'pi_mgr', P1 = 'pi_p1', P2 = 'pi_p2', NOP = 'pi_nop', OLD = 'pi_old', SM = 'pi_smgr', SP = 'pi_sp', XM = 'pi_xmgr', SUPER = 'pi_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
// piDraft / piFinish דורשים rev (הגרסה שהמסך טען). בבדיקות הקיימות – הגרסה הנוכחית במסמך (AUTO); בדיקת ה-rev עצמה שולחת במפורש
const AUTO_REV = { on: true };
// 26.11.2026: מוצר חדש בסיום – קטגוריה חובה. בבדיקות הקיימות נוספת קטגוריה קבועה (c_pi) לשורה חדשה בלי קטגוריה; הבדיקה הייעודית מכבה (AUTO_CAT.on = false)
const AUTO_CAT = { on: true };
async function curRev(id) {
  let r = 0; await prep(async (d) => { for (const p of [`b/biz-pi/pinv/${id}`, `b/biz-pi-shelf/pinv/${id}`, `pinv/${id}`]) { const s = await d.doc(p).get(); if (s.exists) { r = s.get('rev') || 0; return; } } }); return r;
}
async function call(name, uid, data) {
  if (AUTO_REV.on && (name === 'piDraft' || name === 'piFinish') && data && data.rev === undefined && typeof data.id === 'string') data = Object.assign({ rev: await curRev(data.id) }, data);
  if (AUTO_CAT.on && name === 'piFinish' && data && Array.isArray(data.lines)) data = Object.assign({}, data, { lines: data.lines.map((l) => (l && typeof l === 'object' && !l.pid && !l.cat ? Object.assign({ cat: 'c_pi' }, l) : l)) });
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
let env, n = 0;
const rid = () => 'req' + Date.now().toString(36) + (n++) + 'pi';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false };
const PRC = Object.assign({}, NONE, { prc: true });
async function seed() {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'ת', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: ALL,
      org: { v: 1, branches: [{ id: 'br1', name: 'א', on: true, sig: [] }, { id: 'br2', name: 'ב', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc('b/' + S), { name: 'מ', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { scan: true, shelf: true } });
    b.set(d.doc('b/' + X), { name: 'ל', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { scan: true } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'המנהל', role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${P1}`), { name: 'דני', role: 'employee', active: true, br: ['br1'], perms: PRC });
    b.set(d.doc(`b/${A}/staff/${P2}`), { name: 'רותי', role: 'employee', active: true, perms: PRC });
    b.set(d.doc(`b/${A}/staff/${NOP}`), { name: 'בלי', role: 'employee', active: true, perms: Object.assign({}, NONE, { ord: true }) });
    b.set(d.doc(`b/${A}/staff/${OLD}`), { name: 'ישן', role: 'employee', active: true }); // עובד ישן בלי perms – prc כבוי
    b.set(d.doc(`b/${S}/admins/${SM}`), { email: 'sm@x.invalid' });
    b.set(d.doc(`b/${S}/staff/${SP}`), { name: 'מדף', role: 'employee', active: true, perms: PRC });
    b.set(d.doc(`b/${X}/admins/${XM}`), { email: 'xm@x.invalid' });
    for (const [u, z, role] of [[MGR, A, 'admin'], [P1, A, 'worker'], [P2, A, 'worker'], [NOP, A, 'worker'], [OLD, A, 'worker'], [SM, S, 'admin'], [SP, S, 'worker'], [XM, X, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: z, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    // מוצר של הספק (ברקוד 729001), אותו ברקוד אצל ספק אחר, ומוצר בלי ספק
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'במבה', price: 5.9, barcode: '729001', on: true, q: { br1: 4, br2: 1 }, cat: 'c_x', bp: { br2: 6.5 }, note: 'הערה', sup: 'אסם בע"מ', pk: 1 });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 3.54 }); // = 3 לפני מע"מ
    b.set(d.doc(`b/${A}/prod/pA/p/ws`), { wp: 4.5 });
    b.set(d.doc(`b/${A}/prod/pO`), { name: 'במבה (ספק אחר)', price: 6, barcode: '729001', on: true, q: {}, sup: 'שטראוס' });
    b.set(d.doc(`b/${A}/prod/pN`), { name: 'ביסלי', price: 6.9, barcode: '729002', on: true, q: {} });
    b.set(d.doc(`b/${A}/ordcfg/main`), { vat: 18 });
    b.set(d.doc(`b/${A}/cat/c_pi`), { name: 'כללי', ord: 0 });
    b.set(d.doc(`b/${A}/cat/s_pi`), { name: 'משנה', parent: 'c_pi', ord: 0 });
    b.set(d.doc(`b/${A}/cat/c_pi2`), { name: 'אחרת', ord: 1 });
    await b.commit();
  });
}
const LINES = [
  { n: 'במבה 80 גרם', bc: '729001', qty: 10, unit: 'u', cost: 3.2 },
  { n: 'ביסלי גריל', bc: '729002', qty: 5, unit: 'u', cost: 4 },
  // שורת קרטונים שהמכשיר כבר המיר ליחידת מלאי (מארז): 2 קרטונים × 12 = 24 מארזים, מחיר קרטון 120 ÷ 12 = 10 לפני מע"מ. unit – מידע בלבד
  { n: 'מוצר חדש', bc: '729099', qty: 24, unit: 'ct', pk: 6, ct: 12, cost: 10, raw: '2 קרטון × 120 = 240', chk: 'לבדוק מחיר' },
];
const mk = async (u, lines, biz) => {
  const r = await call('piCreate', u || MGR, { reqId: rid(), sup: 'אסם', inv: '5001', date: '2026-11-12', lines: lines || LINES });
  assert.equal(r.status, 'OK', r.text);
  return r.result.id;
};
const PFX = (z) => `b/${z || A}/`;
before(async () => { env = await H.getEnv(); require('../functions/index.js'); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('תמחור חשבונית ספק – שרת', () => {
  beforeEach(() => seed());

  it('piCreate: כל איש צוות (גם בלי prc); מזהה בקשה – ניסיון חוזר לא יוצר שנייה; עסק בלי מדף והזמנות – נחסם', async () => {
    const reqId = rid();
    const a = await call('piCreate', NOP, { reqId, sup: 'אסם', inv: '1234567890123', lines: [{ n: 'x 4580123412341234', bc: 'bad barcode!', qty: 1, cost: 2 }] });
    assert.equal(a.status, 'OK', a.text);
    const b = await call('piCreate', NOP, { reqId, sup: 'אסם', lines: [] });
    assert.equal(b.result.dup, true); assert.equal(b.result.id, a.result.id);
    const d = await get(PFX() + 'pinv/' + a.result.id);
    assert.equal(d.st, 'new'); assert.equal(d.src, 'worker'); assert.equal(d.byName, 'בלי'); assert.equal(d.lines.length, 1);
    assert.equal(d.inv, '', 'רצף ארוך של ספרות לא נשמר'); assert.equal(d.lines[0].n, 'x'); assert.equal(d.lines[0].bc, undefined, 'ברקוד לא תקין מהזיהוי – לא נשמר');
    assert.equal((await coll(PFX() + 'pinv')).length, 1);
    // ליקוי 2: עובד ששולח חשבונית לא קובע קישור / מחירים / סימונים – רק שדות זיהוי נשמרים. ליקוי 5: שם עד 60 תווים. chk נשמר
    const long = 'א'.repeat(70);
    const c = await call('piCreate', NOP, { reqId: rid(), sup: 'אסם', lines: [{ n: long, bc: '729001', qty: 3, unit: 'ct', ct: 4, cost: 2, raw: 'r', chk: 'סה"כ לא מתאים',
      pid: 'pA', price: 0.1, wp: 0.1, wpSrc: 'stock', cto: true, nw: true, skip: true }] });
    assert.equal(c.status, 'OK', c.text);
    const cl = (await get(PFX() + 'pinv/' + c.result.id)).lines[0];
    assert.deepEqual(cl, { n: 'א'.repeat(60), bc: '729001', qty: 3, unit: 'ct', ct: 4, cost: 2, raw: 'r', chk: 'סה"כ לא מתאים' });
    assert.equal((await call('piCreate', XM, { reqId: rid(), lines: [] })).reason, 'feature-off');
    assert.equal((await call('piCreate', null, { reqId: rid(), lines: [] })).status, 'UNAUTHENTICATED');
  });

  it('הרשאה prc: עובד בלי prc / עובד ישן בלי perms – נחסם בפונקציות ובקריאה; עם prc ומנהל – מותר; כתיבה מהאפליקציה – לאף אחד', async () => {
    const id = await mk();
    for (const u of [NOP, OLD]) {
      assert.equal((await call('piClaim', u, { id })).reason, 'no-perm', u);
      await assertFails(db(u).doc(PFX() + 'pinv/' + id).get());
      await assertFails(db(u).collection(PFX() + 'pinv').get());
    }
    await assertSucceeds(db(P1).doc(PFX() + 'pinv/' + id).get());
    await assertSucceeds(db(MGR).collection(PFX() + 'pinv').get());
    await assertSucceeds(db(P1).doc(PFX() + `pinv/${id}/p/0`).get());
    await assertFails(db(NOP).doc(PFX() + `pinv/${id}/p/0`).get());
    for (const u of [MGR, P1]) {
      await assertFails(db(u).doc(PFX() + 'pinv/' + id).update({ st: 'done' }));
      await assertFails(db(u).doc(PFX() + 'pinv/zz').set({ st: 'new' }));
      await assertFails(db(u).doc(PFX() + 'pinv/' + id).delete());
      await assertFails(db(u).doc(PFX() + `pinv/${id}/p/0`).set({ d: 'x' }));
    }
  });

  it('נעילה: שניים במקביל – בדיוק אחד מצליח; השני רואה "בטיפול של"; אחרי piRelease השני נכנס; מנהל לא משחרר ולא מבטל נעילה של אחר', async () => {
    const id = await mk();
    const [a, b] = await Promise.all([call('piClaim', P1, { id }), call('piClaim', P2, { id })]);
    const ok = [a, b].filter((r) => r.status === 'OK');
    assert.equal(ok.length, 1, a.text + ' | ' + b.text);
    const lose = a.status === 'OK' ? b : a, win = a.status === 'OK' ? P1 : P2, other = win === P1 ? P2 : P1;
    assert.equal(lose.reason, 'locked'); assert.match(lose.text, win === P1 ? /דני/ : /רותי/);
    assert.equal((await call('piClaim', MGR, { id })).reason, 'locked', 'גם מנהל לא נכנס');
    assert.equal((await call('piVoid', MGR, { id })).reason, 'locked', 'מנהל לא מבטל חשבונית נעולה');
    assert.equal((await call('piRelease', MGR, { id })).result.rel, false, 'מנהל לא משחרר נעילה של אחר');
    assert.equal((await call('piDraft', other, { id, lines: LINES })).reason, 'locked');
    assert.equal((await call('piFinish', other, { id, reqId: rid(), br: 'br1', lines: LINES })).reason, 'locked');
    assert.equal((await call('piBeat', win, { id })).status, 'OK');
    assert.equal((await call('piClaim', win, { id })).status, 'OK', 'המחזיק נכנס שוב (מכשיר אחר / חזרה)');
    assert.equal((await call('piRelease', win, { id })).result.rel, true);
    assert.equal((await get(PFX() + 'pinv/' + id)).lk, undefined);
    assert.equal((await call('piClaim', other, { id })).status, 'OK');
    assert.equal((await call('piBeat', win, { id })).reason, 'locked');
  });

  it('תפוגה: 30 דקות בלי פעילות – אחר נכנס; 29 דקות – עדיין נעול; הקודם כבר לא שומר טיוטה', async () => {
    const id = await mk();
    assert.equal((await call('piClaim', P1, { id })).status, 'OK');
    await prep((d) => d.doc(PFX() + 'pinv/' + id).update({ 'lk.t': Date.now() - 29 * 60000 }));
    assert.equal((await call('piClaim', P2, { id })).reason, 'locked');
    await prep((d) => d.doc(PFX() + 'pinv/' + id).update({ 'lk.t': Date.now() - 31 * 60000 }));
    const r = await call('piClaim', P2, { id });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.lk.uid, P2);
    assert.equal((await call('piDraft', P1, { id, lines: LINES })).reason, 'locked');
    // טיוטה של המחזיק נשמרת ועובד אחר רואה אותה אחרי שחרור
    const L2 = LINES.map((l, i) => Object.assign({}, l, i === 0 ? { price: 6.9, wp: 5, wpSrc: 'man', cto: true } : {}));
    assert.equal((await call('piDraft', P2, { id, lines: L2, sup: 'אסם בע"מ' })).status, 'OK');
    await call('piRelease', P2, { id });
    const c = await call('piClaim', P1, { id });
    assert.equal(c.result.inv.lines[0].price, 6.9); assert.equal(c.result.inv.lines[0].cto, true); assert.equal(c.result.inv.sup, 'אסם בע"מ');
    assert.equal((await call('piDraft', P1, { id, lines: [{ n: 'x', bc: 'bad barcode!' }] })).reason, 'bad-barcode', 'מהמסך – ערך לא תקין נדחה');
  });

  it('piClaim: זיהוי לפי ברקוד + ספק, "קיים אצל ספק אחר", מוצר בלי ספק, עלות קודמת וסימון שינוי עלות', async () => {
    const id = await mk();
    const r = await call('piClaim', P1, { id });
    assert.equal(r.status, 'OK', r.text);
    const [m0, m1, m2] = r.result.m;
    assert.equal(r.result.vat, 18); assert.equal(r.result.ord, true);
    assert.equal(m0.k, 'bc'); assert.equal(m0.nosup, false); assert.equal(m0.m.pid, 'pA'); assert.equal(m0.m.price, 5.9); assert.equal(m0.m.wp, 4.5, 'עובד עם prc מקבל סיטונאי');
    assert.equal(m0.m.cost, 3.54); assert.equal(m0.m.costx, 3); assert.equal(m0.cch, 'up', '3.2 מול 3');
    assert.deepEqual(m0.oth.map((o) => o.pid), ['pO']); assert.equal(m0.oth[0].sup, 'שטראוס');
    assert.equal(m1.k, 'bc'); assert.equal(m1.nosup, true); assert.equal(m1.m.pid, 'pN'); assert.equal(m1.cch, '', 'בלי עלות קודמת');
    assert.equal(m2.m, null); assert.equal(m2.k, '');
    // ספק אחר בחשבונית: pA (אסם) עובר ל"ספק אחר", לא מוצע אוטומטית
    const id2 = (await call('piCreate', MGR, { reqId: rid(), sup: 'יוניליוור', lines: [LINES[0]] })).result.id;
    const r2 = await call('piClaim', MGR, { id: id2 });
    assert.equal(r2.result.m[0].m, null); assert.equal(r2.result.m[0].k, 'otherSup'); assert.deepEqual(r2.result.m[0].oth.map((o) => o.pid).sort(), ['pA', 'pO']);
  });

  it('שורה בלי ברקוד (תוספת ג\'): קוד פריט של אותו ספק, ואז שם מנורמל של אותו ספק; ספק אחר – לא; pid / "מוצר חדש" של המשתמש – נשמרים', async () => {
    await prep(async (d) => {
      await d.doc(PFX() + 'prod/pS').set({ name: 'חטיף תירס', price: 4, barcode: '', on: true, q: {}, sup: 'אסם', sku: 'K-77' });
      await d.doc(PFX() + 'prod/pM').set({ name: 'שוקו, בקבוק  1 ליטר', price: 9, barcode: '', on: true, q: {}, sup: 'אסם בע"מ' });
      await d.doc(PFX() + 'prod/pX').set({ name: 'מיץ ענבים', price: 9, barcode: '', on: true, q: {}, sup: 'שטראוס' });
    });
    const L = [
      { n: 'משהו אחר', sku: 'K-77', qty: 1 },
      { n: 'שוקו בקבוק 1 ליטר', qty: 1 },
      { n: 'שוקו בקבוק 1', qty: 1 },
      { n: 'מיץ ענבים', qty: 1 },
      { n: 'שוקו בקבוק 1 ליטר', qty: 1 },
      { n: 'כלשהו', qty: 1 },
    ];
    const id = await mk(MGR, L);
    assert.equal((await call('piClaim', P2, { id })).result.m[4].k, 'name');
    // המשתמש ביטל את ההתאמה (מוצר חדש) בשורה 5 וקישר ידנית בשורה 6 – נשמר בטיוטה ומכובד
    const L2 = L.map((l, i) => Object.assign({}, l, i === 4 ? { nw: true } : i === 5 ? { pid: 'pX' } : {}));
    assert.equal((await call('piDraft', P2, { id, lines: L2 })).status, 'OK');
    const r = await call('piClaim', P2, { id });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.m.map((x) => [x.k, x.m && x.m.pid]), [['sku', 'pS'], ['name', 'pM'], ['', null], ['', null], ['', null], ['pid', 'pX']]);
  });

  it('piFinish: רק המחזיק; מוצר קיים – מחיר/עלות כולל מע"מ/סיטונאי/מארז/קרטון/cto, כמות נוספת למלאי, שאר השדות לא משתנים; מוצר חדש נוצר; ניסיון חוזר לא מכפיל', async () => {
    await prep((d) => d.doc(`b/${A}/prod/pA`).update({ on: false })); // מוסתר ("מלאי לא פעיל") – חוזר לבד
    const id = await mk();
    const L = [
      Object.assign({}, LINES[0], { pid: 'pA', price: 6.9, wp: 5, wpSrc: 'man', ct: 24, cto: true }),
      Object.assign({}, LINES[1], { skip: true }),
      Object.assign({}, LINES[2], { price: 9.9, wp: 5.5, wpSrc: 'auto', cto: false }),
      Object.assign({}, LINES[0], { pid: 'pA', qty: 2, price: 1 }), // שורה נוספת לאותו מוצר: רק הכמות מצטרפת
    ];
    assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: L })).reason, 'not-locked', 'בלי כניסה – נדחה');
    assert.equal((await call('piClaim', P1, { id })).status, 'OK');
    assert.equal((await call('piFinish', P2, { id, reqId: rid(), br: 'br1', lines: L })).reason, 'locked');
    assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br2', lines: L })).reason, 'foreign-br', 'עובד משויך לסניף – רק לסניף שלו');
    assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [Object.assign({}, LINES[2], { price: undefined })] })).reason, 'bad-price', 'מוצר חדש בלי מחיר');
    const reqId = rid();
    const f = await call('piFinish', P1, { id, reqId, br: 'br1', lines: L });
    assert.equal(f.status, 'OK', f.text);
    assert.equal(f.result.added, 1); assert.equal(f.result.updated, 1); assert.equal(f.result.qty, 36, '12 של pA + 24 מארזים, בלי המרה נוספת לפי unit');
    const a = await get(PFX() + 'prod/pA');
    assert.equal(a.on, true, 'מוצר מוסתר שנכנס בתמחור חשבונית – חזר לפעיל');
    assert.equal(a.price, 6.9); assert.equal(a.ct, 24); assert.equal(a.cto, true); assert.equal(a.pk, 1);
    assert.deepEqual(a.q, { br1: 16, br2: 1 }, '4 + 10 + 2');
    assert.equal(a.name, 'במבה', 'השם במלאי לא מוחלף בשם מהחשבונית'); assert.equal(a.cat, 'c_x'); assert.deepEqual(a.bp, { br2: 6.5 }); assert.equal(a.note, 'הערה'); assert.equal(a.sup, 'אסם בע"מ');
    assert.equal((await get(PFX() + 'prod/pA/p/cost')).cost, 3.78, '3.2 + 18%');
    assert.equal((await get(PFX() + 'prod/pA/p/ws')).wp, 5);
    assert.equal((await get(PFX() + 'prod/pN')).q.br1, undefined, 'שורה שדולגה – לא נגעו'); assert.equal((await get(PFX() + 'prod/pN')).lin, undefined, 'שורה שדולגה – בלי "הגיע השבוע"');
    assert.ok(typeof a.lin === 'number' && Date.now() - a.lin < 120000, 'מוצר קיים שנכנס למלאי – "הגיע השבוע" (lin)');
    const fin = await get(PFX() + 'pinv/' + id);
    assert.equal(fin.st, 'done'); assert.equal(fin.lk, undefined); assert.equal(fin.fin.by, P1);
    const nid = fin.lines[2].pid; assert.ok(nid);
    const p = await get(PFX() + 'prod/' + nid);
    assert.equal(p.name, 'מוצר חדש'); assert.equal(p.barcode, '729099'); assert.equal(p.price, 9.9); assert.equal(p.pk, 6); assert.equal(p.ct, 12);
    assert.equal(p.cto, undefined); assert.equal(p.sup, 'אסם'); assert.deepEqual(p.q, { br1: 24 }); assert.equal(p.src, 'pinv'); assert.ok(typeof p.lin === 'number', 'מוצר חדש מחשבונית – lin');
    assert.equal((await get(PFX() + `prod/${nid}/p/cost`)).cost, 11.8, 'עלות מארז 10 + 18% – לא מחולקת שוב ב-ct'); assert.equal((await get(PFX() + `prod/${nid}/p/ws`)).wp, 5.5);
    const log = (await coll(PFX() + 'stockLog')).filter((x) => x.why === 'pinv');
    assert.deepEqual(log.map((x) => [x.prod, x.delta, x.br, x.pinv]).sort(), [[nid, 24, 'br1', id], ['pA', 12, 'br1', id]].sort());
    const again = await call('piFinish', P1, { id, reqId, br: 'br1', lines: L });
    assert.equal(again.status, 'OK'); assert.equal(again.result.dup, true); assert.equal(again.result.added, 1);
    assert.deepEqual((await get(PFX() + 'prod/pA')).q, { br1: 16, br2: 1 }, 'ניסיון חוזר לא מוסיף שוב');
    assert.equal((await coll(PFX() + 'prod')).length, 4);
    assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: L })).reason, 'closed');
    assert.equal((await call('piClaim', P2, { id })).reason, 'closed', 'אחרי סיום – נעלם לכולם מהעריכה');
  });

  it('קטגוריה (26.11.2026): piClaim מחזיר את הקטגוריות; מוצר חדש בלי קטגוריה / עם תת שלא שייכת – נדחה; עם קטגוריה ותת – נשמרות במוצר; מוצר קיים – לא נדרש', async () => {
    const id = await mk(MGR, [LINES[0], LINES[2]]);
    const cl = await call('piClaim', P1, { id });
    assert.equal(cl.status, 'OK', cl.text);
    assert.deepEqual(cl.result.cats.map((c) => [c.id, c.parent]).sort(), [['c_pi', ''], ['c_pi2', ''], ['s_pi', 'c_pi']]);
    AUTO_CAT.on = false;
    try {
      const L = [Object.assign({}, LINES[0], { pid: 'pA' }), Object.assign({}, LINES[2], { price: 9.9 })];
      const r0 = await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: L });
      assert.equal(r0.reason, 'bad-cat'); assert.match(r0.text, /שורה 2/);
      assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [L[0], Object.assign({ cat: 'c_pi2', sub: 's_pi' }, L[1])] })).reason, 'bad-cat', 'תת של קטגוריה אחרת');
      assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [L[0], Object.assign({ cat: 's_pi' }, L[1])] })).reason, 'bad-cat', 'תת במקום ראשית');
      assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [L[0], Object.assign({ cat: 'c_none' }, L[1])] })).reason, 'no-cat');
      assert.equal((await call('piDraft', P1, { id, lines: [Object.assign({ cat: 'c_pi', sub: 's_pi' }, L[1])] })).status, 'OK', 'cat/sub נשמרים בטיוטה');
      assert.deepEqual([(await get(PFX() + 'pinv/' + id)).lines[0].cat, (await get(PFX() + 'pinv/' + id)).lines[0].sub], ['c_pi', 's_pi']);
      const f = await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [L[0], Object.assign({ cat: 'c_pi', sub: 's_pi' }, L[1])] });
      assert.equal(f.status, 'OK', f.text);
      const nid = (await get(PFX() + 'pinv/' + id)).lines[1].pid;
      const p = await get(PFX() + 'prod/' + nid);
      assert.deepEqual([p.cat, p.sub], ['c_pi', 's_pi']);
      assert.equal((await get(PFX() + 'prod/pA')).cat, 'c_x', 'מוצר קיים – הקטגוריה לא משתנה');
      // עובד עם prc פותח קטגוריה חדשה מתוך המסך
      const nc = await call('saveCat', P1, { name: 'חדשה מהתמחור' }); assert.equal(nc.status, 'OK', nc.text);
    } finally { AUTO_CAT.on = true; }
  });

  it('2.12.2026: קטגוריה גם במוצר קיים – piClaim מחזיר cat/sub ו-pcat; שינוי נשמר במוצר (תת ריקה נמחקת); תת לא שייכת – נדחה; בלי cat – לא נוגעים', async () => {
    const id = await mk(MGR, [LINES[0], LINES[1]]);
    const cl = await call('piClaim', P1, { id });
    assert.equal(cl.status, 'OK', cl.text);
    assert.equal(cl.result.pcat, 1); assert.equal(cl.result.pro, 1);
    assert.equal(cl.result.m[0].m.cat, 'c_x');
    const L0 = Object.assign({}, LINES[0], { pid: 'pA' }), L1 = Object.assign({}, LINES[1], { pid: 'pN' });
    assert.equal((await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [Object.assign({ cat: 'c_pi2', sub: 's_pi' }, L0), L1] })).reason, 'bad-cat');
    await prep((d) => d.doc(PFX() + 'prod/pN').set({ sub: 'old' }, { merge: true }));
    const f = await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [Object.assign({ cat: 'c_pi', sub: 's_pi' }, L0), Object.assign({ cat: 'c_pi2' }, L1)] });
    assert.equal(f.status, 'OK', f.text);
    const a = await get(PFX() + 'prod/pA'), n = await get(PFX() + 'prod/pN');
    assert.deepEqual([a.cat, a.sub], ['c_pi', 's_pi']);
    assert.deepEqual([n.cat, n.sub], ['c_pi2', undefined], 'תת ריקה – נמחקת');
    assert.equal(a.note, 'הערה'); assert.deepEqual(a.bp, { br2: 6.5 }, 'שאר השדות לא נפגעו');
    const id2 = await mk(MGR, [LINES[0]]);
    assert.equal((await call('piClaim', P1, { id: id2 })).status, 'OK');
    assert.equal((await call('piFinish', P1, { id: id2, reqId: rid(), br: 'br1', lines: [L0] })).status, 'OK');
    assert.equal((await get(PFX() + 'prod/pA')).cat, 'c_pi', 'בלי cat בשורה – הקטגוריה לא משתנה');
  });

  it('2.12.2026: piPromo – מבצע מהתמחור: חדש / עריכה / צירוף / הוצאה; מנהל ועובד עם prc; בלי prc / בלי הזמנות – נחסם; קלט לא תקין – נדחה', async () => {
    const pr = (u, d) => call('piPromo', u, d);
    const a = await pr(P1, { op: 'set', pid: 'pA', p: { n: 'במבה 3 ב-10', type: 'nForX', cnt: 3, price: 1000, from: '2026-12-01', to: '2099-12-31', on: true } });
    assert.equal(a.status, 'OK', a.text);
    let d = await get(PFX() + 'promo/' + a.result.id);
    assert.deepEqual([d.n, d.type, d.cnt, d.price, d.cx, d.src, d.on], ['במבה 3 ב-10', 'nForX', 3, 1000, 'q', 'pinv', true]);
    assert.deepEqual(d.pids, ['pA']);
    // עריכה – שאר המוצרים ושדות הקופה נשמרים
    await prep((x) => x.doc(PFX() + 'promo/' + a.result.id).set({ pids: ['pA', 'pO'], clubOnly: true, cx: 'done' }, { merge: true }));
    const e = await pr(MGR, { op: 'set', id: a.result.id, pid: 'pA', p: { n: 'במבה 4 ב-10', type: 'nForX', cnt: 4, price: 1000, to: '2099-12-31', on: true } });
    assert.equal(e.status, 'OK', e.text);
    d = await get(PFX() + 'promo/' + a.result.id);
    assert.deepEqual([d.n, d.cnt, d.clubOnly, d.cx, d.from, d.src], ['במבה 4 ב-10', 4, true, 'q', undefined, 'pinv']); assert.deepEqual(d.pids, ['pA', 'pO']);
    // crAt (0.1.31): נקבע ביצירה, נשמר בעריכה / צירוף; מבצע ישן בלי crAt לא מקבל אותו
    const cr0 = (await get(PFX() + 'promo/' + a.result.id)).crAt;
    assert.ok(Number.isInteger(cr0), String(cr0));
    // get: המבצע על המוצר + לצירוף
    const g = await pr(P1, { op: 'get', pids: ['pA', 'pN'] });
    assert.equal(g.status, 'OK', g.text);
    assert.deepEqual(g.result.pr.map((x) => [x.id, x.mine]), [[a.result.id, ['pA']]]);
    assert.ok(g.result.all.some((x) => x.id === a.result.id && x.np === 2 && x.ed === true));
    // צירוף, צירוף כפול, הוצאה
    assert.equal((await pr(P1, { op: 'att', id: a.result.id, pid: 'pN' })).status, 'OK');
    assert.equal((await pr(P1, { op: 'att', id: a.result.id, pid: 'pN' })).result.dup, true);
    assert.deepEqual((await get(PFX() + 'promo/' + a.result.id)).pids, ['pA', 'pO', 'pN']);
    assert.equal((await pr(P1, { op: 'det', id: a.result.id, pid: 'pO' })).status, 'OK');
    assert.deepEqual((await get(PFX() + 'promo/' + a.result.id)).pids, ['pA', 'pN']);
    assert.equal((await get(PFX() + 'promo/' + a.result.id)).crAt, cr0);
    await prep((x) => x.doc(PFX() + 'promo/pold').set({ n: 'ישן', type: 'fixed', price: 300, on: true, pids: ['pA'], at: 1 }));
    assert.equal((await pr(MGR, { op: 'set', id: 'pold', pid: 'pA', p: { n: 'ישן 2', type: 'fixed', price: 350, on: true } })).status, 'OK');
    assert.deepEqual([(await get(PFX() + 'promo/pold')).crAt, (await get(PFX() + 'promo/pold')).cx], [undefined, 'q'], 'ישן נשאר ישן');
    // המוצר האחרון – המבצע נכבה ולא הופך למבצע על כל המוצרים
    const b = await pr(P1, { op: 'set', pid: 'pN', p: { n: 'ביסלי', type: 'fixed', price: 490, on: true } });
    assert.equal((await pr(P1, { op: 'det', id: b.result.id, pid: 'pN' })).status, 'OK');
    d = await get(PFX() + 'promo/' + b.result.id); assert.equal(d.on, false); assert.deepEqual(d.pids, ['pN']);
    // מבצע מסוג אחר / על כל המוצרים / קטגוריה – לא נערך מכאן
    await prep(async (x) => { await x.doc(PFX() + 'promo/px').set({ n: 'סל', type: 'basket', minAmt: 10000, pct: 5, on: true }); await x.doc(PFX() + 'promo/pall').set({ n: 'הכול', type: 'pct', pct: 5, on: true }); await x.doc(PFX() + 'promo/pcat').set({ n: 'קטגוריה', type: 'pct', pct: 5, on: true, cats: ['c_x'] }); });
    assert.equal((await pr(MGR, { op: 'set', id: 'px', pid: 'pA', p: { n: 'x', type: 'pct', pct: 5, on: true } })).reason, 'promo-kind');
    assert.equal((await pr(MGR, { op: 'set', id: 'pall', pid: 'pA', p: { n: 'x', type: 'pct', pct: 5, on: true } })).reason, 'promo-kind');
    assert.equal((await pr(MGR, { op: 'att', id: 'pcat', pid: 'pN' })).reason, 'promo-kind');
    const g2 = await pr(P1, { op: 'get', pids: ['pA'] });
    assert.ok(g2.result.pr.some((x) => x.id === 'pcat' && x.nc === 1), 'מבצע על הקטגוריה של המוצר – מוצג');
    await prep(async (x) => { await x.doc(PFX() + 'prod/pA').set({ sub: 's_x' }, { merge: true }); await x.doc(PFX() + 'promo/psub').set({ n: 'תת', type: 'pct', pct: 5, on: true, cats: ['s_x'] }); });
    assert.ok(!(await pr(P1, { op: 'get', pids: ['pA'] })).result.pr.some((x) => x.id === 'psub'), 'מבצע על תת הקטגוריה – לא מוצג (הקופה בודקת רק cat)');
    assert.ok(!g2.result.all.some((x) => ['px', 'pall', 'pcat'].includes(x.id)), 'לא מוצעים לצירוף');
    // קלט לא תקין
    for (const [p, why] of [[{ n: 'x', type: 'amt', amt: 100, on: true }, 'bad-field'], [{ n: 'x', type: 'bxgy', on: true }, 'bad-type'], [{ n: 'x', type: 'pct', pct: 100, on: true }, 'bad-pct'], [{ n: 'x', type: 'fixed', price: 4.9, on: true }, 'bad-price'],
      [{ n: 'x', type: 'nForX', cnt: 1, price: 100, on: true }, 'bad-n'], [{ n: '', type: 'fixed', price: 100, on: true }, 'bad-name'], [{ n: 'x', type: 'fixed', price: 100, on: true, from: '2099-01-02', to: '2099-01-01' }, 'bad-promo'], [{ n: 'x', type: 'fixed', price: 100, on: true, to: '2020-01-01' }, 'bad-promo'], [{ n: 'x', type: 'fixed', price: 100 }, 'bad-promo']]) {
      assert.equal((await pr(MGR, { op: 'set', pid: 'pA', p })).reason, why, JSON.stringify(p));
    }
    assert.equal((await pr(MGR, { op: 'set', pid: 'nope', p: { n: 'x', type: 'fixed', price: 100, on: true } })).reason, 'no-prod');
    assert.equal((await pr(MGR, { op: 'att', id: 'nope', pid: 'pA' })).reason, 'no-promo');
    assert.equal((await pr(MGR, { op: 'get', pids: ['a/b'] })).reason, 'bad-input');
    assert.equal((await pr(MGR, { op: 'zap', pid: 'pA' })).reason, 'bad-op');
    // הרשאות
    assert.equal((await pr(NOP, { op: 'get', pids: ['pA'] })).reason, 'no-perm');
    assert.equal((await pr(OLD, { op: 'set', pid: 'pA', p: { n: 'x', type: 'fixed', price: 100, on: true } })).reason, 'no-perm');
    assert.equal((await pr(SP, { op: 'get', pids: [] })).reason, 'no-orders', 'מדף בלבד – אין מלאי');
    assert.equal((await pr(null, { op: 'get', pids: [] })).status, 'UNAUTHENTICATED');
    // החוקים: עובד עם prc לא קורא ולא כותב promo ישירות
    await assertFails(db(P1).doc(PFX() + 'promo/' + a.result.id).get());
    await assertFails(db(P1).doc(PFX() + 'promo/zz').set({ n: 'x', type: 'pct', pct: 50, on: true }));
  });

  it('שינוי שם וכינויים (שלב 2): "שם במלאי" הופך לשם הראשי והישן נשמר ככינוי בלי כפילות; מוצר חדש בשם אחר; שורה בשם ישן מקבלת הצעה למוצר', async () => {
    await prep((d) => d.doc(PFX() + 'prod/pR').set({ name: 'צלחות עמוקות ירוקות', price: 12, barcode: '', on: true, q: { br1: 1 }, sup: 'אסם', al: ['צלחת ירוקה'] }));
    // piCreate (מהזיהוי) לא שומר nm – רק המסך של מי שמטפל
    const id0 = (await call('piCreate', NOP, { reqId: rid(), sup: 'אסם', lines: [{ n: 'x', nm: 'y', qty: 1 }] })).result.id;
    assert.equal((await get(PFX() + 'pinv/' + id0)).lines[0].nm, undefined);
    const L = [
      { n: 'צלחות עמוקות ירוקות', qty: 2, cost: 5, pid: 'pR', price: 12, nm: 'מגשים עמוקים' },
      { n: 'קערות ירוקות 20', qty: 3, cost: 2, price: 6, nm: 'קערות ירוקות' },
      { n: 'במבה 80 גרם', bc: '729001', qty: 1, cost: 3, pid: 'pA', nm: '' }, // nm ריק – השם לא משתנה; השם בחשבונית נשמר ככינוי (22.12.2026)
    ];
    const id = await mk(MGR, L);
    assert.equal((await call('piClaim', P1, { id })).status, 'OK');
    assert.equal((await call('piDraft', P1, { id, lines: L })).status, 'OK');
    assert.equal((await get(PFX() + 'pinv/' + id)).lines[0].nm, 'מגשים עמוקים', 'nm נשמר בטיוטה');
    assert.equal((await call('piDraft', P1, { id, lines: [{ n: 'x', nm: 5 }] })).reason, 'bad-field');
    const f = await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: L });
    assert.equal(f.status, 'OK', f.text);
    const r = await get(PFX() + 'prod/pR');
    assert.equal(r.name, 'מגשים עמוקים'); assert.deepEqual(r.al, ['צלחת ירוקה', 'צלחות עמוקות ירוקות'], 'השם הישן נשמר פעם אחת (גם בחשבונית)');
    assert.equal(r.price, 12); assert.deepEqual(r.q, { br1: 3 });
    const a = await get(PFX() + 'prod/pA'); assert.equal(a.name, 'במבה'); assert.deepEqual(a.al, ['במבה 80 גרם'], 'קישור למוצר בשם אחר – השם בחשבונית נשמר ככינוי');
    const log = (await coll(PFX() + 'stockLog')).find((x) => x.prod === 'pR' && x.why === 'prod');
    assert.match(log.note, /שם: צלחות עמוקות ירוקות → מגשים עמוקים/);
    const nid = (await get(PFX() + 'pinv/' + id)).lines[1].pid;
    const n = await get(PFX() + 'prod/' + nid); assert.equal(n.name, 'קערות ירוקות'); assert.deepEqual(n.al, ['קערות ירוקות 20']);
    // חשבונית חדשה מאותו ספק בשם הישן (בלי ברקוד) – הצעה למוצר ששמו שונה; גם כתיב קצת אחר (סופיות/גרשיים) ושם ישן קודם
    const id2 = await mk(MGR, [{ n: 'צלחות עמוקות ירוקות', qty: 1 }, { n: 'צלחת  ירוקה', qty: 1 }, { n: 'קערות ירוקות 20', qty: 1 }, { n: 'מגשים עמוקים', qty: 1 }, { n: 'בלי קשר', qty: 1 }]);
    const c = await call('piClaim', P2, { id: id2 });
    assert.equal(c.status, 'OK', c.text);
    assert.deepEqual(c.result.m.map((x) => [x.k, x.m && x.m.pid]), [['al', 'pR'], ['al', 'pR'], ['al', nid], ['name', 'pR'], ['', null]]);
    assert.equal(c.result.m[0].m.name, 'מגשים עמוקים'); assert.ok(c.result.m[0].m.al.includes('צלחות עמוקות ירוקות'));
    // ספק אחר – כינוי של מוצר של ספק אחר לא מוצע
    const id3 = (await call('piCreate', MGR, { reqId: rid(), sup: 'שטראוס', lines: [{ n: 'צלחות עמוקות ירוקות', qty: 1 }] })).result.id;
    assert.equal((await call('piClaim', MGR, { id: id3 })).result.m[0].k, '');
    // שינוי שם חזרה לשם ישן: הכינוי יוצא מהרשימה (הוא שוב השם הראשי), והשם "מגשים עמוקים" נשמר ככינוי
    const id4 = await mk(MGR, [{ n: 'מגשים עמוקים', qty: 1, cost: 5, pid: 'pR', nm: 'צלחת ירוקה' }]);
    assert.equal((await call('piClaim', MGR, { id: id4 })).status, 'OK');
    assert.equal((await call('piFinish', MGR, { id: id4, reqId: rid(), br: 'br1', lines: [{ n: 'מגשים עמוקים', qty: 1, cost: 5, pid: 'pR', nm: 'צלחת ירוקה' }] })).status, 'OK');
    const r2 = await get(PFX() + 'prod/pR');
    assert.equal(r2.name, 'צלחת ירוקה'); assert.deepEqual(r2.al, ['צלחות עמוקות ירוקות', 'מגשים עמוקים']);
  });

  it('piVoid: מנהל בלבד, על חשבונית פנויה (או שהנעילה פגה); עובד – נחסם', async () => {
    const id = await mk();
    assert.equal((await call('piVoid', P1, { id })).reason, 'manager-only');
    assert.equal((await call('piVoid', MGR, { id })).status, 'OK');
    assert.equal((await get(PFX() + 'pinv/' + id)).st, 'void');
    assert.equal((await call('piVoid', MGR, { id })).result.dup, true);
    assert.equal((await call('piClaim', P1, { id })).reason, 'closed');
    assert.deepEqual((await get(PFX() + 'prod/pA')).q, { br1: 4, br2: 1 });
  });

  it('rev (סבב 1 לשלב 4): piClaim מחזיר גרסה; piDraft / piFinish רק על הגרסה שנטענה – מסך ישן נדחה ב-conflict ולא דורס; בלי rev – נדחה', async () => {
    const id = await mk();
    const a = await call('piClaim', P1, { id });
    assert.equal(a.result.rev, 0);
    const d1 = await call('piDraft', P1, { id, rev: 0, lines: [Object.assign({}, LINES[0], { price: 7 })] });
    assert.equal(d1.status, 'OK', d1.text); assert.equal(d1.result.rev, 1);
    assert.equal((await call('piDraft', P1, { id, rev: 0, lines: LINES })).reason, 'conflict', 'גרסה ישנה – נדחה');
    assert.equal((await call('piDraft', P1, { id, lines: LINES, rev: 'x' })).reason, 'bad-rev');
    AUTO_REV.on = false;
    try { assert.equal((await call('piDraft', P1, { id, lines: LINES })).reason, 'bad-rev', 'בלי rev – נדחה'); } finally { AUTO_REV.on = true; }
    // התרחיש מהדוח: הנעילה של P1 פגה → P2 נכנס, שומר טיוטה ויוצא → P1 חוזר עם המסך הישן (rev 1)
    await prep((d) => d.doc(PFX() + 'pinv/' + id).update({ 'lk.t': Date.now() - 31 * 60 * 1000 }));
    const b = await call('piClaim', P2, { id });
    assert.equal(b.status, 'OK', b.text); assert.equal(b.result.rev, 1); assert.equal(b.result.inv.lines[0].price, 7);
    const L2 = [Object.assign({}, LINES[0], { price: 9.9 })];
    assert.equal((await call('piDraft', P2, { id, rev: 1, lines: L2 })).result.rev, 2);
    assert.equal((await call('piRelease', P2, { id })).result.rel, true);
    assert.equal((await call('piDraft', P1, { id, rev: 1, lines: LINES })).reason, 'not-locked', 'P1 כבר לא מחזיק');
    const c = await call('piClaim', P1, { id });
    assert.equal(c.result.rev, 2, 'P1 רואה שהגרסה השתנתה'); assert.equal(c.result.inv.lines[0].price, 9.9);
    assert.equal((await call('piDraft', P1, { id, rev: 1, lines: LINES })).reason, 'conflict', 'גם אחרי כניסה מחדש – השורות הישנות לא נשמרות');
    assert.equal((await call('piFinish', P1, { id, reqId: rid(), rev: 1, br: 'br1', lines: L2.map((l) => Object.assign({ pid: 'pA' }, l)) })).reason, 'conflict', 'סיום על גרסה ישנה – נדחה, המלאי לא משתנה');
    assert.deepEqual((await get(PFX() + 'prod/pA')).q, { br1: 4, br2: 1 });
    assert.equal((await get(PFX() + 'pinv/' + id)).lines[0].price, 9.9, 'הטיוטה של P2 נשמרה');
    const reqId = rid();
    const f = await call('piFinish', P1, { id, reqId, rev: 2, br: 'br1', lines: L2.map((l) => Object.assign({ pid: 'pA' }, l)) });
    assert.equal(f.status, 'OK', f.text); assert.equal((await get(PFX() + 'pinv/' + id)).rev, 3);
    assert.equal((await call('piFinish', P1, { id, reqId, rev: 2, br: 'br1', lines: L2 })).result.dup, true, 'ניסיון חוזר אחרי הצלחה – dup (לא conflict)');
  });

  it('piImg (שלב 4): צילום בחלקים – מי ששלח (גם בלי prc) או מנהל; אחר / קובץ שאינו תמונה / גדול מדי – נחסם; np רק בחלק האחרון; קריאה לפי prc', async () => {
    const r0 = await call('piCreate', NOP, { reqId: rid(), sup: 'אסם', lines: [LINES[0]] });
    const id = r0.result.id;
    const img = 'data:image/jpeg;base64,' + 'A'.repeat(1000);
    const a = await call('piImg', NOP, { id, k: 0, np: 2, data: img.slice(0, 600) });
    assert.equal(a.status, 'OK', a.text);
    assert.equal((await get(PFX() + 'pinv/' + id)).np, undefined, 'חלק ראשון מתוך 2 – עוד לא מוצג');
    assert.equal((await call('piImg', NOP, { id, k: 1, np: 2, data: img.slice(600) })).status, 'OK');
    assert.equal((await get(PFX() + 'pinv/' + id)).np, 2);
    assert.equal((await get(PFX() + 'pinv/' + id + '/p/0')).data + (await get(PFX() + 'pinv/' + id + '/p/1')).data, img);
    // מנהל מעלה מחדש בחלק אחד – החלק הישן נמחק
    assert.equal((await call('piImg', MGR, { id, k: 0, np: 1, data: img })).status, 'OK');
    assert.equal((await get(PFX() + 'pinv/' + id)).np, 1); assert.equal(await get(PFX() + 'pinv/' + id + '/p/1'), null);
    // עובד אחר (גם עם prc) – לא; בלי התחברות – לא
    assert.equal((await call('piImg', P1, { id, k: 0, np: 1, data: img })).reason, 'not-owner');
    assert.equal((await call('piImg', null, { id, k: 0, np: 1, data: img })).status, 'UNAUTHENTICATED');
    // תוכן וגודל
    assert.equal((await call('piImg', NOP, { id, k: 0, np: 1, data: '<html><script>alert(1)</script>' })).reason, 'bad-img');
    assert.equal((await call('piImg', NOP, { id, k: 0, np: 1, data: 'data:text/html;base64,AAAA' })).reason, 'bad-img');
    assert.equal((await call('piImg', NOP, { id, k: 0, np: 1, data: 'data:image/jpeg;base64,' + 'A'.repeat(700000) })).reason, 'img-big');
    assert.equal((await call('piImg', NOP, { id, k: 0, np: 9, data: img })).reason, 'img-big');
    assert.equal((await call('piImg', NOP, { id, k: 2, np: 2, data: 'AAAA' })).reason, 'bad-part');
    assert.equal((await call('piImg', NOP, { id, k: 0, np: 1, data: img, x: 1 })).reason, 'bad-field');
    assert.equal((await call('piImg', NOP, { id: 'nope12345', k: 0, np: 1, data: img })).reason, 'no-pinv');
    // קריאה: עובד עם prc ומנהל – כן; מי ששלח בלי prc – לא; כתיבה מהאפליקציה – לאף אחד
    await assertSucceeds(db(P1).doc(PFX() + 'pinv/' + id + '/p/0').get());
    await assertSucceeds(db(MGR).doc(PFX() + 'pinv/' + id + '/p/0').get());
    await assertFails(db(NOP).doc(PFX() + 'pinv/' + id + '/p/0').get());
    await assertFails(db(MGR).doc(PFX() + 'pinv/' + id + '/p/0').set({ data: img }));
    // piClaim מחזיר np; חשבונית סגורה – אין העלאה
    const c = await call('piClaim', P1, { id });
    assert.equal(c.result.inv.np, 1);
    const f = await call('piFinish', P1, { id, reqId: rid(), br: 'br1', lines: [Object.assign({}, LINES[0], { pid: 'pA', price: 5.9 })] });
    assert.equal(f.status, 'OK', f.text);
    assert.equal((await call('piImg', NOP, { id, k: 0, np: 1, data: img })).reason, 'closed');
  });

  it('עסק עם מדף בלבד: עובד עם prc קורא ומטפל; בלי זיהוי מלאי; סיום רק סוגר', async () => {
    const r0 = await call('piCreate', SM, { reqId: rid(), sup: 'אסם', lines: [LINES[0]] });
    const id = r0.result.id;
    await assertSucceeds(db(SP).doc(PFX(S) + 'pinv/' + id).get());
    const c = await call('piClaim', SP, { id });
    assert.equal(c.status, 'OK', c.text); assert.equal(c.result.ord, false); assert.deepEqual(c.result.m, []);
    const f = await call('piFinish', SP, { id, reqId: rid(), lines: [Object.assign({}, LINES[0], { price: 5 })] });
    assert.equal(f.status, 'OK', f.text); assert.equal(f.result.added, 0);
    assert.equal((await get(PFX(S) + 'pinv/' + id)).st, 'done');
    assert.equal((await coll(PFX(S) + 'prod')).length, 0);
  });

  it('saveProduct: שדה cto (רק קרטונים סגורים) – תוספתי; false מוחק; ערך לא תקין נדחה', async () => {
    assert.equal((await call('saveProduct', MGR, { id: 'pN', name: 'ביסלי', price: 6.9, cto: true })).status, 'OK');
    assert.equal((await get(PFX() + 'prod/pN')).cto, true);
    assert.equal((await call('saveProduct', MGR, { id: 'pN', name: 'ביסלי', price: 6.9, cto: false })).status, 'OK');
    assert.equal((await get(PFX() + 'prod/pN')).cto, undefined);
    assert.equal((await call('saveProduct', MGR, { id: 'pN', name: 'ביסלי', price: 6.9, cto: 'כן' })).reason, 'bad-field');
  });
});

describe('תמחור – לארג\' פעמי במצב legacy (שורש)', () => {
  const LM = 'pil_mgr', LE = 'pil_emp', LP = 'pil_prc';
  beforeEach(async () => {
    await env.clearFirestore();
    await prep(async (d) => {
      const b = d.batch();
      b.set(d.doc('admins/' + LM), { email: 'lm@x.invalid' });
      b.set(d.doc('staff/' + LM), { name: LM, role: 'manager', active: true });
      b.set(d.doc('staff/' + LE), { name: LE, role: 'employee', active: true }); // עובד ישן בלי perms – prc כבוי (החלטה 5)
      b.set(d.doc('staff/' + LP), { name: 'עם הרשאה', role: 'employee', active: true, perms: PRC });
      b.set(d.doc('prod/pA'), { name: 'עוגה', price: 10, barcode: '7290', on: true, q: { _: 5 }, sup: 'אסם' });
      await b.commit();
    });
  });
  it('עובד ישן – לא רואה ולא מטפל; עובד עם prc ומנהל – כן; הכמות נוספת ב-q._', async () => {
    const id = (await call('piCreate', LE, { reqId: rid(), sup: 'אסם', lines: [{ n: 'עוגה', bc: '7290', qty: 3, cost: 4 }] })).result.id;
    assert.ok(await get('pinv/' + id)); assert.equal(await get(`b/largpeami/pinv/${id}`), null);
    assert.equal((await call('piClaim', LE, { id })).reason, 'no-perm');
    await assertFails(db(LE).doc('pinv/' + id).get());
    await assertSucceeds(db(LP).doc('pinv/' + id).get());
    await assertSucceeds(db(LM).collection('pinv').get());
    await assertFails(db(LM).doc('pinv/' + id).update({ st: 'done' }));
    const c = await call('piClaim', LP, { id });
    assert.equal(c.status, 'OK', c.text); assert.equal(c.result.m[0].m.pid, 'pA');
    const f = await call('piFinish', LP, { id, reqId: rid(), lines: [{ n: 'עוגה', bc: '7290', qty: 3, cost: 4, pid: 'pA', price: 12 }] });
    assert.equal(f.status, 'OK', f.text);
    assert.deepEqual((await get('prod/pA')).q, { _: 8 }); assert.equal((await get('prod/pA')).price, 12);
    assert.equal((await get('prod/pA/p/cost')).cost, 4.72);
  });

  // החלטה 8 (שלב 7): setStaffPrc – מנהל העסק מדליק/מכבה לעובד רק את prc, ורק בעסק במצב legacy
  it('setStaffPrc: מנהל בלבד; רק prc – עובד ישן מקבל את ברירות המחדל + prc, עובד עם perms – רק prc משתנה; עובד לא מדליק לעצמו', async () => {
    const DEF = require('../functions/lib/roles').DEFAULT_PERMS;
    const id = (await call('piCreate', LE, { reqId: rid(), sup: 'אסם', lines: [{ n: 'עוגה', bc: '7290', qty: 1, cost: 4 }] })).result.id;
    // עובד (גם עם prc) – לא לעצמו ולא לאחר; לא השתנה כלום
    for (const [u, t] of [[LE, LE], [LP, LP], [LP, LE]]) {
      const r = await call('setStaffPrc', u, { uid: t, on: true });
      assert.equal(r.reason, 'manager-only', u + '→' + t);
    }
    assert.equal((await get('staff/' + LE)).perms, undefined);
    assert.equal((await call('setStaffPrc', null, { uid: LE, on: true })).status, 'UNAUTHENTICATED');
    // קלט לא תקין / מנהל / לא קיים
    assert.equal((await call('setStaffPrc', LM, { uid: LE, on: 'yes' })).reason, 'bad-on');
    assert.equal((await call('setStaffPrc', LM, { uid: 'bad uid', on: true })).reason, 'bad-uid');
    assert.equal((await call('setStaffPrc', LM, { uid: 'ghost', on: true })).reason, 'no-staff');
    assert.equal((await call('setStaffPrc', LM, { uid: LM, on: true })).reason, 'is-admin');
    // כיבוי לעובד ישן בלי perms – אין שינוי במסמך
    assert.equal((await call('setStaffPrc', LM, { uid: LE, on: false })).status, 'OK');
    assert.equal((await get('staff/' + LE)).perms, undefined);
    // הדלקה לעובד ישן: מפה מלאה של ברירות המחדל + prc (שאר ההרשאות כמו היום – גם בחוקים: הזמנות בשורש)
    const on = await call('setStaffPrc', LM, { uid: LE, on: true });
    assert.equal(on.status, 'OK', on.text); assert.deepEqual(on.result, { ok: true, uid: LE, prc: true });
    const s1 = await get('staff/' + LE);
    assert.deepEqual(s1.perms, Object.assign({}, DEF, { prc: true }));
    assert.equal(s1.active, true); assert.equal(s1.name, LE); assert.equal(s1.role, 'employee');
    await assertSucceeds(db(LE).doc('pinv/' + id).get());
    assert.equal((await call('piClaim', LE, { id })).status, 'OK');
    await assertSucceeds(db(LE).collection('prod').get()); // מתג "הזמנות" (ברירת מחדל) עדיין פעיל
    // כיבוי: רק prc משתנה
    assert.equal((await call('setStaffPrc', LM, { uid: LE, on: false })).status, 'OK');
    assert.deepEqual((await get('staff/' + LE)).perms, Object.assign({}, DEF, { prc: false }));
    await assertFails(db(LE).doc('pinv/' + id).get());
    // עובד שכבר יש לו perms (כאן: הכול כבוי חוץ מ-prc) – רק prc משתנה
    assert.equal((await call('setStaffPrc', LM, { uid: LP, on: false })).status, 'OK');
    assert.deepEqual((await get('staff/' + LP)).perms, Object.assign({}, PRC, { prc: false }));
    assert.equal((await call('setStaffPrc', LM, { uid: LP, on: true })).status, 'OK');
    assert.deepEqual((await get('staff/' + LP)).perms, PRC);
    // רישום ביומן
    const acts = (await coll('b/largpeami/audit')).filter((x) => x.act === 'setStaffPrc').map((x) => x.note).sort();
    assert.deepEqual(acts, [LE + '=false', LE + '=false', LE + '=true', LP + '=false', LP + '=true'].sort());
    // 19.11.2026: המתג yl ("שלוחות הקו") – גם ב-legacy; רק yl משתנה
    assert.equal((await call('setStaffPrc', LM, { uid: LE, on: true, key: 'yl' })).status, 'OK');
    assert.deepEqual((await get('staff/' + LE)).perms, Object.assign({}, DEF, { prc: false, yl: true }));
    assert.equal((await call('setStaffPrc', LP, { uid: LE, on: false, key: 'yl' })).reason, 'manager-only');
    assert.equal((await get('staff/' + LE)).perms.yl, true);
    // setStaffPerms ב-legacy – עדיין נדחה (שאר ההרשאות לא משתנות מהאפליקציה)
    assert.equal((await call('setStaffPerms', LM, { bizId: 'largpeami', uid: LE, perms: { prc: true } })).reason, 'not-superadmin');
  });
});

describe('setStaffPrc – עסק במבנה b (19.11.2026: מותר גם כאן) והמתג yl ("שלוחות הקו")', () => {
  beforeEach(() => seed());
  it('מנהל העסק: prc ו-yl לעובד; רק המתג שנשלח משתנה; עובד ישן מקבל ברירות מחדל + המתג; עובד – לא; מנהל־על – כן; מתג לא מוכר / מנהל – נדחה', async () => {
    const DEF = require('../functions/lib/roles').DEFAULT_PERMS;
    // עובד (גם עם prc) – לא לעצמו ולא לאחר
    for (const key of [undefined, 'prc', 'yl']) assert.equal((await call('setStaffPrc', P1, { uid: OLD, on: true, key })).reason, 'manager-only', String(key));
    assert.equal((await get(`b/${A}/staff/${OLD}`)).perms, undefined);
    assert.equal((await call('setStaffPrc', MGR, { uid: OLD, on: true, key: 'sal' })).reason, 'bad-key');
    assert.equal((await call('setStaffPrc', MGR, { uid: OLD, on: true, key: 7 })).reason, 'bad-key');
    assert.equal((await call('setStaffPrc', MGR, { uid: MGR, on: true, key: 'yl' })).reason, 'is-admin');
    // yl לעובד ישן בלי perms: ברירות המחדל + yl (שאר ההרשאות כמו היום)
    const y = await call('setStaffPrc', MGR, { uid: OLD, on: true, key: 'yl' });
    assert.equal(y.status, 'OK', y.text); assert.deepEqual(y.result, { ok: true, uid: OLD, yl: true });
    assert.deepEqual((await get(`b/${A}/staff/${OLD}`)).perms, Object.assign({}, DEF, { yl: true }));
    // בלי key = prc (גרסאות ישנות של האפליקציה): רק prc משתנה, yl נשאר
    assert.equal((await call('setStaffPrc', MGR, { uid: OLD, on: true })).status, 'OK');
    assert.deepEqual((await get(`b/${A}/staff/${OLD}`)).perms, Object.assign({}, DEF, { yl: true, prc: true }));
    // עובד עם perms – רק המתג שנשלח
    assert.equal((await call('setStaffPrc', MGR, { uid: P1, on: true, key: 'yl' })).status, 'OK');
    assert.deepEqual((await get(`b/${A}/staff/${P1}`)).perms, Object.assign({}, PRC, { yl: true }));
    assert.equal((await call('setStaffPrc', MGR, { uid: P1, on: false, key: 'prc' })).status, 'OK');
    assert.deepEqual((await get(`b/${A}/staff/${P1}`)).perms, Object.assign({}, PRC, { yl: true, prc: false }));
    // מנהל־על בתוך העסק – מותר
    assert.equal((await call('setStaffPrc', SUPER, { bizId: A, uid: P2, on: true, key: 'yl' })).status, 'OK');
    assert.equal((await get(`b/${A}/staff/${P2}`)).perms.yl, true);
    // רישום ביומן: prc – כמו קודם (uid=on); yl – uid:yl=on
    const acts = (await coll(`b/${A}/audit`)).filter((x) => x.act === 'setStaffPrc').map((x) => x.note).sort();
    assert.deepEqual(acts, [OLD + ':yl=true', OLD + '=true', P1 + ':yl=true', P1 + '=false', P2 + ':yl=true'].sort());
  });
  it('תוספת כבויה בעסק – נדחה (feature-off) ובלי שינוי: yl בלי yemot, prc בלי מדף והזמנות', async () => {
    assert.equal((await call('setStaffPrc', SM, { uid: SP, on: true, key: 'yl' })).reason, 'feature-off'); // מדף בלבד – אין קו
    assert.equal((await call('setStaffPrc', SM, { uid: SP, on: false, key: 'prc' })).status, 'OK'); // מדף – prc מותר
    assert.deepEqual((await get(`b/${S}/staff/${SP}`)).perms, Object.assign({}, PRC, { prc: false }));
    await prep((d) => d.doc(`b/${X}/staff/xw`).set({ name: 'x', role: 'employee', active: true }));
    for (const key of ['prc', 'yl', undefined]) assert.equal((await call('setStaffPrc', XM, { uid: 'xw', on: true, key })).reason, 'feature-off', String(key));
    assert.equal((await get(`b/${X}/staff/xw`)).perms, undefined);
  });
});

// 29.11.2026 (משימה 2026-11-29_חיסכון-עובדים-וזיכויים): חיסכון לפי עובד (psav / psavl) וממתין לזיכויים (pcred), piSavList / piCredList / piCredClose, המתג crd
describe('תמחור – חיסכון לפי עובד וממתין לזיכויים', () => {
  const CR = 'pi_crd', SV = 'pi_sav';
  beforeEach(async () => {
    await seed();
    await prep(async (d) => {
      const b = d.batch();
      b.set(d.doc(`b/${A}/cfg/main`), { data: JSON.stringify({ cats: [{ id: 'c_emp', name: 'משכורות', beh: 'emp', subs: [{ id: 'e_a', name: 'אבי' }, { id: 'e_b', name: 'בני' }] }, { id: 'c_sup', name: 'ספקים', beh: 'sup', subs: [{ id: 's_1', name: 'אסם' }] }] }) });
      b.set(d.doc(`b/${A}/staff/${CR}`), { name: 'זיכויים', role: 'employee', active: true, perms: Object.assign({}, NONE, { crd: true }) });
      b.set(d.doc('users/' + CR), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: CR + '@x.invalid', createdAt: 1 });
      b.set(d.doc(`b/${A}/staff/${SV}`), { name: 'השוואה', role: 'employee', active: true, perms: Object.assign({}, NONE, { sav: true }) });
      b.set(d.doc('users/' + SV), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: SV + '@x.invalid', createdAt: 1 });
      await b.commit();
    });
  });
  // חשבונית אחת לפריט pA (עלות במלאי 3.54 כולל מע"מ = 3 לפני מע"מ), סגירה ע"י המנהל
  const L0 = { n: 'במבה 80 גרם', bc: '729001', unit: 'u', pid: 'pA' };
  async function fin(line, reqId) {
    const id = await mk(MGR, [Object.assign({}, L0, line)]);
    assert.equal((await call('piClaim', MGR, { id })).status, 'OK');
    const f = await call('piFinish', MGR, { id, reqId: reqId || rid(), br: 'br1', lines: [Object.assign({}, L0, line)] });
    assert.equal(f.status, 'OK', f.text);
    return Object.assign({ id }, f.result);
  }
  const segs = async () => ((await get(PFX() + 'psav/pA')) || {}).segs || [];
  const led = async () => (await coll(PFX() + 'psavl')).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  const cost = async () => (await get(PFX() + 'prod/pA/p/cost')).cost;

  it('ירידה + עובד: חלק וספר; חשבונית הבאה באותו מחיר – שוב; ירידה של עובד אחר – כל אחד את החלק שלו; עלה במודע – החלקים נגמרים, הספר נשאר', async () => {
    const f1 = await fin({ qty: 10, cost: 2.5, dn: 'e_a', dnN: 'שם מהמסך' });
    assert.equal(f1.sv, 1); assert.equal(f1.cr, 0);
    assert.equal(await cost(), 2.95, 'העלות במלאי ירדה כרגיל (כולל מע"מ)');
    let S = await segs();
    assert.equal(S.length, 1); assert.deepEqual([S[0].emp, S[0].name, S[0].hi, S[0].lo, S[0].pinv], ['e_a', 'אבי', 3, 2.5, f1.id], 'השם מכרטיס העובד, לא מהמסך');
    let G = await led();
    assert.equal(G.length, 1);
    assert.deepEqual([G[0].emp, G[0].name, G[0].pid, G[0].pn, G[0].sup, G[0].inv, G[0].date, G[0].ym, G[0].qty, G[0].hi, G[0].lo, G[0].unit, G[0].total],
      ['e_a', 'אבי', 'pA', 'במבה', 'אסם', '5001', '2026-11-12', '2026-11', 10, 3, 2.5, 0.5, 5]);
    // אותו מחיר – נצבר שוב
    const f2 = await fin({ qty: 4, cost: 2.5 });
    assert.equal(f2.sv, 1); G = await led();
    assert.equal(G.length, 2); assert.equal(G[1].total, 2); assert.equal(G[1].pinv, f2.id);
    // ירידה נוספת ע"י בני: 2.5 → 2. אבי 0.5, בני 0.5 ליחידה
    await fin({ qty: 10, cost: 2, dn: 'e_b' });
    S = await segs();
    assert.deepEqual(S.map((g) => [g.emp, g.hi, g.lo]), [['e_a', 3, 2.5], ['e_b', 2.5, 2]]);
    G = await led();
    assert.equal(G.length, 4); assert.deepEqual(G.slice(2).map((x) => [x.emp, x.unit, x.total]).sort(), [['e_a', 0.5, 5], ['e_b', 0.5, 5]]);
    // ירידה בלי עובד (אף אחד) – אין חלק חדש, החלקים הקיימים ממשיכים
    await fin({ qty: 1, cost: 1.9 });
    assert.equal((await segs()).length, 2); assert.equal((await led()).length, 6);
    // עלה במודע ל-2.6: שני החלקים (lo 2.5 ו-2) נגמרים, אין רישום חדש, מה שנצבר נשאר
    const f5 = await fin({ qty: 5, cost: 2.6, up: 'ok' });
    assert.equal(f5.sv, 0); assert.deepEqual(await segs(), []);
    assert.equal((await led()).length, 6); assert.equal(await cost(), 3.07);
    // piSavList – מנהל ועובד עם המתג sav; עובד בלי sav / עובד ישן / עם prc בלבד – נחסמים (תוספת בעל העסק 29.11.2026)
    for (const u of [NOP, OLD, P1]) assert.equal((await call('piSavList', u, { ym: '2026-11' })).reason, 'no-perm', u);
    for (const u of [SV, MGR]) {
      const r = await call('piSavList', u, { ym: '2026-11' });
      assert.equal(r.status, 'OK', r.text);
      const a = r.result.emps.find((e) => e.emp === 'e_a'), b = r.result.emps.find((e) => e.emp === 'e_b');
      assert.equal(a.name, 'אבי'); assert.equal(a.m['2026-11'], 12.5, '5 + 2 + 5 + 0.5'); assert.equal(b.m['2026-11'], 5.5);
      assert.equal(r.result.rows.length, 6);
    }
    assert.equal((await call('piSavList', SV, { ym: '2026-13' })).reason, 'bad-ym');
    assert.equal((await call('piSavList', XM, {})).reason, 'feature-off');
    assert.equal((await call('piSavList', null, {})).status, 'UNAUTHENTICATED');
  });

  it('עלייה + "צריך זיכוי": שורת זיכוי עם הפרש לפני ואחרי מע"מ, העלות במלאי לא משתנה, החלק ממשיך ונרשם חיסכון; סיום כפול – בלי כפילות', async () => {
    await fin({ qty: 10, cost: 2.5, dn: 'e_a' });
    const reqId = rid();
    const f = await fin({ qty: 50, cost: 3.2, up: 'cr' }, reqId);
    assert.equal(f.cr, 1); assert.equal(f.sv, 1);
    assert.equal(await cost(), 2.95, 'העלות הזולה הקודמת נשארת');
    assert.equal((await segs()).length, 1);
    const C = await coll(PFX() + 'pcred');
    assert.equal(C.length, 1);
    assert.deepEqual([C[0].id, C[0].st, C[0].sup, C[0].pid, C[0].pn, C[0].oldEx, C[0].newEx, C[0].qty, C[0].diffEx, C[0].diffInc, C[0].inv, C[0].date, C[0].pinv],
      [f.id + '_0', 'open', 'אסם', 'pA', 'במבה', 2.5, 3.2, 50, 35, 41.3, '5001', '2026-11-12', f.id]);
    const G = await led();
    assert.equal(G.length, 2); assert.deepEqual([G[1].qty, G[1].unit, G[1].total], [50, 0.5, 25]);
    // סיום כפול (אותו reqId) – מחזיר dup, לא נוצר שום דבר נוסף
    const d = await call('piFinish', MGR, { id: f.id, reqId, br: 'br1', lines: [Object.assign({}, L0, { qty: 50, cost: 3.2, up: 'cr' })] });
    assert.equal(d.status, 'OK', d.text); assert.equal(d.result.dup, true); assert.equal(d.result.cr, 1);
    assert.equal((await coll(PFX() + 'pcred')).length, 1); assert.equal((await led()).length, 2);
    // בלי בחירה בעלייה – ברירת המחדל "עלה במודע"
    await fin({ qty: 1, cost: 3.3 });
    assert.equal(await cost(), 3.89); assert.deepEqual(await segs(), []);
  });

  it('סבב 1: "צריך זיכוי" בכמות 0 – בלי שורת זיכוי, העלות הקודמת נשמרת; עובד שאינו כרטיס עובד – הייחוס לא נרשם והסיום עובר', async () => {
    await fin({ qty: 10, cost: 2.5 });
    const f = await fin({ qty: 0, cost: 3.5, up: 'cr' });
    assert.equal(f.cr, 0); assert.equal((await coll(PFX() + 'pcred')).length, 0); assert.equal(await cost(), 2.95);
    const g = await fin({ qty: 3, cost: 2, dn: 'e_zz', dnN: 'מומצא' });
    assert.equal(g.sv, 0); assert.deepEqual(await segs(), []); assert.equal((await led()).length, 0); assert.equal(await cost(), 2.36);
  });

  it('הרשאות זיכויים: מנהל ועובד עם crd – רואים וסוגרים; עובד בלי crd / עובד ישן / עם prc בלבד – נחסמים; קלט לא תקין נדחה', async () => {
    await fin({ qty: 10, cost: 2.5 });
    const f = await fin({ qty: 2, cost: 2.75, up: 'cr' });
    for (const u of [NOP, OLD, P1]) {
      assert.equal((await call('piCredList', u, {})).reason, 'no-perm', u);
      assert.equal((await call('piCredClose', u, { id: f.id + '_0' })).reason, 'no-perm', u);
    }
    for (const u of [MGR, CR]) {
      const r = await call('piCredList', u, {});
      assert.equal(r.status, 'OK', r.text); assert.equal(r.result.open.length, 1); assert.equal(r.result.open[0].diffEx, 0.5); assert.equal(r.result.open[0].diffInc, 0.59);
    }
    assert.equal((await call('piCredClose', CR, { id: f.id + '_0', note: 7 })).reason, 'bad-note');
    assert.equal((await call('piCredClose', CR, { id: 'nope' })).reason, 'no-cred');
    const c = await call('piCredClose', CR, { id: f.id + '_0', note: 'זיכוי 778' });
    assert.equal(c.status, 'OK', c.text); assert.equal(c.result.dup, false);
    const x = await get(PFX() + 'pcred/' + f.id + '_0');
    assert.deepEqual([x.st, x.note, x.cBy, x.cName], ['done', 'זיכוי 778', CR, 'זיכויים']);
    assert.equal((await call('piCredClose', MGR, { id: f.id + '_0' })).result.dup, true);
    const r = await call('piCredList', MGR, {});
    assert.equal(r.result.open.length, 0); assert.equal(r.result.done.length, 1);
    // שדות השורה החדשים: ערך לא תקין נדחה; מהאפליקציה אין קריאה / כתיבה ישירה לאוספים החדשים
    const id = await mk(MGR, [L0]);
    assert.equal((await call('piClaim', MGR, { id })).result.sav, 1, 'הסימן לאפליקציה שהשרת מכיר dn / up');
    assert.equal((await call('piDraft', MGR, { id, lines: [Object.assign({}, L0, { up: 'yes' })] })).reason, 'bad-field');
    assert.equal((await call('piDraft', MGR, { id, lines: [Object.assign({}, L0, { dn: 'a b' })] })).reason, 'bad-emp');
    assert.equal((await call('piDraft', MGR, { id, lines: [Object.assign({}, L0, { dn: 'e_a', dnN: 'אבי', up: 'cr' })] })).status, 'OK');
    const dl = (await get(PFX() + 'pinv/' + id)).lines[0];
    assert.deepEqual([dl.dn, dl.dnN, dl.up], ['e_a', 'אבי', 'cr'], 'הטיוטה שומרת את הבחירות');
    for (const p of ['psav/pA', 'psavl/x', 'pcred/' + f.id + '_0']) {
      await assertFails(db(MGR).doc(PFX() + p).get());
      await assertFails(db(MGR).doc(PFX() + p).set({ a: 1 }));
    }
  });

  it('חיבור חשבונית זיכוי מההוצאות (piCredLink): סכום זהה – נסגרת; סכום של כמה שורות – כולן נסגרות; חלקי – נשארת פתוחה; אותה הוצאה פעמיים – בלי ספירה כפולה', async () => {
    await fin({ qty: 10, cost: 2.5 });
    const a = await fin({ qty: 10, cost: 3, up: 'cr' }); // 0.5 × 10 = 5 → 5.9 כולל מע"מ
    const b = await fin({ qty: 10, cost: 3.5, up: 'cr' }); // 1 × 10 (עלות במלאי נשארה 2.5) = 10 → 11.8
    const c = await fin({ qty: 4, cost: 3.5, up: 'cr' }); // 1 × 4 = 4 → 4.72
    const A0 = a.id + '_0', B0 = b.id + '_0', C0 = c.id + '_0';
    await prep((d) => Promise.all([A0, B0, C0].map((x) => d.doc(PFX() + 'pcred/' + x).update({ supId: 's_1' }))));
    const L = (x) => call('piCredLink', MGR, Object.assign({ supId: 's_1', inv: 'ז-1', date: '2026-11-20' }, x));
    assert.equal((await call('piCredLink', NOP, { ids: [A0], txId: 't1', supId: 's_1', amt: 5.9 })).reason, 'no-perm');
    assert.equal((await L({ ids: [A0], txId: 't1', supId: 's_9', amt: 5.9 })).reason, 'bad-sup');
    // סכום זהה (בטווח של שקל) – נסגרת
    let r = await L({ ids: [A0], txId: 't1', amt: 6.4 });
    assert.equal(r.status, 'OK', r.text); assert.deepEqual([r.result.closed, r.result.part], [1, 0]);
    let x = await get(PFX() + 'pcred/' + A0);
    assert.equal(x.st, 'done'); assert.equal(x.lnk, 6.4); assert.deepEqual([x.links[0].tx, x.links[0].inv, x.links[0].date, x.note], ['t1', 'ז-1', '2026-11-20', 'ז-1']);
    assert.equal((await L({ ids: [A0], txId: 't1', amt: 6.4 })).result.dup, true, 'אותה הוצאה שוב – dup');
    // חלקי: 5 מתוך 11.8 – פתוחה; אותה הוצאה שוב – לא נספרת פעמיים; הוצאה נוספת משלימה
    r = await L({ ids: [B0], txId: 't2', amt: 5 });
    assert.deepEqual([r.result.closed, r.result.part], [0, 1]);
    assert.equal((await L({ ids: [B0], txId: 't2', amt: 5 })).result.dup, true);
    x = await get(PFX() + 'pcred/' + B0); assert.equal(x.st, 'open'); assert.equal(x.lnk, 5); assert.equal(x.links.length, 1);
    // סכום של כמה שורות: היתרה של B (6.8) + C (4.72) = 11.52
    r = await L({ ids: [B0, C0], txId: 't3', amt: 11.52 });
    assert.deepEqual([r.result.closed, r.result.part], [2, 0]);
    x = await get(PFX() + 'pcred/' + B0); assert.equal(x.st, 'done'); assert.equal(x.lnk, 11.8);
    x = await get(PFX() + 'pcred/' + C0); assert.equal(x.st, 'done'); assert.equal(x.lnk, 4.72);
    const lst = await call('piCredList', MGR, {});
    assert.equal(lst.result.open.length, 0); assert.equal(lst.result.done.length, 3); assert.ok(lst.result.done.every((y) => Array.isArray(y.links)));
  });

  it('טיפול מול הספק (piCredUpd, 22.12.2026): סטטוס, סיבת דחייה, שרשור, עריכה, הסרה, ניסיון חוזר והרשאות', async () => {
    await fin({ qty: 10, cost: 2.5 });
    const a = await fin({ qty: 10, cost: 3, up: 'cr' }), b = await fin({ qty: 10, cost: 3.5, up: 'cr' });
    const A0 = a.id + '_0', B0 = b.id + '_0', U = (u, d) => call('piCredUpd', u, Object.assign({ rq: rid() }, d));
    for (const u of [NOP, OLD, P1]) assert.equal((await U(u, { op: 'st', ids: [A0], to: 'sent' })).reason, 'no-perm', u);
    let r = await U(CR, { op: 'st', ids: [A0, B0], to: 'sent' });
    assert.equal(r.status, 'OK', r.text); assert.deepEqual(r.result.rows.map((x) => x.wst), ['sent', 'sent']);
    assert.equal((await U(CR, { op: 'st', ids: [A0], to: 'rej' })).reason, 'no-text');
    r = await U(CR, { op: 'st', ids: [A0], to: 'rej', note: 'המחיר סוכם' });
    assert.equal(r.result.rows[0].why, 'המחיר סוכם');
    const q = { rq: 'rq_same_1', op: 'msg', id: A0, who: 'sup', txt: 'נבדוק' };
    assert.equal((await call('piCredUpd', CR, q)).status, 'OK'); assert.equal((await call('piCredUpd', CR, q)).result.dup, true);
    assert.equal((await U(MGR, { op: 'msg', id: A0, who: 'us', txt: 'שלחנו הזמנה' })).status, 'OK');
    let x = await get(PFX() + 'pcred/' + A0);
    assert.deepEqual(x.th.map((t) => t.k), ['sent', 'rej', 'sup', 'us']); assert.equal(x.th[2].name, 'זיכויים'); assert.equal(x.st, 'open');
    assert.equal((await U(CR, { op: 'edit', id: A0, pn: 'במבה', oldEx: 3, newEx: 3, qty: 5, inv: '5001' })).reason, 'no-diff');
    r = await U(CR, { op: 'edit', id: A0, pn: 'במבה גדולה', oldEx: 2.5, newEx: 3.5, qty: 4, inv: '5001' });
    assert.equal(r.status, 'OK', r.text); x = await get(PFX() + 'pcred/' + A0);
    assert.deepEqual([x.pn, x.diffEx, x.diffInc, x.or.pn, x.or.diffInc, x.wst], ['במבה גדולה', 4, 4.72, 'במבה', 5.9, 'rej']);
    assert.equal(await cost(), 2.95, 'עריכת הזיכוי לא נוגעת בעלות במלאי');
    assert.equal((await U(CR, { op: 'rm', id: B0, note: 'כפול' })).reason, 'manager-only');
    assert.equal((await U(MGR, { op: 'rm', id: B0, note: 'כפול' })).status, 'OK');
    const l = await call('piCredList', CR, {}); assert.equal(l.result.v, 4); assert.equal(l.result.vat, 18); assert.deepEqual(l.result.open.map((c) => c.id), [A0]); assert.equal(l.result.done.length, 0);
    assert.equal((await call('piCredClose', CR, { id: A0 })).status, 'OK');
    assert.equal((await U(CR, { op: 'st', ids: [A0], to: 'sent' })).reason, 'closed');
  });

  it('זיכוי ידני (23.12.2026): הוספה עם קישור לחשבונית, ניסיון חוזר, עריכה, קלט לא תקין, הרשאות וחיבור לחשבונית זיכוי', async () => {
    const U = (u, d) => call('piCredUpd', u, Object.assign({ rq: rid() }, d));
    const G = { op: 'add', supId: 's_1', sup: 'אסם', pn: '2 קרטונים פגומים', rs: 'dmg', amt: 118, inv: '123456789', date: '2026-12-01', txId: 'tx_9' };
    for (const u of [NOP, OLD, P1]) assert.equal((await U(u, G)).reason, 'no-perm', u);
    for (const [k, v, why] of [['supId', '', 'bad-id'], ['sup', '', 'bad-sup'], ['pn', ' ', 'no-text'], ['pn', '4580123412341234', 'card-like'], ['rs', 'x', 'bad-rs'], ['amt', 0, 'bad-amt'], ['amt', -5, 'bad-amt'], ['amt', '5', 'bad-amt'], ['date', '1.12', 'bad-date'], ['inv', 7, 'bad-text']]) {
      const r = await U(MGR, Object.assign({}, G, { [k]: v })); assert.notEqual(r.status, 'OK', k); if (why !== 'bad-id') assert.equal(r.reason, why, k + ' ' + r.text);
    }
    assert.equal((await coll(PFX() + 'pcred')).length, 0);
    const q = Object.assign({ rq: 'rq_add_1' }, G);
    let r = await call('piCredUpd', CR, q); assert.equal(r.status, 'OK', r.text); assert.equal(r.result.dup, false);
    const id = r.result.rows[0].id;
    assert.equal((await call('piCredUpd', CR, q)).result.dup, true); assert.equal((await coll(PFX() + 'pcred')).length, 1, 'ניסיון חוזר לא מכפיל');
    let x = await get(PFX() + 'pcred/' + id);
    assert.deepEqual([x.st, x.man, x.rs, x.diffInc, x.diffEx, x.inv, x.date, x.txi, x.supId, x.byName], ['open', true, 'dmg', 118, 100, '123456789', '2026-12-01', 'tx_9', 's_1', 'זיכויים']);
    r = await call('piCredList', MGR, {}); assert.deepEqual([r.result.open[0].man, r.result.open[0].txi], [true, 'tx_9']);
    r = await U(CR, { op: 'edm', id, pn: 'קרטון פגום', rs: 'ret', amt: 59 }); assert.equal(r.status, 'OK', r.text);
    x = await get(PFX() + 'pcred/' + id);
    assert.deepEqual([x.pn, x.rs, x.diffInc, x.diffEx, x.inv, x.txi, x.or.diffInc, x.th[0].k, x.sup], ['קרטון פגום', 'ret', 59, 50, '', '', 118, 'edit', 'אסם']);
    assert.equal((await U(CR, { op: 'st', ids: [id], to: 'sent' })).status, 'OK');
    assert.equal((await call('piCredLink', MGR, { ids: [id], txId: 'c1', supId: 's_1', amt: 20 })).result.part, 1);
    assert.equal((await U(MGR, { op: 'edm', id, pn: 'קרטון', rs: 'ret', amt: 15 })).reason, 'linked');
    assert.equal((await call('piCredLink', MGR, { ids: [id], txId: 'c2', supId: 's_1', amt: 39 })).result.closed, 1);
    assert.equal((await U(MGR, { op: 'edm', id, pn: 'קרטון', rs: 'ret', amt: 70 })).reason, 'closed');
    // מספר ארוך: בלי קישור – הודעה ברורה; עם קישור – נשמר בלי המספר. עריכה רגילה (גרסה ישנה) על שורה ידנית – נדחית ולא משנה
    assert.equal((await U(MGR, Object.assign({}, G, { inv: '2026-0001-1234567', txId: '' }))).reason, 'bad-inv');
    r = await U(MGR, Object.assign({}, G, { inv: '2026-0001-1234567' })); assert.deepEqual([r.result.rows[0].inv, r.result.rows[0].txi], ['', 'tx_9']);
    assert.equal((await U(MGR, { op: 'edit', id: r.result.rows[0].id, pn: 'ב', oldEx: 0, newEx: 100, qty: 1, inv: '1' })).reason, 'man-row');
    assert.equal((await get(PFX() + 'pcred/' + r.result.rows[0].id)).diffInc, 118);
    // שורה מתמחור חשבונית – לא נערכת בעריכה הידנית
    await fin({ qty: 10, cost: 2.5 }); const f = await fin({ qty: 10, cost: 3, up: 'cr' });
    assert.equal((await U(MGR, { op: 'edm', id: f.id + '_0', pn: 'א', rs: 'ret', amt: 5 })).reason, 'not-man');
  });

  it('זיכוי לפי שורות בחשבונית (23.12.2026): כל השורה, חלק מהכמות, הפרש מחיר, סכום לפני מע"מ; ניסיון חוזר, עריכה וקלט לא תקין', async () => {
    const U = (u, d) => call('piCredUpd', u, Object.assign({ rq: rid() }, d)), HD = { op: 'add', supId: 's_1', sup: 'אסם', inv: '5001', date: '2026-12-01', txId: 'tx_9' };
    const L = [
      { pn: 'תותים', rs: 'miss', m: 'all', un: 'u', q: 24, px: 4.17, ln: { i: 0, q: 24, c: 4.17, ct: 12 } },
      { pn: 'תפוחים', rs: 'miss', m: 'qty', un: 'ct', q: 1, px: 100, ln: { i: 1, q: 36, c: 8.33, ct: 12 } },
      { pn: 'אגסים', rs: 'price', m: 'price', un: 'u', q: 10, px: 7.5, ok: 6.2, ln: { i: 2, q: 10, c: 7.5 } },
      { pn: 'ענבים', rs: 'other', m: 'amt', amtEx: 100, ln: { i: 3, q: 1 } }];
    for (const [i, o, why] of [[0, { px: 0 }, 'bad-num'], [0, { q: 0 }, 'bad-num'], [0, { un: 'kg' }, 'bad-field'], [2, { ok: 7.5 }, 'no-diff'], [2, { ok: 9 }, 'no-diff'], [2, { ok: undefined }, 'bad-num'], [3, { amt: 5 }, 'bad-amt'], [3, { amtEx: undefined }, 'bad-amt'], [0, { m: 'zz' }, 'bad-field'], [0, { ln: { i: -1 } }, 'bad-field'], [0, { x: 1 }, 'bad-field']]) {
      const r = await U(MGR, Object.assign({}, HD, { L: L.map((x, k) => (k === i ? Object.assign({}, x, o) : x)) })); assert.notEqual(r.status, 'OK', JSON.stringify(o)); if (o.x !== 1) assert.equal(r.reason, why, JSON.stringify(o) + r.text);
    }
    assert.equal((await U(MGR, Object.assign({ L: [] }, HD))).reason, 'bad-lines'); assert.equal((await U(MGR, Object.assign({ L, amt: 5 }, HD))).reason, 'bad-field');
    assert.equal((await U(NOP, Object.assign({ L }, HD))).reason, 'no-perm'); assert.equal((await coll(PFX() + 'pcred')).length, 0, 'שורה אחת לא תקינה – שום שורה לא נשמרת');
    const q = Object.assign({ rq: 'rq_ln_1', L }, HD); let r = await call('piCredUpd', CR, q); assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.rows.map((x) => [x.diffEx, x.diffInc]), [[100.08, 118.09], [100, 118], [13, 15.34], [100, 118]]);
    assert.deepEqual([r.result.rows[1].un, r.result.rows[1].qty, r.result.rows[1].ln.i, r.result.rows[1].txi, r.result.rows[2].oldEx, r.result.rows[2].newEx], ['ct', 1, 1, 'tx_9', 6.2, 7.5]);
    r = await call('piCredUpd', CR, q); assert.equal(r.result.dup, true); assert.equal(r.result.rows.length, 4); assert.equal((await coll(PFX() + 'pcred')).length, 4);
    const id = r.result.rows[1].id;
    r = await U(CR, Object.assign({ op: 'edm', id, inv: '5001', date: '2026-12-01', txId: 'tx_9' }, L[1], { q: 2 })); assert.equal(r.status, 'OK', r.text);
    assert.deepEqual([r.result.rows[0].diffEx, r.result.rows[0].diffInc, r.result.rows[0].qty], [200, 236, 2]);
    // מחיר ליחידה מעוגל: הסכום המדויק נשמר (tot), אבל רק כתיקון עיגול
    const T5 = { pn: 'תפוחים', rs: 'miss', m: 'qty', un: 'u', q: 5, px: 8.33, tot: 41.67, ln: { i: 1, q: 24, c: 8.33, ct: 12, un: 'ct', e: 100, t: 200 } };
    r = await U(CR, Object.assign({ op: 'edm', id }, T5)); assert.equal(r.status, 'OK', r.text); assert.equal(r.result.rows[0].diffEx, 41.67); assert.equal(r.result.rows[0].ln.e, 100);
    assert.equal((await U(CR, Object.assign({ op: 'edm', id }, T5, { tot: 60 }))).reason, 'bad-amt');
    assert.equal((await U(CR, Object.assign({ op: 'edm', id }, T5, { m: 'all', un: 'ct', q: 2, px: 100, tot: 2000 }))).reason, 'bad-amt');
    // אפליקציה מהגרסה הקודמת עורכת בסכום בלבד – השורה הופכת לסכום ידני, בלי שאריות
    r = await U(CR, { op: 'edm', id, pn: 'תפוחים', rs: 'miss', amt: 59, inv: '5001', date: '', txId: 'tx_9' }); const x = r.result.rows[0];
    assert.deepEqual([x.m, x.un, x.ln, x.qty, x.oldEx, x.diffEx, x.diffInc], ['amt', '', null, 1, 0, 50, 59]);
  });

  it('סגירה חלקית (הבהרת בעל העסק): רק מנהל, רק על שורה שהתקבל בה חלק; נשמר מה שהתקבל וההפרש; עובד עם crd – רק "התקבל זיכוי" הרגיל', async () => {
    await fin({ qty: 10, cost: 2.5 });
    const a = await fin({ qty: 10, cost: 3.5, up: 'cr' }); // 11.8
    const b = await fin({ qty: 1, cost: 3.5, up: 'cr' }); // 1.18
    const A0 = a.id + '_0', B0 = b.id + '_0';
    await prep((d) => Promise.all([A0, B0].map((x) => d.doc(PFX() + 'pcred/' + x).update({ supId: 's_1' }))));
    assert.equal((await call('piCredClose', MGR, { id: A0, part: true })).reason, 'not-partial', 'עוד לא התקבל כלום');
    assert.equal((await call('piCredLink', MGR, { ids: [A0], txId: 'tp', supId: 's_1', amt: 4 })).result.part, 1);
    assert.equal((await call('piCredClose', CR, { id: A0, part: true })).reason, 'manager-only');
    assert.equal((await call('piCredClose', CR, { id: A0 })).reason, 'manager-only', 'סבב 1: עובד לא סוגר זיכוי שהתקבל חלקית גם ב"התקבל זיכוי"');
    assert.equal((await get(PFX() + 'pcred/' + A0)).st, 'open');
    assert.equal((await call('piCredClose', MGR, { id: A0, part: 'כן' })).reason, 'bad-field');
    const r = await call('piCredClose', MGR, { id: A0, part: true, note: 'ז-9' });
    assert.equal(r.status, 'OK', r.text);
    const x = await get(PFX() + 'pcred/' + A0);
    assert.deepEqual([x.st, x.pc, x.got, x.rest, x.note], ['done', true, 4, 7.8, 'ז-9']);
    // עובד עם crd – "התקבל זיכוי" רגיל
    assert.equal((await call('piCredClose', CR, { id: B0 })).status, 'OK');
    assert.equal((await get(PFX() + 'pcred/' + B0)).pc, undefined);
  });
});


// 15.12.2026 (מבצעים בקנייה, משימה 2026-12-15_מבצעים-בחשבונית): עלות רגילה במלאי, מאגר יחידות המבצע (p/deal), הזמנה שלוקחת ממנו, עריכה, ביטול ודוח
describe('תמחור חשבונית – מבצעים בקנייה', () => {
  beforeEach(() => seed());
  const dOf = (k) => new Date(Date.now() + k * 864e5).toISOString().slice(0, 10);
  const RNG = () => ({ from: dOf(-2), to: dOf(2) }); // דוח – טווח של עד שנה
  const fin = async (id, lines) => {
    const c = await call('piClaim', MGR, { id });
    assert.equal(c.status, 'OK', c.text); assert.equal(c.result.dl, 1, 'השרת מסמן שהוא מכיר מבצעים');
    const r = await call('piFinish', MGR, { id, reqId: rid(), br: 'br1', lines });
    assert.equal(r.status, 'OK', r.text);
    return r.result;
  };
  it('אותו מוצר בשני מחירים + שורה בחינם: במלאי העלות הרגילה, 2 יחידות במאגר; הזמנה לוקחת, עריכה מחזירה, ביטול מחזיר; דוח רווחיות', async () => {
    const id = await mk(MGR, [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 5 }, { n: 'במבה מתנה', bc: '729001', qty: 2, unit: 'u', cost: 0 }]);
    await fin(id, [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 5, pid: 'pA' }, { n: 'במבה מתנה', bc: '729001', qty: 2, unit: 'u', cost: 0, pid: 'pA' }]);
    assert.equal((await get(PFX() + 'prod/pA/p/cost')).cost, 5.9, 'העלות הרגילה (5 לפני מע"מ) – לא 0 של השורה בחינם');
    assert.equal((await get(PFX() + 'prod/pA')).q.br1, 16);
    const dl = await get(PFX() + 'prod/pA/p/deal');
    assert.equal(dl.q, 2); assert.equal(dl.u, 5.9, 'רווח מבצע ליחידה כולל מע"מ');
    const cust = { name: 'דנה', phone: '050-1234567' };
    const o = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pA', qty: 3, price: 10 }] });
    assert.equal(o.status, 'OK', o.text);
    let it = (await get(PFX() + 'ord/' + o.result.id)).items[0];
    assert.equal(it.c, 5.9); assert.equal(it.dq, 2); assert.equal(it.du, 5.9);
    assert.equal((await get(PFX() + 'prod/pA/p/deal')).q, 0);
    const u = await call('updateOrder', MGR, { id: o.result.id, items: [{ pid: 'pA', qty: 1, price: 10 }] });
    assert.equal(u.status, 'OK', u.text);
    it = (await get(PFX() + 'ord/' + o.result.id)).items[0];
    assert.equal(it.dq, 1); assert.equal((await get(PFX() + 'prod/pA/p/deal')).q, 1, 'הקטנה מחזירה יחידה למאגר');
    const rep = await call('repRun', MGR, Object.assign({ r: 'oprof' }, RNG()));
    assert.equal(rep.status, 'OK', rep.text);
    assert.equal(rep.result.rows[0].deal, 5.9); assert.ok(rep.result.cols.some((c) => c.k === 'deal'));
    const pp = await call('repRun', MGR, Object.assign({ r: 'pprof' }, RNG()));
    assert.equal(pp.status, 'OK', pp.text); assert.equal(pp.result.rows[0].deal, 5.9);
    const cu = await call('repRun', MGR, Object.assign({ r: 'cust' }, RNG()));
    assert.equal(cu.status, 'OK', cu.text); assert.equal(cu.result.rows[0].deal, 5.9);
    // עריכה בלי שינוי כמות – המאגר לא זז (סבב 1, ליקוי 1)
    assert.equal((await call('updateOrder', MGR, { id: o.result.id, items: [{ pid: 'pA', qty: 1, price: 10 }], note: 'x' })).status, 'OK');
    assert.equal((await get(PFX() + 'prod/pA/p/deal')).q, 1);
    assert.equal((await call('cancelOrder', MGR, { id: o.result.id, reason: 'בדיקה' })).status, 'OK');
    assert.equal((await get(PFX() + 'prod/pA/p/deal')).q, 2, 'ביטול מחזיר למאגר');
    const o2 = await call('createOrder', MGR, { reqId: rid(), br: 'br1', cust, items: [{ pid: 'pN', qty: 1, price: 10 }] });
    assert.equal(o2.status, 'OK', o2.text);
    assert.equal((await get(PFX() + 'ord/' + o2.result.id)).items[0].dq, undefined, 'מוצר בלי מבצע – בלי dq');
  });
  it('הנחת ספק באחוזים, "הנחה קבועה" ובונוס שנפרס על כל הקבוצה; שדה לא תקין נדחה', async () => {
    const id = await mk(MGR, [{ n: 'a', bc: '729001', qty: 10, unit: 'u', cost: 9 }, { n: 'b', bc: '729002', qty: 10, unit: 'u', cost: 2 }, { n: 'c', bc: '729099', qty: 10, unit: 'u', cost: 1 }]);
    const c = await call('piClaim', MGR, { id });
    assert.equal(c.status, 'OK', c.text);
    assert.equal((await call('piFinish', MGR, { id, reqId: rid(), br: 'br1', lines: [{ n: 'a', qty: 1, cost: 1, rc: 2, dk: 'xx' }] })).reason, 'bad-field');
    assert.equal((await call('piFinish', MGR, { id, reqId: rid(), br: 'br1', lines: [{ n: 'a', qty: 1, cost: 1, bg: 12 }] })).reason, 'bad-field');
    await fin(id, [
      { n: 'a', bc: '729001', qty: 10, unit: 'u', cost: 9, rc: 10, dk: 'fix', pid: 'pA' },
      { n: 'b', bc: '729002', qty: 10, unit: 'u', cost: 2, bg: 1, pid: 'pN' },
      { n: 'c', bc: '729099', qty: 10, unit: 'u', cost: 1, rc: 5, dk: 'bon', bg: 1, dt: 'בזכות ביסלי', price: 8 },
    ]);
    assert.equal((await get(PFX() + 'prod/pA/p/cost')).cost, 10.62, 'הנחה קבועה – העלות אחרי ההנחה (9)');
    assert.equal(await get(PFX() + 'prod/pA/p/deal'), null);
    const dN = await get(PFX() + 'prod/pN/p/deal');
    assert.equal(dN.q, 10); assert.ok(dN.u > 0, 'הבונוס נפרס גם על המוצר שבזכותו קיבלנו');
    const nw = (await get(PFX() + 'pinv/' + id)).lines[2];
    assert.equal(nw.dt, 'בזכות ביסלי'); assert.equal(nw.dk, 'bon');
    assert.equal((await get(`${PFX()}prod/${nw.pid}/p/cost`)).cost, 5.9, 'מוצר חדש – העלות הרגילה');
    const dC = await get(`${PFX()}prod/${nw.pid}/p/deal`);
    // סה"כ חיסכון 40 לפני מע"מ, נפרס לפי 20:50 → ב 11.43, ג 28.57
    assert.equal(Math.round((dN.u + dC.u) * 10 / 1.18), 40);
  });
  it('מיקום השורה בצילום (bx, 15.12.2026): נשמר ב-piCreate; לא תקין – לא נשמר מהזיהוי ונדחה מהמסך', async () => {
    const id = await mk(MGR, [{ n: 'a', qty: 1, cost: 1, bx: [0, 100, 200] }, { n: 'b', qty: 1, cost: 1, bx: [0, 300, 200] }]);
    const L = (await get(PFX() + 'pinv/' + id)).lines;
    assert.deepEqual(L[0].bx, [0, 100, 200]); assert.equal(L[1].bx, undefined);
    assert.equal((await call('piClaim', MGR, { id })).status, 'OK');
    assert.equal((await call('piDraft', MGR, { id, lines: [{ n: 'a', qty: 1, cost: 1, bx: [0, 1.5, 2] }] })).reason, 'bad-field');
    assert.equal((await call('piDraft', MGR, { id, lines: [{ n: 'a', qty: 1, cost: 1, bx: [2, 10, 20] }] })).status, 'OK');
  });
});
