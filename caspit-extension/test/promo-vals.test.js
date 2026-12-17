'use strict';
// 0.1.33 – ערכי המבצעים הפעילים בכספית (היכרות, קריאה בלבד): התוסף ב-Chromium מול כספית המדומה במצב agPv=1 (ag-grid עם מחלק עמודים של 25).
// בודק: מזהים מכל העמודים (לחיצה רק על "הבא"), GET /bo/promotions/{id} + /get_barcodes מתוך הדף, "לא פעיל" ברשימה → בלי בקשה, לא פעיל ב-JSON → בלי ערכים,
// לקוחות / אנשים / סודות לא יוצאים, מפתח לא מוכר → רק שם וסוג; אף בקשה שאינה GET, אף לחיצה על עריכה / מחיקה / שכפול / שמירה; POST בזמן הסבב → אזעקה;
// קריאה ישירה שנדחית → גיבוי מטופס העריכה (גם בלי content-type של JSON); שורות שלא צוירו (גלילה); ומצב היכרות מלא מהחלון הקופץ (rep.promoVals, בלי הניקוי הכללי).
// בלי רשת אמיתית: --no-proxy-server, וכל כתובת שאינה כספית המדומה / 127.0.0.1 נחסמת.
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
const writes = [], gets = [], hdrs = [];
const mode = { gate: false };
// נתוני המבצעים בכספית המדומה – עם לקוחות, עובדים, טלפונים וסודות שאסור שיגיעו לדוח
const SECRET = ['חברי זהב', 'משה כהנוביץ', '0521234567', '054-7654321', 'dana@example.co.il', 'דנה לוי', 'SECRETVAL', 'tok_abc_123'];
function promoOf(id) {
  const base = { id, name: 'מבצע ' + (id - 500), promotion_type_id: 1, is_active: id === 505 ? 0 : 1, start_date: '2026-11-01', end_date: '2026-12-31', buy_quantity: 2, price: '10.00', discount_type: 1,
    is_automatic: true, is_club_member_only: false, allow_with_other_promotions: true, customer_group_id: 4, customer_group: { id: 4, name: 'חברי זהב' }, created_by: { id: 3, name: 'דנה לוי', phone: '0521234567' },
    api_token: 'tok_abc_123', weird_field: 'SECRETVAL', items: [{ item_code: String(100 + id - 500), barcode: '72900000' + String(id).padStart(5, '0'), name: 'פריט ' + id }] };
  if (id === 501) Object.assign(base, { promotion_type_id: 2, groups: [{ group: 1, items: [{ item_code: '21015', barcode: '7290000021012' }] }, { group: 2, get_quantity: 1, items: [{ item_code: '101' }] }], customers: [{ id: 9, name: 'משה כהנוביץ', mobile: '054-7654321', email: 'dana@example.co.il' }] });
  if (id === 502) Object.assign(base, { promotion_type_id: 7, levels: [1, 2, 3, 4].map((g) => ({ group: g, price: g * 5, items: [{ item_code: String(200 + g) }] })) });
  return base;
}
async function caspitRoute(route) {
  const rq = route.request(), u = new URL(rq.url()), p = u.pathname;
  if (p === '/bo' || p === '/bo/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
  if (rq.method() !== 'GET' && rq.method() !== 'HEAD') writes.push(rq.method() + ' ' + p);
  const m = /^\/bo\/promotions\/(\d+)(\/get_barcodes)?$/.exec(p);
  if (m && rq.method() === 'GET') {
    gets.push(p); hdrs.push(rq.headers());
    if (mode.gate && !rq.headers()['fake-page']) return route.fulfill({ status: 401, contentType: 'text/html', body: '<html>login</html>' });
    const id = +m[1], ct = mode.gate ? 'text/plain' : 'application/json'; // גיבוי: כמו דוח 0.1.30 – תשובה שאולי אינה מסומנת JSON
    const body = m[2] ? { promotion_barcodes: [{ id: 1, promotion_id: id, barcode: '72900000' + String(id).padStart(5, '0'), customer: { name: 'משה כהנוביץ' } }] } : promoOf(id);
    return route.fulfill({ status: 200, contentType: ct, body: JSON.stringify(body) });
  }
  if (p.startsWith('/bo/')) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<html><body>POS</body></html>' });
}
const KEYS = ['agPv', 'agPvN', 'agPvPost', 'agPvVirt', 'agPvPg', 'agPvEditN', 'attHits', 'agPvPs', 'agPvPgMode'];
const ls = (o) => page.evaluate(([K, x]) => { for (const k of K) localStorage.removeItem(k); localStorage.setItem('auth', '1'); localStorage.setItem('agPv', '1'); for (const [k, v] of Object.entries(x || {})) localStorage.setItem(k, v); }, [KEYS, o || {}]);
const lsGet = () => page.evaluate((K) => Object.fromEntries(K.map((k) => [k, localStorage.getItem(k)])), KEYS);
const BAD = /agpv-(edit|del|copy|new|save|cancel)/;
async function run(o) {
  await ls(o);
  writes.length = 0; gets.length = 0;
  return sw.evaluate(() => self.__cxTest.promoVals('#/advanced-promotions'));
}
async function waitFor(fn, ms, what) {
  const end = Date.now() + (ms || 120e3);
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timeout waiting for ' + (what || 'condition'));
    await new Promise((r) => setTimeout(r, 400));
  }
}

test.before(async () => {
  srv = await fake.start({ token: TOKEN, days: [] });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cxpv-'));
  ext = path.join(tmp, 'ext');
  execFileSync(process.execPath, [path.join(__dirname, '../build.js'), '--backend', 'local', '--api', `http://127.0.0.1:${srv.port}/cxBot`, '--out', ext], { stdio: 'pipe' });
  const f = path.join(ext, 'selectors.json'), j = JSON.parse(fs.readFileSync(f, 'utf8'));
  j.branch.switch.ms = 8000; j.branch.switch.settle = 800; j.branch.switch.reloadMs = 6000; j.branch.switch.commitMs = 3000;
  fs.writeFileSync(f, JSON.stringify(j));
  ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP caspit.valu.co.il 127.0.0.1', '--no-proxy-server'] });
  await ctx.route(/^https?:\/\/(?!(127\.0\.0\.1|localhost|caspit\.valu\.co\.il)[:/])/, (r) => r.abort()); // בלי שום רשת אמיתית
  await ctx.route('https://caspit.valu.co.il/**', caspitRoute);
  sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(async (t) => { await chrome.storage.local.set({ token: t, biz: { name: 'עסק בדיקה' } }); await chrome.alarms.clearAll(); }, TOKEN);
  page = await ctx.newPage();
  await page.goto('https://caspit.valu.co.il/bo#/');
  await ls();
});
test.after(async () => { if (ctx) await ctx.close(); if (srv) await srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('0.1.33 קריאה ישירה: 30 מבצעים בשני עמודים, "לא פעיל" ברשימה בלי בקשה, לא פעיל ב-JSON בלי ערכים, ברקודים, בלי לקוחות / סודות, בלי כתיבה ובלי לחיצות אסורות', async () => {
  const r = await run();
  assert.equal(r.st, 'ok', JSON.stringify(r).slice(0, 2000));
  assert.equal(r.alarm, undefined);
  assert.deepEqual([r.via, r.n.list, r.pages, r.n.ok, r.n.off, r.n.fail, r.n.bc, r.totalBefore, r.totalAfter, r.leave], ['fetch', 30, 2, 28, 2, 0, 28, 30, 30, 'nav']);
  assert.deepEqual(r.promos.map((x) => x.id), Array.from({ length: 30 }, (_, i) => 501 + i), 'כל המזהים, לפי הסדר');
  assert.deepEqual(r.act, { 't:כן': 29, 't:לא': 1 });
  assert.ok(!gets.some((p) => p.startsWith('/bo/promotions/503')), '503 מסומן "לא" ברשימה – בלי בקשה');
  assert.ok(!gets.includes('/bo/promotions/505/get_barcodes'), 'לא פעיל – בלי ברקודים');
  assert.deepEqual(writes, []);
  const g = await lsGet();
  assert.equal(g.agPvPg, '1', 'לחיצה אחת על "הבא"'); assert.equal(g.agPvEditN, null); assert.ok(!BAD.test(g.attHits || ''), g.attHits);
  const P = Object.fromEntries(r.promos.map((x) => [x.id, x]));
  assert.deepEqual(P[503], { id: 503, ty: null, act: false, dom: true });
  assert.deepEqual(P[505], { id: 505, ty: 1, act: false });
  assert.deepEqual([P[501].ty, P[501].act, P[501].v.groups, P[501].v.customers, P[501].v.customer_group, P[501].v.created_by],
    [2, true, [{ group: 1, items: [{ item_code: '21015', barcode: '7290000021012' }] }, { group: 2, get_quantity: 1, items: [{ item_code: '101' }] }], [{ id: 9 }], { id: 4 }, { id: 3 }]);
  assert.deepEqual(P[502].v.levels.map((x) => [x.group, x.price, x.items[0].item_code]), [[1, 5, '201'], [2, 10, '202'], [3, 15, '203'], [4, 20, '204']]);
  assert.deepEqual([P[510].v.price, P[510].v.buy_quantity, P[510].v.is_automatic, P[510].v.items[0].barcode, P[510].bc.promotion_barcodes[0].barcode], ['10.00', 2, true, '7290000000510', '7290000000510']);
  assert.deepEqual(P[510].bc.promotion_barcodes[0].customer, {}, 'לקוח בתשובת הברקודים – בלי שם');
  assert.deepEqual(Object.keys(r.schema).sort(), ['1', '2', '7', 'bc']);
  assert.equal(r.schema['7'].k['levels[].items[].item_code'], 'str');
  assert.deepEqual([r.unk.weird_field, r.drop.api_token, r.drop.created_by, r.drop.customers], ['str', 'secret', 'person', 'person']);
  const txt = JSON.stringify(r);
  for (const s of SECRET) assert.ok(!txt.includes(s), 'leaked: ' + s);
});

test('0.1.33 אזעקה: "הבא" שולח POST → net-write, alarm, עוצרים (בלי קריאת מבצעים), חוזרים לרשימה', async () => {
  const r = await run({ agPvPost: '1' });
  assert.equal(r.alarm, true, JSON.stringify(r).slice(0, 1500));
  assert.equal(r.st, 'net-write'); assert.equal(r.err.code, 'net-write');
  assert.deepEqual(r.netWrite.map((w) => w.m + ' ' + w.p), ['POST /bo/promotions/page-state']);
  assert.equal(r.promos.length, 0); assert.ok(!gets.length, 'בלי קריאת מבצעים אחרי אזעקה');
  assert.equal(r.leave, 'nav');
});

test('0.1.33 גיבוי: הקריאה הישירה נדחית (401) → טופס העריכה בכתובת ישירה, לכידת התשובה של הדף (text/plain), בלי לחיצה ובלי כתיבה', async () => {
  mode.gate = true;
  try {
    const r = await run({ agPvN: '8' });
    assert.equal(r.st, 'ok', JSON.stringify(r).slice(0, 2000));
    assert.equal(r.alarm, undefined);
    assert.deepEqual([r.via, r.n.list, r.n.ok, r.n.off, r.n.fail, r.n.bc, r.leave], ['edit', 8, 6, 2, 0, 6, 'nav']);
    assert.deepEqual(r.diag.slice(0, 3).map((d) => [d.st, d.err]), [[401, 'status'], [401, 'status'], [401, 'status']]);
    assert.equal(r.errs.status, 3);
    assert.ok(r.pageReq && r.pageReq.some((e) => e.p === '/bo/promotions/{id}' && e.ct === 'text/plain' && e.rh.includes('fake-page')), JSON.stringify(r.pageReq));
    const P = Object.fromEntries(r.promos.map((x) => [x.id, x]));
    assert.deepEqual([P[501].ty, P[501].v.groups[0].items[0].barcode, P[504].bc.promotion_barcodes[0].barcode], [2, '7290000021012', '7290000000504']);
    assert.deepEqual(P[505], { id: 505, ty: 1, act: false });
    const g = await lsGet();
    assert.equal(g.agPvEditN, '7', 'טופס העריכה לכל מבצע שאינו מסומן "לא" ברשימה'); assert.ok(!BAD.test(g.attHits || ''), g.attHits);
    assert.deepEqual(writes, []);
    const txt = JSON.stringify(r);
    for (const s of SECRET) assert.ok(!txt.includes(s), 'leaked: ' + s);
  } finally { mode.gate = false; }
});

test('0.1.33 שורות שלא צוירו (ag-grid מצייר 10): גלילה בגוף הרשימה – כל 30 המזהים', async () => {
  const r = await run({ agPvVirt: '1' });
  assert.equal(r.st, 'ok', JSON.stringify(r).slice(0, 1500));
  assert.deepEqual([r.n.list, r.partial, r.pages], [30, undefined, 2]);
  assert.deepEqual(r.promos.map((x) => x.id), Array.from({ length: 30 }, (_, i) => 501 + i));
});

// 0.1.35 (כספית האמיתית: pageErr 'not-found', נקראו 19 מתוך 81): 81 מבצעים, 19 בעמוד – כל העמודים בכל מבנה של "הבא"
for (const pm of ['', 'he', 'wrap', 'two', 'rtl']) {
  test(`0.1.35 מעבר עמודים: 81 מבצעים, 19 בעמוד, "הבא" במבנה ${pm || 'ref + aria-label Next Page'} → כל 81, 5 עמודים, בלי לחיצות אסורות`, async () => {
    const r = await run({ agPvN: '81', agPvPs: '19', agPvPgMode: pm });
    assert.equal(r.st, 'ok', JSON.stringify(Object.assign({}, r, { promos: undefined, schema: undefined })).slice(0, 1500));
    assert.deepEqual([r.n.list, r.pages, r.pageErr, r.partial, r.more, r.totalBefore, r.totalAfter], [81, 5, undefined, undefined, undefined, 81, 81]);
    assert.deepEqual(r.promos.map((x) => x.id), Array.from({ length: 81 }, (_, i) => 501 + i));
    const g = await lsGet();
    assert.equal(g.agPvPg, '4', 'ארבע לחיצות על "הבא"'); assert.ok(!/agpv-/.test(g.attHits || ''), 'בלי לחיצה על כפתורי השורה / מחלק העמודים של טבלה אחרת: ' + g.attHits);
    assert.deepEqual(writes, []);
  });
}
// 0.1.40 (כספית האמיתית 13.12: 62 מתוך 80, partial 3): שורות שלא צוירו ו-pvScroll לא עובד → גלילה אל השורה האחרונה מביאה את כולן
test('0.1.40 שורות שלא צוירו: גלילה אל השורה האחרונה → כל 81, בלי partial', async () => {
  const r = await run({ agPvN: '81', agPvPs: '19', agPvVirt: '2' });
  assert.equal(r.st, 'ok', JSON.stringify(Object.assign({}, r, { promos: undefined, schema: undefined })).slice(0, 1500));
  assert.deepEqual([r.n.list, r.pages, r.partial, r.vpd], [81, 5, undefined, undefined]);
  assert.deepEqual(r.promos.map((x) => x.id), Array.from({ length: 81 }, (_, i) => 501 + i));
  assert.deepEqual(writes, []);
});
test('0.1.35 pvNext: "הבא" לא מזוהה → not-found עם pd (תיאור מסונן של מחלק העמודים), בלי לחיצה', async () => {
  await ls({ agPvN: '40', agPvPs: '19' });
  await page.goto('https://caspit.valu.co.il/bo#/advanced-promotions'); await page.reload(); await page.waitForSelector('#agpvPg [ref=btNext]', { state: 'attached' });
  await page.addScriptTag({ path: path.join(__dirname, '../src/lib/selectors.js') });
  const r = await page.evaluate(() => { const b = document.querySelector('#agpvPg [ref=btNext]'); b.removeAttribute('ref'); b.removeAttribute('aria-label'); b.querySelector('.ag-icon').className = 'ag-icon ag-icon-x'; return window.CxSel.pvNext(document); });
  assert.equal(r.found, false); assert.equal(r.pd.n, 1);
  assert.deepEqual(r.pd.btn.map((b) => b.ref || b.ic || b.tag), ['btFirst', 'btPrevious', 'div', 'btLast'], JSON.stringify(r.pd));
  assert.equal((await lsGet()).agPvPg, null);
});

test('0.1.33 מצב היכרות מהחלון הקופץ: rep.promoVals עם קודים וברקודים מלאים (בלי הניקוי הכללי), בלי לקוחות, הדוח עד 1MB', async () => {
  await ls();
  writes.length = 0;
  const id = new URL(sw.url()).host;
  await sw.evaluate(async () => { const s = await self.__cxTest.sel(); s.__disc = s.disc; s.__db = s.discBranch; s.disc = [{ name: 'pv', hash: '#/advanced-promotions', vals: true }]; s.discBranch = null; await chrome.storage.local.remove(['disc', 'discSt']); });
  const pop = await ctx.newPage();
  try {
    await pop.goto(`chrome-extension://${id}/popup.html`);
    await pop.click('#disc');
    const s = await waitFor(async () => { const x = await sw.evaluate(() => chrome.storage.local.get(['disc', 'discSt'])); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 300e3, 'discovery');
    const rep = s.disc.rep;
    assert.equal(s.discSt.st, 'ok', JSON.stringify(rep.err)); assert.equal(rep.ok, true);
    const pv = rep.promoVals;
    assert.deepEqual([pv.st, pv.via, pv.n.list, pv.n.ok, pv.n.bc], ['ok', 'fetch', 30, 28, 28]);
    const P = Object.fromEntries(pv.promos.map((x) => [x.id, x]));
    assert.equal(P[501].v.groups[0].items[0].barcode, '7290000021012'); assert.equal(P[510].bc.promotion_barcodes[0].barcode, '7290000000510');
    assert.ok(s.disc.size <= 1024 * 1024);
    const txt = JSON.stringify(rep);
    for (const x of SECRET) assert.ok(!txt.includes(x), 'leaked: ' + x);
    assert.deepEqual(writes, []);
  } finally {
    await pop.close();
    await sw.evaluate(async () => { const s = await self.__cxTest.sel(); if (s.__disc) { s.disc = s.__disc; s.discBranch = s.__db; delete s.__disc; delete s.__db; } });
    await waitFor(async () => !(await sw.evaluate(() => self.__cxTest.isBusy())), 120e3, 'disc end');
  }
});

test('0.1.33 אזעקה במצב היכרות מלא: POST בזמן הסבב → discSt promo-alarm, rep.ok false, ההיכרות נעצרת לפני טופסי המבצע', async () => {
  await ls({ agPvPost: '1' });
  writes.length = 0;
  await sw.evaluate(async () => { const s = await self.__cxTest.sel(); s.__disc = s.disc; s.__db = s.discBranch; s.disc = [{ name: 'pv', hash: '#/advanced-promotions', vals: true, form: true }]; s.discBranch = null; await chrome.storage.local.remove(['disc', 'discSt']); });
  try {
    const id = new URL(sw.url()).host, pop = await ctx.newPage();
    try {
      await pop.goto(`chrome-extension://${id}/popup.html`);
      await pop.click('#disc');
      const s = await waitFor(async () => { const x = await sw.evaluate(() => chrome.storage.local.get(['disc', 'discSt'])); return x.discSt && x.discSt.st !== 'run' && x.disc ? x : null; }, 300e3, 'discovery');
      const rep = s.disc.rep;
      assert.deepEqual([s.discSt.st, rep.ok, rep.promoAlarm, rep.err.code, rep.promoVals.alarm, rep.promoForm], ['promo-alarm', false, true, 'promo-alarm', true, undefined]);
      assert.equal(((await lsGet()).agPvEditN), null);
    } finally { await pop.close(); }
  } finally {
    await sw.evaluate(async () => { const s = await self.__cxTest.sel(); if (s.__disc) { s.disc = s.__disc; s.discBranch = s.__db; delete s.__disc; delete s.__db; } });
    await waitFor(async () => !(await sw.evaluate(() => self.__cxTest.isBusy())), 120e3, 'disc end');
  }
});

test('0.1.33 תיקון בודק 5: כותרות promoGet – רק מבקשות GET של הדף, רשימה סגורה; אף פעם method-override; ערכים לא בדוח', async () => {
  await ls({ agPvN: '3' });
  writes.length = 0; gets.length = 0; hdrs.length = 0;
  // בלשונית של התוסף (ownTab), בעולם של הדף – דרך העטיפה של hook-main
  await sw.evaluate(async () => { await self.__cxTest.promoVals('#/advanced-promotions'); }); // מוודא שהלשונית קיימת
  writes.length = 0; gets.length = 0; hdrs.length = 0;
  await sw.evaluate(async () => { const tabId = (await chrome.storage.session.get('tab')).tab; await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: async () => {
    await fetch('/bo/some-post', { method: 'POST', body: '{}', headers: { 'X-HTTP-Method-Override': 'DELETE', 'X-Method-Override': 'PUT', 'X-Fake-Post': '1', Authorization: 'Bearer POSTONLY' } }).catch(() => {});
    await fetch('/bo/brands', { headers: { 'X-Branch': '7', Authorization: 'Bearer GETTOK', 'X-Http-Method-Override': 'DELETE', 'X-Tunnel-Method': 'PUT', 'Some-Other': 'zz' } }).catch(() => {});
    await new Promise((res) => { const x = new XMLHttpRequest(); x.open('GET', '/bo/item_groups'); x.setRequestHeader('X-Store', '3'); x.setRequestHeader('X-Method-Override', 'PATCH'); x.onloadend = res; x.send(); });
  } }); });
  const r = await sw.evaluate(() => self.__cxTest.promoVals('#/advanced-promotions'));
  assert.equal(r.st, 'ok', JSON.stringify(r).slice(0, 1500));
  assert.ok(hdrs.length >= 3, 'promoGet ran');
  for (const h of hdrs) {
    assert.deepEqual([h['x-branch'], h['x-store'], h['x-requested-with']], ['7', '3', 'XMLHttpRequest'], JSON.stringify(h));
    assert.ok(h.authorization && h.authorization !== 'Bearer POSTONLY', 'Authorization – רק מ-GET');
    for (const k of ['x-http-method-override', 'x-method-override', 'x-tunnel-method', 'x-fake-post', 'some-other']) assert.equal(h[k], undefined, k);
  }
  assert.ok(writes.includes('POST /bo/some-post')); assert.deepEqual(writes.filter((w) => /promotions/.test(w)), [], 'אף כתיבה לנתיבי המבצעים');
  const txt = JSON.stringify(r);
  for (const x of ['GETTOK', 'POSTONLY']) assert.ok(!txt.includes(x), x);
});

test('0.1.33 ערכי המבצעים רצים רק מההיכרות: promoVals נקרא רק מ-runDisc ומהבדיקה (0.1.58: וגם מייבוא המבצעים – promoSync, במצב sync)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/sw.js'), 'utf8');
  const calls = src.split('\n').filter((l) => /promoVals\(/.test(l) && !/^async function promoVals/.test(l));
  assert.equal(calls.length, 3, calls.join('\n'));
  assert.ok(calls.some((l) => /pvOut = promoAt \? await promoVals\(tab, promoAt\)/.test(l)) && calls.some((l) => /const promoValsTest =/.test(l)));
  assert.ok(calls.some((l) => /const pv = await promoVals\(tab, PROMO_LIST, \{ sync: true,/.test(l)));
  // hook-main: promoGet – GET בלבד, רק שני הנתיבים, רק במצב היכרות
  const hk = fs.readFileSync(path.join(__dirname, '../src/content/hook-main.js'), 'utf8');
  const fn = hk.slice(hk.indexOf('async function promoGet'), hk.indexOf('const api = Object.freeze'));
  assert.ok(/method: 'GET'/.test(fn) && !/POST|PUT|DELETE|PATCH/.test(fn.replace(/\/\/.*$/gm, '')), fn);
  assert.ok(/if \(!disc\) return/.test(fn) && /\/bo\/promotions\//.test(fn));
});
