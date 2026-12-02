// גיטי כסוכנת כללית – שלב 3, תיקון סבב 1 (2.12.2026): "הצעות החיפוש" של Google מתחת לתשובה של גיטי. רשת מדומה (בלי שרת), ברוחב 360px.
//  - secChat מחזיר sx (HTML של Google) → מוצג בתוך iframe עם sandbox (בלי allow-scripts ובלי allow-same-origin), srcdoc, base target=_blank.
//  - ה-HTML לא נכנס לדף עצמו: סקריפט בתוכו לא רץ, ואין אלמנט שלו ב-document הראשי. תשובה בלי sx – בלי iframe.
//  - RTL, בלי גלילה לרוחב, בלי שגיאות JS. צילום אחד (רק אם ניתנה תיקייה).
// שימוש: node ui-sec-web.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-w';
const FEAT = { scan: true, tasks: true, secretary: true };
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
// דומה למבנה של Google (style + div + קישורי chip), ועוד סקריפט – כדי לוודא שלא רץ
const SX = '<style>.container{display:flex;gap:6px;font-family:sans-serif}.chip{display:inline-block;padding:6px 12px;border:1px solid #888;border-radius:16px;color:#1a73e8;text-decoration:none;font-size:14px;white-space:nowrap}</style>'
  + '<div class="container"><a class="chip" href="https://www.google.com/search?q=%D7%A9%D7%A2%D7%95%D7%AA+%D7%A4%D7%AA%D7%99%D7%97%D7%94">שעות פתיחה משרד הרישוי בית שמש</a></div><script>parent.__sxRan=1;window.top.__sxRan=1</script>';

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0, learn: true, brLimited: false };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  let n0 = 0;
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secGoogle') return ok({ ok: true, configured: true, max: 3, boxes: [], cal: { connected: false } });
    if (n === 'secWaCfg') return ok({ ok: true, connected: false });
    if (n === 'cxBotTok') return ok({ dev: null, runs: [] });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secLearn') return ok({ ok: true, since: H.T0 - 864e5, now: H.T0, today: '2026-12-02', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {}, items: [], rules: [] });
    if (n === 'secChat') {
      n0++;
      return ok(n0 === 1
        ? { ok: true, id: 'a1', reply: 'לפי החיפוש: משרד הרישוי בבית שמש פתוח בימים א-ה 08:00-13:00.\nמקור: https://gov.example/licensing', mode: 'ok', src: [{ k: 'webSearch', l: 'חיפוש באינטרנט: שעות פתיחה · אתרים חיצוניים', at: H.T0, s: '' }], cards: [], files: [], sx: [SX], pct: 11, saving: false }
        : { ok: true, id: 'a2', reply: 'שלום!', mode: 'ok', src: [], cards: [], files: [], pct: 11, saving: false });
    }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  await page.evaluate(() => go('sec')); await H.settle(page, 800);
  await page.evaluate(() => { window.__sec.tab = 'chat'; window.__sec.set = 0; rerender(); }); await H.settle(page, 400);
  await page.fill('#secForm textarea', 'מה שעות הפתיחה של משרד הרישוי בבית שמש?'); await page.click('#secForm button[value=n]'); await H.settle(page, 1200);
  const fr = await page.evaluate(() => [...document.querySelectorAll('#secChat iframe.secsx')].map((f) => ({ sb: f.getAttribute('sandbox'), src: f.getAttribute('src'), doc: f.getAttribute('srcdoc') || '', h: Math.round(f.getBoundingClientRect().height), w: Math.round(f.getBoundingClientRect().width), inA: !!f.closest('.secmsg.a') })));
  check('תשובה עם sx: iframe אחד בתוך הבועה של גיטי', fr.length === 1 && fr[0].inA, fr.map((f) => Object.assign({}, f, { doc: f.doc.length })));
  const sb = (fr[0] && fr[0].sb || '').split(/\s+/);
  check('sandbox בלי allow-scripts ובלי allow-same-origin; קישורים בחלון חדש (allow-popups, base target=_blank)', fr.length === 1 && !sb.includes('allow-scripts') && !sb.includes('allow-same-origin') && sb.includes('allow-popups') && /<base target="_blank">/.test(fr[0].doc) && !fr[0].src, sb);
  check('ה-HTML של Google לא נכנס לדף עצמו (אין .chip / .container במסמך הראשי)', await page.evaluate(() => !document.querySelector('a.chip, div.container')));
  check('הסקריפט שבתוך ההצעות לא רץ', await page.evaluate(() => !window.__sxRan));
  const inner = await page.frameLocator('#secChat iframe.secsx').locator('a.chip').first();
  check('בתוך ה-iframe: הקישור של Google מוצג', /שעות פתיחה/.test(await inner.innerText({ timeout: 3000 }).catch(() => '')) && /^https:\/\/www\.google\.com\/search/.test(await inner.getAttribute('href').catch(() => '')));
  check('ה-iframe ברוחב הבועה, בגובה 64px', fr[0] && fr[0].h === 64 && fr[0].w > 200 && fr[0].w <= 360, fr[0] && [fr[0].w, fr[0].h]);
  check('RTL, בלי גלילה לרוחב ב-360px', await page.evaluate(() => (document.documentElement.dir === 'rtl' || getComputedStyle(document.body).direction === 'rtl') && document.documentElement.scrollWidth - window.innerWidth <= 1));
  if (shots) { await page.evaluate(() => { const f = document.querySelector('#secChat iframe.secsx'); if (f) f.scrollIntoView({ block: 'center' }); }); await H.settle(page, 300); await page.screenshot({ path: path.join(shots, 'sec-web-sx-360.png') }); }
  await page.fill('#secForm textarea', 'שלום'); await page.click('#secForm button[value=n]'); await H.settle(page, 1000);
  check('תשובה בלי sx – בלי iframe נוסף', await page.evaluate(() => document.querySelectorAll('#secChat iframe.secsx').length === 1));
  check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
