'use strict';
// קטגוריה גם במוצר קיים + מבצע מתוך תמחור חשבונית (2.12.2026): www/pricing.js + www/pricing-promo.js. רשת מדומה (בלי אמולטור).
// שימוש: node ui-pi-promo.js <www-dir> [shots-dir]
const path = require('path');
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const ok = (route, result) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result }) });
const calls = [];
const CATS = [{ id: 'c1', name: 'חטיפים', parent: '', ord: 0 }, { id: 'c2', name: 'שתייה', parent: '', ord: 1 }, { id: 'c1s', name: 'מלוחים', parent: 'c1', ord: 0 }];
const LINES = [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 2.5, price: 5.9, pid: 'pA' }, { n: 'ביסלי', bc: '729002', qty: 5, unit: 'u', cost: 4, price: 6.9, pid: 'pB' }, { n: 'חדש', bc: '729003', qty: 2, unit: 'u', cost: 1 }];
const M = [{ m: { pid: 'pA', name: 'במבה', price: 5.9, sup: 'אסם', costx: 2.5, cost: 2.95, q: {}, cat: 'c1', sub: 'c1s' }, k: 'pid', oth: [] }, { m: { pid: 'pB', name: 'ביסלי', price: 6.9, sup: 'אסם', costx: 4, cost: 4.72, q: {}, cat: '', sub: '' }, k: 'pid', oth: [] }, { k: '', oth: [] }];
// "שרת" המבצעים
const PR = { pr1: { id: 'pr1', n: 'במבה 3 ב-10', type: 'nForX', cnt: 3, price: 1000, on: true, from: '2026-11-01', to: '2099-12-31', pids: ['pA', 'pX'] }, pr2: { id: 'pr2', n: 'חטיפים 20%', type: 'pct', pct: 20, on: true, pids: ['pX', 'pY'] } };
const view = (p) => Object.assign({}, p, { np: p.pids.length, nc: 0, ed: true, cx: p.cx || '', pids: undefined });
let nid = 0;
(async () => {
  const www = process.argv[2];
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm@x.co'); await page.setViewportSize({ width: 360, height: 760 });
  for (const fn of ['piClaim', 'piDraft', 'piBeat', 'piRelease', 'piFinish', 'piPromo']) await ctx.route('**/' + fn, async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData()).data || {}; } catch (e) { /* */ }
    calls.push({ fn, b: JSON.parse(JSON.stringify(b)) });
    if (fn === 'piClaim') return ok(route, { ok: true, id: b.id, inv: { st: 'new', sup: 'אסם', inv: '1', date: '2026-11-12', lines: JSON.parse(JSON.stringify(LINES)), np: 0 }, rev: 0, lk: { uid: 'm', name: 'm', t: Date.now() }, until: Date.now() + 1e6, vat: 18, ord: true, m: M, sav: 1, cats: CATS, pcat: 1, pro: 1 });
    if (fn === 'piDraft') return ok(route, { ok: true, rev: (b.rev || 0) + 1 });
    if (fn === 'piPromo') {
      if (b.op === 'get') {
        const all = Object.values(PR);
        return ok(route, { ok: true, today: '2026-12-02', pr: all.filter((p) => p.pids.some((x) => b.pids.includes(x))).map((p) => Object.assign(view(p), { mine: b.pids.filter((x) => p.pids.includes(x)) })), all: all.map(view) });
      }
      if (b.op === 'set') { const id = b.id || 'new' + (++nid); PR[id] = Object.assign({ pids: [] }, PR[id] || {}, b.p, { id, cx: 'q' }); if (!PR[id].pids.includes(b.pid)) PR[id].pids.push(b.pid); return ok(route, { ok: true, id }); }
      if (b.op === 'att') { PR[b.id].pids.push(b.pid); PR[b.id].cx = 'q'; return ok(route, { ok: true, id: b.id }); }
      if (b.op === 'det') { PR[b.id].pids = PR[b.id].pids.filter((x) => x !== b.pid); return ok(route, { ok: true, id: b.id }); }
    }
    return ok(route, { ok: true, dup: false, updated: 2, added: 1, qty: 17, sv: 0, cr: 0 });
  });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => localStorage.setItem('lp-pione', 'all')); // 15.12.2026: הבדיקה הזו – על רשימת כל השורות (pricing-one.js)
  await page.evaluate(() => { const sh = document.getElementById('sheet'); if (sh && !sh.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 300);
  const shots = process.argv[3]; if (shots) require('fs').mkdirSync(shots, { recursive: true });
  await page.evaluate(() => go('piEd', 'i1')); await sleep(1800);
  // 1. קטגוריה בכל השורות
  const c1 = await page.evaluate(() => [0, 1, 2].map((i) => { const s = document.querySelector(`#pil${i} select[data-c="cpCat"]`), u = document.querySelector(`#pil${i} select[data-c="cpSub"]`); return s ? { cat: s.value, sub: u && u.value, req: s.required } : null; }));
  check('קטגוריה מוצגת בכל השורות: קיים עם קטגוריה (מסומנת), קיים בלי, חדש (חובה)', c1[0] && c1[0].cat === 'c1' && c1[0].sub === 'c1s' && !c1[0].req && c1[1] && c1[1].cat === '' && !c1[1].req && c1[2] && c1[2].req, c1);
  let o = await page.evaluate(() => PI.out());
  check('בלי שינוי – לא נשלחת קטגוריה למוצר קיים', !('cat' in o[0]) && !('cat' in o[1]), o);
  await page.evaluate(() => { const s = document.querySelector('#pil1 select[data-c="cpCat"]'); s.value = 'c2'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.evaluate(() => { const s = document.querySelector('#pil0 select[data-c="cpSub"]'); s.value = ''; s.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(300);
  o = await page.evaluate(() => PI.out());
  check('שינוי קטגוריה / הסרת תת קטגוריה במוצר קיים – נשלח', o[1].cat === 'c2' && !o[1].sub && o[0].cat === 'c1' && !('sub' in o[0]), o);
  await page.evaluate(() => { const s = document.querySelector('#pil0 select[data-c="cpSub"]'); s.value = 'c1s'; s.dispatchEvent(new Event('change', { bubbles: true })); });
  o = await page.evaluate(() => PI.out());
  check('חזרה לקטגוריה שבמלאי – בלי שינוי', !('cat' in o[0]) && !('sub' in o[0]), o);
  await sleep(2000);
  const dr = calls.filter((c) => c.fn === 'piDraft').pop();
  check('הטיוטה בשרת כוללת את הקטגוריה החדשה', dr && dr.b.lines[1].cat === 'c2', dr && dr.b.lines);
  // 2. מבצע בשורה
  const t1 = await page.evaluate(() => ({ a: document.querySelector('#pil0 .pro') && document.querySelector('#pil0 .pro').innerText, b: document.querySelector('#pil1 .pro') && document.querySelector('#pil1 .pro').innerText, c: document.querySelector('#pil2 .pr').innerText }));
  check('בשורה: מבצע קיים מוצג, "＋ הוספת מבצע", ומוצר חדש – הסבר', /במבצע/.test(t1.a) && /3 ב-10/.test(t1.a) && /עריכה/.test(t1.a) && /הוספת מבצע/.test(t1.b) && /אחרי שהמוצר נשמר/.test(t1.c), t1);
  if (shots) await page.screenshot({ path: path.join(shots, 'pi-line.png'), fullPage: true });
  // 3. מבצע חדש לביסלי → שמירה → הדפסה → חזרה לחשבונית
  await page.evaluate(() => document.querySelector('#pil1 [data-a="piPro"]').click()); await sleep(800);
  const s1 = await page.evaluate(() => ({ v: cur().v, t: document.querySelector('#main').innerText }));
  check('מסך המבצע: אין מבצע, צירוף למבצע קיים (2)', s1.v === 'piPro' && /אין מבצע על המוצר/.test(s1.t) && /צירוף למבצע קיים/.test(s1.t) && /חטיפים 20%/.test(s1.t), s1);
  await page.evaluate(() => document.querySelector('[data-a="piProN"]').click()); await sleep(300);
  await page.evaluate(() => { const set = (k, v) => { const i = document.querySelector(`input[data-k="${k}"]`); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }; set('price', '4,90'); set('to', '2026-12-20'); });
  if (shots) await page.screenshot({ path: path.join(shots, 'pi-promo-form.png'), fullPage: true });
  await page.evaluate(() => document.querySelector('form[data-f="piProS"]').requestSubmit()); await sleep(900);
  const st = calls.filter((c) => c.fn === 'piPromo' && c.b.op === 'set').pop();
  check('שמירה: piPromo set עם מחיר באגורות, תאריכים, המוצר', st && st.b.pid === 'pB' && st.b.p.type === 'fixed' && st.b.p.price === 490 && st.b.p.to === '2026-12-20' && st.b.p.from && st.b.p.on === true && !st.b.id, st);
  const s2 = await page.evaluate(() => document.querySelector('#main').innerText);
  check('אחרי השמירה: "המבצע נשמר", ממתין לכספית, הדפס', /המבצע נשמר/.test(s2) && /ממתין לכספית/.test(s2) && !!(/הדפס מבצע/.test(s2)), s2.slice(0, 400));
  await page.evaluate(() => document.querySelector('[data-a="piProP"]').click()); await sleep(800);
  const sp = await page.evaluate(() => ({ v: cur().v, now: SHP && SHP.now, reg: SHP && SHP.reg, kind: SHP && SHP.kind, vf: SHP && SHP.vf, n: SHP && SHP.n }));
  check('הדפסה: פתק מבצע ממולא מהמבצע', sp.v === 'shPromo' && sp.kind === 'B' && sp.now === '4.9' && sp.reg === '6.9' && sp.vf === '2026-12-20', sp);
  await page.evaluate(() => document.querySelector('form[data-f="shpromo"]').requestSubmit()); await sleep(800);
  const bk = await page.evaluate(() => ({ v: cur().v, a: cur().a, nav: NAV.map((x) => x.v) }));
  check('אחרי אישור הפתק – חזרה לעמוד התמחור', bk.v === 'piEd' && bk.a === 'i1' && !bk.nav.includes('piPro'), bk);
  // 4. עריכת מבצע קיים (במבה, 3 ב-10 → 4 ב-10)
  await sleep(600);
  await page.evaluate(() => document.querySelector('#pil0 [data-a="piPro"]').click()); await sleep(800);
  await page.evaluate(() => document.querySelector('[data-a="piProE"][data-id="pr1"]').click()); await sleep(300);
  const f1 = await page.evaluate(() => ({ cnt: document.querySelector('input[data-k="cnt"]').value, tot: document.querySelector('input[data-k="tot"]').value, t: document.querySelector('#main').innerText }));
  check('עריכה: הטופס נטען מהמבצע (כמות, מחיר, אזהרה – 2 מוצרים)', f1.cnt === '3' && f1.tot === '10' && /2 מוצרים/.test(f1.t), f1);
  await page.evaluate(() => { const i = document.querySelector('input[data-k="cnt"]'); i.value = '4'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('form[data-f="piProS"]').requestSubmit(); }); await sleep(900);
  const st2 = calls.filter((c) => c.fn === 'piPromo' && c.b.op === 'set').pop();
  check('עריכה: set עם id, כמות 4', st2.b.id === 'pr1' && st2.b.p.cnt === 4 && st2.b.p.price === 1000 && st2.b.p.type === 'nForX', st2);
  await page.evaluate(() => document.querySelector('[data-a="piProB"]').click()); await sleep(500);
  check('"חזרה לתמחור" – חוזר לחשבונית', await page.evaluate(() => cur().v === 'piEd'));
  // 5. צירוף לבמבה למבצע קיים (חטיפים 20%) + בדיקה בטופס
  await page.evaluate(() => document.querySelector('#pil0 [data-a="piPro"]').click()); await sleep(800);
  await page.evaluate(() => { window.ask = (m, fn) => fn(); /* כמו ask של האפליקציה: "כן" מפעיל את הפונקציה (8.12.2026 – askP) */ document.querySelector('[data-a="piProA"][data-id="pr2"]').click(); }); await sleep(900);
  const at = calls.filter((c) => c.fn === 'piPromo' && c.b.op === 'att').pop();
  check('צירוף: att עם המבצע והמוצר', at && at.b.id === 'pr2' && at.b.pid === 'pA', at);
  await page.evaluate(() => document.querySelector('[data-a="piProB"]').click()); await sleep(300);
  await page.evaluate(() => document.querySelector('#pil1 [data-a="piPro"]').click()); await sleep(800);
  await page.evaluate(() => document.querySelector('[data-a="piProN"]').click()); await sleep(200);
  const n0 = calls.length;
  await page.evaluate(() => { const r = document.querySelector('input[data-c="piProT"][value="pct"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
  await page.evaluate(() => { const i = document.querySelector('input[data-k="pct"]'); i.value = '150'; i.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('form[data-f="piProS"]').requestSubmit(); }); await sleep(300);
  const e1 = await page.evaluate(() => document.querySelector('#main').innerText);
  check('אחוז לא תקין – הודעה, בלי שליחה', /בין 1 ל-99/.test(e1) && calls.length === n0, e1.slice(0, 300));
  const ov = await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('#main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1; }).length; });
  check('360px בלי גלישה', ov === 0, ov);
  await page.evaluate(() => document.querySelector('[data-a="piProX"]').click()); await sleep(200);
  await page.evaluate(() => document.querySelector('[data-a="piProB"]').click()); await sleep(400);
  // 6. סיום: הקטגוריה החדשה נשלחת
  await page.evaluate(() => { PI.ed().L[2].price = 3; const s = document.querySelector('#pil2 select[data-c="cpCat"]'); s.value = 'c1'; s.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
  await page.evaluate(() => ACT.piFin()); await sleep(400);
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="piFinF"]'); if (f) f.requestSubmit(); }); await sleep(1200);
  const fin = calls.filter((c) => c.fn === 'piFinish').pop();
  check('סיום: הקטגוריה החדשה בשורת המוצר הקיים', fin && fin.b.lines[1].cat === 'c2' && !('cat' in fin.b.lines[0]) && fin.b.lines[2].cat === 'c1', fin && fin.b.lines);
  check('אין שגיאות JavaScript', !page.__errors.length, page.__errors);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
