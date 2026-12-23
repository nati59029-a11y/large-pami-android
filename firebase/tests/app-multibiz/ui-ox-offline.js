'use strict';
// 22.12.2026: הזמנות בלי אינטרנט (www/ox-offline.js), עריכה לכל מוצר בנפרד, ועותק שמור שלא נתקע על "מעדכן מהשרת". רשת ושרת מדומים (עם מצב), בלי אמולטור.
// שימוש: node ui-ox-offline.js <www-dir> [תיקייה לצילומי מסך]
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined && !ok ? ' | ' + JSON.stringify(info).slice(0, 700) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = (v) => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: encF(v) } };
const encF = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, enc(v)]));
const DOCS = 'projects/demo-largpeami/databases/(default)/documents/b/acme/';
const docOf = (n, f) => ({ name: DOCS + n, fields: encF(f), createTime: 'x', updateTime: 'x' });
let INV = 100, PVX = 0; let OFF = false, LOST = false, SEQ = 20, CLK = 5000; const CALLS = [], WHY = {};
const it = (pid, n, qty, price) => ({ pid, n, qty, price });
const DB = {
  ord: {
    o1: { no: 9, status: 'work', total: 30, gross: 30, net: 25.42, vat: 4.58, vr: 18, vm: 'inc', at: H.T0 - 36e5, upd: 100, br: '_', cust: { name: 'לקוח א', phone: '0501234567' }, items: [it('pA', 'כוסות', 2, 10), it('pB', 'צלחות', 1, 10)] },
    o2: { no: 8, status: 'new', total: 10, gross: 10, vm: 'inc', vr: 18, net: 8.47, vat: 1.53, at: H.T0 - 72e5, upd: 100, br: '_', cust: { name: 'לקוח ב', phone: '0501234568' }, items: [it('pB', 'צלחות', 1, 10)] },
  },
  prod: { pA: { name: 'כוסות', price: 10, on: true, q: { _: 50 } }, pB: { name: 'צלחות', price: 10, on: true, q: { _: 50 } }, pC: { name: 'מפות', price: 7, on: true, q: { _: 50 } } },
  cust: { c1: { name: 'רות כהן', fn: 'רות', ln: 'כהן', phone: '0529876543' } }, ordcfg: { main: { vat: 18 } },
};
const err = (reason, message) => ({ st: 400, b: { error: { status: 'FAILED_PRECONDITION', message, details: { reason } } } });
const price = (x) => x.price != null ? x.price : x.pid === 'pC' ? 5 : DB.prod[x.pid].price; // pC: מחיר קבוע ללקוח שרק השרת יודע
const fill = (L) => L.map((x) => Object.assign({}, x, { n: x.n || DB.prod[x.pid].name, price: price(x) }));
const tot = (o) => { o.total = o.gross = o.items.reduce((s, x) => s + x.qty * x.price, 0); };
function server(fn, d) {
  if (WHY[fn]) return err('price-floor', WHY[fn]);
  if (fn === 'getCosts') return { b: { result: { cost: { pA: 5 } } } };
  if (fn === 'saveCust') { const ex = Object.keys(DB.cust).find((k) => DB.cust[k].phone === d.cust.phone); const id = d.id || ex || 'cNew'; if (!d.id && !ex) DB.cust[id] = Object.assign({ name: [d.cust.fn, d.cust.ln].join(' ') }, d.cust); return { b: { result: { id } } }; }
  if (fn === 'createOrder') { const id = 'o' + d.reqId; if (!DB.ord[id]) { const o = DB.ord[id] = { no: ++SEQ, status: 'new', at: H.T0, upd: ++CLK, br: '_', vm: 'inc', vr: 18, net: 0, vat: 0, cust: d.cust, custId: d.custId || '', items: fill(d.items) }; tot(o); } const o = DB.ord[id]; return { b: { result: { id, no: o.no, total: o.total, gross: o.gross, warn: [] } } }; }
  if (fn === 'saveProduct') { Object.assign(DB.prod[d.id], { name: d.name, price: d.price, on: d.on }); return { b: { result: { ok: true, id: d.id } } }; }
  if (fn === 'cancelOrder') { const c = DB.ord[d.id]; if (c.inv) return err('locked', 'להזמנה יש חשבונית'); const dup = c.status === 'cancel'; c.status = 'cancel'; c.upd = ++CLK; return { b: { result: { ok: true, dup } } }; }
  if (fn === 'arIssue') { const c = DB.ord[d.ord]; if (!c.inv) { c.inv = { id: 'd' + d.ord, no: ++INV, t: 'inv', draft: false }; c.upd = ++CLK; } return { b: { result: Object.assign({}, c.inv) } }; }
  if (fn === 'orderInvPv') return { b: { result: { gross: Math.round((DB.ord[d.id].gross + PVX) * 100), lines: [], sig: 'a'.repeat(20) } } };
  if (fn === 'orderPickFin') { const c = DB.ord[d.id]; c.inv = { id: 'd' + d.id, no: ++INV, t: 'inv', draft: false }; c.status = 'out'; c.upd = ++CLK; return { b: { result: { ok: true, ar: c.inv } } }; }
  const o = DB.ord[d.id]; if (['updateOrder', 'setOrderStatus', 'orderPick', 'orderPickOk'].includes(fn) && !o) return err('no-order', 'ההזמנה לא נמצאה');
  if (fn === 'updateOrder') { if (d.ver !== undefined && d.ver !== o.upd) return err('stale', 'ההזמנה השתנתה בינתיים'); o.items = fill(d.items); tot(o); o.upd = ++CLK; return { b: { result: { ok: true, total: o.total, gross: o.gross, warn: [] } } }; }
  if (fn === 'setOrderStatus') { o.status = d.status; o.upd = ++CLK; return { b: { result: { ok: true, status: d.status } } }; }
  if (fn === 'orderPick') { if (d.upd !== undefined && d.upd !== o.upd) return err('stale', 'ההזמנה השתנתה'); o.upd = ++CLK; o.pk = { rq: d.reqId, st: d.l.some((x) => x.act === 'rm') ? 'chg' : 'ok', at: o.upd, sum: { it: o.items, t: o.total, g: o.gross }, l: d.l }; return { b: { result: { ok: true, st: o.pk.st, upd: o.upd } } }; }
  if (fn === 'orderPickOk') { o.pk.st = 'ok'; o.upd = ++CLK; return { b: { result: { ok: true } } }; }
  return null;
}
async function mock(ctx) {
  await ctx.route((u) => ['8080', '5001', '9099'].includes(new URL(u).port), async (route) => {
    const req = route.request(), u = new URL(req.url()), p = decodeURIComponent(u.pathname), body = req.postData() || '';
    if (OFF) return route.abort('internetdisconnected');
    if (u.port === '5001') { const fn = p.split('/').pop(), d = JSON.parse(body || '{}').data || {}; const r = server(fn, d); if (!r) return route.fallback(); if (fn !== 'getCosts') CALLS.push([fn, d]);
      if (LOST) { LOST = false; return route.abort('connectionreset'); } // השרת ביצע, התשובה אבדה
      return route.fulfill({ status: r.st || 200, contentType: 'application/json', body: JSON.stringify(r.b) }); }
    if (u.port !== '8080') return route.fallback();
    const i = p.indexOf('/documents/b/acme'); if (i < 0) return route.fallback(); const R = p.slice(i + 17);
    const ok = (o) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (R === ':runQuery') { const c = JSON.parse(body).structuredQuery.from[0].collectionId; if (!DB[c]) return route.fallback(); return ok(Object.keys(DB[c]).map((id) => ({ document: docOf(c + '/' + id, DB[c][id]), readTime: 'x' }))); }
    const s = R.split('/').filter(Boolean); if (req.method() === 'GET' && s.length === 2 && DB[s[0]] && DB[s[0]][s[1]]) return ok(docOf(s[0] + '/' + s[1], DB[s[0]][s[1]]));
    return route.fallback();
  });
}
const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { if (await fn()) return true; await sleep(50); } return false; };

(async () => {
  const [www, shots] = process.argv.slice(2); const browser = await H.launch();
  const cfg = { mode: 'new', users: { ma: 'acme' }, biz: { acme: { dataRoot: 'b', features: { orders: true } } }, admins: { 'b/acme/|ma': 1 } };
  const x = await H.newPage(browser, www, cfg, [], 'm-oxoff'); const pg = x.page; await pg.setViewportSize({ width: 412, height: 900 });
  await mock(x.ctx); await H.login(pg, 'ma@x.co');
  const ready = () => pg.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); if ($('#dlg').open) closeDlg(); });
  await ready();
  const main = () => pg.evaluate(() => document.getElementById('main').innerText), has = async (re) => re.test(await main());
  const goV = (v, a) => pg.evaluate(([v, a]) => { if ($('#dlg').open) closeDlg(); NAV = [{ v: 'home' }, { v: 'ox' }]; go(v, a); }, [v, a]);
  const click = (s) => pg.evaluate((s) => { const b = document.querySelector(s); if (b) b.click(); return !!b; }, s);
  const toasts = () => pg.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.innerText).join('|'));
  const q = () => pg.evaluate(() => OXQ.q().L.map((o) => ({ n: o.n, d: o.d, fail: o.fail, conf: o.conf, why: o.why })));
  const names = () => CALLS.map((c) => c[0]);
  const net = async (on) => { OFF = !on; await x.ctx.setOffline(!on); };
  const shot = (n) => shots ? pg.screenshot({ path: shots + '/' + n + '.png' }) : null;
  const edit = async (n, f) => { await click(`[data-a=oxEd1][data-n="${n}"]`); await pg.evaluate((f) => { const F = document.querySelector('form[data-f=oxEd1F]'); Object.entries(f).forEach(([k, v]) => { F.elements[k].value = v; }); F.querySelector('button').click(); }, f); };
  const reload = async () => { await pg.reload(); await pg.waitForFunction(() => typeof SY !== 'undefined' && SY.uid && typeof cur === 'function' && window.OXQ); await ready(); };

  // 1. עריכה לכל מוצר בנפרד (עם רשת)
  await goV('ox'); await waitFor(() => has(/#9/)); await goV('oxOrd', 'o1'); await waitFor(() => has(/כוסות/));
  const b1 = await pg.evaluate(() => ({ e: document.querySelectorAll('[data-a=oxEd1]').length, old: document.querySelectorAll('[data-a=oxEdit]').length, add: document.querySelectorAll('[data-a=oxEdNew]').length }));
  check('1 כפתור "עריכה" בכל מוצר, אין כפתור אחד לכולם, ויש "הוספת מוצר"', b1.e === 2 && b1.old === 0 && b1.add === 1, b1); await shot('1-card');
  await click('[data-a=oxEd1][data-n="1"]'); const d1 = await pg.evaluate(() => document.getElementById('dlg').innerText); await shot('2-edit');
  check('1א החלון נפתח רק על המוצר שנבחר', /צלחות/.test(d1) && !/כוסות/.test(d1), d1); await pg.evaluate(() => closeDlg());
  await edit(1, { q: '4', p: '9' }); await waitFor(() => DB.ord.o1.total === 56);
  check('1ב השמירה משנה רק את המוצר הזה, עם גרסת ההזמנה (ver)', JSON.stringify(DB.ord.o1.items.map((i) => [i.pid, i.qty, i.price])) === '[["pA",2,10],["pB",4,9]]' && CALLS[0][1].ver === 100, DB.ord.o1.items);
  await waitFor(() => has(/4 × ₪?\s?9|4 ×/)); await click('[data-a=oxEdNew]'); await pg.fill('#dlg input[data-i=oxEdQ]', 'מפ'); await click('[data-a=oxEdAdd]'); await click('#dlg form button'); await waitFor(() => DB.ord.o1.items.length === 3);
  check('1ג הוספת מוצר', DB.ord.o1.items.length === 3 && DB.ord.o1.items[2].pid === 'pC', DB.ord.o1.items);
  await waitFor(() => pg.evaluate(() => document.querySelectorAll('[data-a=oxEd1]').length === 3)); await click('[data-a=oxEd1][data-n="2"]'); await click('[data-a=oxEd1X]'); await click('#dlg [data-a=yes]'); await waitFor(() => DB.ord.o1.items.length === 2);
  check('1ד הסרת מוצר', DB.ord.o1.items.length === 2, DB.ord.o1.items);
  await sleep(600);

  // 2. התקלה מהצילום: האפליקציה עלתה בלי חיבור, ואז החיבור חזר – העותק השמור לא נשאר תקוע
  await sleep(500); await net(false); await reload(); await goV('oxOrd', 'o1'); await waitFor(() => has(/כוסות/)); await sleep(800);
  const s2 = await pg.evaluate(() => ({ sc: window.__ox.sc, off: window.__ox.off }));
  CALLS.length = 0; await click('[data-a=oxEd1]'); const o2 = await pg.evaluate(() => document.getElementById('dlg').open); await pg.evaluate(() => closeDlg());
  check('2 בלי חיבור, מהעותק השמור: "עריכה" נפתחת מיד', s2.sc === 1 && o2, { s2, o2 });
  await pg.evaluate(() => ACT.oxPay(document.querySelector('[data-a=oxPay]') || { dataset: { id: 'o1' } })); const t2 = await toasts();
  check('2א תשלום בקישור בלי חיבור – הודעה ברורה ולא "מעדכן מהשרת"', /רק עם אינטרנט/.test(t2) && !(await pg.evaluate(() => document.getElementById('dlg').open)), t2);
  await net(true); const f2 = await waitFor(() => pg.evaluate(() => !window.__ox.sc), 6000);
  check('2ב החיבור חזר – ההזמנות מתרעננות לבד בלי לצאת מהמסך', f2);

  // 3. בלי חיבור: עריכה, סטטוס וליקוט נשמרים, נראים מיד, שורדים סגירה, ונשלחים לבד
  await net(false); CALLS.length = 0; await goV('oxOrd', 'o1'); await edit(0, { q: '7', p: '10' }); await sleep(300); const m3 = await main(), q3 = await q(); await shot('3-pending');
  check('3 עריכה בלי חיבור: מוצגת מיד ומסומנת "ממתין לשליחה"', /7 ×/.test(m3) && /ממתין לשליחה/.test(m3) && q3.length === 1, { m3: m3.slice(0, 300), q3 });
  await edit(0, { q: '8', p: '10' }); await sleep(200); check('3א עריכה שנייה – אותה פעולה מתעדכנת, לא כפל', (await q()).length === 1 && (await q())[0].d.items[0].qty === 8, await q());
  await goV('oxOrd', 'o2'); await click('[data-a=oxStat][data-s=work]'); await sleep(400); const v3 = await pg.evaluate(() => cur().v);
  check('3ב "בטיפול" בלי חיבור פותח את מסך הליקוט', v3 === 'oxPick', v3);
  await click('[data-a=oxPkAll]'); await click('[data-a=oxPkDone]'); await sleep(400);
  await reload(); await goV('ox'); await waitFor(() => has(/#9/)); await sleep(500); const l3 = await main(); await shot('4-list');
  check('3ג אחרי סגירה ופתיחה בלי חיבור – השינויים עדיין שם', /2 הזמנות ממתינות/.test(l3) && (await q()).length === 3, { l3: l3.slice(0, 300), q: await q() });
  check('3ד עד עכשיו לא נשלח כלום', CALLS.length === 0, names());
  await net(true); await waitFor(async () => (await q()).length === 0, 8000); await sleep(500);
  check('3ה החיבור חזר – הכול נשלח לבד, לפי הסדר', DB.ord.o1.items[0].qty === 8 && DB.ord.o2.status === 'work' && DB.ord.o2.pk && DB.ord.o2.pk.st === 'ok' && names().join() === 'updateOrder,setOrderStatus,orderPick', { c: names(), o2: DB.ord.o2, q: await q() });
  check('3ו הסימון ירד מהמסך', !(await has(/ממתינות? לשליחה/)), (await main()).slice(0, 200));

  // 4. הזמנה חדשה עם לקוח חדש בלי חיבור
  await net(false); CALLS.length = 0; await goV('oxNew'); await sleep(300);
  await pg.evaluate(() => { const D = window.__ox.draft; D.fNew = 'p'; D.fn = 'דוד'; D.ln = 'לוי'; D.phone = '0541112233'; rerender(); }); await click('[data-a=oxfSaveP]'); await sleep(500);
  const c4 = await pg.evaluate(() => ({ id: window.__ox.draft.custId, h: document.getElementById('main').innerText.slice(0, 200) }));
  check('4 לקוח חדש בלי חיבור נבחר להזמנה', /^tmpq/.test(c4.id || '') && /דוד לוי/.test(c4.h), c4);
  await pg.evaluate(() => { ACT.oxAdd({ dataset: { id: 'pC' } }); ACT.oxAdd({ dataset: { id: 'pA' } }); }); await sleep(200);
  await pg.evaluate(() => { const i = document.querySelector('[data-i=oxLn][data-k=price][data-n="1"]'); const D = window.__ox.draft; D.items[1].price = '12'; D.items[1].auto = 0; void i; D.cdOk = 1; return ACT.oxSave(document.createElement('button')); }); await sleep(400);
  const q4 = await q(), co = q4.find((o) => o.n === 'createOrder'); const oid = co && 'o' + co.d.reqId;
  check('4א ההזמנה נשמרה במכשיר; מחיר שלא הוקלד – השרת יקבע, מחיר שהוקלד נשמר', co && co.d.items[0].price === undefined && co.d.items[1].price === 12, q4);
  check('4ב מופיעה ברשימה', await has(/חדשה · דוד לוי/), (await main()).slice(0, 500));
  await goV('oxOrd', oid); await sleep(200); await shot('5-new'); const e4 = await has(/המחיר משוער/); await edit(0, { q: '3', p: '7' }); await sleep(300); const q4b = await q();
  check('4ג עריכת הזמנה שעוד לא נשלחה – נכנסת לאותה הזמנה, והמחיר המשוער לא ננעל', e4 && q4b.length === 2 && q4b[1].d.items[0].qty === 3 && q4b[1].d.items[0].price === undefined, q4b);
  await net(true); await waitFor(async () => (await q()).length === 0, 8000);
  const o4 = DB.ord[oid];
  check('4ד נשלחה פעם אחת, מקושרת ללקוח החדש, במחיר השרת', o4 && o4.custId === 'cNew' && o4.items[0].price === 5 && o4.items[1].price === 12 && names().filter((n) => n === 'createOrder').length === 1, { o4, c: names() });
  await sleep(700); check('4ה המסך מציג את ההזמנה עם מספר', await pg.evaluate((id) => { NAV = [{ v: 'home' }]; go('oxOrd', id); return document.body.innerText.includes('הזמנה #21'); }, oid));

  // 5. מישהו אחר שינה את ההזמנה בזמן שהיינו בלי חיבור – לא דורסים
  await net(false); await goV('oxOrd', 'o1'); await edit(0, { q: '1', p: '10' }); await sleep(200);
  DB.ord.o1.items[1].qty = 99; DB.ord.o1.upd = ++CLK; tot(DB.ord.o1); await net(true); await waitFor(async () => (await q()).some((o) => o.conf), 8000); await sleep(600);
  check('5 התנגשות: לא נדרס, ומוצגת בחירה', DB.ord.o1.items[1].qty === 99 && DB.ord.o1.items[0].qty === 8 && await has(/ההזמנה השתנתה בינתיים/), { i: DB.ord.o1.items, q: await q() }); await shot('6-conflict');
  await click('[data-a=oxqDrop]'); await click('#dlg [data-a=yes]'); await sleep(300);
  check('5א ביטול השינוי שלי – מוצג מה שבשרת', (await q()).length === 0 && await has(/99 ×/), (await main()).slice(0, 400));
  // רק הסטטוס השתנה אצל אחר – העריכה נשלחת
  await net(false); await edit(0, { q: '6', p: '10' }); DB.ord.o1.status = 'wait_pay'; DB.ord.o1.upd = ++CLK; await net(true); await waitFor(async () => (await q()).length === 0, 8000);
  check('5ב השתנה רק הסטטוס – העריכה נשלחת בלי לשאול והסטטוס נשאר', DB.ord.o1.items[0].qty === 6 && DB.ord.o1.status === 'wait_pay', DB.ord.o1);

  // 6. התשובה אבדה אחרי שהשרת ביצע – בלי התנגשות מדומה ובלי כפל
  await sleep(700); await goV('oxOrd', 'o1'); await sleep(200); CALLS.length = 0; LOST = true; await edit(0, { q: '5', p: '10' }); await waitFor(async () => DB.ord.o1.items[0].qty === 5 && (await q()).length === 0, 8000);
  check('6 תשובה שאבדה: נשלח פעם אחת, אין שינוי תקוע', DB.ord.o1.items[0].qty === 5 && names().filter((n) => n === 'updateOrder').length === 1 && (await q()).length === 0, { c: names(), q: await q() });

  // 7. השרת דוחה (מחיר מתחת למינימום) – ההודעה מוצגת, ואפשר לתקן
  await sleep(700); await net(false); await goV('oxOrd', 'o1'); await edit(0, { q: '5', p: '1' }); WHY.updateOrder = 'המחיר מתחת למינימום'; await net(true); await waitFor(async () => (await q()).some((o) => o.fail), 8000); await sleep(500);
  check('7 דחייה מהשרת: הסיבה בכרטיס ההזמנה', await has(/המחיר מתחת למינימום/), await q());
  delete WHY.updateOrder; await click('[data-a=oxqGo]'); await waitFor(async () => (await q()).length === 0, 6000); check('7א "נסה שוב" שולח', DB.ord.o1.items[0].price === 1, DB.ord.o1.items);

  // 9. 22.12.2026: ביטול, חשבונית, "טופל" ללקוח עסקי והסתרת מוצר – בלי חיבור
  const od = (no, x) => Object.assign({ no, status: 'new', total: 11.8, gross: 11.8, net: 10, vat: 1.8, vm: 'inc', vr: 18, at: H.T0 - 5e5, upd: 100, br: '_', cust: { name: 'לקוח ' + no, phone: '0501234599' }, items: [it('pB', 'צלחות', 1, 11.8)] }, x);
  Object.assign(DB.ord, { x1: od(41), x2: od(42, { status: 'wait_pay', shp: { at: 1 }, custId: 'c1' }), x3: od(43, { status: 'work', vm: 'ex', custId: 'c1', total: 10, items: [it('pB', 'צלחות', 1, 10)], pk: { st: 'ok', l: [{ i: 0, ok: true }], at: 1 } }), x4: od(44, { status: 'work', vm: 'ex', custId: 'c1', total: 10, items: [it('pB', 'צלחות', 1, 10)], pk: { st: 'ok', l: [{ i: 0, ok: true }], at: 1 } }), x5: od(45), x6: od(46) });
  DB.arcfg = { main: { on: true } }; DB.prod.pB.price = 10; await sleep(600); await reload(); await goV('ox'); await waitFor(() => has(/#41/), 8000); await goV('oxOrd', 'x2'); await waitFor(() => has(/הפק חשבונית/)); await sleep(500);
  await net(false); await reload(); await goV('ox'); await waitFor(() => has(/#41/), 8000); CALLS.length = 0;
  const cancel = async (id) => { await goV('oxOrd', id); await sleep(250); await pg.evaluate((id) => { const b = document.createElement('button'); b.dataset.id = id; ACT.oxCancel(b); const F = document.querySelector('#dlg form[data-f=oxWhy]'); F.elements.r.value = 'הלקוח התחרט'; FRM.oxWhy(F); }, id); await sleep(400); };
  await cancel('x1'); check('9 ביטול הזמנה בלי חיבור נשמר ומוצג', (await q()).some((o) => o.n === 'cancelOrder') && await has(/ביטול ההזמנה/), [await q(), await toasts(), (await main()).slice(0, 300)]);
  await cancel('x5'); await cancel('x6');
  await goV('oxOrd', 'x2'); await waitFor(() => has(/הפק חשבונית/)); await click('[data-a=arIss]'); await sleep(200); await pg.evaluate(() => FRM.arIssF(document.querySelector('#dlg form[data-f=arIssF]'))); await sleep(500); await goV('oxOrd', 'x2'); await sleep(400);
  check('9א הפקת חשבונית בלי חיבור: ממתינה, בלי מספר, בלי אפשרות להפיק פעמיים', (await q()).filter((o) => o.n === 'arIssue').length === 1 && await has(/ההפקה ממתינה לחיבור/) && !(await has(/הפק חשבונית/)), [await q(), (await main()).slice(0, 900)]); await shot('9-inv');
  for (const id of ['x3', 'x4']) { await goV('oxInvPv', id); await sleep(400); if (id === 'x3') { check('9ב "טופל" ללקוח עסקי בלי חיבור: אפשר לשמור את ההפקה, עם הסכום', await has(/להפיק כשיהיה אינטרנט/) && await has(/11\.80/), (await main()).slice(0, 400)); await shot('10-fin'); } await click('[data-a=oxPvLater]'); await sleep(300); }
  await goV('oxStock'); await sleep(400); await click('#oxpl [data-a=oxHide][data-id=pA]'); await sleep(200); await pg.evaluate(() => { [...document.querySelectorAll('#dlg button')].find((b) => /כן, הסתר/.test(b.innerText)).click(); }); await sleep(400);
  check('9ג הסתרת מוצר בלי חיבור: יצא מהמלאי', !(await pg.evaluate(() => document.querySelector('#oxpl').innerText.includes('כוסות'))) && await has(/שינוי אחד במלאי ממתין/), (await main()).slice(0, 500)); check('9ד לא נשלח', !CALLS.length, names());
  await reload(); await goV('oxStock'); await sleep(900); check('9ה נשאר אחרי סגירה ופתיחה', (await q()).length === 7 && !(await pg.evaluate(() => (document.querySelector('#oxpl') || { innerText: '' }).innerText.includes('כוסות'))), [await q(), (await main()).slice(0, 300)]);
  // בינתיים: המחיר של pA השתנה; x4 יוצאת בסכום אחר; x5 כבר נשלחה
  DB.prod.pA.price = 12; DB.ord.x5.status = 'out'; DB.ord.x5.upd = ++CLK; const hold = DB.ord.x4; const g4 = hold.gross; void g4; await net(true); PVX = 0;
  await waitFor(async () => (await q()).filter((o) => !o.conf && !o.fail).length === 0, 12000); await sleep(600);
  check('9ו נשלחו: בוטלה, חשבונית אחת לכל הזמנה, והמוצר הוסתר במחיר העדכני', DB.ord.x1.status === 'cancel' && DB.ord.x6.status === 'cancel' && DB.ord.x2.inv && DB.ord.x3.inv && DB.ord.x3.status === 'out' && DB.prod.pA.on === false && DB.prod.pA.price === 12 && names().filter((n) => n === 'arIssue').length === 1, [names(), await q(), DB.prod.pA]);
  check('9ז הזמנה שהסטטוס שלה השתנה בינתיים לא בוטלה, ומחכה להחלטה', DB.ord.x5.status === 'out' && (await q()).some((o) => o.n === 'cancelOrder' && o.conf), await q());
  await goV('oxOrd', 'x5'); await sleep(300); await click('[data-a=oxqDrop]'); await click('#dlg [data-a=yes]'); await sleep(300);
  // הסכום יוצא שונה – לא מופקת בלי אישור
  DB.ord.x7 = od(47, { status: 'work', vm: 'ex', custId: 'c1', total: 10, items: [it('pB', 'צלחות', 1, 10)], pk: { st: 'ok', l: [{ i: 0, ok: true }], at: 1 } }); await pg.evaluate(() => window.__oxLoad(true)); await sleep(500); await net(false); await goV('oxInvPv', 'x7'); await sleep(400); await click('[data-a=oxPvLater]'); PVX = 5; await net(true); await waitFor(async () => (await q()).some((o) => o.conf), 8000); await goV('oxOrd', 'x7'); await sleep(400);
  check('9ח סכום שונה ממה שהעובד ראה: לא הופקה, ויש כפתור "להפיק בכל זאת"', !DB.ord.x7.inv && await has(/סכום החשבונית יוצא/) && await has(/להפיק בכל זאת/), [await q(), (await main()).slice(0, 500)]); await shot('11-conf');
  await click('[data-a=oxqGo]'); await waitFor(async () => (await q()).length === 0, 8000); check('9ט אחרי אישור – הופקה', !!DB.ord.x7.inv, await q());
  check('8 אין שגיאות JS', pg.__errors.length === 0, pg.__errors);
  await browser.close(); console.log(fail ? fail + ' בדיקות נכשלו' : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
