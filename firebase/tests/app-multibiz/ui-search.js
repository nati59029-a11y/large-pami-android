'use strict';
// חיפוש כללי מהבית (search.js באפליקציה, שלב 4ב, 20.12.2026): סמל בכותרת הבית, חיפוש בספקים / הוצאות / הכנסות / קטגוריות / מסכים בלי קריאות שרת,
// בלי ניקוד ורווחים, מספרים עם פסיקים, "עוד", הרשאות (עובד לא רואה הכנסות), תוספת כבויה – לא מופיעה, בעסק חדש אין "לארג' פעמי", לחיצה פותחת את הרשומה הקיימת.
// רשת מדומה, נתונים מומצאים. שימוש: node ui-search.js <www-dir> [out.json] [shots-dir]. מסך 360×740.
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0; const errs = [];
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };

async function open(browser, www, who, o, calls) {
  const feats = Object.assign({ clock: true }, o.f || {});
  const cfg = { mode: 'new', users: { m: 'biz-s', w: 'biz-s' }, biz: { 'biz-s': { dataRoot: 'b', features: feats, name: 'עסק בדיקה' } }, admins: { 'b/biz-s/|m': 1 }, staff: { 'b/biz-s/|w': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  await ctx.route(/:5001\/.*/, async (route) => { calls.push(new URL(route.request().url()).pathname.split('/').pop()); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: {} }) }); });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page };
}
const seed = (page) => page.evaluate(() => {
  const ci = S.cats.find((c) => c.kind === 'inc'), cs = S.cats.find((c) => c.beh === 'sup'), ce = S.cats.find((c) => c.beh === 'emp');
  S.subs.push({ id: 'sq1', cat: cs.id, name: 'ספק בדיקה' }, { id: 'sq2', cat: ce.id, name: 'דנה כהן' }, { id: 'sq3', cat: ci.id, name: 'לקוח הכנסה' });
  S.tx = S.tx.filter((t) => !String(t.id).startsWith('sq'));
  S.tx.push({ id: 'sq_e1', t: 'exp', cat: cs.id, sub: 'sq1', date: '2026-11-02', amt: 1180, inv: 'A-7788', note: '', kind: 'inv', pays: [] },
    { id: 'sq_e2', t: 'exp', cat: cs.id, sub: null, desc: 'תיקון מקרר', date: '2026-11-03', amt: 480, note: '', kind: 'inv', pays: [] },
    { id: 'sq_i1', t: 'inc', cat: ci.id, sub: 'sq3', date: '2026-11-02', amt: 2360, note: '' });
  for (let i = 0; i < 12; i++) S.tx.push({ id: 'sq_m' + i, t: 'exp', cat: cs.id, sub: 'sq1', desc: 'חומרי גלם', date: '2026-10-' + String(10 + i), amt: 100 + i, note: '', kind: 'inv', pays: [] });
  save();
});
const R = (page) => page.evaluate(() => { const o = document.getElementById('gsr'); const r = document.getElementById('gsr-res');
  if (!o) return null; const els = [...o.querySelectorAll('button, input')].filter((e) => e.getBoundingClientRect().height > 0);
  return { text: r.innerText.replace(/[‎‏]/g, ''), small: els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => e.tagName + ':' + Math.round(e.getBoundingClientRect().height)), sw: document.documentElement.scrollWidth, iw: innerWidth, dir: getComputedStyle(o).direction, marks: [...r.querySelectorAll('mark')].map((m) => m.textContent) }; });
const type = async (page, v) => { await page.fill('#gsr-in', v); await H.settle(page, 450); return R(page); };
const openS = async (page) => { await page.click('#gsb'); await H.settle(page, 200); };

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  let calls = [];
  let { ctx, page } = await open(browser, www, 'm', {}, calls);
  await seed(page);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await H.settle(page, 300);
  const b = await page.evaluate(() => { const x = document.getElementById('gsb'), g = document.querySelector('header.top [data-v=settings]'); if (!x) return null; const r = x.getBoundingClientRect(), gr = g.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), adj: Math.abs(r.left - gr.right) < 20 || Math.abs(gr.left - r.right) < 20, vis: r.width > 0 }; });
  check('1 מנהל: סמל חיפוש בכותרת הבית ליד ההגדרות, מגע ≥44', b && b.vis && b.w >= 44 && b.h >= 44 && b.adj, b);
  await page.evaluate(() => go('more')); await H.settle(page, 200);
  check('1א במסך אחר (לא בית) – הסמל מוסתר', await page.evaluate(() => getComputedStyle(document.getElementById('gsb')).display === 'none'));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await H.settle(page, 200);
  calls.length = 0;
  await openS(page);
  let r = await R(page);
  check('2 לחיצה פותחת חיפוש מלא-מסך, RTL, בלי גלילה צדדית', r && r.dir === 'rtl' && r.sw <= r.iw, r);
  r = await type(page, 'ספק בד'); await shot(page, 'search-sup');
  check('3 "ספק בד" – ספק נמצא עם הדגשה; מגע ≥44; 360px', /ספקים/.test(r.text) && /ספק בדיקה/.test(r.text) && r.marks.length > 0 && r.small.length === 0 && r.sw <= r.iw, r);
  r = await type(page, 'סְפַק  בדיקה');
  check('3א בלי ניקוד, ועם רווחים כפולים – אותה תוצאה', /ספק בדיקה/.test(r.text), r.text.slice(0, 200));
  r = await type(page, '1,180');
  check('4 סכום עם פסיק "1,180" – ההוצאה נמצאת', /הוצאות/.test(r.text) && /1,180/.test(r.text) && /A-7788/.test(r.text), r.text.slice(0, 300));
  r = await type(page, 'a7788');
  check('4א מספר מסמך בלי מקף ובאותיות קטנות', /1,180/.test(r.text), r.text.slice(0, 200));
  r = await type(page, 'מקרר');
  check('4ב לפי תיאור', /תיקון מקרר/.test(r.text) && /480/.test(r.text), r.text.slice(0, 200));
  check('4ג בלי קריאות שרת בזמן החיפוש', calls.length === 0, calls);
  await page.click('#gsr [data-gs=tx]'); await H.settle(page, 400);
  check('5 לחיצה על הוצאה סוגרת את החיפוש ופותחת את חלון התנועה הקיים', await page.evaluate(() => !document.getElementById('gsr') && !!document.querySelector('#dlg[open]')));
  await page.evaluate(() => closeDlg()); await H.settle(page, 200);
  await openS(page); r = await type(page, 'גיבוי'); await shot(page, 'search-screen');
  check('6 מסך "גיבוי ושחזור" נמצא תחת "מסכים ופעולות"', /מסכים ופעולות/.test(r.text) && /גיבוי ושחזור/.test(r.text), r.text.slice(0, 200));
  await page.click('#gsr [data-gs=scr]'); await H.settle(page, 400);
  check('6א לחיצה מקפיצה למסך הגיבוי', await page.evaluate(() => cur().v === 'data'), await page.evaluate(() => cur().v));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await H.settle(page, 200);
  await openS(page); r = await type(page, 'רווח והפסד');
  check('6ב "רווח והפסד" נמצא', /רווח והפסד/.test(r.text), r.text.slice(0, 200));
  r = await type(page, 'שעון נוכחות');
  check('6ג "שעון נוכחות" נמצא כשהתוספת פעילה', /שעון נוכחות/.test(r.text), r.text.slice(0, 200));
  await page.click('#gsr [data-gs=scr]'); await H.settle(page, 500);
  check('6ד לחיצה פותחת את מסך השעון הקיים', await page.evaluate(() => cur().v === 'clk'), await page.evaluate(() => cur().v));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await H.settle(page, 200);
  await openS(page); r = await type(page, 'בקשות לעדכון');
  check('7 עסק חדש: אין "בקשות לעדכון" ואין "לארג\' פעמי"', !/בקשות לעדכון/.test(r.text) && !/לארג/.test(r.text), r.text.slice(0, 200));
  r = await type(page, 'כהן');
  check('8 עובד (משכורות) נמצא תחת "עובדים"', /עובדים/.test(r.text) && /דנה כהן/.test(r.text), r.text.slice(0, 200));
  r = await type(page, 'חומרי גלם'); await shot(page, 'search-more');
  const rows = await page.evaluate(() => document.querySelectorAll('#gsr [data-gs=tx]').length);
  check('9 12 התאמות: 8 מוצגות וכפתור "עוד 4"', rows === 8 && /עוד 4/.test(r.text), { rows, t: r.text.slice(-60) });
  await page.click('#gsr [data-gs=more]'); await H.settle(page, 200);
  check('9א "עוד" מציג את כולן', (await page.evaluate(() => document.querySelectorAll('#gsr [data-gs=tx]').length)) === 12);
  r = await type(page, 'לקוח הכנסה');
  check('10 מנהל רואה הכנסות', /הכנסות/.test(r.text) && /2,360/.test(r.text), r.text.slice(0, 200));
  await page.keyboard.press('Escape'); await H.settle(page, 100);
  check('10א Escape סוגר', await page.evaluate(() => !document.getElementById('gsr')));
  errs.push(...page.__errors); await ctx.close();
  // ---- תוספת כבויה ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', { f: { clock: false } }, calls));
  await seed(page);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await H.settle(page, 200);
  await openS(page); r = await type(page, 'שעון נוכחות');
  check('11 תוספת שעון כבויה – "שעון נוכחות" לא מופיע', !/שעון נוכחות/.test(r.text), r.text.slice(0, 200));
  errs.push(...page.__errors); await ctx.close();
  // ---- עובד ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'w', {}, calls));
  await seed(page);
  await page.evaluate(() => { try { NAV = [{ v: 'wk' }]; WS = 'home'; render(0); } catch (e) { /* */ } }); await H.settle(page, 300);
  const wb = await page.evaluate(() => { const x = document.getElementById('gsb'); return x ? { vis: x.getBoundingClientRect().width > 0, role: SY.role } : null; });
  check('12 עובד: סמל החיפוש בבית שלו', wb && wb.vis, wb);
  await openS(page);
  r = await type(page, 'לקוח הכנסה');
  check('12א עובד בלי הרשאה – לא רואה הכנסות (לא לפי ספק, ולא לפי סכום)', !/הכנסות/.test(r.text) && /לא נמצאו/.test(r.text), r.text.slice(0, 200));
  r = await type(page, '2,360');
  check('12ב גם לא לפי סכום ההכנסה', /לא נמצאו/.test(r.text), r.text.slice(0, 200));
  r = await type(page, 'תיקון מקרר');
  check('12ג עובד רואה הוצאות (ברירת מחדל)', /תיקון מקרר/.test(r.text), r.text.slice(0, 200));
  r = await type(page, 'גיבוי'); const wr = await type(page, 'רווח והפסד');
  check('12ד עובד לא רואה מסכי מנהל (גיבוי, רווח והפסד)', !/גיבוי ושחזור/.test(r.text) && !/רווח והפסד/.test(wr.text), { a: r.text.slice(0, 100), b: wr.text.slice(0, 100) });
  r = await type(page, 'דנה כהן');
  check('12ה עובד בלי הרשאת משכורות – לא רואה עובדים', !/דנה כהן/.test(r.text), r.text.slice(0, 100));
  errs.push(...page.__errors); await ctx.close();
  const e2 = errs.filter((e) => !/ResizeObserver/.test(e));
  check('13 בלי שגיאות JavaScript', e2.length === 0, e2);
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'כל הבדיקות עברו');
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
