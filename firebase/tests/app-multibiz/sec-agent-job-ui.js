// גיטי כסוכנת כללית – שלב 6 (משימות ברקע, 3.12.2026): כרטיס "להמשיך ברקע?" ושורת הסטטוס "גיטי עובדת על זה ברקע…". רשת מדומה (בלי שרת), ברוחב 360px.
// סבב 6-א: הקובץ www/sec-agent-job.js עוד לא מחובר ל-secretary.js (בסבב 6-ב), ולכן הבדיקה טוענת אותו ישירות לדף האפליקציה (addScriptTag)
// ומציגה את window.__secJob.cardH / barH בראש השיחה אחרי כל רינדור.
//  - jobList on:false → אין שורת סטטוס; on:true עם משימה פעילה → שורה עם "עצרי".
//  - כרטיס: המטרה, השלבים, "התחילי" / "בטל". לחיצה כפולה מהירה → jobStart אחד, עם mid + id בלבד (בלי מטרה מהמכשיר). אחרי – "גיטי עובדת על זה ברקע" בלי כפתורים.
//  - full (כבר 2 פעילות) → הודעה, והכפתורים נשארים. "עצרי" → חלון אישור → jobCancel עם id.
//  - RTL, בלי גלילה לרוחב, בלי שגיאות JS. צילום לכל מסך (רק אם ניתנה תיקייה).
// שימוש: node sec-agent-job-ui.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-job';
const FEAT = { scan: true, tasks: true, secretary: true };
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
const ID1 = 'jb' + '1'.repeat(16), ID2 = 'jb' + '2'.repeat(16);
const CARD = { k: 'job', id: ID1, goal: 'תבדקי את כל הספקים שעלו במחיר השנה ותכיני לי דוח PDF', steps: ['לאסוף את מחירי הספקים מהשנה', 'להשוות לשנה שעברה', 'להכין דוח PDF'], tl0: ['queryData'] };

async function run(browser, www, shots, on, full) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0, learn: true, brLimited: false };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  const calls = [];
  let items = [{ id: ID2, goal: 'סיכום הוצאות חודשי לכל הספקים', state: 'run', t: H.T0 - 60000, exp: H.T0 + 864e5, runs: 1, why: '' }];
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    const data = (JSON.parse(route.request().postData() || '{}') || {}).data || {};
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secGoogle') return ok({ ok: true, configured: true, max: 3, boxes: [], cal: { connected: false } });
    if (n === 'secWaCfg') return ok({ ok: true, connected: false });
    if (n === 'cxBotTok') return ok({ dev: null, runs: [] });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [{ id: 'old1', t: H.T0 - 5000, role: 'a', text: 'שלום', mode: 'ok' }], more: false });
    if (n === 'secLearn') return ok({ ok: true, since: H.T0 - 864e5, now: H.T0, today: '2026-12-03', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {}, items: [], rules: [] });
    if (n === 'secPrefs') {
      calls.push(data);
      if (data.op === 'jobList') return ok(on ? { ok: true, on: true, items, active: items.filter((i) => i.state === 'run' || i.state === 'queued').length, max: 2 } : { ok: true, on: false });
      if (data.op === 'jobStart') { await new Promise((r) => setTimeout(r, 300)); if (full) return ok({ ok: true, id: data.id, full: true, note: 'כבר יש 2 משימות שגיטי עובדת עליהן ברקע.' }); items = items.concat([{ id: data.id, goal: CARD.goal, state: 'queued', t: H.T0, exp: H.T0 + 864e5, runs: 0, why: '' }]); return ok({ ok: true, id: data.id, st: 'queued' }); }
      if (data.op === 'jobCancel') { items = items.map((i) => (i.id === data.id ? Object.assign({}, i, { state: 'cancel' }) : i)); return ok({ ok: true, id: data.id, st: 'cancel' }); }
      return ok({ ok: true });
    }
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  await page.evaluate(() => go('sec')); await H.settle(page, 800);
  await page.evaluate(() => { window.__sec.tab = 'chat'; window.__sec.set = 0; rerender(); }); await H.settle(page, 400);
  await page.addScriptTag({ url: H.ORIGIN + '/sec-agent-job.js' });
  // סבב 6-א: הצגה בראש השיחה (בסבב 6-ב – שתי שורות חיבור ב-secretary.js)
  await page.evaluate((card) => {
    window.__sec.msgs = (window.__sec.msgs || []).concat([{ id: 'a1', t: Date.now(), role: 'a', text: 'זה ייקח כמה שלבים.', mode: 'ok', cards: [card] }]);
    const c = window.__sec.msgs[window.__sec.msgs.length - 1].cards[0];
    // rerender הוא const באפליקציה – במקום לעטוף אותו: אחרי כל רינדור (#secChat חדש בלי #jobT) מוסיפים את הכרטיס והשורה מחדש
    const put = () => { const ch = document.getElementById('secChat'); if (!ch || document.getElementById('jobT')) return; const h = document.createElement('div'); h.id = 'jobT'; h.innerHTML = window.__secJob.barH() + window.__secJob.cardH(c, 'a1'); ch.prepend(h); };
    new MutationObserver(put).observe(document.body, { childList: true, subtree: true });
    rerender();
  }, CARD);
  await H.settle(page, 800);
  const tag = on ? (full ? '[מלא] ' : '[דלוק] ') : '[כבוי] ';
  check(tag + 'sec-agent-job.js נטען', await page.evaluate(() => !!window.__secJob && typeof ACT.secJobGo === 'function' && typeof ACT.secJobStop === 'function'));
  check(tag + 'jobList נקרא', calls.some((c) => c.op === 'jobList'));
  const bar = await page.evaluate(() => [...document.querySelectorAll('#jobT [data-jobbar]')].map((x) => ({ t: x.innerText, b: [...x.querySelectorAll('button')].map((y) => y.innerText) })));
  check(tag + 'שורת סטטוס ' + (on ? 'מוצגת עם "עצרי"' : 'לא מוצגת'), on ? bar.length === 1 && /גיטי עובדת על זה ברקע/.test(bar[0].t) && bar[0].b.join() === 'עצרי' : bar.length === 0, bar);
  if (!on) { check(tag + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3)); await ctx.close(); return; }
  const card = await page.evaluate((id) => { const c = document.querySelector(`#jobT [data-card="${id}"]`); return c ? { t: c.innerText, li: c.querySelectorAll('li').length, b: [...c.querySelectorAll('button')].map((x) => x.innerText) } : null; }, ID1);
  check(tag + 'כרטיס "להמשיך ברקע?" עם המטרה, 3 שלבים ו"התחילי"/"בטל"', card && /להמשיך ברקע\?/.test(card.t) && /הספקים שעלו במחיר/.test(card.t) && card.li === 3 && card.b.join() === 'התחילי,בטל', card);
  check(tag + 'RTL, בלי גלילה לרוחב', await page.evaluate(() => (document.documentElement.dir === 'rtl' || getComputedStyle(document.body).direction === 'rtl') && document.documentElement.scrollWidth - window.innerWidth <= 1));
  if (shots && !full) { await page.evaluate(() => document.getElementById('jobT').scrollIntoView({ block: 'start' })); await H.settle(page, 200); await page.screenshot({ path: path.join(shots, 'sec-job-card-360.png') }); }
  // לחיצה כפולה מהירה
  await page.evaluate((id) => { const b = document.querySelector(`#jobT [data-card="${id}"] button[data-a="secJobGo"]`); b.click(); b.click(); }, ID1);
  await H.settle(page, 1200);
  const starts = calls.filter((c) => c.op === 'jobStart');
  check(tag + 'לחיצה כפולה → jobStart אחד, עם mid + id בלבד', starts.length === 1 && starts[0].mid === 'a1' && starts[0].id === ID1 && starts[0].goal === undefined && starts[0].steps === undefined, starts);
  const after = await page.evaluate((id) => { const c = document.querySelector(`#jobT [data-card="${id}"]`); return c ? { t: c.innerText, n: c.querySelectorAll('button').length } : null; }, ID1);
  if (full) {
    check(tag + 'מלא: הכפתורים נשארים (אפשר לנסות שוב)', after && after.n === 2 && /להמשיך ברקע\?/.test(after.t), after);
  } else {
    check(tag + 'אחרי "התחילי": "גיטי עובדת על זה ברקע" בלי כפתורים', after && /גיטי עובדת על זה ברקע/.test(after.t) && after.n === 0, after);
    await H.settle(page, 600);
    const bars = await page.evaluate(() => document.querySelectorAll('#jobT [data-jobbar]').length);
    check(tag + 'הרשימה רועננה – שתי משימות פעילות בשורת הסטטוס', bars === 2, bars);
    if (shots) { await page.evaluate(() => document.getElementById('jobT').scrollIntoView({ block: 'start' })); await H.settle(page, 200); await page.screenshot({ path: path.join(shots, 'sec-job-bar-360.png') }); }
    await page.click(`#jobT [data-jobbar="${ID2}"] button[data-a="secJobStop"]`); await H.settle(page, 400);
    const dlgT = await page.evaluate(() => { const d = document.getElementById('dlg'); return d && d.open ? d.innerText : ''; });
    check(tag + '"עצרי" – חלון אישור', /לעצור את המשימה\?/.test(dlgT), dlgT);
    check(tag + 'לפני אישור – לא נשלח jobCancel', !calls.some((c) => c.op === 'jobCancel'));
    await page.click('#dlg [data-a="yes"]'); await H.settle(page, 800);
    check(tag + 'אחרי אישור → jobCancel עם id, והשורה יורדת', calls.some((c) => c.op === 'jobCancel' && c.id === ID2 && c.uid === undefined) && (await page.evaluate((id) => !document.querySelector(`#jobT [data-jobbar="${id}"]`), ID2)));
  }
  check(tag + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  await run(browser, www, shots, false);
  await run(browser, www, shots, true);
  await run(browser, www, null, true, true);
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
