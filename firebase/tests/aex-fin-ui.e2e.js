'use strict';
// אליאקספרס, שלב F (aex-req-ui.js + aex-ledger.js + po.js): עלות נחיתה, קליטה, החזרה / בעיה / זיכוי, ורישום ההוצאות ב-S.tx במכשיר המנהל.
// Playwright בתוך index.html האמיתי, ברוחב טלפון (390). השרת מדומה. הרצה: CHROME=/usr/bin/google-chrome node tests/aex-fin-ui.e2e.js (SHOTS=/תיקייה)
const { chromium } = require('playwright');
const path = require('node:path');
const assert = require('node:assert/strict');
const URL = 'file://' + path.join(__dirname, '../../app-source/www/index.html');

async function run() {
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME, args: ['--no-sandbox'] } : {});
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'he-IL' })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(URL);
  await page.waitForFunction(() => !!window.AexReq && !!window.AexLed);
  await page.evaluate(() => {
    document.body.classList.remove('gate', 'susp'); const g = document.getElementById('gate'); if (g) g.style.display = 'none';
    SY = { role: 'worker', perms: { expR: true }, refresh: 'r', uid: 'w1', bizId: 'biz-x', name: 'דנה', biz: { status: 'active', dataRoot: 'b', features: { aex: true, orders: true } }, idToken: 'x', exp: Date.now() + 3600000 };
    if (!S) S = ensure({});
    window.__calls = [];
    window.__me = { on: true, mgr: false, lv: 'buy', noAprMax: 50000, month: '2026-12', used: 12000, item: 20000, buy: 50000, mon: 100000 };
    const now = Date.now();
    window.__ord = { id: 'r3cccccccc', no: 'AB12345678', at: now - 40 * 864e5, mk: '2026-11', by: 'w1', br: '_', po: 'pxaaaaaaaaaaaaaaaaaaaaaaaa',
      lines: [{ n: 'מעמד לטלפון', qty: 2, amt: 10230, stock: true, pid: 'p1', sh: { st: 'arr' }, arrAt: now }, { n: 'כבל USB', qty: 1, amt: 3070, stock: false, sh: { st: 'way', tn: 'LP0012345678CN' } }],
      ret: [{ k: 'kret000001', i: 0, qty: 1, why: 'dmg', note: 'נשבר', st: 'sent', out: 1, by: 'w1', byName: 'דנה', at: now - 1000, h: [{ st: 'open', at: now - 2000, name: 'דנה', note: 'נשבר' }, { st: 'sent', at: now - 1000, name: 'דנה', out: 1 }] }], h: [] };
    const full = (id) => ({ req: { id, st: 'done', by: 'w1', byName: 'דנה', br: '_', o: id, done: { paid: 13300, no: 'AB12345678' }, lines: [{ n: 'מעמד לטלפון', qty: 2, unit: 5000, est: 10000, stock: true, pid: 'p1' }, { n: 'כבל USB', qty: 1, unit: 3000, est: 3000 }], est: 13000, apr: 13000, at: now },
      ord: window.__ord, po: { id: 'pxaaaaaaaaaaaaaaaaaaaaaaaa', no: 7, st: 'part', br: '_', lines: [{ qty: 2, got: 1 }], li: [0] }, due: now - 864e5,
      fin: [{ id: id + '_0', k: 'exp', i: 0, amt: 10230, st: 'ok' }, { id: id + '_1', k: 'exp', i: 1, amt: 3070, st: 'man', why: 'sup' }], log: [], mgr: SY.role === 'admin' });
    window.__led = [];
    window.fnCall = async (n, d) => {
      window.__calls.push([n, JSON.parse(JSON.stringify(d || {}))]);
      if (n === 'aexMe') return Object.assign({}, window.__me, { mgr: SY.role === 'admin' });
      if (n === 'aexList') return { L: [{ id: 'r3cccccccc', st: 'done', by: 'w1', byName: 'דנה', br: '_', n: 'מעמד לטלפון', cnt: 2, est: 13000, paid: 13300, o: 'r3cccccccc', sh: ['arr', 'way'], rt: 1, at: now, upd: now }], mgr: SY.role === 'admin' };
      if (n === 'aexGet') return full(d.id);
      if (n === 'aexRet') return { ok: true, st: d.st || 'open' };
      if (n === 'lowqList') return { L: [] };
      if (n === 'aexLed') {
        if (d.op === 'q') return { L: window.__led.filter((x) => x.st !== 'ok').map((x) => Object.assign({}, x)), may: window.__may !== false, now: 1766300000000 };
        if (d.op === 'seen') return { ok: true };
        if (d.op === 'claim') { const x = window.__led.find((y) => y.id === d.id); if (x.st !== 'new') return { taken: true }; x.st = 'cl'; return { claimed: true, item: Object.assign({}, x, { mine: true }) }; }
        if (d.op === 'fin') { if (window.__finFail) { const e = new Error('אין חיבור'); e.offline = true; throw e; } const x = window.__led.find((y) => y.id === d.id); x.st = 'ok'; return { st: 'ok' }; }
        if (d.op === 'man') { const x = window.__led.find((y) => y.id === d.id); x.st = 'man'; x.why = d.why; return { st: 'man' }; }
        if (d.op === 'take') { const x = window.__led.find((y) => y.id === d.id); if (x.st !== 'man') return { st: x.st }; x.st = 'cl'; delete x.why; return { claimed: true, item: Object.assign({}, x, { mine: true }) }; }
        if (d.op === 'mark') { const x = window.__led.find((y) => y.id === d.id); x.st = 'ok'; return { st: 'ok', mark: true }; }
        if (d.op === 'nohave') { const x = window.__led.find((y) => y.id === d.id); if (!(x.st === 'man' && x.why === 'rel' && x.relMine)) return { st: x.st }; x.st = 'new'; delete x.why; delete x.relMine; return { st: 'new' }; }
        if (d.op === 'retry') { window.__led.forEach((x) => { if (x.st === 'man') { x.st = 'new'; delete x.why; } }); return { n: 1 }; }
      }
      if (n === 'poGet') return { po: { id: d.id, no: 7, st: 'part', sup: { id: 'sAex', name: 'אליאקספרס' }, br: '_', lines: [{ pid: 'p1', n: 'מעמד', qty: 2, unit: 'pk', f: 1, got: 1 }], ext: { src: 'aex', o: 'r3cccccccc', no: 'AB12345678', li: [0], lc: [5115] } }, log: [], rv: [], mgr: true, rt: window.__rt };
      return {};
    };
    window.__oxLoadAll = async () => {};
    NAV = [{ v: 'home' }]; render(0);
  });
  const calls = (n) => page.evaluate((x) => window.__calls.filter((c) => c[0] === x), n);
  const shot = async (name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name), fullPage: true }); };
  const main = () => page.textContent('#main');

  // --- עובד: כרטיס קנייה עם עלות נחיתה, קליטה, החזרה פתוחה, תזכורת מחלוקת ---
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => go('aexC', 'r3cccccccc'));
  await page.waitForSelector('[data-a=aexRetNew]');
  const t = await main();
  assert.match(t, /עלות נחיתה ליחידה: 51\.15 ₪/);
  assert.match(t, /נקלט 1 מתוך 2/);
  assert.match(t, /עבר זמן ההגעה/);
  assert.match(t, /נשלח חזרה/);
  assert.match(t, /יצא מהמלאי 1/);
  assert.ok(!/נרשם בהוצאות/.test(t), 'עובד לא רואה את מצב הרישום בהוצאות');
  assert.equal(await page.locator('[data-a=aexRcv]').count(), 0, 'עובד בלי הרשאת רכש – בלי כפתור קליטה');
  assert.match(t, /ממתין לקליטה למלאי/);
  await shot('aex-fin-card.png');
  // פתיחת החזרה: "אחר" בלי הערה נחסם; כמות לא תקינה נחסמת; שליחה תקינה
  // עובד: רק דיווח לאישור מנהל – בלי "נדחתה" ובלי "נשלח חזרה" ישיר
  assert.equal(await page.locator('[data-a=aexRetSt][data-st=rej]').count(), 0);
  assert.equal(await page.locator('[data-a=aexRetSt][data-st=cr]').textContent(), 'דווח שהתקבל זיכוי');
  await page.locator('[data-a=aexRetNew][data-i="1"]').click();
  await page.waitForSelector('form[data-f=aexRetF]');
  await shot('aex-fin-ret.png');
  await page.check('form[data-f=aexRetF] input[value=other]');
  await page.click('form[data-f=aexRetF] button:not([type=button])');
  assert.equal((await calls('aexRet')).length, 0, '"אחר" בלי הערה');
  await page.check('form[data-f=aexRetF] input[value=nar]');
  await page.fill('form[data-f=aexRetF] input[name=qty]', '1.5');
  await page.click('form[data-f=aexRetF] button:not([type=button])');
  assert.equal((await calls('aexRet')).length, 0, 'כמות עשרונית');
  await page.fill('form[data-f=aexRetF] input[name=qty]', '1');
  await page.click('form[data-f=aexRetF] button:not([type=button])');
  await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'aexRet'));
  const rc = (await calls('aexRet'))[0][1];
  assert.deepEqual([rc.op, rc.o, rc.i, rc.qty, rc.why], ['new', 'r3cccccccc', 1, 1, 'nar']);
  assert.match(rc.reqId, /^a[0-9a-z]{8,}/);
  // זיכוי: ברירת המחדל = חלק השורה לפי הכמות, ובשקלים → אגורות
  await page.waitForSelector('[data-a=aexRetSt][data-st=cr]');
  await page.click('[data-a=aexRetSt][data-st=cr]');
  await page.waitForSelector('form[data-f=aexRetCrF]');
  assert.equal(await page.inputValue('form[data-f=aexRetCrF] input[name=amt]'), '51.15');
  await shot('aex-fin-cr.png');
  await page.fill('form[data-f=aexRetCrF] input[name=amt]', '50.5');
  await page.click('form[data-f=aexRetCrF] button:not([type=button])');
  await page.waitForFunction(() => window.__calls.filter((c) => c[0] === 'aexRet').length >= 2);
  const cr = (await calls('aexRet'))[1][1];
  assert.deepEqual([cr.op, cr.k, cr.st, cr.amt], ['st', 'kret000001', 'cr', 5050]);

  // --- מנהל: כרטיס עם מצב הרישום וכפתור קליטה; מסך הקליטה הקיים מציג עלות נחיתה ---
  await page.evaluate(() => { SY.role = 'admin'; SY.uid = 'm1'; window.AexReq.reset(); NAV = [{ v: 'home' }]; render(0); });
  await page.waitForFunction(() => window.AexReq.state.me);
  await page.evaluate(() => go('aexC', 'r3cccccccc'));
  await page.waitForSelector('[data-a=aexRcv]');
  const t2 = await main();
  assert.match(t2, /נרשם בהוצאות ✓/);
  assert.match(t2, /לא נרשם בהוצאות – לא נבחר ספק/);
  await page.evaluate(() => { window.__rt = { t: [1], nc: [0] }; });
  await page.click('[data-a=aexRcv]');
  await page.waitForFunction(() => cur().v === 'poRcv');
  await page.waitForFunction(() => /עלות נחיתה/.test(document.getElementById('main').textContent));
  assert.match((await main()).replace(/[\u200e\u200f\u202a-\u202e\u00a0]/g, ""), /עלות נחיתה 51\.15\s*₪ ליחידה/);
  // שלב 5: פגום – מוצג בלבד; "לא הגיע" / "חסר" – גם יורד מהכמות המוצעת
  assert.match(await main(), /1 יח' בהחזרה/);
  assert.equal(await page.inputValue('input[data-i=poRq]'), '1');
  await page.evaluate(() => { window.__rt = { t: [1], nc: [1] }; ACT.poRcvGo({ dataset: { id: cur().arg } }); });
  await page.waitForFunction(() => { const i = document.querySelector('input[data-i=poRq]'); return i && i.value === '0'; });
  await page.click('[data-a=poRall]');
  assert.equal(await page.inputValue('input[data-i=poRq]'), '0');
  await shot('aex-fin-rcv.png');

  // --- רישום בהוצאות (aex-ledger.js): שורה לכל מוצר, זיכוי בסכום שלילי, בלי כפילות; בלי ספק – "לא נרשם" ---
  const r = await page.evaluate(async () => {
    S.cats.push({ id: 'e_aexq', kind: 'exp', name: 'רכש אונליין', beh: 'sup' });
    S.subs.push({ id: 'sAex', name: 'אליאקספרס', cat: 'e_aexq' });
    const sup = { id: 'sAex', name: 'אליאקספרס' }, base = { o: 'r3cccccccc', no: 'AB12345678', n: 'מעמד לטלפון', qty: 2, br: '_', date: '2026-12-20', byName: 'דנה', st: 'new', at: Date.now(), cat: '' };
    window.__led = [Object.assign({}, base, { id: 'r3cccccccc_0', i: 0, k: 'exp', amt: 10230, sup }), Object.assign({}, base, { id: 'r3cccccccc_1', i: 1, k: 'exp', amt: 3070, n: 'כבל', qty: 1, sup: null, no: '' }),
      Object.assign({}, base, { id: 'r3cccccccc_r_kret000001', i: 0, k: 'cr', amt: -5050, qty: 1, sup, rk: 'kret000001' })];
    const n0 = S.tx.length;
    // דפדפן (לא אפליקציית Android): שורה חדשה שייכת לטלפון של המנהל – לא נקלטת; אחרי 24 שעות כן
    window.AexLed.reset(); await window.AexLed.run();
    const web0 = S.tx.length - n0;
    window.__led.forEach((x) => { x.at = Date.now() - 25 * 3600 * 1000; });
    window.AexLed.reset(); await window.AexLed.run();
    const T = S.tx.filter((x) => /^aex_/.test(x.id));
    await window.AexLed.run(); // ריצה שנייה – בלי כפילות
    return { web0, n: S.tx.length - n0, T: T.map((x) => ({ id: x.id, amt: x.amt, kind: x.kind, sub: x.sub, cat: x.cat, inv: x.inv, date: x.date, pays: (x.pays || []).map((p) => [p.a, p.m, p.d]), note: x.note, aex: x.aex })), led: window.__led.map((x) => [x.id, x.st, x.why || '']) };
  });
  assert.equal(r.web0, 0, 'דפדפן – שורה חדשה לא נקלטת');
  assert.equal(r.n, 2, JSON.stringify(r));
  const e0 = r.T.find((x) => x.id === 'aex_r3cccccccc_0'), c0 = r.T.find((x) => x.id === 'aex_r3cccccccc_r_kret000001');
  assert.deepEqual([e0.amt, e0.kind, e0.sub, e0.cat, e0.inv, e0.date], [102.3, 'inv', 'sAex', 'e_aexq', 'AB12345678', '2026-12-20']);
  assert.deepEqual(e0.pays, [[102.3, 'אשראי', '2026-12-20']]);
  assert.match(e0.note, /אליאקספרס #AB12345678 · מעמד לטלפון × 2 · בקשה r3cccccccc/);
  assert.deepEqual(e0.aex, { o: 'r3cccccccc', i: 0, k: 'exp' });
  assert.deepEqual([c0.amt, c0.kind, c0.pays.length], [-50.5, 'credit', 0]);
  assert.deepEqual(r.led, [['r3cccccccc_0', 'ok', ''], ['r3cccccccc_1', 'man', 'sup'], ['r3cccccccc_r_kret000001', 'ok', '']]);
  // "לא נרשם" – כרטיס במסך אליאקספרס של המנהל; "נסה שוב" אחרי בחירת ספק
  await page.evaluate(() => { NAV = [{ v: 'aex' }]; render(0); });
  await page.waitForSelector('[data-a=aexLedRe]');
  assert.match(await main(), /שורה אחת מאליאקספרס לא נרשמה בהוצאות/);
  await shot('aex-fin-led.png');
  await page.evaluate(() => { window.__led[1].sup = { id: 'sAex', name: 'אליאקספרס' }; });
  await page.click('[data-a=aexLedRe]');
  await page.waitForFunction(() => S.tx.some((x) => x.id === 'aex_r3cccccccc_1'));
  const dn = await page.evaluate(() => { const x = S.tx.find((y) => y.id === 'aex_r3cccccccc_1'); return [x.amt, x.dn === true, x.inv || '']; });
  assert.deepEqual(dn, [30.7, true, ''], 'בלי מספר הזמנה – תעודת משלוח (חסר חשבונית), לא מספר מומצא');
  // תיקון סבב 1, ליקוי 1: שורה ששוחררה מתפיסה של מכשיר אחר – לא נרשמת לבד; "רשום כאן" / "כבר רשום"
  await page.evaluate(async () => {
    const base = { o: 'r4dddddddd', no: 'CD12345678', n: 'מנורה', qty: 1, br: '_', date: '2026-12-20', byName: 'דנה', at: Date.now() - 864e5 * 2, cat: '', k: 'exp', sup: { id: 'sAex', name: 'אליאקספרס' } };
    window.__led.push(Object.assign({}, base, { id: 'r4dddddddd_0', i: 0, amt: 4000, st: 'man', why: 'rel', relKind: 'and', relAt: Date.now() - 3600000 }), Object.assign({}, base, { id: 'r4dddddddd_1', i: 1, amt: 1000, st: 'man', why: 'rel', relKind: 'web', relAt: Date.now() - 3600000 }));
    window.AexLed.reset(); await window.AexLed.run(); NAV = [{ v: 'aex' }]; render(0);
  });
  assert.equal(await page.evaluate(() => S.tx.some((x) => /^aex_r4dddddddd/.test(x.id))), false, 'rel – לא נרשם אוטומטית');
  await page.waitForSelector('[data-a=aexLedTake]');
  assert.match(await main(), /ייתכן שכבר נרשם במכשיר אחר/);
  await shot('aex-fin-rel.png');
  await page.click('[data-a=aexLedTake][data-id=r4dddddddd_0]');
  await page.click('#dlg [data-a=yes]');
  await page.waitForFunction(() => S.tx.some((x) => x.id === 'aex_r4dddddddd_0'));
  await page.click('[data-a=aexLedMark][data-id=r4dddddddd_1]');
  await page.click('#dlg [data-a=yes]');
  await page.waitForFunction(() => window.__led.find((x) => x.id === 'r4dddddddd_1').st === 'ok');
  assert.equal(await page.evaluate(() => S.tx.some((x) => x.id === 'aex_r4dddddddd_1')), false, '"כבר רשום" – לא נרשם כאן');
  assert.equal(await page.evaluate(() => window.__led.find((x) => x.id === 'r4dddddddd_0').st), 'ok');
  // סבב 2 שלב 4: הגנה מכפילות
  // (1) רשומה עם t.aex של אותה שורה במזהה אחר (למשל משחזור גיבוי של מכשיר אחר) – לא נרשמת שוב, רק מסמנים fin
  const g1 = await page.evaluate(async () => {
    const base = { o: 'r5eeeeeeee', no: 'EF12345678', n: 'שקע', qty: 1, br: '_', date: '2026-12-19', byName: 'דנה', at: Date.now() - 864e5 * 2, cat: '', k: 'exp', i: 0, sup: { id: 'sAex', name: 'אליאקספרס' } };
    S.tx.push({ id: 'restored1', t: 'exp', cat: 'e_aexq', sub: 'sAex', amt: 12, date: '2026-12-19', kind: 'inv', inv: 'EF12345678', aex: { o: 'r5eeeeeeee', i: 0, k: 'exp' } });
    window.__led.push(Object.assign({}, base, { id: 'r5eeeeeeee_0', amt: 1200, st: 'new' }));
    const n0 = S.tx.length; window.AexLed.reset(); await window.AexLed.run();
    return { n: S.tx.length - n0, st: window.__led.find((x) => x.id === 'r5eeeeeeee_0').st, fin: window.__calls.some((c) => c[0] === 'aexLed' && c[1].op === 'fin' && c[1].id === 'r5eeeeeeee_0'), claim: window.__calls.some((c) => c[0] === 'aexLed' && c[1].op === 'claim' && c[1].id === 'r5eeeeeeee_0') };
  });
  assert.deepEqual(g1, { n: 0, st: 'ok', fin: true, claim: true }, 'אותה שורה במזהה אחר – לא נרשמת שוב');
  // (2) "רשום כאן" כשיש במכשיר הוצאה דומה (אותו ספק, סכום ותאריך) – אזהרה עם פרטי ההוצאה, ולא נרשם בלי אישור; שורה של מוצר אחר מאליאקספרס – לא נחשבת כפילות
  await page.evaluate(async () => {
    S.tx.push({ id: 'manual1', t: 'exp', cat: 'e_aexq', sub: 'sAex', amt: 25, date: '2026-12-18', kind: 'inv', inv: 'Q777', desc: 'נרשם ידנית' });
    const base = { o: 'r6ffffffff', no: 'GH12345678', n: 'מתאם', qty: 1, br: '_', date: '2026-12-18', byName: 'דנה', at: Date.now() - 864e5 * 2, cat: '', k: 'exp', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'man', why: 'rel', relKind: 'and', relAt: Date.now() - 3600000 };
    window.__led.push(Object.assign({}, base, { id: 'r6ffffffff_0', i: 0, amt: 2500, relMine: false, relSeen: false }), Object.assign({}, base, { id: 'r6ffffffff_1', i: 1, amt: 2500, relMine: false, relSeen: true }),
      Object.assign({}, base, { id: 'r6ffffffff_2', i: 2, amt: 4000, date: '2026-12-20', relMine: false, relSeen: true }));
    window.AexLed.reset(); await window.AexLed.run(); NAV = [{ v: 'aex' }]; render(0);
  });
  await page.waitForSelector('[data-a=aexLedTake][data-id=r6ffffffff_0]');
  const tm = await main();
  assert.match(tm, /המכשיר האחר לא התחבר מאז – ייתכן שרשום שם/);
  assert.match(tm, /המכשיר האחר התחבר מאז אבל לא אישר אם רשם – בדקו בו לפני רישום/);
  assert.ok(!/בטוח לרשום/.test(tm), 'אין הבטחה "בטוח לרשום"');
  const takes = () => page.evaluate(() => window.__calls.filter((c) => c[0] === 'aexLed' && c[1].op === 'take').length);
  const tk0 = await takes();
  await page.click('[data-a=aexLedTake][data-id=r6ffffffff_0]');
  await page.waitForSelector('#dlg [data-a=aexLedDupMark]');
  const dt = (await page.textContent('#dlg')).replace(/[\u200e\u200f\u202a-\u202e\u00a0]/g, '');
  assert.match(dt, /נמצאה הוצאה דומה/);
  assert.match(dt, /18\/12\/2026/);
  assert.match(dt, /Q777/);
  await shot('aex-fin-dup.png');
  assert.equal(await takes(), tk0, 'לא נתפס ולא נרשם לפני החלטת המנהל');
  assert.equal(await page.evaluate(() => S.tx.some((x) => x.id === 'aex_r6ffffffff_0')), false);
  await page.click('#dlg [data-a=aexLedDupMark]');
  await page.waitForFunction(() => window.__led.find((x) => x.id === 'r6ffffffff_0').st === 'ok');
  assert.equal(await page.evaluate(() => S.tx.some((x) => x.id === 'aex_r6ffffffff_0')), false, '"כבר רשום" מתוך האזהרה – לא נרשם');
  // "רשום בכל זאת" – נרשם פעם אחת
  await page.click('[data-a=aexLedTake][data-id=r6ffffffff_1]');
  await page.waitForSelector('#dlg [data-a=aexLedDupMark]');
  await page.click('#dlg [data-a=yes]');
  await page.waitForFunction(() => S.tx.some((x) => x.id === 'aex_r6ffffffff_1'));
  // מוצר אחר מאליאקספרס באותו סכום ותאריך (r4dddddddd_0 שנרשם קודם) – לא אזהרת כפילות, רק האישור הרגיל
  await page.click('[data-a=aexLedTake][data-id=r6ffffffff_2]');
  await page.waitForSelector('#dlg [data-a=yes]');
  assert.equal(await page.locator('#dlg [data-a=aexLedDupMark]').count(), 0, 'שורה אחרת של אליאקספרס – לא כפילות');
  await page.click('#dlg [data-a=yes]');
  await page.waitForFunction(() => S.tx.some((x) => x.id === 'aex_r6ffffffff_2'));
  // AexLed.take בלי אישור – מחזיר את ההוצאה הדומה ולא רושם
  const td = await page.evaluate(async () => {
    window.__led.push({ id: 'r6ffffffff_3', o: 'r6ffffffff', i: 3, k: 'exp', amt: 2500, n: 'מתאם', qty: 1, br: '_', date: '2026-12-18', no: 'GH12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'man', why: 'rel', relMine: false });
    window.AexLed.reset(); await window.AexLed.run();
    const r = await window.AexLed.take('r6ffffffff_3'); return [!!(r && r.dup), S.tx.some((x) => x.id === 'aex_r6ffffffff_3'), window.__led.find((x) => x.id === 'r6ffffffff_3').st];
  });
  assert.deepEqual(td, [true, false, 'man']);
  // (3) המכשיר הזה התחיל לרשום ולא סיים (relMine) ואין אצלו רישום – שולח nohave, ובסבב הבא נרשם פעם אחת
  const g3 = await page.evaluate(async () => {
    window.__led.push({ id: 'r7gggggggg_0', o: 'r7gggggggg', i: 0, k: 'exp', amt: 3300, n: 'נורה', qty: 3, br: '_', date: '2026-12-17', no: 'IJ12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'man', why: 'rel', relKind: 'and', relAt: Date.now() - 3600000, relMine: true });
    window.AexLed.reset(); await window.AexLed.run();
    const nh = window.__calls.filter((c) => c[0] === 'aexLed' && c[1].op === 'nohave' && c[1].id === 'r7gggggggg_0').length;
    await new Promise((r) => setTimeout(r, 1500));
    await window.AexLed.run();
    return { nh, n: S.tx.filter((x) => x.id === 'aex_r7gggggggg_0' || (x.aex && x.aex.o === 'r7gggggggg')).length, st: window.__led.find((x) => x.id === 'r7gggggggg_0').st };
  });
  assert.deepEqual(g3, { nh: 1, n: 1, st: 'ok' }, 'relDev בלי רישום – nohave ואז רישום אחד');
  // (4) אותו מכשיר, והרישום כן אצלו – fin, בלי nohave
  const g4 = await page.evaluate(async () => {
    window.__led.push({ id: 'r7gggggggg_1', o: 'r7gggggggg', i: 1, k: 'exp', amt: 500, n: 'בורג', qty: 1, br: '_', date: '2026-12-17', no: 'IJ12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'man', why: 'rel', relKind: 'and', relAt: Date.now() - 3600000, relMine: true });
    S.tx.push({ id: 'aex_r7gggggggg_1', t: 'exp', cat: 'e_aexq', sub: 'sAex', amt: 5, date: '2026-12-17', kind: 'inv', inv: 'IJ12345678', aex: { o: 'r7gggggggg', i: 1, k: 'exp' } });
    window.AexLed.reset(); await window.AexLed.run();
    return [window.__calls.some((c) => c[0] === 'aexLed' && c[1].op === 'nohave' && c[1].id === 'r7gggggggg_1'), window.__led.find((x) => x.id === 'r7gggggggg_1').st, S.tx.filter((x) => x.id === 'aex_r7gggggggg_1').length];
  });
  assert.deepEqual(g4, [false, 'ok', 1]);
  // (5) זיכוי: שני זיכויים באותה שורה (rk שונה) – השני נרשם; זיכוי עם אותו rk במזהה אחר – לא
  const g5 = await page.evaluate(async () => {
    const base = { o: 'r8hhhhhhhh', i: 0, k: 'cr', amt: -1000, n: 'כוס', qty: 1, br: '_', date: '2026-12-16', no: 'KL12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'new' };
    S.tx.push({ id: 'old_cr', t: 'exp', cat: 'e_aexq', sub: 'sAex', amt: -10, date: '2026-12-15', kind: 'credit', inv: 'KL12345678', aex: { o: 'r8hhhhhhhh', i: 0, k: 'cr', rk: 'kret0000aa' } });
    window.__led.push(Object.assign({}, base, { id: 'r8hhhhhhhh_r_kret0000aa', rk: 'kret0000aa' }), Object.assign({}, base, { id: 'r8hhhhhhhh_r_kret0000bb', rk: 'kret0000bb' }));
    window.AexLed.reset(); await window.AexLed.run();
    return [S.tx.some((x) => x.id === 'aex_r8hhhhhhhh_r_kret0000aa'), (S.tx.find((x) => x.id === 'aex_r8hhhhhhhh_r_kret0000bb') || {}).aex];
  });
  assert.deepEqual(g5, [false, { o: 'r8hhhhhhhh', i: 0, k: 'cr', rk: 'kret0000bb' }]);
  // (6) "המכשיר בדק" (seen) נשלח רק אחרי סבב שבו כל השורות של המכשיר נסגרו; fin מאוחר שנכשל ברשת – לא נשלח, והכרטיס אומר "המכשיר הזה התחיל לרשום"
  const seenN = () => page.evaluate(() => window.__calls.filter((c) => c[0] === 'aexLed' && c[1].op === 'seen').length);
  const sn0 = await seenN();
  assert.ok(sn0 > 0, 'seen נשלח אחרי סבבים תקינים');
  assert.deepEqual(await page.evaluate(() => { const c = window.__calls.filter((x) => x[0] === 'aexLed' && x[1].op === 'seen').pop()[1]; return [c.at, typeof c.dev, c.k]; }), [1766300000000, 'string', 'web']);
  await page.evaluate(async () => {
    window.__led.push({ id: 'r9iiiiiiii_0', o: 'r9iiiiiiii', i: 0, k: 'exp', amt: 700, n: 'מחזיק', qty: 1, br: '_', date: '2026-12-14', no: 'MN12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'man', why: 'rel', relKind: 'and', relAt: Date.now() - 3600000, relMine: true });
    S.tx.push({ id: 'aex_r9iiiiiiii_0', t: 'exp', cat: 'e_aexq', sub: 'sAex', amt: 7, date: '2026-12-14', kind: 'inv', inv: 'MN12345678', aex: { o: 'r9iiiiiiii', i: 0, k: 'exp' } });
    window.__finFail = true; window.AexLed.reset(); await window.AexLed.run(); NAV = [{ v: 'aex' }]; render(0);
  });
  assert.equal(await seenN(), sn0, 'fin נכשל – לא מסמנים "בדק"');
  assert.equal(await page.evaluate(() => window.__led.find((x) => x.id === 'r9iiiiiiii_0').st), 'man');
  await page.waitForSelector('[data-a=aexLedTake][data-id=r9iiiiiiii_0]');
  assert.match(await main(), /המכשיר הזה התחיל לרשום את השורה ולא סיים/);
  await shot('aex-fin-relmine.png');
  await page.evaluate(async () => { window.__finFail = false; window.AexLed.reset(); await window.AexLed.run(); });
  assert.equal(await page.evaluate(() => window.__led.find((x) => x.id === 'r9iiiiiiii_0').st), 'ok', 'fin מאוחר הצליח בסבב הבא');
  assert.equal(await page.evaluate(() => S.tx.filter((x) => x.id === 'aex_r9iiiiiiii_0').length), 1);
  assert.equal(await seenN(), sn0 + 1);
  // nohave שנכשל – גם לא נשלח seen
  await page.evaluate(async () => {
    window.__led.push({ id: 'r9iiiiiiii_1', o: 'r9iiiiiiii', i: 1, k: 'exp', amt: 800, n: 'ווים', qty: 1, br: '_', date: '2026-12-14', no: 'MN12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'man', why: 'rel', relKind: 'and', relAt: Date.now() - 3600000, relMine: true });
    window.fnCall1 = window.fnCall; window.fnCall = async (n, d) => { if (n === 'aexLed' && d.op === 'nohave') { window.__calls.push([n, d]); const e = new Error('אין חיבור'); e.offline = true; throw e; } return window.fnCall1(n, d); };
    window.AexLed.reset(); await window.AexLed.run(); window.fnCall = window.fnCall1;
  });
  assert.equal(await seenN(), sn0 + 1, 'nohave נכשל – לא מסמנים "בדק"');
  // (7) מחשב / דפדפן כש-may=false: שורה חדשה לא נקלטת, אבל שורה שהמכשיר הזה התחיל לרשום כן מטופלת (nohave)
  const g7 = await page.evaluate(async () => {
    window.__may = false;
    window.__led.push({ id: 'raxxxxxxxx_0', o: 'raxxxxxxxx', i: 0, k: 'exp', amt: 900, n: 'חדש', qty: 1, br: '_', date: '2026-12-14', no: 'OP12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'new' });
    window.AexLed.reset(); await window.AexLed.run();
    const r = [window.__calls.some((c) => c[0] === 'aexLed' && c[1].op === 'nohave' && c[1].id === 'r9iiiiiiii_1'), window.__led.find((x) => x.id === 'r9iiiiiiii_1').st,
      window.__led.find((x) => x.id === 'raxxxxxxxx_0').st, window.__calls.some((c) => c[0] === 'aexLed' && c[1].op === 'claim' && c[1].id === 'raxxxxxxxx_0')];
    window.__may = true; return r;
  });
  assert.deepEqual(g7, [true, 'new', 'new', false]);
  // עובד – הרישום לא רץ בכלל
  const before = await page.evaluate(() => window.__calls.filter((c) => c[0] === 'aexLed').length);
  await page.evaluate(async () => { SY.role = 'worker'; window.AexLed.reset(); await window.AexLed.run(); });
  assert.equal(await page.evaluate(() => window.__calls.filter((c) => c[0] === 'aexLed').length), before);

  // --- הגדרות: שדה התזכורת למחלוקת ---
  await page.evaluate(() => { SY.role = 'admin'; window.fnCall0 = window.fnCall; window.fnCall = async (n, d) => n === 'aexUsers' ? { cfg: { noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20, dsp: 10 }, rows: [], month: '2026-12', canSet: true } : n === 'aexCfgSet' ? (window.__cs = d, Object.assign({ ok: true }, d)) : window.fnCall0(n, d); window.AexSet.reset(); NAV = [{ v: 'aexSet' }]; render(0); });
  await page.waitForSelector('form[data-f=aexCF] input[name=dsp]');
  assert.equal(await page.inputValue('input[name=dsp]'), '10');
  await page.fill('input[name=dsp]', '14');
  await page.click('form[data-f=aexCF] button');
  await page.waitForFunction(() => window.__cs);
  assert.equal(await page.evaluate(() => window.__cs.dsp), 14);

  // --- סבב 2 שלב 3: סוג מוצר ---
  // (א) רישום: שורה בכרטיס הספק של הסוג – ההוצאה בקטגוריה של הכרטיס ("אריזות"), פעם אחת
  const ty1 = await page.evaluate(async () => {
    S.cats.push({ id: 'e_pack', kind: 'exp', name: 'אריזות', beh: 'sup' });
    S.subs.push({ id: 'sPack', name: 'אליאקספרס – אריזות', cat: 'e_pack' });
    window.__led.push({ id: 'rbtytytyty_0', o: 'rbtytytyty', i: 0, k: 'exp', amt: 1500, n: 'שקיות', qty: 1, br: '_', date: '2026-12-21', no: 'QR12345678', at: Date.now() - 864e5 * 2, cat: 'אריזות', sup: { id: 'sPack', name: 'אליאקספרס – אריזות' }, st: 'new' },
      { id: 'rbtytytyty_1', o: 'rbtytytyty', i: 1, k: 'exp', amt: 500, n: 'כבל', qty: 1, br: '_', date: '2026-12-21', no: 'QR12345678', at: Date.now() - 864e5 * 2, cat: '', sup: { id: 'sAex', name: 'אליאקספרס' }, st: 'new' });
    window.AexLed.reset(); await window.AexLed.run(); await window.AexLed.run();
    return ['rbtytytyty_0', 'rbtytytyty_1'].map((id) => S.tx.filter((x) => x.id === 'aex_' + id).map((x) => [x.cat, x.sub]));
  });
  assert.deepEqual(ty1, [[['e_pack', 'sPack']], [['e_aexq', 'sAex']]]);
  // (ב) הגדרות: קטע "סוגי מוצרים" – שם, מילות זיהוי, כרטיס ספק מכרטיסי הספקים
  await page.evaluate(() => { window.__cs = null; window.fnCall2 = window.fnCall; window.fnCall = async (n, d) => n === 'aexUsers' ? { cfg: { noAprMax: 50000, defItem: 20000, defBuy: 50000, defMon: 100000, lead: 20, dsp: 10, ty: [{ n: 'ציוד', kw: ['מעמד'] }] }, rows: [], month: '2026-12', canSet: true } : window.fnCall2(n, d); window.AexSet.reset(); NAV = [{ v: 'aexSet' }]; render(0); });
  await page.waitForSelector('form[data-f=aexTyF] input[name=tn1]');
  assert.equal(await page.inputValue('input[name=tn0]'), 'ציוד');
  assert.ok((await page.locator('select[name=ts1] option').allTextContents()).includes('אליאקספרס – אריזות'));
  await page.fill('input[name=tn1]', 'אריזות'); await page.fill('input[name=tk1]', 'שקית, קופסה ,bag'); await page.selectOption('select[name=ts1]', 'sPack');
  await page.click('[data-a=aexTyAdd]');
  await page.waitForSelector('input[name=tn2]');
  assert.equal(await page.inputValue('input[name=tn1]'), 'אריזות', 'הוספת שורה לא מוחקת את מה שהוקלד');
  await shot('aex-ty-set.png');
  await page.click('form[data-f=aexTyF] button:not([type=button])');
  await page.waitForFunction(() => window.__cs && window.__cs.ty);
  assert.deepEqual(await page.evaluate(() => window.__cs), { ty: [{ n: 'ציוד', kw: ['מעמד'] }, { n: 'אריזות', kw: ['שקית', 'קופסה', 'bag'], sup: { id: 'sPack', name: 'אליאקספרס – אריזות' } }] });
  await page.evaluate(() => { window.fnCall = window.fnCall2; });
  // (ג) טופס בקשה: מילת זיהוי במכשיר; בלי התאמה – הצעה מהשרת (בינה מלאכותית); בחירה של העובד לא נדרסת; נשלח cat רק מהרשימה
  await page.evaluate(() => {
    SY.role = 'worker';
    Object.assign(window.__me, { ty: [{ n: 'אריזות', kw: ['שקית'] }, { n: 'כלים', kw: [] }], tyAi: true });
    window.fnCall3 = window.fnCall;
    window.fnCall = async (n, d) => { if (n === 'aexMe' && d.sug) { window.__calls.push([n, JSON.parse(JSON.stringify(d))]); return { on: true, sug: d.sug.map((x) => (/כוס/.test(x) ? { t: 'כלים', by: 'ai' } : { t: '', by: '' })), ai: 'ok' }; }
      if (n === 'aexReq') { window.__rq = d; return { ok: true, id: d.reqId, st: 'ok', need: 'ok', est: 1 }; } return window.fnCall3(n, d); };
    window.AexReq.reset(); NAV = [{ v: 'aexNew' }]; render(0);
  });
  await page.waitForSelector('#aexF select[name=cat0]');
  await page.fill('#aexF input[name=n0]', 'שקית נייר'); await page.locator('#aexF input[name=n0]').blur();
  await page.waitForFunction(() => document.querySelector('#aexF select[name=cat0]').value === 'אריזות');
  assert.match(await page.textContent('[data-aexcb="0"]'), /מילת זיהוי/);
  assert.equal((await calls('aexMe')).filter((c) => c[1].sug).length, 0, 'מילת זיהוי – בלי פנייה לשרת');
  await page.fill('#aexF input[name=qty0]', '2'); await page.fill('#aexF input[name=unit0]', '3');
  await page.click('[data-a=aexAdd]');
  await page.waitForSelector('#aexF input[name=n1]');
  await page.fill('#aexF input[name=n1]', 'כוסות קפה'); await page.locator('#aexF input[name=n1]').blur();
  await page.waitForFunction(() => document.querySelector('#aexF select[name=cat1]').value === 'כלים');
  assert.match(await page.textContent('[data-aexcb="1"]'), /בינה מלאכותית/);
  assert.deepEqual((await calls('aexMe')).filter((c) => c[1].sug).map((c) => c[1]), [{ sug: ['כוסות קפה'] }], 'לשרת נשלח רק שם המוצר');
  await page.fill('#aexF input[name=unit1]', '4');
  await page.selectOption('#aexF select[name=cat0]', ''); // העובד שינה ל"ללא סוג"
  assert.equal(await page.textContent('[data-aexcb="0"]'), '');
  await page.fill('#aexF input[name=n0]', 'שקית גדולה'); await page.locator('#aexF input[name=n0]').blur();
  await page.waitForTimeout(200);
  assert.equal(await page.inputValue('#aexF select[name=cat0]'), '', 'בחירה של העובד לא נדרסת');
  await shot('aex-ty-req.png');
  await page.click('#aexF button:not([type=button])');
  await page.waitForFunction(() => window.__rq);
  assert.deepEqual(await page.evaluate(() => window.__rq.lines.map((l) => l.cat || '')), ['', 'כלים']);
  assert.equal(await page.evaluate(() => window.AexReq.tyGuess('Paper BAG', [{ n: 'א', kw: ['bag'] }])), 'א');
  await page.evaluate(() => { window.fnCall = window.fnCall3; });

  assert.deepEqual(errs, [], 'אין שגיאות JavaScript');
  await browser.close();
  console.log('aex-fin-ui: OK');
}
run().catch((e) => { console.error(e); process.exit(1); });
