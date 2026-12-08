'use strict';
// קטלוג באתר החנות (ox-site.js, א5, 8.12.2026): כרטיס במסך "הגדרות הזמנות" – מוצג רק כשלעסק יש אתר; קטגוריות, הסתרת מוצר, סניף, "סנכרן עכשיו".
// רשת מדומה. שימוש: node ui-ox-site.js <www-dir> [out.json] [shots-dir].
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } });
const doc = (p, f) => ({ document: { name: 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/' + p, fields: f } });
const CATS = [doc('cat/c1', { name: S('מאפים'), ord: N(0) }), doc('cat/s1', { name: S('לחמים'), parent: S('c1'), ord: N(0) }), doc('cat/c2', { name: S('עוגות'), ord: N(1) })];
const PROD = [doc('prod/pA', { name: S('עוגת שוקולד'), price: N(12), on: { booleanValue: true }, cat: S('c2') }), doc('prod/pB', { name: S('לחם מחמצת'), price: N(10.5), on: { booleanValue: true }, cat: S('c1') })];
const ORG = M({ v: N(1), branches: A([M({ id: S('br1'), name: S('נחל לכיש'), on: { booleanValue: true } }), M({ id: S('br2'), name: S('יהודה הנשיא'), on: { booleanValue: true } })]) });

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const log = []; const calls = [];
  const { ctx, page } = await H.newPage(browser, www, cfg, log, 'm');
  let SITE = { site: true, cfg: null, brDef: 'br1', last: null };
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const body = req.postData() || '';
    if (/:runQuery$/.test(u.pathname)) { let c = ''; try { c = JSON.parse(body).structuredQuery.from[0].collectionId; } catch (e) { /* */ }
      const r = c === 'prod' ? PROD : c === 'cat' ? CATS : [];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r.length ? r : [{ readTime: '2026-01-01T00:00:00Z' }]) }); }
    if (/\/ordcfg\/main$/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: { src: M({ br1: S('stock') }) } }) });
    if (/\/documents\/b\/biz-o$/.test(u.pathname) && req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: { dataRoot: S('b'), status: S('active'), name: S('עסק בדיקה'), features: M(Object.fromEntries(Object.keys(ALL).map((k) => [k, { booleanValue: true }]))), org: ORG } }) });
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    let r = { ok: true };
    if (n === 'siteCfgGet') r = SITE;
    if (n === 'setSiteCfg') { const c = Object.assign({ cats: [], hide: [], br: null }, SITE.cfg || {}, d); SITE = Object.assign({}, SITE, { cfg: { cats: c.cats, hide: c.hide, br: c.br } }); r = { ok: true, cfg: SITE.cfg }; }
    if (n === 'siteCatSyncNow') r = { ok: true, at: Date.UTC(2026, 11, 8, 10), br: 'br1', n: { shown: 2, written: 2, created: 1, conf: 1 }, conf: [{ pid: 'pB', name: 'לחם מחמצת', why: 'pack' }] };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
  });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 320, height: 700 });
  const goV = (v) => page.evaluate((v) => { NAV = [{ v: 'home' }]; go(v); }, v);
  const txt = () => page.evaluate(() => document.getElementById('main').innerText);
  await goV('oxCfg'); await H.settle(page, 800);
  const t1 = await txt();
  check('1 עסק עם אתר: הכרטיס "קטלוג באתר החנות" מוצג, עם הודעת "עוד לא מחובר"; "סנכרן עכשיו" כבוי עד השמירה', /קטלוג באתר החנות/.test(t1) && /עוד לא מחובר/.test(t1) && await page.$eval('[data-a=oxSiteSync]', (b) => b.disabled), t1.slice(-400));
  check('2 קטגוריות ראשיות בלבד (מאפים, עוגות; בלי תת־קטגוריה), בורר סניף עם ברירת מחדל', /מאפים/.test(t1) && /עוגות/.test(t1) && !(await page.$('[data-c=oxSiteCat][data-k=s1]')) && /ברירת מחדל \(נחל לכיש\)/.test(t1));
  await page.check('[data-c=oxSiteCat][data-k=c2]'); await H.settle(page, 400);
  const c1 = calls.filter((c) => c.n === 'setSiteCfg').pop();
  check('3 סימון קטגוריה שומר בשרת (setSiteCfg { cats })', c1 && JSON.stringify(c1.d.cats) === '["c2"]', c1 && c1.d);
  await page.selectOption('select[data-c=oxSiteBr]', 'br2'); await H.settle(page, 400);
  check('4 בחירת סניף שומרת br', calls.filter((c) => c.n === 'setSiteCfg').pop().d.br === 'br2');
  await page.fill('input[data-i=oxSiteQ]', 'שוקולד'); await H.settle(page, 200);
  await page.click('[data-a=oxSiteHide][data-id=pA]'); await H.settle(page, 400);
  const t2 = await txt();
  check('5 הסתרת מוצר דרך חיפוש: נשמר hide ומופיע ברשימת המוסתרים עם "הצג באתר"', JSON.stringify(calls.filter((c) => c.n === 'setSiteCfg').pop().d.hide) === '["pA"]' && !!(await page.$('[data-a=oxSiteShow][data-id=pA]')), t2.slice(-300));
  await page.click('[data-a=oxSiteSync]'); await H.settle(page, 500);
  const t3 = await txt();
  check('6 "סנכרן עכשיו": נקרא siteCatSyncNow ומוצג דוח עם מוצר שלא חובר', calls.some((c) => c.n === 'siteCatSyncNow') && /2 מוצרים מוצגים באתר/.test(t3) && /לא חוברו/.test(t3), t3.slice(-300));
  const m = await page.evaluate(() => { const R = document.getElementById('main'); const els = [...R.querySelectorAll('[data-a^=oxSite], [data-c=oxSiteBr], [data-i=oxSiteQ]')].filter((e) => e.getBoundingClientRect().width > 0);
    return { small: els.filter((e) => e.getBoundingClientRect().height < 44 && !e.closest('label.f')).map((e) => e.dataset.a || e.dataset.c), sw: document.documentElement.scrollWidth, iw: innerWidth }; });
  check('7 מסך 320: כפתורים ≥44, בלי גלילה לרוחב', m.small.length === 0 && m.sw <= m.iw, m);
  if (shots) await page.screenshot({ path: path.join(shots, 'קטלוג-אתר.png'), fullPage: true });
  // עסק בלי אתר – לא מוצג כלום
  SITE = { site: false };
  await page.evaluate(() => { const b = SY.bizId; SY.bizId = 'biz-zz'; }); await goV('oxCfg'); await H.settle(page, 600);
  const t4 = await txt();
  check('8 עסק בלי אתר: הכרטיס לא מוצג', !/קטלוג באתר החנות/.test(t4), t4.slice(-200));
  const jsErr = log.filter((l) => /pageerror|TypeError|ReferenceError/.test(l));
  check('9 בלי שגיאות JavaScript', jsErr.length === 0, jsErr.slice(0, 3));
  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
