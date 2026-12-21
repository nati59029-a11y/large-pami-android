'use strict';
// אליאקספרס, שלב G2 (aex-stock.js): מלאי חסר, "להזמין שוב", הצעות מינימום – Playwright בתוך index.html האמיתי, ברוחב 375. השרת מדומה (window.fnCall).
// הרצה: CHROME=/usr/bin/google-chrome node tests/aex-stock-ui.e2e.js   (SHOTS=/תיקייה לצילומי מסך)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');

async function run() {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 }, locale: 'he-IL' })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => typeof window.lowqOpen === 'function' && typeof window.poNewWith === 'function');
  await page.evaluate(() => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'admin', refresh: 'r', uid: 'm1', bizId: 'biz-x', name: 'מנהל', biz: { status: 'active', dataRoot: 'b', features: { aex: true } }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({});
    window.__calls = []; window.__req = [];
    window.__L = [
      { id: 'p1_b1', pid: 'p1', br: 'b1', n: 'מטען USB-C', q: 2, min: 10, at: 2, ax: { n: 'מטען USB-C מהיר', url: 'https://www.aliexpress.com/item/1.html', at: 1, way: 3, unit: 1290 } },
      { id: 'p2_b1', pid: 'p2', br: 'b1', n: 'כוסות נייר', q: 0, min: 4, at: 1 },
    ];
    window.fnCall = async (n, d) => {
      window.__calls.push([n, d]);
      if (n === 'lowqList') return { L: window.__L.slice(), mgr: true };
      if (n === 'lowqDone') return { ok: true, id: d.id };
      if (n === 'aexMinSug') return { br: '_', lead: 20, days: 30, safe: 0.2, cut: false, at: 1, L: [
        { pid: 'p1', n: 'מטען USB-C', q: 2, min: 10, minQ: 10, sold: 37, web: 10, ret: 2, net: 45, sug: 36 },
        { pid: 'p3', n: 'סוללות AA', q: 12, min: null, minQ: null, sold: 15, ret: 0, net: 15, sug: 12 },
        { pid: 'p4', n: 'כבל HDMI', q: 1, min: 5, minQ: null, sold: 3, ret: 0, net: 3, sug: 3 }] };
      if (n === 'aexMinSet') return { ok: true, n: d.L.length, same: 0, miss: 0 };
      return {};
    };
    window.aexNewReq = (lines, o) => { window.__req.push([lines, o]); };
    NAV = [{ v: 'settings' }]; render(0);
  });
  const calls = (n) => page.evaluate((x) => window.__calls.filter((c) => c[0] === x), n);
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name), fullPage: true }); };

  // לחיצה על התראה k:'lowq' = window.lowqOpen
  await page.evaluate(() => window.lowqOpen());
  await page.waitForSelector('#main [data-a=lqAgain]');
  assert.equal(await page.locator('#main [data-a=lqDone]').count(), 2);
  assert.match(await page.textContent('#main'), /יש 2 · מינימום 10/);
  await shot('aex-lowq-list.png');
  // "להזמין שוב" עם קנייה קודמת – טופס בקשה ממולא (10 − 2 − 3 בדרך = 5)
  await page.click('#main [data-a=lqAgain][data-id=p1_b1]');
  const rq = await page.evaluate(() => window.__req);
  assert.deepEqual(rq, [[[{ pn: 'מטען USB-C', n: 'מטען USB-C מהיר', qty: 5, stock: true, pid: 'p1', url: 'https://www.aliexpress.com/item/1.html', unit: 1290 }], { br: 'b1', src: 'lowq', lowq: 'p1_b1' }]]);
  // בלי aexNewReq – דרך הטיוטה של מסך הבקשה (aex-req-ui.js): V.aexNew עם שורה ממולאת
  await page.evaluate(() => { delete window.aexNewReq; });
  await page.click('#main [data-a=lqAgain][data-id=p1_b1]');
  const dr = await page.evaluate(() => ({ v: cur().v, d: window.AexReq.state.draft }));
  assert.equal(dr.v, 'aexNew');
  assert.equal(dr.d.br, 'b1'); assert.match(dr.d.reqId, /^a[0-9a-z]{10,}$/);
  assert.deepEqual(dr.d.lines, [{ n: 'מטען USB-C מהיר', url: 'https://www.aliexpress.com/item/1.html', var: '', qty: '5', unit: '12.9', stock: true, pn: 'מטען USB-C', pid: 'p1' }]);
  await page.evaluate(() => { window.AexReq.state.draft = null; window.aexNewReq = (lines, o) => { window.__req.push([lines, o]); }; window.lowqOpen(); });
  await page.waitForSelector('#main [data-a=lqAgain]');
  // בלי קנייה קודמת ובלי הרשאה להזמנות רכש (התוספת orders כבויה) – אין כפתור "להזמין שוב"
  assert.equal(await page.locator('#main [data-a=lqAgain][data-id=p2_b1]').count(), 0);
  // עם הרשאה להזמנות רכש – טיוטת הזמנת רכש ממולאת (4 − 0 = 4)
  await page.evaluate(() => { window.__po0 = window.poNewWith; window.poCan = () => true; window.poNewWith = (o) => { window.__po = o; return true; }; rerender(); });
  await page.click('#main [data-a=lqAgain][data-id=p2_b1]');
  assert.deepEqual(await page.evaluate(() => window.__po), { br: 'b1', lines: [{ pid: 'p2', n: 'כוסות נייר', qty: 4 }] });
  assert.equal((await page.evaluate(() => window.__req)).length, 1);
  assert.equal(await page.evaluate(() => window.__po0({ br: '_', lines: [] })), false); // הפונקציה האמיתית בלי הרשאה – false
  // טופל
  await page.click('#main [data-a=lqDone][data-id=p2_b1]');
  await page.waitForFunction(() => document.querySelectorAll('#main [data-a=lqDone]').length === 1);
  assert.deepEqual((await calls('lowqDone'))[0][1], { id: 'p2_b1' });

  // הצעות מינימום
  await page.evaluate(() => go('aexMinS'));
  await page.waitForSelector('#main [data-a=amsAll]');
  assert.equal(await page.locator('#main [data-a=amsOk]').count(), 3);
  assert.equal(await page.locator('#main [data-a=amsRej]').count(), 3);
  assert.match(await page.locator('#main').innerText(), /מהן 10 באתר/);
  assert.match(await page.locator('#main').innerText(), /מכירות בקופה ובאתר/);
  await page.waitForFunction(() => { const t = document.querySelector('#toast'); return !t || !t.classList.contains('on'); }, null, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(3000); // ההודעה של "טופל" נסגרת
  await shot('aex-min-sug.png');
  // שורה אחת עם תיקון
  await page.fill('#main input[data-i=amsQ][data-k=p1]', '30');
  await page.click('#main [data-a=amsOk][data-k=p1]');
  await page.waitForFunction(() => document.querySelectorAll('#main [data-a=amsOk]').length === 2);
  assert.deepEqual((await calls('aexMinSet'))[0][1], { L: [{ pid: 'p1', min: 30 }] });
  // ערך לא תקין – בלי קריאה
  await page.fill('#main input[data-i=amsQ][data-k=p3]', '2.5');
  await page.click('#main [data-a=amsAll]');
  assert.equal((await calls('aexMinSet')).length, 1);
  await page.fill('#main input[data-i=amsQ][data-k=p3]', '12');
  // הסרת סימון אחד ואישור המסומנים
  await page.uncheck('#main input[data-c=amsOn][data-k=p4]');
  await page.click('#main [data-a=amsAll]');
  await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'aexMinSet').length === 2);
  assert.deepEqual((await calls('aexMinSet'))[1][1], { L: [{ pid: 'p3', min: 12 }] });
  await page.waitForFunction(() => document.querySelectorAll('#main [data-a=amsOk]').length === 1);
  // "דחה" – השורה יורדת, ההצעה נשלחת עם op:'rej', הערה על הצעות שנדחו
  await page.click('#main [data-a=amsRej][data-k=p4]');
  await page.waitForFunction(() => document.querySelectorAll('#main [data-a=amsOk]').length === 0);
  assert.deepEqual((await calls('aexMinSet'))[2][1], { op: 'rej', L: [{ pid: 'p4', sug: 3 }] });
  assert.match(await page.locator('#main').innerText(), /1 הצעות שנדחו לא מוצגות/);

  assert.deepEqual(errs, []);
  await browser.close();
  console.log('aex-stock-ui: OK');
}
run().catch((e) => { console.error(e); process.exit(1); });
