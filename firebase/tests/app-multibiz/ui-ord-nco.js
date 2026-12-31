'use strict';
// 31.12.2026: מתג "מוצר בלי עלות – העובד יכול לתת כל מחיר" (ordcfg/price.nco): מסך המנהל שומר אותו, ובדיקת המחיר בהזמנה חדשה של עובד פועלת לפיו. רשת מדומה.
// שימוש: node ui-ord-nco.js <www-dir> [תיקיית צילומים]
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL = Object.fromEntries(['scan', 'shelf', 'suppliers', 'orders'].map((k) => [k, true]));
async function open(browser, www, who) {
  const cfg = { mode: 'new', users: { [who]: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: who === 'm' ? { 'b/biz-o/|m': 1 } : {}, staff: who === 'm' ? {} : { ['b/biz-o/|' + who]: { name: 'עובד', role: 'employee', active: true, perms: { ord: true } } } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who + '@x.co');
  await H.login(page, who + '@x.co'); await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => go('ox')); await sleep(1200);
  return { ctx, page };
}
(async () => {
  const b = await H.launch(), www = process.argv[2], shots = process.argv[3];
  { const { ctx, page } = await open(b, www, 'm');
    const sent = []; await ctx.route('**/setPriceCfg', async (r) => { sent.push(JSON.parse(r.request().postData()).data); await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { ok: true } }) }); });
    const show = async (nco) => { await page.evaluate((v) => { const B = window.__obBiz.B; B.cfg = v ? { pct: 15, nco: true } : { pct: 15 }; B.al = []; go('obCfg'); }, nco); await sleep(500); };
    const save = async () => { await page.evaluate(() => document.querySelector('form[data-f="obCfgF"]').requestSubmit()); await sleep(700); };
    await show(false); check('מנהל: המתג מוצג וכבוי', await page.evaluate(() => document.querySelector('form[data-f="obCfgF"] [name="nco"]').checked === false));
    if (shots) { await page.evaluate(() => document.querySelector('[name="nco"]').scrollIntoView({ block: 'center' })); await page.screenshot({ path: shots + '/nco.png' }); }
    await save(); check('שמירה בלי שינוי – השדה לא נשלח', sent[0] && !('nco' in sent[0]), sent[0]);
    await show(false); await page.evaluate(() => document.querySelector('[name="nco"]').click()); await save(); check('הפעלה – nco:true', sent[1] && sent[1].nco === true, sent[1]);
    await show(true); await page.evaluate(() => document.querySelector('[name="nco"]').click()); await save(); check('כיבוי – nco:false', sent[2] && sent[2].nco === false, sent[2]);
    check('m: אין שגיאות JavaScript', !page.__errors.length, page.__errors); await ctx.close(); }
  { const { ctx, page } = await open(b, www, 'w');
    const price = (nco, cost, v) => page.evaluate(async ([n, c, p]) => {
      const O = window.__ox, B = window.__obBiz.B; O.P = [{ id: 'pX', name: 'גליל שקיות', price: 14.5, on: true }]; O.cost = c == null ? {} : { pX: c }; B.cfg = n ? { pct: 15, nco: true } : { pct: 15 };
      O.draft = { items: [{ pid: 'pX', n: 'גליל שקיות', qty: '40', price: String(p) }], req: 'r1' };
      const i = document.createElement('input'); i.dataset.i = 'oxLn'; i.dataset.k = 'price'; i.dataset.n = '0'; i.value = String(p); document.body.appendChild(i);
      i.dispatchEvent(new Event('change', { bubbles: true })); await new Promise((r) => setTimeout(r, 100)); i.remove(); return O.draft.items[0].price; }, [nco, cost, v]);
    check('עובד, מתג כבוי: 13.9 חוזר ל-14.5', await price(false, null, 13.9) === '14.5');
    check('עובד, מתג פעיל: 13.9 נשאר', await price(true, null, 13.9) === '13.9');
    check('עובד, מתג פעיל: 0 חסום', await price(true, null, 0) === '14.5');
    check('עובד, מתג פעיל, יש עלות 13: 13.9 חסום', await price(true, 13, 13.9) === '14.5');
    check('w: אין שגיאות JavaScript', !page.__errors.length, page.__errors); await ctx.close(); }
  await b.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
