'use strict';
// שכר חודשי לכל העובדים, שעות מכספית וקישור בלי משתמש, שליחה להנהלת החשבונות (www/payroll-cx.js, 24.12.2026). רשת מדומה, נתונים מומצאים.
// שעון הדף: 3.11.2026 – החודש הקודם הוא אוקטובר. שימוש: node ui-payroll-cx.js <www-dir> [out.json] [shots-dir]
const fs = require('fs'), path = require('path'), H = require('./harness');
const out = {}; let fail = 0;
const check = (n, ok, info) => { out[n] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders', 'pos'].map((k) => [k, true]));
const O = '2026-10', AT = Date.parse('2026-11-02T03:00:00+02:00'), r = (d, i, o, b) => ({ d: O + '-' + d, i, o, b: b || 0 });
let HRS = [
  { br: 'יהודה הנשיא', e: '12', nm: 'דנה כהן', at: AT, rows: [r('01', '08:00', '16:00'), r('04', '08:00', '16:00', 30)] },
  { br: 'נחל לכיש', e: '44', nm: 'דנה כהן', at: AT, rows: [r('05', '10:00', '12:00')] },
  { br: 'נחל לכיש', e: '20', nm: 'יוסי לוי', at: AT, rows: [r('01', '08:00', '18:00'), r('04', '09:00', '')] },
  { br: 'נחל לכיש', e: '30', nm: 'שם אחר', at: AT, rows: [r('01', '07:00', '08:00')] }];
(async () => {
  const [www, outFile, shots] = process.argv.slice(2); if (shots) fs.mkdirSync(shots, { recursive: true }); const br = await H.launch(), calls = [];
  const open = async (who) => { let C = { cfg: {}, sent: {} };
    const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': 1 }, ctx: { hasTouch: true, isMobile: true } };
    const { ctx, page } = await H.newPage(br, www, cfg, [], who); const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await ctx.route(/:5001\/.*/, async (route) => { const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ } calls.push({ n, d }); let R = { ok: true };
      if (n === 'cxBotTok' && d.op === 'hours') R = { m: d.m, list: d.m === O ? HRS : [] };
      if (n === 'payAcc') { if (d.op === 'set') C = { cfg: { to: d.to, day: d.day, auto: d.auto, dev: d.dev, from: O }, sent: {} }; if (d.op === 'send') { C.sent[d.m] = { at: H.T0, auto: d.auto }; R = { ok: true, sent: C.sent }; } else R = C; }
      if (n === 'getBackupKey') R = { key: Buffer.alloc(32, 7).toString('base64') };
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) }); });
    await H.login(page, who + '@x.co'); await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); }); await H.settle(page, 500); await page.setViewportSize({ width: 360, height: 740 }); return { ctx, page, errs }; };
  const { ctx, page: p, errs } = await open('m'); const W = (ms) => p.waitForTimeout(ms || 350);
  const T = () => p.evaluate(() => (document.querySelector('#dlg[open]') || document.querySelector('#main')).innerText.replace(/[‎‏]/g, ''));
  const shot = async (n) => { if (shots) await p.screenshot({ path: path.join(shots, n + '.png'), fullPage: true }); };
  const fine = () => p.evaluate(() => { const R = document.querySelector('#dlg[open]') || document.querySelector('#main'); const s = [...R.querySelectorAll('button,select,input:not([type=hidden]):not([type=checkbox])')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height < 44; }).map((e) => e.dataset.a || e.name || e.id); return { s, w: document.documentElement.scrollWidth - innerWidth }; });
  await p.evaluate(() => { const E = S.cats.filter((c) => c.beh === 'emp'); if (E.length < 2) S.cats.push({ id: 'e_salb', kind: 'exp', name: 'משכורות אפייה', beh: 'emp' }); const b = S.cats.filter((c) => c.beh === 'emp').pop().id;
    S.subs.push({ id: 'd1', cat: b, name: 'דנה כהן', pay: { mode: 'hr', rate: 50, m: 'מזומן', slip: false, uid: '', from: '2026-10', rules: [], add: [{ id: 'a', n: 'נסיעות', k: 'day', a: 10 }] } }, { id: 'y1', cat: b, name: 'יוסי לוי', pay: { mode: 'hr', rate: 60, m: 'העברה', slip: true, uid: '', tz: '123456', from: '2026-10', rules: [], add: [] } }); save(); window.__b = b; go('cat', b); }); await W();
  check('1 בקטגוריית המשכורות יש כפתור "כל העובדים"', !!(await p.$('[data-a=payAllOpen]'))); await p.click('[data-a=payAllOpen]'); await W(900);
  let t = await T(); check('2 נפתח על החודש הקודם; עובדים מכספית שלא קושרו – עם הצעה לפי השם, בלי משתמש', /אוקטובר/.test(t) && /עוד לא קושרו \(3\)/.test(t) && await p.evaluate(() => document.getElementById('pcx0').value === 'd1'), t.slice(0, 200)); await shot('1-link'); let q = await fine(); check('2א כפתורים בגודל נוח, בלי גלילה לרוחב', !q.s.length && q.w <= 0, q);
  const pick = async (nm, v) => { const i = await p.evaluate((n) => [...document.querySelectorAll('[id^=pcx]')].find((e) => e.getAttribute('aria-label').includes(n)).id, nm); if (v) await p.selectOption('#' + i, v); await p.click(`[data-a=payCxPick][data-i="${i.slice(3)}"]`); await W(); };
  await pick('דנה'); await pick('יוסי'); await pick('שם אחר', '+' + await p.evaluate(() => window.__b)); 
  t = await T(); const cash = await p.innerText('#payCash');
  check('3 מזומן להביא: דנה 17.5 שעות משני סניפים × 50 + 3 ימי נסיעות = 905', /905/.test(cash) && /ל-1 עובדים/.test(cash), cash); check('3א הועלה כרטיס חדש בלי הגדרות שכר ובלי משתמש', await p.evaluate(() => { const s = S.subs.find((x) => x.name === 'שם אחר'); return !!s && !s.pay && s.cxe.length === 1; }) && /בלי הגדרות שכר \(\d+\)/.test(t));
  check('4 תלוש: ברוטו משוער 10 שעות × 60 = 600, ויום בלי יציאה לבדיקה ולא נספר', /ברוטו משוער/.test(t) && /600/.test(t) && /1 משמרות/.test(await p.innerText('#payIss')) && /לא הוחתמה יציאה/.test(t)); await shot('2-month'); q = await fine(); check('4א מסך תקין', !q.s.length && q.w <= 0, q);
  // הגדרות שליחה, אוטומטי ממתין לחריג
  await p.click('[data-a=payAccCfg]'); await W(); await p.fill('[name=to]', 'nope'); await p.click('#dlg button[type=submit]'); await W(); check('5 מייל לא תקין נדחה', !calls.some((c) => c.n === 'payAcc' && c.d.op === 'set')); await p.fill('[name=to]', 'acc@x.example'); await shot('3-cfg'); await p.click('#dlg button[type=submit]'); await W(600);
  await p.evaluate(() => { PayAll.resetAuto(); return PayAll.auto(); }); await W(600); const sends = () => calls.filter((c) => c.n === 'payAcc' && c.d.op === 'send'); t = await p.innerText('#payAccC'); check('5א יש חריג – לא נשלח, ומוצגת הסיבה', sends().length === 0 && /יש שעות לבדיקה אצל יוסי לוי/.test(t), t);
  await p.evaluate(() => { go('home'); }); await W(); t = await T(); check('6 מסך הבית: מזומן להביא, משמרת לבדיקה, והדוח מחכה', /להביא מזומן/.test(t) && /משמרות לבדיקה/.test(t) && /הדוח עוד לא נשלח/.test(t)); await shot('4-home');
  await p.click('[data-a=payAllOpen][data-m]'); await W(); await p.click('[data-a=payCxFix]'); await W(); await p.fill('#dlg [name=out]', '13:00'); await p.click('#dlg button[type=submit]'); await W(600);
  t = await T(); check('7 תיקון יציאה: 14 שעות = 840, החריג נעלם', /840/.test(t) && !(await p.$('#payIss')));
  await p.waitForTimeout(5500); const s = sends(); check('8 אחרי התיקון נשלח לבד, פעם אחת, PDF', s.length === 1 && s[0].d.auto === true && s[0].d.m === O && s[0].d.n === 1 && Buffer.from(s[0].d.b64, 'base64').subarray(0, 5).toString() === '%PDF-' && !('to' in s[0].d), s.map((x) => [x.d.m, x.d.n])); if (s[0] && shots) fs.writeFileSync(path.join(shots, 'report.pdf'), Buffer.from(s[0].d.b64, 'base64'));
  await p.evaluate(() => { PayAll.resetAuto(); return PayAll.auto(); }); await W(400); check('8א לא נשלח שוב', sends().length === 1); check('8ב מוצג "נשלח"', /נשלח .*אוטומטית/s.test(await p.innerText('#payAccC')));
  // בונוס
  await p.evaluate(() => document.querySelector('[data-emp=d1] [data-a=payAllBon]').click()); await W(); await p.fill('#dlg [name=a]', '100'); await p.fill('#dlg [name=n]', 'חג'); await p.click('#dlg button[type=submit]'); await W(); check('9 בונוס חד-פעמי נכנס למזומן: 1,005', /1,005/.test(await p.innerText('#payCash')), await p.innerText('#payCash'));
  // עדכון מכספית, עריכה ומחיקה
  HRS = JSON.parse(JSON.stringify(HRS)); HRS[0].rows[0].o = '17:00'; await p.click('[data-a=payCxRe]'); await W(900); check('10 שינוי בכספית מתעדכן: 1,055', /1,055/.test(await p.innerText('#payCash')), await p.innerText('#payCash')); check('10א התיקון הידני של יוסי נשאר', /840/.test(await T()));
  await p.evaluate(() => document.querySelector('[data-emp=d1] [data-a=payAllGo]').click()); await W(); t = await T(); check('11 מסך העובד: שורת קישור והשעות', /עובד בכספית/.test(t) && /דנה כהן · יהודה הנשיא, נחל לכיש/.test(t) && /כספית/.test(t)); await shot('5-emp');
  await p.evaluate(() => { const w = S.wh.find((x) => x.sub === 'd1' && x.d === '2026-10-05'); ACT.payWhDel({ dataset: { id: w.id } }); }); await W(); await p.evaluate(() => { const b = [...document.querySelectorAll('#dlg[open] button')].find((x) => /מחיקה/.test(x.innerText)); b.click(); }); await W(); await p.evaluate(() => { PayAll.X.at = 0; return PayAll.load(true); }); await W();
  check('11א שורה שנמחקה לא חוזרת', await p.evaluate(() => !S.wh.some((x) => x.sub === 'd1' && x.d === '2026-10-05')));
  await p.evaluate(() => ACT.payCxLink({ dataset: { id: 'd1' } })); await W(); await shot('6-dlg'); q = await fine(); check('12 חלון הקישור תקין', !q.s.length && q.w <= 0, q); await p.evaluate(() => document.querySelectorAll('#dlg [name=p]').forEach((i) => { i.checked = false; })); await p.click('#dlg button[type=submit]'); await W(); check('12א הסרת הקישור מורידה את השעות', await p.evaluate(() => !S.wh.some((x) => x.sub === 'd1')));
  await p.reload(); await H.settle(p, 900); check('13 נשמר אחרי טעינה מחדש', await p.evaluate(() => S.subs.find((x) => x.id === 'y1').cxe.length === 1 && S.wh.some((x) => x.sub === 'y1' && x.out === '13:00')));
  check('14 בלי שגיאות בדף', !errs.length, errs); await ctx.close();
  const e = await open('w'); check('15 עובד: אין כפתור, אין מסך, אין פנייה לשרת', await e.page.evaluate(() => { go('payAll'); return /למנהל בלבד/.test(document.getElementById('main').innerText) && payAllBtn({ beh: 'emp' }) === '' && payHomeH() === ''; }) && !calls.slice(-30).some((c) => c.n === 'payAcc' && c.d.op === 'x')); await e.ctx.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1)); await br.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
