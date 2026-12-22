'use strict';
// הדפסת דף אכיל – תור הדפסה (28.11.2026, בקשת בעל העסק): הדפסה שנשלחת בזמן שאחרת עדיין מודפסת ממתינה ומודפסת מיד אחריה.
// בדפדפן (360px), עם רשת ועוזר הדפסה מדומים (בלי אמולטור). טלפון (עובד עם edb) ומחשב שהוא תחנת ההדפסה (מנהל), עם אותו "ענן":
//  1. הטלפון שולח שתי הדפסות ברצף. התחנה מדפיסה רק את הראשונה; השנייה נשארת 'new' ובטלפון: "ממתין בתור (מספר 1)".
//  2. בזמן ההדפסה – שתי הדפסות ישירות מהמחשב עצמו: נכנסות לתור (לא "המדפסת עסוקה"), בחלון של התחנה "ממתינות בתור"; ביטול של אחת מהן.
//  3. העוזר מסיים כל עבודה → הבאה נשלחת אליו מיד, לפי הסדר: טלפון 1 → טלפון 2 → מחשב 1. ההדפסה שבוטלה לא נשלחת.
//  4. עמוד ההדפסה מהמחשב – 600 DPI (4961×7016).
// שימוש: NODE_PATH=/opt/node-tools/node_modules node ui-edb-queue.js <www-dir> [<screens-dir>]
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3] || '';
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders'].map((k) => [k, true]));
const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': { perms: { edb: true } } } };
const enc = (o) => { const f = {}; for (const k in o) { const v = o[k]; f[k] = typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }; } return f; };
const decF = (f) => { const o = {}; for (const k in f || {}) { const v = f[k]; o[k] = 'integerValue' in v ? +v.integerValue : 'booleanValue' in v ? v.booleanValue : v.stringValue; } return o; };
const pfx = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };

// "הענן" והעוזר – משותפים לשני הדפים
const B = { q: {}, seq: 0, files: {}, printed: [], hj: {}, st: null };
async function routes(page, who) {
  const dq = (id) => ({ name: pfx + 'edbq/' + id, fields: enc(B.q[id]), updateTime: 'u' + id + (B.q[id].v || 0), createTime: 'c' });
  const J = (route, s, j) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(j) });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbq/, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method(), id = u.pathname.split('/edbq')[1].replace(/^\//, '');
    if (m === 'POST') { const nid = u.searchParams.get('documentId'); const d = decF(JSON.parse(r.postData()).fields); d.v = 0; B.q[nid] = d; return J(route, 200, dq(nid)); }
    const d = B.q[id]; if (!d) return J(route, 404, { error: { code: 404 } });
    if (m === 'PATCH') {
      const nd = decF(JSON.parse(r.postData()).fields), ut = u.searchParams.get('currentDocument.updateTime');
      if (ut && ut !== 'u' + id + (d.v || 0)) return J(route, 400, { error: { code: 400, status: 'FAILED_PRECONDITION' } });
      if (nd.st === 'taken' && nd.tk && d.st !== 'new') return J(route, 403, { error: { code: 403 } }); // כמו החוקים: תפיסה רק מ-new
      Object.assign(d, nd); d.v = (d.v || 0) + 1; (B.log = B.log || []).push(who + ':' + id + ':' + d.st); return J(route, 200, dq(id));
    }
    return J(route, 200, dq(id));
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o:runQuery/, async (route) => {
    const q = JSON.parse(route.request().postData()).structuredQuery; if (q.from[0].collectionId !== 'edbq') return route.fallback();
    const ff = q.where && q.where.fieldFilter, want = ff.op === 'IN' ? ff.value.arrayValue.values.map((v) => v.stringValue) : [ff.value.stringValue];
    const L = Object.keys(B.q).filter((id) => want.includes(B.q[id].st)).map((id) => ({ document: dq(id), readTime: 'x' }));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L.length ? L : [{ readTime: 'x' }]) });
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbs\/main/, async (route) => {
    const r = route.request();
    if (r.method() === 'PATCH') { B.st = decF(JSON.parse(r.postData()).fields); }
    if (!B.st) return J(route, 404, { error: { code: 404 } });
    return J(route, 200, { name: pfx + 'edbs/main', fields: enc(B.st), updateTime: 'u' });
  });
  await page.route(/:9199\/v0\/b\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method();
    if (m === 'POST') { const n = u.searchParams.get('name'); B.files[n] = { b: r.postDataBuffer(), t: r.headers()['content-type'] }; return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ name: n }) }); }
    const n = decodeURIComponent(u.pathname.split('/o/')[1]);
    if (m === 'DELETE') { delete B.files[n]; return route.fulfill({ status: 204, body: '' }); }
    if (m === 'GET') return B.files[n] ? route.fulfill({ status: 200, contentType: B.files[n].t, body: B.files[n].b }) : route.fulfill({ status: 404, body: '' });
    route.fulfill({ status: 405, body: '' });
  });
  await page.route(/127\.0\.0\.1:17891\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), h = r.headers(), cors = { 'Access-Control-Allow-Origin': h.origin || '*' };
    const JS = (o) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/status') return JS({ ok: true, v: 1, printers: ['EPSON L130 Series'], chosen: 'EPSON L130 Series', saved: true, port: 17891 });
    if (u.pathname === '/print') {
      const id = (B.printed.length + 1).toString(16).padStart(18, '0'), buf = r.postDataBuffer();
      const busy = Object.values(B.hj).some((x) => x.state === 'printing');
      B.printed.push({ id, name: u.searchParams.get('name'), size: buf.length, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), overlap: busy }); B.hj[id] = { state: 'printing' };
      return JS({ ok: true, job: id, printer: 'EPSON L130 Series', pages: 1 });
    }
    let mm = /^\/job\/([0-9a-f]{18})\/cancel$/.exec(u.pathname); if (mm) { B.hj[mm[1]] = { state: 'err', code: 'canceled' }; return JS(Object.assign({ ok: true }, B.hj[mm[1]])); }
    mm = /^\/job\/([0-9a-f]{18})$/.exec(u.pathname);
    if (mm && B.hj[mm[1]]) { const x = B.hj[mm[1]]; return JS({ ok: true, id: mm[1], state: x.state, code: x.state === 'done' ? 'done' : x.code || 'printing', printer: 'EPSON L130 Series', pages: 1 }); }
    route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
}
// תמונה "כמו צילום" – JPEG (כמו ב-ui-edb-blank)
const photo = (page) => page.evaluate(async () => {
  const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 1600, 1200);
  gr.addColorStop(0, '#f2c14e'); gr.addColorStop(1, '#7a2e0e'); g.fillStyle = gr; g.fillRect(0, 0, 1600, 1200);
  for (let i = 0; i < 9; i++) { g.fillStyle = `hsl(${i * 40},70%,50%)`; g.beginPath(); g.arc(200 + i * 150, 600 + Math.sin(i) * 300, 80, 0, 7); g.fill(); }
  const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9)); const a = new Uint8Array(await b.arrayBuffer()); let x = ''; for (let i = 0; i < a.length; i += 0x8000) x += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(x);
});
const shot = async (page, name) => { if (shots) await page.screenshot({ path: require('path').join(shots, name) }); };
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);

(async () => {
  const browser = await H.launch();
  const vp = { width: 360, height: 740 };
  // התחנה (מנהל, המחשב הזה = תחנת הדפסה)
  const S = await H.newPage(browser, www, cfg, [], 'q-station'); const st = S.page;
  const run = async (pg) => { await pg.clock.setSystemTime(H.T0); await pg.clock.resume(); }; // שעון שמתקדם (הסדר בתור לפי at)
  await run(st);
  await routes(st, 'S'); await st.addInitScript(() => localStorage.setItem('lp-edb-prn', JSON.stringify({ on: true, name: 'L130', port: 17891 })));
  await st.setViewportSize(vp); await H.login(st, 'm@x.co');
  await st.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await until(() => !!B.st && B.st.on === true, 30000);
  check('התחנה פעילה (edbs/main on)', !!B.st && B.st.on === true, B.st);
  // הטלפון (עובד עם edb)
  const P = await H.newPage(browser, www, cfg, [], 'q-phone'); const ph = P.page; await run(ph);
  await routes(ph, 'P'); await ph.setViewportSize(vp); await H.login(ph, 'w@x.co');
  await ph.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); }); await H.settle(ph, 500);

  // 1. שתי הדפסות ברצף מהטלפון
  const sent = await ph.evaluate(async () => {
    const mk = async (col) => { const c = document.createElement('canvas'); c.width = 248; c.height = 351; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 248, 351); g.fillStyle = col; g.beginPath(); g.arc(124, 175, 90, 0, 7); g.fill(); return new Promise((r) => c.toBlob(r, 'image/png')); };
    const a = await EdbSt.send([await mk('#c33')], 'עוגה 1'); closeDlg(); const b = await EdbSt.send([await mk('#33c')], 'עוגה 2'); closeDlg(); return [a, b];
  });
  const ids = Object.keys(B.q).sort((a, b) => B.q[a].at - B.q[b].at), [p1, p2] = ids;
  check('1 הטלפון שלח שתי הדפסות ברצף – שתיהן נשמרו (new), בלי כישלון', sent[0] === true && sent[1] === true && ids.length === 2, { sent, st: ids.map((i) => B.q[i].st) });
  await until(() => B.printed.length >= 1 && B.q[p1].st === 'taken', 40000);
  await new Promise((r) => setTimeout(r, 4000));
  check('1 התחנה מדפיסה רק את הראשונה; השנייה ממתינה (new)', B.printed.length === 1 && B.q[p1].st === 'taken' && B.q[p2].st === 'new', { printed: B.printed.length, s1: B.q[p1].st, s2: B.q[p2].st });
  const qShown = await until(async () => /ממתין בתור \(מספר 1\)/.test(await txt(ph, '#edbBn')), 20000);
  check('1 בטלפון: "ממתין בתור (מספר 1)" להדפסה השנייה', qShown, await txt(ph, '#edbBn'));
  await ph.evaluate(() => { const m = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('lp-edb-mine|'))) || '[]'); const j = m.find((x) => x.name === 'עוגה 2'); if (j) ACT.edbJOpen({ dataset: { v: j.id } }); });
  await H.settle(ph, 600);
  check('1 בטלפון: גם בחלון המצב של ההדפסה השנייה', /ממתין בתור \(מספר 1\)/.test(await txt(ph, '#edbJs')), await txt(ph, '#edbJs'));
  await shot(ph, '7-1-phone-queue.png');
  await ph.evaluate(() => closeDlg());

  // 2. הדפסות ישירות מהמחשב בזמן ההדפסה – נכנסות לתור
  await st.evaluate(() => go('edb')); await H.settle(st, 600);
  await st.evaluate(() => { window.__T = []; const o = window.toast; window.toast = (t) => { window.__T.push(String(t)); return o(t); }; });
  await st.setInputFiles('input[data-c=edbImg]:not([capture])', { name: 'cake.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(await photo(st), 'base64') });
  await st.waitForFunction(() => EdbPrint.S.img && EdbPrint.S.st === 2, null, { timeout: 15000 }); await st.evaluate(() => { if (!document.querySelector('[data-a=edbLay]')) ACT.edbSec({ dataset: { v: 'lay' } }); }); await H.settle(st, 400); await st.evaluate(() => document.querySelector('[data-a=edbLay][data-v=c24]').click()); // החלון של התחנה מכסה את ראש המסך – לחיצה דרך הקוד await H.settle(st, 500);
  await st.evaluate(() => document.querySelector('[data-a=edbSt][data-v="3"]').click()); await H.settle(st, 500);
  await st.evaluate(() => ACT.edbPrint()); await st.evaluate(() => ACT.edbPrint());
  const T = await st.evaluate(() => window.__T.slice());
  const LQ = await st.evaluate(() => EdbSt.LQ.map((x) => ({ k: x.k, q: x.q })));
  check('2 שתי הדפסות ישירות בזמן הדפסה: לא "המדפסת עסוקה", נכנסו לתור (מספר 2 ו-3)', !T.some((t) => /עסוקה|נכשלה/.test(t)) && T.filter((t) => /נכנס לתור/.test(t)).length === 2 && LQ.length === 2 && LQ[0].q === 2 && LQ[1].q === 3, { T, LQ });
  await H.settle(st, 800);
  const ovT = await txt(st, '#edbOv');
  check('2 בחלון התחנה: ההדפסה הנוכחית + "ממתינות בתור: 3"', /ממתינות בתור: 3/.test(ovT), ovT);
  await shot(st, '7-2-station-queue.png');
  // ביטול ההדפסה הישירה האחרונה (שתי לחיצות) – דרך הפריט שלה
  await st.evaluate((k) => { ACT.edbCxS({ dataset: { v: k } }); ACT.edbCxS({ dataset: { v: k } }); }, LQ[1].k);
  const cx = await st.evaluate(() => ({ n: EdbSt.LQ.length, it: JSON.parse(localStorage.getItem('lp-edb-ov') || '[]').find((x) => /לפני שהודפסה/.test(x.msg || '')) }));
  check('2 ביטול הדפסה שממתינה בתור: יצאה מהתור, "ההדפסה בוטלה"', cx.n === 1 && !!cx.it && cx.it.code === 'canceled', cx);

  // 3. העוזר מסיים – הבאה בתור נשלחת מיד, לפי הסדר
  const finish = async (n) => { const id = B.printed[n - 1].id; B.hj[id] = { state: 'done' }; return until(() => B.printed.length >= n + 1 || n === 3, 40000); };
  await finish(1);
  check('3 אחרי שהראשונה הודפסה – נשלחה השנייה מהטלפון (לפי הסדר)', B.printed.length === 2 && B.q[p1].st === 'done' && B.q[p2].st === 'taken', { printed: B.printed.map((x) => x.name), s1: B.q[p1].st, s2: B.q[p2].st });
  await finish(2);
  check('3 אחרי השנייה – ההדפסה הישירה מהמחשב', B.printed.length === 3 && B.q[p2].st === 'done' && /^edible/.test(B.printed[2].name || ''), B.printed.map((x) => x.name));
  B.hj[B.printed[2].id] = { state: 'done' };
  await until(async () => (await st.evaluate(() => !EdbSt.W.busy)), 30000); await new Promise((r) => setTimeout(r, 3000));
  check('3 בסך הכול 3 הדפסות, אחת-אחת (אף פעם לא שתיים בעוזר בבת אחת); המבוטלת לא נשלחה', B.printed.length === 3 && B.printed.every((x) => !x.overlap), B.printed.map((x) => [x.name, x.overlap]));
  check('4 עמוד ההדפסה מהמחשב – 600 DPI (4961×7016)', B.printed[2] && B.printed[2].w === 4961 && B.printed[2].h === 7016, B.printed[2]);
  const fin = await st.evaluate((k) => (JSON.parse(localStorage.getItem('lp-edb-ov') || '[]').find((x) => x.k === k) || {}), LQ[0].k);
  check('3 בתחנה: ההדפסה הישירה הסתיימה "הודפס בהצלחה" (ולא שגיאה)', fin.st === 'done' && /הודפס בהצלחה/.test(await txt(st, '#edbOv')), { fin, ov: await txt(st, '#edbOv') });
  await H.settle(st, 800); await shot(st, '7-3-station-done.png');
  const done = await until(async () => /הודפס בהצלחה/.test(await txt(ph, '#edbBn')), 20000);
  check('3 בטלפון: "הודפס בהצלחה"', done, await txt(ph, '#edbBn'));
  await shot(ph, '7-4-phone-done.png');
  check('בלי שגיאות JS', st.__errors.length === 0 && ph.__errors.length === 0, [st.__errors, ph.__errors]);
  await S.ctx.close(); await P.ctx.close(); await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
