// גיטי כסוכנת כללית – שלב 7 (פעולות בכרטיס, 3.12.2026): כרטיס k:'act' בשיחה פותח את הטופס הקיים, ממולא. רשת מדומה (בלי שרת), ברוחב 360 ו-412.
//  - לכל פעולה בגל הראשון: "פתח טופס" פותח את הטופס הנכון (אשף הוצאה/הכנסה, ספק חדש, לקוח חדש, הזמנה חדשה, טופס מוצר, מסך), עם השדות ממולאים.
//  - הסכום מוצג נכון ב-₪ (12050 אגורות → ₪120.50 בכרטיס, "120.50" בשדה הטופס).
//  - "בטל" וסגירת הטופס בלי שמירה – לא נשלח actDone ולא נוספה רשומה. שמירה בכפתור הקיים → רשומה אחת + actDone, הכרטיס "בוצע ✓" ולא נפתח שוב.
//  - "לבד": כרטיס auto → actAuto → הטופס הקיים נשמר בכפתור שלו → רשומה אחת + actDone.
//  - RTL, בלי גלילה לרוחב, בלי שגיאות JS. צילום אחד לכל טופס ברוחב 360 (רק אם ניתנה תיקייה).
// שימוש: node sec-agent-act-ui.js <www-dir> [shots-dir]
'use strict';
const fs = require('fs');
const path = require('path');
const H = require('./harness');
let fail = 0;
const check = (name, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + name + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const ALL = Object.fromEntries(['scan', 'tasks', 'suppliers', 'orders', 'secretary'].map((k) => [k, true]));
const id = (n) => 'ac' + String(n).repeat(16).slice(0, 16);
const CARDS = [
  { k: 'act', id: id(1), a: 'exp', f: { amt: 12000, sup: 'ספק X', pay: 'cash' } },
  { k: 'act', id: id(2), a: 'inc', f: { amt: 12050, cat: 'קופה יהודה הנשיא', date: '2026-11-02' } },
  { k: 'act', id: id(3), a: 'sup', f: { name: 'ספק חדש Y', cat: 'ספקים' } },
  { k: 'act', id: id(4), a: 'cust', f: { fn: 'משה', ln: 'כהן', phone: '0501234567', city: 'ירושלים' } },
  { k: 'act', id: id(5), a: 'ordC', f: { fn: 'שרה', ln: 'לוי', phone: '0527654321' } },
  { k: 'act', id: id(6), a: 'prc', f: { prod: 'חלה', price: 1990 } },
  { k: 'act', id: id(7), a: 'open', f: { scr: 'ox' } },
  { k: 'act', id: id(8), a: 'ordS', f: { sup: 'ספק X' } },
];
const AUTO = { k: 'act', id: id(9), a: 'exp', f: { amt: 5000, cat: 'שונות', desc: 'מונית' }, auto: true };

async function run(browser, www, shots, W) {
  const cfg = { mode: 'new', biz: { largpeami: { dataRoot: 'legacy', features: ALL } }, admins: { '|m': 1 }, staff: { '|w': 1 } };
  const { ctx, page } = await H.newPage(browser, www, cfg, [], 'm'); await page.setViewportSize({ width: W, height: 740 });
  const calls = [], fns = [];
  let reply = { cards: CARDS };
  const hist = []; // כמו בשרת: ההודעות נשמרות עם הכרטיסים, ו-actDone מסמן את הכרטיס (secChatLoad מחזיר אותן)
  const cardOf = (cid) => hist.flatMap((m) => m.cards).find((c) => c.id === cid);
  await ctx.route(/:5001\/.*/, async (route) => {
    const n = new URL(route.request().url()).pathname.split('/').pop();
    const data = (JSON.parse(route.request().postData() || '{}') || {}).data || {};
    fns.push(n);
    const ok = (r) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ result: r }) });
    if (n === 'secState') return ok({ ok: true, consented: true, setupDone: true, name: 'גיטי', addr: 'f', call: 'נתי', rows: [], mode: 'all', pay: true, emp: true, sens: false, we: 'warn', mirror: true, pct: 10, saving: '', nt: { wd: 0, wh: 8, md: 0, mh: 8, dg: false, dh: 8, q: { on: false, f: '22:00', t: '07:00' }, reps: 3, rt: {} }, types: {}, unseen: 0, learn: true, brLimited: false });
    if (n === 'secChatLoad') return ok({ ok: true, msgs: JSON.parse(JSON.stringify(hist)), more: false });
    if (n === 'secLearn') return ok({ ok: true, since: H.T0, now: H.T0, today: '2026-11-03', open: [], openN: 0, did: [], didN: 0, hold: [], holdOn: false, routes: {}, items: [], rules: [] });
    if (n === 'secGoogle') return ok({ ok: true, configured: true, max: 3, boxes: [], cal: { connected: false } });
    if (n === 'secChat') { const mid = 'a' + (hist.length + 1); hist.push({ id: mid, t: H.T0 + hist.length, role: 'a', text: 'הכנתי.', mode: 'ok', cards: JSON.parse(JSON.stringify(reply.cards)) }); return ok({ id: mid,  ok: true, reply: 'הכנתי.', mode: 'ok', src: [], cards: reply.cards, files: [], pct: 11, saving: false }); }
    if (n === 'secPrefs') { calls.push(data); if (data.op === 'actDone') { const c = cardOf(data.id); if (c && c.ast === 'ok') return ok({ ok: true, id: data.id, st: 'ok', already: true }); if (c) Object.assign(c, { ast: 'ok' }, data.tid ? { atid: data.tid } : {}, c.ast === 'cl' ? { aok: true } : {}); return ok({ ok: true, id: data.id, st: 'ok' }); }
      if (data.op === 'actAuto') { const c = cardOf(data.id); if (!c || c.ast) return ok({ ok: true, id: data.id, auto: false, taken: true }); c.ast = 'cl'; return ok({ ok: true, id: data.id, auto: true }); } return ok({ ok: true }); }
    if (n === 'saveCust') return ok({ ok: true, id: 'c1' });
    if (n === 'saveProduct') return ok({ ok: true, id: 'p1' });
    return ok(n === 'getBackupKey' ? { key: Buffer.alloc(32, 7).toString('base64') } : {});
  });
  await H.login(page, 'm@x.co'); await H.settle(page, 600);
  await page.evaluate(() => { if (!document.getElementById('sheet').hidden) sheetClose(); S.subs.push({ id: 'sX', cat: 'e_sup', name: 'ספק X' }); go('sec'); window.__sec.tab = 'chat'; window.__sec.set = 0; rerender(); });
  await H.settle(page, 800);
  const T = `[${W}] `;
  check(T + 'sec-agent-act.js נטען', await page.evaluate(() => !!window.__secAct && typeof ACT.secActGo === 'function'));
  await page.fill('#secForm textarea', 'תרשמי הוצאה 120 ש"ח לספק X במזומן'); await page.click('#secForm button[value=n]'); await H.settle(page, 1200);
  const cardT = (cid) => page.evaluate((c) => { const e = document.querySelector(`#secChat [data-card="${c}"]`); return e ? { t: e.innerText, b: [...e.querySelectorAll('button')].map((x) => x.innerText) } : null; }, cid);
  const c1 = await cardT(id(1));
  check(T + 'כרטיס הוצאה: ₪120, ספק, מזומן, "פתח טופס"/"בטל"', c1 && /₪120(?!\.)/.test(c1.t) && /ספק X/.test(c1.t) && /מזומן/.test(c1.t) && c1.b.join() === 'פתח טופס,בטל', c1);
  const c2 = await cardT(id(2));
  check(T + 'כרטיס הכנסה: 12050 אגורות → ₪120.50', c2 && /₪120\.50/.test(c2.t), c2);
  const sheetShot = async (name) => { if (shots && W === 360) await page.screenshot({ path: path.join(shots, name) }); };
  const go1 = async (cid) => { await page.click(`#secChat [data-card="${cid}"] button[data-a="secActGo"]`); await H.settle(page, 900); };
  const nTx = () => page.evaluate(() => S.tx.length);
  // אחרי מעבר למסך אחר הצ'אט נפתח נקי (התנהגות קיימת – ההודעה ב"צ'אט קודם"); שולחים שוב כדי לקבל את הכרטיסים
  const resend = async () => { await page.evaluate(() => { go('sec'); window.__sec.tab = 'chat'; rerender(); }); await H.settle(page, 500); await page.fill('#secForm textarea', 'שוב'); await page.click('#secForm button[value=n]'); await H.settle(page, 1000); };
  const dones = () => calls.filter((c) => c.op === 'actDone').map((c) => c.id);

  // הוצאה – ביטול
  let n0 = await nTx();
  await go1(id(1));
  const ex = await page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=addsave]'); return f ? { amt: f.elements.amt.value, date: f.elements.date.value, sub: A && A.sub, type: A && A.type } : null; });
  check(T + 'הוצאה: אשף ההוצאה הקיים בשלב הפרטים, ספק X, סכום "120", תאריך היום', ex && ex.sub === 'sX' && ex.type === 'exp' && ex.amt === '120' && /^\d{4}-\d{2}-\d{2}$/.test(ex.date), ex);
  await sheetShot('sec-act-exp-360.png');
  await page.evaluate(() => sheetClose()); await H.settle(page, 300);
  check(T + 'הוצאה: סגירה בלי שמירה – אין רשומה ואין actDone', (await nTx()) === n0 && !dones().includes(id(1)));
  // הוצאה – שמירה בכפתור הקיים
  await go1(id(1));
  await page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=addsave]'); f.elements.inv.value = 'INV-77'; });
  await page.click('#sheet form[data-f=addsave] button[name=go][value=done]'); await H.settle(page, 900);
  const last = await page.evaluate(() => { const t = S.tx[S.tx.length - 1]; return { amt: t.amt, sub: t.sub, inv: t.inv, id: t.id }; });
  check(T + 'הוצאה: "שמור" → רשומה אחת, ₪120 בדיוק, ספק X', (await nTx()) === n0 + 1 && last.amt === 120 && last.sub === 'sX' && last.inv === 'INV-77', last);
  const dc = calls.filter((c) => c.op === 'actDone' && c.id === id(1));
  check(T + 'הוצאה: actDone אחד עם mid + id + tid של הרשומה', dc.length === 1 && dc[0].mid === 'a1' && dc[0].tid === last.id, dc);
  const c1b = await cardT(id(1));
  check(T + 'הוצאה: הכרטיס "בוצע ✓" בלי "פתח טופס"', c1b && /בוצע ✓/.test(c1b.t) && !c1b.b.includes('פתח טופס'), c1b);
  await page.evaluate((c) => ACT.secActGo({ dataset: { id: c, mid: 'a1' } }), id(1)); await H.settle(page, 400);
  check(T + 'הוצאה: כרטיס שבוצע לא נפתח שוב (לחיצה כפולה)', (await nTx()) === n0 + 1 && (await page.evaluate(() => document.getElementById('sheet').hidden)));

  // הכנסה
  await go1(id(2));
  const inc = await page.evaluate(() => ({ type: A && A.type, cat: A && A.cat, step: A && A.step, amt: (document.querySelector('#sheet form[data-f=addsave]') || { elements: {} }).elements.amt }));
  check(T + 'הכנסה: אשף ההכנסה, קטגוריה "קופה יהודה הנשיא"', inc.type === 'inc' && inc.cat === 'i_yh', inc);
  await page.evaluate(() => { if (A && A.step === 'sub') { const s = subsOf(A.cat)[0]; if (s) { A.sub = s.id; A.step = 'det'; sheetDraw(); } } }); await H.settle(page, 400);
  const incF = await page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=addsave]'); return f ? { amt: f.elements.amt.value, date: f.elements.date.value } : null; });
  check(T + 'הכנסה: אחרי בחירת תת-קטגוריה – "120.50" ו-2026-11-02 ממולאים (מילוי בכל מעבר לשלב הפרטים)', incF && incF.amt === '120.50' && incF.date === '2026-11-02', incF);
  await sheetShot('sec-act-inc-360.png');
  await page.evaluate(() => sheetClose()); await H.settle(page, 300);

  // ספק חדש – ביטול
  const ns = await page.evaluate(() => S.subs.length);
  await go1(id(3));
  const sp = await page.evaluate(() => { const f = document.querySelector('#sheet form[data-f=subnew]'); return { step: A && A.step, cat: A && A.cat, name: f && f.elements.name.value }; });
  check(T + 'ספק חדש: שלב בחירת הספק בקטגוריה "ספקים", השם ממולא', sp.step === 'sub' && sp.cat === 'e_sup' && sp.name === 'ספק חדש Y', sp);
  await sheetShot('sec-act-sup-360.png');
  await page.evaluate(() => sheetClose()); await H.settle(page, 300);
  check(T + 'ספק חדש: סגירה – לא נוצר ספק', (await page.evaluate(() => S.subs.length)) === ns && !dones().includes(id(3)));

  // לקוח חדש – ביטול
  await go1(id(4));
  const cu = await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f=ocF]'); return f ? { fn: f.elements.fn.value, ln: f.elements.ln.value, ph: f.elements.phone.value, city: f.elements.city.value } : null; });
  check(T + 'לקוח חדש: טופס הלקוח הקיים ממולא', cu && cu.fn === 'משה' && cu.ln === 'כהן' && cu.ph === '0501234567' && cu.city === 'ירושלים', cu);
  await sheetShot('sec-act-cust-360.png');
  await page.evaluate(() => closeDlg()); await H.settle(page, 300);
  check(T + 'לקוח חדש: ביטול – אין saveCust ואין actDone', !fns.includes('saveCust') && !dones().includes(id(4)));

  // הזמנת לקוח
  await resend();
  await go1(id(5)); await H.settle(page, 800);
  const oc = await page.evaluate(() => ({ v: cur().v, ph: (document.querySelector('[data-i=oxD][data-k=phone]') || {}).value, fn: (document.querySelector('[data-i=oxD][data-k=fn]') || {}).value }));
  check(T + 'הזמנת לקוח: מסך "הזמנה חדשה" הקיים, שם וטלפון ממולאים', oc.v === 'oxNew' && oc.ph === '0527654321' && oc.fn === 'שרה', oc);
  await sheetShot('sec-act-ordC-360.png');
  check(T + 'הזמנת לקוח: אין createOrder בלי לחיצה', !fns.includes('createOrder'));

  // עדכון מחיר
  await page.evaluate(async () => { if (window.__oxLoadAll) await window.__oxLoadAll(); window.__ox.P = (window.__ox.P || []).concat([{ id: 'p1', name: 'חלה', price: 18, on: true }]); });
  await resend();
  await go1(id(6)); await H.settle(page, 600);
  const pr = await page.evaluate(() => { const f = document.querySelector('#dlg form[data-f=oxPF]'); return f ? { name: f.elements.name.value, price: f.elements.price.value } : null; });
  check(T + 'עדכון מחיר: טופס המוצר הקיים, מחיר "19.90"', pr && pr.name === 'חלה' && pr.price === '19.90', pr);
  await sheetShot('sec-act-prc-360.png');
  await page.evaluate(() => closeDlg()); await H.settle(page, 300);
  check(T + 'עדכון מחיר: ביטול – אין saveProduct ואין actDone', !fns.includes('saveProduct') && !dones().includes(id(6)));

  // פתיחת מסך
  await resend();
  await go1(id(7));
  check(T + 'פתיחת מסך: "רשימת ההזמנות" נפתח, והכרטיס מסומן', (await page.evaluate(() => cur().v)) === 'ox' && dones().includes(id(7)));

  // הזמנה מספק – בלי היסטוריה: הודעה, בלי ordDraft
  await resend();
  await go1(id(8));
  check(T + 'הזמנה מספק: בלי היסטוריה – אין ordDraft ואין actDone', !calls.some((c) => c.op === 'ordDraft') && !dones().includes(id(8)));

  // "בטל" בכרטיס
  const before = calls.length;
  await page.click(`#secChat [data-card="${id(2)}"] button[data-a="secActNo"]`); await H.settle(page, 300);
  const c2b = await cardT(id(2));
  check(T + '"בטל": "בוטל – לא נשמר כלום", בלי קריאה לשרת', c2b && /בוטל/.test(c2b.t) && c2b.b.length === 0 && calls.length === before, c2b);
  check(T + 'RTL, בלי גלילה לרוחב', await page.evaluate(() => (document.documentElement.dir === 'rtl' || getComputedStyle(document.body).direction === 'rtl') && document.documentElement.scrollWidth - window.innerWidth <= 1));
  if (shots && W === 360) { await page.evaluate((c) => document.querySelector(`#secChat [data-card="${c}"]`).scrollIntoView({ block: 'center' }), id(1)); await H.settle(page, 200); await page.screenshot({ path: path.join(shots, 'sec-act-card-360.png') }); }

  // "לבד"
  reply = { cards: [AUTO] };
  n0 = await nTx();
  await page.fill('#secForm textarea', 'תרשמי הוצאה 50 למונית בשונות'); await page.click('#secForm button[value=n]'); await H.settle(page, 2500);
  const au = calls.filter((c) => c.op === 'actAuto');
  const lt = await page.evaluate(() => { const t = S.tx[S.tx.length - 1]; return { amt: t.amt, cat: t.cat, desc: t.desc, id: t.id }; });
  check(T + '"לבד": actAuto → נרשם בטופס הקיים (₪50, שונות, מונית) – רשומה אחת', au.length === 1 && (await nTx()) === n0 + 1 && lt.amt === 50 && lt.cat === 'e_misc' && lt.desc === 'מונית', { au, lt });
  check(T + '"לבד": actDone עם tid', calls.some((c) => c.op === 'actDone' && c.id === id(9) && c.tid === lt.id));
  const c9 = await cardT(id(9));
  check(T + '"לבד": "נרשם לבד ✓" + "בטל רישום"', c9 && /נרשם לבד ✓/.test(c9.t) && c9.b.includes('בטל רישום'), c9);
  await page.click(`#secChat [data-card="${id(9)}"] button[data-a="secActUndo"]`); await H.settle(page, 500);
  check(T + '"בטל רישום" פותח את פרטי הרשומה עם "מחיקה" הקיימת', await page.evaluate(() => { const d = document.getElementById('dlg'); return !!(d && d.open && d.querySelector('[data-a="txDel"]')); }));
  check(T + 'בלי שגיאות JS', page.__errors.length === 0, page.__errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const [www, shots] = process.argv.slice(2);
  if (shots) fs.mkdirSync(shots, { recursive: true });
  const browser = await H.launch();
  await run(browser, www, shots, 360);
  await run(browser, www, null, 412);
  await browser.close();
  console.log(fail ? `נכשלו ${fail}` : 'הכול עבר');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
