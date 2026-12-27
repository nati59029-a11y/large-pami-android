'use strict';
// קופה – קוד שעון אישי לכל כרטיס עובד (15.12.2026): posAuth ecList / ecSet / ecDel (מנהל־על בלבד), posClock op 'code' (שעון בקוד בלבד),
// נעילה מדורגת למכשיר ולעסק, כללי posecode / posecodek / poseclk, ודוח השעון / התאמת כספית (shApi) עם 'c_' + כרטיס. מול האמולטור.
process.env.FUNCTIONS_EMULATOR = 'true';
if (!process.env.CARD_ENC_KEY) process.env.CARD_ENC_KEY = Buffer.from('test-only-card-key-32-bytes-0000').toString('base64'); // מפתח דמה (כמו ensure-emulator-secrets)

const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { assertFails } = require('@firebase/rules-unit-testing');
const H = require('./helpers');

const A = 'biz-ec', OFF = 'biz-ecoff';
const MGR = 'ec_mgr', CASH = 'ec_cash', CASH2 = 'ec_cash2', LEAD = 'ec_lead', NOPOS = 'ec_none', FMGR = 'ec_fmgr', SUPER = 'ec_super';
const NONE = { incR: false, incW: false, expR: false, expW: false, sup: false, sal: false, rep: false, ord: false, trf: false, bal: false, ordP: false, prc: false, s3m: false, pos: false, posMgr: false };
const W = (o) => Object.assign({}, NONE, o);
const TOK = 'tok_mgr_' + 'e'.repeat(30);
const CFG = { cats: [
  { id: 'c1', name: 'עובדים', kind: 'exp', beh: 'emp', subs: [{ id: 'e1', name: 'דנה' }, { id: 'e2', name: 'יוסי' }, { id: 'e3', name: 'רון' }] },
  { id: 'c2', name: 'ספקים', kind: 'exp', beh: 'sup', subs: [{ id: 's1', name: 'ספק' }] },
] };

let env, AU, CL, SH, G, EC;
const PUSH = [];
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const fs = (u) => env.authenticatedContext(u, { email: u + '@example.invalid' }).firestore();
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, v) { await prep((d) => d.doc(p).set(v, { merge: true })); }
async function all(c) { let a = []; await prep(async (d) => { a = (await d.collection(`b/${A}/${c}`).get()).docs.map((x) => Object.assign({ _id: x.id }, x.data())); }); return a; }
async function logs(k) { return (await all('poslog')).filter((x) => x.k === k); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
async function call(fn, uid, data) {
  try { return { ok: true, r: await fn(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
const R = (r) => (r.ok ? 'ok' : r.reason);
const auth = (u, d) => call(AU.call(), u, d);
const sa = (d) => auth(SUPER, Object.assign({ bizId: A }, d));
const clk = (u, d) => call(CL.call(), u, d);
const code = (u, c, dev) => clk(u, Object.assign({ op: 'code', code: c }, dev ? { dev } : {}));
const MIN = 60000;
// כל הערכים (עלים) – לבדיקה שהקוד לא נשמר גלוי (בלי השוואת תת־מחרוזת: מספר זמן יכול להכיל את 4 הספרות במקרה)
const leaves = (o, out = []) => { if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) { out.push(k); leaves(v, out); } } else out.push(o); return out; };
const hasCode = (o, c) => leaves(o).some((v) => v === c || v === Number(c) || (typeof v === 'string' && new RegExp('(^|[^0-9])' + c + '([^0-9]|$)').test(v) && !/^[0-9a-f]{64}$/.test(v)));

async function seed() {
  await env.clearFirestore();
  PUSH.length = 0;
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    const biz = (id, f) => b.set(d.doc('b/' + id), { name: id, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: f });
    biz(A, { pos: true, tasks: true }); biz(OFF, { orders: true });
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.invalid', own: true, perms: { pos: true, posMgr: true } });
    b.set(d.doc(`b/${A}/staff/${MGR}`), { name: 'מנהל', role: 'manager', active: true, pushTokens: [TOK] });
    b.set(d.doc(`b/${A}/staff/${CASH}`), { name: 'קופאית', role: 'employee', active: true, perms: W({ pos: true }) });
    b.set(d.doc(`b/${A}/staff/${CASH2}`), { name: 'קופאי', role: 'employee', active: true, perms: W({ pos: true }) });
    b.set(d.doc(`b/${A}/staff/${LEAD}`), { name: 'אחראי', role: 'employee', active: true, perms: W({ posMgr: true }) });
    b.set(d.doc(`b/${A}/staff/${NOPOS}`), { name: 'בלי', role: 'employee', active: true, perms: NONE });
    b.set(d.doc(`b/${OFF}/admins/${FMGR}`), { email: 'f@x.invalid' });
    for (const [u, z, role] of [[MGR, A, 'admin'], [CASH, A, 'worker'], [CASH2, A, 'worker'], [LEAD, A, 'worker'], [NOPOS, A, 'worker'], [FMGR, OFF, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: z, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    b.set(d.doc(`b/${A}/cfg/main`), { data: JSON.stringify(CFG) });
    await b.commit();
  });
}
async function codes() { for (const [c, v] of [['e1', '2580'], ['e2', '3691']]) assert.equal(R(await sa({ op: 'ecSet', card: c, code: v })), 'ok'); }

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  AU = require('../functions/pos-auth.js')._core;
  CL = require('../functions/pos-clock.js')._core;
  SH = require('../functions/shifts.js')._core;
  G = require('../functions/lib/pos-gate.js');
  EC = require('../functions/lib/pos-ecode.js');
  G.O.send = async (tokens, msg, meta) => { PUSH.push({ tokens, msg, meta }); };
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

describe('קוד שעון – לוגיקה טהורה (lib/pos-ecode.js)', () => {
  it('טביעה: HMAC עם מפתח מהסוד – שונה לכל עסק ולכל קוד, יציבה, בלי הקוד; בלי סוד – no-card-key', () => {
    const s = process.env.CARD_ENC_KEY;
    const a = EC.lookup('biz-a', '2580', s);
    assert.match(a, /^[0-9a-f]{64}$/);
    assert.equal(EC.lookup('biz-a', '2580', s), a);
    assert.notEqual(EC.lookup('biz-b', '2580', s), a);
    assert.notEqual(EC.lookup('biz-a', '2581', s), a);
    assert.notEqual(EC.lookup('biz-a', '2580', Buffer.from('another-test-key-32-bytes-000000').toString('base64')), a);
    assert.ok(!a.includes('2580'));
    assert.throws(() => EC.lookup('biz-a', '2580', ''), (e) => e.details && e.details.reason === 'no-card-key');
    assert.throws(() => EC.lookup('biz-a', '258', s));
  });
  it('מונה מכשיר: 5 שגויים ב-5 דקות → 5 דקות; נעילה נוספת בתוך 24 שעות → 30 דקות; אחרי 24 שעות – שוב 5; חלון שעבר – המונה מתחיל מחדש', () => {
    let r = null, t = 1e12;
    for (let i = 1; i <= 4; i++) { r = EC.afterFail(r, t + i, EC.DEV); assert.equal(r.lock, false); assert.equal(r.left, 5 - i); }
    r = EC.afterFail(r, t + 5, EC.DEV);
    assert.equal(r.lock, true); assert.equal(r.lv, 1); assert.equal(r.lockUntil, t + 5 + 5 * MIN);
    t += 10 * MIN;
    for (let i = 0; i < 5; i++) r = EC.afterFail(r, t + i, EC.DEV);
    assert.equal(r.lv, 2); assert.equal(r.lockUntil, t + 4 + 30 * MIN);
    for (let i = 0; i < 5; i++) r = EC.afterFail(r, t + 31 * MIN + i, EC.DEV);
    assert.equal(r.lv, 3); assert.equal(r.dur, 30 * MIN);
    t += 26 * 60 * MIN;
    for (let i = 0; i < 5; i++) r = EC.afterFail(r, t + i, EC.DEV);
    assert.equal(r.lv, 1); assert.equal(r.dur, 5 * MIN, 'אחרי 24 שעות בלי נעילה – חוזר ל-5 דקות');
    let q = null;
    for (let i = 0; i < 4; i++) q = EC.afterFail(q, t + i, EC.DEV);
    q = EC.afterFail(q, t + 6 * MIN, EC.DEV);
    assert.equal(q.lock, false); assert.equal(q.n, 1, 'חלון של 5 דקות עבר – מתחילים מחדש');
  });
});

describe('קוד שעון – קביעה (posAuth ecList / ecSet / ecDel)', () => {
  beforeEach(seed);

  it('27.12.2026: כל מנהל בעסק; אחראי וקופאי – not-manager', async () => {
    assert.equal(R(await auth(MGR, { op: 'ecList' })), 'ok'); assert.equal(R(await auth(MGR, { op: 'ecSet', card: 'e2', code: '1111' })), 'ok'); assert.equal(R(await auth(MGR, { op: 'ecDel', card: 'e2' })), 'ok');
    for (const u of [LEAD, CASH]) {
      for (const d of [{ op: 'ecList' }, { op: 'ecSet', card: 'e1', code: '2580' }, { op: 'ecDel', card: 'e1' }]) assert.equal(R(await auth(u, d)), 'not-manager', u + ' ' + d.op);
    }
    assert.equal(R(await auth(FMGR, { op: 'ecList' })), 'feature-off');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e1', code: '2580' })), 'ok');
    const l = await sa({ op: 'ecList' });
    assert.ok(l.ok, l.msg);
    assert.deepEqual(l.r.cards.map((x) => [x.id, x.name, x.has]).sort(), [['e1', 'דנה', true], ['e2', 'יוסי', false], ['e3', 'רון', false]]);
    assert.ok(!hasCode(l.r, '2580'));
    assert.ok(!l.r.cards.some((x) => x.id === 's1'), 'רק כרטיסי עובדים (beh emp)');
  });

  it('קוד כפול בעסק נדחה; אותו קוד לאותו עובד – בסדר; אחרי החלפה הקוד הישן מתפנה', async () => {
    await codes();
    assert.equal(R(await sa({ op: 'ecSet', card: 'e3', code: '2580' })), 'code-taken');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e2', code: '2580' })), 'code-taken');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e1', code: '2580' })), 'ok');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e1', code: '4826' })), 'ok');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e3', code: '2580' })), 'ok', 'הקוד הישן של דנה התפנה');
    assert.equal((await all('posecodek')).length, 3);
    // הסרה מפנה את הקוד
    assert.equal(R(await sa({ op: 'ecDel', card: 'e3' })), 'ok');
    assert.equal(await get(`b/${A}/posecode/e3`), null);
    assert.equal(R(await sa({ op: 'ecSet', card: 'e2', code: '2580' })), 'ok');
    assert.ok((await logs('ecode-set')).length >= 5 && (await logs('ecode-del')).length === 1);
  });

  it('אין קוד גלוי בשום מקום: רק טביעה (64 hex) – גם בטביעה, ביומן ובמונים', async () => {
    await codes();
    await code(CASH, '2580'); await code(CASH, '1357');
    const dump = [await all('posecode'), await all('posecodek'), await all('poseclk'), await all('poslog'), await all('posclock')];
    for (const c of ['2580', '3691', '1357']) assert.ok(!hasCode(dump, c), 'הקוד ' + c + ' נשמר גלוי');
    assert.ok(hasCode([{ a: 'x 2580' }], '2580') && hasCode([{ a: 2580 }], '2580'), 'הבדיקה עצמה מזהה קוד גלוי');
    const p = await get(`b/${A}/posecode/e1`);
    assert.match(p.k, /^[0-9a-f]{64}$/);
    assert.deepEqual(Object.keys(p).sort(), ['k', 'n', 'setAt', 'setBy']);
  });

  it('כרטיס שלא ב-cfg/main – no-card; קוד לא תקין / פשוט – נדחה; בלי כתיבה', async () => {
    assert.equal(R(await sa({ op: 'ecSet', card: 'zz9', code: '2580' })), 'no-card');
    assert.equal(R(await sa({ op: 'ecSet', card: 's1', code: '2580' })), 'no-card', 'כרטיס ספק – לא עובד');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e1', code: '25801' })), 'bad-code');
    assert.equal(R(await sa({ op: 'ecSet', card: 'e1', code: '123' })), 'bad-code');
    assert.equal(R(await sa({ op: 'ecSet', card: 'bad/id', code: '2580' })), 'bad-input');
    assert.equal((await all('posecode')).length + (await all('posecodek')).length, 0);
    // cfg/main בלי קטגוריית עובדים – אין כרטיסים
    await prep((d) => d.doc(`b/${A}/cfg/main`).set({ data: '{bad json' }));
    assert.equal(R(await sa({ op: 'ecSet', card: 'e1', code: '2580' })), 'no-card');
  });
});

describe('שעון בקוד בלבד (posClock op code)', () => {
  beforeEach(async () => { await seed(); await codes(); });

  it('כניסה ויציאה בקוד: רשומה על c_<כרטיס> עם שם הכרטיס; הקשה כפולה תוך דקה – just-in; כל מי שבקופה, לא אחרים', async () => {
    const a = await code(CASH, '2580', 'K1');
    assert.ok(a.ok, a.msg);
    assert.equal(a.r.act, 'in'); assert.equal(a.r.name, 'דנה');
    const rec = await get(`b/${A}/posclock/${a.r.id}`);
    assert.equal(rec.who, 'c_e1'); assert.equal(rec.name, 'דנה'); assert.equal(rec.out, null); assert.equal(rec.by, CASH); assert.equal(rec.dev, 'K1'); assert.equal(rec.src, 'code'); assert.equal(rec.card, 'e1');
    assert.match(a.r.id, /^c_e1_[0-9]{13}$/);
    assert.equal(R(await code(CASH2, '2580')), 'just-in');
    await put(`b/${A}/posclock/${a.r.id}`, { in: rec.in - 2 * 3600 * 1000 });
    const b = await code(LEAD, '2580');
    assert.ok(b.ok, b.msg);
    assert.equal(b.r.act, 'out'); assert.equal(b.r.id, a.r.id); assert.ok(b.r.min >= 119 && b.r.min <= 121);
    assert.equal((await get(`b/${A}/posclock/${a.r.id}`)).outBy, LEAD);
    const c = await code(MGR, '2580');
    assert.equal(c.r.act, 'in'); assert.notEqual(c.r.id, a.r.id);
    const y = await code(CASH, '3691');
    assert.equal(y.r.name, 'יוסי');
    assert.equal(R(await code(NOPOS, '2580')), 'just-in'); // 27.12.2026: כל עובד פעיל, גם בלי הרשאת קופה
    assert.equal(R(await code(FMGR, '2580')), 'feature-off');
    assert.equal(R(await clk(CASH, { op: 'code', code: '25' })), 'bad-code');
    assert.equal(R(await clk(CASH, { op: 'code' })), 'bad-code');
    assert.equal((await all('poseclk')).length, 0, 'קלט לא תקין לא נספר כניסיון');
  });

  it('כרטיס שהוסר מרשימת העובדים – no-card (לא נספר כשגוי)', async () => {
    await prep((d) => d.doc(`b/${A}/cfg/main`).set({ data: JSON.stringify({ cats: [{ id: 'c1', beh: 'emp', subs: [{ id: 'e2', name: 'יוסי' }] }] }) }));
    assert.equal(R(await code(CASH, '2580')), 'no-card');
    assert.equal(await get(`b/${A}/poseclk/u_${CASH}`), null);
    const l = await sa({ op: 'ecList' });
    assert.ok(l.r.cards.some((x) => x.id === 'e1' && x.gone === true && x.name === 'דנה'));
  });

  it('נעילה למכשיר: 5 שגויים → 5 דקות (התראה ויומן); בזמן הנעילה גם קוד נכון נחסם; מכשיר אחר – עובד; נעילה שנייה → 30 דקות; אחרי 24 שעות – שוב 5', async () => {
    for (let i = 1; i <= 4; i++) { const r = await code(CASH, '1357', 'K1'); assert.equal(r.reason, 'bad-code'); assert.match(r.msg, new RegExp('נותרו ' + (5 - i))); }
    assert.equal(PUSH.length, 0);
    const r5 = await code(CASH, '1357', 'K1');
    assert.equal(r5.reason, 'code-locked'); assert.match(r5.msg, /5 דקות/);
    let u = await get(`b/${A}/poseclk/u_${CASH}`);
    assert.equal(u.lv, 1); assert.ok(u.lockUntil - Date.now() > 4 * MIN && u.lockUntil - Date.now() <= 5 * MIN);
    const lg = await logs('ecode-lock');
    assert.equal(lg.length, 1); assert.equal(lg[0].by, CASH); assert.equal(lg[0].dev, 'K1');
    assert.equal(PUSH.length, 1); assert.deepEqual(PUSH[0].tokens, [TOK]); assert.match(PUSH[0].msg.body, /5 קודים שגויים/); assert.match(PUSH[0].msg.body, /K1/);
    assert.equal(R(await code(CASH, '2580')), 'code-locked', 'קוד נכון בזמן נעילה');
    assert.equal(await get(`b/${A}/posecode/e1`) !== null, true);
    assert.equal((await all('posclock')).length, 0);
    assert.equal(R(await code(CASH2, '2580')), 'ok', 'מכשיר אחר לא נעול');
    // עברו 5 דקות
    await put(`b/${A}/poseclk/u_${CASH}`, { lockUntil: Date.now() - 1 });
    for (let i = 0; i < 4; i++) assert.equal(R(await code(CASH, '1357')), 'bad-code');
    const r10 = await code(CASH, '1357');
    assert.equal(r10.reason, 'code-locked'); assert.match(r10.msg, /30 דקות/);
    u = await get(`b/${A}/poseclk/u_${CASH}`);
    assert.equal(u.lv, 2); assert.ok(u.lockUntil - Date.now() > 29 * MIN && u.lockUntil - Date.now() <= 30 * MIN);
    // עברו יותר מ-24 שעות מהנעילה האחרונה – שוב 5 דקות
    await put(`b/${A}/poseclk/u_${CASH}`, { lockUntil: Date.now() - 1, lastLock: Date.now() - 25 * 60 * MIN });
    for (let i = 0; i < 5; i++) await code(CASH, '1357');
    u = await get(`b/${A}/poseclk/u_${CASH}`);
    assert.equal(u.lv, 1); assert.ok(u.lockUntil - Date.now() <= 5 * MIN);
  });

  it('קוד נכון לא מאפס את המונה (אי אפשר לשלב קוד אמיתי בין ניחושים)', async () => {
    for (let i = 0; i < 4; i++) await code(CASH, '1357');
    const ok = await code(CASH, '3691');
    assert.ok(ok.ok);
    assert.equal(R(await code(CASH, '1358')), 'code-locked');
  });

  it('תקרה לכל העסק: 20 שגויים ב-30 דקות (מכמה מכשירים) → השעון בקוד נעול בכל הקופות, יומן והתראה', async () => {
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 5; i++) await code(CASH, '1357');
      if (round < 3) await put(`b/${A}/poseclk/u_${CASH}`, { lockUntil: 0, n: 0 }); // מכשיר "אחר" (מדמה התחלה מחדש של המונה)
    }
    const bz = await get(`b/${A}/poseclk/biz`);
    assert.ok(bz.lockUntil - Date.now() > 29 * MIN && bz.lockUntil - Date.now() <= 30 * MIN);
    assert.equal((await logs('ecode-biz-lock')).length, 1);
    assert.ok(PUSH.some((p) => /בכל הקופות/.test(p.msg.body)));
    const r = await code(CASH2, '2580');
    assert.equal(r.reason, 'code-locked'); assert.match(r.msg, /בכל העסק/);
    await put(`b/${A}/poseclk/biz`, { lockUntil: Date.now() - 1 });
    assert.equal(R(await code(CASH2, '2580')), 'ok');
  });

  it('רשומות קיימות לא משתנות; שעון PIN הרגיל ממשיך לעבוד; הדוח (list) כולל את החתמות הקוד בשם הכרטיס', async () => {
    const T0 = Date.now() - 3 * 3600 * 1000;
    const old = { [`${CASH}_${T0}`]: { who: CASH, name: 'קופאית', in: T0, out: T0 + 3600000, day: '20261215', dev: 'K1', br: null, by: CASH },
      [`${LEAD}_${T0 + 1}`]: { who: LEAD, name: 'אחראי', in: T0 + 1, out: null, day: '20261215', dev: null, br: null, by: LEAD } };
    for (const [id, v] of Object.entries(old)) await put(`b/${A}/posclock/${id}`, v);
    const a = await code(CASH, '2580');
    assert.ok(a.ok);
    await put(`b/${A}/posclock/${a.r.id}`, { in: Date.now() - 30 * MIN });
    assert.equal((await code(CASH, '2580')).r.act, 'out');
    assert.ok((await clk(CASH, { op: 'in' })).ok, 'PIN/עצמי – כמו קודם');
    for (const [id, v] of Object.entries(old)) assert.deepEqual(await get(`b/${A}/posclock/${id}`), v, 'רשומה קיימת השתנתה: ' + id);
    const l = await clk(MGR, { op: 'list', from: Date.now() - 86400000, to: Date.now() + 1 });
    assert.ok(l.ok, l.msg);
    const cr = l.r.recs.find((x) => x.who === 'c_e1');
    assert.ok(cr && cr.name === 'דנה' && cr.min >= 29 && cr.min <= 31);
    assert.ok(l.r.sum.c_e1 && l.r.sum.c_e1.n === 1);
    assert.ok(l.r.sum[CASH] && l.r.sum[LEAD]);
    // תיקון החתמה של כרטיס – עובד כמו לכל רשומה
    const fx = await clk(MGR, { op: 'fix', id: a.r.id, out: Date.now() - 10 * MIN, note: 'בדיקה' });
    assert.ok(fx.ok, fx.msg);
  });

  it('כללים: posecode / posecodek / poseclk – אף אחד לא קורא ולא כותב מהאפליקציה (גם מנהל ומנהל־על)', async () => {
    await code(CASH, '1357');
    const k = (await get(`b/${A}/posecode/e1`)).k;
    for (const u of [MGR, CASH, LEAD, SUPER]) {
      await assertFails(fs(u).doc(`b/${A}/posecode/e1`).get());
      await assertFails(fs(u).collection(`b/${A}/posecode`).get());
      await assertFails(fs(u).doc(`b/${A}/posecodek/${k}`).get());
      await assertFails(fs(u).doc(`b/${A}/poseclk/u_${CASH}`).get());
      await assertFails(fs(u).doc(`b/${A}/posecode/e9`).set({ k: 'x' }));
      await assertFails(fs(u).doc(`b/${A}/posecodek/x`).set({ card: 'e9' }));
      await assertFails(fs(u).doc(`b/${A}/poseclk/u_${u}`).set({ n: 0, lockUntil: 0 }));
      await assertFails(fs(u).doc(`b/${A}/poseclk/u_${CASH}`).delete());
    }
  });
});

describe('התאמת כספית לכרטיס (shApi cfg / setCfg)', () => {
  beforeEach(seed);
  const sh = async (u, d) => { try { return { ok: true, r: await SH.api(req(u, d)) }; } catch (e) { return { ok: false, reason: e.details && e.details.reason }; } };
  it('cfg מחזיר את כרטיסי העובדים כ-c_<כרטיס>; setCfg מקבל כרטיס קיים בלבד', async () => {
    const c = await sh(MGR, { op: 'cfg' });
    assert.ok(c.ok);
    assert.deepEqual(c.r.cards, [{ uid: 'c_e1', name: 'דנה' }, { uid: 'c_e2', name: 'יוסי' }, { uid: 'c_e3', name: 'רון' }]);
    const s = await sh(MGR, { op: 'setCfg', map: { 'דנה כספית': 'c_e1', 'קופאית': CASH } });
    assert.ok(s.ok);
    assert.deepEqual(s.r.map, { 'דנה כספית': 'c_e1', 'קופאית': CASH });
    assert.equal((await sh(MGR, { op: 'setCfg', map: { x: 'c_zz' } })).reason, 'bad-map');
    assert.equal((await sh(MGR, { op: 'setCfg', map: { x: 'c_s1' } })).reason, 'bad-map');
  });
});

describe('מסך השוואת השעות (cx-hours.js build) – החתמות קוד בשם הכרטיס', () => {
  it('רשומת c_ מותאמת לשם מכספית ומוצגת בשם הכרטיס; בלי התאמה – בשם מהרשומה', () => {
    const path = require('node:path');
    const g = globalThis;
    const keep = { ACT: g.ACT, V: g.V, window: g.window, SY: g.SY };
    g.ACT = {}; g.V = {}; g.window = g; g.SY = {};
    try {
      delete require.cache[require.resolve(path.join(H.ROOT, '..', 'app-source', 'www', 'cx-hours.js'))];
      require(path.join(H.ROOT, '..', 'app-source', 'www', 'cx-hours.js'));
      const B = g._cxh.build;
      const t = Date.UTC(2026, 11, 10, 6, 0);
      const D = { m: '2026-12', list: [{ nm: 'דנה כהן', e: '7', br: 'b1', rows: [{ d: '2026-12-10', i: '08:00', o: '12:00' }] }],
        cfg: { staff: [{ uid: 'u1', name: 'משה' }], cards: [{ uid: 'c_e1', name: 'דנה' }, { uid: 'c_e2', name: 'יוסי' }], map: { 'דנה כהן': 'c_e1' } },
        pos: [{ id: 'c_e1_' + t, who: 'c_e1', name: 'דנה', in: t, out: t + 4 * 3600000 }, { id: 'c_e3_' + t, who: 'c_e3', name: 'רון', in: t, out: t + 3600000 }] };
      const P = B(D);
      const x = P.list.find((z) => z.uid === 'c_e1');
      assert.ok(x && x.nm === 'דנה' && x.cmp === true && x.p.length === 1 && x.c.length === 1);
      assert.equal(x.nChk, 0, 'כספית 08:00–12:00 מול קוד 08:00–12:00 – תואם');
      assert.ok(P.list.some((z) => z.uid === 'c_e3' && z.nm === 'רון'));
      assert.deepEqual(P.cards.map((z) => z.uid), ['c_e1', 'c_e2']);
    } finally { Object.assign(g, keep); for (const k of Object.keys(keep)) if (keep[k] === undefined) delete g[k]; }
  });
});
