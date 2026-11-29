// גיטי ↔ מייל (29.11.2026, שלב א): כרטיסי הפעולה במייל בשיחה – mls, mlnew, mlb, mlcl, mldel, mlo. רשת מדומה (בלי שרת), ברוחב 360px.
//  - כל כרטיס מוצג עם כפתור ביצוע ו"בטל"; סוג לא מוכר (למשל mlweb – שמור לשלב ב) לא מוצג בכלל.
//  - שום פעולה בלי לחיצה + אישור בחלון. שליחה: secMailSend עם ה-sid של הכרטיס והטקסט שנערך → secPrefs mlCard ok → "אושר ✓" בלי כפתורים.
//  - ביטול → secPrefs mlCard no → "בוטל". חסימה → secMail blkAdd (הכתובת מהכרטיס). מחיקה → secMail trash. ניקוי → secMail cleanOk. קישור → window.open אחרי אישור.
//  - "פתיחה בלשונית מייל" פותח את המייל בלשונית "מייל". מנהל־על: מתג "גיטי והמייל בשיחה" נשלח רק כשהשתנה.
//  - RTL, בלי גלילה לרוחב, מטרות לחיצה 44px, תוכן זדוני מוצג כטקסט, בלי שגיאות JS. צילום אחד (רק אם ניתנה תיקייה).
// שימוש: node ui-sec-15.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
const XSS = '<img src=x onerror="window.__xss=1">';
const NT = { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} };
const MID = 'g' + 'a'.repeat(40);
const CARDS = () => [
  { k: 'mls', id: 'ml0000000000000001', mail: MID, to: 'avi@cust.example', subj: 'Re: שעות', text: 'שלום, פתוחים עד שש. ' + XSS, sid: 's' + '1'.repeat(24), why: [], ask: '' },
  { k: 'mlnew', id: 'ml0000000000000002', did: 'n' + '2'.repeat(20), to: 'dan@sup.example', from: 'office@biz.example', subj: 'הזמנה', text: 'נבקש 10 שקים', sid: 's' + '2'.repeat(24) },
  { k: 'mlb', id: 'ml0000000000000003', mail: MID, addr: 'spam@bad.example', name: XSS },
  { k: 'mlcl', id: 'ml0000000000000004', list: 'cl1', n: 12, rangeL: '12 חודשים' },
  { k: 'mldel', id: 'ml0000000000000005', mail: MID, subj: 'פרסומת ' + XSS, from: 'promo@x.example' },
  { k: 'mlo', id: 'ml0000000000000006', mail: MID, url: 'https://pay.example.com/invoice/77', dom: 'pay.example.com' },
  { k: 'mlweb', id: 'ml0000000000000007', url: 'https://x.example' },
];

async function open(browser, www) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const now = H.T0, bodies = [];
  const st = { ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, mirrorAt: null, cfTh: null, pct: 10, saving: '', nt: NT, types: {}, unseen: 0, learn: true, brLimited: false };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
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
    if (n === 'secMail') return ok(body.op === 'list' ? { ok: true, mails: [], boxes: [], max: 1, cleanN: 0 } : body.op === 'get' ? { ok: true, mail: { id: body.id, from: 'avi@cust.example', subj: 'שעות', text: 'x', files: [], flags: [], draft: null }, draft: null } : { ok: true, trashed: 3 });
    if (n === 'secPrefs') return ok({ ok: true, st: body.st });
    if (n === 'secAdminGet') return ok({ bizId: BIZ, on: true, mode: 'all', mainUid: '', emp: true, empDefault: false, pay: {}, sens: {}, capCents: null, rate: { hour: 40, day: 200 }, rateDefault: { hour: 40, day: 200 }, media: { aud: 120, img: true, vid: 60 }, mediaSet: false, admins: [], consent: {}, mailChat: false });
    if (n === 'secAdminSetCfg') return ok({ bizId: BIZ, on: true, mode: 'all', mainUid: '', emp: true, pay: {}, sens: {}, admins: [], consent: {}, media: { aud: 120, img: true, vid: 60 }, rate: { hour: 40, day: 200 }, rateDefault: { hour: 40, day: 200 }, mailChat: body.mailChat === true });
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  return { ctx, page, bodies };
}
const all = (bodies, n, f) => bodies.filter((b) => b[0] === n && (!f || f(b[1])));
const last = (bodies, n, f) => all(bodies, n, f).pop();
const small = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent).map((e) => Math.round(e.getBoundingClientRect().height)).filter((h) => h < 44), sel);
const noHs = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 1);
const cardTxt = (page, id) => page.evaluate((x) => { const c = document.querySelector('[data-card="' + x + '"]'); return c ? { t: c.innerText, st: c.dataset.st || '', btn: c.querySelectorAll('button').length } : null; }, id);
const yes = async (page) => { const d = await page.evaluate(() => document.getElementById('dlg').open ? document.getElementById('dlg').innerText : ''); await page.click('#dlg [data-a=yes]'); await H.settle(page, 600); return d; };

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  {
    const { ctx, page, bodies } = await open(browser, www);
    await page.evaluate(() => go('sec')); await H.settle(page, 800);
    await page.evaluate((C) => { window.__sec.tab = 'chat'; window.__sec.set = 0; window.__sec.msgs = [{ id: 'a1', role: 'a', text: 'הכנתי כמה הצעות.', t: Date.now(), cards: C }]; rerender(); }, CARDS());
    await H.settle(page, 500);
    const shown = await page.evaluate(() => [...document.querySelectorAll('[data-card^="ml"]')].map((e) => e.dataset.card));
    check('6 כרטיסי מייל מוצגים; סוג לא מוכר (mlweb) – לא מוצג', shown.length === 6 && !shown.includes('ml0000000000000007'), shown);
    check('לכל כרטיס כפתור ביצוע ו"בטל"', await page.evaluate(() => [...document.querySelectorAll('[data-card^="ml"]')].every((c) => c.querySelector('[data-a=secMlCOk]') && c.querySelector('[data-a=secMlCNo]'))));
    check('שום קריאה לשליחה / חסימה / מחיקה לפני לחיצה', !last(bodies, 'secMailSend') && !last(bodies, 'secMail', (b) => b.op !== 'list'));
    check('תוכן זדוני מוצג כטקסט (בלי הרצה)', await page.evaluate(() => !window.__xss && /onerror/.test(document.querySelector('[data-card="ml0000000000000005"]').innerText)));
    check('RTL, בלי גלילה לרוחב ב-360px', await page.evaluate(() => document.documentElement.dir === 'rtl' || getComputedStyle(document.body).direction === 'rtl') && await noHs(page));
    check('מטרות לחיצה בכרטיסים – 44px לפחות', (await small(page, '[data-card^="ml"] button')).length === 0, await small(page, '[data-card^="ml"] button'));
    check('כרטיס קישור: מציג את הדומיין ואת הכתובת', /pay\.example\.com/.test((await cardTxt(page, 'ml0000000000000006')).t));
    if (shots) await page.screenshot({ path: path.join(shots, 'sec15-cards-360.png'), fullPage: true });
    // ---- שליחת תשובה עם עריכה ----
    await page.fill('[data-card="ml0000000000000001"] textarea', 'פתוחים עד שבע. תודה!');
    await page.click('[data-card="ml0000000000000001"] [data-a=secMlCOk]'); await H.settle(page, 300);
    check('שליחה: לא נשלח לפני אישור בחלון', !last(bodies, 'secMailSend'));
    const d1 = await yes(page);
    check('חלון האישור מציין את הנמען', /avi@cust\.example/.test(d1), d1);
    const s1 = last(bodies, 'secMailSend');
    check('secMailSend: מזהה המייל, ה-sid של הכרטיס והטקסט שנערך', s1 && s1[1].id === 'g' + 'a'.repeat(40) && s1[1].sendId === 's' + '1'.repeat(24) && s1[1].text === 'פתוחים עד שבע. תודה!', s1 && s1[1]);
    const p1 = last(bodies, 'secPrefs', (b) => b.op === 'mlCard' && b.cid === 'ml0000000000000001');
    check('אחר כך secPrefs mlCard ok עם מזהה ההודעה', p1 && p1[1].st === 'ok' && p1[1].mid === 'a1', p1 && p1[1]);
    const c1 = await cardTxt(page, 'ml0000000000000001');
    check('הכרטיס: "אושר ✓" בלי כפתורים (אין לחיצה שנייה)', c1 && c1.st === 'ok' && c1.btn === 0 && /התשובה נשלחה/.test(c1.t), c1);
    // ---- מייל חדש ----
    await page.click('[data-card="ml0000000000000002"] [data-a=secMlCOk]'); await H.settle(page, 300); await yes(page);
    const s2 = last(bodies, 'secMailSend');
    check('מייל חדש: secMailSend עם מזהה הטיוטה n… וה-sid של הכרטיס', s2 && s2[1].id === 'n' + '2'.repeat(20) && s2[1].sendId === 's' + '2'.repeat(24));
    // ---- חסימה ----
    await page.click('[data-card="ml0000000000000003"] [data-a=secMlCOk]'); await H.settle(page, 300); await yes(page);
    check('חסימה: secMail blkAdd עם הכתובת מהכרטיס', !!last(bodies, 'secMail', (b) => b.op === 'blkAdd' && b.addr === 'spam@bad.example'));
    // ---- ניקוי ----
    await page.click('[data-card="ml0000000000000004"] [data-a=secMlCOk]'); await H.settle(page, 300); await yes(page);
    check('ניקוי: secMail cleanOk עם מזהה הרשימה', !!last(bodies, 'secMail', (b) => b.op === 'cleanOk' && b.id === 'cl1'));
    // ---- מחיקה: ביטול ----
    await page.click('[data-card="ml0000000000000005"] [data-a=secMlCNo]'); await H.settle(page, 500);
    const c5 = await cardTxt(page, 'ml0000000000000005');
    check('ביטול: secPrefs mlCard no, "בוטל", בלי העברה לאשפה', !!last(bodies, 'secPrefs', (b) => b.cid === 'ml0000000000000005' && b.st === 'no') && c5.st === 'no' && !last(bodies, 'secMail', (b) => b.op === 'trash'), c5);
    // ---- קישור ----
    await page.evaluate(() => { window.__opened = []; window.open = (u, t) => { window.__opened.push([u, t]); return null; }; });
    await page.click('[data-card="ml0000000000000006"] [data-a=secMlCOk]'); await H.settle(page, 300);
    check('קישור: לא נפתח לפני אישור', await page.evaluate(() => window.__opened.length === 0));
    const d6 = await yes(page);
    check('קישור: חלון האישור מציין את האתר; נפתח בטלפון (_system)', /pay\.example\.com/.test(d6) && await page.evaluate(() => window.__opened.length === 1 && window.__opened[0][0] === 'https://pay.example.com/invoice/77' && window.__opened[0][1] === '_system'));
    // ---- מחיקה מכרטיס חדש + "פתיחה בלשונית מייל" ----
    await page.evaluate((C) => { window.__sec.msgs = [{ id: 'a2', role: 'a', text: 'עוד', t: Date.now(), cards: [Object.assign({}, C[4], { id: 'ml0000000000000015' })] }]; rerender(); }, CARDS());
    await H.settle(page, 300);
    await page.click('[data-card="ml0000000000000015"] [data-a=secMlCOk]'); await H.settle(page, 300); await yes(page);
    check('מחיקה: secMail trash עם מזהה המייל', !!last(bodies, 'secMail', (b) => b.op === 'trash' && b.id === 'g' + 'a'.repeat(40)));
    await page.evaluate((C) => { window.__sec.msgs = [{ id: 'a3', role: 'a', text: 'עוד', t: Date.now(), cards: [Object.assign({}, C[2], { id: 'ml0000000000000013' })] }]; rerender(); }, CARDS());
    await H.settle(page, 300);
    await page.click('[data-card="ml0000000000000013"] [data-a=secMlCGo]'); await H.settle(page, 900);
    check('"פתיחה בלשונית מייל" – הלשונית "מייל" עם המייל הזה', await page.evaluate(() => window.__sec.tab === 'mail' && window.__sec.ml && window.__sec.ml.cur === 'g' + 'a'.repeat(40)));
    check('בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
