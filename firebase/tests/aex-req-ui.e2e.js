'use strict';
// אליאקספרס, שלב E (aex-req-ui.js): מסכי התהליך – Playwright בתוך index.html האמיתי, ברוחב טלפון (390). השרת ותוסף התשלום מדומים.
// הרצה: CHROME=/usr/bin/google-chrome node tests/aex-req-ui.e2e.js   (SHOTS=/תיקייה לצילומי מסך)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');

async function run() {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => !!window.AexReq);
  await page.evaluate(() => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'worker', refresh: 'r', uid: 'w1', bizId: 'biz-x', name: 'דנה', biz: { status: 'active', dataRoot: 'b', features: { aex: true } }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({});
    window.__calls = []; window.__fail = null; window.__off = false;
    window.__me = { on: true, mgr: false, lv: 'buy', noAprMax: 50000, month: '2026-12', used: 12000, item: 20000, buy: 50000, mon: 100000 };
    const now = Date.now();
    window.__reqs = {
      r1aaaaaaaa: { id: 'r1aaaaaaaa', st: 'ok', by: 'w1', byName: 'דנה', br: '_', n: 'מגן לטלפון', cnt: 1, est: 3000, apr: 3000, need: 'ok', at: now, upd: now },
      r2bbbbbbbb: { id: 'r2bbbbbbbb', st: 'wait', by: 'w1', byName: 'דנה', br: '_', n: 'מצלמה', cnt: 2, est: 90000, apr: 0, need: 'apr', why: 'buy', at: now - 1000, upd: now },
      r3cccccccc: { id: 'r3cccccccc', st: 'done', by: 'w1', byName: 'דנה', br: '_', n: 'כבל USB', cnt: 1, est: 2000, paid: 2100, o: 'r3cccccccc', sh: [{ st: 'way' }], at: now - 5000, upd: now },
    };
    const full = (id) => {
      const r = window.__reqs[id];
      const lines = [{ n: r.n, url: 'https://www.aliexpress.com/item/1005.html', qty: 2, unit: r.est / 2, est: r.est, stock: id === 'r3cccccccc', var: 'שחור' }];
      const req = { id, st: r.st, by: r.by, byName: r.byName, br: r.br, lines, est: r.est, apr: r.apr, need: r.need, why: r.why, at: r.at, note: '' };
      let ord = null;
      if (r.st === 'done') { req.o = id; req.done = { paid: 2100, no: 'AB12345678' }; ord = { id, no: 'AB12345678', lines: [{ n: r.n, qty: 2, amt: 2100, sh: window.__sh || { st: 'way', tn: 'LP0012345678CN' } }], h: [{ i: 0, st: 'way', tn: 'LP0012345678CN', at: now, name: 'דנה' }] }; }
      return { req, ord, log: [{ t: now, name: 'דנה', act: 'req', note: '1 שורות' }], mgr: SY.role === 'admin' };
    };
    window.AexBrowserOpened = [];
    window.fnCall = async (n, d) => {
      window.__calls.push([n, d]);
      if (window.__off) { const e = new Error('אין חיבור לאינטרנט'); e.offline = true; throw e; }
      if (window.__fail) { const e = new Error(window.__fail); e.reason = 'bad-st'; throw e; }
      if (n === 'aexMe') return window.__me;
      if (n === 'aexList') return { L: Object.values(window.__reqs).filter((r) => !d.st || r.st === d.st), mgr: SY.role === 'admin' };
      if (n === 'aexGet') return full(d.id);
      if (n === 'aexReq') { window.__reqs[d.reqId] = { id: d.reqId, st: 'ok', by: 'w1', byName: 'דנה', br: '_', n: d.lines[0].n || 'x', cnt: d.lines.length, est: 1000, apr: 1000, need: 'ok', at: Date.now() }; return { ok: true, id: d.reqId, st: 'ok', need: 'ok', est: 1000 }; }
      if (n === 'aexStart') { window.__reqs[d.id].st = 'open'; return { ok: true, st: 'open', urls: ['https://www.aliexpress.com/item/1005.html'] }; }
      if (n === 'aexDone') { window.__reqs[d.id].st = 'done'; return { ok: true, id: d.id }; }
      if (n === 'aexAct') { const m = { ok: 'ok', rej: 'rej', cx: 'cx', none: 'ok', qty: window.__reqs[d.id].st }; window.__reqs[d.id].st = m[d.act]; return { ok: true }; }
      if (n === 'aexShip') { window.__sh = { st: d.st || 'way', tn: d.tn || 'LP0012345678CN' }; return { ok: true }; }
      if (n === 'lowqList') return { L: [{ id: 'q1' }, { id: 'q2' }], mgr: false };
      return {};
    };
    window.__ox = window.__ox || {}; window.__loaded = 0;
    window.__oxLoadAll = async () => { window.__loaded++; window.__ox.P = [{ id: 'p1', name: 'כבל USB' }, { id: 'p2', name: 'מגן' }]; };
    // תוסף התשלום מדומה: AexBrowser.avail / open
    AexBrowser.avail = () => true;
    AexBrowser.open = async (u) => { window.AexBrowserOpened.push(u); return { closed: true, order: true, seen: [] }; };
    NAV = [{ v: 'home' }]; render(0);
  });
  const calls = (n) => page.evaluate((x) => window.__calls.filter((c) => c[0] === x), n);
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name), fullPage: true }); };
  const toastTxt = () => page.evaluate(() => [...document.querySelectorAll('.toast')].map((e) => e.textContent).join('|'));

  // כפתור במסך הבית אחרי טעינת aexMe
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => render(0));
  assert.equal(await page.locator('#main [data-a=aexGo]').count(), 1, 'כפתור אליאקספרס בבית');

  // רשימה
  await page.evaluate(() => go('aex'));
  await page.waitForSelector('#main [data-v=aexC]');
  assert.equal(await page.locator('#main [data-v=aexC]').count(), 3);
  assert.match(await page.textContent('#main'), /נשאר החודש: 880 ₪/);
  await page.click('[data-a=aexFlt][data-k=wait]');
  assert.equal(await page.locator('#main [data-v=aexC]').count(), 1, 'סינון לפי מצב');
  await page.click('[data-a=aexFlt][data-k=all]');
  await shot('aex-req-list.png');

  // בקשה חדשה: בדיקות תקינות + שליחה
  await page.click('#main [data-v=aexNew]');
  await page.waitForSelector('#aexF');
  await page.fill('input[name=unit0]', '10');
  await page.click('#aexF button:not([type=button])');
  assert.equal((await calls('aexReq')).length, 0, 'בלי שם/קישור – לא נשלח');
  await page.fill('input[name=url0]', 'https://evil.example.com/x');
  await page.fill('input[name=n0]', 'מגן');
  await page.click('#aexF button:not([type=button])');
  assert.equal((await calls('aexReq')).length, 0, 'קישור לא של אליאקספרס נדחה');
  await page.fill('input[name=url0]', 'https://www.aliexpress.com/item/1005001.html');
  await page.fill('input[name=n0]', 'מגן לטלפון');
  await page.fill('input[name=qty0]', '3');
  await page.fill('input[name=unit0]', '30.5');
  assert.match(await page.textContent('#aexEst'), /91\.5 ₪.*בתוך התקרה/);
  await page.click('[data-a=aexAdd]');
  assert.equal(await page.locator('[data-aexl]').count(), 2, 'שורה שנייה, והראשונה נשמרה');
  assert.equal(await page.inputValue('input[name=n0]'), 'מגן לטלפון');
  await page.fill('input[name=n1]', 'כבל');
  await page.fill('input[name=unit1]', '250');
  assert.match(await page.textContent('#aexEst'), /מחיר ליחידה מעל/);
  await shot('aex-req-new.png');
  await page.fill('input[name=unit1]', '5');
  await page.check('input[name=stock1]');
  // ללא אינטרנט – טיוטה נשמרת
  await page.evaluate(() => { window.__off = true; });
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { value: false, configurable: true }); });
  await page.click('#aexF button:not([type=button])');
  assert.match(await toastTxt(), /אין חיבור/);
  assert.equal((await calls('aexReq')).length, 0);
  assert.ok(await page.evaluate(() => !!localStorage.getItem('aexdraft:biz-x:w1')), 'טיוטה מקומית');
  await page.evaluate(() => { window.__off = false; Object.defineProperty(navigator, 'onLine', { value: true, configurable: true }); });
  // לחיצה כפולה – קריאה אחת, אותו reqId
  await page.evaluate(() => { const f = document.getElementById('aexF'); const b = f.querySelector('button:not([type=button])'); b.click(); b.click(); });
  await page.waitForSelector('#main [data-a=aexPay]');
  const rq = await calls('aexReq');
  assert.equal(rq.length, 1, 'לחיצה כפולה = בקשה אחת');
  assert.deepEqual(rq[0][1].lines.map((l) => [l.qty, l.unit, !!l.stock]), [[3, 3050, false], [1, 500, true]]);
  assert.match(rq[0][1].reqId, /^[A-Za-z0-9_-]{8,40}$/);
  assert.equal(await page.evaluate(() => localStorage.getItem('aexdraft:biz-x:w1')), null, 'טיוטה נמחקה אחרי שליחה');

  // כרטיס: תשלום ← "בוצעה קנייה?"
  await page.evaluate(() => go('aexC', 'r1aaaaaaaa'));
  await page.waitForSelector('#main [data-a=aexPay]');
  await shot('aex-req-card.png');
  await page.click('#main [data-a=aexPay]');
  await page.waitForSelector('form[data-f=aexDoneF]');
  assert.deepEqual(await page.evaluate(() => window.AexBrowserOpened), ['https://www.aliexpress.com/item/1005.html']);
  assert.equal((await calls('aexStart')).length, 1);
  await shot('aex-req-done.png');
  await page.fill('input[name=paid]', '31.2');
  await page.fill('input[name=no]', 'AB12345678');
  await page.click('form[data-f=aexDoneF] button.grow:not(.g)');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexDone'));
  const dn = (await calls('aexDone'))[0][1];
  assert.deepEqual([dn.id, dn.paid, dn.no], ['r1aaaaaaaa', 3120, 'AB12345678']);
  // "לא בוצעה"
  await page.evaluate(() => { window.__reqs.r1aaaaaaaa.st = 'ok'; window.AexReq.state.cards = {}; go('aexC', 'r1aaaaaaaa'); });
  await page.waitForSelector('#main [data-a=aexPay]');
  await page.evaluate(() => { window.__reqs.r1aaaaaaaa.st = 'open'; window.AexReq.state.cards = {}; });
  await page.evaluate(() => { cur().v === 'aexC' && rerender(); });
  await page.waitForSelector('#main [data-a=aexNone]');
  await page.click('#main [data-a=aexNone]');
  await page.waitForSelector('#dlg[open]');
  await page.locator('#dlg button', { hasText: 'כן, לא בוצעה' }).click();
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexAct' && c[1].act === 'none'));

  // מעקב משלוח: פתיחת מעקב בתוך AexBrowser, והגיע
  await page.evaluate(() => { window.__sh = null; window.AexReq.state.cards = {}; go('aexC', 'r3cccccccc'); });
  await page.waitForSelector('#main [data-a=aexTrk]');
  await shot('aex-req-ship.png');
  await page.click('#main [data-a=aexTrk]');
  await page.waitForFunction(() => window.AexBrowserOpened.length === 2);
  const trk = await page.evaluate(() => window.AexBrowserOpened[1]);
  assert.equal(trk, 'https://track.aliexpress.com/logisticsdetail.htm?tradeId=AB12345678');
  assert.ok(await page.evaluate((u) => AexBrowser.urlOk(u), trk));
  await page.selectOption('form[data-f=aexShipF] select[name=st]', 'il');
  await page.click('form[data-f=aexShipF] button');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexShip'));
  assert.deepEqual((await calls('aexShip'))[0][1], { o: 'r3cccccccc', i: 0, st: 'il', tn: 'LP0012345678CN' });
  await page.waitForSelector('#main [data-a=aexArr]');
  await page.click('#main [data-a=aexArr]');
  await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'aexShip').length === 2);
  assert.deepEqual((await calls('aexShip'))[1][1], { o: 'r3cccccccc', i: 0, st: 'arr' });

  // הזמן שוב
  await page.click('#main [data-a=aexAgain]');
  await page.waitForSelector('#aexF');
  assert.equal(await page.inputValue('input[name=n0]'), 'כבל USB');
  assert.equal(await page.inputValue('input[name=qty0]'), '2');
  assert.equal(await page.inputValue('input[name=unit0]'), '10');

  // pid נשמר ב"הזמן שוב" ו-aexNewReq; קטלוג נטען לבד
  await page.evaluate(() => { window.AexReq.state.draft = null; window.aexNewReq([{ n: 'כבל', qty: 2, unit: 1000, stock: true, pid: 'p1' }], {}); });
  await page.waitForSelector('#aexF');
  await page.waitForFunction(() => window.__loaded === 1);
  assert.equal(await page.inputValue('input[name=pn0]'), 'כבל USB');
  await page.fill('input[name=n0]', 'כבל');
  await page.fill('input[name=url0]', 'https://www.aliexpress.com/item/1.html');
  assert.equal(await page.evaluate(() => window.AexReq.state.draft.lines[0].pid), 'p1', 'pid נשמר');
  await page.fill('input[name=pn0]', '');
  assert.equal(await page.evaluate(() => window.AexReq.state.draft.lines[0].pid), '', 'ריקון בחירה מנקה');
  await page.evaluate(() => { window.AexReq.state.draft = null; localStorage.clear(); NAV = [{ v: 'home' }]; render(0); });
  await page.waitForFunction(() => window.AexReq.state.lq === 2);
  await page.evaluate(() => render(0));
  assert.match(await page.textContent('#main'), /מלאי חסר \(2\)/);
  // מנהל: מרכז האישורים, אישור / דחייה
  await page.evaluate(() => { SY.role = 'admin'; SY.uid = 'm1'; window.__me = { on: true, mgr: true, lv: 'free', noAprMax: 50000, month: '2026-12', used: 0 }; window.AexReq.reset(); window.AexReq.state.draft = null; localStorage.clear(); });
  const hub = await page.evaluate(async () => { window.AexReq.state.me = await fnCall('aexMe', {}); window.__secAexH(); await new Promise((r) => setTimeout(r, 300)); return window.__secAexH(); });
  assert.match(hub, /בקשות אליאקספרס לאישור \(1\)/);
  assert.match(hub, /data-a="aexQOk" data-id="r2bbbbbbbb"/);
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<div id="hubT" style="display:none"></div>'); });
  await page.evaluate(() => go('aexC', 'r2bbbbbbbb'));
  await page.waitForSelector('#main [data-a=aexOk]');
  await shot('aex-req-mgr.png');
  await page.click('#main [data-a=aexRej]');
  await page.waitForSelector('form[data-f=aexRejF]');
  await page.locator('form[data-f=aexRejF] input[value="אין צורך כרגע"]').check();
  await page.click('form[data-f=aexRejF] button.r');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexAct' && c[1].act === 'rej'));
  assert.equal((await calls('aexAct')).find((c) => c[1].act === 'rej')[1].why, 'אין צורך כרגע');
  // שינוי כמות
  await page.evaluate(() => { window.__reqs.r2bbbbbbbb.st = 'wait'; window.AexReq.state.cards = {}; });
  await page.evaluate(() => rerender());
  await page.waitForSelector('#main [data-a=aexQty]');
  await page.click('#main [data-a=aexQty]');
  await page.fill('form[data-f=aexQtyF] input[name=q0]', '1');
  await page.click('form[data-f=aexQtyF] button.grow:not(.g)');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexAct' && c[1].act === 'qty'));
  assert.deepEqual((await calls('aexAct')).find((c) => c[1].act === 'qty')[1].lines, [{ i: 0, qty: 1 }]);
  // התראה
  await page.evaluate(() => { window.aexReqOpen('r2bbbbbbbb'); });
  assert.equal(await page.evaluate(() => cur().v), 'aexC');

  // כשהתוספת כבויה / אין הרשאה – הכול מוסתר
  await page.evaluate(() => { SY.biz.features.aex = false; NAV = [{ v: 'home' }]; render(0); });
  assert.equal(await page.locator('#main [data-a=aexGo]').count(), 0);
  assert.equal(await page.evaluate(() => window.__secAexH()), '');
  await page.evaluate(() => { NAV = [{ v: 'aex' }]; render(0); });
  assert.match(await page.textContent('#main'), /לא פעילה/);
  await page.evaluate(() => { SY.biz.features.aex = true; SY.role = 'worker'; window.AexReq.reset(); window.__me = { on: true, mgr: false, lv: 'look' }; NAV = [{ v: 'home' }]; render(0); });
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => render(0));
  assert.equal(await page.locator('#main [data-a=aexGo]').count(), 0, 'חיפוש בלבד – בלי כפתור');
  await page.evaluate(() => { NAV = [{ v: 'aex' }]; render(0); });
  assert.match(await page.textContent('#main'), /אין לך הרשאה/);
  // כרטיס "בדיקה זמנית" הוסר מההגדרות
  await page.evaluate(() => { SY.role = 'admin'; NAV = [{ v: 'settings' }]; render(0); });
  assert.ok(!/בדיקה זמנית/.test(await page.textContent('#main')));

  assert.deepEqual(errs, [], 'אין שגיאות JavaScript');
  await browser.close();
  console.log('aex-req-ui: OK');
}
run().catch((e) => { console.error(e); process.exit(1); });
