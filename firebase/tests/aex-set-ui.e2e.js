'use strict';
// אליאקספרס, שלב C (aex-set.js): מסכי הגדרות והרשאות – בדיקת Playwright בתוך index.html האמיתי, ברוחב טלפון (390). השרת מדומה (window.fnCall).
// הרצה: CHROME=/usr/bin/google-chrome node tests/aex-set-ui.e2e.js   (SHOTS=/תיקייה לצילומי מסך)
// מכסה: הכול מוסתר כשהתוספת כבויה; כניסה מההגדרות ומ"עובדים"; סכומים ש"ח→אגורות; ריק=null; הסרת הרשאה; שגיאות בעברית; לא נשלח השדה on.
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
  await page.waitForFunction(() => !!window.AexSet);
  await page.evaluate(() => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'admin', refresh: 'r', uid: 'm1', bizId: 'biz-x', name: 'מנהל', biz: { status: 'active', dataRoot: 'b', features: { aex: true } }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({});
    window.__calls = []; window.__fail = null;
    const cfg = { noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20 };
    window.__rows = [{ uid: 'w1', name: 'דנה', lv: 'buy', item: 15000, buy: 50000, mon: 100000, set: { item: 15000, buy: null, mon: null }, used: 12345 }, { uid: 'w2', name: 'יוסי', lv: null, item: null, buy: null, mon: null, set: null, used: 0 }];
    window.fnCall = async (n, d) => {
      window.__calls.push([n, d]);
      if (window.__fail) { const e = new Error(window.__fail); e.reason = 'bad-amount'; throw e; }
      if (n === 'aexUsers') return { cfg, month: '2026-12', rows: window.__rows, canSet: true };
      if (n === 'aexCfgSet') return Object.assign({ ok: true }, cfg, d);
      if (n === 'aexUserSet') return { ok: true };
      return {};
    };
    NAV = [{ v: 'settings' }]; render(0);
  });
  const calls = (n) => page.evaluate((x) => window.__calls.filter((c) => c[0] === x), n);
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name), fullPage: true }); };

  // כניסה מההגדרות
  assert.equal(await page.locator('#main [data-v=aexSet]').count(), 1, 'כרטיס כניסה בהגדרות');
  await page.click('#main [data-v=aexSet]');
  await page.waitForSelector('#main form[data-f=aexCF]');
  assert.equal(await page.inputValue('input[name=noAprMax]'), '500');
  assert.equal(await page.inputValue('input[name=defItem]'), '200');
  assert.equal(await page.inputValue('input[name=defMon]'), '1000');
  assert.equal(await page.locator('#main [data-v=aexU]').count(), 2, 'שורה לכל עובד');
  await shot('aex-set-settings.png');

  // שמירת הגדרות: שקלים -> אגורות, בלי השדה on
  await page.fill('input[name=noAprMax]', '350.5'); await page.fill('input[name=lead]', '14');
  await page.click('form[data-f=aexCF] button');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexCfgSet'));
  let c = (await calls('aexCfgSet'))[0][1];
  assert.deepEqual(c, { noAprMax: 35050, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 14, dsp: 10, sup: null }); // dsp – שלב F: תזכורת מחלוקת
  assert.ok(!('on' in c), 'לא נשלח on');
  // סכום לא תקין – הודעה בעברית ובלי קריאה
  await page.fill('input[name=defBuy]', '12.345');
  await page.click('form[data-f=aexCF] button');
  await page.waitForSelector('#toast, .toast', { state: 'attached' }).catch(() => {});
  assert.equal((await calls('aexCfgSet')).length, 1, 'סכום עם 3 ספרות נדחה');

  // מסך עובד
  await page.evaluate(() => go('aexU', 'w1'));
  await page.waitForSelector('#main form[data-f=aexUF]');
  assert.equal(await page.inputValue('select[name=lv]'), 'buy');
  assert.equal(await page.inputValue('input[name=item]'), '150');
  assert.equal(await page.inputValue('input[name=buy]'), '');
  assert.equal(await page.getAttribute('input[name=buy]', 'placeholder'), 'ברירת מחדל: 500');
  await shot('aex-set-employee.png');
  await page.fill('input[name=mon]', '800');
  await page.click('form[data-f=aexUF] button.grow:not(.g)');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexUserSet'));
  c = (await calls('aexUserSet'))[0][1];
  assert.deepEqual(c, { uid: 'w1', lv: 'buy', item: 15000, buy: null, mon: 80000 });
  // הסרת הרשאה
  await page.evaluate(() => go('aexU', 'w1'));
  await page.waitForSelector('[data-a=aexUOff]');
  await page.click('[data-a=aexUOff]');
  await page.waitForSelector('#dlg[open]');
  await page.locator('#dlg button', { hasText: 'כן, הסר' }).click();
  await page.waitForFunction(() => window.__calls.filter((x) => x[0] === 'aexUserSet').length === 2);
  assert.deepEqual((await calls('aexUserSet'))[1][1], { uid: 'w1', lv: null });

  // שגיאת שרת מוצגת בעברית (לא נתקע)
  await page.evaluate(() => { window.__fail = null; });
  await page.evaluate(() => go('aexU', 'w2'));
  await page.waitForSelector('#main form[data-f=aexUF]');
  await page.evaluate(() => { window.__fail = 'העובד לא נמצא או לא פעיל בעסק'; });
  await page.selectOption('select[name=lv]', 'free');
  await page.click('form[data-f=aexUF] button.grow:not(.g)');
  await page.waitForFunction(() => /לא פעיל בעסק/.test(document.body.textContent));

  // כניסה מכרטיס העובד (מסך "עובדים")
  const link = await page.evaluate(() => { ADM.staff = [{ uid: 'w1', name: 'דנה', email: 'a@b.co', role: 'worker', active: true }]; NAV = [{ v: 'staff' }]; render(0); return !!document.querySelector('#main [data-v=aexU][data-arg=w1]'); });
  assert.ok(link, 'כפתור אליאקספרס בשורת העובד');

  // תוספת כבויה – הכול מוסתר
  await page.evaluate(() => { SY.biz.features.aex = false; NAV = [{ v: 'settings' }]; render(0); });
  assert.equal(await page.locator('#main [data-v=aexSet]').count(), 0, 'אין כרטיס בהגדרות');
  assert.equal(await page.evaluate(() => !!document.querySelector('[data-v=aexU]')), false);
  await page.evaluate(() => { NAV = [{ v: 'staff' }]; render(0); });
  assert.equal(await page.locator('#main [data-v=aexU]').count(), 0, 'אין כפתור בעובדים');
  await page.evaluate(() => { NAV = [{ v: 'aexSet' }]; render(0); });
  assert.match(await page.textContent('#main'), /לא פעילה/);
  // עובד (לא מנהל) לא רואה
  await page.evaluate(() => { SY.biz.features.aex = true; SY.role = 'worker'; NAV = [{ v: 'aexSet' }]; render(0); });
  assert.match(await page.textContent('#main'), /לא פעילה/);

  assert.deepEqual(errs, [], 'אין שגיאות JavaScript');
  await browser.close();
  console.log('aex-set-ui: OK');
}
run().catch((e) => { console.error(e); process.exit(1); });
