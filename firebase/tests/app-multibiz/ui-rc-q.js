'use strict';
// 23.12.2026: קבלה, זיכוי ו"סמן שולם" בלי אינטרנט (www/rc-q.js, ox-offline.js, ar-inv.js). רשת ושרת מדומים (עם מצב), בלי אמולטור.
// שימוש: node ui-rc-q.js <www-dir> [תיקייה לצילומי מסך]
const H = require('./harness');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined && !ok ? ' | ' + JSON.stringify(info).slice(0, 700) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = (v) => v === null ? { nullValue: null } : typeof v === 'string' ? { stringValue: v } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }) : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: encF(v) } };
const encF = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, enc(v)]));
const DOCS = 'projects/demo-largpeami/databases/(default)/documents/b/acme/';
const docOf = (n, f) => ({ name: DOCS + n, fields: encF(f), createTime: 'x', updateTime: 'x' });
let INV = 100, PVX = 0; let OFF = false, LOST = false, SEQ = 20, CLK = 5000; const CALLS = [], WHY = {};
const it = (pid, n, qty, price) => ({ pid, n, qty, price });

const L2 = () => [{ n: 'עוגה', q: 1, p: 10, pid: 'pA' }, { n: 'כוס', q: 10, p: 5, pid: 'pB' }];
const inv = (no, x) => Object.assign({ t: 'inv', ser: 'O', no, d: '2026-11-0' + (no % 9 + 1), due: '2026-12-01', cust: 'c1', custSnap: { name: 'רות כהן' }, lines: L2(), vm: 'inc', rate: 18, net: 5085, vat: 915, gross: 6000, open: 6000, st: 'open', br: '_', ord: [], at: H.T0 - 1e6 + no, upd: 1 }, x);
const od = (no, x) => Object.assign({ no, status: 'new', total: 60, gross: 60, net: 50.85, vat: 9.15, vm: 'inc', vr: 18, at: H.T0 - 5e5, upd: 100, br: '_', cust: { name: 'לקוח ' + no, phone: '0501234599' }, items: [it('pA', 'עוגה', 1, 10), it('pB', 'כוס', 10, 5)] }, x);
const DB = {
  ord: { o1: od(1), o2: od(2), o3: od(3, { status: 'wait_pay', shp: { at: 1 }, custId: 'c1', inv: { id: 'inv3', no: 3, t: 'inv', draft: false } }) },
  prod: { pA: { name: 'עוגה', price: 10, on: true, q: { _: 50 } }, pB: { name: 'כוס', price: 5, on: true, q: { _: 50 } } },
  cust: { c1: { name: 'רות כהן', fn: 'רות', ln: 'כהן', phone: '0529876543', ar: { bal: 18000, open: 18000, cr: 0 } }, c2: { name: 'דן לוי', phone: '0529876544', ar: { bal: 6000 } } },
  ordcfg: { main: { vat: 18, pay: { mode: 'phone' } } }, arcfg: { main: { on: true } }, aralloc: {},
  ardoc: { inv1: inv(1), inv2: inv(2), inv3: inv(3, { ord: ['o3'] }), inv4: inv(4, { cust: 'c2', custSnap: { name: 'דן לוי' } }), inv5: inv(5, { cust: 'c2', custSnap: { name: 'דן לוי' }, open: 0, st: 'paid' }) },
};
const err = (reason, message) => ({ st: 400, b: { error: { status: 'FAILED_PRECONDITION', message, details: { reason } } } });
const REQ = {}, PF = {}; let NO = 500;
const mk = (d, x) => { const id = x.t + (++NO); DB.ardoc[id] = Object.assign({ no: NO, ser: 'O', d: '2026-12-23', at: H.T0 + NO, open: 0, req: d.reqId, lines: [], vm: 'inc', rate: 0, net: 0, vat: 0 }, x); return id; };
function server(fn, d) {
  const res = (r) => ({ b: { result: r } });
  if (fn === 'getCosts') return res({ cost: {} });
  if (fn === 'arProof') { const id = d.id || 'pf' + (Object.keys(PF).length + 1) + 'aaaaaaaa'; PF[id] = (PF[id] || '') + d.data; return res({ ok: true, id, k: d.k, np: d.np, done: d.k === d.np - 1 }); }
  if (fn === 'arReceipt') { if (REQ[d.reqId]) return res(Object.assign({ dup: true }, REQ[d.reqId])); if (OWN === 'w' && !d.proofId) return err('need-proof', 'חסרה אסמכתא');
    for (const a of d.alloc || []) if (Math.round(a.amt * 100) > DB.ardoc[a.inv].open) return err('bad-alloc', `לחשבונית ${DB.ardoc[a.inv].no} נשארו לתשלום ₪${DB.ardoc[a.inv].open / 100}`);
    let left = Math.round(d.amt * 100); const A = d.alloc || Object.keys(DB.ardoc).filter((k) => DB.ardoc[k].cust === d.cust && DB.ardoc[k].t === 'inv').map((k) => ({ inv: k, amt: DB.ardoc[k].open / 100 }));
    for (const a of A) { const v = Math.min(left, Math.round(a.amt * 100)); DB.ardoc[a.inv].open -= v; left -= v; }
    const id = mk(d, { t: 'rc', cust: d.cust, gross: Math.round(d.amt * 100), open: left, pay: { m: d.method } }); return res(REQ[d.reqId] = { id, no: NO, draft: false, gross: Math.round(d.amt * 100), left }); }
  if (fn === 'arCredit') { if (REQ[d.reqId]) return res(Object.assign({ dup: true }, REQ[d.reqId])); const v = DB.ardoc[d.inv], g = d.mode === 'amt' ? Math.round(d.amt * 100) : d.lines.reduce((s, l) => s + l.q * v.lines[l.i].p * 100, 0);
    const back = g - v.open; if (d.refund && back <= 0) return err('nothing-paid', 'החשבונית לא שולמה – אין כסף להחזיר'); v.open = Math.max(0, v.open - g);
    const id = mk(d, { t: 'cr', cust: v.cust, gross: g, ref: d.inv, ...(d.lines ? { li: d.lines } : {}), ...(d.refund ? { rf: { m: d.refund.m, amt: back } } : {}) }); return res(REQ[d.reqId] = { id, no: NO, draft: false, gross: g, left: 0, rs: !!d.restock }); }
  if (fn === 'markOrderPaid') { const o = DB.ord[d.id]; if (['paid', 'out', 'done'].includes(o.status)) return res({ ok: true, dup: true }); if (OWN === 'w' && o.inv && !d.proofId) return err('need-proof', 'חסרה אסמכתא'); o.paid = { method: d.method, at: 1, amt: o.gross, ...(d.conf ? { conf: d.conf } : {}) }; o.status = o.shp ? 'done' : 'paid'; o.upd = ++CLK; const t = o.inv ? 'rc' : 'ir'; const id = mk(d, { t, gross: o.gross * 100, cust: o.custId || '' }); if (!o.inv) o.inv = { id, no: NO, t: 'ir', draft: false }; else DB.ardoc[o.inv.id].open = 0; return res({ ok: true, ar: { t, id, no: NO } }); }
  return null;
}
let OWN = 'm';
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
    if (R === ':runQuery') { const sq = JSON.parse(body).structuredQuery, c = sq.from[0].collectionId, w = sq.where && sq.where.fieldFilter; if (!DB[c]) return route.fallback(); const F = (x) => !w || !['ardoc', 'aralloc'].includes(c) || (w.op === 'EQUAL' ? x[w.field.fieldPath] === w.value.stringValue : x[w.field.fieldPath] > 0); return ok(Object.keys(DB[c]).filter((id) => F(DB[c][id])).map((id) => ({ document: docOf(c + '/' + id, DB[c][id]), readTime: 'x' }))); }
    const s = R.split('/').filter(Boolean); if (req.method() === 'GET' && s.length === 2 && DB[s[0]] && DB[s[0]][s[1]]) return ok(docOf(s[0] + '/' + s[1], DB[s[0]][s[1]]));
    return route.fallback();
  });
}
const waitFor = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { if (await fn()) return true; await sleep(50); } return false; };
const JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==';

(async () => {
  const [www, shots] = process.argv.slice(2); const browser = await H.launch(); const ERR = [];
  const cfg = { mode: 'new', users: { ma: 'acme', wo: 'acme' }, biz: { acme: { dataRoot: 'b', features: { orders: true } } }, admins: { 'b/acme/|ma': 1 }, staff: { 'b/acme/|wo': 1 } };
  const start = async (u) => { OWN = u === 'ma' ? 'm' : 'w'; const x = await H.newPage(browser, www, cfg, [], 'rcq-' + u); const pg = x.page; pg.on('pageerror', (e) => ERR.push(u + ': ' + e.message)); await pg.setViewportSize({ width: 412, height: 900 }); await mock(x.ctx); await H.login(pg, u + '@x.co');
    const T = { x, pg };
    T.ready = () => pg.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && typeof ACT.startBlank === 'function') ACT.startBlank(); if ($('#dlg').open) closeDlg(); }); await T.ready();
    T.main = () => pg.evaluate(() => document.getElementById('main').innerText.replace(/[\u200e\u200f]/g, '')); T.has = async (re) => re.test(await T.main()); T.dlg = () => pg.evaluate(() => $('#dlg').open ? $('#dlg').innerText.replace(/[\u200e\u200f]/g, '') : '');
    T.goV = (v, a) => pg.evaluate(([v, a]) => { if ($('#dlg').open) closeDlg(); NAV = [{ v: 'home' }, { v: 'ox' }]; go(v, a); }, [v, a]);
    T.click = (s) => pg.evaluate((s) => { const b = document.querySelector(s); if (b) b.click(); return !!b; }, s);
    T.q = () => pg.evaluate(() => RCQ.all()); T.oq = () => pg.evaluate(() => OXQ.q().L);
    T.net = async (on) => { OFF = !on; await x.ctx.setOffline(!on); }; T.shot = (n) => shots ? pg.screenshot({ path: shots + '/' + u + '-' + n + '.png' }) : null;
    T.reload = async () => { await pg.reload(); await pg.waitForFunction(() => typeof SY !== 'undefined' && SY.uid && typeof cur === 'function' && window.RCQ && window.OXQ); await T.ready(); };
    T.sub = (f) => pg.evaluate((f) => { const F = document.querySelector('#dlg form[data-f=' + f + ']'); F.querySelector('button:not([type])').disabled = false; return FRM[f](F); }, f);
    T.set = (o) => pg.evaluate((o) => { const F = document.querySelector('#dlg form'); Object.entries(o).forEach(([k, v]) => { const e = F.elements[k]; if (e && e.type === 'checkbox') e.checked = v; else if (e) e.value = v; }); if (F.onchange) F.onchange(); }, o);
    T.pic = () => pg.evaluate(async (d) => { const b = await (await fetch(d)).blob(), t = new DataTransfer(); t.items.add(new File([b], 'a.jpg', { type: 'image/jpeg' })); document.querySelector('#dlg [name=pf]').files = t.files; }, JPG).catch(() => pg.evaluate((d) => { const s = atob(d.split(',')[1]), a = Uint8Array.from(s, (c) => c.charCodeAt(0)), t = new DataTransfer(); t.items.add(new File([a], 'a.jpg', { type: 'image/jpeg' })); document.querySelector('#dlg [name=pf]').files = t.files; }, JPG));
    return T; };
  const names = () => CALLS.map((c) => c[0]), cnt = (n) => names().filter((x) => x === n).length;

  // ---------- מנהל ----------
  let T = await start('ma'); await T.goV('ox'); await waitFor(() => T.has(/#1/)); await T.goV('oxOrd', 'o1'); await sleep(700); await T.pg.evaluate(() => RCQ.pool(1)); await T.pg.evaluate(() => window.__ocLoad && window.__ocLoad(true)); await sleep(800);
  await T.net(false); await T.reload(); await T.goV('ox'); await waitFor(() => T.has(/#1/), 8000); CALLS.length = 0;
  await T.goV('ocCard', 'c1'); await waitFor(() => T.has(/חשבוניות וקבלות/), 8000); await waitFor(() => T.has(/חשבונית מס #2/), 5000);
  check('1 כרטיס לקוח בלי חיבור (גם אחרי סגירה ופתיחה): יתרה וחשבוניות מהעותק השמור', await T.has(/180\.00/) && await T.has(/חשבונית מס #1/) && await T.has(/לפי מה ששמור במכשיר/), (await T.main()).slice(0, 900)); await T.shot('1-card');
  await T.click('[data-a=arRc]'); await waitFor(async () => /רישום תשלום/.test(await T.dlg())); check('2 חלון קבלה: מוסבר שתופק כשיהיה חיבור, ומוצגות החשבוניות הפתוחות', /תישמר במכשיר ותופק לבד/.test(await T.dlg()) && /פתוח ₪?\s?60/.test(await T.dlg()), await T.dlg()); await T.shot('2-rc');
  await T.set({ amt: '60', method: 'cash', i_inv1: true }); await T.sub('arRcF'); await sleep(400);
  check('3 הקבלה נשמרה ומוצגת בכרטיס הלקוח, ולא נשלחה', (await T.q()).length === 1 && await T.has(/קבלות וזיכויים שממתינים/) && !CALLS.length, [await T.q(), await T.dlg()]); await T.shot('3-wait');
  await T.click('[data-a=arRc]'); await waitFor(async () => /רישום תשלום/.test(await T.dlg())); const d2 = await T.dlg(); check('4 קבלה נוספת: רואים שכבר ממתינה אחת, והחשבונית שלה לא מוצעת שוב', /כבר ממתינה קבלה/.test(d2) && !/#1 ·/.test(d2) && /#2 ·/.test(d2), d2);
  await T.set({ amt: '60', method: 'transfer', i_inv2: true }); await T.pic(); await T.sub('arRcF'); await sleep(500);
  // זיכוי לפי פריטים עם החזר (inv5 שולמה), וזיכוי שהמצב שלו ישתנה (inv4)
  const credit = async (id, back) => { await T.pg.evaluate((id) => ACT.arCr({ dataset: { id } }), id); await waitFor(async () => /זיכוי ל/.test(await T.dlg())); await T.click('#dlg [data-a=arCrP][data-i="0"]'); if (back) await T.pg.evaluate(() => { document.querySelector('#dlg [name=rk][value=back]').checked = true; document.querySelector('#dlg [name=rm]').value = 'cash'; document.querySelector('#dlg form').onchange(); }); await T.set({ why: 'נשבר' }); };
  await T.goV('ocCard', 'c2'); await waitFor(() => T.has(/חשבונית מס #5/)); await credit('inv5', true); const d5 = await T.dlg(); check('5 זיכוי בלי חיבור: פריטים, סכום והחזר כסף מהעותק השמור', /יופק לבד כשהחיבור יחזור/.test(d5) && /יוחזר ללקוח/.test(d5) && /10\.00/.test(d5), d5); await T.shot('4-cr'); await T.sub('arCrF'); await sleep(400);
  check('6 הזיכוי נשמר, ואי אפשר להכניס זיכוי שני לאותה חשבונית', (await T.q()).length === 3 && await T.pg.evaluate(async () => { await ACT.arCr({ dataset: { id: 'inv5' } }); return !document.querySelector('#dlg').open; }), await T.q());
  // סמן שולם – לקוח פרטי, בלי חיבור; o2 – הסכום ישתנה בינתיים
  for (const id of ['o1', 'o2']) { await T.goV('oxOrd', id); await sleep(300); await T.click('[data-a=oxPaid]'); await sleep(200); await T.set({ method: 'cash' }); await T.sub('oxPaidF'); await sleep(400); }
  check('7 "סמן שולם" בלי חיבור: ההזמנה מוצגת כשולמה, ממתינה לשליחה, בלי כפתור "הפק חשבונית"', await T.has(/שולם ₪?\s?60/) && await T.has(/סימון שולם/) && await T.has(/התשלום ממתין לחיבור/) && !(await T.has(/הפק חשבונית/)), (await T.main()).slice(0, 900)); await T.shot('5-paid');
  check('8 שום דבר לא נשלח עדיין', !CALLS.length, names());
  await T.reload(); await T.goV('ox'); await waitFor(() => T.has(/קבלות וזיכויים/), 8000); check('9 נשאר אחרי סגירה ופתיחה', (await T.q()).length === 3 && (await T.oq()).length === 2, await T.q()); await T.shot('6-list');
  // בינתיים: מישהו אחר סגר את inv2; הסכום של o2 השתנה; התשובה של השליחה הראשונה תאבד
  DB.ardoc.inv2.open = 0; DB.ord.o2.gross = DB.ord.o2.total = 70; DB.ord.o2.upd = ++CLK; LOST = true; await T.net(true);
  await waitFor(async () => (await T.q()).every((x) => x.err) && (await T.oq()).every((x) => x.conf), 45000); await sleep(500);
  const RC = Object.values(DB.ardoc).filter((x) => x.t === 'rc'); check('10 הקבלה הראשונה הופקה פעם אחת, גם כשתשובה של השרת אבדה', RC.length === 1 && DB.ardoc.inv1.open === 0, [RC, names(), await T.q()]);
  const CR = Object.values(DB.ardoc).filter((x) => x.t === 'cr'); check('11 הזיכוי הופק פעם אחת, עם החזר המזומן', CR.length === 1 && CR[0].rf && CR[0].rf.amt === 1000, CR);
  check('12 הזמנה פרטית שולמה והופקה חשבונית מס קבלה אחת', DB.ord.o1.status === 'paid' && Object.values(DB.ardoc).filter((x) => x.t === 'ir').length === 1, [DB.ord.o1, names()]);
  check('13 סכום הזמנה שהשתנה: התשלום לא נרשם ומחכה להחלטה', DB.ord.o2.status === 'new' && (await T.oq()).some((x) => x.conf), await T.oq());
  const w = await T.q(); check('14 חשבונית שכבר נסגרה: הקבלה לא הופקה ומחכה להחלטה, עם סיבה', w.length === 1 && w[0].fx === 'free', w);
  await T.goV('ocCard', 'c1'); await waitFor(() => T.has(/צריך החלטה/)); await T.shot('7-conf'); const np = Object.keys(PF).length; await T.click('[data-a=rcqFree]'); await waitFor(async () => !(await T.q()).length, 8000);
  check('15 "להפיק בלי לבחור חשבוניות": הופקה, והאסמכתא לא הועלתה פעמיים', Object.values(DB.ardoc).filter((x) => x.t === 'rc').length === 2 && Object.keys(PF).length === np && np === 1, [np, await T.q()]);
  await T.goV('oxOrd', 'o2'); await sleep(400); check('16 בהזמנה: "צריך אישור לתשלום"', await T.has(/צריך אישור לתשלום/), (await T.main()).slice(0, 300)); await T.click('[data-a=oxqGo]'); await waitFor(async () => !(await T.oq()).length, 8000); check('16א אחרי אישור – נרשם', DB.ord.o2.status === 'paid', DB.ord.o2);
  // החזר כסף כשמצב התשלום השתנה
  DB.ardoc.inv6 = inv(6, { cust: 'c2', custSnap: { name: 'דן לוי' }, open: 0, st: 'paid' }); await T.pg.evaluate(() => RCQ.pool(1)); await sleep(300); await T.net(false); await credit('inv6', true); await T.sub('arCrF'); await sleep(300); DB.ardoc.inv6.open = 500; await T.net(true); await waitFor(async () => (await T.q()).some((x) => x.err), 20000);
  check('17 החזר כסף כשמצב החשבונית השתנה: שואלים לפני ההפקה', (await T.q())[0].fx === 'go' && !Object.values(DB.ardoc).some((x) => x.ref === 'inv6'), await T.q()); await T.goV('ox'); await sleep(400); await T.click('[data-a=rcqRe]'); await waitFor(async () => !(await T.q()).length, 8000); check('17א "להפיק בכל זאת" – הופק', Object.values(DB.ardoc).filter((x) => x.ref === 'inv6').length === 1);
  await T.x.ctx.close();

  // ---------- עובד: סמן שולם על חשבונית פתוחה, עם אסמכתא ----------
  T = await start('wo'); await T.goV('ox'); await waitFor(() => T.has(/#3/)); await T.goV('oxOrd', 'o3'); await sleep(700); await T.net(false); await T.reload(); await T.goV('oxOrd', 'o3'); await waitFor(() => T.has(/#3/), 8000); await sleep(500); CALLS.length = 0; const p0 = Object.keys(PF).length;
  await T.click('[data-a=oxPaid]'); await waitFor(async () => /צילום אסמכתא/.test(await T.dlg())); await T.set({ method: 'cash' }); await T.sub('arPaidF'); check('18 עובד בלי צילום – לא נשמר', !(await T.oq()).length); await T.pic(); await T.sub('arPaidF'); await sleep(500);
  check('19 עובד: התשלום והצילום נשמרו במכשיר', (await T.oq()).length === 1 && !!(await T.oq())[0].pf && !CALLS.length, [await T.oq(), await T.dlg()]); await T.reload(); await T.net(true); await waitFor(async () => !(await T.oq()).length, 25000);
  check('20 נשלח: אסמכתא אחת, קבלה אחת, ההזמנה הושלמה', DB.ord.o3.status === 'done' && Object.keys(PF).length === p0 + 1 && cnt('markOrderPaid') === 1, [DB.ord.o3, names(), await T.oq()]);
  check('21 אין שגיאות JS', !ERR.length, ERR); await browser.close(); console.log(fail ? fail + ' בדיקות נכשלו' : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
