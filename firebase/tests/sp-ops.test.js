'use strict';
// ספיישל פרינט (29.11.2026, שלבים 6+8 + מחיקת יתרה בתפוגה + קישור אזור אישי במייל):
//   spDaily (מחיקת יתרה בתום תוקף, תזכורות פעם אחת לכל סף), spRestore (שחזור יוצר רק חסרים), spUse/spAdj על כרטיסייה שפגה, קישור מוצפן במייל.
// אמולטור Firestore; Google ו-SMTP מדומים (sp-mail-env). אין שליחה אמיתית. מיילים ללקוח – רק דרך Gmail (6.12.2026).
const E = require('./sp-mail-env');
const { describe, it, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { X, A, B, OFF, MGR, MB, EMP, get, coll, put, scall, rid, connect } = E;
// 6.12.2026: מיילים ללקוח רק מה-Gmail של העסק (בלי SMTP) – בבדיקות של מיילים שיוצאים מחברים Gmail וקוראים את ההודעות מ-google-mock
const GS = () => E.gsent();
const gmailOnly = () => { beforeEach(() => connect(MGR)); afterEach(() => assert.equal(X.SENT.length, 0, 'בלי SMTP')); };

let OPS, K;
before(async () => { await E.start(); OPS = require('../functions/sp-ops.js'); K = require('../functions/sp-card.js')._core; });
after(E.stop);
beforeEach(E.seed);

const NOW = Date.UTC(2026, 10, 29, 10, 0); // 2026-11-29
const day = (n, base) => { const d = new Date(Date.UTC(2026, 10, 29) + n * 864e5 + (base || 0)); return d.toISOString().slice(0, 10); };
const prep = (fn) => X.env.withSecurityRulesDisabled((c) => fn(c.firestore()));
const patch = (p, data) => prep((d) => d.doc(p).update(data));
const spm = async () => (await coll(`b/${A}/spm`)).filter((d) => !/^gm/.test(d.kind));
async function sell(o) {
  const r = await scall('spLoad', MGR, Object.assign({ cust: { n: 'רינה כהן', ph: '050-1234567', em: 'cust@client.example' }, t: 'basic', start: '2026-11-01', reqId: rid(), mail: { skip: true } }, o || {}), { now: NOW });
  assert.ok(r.ok, JSON.stringify(r));
  return r.r;
}
const modes = (m) => scall('spCfgSet', MGR, { mail: { modes: m } });
const daily = (o) => OPS._core.runAll(Object.assign({ now: NOW, only: A }, o || {}));
const pk = (p) => get(`b/${A}/spp/${p}`);
const link = (c, op) => K.call.spLink({ now: NOW })({ auth: { uid: MGR, token: {} }, data: { op: op || 'make', c } });
const logs = async (k) => (await coll(`b/${A}/spl`)).filter((l) => l.k === k);

describe('מחיקת יתרה בתום התוקף (כמו במקור)', () => {
  it('spDaily: כרטיסייה שפגה עם יתרה – מתאפסת, הסכום נשמר, שורה k:exp ביומן; ריצה שנייה לא מוסיפה', async () => {
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { exp: day(-1) });
    const before = (await pk(a.p)).bal;
    assert.ok(before > 0);
    const r = await daily();
    assert.equal(r[A].wiped, 1);
    const p = await pk(a.p);
    assert.equal(p.bal, 0); assert.equal(p.wiped, before); assert.equal(p.wipedOn, day(0));
    const L = await logs('exp');
    assert.equal(L.length, 1);
    assert.deepEqual([L[0].p, L[0].c, L[0].amt, L[0].bal, L[0].wiped], [a.p, a.c, -before, 0, before]);
    assert.equal((await daily())[A].wiped, 0);
    assert.equal((await logs('exp')).length, 1);
  });
  it('כרטיסייה שעדיין בתוקף (היום האחרון) או בלי יתרה – לא נוגעים', async () => {
    const a = await sell(), b = await sell({ cust: { n: 'אחר', em: 'o@x.example' } });
    await patch(`b/${A}/spp/${a.p}`, { exp: day(0) });
    await patch(`b/${A}/spp/${b.p}`, { exp: day(-3), bal: 0 });
    assert.equal((await daily())[A].wiped, 0);
    assert.equal((await pk(a.p)).bal, a.bal);
    assert.equal((await logs('exp')).length, 0);
  });
  it('spUse על כרטיסייה שפגה: היתרה נמחקת לפני הפעולה, ההדפסה נדחית (expired), והמחיקה נרשמת', async () => {
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { exp: day(-1) });
    const u = await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW, hook: null });
    assert.equal(u.ok, false); assert.equal(u.reason, 'expired');
    assert.equal((await pk(a.p)).bal, 0);
    assert.equal((await logs('exp')).length, 1);
    assert.equal((await logs('use')).length, 0);
  });
  it('כרטיסייה שפגה סגורה (החלטת המשתמש): העברה, תיקון יתרה וביטול הדפסה נדחים (expired); היתרה נמחקה ולא חוזרת', async () => {
    const a = await sell();
    const o = await sell({ cust: { n: 'נמען', em: 'n@x.example' } });
    const u = await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW, hook: null });
    assert.ok(u.ok, JSON.stringify(u));
    await patch(`b/${A}/spp/${a.p}`, { exp: day(-2) });
    const m = await scall('spAdj', MGR, { p: a.p, to: o.c, reqId: rid() }, { now: NOW, hook: null });
    assert.equal(m.ok, false); assert.equal(m.reason, 'expired');
    assert.equal((await pk(a.p)).bal, 0);
    const d = await scall('spAdj', MGR, { p: a.p, delta: 500, note: 'זיכוי', reqId: rid() }, { now: NOW, hook: null });
    assert.equal(d.ok, false); assert.equal(d.reason, 'expired');
    const v = await scall('spVoid', MGR, { l: (u.r || u).id, reqId: rid() }, { now: NOW, hook: null });
    assert.equal(v.ok, false); assert.equal(v.reason, 'expired');
    assert.equal((await pk(a.p)).bal, 0);
    assert.equal((await logs('void')).length, 0);
  });
  it('שחזור: רשומת סיכום ייבוא (k:imp, בלי p/c) מתקבלת; יתרה שלילית או מעל התקרה נדחית', () => {
    const cd = OPS._core.cleanDoc;
    assert.ok(cd('spl', 'r_x', { k: 'imp', added: 3, made: 1, skipped: 0, errN: 0, at: NOW, by: 'u1', reqId: 'x' }));
    assert.equal(cd('spl', 'r_y', { k: 'use', at: NOW }), null);
    const base = { c: 'c1', t: 'basic', exp: '2030-01-01' };
    assert.ok(cd('spp', 'p1', Object.assign({ bal: 100 }, base)));
    assert.equal(cd('spp', 'p2', Object.assign({ bal: -1 }, base)), null);
    assert.equal(cd('spp', 'p3', Object.assign({ bal: 2e9 }, base)), null);
    // 12.12.2026: איש קשר ללקוח וסימון תשלום לחבילה נשמרים בשחזור
    assert.ok(cd('spc', 'c9', { n: 'x', cn: 'משה', cph: '052-1' }));
    assert.ok(cd('spp', 'p4', Object.assign({ bal: 100, paid: true, paidAt: NOW, paidBy: 'u1' }, base)));
    assert.equal(cd('spp', 'p5', Object.assign({ bal: 100, paid: 'yes' }, base)), null);
  });
  it('spCard: כרטיסייה שפגה מציגה "היתרה (X) נמחקה בתום התוקף"; בלי מחיקה – מוסתרת', async () => {
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { exp: day(-1) });
    await daily();
    const l = await link(a.c);
    const tok = new URL(l.url).searchParams.get('t');
    const d = await K.cardOf(tok, NOW);
    assert.equal(d.wiped.length, 1); assert.equal(d.packs.length, 0);
    const html = K.page(d);
    assert.match(html, /היתרה \(₪[\d,.]+\) נמחקה בתום התוקף/);
  });
});

describe('spDaily – תזכורות', () => {
  gmailOnly();
  it('ברירת מחדל (כבוי): לא נשלח ולא מסומן', async () => {
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { exp: day(5), bal: 100 });
    await daily();
    assert.equal(GS().length, 0);
    assert.deepEqual((await pk(a.p)).nt, {});
  });
  it('תפוגה 30 ו-7 ימים ויתרה נמוכה – פעם אחת לכל סף', async () => {
    assert.ok((await modes({ low: 'auto', exp: 'auto' })).ok);
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { exp: day(20) });
    await daily();
    assert.equal(GS().length, 1);
    assert.match(GS()[0].subject, /תוקף/);
    assert.equal((await pk(a.p)).nt.e30, true);
    await daily(); await daily({ now: NOW + 864e5 });
    assert.equal(GS().length, 1, 'e30 פעם אחת בלבד');
    await patch(`b/${A}/spp/${a.p}`, { exp: day(6) });
    await daily({ now: NOW + 3600e3 });
    assert.equal(GS().length, 2);
    assert.equal((await pk(a.p)).nt.e7, true);
    await daily({ now: NOW + 7200e3 });
    assert.equal(GS().length, 2, 'e7 פעם אחת בלבד');
    // יתרה נמוכה (10% ומטה)
    const b = await sell({ cust: { n: 'נמוכה', em: 'low@x.example' } });
    await patch(`b/${A}/spp/${b.p}`, { bal: Math.floor(b.price / 10) });
    await daily({ now: NOW + 8000e3 });
    assert.equal(GS().length, 3);
    assert.match(GS()[2].subject, /להיגמר/);
    assert.equal((await pk(b.p)).nt.low, true);
    await daily({ now: NOW + 9000e3 });
    assert.equal(GS().length, 3);
    assert.equal((await spm()).filter((s) => s.ok).length, 3);
  });
  it('כרטיסייה שנכנסה ישר לחלון 7 הימים – רק e7 (e30 דולג)', async () => {
    await modes({ exp: 'auto' });
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { exp: day(3) });
    await daily();
    assert.equal(GS().length, 1);
    const nt = (await pk(a.p)).nt;
    assert.equal(nt.e7, true); assert.equal(nt.e30, 'skip');
    await daily({ now: NOW + 3600e3 });
    assert.equal(GS().length, 1);
  });
  it('כבוי למצב אחד (low) – לא נשלח; יתרה 0 / פג תוקף – אין תזכורת', async () => {
    await modes({ low: 'off', exp: 'auto' });
    const a = await sell();
    await patch(`b/${A}/spp/${a.p}`, { bal: 1, exp: day(100) });
    const b = await sell({ cust: { n: 'ריקה', em: 'z@x.example' } });
    await patch(`b/${A}/spp/${b.p}`, { bal: 0, exp: day(5) });
    await daily();
    assert.equal(GS().length, 0);
    assert.deepEqual((await pk(a.p)).nt, {});
  });
  it('לקוח noMail / בלי כתובת – לא נשלח ולא מסומן', async () => {
    await modes({ exp: 'auto' });
    const a = await sell({ cust: { n: 'לא לשלוח', em: 'nm@x.example', noMail: true } });
    const b = await sell({ cust: { n: 'בלי מייל', em: '' } });
    for (const x of [a, b]) await patch(`b/${A}/spp/${x.p}`, { exp: day(10) });
    const r = await daily();
    assert.equal(GS().length, 0);
    assert.equal(r[A].none, 2);
    assert.deepEqual((await pk(a.p)).nt, {}); assert.deepEqual((await pk(b.p)).nt, {});
  });
  it('עסק בלי התוספת sp – לא נסרק ולא נשלח', async () => {
    await modes({ exp: 'auto' });
    await put(`b/${OFF}/spp/zz1`, { c: 'zc', t: 'basic', exp: day(5), bal: 100, price: 1000, nt: {} });
    await put(`b/${OFF}/spc/zc`, { n: 'ז', em: 'z@x.example', noMail: false });
    await put(`b/${OFF}/spcfg/main`, { mail: { modes: { exp: 'auto' } } });
    const r = await OPS._core.runAll({ now: NOW });
    assert.ok(!(OFF in r));
    assert.equal(GS().length, 0);
    assert.deepEqual((await get(`b/${OFF}/spp/zz1`)).nt, {});
  });
  it('כשל שליחה בכרטיסייה אחת לא עוצר את הלולאה; הכשל נספר, וניסיון חוזר ביום הבא (עד 3)', async () => {
    await modes({ exp: 'auto' });
    const a = await sell(), b = await sell({ cust: { n: 'שנייה', em: 'two@x.example' } });
    for (const x of [a, b]) await patch(`b/${A}/spp/${x.p}`, { exp: day(10) });
    let first = true;
    // השליחה הראשונה ב-Gmail נכשלת (500 מהדמה), השנייה עוברת
    Object.defineProperty(E.GO.state.mode, '/gmail/v1/users/me/messages/send', { configurable: true, enumerable: true, get() { if (first) { first = false; return 'fail'; } return undefined; } });
    const r = await daily();
    assert.equal(r[A].sent, 1); assert.equal(r[A].fail, 1);
    const ps = [await pk(a.p), await pk(b.p)];
    assert.equal(ps.filter((p) => p.nt.e30 === true).length, 1);
    assert.equal(ps.filter((p) => p.nt.e30F === 1).length, 1);
    const r2 = await daily({ now: NOW + 864e5 });
    assert.equal(r2[A].sent, 1);
    assert.equal((await pk(a.p)).nt.e30 === true && (await pk(b.p)).nt.e30 === true, true);
  });
});

describe('קישור לאזור אישי בתוך המייל (מוצפן)', () => {
  gmailOnly();
  it('הקישור שנוצר ב-spLink מצורף לטיוטה; האסימון לא נשמר בגלוי; ביטול מסיר', async () => {
    const a = await sell();
    const l = await link(a.c);
    const tok = new URL(l.url).searchParams.get('t');
    const h = K.hashOf(tok);
    const doc = await get('splink/' + h);
    assert.ok(doc.box && doc.box.ct, 'עותק מוצפן');
    assert.ok(!JSON.stringify(doc).includes(tok), 'האסימון לא בגלוי');
    const u = await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW });
    assert.equal(u.r.mail.st, 'ask');
    assert.ok(u.r.mail.text.includes(l.url), 'הקישור בטיוטה');
    await modes({ use: 'auto' });
    const u2 = await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW });
    assert.equal(u2.r.mail.st, 'sent');
    assert.ok(String(GS()[GS().length - 1].text).includes(l.url), 'הקישור במייל שנשלח');
    assert.ok(!JSON.stringify(await spm()).includes(tok), 'האסימון לא ביומן המיילים');
    // ביטול
    const v = await link(a.c, 'void');
    assert.ok(v.ok);
    assert.equal((await get('splink/' + h)).box, undefined);
    const u3 = await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW });
    assert.ok(!String(GS()[GS().length - 1].text).includes('spCard'), 'אחרי ביטול – בלי קישור');
    void u3;
  });
  it('התוכן "קישור" כבוי (inc.link=false) – בלי קישור; עסק אחר לא רואה קישור של עסק זה', async () => {
    const a = await sell();
    const l = await link(a.c);
    await scall('spCfgSet', MGR, { mail: { inc: { link: false } } });
    const u = await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW });
    assert.ok(!u.r.mail.text.includes(l.url));
    // לפי bizId: עסק אחר לא מקבל את הקישור של לקוח בעסק זה
    assert.equal(await X.M.linkFor(null, B, a.c), '');
    assert.equal(await X.M.linkFor(null, A, a.c), l.url);
  });
});

describe('spRestore – שחזור מגיבוי (יוצר רק חסרים)', () => {
  const snap = async (biz) => { const o = {}; for (const c of ['spc', 'spp', 'spl']) o[c] = (await coll(`b/${biz}/${c}`)).sort((x, y) => (x.id < y.id ? -1 : 1)); return o; };
  const rows = (arr) => arr.map((x) => { const { id, ...d } = x; return { id, d }; });
  const call = (uid, s, docs) => OPS._core.call.spRestore()({ auth: uid ? { uid, token: {} } : undefined, data: { s, docs } }).then((r) => ({ ok: true, r }), (e) => ({ ok: false, reason: e.details && e.details.reason, code: e.code }));
  it('גיבוי → מחיקה → שחזור = אותם נתונים; שחזור כפול לא מכפיל; עסק אחר לא משתנה', async () => {
    const a = await sell();
    const b = await sell({ cust: { n: 'דוד', em: 'd@x.example' } });
    await scall('spUse', EMP, { p: a.p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, { now: NOW, hook: null });
    await scall('spAdj', MGR, { p: b.p, delta: -500, note: 'תיקון', reqId: rid() }, { now: NOW, hook: null });
    await put(`b/${B}/spc/other`, { n: 'עסק ב', ph: '', em: '', noMail: false });
    await scall('spCfgSet', MGR, { mail: { modes: { use: 'auto' } }, biz: { name: 'דפוס' } });
    await put(`b/${A}/spcfg/main`, Object.assign((await get(`b/${A}/spcfg/main`)), { gm: { addr: 'shop@sp-biz.example', st: 'ok', at: 1, by: 'x' } }));
    const S0 = await snap(A), cfg0 = await get(`b/${A}/spcfg/main`), B0 = await snap(B);
    const bak = { c: rows(S0.spc), p: rows(S0.spp), l: rows(S0.spl), g: { types: cfg0.types, items: cfg0.items, biz: cfg0.biz, mail: cfg0.mail } };
    // מחיקה
    await prep(async (d) => { for (const c of ['spc', 'spp', 'spl']) for (const x of S0[c]) await d.doc(`b/${A}/${c}/${x.id}`).delete(); await d.doc(`b/${A}/spcfg/main`).delete(); });
    for (const [s, docs] of [['spc', bak.c], ['spp', bak.p], ['spl', bak.l], ['cfg', [{ id: 'main', d: bak.g }]]]) {
      const r = await call(MGR, s, docs);
      assert.ok(r.ok, JSON.stringify(r));
      assert.deepEqual([r.r.made, r.r.dup, r.r.bad], [docs.length, 0, 0], s);
    }
    const S1 = await snap(A);
    assert.deepEqual(S1, S0, 'אותם נתונים');
    const cfg1 = await get(`b/${A}/spcfg/main`);
    assert.deepEqual([cfg1.types, cfg1.items, cfg1.biz, cfg1.mail], [cfg0.types, cfg0.items, cfg0.biz, cfg0.mail]);
    assert.equal(cfg1.gm, undefined, 'חיבור Gmail לא משוחזר');
    // שחזור כפול
    for (const [s, docs] of [['spc', bak.c], ['spp', bak.p], ['spl', bak.l], ['cfg', [{ id: 'main', d: bak.g }]]]) {
      const r = await call(MGR, s, docs);
      assert.deepEqual([r.r.made, r.r.dup], [0, docs.length], s);
    }
    assert.deepEqual(await snap(A), S0);
    assert.deepEqual(await snap(B), B0, 'עסק אחר לא השתנה');
  });
  it('לא דורס: רשומה קיימת בענן נשארת כמו שהיא', async () => {
    const a = await sell();
    const cur = await pk(a.p);
    const r = await call(MGR, 'spp', [{ id: a.p, d: Object.assign({}, cur, { bal: 1 }) }]);
    assert.deepEqual([r.r.made, r.r.dup], [0, 1]);
    assert.equal((await pk(a.p)).bal, cur.bal);
  });
  it('אימות: שדה לא מוכר / סוג שגוי / מזהה רע / חסר שדה חובה נספרים bad ולא נכתבים; הרשאות', async () => {
    const good = { n: 'תקין', ph: '', em: '', noMail: false, at: 1 };
    const r = await call(MGR, 'spc', [{ id: 'g1', d: good }, { id: 'g2', d: Object.assign({ evil: 1 }, good) }, { id: 'g3', d: { n: 5 } }, { id: '../x', d: good }, { id: 'g5', d: { ph: '1' } }, { id: 'g1', d: good }]);
    assert.deepEqual([r.r.made, r.r.bad, r.r.dup], [1, 4, 1]);
    assert.ok(await get(`b/${A}/spc/g1`)); assert.equal(await get(`b/${A}/spc/g2`), null);
    assert.equal((await call(EMP, 'spc', [{ id: 'h1', d: good }])).reason, 'not-manager');
    assert.equal((await call(null, 'spc', [{ id: 'h1', d: good }])).ok, false);
    assert.equal((await call(MGR, 'zzz', [{ id: 'h1', d: good }])).reason, 'bad-input');
    assert.equal((await call(MGR, 'spc', [])).reason, 'bad-input');
    assert.equal((await call(MGR, 'spc', new Array(201).fill({ id: 'q', d: good }))).reason, 'bad-input');
    assert.equal((await call(MB, 'spc', [{ id: 'b1', d: good }])).ok, true);
    assert.equal(await get(`b/${A}/spc/b1`), null, 'מנהל עסק ב כותב רק לעסק שלו');
    assert.ok(await get(`b/${B}/spc/b1`));
  });
});
