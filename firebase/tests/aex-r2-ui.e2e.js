'use strict';
// אליאקספרס, סבב 2 שלב 6 (aex-r2.js): שאלה ותשובה, ביטול אוטומטי, "מאושר מראש" – Playwright בתוך index.html האמיתי, ברוחב טלפון (390). השרת מדומה.
// הרצה: CHROME=/usr/bin/google-chrome node tests/aex-r2-ui.e2e.js   (SHOTS=/תיקייה לצילומי מסך)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');
const ITEM = 'https://www.aliexpress.com/item/1005001234567.html';

async function run() {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => !!window.AexR2);
  await page.evaluate((ITEM) => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'admin', refresh: 'r', uid: 'm1', bizId: 'biz-x', name: 'מנהל', biz: { status: 'active', dataRoot: 'b', features: { aex: true } }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({});
    window.__calls = []; window.__v = 2; window.__ty = [];
    const now = Date.now();
    window.__pre = [{ k: '1005001234567', n: 'אריזות <b>"גדולות"</b>', url: ITEM, max: 10, unit: 25000 }];
    window.__reqs = {
      r1aaaaaaaa: { st: 'wait', by: 'w1', n: 'מצלמה', q: [] },
      r2bbbbbbbb: { st: 'ok', by: 'w1', n: 'אריזות', pre: ['1005001234567'] },
      r3cccccccc: { st: 'cx', by: 'w1', n: 'כבל', cx: { by: 'auto', auto: true, at: now } },
      r4dddddddd: { st: 'done', by: 'w1', n: 'מגן', o: 'r4dddddddd' },
    };
    window.fnCall = async (n, d) => {
      window.__calls.push([n, d]);
      const me = SY.role === 'admin' ? { on: true, mgr: true, lv: 'free', used: 0, month: '2026-12' } : { on: true, mgr: false, lv: 'buy', used: 0, item: 20000, buy: 50000, mon: 300000, noAprMax: 50000, month: '2026-12' };
      if (window.__v) { me.v = window.__v; if (!me.mgr) me.pre = window.__pre; if (window.__ty.length) me.ty = window.__ty; }
      if (n === 'aexMe') return me;
      const qx = (r) => (window.__v ? { qo: r.qo || null, qn: (r.q || []).length, pre: !!r.pre } : {});
      if (n === 'aexList') return { L: Object.entries(window.__reqs).filter(([, r]) => !d.st || r.st === d.st).map(([id, r]) => Object.assign({ id, st: r.st, by: r.by, byName: 'דנה', br: '_', n: r.n, cnt: 1, est: 3000, at: now }, qx(r))), mgr: me.mgr };
      if (n === 'aexGet') { const r = window.__reqs[d.id]; return { req: Object.assign({ id: d.id, byName: 'דנה', br: '_', est: 3000, apr: 3000, at: now, lines: [{ n: r.n, url: ITEM, qty: 2, unit: 1500, est: 3000, cat: r.cat }] }, r), ord: r.st === 'done' ? { id: d.id, lines: [{ n: r.n, qty: 2, amt: 3101, sh: { st: 'ord' } }], h: [] } : null, log: [], mgr: me.mgr }; }
      if (n === 'aexAct') { const r = window.__reqs[d.id]; r.q = (r.q || []).concat({ name: SY.name, mgr: me.mgr, t: Date.now(), msg: d.msg }); r.qo = me.mgr ? 'emp' : 'mgr'; return { ok: true }; }
      if (n === 'aexCfgGet') return { pre: window.__pre, ty: window.__ty, canSet: true };
      if (n === 'aexUsers') return { cfg: { noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20 }, rows: [], canSet: true };
      if (n === 'aexCfgSet') { const p = d.pre, k = p.k || (/(\d{6,})\.html/.exec(p.url) || [])[1]; window.__pre = window.__pre.filter((e) => e.k !== k); if (p.op !== 'del') window.__pre.push(Object.assign({ k, url: p.url || ITEM }, p)); return { ok: true, pre: window.__pre }; }
      return { L: [] };
    };
    NAV = [{ v: 'home' }]; render(0);
  }, ITEM);
  const calls = (n) => page.evaluate((x) => window.__calls.filter((c) => c[0] === x).map((c) => c[1]), n);
  const main = () => page.textContent('#main');
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name), fullPage: true }); };
  const as = (role) => page.evaluate((r) => { SY.role = r; SY.uid = r === 'admin' ? 'm1' : 'w1'; SY.name = r === 'admin' ? 'מנהל' : 'דנה'; window.AexReq.reset(); localStorage.clear(); closeDlg(); NAV = [{ v: 'home' }]; render(0); }, role);
  const open = async (id) => { await page.evaluate((i) => go('aexC', i), id); await page.waitForSelector('#main >> text=מוצרים'); };
  const send = async (text) => { await page.fill('form[data-f=aexR2Msg] textarea', text); await page.click('form[data-f=aexR2Msg] button.grow:not(.g)'); await page.waitForSelector('#dlg[open]', { state: 'detached' }).catch(() => {}); };

  // מנהל שואל
  await page.waitForFunction(() => window.AexReq.state.me);
  await open('r1aaaaaaaa');
  await page.click('[data-a=aexR2Ask]');
  await send('איזה דגם? <img src=x onerror=alert(1)>');
  await page.waitForSelector('#main >> text=ממתין לתשובת העובד');
  assert.equal(await page.locator('#main img').count(), 0, 'טקסט מהשרת מוצג כטקסט');

  // עובד רואה תג ברשימה, עונה מתשובה מוכנה
  await as('worker');
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => go('aex'));
  await page.waitForSelector('#main >> text=ממתין לתשובתך');
  assert.match(await main(), /מאושר מראש/);
  await shot('aex-r2-list.png');
  await open('r1aaaaaaaa');
  assert.match(await main(), /ממתין לתשובתך/);
  assert.equal((await page.textContent('[data-a=aexR2Ask]')).trim(), 'ענה');
  await shot('aex-r2-card.png');
  await page.click('[data-a=aexR2Ask]');
  await page.click('[data-a=aexR2Rdy][data-t="המחיר עודכן"]');
  await shot('aex-r2-answer.png');
  await page.click('form[data-f=aexR2Msg] button.grow:not(.g)');
  await page.waitForSelector('#main >> text=ממתין לתשובת המנהל');
  assert.deepEqual((await calls('aexAct')).map((d) => [d.act, d.id]), [['ask', 'r1aaaaaaaa'], ['ans', 'r1aaaaaaaa']]);
  assert.equal((await calls('aexAct'))[1].msg, 'המחיר עודכן');

  // ביטול אוטומטי
  await open('r3cccccccc');
  assert.match(await main(), /בוטלה אוטומטית/);
  assert.equal(await page.locator('[data-a=aexR2Ask]').count(), 0);
  await shot('aex-r2-auto.png');

  // בקשה חדשה: לחיצה על מוצר מאושר מראש ממלאת שורה
  await page.evaluate(() => go('aexNew'));
  await page.click('[data-a=aexR2Use]');
  assert.equal(await page.locator('[data-aexl]').count(), 1, 'השורה הריקה מולאה');
  assert.equal(await page.inputValue('input[name=url0]'), ITEM);
  assert.equal(await page.inputValue('input[name=unit0]'), '250');
  assert.match(await main(), /✓ מאושר מראש/);
  assert.match(await page.textContent('#aexEst'), /מאושר מראש – אפשר לשלם מיד/); // 250 ₪ מעל תקרת המוצר (200)
  await shot('aex-r2-new.png');
  await page.fill('input[name=qty0]', '11');
  assert.ok(!/✓ מאושר מראש/.test(await main()));
  assert.match(await page.textContent('#aexEst'), /לאישור מנהל/);

  // מנהל: מרכז האישורים, סימון מקנייה, ניהול הרשימה
  await as('admin');
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => window.__secAexH());
  await page.waitForFunction(() => window.AexReq.state.w);
  assert.match(await page.evaluate(() => window.__secAexH()), /ענה על השאלה/);
  await open('r4dddddddd');
  await page.click('[data-a=aexR2Mark]');
  assert.equal(await page.inputValue('form[data-f=aexR2Pre] input[name=max]'), '2');
  assert.equal(await page.inputValue('form[data-f=aexR2Pre] input[name=unit]'), '15.51');
  await shot('aex-r2-mark.png');
  await page.click('form[data-f=aexR2Pre] button.grow:not(.g)');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexCfgSet'));
  assert.deepEqual((await calls('aexCfgSet'))[0], { pre: { op: 'add', url: ITEM, n: 'מגן', max: 2, unit: 1551 } });
  await page.evaluate(() => { closeDlg(); go('aexSet'); });
  await page.waitForSelector('#main [data-v=aexPre]');
  await shot('aex-r2-settings.png');
  await page.click('#main [data-v=aexPre]');
  await page.waitForSelector('[data-a=aexR2Edit]');
  await shot('aex-r2-pre.png');
  await page.click('[data-a=aexR2Edit]');
  await page.fill('form[data-f=aexR2Pre] input[name=unit]', '19.9');
  await shot('aex-r2-pre-edit.png');
  await page.click('form[data-f=aexR2Pre] button.grow:not(.g)');
  await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'aexCfgSet').length === 2);
  assert.equal((await calls('aexCfgSet'))[1].pre.unit, 1990);
  await page.click('[data-a=aexR2Add]');
  await page.fill('form[data-f=aexR2Pre] input[name=url]', 'https://a.aliexpress.com/_abc');
  await page.click('form[data-f=aexR2Pre] button.grow:not(.g)');
  assert.equal((await calls('aexCfgSet')).length, 2, 'קישור מקוצר לא נשלח');
  await page.evaluate(() => closeDlg());
  await page.click('[data-a=aexR2Del]');
  await page.locator('#dlg button', { hasText: 'כן, הסר' }).click();
  await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'aexCfgSet').length === 3);
  assert.equal((await calls('aexCfgSet'))[2].pre.op, 'del');

  // סוג מוצר: נבחר ב"מאושר מראש", נשמר כ-cat, ועובר לשורה בבקשה
  await page.evaluate((ITEM) => { window.__ty = [{ n: 'אריזות', kw: ['שקית'] }, { n: 'כלים', kw: ['מגן'] }]; window.__pre = [{ k: '1005001234567', n: 'מגן', url: ITEM, max: 10, unit: 1000 }]; }, ITEM);
  await as('admin');
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => go('aexSet'));
  await page.click('#main [data-v=aexPre]');
  await page.click('[data-a=aexR2Edit]');
  await page.selectOption('form[data-f=aexR2Pre] select[name=cat]', 'אריזות');
  await shot('aex-r2-pre-cat.png');
  await page.click('form[data-f=aexR2Pre] button.grow:not(.g)');
  await page.waitForSelector('#main >> text=סוג: אריזות');
  assert.equal((await calls('aexCfgSet')).at(-1).pre.cat, 'אריזות');
  await as('worker');
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => go('aexNew'));
  await page.click('[data-a=aexR2Use]');
  assert.equal(await page.inputValue('select[name=cat0]'), 'אריזות');
  assert.match(await page.textContent('[data-aexcb="0"]'), /לפי המוצר המאושר מראש/);
  await page.fill('input[name=n0]', 'מגן מסך'); // מילת זיהוי של "כלים" – לא דורסת את הסוג מהרשימה
  await page.press('input[name=n0]', 'Tab');
  assert.equal(await page.inputValue('select[name=cat0]'), 'אריזות');
  await shot('aex-r2-new-cat.png');

  // "הזמן שוב": סוג קודם שעדיין ברשימה עובר לשורה; סוג שהוסר – רצה ההצעה האוטומטית
  for (const [cat, want, from] of [['כלים', 'כלים', /מהקנייה הקודמת/], ['סוג ישן', 'אריזות', /לפי המוצר המאושר מראש/]]) {
    await page.evaluate((c) => { window.__reqs.r4dddddddd.cat = c; window.AexReq.state.cards = {}; }, cat);
    await open('r4dddddddd');
    await page.click('[data-a=aexAgain]');
    await page.waitForSelector('#aexF');
    assert.equal(await page.inputValue('select[name=cat0]'), want);
    assert.match(await page.textContent('[data-aexcb="0"]'), from);
  }
  await shot('aex-r2-again-cat.png');
  // "להזמין שוב" (aexNewReq), גם לפני ש-aexMe נטען: סוג קודם / מילת זיהוי / בינה מלאכותית
  await as('worker');
  await page.evaluate(() => {
    const f = window.fnCall;
    window.fnCall = async (n, d) => (n === 'aexMe' && d.sug ? { sug: [{ t: 'כלים', by: 'ai' }] } : Object.assign(await f(n, d), n === 'aexMe' ? { tyAi: true } : {}));
    window.AexReq.reset();
    const u = (x) => 'https://www.aliexpress.com/item/100500999000' + x + '.html';
    window.aexNewReq([{ n: 'כבל', url: u(1), qty: 1, unit: 100, cat: 'כלים' }, { n: 'שקית נייר', url: u(2), qty: 1, unit: 100 }, { n: 'דבר אחר', url: u(3), qty: 1, unit: 100, cat: 'סוג ישן' }]);
  });
  await page.waitForFunction(() => { const s = document.querySelector('select[name=cat2]'); return !!s && s.value === 'כלים'; });
  assert.equal(await page.inputValue('select[name=cat0]'), 'כלים');
  assert.equal(await page.inputValue('select[name=cat1]'), 'אריזות');
  assert.match(await page.textContent('[data-aexcb="0"]'), /מהקנייה הקודמת/);
  assert.match(await page.textContent('[data-aexcb="1"]'), /מילת זיהוי/);
  assert.match(await page.textContent('[data-aexcb="2"]'), /בינה מלאכותית/);

  // הקלדה בשדה אחר בזמן שהבינה המלאכותית עונה – ההצעה לא נזרקת
  await page.evaluate(() => {
    const f = window.fnCall;
    window.fnCall = (n, d) => (n === 'aexMe' && d.sug ? new Promise((ok) => { window.__ai = () => ok({ sug: [{ t: 'כלים', by: 'ai' }] }); }) : f(n, d));
    window.__ai = null;
    window.aexNewReq([{ n: 'משהו חדש', url: 'https://www.aliexpress.com/item/1005009990004.html', qty: 1, unit: 100 }]);
  });
  await page.waitForFunction(() => !!window.__ai);
  await page.fill('input[name=qty0]', '3');
  await page.evaluate(() => window.__ai());
  await page.waitForFunction(() => document.querySelector('select[name=cat0]').value === 'כלים');

  // שתי שורות עם אותו שם וקישור: התשובה חלה על שתיהן; סוג מהקנייה הקודמת לא נדרס
  await page.evaluate(() => {
    window.__ais = [];
    const f = window.fnCall;
    window.fnCall = (n, d) => (n === 'aexMe' && d.sug ? new Promise((ok) => { window.__ais.push(() => ok({ sug: [{ t: 'כלים', by: 'ai' }] })); }) : f(n, d));
    const l = { n: 'מוצר כפול', url: 'https://www.aliexpress.com/item/1005009990005.html', qty: 1, unit: 100 };
    window.aexNewReq([l, l, Object.assign({ cat: 'אריזות' }, l)]);
  });
  await page.waitForFunction(() => window.__ais.length === 2);
  await page.fill('input[name=qty1]', '2');
  await page.evaluate(() => window.__ais.forEach((go) => go()));
  await page.waitForFunction(() => [0, 1].every((i) => document.querySelector(`select[name=cat${i}]`).value === 'כלים'));
  assert.equal(await page.inputValue('select[name=cat2]'), 'אריזות');

  // מוצר מאושר מראש בלי סוג, או עם סוג שהוסר – ההצעה הרגילה (מילת זיהוי)
  for (const cat of [undefined, 'סוג שהוסר']) {
    await page.evaluate((c) => { window.__pre = [{ k: '1005009990006', n: 'שקית נייר', url: 'https://www.aliexpress.com/item/1005009990006.html', max: 5, unit: 500, cat: c }]; }, cat);
    await as('worker');
    await page.waitForFunction(() => window.AexReq.state.me);
    await page.evaluate(() => go('aexNew'));
    await page.click('[data-a=aexR2Use]');
    await page.waitForFunction(() => document.querySelector('select[name=cat0]').value === 'אריזות');
    assert.match(await page.textContent('[data-aexcb="0"]'), /מילת זיהוי/);
  }

  // שרת ישן (בלי v) – שום דבר חדש
  await page.evaluate(() => { window.__v = 0; });
  for (const role of ['admin', 'worker']) {
    await as(role);
    await page.waitForFunction(() => window.AexReq.state.me);
    for (const id of ['r1aaaaaaaa', 'r3cccccccc', 'r4dddddddd']) {
      await open(id);
      assert.equal(await page.locator('#main [data-a^=aexR2]').count(), 0);
      assert.ok(!/ממתין לתשוב|בוטלה אוטומטית|מאושר מראש/.test(await main()));
    }
    await page.evaluate(() => go('aex'));
    await page.waitForSelector('#main [data-v=aexC]');
    assert.ok(!/ממתין לתשוב|מאושר מראש/.test(await main()));
    await page.evaluate(() => go('aexNew'));
    await page.waitForSelector('#aexF');
    assert.ok(!/מאושר מראש/.test(await main()));
  }
  await as('admin');
  await page.evaluate(() => go('aexSet'));
  await page.waitForSelector('#main form[data-f=aexCF]');
  assert.equal(await page.locator('#main [data-v=aexPre]').count(), 0);

  assert.deepEqual(errs, [], 'אין שגיאות JavaScript');
  await browser.close();
  console.log('aex-r2-ui: OK');
}
run().catch((e) => { console.error(e); process.exit(1); });
