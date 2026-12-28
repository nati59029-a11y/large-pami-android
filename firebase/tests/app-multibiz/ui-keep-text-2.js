'use strict';
// 24.12.2026: השלמות ל-keep-text.js – אותו שדה נשאר בזמן כתיבה, בחירה מרשימה, כפתור בכרטיס אחר, מסך הכניסה. רשת מדומה.
// שימוש: node ui-keep-text.js <www-dir>     MUTATE=1 – בלי התיקון (חייב להיכשל)
const H = require('./harness');
let fail = 0;
const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const BIZ = 'biz-o', now = H.T0, M1 = 'g' + '7'.repeat(40), M2 = 'g' + '8'.repeat(40);
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const th = (id) => ({ id, st: 'plan', ver: 1, note: 'x', q: '', qa: [], cust: '', custN: '', idBy: '', cands: [], to: ['d@firm.example'], warn: [], miss: ['phone'], pick: { t: 'ir', vm: 'inc' },
  steps: [{ k: 'cust', a: { card: { bn: 'דנה', mail: 'd@firm.example' } }, st: 'new' }, { k: 'doc', a: { t: 'ir', vm: 'inc', lines: [{ n: 'תשלום', q: 1, p: 304.28 }], pay: { method: 'transfer' } }, st: 'new' }, { k: 'done', a: {}, st: 'new' }] });
(async () => {
  const www = process.argv[2], browser = await H.launch();
  const cfg = { mode: 'new', users: { m: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } }, admins: { [`b/${BIZ}/|m`]: 1 }, staff: { [`b/${BIZ}/|m`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm');
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message || e)));
  if (process.env.MUTATE) await ctx.route(/keep-text\.js/, (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  const box = { id: 'gm0123456789abcdef', addr: 'o@a.example', st: 'ok', clean: false, at: now };
  const mail = (id) => ({ id, from: 'd@firm.example', name: 'דנה', subj: 'העברה', snip: 'קבלה?', t: now - 36e5, st: 'new', flags: [], box: box.id, draft: null });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let b = {}; try { b = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok({ ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, types: {} });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [] });
    if (n === 'secNotes') return ok({ ok: true, notes: [], unseen: 0, types: {} });
    if (n === 'secPrefs' && b.op === 'actQ') return ok({ ok: true, on: true, may: true, items: [], known: [], gone: [] });
    if (n === 'secMail') { if (b.op === 'list') return ok({ ok: true, mails: [mail(M1), mail(M2)], boxes: [box], max: 2, cleanN: 0 });
      if (b.op === 'get') return ok({ ok: true, mail: Object.assign(mail(b.id), { text: 'קבלה?', files: [], rto: '' }), draft: null, th: th(b.id) }); return ok({ ok: true }); }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : { ok: true });
  });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  await page.evaluate(() => go('sec')); await H.settle(page, 700);
  await page.click('#secTabs [data-v=mail]'); await H.settle(page, 600);
  await page.click(`[data-a=secMlOpen][data-id=${M1}]`); await H.settle(page, 700);
  const v = (s) => page.evaluate((x) => { const e = document.querySelector(x); if (!e) return null; return Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').get.call(e); }, s);
  const act = () => page.evaluate(() => document.activeElement && document.activeElement.id);
  const T = 'הלקוח הוא טובה וברוכה';
  for (const id of ['secThRef', 'secMlClsT']) {
    await page.click('#' + id); await page.keyboard.type(T);
    await page.evaluate((i) => { window.__el = document.getElementById(i); document.getElementById(i).setSelectionRange(3, 3); rerender(); }, id); await H.settle(page, 100);
    check(id + ': נשאר אחרי רענון תוך כדי כתיבה', await v('#' + id) === T, await v('#' + id));
    check(id + ': אותו אלמנט, בפוקוס, הסמן במקום', await page.evaluate((i) => window.__el === document.getElementById(i) && document.activeElement === window.__el && window.__el.selectionStart === 3, id));
    await page.evaluate(() => { document.activeElement.blur(); rerender(); }); await H.settle(page, 100);
    check(id + ': נשאר אחרי שהמקלדת נסגרה והמסך התרענן', await v('#' + id) === T, await v('#' + id));
  }
  check('שני השדות נשמרו יחד', await v('#secThRef') === T && await v('#secMlClsT') === T);
  // הרענון האמיתי של תור גיטי (הסיבה לתקלה)
  await page.click('#secThRef'); await page.evaluate(() => { window.__q = 0; const r = window.render; window.render = function () { window.__q++; return r.apply(this, arguments); }; window.__secJobS = Object.assign(window.__secJobS || {}, { list: { on: true } }); rerender(); window.__q = 0; window.__secActQ.at = -1e9; window.__secActQ.ms = 0; });
  await page.waitForTimeout(6500);
  check('אחרי רענון אמיתי ברקע של גיטי – הטקסט במקום', await v('#secThRef') === T && await act() === 'secThRef', [await page.evaluate(() => window.__q), await v('#secThRef')]);
  check('הרענון ברקע באמת קרה', await page.evaluate(() => window.__q > 0));
  await page.evaluate(() => { window.__secActQ.ms = 1e9; });
  // מייל אחר – הטקסט לא עובר אליו
  await page.evaluate((id) => { window.__sec.ml.cur = id; window.__sec.ml.card = null; document.activeElement.blur(); rerender(); }, M2); await H.settle(page, 700);
  check('מייל אחר: השדות ריקים', await v('#secThRef') === '' && await v('#secMlClsT') === '', [await v('#secThRef'), await v('#secMlClsT')]);
  // 28.12.2026 (צילום מסך של בעל העסק): מסך ששומר בעצמו כל אות ומציג אותה בציור החדש, ושדה שרק נכנסו אליו – המקלדת, הסמן והגלילה נשארים
  await page.evaluate(() => { const D = window.__dr = { a: '', b: '' }; let k = 0; V.tss = () => ({ t: 'טיוטה', h: `<div class="card" id="ssC"><p>${++k}</p><div style="height:900px"></div><textarea data-ss="a">${esc(D.a)}</textarea><input data-ss="b" value="${esc(D.b)}"><div style="height:900px"></div></div>` });
    document.addEventListener('input', (e) => { const q = e.target.dataset && e.target.dataset.ss; if (q) D[q] = e.target.value; }); go('tss'); });
  for (const q of ['a', 'b']) {
    const S = `[data-ss=${q}]`; await page.click(S);
    const st = () => page.evaluate((x) => { const e = document.querySelector(x); return [window.__ss === e, document.activeElement === e, e.selectionStart, e.value, Math.round(window.scrollY), window.__bl]; }, S);
    await page.evaluate((x) => { const e = window.__ss = document.querySelector(x); window.__bl = 0; e.addEventListener('blur', () => { window.__bl++; }); window.__y = Math.round(window.scrollY); rerender(); }, S);
    let r = await st(); check(q + ': נכנסו לשדה ועוד לא כתבו – נשאר אותו שדה בפוקוס', r[0] && r[1] && r[5] === 0, r);
    await page.keyboard.type('מבחר ענק'); await page.evaluate(() => { document.activeElement.setSelectionRange(4, 4); window.__y = Math.round(window.scrollY); rerender(); rerender(); });
    r = await st(); check(q + ': באמצע כתיבה – אותו שדה, סמן וגלילה במקום, המקלדת לא נסגרה', r[0] && r[1] && r[2] === 4 && r[3] === 'מבחר ענק' && r[4] === await page.evaluate(() => window.__y) && r[5] === 0, r);
    await page.keyboard.type('X'); await page.evaluate(() => rerender()); await page.keyboard.type('Y'); r = await st(); check(q + ': ממשיכים לכתוב אחרי הרענון', r[3] === 'מבחרXY ענק' && await page.evaluate((x) => window.__dr[x], q) === r[3] && r[5] === 0, r);
  }
  await page.evaluate(() => { document.activeElement.blur(); window.__dr.a = 'מהשרת'; rerender(); }); check('ערך חדש מהקוד כשלא כותבים – מוצג', await v('[data-ss=a]') === 'מהשרת', await v('[data-ss=a]'));
  // מסך כללי, חלון, שליחה
  await page.evaluate(() => { let n = 0; V.tst = () => ({ t: 'בדיקה', h: (window.__load ? '<p>טוען</p>' : `${window.__pre || ''}<form class="card" data-f="tstf"><input name="name"><select name="k"><option value="a">a<option value="b">b</select><textarea name="note"></textarea><button data-a="tstSend">שלח</button></form><div class="card"><button data-a="tstOther" id="oth">אחר ${n++}</button></div><input id="srch" data-i="tstQ" value="${window.__s || ''}">`) });
    ACT.tstOther = () => rerender(); ACT.tstSend = () => setTimeout(() => rerender(), 200); INP.tstQ = (el) => { window.__s = el.value; rerender(); }; document.addEventListener('submit', (e) => e.preventDefault()); go('tst'); });
  await page.click('[name=name]'); await page.keyboard.type('אבג'); await page.click('[name=k]'); await page.keyboard.press('Escape'); await page.selectOption('[name=k]', 'b'); await page.click('[name=note]'); await page.keyboard.type('הערה');
  await page.evaluate(() => { window.__pre = '<div>שורה חדשה</div>'; rerender(); }); await H.settle(page, 100);
  check('מסך כללי: כל השדות נשארים', await v('[name=name]') === 'אבג' && await v('[name=k]') === 'b' && await v('[name=note]') === 'הערה', [await v('[name=name]'), await v('[name=k]'), await v('[name=note]')]);
  await page.evaluate(() => { window.__load = 1; rerender(); }); await H.settle(page, 100); await page.evaluate(() => { window.__load = 0; rerender(); }); await H.settle(page, 100);
  check('גם כשעבר דרך "טוען"', await v('[name=note]') === 'הערה', await v('[name=note]'));
  await page.click('#oth'); await H.settle(page, 100);
  check('כפתור בכרטיס אחר לא מוחק', await v('[name=note]') === 'הערה', await v('[name=note]'));
  check('כפתור בכרטיס אחר: גם הבחירה נשארת', await page.evaluate(() => document.querySelector('[name=k]').value) === 'b');
  await page.click('[data-a=tstSend]'); await H.settle(page, 500);
  check('אחרי שליחה השדות מתרוקנים (לא חוזר טקסט שנשלח)', await v('[name=name]') === '' && await v('[name=note]') === '', [await v('[name=name]'), await v('[name=note]')]);
  check('אחרי שליחה גם הבחירה חוזרת לברירת המחדל', await page.evaluate(() => document.querySelector('[name=k]').value) === 'a');
  // לחיצה על שורה אחרת (כפתור עם נתון) באותו מסך, בלי מזהה בכרטיס – הטקסט לא עובר
  await page.evaluate(() => { let r = 1; V.tst3 = () => ({ t: 'בדיקה', h: '<div class="card"><button data-a="t3" data-v="2" id="row2">שורה</button></div><div class="card"><textarea id="t3x"></textarea></div>' }); ACT.t3 = () => { r = 2; rerender(); }; go('tst3'); });
  await page.click('#t3x'); await page.keyboard.type('לשורה 1'); await page.click('#row2'); await H.settle(page, 100);
  check('מעבר לשורה אחרת: הטקסט לא עובר אליה', await v('#t3x') === '', await v('#t3x'));
  await page.evaluate(() => { goBack(); }); await H.settle(page, 100);
  await page.click('#srch'); await page.keyboard.type('חיפוש');
  check('שדה חיפוש שמצייר בכל אות: עובד כרגיל', await v('#srch') === 'חיפוש' && await act() === 'srch', await v('#srch'));
  await page.evaluate(() => dlg('<h3>חלון</h3><textarea id="dt"></textarea>')); await page.click('#dt'); await page.keyboard.type('בחלון');
  await page.evaluate(() => dlg('<h3>חלון</h3><p>עודכן</p><textarea id="dt"></textarea>')); await H.settle(page, 100);
  check('חלון שמתרענן: הטקסט נשאר', await v('#dt') === 'בחלון', await v('#dt'));
  await page.evaluate(() => dlg('<h3>חלון אחר</h3><textarea id="dt"></textarea>')); await H.settle(page, 100);
  check('חלון אחר: ריק', await v('#dt') === '', await v('#dt'));
  // מסך הכניסה
  await page.evaluate(() => { closeDlg(); showGate(''); }); await H.settle(page, 200);
  await page.fill('#gform [name=email]', 'a@b.co'); await page.fill('#gform [name=pw]', 'x1');
  await page.evaluate(() => showGate('')); await H.settle(page, 200);
  check('מסך הכניסה שמצטייר שוב: המייל והסיסמה נשארים', await v('#gform [name=email]') === 'a@b.co' && await v('#gform [name=pw]') === 'x1');
  check('בלי שגיאות JS', errs.length === 0, errs);
  await browser.close(); console.log(fail ? fail + ' נכשלו' : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
