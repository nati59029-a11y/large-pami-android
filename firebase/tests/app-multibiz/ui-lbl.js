'use strict';
// מדבקות שלב 1 (24.11.2026, lbl-print.js + orders-staff.js): "מוצר חדש במלאי" מהמדבקה, "עריכת מוצר", לוגו וחותמת כשרות – מול רשת מדומה.
// נתונים מומצאים (דוגמה). שימוש: node ui-lbl.js <www-dir> [out.json] [shots-dir]
const fs = require('fs');
const path = require('path');
const H = require('./harness');
const out = {}; let fail = 0;
const check = (name, ok, info) => { out[name] = { ok: !!ok, info }; if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
const S = (v) => ({ stringValue: v }), N = (v) => (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }), M = (o) => ({ mapValue: { fields: o } }), B = (v) => ({ booleanValue: v });
const PFX = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const D = (id, f) => ({ document: { name: PFX + 'prod/' + id, fields: f } });
const NEWBC = '7290000000999';
const ST = { prods: [D('p1', { name: S('צלחות 20 יח׳ (דוגמה)'), price: N(12.9), barcode: S('5901234123457'), on: B(true), q: M({ _: N(5) }) })], cfg: null, patches: [], cats: [] };

async function open(browser, www, who, calls) {
  const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': { perms: { lbl: true } } }, ctx: { deviceScaleFactor: 1 } };
  const log = [];
  const { ctx, page } = await H.newPage(browser, www, cfg, log, 'lbl' + who);
  page.on('pageerror', (e) => log.push('pageerror: ' + e.message));
  await ctx.route(/:8080\/.*/, async (route) => {
    const req = route.request(), u = new URL(req.url()), m = req.method();
    const J = (b, st) => route.fulfill({ status: st || 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (/:runQuery$/.test(u.pathname)) { let c = ''; try { c = JSON.parse(req.postData()).structuredQuery.from[0].collectionId; } catch (e) { /* */ }
      return J(c === 'prod' ? ST.prods : c === 'cat' ? ST.cats : []); }
    if (/\/ordcfg\/main$/.test(u.pathname)) return J({ error: { code: 404, message: 'NOT_FOUND' } }, 404);
    if (/\/cfg\/lbl$/.test(u.pathname)) {
      if (m === 'GET') return ST.cfg ? J({ name: PFX + 'cfg/lbl', fields: ST.cfg }) : J({ error: { code: 404, message: 'NOT_FOUND' } }, 404);
      if (m === 'PATCH') { const f = JSON.parse(req.postData()).fields; ST.patches.push({ url: u.href, f, who }); ST.cfg = Object.assign({}, ST.cfg || {}, f); return J({ name: PFX + 'cfg/lbl', fields: ST.cfg }); }
    }
    return route.fallback();
  });
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop(); let d = {}; try { d = JSON.parse(route.request().postData()).data; } catch (e) { /* */ }
    calls.push({ n, d });
    let R = { ok: true };
    if (n === 'saveProduct') {
      if (d.id) { const x = ST.prods.find((p) => p.document.name.endsWith('/' + d.id)); if (x) Object.assign(x.document.fields, { name: S(d.name), price: N(d.price), barcode: S(d.barcode || '') }, d.cat ? { cat: S(d.cat) } : {}); R = { ok: true, id: d.id }; }
      else { ST.prods.push(D('pNew', Object.assign({ name: S(d.name), price: N(d.price), barcode: S(d.barcode || ''), on: B(true), q: M({}) }, d.cat ? { cat: S(d.cat) } : {}))); R = { ok: true, id: 'pNew' }; }
    } else if (n === 'saveCat') { const id = 'c_new' + ST.cats.length; ST.cats.push({ document: { name: PFX + 'cat/' + id, fields: { name: S(d.name), ord: N(0) } } }); R = { ok: true, id };
    } else if (n === 'getCosts') R = { cost: {} };
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: R }) });
  });
  await page.addInitScript(() => { window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; }; });
  await H.login(page, who + '@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await page.setViewportSize({ width: 360, height: 740 });
  return { ctx, page, log };
}

(async () => {
  const [www, outFile, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  const mainT = (page) => page.evaluate(() => document.getElementById('main').innerText);
  const dlgOpen = (page) => page.evaluate(() => { const d = document.querySelector('#dlg'); return !!(d && d.open); });
  const goLbl = async (page) => { await page.evaluate(() => go('lbl')); await H.settle(page, 1500); };
  const search = async (page, q) => { await page.fill('#main [data-i=lblQ]', q); await page.press('#main [data-i=lblQ]', 'Enter'); await H.settle(page, 500); };
  const submitPF = async (page) => { await page.evaluate(() => document.querySelector('#dlg form[data-f=oxPF]').requestSubmit()); await H.settle(page, 1500); };
  const val = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.value : null; }, sel);

  { const calls = []; const { ctx, page, log } = await open(browser, www, 'm', calls);
    await goLbl(page);
    await search(page, NEWBC);
    const t1 = await mainT(page);
    const hasNew = await page.evaluate(() => !!document.querySelector('#main [data-a=lblNewInv]') && !!document.querySelector('#main form[data-f=lblNew]'));
    check('m 1 ברקוד לא קיים: "מוצר חדש במלאי" (ראשי) וגם מדבקה למוצר ידני', hasNew && /מוצר חדש במלאי/.test(t1) && /מדבקה למוצר ידני/.test(t1), t1.slice(0, 200));
    await page.click('#main [data-a=lblNewInv]'); await H.settle(page, 800);
    const pf = await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f=oxPF]'); return f ? { bc: f.elements.barcode.value, id: !!f.elements.id, qty: !!f.elements.qty, cost: !!f.elements.cost } : null; });
    check('m 2 נפתח טופס המוצר המלא של המלאי (כמות פתיחה, עלות), הברקוד ממולא', pf && pf.bc === NEWBC && !pf.id && pf.qty && pf.cost, pf);
    await page.fill('#dlg [name=name]', 'מוצר חדש (דוגמה)'); await page.fill('#dlg [name=price]', '9.9');
    // 26.11.2026: קטגוריה חובה – בלי קטגוריה לא נשמר; "＋ קטגוריה חדשה" בתוך הטופס יוצר ובוחר אותה
    let n0 = calls.length; await submitPF(page);
    check('m 2א בלי קטגוריה – לא נשמר, הטופס נשאר פתוח', !calls.slice(n0).some((c) => c.n === 'saveProduct') && await dlgOpen(page));
    await page.selectOption('#dlg select[data-c=cpCat]', '__new'); await H.settle(page, 200);
    const nwOpen = await page.evaluate(() => { const r = document.querySelector('#dlg .cpn'); return !!r && r.style.display !== 'none'; });
    await page.fill('#dlg [data-cpn]', 'כלים חד פעמיים'); await page.click('#dlg [data-a=cpAdd]'); await H.settle(page, 500);
    const sc = calls.slice(n0).find((c) => c.n === 'saveCat');
    const cv = await val(page, '#dlg select[data-c=cpCat]');
    check('m 2ב "＋ קטגוריה חדשה": נפתח שדה שם, saveCat נשלח, והקטגוריה החדשה נבחרת בטופס', nwOpen && sc && sc.d.name === 'כלים חד פעמיים' && !sc.d.parent && cv === 'c_new0', { nwOpen, d: sc && sc.d, cv });
    n0 = calls.length; await submitPF(page);
    const sv = calls.slice(n0).find((c) => c.n === 'saveProduct');
    const ed = { name: await val(page, '#main #lblEd [data-k=name]'), price: await val(page, '#main #lblEd [data-k=price]'), code: await val(page, '#main #lblEd [data-k=code]'), dlg: await dlgOpen(page) };
    check('m 3 שמירה: saveProduct (שם, מחיר, ברקוד, קטגוריה) → המוצר נבחר למדבקה', sv && sv.d.cat === 'c_new0' && sv.d.name === 'מוצר חדש (דוגמה)' && sv.d.price === 9.9 && sv.d.barcode === NEWBC && !sv.d.id && ed.name === 'מוצר חדש (דוגמה)' && ed.price === '9.9' && ed.code === NEWBC && !ed.dlg, { d: sv && sv.d, ed });
    // עריכת מוצר: מחיר מתעדכן, מילה מודגשת נשמרת
    await page.fill('#main #lblEd [data-k=hl]', 'חדש!');
    const hasEd = await page.evaluate(() => !!document.querySelector('#main [data-a=lblEditP]'));
    await page.click('#main [data-a=lblEditP]'); await H.settle(page, 800);
    const eid = await val(page, '#dlg form[data-f=oxPF] [name=id]');
    await page.fill('#dlg [name=price]', '11.5');
    n0 = calls.length; await submitPF(page);
    const sv2 = calls.slice(n0).find((c) => c.n === 'saveProduct');
    const ed2 = { price: await val(page, '#main #lblEd [data-k=price]'), hl: await val(page, '#main #lblEd [data-k=hl]') };
    check('m 4 "עריכת מוצר": טופס עריכה של אותו מוצר → המחיר במדבקה מתעדכן, המילה המודגשת נשמרת', hasEd && eid === 'pNew' && sv2 && sv2.d.id === 'pNew' && sv2.d.price === 11.5 && ed2.price === '11.5' && ed2.hl === 'חדש!', { eid, d: sv2 && sv2.d, ed2 });
    // מוצר ידני – המסלול הישן נשאר
    await search(page, 'מוצר שלא קיים');
    const man = await page.evaluate(() => !!document.querySelector('#main form[data-f=lblNew]'));
    check('m 5 המסלול הידני (lblNew) עדיין קיים', man);
    await page.evaluate(() => ACT.lblNfX()); await H.settle(page, 200);
    // הגדרות לוגו וכשרות (מנהל)
    const pngs = await page.evaluate(() => { const mk = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); f(g); return c.toDataURL('image/png').split(',')[1]; };
      return { logo: mk(360, 120, (g) => { g.fillStyle = '#e8d9a0'; g.fillRect(0, 0, 360, 120); g.fillStyle = '#7a1f1f'; g.font = 'bold 72px Arial'; g.textBaseline = 'middle'; g.fillText('LOGO', 40, 62); g.fillStyle = '#787878'; g.fillRect(40, 100, 280, 10); }),
        stamp: mk(200, 200, (g) => { g.strokeStyle = '#123'; g.lineWidth = 14; g.beginPath(); g.arc(100, 100, 86, 0, 7); g.stroke(); g.fillStyle = '#123'; g.font = 'bold 60px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('כשר', 100, 104); }) }; });
    await page.evaluate(() => go('lblS')); await H.settle(page, 800); 
    const row0 = await page.evaluate(() => ({ set: !!document.querySelector('#main [data-a=lblBSet]'), on: !!document.querySelector('#main [data-c=lblBOn]') }));
    await page.click('#main [data-a=lblBSet]'); await H.settle(page, 400);
    await page.setInputFiles('#dlg input[data-c=lblBUp][data-k=logo]', { name: 'logo.png', mimeType: 'image/png', buffer: Buffer.from(pngs.logo, 'base64') }); await H.settle(page, 600);
    await page.setInputFiles('#dlg input[data-c=lblBUp][data-k=stamp]', { name: 'stamp.png', mimeType: 'image/png', buffer: Buffer.from(pngs.stamp, 'base64') }); await H.settle(page, 600);
    const s0 = await page.evaluate(() => document.getElementById('lblBI-logo') && document.getElementById('lblBI-logo').src);
    await page.evaluate(() => { const r = document.querySelector('#dlg input[data-i=lblBThr][data-k=logo]'); r.value = '200'; r.dispatchEvent(new Event('input', { bubbles: true })); }); await H.settle(page, 300);
    const s1 = await page.evaluate(() => document.getElementById('lblBI-logo') && document.getElementById('lblBI-logo').src);
    const dl = await page.evaluate(() => ({ cv: document.querySelectorAll('#dlg canvas[data-lbl-d]').length, sl: document.querySelectorAll('#dlg input[data-i=lblBThr]').length, t: document.getElementById('dlg').innerText }));
    if (shots) await page.screenshot({ path: path.join(shots, 'm-settings.png') });
    check('m 6 חלון ההגדרות: העלאה, תמונה בשחור-לבן, סרגל בהירות משנה את התמונה, דוגמה בשתי הפריסות', row0.set && !row0.on && /^data:image\/png;base64,/.test(s0 || '') && s1 !== s0 && dl.cv === 2 && dl.sl === 2 && /פריסה כברירת מחדל/.test(dl.t), { row0, cv: dl.cv, sl: dl.sl, ch: s1 !== s0 });
    await page.selectOption('#dlg select[data-c=lblBDLay]', 'bot');
    await page.click('#dlg [data-a=lblBSave]'); await H.settle(page, 800);
    const p = ST.patches[ST.patches.length - 1];
    const mask = p ? new URL(p.url).searchParams.getAll('updateMask.fieldPaths').sort() : [];
    check('m 7 שמירה: PATCH ל-cfg/lbl עם updateMask (logo, stamp, lay, on, at, by), PNG עד 40,000 תווים, lay=bot', p && JSON.stringify(mask) === JSON.stringify(['at', 'by', 'lay', 'logo', 'on', 'stamp']) && /^data:image\/png;base64,/.test(p.f.logo.stringValue) && p.f.logo.stringValue.length <= 40000 && /^data:image\/png;base64,/.test(p.f.stamp.stringValue) && p.f.lay.stringValue === 'bot' && p.f.on.booleanValue === true && p.f.by.stringValue === 'm' && !(await dlgOpen(page)), { mask, lay: p && p.f.lay, len: p && p.f.logo.stringValue.length });
    const row1 = await page.evaluate(() => { const c = document.querySelector('#main [data-c=lblBOn]'), s = document.querySelector('#main [data-c=lblBLay]'); return { on: !!(c && c.checked), lay: s && s.value }; });
    check('m 8 שורת "לוגו וכשרות" מעל הסל: מסומן, פריסת ברירת המחדל (בפינות למטה)', row1.on && row1.lay === 'bot', row1);
    // צילומי 5 תבניות × 2 פריסות – כפי שיודפס (סף שחור-לבן כמו ב-PDF), גודל אמיתי 591×295
    const IT = { name: 'עוגת שמרים שוקולד (דוגמה)', price: '24.9', code: '5901234123457', fs: 100, hl: 'חדש!', pp: '19.9', pack: '500 גרם' };
    const geo = {};
    for (const lay of ['top', 'bot']) for (let t = 1; t <= 5; t++) {
      const g = await page.evaluate(async ([lay, t, it]) => { const b = Object.assign({}, LblPrint.brand(), { lay }); await LblPrint.ensureImgs(b);
        let c = document.getElementById('__shot'); if (!c) { c = document.createElement('canvas'); c.id = '__shot'; c.width = 591; c.height = 295; c.style.cssText = 'position:fixed;top:0;left:0;z-index:99999;background:#fff'; document.body.appendChild(c); }
        const x = c.getContext('2d'); const rects = LblPrint.draw(x, t, it, { rects: [], brand: b });
        const d = x.getImageData(0, 0, 591, 295); for (let i = 0; i < d.data.length; i += 4) { const v = (d.data[i] * 299 + d.data[i + 1] * 587 + d.data[i + 2] * 114) / 1000 >= 150 ? 255 : 0; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; } x.putImageData(d, 0, 0);
        x.fillStyle = '#000'; rects.forEach((r) => x.fillRect(r[0], r[1], r[2], r[3]));
        const L = LblPrint.layBox(lay), inside = rects.every((r) => r[0] >= 0 && r[1] >= 0 && r[0] + r[2] <= 591 && r[1] + r[3] <= 295);
        const hit = L.t ? rects.some((r) => r[1] < 64) : rects.some((r) => [L.logo, L.stamp].some((q) => r[0] < q[0] + q[2] && r[0] + r[2] > q[0] && r[1] < q[1] + q[3] && r[1] + r[3] > q[1]));
        return { n: rects.length, inside, hit }; }, [lay, t, IT]);
      geo[lay + t] = g;
      if (shots) await page.locator('#__shot').screenshot({ path: path.join(shots, `tpl${t}-${lay}.png`) });
    }
    await page.evaluate(() => { const c = document.getElementById('__shot'); if (c) c.remove(); });
    check('m 9 5 תבניות × 2 פריסות: פסי הברקוד בתוך המדבקה ולא על הלוגו / החותמת (תבניות 2, 4 – בלי ברקוד)', Object.entries(geo).every(([k, g]) => g.inside && !g.hit && (/[24]$/.test(k) ? g.n === 0 : g.n > 0)), geo);
    // הדפסה = תצוגה: ה-PDF שנשלח בנוי עם אותו brand; בלי לוגו – זהה ל-build בלי brand
    // הדפסה = תצוגה: "הדפס" שולח ישר (בלי סל). מסלול ה-PDF (טלפון/דפדפן נייד) – בנוי עם אותו brand; בלי לוגו – זהה ל-build בלי brand
    const pdfEq = async () => { await search(page, '5901234123457');
      await page.evaluate(() => { window.__opened = []; Object.defineProperty(navigator, 'userAgent', { value: 'Mozilla/5.0 (Linux; Android 13) Mobile', configurable: true }); });
      await page.click('#main [data-a=lblAdd]'); await H.settle(page, 1200);
      const r = await page.evaluate(async () => { delete navigator.userAgent; const u = window.__opened.pop(); if (!u) return null; const a = new Uint8Array(await (await fetch(u)).arrayBuffer()); const L = LblPrint.last;
        const eq = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]); const b = LblPrint.brand();
        return { brand: !!b, lay: b && b.lay, withB: b ? eq(a, await LblPrint.build(L, b)) : null, noB: eq(a, await LblPrint.build(L, null)) }; });
      return r; };
    await goLbl(page); const q1 = await pdfEq();
    await page.evaluate(() => go('lblS')); await H.settle(page, 800); await page.selectOption('#main select[data-c=lblBLay]', 'top'); await H.settle(page, 400); await goLbl(page);
    const q2 = await pdfEq();
    await page.evaluate(() => go('lblS')); await H.settle(page, 800); await page.click('#main [data-c=lblBOn]'); await H.settle(page, 400); await goLbl(page);
    const q3 = await pdfEq();
    check('m 10 PDF: עם לוגו (bot ואז top לכל ההדפסה) – בדיוק build עם אותו brand ושונה מבלי; כיבוי – זהה לבלי לוגו', q1 && q1.brand && q1.lay === 'bot' && q1.withB && !q1.noB && q2 && q2.lay === 'top' && q2.withB && !q2.noB && q3 && !q3.brand && q3.noB, { q1, q2, q3 });
    await search(page, '5901234123457'); const noBk = await page.evaluate(() => !/סל ההדפסה|הוסף לסל/.test(document.getElementById('main').innerText) && !document.querySelector('#main [data-a=lblPrint]') && document.querySelector('#main [data-a=lblAdd]').innerText.trim());
    await page.evaluate(() => { window.__opened = []; }); await page.click('#main [data-a=lblQn][data-v="10"]'); await page.click('#main [data-a=lblAdd]'); await H.settle(page, 1500);
    const dk = await page.evaluate(() => { const f = document.getElementById('lblPf'), D = f && f.contentDocument, im = D ? [...D.images] : [];
      return { f: !!f, n: D ? D.querySelectorAll('.p').length : 0, u: new Set(im.map((x) => x.src)).size, w: im[0] && im[0].naturalWidth, h: im[0] && im[0].naturalHeight, css: D ? D.querySelector('style').textContent.match(/@page\{[^}]*\}/)[0] : '',
        opened: window.__opened.length, dlg: !!document.querySelector('#dlg[open]'), toast: [...document.querySelectorAll('.toast')].map((e) => e.textContent).join(' | '), cur: (document.querySelector('#main #lblEd [data-k=name]') || {}).value === '', rows: LblPrint.last.length, n0: LblPrint.last[0].n, bars: D ? D.querySelectorAll('.p')[0].querySelectorAll('svg rect').length : 0, vb: D ? D.querySelector('svg').getAttribute('viewBox') : '' }; });
    check('m 10b מחשב: "הדפס" מדפיס ישר (בלי סל, בלי לשונית חדשה, בלי חלון אישור) – 10 עמודים בגודל 50×25 מ"מ, תמונה אחת 1773×885 (פי 3) + פסי ברקוד וקטוריים (SVG)', noBk === 'הדפס' && dk.f && dk.n === 10 && dk.u === 1 && dk.w === 1773 && dk.h === 885 && /size:50\.00mm 25\.00mm;margin:0/.test(dk.css) && !dk.opened && !dk.dlg && /נשלח להדפסה \(10 מדבקות\)/.test(dk.toast) && dk.cur && dk.rows === 1 && dk.n0 === 10 && dk.bars > 20 && dk.vb === '0 0 591 295', { noBk, dk });
    if (shots) { await page.evaluate(() => { const f = document.getElementById('lblPf'); f.style.cssText = 'position:fixed;left:0;top:0;width:820px;height:420px;border:0;z-index:99999;background:#fff'; f.contentDocument.body.style.zoom = '4'; });
      await H.settle(page, 300); await page.frameLocator('#lblPf').locator('.p').first().screenshot({ path: path.join(shots, 'desk-print.png') });
      await page.evaluate(() => { const f = document.getElementById('lblPf'); if (f) f.remove(); }); } // מסירים את מסגרת ההדפסה שהוגדלה לצילום – אחרת היא חוסמת את הלחיצות בהמשך (תוקן 1.12.2026)
    await page.evaluate(() => go('home')); await H.settle(page, 1500); await page.evaluate(() => go('lblS')); await H.settle(page, 800); 
    const row2 = await page.evaluate(() => { const c = document.querySelector('#main [data-c=lblBOn]'), s = document.querySelector('#main [data-c=lblBLay]'); return { on: !!(c && c.checked), lay: s && s.value }; });
    check('m 11 כניסה חדשה – הבחירה האחרונה (כבוי) נשמרה', !row2.on && ST.cfg.on.booleanValue === false, row2);
    await goLbl(page);
    const car = await page.evaluate(async () => { const r = []; const st = () => ({ cv: document.querySelectorAll('#main canvas[data-lbl-t]').length, t: document.getElementById('lblTN').textContent, k: [...document.querySelectorAll('#main #lblEd [data-k]:not([data-c=lblBH])')].map((e) => e.dataset.k).join(',') });
      r.push(st()); for (let i = 0; i < 6; i++) { ACT.lblNav({ dataset: { d: '1' } }); await new Promise((x) => setTimeout(x, 50)); r.push(st()); } return r; });
    check('m 13 תצוגה אחת גדולה: מתחיל ב"ברקוד ומחיר", חצים עוברים בין 6 שקופיות, בכל אחת רק השדות שלה, האחרונה טקסט חופשי', car.every((x) => x.cv === 1) && /ברקוד ומחיר/.test(car[0].t) && car[0].k === 'name,price,code,hl' && car[1].k === 'name,price,hl' && car[3].k === 'name,price,pp' && /pack/.test(car[4].k) && car[5].t === 'טקסט חופשי' && car[5].k === '' && /ברקוד ומחיר/.test(car[6].t), car);
    await page.evaluate(() => { window.__opened = []; ACT.lblNav({ dataset: { d: '-1' } }); }); await H.settle(page, 200);
    await page.fill('#main #lblEd [data-i=lblFr]', 'שורה ראשונה'); await page.click('#main [data-a=lblFrA]'); await H.settle(page, 200);
    await page.fill('#main #lblEd [data-i=lblFr][data-n="1"]', 'שורה שנייה'); await H.settle(page, 300);
    // 29.11.2026: ברירת מחדל – מרווח רגיל (השורות צמודות, לא על כל הגובה); גרירה באצבע של השורה הראשונה מתחת לשנייה מחליפה את הסדר
    const g0 = await page.evaluate(() => { const c = document.querySelector('#lblCar canvas[data-lbl-t="6"]'), n = c && c._ln, r = c.getBoundingClientRect();
      c.scrollIntoView({ block: 'center' }); const r2 = c.getBoundingClientRect(); return n && { el: (document.elementFromPoint(r2.left + r2.width / 2, r2.top + n.Y[0] * r2.height / c.height) || {}).tagName, Y: n.Y, sp: document.querySelector('#main [data-c=lblFsp]').value, x: r2.left + r2.width / 2, k: r2.height / c.height, top: r2.top }; });
    check('m 14a מרווח רגיל כברירת מחדל: השורות צמודות (פחות מחצי מהגובה ביניהן)', g0 && g0.sp === '1' && g0.Y.length === 2 && g0.Y[1] - g0.Y[0] < 295 / 2, g0);
    await page.mouse.move(g0.x, g0.top + g0.Y[0] * g0.k); await page.mouse.down();
    for (let i = 1; i <= 6; i++) await page.mouse.move(g0.x, g0.top + (g0.Y[0] + (g0.Y[1] - g0.Y[0] + 20) * i / 6) * g0.k);
    await page.mouse.up(); await H.settle(page, 300);
    const g1 = await page.evaluate(() => [...document.querySelectorAll('#main [data-i=lblFr]')].map((e) => e.value));
    check('m 14b גרירה באצבע על המדבקה מזיזה שורה (הסדר מתחלף)', g1.join('|') === 'שורה שנייה|שורה ראשונה', g1);
    await page.click('#main [data-a=lblFrM][data-n="1"][data-d="-1"]'); await H.settle(page, 200);
    const g2 = await page.evaluate(() => [...document.querySelectorAll('#main [data-i=lblFr]')].map((e) => e.value));
    check('m 14c כפתור ▲ מעלה שורה', g2.join('|') === 'שורה ראשונה|שורה שנייה', g2);
    // 29.11.2026: תיקייה אחת של מדבקות שמורות (במכשיר בלבד): שמירה בשם, כפתור "מדבקות שמורות" עם חיפוש, ומציאה גם משורת החיפוש הראשית
    await page.fill('#main [data-i=lblFsN]', 'אבקהעם'); await page.click('#main [data-a=lblFsS]'); await H.settle(page, 300);
    const fsv1 = await page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('lp-lbl-fsv-')); return { k, v: k && JSON.parse(localStorage.getItem(k)) }; });
    check('m 14d שמירה: נשמר במכשיר בתיקייה אחת בשם המדבקה, עם השורות והמרווח', fsv1.v && !fsv1.v.F && fsv1.v.L.length === 1 && fsv1.v.L[0].n === 'אבקהעם' && fsv1.v.L[0].fr.map((r) => r.t).join('|') === 'שורה ראשונה|שורה שנייה' && fsv1.v.L[0].fsp === 1, fsv1);
    // מדבקה ישנה בפורמט התיקיות (גרסה קודמת) – מאוחדת לרשימה אחת בלי לאבד
    await page.evaluate((k) => { const o = JSON.parse(localStorage.getItem(k)); o.F = [{ n: 'ישן', L: [{ n: 'עוגה', fr: [{ t: 'אפייה 180 מעלות', s: 100, b: 1 }] }, { n: 'אבקהעם', fr: [{ t: 'כפול', s: 100, b: 1 }] }] }]; localStorage.setItem(k, JSON.stringify(o)); }, fsv1.k);
    await page.evaluate(() => go('home')); await H.settle(page, 800); await goLbl(page);
    await page.evaluate(() => { LblPrint.__x = 1; }); await page.click('#main [data-a=lblSvT]'); await H.settle(page, 300);
    const fsv2 = await page.evaluate(() => [...document.querySelectorAll('#main #lblSv [data-a=lblSvP] b')].map((e) => e.textContent.replace(/\s*מדבקה שמורה\s*/, '').replace('📁 ', '').trim()).sort());
    check('m 14e כפתור "מדבקות שמורות": תיקייה אחת עם כל המדבקות (גם מהפורמט הקודם, שם כפול לא נדרס)', fsv2.join('|') === ['אבקהעם', 'אבקהעם (ישן)', 'עוגה'].sort().join('|'), fsv2);
    await page.fill('#main [data-i=lblSvQ]', 'עוג'); await H.settle(page, 200);
    const fsv3 = await page.evaluate(() => document.querySelectorAll('#main #lblSvL [data-a=lblSvP]').length);
    check('m 14f חיפוש בתיקייה לפי שם', fsv3 === 1, fsv3);
    await page.click('#main [data-a=lblSvT]'); await H.settle(page, 200);
    await page.fill('#main [data-i=lblQ]', 'אבקה'); await H.settle(page, 200);
    const fsv4 = await page.evaluate(() => document.querySelectorAll('#main #lblHits [data-a=lblSvP]').length);
    check('m 14g שורת החיפוש הראשית מוצאת מדבקה שמורה לפי שם', fsv4 === 2, fsv4);
    await page.click('#main #lblHits [data-a=lblSvP] >> nth=0'); await H.settle(page, 400);
    const fsv5 = await page.evaluate(() => ({ t: document.getElementById('lblTN').textContent, v: [...document.querySelectorAll('#main [data-i=lblFr]')].map((e) => e.value), sp: document.querySelector('#main [data-c=lblFsp]').value }));
    check('m 14h לחיצה על מדבקה שמורה פותחת "טקסט חופשי" עם השורות והמרווח', fsv5.t === 'טקסט חופשי' && fsv5.v.join('|') === 'שורה ראשונה|שורה שנייה' && fsv5.sp === '1', fsv5);
    await page.click('#main [data-a=lblAdd]'); await H.settle(page, 1500);
    const fr = await page.evaluate(() => LblPrint.last && LblPrint.last[0]);
    check('m 14 טקסט חופשי מודפס (בלי שם ומחיר), עם המרווח והמיקום', fr && fr.tpl === 6 && fr.it.ft === 'שורה ראשונה\nשורה שנייה' && fr.it.fsp === 1 && fr.it.fv === 'c', fr);
    const errs = log.filter((x) => /pageerror|TypeError|ReferenceError/.test(x));
    check('m 12 בלי שגיאות JS', errs.length === 0, errs.slice(0, 3));
    await ctx.close(); }

  // 8.12.2026: תחנת ההדפסה עם "מדפסת המדבקות" (CL-E321) – המדבקות יוצאות דרך עוזר ההדפסה לפי שם המדפסת (עוזר מדומה ב-127.0.0.1:17891)
  { const calls = []; const { ctx, page, log } = await open(browser, www, 'm', calls);
    const HS = { mode: 'down', prints: [], status: 0 };
    await ctx.route(/127\.0\.0\.1:17891\/.*/, async (route) => {
      const req = route.request(), u = new URL(req.url()), J = (b) => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify(b) });
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' } });
      if (HS.mode === 'down') return route.abort();
      if (u.pathname === '/status') { if (u.searchParams.get('p') === 'CL-E321') HS.status++; return J(HS.mode === 'old' ? { ok: true, v: 1, printers: ['EPSON L130', 'Citizen CL-E321'], chosen: 'Citizen CL-E321' } : { ok: true, v: 2, lbl: true, printers: ['EPSON L130', 'Citizen CL-E321'], chosen: u.searchParams.get('p') ? 'Citizen CL-E321' : 'EPSON L130' }); }
      if (u.pathname === '/print') { const b = req.postDataBuffer(); HS.prints.push({ q: Object.fromEntries(u.searchParams), b64: b ? b.toString('base64') : '' }); return J({ ok: true, job: 'abcdef0123456789ab', printer: 'Citizen CL-E321', pages: 1 }); }
      if (/^\/job\//.test(u.pathname)) return J(HS.mode === 'wait' ? { ok: true, state: 'waiting', code: 'paper-out' } : { ok: true, state: 'done', code: 'done' });
      return J({ ok: false });
    });
    await page.evaluate(() => localStorage.setItem('lp-edb-prn', JSON.stringify({ on: true, name: 'L130', port: '17891', ln: 'CL-E321' })));
    await page.setViewportSize({ width: 1200, height: 800 });
    await goLbl(page);
    await page.evaluate(() => { window.__toasts = []; new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((e) => { if (e.nodeType === 1 && /toast/.test(e.className || '')) window.__toasts.push(e.textContent); }))).observe(document.body, { childList: true, subtree: true }); });
    const pr = async (n) => { await page.evaluate(() => { const f = document.getElementById('lblPf'); if (f) f.remove(); window.__toasts = []; const d = document.getElementById('dlg'); if (d && d.open) d.close(); });
      await search(page, '5901234123457'); if (n) await page.click('#main [data-a=lblQn][data-v="' + n + '"]'); await page.click('#main [data-a=lblAdd]'); await H.settle(page, 3500);
      return page.evaluate(() => ({ pf: !!document.getElementById('lblPf'), toast: window.__toasts.concat([...document.querySelectorAll('.toast')].map((e) => e.textContent)).join(' | '), dlg: (document.querySelector('#dlg[open]') || {}).innerText || '' })); };
    const s0 = await page.evaluate(() => ({ stn: !!(window.EdbSt && EdbSt.cfg().on), ln: window.EdbSt && EdbSt.cfg().ln }));
    const a = await pr(0);
    check('st 1 העוזר לא עונה – שגיאה, לא מדפיסים דרך Chrome (מדפסת אחרת)', s0.stn && s0.ln === 'CL-E321' && !a.pf && /ההדפסה נכשלה: עוזר ההדפסה במחשב לא עונה/.test(a.toast) && !HS.prints.length, { s0, a });
    HS.mode = 'old'; const b = await pr(0);
    check('st 2 עוזר ישן (בלי מצב מדבקות) – דרך Chrome כמו קודם, עם הודעה', b.pf && !HS.prints.length && /\) – דרך Chrome: עוזר ההדפסה במחשב ישן/.test(b.toast), b);
    HS.mode = 'ok'; const c = await pr(10);
    const P = HS.prints[0] || { q: {} };
    const img = P.b64 ? await page.evaluate(async (b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const bm = await createImageBitmap(new Blob([u], { type: 'image/png' })), cv = document.createElement('canvas'); cv.width = bm.width; cv.height = bm.height; const g = cv.getContext('2d'); g.drawImage(bm, 0, 0);
      const d = g.getImageData(0, 0, bm.width, bm.height).data; let blk = 0, gray = 0, tr = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 255) tr++; const v = d[i]; if (v < 40) blk++; else if (v < 215) gray++; }
      const e = g.getImageData(0, 0, bm.width, 4).data; let edge = 0; for (let i = 0; i < e.length; i += 4) if (e[i] < 200) edge++;
      return { w: bm.width, h: bm.height, blk, gray, tr, edge }; }, P.b64) : null;
    check('st 3 עוזר חדש: בקשה אחת למדפסת CL-E321, מדבקה 50×25 מ"מ, 10 עותקים, תמונה אחת 1773×885 אטומה עם פסים שחורים, שוליים לבנים; בלי מסגרת Chrome', HS.prints.length === 1 && P.q.p === 'CL-E321' && P.q.w === '50.0' && P.q.h === '25.0' && P.q.r === '10' && P.q.name === 'labels' && P.q.s === String(atob(P.b64).length) && img && img.w === 1773 && img.h === 885 && img.tr === 0 && img.blk > 5000 && img.edge === 0 && !c.pf && /נשלח להדפסה/.test(c.toast), { q: P.q, img, c });
    HS.mode = 'wait'; const d = await pr(0);
    check('st 4 המדפסת מדווחת "חסר נייר" – חלון הודעה (העבודה נשארת בתור)', HS.prints.length === 2 && /המדבקות נשלחו למדפסת/.test(d.dlg) && /חסר נייר/.test(d.dlg), d);
    HS.mode = 'ok'; await page.evaluate(() => { const o = EdbSt.cfg(); EdbSt.setCfg(Object.assign({}, o, { ln: '' })); }); const st0 = HS.status; const e = await pr(0);
    check('st 5 שדה מדפסת המדבקות ריק – דרך Chrome כמו קודם, בלי לפנות לעוזר', e.pf && HS.status === st0 && HS.prints.length === 2 && /נשלח להדפסה/.test(e.toast), { e, st0, s: HS.status });
    const errs = log.filter((x) => /pageerror|TypeError|ReferenceError/.test(x));
    check('st 6 בלי שגיאות JS', errs.length === 0, errs.slice(0, 3));
    await ctx.close(); }

  { const calls = []; const { ctx, page, log } = await open(browser, www, 'w', calls);
    await goLbl(page);
    await search(page, '7290000000888');
    const w1 = await page.evaluate(() => ({ inv: !!document.querySelector('#main [data-a=lblNewInv]'), man: !!document.querySelector('#main form[data-f=lblNew]'), set: !!document.querySelector('#main [data-a=lblBSet]'), on: !!document.querySelector('#main [data-c=lblBOn]') }));
    check('w 1 עובד עם "מדבקות" בלי "הזמנות": אין "מוצר חדש במלאי", יש מוצר ידני; אין לוגו והגדרות במסך הראשי', !w1.inv && w1.man && !w1.on && !w1.set, w1);
    await page.fill('#main form[data-f=lblNew] [name=name]', 'מוצר ידני (דוגמה)'); await page.fill('#main form[data-f=lblNew] [name=price]', '5');
    await page.evaluate(() => document.querySelector('#main form[data-f=lblNew]').requestSubmit()); await H.settle(page, 800);
    const w2 = await val(page, '#main #lblEd [data-k=name]');
    const ed = await page.evaluate(() => !!document.querySelector('#main [data-a=lblEditP]'));
    check('w 2 מוצר ידני נשמר ונבחר; אין "עריכת מוצר" למוצר ידני', w2 === 'מוצר ידני (דוגמה)' && !ed, { w2, ed });
    const n0 = ST.patches.length; await page.evaluate(() => ACT.lblBSet()); await H.settle(page, 300);
    check('w 3 עובד: חלון ההגדרות לא נפתח ואין כתיבה ל-cfg/lbl', !(await dlgOpen(page)) && ST.patches.length === n0 && !calls.some((c) => c.n === 'saveProduct'));
    const errs = log.filter((x) => /pageerror|TypeError|ReferenceError/.test(x));
    check('w 4 בלי שגיאות JS', errs.length === 0, errs.slice(0, 3));
    await ctx.close(); }

  await browser.close();
  if (outFile) fs.writeFileSync(outFile, JSON.stringify({ out }, null, 1));
  console.log(fail ? `תוצאה: נכשל (${fail})` : 'תוצאה: הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
