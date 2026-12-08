'use strict';
// גיטי – מכירות כספית (getCxSales, lib/sec-agent-cx.js, 8.12.2026) מול אמולטור Firestore (auth, firestore, storage – בלי אמולטור הפונקציות).
// Gemini דמה בלבד (שרת מקומי על פורט אקראי, gemini-mock.rawAnswer). כל הנתונים והסודות – ערכי דמה.
// הרשאות: מנהל, מנהל־על בעסק, מנהל מוגבל סניפים, עובד עם cxS, עובד בלי cxS, עובד עם cxS ומוגבל סניפים, התוספת כבויה, עסק אחר, הערוץ החיצוני.
// נתונים: כמה נמכר ממוצר (כולל יום חלקי "חלקי – עד השעה"), קופה, קטגוריה, מוצר לא נמצא / כמה דומים → שאלה. ג': מנהל־על – noFeature/toNati בלי "פנה למנהל המערכת".
process.env.FUNCTIONS_EMULATOR = 'true';
process.env.GEMINI_API_KEY = 'dummy-gemini-key-for-emulator';
process.env.SEC_SENS_KEY = Buffer.from('test-only-sec-sens-key-32-bytes!').toString('base64');

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const H = require('./helpers');
const GM = require('./gemini-mock');

const A = 'biz-cxg', B = 'biz-cxh', C = 'biz-cxi';
const M1 = 'cxg_m1', MBR = 'cxg_mbr', SA = 'cxg_sa', MB = 'cxg_mb', MC = 'cxg_mc', E1 = 'cxg_e1', E2 = 'cxg_e2', E3 = 'cxg_e3';
const E1_WA = '972501239001', E1_PH = '0501239001', E2_PH = '0501239002';
const FEAT = { secretary: true, orders: true, cxSales: true };
let env, T, TK, CX, STF, EXT, SS, SECF, srv, today, d1, d2;
const reqs = [];
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data || {} });
const chat = (uid, text, x) => SECF.secChat.run(req(uid, Object.assign({ text }, x || {})));
const declsIn = (b) => (((b.tools || [])[0] || {}).functionDeclarations || []).map((d) => d.name);
const resp = (b, name) => { for (const c of b.contents || []) for (const p of c.parts || []) if (p.functionResponse && p.functionResponse.name === name) return p.functionResponse.response.content; return null; };
function model(steps) { let i = 0; GM.state.sec = (body) => { const f = steps[Math.min(i++, steps.length - 1)]; return typeof f === 'function' ? f(body) : f; }; }
const inBiz = (biz, fn) => T.runInBiz({ bizId: biz, prefix: 'b/' + biz + '/', biz: { bizId: biz, features: FEAT, status: 'active' } }, fn);
const run = (biz, a, ctx) => inBiz(biz, () => CX.run('getCxSales', a, Object.assign({ agent: true, now: Date.now() }, ctx)));
const snap = (d) => ({ exists: true, get: (k) => d[k] });
const stfOf = (uid, d) => STF.staffOf({ role: 'employee', uid, staff: snap(Object.assign({ active: true, role: 'employee', perms: { ord: true } }, d)), biz: { features: FEAT } }, false);
const it1 = (n, q, a, cat, r) => ({ n, cat: cat || '', q, r: r || 0, a, ds: 0, u: 0 });

async function seed() {
  await env.clearFirestore();
  GM.reset(); GM.state.sec = null; reqs.length = 0;
  const ver = require('../functions/secretary.js')._core.CONSENT_VER;
  const now = Date.now();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SA), {});
    for (const [biz, f] of [[A, FEAT], [B, FEAT], [C, { secretary: true, orders: true }]]) b.set(d.doc('b/' + biz), { name: biz, status: 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SA, features: f, org: { v: 1, branches: [{ id: 'b1', name: 'א', on: true }, { id: 'b2', name: 'ב', on: true }], banks: [], cards: [] } });
    b.set(d.doc(`b/${A}/admins/${SA}`), { email: 'sa@cx.example' }); // מנהל־על שהוא גם מנהל בעסק (gate בגיטי דורש admins)
    for (const [biz, u, x] of [[A, M1, {}], [A, MBR, { br: ['b1'] }], [B, MB, {}], [C, MC, {}]]) {
      b.set(d.doc(`b/${biz}/admins/${u}`), Object.assign({ email: u + '@cx.example' }, x));
      b.set(d.doc('users/' + u), { bizId: biz, role: 'admin', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    for (const [u, x] of [[E1, { cxS: true, phone: E1_PH }], [E2, { phone: E2_PH }], [E3, { cxS: true, br: ['b1'] }]]) {
      b.set(d.doc(`b/${A}/staff/${u}`), Object.assign({ name: u, role: 'employee', active: true, perms: { ord: true } }, x));
      b.set(d.doc('users/' + u), { bizId: A, role: 'worker', active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    const mgr = {}; for (const u of [M1, MBR, SA]) mgr[u] = { cv: ver, ca: 1, nm: 'גיטי', ad: 'f' };
    b.set(d.doc(`b/${A}/sec_cfg/main`), { mode: 'all', mainUid: '', emp: false, pay: {}, mgr, agentUids: [M1, MBR, SA, E1, E2], stf: true, stc: { [E1]: { cv: STF.CONSENT_VER, ca: 1 }, [E2]: { cv: STF.CONSENT_VER, ca: 1 } } });
    b.set(d.doc(`b/${A}/cat/c1`), { name: 'ניירות', ord: 0 });
    b.set(d.doc(`b/${A}/cxcfg/main`), { lastSales: { run: 'r1', at: now - 6 * 3600e3 } });
    b.set(d.doc(`b/${A}/cxDay/k1_${d1.replace(/-/g, '')}`), { d: d1, bk: 'k1', bn: 'קופה ראשית', gross: 80, ret: 10, disc: 0, ntx: 4, nl: 4, sp: 0, un: 0, upd: 1,
      it: { 300001: it1('נייר סופג חתוך', 5, 40, 'c1', 1), 300002: it1('נייר סופג גליל', 3, 30, 'c1'), 300003: it1('מגבונים', 2, 10) } });
    b.set(d.doc(`b/${A}/cxDay/k2_${d2.replace(/-/g, '')}`), { d: d2, bk: 'k2', bn: 'קופה נחל', gross: 40, ret: 0, disc: 0, ntx: 2, nl: 2, sp: 0, un: 0, upd: 1, it: { 300001: it1('נייר סופג חתוך', 4, 40, 'c1') } });
    b.set(d.doc(`b/${A}/cxDayP/k1_${today.replace(/-/g, '')}`), { d: today, bk: 'k1', bn: 'קופה ראשית', gross: 20, ret: 0, disc: 0, ntx: 1, nl: 1, sp: 0, un: 0, upd: 1, pt: { at: now - 600e3, hm: '14:00' }, it: { 300001: it1('נייר סופג חתוך', 2, 20, 'c1') } });
    // עסק אחר – אותו מוצר, מספר שאסור שיופיע
    b.set(d.doc(`b/${B}/cxDay/k1_${d1.replace(/-/g, '')}`), { d: d1, bk: 'k1', bn: 'קופה ב', gross: 9990, ret: 0, disc: 0, ntx: 1, nl: 1, sp: 0, un: 0, it: { 300001: it1('נייר סופג חתוך', 999, 9990) } });
    b.set(d.doc(`b/${C}/cxDay/k1_${d1.replace(/-/g, '')}`), { d: d1, bk: 'k1', bn: 'קופה ג', gross: 10, ret: 0, disc: 0, ntx: 1, nl: 1, sp: 0, un: 0, it: { 300001: it1('נייר סופג חתוך', 7, 10) } });
    await b.commit();
  });
}

before(async () => {
  env = await H.getEnv();
  srv = http.createServer((q, s) => {
    let raw = ''; q.on('data', (c) => { raw += c; });
    q.on('end', () => {
      s.writeHead(200, { 'Content-Type': 'application/json' });
      if (q.method === 'GET') return s.end(JSON.stringify({ models: GM.MODELS }));
      let body = {}; try { body = JSON.parse(raw); } catch (e) { /* */ }
      reqs.push({ url: q.url, body });
      s.end(JSON.stringify(GM.rawAnswer('sec', body)));
    });
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  process.env.GEMINI_API_BASE = 'http://127.0.0.1:' + srv.address().port;
  require('../functions/index.js');
  SECF = require('../functions/secretary.js');
  T = require('../functions/lib/tenant.js'); TK = require('../functions/lib/tk-time.js');
  CX = require('../functions/lib/sec-agent-cx.js'); STF = require('../functions/lib/sec-agent-staff.js'); EXT = require('../functions/lib/sec-agent-ext.js'); SS = require('../functions/lib/sec-staff.js');
  const CC = require('../functions/lib/caspit-core.js');
  today = TK.dayStr(TK.ymdOf(Date.now())); d1 = CC.addDay(today, -1); d2 = CC.addDay(today, -2);
  await seed();
});
after(async () => { await new Promise((ok) => srv.close(ok)); try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });

const P = { product: 'נייר סופג חתוך', days: 7 };
describe('getCxSales – הרשאות (כמו המסך "מכירות כספית")', () => {
  it('מנהל: כמה נמכר, כולל יום חלקי "חלקי – עד השעה 14:00", לפי קופה, עם מקור; בלי נתונים של עסק אחר', async () => {
    const r = await run(A, P, { who: { uid: M1, bizId: A, superadmin: false } });
    assert.equal(r.product.sold, 11, JSON.stringify(r)); assert.equal(r.product.returned, 1); assert.equal(r.product.netUnits, 10); assert.equal(r.product.revenue, 100);
    assert.deepEqual(r.partial, [{ date: today, label: 'חלקי – עד השעה 14:00' }]);
    assert.equal(r.product.byDay.find((x) => x.date === today).partial, 'חלקי – עד השעה 14:00');
    assert.deepEqual(r.product.byRegister.map((x) => [x.register, x.sold]).sort(), [['קופה נחל', 4], ['קופה ראשית', 7]]);
    assert.match(r.source, /מכירות כספית/); assert.match(r.source, /דוח מכירות לפריטים/);
    assert.ok(r._at > 0); assert.equal(r.product.category, 'ניירות');
    assert.doesNotMatch(JSON.stringify(r), /999|9990/);
  });
  it('מנהל־על בתוך העסק – מותר', async () => {
    const r = await run(A, P, { who: { uid: SA, bizId: A, superadmin: true } });
    assert.equal(r.product.sold, 11);
  });
  it('מנהל עם הגבלת סניפים – חסום (גם אם הדגל בהקשר לא סומן – השרת בודק שוב)', async () => {
    assert.equal((await run(A, P, { who: { uid: MBR, bizId: A }, brLimited: true })).reason, 'branch-limited');
    const r = await run(A, P, { who: { uid: MBR, bizId: A } });
    assert.equal(r.error, 'not-available'); assert.equal(r.reason, 'branch-limited');
  });
  it('עובד עם cxS: מותר, כמויות בלבד – בלי שום סכום', async () => {
    const r = await run(A, P, { who: { uid: E1, bizId: A }, staff: stfOf(E1, { cxS: true }) });
    assert.equal(r.product.sold, 11); assert.doesNotMatch(JSON.stringify(r), /revenue/);
    const t = await run(A, { days: 7, by: 'register' }, { who: { uid: E1, bizId: A }, staff: stfOf(E1, { cxS: true }) });
    assert.doesNotMatch(JSON.stringify(t), /revenue/); assert.ok(t.byRegister.length === 2);
  });
  it('עובד בלי cxS: לא ברשימה; וגם עם רשימה מזויפת – השרת (viewGate) דוחה', async () => {
    assert.ok(!stfOf(E2, {}).tools.includes('getCxSales'));
    assert.equal((await run(A, P, { who: { uid: E2, bizId: A }, staff: stfOf(E2, {}) })).error, 'not-available');
    const fake = Object.freeze({ uid: E2, tools: ['getCxSales'], ds: [] });
    const r = await run(A, P, { who: { uid: E2, bizId: A }, staff: fake });
    assert.equal(r.error, 'not-available'); assert.equal(r.reason, 'no-perm');
  });
  it('עובד עם cxS ועם הגבלת סניפים – חסום', async () => {
    assert.ok(!stfOf(E3, { cxS: true, br: ['b1'] }).tools.includes('getCxSales'));
    const r = await run(A, P, { who: { uid: E3, bizId: A }, staff: Object.freeze({ uid: E3, tools: ['getCxSales'], ds: [] }) });
    assert.equal(r.reason, 'branch-limited');
  });
  it('התוספת כבויה בעסק – חסום (feature-off), גם למנהל', async () => {
    const r = await run(C, P, { who: { uid: MC, bizId: C } });
    assert.equal(r.error, 'not-available'); assert.equal(r.reason, 'feature-off');
  });
  it('עסק אחר: מנהל של A שמבקש את B – נדחה; משתמש של B בתוך שיחה של A – נדחה', async () => {
    assert.equal((await run(A, P, { who: { uid: M1, bizId: B } })).reason, 'foreign-biz');
    assert.equal((await run(A, P, { who: { uid: MB, bizId: '' } })).reason, 'foreign-biz');
  });
});

describe('getCxSales – תשובות', () => {
  const who = { uid: M1, bizId: A };
  it('כמה מוצרים בשם דומה → ask עם רשימה; לא נמצא → ask; קצר מדי → ask', async () => {
    const m = await run(A, { product: 'סופג', days: 7 }, { who });
    assert.equal(m.ask, true); assert.deepEqual(m.candidates.map((x) => x.code).sort(), ['300001', '300002']);
    const n = await run(A, { product: 'שקיות זבל', days: 7 }, { who });
    assert.equal(n.ask, true); assert.equal(n.found, 0);
    assert.equal((await run(A, { product: 'א', days: 7 }, { who })).ask, true);
  });
  it('קופה וקטגוריה בטקסט חופשי; הכי נמכרים עם תקרה', async () => {
    const r = await run(A, { product: 'נייר סופג חתוך', register: 'נחל', days: 7 }, { who });
    assert.equal(r.register, 'קופה נחל'); assert.equal(r.product.sold, 4);
    const c = await run(A, { category: 'ניירות', days: 7 }, { who });
    assert.equal(c.category, 'ניירות'); assert.deepEqual(c.top.map((x) => x.code), ['300001', '300002']);
    const t = await run(A, { days: 7, limit: 1 }, { who });
    assert.equal(t.top.length, 1); assert.equal(t.more, 2); assert.equal(t.totals.unitsSold, 16);
    assert.equal((await run(A, { register: 'אין כזו', days: 7 }, { who })).ask, true);
  });
  it('אין מכירות בתקופה – found:0 בלי מספרים מומצאים', async () => {
    const r = await run(A, { from: '2020-01-01', to: '2020-01-31' }, { who });
    assert.equal(r.found, 0);
  });
});

describe('getCxSales – ערוץ חיצוני (ווצאפ) לעובד', () => {
  it('עובד עם cxS מזוהה: הכלי מוצע, התשובה בלי סכומים ועוברת את מסנן היציאה; עובד בלי cxS – לא מוצע ונדחה', async () => {
    await inBiz(A, async () => {
      const db = T.tdb();
      const cfg = (await db.doc('sec_cfg/main').get()).data();
      const biz = { status: 'active', features: FEAT };
      const el = await EXT.eligible(db, { ext: true, ch: 'wa', addr: E1_WA, who: { role: 'worker', uid: E1 } }, cfg, biz);
      assert.ok(el, 'E1 זכאי');
      const names = EXT.toolsExt(el.stf);
      assert.ok(names.includes('getCxSales'));
      assert.ok(EXT.declsExt(names, el.stf).some((d) => d.name === 'getCxSales'));
      const ctx = { now: Date.now(), uid: E1, staff: el.stf, agent: true, feat: FEAT, brLimited: false, fin: null, pay: null, finOff: true, who: { uid: E1, bizId: A, superadmin: false }, cards: [], ext: true };
      const r = await EXT.runExt('getCxSales', P, ctx, names);
      assert.equal(r.product.sold, 11); assert.doesNotMatch(JSON.stringify(r), /revenue|9990/); assert.match(r.rule, /סה"כ/);
      assert.ok(EXT.outExt('נמכרו 11 יחידות נייר סופג חתוך בשבוע האחרון (לפי מכירות כספית; היום חלקי – עד השעה 14:00).'));
      const el2 = await EXT.eligible(db, { ext: true, ch: 'wa', addr: '972501239002', who: { role: 'worker', uid: E2 } }, cfg, biz);
      assert.ok(el2, 'E2 זכאי לערוץ');
      const n2 = EXT.toolsExt(el2.stf);
      assert.ok(!n2.includes('getCxSales'));
      assert.equal((await EXT.runExt('getCxSales', P, Object.assign({}, ctx, { uid: E2, staff: el2.stf, who: { uid: E2, bizId: A } }), n2)).error, 'not-available');
    });
  });
});

describe('getCxSales ו-ג׳ בתוך secChat', () => {
  it('מנהל: getCxSales מוצע ומבוצע; המקור "מכירות כספית"', async () => {
    let got = null;
    model([{ calls: [{ name: 'getCxSales', args: P }] }, (b) => { got = resp(b, 'getCxSales'); return { text: 'נמכרו ' + got.product.sold + ' יחידות.' }; }]);
    const r = await chat(M1, 'כמה נייר סופג חתוך הלך בשבוע האחרון?');
    assert.ok(r.offered.includes('getCxSales')); assert.deepEqual(r.tools, ['getCxSales']);
    assert.equal(got.product.sold, 11); assert.match(r.src[0].l, /מכירות כספית/);
    assert.ok(declsIn(reqs[reqs.length - 2].body).includes('getCxSales'));
  });
  it('מנהל עם הגבלת סניפים: הכלי לא מוצע, ובקשה של המודל נדחית', async () => {
    model([{ calls: [{ name: 'getCxSales', args: P }] }, { text: 'אין לי גישה.' }]);
    const r = await chat(MBR, 'כמה נייר סופג נמכר?');
    assert.ok(!r.offered.includes('getCxSales')); assert.deepEqual(r.denied, ['getCxSales']);
  });
  it('ג׳: מנהל־על שמבקש משהו שלא קיים – "לרשום בתור הבקשות שלך", ואחרי פירוט – נרשם (toNati); בלי "מנהל המערכת"', async () => {
    reqs.length = 0;
    model([{ calls: [{ name: 'noFeature', args: { what: 'דוח רווח לפי שעה' } }] }, { text: 'מומלץ לפנות למנהל המערכת.' }]);
    const r1 = await chat(SA, 'תראי לי דוח רווח לפי שעה', { bizId: A });
    assert.equal(r1.reply.replace(/\s*\[\d+\]/g, ''), SS.NOEX_SA);
    assert.ok(reqs[0].body.systemInstruction.parts[0].text.includes(SS.SA_NOTE));
    model([{ calls: [{ name: 'toNati', args: { details: 'דוח רווח לפי שעה לכל קופה' } }] }, { text: 'שלחתי לנתי.' }]);
    const r2 = await chat(SA, 'דוח רווח לפי שעה לכל קופה, במסך הדוחות', { bizId: A });
    assert.ok(r2.offered.includes('toNati')); assert.ok(r2.tools.includes('toNati'));
    assert.equal(r2.reply.replace(/\s*\[\d+\]/g, ''), SS.NOEX_SENT_SA);
    assert.doesNotMatch(r1.reply + r2.reply, /מנהל המערכת/);
  });
  it('ג׳: מנהל רגיל – הנוסח הקיים בלי שינוי, וההנחיה בלי שורת מנהל־על', async () => {
    reqs.length = 0;
    model([{ calls: [{ name: 'noFeature', args: { what: 'דוח רווח לפי שעה' } }] }, { text: 'x' }]);
    const r = await chat(M1, 'תראי לי דוח רווח לפי שעה');
    assert.equal(r.reply.replace(/\s*\[\d+\]/g, ''), SS.forBiz(SS.NOEX, A));
    assert.ok(!reqs[0].body.systemInstruction.parts[0].text.includes(SS.SA_NOTE));
  });
});
