'use strict';
// שאלון לקוח חדש (שלב 2א, 19.12.2026) – המסכים של מנהל־על (onb-admin.js), ברשת מדומה (harness), כמו ui-mgmt.js.
// בודק: כרטיס העסק – "שאלון לקוח" עם מצב; "שלח שאלון" → onbCreate → וואטסאפ עם הודעה מוכנה וקישור (בלי שם "לארג' פעמי");
// "שאלונים ותורים" – בתשלום (אישור → onbAdmin approve), לטיפול ("טופל"), הצעות שינוי, רשימת שאלונים, ושמירת מחירון; רוחב 360 בלי גלילה אופקית.
// שימוש: node ui-onb-admin.js <www-dir> [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const S = (v) => ({ stringValue: v });
const NAME = 'projects/demo-largpeami/databases/(default)/documents/';
const LINK = 'https://demo-site.web.app/onb.html#t=' + 'B'.repeat(32);
const Q = [
  { id: 'aaaaaaaaaaaaaaaaaaaa_paid_0000000000000001', bizId: 'acme', kind: 'paid', key: 'feat:pos', feat: 'pos', label: 'קופה', why: 'מה סוג העסק? – סלולר', price: 120, st: 'open', at: 1 },
  { id: 'aaaaaaaaaaaaaaaaaaaa_handle_0000000000000002', bizId: 'acme', kind: 'handle', key: 'txt', label: 'תשובות בכתב ו"לא יודע" לבדיקה', a: 'תשובות בכתב:\nמה שם העסק?: אקמה', st: 'open', at: 2 },
  { id: 'bbbbbbbbbbbbbbbbbbbb_prop_0000000000000003', bizId: 'acme', kind: 'prop', key: 'prop', label: 'הצעת שינוי', res: { std: [{ k: 'tasks' }], cats: [{ k: 'exp', n: 'חשמל' }], paid: [], handle: [] }, st: 'open', at: 3 },
];
const ONB = [{ id: 'c'.repeat(64), bizId: 'acme', mode: 'new', st: 'started', exp: Date.now() + 864e5, at: Date.now(), shown: 50, answered: 12, sum: null }];

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
  const cfg = { mode: 'new', sa: { sa: 1 }, biz: { acme: { dataRoot: 'b', name: 'אקמה' } } };
  const log = [], calls = [];
  const { page } = await H.newPage(browser, path.resolve(www), cfg, log, 'sa');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.route((u) => u.port === '8080' && /\/documents\/b$/.test(u.pathname), (route) => {
    const docs = Object.entries(cfg.biz).map(([id, d]) => ({ name: NAME + 'b/' + id, fields: { name: S(d.name), status: S('active'), dataRoot: S(d.dataRoot), features: { mapValue: { fields: {} } } } }));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: docs }) });
  });
  await page.route((u) => u.port === '8080' && /\/b\/acme\/private\/info$/.test(u.pathname), (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: NAME + 'b/acme/private/info', fields: { ownerEmail: S('o@x.co'), ownerPhone: S('0521234567') } }) }));
  await page.route((u) => u.port === '5001' && /\/(onbCreate|onbAdmin)$/.test(u.pathname), (route) => {
    const fn = route.request().url().split('/').pop(), d = JSON.parse(route.request().postData()).data; calls.push([fn, d]);
    let res = { ok: true };
    if (fn === 'onbCreate') res = { ok: true, id: 'c'.repeat(64), mode: 'new', link: LINK, exp: Date.now() + 14 * 864e5 };
    else if (d.act === 'list') res = Object.assign({ ok: true, onb: ONB, q: d.bizId ? Q.filter((x) => x.bizId === d.bizId) : Q, price: { base: 199, items: { pos: 120 } } }, d.bizId ? { expect: 'new', canNew: true } : {});
    else if (d.act === 'approve' || d.act === 'reject' || d.act === 'done') res = { ok: true, st: d.act === 'done' ? 'done' : d.act + 'd' };
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: res }) });
  });
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
  await H.login(page, 'sa@x.co', { mg: true });
  await until(() => page.evaluate(() => document.querySelectorAll('#admL .li').length >= 1), 10000);
  check('1 רשימת העסקים: כפתור "שאלונים ותורים"', await page.evaluate(() => !!document.querySelector('#main [data-v=onbQ]')));
  await page.click('#admL [data-arg=acme]');
  await until(() => page.evaluate(() => !!document.querySelector('#onbC b')), 8000);
  const card = await page.textContent('#onbC');
  check('2 כרטיס העסק: "שאלון לקוח" עם מצב (באמצע 12/50)', card.includes('באמצע') && card.includes('12/50'), card);
  if (shots) await page.screenshot({ path: path.join(shots, 'onb-card-360.png'), fullPage: true });
  await page.click('#onbC [data-a=onbSend]'); await page.waitForTimeout(300);
  const dg = await page.evaluate(() => ({ t: document.querySelector('#dlg').textContent, ck: (document.querySelector('#dlg input[name=mode]:checked') || {}).value, dis: document.querySelector('#dlg input[value=new]').disabled }));
  check('3א דיאלוג: מצב צפוי "פתיחה אוטומטית" מסומן, ואפשר לבחור "הצעה בלבד"', dg.ck === 'new' && !dg.dis && dg.t.includes('מצב צפוי') && dg.t.includes('הצעה בלבד'), dg);
  if (shots) await page.screenshot({ path: path.join(shots, 'onb-send-dlg-360.png') });
  await page.check('#dlg input[value=proposal]');
  await page.click('#dlg [data-f=onbSendF] button:not([type])'); await page.waitForTimeout(800);
  const op = await page.evaluate(() => window.__opened);
  check('3 שלח שאלון: onbCreate עם העסק והמצב שנבחר (הצעה)', calls.some(([f, d]) => f === 'onbCreate' && d.bizId === 'acme' && d.mode === 'proposal'), calls);
  const u = op[0] ? new URL(op[0]) : null, txt = u ? u.searchParams.get('text') || '' : '';
  check('4 נפתח וואטסאפ למספר של העסק עם הודעה מוכנה וקישור', !!u && u.href.startsWith('https://wa.me/972521234567?') && txt.includes(LINK) && txt.includes('14 יום'), op);
  check('5 בהודעה אין "לארג׳ פעמי"', !/לארג/.test(txt));
  await page.click('#onbC [data-v=onbQ]');
  await until(() => page.evaluate(() => cur().v === 'onbQ' && document.querySelector('#main [data-f=onbPrice]')), 8000);
  const m = await page.textContent('#main');
  check('6 שאלונים ותורים: בתשלום עם מחיר, לטיפול, הצעות שינוי, שאלונים ומחירון', m.includes('בתשלום – ממתין לאישור (1)') && m.includes('120 ₪ לפני מע"מ') && m.includes('לטיפול (1)') && m.includes('הצעות שינוי (1)') && m.includes('משימות') && m.includes('שמירת מחירון'), m.slice(0, 400));
  check('6א שאלון פתוח: כפתור "שלח תזכורת"', !!(await page.$('#main [data-a=onbSend][data-id=acme]')));
  { await page.waitForTimeout(700); /* אנימציית המעבר בין מסכים (main.sw) – מחכים שתסתיים */ const w = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, wide: [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1).slice(0, 4).map((e) => e.tagName + '.' + e.className + '#' + e.id + ':' + Math.round(e.getBoundingClientRect().left) + '/' + Math.round(e.getBoundingClientRect().right)) })); check('7 רוחב 360 בלי גלילה אופקית', w.sw <= w.iw, w); }
  if (shots) await page.screenshot({ path: path.join(shots, 'onb-queue-360.png'), fullPage: true });
  await page.click(`#main [data-a=onbAct][data-act=approve][data-id="${Q[0].id}"]`); await page.waitForTimeout(300);
  await page.click('#dlg [data-a=yes]'); await page.waitForTimeout(800);
  check('8 אישור פריט בתשלום → onbAdmin approve', calls.some(([f, d]) => f === 'onbAdmin' && d.act === 'approve' && d.id === Q[0].id));
  await until(() => page.evaluate(() => !!document.querySelector('#main [data-act=done]')), 8000);
  await page.click(`#main [data-a=onbAct][data-act=done]`); await page.waitForTimeout(800);
  check('9 "טופל" → onbAdmin done', calls.some(([f, d]) => f === 'onbAdmin' && d.act === 'done' && d.id === Q[1].id));
  await until(() => page.evaluate(() => !!document.querySelector('#main [data-f=onbPrice] input[name=p_pos]')), 8000);
  await page.fill('#main [data-f=onbPrice] input[name=p_pos]', '150'); await page.fill('#main [data-f=onbPrice] input[name=base]', '');
  await page.click('#main [data-f=onbPrice] button'); await page.waitForTimeout(800);
  const pc = calls.find(([f, d]) => f === 'onbAdmin' && d.act === 'price');
  check('10 שמירת מחירון: pos=150, בסיס ריק = null', !!pc && pc[1].items.pos === 150 && pc[1].base === null, pc);
  check('11 בלי שגיאות JavaScript', !page.__errors.length, page.__errors);
  // ---- שלב 2ב: באנר "השלם את שאלון ההקמה" למנהל העסק; עובד – בלי קריאה ובלי באנר ----
  const TOKM = 'M'.repeat(32);
  const bcfg = { mode: 'new', users: { ma: 'acme', wa: 'acme' }, biz: { acme: { dataRoot: 'b', name: 'אקמה', features: {} } }, admins: { 'b/acme/|ma': 1 }, staff: { 'b/acme/|wa': 1 } };
  for (const who of ['ma', 'wa']) {
    const mc = [];
    const { page: p2 } = await H.newPage(browser, path.resolve(www), bcfg, [], 'mine-' + who);
    await p2.setViewportSize({ width: 360, height: 740 });
    await p2.route((u) => u.port === '5001' && /\/onbMine$/.test(u.pathname), (route) => { const d = JSON.parse(route.request().postData()).data; mc.push(d);
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: d.act === 'open' ? { ok: true, token: TOKM, exp: Date.now() + 864e5 } : { ok: true, open: true, st: 'started', shown: 50, answered: 12, exp: Date.now() + 864e5 } }) }); });
    await H.login(p2, who + '@x.co');
    await p2.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); try { go('home') } catch (e) { /* */ } });
    await p2.waitForTimeout(1500);
    check('12א ' + who + ': בלי onbOpen במסמך העסק – אין קריאה ל-onbMine', !mc.length, mc);
    // b/{bizId}.onbOpen (השרת כותב ב-onbCreate) – הרשת המדומה לא מחזירה אותו, ולכן מדמים את מה ש-bzLoad שומר
    await p2.evaluate(() => { SY.biz.onbO = Date.now() + 864e5; rerender(); });
    if (who === 'ma') {
      const ok = await until(() => p2.evaluate(() => !!document.querySelector('#onbMy')), 10000);
      const bt = ok ? await p2.textContent('#onbMy') : '';
      check('12 מנהל העסק: באנר "השלם את שאלון ההקמה" עם התקדמות, בלי אסימון', ok && bt.includes('השלם את שאלון ההקמה') && bt.includes('12 מתוך 50') && mc.every((d) => d.act === 'status'), { bt, mc });
      if (shots) await p2.screenshot({ path: path.join(shots, 'onb-mine-home-360.png') });
      await p2.click('#onbMy');
      await until(() => p2.evaluate(() => !!document.querySelector('#onbOv iframe')), 8000);
      const src = await p2.evaluate(() => { const f = document.querySelector('#onbOv iframe'); return f ? f.getAttribute('src') : ''; });
      check('13 לחיצה: onbMine open → onb.html בחלון מלא עם האסימון וכתובת השרת', mc.some((d) => d.act === 'open') && src.startsWith('onb.html#t=' + TOKM + '&api=') && decodeURIComponent(src.split('api=')[1]).includes(':5001/'), src);
      await p2.click('#onbOvX'); await p2.waitForTimeout(400);
      check('14 "סגור" סוגר את החלון', !(await p2.$('#onbOv')));
      check('15 בלי שגיאות JavaScript (מנהל העסק)', !p2.__errors.length, p2.__errors);
    } else {
      await p2.waitForTimeout(2500);
      check('16 עובד: בלי באנר ובלי קריאה ל-onbMine', !(await p2.$('#onbMy')) && !mc.length, mc);
    }
    await p2.context().close();
  }
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
