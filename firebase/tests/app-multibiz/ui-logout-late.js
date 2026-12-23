'use strict';
// 23.12.2026: שמירה שהתחילה לפני ההתנתקות בדפדפן והסתיימה אחרי המחיקה לא משאירה כלום במחשב (lp-wv). רשת מדומה.
// שימוש: node ui-logout-late.js <www-dir>
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await H.launch(), www = process.argv[2];
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: {}, name: 'עסק' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(b, www, cfg, [], 'm@x.co');
  let rel = null, hits = 0; const started = new Promise((r) => { rel = r; }); let done = null; const gate = new Promise((r) => { done = r; });
  await ctx.route(/\/wv\/[^/?]+/, async (route) => { if (route.request().method() !== 'PATCH') return route.fallback(); hits++; if (hits === 1) { rel(); await gate; } return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }).catch(() => {}); });
  await H.login(page, 'm@x.co'); await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => {
    window.dvSafe = async () => true; // הגיבוי לפני התנתקות נבדק ב-ui-e2e
    const c = S.cats.find((x) => x.kind === 'exp'); S.tx.push({ id: 'z1', t: 'exp', cat: c.id, date: today(), amt: 42, pays: [] });
    IDBFactory.prototype.deleteDatabase = () => ({}); // מחיקת המסד "נתקעת": ההמתנה לפני הטעינה מחדש היא שנייה שלמה
    WVS.b = 0; WVS.off = 0; localStorage.setItem('mark', '1'); wvSync().catch(() => {});
  });
  await Promise.race([started, sleep(6000)]);
  check('שמירה יצאה לשרת לפני ההתנתקות', hits === 1, { hits });
  // רושמים כל כתיבה שמצליחה אחרי ההתנתקות ועד הטעינה מחדש
  let left = null; await page.exposeFunction('__left', (x) => { left = x; });
  await page.evaluate(() => { addEventListener('pagehide', () => { window.__left(Object.keys(localStorage)); }); ACT.syOut(); });
  await sleep(200); const nav = page.waitForEvent('framenavigated', { timeout: 15000 });
  await page.evaluate(() => document.querySelector('#dlg [data-a=yes]').click()); await sleep(300); done(); await nav; await sleep(1500);
  const after = await page.evaluate(() => Object.keys(localStorage));
  check('אחרי ההתנתקות לא נשאר שום רישום של העסק', !after.some((k) => k === 'mark' || k.startsWith('biz-o:') || k === 'lp-sync'), { after, left });
  check('אחרי הטעינה מחדש האחסון עובד (אפשר להתחבר שוב)', await page.evaluate(() => { localStorage.setItem('t1', '1'); return localStorage.getItem('t1') === '1' && !!document.getElementById('gform'); }));
  check('אין שגיאות JavaScript', !page.__errors.length, page.__errors);
  await b.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
