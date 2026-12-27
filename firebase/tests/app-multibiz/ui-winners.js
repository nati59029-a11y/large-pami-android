'use strict';
// "מעקב זוכים" (www/winners.js, 27.12.2026). רשת מדומה: סיכום, סימון הודעה וזיכוי, ביטול, עריכה, הרשאת עובד, שבועות קודמים, ושמירה מ"זוכה השבוע".
// שימוש: node ui-winners.js <www-dir> [shots-dir]
const fs = require('fs'), path = require('path'), H = require('./harness');
let fail = 0; const check = (n, ok, i) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (i !== undefined && !ok ? ' | ' + JSON.stringify(i).slice(0, 400) : '')); };
const T = H.T0, D = 864e5; let S;
const seed = () => { S = { calls: [], allow: { w1: true }, imp: null, L: [
  { id: 'f_a', fid: 'zz', wk: '2026-12-20', pr: 'פרשת ויחי', fam: 'ישראלי', name: 'שרה ישראלי', phone: '050-0000001', amt: 27.5, inv: '1001', at: T, task: { n: 'משה', wait: false } },
  { id: 'i_b', wk: '2026-12-13', pr: 'פרשת ויגש', fam: 'כהן', name: 'רבקה כהן', phone: '050-0000002', amt: 112, at: T - 7 * D, told: { t: T - 6 * D, byN: 'משה', task: true } },
  { id: 'i_c', wk: '2026-12-06', pr: 'פרשת מקץ', fam: 'לוי', at: T - 14 * D, told: { t: T - 13 * D, by: 'm', byN: 'המנהל' }, paid: { t: T - 10 * D, by: 'w2', byN: 'רחל' } }] }; };
function reply(who, d) {
  S.calls.push({ who, d }); const mgr = who === 'm', w = S.L.find((x) => x.id === d.id);
  if (d.op === 'me') return { ok: true, can: mgr || !!S.allow[who], mgr };
  if (d.op === 'list') return Object.assign({ ok: true, mgr, uid: who, L: S.L }, mgr ? { staff: [{ uid: 'w1', name: 'רחל', on: true }, { uid: 'w2', name: 'דוד', on: false }] } : {}, mgr && S.imp ? { imp: S.imp } : {});
  if (d.op === 'imp') { S.imp = null; return { ok: true, n: d.L.length }; }
  if (d.op === 'mark') { if (d.v) w[d.s] = { t: T, by: who, byN: 'שם ' + who }; else delete w[d.s]; return { ok: true, w }; }
  if (d.op === 'save') { if (d.id) { Object.assign(w, { fam: d.fam, amt: +d.amt }); return { ok: true, w }; } const n = { id: 'f_' + d.fid, fid: d.fid, wk: d.wk, pr: d.pr, fam: d.fam, name: d.name, phone: d.phone, amt: d.amt ? +d.amt : null, at: T }; S.L = S.L.filter((x) => x.id !== n.id).concat(n); return { ok: true, w: n }; }
  if (d.op === 'del') { S.L = S.L.filter((x) => x.id !== d.id); return { ok: true }; }
  return { ok: true };
}
(async () => {
  const www = path.resolve(process.argv[2]), shots = process.argv[3]; if (shots) fs.mkdirSync(shots, { recursive: true });
  const b = await H.launch(), FT = { feedback: true, tasks: true, yemot: true };
  const open = async (who) => {
    const { ctx, page } = await H.newPage(b, www, { mode: 'new', users: { m: 'beta', w1: 'beta', w2: 'beta' }, biz: { beta: { dataRoot: 'b', name: 'עסק לדוגמה', features: FT } }, admins: { 'b/beta/|m': 1 }, staff: { 'b/beta/|w1': 1, 'b/beta/|w2': 1 }, ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } }, [], who);
    await ctx.route((u) => new URL(u).port === '5001' && /\/lineWinners$/.test(new URL(u).pathname), (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: reply(who, JSON.parse(r.request().postData()).data) }) }));
    await ctx.route((u) => new URL(u).port === '5001' && /\/publishLineItem$/.test(new URL(u).pathname), (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { ok: true, message: 'ההודעה עלתה לקו' } }) }));
    await H.login(page, who + '@x.example'); await page.waitForTimeout(800); await page.evaluate(() => { if (typeof sheetClose === 'function') sheetClose(); }); return page; };
  const shot = async (p, n) => { if (shots) { await p.waitForTimeout(3000); await p.screenshot({ path: path.join(shots, n + '.png') }); } };
  const last = (op) => S.calls.filter((c) => c.d.op === op).pop(), txt = (p, q) => p.locator(q || '#main').innerText();
  seed(); const p = await open('m'); await p.evaluate(() => go('wnr')); await p.waitForTimeout(700);
  check('סיכום: 1 / 1 / 1', (await p.locator('.wn-sum b').allInnerTexts()).join() === '1,1,1'); check('שלושה שבועות, החדש ראשון', /ויחי[\s\S]*ויגש[\s\S]*מקץ/.test(await txt(p)) && await p.locator('.wn-c').count() === 3);
  check('מצב המשימה מוצג', /המשימה פתוחה · משה/.test(await txt(p))); await shot(p, '1-list');
  await p.click('.wn-c >> nth=0 >> [data-s=told]'); await p.waitForTimeout(400); check('סימון הודעה', last('mark').d.s === 'told' && /ממתינים שיקחו/.test(await txt(p, '.wn-c >> nth=0')));
  await p.click('.wn-c >> nth=0 >> [data-s=paid]'); await p.waitForTimeout(200); check('זיכוי: שואל קודם, עם הסכום', /27\.50/.test(await txt(p, '#dlg')) && last('mark').d.s === 'told'); await p.click('#dlg [data-a=yes]'); await p.waitForTimeout(400); check('סומן זיכוי', last('mark').d.s === 'paid' && (await p.locator('.wn-sum b').allInnerTexts()).join() === '0,1,2');
  await p.click('.wn-c >> nth=0 >> [data-a=wnUn][data-s=paid]'); await p.click('#dlg [data-a=yes]'); await p.waitForTimeout(400); check('ביטול סימון', last('mark').d.v === false && (await p.locator('.wn-sum b').allInnerTexts()).join() === '0,2,1');
  await p.click('.wn-sum [data-v=paid]'); await p.waitForTimeout(200); check('סינון', await p.locator('.wn-c').count() === 1); await p.click('.wn-sum [data-v=paid]');
  await p.click('.wn-c >> nth=0 >> [data-a=wnEd]'); await p.fill('#dlg [name=amt]', '30'); await p.click('#dlg form .btn >> nth=0'); await p.waitForTimeout(400); check('עריכת סכום', /30 ₪/.test(await txt(p, '.wn-c >> nth=0')) && last('save').d.name === 'שרה ישראלי');
  await p.click('[data-a=wnSt]'); await p.click('#dlg [value=w2]'); await p.waitForTimeout(300); check('בחירת עובד', last('staff').d.uid === 'w2' && last('staff').d.v === true); await p.click('#dlg [data-a=closeDlg]');
  // שבועות קודמים: הפרשה קובעת את השבוע גם כשההודעה עלתה ביום ראשון שאחריו
  S.imp = [{ itm: 'it1', at: Date.parse('2026-12-27T10:00:00Z'), pr: await p.evaluate(() => prOfDate('2026-12-26')), fam: 'גולד' }]; await p.evaluate(() => { FBL.cache = [{ id: 'g1', at: Date.parse('2026-12-23T10:00:00Z'), f: { name: 'חנה גולד', phone: '050-0000009', amt: 44, dt: '2026-12-23' } }]; window.fbLoad = fbLoad = async () => 0; __wnr.L = null; __wnr.at = 0; rerender(); }); await p.waitForTimeout(900);
  check('הכנסת שבועות קודמים: שבוע נכון ופרטים מהדף', last('imp') && last('imp').d.L[0].wk === '2026-12-20' && +last('imp').d.L[0].amt === 44, last('imp'));
  // מתוך "זוכה השבוע"
  await p.evaluate(() => { FBL.cache = []; FBL.pend = [{ id: 'pg1', st: 'ok', ts: Date.now(), f: { name: 'מרים שטרן', phone: '050-0000003', amt: '61.40', inv: '55' } }]; go('yl', 'w'); }); await p.waitForTimeout(600); await p.click('[data-a=ylWDraw]'); await p.waitForTimeout(600);
  check('הגרלה לבד לא מוסיפה למעקב', !S.L.some((x) => x.fid === 'pg1') && await p.locator('[data-a=ylWAdd]').count() === 1); await p.locator('#wnBox').scrollIntoViewIfNeeded(); await shot(p, '2-draw');
  await p.click('[data-a=ylSend]'); await p.waitForTimeout(300); await p.click('#dlg [data-a=ylCOk]'); await p.waitForTimeout(900); const sv = last('save').d; check('שליחה לקו מוסיפה למעקב עם כל הפרטים', sv.fid === 'pg1' && sv.fam === 'שטרן' && sv.amt === '61.4' + '0' && /^\d{4}-/.test(sv.wk) && !!sv.pr, sv);
  await p.evaluate(() => go('yl')); await p.waitForTimeout(500); check('כניסה מ"שלוחות הקו"', await p.locator('[data-a=wnGo]').count() === 1); check('בלי שגיאות (מנהל)', p.__errors.length === 0, p.__errors); await p.context().close();
  seed(); const e = await open('w1'); await e.waitForTimeout(700); check('עובד שנבחר: כפתור בבית', await e.locator('[data-a=wnGo]').count() === 1); await e.click('[data-a=wnGo]'); await e.waitForTimeout(700);
  check('עובד: מסמן, בלי עריכה, הגדרות וביטול של אחרים', await e.locator('[data-a=wnMk]').count() === 3 && await e.locator('[data-a=wnEd],[data-a=wnSt],[data-a=wnUn]').count() === 0); await shot(e, '3-staff'); check('בלי שגיאות (עובד)', e.__errors.length === 0, e.__errors); await e.context().close();
  const n = await open('w2'); await n.waitForTimeout(600); check('עובד שלא נבחר: אין כפתור', await n.locator('[data-a=wnGo]').count() === 0); await n.evaluate(() => go('wnr')); await n.waitForTimeout(500); check('ואין כניסה', /אין לך גישה/.test(await txt(n)) && !S.calls.some((c) => c.who === 'w2' && c.d.op === 'list'));
  await b.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
