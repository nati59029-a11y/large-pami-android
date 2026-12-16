'use strict';
// פתיחת משימה מ"זוכה השבוע" (16.12.2026): כפתור בדף שהוגרל, נוסח קבוע, צירוף הדף + שם וטלפון. רשת מדומה.
// שימוש: node ui-winner-task.js <www-dir> [shot.png]
const H = require('./harness');
let fail = 0;
const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BZ0 = ['larg', 'peami'].join(''), F = 'form[data-f=ylWTkF]', GO = F + ' button.grow >> nth=0';
(async () => {
  const [www, shot] = process.argv.slice(2);
  const browser = await H.launch();
  const open = async (tasks) => {
    const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: { feedback: true, tasks } } }, admins: { '|m': 1 }, staff: { '|w': 1 } };
    const { page } = await H.newPage(browser, www, cfg, [], 'm');
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.setViewportSize({ width: 390, height: 844 });
    await H.login(page, 'm@x.co');
    await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); }); await H.settle(page, 400);
    await page.evaluate(() => {
      window.__cap = []; window.__failImg = false; const o = fsx;
      window.fsx = fsx = async (u, op, r) => { if (/^\/tasks/.test(u)) { if (__failImg && /\/p\/m1/.test(u)) throw new Error('x'); __cap.push([u, op && op.method, JSON.parse((op && op.body) || 'null')]); return {}; } return o(u, op, r); };
      window.fbLoad = fbLoad = async () => 0; TKST.L = [{ uid: 'u1', name: 'משה' }, { uid: 'u2', name: 'דוד' }]; TKST.t = Date.now();
      const c = document.createElement('canvas'); c.width = 400; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#ddd'; g.fillRect(0, 0, 400, 600); g.fillStyle = '#000'; g.font = '30px sans-serif'; g.fillText('TEST', 100, 100);
      FBI.a = c.toDataURL('image/jpeg', .8);
      FBL.cache = []; FBL.pend = [{ id: 'a', st: 'q', ts: Date.now(), f: {} }];
      go('yl', 'w');
    });
    await H.settle(page, 500); await page.click('[data-a=ylWDraw]'); await H.settle(page, 500);
    return { page, errs };
  };
  const { page, errs } = await open(true);
  check('הכפתור מוצג בדף שהוגרל', await page.isVisible('[data-a=ylWTask]'));
  if (shot) { await page.evaluate(() => document.querySelector('[data-a=ylWTask]').scrollIntoView({ block: 'center' })); await page.screenshot({ path: shot.replace('.png', '-btn.png') }); }
  await page.click('[data-a=ylWTask]'); await H.settle(page, 400);
  check('נוסח ברירת מחדל', (await page.inputValue(F + ' textarea')) === 'זוכה השבוע, יש להתקשר לעדכן');
  check('הדף והפרטים מסומנים', await page.isChecked(F + ' [name=img]') && await page.isChecked(F + ' [name=cu]'));
  check('תמונת הדף בחלון', await page.isVisible('#ylWTkIm'));
  await page.selectOption(F + ' select', 'u2');
  await page.click(GO); await H.settle(page, 200);
  check('דף לא מזוהה, בלי שם וטלפון – לא נשלח', (await page.evaluate(() => __cap.length)) === 0 && await page.isVisible(F));
  await page.fill(F + ' [name=nm]', 'ישראלי'); await page.fill(F + ' [name=ph]', '050-0000000');
  if (shot) { await page.waitForTimeout(3500); await page.screenshot({ path: shot }); }
  await page.evaluate((s) => { const f = document.querySelector(s); FRM.ylWTkF(f); FRM.ylWTkF(f); }, F); await H.settle(page, 700);
  let cap = await page.evaluate(() => __cap); const P = cap.filter((c) => c[1] === 'POST');
  check('לחיצה כפולה = משימה אחת', P.length === 1, P.length);
  const fl = P[0][2].fields;
  check('טקסט + שם + טלפון', fl.txt.stringValue === 'זוכה השבוע, יש להתקשר לעדכן\nשם: ישראלי\nטלפון: 050-0000000', fl.txt);
  check('לעובד שנבחר', fl.ow.stringValue === 'u2' && fl.to.arrayValue.values.length === 1);
  check('תמונת הדף צורפה', fl.mi.integerValue === '1' && cap.some((c) => /\/p\/m1$/.test(c[0]) && c[2].fields.img.stringValue.startsWith('data:image/')));
  check('החלון נסגר, הדף שהוגרל נשאר, והכפתור מראה "נפתחו 1"', await page.evaluate(() => !document.querySelector('#dlg[open]') && cur().a === 'w' && document.querySelector('[data-a=ylWTask]').textContent.includes('נפתחו 1') && !document.getElementById('ylWIm').hidden));
  // דף שזוהה אחרי ההגרלה; בלי צירופים
  await page.evaluate(() => { __cap = []; FBL.pend[0].f = { name: 'כהן', phone: '029990000' }; });
  await page.click('[data-a=ylWTask]'); await H.settle(page, 300);
  check('פרטים שזוהו בינתיים ממולאים, והעובד האחרון נבחר', (await page.inputValue(F + ' [name=nm]')) === 'כהן' && (await page.inputValue(F + ' [name=ph]')) === '029990000' && (await page.inputValue(F + ' select')) === 'u2');
  await page.uncheck(F + ' [name=img]'); await page.uncheck(F + ' [name=cu]'); await page.click(GO); await H.settle(page, 500);
  cap = await page.evaluate(() => __cap);
  check('בלי צירופים: רק הנוסח', cap.length === 1 && cap[0][2].fields.txt.stringValue === 'זוכה השבוע, יש להתקשר לעדכן' && cap[0][2].fields.mi.integerValue === '0', cap.length);
  // כשל בהעלאת התמונה: המשימה קיימת, mi חוזר ל-0
  await page.evaluate(() => { __cap = []; __failImg = true; }); await page.click('[data-a=ylWTask]'); await H.settle(page, 300); await page.click(GO); await H.settle(page, 600);
  cap = await page.evaluate(() => __cap);
  check('כשל בתמונה: mi מתאפס', cap.length === 2 && cap[1][1] === 'PATCH' && cap[1][2].fields.mi.integerValue === '0', cap.map((c) => c.slice(0, 2)));
  check('אין שגיאות JS', !errs.length, errs);
  const n = await open(false);
  check('בלי תוספת המשימות – אין כפתור', await n.page.isVisible('#ylWIm') && !(await n.page.$('[data-a=ylWTask]')));
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})();
