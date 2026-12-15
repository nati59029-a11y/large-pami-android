'use strict';
// מחשב קופה נעול ומוכר בקוד (pos-lock.js, 16.12.2026) – בדיקת Playwright בתוך index.html האמיתי (file://), ברוחב מחשב (1280).
// הרצה: node tests/pos-lock-ui.e2e.js   (צריך playwright). השרת מדומה (window.fnCall), הנתונים – המדומים של הקופה (כמו pos-sale-ui.e2e.js).
// מכסה: הדלקה רק כשיש קוד בעלים; בזמן נעילה רק pos / posClk / posShift (כל מסך אחר מוחזר לקופה), הסתרת התפריטים וכפתורי הכותרת,
// "חזרה" לא יוצאת, התנתקות חסומה (בדפדפן היא מוחקת את כל האחסון), קוד מוכר לפני תשלום והשם בפס העליון ובקבלה, פתיחה בקוד הבעלים.
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');

async function run() {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'he-IL' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.addInitScript(() => { try { localStorage.removeItem('lp-pos-mock-v2'); localStorage.setItem('lp-pos-mock-role', 'cashier'); } catch (e) {} });
  await page.addInitScript(() => { let v; Object.defineProperty(window, 'PosData', { configurable: true, get: () => v, set: (x) => { if (x && x.isMock === false) return; v = x; } }); });
  await page.goto(URL);
  await page.waitForFunction(() => typeof window.posOpen === 'function' && !!window.PosData && !!window.PosLock);
  // עובד מחובר (החשבון הייעודי "קופה": רק הרשאת קופה) בעסק עם התוספת. השרת מדומה
  await page.evaluate(() => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    window.Devices = undefined;
    SY = { role: 'worker', refresh: 'r', uid: 'kupa1', bizId: 'biz-lk', name: 'קופה', biz: { status: 'active', dataRoot: 'b', features: { pos: true } }, perms: { pos: true }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({}); // מצב האפליקציה (נטען בכניסה רגילה)
    fsx = async () => { const e = new Error('אין חיבור לאינטרנט'); e.offline = true; throw e; }; // אין שרת – קריאות המסד נכשלות כמו בלי רשת
    window.__calls = [];
    window.__own = false;
    window.fnCall = async (n, d) => {
      window.__calls.push([n, d]);
      const fail = (m, r) => { const e = new Error(m); e.reason = r; throw e; };
      if (n === 'posAuth' && d.op === 'owner') { if (d.pin == null) return { ok: true, has: window.__own }; if (d.pin === '4826') return { ok: true }; fail('קוד שגוי. נותרו 4 ניסיונות', 'bad-pin'); }
      if (n === 'posAuth' && d.op === 'seller') { if (d.code === '2580') return { ok: true, card: 'e1', name: 'דנה', tok: 'aaaaaaaaaaaaaaaaaaaaaaaa.bbbb', exp: Date.now() + 3600000 }; fail('קוד שגוי. נותרו 4 ניסיונות', 'bad-code'); }
      return {};
    };
    NAV = [{ v: 'pos' }]; render(0);
  });
  const st = () => page.evaluate(() => ({ v: cur().v, n: NAV.length, lock: document.body.classList.contains('pos-lock'), bar: !!document.getElementById('plkBar'), on: PosLock.on() }));

  // מסך הקופה טוען את רשימת הקופות מהשרת (כאן אין שרת – נגמר בשגיאה ו"נסה שוב")
  await page.waitForFunction(() => !/טוען/.test(document.getElementById('main').textContent), null, { timeout: 30000 });
  // לא נעול: כרטיס "מחשב קופה נעול" במסך הקופה; בלי קוד בעלים – לא ננעל
  assert.equal(await page.locator('#main [data-a=plkOn]').count(), 1, 'כרטיס הנעילה');
  await page.click('#main [data-a=plkOn]');
  await page.waitForTimeout(100);
  assert.equal((await st()).on, false, 'בלי קוד בעלים – לא ננעל');
  // עם קוד בעלים – אישור ונעילה
  await page.evaluate(() => { window.__own = true; });
  await page.click('#main [data-a=plkOn]');
  await page.waitForSelector('#dlg[open]');
  await page.locator('#dlg button', { hasText: 'נעילה' }).last().click();
  await page.waitForFunction(() => PosLock.on());
  let s = await st();
  assert.deepEqual([s.v, s.lock, s.bar], ['pos', true, true]);
  assert.ok(JSON.parse(await page.evaluate(() => localStorage.getItem('lp-pos-lock')))['biz-lk'].on, 'נשמר לעסק');

  // תפריטים וכפתורי כותרת מוסתרים
  for (const sel of ['#dside', 'nav.bar', 'header.top [data-v=settings]']) {
    const vis = await page.evaluate((q) => { const e = document.querySelector(q); return !!e && getComputedStyle(e).display !== 'none'; }, sel);
    assert.equal(vis, false, 'מוסתר: ' + sel);
  }
  // מעבר למסך שלא מותר – חוזר לקופה; מותר – נפתח
  for (const v of ['settings', 'home', 'wk', 'posAdm', 'posStaff', 'more']) {
    await page.evaluate((x) => go(x), v);
    assert.equal((await st()).v, 'pos', 'נחסם: ' + v);
  }
  await page.evaluate(() => { NAV = [{ v: 'home' }, { v: 'inc' }]; render(0); });
  s = await st(); assert.deepEqual([s.v, s.n], ['pos', 1], 'רשימת מסכים ישנה מתנקה');
  await page.click('#plkBar [data-v=posClk]');
  assert.equal((await st()).v, 'posClk');
  await page.evaluate(() => goBack());
  assert.equal((await st()).v, 'pos');
  assert.equal(await page.evaluate(() => goBack()), true, '"חזרה" בקופה לא יוצאת');
  assert.equal((await st()).v, 'pos');
  // לחיצה על כפתור מחוץ לתוכן (כותרת) – נחסמת גם אם הוצג
  await page.evaluate(() => { const b = document.querySelector('header.top [data-v=settings]'); b.style.setProperty('display', 'inline-block', 'important'); });
  await page.evaluate(() => document.querySelector('header.top [data-v=settings]').click());
  assert.equal((await st()).v, 'pos', 'כפתור הגדרות בכותרת נחסם');
  // התנתקות חסומה – האחסון נשאר
  await page.evaluate(() => ACT.syOut());
  assert.ok(await page.evaluate(() => localStorage.getItem('lp-pos-lock')), 'ההתנתקות לא מחקה את האחסון');
  assert.equal(await page.evaluate(() => !!document.querySelector('#dlg[open]')), false, 'אין חלון התנתקות');

  // מסך המכירה: בלי מוכר – חלון קוד מוכר; קוד שגוי – הודעה; נכון – "מוכר: דנה"
  await page.evaluate(() => window.posOpen());
  await page.waitForSelector('#pos .pos-modal[aria-label="קוד מוכר"]');
  for (const k of '1357') await page.keyboard.press(k);
  await page.waitForSelector('#pos .pos-modal[aria-label="קוד מוכר"] .pos-err');
  assert.match(await page.locator('#pos .pos-modal .pos-err').innerText(), /קוד שגוי/);
  for (const k of '2580') await page.keyboard.press(k);
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal[aria-label="קוד מוכר"]'));
  await page.waitForFunction(() => /מוכר: דנה/.test(document.querySelector('#posTop .pos-who').textContent));
  const sc = (await page.evaluate(() => window.__calls.filter((c) => c[1] && c[1].op === 'seller').map((c) => c[1].code)));
  assert.deepEqual(sc, ['1357', '2580']);
  assert.equal(await page.evaluate(() => POS_DEBUG.S.sess.cashier.no), 'דנה', 'הקבלה ("קופאי …") – שם המוכר');
  const cur0 = await page.evaluate(() => { const L = window.PosLock.seller(); return L && { card: L.card, name: L.name, tok: L.tok }; });
  assert.deepEqual(cur0, { card: 'e1', name: 'דנה', tok: 'aaaaaaaaaaaaaaaaaaaaaaaa.bbbb' });
  // החלפת מוכר מהפס העליון
  await page.click('#posTop [data-plk=sel]');
  await page.waitForSelector('#pos .pos-modal[aria-label="קוד מוכר"]');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('#pos .pos-modal[aria-label="קוד מוכר"]'));
  // 15 דקות בלי שימוש – המוכר מתנקה
  await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('lp-pos-seller')); o.last = Date.now() - 16 * 60000; localStorage.setItem('lp-pos-seller', JSON.stringify(o)); });
  await page.evaluate(() => window.posClose());
  await page.waitForFunction(() => !document.getElementById('pos'));
  await page.reload();
  await page.waitForFunction(() => typeof window.posOpen === 'function' && !!window.PosLock);
  await page.evaluate(() => { document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'worker', refresh: 'r', uid: 'kupa1', bizId: 'biz-lk', name: 'קופה', biz: { status: 'active', dataRoot: 'b', features: { pos: true } }, perms: { pos: true }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({}); // מצב האפליקציה (נטען בכניסה רגילה)
    fsx = async () => { const e = new Error('אין חיבור לאינטרנט'); e.offline = true; throw e; }; // אין שרת – קריאות המסד נכשלות כמו בלי רשת
    window.fnCall = async (n, d) => { if (n === 'posAuth' && d.op === 'owner' && d.pin === '4826') return { ok: true }; const e = new Error('קוד שגוי'); e.reason = 'bad-pin'; throw e; };
    NAV = [{ v: 'home' }]; render(0); });
  s = await st(); assert.deepEqual([s.v, s.lock, s.on], ['pos', true, true], 'הנעילה נשמרת אחרי טעינה מחדש');
  assert.equal(await page.evaluate(() => PosLock.seller()), null, 'מוכר ישן (15 דקות) נוקה');

  // פתיחה: קוד שגוי – נשאר נעול; קוד הבעלים – נפתח והצעה להתנתק
  await page.click('#plkBar [data-a=plkUn]');
  await page.fill('#dlg input[name=pin]', '1111');
  await page.click('#dlg form button');
  await page.waitForTimeout(150);
  assert.equal((await st()).on, true, 'קוד שגוי – נשאר נעול');
  await page.fill('#dlg input[name=pin]', '4826');
  await page.click('#dlg form button');
  await page.waitForFunction(() => !PosLock.on());
  assert.equal(await page.locator('#dlg[open] [data-a=syOut]').count(), 1, 'הצעה להתנתק');
  s = await st(); assert.deepEqual([s.lock, s.bar], [false, false]);
  await page.evaluate(() => { go('more'); });
  assert.equal((await st()).v, 'more', 'אחרי הפתיחה – ניווט רגיל');

  assert.deepEqual(errs.filter((e) => !/fetch|Failed to|network|NetworkError|ERR_/i.test(e)), [], 'שגיאות JS בדף');
  await browser.close();
  console.log('ok lock 1280');
}

run().then(() => console.log('PASS')).catch((e) => { console.error(e); process.exit(1); });
