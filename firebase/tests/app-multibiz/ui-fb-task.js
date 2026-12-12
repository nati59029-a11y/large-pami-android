'use strict';
// פתיחת משימה מבדיקת דף משוב (12.12.2026): כפתור "פתח משימה" במסך בדיקת דף, חלון "למי ומה לצרף",
// ברירת מחדל = שורת "מה לשפר", יצירת משימה לעובד אחד, והמסך נשאר על אותו דף בלי לאבד את מה שהוקלד. רשת מדומה.
// שימוש: node ui-fb-task.js <www-dir> [shot.png]
const H = require('./harness');
let fail = 0;
const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BZ0 = ['larg', 'peami'].join('');
(async () => {
  const [www, shot] = process.argv.slice(2);
  const browser = await H.launch();
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: { feedback: true, tasks: true } } }, admins: { '|m': 1 }, staff: { '|w': 1 } };
  const { page } = await H.newPage(browser, www, cfg, [], 'm');
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => {
    window.__cap = []; const o = fsx;
    window.fsx = fsx = async (u, op, r) => { if (/^\/tasks/.test(u)) { __cap.push([u, op && op.method, JSON.parse((op && op.body) || 'null')]); return {}; } return o(u, op, r); };
    TKST.L = [{ uid: 'u1', name: 'משה' }, { uid: 'u2', name: 'דוד' }];
    const c = document.createElement('canvas'); c.width = 40; c.height = 60; c.getContext('2d').fillRect(0, 0, 20, 20);
    FBI.a = c.toDataURL('image/jpeg', .8);
    FBL.pend = [{ id: 'a', st: 'ok', f: { name: 'חשין', phone: '0548549836', addr: 'רשב"י 11', inv: '8270343', amt: '100.40', love: '', imp: 'להביא קופסאות קרטון לעוגות', r: [10, 10, 10, 10, 10, 10], chk: [] } },
      { id: 'b', st: 'ok', man: 1, f: { name: 'ב', phone: '', addr: '', inv: '2', amt: '', love: 'הכול', imp: '', r: [9, 9, 9, 9, 9, 9], chk: [] } }];
    go('fbRev', 'a');
  });
  await H.settle(page, 400);
  check('כפתור "פתח משימה" מוצג', await page.isVisible('[data-a=fbTask]'));
  if (shot) { await page.evaluate(() => document.querySelector('[data-a=fbTask]').scrollIntoView({ block: 'center' })); await page.screenshot({ path: shot.replace('.png', '-btn.png') }); }
  await page.fill('form[data-f=fbsave] input[name=amt]', '123');
  await page.click('[data-a=fbTask]'); await H.settle(page, 300);
  check('נפתח חלון', await page.isVisible('form[data-f=fbTkF]'));
  check('ברירת מחדל: שורת "מה לשפר"', (await page.inputValue('form[data-f=fbTkF] textarea')) === 'להביא קופסאות קרטון לעוגות');
  check('צירוף הדף מסומן כברירת מחדל', await page.isChecked('form[data-f=fbTkF] input[name=img]'));
  if (shot) await page.screenshot({ path: shot });
  check('הכפתור מיד אחרי שדה "מה לשפר"', await page.evaluate(() => { const b = document.querySelector('[data-a=fbTask]'); const l = b.previousElementSibling; return !!(l && l.querySelector('textarea[name=imp]')); }));
  await page.click('form[data-f=fbTkF] button.grow'); await H.settle(page, 200);
  check('בלי עובד – לא נשלח', (await page.evaluate(() => __cap.length)) === 0);
  await page.selectOption('form[data-f=fbTkF] select', 'u2');
  await page.check('form[data-f=fbTkF] input[name=cu]');
  await page.click('form[data-f=fbTkF] button.grow'); await H.settle(page, 600);
  const cap = await page.evaluate(() => __cap);
  const t = cap.find((c) => c[1] === 'POST');
  check('משימה נוצרה לעובד שנבחר', t && t[2].fields.ow.stringValue === 'u2' && t[2].fields.owN.stringValue === 'דוד', t && t[2].fields.ow);
  check('טקסט המשימה + פרטי לקוח', t && t[2].fields.txt.stringValue === 'להביא קופסאות קרטון לעוגות\nלקוח: חשין · 0548549836', t && t[2].fields.txt);
  check('תמונת הדף צורפה (m1)', t && t[2].fields.mi.integerValue === '1' && cap.some((c) => /\/p\/m1$/.test(c[0]) && c[2].fields.img.stringValue.startsWith('data:image/jpeg')), cap.map((c) => c[0]));
  check('החלון נסגר ונשארים באותו דף', await page.evaluate(() => !document.querySelector('#dlg[open]') && cur().v === 'fbRev' && cur().a === 'a'));
  check('מה שהוקלד בדף נשמר', (await page.inputValue('form[data-f=fbsave] input[name=amt]')) === '123');
  check('הכפתור מראה שנפתחה משימה', (await page.textContent('[data-a=fbTask]')).includes('נפתחו 1'));
  await page.click('[data-a=fbNav][data-d="1"]'); await H.settle(page, 300);
  await page.click('[data-a=fbTask]'); await H.settle(page, 300);
  check('דף ידני: אין צירוף תמונה, ברירת מחדל "מה אהבו" כשאין "לשפר", העובד האחרון נבחר', await page.evaluate(() => !document.querySelector('form[data-f=fbTkF] input[name=img]') && document.querySelector('form[data-f=fbTkF] textarea').value === 'הכול' && document.querySelector('form[data-f=fbTkF] select').value === 'u2'));
  check('אין שגיאות JS', !errs.length, errs);
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})();
