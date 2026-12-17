'use strict';
// 16.12.2026 (קבלה אוטומטית מאסמכתא של לקוח, סבב 1): www/ar-docs.js – המתג "קבלה אוטומטית מאסמכתא של לקוח" במסך הגדרות המסמכים, מול רשת מדומה.
// מנהל: רואה את המתג, כבוי כברירת מחדל, לחיצה שולחת setArCfg {pa:true} בלבד; מתג דלוק נטען דלוק. עובד: לא רואה (המסך "למנהל בלבד").
// 360px בלי גלילה לרוחב, ובלי שגיאות JS. שימוש: node ui-ar-pa.js <www-dir> [out.json] [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => ({ integerValue: String(v) }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } }), B = (v) => ({ booleanValue: v });

async function open(browser, www, who, calls, pa) {
  const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': 1 } };
  const log = [];
  const { ctx, page } = await H.newPage(browser, www, cfg, log, 'apa' + who + (pa ? 1 : 0));
  page.on('pageerror', (e) => log.push('pageerror: ' + e.message));
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(); const u = new URL(req.url());
    const J = (st, b) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (/:runQuery$/.test(u.pathname)) return J(200, [{ readTime: '2026-12-16T09:00:00Z' }]);
    if (/\/arcfg\/main$/.test(u.pathname)) return J(200, { name: 'x', fields: Object.assign({ on: B(true), name: S('עסק'), wt: M({ oc: S('order_doc') }) }, pa ? { pa: M({ on: B(true), uid: S('m'), at: N(1), by: S('m') }) } : {}) });
    if (/\/arcfg\/off$/.test(u.pathname)) return J(404, { error: { code: 404 } });
    if (/\/ordcfg\/main$/.test(u.pathname)) return J(200, { name: 'x', fields: { pay: M({ mode: S('phone') }) } });
    if (/\/documents\/b\/biz-o$/.test(u.pathname) && req.method() === 'GET') return J(200, { name: 'x', fields: { dataRoot: S('b'), status: S('active'), name: S('עסק בדיקה'), features: M(Object.fromEntries(Object.keys(ALL).map((k) => [k, B(true)]))), org: M({ v: N(1), branches: A([M({ id: S('br1'), name: S('נחל לכיש'), on: B(true) })]) }) } });
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: n === 'getCosts' ? { cost: {} } : { ok: true } }) });
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page, log };
}

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const view = async (page, v) => { await page.evaluate((a) => go(a), v); await H.settle(page, 1200); await page.evaluate((a) => go(a), v); await H.settle(page, 500);
    return page.evaluate(() => { const m = document.getElementById('main'); const c = m.querySelector('input[data-c=arPa]'); return { t: m.innerText, has: !!c, on: !!(c && c.checked), ov: document.documentElement.scrollWidth - innerWidth }; }); };

  { const calls = []; const { ctx, page, log } = await open(browser, www, 'm', calls, false);
    await page.evaluate(() => go('ox')); await H.settle(page, 1200);
    const g = await view(page, 'arCfg');
    if (shots) await page.screenshot({ path: path.join(shots, 'm-arpa-360.png'), fullPage: true });
    check('m 1 מנהל: המתג "קבלה אוטומטית מאסמכתא של לקוח" מופיע עם הסבר', g.has && /קבלה אוטומטית מאסמכתא של לקוח/.test(g.t) && /רק כשהמסמכים במצב רשמי/.test(g.t), g.t.slice(-600));
    check('m 2 כבוי כברירת מחדל (בלי pa ב-arcfg/main)', g.has && !g.on);
    check('m 3 360px בלי גלילה לרוחב', g.ov <= 0, g.ov);
    const n0 = calls.length;
    await page.click('input[data-c=arPa]'); await H.settle(page, 800);
    const sc = calls.slice(n0).filter((x) => x.n === 'setArCfg');
    check('m 4 לחיצה → setArCfg {pa:true} בלבד (בלי שאר ההגדרות)', sc.length === 1 && JSON.stringify(Object.keys(sc[0].d).filter((k) => k !== 'bizId')) === '["pa"]' && sc[0].d.pa === true, sc.map((x) => x.d));
    // ערכת "לוגו" (בעל הפרויקט עובד בה): אותו מסך, צילום אחד
    await page.evaluate(() => { S.theme = 'logo'; });
    const gl = await view(page, 'arCfg');
    if (shots) await page.screenshot({ path: path.join(shots, 'm-arpa-360-logo.png'), fullPage: true });
    check('m 4א ערכת "לוגו": המתג מופיע, 360px בלי גלילה לרוחב', gl.has && gl.ov <= 0, gl.ov);
    const errs = log.filter((x) => /pageerror|TypeError|ReferenceError/.test(x));
    check('m 5 בלי שגיאות JS', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  }
  { const calls = []; const { ctx, page, log } = await open(browser, www, 'm', calls, true);
    await page.evaluate(() => go('ox')); await H.settle(page, 1200);
    const g = await view(page, 'arCfg');
    check('m 6 מתג דלוק נטען דלוק', g.has && g.on);
    const n0 = calls.length;
    await page.click('input[data-c=arPa]'); await H.settle(page, 800);
    const sc = calls.slice(n0).filter((x) => x.n === 'setArCfg');
    check('m 7 כיבוי → setArCfg {pa:false}', sc.length === 1 && sc[0].d.pa === false, sc.map((x) => x.d));
    check('m 8 בלי שגיאות JS', !log.some((x) => /pageerror|TypeError|ReferenceError/.test(x)));
    await ctx.close();
  }
  { const calls = []; const { ctx, page, log } = await open(browser, www, 'w', calls, true);
    await page.evaluate(() => go('ox')); await H.settle(page, 1200);
    const g = await view(page, 'arCfg');
    check('w 1 עובד: לא רואה את המתג', !g.has, g.t.slice(0, 200));
    check('w 2 בלי שגיאות JS', !log.some((x) => /pageerror|TypeError|ReferenceError/.test(x)));
    await ctx.close();
  }
  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ out }, null, 1));
  console.log(fail ? `תוצאה: נכשל (${fail})` : 'תוצאה: הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
