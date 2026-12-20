'use strict';
// דוחות לרו"ח (acct.js באפליקציה, שלב 4א, 20.12.2026): שלושת הפריטים בקבוצה "כספים" ב"עוד" (מנהל בלבד), רווח והפסד עם מתג תאריך רישום / תשלום ו"צפוי",
// סיכום מע"מ (דו-חודשי מההגדרות, עוסק פטור), חבילה לרו"ח (6 סימונים, ברירת מחדל – תקופת המע"מ האחרונה, שתף / שלח עם אישור במסך),
// עובד – בלי כלום, ולארג' פעמי במצב legacy – אותו דבר כמו עסק אחר. רשת מדומה, נתונים מומצאים. שימוש: node ui-acct.js <www-dir> [out.json] [shots-dir]. מסך 360×740.
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };

async function open(browser, www, who, o, calls) {
  const lp = !!o.lp;
  const cfg = lp ? { mode: 'old', admins: { '|m': 1 }, staff: { '|w': 1 }, ctx: { hasTouch: true, isMobile: true } }
    : { mode: 'new', users: { m: 'biz-a', w: 'biz-a' }, biz: { 'biz-a': { dataRoot: 'b', features: { clock: true }, name: 'עסק בדיקה' } }, admins: { 'b/biz-a/|m': 1 }, staff: { 'b/biz-a/|w': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  const st = { cfg: Object.assign({ freq: 'm2', st: 'murshe', patur: false, mail: '', rate: 18, nv: [], nvInc: false, src: { freq: 'onb' } }, o.cfg || {}), gm: o.gm || null };
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    let R = {};
    if (n === 'acctApi') {
      if (d.op === 'status') R = { ok: true, cfg: st.cfg, gm: st.gm, configured: true, clock: !lp, log: [], name: 'עסק בדיקה' };
      if (d.op === 'setCfg') { const x = Object.assign({}, d); delete x.op; if (x.st) x.patur = x.st === 'patur'; Object.assign(st.cfg, x); R = { ok: true, cfg: st.cfg, gm: st.gm, configured: true, log: [] }; }
      if (d.op === 'build') R = { ok: true, man: { from: d.from, toM: d.to, inc: d.inc, mode: d.mode, bkAt: '2026-11-03T08:00:00.000Z', files: 3, reports: 6, missing: 0, size: 250000, parts: 1, names: ['x.zip'], mail: st.cfg.mail }, gm: st.gm };
      if (d.op === 'send') R = { ok: true, sent: 1, to: st.cfg.mail, man: {} };
      if (d.op === 'part') R = { ok: true, i: 0, parts: 1, name: 'x.zip', b64: Buffer.from('PK').toString('base64') };
    }
    if (n === 'getBackupKey') R = { key: Buffer.alloc(32, 7).toString('base64') };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) });
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page };
}
const q = (page, sel) => page.evaluate((sel) => { const R = (sel && document.querySelector(sel)) || document.querySelector('#dlg[open]') || document.querySelector('#main');
  const els = [...R.querySelectorAll('button, a, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  const small = els.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44; }).map((e) => (e.dataset.a || e.name || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height));
  return { small, sw: document.documentElement.scrollWidth, iw: innerWidth, text: R.innerText.replace(/[‎‏]/g, ''), dir: getComputedStyle(R).direction }; }, sel);
const fine = (r) => r.sw <= r.iw && r.dir === 'rtl';
// נתונים מומצאים: נובמבר 2026 (היום בבדיקה: 3.11.2026)
const seedData = (page) => page.evaluate(() => {
  const ci = S.cats.find((c) => c.kind === 'inc'), cs = S.cats.find((c) => c.beh === 'sup'), ce = S.cats.find((c) => c.beh === 'emp'), cf = S.cats.find((c) => c.beh === 'fixed');
  const sub = { id: 'acs1', cat: cs.id, name: 'ספק בדיקה' }, sf = { id: 'acs2', cat: cf.id, name: 'חשמל בדיקה' }; S.subs.push(sub, sf);
  S.tx = S.tx.filter((t) => !String(t.id).startsWith('ac'));
  S.tx.push({ id: 'ac1', t: 'inc', cat: ci.id, date: '2026-11-02', amt: 1180 }, { id: 'ac2', t: 'exp', cat: cs.id, sub: 'acs1', date: '2026-11-02', amt: 590, kind: 'inv', pays: [{ id: 'p', d: '2026-12-01', a: 590, m: 'העברה' }] },
    { id: 'ac3', t: 'exp', cat: ce.id, date: '2026-11-02', amt: 300, plan: '2026-11', pays: [{ id: 'q', d: '2026-11-02', a: 300, m: 'העברה' }] }, { id: 'ac4', t: 'inc', cat: ci.id, date: '2026-10-05', amt: 2360 }, { id: 'ac5', t: 'exp', cat: cs.id, sub: 'acs1', date: '2026-10-06', amt: 1180, kind: 'inv', pays: [] });
  S.fixTpl = (S.fixTpl || []).filter((t) => t.id !== 'acf').concat([{ id: 'acf', sub: 'acs2', amt: 250, day: 10, name: 'חשמל בדיקה' }]);
  save(); abkPut({ last: new Date().toISOString(), sig: abkSig(), err: '' }); // שלב 5א: הגיבוי הטרי = הקובץ המוצפן (abkGet), לא S.lastCloudBackup
});

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  let calls = [];
  let { ctx, page } = await open(browser, www, 'm', {}, calls);
  await seedData(page);
  // ---- "עוד" ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('more'); }); await H.settle(page, 400);
  const more = await page.evaluate(() => { const g = document.querySelector('[data-mgrp=fin]'); const L = g ? g.nextElementSibling : null; return { fin: L ? [...L.querySelectorAll('[data-v]')].map((b) => b.dataset.v) : [], all: [...document.querySelectorAll('#main [data-v^=acct]')].length, home: 0 }; });
  check('1 "עוד": רווח והפסד, סיכום מע"מ, חבילה לרו"ח – בקבוצה "כספים", פעם אחת', ['acctPl', 'acctVat', 'acctPk'].every((v) => more.fin.includes(v)) && more.all === 3, more);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await H.settle(page, 300);
  check('1א בית: בלי כפתורים חדשים', !(await page.$('#main [data-v^=acct]')));
  // ---- רווח והפסד ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('acctPl'); }); await H.settle(page, 400);
  let v = await q(page);
  await shot(page, 'acct-pl');
  check('2 רווח והפסד (נובמבר 2026, לפי תאריך רישום): הכנסות 1,180, הוצאות 590, משכורות 300, רווח 290, צפוי 250 → 40', /נובמבר 2026/.test(v.text) && /לפי תאריך רישום/.test(v.text) && /1,180/.test(v.text) && /590/.test(v.text) && /300/.test(v.text) && /290/.test(v.text) && /צפוי/.test(v.text) && /חשמל בדיקה/.test(v.text) && /40/.test(v.text) && fine(v), { t: v.text.slice(0, 600), small: v.small });
  await page.click('[data-a=acctMode][data-v=pay]'); await H.settle(page, 300);
  v = await q(page);
  check('2א לפי תאריך תשלום: החשבונית ששולמה בדצמבר לא בנובמבר – רווח 880', /880/.test(v.text) && /לפי מתי ששולמו/.test(v.text), v.text.slice(0, 500));
  await page.click('[data-a=acctMode][data-v=reg]'); await page.click('[data-a=acctK][data-k=pl][data-v=m2]'); await H.settle(page, 300);
  v = await q(page);
  check('2ב חודשיים: נובמבר–דצמבר 2026', /נובמבר 2026 – דצמבר 2026/.test(v.text), v.text.slice(0, 200));
  await page.click('[data-a=acctK][data-k=pl][data-v=r]'); await H.settle(page, 300);
  check('2ג טווח: שני שדות חודש', (await page.$$('input[data-c=acctR]')).length === 2);
  // ---- מע"מ ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('acctVat'); }); await H.settle(page, 800);
  v = await q(page);
  await shot(page, 'acct-vat');
  check('3 מע"מ דו-חודשי (מהשאלון): ספטמבר–אוקטובר 2026 (האחרונה שהסתיימה), עסקאות 360, תשומות 180, לתשלום 180; "לא מאומת"', /ספטמבר 2026 – אוקטובר 2026/.test(v.text) && /360/.test(v.text) && /180/.test(v.text) && /לתשלום/.test(v.text) && /לא מאומת/.test(v.text) && /\(מהשאלון\)/.test(v.text) && fine(v), v.text.slice(0, 700));
  await page.click('[data-a=acctSet][data-k=st][data-v=patur]'); await H.settle(page, 500);
  v = await q(page);
  const sc = calls.filter((c) => c.n === 'acctApi' && c.d.op === 'setCfg').pop();
  check('3א עוסק פטור: "עוסק פטור, אין דיווח מע"מ"; נשמר בשרת (setCfg st:patur)', /עוסק פטור, אין דיווח מע"מ/.test(v.text) && sc && sc.d.st === 'patur', sc);
  await page.click('[data-a=acctSet][data-k=st][data-v=murshe]'); await H.settle(page, 400);
  // ---- חבילה ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('acctPk'); }); await H.settle(page, 600);
  v = await q(page);
  await shot(page, 'acct-pk');
  const boxes = await page.$$eval('input[data-c=acctInc]', (L) => L.map((e) => [e.dataset.k, e.checked]));
  check('4 חבילה: 6 סימונים מסומנים, תקופה ספטמבר–אוקטובר, Gmail לא מחובר → רק "שתף מהטלפון"', boxes.length === 6 && boxes.every((b) => b[1]) && /ספטמבר 2026 – אוקטובר 2026/.test(v.text) && /Gmail לא מחובר/.test(v.text) && !!(await page.$('[data-a=acctGo][data-v=share]')) && !(await page.$('[data-a=acctGo][data-v=mail]')) && fine(v), { boxes, t: v.text.slice(0, 400) });
  await page.click('input[data-c=acctInc][data-k=bank]'); await H.settle(page, 200);
  await page.click('[data-a=acctGo][data-v=share]'); await H.settle(page, 600);
  const b1 = calls.filter((c) => c.n === 'acctApi' && c.d.op === 'build').pop();
  v = await q(page, '#dlg[open]');
  check('4א שיתוף: build עם 5 סימונים (בלי דפי בנק), via share, התקופה; חלון עם "שתף קובץ zip"', b1 && b1.d.via === 'share' && b1.d.inc.length === 5 && !b1.d.inc.includes('bank') && b1.d.from === '2026-09' && b1.d.to === '2026-10' && /שתף קובץ zip/.test(v.text), b1);
  await page.evaluate(() => closeDlg());
  await ctx.close();
  // ---- מחובר: שליחה ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', { gm: { addr: 'shop@biz.example', st: 'ok', at: 1 }, cfg: { mail: 'cpa@office.example' } }, calls));
  await seedData(page);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('acctPk'); }); await H.settle(page, 800);
  await page.click('[data-a=acctGo][data-v=mail]'); await H.settle(page, 600);
  v = await q(page, '#dlg[open]');
  await shot(page, 'acct-confirm');
  check('5 שליחה: חלון אישור עם הנמען, השולח, התקופה ומה כלול – לפני שליחה', /cpa@office\.example/.test(v.text) && /shop@biz\.example/.test(v.text) && /ספטמבר 2026 – אוקטובר 2026/.test(v.text) && !/undefined/.test(v.text) && /חשבוניות הוצאה/.test(v.text) && !calls.some((c) => c.d && c.d.op === 'send'), v.text.slice(0, 400));
  await page.click('#dlg [data-a=acctSend]'); await H.settle(page, 600);
  const s1 = calls.filter((c) => c.n === 'acctApi' && c.d.op === 'send').pop();
  check('5א "כן, לשלוח" → send עם reqId, בלי כתובת נמען בקלט', s1 && /^[A-Za-z0-9_-]{8,64}$/.test(s1.d.reqId) && s1.d.to === '2026-10' && s1.d.inc.length === 6 && !('mail' in s1.d), s1);
  await ctx.close();
  // ---- עובד ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'w', {}, calls));
  const wk = await page.evaluate(() => { NAV = [{ v: 'home' }]; try { go('wkMore'); } catch (e) { /* */ } const a = document.querySelectorAll('#main [data-v^=acct]').length; NAV = [{ v: 'home' }]; go('acctPl'); return { a, t: document.querySelector('#main').innerText }; });
  check('6 עובד: אין פריטים, והמסך עצמו – "למנהל בלבד"; אין קריאה ל-acctApi', wk.a === 0 && /למנהל בלבד/.test(wk.t) && !calls.some((c) => c.n === 'acctApi'), wk);
  await ctx.close();
  // ---- לארג' פעמי legacy ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', { lp: true }, calls));
  await seedData(page);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('more'); }); await H.settle(page, 400);
  const lpm = await page.evaluate(() => ({ lp: bzIsLp(), n: document.querySelectorAll('#main [data-v^=acct]').length }));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('acctPl'); }); await H.settle(page, 300);
  v = await q(page);
  check('7 לארג\' פעמי legacy: אותם 3 פריטים ואותו רווח והפסד', lpm.lp && lpm.n === 3 && /290/.test(v.text), lpm);
  const errs = page.__errors.filter((e) => !/ResizeObserver/.test(e));
  check('8 בלי שגיאות JavaScript', errs.length === 0, errs);
  await ctx.close();
  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'כל הבדיקות עברו');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
