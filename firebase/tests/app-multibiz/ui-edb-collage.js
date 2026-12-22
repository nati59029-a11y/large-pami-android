'use strict';
// דף אכיל (11.12.2026, בעל העסק): "קולאז'" בעורך – כמה תמונות על דף A4 מלא, ברשת שווה; כל תמונה ממלאת את התא שלה (d.cg). "ביטול הקולאז'" – חזרה לתמונה אחת.
// בדפדפן, 360px, רשת מדומה (בלי אמולטור). שימוש: node ui-edb-collage.js <www-dir> [shots-dir]
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3];
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const cfg = { mode: 'new', users: { w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: {}, name: 'עסק בדיקה' } }, staff: { 'b/biz-o/|w': { perms: { edb: true } } } };
const COLS = ['#ff0000', '#00c000', '#0000ff', '#ffd400'];
// תמונה בצבע אחד (לרוחב, 1200×900) – JPEG
const img = (page, col) => page.evaluate(async (col) => {
  const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); g.fillStyle = col; g.fillRect(0, 0, 1200, 900);
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.95)); const a = new Uint8Array(await b.arrayBuffer()); let x = ''; for (let i = 0; i < a.length; i += 0x8000) x += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(x);
}, col);
// פיקסלים בעמוד ההדפסה (build → pageBlob) בנקודות (מ"מ בדף A4)
const px = (page, pts) => page.evaluate(async (pts) => {
  const r = await EdbPrint.build();
  try {
    const b = await EdbPrint.pageBlob(r.pg, r.cvs, true), bm = await createImageBitmap(b), c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
    const s = bm.width / 210; return pts.map(([xm, ym]) => Array.from(g.getImageData(Math.round(xm * s), Math.round(ym * s), 1, 1).data.slice(0, 3)));
  } catch (e) { return { err: String(e && e.message || e) }; } finally { r.cvs.forEach((c) => { c.width = 0; c.height = 0; }); }
}, pts);
const near = (c, hex) => { const v = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)); return Array.isArray(c) && c.every((x, i) => Math.abs(x - v[i]) < 45); };
// מרכזי 4 התאים (רשת 2×2 בתוך השוליים של 5 מ"מ) ונקודה ברווח שבאמצע הדף
const Q4 = [[55, 77], [155, 77], [55, 220], [155, 220]], MID = [105, 148.5];
(async () => {
  const browser = await H.launch(); // 17.12.2026: כמו שאר הבדיקות – הדפדפן המותקן ב-CI
  const { page } = await H.newPage(browser, www, cfg, [], 'edbcg');
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await page.setViewportSize({ width: 360, height: 760 });
  await H.login(page, 'w@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => go('edb')); await H.settle(page, 500);
  await page.setInputFiles('input[data-c=edbImg]:not([capture])', { name: 'red.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await img(page, COLS[0]), 'base64') });
  await page.waitForFunction(() => EdbPrint.S.img && EdbPrint.S.st === 2, null, { timeout: 15000 }); await H.settle(page, 600);
  const k0 = await page.evaluate(() => EdbPrint.S.k);
  check('1 לפני: פריסה רגילה, בלי קולאז\'', k0 !== 'full' && !(await page.evaluate(() => 'cg' in EdbPrint.S.ds[0])), k0);
  await page.evaluate(() => { if (!document.querySelector('input[data-c=edbCgAdd]')) ACT.edbSec({ dataset: { v: 'cg' } }); }); await H.settle(page, 500);
  const inp = await page.$('input[data-c=edbCgAdd]');
  check('2 סעיף "קולאז\'": בחירת תמונות קיימת, בלי "ביטול הקולאז\'"', !!inp && !(await page.$('[data-a=edbCgOff]')));
  if (inp) {
    const files = [];
    for (let i = 1; i < 4; i++) files.push({ name: 'c' + i + '.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await img(page, COLS[i]), 'base64') });
    await page.setInputFiles('input[data-c=edbCgAdd]', files);
    await page.waitForFunction(() => EdbPrint.S.ds[0] && Array.isArray(EdbPrint.S.ds[0].cg) && EdbPrint.S.ds[0].cg.length === 4 && !EdbPrint.S.busy, null, { timeout: 15000 }).catch(() => {}); await H.settle(page, 800);
    const st = await page.evaluate(() => ({ k: EdbPrint.S.k, cg: EdbPrint.S.ds[0].cg, nd: EdbPrint.S.ds.length, ni: EdbPrint.S.imgs.filter(Boolean).length }));
    check('3 קולאז\' של 4: A4 מלא, עיצוב אחד, 4 תמונות (הראשונה – התמונה שהייתה)', st.k === 'full' && st.nd === 1 && st.ni === 4 && JSON.stringify(st.cg) === '[0,1,2,3]', st);
    const on = await px(page, Q4.concat([MID]));
    check('4 בדף ההדפסה: כל תא בצבע של התמונה שלו, ברווח באמצע – לבן', !on.err && Q4.every((_, i) => near(on[i], COLS[i])) && on[4].every((v) => v > 235), on);
    check('4 מופיעים "ביטול הקולאז\'" ו"+ עוד תמונות"', !!(await page.$('[data-a=edbCgOff]')) && /עוד תמונות/.test(await page.evaluate(() => document.querySelector('input[data-c=edbCgAdd]').parentElement.textContent)));
    const tgt = await page.evaluate(() => [...document.querySelectorAll('[data-a=edbCgOff]')].concat([document.querySelector('input[data-c=edbCgAdd]').parentElement]).map((e) => Math.round(e.getBoundingClientRect().height)));
    check('4 יעדי מגע >= 44px', tgt.every((h) => h >= 44), tgt);
    if (shots) { await page.evaluate(() => { const c = document.getElementById('edbPg'); if (c) c.scrollIntoView({ block: 'start' }); }); await H.settle(page, 400); await page.screenshot({ path: shots + '/edb-collage.png' }); }
    // שמירה ופתיחה (projPack → projUnpack) – הקולאז' נשמר
    const rt = await page.evaluate(() => { const C = EdbCore, st = C.projUnpack(C.projPack({ k: EdbPrint.S.k, cu: EdbPrint.S.cu, ds: EdbPrint.S.ds, slots: EdbPrint.S.slots, gi: EdbPrint.S.gi, imgs: EdbPrint.S.imgs })); return st && st.ds[0].cg; });
    check('5 שמירת הפרויקט: cg נשמר', JSON.stringify(rt) === '[0,1,2,3]', rt);
    await page.evaluate(() => document.querySelector('[data-a=edbCgOff]').click()); await H.settle(page, 700);
    const off = await px(page, Q4.concat([MID]));
    check('6 "ביטול הקולאז\'": השדה הוסר, כל הדף בתמונה אחת (אדום)', !off.err && !(await page.evaluate(() => 'cg' in EdbPrint.S.ds[0])) && near(off[1], COLS[0]) && near(off[4], COLS[0]), off);
    await page.evaluate(() => { if (!document.querySelector('[data-a=edbCg]')) ACT.edbSec({ dataset: { v: 'cg' } }); }); await H.settle(page, 400);
    const b = await page.$('[data-a=edbCg]');
    check('7 "קולאז\' מ-4 התמונות שבעבודה" מופיע ומחזיר את הקולאז\'', !!b);
    if (b) { await b.click(); await H.settle(page, 700); const again = await px(page, Q4); check('7 הקולאז\' חזר', !again.err && Q4.every((_, i) => near(again[i], COLS[i])), again); }
  }
  const W = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }));
  check('360px: בלי גלילה לצד', W.sw <= W.vw + 1, W);
  check('בלי שגיאות JS', !errs.length, errs);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
