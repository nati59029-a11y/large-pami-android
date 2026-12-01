// גיטי – רשימת מוצרים ופתק מחיר לדוגמה (1.12.2026): רשת מדומה (בלי שרת), ברוחב 360px.
//  - כרטיס "מייל חדש" (mlnew) עם קבצים מצורפים: שורת "קובץ מצורף" לכל קובץ וכפתור "הצגה" → secMail op:'attView' { did, att } → ה-PDF נפתח בתצוגה.
//    כרטיס בלי att – בדיוק כמו קודם (בלי שורת קובץ, why מוצג). שליחה – secMailSend כמו קודם (הקבצים בשרת, לא נשלחים מהמכשיר).
//  - סבב 2: קובץ שגיטי הכינה בלי מייל – כרטיס "הצגה" בתשובה (files) → secPrefs op:'attGet' { id } → ה-PDF נפתח; פג תוקף – הודעה; מזהה לא תקין – לא מוצג.
//  - "התור של נתי" (saq, מנהל־על): לשונית "בקשות שגיטי לא ביצעה" – נטענת רק כשפותחים אותה (secAppQ op:'unmet'), "סגור" → unmetClose; שרת ישן (bad-op) – "עוד לא זמין".
//  - RTL, בלי גלילה לרוחב, מטרות לחיצה 44px (כפתורי הכרטיס), תוכן זדוני מוצג כטקסט, בלי שגיאות JS. צילום אחד לכל מסך (רק אם ניתנה תיקייה).
// שימוש: node ui-sec-16.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true, shelf: true };
const XSS = '<img src=x onerror="window.__xss=1">';
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
const A1 = 'a' + '1'.repeat(20), A2 = 'a' + '2'.repeat(20), DID = 'n' + '3'.repeat(20);
// PDF קטן ותקין (עמוד אחד) – לתצוגה
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 279 78]>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000052 00000 n \n0000000101 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n164\n%%EOF\n', 'latin1').toString('base64');
const CARDS = () => [
  { k: 'mlnew', id: 'ml0000000000000021', did: DID, to: 'dan@shop.example', from: 'office@biz.example', subj: 'רשימת מוצרי אפייה', text: 'שלום, מצורפים הקבצים.', sid: 's' + '3'.repeat(24),
    att: [{ id: A1, fn: 'רשימת מוצרים - מוצרי אפייה.pdf' }, { id: A2, fn: 'פתק מחיר - ' + XSS + '.pdf' }], why: ['מצורף: רשימת מוצרים - מוצרי אפייה.pdf', 'מצורף: פתק'] },
  { k: 'mlnew', id: 'ml0000000000000022', did: 'n' + '4'.repeat(20), to: 'dan@sup.example', from: 'office@biz.example', subj: 'הזמנה', text: 'נבקש 10 שקים', sid: 's' + '4'.repeat(24), why: ['הערה ישנה'] },
];
const UNMET = () => [
  { id: 'u0000000000001', t: H.T0 - 3600e3, biz: BIZ, bizName: 'עסק בדיקה', name: 'רותי', text: 'תזמיני לי מונית ' + XSS, why: ['noFeature'], tools: [], st: 'open' },
  { id: 'u0000000000002', t: H.T0 - 7200e3, biz: BIZ, bizName: 'עסק בדיקה', name: 'רותי', text: 'מה המוצרים?', why: ['notAvail'], tools: ['getProducts'], st: 'open' },
];

async function open(browser, www, S) {
  const who = S.sa ? 'sa1' : 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: S.sa ? { [who]: 1 } : {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const now = H.T0, bodies = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0, learn: true, brLimited: false };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  const bad = (route, reason) => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'x', details: { reason } } }) });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secGoogle') return ok({ ok: true, configured: true, max: 3, boxes: [{ id: 'b1', addr: 'office@biz.example', st: 'ok', clean: true }], cal: { connected: false } });
    if (n === 'secWaCfg') return ok({ ok: true, connected: false });
    if (n === 'cxBotTok') return ok({ dev: null, runs: [] });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [], more: false });
    if (n === 'secLearn') return ok(body.op === 'eyes' ? { ok: true, since: now - 864e5, now, today: '2026-11-03', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {} } : { ok: true, items: [], rules: [] });
    if (n === 'secMailSend') return ok({ ok: true, id: body.id });
    if (n === 'secMail' && body.op === 'attView') return ok({ ok: true, fn: 'פתק.pdf', mime: 'application/pdf', b64: PDF });
    if (n === 'secMail') return ok(body.op === 'list' ? { ok: true, mails: [], boxes: [], max: 1, cleanN: 0 } : { ok: true });
    if (n === 'secPrefs' && body.op === 'attGet') return S.old ? bad(route, 'bad-op') : body.id === A2 ? bad(route, 'att-missing') : ok({ ok: true, fn: 'מדבקה - עוגת שמרים.pdf', mime: 'application/pdf', b64: PDF });
    if (n === 'secPrefs') return ok({ ok: true, st: body.st });
    if (n === 'secChat') return ok({ ok: true, id: 'a9', reply: 'הכנתי מדבקה לעוגת שמרים.', mode: 'ok', src: [], cards: [], files: [{ id: A1, fn: 'מדבקה - עוגת שמרים.pdf' }, { id: A2, fn: 'פתק מחיר - ' + XSS + '.pdf' }, { id: '../bad', fn: 'x.pdf' }], pct: 10, saving: false });
    if (n === 'secAppQ' && (body.op === 'unmet' || body.op === 'unmetClose') && S.old) return bad(route, 'bad-op');
    if (n === 'secAppQ' && body.op === 'unmet') return ok({ ok: true, L: UNMET() });
    if (n === 'secAppQ' && body.op === 'unmetClose') return ok({ ok: true, item: Object.assign(UNMET().find((x) => x.id === body.id) || {}, { st: 'closed' }) });
    if (n === 'secAppQ') return ok({ ok: true, L: [] });
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  return { ctx, page, bodies };
}
const all = (bodies, n, f) => bodies.filter((b) => b[0] === n && (!f || f(b[1])));
const last = (bodies, n, f) => all(bodies, n, f).pop();
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 40), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const cardTxt = (page, id) => page.evaluate((x) => { const c = document.querySelector('[data-card="' + x + '"]'); return c ? { t: c.innerText, att: c.querySelectorAll('[data-a=secMlAtt]').length } : null; }, id);

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  // ---- כרטיס מייל חדש עם קבצים מצורפים ----
  {
    const { ctx, page, bodies } = await open(browser, www, {});
    await page.evaluate(() => go('sec')); await H.settle(page, 800);
    await page.evaluate((C) => { window.__sec.tab = 'chat'; window.__sec.set = 0; window.__sec.msgs = [{ id: 'a1', role: 'a', text: 'הכנתי מייל עם הרשימה ופתק לדוגמה.', t: Date.now(), cards: C }]; rerender(); }, CARDS());
    await H.settle(page, 500);
    const c1 = await cardTxt(page, 'ml0000000000000021'), c2 = await cardTxt(page, 'ml0000000000000022');
    check('כרטיס עם קבצים: שורת "קובץ מצורף" וכפתור "הצגה" לכל קובץ', c1 && c1.att === 2 && (c1.t.match(/קובץ מצורף/g) || []).length === 2 && /רשימת מוצרים - מוצרי אפייה\.pdf/.test(c1.t), c1);
    check('כרטיס עם קבצים: why ("מצורף: …" לגרסה ישנה) לא מוצג פעמיים', c1 && !/מצורף: פתק/.test(c1.t), c1 && c1.t);
    check('כרטיס בלי קבצים – כמו קודם (בלי שורת קובץ, why מוצג)', c2 && c2.att === 0 && !/קובץ מצורף/.test(c2.t) && /הערה ישנה/.test(c2.t), c2);
    check('שם קובץ זדוני מוצג כטקסט (בלי הרצה)', await page.evaluate(() => !window.__xss && /onerror/.test(document.querySelector('[data-card="ml0000000000000021"]').innerText)));
    check('RTL, בלי גלילה לרוחב ב-360px', await page.evaluate(() => getComputedStyle(document.body).direction === 'rtl') && await noHs(page));
    check('מטרות לחיצה בכרטיסים – 40px לפחות', (await small(page, '[data-card^="ml"] button')).length === 0, await small(page, '[data-card^="ml"] button'));
    check('שום קריאה לשרת לפני לחיצה', !last(bodies, 'secMail', (b) => b.op === 'attView') && !last(bodies, 'secMailSend'));
    if (shots) await page.screenshot({ path: path.join(shots, 'sec16-att-card-360.png'), fullPage: true });
    await page.click(`[data-card="ml0000000000000021"] [data-a=secMlAtt][data-f="${A2}"]`); await H.settle(page, 1500);
    const v = last(bodies, 'secMail', (b) => b.op === 'attView');
    check('"הצגה": secMail attView עם מזהה הטיוטה ומזהה הקובץ', v && v[1].did === DID && v[1].att === A2, v && v[1]);
    check('"הצגה": ה-PDF נפתח בתצוגה', await page.evaluate(() => !!document.getElementById('viewer')));
    await page.evaluate(() => { if (typeof vwClose === 'function') vwClose(); }); await H.settle(page, 300);
    await page.click('[data-card="ml0000000000000021"] [data-a=secMlCOk]'); await H.settle(page, 300);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
    const s = last(bodies, 'secMailSend');
    check('שליחה: secMailSend עם מזהה הטיוטה וה-sid בלבד (הקבצים נשארים בשרת)', s && s[1].id === DID && s[1].sendId === 's' + '3'.repeat(24) && Object.keys(s[1]).sort().join() === 'id,sendId,text', s && s[1]);
    check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
    await ctx.close();
  }
  // ---- סבב 2: כרטיס קובץ בתשובה (בלי מייל) ----
  {
    const { ctx, page, bodies } = await open(browser, www, {});
    await page.evaluate(() => go('sec')); await H.settle(page, 800);
    await page.evaluate(() => { window.__sec.tab = 'chat'; window.__sec.set = 0; window.__sec.msgs = []; rerender(); }); await H.settle(page, 300);
    await page.evaluate(() => window.__secAsk('תכיני מדבקה לעוגת שמרים', false)); await H.settle(page, 900);
    const fc = await page.evaluate(() => [...document.querySelectorAll('#secChat .secmsg.a [data-a=secAtt]')].map((b) => [b.dataset.id, b.closest('.card').innerText]));
    check('תשובה עם קבצים: כרטיס "הצגה" לכל קובץ תקין (מזהה לא תקין – לא מוצג)', fc.length === 2 && fc[0][0] === A1 && /מדבקה - עוגת שמרים\.pdf/.test(fc[0][1]), fc);
    check('שם קובץ זדוני מוצג כטקסט', await page.evaluate(() => !window.__xss));
    check('בלי קריאה לשרת לפני לחיצה', !last(bodies, 'secPrefs', (b) => b.op === 'attGet'));
    check('מטרות לחיצה – 40px לפחות, בלי גלילה לרוחב', (await small(page, '[data-a=secAtt]')).length === 0 && await noHs(page));
    if (shots) await page.screenshot({ path: path.join(shots, 'sec16-file-card-360.png'), fullPage: true });
    await page.click(`[data-a=secAtt][data-id="${A1}"]`); await H.settle(page, 1500);
    const g = last(bodies, 'secPrefs', (b) => b.op === 'attGet');
    check('"הצגה": secPrefs attGet עם מזהה הקובץ בלבד', g && g[1].id === A1 && Object.keys(g[1]).sort().join() === 'id,op', g && g[1]);
    check('"הצגה": ה-PDF נפתח בתצוגה', await page.evaluate(() => !!document.getElementById('viewer')));
    await page.evaluate(() => { if (typeof vwClose === 'function') vwClose(); window.__toasts && (window.__toasts.length = 0); }); await H.settle(page, 300);
    await page.click(`[data-a=secAtt][data-id="${A2}"]`); await H.settle(page, 800);
    check('קובץ שפג תוקפו: הודעה "כבר לא זמין"', await page.evaluate(() => /כבר לא זמין/.test(document.body.innerText + JSON.stringify(window.__toasts || []))));
    check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
    await ctx.close();
  }
  // ---- התור של נתי: לשונית "בקשות שגיטי לא ביצעה" ----
  {
    const { ctx, page, bodies } = await open(browser, www, { sa: true });
    await page.evaluate(() => go('saq')); await H.settle(page, 800);
    check('הלשוניות מוצגות; הרשימה לא נטענת לפני שפותחים את הלשונית', await page.evaluate(() => !!document.querySelector('[data-a=saqTab][data-v=un]')) && !last(bodies, 'secAppQ', (b) => b.op === 'unmet'));
    await page.click('[data-a=saqTab][data-v=un]'); await H.settle(page, 800);
    check('פתיחת הלשונית: secAppQ op:unmet (פתוחות)', !!last(bodies, 'secAppQ', (b) => b.op === 'unmet' && b.st === 'open'));
    const txt = await page.evaluate(() => document.querySelector('main, #app, body').innerText);
    check('הרשימה: טקסט, עסק, שם, סיבה וכלי', /תזמיני לי מונית/.test(txt) && /עסק בדיקה/.test(txt) && /רותי/.test(txt) && /תכונה שלא קיימת/.test(txt) && /getProducts/.test(txt), txt.slice(0, 300));
    check('תוכן זדוני מוצג כטקסט', await page.evaluate(() => !window.__xss));
    check('בלי גלילה לרוחב ב-360px', await noHs(page));
    if (shots) await page.screenshot({ path: path.join(shots, 'sec16-unmet-360.png'), fullPage: true });
    await page.click('[data-a=saqUnClose][data-id="u0000000000001"]'); await H.settle(page, 300);
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
    check('"סגור" → unmetClose, והבקשה יורדת מהרשימה (פתוחות)', !!last(bodies, 'secAppQ', (b) => b.op === 'unmetClose' && b.id === 'u0000000000001') && await page.evaluate(() => !document.querySelector('[data-a=saqUnClose][data-id="u0000000000001"]')));
    await page.click('[data-a=saqTab][data-v=q]'); await H.settle(page, 500);
    check('חזרה ללשונית הפניות – הרשימה הרגילה (op:list)', !!last(bodies, 'secAppQ', (b) => b.op === 'list'));
    check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
    await ctx.close();
  }
  // ---- שרת ישן ----
  {
    const { ctx, page } = await open(browser, www, { sa: true, old: true });
    await page.evaluate(() => go('saq')); await H.settle(page, 600);
    await page.click('[data-a=saqTab][data-v=un]'); await H.settle(page, 800);
    check('שרת ישן (bad-op): "עוד לא זמין"', await page.evaluate(() => /עוד לא זמין/.test(document.body.innerText)));
    check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
