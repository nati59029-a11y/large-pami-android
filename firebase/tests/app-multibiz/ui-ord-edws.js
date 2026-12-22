'use strict';
// 22.12.2026: הוספת מוצר בעריכת הזמנה של לקוח עסקי – מחיר סיטונאי ומחיר קבוע נטענים (לא "רגיל פחות מע"מ"); מנהל ועובד. רשת מדומה.
// שימוש: node ui-ord-edws.js <www-dir>
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL = Object.fromEntries(['scan', 'shelf', 'suppliers', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } }), T = { booleanValue: true };
const doc = (p, f) => ({ document: { name: 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/' + p, fields: f } });
const DB = {
  ord: [doc('ord/o9', { no: N(9), br: S('_'), status: S('work'), vm: S('ex'), vr: N(18), custId: S('c1'), total: N(450), gross: N(531), at: N(Date.now() - 6e5), upd: N(1), cust: M({ name: S('אולם'), phone: S('0501234567') }), items: A([M({ pid: S('pZ'), n: S('שולחן'), qty: N(1), price: N(450) })]) })],
  prod: [['pA', 'צלחות מרק א', 9.9], ['pB', 'צלחות מרק ב', 6.9], ['pC', 'צלחות מרק ג', 10], ['pZ', 'שולחן', 500]].map(([i, n, p]) => doc('prod/' + i, { name: S(n), price: N(p), on: T, q: M({ _: N(5) }) })),
  cprice: [doc('cprice/c1_pB', { cust: S('c1'), pid: S('pB'), p: N(4.2), vm: S('ex') })], cust: [doc('cust/c1', { name: S('אולם'), wholesale: T })],
};
async function run(browser, www, who) {
  const cfg = { mode: 'new', users: { [who]: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: who === 'm' ? { 'b/biz-o/|m': 1 } : {}, staff: who === 'm' ? {} : { ['b/biz-o/|' + who]: { name: 'עובד', role: 'employee', active: true, perms: { ord: true } } } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who + '@x.co'); const calls = []; let bad = false;
  await ctx.route(/:8080\/.*:runQuery$/, async (route) => { let c = ''; try { c = JSON.parse(route.request().postData()).structuredQuery.from[0].collectionId; } catch (e) { /* */ } return DB[c] ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(DB[c]) }) : route.fallback(); });
  await ctx.route('**/getWsPrices', async (route) => { const d = JSON.parse(route.request().postData()).data; calls.push(d); if (bad) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INTERNAL', message: 'x' } }) }); return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { wp: Object.fromEntries((d.pids || []).filter((p) => p === 'pA').map((p) => [p, 7.9])) } }) }); });
  await H.login(page, who + '@x.co'); await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => go('ox')); await sleep(1500);
  const open = () => page.evaluate(() => { const b = document.createElement('button'); b.dataset.id = 'o9'; (ACT.oxEdNew || ACT.oxEdit)(b); const i = document.querySelector('#dlg input[data-i="oxEdQ"]'); i.value = 'צלחות מרק'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await open(); await sleep(1200);
  const hit = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#oxedh button.li')].map((b) => [b.dataset.p, b.querySelector('b.a').textContent.replace(/[^\d.]/g, '')])));
  check(who + ': חיפוש בעריכה – סיטונאי 7.90, קבוע 4.20, בלי סיטונאי 8.50 (מעוגל)', hit.pA === '7.90' && hit.pB === '4.20' && hit.pC === '8.50', hit);
  check(who + ': הבקשה לפי מוצרים' + (who === 'm' ? '' : ' ומזהה ההזמנה'), calls.length && calls[0].pids.includes('pA') && (who === 'm' ? !calls[0].custId : calls[0].ordId === 'o9' && calls[0].custId === 'c1'), calls[0]);
  await page.evaluate(() => document.querySelector('#oxedh [data-p="pA"]').click()); await sleep(600);
  check(who + ': המוצר נוסף במחיר הסיטונאי', await page.evaluate(() => __ox.ed.items.some((i) => i.pid === 'pA' && i.price === '7.9')), await page.evaluate(() => __ox.ed.items));
  if (who === 'm') { // תקלה בטעינה – לא מוסיפים במחיר לא נכון
    bad = true; await page.evaluate(() => { const n = Date.now; Date.now = () => n() + 120000; }); await open(); await sleep(900);
    await page.evaluate(() => document.querySelector('#oxedh [data-p="pC"]').click()); await sleep(900);
    check('m: תקלה בטעינת המחיר – המוצר לא נוסף', await page.evaluate(() => !__ox.ed.items.some((i) => i.pid === 'pC')));
  }
  check(who + ': אין שגיאות JavaScript', !page.__errors.length, page.__errors); await ctx.close();
}
(async () => { const b = await H.launch(); await run(b, process.argv[2], 'm'); await run(b, process.argv[2], 'w'); await b.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0); })().catch((e) => { console.error(e); process.exit(2); });
