'use strict';
// הדפסת דף אכיל – "ממתין לאיסוף" (11.12.2026, בקשת בעל העסק). בדפדפן (360px), עם רשת ועוזר הדפסה מדומים (בלי אמולטור). המחשב = תחנת ההדפסה (מנהל):
//  1. הזמנה מהמייל של גיטי (by 'auto', alb) נתפסת ונשלחת לעוזר; המדפסת מדווחת "חסר נייר" → העבודה נמחקת מתור Windows (cancel) ונשמרת בענן כ-'hold' (holdAt).
//  2. מעל המסך: "הזמנות ממתינות לאיסוף" עם הנושא מהמייל וכפתור "הלקוחה הגיעה – להדפיס".
//  3. לחיצה → hold → new → התחנה מדפיסה שוב; עדיין חסר נייר → לא נשמרת שוב לאיסוף, מוצגת ההוראה הגדולה (גופן 22px ומעלה, בלי גלישה ב-360px).
//  4. הדפסה מהחנות (לא מהמייל) שנתקלת בחסר נייר – נשארת בתור כמו היום (בלי cancel ובלי hold).
//  5. (תיקון בודק) הזמנה מהמייל, והעוזר לא הצליח למחוק מתור Windows – לא נשמרת לאיסוף (נשארת taken, ממתינה לנייר כמו היום).
// שימוש: NODE_PATH=/opt/node-tools/node_modules node ui-edb-pickup.js <www-dir> [<screens-dir>]
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3] || '';
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders'].map((k) => [k, true]));
const cfg = { mode: 'new', users: { m: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 } };
const enc = (o) => { const f = {}; for (const k in o) { const v = o[k]; f[k] = typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }; } return f; };
const decF = (f) => { const o = {}; for (const k in f || {}) { const v = f[k]; o[k] = 'integerValue' in v ? +v.integerValue : 'booleanValue' in v ? v.booleanValue : v.stringValue; } return o; };
const pfx = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
const B = { q: {}, files: {}, printed: [], hj: {}, st: null, cancels: [], paper: true, log: [] };
async function routes(page) {
  const dq = (id) => ({ name: pfx + 'edbq/' + id, fields: enc(B.q[id]), updateTime: 'u' + id + (B.q[id].v || 0), createTime: 'c' });
  const J = (route, s, j) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(j) });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbq/, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method(), id = u.pathname.split('/edbq')[1].replace(/^\//, '');
    const d = B.q[id]; if (!d) return J(route, 404, { error: { code: 404 } });
    if (m === 'PATCH') {
      const nd = decF(JSON.parse(r.postData()).fields), ut = u.searchParams.get('currentDocument.updateTime');
      if (ut && ut !== 'u' + id + (d.v || 0)) return J(route, 400, { error: { code: 400, status: 'FAILED_PRECONDITION' } });
      if (nd.st === 'taken' && nd.tk && d.st !== 'new') return J(route, 403, { error: { code: 403 } });
      if (nd.st === 'hold' && (d.st !== 'taken' || d.holdAt)) return J(route, 403, { error: { code: 403 } }); // כמו החוקים: פעם אחת, רק מ-taken
      Object.assign(d, nd); d.v = (d.v || 0) + 1; B.log.push(id + ':' + d.st + ':' + (d.code || '')); return J(route, 200, dq(id));
    }
    return J(route, 200, dq(id));
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o:runQuery/, async (route) => {
    const q = JSON.parse(route.request().postData()).structuredQuery, c = q.from[0].collectionId, ff = q.where && q.where.fieldFilter;
    const out = (L) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L.length ? L : [{ readTime: 'x' }]) });
    if (c === 'edbm') { const jid = ff.value.stringValue; return out(B.q[jid] ? [{ document: { name: pfx + 'edbm/m' + jid, fields: enc({ subj: 'עוגת יום הולדת לנועה', from: 'noa@cust.example', st: 'new' }), updateTime: 'u', createTime: 'c' }, readTime: 'x' }] : []); }
    if (c !== 'edbq') return route.fallback();
    const want = ff.op === 'IN' ? ff.value.arrayValue.values.map((v) => v.stringValue) : [ff.value.stringValue];
    out(Object.keys(B.q).filter((id) => want.includes(B.q[id].st)).map((id) => ({ document: dq(id), readTime: 'x' })));
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbs\/main/, async (route) => {
    const r = route.request();
    if (r.method() === 'PATCH') B.st = decF(JSON.parse(r.postData()).fields);
    if (!B.st) return J(route, 404, { error: { code: 404 } });
    return J(route, 200, { name: pfx + 'edbs/main', fields: enc(B.st), updateTime: 'u' });
  });
  await page.route(/:9199\/v0\/b\//, async (route) => {
    const u = new URL(route.request().url()), n = decodeURIComponent(u.pathname.split('/o/')[1] || '');
    if (route.request().method() === 'GET' && B.files[n]) return route.fulfill({ status: 200, contentType: 'image/png', body: B.files[n] });
    route.fulfill({ status: 404, body: '' });
  });
  await page.route(/127\.0\.0\.1:17891\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), h = r.headers(), cors = { 'Access-Control-Allow-Origin': h.origin || '*' };
    const JS = (o) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/status') return JS({ ok: true, v: 1, printers: ['EPSON L130 Series'], chosen: 'EPSON L130 Series', saved: true, port: 17891 });
    if (u.pathname === '/print') {
      const id = (B.printed.length + 1).toString(16).padStart(18, '0');
      B.printed.push({ id, name: u.searchParams.get('name') }); B.hj[id] = B.paper ? { state: 'waiting', code: 'paper-out' } : { state: 'printing' };
      return JS({ ok: true, job: id, printer: 'EPSON L130 Series', pages: 1 });
    }
    let mm = /^\/job\/([0-9a-f]{18})\/cancel$/.exec(u.pathname);
    if (mm && B.cxFail) { B.cxTry = (B.cxTry || 0) + 1; return route.fulfill({ status: 500, headers: cors, contentType: 'application/json', body: '{"ok":false}' }); } // העוזר לא הצליח למחוק
    if (mm) { B.cancels.push(mm[1]); B.hj[mm[1]] = { state: 'err', code: 'canceled' }; return JS(Object.assign({ ok: true }, B.hj[mm[1]])); }
    mm = /^\/job\/([0-9a-f]{18})$/.exec(u.pathname);
    if (mm && B.hj[mm[1]]) { const x = B.hj[mm[1]]; return JS({ ok: true, id: mm[1], state: x.state, code: x.state === 'done' ? 'done' : x.code || 'printing', printer: 'EPSON L130 Series', pages: 1 }); }
    route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: require('path').join(shots, name) }); };
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);

(async () => {
  const browser = await H.launch();
  const S = await H.newPage(browser, www, cfg, [], 'pk-station'); const st = S.page;
  await st.clock.setSystemTime(H.T0); await st.clock.resume();
  await routes(st); await st.addInitScript(() => localStorage.setItem('lp-edb-prn', JSON.stringify({ on: true, name: 'L130', port: 17891 })));
  await st.setViewportSize({ width: 360, height: 740 }); await H.login(st, 'm@x.co');
  await st.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  const png = await st.evaluate(async () => { const c = document.createElement('canvas'); c.width = 248; c.height = 351; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 248, 351); g.fillStyle = '#c33'; g.beginPath(); g.arc(124, 175, 90, 0, 7); g.fill(); const b = await new Promise((r) => c.toBlob(r, 'image/png')); const a = new Uint8Array(await b.arrayBuffer()); let x = ''; for (const v of a) x += String.fromCharCode(v); return btoa(x); });
  B.files['b/biz-o/edb_album/alb_pick_0001/page.png'] = Buffer.from(png, 'base64');
  // 1. הזמנה מהמייל (גיטי)
  B.q.mailjob0001 = { by: 'auto', at: H.T0, st: 'new', n: 1, alb: 'alb_pick_0001', msg: 'הלקוחה אישרה במייל', v: 0 };
  const parked = await until(() => B.q.mailjob0001.st === 'hold', 60000);
check('1 הזמנה מהמייל + חסר נייר → נמחקה מתור Windows ונשמרה "ממתין לאיסוף" (hold, holdAt)', parked && B.cancels.length === 1 && +B.q.mailjob0001.holdAt > 0, { q: B.q.mailjob0001, cancels: B.cancels, log: B.log });
  const listed = await until(async () => /עוגת יום הולדת לנועה/.test(await txt(st, '#edbHold')), 20000);
  const hv = await txt(st, '#edbHold');
  check('2 מעל המסך: "הזמנות ממתינות לאיסוף" + הנושא + "הלקוחה הגיעה – להדפיס"', listed && /הזמנות ממתינות לאיסוף \(1\)/.test(hv) && /הלקוחה הגיעה – להדפיס/.test(hv), hv);
  check('2 חלון "חסר נייר" של ההזמנה הזו נסגר (לא נשארה בתור)', !/חסר נייר/.test(await txt(st, '#edbOv')), await txt(st, '#edbOv'));
  const fitH = await st.evaluate(() => { const e = document.getElementById('edbHold'); return e ? { sw: e.scrollWidth, cw: e.clientWidth, w: e.getBoundingClientRect().width } : null; });
  check('2 החלון נכנס ב-360px בלי גלישה לרוחב', !!fitH && fitH.sw <= fitH.cw + 1 && fitH.w <= 360, fitH);
  await shot(st, 'pickup-1-parked-360.png');
  // 3. הלקוחה הגיעה
  await st.evaluate(() => document.querySelector('#edbHold [data-a=edbHgo]').click());
  const again = await until(() => B.printed.length >= 2, 60000);
  await until(async () => /יש להכניס דף אכיל למדפסת/.test(await txt(st, '#edbOv')), 20000);
  await new Promise((r) => setTimeout(r, 4000));
  check('3 "הלקוחה הגיעה" → נשלחה שוב למדפסת; בחסר נייר – לא נשמרת שוב לאיסוף (taken, בלי cancel נוסף)', again && B.q.mailjob0001.st === 'taken' && B.cancels.length === 1, { q: B.q.mailjob0001, cancels: B.cancels, log: B.log });
  const big = await st.evaluate(() => { const o = document.getElementById('edbOv'), d = o && o.querySelector('[data-big]'); return d ? { fs: parseFloat(getComputedStyle(d).fontSize), t: d.innerText, sw: o.scrollWidth, cw: o.clientWidth, w: o.getBoundingClientRect().width } : null; });
  check('3 ההוראה בנוסח של בעל העסק, בגופן גדול (22px ומעלה), בלי גלישה ב-360px', !!big && big.t === 'יש להכניס דף אכיל למדפסת, ולאחר מכן ללחוץ על הכפתור הכתום שמעל המדפסת. הדף יודפס לבד, אין צורך לעשות שום פעולה נוספת להדפסה.' && big.fs >= 22 && big.sw <= big.cw + 1 && big.w <= 360, big);
  check('3 הרשימה "ממתינות לאיסוף" ריקה', !(await txt(st, '#edbHold')), await txt(st, '#edbHold'));
  await shot(st, 'pickup-2-paper-out-360.png');
  // סיום: הוכנס נייר → הודפס
  B.hj[B.printed[1].id] = { state: 'done' };
  check('3 אחרי הכנסת נייר – הודפס (done)', await until(() => B.q.mailjob0001.st === 'done', 30000), B.q.mailjob0001);
  // 4. הדפסה מהחנות – כמו היום
  await st.evaluate(() => { for (const b of document.querySelectorAll('#edbOv [data-a=edbAckS]')) b.click(); });
  B.q.storejob001 = { by: 'u-phone', at: Date.now(), st: 'new', n: 1, alb: 'alb_pick_0001', msg: 'x', v: 0 };
  B.q.storejob001.at = await st.evaluate(() => Date.now());
  await until(() => B.printed.length >= 3, 60000); await new Promise((r) => setTimeout(r, 5000));
  check('4 הדפסה מהחנות + חסר נייר – נשארת בתור (taken, code paper-out), בלי cancel ובלי hold', B.q.storejob001.st === 'taken' && B.q.storejob001.code === 'paper-out' && B.cancels.length === 1 && !B.q.storejob001.holdAt, { q: B.q.storejob001, cancels: B.cancels });
  // 5. העוזר לא מוחק מתור Windows – לא נשמרת לאיסוף
  B.hj[B.printed[2].id] = { state: 'done' };
  await until(() => B.q.storejob001.st === 'done', 30000);
  B.cxFail = true;
  B.q.mailjob0002 = { by: 'auto', at: await st.evaluate(() => Date.now()), st: 'new', n: 1, alb: 'alb_pick_0001', msg: 'הדפסה ישירה מהמייל (גיטי)', v: 0 };
  await until(() => B.printed.length >= 4 && (B.cxTry || 0) >= 1, 60000); await new Promise((r) => setTimeout(r, 5000));
  check('5 המחיקה מתור Windows נכשלה → לא נשמרת לאיסוף (taken, paper-out, בלי holdAt), וההוראה הגדולה מוצגת', B.q.mailjob0002.st === 'taken' && B.q.mailjob0002.code === 'paper-out' && !B.q.mailjob0002.holdAt && B.cxTry === 1 && /יש להכניס דף אכיל למדפסת/.test(await txt(st, '#edbOv')) && !(await st.evaluate(() => localStorage.getItem('lp-edb-park'))), { q: B.q.mailjob0002, cxTry: B.cxTry });
  check('בלי שגיאות JS', st.__errors.length === 0, st.__errors);
  await S.ctx.close(); await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
