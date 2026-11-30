'use strict';
// בקשות מנהלים לעדכון האפליקציה, שלבים 0-1 (29.11.2026, secretary.js): בחלון "המזכירה שואלת לגבי מייל" –
//  - השורה "השולח זוהה כ: …" (secMail get עם who:true). שרת ישן (בלי who) – בלי השורה.
//  - הכפתור "העבר לבקשות לעדכון האפליקציה": אישור ← secMail toReq עם מזהה המייל ← ההתראה מסומנת כטופלה. not-mgr – הסיבה מוצגת. bad-op – הכפתור נעלם.
//  - בלי גלילה לרוחב (360px), מטרות לחיצה 44px, בלי שגיאות JS. רשת מדומה (בלי שרת), כמו ui-sec-th.js.
// שימוש: node ui-sec-mrq-btn.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const MID = 'g' + '8'.repeat(40);
const now = H.T0;
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e && !e.hidden ? e.innerText : ''; }, sel);

async function open(browser, www, S) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const bodies = [], errs = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', types: { mq: 'שאלה' }, unseen: 0, nt: { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} } };
  const wc = { ok: true, connected: false, num: '', link: '', stop: { on: false, auto: false, why: '', at: 0, by: '' }, ack: { on: false, text: '' }, open: { on: false, text: '' }, ackH: { f: '08:00', t: '18:00' }, hour: 30, myNum: '', myReq: '', tpls: [], appr: [] };
  const boxes = [{ id: 'gm0123456789abcdef', addr: 'office@a-business.example', st: 'ok', clean: false, at: now }];
  const mail = { id: MID, from: 'a025798781@gmail.com', name: 'מנהל', subj: 'הדפסה A3', snip: 'האם ניתן להוסיף הדפסה בגודל A3 לפריטים, ומה המחיר/התנאים לכך?', t: now - 3600e3, st: 'new', flags: [], box: boxes[0].id, draft: null };
  const notes = [{ id: 'n1', k: 'rem', typ: 'mq', title: 'המזכירה שואלת לגבי מייל', body: 'שאלה לגבי המייל מ-a025798781@gmail.com: מה לענות?', mail: MID, at: now - 4e5, t: now - 4e5, seen: true, st: 'open', rep: 0, n: 1 }];
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  const bad = (route, reason, message) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: message || 'x', details: { reason } } }) });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [] });
    if (n === 'secNotes') return ok(body.op === 'list' ? { ok: true, notes, unseen: 0, types: st.types } : { ok: true });
    if (n === 'secWaCfg') return ok(wc);
    if (n === 'secLearn') return ok({ ok: true, open: [], did: [], hold: [], items: [], rules: [] });
    if (n === 'secMail') {
      const op = body.op || '';
      if (op === 'list') return ok({ ok: true, mails: [mail], boxes, max: 2, cleanN: 0 });
      if (op === 'get') return ok(Object.assign({ ok: true, mail: Object.assign({}, mail, { text: mail.snip, files: [], rto: '' }), draft: null, th: null }, !S.old && body.who === true ? { who: S.who || { role: 'admin', why: 'other', txt: 'מנהל בעסק אחר באפליקציה: דפוס אחר' } } : {}));
      if (op === 'toReq') {
        if (S.old) return bad(route, 'bad-op', 'פעולה לא מוכרת');
        if (S.notMgr) return bad(route, 'not-mgr', 'השולח לא מזוהה כמנהל: הכתובת לא רשומה בכרטיס מנהל או עובד');
        return ok({ ok: true, id: 'm' + 'a'.repeat(32), sent: false });
      }
      return ok({ ok: true });
    }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  return { ctx, page, bodies, errs };
}
const all = (bodies, f) => bodies.filter((b) => b[0] === 'secMail' && f(b[1]));
const goNotes = async (page) => { await page.evaluate(() => { if (document.getElementById('dlg').open) closeDlg(); go('sec'); }); await H.settle(page, 700); await page.click('#secTabs [data-v=notes]'); await H.settle(page, 700); };
const openNote = async (page) => { await page.click('[data-a=secNOpen][data-id=n1]'); await H.settle(page, 900); };

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  // ---- שרת חדש: שורת הזיהוי, הכפתור, אישור ו-toReq ----
  {
    const S = {};
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    const w = await txt(page, '#secNMlWho');
    check('שורת "השולח זוהה כ" עם התפקיד והסיבה', /השולח זוהה כ: מנהל \(מנהל בעסק אחר באפליקציה: דפוס אחר\)/.test(w), w);
    check('get נשלח עם who:true ומזהה המייל', !!all(bodies, (b) => b.op === 'get' && b.id === MID && b.who === true).length);
    check('הכפתור "העבר לבקשות לעדכון האפליקציה" מוצג (גם אחרי ש"תטפלי בזה" בנה מחדש את הכרטיס)', !!(await page.$('#secNMl [data-a=secNMlReq]')) && /העבר לבקשות לעדכון האפליקציה/.test(await txt(page, '#secNMl')));
    check('הכפתורים הקיימים נשארו ("הכנת תשובה", "לא לענות")', !!(await page.$('[data-a=secNMlGo]')) && !!(await page.$('#secNMl [data-a=secNMlNo]')));
    check('מטרות לחיצה 44px', (await small(page, '#dlg button')).length === 0, await small(page, '#dlg button'));
    check('בלי גלילה לרוחב', await noHs(page));
    if (shots) await page.screenshot({ path: path.join(shots, 'mrq-btn-360.png'), fullPage: true });
    await page.click('#secNMl [data-a=secNMlReq]'); await H.settle(page, 400);
    const q = await txt(page, '#dlg');
    check('חלון אישור לפני ההעברה, ושום בקשה עוד לא נשלחה', /להעביר את המייל לבקשות לעדכון האפליקציה/.test(q) && /לא תישלח הודעה לשולח/.test(q) && !all(bodies, (b) => b.op === 'toReq').length, q);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 900);
    check('אחרי אישור: toReq עם מזהה המייל', !!all(bodies, (b) => b.op === 'toReq' && b.id === MID).length);
    check('ההתראה מסומנת כטופלה (secNotes done)', bodies.some((b) => b[0] === 'secNotes' && b[1].op === 'done' && b[1].id === 'n1'));
    check('החלון נסגר', await page.evaluate(() => !document.getElementById('dlg').open));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- not-mgr: הסיבה מוצגת ----
  {
    const S = { notMgr: true, who: { role: null, why: 'none', txt: 'הכתובת לא רשומה בכרטיס מנהל או עובד' } };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    check('לא מזוהה: השורה מראה "לא מזוהה" והסיבה', /השולח זוהה כ: לא מזוהה \(הכתובת לא רשומה בכרטיס מנהל או עובד\)/.test(await txt(page, '#secNMlWho')));
    await page.click('#secNMl [data-a=secNMlReq]'); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 800);
    const why = await txt(page, '#secNMlRqWhy');
    check('not-mgr: חלון "לא הועבר" עם הסיבה מהשרת', /לא מזוהה כמנהל/.test(why) && /לא רשומה/.test(why), why);
    check('not-mgr: ההתראה לא סומנה כטופלה', !bodies.some((b) => b[0] === 'secNotes' && b[1].op === 'done'));
    check('not-mgr: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- שרת ישן: בלי שורה; bad-op מסתיר את הכפתור ----
  {
    const S = { old: true };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    check('שרת ישן: בלי שורת "השולח זוהה כ"', !(await txt(page, '#secNMlWho')));
    await page.click('#secNMl [data-a=secNMlReq]'); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 800);
    check('שרת ישן: toReq נשלח פעם אחת ונדחה (bad-op)', all(bodies, (b) => b.op === 'toReq').length === 1);
    await goNotes(page); await openNote(page);
    check('שרת ישן: אחרי bad-op הכפתור לא מוצג, "הכנת תשובה" נשארת', !(await page.$('[data-a=secNMlReq]')) && !!(await page.$('[data-a=secNMlGo]')));
    check('שרת ישן: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
