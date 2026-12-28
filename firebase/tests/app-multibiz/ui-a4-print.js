'use strict';
// הדפסת דפים רגילים למדפסת שמחוברת למחשב (a4-print.js, 22.12.2026). בדפדפן, עם רשת ועוזר הדפסה מדומים:
//  טאבלט (עובד בלי edb) בוחר קבצים (PDF, Word, Excel, תמונה) ושולח; המחשב (מנהל) מדפיס דרך העוזר, רק למדפסת סמסונג. גם: מבצע למדף בעיצוב שחור-לבן, חסר נייר, ביטול, "מדפסת אחרת".
// שימוש: node ui-a4-print.js <www-dir> [<screens-dir>] [<dir עם word.docx, prices.xlsx, two.pdf – לא חובה>]
const fs = require('fs'), path = require('path');
const H = require('./harness');
const www = process.argv[2], shots = process.argv[3] || '', files = process.argv[4] || '';
let fail = 0; const check = (n, ok, info) => { if (!ok) fail++; console.log((ok ? 'עבר  ' : 'נכשל ') + n + (info !== undefined ? ' | ' + JSON.stringify(info).slice(0, 400) : '')); };
const F = Object.fromEntries(['scan', 'shelf', 'feedback', 'tasks', 'suppliers', 'requests', 'cashClose', 'orders'].map((k) => [k, true]));
const cfg = { mode: 'new', users: { m: 'biz-o', w: 'biz-o' }, biz: { 'biz-o': { dataRoot: 'b', features: F, name: 'עסק בדיקה' } }, admins: { 'b/biz-o/|m': 1 }, staff: { 'b/biz-o/|w': { perms: { edb: false } } } };
const enc = (o) => { const f = {}; for (const k in o) { const v = o[k]; f[k] = typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }; } return f; };
const decF = (f) => { const o = {}; for (const k in f || {}) { const v = f[k]; o[k] = 'integerValue' in v ? +v.integerValue : 'booleanValue' in v ? v.booleanValue : v.stringValue; } return o; };
const pfx = 'projects/demo-largpeami/databases/(default)/documents/b/biz-o/';
const until = async (fn, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };

// "הענן" והעוזר – משותפים לשני הדפים
const B = { q: {}, seq: 0, files: {}, printed: [], hj: {}, st: null };
async function routes(page, who) {
  const dq = (id) => ({ name: pfx + 'a4q/' + id, fields: enc(B.q[id]), updateTime: 'u' + id + (B.q[id].v || 0), createTime: 'c' });
  const J = (route, s, j) => route.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(j) });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/a4q/, async (route) => {
    const r = route.request(), u = new URL(r.url()), m = r.method(), id = u.pathname.split('/a4q')[1].replace(/^\//, '');
    if (m === 'POST') { const nid = u.searchParams.get('documentId'); const d = decF(JSON.parse(r.postData()).fields); d.v = 0; B.q[nid] = d; return J(route, 200, dq(nid)); }
    const d = B.q[id]; if (!d) return J(route, 404, { error: { code: 404 } });
    if (m === 'DELETE') { delete B.q[id]; return J(route, 200, {}); }
    if (m === 'PATCH') {
      const nd = decF(JSON.parse(r.postData()).fields), ut = u.searchParams.get('currentDocument.updateTime');
      if (ut && ut !== 'u' + id + (d.v || 0)) return J(route, 400, { error: { code: 400, status: 'FAILED_PRECONDITION' } });
      if (nd.st === 'taken' && nd.tk && d.st !== 'new') return J(route, 403, { error: { code: 403 } }); // כמו החוקים: תפיסה רק מ-new
      Object.assign(d, nd); d.v = (d.v || 0) + 1; (B.log = B.log || []).push(who + ':' + id + ':' + d.st); return J(route, 200, dq(id));
    }
    return J(route, 200, dq(id));
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o:runQuery/, async (route) => {
    const q = JSON.parse(route.request().postData()).structuredQuery; if (q.from[0].collectionId !== 'a4q') return route.fallback();
    const ff = q.where && q.where.fieldFilter, want = ff.op === 'IN' ? ff.value.arrayValue.values.map((v) => v.stringValue) : [ff.value.stringValue];
    const L = Object.keys(B.q).filter((id) => want.includes(B.q[id].st)).map((id) => ({ document: dq(id), readTime: 'x' }));
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(L.length ? L : [{ readTime: 'x' }]) });
  });
  await page.route(/:8080\/.*\/documents\/b\/biz-o\/a4s\/main/, async (route) => {
    const r = route.request();
    if (r.method() === 'PATCH') { B.st = decF(JSON.parse(r.postData()).fields); }
    if (!B.st) return J(route, 404, { error: { code: 404 } });
    return J(route, 200, { name: pfx + 'a4s/main', fields: enc(B.st), updateTime: 'u' });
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
    if (u.pathname === '/status') return JS({ ok: true, v: 1, printers: ['EPSON L130 Series', 'Samsung M382x 402x Series'], chosen: /m382|samsung/i.test(u.searchParams.get('p')) ? 'Samsung M382x 402x Series' : 'EPSON L130 Series', saved: true, port: 17891 });
    if (u.pathname === '/print') {
      const id = (B.printed.length + 1).toString(16).padStart(18, '0'), buf = r.postDataBuffer();
      const busy = Object.values(B.hj).some((x) => x.state === 'printing');
      B.printed.push({ id, name: u.searchParams.get('name'), size: buf.length, w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), overlap: busy, p: u.searchParams.get('p'), buf }); B.hj[id] = { state: 'printing' };
      return JS({ ok: true, job: id, printer: 'EPSON L130 Series', pages: 1 });
    }
    if (u.pathname === '/reset') { B.rst = (B.rst || []).concat(u.searchParams.get('p')); if (B.rsE) return JS({ ok: false, err: B.rsE }); for (const k in B.hj) if (B.hj[k].state === 'waiting') B.hj[k] = { state: 'done' }; return JS({ ok: true }); }
    let mm = /^\/job\/([0-9a-f]{18})\/cancel$/.exec(u.pathname); if (mm) { B.hj[mm[1]] = { state: 'err', code: 'canceled' }; return JS(Object.assign({ ok: true }, B.hj[mm[1]])); }
    mm = /^\/job\/([0-9a-f]{18})$/.exec(u.pathname);
    if (mm && B.hj[mm[1]]) { const x = B.hj[mm[1]]; return JS({ ok: true, id: mm[1], state: x.state, code: x.state === 'done' ? 'done' : x.code || 'printing', printer: 'EPSON L130 Series', pages: 1 }); }
    route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
}
const txt = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
// חלון "כמה עותקים": up – כמה פעמים חץ למעלה; val – הקלדה; b – איזה כפתור
const cop = async (p, o = {}) => { await p.waitForSelector('#a4N[open] #a4Nn', { timeout: 20000 }); if (o.val) await p.fill('#a4Nn', String(o.val)); for (let i = 0; i < (o.up || 0); i++) await p.click('[data-a=a4Nd][data-d="1"]'); for (let i = 0; i < (o.dn || 0); i++) await p.click('[data-a=a4Nd][data-d="-1"]'); if (o.shot) await shot(p, o.shot); await p.click('[data-a=' + (o.b || 'a4Nok') + ']'); };
const shot = async (p, n) => { if (shots) await p.screenshot({ path: path.join(shots, n) }); };
const blank = (p) => p.evaluate(() => { const s = document.getElementById('sheet'); if (s && !s.hidden && ACT.startBlank) ACT.startBlank(); });
(async () => {
  const browser = await H.launch(); const errs = [];
  const run = async (pg) => { pg.on('pageerror', (e) => errs.push(String(e))); await pg.clock.setSystemTime(H.T0); await pg.clock.resume(); };
  // לפני שיש תחנה: אין אריח לעובד, וההדפסה נשארת כמו קודם
  const P = await H.newPage(browser, www, cfg, [], 'a4-tablet'), ph = P.page; await run(ph); await routes(ph, 'P'); await ph.setViewportSize({ width: 800, height: 1100 }); await H.login(ph, 'w@x.co'); await blank(ph); await H.settle(ph, 1200);
  // 27.12.2026: חלון ההדפסה של הטלפון לא נפתח לבד – הסבר, ורק אם בוחרים "הדפסה דרך המכשיר הזה"
  const noSt = async (v) => { const r = ph.evaluate(() => A4P.go({ name: 'x', pdf: async () => { throw new Error('no'); }, other: async () => {} })); await ph.waitForSelector('#a4N[open] [data-a=a4Ask]', { timeout: 15000 }); const t = await txt(ph, '#a4N'); await ph.click('[data-a=a4Ask][data-v="' + v + '"]'); return [t, await r]; };
  let z = await noSt(''); check('0 בלי תחנה: הסבר, וסגירה לא פותחת את חלון הטלפון', /עוד לא מחוברת/.test(z[0]) && z[1] === true, z); await shot(ph, 'a4-0-none.png');
  z = await noSt('o'); check('0 בלי תחנה: "דרך המכשיר" – רק בבחירה', z[1] === false);
  check('0 הדפסה אוטומטית (copies) – בלי שאלה', await ph.evaluate(() => A4P.go({ name: 'x', copies: 1, pdf: async () => new Uint8Array(1) })) === false);
  const off = (r) => r.abort(); await ph.route(/a4s\/main/, off); await ph.context().setOffline(true); z = await noSt(''); await ph.context().setOffline(false); await ph.unroute(/a4s\/main/, off); check('0 בלי אינטרנט – הסבר', /אין חיבור/.test(z[0]) && z[1] === true, z);
  check('0 אין אריח לעובד בלי תחנה', await ph.evaluate(() => a4Tile() === ''));
  // התחנה: הגדרה במסך
  const S = await H.newPage(browser, www, cfg, [], 'a4-pc'), st = S.page; await run(st); await routes(st, 'S'); await st.setViewportSize({ width: 1200, height: 900 }); await H.login(st, 'm@x.co'); await blank(st);
  await st.evaluate(() => go('a4')); await H.settle(st, 800); await st.evaluate(() => ACT.a4H()); await H.settle(st, 800);
  check('1 בדיקת מדפסות: סמסונג נבחרת לבד', /Samsung/.test(await st.evaluate(() => (document.querySelector('select[name=name]') || {}).value || '')));
  await st.evaluate(() => { const f = document.querySelector('form[data-f=a4Cfg]'); f.querySelector('[name=on]').checked = true; FRM.a4Cfg(f); });
  check('1 התחנה פעילה עם סמסונג', await until(() => B.st && B.st.on === true && B.st.hp === true && /Samsung/.test(B.st.pr), 30000), B.st); await H.settle(st, 800); await shot(st, 'a4-1-pc.png');
  // 27.12.2026: "אין חיבור" שגוי של הטלפון, או קריאה אחת שנכשלה – עדיין מגיעים למדפסת החנות (חלון עותקים, לא חלון הטלפון)
  await ph.evaluate(() => Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false })); let cut = 1;
  const flaky = (r) => (cut-- > 0 ? r.abort() : r.fallback()); await ph.route(/a4s\/main/, flaky);
  const fl = ph.evaluate(() => A4P.go({ name: 'x', pdf: async () => new Uint8Array(1) })); let got = ''; try { await cop(ph, { b: 'a4Nx' }); got = 'copies'; } catch (e) { got = await txt(ph, '#a4N'); await ph.evaluate(() => ACT.a4Ask({ dataset: { v: '' } })); } await fl;
  await ph.unroute(/a4s\/main/, flaky); await ph.evaluate(() => { delete navigator.onLine; }); check('1 חיבור מקוטע – מנסה שוב ומגיע למדפסת החנות', got === 'copies' && cut < 1, [got, cut]);
  // הטאבלט: קבצים
  // xlsx.full.min.js מועתק ל-www רק בבנייה (prepare.js) – בבדיקה נטען מ-node_modules
  if (await ph.evaluate(() => typeof XLSX === 'undefined')) await ph.addScriptTag({ path: require.resolve('xlsx/dist/xlsx.full.min.js', { paths: [path.join(__dirname, '../..')] }) });
  await ph.evaluate(async () => { await A4P.stn(true); go('a4'); }); await H.settle(ph, 800);
  check('2 לעובד בלי edb יש אריח, ובלי הגדרת מחשב', await ph.evaluate(() => /הדפסת קבצים/.test(a4Tile()) && !document.querySelector('form[data-f=a4Cfg]')));
  const png = Buffer.from(await ph.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 800; const g = c.getContext('2d'); g.fillStyle = '#c33'; g.fillRect(0, 0, 1200, 800); g.fillStyle = '#fff'; g.font = '120px Arial'; g.fillText('PHOTO', 100, 400); return c.toDataURL('image/png').split(',')[1]; }), 'base64');
  const csv = Buffer.from('\ufeffמוצר,מחיר\nצלחות,24.90\nכוסות,18\n');
  const L = [{ name: 'photo.png', mimeType: 'image/png', buffer: png }, { name: 'מחירים.csv', mimeType: 'text/csv', buffer: csv }, { name: 'ישן.doc', mimeType: 'application/msword', buffer: Buffer.from('x') }];
  const T = { 'word.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'prices.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'two.pdf': 'application/pdf' };
  if (files) for (const f in T) L.push({ name: f, mimeType: T[f], buffer: fs.readFileSync(path.join(files, f)) });
  await ph.setInputFiles('input[data-c=a4F]', L);
  await until(() => ph.evaluate((n) => A4P.S.F.length === n && A4P.S.F.every((x) => x.st !== 'load'), L.length), 60000);
  const F2 = await ph.evaluate(() => A4P.S.F.map((x) => ({ n: x.name, st: x.st, p: x.n, e: x.err || '' })));
  check('3 הקבצים הומרו; doc ישן – הודעה ברורה', F2.every((x) => (x.n === 'ישן.doc' ? x.st === 'bad' && /docx/.test(x.e) : x.st === 'ok')), F2);
  await H.settle(ph, 500); if (shots) await ph.screenshot({ path: path.join(shots, 'a4-2-tablet.png'), fullPage: true });
  const pages = F2.reduce((a, x) => a + (x.st === 'ok' ? x.p : 0), 0);
  // העוזר מסיים כל עבודה אחרי רגע
  let auto = true; const iv = setInterval(() => { if (auto) for (const k in B.hj) if (B.hj[k].state === 'printing') B.hj[k] = { state: 'done' }; }, 1500);
  await ph.evaluate(() => { ACT.a4Go(); }); await cop(ph); const done = await until(() => B.printed.length >= pages, 120000);
  check('4 כל העמודים הגיעו לסמסונג, 400 DPI, A4', done && B.printed.length === pages && B.printed.every((x) => /samsung/i.test(x.p) && Math.abs(x.w - 3307) < 3 && Math.abs(x.h - 4677) < 3), B.printed.map((x) => [x.name, x.p, x.w, x.h]).slice(0, 4));
  if (shots) B.printed.forEach((x, i) => fs.writeFileSync(path.join(shots, 'page-' + String(i + 1).padStart(2, '0') + '.png'), x.buf));
  check('4 הטאבלט: "הודפס בהצלחה", והקבצים נמחקו מהענן', await until(async () => /הודפס בהצלחה/.test(await txt(ph, '#a4Bn')) && !Object.keys(B.files).length, 40000), [await txt(ph, '#a4Bn'), Object.keys(B.files)]); await shot(ph, 'a4-3-done.png');
  // מבצע למדף – שחור-לבן, ישר למדפסת
  const n0 = B.printed.length;
  await ph.evaluate(() => { A4P.S.F = []; shAdd('p2', { kind: 'A', title: "מבצע בלארג'!", n: 'צלחות פלסטיק גדולות', d: '50 יחידות', k: 2, tot: '19.90', unit: '12.5', reg: '12.5', vf: '2026-12-31' }, 0); shAdd('p2', { kind: 'B', n: 'כוסות', d: '', now: 9.9, reg: 14, vf: '' }, 1); ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph);
  check('5 דף מבצעים יצא לסמסונג', await until(() => B.printed.length === n0 + 1, 30000)); if (shots && B.printed[n0]) fs.writeFileSync(path.join(shots, 'promo.png'), B.printed[n0].buf);
  // 23.12.2026: העיצוב המקורי (מסגרת וכותרת שחורות) – הדף המודפס זהה לתצוגה
  const ink = async (b64) => ph.evaluate(async (u) => { const im = new Image(); im.src = u; await im.decode(); const c = document.createElement('canvas'); c.width = 400; c.height = 566; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 400, 566); const d = g.getImageData(0, 0, 400, 566).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 128) k++; return k / (d.length / 4); }, b64);
  const ia = await ink('data:image/png;base64,' + B.printed[n0].buf.toString('base64')), ib = await ink(await ph.evaluate(async () => (await shJpegs('p2', 8))[0]));
  check('5 הדף המודפס באותו עיצוב כמו בתצוגה', Math.abs(ia - ib) < 0.01, [ia, ib]);
  // חסר נייר → הודעה בשני הצדדים, ואז ממשיך
  await until(() => Object.values(B.q).every((x) => x.st === 'done'), 30000); auto = false; await ph.evaluate(() => { ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph); await until(() => B.printed.length === n0 + 2, 30000);
  const jid = B.printed[n0 + 1] && B.printed[n0 + 1].id; B.hj[jid] = { state: 'waiting', code: 'paper-out' };
  check('6 חסר נייר – הודעה בטאבלט ובמחשב', await until(async () => /חסר נייר/.test(await txt(ph, '#a4Bn')) && /חסר נייר/.test(await txt(st, '#a4Ov')), 30000)); await shot(st, 'a4-4-paper.png');
  B.hj[jid] = { state: 'done' }; check('6 אחרי שמכניסים נייר – הודפס', await until(async () => !/חסר נייר/.test(await txt(st, '#a4Ov')) && Object.values(B.q).every((x) => x.st === 'done'), 30000), Object.values(B.q).map((x) => x.st));
  // 23.12.2026: Windows נתקע על "חסר נייר" – "מילאתי נייר – המשך"
  const stuck = async () => { const n = B.printed.length; await ph.evaluate(() => { ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph); await until(() => B.printed.length === n + 1, 30000); const k = B.printed[n].id; B.hj[k] = { state: 'waiting', code: 'paper-out' }; await until(async () => /מילאתי נייר/.test(await txt(ph, '#a4Bn')) && /מילאתי נייר/.test(await txt(st, '#a4Ov')), 30000); return k; };
  let k6 = await stuck(); await shot(ph, 'a4-9-kick.png'); check('13 לפני הלחיצה – אין איפוס', !B.rst);
  // 28.12.2026: גרירה ומזעור של חלון ההדפסה
  const bx = () => ph.evaluate(() => { const e = document.getElementById('a4Bn'), r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight, min: !!e.querySelector('[data-a=a4Max]') }; });
  const inn = (r) => r.l >= 7 && r.t >= 7 && r.r <= r.w - 7 && r.b <= r.h - 7;
  const dragTo = async (sel, x, y, hold) => { const b = await ph.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; }, sel); /* במדידה אחת – החלון מצויר מחדש כל 4 שניות */ await ph.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await ph.mouse.down(); await ph.mouse.move(x, y, { steps: 8 }); if (hold) await H.settle(ph, hold); const r = await bx(); await ph.mouse.up(); await H.settle(ph, 400); return r; };
  const b0 = await bx(), mid = await dragTo('#a4Bn [data-dr] .note', 400, 300, 5000), b1 = await bx();
  check('15 גרירה: החלון זז ונשאר במקום, גם אחרי עדכון מצב באמצע הגרירה', b1.t < b0.t - 300 && Math.abs(mid.t - b1.t) < 2 && Math.abs(mid.l - b1.l) < 2 && inn(b1), [b0, mid, b1]); await shot(ph, 'a4-10-moved.png');
  await H.settle(ph, 5000); const b2 = await bx(); check('15 המקום נשמר אחרי רענון המצב', Math.abs(b2.t - b1.t) < 2 && Math.abs(b2.l - b1.l) < 2 && /"y"/.test(await ph.evaluate(() => localStorage.getItem('lp-a4-pos'))));
  await ph.click('#a4Bn [data-a=a4Min]'); const m1 = await bx(); check('15 מזעור: כפתור קטן עם המצב', m1.min && m1.b - m1.t < 70 && inn(m1) && /חסר נייר/.test(await txt(ph, '#a4Bn')), m1); await shot(ph, 'a4-11-min.png');
  await dragTo('#a4Bn [data-a=a4Max]', 2, 1098); const m2 = await bx(); check('15 גרירת הכפתור הקטן לפינה: נשאר במסך ולא נפתח', m2.min && inn(m2) && m2.l < 20 && m2.b > m2.h - 20, m2);
  await H.settle(ph, 5000); check('15 נשאר ממוזער אחרי רענון', (await bx()).min);
  await ph.click('#a4Bn [data-a=a4Max]'); const m3 = await bx(); check('15 לחיצה פותחת, כולו במסך', !m3.min && inn(m3), m3);
  await ph.setViewportSize({ width: 360, height: 640 }); await H.settle(ph, 400); const m4 = await bx(); check('15 מסך קטן: כולו במסך', inn(m4), m4); await shot(ph, 'a4-12-phone.png'); await ph.setViewportSize({ width: 800, height: 1100 });
  await ph.click('#a4Bn [data-a=a4Kick]'); check('13 מהטאבלט: איפוס של סמסונג, וההדפסה ממשיכה', await until(() => (B.rst || []).length === 1 && B.hj[k6].state === 'done', 40000) && /M382/.test(B.rst[0]), B.rst);
  check('13 הבקשה נסגרה בלי להדפיס', await until(() => Object.values(B.q).every((x) => x.st === 'done'), 30000), Object.values(B.q).map((x) => x.nm + ':' + x.st)); const nk = B.printed.length;
  B.rsE = 'no-task'; k6 = await stuck(); await st.click('#a4Ov [data-a=a4KickL]'); check('13 מהמחשב, בלי רכיב האיפוס – הוראה להפעיל מחדש את המחשב', await until(async () => /להפעיל מחדש את המחשב/.test(await txt(st, '#a4Ov')) && /להפעיל מחדש את המחשב/.test(await txt(ph, '#a4Bn')), 40000), await txt(ph, '#a4Bn')); check('13 בלי הדפסה כפולה', B.printed.length === nk + 1);
  B.hj[k6] = { state: 'done' }; B.rsE = ''; await until(() => Object.values(B.q).every((x) => x.st === 'done'), 30000);
  // ביטול באמצע
  await ph.evaluate(() => { ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph); await until(() => B.printed.length === n0 + 5, 30000); const j3 = B.printed[n0 + 4].id;
  await ph.evaluate((id) => { ACT.a4Cx({ dataset: { v: id } }); ACT.a4Cx({ dataset: { v: id } }); }, Object.keys(B.q).find((k) => B.q[k].st === 'taken'));
  check('7 ביטול מהטאבלט – נמחק מתור Windows', await until(() => B.hj[j3].state === 'err' && B.hj[j3].code === 'canceled', 30000), B.hj[j3]);
  // 23.12.2026: כמה עותקים – חצים והקלדה, ביטול לא מדפיס
  auto = true; await until(() => Object.values(B.q).every((x) => x.st === 'done' || x.st === 'err'), 30000); let n1 = B.printed.length;
  await ph.evaluate(() => { ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph, { up: 3, dn: 1, shot: 'a4-6-copies.png' });
  check('10 שלושה עותקים (חצים) יצאו', await until(() => B.printed.length === n1 + 3, 40000), B.printed.length - n1); await H.settle(ph, 4000); check('10 בדיוק שלושה', B.printed.length === n1 + 3);
  n1 = B.printed.length; await ph.evaluate(() => { ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph, { val: 25, b: 'a4Nx' }); await H.settle(ph, 1500); check('10 ביטול – לא נשלח', B.printed.length === n1);
  const ids = new Set(Object.keys(B.q)); await ph.evaluate(() => { ACT.shPrint({ dataset: { k: 'p2' } }); }); await cop(ph, { val: 23 }); await until(() => Object.keys(B.q).filter((k) => !ids.has(k)).length === 2, 20000);
  check('10 הקלדה: 23 עותקים = 20 + 3', JSON.stringify(Object.keys(B.q).filter((k) => !ids.has(k)).map((k) => +B.q[k].n).sort()) === '[20,3]', Object.keys(B.q).filter((k) => !ids.has(k)).map((k) => B.q[k].n)); await until(() => B.printed.length === n1 + 23, 200000);
  // כפתור "הדפסה" ליד שיתוף: הקובץ הולך להדפסה ולא לשיתוף; אחרי ביטול – שיתוף רגיל חוזר לעבוד
  n1 = B.printed.length;
  await ph.evaluate((b) => { ACT.tstShare = async () => dxShareDU('data:image/png;base64,' + b, 'x'); window.__sv = 0; saveFile = async () => { window.__sv++; }; const d = document.createElement('div'); d.id = 'tst'; d.innerHTML = A4P.pb('tstShare', 'data-id="1"'); document.body.append(d); ACT.a4As(d.firstChild); }, png.toString('base64')); await cop(ph, { up: 1 });
  check('11 הדפסה ליד שיתוף – 2 עותקים, בלי שיתוף', await until(() => B.printed.length === n1 + 2, 40000) && await ph.evaluate(() => window.__sv) === 0);
  await ph.evaluate(() => { navigator.canShare = undefined; return ACT.tstShare(); }); check('11 שיתוף רגיל לא השתנה', await ph.evaluate(() => window.__sv) === 1 && !(await ph.evaluate(() => document.getElementById('a4N').open)));
  // שיתוף מאפליקציה אחרת
  await ph.evaluate((b) => { window.__P = { read: async () => ({ dataURL: 'data:image/png;base64,' + b }), discard: () => {} }; const it = [{ id: 'a', name: 'מתכון.png', mime: 'image/png', kind: 'doc' }]; go('home'); window.__c = siEdbAsk(it[0]); siEdbAsk.it = it; }, png.toString('base64'));
  await ph.waitForSelector('[data-a=siEPr]', { timeout: 10000 }); await shot(ph, 'a4-7-sharein.png'); await ph.click('[data-a=siEPr]'); check('12 שיתוף פנימה – "להדפסה"', (await ph.evaluate(() => window.__c)) === 'pr');
  await ph.evaluate(() => A4P.shareIn(siEdbAsk.it, window.__P)); check('12 נפתח במסך ההדפסה עם תצוגה', await ph.evaluate(() => cur().v === 'a4' && A4P.S.F.length === 1 && A4P.S.F[0].st === 'ok' && !!document.querySelector('[data-a=a4Go]'))); await shot(ph, 'a4-8-sharein2.png');
  check('12 Word ו-Excel כן, טקסט / סרטון לא', await ph.evaluate(() => A4P.shOk([{ kind: 'file', name: 'a.docx' }, { kind: 'file', name: 'b.xlsx' }]) && !A4P.shOk([{ kind: 'text' }]) && !A4P.shOk([{ kind: 'file', name: 'v.mp4', mime: 'video/mp4' }])));
  // 27.12.2026: מיילים ושיחות (HTML) → A4: סקריפט לא רץ, תגיות Outlook לא שוברות, ארוך → כמה עמודים
  const hp = await ph.evaluate(async () => { window.__x = 0; const h = '<h2>שלום לקוח</h2><o:p>Outlook</o:p><script>parent.__x=1<\/script><img src="https://e.x/a.png" onerror="parent.__x=1"><table v:x="1" width="1100"><tr><td style="background:#000;color:#fff">תא רחב</td></tr></table>' + Array.from({ length: 120 }, (_, i) => '<p>שורה ' + (i + 1) + ' – מחיר 12.90</p>').join('') + '<div style="background:#000;height:40px;margin-bottom:30px"></div>';
    const u = await A4P.htmlPdf(h, 'body{font:14px/1.6 Arial}'), L = await LP_PDF.load(), d = await L.getDocument({ data: u.slice() }).promise, pg = []; for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i), v = p.getViewport({ scale: 1 }), c = document.createElement('canvas'); c.width = v.width; c.height = v.height; const g = c.getContext('2d'); await p.render({ canvasContext: g, viewport: v }).promise; const D = g.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let q = 0; q < D.length; q += 4) if (D[q] < 128) k++; pg.push([k, c.toDataURL()]); } return { n: d.numPages, k: pg.map((x) => x[0]), im: pg.map((x) => x[1]), x: window.__x }; });
  check('14 מייל / שיחה → דפי A4, בלי סקריפטים', hp.n >= 3 && hp.k.every((x) => x > 100) && hp.k.at(-1) > 10500 /* הפס השחור שבסוף לא נחתך */ && hp.x === 0, [hp.n, hp.k, hp.x]); if (shots) hp.im.forEach((x, i) => fs.writeFileSync(path.join(shots, 'html-' + (i + 1) + '.png'), Buffer.from(x.split(',')[1], 'base64')));
  await until(() => Object.values(B.q).every((x) => x.st === 'done' || x.st === 'err'), 60000); n1 = B.printed.length;
  await ph.evaluate(() => { window.__pp = A4P.go({ name: 'מייל', pdf: () => A4P.htmlPdf('<p>בדיקה</p>') }); }); await cop(ph); check('14 המייל יצא לסמסונג', await until(() => B.printed.length === n1 + 1, 40000));
  // המחשב לא מגיב → שאלה; "מדפסת אחרת" → ההדפסה הרגילה
  await st.close(); B.st.at = 1; const other = ph.evaluate(async () => { let r = 0; const h = await A4P.go({ name: 'x', pdf: async () => 'JVBERi0=', other: async () => { r = 1; } }); return h; }); await cop(ph);
  await ph.waitForSelector('[data-a=a4Ask][data-v=o]', { timeout: 15000 }); await shot(ph, 'a4-5-ask.png'); await ph.click('[data-a=a4Ask][data-v=o]'); check('8 המחשב כבוי – שואל; "מדפסת אחרת" חוזר להדפסה הרגילה', (await other) === false);
  clearInterval(iv); check('9 אין שגיאות JavaScript', !errs.length, errs); await browser.close(); console.log(fail ? 'נכשלו ' + fail : 'הכול עבר'); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
