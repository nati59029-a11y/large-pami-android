'use strict';
// גיטי – זיכרון משותף, שלב 4 (7.12.2026): "מה גיטי למדה – כל העסקים" בכרטיס העסק של מנהל־העל (V.sab). רשת מדומה (בלי שרת אמיתי).
// בודק (360px): טעינה בלחיצה בלבד, ביטול והחזרה, מחיקה עם אישור מסירה את הפריט, טקסט מוצג כטקסט (לא HTML), ידע כללי עם מקור ומתג חירום,
// הדלקת הלמידה עם אישור, ואין גלילה לרוחב. מנהל רגיל – אין כרטיס ואין קריאה ל-secAdminKn. צילום אחד.
// שימוש: node ui-sec-kn.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const BIZ = 'biz-o', BIZ2 = 'biz-t';
const FEAT = { scan: true, tasks: true, suppliers: true, cashClose: true, secretary: true };
const XSS = '<img src=x onerror="window.__xss=1">איך מוסיפים ספק';
const I1 = 'kn' + '1'.repeat(16), I2 = 'kn' + '2'.repeat(16), IG = 'kn' + 'a'.repeat(16);

async function open(browser, www, sa) {
  const who = 'm';
  const cfg = { mode: 'new', users: { [who]: BIZ }, sa: sa ? { [who]: 1 } : {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } },
    admins: { [`b/${BIZ}/|${who}`]: 1 }, staff: { [`b/${BIZ}/|${who}`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const bodies = [], log = [];
  const R = { list: { ok: true, bizId: BIZ, flag: { on: false, at: null, cfg: true },
    kn: { max: 300, tomb: 0, items: [
      { id: I1, t: 1796000000000, tu: 1, text: 'הזמנה חדשה נרשמת במסך ההזמנות', kind: 'app', st: 'on', src: { role: 'mgr', ch: 'app', t: 1796000000000, uid: 'm' }, tl: ['getAppHelp'], pay: false, own: false, br: false },
      { id: I2, t: 1795000000000, tu: 1, text: XSS, kind: 'biz', st: 'on', src: { role: 'emp', ch: 'wa', t: 1795000000000 }, tl: ['getPayroll'], pay: true, own: false, br: false },
    ] },
    gk: { max: 500, tomb: 0, off: false, items: [{ id: IG, t: 1796000000000, tu: 1, text: 'כדי להוסיף ספק: מסך הוצאות ← ＋ ספק', kind: 'app', st: 'on', src: { biz: BIZ2, t: 1796000000000 } }] } } };
  const { ctx, page } = await H.newPage(browser, www, cfg, log, who);
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    let body = {}; try { body = JSON.parse(route.request().postData() || '{}').data || {}; } catch (e) { /* */ }
    bodies.push([n, body]);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok({ ok: true, consented: true, setupDone: true, name: 'רותי', addr: 'f', call: '', rows: [], mode: 'all' });
    if (n === 'secAdminGet') return ok({ bizId: BIZ, on: true, mode: 'all', mainUid: '', emp: false, empDefault: false, pay: {}, sens: {}, capCents: null, rate: { hour: 40, day: 200 }, rateDefault: { hour: 40, day: 200 }, media: { aud: 120, img: true, vid: 60 }, mediaSet: false, admins: [], consent: {} });
    if (n === 'secAdminKn') {
      if (body.op === 'list') return ok(R.list);
      if (body.op === 'flag') return ok({ ok: true, flag: { on: body.on, at: body.on ? 1796100000000 : null, cfg: true } });
      if (body.op === 'stop') return ok({ ok: true, off: body.off });
      if (body.op === 'del') return ok({ ok: true, id: body.id, deleted: true });
      if (body.op === 'off' || body.op === 'on') return ok({ ok: true, id: body.id, st: body.op });
      if (body.op === 'edit') return ok({ ok: true, id: body.id, edited: true, text: body.text.replace(/\s+/g, ' ').trim() });
    }
    return ok({});
  });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 800);
  return { ctx, page, bodies };
}
const all = (bodies, n, f) => bodies.filter((b) => b[0] === n && (!f || f(b[1])));
const txt = (page, sel) => page.evaluate((s) => (document.querySelector(s || '#main') || {}).innerText || '', sel);
const toSab = (page, sa) => page.evaluate(async (sa) => { if (sa) { SY.sa = 1; ADM.sa = 1; } ADM.L = ADM.L || [];
  for (const [id, name] of [['biz-o', 'עסק בדיקה'], ['biz-t', 'מאפיית השני']]) if (!ADM.L.find((x) => x.id === id)) ADM.L.push({ id, name, status: 'active', dataRoot: 'b', features: { secretary: true } });
  NAV = [{ v: 'home' }]; go('sab', 'biz-o'); await new Promise((r) => setTimeout(r, 900)); }, sa);

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  {
    const o = await open(browser, www, true), page = o.page;
    await toSab(page, true);
    check('הכרטיס מוצג, ולפני לחיצה אין קריאה ל-secAdminKn', /מה גיטי למדה – כל העסקים/.test(await txt(page)) && !!(await page.$('[data-a=secKnLoad]')) && all(o.bodies, 'secAdminKn').length === 0);
    await page.click('[data-a=secKnLoad]'); await H.settle(page, 700);
    const L = all(o.bodies, 'secAdminKn', (b) => b.op === 'list');
    let t = await txt(page, '#secKn');
    check('טעינה: list לעסק הנבחר, שני הפריטים העסקיים עם מקור', L.length === 1 && L[0][1].bizId === BIZ && /הזמנה חדשה נרשמת/.test(t) && /משיחת מנהל · אפליקציה/.test(t) && /משיחת עובד · ווצאפ/.test(t) && /שכר – למנהל בלבד/.test(t), t.slice(0, 300));
    check('טקסט מהשיחה מוצג כטקסט ולא כ-HTML (אין img ואין הרצה)', (await page.evaluate(() => !document.querySelector('#secKn img') && !window.__xss)) && t.includes('<img src=x'));
    check('360px: בלי גלישה לרוחב, כפתורי הפריט בגובה 44px לפחות', await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth <= 0 && [...document.querySelectorAll('#secKn .knit .chip')].every((e) => e.getBoundingClientRect().height >= 43)));
    // סינון לפי סוג
    await page.click('[data-a=secKnK][data-v=biz]'); await H.settle(page, 300);
    check('סינון לפי סוג "ידע על העסק": רק הפריט מהסוג הזה', (await page.$$('#secKn .knit')).length === 1 && !!(await page.$(`#secKn [data-k=${I2}]`)));
    await page.click('[data-a=secKnK][data-v=""]'); await H.settle(page, 300);
    check('כל הסוגים: שני הפריטים', (await page.$$('#secKn .knit')).length === 2);
    // ביטול והחזרה
    await page.click(`[data-a=secKnSt][data-k=${I1}]`); await H.settle(page, 500);
    const off = all(o.bodies, 'secAdminKn', (b) => b.op === 'off').pop();
    check('ביטול: op off עם pool kn והמזהה, והפריט מסומן "מבוטל" עם כפתור "החזרה"', off && off[1].pool === 'kn' && off[1].id === I1 && /מבוטל/.test(await txt(page, '#secKn')) && /החזרה/.test(await page.innerText(`[data-a=secKnSt][data-k=${I1}]`)), off && off[1]);
    await page.click('[data-a=secKnS][data-v=off]'); await H.settle(page, 300);
    check('סינון "מבוטל": רק הפריט שבוטל', (await page.$$('#secKn .knit')).length === 1);
    await page.click(`[data-a=secKnSt][data-k=${I1}]`); await H.settle(page, 500);
    const on = all(o.bodies, 'secAdminKn', (b) => b.op === 'on').pop();
    await page.click('[data-a=secKnS][data-v=""]'); await H.settle(page, 300);
    check('החזרה: op on, והפריט פעיל שוב (2 פריטים בהכול, בלי "מבוטל")', on && on[1].id === I1 && (await page.$$('#secKn .knit')).length === 2 && !(await page.$('#secKn .knit .sectags.g')) && /ביטול/.test(await page.innerText(`[data-a=secKnSt][data-k=${I1}]`)));
    // מחיקה – עם אישור; ביטול האישור לא מוחק
    await page.click(`[data-a=secKnDel][data-k=${I2}]`); await H.settle(page, 300);
    check('מחיקה מבקשת אישור', /למחוק את הפריט/.test(await txt(page, '#dlg')) && all(o.bodies, 'secAdminKn', (b) => b.op === 'del').length === 0);
    await page.click('#dlg [data-a=closeDlg]'); await H.settle(page, 300);
    check('ביטול האישור: לא נמחק', (await page.$$('#secKn .knit')).length === 2 && all(o.bodies, 'secAdminKn', (b) => b.op === 'del').length === 0);
    await page.click(`[data-a=secKnDel][data-k=${I2}]`); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
    const del = all(o.bodies, 'secAdminKn', (b) => b.op === 'del');
    check('אחרי אישור: op del אחד, והפריט הוסר מהרשימה', del.length === 1 && del[0][1].id === I2 && (await page.$$('#secKn .knit')).length === 1 && !(await page.$(`[data-k=${I2}]`)));
    // עריכה
    await page.click(`[data-a=secKnEd][data-k=${I1}]`); await H.settle(page, 300);
    await page.fill('#dlg textarea[name=t]', 'הזמנה חדשה   נרשמת במסך ההזמנות ← שמירה'); await page.click('#dlg form button.btn:not([type=button])'); await H.settle(page, 500);
    const ed = all(o.bodies, 'secAdminKn', (b) => b.op === 'edit').pop();
    check('עריכה: op edit עם הטקסט החדש, והמסך מציג את הנוסח שהשרת החזיר (אחרי ניקוי) עם "נערך על ידך"', ed && ed[1].text === 'הזמנה חדשה   נרשמת במסך ההזמנות ← שמירה' && /הזמנה חדשה נרשמת במסך ההזמנות ← שמירה/.test(await txt(page, '#secKn')) && /נערך על ידך/.test(await txt(page, '#secKn')));
    // הדלקת הלמידה – עם אישור
    await page.click('[data-a=secKnFlag]'); await H.settle(page, 300);
    check('הפעלת הלמידה מבקשת אישור ("מעכשיו והלאה")', /מעכשיו והלאה/.test(await txt(page, '#dlg')));
    await page.click('#dlg [data-a=yes]'); await H.settle(page, 500);
    const fl = all(o.bodies, 'secAdminKn', (b) => b.op === 'flag').pop();
    check('flag on נשלח, והכרטיס מציג "פעילה"', fl && fl[1].on === true && /למידה בעסק הזה: פעילה/.test(await txt(page, '#secKn')));
    // ידע כללי
    await page.click('[data-a=secKnP][data-v=gk]'); await H.settle(page, 300);
    t = await txt(page, '#secKn');
    check('ידע כללי: הפריט עם המקור (שם העסק) ומתג החירום', /מעסק: מאפיית השני/.test(t) && /מתג חירום/.test(t) && (await page.$$('#secKn .knit')).length === 1, t.slice(0, 300));
    if (shots) await page.screenshot({ path: path.join(shots, 'sec-kn-360.png'), fullPage: true });
    await page.click('[data-a=secKnStop]'); await H.settle(page, 300); await page.click('#dlg [data-a=yes]'); await H.settle(page, 500);
    const sp = all(o.bodies, 'secAdminKn', (b) => b.op === 'stop').pop();
    check('מתג חירום: אישור, op stop off:true, והכרטיס מציג "עצור"', sp && sp[1].off === true && /עצור: אף עסק/.test(await txt(page, '#secKn')));
    // מעבר בין עסקים
    await page.selectOption('[data-c=secKnBiz]', BIZ2); await H.settle(page, 700);
    const L2 = all(o.bodies, 'secAdminKn', (b) => b.op === 'list' && b.bizId === BIZ2);
    check('מעבר לעסק אחר מהרשימה: list עם bizId החדש, והכרטיס של העסק הזה', L2.length === 1 && (await page.evaluate(() => cur().v === 'sab' && cur().a === 'biz-t')));
    check('בלי שגיאות JavaScript', page.__errors.length === 0, page.__errors);
    await o.ctx.close();
  }
  {
    const o = await open(browser, www, false), page = o.page;
    await toSab(page, false);
    check('מנהל רגיל: אין כרטיס ידע ואין קריאה ל-secAdminKn', !/מה גיטי למדה/.test(await txt(page)) && all(o.bodies, 'secAdminKn').length === 0);
    await o.ctx.close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail} בדיקות` : 'כל הבדיקות עברו');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
