'use strict';
// עבודה בלי אינטרנט (22.12.2026, lp-send.js): דפי משוב, הוצאות ו"שלח למנהל לטיפול" נשמרים במכשיר, מועברים לאנדרואיד (תוסף מדומה) ונשלחים בלי כפילות.
// שימוש: node ui-lp-send.js <www-dir> [shots-dir]
const H = require('./harness'); const fs = require('fs');
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined && !ok ? ' | ' + JSON.stringify(info).slice(0, 600) : '')); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const BZ0 = ['larg', 'peami'].join('');
async function open(browser, www, native) {
  const cfg = { mode: 'new', biz: { [BZ0]: { dataRoot: 'legacy', features: { feedback: true, tasks: true, scan: true } } }, admins: { '|m': 1 }, staff: { '|w1': 1 } };
  const x = await H.newPage(browser, www, cfg, [], 'w'); const p = x.page; x.off = false; x.W = []; x.f403 = null; await p.setViewportSize({ width: 390, height: 844 });
  await x.ctx.route((u) => ['8080', '5001', '9099'].includes(new URL(u).port), async (r) => { if (x.off) return r.abort('internetdisconnected'); const q = r.request(), u = new URL(q.url());
    if (u.port === '8080' && ['POST', 'PATCH'].includes(q.method()) && !/:runQuery|:batchGet/.test(u.pathname)) { const s = u.pathname.split('/documents')[1] + u.search; if (!/^\/pres\//.test(s)) x.W.push([q.method(), s, q.postData()]); if (x.f403 && x.f403.test(s)) return r.fulfill({ status: 403, contentType: 'application/json', body: '{"error":{"code":403,"message":"PERMISSION_DENIED"}}' }); }
    return r.fallback(); });
  if (native) await p.addInitScript(() => { const K = '__nat', g = () => JSON.parse(sessionStorage.getItem(K) || '{}'), s = (o) => sessionStorage.setItem(K, JSON.stringify(o)); window.__log = [];
    const LS = { begin: async ({ id }) => { const o = g(); o[id] = { id, b: [], st: 'half' }; s(o); }, body: async ({ id, k, body }) => { const o = g(); o[id].b[k] = body; s(o); },
      commit: async (a) => { const o = g(); Object.assign(o[a.id], { uid: a.uid, sig: a.sig, steps: a.steps, refresh: a.refresh, tokenUrl: a.tokenUrl, st: 'wait', msg: '' }); s(o); __log.push(a.id); },
      list: async () => ({ items: Object.values(g()).filter((x) => x.st !== 'half') }), del: async ({ ids }) => { const o = g(); ids.forEach((i) => delete o[i]); s(o); }, clear: async () => s({}), addListener() { } };
    window.__nat = { g, done: (re, msg) => { const o = g(); for (const k in o) if (new RegExp(re).test(k)) { o[k].st = 'done'; o[k].msg = msg || 'id x'; } s(o); } };
    window.__CapN = () => { window.Capacitor = { isNativePlatform: () => true, isPluginAvailable: (n) => n === 'LpSend', Plugins: { LpSend: LS } }; }; });
  await H.login(p, 'w1@x.co'); await sleep(500); if (native) await p.evaluate(() => __CapN());
  x.net = async (on) => { x.off = !on; await x.ctx.setOffline(!on); await sleep(200); };
  x.hide = (h) => p.evaluate((v) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); }, h);
  x.fb = () => p.evaluate(async () => { const c = document.createElement('canvas'); c.width = 60; c.height = 90; c.getContext('2d').fillRect(5, 5, 30, 30); const u = c.toDataURL('image/jpeg'); await fbAddPages([{ u, w: 0 }]); });
  x.ob = () => p.evaluate(async () => { const id = 'w' + uid(); await fput('o' + id, 'data:image/jpeg;base64,' + 'A'.repeat(800000)); obSet(obGet().concat({ id, created: new Date().toISOString(), fileId: 'o' + id, data: { cat: 'c', catName: 'כללי', amt: 50, date: '2026-11-03', note: '' } })); await flush(); return id; });
  x.mq = () => p.evaluate(async () => { usOpen(); US.pg = [{ u: 'data:image/jpeg;base64,AAAA', hi: 'data:image/jpeg;base64,AAAA' }]; await mqSend(); return document.querySelector('#sheet').innerText; });
  x.left = () => p.evaluate(() => [FBL.out.length, obGet().length, LPS.mqN()]);
  x.nat = () => p.evaluate(() => __nat.g());
  return x; }
const cnt = (x, re) => x.W.filter((w) => re.test(w[1])).length;
(async () => {
  const [www, shots] = process.argv.slice(2); if (shots) fs.mkdirSync(shots, { recursive: true }); const br = await H.launch();
  { // א. בלי התוסף (דפדפן / גרסה ישנה): תור במכשיר, נשלח כשהחיבור חוזר
    const x = await open(br, www, 0), p = x.page; await x.net(0); await x.fb(); await x.ob(); const t = await x.mq();
    check('א1 בלי אינטרנט: דף משוב, הוצאה ומסמך למנהל נשמרים במכשיר', JSON.stringify(await x.left()) === '[1,1,1]', await x.left());
    check('א2 הודעה ברורה: נשמר במכשיר', /נשמר במכשיר/.test(t) && /אינטרנט/.test(t), t);
    if (shots) await p.screenshot({ path: shots + '/saved.png' });
    await p.evaluate(() => { ACT.usExit && ACT.usExit(); WS = 'home'; rerender(); }); await sleep(300); check('א3 במסך הבית רואים מה ממתין', /ממתין לשליחה למנהל/.test(await p.innerText('body')));
    if (shots) await p.screenshot({ path: shots + '/home.png' });
    await p.reload(); await sleep(1200); check('א4 נשאר גם אחרי סגירה ופתיחה בלי אינטרנט', JSON.stringify(await x.left()) === '[1,1,1]', await x.left());
    await x.net(1); await sleep(3000); check('א5 החיבור חזר: הכול נשלח לבד', JSON.stringify(await x.left()) === '[0,0,0]', await x.left());
    check('א6 כל דבר נשלח פעם אחת', cnt(x, /^\/fb\//) === 1 && cnt(x, /^\/inbox\?/) === 1 && cnt(x, /^\/mq\?/) === 1 && cnt(x, /^\/mq\/.*\/p\?/) === 1, x.W.map((w) => w[1]));
    check('א7 אין שגיאות JS', !p.__errors.length, p.__errors); await x.ctx.close(); }
  { // ב. עם התוסף
    const x = await open(br, www, 1), p = x.page; await x.net(0); await x.fb(); const ob = await x.ob(); await x.mq(); await sleep(1200); const N = await x.nat(), L = Object.values(N);
    check('ב1 שלושת הפריטים הועברו לאנדרואיד', L.length === 3 && L.every((i) => i.st === 'wait' && i.uid === 'w1' && i.refresh), L.map((i) => i.id));
    const o = N['ob-' + ob] || { steps: [], b: [] }; check('ב2 הוצאה: שני חלקי צילום ואז המסמך, עם זמן שנקבע בשליחה', o.steps.length === 3 && /chunks\?documentId=.*_0$/.test(o.steps[0]) && /^POST\tTO\t.*\/inbox\?/.test(o.steps[2]) && JSON.parse(o.b[2]).fields.t.integerValue === '__LP_NOW__' && JSON.parse(o.b[2]).fields.parts.stringValue === '2', o.steps);
    check('ב2א הבקשות תקינות (JSON) והפרטים זהים לשליחה הרגילה', L.every((i) => i.b.every((b) => JSON.parse(b).fields)) && JSON.parse(JSON.parse(o.b[2]).fields.data.stringValue).amt === 50);
    const f = L.find((i) => /^fb-/.test(i.id)); check('ב3 דף משוב: תמונה באיכות גבוהה ואז הדף, כולל מספר החלקים', f && f.steps.length === 2 && JSON.parse(JSON.parse(f.b[1]).fields.data.stringValue).hp === 1, f && f.steps);
    const c0 = await p.evaluate(() => __log.length); await p.evaluate(() => LPS.hand()); check('ב4 לא מועבר פעמיים', (await p.evaluate(() => __log.length)) === c0);
    await x.hide(true); await x.net(1); await sleep(1200); check('ב5 ברקע המסכים לא שולחים (אנדרואיד שולח)', x.W.length === 0, x.W.map((w) => w[1]));
    await p.evaluate(() => __nat.done('.')); await x.hide(false); await sleep(1500);
    check('ב6 מה שאנדרואיד שלח יוצא מהתור ולא נשלח שוב', JSON.stringify(await x.left()) === '[0,0,0]' && x.W.length === 0 && !Object.keys(await x.nat()).length, [await x.left(), x.W.map((w) => w[1])]);
    await x.net(0); await x.fb(); await sleep(400); await x.net(1); await sleep(3500); check('ב7 האפליקציה פתוחה והחיבור חזר: המסך שולח, והעותק באנדרואיד נמחק', cnt(x, /^\/fb\//) === 1 && !Object.keys(await x.nat()).length, [x.W.map((w) => w[1]), await x.nat()]);
    x.W.length = 0; await x.net(0); await x.mq(); await x.net(1); x.f403 = null; await sleep(1200);
    x.f403 = /^\/mq\/.*\/p\?/; let once = 0; const re = { test: (s) => /^\/mq\/.*\/p\?/.test(s) && !once++ }; x.f403 = re; x.W.length = 0; await x.mq(); await sleep(600);
    const M = x.W.filter((w) => /^\/mq\?/.test(w[1])).map((w) => w[1]); check('ב8 השרת סירב לצילום מאוחר: נשלח מחדש במזהה חדש', M.length === 2 && M[0] !== M[1] && (await x.left())[2] === 0, x.W.map((w) => w[1])); x.f403 = null;
    await x.net(0); await x.fb(); await sleep(500); check('ב9 לפני יציאה יש עותק באנדרואיד', Object.keys(await x.nat()).length === 1); await p.evaluate(() => syOut(1)); await sleep(300); check('ב10 יציאה מהחשבון מוחקת אותו', !Object.keys(await x.nat()).length);
    check('ב11 אין שגיאות JS', !p.__errors.length, p.__errors); await x.ctx.close(); }
  await br.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})();
