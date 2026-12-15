'use strict';
// תמחור חשבונית – מוצר אחד בכל פעם עם צילום השורה (15.12.2026): www/pricing-one.js. רשת מדומה (בלי אמולטור).
// שימוש: node ui-pi-one.js <www-dir> [shots-dir]
const path = require('path');
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const ok = (route, result) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result }) });
const CATS = [{ id: 'c1', name: 'חטיפים', parent: '', ord: 0 }];
// שורה 1 – אדומה (100–200), שורה 2 – ירוקה (400–500), שורה 3 – בלי מיקום (נסרקה לפני השינוי)
const LINES = [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 2.5, price: 5.9, pid: 'pA', bx: [0, 100, 200] }, { n: 'חדש', bc: '729003', qty: 2, unit: 'u', cost: 1, bx: [0, 400, 500] }, { n: 'ביסלי', bc: '729002', qty: 5, unit: 'u', cost: 4, price: 6.9, pid: 'pB' }];
const P = (pid, n) => ({ pid, name: n, price: 5.9, sup: 'אסם', costx: 2.5, cost: 2.95, q: {}, cat: 'c1', sub: '' });
const M = [{ m: P('pA', 'במבה'), k: 'pid', oth: [] }, { k: '', oth: [] }, { m: Object.assign(P('pB', 'ביסלי'), { costx: 4 }), k: 'pid', oth: [] }];
(async () => {
  const www = process.argv[2], shots = process.argv[3];
  if (shots) require('fs').mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm@x.co'); await page.setViewportSize({ width: 360, height: 760 });
  const calls = []; let IMG = "", imgHits = 0, imgFail = 1e6;
  for (const fn of ['piClaim', 'piDraft', 'piBeat', 'piRelease', 'piFinish', 'piPromo']) await ctx.route('**/' + fn, async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData()).data || {}; } catch (e) { /* */ }
    calls.push({ fn, b });
    if (fn === 'piClaim') return ok(route, { ok: true, id: b.id, inv: { st: 'new', sup: 'אסם', inv: '1', date: '2026-12-15', lines: JSON.parse(JSON.stringify(LINES)), np: 1 }, rev: 0, lk: { uid: 'm', name: 'm', t: Date.now() }, until: Date.now() + 1e6, vat: 18, ord: true, m: M, sav: 1, cats: CATS, pcat: 1, pro: 1, dl: 1 });
    if (fn === 'piDraft') return ok(route, { ok: true, rev: (b.rev || 0) + 1 });
    if (fn === 'piPromo') return ok(route, { ok: true, today: '2026-12-15', pr: [], all: [] });
    return ok(route, { ok: true, dup: false, updated: 2, added: 1, qty: 17, sv: 0, cr: 0 });
  });
  await ctx.route('**/pinv/i1/p/0*', (route) => { imgHits++; if (imgFail) { imgFail--; return route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, status: 'PERMISSION_DENIED', message: 'x' } }) }); } return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x/pinv/i1/p/0', fields: { data: { stringValue: IMG } } }) }); });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const sh = document.getElementById('sheet'); if (sh && !sh.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 300);
  // צילום "חשבונית": עמוד 600×1000, פס אדום ב-100–200, ירוק ב-400–500
  IMG = await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 600; c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 600, 1000); g.fillStyle = '#f00'; g.fillRect(0, 100, 600, 100); g.fillStyle = '#0f0'; g.fillRect(0, 400, 600, 100); return c.toDataURL('image/png'); });
  await page.evaluate(() => go('piEd', 'i1')); await sleep(2000);
  const st = () => page.evaluate(() => { const im = document.querySelector('#piOneImg img'); let px = null, h = 0;
    if (im && im.complete && im.naturalWidth) { const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const d = g.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data; px = [d[0], d[1], d[2]]; h = im.naturalHeight; }
    return { n: document.querySelectorAll('.pil').length, t: (document.querySelector('#main') || document.body).innerText.match(/מוצר \d+ מתוך \d+/), px, h, imgs: document.querySelectorAll('#piOneImg img').length }; });
  const f0 = await page.evaluate(() => document.getElementById('piOneImg').innerText);
  check('כישלון בטעינת הצילום – הודעה ו"נסה שוב" (לא "אין צילום")', /נכשלה/.test(f0) && !/אין צילום/.test(f0), f0);
  imgFail = 0; await page.evaluate(() => document.querySelector('[data-a="piOneRe"]').click()); await sleep(1200);
  let s = await st();
  check('ברירת מחדל: מוצר אחד, "מוצר 1 מתוך 3", צילום השורה (אדום) חתוך', s.n === 1 && s.t && s.t[0] === 'מוצר 1 מתוך 3' && s.px && s.px[0] > 200 && s.px[1] < 60 && s.h > 0 && s.h < 400, s);
  if (shots) await page.screenshot({ path: path.join(shots, 'pi-one-1.png'), fullPage: true });
  await page.evaluate(() => { const i = document.querySelector('#pil0 input[data-k="bc"]'); i.value = '12'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(100);
  await page.evaluate(() => ACT.piOneN()); await sleep(300);
  check('שדה מסומן באדום – "הבא" לא עובר', ((await st()).t || [])[0] === 'מוצר 1 מתוך 3');
  await page.evaluate(() => { const i = document.querySelector('#pil0 input[data-k="bc"]'); i.value = '729001'; i.dispatchEvent(new Event('input', { bubbles: true })); }); await sleep(100);
  await page.evaluate(() => ACT.piOneN()); await sleep(800);
  s = await st();
  check('"הבא" – מוצר 2, השורה הירוקה', s.t && s.t[0] === 'מוצר 2 מתוך 3' && s.px && s.px[1] > 200 && s.px[0] < 60, s);
  await page.evaluate(() => ACT.piOneN()); await sleep(400);
  s = await st();
  check('מוצר חדש בלי מחיר – "הבא" לא עובר', s.t && s.t[0] === 'מוצר 2 מתוך 3', s);
  await page.evaluate(() => { const i = document.querySelector('#pil1 input[data-k="price"]'); i.value = '3'; i.dispatchEvent(new Event('input', { bubbles: true })); const c = document.querySelector('#pil1 select[data-c="cpCat"]'); c.value = 'c1'; c.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
  await page.evaluate(() => ACT.piOneN()); await sleep(800);
  s = await st();
  check('שורה בלי מיקום (חשבונית ישנה) – כל הצילום, לחיצה להגדלה', s.t && s.t[0] === 'מוצר 3 מתוך 3' && s.imgs === 1 && await page.evaluate(() => !!document.querySelector('#piOneImg [data-a="piImgV"]') && /להגדיל/.test(document.getElementById('piOneImg').innerText)), s);
  if (shots) await page.screenshot({ path: path.join(shots, 'pi-one-3.png'), fullPage: true });
  check('במוצר האחרון אין "הבא"', await page.evaluate(() => !document.querySelector('[data-a="piOneN"]') && /המוצר האחרון/.test(document.getElementById('main').innerText)));
  const h0 = imgHits; await page.evaluate(() => ACT.piImgV()); await sleep(600); await page.evaluate(() => { try { ACT.closeDlg && ACT.closeDlg(); } catch (e) { /* */ } const x = document.querySelector('.iv-close,[data-a="ivClose"]'); if (x) x.click(); }); await sleep(200);
  check('"לכל הצילום" – בלי הורדה נוספת מהענן', imgHits === h0, { imgHits, h0 });
  await page.evaluate(() => ACT.piOneP()); await sleep(500);
  check('"הקודם" – חזרה למוצר 2', ((await st()).t || [])[0] === 'מוצר 2 מתוך 3');
  await page.evaluate(() => document.querySelector('[data-a="piOneAll"][data-v="1"]').click()); await sleep(400);
  check('"הצג את כל השורות" – 3 שורות, והבחירה נזכרת', (await st()).n === 3 && await page.evaluate(() => localStorage.getItem('lp-pione') === 'all'));
  await page.evaluate(() => document.querySelector('[data-a="piOneAll"][data-v="0"]').click()); await sleep(400);
  check('חזרה למוצר אחד – אותו מוצר', ((await st()).t || [])[0] === 'מוצר 2 מתוך 3' && await page.evaluate(() => localStorage.getItem('lp-pione') === 'one'));
  // סיום כשיש שורה לא תקינה – קופץ אליה
  await page.evaluate(() => { PI.ed().L[1].price = null; delete PI.ed().L[1].price; ACT.piOneN(); }); await sleep(300);
  await page.evaluate(() => { PI.ed().one.i = 2; rerender(); }); await sleep(300);
  await page.evaluate(() => ACT.piFin()); await sleep(500);
  check('"סיום ושמירה" עם שורה חסרה – קופץ אליה', ((await st()).t || [])[0] === 'מוצר 2 מתוך 3');
  await page.evaluate(() => { PI.ed().L[1].price = 3; ACT.piFin(); }); await sleep(400);
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="piFinF"]'); if (f) f.requestSubmit(); }); await sleep(1200);
  const fin = calls.filter((c) => c.fn === 'piFinish').pop();
  check('הסיום נשלח, עם מיקום השורות (bx)', fin && JSON.stringify(fin.b.lines[0].bx) === '[0,100,200]', fin && fin.b.lines[0]);
  check('אין שגיאות JavaScript', !page.__errors.length, page.__errors);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
