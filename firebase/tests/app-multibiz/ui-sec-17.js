'use strict';
// גיטי – תיבת הכתיבה (16.12.2026): רענון ברקע בזמן הקלדה לא מוחק את הטקסט ולא מוציא מהתיבה; טיוטה נשמרת גם במעבר לשונית / מסך;
// אחרי שליחה התיבה ריקה; התיבה גדלה עם הטקסט עד חצי מהמסך. רשת מדומה (בלי שרת ובלי AI).
// שימוש: node ui-sec-17.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o';
const FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };

async function open(browser, www, o) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: o.w || 360, height: o.h || 740 } } };
  const calls = []; const bodies = [];
  const st = Object.assign({ ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, mirror: true, mirrorAt: null, cfTh: null, pct: 42, saving: '' }, o.state || {});
  const { ctx, page } = await H.newPage(browser, www, cfg, [], who);
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); calls.push(n);
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok(st);
    if (n === 'secChatLoad') return ok({ ok: true, msgs: [] });
    if (n === 'secChat') return ok(o.reply ? o.reply(body) : { ok: true, reply: 'ההכנסות החודש 1,000.50 [1] ₪.', mode: 'ok', src: [{ k: 'getMonthSummary', l: 'סיכום חודש 2026-11 · נתוני המכשיר', at: H.T0, s: 'home' }, { k: 'getOpenInvoices', l: 'חשבוניות לתשלום · נתוני המכשיר', at: H.T0, s: 'due' }], ideas: [{ key: 'catUp:ספקים:2026-10', seen: 'הוצאות ספקים עלו' }], th: 3000, pct: 43, saving: false });
    if (n === 'secPrefs') return ok(Object.assign({ ok: true }, body));
    if (n === 'secMirrorPut') return ok({ ok: true, at: Date.now() });
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 800);
  return { ctx, page, calls, bodies, st };
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();

  const LONG = Array.from({ length: 9 }, (_, i) => 'שורה ' + (i + 1) + ' של נתונים שכתבתי לגיטי').join('\n');
  const Q = '#secForm textarea[name=q]';
  const st = (page) => page.evaluate((Q) => { const t = document.querySelector(Q); return t && { v: t.value, f: document.activeElement === t, s: t.selectionStart, h: t.offsetHeight, sh: t.scrollHeight, ch: t.clientHeight, b: Math.round(t.getBoundingClientRect().bottom), same: t === window.__t0, ih: innerHeight, sx: document.documentElement.scrollWidth - innerWidth }; }, Q);
  for (const [w, h] of [[360, 740], [320, 400]]) {
    const { ctx, page, bodies } = await open(browser, www, { w, h });
    await page.evaluate(() => go('sec')); await H.settle(page, 600);
    const h0 = (await st(page)).h;
    await page.click(Q); await page.keyboard.type('שלום לכולם'); await page.keyboard.press('Home');
    await page.evaluate((Q) => { window.__t0 = document.querySelector(Q); }, Q);
    await page.evaluate(() => rerender()); await H.settle(page, 200);
    let r = await st(page);
    check(`${w}: רענון ברקע בזמן הקלדה – הטקסט, הסמן והתיבה נשארים`, r.v === 'שלום לכולם' && r.f && r.s === 0 && r.same, r);
    await page.keyboard.type('א'); check(`${w}: ממשיכים להקליד באותו מקום`, (await st(page)).v === 'אשלום לכולם');
    await page.evaluate(() => { document.activeElement.blur(); rerender(); });
    check(`${w}: רענון אחרי יציאה מהתיבה (גלילה) – הטקסט נשאר`, (await st(page)).v === 'אשלום לכולם');
    await page.evaluate(() => { ACT.secTab({ dataset: { v: 'log' } }); }); await H.settle(page, 300);
    await page.evaluate(() => { ACT.secTab({ dataset: { v: 'chat' } }); }); await H.settle(page, 300);
    check(`${w}: מעבר ללשונית אחרת וחזרה – הטקסט נשאר`, ((await st(page)) || {}).v === 'אשלום לכולם');
    await page.evaluate(() => { tab('home'); }); await H.settle(page, 300); await page.evaluate(() => go('sec')); await H.settle(page, 400);
    check(`${w}: יציאה לבית וחזרה – הטקסט נשאר`, ((await st(page)) || {}).v === 'אשלום לכולם');
    await page.click(Q); await page.fill(Q, LONG); await H.settle(page, 200); r = await st(page);
    const cap = Math.max(120, Math.floor(r.ih * 0.5));
    check(`${w}: התיבה גדלה עם הטקסט`, r.h > h0 && (r.sh <= r.ch + 1 || Math.abs(r.h - cap) <= 2) && r.sx <= 0, { h0, r });
    if (shots) await page.screenshot({ path: path.join(shots, `giti-long-${w}.png`) });
    await page.evaluate(() => rerender()); await H.settle(page, 200);
    const r2 = await st(page); check(`${w}: הגובה נשמר אחרי רענון`, Math.abs(r2.h - r.h) <= 1 && r2.v === LONG && r2.f, r2);
    await page.click('#secForm button[value=n]'); await H.settle(page, 900); r = await st(page);
    const sent = bodies.filter((b) => b[0] === 'secChat');
    check(`${w}: אחרי שליחה – נשלח הכול, התיבה ריקה וחזרה לגודל רגיל`, sent.length === 1 && sent[0][1].text === LONG && r.v === '' && r.h <= h0, { n: sent.length, r, h0 });
    await page.click(Q); await page.keyboard.type('שאלה שנייה'); await page.keyboard.press('Enter'); await page.keyboard.type('ב\nג\nד\nה\nו\nז');
    await page.evaluate(() => { __sec.msgs.push({ role: 'a', id: 'zz', text: 'תשובה שהגיעה ברקע' }); rerender(); }); await H.settle(page, 250); r = await st(page);
    check(`${w}: תשובה מגיעה בזמן הקלדה – מוצגת, וההקלדה נשארת גלויה`, r.f && /^שאלה שנייה\nב/.test(r.v) && r.b <= r.ih && /תשובה שהגיעה ברקע/.test(await page.evaluate(() => document.getElementById('secChat').innerText)), r);
    if (shots) await page.screenshot({ path: path.join(shots, `giti-chat-${w}.png`) });
    check(`${w}: אין כפילויות במסך`, await page.evaluate(() => ['secForm', 'secTabs', 'secChat'].every((i) => document.querySelectorAll('#' + i).length === 1) && document.querySelectorAll('.sl,.sl-top,.sl-send').length === 3));
    check(`${w}: בלי שגיאות JS`, page.__errors.length === 0, page.__errors);
    await ctx.close();
  }
  await browser.close();
  console.log(fail ? `\n${fail} נכשלו` : '\nהכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
