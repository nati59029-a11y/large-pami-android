'use strict';
// מסכי "מייל" ו"וואטסאפ" (www/mbx.js, 22.12.2026). רשת מדומה, בלי אמולטור: כפתורים לפי הרשאה, רשימה, שרשור, HTML זר בלי הרצת קוד,
// כתיבה ותשובה, שיחת וואטסאפ, שליחה, הודעה נכנסת בזמן אמת, חסימת שיחה, הגדרות גישה, צפייה בלבד, עובד בלי גישה = אין כפתור.
// שימוש: node ui-mbx.js <www-dir> [shots-dir]
const fs = require('fs'), path = require('path'), H = require('./harness');
const FT = { scan: true, shelf: true, feedback: true, tasks: true, suppliers: true, requests: true, cashClose: true, orders: true, groups: true, secretary: true };
let fail = 0; const check = (n, ok, i) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (i !== undefined && !ok ? ' | ' + JSON.stringify(i).slice(0, 300) : '')); };
const T = H.T0, PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const hid = (n) => 'm' + String(n).padStart(40, '0');
let S;
const seed = () => { S = { cats: [{ id: 'inv', n: 'חשבוניות וקבלות', s: 'inv' }, { id: 'promo', n: 'פרסומות וספאם', s: 'promo' }, { id: 'ali', n: 'אלי אקספרס' }], rules: [{ a: '@aliexpress.com', c: ['ali'] }], quota: 1, calls: [], inc: [], staff: [{ uid: 'w1', name: 'רחל כהן', mail: 'w', wa: 'r', mb: null }, { uid: 'w2', name: 'משה לוי', mail: '', wa: 'w', mb: null }], waDef: 'show', hid: [] }; };
const rows = [
  { id: 't1', subj: 'הזמנת כלים חד-פעמיים לאירוע', who: ['שרה פרידמן'], to: ['העסק'], snip: 'שלום, רציתי לדעת אם אפשר לקבל 200 צלחות זהב עד יום חמישי', t: T - 36e5, n: 2, un: true, star: false, att: true },
  { id: 't2', subj: 'חשבונית 10482', who: ['מפעלי נייר בע"מ'], to: ['העסק'], snip: 'מצורפת חשבונית עבור המשלוח האחרון', t: T - 9e6, n: 1, un: true, star: true, att: true },
  { id: 't3', subj: 'אישור מועד אספקה', who: ['דוד', 'אני'], to: ['דוד'], snip: 'תודה, המשלוח יגיע ביום שני בבוקר', t: T - 864e5, n: 4, un: false, star: false, att: false }];
const thread = { ok: true, L: [
  { id: 'a1', from: { n: 'שרה פרידמן', a: 'sara@example.com' }, to: [{ n: '', a: 'office@example.com' }], cc: [], bcc: [], rto: [], subj: rows[0].subj, t: T - 72e5, mid: '<a1@x.example>', refs: [], un: false, star: false, html: '', text: 'שלום, יש לכם צלחות זהב?', att: [] },
  { id: 'a2', from: { n: 'שרה פרידמן', a: 'sara@example.com' }, to: [{ n: '', a: 'office@example.com' }], cc: [{ n: 'רבקה', a: 'rivka@example.com' }], bcc: [], rto: [], subj: rows[0].subj, t: T - 36e5, mid: '<a2@x.example>', refs: ['<a1@x.example>'], un: true, star: false, text: '',
    html: '<div dir="rtl"><p>שלום רב,</p><p>רציתי לדעת אם אפשר לקבל <b>200 צלחות זהב</b> עד יום חמישי.</p><p><a href="https://example.com/x">קישור</a></p><img src="x" onerror="parent.__pwn=1"><script>parent.__pwn=1</script></div>', att: [{ id: 'AT1', fn: 'עיצוב שולחן.png', mime: 'image/png', size: 84000 }, { id: 'AT2', fn: 'רשימה.pdf', mime: 'application/pdf', size: 230000 }] }] };
const chats = () => [{ wa: '972501234567', show: '050-1234567', name: 'שרה פרידמן', t: T - 6e5, x: 'מעולה, תודה רבה', d: 'i', un: 2, open: true, vis: '', staff: true }, { wa: '972521112222', show: '052-1112222', name: 'מפעלי נייר', t: T - 72e5, x: 'המשלוח יצא', d: 'o', un: 0, open: true, vis: '', staff: true }, { wa: '972543334444', show: '054-3334444', name: 'משפחה', t: T - 864e5, x: 'תמונה', d: 'i', un: 0, open: true, vis: 'hide', staff: false }];
const msgs = () => [{ id: hid(1), d: 'i', t: T - 9e5, ty: 'text', x: 'שלום, יש צלחות זהב במלאי?', src: 'live' }, { id: hid(2), d: 'o', t: T - 8e5, ty: 'text', x: 'כן, יש. כמה צריך?', st: 'read', byN: 'רחל כהן', src: 'app' }, { id: hid(3), d: 'i', t: T - 7e5, ty: 'image', x: 'כאלה', f: { fn: '', mime: 'image/png' }, src: 'live' }, { id: hid(4), d: 'i', t: T - 6e5, ty: 'text', x: 'מעולה, תודה רבה', q: hid(2), rx: { o: '👍' }, src: 'live' }];
function reply(who, fn, d) {
  S.calls.push({ who, fn, d });
  const mgr = who === 'm', st = S.staff.find((x) => x.uid === who) || {}, mail = mgr ? 'w' : st.mail || '', wa = mgr ? 'w' : st.wa || '';
  if (fn === 'mbxState') return { ok: true, mail, wa, mgr, mailN: 12, waN: 2 };
  if (fn === 'mbxMail') {
    if (d.op === 'boxes') return { ok: true, boxes: [{ id: 'gm0000000000000001', addr: 'office@example.com', st: 'ok', mod: true }], w: mail === 'w', mgr, cats: S.cats, rules: mgr ? S.rules : undefined };
    const CT = { cats: S.cats, rules: mgr ? S.rules : undefined }, R = (i, fr, c) => Object.assign({}, rows[i], { fr: [fr], c });
    const ali = [Object.assign(R(1, 'noreply@notice.aliexpress.com', ['inv', 'ali']), { id: 'x1', subj: 'Invoice 8811', who: ['AliExpress'], iv: true }), Object.assign(R(2, 'noreply@notice.aliexpress.com', ['ali']), { id: 'x2', subj: 'ההזמנה נשלחה', who: ['AliExpress'] })];
    const known = (a) => S.rules.some((r) => r.a === a);
    if (d.op === 'list' && d.cat) return Object.assign({ ok: true, next: '', L: d.cat === '_' ? [R(0, 'sara@example.com', []), Object.assign(R(2, 'david@sapak.example', []), { id: 't9' }), Object.assign(R(2, 'sara@example.com', []), { id: 't8', who: ['שרה פרידמן'], subj: 'תודה' })].filter((t) => !known(t.fr[0])) : d.cat === 'ali' ? ali : d.cat === 'inv' ? [ali[0], R(1, 'info@paper.example', ['inv'])] : [] }, CT);
    if (d.op === 'catSet') { const id = d.id || 'cnew' + S.cats.length; if (d.id) S.cats.find((c) => c.id === id).n = d.n; else S.cats.push({ id, n: d.n }); return Object.assign({ ok: true, id }, CT); }
    if (d.op === 'sort') { if (d.sc !== 'one') S.rules.push({ a: d.a, c: d.c }); return Object.assign({ ok: true, c: d.c }, CT); }
    if (d.op === 'rule') { S.rules.push({ a: d.a, c: [d.cat] }); return Object.assign({ ok: true }, CT); }
    if (d.op === 'catScan') return { ok: true, next: d.page ? '' : 'P2', L: d.page ? [{ id: 'y3', fr: ['deals@aliexpress.com'], w: 'AliExpress Deals' }] : [{ id: 'y1', fr: ['noreply@notice.aliexpress.com'], w: 'AliExpress' }, { id: 'y2', fr: ['noreply@notice.aliexpress.com'], w: 'AliExpress' }] };
    if (d.op === 'catTrash') { const l = S.quota-- > 0 ? d.ids.slice(-1) : []; return { ok: true, n: d.ids.length - l.length, left: l }; }
    if (d.op === 'catBlk') return { ok: true, n: d.L.length, own: 0 };
    if (d.op === 'list') return Object.assign({ ok: true, L: (d.q ? rows.slice(1, 2) : rows).map((r, i) => Object.assign({}, r, { fr: [], c: r.id === 't2' ? ['inv'] : [] })), next: '' }, CT);
    if (d.op === 'thread') return Object.assign({ k: { c: [], fr: ['sara@example.com'] } }, thread); if (d.op === 'att') return { ok: true, b64: PNG }; if (d.op === 'send') return { ok: true, id: 'z', thr: 't1' }; return { ok: true };
  }
  if (fn === 'mbxWa') {
    if (d.op === 'chats') return { ok: true, L: chats().filter((c) => mgr || c.staff), next: 0, on: true, num: '03-0000000', w: wa === 'w', mgr, def: S.waDef };
    if (d.op === 'search') return { ok: true, L: [Object.assign(msgs()[0], { wa: '972501234567', name: 'שרה פרידמן', show: '050-1234567' })] };
    if (d.op === 'msgs') { const c = Object.assign({}, chats().find((x) => x.wa === d.wa) || { wa: d.wa, show: d.wa, name: '', open: false }); const L = d.since ? S.inc.splice(0) : msgs(); return { ok: true, L, more: false, u: T, chat: c, tpls: c.open ? [] : [{ name: 'hello', label: 'פתיחת שיחה' }], bot: S.wo, w: wa === 'w', mgr }; }
    if (d.op === 'media') return { ok: true, b64: PNG, fn: '', mime: 'image/png' };
    if (d.op === 'send') return { ok: true, m: { id: hid(50), d: 'o', t: T, ty: 'text', x: d.text, st: 'sent', byN: 'המנהל', src: 'app' }, bot: S.wo ? (S.wo = { man: true, need: '', cart: true }) : null }; return { ok: true };
  }
  if (fn === 'secWaOrd' && d.op !== 'list') { const hold = d.op === 'back' && S.hold && !d.how; if (!hold && (d.op === 'back' || d.op === 'take')) S.wo = { man: d.op === 'take', need: '', cart: true }; return { ok: true, wa: d.wa, back: d.op !== 'back' ? undefined : hold ? { hold: 'price', msg: 'בהתכתבות הובטח מחיר מיוחד.' } : S.bk || { ch: false, open: '', miss: 0 }, card: { man: !!(S.wo && S.wo.man), need: '', why: '', lines: 2 } }; }
  if (fn === 'mbxCfg') return d.op === 'get' ? { ok: true, staff: S.staff, waDef: S.waDef, boxes: [{ id: 'gm0000000000000001', addr: 'office@example.com', st: 'ok', mod: true }], max: 3, num: '03-0000000', on: true, hs: {}, hid: chats().slice(2), hidN: 1 } : { ok: true };
  return {};
}
(async () => {
  const www = path.resolve(process.argv[2]), shots = process.argv[3]; if (shots) fs.mkdirSync(shots, { recursive: true });
  const b = await H.launch();
  const cfg = (o) => Object.assign({ mode: 'new', users: { m: 'beta', w1: 'beta', w2: 'beta', w3: 'beta' }, biz: { beta: { dataRoot: 'b', name: 'עסק לדוגמה', features: FT } }, admins: { 'b/beta/|m': 1 }, staff: { 'b/beta/|w1': 1, 'b/beta/|w2': 1, 'b/beta/|w3': 1 } }, o || {});
  const open = async (who, ctx) => { const { ctx: c, page } = await H.newPage(b, www, cfg({ ctx: ctx || { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } }), [], who);
    await c.route((u) => new URL(u).port === '5001' && /mbx|secWaOrd/.test(new URL(u).pathname), (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: reply(who, r.request().url().split('/').pop(), JSON.parse(r.request().postData()).data) }) }));
    await H.login(page, who + '@x.example'); await page.waitForTimeout(800); await page.evaluate(() => { if (typeof sheetClose === 'function') sheetClose(); }); return page; };
  const shot = async (p, n) => { if (shots) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(shots, n + '.png') }); } };
  const go = async (p, v, a) => { await p.evaluate(([x, y]) => go(x, y), [v, a]); await p.waitForTimeout(700); };
  const last = (fn, op) => S.calls.filter((c) => c.fn === fn && c.d.op === op).pop();
  seed(); const p = await open('m');
  check('מנהל: שני כפתורים בבית עם מונה', await p.locator('#mxduo .mx-big').count() === 2 && /12/.test(await p.locator('#mxduo').innerText()));
  await p.evaluate(() => { sheetClose(); document.getElementById('mxduo').scrollIntoView({ block: 'center' }); }); await shot(p, '1-home');
  await p.click('#mxduo [data-v=mbx]'); await p.waitForTimeout(700);
  check('רשימת מיילים', await p.locator('.mx-row').count() === 3); await shot(p, '2-mail');
  await p.fill('[data-f=mxQ] input', 'חשבונית'); await p.press('[data-f=mxQ] input', 'Enter'); await p.waitForTimeout(500);
  check('חיפוש במייל – בכל התיבה', last('mbxMail', 'list').d.q === 'חשבונית' && last('mbxMail', 'list').d.f === 'all');
  await p.fill('[data-f=mxQ] input', ''); await p.press('[data-f=mxQ] input', 'Enter'); await p.waitForTimeout(500);
  await p.click('.mx-row >> nth=0'); await p.waitForTimeout(1200);
  const fr = p.frameLocator('iframe[data-mx]');
  check('תוכן המייל מוצג', /200 צלחות זהב/.test(await fr.locator('body').innerText()));
  check('קוד בתוך מייל לא רץ', await p.evaluate(() => window.__pwn === undefined)); await shot(p, '3-thread');
  await fr.locator('a').click(); await p.waitForTimeout(300); check('קישור – שואל לפני פתיחה', /example\.com/.test(await p.locator('#dlg').innerText())); await p.click('#dlg [data-a=closeDlg]');
  await p.click('[data-a=mxFo] >> nth=0'); await p.waitForTimeout(700); check('קובץ נפתח עם הורדה, שיתוף והדפסה', await p.locator('#viewer img').count() === 1 && await p.locator('#viewer [data-a=mxFd],#viewer [data-a=mxFs],#viewer [data-a=mxFp]').count() === 3); 
  check('תמונה – כפתור לדף אכיל', await p.locator('#viewer [data-a=mxFe]').count() === 1); await shot(p, '4-file'); await p.click('#viewer [data-a=mxFx]');
  await p.click('[data-k=all]'); await p.waitForTimeout(400);
  check('תשובה לכולם – נמענים', await p.inputValue('[name=to]') === 'sara@example.com' && await p.inputValue('[name=cc]') === 'rivka@example.com, office@example.com'.replace(', office@example.com', ''), await p.inputValue('[name=cc]'));
  await p.fill('[name=text]', 'שלום שרה, כן, יש במלאי.'); await shot(p, '5-compose'); await p.click('[data-f=mxSend] button.grow'); await p.waitForTimeout(700);
  { const s = last('mbxMail', 'send'); check('שליחת תשובה בשרשור', s && s.d.thr === 't1' && s.d.irt === '<a2@x.example>' && s.d.to[0] === 'sara@example.com' && /^s[0-9a-f]{24}$/.test(s.d.sendId), s); }
  await p.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await go(p, 'wax');
  check('שיחות וואטסאפ', await p.locator('#wxl .mx-row').count() === 3); await shot(p, '6-wa');
  await p.click('#wxl .mx-row >> nth=0'); await p.waitForTimeout(1200);
  check('הודעות, תמונה ושם העונה', await p.locator('.wa-b').count() === 4 && await p.locator('.wa-b img.ph').count() === 1 && /רחל כהן/.test(await p.locator('#wam').innerText())); await shot(p, '7-chat');
  check('בלי עוזרת בשיחה – אין שורה', (await p.innerText('#waBot')) === '');
  { const k = await p.evaluate(() => { const o = [window.woOn, window.woDo]; window.__wo = o; return typeof o[0] === 'function' && typeof o[1] === 'function'; }); check('כרטיס ההזמנות חשוף לשיחה', k); }
  await p.evaluate(() => { window.woOn = () => true; }); S.wo = { man: true, need: 'הלקוח ביקש נציג', cart: true }; await p.fill('.wa-c textarea', 'באמצע כתיבה'); await p.waitForTimeout(6800);
  check('העוזרת עצרה – רואים ליד הכתיבה', /לא עונה/.test(await p.innerText('#waBot')) && /ביקש נציג/.test(await p.innerText('#waBot')) && await p.inputValue('.wa-c textarea') === 'באמצע כתיבה' && await p.evaluate(() => document.activeElement.name === 'x'));
  check('אין גלילה לצדדים', await p.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth && [...document.querySelectorAll('.wa-bot .btn')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 44; }))); await shot(p, '7b-bot');
  await p.click('[data-a=wtBot]'); await p.waitForTimeout(600); { const c = last('secWaOrd', 'back'); check('החזרה לעוזרת מתוך השיחה', c && c.d.wa === '972501234567' && await p.locator('[data-a=wtMan]').count() === 1 && await p.inputValue('.wa-c textarea') === 'באמצע כתיבה'); }
  await p.click('[data-a=wtMan]'); await p.waitForTimeout(600); check('אני ממשיך', last('secWaOrd', 'take').d.wa === '972501234567' && await p.locator('[data-a=wtBot]').count() === 1);
  S.wo = { man: false, need: '', cart: true }; await p.waitForTimeout(6500); check('העוזרת עונה', await p.locator('[data-a=wtMan]').count() === 1);
  for (const x of ['תשובה א', 'תשובה ב']) { await p.fill('.wa-c textarea', x); await p.click('.wa-c .go'); await p.waitForTimeout(500); check('הכפתור פעיל גם אחרי ' + x, await p.locator('[data-a=wtBot]:not([disabled])').count() === 1); }
  { const n = S.calls.length; await p.fill('.wa-c textarea', 'אחרונה'); await p.evaluate(() => { document.querySelector('.wa-c .go').click(); document.querySelector('[data-a=wtBot]').click(); }); await p.waitForTimeout(1200);
    const o = S.calls.slice(n).filter((c) => ['send', 'back'].includes(c.d.op)).map((c) => c.d.op); check('החזרה בזמן שליחה – קודם ההודעה, אחר כך העוזרת', o.join() === 'send,back' && S.wo.man === false && await p.locator('[data-a=wtMan]').count() === 1, o); }
  await p.click('[data-a=wtMan]'); await p.waitForTimeout(500); S.hold = true; await p.click('[data-a=wtBot]'); await p.waitForTimeout(600);
  check('מחיר מיוחד – שואלת לפני שממשיכה', /מחיר מיוחד/.test(await p.innerText('#dlg')) && await p.locator('[data-a=wtBot]:not([disabled])').count() === 1); await shot(p, '7c-hold');
  S.bk = { ch: true, sent: true, open: 'מתי זה מוכן?', miss: 1 }; await p.click('#dlg [data-a=woBk]'); await p.waitForTimeout(700); check('בחירה – חוזרת לעוזרת, עם מה שנשאר פתוח', last('secWaOrd', 'back').d.how === 'price' && /מתי זה מוכן/.test(await p.innerText('#dlg')) && /תמונה/.test(await p.innerText('#dlg')) && await p.locator('[data-a=wtMan]').count() === 1); await shot(p, '7d-back');
  await p.click('#dlg [data-a=closeDlg]'); S.hold = false; S.bk = null;
  const nB = await p.locator('.wa-b').count();
  await p.fill('.wa-c textarea', 'נכין לך להיום'); await p.click('.wa-c .go'); await p.waitForTimeout(600);
  check('שליחה', last('mbxWa', 'send').d.text === 'נכין לך להיום' && nB >= 4 && /נכין לך להיום/.test(await p.locator('#wam').innerText()) && await p.inputValue('.wa-c textarea') === '');
  await p.fill('.wa-c textarea', 'טיוטה'); S.inc.push({ id: hid(60), d: 'i', t: T + 1000, ty: 'text', x: 'הודעה חדשה עכשיו', src: 'live' }); await p.waitForTimeout(7500);
  check('הודעה נכנסת מופיעה לבד, והטיוטה נשארת', /הודעה חדשה עכשיו/.test(await p.locator('#wam').innerText()) && await p.inputValue('.wa-c textarea') === 'טיוטה');
  await p.click('.wa-b >> nth=0'); await p.waitForTimeout(300); check('תפריט הודעה', await p.locator('#dlg [data-a=wtQ],#dlg [data-a=wtC],#dlg [data-a=wtSh]').count() === 3); await p.click('#dlg [data-a=wtQ]'); await p.waitForTimeout(300); check('ציטוט', await p.locator('.wa-c .wa-q').count() === 1);
  await p.click('[data-a=wtV]'); await p.click('#dlg [data-a=yes]'); await p.waitForTimeout(500); check('הסתרת שיחה', last('mbxWa', 'vis').d.v === 'hide' && /לא רואים/.test(await p.locator('[data-a=wtV]').innerText()));
  await go(p, 'wat', '972500000009'); check('מעל 24 שעות – רק תבנית', await p.locator('.wa-c textarea').count() === 0 && await p.locator('[data-a=wtTp]').count() === 1); await shot(p, '8-window');
  await go(p, 'mbs'); check('הגדרות: עובדים', await p.locator('.mx-perm').count() === 2); await shot(p, '9-settings');
  await p.click('[data-a=mbP][data-u=w2][data-k=mail][data-v=r]'); await p.waitForTimeout(300); check('מתן גישה', JSON.stringify(last('mbxCfg', 'staff').d).includes('"uid":"w2","k":"mail","v":"r"'), last('mbxCfg', 'staff'));
  await p.click('[data-a=mbD][data-v=hide]'); await p.waitForTimeout(300); check('ברירת מחדל: רק שיחות שאישרתי', last('mbxCfg', 'waDef').d.v === 'hide');
  check('בלי שגיאות (מנהל)', p.__errors.length === 0, p.__errors); await p.context().close();
  seed(); const e = await open('w1'); check('עובד עם גישה: שני כפתורים', await e.locator('#mxduo .mx-big').count() === 2); await shot(e, '10-worker');
  await go(e, 'wax'); check('עובד: שיחה מוסתרת לא מופיעה', await e.locator('#wxl .mx-row').count() === 2 && await e.locator('[data-v=mbs]').count() === 0);
  await go(e, 'wat', '972501234567'); check('צפייה בלבד', await e.locator('.wa-c textarea').count() === 0 && await e.locator('[data-a=wtV]').count() === 0); check('בלי שגיאות (עובד)', e.__errors.length === 0, e.__errors); await e.context().close();
  const n = await open('w3'); check('עובד בלי גישה: אין כפתור', await n.locator('#mxduo').count() === 0); await go(n, 'mbx'); check('ואין כניסה', /אין לך גישה/.test(await n.locator('#main').innerText())); await n.context().close();
  seed(); const k = await open('m'); await go(k, 'mbx'); check('הרשימה הכללית נשארה, עם תגית קטגוריה', await k.locator('.mx-row').count() === 3 && await k.locator('.mx-ch').count() === 1);
  await k.click('.mx-sw [data-v=cat]'); await k.waitForTimeout(400); check('מסך הקטגוריות', await k.locator('.mx-cat').count() === 4 && /למיון/.test(await k.locator('.mx-cat >> nth=0').innerText())); await shot(k, '13-cats');
  await k.click('[data-a=ctNew]'); await k.fill('#dlg [name=n]', 'לקוחות'); await k.click('#dlg form .btn >> nth=0'); await k.waitForTimeout(400); check('קטגוריה חדשה נוספה', await k.locator('.mx-cat').count() === 5);
  await k.click('.mx-cat >> nth=0'); await k.waitForTimeout(700); check('למיון: 3 מיילים עם כפתור', await k.locator('.mx-so').count() === 3); await shot(k, '14-unsorted');
  await k.click('.mx-so >> nth=0'); await k.waitForTimeout(300); check('ברירת מחדל: כל המיילים מהשולח', await k.locator('#dlg [value=snd]').isChecked()); await k.click('#dlg label:has-text("לקוחות")'); await shot(k, '15-sort');
  await k.click('#dlg .btn >> nth=0'); await k.waitForTimeout(500); check('נשלח מיון לפי שולח', last('mbxMail', 'sort').d.a === 'sara@example.com' && last('mbxMail', 'sort').d.sc === 'snd'); check('שני המיילים של השולח ירדו מ"למיון"', await k.locator('.mx-so').count() === 1);
  await k.click('.mx-so >> nth=0'); await k.fill('#dlg [name=nw]', 'ספקים'); await k.click('#dlg label:has-text("sapak.example") >> nth=1'); await k.click('#dlg .btn >> nth=0'); await k.waitForTimeout(600); check('מיון לקטגוריה חדשה, לכל החברה', last('mbxMail', 'sort').d.sc === 'dom' && S.cats.some((c) => c.n === 'ספקים') && /הכול ממוין/.test(await k.locator('#main').innerText()));
  await k.evaluate(() => goBack()); await k.waitForTimeout(400); await k.click('.mx-cat:has-text("אלי אקספרס")'); await k.waitForTimeout(700); check('חשבונית מסומנת "מופיע גם ב"', /מופיע גם ב: חשבוניות וקבלות/.test(await k.locator('.mx-list').innerText())); await shot(k, '16-ali');
  await k.click('[data-a=ctEd]'); await k.waitForTimeout(300); await shot(k, '17-edit'); await k.fill('#dlg [name=a]', 'x@ali.example'); await k.click('#dlg [data-f=ctAr] .btn'); await k.waitForTimeout(400); check('שולח נוסף ידנית', /x@ali\.example/.test(await k.locator('#dlg').innerText())); await k.click('#dlg [data-a=closeDlg]');
  await k.click('[data-a=ctDel][data-blk]'); await k.waitForTimeout(900); check('לפני מחיקה: כמה וממי, ושום דבר עוד לא נמחק', /3 מיילים יעברו לאשפה/.test(await k.locator('#dlg').innerText()) && !last('mbxMail', 'catTrash') && !last('mbxMail', 'catBlk')); await shot(k, '18-delete');
  await k.click('#dlg label:has-text("Deals")'); check('הורדת שולח מעדכנת את המספר', /2 מיילים/.test(await k.locator('#cdN').innerText()));
  await k.click('#dlg [data-a=cdGo]'); await k.waitForTimeout(4500); const TR = S.calls.filter((c) => c.d.op === 'catTrash'); check('נמחק רק מה שסומן, עם ניסיון חוזר', JSON.stringify(TR.map((c) => c.d.ids)) === '[["y1","y2"],["y2"]]', TR.map((c) => c.d.ids)); check('נחסם רק מי שסומן', last('mbxMail', 'catBlk').d.L.join() === 'noreply@notice.aliexpress.com');
  await go(k, 'mbt', 't1'); check('בתוך מייל: כפתור קטגוריה', await k.locator('[data-a=ctSort]').count() === 1); await shot(k, '19-thread-cat'); check('בלי שגיאות (קטגוריות)', k.__errors.length === 0, k.__errors); await k.context().close();
  seed(); const w = await open('w1'); await go(w, 'mbx'); await w.click('.mx-sw [data-v=cat]'); await w.waitForTimeout(300); await go(w, 'mbk', 'ali'); check('עובד: רואה קטגוריה בלי מיון, עריכה ומחיקה', await w.locator('.mx-row').count() === 2 && await w.locator('.mx-so,[data-a=ctDel],[data-a=ctEd],[data-a=ctNew]').count() === 0); await w.context().close(); seed();
  const d = await open('m', { viewport: { width: 1366, height: 800 } }); await go(d, 'wax'); await d.click('#wxl .mx-row >> nth=0'); await d.waitForTimeout(1200); check('מחשב: רשימה ושיחה זה לצד זה', await d.locator('.dspl .mx-row').count() === 3 && await d.locator('.dsmn .wa-b').count() === 4); await shot(d, '11-desktop-wa');
  await d.evaluate(() => { NAV = [{ v: 'home' }]; render(0); }); await go(d, 'mbx'); await d.click('.mx-row >> nth=0'); await d.waitForTimeout(1200); await shot(d, '12-desktop-mail'); check('בלי שגיאות (מחשב)', d.__errors.length === 0, d.__errors);
  await b.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
