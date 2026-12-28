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
  const notes = [{ id: 'n1', k: 'rem', typ: 'mq', title: 'המזכירה שואלת לגבי מייל', body: 'שאלה לגבי המייל מ-dana@firm.example: לשלוח קבלה?', mail: MID, at: now - 4e5, t: now - 4e5, seen: true, st: 'open', rep: 0, n: 1 },
    { id: 'n2', k: 'wa', typ: 'wa', title: 'המזכירה טיפלה לבד לפי כלל', body: 'הופקה חשבונית מס קבלה #1043 ללקוח דנה כהן על ₪1,170. אפשר לבטל את הכלל.', crule: 'c1', at: now - 3e5, t: now - 3e5, seen: true, st: 'open', rep: 0, n: 1 },
    { id: 'n3', k: 'wa', typ: 'wa', title: 'המזכירה לא הצליחה לטפל לבד', body: 'לא בוצע לבד: מצב חיסכון.', cmail: MID, at: now - 2e5, t: now - 2e5, seen: true, st: 'open', rep: 0, n: 1 }];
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
      if (op === 'get') return ok(Object.assign({ ok: true, mail: Object.assign({}, mail, { text: mail.snip, files: [], rto: '' }), draft: S.draft || null }, S.old ? {} : { th: S.th || null }));
      if (/^crule/.test(op)) {
        if (S.old || S.badOp) return bad(route, 'bad-op');
        if (op === 'cruleSet') { if (!body.line) return bad(route, 'bad-line'); S.rule = { id: body.cust, cust: body.cust, custN: 'דנה כהן', mails: ['dana@firm.example'], t: body.t, line: body.line, mode: body.mode, on: true, n: 0 }; return ok({ ok: true, rule: S.rule }); }
        if (op === 'cruleOff') { if (S.rule) S.rule.on = false; return ok({ ok: true, rule: S.rule || {} }); }
        if (op === 'cruleList') return ok({ ok: true, rules: S.rule ? [S.rule] : [] });
      }
      if (op === 'refine') return ok({ ok: true, draft: S.draft });
      if (/^th/.test(op)) {
        if (S.old || S.badOp) return bad(route, 'bad-op');
        if (op === 'thPlan') { S.th = S.askFirst ? mkTh({ st: 'ask', q: 'מצאתי שני לקוחות בשם דנה. לאיזה להפיק?', steps: [{ k: 'askMgr', a: { text: 'x' }, st: 'new' }], cands: [{ id: 'c1', name: 'דנה כהן', bn: '' }], warn: [], miss: [] }) : S.plan || mkTh(); return ok({ ok: true, th: S.th }); }
        if (op === 'thAns') { if (body.ver !== S.th.ver) return bad(route, 'plan-stale'); S.th = mkTh({ ver: 2, qa: [{ q: 'q', a: body.a, at: now }] }); return ok({ ok: true, th: S.th }); }
        if (op === 'thEdit') { if (body.ver !== S.th.ver) return bad(route, 'plan-stale'); S.th = mkTh({ ver: S.th.ver + 1, warn: [], steps: body.steps.map((s) => ({ k: s.k, a: s.a, st: 'new' })) }); return ok({ ok: true, th: S.th }); }
        if (op === 'thGo') { S.th = mkTh({ st: 'done', ver: S.th.ver, cust: 'c1', custN: 'דנה כהן', warn: [], steps: S.th.steps.map((s) => Object.assign({}, s, { st: 'ok', res: s.k === 'doc' ? { id: 'd1', no: 1042, t: 'ir', draft: false } : s.k === 'send' ? { to: 'dana@firm.example', sent: true } : {} })) }); return ok({ ok: true, th: S.th }); }
        if (op === 'thNo') { S.th = null; return ok({ ok: true, th: mkTh({ st: 'no' }) }); }
        if (op === 'thRef') { if (body.ver !== S.th.ver) return bad(route, 'plan-stale'); S.th = mkTh({ ver: S.th.ver + 1, cust: 'c1', custN: 'אמשינאוו', idBy: 'name', warn: [], qa: (S.th.qa || []).concat([{ q: 'דיוק', a: body.a, at: now, r: true }]), steps: S.th.steps.filter((x) => x.k !== 'cust') }); return ok({ ok: true, th: S.th, chg: ['הלקוח: אמשינאוו'] }); }
        if (op === 'thCust') return ok({ ok: true, cands: /אמש/.test(body.q) ? [{ id: 'c9', name: 'אמשינאוו בע"מ', bn: '' }] : [] });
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
  // ---- 23.12.2026: תשובה שמקלידים למזכירה לא נמחקת כשהמסך מתרענן ברקע ----
  {
    const S = { th: mkTh({ st: 'ask', q: 'על איזה סכום?', steps: [], warn: [] }) };
    const { ctx, page, errs } = await open(browser, www, S);
    await page.evaluate(() => go('sec')); await H.settle(page, 700);
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 900);
    await page.focus('#secThAns'); await page.keyboard.type('תבדקי במיילים');
    const g = () => page.evaluate(() => { const e = document.getElementById('secThAns'); return e && [Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').get.call(e), document.activeElement === e]; });
    await page.evaluate(() => rerender()); await H.settle(page, 200);
    const a = await g();
    check('מסך המייל: רענון ברקע לא מוחק את התשובה שמקלידים', !!a && a[0] === 'תבדקי במיילים' && a[1], a);
    await page.evaluate(() => document.activeElement.blur()); await page.evaluate(() => rerender()); await H.settle(page, 200);
    const b = await g();
    check('מסך המייל: גם אחרי שהמקלדת נסגרה', !!b && b[0] === 'תבדקי במיילים', b);
    await page.click('[data-a=secThAns]'); await H.settle(page, 500);
    check('מסך המייל: התשובה נשלחה כמו שנכתבה', S.th.ver === 2 && S.th.qa[0].a === 'תבדקי במיילים');
    check('מסך המייל: בלי שגיאות JS', !errs.length, errs);
    await ctx.close();
  }
  // ---- 23.12.2026: בקשת קבלה – "תטפלי בזה" הוא הכפתור הראשי, גם ליד תשובה מוכנה ----
  for (const dreq of ['rc', '']) {
    const S = { draft: { id: MID, to: 'dana@firm.example', text: 'פנייתכם התקבלה.', st: 'pend', flags: [], why: [], ask: dreq ? 'הפונה מבקש קבלה. להכין אותה לאישורך? לחצו "תטפלי בזה"' : '', dreq } };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    const n = dreq ? 'בקשת קבלה: ' : 'מייל רגיל: ';
    const look = () => page.evaluate(() => { const g = (a) => { const e = document.querySelector('#secNMl [data-a=' + a + ']'); return e ? { t: e.innerText, sec: e.classList.contains('g'), y: e.getBoundingClientRect().top } : null; }; return { th: g('secThAsk'), go: g('secNMlGo'), send: g('secNMlSend') }; });
    const okBtn = (v, o) => !!(v && o) && (dreq ? !v.sec && o.sec && v.y < o.y && /קבלה/.test(v.t) : v.sec && !o.sec && v.t === 'תטפלי בזה');
    await goNotes(page); await openNote(page);
    let v = await look(); check(n + 'הכפתור בחלון הפתיחה', okBtn(v.th, v.go), v);
    await page.fill('#secNMlT', 'תעני בנימוס'); await page.click('[data-a=secNMlGo]'); await H.settle(page, 700);
    v = await look(); check(n + 'הכפתור ליד התשובה המוכנה', okBtn(v.th, v.send), v);
    check(n + 'בלי גלילה לרוחב, כפתורים 44px', (await noHs(page)) && (await small(page, '#secNMl button')).length === 0);
    if (dreq && shots) await page.screenshot({ path: path.join(shots, 'draft-receipt.png') });
    await page.click('[data-a=secNMlRe]'); v = await look(); check(n + 'אחרי "לנסח אחרת"', okBtn(v.th, v.go), v);
    await page.fill('#secNMlT', 'x'); await page.click('[data-a=secNMlGo]'); await H.settle(page, 700);
    await page.click('[data-a=secThAsk]'); await H.settle(page, 700);
    const pl = all(bodies, (b) => b.op === 'thPlan');
    check(n + 'לחיצה – תוכנית אחת, בלי ביצוע ובלי שליחה', pl.length === 1 && (dreq ? /מבקש קבלה/ : /^לטפל במייל/).test(pl[0][1].note) && !all(bodies, (b) => b.op === 'thGo').length && !bodies.some((b) => b[0] === 'secMailSend') && !!(await page.$('#secThBox')), pl);
    check(n + 'בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- כמה קבלות ממייל אחד (28.12.2026) ----
  {
    const rc = (amt, d) => ({ k: 'doc', a: { t: 'rc', amt, vm: 'inc', d, pay: { method: 'transfer' } }, st: 'new' });
    const S = { plan: mkTh({ warn: ['rc-only'], pick: { t: 'rc' }, steps: [mkTh().steps[0], rc(35614.5, '2026-05-10'), rc(1831.67, '2026-06-08'), rc(17000, '2026-09-29'), rc(20272, '2026-10-09'), rc(12936.38, '2026-11-01'), { k: 'send', a: { to: 'dana@firm.example' }, st: 'new' }, { k: 'done', a: {}, st: 'new' }] }) };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page); await page.click('[data-a=secThAsk]'); await H.settle(page, 700);
    const p = await txt(page, '#secThBox');
    check('כמה קבלות: 5 שורות, תאריך לכל אחת, סך הכל, ומייל אחד', (p.match(/להפיק קבלה על/g) || []).length === 5 && /תשלום מיום 10\/05\/2026/.test(p) && /5 קבלות נפרדות/.test(p) && /87,654\.55/.test(p) && /כל 5 הקבלות במייל אחד/.test(p), p.slice(0, 500));
    check('כמה קבלות: בלי גלילה לרוחב', await noHs(page));
    if (shots) await page.screenshot({ path: path.join(shots, 'th-multi-360.png'), fullPage: true });
    await page.click('#secThBox [data-a=secThEd]'); await H.settle(page, 300);
    check('כמה קבלות, עריכה: 44px ובלי גלילה לרוחב', (await small(page, '#dlg input:not([type=checkbox]), #dlg select, #dlg button')).length === 0 && await noHs(page));
    await page.check('#secThBox [data-i="1"][data-rm]'); await page.fill('#secThCq', 'אמש'); await page.click('#secThBox [data-a=secThCs]'); await H.settle(page, 400); await page.selectOption('#secThBox [data-f=cust]', '');
    check('כמה קבלות, עריכה: סימון ההסרה נשמר אחרי חיפוש לקוח', await page.isChecked('#secThBox [data-i="1"][data-rm]')); await page.fill('#secThBox [data-i="2"][data-f=amt]', '1800'); await page.fill('#secThBox [data-i="2"][data-f=d]', '2026-06-09');
    await page.click('#secThBox [data-a=secThSave]'); await H.settle(page, 600);
    const e = all(bodies, (b) => b.op === 'thEdit').pop()[1].steps.filter((s) => s.k === 'doc');
    check('כמה קבלות, עריכה: הסרה, סכום ותאריך נשלחים; השאר לא השתנה', e.length === 4 && e[0].a.amt === 1800 && e[0].a.d === '2026-06-09' && e[1].a.amt === 17000 && e[1].a.d === '2026-09-29' && e.every((s) => s.a.t === 'rc' && s.a.pay.method === 'transfer'), e);
    await page.click('#secThBox [data-a=secThGo]'); await H.settle(page, 300);
    check('כמה קבלות: האישור מציג כמות וסכום כולל', /יופקו 4 קבלות נפרדות, סך הכל ₪52,008\.38/.test(await txt(page, '#dlg')), await txt(page, '#dlg'));
    check('כמה קבלות: בלי שגיאות JS', errs.length === 0, errs);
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
  // ---- 1.12.2026: "לדייק" את התוכנית, חיפוש לקוח קיים בעריכה, "על שם" ----
  {
    const S = {};
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    await page.click('[data-a=secThAsk]'); await H.settle(page, 700);
    check('לדייק: שדה וכפתור מוצגים בתוכנית', !!(await page.$('#secThBox #secThRef')) && !!(await page.$('#secThBox [data-a=secThRefGo]')));
    await page.click('#secThBox [data-a=secThRefGo]'); await H.settle(page, 300);
    check('לדייק בלי טקסט – לא נשלח', !all(bodies, (b) => b.op === 'thRef').length);
    await page.fill('#secThRef', 'הלקוח הוא אמשינאוו'); await page.click('#secThBox [data-a=secThRefGo]'); await H.settle(page, 700);
    const rf = all(bodies, (b) => b.op === 'thRef').pop();
    check('לדייק: thRef עם ver והטקסט', !!rf && rf[1].ver === 1 && rf[1].a === 'הלקוח הוא אמשינאוו', rf && rf[1]);
    const t1 = await txt(page, '#secThBox');
    check('אחרי דיוק: הלקוח הקיים ואיך זוהה, הדיוק ברשימה, בלי פתיחת לקוח', /לקוח קיים: אמשינאוו/.test(t1) && /לפי השם שציינת/.test(t1) && /הדיוקים שלך \(1\)/.test(t1) && !/לפתוח לקוח חדש/.test(t1), t1.slice(0, 300));
    await page.fill('#secThRef', 'שורה: ייעוץ'); await page.click('#secThBox [data-a=secThRefGo]'); await H.settle(page, 700);
    check('דיוק שני: שני הדיוקים מוצגים', /הדיוקים שלך \(2\)/.test(await txt(page, '#secThBox')));
    check('לדייק: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#secThBox button, #secThBox textarea')).length === 0 && await noHs(page), await small(page, '#secThBox button, #secThBox textarea'));
    if (shots) await page.screenshot({ path: path.join(shots, 'th-refine-360.png'), fullPage: true });
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const S = {};
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    await page.click('[data-a=secThAsk]'); await H.settle(page, 700);
    await page.click('#secThBox [data-a=secThEd]'); await H.settle(page, 300);
    check('עריכה: בחירת לקוח וחיפוש גם בלי מועמדים', !!(await page.$('#secThBox [data-f=cust]')) && !!(await page.$('#secThCq')) && !!(await page.$('#secThBox [data-a=secThCs]')));
    check('עריכה: שדות "על שם" בצעד המסמך', !!(await page.$('#secThBox [data-i="1"][data-f=btn]')) && !!(await page.$('#secThBox [data-i="1"][data-f=btb]')));
    // 23.12.2026: מה שהוקלד / נבחר בעריכה נשאר אחרי חיפוש לקוח ורענון; "ביטול" מתחיל מחדש
    const ph = '#secThBox [data-i="0"][data-f=phone]', dt = '#secThBox [data-i="1"][data-f=t]', ph0 = await page.inputValue(ph);
    await page.fill(ph, '0527654321'); await page.selectOption(dt, 'rc');
    await page.fill('#secThCq', 'אמש'); await page.click('#secThBox [data-a=secThCs]'); await H.settle(page, 600);
    check('עריכה: טלפון וסוג מסמך לא נמחקו אחרי חיפוש לקוח', (await page.inputValue(ph)) === '0527654321' && (await page.inputValue(dt)) === 'rc', [await page.inputValue(ph), await page.inputValue(dt)]);
    await page.click('#secThBox [data-a=secThEx]'); await H.settle(page, 200); await page.click('#secThBox [data-a=secThEd]'); await H.settle(page, 200);
    check('עריכה: "ביטול" ופתיחה מחדש – הערכים המקוריים', (await page.inputValue(ph)) === ph0 && (await page.inputValue(dt)) === 'ir', [await page.inputValue(ph), await page.inputValue(dt)]);
    await page.fill('#secThCq', 'אמש'); await page.click('#secThBox [data-a=secThCs]'); await H.settle(page, 600);
    const cs = all(bodies, (b) => b.op === 'thCust').pop();
    check('חיפוש: thCust עם המחרוזת', !!cs && cs[1].q === 'אמש' && cs[1].id === MID, cs && cs[1]);
    check('חיפוש: תוצאה אחת נבחרת', (await page.inputValue('#secThBox [data-f=cust]')) === 'c9');
    await page.fill('#secThBox [data-i="1"][data-f=btn]', 'חברת האם בע"מ'); await page.fill('#secThBox [data-i="1"][data-f=btb]', '12');
    const n0 = all(bodies, (b) => b.op === 'thEdit').length;
    await page.click('#secThBox [data-a=secThSave]'); await H.settle(page, 300);
    check('"על שם" עם ח"פ לא תקין: הודעה בעברית, לא נשלח', all(bodies, (b) => b.op === 'thEdit').length === n0 && /9 ספרות/.test(await txt(page, 'body')));
    await page.fill('#secThBox [data-i="1"][data-f=btb]', '513333333');
    check('עריכה: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#dlg input, #dlg select, #dlg button')).length === 0 && await noHs(page), await small(page, '#dlg input, #dlg select, #dlg button'));
    if (shots) await page.screenshot({ path: path.join(shots, 'th-cust-360.png'), fullPage: true });
    await page.click('#secThBox [data-a=secThSave]'); await H.settle(page, 600);
    const ed = all(bodies, (b) => b.op === 'thEdit').pop();
    check('שמירה: לקוח קיים נשלח, הצעד "פתיחת לקוח" הוסר, "על שם" בצעד המסמך', !!ed && ed[1].cust === 'c9' && !ed[1].steps.some((x) => x.k === 'cust') && ed[1].steps[0].k === 'doc' && ed[1].steps[0].a.billTo && ed[1].steps[0].a.billTo.name === 'חברת האם בע"מ' && ed[1].steps[0].a.billTo.bn === '513333333', ed && JSON.stringify(ed[1]).slice(0, 400));
    check('תצוגה: "על שם" בתיאור המסמך', /על שם: חברת האם/.test(await txt(page, '#secThBox')));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  // ---- 1.12.2026: טיוטה – ההנחיות שנאספו, והצעה לשמור פרטי בנק (רק בלחיצה) ----
  {
    const S = { old: true, draft: { id: MID, to: 'dana@firm.example', subj: 'Re: העברה', text: 'אפשר להעביר לבנק לאומי סניף 800 חשבון 123456', src: 'refine', st: 'pend', flags: [], why: [], an: [], anL: [], notes: ['תכתבי שאפשר בהעברה', 'בנק לאומי סניף 800 חשבון 123456'], fsug: 'בנק לאומי סניף 800 חשבון 123456' } };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await page.evaluate(() => go('sec')); await H.settle(page, 700);
    await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
    await page.click(`[data-a=secMlOpen][data-id=${MID}]`); await H.settle(page, 700);
    const t = await txt(page, '#secMlDr');
    check('טיוטה: שתי ההנחיות מוצגות', /ההנחיות שנלקחו בחשבון \(2\)/.test(t) && /תכתבי שאפשר בהעברה/.test(t), t.slice(0, 300));
    check('טיוטה: הצעה לשמור פרטי בנק – בלי שמירה לפני לחיצה', !!(await page.$('#secMlFs [data-a=secMlFact]')) && !bodies.some((b) => b[0] === 'secFacts'));
    check('הצעה: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#secMlFs button')).length === 0 && await noHs(page), await small(page, '#secMlFs button'));
    await page.click('#secMlFs [data-a=secMlFact]'); await H.settle(page, 600);
    const f = bodies.filter((b) => b[0] === 'secFacts' && b[1].op === 'add').pop();
    check('לחיצה: secFacts add עם הטקסט ו-pub', !!f && f[1].text === S.draft.fsug && f[1].pub === true && f[1].topic === 'general', f && f[1]);
    check('אחרי שמירה: ההצעה נעלמת', !(await page.$('#secMlFs')));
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
  // ---- שלב 6: הצעת כלל, ביטול מההתראה, פתיחת תוכנית ----
  {
    const S = {};
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await openNote(page);
    await page.click('[data-a=secThAsk]'); await H.settle(page, 600);
    await page.click('#secThBox [data-a=secThGo]'); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 900);
    const o1 = await txt(page, '#dlg');
    check('אחרי ביצוע מוצלח: מוצעת יצירת כלל', /לטפל בזה אוטומטית בפעם הבאה/.test(o1) && /כל סכום/.test(o1) && !!(await page.$('#secRlMode')) && !!(await page.$('#secRlLine')), o1.slice(0, 200));
    check('בהצעה אין שדה תקרת סכום', !(await page.$('#secThRule input[name=cap], #secThRule [id*=Cap]')) && !/תקרה|עד איזה סכום/.test(await txt(page, '#secThRule')));
    check('הצעה: מטרות לחיצה 44px ובלי גלילה לרוחב', (await small(page, '#secThRule button, #secThRule input, #secThRule select')).length === 0 && await noHs(page), await small(page, '#secThRule button, #secThRule input, #secThRule select'));
    check('הצעה: ברירת מחדל "רק להציע", התיאור מולא מהמסמך', (await page.inputValue('#secRlMode')) === 'offer' && (await page.inputValue('#secRlLine')) === 'תשלום לפי פנייה במייל');
    if (shots) await page.screenshot({ path: path.join(shots, 'rules-offer-360.png'), fullPage: true });
    await page.fill('#secRlLine', ''); await page.click('#secThRule [data-a=secThRuleMk]'); await H.settle(page, 300);
    check('בלי תיאור שורה – לא נשלח כלל', !all(bodies, (b) => b.op === 'cruleSet').length);
    await page.fill('#secRlLine', 'שירותי ייעוץ'); await page.selectOption('#secRlMode', 'auto'); await page.selectOption('#secRlT', 'ir');
    await page.click('#secThRule [data-a=secThRuleMk]'); await H.settle(page, 700);
    const cs = all(bodies, (b) => b.op === 'cruleSet').pop();
    check('יצירת כלל: cust, mode, t, line ומייל מקור, בלי תקרה', !!cs && cs[1].cust === 'c1' && cs[1].mode === 'auto' && cs[1].t === 'ir' && cs[1].line === 'שירותי ייעוץ' && cs[1].in === MID && !('cap' in cs[1]) && !('max' in cs[1]), cs && cs[1]);
    check('אחרי יצירה: אישור מוצג וההצעה נעלמה', /נוצר כלל/.test(await txt(page, '#dlg')) && !(await page.$('#secThRule')));
    await ctx.close();
  }
  {
    const S = { rule: { id: 'c1', cust: 'c1', custN: 'דנה כהן', mails: ['dana@firm.example'], t: 'auto', line: 'ייעוץ', mode: 'auto', on: true, n: 2 } };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page);
    await page.click('[data-a=secNOpen][data-id=n2]'); await H.settle(page, 700);
    check('התראת "בוצע לבד": כפתור "לבטל את הכלל"', !!(await page.$('#secThNoteR [data-a=secThRuleOff]')) && (await small(page, '#dlg button')).length === 0, await small(page, '#dlg button'));
    if (shots) await page.screenshot({ path: path.join(shots, 'rules-note-360.png'), fullPage: true });
    await page.click('#secThNoteR [data-a=secThRuleOff]'); await H.settle(page, 300);
    check('ביטול מההתראה: חלון אישור, עוד לא נשלח', /לבטל את הכלל/.test(await txt(page, '#dlg')) && !all(bodies, (b) => b.op === 'cruleOff').length);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 700);
    const of = all(bodies, (b) => b.op === 'cruleOff').pop();
    check('ביטול מההתראה: cruleOff עם מזהה הכלל', !!of && of[1].id === 'c1' && !S.rule.on, of && of[1]);
    await page.click('[data-a=secNOpen][data-id=n3]'); await H.settle(page, 600);
    check('התראת "לא בוצע לבד": כפתור "פתיחת התוכנית"', !!(await page.$('[data-a=secThOpenMail]')));
    await page.click('[data-a=secThOpenMail]'); await H.settle(page, 900);
    check('פתיחת התוכנית: מסך המייל נפתח', await page.evaluate((id) => !!(window.__sec && window.__sec.ml && window.__sec.ml.cur === id), MID) && !!(await page.$('[data-a=secMlDraft]')));
    check('בלי שגיאות JS', errs.length === 0, errs);
    await ctx.close();
  }
  {
    const S = { old: true };
    const { ctx, page, bodies, errs } = await open(browser, www, S);
    await goNotes(page); await page.click('[data-a=secNOpen][data-id=n2]'); await H.settle(page, 600);
    await page.click('#secThNoteR [data-a=secThRuleOff]'); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
    check('שרת ישן: ביטול כלל (bad-op) לא שובר כלום', errs.length === 0, errs);
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})();
