'use strict';
// שלב 1 (19.12.2026): מנהל העסק (לא מנהל־על) – "הרשאות" לעובדים ודרגות במסך העובדים, בלי מתגי קופה כשאין תוספת pos;
// "תוספות" בהגדרות: מתגים לרשימה הסגורה בלבד, השאר "בתשלום – לבקשה"; קטגוריה עם רשומות לא נמחקת.
// לארג' פעמי (legacy): אין "תוספות". רשת מדומה (בלי אמולטור); fnCall מוחלף כדי לראות מה נשלח לשרת.
// שימוש: node ui-owner-perms.js <www-dir> [out.json] [shots-dir]
const fs = require('fs'); const path = require('path'); const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
const BASE = Object.fromEntries(['scan', 'shelf', 'tasks', 'suppliers', 'cashClose', 'orders'].map((k) => [k, true]));
let fail = 0; const res = []; const check = (n, ok, info) => { if (!ok) fail++; res.push({ n, ok: !!ok, info }); console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, www, bizId, features, label) {
  const cfg = { mode: 'new', users: { m: bizId }, biz: { [bizId]: { dataRoot: 'b', features, name: 'Demo Shop' } }, admins: { [`b/${bizId}/|m`]: 1 } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], label); await page.setViewportSize({ width: 360, height: 740 });
  await H.login(page, 'm@x.co'); await sleep(700);
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s) s.hidden = true;
    window.__calls = []; window.fnCall = async (n, d) => { window.__calls.push([n, JSON.parse(JSON.stringify(d || {}))]); if (n === 'setOwnFeatures') return { ok: true, features: Object.assign({}, SY.biz.features, d.features) }; if (n === 'setStaffPerms') return { ok: true, perms: d.perms, rank: d.rank || '' }; return { ok: true }; };
    ADM.staff = [{ uid: 'w1', name: 'עובדת', email: 'w1@x.co', role: 'employee', phone: '0501234567', active: true, rank: '', perms: null, br: null }, { uid: 'm', name: 'מנהל', email: 'm@x.co', role: 'manager', phone: '0501234568', active: true, rank: '', perms: null, br: null }]; ADM.ranks = []; ADM.staffErr = ''; });
  return { ctx, page };
}

(async () => {
  const [www, out, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png') }); };
  const browser = await H.launch();

  // ---------- עסק בלי קופה ----------
  {
    const { ctx, page } = await open(browser, www, 'biz-o', BASE, 'own-o');
    const st = await page.evaluate(() => { NAV = [{ v: 'home' }, { v: 'staff' }]; render(0); const m = document.getElementById('main');
      return { sa: !!SY.sa, a: isA(), permW1: !!m.querySelector('[data-a=admPerm][data-uid=w1]'), permM: !!m.querySelector('[data-a=admPerm][data-uid=m]'), rankNew: !!m.querySelector('[data-a=admRank][data-id=""]'), add: !!m.querySelector('form[data-f=admStaffAdd]') }; });
    await shot(page, 'owner-staff');
    check('1 מנהל העסק (לא מנהל־על): "הרשאות" לעובד, לא לעצמו; "＋ דרגה חדשה"; בלי טופס הוספת עובד', !st.sa && st.a && st.permW1 && !st.permM && st.rankNew && !st.add, st);
    const dl = await page.evaluate(() => { ACT.admPerm(document.querySelector('[data-a=admPerm][data-uid=w1]')); const f = document.querySelector('#dlg form[data-f=admPermSave]');
      return { f: !!f, pos: !!(f && f.querySelector('[name=p_pos]')), posMgr: !!(f && f.querySelector('[name=p_posMgr]')), incW: !!(f && f.querySelector('[name=p_incW]')), tkS: !!(f && f.querySelector('[name=p_tkS]')), yl: !!(f && f.querySelector('[name=p_yl]')) }; });
    await shot(page, 'owner-perm-dlg');
    check('2 חלון ההרשאות: בלי מתגי קופה (אין pos בעסק) ובלי "שלוחות הקו" (אין yemot); מתגים רגילים ו"שליחת משימות" מוצגים', dl.f && !dl.pos && !dl.posMgr && dl.incW && dl.tkS && !dl.yl, dl);
    const sv = await page.evaluate(async () => { const f = document.querySelector('#dlg form[data-f=admPermSave]'); f.querySelector('[name=p_incR]').checked = true; await FRM.admPermSave(f); await new Promise((r) => setTimeout(r, 50)); const c = window.__calls.find((x) => x[0] === 'setStaffPerms'); return c ? c[1] : null; });
    check('3 שמירה שולחת setStaffPerms לעובד; מתגי קופה שלא הוצגו נשלחים כמו שהיו (כבויים)', sv && sv.uid === 'w1' && sv.perms.incR === true && sv.perms.pos === false && sv.perms.posMgr === false && sv.perms.ord === true, sv);
    const se = await page.evaluate(() => { NAV = [{ v: 'home' }, { v: 'settings' }]; render(0); return !!document.querySelector('#main [data-v=bzAdd]'); });
    check('4 בהגדרות של מנהל העסק – שורה "תוספות"', se);
    const ad = await page.evaluate(() => { NAV = [{ v: 'home' }, { v: 'settings' }, { v: 'bzAdd' }]; render(0); const m = document.getElementById('main');
      return { sw: [...m.querySelectorAll('[data-a=bzAddT]')].map((b) => b.dataset.k), paid: [...m.querySelectorAll('[data-paid]')].map((b) => b.dataset.paid), txt: m.innerText }; });
    await shot(page, 'owner-addons');
    const OWN = ['suppliers', 'tasks', 'cashClose', 'orders', 'groups', 'shelf', 'scan', 'showHs', 'showAct', 'showEnt', 'clock']; // clock – שעון נוכחות (שלב 3)
    check('5 מסך תוספות: מתגים רק ל-11 התוספות הסטנדרטיות; קופה ואחרות "בתשלום – לבקשה" בלי מתג; בלי "בקשות לעדכון"', ad.sw.length === 11 && ad.sw.every((k) => OWN.includes(k)) && ad.paid.includes('pos') && ad.paid.every((k) => !OWN.includes(k)) && !ad.paid.includes('requests') && /בתשלום – לבקשה/.test(ad.txt) && /פנה למנהל המערכת/.test(ad.txt) && !/לארג/.test(ad.txt), ad);
    const tg = await page.evaluate(async () => { await ACT.bzAddT(document.querySelector('[data-a=bzAddT][data-k=tasks]')); const c = window.__calls.filter((x) => x[0] === 'setOwnFeatures'); return { c, tasks: bzF('tasks'), chip: (document.querySelector('[data-a=bzAddT][data-k=tasks]') || {}).textContent }; });
    check('6 לחיצה על מתג "משימות" – setOwnFeatures({features:{tasks:false}}), והמסך מתעדכן', tg.c.length === 1 && JSON.stringify(tg.c[0][1]) === '{"features":{"tasks":false}}' && tg.tasks === false && tg.chip === 'כבוי', tg);
    const cd = await page.evaluate(() => { const c = S.cats.find((x) => x.kind === 'exp'); S.tx.push({ id: 'tq1', t: 'exp', cat: c.id, amt: 10, date: today() }); ACT.catDel({ dataset: { id: c.id } }); const still = S.cats.some((x) => x.id === c.id); S.tx = S.tx.filter((t) => t.id !== 'tq1'); return { still, toast: [...document.querySelectorAll('.toast')].map((e) => e.textContent).join('|') }; });
    check('7 מחיקת קטגוריה שיש בה רשומות – נחסמת, עם ההודעה "יש בקטגוריה רשומות – אפשר להסתיר"', cd.still && /יש בקטגוריה רשומות/.test(cd.toast), cd);
    check('8 אין שגיאות JS (עסק בלי קופה)', page.__errors.length === 0, page.__errors);
    await ctx.close();
  }
  // ---------- עסק עם קופה ----------
  {
    const { ctx, page } = await open(browser, www, 'biz-p', Object.assign({ pos: true }, BASE), 'own-p');
    const dl = await page.evaluate(() => { NAV = [{ v: 'home' }, { v: 'staff' }]; render(0); ACT.admPerm(document.querySelector('[data-a=admPerm][data-uid=w1]')); const f = document.querySelector('#dlg form[data-f=admPermSave]'); return { pos: !!(f && f.querySelector('[name=p_pos]')), posMgr: !!(f && f.querySelector('[name=p_posMgr]')) }; });
    check('9 עסק עם תוספת קופה: מתגי הקופה מוצגים למנהל העסק', dl.pos && dl.posMgr, dl);
    check('10 אין שגיאות JS (עסק עם קופה)', page.__errors.length === 0, page.__errors);
    await ctx.close();
  }
  // ---------- לארג' פעמי ----------
  {
    const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: BASE } }, admins: { '|m': 1 } };
    const { ctx, page } = await H.newPage(browser, www, cfg, [], 'own-lp'); await page.setViewportSize({ width: 360, height: 740 });
    await H.login(page, 'm@x.co'); await sleep(700);
    const lp = await page.evaluate(() => { NAV = [{ v: 'home' }, { v: 'settings' }]; render(0); return { lp: bzIsLp(), row: !!document.querySelector('#main [data-v=bzAdd]') }; });
    check('11 לארג\' פעמי (legacy): אין שורת "תוספות" בהגדרות', lp.lp && !lp.row, lp);
    check('12 אין שגיאות JS (לארג\' פעמי)', page.__errors.length === 0, page.__errors);
    await ctx.close();
  }
  await browser.close();
  if (out) fs.writeFileSync(out, JSON.stringify({ fail, res }, null, 1));
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
