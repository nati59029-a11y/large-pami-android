'use strict';
// שעון נוכחות (clock.js באפליקציה, שלב 3, 19.12.2026): כפתורי העובד בבית (כניסה / יציאה / הפסקה), דיווח עם מיקום, "הדיווחים שלי" ובקשת תיקון,
// מסך המנהל (היום, דוח חודשי עם 125%/150% וייצוא, לטיפול, עובדים, הגדרות), "לטיפול" הכללי, ייבוא לשכר, מצב טאבלט (מקלדת, קוד, פעולה, יציאה בקוד מנהל),
// ותוספת כבויה / עסק legacy – בלי שום דבר. רשת מדומה, נתונים מומצאים. שימוש: node ui-clock.js <www-dir> [out.json] [shots-dir]. מסך טלפון קטן (360×740).
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const T0 = Date.UTC(2026, 10, 3, 9, 0, 0); // כמו harness: 3.11.2026 11:00 בישראל
const IL = (hm) => T0 - 11 * 3600000 + (+hm.slice(0, 2)) * 3600000 + (+hm.slice(3)) * 60000;
const REP = { ok: true, m: '2026-11', cfg: { wk: 5, std: 8.6, ot1: 2, r1: 1.25, r2: 1.5, wkh: 42, rest: true, rd: 6, rS: '17:00', rE: '19:00', rr: 1.5, hol: [] }, emps: [{ uid: 'w', name: 'דנה', tot: { days: 1, net: 630, brk: 30, reg: 456, o1: 114, o2: 0, ow: 60, rs: 0, open: 0, long: 1, pay: 659 },
  days: [{ d: '2026-11-02', net: 630, brk: 30, reg: 456, o1: 114, o2: 0, ow: 60, rs: 0, open: false, long: true, recs: [{ id: 'w_1', in: IL('08:00') - 86400000, out: IL('19:00') - 86400000, brk: 30, net: 630, rs: 0, open: false, long: true, br: 'main', src: 'tab', fx: false }] }] }] };

async function open(browser, www, who, o, calls) {
  const feats = Object.assign({ tasks: true, clock: o.off ? false : true }, o.f || {});
  const cfg = { mode: 'new', users: { m: 'biz-c', w: 'biz-c' }, biz: { 'biz-c': { dataRoot: 'b', features: feats, name: 'עסק בדיקה' } }, admins: { 'b/biz-c/|m': 1 }, staff: { 'b/biz-c/|w': 1 }, ctx: { hasTouch: true, isMobile: true, permissions: ['geolocation'], geolocation: { latitude: 31.75, longitude: 34.99, accuracy: 9 } } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  if (o.tab) await page.addInitScript(() => { try { localStorage.setItem('lpClkTab', JSON.stringify({ b: 'biz-c', br: 'main', n: 'העסק', at: 1 })); } catch (e) { /* */ } });
  const st = { st: o.st || 'out', reqs: o.reqs || [] };
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    let R = { ok: true };
    if (n === 'clkApi') {
      if (d.op === 'me') R = { ok: true, on: true, m: o.m || { ph: true }, hasCode: false, mgr: who === 'm', st: st.st, open: st.st === 'out' ? null : { id: 'w_9', in: IL('08:05'), out: null, br: 'main', brk: st.st === 'brk' ? [{ s: IL('10:00'), e: null }] : [] }, today: [], brs: [{ id: 'main', name: 'העסק', pt: true }] };
      if (d.op === 'punch') { st.st = d.act === 'in' || d.act === 'be' ? 'in' : d.act === 'bs' ? 'brk' : 'out'; R = { ok: true, act: d.act, st: st.st, id: 'w_9', at: T0 }; }
      if (d.op === 'rep') R = REP;
      if (d.op === 'reqs') R = { ok: true, reqs: st.reqs };
      if (d.op === 'list') R = { ok: true, recs: [{ id: 'w_9', who: 'w', name: 'דנה', in: IL('08:05'), out: null, day: '2026-11-03', br: 'main', src: 'gps', brk: [], loc: { m: 23, acc: 9 } }] };
      if (d.op === 'emps') R = { ok: true, emps: [{ uid: 'm', name: 'המנהל', mgr: true, on: true, m: { ph: true, gps: false, tab: false }, hasCode: true }, { uid: 'w', name: 'דנה', mgr: false, on: false, m: { ph: false, gps: false, tab: false }, hasCode: false }] };
      if (d.op === 'setEmp') R = { ok: true, uid: d.uid, on: d.on, m: d.m, hasCode: !!d.code };
      if (d.op === 'cfg' || d.op === 'setCfg' || d.op === 'setPt') R = { ok: true, cfg: { wk: 5, std: 8.6, ot1: 2, r1: 1.25, r2: 1.5, wkh: 42, rest: true, rd: 6, rS: '17:00', rE: '19:00', rr: 1.5, hol: Array.isArray(d.hol) ? d.hol : [], pts: {} }, brs: [{ id: 'main', name: 'העסק' }] };
      if (d.op === 'ans') st.reqs = st.reqs.filter((q) => q.id !== d.id);
      if (d.op === 'tabWho') { if (d.code !== '2580') return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'FAILED_PRECONDITION', message: 'קוד שגוי. נותרו 4 ניסיונות', details: { reason: 'bad-code' } } }) }); R = { ok: true, st: 'out', acts: ['in'], name: 'דנה' }; }
      if (d.op === 'tab') R = { ok: true, act: d.act, st: 'in', id: 'w_10', at: T0, name: 'דנה' };
    }
    if (n === 'getBackupKey') R = { key: Buffer.alloc(32, 7).toString('base64') };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) });
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page };
}
const q = (page, sel) => page.evaluate((sel) => { const R = (sel && document.querySelector(sel)) || document.querySelector('#dlg[open]') || document.querySelector('#main');
  const els = [...R.querySelectorAll('button, a, select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  const small = els.filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44; }).map((e) => (e.dataset.a || e.name || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height));
  return { small, sw: document.documentElement.scrollWidth, iw: innerWidth, text: R.innerText.replace(/[‎‏]/g, ''), dir: getComputedStyle(R).direction }; }, sel);
const fine = (r) => r.small.length === 0 && r.sw <= r.iw && r.dir === 'rtl';
const home = (page) => page.evaluate(() => { NAV = [{ v: 'wk' }]; WS = 'home'; render(0); }); // מסך הבית של העובד (V.wk)

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  // ---- עובד, טלפון ----
  let calls = [];
  let { ctx, page } = await open(browser, www, 'w', {}, calls);
  await home(page); await H.settle(page, 600); await home(page); await H.settle(page, 300);
  let v = await q(page);
  await shot(page, 'clock-worker');
  check('1 עובד: משבצת שעון בבית עם "כניסה" ו"הדיווחים שלי"; RTL, מגע ≥44', /שעון נוכחות/.test(v.text) && /לא בעבודה/.test(v.text) && !!(await page.$('#clk-pin [data-a=clkPunch][data-v=in]')) && /הדיווחים שלי/.test(v.text) && fine(v), { small: v.small, t: v.text.slice(0, 200) });
  await page.click('#clk-pin [data-a=clkPunch][data-v=in]'); await H.settle(page, 600);
  const p1 = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'punch').pop();
  check('1א כניסה → punch act in, בלי מיקום ובלי uid', p1 && p1.d.act === 'in' && p1.d.lat === undefined && p1.d.uid === undefined, p1);
  await home(page); await H.settle(page, 300);
  check('1ב אחרי כניסה: "יציאה" ו"יציאה להפסקה"', !!(await page.$('#clk-pin [data-v=out]')) && !!(await page.$('#clk-pin [data-v=bs]')) && !(await page.$('#clk-pin [data-v=in]')));
  await page.click('#clk-pin [data-v=bs]'); await H.settle(page, 600); await home(page); await H.settle(page, 300);
  check('1ג בהפסקה: "חזרה מהפסקה" ו"יציאה"', !!(await page.$('#clk-pin [data-v=be]')) && !!(await page.$('#clk-pin [data-v=out]')));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('clkMy'); }); await H.settle(page, 700);
  v = await q(page);
  await shot(page, 'clock-my');
  check('2 הדיווחים שלי: חודש, יום, שעות, "בקשת תיקון", "דיווח חסר"', /נובמבר 2026/.test(v.text) && /10:30/.test(v.text) && /בקשת תיקון/.test(v.text) && /דיווח חסר/.test(v.text) && fine(v), { small: v.small, t: v.text.slice(0, 300) });
  await page.click('[data-a=clkReqNew][data-id=w_1]'); await H.settle(page, 300);
  await page.fill('#dlg input[name=in]', '07:50'); await page.fill('#dlg input[name=note]', 'הגעתי מוקדם');
  await page.click('#dlg form[data-f=clkReqF] button'); await H.settle(page, 500);
  const rq = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'req').pop();
  check('2א בקשת תיקון → req עם rid, יום, שעה וסיבה', rq && rq.d.rid === 'w_1' && rq.d.day === '2026-11-02' && rq.d.in === '07:50' && rq.d.note === 'הגעתי מוקדם', rq);
  check('2ב לעובד אין משבצת מנהל', await page.evaluate(() => !window.clkTile()));
  check('3 בלי שגיאות JS (עובד)', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
  // ---- עובד, טלפון עם מיקום ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'w', { m: { gps: true } }, calls));
  await home(page); await H.settle(page, 600); await home(page); await H.settle(page, 300);
  check('4 מיקום: הסבר "עד 100 מטר"', /100 מטר/.test((await q(page)).text));
  await page.click('#clk-pin [data-a=clkPunch][data-v=in]'); await H.settle(page, 800);
  const p2 = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'punch').pop();
  check('4א כניסה עם מיקום → lat/lng/acc נשלחים לשרת (המרחק נבדק בשרת)', p2 && Math.abs(p2.d.lat - 31.75) < 1e-6 && Math.abs(p2.d.lng - 34.99) < 1e-6 && p2.d.acc === 9, p2);
  check('4ב בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
  // ---- מנהל ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', { reqs: [{ id: 'q1', who: 'w', name: 'דנה', rid: 'w_1', day: '2026-11-02', in: IL('07:50') - 86400000, out: IL('19:00') - 86400000, note: 'הגעתי מוקדם', st: 'wait', at: T0 }] }, calls));
  check('5 מנהל: משבצת "שעון נוכחות" ב-+; אין משבצת עובד בבית', await page.evaluate(() => /שעון נוכחות/.test(window.clkTile()) && window.clkPin() === ''));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('clk'); }); await H.settle(page, 700);
  v = await q(page);
  await shot(page, 'clock-mgr-now');
  check('5א היום: מי בעבודה, שעה, מרחק מהסניף; לשוניות', /בעבודה עכשיו \(1\)/.test(v.text) && /דנה/.test(v.text) && /08:05/.test(v.text) && /23 מ׳ מהסניף/.test(v.text) && /דוח חודשי/.test(v.text) && /לטיפול/.test(v.text) && fine(v), { small: v.small, t: v.text.slice(0, 300) });
  await page.click('[data-a=clkTab][data-v=rep]'); await H.settle(page, 600);
  v = await q(page);
  await shot(page, 'clock-mgr-rep');
  check('6 דוח חודשי: סיכום לעובד, 125%, "(לא מאומת – לבדוק מול רו"ח)", ייצוא', /דנה/.test(v.text) && /10:30 שעות/.test(v.text) && /125% 1:54/.test(v.text) && /שבועיות 1:00/.test(v.text) && /מעל 42 שעות בשבוע/.test(v.text) && /לא מאומת – לבדוק מול רו"ח/.test(v.text) && /ייצוא לאקסל/.test(v.text) && /ייצוא ל-PDF/.test(v.text) && fine(v), { small: v.small, t: v.text.slice(0, 400) });
  const ex = await page.evaluate(async () => { const got = []; PayOut._xlsx = async (n, sh) => { got.push({ n, sh }); return { ok: true }; }; PayOut._pdf = async (n, sp) => { got.push({ n, sp }); return { ok: true }; };
    await ACT.clkExp(document.querySelector('[data-a=clkExp][data-v=xlsx]')); await ACT.clkExp(document.querySelector('[data-a=clkExp][data-v=pdf]')); return got; });
  check('6א ייצוא דרך הייצוא הקיים (PayOut): שם קובץ באנגלית, שורה לכל דיווח, סיכום', ex.length === 2 && /^[A-Za-z0-9_-]+$/.test(ex[0].n) && /Attendance_2026-11/.test(ex[0].n) && ex[0].sh['פירוט'].length === 2 && ex[0].sh['פירוט'][1][0] === 'דנה' && ex[1].sp.rows.length === 1 && /דוח שעות/.test(ex[1].sp.title), ex.map((x) => x.n));
  check('6א2 ייצוא: עמודות שבועיות ומנוחה/חג; דיווח מעל 16 שעות מסומן (אקסל: הערה, PDF: ⚠)', ex[0].sh['פירוט'][0].includes('שבועיות') && ex[0].sh['פירוט'][0].includes('מנוחה/חג') && /מעל 16 שעות/.test(ex[0].sh['פירוט'][1][14]) && /⚠/.test(ex[1].sp.rows[0][3]) && /מעל 16 שעות/.test(ex[0].sh['סיכום'][1][8]), [ex[0].sh['פירוט'][1], ex[1].sp.rows[0]]);
  // ייבוא לשכר: יום שיש בו כבר שורת שעות ידנית – אזהרה
  const imp = await page.evaluate(async () => { const T = []; const t0 = window.toast; window.toast = (m) => T.push(m); const s0 = save; save = () => {};
    S.subs.push({ id: 'sub_clk', name: 'דנה', pay: { uid: 'w' } }); if (!Array.isArray(S.wh)) S.wh = []; S.wh.push({ id: 'wh_m', sub: 'sub_clk', d: '2026-11-02', in: '08:00', out: '12:00', brk: 0 });
    const b = document.createElement('button'); b.dataset.sub = 'sub_clk'; b.dataset.m = '2026-11'; await ACT.clkPayImp(b); await new Promise((r) => setTimeout(r, 2800));
    const n = S.wh.filter((w) => w.sub === 'sub_clk').length; S.wh = S.wh.filter((w) => w.sub !== 'sub_clk'); S.subs = S.subs.filter((x) => x.id !== 'sub_clk'); window.toast = t0; save = s0; return { T, n }; });
  check('6א3 ייבוא שעות לשכר: נוספה שורה, ואזהרה על יום עם שורה ידנית', imp.n === 2 && imp.T.some((m) => /נוספו 1/.test(m)) && imp.T.some((m) => /שורת שעות ידנית/.test(m)), imp);
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('todo'); }); await H.settle(page, 600);
  v = await q(page);
  check('6ב "לטיפול" הכללי: שורה "בקשות תיקון לדיווחים" עם המספר', /בקשות תיקון לדיווחים/.test(v.text) && !!(await page.$('#main [data-a=clkGoReq]')), v.text.slice(0, 200));
  await page.click('#main [data-a=clkGoReq]'); await H.settle(page, 600);

  v = await q(page);
  check('7 לטיפול: בקשת תיקון עם אישור ודחייה', /הגעתי מוקדם/.test(v.text) && /אישור/.test(v.text) && /דחייה/.test(v.text) && fine(v), v.small);
  await page.click('[data-a=clkAns][data-id=q1][data-v="1"]'); await H.settle(page, 500);
  const an = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'ans').pop();
  check('7א אישור → ans id q1 ok true', an && an.d.id === 'q1' && an.d.ok === true, an);
  await page.click('[data-a=clkTab][data-v=emp]'); await H.settle(page, 600);
  await page.click('[data-a=clkEmpEd][data-uid=w]'); await H.settle(page, 300);
  v = await q(page);
  check('8 עובדים: שעון פעיל + אופני דיווח (טלפון / מיקום / טאבלט) + קוד', /השעון פעיל לעובד/.test(v.text) && /טלפון עם מיקום/.test(v.text) && /טאבלט בסניף/.test(v.text) && /קוד אישי/.test(v.text), v.text.slice(0, 200));
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f=clkEmpF]'); f.querySelector('[name=on]').checked = true; f.querySelector('[name=tab]').checked = true; f.querySelector('[name=gps]').checked = true; f.querySelector('[name=code]').value = '2580'; FRM.clkEmpF(f); });
  await H.settle(page, 500);
  const se = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'setEmp').pop();
  check('8א שמירה → setEmp עם on, m, code', se && se.d.uid === 'w' && se.d.on === true && se.d.m.tab === true && se.d.m.gps === true && se.d.m.ph === false && se.d.code === '2580', se);
  await page.click('[data-a=clkTab][data-v=cfg]'); await H.settle(page, 600);
  v = await q(page);
  await shot(page, 'clock-mgr-cfg');
  check('9 הגדרות: ימי עבודה, תקן, 125%, "לא מאומת", מיקום סניף, מצב טאבלט', /ימי עבודה בשבוע/.test(v.text) && /לא מאומת – לבדוק מול רו"ח/.test(v.text) && /השתמש במיקום הנוכחי/.test(v.text) && /הפוך מכשיר זה לשעון נוכחות/.test(v.text) && /תקן שבועי/.test(v.text) && /יום המנוחה/.test(v.text) && /חגים/.test(v.text) && fine(v), v.small);
  await page.fill('#clk-hol', '2026-12-25'); await page.click('[data-a=clkHolAdd]'); await H.settle(page, 500);
  const hl = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'setCfg').pop();
  check('9ב הוספת חג → setCfg עם רשימת התאריכים; מוצג ברשימה', hl && JSON.stringify(hl.d.hol) === '["2026-12-25"]' && !!(await page.$('[data-a=clkHolDel][data-v="2026-12-25"]')), hl);
  await page.click('form[data-f=clkCfgF] button:not([type=button])'); await H.settle(page, 500);
  const cf = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'setCfg').pop();
  check('9ג שמירת הגדרות → תקן שבועי, יום ושעות מנוחה, אחוז', cf && cf.d.wkh === 42 && cf.d.rd === 6 && cf.d.rS === '17:00' && cf.d.rE === '19:00' && cf.d.rr === 1.5 && cf.d.rest === true, cf && cf.d);
  await page.click('[data-a=clkPt][data-br=main]'); await H.settle(page, 800);
  const pt = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'setPt').pop();
  check('9א "השתמש במיקום הנוכחי" → setPt עם המיקום', pt && pt.d.br === 'main' && Math.abs(pt.d.lat - 31.75) < 1e-6, pt);
  // "לטיפול" הכללי – בקשה ממתינה
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('todo'); }); await H.settle(page, 600);
  check('10 "לטיפול" הכללי: אין בקשות שממתינות אחרי האישור – בלי שורה', !/בקשות תיקון לדיווחים/.test((await q(page)).text));
  // מצב טאבלט
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('clk'); }); await H.settle(page, 300);
  await page.evaluate(() => { localStorage.setItem('lpClkTab', JSON.stringify({ b: SY.bizId, br: 'main', n: 'העסק', at: 1 })); window.clkTabShow(); }); await H.settle(page, 300);
  v = await q(page, '#clk-tab');
  await shot(page, 'clock-tablet');
  check('11 טאבלט: מסך מלא, מקלדת ספרות, "יציאה ממצב שעון"; RTL, מגע ≥44', /הקישו את הקוד האישי/.test(v.text) && (await page.$$('#clk-tab [data-a=clkKey]')).length === 12 && /יציאה ממצב שעון/.test(v.text) && fine(v) && await page.evaluate(() => { const r = document.getElementById('clk-tab').getBoundingClientRect(); return r.width === innerWidth && r.height === innerHeight; }), v.small);
  const key = async (s) => { for (const k of s) await page.click(`#clk-tab [data-a=clkKey][data-k="${k}"]`); await page.click('#clk-tab [data-a=clkKey][data-k="✓"]'); await H.settle(page, 500); };
  await key('1111');
  v = await q(page, '#clk-tab');
  check('11א קוד שגוי – הודעת השרת מוצגת, בלי מעבר לפעולה', /קוד שגוי. נותרו 4 ניסיונות/.test(v.text) && !(await page.$('#clk-tab [data-a=clkTabAct]')), v.text.slice(0, 200));
  await key('2580');
  v = await q(page, '#clk-tab');
  check('11ב קוד נכון → שם העובד ופעולה', /שלום דנה/.test(v.text) && !!(await page.$('#clk-tab [data-a=clkTabAct][data-v=in]')));
  await page.click('#clk-tab [data-a=clkTabAct][data-v=in]'); await H.settle(page, 500);
  const tb = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'tab').pop();
  const tw = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'tabWho');
  check('11ג2 מזהה טאבלט קבוע (dev) נשלח בכל ניסיון', tw.length >= 2 && tw.every((c) => /^[A-Za-z0-9_-]{8,40}$/.test(c.d.dev || '') && c.d.dev === tw[0].d.dev) && tb && tb.d.dev === tw[0].d.dev, tw.map((c) => c.d.dev));
  check('11ג פעולה → tab עם הקוד, הפעולה והסניף; הודעת הצלחה', tb && tb.d.code === '2580' && tb.d.act === 'in' && tb.d.br === 'main' && /✓ דנה – כניסה/.test((await q(page, '#clk-tab')).text), tb);
  await page.click('#clk-tab [data-a=clkTabExit]'); await H.settle(page, 200);
  await key('9137');
  const tx = calls.filter((c) => c.n === 'clkApi' && c.d.op === 'tabExit').pop();
  check('11ד יציאה – רק דרך הקוד של המנהל (tabExit), והמסך נסגר', tx && tx.d.code === '9137' && !(await page.$('#clk-tab')) && await page.evaluate(() => !localStorage.getItem('lpClkTab')), tx);
  check('12 בלי שגיאות JS (מנהל)', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
  // ---- מכשיר שסומן כטאבלט: אחרי פתיחה והתחברות מסך השעון חוזר לבד (גם כשהתוספות נטענות אחרי ההתחברות) ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', { tab: true }, calls));
  await H.settle(page, 2500);
  check('12א טאבלט: אחרי פתיחה מחדש – מסך השעון מוצג לבד', !!(await page.$('#clk-tab')) && page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
  // ---- תוספת כבויה ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'w', { off: true }, calls));
  await home(page); await H.settle(page, 500);
  check('13 תוספת כבויה: אין משבצת, אין קריאה לשרת', !(await page.$('#clk-pin')) && !calls.some((c) => c.n === 'clkApi') && await page.evaluate(() => window.clkPin() === '' && window.clkTile() === ''));
  await ctx.close();
  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
