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
const CRED = { open: [{ id: 'c1', st: 'open', sup: 'שמאי', supId: 's1', pn: 'נייר טואלט', oldEx: 1, newEx: 2, qty: 50, diffEx: 50, diffInc: 59, inv: '77', date: '2026-11-20', byName: 'דני', lnk: 20, links: [{ tx: 't0', amt: 20, inv: 'ז1', date: '2026-11-25' }] }], done: [], v: 4, vat: 18 };
CRED.open.push(Object.assign({}, CRED.open[0], { id: 'c2', pn: 'מפית', lnk: 0, links: [], diffEx: 10, diffInc: 11.8, oldEx: 1, newEx: 2, qty: 10, at: 1 }), Object.assign({}, CRED.open[0], { id: 'c3', pn: 'מפית', lnk: 0, links: [], diffEx: 10, diffInc: 11.8, oldEx: 1, newEx: 2, qty: 10, at: 2 }), Object.assign({}, CRED.open[0], { id: 'c4', sup: 'פאלאס', supId: 's4', pn: 'צלחות', lnk: 0, links: [], diffEx: 70.2, diffInc: 82.84 }));
const SAV = { ok: true, ym: '2026-11', emps: [{ emp: 'e_a', name: 'אבי', all: 12.5, m: { '2026-11': 7 } }], rows: [{ emp: 'e_a', name: 'אבי', pid: 'pA', pn: 'במבה', sup: 'אסם', pinv: 'i1', inv: '5001', date: '2026-11-12', ym: '2026-11', qty: 10, hi: 3, lo: 2.5, unit: 0.5, total: 5 }, { emp: 'e_a', name: 'אבי', pid: 'pA', pn: 'במבה', sup: 'אסם', pinv: 'i2', inv: '5002', date: '2026-11-14', ym: '2026-11', qty: 4, hi: 3, lo: 2.5, unit: 0.5, total: 2 }] };
const LINES = [{ n: 'במבה', bc: '729001', qty: 10, unit: 'u', cost: 2.5, pid: 'pA' }, { n: 'ביסלי', bc: '729002', qty: 5, unit: 'u', cost: 4, pid: 'pB' }];
const M = [{ m: { pid: 'pA', name: 'במבה', price: 5.9, sup: 'אסם', costx: 3, cost: 3.54, q: {} }, k: 'pid', oth: [] }, { m: { pid: 'pB', name: 'ביסלי', price: 6.9, sup: 'אסם', costx: 3, cost: 3.54, q: {} }, k: 'pid', oth: [] }];
(async () => {
  const www = process.argv[2];
  const browser = await H.launch();
  const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: ALL, name: 'עסק' } }, admins: { 'b/biz-o/|m': 1 }, staff: {} };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm@x.co'); await page.setViewportSize({ width: 360, height: 760 });
  for (const fn of ['piSavList', 'piCredList', 'piCredClose', 'piCredLink', 'piCredUpd', 'piClaim', 'piDraft', 'piBeat', 'piRelease', 'piFinish']) await ctx.route('**/' + fn, async (route) => {
    let b = {}; try { b = JSON.parse(route.request().postData()).data || {}; } catch (e) { /* */ }
    calls.push({ fn, b });
    if (fn === 'piSavList') return ok(route, SAV);
    if (fn === 'piCredList') return ok(route, CRED);
    if (fn === 'piCredUpd') { // כמו השרת: מעדכן ומחזיר את השורות
      if (b.op === 'add' && b.L) { const rows = b.L.map((x, i) => ({ id: 'm_' + b.rq + '_' + i, st: 'open', man: true, vat: 18, pn: x.pn, rs: x.rs, m: x.m, un: x.un || '', ln: x.ln, oldEx: x.ok || 0, newEx: x.px || x.amtEx, qty: x.q || 1, diffEx: x.m === 'amt' ? x.amtEx : Math.round((x.px - (x.ok || 0)) * x.q * 100) / 100, diffInc: x.m === 'amt' ? x.amtEx * 1.18 : Math.round((x.px - (x.ok || 0)) * x.q * 118) / 100, sup: b.sup, supId: b.supId, inv: b.inv, date: b.date, txi: b.txId, at: 9 })); CRED.open.push(...rows); return ok(route, { ok: true, rows, dup: false }); }
      if (b.op === 'add') { if (b.pn === 'נפילה') { CRED.open.push({ id: 'm_' + b.rq, st: 'open', man: true, pn: b.pn, rs: b.rs, diffInc: b.amt, diffEx: 1, sup: b.sup, supId: b.supId, inv: '', date: '', txi: '', at: 9 }); return route.abort(); } const row = { id: 'm_' + b.rq, st: 'open', man: true, pn: b.pn, rs: b.rs, diffInc: b.amt, diffEx: b.amt / 1.18, oldEx: 0, newEx: b.amt / 1.18, qty: 1, sup: b.sup, supId: b.supId, inv: b.inv, date: b.date, txi: b.txId, at: 9 }; CRED.open.push(row); return ok(route, { ok: true, rows: [row], dup: false }); }
      if (b.op === 'edm' && b.m) Object.assign(CRED.open.find((c) => c.id === b.id) || {}, { pn: b.pn, rs: b.rs });
      const rows = CRED.open.filter((c) => (b.ids || [b.id]).includes(c.id)); rows.forEach((c) => { c.th = (c.th || []).concat([{ k: b.op === 'st' ? b.to : b.op === 'msg' ? b.who : b.op, x: b.note || b.txt || '', name: 'דני', at: Date.now(), rq: b.rq }]); if (b.op === 'st') { c.wst = b.to === 'new' ? '' : b.to; c.why = b.to === 'rej' ? b.note : ''; } if (b.op === 'edit') Object.assign(c, { pn: b.pn, qty: b.qty, diffEx: 20, diffInc: 23.6 }); if (b.op === 'rm') c.st = 'del'; });
      CRED.open = CRED.open.filter((c) => c.st === 'open'); return ok(route, { ok: true, rows }); }
    if (fn === 'piClaim') return ok(route, { ok: true, id: b.id, inv: { st: 'new', sup: 'אסם', inv: '1', date: '2026-11-12', lines: JSON.parse(JSON.stringify(LINES)), np: 0 }, rev: 0, lk: { uid: 'm', name: 'm', t: Date.now() }, until: Date.now() + 1e6, vat: 18, ord: true, m: M, sav: 1 });
    if (fn === 'piDraft') return ok(route, { ok: true, rev: (b.rev || 0) + 1 });
    return ok(route, { ok: true, closed: 1, part: 0, dup: false, cr: 1, updated: 2, added: 0, qty: 15 });
  });
  await H.login(page, 'm@x.co');
  await page.evaluate(() => localStorage.setItem('lp-pione', 'all')); // 15.12.2026: הבדיקה הזו – על רשימת כל השורות (pricing-one.js)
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
  const txt = () => page.evaluate(() => document.querySelector('#main').innerText);
  await page.evaluate(() => go('piCred')); await sleep(1200);
  const g0 = await page.evaluate(() => [...document.querySelectorAll('#main button.li[data-v="piCredS"]')].map((x) => x.innerText));
  check('ממתין לזיכויים: שורה לכל ספק, עם כמות, סכום וסימון כפולים', g0.length === 2 && g0.some((t) => /שמאי/.test(t) && /3 מוצרים/.test(t) && /1 אולי כפולים/.test(t)) && g0.some((t) => /פאלאס/.test(t) && /82\.84/.test(t)), g0);
  const shots = process.argv[3]; if (shots) { require('fs').mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, 'cred-sup.png'), fullPage: true }); }
  await page.evaluate(() => document.querySelector('[data-v="piCredS"][data-arg="s1"]').click()); await sleep(600);
  const s3 = await page.evaluate(() => ({ t: document.querySelector('#main').innerText, part: !!document.querySelector('[data-a="pcPart"]'), done: !!document.querySelector('[data-a="pcDone"]') }));
  check('מוצרי הספק: חלקי, כפולים, כפתורים (מנהל רואה סגירה חלקית)', /נייר טואלט/.test(s3.t) && !/צלחות/.test(s3.t) && /התקבל חלקית/.test(s3.t) && /אולי כפול/.test(s3.t) && s3.part && s3.done && /59/.test(s3.t), s3);
  const upd = () => calls.filter((c) => c.fn === 'piCredUpd').pop().b;
  // דחייה – סיבה חובה; שרשור; עריכה; הסרה
  await page.evaluate(() => document.querySelector('[data-cr="c1"] [data-st="rej"]').click()); await sleep(200);
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="pcRejF"]'); f.elements.x.value = 'המחיר סוכם מראש'; f.requestSubmit(); }); await sleep(600);
  check('הספק דחה: נשלחת סיבה ומוצגת בשורה', upd().to === 'rej' && upd().note === 'המחיר סוכם מראש' && /סיבת הדחייה: המחיר סוכם מראש/.test(await txt()), upd());
  for (const [w, t] of [['sup', 'נבדוק ונחזור'], ['us', 'שלחתי את ההזמנה המקורית']]) {
    await page.evaluate(() => { if (!document.querySelector('#dlg[open]')) document.querySelector('[data-cr="c1"] [data-a="pcTh"]').click(); }); await sleep(200);
    await page.evaluate(([w1, t1]) => { const f = document.querySelector('#dlg form[data-f="pcThF"]'); f.querySelector(`[value="${w1}"]`).checked = true; f.elements.x.value = t1; f.requestSubmit(); }, [w, t]); await sleep(600);
    check('שרשור: ' + w, upd().op === 'msg' && upd().who === w && upd().txt === t, upd());
  }
  const th = await page.evaluate(() => document.getElementById('pcThL').innerText);
  check('השרשור מציג דחייה, תשובת ספק והערה שלנו לפי הסדר', /הספק דחה[\s\S]*נבדוק ונחזור[\s\S]*שלחתי את ההזמנה/.test(th), th);
  if (shots) await page.screenshot({ path: path.join(shots, 'cred-thread.png') });
  await page.evaluate(() => closeDlg());
  if (shots) await page.screenshot({ path: path.join(shots, 'cred-items.png'), fullPage: true });
  // שליחה: ברירת מחדל – רק מה שלא נשלח ולא כפול
  await page.evaluate(() => document.querySelector('[data-a="pcSend"]').click()); await sleep(500);
  const sd = await page.evaluate(() => ({ sel: [...PI.credSend.sel], t: document.querySelector('textarea[data-i="pcTxt"]').value }));
  check('שליחה: מסומן רק מוצר שלא נשלח ולא כפול; ההודעה עם חשבונית וסכום', JSON.stringify(sd.sel) === '["c2"]' && /חשבונית 77/.test(sd.t) && /1\. מפית/.test(sd.t) && /11\.80/.test(sd.t) && !/טואלט/.test(sd.t), sd);
  await page.evaluate(() => document.querySelector('[data-a="pcEd"][data-id="c2"]').click()); await sleep(200);
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="pcEdF"]'); f.elements.pn.value = 'מפית לבנה'; f.elements.qty.value = '20'; f.requestSubmit(); }); await sleep(600);
  check('עריכת מוצר מעדכנת את ההודעה', upd().op === 'edit' && upd().qty === 20 && /מפית לבנה/.test(await page.evaluate(() => document.querySelector('textarea[data-i="pcTxt"]').value)), upd());
  await page.evaluate(() => { const a = document.querySelector('textarea[data-i="pcTxt"]'); a.value += '\nנא לטפל השבוע'; a.dispatchEvent(new Event('input', { bubbles: true })); const c = document.querySelector('[data-c="pcSel"][value="c1"]'); c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(300);
  check('הודעה שנערכה ביד לא נדרסת', /נא לטפל השבוע/.test(await page.evaluate(() => document.querySelector('textarea[data-i="pcTxt"]').value)) && /לא התעדכנה/.test(await txt()));
  if (shots) await page.screenshot({ path: path.join(shots, 'cred-send.png'), fullPage: true });
  await page.evaluate(() => { window.__op = []; window.open = (u) => { window.__op.push(u); return null; }; const c = document.querySelector('[data-c="pcSel"][value="c1"]'); c.checked = false; c.dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('[data-a="pcWa"]').click(); }); await sleep(700);
  const n1 = calls.filter((c) => c.fn === 'piCredUpd').length;
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="pcWaF"]'); f.elements.ph.value = '052-1234567'; f.requestSubmit(); }); await sleep(1000);
  const wa = await page.evaluate(() => window.__op[0] || '');
  check('וואטסאפ נפתח עם ההודעה הערוכה; שום דבר לא סומן לפני אישור', wa.startsWith('https://wa.me/972521234567?text=') && decodeURIComponent(wa).includes('נא לטפל השבוע') && calls.filter((c) => c.fn === 'piCredUpd').length === n1, wa.slice(0, 60));
  await page.evaluate(() => document.querySelector('[data-a="pcSentOk"]').click()); await sleep(800);
  check('אחרי אישור: סומן "נשלח לספק" וחזרה לרשימת הספק', upd().to === 'sent' && JSON.stringify(upd().ids) === '["c2"]' && await page.evaluate(() => cur().v === 'piCredS'), upd());
  await page.evaluate(() => document.querySelector('[data-cr="c3"] [data-a="pcEd"]').click()); await sleep(200);
  await page.evaluate(() => document.querySelector('[data-a="pcRm"]').click()); await sleep(200);
  await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f="pcRmF"]'); f.elements.x.value = 'רשום פעמיים'; f.requestSubmit(); }); await sleep(600);
  check('מנהל מסיר כפול מהרשימה', upd().op === 'rm' && upd().id === 'c3' && await page.evaluate(() => !document.querySelector('[data-cr="c3"]')), upd());
  const ov = await page.evaluate(() => { const W = document.documentElement.clientWidth; return [...document.querySelectorAll('#main *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > W + 1; }).length; });
  check('360px בלי גלישה', ov === 0, ov);
  // זיכוי ידני (23.12.2026): חיפוש חשבונית בוחר גם ספק; חיפוש ספק; חשבונית בלי קישור; עריכה; הודעה לספק
  await page.evaluate(() => { const k = S.cats.find((c) => c.beh === 'sup').id; S.subs.push({ id: 'm1', cat: k, name: 'גל-פלסט' }, { id: 'm2', cat: k, name: 'אסם ידני' });
    S.tx.push({ id: 'tm1', t: 'exp', cat: k, sub: 'm1', inv: '900123456', amt: 1180, date: '2026-12-01' }, { id: 'tm2', t: 'exp', cat: k, sub: 'm2', inv: '900777', amt: 50, date: '2026-12-02' }, { id: 'tm3', t: 'exp', cat: k, sub: 'm1', kind: 'credit', inv: '900888', amt: -50, date: '2026-12-03' });
    while (cur().v !== 'piCred') goBack(); rerender(); }); await sleep(300);
  const D = (fn, a) => page.evaluate(fn, a), typ = (k, v) => D(([k1, v1]) => { const e = document.querySelector('#dlg [data-i="' + k1 + '"]'); e.value = v1; e.dispatchEvent(new Event('input', { bubbles: true })); }, [k, v]), lst = (i) => D((i1) => [...document.querySelectorAll('#' + i1 + ' .li')].map((x) => x.innerText.replace(/\s+/g, ' ')), i);
  await D(() => document.querySelector('[data-a="pcAdd"]').click()); await sleep(200);
  if (shots) await page.screenshot({ path: path.join(shots, 'man-empty.png') });
  await typ('mnIQ', '9001'); let li = await lst('mnIl');
  check('חיפוש חשבונית בלי ספק – לפי מספר, עם שם הספק', li.length === 1 && /900123456/.test(li[0]) && /גל-פלסט/.test(li[0]), li);
  await typ('mnIQ', '900'); check('חשבונית זיכוי לא מוצעת לקישור', (await lst('mnIl')).length === 2);
  await typ('mnIQ', '1,180'); check('חיפוש לפי סכום', (await lst('mnIl')).length === 1);
  if (shots) await page.screenshot({ path: path.join(shots, 'man-search.png') });
  await D(() => document.querySelector('#mnIl [data-id="tm1"]').click()); await sleep(100);
  const fill = (x, o) => D(([x1, o1]) => { Object.entries(o1).forEach(([k, v]) => { const e = document.querySelector(`#mnBd [data-x="${x1}"][data-k="${k}"]`); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }); }, [x, o]);
  const send = () => D(() => document.querySelector('#dlg form[data-f="mnF"]').requestSubmit()), sub = async (o) => { const q = Object.assign({}, o); if (q.amt) { q.inc = q.amt; delete q.amt; } await fill('m', q); await send(); };
  const m0 = calls.length; await sub({ rs: 'dmg', pn: '2 קרטונים פגומים', amt: '1,000' }); await sleep(500);
  const ad = upd();
  check('נשמר: הספק מהחשבונית, קישור, מספר מלא וסכום 1,000', calls.length === m0 + 1 && ad.op === 'add' && ad.supId === 'm1' && ad.txId === 'tm1' && ad.inv === '900123456' && ad.date === '2026-12-01' && ad.amt === 1000 && ad.rs === 'dmg', ad);
  check('הספק החדש מופיע ברשימה', /גל-פלסט/.test(await txt()));
  await D(() => document.querySelector('[data-v="piCredS"][data-arg="m1"]').click()); await sleep(400);
  const mr = await D(() => ({ t: document.querySelector('[data-cr^="m_"]').innerText, l: !!document.querySelector('[data-cr^="m_"] [data-a="tx"][data-id="tm1"]') }));
  check('השורה: סיבה, סכום וכפתור לחשבונית', /סחורה פגומה/.test(mr.t) && /1,000/.test(mr.t) && !/קודם/.test(mr.t) && mr.l, mr);
  if (shots) await page.screenshot({ path: path.join(shots, 'man-row.png') });
  await D(() => document.querySelector('[data-a="tx"][data-id="tm1"]').click()); await sleep(300);
  check('הכפתור פותח את החשבונית', /900123456/.test(await D(() => document.querySelector('#dlg[open]').innerText))); await D(() => closeDlg());
  await D(() => document.querySelector('[data-cr^="m_"] [data-a="pcEd"]').click()); await sleep(200);
  check('עריכה: הספק קבוע, החשבונית המקושרת מוצגת', await D(() => !document.querySelector('[data-a="mnSx"]') && /900123456/.test(document.querySelector('#mnPk').innerText)));
  // סבב 1: "שינוי" + הקלדה + Enter בלי בחירה – לא נשלח ולא מוחק את הקישור
  const m2 = calls.length; await D(() => document.querySelector('[data-a="mnIx"]').click()); await page.focus('#dlg [data-i="mnIQ"]'); await page.keyboard.type('900123'); await page.keyboard.press('Enter'); await sleep(300);
  check('Enter בחיפוש לא שולח את הטופס', calls.length === m2 && await D(() => !!document.querySelector('#dlg[open] form[data-f="mnF"]')));
  await sub({}); await sleep(200); check('חיפוש שלא נבחר – השמירה נעצרת', calls.length === m2);
  await D(() => document.querySelector('#mnIl [data-id="tm1"]').click());
  await sub({ amt: '1100' }); await sleep(500); check('עריכה נשלחת כ-edm', upd().op === 'edm' && upd().amt === 1100 && upd().txId === 'tm1' && upd().supId === undefined, upd());
  await D(() => document.querySelector('[data-a="pcSend"]').click()); await sleep(400);
  const ms = await D(() => document.querySelector('textarea[data-i="pcTxt"]').value);
  check('הודעה לספק: בלי "הפרשי מחיר", עם סיבה וחשבונית', /נבקש חשבונית זיכוי:/.test(ms) && /סחורה פגומה/.test(ms) && /900123456/.test(ms), ms);
  await D(() => { while (cur().v !== 'piCred') goBack(); }); await sleep(300);
  await D(() => document.querySelector('[data-a="pcAdd"]').click()); await sleep(200);
  const m1 = calls.length; await sub({ rs: 'ret', pn: 'א', amt: '5' }); await sleep(200); check('בלי ספק – לא נשלח', calls.length === m1);
  await typ('mnSQ', 'אסם י'); await D(() => document.querySelector('#mnSl .li').click()); check('ספק נבחר – מוצגות רק החשבוניות שלו', (await lst('mnIl')).length === 1);
  await typ('mnIQ', '5555'); await D(() => document.querySelector('[data-a="mnNo"]').click());
  const ovD = await D(() => [...document.querySelectorAll('#dlg *')].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.right > innerWidth + 1 || q.left < -1); }).length); check('החלון ב-360px בלי גלישה', ovD === 0, ovD);
  if (shots) await page.screenshot({ path: path.join(shots, 'man-form.png') });
  await sub({ rs: 'ret', pn: 'החזרה', amt: '11,80' }); await sleep(500);
  check('מספר חשבונית בלי קישור, 11,80 = 11.8', upd().inv === '5555' && upd().txId === '' && upd().supId === 'm2' && upd().amt === 11.8, upd());
  // סבב 1: השרת שמר אבל התשובה אבדה, והמשתמש שינה סכום – עריכה של אותה שורה ולא שורה שנייה
  await D(() => document.querySelector('[data-a="pcAdd"]').click()); await sleep(200); await typ('mnSQ', 'אסם י'); await D(() => document.querySelector('#mnSl .li').click());
  await sub({ rs: 'ret', pn: 'נפילה', amt: '20' }); await sleep(500); const rq0 = upd().rq;
  await sub({ amt: '30' }); await sleep(900); check('ניסיון חוזר עם סכום שונה – עורך את השורה שנשמרה', upd().op === 'edm' && upd().id === 'm_' + rq0 && upd().amt === 30, upd());
  // מספר שתוקן בהוצאה אחרי הקישור – מוצג המעודכן
  await D(async () => { S.tx.find((t) => t.id === 'tm1').inv = '900999'; ACT.pcRe(); }); await sleep(600);
  check('מספר חשבונית עדכני מההוצאה', await D(() => PI.cred.r.open.find((c) => c.txi === 'tm1').inv === '900999'));
  // לפי שורות בחשבונית
  const V = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : { stringValue: v }), pinvs = [];
  await ctx.route('**/pinv/**', (route) => { const u = route.request().url(); pinvs.push(u); if (!/pinv\/ipiFILE1/.test(u)) return route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: { code: 404, status: 'NOT_FOUND' } }) });
    const Ls = [{ n: 'תותים קפואים', qty: 24, unit: 'ct', ct: 12, cost: 8.33, raw: '2 קרטון × 100 = 200' }, { n: 'אגסים 7290001234567', qty: 10, unit: 'u', cost: 7.5 }, { n: 'ענבים', qty: 3, unit: 'u' }];
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: 'x', fields: { lines: { arrayValue: { values: Ls.map((l) => ({ mapValue: { fields: Object.fromEntries(Object.entries(l).map(([k, v]) => [k, V(v)])) } })) } } } }) }); });
  await D(() => { const k = S.cats.find((c) => c.beh === 'sup').id; S.tx.push({ id: 'tl1', t: 'exp', cat: k, sub: 'm1', inv: '115299', amt: 300, date: '2026-12-01', file: 'FILE1' }, { id: 'tl2', t: 'exp', cat: k, sub: 'm1', inv: '115300', amt: 300, date: '2026-12-01', file: 'FILE2' }); });
  const open = async (q, id) => { await D(() => document.querySelector('[data-a="pcAdd"]').click()); await sleep(150); await typ('mnIQ', q); await D((i1) => document.querySelector('#mnIl [data-id="' + i1 + '"]').click(), id); await sleep(700); };
  const ck = (i) => D((i1) => { const e = document.querySelector('[data-c="mnCk"][value="' + i1 + '"]'); e.checked = !e.checked; e.dispatchEvent(new Event('change', { bubbles: true })); }, i), chip = (x, k, v) => D(([x1, k1, v1]) => document.querySelector(`[data-a="mnSt"][data-x="${x1}"][data-k="${k1}"][data-v="${v1}"]`).click(), [x, k, v]), out = (i) => D((i1) => document.getElementById(i1).innerText.replace(/[\u200e\u200f\u00a0]/g, ''), i), fv = (x, k) => D(([x1, k1]) => document.querySelector(`#mnBd [data-x="${x1}"][data-k="${k1}"]`).value, [x, k]);
  await open('115299', 'tl1');
  check('שורות החשבונית מוצגות עם כמות, קרטונים ומחיר', await D(() => document.querySelectorAll('[data-c="mnCk"]').length) === 3 && /2 קרטונים \(24 יח׳\)/.test(await out('mnL0')) && /100\.00/.test(await out('mnL0')), await out('mnL0'));
  if (shots) await page.screenshot({ path: path.join(shots, 'ln-list.png') });
  const c0 = calls.length; await send(); await sleep(150); check('בלי שורה מסומנת – לא נשלח', calls.length === c0);
  await ck(0); check('חייבים לבחור סיבה', /בחרו סיבה/.test(await out('mnO0'))); await fill(0, { rs: 'miss' }); check('כל השורה = הסה"כ שבחשבונית (200, לא 199.92)', /200\.00/.test(await out('mnO0')) && /236\.00/.test(await out('mnO0')), await out('mnO0'));
  await chip(0, 'm', 'qty'); check('קרטון אחד – 100 לפני מע"מ, 118 כולל', /100\.00/.test(await out('mnO0')) && /118\.00/.test(await out('mnO0')), await out('mnO0'));
  await fill(0, { q: '3' }); check('יותר ממה שבחשבונית – נחסם', /רק 2 קרטונים/.test(await out('mnO0')), await out('mnO0'));
  await chip(0, 'un', 'u'); await fill(0, { q: '5' }); check('5 יחידות מקרטון של 100 = 41.67', /41\.67/.test(await out('mnO0'))); await chip(0, 'un', 'ct');
  await ck(1); await fill(1, { rs: 'price' });
  check('הפרש מחיר: המחיר שחויבנו מזוהה לבד', await fv(1, 'px') === '7.5' && await fv(1, 'q') === '10');
  await fill(1, { okI: '7.08' }); check('מחיר נכון כולל מע"מ ממלא את לפני מע"מ; ההפרש 15 / 17.70', await fv(1, 'okE') === '6' && /15\.00/.test(await out('mnO1')) && /17\.70/.test(await out('mnO1')), await out('mnO1'));
  await fill(1, { okE: '6.2' }); check('ולהפך', await fv(1, 'okI') === '7.32' && /13\.00/.test(await out('mnO1')));
  if (shots) await page.screenshot({ path: path.join(shots, 'ln-cfg.png') }), await D(() => document.getElementById('mnL1').scrollIntoView()), await page.screenshot({ path: path.join(shots, 'ln-price.png') });
  await ck(2); await fill(2, { rs: 'other' }); await chip(2, 'm', 'amt'); const c1 = calls.length; await send(); await sleep(150); check('שורה בלי פרטים – השמירה נעצרת', calls.length === c1);
  await fill(2, { inc: '118' }); check('סכום כולל ממלא לפני מע"מ', await fv(2, 'ex') === '100'); await fill(2, { ex: '50' }); check('סכום לפני ממלא כולל', await fv(2, 'inc') === '59');
  check('סה"כ: 100 + 13 + 50 = 163', /163\.00/.test(await out('mnT')) && /192\.34/.test(await out('mnT')), await out('mnT'));
  const ovL = await D(() => [...document.querySelectorAll('#dlg *')].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.right > innerWidth + 1 || q.left < -1); }).length); check('שורות: 360px בלי גלישה', ovL === 0, ovL);
  await send(); await sleep(600); const bl = upd();
  check('נשלח: שלוש שורות, כל אחת עם הפרטים שלה', bl.op === 'add' && bl.txId === 'tl1' && bl.inv === '115299' && JSON.stringify(bl.L) === JSON.stringify([
    { pn: 'תותים קפואים', rs: 'miss', m: 'qty', un: 'ct', q: 1, px: 100, ln: { i: 0, q: 24, c: 8.33, ct: 12, un: 'ct', e: 100, t: 200 } }, { pn: 'אגסים', rs: 'price', m: 'price', un: 'u', q: 10, px: 7.5, ok: 6.2, ln: { i: 1, q: 10, c: 7.5, un: 'u' } }, { pn: 'ענבים', rs: 'other', m: 'amt', amtEx: 50, ln: { i: 2, q: 3, un: 'u' } }]), bl);
  await D(() => go('piCredS', 'm1')); await sleep(300); if (shots) await page.screenshot({ path: path.join(shots, 'ln-rows.png'), fullPage: true });
  const t1 = (await txt()).replace(/[\u200e\u200f\u00a0]/g, ''); check('הרשימה: כמות ומחירים', /קרטון אחד × 100\.00/.test(t1) && /10 יח׳, חויבנו 7\.50\s?₪ במקום 6\.20/.test(t1), t1.slice(0, 700));
  await D(() => { [...document.querySelectorAll('[data-cr^="m_"]')].find((x) => /תותים/.test(x.innerText)).querySelector('[data-a="pcEd"]').click(); }); await sleep(200);
  check('עריכה: אותה כמות ויחידה, בלי שינוי חשבונית', await fv(0, 'q') === '1' && await D(() => !document.querySelector('[data-a="mnIx"]')));
  await fill(0, { q: '2' }); await send(); await sleep(500); check('עריכה נשלחת עם החישוב', upd().op === 'edm' && upd().q === 2 && upd().un === 'ct' && upd().px === 100 && upd().ln.i === 0 && upd().txId === 'tl1', upd());
  await D(() => document.querySelector('[data-a="pcSend"]').click()); await sleep(300); const mt = (await D(() => document.querySelector('textarea[data-i="pcTxt"]').value)).replace(/[\u200e\u200f\u00a0]/g, '');
  check('ההודעה לספק מפרטת מחיר נכון והפרש', /חויבנו 7\.50\s?₪ במקום 6\.20\s?₪ ליחידה\. הפרש 13\.00/.test(mt), mt);
  await D(() => { while (cur().v !== 'piCred') goBack(); }); await sleep(300);
  await open('115299', 'tl1'); check('שורה שכבר בזיכויים מסומנת', /כבר ברשימת הזיכויים/.test(await out('mnL0')));
  await D(() => document.querySelector('[data-a="mnMd"][data-v="man"]').click()); await sub({ rs: 'other', pn: 'הובלה' , inc: '' }); await fill('m', { ex: '20' }); await send(); await sleep(500);
  check('רישום ידני לפני מע"מ', upd().op === 'add' && !upd().L && upd().amtEx === 20 && upd().amt === undefined && upd().pn === 'הובלה', upd());
  // אין שורות שמורות – זיהוי מהצילום
  await D(() => { PI.readInv = async (f) => { window.__rf = f; return { lines: [{ n: 'מלפפון', qty: 4, unit: 'u', cost: 5 }] }; }; });
  await open('115300', 'tl2'); check('אין שורות: רישום ידני וכפתור זיהוי', await D(() => !!document.querySelector('[data-a="mnAi"]') && !!document.querySelector('#mnBd [data-k="pn"]')));
  if (shots) await page.screenshot({ path: path.join(shots, 'ln-none.png') });
  await D(() => { const f0 = PI.readInv; PI.readInv = async (f) => { const r = await f0(f); r.lines.push({ n: 'כמות תוקנה', qty: 36, unit: 'ct', ct: 12, cost: 8.33, raw: '2 קרטון × 100 = 200' }, { n: 'סהכ שגוי', qty: 10, unit: 'u', cost: 5, raw: '10 יח׳ × 5 = 500' }, { n: 'כוסות', qty: 1000, unit: 'u', cost: 0.37, raw: '1000 יח׳ × 0.37 = 374' }); return r; }; });
  await D(() => document.querySelector('[data-a="mnAi"]').click()); await sleep(300); check('כמות שתוקנה: 3 קרטונים × 100 = 300', /100\.00/.test(await out('mnL1')) && /300\.00/.test(await out('mnL1')), await out('mnL1'));
  check('מחיר של 0.374: הסה"כ 374 בלי אזהרה', /374\.00/.test(await out('mnL3')) && !/שימו לב/.test(await out('mnL3')), await out('mnL3'));
  check('סה"כ שלא מתאים: מחושב 50, עם אזהרה', /50\.00/.test(await out('mnL2')) && /שימו לב/.test(await out('mnL2')), await out('mnL2')); check('זיהוי מהצילום מציג שורות', /מלפפון/.test(await out('mnBd')) && await D(() => window.__rf) === 'FILE2'); await D(() => closeDlg());
  CRED.open = CRED.open.filter((c) => !c.man); await D(() => { PI.cred.r.open = PI.cred.r.open.filter((c) => !c.man); go('piCredS', 's1'); }); await sleep(300);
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
  CRED.open = CRED.open.filter((c) => c.id === 'c1');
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
  // שלב 8ב (sec-agent-act.js, נטען אחרי pricing-sav.js) עוטף שוב את FRM.addsave מעל העטיפה של החיסכון וקורא לה (oa) – העטיפה עדיין בשרשרת
  const wr = await page.evaluate(() => [FRM.scanok, FRM.addsave, ACT.inbOk].map((f) => /after\(n0\)/.test(String(f)) || (f === FRM.addsave && /r=oa\(form,ev\)/.test(String(f)) && /Q\.saving=P/.test(String(f)))));
  check('נקודות השמירה עטופות', wr.every(Boolean), wr);
  check('אין שגיאות JavaScript', !page.__errors.length, page.__errors);
  await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
