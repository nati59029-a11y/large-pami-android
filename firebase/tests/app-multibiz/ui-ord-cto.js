'use strict';
// 12.11.2026 (תמחור חשבונית, שלב 5א): "רק קרטונים סגורים" (cto) בטופס ההזמנה (orders-staff.js). לקוח סיטונאי: 1 = קרטון, תגית "קרטון (N מארזים)",
// "מחיר למארז", הסכום = קרטונים × ct × מחיר, ונשלח לשרת במארזים. לקוח רגיל – בלי שינוי. כרטיס הזמנה ועריכה בקרטונים. 360px.
// רשת מדומה. שימוש: node ui-ord-cto.js <www-dir> [out.json] [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }), M = (o) => ({ mapValue: { fields: o } }), A = (a) => ({ arrayValue: { values: a } }), B = (v) => ({ booleanValue: v });
const doc = (p, f) => ({ document: { name: 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/' + p, fields: f } });
const ORD = [doc('ord/o2', { no: N(2), br: S('br1'), status: S('new'), total: N(70), at: N(Date.UTC(2026, 10, 12, 8)), custId: S('cW'), cust: M({ name: S('סיטונאי בע"מ'), phone: S('0501111111') }),
  items: A([M({ pid: S('pC'), n: S('חטיף'), qty: N(12), price: N(5), ct: N(6) }), M({ pid: S('pR'), n: S('לחם'), qty: N(1), price: N(10) })]) }),
  doc('ord/o3', { no: N(3), br: S('br1'), status: S('new'), vm: S('ex'), total: N(7), at: N(Date.UTC(2026, 11, 21, 8)), custId: S('cW'), cust: M({ name: S('סיטונאי בע"מ'), phone: S('0501111111') }), items: A([M({ pid: S('pN'), n: S('מים'), qty: N(5), price: N(10), nc: B(true) })]) })];
const PROD = [doc('prod/pC', { name: S('חטיף'), price: N(6), on: B(true), ct: N(6), cto: B(true), q: M({ br1: N(30) }) }),
  doc('prod/pR', { name: S('לחם'), price: N(10), on: B(true), q: M({ br1: N(5) }) }), // בלי "כמות בקרטון" – יחידות גם לסיטונאי
  doc('prod/pN', { name: S('מים'), price: N(11.8), on: B(true), ct: N(12), q: M({ br1: N(60) }) })]; // 21.12.2026: בלי cto – קרטון הוא ברירת המחדל

async function open(browser, www, calls) {
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'cto');
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(); const u = new URL(req.url()); const body = req.postData() || '';
    if (/:runQuery$/.test(u.pathname)) { let c = ''; try { c = JSON.parse(body).structuredQuery.from[0].collectionId; } catch (e) { /* */ }
      if (c === 'cprice') calls.nCp = (calls.nCp || 0) + 1;
      if (c === 'cprice' && calls.cp === 'slow') await new Promise((r) => setTimeout(r, 500));
      if (c === 'cprice' && calls.cp) return calls.cp === 'fail' ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }) : route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify([doc('cprice/cW_pN', { cust: S('cW'), pid: S('pN'), n: S('מים'), pn: N(8), vmn: S('ex'), mgn: B(true) })]) });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(c === 'ord' ? ORD : c === 'prod' ? PROD : [{ readTime: '2026-11-12T09:00:00Z' }]) }); }
    if (/\/cust\/cW$/.test(u.pathname) && calls.cust) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(doc('cust/cW', { name: S('סיטונאי'), phone: S('0501111111'), wholesale: B(true) }).document) });
    if (/\/ordcfg\/main$/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: {} }) });
    if (/\/ord\/o3$/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(doc('ord/o3', { no: N(3), br: S('br1'), status: S('new'), vm: S('ex'), custId: S('cW'), upd: N(1), items: A([M({ pid: S('pN'), n: S('מים'), qty: N(12), price: N(10), nc: B(true) })]) }).document) });
    if (/\/ord\/o2\/log/.test(u.pathname)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ documents: [] }) });
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d }); if (calls.failWs && n === 'getWsPrices') return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: { status: 'INTERNAL', message: 'x' } }) });
    const R = { createOrder: { id: 'o2', no: 2, total: 82, warn: [] }, updateOrder: { ok: true, total: 100, warn: [] }, saveCust: { id: 'cW' }, getWsPrices: { wp: { pC: 6, pR: 10, pN: 7 } }, getCosts: { cost: {} }, getBackupKey: { key: Buffer.alloc(32, 7).toString('base64') } };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R[n] || { ok: true } }) });
  });
  await page.addInitScript(() => { window.__oxFlowOff = 1; }); // ox-flow.js: הבדיקה הזו בודקת את הטופס המלא הקודם (המנגנונים שמתחת למסך החדש)
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page };
}

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const shot = async (page, n) => { if (shots) await page.screenshot({ path: path.join(shots, n + '.png'), fullPage: true }); };
  const browser = await H.launch();
  const ov = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const calls = []; const { ctx, page } = await open(browser, www, calls);
  await page.evaluate(() => go('ox')); await H.settle(page, 1500);
  await page.evaluate(() => go('oxNew')); await H.settle(page, 800);
  const lines = () => page.evaluate(() => [...document.querySelectorAll('#oxlines .card')].map((c) => c.innerText.replace(/\s+/g, ' ')));
  const tot = () => page.evaluate(() => (document.getElementById('oxtot') || {}).textContent || '');
  // לקוח רגיל: בלי שינוי
  await page.evaluate(() => { const D = __ox.draft; Object.assign(D, { fn: 'דנה', ln: 'כהן', phone: '0502222222' }); ACT.oxAdd({ dataset: { id: 'pC' } }); ACT.oxAdd({ dataset: { id: 'pR' } }); });
  await H.settle(page, 500);
  const r0 = await lines(), t0 = await tot();
  check('1 לקוח רגיל: בלי תגית קרטון, "מחיר ליחידה", סכום 6 + 10 = 16', !r0.some((t) => /קרטון/.test(t)) && /מחיר ליחידה/.test(r0[0]) && /16\.00/.test(t0), { r0, t0 });
  // לקוח סיטונאי: 1 = קרטון
  await page.evaluate(() => { const D = __ox.draft; Object.assign(D, { custId: 'cW', wholesale: true, cName: 'סיטונאי בע"מ', cSt: 'found' }); window.__oxRedraw(); });
  await H.settle(page, 300);
  const r1 = await lines(), t1 = await tot();
  check('2 סיטונאי: בשורת המוצר cto – "קרטון (6 מארזים)" ו"מחיר למארז"; בשורה הרגילה לא; סכום 1×6×6 + 10 = 46', /קרטון \(6 מארזים\)/.test(r1[0]) && /מחיר למארז/.test(r1[0]) && !/קרטון \(/.test(r1[1]) && /46\.00/.test(t1), { r1, t1 });
  await page.fill('#oxlines input[data-k=qty][data-n="0"]', '2'); await H.settle(page, 300);
  const t2 = await tot();
  check('3 2 קרטונים: סכום 2×6×6 + 10 = 82', /82\.00/.test(t2), t2);
  await shot(page, '01-טופס-סיטונאי'); if (shots) await page.locator('#oxlines').screenshot({ path: path.join(shots, '01א-שורות.png') });
  const o1 = await ov(page);
  check('4 טופס ב-360px: בלי גלילה רוחבית', o1 <= 1, o1);
  await page.fill('#oxlines input[data-k=qty][data-n="0"]', '1.5'); await H.settle(page, 200);
  calls.length = 0; await page.evaluate(() => ACT.oxSave({ disabled: false })); await H.settle(page, 600);
  check('5 חצי קרטון – נעצר בטופס, לא נשלח לשרת', !calls.some((x) => x.n === 'createOrder'), calls.map((x) => x.n));
  await page.fill('#oxlines input[data-k=qty][data-n="0"]', '2'); await H.settle(page, 200);
  // מ-main (12.11.2026): לפני השמירה נפתח מסך "כרטיס אשראי (לא חובה)"; cdOk = כמו "סיום הזמנה" במסך הזה, כדי לבדוק את השליחה לשרת
  calls.length = 0; await page.evaluate(() => { __ox.draft.cdOk = true; return ACT.oxSave({ disabled: false }); }); await H.settle(page, 1500);
  const cr = calls.find((x) => x.n === 'createOrder');
  check('6 שמירה: נשלח במארזים – חטיף 12 × 6 (מחיר מארז), לחם 1', cr && cr.d.items[0].pid === 'pC' && cr.d.items[0].qty === 12 && cr.d.items[0].price === 6 && cr.d.items[1].qty === 1 && cr.d.custId === 'cW', cr && cr.d);
  // כרטיס הזמנה ועריכה
  await page.evaluate(() => go('oxOrd', 'o2')); await H.settle(page, 800);
  const card = await page.evaluate(() => document.getElementById('main').innerText.replace(/\s+/g, ' '));
  check('7 כרטיס הזמנה: "2 × קרטון (6 מארזים) · ₪5.00 למארז", סה"כ שורה 60', /2 × קרטון \(6 מארזים\)/.test(card) && /למארז/.test(card) && /60\.00/.test(card), card.slice(0, 400));
  await shot(page, '02-כרטיס-הזמנה');
  await page.evaluate(() => ACT.oxEd1({ dataset: { id: 'o2', n: '0' } })); await H.settle(page, 400);
  const ed = await page.evaluate(() => ({ t: document.getElementById('dlg').innerText.replace(/\s+/g, ' '), q: document.querySelector('#dlg input[name=q]').value }));
  check('8 עריכה: כמות בקרטונים (2) עם תגית', ed.q === '2' && /קרטון \(6 מארזים\)/.test(ed.t) && /מחיר למארז/.test(ed.t), ed);
  await shot(page, '03-עריכה');
  await page.fill('#dlg input[name=q]', '3');
  calls.length = 0; await page.click('#dlg form[data-f=oxEd1F] button:not([type=button])'); await H.settle(page, 1200);
  const up = calls.find((x) => x.n === 'updateOrder');
  check('9 עריכה ל-3 קרטונים → updateOrder עם 18 מארזים; הלחם נשאר 1', up && up.d.items[0].qty === 18 && up.d.items[1].qty === 1, up && up.d);
  // חזרה ללקוח רגיל – השורות חוזרות לרגילות
  await page.evaluate(() => { go('oxNew'); }); await H.settle(page, 500);
  await page.evaluate(() => { const D = __ox.draft; if (!D.items.length) { ACT.oxAdd({ dataset: { id: 'pC' } }); } Object.assign(D, { custId: 'cW', wholesale: true }); window.__oxRedraw(); D.wholesale = false; window.__oxRedraw(); });
  await H.settle(page, 300);
  const r3 = await lines();
  check('10 הלקוח כבר לא סיטונאי – בלי תגית קרטון', r3.length > 0 && !r3.some((t) => /קרטון/.test(t)), r3);
  // החלפת מצב סיטונאי אחרי שהוקלדו כמויות: הודעה + סימון, בלי שינוי כמות
  await page.evaluate(() => { const D = __ox.draft; D.items.length = 0; ACT.oxAdd({ dataset: { id: 'pC' } }); ACT.oxAdd({ dataset: { id: 'pR' } }); D.items[0].qty = '6'; D.items[1].qty = '3'; D.custId = 'cW'; D.wholesale = false; window.__oxRedraw(); document.getElementById('toast') && (document.getElementById('toast').textContent = ''); D.wholesale = true; window.__oxWsChg(D, false); });
  await H.settle(page, 300);
  const w1 = await page.evaluate(() => ({ q: __ox.draft.items.map((i) => i.qty), chk: __ox.draft.items.map((i) => !!i.chk), marks: document.querySelectorAll('#oxlines [data-oxchkn]').length, body: document.body.innerText.replace(/\s+/g, ' ') }));
  check('12 רגיל→סיטונאי: הודעה "נספרת עכשיו בקרטונים", רק שורת cto מסומנת, הכמויות לא השתנו', /נספרת עכשיו ב\s*קרטונים/.test(w1.body) && w1.chk[0] && !w1.chk[1] && w1.marks === 1 && w1.q[0] === '6' && w1.q[1] === '3', w1);
  await shot(page, '04-סימון-לבדיקה');
  await page.fill('#oxlines input[data-k=qty][data-n="0"]', '6'); await H.settle(page, 200);
  const w2 = await page.evaluate(() => ({ chk: !!__ox.draft.items[0].chk, marks: document.querySelectorAll('#oxlines [data-oxchkn]').length }));
  check('13 עריכת הכמות מנקה את הסימון', !w2.chk && w2.marks === 0, w2);
  await page.evaluate(() => { const D = __ox.draft; D.wholesale = false; window.__oxWsChg(D, true); }); await H.settle(page, 300);
  const w3 = await page.evaluate(() => ({ chk: __ox.draft.items.map((i) => !!i.chk), body: document.body.innerText.replace(/\s+/g, ' ') }));
  check('14 סיטונאי→רגיל: הודעה "נספרת עכשיו במארזים"', /נספרת עכשיו ב\s*מארזים/.test(w3.body) && w3.chk[0] && !w3.chk[1], w3);
  await page.evaluate(() => { const D = __ox.draft; D.items.forEach((i) => { delete i.chk; }); D.items[0].qty = '0'; D.wholesale = true; window.__oxWsChg(D, false); }); await H.settle(page, 300);
  const w4 = await page.evaluate(() => __ox.draft.items.map((i) => !!i.chk));
  check('15 כמות 0 בשורת cto – לא מסומנת', !w4[0], w4);
  // החלטה 9 (12.11): שורת מתנה ממבצע (gk) במוצר cto ללקוח סיטונאי = מארז אחד, לא קרטון. ההנחה המוצעת במסך – לפי מארזים, כמו בשרת
  await page.evaluate(() => { const D = __ox.draft; D.items.length = 0; Object.assign(D, { fn: 'דנה', ln: 'כהן', phone: '0502222222', custId: 'cW', wholesale: true }); ACT.oxAdd({ dataset: { id: 'pC' } }); D.items[0].price = '5'; D.items[0].auto = 0; /* 14.11 (שלב 1): מחיר שהוקלד ידנית = auto 0, כמו INP.oxLn – אחרת מחיר לקוח עסקי (לפני מע"מ) מוחל לבד */
    D.items.push({ pid: 'pC', qty: '1', price: '6', auto: 1, from: '', gk: 'k1' }); window.__oxRedraw(); });
  await H.settle(page, 300);
  const g1 = await lines(), gt = await tot();
  const gc = await page.evaluate(() => { const D = __ox.draft, ol = window.__ol; if (!ol || !ol.calcOf) return null;
    const keep = [ol.L.P, D.cell]; ol.L.P = [{ id: 'lpG', name: 'מבצע', monthly: 39, on: true, promos: [{ gifts: [{ pid: 'pC', price: 0 }] }] }];
    const S = ol.CS(D); Object.assign(S, { on: true, lines: [{ k: 'k1', plan: 'lpG', gift: 'pC' }] });
    const a = ol.calcOf(D); D.items.reverse(); const b = ol.calcOf(D); D.items.reverse();
    ol.L.P = keep[0]; D.cell = keep[1]; if (!keep[1]) delete D.cell; return a && b && { gift: [a.gift, b.gift], sug: [a.sug, b.sug] }; });
  check('16 מתנה (gk) ללקוח סיטונאי: בלי תגית קרטון בשורת המתנה, סכום 1×6×5 + 1×6 = 36; קרטון ב-5 ומתנה ב-6 → הנחה מוצעת 6 (המתנה חינם) בשני סדרי השורות, כמו בשרת', /קרטון \(6 מארזים\)/.test(g1[0]) && !/קרטון/.test(g1[1]) && /36\.00/.test(gt) && gc && gc.gift.join() === '6,6' && gc.sug.join() === '6,6', { g1, gt, gc });
  calls.length = 0; await page.evaluate(() => { __ox.draft.cdOk = true; return ACT.oxSave({ disabled: false }); }); await H.settle(page, 1500);
  const gs = calls.find((x) => x.n === 'createOrder');
  check('17 שמירה עם מתנה: קרטון נשלח כ-6 מארזים, המתנה כמארז 1', gs && gs.d.items.length === 2 && gs.d.items[0].qty === 6 && gs.d.items[1].qty === 1, gs && gs.d.items);
  // 21.12.2026: קרטון כברירת מחדל לסיטונאי, "ללא קרטון" בשורה = מחיר חנות (לפני מע"מ)
  await page.evaluate(() => go('oxNew')); await H.settle(page, 500);
  await page.evaluate(() => { const D = __ox.draft; D.items.length = 0; Object.assign(D, { fn: 'דנה', ln: 'כהן', phone: '0502222222', custId: 'cW', wholesale: true, cName: 'סיטונאי בע"מ', cSt: 'found' }); ACT.oxAdd({ dataset: { id: 'pN' } }); ACT.oxAdd({ dataset: { id: 'pR' } }); }); await H.settle(page, 900);
  const n1 = await lines(), nt1 = await tot(), nP = () => page.evaluate(() => __ox.draft.items.map((i) => [i.qty, +i.price, !!i.nc]));
  check('18 מוצר בלי סימון cto – קרטון כברירת מחדל: "קרטון (12 מארזים)", מחיר סיטונאי 7, סכום 1×12×7 + 10 = 94', /קרטון \(12 מארזים\)/.test(n1[0]) && (await nP())[0][1] === 7 && /94\.00/.test(nt1), { n1, nt1, p: await nP() });
  check('19 מוצר בלי "כמות בקרטון" – סימון ברור, בלי בחירת צורה', (await page.evaluate(() => [...document.querySelectorAll('#oxlines .card')].map((c) => [!!c.querySelector('[data-oxnoct]'), c.querySelectorAll('[data-a=oxLnCt]').length]).join('|'))) === 'false,2|true,0', n1);
  await page.click('#oxlines [data-a=oxLnCt][data-n="0"][data-v=nc]'); await H.settle(page, 700);
  await page.fill('#oxlines input[data-k=qty][data-n="0"]', '5'); await H.settle(page, 200);
  const n2 = await lines(), nt2 = await tot();
  check('20 "ללא קרטון": 5 מארזים במחיר חנות 11.8 ÷ 1.18 = 10, סכום 50 + 10 = 60, בלי תגית קרטון', JSON.stringify((await nP())[0]) === '["5",10,true]' && /60\.00/.test(nt2) && !/קרטון \(12 מארזים\)/.test(n2[0]), { n2, nt2, p: await nP() });
  const no = await ov(page); if (shots) await page.locator('#oxlines').screenshot({ path: path.join(shots, '05-ללא-קרטון.png') });
  check('21 בחירת הצורה ב-360px בלי גלילה רוחבית', no <= 1, no);
  calls.length = 0; await page.evaluate(() => { __ox.draft.cdOk = true; return ACT.oxSave({ disabled: false }); }); await H.settle(page, 1200);
  const ns = calls.find((x) => x.n === 'createOrder');
  check('22 שמירה: nc:true, 5 מארזים; השורה בלי כמות בקרטון – בלי nc', ns && ns.d.items[0].nc === true && ns.d.items[0].qty === 5 && !('nc' in ns.d.items[1]), ns && ns.d.items);
  await page.evaluate(() => go('oxNew')); await H.settle(page, 500);
  await page.evaluate(() => { const D = __ox.draft; D.items.length = 0; Object.assign(D, { fn: 'דנה', ln: 'כהן', phone: '0502222222', custId: 'cW', wholesale: true }); ACT.oxAdd({ dataset: { id: 'pN' } }); }); await H.settle(page, 900);
  await page.click('#oxlines [data-a=oxLnCt][data-n="0"][data-v=nc]'); await H.settle(page, 400); await page.click('#oxlines [data-a=oxLnCt][data-n="0"][data-v=ct]'); await H.settle(page, 400);
  check('23 חזרה לקרטון – המחיר חוזר לסיטונאי 7', JSON.stringify((await nP())[0]) === '["1",7,false]', await nP());
  // בדיקה עצמאית, ליקוי 4: מסך הכרטיס שלפני הסיום – סכום לפי מארזים (1 קרטון × 12 × 7)
  const cst = await page.evaluate(() => V.ocCardStep().h.replace(/<[^>]*>/g, ' '));
  check('24 מסך הכרטיס: סכום ההזמנה 84', /84\.00/.test(cst), cst.slice(0, 300));
  // ליקויים 5, 7: עריכת הזמנה של סיטונאי – מוצר בלי כמות בקרטון נוסף במחיר סיטונאי; כשל בטעינת המחיר – הודעה, בלי שינוי
  const eS = () => page.evaluate(() => __ox.ed.items.map((i) => [i.pid, i.qty, +i.price, i.ct, i.nc]));
  await page.evaluate(() => { const B = window.__obBiz.B; B.wp = {}; B.wpAll = 0; go('oxOrd', 'o3'); }); await H.settle(page, 600); await page.evaluate(() => ACT.oxEd1({ dataset: { id: 'o3', n: '0' } })); await H.settle(page, 300);
  calls.failWs = 1; await page.evaluate(() => ACT.oxEdCt({ dataset: { n: '0', v: 'ct' } })); await H.settle(page, 500); const e1 = await eS(), eT = await page.evaluate(() => document.body.innerText);
  check('25 עריכה: מחיר סיטונאי לא נטען – הודעה, והשורה נשארת "ללא קרטון" ב-10', JSON.stringify(e1) === '[["pN","5",10,0,true]]' && /מחיר הלקוח לא נטען/.test(eT), e1);
  const e0 = await page.evaluate(async () => { const o = __ox.L.find((x) => x.id === 'o3'), k = o.items; o.items = [{ pid: 'pN', n: 'מים', qty: 24, price: 7 }, { pid: 'pN', n: 'מים', qty: 7, price: 7 }]; ACT.oxEd1({ dataset: { id: 'o3', n: '0' } }); const r = __ox.ed.items.map((i) => [i.qty, i.ct, i.nc]); o.items = k; ACT.oxEd1({ dataset: { id: 'o3', n: '0' } }); return r; });
  check('27 עריכת הזמנה ישנה: 24 מארזים = 2 קרטונים; 7 מארזים = "ללא קרטון"', JSON.stringify(e0) === '[["2",12,false],["7",0,true]]', e0);
  calls.failWs = 0; await page.fill('#dlg input[name=q]', '4'); await page.click('#dlg [data-a=oxEdCt][data-v=ct]'); await H.settle(page, 500); const e2 = await eS(); await shot(page, '06-עריכת-צורה');
  check('26 עריכה: מעבר לקרטון בלחיצה – מחיר סיטונאי 7, והכמות שהוקלדה נשמרת', JSON.stringify(e2[0]) === '["pN","4",7,12,false]' && await page.inputValue('#dlg input[name=p]') === '7' && await page.inputValue('#dlg input[name=q]') === '4', e2);
  await page.evaluate(() => { closeDlg(); __ox.P.find((p) => p.id === 'pR').price = 23.6; ACT.oxEdNew({ dataset: { id: 'o3' } }); return ACT.oxEdAdd({ dataset: { p: 'pR' } }); }); await H.settle(page, 400); const e3 = await eS();
  check('26א הוספת מוצר בלי כמות בקרטון – מחיר סיטונאי 10 (לא מחיר חנות 20)', e3[1][0] === 'pR' && e3[1][2] === 10 && e3[1][3] === 0, e3);
  // 22.12.2026: שילוב עם ox-offline.js – שינוי צורה בלבד (אותה כמות: 12 מארזים → קרטון אחד) בלי אינטרנט: מוצג, ולא נזרק בשליחה כ"אין שינוי"
  await page.evaluate(() => { closeDlg(); const o = __ox.L0.find((x) => x.id === 'o3'); o.items = [{ pid: 'pN', n: 'מים', qty: 12, price: 10, nc: true }]; OXQ.show(); }); calls.length = 0; await ctx.setOffline(true);
  await page.evaluate(() => ACT.oxEd1({ dataset: { id: 'o3', n: '0' } })); await page.click('#dlg [data-a=oxEdCt][data-v=ct]'); await H.settle(page, 400); await page.fill('#dlg input[name=q]', '1'); await page.click('#dlg form button:not([type=button])'); await H.settle(page, 500);
  const q1 = await page.evaluate(() => ({ L: OXQ.q().L.map((o) => o.d.items), o: __ox.L.find((x) => x.id === 'o3').items, t: document.getElementById('main').innerText.replace(/\s+/g, ' ') }));
  check('28 בלי אינטרנט: מעבר לקרטון נשמר בתור (nc:false, 12, בלי מחיר – השרת קובע) ומוצג "1 × קרטון"', q1.L.length === 1 && q1.L[0][0].nc === false && q1.L[0][0].qty === 12 && q1.L[0][0].price === undefined && q1.o[0].ct === 12 && !q1.o[0].nc && /1 × קרטון \(12/.test(q1.t), q1);
  await ctx.setOffline(false); await page.evaluate(() => OXQ.flush()); await H.settle(page, 1500); const uo = calls.find((x) => x.n === 'updateOrder');
  check('29 החיבור חזר: שינוי הצורה נשלח לשרת, והתור התרוקן', uo && uo.d.items[0].nc === false && uo.d.items[0].qty === 12 && await page.evaluate(() => OXQ.q().L.length === 0), { uo: uo && uo.d, q: await page.evaluate(() => OXQ.q().L) });
  // בדיקה עצמאית, סבב 4: מחיר קבוע "ללא קרטון" (8) מוחל גם במעבר ל"ללא קרטון" בעריכה, גם כשמחירי הלקוח עוד לא נטענו; כשל בטעינה – הודעה, בלי שינוי
  const nc0 = async (m) => { calls.cp = m; await page.evaluate(() => { closeDlg(); delete window.__obBiz.B.cp.cW; const o = __ox.L.find((x) => x.id === 'o3'); o.items = [{ pid: 'pN', n: 'מים', qty: 12, price: 7, ct: 12 }]; ACT.oxEd1({ dataset: { id: 'o3', n: '0' } }); }); await page.click('#dlg [data-a=oxEdCt][data-v=nc]'); await H.settle(page, 700); };
  await nc0('fail'); const c0 = await eS(), cT = await page.evaluate(() => document.body.innerText);
  check('30 עריכה: מחירי הלקוח לא נטענו – הודעה, והשורה נשארת בקרטון', JSON.stringify(c0) === '[["pN","1",7,12,false]]' && /מחיר הלקוח לא נטען/.test(cT), c0);
  calls.cp = 1; await page.click('#dlg [data-a=oxEdCt][data-v=nc]'); await H.settle(page, 700); const c1 = await eS();
  check('31 ניסיון נוסף אחרי הכשל – המחיר הקבוע 8', c1[0][2] === 8 && c1[0][4] === true, c1);
  await nc0('fail'); calls.cp = 'slow'; await page.evaluate(() => { const el = { dataset: { n: '0', v: 'nc' } }; ACT.oxEdCt(el); setTimeout(() => ACT.oxEdCt(el), 100); }); await H.settle(page, 1500); const c2 = await eS();
  check('31א אחרי כשל, שתי לחיצות מהירות בחיבור איטי – המחיר הקבוע 8, לא מחיר חנות', c2[0][2] === 8 && c2[0][4] === true, c2);
  await nc0(1); await page.fill('#dlg input[name=q]', '5'); calls.length = 0; await page.click('#dlg form button:not([type=button])'); await H.settle(page, 900); const u8 = calls.find((x) => x.n === 'updateOrder');
  check('32 מעבר ל"ללא קרטון" – נשלח 5 במחיר הקבוע 8', u8 && u8.d.items[0].qty === 5 && u8.d.items[0].price === 8 && u8.d.items[0].nc === true, u8 && u8.d);
  // 22.12.2026: כרטיס לקוח שנמחק בשרת אבל עוד ברשימה – נטען פעם אחת, לא בלולאה; לקוח קיים – הכרטיס העסקי מוצג
  const ldc = async (reload) => { await page.evaluate(() => { closeDlg(); go('ox'); }); await H.settle(page, 400); calls.nCp = 0;
    await page.evaluate((rl) => { const C = __oc, L = C.L || (C.L = []); if (!L.some((x) => x.id === 'cW')) L.push({ id: 'cW', name: 'סיטונאי', phone: '0501111111' }); if (rl) C.at = Date.now(); go('ocCard', 'cW'); }, reload);
    await page.waitForTimeout(1500); return { n: calls.nCp, biz: await page.evaluate(() => !!document.getElementById('obcard')), v: await page.evaluate(() => cur().v) }; };
  calls.cp = 1; await page.evaluate(() => { const B = __obBiz.B; delete B.c.cW; delete B.cp.cW; }); const l0 = await ldc(false), l00 = await ldc(false);
  check('33 כרטיס לקוח שלא נמצא בשרת – טעינה אחת, בלי לולאה, גם בפתיחה חוזרת', l0.v === 'ocCard' && l0.n === 1 && !l0.biz && l00.n === 0, { l0, l00 });
  calls.cust = 1; await page.clock.setFixedTime(await page.evaluate(() => Date.now() + 5000)); const l1 = await ldc(true), l2 = await ldc(false); // הלקוח שוחזר והרשימה נטענה מחדש
  check('34 הלקוח חזר לשרת, רשימת הלקוחות נטענה – הכרטיס העסקי נטען מהשרת ומוצג מיד, פעם אחת', l1.n === 1 && l1.biz && l2.n === 0 && l2.biz, { l1, l2 });
  check('11 בלי שגיאות JS', page.__errors.length === 0, page.__errors);
  await ctx.close(); await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ out }, null, 1));
  console.log(fail ? `תוצאה: נכשל (${fail})` : 'תוצאה: הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
