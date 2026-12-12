'use strict';
// דף אכיל (11.12.2026, בעל העסק): "מסגרת" בעורך – קו צבעוני בתוך קצה הצורה (d.fr צבע, d.fw עובי במ"מ); "בלי מסגרת" מסיר.
// בדפדפן, 360px, רשת מדומה (בלי אמולטור). שימוש: node ui-edb-frame.js <www-dir> [shots-dir]
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3];
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const cfg = { mode: 'new', users: { w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: {}, name: 'עסק בדיקה' } }, staff: { 'b/biz-o/|w': { perms: { edb: true } } } };
// תמונה: רקע לבן חלק, ריבוע שחור באמצע – JPEG
const img = (page) => page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 1200; const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1200, 1200); g.fillStyle = '#000000'; g.fillRect(400, 400, 400, 400);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95)); const a = new Uint8Array(await b.arrayBuffer()); let x = ''; for (let i = 0; i < a.length; i += 0x8000) x += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(x);
});
// פיקסלים בעמוד ההדפסה (build → pageBlob): ליד הקצה העליון של המשבצת הראשונה (2.5 מ"מ פנימה = על המסגרת (כולל גלישה של 1.5 מ"מ)), 4 מ"מ פנימה, והמרכז
const px = (page) => page.evaluate(async () => {
  const r = await EdbPrint.build();
  try {
    const b = await EdbPrint.pageBlob(r.pg, r.cvs, true), bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
    const d0 = r.pg.draws[0], s = bm.width / 210, at = (xm, ym) => Array.from(g.getImageData(Math.round(xm * s), Math.round(ym * s), 1, 1).data.slice(0, 3));
    const q = d0 && (d0.q || d0);
    const x = q.x != null ? q.x : 5, y = q.y != null ? q.y : 5, w = q.w || 200, h = q.h || 200;
    return { edge: at(x + w / 2, y + 2.5), inner: at(x + w / 2, y + 4), mid: at(x + w / 2, y + h / 2) };
  } catch (e) { return { err: String(e && e.message || e) }; } finally { r.cvs.forEach((c) => { c.width = 0; c.height = 0; }); }
});
const gold = (c) => Math.abs(c[0] - 0xd4) < 16 && Math.abs(c[1] - 0xaf) < 16 && Math.abs(c[2] - 0x37) < 24;
(async () => {
  const browser = await require('playwright').chromium.launch();
  const { page } = await H.newPage(browser, www, cfg, [], 'edbfr');
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.setViewportSize({ width: 360, height: 760 });
  await H.login(page, 'w@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => go('edb')); await H.settle(page, 500);
  await page.setInputFiles('input[data-c=edbImg]:not([capture])', { name: 'logo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await img(page), 'base64') });
  await page.waitForFunction(() => EdbPrint.S.img && EdbPrint.S.st === 2, null, { timeout: 15000 }); await H.settle(page, 600);
  await page.click('[data-a=edbLay][data-v=full]').catch(() => {}); await H.settle(page, 600);
  const before = await px(page);
  check('1 בלי מסגרת: הקצה והפנים לבנים', !before.err && before.edge.every((v) => v > 240) && before.inner.every((v) => v > 240), before);
  await page.evaluate(() => { if (!document.querySelector('input[data-c=edbFr]')) ACT.edbSec({ dataset: { v: 'fr' } }); }); await H.settle(page, 500);
  const inp = await page.$('input[data-c=edbFr]');
  check('2 סעיף "מסגרת": שדה צבע קיים, בלי כפתור "בלי מסגרת" ובלי סרגל עובי', !!inp && !(await page.$('[data-a=edbFrOff]')) && !(await page.$('input[data-k=fw]')));
  if (inp) {
    await page.evaluate(() => { const i = document.querySelector('input[data-c=edbFr]'); i.value = '#d4af37'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await H.settle(page, 600);
    const on = await px(page);
    check('3 מסגרת זהב: הקצה זהוב, 4 מ"מ פנימה (מחוץ למסגרת של 2 מ"מ) לבן', !on.err && gold(on.edge) && on.inner.every((v) => v > 240), on);
    check('3 מופיעים "בלי מסגרת" וסרגל עובי', !!(await page.$('[data-a=edbFrOff]')) && !!(await page.$('input[data-k=fw]')));
    const tgt = await page.evaluate(() => [...document.querySelectorAll('[data-a=edbFrOff],input[data-c=edbFr]')].map((e) => Math.round(e.getBoundingClientRect().height)));
    check('3 יעדי מגע >= 44px', tgt.every((h) => h >= 44), tgt);
    if (shots) await page.screenshot({ path: shots + '/edb-frame.png' });
    await page.evaluate(() => { const i = document.querySelector('input[data-k=fw]'); i.value = '8'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await H.settle(page, 600);
    const thick = await px(page);
    check('4 עובי 8 מ"מ: גם 4 מ"מ פנימה זהוב', !thick.err && gold(thick.inner) && (await page.evaluate(() => EdbPrint.S.ds[0].fw)) === 8, thick);
    await page.evaluate(() => document.querySelector('[data-a=edbFrOff]').click()); await H.settle(page, 600);
    const off = await px(page);
    check('5 "בלי מסגרת": הקצה לבן שוב, השדות הוסרו', !off.err && off.edge.every((v) => v > 240) && !(await page.evaluate(() => 'fr' in EdbPrint.S.ds[0] || 'fw' in EdbPrint.S.ds[0])), off);
  }
  const W = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
  check('360px: בלי גלילה לצד', W.sw <= W.vw + 1, W);
  check('בלי שגיאות JS', !errs.length, errs);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
