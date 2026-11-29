'use strict';
// תיקון תאריך באישור הפקדה שממתין למנהל (בקשת בעל העסק 29.11.2026). רשת מדומה, בלי אמולטור.
// כפתור "ערוך תאריך" בכרטיס, טופס עם תאריך לכל אישור, PATCH רק של d/data/fixBy/fixAt, האזהרה על תאריך מוקדם נעלמת, תאריך עתידי נחסם.
// שימוש: node ui-dq-date.js <www-dir> [shot.png]
const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders', 'groups'].map((k) => [k, true]));
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const S = (v) => ({ stringValue: String(v) }), I = (v) => ({ integerValue: String(v) }), N = (v) => ({ doubleValue: v }), A = (a) => ({ arrayValue: { values: a.map(S) } });
const T0 = H.T0, D1 = 864e5;
const DOCS = 'projects/demo-largpeami/databases/(default)/documents/';
const ROWS = '{"v":1,"rows":[{"d":"2020-11-02","a":500,"ai":{"d":"2020-11-02","a":500}}]}';
const DB = { cashout: {}, deposits: {}, closings: {} }, LOG = [];
DB.cashout.c1 = { uid: S('w1'), by: S('dana'), t: I(T0 - D1), reg: S('i_yh'), d: S('2026-11-02'), tm: S('10:00'), a: N(500), why: S('הפקדה'), dep: S('1'), src: S(''), zc: S(''), dp: S('p1') };
DB.deposits.p1 = { uid: S('w1'), by: S('dana'), t: I(T0 - 3600e3), d: S('2020-11-02'), items: A(['c1']), a: N(500), st: S('new'), why: S(''), np: I(1), data: S(ROWS) };
const docOf = (name, f) => ({ name: DOCS + name, fields: f, createTime: '2026-11-03T09:00:00Z', updateTime: '2026-11-03T09:00:00Z' });
const val = (v) => (v.stringValue !== undefined ? v.stringValue : v.integerValue !== undefined ? +v.integerValue : v.doubleValue);
function match(w, f) {
  if (!w) return true;
  if (w.compositeFilter) return w.compositeFilter.filters.every((x) => match(x, f));
  const ff = w.fieldFilter; if (!ff) return true; const x = f[ff.field.fieldPath] ? val(f[ff.field.fieldPath]) : '';
  if (ff.op === 'EQUAL') return x === val(ff.value);
  if (ff.op === 'IN') return ff.value.arrayValue.values.map(val).includes(x);
  if (ff.op === 'GREATER_THAN_OR_EQUAL') return x >= val(ff.value);
  if (ff.op === 'LESS_THAN_OR_EQUAL') return x <= val(ff.value);
  return false;
}
(async () => {
  const [www, shot] = process.argv.slice(2); const browser = await H.launch();
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 }, staff: { '|w1': 1 } };
  const x = await H.newPage(browser, www, cfg, [], 'm-dqd'); const pg = x.page; await pg.setViewportSize({ width: 412, height: 900 });
  await x.ctx.route((u) => new URL(u).port === '8080', async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), p = decodeURIComponent(u.pathname), body = req.postData() || '';
    const i = p.indexOf('/documents'); if (i < 0) return route.fallback(); const R = p.slice(i + 10).split('?')[0];
    const ok = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    let js = null; try { js = body ? JSON.parse(body) : null; } catch (e) { /* */ }
    if (R === ':runQuery') { const sq = js.structuredQuery, c = sq.from[0].collectionId; if (!DB[c]) return route.fallback();
      const rows = Object.keys(DB[c]).filter((id) => match(sq.where, DB[c][id])).map((id) => ({ document: docOf(c + '/' + id, DB[c][id]), readTime: 'x' }));
      return ok(rows.length ? rows : [{ readTime: 'x' }]); }
    if (m === 'PATCH' && R.startsWith('/deposits/')) { const id = R.split('/')[2]; LOG.push({ m, R, dp: 1, ex: u.searchParams.get('currentDocument.exists'), mask: u.searchParams.getAll('updateMask.fieldPaths'), body: js });
      Object.assign(DB.deposits[id], js.fields); return ok(docOf('deposits/' + id, DB.deposits[id])); }
    LOG.push({ m, R }); return route.fallback();
  });
  await H.login(pg, 'm@x.co'); if (await pg.$('[data-a=startBlank]')) { await pg.click('[data-a=startBlank]'); await sleep(300); }
  await sleep(1200); await pg.evaluate(() => { const d = document.getElementById('dlg'); if (d && d.open) closeDlg(); });
  await pg.evaluate(() => go('dp')); 
  const card = () => pg.evaluate(() => { const b = document.querySelector('#dqQ [data-a=dqDate]'); const c = b && b.closest('.card'); return c ? c.innerText : ''; });
  for (let k = 0; k < 80 && !(await card()); k++) await sleep(100);
  let t = await card();
  check('1 בכרטיס ההפקדה הממתינה יש "ערוך תאריך" ואזהרת תאריך מוקדם', !!t && /ערוך תאריך/.test(t) && /מוקדם מתאריך ההוצאה/.test(t), t);
  await pg.click('#dqQ [data-a=dqDate]'); await sleep(200);
  check('2 נפתח טופס עם שדה תאריך אחד, ערך 2020-11-02', await pg.evaluate(() => { const f = document.querySelector('form[data-f=dqDate]'); const i = f && f.querySelectorAll('input[type=date]'); return !!(i && i.length === 1 && i[0].value === '2020-11-02'); }));
  // עתידי – נחסם (עוקפים את max של הדפדפן)
  await pg.evaluate(() => { const i = document.querySelector('form[data-f=dqDate] input'); i.removeAttribute('max'); i.value = '2099-01-01'; });
  await pg.click('form[data-f=dqDate] button:not([type=button])'); await sleep(300);
  check('3 תאריך עתידי נחסם, בלי כתיבה לשרת', !LOG.some((l) => l.dp), LOG.filter((l) => l.dp));
  await pg.evaluate(() => { document.querySelector('form[data-f=dqDate] input').value = '2026-11-02'; });
  await pg.click('form[data-f=dqDate] button:not([type=button])');
  for (let k = 0; k < 50 && !LOG.some((l) => l.dp); k++) await sleep(100); await sleep(300);
  const PP = LOG.filter((l) => l.dp), P = PP[0];
  const data = P && JSON.parse(P.body.fields.data.stringValue);
  check('4 PATCH אחד, רק d/data/fixBy/fixAt, עם currentDocument.exists', PP.length === 1 && P.mask.sort().join() === 'd,data,fixAt,fixBy' && P.ex === 'true' && P.body.fields.d.stringValue === '2026-11-02', P);
  check('5 data: התאריך תוקן, md=1, הסכום והזיהוי נשמרו', !!data && data.rows.length === 1 && data.rows[0].d === '2026-11-02' && data.rows[0].md === 1 && data.rows[0].a === 500 && data.rows[0].ai.d === '2020-11-02', data);
  t = await card();
  check('6 הכרטיס מתעדכן: 02/11/2026, "תוקן על ידי המנהל", בלי אזהרת תאריך מוקדם; הסכום והפעולות נשארו', /02\/11\/2026/.test(t) && /תוקן על ידי המנהל/.test(t) && !/מוקדם מתאריך ההוצאה/.test(t) && /אשר/.test(t), t);
  check('7 אין גלילה לרוחב ב-412', await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  if (shot) { await pg.evaluate(() => { const b = document.querySelector('#dqQ .card'); if (b) b.scrollIntoView({ block: 'start' }); }); await sleep(200); await pg.screenshot({ path: shot }); }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכל עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
