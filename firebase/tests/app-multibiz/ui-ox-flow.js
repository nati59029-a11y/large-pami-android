'use strict';
// OX-FLOW (ox-flow.js, 16.12.2026): הזמנה חדשה בשלבים. מבוסס על ui-ord-cust.js (אותה רשת מדומה).
// ישן: לקוחות (orders-cust.js, fb/ord-cust): טלפון ראשון בהזמנה (2026-11-09, ת"ז רק בניוד), לקוח עסקי, כרטיס לקוח, סיטונאי (מנהל), ייבוא עם חיתוך כרטיס ל-4 ספרות.
// רשת מדומה. שימוש: node ui-ord-cust.js <www-dir> [out.json] [shots-dir]. MUTATE=card – באג מכוון: בלי חיתוך → בדיקה 6 נכשלת.
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } });
const doc = (p, f) => ({ document: { name: 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/' + p, fields: f } });
const LINK = 'https://pay.example.com/secret-biz-123';
const T1 = Date.UTC(2026, 10, 3, 8, 0, 0);
const ORD = [doc('ord/o1', { no: N(12), br: S('br1'), status: S('new'), custId: S('t123456782'), total: N(34.5), at: N(T1), byName: S('דנה'), cust: M({ name: S('משה כהן'), phone: S('0501234567'), addr: S('הרצל 1') }), items: A([M({ pid: S('pA'), n: S('עוגת שוקולד'), qty: N(2), price: N(12) }), M({ pid: S('pB'), n: S('לחם מחמצת'), qty: N(1), price: N(10.5), from: S('br2') })]) }),
  doc('ord/o2', { no: N(11), br: S('br2'), status: S('paid'), total: N(80), at: N(T1 - 9e6), cust: M({ name: S('רחל'), phone: S('0521112222') }), items: A([M({ n: S('מגש אירוח'), qty: N(1), price: N(80) })]), paid: M({ method: S('link'), last4: S('4242'), at: N(T1), amt: N(80) }) })];
const PROD = [doc('prod/pA', { name: S('עוגת שוקולד'), price: N(12), barcode: S('7290001'), on: { booleanValue: true }, q: M({ br1: N(5), br2: N(1) }) }),
  doc('prod/pB', { name: S('לחם מחמצת'), price: N(10.5), on: { booleanValue: true }, q: M({ br1: N(0), br2: N(8) }) })];
const TZ = '123456782';
const TZL = '222222226', LN = 'א'.repeat(45), LA = 'ב'.repeat(120);
const BIZC = doc('cust/cBizAbCdEfGhIjKlMnOp', { name: S('מרכול השכונה'), bn: S('מרכול השכונה'), vat: S('514000001'), ct: S('יוסי'), phone: S('0543334444'), st: S('הנביאים 5'), city: S('בני ברק'), wholesale: { booleanValue: true }, brs: A([S('br1')]) });
const CUST = [BIZC, doc('cust/t' + TZL, { name: S(LN), phone: S('0507777777'), tz: S(TZL), addr: S(LA), mail: S('old@x.co') }), doc('cust/t' + TZ, { name: S('משה כהן'), phone: S('0501234567'), tz: S(TZ), last4: S('3456'), card: { booleanValue: true }, mail: S('moshe@x.co'), addr: S('הרצל 1'), x: M({ xcity: S('אשדוד') }) }),
  doc('cust/cAbCdEfGhIjKlMnOpQrSt', { name: S('בן כהן'), phone: S('0501234567'), addr: S('הגפן 2, אשקלון') })];
const ORG = M({ v: N(1), branches: A([M({ id: S('br1'), name: S('נחל לכיש'), on: { booleanValue: true } }), M({ id: S('br2'), name: S('יהודה הנשיא'), on: { booleanValue: true } })]) });

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  let src = www;
  if (process.env.MUTATE === 'card') {
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ord-')); fs.cpSync(www, tmp, { recursive: true });
    const f = path.join(tmp, 'orders-cust.js'); const s = fs.readFileSync(f, 'utf8'); const t = s.replace("if(/^\\d{13,19}$/.test(d))return {v:d.slice(-4),cut:1};", "if(/^\\d{13,19}$/.test(d))return {v:d,cut:1};");
    if (s === t) throw new Error('mutation target not found'); fs.writeFileSync(f, t); src = tmp;
  }
  { // זיהוי מספר כרטיס בשדות חופשיים (טלפון): כל תו שאינו אות/ספרה הוא מפריד
    const s = fs.readFileSync(path.join(src, 'orders-cust.js'), 'utf8');
    const line = s.split('\n').find((l) => l.startsWith('const CARD8='));
    const CARD8 = new Function(line.replace(/^const /, 'let ') + '\nreturn CARD8;')();
    for (const sep of ['\u2013', '\u2014', '\u05BE', '=', '!', '\u200F', '\u200B', '\u00A0', ' ', '.', '/', '@']) {
      const v = ['4580', '1234', '5678', '9012'].join(sep);
      if (!CARD8.test('x ' + v)) throw new Error('CARD8 missed separator ' + JSON.stringify(sep));
    }
    if (CARD8.test('רחוב 12 דירה 3456 כניסה 5678')) throw new Error('CARD8 false positive (letters separate runs)');
    console.log('ok card8 separators');
  }
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o', sa: 'biz-o' }, sa: { sa: 1 }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const log = []; const calls = [];
  const { ctx, page } = await H.newPage(browser, src, cfg, log, 'm');
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const body = req.postData() || '';
    if (/:runQuery$/.test(u.pathname)) { globalThis.__RQ = (globalThis.__RQ || []).concat([body]); let c = ''; try { c = JSON.parse(body).structuredQuery.from[0].collectionId; } catch (e) { /* */ }
      const r = c === 'cust' ? CUST : c === 'impJobs' ? (globalThis.__IJ || [{ readTime: '2026-11-03T09:00:00Z' }]) : c === 'ordpay' ? (globalThis.__OP || []) : c === 'ord' ? ORD : c === 'prod' ? PROD : c === 'stockLog' ? [doc('stockLog/s1', { name: S('עוגת שוקולד'), br: S('br1'), delta: N(5), why: S('in'), at: N(T1) })] : [{ readTime: '2026-11-03T09:00:00Z' }];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r) }); }
    const cm = /\/cust\/([^/]+)$/.exec(u.pathname); if (cm) { const d = CUST.find((x) => x.document.name.endsWith('/' + cm[1])); return d ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d.document) }) : route.fulfill({ status: 404, contentType: 'application/json', body: '{"error":{"code":404}}' }); }
    if (/\/custcfg\/main$/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: { xKeys: A([M({ k: S('xcity'), label: S('עיר') })]) } }) });
    if (/\/ordcfg\/main$/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: { pay: M({ mode: S('link'), has: { booleanValue: true } }), src: M({ br1: S('stock') }) } }) });
    if (/\/ord\/o1\/log/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [{ name: 'x/log/l1', fields: { t: N(T1), act: S('create'), note: S('₪34.5') } }] }) });
    if (/\/documents\/b\/biz-o$/.test(u.pathname) && req.method() === 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: { dataRoot: S('b'), status: S('active'), name: S('עסק בדיקה'), features: M(Object.fromEntries(Object.keys(ALL).map((k) => [k, { booleanValue: true }]))), org: ORG, brand: M({ name: S('עסק בדיקה') }) } }) });
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    if (globalThis.__OLD && /^(createOrder|saveCust)$/.test(n) && /"(sup|dk|lp|dp|brs)":/.test(JSON.stringify(d))) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'שדה לא מוכר בפריט: sup' } }) });
    const R = { saveCust: { ok: true, id: 't' + TZ }, setCustCfg: { ok: true, xKeys: [{ k: 'xcity', label: 'עיר' }, { k: 'xab12', label: 'הערות' }] }, importCusts: { ok: true, created: 2, updated: 0, same: 0, bad: [] }, createOrder: { id: 'o1', no: 13, total: 24, warn: [] }, mergeCust: { ok: true, id: 't' + TZ, from: 'cXyZ12345678901234567', ords: 1, cards: 1 }, getPayLink: { link: LINK, total: 34.5 }, markOrderPaid: { ok: true }, setBusinessPayLink: { ok: true, mode: 'link', has: true }, getBackupKey: { key: Buffer.alloc(32, 7).toString('base64') }, getCard: n === 'getCard' && d.act === 'view' ? { card: { num: '5326100020003456', exp: '03/29', name: 'Moshe C', cvv: '987' } } : { card: { num: '5326100020003456' } }, setCard: { ok: true, last4: '3456' }, delCard: { ok: true } };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R[n] || { ok: true } }) });
  });
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 390, height: 844 });
  const M3 = `(() => { const P = (s) => { const m = /rgba?\\(([^)]+)\\)/.exec(s); if (!m) return [0,0,0,0]; const a = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [a[0],a[1],a[2],a.length>3?a[3]:1]; };
    const lin = (v) => { v /= 255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; const L = (c) => 0.2126*lin(c[0])+0.7152*lin(c[1])+0.0722*lin(c[2]);
    const bgOf = (el) => { const layers = []; for (let e = el; e; e = e.parentElement) { const c = P(getComputedStyle(e).backgroundColor); if (c[3] > 0) layers.push(c); if (c[3] >= 1) break; } let acc = [255,255,255]; const d = document.createElement('i'); d.style.color = getComputedStyle(document.documentElement).getPropertyValue('--bg'); document.body.appendChild(d); const bg = P(getComputedStyle(d).color); d.remove(); if (!layers.length || layers[layers.length-1][3] < 1) acc = bg.slice(0,3); for (let i = layers.length-1; i >= 0; i--) { const c = layers[i]; acc = [0,1,2].map((k) => c[k]*c[3]+acc[k]*(1-c[3])); } return acc; };
    window.__cr = (el) => { const f = P(getComputedStyle(el).color), b = bgOf(el); const fg = [0,1,2].map((k) => f[k]*f[3]+b[k]*(1-f[3])); const x = L(fg), y = L(b); return Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*100)/100; };
    window.__q = (root) => { const R = document.querySelector(root); const els = [...R.querySelectorAll('button, a, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio])')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
      const small = els.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 && !e.closest('label.f'); }).map((e) => (e.dataset.a || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height));
      const txt = [...R.querySelectorAll('b, small, .note, .tag, button, span')].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && e.getBoundingClientRect().width > 0);
      const crs = txt.map((e) => [__cr(e), (e.textContent||'').trim().slice(0,20)]).sort((a,b) => a[0]-b[0]);
      return { small, minCr: crs.length ? crs[0] : null, sw: document.documentElement.scrollWidth, iw: innerWidth, text: R.innerText }; }; })()`;
  await page.evaluate(M3);
  const setDs = (t) => page.evaluate((t) => { SY.biz = Object.assign({}, SY.biz, { brand: { name: 'עסק בדיקה', colors: {}, theme: t, base: 'dark-gold' } }); BZK = '~'; bzSkin(); }, t);
  const shot = async (n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), fullPage: false }); };
  const screen = async (name, open, root) => { const r = {}; for (const t of ['a', 'b', 'c']) { await setDs(t); await open(); await H.settle(page, 400); await page.evaluate(M3);
      await page.setViewportSize({ width: 320, height: 700 }); await H.settle(page, 100); const n = await page.evaluate((rt) => __q(rt), root || '#main');
      await page.setViewportSize({ width: 390, height: 844 }); await H.settle(page, 100); r[t] = n; await shot(`${name}-${t}`); } return r; };
  const okAll = (r) => ['a', 'b', 'c'].every((t) => r[t].small.length === 0 && r[t].sw <= r[t].iw && (!r[t].minCr || r[t].minCr[0] >= 4.5));
  const sum = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, [v.small, v.minCr, v.sw + '/' + v.iw]]));
  const goV = (v, a) => page.evaluate(([v, a]) => { NAV = [{ v: 'home' }]; go(v, a); }, [v, a]);



  const draft = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__ox.draft || null)));
  const vis = () => page.evaluate(() => [...document.querySelectorAll('#main input, #main textarea, #main select')].filter((e) => e.offsetParent).map((e) => e.dataset.k || e.id || e.dataset.i));
  // 1. מסך ראשון: שורה אחת + "לקוח חדש" בלבד
  const s1 = await screen('flow-1-לקוח', async () => { await page.evaluate(() => { window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); }); await H.settle(page, 400); });
  const v1 = await vis(); const t1 = await page.innerText('#main');
  check('1 מסך ראשון: רק שורת חיפוש לקוח וכפתור לקוח חדש; מגע/ניגודיות/גלילה', okAll(s1) && v1.length === 1 && v1[0] === 'oxfq' && /לקוח חדש/.test(t1) && !/מוצרים/.test(t1) && !/סה״כ/.test(t1), { v1, s1: sum(s1) });
  const rc = await page.evaluate(() => ({ t: document.getElementById('oxfhits').innerText, ids: [...document.querySelectorAll('#oxfhits [data-a=oxfPick]')].map((b) => b.dataset.id) }));
  await shot('flow-1-אחרונים');
  check('1ב שורה ריקה: "לקוחות אחרונים" מההזמנות, לחיצה פותחת ישר את ההזמנה ללקוח', /לקוחות אחרונים/.test(rc.t) && rc.ids[0] === 't' + TZ && rc.ids.length === 1, rc);
  // 2. חיפוש לפי חלק משם, טלפון, עיר וע.מ – פרטי ועסקי
  const hit = async (q) => { await page.fill('#oxfq', q); await H.settle(page, 300); return page.evaluate(() => [...document.querySelectorAll('#oxfhits [data-a=oxfPick]')].map((b) => b.dataset.id)); };
  const hName = await hit('כהן'), hPh = await hit('050-1234567'), hCity = await hit('בני ברק'), hVat = await hit('514000001'), hTypo = await hit('מרכל'), hExact = await hit('משה כהן');
  check('2 חיפוש לקוח בשורה אחת: שם, טלפון, עיר, ע.מ, שגיאת כתיב; התאמה מדויקת ראשונה', hName.includes('t' + TZ) && hName.includes('cAbCdEfGhIjKlMnOpQrSt') && hPh.length === 2 && hCity[0] === 'cBizAbCdEfGhIjKlMnOp' && hVat[0] === 'cBizAbCdEfGhIjKlMnOp' && hTypo.includes('cBizAbCdEfGhIjKlMnOp') && hExact[0] === 't' + TZ, { hName, hPh, hCity, hVat, hTypo, hExact });
  // 3. בחירת לקוח פרטי → שאלת סניף → מסך מוצרים
  await page.click('[data-a=oxfPick][data-id="t' + TZ + '"]'); await H.settle(page, 500);
  const t3 = await page.innerText('#main'); await shot('flow-3-סניף');
  check('3 בחירת לקוח וכמה סניפים: שואלים לאיזה סניף לפני ההזמנה', /לאיזה סניף/.test(t3) && (await vis()).length === 0, t3.slice(0, 200));
  await page.click('[data-a=oxfBr][data-id=br1]'); await H.settle(page, 400);
  const s4 = await screen('flow-4-מוצרים', async () => { await H.settle(page, 50); });
  const v4 = await vis(), t4 = await page.innerText('#main'), d4 = await draft();
  check('4 מסך מוצרים: כרטיס לקוח קצר, שורת מוצר אחת, הערה; בלי שדות לקוח', okAll(s4) && d4.br === 'br1' && d4.custId === 't' + TZ && /משה כהן/.test(t4) && v4[0] === 'oxq' && !v4.includes('fn') && !v4.includes('phone') && /הוסף שורה/.test(t4), { v4, s4: sum(s4) });
  // 5. חיפוש מוצר והוספה; כמות בחבילות; מחיר כטקסט → לחיצה פותחת שדה
  await page.fill('#oxq', 'לחם'); await H.settle(page, 300); await page.click('#oxhits [data-a=oxAdd]'); await H.settle(page, 300);
  const t5 = await page.innerText('#oxlines'); const pr0 = await page.$$eval('#oxlines input[data-k=price]', (x) => x.length);
  await page.fill('#oxlines input[data-k=qty]', '3'); await H.settle(page, 200);
  const lt = await page.innerText('[data-oxft="0"]');
  await page.click('[data-a=oxfPr]'); await H.settle(page, 200); const pr1 = await page.$$eval('#oxlines [data-a=oxfDp]', (x) => x.length); await page.click('[data-a=oxfDpX]'); await H.settle(page, 100);
  await shot('flow-5-שורה');
  const sm5 = await page.innerText('#obsum').catch(() => '');
  check('5 שורת מוצר: שם, כמות בחבילות, מחיר כטקסט (לחיצה – כפתור "הנחת מחיר"), סך השורה מתעדכן', /לחם מחמצת/.test(t5) && /חבילות/.test(t5) && pr0 === 0 && pr1 === 1 && /31\.5/.test(lt) && /31\.50/.test(sm5), { t5, lt, pr0, pr1, sm5 });
  // 6. שורה שלא נמצאה + ספק; שמירה
  await page.fill('#oxq', 'מגבות נייר'); await H.settle(page, 200); await page.click('[data-a=oxfFree]'); await H.settle(page, 300);
  await page.fill('#oxlines input[data-k=price][data-n="1"]', '7'); await page.fill('#oxlines input[data-i=oxfSup]', 'פלאס');
  await page.fill('#main input[data-k=note]', 'להשאיר אצל השכן');
  const n6 = calls.length; await page.click('[data-a=oxSave]'); await H.settle(page, 900);
  const co6 = calls.slice(n6).find((c) => c.n === 'createOrder');
  check('6 שורה חופשית עם ספק נשמרת (שדה ספק נפרד), הערה, לקוח וסניף', !!co6 && co6.d.custId === 't' + TZ && co6.d.br === 'br1' && co6.d.note === 'להשאיר אצל השכן' && co6.d.items.length === 2 && co6.d.items[1].n === 'מגבות נייר' && co6.d.items[1].sup === 'פלאס' && co6.d.items[1].price === 7 && co6.d.items[0].qty === 3, co6 && co6.d);
  // 7. לקוח חדש → בחירת סוג → פרטי: טופס ושמירה (saveCust fill) → מסך מוצרים
  await page.evaluate(() => { window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); }); await H.settle(page, 300);
  await page.fill('#oxfq', 'דוד לוי'); await page.click('[data-a=oxfNew]'); await H.settle(page, 200);
  const t7 = await page.innerText('#main'); await shot('flow-7-סוג');
  await page.click('[data-a=oxfType][data-v=p]'); await H.settle(page, 300);
  const v7 = await vis(); await shot('flow-7-פרטי');
  const fn7 = await page.inputValue('input[data-k=fn]');
  await page.fill('input[data-k=phone]', '0529998888'); await H.settle(page, 600);
  const n7 = calls.length; await page.click('[data-a=oxfSaveP]'); await H.settle(page, 900);
  const sc7 = calls.slice(n7).find((c) => c.n === 'saveCust'), d7 = await draft();
  check('7 לקוח פרטי חדש: בחירת סוג, השם מהחיפוש, שמירה עם fill (לא דורס), ממשיכים להזמנה עם הלקוח', /לקוח פרטי/.test(t7) && /לקוח עסקי/.test(t7) && v7.includes('fn') && v7.includes('phone') && fn7 === 'דוד' && !!sc7 && sc7.d.fill === true && sc7.d.cust.fn === 'דוד' && sc7.d.cust.ln === 'לוי' && sc7.d.cust.phone === '0529998888' && !!d7 && !!d7.custId, { v7, sc7: sc7 && sc7.d, cid: d7 && d7.custId });
  // 8. עסקי → מסך הלקוח העסקי הקיים
  await page.evaluate(() => { window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); }); await H.settle(page, 300);
  await page.fill('#oxfq', 'קפה שלום'); await page.click('[data-a=oxfNew]'); await H.settle(page, 200); await page.click('[data-a=oxfType][data-v=b]'); await H.settle(page, 300);
  const cv8 = await page.evaluate(() => cur().v), bn8 = await page.inputValue('input[data-i=obF][data-k=bn]').catch(() => '');
  check('8 לקוח עסקי חדש: נפתח טופס הלקוח העסקי, שם העסק מהחיפוש', cv8 === 'obNew' && bn8 === 'קפה שלום', { cv8, bn8 });
  // 9. לקוח עסקי קיים: תגית, ומתג כיבוי מחזיר את הטופס הישן
  await page.evaluate(() => { window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); }); await H.settle(page, 300);
  await page.fill('#oxfq', 'מרכול'); await H.settle(page, 300); await page.click('[data-a=oxfPick][data-id=cBizAbCdEfGhIjKlMnOp]'); await H.settle(page, 600);
  const auto9 = await page.evaluate(() => [window.__ox.draft.br, !!document.querySelector('[data-a=oxfBr]'), !!document.querySelector('[data-a=oxfBrChg]')]);
  const t9 = await page.innerText('#main');
  const old = await page.evaluate(() => { window.__oxFlowOff = 1; window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); return [...document.querySelectorAll('#main input')].filter((e) => e.offsetParent).map((e) => e.dataset.k || e.id)[0]; });
  check('9 לקוח עסקי משויך לסניף אחד: נכנס ישר לסניף שלו (בלי שאלה ובלי כפתור סניף); תגית; מתג הכיבוי מחזיר את הטופס הישן', auto9[0] === 'br1' && !auto9[1] && !auto9[2] && /לקוח עסקי/.test(t9) && /מרכול השכונה/.test(t9) && old === 'phone', { old, auto9, t9: t9.slice(0, 160) });

  // ===== שלב ב' =====
  await page.evaluate(() => { window.__oxFlowOff = 0; });
  const newOrd = async (cid) => { await page.evaluate(() => { window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); }); await H.settle(page, 300); if (process.env.DBG) console.log('DBG', await page.evaluate(() => [cur().v, document.getElementById('dlg').open, document.querySelector('#main').innerText.slice(0, 300)]));
    await page.click('[data-a=oxfPick][data-id="' + cid + '"]'); await H.settle(page, 500); const b = await page.$('[data-a=oxfBr][data-id=br1]'); if (b) { await b.click(); await H.settle(page, 400); } };
  // 11. הנחה באחוזים בשורה: מחיר ← "הנחת מחיר" ← הנחה % ← 10 ← אישור ← שאלה "קבוע / רק להזמנה הזו"
  await newOrd('t' + TZ);
  await page.fill('#oxq', 'עוגת'); await H.settle(page, 300); await page.click('#oxhits [data-a=oxAdd]'); await H.settle(page, 300);
  await page.fill('#oxlines input[data-k=qty]', '4'); await H.settle(page, 150);
  await page.click('[data-a=oxfPr]'); await H.settle(page, 150);
  const st1 = await page.evaluate(() => [...document.querySelectorAll('.oxf-pop button')].map((b) => b.textContent.trim()));
  await page.click('[data-a=oxfDp]'); await H.settle(page, 150); await page.click('[data-a=oxfDm][data-m=pct]'); await H.settle(page, 150);
  await page.fill('#oxfdv', '10'); await H.settle(page, 150); const pv = await page.innerText('#oxfdpv');
  await shot('flow-11-הנחה'); await page.click('[data-a=oxfDok]'); await H.settle(page, 300);
  const dl11 = await page.evaluate(() => { const d = document.getElementById('dlg'); return d && d.open ? d.innerText : ''; });
  if (dl11) await page.click('#dlg [data-a=closeDlg]'); await H.settle(page, 150);
  const ln11 = await page.innerText('#oxlines'); const d11 = await draft();
  check('11 הנחה % בשורה: קודם רק "הנחת מחיר", אחר כך 3 אפשרויות, תצוגה מקדימה, שאלה "קבוע ללקוח / רק להזמנה הזו", המחיר 10.80', st1.includes('הנחת מחיר') && !st1.includes('הנחה %') && /12\.00/.test(pv) && /10\.80/.test(pv) && /קבוע ללקוח הזה/.test(dl11) && /רק להזמנה הזו/.test(dl11) && d11.items[0].dk === 'pct' && d11.items[0].lp === 12 && d11.items[0].dp === 10 && d11.items[0].price === '10.8' && /הנחה 10%/.test(ln11), { st1, pv, dl11, it: d11.items[0], ln11 });
  // 12. הנחת לקוח בשורה שנייה + הנחה על כל ההזמנה (מנהל, לחיצה על הסכום) + שמירה
  await page.fill('#oxq', 'לחם'); await H.settle(page, 300); await page.click('#oxhits [data-a=oxAdd]'); await H.settle(page, 300);
  await page.click('[data-a=oxfPr][data-n="1"]'); await H.settle(page, 150); await page.click('[data-a=oxfDp]'); await H.settle(page, 150); await page.click('[data-a=oxfDm][data-m=cust]'); await H.settle(page, 150);
  await page.fill('#oxfdv', '9'); await H.settle(page, 100); await page.click('[data-a=oxfDok]'); await H.settle(page, 300);
  if (await page.evaluate(() => { const d = document.getElementById('dlg'); return !!(d && d.open); })) await page.click('#dlg [data-a=closeDlg]');
  await page.click('.oxf #obsum'); await H.settle(page, 200); await page.fill('#oxftv', '40'); await H.settle(page, 150); const tpv = await page.innerText('#oxftpv');
  await shot('flow-12-הנחת-הזמנה'); await page.click('[data-a=oxfTok]'); await H.settle(page, 300);
  const n12 = calls.length; await page.click('[data-a=oxSave]'); await H.settle(page, 900);
  const co12 = calls.slice(n12).find((c) => c.n === 'createOrder');
  check('12 הנחת לקוח (lp 10.5, מחיר 9) והנחה על כל ההזמנה בסכום חדש (52.2 → 40 = 23.37%) נשלחים לשרת', !!co12 && co12.d.items[0].dk === 'pct' && co12.d.items[0].lp === 12 && co12.d.items[0].dp === 10 && co12.d.items[0].price === 10.8 && co12.d.items[1].dk === 'cust' && co12.d.items[1].lp === 10.5 && co12.d.items[1].price === 9 && co12.d.disc === 23.37, { tpv, d: co12 && co12.d });
  // 13. לקוח פרטי חדש עם שיוך לסניפים
  await page.evaluate(() => { window.__ox.draft = null; NAV = [{ v: 'home' }]; go('oxNew'); }); await H.settle(page, 300);
  await page.fill('#oxfq', 'שרה לוי'); await page.click('[data-a=oxfNew]'); await H.settle(page, 200); await page.click('[data-a=oxfType][data-v=p]'); await H.settle(page, 300);
  const ch13 = await page.$$eval('[data-a=oxfPBr]', (x) => x.map((b) => b.textContent.trim()));
  await page.click('[data-a=oxfPBr][data-id=br2]'); await H.settle(page, 200); await page.fill('input[data-k=phone]', '0523334444'); await H.settle(page, 600);
  await shot('flow-13-סניפים'); const n13 = calls.length; await page.click('[data-a=oxfSaveP]'); await H.settle(page, 900);
  const sc13 = calls.slice(n13).find((c) => c.n === 'saveCust');
  check('13 לקוח פרטי חדש: בחירת סניפים (כל הסניפים מוצגים), נשלח brs', ch13.length === 2 && !!sc13 && JSON.stringify(sc13.d.cust.brs) === '["br2"]', { ch13, sc: sc13 && sc13.d });
  // 14. שרת ישן ("שדה לא מוכר"): נשלח שוב בצורה הישנה – הספק בשם השורה, בלי תצוגת הנחה, אותו מחיר
  globalThis.__OLD = 1;
  await newOrd('t' + TZ);
  await page.fill('#oxq', 'מגבות'); await page.click('[data-a=oxfFree]'); await H.settle(page, 300);
  await page.fill('#oxlines input[data-k=price][data-n="0"]', '7'); await page.fill('#oxlines input[data-i=oxfSup]', 'פלאס');
  const n14 = calls.length; await page.click('[data-a=oxSave]'); await H.settle(page, 1200);
  const co14 = calls.slice(n14).filter((c) => c.n === 'createOrder');
  check('14 שרת שעוד לא עודכן: ניסיון שני אוטומטי בצורה הישנה (ספק בשם השורה), ההזמנה נשמרת', co14.length === 2 && co14[0].d.items[0].sup === 'פלאס' && co14[1].d.items[0].sup === undefined && co14[1].d.items[0].n === 'מגבות (ספק: פלאס)' && co14[1].d.items[0].price === 7, co14.map((c) => c.d.items));
  globalThis.__OLD = 0;
  const errs = (page.__errors || []).slice();
  check('10 בלי שגיאות JavaScript בדף', errs.length === 0, errs.slice(0, 3));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
