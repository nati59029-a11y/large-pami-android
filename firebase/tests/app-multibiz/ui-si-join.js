'use strict';
// "חיבור לחשבונית אחת" במסך "מסמכים שהתקבלו": כמה תמונות ששותפו → טופס אחד, רשומה אחת, וכולן יוצאות מהרשימה.
// שימוש: NODE_PATH=... node ui-si-join.js <www-dir> [תיקיית צילומים]
const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const INV = (num, total, page) => ({ type: 'invoice', docType: 'invoice', typeConfidence: 0.95, allowed: true, fields: { supplier: 'ספק אלפא', number: num, date: '2026-12-01', total_with_vat: total }, confidence: {}, uncertain: [], page });
(async () => {
  const [www, shots] = process.argv.slice(2); const browser = await H.launch();
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm'); await page.setViewportSize({ width: 400, height: 800 });
  let q = [], calls = 0;
  await page.route('**/scanDocument', (r) => { calls++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { result: q.shift() || { type: 'unknown', allowed: true, fields: {}, confidence: {}, uncertain: [] } }, usage: {} }) }); });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => { const c = S.cats.find((x) => x.beh === 'sup'); S.subs.push({ id: 'sA', cat: c.id, name: 'ספק אלפא' }); save(); });
  // מסמכים ששותפו: כל מסמך נכנס לתור, והזיהוי שלו מסתיים ברקע לפני הבא
  const share = async (names, ans) => { for (let i = 0; i < names.length; i++) { q = [ans[i]]; await page.evaluate(async (n) => { const c = document.createElement('canvas'); c.width = 400; c.height = 560; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 560); x.fillStyle = '#222'; x.font = 'bold 40px sans-serif'; x.fillText(n, 20, 90); const du = c.toDataURL('image/jpeg'), h = trHash(du); await fput('shin:' + h, du); siLoad(); const d = { id: 'd' + n, h, name: n + '.jpg', mime: 'image/jpeg', size: du.length, st: 'q' }; SI.L.push(d); siSave(); siPreQ([d]); while (d.pre !== 'ok') await new Promise((r) => setTimeout(r, 50)); }, names[i]); } await page.evaluate(() => { NAV = [{ v: 'home' }]; go('todo'); }); await H.settle(page, 400); };
  const list = () => page.evaluate(() => SI.L.map((x) => x.id).join());
  const mark = async (ids) => { await page.click('[data-a=siJ]'); await H.settle(page, 200); for (const id of ids) { await page.click(`[data-a=siJT][data-id="${id}"]`); await H.settle(page, 150); } };
  const form = () => page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=addsave]'); return f && { amt: f.amt.value, inv: f.inv.value, sub: A.sub, pg: US.pg.map((g) => g.sid) }; });
  const clean = () => page.evaluate(() => { closeDlg(); if (US) { US.quit = 1; usReset(); } usqDel(); SI.L.slice().forEach((x) => siDrop(x.id)); });

  await share(['A1'], [INV('77', null)]);
  check('1 מסמך אחד ברשימה: אין כפתור חיבור', !(await page.$('[data-a=siJ]')));
  await share(['A2', 'B1'], [INV('77', 500), INV('90', 30)]); const c0 = calls;
  await mark(['dA1', 'dA2']); if (shots) await page.screenshot({ path: shots + '/si-join.png' });
  check('2 במצב סימון: מספר עמוד על כל כרטיס, בלי כפתור פתיחה', await page.evaluate(() => /✓ עמוד 1/.test(document.querySelector('[data-id=dA1][data-a=siJT]').textContent) && /✓ עמוד 2/.test(document.querySelector('[data-id=dA2][data-a=siJT]').textContent) && !document.querySelector('[data-a=siUs]')));
  let n = await page.evaluate(() => S.tx.length);
  await page.click('[data-a=siJGo]'); await H.settle(page, 1200); const f = await form(); if (shots) await page.screenshot({ path: shots + '/si-join-form.png' });
  check('3 טופס אחד: 2 עמודים, סכום מהעמוד השני, בלי זיהוי נוסף', f && f.amt === '500' && f.inv === '77' && f.sub === 'sA' && f.pg.join() === 'dA1,dA2' && calls === c0, { f, extra: calls - c0 });
  await page.click('#sheet form[data-f=addsave] button[value=done]'); await H.settle(page, 800);
  const t = await page.evaluate(async (n) => { const t = S.tx[S.tx.length - 1], v = await fget(t.file); return { d: S.tx.length - n, amt: t.amt, pages: v.startsWith('PAGES:') ? JSON.parse(v.slice(6)).length : 1, q: await fget(usqK()) }; }, n);
  check('4 רשומה אחת, קובץ עם 2 עמודים', t.d === 1 && t.amt === 500 && t.pages === 2 && !t.q, t);
  check('5 שני העמודים ירדו מהרשימה, המסמך האחר נשאר', await list() === 'dB1', await list()); await clean();

  await share(['C2', 'C1'], [INV('81', 200, 2), INV('81', null, 1)]); await mark(['dC2', 'dC1']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  check('6 סומנו הפוך: מסודר לפי מספר העמוד המודפס', ((await form()) || { pg: [] }).pg.join() === 'dC1,dC2', await form());
  await page.click('#sheet [data-a=usRej]'); await H.settle(page, 200); await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
  check('7 דחייה: שני העמודים נמחקו ומסך הסריקה נסגר', await list() === '' && await page.evaluate(() => !US), await list()); await clean();

  await share(['D1', 'D2'], [INV('501', 10), INV('502', 20)]); await mark(['dD1', 'dD2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  const dl = await page.evaluate(() => document.querySelector('#dlg').open && document.querySelector('#dlg').innerText);
  check('8 מספרי חשבונית שונים: שאלה לפני החיבור', /501/.test(dl) && /502/.test(dl), dl);
  await page.click('#dlg [data-a=closeDlg]'); await H.settle(page, 200); await page.click('#sheet [data-a=usRvSplit][data-p="1"]'); await H.settle(page, 300);
  // סגירה באמצע וחזרה: הדפים זוכרים מאיזה מסמך הגיעו
  await page.evaluate(() => { US.quit = 1; usReset(); }); await H.settle(page, 300); await page.evaluate(() => usOpen()); await H.settle(page, 500); await page.click('[data-a=usqGo]'); await H.settle(page, 400);
  await page.click('#sheet [data-a=usGo]'); await H.settle(page, 1000); await page.click('#sheet form[data-f=addsave] button[value=done]'); await H.settle(page, 800);
  check('9 פיצול + המשך אחרי סגירה: רק העמוד שנשמר ירד מהרשימה', await list() === 'dD2', await list()); await clean();

  await share(['E1', 'E2'], [INV('601', 10), INV('601', 20)]); await mark(['dE1', 'dE2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  n = await page.evaluate(() => S.tx.length); await page.evaluate(() => { US.quit = 1; usReset(); rerender(); }); await H.settle(page, 400);
  check('10 יציאה בלי שמירה: שום דבר לא נשמר ולא נמחק', await list() === 'dE1,dE2' && n === await page.evaluate(() => S.tx.length), await list());
  await page.click('[data-a=siJ]'); await page.click('[data-a=siJX]'); await H.settle(page, 200);
  check('11 ביטול הסימון מחזיר את כפתורי הפתיחה', (await page.$$('[data-a=siUs]')).length === 2);
  await clean();
  // סוג שהוחלף להעברה: רק העמוד הראשון נכנס למסך ההעברה, לכן שום צילום לא יורד מהרשימה
  const TR1 = (a) => ({ type: 'bank_transfer', typeConfidence: 0.95, allowed: true, fields: { transfers: [{ amount: a, date: '2026-12-01', beneficiary_name: 'ספק אלפא' }] }, confidence: {}, uncertain: [] });
  await share(['F1', 'F2'], [TR1(100), TR1(200)]); await mark(['dF1', 'dF2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  await page.evaluate(() => { US.type = 'transfer'; US.fid = ''; usDone(); }); await H.settle(page, 300);
  check('13 נשמר כסוג אחר (בלי הקובץ המחובר): הצילומים נשארים ברשימה', await list() === 'dF1,dF2', await list()); await clean();
  // יציאה ממסך Z בלי שליחה, כשנוספה בינתיים רשומה אחרת
  await share(['G1', 'G2'], [INV('701', 10), INV('701', 20)]); await mark(['dG1', 'dG2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  await page.evaluate(() => usOpenForm('z')); await H.settle(page, 1200);
  const vz = await page.evaluate(() => { const v = cur().v; S.tx.push(Object.assign({}, S.tx[S.tx.length - 1], { id: 'other1', file: '' })); goBack(); return v; }); await H.settle(page, 600);
  check('14 יציאה ממסך Z בלי שמירה + רשומה אחרת: הצילומים נשארים ברשימה', vz === 'zc' && await list() === 'dG1,dG2', { vz, l: await list() });
  check('12 אין שגיאות JS', page.__errors.length === 0, page.__errors); await ctx.close();
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
