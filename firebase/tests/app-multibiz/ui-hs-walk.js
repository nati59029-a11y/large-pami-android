'use strict';
// חוסרים – "כל המוצרים" (www/hs-walk.js, 23.12.2026). רשת מדומה, בלי אמולטור.
// רשימה, חיפוש, חסר במדף / צריך לשבוע הקרוב (בלי כפילות), אוסף ספקים, מלאי, השבתה, דלג/הבא/סיום, עריכה, עובד בלי הזמנות.
// שימוש: node ui-hs-walk.js <www-dir> [shots-dir]
const fs = require('fs'); const path = require('path'); const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => ({ integerValue: String(v) }), B = (v) => ({ booleanValue: v }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } });
const ROOT = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const doc = (p, f) => ({ name: ROOT + p, fields: f, createTime: '2026-11-03T09:00:00Z', updateTime: '2026-11-03T09:00:00Z' });
const PR = () => ({ pA: { name: S('חלב 3%'), price: N(7), cat: S('c1'), sup: S('תנובה'), barcode: S('7290001'), on: B(true), q: M({ br1: N(5) }) }, pB: { name: S('קוטג'), price: N(6), cat: S('c1'), on: B(true), q: M({}) },
  pC: { name: S('אורז'), price: N(9), cat: S('c2'), sup: S('סוגת'), on: B(true), q: M({ br1: N(2) }) }, pD: { name: S('ישן'), price: N(1), cat: S('c2'), on: B(false), q: M({}) } });
const ORG = M({ v: N(1), branches: A([M({ id: S('br1'), name: S('סניף 1'), on: B(true) })]) });

(async () => {
  const [www, shots] = process.argv.slice(2); if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch(); const P = PR(), HR = {}, calls = [], errs = []; let slow = 0;
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm'); page.on('pageerror', (e) => errs.push(String(e)));
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), body = req.postData() || '', R = decodeURIComponent(u.pathname).split('/documents')[1] || '';
    const ok = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (/:runQuery$/.test(R)) { const q = JSON.parse(body).structuredQuery, c = q.from[0].collectionId; let L = [];
      if (c === 'prod') L = Object.keys(P).map((k) => doc('prod/' + k, P[k])); if (c === 'cat') L = [doc('cat/c1', { name: S('חלב'), ord: N(1) }), doc('cat/c2', { name: S('מזווה'), ord: N(2) })];
      if (c === 'hsr') L = Object.keys(HR).filter((k) => { const cf = q.where.compositeFilter, st = HR[k].st.stringValue; return cf ? HR[k].pr && HR[k].pr.mapValue.fields.id.stringValue === cf.filters[0].fieldFilter.value.stringValue && ['open', 'pend'].includes(st) : st === q.where.fieldFilter.value.stringValue; }).map((k) => doc('hsr/' + k, JSON.parse(JSON.stringify(HR[k]))));
      if (c === 'hsr' && slow && q.where.fieldFilter) await new Promise((r) => setTimeout(r, slow));
      return ok(L.length ? L.map((d) => ({ document: d })) : [{ readTime: 'x' }]); }
    let k = /\/prod\/(\w+)$/.exec(R); if (k && P[k[1]]) return ok(doc('prod/' + k[1], P[k[1]]));
    if (/\/hsr$/.test(R) && m === 'POST') { const id = u.searchParams.get('documentId'); HR[id] = JSON.parse(body).fields; return ok(doc('hsr/' + id, HR[id])); }
    k = /\/hsr\/(\w+)$/.exec(R); if (k && HR[k[1]]) { if (m === 'PATCH') { const f = JSON.parse(body).fields; u.searchParams.getAll('updateMask.fieldPaths').forEach((x) => { if (x in f) HR[k[1]][x] = f[x]; else delete HR[k[1]][x]; }); } return ok(doc('hsr/' + k[1], HR[k[1]])); }
    if (/\/b\/biz-o$/.test(R) && m === 'GET') return ok({ name: 'x', fields: { dataRoot: S('b'), status: S('active'), name: S('עסק בדיקה'), features: M(Object.fromEntries(Object.keys(ALL).map((x) => [x, B(true)]))), org: ORG } });
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => { const n = new URL(route.request().url()).pathname.split('/').pop(), d = (JSON.parse(route.request().postData() || '{}').data) || {}; calls.push({ n, d });
    if (n === 'saveProduct' && P[d.id]) { P[d.id].on = B(d.on !== false); if (d.sep !== undefined) P[d.id].sep = S(d.sep); if (d.cols) P[d.id].cols = A(d.cols.map(S)); if (d.alts) P[d.id].alts = A(d.alts.map((a) => M(Object.fromEntries(Object.entries(a).map(([x, v]) => [x, S(v)]))))); }
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: n === 'getCosts' ? { cost: { pA: 5 } } : { ok: true } }) }); });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); }); await H.settle(page, 500);
  await page.setViewportSize({ width: 390, height: 844 });
  const T = () => page.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' '));
  const J = (o) => JSON.stringify(o), last = (n) => calls.filter((c) => c.n === n).pop();
  const clk = async (s) => { await page.click(s); await H.settle(page, 350); };
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  const shot = (n) => shots && page.screenshot({ path: path.join(shots, n + '.png') });
  const rows = () => page.evaluate(() => [...document.querySelectorAll('#hwL [data-hw]')].map((e) => e.dataset.hw).join());
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('hs'); }); await H.settle(page, 900);
  await clk('[data-a=hsTab][data-v=all]'); await H.settle(page, 900);
  check('1 רשימת כל המוצרים הפעילים, לפי קטגוריה ושם; מושבת לא מופיע', await rows() === 'pA,pB,pC', await rows());
  check('1א לא נפתחה עריכה בלי לחיצה; בלי גלילה לרוחב', !(await page.$('#dlg[open]')) && await wide()); await shot('walk-1-רשימה');
  await page.fill('[data-i=hwS]', '7290001'); await H.settle(page, 200); check('2 חיפוש לפי ברקוד', await rows() === 'pA'); await page.fill('[data-i=hwS]', ''); await H.settle(page, 200);
  await clk('[data-a=hwGo]'); check('3 מעבר: המוצר הראשון', /חלב 3%/.test(await T()) && /מוצר 1 מתוך 3/.test(await page.evaluate(() => document.body.innerText)), (await T()).slice(0, 200));
  await clk('[data-a=hwNeed][data-k=shelf]'); let id = Object.keys(HR)[0], h = HR[id];
  check('4 חסר במדף: נכנס מיד, פתוח, עם הספק והמוצר', Object.keys(HR).length === 1 && h.st.stringValue === 'open' && h.ur.stringValue === 'shelf' && h.pr.mapValue.fields.id.stringValue === 'pA' && h.supN.arrayValue.values[0].stringValue === 'תנובה', h);
  await clk('[data-a=hwNeed][data-k=week]'); check('5 "צריך לשבוע הקרוב" על אותו מוצר מעדכן, בלי כפילות', Object.keys(HR).length === 1 && HR[id].ur.stringValue === 'week' && /לא דחוף/.test(await T()));
  await shot('walk-2-מוצר');
  await clk('[data-a=hwAlt]'); await page.fill('[data-i=hwAl][data-k=sup]', 'שטראוס'); await page.fill('[data-i=hwAl][data-k=n]', 'חלב יטבתה'); await page.fill('[data-i=hwAl][data-k=bc]', '7295555'); await shot('walk-3-אוסף'); await clk('[data-a=hwAlSave]');
  const sp = last('saveProduct').d; check('6 אוסף ספקים נשמר במוצר בלי לשנות שם/מחיר/ברקוד', J(sp.alts) === J([{ sup: 'שטראוס', n: 'חלב יטבתה', bc: '7295555' }]) && sp.name === 'חלב 3%' && sp.price === 7 && sp.barcode === '7290001' && sp.on === true, sp);
  check('6א החוסר הפתוח עודכן לשני הספקים', HR[id].supN.arrayValue.values.map((v) => v.stringValue).join() === 'תנובה,שטראוס' && /יטבתה/.test(J(HR[id].sx)), HR[id]);
  await page.fill('[data-i=hwQ]', '3'); await clk('form[data-f=hwQF] button'); const st = last('stockSet').d;
  check('7 הזנת מלאי: 3 בסניף 1, ומוצג מיד', st.pid === 'pA' && st.qty === 3 && st.br === 'br1' && /רשום במלאי 3/.test(await T()), st);
  const c0 = calls.length; await page.fill('[data-i=hwQ]', '-2'); await clk('form[data-f=hwQF] button'); check('7א כמות שלילית לא נשלחת', !calls.slice(c0).some((c) => c.n === 'stockSet')); await page.fill('[data-i=hwQ]', '');
  await clk('[data-a=hwEdit]'); check('8 עריכה נפתחת בלחיצה: שם ועלות', await page.evaluate(() => { const f = document.querySelector('#dlg[open] form[data-f=oxPF]'); return !!f && f.name.value === 'חלב 3%' && f.cost.value === '5'; })); await page.evaluate(() => closeDlg());
  await clk('[data-a=hwNext]'); check('9 הבא: קוטג', /קוטג/.test(await T()) && /דלג למוצר הבא/.test(await T()));
  await clk('[data-a=hwNeed][data-k=shelf]'); const g = Object.values(HR).find((x) => x.n.stringValue === 'קוטג'); check('9א מוצר בלי ספק – פריט כללי', g && g.gen.booleanValue === true);
  await clk('[data-a=hwOff]'); await clk('#dlg [data-a=yes]'); await H.settle(page, 400);
  check('10 השבתה: on:false, החוסר שלו ירד, ועוברים לבא', last('saveProduct').d.id === 'pB' && last('saveProduct').d.on === false && g.st.stringValue === 'del' && /אורז/.test(await T()), { t: (await T()).slice(0, 150) });
  await clk('[data-a=hwNext]'); check('11 סיום המעבר', /סיימתם לעבור/.test(await T()));
  await clk('[data-a=hwBack][data-v=sup]'); const t = await T(); check('12 לפי ספק: אצל שני הספקים, כל אחד בשם שלו, לא דחוף', /תנובה/.test(t) && /חלב יטבתה \(ברקוד 7295555\)/.test(t) && /לא דחוף/.test(t) && await wide(), t.slice(0, 400)); await shot('walk-4-ספק');
  await clk('[data-a=hsTab][data-v=all]'); check('13 המושבת לא ברשימה; ההתקדמות נשמרה', await rows() === 'pA,pC' && /עברתם השבוע על 2 מתוך 2/.test(await T()), (await T()).slice(0, 250));
  // ליקויי הבודק (23.12.2026)
  const card = (pid) => page.evaluate((x) => ACT.hwOpen({ dataset: { id: x } }), pid).then(() => H.settle(page, 300)), cnt = (n) => Object.values(HR).filter((x) => x.n.stringValue === n && x.st.stringValue === 'open').length;
  await card('pC'); slow = 1200; await page.evaluate(() => { __hs.HS().at = 0; __hs.load(); }); await clk('[data-a=hwNeed][data-k=shelf]'); await H.settle(page, 1500); slow = 0;
  const seen = /הסרה מהחוסרים/.test(await T()); await clk('[data-a=hwNeed][data-k=shelf]'); check('16 לחיצה בזמן רענון: הסימון נשאר, בלי כפילות', seen && cnt('אורז') === 1, { seen, n: cnt('אורז') });
  const k0 = Object.keys(HR).find((k) => HR[k].n.stringValue === 'אורז'); HR.w2 = Object.assign(JSON.parse(J(HR[k0])), { by: S('w2') }); delete HR[k0]; await page.evaluate(() => { __hs.HS().L = []; rerender(); }); await clk('[data-a=hwNeed][data-k=week]');
  check('17 עובד אחר כבר סימן: מעדכנים את שלו, בלי כפילות', cnt('אורז') === 1 && HR.w2.ur.stringValue === 'week');
  HR.w3 = Object.assign(JSON.parse(J(HR.w2)), { cust: M({ nm: S('דנה'), ph: S('0501234567') }) }); delete HR.w3.ur; await page.evaluate(() => { __hs.HS().L = []; __hs.HS().at = 0; return __hs.load(); }); await H.settle(page, 400);
  await page.evaluate(() => { const h = __hs.HS(); h.L = h.L.filter((x) => x.cust); rerender(); }); await clk('[data-a=hwUn]'); check('18 הסרה של בקשת לקוח – שואלים קודם', /דנה/.test(await page.evaluate(() => (document.querySelector('#dlg[open]') || {}).innerText || '')) && HR.w3.st.stringValue === 'open'); await page.evaluate(() => closeDlg());
  await clk('[data-a=hwOff]'); await clk('#dlg [data-a=yes]'); await H.settle(page, 500); check('19 השבתה מורידה את כל החוסרים של המוצר', cnt('אורז') === 0 && P.pC.on.booleanValue === false, { n: cnt('אורז') });
  await card('pA'); P.pA.price = N(99); await clk('[data-a=hwEdit]'); check('22 עריכה נפתחת עם המחיר העדכני מהשרת', await page.evaluate(() => document.querySelector('#dlg form[data-f=oxPF]').price.value === '99')); await page.evaluate(() => closeDlg());
  P.pE = { name: S('טונה'), price: N(5), cat: S('c2'), on: B(true), q: M({}), sup: S('סוגת') }; await page.evaluate(() => { __ox.P = __ox.P.concat([{ id: 'pE', name: 'טונה', price: 5, cat: 'c2', q: {} }]); }); await card('pE'); await clk('[data-a=hwNeed][data-k=shelf]');
  check('23 "חסר" לוקח את הספק שנוסף בינתיים במכשיר אחר', Object.values(HR).some((x) => x.n.stringValue === 'טונה' && x.supN.arrayValue.values.length === 1 && x.supN.arrayValue.values[0].stringValue === 'סוגת'));
  // צבעים וגדלים
  for (const [k, n] of [['f1', 'צלחות אדום 20'], ['f2', 'אגרטל'], ['f3', 'צלחות כחולות 10'], ['f4', 'צלחות לבן']]) P[k] = { name: S(n), price: N(5), cat: S(k === 'f4' ? '' : 'c2'), barcode: S('72900000000' + k[1]), on: B(true), q: M({}), sup: S('סוגת') };
  await page.evaluate((L) => { __ox.P = __ox.P.concat(L); __hs.HS().tab = 'all'; NAV = [{ v: 'home' }]; go('hs'); }, [['f1', 'צלחות אדום 20'], ['f2', 'אגרטל'], ['f3', 'צלחות כחולות 10'], ['f4', 'צלחות לבן']].map(([id, name]) => ({ id, name, price: 5, cat: id === 'f4' ? '' : 'c2', barcode: '72900000000' + id[1], q: {}, sup: 'סוגת' }))); await H.settle(page, 400);
  check('24 צבעים של אותו מוצר ברצף', /f1,f3,f4|f3,f1,f4|f1,f4,f3|f4,f1,f3|f3,f4,f1|f4,f3,f1/.test(await rows()) && /צבע \/ גודל 1 מתוך 3/.test(await T()), await rows());
  await card('f2'); await clk('[data-a=hwCol]'); await page.fill('form[data-f=hwCoF] textarea', 'אדום\nכחול, לבן'); await clk('form[data-f=hwCoF] button'); check('25 רשימת צבעים נשמרת במוצר', J(last('saveProduct').d.cols) === J(['אדום', 'כחול', 'לבן']));
  const hf = () => Object.values(HR).filter((x) => x.n.stringValue === 'אגרטל'); await clk('[data-a=hwNeed][data-k=shelf]'); check('26 "חסר" שואל קודם איזה צבע', !hf().length && !!(await page.$('#dlg[open] [data-a=hwV]')));
  await clk('[data-a=hwVok]'); check('26א בלי בחירה – לא נשמר', !hf().length); await clk('[data-a=hwV][data-n="0"]'); await clk('[data-a=hwV][data-n="2"]'); await shot('walk-5-צבעים'); await clk('[data-a=hwVok]');
  const vs = () => hf()[0].vr.arrayValue.values.map((v) => v.stringValue).join(); check('27 נשמרו הצבעים שנבחרו', hf().length === 1 && vs() === 'אדום,לבן' && await wide()); await shot('walk-6-מוצר-צבעים');
  await clk('[data-a=hwNeed][data-k=shelf]'); await clk('[data-a=hwV][data-n="1"]'); await clk('[data-a=hwVok]'); check('28 שינוי הבחירה מעדכן את אותו חוסר', hf().length === 1 && vs() === 'אדום,כחול,לבן');
  // הפרדה ידנית וחזרה
  await card('f3'); await clk('[data-a=hwFam]'); await shot('walk-7-הפרדה'); await clk('[data-a=hwFamOk]');
  check('28א הפרדה נשמרת במוצר המסומן בלבד', /^[a-z0-9]+$/.test(last('saveProduct').d.sep) && last('saveProduct').d.id === 'f3' && !/מתוך 3/.test(await T()) && /הופרד מהקבוצה/.test(await T()));
  // שניים הופרדו יחד; ההחזרה נכשלת אחרי הראשון, ולחיצה שנייה משלימה
  await page.evaluate(() => { const s = __ox.P.find((p) => p.id === 'f3').sep; __ox.P = __ox.P.map((p) => p.id === 'f4' ? Object.assign({}, p, { sep: s }) : p); rerender(); const f = window.fnCall; let n = 0; window.fnCall = function (a) { if (a === 'saveProduct' && ++n === 2) { window.fnCall = f; return Promise.reject(new Error('x')); } return f.apply(this, arguments); }; });
  await clk('[data-a=hwFam]'); await clk('[data-a=hwFamBack]'); check('28ב0 החזרה שנקטעה – החלון נשאר', !!(await page.$('#dlg[open] [data-a=hwFamBack]')) && await page.evaluate(() => __ox.P.filter((p) => p.sep).length) === 1); await clk('[data-a=hwFamBack]');
  check('28ב חזרה לסידור האוטומטי', last('saveProduct').d.sep === '' && /מתוך 3/.test(await T())); await card('f2');
  // שינוי ממכשיר אחר בזמן שהחלון פתוח; חוסר שנסגר במכשיר אחר
  const id1 = Object.keys(HR).find((k) => HR[k] === hf()[0]), av = (...a) => ({ arrayValue: { values: a.map(S) } });
  HR[id1].vr = av('אדום'); await clk('[data-a=hwNeed][data-k=shelf]'); await clk('[data-a=hwV][data-n="2"]'); HR[id1].vr = av('אדום', 'כחול'); await clk('[data-a=hwVok]');
  check('29 צבע שנוסף במכשיר אחר לא נדרס – מוצג שוב', vs() === 'אדום,כחול' && !!(await page.$('#dlg[open] [data-a=hwVok]'))); await clk('[data-a=hwVok]'); check('29א אחרי אישור – שלושתם', vs() === 'אדום,כחול,לבן');
  HR[id1].st = S('arr'); await clk('[data-a=hwNeed][data-k=shelf]'); await clk('[data-a=hwV][data-n="1"]'); await clk('[data-a=hwVok]');
  check('30 חוסר שכבר הגיע – נפתח חדש, הישן לא משתנה', hf().length === 2 && vs() === 'אדום,כחול,לבן' && hf()[1].vr.arrayValue.values.length === 1);
  await card('pA'); await clk('[data-a=hwAlt]'); P.pA.alts.arrayValue.values.push(M({ sup: S('טרה') })); await clk('[data-a=hwAlAdd]'); const nS = calls.filter((c) => c.n === 'saveProduct').length;
  await page.evaluate(() => { const i = [...document.querySelectorAll('[data-i=hwAl][data-k=sup]')].pop(); i.value = 'יוטבתה'; INP.hwAl(i); }); await clk('[data-a=hwAlSave]');
  check('20 אוסף שהשתנה במכשיר אחר – לא נדרס, ומוצג המעודכן', calls.filter((c) => c.n === 'saveProduct').length === nS && await page.evaluate(() => [...document.querySelectorAll('[data-i=hwAl][data-k=sup]')].some((i) => i.value === 'טרה'))); await page.evaluate(() => closeDlg());
  await page.evaluate((i) => { ACT.hsEdit({ dataset: { id: i } }); }, id); await H.settle(page, 400); await page.fill('[data-i=hsN]', 'גבינה צהובה'); await clk('form[data-f=hsSave] button:not([type])'); await H.settle(page, 400);
  check('21 שינוי שם החוסר מוחק את השם הישן אצל הספק', HR[id].n.stringValue === 'גבינה צהובה' && !HR[id].sx, HR[id]);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('hs'); }); await H.settle(page, 300);
  await page.evaluate(() => { SY.role = 'worker'; SY.perms = { hsD: true }; rerender(); }); await H.settle(page, 300);
  check('14 עובד בלי הרשאת הזמנות – מסך החוסרים בלי הלשונית', !!(await page.$('[data-a=hsTab][data-v=sup]')) && !(await page.$('[data-a=hsTab][data-v=all]')));
  check('15 בלי שגיאות JavaScript', !errs.length, errs);
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
