'use strict';
// דף אכיל (11.12.2026, בעל העסק): "צבע במקום הרקע" בעורך – אחרי הסרת רקע לפי צבע, הרקע שהוסר מתמלא בצבע שנבחר (d.bg); "בלי צבע" / ביטול ההסרה – לבן כמו קודם.
// בדפדפן, 360px, רשת מדומה (בלי אמולטור). שימוש: node ui-edb-bg.js <www-dir> [shots-dir]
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
// הפיקסל בפינה ובמרכז של המשבצת הראשונה בעמוד ההדפסה (build → pageBlob)
const px = (page) => page.evaluate(async () => {
  const r = await EdbPrint.build();
  try {
    const b = await EdbPrint.pageBlob(r.pg, r.cvs, true), bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
    const d0 = r.pg.draws[0], s = bm.width / 210, at = (xm, ym) => Array.from(g.getImageData(Math.round(xm * s), Math.round(ym * s), 1, 1).data.slice(0, 3));
    const q = d0 && (d0.q || d0);
    const x = q.x != null ? q.x : 5, y = q.y != null ? q.y : 5, w = q.w || 200, h = q.h || 200;
    return { corner: at(x + w * 0.25, y + h * 0.25), mid: at(x + w / 2, y + h / 2) }; // 0.25 – בתוך העיגול, על הרקע הלבן
  } catch (e) { return { err: String(e && e.message || e) }; } finally { r.cvs.forEach((c) => { c.width = 0; c.height = 0; }); }
});
(async () => {
  const browser = await require('playwright').chromium.launch();
  const { page } = await H.newPage(browser, www, cfg, [], 'edbbg');
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.setViewportSize({ width: 360, height: 760 });
  await H.login(page, 'w@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => go('edb')); await H.settle(page, 500);
  await page.setInputFiles('input[data-c=edbImg]:not([capture])', { name: 'logo.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await img(page), 'base64') });
  await page.waitForFunction(() => EdbPrint.S.img && EdbPrint.S.st === 2, null, { timeout: 15000 }); await H.settle(page, 600);
  await page.click('[data-a=edbLay][data-v=full]').catch(() => {}); await H.settle(page, 600);
  const before = await px(page);
  check('1 בלי הסרת רקע: הפינה לבנה, המרכז שחור', !before.err && before.corner.every((v) => v > 240) && before.mid.every((v) => v < 40), before);
  check('1 בלי הסרת רקע – אין שדה "צבע במקום הרקע"', !(await page.$('input[data-c=edbBg]')));
  // בחירת הצבע בתמונה (לבן) – לחיצה על "בחירת צבע" ואז על הפינה של התמונה בקנבס
  await page.evaluate(() => { if (!document.querySelector('[data-a=edbPick]')) ACT.edbSec({ dataset: { v: 'key' } }); }); await H.settle(page, 500);
  await page.evaluate(() => document.querySelector('[data-a=edbPick]').click()); await H.settle(page, 300);
  const bx = await page.evaluate(() => { const r = document.getElementById('edbCv').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
  await page.mouse.click(bx.x + bx.w * 0.5, bx.y + bx.h * 0.2); await H.settle(page, 500);
  const inp = await page.$('input[data-c=edbBg]');
  check('2 אחרי בחירת צבע להסרה (לבן) – מופיע "צבע במקום הרקע"', !!inp && /^#f[a-f0-9]f[a-f0-9]f[a-f0-9]$/.test(await page.evaluate(() => EdbPrint.S.ds[0].kc)), await page.evaluate(() => EdbPrint.S.ds));
  if (inp) {
    await page.evaluate(() => { const i = document.querySelector('input[data-c=edbBg]'); i.value = '#ff69b4'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await H.settle(page, 600);
    const pink = await px(page);
    check('3 צבע ורוד: הפינה ורודה בעמוד ההדפסה, המרכז (הדמות) נשאר שחור', !pink.err && Math.abs(pink.corner[0] - 255) < 12 && Math.abs(pink.corner[1] - 105) < 12 && Math.abs(pink.corner[2] - 180) < 12 && pink.mid.every((v) => v < 40), pink);
    check('3 "בלי צבע" מופיע', !!(await page.$('[data-a=edbBgOff]')));
    if (shots) await page.screenshot({ path: shots + '/edb-bg.png' });
    await page.evaluate(() => document.querySelector('[data-a=edbBgOff]').click()); await H.settle(page, 600);
    const off = await px(page);
    check('4 "בלי צבע" – הפינה לבנה שוב (הסרה בלי דיו)', !off.err && off.corner.every((v) => v > 240), off);
    await page.evaluate(() => { const i = document.querySelector('input[data-c=edbBg]'); i.value = '#00aa00'; i.dispatchEvent(new Event('change', { bubbles: true })); }); await H.settle(page, 300);
    await page.evaluate(() => document.querySelector('[data-a=edbKcOff]').click()); await H.settle(page, 600);
    const ko = await px(page);
    check('5 "ביטול ההסרה" – גם הצבע בוטל: הפינה לבנה, בלי השדה', !ko.err && ko.corner.every((v) => v > 240) && !(await page.$('input[data-c=edbBg]')), ko);
  }
  const W = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
  check('360px: בלי גלילה לצד', W.sw <= W.vw + 1, W);
  check('בלי שגיאות JS', !errs.length, errs);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
