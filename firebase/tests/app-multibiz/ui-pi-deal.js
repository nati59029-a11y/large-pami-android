'use strict';
// מבצעים בקנייה בתמחור חשבונית (15.12.2026): www/pricing-deal.js + PricingCalc.dealPlan. רשת מדומה (בלי אמולטור).
// שימוש: node ui-pi-deal.js <www-dir> [shots-dir]
const path = require('path');
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const ok = (route, result) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result }) });
const calls = [];
const CATS = [{ id: 'c1', name: 'חטיפים', parent: '', ord: 0 }];
// במבה פעמיים (10 ב-5, 2 בחינם), ביסלי עם הנחת ספק 10%, כוסות בבונוס
const LINES = [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 5, price: 9.9, pid: 'pA' }, { n: 'במבה מתנה', bc: '729001', qty: 2, unit: 'u', cost: 0, pid: 'pA' },
  { n: 'ביסלי', bc: '729002', qty: 5, unit: 'u', cost: 9, raw: '5 יח׳ × 10 הנחה 10% = 45', price: 15, pid: 'pB' }, { n: 'כוסות', bc: '729003', qty: 10, unit: 'u', cost: 1, price: 12, cat: 'c1' }];
const PA = { pid: 'pA', name: 'במבה', price: 9.9, sup: 'אסם', costx: 5, cost: 5.9, q: {}, cat: 'c1', sub: '' }, PB = { pid: 'pB', name: 'ביסלי', price: 15, sup: 'אסם', costx: 10, cost: 11.8, q: {}, cat: 'c1', sub: '' };
const M = [{ m: PA, k: 'pid', oth: [] }, { m: PA, k: 'pid', oth: [] }, { m: PB, k: 'pid', oth: [] }, { k: '', oth: [] }];
(async () => {
  const www = process.argv[2], OLD = process.env.OLD_SERVER === '1';
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm@x.co'); await page.setViewportSize({ width: 360, height: 760 });
  for (const fn of ['piClaim', 'piDraft', 'piBeat', 'piRelease', 'piFinish', 'piPromo']) await ctx.route('**/' + fn, async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData()).data || {}; } catch (e) { /* */ }
    calls.push({ fn, b: JSON.parse(JSON.stringify(b)) });
    if (fn === 'piClaim') return ok(route, Object.assign({ ok: true, id: b.id, inv: { st: 'new', sup: 'אסם', inv: '1', date: '2026-12-15', lines: JSON.parse(JSON.stringify(LINES)), np: 0 }, rev: 0, lk: { uid: 'm', name: 'm', t: Date.now() }, until: Date.now() + 1e6, vat: 18, ord: true, m: M, sav: 1, cats: CATS, pcat: 1, pro: 1 }, OLD ? {} : { dl: 1 }));
    if (fn === 'piDraft') return ok(route, { ok: true, rev: (b.rev || 0) + 1 });
    if (fn === 'piPromo') return ok(route, { ok: true, today: '2026-12-15', pr: [], all: [] });
    return ok(route, { ok: true, dup: false, updated: 2, added: 1, qty: 27, sv: 0, cr: 0 });
  });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => localStorage.setItem('lp-pione', 'all')); // 15.12.2026: הבדיקה הזו – על רשימת כל השורות (pricing-one.js)
  await page.evaluate(() => { const sh = document.getElementById('sheet'); if (sh && !sh.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 300);
  const shots = process.argv[3]; if (shots) require('fs').mkdirSync(shots, { recursive: true });
  await page.evaluate(() => go('piEd', 'i1')); await sleep(1800);
  const txt = () => page.evaluate(() => [0, 1, 2, 3].map((i) => { const b = document.getElementById('pid' + i); return b ? b.innerText : null; }));
  if (OLD) {
    const t = await txt(); const o = await page.evaluate(() => PI.out());
    check('שרת ישן (בלי dl): אין תיבת מבצע ולא נשלחים שדות חדשים', t.every((x) => x === null) && o.every((l) => !('rc' in l) && !('dk' in l)), { t, o });
    await page.evaluate(() => ACT.piFin()); await sleep(400);
    await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="piFinF"]'); if (f) f.requestSubmit(); }); await sleep(1200);
    const fin = calls.filter((c) => c.fn === 'piFinish').pop();
    check('שרת ישן: הסיום נשלח בלי השדות החדשים', fin && fin.b.lines.every((l) => !('rc' in l) && !('dk' in l)), fin && fin.b.lines);
  } else {
    let t = await txt();
    check('אותו מוצר במחיר אחר / בחינם – מסומן מבצע, מחיר רגיל 5, רווח מבצע 10', /מבצע/.test(t[1]) && /אותו מוצר במחיר אחר/.test(t[1]) && /מחיר רגיל 5 ₪/.test(t[1]) && /רווח מבצע 10 ₪/.test(t[1]) && !/רווח מבצע/.test(t[0]), t);
    check('הנחת ספק 10% מהחשבונית – מבצע כברירת מחדל, מחיר רגיל 10', /הנחת ספק 10%/.test(t[2]) && /מחיר רגיל 10 ₪/.test(t[2]), t[2]);
    let o = await page.evaluate(() => PI.out());
    check('השורה נשלחת עם rc ו-dk', o[2].rc === 10 && o[2].dk === 'pct', o[2]);
    const mg = await page.evaluate(() => document.getElementById('pim1') ? document.getElementById('pim1').innerText : document.querySelector('#pil0') && document.querySelector('#pil0').innerText.match(/רווח: [^\n]*/)[0]);
    check('אחוז הרווח בשורת המתנה – לפי העלות הרגילה (לא אינסופי)', !/—/.test(String(mg)), mg);
    // הנחה קבועה
    await page.evaluate(() => document.querySelector('#pid2 [data-a="piDlO"]').click()); await sleep(200);
    await page.evaluate(() => { const c = document.querySelector('#pid2 input[data-c="piDlFix"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
    t = await txt(); o = await page.evaluate(() => PI.out());
    check('"הנחה קבועה" – לא מבצע', /הנחה קבועה/.test(t[2]) && !/רווח מבצע/.test(t[2]) && o[2].dk === 'fix', { t: t[2], o: o[2] });
    // בונוס: כוסות ב-1 במקום 5, בזכות ביסלי – קבוצה 1 לשתיהן
    await page.evaluate(() => document.querySelector('#pid3 [data-a="piDlO"]').click()); await sleep(200);
    await page.evaluate(() => {
      const i = document.querySelector('#pid3 input[data-k="rc"]'); i.value = '5'; i.dispatchEvent(new Event('input', { bubbles: true }));
      const d = document.querySelector('#pid3 input[data-k="dt"]'); d.value = 'בזכות ביסלי'; d.dispatchEvent(new Event('input', { bubbles: true }));
      const s = document.querySelector('#pid3 select[data-c="piDlBg"]'); s.value = '1'; s.dispatchEvent(new Event('change', { bubbles: true }));
      const s2 = document.querySelector('#pid2 select[data-c="piDlBg"]'); s2.value = '1'; s2.dispatchEvent(new Event('change', { bubbles: true }));
    }); await sleep(300);
    t = await txt(); o = await page.evaluate(() => PI.out());
    check('בונוס נפרס: גם ביסלי וגם הכוסות עם רווח מבצע, קבוצה 1', /בונוס/.test(t[2]) && /בונוס/.test(t[3]) && /קבוצת בונוס 1/.test(t[3]) && /בזכות ביסלי/.test(t[3]) && o[3].bg === 1 && o[3].rc === 5 && o[3].dk === 'bon' && o[2].bg === 1, { t, o3: o[3] });
    const sum = await page.evaluate(() => { const s = document.getElementById('piDlSum'); return s && s.innerText; });
    check('סיכום מבצעים מעל "סיום ושמירה" (במבה 10 + בונוס 40 = 50)', /3 מוצרים/.test(sum) && /50 ₪/.test(sum), sum);
    if (shots) await page.screenshot({ path: path.join(shots, 'pi-deal.png'), fullPage: true });
    await sleep(2000);
    const dr = calls.filter((c) => c.fn === 'piDraft').pop();
    check('הטיוטה בשרת כוללת את המבצע', dr && dr.b.lines[3].rc === 5 && dr.b.lines[3].dt === 'בזכות ביסלי', dr && dr.b.lines[3]);
    await page.evaluate(() => ACT.piFin()); await sleep(400);
    await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="piFinF"]'); if (f) f.requestSubmit(); }); await sleep(1200);
    const fin = calls.filter((c) => c.fn === 'piFinish').pop();
    check('סיום: השדות נשלחים', fin && fin.b.lines[3].bg === 1 && fin.b.lines[2].dk === 'fix', fin && fin.b.lines);
  }
  check('אין שגיאות JavaScript', !page.__errors.length, page.__errors);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
