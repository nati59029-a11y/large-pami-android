'use strict';
// 23.12.2026: טקסט שהוקלד לא נמחק ברענון ברקע (keep-text.js) – בכל מסך. רשת מדומה, 360px.
// שימוש: node ui-keep-text.js <www-dir>
const H = require('./harness');
let fail = 0;
const check = (n, ok, i) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (i !== undefined ? ' | ' + JSON.stringify(i).slice(0, 900) : '')); };
const BIZ = 'biz-o', FEAT = { scan: true, tasks: true, orders: true, suppliers: true, cashClose: true, secretary: true };
(async () => {
  const www = process.argv[2], browser = await H.launch();
  const cfg = { mode: 'new', users: { m: BIZ }, sa: {}, biz: { [BIZ]: { dataRoot: 'b', features: FEAT, name: 'עסק בדיקה' } }, admins: { [`b/${BIZ}/|m`]: 1 }, staff: { [`b/${BIZ}/|m`]: 1 }, ctx: { hasTouch: true, isMobile: true, viewport: { width: 360, height: 740 } } };
  const { page } = await H.newPage(browser, www, cfg, [], 'm');
  const errs = []; page.on('pageerror', (e) => errs.push(String(e.message || e)));
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await H.settle(page, 500);
  // מסך בדיקה: רשומה (rec), חודש (mon), ערך מהשרת (def)
  await page.evaluate(() => {
    window.T = { rec: 'r1', mon: 'ינואר', def: '', load: 0, n: 0 };
    V.kt = () => ({ t: 'בדיקה', h: T.load ? '<p>טוען…</p>' : `<p>${T.mon}</p><div style="height:900px"></div><div class="card"><textarea id="ta">${T.def}</textarea><button data-a="ktSend" data-id="${T.rec}">שליחה</button><button data-a="ktOther" data-id="${T.rec}">אחר</button></div><input id="solo"><button data-a="ktMon">חודש</button><button data-a="ktRec">רשומה</button><button data-a="ktClr">ניקוי</button><form data-f="ktF"><input name="a"><button id="fs">שמור</button></form><input type="password" id="pw"><p>${T.n++}</p>` });
    ACT.ktSend = () => { T.sent = document.getElementById('ta').value; setTimeout(rerender, 30); };
    ACT.ktOther = () => setTimeout(rerender, 30);
    ACT.ktMon = () => { T.mon = 'פברואר'; rerender(); };
    ACT.ktRec = () => { T.rec = 'r2'; rerender(); };
    ACT.ktClr = () => rerender();
    FRM.ktF = (f) => { T.f = f.a.value; setTimeout(rerender, 30); };
  });
  const open = () => page.evaluate(() => { Object.assign(T, { rec: 'r1', mon: 'ינואר', def: '', load: 0 }); NAV = [{ v: 'home' }, { v: 'kt' }]; go('home'); go('kt'); }).then(() => page.waitForTimeout(30)).then(() => page.evaluate(() => document.querySelectorAll('#main input,#main textarea').forEach((e) => { e.value = ''; })));
  const v = (s) => page.evaluate((q) => { const e = document.querySelector(q); return e ? Object.getOwnPropertyDescriptor(e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value').get.call(e) : null; }, s); // קריאה שלא נחשבת קריאה של האפליקציה
  const type = async (s, t) => { await page.focus(s); await page.keyboard.type(t); };
  const re = async () => { await page.evaluate(() => rerender()); await page.waitForTimeout(80); };
  const tap = async (a) => { await page.click(a); await page.waitForTimeout(150); };

  await open(); await type('#ta', 'שלום עולם'); await page.keyboard.press('ArrowRight');
  const y0 = await page.evaluate(() => scrollY); const s0 = await page.evaluate(() => document.activeElement.selectionStart);
  await re();
  const a = await page.evaluate(() => ({ id: document.activeElement.id, s: document.activeElement.selectionStart, y: scrollY }));
  check('רענון בזמן הקלדה: הטקסט, הסמן והפוקוס נשארים', (await v('#ta')) === 'שלום עולם' && a.id === 'ta' && a.s === s0, a);
  check('רענון בזמן הקלדה: בלי קפיצה במסך', Math.abs(a.y - y0) <= 1, [y0, a.y]);
  await page.keyboard.type('!'); await re(); await re();
  check('ממשיכים להקליד, וגם רענון חוזר', (await v('#ta')).length === 10, await v('#ta'));
  await page.evaluate(() => document.activeElement.blur()); await re();
  check('גם כשהמקלדת סגורה', (await v('#ta')).length === 10);
  check('בלי פוקוס – לא קופצים לשדה', await page.evaluate(() => document.activeElement.id !== 'ta'));
  await page.evaluate(() => { T.load = 1; rerender(); }); await page.waitForTimeout(50); await page.evaluate(() => { T.load = 0; rerender(); }); await page.waitForTimeout(50);
  check('"טוען…" באמצע – הטקסט חוזר', (await v('#ta')).length === 10);
  await open(); await type('#ta', 'טקסט'); await type('#solo', 'שני'); await tap('[data-a=ktOther]');
  check('כפתור אחר באותה רשומה – הטקסט בכרטיס נשאר', (await v('#ta')) === 'טקסט');
  await open(); await type('#ta', 'לשליחה'); await tap('[data-a=ktSend]');
  check('אחרי שליחה – השדה ריק', (await v('#ta')) === '' && (await page.evaluate(() => T.sent)) === 'לשליחה', [await v('#ta'), await page.evaluate(() => T.sent)]);
  await open(); await type('[name=a]', '55'); await page.keyboard.press('Enter'); await page.waitForTimeout(150);
  check('אחרי שמירת טופס – השדה ריק', (await v('[name=a]')) === '' && (await page.evaluate(() => T.f)) === '55');
  await open(); await type('#ta', 'רשומה 1'); await tap('[data-a=ktRec]');
  check('רשומה אחרת – הטקסט לא עובר אליה', (await v('#ta')) === '');
  await open(); await type('#ta', 'ינואר'); await type('#solo', '100'); await tap('[data-a=ktMon]');
  check('חודש אחר – הטקסט לא עובר אליו', (await v('#ta')) === '' && (await v('#solo')) === '');
  await open(); await type('#solo', 'x'); await tap('[data-a=ktClr]');
  check('ניקוי – לא חוזר', (await v('#solo')) === '');
  await open(); await type('#ta', 'שלי'); await page.evaluate(() => { T.def = 'ערך חדש מהשרת'; rerender(); }); await page.waitForTimeout(50);
  check('ערך חדש מהשרת – לא נדרס', (await v('#ta')) === 'ערך חדש מהשרת');
  await open(); await type('#pw', 'sod'); await re();
  check('סיסמה – לא נשמרת', (await v('#pw')) === '');
  await open(); await type('#ta', 'מסך'); await page.evaluate(() => go('more')); await page.waitForTimeout(100); await open(); await page.waitForTimeout(50);
  check('יציאה מהמסך וחזרה מיד – הטקסט נשמר או ריק, בלי שגיאה', ['', 'מסך'].includes(await v('#ta')));
  // 23.12.2026: שדה שהמסך שומר בעצמו (data-i), והמסך טען בכוונה ערך אחר (עובד אחר ערך) – מוצג הערך של המסך ולא מה שהוקלד
  await page.evaluate(() => { T.m = '7'; INP.ktM = (el) => { T.m = el.value; }; V.kt2 = () => ({ t: 'בדיקה', h: `<div class="card"><input id="mf" data-i="ktM" value="${T.m}"></div>` }); go('kt2'); });
  await page.fill('#mf', '5'); await re();
  check('שדה שהמסך שומר בעצמו – ההקלדה נשארת ברענון', (await v('#mf')) === '5');
  await page.evaluate(() => { T.m = '7'; rerender(); }); await page.fill('#mf', '5'); await page.evaluate(() => { T.m = '7'; rerender(); }); await page.waitForTimeout(50);
  check('המסך טען בכוונה ערך של עובד אחר – ההקלדה הישנה לא מוצגת במקומו', (await v('#mf')) === '7', await v('#mf'));
  // 23.12.2026 (סבב 2): data-i שהוא רק מספר שורה (בלי מטפל) – שדה רגיל, מוגן
  await page.evaluate(() => { V.kt3 = () => ({ t: 'בדיקה', h: '<div class="card"><input id="nf" data-i="0" data-f="phone"></div>' }); go('kt3'); });
  await type('#nf', '0501234567'); await re();
  check('שדה עם מספר שורה (טופס עריכה) – הטקסט נשאר ברענון', (await v('#nf')) === '0501234567', await v('#nf'));
  // data-keep: נשאר גם אחרי לחיצה על כפתור אחר, אחרי פעולה שנכשלה ואחרי יציאה וחזרה; נמחק רק כשהפעולה הצליחה; לא עובר לרשומה אחרת
  await page.evaluate(() => { T.k = 'a'; V.kt4 = () => ({ t: 'בדיקה', h: `<div class="card"><input id="kf" data-keep="kt|${T.k}|x"><select id="ks" data-keep="kt|${T.k}|s"><option value="1">1</option><option value="2">2</option></select><button data-a="kkOther">אחר</button><button data-a="kkFail">שליחה</button><button data-a="kkOk">שליחה</button></div>` });
    ACT.kkOther = () => setTimeout(rerender, 20); ACT.kkFail = () => { T.kv = document.getElementById('kf').value; setTimeout(rerender, 20); }; ACT.kkOk = () => { T.kv = document.getElementById('kf').value; window.__keepT.del('kt|' + T.k); setTimeout(rerender, 20); }; go('kt4'); });
  await type('#kf', 'טקסט'); await page.selectOption('#ks', '2');
  const kk = async () => [await v('#kf'), await page.evaluate(() => document.getElementById('ks').value)];
  await re(); check('data-keep – רענון: הטקסט והבחירה נשארו', (await kk()).join() === 'טקסט,2', await kk());
  await page.click('[data-a=kkOther]'); await page.waitForTimeout(80); check('data-keep – כפתור אחר', (await kk()).join() === 'טקסט,2', await kk());
  await page.click('[data-a=kkFail]'); await page.waitForTimeout(80); check('data-keep – הפעולה נכשלה', (await kk()).join() === 'טקסט,2', await kk());
  await page.evaluate(() => go('home')); await page.waitForTimeout(50); await page.evaluate(() => go('kt4')); await page.waitForTimeout(80); check('data-keep – יציאה מהמסך וחזרה', (await kk()).join() === 'טקסט,2', await kk());
  await page.evaluate(() => { T.k = 'b'; rerender(); }); await page.waitForTimeout(50); check('data-keep – רשומה אחרת: ריק', (await kk()).join() === ',1', await kk());
  await page.evaluate(() => { T.k = 'a'; rerender(); }); await page.waitForTimeout(50); check('data-keep – חזרה לרשומה', (await kk()).join() === 'טקסט,2', await kk());
  await page.click('[data-a=kkOk]'); await page.waitForTimeout(80); check('data-keep – נשלח בהצלחה: מתנקה', (await kk()).join() === ',1', await kk());
  // חלון
  const D = (t) => page.evaluate((x) => { dlg(`<h3>${x}</h3><textarea id="dt"></textarea>`); }, t);
  await D('חלון א'); await type('#dt', 'בחלון'); await D('חלון א'); await page.waitForTimeout(50);
  check('חלון שנבנה מחדש – הטקסט נשאר', (await v('#dt')) === 'בחלון');
  await D('חלון ב'); await page.waitForTimeout(50);
  check('חלון אחר – הטקסט לא עובר', (await v('#dt')) === '');
  await page.evaluate(() => closeDlg());
  check('בלי שגיאות JS', !errs.length, errs); // לפני הסבב – בסבב נפתחים גם מסכים שדורשים מזהה, בלי מזהה
  // מסכים אמיתיים: כל שדה טקסט ריק שמוצג – מקלידים, מרעננים ברקע, ובודקים שנשאר
  const views = await page.evaluate(() => Object.keys(V).filter((k) => !['kt', 'pos', 'login'].includes(k)));
  const lost = []; let n = 0, scr = 0;
  for (const k of views) {
    const r = await page.evaluate(async (vw) => {
      const w = (ms) => new Promise((z) => setTimeout(z, ms));
      try { if (document.getElementById('dlg').open) closeDlg(); NAV = [{ v: 'home' }, { v: vw }]; render(0); } catch (e) { return null; }
      await w(120); if (cur().v !== vw || document.body.classList.contains('pos-on')) return null;
      const L = [...document.querySelectorAll('#main textarea,#main input')].filter((e) => e.offsetParent && !e.value && !e.disabled && !e.readOnly && /^(text|textarea|tel|email|search)$/.test(e.type)).slice(0, 6);
      const out = { n: L.length, lost: [] };
      for (const e of L.map((x, i) => i)) {
        const q = () => [...document.querySelectorAll('#main textarea,#main input')].filter((x) => x.offsetParent && !x.disabled && !x.readOnly && /^(text|textarea|tel|email|search)$/.test(x.type));
        const el = q().filter((x) => !x.value)[0]; if (!el) break;
        const i = q().indexOf(el); el.focus(); el.value = '12'; el.dispatchEvent(new Event('input', { bubbles: true })); await w(20);
        const was = q()[i] && q()[i].value; try { rerender(); } catch (x) { break; } await w(20);
        const el2 = q()[i]; if (was && (!el2 || el2.value !== was)) out.lost.push([e, el.id || el.name || el.dataset.i || el.placeholder, was, el2 && el2.value]);
      }
      return out;
    }, k);
    if (r && r.n) { scr++; n += r.n; if (r.lost.length) lost.push([k, r.lost]); }
  }
  check(`מסכים אמיתיים: ${scr} מסכים, ${n} שדות – שום טקסט לא נמחק ברענון`, scr > 3 && !lost.length, lost);
  await browser.close(); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
