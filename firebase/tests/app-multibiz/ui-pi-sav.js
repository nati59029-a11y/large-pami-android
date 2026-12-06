'use strict';
// חיסכון לפי עובד וממתין לזיכויים (29.11.2026), www/pricing-sav.js + הבחירות בשורה ב-www/pricing.js. רשת מדומה (בלי אמולטור).
// שימוש: node ui-pi-sav.js <www-dir> [shots-dir]
const path = require('path');
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 500) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const ok = (route, result) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result }) });
const calls = [];
const CRED = { open: [{ id: 'c1', st: 'open', sup: 'שמאי', supId: 's1', pn: 'נייר טואלט', oldEx: 1, newEx: 2, qty: 50, diffEx: 50, diffInc: 59, inv: '77', date: '2026-11-20', byName: 'דני', lnk: 20, links: [{ tx: 't0', amt: 20, inv: 'ז1', date: '2026-11-25' }] }], done: [] };
const SAV = { ok: true, ym: '2026-11', emps: [{ emp: 'e_a', name: 'אבי', all: 12.5, m: { '2026-11': 7 } }], rows: [{ emp: 'e_a', name: 'אבי', pid: 'pA', pn: 'במבה', sup: 'אסם', pinv: 'i1', inv: '5001', date: '2026-11-12', ym: '2026-11', qty: 10, hi: 3, lo: 2.5, unit: 0.5, total: 5 }, { emp: 'e_a', name: 'אבי', pid: 'pA', pn: 'במבה', sup: 'אסם', pinv: 'i2', inv: '5002', date: '2026-11-14', ym: '2026-11', qty: 4, hi: 3, lo: 2.5, unit: 0.5, total: 2 }] };
const LINES = [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 2.5, pid: 'pA' }, { n: 'ביסלי', bc: '729002', qty: 5, unit: 'u', cost: 4, pid: 'pB' }];
const M = [{ m: { pid: 'pA', name: 'במבה', price: 5.9, sup: 'אסם', costx: 3, cost: 3.54, q: {} }, k: 'pid', oth: [] }, { m: { pid: 'pB', name: 'ביסלי', price: 6.9, sup: 'אסם', costx: 3, cost: 3.54, q: {} }, k: 'pid', oth: [] }];
(async () => {
  const www = process.argv[2];
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm@x.co'); await page.setViewportSize({ width: 360, height: 760 });
  for (const fn of ['piSavList', 'piCredList', 'piCredClose', 'piCredLink', 'piClaim', 'piDraft', 'piBeat', 'piRelease', 'piFinish']) await ctx.route('**/' + fn, async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData()).data || {}; } catch (e) { /* */ }
    calls.push({ fn, b });
    if (fn === 'piSavList') return ok(route, SAV);
    if (fn === 'piCredList') return ok(route, CRED);
    if (fn === 'piClaim') return ok(route, { ok: true, id: b.id, inv: { st: 'new', sup: 'אסם', inv: '1', date: '2026-11-12', lines: JSON.parse(JSON.stringify(LINES)), np: 0 }, rev: 0, lk: { uid: 'm', name: 'm', t: Date.now() }, until: Date.now() + 1e6, vat: 18, ord: true, m: M, sav: 1 });
    if (fn === 'piDraft') return ok(route, { ok: true, rev: (b.rev || 0) + 1 });
    return ok(route, { ok: true, closed: 1, part: 0, dup: false, cr: 1, updated: 2, added: 0, qty: 15 });
  });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const sh = document.getElementById('sheet'); if (sh && !sh.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); });
  await H.settle(page, 300);
  // עובדים לבחירה (משכורות)
  await page.evaluate(() => { const c = { id: 'c_emp', name: 'משכורות', kind: 'exp', beh: 'emp' }; S.cats.push(c); S.subs.push({ id: 'e_a', cat: 'c_emp', name: 'אבי' }, { id: 'e_b', cat: 'c_emp', name: 'בני' }); });
  await page.evaluate(() => { PI.sav.ym = '2026-11'; go('piSav'); }); await sleep(1200);
  const s1 = await page.evaluate(() => document.querySelector('#main').innerText);
  check('השוואת מחירים: עובד עם סכום חודשי ו-24 חודשים', /אבי/.test(s1) && /7/.test(s1) && /12\.5/.test(s1), s1.slice(0, 300));
  await page.evaluate(() => document.querySelector('[data-a="psEmp"]').click()); await sleep(700);
  const s2 = await page.evaluate(() => document.querySelector('#main').innerText);
  check('פירוט עובד: מוצר, ספק, ירד מ-ל, שתי חשבוניות וסה"כ', /במבה/.test(s2) && /אסם/.test(s2) && /ירד מ-/.test(s2) && /5001/.test(s2) && /5002/.test(s2) && /סה"כ/.test(s2), s2.slice(0, 500));
  await page.evaluate(() => go('piCred')); await sleep(1200);
  const s3 = await page.evaluate(() => ({ t: document.querySelector('#main').innerText, part: !!document.querySelector('[data-a="pcPart"]'), done: !!document.querySelector('[data-a="pcDone"]') }));
  check('ממתין לזיכויים: שורה, חלקי, כפתורים (מנהל רואה סגירה חלקית)', /שמאי/.test(s3.t) && /נייר טואלט/.test(s3.t) && /התקבל חלקית/.test(s3.t) && s3.part && s3.done && /59/.test(s3.t), s3);
  const ov = await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('#main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1; }).length; });
  check('360px בלי גלישה', ov === 0, ov);
  const shots = process.argv[3]; if (shots) { require('fs').mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, 'cred.png') }); }
  await page.evaluate(() => document.querySelector('[data-a="pcPart"]').click()); await sleep(300);
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="pcDoneF"]'); f.querySelector('input[name=note]').value = 'ז-9'; f.requestSubmit(); }); await sleep(800);
  const cc = calls.filter((c) => c.fn === 'piCredClose').pop();
  check('סגירה חלקית שולחת part:true', cc && cc.b.part === true && cc.b.id === 'c1' && cc.b.note === 'ז-9', cc);
  // עריכת חשבונית: ירידה – בחירת עובד; עלייה – חובה לבחור
  await page.evaluate(() => go('piEd', 'i1')); await sleep(1500);
  const e1 = await page.evaluate(() => ({ sel: [...document.querySelectorAll('#pil0 select[data-c="piDn"] option')].map((o) => o.textContent), rad: document.querySelectorAll('#pil1 input[data-c="piUp"]').length }));
  check('שורה שירדה: "מי הוריד את המחיר?" עם העובדים; שורה שעלתה: שתי בחירות', JSON.stringify(e1.sel) === JSON.stringify(['אף אחד / לא ידוע', 'אבי', 'בני']) && e1.rad === 2, e1);
  if (shots) await page.screenshot({ path: path.join(shots, 'ed.png'), fullPage: true });
  await page.evaluate(() => ACT.piFin()); await sleep(300);
  const blk = await page.evaluate(() => ({ dlg: !!document.querySelector('#dlg[open] form[data-f="piFinF"]'), need: document.getElementById('piu1').classList.contains('need') }));
  check('סיום חסום עד שבוחרים בעלייה', !blk.dlg && blk.need, blk);
  await page.evaluate(() => { const s = document.querySelector('#pil0 select[data-c="piDn"]'); s.value = 'e_b'; s.dispatchEvent(new Event('change', { bubbles: true })); const r = document.querySelector('#pil1 input[data-c="piUp"][value="cr"]'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); });
  await sleep(200);
  const o = await page.evaluate(() => PI.out());
  check('השורות לשליחה כוללות dn/dnN/up', o[0].dn === 'e_b' && o[0].dnN === 'בני' && o[1].up === 'cr', o);
  await page.evaluate(() => { PI.ed().L[1].qty = 0; ACT.piFin(); }); await sleep(300);
  check('סבב 1: "צריך זיכוי" בלי כמות – הסיום חסום', await page.evaluate(() => !document.querySelector('#dlg[open] form[data-f="piFinF"]') && document.getElementById('piu1').classList.contains('need')));
  await page.evaluate(() => { PI.ed().L[1].qty = 5; });
  await page.evaluate(() => ACT.piFin()); await sleep(300);
  check('אחרי הבחירה – חלון הסיום נפתח', await page.evaluate(() => !!document.querySelector('#dlg[open] form[data-f="piFinF"]')));
  await page.evaluate(() => closeDlg());
  // חיבור זיכוי מההוצאות: סכום זהה (39 = 59 − 20) → מחובר לבד
  await page.evaluate(() => { S.subs.push({ id: 's1', cat: (S.cats.find((c) => c.beh === 'sup') || {}).id, name: 'שמאי' }); });
  const n0 = calls.length;
  await page.evaluate(async () => { await PI.crChk([{ id: 'tcr1', t: 'exp', kind: 'credit', sub: 's1', amt: -39.5, inv: 'ז2', date: '2026-11-28' }]); });
  await sleep(500);
  const lk = calls.slice(n0).filter((c) => c.fn === 'piCredLink');
  check('זיכוי בסכום היתרה (±1) – מחובר לבד', lk.length === 1 && JSON.stringify(lk[0].b.ids) === '["c1"]' && lk[0].b.amt === 39.5 && lk[0].b.txId === 'tcr1' && lk[0].b.supId === 's1' && lk[0].b.inv === 'ז2', lk);
  await page.evaluate(async () => { await PI.crChk([{ id: 'tcr1', t: 'exp', kind: 'credit', sub: 's1', amt: -39.5 }]); });
  check('אותה הוצאה שוב – לא נשלח שוב', calls.filter((c) => c.fn === 'piCredLink').length === 1);
  await page.evaluate(async () => { await PI.crChk([{ id: 'tcr2', t: 'exp', kind: 'credit', sub: 's1', amt: -10 }]); });
  await sleep(400);
  const ch = await page.evaluate(() => ({ dlg: !!document.querySelector('#dlg[open] form[data-f="crLnkF"]'), n: document.querySelectorAll('#dlg input[name=c]').length, chk: document.querySelectorAll('#dlg input[name=c]:checked').length }));
  check('סכום אחר – חלון "לחבר לזיכויים ממתינים?" בלי סימון מראש', ch.dlg && ch.n === 1 && ch.chk === 0, ch);
  await page.evaluate(() => { document.querySelector('#dlg input[name=c]').checked = true; document.querySelector('#dlg form[data-f="crLnkF"]').requestSubmit(); }); await sleep(600);
  const lk2 = calls.filter((c) => c.fn === 'piCredLink').pop();
  check('בחירה ידנית שולחת חיבור חלקי', lk2.b.txId === 'tcr2' && lk2.b.amt === 10, lk2);
  // 3.12.2026 (sec-agent-act.js): FRM.addsave נעטף גם בשכבה חיצונית נוספת, ולכן הטקסט שלו כבר לא מכיל after(n0) – עטיפת התמחור נשארת בתוך השרשרת.
  // scanok ו-inbOk נבדקים כמו קודם; את addsave בודקים בקוד הטעון (העטיפה מוגדרת ב-pricing-sav.js) ושהוא עדיין פונקציה.
  check('נקודות השמירה עטופות', await page.evaluate(() => [FRM.scanok, ACT.inbOk].every((f) => /after\(n0\)/.test(String(f))) && typeof FRM.addsave === 'function') && /hook\(\(\)=>FRM\.addsave,\s*f=>FRM\.addsave=f\)/.test(require('fs').readFileSync(path.join(www, 'pricing-sav.js'), 'utf8')));
  check('אין שגיאות JavaScript', !page.__errors.length, page.__errors);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
