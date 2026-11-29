'use strict';
// ספיישל פרינט (29.11.2026, שלב 5): spCard (אזור אישי ללקוח, קישור עם אסימון) ו-spLink (ניהול הקישורים, מנהל) – מול אמולטור Firestore.
// הכול רץ בתוך תהליך הבדיקה: spCard דרך _core.handle עם req/res מדומים, spLink ו-sp.js דרך _core.call (כמו sp.test.js).
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const H = require('./helpers');

const A = 'biz-spk', B = 'biz-spk2', OFF = 'biz-spk-off', SUS = 'biz-spk-sus';
const MGR = 'k_mgr', EMP = 'k_emp', MB = 'k_mb', SUPER = 'k_super';
let env, SP, K;
const prep = (fn) => env.withSecurityRulesDisabled((c) => fn(c.firestore()));
async function get(p) { let v = null; await prep(async (d) => { const s = await d.doc(p).get(); v = s.exists ? s.data() : null; }); return v; }
async function put(p, data) { await prep((d) => d.doc(p).set(data)); }
async function upd(p, data) { await prep((d) => d.doc(p).update(data)); }
const req = (uid, data) => ({ auth: uid ? { uid, token: { email: uid + '@x.invalid' } } : undefined, data: data === undefined ? {} : data });
async function call(fn, uid, data, o) {
  const f = fn === 'spLink' ? K.call.spLink(o) : SP.call[fn](Object.assign({ hook: null }, o || {}));
  try { return { ok: true, r: await f(req(uid, data)) }; } catch (e) { return { ok: false, code: e.code, reason: e.details && e.details.reason, msg: e.message }; }
}
let n = 0;
const rid = () => 'req' + Date.now().toString(36) + '_' + (n++);
const tokOf = (url) => new URL(url).searchParams.get('t');

// req/res מדומים ל-handle (כמו Express של Cloud Functions)
let IP = 0;
async function fetchCard(t, o) {
  const q = t == null ? {} : { t };
  const rq = { method: (o && o.method) || 'GET', query: q, ip: (o && o.ip) || '10.0.0.' + (IP++ % 250), headers: {} };
  const out = { status: 0, h: {}, body: '' };
  const res = {
    headersSent: false,
    status(c) { out.status = c; return res; },
    set(k, v) { out.h[String(k).toLowerCase()] = String(v); return res; },
    send(b) { out.body = String(b == null ? '' : b); res.headersSent = true; return res; },
    end(b) { if (b) out.body = String(b); res.headersSent = true; return res; },
  };
  await K.handle(rq, res, o && o.now ? { now: o.now } : undefined);
  return out;
}

async function seed() {
  await env.clearFirestore();
  K.hits.clear();
  await prep(async (d) => {
    const b = d.batch();
    b.set(d.doc('superadmins/' + SUPER), {});
    const biz = (id, sp, status) => b.set(d.doc('b/' + id), { name: 'עסק ' + id, status: status || 'active', dataRoot: 'b', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { sp } });
    biz(A, true); biz(B, true); biz(OFF, true); biz(SUS, true);
    b.set(d.doc(`b/${A}/admins/${MGR}`), { email: 'm@x.example' });
    b.set(d.doc(`b/${A}/staff/${EMP}`), { name: 'דנה', role: 'employee', active: true, perms: { sp: true } });
    b.set(d.doc(`b/${B}/admins/${MB}`), { email: 'mb@x.example' });
    for (const [u, bz, role] of [[MGR, A, 'admin'], [EMP, A, 'worker'], [MB, B, 'admin']]) {
      b.set(d.doc('users/' + u), { bizId: bz, role, active: true, bizStatus: 'active', email: u + '@x.invalid', createdAt: 1 });
    }
    await b.commit();
  });
}
// לקוח + כרטיסייה דרך השרת (sp.js)
async function sell(uid, cust, o) {
  const r = await call('spLoad', uid || MGR, Object.assign({ cust: Object.assign({ n: 'לקוח ' + (n++), ph: '050-7654321', em: 'secret-mail@x.example' }, cust || {}), t: 'basic', reqId: rid() }, o || {}));
  assert.ok(r.ok, JSON.stringify(r));
  return r.r;
}
const print = (p, o, uid) => call('spUse', uid || MGR, Object.assign({ p, size: 'A4', mode: 'c', paper: 'reg', qty: 20, reqId: rid() }, o || {}));
async function link(c, uid, op) { const r = await call('spLink', uid || MGR, { op: op || 'make', c }); assert.ok(r.ok, JSON.stringify(r)); return r.r; }

before(async () => {
  env = await H.getEnv();
  require('../functions/index.js');
  SP = require('../functions/sp.js')._core;
  K = require('../functions/sp-card.js')._core;
});
after(async () => { try { (await H.getEnv()).cleanup(); } catch (e) { /* */ } });
beforeEach(seed);

describe('spCard – אזור אישי (דף ציבורי עם אסימון)', () => {
  it('קישור תקין: דף HTML בעברית RTL עם שם, כרטיסייה, יתרה, תוקף ופעולות; בלי טלפון, אימייל, מחיר, עלות או הערות', async () => {
    const pk = await sell(MGR, { n: 'רונית לוי' });
    assert.ok((await print(pk.p, { note: 'הערה-פנימית-סודית' })).ok);
    const l = await link(pk.c);
    const t = tokOf(l.url);
    assert.match(t, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(Buffer.from(t, 'base64url').length, 32, '32 בתים אקראיים');
    assert.ok(/us-central1.*\/spCard\?t=/.test(l.url), l.url);
    const h = crypto.createHash('sha256').update(t).digest('hex');
    const d = await get('splink/' + h);
    assert.equal(d.biz, A); assert.equal(d.c, pk.c); assert.equal(d.by, MGR);
    assert.ok(!JSON.stringify(d).includes(t), 'האסימון עצמו לא נשמר – רק הגיבוב');
    const r = await fetchCard(t);
    assert.equal(r.status, 200);
    assert.equal(r.h['content-type'], 'text/html; charset=utf-8');
    assert.match(r.h['cache-control'], /no-store/);
    assert.match(r.h['x-robots-tag'], /noindex/);
    assert.equal(r.h['referrer-policy'], 'no-referrer');
    assert.match(r.h['content-security-policy'], /default-src 'none'/);
    assert.ok(!/script-src/.test(r.h['content-security-policy']), 'בלי סקריפטים בכלל');
    assert.match(r.body, /<html lang="he" dir="rtl">/);
    assert.match(r.body, /name="viewport" content="width=device-width,initial-scale=1"/);
    assert.match(r.body, /name="robots" content="noindex,nofollow"/);
    assert.ok(r.body.includes('רונית לוי'));
    assert.ok(r.body.includes('בסיס A4'), 'שם הסוג');
    const bal = (await get(`b/${A}/spp/${pk.p}`)).bal;
    assert.ok(bal < 80000);
    assert.ok(r.body.includes((bal / 100).toLocaleString('he-IL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })), 'היתרה');
    const exp = pk.exp;
    assert.ok(r.body.includes(exp.slice(8, 10) + '/' + exp.slice(5, 7) + '/' + exp.slice(0, 4)), 'התוקף');
    assert.ok(r.body.includes('הדפסה – 20 דפים A4 צבע'));
    assert.ok(r.body.includes('רכישת כרטיסייה'));
    for (const bad of ['050-7654321', '7654321', 'secret-mail', 'הערה-פנימית-סודית', MGR]) assert.ok(!r.body.includes(bad), 'לא מוצג: ' + bad);
    assert.ok(!/<script/i.test(r.body));
    const hd = await fetchCard(t, { method: 'HEAD' });
    assert.equal(hd.status, 200); assert.equal(hd.body, '');
  });

  it('404 אחיד: אסימון שגוי/חסר/פורמט/מבוטל, עסק מושהה, תוספת כבויה, legacy, לקוח שנמחק, עסק לא קיים', async () => {
    const pk = await sell();
    const l1 = await link(pk.c);
    const ok = tokOf(l1.url);
    assert.equal((await fetchCard(ok)).status, 200);
    // מבוטל
    const gone = tokOf((await link(pk.c)).url);
    // יצירת קישורים "מזויפים" ישירות במסד (Admin) לעסקים שנחסמים
    const forge = async (biz, c) => { const x = await K.mkLink({ biz, c, by: 'x' }); return x.token; };
    await put(`b/${OFF}/spc/c1`, { n: 'כבוי', at: 1 });
    await put(`b/${SUS}/spc/c1`, { n: 'מושהה', at: 1 });
    await put(`b/${B}/spc/c1`, { n: 'בסדר', at: 1 });
    const tOff = await forge(OFF, 'c1'), tSus = await forge(SUS, 'c1'), tNoBiz = await forge('biz-none', 'c1'), tB = await forge(B, 'c1');
    await put('b/largpeami', { name: 'ל', status: 'active', dataRoot: 'legacy', schemaVersion: 1, createdAt: 1, createdBy: SUPER, features: { sp: true } });
    await put('spc/c1', { n: 'שורש', at: 1 });
    const tLegacy = await forge('largpeami', 'c1');
    assert.equal((await fetchCard(tB)).status, 200, 'עסק תקין עובד');
    assert.equal((await fetchCard(tOff)).status, 200);
    assert.equal((await fetchCard(tSus)).status, 200);
    await upd('b/' + OFF, { 'features.sp': false });
    await upd('b/' + SUS, { status: 'suspended' });
    await link(pk.c, MGR, 'renew'); // מבטל את ok ואת gone
    const fresh = await link(pk.c);
    const bodies = new Set();
    const wrong = crypto.randomBytes(32).toString('base64url');
    for (const t of [wrong, null, '', 'short', 'a'.repeat(44), '../../etc/passwd', ok, gone, tOff, tSus, tNoBiz, tLegacy]) {
      const r = await fetchCard(t);
      assert.equal(r.status, 404, String(t));
      assert.match(r.h['cache-control'], /no-store/);
      bodies.add(r.body);
    }
    assert.equal((await fetchCard(tokOf(fresh.url))).status, 200, 'הקישור החדש עובד');
    // לקוח שנמחק (מחיקה רכה)
    await upd(`b/${A}/spc/${pk.c}`, { off: true });
    const rDel = await fetchCard(tokOf(fresh.url));
    assert.equal(rDel.status, 404); bodies.add(rDel.body);
    assert.equal(bodies.size, 1, 'אותה תשובה לכל סוג כשל – בלי רמז מה נכשל');
    assert.equal((await fetchCard(tB, { method: 'POST' })).status, 405);
  });

  it('escape: <script> ושאר HTML בשם הלקוח, בשם הסוג ובשם הפריט מוצגים כטקסט', async () => {
    const X = '<script>alert(1)</script>"\'&<img src=x onerror=alert(2)>';
    const pk = await sell(MGR, { n: X });
    // רשומות יומן עם טקסט זדוני (גם אם נכנס בדרך אחרת)
    await put(`b/${A}/spl/zz1`, { p: pk.p, c: pk.c, k: 'use', item: 'it', itemName: '<script>evil()</script>', iq: 2, amt: -100, bal: 1, at: Date.now() + 1000 });
    await upd(`b/${A}/spp/${pk.p}`, { tn: '</style><script>x()</script>' });
    const r = await fetchCard(tokOf((await link(pk.c)).url));
    assert.equal(r.status, 200);
    assert.ok(!/<script/i.test(r.body), 'אין תג script');
    assert.ok(!/<img/i.test(r.body) && !/<\/style><script/i.test(r.body));
    assert.ok(r.body.includes('&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;&lt;img src=x onerror=alert(2)&gt;'));
    assert.ok(r.body.includes('&lt;script&gt;evil()&lt;/script&gt; × 2'));
    assert.equal((r.body.match(/<\/style>/g) || []).length, 1, 'הסגנון לא נשבר');
  });

  it('אין דליפה בין לקוחות ובין עסקים: כל דף רק עם הנתונים של הלקוח שלו; העברת כרטיסייה מעבירה אותה', async () => {
    const p1 = await sell(MGR, { n: 'לקוח-אחד' });
    const p2 = await sell(MGR, { n: 'לקוח-שתיים' }, { t: 'inst' });
    assert.ok((await print(p2.p, { qty: 33 })).ok);
    const pb = await sell(MB, { n: 'לקוח-עסק-אחר' });
    const t1 = tokOf((await link(p1.c)).url), t2 = tokOf((await link(p2.c)).url);
    const r1 = await fetchCard(t1), r2 = await fetchCard(t2);
    assert.ok(r1.body.includes('לקוח-אחד') && !r1.body.includes('לקוח-שתיים') && !r1.body.includes('לקוח-עסק-אחר'));
    assert.ok(!r1.body.includes('33 דפים') && r2.body.includes('33 דפים'));
    assert.ok(!r1.body.includes('מוסדית A4') && r2.body.includes('מוסדית A4'), r2.body);
    // מנהל של עסק אחר לא יכול לייצר קישור ללקוח של A (הלקוח לא קיים אצלו) או לבחור עסק A
    assert.equal((await call('spLink', MB, { op: 'make', c: p1.c })).reason, 'no-cust');
    assert.equal((await call('spLink', MB, { op: 'make', c: p1.c, bizId: A })).reason, 'foreign-biz');
    // קישור "מזויף" שמצביע על עסק B עם מזהה לקוח של A – 404 (חיפוש רק בתוך העסק של הקישור)
    assert.equal((await fetchCard((await K.mkLink({ biz: B, c: p1.c, by: 'x' })).token)).status, 404);
    assert.equal((await fetchCard((await K.mkLink({ biz: B, c: pb.c, by: 'x' })).token)).status, 200);
    // העברת הכרטיסייה של לקוח 2 ללקוח 1
    assert.ok((await call('spAdj', MGR, { p: p2.p, to: p1.c, note: 'העברה', reqId: rid() })).ok);
    const a1 = await fetchCard(t1), a2 = await fetchCard(t2);
    assert.ok(a1.body.includes('מוסדית A4') && a1.body.includes('הכרטיסייה הועברה אליך'));
    const packsOf = (b) => b.split('<h2>פעולות אחרונות</h2>')[0];
    assert.ok(packsOf(a1.body).includes('מוסדית A4'));
    assert.ok(!packsOf(a2.body).includes('מוסדית A4') && a2.body.includes('אין כרטיסיות פעילות'), 'הלקוח הקודם כבר לא רואה את הכרטיסייה (רק את ההיסטוריה של עצמו)');
    assert.ok(!a1.body.includes('33 דפים'), 'הלקוח החדש לא רואה את ההדפסות של הקודם');
  });

  it('רק כרטיסיות פעילות; 20 הפעולות האחרונות בלבד, מהחדשה לישנה; הגבלת קצב', async () => {
    const pk = await sell();
    await put(`b/${A}/spp/old1`, { c: pk.c, t: 'basic', tn: 'ישנה-שפגה', start: '2019-01-01', exp: '2020-01-01', price: 1000, bal: 500, pay: 1, nt: {}, at: 1, by: MGR });
    await put(`b/${A}/spp/emp1`, { c: pk.c, t: 'basic', tn: 'ריקה-שאזלה', start: '2026-01-01', exp: '2031-01-01', price: 1000, bal: 0, pay: 1, nt: {}, at: 1, by: MGR });
    const base = Date.now();
    for (let i = 1; i <= 25; i++) await put(`b/${A}/spl/q${String(i).padStart(2, '0')}`, { p: pk.p, c: pk.c, k: 'use', size: 'A3', mode: 'b', paper: 'reg', qty: 100 + i, amt: -1, bal: 1, at: base + i * 1000 });
    const t = tokOf((await link(pk.c)).url);
    const r = await fetchCard(t);
    assert.ok(!r.body.includes('ישנה-שפגה') && !r.body.includes('ריקה-שאזלה'));
    assert.ok(r.body.includes('בסיס A4'));
    const qs = [...r.body.matchAll(/הדפסה – (\d+) דפים A3/g)].map((m) => +m[1]);
    assert.deepEqual(qs, [125, 124, 123, 122, 121, 120, 119, 118, 117, 116, 115, 114, 113, 112, 111, 110, 109, 108, 107, 106]);
    assert.ok(!r.body.includes('רכישת כרטיסייה'), 'הרכישה (הישנה ביותר) מחוץ ל-20');
    // הגבלת קצב: 30 בקשות לדקה לכל IP
    K.hits.clear();
    const now = Date.now();
    for (let i = 0; i < 30; i++) assert.equal((await fetchCard('bad', { ip: '9.9.9.9', now })).status, 404);
    assert.equal((await fetchCard(t, { ip: '9.9.9.9', now })).status, 429);
    assert.equal((await fetchCard(t, { ip: '9.9.9.8', now })).status, 200, 'IP אחר לא מושפע');
    assert.equal((await fetchCard(t, { ip: '9.9.9.9', now: now + 61000 })).status, 200, 'אחרי דקה – שוב מותר');
  });
});

describe('spLink – יצירה / חידוש / ביטול / מצב (מנהל בלבד)', () => {
  it('הרשאות: עובד עם sp – יוצר ובודק קישור, לא מחדש ולא מבטל; אורח נחסם; קלט לא תקין נדחה', async () => {
    const pk = await sell();
    const em = await call('spLink', EMP, { op: 'make', c: pk.c });
    assert.ok(em.ok, JSON.stringify(em));
    assert.ok((await call('spLink', EMP, { op: 'status', c: pk.c })).ok);
    assert.equal((await call('spLink', EMP, { op: 'renew', c: pk.c })).reason, 'not-manager');
    assert.equal((await call('spLink', EMP, { op: 'void', c: pk.c })).reason, 'not-manager');
    assert.equal((await call('spLink', null, { op: 'make', c: pk.c })).code, 'unauthenticated');
    assert.equal((await call('spLink', MGR, { op: 'x', c: pk.c })).reason, 'bad-op');
    assert.equal((await call('spLink', MGR, { op: 'make', c: '../x' })).reason, 'bad-id');
    assert.equal((await call('spLink', MGR, { op: 'make', c: pk.c, extra: 1 })).reason, 'bad-input');
    assert.equal((await call('spLink', MGR, { op: 'make', c: 'nobody' })).reason, 'no-cust');
    const s = await call('spLink', SUPER, { op: 'make', c: pk.c, bizId: A });
    assert.ok(s.ok, 'מנהל־על בוחר עסק');
  });
  it('make מוסיף; renew מבטל הכול ויוצר אחד; void מבטל הכול; status סופר', async () => {
    const pk = await sell();
    assert.deepEqual((await link(pk.c, MGR, 'status')), { ok: true, n: 0, at: 0 });
    const a = await link(pk.c), b = await link(pk.c);
    assert.equal(b.n, 2);
    assert.equal((await link(pk.c, MGR, 'status')).n, 2);
    assert.equal((await fetchCard(tokOf(a.url))).status, 200);
    const c = await link(pk.c, MGR, 'renew');
    assert.equal(c.n, 1);
    assert.equal((await fetchCard(tokOf(a.url))).status, 404);
    assert.equal((await fetchCard(tokOf(b.url))).status, 404);
    assert.equal((await fetchCard(tokOf(c.url))).status, 200);
    const v = await link(pk.c, MGR, 'void');
    assert.deepEqual(v, { ok: true, n: 0, voided: 1 });
    assert.equal((await fetchCard(tokOf(c.url))).status, 404);
    const st = await link(pk.c, MGR, 'status');
    assert.equal(st.n, 0);
    // תשובת spLink לא חושפת שדות פנימיים
    assert.deepEqual(Object.keys(c).sort(), ['n', 'ok', 'url']);
  });
});

describe('spCard – מסך 360px (בדיקה סטטית של הדף)', () => {
  it('viewport, רוחב מקסימלי, גלישה של שורות, בלי רוחב קבוע', () => {
    const html = K.page({ n: 'א'.repeat(80), bizName: 'ספיישל פרינט', today: '2026-11-29',
      packs: [{ tn: 'בסיס A4', bal: 12345, exp: '2027-01-01', days: 33, st: ['לתשומת לב', 'warn'] }],
      logs: [{ at: Date.now(), w: 'הדפסה – 20 דפים A4 צבע', bal: 12345 }] });
    assert.match(html, /width=device-width/);
    assert.match(html, /max-width:640px/);
    assert.match(html, /flex-wrap:wrap/);
    assert.ok(!/[^-]width:\s*\d{3,}px/.test(html), 'אין רוחב קבוע גדול');
  });
});
