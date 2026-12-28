'use strict';
// הגדרות הבוט בווצאפ (wa-bot.js), 28.12.2026: כל המסכים, הרשאות, ראיון, אישור ואפיון. רשת מדומה, 360px.
// שימוש: node ui-wa-bot.js <www-dir> [<shots-dir>]
const H = require('./harness'), fs = require('fs'), path = require('path');
let fail = 0;
const check = (n, ok, i) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (!ok && i !== undefined ? ' | ' + JSON.stringify(i).slice(0, 900) : '')); };
const BIZ = 'biz-o', FEAT = { tasks: true, orders: true, secretary: true };
(async () => {
  const www = process.argv[2], shots = process.argv[3]; if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const cfgOf = (role) => ({ mode: 'new', users: { m: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } }, admins: role === 'm' ? { [`b/${BIZ}/|m`]: 1 } : {}, staff: { [`b/${BIZ}/|m`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 }, deviceScaleFactor: 2 } });
  const start = async (role) => {
    const { page } = await H.newPage(browser, www, cfgOf(role), [], 'm'); const errs = []; page.on('pageerror', (e) => errs.push(String(e.message || e)));
    await H.login(page, 'm@x.co'); await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(page, 500);
    await page.evaluate(() => {
      const GEN = { hello: { l: 'הודעת פתיחה', n: 'נשלחת עם התשובה הראשונה, פעם ב-30 יום', d: 'שלום, כאן העוזרת האוטומטית. אפשר לכתוב "נציג" בכל שלב.' }, miss: { l: 'לא הבנתי את ההודעה', n: 'בפעם הראשונה', d: 'לא הצלחתי להבין.' }, none: { l: 'לא שייך לאף קטגוריה', n: 'שאלת הבהרה אחת', d: 'באיזה נושא מדובר?' }, agent: { l: 'העברה לעובד', n: 'גם כשהלקוח מבקש נציג', d: 'פנייתכם הועברה לנציג.' }, wait: { l: 'הלקוח כתב שוב ועדיין מחכה', n: 'פעם אחת', d: 'נחזור אליכם.' }, off: { l: 'תוספת מחוץ לשעות העבודה', n: 'ריק = בלי', d: '' } };
      const cat = (o) => Object.assign({ st: 'draft', shut: false, bg: '', hint: '', hi: '', ask: [], end: '', offT: '', uid: '', task: true, endAt: '', qa: [], nCards: 0 }, o);
      const D = window.D = { ok: true, cfg: { on: false, who: 'test', nums: ['050-1234567'], bg: '', gen: {}, qa: [] }, gen: GEN, cats: [cat({ id: 'job', name: 'דרוש עובד <b>חדש</b>', st: 'test', nCards: 1, sug: { hi: 'שמחים שפניתם', end: '', ask: ['מה השם?'] }, ask: ['מה השם?'], qa: [{ id: 'q1', q: 'מה שעות העבודה?', alt: ['מתי עובדים'], a: 'מ-8:00 עד 14:00', ag: false, ok: true }, { id: 'q2', q: 'יש חניה?', alt: [], a: 'יש חניה מאחור', ok: false }, { id: 'q4', q: 'יש ארוחות?', alt: [], a: 'כן, ארוחת צהריים', ok: false }, { id: 'q3', q: 'מה השכר?', alt: [], a: '', ok: false }] })],
        groups: [{ id: 'g1', q: 'עושים משלוח לחו"ל?', n: 4, ex: ['אתם שולחים לחו"ל?', 'אפשר משלוח לאנגליה'], a: 'לא, רק בארץ', cat: '', sim: [{ q: 'כמה זמן לוקח משלוח?', a: '' }] }], at: 0, nNew: 3, waits: [{ wa: '972521111111', show: '052-1111111', name: 'לקוח ממתין', at: Date.now(), why: 'הלקוח ביקש נציג' }], connected: true, stop: false, ord: { on: true, edb: true, faq: 6 }, tasks: true, ordNums: [], people: [{ id: 'a1', name: 'נתן (מנהל)' }, { id: 'e1', name: 'דוד' }] };
      window.CALLS = []; const old = window.fnCall; let ivn = 0; const iv = { T: [], done: false, left: 6 };
      const nextQ = () => { ivn++; if (ivn > 4) { iv.done = true; return; } iv.T.push({ q: 'שאלה ' + ivn + ' של המזכירה?', opts: ivn === 1 ? ['משרה מלאה', 'משרה חלקית'] : [], a: '', sk: false }); };
      window.fnCall = async (n, d) => {
        if (n === 'secWaOrd') return { cards: [], on: true, mode: 'auto', who: 'all' };
        if (n !== 'secWaBot') return old(n, d);
        CALLS.push(JSON.parse(JSON.stringify(d))); await new Promise((r) => setTimeout(r, 20)); if (window.FAIL) throw new Error('אין חיבור כרגע');
        const c = D.cats.find((x) => x.id === (d.cat || d.id)), out = (x) => Object.assign(JSON.parse(JSON.stringify(D)), x);
        if (d.op === 'cfgSet') Object.assign(D.cfg, d.cfg);
        if (d.op === 'catSet') { if (d.id) Object.assign(c, d.v); else { D.cats.push(cat(Object.assign({ id: 'new1' }, d.v))); return out({ id: 'new1' }); } }
        if (d.op === 'catSt') c.st = d.st;
        if (d.op === 'sugSet') c.sug = null;
        if (d.op === 'qaSet') { const L = d.cat === 'gen' ? D.cfg.qa : c.qa, i = L.findIndex((x) => x.id === d.v.id), v = Object.assign({ alt: [] }, d.v, { id: d.v.id || 'n' + CALLS.length }); if (i < 0) L.push(v); else L[i] = v; }
        if (d.op === 'qaOkAll') c.qa.forEach((q) => { if (q.a) q.ok = true; });
        if (d.op === 'gOk' || d.op === 'gNo') D.groups = [];
        if (d.op === 'scan') { D.nNew = 0; return out({ scan: { n: 3, hist: 2 } }); }
        if (d.op === 'iv') { if (d.act === 'build') { c.qa.push({ id: 'b1', q: 'כמה?', a: '5', alt: [], ok: false }); return { ok: true, iv: JSON.parse(JSON.stringify(iv)), max: 14, built: 1 }; } if (d.act === 'ans') iv.T[d.i].a = d.a; if (d.act === 'skip') iv.T[d.i].sk = true; const l = iv.T[iv.T.length - 1]; if (!l || l.a || l.sk) nextQ(); return { ok: true, iv: JSON.parse(JSON.stringify(iv)), max: 14 }; }
        if (d.op === 'sim') return { ok: true, s: { cat: 'job' }, text: 'מ-8:00 עד 14:00', src: 'fixed', cat: 'דרוש עובד', btns: [{ id: 'bc:ask:job', t: 'השארת פרטים' }], hand: '', save: '', card: null };
        if (d.op === 'cards') return { ok: true, mgr: isA(), waits: isA() ? [] : D.waits, cards: [{ id: 'c1', cat: 'job', catN: 'דרוש עובד', name: 'יוסי <i>לוי</i>', show: '052-2222222', wa: '972522222222', f: [{ l: 'מה הניסיון?', v: 'שנתיים' }], t: Date.now(), st: 'new' }] };
        return out({});
      };
    });
    return { page, errs };
  };
  const { page, errs } = await start('m');
  const open = async (v, a) => { await page.evaluate(([x, y]) => { NAV = [{ v: 'home' }]; go(x, y); }, [v, a]); await page.waitForTimeout(150); };
  const txt = () => page.evaluate(() => document.getElementById('main').innerText);
  const tap = async (s) => { await page.click(s); await page.waitForTimeout(150); };
  const last = (op) => page.evaluate((o) => CALLS.filter((c) => c.op === o).pop(), op);
  const fit = () => page.evaluate(() => ({ w: document.documentElement.scrollWidth, wide: [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.height && (r.left < -0.5 || r.right > 360.5); }).slice(0, 6).map((e) => e.tagName + '.' + e.className + ':' + Math.round(e.getBoundingClientRect().left) + '-' + (e.textContent || '').slice(0, 20)), small: [...document.querySelectorAll('#main button,#main a,#main select,#main summary')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => (e.textContent || '').slice(0, 30) + ':' + Math.round(e.getBoundingClientRect().height)) }));
  const shot = async (n) => { await page.waitForTimeout(350); const f = await fit(); check(n + ': נכנס ב-360px, כפתורים בגודל לחיצה', f.w <= 360 && !f.small.length, f); if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), fullPage: true }); };

  await open('wbH'); let t = await txt(); check('מרכז ההגדרות: סטטוס, קטגוריות, הזמנות ודף אכיל', /כבוי/.test(t) && /הזמנות/.test(t) && /דף אכיל/.test(t) && /3 מחכות לאישור/.test(t) && /לקוח ממתין/.test(t), t); await shot('hub');
  check('תווים מיוחדים בשם לא הופכים לעיצוב', t.includes('<b>חדש</b>'));
  await tap('[data-a=wbOn]'); check('הפעלה במצב ניסיון', (await last('cfgSet')).cfg.on === true && /מספרי הניסיון \(1\)/.test(await txt()));
  await page.selectOption('[name=who]', 'all'); await tap('[data-f=wbWho] button'); check('פתיחה לכל הלקוחות – שואלת קודם', (await last('cfgSet')).cfg.who === undefined && await page.evaluate(() => document.getElementById('dlg').open)); await tap('#dlg [data-a=yes]'); check('אחרי אישור – נשמר', (await last('cfgSet')).cfg.who === 'all');
  await tap('[data-a=wbWOk][data-b]'); check('החזרת שיחה לבוט', (await last('waitOk')).back === true);

  await open('wbC', 'job'); await shot('category'); await tap('[data-a=wbSug][data-ok]'); check('הצעות המזכירה מחכות לאישור', (await last('sugSet')).ok === true && !(await page.$('[data-a=wbSug]')));
  await tap('[data-a=wbQOk][data-id=q2]'); check('אישור תשובה', (await last('qaSet')).v.ok === true);
  check('תשובה ריקה – אין כפתור אישור', !(await page.$('[data-a=wbQOk][data-id=q3]')));
  await tap('[data-a=wbQE][data-id=q3]'); await page.fill('#dlg [name=t]', 'לפי ניסיון'); await page.evaluate(() => { window.FAIL = 1; }); await tap('#dlg form .btn'); check('שמירה שנכשלה – הטקסט נשאר בחלון', await page.evaluate(() => document.getElementById('dlg').open && document.querySelector('#dlg [name=t]').value === 'לפי ניסיון')); await page.evaluate(() => { window.FAIL = 0; }); await tap('#dlg form .btn'); check('ניסיון חוזר – נשמר', (await last('qaSet')).v.a === 'לפי ניסיון');
  await page.fill('[data-f=wbCatF] [name=ask]', 'מה השם?\n\nכמה ניסיון?'); await page.selectOption('[data-f=wbCatF] [name=uid]', 'e1'); await tap('[data-f=wbCatF] .btn'); const cs = await last('catSet'); check('הגדרות הקטגוריה: פרטים, אחראי ומשימה', cs.v.ask.length === 2 && cs.v.uid === 'e1' && cs.v.task === true, cs);
  await tap('[data-a=wbSt][data-s=on]'); check('הפעלת קטגוריה – שואלת קודם', !(await last('catSt'))); await tap('#dlg [data-a=yes]'); check('הופעלה', (await last('catSt')).st === 'on');

  await open('wbH'); await tap('[data-a=wbNew]'); await page.fill('#dlg [name=n]', 'סדנאות'); await tap('#dlg form .btn'); await page.waitForTimeout(150); check('קטגוריה חדשה פותחת מיד שיחת אפיון', /שאלה 1 של המזכירה/.test(await txt()), await txt()); await shot('interview');
  await tap('[data-a=wbOpt]'); check('הצעה נכנסת לתשובה', await page.$eval('#wbIvA', (e) => e.value) === 'משרה מלאה'); await page.type('#wbIvA', ', בוקר'); await page.evaluate(() => rerender()); check('טקסט לא נמחק ברענון', /בוקר/.test(await page.$eval('#wbIvA', (e) => e.value)));
  await page.evaluate(() => { window.FAIL = 1; }); await tap('[data-f=wbIvF] .btn'); check('תקלה בראיון – התשובה נשארת', /אין חיבור/.test(await txt()) && /בוקר/.test(await page.$eval('#wbIvA', (e) => e.value))); await page.evaluate(() => { window.FAIL = 0; });
  await tap('[data-f=wbIvF] .btn'); check('השאלה הבאה, והשדה ריק', /שאלה 2/.test(await txt()) && await page.$eval('#wbIvA', (e) => e.value) === ''); await tap('[data-a=wbSkip]'); await page.fill('#wbIvA', 'א'); await tap('[data-f=wbIvF] .btn'); await page.fill('#wbIvA', 'ב'); await tap('[data-f=wbIvF] .btn'); await tap('[data-a=wbBuild]'); await page.waitForTimeout(150); check('הכנת תשובות – מחכות לאישור', /1 תשובות מחכות לאישור/.test(await txt())); await tap('[data-a=wbToC]'); check('חזרה לקטגוריה', /סדנאות/.test(await page.evaluate(() => document.body.innerText)) && await page.evaluate(() => cur().v) === 'wbC');

  await open('wbL'); await shot('learn'); await page.check('[name=s0]'); await tap('[data-f=wbGF] .btn'); check('שאלה דומה שסומנה בלי תשובה – לא נשלח', !(await last('gOk'))); await page.fill('[name=sa0]', 'שבוע'); await page.selectOption('[data-f=wbGF] [name=cat]', 'ord'); await tap('[data-f=wbGF] .btn'); const g = await last('gOk'); check('אישור עם שאלה דומה, להזמנות', g && g.cat === 'ord' && g.sim[0].a === 'שבוע' && g.v.a === 'לא, רק בארץ', g);
  await tap('[data-a=wbScan]'); check('חיפוש שאלות חדשות', /נבדקו 3 שאלות/.test(await txt()));
  await open('wbG'); await shot('general'); await page.fill('[name=bg]', 'חנות לצורכי אירועים'); await page.fill('[name=g_agent]', 'עובד יחזור אליכם'); await tap('[data-f=wbGen] .btn'); const cf = await last('cfgSet'); check('רקע ונוסחים נשמרים', cf.cfg.bg === 'חנות לצורכי אירועים' && cf.cfg.gen.agent === 'עובד יחזור אליכם' && cf.cfg.gen.miss === '', cf);
  await open('wbT', 'job'); await page.fill('#wbTx', 'מתי עובדים?'); await tap('[data-f=wbTF] .btn'); check('ניסיון: תשובה, מקור וקטגוריה', /8:00/.test(await txt()) && /מילה במילה/.test(await txt())); await tap('[data-a=wbTb]'); check('כפתור בניסיון', (await last('sim')).btn === 'bc:ask:job' && (await last('sim')).s.cat === 'job'); await shot('try');
  await open('wbR'); check('פניות שנרשמו', /שנתיים/.test(await txt()) && (await txt()).includes('<i>לוי</i>')); await shot('cards'); await tap('[data-a=wbRs][data-s=ok]'); check('סימון טופלה', (await last('cardSt')).st === 'ok' && /טופלה/.test(await txt()));
  await open('woL'); await open('more'); check('כניסה מ"עוד"', !!(await page.$('#main [data-v=wbH]'))); check('כניסות במזכירה', await page.evaluate(() => /wbH/.test(window.woEntry()) && /wbH/.test(window.wbCard())));
  await page.evaluate(() => window.wbOpen('botc')); await page.waitForTimeout(80); check('לחיצה על התראה פותחת את הפניות', await page.evaluate(() => cur().v) === 'wbR');
  await page.evaluate(() => { window.FAIL = 1; ACT.wbRe(); go('wbH'); }); await page.waitForTimeout(150); check('בלי חיבור – הודעה וניסיון חוזר', /אין חיבור/.test(await txt()) && !!(await page.$('[data-a=wbRe]')));
  check('בלי שגיאות (מנהל)', !errs.length, errs);

  const w = await start('w'); await w.page.evaluate(() => { NAV = [{ v: 'home' }]; go('wbH'); }); await w.page.waitForTimeout(200);
  const wt = await w.page.evaluate(() => document.getElementById('main').innerText); check('עובד: רק הפניות שלו, בלי הגדרות ובלי מחיקה', /שנתיים/.test(wt) && /לקוח ממתין/.test(wt) && !(await w.page.$('[data-a=wbRd],[data-a=wbOn]')) && !(await w.page.evaluate(() => CALLS.some((c) => c.op !== 'cards'))), wt);
  for (const v of ['wbC', 'wbI', 'wbL', 'wbG', 'wbT']) { await w.page.evaluate((x) => go(x, 'job'), v); await w.page.waitForTimeout(60); check('עובד: ' + v + ' חסום', /למנהל בלבד/.test(await w.page.evaluate(() => document.getElementById('main').innerText))); }
  check('עובד: אין כניסה להגדרות', await w.page.evaluate(() => !/wbH/.test(window.woEntry()) && window.wbCard() === '')); check('בלי שגיאות (עובד)', !w.errs.length, w.errs);
  await browser.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
