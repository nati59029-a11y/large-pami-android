'use strict';
// "תטפלי בזה" באפליקציה (29.11.2026, שלב 4, sec-th.js). רשת מדומה (בלי שרת), כמו ui-sec-11.js. נבדק ברוחב 360px:
//  - שרת ישן (אין th ב-get / bad-op): הכפתור לא מוצג, "הכנת תשובה" נשארת, בלי קריאות th*.
//  - חלון ההתראה: הכפתור, הצגת התוכנית (צעדים, סוג מסמך, סכום, לקוח ואיך זוהה, אזהרה), עריכה, שאלה ותשובה, "לבצע" באישור + תוצאה, "לא לטפל".
//  - מסך המייל: הכרטיס, תוכנית קיימת, bad-op בלחיצה → הכרטיס נעלם.
//  - בלי גלילה לרוחב, מטרות לחיצה 44px, בלי שגיאות JS. צילום אחד (רק אם ניתנה תיקייה).
// שימוש: node ui-sec-th.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const MID = 'g' + '7'.repeat(40);
const now = H.T0;
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
const mkTh = (o) => Object.assign({ id: MID, st: 'plan', ver: 1, note: 'לטפל במייל לפי הבקשה של הלקוח', q: '', qa: [], cust: '', custN: '', idBy: '', cands: [], to: ['dana@firm.example'], warn: ['method-other'], miss: [], pick: { t: 'ir' }, facts: {}, doc: '', hist: [], at: now, upd: now,
  steps: [{ k: 'cust', a: { card: { bn: 'דנה שיווק בע"מ', vat: '515151515', phone: '0501234567', mail: 'dana@firm.example' } }, st: 'new' },
    { k: 'doc', a: { t: 'ir', vm: 'inc', lines: [{ n: 'תשלום לפי פנייה במייל', q: 1, p: 1170 }], pay: { method: 'other' } }, st: 'new' },
    { k: 'send', a: { to: 'dana@firm.example' }, st: 'new' }, { k: 'done', a: {}, st: 'new' }] }, o || {});

async function open(browser, www, S) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const bodies = [], errs = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', types: { mq: 'שאלה' }, unseen: 0, nt: { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} } };
  const wc = { ok: true, connected: false, num: '', link: '', stop: { on: false, auto: false, why: '', at: 0, by: '' }, ack: { on: false, text: '' }, open: { on: false, text: '' }, ackH: { f: '08:00', t: '18:00' }, hour: 30, myNum: '', myReq: '', tpls: [], appr: [] };
  const boxes = [{ id: 'gm0123456789abcdef', addr: 'office@a-business.example', st: 'ok', clean: false, at: now }];
  const mail = { id: MID, from: 'dana@firm.example', name: 'דנה', subj: 'העברה', snip: 'עשיתי העברה של 1,170 ₪, לשלוח קבלה?', t: now - 3600e3, st: 'new', flags: [], box: boxes[0].id, draft: null };
  const notes = [{ id: 'n1', k: 'rem', typ: 'mq', title: 'המזכירה שואלת לגבי מייל', body: 'שאלה לגבי המייל מ-dana@firm.example: לשלוח קבלה?', mail: MID, at: now - 4e5, t: now - 4e5, seen: true, st: 'open', rep: 0, n: 1 }];
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  page.on('pageerror', (e) => errs.push(String(e && e.message || e)));
  const bad = (route, reason) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'x', details: { reason } } }) });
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
      if (op === 'repGet') return ok({ ok: true, auto: true, cap: 100, drafts: 0, sent: 0, autoDay: 100, held: null });
      if (op === 'get') return ok(Object.assign({ ok: true, mail: Object.assign({}, mail, { text: mail.snip, files: [], rto: '' }), draft: null }, S.old ? {} : { th: S.th || null }));
      if (/^th/.test(op)) {
        if (S.old || S.badOp) return bad(route, 'bad-op');
        if (op === 'thPlan') { S.th = S.askFirst ? mkTh({ st: 'ask', q: 'מצאתי שני לקוחות בשם דנה. לאיזה להפיק?', steps: [{ k: 'askMgr', a: { text: 'x' }, st: 'new' }], cands: [{ id: 'c1', name: 'דנה כהן', bn: '' }], warn: [], miss: [] }) : mkTh(); return ok({ ok: true, th: S.th }); }
        if (op === 'thAns') { if (body.ver !== S.th.ver) return bad(route, 'plan-stale'); S.th = mkTh({ ver: 2, qa: [{ q: 'q', a: body.a, at: now }] }); return ok({ ok: true, th: S.th }); }
        if (op === 'thEdit') { if (body.ver !== S.th.ver) return bad(route, 'plan-stale'); S.th = mkTh({ ver: S.th.ver + 1, warn: [], steps: body.steps.map((s) => ({ k: s.k, a: s.a, st: 'new' })) }); return ok({ ok: true, th: S.th }); }
        if (op === 'thGo') { S.th = mkTh({ st: 'done', ver: S.th.ver, warn: [], steps: S.th.steps.map((s) => Object.assign({}, s, { st: 'ok', res: s.k === 'doc' ? { id: 'd1', no: 1042, t: 'ir', draft: false } : s.k === 'send' ? { to: 'dana@firm.example', sent: true } : {} })) }); return ok({ ok: true, th: S.th }); }
        if (op === 'thNo') { S.th = null; return ok({ ok: true, th: mkTh({ st: 'no' }) }); }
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
  // ---- שרת ישן ----
  {
    const S = { old: true };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    check('שרת ישן: "הכנת תשובה" קיימת, בלי "תטפלי בזה"', !!(await page.$('[data-a=secNMlGo]')) && !(await page.$('[data-a=secThAsk]')));
    check('שרת ישן: אין קריאות th*', !all(bodies, (b) => /^th/.test(b.op || '')).length);
    await page.evaluate(() => closeDlg());
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 600);
    check('שרת ישן: במסך המייל אין כרטיס "תטפלי בזה"', !(await page.$('#secThBox')) && !!(await page.$('[data-a=secMlDraft]')));
    check('שרת ישן: בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- חלון ההתראה ----
  {
    const S = {};
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    check('שרת חדש: הכפתור "תטפלי בזה" מוצג ליד "הכנת תשובה"', !!(await page.$('[data-a=secThAsk]')) && !!(await page.$('[data-a=secNMlGo]')));
    await page.click('[data-a=secThAsk]'); await H.settle(page, 700);
    const p1 = await txt(page, '#secThBox');
    check('הצגת תוכנית: לקוח חדש + ח"פ', /לפתוח לקוח חדש/.test(p1) && /515151515/.test(p1), p1.slice(0, 160));
    check('הצגת תוכנית: סוג מסמך, סכום ואמצעי תשלום', /חשבונית מס קבלה/.test(p1) && /1,170/.test(p1) && /אחר/.test(p1), p1);
    check('הצגת תוכנית: שליחה לכתובת, וסימון כטופל', /לשלוח את המסמך אל dana@firm.example/.test(p1) && /לסמן את המייל כטופל/.test(p1));
    check('אזהרה: אמצעי תשלום לא זוהה', /אמצעי התשלום לא זוהה/.test(p1));
    check('thPlan נשלח עם הנחיה ברירת מחדל ומזהה המייל', !!all(bodies, (b) => b.op === 'thPlan' && b.id === MID && /לטפל/.test(b.note)).length);
    check('כפתורי "לבצע", "עריכה", "לא לטפל" קיימים', !!(await page.$('#secThBox [data-a=secThGo]')) && !!(await page.$('#secThBox [data-a=secThEd]')) && !!(await page.$('#secThBox [data-a=secThNo]')));
    check('מטרות לחיצה 44px', (await small(page, '#dlg button')).length === 0, await small(page, '#dlg button'));
    check('בלי גלילה לרוחב', await noHs(page));
    if (shots) await page.screenshot({ path: path.join(shots, 'th-plan-360.png'), fullPage: true });
    // עריכה
    await page.click('#secThBox [data-a=secThEd]'); await H.settle(page, 300);
    check('עריכה: שדות הלקוח והסכום מוצגים', !!(await page.$('#secThBox [data-i="0"][data-f=phone]')) && !!(await page.$('#secThBox [data-i="1"][data-f=p0]')) && !!(await page.$('#secThBox [data-i="1"][data-f=t]')));
    check('עריכה: מטרות לחיצה 44px', (await small(page, '#dlg input, #dlg select, #dlg button')).length === 0, await small(page, '#dlg input, #dlg select, #dlg button'));
    await page.fill('#secThBox [data-i="0"][data-f=phone]', '0521112222'); await page.fill('#secThBox [data-i="1"][data-f=p0]', '1000'); await page.selectOption('#secThBox [data-i="1"][data-f=m]', 'transfer');
    await page.click('#secThBox [data-a=secThSave]'); await H.settle(page, 600);
    const ed = all(bodies, (b) => b.op === 'thEdit').pop();
    check('שמירת עריכה: thEdit עם ver, טלפון, מחיר ואמצעי תשלום', !!ed && ed[1].ver === 1 && ed[1].steps[0].a.card.phone === '0521112222' && ed[1].steps[1].a.lines[0].p === 1000 && ed[1].steps[1].a.pay.method === 'transfer', ed && JSON.stringify(ed[1].steps[1]));
    const p2 = await txt(page, '#secThBox');
    check('אחרי עריכה: התוכנית מוצגת מחדש (בלי האזהרה)', /1,000/.test(p2) && !/אמצעי התשלום לא זוהה/.test(p2), p2.slice(0, 200));
    // ביצוע
    await page.click('#secThBox [data-a=secThGo]'); await H.settle(page, 400);
    check('"לבצע": חלון אישור עם סכום ונמען', /לבצע עכשיו/.test(await txt(page, '#dlg')) && /1,000/.test(await txt(page, '#dlg')) && !all(bodies, (b) => b.op === 'thGo').length);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 900);
    const go = all(bodies, (b) => b.op === 'thGo').pop();
    check('אחרי אישור: thGo עם ver ו-sid', !!go && go[1].ver === 2 && /^[A-Za-z0-9_-]{8,64}$/.test(go[1].sid), go && go[1]);
    const p3 = await txt(page, '#dlg');
    check('תוצאה: מספר מסמך ו"נשלח"', /מסמך מספר 1042/.test(p3) && /נשלח/.test(p3) && /הטיפול הסתיים/.test(p3), p3.slice(0, 300));
    await page.click('#dlg [data-a=secThClose]'); await H.settle(page, 500);
    check('סגירה: ההתראה סומנה כטופלה', !!all(bodies, () => true).length && bodies.some((b) => b[0] === 'secNotes' && b[1].op === 'done' && b[1].id === 'n1'));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- שאלה + לא לטפל ----
  {
    const S = { askFirst: true };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    await page.fill('#secNMlT', 'הלקוח שילם, תפיקי קבלה'); await page.click('[data-a=secThAsk]'); await H.settle(page, 700);
    check('thPlan נשלח עם ההנחיה שהוקלדה', !!all(bodies, (b) => b.op === 'thPlan' && b.note === 'הלקוח שילם, תפיקי קבלה').length);
    const q = await txt(page, '#secThBox');
    check('שאלת המזכירה מוצגת עם שדה תשובה, בלי "לבצע"', /המזכירה שואלת/.test(q) && /שני לקוחות/.test(q) && !!(await page.$('#secThAns')) && !(await page.$('#secThBox [data-a=secThGo]')), q);
    check('מטרות לחיצה 44px (שאלה)', (await small(page, '#secThBox button, #secThBox textarea')).length === 0, await page.evaluate(() => [...document.querySelectorAll('#secThBox button,#secThBox textarea')].map((e) => e.tagName + e.className + Math.round(e.getBoundingClientRect().height))));
    await page.click('#secThBox [data-a=secThCand]'); await H.settle(page, 100);
    check('לחיצה על לקוח מועמד ממלאת את התשובה', (await page.inputValue('#secThAns')) === 'דנה כהן');
    await page.click('#secThBox [data-a=secThAns]'); await H.settle(page, 700);
    check('thAns נשלח עם התשובה וה-ver', !!all(bodies, (b) => b.op === 'thAns' && b.a === 'דנה כהן' && b.ver === 1).length);
    check('אחרי התשובה: תוכנית חדשה (ver 2) עם "לבצע"', !!(await page.$('#secThBox [data-a=secThGo]')) && /לפתוח לקוח חדש/.test(await txt(page, '#secThBox')));
    await page.click('#secThBox [data-a=secThNo]'); await H.settle(page, 300);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
    check('"לא לטפל": thNo נשלח והחלון נסגר', !!all(bodies, (b) => b.op === 'thNo').length && !(await page.evaluate(() => document.getElementById('dlg').open)));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- מסך המייל ----
  {
    const S = {};
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await page.evaluate(() => go('sec')); await H.settle(page, 700);
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 700);
    check('מסך המייל: כרטיס "תטפלי בזה" לצד הפעולות הקיימות', !!(await page.$('[data-a=secThCard]')) && !!(await page.$('[data-a=secMlDraft]')));
    await page.fill('#secThNote', 'תפיקי קבלה'); await page.click('[data-a=secThCard]'); await H.settle(page, 800);
    check('מסך המייל: thPlan עם ההנחיה, והתוכנית מוצגת', !!all(bodies, (b) => b.op === 'thPlan' && b.note === 'תפיקי קבלה').length && /לפתוח לקוח חדש/.test(await txt(page, '#secThBox')));
    check('מסך המייל: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#secThBox button')).length === 0 && await noHs(page), await small(page, '#secThBox button'));
    await page.click('#secThBox [data-a=secThNo]'); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 700);
    check('מסך המייל: אחרי "לא לטפל" חוזר הכפתור הראשוני', !!(await page.$('[data-a=secThCard]')) && !(await page.$('#secThBox [data-a=secThGo]')));
    S.badOp = true; await page.click('[data-a=secThCard]'); await H.settle(page, 700);
    check('מסך המייל: bad-op בלחיצה – הכרטיס נעלם וההתנהגות הקיימת נשארת', !(await page.$('#secThBox')) && !!(await page.$('[data-a=secMlDraft]')));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
