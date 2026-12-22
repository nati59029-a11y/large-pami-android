'use strict';
// לקוחות (fb/ord-cust): functions/customers.js + חוקי cust/custcfg. רץ מול האמולטור, חלק מ-test:multibiz.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fsm = require('node:fs');
const path = require('node:path');
const { assertSucceeds, assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-o';
const B2 = 'biz-p';
const ALL = { scan: true, shelf: true, feedback: true, tasks: true, suppliers: true, requests: true, cashClose: true, yemot: true, orders: true };
const MGR = 'r_mgr', E1 = 'r_e1', E2 = 'r_e2', NOORD = 'r_no', SUPER = 'r_super';
const FN_EMU = JSON.parse(fsm.readFileSync(path.join(H.ROOT, 'firebase.json'), 'utf8')).emulators.functions;
const fnUrl = (n) => `http://${process.env.FUNCTIONS_EMULATOR_HOST || `${FN_EMU.host}:${FN_EMU.port}`}/${H.PROJECT_ID}/us-central1/${n}`;
async function call(name, uid, data) {
  const headers = { 'Content-Type': 'application/json' };
  if (uid) headers.Authorization = 'Bearer ' + H.mockToken(uid);
  const r = await fetch(fnUrl(name), { method: 'POST', headers, body: JSON.stringify({ data: data || {} }) });
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch (e) { /* */ }
  return { status: j && j.error ? j.error.status : (r.ok ? 'OK' : 'HTTP_' + r.status), reason: j && j.error && j.error.details && j.error.details.reason, result: j && j.result, text };
}
let env, n = 0;
const rid = () => 'req' + Date.now().toString(36) + (n++) + 'xx';
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const db = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function coll(p) { let v = []; await prep(async (d) => { v = (await d.collection(p).get()).docs.map((x) => Object.assign({ id: x.id }, x.data())); }); return v; }
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false };
async function seed(features) {
  await env.clearFirestore();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    b.set(d.doc('b/' + A), { name: 'א', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: features || ALL,
      org: { v: 1, branches: [{ id: 'br1', name: 'נחל לכיש', on: true, sig: [] }, { id: 'br2', name: 'יהודה הנשיא', on: true, sig: [] }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid' });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: MGR, role: 'manager', active: true });
    b.set(d.doc(`b/${A}/staff/${E1}`), { name: E1, role: 'employee', active: true, br: ['br1'] });
    b.set(d.doc(`b/${A}/staff/${E2}`), { name: E2, role: 'employee', active: true, br: ['br2'] });
    b.set(d.doc(`b/${A}/staff/${NOORD}`), { name: NOORD, role: 'employee', active: true, perms: NONE });
    for (const [u, role] of [[MGR, 'admin'], [E1, 'worker'], [E2, 'worker'], [NOORD, 'worker']]) b.set(d.doc('users/' + u), { bizId: A, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/prod/pA`), { name: 'עוגה', price: 10, barcode: '', on: true, q: { br1: 3, br2: 0 } });
    b.set(d.doc(`b/${A}/prod/pA/p/cost`), { cost: 4 });
    b.set(d.doc(`b/${A}/prod/pB`), { name: 'לחם', price: 7.5, barcode: '729', on: true, q: { br1: 0, br2: 10 } });
    b.set(d.doc('b/' + B2), { name: 'ב', status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: features || ALL });
    b.set(d.doc(`b/${B2}/admins/m2`), { email: 'm2@x.invalid' });
    b.set(d.doc('users/m2'), { bizId: B2, role: 'admin', active: true, bizStatus: 'active', email: 'm2@x.invalid', createdAt: 1 });
    b.set(d.doc(`b/${A}/custcfg/main`), { xKeys: [{ k: 'xcity', label: 'עיר' }] });
    await b.commit();
  });
}

const TZ = '123456782', TZ2 = '000000018';
const c1 = { name: 'דנה', phone: '050-1234567', tz: TZ };
const BZF = { bn: 'עסק', vat: '515555555', ct: 'קשר', st: 'רחוב 1', city: 'עיר', pay: 'cash' };
before(async () => { env = await H.getEnv(); require('../functions/index.js'); });
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(() => seed());

describe('לקוחות – saveCust', () => {
  it('לקוח חדש לפי ת"ז → cust/t{tz}, רגיל (בלי wholesale), src manual', async () => {
    const r = await call('saveCust', E1, { cust: Object.assign({ mail: 'D@x.co', addr: 'הרצל 1', x: { xcity: 'אשדוד' } }, c1) });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.id, 't' + TZ); assert.ok(r.result.created);
    const d = await get(`b/${A}/cust/t${TZ}`);
    assert.equal(d.phone, '0501234567'); assert.equal(d.mail, 'd@x.co'); assert.equal(d.x.xcity, 'אשדוד'); assert.equal(d.wholesale, undefined); assert.equal(d.src, 'manual');
  });
  it('fill:true לא דורס, רק ממלא ריקים; בלי fill – דורס', async () => {
    await call('saveCust', E1, { cust: c1 });
    await call('saveCust', E1, { fill: true, cust: { tz: TZ, name: 'אחר', addr: 'בן גוריון 2' } });
    let d = await get(`b/${A}/cust/t${TZ}`); assert.equal(d.name, 'דנה'); assert.equal(d.addr, 'בן גוריון 2');
    await call('saveCust', E1, { cust: { tz: TZ, name: 'דנה לוי' } });
    d = await get(`b/${A}/cust/t${TZ}`); assert.equal(d.name, 'דנה לוי');
  });
  it('בלי ת"ז → p{phone}; כשנוספת ת"ז – מועבר ל-t{tz}, הישן מסומן mv ולא נמחק', async () => {
    const r = await call('saveCust', E1, { cust: { name: 'יוסי', phone: '0521112222' } });
    assert.equal(r.result.id, 'p0521112222');
    const r2 = await call('saveCust', E1, { fill: true, cust: { phone: '0521112222', tz: TZ2 } });
    assert.equal(r2.status, 'OK', r2.text); assert.equal(r2.result.id, 't' + TZ2);
    assert.equal((await get(`b/${A}/cust/t${TZ2}`)).name, 'יוסי');
    assert.equal((await get(`b/${A}/cust/p0521112222`)).mv, 't' + TZ2);
  });
  it('ולידציה: ת"ז שגויה, last4 של 5 ספרות, שדה חופשי עם 8 ספרות, שדה חופשי לא מוגדר, שדה זר (card)', async () => {
    const bad = async (cust, reason) => { const r = await call('saveCust', E1, { cust }); assert.equal(r.status, 'INVALID_ARGUMENT', r.text); assert.equal(r.reason, reason); };
    await bad(Object.assign({}, c1, { tz: '123456789' }), 'bad-tz');
    await bad(Object.assign({}, c1, { last4: '12345' }), 'bad-last4');
    await bad(Object.assign({}, c1, { x: { xcity: '45801234' } }), 'card-like');
    await bad(Object.assign({}, c1, { x: { xzzz: 'a' } }), 'bad-x');
    await bad(Object.assign({}, c1, { card: '4580123456789012' }), 'bad-field');
  });
  it('מספר כרטיס עם נקודות / לוכסנים / קו תחתון בשם, בכתובת ובשדה חופשי – נדחה; ב-last4 – נחתך', async () => {
    for (const v of ['4580.1234.1234.1234', '4580/1234/1234/1234', '4580_1234_1234_1234', '4580 . 1234 . 1234 . 1234']) {
      for (const f of [{ name: 'x ' + v }, { addr: 'רחוב ' + v }, { x: { xcity: v } }]) {
        const r = await call('saveCust', E1, { cust: Object.assign({}, c1, f) });
        assert.equal(r.reason, 'card-like', v + ' ' + JSON.stringify(f) + ' ' + r.text);
      }
      const r = await call('saveCust', E1, { cust: Object.assign({}, c1, { last4: v }) });
      assert.equal(r.status, 'OK', r.text); assert.equal((await get(`b/${A}/cust/t${TZ}`)).last4, '1234');
    }
    const r = await call('importCusts', MGR, { reqId: rid(), rows: [{ name: 'א', phone: '0501111111', x: { xcity: '5326.1000.2000.3456' } }, { name: 'ב', phone: '0502222222', addr: 'הרצל 4580/1234/5678/9012' }] });
    assert.equal(r.status, 'OK', r.text);
    assert.equal((await get(`b/${A}/cust/p0501111111`)).last4, '3456');
    assert.deepEqual(r.result.bad.map((x) => [x.i, x.reason]), [[1, 'card-like']]);
    assert.ok(!r.text.includes('5326') && !r.text.includes('4580'));
  });
  it('מספר כרטיס עם כל מפריד שאינו אות/ספרה (– — ־ = ! U+200F U+200B NBSP @ ×) בשם, בכתובת, במייל ובשדה חופשי – נדחה; ב-last4 – נחתך', async () => {
    for (const sep of ['\u2013', '\u2014', '\u05BE', '=', '!', '\u200F', '\u200B', '\u00A0', '\u2060', '×', '(', '%']) {
      const v = ['4580', '1234', '5678', '9012'].join(sep);
      for (const f of [{ name: 'x ' + v }, { addr: 'רחוב ' + v }, { x: { xcity: v } }].concat(/\s/.test(sep) ? [] : [{ mail: v + '@x.com' }])) { // רווח במייל נדחה כבר כ-bad-email
        const r = await call('saveCust', E1, { cust: Object.assign({}, c1, f) });
        assert.equal(r.reason, 'card-like', JSON.stringify(sep) + ' ' + JSON.stringify(f) + ' ' + r.text);
      }
      const r = await call('saveCust', E1, { cust: Object.assign({}, c1, { last4: v }) });
      assert.equal(r.status, 'OK', r.text); assert.equal((await get(`b/${A}/cust/t${TZ}`)).last4, '9012');
    }
    const ok = await call('saveCust', E1, { cust: Object.assign({}, c1, { addr: 'רחוב 12 דירה 3456 כניסה 5678' }) }); // אות מפרידה בין רצפים
    assert.equal(ok.status, 'OK', ok.text);
  });
  it('last4 עם מספר כרטיס מלא → נחתך ל-4 ספרות; המספר המלא לא נשמר בשום מקום', async () => {
    const r = await call('saveCust', E1, { cust: Object.assign({}, c1, { last4: '4580-1234-5678-9012' }) });
    assert.equal(r.status, 'OK', r.text);
    const d = await get(`b/${A}/cust/t${TZ}`); assert.equal(d.last4, '9012');
    assert.ok(!JSON.stringify(d).includes('45801234')); assert.ok(!r.text.includes('45801234'));
  });
  it('סיטונאי: עובד לא מסמן לקוח קיים ולא מבטל (גם false); מנהל מסמן ומבטל', async () => {
    let r = await call('saveCust', E1, { cust: c1, wholesale: false }); assert.equal(r.reason, 'manager-only');
    assert.equal((await call('saveCust', E1, { cust: c1 })).status, 'OK'); // לקוח רגיל קיים
    r = await call('saveCust', E1, { cust: c1, wholesale: true }); assert.equal(r.reason, 'manager-only');
    assert.equal((await get(`b/${A}/cust/t${TZ}`)).wholesale, undefined);
    r = await call('saveCust', MGR, { cust: c1, wholesale: true }); assert.equal(r.reason, 'bad-bn'); // סבב 1: סימון כעסקי דורש את כל שדות העסק
    r = await call('saveCust', MGR, { cust: Object.assign({}, c1, BZF), wholesale: true }); assert.equal(r.status, 'OK', r.text);
    assert.equal((await get(`b/${A}/cust/t${TZ}`)).wholesale, true);
    await call('saveCust', E1, { cust: { tz: TZ, addr: 'x 1' } }); // עדכון של עובד לא מוריד סיטונאי
    assert.equal((await get(`b/${A}/cust/t${TZ}`)).wholesale, true);
    r = await call('saveCust', MGR, { cust: { tz: TZ }, wholesale: false });
    assert.equal((await get(`b/${A}/cust/t${TZ}`)).wholesale, false);
  });
  it('לקוח עסקי: עובד פעיל פותח חדש (שם עסק, ע.מ, איש קשר, תנאי תשלום); בלי שם עסק / ע.מ שגוי / "אחר" בלי פירוט – נדחה; עובד לא פעיל – נחסם', async () => {
    const bz = { bn: 'מאפיית הדר', vat: '515-555-555', ct: 'יוסי', phone: '0541234567', st: 'הרצל 3', city: 'אשדוד', pay: 'n30' };
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, bz, { bn: '' }), wholesale: true })).reason, 'bad-bn');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, bz, { vat: '12345' }), wholesale: true })).reason, 'bad-vat');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, bz, { pay: 'other' }), wholesale: true })).reason, 'bad-pay');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, bz, { pay: 'bitcoin' }), wholesale: true })).reason, 'bad-pay');
    // סבב 1: כל השדות חובה בפתיחת לקוח עסקי
    for (const [k, why] of [['vat', 'bad-vat'], ['ct', 'bad-ct'], ['st', 'bad-addr'], ['city', 'bad-city'], ['pay', 'bad-pay']]) {
      const c = Object.assign({}, bz); delete c[k];
      assert.equal((await call('saveCust', E1, { cust: c, wholesale: true })).reason, why, k);
      assert.equal((await call('saveCust', MGR, { asNew: true, cust: c, wholesale: true })).reason, why, 'asNew ' + k);
    }
    { const c = Object.assign({}, bz); delete c.phone; assert.notEqual((await call('saveCust', E1, { cust: c, wholesale: true })).status, 'OK'); }
    assert.equal(await get(`b/${A}/cust/p0541234567`), null);
    const r = await call('saveCust', E1, { cust: bz, wholesale: true }); assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.id, 'p0541234567');
    const d = await get(`b/${A}/cust/p0541234567`);
    assert.equal(d.wholesale, true); assert.equal(d.bn, 'מאפיית הדר'); assert.equal(d.vat, '515555555'); assert.equal(d.ct, 'יוסי'); assert.equal(d.pay, 'n30'); assert.equal(d.name, 'מאפיית הדר'); assert.equal(d.city, 'אשדוד');
    // "אחר" עם פירוט
    const r2 = await call('saveCust', E1, { cust: Object.assign({}, bz, { phone: '0541234568', pay: 'other', payTxt: 'צ\'ק דחוי' }), wholesale: true });
    assert.equal(r2.status, 'OK', r2.text); assert.equal((await get(`b/${A}/cust/p0541234568`)).payTxt, 'צ\'ק דחוי');
    // עובד לא פעיל – נחסם בשרת
    await prep((x) => x.doc(`b/${A}/staff/${E2}`).update({ active: false }));
    assert.notEqual((await call('saveCust', E2, { cust: Object.assign({}, bz, { phone: '0541234569' }), wholesale: true })).status, 'OK');
    assert.equal(await get(`b/${A}/cust/p0541234569`), null);
  });
  it('לפי טלפון: לקוח נוסף עם אותו טלפון (asNew) → c{20}; עדכון לפי id; לקוח ישן לפי ת"ז לא משתנה; t/p לא מחליפים טלפון/ת"ז', async () => {
    await prep((x) => x.doc(`b/${A}/cust/t${TZ}`).set({ name: 'ישן', phone: '0501234567', tz: TZ, at: 1, upd: 1, x: {} }));
    const before = await get(`b/${A}/cust/t${TZ}`);
    const r = await call('saveCust', E1, { asNew: true, cust: { fn: 'בן', ln: 'כהן', phone: '0501234567' } });
    assert.equal(r.status, 'OK', r.text); assert.match(r.result.id, /^c[A-Za-z0-9]{20}$/);
    const n = await get(`b/${A}/cust/${r.result.id}`); assert.equal(n.name, 'בן כהן'); assert.equal(n.phone, '0501234567'); assert.equal(n.tz, undefined);
    assert.deepEqual(await get(`b/${A}/cust/t${TZ}`), before); // הרשומה הישנה לא נגעה
    // עדכון לפי id (צירוף פרטים מהזמנה – fill): כתובת נוספת, שם לא נדרס
    let u = await call('saveCust', E1, { id: r.result.id, fill: true, cust: { fn: 'אחר', phone: '0501234567', st: 'הגפן 2', city: 'אשקלון' } });
    assert.equal(u.status, 'OK', u.text); const n2 = await get(`b/${A}/cust/${r.result.id}`); assert.equal(n2.name, 'בן כהן'); assert.equal(n2.city, 'אשקלון');
    // c: ת"ז של לקוח אחר – נדחה; t: שינוי ת"ז – נדחה; p: שינוי טלפון – נדחה; id לא קיים – not-found; id לא תקין
    assert.equal((await call('saveCust', E1, { id: r.result.id, cust: { tz: TZ } })).reason, 'tz-taken');
    assert.equal((await call('saveCust', E1, { id: 't' + TZ, cust: { tz: TZ2 } })).reason, 'tz-fixed');
    await call('saveCust', E1, { cust: { name: 'פ', phone: '0529990000' } });
    assert.equal((await call('saveCust', E1, { id: 'p0529990000', cust: { phone: '0529990001' } })).reason, 'phone-fixed');
    assert.equal((await call('saveCust', E1, { id: 'c' + 'a'.repeat(20), cust: { name: 'x' } })).reason, 'no-cust');
    assert.equal((await call('saveCust', E1, { id: '../x', cust: { name: 'x' } })).reason, 'bad-id');
    // עובד לא הופך לקוח קיים (גם c) לעסקי דרך id; מנהל כן
    assert.equal((await call('saveCust', E1, { id: r.result.id, cust: {}, wholesale: true })).reason, 'manager-only');
    assert.equal((await call('saveCust', MGR, { id: r.result.id, cust: {}, wholesale: true })).reason, 'bad-bn'); // סבב 1: חסרים שדות עסק
    assert.equal((await call('saveCust', MGR, { id: r.result.id, cust: BZF, wholesale: true })).status, 'OK');
    assert.equal((await get(`b/${A}/cust/${r.result.id}`)).wholesale, true);
    // p עם ת"ז חדשה – המעבר הקיים (הישן mv, לא נמחק)
    assert.equal((await call('saveCust', E1, { id: 'p0529990000', cust: { tz: TZ2 } })).result.id, 't' + TZ2);
    assert.equal((await get(`b/${A}/cust/p0529990000`)).mv, 't' + TZ2);
  });
  it('סבב 1: לקוח סיטונאי ישן בלי שדות עסק – שמירות רגילות (עריכה, fill מהזמנה, id) לא נחסמות', async () => {
    await prep((x) => x.doc(`b/${A}/cust/p0531112222`).set({ name: 'סיטונאי ישן', phone: '0531112222', wholesale: true, at: 1, upd: 1, x: {} }));
    assert.equal((await call('saveCust', E1, { cust: { phone: '0531112222', name: 'סיטונאי ישן', mail: 'a@b.co' } })).status, 'OK');
    assert.equal((await call('saveCust', E1, { fill: true, cust: { phone: '0531112222', fn: 'א', ln: 'ב', city: 'אשדוד' } })).status, 'OK');
    assert.equal((await call('saveCust', E1, { id: 'p0531112222', cust: { st: 'הרצל 1' } })).status, 'OK');
    assert.equal((await call('saveCust', MGR, { id: 'p0531112222', cust: {}, wholesale: true })).status, 'OK'); // כבר סיטונאי – לא סימון חדש
    const d = await get(`b/${A}/cust/p0531112222`); assert.equal(d.wholesale, true); assert.equal(d.mail, 'a@b.co'); assert.equal(d.name, 'סיטונאי ישן');
  });
  it('עובד בלי ord / תוספת כבויה – נחסם', async () => {
    assert.equal((await call('saveCust', NOORD, { cust: c1 })).reason, 'no-perm');
    await seed(Object.assign({}, ALL, { orders: false }));
    assert.equal((await call('saveCust', MGR, { cust: c1 })).status, 'FAILED_PRECONDITION');
  });
});

describe('לקוחות – importCusts', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => ({ name: 'לקוח ' + i, phone: '05' + String(20000000 + i).padStart(8, '0') }));
  it('500 לקוחות ב-3 מנות; ייבוא חוזר – אין כפולים, לא דורס', async () => {
    const all = rows(500);
    for (let i = 0; i < 500; i += 200) { const r = await call('importCusts', MGR, { reqId: rid(), rows: all.slice(i, i + 200) }); assert.equal(r.status, 'OK', r.text.slice(0, 300)); assert.equal(r.result.bad.length, 0); }
    assert.equal((await coll(`b/${A}/cust`)).length, 500);
    const again = all.slice(0, 200).map((x) => Object.assign({}, x, { name: 'שונה' }));
    const r = await call('importCusts', MGR, { reqId: rid(), rows: again });
    assert.equal(r.result.created, 0);
    assert.equal((await coll(`b/${A}/cust`)).length, 500);
    assert.equal((await get(`b/${A}/cust/p0520000000`)).name, 'לקוח 0');
  });
  it('עמודת כרטיס מלא (ב-last4 או בשדה חופשי) → נשמרות 4 אחרונות בלבד; last4 של 5 ספרות → שורה שגויה; ws מתעלמים (wholesale:true כן מסמן – שלב 6, תשובה 114, ar-import.test.js)', async () => {
    const r = await call('importCusts', MGR, { reqId: rid(), rows: [
      { name: 'א', phone: '0501111111', last4: '4580123456789012', ws: true },
      { name: 'ב', phone: '0502222222', x: { xcity: '5326 1000 2000 3456' } },
      { name: 'ג', phone: '0503333333', last4: '12345' },
      { name: 'ד', phone: 'abc' }] });
    assert.equal(r.status, 'OK', r.text);
    assert.equal(r.result.created, 2); assert.deepEqual(r.result.bad.map((x) => [x.i, x.reason]), [[2, 'bad-last4'], [3, 'bad-phone']]);
    const a = await get(`b/${A}/cust/p0501111111`), b = await get(`b/${A}/cust/p0502222222`);
    assert.equal(a.last4, '9012'); assert.equal(a.wholesale, undefined); assert.equal(b.last4, '3456'); assert.deepEqual(b.x, {});
    assert.ok(!r.text.includes('4580123456789012') && !JSON.stringify(a).includes('45801234') && !JSON.stringify(b).includes('53261000'));
  });
  it('אותו reqId = מנה אחת; עובד לא מייבא', async () => {
    const q = rid();
    await call('importCusts', MGR, { reqId: q, rows: rows(3) });
    assert.ok((await call('importCusts', MGR, { reqId: q, rows: rows(5) })).result.dup);
    assert.equal((await coll(`b/${A}/cust`)).length, 3);
    assert.equal((await call('importCusts', E1, { reqId: rid(), rows: rows(1) })).reason, 'manager-only');
  });
});

describe('מחיקת כל הלקוחות ושחזור (11.11.2026)', () => {
  it('עובד נחסם; מנהל מוחק לקוחות + כרטיסים מוצפנים עם גיבוי; הזמנות ו-custcfg נשארות; שחזור מחזיר הכול והכרטיס נפתח שוב', async () => {
    const CARD = { num: '4580 1234 5678 9012', exp: '07/28', name: 'Dana Levi', cvv: '123' };
    await call('saveCust', MGR, { cust: c1 });
    assert.equal((await call('setCard', MGR, { custId: 't' + TZ, card: CARD })).status, 'OK');
    await call('setCustCfg', MGR, { xKeys: [{ k: 'xcity', label: 'עיר' }] });
    await prep((d) => d.doc(`b/${A}/ord/o9`).set({ no: 9, br: 'br1', status: 'new', custId: 't' + TZ, total: 1, items: [], cust: { name: 'x' }, at: 1 }));
    assert.equal((await call('wipeCusts', E1, { reqId: rid(), confirm: 'מחק' })).reason, 'manager-only');
    assert.equal((await call('wipeCusts', MGR, { reqId: rid() })).reason, 'bad-confirm');
    const r = await call('wipeCusts', MGR, { reqId: rid(), confirm: 'מחק' });
    assert.equal(r.status, 'OK', r.text); assert.ok(r.result.n >= 1);
    assert.equal((await coll(`b/${A}/cust`)).length, 0); assert.equal(await get(`b/${A}/cust/t${TZ}/p/card`), null);
    assert.ok(await get(`b/${A}/ord/o9`)); assert.ok(await get(`b/${A}/custcfg/main`));
    const bk = await coll(`b/${A}/custBak`); assert.equal(bk.length, 1); assert.equal(bk[0].st, 'wiped');
    await assertFails(db(MGR).doc(`b/${A}/custBak/${bk[0].id}`).get());
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'wipe'));
    const rs = await call('restoreCusts', MGR, { reqId: rid() });
    assert.equal(rs.status, 'OK', rs.text); assert.equal(rs.result.n, r.result.n);
    assert.equal((await get(`b/${A}/cust/t${TZ}`)).last4, '9012');
    const v = await call('getCard', MGR, { custId: 't' + TZ, act: 'view' });
    assert.equal(v.status, 'OK', v.text); assert.equal(v.result.card.num, '4580123456789012');
    assert.equal((await call('restoreCusts', MGR, { reqId: rid() })).reason, 'bak-used');
  });
});

describe('לקוחות – setCustCfg וחוקים', () => {
  it('setCustCfg: מנהל בלבד, יוצר מזהה, דוחה 21 שדות', async () => {
    assert.equal((await call('setCustCfg', E1, { xKeys: [{ label: 'א' }] })).reason, 'manager-only');
    const r = await call('setCustCfg', MGR, { xKeys: [{ k: 'xcity', label: 'עיר' }, { label: 'תאריך ניוד' }] });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.xKeys.length, 2); assert.match(r.result.xKeys[1].k, /^x[0-9a-z]+$/);
    assert.equal((await call('setCustCfg', MGR, { xKeys: Array.from({ length: 21 }, (_, i) => ({ label: 'ש' + i })) })).reason, 'bad-x');
  });
  it('חוקים: עובד עם ord ומנהל קוראים; בלי ord – לא; אף אחד לא כותב (גם wholesale); עסק אחר – לא', async () => {
    await call('saveCust', E1, { cust: c1 });
    const p = `b/${A}/cust/t${TZ}`;
    await assertSucceeds(db(E1).doc(p).get());
    await assertSucceeds(db(MGR).doc(p).get());
    await assertSucceeds(db(E1).doc(`b/${A}/custcfg/main`).get());
    await assertFails(db(NOORD).doc(p).get());
    await assertFails(db('m2').doc(p).get());
    await assertFails(db(MGR).doc(p).update({ wholesale: true }));
    await assertFails(db(E1).doc(p).update({ wholesale: true }));
    await assertFails(db(MGR).doc(`b/${A}/cust/tnew`).set({ name: 'x' }));
    await assertFails(db(MGR).doc(`b/${A}/custcfg/main`).set({ xKeys: [] }));
  });
  it('ת"ז של לקוח בעסק אחר – לא נגיש מהעסק השני (cust בתוך b/{bizId})', async () => {
    await call('saveCust', MGR, { cust: c1 });
    const r = await call('saveCust', 'm2', { cust: { tz: TZ } }); // אין לקוח בעסק ב → חובה שם וטלפון
    assert.equal(r.reason, 'bad-name');
    assert.equal(await get(`b/${B2}/cust/t${TZ}`), null);
  });
});

// 00:19 / 00:21 / 00:24 (fb/ord-custfields): שדות שם/כתובת נפרדים, ניודים קודמים (ports), מתג cellular
describe('לקוחות – שדות נפרדים וניודים', () => {
  it('שם פרטי/משפחה ורחוב/עיר/קומה/דירה נשמרים, name/addr מחוברים; לקוח ישן לא משתנה בלי שמירה', async () => {
    await prep((d) => d.doc(`b/${A}/cust/p0507777777`).set({ name: 'ישן מאוד', phone: '0507777777', addr: 'הרצל 9 ת"א', at: 1, upd: 1, x: {} }));
    const r = await call('saveCust', E1, { cust: { fn: 'דנה', ln: 'כהן', st: 'הרצל 5', city: 'אשדוד', fl: '2', apt: '7', phone: '0501234567', tz: TZ } });
    assert.equal(r.status, 'OK', r.text);
    const d = await get(`b/${A}/cust/t${TZ}`);
    assert.equal(d.name, 'דנה כהן'); assert.equal(d.addr, 'הרצל 5, אשדוד, קומה 2, דירה 7'); assert.equal(d.fn, 'דנה'); assert.equal(d.apt, '7');
    const old = await get(`b/${A}/cust/p0507777777`); assert.equal(old.name, 'ישן מאוד'); assert.equal(old.fn, undefined);
    assert.equal((await call('saveCust', E1, { cust: { fn: 'x 4580 1234 5678 9012', phone: '0501234567' } })).reason, 'card-like');
    assert.equal((await call('saveCust', E1, { cust: { apt: '45801234', phone: '0501234567' } })).reason, 'card-like');
    const o = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { fn: 'רות', ln: 'לוי', city: 'חולון', phone: '0529998888' }, items: [{ pid: 'pA', qty: 1, price: 10 }] });
    assert.equal(o.status, 'OK', o.text);
    const od = (await coll(`b/${A}/ord`))[0]; assert.equal(od.cust.name, 'רות לוי'); assert.equal(od.cust.addr, 'חולון'); assert.equal(od.cust.city, 'חולון');
  });
  it('לקוח ישן עם שם 45 וכתובת 120 תווים – נשמר (שדה מלא) גם בעריכה וגם בהזמנה', async () => {
    const n = 'א'.repeat(45), ad = 'ב'.repeat(120);
    await prep((d) => d.doc(`b/${A}/cust/t${TZ}`).set({ name: n, phone: '0501234567', tz: TZ, addr: ad, at: 1, upd: 1, x: {} }));
    assert.equal((await call('saveCust', E1, { cust: { tz: TZ, name: n, addr: ad, phone: '0501234567', mail: 'a@b.co' } })).status, 'OK');
    const d = await get(`b/${A}/cust/t${TZ}`); assert.equal(d.name, n); assert.equal(d.addr, ad); assert.equal(d.mail, 'a@b.co');
    const o = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { name: n, addr: ad, phone: '0501234567', tz: TZ }, items: [{ pid: 'pA', qty: 1, price: 10 }] });
    assert.equal(o.status, 'OK', o.text);
  });
  it('סבב 3: רשור שם/כתובת לא עובר 60/150; עריכה עם addr:"" מוחקת כתובת (גם חלקים), fill מתעלם', async () => {
    const r = await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { fn: 'א'.repeat(30), ln: 'ב'.repeat(30), st: 'ג'.repeat(80), city: 'ד'.repeat(40), fl: 'ה'.repeat(10), apt: 'ו'.repeat(10), phone: '0529998888' }, items: [{ pid: 'pA', qty: 1, price: 10 }] });
    assert.equal(r.status, 'OK', r.text);
    const od = (await coll(`b/${A}/ord`)).pop(); assert.ok(od.cust.name.length <= 60, od.cust.name.length); assert.ok(od.cust.addr.length <= 150, od.cust.addr.length);
    assert.equal((await call('saveCust', E1, { cust: { tz: TZ, fn: 'א'.repeat(30), ln: 'ב'.repeat(30), st: 'ג'.repeat(80), city: 'ד'.repeat(40), apt: '5', phone: '0501234567' } })).status, 'OK');
    let d = await get(`b/${A}/cust/t${TZ}`); assert.ok(d.name.length <= 60 && d.addr.length <= 150);
    assert.equal((await call('saveCust', E1, { cust: { tz: TZ, addr: '' }, fill: true })).status, 'OK');
    d = await get(`b/${A}/cust/t${TZ}`); assert.ok(d.addr.length > 0);
    assert.equal((await call('saveCust', E1, { cust: { tz: TZ, addr: '' } })).status, 'OK');
    d = await get(`b/${A}/cust/t${TZ}`); assert.equal(d.addr, ''); assert.equal(d.st, ''); assert.equal(d.city, ''); assert.equal(d.apt, ''); assert.equal(d.fn, 'א'.repeat(30));
  });
  it('ports: כבוי (ברירת מחדל) – נדחה; פעיל – נשמר, ייבוא חוזר לא מכפיל, port ישן נשמר', async () => {
    assert.equal((await call('saveCust', E1, { cust: Object.assign({ ports: [{ d: '2025-01-02' }] }, c1) })).reason, 'feature-off');
    await seed(Object.assign({}, ALL, { cellular: true }));
    await prep((d) => d.doc(`b/${A}/cust/t${TZ}`).set({ name: 'דנה', phone: '0501234567', tz: TZ, port: '2024-05-05', at: 1, upd: 1, x: {} }));
    const row = { tz: TZ, ports: [{ d: '2025-01-02', phone: '0521234567', tz: TZ2 }] };
    for (let i = 0; i < 2; i++) assert.equal((await call('importCusts', MGR, { reqId: rid(), rows: [row] })).status, 'OK');
    let d = await get(`b/${A}/cust/t${TZ}`);
    assert.equal(d.port, '2024-05-05'); assert.deepEqual(d.ports, [{ d: '2024-05-05' }, { d: '2025-01-02', phone: '0521234567', tz: TZ2 }]);
    assert.equal((await call('saveCust', E1, { cust: { tz: TZ, ports: [{ phone: '4580123456789012' }] } })).reason, 'bad-phone');
    assert.equal((await call('saveCust', E1, { cust: { tz: TZ, ports: [{ d: '2025-01-02' }] } })).status, 'OK'); // עריכה: הרשימה מחליפה
    d = await get(`b/${A}/cust/t${TZ}`); assert.deepEqual(d.ports, [{ d: '2025-01-02' }]); assert.equal(d.port, '2024-05-05');
  });
});

// ---------- fb/ord-card: כרטיס מלא מוצפן ----------
describe('כרטיס אשראי מוצפן – setCard/getCard/delCard, ייבוא, חוקים', () => {
  const CARD = { num: '4580 1234 5678 9012', exp: '07/28', name: 'Dana Levi', cvv: '123' };
  const leak = (s) => /4580123456789012|4580 1234 5678 9012|"123"|Dana Levi/.test(s);
  async function mkOrd(id, status, br, custId) { await prep((d) => d.doc(`b/${A}/ord/${id}`).set({ no: 1, br, status, custId, total: 1, items: [], cust: { name: 'x', phone: '0501234567' }, at: 1 })); }
  it('מנהל שומר; ב-Firestore רק מוצפן + 4 ספרות; צפייה מחזירה הכול ונרשמת ביומן; מחיקה', async () => {
    await call('saveCust', MGR, { cust: c1 });
    const r = await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.last4, '9012');
    const cu = await get(`b/${A}/cust/t${TZ}`), p = await get(`b/${A}/cust/t${TZ}/p/card`);
    assert.equal(cu.last4, '9012'); assert.equal(cu.card, true); assert.ok(p.box && p.box.ct && p.box.iv && p.box.tag);
    assert.ok(!leak(JSON.stringify(cu) + JSON.stringify(p)));
    const v = await call('getCard', MGR, { custId: 't' + TZ, act: 'view' });
    assert.equal(v.status, 'OK', v.text); assert.deepEqual(v.result.card, { num: '4580123456789012', exp: '07/28', name: 'Dana Levi', cvv: '123' });
    const lg = await coll(`b/${A}/cardLog`);
    assert.deepEqual(lg.map((x) => x.act).sort(), ['set', 'view']); assert.ok(lg.every((x) => x.by === MGR && x.cust === 't' + TZ && typeof x.t === 'number'));
    assert.ok(!leak(JSON.stringify(lg)));
    assert.equal((await call('delCard', MGR, { custId: 't' + TZ })).status, 'OK');
    assert.equal(await get(`b/${A}/cust/t${TZ}/p/card`), null);
    const cu2 = await get(`b/${A}/cust/t${TZ}`); assert.equal(cu2.card, undefined); assert.equal(cu2.last4, undefined);
    assert.equal((await call('getCard', MGR, { custId: 't' + TZ, act: 'view' })).reason, 'no-card');
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'del'));
  });
  it('ולידציה: מספר קצר, תוקף 13, CVV 5 ספרות, שדה זר – נדחים בלי להחזיר את הערך', async () => {
    await call('saveCust', MGR, { cust: c1 });
    for (const [card, reason] of [[{ num: '123456' }, 'bad-card-num'], [{ num: '4580123456789012', exp: '13/28' }, 'bad-card-exp'], [{ num: '4580123456789012', cvv: '12345' }, 'bad-card-cvv'], [{ num: '4580123456789012', pin: '1' }, 'bad-field']]) {
      const r = await call('setCard', MGR, { custId: 't' + TZ, card }); assert.equal(r.reason, reason, r.text); assert.ok(!r.text.includes('4580123456789012'));
    }
  });
  it('עובד: לא רואה (view); מעתיק מספר בלבד רק בהזמנה שלא שולמה, מקושרת, בסניף שלו – ונרשם ביומן', async () => {
    await call('saveCust', MGR, { cust: c1 }); await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    const id = 't' + TZ;
    await mkOrd('oOpen', 'wait_pay', 'br1', id); await mkOrd('oPaid', 'paid', 'br1', id); await mkOrd('oOther', 'new', 'br1', 'p0500000000'); await mkOrd('oBr2', 'new', 'br2', id);
    assert.equal((await call('getCard', E1, { custId: id, act: 'view', ordId: 'oOpen' })).reason, 'manager-only');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy' })).reason, 'need-ord');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oPaid' })).reason, 'ord-paid');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oOther' })).reason, 'not-linked');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oBr2' })).reason, 'foreign-br');
    assert.equal((await call('getCard', NOORD, { custId: id, act: 'copy', ordId: 'oOpen' })).reason, 'no-perm');
    const r = await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oOpen' });
    assert.equal(r.status, 'OK', r.text); assert.deepEqual(r.result.card, { num: '4580123456789012' });
    const lg = (await coll(`b/${A}/cardLog`)).filter((x) => x.act === 'copy');
    assert.equal(lg.length, 1); assert.equal(lg[0].by, E1); assert.equal(lg[0].ord, 'oOpen'); assert.equal(lg[0].f, 'num');
    assert.equal((await call('delCard', E1, { custId: id })).reason, 'manager-only');
    assert.equal((await call('setCard', E1, { custId: id, card: CARD })).reason, 'need-ord');
    assert.equal((await call('setCard', E1, { custId: id, card: CARD, ordId: 'oOpen' })).status, 'OK');
  });
  // 2026-11-12: "העתק פרטי לקוח" בהזמנת ניוד – act:'copyAll' (כרטיס מלא כולל CVV גם לעובד, גם אחרי תשלום)
  it('copyAll: עובד + הזמנת ניוד (גם ששולמה) – כרטיס מלא כולל CVV ונרשם ביומן; בלי ניוד/מבוטלת/סניף זר/לא מקושר – נדחה', async () => {
    await seed(Object.assign({}, ALL, { cellular: true }));
    await call('saveCust', MGR, { cust: c1 }); await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    const id = 't' + TZ, cell = { lines: [{ phone: '0521111111' }] };
    const mk = (oid, status, br, cid, withCell) => prep((d) => d.doc(`b/${A}/ord/${oid}`).set(Object.assign({ no: 1, br, status, custId: cid, total: 1, items: [], cust: { name: 'x', phone: '0501234567' }, at: 1 }, withCell ? { cell } : {})));
    await mk('cPaid', 'paid', 'br1', id, true); await mk('cDone', 'done', 'br1', id, true); await mk('cNew', 'new', 'br1', id, true); await mk('cCancel', 'cancel', 'br1', id, true);
    await mk('nPaid', 'paid', 'br1', id, false); await mk('nNew', 'new', 'br1', id, false); await mk('cBr2', 'paid', 'br2', id, true); await mk('cOther', 'paid', 'br1', 'p0500000000', true);
    const FULL = { num: '4580123456789012', exp: '07/28', name: 'Dana Levi', cvv: '123' };
    const setF = (F) => prep((d) => d.doc(`b/${A}/ordcfg/main`).set({ copyF: F }, { merge: true }));
    // המנהל לא בחר שדות כרטיס (או לא בחר כלום) – עובד נדחה, גם בהזמנת ניוד
    assert.equal((await call('getCard', E1, { custId: id, act: 'copyAll', ordId: 'cPaid' })).reason, 'copy-no-card');
    await setF(['name', 'phone']);
    const nc = await call('getCard', E1, { custId: id, act: 'copyAll', ordId: 'cPaid' });
    assert.equal(nc.reason, 'copy-no-card'); assert.ok(nc.text.includes('המנהל לא בחר פרטי אשראי להעתקה'));
    // רק מספר ותוקף – בלי שם ובלי CVV
    await setF(['name', 'cnum', 'cexp']);
    assert.deepEqual((await call('getCard', E1, { custId: id, act: 'copyAll', ordId: 'cPaid' })).result.card, { num: '4580123456789012', exp: '07/28' });
    await setF(['ccvv', 'cname', 'cexp', 'cnum']);
    for (const o of ['cPaid', 'cDone', 'cNew']) {
      const r = await call('getCard', E1, { custId: id, act: 'copyAll', ordId: o });
      assert.equal(r.status, 'OK', o + ' ' + r.text); assert.deepEqual(r.result.card, FULL);
    }
    for (const [o, why] of [['nPaid', 'ord-not-cell'], ['nNew', 'ord-not-cell'], ['cCancel', 'ord-cancel'], ['cBr2', 'foreign-br'], ['cOther', 'not-linked'], [undefined, 'need-ord']]) {
      const r = await call('getCard', E1, Object.assign({ custId: id, act: 'copyAll' }, o ? { ordId: o } : {}));
      assert.equal(r.reason, why, String(o)); assert.ok(!r.text.includes('4580123456789012') && !r.text.includes('Dana'));
    }
    assert.equal((await call('getCard', NOORD, { custId: id, act: 'copyAll', ordId: 'cPaid' })).reason, 'no-perm');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'cPaid' })).reason, 'ord-paid', 'copy רגיל – בלי שינוי');
    assert.equal((await call('getCard', E1, { custId: id, act: 'view', ordId: 'cPaid' })).reason, 'manager-only');
    const m = await call('getCard', MGR, { custId: id, act: 'copyAll' });
    assert.equal(m.status, 'OK', m.text); assert.deepEqual(m.result.card, FULL);
    const lg = (await coll(`b/${A}/cardLog`)).filter((x) => x.act === 'copyAll');
    assert.equal(lg.length, 5); assert.ok(!leak(JSON.stringify(lg)));
    const e1 = lg.filter((x) => x.by === E1);
    assert.deepEqual(e1.map((x) => x.ord).sort(), ['cDone', 'cNew', 'cPaid', 'cPaid']); assert.ok(e1.every((x) => x.cust === id));
    assert.deepEqual(e1.map((x) => x.f).sort(), ['num,exp', 'num,exp,name,cvv', 'num,exp,name,cvv', 'num,exp,name,cvv']);
    assert.equal(lg.find((x) => x.by === MGR).f, 'all', 'מנהל – כמו היום, בלי תלות ב-copyF');
    // מנהל גם כש-copyF בלי שדות כרטיס
    await setF(['name']);
    assert.deepEqual((await call('getCard', MGR, { custId: id, act: 'copyAll' })).result.card, FULL);
    // מתג cellular כבוי – גם הזמנה עם cell נדחית
    await prep((d) => d.doc('b/' + A).update({ 'features.cellular': false }));
    assert.equal((await call('getCard', E1, { custId: id, act: 'copyAll', ordId: 'cPaid' })).reason, 'ord-not-cell');
  });
  it('הפרדת עסקים: מנהל עסק אחר לא מגיע; מוצפן שהועתק לעסק אחר לא נפתח (מפתח לכל עסק)', async () => {
    await call('saveCust', MGR, { cust: c1 }); await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    assert.equal((await call('getCard', 'm2', { custId: 't' + TZ, act: 'view' })).reason, 'no-card');
    const p = await get(`b/${A}/cust/t${TZ}/p/card`);
    await prep(async (d) => { await d.doc(`b/${B2}/cust/t${TZ}`).set({ name: 'x', phone: '0501234567', tz: TZ, card: true }); await d.doc(`b/${B2}/cust/t${TZ}/p/card`).set(p); });
    const r = await call('getCard', 'm2', { custId: 't' + TZ, act: 'view' });
    assert.equal(r.reason, 'bad-box', r.text); assert.ok(!r.text.includes('4580'));
  });
  it('ייבוא: card מלא + CVV נשמר מוצפן, last4 בלקוח; ייבוא חוזר לא דורס; שגוי → שורה שגויה', async () => {
    const r = await call('importCusts', MGR, { reqId: rid(), rows: [{ name: 'א', phone: '0501111111', card: { num: '5326100020003456', exp: '2029-03', name: 'A B', cvv: '9876' } }, { name: 'ב', phone: '0502222222', card: { num: '12' } }] });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.created, 1); assert.deepEqual(r.result.bad.map((x) => [x.i, x.reason]), [[1, 'bad-card-num']]);
    assert.ok(!r.text.includes('5326100020003456'));
    assert.equal((await get(`b/${A}/cust/p0501111111`)).last4, '3456');
    const v = await call('getCard', MGR, { custId: 'p0501111111', act: 'view' });
    assert.deepEqual(v.result.card, { num: '5326100020003456', exp: '03/29', name: 'A B', cvv: '9876' });
    await call('importCusts', MGR, { reqId: rid(), rows: [{ name: 'א', phone: '0501111111', card: { num: '4111111111111111' } }] });
    assert.equal((await call('getCard', MGR, { custId: 'p0501111111', act: 'view' })).result.card.num, '5326100020003456');
  });
  it('חוקים: המוצפן לא קריא לאף אחד (גם מנהל); cardLog – מנהל קורא, עובד לא; אין כתיבה', async () => {
    await call('saveCust', MGR, { cust: c1 }); await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    const p = `b/${A}/cust/t${TZ}/p/card`;
    await assertFails(db(MGR).doc(p).get()); await assertFails(db(E1).doc(p).get()); await assertFails(db(SUPER).doc(p).get());
    await assertFails(db(MGR).collection(`b/${A}/cust/t${TZ}/p`).get());
    await assertFails(db(MGR).doc(p).set({ box: {} }));
    await assertSucceeds(db(MGR).collection(`b/${A}/cardLog`).get());
    await assertFails(db(E1).collection(`b/${A}/cardLog`).get());
    await assertFails(db('m2').collection(`b/${A}/cardLog`).get());
    await assertFails(db(MGR).collection(`b/${A}/cardLog`).add({ t: 1 }));
    await assertFails(db(MGR).doc(`b/${A}/cardQ/${MGR}`).get()); await assertFails(db(MGR).doc(`b/${A}/cardQ/${MGR}`).set({ mn: 0 }));
  });
  // סבב 2: עד 3 כרטיסים ללקוח
  it('סבב 2: 3 כרטיסים – הוספה למקום, הצגה/העתקה/מחיקה לכל כרטיס, רביעי נדחה; כרטיס ישן (card:true בלי cards) נקרא כמקום 1; עובד לא מקבל תצוגה מלאה', async () => {
    const C2 = { num: '5326100020003456', exp: '03/29', cvv: '987' }, C3 = { num: '4111111111111111' };
    await call('saveCust', MGR, { cust: c1 });
    const id = 't' + TZ;
    assert.equal((await call('setCard', MGR, { custId: id, card: CARD })).status, 'OK'); // בלי slot = מקום 1 (כמו היום)
    assert.equal((await call('setCard', MGR, { custId: id, card: C2, slot: 2 })).status, 'OK');
    assert.equal((await call('setCard', MGR, { custId: id, card: C3, slot: 3 })).status, 'OK');
    assert.equal((await call('setCard', MGR, { custId: id, card: C3, slot: 4 })).reason, 'bad-slot');
    let cu = await get(`b/${A}/cust/${id}`);
    assert.deepEqual(cu.cards, [{ s: 1, last4: '9012' }, { s: 2, last4: '3456' }, { s: 3, last4: '1111' }]); assert.equal(cu.card, true); assert.equal(cu.last4, '9012');
    const p2 = await get(`b/${A}/cust/${id}/p/card2`); assert.ok(p2.box && !JSON.stringify(p2).includes('5326100020003456'));
    const v2 = await call('getCard', MGR, { custId: id, act: 'view', slot: 2 });
    assert.equal(v2.status, 'OK', v2.text); assert.deepEqual(v2.result.card, { num: '5326100020003456', exp: '03/29', cvv: '987' });
    assert.equal((await call('getCard', MGR, { custId: id, act: 'view', slot: 3 })).result.card.num, '4111111111111111');
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'view' && x.s === 2));
    await mkOrd('oOpen', 'new', 'br1', id);
    assert.equal((await call('getCard', E1, { custId: id, act: 'view', slot: 2, ordId: 'oOpen' })).reason, 'manager-only');
    assert.deepEqual((await call('getCard', E1, { custId: id, act: 'copy', slot: 2, ordId: 'oOpen' })).result.card, { num: '5326100020003456' });
    assert.equal((await call('delCard', MGR, { custId: id, slot: 1 })).status, 'OK');
    cu = await get(`b/${A}/cust/${id}`);
    assert.deepEqual(cu.cards, [{ s: 2, last4: '3456' }, { s: 3, last4: '1111' }]); assert.equal(cu.last4, '3456'); assert.equal(cu.card, true);
    assert.equal((await call('getCard', MGR, { custId: id, act: 'view' })).reason, 'no-card');
    await call('delCard', MGR, { custId: id, slot: 2 }); await call('delCard', MGR, { custId: id, slot: 3 });
    cu = await get(`b/${A}/cust/${id}`); assert.equal(cu.cards, undefined); assert.equal(cu.card, undefined); assert.equal(cu.last4, undefined);
    // כרטיס ישן (לפני השינוי): card:true + p/card בלי cards → נקרא כמקום 1, ומקום 2 מתווסף לידו
    await call('setCard', MGR, { custId: id, card: CARD });
    await prep(async (d) => { const r = d.doc(`b/${A}/cust/${id}`); const x = (await r.get()).data(); delete x.cards; await r.set(x); });
    assert.equal((await call('getCard', MGR, { custId: id, act: 'view' })).result.card.num, '4580123456789012');
    await call('setCard', MGR, { custId: id, card: C2, slot: 2 });
    assert.deepEqual((await get(`b/${A}/cust/${id}`)).cards, [{ s: 1, last4: '9012' }, { s: 2, last4: '3456' }]);
  });
  it('תוספת 11:50: כרטיס מטופס ההזמנה – add למקום הפנוי, מלא → cards-full; מתג ordCard כבוי → השרת דוחה כרטיס עם הזמנה', async () => {
    await call('saveCust', MGR, { cust: c1 }); const id = 't' + TZ;
    await mkOrd('oOpen', 'new', 'br1', id);
    for (const num of ['4580123456789012', '5326100020003456', '4111111111111111']) {
      const r = await call('setCard', E1, { custId: id, card: { num }, ordId: 'oOpen', add: true }); assert.equal(r.status, 'OK', r.text);
    }
    assert.deepEqual((await get(`b/${A}/cust/${id}`)).cards.map((x) => x.s), [1, 2, 3]);
    assert.equal((await call('setCard', E1, { custId: id, card: { num: '4000000000000002' }, ordId: 'oOpen', add: true })).reason, 'cards-full');
    assert.equal((await call('setCard', MGR, { custId: id, card: { num: '4000000000000002' }, slot: 2, add: true })).reason, 'bad-field');
    assert.ok((await coll(`b/${A}/cardLog`)).filter((x) => x.act === 'set' && x.ord === 'oOpen').length === 3);
    await prep((d) => d.doc('b/' + A).update({ 'features.ordCard': false }));
    await call('delCard', MGR, { custId: id, slot: 3 });
    assert.equal((await call('setCard', E1, { custId: id, card: { num: '4000000000000002' }, ordId: 'oOpen', add: true })).reason, 'feature-off');
    assert.equal((await call('setCard', MGR, { custId: id, card: { num: '4000000000000002' }, ordId: 'oOpen', add: true })).reason, 'feature-off');
    assert.equal((await call('setCard', MGR, { custId: id, card: { num: '4000000000000002' }, slot: 3 })).status, 'OK'); // מנהל בכרטיס הלקוח – לא מושפע מהמתג
  });
  it('סבב 2: ייבוא cards – עד 3 מוצפנים, ייבוא חוזר לא מכפיל, נכנס למקום פנוי; מעבר טלפון→ת"ז מעביר את כל הכרטיסים', async () => {
    const rows = [{ name: 'א', phone: '0501111111', cards: [{ num: '5326100020003456', cvv: '111' }, { num: '4111111111111111' }] }];
    let r = await call('importCusts', MGR, { reqId: rid(), rows });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.bad.length, 0, JSON.stringify(r.result.bad));
    assert.deepEqual((await get(`b/${A}/cust/p0501111111`)).cards, [{ s: 1, last4: '3456' }, { s: 2, last4: '1111' }]);
    r = await call('importCusts', MGR, { reqId: rid(), rows: rows.concat([]).map((x) => Object.assign({}, x, { cards: x.cards.concat([{ num: '4580123456789012' }]) })) });
    assert.deepEqual((await get(`b/${A}/cust/p0501111111`)).cards.map((x) => x.s), [1, 2, 3]);
    assert.equal((await call('getCard', MGR, { custId: 'p0501111111', act: 'view', slot: 3 })).result.card.num, '4580123456789012');
    assert.equal((await call('importCusts', MGR, { reqId: rid(), rows: [{ name: 'ב', phone: '0502222222', cards: [{ num: '4111111111111111' }, { num: '4111111111111111' }, { num: '4111111111111111' }, { num: '4111111111111111' }] }] })).result.bad[0].reason, 'bad-card-num');
    r = await call('saveCust', E1, { fill: true, cust: { phone: '0501111111', tz: TZ2 } });
    assert.equal(r.status, 'OK', r.text);
    for (const k of ['card', 'card2', 'card3']) assert.equal(await get(`b/${A}/cust/p0501111111/p/${k}`), null);
    assert.deepEqual((await get(`b/${A}/cust/t${TZ2}`)).cards.map((x) => x.s), [1, 2, 3]);
    assert.equal((await call('getCard', MGR, { custId: 't' + TZ2, act: 'view', slot: 2 })).result.card.num, '4111111111111111');
  });
  it('ליקוי 2: מעבר מטלפון לת"ז – המוצפן מוצפן מחדש לנתיב החדש, הישן נמחק, נרשם move; הישן נדחה ב-getCard', async () => {
    await call('saveCust', MGR, { cust: { name: 'יוסי', phone: '0521112222' } });
    assert.equal((await call('setCard', MGR, { custId: 'p0521112222', card: CARD })).status, 'OK');
    const r = await call('saveCust', E1, { fill: true, cust: { phone: '0521112222', tz: TZ2 } });
    assert.equal(r.status, 'OK', r.text); assert.ok(!leak(r.text));
    assert.equal(await get(`b/${A}/cust/p0521112222/p/card`), null);
    const old = await get(`b/${A}/cust/p0521112222`); assert.equal(old.mv, 't' + TZ2); assert.equal(old.card, undefined);
    const nu = await get(`b/${A}/cust/t${TZ2}`); assert.equal(nu.card, true); assert.equal(nu.last4, '9012');
    const v = await call('getCard', MGR, { custId: 't' + TZ2, act: 'view' });
    assert.equal(v.status, 'OK', v.text); assert.equal(v.result.card.num, '4580123456789012'); assert.equal(v.result.card.cvv, '123');
    assert.equal((await call('getCard', MGR, { custId: 'p0521112222', act: 'view' })).reason, 'no-card');
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'move' && x.cust === 't' + TZ2 && x.from === 'p0521112222'));
    // לקוח עם סימון card בלי מוצפן / בלי סימון – getCard מסרב
    await prep((d) => d.doc(`b/${A}/cust/p0533333333`).set({ name: 'z', phone: '0533333333' }));
    assert.equal((await call('getCard', MGR, { custId: 'p0533333333', act: 'view' })).reason, 'no-card');
  });
  it('ליקוי 3: עובד בלי רשימת סניפים = כל הסניפים (כמו orders.js); הזמנה בלי סניף – בלי בדיקת סניף', async () => {
    await call('saveCust', MGR, { cust: c1 }); await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    const id = 't' + TZ;
    await mkOrd('oB2', 'new', 'br2', id); await mkOrd('oNB', 'new', '_', id);
    await prep(async (d) => { await d.doc(`b/${A}/staff/r_all`).set({ name: 'r_all', role: 'employee', active: true }); await d.doc('users/r_all').set({ bizId: A, role: 'worker', active: true, bizStatus: 'active', email: 'r_all@x.invalid', createdAt: 1 }); });
    assert.equal((await call('getCard', 'r_all', { custId: id, act: 'copy', ordId: 'oB2' })).status, 'OK');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oB2' })).reason, 'foreign-br');
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oNB' })).status, 'OK');
  });
  it('ליקוי 4: מכסת פענוח – עובד 20 בדקה, החריגה נדחית בעברית ונרשמת ביומן; מנהל 60 בדקה', async () => {
    await call('saveCust', MGR, { cust: c1 }); await call('setCard', MGR, { custId: 't' + TZ, card: CARD });
    const id = 't' + TZ; await mkOrd('oQ', 'new', 'br1', id);
    // המכסה לדקה נספרת לפי דקה בשעון: אם הדקה עומדת להתחלף, מחכים לחדשה (אחרת המונה מתאפס באמצע והבדיקה נכשלת במקרה)
    const fresh = async () => { const s = Date.now() % 60000; if (s > 54000) await new Promise((ok) => setTimeout(ok, 60200 - s)); };
    await fresh();
    for (let i = 0; i < 20; i++) assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oQ' })).status, 'OK', 'i=' + i);
    const r = await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oQ' });
    assert.equal(r.reason, 'card-quota', r.text); assert.match(r.text, /מכסת/); assert.ok(!leak(r.text));
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'quota' && x.by === E1 && x.f === 'min'));
    // יומי: מונה שכבר ב-150 היום
    const d = new Date().toISOString().slice(0, 10);
    await prep((x) => x.doc(`b/${A}/cardQ/${E1}`).set({ m: 0, mn: 0, d, dn: 150 }));
    assert.equal((await call('getCard', E1, { custId: id, act: 'copy', ordId: 'oQ' })).reason, 'card-quota');
    await fresh();
    await prep((x) => x.doc(`b/${A}/cardQ/${MGR}`).set({ m: Math.floor(Date.now() / 60000), mn: 59, d, dn: 59 }));
    assert.equal((await call('getCard', MGR, { custId: id, act: 'view' })).status, 'OK');
    assert.equal((await call('getCard', MGR, { custId: id, act: 'view' })).reason, 'card-quota');
  });
  it('2026-11-10 סעיף 1: ייבוא – שני כרטיסים שונים עם אותן 4 ספרות נשמרים שניהם; אותו מספר מלא לא מוכפל (גם בייבוא חוזר)', async () => {
    const rows = [{ name: 'א', phone: '0501111111', cards: [{ num: '4580123456789012' }, { num: '4580000000009012' }] }];
    let r = await call('importCusts', MGR, { reqId: rid(), rows });
    assert.equal(r.status, 'OK', r.text); assert.ok(!r.text.includes('4580000000009012'));
    assert.deepEqual((await get(`b/${A}/cust/p0501111111`)).cards, [{ s: 1, last4: '9012' }, { s: 2, last4: '9012' }]);
    r = await call('importCusts', MGR, { reqId: rid(), rows });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.cardSkip, 0);
    assert.equal((await get(`b/${A}/cust/p0501111111`)).cards.length, 2);
    assert.equal((await call('getCard', MGR, { custId: 'p0501111111', act: 'view', slot: 2 })).result.card.num, '4580000000009012');
  });
  it('2026-11-10 טלפון נוסף: phs נשמר (עד 3, בלי הראשי), fill מצרף, עריכה מחליפה; שאילתה array-contains מוצאת; הזמנה שומרת phs וכתובת משלוח', async () => {
    let r = await call('saveCust', E1, { cust: { name: 'רון', phone: '0501111111', phs: ['052-2222222', '0501111111'] } });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual((await get(`b/${A}/cust/p0501111111`)).phs, ['0522222222']);
    r = await call('saveCust', E1, { fill: true, id: 'p0501111111', cust: { phone: '0501111111', phs: ['0533333333', '0522222222'] } });
    assert.equal(r.status, 'OK', r.text);
    assert.deepEqual((await get(`b/${A}/cust/p0501111111`)).phs, ['0522222222', '0533333333']);
    assert.equal((await call('saveCust', E1, { cust: { name: 'x', phone: '0501111111', phs: ['0521', '0522'] } })).reason, 'bad-phone');
    assert.equal((await call('saveCust', E1, { cust: { name: 'x', phone: '0541111111', phs: ['0521111111', '0522222221', '0523333331', '0524444441'] } })).reason, 'bad-phs');
    let q = []; await prep(async (d) => { q = (await d.collection(`b/${A}/cust`).where('phs', 'array-contains', '0533333333').get()).docs.map((x) => x.id); });
    assert.deepEqual(q, ['p0501111111']);
    await assertSucceeds(db(E1).collection(`b/${A}/cust`).where('phs', 'array-contains', '0533333333').get());
    r = await call('saveCust', MGR, { id: 'p0501111111', cust: { phs: [] } });
    assert.equal(r.status, 'OK', r.text); assert.equal((await get(`b/${A}/cust/p0501111111`)).phs, undefined);
    const o = await call('createOrder', E1, { reqId: rid(), br: 'br1', custId: 'p0501111111', cust: { name: 'רון', phone: '0501111111', st: 'הרצל 1', city: 'אשדוד', phs: ['0522222222'], ship: { st: 'הגפן 5', city: 'אשקלון', fl: '2' } }, items: [{ n: 'זר', qty: 1, price: 5 }] });
    assert.equal(o.status, 'OK', o.text);
    const od = await get(`b/${A}/ord/${o.result.id}`);
    assert.deepEqual(od.cust.phs, ['0522222222']); assert.equal(od.cust.addr, 'הרצל 1, אשדוד');
    assert.deepEqual(od.cust.ship, { st: 'הגפן 5', city: 'אשקלון', fl: '2', addr: 'הגפן 5, אשקלון, קומה 2' });
    assert.equal((await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { name: 'x', phone: '0501111111', ship: { city: 'אשקלון' } }, items: [{ n: 'זר', qty: 1, price: 5 }] })).reason, 'bad-ship');
    assert.equal((await call('createOrder', E1, { reqId: rid(), br: 'br1', cust: { name: 'x', phone: '0501111111', ship: { st: 'הגפן 45801234' } }, items: [{ n: 'זר', qty: 1, price: 5 }] })).reason, 'card-like');
    // לקוח ישן בלי phs – לא משתנה מעצם הקריאה
    await prep((d) => d.doc(`b/${A}/cust/p0509999999`).set({ name: 'ישן', phone: '0509999999' }));
    r = await call('saveCust', E1, { fill: true, id: 'p0509999999', cust: { phone: '0509999999' } });
    assert.equal(r.result.same, true);
  });
  it('2026-11-10 שינוי 13:16: mergeCust – מאחד שדות, טלפונים, ניודים, כרטיסים והזמנות; השני מסומן mv; התנגשויות נחסמות', async () => {
    await prep((d) => d.doc('b/' + A).update({ 'features.cellular': true }));
    await call('saveCust', MGR, { cust: { name: 'דנה', phone: '0501111111', tz: TZ, st: 'הרצל 1' } });
    await call('saveCust', MGR, { cust: { name: 'דנה ל', phone: '0522222222', mail: 'd@x.co', phs: ['0533333333'], ports: [{ d: '2026-01-01', phone: '0544444444' }] } });
    await call('setCard', MGR, { custId: 'p0522222222', card: CARD });
    await call('setCard', MGR, { custId: 't' + TZ, card: { num: '5326100020003456' } });
    await mkOrd('oM1', 'new', 'br1', 'p0522222222'); await mkOrd('oM2', 'paid', 'br1', 'p0522222222');
    // עובד עם ord מורשה; keep = הלקוח שנבחר (תיקון 17:23)
    const r = await call('mergeCust', E1, { a: 'p0522222222', b: 't' + TZ, keep: 't' + TZ });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.id, 't' + TZ); assert.ok(!leak(r.text));
    const t = await get(`b/${A}/cust/t${TZ}`);
    assert.equal(t.name, 'דנה'); assert.equal(t.mail, 'd@x.co'); assert.equal(t.st, 'הרצל 1');
    assert.deepEqual(t.phs, ['0522222222', '0533333333']);
    assert.deepEqual(t.ports, [{ d: '2026-01-01', phone: '0544444444' }]);
    assert.deepEqual(t.cards, [{ s: 1, last4: '3456' }, { s: 2, last4: '9012' }]);
    assert.equal((await call('getCard', MGR, { custId: 't' + TZ, act: 'view', slot: 2 })).result.card.num, '4580123456789012');
    const old = await get(`b/${A}/cust/p0522222222`); assert.equal(old.mv, 't' + TZ); assert.equal(old.card, undefined); assert.equal(old.mail, 'd@x.co');
    assert.equal(await get(`b/${A}/cust/p0522222222/p/card`), null);
    assert.equal((await get(`b/${A}/ord/oM1`)).custId, 't' + TZ); assert.equal((await get(`b/${A}/ord/oM2`)).custId, 't' + TZ);
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'merge' && x.cust === 't' + TZ && x.from === 'p0522222222' && x.ords === 2));
    assert.equal((await call('mergeCust', E1, { a: 'p0522222222', b: 't' + TZ, keep: 't' + TZ })).reason, 'no-cust'); // כבר אוחד
    // ת"ז שונות
    await call('saveCust', MGR, { cust: { name: 'ב', phone: '0555555555', tz: TZ2 } });
    assert.equal((await call('mergeCust', E1, { a: 't' + TZ2, b: 't' + TZ, keep: 't' + TZ2 })).reason, 'merge-tz');
    // יותר מ-3 כרטיסים
    await call('saveCust', MGR, { cust: { name: 'ג', phone: '0566666666' } });
    await call('setCard', MGR, { custId: 'p0566666666', card: { num: '4111111111111111' } }); await call('setCard', MGR, { custId: 'p0566666666', card: { num: '4000000000000002' }, slot: 2 });
    const m = await call('mergeCust', E1, { a: 't' + TZ, b: 'p0566666666', keep: 't' + TZ });
    assert.equal(m.reason, 'merge-cards'); assert.match(m.text, /3/);
    assert.equal((await get(`b/${A}/cust/p0566666666`)).mv, undefined);
    // בלי הרשאת הזמנות – נחסם
    assert.equal((await call('mergeCust', NOORD, { a: 't' + TZ, b: 'p0566666666', keep: 't' + TZ })).status, 'PERMISSION_DENIED');
    assert.equal((await call('mergeCust', E1, { a: 't' + TZ, b: 't' + TZ, keep: 't' + TZ })).reason, 'same-cust');
    // תיקון 17:23: keep חובה, ורק אחד משני הלקוחות
    assert.equal((await call('mergeCust', E1, { a: 't' + TZ, b: 'p0566666666' })).reason, 'bad-keep');
    assert.equal((await call('mergeCust', E1, { a: 't' + TZ, b: 'p0566666666', keep: 't' + TZ2 })).reason, 'bad-keep');
    assert.equal((await get(`b/${A}/cust/p0566666666`)).mv, undefined);
  });
  it('2026-11-10 תיקון 17:23: mergeCust – העובד בוחר מי נשאר; נבחר בלי ת"ז והשני עם ת"ז – הפרטים של הנבחר במסמך הת"ז', async () => {
    await prep((d) => d.doc('b/' + A).update({ 'features.cellular': true }));
    await call('saveCust', MGR, { cust: { name: 'יוסי', phone: '0507777777', tz: TZ, st: 'הרצל 1' } });
    await call('saveCust', MGR, { cust: { name: 'יוסי כהן', phone: '0528888888', mail: 'y@x.co' } });
    await call('setCard', MGR, { custId: 'p0528888888', card: CARD });
    await mkOrd('oK1', 'new', 'br1', 'p0528888888'); await mkOrd('oK2', 'new', 'br1', 't' + TZ);
    const r = await call('mergeCust', E1, { a: 't' + TZ, b: 'p0528888888', keep: 'p0528888888' });
    assert.equal(r.status, 'OK', r.text); assert.equal(r.result.id, 't' + TZ); assert.equal(r.result.keep, 'p0528888888');
    const t = await get(`b/${A}/cust/t${TZ}`);
    assert.equal(t.name, 'יוסי כהן'); assert.equal(t.phone, '0528888888'); assert.equal(t.tz, TZ); assert.equal(t.mail, 'y@x.co'); assert.equal(t.st, 'הרצל 1');
    assert.deepEqual(t.phs, ['0507777777']); assert.deepEqual(t.cards, [{ s: 1, last4: '9012' }]); assert.equal(t.mv, undefined);
    assert.equal((await call('getCard', MGR, { custId: 't' + TZ, act: 'view' })).result.card.num, '4580123456789012');
    assert.equal((await get(`b/${A}/cust/p0528888888`)).mv, 't' + TZ);
    assert.equal((await get(`b/${A}/ord/oK1`)).custId, 't' + TZ); assert.equal((await get(`b/${A}/ord/oK2`)).custId, 't' + TZ);
    assert.ok((await coll(`b/${A}/cardLog`)).some((x) => x.act === 'merge' && x.keep === 'p0528888888' && x.from === 'p0528888888'));
  });
});

// 14.11.2026 (משימה 2026-11-14_הזמנות-לקוח-עסקי-וחשבוניות, שלב 1): אנשי קשר, כתובות, תנאי תשלום, חסימה, זיהוי, מחיר קבוע והגדרות מחיר
describe('לקוח עסקי – שלב 1 (14.11.2026)', () => {
  const BZ = { bn: 'מסעדת הים', vat: '514444444', ct: 'רינה', phone: '0541111111', st: 'הנמל 1', city: 'אשדוד',
    cts: [{ n: 'רינה', ph: '0542222222', mail: 'r@x.co' }, { n: 'משה', ph: '052-3333333' }], addrs: [{ nm: 'סניף צפון', st: 'הגפן 2', city: 'חיפה' }, { k: 'b2', st: 'הזית 5' }], terms: { b: 'eom', d: 60 } };
  it('עובד פותח לקוח עסקי עם אנשי קשר, כתובות ותנאי תשלום (בלי pay); phx כולל את כל הטלפונים; findCust לפי טלפון איש קשר, ע.מ ות"ז', async () => {
    const r = await call('saveCust', E1, { cust: BZ, wholesale: true });
    assert.equal(r.status, 'OK', r.text);
    const d = await get(`b/${A}/cust/${r.result.id}`);
    assert.equal(d.cts.length, 2); assert.equal(d.cts[1].ph, '0523333333'); assert.equal(d.addrs.length, 2); assert.match(d.addrs[0].k, /^a[0-9a-z]+$/); assert.equal(d.addrs[1].k, 'b2');
    assert.deepEqual(d.terms, { b: 'eom', d: 60 }); assert.equal(d.pay, undefined);
    assert.deepEqual(d.phx, ['0541111111', '0542222222', '0523333333']);
    for (const q of ['0523333333', '052-3333333', '514444444']) {
      const f = await call('findCust', E1, { q }); assert.equal(f.status, 'OK', f.text);
      assert.deepEqual(f.result.list.map((x) => x.id), [r.result.id], q); assert.equal(f.result.list[0].wholesale, true);
    }
    await call('saveCust', E1, { cust: c1 });
    assert.deepEqual((await call('findCust', E1, { q: TZ })).result.list.map((x) => x.id), ['t' + TZ]);
    assert.equal((await call('findCust', E1, { q: '0' })).reason, 'bad-q');
    assert.equal((await call('findCust', NOORD, { q: '0523333333' })).reason, 'no-perm');
    // ולידציה
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, BZ, { phone: '0541111112', terms: { b: 'imm', d: 5 } }), wholesale: true })).status, 'OK'); // מיידי – d מתאפס
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, BZ, { phone: '0541111113', terms: { b: 'x', d: 5 } }), wholesale: true })).reason, 'bad-terms');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, BZ, { phone: '0541111113', cts: [{ ph: '123' }] }), wholesale: true })).reason, 'bad-phone');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, BZ, { phone: '0541111113', addrs: [{ nm: 'x' }] }), wholesale: true })).reason, 'bad-addrs');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, BZ, { phone: '0541111113', terms: undefined }), wholesale: true })).reason, 'bad-pay'); // בלי terms ובלי pay
  });
  it('אחרי ההקמה: עובד לא משנה תנאי תשלום, לא חוסם ולא קובע מסגרת; אותו ערך עובר; מנהל משנה; [] מוחק אנשי קשר ו-phx מתעדכן', async () => {
    const id = (await call('saveCust', E1, { cust: BZ, wholesale: true })).result.id;
    assert.equal((await call('saveCust', E1, { id, cust: { terms: { b: 'eom', d: 90 } } })).reason, 'manager-only');
    assert.equal((await call('saveCust', E1, { id, cust: { blk: true } })).reason, 'manager-only');
    assert.equal((await call('saveCust', E1, { id, cust: { lim: 5000 } })).reason, 'manager-only');
    assert.equal((await call('saveCust', E1, { cust: Object.assign({}, BZ, { phone: '0541111119', blk: true }), wholesale: true })).reason, 'manager-only'); // גם בהקמה
    assert.equal((await call('saveCust', E1, { id, cust: { terms: { b: 'eom', d: 60 }, ct: 'רינה כהן' } })).status, 'OK');
    let r = await call('saveCust', MGR, { id, cust: { terms: { b: 'inv', d: 45 }, blk: true, lim: 5000 } });
    assert.equal(r.status, 'OK', r.text);
    let d = await get(`b/${A}/cust/${id}`); assert.deepEqual(d.terms, { b: 'inv', d: 45 }); assert.equal(d.blk, true); assert.equal(d.lim, 5000);
    r = await call('saveCust', MGR, { id, cust: { blk: false, lim: null, cts: [] } }); assert.equal(r.status, 'OK', r.text);
    d = await get(`b/${A}/cust/${id}`); assert.equal(d.blk, undefined); assert.equal(d.lim, undefined); assert.equal(d.cts, undefined); assert.deepEqual(d.phx, ['0541111111']);
    // fill מהזמנה לא דורס אנשי קשר קיימים
    await call('saveCust', MGR, { id, cust: { cts: [{ n: 'א', ph: '0544444444' }] } });
    await call('saveCust', E1, { id, fill: true, cust: { cts: [{ n: 'ב', ph: '0545555555' }] } });
    assert.equal((await get(`b/${A}/cust/${id}`)).cts[0].ph, '0544444444');
  });
  it('לקוח ישן (pay בלי terms, בלי phx): נמצא לפי טלפון, pay נשמר; שמירה עם שינוי מוסיפה phx; mergeCust מאחד phx', async () => {
    await prep((x) => x.doc(`b/${A}/cust/p0547777777`).set({ name: 'ישן', phone: '0547777777', phs: ['0547777778'], wholesale: true, bn: 'ישן', vat: '512222222', ct: 'א', pay: 'n30', at: 1, upd: 1, x: {} }));
    assert.deepEqual((await call('findCust', E1, { q: '0547777778' })).result.list.map((x) => x.id), ['p0547777777']);
    await call('saveCust', E1, { id: 'p0547777777', cust: { ct: 'ב' } });
    const d = await get(`b/${A}/cust/p0547777777`); assert.equal(d.pay, 'n30'); assert.deepEqual(d.phx, ['0547777777', '0547777778']);
    await prep((x) => x.doc(`b/${A}/cust/p0546666666`).set({ name: 'שני', phone: '0546666666', at: 1, upd: 1, x: {} }));
    const m = await call('mergeCust', MGR, { a: 'p0547777777', b: 'p0546666666', keep: 'p0547777777' });
    assert.equal(m.status, 'OK', m.text);
    assert.deepEqual((await get(`b/${A}/cust/p0547777777`)).phx, ['0547777777', '0547777778', '0546666666']);
  });
  it('setPriceCfg (מנהל), setCustPrice: עובד בתוך המגבלה ורק מחיר חדש; מנהל משנה; היסטוריה; delCustPrice מנהל – בלי מחיקת המסמך', async () => {
    assert.equal((await call('setPriceCfg', E1, { pct: 15 })).reason, 'manager-only');
    assert.equal((await call('setPriceCfg', MGR, { pct: -1 })).reason, 'bad-pct');
    let r = await call('setPriceCfg', MGR, { pct: 15, pp: 30, disc: 10, cat: { c1: 20 } }); assert.equal(r.status, 'OK', r.text);
    assert.deepEqual(r.result.cfg, { cat: { c1: 20 }, pct: 15, pp: 30, disc: 10 });
    r = await call('setPriceCfg', MGR, { pp: null }); assert.equal(r.result.cfg.pp, undefined); assert.equal(r.result.cfg.pct, 15);
    const id = (await call('saveCust', E1, { cust: BZ, wholesale: true })).result.id;
    // pA: מחיר 10 כולל, עלות 4 כולל → לפני מע"מ 3.39; 15% → מינימום 3.90 (לקוח עסקי, לפני מע"מ)
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 3.89 })).reason, 'price-floor');
    r = await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 3.9 }); assert.equal(r.status, 'OK', r.text); assert.equal(r.result.vm, 'ex');
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 5 })).reason, 'manager-only');
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 3.9 })).result.same, true);
    assert.equal((await call('setCustPrice', MGR, { custId: id, pid: 'pA', p: 2 })).status, 'OK'); // מנהל עוקף
    // pB בלי עלות: עובד לא מוריד מתחת לברירת המחדל (7.5 ÷ 1.18 = 6.36, מעוגל ל-6.5)
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pB', p: 6 })).reason, 'price-floor');
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pB', p: 6.5 })).status, 'OK');
    assert.equal((await call('delCustPrice', E1, { custId: id, pid: 'pA' })).reason, 'manager-only');
    assert.equal((await call('delCustPrice', MGR, { custId: id, pid: 'pA' })).result.dup, false);
    const cp = await get(`b/${A}/cprice/${id}_pA`);
    assert.equal(cp.p, undefined); assert.ok(cp.del); assert.deepEqual(cp.h.map((x) => [x.f, x.t]), [[null, 3.9], [3.9, 2], [2, null]]);
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 4 })).status, 'OK'); // אחרי מחיקה – עובד שוב יכול לקבוע
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'nope', p: 4 })).reason, 'no-prod');
    // off: המגבלה כבויה – עובד חופשי, וההגדרות נשמרות לשחזור
    assert.equal((await call('setPriceCfg', MGR, { off: true })).status, 'OK');
    assert.equal(await get(`b/${A}/ordcfg/price`), null); assert.equal((await get(`b/${A}/ordcfg/price_off`)).pct, 15);
    assert.equal((await call('setCustPrice', MGR, { custId: id, pid: 'pB', p: 1 })).status, 'OK');
  });
  it('מחיר קבוע לפי צורת מכירה (f): קרטון / ללא קרטון נשמרים בנפרד; מחיר כללי ישן נשמר ל"ללא קרטון" כשקובעים מחיר לקרטון; מחיקה של צורה אחת בלבד', async () => {
    const id = (await call('saveCust', E1, { cust: BZ, wholesale: true })).result.id, cp = async (pid) => { const x = await get(`b/${A}/cprice/${id}_${pid}`); return [x.p, x.pf, x.pn]; };
    const set = async (pid, p, f) => { const r = await call('setCustPrice', MGR, { custId: id, pid, p, f }); assert.equal(r.status, 'OK', r.text); };
    await set('pA', 8, 'ct'); assert.deepEqual(await cp('pA'), [8, 'ct', undefined]);
    await set('pA', 9, 'nc'); assert.deepEqual(await cp('pA'), [8, 'ct', 9]);
    await set('pA', 7, 'ct'); assert.deepEqual(await cp('pA'), [7, 'ct', 9]);
    assert.equal((await call('delCustPrice', MGR, { custId: id, pid: 'pA', f: 'ct' })).result.dup, false); assert.deepEqual(await cp('pA'), [undefined, undefined, 9]);
    assert.equal((await call('delCustPrice', MGR, { custId: id, pid: 'pA', f: 'nc' })).result.dup, false); assert.deepEqual(await cp('pA'), [undefined, undefined, undefined]);
    assert.equal((await get(`b/${A}/cprice/${id}_pA`)).h.length, 5);
    await call('setCustPrice', MGR, { custId: id, pid: 'pB', p: 6 }); await set('pB', 5, 'ct'); assert.deepEqual(await cp('pB'), [5, 'ct', 6]);
    assert.equal((await call('setCustPrice', MGR, { custId: id, pid: 'pB', p: 5, f: 'x' })).reason, 'bad-field');
    // בלי f אחרי מחיר לקרטון: מוצר בלי "כמות בקרטון" – לא דורס את מחיר הקרטון; מוצר שנמכר בקרטון (אפליקציה ישנה) – מעדכן אותו
    await call('setCustPrice', MGR, { custId: id, pid: 'pB', p: 6.2 }); assert.deepEqual(await cp('pB'), [5, 'ct', 6.2]);
    await prep((d) => d.doc(`b/${A}/prod/pB`).update({ ct: 6 }));
    await call('setCustPrice', MGR, { custId: id, pid: 'pB', p: 4.5 }); assert.deepEqual(await cp('pB'), [4.5, 'ct', 6.2]);
  });
  it('התראה למנהל: מחיר המוצר השתנה ויש לו מחיר קבוע → aralert; ackPriceAlert מנהל; חוקים: cprice/ordcfg/price לעובד, aralert למנהל, אין כתיבה', async () => {
    const id = (await call('saveCust', E1, { cust: BZ, wholesale: true })).result.id;
    await call('setCustPrice', MGR, { custId: id, pid: 'pA', p: 8 });
    await call('setPriceCfg', MGR, { pct: 10 });
    assert.equal((await call('saveProduct', MGR, { id: 'pB', name: 'לחם', price: 8 })).status, 'OK'); // אין מחיר קבוע ל-pB – אין התראה
    assert.equal((await coll(`b/${A}/aralert`)).length, 0);
    assert.equal((await call('saveProduct', MGR, { id: 'pA', name: 'עוגה', price: 10, wp: 7 })).status, 'OK');
    const L = await coll(`b/${A}/aralert`);
    assert.equal(L.length, 1); assert.equal(L[0].id, 'p_pA'); assert.equal(L[0].cnt, 1); assert.deepEqual(L[0].custs, [id]); assert.equal(L[0].to.wp, 7); assert.equal(L[0].st, 'new');
    assert.equal((await call('ackPriceAlert', E1, { id: 'p_pA' })).reason, 'manager-only');
    assert.equal((await call('ackPriceAlert', MGR, { id: 'p_pA' })).status, 'OK');
    assert.equal((await get(`b/${A}/aralert/p_pA`)).st, 'done');
    await assertSucceeds(db(E1).doc(`b/${A}/cprice/${id}_pA`).get());
    await assertSucceeds(db(E1).collection(`b/${A}/cprice`).where('cust', '==', id).get());
    await assertSucceeds(db(E1).doc(`b/${A}/ordcfg/price`).get());
    await assertFails(db(NOORD).doc(`b/${A}/cprice/${id}_pA`).get());
    await assertFails(db(E1).doc(`b/${A}/aralert/p_pA`).get());
    await assertSucceeds(db(MGR).doc(`b/${A}/aralert/p_pA`).get());
    await assertFails(db(MGR).doc(`b/${A}/cprice/${id}_pA`).set({ p: 1 }));
    await assertFails(db(MGR).doc(`b/${A}/ordcfg/price`).set({ pct: 0 }));
    await assertFails(db(MGR).doc(`b/${A}/aralert/x`).set({ st: 'new' }));
    await assertFails(db('m2').doc(`b/${A}/cprice/${id}_pA`).get());
  });
  it('סבב 2: setCustPrice לעובד – גם בלי ordcfg/price: לא 0, לא מתחת לעלות (גם ללקוח פרטי); מנהל – חופשי', async () => {
    const id = (await call('saveCust', E1, { cust: BZ, wholesale: true })).result.id;
    await call('saveCust', E1, { cust: c1 });
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 0 })).reason, 'bad-price');
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 3.38 })).reason, 'price-floor'); // עסקי: 4 ÷ 1.18
    assert.equal((await call('setCustPrice', E1, { custId: 't' + TZ, pid: 'pA', p: 3.99 })).reason, 'price-floor'); // פרטי: עלות 4
    assert.equal((await call('setCustPrice', E1, { custId: 't' + TZ, pid: 'pA', p: 4 })).status, 'OK');
    assert.equal((await call('setCustPrice', E1, { custId: id, pid: 'pA', p: 3.39 })).status, 'OK');
    assert.equal((await call('setCustPrice', MGR, { custId: id, pid: 'pB', p: 0 })).status, 'OK');
    assert.equal((await get(`b/${A}/cprice/${id}_pA`)).vm, 'ex'); assert.equal((await get(`b/${A}/cprice/t${TZ}_pA`)).vm, 'inc');
  });
});

