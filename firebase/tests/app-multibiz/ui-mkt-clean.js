'use strict';
// הכנה לשיווק (19.12.2026): בעסק שאינו לארג' פעמי – אין "לארג" בבית / עוד / הגדרות, אין "בקשות לעדכון האפליקציה",
// ב-＋ יש "הכנסה ידנית" ו"הוצאה ידנית" שפותחים את האשף בסוג המתאים, "עוד" מקובץ לקבוצות, כפתור ההגדרות הוא גלגל שיניים,
// ייבוא והשוואות רק ב"עוד". בעסק largpeami – השם, הקידומת LargePami_ והכותרת "מבצע בלארג'!" נשארים.
// רשת מדומה (בלי אמולטור). שימוש: node ui-mkt-clean.js <www-dir> [out.json] [shots-dir]
const fs = require('fs'); const path = require('path'); const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
let fail = 0; const res = []; const check = (n, ok, info) => { if (!ok) fail++; res.push({ n, ok: !!ok, info }); console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SUN = 'M12 2.8v2.6';

(async () => {
  const [www, out, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  const browser = await H.launch();
  const txt = (page, v) => page.evaluate((v) => { NAV = [{ v }]; render(0); return document.getElementById('main').innerText + '\n' + document.getElementById('ttl').innerText; }, v);

  // ---------- עסק אחר ----------
  {
    const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'מאפיית הדגמה' } }, admins: { 'b/biz-o/|m': 1 } };
    const { ctx, page } = await H.newPage(browser, www, cfg, [], 'mkt-o'); await page.setViewportSize({ width: 360, height: 740 });
    await H.login(page, 'm@x.co'); await sleep(700);
    const biz = await page.evaluate(() => { const w = document.querySelector('#sheet h2'); const r = { id: SY.bizId, lp: bzIsLp(), n: bzNmX(), wel: w ? w.textContent : '' }; document.getElementById('sheet').hidden = true; return r; });
    check('0 נכנסו לעסק אחר (מסך הפתיחה – בשם העסק, אם הוצג)', biz.id === 'biz-o' && !biz.lp && biz.n === 'מאפיית הדגמה' && !/לארג/.test(biz.wel), biz);
    const T = { home: await txt(page, 'home'), more: await txt(page, 'more'), settings: await txt(page, 'settings') };
    check('1 אין "לארג" בבית, ב"עוד" ובהגדרות', Object.values(T).every((t) => !/לארג/.test(t)), Object.fromEntries(Object.entries(T).map(([k, t]) => [k, /לארג/.test(t)])));
    check('2 שם העסק מוצג בבית ובשורת הגרסה בהגדרות', T.home.includes('מאפיית הדגמה') && /מאפיית הדגמה · גרסה/.test(T.settings), { s: (T.settings.match(/.{0,20}גרסה.{0,10}/) || [''])[0] });
    check('3 אין "בקשות לעדכון האפליקציה" ואין "גרסת בדיקה" ב"עוד"', !/בקשות לעדכון/.test(T.more) && !/גרסת בדיקה/.test(T.more));
    const mg = await page.evaluate(() => { NAV = [{ v: 'more' }]; render(0); const hs = [...document.querySelectorAll('#main .mgh')].map((h) => h.textContent); const lists = document.querySelectorAll('#main .mlist').length;
      const op = [...document.querySelectorAll('#main .mlist .opt')]; const last = op[op.length - 1]; window.scrollTo(0, document.documentElement.scrollHeight); const fab = document.querySelector('.bar .fab');
      return { hs, lists, n: op.length, mend: !!document.querySelector('#main .mend'), lb: last ? Math.round(last.getBoundingClientRect().bottom) : 0, ft: fab ? Math.round(fab.getBoundingClientRect().top) : 9999, data: !!document.querySelector('#main [data-mgrp=sys] + .mlist [data-v=data]'), fix: !!document.querySelector('#main [data-mgrp=fin] + .mlist [data-v=fix]') }; });
    await shot(page, 'other-more-bottom');
    check('4 "עוד" מקובץ: כותרות מתוך ארבע הקבוצות, רשימה לכל כותרת, גיבוי ב"מערכת", הוצאות קבועות ב"כספים"', mg.hs.length >= 2 && mg.hs.every((h) => ['כספים', 'צוות', 'מכירות והזמנות', 'מערכת'].includes(h)) && mg.lists === mg.hs.length && mg.data && mg.fix, mg);
    check('5 השורה האחרונה ב"עוד" לא מוסתרת מתחת לכפתור ה-＋ (בגלילה עד הסוף)', mg.mend && mg.lb <= mg.ft, mg);
    await page.evaluate(() => { NAV = [{ v: 'more' }]; render(0); window.scrollTo(0, 0); }); await shot(page, 'other-more');
    const hm = await page.evaluate(() => { NAV = [{ v: 'home' }]; render(0); const c = [...document.querySelectorAll('#main .hacts [data-v]')].map((b) => b.dataset.v); return c; });
    check('6 בבית: אין ייבוא / השוואות (רק ב"עוד"); סריקה ודוחות נשארו', !hm.includes('imp') && !hm.includes('cmp') && hm.includes('scan') && hm.includes('rep0'), hm);
    await shot(page, 'other-home');
    const pl = await page.evaluate(async () => { NAV = [{ v: 'home' }]; render(0); ACT.add(); await new Promise((r) => setTimeout(r, 100)); const sh = document.getElementById('sheet');
      const i = sh.querySelector('[data-man] [data-a=pick][data-k=type][data-v=inc]'), e = sh.querySelector('[data-man] [data-a=pick][data-k=type][data-v=exp]'); const r = { i: i ? i.textContent : '', e: e ? e.textContent : '', doc: !!sh.querySelector('[data-a=usOpen]'), lg: /לארג/.test(sh.innerText) };
      return r; });
    await shot(page, 'other-plus');
    const pi = await page.evaluate(async () => { document.querySelector('#sheet [data-man] [data-v=inc]').click(); await new Promise((r) => setTimeout(r, 100)); const r = { t: A && A.type, s: A && A.step, cats: document.querySelectorAll('#sheet [data-a=pick][data-k=cat]').length }; sheetClose(); return r; });
    const pe = await page.evaluate(async () => { ACT.add(); await new Promise((r) => setTimeout(r, 100)); document.querySelector('#sheet [data-man] [data-v=exp]').click(); await new Promise((r) => setTimeout(r, 100)); const r = { t: A && A.type, s: A && A.step, cats: document.querySelectorAll('#sheet [data-a=pick][data-k=cat]').length }; await new Promise((r2) => setTimeout(r2, 50)); return r; });
    await shot(page, 'other-plus-exp');
    await page.evaluate(() => sheetClose());
    check('7 ＋: מתחת ל"הכנסת מסמכים" – "＋ הכנסה ידנית" ו"＋ הוצאה ידנית"', pl.doc && /הכנסה ידנית/.test(pl.i) && /הוצאה ידנית/.test(pl.e) && !pl.lg, pl);
    check('8 לחיצה על "הכנסה ידנית" / "הוצאה ידנית" פותחת את בחירת הקטגוריה בסוג המתאים', pi.t === 'inc' && pi.s === 'cat' && pi.cats > 0 && pe.t === 'exp' && pe.s === 'cat' && pe.cats > 0, { pi, pe });
    const misc = await page.evaluate(() => { const g = document.querySelector('header.top [data-v=settings] svg'); return { fp: bzFP(), pr: bzPromo(), title: document.title, gear: g ? g.innerHTML : '', shp: shpNew('p8').title }; });
    check('9 כותרת מבצע וכותרת הדף לפי שם העסק; קידומת קובץ באנגלית בלבד – שם בעברית = מזהה העסק (biz_o_)', misc.fp === 'biz_o_' && misc.pr === 'מבצע במאפיית הדגמה!' && misc.shp === misc.pr && misc.title === 'מאפיית הדגמה', misc);
    // 19.12.2026 (שלב 1): שמות קבצים – אותיות לטיניות וספרות בלבד
    const fp = await page.evaluate(() => { const b = SY.biz.brand, r = {}; for (const n of ['Pizza Roma 2', 'מאפיה Roma!', 'קפה 24']) { SY.biz.brand = { name: n }; r[n] = bzFP(); } const id = SY.bizId; SY.biz.brand = { name: 'קפה' }; SY.bizId = 'זזז'; try { r.none = bzFP(); } finally { SY.bizId = id; SY.biz.brand = b; } return r; });
    check('9א קידומת קובץ: שם לטיני – השם (Pizza_Roma_2_), שם מעורב – רק החלק הלטיני (Roma_), בלי אותיות לטיניות – מזהה העסק; בלי מזהה – Business_', fp['Pizza Roma 2'] === 'Pizza_Roma_2_' && fp['מאפיה Roma!'] === 'Roma_' && fp['קפה 24'] === 'biz_o_' && Object.values(fp).every((v) => /^[A-Za-z0-9_]+$/.test(v)), fp);
    const ar = await page.evaluate(() => { AR.L = [{ id: 'r1', st: 'new' }, { id: 'r2', st: 'doing' }]; const c = todoC(); NAV = [{ v: 'home' }]; render(0); const h = document.getElementById('main').innerHTML; NAV = [{ v: 'ar' }]; render(0); const v = document.getElementById('main').innerText; AR.L = null; return { cnt: arCnt(), ar: c.ar, arD: c.arD, tile: /data-v="ar"/.test(h), v }; });
    check('9ב "בקשות לעדכון האפליקציה": אין מונה ב"לטיפול", אין משבצת בבית, והמסך עצמו לא זמין', ar.cnt === 0 && ar.ar === 0 && ar.arD === 0 && !ar.tile && /לא זמין/.test(ar.v), ar);
    check('10 כפתור ההגדרות – גלגל שיניים (לא השמש הישנה)', misc.gear && !misc.gear.includes(SUN) && /<circle/.test(misc.gear), misc.gear.slice(0, 80));
    await shot(page, 'other-settings');
    check('11 אין שגיאות JS (עסק אחר)', page.__errors.length === 0, page.__errors);
    await ctx.close();
  }

  // ---------- לארג' פעמי ----------
  {
    const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 } };
    const { ctx, page } = await H.newPage(browser, www, cfg, [], 'mkt-lp'); await page.setViewportSize({ width: 360, height: 740 });
    await H.login(page, 'm@x.co'); await sleep(700);
    const T = { settings: await txt(page, 'settings'), more: await txt(page, 'more') };
    await shot(page, 'lp-more');
    const m = await page.evaluate(() => ({ lp: bzIsLp(), fp: bzFP(), pr: bzPromo(), title: document.title, ord: typeof ordOn === 'function' && ordOn() }));
    check('12 לארג\' פעמי: השם בשורת הגרסה, קידומת LargePami_, "מבצע בלארג\'!", כותרת הדף', m.lp && /לארג׳ פעמי · גרסה/.test(T.settings) && m.fp === 'LargePami_' && m.pr === "מבצע בלארג'!" && m.title === 'לארג׳ פעמי', m);
    check('13 לארג\' פעמי: "בקשות לעדכון האפליקציה" עדיין ב"עוד" (וגם "גרסת בדיקה" כשהזמנות אתר מוצגות)', /בקשות לעדכון האפליקציה/.test(T.more) && (!m.ord || /גרסת בדיקה/.test(T.more)), m);
    check('14 אין שגיאות JS (לארג\' פעמי)', page.__errors.length === 0, page.__errors);
    await ctx.close();
  }
  await browser.close();
  if (out) fs.writeFileSync(out, JSON.stringify({ fail, res }, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
