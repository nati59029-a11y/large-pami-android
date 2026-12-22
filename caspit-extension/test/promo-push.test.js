'use strict';
// 0.1.31 – העברת מבצעים חדשים לכספית (כתיבה): התוסף ב-Chromium, כספית המדומה במצב agW=1 ושרת cxBot מדומה.
// בודק: מילוי ושמירה (שם, סוג 1, קנה / פריטים ב-, סוג הנחה, פריטים בהתאמה מדויקת, תאריכים) ואימות N→N+1; שם קיים → לא נוצר;
// פריט לא מזוהה / כפול → לא נשמר; אי-התאמה → יציאה בלי שמירה; POST לפני השמירה / שמירה כפולה / שמירה שלא קרתה / POST נוסף → אזעקה ועצירה;
// קריסה בין השמירה לסימון → בריצה הבאה מזוהה בשם, בלי מבצע שני; עד 3 בריצה; אף פעם "בחר הכל" / "הפוך בחירה" / עריכה / מחיקה / שכפול.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const fake = require('./fixtures/fake-cxbot.js');

const TOKEN = 'testbiz1.' + 'Q'.repeat(43);
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures/caspit/index.html'));
let ctx, srv, sw, tmp, ext, page;
const posts = [];

async function caspitRoute(route) {
  const rq = route.request(), u = new URL(rq.url()), p = u.pathname;
  if (p === '/bo' || p === '/bo/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
  if (rq.method() !== 'GET') posts.push(rq.method() + ' ' + p);
  if (p === '/bo/promotions' && rq.method() === 'POST' && u.searchParams.get('slow')) await new Promise((r) => setTimeout(r, 3000));
  if (/^\/bo\/promotions(\/\d+)?$/.test(p) && rq.method() === 'POST') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ id: 900 + posts.length }) });
  if (p.startsWith('/bo/')) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<html><body>POS</body></html>' });
}
const store = () => sw.evaluate(() => chrome.storage.local.get(null));
const ls = (o) => page.evaluate((x) => { for (const k of ['agWRows', 'agWSaved', 'agWFail', 'agWSaveN', 'agWAddOpen', 'agWSel', 'attHits', 'agWCodeCol', 'agWNoId']) localStorage.removeItem(k); localStorage.setItem('auth', '1'); localStorage.setItem('agW', '1'); for (const [k, v] of Object.entries(x || {})) localStorage.setItem(k, v); }, o || {});
const lsGet = () => page.evaluate(() => ({ rows: JSON.parse(localStorage.getItem('agWRows') || 'null'), saved: JSON.parse(localStorage.getItem('agWSaved') || '[]'), hits: localStorage.getItem('attHits') || '' }));
const today = new Date(), pad = (n) => String(n).padStart(2, '0');
const dmy = (d) => pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear();
const T0 = dmy(today), T1 = dmy(new Date(today.getFullYear() + 1, today.getMonth(), today.getDate()));
const later = new Date(today.getFullYear(), today.getMonth() + 2, 15), TL = dmy(later);
const P1 = { id: 'pA', n: 'קולה 2 ב-12', k: 'nForX', buy: 2, val: 12, dt: 'ש"ח', from: T0, to: T1, items: ['101'] };
const P2 = { id: 'pB', n: 'במבה 10% הנחה', k: 'pct', buy: 1, val: 10, dt: 'אחוז הנחה', from: T0, to: TL, items: ['102', '103'] };
const P3 = { id: 'pC', n: 'חולצות', k: 'fixed', buy: 1, val: 29.9, dt: 'ש"ח', from: T0, to: T1, items: ['555'] }; // קוד כפול בקטלוג → ידני
const P4 = { id: 'pD', n: 'ביסלי ב-5', k: 'fixed', buy: 1, val: 5, dt: 'ש"ח', from: T0, to: T1, items: ['103'] };
const P5 = { id: 'pE', n: 'חלב ב-4', k: 'fixed', buy: 1, val: 4, dt: 'ש"ח', from: T0, to: T1, items: ['104'] };
const BAD = /agw-(all|inv|none|edit|del|copy|file|new-click|item-del|pick-cancel)/;
async function push(pq, o) {
  Object.assign(srv, { pq, pm: (o && o.pm) || {}, markFail: (o && o.markFail) || null, pqMan: (o && o.man) || [] });
  if (!(o && o.keepHalt)) { srv.pauto = null; await sw.evaluate(() => chrome.storage.local.remove('promoHalt')); } // סבב בדיקה 1: אחרי אזעקה הכול עצור – כל בדיקה מתחילה "אחרי הפעלה מחדש"
  posts.length = 0;
  const ids = (o && o.ids) || pq.map((x) => x.id); // תיקון בודק 6: בדיוק מה שאושר בחלון
  const r = await sw.evaluate((i) => self.__cxTest.promoPush(i), ids);
  const s = await store();
  return Object.assign(s.promoSt, { r });
}

test.before(async () => {
  srv = await fake.start({ token: TOKEN, days: [] });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cxpp-'));
  ext = path.join(tmp, 'ext');
  execFileSync(process.execPath, [path.join(__dirname, '../build.js'), '--backend', 'local', '--api', `http://127.0.0.1:${srv.port}/cxBot`, '--out', ext], { stdio: 'pipe' });
  const f = path.join(ext, 'selectors.json'), j = JSON.parse(fs.readFileSync(f, 'utf8'));
  j.branch.switch.ms = 8000; j.branch.switch.settle = 800; j.branch.switch.reloadMs = 6000; j.branch.switch.commitMs = 3000;
  fs.writeFileSync(f, JSON.stringify(j));
  ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP caspit.valu.co.il 127.0.0.1', '--no-proxy-server'] });
  await ctx.route(/^https?:\/\/(?!(127\.0\.0\.1|localhost|caspit\.valu\.co\.il)[:/])/, (r) => r.abort()); // סבב בדיקה 1: בלי שום רשת אמיתית (כספית – רק המדומה; השרת – 127.0.0.1)
  await ctx.route('https://caspit.valu.co.il/**', caspitRoute);
  sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(async (t) => { await chrome.storage.local.set({ token: t, biz: { name: 'עסק בדיקה' } }); await chrome.alarms.clearAll(); }, TOKEN);
  page = await ctx.newPage();
  await page.goto('https://caspit.valu.co.il/bo#/');
  await ls();
});
test.after(async () => { if (ctx) await ctx.close(); if (srv) await srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('0.1.31 הצלחה: שני מבצעים נשמרו – ערכים מלאים ומאומתים, פריטים בהתאמה מדויקת, N→N+1, סימון p ואז d; בלי לחיצות אסורות; POST אחד לכל מבצע', async () => {
  await ls();
  const st = await push([P1, P2]);
  assert.equal(st.st, 'ok', JSON.stringify(st));
  assert.deepEqual(st.recs.map((r) => [r.id, r.st, r.before, r.after]), [['pA', 'ok', 5, 6], ['pB', 'ok', 6, 7]], JSON.stringify(st.recs));
  const L = await lsGet();
  assert.deepEqual(L.saved.map((x) => [x.name, x.ty, x.buy, x.val, x.disc, x.multi, x.each, x.from, x.to, x.items.join(','), x.ext, x.act]),
    [[P1.n, 1, '2', '12', 'ש"ח', true, false, T0, T1, '101', '', true], [P2.n, 1, '1', '10', 'אחוז הנחה', true, false, T0, TL, '102,103', '', true]]);
  assert.deepEqual(L.rows.slice(-2).map((r) => r[1]), [P1.n, P2.n]);
  assert.deepEqual(posts, ['POST /bo/promotions', 'POST /bo/promotions']);
  assert.deepEqual(srv.pm, { pA: 'd', pB: 'd' });
  const marks = srv.ops('promoMark').map((c) => c.id + ':' + c.st);
  assert.deepEqual(marks.slice(-4), ['pA:p', 'pA:d', 'pB:p', 'pB:d']);
  assert.ok(!BAD.test(L.hits), L.hits);
  const rp = srv.ops('report').at(-1);
  assert.deepEqual([rp.kind, rp.st, rp.n.ok], ['promo', 'ok', 2]);
  // 0.1.58 (שלב 3): d עם מזהה המבצע בכספית – עמודת "מזהה" בשורה שנמצאה בשם אחרי השמירה
  const xid = (n) => String(L.rows.find((r) => r[1] === n)[0]);
  assert.deepEqual(srv.ops('promoMark').filter((m) => m.st === 'd' && m.run === st.run).map((m) => [m.id, m.xid]), [['pA', xid(P1.n)], ['pB', xid(P2.n)]]);
  assert.deepEqual(st.recs.map((r) => r.xid), [xid(P1.n), xid(P2.n)]);
  assert.ok(srv.ops('promoMark').filter((m) => m.st === 'p').every((m) => m.xid === undefined), 'xid רק עם d');
  // ריצה שנייה: הכול כבר הועבר → אין מה לעשות, בלי שום בקשה לכספית
  const s2 = await push([P1, P2], { pm: { pA: 'd', pB: 'd' } });
  assert.equal(s2.st, 'none'); assert.deepEqual(posts, []);
});

test('0.1.31 שם שכבר קיים בכספית → לא נוצר (exists); פריט עם קוד כפול → לא נשמר (item), יציאה בלי שמירה והמספר לא השתנה; ממשיכים למבצע הבא', async () => {
  await ls();
  const st = await push([Object.assign({}, P4, { n: 'במבה 3 ב-10' }), P3, P5]);
  assert.equal(st.st, 'ok', JSON.stringify(st));
  assert.deepEqual(st.recs.map((r) => r.st), ['exists', 'item', 'ok'], JSON.stringify(st.recs));
  assert.deepEqual(st.recs[1].miss, [{ c: '555', n: 2 }]);
  assert.equal(st.recs[1].after, 6 - 1);
  const L = await lsGet();
  assert.deepEqual(L.saved.map((x) => x.name), [P5.n]);
  assert.deepEqual(posts, ['POST /bo/promotions']);
  assert.deepEqual(srv.pm, { pE: 'd' }, 'רק המבצע שנשמר סומן');
  assert.ok(!BAD.test(L.hits), L.hits);
});

test('0.1.32 בלי מגבלת מספר בלחיצה: 5 ממתינים → כל ה-5 נשמרים (היה עד 3); promoQ max = כל התור', async () => {
  await ls();
  const st = await push([P1, P2, P4, P5, Object.assign({}, P1, { id: 'pF', n: 'עוד קולה' })]);
  assert.equal(st.st, 'ok', JSON.stringify(st));
  assert.equal(st.recs.length, 5); assert.equal(st.more, 0); assert.ok(!st.left);
  assert.equal(srv.ops('promoQ').at(-1).max, 300);
  assert.equal((await lsGet()).rows.length, 10);
});

test('0.1.31 אי-התאמה לפני השמירה ("כל פריט בנפרד" מסומן) → לא נשמר, בלי סימון בשרת, יציאה בלי שמירה', async () => {
  await ls({ agWFail: 'eachOn' });
  const st = await push([P1]);
  assert.equal(st.st, 'ok', JSON.stringify(st));
  assert.deepEqual([st.recs[0].st, st.recs[0].err, st.recs[0].bad, st.recs[0].leave], ['form', 'verify', ['each'], 'nav']);
  assert.deepEqual((await lsGet()).saved, []); assert.deepEqual(posts, []); assert.deepEqual(srv.pm, {});
});

test('0.1.31 הבחירה בחלון לא נשמרת בין חיפושים → pick-count, לא נשמר', async () => {
  await ls({ agWFail: 'pickLost' });
  const st = await push([P2]);
  assert.deepEqual([st.recs[0].st, st.recs[0].err], ['form', 'pick-count'], JSON.stringify(st.recs));
  assert.deepEqual((await lsGet()).saved, []); assert.deepEqual(srv.pm, {});
});

test('0.1.31 אזעקה: POST כבר בבחירת הסוג → לא נלחץ "שמור מבצע", עצירה, rep.ok=false (report alarm), המבצע הבא לא מטופל', async () => {
  await ls({ agWFail: 'typePost' });
  const st = await push([P1, P2]);
  assert.equal(st.st, 'alarm', JSON.stringify(st)); assert.equal(st.code, 'promo-push-alarm');
  assert.equal(st.recs.length, 1);
  assert.deepEqual((await lsGet()).saved, []); assert.deepEqual(srv.pm, {});
  assert.equal(srv.ops('report').at(-1).st, 'alarm');
});

for (const [mode, why] of [['noSave', 'השמירה לא קרתה (N נשאר)'], ['dblSave', 'נוספו שתי שורות (N+2)']]) {
  test('0.1.31 אזעקה אחרי השמירה: ' + why + ' → עצירה, הרישום p נשאר (לא יוצרים שוב), המבצע הבא לא מטופל', async () => {
    await ls({ agWFail: mode });
    const st = await push([P1, P2]);
    assert.equal(st.st, 'alarm', JSON.stringify(st));
    assert.equal(st.recs.length, 1); assert.equal(srv.pm.pA, 'p'); assert.equal(srv.pm.pB, undefined);
    // הריצה הבאה: רישום p → רק חיפוש בשם; ב-noSave לא נמצא → ידני (לא יוצרים)
    if (mode === 'noSave') {
      await ls();
      const s2 = await push([P1], { pm: { pA: 'p' } });
      assert.deepEqual(s2.recs.map((r) => r.st), ['unsure']); assert.deepEqual((await lsGet()).saved, []);
      assert.equal(srv.pm.pA, 'm', 'לא נמצא בשם → טיפול ידני (m), לא נבדק שוב בכל ריצה');
      assert.deepEqual(srv.ops('promoMark').at(-1), Object.assign({}, srv.ops('promoMark').at(-1), { id: 'pA', st: 'm', rc: true }));
    }
  });
}

test('0.1.31 POST נוסף בזמן השמירה → המבצע נשמר ואומת (d), ואז אזעקה ועצירה', async () => {
  await ls({ agWFail: 'extraPost' });
  const st = await push([P1, P2]);
  assert.equal(st.st, 'alarm', JSON.stringify(st));
  assert.deepEqual([st.recs.length, st.recs[0].st, st.recs[0].netAlarm], [1, 'ok', true]);
  assert.equal(srv.pm.pA, 'd');
});

test('0.1.31 שמירה איטית (תשובת השרת לשמירה אחרי 3 שניות) → ממתינים ל-N+1, בלי אזעקה', async () => {
  await ls({ agWFail: 'slowSave' });
  const st = await push([P1]);
  assert.equal(st.st, 'ok', JSON.stringify(st)); assert.equal(st.recs[0].st, 'ok');
});

test('0.1.31 קריסה בין השמירה לסימון (הסימון d נכשל) → עוצרים; בריצה הבאה המבצע מזוהה בשם ומסומן (rec) – בלי מבצע שני', async () => {
  await ls();
  const st = await push([P1, P2], { markFail: 'd' });
  assert.equal(st.st, 'fail', JSON.stringify(st)); assert.equal(st.code, 'promo-mark');
  assert.equal(srv.pm.pA, 'p');
  const s2 = await push([P1, P2], { pm: { pA: 'p' } });
  assert.equal(s2.st, 'ok', JSON.stringify(s2));
  assert.deepEqual(s2.recs.map((r) => r.st), ['rec', 'ok']);
  const L = await lsGet();
  assert.deepEqual(L.saved.map((x) => x.name), [P1.n, P2.n], 'קולה נשמרה פעם אחת בלבד');
  assert.equal(L.rows.filter((r) => r[1] === P1.n).length, 1);
  assert.deepEqual(srv.pm, { pA: 'd', pB: 'd' });
  assert.deepEqual(srv.ops('promoMark').filter((m) => m.st === 'd' && m.run === s2.run).map((m) => [m.id, !!m.rc, /^\d+$/.test(m.xid || '')]), [['pA', true, true], ['pB', false, true]], '0.1.58: גם בזיהוי אחרי קריסה – עם xid');
});

test('0.1.58 promoMark d בלי xid לא נכשל: שרת ישן שלא מכיר xid (bad-field) → אותו סימון בלי xid; ברשימה אין עמודת "מזהה" → d בלי xid', async () => {
  await ls();
  srv.markNoXid = true;
  try {
    const st = await push([P1]);
    assert.equal(st.st, 'ok', JSON.stringify(st));
    const d = srv.ops('promoMark').filter((m) => m.st === 'd' && m.run === st.run);
    assert.deepEqual(d.map((m) => [m.id, typeof m.xid]), [['pA', 'string'], ['pA', 'undefined']], 'ניסיון עם xid, ואז בלעדיו');
    assert.equal(srv.pm.pA, 'd');
  } finally { srv.markNoXid = false; }
  await ls({ agWNoId: '1' });
  try {
    const st = await push([P2]);
    assert.equal(st.st, 'ok', JSON.stringify(st));
    const d = srv.ops('promoMark').filter((m) => m.st === 'd' && m.run === st.run);
    assert.deepEqual(d.map((m) => [m.id, m.xid]), [['pB', undefined]]);
    assert.equal(st.recs[0].xid, undefined);
  } finally { await page.evaluate(() => localStorage.removeItem('agWNoId')); }
});

test('0.1.31 רישום בשרת נדחה (ריצה אחרת כבר רשמה) → לא לוחצים "שמור מבצע", יציאה בלי שמירה; רישום x (שוחרר) – מותר לרשום שוב', async () => {
  await ls();
  srv.claimRefuse = true;
  const st = await push([P1]);
  srv.claimRefuse = false;
  assert.deepEqual([st.recs[0].st, st.recs[0].err, st.recs[0].leave], ['claimed', 'promo-claimed', 'nav'], JSON.stringify(st.recs));
  assert.deepEqual((await lsGet()).saved, []); assert.deepEqual(posts, []);
  const s2 = await push([P1], { pm: { pA: 'x' } });
  assert.equal(s2.recs[0].st, 'ok');
});

test('0.1.31 חלון התוסף: כפתור "העברת מבצעים לכספית" → confirm עם המספר; ביטול → לא רץ; שורת המצב', async () => {
  await ls();
  Object.assign(srv, { pq: [P1], pm: {}, pqMan: [{ id: 'z', n: 'x', why: 'cats' }] });
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  let dlg = null;
  pop.once('dialog', async (d) => { dlg = d.message(); await d.dismiss(); });
  await pop.click('#ppush');
  await pop.waitForFunction(() => !document.getElementById('ppush').disabled);
  assert.match(dlg, /להעביר לכספית 1 מבצעים/); assert.match(dlg, /1 מבצעים דורשים טיפול ידני/);
  assert.deepEqual((await lsGet()).saved, []);
  assert.match(await pop.textContent('#promo'), /הסתיים|אזעקה|נכשל|אין|רץ/);
  await pop.close();
});

// ---------- תיקוני בודק סבב 1 ----------
test('תיקון 6: רק המבצעים שאושרו (ids) – promoQ מקבל ids, ומבצע אחר לא מטופל; בלי ids → לא רץ בכלל', async () => {
  await ls();
  const st = await push([P1, P2], { ids: ['pB'] });
  assert.equal(st.st, 'ok', JSON.stringify(st));
  assert.deepEqual(st.recs.map((r) => r.id), ['pB']);
  assert.deepEqual(srv.ops('promoQ').at(-1).ids, ['pB']);
  assert.deepEqual((await lsGet()).saved.map((x) => x.name), [P2.n]);
  const n0 = srv.ops('promoQ').length;
  for (const bad of [undefined, [], ['pA', 'pA'], ['a b']]) assert.deepEqual(await sw.evaluate((i) => self.__cxTest.promoPush(i), bad), { ok: false, code: 'promo-ids' });
  assert.equal(srv.ops('promoQ').length, n0, 'בלי רשימה תקינה – אפילו לא פונים לשרת');
});

test('תיקון 5: השמירה נשלחת ל-/bo/promotions/77 (עדכון מבצע קיים) → לא "בקשת שמירה מותרת" → אזעקה ועצירה', async () => {
  await ls({ agWFail: 'putSave' });
  const st = await push([P1, P2]);
  assert.equal(st.st, 'alarm', JSON.stringify(st));
  assert.deepEqual([st.recs.length, st.recs[0].netAlarm, st.recs[0].save], [1, true, ['POST /bo/promotions/{id} 200']], JSON.stringify(st.recs));
  assert.equal(srv.ops('report').at(-1).st, 'alarm');
});

test('תיקון 2: אחרי "שמור מבצע" כספית עוברת אל מחוץ ל-/bo (wrong-page) → אזעקה (לא fail), עצירה, report alarm, הרישום p נשאר', async () => {
  await ls({ agWFail: 'leaveBo' });
  try {
    const st = await push([P1, P2]);
    assert.equal(st.st, 'alarm', JSON.stringify(st)); assert.equal(st.code, 'promo-push-alarm');
    assert.deepEqual([st.recs.length, st.recs[0].st, st.recs[0].err, st.recs[0].leave], [1, 'alarm', 'wrong-page', 'wrong'], JSON.stringify(st.recs));
    assert.equal(srv.pm.pA, 'p', 'לא משחררים אחרי לחיצה – לא ייווצר שוב');
    assert.equal(srv.ops('report').at(-1).st, 'alarm');
  } finally { await page.goto('https://caspit.valu.co.il/bo#/'); }
});

test('תיקון 4: רישום p שנשאר לא נספר במגבלה – בדיקה בשם (לא נמצא → m) ועוד 3 מבצעים חדשים באותה ריצה', async () => {
  await ls();
  const st = await push([P1, P2, P4, P5], { pm: { pA: 'p' } });
  assert.equal(st.st, 'ok', JSON.stringify(st));
  assert.deepEqual(st.recs.map((r) => r.id + ':' + r.st), ['pA:unsure', 'pB:ok', 'pD:ok', 'pE:ok']);
  assert.deepEqual(srv.pm, { pA: 'm', pB: 'd', pD: 'd', pE: 'd' });
  assert.deepEqual((await lsGet()).saved.map((x) => x.name), [P2.n, P4.n, P5.n]);
});

test('הערה א\': בטבלת הטופס יש עמודת "קוד פריט" → הקודים נבדקים (פריט אחר באותו מספר → לא נשמר); הקודים הנכונים → נשמר', async () => {
  await ls({ agWCodeCol: '1', agWFail: 'wrongItem' });
  const st = await push([P1]);
  assert.deepEqual([st.recs[0].st, st.recs[0].err, st.recs[0].bad], ['form', 'verify', ['items']], JSON.stringify(st.recs));
  assert.deepEqual((await lsGet()).saved, []); assert.deepEqual(srv.pm, {});
  await ls({ agWCodeCol: '1' });
  const s2 = await push([P2]);
  assert.equal(s2.recs[0].st, 'ok', JSON.stringify(s2.recs));
});

test('תיקון 6 בחלון: האישור מעביר את רשימת המבצעים שהוצגה – מבצע שנוסף בין הבדיקה לאישור לא מועבר', async () => {
  await ls();
  Object.assign(srv, { pq: [P1], pm: {}, pqMan: [{ id: 'o1', n: 'ישן', why: 'old', r: 'מבצע ישן – להוסיף בכספית ידנית אם צריך' }] });
  const run0 = ((await store()).promoSt || {}).run;
  const pop = await ctx.newPage();
  await pop.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`);
  let dlg = null;
  pop.once('dialog', async (d) => { dlg = d.message(); srv.pq = [P2, P1]; await d.accept(); }); // נוסף אחרי שהחלון הוצג
  await pop.click('#ppush');
  await pop.waitForFunction(() => /התחילה|נכשל|לא/.test(document.getElementById('msg') ? document.getElementById('msg').textContent : document.body.textContent));
  assert.match(dlg, /קולה 2 ב-12/); assert.doesNotMatch(dlg, /במבה/); assert.match(dlg, /מבצע ישן – להוסיף בכספית ידנית אם צריך/);
  for (let i = 0; i < 240; i++) { const s0 = await store(); if (s0.promoSt && s0.promoSt.run !== run0 && s0.promoSt.st !== 'run' && s0.promoSt.end) break; await new Promise((r) => setTimeout(r, 500)); }
  const s1 = (await store()).promoSt;
  assert.deepEqual(srv.ops('promoQ').at(-1).ids, ['pA']);
  assert.deepEqual(s1.recs.map((r) => r.id), ['pA'], JSON.stringify(s1));
  assert.deepEqual((await lsGet()).saved.map((x) => x.name), [P1.n]);
  await pop.close();
});

// ---------- 0.1.32: העברה אוטומטית בריצה של כל 30 דקות (promoTick) ----------
const DY = require('../src/lib/days.js');
const W0 = (() => { for (let i = 1; i < 15; i++) { const day = DY.addDays(DY.dayStr(Date.now(), 'Asia/Jerusalem'), i); if (!DY.restDay(day) && !DY.restDay(DY.addDays(day, 1))) return DY.zonedToUtc(day, '08:00', 'Asia/Jerusalem'); } return null; })();
let slotN = 0;
const nextW = () => W0 + (slotN++) * 30 * 60e3; // חצי שעה חדשה בכל קריאה (08:00…22:30)
const tickA = (now, budgetMs) => sw.evaluate((o) => self.__cxTest.promoTick(o), { now, budgetMs: budgetMs == null ? 30 * 60e3 : budgetMs });
async function auto(pq, o) {
  Object.assign(srv, { pq, pm: (o && o.pm) || {}, markFail: null, pqMan: (o && o.man) || [] });
  if (!(o && o.keepAuto)) { srv.pauto = { on: true, en: true, off: null, onAt: null, clr: [] }; await sw.evaluate(() => chrome.storage.local.remove('promoHalt')); }
  posts.length = 0;
  const r = await tickA(nextW(), o && o.budgetMs);
  const s0 = await store();
  return { r, st: s0.promoSt, as: s0.promoAutoSt, halt: s0.promoHalt };
}
const P6 = Object.assign({}, P2, { id: 'pG', n: 'שוקו 3 ב-10', items: ['101'] });

test('0.1.32 אוטומטי: בחצי שעה – כל המבצעים (5, בלי מגבלה), בלי ids, p עם auto, report auto; אותה חצי שעה / לפני 07:00 / שבת → לא רץ', async () => {
  await ls();
  await sw.evaluate(() => chrome.storage.local.remove(['promoHalt', 'promoAutoSt']));
  const nq = srv.ops('promoQ').length;
  const a = await auto([P1, P2, P4, P5, P6]);
  assert.equal(a.st.st, 'ok', JSON.stringify(a.st));
  assert.equal(a.st.auto, true); assert.equal(a.st.recs.length, 5); assert.ok(a.st.recs.every((r) => r.st === 'ok'), JSON.stringify(a.st.recs));
  const q = srv.ops('promoQ').slice(nq);
  assert.deepEqual(q.map((c) => [c.auto, c.max, c.ids]), [[true, 300, undefined]], 'שאלה אחת, כל התור, בלי ids');
  assert.ok(srv.ops('promoMark').filter((c) => c.st === 'p').slice(-5).every((c) => c.auto === true && /^a/.test(c.run)));
  assert.ok(srv.ops('promoMark').filter((c) => c.st === 'd').slice(-5).every((c) => c.auto === undefined));
  const rp = srv.ops('report').at(-1);
  assert.deepEqual([rp.kind, rp.st, rp.auto, rp.n.ok, rp.n.left], ['promo', 'ok', true, 5, 0]);
  assert.equal(posts.length, 5);
  assert.deepEqual(srv.pm, { pA: 'd', pB: 'd', pD: 'd', pE: 'd', pG: 'd' });
  // אותה חצי שעה – לא שוב
  const n0 = srv.calls.length;
  assert.equal(await tickA(W0 + (slotN - 1) * 30 * 60e3 + 10 * 60e3), null);
  assert.equal(await tickA(W0 - 70 * 60e3), null, '06:50');
  const sat = (() => { for (let i = 1; i < 15; i++) { const day = DY.addDays(DY.dayStr(Date.now(), 'Asia/Jerusalem'), i); if (new Date(day + 'T12:00:00Z').getUTCDay() === 6) return DY.zonedToUtc(day, '12:00', 'Asia/Jerusalem'); } return null; })();
  assert.equal(await tickA(sat), null, 'שבת');
  assert.equal(srv.calls.length, n0, 'בלי שום פנייה לשרת');
  // בלי מבצעים – שאלה אחת לשרת, בלי לפתוח את כספית ובלי report
  const nr = srv.ops('report').length;
  const b = await auto([P1], { pm: { pA: 'd' } });
  assert.equal(b.st.st, 'none'); assert.deepEqual(posts, []); assert.equal(srv.ops('report').length, nr);
});

test('0.1.32 אוטומטי: תקציב הזמן – לא מתחילים מבצע שלא נכנס (left), בלי כתיבה בכספית; בחצי השעה הבאה – השאר', async () => {
  await ls();
  const a = await auto([P1, P2, P4], { budgetMs: 0 });
  assert.equal(a.st.st, 'ok', JSON.stringify(a.st)); assert.equal(a.st.left, 3); assert.equal(a.st.recs.length, 0);
  assert.deepEqual(posts, []); assert.deepEqual(srv.pm, {});
  assert.equal(srv.ops('report').at(-1).n.left, 3);
  assert.equal(a.as.left, 3);
  const b = await auto([P1, P2, P4]);
  assert.deepEqual(b.st.recs.map((r) => r.id + ':' + r.st), ['pA:ok', 'pB:ok', 'pD:ok']); assert.ok(!b.st.left);
});

test('0.1.32 אוטומטי: כישלון שאינו אזעקה (קוד כפול → item, אי-התאמה) – המבצע נשאר לטיפול ידני, ממשיכים לבא; ההעברה האוטומטית לא נעצרת', async () => {
  await ls();
  const a = await auto([P3, P5]);
  assert.equal(a.st.st, 'ok', JSON.stringify(a.st));
  assert.deepEqual(a.st.recs.map((r) => r.id + ':' + r.st), ['pC:item', 'pE:ok']);
  assert.equal(a.halt, undefined); assert.equal(srv.pauto.on, true);
  assert.equal(srv.ops('report').at(-1).n.man, 1);
});

test('0.1.32 אוטומטי: מבצע ישן (man old) לעולם לא מועבר – לא נפתח טופס, אין כתיבה', async () => {
  await ls();
  const a = await auto([], { man: [{ id: 'o1', n: 'ישן', why: 'old', r: 'מבצע ישן – להוסיף בכספית ידנית אם צריך' }] });
  assert.equal(a.st.st, 'none'); assert.deepEqual(posts, []);
  assert.ok(!srv.ops('promoMark').some((c) => c.id === 'o1'));
});

test('0.1.32 אזעקה באוטומטי → עצירה (promoHalt עם aid + שרת off + report alarm); בחצי השעה הבאה – לא מעביר; הדלקת המתג בלי לנקות את האזעקה – עדיין עצור; הפעלה מחדש שמנקה את ה-aid → מעביר', async () => {
  await ls({ agWFail: 'dblSave' });
  const a = await auto([P1, P2]);
  assert.equal(a.st.st, 'alarm', JSON.stringify(a.st));
  assert.equal(a.st.recs.length, 1, 'המבצע הבא לא מטופל');
  assert.ok(a.halt && a.halt.sent && /^h/.test(a.halt.aid), JSON.stringify(a.halt));
  const rp = srv.ops('report').at(-1); assert.deepEqual([rp.st, rp.auto, rp.aid], ['alarm', true, a.halt.aid]);
  assert.equal(srv.pauto.on, false); assert.equal(srv.pauto.off.id, a.halt.aid);
  // ריצה הבאה: עצירה מקומית + שרת עצור – בלי כתיבה, בלי סימון
  await ls();
  const marks0 = srv.ops('promoMark').length;
  const b = await auto([P2], { keepAuto: true });
  assert.deepEqual(b.r, { st: 'halt' }); assert.deepEqual(posts, []); assert.equal(srv.ops('promoMark').length, marks0);
  // גם בלי העצירה המקומית (מחשב אחר / נמחקה) – השרת לא מחזיר כלום כשעצור
  await sw.evaluate(() => chrome.storage.local.remove('promoHalt'));
  const c = await auto([P2], { keepAuto: true });
  assert.equal(c.st.st, 'off'); assert.deepEqual(posts, []); assert.equal(srv.ops('promoMark').length, marks0);
  // ליקוי 4: השרת "פועל" עם onAt מאוחר, אבל ה-aid הזה לא נוקה (למשל הדלקה של המתג) → העצירה המקומית נשארת
  await sw.evaluate((h) => chrome.storage.local.set({ promoHalt: h }), a.halt);
  srv.pauto = { on: true, en: true, off: null, onAt: Date.now() + 3600e3, clr: ['hother1234'] };
  const c2 = await auto([P2], { keepAuto: true });
  assert.deepEqual(c2.r, { st: 'halt' }); assert.deepEqual(posts, []); assert.ok(c2.halt);
  assert.equal(srv.ops('promoQ').filter((q) => q.max === 0).at(-1).aid, a.halt.aid, 'סבב בדיקה 2: שואלים את השרת על האזעקה הזו (clr לפי aid)');
  // הפעלה מחדש שמנקה את האזעקה הזו → העצירה המקומית מתבטלת, ומעבירים
  srv.pauto = { on: false, en: true, off: { at: Date.now(), c: 'promo-push-alarm', run: a.halt.run, id: a.halt.aid, more: [] }, onAt: null, clr: [] };
  srv.reenable();
  const d = await auto([P2], { keepAuto: true });
  assert.equal(d.st.st, 'ok', JSON.stringify(d.st)); assert.deepEqual(d.st.recs.map((r) => r.id + ':' + r.st), ['pB:ok']);
  assert.equal(d.halt, undefined);
});

test('ליקוי 4: אזעקה שהדיווח שלה לא הגיע לשרת → העצירה נשארת גם כשהמתג מודלק מאוחר יותר; הדיווח נשלח שוב בכל קריאה (גם מחוץ לשעות) עד שהשרת מחזיר את ה-aid', async () => {
  await ls();
  const H0 = { at: Date.now() - 3600e3, run: 'atest12345', c: 'promo-push-alarm', aid: 'htest123456' };
  await sw.evaluate((h) => chrome.storage.local.set({ promoHalt: h }), H0);
  srv.pauto = { on: true, en: true, off: null, onAt: Date.now(), clr: [] }; // onAt אחרי האזעקה (שעון שונה / הדלקת מתג) – לא נחשב ניקוי
  srv.reportFail = true;
  const nm0 = srv.ops('promoMark').length;
  try {
    const nr = srv.ops('report').length;
    const night = W0 + 15.7 * 3600e3; // 23:42 – מחוץ לשעות
    assert.deepEqual(await tickA(night), { st: 'halt' });
    assert.equal(srv.ops('report').length, nr + 1, 'ניסיון שליחה גם בלילה');
    const a = await auto([P1], { keepAuto: true });
    assert.deepEqual(a.r, { st: 'halt' }); assert.deepEqual(posts, []); assert.ok(a.halt && !a.halt.sent);
    assert.equal(srv.ops('promoMark').length, nm0);
  } finally { srv.reportFail = false; }
  const nr2 = srv.ops('report').length;
  const b = await auto([P1], { keepAuto: true });
  assert.deepEqual(b.r, { st: 'halt' }); assert.deepEqual(posts, []);
  const rp = srv.ops('report').slice(nr2);
  assert.deepEqual(rp.map((c) => [c.kind, c.st, c.run, c.aid]), [['promo', 'alarm', 'atest12345', 'htest123456']]);
  assert.equal(srv.pauto.on, false); assert.equal(b.halt.sent, true);
  srv.reenable();
  const c = await auto([P1], { keepAuto: true });
  assert.equal(c.st.st, 'ok', JSON.stringify(c.st)); assert.equal(c.halt, undefined);
});

test('ליקוי 1: אזעקה בלחיצה הידנית עוצרת הכול – גם את הלחיצה הבאה (מקומי ובשרת) ואת האוטומטי; מנהל כיבה את המתג (en:false) → האוטומטי off, הלחיצה עדיין מותרת', async () => {
  await ls({ agWFail: 'typePost' });
  const st = await push([P1]);
  assert.equal(st.st, 'alarm'); assert.equal(srv.pauto.on, false); assert.ok(srv.pauto.off);
  const h = (await store()).promoHalt; assert.ok(h && h.sent, JSON.stringify(h));
  await ls();
  // לחיצה נוספת – נדחית מקומית, בלי פנייה לשרת ובלי כספית
  posts.length = 0;
  const nq = srv.ops('promoQ').length;
  assert.deepEqual(await sw.evaluate((i) => self.__cxTest.promoPush(i), ['pA']), { ok: false, code: 'promo-halted' });
  assert.equal(srv.ops('promoQ').length, nq); assert.deepEqual(posts, []);
  assert.deepEqual(await sw.evaluate(() => self.__cxTest.promoPeek()), { ok: false, code: 'promo-halted' });
  // בלי העצירה המקומית (מחשב אחר / תוסף ישן) – השרת עצור: promoQ halted → נכשל בלי כתיבה
  const s2 = await push([P1], { keepHalt: true, pm: {} });
  await sw.evaluate(() => chrome.storage.local.remove('promoHalt'));
  const s3 = await push([P1], { keepHalt: true });
  for (const x of [s2, s3]) assert.equal(x.r.code, 'promo-halted', JSON.stringify(x.r));
  assert.deepEqual(posts, []); assert.deepEqual(srv.pm, {});
  // מנהל כיבה רק את המתג (בלי אזעקה) – האוטומטי off, הלחיצה מותרת
  const nr = srv.ops('report').length;
  srv.pauto = { on: false, en: false, off: null, onAt: null, clr: [] };
  const a = await auto([P1], { keepAuto: true });
  assert.equal(a.st.st, 'off'); assert.deepEqual(posts, []); assert.equal(srv.ops('report').length, nr);
  const s4 = await push([P2], { keepHalt: true });
  assert.equal(s4.st, 'ok', JSON.stringify(s4));
  srv.pauto = null;
});

test('ליקוי 1: אזעקה ממקום אחר באמצע לחיצה (השרת דוחה p עם promo-halted) → עוצרים בלי לשמור', async () => {
  await ls();
  Object.assign(srv, { pq: [P1, P2], pm: {}, pqMan: [] });
  srv.pauto = null; await sw.evaluate(() => chrome.storage.local.remove('promoHalt'));
  srv.haltAfterQ = true;
  posts.length = 0;
  try {
    const r = await sw.evaluate((i) => self.__cxTest.promoPush(i), ['pA', 'pB']);
    assert.deepEqual(r, { ok: false, code: 'promo-halted' });
    const st = (await store()).promoSt;
    assert.deepEqual(st.recs.map((x) => x.st + ':' + x.err), ['claimed:promo-halted']);
    assert.deepEqual(posts, []); assert.deepEqual(srv.pm, {});
  } finally { srv.haltAfterQ = false; srv.pauto = null; }
});

test('0.1.32 ההעברה האוטומטית כובתה באמצע (השרת מסרב ל-p) → עוצרים בשקט, בלי לשמור, בלי אזעקה', async () => {
  await ls();
  srv.offAfterQ = true; // השרת מחזיר את התור, ומיד אחר כך מנהל מכבה – promoMark p עם auto נדחה (promo-auto-off)
  try {
    const a = await auto([P1, P2]);
    assert.equal(a.st.st, 'fail', JSON.stringify(a.st)); assert.equal(a.st.code, 'promo-auto-off');
    assert.deepEqual(a.st.recs.map((r) => r.st), ['claimed'], 'המבצע הבא לא מטופל');
    assert.deepEqual(posts, []); assert.deepEqual(srv.pm, {});
    assert.equal(a.halt, undefined, 'לא אזעקה');
  } finally { srv.offAfterQ = false; srv.pauto = { on: true, en: true, off: null, onAt: null }; }
});
