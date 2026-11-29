'use strict';
// שלב 6 (29.11.2026): רשימת כללי המזכירה בכרטיס החשבון של הלקוח (sec-th.js rulesH), ביטול, שרת ישן. מבוסס על ui-ar-led.js. 360px.
// (העתק של open ו-fixtures מ-ui-ar-led.js) שימוש: node ui-sec-th-rules.js <www-dir> [shots-dir]
// 15.11.2026 (שלב 5 – כרטסת, דוח חובות ותזכורות): www/ar-ledger.js מול רשת מדומה. כרטיס חשבון (לשוניות, כרטסת עם סינון, יתרה = cust.ar.bal),
// PDF / Excel / שליחה, תזכורות ללקוח (מנהל), דוח חובות (סינון לפי שם / סוג / תאריך), הגדרות תזכורות (מנהל), ובלי "מסמכים פעילים" – אין שום שינוי.
// ב-360 וב-412 פיקסלים, בלי גלילה לרוחב ובלי שגיאות JS. שימוש: node ui-ar-led.js <www-dir> [out.json] [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0; const SV = { old: false, rules: [] };
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } }), B = (v) => ({ booleanValue: v });
const doc = (p, f) => ({ document: { name: 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/' + p, fields: f } });
const T2 = Date.UTC(2026, 10, 12, 9, 0, 0);
const CUST = [doc('cust/cT', { name: S('חברת שוטף'), bn: S('חברת שוטף בע"מ'), phone: S('0541111111'), mail: S('t@x.co'), wholesale: B(true), terms: M({ b: S('eom'), d: N(30) }), ar: M({ bal: N(12500), open: N(12500), cr: N(0), at: N(T2) }) })];
const SNAP = M({ name: S('חברת שוטף בע"מ'), phone: S('0541111111'), mail: S('t@x.co') });
const LINES = A([M({ n: S('עוגה'), q: N(1), p: N(12) }), M({ n: S('כוס'), q: N(10), p: N(5) })]);
const base = { custSnap: SNAP, lines: LINES, vm: S('ex'), rate: N(18), draft: B(true), br: S('br1'), ord: A([]), upd: N(T2) };
const ARDOC = [doc('ardoc/invD1', Object.assign({ t: S('inv'), ser: S('D'), no: N(1), d: S('2026-11-01'), due: S('2026-11-30'), cust: S('cT'), net: N(6200), vat: N(1116), gross: N(7316), open: N(7316), st: S('open'), at: N(T2) }, base)),
  doc('ardoc/invD2', Object.assign({ t: S('inv'), ser: S('D'), no: N(2), d: S('2026-11-13'), due: S('2026-12-31'), cust: S('cT'), net: N(6200), vat: N(1116), gross: N(7316), open: N(5184), st: S('part'), at: N(T2 + 1) }, base)),
  doc('ardoc/rcD1', Object.assign({ t: S('rc'), ser: S('D'), no: N(1), d: S('2026-11-14'), cust: S('cT'), net: N(2132), vat: N(0), gross: N(2132), open: N(0), st: S('ok'), pay: M({ m: S('transfer') }), at: N(T2 + 2) }, base, { lines: A([]) })),
  doc('ardoc/rcD9', Object.assign({ t: S('rc'), ser: S('D'), no: N(9), d: S('2026-11-14'), cust: S('cT'), net: N(999), vat: N(0), gross: N(999), open: N(0), st: S('void'), void: M({ at: N(T2), why: S('x') }), pay: M({ m: S('cash') }), at: N(T2 + 3) }, base, { lines: A([]) }))];

async function open(browser, www, who, calls, arOn) {
  const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': 1 } };
  const log = [];
  const { ctx, page } = await H.newPage(browser, www, cfg, log, 'al' + who + (arOn ? 1 : 0));
  page.on('pageerror', (e) => log.push('pageerror: ' + e.message));
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const body = req.postData() || '';
    const J = (st, b) => route.fulfill({ status: st, contentType: 'application/json', body: JSON.stringify(b) });
    if (/:runQuery$/.test(u.pathname)) { let c = '', f = null; try { const q = JSON.parse(body).structuredQuery; c = q.from[0].collectionId; f = q.where && q.where.fieldFilter; } catch (e) { /* */ }
      if (c === 'ardoc') { calls.push({ n: 'q:ardoc', d: f ? f.field.fieldPath + ' ' + f.op : '' });
        const L = !f ? ARDOC : ARDOC.filter((d) => { const v = d.document.fields[f.field.fieldPath]; if (!v) return false; return f.op === 'GREATER_THAN' ? +(v.integerValue || 0) > +(f.value.integerValue || 0) : v.stringValue === f.value.stringValue; });
        return J(200, L); }
      return J(200, c === 'cust' ? CUST : [{ readTime: '2026-11-03T09:00:00Z' }]); }
    if (/\/arcfg\/main$/.test(u.pathname)) return arOn ? J(200, { name: 'x', fields: { on: B(true), name: S('עסק') } }) : J(404, { error: { code: 404 } });
    if (/\/arcfg\/off$/.test(u.pathname)) return J(404, { error: { code: 404 } });
    const cm = /\/cust\/([^/]+)$/.exec(u.pathname); if (cm) { const d = CUST.find((x) => x.document.name.endsWith('/' + cm[1])); return d ? J(200, d.document) : J(404, { error: { code: 404 } }); }
    if (/\/ordcfg\/main$/.test(u.pathname)) return J(200, { name: 'x', fields: { pay: M({ mode: S('phone') }) } });
    if (/\/documents\/b\/biz-o$/.test(u.pathname) && req.method() === 'GET') return J(200, { name: 'x', fields: { dataRoot: S('b'), status: S('active'), name: S('עסק בדיקה'), features: M(Object.fromEntries(Object.keys(ALL).map((k) => [k, B(true)]))) } });
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    if (n === 'secMail') { const op = (d && d.op) || ''; const J = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
      if (/^crule/.test(op) && SV.old) return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'x', details: { reason: 'bad-op' } } }) });
      if (op === 'cruleList') return J({ ok: true, rules: SV.rules.filter((r) => r.cust === d.cust) });
      if (op === 'cruleOff') { SV.rules.forEach((r) => { if (r.id === d.id) r.on = false; }); return J({ ok: true, rule: {} }); } }
    const R = { getCosts: { cost: {} }, ordProfit: { n: 0, total: 0, paid: 0, paidN: 0 }, arStatement: { b64: 'JVBERi0xLjQ=', name: 'x.pdf', bal: 12500, sent: d && d.ch ? [{ ch: d.ch, ok: true }] : [] },
      setRemCfg: d && d.get ? { cfg: { on: true, hour: 8, b: 2, steps: [0, 5], mon: 0, cap: 50, txt: 'שלום {שם}' }, sums: [{ d: '2026-11-15', sent: [{ cust: 'cT', name: 'חברת שוטף בע"מ', ok: true }, { cust: 'cX', name: 'בלי מייל', ok: false, why: 'no-to' }], owe: [], nOwe: 2, tot: 12500 }] } : { ok: true } };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R[n] || { ok: true } }) });
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page, log };
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const go = async (page) => { await page.evaluate(() => go('arLed', 'cT')); await H.settle(page, 1200); await page.evaluate(() => go('arLed', 'cT')); await H.settle(page, 800); };
  const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
  const rule = (o) => Object.assign({ id: 'cT', cust: 'cT', custN: 'חברת שוטף בע"מ', mails: ['t@x.co'], t: 'auto', line: 'שירותי ייעוץ', mode: 'auto', on: true, n: 3 }, o || {});
  // לקוח עם כלל פעיל (עסק במצב legacy: dataRoot b) – המתגים מוצגים וביטול
  { const calls = []; SV.old = false; SV.rules = [rule()];
    const { ctx, page, log } = await open(browser, www, 'm', calls, true);
    await page.evaluate(() => go('ox')); await H.settle(page, 1500); await go(page);
    const t = await page.evaluate(() => (document.getElementById('secThRules') || {}).innerText || '');
    check('כרטיס לקוח: "כללים של המזכירה ללקוח הזה" עם הכלל', /תמיד לבד/.test(t) && /שירותי ייעוץ/.test(t) && /פעיל/.test(t), t);
    check('cruleList נשלח עם מזהה הלקוח', calls.some((c) => c.n === 'secMail' && c.d.op === 'cruleList' && c.d.cust === 'cT'));
    check('כרטיס לקוח: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#secThRules button')).length === 0 && await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1));
    if (shots) await page.screenshot({ path: path.join(shots, 'rules-card-360.png'), fullPage: true });
    await page.click('#secThRules [data-a=secThRuleOff]'); await H.settle(page, 300);
    check('ביטול מהכרטיס: חלון אישור', /לבטל את הכלל/.test(await page.evaluate(() => document.getElementById('dlg').innerText)) && !calls.some((c) => c.d && c.d.op === 'cruleOff'));
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 1200);
    check('ביטול מהכרטיס: cruleOff ואז הכלל מוצג כבוי בלי כפתור', calls.some((c) => c.n === 'secMail' && c.d.op === 'cruleOff' && c.d.id === 'cT') && /כבוי/.test(await page.evaluate(() => (document.getElementById('secThRules') || {}).innerText || '')) && !(await page.$('#secThRules [data-a=secThRuleOff]')));
    check('בלי שגיאות JS', !log.some((l) => /pageerror/.test(l)), log.filter((l) => /pageerror/.test(l)));
    await ctx.close(); }
  // אין כללים – אין בלוק; שרת ישן (bad-op) – אין בלוק, הכרטיס עובד
  for (const old of [false, true]) { const calls = []; SV.old = old; SV.rules = [];
    const { ctx, page, log } = await open(browser, www, 'm', calls, true);
    await page.evaluate(() => go('ox')); await H.settle(page, 1500); await go(page);
    check((old ? 'שרת ישן' : 'בלי כללים') + ': אין בלוק כללים והכרטיס והתזכורות עובדים', !(await page.$('#secThRules')) && !!(await page.$('form[data-f=arCRemF]')) && !!(await page.$('#arbal')));
    check((old ? 'שרת ישן' : 'בלי כללים') + ': בלי שגיאות JS', !log.some((l) => /pageerror/.test(l)), log.filter((l) => /pageerror/.test(l)));
    await ctx.close(); }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
