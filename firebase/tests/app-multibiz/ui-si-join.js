'use strict';
// "חיבור לחשבונית אחת" במסך "מסמכים שהתקבלו": כמה תמונות ששותפו → טופס אחד, רשומה אחת, וכולן יוצאות מהרשימה.
// שימוש: NODE_PATH=... node ui-si-join.js <www-dir> [תיקיית צילומים]
const H = require('./harness');
const BZ0 = ['larg', 'peami'].join('');
const ALL = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'yemot', 'orders'].map((k) => [k, true]));
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const INV = (num, total, page) => ({ type: 'invoice', docType: 'invoice', typeConfidence: 0.95, allowed: true, fields: { supplier: 'ספק אלפא', number: num, date: '2026-12-01', total_with_vat: total }, confidence: {}, uncertain: [], page });
(async () => {
  const [www, shots] = process.argv.slice(2); const browser = await H.launch();
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm'); await page.setViewportSize({ width: 400, height: 800 });
  let q = [], calls = 0;
  await page.route('**/scanDocument', (r) => { calls++; return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: { result: q.shift() || { type: 'unknown', allowed: true, fields: {}, confidence: {}, uncertain: [] } }, usage: {} }) }); });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden) ACT.startBlank(); }); await H.settle(page, 400);
  await page.evaluate(() => { const c = S.cats.find((x) => x.beh === 'sup'); S.subs.push({ id: 'sA', cat: c.id, name: 'ספק אלפא' }); save(); });
  // מסמכים ששותפו: כל מסמך נכנס לתור, והזיהוי שלו מסתיים ברקע לפני הבא
  const share = async (names, ans) => { for (let i = 0; i < names.length; i++) { q = [ans[i]]; await page.evaluate(async (n) => { const c = document.createElement('canvas'); c.width = 400; c.height = 560; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 400, 560); x.fillStyle = '#222'; x.font = 'bold 40px sans-serif'; x.fillText(n, 20, 90); const du = c.toDataURL('image/jpeg'), h = trHash(du); await fput('shin:' + h, du); siLoad(); const d = { id: 'd' + n, h, name: n + '.jpg', mime: 'image/jpeg', size: du.length, st: 'q' }; SI.L.push(d); siSave(); siPreQ([d]); while (d.pre !== 'ok') await new Promise((r) => setTimeout(r, 50)); }, names[i]); } await page.evaluate(() => { NAV = [{ v: 'home' }]; go('todo'); }); await H.settle(page, 400); };
  const list = () => page.evaluate(() => SI.L.map((x) => x.id).join());
  const mark = async (ids) => { await page.click('[data-a=siJ]'); await H.settle(page, 200); for (const id of ids) { await page.click(`[data-a=siJT][data-id="${id}"]`); await H.settle(page, 150); } };
  const form = () => page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=addsave]'); return f && { amt: f.amt.value, inv: f.inv.value, sub: A.sub, pg: US.pg.map((g) => g.sid) }; });
  const clean = () => page.evaluate(() => { closeDlg(); if (US) { US.quit = 1; usReset(); } usqDel(); SI.L.slice().forEach((x) => siDrop(x.id)); });

  await share(['A1'], [INV('77', null)]);
  check('1 מסמך אחד ברשימה: אין כפתור חיבור', !(await page.$('[data-a=siJ]')));
  await share(['A2', 'B1'], [INV('77', 500), INV('90', 30)]); const c0 = calls;
  await mark(['dA1', 'dA2']); if (shots) await page.screenshot({ path: shots + '/si-join.png' });
  check('2 במצב סימון: מספר עמוד על כל כרטיס, בלי כפתור פתיחה', await page.evaluate(() => /✓ עמוד 1/.test(document.querySelector('[data-id=dA1][data-a=siJT]').textContent) && /✓ עמוד 2/.test(document.querySelector('[data-id=dA2][data-a=siJT]').textContent) && !document.querySelector('[data-a=siUs]')));
  let n = await page.evaluate(() => S.tx.length);
  await page.click('[data-a=siJGo]'); await H.settle(page, 1200); const f = await form(); if (shots) await page.screenshot({ path: shots + '/si-join-form.png' });
  check('3 טופס אחד: 2 עמודים, סכום מהעמוד השני, בלי זיהוי נוסף', f && f.amt === '500' && f.inv === '77' && f.sub === 'sA' && f.pg.join() === 'dA1,dA2' && calls === c0, { f, extra: calls - c0 });
  await page.click('#sheet form[data-f=addsave] button[value=done]'); await H.settle(page, 800);
  const t = await page.evaluate(async (n) => { const t = S.tx[S.tx.length - 1], v = await fget(t.file); return { d: S.tx.length - n, amt: t.amt, pages: v.startsWith('PAGES:') ? JSON.parse(v.slice(6)).length : 1, q: await fget(usqK()) }; }, n);
  check('4 רשומה אחת, קובץ עם 2 עמודים', t.d === 1 && t.amt === 500 && t.pages === 2 && !t.q, t);
  check('5 שני העמודים ירדו מהרשימה, המסמך האחר נשאר', await list() === 'dB1', await list()); await clean();

  await share(['C2', 'C1'], [INV('81', 200, 2), INV('81', null, 1)]); await mark(['dC2', 'dC1']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  check('6 סומנו הפוך: מסודר לפי מספר העמוד המודפס', ((await form()) || { pg: [] }).pg.join() === 'dC1,dC2', await form());
  await page.click('#sheet [data-a=usRej]'); await H.settle(page, 200); await page.click('#dlg [data-a=yes]'); await H.settle(page, 600);
  check('7 דחייה: שני העמודים נמחקו ומסך הסריקה נסגר', await list() === '' && await page.evaluate(() => !US), await list()); await clean();

  await share(['D1', 'D2'], [INV('501', 10), INV('502', 20)]); await mark(['dD1', 'dD2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  const dl = await page.evaluate(() => document.querySelector('#dlg').open && document.querySelector('#dlg').innerText);
  check('8 מספרי חשבונית שונים: שאלה לפני החיבור', /501/.test(dl) && /502/.test(dl), dl);
  await page.click('#dlg [data-a=closeDlg]'); await H.settle(page, 200); await page.click('#sheet [data-a=usRvSplit][data-p="1"]'); await H.settle(page, 300);
  // סגירה באמצע וחזרה: הדפים זוכרים מאיזה מסמך הגיעו
  await page.evaluate(() => { US.quit = 1; usReset(); }); await H.settle(page, 300); await page.evaluate(() => usOpen()); await H.settle(page, 500); await page.click('[data-a=usqGo]'); await H.settle(page, 400);
  await page.click('#sheet [data-a=usGo]'); await H.settle(page, 1000); await page.click('#sheet form[data-f=addsave] button[value=done]'); await H.settle(page, 800);
  check('9 פיצול + המשך אחרי סגירה: רק העמוד שנשמר ירד מהרשימה', await list() === 'dD2', await list()); await clean();

  await share(['E1', 'E2'], [INV('601', 10), INV('601', 20)]); await mark(['dE1', 'dE2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  n = await page.evaluate(() => S.tx.length); await page.evaluate(() => { US.quit = 1; usReset(); rerender(); }); await H.settle(page, 400);
  check('10 יציאה בלי שמירה: שום דבר לא נשמר ולא נמחק', await list() === 'dE1,dE2' && n === await page.evaluate(() => S.tx.length), await list());
  await page.click('[data-a=siJ]'); await page.click('[data-a=siJX]'); await H.settle(page, 200);
  check('11 ביטול הסימון מחזיר את כפתורי הפתיחה', (await page.$$('[data-a=siUs]')).length === 2);
  await clean();
  // סוג שהוחלף להעברה: רק העמוד הראשון נכנס למסך ההעברה, לכן שום צילום לא יורד מהרשימה
  const TR1 = (a) => ({ type: 'bank_transfer', typeConfidence: 0.95, allowed: true, fields: { transfers: [{ amount: a, date: '2026-12-01', beneficiary_name: 'ספק אלפא' }] }, confidence: {}, uncertain: [] });
  await share(['F1', 'F2'], [TR1(100), TR1(200)]); await mark(['dF1', 'dF2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  await page.evaluate(() => { US.type = 'transfer'; US.fid = ''; usDone(); }); await H.settle(page, 300);
  check('13 נשמר כסוג אחר (בלי הקובץ המחובר): הצילומים נשארים ברשימה', await list() === 'dF1,dF2', await list()); await clean();
  // יציאה ממסך Z בלי שליחה, כשנוספה בינתיים רשומה אחרת
  await share(['G1', 'G2'], [INV('701', 10), INV('701', 20)]); await mark(['dG1', 'dG2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200);
  await page.evaluate(() => usOpenForm('z')); await H.settle(page, 1200);
  const vz = await page.evaluate(() => { const v = cur().v; S.tx.push(Object.assign({}, S.tx[S.tx.length - 1], { id: 'other1', file: '' })); goBack(); return v; }); await H.settle(page, 600);
  check('14 יציאה ממסך Z בלי שמירה + רשומה אחרת: הצילומים נשארים ברשימה', vz === 'zc' && await list() === 'dG1,dG2', { vz, l: await list() });
  await clean();
  // "שמור והוסף עוד" ו"לחבר לתשלום שממתין": הצילומים יורדים מהרשימה – בחיבור ובמסמך בודד
  const saveV = async (v) => { await page.click(`#sheet form[data-f=addsave] button[value=${v}]`); await H.settle(page, 800); };
  const one = async (id) => { await page.click(`[data-a=siUs][data-id="${id}"]`); await H.settle(page, 1200); };
  const last = (inv) => page.evaluate(async (inv) => { const L = S.tx.filter((t) => t.inv === inv), v = L[0] && L[0].file ? await fget(L[0].file) : ''; return { n: L.length, aw: !!(L[0] || {}).await, pages: !v ? 0 : v.startsWith('PAGES:') ? JSON.parse(v.slice(6)).length : 1 }; }, inv);
  const more = () => page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=addsave]'); return { us: !!US, form: !!f && !document.querySelector('#sheet').hidden, amt: f && f.amt.value, sub: A && A.sub, fid: A && A.fid, pane: !document.querySelector('#uspane').hidden }; });
  const okMore = (m) => !m.us && m.form && !m.amt && m.sub === 'sA' && !m.fid && !m.pane;
  // מה שמוצג בפועל על המסך (לא רק הרשימה השמורה)
  const cards = () => page.evaluate(() => [...document.querySelectorAll('#main [data-si]')].map((x) => x.dataset.si).join());
  await share(['H1', 'H2', 'H3'], [INV('801', 11), INV('801', 21), INV('802', 31)]); await mark(['dH1', 'dH2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200); await saveV('more');
  let m = await more(), l = await last('801');
  check('15 "שמור והוסף עוד" בחיבור: רשומה אחת, הצילומים ירדו, טופס ריק של אותו ספק', okMore(m) && l.n === 1 && l.pages === 2 && await list() === 'dH3', { m, l, li: await list() });
  await page.click('#sheet [data-a=sheetClose]'); await H.settle(page, 300);
  check('15א אחרי סגירה ב-X: על המסך נשאר רק הכרטיס שלא נשמר', await cards() === 'dH3', await cards()); await one('dH3'); await saveV('more'); m = await more(); l = await last('802');
  check('16 "שמור והוסף עוד" במסמך בודד', okMore(m) && l.n === 1 && l.pages === 1 && await list() === '', { m, l, li: await list() });
  check('16ב גם הכרטיס הבודד ירד מהמסך', await cards() === '', await cards());
  await page.fill('#sheet input[name=amt]', '7'); await page.fill('#sheet input[name=inv]', '803'); await saveV('done');
  check('16א ההוצאה הבאה מהטופס הריק נשמרת בלי הצילום הקודם', JSON.stringify(await last('803')) === '{"n":1,"aw":false,"pages":0}', await last('803')); await clean();
  const aw = (id, a) => page.evaluate(([id, a]) => { S.tx.push({ id, t: 'exp', kind: 'inv', await: 1, cat: S.subs.find((x) => x.id === 'sA').cat, sub: 'sA', amt: a, date: '2026-12-02', pays: [{ id: 'p' + id, a, d: '2026-12-02', m: 'העברה' }] }); save(); }, [id, a]);
  await share(['I1', 'I2', 'I3'], [INV('901', 12), INV('901', 22), INV('902', 32)]); await aw('w1', 22); await mark(['dI1', 'dI2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200); await saveV('done');
  check('17 חלון "יש תשלום שממתין": לפני הבחירה הצילומים עוד ברשימה', await list() === 'dI1,dI2,dI3' && !!(await page.$('#dlg [data-a=awJoin]')));
  await page.click('#dlg [data-a=awJoin]'); await H.settle(page, 700); l = await last('901');
  check('17א חיבור לתשלום שממתין: אין רשומה נוספת, 2 עמודים, הצילומים ירדו', l.n === 1 && !l.aw && l.pages === 2 && await list() === 'dI3', { l, li: await list() });
  await page.click('#sheet [data-a=usExit]'); await H.settle(page, 300); await aw('w2', 50); await one('dI3'); await saveV('done'); await page.click('#dlg [data-a=awJoin]'); await H.settle(page, 700); l = await last('902');
  check('18 אותו דבר במסמך בודד (תשלום גבוה מהחשבונית – העודף נשמר)', l.n === 1 && !l.aw && l.pages === 1 && await list() === '' && await page.evaluate(() => S.tx.some((t) => t.await && t.sub === 'sA' && t.amt === 18)), { l, li: await list() });
  await clean(); await page.evaluate(() => { S.tx = S.tx.filter((t) => !t.await); sheetClose(); save(); });
  // חשבונית שפוצלה: "שמור והוסף עוד" ממשיך למסמך הבא ולא מאבד אותו
  await share(['K1', 'K2'], [INV('951', 13), INV('952', 23)]); await mark(['dK1', 'dK2']); await page.click('[data-a=siJGo]'); await H.settle(page, 1200); await page.click('#dlg [data-a=closeDlg]'); await H.settle(page, 200); await page.click('#sheet [data-a=usRvSplit][data-p="1"]'); await H.settle(page, 300);
  await page.click('#sheet [data-a=usGo]'); await H.settle(page, 1000); await saveV('more');
  check('19 כמה מסמכים בסריקה: ממשיכים למסמך הבא, רק הראשון ירד', await list() === 'dK2' && await page.evaluate(() => !!US && US.step === 'review') && await cards() === 'dK2', { l: await list(), c: await cards() }); await clean();
  // קטגוריה שלא שומרת קובץ: הצילום לא נמחק
  await share(['M1'], [INV('961', 14)]); await one('dM1'); await page.evaluate(() => { US.fid = 'fNone'; usSaved(US); }); await H.settle(page, 300);
  check('20 הקובץ לא צורף לרשומה: הצילום נשאר ברשימה', await list() === 'dM1', await list());
  await clean();
  // כל סוגי הקטגוריות: "שמור" ו"שמור והוסף עוד" – הצילום מצורף לרשומה, ורק אז יורד מהרשימה
  const kinds = await page.evaluate(() => { const out = []; for (const beh of ['free', 'simple', 'fixed', 'emp']) { const c = S.cats.find((x) => x.kind === 'exp' && x.beh === beh && !x.hid && !x.off); if (!c) continue; if (beh !== 'free') S.subs.push({ id: 's_' + beh, cat: c.id, name: 'כרטיס ' + beh }); out.push({ beh, cat: c.id, name: c.name }); } save(); return out; });
  check('21 יש קטגוריות מכל הסוגים לבדיקה', kinds.length === 4, kinds.map((k) => k.beh));
  let i = 0; for (const k of kinds) for (const v of ['done', 'more']) {
    const id = 'N' + (++i); await share([id], [INV('97' + i, 1000 + i)]); await one('d' + id); const n1 = await page.evaluate(() => S.tx.length);
    // בחירת קטגוריה אחרת דרך הכפתורים של הטופס
    await page.evaluate((k) => { ACT.pick({ dataset: { k: 'cat', v: k.cat } }); if (k.beh !== 'free') ACT.pick({ dataset: { k: 'sub', v: 's_' + k.beh } }); }, k); await H.settle(page, 300);
    await page.evaluate(([n, beh]) => { const e = document.querySelector('#sheet form[data-f=addsave]').elements; e.amt.value = n; if (e.desc) e.desc.value = 'בדיקה ' + n; if (e.date) e.date.value = '2026-12-01'; if (e.plan && !e.plan.value) e.plan.value = '2026-12'; if (beh === 'emp') { const m = e.m; if (m && m.length && !m.tagName) m[0].checked = true; else if (m && !m.value) m.value = 'העברה'; } }, [String(1000 + i), k.beh]);
    await saveV(v); const t = await page.evaluate(async (n1) => { const t = S.tx[S.tx.length - 1]; return { d: S.tx.length - n1, cat: t && t.cat, img: !!(t && t.file && await fget(t.file)) }; }, n1);
    check('22 ' + k.beh + ' / ' + v + ': רשומה אחת עם הצילום, והכרטיס ירד', t.d === 1 && t.cat === k.cat && t.img && await list() === '', { t, li: await list(), toast: await page.evaluate(() => (document.querySelector('#toast') || {}).textContent) });
    await page.evaluate(() => { closeDlg(); sheetClose(); }); await clean(); }
  // הוצאה קבועה: חיבור לתשלום שממתין מצרף גם את הצילום
  await share(['Q1'], [INV('991', 45)]); await one('dQ1');
  await page.evaluate(() => { const c = S.subs.find((x) => x.id === 's_fixed').cat; S.tx.push({ id: 'w3', t: 'exp', kind: 'inv', await: 1, cat: c, sub: 's_fixed', amt: 45, date: '2026-12-02', plan: '2026-12', pays: [{ id: 'pw3', a: 45, d: '2026-12-02', m: 'העברה' }] }); save(); ACT.pick({ dataset: { k: 'cat', v: c } }); ACT.pick({ dataset: { k: 'sub', v: 's_fixed' } }); }); await H.settle(page, 300);
  await page.evaluate(() => { const e = document.querySelector('#sheet form[data-f=addsave]').elements; e.amt.value = '45'; if (!e.plan.value) e.plan.value = '2026-12'; }); await saveV('done');
  const jb = await page.$('#dlg [data-a=awJoin]'); if (jb) await jb.click(); await H.settle(page, 700);
  check('23 הוצאה קבועה שחוברה לתשלום שממתין: הצילום מצורף וירד מהרשימה', !!jb && await list() === '' && await page.evaluate(() => { const t = S.tx.find((x) => x.id === 'w3'); return !!t.file && !t.await; }), await list()); await clean();
  // פתק קופה שצולם בטופס + מסמך סרוק: שניהם נשמרים. ושמירת קובץ שנכשלה: הצילום לא נמחק
  await share(['R1', 'R2'], [INV('995', 46), INV('996', 47)]); await one('dR1');
  await page.evaluate(() => { A.codu = 'data:image/jpeg;base64,/9j/AAAA'; const e = document.querySelector('#sheet form[data-f=addsave]').elements; e.co.checked = true; e.co.dispatchEvent(new Event('change', { bubbles: true })); if (e.creg && !e.creg.value) e.creg.value = Object.keys(ZREG)[0]; if (e.cotm) e.cotm.value = '10:00'; if (e.cowhy) e.cowhy.value = 'בדיקה'; }); await saveV('done');
  check('24 מסמך סרוק + פתק קופה: שני הצילומים נשמרים', await page.evaluate(async () => { const t = S.tx.find((x) => x.inv === '995'); return !!t && !!t.rcf && t.rcf !== t.file && zsCoFile({ id: 'm' + t.id }) === t.rcf && !!(await fget(t.file)) && !!(await fget(t.rcf)); }), await page.evaluate(() => (document.querySelector('#toast') || {}).textContent));
  await page.evaluate(() => { closeDlg(); if (US) usReset(); sheetClose(); rerender(); }); await one('dR2'); await page.evaluate(() => { A.fid = null; US.fid = ''; }); await saveV('done');
  check('25 שמירת הקובץ נכשלה: ההוצאה נשמרה והצילום נשאר ברשימה', await list() === 'dR2' && (await last('996')).n === 1, await list());
  // ייצוא חשבוניות: משכורות (עובדים ומשכורת בעלים) בחוץ כברירת מחדל, ונכנסות רק בסימון
  await page.evaluate(async () => { closeDlg(); if (US) usReset(); sheetClose(); await fput('fX', 'data:image/jpeg;base64,/9j/AAAA'); const c = (b) => S.cats.find((x) => x.kind === 'exp' && x.beh === b && !x.hid).id; const add = (id, cat, sub) => S.tx.push({ id, t: 'exp', kind: 'inv', cat, sub, amt: 5, date: '2025-01-05', plan: '2025-01', desc: id, pays: [], file: 'fX' }); add('xSup', c('sup'), 'sA'); add('xFree', c('free'), null); add('xEmp', c('emp'), 's_emp'); add('xOwn', 'e_own', null); save(); INVX.from = INVX.to = '2025-01-05'; INVX.mode = 'range'; ACT.invExp(); }); await H.settle(page, 300);
  const ex = () => page.evaluate(() => ({ L: invxList().map((t) => t.id).sort().join(), txt: document.querySelector('#dlg').innerText, on: (document.querySelector('#dlg [data-c=invxSal]') || {}).checked }));
  let e = await ex(); if (shots) await page.screenshot({ path: shots + '/invx.png' });
  check('26 ייצוא: משכורות לא נכללות כברירת מחדל', e.L === 'xFree,xSup' && e.on === false && /2 חשבוניות סרוקות/.test(e.txt) && /צילומי משכורות \(2\)/.test(e.txt), e);
  await page.click('#dlg [data-c=invxSal]'); await H.settle(page, 200); e = await ex();
  check('27 סימון: המשכורות נכללות', e.L === 'xEmp,xFree,xOwn,xSup' && e.on === true && /4 חשבוניות סרוקות/.test(e.txt), e);
  await page.evaluate(() => { closeDlg(); ACT.invExp(); }); await H.settle(page, 200); e = await ex();
  check('28 פתיחה מחדש: הסימון מתאפס', e.L === 'xFree,xSup' && e.on === false, e.L);
  await page.evaluate(() => { S.tx = S.tx.filter((t) => t.id !== 'xEmp' && t.id !== 'xOwn'); ACT.invExp(); }); await H.settle(page, 200); e = await ex();
  check('29 אין משכורות בתקופה: הסימון לא מוצג', e.L === 'xFree,xSup' && e.on === undefined, e.L);
  check('12 אין שגיאות JS', page.__errors.length === 0, page.__errors); await ctx.close();
  await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
