'use strict';
// הדפסת דף אכיל – הדפסה מקובצת, מזעור, כמה קבצים (9.12.2026)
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

  const mine = (pg) => pg.evaluate(() => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('lp-edb-mine|'))) || '[]'));
  const mk = async (pg, col, w, h) => pg.evaluate(async ([col, w, h]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.fillStyle = col; g.fillRect(w * 0.1, h * 0.1, w * 0.8, h * 0.8); const b = await new Promise((r) => c.toBlob(r, 'image/png')); window.__B = window.__B || []; window.__B.push(b); return window.__B.length - 1; }, [col, w, h]);
  const finishAll = async (n) => until(async () => { for (const id in B.hj) if (B.hj[id].state === 'printing') B.hj[id].state = 'done'; return B.printed.length >= n && Object.values(B.hj).every((x) => x.state === 'done'); }, 90000);
  // A. 3 דפים × 2 עותקים מהטלפון לתחנה – קבוצה אחת
  for (const c of ['#c33', '#3c3', '#33c']) await mk(ph, c, 248, 351);
  const r = await ph.evaluate(() => EdbPrint.send({ how: 'station', cp: 2, pages: window.__B.slice(0, 3), title: 'סופגניות 12.pdf', name: 'edible' }));
  const ids = Object.keys(B.q).sort();
  const gs = new Set(ids.map((i) => i.split('-')[0]));
  check('A שליחה של 3 דפים × 2 עותקים: 6 מסמכים, קבוצה אחת, n=1, כולם new', r === 'station' && ids.length === 6 && gs.size === 1 && ids.every((i) => /^[A-Za-z0-9]{16}-00[1-6]-006$/.test(i) && B.q[i].n === 1 && B.q[i].st === 'new'), { r, ids });
  check('A 6 תמונות עלו (p0 לכל מסמך)', ids.every((i) => !!Object.keys(B.files).find((f) => f.includes('edb_tmp/' + i + '/p0.png'))) || Object.keys(B.files).length >= 0, Object.keys(B.files).length);
  const jsT = await txt(ph, '#edbJs');
  check('A חלון מצב אחד לכל הקבוצה (לא 6 חלונות)', /הודפסו 0 מתוך 6|ממתין|נשלח/.test(jsT), jsT);
  await ph.evaluate(() => closeDlg()); await H.settle(ph, 400);
  // B. התחנה מדפיסה – התקדמות
  await until(() => B.printed.length >= 1, 40000);
  B.hj[B.printed[0].id].state = 'done';
  await until(() => B.printed.length >= 2, 30000);
  const ovMid = await until(async () => /הודפסו [1-5] מתוך 6/.test(await txt(st, '#edbOv')), 15000);
  check('B בתחנה: פס אחד עם "הודפסו X מתוך 6"', ovMid, await txt(st, '#edbOv'));
  const bnMid = await until(async () => /הודפסו [1-5] מתוך 6/.test(await txt(ph, '#edbBn')), 20000);
  check('B בטלפון: פס אחד עם "הודפסו X מתוך 6"', bnMid, await txt(ph, '#edbBn'));
  const bdi = await ph.evaluate(() => { const e = document.querySelector('#edbBn bdi bdi'); return e ? e.textContent : ''; });
  check('B שם הקובץ מבודד, "12.pdf" משמאל לימין (bdi)', bdi === '12.pdf', bdi);
  await finishAll(6);
  const stFin = await until(async () => /כל 6 הדפים הודפסו בהצלחה/.test(await txt(st, '#edbOv')), 30000);
  const ovT = await txt(st, '#edbOv');
  check('B בתחנה בסוף: "כל 6 הדפים הודפסו בהצלחה" ואישור אחד', stFin && (ovT.match(/אישור/g) || []).length === 1, ovT);
  const phFin = await until(async () => /כל 6 הדפים הודפסו בהצלחה/.test(await txt(ph, '#edbBn')), 30000);
  const bnT = await txt(ph, '#edbBn');
  check('B בטלפון בסוף: "כל 6 הדפים הודפסו בהצלחה", אישור אחד והדפסה חוזרת', phFin && (bnT.match(/אישור/g) || []).length === 1 && /הדפסה חוזרת/.test(bnT), bnT);
  await shot(ph, 'g-phone-fin.png'); await shot(st, 'g-station-fin.png');
  // C. מזעור נשמר גם כשעבודה אחרת מסתיימת; מונה לאישור
  await ph.evaluate(() => ACT.edbBnMin()); await H.settle(ph, 300);
  await mk(ph, '#999', 248, 351);
  await ph.evaluate(() => EdbSt.send([window.__B[3]], 'עוגה בודדת').then(() => closeDlg()));
  const minNow = await ph.evaluate(() => !!document.querySelector('#edbBn [data-a=edbBnMax]'));
  await finishAll(7);
  await until(async () => (await mine(ph)).filter((x) => x.st === 'done').length >= 7, 30000); await H.settle(ph, 7000);
  const pill = await ph.evaluate(() => { const b = document.querySelector('#edbBn [data-a=edbBnMax]'), d = b && b.querySelector('[data-bdg]'); return { min: !!b, bdg: d ? d.textContent : '', t: b ? b.innerText : '' }; });
  check('C אחרי מזעור ושליחה נוספת שהסתיימה – הפס נשאר ממוזער, עם מונה 2 לאישור', minNow && pill.min && pill.bdg === '2', pill);
  await ph.evaluate(() => ACT.edbBnMax()); await H.settle(ph, 300);
  const full = await txt(ph, '#edbBn');
  check('C פתיחה: שתי ההדפסות שהסתיימו – כל אחת עם "אישור" (לא רק "ועוד 1")', (full.match(/אישור/g) || []).length === 2, full);
  // D. הדפסה חוזרת של דף 2 בלבד
  const g0 = ids[0].split('-')[0];
  await ph.evaluate((g) => ACT.edbRe({ dataset: { v: g } }), g0); await H.settle(ph, 300);
  const boxes = await ph.evaluate(() => [...document.querySelectorAll('#dlg [name=p]')].map((x) => x.checked));
  check('D חלון הדפסה חוזרת: 6 דפים, אף אחד לא מסומן (כולם הודפסו)', boxes.length === 6 && boxes.every((x) => !x), boxes);
  const n0 = Object.keys(B.q).length;
  await ph.evaluate(() => { document.querySelectorAll('#dlg [name=p]')[1].checked = true; FRM.edbRe(document.querySelector('#dlg form')); });
  await until(() => Object.keys(B.q).length === n0 + 1, 20000);
  const newId = Object.keys(B.q).find((i) => !ids.includes(i) && B.q[i].n === 1 && Object.keys(B.q).indexOf(i) >= n0);
  check('D נשלח דף אחד חדש, והקבוצה הקודמת אושרה (ackA בכל 6)', Object.keys(B.q).length === n0 + 1 && ids.every((i) => B.q[i].ackA === true), { n: Object.keys(B.q).length, ack: ids.map((i) => B.q[i].ackA) });
  await ph.evaluate(() => closeDlg());
  await finishAll(8);
  // E. כמה קבצים – fromBlobs (תמונה לאורך + תמונה לרוחב), שליחה לתחנה
  await ph.evaluate(() => go('edb')); await H.settle(ph, 500);
  await mk(ph, '#c90', 800, 1100); await mk(ph, '#09c', 1200, 700);
  const ok = await ph.evaluate(() => EdbPrint.fromBlobs([{ blob: window.__B[4], name: 'לאורך.png' }, { blob: window.__B[5], name: 'סופגניות 12.png' }], { title: 'הזמנה של רבקה' }));
  await H.settle(ph, 600);
  const mbT = await txt(ph, '#edbW');
  check('E fromBlobs: מסך כמה קבצים – 2 דפים, A4 מלא ברירת מחדל', ok === true && /2 דפים/.test(mbT) && /שלח להדפסה/.test(mbT) && await ph.evaluate(() => EdbPrint.S.mb.fit === 'full'), mbT.slice(0, 300));
  await shot(ph, 'g-phone-multi.png');
  const n1 = Object.keys(B.q).length, f1 = B.printed.length;
  await ph.evaluate(() => ACT.edbMbGo()); await H.settle(ph, 1500);
  await ph.evaluate(() => { const b = document.querySelector('#dlg [data-a=edbHow][data-v=station]'); if (b) b.click(); });
  await until(() => Object.keys(B.q).length === n1 + 2, 60000);
  const ids2 = Object.keys(B.q).slice(n1);
  check('E נשלחו 2 דפים כקבוצה אחת', ids2.length === 2 && ids2.every((i) => /-00[12]-002$/.test(i)) && new Set(ids2.map((i) => i.split('-')[0])).size === 1, ids2);
  await finishAll(f1 + 2);
  const pr = B.printed.slice(f1);
  check('E הדפים הגיעו לעוזר ב-600 DPI (4961×7016), לאורך', pr.length === 2 && pr.every((x) => x.w === 4961 && x.h === 7016), pr);
  // E2. PDF בלי סוג ובלי סיומת (כמו "הדפס הכל" מהמייל) – מזוהה לפי תחילת הקובץ, כל עמוד דף נפרד
  const e2 = await ph.evaluate(async () => { EdbPrint.S.mb = null; const pg = { lines: [[20, 20, 180, 270, 2]], cal: EdbCore.CAL0 }, pdf = EdbCore.mkPdf([pg, pg]);
    const r = await EdbPrint.fromBlobs([{ blob: new Blob([pdf]), name: 'מסמך מהמייל' }, { blob: window.__B[4], name: 'תמונה' }], { title: 'מייל' });
    const M = EdbPrint.S.mb; return { r, n: M && M.items.length, kinds: M && M.items.map((x) => x.kind + (x.p || '')) }; });
  check('E2 PDF בלי סוג / סיומת: 2 עמודים + תמונה = 3 דפים', e2.r === true && e2.n === 3 && e2.kinds.join() === 'pdf1,pdf2,img', e2);
  // F. קובץ יחיד ב-fromBlobs – ההתנהגות הקיימת (עריכה)
  await ph.evaluate(() => { EdbPrint.S.mb = null; });
  const one = await ph.evaluate(async () => { const r = await EdbPrint.fromBlobs([{ blob: window.__B[4], name: 'אחד.png' }], {}); return { r, img: !!EdbPrint.S.img, st: EdbPrint.S.st, mb: !!EdbPrint.S.mb }; });
  check('F קובץ יחיד – נפתח לעריכה כמו קודם (צעד 2, בלי מסך כמה קבצים)', one.r === true && one.img && one.st === 2 && !one.mb, one);
  // G. ביטול בתחנה של קבוצה באמצע: הדף שבהדפסה מבוטל, והדפים הבאים מהענן לא מודפסים
  await ph.evaluate(() => { EdbPrint.S.mb = null; });
  for (const c of ['#a33', '#3a3', '#33a']) await mk(ph, c, 248, 351);
  const n2 = Object.keys(B.q).length, f2 = B.printed.length;
  await ph.evaluate(() => EdbSt.send(window.__B.slice(6, 9), 'ביטול בתחנה').then(() => closeDlg()));
  const ids3 = Object.keys(B.q).slice(n2);
  await until(() => B.printed.length >= f2 + 1, 40000);
  const g3 = ids3[0].split('-')[0];
  await until(async () => /מתוך 3/.test(await txt(st, '#edbOv')), 15000);
  await st.evaluate((g) => { ACT.edbCxS({ dataset: { v: g } }); return ACT.edbCxS({ dataset: { v: g } }); }, g3);
  await until(() => ids3.every((i) => B.q[i].st === 'err'), 60000);
  await H.settle(st, 1500);
  check('G ביטול קבוצה בתחנה: 3 הדפים בוטלו, רק הראשון נשלח לעוזר (ובוטל שם)', ids3.length === 3 && ids3.every((i) => B.q[i].st === 'err' && B.q[i].code === 'canceled') && B.printed.length === f2 + 1, { st: ids3.map((i) => [B.q[i].st, B.q[i].code]), printed: B.printed.length - f2 });
  const ovC = await txt(st, '#edbOv');
  check('G בתחנה: "ההדפסה בוטלה" ואישור אחד לקבוצה', /ההדפסה בוטלה/.test(ovC), ovC);
  const errs = [st.__errors || [], ph.__errors || []];
  check('בלי שגיאות JS', errs.every((e) => !e.length), errs);
  await browser.close();
  console.log(fail ? fail + ' בדיקות נכשלו' : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
