// גיטי כסוכנת כללית – שלב 5 (זיכרון, 2.12.2026): כרטיס "לזכור?" בשיחה ומסך "מה גיטי זוכרת" בהגדרות. רשת מדומה (בלי שרת), ברוחב 360px.
//  - כרטיס k:'mem' מוצג עם אשר/בטל; "אשר" שולח secPrefs op:'memAdd' עם mid + id בלבד (בלי טקסט), ואחריו "נשמר ✓" בלי כפתורים.
//  - כרטיס שכבר הוכרע בשרת (mst) – בלי כפתורים גם אחרי טעינה.
//  - הגדרות: memList on:false → אין כרטיס "מה גיטי זוכרת"; on:true → רשימה, מחיקת פריט (memDel), "מחקי הכול" עם חלון אישור (memClear sure:true).
//  - RTL, בלי גלילה לרוחב, בלי שגיאות JS. צילום לכל מסך (רק אם ניתנה תיקייה).
// שימוש: node sec-agent-mem-ui.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-mem';
const FEAT = { scan: true, tasks: true, secretary: true };
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
const ID1 = 'mm' + 'a'.repeat(16), ID0 = 'mm' + 'b'.repeat(16);

async function run(browser, www, shots, memOn, delOnly) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0, learn: true, brLimited: false };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  const calls = [];
  let items = [{ id: ID0, t: H.T0 - 864e5, text: 'הספק של הקמח הוא טוחנות הצפון', k: 'pref' }, { id: 'ms' + 'c'.repeat(16), t: H.T0 - 2 * 864e5, text: 'שאל על הזמנות נובמבר ועל סגירת הקופה.', k: 'sum' }];
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    const data = (JSON.parse(route.request().postData() || '{}') || {}).data || {};
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secGoogle') return ok({ ok: true, configured: true, max: 3, boxes: [], cal: { connected: false } });
    if (n === 'secWaCfg') return ok({ ok: true, connected: false });
    if (n === 'cxBotTok') return ok({ dev: null, runs: [] });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [{ id: 'old1', t: H.T0 - 5000, role: 'a', text: 'קודם', mode: 'ok', cards: [{ k: 'mem', id: ID0, text: 'הספק של הקמח הוא טוחנות הצפון', mst: 'ok' }] }], more: false });
    if (n === 'secLearn') return ok({ ok: true, since: H.T0 - 864e5, now: H.T0, today: '2026-12-02', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {}, items: [], rules: [] });
    if (n === 'secChat') return ok({ ok: true, id: 'a1', reply: 'אשמח לזכור. אשרו בכרטיס.', mode: 'ok', src: [], cards: [{ k: 'mem', id: ID1, text: 'הספק של השמרים הוא X' }], files: [], pct: 11, saving: false });
    if (n === 'secPrefs') {
      calls.push(data);
      if (data.op === 'memList') return ok(memOn ? { ok: true, on: true, items, max: 60, full: false } : delOnly ? { ok: true, on: false, delOnly: true, items } : { ok: true, on: false });
      if (data.op === 'memAdd') return ok({ ok: true, id: data.id, st: 'ok' });
      if (data.op === 'memDel') { items = items.filter((i) => i.id !== data.id); return ok({ ok: true, id: data.id, deleted: true }); }
      if (data.op === 'memClear') { items = []; return ok({ ok: true, deleted: 2 }); }
      return ok({ ok: true });
    }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  await page.evaluate(() => go('sec')); await H.settle(page, 800);
  check((memOn ? '[דלוק] ' : '[כבוי] ') + 'sec-agent.js נטען', await page.evaluate(() => !!window.__secMem && typeof ACT.secMemOk === 'function'));
  if (memOn) {
    await page.evaluate(() => { window.__sec.tab = 'chat'; window.__sec.set = 0; rerender(); }); await H.settle(page, 400);
    await page.fill('#secForm textarea', 'תזכרי שהספק של השמרים הוא X'); await page.click('#secForm button[value=n]'); await H.settle(page, 1200);
    const card = await page.evaluate((id) => { const c = document.querySelector(`#secChat [data-card="${id}"]`); return c ? { t: c.innerText, b: [...c.querySelectorAll('button')].map((x) => x.innerText) } : null; }, ID1);
    check('כרטיס "לזכור?" עם הטקסט ועם אשר/בטל', card && /לזכור\?/.test(card.t) && /השמרים/.test(card.t) && card.b.join() === 'אשר,בטל', card);
    if (shots) { await page.evaluate((id) => document.querySelector(`#secChat [data-card="${id}"]`).scrollIntoView({ block: 'center' }), ID1); await H.settle(page, 200); await page.screenshot({ path: path.join(shots, 'sec-mem-card-360.png') }); }
    await page.click(`#secChat [data-card="${ID1}"] button[data-a="secMemOk"]`); await H.settle(page, 800);
    const add = calls.find((c) => c.op === 'memAdd');
    check('"אשר" → memAdd עם mid + id בלבד (בלי טקסט מהמכשיר)', add && add.mid === 'a1' && add.id === ID1 && add.text === undefined, add);
    const after = await page.evaluate((id) => { const c = document.querySelector(`#secChat [data-card="${id}"]`); return c ? { t: c.innerText, n: c.querySelectorAll('button').length } : null; }, ID1);
    check('אחרי אישור: "נשמר ✓" בלי כפתורים', after && /נשמר ✓/.test(after.t) && after.n === 0, after);
    check('RTL, בלי גלילה לרוחב (שיחה)', await page.evaluate(() => (document.documentElement.dir === 'rtl' || getComputedStyle(document.body).direction === 'rtl') && document.documentElement.scrollWidth - window.innerWidth <= 1));
  }
  // הגדרות
  await page.evaluate(() => { window.__sec.set = 1; rerender(); }); await H.settle(page, 1000);
  const has = await page.evaluate(() => !!document.getElementById('secMemSet'));
  check((memOn ? '[דלוק] ' : delOnly ? '[כבוי עם פריטים] ' : '[כבוי] ') + 'כרטיס "מה גיטי זוכרת" בהגדרות ' + (memOn || delOnly ? 'מוצג' : 'לא מוצג'), has === !!(memOn || delOnly));
  if (delOnly) {
    await page.click('#secMemSet [data-a="secMemTg"]'); await H.settle(page, 800);
    const t = await page.evaluate(() => document.getElementById('secMemSet').innerText);
    check('[כבוי עם פריטים] "גיטי לא משתמשת כרגע בזיכרון" + רשימה עם מחיקה', /לא משתמשת כרגע בזיכרון/.test(t) && (await page.evaluate(() => document.querySelectorAll('#secMemSet [data-a="secMemDel"]').length)) === 2, t.slice(0, 200));
    await page.click(`#secMemSet [data-a="secMemDel"][data-id="${ID0}"]`); await H.settle(page, 800);
    check('[כבוי עם פריטים] מחיקה → memDel', calls.some((c) => c.op === 'memDel' && c.id === ID0));
  }
  check((memOn ? '[דלוק] ' : '[כבוי] ') + 'memList נקרא', calls.some((c) => c.op === 'memList'));
  if (memOn) {
    await page.click('#secMemSet [data-a="secMemTg"]'); await H.settle(page, 800);
    const L = await page.evaluate(() => [...document.querySelectorAll('#secMemSet .secli')].map((x) => x.innerText));
    check('רשימה: העדפה וסיכום, עם תאריך', L.length === 2 && L.some((t) => /העדפה/.test(t) && /טוחנות/.test(t)) && L.some((t) => /סיכום שיחות/.test(t)) && L.every((t) => /\d{1,2}\.\d{1,2}\.\d{4}/.test(t)), L);
    check('RTL, בלי גלילה לרוחב (הגדרות)', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1));
    if (shots) { await page.evaluate(() => document.getElementById('secMemSet').scrollIntoView({ block: 'start' })); await H.settle(page, 200); await page.screenshot({ path: path.join(shots, 'sec-mem-list-360.png') }); }
    await page.click(`#secMemSet [data-a="secMemDel"][data-id="${ID0}"]`); await H.settle(page, 800);
    check('מחיקת פריט → memDel, והפריט יורד מהרשימה', calls.some((c) => c.op === 'memDel' && c.id === ID0) && (await page.evaluate(() => document.querySelectorAll('#secMemSet .secli').length)) === 1);
    await page.click('#secMemSet [data-a="secMemClr"]'); await H.settle(page, 400);
    const dlgT = await page.evaluate(() => { const d = document.getElementById('dlg'); return d && d.open ? d.innerText : ''; });
    check('"מחקי הכול" – חלון אישור עם הנוסח', /למחוק את כל מה שגיטי זוכרת עליך\? אי אפשר לשחזר/.test(dlgT), dlgT);
    check('לפני אישור – לא נשלח memClear', !calls.some((c) => c.op === 'memClear'));
    await page.click('#dlg [data-a="yes"]'); await H.settle(page, 800);
    check('אחרי אישור → memClear sure:true, והרשימה ריקה', calls.some((c) => c.op === 'memClear' && c.sure === true) && (await page.evaluate(() => document.querySelectorAll('#secMemSet .secli').length)) === 0);
  }
  check((memOn ? '[דלוק] ' : '[כבוי] ') + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  await run(browser, www, shots, false);
  await run(browser, www, shots, true);
  await run(browser, www, null, false, true);
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
