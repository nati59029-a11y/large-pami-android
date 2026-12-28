'use strict';
// 0.1.58 (שלב 3) – ייבוא המבצעים מכספית (promoSync, קריאה בלבד): התוסף ב-Chromium מול כספית המדומה (agPv=1) ושרת cxBot מדומה.
// בודק: 81 מבצעים (19 בעמוד, "הבא" במבנה RTL, שורות שלא צוירו), GET בלבד לכל מבצע + get_barcodes, כל המבצעים נשלחים במנות של עד 25 (op:'promoIn')
// ו-snap במנה האחרונה; full נכון (גם בריצה חלקית / pageErr / חריגת זמן / GET שנכשל); כל פריט עובר את האימות של השרת (clean), בלי סודות;
// POST בזמן הקריאה → אזעקה (promoHalt + report promo alarm) ועצירה; שרת ישן (bad-op) → בלי כתיבה ובלי ניסיונות חוזרים; הלילה – פעם ביום, אחרי ריצה שהצליחה.
// בלי רשת אמיתית: --no-proxy-server, וכל כתובת שאינה כספית המדומה / 127.0.0.1 נחסמת ונרשמת (outside).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const fake = require('./fixtures/fake-cxbot.js');
const FX = require('./fixtures/caspit/promo-detail.js');
const XM = require('../../firebase/functions/lib/cx-promo-map.js');

const TOKEN = 'testbiz1.' + 'Q'.repeat(43);
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures/caspit/index.html'));
let ctx, srv, sw, tmp, ext, page;
const writes = [], gets = [], outside = [];
async function caspitRoute(route) {
  const rq = route.request(), u = new URL(rq.url()), p = u.pathname;
  if (p === '/bo' || p === '/bo/') return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: FIXTURE });
  if (rq.method() !== 'GET' && rq.method() !== 'HEAD') writes.push(rq.method() + ' ' + p);
  const m = /^\/bo\/promotions\/(\d+)(\/get_barcodes)?$/.exec(p);
  if (m && rq.method() === 'GET') {
    gets.push(p);
    const id = +m[1];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(m[2] ? FX.barcodes(id) : FX.promo(id)) });
  }
  if (p.startsWith('/bo/')) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<html><body>POS</body></html>' });
}
const KEYS = ['agPv', 'agPvN', 'agPvPost', 'agPvVirt', 'agPvPg', 'agPvEditN', 'attHits', 'agPvPs', 'agPvPgMode', 'agPvNoNext', 'agPvNoSum'];
const ls = (o) => page.evaluate(([K, x]) => { for (const k of K) localStorage.removeItem(k); localStorage.setItem('auth', '1'); localStorage.setItem('agPv', '1'); for (const [k, v] of Object.entries(x || {})) localStorage.setItem(k, v); }, [KEYS, o || {}]);
const lsGet = () => page.evaluate((K) => Object.fromEntries(K.map((k) => [k, localStorage.getItem(k)])), KEYS);
const store = () => sw.evaluate(() => chrome.storage.local.get(null));
let c0 = 0;
const calls = () => srv.calls.slice(c0);
const pin = () => calls().filter((c) => c.op === 'promoIn');
async function sync(o, so) {
  await ls(o);
  writes.length = 0; gets.length = 0; outside.length = 0; c0 = srv.calls.length;
  Object.assign(srv, { piOld: false, piFail: null, piBad: false, piN: 0 }, (so && so.srv) || {});
  if (!(so && so.keepHalt)) await sw.evaluate(() => chrome.storage.local.remove(['promoHalt', 'piOld']));
  const r = await sw.evaluate((x) => self.__cxTest.promoSync(x), Object.assign({ src: 'man', budgetMs: 300e3 }, (so && so.o) || {}));
  const s = await store();
  return Object.assign({}, s.promoSyncSt, { r, s });
}
const ALL = (n) => Array.from({ length: n }, (_, i) => String(501 + i));
function checkPayload(n) {
  const P = pin().filter((c) => c.items && c.items.length);
  for (const c of P) assert.ok(c.items.length <= 25, 'מנה של ' + c.items.length);
  const items = P.flatMap((c) => c.items);
  assert.deepEqual(items.map((x) => x.xid), ALL(n), 'כל המבצעים, פעם אחת, לפי הסדר');
  for (const x of items) {
    assert.deepEqual(Object.keys(x), XM.KEYS);
    assert.equal(XM.clean(x).err, undefined, x.xid);
  }
  const txt = JSON.stringify(calls());
  for (const s of FX.SECRET) assert.ok(!txt.includes(s), 'leaked: ' + s);
  return items;
}

test.before(async () => {
  srv = await fake.start({ token: TOKEN, days: [] });
  srv.pin = true; // השרת המדומה מכיר promoIn
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cxps-'));
  ext = path.join(tmp, 'ext');
  execFileSync(process.execPath, [path.join(__dirname, '../build.js'), '--backend', 'local', '--api', `http://127.0.0.1:${srv.port}/cxBot`, '--out', ext], { stdio: 'pipe' });
  ctx = await chromium.launchPersistentContext(path.join(tmp, 'profile'), { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--host-resolver-rules=MAP caspit.valu.co.il 127.0.0.1', '--no-proxy-server'] });
  await ctx.route(/^https?:\/\/(?!(127\.0\.0\.1|localhost|caspit\.valu\.co\.il)[:/])/, (r) => { outside.push(r.request().url().slice(0, 80)); return r.abort(); }); // בלי שום רשת אמיתית
  await ctx.route('https://caspit.valu.co.il/**', caspitRoute);
  sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'));
  await sw.evaluate(async (t) => { await chrome.storage.local.set({ token: t, biz: { name: 'עסק בדיקה' } }); await chrome.alarms.clearAll(); }, TOKEN);
  page = await ctx.newPage();
  await page.goto('https://caspit.valu.co.il/bo#/');
  await ls();
});
test.after(async () => { if (ctx) await ctx.close(); if (srv) await srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('81 מבצעים, 19 בעמוד, "הבא" ב-RTL: GET בלבד, כל המבצעים במנות של עד 25, snap מלא במנה האחרונה, דיווח מספרים בלבד', async () => {
  const r = await sync({ agPvN: '81', agPvPs: '19', agPvPgMode: 'rtl' });
  assert.equal(r.st, 'ok', JSON.stringify(Object.assign({}, r, { s: undefined })).slice(0, 1500));
  assert.deepEqual(r.r, { ok: true, full: true });
  assert.deepEqual([r.pv.list, r.pv.pages, r.pv.ok, r.pv.fail, r.pv.tot, r.pv.tot2, r.pv.leave, r.full, r.sent], [81, 5, 81, 0, 81, 81, 'nav', true, 81]);
  const P = pin();
  assert.deepEqual(P.map((c) => (c.items || []).length), [0, 25, 25, 25, 6], 'בדיקת השרת (ריקה) ואז 4 מנות');
  assert.deepEqual(P.map((c) => !!c.snap), [false, false, false, false, true], 'snap רק במנה האחרונה');
  const sp = P.at(-1).snap;
  assert.deepEqual([sp.tot, sp.full, sp.ids], [81, true, ALL(81)]);
  assert.ok(P.every((c) => c.run === r.run));
  const items = checkPayload(81);
  const I = Object.fromEntries(items.map((x) => [x.xid, x]));
  assert.equal(I['503'].act, false, '"לא" ברשימה – נשלח כלא פעיל (לא מדלגים: מבצע שיובא קודם מתעדכן)');
  assert.deepEqual([I['501'].act, I['509'].hbc, I['511'].bm], [true, true, 'one']);
  // GET בלבד, לכל מבצע + ברקודים לפעילים, בלי כתיבה, בלי לחיצות אסורות, בלי רשת מחוץ לכספית המדומה
  assert.deepEqual(writes, []); assert.deepEqual(outside, []);
  assert.equal(gets.filter((p) => !/get_barcodes/.test(p)).length, 81);
  assert.ok(!gets.includes('/bo/promotions/505/get_barcodes'), 'לא פעיל ב-JSON – בלי ברקודים');
  const g = await lsGet();
  assert.equal(g.agPvPg, '4'); assert.equal(g.agPvEditN, null); assert.ok(!/agpv-/.test(g.attHits || ''), g.attHits);
  const rep = calls().filter((c) => c.op === 'report');
  assert.equal(rep.length, 1);
  assert.deepEqual([rep[0].kind, rep[0].st, rep[0].run, rep[0].dry, rep[0].c], ['promoIn', 'ok', r.run, true, undefined]);
  assert.ok(Object.values(rep[0].n).every((v) => Number.isInteger(v)), JSON.stringify(rep[0].n));
  assert.deepEqual([rep[0].n.tot, rep[0].n.new, rep[0].n.err], [81, 81, 0]);
  assert.deepEqual(Object.keys(rep[0]).sort(), ['dry', 'kind', 'n', 'op', 'run', 'st', 'ver']);
  assert.equal(await sw.evaluate(() => self.__cxTest.isBusy()), false);
});

test('שורות שלא צוירו (agPvVirt=2): כל 81 – full', async () => {
  const r = await sync({ agPvN: '81', agPvPs: '19', agPvVirt: '2' });
  assert.equal(r.st, 'ok', JSON.stringify(r.pv));
  assert.equal(pin().at(-1).snap.full, true);
  checkPayload(81);
  assert.deepEqual(writes, []); assert.deepEqual(outside, []);
});

test('pageErr ("הבא" לא מזוהה): רק העמוד הראשון – נשלח, full:false (השרת לא מסמן "נמחק"), דיווח part', async () => {
  const r = await sync({ agPvN: '40', agPvPs: '19', agPvNoNext: '1' });
  assert.equal(r.st, 'part', JSON.stringify(r.pv));
  assert.equal(r.pv.pageErr, 'not-found');
  const sp = pin().at(-1).snap;
  assert.deepEqual([sp.ids.length, sp.tot, sp.full], [19, 40, false]);
  checkPayload(19);
  assert.equal(calls().filter((c) => c.op === 'report').at(-1).st, 'part');
});

test('בלי שורת סיכום ו"הבא" לא מזוהה (בדיקה עצמאית): אין מספר כולל → full:false, השרת לא מסמן "נמחק"', async () => {
  const r = await sync({ agPvN: '40', agPvPs: '19', agPvNoNext: '1', agPvNoSum: '1' });
  assert.equal(r.pv.pageErr, undefined, 'בלי pageErr – אין מספר כולל ו"הבא" לא נמצא: המצב שבו נעצרים בשקט אחרי עמוד 1');
  const sp = pin().at(-1).snap;
  assert.ok(sp, JSON.stringify(r.pv));
  assert.equal(sp.full, false, JSON.stringify(r.pv));
  assert.notEqual(r.full, true);
  assert.deepEqual(writes, []); assert.deepEqual(outside, []);
});

test('GET שנכשל (401) → בלי מבצעים, snap עם full:false; לא עוברים לטופס העריכה', async () => {
  await sw.evaluate(() => { self.__cxTest.fault = 'fetch'; });
  try {
    const r = await sync({ agPvN: '10' });
    assert.equal(r.st, 'part', JSON.stringify(r.pv));
    assert.equal(r.pv.via, 'fail');
    const P = pin();
    assert.deepEqual(P.map((c) => (c.items || []).length), [0, 0]);
    assert.deepEqual([P[1].snap.full, P[1].snap.ids.length, P[1].snap.tot], [false, 10, 10]);
    assert.equal((await lsGet()).agPvEditN, null);
    assert.ok(r.n.err >= 3);
  } finally { await sw.evaluate(() => { self.__cxTest.fault = null; }); }
});

test('אזעקה: POST בזמן מעבר העמודים → עצירה, promoHalt, report promo alarm (המסלול של העברת המבצעים), בלי מבצעים לשרת; ואז הכול עצור', async () => {
  const r = await sync({ agPvN: '40', agPvPs: '19', agPvPost: '1' });
  assert.equal(r.st, 'alarm', JSON.stringify(Object.assign({}, r, { s: undefined })).slice(0, 1200));
  assert.equal(r.code, 'promo-sync-alarm');
  assert.deepEqual(pin().map((c) => (c.items || []).length), [0], 'רק בדיקת השרת – שום מבצע לא נשלח');
  assert.ok(!gets.length, 'בלי קריאת מבצעים אחרי האזעקה');
  assert.ok(r.s.promoHalt && r.s.promoHalt.c === 'promo-sync-alarm' && r.s.promoHalt.sent === true, JSON.stringify(r.s.promoHalt));
  const rep = calls().filter((c) => c.op === 'report');
  assert.deepEqual(rep.map((c) => [c.kind, c.st, c.c]), [['promo', 'alarm', 'promo-sync-alarm'], ['promoIn', 'alarm', 'promo-sync-alarm']]);
  assert.equal(rep[0].aid, r.s.promoHalt.aid);
  // אחרי אזעקה: לא מייבאים (וגם ההעברה לכספית עצורה – promoHalt) עד הפעלה מחדש
  const r2 = await sync({ agPvN: '40' }, { keepHalt: true });
  assert.deepEqual(r2.r, { ok: false, code: 'promo-halted' });
  assert.deepEqual([pin().length, gets.length, calls().filter((c) => c.op === 'report').length], [0, 0, 0]);
  assert.deepEqual(await sw.evaluate((i) => self.__cxTest.promoPush(i), ['pA']), { ok: false, code: 'promo-halted' });
  await sw.evaluate(() => chrome.storage.local.remove('promoHalt'));
  srv.pauto = null;
});

test('תקציב זמן: נגמר באמצע → עוצרים, full:false, הדיווח part; לא נשאר נעול', async () => {
  const t = Date.now();
  const r = await sync({ agPvN: '81', agPvPs: '19' }, { o: { budgetMs: 61e3 } });
  assert.ok(Date.now() - t < 90e3, 'נעצר בזמן');
  assert.equal(r.st, 'part', JSON.stringify(r.pv));
  assert.ok(r.pv.timeUp, JSON.stringify(r.pv));
  assert.ok(!pin().some((c) => c.snap && c.snap.full), 'אף snap מלא');
  assert.equal(await sw.evaluate(() => self.__cxTest.isBusy()), false);
});

test('תקלת שרת במנה (500) → ניסיון חוזר אחד; מנה שנדחתה (bad-items) → עצירה בלי snap, part', async () => {
  let r = await sync({ agPvN: '30' }, { srv: { piFail: 1 } });
  assert.equal(r.st, 'ok', JSON.stringify(r));
  assert.deepEqual(pin().map((c) => (c.items || []).length), [0, 25, 25, 5]);
  r = await sync({ agPvN: '30' }, { srv: { piBad: true } });
  assert.deepEqual([r.st, r.code], ['fail', 'bad-items']);
  assert.ok(!pin().some((c) => c.snap), 'בלי snap');
  assert.equal(calls().filter((c) => c.op === 'report').at(-1).st, 'fail');
});

test('שרת ישן (bad-op): בלי לגעת בכספית, בלי כתיבה ובלי דיווח; נרשם פעם אחת; בלילה – פעם ביום', async () => {
  let r = await sync({ agPvN: '30' }, { srv: { piOld: true } });
  assert.deepEqual([r.st, r.r.code], ['old', 'old']);
  assert.deepEqual([pin().length, gets.length, calls().filter((c) => c.op === 'report').length], [1, 0, 0]);
  const at0 = r.s.piOld.at;
  assert.ok(at0);
  await sw.evaluate(() => new Promise((res) => setTimeout(res, 20)));
  c0 = srv.calls.length;
  r = await sw.evaluate(() => self.__cxTest.promoSync({ src: 'man', budgetMs: 300e3 }));
  assert.equal(((await store()).piOld || {}).at, at0, 'לא נרשם שוב');
  // הלילה (piAfter): אחרי ריצה שהצליחה, פעם ביום – הריצה הבאה באותו יום לא פונה לשרת בכלל
  c0 = srv.calls.length;
  await sw.evaluate(() => chrome.storage.local.set({ run: { st: 'ok', req: null } }));
  assert.equal(await sw.evaluate(() => self.__cxTest.piAfter({ budgetMs: 300e3 })), null, 'כבר נוסה היום');
  assert.equal(pin().length, 0);
  // בקשה מהטלפון ("סנכרן עכשיו") – בלי מגבלת היום
  await sw.evaluate(() => chrome.storage.local.set({ run: { st: 'ok', req: 'qabcdef1' } }));
  await sw.evaluate(() => self.__cxTest.piAfter({ budgetMs: 300e3 }));
  assert.equal(pin().length, 1);
  // ריצה שנכשלה – לא מייבאים
  c0 = srv.calls.length;
  await sw.evaluate(() => chrome.storage.local.set({ run: { st: 'fail', req: 'qabcdef2' } }));
  assert.equal(await sw.evaluate(() => self.__cxTest.piAfter({ budgetMs: 300e3 })), null);
  assert.equal(pin().length, 0);
  // השרת עודכן → piOld נמחק והייבוא רץ
  r = await sync({ agPvN: '5' });
  assert.equal(r.st, 'ok');
  assert.equal(r.s.piOld, undefined);
  await sw.evaluate(() => chrome.storage.local.remove('run'));
});

test('רק בשרשרת הלילה / בקשה: promoSync נקרא רק מ-piAfter ומהבדיקות; promoVals במצב sync – בלי גיבוי מטופס העריכה', () => {
  const src = fs.readFileSync(path.join(__dirname, '../src/sw.js'), 'utf8');
  const calls1 = src.split('\n').filter((l) => /promoSync\(/.test(l) && !/^async function promoSync/.test(l));
  assert.equal(calls1.length, 1, calls1.join('\n'));
  assert.ok(/return promoSync\(\{ src: run\.req \? 'req' : 'night', budgetMs: o && o\.budgetMs \}\)/.test(calls1[0]));
  assert.equal((src.match(/if \(ran\) await piAfter\(\)\.catch\(\(\) => \{\}\);/g) || []).length, 2, 'אחרי startRun ואחרי resume');
  assert.ok(/out\.via = sync \? 'fail' : 'edit'/.test(src));
});

test('0.1.60: מבנה המבצעים המורכבים (promoRaw) – נשלח רק כשהשרת מבקש, בלי שמות; תקלה בו לא פוגעת בייבוא; שרת ישן – לא נשלח', async () => {
  const n = () => (srv.raws || []).length;
  for (const [mode, cnt] of [[1, true], ['fail', true], [undefined, false]]) {
    srv.raws = []; srv.piRaw = mode;
    const r = await sync({ agPvN: '19', agPvPs: '19', agPvPgMode: 'rtl' });
    assert.equal(r.st, 'ok', String(mode)); assert.equal(n() > 0, cnt, String(mode));
    assert.ok(srv.raws.every((x) => /^\d+$/.test(x.xid) && x.s.length <= 7000 && !/[א-ת]|tok_/.test(x.s)));
    if (mode === 1) assert.ok(['507', '510', '512', '513', '514', '515'].every((i) => srv.raws.some((x) => x.xid === i)) && !srv.raws.some((x) => x.xid === '502'), srv.raws.map((x) => x.xid).join());
  }
  srv.piRaw = undefined;
});
