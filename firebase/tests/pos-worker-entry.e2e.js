'use strict';
// 15.12.2026: עובד עם הרשאת קופה בלבד (משתמש הקופה למחשב) – יש כניסה לקופה בראש "עוד" (wkMore) ובראש מסך הבית של העובד (wk).
// הרצה: node tests/pos-worker-entry.e2e.js (צריך playwright). בלי שרת – כמו pos-lock-ui.e2e.js
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');
(async () => {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'he-IL' })).newPage();
  await page.addInitScript(() => { try { localStorage.setItem('lp-pos-mock-role', 'cashier'); } catch (e) {} });
  await page.goto(URL);
  await page.waitForFunction(() => typeof window.posOpen === 'function' && typeof V.wkMore === 'function');
  const has = (v, perms) => page.evaluate(([v, perms]) => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'worker', refresh: 'r', uid: 'kupa1', bizId: 'biz-lk', name: 'קופה', biz: { status: 'active', dataRoot: 'b', features: { pos: true } }, perms, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({}); fsx = async () => { const e = new Error('offline'); e.offline = true; throw e; };
    const r = V[v](); return typeof r.h === 'string' && r.h.includes('data-v="pos"');
  }, [v, perms]);
  assert.equal(await has('wkMore', { pos: true }), true, 'עוד – יש קופה');
  assert.equal(await has('wk', { pos: true }), true, 'בית העובד – יש קופה');
  assert.equal(await has('wkMore', { pos: false }), false, 'בלי הרשאת קופה – אין');
  assert.equal(await has('wk', { pos: false }), false, 'בלי הרשאת קופה – אין (בית)');
  // 15.12.2026: משתמש קופה בלי מייל בוחר צבעי תצוגה למחשב שלו; עובד רגיל – לא
  const ds = (email) => page.evaluate((email) => {
    SY.email = email; localStorage.removeItem(dsKey());
    ACT.dsMine({ dataset: { v: 'c' } }); const mine = dsMine(), th = dsTheme();
    localStorage.removeItem(dsKey()); return { mine, th, pick: dsKupa() };
  }, email);
  assert.deepEqual(await ds('kupa-ab12cd@pos.largepami.invalid'), { mine: 'c', th: 'c', pick: true }, 'משתמש קופה – בוחר ערכה למכשיר');
  assert.deepEqual(await ds('worker@example.com'), { mine: '', th: 'a', pick: false }, 'עובד רגיל – ברירת המחדל של העסק');
  await browser.close(); console.log('PASS');
})().catch((e) => { console.error(e); process.exit(1); });
