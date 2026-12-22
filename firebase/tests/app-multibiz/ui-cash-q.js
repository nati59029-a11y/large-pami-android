'use strict';
// סגירת קופה ואישור הפקדה בלי אינטרנט (22.12.2026, cash-q.js): נשמר במכשיר, נשלח פעם אחת עם זמן השליחה, לא דורס הפקדה של אחר. ענן מדומה.
// שימוש: node ui-cash-q.js <www-dir> [shots-dir]
const H = require('./harness'); const fs = require('fs');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined && !ok ? ' | ' + JSON.stringify(info).slice(0, 700) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const S = (v) => ({ stringValue: v }), I = (v) => ({ integerValue: String(v) }), N = (v) => ({ doubleValue: v });
const val = (v) => (v ? (v.stringValue !== undefined ? v.stringValue : v.integerValue !== undefined ? +v.integerValue : v.doubleValue) : undefined);
const T0 = Date.UTC(2026, 10, 3, 9, 0, 0), HR = 3600e3; let NOW = T0; const DB = new Map(); let LOG = [], cut = null; const near = (v) => Math.abs(+val(v) - NOW) < 120000;
const seed = () => { DB.clear(); for (const [i, a] of [['c1', 200], ['c2', 300], ['c3', 150]]) DB.set('/cashout/' + i, { uid: S('w1'), by: S('w1'), t: I(T0 - HR), reg: S('i_nl'), d: S('2026-11-02'), tm: S('10:00'), a: N(a), why: S('הפקדה ' + i), dep: S('1'), src: S(i), zc: S(''), dp: S('') }); };
const hit = (w, f) => !w ? true : w.compositeFilter ? w.compositeFilter.filters.every((x) => hit(x, f)) : w.fieldFilter.op === 'EQUAL' ? val(f[w.fieldFilter.field.fieldPath]) === val(w.fieldFilter.value) : true;
async function open(br, www, uid) {
  const cfg = { mode: 'new', users: { w1: 'biz-o', m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: { cashClose: true, scan: true, tasks: true } } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w1': { perms: { incW: true, expW: true, expR: true } } } };
  const x = await H.newPage(br, www, cfg, [], uid), p = x.page; x.off = false; await p.setViewportSize({ width: 390, height: 844 });
  await x.ctx.route((u) => ['8080', '5001', '9099'].includes(new URL(u).port), async (r) => { if (x.off) return r.abort('internetdisconnected'); const q = r.request(), u = new URL(q.url()), m = q.method(); if (u.port !== '8080') return r.fallback();
    let R = decodeURIComponent(u.pathname.slice(u.pathname.indexOf('/documents') + 10)).replace(/^\/b\/biz-o/, ''); const B = q.postData() ? JSON.parse(q.postData()) : {}; const ok = (o) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) }), er = (c) => r.fulfill({ status: c, contentType: 'application/json', body: JSON.stringify({ error: { code: c, message: 'E' + c } }) }), D = (k) => ({ name: 'x/documents/b/biz-o' + k, fields: DB.get(k), updateTime: 'u' });
    if (R === ':runQuery') { const c = B.structuredQuery.from[0].collectionId; if (c !== 'cashout') return r.fallback(); return ok([...DB.keys()].filter((k) => k.startsWith('/cashout/') && hit(B.structuredQuery.where, DB.get(k))).map((k) => ({ document: D(k) }))); }
    if (R === ':commit') { const W = B.writes.map((w) => ({ w, k: w.update.name.split('/documents')[1].replace(/^\/b\/biz-o/, '') })); LOG.push('commit ' + W.map((x) => x.k).join(','));
      if (cut === 'before') { cut = null; return r.abort('internetdisconnected'); }
      for (const { w, k } of W) { const f = w.update.fields, o = DB.get(k); if (/^\/(closings|deposits)\//.test(k)) { if (o) return er(409); if (!near(f.t)) return er(403); } if (/^\/zlast\//.test(k)) { if (!near(f.t) || (o && val(o.d) + val(o.tm) >= val(f.d) + val(f.tm))) return er(403); } if (/^\/cashout\//.test(k) && (!o || val(o.dp))) return er(403); }
      for (const { w, k } of W) DB.set(k, Object.assign({}, w.updateMask ? DB.get(k) : {}, w.update.fields)); if (cut === 'after') { cut = null; return r.abort('internetdisconnected'); } return ok({ writeResults: [] }); }
    if (!/^\/(closings|deposits|zlast|cashout)\//.test(R)) return r.fallback(); const did = u.searchParams.get('documentId'); if (did != null) R += '/' + did;
    if (m === 'GET') { if (/^\/closings/.test(R) && uid !== 'm') return er(403); return DB.has(R) ? ok(D(R)) : er(404); }
    LOG.push(m + ' ' + R); const pr = R.split('/').slice(0, 3).join('/'); if (/\/p\/\d$/.test(R)) { const c = DB.get(pr); if (!c || NOW - val(c.t) > 900000) return er(403); if (DB.has(R)) return er(409); } DB.set(R, B.fields); return ok(D(R)); });
  await H.login(p, uid + '@x.co'); await sleep(700); x.net = async (on) => { x.off = !on; await x.ctx.setOffline(!on); await sleep(250); }; x.time = async (ms) => { NOW = T0 + ms; await p.clock.setFixedTime(NOW); };
  x.go = async (v) => { await p.evaluate((v) => { NAV = [{ v: 'home' }]; go(v); }, v); await sleep(700); };
  x.zc = (d, no) => p.evaluate(async ([d, no]) => { const c = document.createElement('canvas'); c.width = 60; c.height = 90; const u = c.toDataURL('image/jpeg'); ZC = zcNew(); ZC.z = [u, u, u]; ZC.o = u; ZC.f = zcEmpty(); Object.assign(ZC.f, { d, tm: '22:00', no, cash: '500', total: '500', float: '100', csales: '500', cout: '0', drawer: '600', oTot: '600', oD: d, oTm: '22:05' }); ZC.reg = 'i_nl'; ZC.cnt = { 200: '3' }; ZC.ack = 1; ZC.why = 'בדיקה'; ZC.dw = 'בדיקה'; await FRM.zcSend({}); return document.querySelector('#toast') ? document.querySelector('#toast').innerText : document.body.innerText.slice(0, 0); }, [d, no]);
  x.dp = (ids, a) => p.evaluate(async ([ids, a]) => { const c = document.createElement('canvas'); c.width = 60; c.height = 90; DP = dpNew(); DP.pics = [c.toDataURL('image/jpeg')]; DP.rows = [{ d: '2026-11-03', a: String(a), ai: null }]; ids.forEach((i) => { DP.sel[i] = true; }); await FRM.dpSend(); return CQ.mine().filter((x) => x.k === 'dp').length; }, [ids, a]); return x; }
const keys = (re) => [...DB.keys()].filter((k) => re.test(k));
(async () => {
  const [www, shots] = process.argv.slice(2); if (shots) fs.mkdirSync(shots, { recursive: true }); const br = await H.launch(); seed(); const x = await open(br, www, 'w1'), p = x.page; const n = () => p.evaluate(() => CQ.n());
  await x.go('dp'); check('0 רשימת ההפקדות נטענה', (await p.evaluate(() => dpOpen().length)) === 3); await p.reload(); await sleep(900); await x.net(0); await x.go('dp'); await sleep(500);
  check('1 בלי אינטרנט: בוחרים מהרשימה השמורה', (await p.evaluate(() => dpOpen().length)) === 3 && !(await p.evaluate(() => cashSc(DPQ))));
  check('2 אישור הפקדה נשמר במכשיר', (await x.dp(['c1', 'c2'], 500)) === 1, await p.evaluate(() => [CQ.mine(), document.body.innerText.slice(0, 500)])); await sleep(300);
  check('2א ההוצאות שבו לא מוצעות שוב', (await p.evaluate(() => dpOpen().map((z) => z.id).join())) === 'c3');
  await x.zc('2026-11-03', '71'); check('3 סגירת קופה נשמרה במכשיר', (await n()) === 2, await p.evaluate(() => [CQ.n(), ZC, document.body.innerText.slice(0, 600)]));
  await x.go('zc'); const t = await p.innerText('body'); check('4 רואים מה ממתין', /2 סגירות והפקדות ממתינות לשליחה/.test(t), t.slice(0, 400)); if (shots) await p.screenshot({ path: shots + '/cash.png' });
  await p.reload(); await sleep(1500); check('5 נשאר אחרי סגירה ופתיחה', (await n()) === 2); check('5א דבר לא נשלח', LOG.length === 0, LOG);
  await x.time(5 * HR); await x.net(1); await sleep(4500); check('6 נשלחו לבד אחרי 5 שעות', (await n()) === 0, [await p.evaluate(() => CQ.mine()), LOG]);
  const z = keys(/^\/closings\/[^/]+$/), d = keys(/^\/deposits\/[^/]+$/);
  check('7 סגירה אחת, לאישור המנהל, עם הצילומים ו"הסגירה האחרונה"', z.length === 1 && val(DB.get(z[0]).st) === 'new' && near(DB.get(z[0]).t) && keys(/^\/closings\/.*\/p\//).length === val(DB.get(z[0]).np) && val((DB.get('/zlast/i_nl') || {}).id) === z[0].split('/')[2], [z, LOG]);
  check('8 כתוב למנהל שההשוואה לא נבדקה', /נשלח בלי אינטרנט/.test(val(DB.get(z[0]).data)), DB.get(z[0]));
  check('9 הפקדה אחת, וההוצאות סומנו', d.length === 1 && keys(/^\/deposits\/.*\/p\//).length === 1 && val(DB.get('/cashout/c1').dp) === d[0].split('/')[2], [d, LOG]);
  // התשובה אבדה אחרי שהשרת שמר
  LOG = []; cut = 'after'; await x.zc('2026-11-04', '72'); await sleep(4500); check('10 התשובה אבדה: נשלח בלי כפילות', (await n()) === 0 && keys(/^\/closings\/[^/]+$/).length === 2 && keys(/^\/closings\/.*\/p\//).length === 2, [await p.evaluate(() => CQ.mine()), LOG]);
  // אחר הפקיד קודם
  await x.go('dp'); await sleep(500); await x.net(0); await x.dp(['c3'], 150); DB.get('/cashout/c3').dp = S('other'); await x.net(1); await sleep(3000); await x.go('dp'); const q = await p.innerText('body');
  check('11 הפקדה שההוצאה שלה כבר הופקדה: לא דורסת, ויש הסבר עם "נסה שוב" ו"מחק"', val(DB.get('/cashout/c3').dp) === 'other' && /כבר סומנה בהפקדה אחרת/.test(q) && (await p.locator('[data-a=cqRm]').count()) === 1 && (await n()) === 1, q.slice(0, 500)); if (shots) await p.screenshot({ path: shots + '/err.png' });
  await p.click('[data-a=cqRm]'); await sleep(300); await p.locator('#dlg button', { hasText: 'כן, מחק' }).click(); await sleep(300); check('12 מחיקה מהמכשיר', (await n()) === 0);
  // לאנדרואיד
  await x.net(0); await x.zc('2026-11-05', '73'); const st = await p.evaluate(async () => { const e = LPS.exts.find((z) => z.re.test('cq-x')); const i = e.items()[0]; return (await i.make()).map((s) => [s[0], s[1], s[2].replace(/^.*documents/, ''), s[3].slice(0, 3000)]); });
  check('13 לאנדרואיד: סגירה עם zlast, סגירה בלעדיו, ואז צילומים; זמן נקבע בשליחה', st.length === 3 && st[0][1] === 'TS' && JSON.parse(st[0][3]).writes.length === 2 && JSON.parse(st[1][3]).writes.length === 1 && JSON.parse(st[1][3]).writes[0].update.fields.t.integerValue === '__LP_NOW__' && st[2][1] === '' && /\/p\?documentId=0$/.test(st[2][2]), st.map((s) => s.slice(0, 3)));
  check('14 אין שגיאות JS', !p.__errors.length, p.__errors); await br.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
