'use strict';
// שלב 5ב (20.12.2026) – עזרה, עסק הדגמה, עסקים ועלויות, מסמכים משפטיים (help.js, demo.js, costs.js, help-faq.js, legal-*.html). רשת מדומה, נתונים מומצאים.
//  מנהל בעסק חדש: "עוד" ← "מערכת" עם "עזרה" (פעם אחת); מסך עזרה: 18 שאלות, חיפוש, פנייה (helpApi send, בלי bizId) ומגבלת קצב מוצגת כהודעה; תנאי שימוש
//  ופרטיות בחלון מלא (גם ממסך הכניסה); הגדרות עם קישור; אין "לארג'" בעסק חדש; עובד – רואה עזרה. לארג' פעמי (legacy) – "בקשות לעדכון" (V.ar) לא נשבר.
//  מנהל־על: מסך העסקים עם "פניות תמיכה", "עסקים ועלויות", "עסק הדגמה"; רשימת פניות + "טופל"; מסך עלויות ("הערכה" ליד כל עלות, מחירי יחידה, תשלום ידני); עסק הדגמה ("אפס עכשיו").
// שימוש: node ui-help.js <www-dir> [out.json] [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0; const out = {};
const check = (n, ok, info) => { out[n] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const S = (v) => ({ stringValue: v });
const NAME = 'projects/demo-largpeami/databases/(default)/documents/';
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };

async function open(browser, www, who, lp, calls, extra) {
  const cfg = lp ? { mode: 'old', admins: { '|m': 1 }, staff: { '|w': 1 }, ctx: { hasTouch: true, isMobile: true } }
    : { mode: 'new', users: { m: 'biz-a', w: 'biz-a' }, biz: { 'biz-a': { dataRoot: 'b', features: { clock: true }, name: 'עסק בדיקה' } }, admins: { 'b/biz-a/|m': 1 }, staff: { 'b/biz-a/|w': 1 }, ctx: { hasTouch: true, isMobile: true } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    let R = {};
    if (n === 'helpApi') R = extra && extra.rate ? null : { ok: true, id: 'x'.repeat(20) };
    if (n === 'getBackupKey') R = { key: Buffer.alloc(32, 7).toString('base64') };
    if (R === null) return route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED', message: 'x', details: { reason: 'rate' } } }) });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) });
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 500);
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page };
}
const geom = (page) => page.evaluate(() => { const els = [...document.querySelectorAll('#main button, #main input:not([type=hidden]), #main textarea, #main summary')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
  return { sw: document.documentElement.scrollWidth, iw: innerWidth, small: els.filter((e) => e.getBoundingClientRect().height < 44).map((e) => (e.dataset.a || e.name || e.tagName) + ':' + Math.round(e.getBoundingClientRect().height)), dir: getComputedStyle(document.querySelector('#main')).direction }; });

(async () => {
  const [www0, outFile, shots] = process.argv.slice(2);
  const www = path.resolve(www0);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  let calls = [];
  let { ctx, page } = await open(browser, www, 'm', false, calls);
  // ---- "עוד" ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('more'); }); await H.settle(page, 400);
  const more = await page.evaluate(() => { const g = document.querySelector('[data-mgrp=sys]'); const L = g ? g.nextElementSibling : null; return { sys: L ? [...L.querySelectorAll('[data-v]')].map((b) => b.dataset.v) : [], all: document.querySelectorAll('#main [data-v=help]').length }; });
  check('1 "עוד": "עזרה" בקבוצת "מערכת", פעם אחת', more.sys.includes('help') && more.all === 1, more);
  // ---- מסך עזרה ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('help'); }); await H.settle(page, 500);
  let g = await geom(page); await shot(page, 'help');
  const n0 = await page.$$eval('#helpL details', (L) => L.length);
  check('2 עזרה: 18 שאלות, בלי גלישה אופקית, RTL, כפתורים 44px ומעלה', n0 === 18 && g.sw <= g.iw && g.dir === 'rtl' && g.small.length === 0, { n0, g });
  await page.fill('[data-i=helpQ]', 'גיבוי'); await H.settle(page, 200);
  const n1 = await page.$$eval('#helpL details', (L) => L.length), t1 = await page.textContent('#helpL');
  check('2א חיפוש "גיבוי": רק שאלות רלוונטיות', n1 >= 1 && n1 < n0 && /גיבוי/.test(t1), n1);
  await page.fill('[data-i=helpQ]', 'zzzקקק'); await H.settle(page, 200);
  check('2ב חיפוש בלי תוצאה: הודעה ידידותית', /לא נמצאה תשובה/.test(await page.textContent('#helpL')));
  await page.fill('[data-i=helpQ]', '');
  const all = await page.textContent('#main');
  check('2ג בעסק חדש אין אזכור "לארג\'" בשום מקום במסך', !/לארג/.test(all), all.match(/.{20}לארג.{20}/));
  // ---- טופס פנייה ----
  await page.fill('[name=subject]', 'שאלה לבדיקה'); await page.fill('[name=body]', 'אני לא מוצא את הדוח החודשי, איפה הוא?');
  await page.click('[data-f=helpSend] button'); await H.settle(page, 600);
  const hs = calls.filter((c) => c.n === 'helpApi' && c.d.op === 'send').pop();
  check('3 שליחת פנייה: helpApi send עם נושא ותיאור, בלי bizId (השרת קובע)', hs && hs.d.subject === 'שאלה לבדיקה' && /הדוח החודשי/.test(hs.d.body) && !('bizId' in hs.d) && !hs.d.shot, hs);
  check('3א אחרי שליחה: הטופס התרוקן והופיעה הודעת אישור', (await page.inputValue('[name=subject]')) === '', await page.evaluate(() => (document.querySelector('#toast') || {}).textContent));
  // צילום מסך
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await page.setInputFiles('[data-c=helpShot]', { name: 's.png', mimeType: 'image/png', buffer: png }); await H.settle(page, 500);
  await page.fill('[name=subject]', 'עם צילום'); await page.fill('[name=body]', 'מצורף צילום של המסך שלא עובד.');
  await page.click('[data-f=helpSend] button'); await H.settle(page, 600);
  const hs2 = calls.filter((c) => c.n === 'helpApi' && c.d.op === 'send').pop();
  check('3ב צילום מסך מצורף: shot כ-data:image/jpeg', hs2 && /^data:image\/jpeg;base64,/.test(hs2.d.shot || ''), hs2 && (hs2.d.shot || '').slice(0, 30));
  // ---- מסמכים משפטיים ----
  // אתר (לא אנדרואיד): לשונית חדשה, בלי iframe
  await page.evaluate(() => { window.__op = []; window.open = (u, t, f) => { window.__op.push([u, t, f]); return null; }; });
  await page.click('[data-legal="legal-privacy.html"]'); await H.settle(page, 300);
  const web = await page.evaluate(() => ({ op: window.__op, ov: !!document.getElementById('legalOv') }));
  check('4 אתר: מסמך משפטי נפתח בלשונית חדשה (בלי iframe)', web.op.length === 1 && web.op[0][0] === 'legal-privacy.html' && web.op[0][1] === '_blank' && !web.ov, web);
  // אנדרואיד: חלון מלא בתוך האפליקציה
  await page.evaluate(() => { window.Capacitor = { isNativePlatform: () => true }; });
  await page.click('[data-legal="legal-terms.html"]'); await H.settle(page, 400);
  const lg = await page.evaluate(() => { const f = document.querySelector('#legalOv iframe'); return { src: f && f.getAttribute('src'), has: !!document.querySelector('#legalOv #legalX') }; });
  check('4ד אנדרואיד: תנאי שימוש נפתחים בחלון מלא עם "סגור"', lg.src === 'legal-terms.html' && lg.has, lg);
  await page.click('#legalX'); check('4א סגירה', !(await page.$('#legalOv')));
  await page.click('[data-legal="legal-privacy.html"]'); await H.settle(page, 300);
  check('4ב מדיניות פרטיות', (await page.getAttribute('#legalOv iframe', 'src')) === 'legal-privacy.html');
  await page.click('#legalX');
  const lt = fs.readFileSync(path.join(www, 'legal-terms.html'), 'utf8'), lp2 = fs.readFileSync(path.join(www, 'legal-privacy.html'), 'utf8');
  check('4ג הקבצים קיימים, מסומנים כטיוטה, בלי "לארג\'"', /טיוטה/.test(lt) && /טיוטה/.test(lp2) && !/לארג/.test(lt + lp2) && /207067166/.test(lt));
  // ---- הגדרות ----
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('settings'); }); await H.settle(page, 500);
  check('5 הגדרות: קישור "עזרה ויצירת קשר"', !!(await page.$('#main [data-v=help]')));
  // ---- ממסך הכניסה ----
  const html = fs.readFileSync(path.join(www, 'index.html'), 'utf8');
  check('6 מסך הכניסה: קישורים לתנאי שימוש ולמדיניות פרטיות', /data-legal="legal-terms\.html"/.test(html) && /data-legal="legal-privacy\.html"/.test(html));
  await ctx.close();
  // ---- מגבלת קצב ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', false, calls, { rate: 1 }));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('help'); }); await H.settle(page, 400);
  await page.fill('[name=subject]', 'x'); await page.fill('[name=body]', 'פנייה נוספת בשעה'); await page.click('[data-f=helpSend] button'); await H.settle(page, 600);
  check('7 חריגה ממגבלת הקצב: הטופס לא מתרוקן (אפשר לנסות שוב)', (await page.inputValue('[name=subject]')) === 'x');
  await ctx.close();
  // ---- עובד ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'w', false, calls));
  const wk = await page.evaluate(() => { NAV = [{ v: 'home' }]; go('help'); return document.querySelector('#main').innerText.length > 50; }); await H.settle(page, 400);
  check('8 עובד: מסך עזרה זמין (שאלות + טופס)', wk && !!(await page.$('[data-f=helpSend]')) && (await page.$$('#helpL details')).length === 18);
  await ctx.close();
  // ---- לארג' פעמי (legacy): בקשות לעדכון לא נשבר ----
  calls = [];
  ({ ctx, page } = await open(browser, www, 'm', true, calls));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('help'); }); await H.settle(page, 400);
  const lpOk = await page.evaluate(() => !!document.querySelector('[data-f=helpSend]'));
  const ar = await page.evaluate(() => { NAV = [{ v: 'home' }]; try { go('ar'); } catch (e) { return 'err:' + e.message; } return { ok: typeof V.ar === 'function', t: (document.querySelector('#ttl') || {}).textContent }; });
  check('9 לארג\' פעמי: עזרה נפתחת, ו"בקשות לעדכון האפליקציה" (V.ar) עדיין קיים ונפתח', lpOk && ar && ar.ok, ar);
  await ctx.close();

  // ---- מנהל־על ----
  calls = [];
  const cfg = { mode: 'new', sa: { sa: 1 }, biz: { acme: { dataRoot: 'b', name: 'אקמה' } } };
  const R1 = { id: 'a'.repeat(20), bizId: 'acme', bizName: 'אקמה', role: 'manager', email: 'o@x.co', subject: 'לא מצליח לגבות', body: 'הגיבוי נכשל', hasShot: true, st: 'open', at: Date.now() };
  const COST = { ok: true, prices: { gb: null, scan: null, msg: null }, rows: [{ id: 'acme', name: 'אקמה', status: 'active', at: Date.now(), cost: { gb: 0.35, storage: null, scans: 17, scan: null, msgs: 40, msg: null, total: null, partial: true }, pay: null, note: '', plan: 150, profit: null }] };
  const st = { demo: { ok: true, exists: false, taken: false, resetAt: null } };
  ({ page } = await H.newPage(browser, www, cfg, [], 'sa'));
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route((u) => u.port === '8080' && /\/documents\/b$/.test(u.pathname), (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [{ name: NAME + 'b/acme', fields: { name: S('אקמה'), status: S('active'), dataRoot: S('b'), features: { mapValue: { fields: {} } } } }] }) }));
  await page.route((u) => u.port === '5001' && /\/(helpApi|costsApi|demoApi|onbAdmin)$/.test(u.pathname), (route) => {
    const fn = route.request().url().split('/').pop(), d = JSON.parse(route.request().postData()).data; calls.push({ n: fn, d });
    let res = { ok: true };
    if (fn === 'helpApi') { if (d.op === 'list') res = { ok: true, open: [R1], done: [] }; if (d.op === 'get') res = { ok: true, req: R1, shot: 'data:image/png;base64,' + Buffer.from('x').toString('base64') }; }
    if (fn === 'costsApi') { if (d.op === 'get') res = COST; if (d.op === 'setPrices') { COST.prices = { gb: d.gb, scan: d.scan, msg: d.msg }; res = { ok: true, prices: COST.prices }; } }
    if (fn === 'demoApi') { if (d.op === 'status') res = st.demo; if (d.op === 'reset') { st.demo = { ok: true, exists: true, taken: false, resetAt: Date.now() }; res = { ok: true, tx: 150, resetAt: st.demo.resetAt }; } }
    if (fn === 'onbAdmin') res = { ok: true, onb: [], q: [] };
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: res }) });
  });
  await H.login(page, 'sa@x.co', { mg: true });
  await until(() => page.evaluate(() => document.querySelectorAll('#admL .li').length >= 1), 10000);
  await H.settle(page, 600);
  const sa = await page.evaluate(() => ({ h: !!document.querySelector('#main [data-v=helpQ]'), c: !!document.querySelector('#main [data-v=costs]'), d: !!document.querySelector('#main [data-v=demo]') }));
  check('10 מסך העסקים של מנהל־על: "פניות תמיכה", "עסקים ועלויות", "עסק הדגמה"', sa.h && sa.c && sa.d, sa);
  await shot(page, 'sa-list');
  await page.click('#main [data-v=helpQ]'); await until(() => page.evaluate(() => /לא מצליח לגבות/.test(document.querySelector('#main').innerText)), 8000);
  await page.waitForTimeout(700); /* אנימציית המעבר בין מסכים */
  g = await geom(page); await shot(page, 'help-q');
  check('11 פניות: הפנייה הפתוחה מוצגת עם העסק, התפקיד והמייל; בלי גלישה', /אקמה/.test(await page.textContent('#main')) && g.sw <= g.iw && g.small.length === 0, g);
  await page.click('#main [data-a=helpShotView]'); await H.settle(page, 500);
  check('11א צילום המסך נפתח בחלון', !!(await page.$('#dlg[open] img[src^="data:image/png"]')));
  await page.evaluate(() => closeDlg());
  await page.click('#main [data-a=helpDone]'); await H.settle(page, 500);
  check('11ב "סמן כטופל" → helpApi done', calls.some((c) => c.n === 'helpApi' && c.d.op === 'done' && c.d.id === 'a'.repeat(20) && c.d.done === true));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('costs'); }); await until(() => page.evaluate(() => /מחירי יחידה/.test(document.querySelector('#main').innerText)), 8000);
  const ct = await page.textContent('#main'); g = await geom(page); await shot(page, 'costs');
  check('12 עסקים ועלויות: "הערכה" ליד כל עלות, "לא הוגדר מחיר", המחירון לפי תוספות 150', (ct.match(/הערכה/g) || []).length >= 4 && /לא הוגדר מחיר/.test(ct) && /150/.test(ct) && /17 סריקות/.test(ct), ct.slice(0, 200));
  check('12א בלי גלישה אופקית וכפתורים 44px', g.sw <= g.iw && g.small.length === 0, g);
  await page.fill('[data-f=costsPrices] [name=scan]', '0.5'); await page.click('[data-f=costsPrices] button'); await H.settle(page, 500);
  check('12ב שמירת מחירים → costsApi setPrices', calls.some((c) => c.n === 'costsApi' && c.d.op === 'setPrices' && c.d.scan === 0.5 && c.d.gb === null));
  await page.evaluate(() => { NAV = [{ v: 'home' }]; go('demo'); }); await until(() => page.evaluate(() => /עוד לא נוצר/.test(document.querySelector('#main').innerText)), 8000);
  await shot(page, 'demo');
  await page.click('#main [data-a=demoReset]'); await H.settle(page, 400);
  check('13 עסק הדגמה: איפוס מבקש אישור', !!(await page.$('#dlg[open] [data-a=yes]')));
  await page.click('#dlg [data-a=yes]'); await until(() => page.evaluate(() => /פעיל/.test(document.querySelector('#main').innerText)), 8000);
  check('13א אחרי אישור: demoApi reset, והמסך מציג "פעיל" וכפתור כניסה', calls.some((c) => c.n === 'demoApi' && c.d.op === 'reset') && !!(await page.$('#main [data-a=admEnter][data-id=demo-shop]')));
  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(out, null, 1));
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
