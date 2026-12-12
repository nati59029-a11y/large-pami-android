'use strict';
// דף אכיל מהמייל (28.11.2026, בקשת בעל העסק): "תיבת דף אכיל" – edbm + קבצים ב-Storage (edb_mail), שהשרת כתב אחרי בדיקת המזכירה.
// בדפדפן (360px), עם רשת ועוזר הדפסה מדומים (בלי אמולטור). מחשב התחנה (מנהל, "המחשב הזה = תחנת הדפסה") וטלפון (עובד עם edb), עם אותו "ענן":
//  1. בתחנה: חלון בולט מעל המסך "דף אכיל מהמייל – צריך טיפול (2)" עם השולח והמלל. "סגירה" – החלון נעלם, הפריטים נשארים (סגירה ≠ טופל).
//  2. בטלפון: מונה על האריח בבית; בצעד 1 – מקור "מהמייל" עם מונה; ברשימה: השולח, הנושא, המלל בולט, ההערה כשאין מלל, תמונות ממוזערות.
//  3. בתחנה: "פתח להדפסה" → הקובץ נטען כתמונה (צעד 2) → הדפסה דרך העוזר (עמוד PNG). PDF מהמייל – נפתח דרך pdf.js.
//  4. בטלפון: "טופל" (באישור) – המסמך done (doneBy, doneAt), הקבצים נמחקים מהענן, נעלם מהרשימה; בתחנה – נעלם גם שם (רענון ברקע), החלון מתעדכן.
// שימוש: NODE_PATH=/opt/node-tools/node_modules node ui-edbm-inbox.js <www-dir> [<screens-dir>]
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3] || '';
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 300) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders'].map((k) => [k, true]));
const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': { perms: { edb: true } } } };
const pfx = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
const enc = (v) => typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : v && typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } } : { stringValue: String(v) };
const decF = (f) => { const o = {}; for (const k in f || {}) { const v = f[k]; o[k] = 'integerValue' in v ? +v.integerValue : 'booleanValue' in v ? v.booleanValue : v.stringValue; } return o; };
const M1 = 'm' + '1'.repeat(32), M2 = 'm' + '2'.repeat(32), M3 = 'm' + '3'.repeat(32);
const P = (m, n) => 'b/biz-o/edb_mail/' + m + '/' + n;

// PDF של עמוד אחד עם מלבן צבעוני (pdf.js משחזר את טבלת ההפניות)
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R>>endobj\n4 0 obj<</Length 44>>stream\n0.9 0.2 0.3 rg 100 200 395 440 re f\nendstream endobj\ntrailer<</Root 1 0 R/Size 5>>\n%%EOF', 'latin1');
const B = { m: {}, files: {}, del: [], printed: [], hj: {}, st: null, patch: [] };
function seedCloud(jpg) {
  const now = H.T0;
  B.m[M1] = { from: 'dana@cust.example', subj: 'דף אכיל ליום הולדת', txt: 'נא להדפיס כפול 5 עותקים', at: now - 5 * 60000, st: 'new', ua: false, ai: 'ok', files: [{ path: P(M1, 0), type: 'image/jpeg', name: 'cake.jpg', w: 1600, h: 1200 }] };
  B.m[M2] = { from: 'eli@cust.example', subj: '', txt: '', note: 'קובץ שהתקבל במייל ונראה שזה דף אכיל – אנא בדקו אם מדובר בדף אכיל', at: now - 60000, st: 'new', ua: true, ai: 'ok', files: [{ path: P(M2, 0), type: 'application/pdf', name: 'design.pdf' }] };
  B.files[P(M1, 0)] = { b: jpg, t: 'image/jpeg' }; B.files[P(M2, 0)] = { b: PDF, t: 'application/pdf' };
}
async function routes(page, who) {
  const J = (route, s, j) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(j) });
  const dm = (id) => ({ name: pfx + 'edbm/' + id, fields: Object.fromEntries(Object.entries(B.m[id]).map(([k, v]) => [k, enc(v)])), updateTime: 'u', createTime: 'c' });
  await page.route(/:8080\/.*\/documents\/b\/biz-o:runQuery/, async (route) => {
    const q = JSON.parse(route.request().postData()).structuredQuery; if (q.from[0].collectionId !== 'edbm') return route.fallback();
    const want = q.where.fieldFilter.value.stringValue;
    const L = Object.keys(B.m).filter((id) => B.m[id].st === want).map((id) => ({ document: dm(id), readTime: 'x' }));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L.length ? L : [{ readTime: 'x' }]) });
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbm\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), id = u.pathname.split('/edbm/')[1], d = B.m[id];
    if (!d) return J(route, 404, { error: { code: 404 } });
    if (r.method() === 'PATCH') { // כמו החוקים: רק new → done, doneBy = המשתמש, doneAt מספר, רק שלושת השדות
      const nd = decF(JSON.parse(r.postData()).fields), ks = u.searchParams.getAll('updateMask.fieldPaths').sort().join(',');
      B.patch.push({ who, id, nd, ks });
      if (d.st !== 'new' || nd.st !== 'done' || nd.doneBy !== who || typeof nd.doneAt !== 'number' || ks !== 'doneAt,doneBy,st') return J(route, 403, { error: { code: 403 } });
      Object.assign(d, nd); return J(route, 200, dm(id));
    }
    return J(route, 200, dm(id));
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/edbs\/main/, async (route) => {
    const r = route.request(); if (r.method() === 'PATCH') B.st = decF(JSON.parse(r.postData()).fields);
    if (!B.st) return J(route, 404, { error: { code: 404 } });
    return J(route, 200, { name: pfx + 'edbs/main', fields: Object.fromEntries(Object.entries(B.st).map(([k, v]) => [k, enc(v)])), updateTime: 'u' });
  });
  await page.route(/:9199\/v0\/b\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method(), n = decodeURIComponent(u.pathname.split('/o/')[1] || '');
    if (m === 'DELETE') { // כמו החוקים: עובד מוחק רק אחרי "טופל"
      const mid = (/edb_mail\/(m[0-9a-f]{32})\//.exec(n) || [])[1];
      if (mid && who === 'w' && (!B.m[mid] || B.m[mid].st !== 'done')) return route.fulfill({ status: 403, body: '' });
      B.del.push(n); delete B.files[n]; return route.fulfill({ status: 204, body: '' });
    }
    if (m === 'GET') { const mid = (/edb_mail\/(m[0-9a-f]{32})\//.exec(n) || [])[1]; if (mid && (!B.m[mid] || B.m[mid].st !== 'new')) return route.fulfill({ status: 403, body: '' });
      return B.files[n] ? route.fulfill({ status: 200, contentType: B.files[n].t, body: B.files[n].b }) : route.fulfill({ status: 404, body: '' }); }
    route.fulfill({ status: 405, body: '' });
  });
  await page.route(/127\.0\.0\.1:17891\//, async (route) => {
    const r = route.request(), u = new URL(r.url()), cors = { 'Access-Control-Allow-Origin': r.headers().origin || '*' };
    const JS = (o) => route.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.pathname === '/status') return JS({ ok: true, v: 1, printers: ['EPSON L130 Series'], chosen: 'EPSON L130 Series', saved: true, port: 17891 });
    if (u.pathname === '/print') { const id = (B.printed.length + 1).toString(16).padStart(18, '0'), buf = r.postDataBuffer(); B.printed.push({ id, size: buf.length, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }); B.hj[id] = { state: 'done' }; return JS({ ok: true, job: id, printer: 'EPSON L130 Series', pages: 1 }); }
    const mm = /^\/job\/([0-9a-f]{18})$/.exec(u.pathname);
    if (mm && B.hj[mm[1]]) return JS({ ok: true, id: mm[1], state: 'done', code: 'done', printer: 'EPSON L130 Series', pages: 1 });
    route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
}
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
  const run = async (pg) => { await pg.clock.setSystemTime(H.T0); await pg.clock.resume(); };
  // התחנה (מנהל)
  const S = await H.newPage(browser, www, cfg, [], 'm-station'); const st = S.page; await run(st);
  await routes(st, 'm'); await st.addInitScript(() => localStorage.setItem('lp-edb-prn', JSON.stringify({ on: true, name: 'L130', port: 17891 })));
  await st.setViewportSize(vp); await H.login(st, 'm@x.co');
  await st.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  seedCloud(Buffer.from(await photo(st), 'base64'));
  // 1. החלון בתחנה
  const ovOk = await until(async () => /דף אכיל מהמייל – צריך טיפול \(2\)/.test(await txt(st, '#edbmOv')), 40000);
  const ovT = await txt(st, '#edbmOv');
  check('1 בתחנה: חלון "דף אכיל מהמייל – צריך טיפול (2)" עם השולח והמלל', ovOk && /eli@cust\.example/.test(ovT) && /אנא בדקו/.test(ovT), ovT);
  await shot(st, '9-1-station-overlay.png');
  await st.evaluate(() => document.querySelector('#edbmOv [data-a=edbmOvX]').click()); await H.settle(st, 400);
  check('1 "סגירה": החלון נעלם, הפריטים נשארים בענן (new) – סגירה ≠ טופל', !(await txt(st, '#edbmOv')) && B.m[M1].st === 'new' && B.m[M2].st === 'new', await txt(st, '#edbmOv'));

  // 2. הטלפון (עובד עם edb)
  const Pp = await H.newPage(browser, www, cfg, [], 'w-phone'); const ph = Pp.page; await run(ph);
  await routes(ph, 'w'); await ph.setViewportSize(vp); await H.login(ph, 'w@x.co');
  await ph.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
  await ph.evaluate(() => EdbMail.load().then(() => rerender())); await H.settle(ph, 800);
  const tile = await ph.evaluate(() => { const b = document.querySelector('.tile[data-v=edb]'); return b ? b.innerText : ''; });
  check('2 בטלפון: מונה על האריח בבית "2 דפים אכילים מהמייל"', /2 דפים אכילים מהמייל/.test(tile), tile);
  await shot(ph, '9-2-phone-home-badge.png');
  await ph.evaluate(() => go('edb')); await H.settle(ph, 800);
  const src = await ph.evaluate(() => { const b = document.querySelector('[data-a=edbmList]'); return b ? b.innerText : ''; });
  check('2 בצעד 1: מקור "מהמייל" עם מונה 2', /מהמייל/.test(src) && /\b2\b/.test(src), src);
  await shot(ph, '9-3-phone-step1-mail.png');
  await ph.evaluate(() => document.querySelector('[data-a=edbmList]').click());
  await until(async () => (await ph.evaluate(() => { const L = [...document.querySelectorAll('#edbmW img[data-p]')]; return L.length > 0 && L.every((i) => /^blob:/.test(i.src) && i.complete && i.naturalWidth > 0); })), 15000);
  const L = await txt(ph, '#dlg');
  check('2 ברשימה: השולח, הנושא, המלל ("נא להדפיס כפול 5 עותקים"), ההערה כשאין מלל, אזהרת "לא אומת"', /dana@cust\.example/.test(L) && /דף אכיל ליום הולדת/.test(L) && /נא להדפיס כפול 5 עותקים/.test(L) && /אנא בדקו אם מדובר בדף אכיל/.test(L) && /לא אישר/.test(L), L.slice(0, 300));
  const th = await ph.evaluate(() => [...document.querySelectorAll('#edbmW img[data-p]')].map((i) => [i.naturalWidth, /^blob:/.test(i.src)]));
  check('2 תמונה ממוזערת נטענה (עם ההרשאה, מהענן)', th.length === 1 && th[0][1] && th[0][0] === 1600, th);
  await shot(ph, '9-4-phone-inbox.png');
  // PDF מהמייל – נפתח דרך pdf.js (עמוד אחד → ישר לעריכה)
  await ph.evaluate((id) => document.querySelector(`[data-a=edbmOpen][data-v="${id}|0"]`).click(), M2);
  const pdfOk = await until(() => ph.evaluate(() => !!(EdbPrint.S.img && EdbPrint.S.st === 2)), 20000);
  check('2 PDF מהמייל נפתח (pdf.js) כתמונה לעריכה', pdfOk, await ph.evaluate(() => ({ st: EdbPrint.S.st, img: !!EdbPrint.S.img, name: EdbPrint.S.img && EdbPrint.S.img.name })));
  await H.settle(ph, 600); await shot(ph, '9-5-phone-pdf-open.png');

  // 3. בתחנה: פתיחה והדפסה
  await st.evaluate(() => { go('edb'); }); await H.settle(st, 600);
  await st.evaluate(() => EdbMail.list()); await until(() => st.evaluate(() => !!document.querySelector('[data-a=edbmOpen]')), 10000);
  await st.evaluate((id) => document.querySelector(`[data-a=edbmOpen][data-v="${id}|0"]`).click(), M1);
  const imgOk = await until(() => st.evaluate(() => !!(EdbPrint.S.img && EdbPrint.S.st === 2)), 20000);
  const im = await st.evaluate(() => EdbPrint.S.img && { w: EdbPrint.S.img.w, h: EdbPrint.S.img.h, name: EdbPrint.S.img.name });
  check('3 בתחנה: "פתח להדפסה" – התמונה מהמייל נטענה לעריכה (צעד 2)', imgOk && im && im.w === 1600 && im.h === 1200, im);
  await shot(st, '9-6-station-opened.png');
  await st.evaluate(() => document.querySelector('[data-a=edbSt][data-v="3"]').click()); await H.settle(st, 500);
  await st.evaluate(() => ACT.edbPrint());
  const pr = await until(() => B.printed.length === 1, 30000);
  check('3 בתחנה: ההדפסה נשלחה לעוזר (עמוד PNG A4)', pr && B.printed[0].w > 2000 && B.printed[0].h > B.printed[0].w, B.printed);
  await H.settle(st, 1500);

  // 4. בטלפון: "טופל" על הפריט שהודפס בתחנה
  await ph.evaluate(() => EdbMail.list()); await until(() => ph.evaluate(() => !!document.querySelector('[data-a=edbmDone]')), 10000);
  await ph.evaluate((id) => document.querySelector(`[data-a=edbmDone][data-v="${id}"]`).click(), M1); await H.settle(ph, 300);
  const cf = await txt(ph, '#dlg');
  check('4 "טופל" מבקש אישור (יימחק מהענן ומכל המכשירים)', /לסמן "טופל"/.test(cf) && /יימחק מהענן/.test(cf), cf);
  await shot(ph, '9-7-phone-done-confirm.png');
  await ph.evaluate(() => document.querySelector('[data-a=edbmDone2]').click());
  await until(() => B.m[M1].st === 'done' && B.del.includes(P(M1, 0)), 10000);
  check('4 המסמך done (doneBy = העובד, doneAt) והקובץ נמחק מהענן', B.m[M1].st === 'done' && B.m[M1].doneBy === 'w' && typeof B.m[M1].doneAt === 'number' && B.del.includes(P(M1, 0)) && !B.files[P(M1, 0)], { m: B.m[M1], del: B.del });
  await H.settle(ph, 400);
  const L2 = await txt(ph, '#dlg');
  check('4 בטלפון: הפריט נעלם מהרשימה, נשאר אחד; המונה 1', !/dana@cust\.example/.test(L2) && /eli@cust\.example/.test(L2) && (await ph.evaluate(() => EdbMail.n())) === 1, L2.slice(0, 200));
  await shot(ph, '9-8-phone-after-done.png');
  // בתחנה (מכשיר אחר): הפריט נעלם ברענון הבא; פריט חדש מהמייל – החלון חוזר עם (1)
  B.m[M3] = { from: 'noa@cust.example', subj: 'דף אכיל', txt: 'עיגולים 6 ס"מ, 12 יחידות', at: H.T0 + 60000, st: 'new', ua: false, ai: 'ok', files: [{ path: P(M3, 0), type: 'image/jpeg', name: 'logo.jpg', w: 1600, h: 1200 }] };
  B.files[P(M3, 0)] = B.files[P(M1, 0)] || { b: Buffer.from(await photo(st), 'base64'), t: 'image/jpeg' };
  const gone = await until(async () => (await st.evaluate(() => !EdbMail.M.L.some((x) => x.from === 'dana@cust.example'))) && /דף אכיל מהמייל – צריך טיפול \(1\)/.test(await txt(st, '#edbmOv')), 30000);
  const ov2 = await txt(st, '#edbmOv');
  check('4 בתחנה (רענון ברקע): מה שטופל בטלפון נעלם; מייל חדש – החלון חוזר "(1)" עם המלל', gone && /noa@cust\.example/.test(ov2) && /עיגולים 6/.test(ov2), ov2);
  await shot(st, '9-9-station-new-after-done.png');
  check('הקובץ של פריט שטופל כבר לא נגיש (403)', await st.evaluate(async (p) => { try { await EdbMail.load(); const r = await fetch(STB() + '/' + encodeURIComponent(p) + '?alt=media', { headers: { Authorization: 'Firebase x' } }); return r.status === 403 || r.status === 404; } catch (e) { return false; } }, P(M1, 0)));
  check('עובד לא יכול לסמן פעמיים / בשם אחר (החוקים המדומים)', B.patch.every((x) => x.ks === 'doneAt,doneBy,st'), B.patch);
  check('בלי שגיאות JS', st.__errors.length === 0 && ph.__errors.length === 0, [st.__errors, ph.__errors]);
  await S.ctx.close(); await Pp.ctx.close(); await browser.close();
  console.log(fail ? 'נכשלו ' + fail : 'כל הבדיקות עברו'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
